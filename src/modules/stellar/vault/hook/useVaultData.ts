import { useCallback, useEffect, useRef, useState } from 'react';

import { useWalletConnect } from '@/modules/walletconnect/hooks/useWalletConnect';
import { useWalletStore } from '@/modules/walletconnect/store/walletConnectStore';
import { portfolioUtils } from '@/modules/walletconnect/utils/portfolioUtils';

import type { SingleVaultConfig } from '../config/vault.config';
import { getVaultEnvironment } from '../config/vault.config';
import { VaultService } from '../service/vaultService';
import type { UserVaultPosition, VaultMetrics } from '../types/vault.types';
import { stroopsToNumber } from '../utils/vaultFormatters';

const STALE_ON_FOCUS_MS = 60_000;

export const useVaultData = () => {
  const currentNetwork = useWalletStore(state => state.network);
  const { connectedWallets } = useWalletConnect();
  const stellarAddress = connectedWallets.stellar?.address || '';

  const env = getVaultEnvironment(currentNetwork);
  const [vaultConfigs, setVaultConfigs] = useState<SingleVaultConfig[]>(env.vaults);
  const [metrics, setMetrics] = useState<Record<string, VaultMetrics>>({});
  const [positions, setPositions] = useState<Record<string, UserVaultPosition>>({});
  const [walletBalances, setWalletBalances] = useState<Record<string, string>>({});
  const [usdPrices, setUsdPrices] = useState<Record<string, number>>({});
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const hasLoadedRef = useRef(false);
  const lastNetworkRef = useRef(currentNetwork);
  const lastAddressRef = useRef(stellarAddress);
  const lastFetchedAtRef = useRef(0);
  const requestSeqRef = useRef(0);
  const inFlightRef = useRef(false);

  const refreshData = useCallback(
    async (options: { isFocusRefresh?: boolean; bypassCache?: boolean } = {}) => {
      const { isFocusRefresh = false, bypassCache = false } = options;
      if (isFocusRefresh && inFlightRef.current) return;

      const seq = ++requestSeqRef.current;
      inFlightRef.current = true;

      if (lastNetworkRef.current !== currentNetwork) {
        lastNetworkRef.current = currentNetwork;
        hasLoadedRef.current = false;
        lastFetchedAtRef.current = 0;
        setMetrics({});
        setPositions({});
        setWalletBalances({});
      }

      if (lastAddressRef.current !== stellarAddress) {
        lastAddressRef.current = stellarAddress;
        lastFetchedAtRef.current = 0;
        setPositions({});
        setWalletBalances({});
      }

      if (bypassCache) {
        VaultService.clearMetricsCache();
      }

      if (!hasLoadedRef.current) {
        setIsLoading(true);
      }
      setError(null);

      try {
        const activeEnv = getVaultEnvironment(currentNetwork);
        setVaultConfigs(activeEnv.vaults);

        // Seed USD prices immediately with oracle prices so CoinGecko never blocks initial render
        const initialPrices: Record<string, number> = {};
        for (const v of activeEnv.vaults) {
          initialPrices[v.id] = v.underlyingAsset.oraclePriceUsd ?? 1;
        }
        setUsdPrices(prev => ({ ...initialPrices, ...prev }));

        const metricsMap: Record<string, VaultMetrics> = {};
        const positionsMap: Record<string, UserVaultPosition> = {};
        const balancesMap: Record<string, string> = {};

        await Promise.all(
          activeEnv.vaults.map(async vault => {
            // Update live USD price in background without blocking vault metrics
            portfolioUtils
              .getCachedUsdPrice(
                vault.underlyingAsset.symbol,
                vault.underlyingAsset.coingeckoId,
                vault.underlyingAsset.oraclePriceUsd ?? 1
              )
              .then(price => {
                if (seq === requestSeqRef.current) {
                  setUsdPrices(prev => ({ ...prev, [vault.id]: price }));
                }
              })
              .catch(() => {});

            const metricsResult = await VaultService.fetchVaultMetrics(vault, currentNetwork).catch(
              e => {
                console.warn(`[useVaultData] Error fetching metrics for ${vault.id}:`, e);
                return null;
              }
            );

            if (seq !== requestSeqRef.current) return;

            if (metricsResult) {
              metricsMap[vault.id] = metricsResult;
              hasLoadedRef.current = true;
              setMetrics(prev => ({ ...prev, [vault.id]: metricsResult }));
              setIsLoading(false);
            }

            if (stellarAddress) {
              const [posResult, balResult] = await Promise.all([
                VaultService.fetchUserPosition(
                  vault,
                  stellarAddress,
                  currentNetwork,
                  metricsResult ?? undefined
                ).catch(e => {
                  console.warn(`[useVaultData] Error fetching position for ${vault.id}:`, e);
                  return null;
                }),
                VaultService.fetchUserWalletBalance(
                  vault.underlyingAsset.contractId,
                  stellarAddress,
                  currentNetwork,
                  vault.underlyingAsset.decimals
                ).catch(e => {
                  console.warn(`[useVaultData] Error fetching balance for ${vault.id}:`, e);
                  return null;
                }),
              ]);

              if (seq !== requestSeqRef.current) return;

              if (posResult) {
                positionsMap[vault.id] = posResult;
                setPositions(prev => ({ ...prev, [vault.id]: posResult }));
              }
              if (balResult) {
                balancesMap[vault.id] = balResult.balanceFormatted;
                setWalletBalances(prev => ({ ...prev, [vault.id]: balResult.balanceFormatted }));
              }
            }
          })
        );

        if (seq !== requestSeqRef.current) return;

        if (activeEnv.vaults.length > 0 && Object.keys(metricsMap).length === 0) {
          setError('Unable to reach Stellar Soroban RPC. Please check your connection and retry.');
        } else {
          lastFetchedAtRef.current = Date.now();
          hasLoadedRef.current = true;
        }
      } catch (err: any) {
        if (seq !== requestSeqRef.current) return;
        setError(err?.message || 'Failed to load vault data');
      } finally {
        if (seq === requestSeqRef.current) {
          inFlightRef.current = false;
          setIsLoading(false);
        }
      }
    },
    [currentNetwork, stellarAddress]
  );

  useEffect(() => {
    refreshData();

    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastFetchedAtRef.current > STALE_ON_FOCUS_MS
      ) {
        refreshData({ isFocusRefresh: true });
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [refreshData]);

  // Total deposited across all vaults by user
  const totalUserDepositedUsd = vaultConfigs.reduce((sum, vault) => {
    const pos = positions[vault.id];
    if (!pos) return sum;
    const units = stroopsToNumber(pos.underlyingAssets, vault.underlyingAsset.decimals);
    const price = usdPrices[vault.id] ?? vault.underlyingAsset.oraclePriceUsd ?? 1;
    return sum + units * price;
  }, 0);

  // Total Value Locked across all vaults in active network
  const totalTvlUsd = vaultConfigs.reduce((sum, vault) => {
    const m = metrics[vault.id];
    if (!m) return sum;
    const units = stroopsToNumber(m.totalAssets, vault.underlyingAsset.decimals);
    const price = usdPrices[vault.id] ?? vault.underlyingAsset.oraclePriceUsd ?? 1;
    return sum + units * price;
  }, 0);

  return {
    network: currentNetwork,
    stellarAddress,
    vaultConfigs,
    metrics,
    positions,
    walletBalances,
    usdPrices,
    totalUserDepositedUsd,
    totalTvlUsd,
    isLoading,
    error,
    refreshData: () => refreshData({ bypassCache: true }),
  };
};
