/**
 * Thin Vercel Serverless Proxy for Pimlico Bundler & Paymaster RPC.
 * Keeps `PIMLICO_API_KEY` strictly server-side, validates chainId + RPC method,
 * and enforces per-IP rate limiting.
 */

interface IncomingReq {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface OutgoingRes {
  status: (code: number) => OutgoingRes;
  json: (data: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

const ALLOWED_CHAIN_IDS = new Set<number>([
  1, // Ethereum
  10, // Optimism
  56, // BNB Smart Chain
  100, // Gnosis
  137, // Polygon
  8453, // Base
  42161, // Arbitrum One
  43114, // Avalanche
  84532, // Base Sepolia
  11155111, // Ethereum Sepolia
]);

const ALLOWED_RPC_METHODS = new Set<string>([
  'eth_chainId',
  'eth_supportedEntryPoints',
  'eth_estimateUserOperationGas',
  'eth_sendUserOperation',
  'eth_getUserOperationByHash',
  'eth_getUserOperationReceipt',
  'pm_getPaymasterStubData',
  'pm_getPaymasterData',
  'pm_sponsorUserOperation',
  'pimlico_getUserOperationGasPrice',
  'pimlico_getUserOperationStatus',
  'pimlico_getTokenQuotes',
  'pimlico_getSupportedTokens',
]);

// Simple in-memory sliding-window rate limiter per IP (60 requests / 60s)
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 60;
const ipHits = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const timestamps = (ipHits.get(ip) ?? []).filter(ts => now - ts < RATE_LIMIT_WINDOW_MS);
  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    ipHits.set(ip, timestamps);
    return true;
  }
  timestamps.push(now);
  ipHits.set(ip, timestamps);
  return false;
}

function getClientIp(req: IncomingReq): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.length > 0) {
    return realIp.trim();
  }
  return 'unknown';
}

export default async function handler(req: IncomingReq, res: OutgoingRes): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST, OPTIONS');
    res.status(204).json({});
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const clientIp = getClientIp(req);
  if (isRateLimited(clientIp)) {
    res.status(429).json({ error: 'Too many requests. Please wait and try again.' });
    return;
  }

  const apiKey = process.env.PIMLICO_API_KEY;
  if (!apiKey) {
    res.status(503).json({ error: 'Gasless sponsorship service is not configured on the server.' });
    return;
  }

  const rawChainId = Array.isArray(req.query?.chainId) ? req.query?.chainId[0] : req.query?.chainId;
  const chainId = Number(rawChainId);

  if (!Number.isInteger(chainId) || !ALLOWED_CHAIN_IDS.has(chainId)) {
    res.status(400).json({ error: 'Unsupported or invalid chainId for Pimlico.' });
    return;
  }

  const body = req.body as { method?: unknown } | Array<{ method?: unknown }> | undefined;
  const payloads = Array.isArray(body) ? body : body ? [body] : [];

  if (payloads.length === 0) {
    res.status(400).json({ error: 'Invalid JSON-RPC payload.' });
    return;
  }

  for (const item of payloads) {
    if (!item || typeof item.method !== 'string' || !ALLOWED_RPC_METHODS.has(item.method)) {
      res
        .status(403)
        .json({ error: `RPC method not allowed: ${String(item?.method ?? 'unknown')}` });
      return;
    }
  }

  const upstreamUrl = `https://api.pimlico.io/v2/${chainId}/rpc?apikey=${encodeURIComponent(apiKey)}`;

  try {
    const upstreamRes = await fetch(upstreamUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const data = await upstreamRes.json();
    res.status(upstreamRes.status).json(data);
  } catch {
    res.status(502).json({ error: 'Failed to reach Pimlico bundler/paymaster service.' });
  }
}
