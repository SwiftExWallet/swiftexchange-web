import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';

import { clearDeviceToken, getValidDeviceToken } from '../../../service/apiConfig';
import { ensureWalletLinkedToDevice, getEffectiveAuthToken } from '../../../service/apiService';
import { ensureSwiftExDeviceAuth, isSwiftExPeer } from '../../../service/deviceService';
import { useActivationStore } from '../../../store/activationStore';
import { useSwapStore } from '../../../store/swapStore';
import { StellarSequenceTracker } from '../../stellar/utils/StellarSequenceTracker';
import { IS_MAINNET_ENABLED, IS_TESTNET_ENABLED, type NetworkType } from '../config/chains';
import {
  buildSiweMessage,
  buildStellarPayload,
  clearAccessToken,
  getCurrentTokenInfo,
  logoutServer,
  restoreAuthSession,
  setAccessToken,
  verifySiwe,
  verifyStellarPayload,
} from '../services/Siweauthservice';
import { signerIframeBridge } from '../services/signerIframeBridge';
import { walletService } from '../services/walletService';
import { usePortfolioStore } from '../store/portfolioStore';
import { extractErrorMessage } from '../utils/walletErrorHandler';

export const TRADING_AUTH_PREF_KEY = '_sx_trading_auth_pref';

const isSwiftExWalletSession = (walletId?: string, peerMeta?: any): boolean =>
  walletId === 'swiftex' || isSwiftExPeer(peerMeta);

export type WalletType = 'evm' | 'stellar';

type ConnectionState =
  'idle' | 'connecting' | 'connected' | 'signing' | 'deriving' | 'failed' | 'disconnected';

export interface ConnectedWallet {
  type: WalletType;
  walletId: string;
  address: string;
  chainId?: string | number;
  peerName?: string;
  peerIcon?: string;
  peerRedirect?: { native?: string; universal?: string; linkMode?: boolean };
}

interface WalletConnectionStatus {
  state: ConnectionState;
  error?: string;
}

export interface WalletState {
  connectedWallets: Partial<Record<WalletType, ConnectedWallet>>;
  connectionStatus: Partial<Record<WalletType, WalletConnectionStatus>>;
  isModalOpen: boolean;
  network: NetworkType;
  isRestoringSession: boolean;
  isDisconnecting: boolean;
  sessionLastPingAt: Partial<Record<WalletType, number>>;
  session: any;
  pairingUri: string | null;
  connectingWalletId: string | null;

  hasRestoredSessions: boolean;
  isAuthenticated: boolean;
  isAuthenticating: boolean;
  authError: string | null;
  authenticatedChain: 'evm' | 'stellar' | null;
  linkedChains: ('evm' | 'stellar')[];
  tradingAuthEnabled: boolean;
}

interface WalletActions {
  connectWallet: (type: WalletType, walletId: string) => Promise<void>;
  connectUnified: (walletId: string) => Promise<void>;
  disconnect: (type: WalletType) => Promise<void>;
  disconnectAll: () => Promise<void>;
  restoreSessions: () => Promise<void>;
  checkSessionHealth: () => Promise<{ type: WalletType; valid: boolean }[]>;
  openModal: () => void;
  closeModal: () => void;
  cancelConnection: () => void;
  cancelAuthentication: () => void;
  handleAccountSwitched: (
    type: WalletType,
    newAddress: string,
    prevAddress?: string
  ) => Promise<void>;
  handleNetworkSwitched: (type: WalletType, newNetwork: string) => void;
  setNetwork: (network: NetworkType) => Promise<void>;
  isConnected: (type: WalletType) => boolean;
  isConnecting: (type: WalletType) => boolean;
  updateSessionPing: (type: WalletType) => void;
  setPairingUri: (uri: string | null) => void;
  setConnectingWalletId: (walletId: string | null) => void;

  authenticateEvm: () => Promise<void>;
  authenticateStellar: () => Promise<void>;
  logoutAuth: (address?: string) => Promise<void>;
  setTradingAuthEnabled: (value: boolean) => void;
}

const getInitialNetwork = (): NetworkType => {
  if (!IS_TESTNET_ENABLED) return 'mainnet';
  if (!IS_MAINNET_ENABLED) return 'testnet';
  if (typeof window === 'undefined') return 'testnet';
  try {
    const stored = localStorage.getItem('network');
    return stored === 'mainnet' ? 'mainnet' : 'testnet';
  } catch {
    return 'testnet';
  }
};

const initialNetwork = getInitialNetwork();

const getInitialTradingAuth = (): boolean => {
  if (typeof window === 'undefined') return true;
  try {
    return localStorage.getItem(TRADING_AUTH_PREF_KEY) !== '0';
  } catch {
    return true;
  }
};

let activeAuthAbortController: AbortController | null = null;

export const useWalletStore = create<WalletState & WalletActions>()(
  subscribeWithSelector((set, get) => ({
    connectedWallets: {},
    connectionStatus: {},
    isModalOpen: false,
    network: initialNetwork,
    isRestoringSession: false,
    isDisconnecting: false,
    sessionLastPingAt: {},
    session: null,
    pairingUri: null,
    connectingWalletId: null,

    hasRestoredSessions: false,
    isAuthenticated: false,
    isAuthenticating: false,
    authError: null,
    authenticatedChain: null,
    linkedChains: [],
    tradingAuthEnabled: getInitialTradingAuth(),

    cancelAuthentication: () => {
      const controller = activeAuthAbortController;
      activeAuthAbortController = null;
      if (controller) {
        try {
          controller.abort();
        } catch {
          // ignore
        }
      }
      walletService.clearSignRequests?.();
      set({ isAuthenticating: false, authError: null });
    },

    handleAccountSwitched: async (type, newAddress, prevAddress) => {
      if (prevAddress) {
        try {
          await clearAccessToken(prevAddress);
          if (type === 'evm') {
            await logoutServer(prevAddress);
          }
        } catch {
          // ignore
        }
      }
      clearDeviceToken();
      if (type === 'evm') {
        try {
          Object.keys(localStorage)
            .filter(k => k.startsWith('_sx_hl_agent') || k.startsWith('_sx_aster_agent'))
            .forEach(k => localStorage.removeItem(k));
        } catch {
          // ignore
        }
        signerIframeBridge.revokeKey().catch(() => {});
      }
      const currentWallets = { ...get().connectedWallets };
      if (currentWallets[type]) {
        currentWallets[type] = {
          ...currentWallets[type]!,
          address: newAddress,
        };
      }
      set({
        connectedWallets: currentWallets,
        isAuthenticated: false,
        authenticatedChain: null,
        linkedChains: [],
        authError: `Account changed to ${newAddress.slice(0, 6)}...${newAddress.slice(-4)}. Please sign in again.`,
      });
    },

    handleNetworkSwitched: (type, newNetwork) => {
      console.info(`[WalletStore] Network switched for ${type}: ${newNetwork}`);
    },

    setPairingUri: (uri: string | null) => set({ pairingUri: uri }),
    setConnectingWalletId: (walletId: string | null) => set({ connectingWalletId: walletId }),

    connectWallet: async (type, walletId) => {
      if (get().isConnecting(type)) return;
      const existing = get().connectedWallets[type];
      if (existing?.address) return;

      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem('swiftex_user_disconnected');
        }
      } catch {
        // ignore
      }

      set(state => ({
        pairingUri: null,
        connectingWalletId: walletId,
        connectionStatus: {
          ...state.connectionStatus,
          [type]: { state: 'connecting' },
        },
      }));

      try {
        const session =
          type === 'stellar'
            ? await walletService.connectStellar(walletId)
            : await walletService.connectChainWallet(walletId);

        const targetAddress = type === 'evm' ? session.evmAddress : session.stellarAddress;
        if (!targetAddress) {
          throw new Error('No account address returned by wallet');
        }

        const wallet: ConnectedWallet = {
          type,
          walletId,
          address: targetAddress,
          chainId: type === 'evm' ? session.evmChainId : session.stellarChainId,
          peerName: session.peerName,
          peerIcon: session.peerIcon,
          peerRedirect: session.peerRedirect,
        };

        const rawSession = walletService.getProvider(type)?.session || null;

        set(state => ({
          connectedWallets: { ...state.connectedWallets, [type]: wallet },
          connectionStatus: {
            ...state.connectionStatus,
            [type]: { state: 'connected' },
          },
          session: rawSession,
          pairingUri: null,
          connectingWalletId: null,
        }));

        if (!get().isAuthenticated || (!getCurrentTokenInfo() && !getValidDeviceToken())) {
          if (isSwiftExWalletSession(walletId, rawSession?.peer?.metadata)) {
            set({ isAuthenticating: true, authError: null });
            const deviceToken = await ensureSwiftExDeviceAuth(
              rawSession?.peer?.metadata,
              targetAddress
            );
            if (!get().connectedWallets[type]) {
              set({ isAuthenticating: false });
              return;
            }
            if (deviceToken) {
              const currentWallets = get().connectedWallets;
              const linked = (['evm', 'stellar'] as const).filter(c => Boolean(currentWallets[c]));
              set({
                isAuthenticated: true,
                isAuthenticating: false,
                authError: null,
                authenticatedChain: type,
                linkedChains: linked,
              });
            } else {
              set({ isAuthenticating: false });
              if (type === 'evm') {
                get().authenticateEvm();
              } else {
                get().authenticateStellar();
              }
            }
          } else if (type === 'evm') {
            get().authenticateEvm();
          } else if (type === 'stellar') {
            get().authenticateStellar();
          }
        } else {
          set(state => ({
            linkedChains: Array.from(new Set([...state.linkedChains, type])),
          }));
        }

        const nextWallets = { ...get().connectedWallets, [type]: wallet };
        if (getEffectiveAuthToken()) {
          void usePortfolioStore.getState().fetchAssets(nextWallets, get().network, true);
        } else if (nextWallets.stellar?.address) {
          void usePortfolioStore
            .getState()
            .fetchAssets({ stellar: nextWallets.stellar }, get().network, true);
        }
      } catch (error: any) {
        set(state => ({
          pairingUri: null,
          connectingWalletId: null,
          connectionStatus: {
            ...state.connectionStatus,
            [type]: {
              state: 'failed',
              error: extractErrorMessage(error),
            },
          },
        }));
        throw error;
      }
    },

    connectUnified: async walletId => {
      if (get().isConnecting('evm') || get().isConnecting('stellar')) return;
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem('swiftex_user_disconnected');
        }
      } catch {
        // ignore
      }
      set(state => ({
        pairingUri: null,
        connectingWalletId: walletId,
        connectionStatus: {
          ...state.connectionStatus,
          evm: { state: 'connecting' },
        },
      }));

      try {
        const result = await walletService.connectUnified(walletId);

        const walletUpdates: Partial<Record<WalletType, ConnectedWallet>> = {};
        const statusUpdates: Partial<Record<WalletType, WalletConnectionStatus>> = {};

        if (result.evm) {
          walletUpdates.evm = {
            type: 'evm',
            walletId,
            address: result.evm.evmAddress!,
            chainId: result.evm.evmChainId,
            peerName: result.evm.peerName,
            peerIcon: result.evm.peerIcon,
            peerRedirect: result.evm.peerRedirect,
          };
          statusUpdates.evm = { state: 'connected' };
        }

        if (result.stellar) {
          walletUpdates.stellar = {
            type: 'stellar',
            walletId,
            address: result.stellar.stellarAddress!,
            chainId: result.stellar.stellarChainId,
            peerName: result.stellar.peerName,
            peerIcon: result.stellar.peerIcon,
            peerRedirect: result.stellar.peerRedirect,
          };
          statusUpdates.stellar = { state: 'connected' };
        }

        const rawSession =
          walletService.getProvider('evm')?.session ||
          walletService.getProvider('stellar')?.session ||
          null;

        set(state => ({
          connectedWallets: { ...state.connectedWallets, ...walletUpdates },
          connectionStatus: { ...state.connectionStatus, ...statusUpdates },
          session: rawSession,
          pairingUri: null,
          connectingWalletId: null,
        }));

        const newLinkedChains: ('evm' | 'stellar')[] = [];
        if (result.evm) newLinkedChains.push('evm');
        if (result.stellar) newLinkedChains.push('stellar');

        if (get().isAuthenticated && getEffectiveAuthToken()) {
          if (newLinkedChains.length > 0) {
            set(state => ({
              linkedChains: Array.from(new Set([...state.linkedChains, ...newLinkedChains])),
            }));
          }
        } else if (isSwiftExWalletSession(walletId, rawSession?.peer?.metadata)) {
          set({ isAuthenticating: true, authError: null });
          const primaryAddress = result.evm?.evmAddress || result.stellar?.stellarAddress;
          const deviceToken = await ensureSwiftExDeviceAuth(
            rawSession?.peer?.metadata,
            primaryAddress
          );
          const currentWallets = get().connectedWallets;
          if (!currentWallets.evm && !currentWallets.stellar) {
            set({ isAuthenticating: false });
            return;
          }
          if (deviceToken) {
            const linked = (['evm', 'stellar'] as const).filter(c => Boolean(currentWallets[c]));
            set({
              isAuthenticated: true,
              isAuthenticating: false,
              authError: null,
              authenticatedChain: currentWallets.evm ? 'evm' : 'stellar',
              linkedChains: linked,
            });
          } else {
            set({ isAuthenticating: false });
            if (result.evm) {
              get().authenticateEvm();
            } else if (result.stellar) {
              get().authenticateStellar();
            }
          }
        } else if (result.evm) {
          get().authenticateEvm();
        } else if (result.stellar) {
          get().authenticateStellar();
        }

        const nextWallets = { ...get().connectedWallets, ...walletUpdates };
        if (getEffectiveAuthToken()) {
          void usePortfolioStore.getState().fetchAssets(nextWallets, get().network, true);
        } else if (nextWallets.stellar?.address) {
          void usePortfolioStore
            .getState()
            .fetchAssets({ stellar: nextWallets.stellar }, get().network, true);
        }
      } catch (error: any) {
        set(state => ({
          pairingUri: null,
          connectingWalletId: null,
          connectionStatus: {
            ...state.connectionStatus,
            evm: {
              state: 'failed',
              error: extractErrorMessage(error),
            },
          },
        }));
        throw error;
      }
    },

    authenticateEvm: async () => {
      const evm = get().connectedWallets.evm;
      if (!evm) return;
      if (get().isAuthenticating) return;
      if (get().isAuthenticated && getCurrentTokenInfo()) return;

      const controller = new AbortController();
      activeAuthAbortController = controller;
      set({ isAuthenticating: true, authError: null });

      try {
        const provider = walletService.getProvider('evm');
        if (!provider) {
          throw new Error('EVM provider not found');
        }

        const rawChainId =
          typeof evm.chainId === 'number' ? evm.chainId : parseInt(String(evm.chainId), 10);
        const signingChainId = rawChainId || 1;

        const message = await buildSiweMessage(evm.address, signingChainId);

        const signature = await walletService.signSiweMessage(
          evm.address,
          provider,
          message,
          signingChainId,
          controller.signal
        );

        const { accessToken, expiresIn, refreshToken } = await verifySiwe(message, signature, {
          address: evm.address,
          chainId: signingChainId,
        });

        await setAccessToken(
          {
            accessToken,
            expiresAt: Date.now() + expiresIn * 1000,
            refreshToken,
            address: evm.address,
            chainId: signingChainId,
          },
          evm.address
        );

        const hasStellar = Boolean(get().connectedWallets.stellar);
        const linked: ('evm' | 'stellar')[] = hasStellar ? ['evm', 'stellar'] : ['evm'];

        if (activeAuthAbortController === controller) activeAuthAbortController = null;
        set({
          isAuthenticated: true,
          isAuthenticating: false,
          authError: null,
          authenticatedChain: 'evm',
          linkedChains: linked,
        });
        void usePortfolioStore.getState().fetchAssets(get().connectedWallets, get().network, true);
      } catch (error: any) {
        if (activeAuthAbortController === controller) activeAuthAbortController = null;
        if (controller.signal.aborted || error?.isCancelled || error?.code === 'USER_CANCELLED') {
          walletService.clearSignRequests?.();
          set({ isAuthenticating: false });
          return;
        }

        let msg = 'Authentication failed';
        if (error?.message === 'USER_REJECTED' || error?.isUserRejected) {
          msg = 'Signature rejected by user';
        } else if (error?.isTimeout || error?.code === 'TIMEOUT') {
          walletService.clearSignRequests?.();
          msg = 'Signing request timed out after 60s. Please check your wallet popup or retry.';
        } else {
          msg = extractErrorMessage(error);
        }

        set(state => ({
          isAuthenticating: false,
          isAuthenticated: state.isAuthenticated,
          authError: msg,
        }));
      }
    },

    authenticateStellar: async () => {
      const state = get();
      if (state.isAuthenticating) return;
      if (state.isAuthenticated && getCurrentTokenInfo()) return;

      const stellar = state.connectedWallets.stellar;
      if (!stellar) return;

      const currentToken = getCurrentTokenInfo();
      if (currentToken && currentToken.expiresAt > Date.now() + 60_000 && state.isAuthenticated) {
        const hasEvm = Boolean(state.connectedWallets.evm);
        const linked: ('evm' | 'stellar')[] = hasEvm ? ['evm', 'stellar'] : ['stellar'];
        set({
          isAuthenticated: true,
          isAuthenticating: false,
          authError: null,
          linkedChains: linked,
        });
        return;
      }

      const existingSession = await restoreAuthSession(stellar.address);
      if (existingSession) {
        const hasEvm = Boolean(get().connectedWallets.evm);
        const linked: ('evm' | 'stellar')[] = hasEvm ? ['evm', 'stellar'] : ['stellar'];
        set({
          isAuthenticated: true,
          isAuthenticating: false,
          authError: null,
          authenticatedChain: 'stellar',
          linkedChains: linked,
        });
        return;
      }

      const controller = new AbortController();
      activeAuthAbortController = controller;
      set({ isAuthenticating: true, authError: null });

      try {
        const provider = walletService.getProvider('stellar');
        if (!provider) {
          throw new Error('Stellar provider not found');
        }

        let payload = await buildStellarPayload();
        let authResult = await walletService.signStellarPayload(
          payload,
          provider,
          stellar.address,
          get().network,
          controller.signal
        );

        let verifyRes;
        try {
          verifyRes = await verifyStellarPayload(payload, authResult, {
            address: stellar.address,
            stellarAddress: stellar.address,
          });
        } catch (verifyErr: any) {
          if (
            !controller.signal.aborted &&
            (verifyErr?.status === 401 ||
              verifyErr?.message?.toLowerCase?.()?.includes('expired') ||
              verifyErr?.message?.toLowerCase?.()?.includes('nonce'))
          ) {
            payload = await buildStellarPayload();
            authResult = await walletService.signStellarPayload(
              payload,
              provider,
              stellar.address,
              get().network,
              controller.signal
            );
            verifyRes = await verifyStellarPayload(payload, authResult, {
              address: stellar.address,
              stellarAddress: stellar.address,
            });
          } else {
            throw verifyErr;
          }
        }

        const { accessToken, expiresIn, refreshToken } = verifyRes;

        await setAccessToken(
          {
            accessToken,
            expiresAt: Date.now() + expiresIn * 1000,
            refreshToken,
            address: stellar.address,
          },
          stellar.address
        );

        const hasEvm = Boolean(get().connectedWallets.evm);
        const linked: ('evm' | 'stellar')[] = hasEvm ? ['evm', 'stellar'] : ['stellar'];

        if (activeAuthAbortController === controller) activeAuthAbortController = null;
        set({
          isAuthenticated: true,
          isAuthenticating: false,
          authError: null,
          authenticatedChain: 'stellar',
          linkedChains: linked,
        });
        void usePortfolioStore.getState().fetchAssets(get().connectedWallets, get().network, true);
      } catch (error: any) {
        if (activeAuthAbortController === controller) activeAuthAbortController = null;
        if (controller.signal.aborted || error?.isCancelled || error?.code === 'USER_CANCELLED') {
          walletService.clearSignRequests?.();
          set({ isAuthenticating: false });
          return;
        }

        let msg = 'Authentication failed';
        if (error?.message === 'USER_REJECTED' || error?.isUserRejected) {
          msg = 'Signature rejected by user';
        } else if (error?.isTimeout || error?.code === 'TIMEOUT') {
          walletService.clearSignRequests?.();
          msg = 'Signing request timed out after 60s. Please check your wallet popup or retry.';
        } else if (error?.message?.includes('Network mismatch')) {
          msg = error.message;
        } else {
          msg = extractErrorMessage(error);
        }

        set(state => ({
          isAuthenticating: false,
          isAuthenticated: state.isAuthenticated,
          authError: msg,
        }));
      }
    },

    logoutAuth: async (address?: string) => {
      if (address) {
        await logoutServer(address);
      } else {
        const evmAddr = get().connectedWallets.evm?.address;
        const stellarAddr = get().connectedWallets.stellar?.address;
        if (evmAddr) await logoutServer(evmAddr);
        if (stellarAddr) await logoutServer(stellarAddr);
        if (!evmAddr && !stellarAddr) clearAccessToken();
        clearDeviceToken();
      }
      set({ isAuthenticated: false, authenticatedChain: null, linkedChains: [], authError: null });
    },

    setTradingAuthEnabled: (value: boolean) => {
      try {
        localStorage.setItem(TRADING_AUTH_PREF_KEY, value ? '1' : '0');
      } catch (err) {
        console.error(err);
      }
      set({ tradingAuthEnabled: value });
    },

    disconnect: async type => {
      get().cancelAuthentication();
      set({ isDisconnecting: true, isAuthenticating: false, authError: null });
      const disconnectedWallet = get().connectedWallets[type];
      const disconnectedAddress = disconnectedWallet?.address;
      const wasPrimaryAuth = get().authenticatedChain === type;

      try {
        await walletService.disconnect(type);
      } catch (err) {
        console.warn('[WalletStore] Provider disconnect failed:', err);
      } finally {
        set({ isDisconnecting: false });
      }

      const remainingWallets = { ...get().connectedWallets };
      delete remainingWallets[type];
      const remainingStatus = { ...get().connectionStatus };
      delete remainingStatus[type];
      const remainingPings = { ...get().sessionLastPingAt };
      delete remainingPings[type];

      const hasWallets = Object.keys(remainingWallets).length > 0;
      const nextRawSession = hasWallets
        ? walletService.getProvider('evm')?.session ||
          walletService.getProvider('stellar')?.session ||
          null
        : null;

      set({
        connectedWallets: remainingWallets,
        connectionStatus: remainingStatus,
        sessionLastPingAt: remainingPings,
        session: nextRawSession,
      });

      const otherType: WalletType = type === 'evm' ? 'stellar' : 'evm';
      const remainingOtherWallet = remainingWallets[otherType];

      if (wasPrimaryAuth) {
        if (disconnectedAddress) {
          await logoutServer(disconnectedAddress);
        }

        if (remainingOtherWallet) {
          const storedSession = await restoreAuthSession(remainingOtherWallet.address);
          if (storedSession) {
            set({
              isAuthenticated: true,
              authenticatedChain: otherType,
              linkedChains: [otherType],
              authError: null,
            });
          } else if (
            isSwiftExWalletSession(remainingOtherWallet.walletId, nextRawSession?.peer?.metadata) &&
            getValidDeviceToken()
          ) {
            set({
              isAuthenticated: true,
              authenticatedChain: otherType,
              linkedChains: [otherType],
              authError: null,
            });
          } else {
            set({
              isAuthenticated: false,
              authenticatedChain: null,
              linkedChains: [otherType],
              authError: null,
            });
            if (otherType === 'evm') {
              void get().authenticateEvm();
            } else if (otherType === 'stellar') {
              void get().authenticateStellar();
            }
          }
        } else {
          clearDeviceToken();
          set({
            isAuthenticated: false,
            authenticatedChain: null,
            linkedChains: [],
            authError: null,
          });
        }
      } else {
        if (disconnectedAddress) {
          void clearAccessToken(disconnectedAddress);
        }
        if (Object.keys(remainingWallets).length === 0) {
          clearDeviceToken();
        }
        set(state => ({
          linkedChains: state.linkedChains.filter(c => c !== type),
          ...(Object.keys(remainingWallets).length === 0
            ? { isAuthenticated: false, authenticatedChain: null, authError: null }
            : {}),
        }));
      }

      const portfolio = usePortfolioStore.getState();
      if (Object.keys(remainingWallets).length === 0) {
        portfolio.clearAssets();
      } else {
        if (type === 'evm') {
          portfolio.clearAssetsByType('evm');
        } else if (type === 'stellar') {
          portfolio.clearAssetsByType('stellar');
        }
      }
    },

    disconnectAll: async () => {
      get().cancelAuthentication();
      set({ isDisconnecting: true, isAuthenticating: false, authError: null });
      try {
        await walletService.disconnectAll();
        await get().logoutAuth();
      } finally {
        set({ isDisconnecting: false });
      }

      set({
        connectedWallets: {},
        connectionStatus: {},
        sessionLastPingAt: {},
        session: null,
        hasRestoredSessions: true,
      });

      usePortfolioStore.getState().clearAssets();
    },

    restoreSessions: async () => {
      if (get().hasRestoredSessions || get().isRestoringSession) return;
      set({ isRestoringSession: true });

      try {
        const sessions = await walletService.restoreSessions();

        if (!sessions.length) {
          usePortfolioStore.getState().clearAssets();
          set({ isRestoringSession: false, hasRestoredSessions: true });
          return;
        }

        const wallets: Partial<Record<WalletType, ConnectedWallet>> = {};
        const status: Partial<Record<WalletType, WalletConnectionStatus>> = {};

        sessions.forEach((s: any) => {
          const address = s.type === 'evm' ? s.evmAddress : s.stellarAddress;
          if (!address) return;
          wallets[s.type as WalletType] = {
            type: s.type,
            walletId: s.walletId,
            address,
            chainId: s.type === 'evm' ? s.evmChainId : s.stellarChainId,
            peerName: s.peerName,
            peerIcon: s.peerIcon,
            peerRedirect: s.peerRedirect,
          };
          status[s.type as WalletType] = { state: 'connected' };
        });

        const rawSession =
          walletService.getProvider('evm')?.session ||
          walletService.getProvider('stellar')?.session ||
          null;

        set({
          connectedWallets: wallets,
          connectionStatus: status,
          isRestoringSession: false,
          hasRestoredSessions: true,
          session: rawSession,
        });

        if (Object.keys(wallets).length > 0 && getEffectiveAuthToken()) {
          void usePortfolioStore.getState().fetchAssets(wallets, get().network, false);
        } else if (wallets.stellar?.address) {
          void usePortfolioStore
            .getState()
            .fetchAssets({ stellar: wallets.stellar }, get().network, false);
        }

        const tryRestoreSwiftExDeviceAuth = (): boolean => {
          const validDeviceToken = getValidDeviceToken();
          if (!validDeviceToken) return false;
          const hasSwiftEx = Boolean(
            (wallets.evm &&
              isSwiftExWalletSession(wallets.evm.walletId, rawSession?.peer?.metadata)) ||
            (wallets.stellar &&
              isSwiftExWalletSession(wallets.stellar.walletId, rawSession?.peer?.metadata))
          );
          if (!hasSwiftEx) return false;
          const linked = (['evm', 'stellar'] as const).filter(c => Boolean(wallets[c]));
          set({
            isAuthenticated: true,
            authenticatedChain: wallets.evm ? 'evm' : 'stellar',
            linkedChains: linked,
          });
          ensureWalletLinkedToDevice(undefined, validDeviceToken).catch(() => {});
          return true;
        };

        if (wallets.evm) {
          const session = await restoreAuthSession(wallets.evm.address);
          if (session) {
            const linked: ('evm' | 'stellar')[] = wallets.stellar ? ['evm', 'stellar'] : ['evm'];
            set({
              isAuthenticated: true,
              authenticatedChain: 'evm',
              linkedChains: linked,
            });
          } else if (wallets.stellar) {
            const stellarSession = await restoreAuthSession(wallets.stellar.address);
            if (stellarSession) {
              set({
                isAuthenticated: true,
                authenticatedChain: 'stellar',
                linkedChains: ['stellar', 'evm'],
              });
            } else if (!tryRestoreSwiftExDeviceAuth()) {
              set({ isAuthenticated: false, authenticatedChain: null, linkedChains: [] });
            }
          } else if (!tryRestoreSwiftExDeviceAuth()) {
            set({ isAuthenticated: false, authenticatedChain: null, linkedChains: [] });
          }
        } else if (wallets.stellar) {
          const session = await restoreAuthSession(wallets.stellar.address);
          if (session) {
            set({
              isAuthenticated: true,
              authenticatedChain: 'stellar',
              linkedChains: ['stellar'],
            });
          } else if (!tryRestoreSwiftExDeviceAuth()) {
            set({ isAuthenticated: false, authenticatedChain: null, linkedChains: [] });
          }
        } else {
          set({ isAuthenticated: false, authenticatedChain: null, linkedChains: [] });
        }
      } catch {
        // ignore — finally ensures flags are reset
      } finally {
        set({ isRestoringSession: false, hasRestoredSessions: true });
      }
    },

    setNetwork: async network => {
      if (!IS_TESTNET_ENABLED && network === 'testnet') return;
      if (!IS_MAINNET_ENABLED && network === 'mainnet') return;
      if (network === get().network) return;
      await walletService.setNetwork(network);
      usePortfolioStore.getState().clearAssets();
      useSwapStore.getState().clearPendingTx();
      useSwapStore.setState({
        sellAssetSymbol: '',
        sellAssetAddress: '',
        buyAssetSymbol: '',
        buyAssetAddress: '',
        sellAmount: '',
      });
      useActivationStore.getState().clearActivation();
      StellarSequenceTracker.resetAll();
      await get().logoutAuth();
      set({
        network,
        connectedWallets: {},
        connectionStatus: {},
        hasRestoredSessions: true,
      });
    },

    cancelConnection: () => {
      get().cancelAuthentication();
      walletService.cancelConnection();
      set(state => ({
        pairingUri: null,
        connectingWalletId: null,
        isAuthenticating: false,
        authError: null,
        connectionStatus: {
          ...state.connectionStatus,
          evm:
            state.connectionStatus.evm?.state === 'connecting'
              ? { state: 'idle' }
              : state.connectionStatus.evm,
          stellar:
            state.connectionStatus.stellar?.state === 'connecting'
              ? { state: 'idle' }
              : state.connectionStatus.stellar,
        },
      }));
    },

    openModal: () => {
      set({ isModalOpen: true });
    },
    closeModal: () => {
      get().cancelConnection();
      set({
        isModalOpen: false,
        isAuthenticating: false,
        pairingUri: null,
        connectingWalletId: null,
      });
    },

    isConnected: type => Boolean(get().connectedWallets[type]?.address),
    isConnecting: type =>
      ['connecting', 'signing', 'deriving'].includes(get().connectionStatus[type]?.state ?? ''),

    updateSessionPing: (type: WalletType) => {
      set(state => ({
        sessionLastPingAt: { ...state.sessionLastPingAt, [type]: Date.now() },
      }));
    },

    checkSessionHealth: async () => {
      return walletService.checkSessionHealth();
    },
  }))
);

let listenerInitialized = false;

export const initWalletListener = async () => {
  if (listenerInitialized) return;

  try {
    walletService.onStateChange((type: WalletType, state: ConnectionState) => {
      try {
        if (state === 'disconnected' || state === 'failed') {
          if (state === 'disconnected' && useWalletStore.getState().isDisconnecting) {
            return;
          }
          const disconnectedAddress = useWalletStore.getState().connectedWallets[type]?.address;

          useWalletStore.setState(prev => {
            const remainingWallets = { ...prev.connectedWallets };
            delete remainingWallets[type];
            const remainingStatus = { ...prev.connectionStatus };
            delete remainingStatus[type];
            const remainingPings = { ...prev.sessionLastPingAt };
            delete remainingPings[type];

            const hasWallets = Object.keys(remainingWallets).length > 0;
            const nextRawSession = hasWallets
              ? walletService.getProvider('evm')?.session ||
                walletService.getProvider('stellar')?.session ||
                null
              : null;
            return {
              connectedWallets: remainingWallets,
              connectionStatus: remainingStatus,
              sessionLastPingAt: remainingPings,
              session: nextRawSession,
              // Reset auth state so the next reconnect can trigger authentication cleanly.
              // Without this, if a sign request was in-flight when the session dropped,
              // isAuthenticating stays true and the next connect silently skips auth.
              isAuthenticating: false,
              authError: null,
            };
          });

          const portfolio = usePortfolioStore.getState();
          const remainingWallets = useWalletStore.getState().connectedWallets;
          if (Object.keys(remainingWallets).length === 0) {
            portfolio.clearAssets();
          } else {
            if (type === 'evm') {
              portfolio.clearAssetsByType('evm');
            } else if (type === 'stellar') {
              portfolio.clearAssetsByType('stellar');
            }
          }

          if (type === 'evm' && state === 'disconnected') {
            try {
              Object.keys(localStorage)
                .filter(k => k.startsWith('_sx_hl_agent') || k.startsWith('_sx_aster_agent'))
                .forEach(k => localStorage.removeItem(k));
            } catch {
              // ignore
            }
            signerIframeBridge.revokeKey().catch(() => {});
          }

          if (disconnectedAddress) {
            void clearAccessToken(disconnectedAddress);
          }

          const noWalletsLeft = Object.keys(remainingWallets).length === 0;
          if (noWalletsLeft) {
            clearDeviceToken();
          }

          if (useWalletStore.getState().authenticatedChain === type) {
            void useWalletStore
              .getState()
              .logoutAuth(noWalletsLeft ? undefined : disconnectedAddress);
          } else {
            useWalletStore.setState(prev => ({
              linkedChains: prev.linkedChains.filter(c => c !== type),
              ...(noWalletsLeft
                ? { isAuthenticated: false, authenticatedChain: null, authError: null }
                : {}),
            }));
          }
          return;
        }

        if (state === 'connecting' || state === 'signing' || state === 'deriving') {
          useWalletStore.setState(prev => ({
            connectionStatus: { ...prev.connectionStatus, [type]: { state } },
          }));
          return;
        }

        if (state === 'connected') {
          const session = walletService.getSession(type);
          if (!session) return;

          const address = type === 'evm' ? session.evmAddress : session.stellarAddress;
          if (!address) {
            console.warn(
              `[WalletConnect] Ignored 'connected' state event with empty ${type} address`
            );
            return;
          }

          const updatedWallet: ConnectedWallet = {
            type,
            walletId: session.walletId,
            address,
            chainId: type === 'evm' ? session.evmChainId : session.stellarChainId,
            peerName: session.peerName,
            peerIcon: session.peerIcon,
            peerRedirect: session.peerRedirect,
          };

          const currentStore = useWalletStore.getState();
          const prevWallet = currentStore.connectedWallets[type];
          const isAddressChanged =
            prevWallet?.address && prevWallet.address.toLowerCase() !== address.toLowerCase();

          const pingAt = walletService.getLastPingAt(type);
          const rawSession = walletService.getProvider(type)?.session || null;

          useWalletStore.setState(prev => ({
            connectedWallets: { ...prev.connectedWallets, [type]: updatedWallet },
            connectionStatus: { ...prev.connectionStatus, [type]: { state: 'connected' } },
            session: rawSession,
            ...(isAddressChanged && prev.authenticatedChain === type
              ? { isAuthenticated: false, authenticatedChain: null }
              : {}),
            ...(pingAt !== null
              ? { sessionLastPingAt: { ...prev.sessionLastPingAt, [type]: pingAt } }
              : {}),
          }));
          // Auth reset & prompt on account switch is owned by handleAccountSwitched
          // (via ctx.onAccountChanged) to avoid racing with a duplicate auto-sign call.
        }
      } catch (error: any) {
        console.error(error);
      }
    });

    listenerInitialized = true;
  } catch (error: any) {
    console.error(error);
  }
};

export const selectConnectedWallet = (type: WalletType) => (state: WalletState) =>
  state.connectedWallets[type];

export const selectConnectionStatus = (type: WalletType) => (state: WalletState) =>
  state.connectionStatus[type];

export const selectIsAnyWalletConnected = (state: WalletState) =>
  Object.keys(state.connectedWallets).length > 0;
