import { signerIframeBridge } from '../signerIframeBridge';
import { removeEVMListeners } from './eventListeners';
import { clearPendingProviderInit, destroyProvider } from './providerRegistry';
import { saveSession } from './sessionPersistence';
import type { WalletServiceContext, WalletType } from './types';

function clearAgentKeyStorage(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (key.startsWith('_sx_hl_agent') || key.startsWith('_sx_aster_agent')) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach(k => localStorage.removeItem(k));
  } catch (error) {
    console.warn('[WalletService] Agent key storage clear failed:', error);
  }
}

function revokeEvmAgentSession(): void {
  clearAgentKeyStorage();
  signerIframeBridge.revokeKey().catch(() => {});
}

// ---------------------------------------------------------------------------
// disconnect (single wallet type)
// ---------------------------------------------------------------------------

export async function disconnect(ctx: WalletServiceContext, type: WalletType): Promise<void> {
  if (ctx.disconnecting.has(type)) return;
  ctx.disconnecting.add(type);

  const provider = ctx.providers.get(type);
  const sharedTypes: WalletType[] = [type];

  const isUnifiedProvider =
    Boolean(provider) &&
    ((provider as any)?.__providerKey === 'unified' || ctx.providers.get('unified') === provider);

  if (provider) {
    for (const [key, p] of Array.from(ctx.providers.entries())) {
      const k = key as WalletType;
      if (k !== type && p === provider && (k === 'evm' || k === 'stellar')) {
        if (!ctx.disconnecting.has(k)) {
          ctx.disconnecting.add(k);
          sharedTypes.push(k);
        }
      }
    }
  }

  const networkTag = (ctx.currentNetwork || 'mainnet').toUpperCase();
  console.info(`[WalletConnect:${networkTag}] Disconnecting session: ${type}`);

  if (provider) {
    ctx.registeredProviders.delete(provider);
    removeEVMListeners(provider);

    if (provider.session) {
      try {
        const connector = (provider as any).__universalConnector;
        if (connector?.disconnect) {
          await connector.disconnect();
        } else {
          await provider.disconnect();
        }
      } catch (err: any) {
        console.warn('[WalletService] Error during provider disconnect:', err);
      }
    }

    // Fully destroy the Core/relayer so no stale WebSocket can steal
    // JSON-RPC responses from a freshly-created provider on reconnect.
    await destroyProvider(provider);

    for (const [key, p] of Array.from(ctx.providers.entries())) {
      if (p === provider) {
        ctx.providers.delete(key);
        ctx.connectors?.delete(key);
        // Also clear pending-init cache for this key so a fresh Core is created
        clearPendingProviderInit(key);
      }
    }
  }

  for (const t of sharedTypes) {
    ctx.isSignRequestInFlight.set(t, false);
    ctx.providers.delete(t);
    ctx.connectors?.delete(t);
    clearPendingProviderInit(t);
  }
  // Also clear the 'unified' key in case this was a unified session
  if (isUnifiedProvider) {
    ctx.connectors?.delete('unified');
  }
  clearPendingProviderInit('unified');

  for (const t of sharedTypes) {
    ctx.derivationInProgress = false;
    ctx.sessions.delete(t);
    ctx.lastPingAt.delete(t);
    ctx.modals.get(t)?.closeModal();
    ctx.modals.delete(t);
    ctx.disconnecting.delete(t);
  }
  if (isUnifiedProvider) {
    ctx.modals.get('unified')?.closeModal();
    ctx.modals.delete('unified');
  }

  saveSession(ctx);

  if (sharedTypes.includes('evm')) {
    revokeEvmAgentSession();
  }

  if (ctx.sessions.size === 0) {
    await clearAppData();
  }

  for (const t of sharedTypes) {
    ctx.emitState(t, 'disconnected');
  }
}

// ---------------------------------------------------------------------------
// disconnectAll
// ---------------------------------------------------------------------------

export async function disconnectAll(ctx: WalletServiceContext): Promise<void> {
  const networkTag = (ctx.currentNetwork || 'mainnet').toUpperCase();
  console.info(`[WalletConnect:${networkTag}] Disconnecting all connected wallets`);

  const hadTypes: WalletType[] = Array.from(ctx.sessions.keys());
  hadTypes.forEach(t => ctx.disconnecting.add(t));
  const providers = new Set(ctx.providers.values());
  for (const provider of providers) {
    removeEVMListeners(provider);
    if (provider?.session) {
      try {
        const connector = (provider as any).__universalConnector;
        if (connector?.disconnect) {
          await connector.disconnect();
        } else {
          await provider.disconnect();
        }
      } catch (err) {
        console.warn('[WalletService] Error disconnecting provider:', err);
      }
    }
    await destroyProvider(provider);
  }

  // Clear all pending init promises so reconnect creates fresh Cores
  clearPendingProviderInit('evm');
  clearPendingProviderInit('stellar');
  clearPendingProviderInit('unified');

  ctx.providers.clear();
  ctx.connectors?.clear();
  ctx.isSignRequestInFlight.clear();
  ctx.sessions.clear();
  for (const modal of ctx.modals.values()) {
    try {
      modal?.closeModal?.();
    } catch {
      // ignore
    }
  }
  ctx.modals.clear();
  ctx.lastPingAt.clear();
  ctx.disconnecting.clear();
  ctx.registeredProviders.clear();

  revokeEvmAgentSession();
  await clearAppData();

  for (const t of hadTypes) {
    ctx.emitState(t, 'disconnected');
  }
}

// ---------------------------------------------------------------------------
// clearAppData — localStorage + IndexedDB + API keys
// ---------------------------------------------------------------------------

export async function clearAppData(): Promise<void> {
  try {
    localStorage.removeItem('wallet_sessions');
    localStorage.removeItem('_sx_active_auth_addr');
    localStorage.removeItem('device_token');
    localStorage.removeItem('device_token_timestamp');
    localStorage.removeItem('device_token_addr');
    clearAgentKeyStorage();

    const PURGE_PREFIXES = [
      '_sx_auth_',
      '_sx_hl_agent',
      '_sx_aster_agent',
      'stellar_active_',
      'wc@2:',
      'walletconnect',
      'WALLETCONNECT_',
      'walletlink:',
      '-walletlink',
      '@appkit/',
      'WCM_',
      'W3M_',
      '@StellarWalletsKit',
      'freighter',
      'swiftex_unified',
      'swiftex_evm',
      'swiftex_stellar',
    ];

    const purgeStore = (store: Storage) => {
      const keysToRemove: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (!key) continue;
        if (
          key === 'wallet_sessions' ||
          PURGE_PREFIXES.some(
            prefix => key.startsWith(prefix) || key.toLowerCase().startsWith(prefix.toLowerCase())
          )
        ) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach(k => store.removeItem(k));
    };

    purgeStore(localStorage);
    if (typeof sessionStorage !== 'undefined') {
      purgeStore(sessionStorage);
    }
  } catch (error) {
    console.warn('[WalletService] Storage clear failed:', error);
  }

  try {
    if (typeof indexedDB !== 'undefined') {
      indexedDB.deleteDatabase('_sx_v4_kv_28f3');
      // Do NOT delete WALLET_CONNECT_V2_INDEXED_DB here: open Core/IDB handles from
      // the current page session block deleteDatabase() and corrupt subsequent
      // WalletConnect reconnects until a full page refresh. provider.disconnect()
      // already cleans up the active WC session.
    }
  } catch (error) {
    console.error('[WalletService] Failed to clear IndexedDB:', error);
  }
}
