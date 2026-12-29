import type * as StellarSDK from '@stellar/stellar-sdk';

import type { PriceInfo, TokenInfo } from './stellar.types';

export interface LiquidityPoolReserve {
  asset: StellarSDK.Asset;
  amount: string;
}

export interface LiquidityPool {
  id: string;
  totalShares: string;
  reserves: LiquidityPoolReserve[];
  fee: number;
}

export interface SwapPath {
  path: StellarSDK.Asset[];
  pools: LiquidityPool[];
  estimatedOutput: string;
  priceImpact: number;
  hops: number;
}

export type StellarQuoteSource = 'SOROSWAP' | 'AQUARIUS' | 'STELLAR_AMM';

export interface RankedStellarQuote {
  source: StellarQuoteSource;
  provider: string;
  quote: SwapQuote;
  estimatedOutput: string;
  priceImpact: number;
  isBest: boolean;
  /** Percentage difference vs. the best quote (0 for best, negative for worse routes) */
  diffPct: number;
}

export interface SwapQuote {
  fromAsset: StellarSDK.Asset;
  toAsset: StellarSDK.Asset;
  inputAmount: string;
  estimatedOutput: string;
  minimumOutput: string;
  path: SwapPath;
  alternativePaths: SwapPath[];
  priceImpact: number;
  slippageTolerance: number;
  timestamp: number;
  source?: StellarQuoteSource;
  provider?: string;
  swapChainXdr?: string;
  pools?: string[];
  platform?: string;
  /** Ranked comparison across all responding Stellar providers */
  routeQuotes?: RankedStellarQuote[];
}

export interface SwapOptions {
  slippageTolerance?: number;
  maxHops?: number;
  fee?: string;
  memo?: string;
  timeout?: number;
}

export interface AmmSwapTransaction {
  id: string;
  type: 'swap';
  from: string;
  quote: SwapQuote;
  sequence: string;
  fee: string;
  memo?: string;
  timestamp: number;
  status: 'pending' | 'success' | 'failed';
  xdr: string;
  networkKey: string;
  txHash?: string;
}

export type { TokenInfo, PriceInfo };

export type TokenPlaceholder = {
  code: string;
  balance?: string;
};

export interface SwapState {
  fromToken: any | null;
  toToken: TokenInfo | null;
  fromAmount: string;
  toAmount: string;
  quote: SwapQuote | null;
  isLoading: boolean;
  error: string | null;
  slippageTolerance: number;
  transaction: AmmSwapTransaction | null;
}
