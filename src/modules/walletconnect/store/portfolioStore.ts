import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import { createJSONStorage, persist } from 'zustand/middleware';

import { portfolioService } from '../portfolio/PortfolioService';
import { portfolioUtils } from '../utils/portfolioUtils';

export interface Asset {
  id: string;
  symbol: string;
  name: string;
  image: string;
  balance: number | null;
  current_price: number;
  price_change_percentage_24h: number;
  chainName: string;
  chainId?: number | string;
  chainType?: 'evm' | 'stellar';
  isNative?: boolean;
  address?: string;
  decimals?: number;
  blockExplorerUrl?: string;
  sparkline?: number[];
}

export interface ProviderStatus {
  status: 'idle' | 'loading' | 'success' | 'stale' | 'error';
  lastUpdated: number;
  lastSuccess?: number;
  staleSince?: number;
  error?: string;
}

interface PortfolioState {
  assets: Asset[];
  isLoading: boolean;
  lastFetched: number;
  network: string;
  isFetching: boolean;
  hasError: boolean;
  errorMessage: string | null;
  providerStatus: Record<string, ProviderStatus>;
  lastConnectedWalletsStr: string;
}

interface PortfolioActions {
  fetchAssets: (
    connectedWallets: Record<string, { address: string } | undefined>,
    network: string,
    force?: boolean
  ) => Promise<void>;
  refreshAssets: (
    connectedWallets: Record<string, { address: string } | undefined>,
    network: string
  ) => Promise<void>;
  updateAsset: (asset: Asset) => void;
  getAssetBalance: (chainId: number | string, symbol: string) => number;
  clearAssets: () => void;
  clearAssetsByType: (chainType: 'evm' | 'stellar') => void;
  enrichPrices: () => Promise<void>;
}

const CACHE_TTL = 60_000;
let enrichInFlight = false;
let queuedFetchParams: {
  connectedWallets: Record<string, { address: string } | undefined>;
  network: string;
  force?: boolean;
} | null = null;

export const usePortfolioStore = create<PortfolioState & PortfolioActions>()(
  subscribeWithSelector(
    persist(
      (set, get) => ({
        assets: [],
        isLoading: false,
        lastFetched: 0,
        network: 'mainnet',
        isFetching: false,
        hasError: false,
        errorMessage: null,
        providerStatus: {},
        lastConnectedWalletsStr: '',

        updateAsset: (newAsset: Asset) => {
          set(state => {
            const index = state.assets.findIndex(a => a.id === newAsset.id);
            const nextAssets = [...state.assets];
            if (index >= 0) {
              nextAssets[index] = { ...nextAssets[index], ...newAsset };
            } else {
              nextAssets.push(newAsset);
            }
            return {
              assets: nextAssets.sort((a, b) => {
                const valA = (a.balance || 0) * (a.current_price || 0);
                const valB = (b.balance || 0) * (b.current_price || 0);
                return valB - valA;
              }),
            };
          });
        },

        getAssetBalance: (chainId: number | string, symbol: string) => {
          const asset = get().assets.find(
            a => a.chainId === chainId && a.symbol.toUpperCase() === symbol.toUpperCase()
          );
          return asset?.balance || 0;
        },

        clearAssets: () => {
          queuedFetchParams = null;
          set({
            assets: [],
            lastFetched: 0,
            providerStatus: {},
            lastConnectedWalletsStr: '',
            isLoading: false,
            isFetching: false,
            hasError: false,
            errorMessage: null,
          });
          try {
            usePortfolioStore.persist?.clearStorage();
          } catch {
            /* ignore */
          }
        },

        clearAssetsByType: (chainType: 'evm' | 'stellar') => {
          queuedFetchParams = null;
          set(state => ({
            assets: state.assets.filter(a => a.chainType !== chainType),
            lastFetched: 0,
            lastConnectedWalletsStr: '',
            isFetching: false,
            isLoading: false,
            providerStatus: {
              ...state.providerStatus,
              [chainType]: { status: 'idle', lastUpdated: 0 },
            },
          }));
        },

        fetchAssets: async (
          connectedWallets: Record<string, { address: string } | undefined>,
          network: string,
          force: boolean = false
        ) => {
          const state = get();
          const now = Date.now();

          // If a fetch is already in flight, queue this request so we don't drop newly connected wallets
          if (state.isFetching) {
            queuedFetchParams = {
              connectedWallets,
              network,
              force: force || queuedFetchParams?.force,
            };
            return;
          }

          const currentWalletsStr = JSON.stringify(connectedWallets);
          const walletsChanged = state.lastConnectedWalletsStr !== currentWalletsStr;

          const isRecentlyFetched = now - state.lastFetched < CACHE_TTL;
          const isNetworkSame = state.network === network;
          const hasData = state.assets.length > 0;

          const hasEvmWallet = !!connectedWallets.evm?.address;
          const hasStellarWallet = !!connectedWallets.stellar?.address;
          const hasEvmData = state.assets.some(a => a.chainType === 'evm');
          const hasStellarData = state.assets.some(a => a.chainType === 'stellar');

          // If a connected wallet has NO loaded data at all, we MUST fetch it (never skip due to CACHE_TTL)
          const missingDataForConnectedWallet =
            (hasEvmWallet && !hasEvmData) || (hasStellarWallet && !hasStellarData);

          if (
            !force &&
            !walletsChanged &&
            !missingDataForConnectedWallet &&
            isRecentlyFetched &&
            isNetworkSame &&
            hasData
          ) {
            return;
          }

          const providersToFetch = portfolioService.getProviders().filter(p => {
            if (p.id === 'evm') return !!connectedWallets.evm?.address;
            if (p.id === 'stellar') return !!connectedWallets.stellar?.address;

            return true;
          });

          if (providersToFetch.length === 0) return;

          set({
            isLoading: state.assets.length === 0,
            isFetching: true,
            network,
            hasError: false,
            errorMessage: null,
            lastConnectedWalletsStr: currentWalletsStr,
            providerStatus: providersToFetch.reduce(
              (acc, p) => ({
                ...acc,
                [p.id]: { status: 'loading', lastUpdated: Date.now() },
              }),
              state.providerStatus
            ),
          });

          const updateStateWithAssets = (newAssets: Asset[], chainType: string) => {
            set(s => {
              const otherAssets = s.assets.filter(a => a.chainType !== chainType);

              // Preserve cached price and percentage data if new assets have a price of 0
              const enrichedNewAssets = newAssets.map(newAsset => {
                const existingAsset = s.assets.find(a => a.id === newAsset.id);
                if (existingAsset && (!newAsset.current_price || newAsset.current_price === 0)) {
                  return {
                    ...newAsset,
                    current_price: existingAsset.current_price || 0,
                    price_change_percentage_24h: existingAsset.price_change_percentage_24h || 0,
                  };
                }
                return newAsset;
              });

              const combined = [...otherAssets, ...enrichedNewAssets];
              const sorted = combined.sort((a, b) => {
                const valA = (a.balance || 0) * (a.current_price || 0);
                const valB = (b.balance || 0) * (b.current_price || 0);
                return valB - valA;
              });

              return { assets: sorted };
            });
          };

          let completedCount = 0;
          const fetchPromises = providersToFetch.map(async p => {
            try {
              const assets = await p.fetch({
                connectedWallets,
                network,
                onSyncPending: () => {
                  if (typeof window !== 'undefined') {
                    setTimeout(() => {
                      get().fetchAssets(connectedWallets, network, true);
                    }, 2500);
                  }
                },
              });
              if (get().lastConnectedWalletsStr !== currentWalletsStr) return;

              updateStateWithAssets(assets, p.id);

              set(s => ({
                providerStatus: {
                  ...s.providerStatus,
                  [p.id]: {
                    status: 'success',
                    lastUpdated: Date.now(),
                    lastSuccess: Date.now(),
                    staleSince: undefined,
                    error: undefined,
                  },
                },
              }));
            } catch (e) {
              if (get().lastConnectedWalletsStr !== currentWalletsStr) return;
              console.error(`[PortfolioStore] Provider ${p.id} failed`, e);
              set(s => {
                // 'stale' when we have old cached data to still show; hard 'error' when there's nothing.
                const hasCachedData = s.assets.some(a => a.chainType === p.id);
                const prevStatus = s.providerStatus[p.id];
                const lastSuccess =
                  prevStatus?.lastSuccess ?? (hasCachedData ? Date.now() : undefined);
                return {
                  providerStatus: {
                    ...s.providerStatus,
                    [p.id]: {
                      status: hasCachedData ? 'stale' : 'error',
                      lastUpdated: Date.now(),
                      lastSuccess,
                      staleSince: hasCachedData ? Date.now() : undefined,
                      error: String(e),
                    },
                  },
                };
              });
            } finally {
              completedCount++;
              if (
                completedCount === providersToFetch.length &&
                get().lastConnectedWalletsStr === currentWalletsStr
              ) {
                const finalState = get();
                const allStatuses = Object.values(finalState.providerStatus);
                // hasError = true ONLY when every active provider is in hard 'error' (no cache at all).
                // 'stale' providers have old data to show — they do not constitute a hard error.
                const allHardErrored =
                  allStatuses.length > 0 && allStatuses.every(ps => ps.status === 'error');
                const hasStaleness = allStatuses.some(ps => ps.status === 'stale');

                set({
                  isFetching: false,
                  isLoading: false,
                  lastFetched: Date.now(),
                  hasError: allHardErrored,
                  errorMessage: allHardErrored
                    ? 'Unable to load portfolio data. Check your connection.'
                    : hasStaleness
                      ? 'Some portfolio data could not be refreshed'
                      : null,
                });

                if (!enrichInFlight && get().assets.some(a => (a.balance || 0) > 0)) {
                  enrichInFlight = true;
                  get()
                    .enrichPrices()
                    .finally(() => {
                      enrichInFlight = false;
                    });
                }

                // Process queued fetch if another request came in while in flight
                if (queuedFetchParams) {
                  const nextParams = queuedFetchParams;
                  queuedFetchParams = null;
                  void get().fetchAssets(
                    nextParams.connectedWallets,
                    nextParams.network,
                    nextParams.force
                  );
                }
              }
            }
          });

          await Promise.all(fetchPromises);
        },

        refreshAssets: async (
          connectedWallets: Record<string, { address: string } | undefined>,
          network: string
        ) => {
          await get().fetchAssets(connectedWallets, network, true);
        },

        enrichPrices: async () => {
          const { assets } = get();
          const needsPrice = assets.filter(a => (a.balance || 0) > 0);
          if (needsPrice.length === 0) return;

          try {
            const symbols = Array.from(new Set(needsPrice.map(a => a.symbol)));
            const priceData = await portfolioUtils.fetchBatchPrices(symbols);

            set(s => {
              const updatedAssets = s.assets.map(asset => {
                const newData = priceData[asset.symbol.toUpperCase()];
                if (newData) {
                  return {
                    ...asset,
                    current_price: asset.current_price === 0 ? newData.usd : asset.current_price,
                    price_change_percentage_24h:
                      newData.usd_24h_change || asset.price_change_percentage_24h,
                    sparkline: newData.sparkline || asset.sparkline,
                  };
                }
                return asset;
              });

              return {
                assets: updatedAssets.sort((a, b) => {
                  const valA = (a.balance || 0) * (a.current_price || 0);
                  const valB = (b.balance || 0) * (b.current_price || 0);
                  return valB - valA;
                }),
              };
            });
          } catch (err) {
            console.warn('[PortfolioStore] Price enrichment failed:', err);
          }
        },
      }),
      {
        name: 'portfolio-storage',
        version: 1,
        storage: createJSONStorage(() => localStorage),
        migrate: persisted =>
          persisted && typeof persisted === 'object' ? (persisted as Partial<PortfolioState>) : {},
        partialize: state => ({
          assets: state.assets,
          lastFetched: state.lastFetched,
          network: state.network,
        }),
      }
    )
  )
);

export const selectTotalValue = (state: PortfolioState) =>
  portfolioUtils.calculateTotalUSD(state.assets);

export const selectAssetsByChain = (chainId: number | string) => (state: PortfolioState) =>
  state.assets.filter(a => a.chainId === chainId);

export const selectEvmAssets = (state: PortfolioState) =>
  state.assets.filter(a => a.chainType === 'evm');

export const selectStellarAssets = (state: PortfolioState) =>
  state.assets.filter(a => a.chainType === 'stellar');

export const selectPortfolioAssets = (state: PortfolioState) =>
  state.assets.filter(a => (a.balance || 0) > 0);
