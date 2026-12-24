import { createPimlicoClient } from 'permissionless/clients/pimlico';
import {
  type Chain,
  createPublicClient,
  encodeFunctionData,
  erc20Abi,
  formatUnits,
  getAddress,
  http,
  parseAbi,
  parseUnits,
} from 'viem';
import {
  arbitrum,
  avalanche,
  base,
  baseSepolia,
  bsc,
  gnosis,
  mainnet,
  optimism,
  polygon,
  sepolia,
} from 'viem/chains';

import { isPimlico7702ChainSupported, toHexChainId } from '../capabilities';
import { GASLESS_CONFIG } from '../config';
import type {
  Eip1193Provider,
  GaslessCall,
  GaslessProvider,
  GaslessQuote,
  GaslessQuoteRequest,
  GaslessSignedPayload,
  GaslessSigningRequest,
  GaslessStatusResult,
  GaslessTokenInfo,
  WalletCapabilities,
} from '../types';

/**
 * Audited Pimlico Simple7702Account implementation address (EntryPoint v0.8).
 * Any EIP-7702 delegation address NOT in this allowlist is rejected.
 */
export const PIMLICO_SIMPLE_7702_ACCOUNT = '0xe6Cae83BdE06E4c305530e199D7217f42808555B' as const;

export const ALLOWED_7702_DELEGATIONS = new Set<string>([
  PIMLICO_SIMPLE_7702_ACCOUNT.toLowerCase(),
]);

const ENTRY_POINT_V08 = '0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108' as const;

const PIMLICO_ENTRY_POINT = { address: ENTRY_POINT_V08, version: '0.8' } as const;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

interface TokenQuoteInfo {
  supported: boolean;
  paymaster?: string;
  exchangeRate?: string;
  postOpGas?: string;
}

const tokenQuoteCache = new Map<string, CacheEntry<TokenQuoteInfo>>();
const supportedTokensCache = new Map<
  number,
  CacheEntry<Array<{ token: `0x${string}`; symbol: string; decimals: number }>>
>();
const gasPriceCache = new Map<
  number,
  CacheEntry<{ fast: { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint } }>
>();
const serviceUnavailableUntil = new Map<number, number>();

function isChainInCooldown(chainId: number): boolean {
  const until = serviceUnavailableUntil.get(chainId);
  return Boolean(until && until > Date.now());
}

function isServiceUnavailableError(err: unknown): boolean {
  const e = err as { status?: number; message?: string; shortMessage?: string; details?: string };
  if (e?.status === 503) return true;
  const msg = `${e?.message ?? ''} ${e?.shortMessage ?? ''} ${e?.details ?? ''}`.toLowerCase();
  return (
    msg.includes('503') || msg.includes('not configured') || msg.includes('service unavailable')
  );
}

function markChainCooldown(chainId: number, err: unknown): void {
  if (isServiceUnavailableError(err)) {
    serviceUnavailableUntil.set(chainId, Date.now() + GASLESS_CONFIG.errorCooldownMs);
  }
}

const SIMPLE_7702_EXECUTE_ABI = parseAbi([
  'function executeBatch((address target,uint256 value,bytes data)[] calls)',
]);

const VIEM_CHAINS: Record<number, Chain> = {
  1: mainnet,
  10: optimism,
  56: bsc,
  100: gnosis,
  137: polygon,
  8453: base,
  42161: arbitrum,
  43114: avalanche,
  84532: baseSepolia,
  11155111: sepolia,
};

export function getPimlicoProxyUrl(chainId: number): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  return `${origin}/api/gasless/pimlico?chainId=${chainId}`;
}

/**
 * Paymaster URL handed to the wallet, which calls it from the user's phone and accepts only https.
 * For local development set VITE_GASLESS_PAYMASTER_ORIGIN to a deployed site, since a phone cannot
 * open this machine's http://localhost.
 */
export function getWalletPaymasterUrl(chainId: number): string {
  const origin = (import.meta.env.VITE_GASLESS_PAYMASTER_ORIGIN as string | undefined)
    ?.trim()
    .replace(/\/+$/, '');
  return origin ? `${origin}/api/gasless/pimlico?chainId=${chainId}` : getPimlicoProxyUrl(chainId);
}

export function isAllowed7702Delegation(address: string | undefined | null): boolean {
  if (!address) return false;
  return ALLOWED_7702_DELEGATIONS.has(address.toLowerCase());
}

/**
 * Helper to encode an ERC-20 `approve(spender, amount)` call for batched sponsorship.
 */
export function buildErc20ApproveCall(
  tokenAddress: `0x${string}`,
  spender: `0x${string}`,
  amount: bigint
): GaslessCall {
  return {
    to: tokenAddress,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: 'approve',
      args: [spender, amount],
    }),
    value: 0n,
  };
}

/**
 * Helper to encode an ERC-20 `transfer(to, amount)` call so Send / Transfer flows
 * can easily reuse Pimlico7702Provider.
 */
export function buildErc20TransferCall(
  tokenAddress: `0x${string}`,
  recipient: `0x${string}`,
  amount: bigint
): GaslessCall {
  return {
    to: tokenAddress,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: 'transfer',
      args: [recipient, amount],
    }),
    value: 0n,
  };
}

export interface GasServiceFeeBreakdown {
  baseGasFeeRaw: bigint;
  surchargeRaw: bigint;
  totalGasFeeRaw: bigint;
  surchargeBps: number;
  surchargePercent: number;
  baseGasFeeFormatted: string;
  surchargeFormatted: string;
  totalGasFeeFormatted: string;
}

const ERC20_APPROVE_SELECTOR = '0x095ea7b3';

function hasApproveCallForSpender(
  calls: GaslessCall[],
  tokenAddress: `0x${string}`,
  spenderAddress: `0x${string}`
): boolean {
  const targetLower = tokenAddress.toLowerCase();
  const spenderWord = spenderAddress.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  return calls.some(c => {
    if (c.to.toLowerCase() !== targetLower) return false;
    const dataLower = (c.data || '').toLowerCase();
    return (
      dataLower.startsWith(ERC20_APPROVE_SELECTOR) &&
      dataLower.length >= 10 + 64 &&
      dataLower.slice(10, 74) === spenderWord
    );
  });
}

function formatTokenFeeAmount(raw: bigint, decimals: number): string {
  const num = Number(formatUnits(raw, decimals));
  if (num > 0 && num < 0.0001) return '<0.0001';
  return num.toFixed(4).replace(/\.?0+$/, '');
}

/**
 * Computes total Gas Station fee = base ERC-20 gas cost + configurable service surcharge (in bps).
 */
export function computeGasServiceFeeBreakdown(
  baseGasFeeRaw: bigint,
  surchargeBps: number,
  decimals: number
): GasServiceFeeBreakdown {
  const safeBps = Math.max(0, Math.floor(surchargeBps));
  const surchargeRaw = (baseGasFeeRaw * BigInt(safeBps)) / 10_000n;
  const totalGasFeeRaw = baseGasFeeRaw + surchargeRaw;
  return {
    baseGasFeeRaw,
    surchargeRaw,
    totalGasFeeRaw,
    surchargeBps: safeBps,
    surchargePercent: safeBps / 100,
    baseGasFeeFormatted: formatTokenFeeAmount(baseGasFeeRaw, decimals),
    surchargeFormatted: formatTokenFeeAmount(surchargeRaw, decimals),
    totalGasFeeFormatted: formatTokenFeeAmount(totalGasFeeRaw, decimals),
  };
}

export class Pimlico7702Provider implements GaslessProvider {
  readonly id = 'pimlico_7702' as const;
  readonly label = 'Gas Station (Zero Native Gas)';

  /**
   * Queries Pimlico's ERC-20 Paymaster (`pimlico_getTokenQuotes`) to check whether
   * `tokenAddress` is supported for paying gas in that ERC-20 token (no native top-up needed).
   */
  async getSupportedGasTokenQuote(chainId: number, tokenAddress: string): Promise<TokenQuoteInfo> {
    const chain = VIEM_CHAINS[chainId];
    if (!chain || !tokenAddress || isChainInCooldown(chainId)) return { supported: false };

    const cacheKey = `${chainId}:${tokenAddress.toLowerCase()}`;
    const cached = tokenQuoteCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    try {
      const pimlicoClient = createPimlicoClient({
        chain,
        entryPoint: PIMLICO_ENTRY_POINT,
        transport: http(getPimlicoProxyUrl(chainId), { retryCount: 0 }),
      });
      const quotes = await pimlicoClient.getTokenQuotes({
        tokens: [getAddress(tokenAddress)],
      });
      const match = quotes?.[0];
      const result: TokenQuoteInfo = match
        ? {
            supported: true,
            paymaster: match.paymaster,
            exchangeRate: match.exchangeRate?.toString(),
            postOpGas: match.postOpGas?.toString(),
          }
        : { supported: false };
      tokenQuoteCache.set(cacheKey, {
        value: result,
        expiresAt: Date.now() + GASLESS_CONFIG.tokenQuotesCacheTtlMs,
      });
      return result;
    } catch (err) {
      markChainCooldown(chainId, err);
      tokenQuoteCache.set(cacheKey, {
        value: { supported: false },
        expiresAt: Date.now() + GASLESS_CONFIG.errorCooldownMs,
      });
      return { supported: false };
    }
  }

  private async getCachedSupportedTokens(
    chainId: number,
    pimlicoClient: ReturnType<typeof createPimlicoClient>
  ): Promise<Array<{ token: `0x${string}`; symbol: string; decimals: number }>> {
    const cached = supportedTokensCache.get(chainId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
    const supported = (await pimlicoClient.request({
      method: 'pimlico_getSupportedTokens' as never,
      params: [] as never,
    })) as Array<{ token: `0x${string}`; symbol: string; decimals: number }>;

    if (Array.isArray(supported) && supported.length > 0) {
      supportedTokensCache.set(chainId, {
        value: supported,
        expiresAt: Date.now() + GASLESS_CONFIG.supportedTokensCacheTtlMs,
      });
      return supported;
    }
    return [];
  }

  private async getCachedGasPrice(
    chainId: number,
    pimlicoClient: ReturnType<typeof createPimlicoClient>
  ): Promise<{ fast: { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint } }> {
    const cached = gasPriceCache.get(chainId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
    const prices = await pimlicoClient.getUserOperationGasPrice();
    gasPriceCache.set(chainId, {
      value: prices,
      expiresAt: Date.now() + GASLESS_CONFIG.gasPriceCacheTtlMs,
    });
    return prices;
  }

  /**
   * Finds a Pimlico ERC-20 Paymaster gas token on `chainId` that the user holds
   * (prefers `sellToken`, then `buyToken`, then any chain-supported token with >= $0.05 balance).
   */
  async resolveUserGasToken(
    chainId: number,
    senderAddress: `0x${string}`,
    sellToken: GaslessTokenInfo,
    buyToken: GaslessTokenInfo
  ): Promise<{
    address: string;
    symbol: string;
    decimals: number;
    paymaster: string;
    exchangeRate?: string;
    postOpGas?: string;
    balance?: bigint;
  } | null> {
    const chain = VIEM_CHAINS[chainId];
    if (!chain || !senderAddress || isChainInCooldown(chainId)) return null;

    const pimlicoClient = createPimlicoClient({
      chain,
      entryPoint: PIMLICO_ENTRY_POINT,
      transport: http(getPimlicoProxyUrl(chainId), { retryCount: 0 }),
    });
    const publicClient = createPublicClient({ chain, transport: http() });

    // 1. Prefer sellToken if non-native and supported
    if (!sellToken.isNative && sellToken.address) {
      const q = await this.getSupportedGasTokenQuote(chainId, sellToken.address);
      if (isChainInCooldown(chainId)) return null;
      if (q.supported && q.paymaster) {
        const balance = await publicClient
          .readContract({
            address: getAddress(sellToken.address),
            abi: erc20Abi,
            functionName: 'balanceOf',
            args: [senderAddress],
          })
          .catch(() => undefined);
        return {
          address: sellToken.address,
          symbol: sellToken.symbol,
          decimals: sellToken.decimals,
          paymaster: q.paymaster,
          exchangeRate: q.exchangeRate,
          postOpGas: q.postOpGas,
          balance,
        };
      }
    }

    // 2. Otherwise query supported tokens on this chain and check user's balance
    try {
      const supported = await this.getCachedSupportedTokens(chainId, pimlicoClient);

      if (supported.length === 0) return null;

      // Prioritize buyToken if it's in the supported list
      const sorted = [...supported].sort((a, b) => {
        const aIsBuy =
          !buyToken.isNative && a.token.toLowerCase() === buyToken.address.toLowerCase() ? -1 : 0;
        const bIsBuy =
          !buyToken.isNative && b.token.toLowerCase() === buyToken.address.toLowerCase() ? -1 : 0;
        return aIsBuy - bIsBuy;
      });

      for (const candidate of sorted) {
        try {
          const bal = await publicClient.readContract({
            address: getAddress(candidate.token),
            abi: erc20Abi,
            functionName: 'balanceOf',
            args: [senderAddress],
          });
          const minNeeded = parseUnits(GASLESS_CONFIG.minGasTokenBalance, candidate.decimals ?? 18);
          if (bal >= minNeeded) {
            const q = await this.getSupportedGasTokenQuote(chainId, candidate.token);
            if (q.supported && q.paymaster) {
              return {
                address: candidate.token,
                symbol: candidate.symbol || 'ERC-20',
                decimals: candidate.decimals ?? 18,
                paymaster: q.paymaster,
                exchangeRate: q.exchangeRate,
                postOpGas: q.postOpGas,
                balance: bal,
              };
            }
          }
        } catch {
          // Skip token if balance check fails
        }
      }
    } catch (err) {
      // Cache empty result briefly so we don't spam failing endpoints
      markChainCooldown(chainId, err);
      supportedTokensCache.set(chainId, {
        value: [],
        expiresAt: Date.now() + GASLESS_CONFIG.errorCooldownMs,
      });
    }

    return null;
  }

  async isSupported(
    chainId: number,
    _token: GaslessTokenInfo,
    walletCaps: WalletCapabilities
  ): Promise<{ supported: boolean; reason?: string }> {
    if (!isPimlico7702ChainSupported(chainId)) {
      return {
        supported: false,
        reason: `Pimlico EIP-7702 sponsorship is not available on chain ${chainId}.`,
      };
    }

    if (!walletCaps.supportsPaymasterService && !walletCaps.supportsEip7702) {
      return {
        supported: false,
        reason:
          walletCaps.reason ||
          'Gasless not available for this wallet (requires EIP-5792 paymasterService or EIP-7702 authorization).',
      };
    }

    return { supported: true };
  }

  async quote(request: GaslessQuoteRequest): Promise<GaslessQuote> {
    if (!isPimlico7702ChainSupported(request.fromChainId)) {
      throw new Error(`Chain ${request.fromChainId} is not supported by Pimlico.`);
    }

    const calls = request.calls ?? [];
    if (calls.length === 0) {
      throw new Error('Pimlico7702Provider requires at least one call to sponsor.');
    }

    const estimatedBuy = String(
      request.rawQuote?.outputAmountRaw || request.rawQuote?.toTokenAmount || request.amount
    );

    const resolvedGasToken = await this.resolveUserGasToken(
      request.fromChainId,
      request.senderAddress,
      request.sellToken,
      request.buyToken
    );

    let feeBreakdown: GasServiceFeeBreakdown | undefined;

    if (resolvedGasToken?.exchangeRate) {
      try {
        const chain = VIEM_CHAINS[request.fromChainId];
        if (chain) {
          const pimlicoClient = createPimlicoClient({
            chain,
            entryPoint: PIMLICO_ENTRY_POINT,
            transport: http(getPimlicoProxyUrl(request.fromChainId)),
          });
          const gasPrices = await this.getCachedGasPrice(request.fromChainId, pimlicoClient);
          const postOpGas = BigInt(resolvedGasToken.postOpGas || '65000');
          const estimatedTotalGas = 320_000n + postOpGas;
          const nativeCostWei = estimatedTotalGas * gasPrices.fast.maxFeePerGas;
          const baseGasFeeRaw =
            (nativeCostWei * BigInt(resolvedGasToken.exchangeRate)) / 10n ** 18n;

          feeBreakdown = computeGasServiceFeeBreakdown(
            baseGasFeeRaw,
            GASLESS_CONFIG.gasServiceSurchargeBps,
            resolvedGasToken.decimals
          );

          // Cross-check user's balance against swap + total gas fee (incl. surcharge)
          if (resolvedGasToken.balance !== undefined) {
            const isSameAsSell =
              !request.sellToken.isNative &&
              request.sellToken.address.toLowerCase() === resolvedGasToken.address.toLowerCase();
            const requiredBal = isSameAsSell
              ? BigInt(request.amount || '0') + feeBreakdown.totalGasFeeRaw
              : feeBreakdown.totalGasFeeRaw;
            if (resolvedGasToken.balance < requiredBal) {
              throw new Error(
                `Insufficient ${resolvedGasToken.symbol} to cover swap + ~${feeBreakdown.totalGasFeeFormatted} ${resolvedGasToken.symbol} gas fee.`
              );
            }
          }
        }
      } catch (feeErr) {
        if (feeErr instanceof Error && feeErr.message.startsWith('Insufficient ')) {
          throw feeErr;
        }
        // Keep fallback fee label if gas price fetch fails
      }
    }

    // If gas is paid in the buy token, reflect net estimated output after the total gas fee
    let netEstimatedBuy = estimatedBuy;
    if (
      feeBreakdown &&
      resolvedGasToken &&
      !request.buyToken.isNative &&
      request.buyToken.address.toLowerCase() === resolvedGasToken.address.toLowerCase()
    ) {
      try {
        const grossBuy = BigInt(estimatedBuy);
        netEstimatedBuy =
          grossBuy > feeBreakdown.totalGasFeeRaw
            ? (grossBuy - feeBreakdown.totalGasFeeRaw).toString()
            : '0';
      } catch {
        netEstimatedBuy = estimatedBuy;
      }
    }

    const surchargeSuffix =
      feeBreakdown && feeBreakdown.surchargePercent > 0
        ? `incl. ${feeBreakdown.surchargePercent}% fee`
        : 'Gas Station';

    const feeDisplay = resolvedGasToken
      ? feeBreakdown
        ? `~${feeBreakdown.totalGasFeeFormatted} ${resolvedGasToken.symbol} (${surchargeSuffix})`
        : `Paid in ${resolvedGasToken.symbol} (Gas Station)`
      : '$0.00 (Sponsored)';

    return {
      providerId: this.id,
      providerLabel: this.label,
      fromChainId: request.fromChainId,
      toChainId: request.toChainId,
      sellToken: request.sellToken,
      buyToken: request.buyToken,
      sellAmountRaw: request.amount,
      estimatedBuyAmountRaw: netEstimatedBuy,
      minBuyAmountRaw: netEstimatedBuy,
      feeDisplay,
      routeSummary: `Gas Station · ${resolvedGasToken ? `${resolvedGasToken.symbol} Gas` : 'Sponsored'} (${calls.length} batched call${calls.length > 1 ? 's' : ''})`,
      expiresAt: Date.now() + 60_000,
      requiresApproval: false,
      supportsPermit: false,
      raw: {
        calls: calls.map(c => ({
          to: c.to,
          data: c.data,
          value: (c.value ?? 0n).toString(),
        })),
        gasTokenAddress: resolvedGasToken?.address,
        gasTokenSymbol: resolvedGasToken?.symbol,
        gasTokenDecimals: resolvedGasToken?.decimals,
        gasTokenPaymaster: resolvedGasToken?.paymaster,
        estimatedGasFeeFormatted: feeBreakdown?.totalGasFeeFormatted,
        estimatedGasFeeRaw: feeBreakdown?.totalGasFeeRaw.toString(),
        baseGasFeeFormatted: feeBreakdown?.baseGasFeeFormatted,
        surchargeFormatted: feeBreakdown?.surchargeFormatted,
        surchargePercent: feeBreakdown?.surchargePercent ?? 0,
      },
    };
  }

  /**
   * Lightweight Gas Station fee estimate for the swap quote preview screen
   * (does not require pre-built swap calldata; reuses existing RPC caches).
   */
  async estimateGasStationFee(
    chainId: number,
    senderAddress: `0x${string}`,
    sellToken: GaslessTokenInfo,
    buyToken: GaslessTokenInfo
  ): Promise<{
    gasTokenSymbol: string;
    gasTokenAddress: string;
    gasTokenDecimals: number;
    baseGasFeeFormatted: string;
    surchargeFormatted: string;
    totalGasFeeFormatted: string;
    totalGasFeeRaw: string;
    surchargePercent: number;
    paidInBuyToken: boolean;
    paidInSellToken: boolean;
  } | null> {
    if (!isPimlico7702ChainSupported(chainId)) return null;
    const chain = VIEM_CHAINS[chainId];
    if (!chain || !senderAddress) return null;

    const resolvedGasToken = await this.resolveUserGasToken(
      chainId,
      senderAddress,
      sellToken,
      buyToken
    );
    if (!resolvedGasToken?.exchangeRate) return null;

    try {
      const pimlicoClient = createPimlicoClient({
        chain,
        entryPoint: PIMLICO_ENTRY_POINT,
        transport: http(getPimlicoProxyUrl(chainId)),
      });
      const gasPrices = await this.getCachedGasPrice(chainId, pimlicoClient);
      const postOpGas = BigInt(resolvedGasToken.postOpGas || '65000');
      const estimatedTotalGas = 320_000n + postOpGas;
      const nativeCostWei = estimatedTotalGas * gasPrices.fast.maxFeePerGas;
      const baseGasFeeRaw = (nativeCostWei * BigInt(resolvedGasToken.exchangeRate)) / 10n ** 18n;
      const breakdown = computeGasServiceFeeBreakdown(
        baseGasFeeRaw,
        GASLESS_CONFIG.gasServiceSurchargeBps,
        resolvedGasToken.decimals
      );

      return {
        gasTokenSymbol: resolvedGasToken.symbol,
        gasTokenAddress: resolvedGasToken.address,
        gasTokenDecimals: resolvedGasToken.decimals,
        baseGasFeeFormatted: breakdown.baseGasFeeFormatted,
        surchargeFormatted: breakdown.surchargeFormatted,
        totalGasFeeFormatted: breakdown.totalGasFeeFormatted,
        totalGasFeeRaw: breakdown.totalGasFeeRaw.toString(),
        surchargePercent: breakdown.surchargePercent,
        paidInBuyToken:
          !buyToken.isNative &&
          buyToken.address.toLowerCase() === resolvedGasToken.address.toLowerCase(),
        paidInSellToken:
          !sellToken.isNative &&
          sellToken.address.toLowerCase() === resolvedGasToken.address.toLowerCase(),
      };
    } catch {
      return null;
    }
  }

  async buildSigningRequest(
    quote: GaslessQuote,
    walletAddress: `0x${string}`,
    _provider: Eip1193Provider,
    walletCaps: WalletCapabilities
  ): Promise<GaslessSigningRequest> {
    if (Date.now() > quote.expiresAt) {
      throw new Error('Sponsored quote expired. Please refresh.');
    }

    const delegationAddress = PIMLICO_SIMPLE_7702_ACCOUNT;
    if (!isAllowed7702Delegation(delegationAddress)) {
      throw new Error('Blocked untrusted EIP-7702 delegation address.');
    }

    const rawCalls =
      (quote.raw.calls as Array<{ to: `0x${string}`; data: `0x${string}`; value: string }>) || [];
    const calls: GaslessCall[] = rawCalls.map(c => ({
      to: c.to,
      data: c.data,
      value: BigInt(c.value || '0'),
    }));

    const rawGasTokenAddress = quote.raw.gasTokenAddress as string | undefined;
    const rawGasTokenPaymaster = quote.raw.gasTokenPaymaster as string | undefined;
    const gasTokenSymbol = (quote.raw.gasTokenSymbol as string | undefined) || 'ERC-20';
    const gasTokenDecimals =
      typeof quote.raw.gasTokenDecimals === 'number' ? quote.raw.gasTokenDecimals : 18;
    const estimatedGasFeeRaw = quote.raw.estimatedGasFeeRaw
      ? BigInt(String(quote.raw.estimatedGasFeeRaw))
      : 0n;

    let gasTokenAddress: `0x${string}` | undefined;
    let gasTokenPaymaster: `0x${string}` | undefined;
    let paymasterApprovalPrepended = false;
    let paymasterApprovalAmountRaw: bigint | undefined;

    if (rawGasTokenAddress && rawGasTokenPaymaster) {
      gasTokenAddress = getAddress(rawGasTokenAddress);
      gasTokenPaymaster = getAddress(rawGasTokenPaymaster);

      if (!hasApproveCallForSpender(calls, gasTokenAddress, gasTokenPaymaster)) {
        const thresholdRaw = parseUnits(
          GASLESS_CONFIG.paymasterApprovalThreshold,
          gasTokenDecimals
        );
        const configApproveRaw = parseUnits(
          GASLESS_CONFIG.paymasterApprovalAmount,
          gasTokenDecimals
        );
        const requiredAllowance =
          estimatedGasFeeRaw > thresholdRaw ? estimatedGasFeeRaw : thresholdRaw;
        const feeBufferRaw = estimatedGasFeeRaw * 2n;
        const approvalAmount = feeBufferRaw > configApproveRaw ? feeBufferRaw : configApproveRaw;

        const chain = VIEM_CHAINS[quote.fromChainId];
        let needsPaymasterApproval = true;
        if (chain) {
          try {
            const publicClient = createPublicClient({ chain, transport: http() });
            const currentAllowance = await publicClient.readContract({
              address: gasTokenAddress,
              abi: erc20Abi,
              functionName: 'allowance',
              args: [walletAddress, gasTokenPaymaster],
            });
            needsPaymasterApproval = currentAllowance < requiredAllowance;
          } catch {
            // If allowance check fails, safely prepend approval so paymaster postOp cannot revert
            needsPaymasterApproval = true;
          }
        }

        if (needsPaymasterApproval) {
          calls.unshift(buildErc20ApproveCall(gasTokenAddress, gasTokenPaymaster, approvalAmount));
          paymasterApprovalPrepended = true;
          paymasterApprovalAmountRaw = approvalAmount;
        }
      }
    }

    const methodMode = walletCaps.supportsPaymasterService ? 'wallet_sendCalls' : 'eip7702_userop';

    const readablePreview: Array<{ label: string; value: string }> = [
      { label: 'Account', value: `${walletAddress.slice(0, 6)}...${walletAddress.slice(-4)}` },
      { label: 'Calls', value: `${calls.length} operation(s)` },
      { label: 'Gas Fee', value: quote.feeDisplay },
    ];
    if (paymasterApprovalPrepended && paymasterApprovalAmountRaw !== undefined) {
      readablePreview.push({
        label: 'Gas Approval',
        value: `${formatTokenFeeAmount(paymasterApprovalAmountRaw, gasTokenDecimals)} ${gasTokenSymbol} allowance`,
      });
    }
    readablePreview.push(
      { label: 'Delegation', value: delegationAddress },
      { label: 'Chain', value: `${quote.fromChainId} (${toHexChainId(quote.fromChainId)})` }
    );

    return {
      providerId: this.id,
      chainId: quote.fromChainId,
      noticeTitle: 'You are signing a gasless authorization',
      noticeDescription:
        methodMode === 'wallet_sendCalls'
          ? 'Your wallet will batch these calls and Gas Station will handle the network gas fee.'
          : 'You are authorizing your smart account to execute this batch with 0 native gas.',
      noticeType: 'authorization',
      readablePreview,
      calls,
      delegationAddress,
      metadata: {
        methodMode,
        eip7702SignMethod: walletCaps.eip7702SignMethod || 'wallet_signAuthorization',
        paymasterUrl: getWalletPaymasterUrl(quote.fromChainId),
        gasTokenAddress,
        gasTokenSymbol,
        gasTokenPaymaster,
        paymasterApprovalPrepended,
        ...(paymasterApprovalAmountRaw !== undefined
          ? { paymasterApprovalAmountRaw: paymasterApprovalAmountRaw.toString() }
          : {}),
      },
    };
  }

  /**
   * Executes the signing + submission flow:
   * - If `wallet_sendCalls` w/ `paymasterService` is supported, delegates directly to the wallet.
   * - Otherwise uses the signed EIP-7702 authorization + Pimlico paymaster & bundler via permissionless.js.
   */
  async submit(
    signed: GaslessSignedPayload,
    provider: Eip1193Provider,
    _walletCaps: WalletCapabilities
  ): Promise<{ id: string; txHash?: string; userOpHash?: string }> {
    void _walletCaps;
    const { signingRequest } = signed;
    const chainId = signingRequest.chainId;

    if (
      signingRequest.delegationAddress &&
      !isAllowed7702Delegation(signingRequest.delegationAddress)
    ) {
      throw new Error('Blocked untrusted EIP-7702 delegation address.');
    }

    if (signed.bundleId) {
      return { id: signed.bundleId, userOpHash: signed.bundleId };
    }

    const chain = VIEM_CHAINS[chainId];
    if (!chain) {
      throw new Error(`Unsupported viem chain configuration for chainId ${chainId}.`);
    }

    const proxyUrl = getPimlicoProxyUrl(chainId);
    const pimlicoClient = createPimlicoClient({
      chain,
      entryPoint: PIMLICO_ENTRY_POINT,
      transport: http(proxyUrl),
    });

    const publicClient = createPublicClient({
      chain,
      transport: http(),
    });

    const calls = signingRequest.calls ?? [];
    const callData = encodeFunctionData({
      abi: SIMPLE_7702_EXECUTE_ABI,
      functionName: 'executeBatch',
      args: [
        calls.map(c => ({
          target: c.to,
          value: BigInt(c.value ?? 0n),
          data: c.data,
        })),
      ],
    });

    const sender = (await provider.request({ method: 'eth_accounts' })) as string[];
    const owner = sender?.[0] as `0x${string}` | undefined;
    if (!owner) throw new Error('No active account found on connected wallet.');

    const nonce = await publicClient.getTransactionCount({ address: owner });
    const gasPrices = await this.getCachedGasPrice(chainId, pimlicoClient);

    const userOpDraft = {
      sender: owner,
      nonce: BigInt(nonce),
      callData,
      maxFeePerGas: gasPrices.fast.maxFeePerGas,
      maxPriorityFeePerGas: gasPrices.fast.maxPriorityFeePerGas,
      signature: signed.signature as `0x${string}`,
    };

    const gasToken = signingRequest.metadata.gasTokenAddress as string | undefined;
    const paymasterData = await pimlicoClient.getPaymasterData({
      ...userOpDraft,
      entryPointAddress: ENTRY_POINT_V08,
      chainId,
      ...(gasToken ? { context: { token: getAddress(gasToken) } } : {}),
    });

    const userOpHash = await pimlicoClient.sendUserOperation({
      ...userOpDraft,
      ...paymasterData,
      entryPointAddress: ENTRY_POINT_V08,
    });

    return {
      id: userOpHash,
      userOpHash,
    };
  }

  async getStatus(
    id: string,
    chainId: number,
    provider?: Eip1193Provider
  ): Promise<GaslessStatusResult> {
    // 1. Check EIP-5792 wallet_getCallsStatus if bundleId came from wallet_sendCalls
    if (provider && !id.startsWith('0x')) {
      try {
        const statusReq = {
          method: 'wallet_getCallsStatus',
          params: [id],
        };
        console.info('[Gasless][RPC -> Wallet] Request:', statusReq);
        const res = (await provider.request(statusReq)) as
          { status?: string; receipts?: Array<{ transactionHash?: string }> } | undefined;
        console.info('[Gasless][RPC <- Wallet] wallet_getCallsStatus response:', res);

        if (res?.status === 'CONFIRMED') {
          return {
            phase: 'confirmed',
            txHash: res.receipts?.[0]?.transactionHash,
          };
        }
        return { phase: 'submitted' };
      } catch (err) {
        console.warn(
          '[Gasless][RPC <- Wallet] wallet_getCallsStatus failed, falling back to Pimlico:',
          err
        );
      }
    }

    const chain = VIEM_CHAINS[chainId];
    if (!chain) {
      return { phase: 'failed', reason: `Unsupported chain ${chainId}` };
    }

    const pimlicoClient = createPimlicoClient({
      chain,
      entryPoint: PIMLICO_ENTRY_POINT,
      transport: http(getPimlicoProxyUrl(chainId)),
    });

    try {
      const receipt = await pimlicoClient.getUserOperationReceipt({
        hash: id as `0x${string}`,
      });
      if (receipt) {
        return {
          phase: receipt.success ? 'confirmed' : 'failed',
          txHash: receipt.receipt?.transactionHash,
          userOpHash: id,
          reason: receipt.success ? undefined : 'UserOperation reverted on-chain.',
        };
      }
    } catch {
      // Receipt not yet available — still pending
    }

    return {
      phase: 'submitted',
      userOpHash: id,
    };
  }
}
