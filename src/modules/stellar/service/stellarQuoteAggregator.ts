import * as StellarSDK from '@stellar/stellar-sdk';
import BigNumber from 'bignumber.js';

import type { RankedStellarQuote, StellarQuoteSource, SwapQuote } from '../types/ammSwap.types';
import { AmmSwapService } from './ammSwapService';
import { AquariusService } from './aquariusService';
import { SoroswapService } from './soroswapService';

const DEFAULT_PROVIDER_TIMEOUT_MS = 8_000;

export interface StellarQuoteAggregatorParams {
  horizonUrl: string;
  networkPassphrase: string;
  fromAsset: any;
  toAsset: any;
  amount: string;
  slippageTolerance: number;
  userAddress?: string;
  ammService?: AmmSwapService | null;
  soroswapService?: SoroswapService | null;
  aquariusService?: AquariusService | null;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface StellarQuoteAggregationResult {
  bestQuote: SwapQuote | null;
  allQuotes: RankedStellarQuote[];
  errors: Partial<Record<StellarQuoteSource, string>>;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} quote timed out`)), ms);
    promise.then(
      val => {
        clearTimeout(timer);
        resolve(val);
      },
      err => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function toClassicAsset(asset: any): StellarSDK.Asset | null {
  if (!asset) return null;
  if (asset.asset && typeof asset.asset.isNative === 'function') return asset.asset;
  if (typeof asset.isNative === 'function') return asset;
  if (asset.isNative || asset.symbol === 'XLM' || asset.code === 'XLM') {
    return StellarSDK.Asset.native();
  }
  const code = asset.code || asset.symbol;
  const issuer = asset.issuer || (asset.address?.startsWith('G') ? asset.address : null);
  if (code && issuer && issuer.startsWith('G')) {
    try {
      return new StellarSDK.Asset(code, issuer);
    } catch {
      return null;
    }
  }
  return null;
}

function getProviderDisplayName(source: StellarQuoteSource, quote: SwapQuote): string {
  if (source === 'SOROSWAP') {
    return quote.platform?.toLowerCase() === 'sdex'
      ? 'Soroswap Router (SDEX)'
      : 'Soroswap Router (AMM)';
  }
  if (source === 'AQUARIUS') return 'Aquarius Router';
  return 'Classic Horizon AMM';
}

function isValidOutput(value: unknown): boolean {
  if (value === null || value === undefined || value === '') return false;
  const bn = new BigNumber(String(value));
  return bn.isFinite() && !bn.isNaN() && bn.isGreaterThan(0);
}

/**
 * Queries Soroswap, Aquarius, and Classic Horizon AMM in parallel with per-provider
 * timeouts, ranks valid quotes by highest output (lowest price impact tie-breaker),
 * and attaches the full comparison list onto each quote so callers can safely switch routes.
 */
export async function getBestStellarQuote(
  params: StellarQuoteAggregatorParams
): Promise<StellarQuoteAggregationResult> {
  if (params.signal?.aborted) {
    return { bestQuote: null, allQuotes: [], errors: {} };
  }

  const timeoutMs = params.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS;
  const soroService =
    params.soroswapService ?? new SoroswapService(params.horizonUrl, params.networkPassphrase);
  const aquaService =
    params.aquariusService ?? new AquariusService(params.horizonUrl, params.networkPassphrase);
  const networkKey =
    params.networkPassphrase === StellarSDK.Networks.PUBLIC ? 'mainnet' : 'testnet';
  const ammService =
    params.ammService ??
    new AmmSwapService(params.horizonUrl, params.networkPassphrase, networkKey);

  const classicFrom = toClassicAsset(params.fromAsset);
  const classicTo = toClassicAsset(params.toAsset);
  const aquaFrom = classicFrom || params.fromAsset;
  const aquaTo = classicTo || params.toAsset;

  const tasks: Array<{
    source: StellarQuoteSource;
    run: () => Promise<SwapQuote | null>;
  }> = [
    {
      source: 'SOROSWAP',
      run: () =>
        soroService.getQuote(params.fromAsset, params.toAsset, params.amount, {
          slippageTolerance: params.slippageTolerance,
          userAddress: params.userAddress,
        }),
    },
    ...(aquaFrom && aquaTo
      ? [
          {
            source: 'AQUARIUS' as const,
            run: () =>
              aquaService.getQuote(aquaFrom, aquaTo, params.amount, {
                slippageTolerance: params.slippageTolerance,
              }),
          },
        ]
      : []),
    ...(classicFrom && classicTo
      ? [
          {
            source: 'STELLAR_AMM' as const,
            run: () =>
              ammService.getSwapQuote(classicFrom, classicTo, params.amount, {
                slippageTolerance: params.slippageTolerance,
              }),
          },
        ]
      : []),
  ];

  const settled = await Promise.allSettled(
    tasks.map(async task => {
      const quote = await withTimeout(task.run(), timeoutMs, task.source);
      return { source: task.source, quote };
    })
  );

  if (params.signal?.aborted) {
    return { bestQuote: null, allQuotes: [], errors: {} };
  }

  const validEntries: Array<{
    source: StellarQuoteSource;
    provider: string;
    quote: SwapQuote;
    outputBn: BigNumber;
    priceImpact: number;
  }> = [];
  const errors: Partial<Record<StellarQuoteSource, string>> = {};

  settled.forEach((result, idx) => {
    const source = tasks[idx].source;
    if (result.status === 'rejected') {
      errors[source] =
        result.reason instanceof Error ? result.reason.message : `${source} quote failed`;
      return;
    }

    const q = result.value.quote;
    if (!q || !isValidOutput(q.estimatedOutput)) {
      errors[source] = `${source} returned no viable output`;
      return;
    }

    const provider = getProviderDisplayName(source, q);
    const normalizedQuote: SwapQuote = {
      ...q,
      source,
      provider,
    };

    validEntries.push({
      source,
      provider,
      quote: normalizedQuote,
      outputBn: new BigNumber(q.estimatedOutput),
      priceImpact: Number.isFinite(Number(q.priceImpact)) ? Number(q.priceImpact) : Infinity,
    });
  });

  if (validEntries.length === 0) {
    return { bestQuote: null, allQuotes: [], errors };
  }

  // Sort: highest estimatedOutput first; tie-break by lowest priceImpact
  validEntries.sort((a, b) => {
    const cmp = b.outputBn.comparedTo(a.outputBn);
    if (cmp !== 0 && cmp !== null) return cmp;
    return a.priceImpact - b.priceImpact;
  });

  const bestOutputBn = validEntries[0].outputBn;

  const rankedQuotes: RankedStellarQuote[] = validEntries.map((entry, idx) => {
    const diffPct =
      idx === 0 || bestOutputBn.isZero()
        ? 0
        : entry.outputBn.minus(bestOutputBn).dividedBy(bestOutputBn).times(100).toNumber();

    return {
      source: entry.source,
      provider: entry.provider,
      quote: entry.quote,
      estimatedOutput: entry.quote.estimatedOutput,
      priceImpact: Number.isFinite(entry.priceImpact) ? entry.priceImpact : 0,
      isBest: idx === 0,
      diffPct,
    };
  });

  // Attach the full ranked list onto each quote so route switching never loses the comparison
  for (const item of rankedQuotes) {
    item.quote.routeQuotes = rankedQuotes;
  }

  return {
    bestQuote: rankedQuotes[0].quote,
    allQuotes: rankedQuotes,
    errors,
  };
}
