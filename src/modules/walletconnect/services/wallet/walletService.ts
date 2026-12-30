import { openMobileWallet } from '../../../../utils/walletConnectUtils';
import { IS_MAINNET_ENABLED, IS_TESTNET_ENABLED, type NetworkType } from '../../config/chains';
import { useWalletStore } from '../../store/walletConnectStore';
import { disconnect, disconnectAll } from './disconnect';
import { connectChainWallet } from './evmConnect';
import {
  discoverStellarExtensions,
  getInstalledWallets,
  isExtensionInstalled,
  setupEIP6963Listener,
} from './providerRegistry';
import {
  clearSessionStorage,
  restoreSessions,
  saveSession,
  setupCrossTabSync,
} from './sessionPersistence';
import { signSiweMessage, signStellarChallenge, signStellarPayload } from './signing';
import { connectStellar } from './stellarConnect';
import type {
  ConnectionState,
  DiscoveredExtension,
  UnifiedConnectionResult,
  WalletServiceContext,
  WalletSession,
  WalletType,
} from './types';
import { connectUnified } from './unifiedConnect';

class WalletService {
  private ctx: WalletServiceContext;
  constructor() {
    // Build the shared context — all modules read/write this object
    this.ctx = {
      sessions: new Map(),
      providers: new Map(),
      connectors: new Map(),
      modals: new Map(),
      eip6963Providers: new Map(),
      discoveredExtensions: new Map(),
      registeredProviders: new Set(),
      lastPingAt: new Map(),
      disconnecting: new Set(),
      isSignRequestInFlight: new Map(),
      derivationInProgress: false,
      currentNetwork: this.loadNetwork(),
      // Bound callbacks so modules can trigger them
      emitState: (type, state) => this.emitState(type, state),
      saveSession: () => saveSession(this.ctx),
      openMobileDeepLink: (walletId, uri) => this.openMobileDeepLink(walletId, uri),
      handleDisconnect: type => void disconnect(this.ctx, type),
      onAccountChanged: (type, newAddress, prevAddress) => {
        try {
          useWalletStore.getState().handleAccountSwitched?.(type, newAddress, prevAddress);
        } catch {
          // ignore
        }
      },
      onNetworkChanged: (type, newNetwork) => {
        try {
          useWalletStore.getState().handleNetworkSwitched?.(type, newNetwork);
        } catch {
          // ignore
        }
      },
    };

    setupEIP6963Listener(this.ctx);
    this.setupVisibilityHandler();
    setupCrossTabSync(this.ctx);
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private loadNetwork(): NetworkType {
    if (!IS_TESTNET_ENABLED) return 'mainnet';
    if (!IS_MAINNET_ENABLED) return 'testnet';
    try {
      const stored = localStorage.getItem('network');
      return stored === 'mainnet' ? 'mainnet' : 'testnet';
    } catch {
      return 'testnet';
    }
  }

  private setupVisibilityHandler(): void {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      const seen = new Set<any>();
      for (const provider of this.ctx.providers.values()) {
        if (!provider || seen.has(provider)) continue;
        seen.add(provider);
        if (!provider.session) continue;
        try {
          const relayer = provider.client?.core?.relayer;
          if (relayer && typeof relayer.transportOpen === 'function' && !relayer.connected) {
            console.debug(
              '[WalletService] Tab visible — reopening disconnected WC relay transport'
            );
            relayer.transportOpen().catch((err: any) => {
              console.warn('[WalletService] Relay transportOpen error:', err);
            });
          }
        } catch (err) {
          console.warn('[WalletService] visibilitychange relay reopen error:', err);
        }
      }
    });
  }

  private openMobileDeepLink(walletId: string, uri: string): void {
    try {
      useWalletStore.getState().setPairingUri(uri);
      useWalletStore.getState().setConnectingWalletId(walletId);
    } catch {
      // ignore
    }
    openMobileWallet(walletId, uri);
  }

  // ---------------------------------------------------------------------------
  // State listeners
  // ---------------------------------------------------------------------------

  private listeners = new Set<(type: WalletType, state: ConnectionState) => void>();

  private emitState(type: WalletType, state: ConnectionState): void {
    this.listeners.forEach(cb => {
      try {
        cb(type, state);
      } catch (error: any) {
        console.error(
          `[WalletService] Error in state listener for ${type} [${state}]:`,
          error.message
        );
      }
    });
  }

  onStateChange(callback: (type: WalletType, state: ConnectionState) => void): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  // ---------------------------------------------------------------------------
  // Network
  // ---------------------------------------------------------------------------

  getNetwork(): NetworkType {
    return this.ctx.currentNetwork;
  }

  async setNetwork(network: NetworkType): Promise<void> {
    if (!IS_TESTNET_ENABLED && network === 'testnet') return;
    if (!IS_MAINNET_ENABLED && network === 'mainnet') return;
    if (this.ctx.currentNetwork === network) return;
    this.ctx.currentNetwork = network;
    localStorage.setItem('network', network);
    await Promise.all([this.disconnect('evm'), this.disconnect('stellar')]);
    clearSessionStorage();
  }

  // ---------------------------------------------------------------------------
  // Connection
  // ---------------------------------------------------------------------------

  async connectUnified(walletId: string): Promise<UnifiedConnectionResult> {
    return connectUnified(this.ctx, walletId);
  }

  async connectChainWallet(walletId: string): Promise<WalletSession> {
    return connectChainWallet(this.ctx, walletId);
  }

  async connectStellar(walletId: string): Promise<WalletSession> {
    return connectStellar(this.ctx, walletId);
  }

  // ---------------------------------------------------------------------------
  // Signing pass-throughs
  // ---------------------------------------------------------------------------

  async signSiweMessage(
    evmAddress: string,
    provider: unknown,
    message: string,
    chainId?: number | string,
    signal?: AbortSignal
  ): Promise<string> {
    return signSiweMessage(evmAddress, provider, message, chainId, signal);
  }

  async signStellarPayload(
    payload: string,
    provider: unknown,
    stellarAddress?: string,
    network?: string,
    signal?: AbortSignal
  ): Promise<string> {
    return signStellarPayload(payload, provider, stellarAddress, network, signal);
  }

  async signStellarChallenge(
    xdr: string,
    networkPassphrase: string,
    provider: unknown,
    signal?: AbortSignal
  ): Promise<string> {
    return signStellarChallenge(xdr, networkPassphrase, provider, signal);
  }

  // ---------------------------------------------------------------------------
  // Disconnect
  // ---------------------------------------------------------------------------

  async disconnect(type: WalletType): Promise<void> {
    return disconnect(this.ctx, type);
  }

  async disconnectAll(): Promise<void> {
    return disconnectAll(this.ctx);
  }

  // ---------------------------------------------------------------------------
  // Session persistence
  // ---------------------------------------------------------------------------

  async restoreSessions(): Promise<WalletSession[]> {
    return restoreSessions(this.ctx);
  }

  // ---------------------------------------------------------------------------
  // Session health
  // ---------------------------------------------------------------------------

  async checkSessionHealth(): Promise<{ type: WalletType; valid: boolean }[]> {
    const results: { type: WalletType; valid: boolean }[] = [];
    for (const [type, session] of this.ctx.sessions.entries()) {
      const provider = this.ctx.providers.get(type);
      let valid = false;

      const isWalletConnect =
        session?.connectionMode === 'unified' || session?.connectionMode === 'separate';

      if (isWalletConnect) {
        const hasSession = !!provider?.session;
        const expiry = provider?.session?.expiry;
        const notExpired = hasSession && typeof expiry === 'number' && Date.now() / 1000 < expiry;
        valid = hasSession && notExpired;
      } else if (provider) {
        if (type === 'evm' && typeof provider.request === 'function') {
          try {
            const accounts = await provider.request({ method: 'eth_accounts' });
            valid = Array.isArray(accounts) && accounts.length > 0;
          } catch {
            valid = false;
          }
        } else if (type === 'stellar') {
          try {
            if (typeof provider.isConnected === 'function') {
              const res = await provider.isConnected();
              valid = typeof res === 'boolean' ? res : !!(res as any)?.isConnected;
            } else if (typeof provider.getPublicKey === 'function') {
              valid = true;
            }
          } catch {
            valid = false;
          }
        }
      }

      results.push({ type, valid });
      if (!valid) void this.disconnect(type);
    }
    return results;
  }

  clearSignRequests(): void {
    this.ctx.isSignRequestInFlight.clear();
  }

  cancelConnection(): void {
    try {
      if (this.ctx.cancelActiveConnection) {
        try {
          this.ctx.cancelActiveConnection('Connection cancelled by user');
        } catch {
          // ignore
        }
        this.ctx.cancelActiveConnection = undefined;
      }
      for (const modal of this.ctx.modals.values()) {
        try {
          modal?.closeModal?.();
        } catch {
          // ignore
        }
      }
      for (const provider of this.ctx.providers.values()) {
        try {
          provider?.abortPairing?.();
        } catch {
          // ignore
        }
      }
    } catch (err) {
      console.warn('[WalletService] cancelConnection error:', err);
    }
  }

  // ---------------------------------------------------------------------------
  // Public accessors
  // ---------------------------------------------------------------------------

  getSession(type: WalletType): WalletSession | null {
    return this.ctx.sessions.get(type) ?? null;
  }

  getProvider(type: WalletType): any {
    return this.ctx.providers.get(type) ?? null;
  }

  getLastPingAt(type: WalletType): number | null {
    return this.ctx.lastPingAt.get(type) ?? null;
  }

  isConnected(type: WalletType): boolean {
    return this.ctx.sessions.has(type);
  }

  isExtensionInstalled(walletId: string): boolean {
    return isExtensionInstalled(this.ctx, walletId);
  }

  getInstalledWallets(): string[] {
    return getInstalledWallets(this.ctx);
  }

  getDiscoveredExtensions(): DiscoveredExtension[] {
    return Array.from(this.ctx.discoveredExtensions.values());
  }

  discoverStellarExtensions(): DiscoveredExtension[] {
    return discoverStellarExtensions();
  }

  // ---------------------------------------------------------------------------
  updateSessionPing(type: WalletType): void {
    this.ctx.lastPingAt.set(type, Date.now());
  }
}

export const walletService = new WalletService();
