import { useCallback, useEffect, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { getEffectiveAuthToken } from '../../../service/apiService';
import { type Asset, type ProviderStatus, usePortfolioStore } from '../store/portfolioStore';
import { useWalletStore } from '../store/walletConnectStore';

interface UseWalletAssetsReturn {
  assets: Asset[];
  loading: boolean;
  isRefreshing: boolean;
  totalValue: number;
  hasError: boolean;
  errorMessage: string;
  /** Per-provider fetch status — use this to show per-chain stale/error banners */
  providerStatus: Record<string, ProviderStatus>;
  refetch: () => Promise<void>;
}

const POLL_INTERVAL_MS = 30_000;
let pollSubscriberCount = 0;
let sharedPollInterval: ReturnType<typeof setInterval> | null = null;
let activePollNetwork = '';

function subscribeAssetsPoller(network: string): () => void {
  activePollNetwork = network;
  pollSubscriberCount += 1;

  if (!sharedPollInterval) {
    sharedPollInterval = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const currentWallets = useWalletStore.getState().connectedWallets;
      const hasIntervalAuth =
        useWalletStore.getState().isAuthenticated || Boolean(getEffectiveAuthToken());
      const canIntervalEvm = hasIntervalAuth && Boolean(currentWallets.evm?.address);
      const canIntervalStellar = Boolean(currentWallets.stellar?.address);

      if (canIntervalEvm || canIntervalStellar) {
        const walletsToFetch = {
          ...(canIntervalEvm ? { evm: currentWallets.evm } : {}),
          ...(canIntervalStellar ? { stellar: currentWallets.stellar } : {}),
        };
        void usePortfolioStore.getState().fetchAssets(walletsToFetch, activePollNetwork);
      }
    }, POLL_INTERVAL_MS);
  }

  return () => {
    pollSubscriberCount = Math.max(0, pollSubscriberCount - 1);
    if (pollSubscriberCount === 0 && sharedPollInterval) {
      clearInterval(sharedPollInterval);
      sharedPollInterval = null;
    }
  };
}

export function useWalletAssets(network: string): UseWalletAssetsReturn {
  const { connectedWallets, isAuthenticated } = useWalletStore(
    useShallow(s => ({ connectedWallets: s.connectedWallets, isAuthenticated: s.isAuthenticated }))
  );

  const {
    storeAssets,
    isLoading,
    isFetching,
    hasError,
    errorMessage,
    providerStatus,
    fetchAssets,
    refreshAssets,
  } = usePortfolioStore(
    useShallow(state => ({
      storeAssets: state.assets,
      isLoading: state.isLoading,
      isFetching: state.isFetching,
      hasError: state.hasError,
      errorMessage: state.errorMessage || '',
      providerStatus: state.providerStatus,
      fetchAssets: state.fetchAssets,
      refreshAssets: state.refreshAssets,
    }))
  );

  useEffect(() => {
    const hasAuth = isAuthenticated || Boolean(getEffectiveAuthToken());
    const canFetchEvm = hasAuth && Boolean(connectedWallets.evm?.address);
    const canFetchStellar = Boolean(connectedWallets.stellar?.address);

    if (canFetchEvm || canFetchStellar) {
      const walletsToFetch = {
        ...(canFetchEvm ? { evm: connectedWallets.evm } : {}),
        ...(canFetchStellar ? { stellar: connectedWallets.stellar } : {}),
      };
      void fetchAssets(walletsToFetch, network);
    }

    return subscribeAssetsPoller(network);
  }, [connectedWallets, isAuthenticated, network, fetchAssets]);

  const assets = useMemo(() => {
    const hasEvm = Boolean(connectedWallets.evm?.address);
    const hasStellar = Boolean(connectedWallets.stellar?.address);
    return storeAssets.filter(a => {
      if (a.chainType === 'evm') return hasEvm;
      if (a.chainType === 'stellar') return hasStellar;
      return hasEvm || hasStellar;
    });
  }, [storeAssets, connectedWallets.evm?.address, connectedWallets.stellar?.address]);

  const totalValue = useMemo(() => {
    return assets.reduce((sum, a) => sum + (a.balance || 0) * (a.current_price || 0), 0);
  }, [assets]);

  const refetch = useCallback(async () => {
    const hasAuth = isAuthenticated || Boolean(getEffectiveAuthToken());
    const canFetchEvm = hasAuth && Boolean(connectedWallets.evm?.address);
    const canFetchStellar = Boolean(connectedWallets.stellar?.address);
    if (!canFetchEvm && !canFetchStellar) return;
    await refreshAssets(
      {
        ...(canFetchEvm ? { evm: connectedWallets.evm } : {}),
        ...(canFetchStellar ? { stellar: connectedWallets.stellar } : {}),
      },
      network
    );
  }, [connectedWallets, isAuthenticated, network, refreshAssets]);

  return {
    assets,
    loading: isLoading,
    isRefreshing: isFetching,
    totalValue,
    hasError,
    errorMessage,
    providerStatus,
    refetch,
  };
}
