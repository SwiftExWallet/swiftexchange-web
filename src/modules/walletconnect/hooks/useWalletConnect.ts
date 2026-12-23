import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import {
  formatWalletDeepLink,
  getWalletRedirectUrls,
  openMobileWallet,
} from '../../../utils/walletConnectUtils';
import { getEVMChains, getStellarConfig } from '../config/chains';
import { WalletType } from '../constants/Wallet';
import type { DiscoveredExtension } from '../services/wallet/types';
import { walletService } from '../services/walletService';
import {
  selectConnectedWallet,
  selectConnectionStatus,
  selectIsAnyWalletConnected,
  useWalletStore,
} from '../store/walletConnectStore';

export const useWalletConnect = () => {
  const {
    connectedWallets,
    connectionStatus,
    isModalOpen,
    network,
    isRestoringSession,
    hasRestoredSessions,
    session,
    pairingUri,
    connectingWalletId,
    setPairingUri,
    setConnectingWalletId,
    isAuthenticated,
    isAuthenticating,
    authError,
    authenticatedChain,
    linkedChains,
    tradingAuthEnabled,
    setTradingAuthEnabled,
    authenticateEvm,
    authenticateStellar,
    logoutAuth,
    connectWallet,
    connectUnified,
    disconnect,
    disconnectAll,
    restoreSessions,
    setNetwork,
    openModal,
    closeModal,
    isConnected,
    isConnecting,
    checkSessionHealth,
  } = useWalletStore(
    useShallow(state => ({
      connectedWallets: state.connectedWallets,
      connectionStatus: state.connectionStatus,
      isModalOpen: state.isModalOpen,
      network: state.network,
      isRestoringSession: state.isRestoringSession,
      hasRestoredSessions: state.hasRestoredSessions,
      session: state.session,
      pairingUri: state.pairingUri,
      connectingWalletId: state.connectingWalletId,
      setPairingUri: state.setPairingUri,
      setConnectingWalletId: state.setConnectingWalletId,
      isAuthenticated: state.isAuthenticated,
      isAuthenticating: state.isAuthenticating,
      authError: state.authError,
      authenticatedChain: state.authenticatedChain,
      linkedChains: state.linkedChains,
      tradingAuthEnabled: state.tradingAuthEnabled,
      setTradingAuthEnabled: state.setTradingAuthEnabled,
      authenticateEvm: state.authenticateEvm,
      authenticateStellar: state.authenticateStellar,
      logoutAuth: state.logoutAuth,
      connectWallet: state.connectWallet,
      connectUnified: state.connectUnified,
      disconnect: state.disconnect,
      disconnectAll: state.disconnectAll,
      restoreSessions: state.restoreSessions,
      setNetwork: state.setNetwork,
      openModal: state.openModal,
      closeModal: state.closeModal,
      isConnected: state.isConnected,
      isConnecting: state.isConnecting,
      checkSessionHealth: state.checkSessionHealth,
    }))
  );

  useEffect(() => {
    if (!hasRestoredSessions && !isRestoringSession) {
      restoreSessions();
    }
  }, [hasRestoredSessions, isRestoringSession, restoreSessions]);

  const activeSessions = useMemo(
    () => Object.keys(connectedWallets) as WalletType[],
    [connectedWallets]
  );

  const connectedCount = activeSessions.length;
  const isAnyWalletConnected = connectedCount > 0;

  const getProvider = useCallback(
    (type: WalletType) => {
      if (!connectedWallets[type]) return null;
      return walletService.getProvider(type);
    },
    [connectedWallets]
  );

  const getWalletInfo = useCallback(
    (type: WalletType) => connectedWallets[type] || null,
    [connectedWallets]
  );

  const getConnectionStatus = useCallback(
    (type: WalletType) => connectionStatus[type] || { state: 'idle' as const },
    [connectionStatus]
  );

  const getInstalledWallets = useCallback(() => walletService.getInstalledWallets(), []);

  return useMemo(
    () => ({
      connectedWallets,
      connectionStatus,
      network,
      isRestoringSession,
      session,

      isAuthenticated,
      isAuthenticating,
      authError,
      authenticatedChain,
      linkedChains,
      tradingAuthEnabled,
      setTradingAuthEnabled,
      authenticateEvm,
      authenticateStellar,
      logoutAuth,

      isAnyWalletConnected,
      connectedCount,
      activeSessions,

      isModalOpen,
      connectWallet,
      connectUnified,
      disconnect,
      disconnectAll,
      restoreSessions,
      checkSessionHealth,

      setNetwork,

      openModal,
      closeModal,

      isConnected,
      isConnecting,

      pairingUri,
      connectingWalletId,
      setPairingUri,
      setConnectingWalletId,

      getProvider,
      getWalletInfo,
      getConnectionStatus,
      getInstalledWallets,
    }),
    [
      connectedWallets,
      connectionStatus,
      network,
      isRestoringSession,
      session,
      isAuthenticated,
      isAuthenticating,
      authError,
      authenticatedChain,
      linkedChains,
      tradingAuthEnabled,
      setTradingAuthEnabled,
      authenticateEvm,
      authenticateStellar,
      logoutAuth,
      isAnyWalletConnected,
      connectedCount,
      activeSessions,
      isModalOpen,
      connectWallet,
      connectUnified,
      disconnect,
      disconnectAll,
      restoreSessions,
      checkSessionHealth,
      setNetwork,
      openModal,
      closeModal,
      isConnected,
      isConnecting,
      pairingUri,
      connectingWalletId,
      setPairingUri,
      setConnectingWalletId,
      getProvider,
      getWalletInfo,
      getConnectionStatus,
      getInstalledWallets,
    ]
  );
};

export const useEVMWallet = () => {
  const wallet = useWalletStore(selectConnectedWallet('evm'));
  const status = useWalletStore(selectConnectionStatus('evm'));

  const connectWallet = useWalletStore(state => state.connectWallet);
  const disconnect = useWalletStore(state => state.disconnect);

  const connected = Boolean(wallet?.address);
  const connecting = ['connecting', 'signing', 'deriving'].includes(status?.state ?? '');

  const connect = useCallback(
    async (walletId: string) => {
      await connectWallet('evm', walletId);
    },
    [connectWallet]
  );

  const disconnectWallet = useCallback(async () => {
    try {
      await disconnect('evm');
    } catch (error: any) {
      console.error(error);
    }
  }, [disconnect]);

  const getProvider = useCallback(() => {
    if (!wallet) return null;
    return walletService.getProvider('evm');
  }, [wallet]);

  return {
    wallet,
    status: status || { state: 'idle' as const },
    isConnected: connected,
    isConnecting: connecting,
    connect,
    disconnect: disconnectWallet,
    getProvider,
  };
};

export const useStellarWallet = () => {
  const wallet = useWalletStore(selectConnectedWallet('stellar'));
  const status = useWalletStore(selectConnectionStatus('stellar'));

  const connectWallet = useWalletStore(state => state.connectWallet);
  const disconnect = useWalletStore(state => state.disconnect);

  const connected = Boolean(wallet?.address);
  const connecting = ['connecting', 'signing', 'deriving'].includes(status?.state ?? '');

  const connect = useCallback(
    async (walletId: string) => {
      await connectWallet('stellar', walletId);
    },
    [connectWallet]
  );

  const disconnectWallet = useCallback(async () => {
    try {
      await disconnect('stellar');
    } catch (error: any) {
      console.error(error);
    }
  }, [disconnect]);

  const getProvider = useCallback(() => {
    if (!wallet) return null;
    return walletService.getProvider('stellar');
  }, [wallet]);

  return {
    wallet,
    status: status || { state: 'idle' as const },
    isConnected: connected,
    isConnecting: connecting,
    connect,
    disconnect: disconnectWallet,
    getProvider,
  };
};

export const useIsAnyWalletConnected = () => {
  return useWalletStore(selectIsAnyWalletConnected);
};

export const useInstalledWallets = () => {
  return useExtensionDetector().installedWallets;
};

export const useWalletNetwork = () => {
  const network = useWalletStore(state => state.network);
  const setNetwork = useWalletStore(state => state.setNetwork);

  const availableEVMChains = useMemo(() => getEVMChains(network), [network]);
  const currentStellarConfig = useMemo(() => getStellarConfig(network), [network]);

  const switchNetwork = useCallback(
    async (newNetwork: 'mainnet' | 'testnet') => {
      if (network === newNetwork) return;
      await setNetwork(newNetwork);
    },
    [network, setNetwork]
  );

  return {
    network,
    switchNetwork,
    availableEVMChains,
    currentStellarConfig,
  };
};

export const useWalletModal = () => {
  const isModalOpen = useWalletStore(state => state.isModalOpen);
  const openModal = useWalletStore(state => state.openModal);
  const closeModal = useWalletStore(state => state.closeModal);

  return {
    isModalOpen,
    openModal,
    closeModal,
  };
};

export const useWalletConnectionStatus = (type: WalletType) => {
  const wallet = useWalletStore(selectConnectedWallet(type));
  const status = useWalletStore(selectConnectionStatus(type));

  const isConnected = Boolean(wallet?.address);
  const isConnecting = ['connecting', 'signing', 'deriving'].includes(status?.state ?? '');

  return useMemo(
    () => ({
      status: status || { state: 'idle' as const },
      isConnected,
      isConnecting,
    }),
    [status, isConnected, isConnecting]
  );
};

/**
 * Reactive browser extension detector. Listens to EIP-6963 announces and window injection events.
 */
export const useExtensionDetector = () => {
  const [installedWallets, setInstalledWallets] = useState<string[]>(() =>
    walletService.getInstalledWallets()
  );
  const [discoveredExtensions, setDiscoveredExtensions] = useState<DiscoveredExtension[]>(() => [
    ...walletService.getDiscoveredExtensions(),
    ...walletService.discoverStellarExtensions(),
  ]);

  useEffect(() => {
    const refresh = () => {
      setInstalledWallets(walletService.getInstalledWallets());
      setDiscoveredExtensions([
        ...walletService.getDiscoveredExtensions(),
        ...walletService.discoverStellarExtensions(),
      ]);
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('eip6963:announceProvider', refresh);
      window.addEventListener('load', refresh);
    }

    // Initial check and deferred check for extensions that inject late
    refresh();
    const timer = setTimeout(refresh, 500);

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('eip6963:announceProvider', refresh);
        window.removeEventListener('load', refresh);
      }
      clearTimeout(timer);
    };
  }, []);

  const isInstalled = useCallback(
    (walletId: string) => {
      return installedWallets.includes(walletId) || walletService.isExtensionInstalled(walletId);
    },
    [installedWallets]
  );

  return {
    installedWallets,
    discoveredExtensions,
    isInstalled,
  };
};

/**
 * Hook for initiating and parsing mobile native/universal deep-links from WalletConnect URIs.
 */
export const useWalletDeepLink = (walletId?: string | null) => {
  const pairingUri = useWalletStore(state => state.pairingUri);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const urls = useMemo(() => {
    if (!walletId || !pairingUri) return null;
    return getWalletRedirectUrls(walletId, pairingUri);
  }, [walletId, pairingUri]);

  const deepLink = useMemo(() => {
    if (!walletId || !pairingUri) return null;
    return formatWalletDeepLink(walletId, pairingUri, true);
  }, [walletId, pairingUri]);

  const openApp = useCallback(() => {
    if (!walletId || !pairingUri) return;
    openMobileWallet(walletId, pairingUri);
  }, [walletId, pairingUri]);

  const copyUri = useCallback(async () => {
    if (!pairingUri) return false;
    try {
      await navigator.clipboard.writeText(pairingUri);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 2000);
      return true;
    } catch {
      return false;
    }
  }, [pairingUri]);

  return useMemo(
    () => ({
      pairingUri,
      deepLink,
      nativeUrl: urls?.native,
      universalUrl: urls?.universal,
      isUriReady: !!pairingUri,
      isGenerating: !pairingUri,
      copied,
      openApp,
      copyUri,
    }),
    [pairingUri, deepLink, urls, copied, openApp, copyUri]
  );
};
