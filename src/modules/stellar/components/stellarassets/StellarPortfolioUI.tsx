import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Filter,
  Info,
  Layers,
  RefreshCw,
  Search,
  Share2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AutoSizer } from 'react-virtualized-auto-sizer';
import { FixedSizeList as List } from 'react-window';

import { Tooltip } from '@/components/common/Tooltip';
import { StellarCostBasisModal } from '@/components/modals/StellarCostBasisModal';
import { ExportProgressModal } from '@/pages/profile/components/ExportProgressModal';
import { fetchStellarPnl } from '@/service/apiService';
import { exportStellarReport } from '@/utils/exportService';

import { getChainById, getGlobalAssetMetadata } from '../../../evm/utils/Chainregistry';
import { useIsMobile } from '../../../perps/components/chart/hooks/useIsMobile';
import { WalletType } from '../../../walletconnect/constants/Wallet';
import { useProfilePortfolio } from '../../../walletconnect/hooks/useProfilePortfolio';
import { useWalletConnect } from '../../../walletconnect/hooks/useWalletConnect';
import { CustomDatePicker } from '../CustomDatePicker';
import StellarPnlChart from './StellarPnlChart';
import { StellarSharePnlModal } from './StellarSharePnlModal';
import UnifiedAssets from './UnifiedAssets';

type TimeframeOption = '1w' | '1m' | '2m' | '3m' | 'custom';

const TIMEFRAME_DAYS: Record<string, number> = {
  '1w': 7,
  '1m': 30,
  '2m': 60,
  '3m': 90,
};

const TIMEFRAME_BUTTONS = [
  { id: '1w', label: '1W' },
  { id: '1m', label: '1M' },
  { id: '2m', label: '2M' },
  { id: '3m', label: '3M' },
] as const;

const KNOWN_STELLAR_ICONS: Record<string, string> = {
  XLM: '[https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/stellar/info/logo.png](https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/stellar/info/logo.png)',
  AQUA: '/aqua-logo.png',
  USDT: '[https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0xdAC17F958D2ee523a2206206994597C13D831ec7/logo.png](https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0xdAC17F958D2ee523a2206206994597C13D831ec7/logo.png)',
  USDT0:
    '[https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0xdAC17F958D2ee523a2206206994597C13D831ec7/logo.png](https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0xdAC17F958D2ee523a2206206994597C13D831ec7/logo.png)',
  USDC: '[https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48/logo.png](https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48/logo.png)',
  EURC: '[https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0x1aBaEA1f7C250DC88698707C3971a823ac29E309/logo.png](https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0x1aBaEA1f7C250DC88698707C3971a823ac29E309/logo.png)',
  BTC: '[https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/bitcoin/info/logo.png](https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/bitcoin/info/logo.png)',
  WBTC: '[https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/bitcoin/info/logo.png](https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/bitcoin/info/logo.png)',
  ETH: '[https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/info/logo.png](https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/info/logo.png)',
  WETH: '[https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/info/logo.png](https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/info/logo.png)',
  XTAR: '[https://dogstarcoin.com/logo.png](https://dogstarcoin.com/logo.png)',
};

const formatDateToDDMMYY = (date: Date): string => {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yy = String(date.getFullYear()).slice(-2);
  return `${dd}/${mm}/${yy}`;
};

const parseCalendarDateToDDMMYY = (dateStr: string): string => {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0].slice(-2)}`;
};

const resolveDateRange = (
  timeframe: TimeframeOption,
  fromDate: string | null,
  toDate: string | null,
  isCustom: boolean
): { fromStr: string; toStr: string } => {
  if (isCustom && fromDate && toDate) {
    return {
      fromStr: parseCalendarDateToDDMMYY(fromDate),
      toStr: parseCalendarDateToDDMMYY(toDate),
    };
  }
  const toDateObj = new Date();
  const fromDateObj = new Date();
  const days = TIMEFRAME_DAYS[timeframe] ?? 30;
  fromDateObj.setDate(fromDateObj.getDate() - days);
  return {
    fromStr: formatDateToDDMMYY(fromDateObj),
    toStr: formatDateToDDMMYY(toDateObj),
  };
};

const getPeriodLabel = (
  timeframe: TimeframeOption,
  fromDate: string | null,
  toDate: string | null,
  isCustom: boolean
): string => {
  if (isCustom && fromDate && toDate) return `${fromDate} to ${toDate}`;
  if (timeframe === '1w') return 'Last 1 Week';
  if (timeframe === '1m') return 'Last 1 Month';
  if (timeframe === '2m') return 'Last 2 Months';
  return 'Last 3 Months';
};

const getStellarAssetIcon = (assetStr?: string, issuer?: string): string | undefined => {
  if (!assetStr) return undefined;
  const parts = assetStr.split(/[-:]/);
  const code = (parts[0] || '').trim().toUpperCase();
  const effectiveIssuer = issuer || (parts.length > 1 ? parts[1]?.trim() : undefined);

  if (code && KNOWN_STELLAR_ICONS[code]) {
    return KNOWN_STELLAR_ICONS[code];
  }

  const pubnet = getChainById('pubnet');
  const testnet = getChainById('testnet');
  const match =
    pubnet?.assets?.find(
      a =>
        a.symbol?.toUpperCase() === code &&
        (!effectiveIssuer || a.address === effectiveIssuer || a.issuer === effectiveIssuer)
    ) ||
    testnet?.assets?.find(
      a =>
        a.symbol?.toUpperCase() === code &&
        (!effectiveIssuer || a.address === effectiveIssuer || a.issuer === effectiveIssuer)
    );

  if (match?.logoURI) return match.logoURI;

  const globalMeta = getGlobalAssetMetadata(code);
  if (globalMeta?.logoURI) return globalMeta.logoURI;

  return undefined;
};

const StellarAssetBadge: React.FC<{
  asset?: string;
  issuer?: string;
  className?: string;
}> = ({ asset, issuer, className = 'w-4 h-4 rounded-full' }) => {
  const [hasError, setHasError] = useState(false);
  const iconUrl = useMemo(() => getStellarAssetIcon(asset, issuer), [asset, issuer]);
  const code = (asset?.split(/[-:]/)[0] || '').trim().toUpperCase();
  const firstLetter = code[0] || '?';

  if (iconUrl && !hasError) {
    return (
      <img
        src={iconUrl}
        alt={code}
        className={`${className} object-cover shrink-0`}
        onError={() => setHasError(true)}
      />
    );
  }

  return (
    <div
      className={`${className} bg-[color-mix(in_srgb,var(--color-brand-primary)_14%,transparent)] border border-[var(--color-border)] flex items-center justify-center shrink-0 select-none overflow-hidden`}
    >
      <span className="text-[9px] font-bold text-[var(--color-text-primary)] leading-none">
        {firstLetter}
      </span>
    </div>
  );
};

const formatUsd = (value: number | undefined | null, signed = false): string => {
  const num = Number(value || 0);
  if (!Number.isFinite(num) || num === 0) {
    return signed ? '+$0.00' : '$0.00';
  }
  const abs = Math.abs(num);
  const isSubCent = abs > 0 && abs < 0.01;
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: isSubCent ? 6 : 2,
  });
  if (num < 0) return `-$${formatted}`;
  return signed ? `+$${formatted}` : `$${formatted}`;
};

const formatPriceUsd = (value: number | undefined | null): string => {
  const num = Number(value || 0);
  if (!Number.isFinite(num) || num === 0) return '$0.00';
  return `$${num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  })}`;
};

const shortenAddress = (addr?: string): string => {
  if (!addr || addr.length <= 12) return addr || '';
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
};

const getSignedTone = (value: number): string => {
  if (value > 0) return 'text-emerald-500';
  if (value < 0) return 'text-rose-500';
  return 'text-[var(--color-text-primary)]';
};

const StellarPortfolioUI: React.FC = () => {
  const { stellarTotal } = useProfilePortfolio();
  const { connectedWallets, openModal } = useWalletConnect();
  const stellarWallet = connectedWallets[WalletType.STELLAR];
  const connectedAddress = stellarWallet?.address || '';
  const navigate = useNavigate();

  const [searchParams, setSearchParams] = useSearchParams();
  const urlAddress = searchParams.get('address') || '';
  const [manualAddress, setManualAddress] = useState(urlAddress);

  const stellarAddress = manualAddress || connectedAddress;
  const isViewingPublicAddress = !!manualAddress && manualAddress !== connectedAddress;

  const handleSetManualAddress = useCallback(
    (addr: string) => {
      setManualAddress(addr);
      const nextParams = new URLSearchParams(searchParams);
      if (addr) {
        nextParams.set('address', addr);
      } else {
        nextParams.delete('address');
      }
      setSearchParams(nextParams, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  const [stellarPnlData, setStellarPnlData] = useState<any>(null);
  const [loadingStellarPnl, setLoadingStellarPnl] = useState(
    () => !!(urlAddress || connectedAddress)
  );
  const [stellarPnlError, setStellarPnlError] = useState<string | null>(null);

  const isMobile = useIsMobile();

  const [stellarTimeframe, setStellarTimeframe] = useState<TimeframeOption>('1w');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [mobileTab, setMobileTab] = useState<'overview' | 'positions' | 'trades' | 'assets'>(
    'overview'
  );
  const [desktopActivityTab, setDesktopActivityTab] = useState<
    'all' | 'positions' | 'trades' | 'disposals'
  >('all');
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [showAllPnlAssets, setShowAllPnlAssets] = useState(false);

  const isDateRangeActive = stellarTimeframe === 'custom' && !!(fromDate && toDate);
  const todayIso = useMemo(() => new Date().toISOString().split('T')[0], []);

  const handleCopyText = useCallback((text: string, id: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(prev => (prev === id ? null : prev)), 1500);
  }, []);

  const currentDateRange = useMemo(
    () => resolveDateRange(stellarTimeframe, fromDate, toDate, isDateRangeActive),
    [stellarTimeframe, fromDate, toDate, isDateRangeActive]
  );

  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportStep, setExportStep] = useState(0);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportTimeframe, setExportTimeframe] = useState<TimeframeOption>('1m');
  const [exportFromDate, setExportFromDate] = useState<string | null>(null);
  const [exportToDate, setExportToDate] = useState<string | null>(null);
  const [exportIsCustom, setExportIsCustom] = useState(false);

  const [isCostBasisModalOpen, setIsCostBasisModalOpen] = useState(false);
  const [loadingCostBasisDetails, setLoadingCostBasisDetails] = useState(false);
  const [stellarDetailedData, setStellarDetailedData] = useState<any>(null);
  const [stellarCostBasis, setStellarCostBasis] = useState<
    Record<string, { openingAmount: string; costPerUnit: string }>
  >({});

  useEffect(() => {
    setStellarDetailedData(null);

    if (!stellarAddress) {
      setStellarPnlData(null);
      setLoadingStellarPnl(false);
      return;
    }

    let isMounted = true;
    setLoadingStellarPnl(true);
    setStellarPnlError(null);

    const { fromStr, toStr } = currentDateRange;

    fetchStellarPnl(stellarAddress, fromStr, toStr, true)
      .then(data => {
        if (!isMounted) return;
        setStellarPnlData(data || null);
        setStellarDetailedData(data || null);
      })
      .catch(err => {
        if (!isMounted) return;
        setStellarPnlError(
          err instanceof Error ? (err as any).error || err.message : 'Failed to fetch Stellar PNL'
        );
        setStellarPnlData(null);
      })
      .finally(() => {
        if (isMounted) setLoadingStellarPnl(false);
      });

    return () => {
      isMounted = false;
    };
  }, [stellarAddress, currentDateRange, refreshTick]);

  useEffect(() => {
    if (!stellarAddress) {
      setStellarCostBasis({});
      return;
    }
    const stored = localStorage.getItem(`swiftex_stellar_cost_basis_${stellarAddress}`);
    if (!stored) {
      setStellarCostBasis({});
      return;
    }
    try {
      setStellarCostBasis(JSON.parse(stored));
    } catch {
      setStellarCostBasis({});
    }
  }, [stellarAddress]);

  const handleAssetClick = useCallback(
    (asset: any) => {
      navigate(`/send?asset=${asset.ticker}&chainId=stellar`);
    },
    [navigate]
  );

  const handleCostBasisChange = useCallback(
    (asset: string, field: 'openingAmount' | 'costPerUnit', value: string) => {
      if (value !== '' && !/^\d*\.?\d*$/.test(value)) return;
      if (!stellarAddress) return;

      setStellarCostBasis(prev => {
        const current = prev[asset] || { openingAmount: '', costPerUnit: '' };
        const updated = { ...prev, [asset]: { ...current, [field]: value } };
        localStorage.setItem(
          `swiftex_stellar_cost_basis_${stellarAddress}`,
          JSON.stringify(updated)
        );
        return updated;
      });
    },
    [stellarAddress]
  );

  const handleClearAllCostBasis = useCallback(() => {
    if (!stellarAddress) return;
    if (window.confirm('Are you sure you want to clear all custom cost basis entries?')) {
      setStellarCostBasis({});
      localStorage.removeItem(`swiftex_stellar_cost_basis_${stellarAddress}`);
    }
  }, [stellarAddress]);

  const handleOpenCostBasis = useCallback(async () => {
    if (!stellarAddress || loadingCostBasisDetails) return;

    const existing = stellarDetailedData || stellarPnlData;
    if (existing?.positions) {
      setStellarDetailedData(existing);
      setIsCostBasisModalOpen(true);
      return;
    }

    setLoadingCostBasisDetails(true);
    try {
      const { fromStr, toStr } = currentDateRange;
      const fullData: any = await fetchStellarPnl(stellarAddress, fromStr, toStr, true);
      if (fullData) {
        setStellarDetailedData(fullData);
        setIsCostBasisModalOpen(true);
      } else {
        throw new Error('No position data returned from server');
      }
    } catch (err) {
      alert(
        err instanceof Error
          ? err.message
          : 'Failed to fetch position data for cost basis adjustment'
      );
    } finally {
      setLoadingCostBasisDetails(false);
    }
  }, [
    stellarAddress,
    loadingCostBasisDetails,
    stellarDetailedData,
    stellarPnlData,
    currentDateRange,
  ]);

  const handleExportReport = useCallback(() => {
    setExportTimeframe(stellarTimeframe);
    setExportFromDate(fromDate);
    setExportToDate(toDate);
    setExportIsCustom(isDateRangeActive);
    setExportStep(0);
    setExportError(null);
    setIsExportModalOpen(true);
  }, [stellarTimeframe, fromDate, toDate, isDateRangeActive]);

  const handleStartExport = useCallback(
    async (
      selTimeframe: TimeframeOption,
      selFromDate: string | null,
      selToDate: string | null,
      isCustom: boolean,
      preloadedData?: any
    ) => {
      setExportTimeframe(selTimeframe);
      setExportFromDate(selFromDate);
      setExportToDate(selToDate);
      setExportIsCustom(isCustom);

      setExportStep(1);
      setExportError(null);
      const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

      try {
        if (!stellarAddress) {
          throw new Error('Stellar wallet is not connected.');
        }

        const periodLabel = getPeriodLabel(selTimeframe, selFromDate, selToDate, isCustom);
        const { fromStr, toStr } = resolveDateRange(selTimeframe, selFromDate, selToDate, isCustom);
        const matchesLoadedRange =
          fromStr === currentDateRange.fromStr && toStr === currentDateRange.toStr;

        await delay(200);
        setExportStep(2);

        let fullData = preloadedData || (matchesLoadedRange ? stellarPnlData : null);
        if (!fullData) {
          fullData = (await fetchStellarPnl(stellarAddress, fromStr, toStr, true)) as any;
        }
        if (!fullData) {
          throw new Error('No report data returned from server');
        }
        if (!preloadedData && matchesLoadedRange) {
          setStellarDetailedData(fullData);
        }

        await delay(200);
        setExportStep(3);

        exportStellarReport({
          address: stellarAddress,
          period: periodLabel,
          ...fullData,
          positions: fullData.positions?.map((pos: any) => {
            const config = stellarCostBasis[pos.asset];
            const autoKey = `${pos.asset}::${pos.issuer || 'native'}`;
            const autoVal =
              fullData.autoCostBasis?.[autoKey] ??
              fullData.autoCostBasis?.[`${pos.asset}::native`] ??
              fullData.autoCostBasis?.[pos.asset];

            const parsedAmt =
              config?.openingAmount !== undefined && config?.openingAmount !== ''
                ? parseFloat(config.openingAmount)
                : (autoVal?.amount ?? autoVal?.openingAmount ?? pos.openingAmount ?? null);
            const openingAmount =
              parsedAmt != null && Number.isFinite(Number(parsedAmt)) ? Number(parsedAmt) : null;

            const parsedCpu =
              config?.costPerUnit !== undefined && config?.costPerUnit !== ''
                ? parseFloat(config.costPerUnit)
                : (autoVal?.price ?? autoVal?.costPerUnit ?? pos.openingCostPerUnit ?? null);
            const openingCostPerUnit =
              parsedCpu != null && Number.isFinite(Number(parsedCpu)) ? Number(parsedCpu) : null;

            return { ...pos, openingAmount, openingCostPerUnit };
          }),
        });

        await delay(250);
        setExportStep(4);
      } catch (err: any) {
        setExportError(err?.message || 'Failed to export report');
      }
    },
    [stellarAddress, stellarCostBasis, currentDateRange, stellarPnlData]
  );

  const safePnlData = useMemo(() => {
    return {
      trades: stellarPnlData?.trades || [],
      positions: stellarPnlData?.positions || [],
      defiPositions: stellarPnlData?.defiPositions || [],
      disposals: stellarPnlData?.disposals || [],
      chart: stellarPnlData?.chart || null,
      totalPnL: stellarPnlData?.totalPnL ?? 0,
      totalRealized: stellarPnlData?.totalRealized ?? 0,
      totalUnrealized: stellarPnlData?.totalUnrealized ?? 0,
      totalPortfolioValue: stellarPnlData?.totalPortfolioValue ?? 0,
      winRate: stellarPnlData?.winRate ?? 0,
      tradeCount: stellarPnlData?.tradeCount ?? (stellarPnlData?.trades?.length || 0),
      disposalCount: stellarPnlData?.disposalCount ?? (stellarPnlData?.disposals?.length || 0),
      rawCount: stellarPnlData?.rawCount ?? 0,
      collapsedCount: stellarPnlData?.collapsedCount ?? 0,
      bestTrade: stellarPnlData?.bestTrade ?? null,
      worstTrade: stellarPnlData?.worstTrade ?? null,
      firstTradeDate: stellarPnlData?.firstTradeDate ?? null,
      lastTradeDate: stellarPnlData?.lastTradeDate ?? null,
      activeDays: stellarPnlData?.activeDays ?? 0,
      mostTradedAsset: stellarPnlData?.mostTradedAsset ?? 'None',
      usdcSpent: stellarPnlData?.usdcSpent ?? 0,
      usdcReceived: stellarPnlData?.usdcReceived ?? 0,
      netUSDCFlow: stellarPnlData?.netUSDCFlow ?? 0,
      lowLiquidityAssets: stellarPnlData?.lowLiquidityAssets || [],
      autoCostBasis: stellarPnlData?.autoCostBasis || {},
      freshnessTime: stellarPnlData?.freshnessTime || null,
    };
  }, [stellarPnlData]);

  const reversedTrades = useMemo(
    () => (safePnlData.trades.length > 0 ? [...safePnlData.trades].reverse() : []),
    [safePnlData.trades]
  );

  const reversedDisposals = useMemo(
    () => (safePnlData.disposals.length > 0 ? [...safePnlData.disposals].reverse() : []),
    [safePnlData.disposals]
  );

  const openPositionsTotalValue = useMemo(
    () =>
      safePnlData.positions.reduce(
        (sum: number, pos: any) => sum + Number(pos.currentValue || 0),
        0
      ),
    [safePnlData.positions]
  );

  const displayNetWorth = useMemo(
    () =>
      isViewingPublicAddress
        ? openPositionsTotalValue || safePnlData.totalPortfolioValue
        : stellarTotal || safePnlData.totalPortfolioValue || 0,
    [isViewingPublicAddress, openPositionsTotalValue, safePnlData.totalPortfolioValue, stellarTotal]
  );

  const totalDefiValue = useMemo(
    () =>
      safePnlData.defiPositions.reduce(
        (sum: number, p: any) => sum + Number(p.currentValue || 0),
        0
      ),
    [safePnlData.defiPositions]
  );

  const totalDefiPnl = useMemo(
    () =>
      safePnlData.defiPositions.reduce(
        (sum: number, p: any) => sum + Number(p.pnl ?? p.unrealized ?? 0),
        0
      ),
    [safePnlData.defiPositions]
  );

  const { topAssets, totalAbsPnl } = useMemo(() => {
    const sorted =
      safePnlData.positions.length > 0
        ? [...safePnlData.positions]
            .map(p => ({ ...p, totalAssetPnl: (p.realizedPnL || 0) + (p.unrealized || 0) }))
            .sort((a: any, b: any) => Math.abs(b.totalAssetPnl) - Math.abs(a.totalAssetPnl))
        : [];
    const absSum = sorted.reduce((sum: number, p: any) => sum + Math.abs(p.totalAssetPnl), 0) || 1;
    return { topAssets: sorted, totalAbsPnl: absSum };
  }, [safePnlData.positions]);

  if (!stellarAddress) {
    return (
      <div className="w-full max-w-[100vw] flex items-center justify-center min-h-[600px] py-12 px-4">
        <div className="relative w-full max-w-[580px] rounded-2xl overflow-hidden bg-[var(--color-bg-secondary)] border border-[var(--color-border)] p-8 sm:p-10 text-center">
          <div className="absolute top-0 left-0 right-0 h-44 w-full overflow-hidden z-0 pointer-events-none">
            <img
              src="/5ed91b71e3c44c41b4e5274b67ba6ba6.png"
              alt="Stellar Portfolio"
              className="w-full h-full object-cover object-center opacity-55"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[var(--color-bg-secondary)]/85 to-[var(--color-bg-secondary)] z-10" />
          </div>

          <div className="relative z-20 mt-14 flex flex-col items-center w-full">
            <h2 className="text-2xl sm:text-3xl font-black text-[var(--color-text-primary)] tracking-tight mb-2">
              Stellar Portfolio Tracker
            </h2>
            <p className="text-[var(--color-text-secondary)] text-[13px] sm:text-sm leading-relaxed mb-7 max-w-md">
              Connect your Stellar wallet or enter any public Stellar address below to inspect
              trading analytics, asset PnL, and tax-ready reports.
            </p>

            <form
              onSubmit={e => {
                e.preventDefault();
                const val = new FormData(e.currentTarget).get('address') as string;
                if (val) handleSetManualAddress(val.trim());
              }}
              className="w-full flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
            >
              <div className="relative flex-1">
                <div className="absolute inset-y-0 left-3.5 flex items-center pointer-events-none text-[var(--color-text-secondary)]">
                  <Search className="w-4 h-4" />
                </div>
                <input
                  name="address"
                  type="text"
                  placeholder="Enter Stellar address (G...)"
                  className="w-full h-full bg-[var(--color-bg-primary)] border border-[var(--color-border)] rounded-xl py-3 pl-10 pr-4 text-sm text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] focus:outline-none focus:border-brand-primary transition-colors font-mono"
                />
              </div>
              <button
                type="submit"
                className="px-6 py-3 bg-[var(--color-brand-primary)] text-white rounded-xl text-sm font-bold hover:opacity-90 transition-opacity w-full sm:w-auto flex-shrink-0 cursor-pointer"
              >
                Track Portfolio
              </button>
            </form>

            <div className="flex items-center gap-4 my-5 w-full">
              <div className="flex-1 h-[1px] bg-[var(--color-border)]" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--color-text-secondary)]">
                or
              </span>
              <div className="flex-1 h-[1px] bg-[var(--color-border)]" />
            </div>

            <button
              type="button"
              onClick={openModal}
              className="w-full py-3 px-5 rounded-xl bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] hover:border-brand-primary/50 hover:bg-[color-mix(in_srgb,var(--color-brand-primary)_6%,transparent)] text-sm font-bold text-[var(--color-text-primary)] transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              Connect Stellar Wallet
            </button>
          </div>
        </div>
      </div>
    );
  }

  const headerControls = (
    <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 w-full bg-[var(--color-bg-secondary)] border border-[var(--color-border)] p-3.5 sm:p-4 rounded-2xl">
      <div className="flex-shrink-0 mr-auto pr-2 flex flex-col justify-center">
        <div className="flex items-center gap-2 sm:gap-2.5">
          <h2 className="text-lg sm:text-xl font-bold text-[var(--color-text-primary)] tracking-tight">
            Portfolio Dashboard
          </h2>
          {stellarPnlData && (
            <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/10">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              <span className="text-[10px] font-bold text-emerald-500 uppercase tracking-wider">
                Fresh: {stellarPnlData?.freshnessTime || '15 mins'}
              </span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
          <p className="text-xs text-[var(--color-text-secondary)]">
            Stellar network performance & metrics
          </p>
          {stellarAddress && (
            <button
              type="button"
              onClick={() => handleCopyText(stellarAddress, 'header-addr')}
              title="Copy Stellar address"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[10px] font-mono text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
            >
              <span>{shortenAddress(stellarAddress)}</span>
              {copiedId === 'header-addr' ? (
                <Check className="w-2.5 h-2.5 text-emerald-500" />
              ) : (
                <Copy className="w-2.5 h-2.5" />
              )}
            </button>
          )}
          {isViewingPublicAddress && (
            <span className="px-2 py-0.5 rounded-md bg-blue-500/10 border border-blue-500/20 text-[10px] font-bold text-blue-400">
              Public View
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 xl:gap-3">
        <form
          onSubmit={e => {
            e.preventDefault();
            const val = new FormData(e.currentTarget).get('address') as string;
            if (val !== null) handleSetManualAddress(val.trim());
          }}
          className="relative flex items-center w-full sm:w-[210px]"
        >
          <Search className="w-3.5 h-3.5 absolute left-3 text-[var(--color-text-secondary)] pointer-events-none" />
          <input
            key={manualAddress}
            name="address"
            type="text"
            disabled={loadingStellarPnl}
            defaultValue={manualAddress || ''}
            placeholder="Search address (G...)"
            className="w-full bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded-xl py-2 pl-8 pr-8 text-xs text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] focus:outline-none focus:border-brand-primary/60 transition-colors disabled:opacity-50 h-[34px] font-mono"
          />
          {manualAddress && (
            <button
              type="button"
              disabled={loadingStellarPnl}
              onClick={() => handleSetManualAddress('')}
              className="absolute right-2 text-[var(--color-text-secondary)] hover:text-rose-500 transition-colors p-0.5 rounded-md disabled:opacity-50 cursor-pointer"
              title="Clear and return to connected wallet"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </form>

        <div className="hidden xl:block w-[1px] h-7 bg-[var(--color-border)]" />

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="flex bg-[var(--color-bg-tertiary)] p-0.5 rounded-xl border border-[var(--color-border)] h-[34px] shrink-0">
            {TIMEFRAME_BUTTONS.map(tf => (
              <button
                key={tf.id}
                type="button"
                onClick={() => {
                  setStellarTimeframe(tf.id);
                  setFromDate('');
                  setToDate('');
                }}
                disabled={loadingStellarPnl}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all disabled:opacity-50 cursor-pointer ${
                  stellarTimeframe === tf.id
                    ? 'bg-brand text-white'
                    : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="flex-1 min-w-[110px] sm:flex-none sm:w-[122px]">
              <CustomDatePicker
                label="From"
                value={fromDate}
                onChange={val => {
                  setFromDate(val);
                  setStellarTimeframe('custom');
                }}
                onClear={() => {
                  setFromDate('');
                  if (!toDate) setStellarTimeframe('1w');
                }}
                disabled={loadingStellarPnl}
                max={toDate || todayIso}
              />
            </div>
            <div className="flex-1 min-w-[110px] sm:flex-none sm:w-[122px]">
              <CustomDatePicker
                label="To"
                value={toDate}
                onChange={val => {
                  setToDate(val);
                  setStellarTimeframe('custom');
                }}
                onClear={() => {
                  setToDate('');
                  if (!fromDate) setStellarTimeframe('1w');
                }}
                disabled={loadingStellarPnl}
                min={fromDate || undefined}
                max={todayIso}
              />
            </div>
          </div>
        </div>

        <div className="hidden xl:block w-[1px] h-7 bg-[var(--color-border)]" />

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setRefreshTick(t => t + 1)}
            disabled={loadingStellarPnl}
            title="Refresh PnL data"
            className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[var(--color-bg-tertiary)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors font-bold text-xs border border-[var(--color-border)] disabled:opacity-50 h-[34px] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStellarPnl ? 'animate-spin' : ''}`} />
            <span className="sm:hidden">Refresh</span>
          </button>
          {!stellarPnlError && (
            <>
              <button
                type="button"
                onClick={() => setIsShareModalOpen(true)}
                disabled={loadingStellarPnl}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-500/10 text-blue-400 hover:bg-blue-500/20 transition-colors font-bold text-xs border border-blue-500/20 disabled:opacity-50 h-[34px] cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                Share PnL
              </button>
              <button
                type="button"
                onClick={handleOpenCostBasis}
                disabled={loadingCostBasisDetails || loadingStellarPnl}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 transition-colors font-bold text-xs border border-emerald-500/20 disabled:opacity-50 h-[34px] cursor-pointer"
              >
                {loadingCostBasisDetails ? (
                  <div className="w-3.5 h-3.5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Clock className="w-3.5 h-3.5" />
                )}
                Cost Basis
              </button>
              <button
                type="button"
                onClick={handleExportReport}
                disabled={loadingCostBasisDetails || loadingStellarPnl}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-500/10 text-purple-400 hover:bg-purple-500/20 transition-colors font-bold text-xs border border-purple-500/20 disabled:opacity-50 h-[34px] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export Excel
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );

  const chartSection = (
    <div className="flex flex-col gap-4 sm:gap-5">
      <StellarPnlChart
        chart={safePnlData.chart}
        disposals={reversedDisposals}
        totalUnrealized={safePnlData.totalUnrealized}
        totalRealized={safePnlData.totalRealized}
      />
    </div>
  );

  const defiPositionsSection = safePnlData.defiPositions.length > 0 && (
    <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-2xl p-4 sm:p-5 relative overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-500 shrink-0">
            <Layers className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h3 className="text-sm font-bold text-[var(--color-text-primary)] tracking-tight">
                DeFi & Vault Positions
              </h3>
              <Tooltip
                content="Active yield vaults and DeFi protocol positions such as DeFindex."
                position="top"
                unstyled
              >
                <Info className="w-3.5 h-3.5 text-muted hover:text-[var(--color-text-primary)] transition-colors" />
              </Tooltip>
            </div>
            <p className="text-[11px] text-[var(--color-text-secondary)]">
              {safePnlData.defiPositions.length}{' '}
              {safePnlData.defiPositions.length === 1 ? 'active vault' : 'active vaults'}
            </p>
          </div>
        </div>

        {safePnlData.defiPositions.length > 1 && (
          <div className="flex items-center gap-1.5 tabular-nums">
            <div className="px-2 py-0.5 rounded-md bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[11px] font-bold text-[var(--color-text-primary)]">
              {formatUsd(totalDefiValue)}
            </div>
            <div
              className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                totalDefiPnl >= 0
                  ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
                  : 'bg-rose-500/10 text-rose-500 border-rose-500/20'
              }`}
            >
              {formatUsd(totalDefiPnl, true)}
            </div>
          </div>
        )}
      </div>

      <div className="divide-y divide-[var(--color-border)]">
        {safePnlData.defiPositions.map((vault: any, idx: number) => {
          const pnlVal = Number(vault.pnl ?? vault.unrealized ?? 0);
          const costBasis = Number(vault.costBasis || vault.deposited || 0);
          const roiPct = costBasis > 0 ? (pnlVal / costBasis) * 100 : 0;
          const isPositive = pnlVal >= 0;
          const copyKey = `vault-${vault.issuer || idx}`;

          return (
            <div
              key={`${vault.asset}-${vault.issuer || idx}`}
              className="py-3.5 first:pt-1 last:pb-0"
            >
              <div className="flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <StellarAssetBadge
                      asset={vault.asset}
                      issuer={vault.issuer}
                      className="w-8 h-8 rounded-lg shrink-0"
                    />
                    <span className="text-xs sm:text-sm font-bold text-[var(--color-text-primary)] leading-snug">
                      {vault.label || `${vault.asset} Vault`}
                    </span>
                  </div>

                  <div className="text-right shrink-0 tabular-nums">
                    <div className="text-xs sm:text-sm font-black text-[var(--color-text-primary)]">
                      {formatUsd(vault.currentValue)}
                    </div>
                    <div
                      className={`text-[10px] sm:text-[11px] font-bold whitespace-nowrap ${
                        isPositive ? 'text-emerald-500' : 'text-rose-500'
                      }`}
                    >
                      {formatUsd(pnlVal, true)} ({roiPct >= 0 ? '+' : ''}
                      {roiPct.toFixed(4)}%)
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 flex-wrap pl-10">
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 text-[9px] font-bold text-emerald-500 uppercase tracking-wider">
                      DeFi
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-[var(--color-bg-tertiary)] text-[9px] font-bold text-[var(--color-text-secondary)]">
                      {vault.asset}
                    </span>
                  </div>
                  {vault.issuer && (
                    <button
                      type="button"
                      onClick={() => handleCopyText(vault.issuer, copyKey)}
                      title="Copy vault contract address"
                      className="inline-flex items-center gap-1 text-[10px] font-mono text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                    >
                      <span>{shortenAddress(vault.issuer)}</span>
                      {copiedId === copyKey ? (
                        <Check className="w-2.5 h-2.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-2.5 h-2.5" />
                      )}
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-3.5 pt-3 border-t border-[var(--color-border)]/60 grid grid-cols-3 sm:grid-cols-5 gap-y-3 gap-x-2 tabular-nums">
                <div className="flex flex-col">
                  <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                    Deposited
                  </span>
                  <span className="text-xs font-semibold text-[var(--color-text-primary)] mt-0.5">
                    {formatUsd(vault.deposited)}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                    Cost Basis
                  </span>
                  <span className="text-xs font-semibold text-[var(--color-text-primary)] mt-0.5">
                    {formatUsd(vault.costBasis)}
                  </span>
                </div>
                <div className="flex flex-col text-right sm:text-left">
                  <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                    Withdrawn
                  </span>
                  <span className="text-xs font-semibold text-[var(--color-text-primary)] mt-0.5">
                    {formatUsd(vault.withdrawn)}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                    Vault Shares
                  </span>
                  <span className="text-xs font-semibold text-[var(--color-text-primary)] mt-0.5 font-mono">
                    {Number(vault.shares || 0).toFixed(6)}
                  </span>
                </div>
                <div className="flex flex-col text-right sm:text-left col-span-2 sm:col-span-1">
                  <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                    Share NAV
                  </span>
                  <span className="text-xs font-semibold text-[var(--color-text-primary)] mt-0.5 font-mono">
                    {formatPriceUsd(vault.currentPrice)}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const showTradesCard = isMobile
    ? mobileTab === 'trades'
    : desktopActivityTab === 'all' || desktopActivityTab === 'trades';
  const showPositionsCard = isMobile
    ? mobileTab === 'positions'
    : desktopActivityTab === 'all' || desktopActivityTab === 'positions';
  const showDisposalsCard = isMobile
    ? mobileTab === 'trades'
    : desktopActivityTab === 'all' || desktopActivityTab === 'disposals';

  const tablesSection = !loadingStellarPnl && (
    <div className="flex flex-col gap-4">
      {showTradesCard && (
        <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-2xl p-4 sm:p-5 overflow-hidden flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-[var(--color-text-primary)] tracking-tight shrink-0">
              Recent Trades
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tabular-nums">
              {reversedTrades.length} {reversedTrades.length === 1 ? 'Trade' : 'Trades'}
            </span>
          </div>
          {!isMobile && (
            <div className="flex text-left border-b border-[var(--color-border)] pb-3 px-4 sm:px-0 sm:pr-4 shrink-0 min-w-[520px]">
              <div className="w-[16%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                Date
              </div>
              <div className="w-[26%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                Action
              </div>
              <div className="w-[20%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                Amount
              </div>
              <div className="w-[22%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                Value / Price
              </div>
              <div className="w-[16%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider text-right">
                PnL
              </div>
            </div>
          )}
          {reversedTrades.length > 0 ? (
            isMobile ? (
              <div className="flex flex-col gap-2.5 max-h-[420px] overflow-y-auto pr-0.5">
                {reversedTrades.map((trade: any, idx: number) => {
                  const pnlColor = getSignedTone(trade.pnlNum || 0);
                  const cleanAction = String(trade.action || '')
                    .replace(/\s+/g, ' ')
                    .trim();
                  return (
                    <div
                      key={`${trade.date}-${idx}`}
                      className="rounded-xl bg-[var(--color-bg-tertiary)]/50 border border-[var(--color-border)] p-3 flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold ${
                              trade.type === 'BUY'
                                ? 'bg-emerald-500/10 text-emerald-500'
                                : 'bg-rose-500/10 text-rose-500'
                            }`}
                          >
                            {cleanAction}
                          </span>
                          {trade.category === 'defi' && (
                            <span className="px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-400 text-[9px] font-bold uppercase">
                              DeFi
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-[var(--color-text-secondary)] shrink-0 tabular-nums">
                          {trade.date}
                        </span>
                      </div>
                      {trade.label && (
                        <div className="text-[11px] font-medium text-[var(--color-text-secondary)] truncate">
                          {trade.label}
                        </div>
                      )}
                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--color-border)] tabular-nums">
                        <div className="min-w-0">
                          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase block">
                            Amount
                          </span>
                          <span className="text-[11px] font-semibold text-[var(--color-text-primary)] truncate block">
                            {trade.amount}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase block">
                            Value
                          </span>
                          <span className="text-[11px] font-semibold text-[var(--color-text-primary)] truncate block">
                            {trade.usdc}
                          </span>
                        </div>
                        <div className="text-right min-w-0">
                          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase block">
                            PnL
                          </span>
                          <span
                            className={`text-[11px] font-bold truncate block ${
                              trade.pnlNum ? pnlColor : 'text-[var(--color-text-secondary)]'
                            }`}
                          >
                            {trade.pnl || '-'}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div
                className="overflow-x-auto overflow-y-hidden mt-1 -mx-4 sm:mx-0"
                style={{ height: Math.min(360, Math.max(88, reversedTrades.length * 56)) }}
              >
                <div className="min-w-[520px] h-full">
                  <AutoSizer
                    renderProp={({ height, width }) => (
                      <List
                        height={height || 0}
                        width={width || 0}
                        itemCount={reversedTrades.length}
                        itemSize={56}
                        itemData={reversedTrades}
                      >
                        {({ index, style, data }: any) => {
                          const trade = data[index];
                          const pnlColor = trade.pnlNum
                            ? getSignedTone(trade.pnlNum)
                            : 'text-[var(--color-text-secondary)]';
                          const cleanAction = String(trade.action || '')
                            .replace(/\s+/g, ' ')
                            .trim();
                          return (
                            <div
                              style={style}
                              className="flex items-center group hover:bg-[var(--color-bg-tertiary)]/50 transition-colors border-b border-[var(--color-border)] px-4 sm:px-0 tabular-nums"
                            >
                              <div className="w-[16%] text-[11px] sm:text-xs text-[var(--color-text-secondary)] whitespace-nowrap truncate pr-2">
                                {trade.date}
                              </div>
                              <div className="w-[26%] pr-2 min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span
                                    className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold ${
                                      trade.type === 'BUY'
                                        ? 'bg-emerald-500/10 text-emerald-500'
                                        : 'bg-rose-500/10 text-rose-500'
                                    }`}
                                  >
                                    {cleanAction}
                                  </span>
                                  {trade.category === 'defi' && (
                                    <span className="px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-400 text-[9px] font-bold uppercase">
                                      DeFi
                                    </span>
                                  )}
                                </div>
                                {trade.label && (
                                  <div className="text-[10px] text-[var(--color-text-secondary)] truncate mt-0.5">
                                    {trade.label}
                                  </div>
                                )}
                              </div>
                              <div className="w-[20%] text-[11px] sm:text-xs font-medium text-[var(--color-text-primary)] whitespace-nowrap truncate pr-2">
                                {trade.amount}
                              </div>
                              <div className="w-[22%] pr-2 min-w-0">
                                <div className="text-[11px] sm:text-xs font-medium text-[var(--color-text-primary)] truncate">
                                  {trade.usdc}
                                </div>
                                {trade.price && (
                                  <div className="text-[10px] text-[var(--color-text-secondary)] truncate">
                                    {trade.price}
                                  </div>
                                )}
                              </div>
                              <div
                                className={`w-[16%] text-[11px] sm:text-xs font-bold text-right whitespace-nowrap truncate ${pnlColor}`}
                              >
                                {trade.pnl || '-'}
                              </div>
                            </div>
                          );
                        }}
                      </List>
                    )}
                  />
                </div>
              </div>
            )
          ) : (
            <div className="py-10 flex flex-col items-center justify-center text-center">
              <span className="text-xs text-[var(--color-text-secondary)] font-medium">
                No trades recorded for this timeframe
              </span>
            </div>
          )}
        </div>
      )}

      {showPositionsCard && (
        <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-2xl p-4 sm:p-5 overflow-hidden flex flex-col">
          <div className="flex items-center justify-between mb-4 shrink-0">
            <h3 className="text-sm font-bold text-[var(--color-text-primary)] tracking-tight">
              Open Positions
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tabular-nums">
              {safePnlData.positions.length}{' '}
              {safePnlData.positions.length === 1 ? 'Position' : 'Positions'}
            </span>
          </div>
          {!isMobile && safePnlData.positions.length > 0 && (
            <div className="flex text-left border-b border-[var(--color-border)] pb-3 px-4 sm:px-0 sm:pr-4 shrink-0 min-w-[540px]">
              <div className="w-[28%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                Asset
              </div>
              <div className="w-[17%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                Remaining
              </div>
              <div className="w-[17%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                Avg Cost
              </div>
              <div className="w-[20%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                Current Value
              </div>
              <div className="w-[18%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider text-right">
                Unrealized PnL
              </div>
            </div>
          )}
          {safePnlData.positions.length > 0 ? (
            isMobile ? (
              <div className="flex flex-col gap-2.5 max-h-[420px] overflow-y-auto pr-0.5">
                {safePnlData.positions.map((pos: any, idx: number) => {
                  const pnlColor = getSignedTone(pos.unrealized || 0);
                  return (
                    <div
                      key={`${pos.asset}-${pos.issuer || idx}`}
                      className="rounded-xl bg-[var(--color-bg-tertiary)]/50 border border-[var(--color-border)] p-3 flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <StellarAssetBadge
                            asset={pos.asset}
                            issuer={pos.issuer}
                            className="w-6 h-6 rounded-full"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-[var(--color-text-primary)] truncate">
                                {pos.asset}
                              </span>
                              {pos.category === 'defi' && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-500 text-[9px] font-bold uppercase">
                                  DeFi
                                </span>
                              )}
                            </div>
                            {pos.label && (
                              <div className="text-[10px] text-[var(--color-text-secondary)] truncate">
                                {pos.label}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <div className="text-xs font-bold text-[var(--color-text-primary)]">
                            {formatUsd(pos.currentValue)}
                          </div>
                          <div className={`text-[11px] font-bold ${pnlColor}`}>
                            {pos.unrealized ? formatUsd(pos.unrealized, true) : '-'}
                          </div>
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--color-border)] tabular-nums">
                        <div>
                          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase block">
                            Remaining
                          </span>
                          <span className="text-[11px] font-semibold text-[var(--color-text-primary)] font-mono">
                            {pos.remaining?.toFixed(4) || '0'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase block">
                            Avg Cost
                          </span>
                          <span className="text-[11px] font-semibold text-[var(--color-text-secondary)] font-mono">
                            {formatPriceUsd(pos.avgCost)}
                          </span>
                        </div>
                        <div className="text-right min-w-0">
                          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase block">
                            Price Source
                          </span>
                          <span className="text-[10px] text-[var(--color-text-secondary)] truncate block">
                            {pos.priceSource || 'Market'}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div
                className="overflow-x-auto overflow-y-hidden mt-1 -mx-4 sm:mx-0"
                style={{
                  height: Math.min(360, Math.max(88, safePnlData.positions.length * 56)),
                }}
              >
                <div className="min-w-[540px] h-full">
                  <AutoSizer
                    renderProp={({ height, width }) => (
                      <List
                        height={height || 0}
                        width={width || 0}
                        itemCount={safePnlData.positions.length}
                        itemSize={56}
                        itemData={safePnlData.positions}
                      >
                        {({ index, style, data }: any) => {
                          const pos = data[index];
                          const pnlColor = getSignedTone(pos.unrealized || 0);
                          return (
                            <div
                              style={style}
                              className="flex items-center group hover:bg-[var(--color-bg-tertiary)]/50 transition-colors border-b border-[var(--color-border)] px-4 sm:px-0 tabular-nums"
                            >
                              <div className="w-[28%] pr-2 flex items-center gap-2 min-w-0">
                                <StellarAssetBadge
                                  asset={pos.asset}
                                  issuer={pos.issuer}
                                  className="w-5 h-5 rounded-full"
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[11px] sm:text-xs font-bold text-[var(--color-text-primary)] truncate">
                                      {pos.asset}
                                    </span>
                                    {pos.category === 'defi' && (
                                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-500 text-[9px] font-bold uppercase">
                                        DeFi
                                      </span>
                                    )}
                                  </div>
                                  {pos.label && (
                                    <div className="text-[10px] text-[var(--color-text-secondary)] truncate">
                                      {pos.label}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="w-[17%] text-[11px] sm:text-xs font-medium text-[var(--color-text-primary)] whitespace-nowrap truncate pr-2 font-mono">
                                {pos.remaining?.toFixed(4) || '0'}
                              </div>
                              <div className="w-[17%] text-[11px] sm:text-xs font-medium text-[var(--color-text-secondary)] whitespace-nowrap truncate pr-2 font-mono">
                                {formatPriceUsd(pos.avgCost)}
                              </div>
                              <div className="w-[20%] pr-2 min-w-0">
                                <div className="text-[11px] sm:text-xs font-medium text-[var(--color-text-primary)] truncate">
                                  {formatUsd(pos.currentValue)}
                                </div>
                                {pos.priceSource && (
                                  <div className="text-[9px] text-[var(--color-text-secondary)] truncate">
                                    {pos.priceSource}
                                  </div>
                                )}
                              </div>
                              <div
                                className={`w-[18%] text-[11px] sm:text-xs font-bold text-right whitespace-nowrap truncate ${pnlColor}`}
                              >
                                {pos.unrealized ? formatUsd(pos.unrealized, true) : '-'}
                              </div>
                            </div>
                          );
                        }}
                      </List>
                    )}
                  />
                </div>
              </div>
            )
          ) : (
            <div className="py-10 flex flex-col items-center justify-center text-center">
              <span className="text-xs text-[var(--color-text-secondary)] font-medium">
                No open positions tracked for this timeframe
              </span>
            </div>
          )}
        </div>
      )}

      {showDisposalsCard && (
        <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-2xl p-4 sm:p-5 overflow-hidden flex flex-col">
          <div className="flex items-center justify-between mb-4 shrink-0">
            <h3 className="text-sm font-bold text-[var(--color-text-primary)] tracking-tight">
              Disposals
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tabular-nums">
              {reversedDisposals.length} {reversedDisposals.length === 1 ? 'Event' : 'Events'}
            </span>
          </div>
          {!isMobile && reversedDisposals.length > 0 && (
            <div className="flex text-left border-b border-[var(--color-border)] pb-3 px-4 sm:px-0 sm:pr-4 shrink-0 min-w-[500px]">
              <div className="w-[20%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                Date
              </div>
              <div className="w-[20%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                Asset
              </div>
              <div className="w-[20%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                Amount
              </div>
              <div className="w-[20%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                Proceeds
              </div>
              <div className="w-[20%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider text-right">
                Realized PnL
              </div>
            </div>
          )}
          {reversedDisposals.length > 0 ? (
            isMobile ? (
              <div className="flex flex-col gap-2.5 max-h-[420px] overflow-y-auto pr-0.5">
                {reversedDisposals.map((disp: any, idx: number) => {
                  const pnlColor = getSignedTone(disp.pnl || 0);
                  return (
                    <div
                      key={`${disp.date}-${disp.asset}-${idx}`}
                      className="rounded-xl bg-[var(--color-bg-tertiary)]/50 border border-[var(--color-border)] p-3 flex flex-col gap-2 tabular-nums"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <StellarAssetBadge asset={disp.asset} className="w-5 h-5 rounded-full" />
                          <span className="text-xs font-bold text-[var(--color-text-primary)] truncate">
                            {disp.asset}
                          </span>
                        </div>
                        <span className="text-[10px] text-[var(--color-text-secondary)] shrink-0">
                          {disp.date}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--color-border)]">
                        <div className="min-w-0">
                          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase block">
                            Amount
                          </span>
                          <span className="text-[11px] font-semibold text-[var(--color-text-primary)] truncate block font-mono">
                            {disp.amount}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase block">
                            Proceeds
                          </span>
                          <span className="text-[11px] font-semibold text-[var(--color-text-primary)] truncate block">
                            {formatPriceUsd(disp.proceeds)}
                          </span>
                        </div>
                        <div className="text-right min-w-0">
                          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase block">
                            Realized PnL
                          </span>
                          <span className={`text-[11px] font-bold truncate block ${pnlColor}`}>
                            {disp.pnl ? formatUsd(disp.pnl, true) : '-'}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div
                className="overflow-x-auto overflow-y-hidden mt-1 -mx-4 sm:mx-0"
                style={{ height: Math.min(360, Math.max(88, reversedDisposals.length * 48)) }}
              >
                <div className="min-w-[500px] h-full">
                  <AutoSizer
                    renderProp={({ height, width }) => (
                      <List
                        height={height || 0}
                        width={width || 0}
                        itemCount={reversedDisposals.length}
                        itemSize={48}
                        itemData={reversedDisposals}
                      >
                        {({ index, style, data }: any) => {
                          const disp = data[index];
                          const pnlColor = getSignedTone(disp.pnl || 0);
                          return (
                            <div
                              style={style}
                              className="flex items-center group hover:bg-[var(--color-bg-tertiary)]/50 transition-colors border-b border-[var(--color-border)] px-4 sm:px-0 tabular-nums"
                            >
                              <div className="w-[20%] text-[11px] sm:text-xs text-[var(--color-text-secondary)] whitespace-nowrap truncate pr-2">
                                {disp.date}
                              </div>
                              <div className="w-[20%] text-[11px] sm:text-xs font-bold text-[var(--color-text-primary)] whitespace-nowrap truncate pr-2 flex items-center gap-1.5">
                                <StellarAssetBadge
                                  asset={disp.asset}
                                  className="w-4 h-4 rounded-full"
                                />
                                {disp.asset}
                              </div>
                              <div className="w-[20%] text-[11px] sm:text-xs font-medium text-[var(--color-text-primary)] whitespace-nowrap truncate pr-2 font-mono">
                                {disp.amount}
                              </div>
                              <div className="w-[20%] text-[11px] sm:text-xs font-medium text-[var(--color-text-primary)] whitespace-nowrap truncate pr-2">
                                {formatPriceUsd(disp.proceeds)}
                              </div>
                              <div
                                className={`w-[20%] text-[11px] sm:text-xs font-bold text-right whitespace-nowrap truncate ${pnlColor}`}
                              >
                                {disp.pnl ? formatUsd(disp.pnl, true) : '-'}
                              </div>
                            </div>
                          );
                        }}
                      </List>
                    )}
                  />
                </div>
              </div>
            )
          ) : (
            <div className="py-10 flex flex-col items-center justify-center text-center">
              <span className="text-xs text-[var(--color-text-secondary)] font-medium">
                No disposal events recorded for this timeframe
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );

  const netWorthSection = (
    <div className="rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)] p-4 sm:p-5 flex flex-col justify-between">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Tooltip
              content={
                isViewingPublicAddress
                  ? 'Combined value of tracked positions.'
                  : 'Total value of all assets combined with net PnL impact.'
              }
              position="top"
              unstyled
            >
              <Info className="w-3.5 h-3.5 text-muted hover:text-[var(--color-text-primary)] transition-colors" />
            </Tooltip>
            <span className="text-xs font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
              {isViewingPublicAddress ? 'Tracked Portfolio Value' : 'Total Net Worth'}
            </span>
          </div>
          <span
            className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border tabular-nums ${
              safePnlData.totalPnL >= 0
                ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
                : 'bg-rose-500/10 text-rose-500 border-rose-500/20'
            }`}
          >
            {formatUsd(safePnlData.totalPnL, true)} Net PnL
          </span>
        </div>
        <div className="mt-3.5 sm:mt-5">
          <div className="flex items-baseline gap-1.5 tabular-nums">
            <span className="text-3xl sm:text-4xl font-black text-[var(--color-text-primary)] tracking-tight">
              $
              {displayNetWorth.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
            <span className="text-xs sm:text-sm text-brand-primary font-bold">USD</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 mt-4 pt-3 border-t border-[var(--color-border)] tabular-nums">
          <div className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[10px] font-medium text-[var(--color-text-secondary)]">
            <span>Realized:</span>
            <span className={`font-bold ${getSignedTone(safePnlData.totalRealized)}`}>
              {formatUsd(safePnlData.totalRealized, safePnlData.totalRealized !== 0)}
            </span>
          </div>
          <div className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[10px] font-medium text-[var(--color-text-secondary)]">
            <span>Unrealized:</span>
            <span className={`font-bold ${getSignedTone(safePnlData.totalUnrealized)}`}>
              {formatUsd(safePnlData.totalUnrealized, safePnlData.totalUnrealized !== 0)}
            </span>
          </div>
          <div className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[10px] font-medium text-[var(--color-text-secondary)]">
            <span>Win Rate:</span>
            <span className="font-bold text-purple-400">{safePnlData.winRate}%</span>
          </div>
          {safePnlData.defiPositions.length > 0 && (
            <div className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[10px] font-medium text-emerald-500">
              <span>DeFi Vaults:</span>
              <span className="font-bold">{formatUsd(totalDefiValue)}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  const tradeOutcomeAnalysisSection = (
    <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-2xl p-4 sm:p-5 flex flex-col justify-center h-full">
      <div className="flex items-center gap-4 sm:gap-5">
        <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
          <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
            <path
              className="text-[var(--color-border)]"
              strokeWidth="3"
              stroke="currentColor"
              fill="none"
              d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
            />
            <path
              className="text-purple-500"
              strokeWidth="3"
              strokeDasharray={`${safePnlData.winRate}, 100`}
              strokeLinecap="round"
              stroke="currentColor"
              fill="none"
              d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
            />
          </svg>
          <div className="absolute flex flex-col items-center justify-center tabular-nums">
            <span className="text-xl font-black text-[var(--color-text-primary)]">
              {safePnlData.winRate}%
            </span>
            <span className="text-[8px] font-bold text-[var(--color-text-secondary)] uppercase mt-0.5">
              Win Rate
            </span>
          </div>
        </div>
        <div className="flex flex-col min-w-0 flex-1">
          <h3 className="text-xs font-black text-purple-400 uppercase tracking-widest mb-1.5 flex items-center gap-1.5">
            <Tooltip
              content="Breakdown of win rate, best/worst trades, and total transactions."
              position="top"
              unstyled
            >
              <Info className="w-3.5 h-3.5 text-purple-400/70 hover:text-purple-400 transition-colors" />
            </Tooltip>
            Trade Outcome Analysis
          </h3>
          <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed tabular-nums">
            Out of{' '}
            <strong className="text-[var(--color-text-primary)]">{safePnlData.tradeCount}</strong>{' '}
            trades, win rate is{' '}
            <strong className="text-[var(--color-text-primary)]">{safePnlData.winRate}%</strong>.
            Disposals:{' '}
            <strong className="text-[var(--color-text-primary)]">
              {safePnlData.disposalCount}
            </strong>
            .
          </p>
          {safePnlData.disposalCount === 0 && (
            <p className="text-[10px] text-[var(--color-text-secondary)]/80 mt-1">
              Win rate updates once you sell or close a position.
            </p>
          )}
          <div className="mt-3.5 pt-3.5 border-t border-[var(--color-border)] grid grid-cols-2 gap-3 tabular-nums">
            <div>
              <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider block mb-1">
                Best Trade
              </span>
              <span className="text-xs font-bold text-emerald-500">
                {safePnlData.bestTrade?.pnl ? formatUsd(safePnlData.bestTrade.pnl, true) : '$0.00'}
              </span>
              <span className="text-[10px] text-[var(--color-text-secondary)] flex items-center gap-1.5 mt-1">
                {safePnlData.bestTrade?.asset ? (
                  <>
                    <StellarAssetBadge
                      asset={safePnlData.bestTrade.asset}
                      className="w-3.5 h-3.5 rounded-full"
                    />
                    {safePnlData.bestTrade.asset}
                  </>
                ) : (
                  <span>None</span>
                )}
              </span>
            </div>
            <div>
              <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider block mb-1">
                Worst Trade
              </span>
              <span className="text-xs font-bold text-rose-500">
                {safePnlData.worstTrade?.pnl ? formatUsd(safePnlData.worstTrade.pnl) : '$0.00'}
              </span>
              <span className="text-[10px] text-[var(--color-text-secondary)] flex items-center gap-1.5 mt-1">
                {safePnlData.worstTrade?.asset ? (
                  <>
                    <StellarAssetBadge
                      asset={safePnlData.worstTrade.asset}
                      className="w-3.5 h-3.5 rounded-full"
                    />
                    {safePnlData.worstTrade.asset}
                  </>
                ) : (
                  <span>None</span>
                )}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  const tradingTimelineSection = (
    <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-2xl p-4 sm:p-5 flex flex-col justify-between h-full">
      <div className="flex items-center justify-start mb-4">
        <h3 className="text-xs font-black text-purple-400 uppercase tracking-widest flex items-center gap-1.5">
          <Tooltip
            content="Overview of your trading activity span and active days."
            position="top"
            unstyled
          >
            <Info className="w-3.5 h-3.5 text-purple-400/70 hover:text-purple-400 transition-colors" />
          </Tooltip>
          <Calendar className="w-3.5 h-3.5" />
          Trading Timeline
        </h3>
      </div>

      <div className="relative pl-4 mb-5 border-l-2 border-[var(--color-border)] ml-2 space-y-4">
        <div className="relative">
          <div className="absolute -left-[23px] top-1 w-3 h-3 bg-[var(--color-bg-secondary)] rounded-full border-2 border-purple-500" />
          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider block mb-0.5">
            First Trade
          </span>
          <span className="text-xs font-bold text-[var(--color-text-primary)] tabular-nums">
            {safePnlData.firstTradeDate
              ? new Date(safePnlData.firstTradeDate).toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })
              : 'None'}
          </span>
        </div>
        <div className="relative">
          <div className="absolute -left-[23px] top-1 w-3 h-3 bg-purple-400 rounded-full border-2 border-purple-600" />
          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider block mb-0.5">
            Last Trade
          </span>
          <span className="text-xs font-bold text-[var(--color-text-primary)] tabular-nums">
            {safePnlData.lastTradeDate
              ? new Date(safePnlData.lastTradeDate).toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })
              : 'None'}
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between pt-3 border-t border-[var(--color-border)] tabular-nums">
        <div className="text-[11px] text-[var(--color-text-secondary)]">
          Active Days:{' '}
          <strong className="text-[var(--color-text-primary)]">{safePnlData.activeDays}</strong>
        </div>
        <div className="text-[11px] text-[var(--color-text-secondary)]">
          Most Traded:{' '}
          <strong className="text-[var(--color-text-primary)]">
            {safePnlData.mostTradedAsset}
          </strong>
        </div>
      </div>
    </div>
  );

  const assetAllocationSection = (
    <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-2xl p-4 sm:p-5 flex flex-col">
      <div className="flex items-center justify-between gap-2 mb-1">
        <div className="flex items-center justify-start gap-1.5">
          <Tooltip
            content="Visual breakdown of assets contributing to your total PnL."
            position="top"
            unstyled
          >
            <Info className="w-3.5 h-3.5 text-muted hover:text-[var(--color-text-primary)] transition-colors" />
          </Tooltip>
          <h3 className="text-sm font-bold text-[var(--color-text-primary)] tracking-tight">
            PnL Distribution
          </h3>
        </div>
        {topAssets.length > 5 && (
          <button
            type="button"
            onClick={() => setShowAllPnlAssets(v => !v)}
            className="text-[11px] font-bold text-brand-primary hover:underline cursor-pointer"
          >
            {showAllPnlAssets ? 'Show top 5' : `Show all (${topAssets.length})`}
          </button>
        )}
      </div>
      <p className="text-[11px] text-[var(--color-text-secondary)] font-medium mb-4">
        Top assets by total PnL impact
      </p>

      <div className="flex flex-col gap-3.5">
        {topAssets.length > 0 ? (
          (showAllPnlAssets ? topAssets : topAssets.slice(0, 5)).map((asset: any) => {
            const pct = Math.min(
              100,
              Math.max(0, (Math.abs(asset.totalAssetPnl) / totalAbsPnl) * 100)
            );
            const isPositive = asset.totalAssetPnl >= 0;
            const barClass = isPositive ? 'bg-emerald-500' : 'bg-rose-500';
            return (
              <div key={`${asset.asset}-${asset.issuer || ''}`} className="flex flex-col gap-1.5">
                <div className="flex justify-between items-center text-xs gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <StellarAssetBadge
                      asset={asset.asset}
                      issuer={asset.issuer}
                      className="w-4 h-4 rounded-full"
                    />
                    <span className="font-bold text-[var(--color-text-primary)] truncate">
                      {asset.asset}
                    </span>
                    {asset.category === 'defi' && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-500 text-[9px] font-bold uppercase shrink-0">
                        DeFi
                      </span>
                    )}
                    {asset.label && (
                      <span className="text-[10px] text-[var(--color-text-secondary)] truncate hidden sm:inline">
                        · {asset.label}
                      </span>
                    )}
                  </div>
                  <span
                    className={`font-bold shrink-0 tabular-nums ${
                      isPositive ? 'text-emerald-500' : 'text-rose-500'
                    }`}
                  >
                    {formatUsd(asset.totalAssetPnl, true)}
                  </span>
                </div>
                <div className="w-full h-2 bg-[var(--color-bg-tertiary)] rounded-full overflow-hidden border border-[var(--color-border)]">
                  <div
                    className={`h-full ${barClass} rounded-full transition-all duration-700`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })
        ) : (
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between items-center text-xs tabular-nums">
              <span className="font-bold text-[var(--color-text-primary)] flex items-center gap-1.5">
                <StellarAssetBadge asset="XLM" className="w-4 h-4 rounded-full" />
                XLM
              </span>
              <span className="font-medium text-[var(--color-text-secondary)]">$0.00 (0.0%)</span>
            </div>
            <div className="w-full h-2 bg-[var(--color-bg-tertiary)] rounded-full overflow-hidden border border-[var(--color-border)]">
              <div className="h-full bg-slate-500/20 rounded-full" style={{ width: '0%' }} />
            </div>
          </div>
        )}
      </div>
    </div>
  );

  const detailedMetricsSection = (
    <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-2xl p-4 sm:p-5">
      <div className="flex items-center justify-start mb-4 gap-1.5">
        <Tooltip
          content="Key performance indicators including realized and unrealized gains."
          position="top"
          unstyled
        >
          <Info className="w-3.5 h-3.5 text-muted hover:text-[var(--color-text-primary)] transition-colors" />
        </Tooltip>
        <h3 className="text-sm font-bold text-[var(--color-text-primary)] tracking-tight">
          Performance Metrics
        </h3>
      </div>
      <div className="flex flex-col gap-3 tabular-nums">
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: 'Total PnL', value: safePnlData.totalPnL },
            { label: 'Unrealized', value: safePnlData.totalUnrealized },
            { label: 'Realized', value: safePnlData.totalRealized },
          ].map((metric, idx) => (
            <div
              key={metric.label}
              className={`flex flex-col ${idx === 2 ? 'text-right sm:text-left' : ''}`}
            >
              <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider mb-0.5">
                {metric.label}
              </span>
              <span
                className={`text-xs sm:text-sm font-bold ${getSignedTone(Number(metric.value))}`}
              >
                {formatUsd(Number(metric.value), Number(metric.value) !== 0)}
              </span>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[var(--color-border)]/60">
          <div className="flex flex-col">
            <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider mb-0.5">
              USDC Spent
            </span>
            <span className="text-xs sm:text-sm font-bold text-[var(--color-text-primary)]">
              {formatUsd(Number(safePnlData.usdcSpent))}
            </span>
          </div>
          <div className="flex flex-col">
            <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider mb-0.5">
              USDC Received
            </span>
            <span className="text-xs sm:text-sm font-bold text-[var(--color-text-primary)]">
              {formatUsd(Number(safePnlData.usdcReceived))}
            </span>
          </div>
          <div className="flex flex-col text-right sm:text-left">
            <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider mb-0.5">
              Net USDC Flow
            </span>
            <span
              className={`text-xs sm:text-sm font-bold ${getSignedTone(Number(safePnlData.netUSDCFlow))}`}
            >
              {formatUsd(Number(safePnlData.netUSDCFlow), Number(safePnlData.netUSDCFlow) !== 0)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );

  const portfolioDiagnosticsSection = (
    <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-2xl p-4 sm:p-5 flex flex-col gap-3.5">
      <div className="flex items-center justify-start gap-1.5">
        <Tooltip
          content="Automated checks for low liquidity, estimated cost basis, and data health."
          position="top"
          unstyled
        >
          <Info className="w-3.5 h-3.5 text-muted hover:text-[var(--color-text-primary)] transition-colors" />
        </Tooltip>
        <h3 className="text-sm font-bold text-[var(--color-text-primary)] tracking-tight">
          Portfolio Diagnostics
        </h3>
      </div>

      {safePnlData.lowLiquidityAssets.length > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-3">
          <div className="flex items-center gap-2 mb-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span className="text-xs font-bold text-amber-500">Low Liquidity Warning</span>
          </div>
          <p className="text-[10px] text-amber-500/80 mb-2">
            The following assets have very low trading volume. Values may be inaccurate.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {safePnlData.lowLiquidityAssets.map((asset: any, idx: number) => (
              <span
                key={idx}
                className="bg-amber-500/20 text-amber-600 dark:text-amber-400 text-[10px] px-2 py-0.5 rounded-md font-bold"
              >
                {asset.asset}
              </span>
            ))}
          </div>
        </div>
      )}

      {Object.keys(safePnlData.autoCostBasis).length > 0 && (
        <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-3">
          <div className="flex items-center gap-2 mb-1.5">
            <Info className="w-3.5 h-3.5 text-blue-500 shrink-0" />
            <span className="text-xs font-bold text-blue-500">Auto Cost Basis</span>
          </div>
          <p className="text-[10px] text-blue-500/80 mb-1.5">
            Cost basis was auto-estimated for some assets due to missing historical data.
          </p>
          <div className="text-[10px] text-blue-500 font-semibold">
            {Object.keys(safePnlData.autoCostBasis).length} assets estimated
          </div>
        </div>
      )}

      {safePnlData.lowLiquidityAssets.length === 0 &&
        Object.keys(safePnlData.autoCostBasis).length === 0 && (
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-500/5 border border-emerald-500/15 text-[11px] text-emerald-500 font-medium">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>All diagnostics healthy (0 anomalies)</span>
          </div>
        )}

      <div className="grid grid-cols-2 gap-2 pt-3 border-t border-[var(--color-border)] tabular-nums">
        <div className="flex flex-col">
          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider mb-0.5">
            Raw Tx Count
          </span>
          <span className="text-xs font-bold text-[var(--color-text-primary)]">
            {safePnlData.rawCount}
          </span>
        </div>
        <div className="flex flex-col">
          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider mb-0.5">
            Collapsed Trades
          </span>
          <span className="text-xs font-bold text-[var(--color-text-primary)]">
            {safePnlData.collapsedCount}
          </span>
        </div>
      </div>
    </div>
  );

  const assetsList = (
    <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] flex flex-col h-[440px] sm:h-[460px] overflow-hidden">
      <div className="p-4 sm:p-5 border-b border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/50 shrink-0">
        <h3 className="text-base font-bold text-[var(--color-text-primary)] tracking-tight">
          Your Assets
        </h3>
        <p className="text-[11px] text-[var(--color-text-secondary)] mt-0.5 font-medium">
          Trusted network assets
        </p>
      </div>
      <div className="flex-1 relative overflow-y-auto">
        <UnifiedAssets
          userAddress={stellarAddress}
          onAssetClick={handleAssetClick}
          onlyTrusted={true}
        />
      </div>
    </div>
  );

  const desktopKpiStrip = (
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5 w-full tabular-nums">
      <div className="rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)] p-4 flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
            {isViewingPublicAddress ? 'Tracked Value' : 'Net Worth'}
          </span>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
              safePnlData.totalPnL >= 0
                ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
                : 'bg-rose-500/10 text-rose-500 border-rose-500/20'
            }`}
          >
            {formatUsd(safePnlData.totalPnL, true)}
          </span>
        </div>
        <div className="flex items-baseline gap-1.5">
          <span className="text-2xl font-black text-[var(--color-text-primary)] tracking-tight">
            $
            {displayNetWorth.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </span>
          <span className="text-[11px] font-bold text-brand-primary">USD</span>
        </div>
        <div className="flex items-center gap-3 mt-2.5 pt-2.5 border-t border-[var(--color-border)] text-[10px] text-[var(--color-text-secondary)]">
          <span>
            Realized:{' '}
            <strong className={getSignedTone(safePnlData.totalRealized)}>
              {formatUsd(safePnlData.totalRealized, safePnlData.totalRealized !== 0)}
            </strong>
          </span>
          <span>
            Unrealized:{' '}
            <strong className={getSignedTone(safePnlData.totalUnrealized)}>
              {formatUsd(safePnlData.totalUnrealized, safePnlData.totalUnrealized !== 0)}
            </strong>
          </span>
        </div>
      </div>

      <div className="rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)] p-4 flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
            Total PnL
          </span>
          <span className="text-[10px] font-semibold text-[var(--color-text-secondary)] uppercase">
            {stellarTimeframe === 'custom' ? 'Custom' : stellarTimeframe.toUpperCase()}
          </span>
        </div>
        <div
          className={`text-2xl font-black tracking-tight ${getSignedTone(safePnlData.totalPnL)}`}
        >
          {formatUsd(safePnlData.totalPnL, safePnlData.totalPnL !== 0)}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2.5 pt-2.5 border-t border-[var(--color-border)] text-[10px] text-[var(--color-text-secondary)]">
          <span>
            Spent:{' '}
            <strong className="text-[var(--color-text-primary)]">
              {formatUsd(safePnlData.usdcSpent)}
            </strong>
          </span>
          <span>
            Received:{' '}
            <strong className="text-[var(--color-text-primary)]">
              {formatUsd(safePnlData.usdcReceived)}
            </strong>
          </span>
          <span>
            Net Flow:{' '}
            <strong className={getSignedTone(safePnlData.netUSDCFlow)}>
              {formatUsd(safePnlData.netUSDCFlow, safePnlData.netUSDCFlow !== 0)}
            </strong>
          </span>
        </div>
      </div>

      <div className="rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)] p-4 flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
            {safePnlData.defiPositions.length > 0 ? 'DeFi Vaults' : 'Open Positions'}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-[10px] font-bold text-emerald-500">
            {safePnlData.defiPositions.length > 0
              ? `${safePnlData.defiPositions.length} Active`
              : `${safePnlData.positions.length} Open`}
          </span>
        </div>
        <div className="text-2xl font-black text-[var(--color-text-primary)] tracking-tight">
          {safePnlData.defiPositions.length > 0
            ? formatUsd(totalDefiValue)
            : formatUsd(openPositionsTotalValue)}
        </div>
        <div className="flex items-center gap-3 mt-2.5 pt-2.5 border-t border-[var(--color-border)] text-[10px] text-[var(--color-text-secondary)]">
          <span>
            Yield:{' '}
            <strong className={getSignedTone(totalDefiPnl)}>
              {formatUsd(totalDefiPnl, totalDefiPnl !== 0)}
            </strong>
          </span>
          <span>
            Assets:{' '}
            <strong className="text-[var(--color-text-primary)]">
              {safePnlData.positions.length}
            </strong>
          </span>
        </div>
      </div>

      <div className="rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)] p-4 flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
            Execution & Win Rate
          </span>
          <span className="px-2 py-0.5 rounded-full bg-purple-500/10 border border-purple-500/20 text-[10px] font-bold text-purple-400">
            {safePnlData.activeDays}d Active
          </span>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="text-2xl font-black text-[var(--color-text-primary)] tracking-tight">
            {safePnlData.winRate}%
          </span>
          <span className="text-xs font-semibold text-[var(--color-text-secondary)]">Win Rate</span>
        </div>
        <div className="flex items-center gap-3 mt-2.5 pt-2.5 border-t border-[var(--color-border)] text-[10px] text-[var(--color-text-secondary)]">
          <span>
            Trades:{' '}
            <strong className="text-[var(--color-text-primary)]">{safePnlData.tradeCount}</strong>
          </span>
          <span>
            Disposals:{' '}
            <strong className="text-[var(--color-text-primary)]">
              {safePnlData.disposalCount}
            </strong>
          </span>
        </div>
      </div>
    </div>
  );

  const mobileAppHeader = (
    <div className="flex flex-col gap-2.5 w-full bg-[var(--color-bg-secondary)] border border-[var(--color-border)] p-3.5 rounded-2xl">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-black text-[var(--color-text-primary)] tracking-tight">
          Stellar Portfolio
        </h2>
        {stellarPnlData && (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-[9px] font-bold text-emerald-500 uppercase tracking-wider shrink-0">
            <span className="relative flex h-1.5 w-1.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500" />
            </span>
            Fresh: {stellarPnlData?.freshnessTime || '15 mins'}
          </span>
        )}
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {stellarAddress && (
            <button
              type="button"
              onClick={() => handleCopyText(stellarAddress, 'mobile-addr')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[10px] font-mono text-[var(--color-text-secondary)] cursor-pointer"
            >
              <span>{shortenAddress(stellarAddress)}</span>
              {copiedId === 'mobile-addr' ? (
                <Check className="w-2.5 h-2.5 text-emerald-500" />
              ) : (
                <Copy className="w-2.5 h-2.5" />
              )}
            </button>
          )}
          {isViewingPublicAddress && (
            <span className="px-1.5 py-0.5 rounded bg-blue-500/10 border border-blue-500/20 text-blue-400 font-bold text-[9px]">
              Public
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowMobileFilters(v => !v)}
            aria-label="Toggle filters"
            title="Filters"
            className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
              showMobileFilters
                ? 'bg-brand text-white border-brand'
                : 'bg-[var(--color-bg-tertiary)] border-[var(--color-border)] text-[var(--color-text-secondary)]'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRefreshTick(t => t + 1)}
            disabled={loadingStellarPnl}
            aria-label="Refresh PnL"
            className="w-8 h-8 rounded-lg bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] flex items-center justify-center text-[var(--color-text-secondary)] disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStellarPnl ? 'animate-spin' : ''}`} />
          </button>
          {!stellarPnlError && (
            <button
              type="button"
              onClick={() => setIsShareModalOpen(true)}
              disabled={loadingStellarPnl}
              aria-label="Share PnL"
              className="w-8 h-8 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 disabled:opacity-50 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="flex bg-[var(--color-bg-tertiary)] p-0.5 rounded-lg border border-[var(--color-border)] flex-1">
          {TIMEFRAME_BUTTONS.map(tf => (
            <button
              key={tf.id}
              type="button"
              onClick={() => {
                setStellarTimeframe(tf.id);
                setFromDate('');
                setToDate('');
              }}
              disabled={loadingStellarPnl}
              className={`flex-1 py-1.5 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                stellarTimeframe === tf.id
                  ? 'bg-brand text-white'
                  : 'text-[var(--color-text-secondary)]'
              }`}
            >
              {tf.label}
            </button>
          ))}
        </div>
        {!stellarPnlError && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleOpenCostBasis}
              disabled={loadingCostBasisDetails || loadingStellarPnl}
              className="px-2.5 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 text-[11px] font-bold cursor-pointer"
            >
              Basis
            </button>
            <button
              type="button"
              onClick={handleExportReport}
              disabled={loadingCostBasisDetails || loadingStellarPnl}
              className="px-2.5 h-8 rounded-lg bg-purple-500/10 border border-purple-500/20 text-purple-400 text-[11px] font-bold cursor-pointer"
            >
              Excel
            </button>
          </div>
        )}
      </div>

      {showMobileFilters && (
        <div className="flex flex-col gap-2 pt-2 border-t border-[var(--color-border)]">
          <form
            onSubmit={e => {
              e.preventDefault();
              const val = new FormData(e.currentTarget).get('address') as string;
              if (val !== null) handleSetManualAddress(val.trim());
            }}
            className="relative flex items-center w-full"
          >
            <input
              key={manualAddress}
              name="address"
              type="text"
              disabled={loadingStellarPnl}
              defaultValue={manualAddress || ''}
              placeholder="Track any Stellar address (G...)"
              className="w-full bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded-xl py-2 px-3 text-xs text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] focus:outline-none focus:border-brand-primary/60 font-mono"
            />
            {manualAddress && (
              <button
                type="button"
                onClick={() => handleSetManualAddress('')}
                className="absolute right-2.5 text-[10px] font-bold text-rose-400 cursor-pointer"
              >
                Clear
              </button>
            )}
          </form>
          <div className="grid grid-cols-2 gap-2">
            <CustomDatePicker
              label="From"
              value={fromDate}
              onChange={val => {
                setFromDate(val);
                setStellarTimeframe('custom');
              }}
              onClear={() => {
                setFromDate('');
                if (!toDate) setStellarTimeframe('1w');
              }}
              disabled={loadingStellarPnl}
              max={toDate || todayIso}
            />
            <CustomDatePicker
              label="To"
              value={toDate}
              onChange={val => {
                setToDate(val);
                setStellarTimeframe('custom');
              }}
              onClear={() => {
                setToDate('');
                if (!fromDate) setStellarTimeframe('1w');
              }}
              disabled={loadingStellarPnl}
              min={fromDate || undefined}
              max={todayIso}
            />
          </div>
        </div>
      )}
    </div>
  );

  if (loadingStellarPnl) {
    return (
      <div className="relative flex flex-col gap-4 lg:gap-5 w-full max-w-[1600px] mx-auto pb-24 pt-2 sm:pt-4 px-3 sm:px-4 lg:px-6 min-h-screen font-sans">
        {isMobile ? mobileAppHeader : headerControls}

        <div className="absolute inset-0 top-40 z-10 flex flex-col items-center justify-start pointer-events-none mt-16">
          <div className="flex flex-col items-center text-center">
            <div className="w-12 h-12 relative mb-5">
              <div className="absolute inset-0 border-4 border-[var(--color-border)] rounded-full" />
              <div className="absolute inset-0 border-4 border-brand-primary border-t-transparent rounded-full animate-spin" />
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-[var(--color-text-primary)] mb-2 tracking-tight">
              Analyzing Portfolio...
            </h2>
            <p className="text-[var(--color-text-secondary)] font-medium max-w-[320px] text-sm leading-relaxed">
              Collecting Stellar trade history and calculating PnL metrics. This may take a moment.
            </p>
          </div>
        </div>

        <div className="flex flex-col xl:flex-row gap-5 w-full opacity-30 animate-pulse pointer-events-none blur-[2px] select-none">
          <div className="w-full xl:w-8/12 flex flex-col gap-5">
            <div className="h-[400px] bg-[var(--color-bg-secondary)] rounded-2xl border border-[var(--color-border)]" />
            <div className="h-[300px] bg-[var(--color-bg-secondary)] rounded-2xl border border-[var(--color-border)]" />
          </div>
          <div className="w-full xl:w-4/12 flex flex-col gap-5">
            <div className="h-[160px] bg-[var(--color-bg-secondary)] rounded-2xl border border-[var(--color-border)]" />
            <div className="h-[220px] bg-[var(--color-bg-secondary)] rounded-2xl border border-[var(--color-border)]" />
            <div className="h-[400px] bg-[var(--color-bg-secondary)] rounded-2xl border border-[var(--color-border)]" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="relative flex flex-col gap-4 lg:gap-5 w-full max-w-[1600px] mx-auto pb-24 pt-2 sm:pt-4 px-3 sm:px-4 lg:px-6 min-h-screen font-sans">
        {isMobile ? mobileAppHeader : headerControls}

        {stellarPnlError && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs font-semibold">
            <div className="flex items-center gap-2.5 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="break-words">{stellarPnlError}</span>
            </div>
            <button
              type="button"
              onClick={() => setRefreshTick(t => t + 1)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-400 text-[11px] font-bold transition-colors cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              Retry
            </button>
          </div>
        )}

        {isMobile ? (
          <div className="flex flex-col gap-3.5 w-full">
            {netWorthSection}

            <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--color-bg-secondary)]/95 backdrop-blur-md border border-[var(--color-border)] sticky top-2 z-20">
              {(
                [
                  { id: 'overview', label: 'Overview' },
                  {
                    id: 'positions',
                    label: `Holdings${safePnlData.positions.length || safePnlData.defiPositions.length ? ` (${safePnlData.positions.length || safePnlData.defiPositions.length})` : ''}`,
                  },
                  {
                    id: 'trades',
                    label: `Trades${reversedTrades.length > 0 ? ` (${reversedTrades.length})` : ''}`,
                  },
                  { id: 'assets', label: 'Assets' },
                ] as const
              ).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMobileTab(tab.id)}
                  className={`py-2 px-1.5 rounded-lg text-[11px] font-bold transition-all truncate cursor-pointer ${
                    mobileTab === tab.id
                      ? 'bg-brand text-white'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {mobileTab === 'overview' && (
              <>
                {chartSection}
                {defiPositionsSection}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 w-full">
                  {tradeOutcomeAnalysisSection}
                  {tradingTimelineSection}
                </div>
                {assetAllocationSection}
                {detailedMetricsSection}
                {portfolioDiagnosticsSection}
              </>
            )}

            {mobileTab === 'positions' && (
              <>
                {defiPositionsSection}
                {tablesSection}
              </>
            )}

            {mobileTab === 'trades' && (
              <>
                {tablesSection}
                {tradeOutcomeAnalysisSection}
                {tradingTimelineSection}
              </>
            )}

            {mobileTab === 'assets' && assetsList}
          </div>
        ) : (
          <div className="flex flex-col gap-4 w-full">
            {desktopKpiStrip}

            <div className="flex flex-row items-start gap-4 w-full">
              <div className="w-2/3 xl:w-8/12 flex flex-col gap-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full">
                  {tradeOutcomeAnalysisSection}
                  {tradingTimelineSection}
                </div>
                {chartSection}
                {defiPositionsSection}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)]">
                    {(
                      [
                        { id: 'all', label: 'All Activity' },
                        {
                          id: 'positions',
                          label: `Open Positions (${safePnlData.positions.length})`,
                        },
                        { id: 'trades', label: `Trades (${reversedTrades.length})` },
                        { id: 'disposals', label: `Disposals (${reversedDisposals.length})` },
                      ] as const
                    ).map(tab => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setDesktopActivityTab(tab.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          desktopActivityTab === tab.id
                            ? 'bg-brand text-white'
                            : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
                {tablesSection}
              </div>

              <div className="w-1/3 xl:w-4/12 flex flex-col gap-4 xl:sticky xl:top-4">
                {assetAllocationSection}
                {portfolioDiagnosticsSection}
                {assetsList}
              </div>
            </div>
          </div>
        )}
      </div>

      <StellarCostBasisModal
        isOpen={isCostBasisModalOpen}
        onClose={() => setIsCostBasisModalOpen(false)}
        stellarCostBasis={stellarCostBasis}
        stellarPnlData={stellarDetailedData}
        handleCostBasisChange={handleCostBasisChange}
        handleClearAllCostBasis={handleClearAllCostBasis}
        handleExportReport={() => {
          setIsCostBasisModalOpen(false);
          setIsExportModalOpen(true);
          handleStartExport(
            stellarTimeframe,
            fromDate,
            toDate,
            isDateRangeActive,
            stellarDetailedData
          );
        }}
        isExporting={exportStep > 0 && exportStep < 4}
      />

      <ExportProgressModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        exportType="stellar"
        defaultTimeframe={stellarTimeframe}
        defaultFromDate={fromDate}
        defaultToDate={toDate}
        onStartExport={handleStartExport}
        currentStep={exportStep}
        error={exportError}
        onRetry={() =>
          handleStartExport(exportTimeframe, exportFromDate, exportToDate, exportIsCustom)
        }
      />

      <StellarSharePnlModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        address={stellarAddress}
        totalPnL={stellarPnlData?.totalRealized ?? stellarPnlData?.totalPnL ?? 0}
        winRate={stellarPnlData?.winRate ?? 0}
        bestTrade={stellarPnlData?.bestTrade}
        tradeCount={
          stellarPnlData?.tradeCount ??
          stellarPnlData?.collapsedCount ??
          stellarPnlData?.trades?.length ??
          0
        }
        timeframe={
          stellarTimeframe === 'custom' ? `${fromDate || ''} - ${toDate || ''}` : stellarTimeframe
        }
      />
    </>
  );
};

export default StellarPortfolioUI;
