import type { Eip1193Provider, WalletCapabilities } from './types';

/**
 * Chains where Pimlico bundler/paymaster AND EIP-7702 delegation are supported.
 * Not Avalanche (43114): Pimlico answers "EIP-7702 user operations are not supported on this chain".
 * Keep in sync with the backend's `gasless-rpc.ts`.
 */
export const PIMLICO_7702_SUPPORTED_CHAINS = new Set<number>([
  1, // Ethereum Mainnet
  10, // Optimism
  56, // BNB Smart Chain
  100, // Gnosis
  137, // Polygon
  8453, // Base
  42161, // Arbitrum One
  84532, // Base Sepolia
  11155111, // Ethereum Sepolia
]);

/**
 * Chains supported by 1inch Fusion / Fusion+ (mainnet only).
 */
export const FUSION_SUPPORTED_CHAINS = new Set<number>([
  1, // Ethereum
  10, // Optimism
  56, // BSC
  100, // Gnosis
  137, // Polygon
  8453, // Base
  42161, // Arbitrum
  43114, // Avalanche
]);

export function isPimlico7702ChainSupported(chainId: number): boolean {
  return PIMLICO_7702_SUPPORTED_CHAINS.has(Number(chainId));
}

export function isFusionChainSupported(chainId: number): boolean {
  return FUSION_SUPPORTED_CHAINS.has(Number(chainId));
}

export function toHexChainId(chainId: number): `0x${string}` {
  return `0x${chainId.toString(16)}`;
}

export function parseChainId(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const parsed = raw.startsWith('0x') ? parseInt(raw, 16) : Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

// A phone wallet answers through the WalletConnect relay after checking its chains, which can take several seconds.
const CAPABILITIES_TIMEOUT_MS = 15_000;
const CAPABILITIES_TIMEOUT_MESSAGE = 'wallet_getCapabilities timed out';

// Codes that mean the wallet really has no wallet_getCapabilities (or the user refused it).
const NOT_SUPPORTED_CODES = new Set([-32601, 4200, 4001]);

/**
 * Queries EIP-5792 `wallet_getCapabilities` on the connected EIP-1193 provider
 * (extension or WalletConnect v2) to detect:
 * 1. `wallet_sendCalls` with ERC-7677 `paymasterService`
 * 2. Native or custom EIP-7702 authorization signing support
 */
export async function detectWalletCapabilities(
  provider: Eip1193Provider | null | undefined,
  address: string,
  chainId: number
): Promise<WalletCapabilities> {
  if (!provider || !address) {
    return {
      supportsGetCapabilities: false,
      supportsPaymasterService: false,
      supportsEip7702: false,
      reason: 'Wallet not connected',
    };
  }

  const hexChainId = toHexChainId(chainId);

  // Log connected wallet session & approved methods (WalletConnect or Injected)
  const wcSession = (
    provider as unknown as {
      session?: {
        peer?: { metadata?: { name?: string; url?: string } };
        namespaces?: {
          eip155?: {
            methods?: string[];
            chains?: string[];
            accounts?: string[];
            events?: string[];
          };
        };
      };
    }
  )?.session;

  if (wcSession?.namespaces?.eip155) {
    console.info('[Gasless][Wallet] Connected WalletConnect session:', {
      peerName: wcSession.peer?.metadata?.name || 'Unknown',
      peerUrl: wcSession.peer?.metadata?.url || '',
      approvedMethods: wcSession.namespaces.eip155.methods || [],
      approvedChains: wcSession.namespaces.eip155.chains || [],
      accounts: wcSession.namespaces.eip155.accounts || [],
    });
  } else {
    console.info('[Gasless][Wallet] Connected Injected/Extension provider for:', {
      address,
      chainId,
      hexChainId,
    });
  }

  const capReq = {
    method: 'wallet_getCapabilities',
    params: [address],
  };
  console.info('[Gasless][RPC -> Wallet] Request:', capReq);

  try {
    const caps = (await withTimeout(
      provider.request(capReq),
      CAPABILITIES_TIMEOUT_MS,
      CAPABILITIES_TIMEOUT_MESSAGE
    )) as Record<string, Record<string, unknown>> | null;

    console.info('[Gasless][RPC <- Wallet] wallet_getCapabilities response:', caps);

    if (!caps || typeof caps !== 'object') {
      return {
        supportsGetCapabilities: false,
        supportsPaymasterService: false,
        supportsEip7702: false,
        reason: 'Wallet returned empty capabilities',
      };
    }

    const chainCaps = caps[hexChainId] || caps[String(chainId)] || caps['0x0'] || {};
    const paymasterCap = chainCaps?.paymasterService as { supported?: boolean } | undefined;
    const eip7702Cap = chainCaps?.eip7702 as
      { supported?: boolean; method?: string } | boolean | undefined;

    const supportsPaymasterService = Boolean(paymasterCap?.supported);
    const supportsEip7702 =
      typeof eip7702Cap === 'boolean' ? eip7702Cap : Boolean(eip7702Cap?.supported);
    const eip7702SignMethod =
      typeof eip7702Cap === 'object' && eip7702Cap?.method
        ? eip7702Cap.method
        : 'wallet_signAuthorization';

    const result: WalletCapabilities = {
      supportsGetCapabilities: true,
      supportsPaymasterService,
      supportsEip7702,
      eip7702SignMethod: supportsEip7702 ? eip7702SignMethod : undefined,
      rawCapabilities: caps as Record<string, unknown>,
      reason:
        !supportsPaymasterService && !supportsEip7702
          ? 'Connected wallet does not support ERC-7677 paymasterService or EIP-7702 authorization on this chain.'
          : undefined,
    };
    console.info('[Gasless][Wallet] Parsed capabilities:', {
      chainId,
      hexChainId,
      supportsGetCapabilities: result.supportsGetCapabilities,
      supportsPaymasterService: result.supportsPaymasterService,
      supportsEip7702: result.supportsEip7702,
      eip7702SignMethod: result.eip7702SignMethod,
      reason: result.reason,
    });
    return result;
  } catch (err: unknown) {
    const e = err as { code?: number; message?: string; data?: unknown };
    console.warn('[Gasless][RPC <- Wallet] wallet_getCapabilities rejected/failed:', {
      code: e?.code,
      message: e?.message || String(err),
      data: e?.data,
    });
    // Most standard EOAs (e.g. MetaMask without 5792/7702) reject wallet_getCapabilities with -32601 / 4200
    return {
      supportsGetCapabilities: false,
      supportsPaymasterService: false,
      supportsEip7702: false,
      reason:
        e?.code === undefined && e?.message === CAPABILITIES_TIMEOUT_MESSAGE
          ? 'Your wallet did not answer in time. Keep the wallet app open and try again.'
          : e?.code !== undefined && !NOT_SUPPORTED_CODES.has(e.code) && e.message
            ? `Could not check your wallet: ${e.message}`
            : 'Wallet does not support EIP-5792 wallet_getCapabilities.',
    };
  }
}

/**
 * Ensures the connected wallet is on `targetChainId`, prompting `wallet_switchEthereumChain`
 * if needed. Throws a clear error if the user rejects (4001) or switching fails.
 */
export async function ensureWalletChain(
  provider: Eip1193Provider,
  targetChainId: number
): Promise<void> {
  console.info('[Gasless][RPC -> Wallet] Request:', { method: 'eth_chainId' });
  const rawChain = await provider.request({ method: 'eth_chainId' });
  const currentChain = parseChainId(rawChain);
  console.info('[Gasless][RPC <- Wallet] eth_chainId response:', {
    rawChain,
    currentChain,
    targetChainId,
  });

  const wcProvider = provider as unknown as {
    setDefaultChain?: (chain: string) => void;
    session?: unknown;
  };

  if (currentChain === targetChainId) {
    if (wcProvider.session && typeof wcProvider.setDefaultChain === 'function') {
      try {
        wcProvider.setDefaultChain(`eip155:${targetChainId}`);
      } catch {
        // ignore if provider expects numeric string or already set
      }
    }
    return;
  }

  try {
    const switchReq = {
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: toHexChainId(targetChainId) }],
    };
    console.info('[Gasless][RPC -> Wallet] Request:', switchReq);
    const switchRes = await provider.request(switchReq);
    console.info('[Gasless][RPC <- Wallet] wallet_switchEthereumChain response:', switchRes);
  } catch (err: unknown) {
    console.warn('[Gasless][RPC <- Wallet] wallet_switchEthereumChain error:', err);
    const code = (err as { code?: number })?.code;
    if (code === 4001) {
      throw new Error('User rejected network switch');
    }
    throw new Error(`Please switch your wallet to chain ${targetChainId} before signing.`);
  }

  const verifiedRaw = await provider.request({ method: 'eth_chainId' });
  const verified = parseChainId(verifiedRaw);
  if (verified !== targetChainId) {
    throw new Error(
      `Wallet is still on chain ${verified ?? 'unknown'} instead of ${targetChainId}.`
    );
  }

  if (wcProvider.session && typeof wcProvider.setDefaultChain === 'function') {
    try {
      wcProvider.setDefaultChain(`eip155:${targetChainId}`);
    } catch {
      // ignore
    }
  }
}

/**
 * Wraps any promise with a timeout (useful for mobile WalletConnect app-switch delays).
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage = 'Request timed out waiting for wallet response'
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
