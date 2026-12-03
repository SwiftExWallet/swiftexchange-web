import { useCallback, useEffect, useRef, useState } from 'react';

import { useWalletConnect } from '@/modules/walletconnect/hooks/useWalletConnect';
import { useWalletStore } from '@/modules/walletconnect/store/walletConnectStore';
import { portfolioUtils } from '@/modules/walletconnect/utils/portfolioUtils';

import type { SingleVaultConfig } from '../config/vault.config';
import { getVaultEnvironment } from '../config/vault.config';
import { VaultService } from '../service/vaultService';
import type { UserVaultPosition, VaultMetrics } from '../types/vault.types';
import { stroopsToNumber } from '../utils/vaultFormatters';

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
  const requestSeqRef = useRef(0);

  const refreshData = useCallback(async () => {
    const seq = ++requestSeqRef.current;

    // Only trigger full loading state on initial fetch to avoid flickering UI during 20s polling
    if (!hasLoadedRef.current) {
      setIsLoading(true);
    }
    setError(null);

    try {
      const activeEnv = getVaultEnvironment(currentNetwork);
      setVaultConfigs(activeEnv.vaults);

      const metricsMap: Record<string, VaultMetrics> = {};
      const positionsMap: Record<string, UserVaultPosition> = {};
      const balancesMap: Record<string, string> = {};
      const pricesMap: Record<string, number> = {};

      await Promise.all(
        activeEnv.vaults.map(async vault => {
          const [priceResult, metricsResult] = await Promise.all([
            portfolioUtils
              .getCachedUsdPrice(
                vault.underlyingAsset.symbol,
                vault.underlyingAsset.coingeckoId,
                vault.underlyingAsset.oraclePriceUsd ?? 1
              )
              .catch(() => vault.underlyingAsset.oraclePriceUsd ?? 1),
            VaultService.fetchVaultMetrics(vault, currentNetwork).catch(e => {
              console.warn(`[useVaultData] Error fetching metrics for ${vault.id}:`, e);
              return null;
            }),
          ]);

          pricesMap[vault.id] = priceResult;
          if (metricsResult) {
            metricsMap[vault.id] = metricsResult;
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

            if (posResult) positionsMap[vault.id] = posResult;
            if (balResult) balancesMap[vault.id] = balResult.balanceFormatted;
          }
        })
      );

      if (seq !== requestSeqRef.current) return;

      hasLoadedRef.current = true;
      setMetrics(metricsMap);
      setPositions(positionsMap);
      setWalletBalances(balancesMap);
      setUsdPrices(pricesMap);
    } catch (err: any) {
      if (seq !== requestSeqRef.current) return;
      setError(err?.message || 'Failed to load vault data');
    } finally {
      if (seq === requestSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [currentNetwork, stellarAddress]);

  useEffect(() => {
    refreshData();
    const interval = setInterval(refreshData, 20000);
    return () => clearInterval(interval);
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
    refreshData,
  };
};
