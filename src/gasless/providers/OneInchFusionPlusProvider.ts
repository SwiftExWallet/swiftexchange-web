import { ethers } from 'ethers';

import { getChainById } from '../../modules/evm/utils/Chainregistry';
import { fetchApiResponseFromProxy } from '../../service/apiService';
import { isFusionChainSupported, toHexChainId } from '../capabilities';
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
import { ONEINCH_LIMIT_ORDER_PROTOCOL } from './OneInchFusionProvider';

const AGGREGATOR_NATIVE = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';

const ERC20_ALLOWANCE_ABI = [
  'function allowance(address owner, address spender) view returns (uint256)',
];

function get1InchChainSymbol(chainId: number): string {
  const chain = getChainById(chainId);
  const symbol = (chain?.symbol || chain?.nativeCurrency?.symbol || 'ETH').toUpperCase();
  if (symbol === 'BNB' || symbol === 'BINANCE') return 'BSC';
  if (symbol === 'POLYGON') return 'POL';
  if (symbol === 'OPTIMISM' || symbol === 'OP') return 'OPT';
  if (symbol === 'XDAI' || symbol === 'GNOSIS') return 'GNO';
  return symbol;
}

function normalizeAddress(token: GaslessTokenInfo): string {
  return token.isNative ? AGGREGATOR_NATIVE : token.address;
}

export class OneInchFusionPlusProvider implements GaslessProvider {
  readonly id = 'oneinch_fusion_plus' as const;
  readonly label = '1inch Fusion+ (Cross-Chain Gasless)';

  async isSupported(
    chainId: number,
    token: GaslessTokenInfo,
    _walletCaps: WalletCapabilities,
    toChainId?: number
  ): Promise<{ supported: boolean; reason?: string }> {
    if (!toChainId || toChainId === chainId) {
      return { supported: false, reason: '1inch Fusion+ is for cross-chain EVM swaps.' };
    }
    if (!isFusionChainSupported(chainId) || !isFusionChainSupported(toChainId)) {
      return {
        supported: false,
        reason: `1inch Fusion+ is not supported between chain ${chainId} and ${toChainId}.`,
      };
    }
    if (token.isNative) {
      return {
        supported: false,
        reason:
          'Cross-chain Fusion+ from native gas token requires an escrow deposit tx (not 0-gas).',
      };
    }
    return { supported: true };
  }

  async quote(request: GaslessQuoteRequest): Promise<GaslessQuote> {
    if (request.fromChainId === request.toChainId) {
      throw new Error(
        'OneInchFusionPlusProvider requires different source and destination chains.'
      );
    }

    const tokenIn = normalizeAddress(request.sellToken);
    const tokenOut = normalizeAddress(request.buyToken);
    const srcChain = get1InchChainSymbol(request.fromChainId);
    const dstChain = get1InchChainSymbol(request.toChainId);

    const hasValidFusionPlusQuote =
      request.rawQuote &&
      typeof request.rawQuote === 'object' &&
      ('quoteId' in request.rawQuote ||
        'presets' in request.rawQuote ||
        'recommended_preset' in request.rawQuote);

    const rawData = hasValidFusionPlusQuote
      ? request.rawQuote!
      : await (async () => {
          const res = await fetchApiResponseFromProxy<Record<string, unknown>>(
            '/swap/1inch/fusion-plus/getSwapQuote',
            'POST',
            {
              srcChain,
              dstChain,
              srcTokenAddress: tokenIn,
              dstTokenAddress: tokenOut,
              walletAddress: request.senderAddress,
              amount: request.amount,
            }
          );
          const data = (res.data as Record<string, unknown>)?.data || res.data;
          if (!data || typeof data !== 'object') {
            throw new Error('No 1inch Fusion+ quote received');
          }
          return data as Record<string, unknown>;
        })();

    const presetKey = request.preset || (rawData.recommended_preset as string) || 'fast';
    const presets = rawData.presets as Record<string, Record<string, unknown>> | undefined;
    const presetObj = presets?.[presetKey];

    const estimatedBuyAmountRaw = String(
      presetObj?.auctionStartAmount || rawData.dstTokenAmount || rawData.toTokenAmount || '0'
    );
    const minBuyAmountRaw = String(presetObj?.auctionEndAmount || estimatedBuyAmountRaw);
    const durationSec = Number(presetObj?.auctionDuration || 180);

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
      routeSummary: `1inch Fusion+ (${srcChain} → ${dstChain})`,
      expiresAt: Date.now() + Math.min(durationSec, 60) * 1000,
      requiresApproval: !request.sellToken.isNative,
      supportsPermit: false,
      raw: {
        ...rawData,
        preset: presetKey,
        srcChain,
        dstChain,
        secretCount: Number(presetObj?.secretsCount || presetObj?.secretCount || 1),
      },
    };
  }

  /**
   * Builds the 1inch Fusion+ typed-data order after the token approval confirms on-chain.
   */
  async buildOrderAfterApproval(
    approvalSigningRequest: GaslessSigningRequest,
    walletAddress: `0x${string}`
  ): Promise<GaslessSigningRequest> {
    const meta = approvalSigningRequest.metadata;
    const chainId = approvalSigningRequest.chainId;
    const quoteId = String(meta.quoteId || '');
    const secretCount = Number(meta.secretCount || 1);
    const sellFormatted = String(meta.sellFormatted || '');
    const buyFormatted = String(meta.buyFormatted || '');
    const sellSymbol = String(meta.sellSymbol || '');
    const buySymbol = String(meta.buySymbol || '');
    const feeDisplay = String(meta.feeDisplay || '0 (Resolver-paid)');
    const routeSummary = String(meta.routeSummary || '1inch Fusion+');

    const res = await fetchApiResponseFromProxy<Record<string, unknown>>(
      '/swap/1inch/buildFusionPlusOrder',
      'POST',
      {
        quoteId,
        walletAddress,
        secretCount,
      }
    );

    const data = ((res.data as Record<string, unknown>)?.data || res.data) as Record<
      string,
      unknown
    >;
    const typedData = data?.typedData as GaslessSigningRequest['typedData'] | undefined;
    const orderHash = String(data?.orderHash || '');

    if (!typedData || !orderHash) {
      throw new Error('Failed to build 1inch Fusion+ typed data order after approval.');
    }

    if (typedData.domain?.chainId !== undefined && Number(typedData.domain.chainId) !== chainId) {
      throw new Error(
        `Order domain chainId (${String(typedData.domain.chainId)}) does not match source chain (${chainId}).`
      );
    }

    return {
      providerId: this.id,
      chainId,
      noticeTitle: 'Step 2 of 2: Sign cross-chain gasless order',
      noticeDescription:
        'Approval confirmed! Sign this order off-chain (0 gas). A 1inch Fusion+ resolver will fill it across chains.',
      noticeType: 'order',
      readablePreview: [
        { label: 'Sell', value: `${sellFormatted} ${sellSymbol}` },
        { label: 'Est. Receive', value: `${buyFormatted} ${buySymbol}` },
        { label: 'Route', value: routeSummary },
        { label: 'Network Fee', value: feeDisplay },
        {
          label: 'Source Chain',
          value: `${String(meta.chain)} (${toHexChainId(chainId)})`,
        },
      ],
      typedData,
      metadata: {
        orderHash,
        quoteId,
        extension: data.extension || '0x',
        order: typedData.message,
        chain: meta.chain,
        toChain: meta.toChain,
        needsOnChainApproval: false,
        canPermit: false,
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
      throw new Error('Cross-chain quote expired. Please refresh and try again.');
    }

    const quoteId = String(quote.raw.quoteId || '');
    if (!quoteId) {
      throw new Error('Missing quoteId for 1inch Fusion+ order.');
    }

    const sellFormatted = ethers.formatUnits(quote.sellAmountRaw, quote.sellToken.decimals);
    const buyFormatted = ethers.formatUnits(quote.estimatedBuyAmountRaw, quote.buyToken.decimals);
    const secretCount = Number(quote.raw.secretCount || 1);

    let needsOnChainApproval = false;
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
    }

    if (needsOnChainApproval) {
      const canSponsorApprove = Boolean(
        walletCaps?.supportsPaymasterService || walletCaps?.supportsEip7702
      );
      if (!canSponsorApprove) {
        throw Object.assign(
          new Error(
            `${quote.sellToken.symbol} requires a 1st-time on-chain approval for cross-chain Fusion+, and this wallet does not support EIP-7702 or ERC-7677 paymasterService. Use Standard Swap to approve once, then future swaps can be 0-gas.`
          ),
          { fallbackToNormal: true }
        );
      }

      return {
        providerId: this.id,
        chainId: quote.fromChainId,
        noticeTitle: 'Step 1 of 2: Approve token (Gasless)',
        noticeDescription:
          'Sponsor the 1st-time token approval via Gas Station first, then sign the 1inch Fusion+ cross-chain order.',
        noticeType: 'order',
        readablePreview: [
          { label: 'Sell', value: `${sellFormatted} ${quote.sellToken.symbol}` },
          { label: 'Est. Receive', value: `${buyFormatted} ${quote.buyToken.symbol}` },
          { label: 'Approval', value: '1st-time On-chain (Gas Station)' },
          { label: 'Route', value: quote.routeSummary },
          { label: 'Network Fee', value: quote.feeDisplay },
          {
            label: 'Source Chain',
            value: `${String(quote.raw.srcChain)} (${toHexChainId(quote.fromChainId)})`,
          },
        ],
        metadata: {
          approveStep: true,
          needsOnChainApproval: true,
          canPermit: false,
          quoteId,
          secretCount,
          chain: quote.raw.srcChain,
          toChain: quote.raw.dstChain,
          sellFormatted,
          buyFormatted,
          sellSymbol: quote.sellToken.symbol,
          buySymbol: quote.buyToken.symbol,
          feeDisplay: quote.feeDisplay,
          routeSummary: quote.routeSummary,
        },
      };
    }

    const res = await fetchApiResponseFromProxy<Record<string, unknown>>(
      '/swap/1inch/buildFusionPlusOrder',
      'POST',
      {
        quoteId,
        walletAddress,
        secretCount,
      }
    );

    const data = ((res.data as Record<string, unknown>)?.data || res.data) as Record<
      string,
      unknown
    >;
    const typedData = data?.typedData as GaslessSigningRequest['typedData'] | undefined;
    const orderHash = String(data?.orderHash || '');

    if (!typedData || !orderHash) {
      throw new Error('Failed to build 1inch Fusion+ typed data order.');
    }

    if (
      typedData.domain?.chainId !== undefined &&
      Number(typedData.domain.chainId) !== quote.fromChainId
    ) {
      throw new Error(
        `Order domain chainId (${String(typedData.domain.chainId)}) does not match source chain (${quote.fromChainId}).`
      );
    }

    return {
      providerId: this.id,
      chainId: quote.fromChainId,
      noticeTitle: 'You are signing a cross-chain gasless order',
      noticeDescription:
        'A 1inch Fusion+ resolver will bridge and settle your swap across chains without native gas.',
      noticeType: 'order',
      readablePreview: [
        { label: 'Sell', value: `${sellFormatted} ${quote.sellToken.symbol}` },
        { label: 'Est. Receive', value: `${buyFormatted} ${quote.buyToken.symbol}` },
        { label: 'Route', value: quote.routeSummary },
        { label: 'Network Fee', value: quote.feeDisplay },
        {
          label: 'Source Chain',
          value: `${String(quote.raw.srcChain)} (${toHexChainId(quote.fromChainId)})`,
        },
      ],
      typedData,
      metadata: {
        orderHash,
        quoteId,
        extension: data.extension || '0x',
        order: typedData.message,
        chain: quote.raw.srcChain,
        toChain: quote.raw.dstChain,
        needsOnChainApproval: false,
        canPermit: false,
      },
    };
  }

  async submit(signed: GaslessSignedPayload): Promise<{ id: string; orderHash?: string }> {
    const meta = signed.signingRequest.metadata;
    const orderHash = String(meta.orderHash || '');

    const res = await fetchApiResponseFromProxy<Record<string, unknown>>(
      '/swap/1inch/submitFusionPlusOrder',
      'POST',
      {
        chain: meta.chain,
        toChain: meta.toChain,
        order: meta.order,
        signature: signed.signature,
        extension: meta.extension,
        quoteId: meta.quoteId,
        orderHash,
      }
    );

    const data = ((res.data as Record<string, unknown>)?.data || res.data) as Record<
      string,
      unknown
    >;
    if (data?.success === false || data?.error) {
      throw new Error(
        String(data.message || data.error || '1inch Fusion+ order submission failed')
      );
    }

    return {
      id: orderHash,
      orderHash,
    };
  }

  async getStatus(id: string): Promise<GaslessStatusResult> {
    return {
      phase: 'confirmed',
      orderHash: id,
    };
  }
}
