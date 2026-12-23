// Gasless caching & polling config (override via VITE_GASLESS_* env vars)

function envPositiveInt(key: string, fallback: number): number {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env[key] as string | undefined)
      : undefined;
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function envNonNegativeInt(key: string, fallback: number): number {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env[key] as string | undefined)
      : undefined;
  const parsed = raw !== undefined && raw !== '' ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
}

export type GaslessSameChainRoute = 'uniswap' | 'fusion' | 'best';

function envSameChainRoute(key: string, fallback: GaslessSameChainRoute): GaslessSameChainRoute {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env[key] as string | undefined)?.trim().toLowerCase()
      : undefined;
  if (raw === 'uniswap' || raw === 'fusion' || raw === 'best') return raw;
  return fallback;
}

export const GASLESS_CONFIG = {
  // Default same-chain gasless route ('uniswap' avoids burning 1inch credits on every quote)
  sameChainDefaultRoute: envSameChainRoute('VITE_GASLESS_SAME_CHAIN_ROUTE', 'uniswap'),
  supportedTokensCacheTtlMs: envPositiveInt('VITE_GASLESS_SUPPORTED_TOKENS_TTL_MS', 15 * 60_000),
  tokenQuotesCacheTtlMs: envPositiveInt('VITE_GASLESS_TOKEN_QUOTES_TTL_MS', 45_000),
  gasPriceCacheTtlMs: envPositiveInt('VITE_GASLESS_GAS_PRICE_TTL_MS', 12_000),
  errorCooldownMs: envPositiveInt('VITE_GASLESS_ERROR_COOLDOWN_MS', 60_000),
  receiptPollIntervalMs: envPositiveInt('VITE_GASLESS_POLL_INTERVAL_MS', 3_500),
  receiptPollMaxAttempts: envPositiveInt('VITE_GASLESS_POLL_MAX_ATTEMPTS', 20),
  // Extra fee in bps. Default 0 because Pimlico's exchangeRate already includes their 10% fee.
  gasServiceSurchargeBps: envNonNegativeInt('VITE_GASLESS_PIMLICO_SURCHARGE_BPS', 0),
  minGasTokenBalance: '0.05',
  paymasterApprovalThreshold: '0.1',
  paymasterApprovalAmount: '0.2',
} as const;
