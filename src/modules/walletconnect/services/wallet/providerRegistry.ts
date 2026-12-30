import { UniversalConnector } from '@reown/appkit-universal-connector';
import * as FreighterApi from '@stellar/freighter-api';

import { sendCustomNotification } from '../../../../service/notificationService';
import {
  REOWN_FEATURED_WALLET_IDS,
  WALLETCONNECT_METADATA,
  WALLETCONNECT_PROJECT_ID,
  buildReownNetworks,
} from '../../config/chains';
import { WALLET_METADATA_MAP } from '../../constants/Wallet';
import { extractErrorMessage, isUserRejection } from '../../utils/walletErrorHandler';
import type { DiscoveredExtension, WalletServiceContext, WalletType } from './types';

let freighterInstalledCached = false;
if (typeof window !== 'undefined') {
  FreighterApi.isConnected()
    .then(res => {
      freighterInstalledCached = typeof res === 'boolean' ? res : !!(res as any)?.isConnected;
    })
    .catch(() => {});
}

// ---------------------------------------------------------------------------
// EIP-6963 rdns → walletId mapping
// ---------------------------------------------------------------------------

const EIP6963_RDNS_MAP: Record<string, string[]> = {
  metamask: ['io.metamask', 'io.metamask.flask', 'io.metamask.mobile'],
  trust: ['com.trustwallet.app', 'com.trustwallet', 'com.trustwallet.wallet'],
  phantom: ['app.phantom'],
  rabby: ['io.rabby'],
  coinbase: ['com.coinbase.wallet'],
  rainbow: ['me.rainbow'],
  hotwallet: ['org.hot-labs'],
};

// Reverse map: rdns → walletId
const RDNS_TO_WALLET_ID: Record<string, string> = {};
for (const [walletId, rdnsList] of Object.entries(EIP6963_RDNS_MAP)) {
  for (const rdns of rdnsList) {
    RDNS_TO_WALLET_ID[rdns] = walletId;
  }
}

function isGenuineMetaMask(provider: any): boolean {
  if (!provider?.isMetaMask) return false;
  return !(
    provider.isTrust ||
    provider.isTrustWallet ||
    provider.isRabby ||
    provider.isPhantom ||
    provider.isCoinbaseWallet ||
    provider.isBraveWallet ||
    provider.isOKExWallet ||
    provider.isOkxWallet ||
    provider.isBitKeep ||
    provider.isTokenPocket ||
    provider.isEnkrypt ||
    provider.isApex ||
    provider.isHotWallet
  );
}

// ---------------------------------------------------------------------------
// Safe redirect protocol allowlist to prevent open redirect / javascript: URI execution (SEC-01)
const ALLOWED_REDIRECT_SCHEMES = new Set([
  'metamask',
  'trust',
  'phantom',
  'rainbow',
  'swiftex',
  'freighterwallet',
  'lobstr',
  'hotwallet',
  'cbwallet',
  'zerion',
  'rabby',
  'okx',
  'backpack',
]);

export function isSafeWalletRedirectUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim().toLowerCase();
  if (
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('vbscript:')
  ) {
    return false;
  }
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://localhost')) {
    return true;
  }
  const match = trimmed.match(/^([a-z0-9+.-]+):\/\//);
  if (match && match[1]) {
    return ALLOWED_REDIRECT_SCHEMES.has(match[1]);
  }
  return false;
}

export function getSessionMetadata(walletId: string, peerMetadata?: any) {
  const fallback = WALLET_METADATA_MAP[walletId] || WALLET_METADATA_MAP['walletconnect'];
  const redirect = peerMetadata?.redirect;
  const isSafe =
    typeof redirect === 'string'
      ? isSafeWalletRedirectUrl(redirect)
      : redirect?.universal
        ? isSafeWalletRedirectUrl(redirect.universal)
        : redirect?.native
          ? isSafeWalletRedirectUrl(redirect.native)
          : false;
  const safeRedirect = isSafe ? redirect : undefined;
  return {
    peerName: peerMetadata?.name || fallback?.name || walletId,
    peerIcon: peerMetadata?.icons?.[0] || fallback?.icon || '',
    peerRedirect: safeRedirect || fallback?.redirects || undefined,
  };
}

// ---------------------------------------------------------------------------
export function setupEIP6963Listener(ctx: WalletServiceContext): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('eip6963:announceProvider', (event: any) => {
    const detail = event.detail;
    if (detail?.info?.rdns && detail.provider) {
      ctx.eip6963Providers.set(detail.info.rdns, detail);
      ctx.discoveredExtensions.set(detail.info.rdns, {
        id: detail.info.rdns,
        name: detail.info.name || detail.info.rdns,
        icon: detail.info.icon || '',
        type: 'evm',
        rdns: detail.info.rdns,
        isInstalled: true,
        provider: detail.provider,
      });
    }
  });
  window.dispatchEvent(new Event('eip6963:requestProvider'));
}

function tryFindEvmProvider(ctx: WalletServiceContext, walletId: string): any | null {
  const win = window as any;

  if (ctx.eip6963Providers.has(walletId)) {
    const detail = ctx.eip6963Providers.get(walletId);
    return detail?.provider ?? (detail as any);
  }

  for (const [rdns, detail] of ctx.eip6963Providers.entries()) {
    if (
      rdns.toLowerCase().includes(walletId.toLowerCase()) ||
      detail?.info?.name?.toLowerCase().includes(walletId.toLowerCase())
    ) {
      return detail?.provider ?? (detail as any);
    }
  }

  if (walletId in EIP6963_RDNS_MAP) {
    for (const rdns of EIP6963_RDNS_MAP[walletId]) {
      if (ctx.eip6963Providers.has(rdns)) {
        const detail = ctx.eip6963Providers.get(rdns);
        return detail?.provider ?? (detail as any);
      }
    }
  }

  const injectedProviders: any[] | undefined = win.ethereum?.providers;
  if (Array.isArray(injectedProviders)) {
    const found = findInProvidersArray(injectedProviders, walletId);
    if (found) return found;
  }

  switch (walletId) {
    case 'trust':
      if (win.trustwallet) return win.trustwallet;
      break;
    case 'phantom':
      if (win.phantom?.ethereum) return win.phantom.ethereum;
      break;
    case 'swiftex':
      if (win.swiftex?.ethereum || win.swiftex) return win.swiftex?.ethereum || win.swiftex;
      break;
  }

  if (!Array.isArray(injectedProviders) && win.ethereum) {
    switch (walletId) {
      case 'metamask':
        if (isGenuineMetaMask(win.ethereum)) return win.ethereum;
        break;
      case 'trust':
        if (win.ethereum.isTrust || win.ethereum.isTrustWallet) return win.ethereum;
        break;
      case 'coinbase':
        if (win.ethereum.isCoinbaseWallet) return win.ethereum;
        break;
      case 'rabby':
        if (win.ethereum.isRabby) return win.ethereum;
        break;
      case 'rainbow':
        if (win.ethereum.isRainbow) return win.ethereum;
        break;
      case 'phantom':
        if (win.phantom?.ethereum || win.ethereum.isPhantom)
          return win.phantom?.ethereum || win.ethereum;
        break;
      case 'hotwallet':
        if (win.ethereum.isHotWallet) return win.ethereum;
        break;
      case 'swiftex':
        if (win.ethereum.isSwiftEx) return win.ethereum;
        break;
    }
  }

  return null;
}

export async function resolveEvmProvider(
  ctx: WalletServiceContext,
  walletId: string
): Promise<any | null> {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('eip6963:requestProvider'));
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const provider = tryFindEvmProvider(ctx, walletId);
    if (provider) return provider;
    if (attempt < 2 && typeof window !== 'undefined') {
      await new Promise(r => setTimeout(r, 100));
      window.dispatchEvent(new Event('eip6963:requestProvider'));
    }
  }

  return null;
}

function findInProvidersArray(providers: any[], walletId: string): any | null {
  switch (walletId) {
    case 'metamask':
      return providers.find(p => isGenuineMetaMask(p)) ?? null;
    case 'trust':
      return providers.find(p => p.isTrust || p.isTrustWallet) ?? null;
    case 'coinbase':
      return providers.find(p => p.isCoinbaseWallet) ?? null;
    case 'rabby':
      return providers.find(p => p.isRabby) ?? null;
    case 'rainbow':
      return providers.find(p => p.isRainbow) ?? null;
    case 'phantom':
      return providers.find(p => p.isPhantom) ?? null;
    case 'hotwallet':
      return providers.find(p => p.isHotWallet) ?? null;
    case 'swiftex':
      return providers.find(p => p.isSwiftEx) ?? null;
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// isExtensionInstalled / getInstalledWallets
// ---------------------------------------------------------------------------

export function isExtensionInstalled(ctx: WalletServiceContext, walletId: string): boolean {
  if (walletId === 'walletconnect') return false;
  const win = window as any;

  // Dynamic EIP-6963 check
  if (ctx.eip6963Providers.has(walletId)) return true;
  for (const [rdns, detail] of ctx.eip6963Providers.entries()) {
    if (
      rdns.toLowerCase().includes(walletId.toLowerCase()) ||
      detail?.info?.name?.toLowerCase().includes(walletId.toLowerCase())
    ) {
      return true;
    }
  }

  if (walletId in EIP6963_RDNS_MAP) {
    if (EIP6963_RDNS_MAP[walletId].some(rdns => ctx.eip6963Providers.has(rdns))) return true;
  }

  // Stellar dynamic capability check
  const stellarCandidate =
    win[walletId] || (walletId === 'freighter' ? win.freighterApi : undefined);
  if (
    stellarCandidate &&
    (typeof stellarCandidate.getPublicKey === 'function' ||
      typeof stellarCandidate.getAddress === 'function' ||
      typeof stellarCandidate.requestAccess === 'function' ||
      typeof stellarCandidate.isAllowed === 'function' ||
      typeof stellarCandidate.isConnected === 'function' ||
      typeof stellarCandidate.signTransaction === 'function' ||
      typeof stellarCandidate.sign === 'function')
  ) {
    return true;
  }

  if (walletId === 'freighter')
    return freighterInstalledCached || !!(win.freighterApi || win.freighter);
  if (walletId === 'lobstr') return !!win.lobstr;
  if (walletId === 'swiftex') return !!(win.swiftex || win.ethereum?.isSwiftEx);

  const win_ = win;
  switch (walletId) {
    case 'metamask': {
      if (Array.isArray(win_.ethereum?.providers)) {
        return !!findInProvidersArray(win_.ethereum.providers, 'metamask');
      }
      return isGenuineMetaMask(win_.ethereum);
    }
    case 'trust':
      return !!(win_.trustwallet || win_.ethereum?.isTrust || win_.ethereum?.isTrustWallet);
    case 'coinbase':
      return !!win_.ethereum?.isCoinbaseWallet;
    case 'phantom':
      return !!(win_.phantom?.ethereum || win_.ethereum?.isPhantom);
    case 'rabby':
      return !!win_.ethereum?.isRabby;
    case 'rainbow':
      return !!win_.ethereum?.isRainbow;
    case 'hotwallet':
      return !!win_.ethereum?.isHotWallet;
  }
  return false;
}

export function getInstalledWallets(ctx: WalletServiceContext): string[] {
  const win = window as any;
  const installed = new Set<string>();

  for (const [rdns] of ctx.eip6963Providers.entries()) {
    const walletId = RDNS_TO_WALLET_ID[rdns] || rdns;
    if (walletId) installed.add(walletId);
  }

  if (Array.isArray(win.ethereum?.providers)) {
    if (findInProvidersArray(win.ethereum.providers, 'metamask')) installed.add('metamask');
  } else if (isGenuineMetaMask(win.ethereum)) {
    installed.add('metamask');
  }

  if (win.ethereum?.isTrust || win.ethereum?.isTrustWallet || win.trustwallet)
    installed.add('trust');
  if (win.ethereum?.isCoinbaseWallet) installed.add('coinbase');
  if (win.phantom?.ethereum || win.ethereum?.isPhantom) installed.add('phantom');
  if (win.ethereum?.isRabby) installed.add('rabby');
  if (win.ethereum?.isRainbow) installed.add('rainbow');
  if (win.ethereum?.isHotWallet) installed.add('hotwallet');
  if (freighterInstalledCached || win.freighter || win.freighterApi) installed.add('freighter');
  if (win.lobstr) installed.add('lobstr');
  if (win.xbull) installed.add('xbull');
  if (win.albedo) installed.add('albedo');
  if (win.rabet) installed.add('rabet');
  if (win.ethereum?.isSwiftEx || win.swiftex) installed.add('swiftex');

  return Array.from(installed);
}

/**
 * Dynamically discovers any injected Stellar extension on `window`
 * based on standard capability methods (getPublicKey / signTransaction).
 */
export function discoverStellarExtensions(): DiscoveredExtension[] {
  if (typeof window === 'undefined') return [];
  const win = window as any;
  const candidates: Array<{ id: string; name: string; key: string }> = [
    { id: 'freighter', name: 'Freighter', key: 'freighterApi' },
    { id: 'freighter', name: 'Freighter', key: 'freighter' },
    { id: 'lobstr', name: 'LOBSTR', key: 'lobstr' },
    { id: 'xbull', name: 'xBull Wallet', key: 'xbull' },
    { id: 'albedo', name: 'Albedo', key: 'albedo' },
    { id: 'rabet', name: 'Rabet', key: 'rabet' },
    { id: 'hana', name: 'Hana Wallet', key: 'hana' },
    { id: 'swiftex', name: 'SwiftEx Wallet', key: 'swiftexStellar' },
  ];

  const found: DiscoveredExtension[] = [];
  const seen = new Set<string>();

  for (const item of candidates) {
    const prov = win[item.key];
    if (
      prov &&
      !seen.has(item.id) &&
      (typeof prov.getPublicKey === 'function' ||
        typeof prov.getAddress === 'function' ||
        typeof prov.requestAccess === 'function' ||
        typeof prov.isAllowed === 'function' ||
        typeof prov.isConnected === 'function' ||
        typeof prov.signTransaction === 'function' ||
        typeof prov.sign === 'function')
    ) {
      seen.add(item.id);
      const meta = WALLET_METADATA_MAP[item.id];
      found.push({
        id: item.id,
        name: meta?.name || item.name,
        icon: meta?.icon || '',
        type: 'stellar',
        isInstalled: true,
        provider: prov,
      });
    }
  }

  return found;
}

// ---------------------------------------------------------------------------
// Reown AppKit UniversalConnector creation / caching
// ---------------------------------------------------------------------------

const pendingProviderInits = new Map<string, Promise<any>>();

/**
 * Clear a cached pending-init promise so the next getOrCreateProvider creates a fresh instance.
 */
export function clearPendingProviderInit(key: string): void {
  pendingProviderInits.delete(key);
}

/**
 * Tear down a WalletConnect/Reown provider's listeners and underlying relayer transport
 * so stale WebSocket frames cannot interfere with a fresh provider on reconnect.
 */
export async function destroyProvider(provider: any): Promise<void> {
  if (!provider) return;
  try {
    provider.removeAllListeners?.();
  } catch {
    // ignore
  }
  try {
    const relayer = provider.client?.core?.relayer;
    if (relayer && typeof relayer.transportClose === 'function') {
      await relayer.transportClose();
    }
  } catch {
    // ignore
  }
}

export async function getOrCreateProvider(ctx: WalletServiceContext, key: string): Promise<any> {
  const existing = ctx.providers.get(key);
  if (existing && (existing as any).__providerKey === key) {
    const networkMismatch =
      (existing as any).__network && (existing as any).__network !== ctx.currentNetwork;
    const isExpired = existing.session
      ? Date.now() / 1000 > (existing.session?.expiry ?? 0)
      : false;

    if (networkMismatch || isExpired) {
      console.warn(
        `[WalletService] Evicting cached provider '${key}' (${networkMismatch ? 'network changed' : 'session expired'})`
      );
      try {
        existing.removeAllListeners?.();
        const existingConnector = (existing as any).__universalConnector;
        if (existingConnector?.disconnect) {
          await existingConnector.disconnect();
        } else if (existing.session) {
          await existing.disconnect();
        }
        await destroyProvider(existing);
      } catch (err) {
        console.error('[WalletService] Error disconnecting stale provider:', err);
      }
      for (const [k, p] of ctx.providers.entries()) {
        if (p === existing) ctx.providers.delete(k);
      }
      ctx.connectors?.delete(key);
    } else {
      const relayer = existing.client?.core?.relayer;
      if (relayer && !relayer.connected && typeof relayer.transportOpen === 'function') {
        await relayer.transportOpen().catch(() => {});
      }
      return existing;
    }
  }

  if (pendingProviderInits.has(key)) {
    return pendingProviderInits.get(key);
  }

  const initPromise = (async () => {
    try {
      let timeoutId: any;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error('Provider init timeout')), 20000);
      });

      const scope = (key === 'evm' || key === 'stellar' ? key : 'unified') as
        'unified' | 'evm' | 'stellar';

      try {
        const connector = await Promise.race([
          UniversalConnector.init({
            projectId: WALLETCONNECT_PROJECT_ID,
            metadata: {
              ...WALLETCONNECT_METADATA,
              name: `${WALLETCONNECT_METADATA.name} (${key})`,
            },
            networks: buildReownNetworks(ctx.currentNetwork, scope),
            modalConfig: {
              themeMode: 'dark',
              featuredWalletIds: REOWN_FEATURED_WALLET_IDS,
              enableEIP6963: false,
              enableInjected: false,
              enableCoinbase: false,
            } as any,
            providerConfig: {
              customStoragePrefix: `swiftex_${key}`,
            } as any,
          }),
          timeoutPromise,
        ]);

        const provider = connector.provider;
        wrapProviderRequests(ctx, provider);

        const debugProviderId = crypto.randomUUID();
        (provider as any).__debugProviderId = debugProviderId;
        (provider as any).__providerKey = key;
        (provider as any).__network = ctx.currentNetwork;
        (provider as any).__universalConnector = connector;

        ctx.connectors?.set(key, connector);
        ctx.providers.set(key, provider);
        return provider;
      } finally {
        clearTimeout(timeoutId);
      }
    } finally {
      pendingProviderInits.delete(key);
    }
  })();

  pendingProviderInits.set(key, initPromise);
  return initPromise;
}

// ---------------------------------------------------------------------------
// Request wrapping (signing intercept + redirect + in-flight guard)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Chain-related RPC methods that trigger wallet approval popups
// ---------------------------------------------------------------------------
const CHAIN_APPROVAL_METHODS = [
  'wallet_switchEthereumChain',
  'wallet_addEthereumChain',
  'wallet_watchAsset',
  'wallet_requestPermissions',
  'wallet_getPermissions',
  'eth_requestAccounts',
];

export function wrapProviderRequests(ctx: WalletServiceContext, provider: any): void {
  if (!provider) return;
  let signRequestSeq = 0;
  const activeSignSeq = new Map<WalletType, number>();
  const parentCallingDepth = new WeakMap<object, number>();

  const wrapMethod = (target: any) => {
    if (!target || typeof target.request !== 'function' || target.request.__isWrapped) return;
    const originalRequest = target.request;

    target.request = async function (this: any, ...args: any[]) {
      let method = typeof args[0] === 'string' ? args[0] : args[0]?.method;
      let params = typeof args[0] === 'string' ? args[1] : args[0]?.params;

      // Handle WalletConnect client.request format: { topic, chainId, request: { id, method, params } }
      if (!method && args[0]?.request?.method) {
        method = args[0].request.method;
        params = args[0].request.params;
      }

      const networkTag = (ctx.currentNetwork || 'mainnet').toUpperCase();

      // ─── Chain Approval / Switch Requests ───────────────────────────────────
      if (CHAIN_APPROVAL_METHODS.includes(method)) {
        if (method === 'wallet_switchEthereumChain') {
          const chainIdHex = params?.[0]?.chainId ?? params?.[0] ?? 'unknown';
          const chainIdDec = chainIdHex !== 'unknown' ? parseInt(chainIdHex, 16) : 'unknown';
          console.group(
            `%c[ChainRequest:${networkTag}] 🔗 wallet_switchEthereumChain`,
            'color: #f59e0b; font-weight: bold;'
          );
          console.log('  Chain ID (hex)    :', chainIdHex);
          console.log('  Chain ID (decimal):', chainIdDec);
          console.log('  Full params       :', params);
          console.groupEnd();
        } else if (method === 'wallet_addEthereumChain') {
          const chainParams = params?.[0] ?? {};
          const chainIdHex = chainParams.chainId ?? 'unknown';
          const chainIdDec = chainIdHex !== 'unknown' ? parseInt(chainIdHex, 16) : 'unknown';
          console.group(
            `%c[ChainRequest:${networkTag}] ➕ wallet_addEthereumChain`,
            'color: #10b981; font-weight: bold;'
          );
          console.log('  Chain ID (hex)    :', chainIdHex);
          console.log('  Chain ID (decimal):', chainIdDec);
          console.log('  Chain Name        :', chainParams.chainName ?? 'unknown');
          console.log('  RPC URLs          :', chainParams.rpcUrls ?? []);
          console.log('  Native Currency   :', chainParams.nativeCurrency ?? {});
          console.log('  Block Explorer    :', chainParams.blockExplorerUrls ?? []);
          console.log('  Full params       :', chainParams);
          console.groupEnd();
        } else {
          console.group(
            `%c[ChainRequest:${networkTag}] 📋 ${method}`,
            'color: #818cf8; font-weight: bold;'
          );
          console.log('  Params:', params);
          console.groupEnd();
        }

        try {
          const result = await originalRequest.apply(this, args);
          console.info(`[ChainRequest:${networkTag}] ✓ '${method}' approved by wallet`);
          return result;
        } catch (error: any) {
          if (isUserRejection(error)) {
            console.warn(`[ChainRequest:${networkTag}] ✕ User rejected '${method}'`);
          } else {
            console.error(
              `[ChainRequest:${networkTag}] ✕ Error during '${method}':`,
              extractErrorMessage(error)
            );
          }
          throw error;
        }
      }

      // ─── Signing Requests ────────────────────────────────────────────────────
      const SIGNING_METHODS = [
        'eth_sendTransaction',
        'eth_signTransaction',
        'eth_signTypedData_v4',
        'eth_signTypedData',
        'personal_sign',
        'wallet_sendCalls',
        'wallet_signAuthorization',
        'stellar_signXDR',
        'stellar_signAndSubmitXDR',
      ];

      if (SIGNING_METHODS.includes(method)) {
        const depth = parentCallingDepth.get(this) ?? 0;
        if (depth > 0) {
          return originalRequest.apply(this, args);
        }

        let signingType: WalletType = 'evm';
        if (method.startsWith('stellar_')) {
          signingType = 'stellar';
        } else {
          signingType = 'evm';
        }

        const activeSession = ctx.sessions.get(signingType);
        const chainIdentifier =
          signingType === 'evm'
            ? activeSession?.evmChainId
              ? `EVM Chain ${activeSession.evmChainId}`
              : 'EVM'
            : activeSession?.stellarChainId
              ? `Stellar (${activeSession.stellarChainId})`
              : 'Stellar';

        console.info(
          `[WalletRequest:${networkTag}] ➔ Dispatching '${method}' on ${chainIdentifier} (${activeSession?.walletId || 'wallet'})`
        );

        if (ctx.isSignRequestInFlight.get(signingType)) {
          const error = new Error(
            'A signing request is already in progress. Please wait or check your wallet.'
          ) as any;
          error.code = -32002;
          throw error;
        }
        const mySeq = ++signRequestSeq;
        activeSignSeq.set(signingType, mySeq);
        ctx.isSignRequestInFlight.set(signingType, true);

        try {
          try {
            const session = provider.session;
            const storedSession = Array.from(ctx.sessions.values()).find(s => s.peerRedirect);
            const redirect = session?.peer?.metadata?.redirect || storedSession?.peerRedirect;
            const isAndroid = /Android/i.test(navigator.userAgent);
            const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
            const isInAppBrowser =
              (typeof window !== 'undefined' && !!(window as any).ethereum) ||
              /Trust|MetaMask|Keplr|Freighter|LOBSTR/i.test(navigator.userAgent);

            const isVisible =
              typeof document === 'undefined' || document.visibilityState === 'visible';
            if (redirect && !isInAppBrowser && isVisible && (isAndroid || isIOS)) {
              const href = isAndroid
                ? redirect.native || redirect.universal
                : redirect.universal || redirect.native;

              if (href && isSafeWalletRedirectUrl(href)) {
                console.info(`[WalletRequest:${networkTag}] Directing mobile wallet to: ${href}`);
                const isHttp = /^https?:\/\//i.test(href.trim());
                if (isHttp) {
                  try {
                    window.open(href, '_blank', 'noopener');
                  } catch {
                    window.location.href = href;
                  }
                } else {
                  window.location.href = href;
                }
              } else if (href) {
                console.warn(
                  `[WalletRequest:${networkTag}] Blocked unsafe mobile redirect URL: ${href}`
                );
              }
            }
          } catch (e) {
            console.error('[WalletService] Auto-redirect error:', e);
          }

          let timerId: any;
          const timeoutPromise = new Promise<never>((_, reject) => {
            timerId = setTimeout(() => reject(new Error('SIGNATURE_TIMEOUT')), 60_000);
          });

          if (provider?.client) {
            parentCallingDepth.set(
              provider.client,
              (parentCallingDepth.get(provider.client) ?? 0) + 1
            );
          }

          try {
            const result = await Promise.race([originalRequest.apply(this, args), timeoutPromise]);
            console.info(
              `[WalletRequest:${networkTag}] ✓ '${method}' confirmed on ${chainIdentifier}`
            );
            return result;
          } finally {
            clearTimeout(timerId);
          }
        } catch (error: any) {
          if (isUserRejection(error)) {
            console.warn(
              `[WalletRequest:${networkTag}] ✕ User rejected '${method}' on ${chainIdentifier}`
            );
            const rejectError = new Error('USER_REJECTED') as any;
            rejectError.code = 4001;
            throw rejectError;
          }
          const cleanMsg = extractErrorMessage(error);
          console.error(
            `[WalletRequest:${networkTag}] ✕ Error during '${method}' on ${chainIdentifier}:`,
            cleanMsg,
            error
          );
          const newErr = new Error(cleanMsg) as any;
          newErr.code = error?.code || -32603;
          throw newErr;
        } finally {
          if (provider?.client) {
            const cur = parentCallingDepth.get(provider.client) ?? 0;
            if (cur <= 1) parentCallingDepth.delete(provider.client);
            else parentCallingDepth.set(provider.client, cur - 1);
          }
          if (activeSignSeq.get(signingType) === mySeq) {
            ctx.isSignRequestInFlight.set(signingType, false);
          }
        }
      }

      // ─── All Other Requests (eth_chainId, eth_accounts, etc.) ───────────────
      console.debug(
        `[WalletRequest:${networkTag}] ○ '${method}'`,
        params !== undefined ? { params } : ''
      );

      return originalRequest.apply(this, args);
    };
    target.request.__isWrapped = true;
  };

  wrapMethod(provider);
  if (provider.client) {
    wrapMethod(provider.client);
  }
}

// ---------------------------------------------------------------------------
// Shared Reown AppKit modal + pairing lifecycle helper
// ---------------------------------------------------------------------------

export async function connectWithReownModal(options: {
  ctx: WalletServiceContext;
  key: 'unified' | 'evm' | 'stellar';
  provider: any;
  walletId: string;
  logTag: string;
  connectParams?: Record<string, any>;
  timeoutMs?: number;
}): Promise<any> {
  const { ctx, key, provider, walletId, logTag, connectParams, timeoutMs = 120_000 } = options;
  const connector = (provider as any).__universalConnector;
  const appKit = connector?.appKit;

  const modalHandle = {
    closeModal: () => {
      try {
        appKit?.close?.();
      } catch {
        // ignore
      }
    },
  };
  ctx.modals.set(key, modalHandle);

  return new Promise((resolve, reject) => {
    let settled = false;
    let sessionResolved = false;
    let modalOpened = false;
    let unsubscribeAppKit: (() => void) | undefined;
    let closeCheckTimer: ReturnType<typeof setTimeout> | undefined;

    const onDisplayUri = (uri: string) => {
      if (settled) return;
      console.info(`${logTag} WC URI generated — opening Reown modal/deeplink`);
      ctx.openMobileDeepLink(walletId, uri);
      const token = localStorage.getItem('device_token');
      if (token) {
        sendCustomNotification(token, {
          title: 'Connection Request',
          body: 'Please open your wallet to connect.',
        }).catch(err => {
          console.error(err);
        });
      }
    };

    const cleanup = () => {
      ctx.cancelActiveConnection = undefined;
      ctx.modals.delete(key);
      clearTimeout(timeout);
      if (closeCheckTimer) {
        clearTimeout(closeCheckTimer);
        closeCheckTimer = undefined;
      }
      unsubscribeAppKit?.();
      try {
        if (typeof provider.removeListener === 'function') {
          provider.removeListener('display_uri', onDisplayUri);
        } else if (typeof provider.off === 'function') {
          provider.off('display_uri', onDisplayUri);
        }
      } catch {
        // ignore
      }
    };

    const settleReject = (err: Error, abortPairing = false) => {
      if (settled) return;
      settled = true;
      if (abortPairing) {
        try {
          provider.abortPairing?.();
        } catch {
          // ignore
        }
      }
      cleanup();
      modalHandle.closeModal();
      reject(err);
    };

    ctx.cancelActiveConnection = (reason = 'Connection cancelled by user') => {
      settleReject(new Error(reason), true);
    };

    const timeout = setTimeout(() => {
      console.warn(`${logTag} Connection timed out after ${timeoutMs / 1000}s`);
      settleReject(new Error('Connection timeout'), true);
    }, timeoutMs);

    if (typeof appKit?.subscribeState === 'function') {
      unsubscribeAppKit = appKit.subscribeState((state: { open?: boolean }) => {
        if (settled) return;
        if (state?.open) {
          modalOpened = true;
          if (closeCheckTimer) {
            clearTimeout(closeCheckTimer);
            closeCheckTimer = undefined;
          }
          console.info(`${logTag} Reown modal opened — waiting for wallet approval...`);
        } else if (modalOpened && !state?.open) {
          // UniversalConnector.connect() calls appKit.close() BEFORE returning { session }.
          // Defer briefly and check provider.session so a completed session is never aborted.
          closeCheckTimer = setTimeout(() => {
            if (!settled && !sessionResolved && !provider.session) {
              console.info(
                `${logTag} Modal closed before session resolved — treating as user cancel`
              );
              settleReject(new Error('User closed the modal'), true);
            }
          }, 150);
        }
      });
    }

    provider.on('display_uri', onDisplayUri);

    const runConnect = async () => {
      if (typeof appKit?.open === 'function') {
        await appKit.open();
      }
      if (settled) return null;
      if (connectParams) {
        return provider.connect(connectParams);
      }
      if (connector) {
        const res = await connector.connect();
        return res.session;
      }
      return provider.connect();
    };

    runConnect()
      .then((session: any) => {
        if (settled) return;
        if (!session) {
          settleReject(new Error('Connection cancelled by user'));
          return;
        }
        settled = true;
        sessionResolved = true;
        console.info(`${logTag} ✓ Session established`);
        cleanup();
        modalHandle.closeModal();
        resolve(session);
      })
      .catch((err: any) => {
        if (settled) return;
        console.error(`${logTag} ✕ Connection failed:`, err?.message ?? err);
        settleReject(err instanceof Error ? err : new Error(String(err)));
      });
  });
}
