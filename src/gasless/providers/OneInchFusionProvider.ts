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

export class OneInchFusionProvider implements GaslessProvider {
  readonly id = 'oneinch_fusion' as const;
  readonly label = '1inch Fusion (Gasless)';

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

    const rawData =
      request.rawQuote ||
      (await (async () => {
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
      })());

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

  async buildSigningRequest(
    quote: GaslessQuote,
    walletAddress: `0x${string}`,
    provider: Eip1193Provider
  ): Promise<GaslessSigningRequest> {
    if (Date.now() > quote.expiresAt) {
      throw new Error('Quote expired. Please refresh and try again.');
    }

    // Check current allowance & EIP-2612 permit support
    let needsOnChainApproval = false;
    let canPermit = false;
    if (!quote.sellToken.isNative) {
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

    const sellFormatted = ethers.formatUnits(quote.sellAmountRaw, quote.sellToken.decimals);
    const buyFormatted = ethers.formatUnits(quote.estimatedBuyAmountRaw, quote.buyToken.decimals);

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
