import { Clock, ExternalLink, Loader2, RefreshCw, SearchX } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';

import PageLayout from '../../../components/layout/PageLayout';
import { ROUTES } from '../../../constants/routes';
import {
  CCTP_SUPPORTED_EVM_CHAINS,
  type CctpBridgeTransfer,
  getCctpBridgeTransfer,
} from '../../../service/evmToStellarCctpService';
import AllTransactionsUI from '../../stellar/components/AllTransactionsUI';
import { WalletType } from '../../walletconnect/constants/Wallet';
import { useWalletConnect } from '../../walletconnect/hooks/useWalletConnect';
import { useWalletStore } from '../../walletconnect/store/walletConnectStore';
import {
  CctpTrackingModal,
  CctpTransferDetailsView,
} from '../feature/swap/components/CctpTrackingModal';
import { getCctpStatusMeta } from '../feature/swap/components/cctpStatusMeta';
import { useEvmTransaction } from '../hook/useEvmTransaction';
import {
  type LocalTransactionWithStatus,
  useLocalTransactions,
} from '../hook/useLocalTransactions';
import { type TransactionItem, getEvmTransactionHistory } from '../service/EvmTransactionService';
import { type SwapOrder } from '../service/evmTransactionStatusService';
import {
  findChain,
  getAssetByAddress,
  getChainLogoUrl,
  getChainName,
  getEvmChainsForNetwork,
  getExplorerUrl,
  getGlobalAssetMetadata,
  isStellarChainId,
} from '../utils/Chainregistry';
import { formatBlockNumber } from '../utils/blockNumber';
import { checkTxStatus } from '../utils/checkTxStatus';
import { formatAssetName, formatTxAmount, getDisplayAmountWithSign } from '../utils/formatAmount';
import { rpcManager } from '../utils/rpcProvider';
import TransactionDetailsSheet from './TransactionDetailsSheet';
import TransactionDetailsView from './TransactionDetailsView';

const REFRESH_TTL_MS = 12000;
let globalLastFetchTime = 0;

type ViewType = 'recent' | 'stellar' | number;

const STATUS_STYLES: Record<LocalTransactionWithStatus['status'] | 'expired', string> = {
  pending: 'bg-yellow-500/10 border border-yellow-500/25 text-yellow-400',
  success: 'bg-emerald-500/10 border border-emerald-500/25 text-emerald-400',
  failed: 'bg-rose-500/10 border border-rose-500/25 text-rose-400',
  expired: 'bg-amber-500/10 border border-amber-500/25 text-amber-400',
};

const formatRecentTime = (timestamp: number): string => {
  const timeStr = new Date(timestamp).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${timeStr} (${formatRelativeTime(timestamp)})`;
};

const formatRelativeTime = (timestamp: number): string => {
  const diff = Date.now() - timestamp;
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  return new Date(timestamp).toLocaleDateString();
};

const resolveOrderStatus = (status: string | undefined): 'success' | 'failed' | 'pending' => {
  if (!status) return 'pending';
  const s = status.toLowerCase();
  if (s === 'completed' || s === 'executed' || s === 'success' || s === 'filled') {
    return 'success';
  }
  if (
    s === 'failed' ||
    s === 'cancelled' ||
    s === 'expired' ||
    s === 'invalid' ||
    s === 'refunded' ||
    s === 'exhausted'
  ) {
    return 'failed';
  }
  return 'pending';
};

const isBypassedProvider = (provider: string | undefined | null): boolean => {
  if (!provider) return true;
  const p = provider.toUpperCase();
  return (
    p === 'UNISWAP' ||
    p === 'EVMTX' ||
    p === 'ONEINCH' ||
    p === 'ONEINCH_FUSION' ||
    p === 'ONEINCH_FUSION_PLUS' ||
    p === 'RANGO' ||
    p === 'NEARINTENT' ||
    p === 'STELLAR' ||
    p === 'CCTP'
  );
};

const resolveCctpEvmMeta = (
  bt: CctpBridgeTransfer,
  network: 'mainnet' | 'testnet'
): { chainId: number; symbol: string; name: string; logo: string; explorerUrl: string } => {
  const key = (bt.direction === 'STELLAR_TO_EVM' ? bt.destinationChain : bt.sourceChain) || '';
  const lower = key.toLowerCase();
  const match = CCTP_SUPPORTED_EVM_CHAINS.find(
    c =>
      c.mainnet.sourceChainKey === lower ||
      c.testnet.sourceChainKey === lower ||
      c.id === lower ||
      (bt.sourceChainId &&
        (c.mainnet.chainId === Number(bt.sourceChainId) ||
          c.testnet.chainId === Number(bt.sourceChainId)))
  );
  if (match) {
    return {
      chainId: match[network].chainId,
      symbol: match.symbol,
      name: match[network].displayName || match.name,
      logo: match.logo,
      explorerUrl: match[network].explorerUrl,
    };
  }
  const fallback = CCTP_SUPPORTED_EVM_CHAINS[0];
  return {
    chainId: fallback[network].chainId,
    symbol: fallback.symbol,
    name: key || fallback[network].displayName,
    logo: fallback.logo,
    explorerUrl: fallback[network].explorerUrl,
  };
};

const resolveChainLogoUrl = (cId: string | number): string => {
  if (isStellarChainId(cId)) {
    return 'https://coin-images.coingecko.com/coins/images/100/large/Stellar_symbol_black_RGB.png';
  }
  return getChainLogoUrl(cId) || '';
};

const resolveChainDisplayName = (cId: string | number): string => {
  if (isStellarChainId(cId)) return 'Stellar';
  return getChainName(cId);
};

const resolveChainId = (chainSymbol: string | undefined, network: string): string | number => {
  if (!chainSymbol) return '';
  const found = findChain(chainSymbol, network as any);
  if (found) return found.chainId;
  return chainSymbol;
};

const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  actionButton?: React.ReactNode;
}> = ({ icon, title, description, actionButton }) => (
  <div className="flex flex-col items-center justify-center py-20 text-center">
    <div className="w-16 h-16 bg-tertiary rounded-full flex items-center justify-center mb-4 text-muted">
      {icon}
    </div>
    <h3 className="text-lg font-bold text-primary mb-2">{title}</h3>
    <p className="text-muted text-sm max-w-xs mb-4">{description}</p>
    {actionButton}
  </div>
);

const EvmTransactionHistory: React.FC = () => {
  const { t } = useTranslation('trading');
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const txHashFromUrl = searchParams.get('hash');
  const bridgeIdFromUrl = searchParams.get('bridgeId');

  const { openModal } = useWalletConnect();
  const connectedWallets = useWalletStore(state => state.connectedWallets);
  const currentNetwork = useWalletStore(state => state.network);

  const evmWallet = connectedWallets[WalletType.EVM];
  const stellarWallet = connectedWallets[WalletType.STELLAR];
  const walletAddress = evmWallet?.address;
  const hasEvm = Boolean(walletAddress);
  const hasStellar = Boolean(stellarWallet);
  const availableChains = getEvmChainsForNetwork(currentNetwork);

  const defaultView: ViewType = !hasEvm && hasStellar ? 'stellar' : 'recent';
  const tabParam = searchParams.get('tab');
  const initialView: ViewType =
    tabParam === 'stellar'
      ? 'stellar'
      : tabParam === 'recent'
        ? !hasEvm && hasStellar
          ? 'stellar'
          : 'recent'
        : tabParam && !isNaN(Number(tabParam))
          ? Number(tabParam)
          : defaultView;

  const [selectedView, setSelectedView] = useState<ViewType>(initialView);
  const [historyData, setHistoryData] = useState<TransactionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedTx, setSelectedTx] = useState<TransactionItem | null>(null);
  const [selectedLocalTx, setSelectedLocalTx] = useState<LocalTransactionWithStatus | null>(null);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [sentPageKey, setSentPageKey] = useState<string | null>(null);
  const [receivedPageKey, setReceivedPageKey] = useState<string | null>(null);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [ordersPage, setOrdersPage] = useState(1);
  const [loadingMoreOrders, setLoadingMoreOrders] = useState(false);
  const [liveStatusOverrides, setLiveStatusOverrides] = useState<
    Record<string, 'success' | 'failed'>
  >({});
  const [showPendingOnly, setShowPendingOnly] = useState(false);
  const [isAutoRefreshing, setIsAutoRefreshing] = useState(false);
  const [selectedBridgeTransfer, setSelectedBridgeTransfer] = useState<CctpBridgeTransfer | null>(
    null
  );
  const [isBridgeModalOpen, setIsBridgeModalOpen] = useState(false);
  const [bridgeRefreshing, setBridgeRefreshing] = useState(false);
  const [isDesktopViewport, setIsDesktopViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const dismissedBridgeIdRef = useRef<string | null>(null);
  const handledBridgeUrlIdRef = useRef<string | null>(null);
  const isRefreshingRef = useRef<boolean>(false);

  useEffect(() => {
    const onResize = () => setIsDesktopViewport(window.innerWidth >= 1024);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!hasEvm && hasStellar && selectedView !== 'stellar') {
      setSelectedView('stellar');
    }
  }, [hasEvm, hasStellar, selectedView]);

  const {
    ordersData: backendOrders,
    loading: ordersLoading,
    statusData,
    getTransactionStatus,
    getSwapOrdersByWallet: refreshOrders,
  } = useEvmTransaction();

  const { transactions: localTransactions } = useLocalTransactions();

  const activeAddresses = useMemo(() => {
    return [evmWallet?.address, stellarWallet?.address].filter(Boolean) as string[];
  }, [evmWallet?.address, stellarWallet?.address]);

  const hasPending = useMemo(() => {
    const hasLocalPending = localTransactions?.some(tx => {
      const isStellarTx =
        tx.chainId === 'pubnet' ||
        tx.chainId === 'testnet' ||
        tx.chainId === 'stellar' ||
        (tx.from && tx.from.toUpperCase().startsWith('G') && tx.from.length === 56);
      return !isStellarTx && tx.status === 'pending';
    });

    const hasBackendPending = backendOrders?.data?.some(order => {
      const isLocalCheckable = isBypassedProvider(order.provider);
      const resolvedStatus = isLocalCheckable
        ? liveStatusOverrides[order.txHash.toLowerCase()] || resolveOrderStatus(order.status)
        : resolveOrderStatus(order.status);
      return resolvedStatus === 'pending';
    });

    const hasBridgePending = backendOrders?.bridgeTransfers?.data?.some(
      bt => resolveOrderStatus(bt.status) === 'pending'
    );

    return Boolean(hasLocalPending || hasBackendPending || hasBridgePending);
  }, [
    localTransactions,
    backendOrders?.data,
    backendOrders?.bridgeTransfers?.data,
    liveStatusOverrides,
  ]);

  useEffect(() => {
    if (!hasPending) {
      setShowPendingOnly(false);
    }
  }, [hasPending]);

  const isCheckingOnChain = useRef<boolean>(false);
  const checkingHashes = useRef<Set<string>>(new Set());
  const processedHashRef = useRef<string | null>(null);

  // Memoized recent transactions
  const combinedRecent = useMemo(() => {
    const mergedMap = new Map<
      string,
      LocalTransactionWithStatus & {
        rawStatus?: string;
        provider?: string;
        isBackendOrder?: boolean;
        isBridgeTransfer?: boolean;
        bridgeTransfer?: CctpBridgeTransfer;
        fromChainSymbol?: string;
        toChainSymbol?: string;
        amountIn?: string;
        amountOut?: string;
        fromToken?: string;
        toToken?: string;
      }
    >();

    localTransactions?.forEach(tx => {
      const isStellarNativeTx =
        tx.chainId === 'pubnet' ||
        tx.chainId === 'testnet' ||
        tx.chainId === 'stellar' ||
        (tx.from && tx.from.toUpperCase().startsWith('G') && tx.from.length === 56);

      if (isStellarNativeTx) return;

      const normalized = {
        ...tx,
        isBackendOrder: false,
        provider: tx.provider,
      };
      mergedMap.set(tx.hash.toLowerCase(), normalized);
    });

    backendOrders?.data?.forEach((order: SwapOrder) => {
      const isLocalCheckable = isBypassedProvider(order.provider);
      const resolvedStatus = isLocalCheckable
        ? liveStatusOverrides[order.txHash.toLowerCase()] || resolveOrderStatus(order.status)
        : resolveOrderStatus(order.status);

      const fromChainId = resolveChainId(order.fromChain, currentNetwork);
      const isBridge = order.fromChain !== order.toChain;
      const defaultTxType = isBridge ? 'Bridge' : 'Swap';
      const description = order.txType || defaultTxType;

      const normalized = {
        hash: order.txHash,
        chainId: fromChainId,
        type: (isBridge ? 'bridge' : 'swap') as 'bridge' | 'swap',
        timestamp: new Date(order.createdAt).getTime(),
        description: description,
        status: resolvedStatus,
        rawStatus: order.status,
        from: order.walletAddress,
        network: currentNetwork,
        provider: order.provider,
        isBackendOrder: true,
        fromChainSymbol: order.fromChain,
        toChainSymbol: order.toChain,
        amountIn: order.amountIn,
        amountOut: order.amountOut,
        fromToken: order.fromToken,
        toToken: order.toToken,
      };
      mergedMap.set(order.txHash.toLowerCase(), normalized);
    });

    backendOrders?.bridgeTransfers?.data?.forEach((bt: CctpBridgeTransfer) => {
      if (!bt?.id) return;
      const evmMeta = resolveCctpEvmMeta(bt, currentNetwork);
      const isEvmSource = bt.direction !== 'STELLAR_TO_EVM';
      const fromChainId = isEvmSource ? evmMeta.chainId : 'STR';
      const fromChainSymbol = isEvmSource ? evmMeta.symbol : 'STR';
      const toChainSymbol = isEvmSource ? 'STR' : evmMeta.symbol;
      const displayHash = bt.sourceTxHash || bt.id;
      const key = `cctp:${bt.id}`;

      mergedMap.set(key, {
        hash: displayHash,
        chainId: fromChainId,
        type: 'bridge',
        timestamp: bt.createdAt ? new Date(bt.createdAt).getTime() : Date.now(),
        description: 'Bridge',
        status: resolveOrderStatus(bt.status),
        rawStatus: bt.status,
        from: isEvmSource ? bt.evmAddress || '' : bt.stellarAddress || '',
        network: currentNetwork,
        provider: 'CCTP',
        isBackendOrder: false,
        isBridgeTransfer: true,
        bridgeTransfer: bt,
        fromChainSymbol,
        toChainSymbol,
        amountIn: bt.amount,
        amountOut: bt.minimumReceived || bt.amount,
        fromToken: 'USDC',
        toToken: 'USDC',
      });
    });

    return Array.from(mergedMap.values()).sort((a, b) => {
      const aPending = a.status === 'pending' ? 1 : 0;
      const bPending = b.status === 'pending' ? 1 : 0;
      if (aPending !== bPending) {
        return bPending - aPending;
      }
      return (b.timestamp || 0) - (a.timestamp || 0);
    });
  }, [
    localTransactions,
    backendOrders?.data,
    backendOrders?.bridgeTransfers?.data,
    liveStatusOverrides,
    currentNetwork,
  ]);

  const pendingTransactions = useMemo(
    () => combinedRecent.filter(tx => tx.status === 'pending'),
    [combinedRecent]
  );
  const completedTransactions = useMemo(
    () => combinedRecent.filter(tx => tx.status !== 'pending'),
    [combinedRecent]
  );

  const dateGroups = useMemo(() => {
    const groups: { title: string; transactions: typeof completedTransactions }[] = [];
    const groupMap: { [key: string]: number } = {};

    completedTransactions.forEach(tx => {
      const timestamp = tx.timestamp;
      let dateString = 'Unknown Date';

      if (timestamp) {
        const date = new Date(timestamp);
        const d = date.getDate();
        const m = date.toLocaleString('default', { month: 'short' }).toUpperCase();
        const y = date.getFullYear();
        dateString = `${d} ${m} ${y}`;
      }

      if (groupMap[dateString] === undefined) {
        groupMap[dateString] = groups.length;
        groups.push({ title: dateString, transactions: [] });
      }
      groups[groupMap[dateString]].transactions.push(tx);
    });
    return groups;
  }, [completedTransactions]);

  const historyGroups = useMemo(() => {
    if (!historyData || historyData.length === 0) return [];
    const groups: { title: string; transactions: TransactionItem[] }[] = [];
    const groupMap: { [key: string]: number } = {};

    historyData.forEach(tx => {
      const timestamp = tx.metadata?.blockTimestamp;
      let dateString = 'Unknown Date';

      if (timestamp) {
        const date = new Date(timestamp);
        const today = new Date();
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);

        if (date.toDateString() === today.toDateString()) {
          dateString = 'Today';
        } else if (date.toDateString() === yesterday.toDateString()) {
          dateString = 'Yesterday';
        } else {
          dateString = date.toLocaleDateString(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
          });
        }
      }

      if (groupMap[dateString] === undefined) {
        groupMap[dateString] = groups.length;
        groups.push({ title: dateString, transactions: [] });
      }
      groups[groupMap[dateString]].transactions.push(tx);
    });
    return groups;
  }, [historyData]);

  // Verify pending backend orders on-chain via direct RPC receipt
  const checkPendingOrdersOnChain = useCallback(async () => {
    if (isCheckingOnChain.current) return;
    const pendingOrders = backendOrders?.data?.filter(
      (order: SwapOrder) =>
        (isBypassedProvider(order.provider) || order.txType === 'Token Approval') &&
        order.status === 'pending' &&
        !liveStatusOverrides[order.txHash.toLowerCase()]
    );
    if (!pendingOrders || pendingOrders.length === 0) return;

    isCheckingOnChain.current = true;
    try {
      for (const order of pendingOrders) {
        try {
          let isConfirmed = false;
          let isSuccess = false;

          const chainConfig = findChain(order.fromChain, currentNetwork);
          const chainSymbol = chainConfig?.symbol === 'BNB' ? 'BSC' : chainConfig?.symbol;

          if (chainSymbol) {
            const apiResult = await checkTxStatus(order.txHash, chainSymbol, currentNetwork);
            if (apiResult && apiResult.isConfirmed) {
              isConfirmed = true;
              isSuccess = apiResult.status;
            }
          }

          if (!isConfirmed && chainConfig && chainConfig.rpcUrls?.length) {
            const receipt = await rpcManager.fetchWithFallback(
              chainConfig.chainId,
              chainConfig.rpcUrls,
              async provider => provider.getTransactionReceipt(order.txHash)
            );
            if (receipt) {
              isConfirmed = true;
              isSuccess = receipt.status === 1;
            }
          }

          if (isConfirmed) {
            const newStatus = isSuccess ? 'success' : 'failed';
            setLiveStatusOverrides(prev => ({
              ...prev,
              [order.txHash.toLowerCase()]: newStatus,
            }));
          }
        } catch (err) {
          console.error('Failed to verify pending backend order on-chain:', err);
        }
      }
    } finally {
      isCheckingOnChain.current = false;
    }
  }, [backendOrders?.data, currentNetwork, liveStatusOverrides]);

  // Unified refresh function
  const performRefresh = useCallback(
    async (silent = false) => {
      if (isRefreshingRef.current) return;
      isRefreshingRef.current = true;
      if (silent) setIsAutoRefreshing(true);

      try {
        const promises: Promise<any>[] = [];

        if (activeAddresses.length > 0) {
          promises.push(
            refreshOrders(activeAddresses, 1, 10, false).catch(err =>
              console.error('Failed to refresh orders:', err)
            )
          );
        }

        if (walletAddress && typeof selectedView === 'number') {
          promises.push(
            getEvmTransactionHistory(walletAddress, selectedView, currentNetwork)
              .then(response => {
                setHistoryData(response.data);
                setSentPageKey(response.pagination.nextSentPageKey);
                setReceivedPageKey(response.pagination.nextReceivedPageKey);
                setHasNextPage(response.pagination.hasNextPage);
              })
              .catch(err => {
                console.error('Failed to refresh chain history:', err);
              })
          );
        }

        await Promise.all(promises);
        await checkPendingOrdersOnChain();
        globalLastFetchTime = Date.now();
      } finally {
        isRefreshingRef.current = false;
        setIsAutoRefreshing(false);
      }
    },
    [
      activeAddresses,
      walletAddress,
      selectedView,
      currentNetwork,
      refreshOrders,
      checkPendingOrdersOnChain,
    ]
  );

  // Initial / stale fetch when screen mounts or refresh dependencies change
  useEffect(() => {
    if (document.visibilityState !== 'visible') return;
    const elapsed = Date.now() - globalLastFetchTime;
    if (elapsed >= REFRESH_TTL_MS || globalLastFetchTime === 0) {
      performRefresh(false);
    }
  }, [performRefresh]);

  // Poll with setInterval ONLY while there are pending transactions; stop as soon as all settle
  useEffect(() => {
    if (!hasPending) return;

    let initialTimeout: ReturnType<typeof setTimeout> | null = null;
    let intervalTimer: ReturnType<typeof setInterval> | null = null;

    const clearTimers = () => {
      if (intervalTimer) {
        clearInterval(intervalTimer);
        intervalTimer = null;
      }
      if (initialTimeout) {
        clearTimeout(initialTimeout);
        initialTimeout = null;
      }
    };

    const startPolling = () => {
      if (intervalTimer) clearInterval(intervalTimer);
      intervalTimer = setInterval(() => {
        if (document.visibilityState === 'visible') {
          performRefresh(true);
        }
      }, REFRESH_TTL_MS);
    };

    const schedulePolling = () => {
      if (document.visibilityState !== 'visible') return;
      const elapsed = Date.now() - globalLastFetchTime;
      if (elapsed >= REFRESH_TTL_MS || globalLastFetchTime === 0) {
        performRefresh(true);
        startPolling();
      } else {
        const remaining = REFRESH_TTL_MS - elapsed;
        if (initialTimeout) clearTimeout(initialTimeout);
        initialTimeout = setTimeout(() => {
          if (document.visibilityState === 'visible') {
            performRefresh(true);
            startPolling();
          }
        }, remaining);
      }
    };

    schedulePolling();

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        clearTimers();
      } else if (document.visibilityState === 'visible') {
        schedulePolling();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearTimers();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [hasPending, performRefresh]);

  const clearTxHashFromUrl = () => {
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev);
        next.delete('hash');
        return next;
      },
      { replace: true }
    );
  };

  const handleCloseDetails = () => {
    setIsSheetOpen(false);
    setSelectedTx(null);
    setSelectedLocalTx(null);
    clearTxHashFromUrl();
  };

  useEffect(() => {
    if (!txHashFromUrl) {
      processedHashRef.current = null;
      return;
    }
    if (typeof selectedView === 'number' && historyData && historyData.length > 0) {
      const foundInHistory = historyData.find(
        (tx: TransactionItem) => tx.hash.toLowerCase() === txHashFromUrl.toLowerCase()
      );
      if (foundInHistory) {
        setSelectedTx(foundInHistory);
        setSelectedLocalTx(null);
        processedHashRef.current = txHashFromUrl;
        if (window.innerWidth < 1024) setIsSheetOpen(true);
        return;
      }
    }
    if (backendOrders?.data) {
      const found = backendOrders.data.find(
        (order: SwapOrder) => order.txHash.toLowerCase() === txHashFromUrl.toLowerCase()
      );
      if (found) {
        const chainConfig = findChain(found.fromChain, currentNetwork);
        const isBridge = found.fromChain !== found.toChain;
        const defaultTxType = isBridge ? 'Bridge' : 'Swap';
        const description = found.txType || defaultTxType;

        const normalized: LocalTransactionWithStatus & {
          provider?: string;
          isBackendOrder?: boolean;
          fromChainSymbol?: string;
          toChainSymbol?: string;
          amountIn?: string;
          amountOut?: string;
          fromToken?: string;
          toToken?: string;
        } = {
          hash: found.txHash,
          chainId: chainConfig?.chainId || found.fromChain,
          type: isBridge ? 'bridge' : 'swap',
          timestamp: new Date(found.createdAt).getTime(),
          description: description,
          status: resolveOrderStatus(found.status),
          from: found.walletAddress,
          network: currentNetwork,
          provider: found.provider,
          isBackendOrder: true,
          fromChainSymbol: found.fromChain,
          toChainSymbol: found.toChain,
          amountIn: found.amountIn,
          amountOut: found.amountOut,
          fromToken: found.fromToken,
          toToken: found.toToken,
        };

        const targetView = searchParams.get('tab') === 'stellar' ? 'stellar' : 'recent';
        if (selectedView !== targetView) {
          if (processedHashRef.current !== txHashFromUrl) {
            setSelectedView(targetView);
          } else {
            return;
          }
        }
        setSelectedLocalTx(normalized);
        setSelectedTx(null);
        processedHashRef.current = txHashFromUrl;
        if (window.innerWidth < 1024) setIsSheetOpen(true);
        return;
      }
    }

    if (historyData && historyData.length > 0) {
      const foundInHistory = historyData.find(
        (tx: TransactionItem) => tx.hash.toLowerCase() === txHashFromUrl.toLowerCase()
      );
      if (foundInHistory) {
        if (processedHashRef.current === txHashFromUrl && selectedView !== foundInHistory.chainId) {
          return;
        }
        setSelectedTx(foundInHistory);
        setSelectedLocalTx(null);
        processedHashRef.current = txHashFromUrl;
        if (window.innerWidth < 1024) setIsSheetOpen(true);
      }
    }
  }, [txHashFromUrl, backendOrders?.data, historyData, searchParams, currentNetwork, selectedView]);

  useEffect(() => {
    const currentTab = searchParams.get('tab');
    const newTabStr = String(selectedView);
    if (currentTab !== newTabStr) {
      setSearchParams(
        prev => {
          const next = new URLSearchParams(prev);
          next.set('tab', newTabStr);
          return next;
        },
        { replace: true }
      );
    }
  }, [selectedView, setSearchParams, searchParams]);

  const fetchHistory = useCallback(async () => {
    if (!walletAddress || typeof selectedView !== 'number') return;
    setLoading(true);
    setError(null);
    setSelectedTx(null);
    setSentPageKey(null);
    setReceivedPageKey(null);
    setHasNextPage(false);
    try {
      const response = await getEvmTransactionHistory(walletAddress, selectedView, currentNetwork);
      setHistoryData(response.data);
      setSentPageKey(response.pagination.nextSentPageKey);
      setReceivedPageKey(response.pagination.nextReceivedPageKey);
      setHasNextPage(response.pagination.hasNextPage);
    } catch (err: any) {
      setError(err.message || 'Failed to fetch transaction history');
    } finally {
      setLoading(false);
    }
  }, [walletAddress, selectedView, currentNetwork]);

  useEffect(() => {
    if (walletAddress && typeof selectedView === 'number') {
      void fetchHistory();
    }
  }, [walletAddress, selectedView, fetchHistory]);

  const loadMoreHistory = async () => {
    if (!walletAddress || typeof selectedView !== 'number' || !hasNextPage || loadingMore) return;
    setLoadingMore(true);
    try {
      const response = await getEvmTransactionHistory(
        walletAddress,
        selectedView,
        currentNetwork,
        sentPageKey ?? undefined,
        receivedPageKey ?? undefined
      );
      setHistoryData(prev => [...prev, ...response.data]);
      setSentPageKey(response.pagination.nextSentPageKey);
      setReceivedPageKey(response.pagination.nextReceivedPageKey);
      setHasNextPage(response.pagination.hasNextPage);
    } catch (err: any) {
      console.error('Failed to load more:', err);
    } finally {
      setLoadingMore(false);
    }
  };

  const loadMoreOrders = async () => {
    if (activeAddresses.length === 0 || !backendOrders?.hasNext || loadingMoreOrders) return;
    setLoadingMoreOrders(true);
    const nextPage = ordersPage + 1;
    try {
      await refreshOrders(activeAddresses, nextPage, 10, true);
      setOrdersPage(nextPage);
    } catch (err) {
      console.error('Failed to load more backend orders:', err);
    } finally {
      setLoadingMoreOrders(false);
    }
  };

  const handleTxClick = (tx: TransactionItem) => {
    setSelectedTx(tx);
    setSelectedLocalTx(null);
    setSelectedBridgeTransfer(null);
    setIsBridgeModalOpen(false);
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev);
        next.delete('bridgeId');
        next.set('hash', tx.hash);
        return next;
      },
      { replace: true }
    );
    if (window.innerWidth < 1024) setIsSheetOpen(true);
  };

  const handleCloseBridgeModal = useCallback(() => {
    if (selectedBridgeTransfer?.id) {
      dismissedBridgeIdRef.current = selectedBridgeTransfer.id;
    } else if (bridgeIdFromUrl) {
      dismissedBridgeIdRef.current = bridgeIdFromUrl;
    }
    setIsBridgeModalOpen(false);
    setSelectedBridgeTransfer(null);
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev);
        next.delete('bridgeId');
        return next;
      },
      { replace: true }
    );
  }, [selectedBridgeTransfer?.id, bridgeIdFromUrl, setSearchParams]);

  const refreshSelectedBridgeTransfer = useCallback(async (id: string) => {
    if (!id) return;
    setBridgeRefreshing(true);
    try {
      const fresh = await getCctpBridgeTransfer(id);
      if (fresh?.id && dismissedBridgeIdRef.current !== fresh.id) {
        setSelectedBridgeTransfer(fresh);
      }
    } catch (err) {
      console.error('Failed to refresh CCTP bridge transfer:', err);
    } finally {
      setBridgeRefreshing(false);
    }
  }, []);

  // Open CCTP transfer from ?bridgeId=... URL query once (never re-open right after closing!)
  useEffect(() => {
    if (!bridgeIdFromUrl) {
      handledBridgeUrlIdRef.current = null;
      dismissedBridgeIdRef.current = null;
      return;
    }
    if (dismissedBridgeIdRef.current === bridgeIdFromUrl) return;
    if (handledBridgeUrlIdRef.current === bridgeIdFromUrl) return;

    const found = backendOrders?.bridgeTransfers?.data?.find(bt => bt.id === bridgeIdFromUrl);
    if (found) {
      handledBridgeUrlIdRef.current = found.id;
      const meta = getCctpStatusMeta(found.status, Boolean(found.sourceTxHash));
      setSelectedTx(null);
      setSelectedLocalTx(null);
      setSelectedBridgeTransfer(found);
      setIsBridgeModalOpen(!meta.isTerminal || window.innerWidth < 1024);
      if (!meta.isTerminal) {
        void refreshSelectedBridgeTransfer(found.id);
      }
    } else if (walletAddress && !ordersLoading) {
      handledBridgeUrlIdRef.current = bridgeIdFromUrl;
      void (async () => {
        try {
          const fresh = await getCctpBridgeTransfer(bridgeIdFromUrl);
          if (fresh?.id && dismissedBridgeIdRef.current !== fresh.id) {
            const meta = getCctpStatusMeta(fresh.status, Boolean(fresh.sourceTxHash));
            setSelectedTx(null);
            setSelectedLocalTx(null);
            setSelectedBridgeTransfer(fresh);
            setIsBridgeModalOpen(!meta.isTerminal || window.innerWidth < 1024);
          }
        } catch (err) {
          console.error('Failed to load CCTP bridge transfer from URL:', err);
        }
      })();
    }
  }, [
    bridgeIdFromUrl,
    backendOrders?.bridgeTransfers?.data,
    ordersLoading,
    walletAddress,
    refreshSelectedBridgeTransfer,
  ]);

  // Poll live bridge transfer while selected & non-terminal
  useEffect(() => {
    if (!selectedBridgeTransfer?.id) return;
    const meta = getCctpStatusMeta(
      selectedBridgeTransfer.status,
      Boolean(selectedBridgeTransfer.sourceTxHash)
    );
    if (meta.isTerminal) return;

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshSelectedBridgeTransfer(selectedBridgeTransfer.id);
      }
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [
    selectedBridgeTransfer?.id,
    selectedBridgeTransfer?.status,
    selectedBridgeTransfer?.sourceTxHash,
    refreshSelectedBridgeTransfer,
  ]);

  const handleLocalTxClick = (
    tx: LocalTransactionWithStatus & {
      provider?: string;
      isBackendOrder?: boolean;
      isBridgeTransfer?: boolean;
      bridgeTransfer?: CctpBridgeTransfer;
      fromChainSymbol?: string;
    }
  ) => {
    if (tx.isBridgeTransfer && tx.bridgeTransfer) {
      const bt = tx.bridgeTransfer;
      const meta = getCctpStatusMeta(bt.status, Boolean(bt.sourceTxHash));
      dismissedBridgeIdRef.current = null;
      handledBridgeUrlIdRef.current = bt.id;
      setSelectedTx(null);
      setSelectedLocalTx(null);
      setSelectedBridgeTransfer(bt);
      // Terminal (completed/failed/cancelled) displays in sidebar on desktop, sheet on mobile.
      // Only active/in-progress approval tracking opens the modal on desktop.
      setIsBridgeModalOpen(!meta.isTerminal || window.innerWidth < 1024);
      setSearchParams(
        prev => {
          const next = new URLSearchParams(prev);
          next.delete('hash');
          next.set('bridgeId', bt.id);
          return next;
        },
        { replace: true }
      );
      if (!meta.isTerminal) {
        void refreshSelectedBridgeTransfer(bt.id);
      }
      return;
    }

    setSelectedBridgeTransfer(null);
    setIsBridgeModalOpen(false);
    setSelectedLocalTx(tx);
    setSelectedTx(null);
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev);
        next.delete('bridgeId');
        next.set('hash', tx.hash);
        return next;
      },
      { replace: true }
    );
    if (window.innerWidth < 1024) setIsSheetOpen(true);

    if (tx.isBackendOrder && tx.provider) {
      const isBypassed = isBypassedProvider(tx.provider);
      const pollOnChain = false;

      if (isBypassed && pollOnChain) {
        const hashLower = tx.hash.toLowerCase();

        if (
          checkingHashes.current.has(hashLower) ||
          liveStatusOverrides[hashLower] ||
          tx.status !== 'pending'
        ) {
          return;
        }

        checkingHashes.current.add(hashLower);

        const checkLocalStatus = async () => {
          try {
            let isConfirmed = false;
            let isSuccess = false;

            const chainConfig = findChain(tx.fromChainSymbol || String(tx.chainId), currentNetwork);
            const chainSymbol = chainConfig?.symbol === 'BNB' ? 'BSC' : chainConfig?.symbol;

            if (chainSymbol) {
              const apiResult = await checkTxStatus(tx.hash, chainSymbol, currentNetwork);
              if (apiResult && apiResult.isConfirmed) {
                isConfirmed = true;
                isSuccess = apiResult.status;
              }
            }

            if (!isConfirmed) {
              if (chainConfig && chainConfig.rpcUrls?.length) {
                const receipt = await rpcManager.fetchWithFallback(
                  chainConfig.chainId,
                  chainConfig.rpcUrls,
                  async provider => provider.getTransactionReceipt(tx.hash)
                );
                if (receipt) {
                  isConfirmed = true;
                  isSuccess = receipt.status === 1;
                }
              }
            }

            if (isConfirmed) {
              const newStatus = isSuccess ? 'success' : 'failed';
              setLiveStatusOverrides(prev => ({
                ...prev,
                [tx.hash.toLowerCase()]: newStatus,
              }));
            }
          } catch (err) {
            console.error('Failed to verify order on-chain:', err);
          } finally {
            checkingHashes.current.delete(hashLower);
          }
        };
        checkLocalStatus();
      } else if (!isBypassed && tx.status === 'pending') {
        getTransactionStatus({
          walletType: tx.fromChainSymbol || 'ETH',
          txHash: tx.hash,
          provider: tx.provider,
        }).catch((err: any) => console.error('Failed to refresh backend order status:', err));
      }
    }
  };

  const switchView = (view: ViewType) => {
    setSelectedView(view);
    setSelectedTx(null);
    setSelectedLocalTx(null);
    setSelectedBridgeTransfer(null);
    setIsBridgeModalOpen(false);
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev);
        next.delete('hash');
        next.delete('bridgeId');
        next.set('tab', String(view));
        return next;
      },
      { replace: true }
    );
  };

  if (!hasEvm && !hasStellar) {
    return (
      <PageLayout title={t('transactions.title')} maxWidth="7xl">
        <EmptyState
          icon={<Clock size={32} />}
          title={t('transactions.noWalletTitle')}
          description={t('transactions.noWalletDesc')}
        />
      </PageLayout>
    );
  }

  const HeaderActions = (
    <div className="flex w-full md:w-auto max-w-full bg-[var(--color-bg-tertiary)] border border-[var(--color-border)]/60 rounded-xl p-1 gap-1 overflow-x-auto hide-scrollbar">
      {hasEvm && (
        <>
          <button
            type="button"
            onClick={() => switchView('recent')}
            className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
              selectedView === 'recent'
                ? 'bg-[var(--color-brand-primary)] text-white shadow-xs'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            {t('transactions.recent')}
            {hasPending && <span className="w-2 h-2 bg-yellow-400 rounded-full animate-pulse" />}
          </button>
          {availableChains.map(chain => (
            <button
              key={chain.chainId}
              type="button"
              onClick={() => switchView(chain.chainId as ViewType)}
              className={`shrink-0 whitespace-nowrap px-2.5 py-1.5 flex items-center gap-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                selectedView === chain.chainId
                  ? 'bg-[var(--color-brand-primary)] text-white shadow-xs'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              <img
                src={chain.imageUrl}
                alt={chain.name}
                className="w-4 h-4 rounded-full bg-secondary shrink-0"
              />
              <span>{chain.name.replace(/\s+One$/i, '')}</span>
            </button>
          ))}
        </>
      )}
      {hasStellar && (
        <button
          type="button"
          onClick={() => switchView('stellar')}
          className={`shrink-0 whitespace-nowrap px-2.5 py-1.5 flex items-center gap-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
            selectedView === 'stellar'
              ? 'bg-[var(--color-brand-primary)] text-white shadow-xs'
              : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
          }`}
        >
          <img
            src="https://coin-images.coingecko.com/coins/images/100/large/Stellar_symbol_black_RGB.png"
            className="w-4 h-4 rounded-full bg-secondary shrink-0"
            alt="Stellar"
          />
          <span>Stellar</span>
        </button>
      )}
    </div>
  );

  const renderRecentTransactions = () => {
    const showFullLoader = ordersLoading && !backendOrders?.data;

    if (showFullLoader) {
      return (
        <div className="flex flex-col items-center justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-brand-primary mb-4" />
          <p className="text-sm text-muted animate-pulse">{t('transactions.loadingRecent')}</p>
        </div>
      );
    }

    if (combinedRecent.length === 0) {
      return (
        <EmptyState
          icon={<Clock size={32} />}
          title={
            !hasEvm && !hasStellar
              ? t('transactions.connectHistoryTitle')
              : t('transactions.noRecentTitle')
          }
          description={
            !hasEvm && !hasStellar
              ? t('transactions.connectHistoryDesc')
              : t('transactions.noRecentDesc')
          }
          actionButton={
            !hasEvm && !hasStellar ? (
              <button
                onClick={openModal}
                className="btn btn-primary px-5 py-2.5 rounded-xl font-semibold text-sm shadow-md"
              >
                {t('wallet.connectWallet')}
              </button>
            ) : null
          }
        />
      );
    }

    const groups = dateGroups;

    const renderTransactionRow = (tx: (typeof combinedRecent)[0]) => {
      const isSelected = selectedLocalTx?.hash === tx.hash;
      const isPending = tx.status === 'pending';
      const isFailed = tx.status === 'failed';
      const rawStatusLower = ((tx as any).rawStatus || '').toLowerCase();
      const statusStyleKey: LocalTransactionWithStatus['status'] | 'expired' =
        rawStatusLower === 'expired' || rawStatusLower === 'refunded' ? 'expired' : tx.status;
      const isExpiredCard = statusStyleKey === 'expired';
      const isTrueFailed = isFailed && !isExpiredCard;
      const statusStyle = STATUS_STYLES[statusStyleKey];

      const statusLabelMap: Record<string, string> = {
        pending: t('transactions.statusPending'),
        success: t('transactions.statusSuccess'),
        failed: t('transactions.statusFailed'),
        expired: t('transactions.statusExpired'),
        executed: t('transactions.statusExecuted'),
        completed: t('transactions.statusCompleted'),
        cancelled: t('transactions.statusCancelled'),
        refunded: t('transactions.statusRefunded'),
      };
      const isBridgeTransferRow = Boolean(
        (tx as any).isBridgeTransfer && (tx as any).bridgeTransfer
      );
      const bridgeRowMeta = isBridgeTransferRow
        ? getCctpStatusMeta(
            (tx as any).bridgeTransfer.status,
            Boolean((tx as any).bridgeTransfer.sourceTxHash)
          )
        : null;
      const statusLabel = bridgeRowMeta
        ? bridgeRowMeta.label
        : statusLabelMap[rawStatusLower] || statusLabelMap[tx.status] || tx.status;

      const txProvider = ((tx as any).provider || '').toUpperCase();
      const isFusion = txProvider === 'ONEINCH_FUSION' || txProvider === 'ONEINCH_FUSION_PLUS';
      const isNearIntent = txProvider === 'NEARINTENT';

      const rawLabel =
        tx.description || `${tx.type.charAt(0).toUpperCase() + tx.type.slice(1)} Transaction`;

      const cleanLabel = rawLabel.replace(/\s*\(Step \d+\/\d+\)/i, '').replace(/\s*for Swap/i, '');

      let topAmount = '';
      let bottomToken = '';
      if ((tx as any).isBackendOrder || isBridgeTransferRow) {
        const num = Number((tx as any).amountIn);
        topAmount = isNaN(num)
          ? (tx as any).amountIn || ''
          : num < 0.000001
            ? '< 0.000001'
            : num.toFixed(4).replace(/\.?0+$/, '');
        bottomToken = (tx as any).fromToken || '';
      } else {
        const match = tx.description?.match(/Swap\s+([\d.]+)\s+([A-Za-z0-9]+)/i);
        if (match) {
          const num = Number(match[1]);
          topAmount = isNaN(num) ? match[1] : num.toFixed(4).replace(/\.?0+$/, '');
          bottomToken = match[2];
        }
      }

      const getTransactionAssetSymbol = (t: (typeof combinedRecent)[0]): string => {
        if ((t as any).isBackendOrder) {
          return (t as any).fromToken || '';
        }
        const desc = t.description || '';
        const swapMatch = desc.match(/Swap\s+(?:[\d.]+\s+)?([A-Za-z0-9]+)/i);
        if (swapMatch) return swapMatch[1];
        const approveMatch = desc.match(/Approve\s+([A-Za-z0-9]+)/i);
        if (approveMatch) return approveMatch[1];
        const sendMatch = desc.match(/(?:Send|Transfer|Bridge)\s+(?:[\d.]+\s+)?([A-Za-z0-9]+)/i);
        if (sendMatch) return sendMatch[1];
        return '';
      };

      let fromAssetSymbol = '';
      let toAssetSymbol = '';
      let fromChainId: string | number = tx.chainId;
      let toChainId: string | number | undefined = undefined;

      if ((tx as any).isBackendOrder || isBridgeTransferRow) {
        fromAssetSymbol = (tx as any).fromToken || '';
        toAssetSymbol = (tx as any).toToken || '';
        fromChainId = resolveChainId((tx as any).fromChainSymbol, currentNetwork);
        toChainId = resolveChainId((tx as any).toChainSymbol, currentNetwork) || undefined;
      } else {
        const desc = tx.description || '';
        const swapMatch = desc.match(/Swap\s+(?:[\d.]+\s+)?([A-Za-z0-9]+)\s+to\s+([A-Za-z0-9]+)/i);
        if (swapMatch) {
          fromAssetSymbol = swapMatch[1];
          toAssetSymbol = swapMatch[2];
          fromChainId = tx.chainId;
          toChainId = tx.chainId;
        } else {
          const bridgeMatch = desc.match(
            /Bridge\s+(?:[\d.]+\s+)?([A-Za-z0-9]+)\s+to\s+([A-Za-z0-9\s]+)/i
          );
          if (bridgeMatch) {
            fromAssetSymbol = bridgeMatch[1];
            toAssetSymbol = bridgeMatch[1];
            fromChainId = tx.chainId;
            const dstChainName = bridgeMatch[2].trim();
            const dstChain = getEvmChainsForNetwork(currentNetwork).find(
              c =>
                c.name.toLowerCase() === dstChainName.toLowerCase() ||
                c.symbol?.toLowerCase() === dstChainName.toLowerCase()
            );
            if (dstChain) {
              toChainId = dstChain.chainId;
            }
          } else {
            // Fallback to simple symbol extraction
            fromAssetSymbol = getTransactionAssetSymbol(tx);
            toAssetSymbol = fromAssetSymbol;
            fromChainId = tx.chainId;
          }
        }
      }

      const fromChainLogo = resolveChainLogoUrl(fromChainId);
      const toChainLogo = toChainId !== undefined ? resolveChainLogoUrl(toChainId) : undefined;
      const fromChainName = resolveChainDisplayName(fromChainId);
      const toChainName = toChainId !== undefined ? resolveChainDisplayName(toChainId) : undefined;

      const fromAssetLogo = fromAssetSymbol
        ? getGlobalAssetMetadata(fromAssetSymbol)?.logoURI
        : undefined;
      const toAssetLogo = toAssetSymbol
        ? getGlobalAssetMetadata(toAssetSymbol)?.logoURI
        : undefined;

      const fromFallbackLetter = fromAssetSymbol ? fromAssetSymbol.slice(0, 2).toUpperCase() : 'TX';
      const toFallbackLetter = toAssetSymbol ? toAssetSymbol.slice(0, 2).toUpperCase() : 'TX';

      const showDualIcon = Boolean(
        toAssetSymbol &&
        (fromAssetSymbol.toUpperCase() !== toAssetSymbol.toUpperCase() ||
          (toChainId !== undefined && String(fromChainId) !== String(toChainId)))
      );

      return (
        <React.Fragment
          key={isBridgeTransferRow ? `cctp:${(tx as any).bridgeTransfer.id}` : tx.hash}
        >
          <div
            onClick={() => handleLocalTxClick(tx)}
            className={`w-full px-3 py-2.5 rounded-xl cursor-pointer transition-all select-none ${
              isSelected ||
              (isBridgeTransferRow && selectedBridgeTransfer?.id === (tx as any).bridgeTransfer.id)
                ? 'bg-secondary border border-color shadow-sm'
                : isPending
                  ? 'bg-primary border border-yellow-500/20 hover:border-yellow-500/40 shadow-sm shadow-yellow-500/5'
                  : isExpiredCard
                    ? 'bg-primary border border-amber-500/20 hover:border-amber-500/40'
                    : isTrueFailed
                      ? 'bg-primary border border-rose-500/25 hover:border-rose-500/45 shadow-sm shadow-rose-500/5 bg-rose-500/[0.01]'
                      : 'bg-primary border border-transparent hover:border-color'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <div
                className="relative shrink-0"
                style={{ width: showDualIcon ? 52 : 32, height: 32 }}
              >
                <div className="absolute left-0 top-0 w-8 h-8">
                  <div
                    className={`w-full h-full rounded-full flex items-center justify-center border-2 overflow-hidden bg-primary ${tx.status === 'pending' ? 'border-yellow-500/50' : tx.status === 'success' ? 'border-green-500/30' : 'border-red-500/30'}`}
                  >
                    {fromAssetLogo ? (
                      <img
                        src={fromAssetLogo}
                        alt={fromAssetSymbol}
                        className="w-full h-full object-cover rounded-full"
                      />
                    ) : (
                      <span className="text-[9px] font-bold text-primary">
                        {fromFallbackLetter}
                      </span>
                    )}
                  </div>
                  {fromChainLogo && (
                    <img
                      src={fromChainLogo}
                      alt=""
                      className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border border-secondary object-cover bg-secondary"
                    />
                  )}
                </div>

                {showDualIcon && (
                  <div className="absolute right-0 top-0 w-8 h-8">
                    <div
                      className={`w-full h-full rounded-full flex items-center justify-center border-2 overflow-hidden bg-secondary ${tx.status === 'pending' ? 'border-yellow-500/50' : tx.status === 'success' ? 'border-green-500/30' : 'border-red-500/30'}`}
                    >
                      {toAssetLogo ? (
                        <img
                          src={toAssetLogo}
                          alt={toAssetSymbol}
                          className="w-full h-full object-cover rounded-full"
                        />
                      ) : (
                        <span className="text-[9px] font-bold text-primary">
                          {toFallbackLetter}
                        </span>
                      )}
                    </div>
                    {toChainLogo && (
                      <img
                        src={toChainLogo}
                        alt=""
                        className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border border-secondary object-cover bg-secondary"
                      />
                    )}
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[13px] font-semibold text-[var(--color-text-primary)] truncate leading-tight">
                    {showDualIcon
                      ? fromAssetSymbol &&
                        toAssetSymbol &&
                        fromAssetSymbol.toUpperCase() !== toAssetSymbol.toUpperCase()
                        ? `${fromAssetSymbol} → ${toAssetSymbol}`
                        : `${cleanLabel} ${fromAssetSymbol || ''}`.trim()
                      : `${cleanLabel}${fromAssetSymbol ? ` ${fromAssetSymbol}` : ''}`}
                  </span>
                  {isPending && (
                    <Loader2 size={11} className="animate-spin text-yellow-400 shrink-0" />
                  )}
                </div>

                <div className="flex items-center gap-1.5 text-[11px] text-[var(--color-text-muted)] mt-0.5 truncate">
                  <span className="truncate">
                    {showDualIcon && toChainName && toChainName !== fromChainName
                      ? `${fromChainName} → ${toChainName}`
                      : fromChainName}
                  </span>
                  <span className="opacity-50 shrink-0">·</span>
                  <span className="shrink-0">{formatRecentTime(tx.timestamp)}</span>
                </div>
              </div>

              {/* Right: amount + status pill + explorer */}
              <div className="flex flex-col items-end justify-center gap-1 shrink-0 ml-1 tabular-nums">
                {topAmount && bottomToken ? (
                  <div className="text-[13px] font-semibold text-[var(--color-text-primary)] leading-tight whitespace-nowrap">
                    {topAmount}{' '}
                    <span className="text-[11.5px] font-medium text-[var(--color-text-muted)]">
                      {bottomToken}
                    </span>
                  </div>
                ) : null}
                <div className="flex items-center gap-1.5">
                  <span
                    className={`inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded-full leading-none shrink-0 ${statusStyle}`}
                  >
                    {statusLabel}
                  </span>
                  {tx.status === 'pending' && (
                    <button
                      onClick={async e => {
                        e.stopPropagation();
                        if (isBridgeTransferRow) {
                          void refreshSelectedBridgeTransfer((tx as any).bridgeTransfer.id);
                        } else if ((tx as any).isBackendOrder && !isBypassedProvider(txProvider)) {
                          try {
                            await getTransactionStatus({
                              walletType: (tx as any).fromChainSymbol || 'ETH',
                              txHash: tx.hash,
                              provider: txProvider || 'UNKNOWN',
                            });
                          } catch (err) {
                            console.error('Failed to manually refresh backend status:', err);
                          }
                        }
                        refreshOrders(activeAddresses, 1, 10, false);
                      }}
                      className="p-0.5 rounded bg-tertiary hover:bg-tertiary/80 text-muted hover:text-primary transition-colors flex items-center justify-center"
                      title="Refresh Status"
                    >
                      <RefreshCw size={11} className={ordersLoading ? 'animate-spin' : ''} />
                    </button>
                  )}
                  {!isFusion &&
                    (!isBridgeTransferRow || Boolean((tx as any).bridgeTransfer.sourceTxHash)) && (
                      <a
                        href={
                          isNearIntent
                            ? `https://explorer.near-intents.org/transactions/${tx.hash}`
                            : getExplorerUrl(
                                isStellarChainId(tx.chainId) && tx.network === 'testnet'
                                  ? 'TESTNET'
                                  : tx.chainId,
                                'tx',
                                tx.hash
                              )
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={e => e.stopPropagation()}
                        className="p-0.5 rounded text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] transition-colors flex items-center justify-center"
                        title={isNearIntent ? 'View on NEAR Intents Explorer' : 'View on Explorer'}
                      >
                        <ExternalLink size={11} />
                      </a>
                    )}
                </div>
                <span className="text-sm text-muted/50 font-mono">
                  {tx.hash.slice(0, 5)}…{tx.hash.slice(-3)}
                </span>
              </div>
            </div>
          </div>
        </React.Fragment>
      );
    };

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <p className="text-xs text-muted">
              {isAutoRefreshing
                ? t('transactions.refreshing')
                : hasPending
                  ? t('transactions.autoRefreshing')
                  : t('transactions.count', {
                      count: showPendingOnly ? pendingTransactions.length : combinedRecent.length,
                    })}
            </p>
            {hasPending && (
              <div className="flex bg-tertiary rounded-lg p-0.5 gap-0.5 border border-color">
                <button
                  onClick={() => setShowPendingOnly(false)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-all ${
                    !showPendingOnly
                      ? 'bg-primary text-secondary shadow-sm'
                      : 'text-muted hover:text-primary'
                  }`}
                >
                  {t('transactions.all')}
                </button>
                <button
                  onClick={() => setShowPendingOnly(true)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-all flex items-center gap-1 ${
                    showPendingOnly
                      ? 'bg-primary text-yellow-500 shadow-sm border border-yellow-500/10'
                      : 'text-muted hover:text-primary'
                  }`}
                >
                  Pending
                  <span className="w-1.5 h-1.5 bg-yellow-500 rounded-full animate-pulse" />
                </button>
              </div>
            )}
          </div>
          <button
            onClick={() => {
              setOrdersPage(1);
              performRefresh(false);
            }}
            className="p-2 rounded-lg bg-tertiary hover:bg-tertiary/80 text-muted hover:text-primary transition-colors"
            title="Refresh All"
          >
            <RefreshCw
              size={14}
              className={ordersLoading || isAutoRefreshing ? 'animate-spin' : ''}
            />
          </button>
        </div>

        {pendingTransactions.length > 0 && (
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-yellow-500 uppercase tracking-wider pl-1 sticky top-0 bg-secondary/90 backdrop-blur z-10 py-1 flex items-center gap-1.5">
              Pending
              <span className="flex h-2 w-2 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-yellow-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-yellow-500"></span>
              </span>
            </h4>
            {pendingTransactions.map(tx => renderTransactionRow(tx))}
          </div>
        )}

        {!showPendingOnly &&
          groups.map((group, index) => (
            <div key={index} className="space-y-3">
              <h4 className="text-xs font-bold text-muted uppercase tracking-wider pl-1 sticky top-0 bg-secondary/90 backdrop-blur z-10 py-1">
                {group.title}
              </h4>
              {group.transactions.map(tx => renderTransactionRow(tx))}
            </div>
          ))}

        {backendOrders?.hasNext && (
          <button
            onClick={loadMoreOrders}
            disabled={loadingMoreOrders}
            className="w-full py-3 mt-4 rounded-xl border border-color bg-tertiary hover:bg-tertiary/80 text-primary font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loadingMoreOrders ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Loading...
              </>
            ) : (
              'Load More'
            )}
          </button>
        )}
      </div>
    );
  };

  const renderHistoryTransactions = () => {
    if (loading) {
      return (
        <div className="flex flex-col items-center justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-brand-primary mb-4" />
          <p className="text-sm text-muted animate-pulse">Loading history...</p>
        </div>
      );
    }

    if (error) {
      return (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 flex flex-col items-center text-center">
          <p className="text-red-500 font-medium mb-1">Unable to load transactions</p>
          <p className="text-xs text-red-500/80 mb-3">{error}</p>
          <button
            onClick={fetchHistory}
            className="px-4 py-2 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-lg text-xs font-bold transition-colors"
          >
            Try Again
          </button>
        </div>
      );
    }

    if (!walletAddress) {
      return (
        <EmptyState
          icon={<SearchX size={32} />}
          title="Wallet Not Connected"
          description={`Connect your EVM wallet to view transaction history on ${
            typeof selectedView === 'number' ? getChainName(selectedView) : selectedView
          }.`}
          actionButton={
            <button
              onClick={openModal}
              className="btn btn-primary px-5 py-2.5 rounded-xl font-semibold text-sm shadow-md"
            >
              Connect Wallet
            </button>
          }
        />
      );
    }

    if (historyData.length === 0) {
      return (
        <EmptyState
          icon={<SearchX size={32} />}
          title="No Transactions Found"
          description={`No transactions found for ${
            typeof selectedView === 'number' ? getChainName(selectedView) : selectedView
          }.`}
        />
      );
    }

    const groupedTransactions = historyGroups;

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted">
            {isAutoRefreshing
              ? t('transactions.refreshing')
              : t('transactions.count', { count: historyData.length })}
          </p>
          <button
            onClick={() => performRefresh(false)}
            className="p-2 rounded-lg bg-tertiary hover:bg-tertiary/80 text-muted hover:text-primary transition-colors"
            title="Refresh All"
          >
            <RefreshCw size={14} className={loading || isAutoRefreshing ? 'animate-spin' : ''} />
          </button>
        </div>
        {groupedTransactions.map((group, index) => (
          <div key={index} className="space-y-3">
            <h4 className="text-xs font-bold text-muted uppercase tracking-wider pl-1 sticky top-0 bg-secondary/90 backdrop-blur z-10 py-1">
              {group.title}
            </h4>
            {group.transactions.map(tx => {
              const isSelf = Boolean(tx.from.toLowerCase() === tx.to.toLowerCase());
              const incoming =
                !isSelf &&
                Boolean(walletAddress && tx.to.toLowerCase() === walletAddress.toLowerCase());

              let actionLabel = 'Sent';
              if (isSelf) {
                actionLabel = 'Self Transfer';
              } else if (incoming) {
                actionLabel = 'Received';
              }

              const isSelected = selectedTx?.uniqueId === tx.uniqueId;

              const assetSymbol = formatAssetName(tx);
              let assetLogo = assetSymbol
                ? getGlobalAssetMetadata(assetSymbol)?.logoURI
                : undefined;
              if (!assetLogo && tx.rawContract?.address) {
                assetLogo = getAssetByAddress(selectedView, tx.rawContract.address)?.logoURI;
              }
              const chainLogo = getChainLogoUrl(selectedView);
              const fallbackLetter = assetSymbol ? assetSymbol.slice(0, 2).toUpperCase() : 'TX';

              return (
                <div key={tx.uniqueId} className="flex flex-col">
                  <button
                    onClick={() => handleTxClick(tx)}
                    className={`w-full rounded-lg bg-primary p-3 flex items-center justify-between transition-all group text-left ${
                      isSelected ? 'border' : 'hover:bg-tertiary/50'
                    }`}
                  >
                    <div className="flex items-center gap-4">
                      <div className="relative w-9 h-9 lg:w-10 lg:h-10 shrink-0">
                        <div className="w-full h-full rounded-full flex items-center justify-center border border-color overflow-hidden bg-primary">
                          {assetLogo ? (
                            <img
                              src={assetLogo}
                              alt={assetSymbol}
                              className="w-full h-full object-cover rounded-full"
                            />
                          ) : (
                            <div className="w-full h-full bg-tertiary flex items-center justify-center text-[10px] lg:text-xs font-bold text-primary rounded-full">
                              {fallbackLetter}
                            </div>
                          )}
                        </div>
                        {chainLogo && (
                          <img
                            src={chainLogo}
                            alt=""
                            className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 lg:w-4 lg:h-4 rounded-full border border-secondary object-cover bg-secondary"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-primary font-semibold lg:text-md text-sm flex items-center gap-2 truncate">
                          <span className="truncate">{actionLabel}</span>
                          <span className="text-[9px] lg:text-xs px-2 py-0.5 rounded-full bg-tertiary text-muted uppercase font-bold tracking-wider shrink-0">
                            {tx.category}
                          </span>
                        </div>
                        {(() => {
                          const formattedTime = tx.metadata?.blockTimestamp
                            ? new Date(tx.metadata.blockTimestamp).toLocaleTimeString(undefined, {
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : '';
                          return (
                            <div className="text-xs text-muted font-mono mt-1 flex items-center gap-1.5 truncate">
                              {formattedTime && (
                                <>
                                  <span className="text-muted/80 font-sans shrink-0 font-medium">
                                    {formattedTime}
                                  </span>
                                  <span className="w-1 h-1 rounded-full bg-muted/40 shrink-0" />
                                </>
                              )}
                              <span className="hidden lg:inline opacity-75 shrink-0">
                                {tx.blockNum
                                  ? `Block #${formatBlockNumber(tx.blockNum)}`
                                  : 'Pending'}
                              </span>
                              <span className="hidden lg:inline w-1 h-1 rounded-full bg-muted/40 shrink-0" />
                              <span className="truncate max-w-[80px] lg:max-w-[120px]">
                                {tx.hash.slice(0, 6)}...{tx.hash.slice(-4)}
                              </span>
                              <a
                                href={getExplorerUrl(
                                  typeof selectedView === 'number' ? selectedView : 1,
                                  'tx',
                                  tx.hash
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={e => e.stopPropagation()}
                                className="p-1 rounded bg-tertiary hover:bg-tertiary/80 text-muted hover:text-primary transition-colors flex items-center justify-center shrink-0"
                                title="View on Explorer"
                              >
                                <ExternalLink size={10} />
                              </a>
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 ml-2">
                      <div className="text-right">
                        <div className="font-bold font-mono text-sm lg:text-base text-primary">
                          {getDisplayAmountWithSign(formatTxAmount(tx), incoming, isSelf)}
                        </div>
                        <div className="text-[9px] lg:text-xs text-muted mt-0.5 font-medium bg-tertiary/50 px-1.5 py-0.5 rounded ml-auto w-fit">
                          {formatAssetName(tx)}
                        </div>
                      </div>
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        ))}
        {hasNextPage && (
          <button
            onClick={loadMoreHistory}
            disabled={loadingMore}
            className="w-full py-3 mt-4 rounded-xl border border-color bg-tertiary hover:bg-tertiary/80 text-primary font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loadingMore ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Loading...
              </>
            ) : (
              'Load More'
            )}
          </button>
        )}
      </div>
    );
  };

  const isStellarView = selectedView === 'stellar';

  const isTxSelf = Boolean(
    selectedTx && selectedTx.from.toLowerCase() === selectedTx.to.toLowerCase()
  );
  const isTxIncoming =
    !isTxSelf &&
    Boolean(walletAddress && selectedTx?.to.toLowerCase() === walletAddress.toLowerCase());

  return (
    <PageLayout
      title={t('transactions.title')}
      headerActions={HeaderActions}
      maxWidth="7xl"
      isBeta
      betaMessage="This feature is currently in Beta. We're actively testing and improving it."
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 relative items-start">
        <div
          className={`${
            isStellarView
              ? 'col-span-1 lg:col-span-12'
              : 'lg:col-span-7 xl:col-span-8 lg:max-h-[calc(100vh-165px)] lg:overflow-y-auto pr-1 custom-scrollbar'
          } flex flex-col`}
        >
          {isStellarView ? (
            <AllTransactionsUI embedded />
          ) : selectedView === 'recent' ? (
            renderRecentTransactions()
          ) : (
            renderHistoryTransactions()
          )}
        </div>

        {!isStellarView && (
          <div className="hidden lg:block lg:col-span-5 xl:col-span-4 sticky top-0 lg:max-h-[calc(100vh-165px)] overflow-y-auto custom-scrollbar">
            {selectedView === 'recent' &&
            selectedBridgeTransfer &&
            getCctpStatusMeta(
              selectedBridgeTransfer.status,
              Boolean(selectedBridgeTransfer.sourceTxHash)
            ).isTerminal ? (
              (() => {
                const evmMeta = resolveCctpEvmMeta(selectedBridgeTransfer, currentNetwork);
                const stellarExplorerBase =
                  currentNetwork === 'testnet'
                    ? 'https://stellar.expert/explorer/testnet/tx'
                    : 'https://stellar.expert/explorer/public/tx';
                return (
                  <div className="h-full animate-in fade-in slide-in-from-right-4 duration-300">
                    <CctpTransferDetailsView
                      transfer={selectedBridgeTransfer}
                      status={selectedBridgeTransfer.status}
                      evmChainName={evmMeta.name}
                      evmChainLogo={evmMeta.logo}
                      evmExplorerUrl={evmMeta.explorerUrl}
                      stellarExplorerBase={stellarExplorerBase}
                      stellarAddress={stellarWallet?.address}
                      loading={bridgeRefreshing}
                      variant="sidebar"
                      onClose={handleCloseBridgeModal}
                      onRefresh={() => {
                        void refreshSelectedBridgeTransfer(selectedBridgeTransfer.id);
                        if (activeAddresses.length > 0) {
                          void refreshOrders(activeAddresses, 1, 10, false);
                        }
                      }}
                      onOpenInBridge={() => {
                        handleCloseBridgeModal();
                        navigate(`${ROUTES.TRADING_EVM_SWAP}?tab=cctp`);
                      }}
                    />
                  </div>
                );
              })()
            ) : selectedView === 'recent' && selectedLocalTx ? (
              <div className="h-full animate-in fade-in slide-in-from-right-4 duration-300">
                <TransactionDetailsView
                  transaction={selectedLocalTx}
                  chainId={selectedLocalTx.chainId}
                  onClose={handleCloseDetails}
                  onRefresh={() => {
                    if (
                      (selectedLocalTx as any).isBackendOrder &&
                      (selectedLocalTx as any).provider
                    ) {
                      const providerUpper = (selectedLocalTx as any).provider.toUpperCase();
                      const isBypassed = isBypassedProvider(providerUpper);
                      const pollOnChain = false;

                      if (isBypassed && pollOnChain) {
                        const chainConfig = findChain(
                          (selectedLocalTx as any).fromChainSymbol ||
                            String(selectedLocalTx.chainId),
                          currentNetwork
                        );
                        if (chainConfig && chainConfig.rpcUrls?.length) {
                          rpcManager
                            .fetchWithFallback(
                              chainConfig.chainId,
                              chainConfig.rpcUrls,
                              async provider => provider.getTransactionReceipt(selectedLocalTx.hash)
                            )
                            .then(receipt => {
                              if (receipt) {
                                const newStatus = receipt.status === 1 ? 'success' : 'failed';
                                setLiveStatusOverrides(prev => ({
                                  ...prev,
                                  [selectedLocalTx.hash.toLowerCase()]: newStatus,
                                }));
                              }
                            })
                            .catch(err =>
                              console.error('Failed to verify UNISWAP order on-chain:', err)
                            );
                        }
                      } else if (isBypassed) {
                        if (activeAddresses.length > 0) {
                          refreshOrders(activeAddresses, 1, 10, false);
                        }
                      } else {
                        getTransactionStatus({
                          walletType: (selectedLocalTx as any).fromChainSymbol || 'ETH',
                          txHash: selectedLocalTx.hash,
                          provider: (selectedLocalTx as any).provider,
                        });
                      }
                    }
                  }}
                  backendStatus={statusData}
                />
              </div>
            ) : selectedTx ? (
              <div className="h-full animate-in fade-in slide-in-from-right-4 duration-300">
                <TransactionDetailsView
                  transaction={selectedTx}
                  chainId={selectedTx.chainId}
                  incoming={isTxIncoming}
                  isSelf={isTxSelf}
                  onClose={handleCloseDetails}
                />
              </div>
            ) : (
              <div className="h-full bg-secondary/30 border border-dashed border-color rounded-2xl flex flex-col items-center justify-center text-center p-8">
                <div className="w-16 h-16 bg-tertiary rounded-full flex items-center justify-center mb-4 text-muted/50">
                  <SearchX size={32} />
                </div>
                <h3 className="text-lg font-bold text-muted mb-2">No Transaction Selected</h3>
                <p className="text-sm text-muted/70">
                  Select a transaction from the list on the left to view its full details here.
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {(selectedTx || selectedLocalTx) && (
        <TransactionDetailsSheet
          transaction={selectedTx || selectedLocalTx!}
          isOpen={isSheetOpen}
          onClose={handleCloseDetails}
          chainId={selectedTx?.chainId || selectedLocalTx!.chainId}
          incoming={isTxIncoming}
          isSelf={isTxSelf}
          onRefresh={
            selectedLocalTx
              ? () => {
                  if (
                    (selectedLocalTx as any).isBackendOrder &&
                    (selectedLocalTx as any).provider
                  ) {
                    const providerUpper = (selectedLocalTx as any).provider.toUpperCase();
                    const isBypassed = isBypassedProvider(providerUpper);
                    const pollOnChain = false;

                    if (isBypassed && pollOnChain) {
                      const chainConfig = findChain(
                        (selectedLocalTx as any).fromChainSymbol || String(selectedLocalTx.chainId),
                        currentNetwork
                      );
                      if (chainConfig && chainConfig.rpcUrls?.length) {
                        rpcManager
                          .fetchWithFallback(
                            chainConfig.chainId,
                            chainConfig.rpcUrls,
                            async provider => provider.getTransactionReceipt(selectedLocalTx.hash)
                          )
                          .then(receipt => {
                            if (receipt) {
                              const newStatus = receipt.status === 1 ? 'success' : 'failed';
                              setLiveStatusOverrides(prev => ({
                                ...prev,
                                [selectedLocalTx.hash.toLowerCase()]: newStatus,
                              }));
                            }
                          })
                          .catch(err =>
                            console.error('Failed to verify UNISWAP order on-chain:', err)
                          );
                      }
                    } else if (isBypassed) {
                      if (activeAddresses.length > 0) {
                        refreshOrders(activeAddresses, 1, 10, false);
                      }
                    } else {
                      getTransactionStatus({
                        walletType: (selectedLocalTx as any).fromChainSymbol || 'ETH',
                        txHash: selectedLocalTx.hash,
                        provider: (selectedLocalTx as any).provider,
                      });
                    }
                  }
                }
              : undefined
          }
          backendStatus={statusData}
        />
      )}
      {selectedBridgeTransfer &&
        (() => {
          const bridgeMeta = getCctpStatusMeta(
            selectedBridgeTransfer.status,
            Boolean(selectedBridgeTransfer.sourceTxHash)
          );
          // Desktop terminal (completed/failed/cancelled) renders cleanly in the right sidebar.
          // Modal opens only for active/in-progress approval tracking (or as a mobile bottom sheet).
          const shouldOpenModal =
            isBridgeModalOpen && (!bridgeMeta.isTerminal || !isDesktopViewport);
          if (!shouldOpenModal) return null;

          const evmMeta = resolveCctpEvmMeta(selectedBridgeTransfer, currentNetwork);
          const stellarExplorerBase =
            currentNetwork === 'testnet'
              ? 'https://stellar.expert/explorer/testnet/tx'
              : 'https://stellar.expert/explorer/public/tx';
          return (
            <CctpTrackingModal
              isOpen={shouldOpenModal}
              onClose={handleCloseBridgeModal}
              transfer={selectedBridgeTransfer}
              status={selectedBridgeTransfer.status}
              evmChainName={evmMeta.name}
              evmChainLogo={evmMeta.logo}
              evmExplorerUrl={evmMeta.explorerUrl}
              stellarExplorerBase={stellarExplorerBase}
              stellarAddress={stellarWallet?.address}
              loading={bridgeRefreshing}
              onRefresh={() => {
                void refreshSelectedBridgeTransfer(selectedBridgeTransfer.id);
                if (activeAddresses.length > 0) {
                  void refreshOrders(activeAddresses, 1, 10, false);
                }
              }}
              onOpenInBridge={() => {
                handleCloseBridgeModal();
                navigate(`${ROUTES.TRADING_EVM_SWAP}?tab=cctp`);
              }}
            />
          );
        })()}
    </PageLayout>
  );
};

export default EvmTransactionHistory;
