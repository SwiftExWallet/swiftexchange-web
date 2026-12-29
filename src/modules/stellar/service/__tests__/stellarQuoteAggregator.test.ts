import * as StellarSDK from '@stellar/stellar-sdk';
import { describe, expect, it, vi } from 'vitest';

import type { SwapQuote } from '../../types/ammSwap.types';
import { getBestStellarQuote } from '../stellarQuoteAggregator';

const XLM = StellarSDK.Asset.native();
const USDC = new StellarSDK.Asset(
  'USDC',
  'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN'
);

function makeQuote(output: string, priceImpact: number, platform?: string): SwapQuote {
  return {
    fromAsset: XLM,
    toAsset: USDC,
    inputAmount: '100',
    estimatedOutput: output,
    minimumOutput: output,
    path: { path: [XLM, USDC], pools: [], estimatedOutput: output, priceImpact, hops: 1 },
    alternativePaths: [],
    priceImpact,
    slippageTolerance: 1,
    timestamp: Date.now(),
    platform,
  };
}

describe('getBestStellarQuote', () => {
  it('picks the highest estimatedOutput across Soroswap, Aquarius, and Horizon AMM', async () => {
    const soroswapService = {
      getQuote: vi.fn().mockResolvedValue(makeQuote('9.8', 0.3, 'amm')),
    } as any;
    const aquariusService = {
      getQuote: vi.fn().mockResolvedValue(makeQuote('10.2', 0.2)),
    } as any;
    const ammService = {
      getSwapQuote: vi.fn().mockResolvedValue(makeQuote('9.5', 0.4)),
    } as any;

    const result = await getBestStellarQuote({
      horizonUrl: 'https://horizon.stellar.org',
      networkPassphrase: StellarSDK.Networks.PUBLIC,
      fromAsset: XLM,
      toAsset: USDC,
      amount: '100',
      slippageTolerance: 1,
      soroswapService,
      aquariusService,
      ammService,
    });

    expect(result.bestQuote?.source).toBe('AQUARIUS');
    expect(result.bestQuote?.estimatedOutput).toBe('10.2');
    expect(result.allQuotes).toHaveLength(3);
    expect(result.allQuotes[0].isBest).toBe(true);
    expect(result.allQuotes[0].diffPct).toBe(0);
    expect(result.allQuotes[1].source).toBe('SOROSWAP');
    expect(result.allQuotes[1].diffPct).toBeLessThan(0);
    expect(result.allQuotes[2].source).toBe('STELLAR_AMM');
    expect(result.bestQuote?.routeQuotes).toHaveLength(3);
  });

  it('breaks ties by lowest priceImpact', async () => {
    const result = await getBestStellarQuote({
      horizonUrl: 'https://horizon.stellar.org',
      networkPassphrase: StellarSDK.Networks.PUBLIC,
      fromAsset: XLM,
      toAsset: USDC,
      amount: '100',
      slippageTolerance: 1,
      soroswapService: { getQuote: vi.fn().mockResolvedValue(makeQuote('10.0', 0.5)) } as any,
      aquariusService: { getQuote: vi.fn().mockResolvedValue(makeQuote('10.0', 0.1)) } as any,
      ammService: { getSwapQuote: vi.fn().mockResolvedValue(makeQuote('10.0', 0.8)) } as any,
    });

    expect(result.bestQuote?.source).toBe('AQUARIUS');
    expect(result.allQuotes.map(q => q.source)).toEqual(['AQUARIUS', 'SOROSWAP', 'STELLAR_AMM']);
  });

  it('ignores failed or timed-out providers and returns the remaining best quote', async () => {
    const result = await getBestStellarQuote({
      horizonUrl: 'https://horizon.stellar.org',
      networkPassphrase: StellarSDK.Networks.PUBLIC,
      fromAsset: XLM,
      toAsset: USDC,
      amount: '100',
      slippageTolerance: 1,
      timeoutMs: 30,
      soroswapService: {
        getQuote: vi.fn().mockImplementation(() => new Promise(() => {})), // hangs -> timeout
      } as any,
      aquariusService: {
        getQuote: vi.fn().mockRejectedValue(new Error('Aquarius down')),
      } as any,
      ammService: {
        getSwapQuote: vi.fn().mockResolvedValue(makeQuote('9.1', 0.3)),
      } as any,
    });

    expect(result.bestQuote?.source).toBe('STELLAR_AMM');
    expect(result.allQuotes).toHaveLength(1);
    expect(result.errors.SOROSWAP).toContain('timed out');
    expect(result.errors.AQUARIUS).toContain('Aquarius down');
  });

  it('returns null and errors map when all providers fail or return invalid output', async () => {
    const result = await getBestStellarQuote({
      horizonUrl: 'https://horizon.stellar.org',
      networkPassphrase: StellarSDK.Networks.PUBLIC,
      fromAsset: XLM,
      toAsset: USDC,
      amount: '100',
      slippageTolerance: 1,
      soroswapService: { getQuote: vi.fn().mockResolvedValue(makeQuote('0', 0)) } as any,
      aquariusService: { getQuote: vi.fn().mockRejectedValue(new Error('no pool')) } as any,
      ammService: { getSwapQuote: vi.fn().mockRejectedValue(new Error('no liquidity')) } as any,
    });

    expect(result.bestQuote).toBeNull();
    expect(result.allQuotes).toHaveLength(0);
    expect(result.errors.SOROSWAP).toBeTruthy();
    expect(result.errors.AQUARIUS).toBeTruthy();
    expect(result.errors.STELLAR_AMM).toBeTruthy();
  });

  it('short-circuits cleanly when AbortSignal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    const soroFn = vi.fn();
    const result = await getBestStellarQuote({
      horizonUrl: 'https://horizon.stellar.org',
      networkPassphrase: StellarSDK.Networks.PUBLIC,
      fromAsset: XLM,
      toAsset: USDC,
      amount: '100',
      slippageTolerance: 1,
      signal: controller.signal,
      soroswapService: { getQuote: soroFn } as any,
      aquariusService: { getQuote: vi.fn() } as any,
      ammService: { getSwapQuote: vi.fn() } as any,
    });

    expect(soroFn).not.toHaveBeenCalled();
    expect(result.bestQuote).toBeNull();
    expect(result.allQuotes).toHaveLength(0);
  });
});
