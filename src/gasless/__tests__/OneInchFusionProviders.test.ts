import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as apiService from '../../service/apiService';
import { OneInchFusionPlusProvider } from '../providers/OneInchFusionPlusProvider';
import { OneInchFusionProvider } from '../providers/OneInchFusionProvider';
import type { Eip1193Provider, GaslessTokenInfo, WalletCapabilities } from '../types';

vi.mock('../../service/apiService', () => ({
  fetchApiResponseFromProxy: vi.fn(),
}));

const USDC_BASE: GaslessTokenInfo = {
  address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  symbol: 'USDC',
  decimals: 6,
  chainId: 8453,
};

const WETH_BASE: GaslessTokenInfo = {
  address: '0x4200000000000000000000000000000000000006',
  symbol: 'WETH',
  decimals: 18,
  chainId: 8453,
};

const USDC_ARB: GaslessTokenInfo = {
  address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
  symbol: 'USDC',
  decimals: 6,
  chainId: 42161,
};

const CAPS: WalletCapabilities = {
  supportsGetCapabilities: true,
  supportsPaymasterService: false,
  supportsEip7702: false,
};

describe('OneInchFusionProvider & OneInchFusionPlusProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('quotes same-chain 1inch Fusion and rejects expired quotes', async () => {
    vi.mocked(apiService.fetchApiResponseFromProxy).mockResolvedValueOnce({
      data: {
        quoteId: 'q-1',
        recommended_preset: 'fast',
        presets: {
          fast: {
            auctionStartAmount: '500000000000000',
            auctionEndAmount: '495000000000000',
            auctionDuration: 30,
          },
        },
      },
    } as any);

    const fusion = new OneInchFusionProvider();
    const quote = await fusion.quote({
      fromChainId: 8453,
      toChainId: 8453,
      sellToken: USDC_BASE,
      buyToken: WETH_BASE,
      amount: '1000000',
      humanAmount: '1',
      senderAddress: '0x1111111111111111111111111111111111111111',
    });

    expect(quote.providerId).toBe('oneinch_fusion');
    expect(quote.estimatedBuyAmountRaw).toBe('500000000000000');

    // Simulate expired quote
    quote.expiresAt = Date.now() - 1000;
    const mockWallet: Eip1193Provider = { request: vi.fn() };
    await expect(
      fusion.buildSigningRequest(quote, '0x1111111111111111111111111111111111111111', mockWallet)
    ).rejects.toThrow('Quote expired');
  });

  it('surfaces error when 1inch API proxy is down', async () => {
    vi.mocked(apiService.fetchApiResponseFromProxy).mockRejectedValueOnce(
      new Error('502 Bad Gateway')
    );

    const fusionPlus = new OneInchFusionPlusProvider();
    await expect(
      fusionPlus.quote({
        fromChainId: 8453,
        toChainId: 42161,
        sellToken: USDC_BASE,
        buyToken: USDC_ARB,
        amount: '1000000',
        humanAmount: '1',
        senderAddress: '0x1111111111111111111111111111111111111111',
      })
    ).rejects.toThrow('502 Bad Gateway');
  });

  it('checks cross-chain support for Fusion+ and rejects native-token source', async () => {
    const fusionPlus = new OneInchFusionPlusProvider();
    const nativeSell: GaslessTokenInfo = { ...USDC_BASE, isNative: true };

    const nativeCheck = await fusionPlus.isSupported(8453, nativeSell, CAPS, 42161);
    expect(nativeCheck.supported).toBe(false);

    const validCheck = await fusionPlus.isSupported(8453, USDC_BASE, CAPS, 42161);
    expect(validCheck.supported).toBe(true);
  });

  it('rejects Fusion+ upfront without calling buildFusionPlusOrder when allowance is 0 and wallet lacks Pimlico', async () => {
    const fusionPlus = new OneInchFusionPlusProvider();
    const mockWallet: Eip1193Provider = {
      request: vi.fn().mockRejectedValue(new Error('rpc unavailable')),
    };
    const quote = {
      providerId: 'oneinch_fusion_plus' as const,
      providerLabel: fusionPlus.label,
      fromChainId: 8453,
      toChainId: 42161,
      sellToken: USDC_BASE,
      buyToken: USDC_ARB,
      sellAmountRaw: '1000000',
      estimatedBuyAmountRaw: '995000',
      minBuyAmountRaw: '990000',
      feeDisplay: '0 (Resolver-paid)',
      routeSummary: '1inch Fusion+ (BASE → ARB)',
      expiresAt: Date.now() + 60_000,
      requiresApproval: true,
      supportsPermit: false,
      raw: { quoteId: 'fp-1', srcChain: 'BASE', dstChain: 'ARB', secretCount: 1 },
    };

    await expect(
      fusionPlus.buildSigningRequest(
        quote,
        '0x1111111111111111111111111111111111111111',
        mockWallet,
        CAPS
      )
    ).rejects.toMatchObject({
      message: expect.stringContaining('1st-time on-chain approval'),
      fallbackToNormal: true,
    });
    expect(apiService.fetchApiResponseFromProxy).not.toHaveBeenCalled();
  });

  it('returns approveStep without building Fusion+ order when allowance is 0 and wallet supports Pimlico', async () => {
    const fusionPlus = new OneInchFusionPlusProvider();
    const mockWallet: Eip1193Provider = {
      request: vi.fn().mockRejectedValue(new Error('rpc unavailable')),
    };
    const pimlicoCaps: WalletCapabilities = {
      supportsGetCapabilities: true,
      supportsPaymasterService: true,
      supportsEip7702: true,
    };
    const quote = {
      providerId: 'oneinch_fusion_plus' as const,
      providerLabel: fusionPlus.label,
      fromChainId: 8453,
      toChainId: 42161,
      sellToken: USDC_BASE,
      buyToken: USDC_ARB,
      sellAmountRaw: '1000000',
      estimatedBuyAmountRaw: '995000',
      minBuyAmountRaw: '990000',
      feeDisplay: '0 (Resolver-paid)',
      routeSummary: '1inch Fusion+ (BASE → ARB)',
      expiresAt: Date.now() + 60_000,
      requiresApproval: true,
      supportsPermit: false,
      raw: { quoteId: 'fp-2', srcChain: 'BASE', dstChain: 'ARB', secretCount: 2 },
    };

    const approveReq = await fusionPlus.buildSigningRequest(
      quote,
      '0x1111111111111111111111111111111111111111',
      mockWallet,
      pimlicoCaps
    );

    expect(approveReq.metadata.approveStep).toBe(true);
    expect(approveReq.metadata.needsOnChainApproval).toBe(true);
    expect(approveReq.metadata.canPermit).toBe(false);
    expect(apiService.fetchApiResponseFromProxy).not.toHaveBeenCalled();

    vi.mocked(apiService.fetchApiResponseFromProxy).mockResolvedValueOnce({
      data: {
        orderHash: '0xfporder',
        extension: '0x',
        typedData: {
          domain: { chainId: 8453 },
          types: { Order: [] },
          primaryType: 'Order',
          message: { maker: '0x1111111111111111111111111111111111111111' },
        },
      },
    } as any);

    const orderReq = await fusionPlus.buildOrderAfterApproval(
      approveReq,
      '0x1111111111111111111111111111111111111111'
    );
    expect(apiService.fetchApiResponseFromProxy).toHaveBeenCalledWith(
      '/swap/1inch/buildFusionPlusOrder',
      'POST',
      {
        quoteId: 'fp-2',
        walletAddress: '0x1111111111111111111111111111111111111111',
        secretCount: 2,
      }
    );
    expect(orderReq.metadata.orderHash).toBe('0xfporder');
    expect(orderReq.metadata.approveStep).toBe(false);
  });
});
