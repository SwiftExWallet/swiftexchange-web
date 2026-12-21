/**
 * Centralized configuration for Gasless (Pimlico + 1inch Fusion) caching & polling.
 * All values can be overridden via `VITE_GASLESS_*` env vars without touching code.
 */

function envPositiveInt(key: string, fallback: number): number {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env[key] as string | undefined)
      : undefined;
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export const GASLESS_CONFIG = {
  /** Cache `pimlico_getSupportedTokens` per chain (default: 15 min) */
  supportedTokensCacheTtlMs: envPositiveInt('VITE_GASLESS_SUPPORTED_TOKENS_TTL_MS', 15 * 60_000),
  /** Cache `pimlico_getTokenQuotes` per (chainId, token) (default: 45 sec) */
  tokenQuotesCacheTtlMs: envPositiveInt('VITE_GASLESS_TOKEN_QUOTES_TTL_MS', 45_000),
  /** Cache `pimlico_getUserOperationGasPrice` per chain (default: 12 sec) */
  gasPriceCacheTtlMs: envPositiveInt('VITE_GASLESS_GAS_PRICE_TTL_MS', 12_000),
  /** Polling interval for `eth_getUserOperationReceipt` / status (default: 3.5 sec) */
  receiptPollIntervalMs: envPositiveInt('VITE_GASLESS_POLL_INTERVAL_MS', 3_500),
  /** Maximum polling attempts before timeout (default: 20 -> ~70 sec) */
  receiptPollMaxAttempts: envPositiveInt('VITE_GASLESS_POLL_MAX_ATTEMPTS', 20),
  /** Minimum ERC-20 balance required to select a token for Paymaster gas */
  minGasTokenBalance: '0.05',
  /** Minimum Paymaster allowance before prepending approve() */
  paymasterApprovalThreshold: '0.1',
  /** Allowance amount granted to ERC-20 Paymaster when below threshold */
  paymasterApprovalAmount: '0.2',
} as const;
