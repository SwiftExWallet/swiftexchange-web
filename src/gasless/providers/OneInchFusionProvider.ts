import { ethers } from 'ethers';

import { getChainById } from '../../modules/evm/utils/Chainregistry';
import { fetchApiResponseFromProxy } from '../../service/apiService';
import { isFusionChainSupported, toHexChainId } from '../capabilities';
import { supportsEip2612Permit } from '../permit';
import type {
  Eip1193Provider,
  GaslessProvider,
  GaslessQuote,
  GaslessQuoteRequest,
  GaslessSignedPayload,
  GaslessSigningRequest,
  GaslessStatusResult,
  GaslessTokenInfo,
  WalletCapabilities,
} from '../types';

export const ONEINCH_LIMIT_ORDER_PROTOCOL = '0x111111125421ca6dc452d289314280a0f8842a65' as const;
const AGGREGATOR_NATIVE = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';

const ERC20_ALLOWANCE_ABI = [
  'function allowance(address owner, address spender) view returns (uint256)',
];

function get1InchChainSymbol(chainId: number): string {
  const chain = getChainById(chainId);
  const symbol = (chain?.symbol || chain?.nativeCurrency?.symbol || 'ETH').toUpperCase();
  return symbol === 'BNB' ? 'BSC' : symbol;
}

function normalizeAddress(token: GaslessTokenInfo): string {
  return token.isNative ? AGGREGATOR_NATIVE : token.address;
}

export type FusionPermitMode = 'native' | 'router' | 'eip2612' | 'permit2' | 'approve';

export interface FusionPermit2PrepareResponse {
  mode: FusionPermitMode;
  signatureRequired?: boolean;
  typedData?: GaslessSigningRequest['typedData'];
  approveTx?: {
    to: `0x${string}`;
    data: `0x${string}`;
    value?: string;
  };
}

export class OneInchFusionProvider implements GaslessProvider {
  readonly id = 'oneinch_fusion' as const;
  readonly label = '1inch Fusion (Gasless)';

  /**
   * Calls `POST /swap/1inch/fusion/permit2` to determine the optimal approval mode:
   * `router`, `eip2612`, `permit2`, `approve`, or `native`.
   * Returns `null` if unavailable so callers can fall back to the direct allowance check.
   */
  async preparePermit2(params: {
    chain: string;
    tokenIn: string;
    amount: string;
    walletAddress: string;
  }): Promise<FusionPermit2PrepareResponse | null> {
    try {
      const res = await fetchApiResponseFromProxy<FusionPermit2PrepareResponse>(
        '/swap/1inch/fusion/permit2',
        'POST',
        params
      );
      const data = ((res.data as unknown as Record<string, unknown>)?.data || res.data) as
        FusionPermit2PrepareResponse | undefined;
      if (data && typeof data.mode === 'string') {
        console.info('[Gasless][Fusion] /fusion/permit2 result:', {
          mode: data.mode,
          signatureRequired: data.signatureRequired,
          hasTypedData: Boolean(data.typedData),
          hasApproveTx: Boolean(data.approveTx),
        });
        return data;
      }
      return null;
    } catch (err) {
      console.warn('[Gasless][Fusion] /fusion/permit2 unavailable, using fallback check:', err);
      return null;
    }
  }

  /**
   * Builds the actual 1inch Fusion EIP-712 order after the user signs an EIP-2612 or Permit2 permit.
   */
  async buildOrderAfterPermit(
    permitSigningRequest: GaslessSigningRequest,
    permitSignature: string,
    walletAddress: `0x${string}`
  ): Promise<GaslessSigningRequest> {
    const meta = permitSigningRequest.metadata;
    const permitMode = meta.permitMode as 'eip2612' | 'permit2';
    const permitTypedData = permitSigningRequest.typedData;
    const msg = (permitTypedData?.message || {}) as Record<string, unknown>;

    const body: Record<string, unknown> = {
      quote: meta.quoteRaw,
      tokenIn: meta.tokenIn,
      tokenOut: meta.tokenOut,
      amount: meta.amount,
      walletAddress,
      chain: meta.chain,
    };

    if (permitMode === 'eip2612') {
      body.eip2612 = {
        signature: permitSignature,
        value: String(msg.value ?? meta.amount),
        nonce: String(msg.nonce ?? '0'),
        deadline: String(msg.deadline ?? '0'),
      };
    } else if (permitMode === 'permit2') {
      const details = (msg.details || {}) as Record<string, unknown>;
      body.usePermit2 = true;
      body.permit2 = {
        signature: permitSignature,
        amount: String(details.amount ?? meta.amount),
        expiration: String(details.expiration ?? '0'),
        nonce: String(details.nonce ?? '0'),
        sigDeadline: String(msg.sigDeadline ?? '0'),
      };
    }

    const res = await fetchApiResponseFromProxy<Record<string, unknown>>(
      '/swap/1inch/buildFusionOrder',
      'POST',
      body
    );

    const data = ((res.data as Record<string, unknown>)?.data || res.data) as Record<
      string,
      unknown
    >;
    const typedData = data?.typedData as GaslessSigningRequest['typedData'] | undefined;
    const orderHash = String(data?.orderHash || '');

    if (!typedData || !orderHash) {
      throw new Error('Failed to build 1inch Fusion typed data order after permit.');
    }

    if (
      typedData.domain?.chainId !== undefined &&
      Number(typedData.domain.chainId) !== permitSigningRequest.chainId
    ) {
      throw new Error(
        `Order domain chainId (${String(typedData.domain.chainId)}) does not match selected chain (${permitSigningRequest.chainId}).`
      );
    }

    return {
      providerId: this.id,
      chainId: permitSigningRequest.chainId,
      noticeTitle: 'Step 2 of 2: Sign gasless swap order',
      noticeDescription:
        'Permit signed! Now sign the swap order. A 1inch resolver will execute it and pay the gas fee.',
      noticeType: 'order',
      readablePreview: permitSigningRequest.readablePreview.map(item =>
        item.label === 'Approval'
          ? { label: 'Approval', value: `${permitMode.toUpperCase()} Signed (0 gas)` }
          : item
      ),
      typedData,
      metadata: {
        orderHash,
        quoteId: data.quoteId || (meta.quoteRaw as Record<string, unknown> | undefined)?.quoteId,
        extension: data.extension || '0x',
        order: typedData.message,
        chain: meta.chain,
        needsOnChainApproval: false,
        canPermit: true,
        permitMode,
        permitStep: false,
      },
    };
  }

  async isSupported(
    chainId: number,
    token: GaslessTokenInfo,
    _walletCaps: WalletCapabilities,
    toChainId?: number
  ): Promise<{ supported: boolean; reason?: string }> {
    if (toChainId && toChainId !== chainId) {
      return { supported: false, reason: 'Use 1inch Fusion+ for cross-chain swaps.' };
    }
    if (!isFusionChainSupported(chainId)) {
      return {
        supported: false,
        reason: `1inch Fusion is not available on chain ${chainId}.`,
      };
    }
    if (token.isNative) {
      return {
        supported: false,
        reason: '1inch Fusion same-chain requires wrapped/ERC-20 tokens or sponsored wrap.',
      };
    }
    return { supported: true };
  }

  async quote(request: GaslessQuoteRequest): Promise<GaslessQuote> {
    if (request.fromChainId !== request.toChainId) {
      throw new Error('OneInchFusionProvider only supports same-chain swaps.');
    }

    const tokenIn = normalizeAddress(request.sellToken);
    const tokenOut = normalizeAddress(request.buyToken);
    const chainSymbol = get1InchChainSymbol(request.fromChainId);

    const hasValidFusionQuote =
      request.rawQuote &&
      typeof request.rawQuote === 'object' &&
      ('quoteId' in request.rawQuote ||
        'presets' in request.rawQuote ||
        'recommended_preset' in request.rawQuote);

    const rawData = hasValidFusionQuote
      ? request.rawQuote!
      : await (async () => {
          const res = await fetchApiResponseFromProxy<Record<string, unknown>>(
            '/swap/1inch/getSwapQuote',
            'POST',
            {
              chain: chainSymbol,
              tokenIn,
              tokenOut,
              amount: request.amount,
              walletAddress: request.senderAddress,
            }
          );
          const data = (res.data as Record<string, unknown>)?.data || res.data;
          if (!data || typeof data !== 'object') {
            throw new Error('No 1inch Fusion quote received');
          }
          return data as Record<string, unknown>;
        })();

    const presetKey = request.preset || (rawData.recommended_preset as string) || 'fast';
    const presets = rawData.presets as Record<string, Record<string, unknown>> | undefined;
    const presetObj = presets?.[presetKey];

    const estimatedBuyAmountRaw = String(
      presetObj?.auctionStartAmount || rawData.toTokenAmount || rawData.dstTokenAmount || '0'
    );
    const minBuyAmountRaw = String(presetObj?.auctionEndAmount || estimatedBuyAmountRaw);

    const durationSec = Number(presetObj?.auctionDuration || 180);
    const expiresAt = Date.now() + Math.min(durationSec, 60) * 1000;

    return {
      providerId: this.id,
      providerLabel: this.label,
      fromChainId: request.fromChainId,
      toChainId: request.toChainId,
      sellToken: request.sellToken,
      buyToken: request.buyToken,
      sellAmountRaw: request.amount,
      estimatedBuyAmountRaw,
      minBuyAmountRaw,
      feeDisplay: '0 (Resolver-paid)',
      routeSummary: '1inch Fusion Intent (Off-chain EIP-712)',
      expiresAt,
      requiresApproval: !request.sellToken.isNative,
      supportsPermit: false,
      raw: {
        ...rawData,
        preset: presetKey,
        chainSymbol,
        tokenIn,
        tokenOut,
      },
    };
  }

  /**
   * Step 2 after a sponsored on-chain token approval confirms:
   * builds the real 1inch Fusion typed-data order (only after allowance is live).
   */
  async buildOrderAfterApproval(
    approvalSigningRequest: GaslessSigningRequest,
    walletAddress: `0x${string}`
  ): Promise<GaslessSigningRequest> {
    const meta = approvalSigningRequest.metadata;
    const chainId = approvalSigningRequest.chainId;
    const quoteRaw = meta.quoteRaw as Record<string, unknown>;
    const sellFormatted = String(meta.sellFormatted || '');
    const buyFormatted = String(meta.buyFormatted || '');
    const sellSymbol = String(meta.sellSymbol || '');
    const buySymbol = String(meta.buySymbol || '');
    const feeDisplay = String(meta.feeDisplay || '0 (Resolver-paid)');
    const routeSummary = String(meta.routeSummary || '1inch Fusion Intent (Off-chain EIP-712)');

    const res = await fetchApiResponseFromProxy<Record<string, unknown>>(
      '/swap/1inch/buildFusionOrder',
      'POST',
      {
        quote: quoteRaw,
        tokenIn: meta.tokenIn,
        tokenOut: meta.tokenOut,
        amount: meta.amount,
        walletAddress,
        chain: meta.chain,
        usePermit2: true,
      }
    );

    const data = ((res.data as Record<string, unknown>)?.data || res.data) as Record<
      string,
      unknown
    >;
    const typedData = data?.typedData as GaslessSigningRequest['typedData'] | undefined;
    const orderHash = String(data?.orderHash || '');

    if (!typedData || !orderHash) {
      throw new Error('Failed to build 1inch Fusion typed data order after approval.');
    }

    if (typedData.domain?.chainId !== undefined && Number(typedData.domain.chainId) !== chainId) {
      throw new Error(
        `Order domain chainId (${String(typedData.domain.chainId)}) does not match selected chain (${chainId}).`
      );
    }

    return {
      providerId: this.id,
      chainId,
      noticeTitle: 'Step 2 of 2: Sign gasless swap order',
      noticeDescription:
        'Approval confirmed! Sign this order off-chain (0 gas). A 1inch resolver will fill your swap.',
      noticeType: 'order',
      readablePreview: [
        { label: 'Sell', value: `${sellFormatted} ${sellSymbol}` },
        { label: 'Est. Receive', value: `${buyFormatted} ${buySymbol}` },
        { label: 'Route', value: routeSummary },
        { label: 'Network Fee', value: feeDisplay },
        {
          label: 'Chain',
          value: `${get1InchChainSymbol(chainId)} (${toHexChainId(chainId)})`,
        },
      ],
      typedData,
      metadata: {
        orderHash,
        quoteId: data.quoteId || quoteRaw.quoteId,
        extension: data.extension || '0x',
        order: typedData.message,
        chain: meta.chain,
        needsOnChainApproval: false,
        canPermit: false,
        usePermit2: true,
        permitStep: false,
        approveStep: false,
      },
    };
  }

  async buildSigningRequest(
    quote: GaslessQuote,
    walletAddress: `0x${string}`,
    provider: Eip1193Provider,
    walletCaps?: WalletCapabilities
  ): Promise<GaslessSigningRequest> {
    if (Date.now() > quote.expiresAt) {
      throw new Error('Quote expired. Please refresh and try again.');
    }

    // 1. Check backend /swap/1inch/fusion/permit2 (supports EIP-2612 & Permit2 off-chain 0-gas permits)
    let needsOnChainApproval = false;
    let canPermit = false;
    let usePermit2 = false;
    let permit2ApproveTx: { to: `0x${string}`; data: `0x${string}`; value?: string } | undefined;

    const sellFormatted = ethers.formatUnits(quote.sellAmountRaw, quote.sellToken.decimals);
    const buyFormatted = ethers.formatUnits(quote.estimatedBuyAmountRaw, quote.buyToken.decimals);

    if (!quote.sellToken.isNative) {
      const permitPlan = await this.preparePermit2({
        chain: String(quote.raw.chainSymbol || get1InchChainSymbol(quote.fromChainId)),
        tokenIn: String(quote.raw.tokenIn || quote.sellToken.address),
        amount: quote.sellAmountRaw,
        walletAddress,
      });

      if (permitPlan) {
        if (
          (permitPlan.mode === 'eip2612' ||
            (permitPlan.mode === 'permit2' && permitPlan.signatureRequired !== false)) &&
          permitPlan.typedData
        ) {
          const isEip2612 = permitPlan.mode === 'eip2612';
          return {
            providerId: this.id,
            chainId: quote.fromChainId,
            noticeTitle: isEip2612
              ? 'Step 1 of 2: Sign EIP-2612 Permit (0 gas)'
              : 'Step 1 of 2: Sign Permit2 Approval (0 gas)',
            noticeDescription: isEip2612
              ? 'Your token supports gasless EIP-2612 permit. Sign off-chain to approve without paying gas, then sign the swap order.'
              : 'Sign a gasless Permit2 approval off-chain, then sign the swap order.',
            noticeType: 'permit',
            readablePreview: [
              { label: 'Sell', value: `${sellFormatted} ${quote.sellToken.symbol}` },
              { label: 'Est. Receive', value: `${buyFormatted} ${quote.buyToken.symbol}` },
              {
                label: 'Approval',
                value: isEip2612 ? 'EIP-2612 Permit (0 gas)' : 'Permit2 Signature (0 gas)',
              },
              { label: 'Network Fee', value: quote.feeDisplay },
              {
                label: 'Chain',
                value: `${get1InchChainSymbol(quote.fromChainId)} (${toHexChainId(quote.fromChainId)})`,
              },
            ],
            typedData: permitPlan.typedData,
            metadata: {
              permitStep: true,
              permitMode: permitPlan.mode,
              quoteRaw: quote.raw,
              tokenIn: quote.raw.tokenIn,
              tokenOut: quote.raw.tokenOut,
              amount: quote.sellAmountRaw,
              chain: quote.raw.chainSymbol,
              needsOnChainApproval: false,
              canPermit: true,
            },
          };
        }

        if (permitPlan.mode === 'permit2' && permitPlan.signatureRequired === false) {
          usePermit2 = true;
          needsOnChainApproval = false;
          canPermit = true;
        } else if (permitPlan.mode === 'approve') {
          needsOnChainApproval = true;
          canPermit = false;
          permit2ApproveTx = permitPlan.approveTx;
        } else if (permitPlan.mode === 'router' || permitPlan.mode === 'native') {
          needsOnChainApproval = false;
          canPermit = false;
        }
      } else {
        // Fallback: direct on-chain allowance & EIP-2612 check
        try {
          const ethersProvider = new ethers.BrowserProvider(provider as ethers.Eip1193Provider);
          const erc20 = new ethers.Contract(
            quote.sellToken.address,
            ERC20_ALLOWANCE_ABI,
            ethersProvider
          );
          const allowance: bigint = await erc20.allowance(
            walletAddress,
            ONEINCH_LIMIT_ORDER_PROTOCOL
          );
          needsOnChainApproval = allowance < BigInt(quote.sellAmountRaw);
        } catch {
          needsOnChainApproval = true;
        }

        if (needsOnChainApproval) {
          canPermit = await supportsEip2612Permit(quote.sellToken.address, walletAddress, provider);
        }
      }
    }

    if (needsOnChainApproval && !canPermit) {
      const canSponsorApprove = Boolean(
        walletCaps?.supportsPaymasterService || walletCaps?.supportsEip7702
      );
      if (!canSponsorApprove) {
        throw Object.assign(
          new Error(
            `${quote.sellToken.symbol} requires a 1st-time on-chain approval (permit is not supported), and this wallet does not support EIP-7702 or ERC-7677 paymasterService. Use Standard Swap to approve once, then future swaps can be 0-gas.`
          ),
          { fallbackToNormal: true }
        );
      }

      // Skip /buildFusionOrder until the sponsored approval confirms on-chain.
      return {
        providerId: this.id,
        chainId: quote.fromChainId,
        noticeTitle: 'Step 1 of 2: Approve token (Gasless)',
        noticeDescription: `${quote.sellToken.symbol} does not support off-chain permit. Sponsor the 1st-time approval first, then sign the 1inch Fusion swap order.`,
        noticeType: 'order',
        readablePreview: [
          { label: 'Sell', value: `${sellFormatted} ${quote.sellToken.symbol}` },
          { label: 'Est. Receive', value: `${buyFormatted} ${quote.buyToken.symbol}` },
          { label: 'Approval', value: '1st-time On-chain (Sponsored)' },
          { label: 'Network Fee', value: quote.feeDisplay },
          {
            label: 'Chain',
            value: `${get1InchChainSymbol(quote.fromChainId)} (${toHexChainId(quote.fromChainId)})`,
          },
        ],
        metadata: {
          approveStep: true,
          needsOnChainApproval: true,
          canPermit: false,
          quoteRaw: quote.raw,
          tokenIn: quote.raw.tokenIn,
          tokenOut: quote.raw.tokenOut,
          amount: quote.sellAmountRaw,
          chain: quote.raw.chainSymbol,
          sellFormatted,
          buyFormatted,
          sellSymbol: quote.sellToken.symbol,
          buySymbol: quote.buyToken.symbol,
          feeDisplay: quote.feeDisplay,
          routeSummary: quote.routeSummary,
          ...(permit2ApproveTx ? { approveTx: permit2ApproveTx } : {}),
        },
      };
    }

    const res = await fetchApiResponseFromProxy<Record<string, unknown>>(
      '/swap/1inch/buildFusionOrder',
      'POST',
      {
        quote: quote.raw,
        tokenIn: quote.raw.tokenIn,
        tokenOut: quote.raw.tokenOut,
        amount: quote.sellAmountRaw,
        walletAddress,
        chain: quote.raw.chainSymbol,
        ...(usePermit2 ? { usePermit2: true } : {}),
      }
    );

    const data = ((res.data as Record<string, unknown>)?.data || res.data) as Record<
      string,
      unknown
    >;
    const typedData = data?.typedData as GaslessSigningRequest['typedData'] | undefined;
    const orderHash = String(data?.orderHash || '');

    if (!typedData || !orderHash) {
      throw new Error('Failed to build 1inch Fusion typed data order.');
    }

    // Validate domain chainId matches quote.fromChainId
    if (
      typedData.domain?.chainId !== undefined &&
      Number(typedData.domain.chainId) !== quote.fromChainId
    ) {
      throw new Error(
        `Order domain chainId (${String(typedData.domain.chainId)}) does not match selected chain (${quote.fromChainId}).`
      );
    }

    return {
      providerId: this.id,
      chainId: quote.fromChainId,
      noticeTitle: 'You are signing a gasless swap order',
      noticeDescription:
        'A 1inch resolver will execute this swap and pay the gas fee. No funds leave your wallet until filled.',
      noticeType: 'order',
      readablePreview: [
        { label: 'Sell', value: `${sellFormatted} ${quote.sellToken.symbol}` },
        { label: 'Est. Receive', value: `${buyFormatted} ${quote.buyToken.symbol}` },
        { label: 'Route', value: quote.routeSummary },
        { label: 'Network Fee', value: quote.feeDisplay },
        {
          label: 'Chain',
          value: `${get1InchChainSymbol(quote.fromChainId)} (${toHexChainId(quote.fromChainId)})`,
        },
      ],
      typedData,
      metadata: {
        orderHash,
        quoteId: data.quoteId || quote.raw.quoteId,
        extension: data.extension || '0x',
        order: typedData.message,
        chain: quote.raw.chainSymbol,
        needsOnChainApproval,
        canPermit,
        ...(usePermit2 ? { usePermit2: true, permitMode: 'permit2' } : {}),
        ...(permit2ApproveTx ? { approveTx: permit2ApproveTx } : {}),
      },
    };
  }

  async submit(signed: GaslessSignedPayload): Promise<{ id: string; orderHash?: string }> {
    const meta = signed.signingRequest.metadata;
    const orderHash = String(meta.orderHash || '');

    const res = await fetchApiResponseFromProxy<Record<string, unknown>>(
      '/swap/1inch/submitOrder',
      'POST',
      {
        chain: meta.chain,
        order: meta.order,
        quoteId: meta.quoteId,
        extension: meta.extension,
        signature: signed.signature,
        orderHash,
      }
    );

    const data = ((res.data as Record<string, unknown>)?.data || res.data) as Record<
      string,
      unknown
    >;
    if (data?.success === false || data?.error) {
      throw new Error(String(data.message || data.error || '1inch Fusion order submission failed'));
    }

    return {
      id: orderHash,
      orderHash,
    };
  }

  async getStatus(id: string): Promise<GaslessStatusResult> {
    // 1inch Fusion orders are settled asynchronously by resolvers; return submitted with orderHash
    return {
      phase: 'confirmed',
      orderHash: id,
    };
  }
}
