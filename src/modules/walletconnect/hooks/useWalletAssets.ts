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

export function useWalletAssets(network: string): UseWalletAssetsReturn {
  const { connectedWallets, isAuthenticated } = useWalletStore(
    useShallow(s => ({ connectedWallets: s.connectedWallets, isAuthenticated: s.isAuthenticated }))
  );

  const storeAssets = usePortfolioStore(state => state.assets);
  const isLoading = usePortfolioStore(state => state.isLoading);
  const isFetching = usePortfolioStore(state => state.isFetching);
  const hasError = usePortfolioStore(state => state.hasError);
  const errorMessage = usePortfolioStore(state => state.errorMessage || '');
  const providerStatus = usePortfolioStore(state => state.providerStatus);
  const fetchAssets = usePortfolioStore(state => state.fetchAssets);
  const refreshAssets = usePortfolioStore(state => state.refreshAssets);

  useEffect(() => {
    const hasAuth = isAuthenticated || Boolean(getEffectiveAuthToken());
    const canFetchEvm = hasAuth && Boolean(connectedWallets.evm?.address);
    const canFetchStellar = Boolean(connectedWallets.stellar?.address);

    if (canFetchEvm || canFetchStellar) {
      const walletsToFetch = {
        ...(canFetchEvm ? { evm: connectedWallets.evm } : {}),
        ...(canFetchStellar ? { stellar: connectedWallets.stellar } : {}),
      };
      fetchAssets(walletsToFetch, network);
    }

    const interval = setInterval(() => {
      const currentWallets = useWalletStore.getState().connectedWallets;
      const hasIntervalAuth =
        useWalletStore.getState().isAuthenticated || Boolean(getEffectiveAuthToken());
      const canIntervalEvm = hasIntervalAuth && Boolean(currentWallets.evm?.address);
      const canIntervalStellar = Boolean(currentWallets.stellar?.address);

      if (document.visibilityState === 'visible' && (canIntervalEvm || canIntervalStellar)) {
        const walletsToFetch = {
          ...(canIntervalEvm ? { evm: currentWallets.evm } : {}),
          ...(canIntervalStellar ? { stellar: currentWallets.stellar } : {}),
        };
        fetchAssets(walletsToFetch, network);
      }
    }, 30000);

    return () => clearInterval(interval);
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
