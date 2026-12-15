import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Download,
  Info,
  Layers,
  RefreshCw,
  Search,
  Share2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AutoSizer } from 'react-virtualized-auto-sizer';
import { FixedSizeList as List } from 'react-window';

import { Tooltip } from '@/components/common/Tooltip';
import { StellarCostBasisModal } from '@/components/modals/StellarCostBasisModal';
import { ExportProgressModal } from '@/pages/profile/components/ExportProgressModal';
import { type StellarPnlMethod, fetchStellarPnl } from '@/service/apiService';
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

const FormattedUsd: React.FC<{
  value: number | undefined | null;
  signed?: boolean;
  className?: string;
}> = ({ value, signed = false, className = '' }) => {
  const full = formatUsd(value, signed);
  const dotIdx = full.indexOf('.');
  if (dotIdx === -1) {
    return (
      <span title={full} className={`tabular-nums whitespace-nowrap ${className}`}>
        {full}
      </span>
    );
  }
  const decimals = full.slice(dotIdx + 1);
  const abs = Math.abs(Number(value || 0));
  const keepCount = abs > 0 && abs < 0.01 ? 4 : 2;
  if (decimals.length <= keepCount) {
    return (
      <span title={full} className={`tabular-nums whitespace-nowrap ${className}`}>
        {full}
      </span>
    );
  }
  const primary = full.slice(0, dotIdx + 1 + keepCount);
  const trailing = decimals.slice(keepCount);
  return (
    <span title={full} className={`tabular-nums whitespace-nowrap ${className}`}>
      {primary}
      <span className="opacity-55">{trailing}</span>
    </span>
  );
};

const formatDatePill = (dateStr: string): string => {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
};

const formatRangePillLabel = (
  timeframe: TimeframeOption,
  fromDate: string,
  toDate: string
): string => {
  if (timeframe === 'custom' && (fromDate || toDate)) {
    const start = fromDate ? formatDatePill(fromDate) : '...';
    const end = toDate ? formatDatePill(toDate) : 'Today';
    const year = (toDate || fromDate).slice(0, 4);
    return `${start} – ${end}${year ? `, ${year}` : ''}`;
  }
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - (TIMEFRAME_DAYS[timeframe] ?? 7));
  const startLabel = start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const endLabel = end.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  return `${startLabel} – ${endLabel}`;
};

const StellarPortfolioUI: React.FC = () => {
  const { t } = useTranslation(['portfolio', 'common']);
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
  const [pnlMethod, setPnlMethod] = useState<StellarPnlMethod>('fifo');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [isDatePopoverOpen, setIsDatePopoverOpen] = useState(false);
  const datePopoverRef = useRef<HTMLDivElement>(null);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [mobileTab, setMobileTab] = useState<'overview' | 'positions' | 'trades' | 'assets'>(
    'overview'
  );
  const [desktopActivityTab, setDesktopActivityTab] = useState<
    'all' | 'positions' | 'trades' | 'disposals'
  >('all');
  const [showAllPnlAssets, setShowAllPnlAssets] = useState(false);

  useEffect(() => {
    if (!isDatePopoverOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (datePopoverRef.current && !datePopoverRef.current.contains(e.target as Node)) {
        setIsDatePopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isDatePopoverOpen]);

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

    fetchStellarPnl(stellarAddress, fromStr, toStr, true, pnlMethod)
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
  }, [stellarAddress, currentDateRange, refreshTick, pnlMethod]);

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
      const fullData: any = await fetchStellarPnl(stellarAddress, fromStr, toStr, true, pnlMethod);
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
    pnlMethod,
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
          fullData = (await fetchStellarPnl(
            stellarAddress,
            fromStr,
            toStr,
            true,
            pnlMethod
          )) as any;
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
    [stellarAddress, stellarCostBasis, currentDateRange, stellarPnlData, pnlMethod]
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

  const dateRangeLabel = useMemo(
    () => formatRangePillLabel(stellarTimeframe, fromDate, toDate),
    [stellarTimeframe, fromDate, toDate]
  );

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
              {t('empty.title')}
            </h2>
            <p className="text-[var(--color-text-secondary)] text-[13px] sm:text-sm leading-relaxed mb-7 max-w-md">
              {t('empty.description')}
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
                  placeholder={t('empty.placeholder')}
                  className="w-full h-full bg-[var(--color-bg-primary)] border border-[var(--color-border)] rounded-xl py-3 pl-10 pr-4 text-sm text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] focus:outline-none focus:border-brand-primary transition-colors font-mono"
                />
              </div>
              <button
                type="submit"
                className="px-6 py-3 bg-[var(--color-brand-primary)] text-white rounded-xl text-sm font-bold hover:opacity-90 transition-opacity w-full sm:w-auto flex-shrink-0 cursor-pointer"
              >
                {t('empty.trackButton')}
              </button>
            </form>

            <div className="flex items-center gap-4 my-5 w-full">
              <div className="flex-1 h-[1px] bg-[var(--color-border)]" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--color-text-secondary)]">
                {t('empty.or')}
              </span>
              <div className="flex-1 h-[1px] bg-[var(--color-border)]" />
            </div>

            <button
              type="button"
              onClick={openModal}
              className="w-full py-3 px-5 rounded-xl bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] hover:border-brand-primary/50 hover:bg-[color-mix(in_srgb,var(--color-brand-primary)_6%,transparent)] text-sm font-bold text-[var(--color-text-primary)] transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              {t('empty.connectButton')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const methodToggle = (
    <div
      className="flex items-center bg-[var(--color-bg-tertiary)] p-0.5 rounded-xl border border-[var(--color-border)] min-h-[40px] sm:min-h-0 sm:h-[36px] shrink-0"
      role="group"
      aria-label="Accounting method"
    >
      {(['fifo', 'lifo'] as const).map(m => (
        <button
          key={m}
          type="button"
          onClick={() => setPnlMethod(m)}
          disabled={loadingStellarPnl}
          className={`px-3 py-1.5 sm:py-1 rounded-lg text-xs font-semibold uppercase tracking-wide transition-colors disabled:opacity-50 cursor-pointer min-h-[34px] sm:min-h-0 ${
            pnlMethod === m
              ? 'bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)] border border-[var(--color-border)] shadow-sm'
              : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
          }`}
        >
          {m}
        </button>
      ))}
    </div>
  );

  const dateRangeTrigger = (
    <div className="relative shrink-0" ref={datePopoverRef}>
      <button
        type="button"
        onClick={() => setIsDatePopoverOpen(v => !v)}
        disabled={loadingStellarPnl}
        className={`inline-flex items-center gap-1.5 px-3 rounded-xl border text-xs font-medium transition-colors cursor-pointer min-h-[40px] sm:min-h-0 sm:h-[36px] whitespace-nowrap disabled:opacity-50 ${
          stellarTimeframe === 'custom'
            ? 'border-[var(--color-border)] bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)]'
            : 'border-[var(--color-border)] bg-[var(--color-bg-tertiary)] hover:bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)]'
        }`}
      >
        <Calendar className="w-3.5 h-3.5 text-[var(--color-text-secondary)] shrink-0" />
        <span className="tabular-nums">{dateRangeLabel}</span>
        <ChevronDown className="w-3.5 h-3.5 text-[var(--color-text-secondary)] shrink-0" />
      </button>

      {isDatePopoverOpen && (
        <div className="absolute right-0 mt-2 w-[280px] sm:w-[300px] rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)] shadow-xl p-3.5 z-50 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--color-text-primary)]">
              {t('header.customDateRange')}
            </span>
            {(fromDate || toDate) && (
              <button
                type="button"
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                  setStellarTimeframe('1w');
                  setIsDatePopoverOpen(false);
                }}
                className="text-[11px] font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] cursor-pointer"
              >
                {t('common:actions.reset')}
              </button>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <CustomDatePicker
              label={t('header.from')}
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
              label={t('header.to')}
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
          <button
            type="button"
            onClick={() => setIsDatePopoverOpen(false)}
            className="w-full py-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] hover:bg-[var(--color-bg-tertiary)] text-xs font-medium text-[var(--color-text-primary)] transition-colors cursor-pointer"
          >
            {t('common:actions.done')}
          </button>
        </div>
      )}
    </div>
  );

  const headerControls = (
    <div className="flex flex-col gap-3 w-full bg-[var(--color-bg-secondary)] border border-[var(--color-border)] p-4 sm:p-5 rounded-2xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <h2 className="text-lg sm:text-xl font-semibold text-[var(--color-text-primary)] tracking-tight">
            {t('header.title')}
          </h2>
          {stellarAddress && (
            <button
              type="button"
              onClick={() => handleCopyText(stellarAddress, 'header-addr')}
              title={t('header.copyAddress')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] hover:bg-[var(--color-bg-tertiary)] text-xs font-mono text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
            >
              <span>{shortenAddress(stellarAddress)}</span>
              {copiedId === 'header-addr' ? (
                <Check className="w-3 h-3 text-emerald-500" />
              ) : (
                <Copy className="w-3 h-3 text-[var(--color-text-secondary)]" />
              )}
            </button>
          )}
          {isViewingPublicAddress && (
            <span className="px-2 py-0.5 rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] text-[11px] font-medium text-[var(--color-text-secondary)]">
              {t('header.publicView')}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {!stellarPnlError && (
            <>
              <button
                type="button"
                onClick={handleOpenCostBasis}
                disabled={loadingCostBasisDetails || loadingStellarPnl}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] hover:bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)] transition-colors font-medium text-xs disabled:opacity-50 h-[36px] cursor-pointer"
              >
                {loadingCostBasisDetails ? (
                  <div className="w-3.5 h-3.5 border-2 border-[var(--color-text-secondary)] border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Clock className="w-3.5 h-3.5 text-[var(--color-text-secondary)]" />
                )}
                {t('header.costBasis')}
              </button>
              <button
                type="button"
                onClick={handleExportReport}
                disabled={loadingCostBasisDetails || loadingStellarPnl}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] hover:bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)] transition-colors font-medium text-xs disabled:opacity-50 h-[36px] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[var(--color-text-secondary)]" />
                {t('header.exportExcel')}
              </button>
              <button
                type="button"
                onClick={() => setIsShareModalOpen(true)}
                disabled={loadingStellarPnl}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-brand text-white hover:opacity-90 transition-opacity font-semibold text-xs disabled:opacity-50 h-[36px] cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                {t('header.sharePnl')}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--color-border)]">
        <form
          onSubmit={e => {
            e.preventDefault();
            const val = new FormData(e.currentTarget).get('address') as string;
            if (val !== null) handleSetManualAddress(val.trim());
          }}
          className="relative flex items-center flex-1 min-w-[260px] max-w-md"
        >
          <Search className="w-3.5 h-3.5 absolute left-3 text-[var(--color-text-secondary)] pointer-events-none" />
          <input
            key={manualAddress}
            name="address"
            type="text"
            disabled={loadingStellarPnl}
            defaultValue={manualAddress || ''}
            placeholder={t('header.searchPlaceholder')}
            className="w-full bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded-xl py-2 pl-9 pr-8 text-xs text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] focus:outline-none focus:border-[var(--color-border)] transition-colors disabled:opacity-50 h-[36px] font-mono"
          />
          {manualAddress && (
            <button
              type="button"
              disabled={loadingStellarPnl}
              onClick={() => handleSetManualAddress('')}
              className="absolute right-2.5 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors p-0.5 rounded-md disabled:opacity-50 cursor-pointer"
              title={t('header.clearTooltip')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </form>

        <div className="flex flex-wrap items-center gap-2">
          {methodToggle}

          <div className="flex bg-[var(--color-bg-tertiary)] p-0.5 rounded-xl border border-[var(--color-border)] h-[36px] shrink-0">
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
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer ${
                  stellarTimeframe === tf.id
                    ? 'bg-brand text-white'
                    : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          {dateRangeTrigger}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setRefreshTick(t => t + 1)}
              disabled={loadingStellarPnl}
              title={t('header.refreshTooltip')}
              className="inline-flex items-center justify-center w-[36px] h-[36px] rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] hover:bg-[var(--color-bg-tertiary)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingStellarPnl ? 'animate-spin' : ''}`} />
            </button>
            {stellarPnlData && (
              <span className="text-[11px] text-[var(--color-text-secondary)] whitespace-nowrap tabular-nums">
                {t('header.updatedAgo', { time: safePnlData.freshnessTime || '15m' })}
              </span>
            )}
          </div>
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
              <h3 className="text-sm font-medium text-[var(--color-text-primary)]">
                {t('defi.title')}
              </h3>
              <Tooltip content={t('defi.tooltip')} position="top" unstyled>
                <Info className="w-3.5 h-3.5 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors" />
              </Tooltip>
            </div>
            <p className="text-xs text-[var(--color-text-secondary)]">
              {safePnlData.defiPositions.length === 1
                ? t('defi.activeVault', { count: safePnlData.defiPositions.length })
                : t('defi.activeVaults', { count: safePnlData.defiPositions.length })}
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
                    {t('defi.deposited')}
                  </span>
                  <span className="text-xs font-semibold text-[var(--color-text-primary)] mt-0.5">
                    {formatUsd(vault.deposited)}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                    {t('defi.costBasis')}
                  </span>
                  <span className="text-xs font-semibold text-[var(--color-text-primary)] mt-0.5">
                    {formatUsd(vault.costBasis)}
                  </span>
                </div>
                <div className="flex flex-col text-right sm:text-left">
                  <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                    {t('defi.withdrawn')}
                  </span>
                  <span className="text-xs font-semibold text-[var(--color-text-primary)] mt-0.5">
                    {formatUsd(vault.withdrawn)}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                    {t('defi.vaultShares')}
                  </span>
                  <span className="text-xs font-semibold text-[var(--color-text-primary)] mt-0.5 font-mono">
                    {Number(vault.shares || 0).toFixed(6)}
                  </span>
                </div>
                <div className="flex flex-col text-right sm:text-left col-span-2 sm:col-span-1">
                  <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                    {t('defi.shareNav')}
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
            <h3 className="text-sm font-medium text-[var(--color-text-primary)] shrink-0">
              {t('tables.recentTrades')}
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tabular-nums">
              {reversedTrades.length === 1
                ? t('tables.tradeOne', { count: reversedTrades.length })
                : t('tables.tradeMany', { count: reversedTrades.length })}
            </span>
          </div>
          {!isMobile && (
            <div className="flex text-left border-b border-[var(--color-border)] pb-3 px-4 sm:px-0 sm:pr-4 shrink-0 min-w-[520px]">
              <div className="w-[16%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                {t('tables.date')}
              </div>
              <div className="w-[26%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                {t('tables.action')}
              </div>
              <div className="w-[20%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                {t('tables.amount')}
              </div>
              <div className="w-[22%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                {t('tables.valuePrice')}
              </div>
              <div className="w-[16%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider text-right">
                {t('tables.pnl')}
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
                            {t('tables.amount')}
                          </span>
                          <span className="text-[11px] font-semibold text-[var(--color-text-primary)] truncate block">
                            {trade.amount}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase block">
                            {t('tables.value')}
                          </span>
                          <span className="text-[11px] font-semibold text-[var(--color-text-primary)] truncate block">
                            {trade.usdc}
                          </span>
                        </div>
                        <div className="text-right min-w-0">
                          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase block">
                            {t('tables.pnl')}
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
                {t('tables.noTrades')}
              </span>
            </div>
          )}
        </div>
      )}

      {showPositionsCard && (
        <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-2xl p-4 sm:p-5 overflow-hidden flex flex-col">
          <div className="flex items-center justify-between mb-4 shrink-0">
            <h3 className="text-sm font-medium text-[var(--color-text-primary)]">
              {t('tables.openPositions')}
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tabular-nums">
              {safePnlData.positions.length === 1
                ? t('tables.positionOne', { count: safePnlData.positions.length })
                : t('tables.positionMany', { count: safePnlData.positions.length })}
            </span>
          </div>
          {!isMobile && safePnlData.positions.length > 0 && (
            <div className="flex text-left border-b border-[var(--color-border)] pb-3 px-4 sm:px-0 sm:pr-4 shrink-0 min-w-[540px]">
              <div className="w-[28%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                {t('tables.asset')}
              </div>
              <div className="w-[17%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                {t('tables.remaining')}
              </div>
              <div className="w-[17%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                {t('tables.avgCost')}
              </div>
              <div className="w-[20%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                {t('tables.currentValue')}
              </div>
              <div className="w-[18%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider text-right">
                {t('tables.unrealizedPnl')}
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
                            {t('tables.remaining')}
                          </span>
                          <span className="text-[11px] font-semibold text-[var(--color-text-primary)] font-mono">
                            {pos.remaining?.toFixed(4) || '0'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase block">
                            {t('tables.avgCost')}
                          </span>
                          <span className="text-[11px] font-semibold text-[var(--color-text-secondary)] font-mono">
                            {formatPriceUsd(pos.avgCost)}
                          </span>
                        </div>
                        <div className="text-right min-w-0">
                          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase block">
                            {t('tables.priceSource')}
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
                {t('tables.noPositions')}
              </span>
            </div>
          )}
        </div>
      )}

      {showDisposalsCard && (
        <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-2xl p-4 sm:p-5 overflow-hidden flex flex-col">
          <div className="flex items-center justify-between mb-4 shrink-0">
            <h3 className="text-sm font-medium text-[var(--color-text-primary)]">
              {t('tables.disposals')}
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tabular-nums">
              {reversedDisposals.length === 1
                ? t('tables.eventOne', { count: reversedDisposals.length })
                : t('tables.eventMany', { count: reversedDisposals.length })}
            </span>
          </div>
          {!isMobile && reversedDisposals.length > 0 && (
            <div className="flex text-left border-b border-[var(--color-border)] pb-3 px-4 sm:px-0 sm:pr-4 shrink-0 min-w-[500px]">
              <div className="w-[20%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                {t('tables.date')}
              </div>
              <div className="w-[20%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                {t('tables.asset')}
              </div>
              <div className="w-[20%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                {t('tables.amount')}
              </div>
              <div className="w-[20%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">
                {t('tables.proceeds')}
              </div>
              <div className="w-[20%] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider text-right">
                {t('tables.realizedPnl')}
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
                {t('tables.noDisposals')}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );

  const tradePerformanceSection = (
    <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-2xl p-4 sm:p-5 flex flex-col justify-between h-full">
      <div>
        <div className="flex items-center justify-between gap-2 mb-4">
          <div>
            <div className="flex items-center gap-1.5">
              <h3 className="text-sm font-medium text-[var(--color-text-primary)]">
                {t('performance.title')}
              </h3>
              <Tooltip content={t('performance.tooltip')} position="top" unstyled>
                <Info className="w-3.5 h-3.5 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors" />
              </Tooltip>
            </div>
            <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
              {t('performance.subtitle')}
            </p>
          </div>
          <span className="px-2 py-0.5 rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] text-[11px] font-medium text-[var(--color-text-secondary)] tabular-nums">
            {t('performance.tradesAndDisposals', {
              trades: safePnlData.tradeCount,
              disposals: safePnlData.disposalCount,
            })}
          </span>
        </div>

        <div className="flex items-center gap-4 sm:gap-5">
          <div className="relative w-20 h-20 sm:w-24 sm:h-24 shrink-0 flex items-center justify-center">
            <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
              <path
                className="text-[var(--color-border)]"
                strokeWidth="3"
                stroke="currentColor"
                fill="none"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              />
              <path
                className="text-brand"
                strokeWidth="3"
                strokeDasharray={`${safePnlData.winRate}, 100`}
                strokeLinecap="round"
                stroke="currentColor"
                fill="none"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              />
            </svg>
            <div className="absolute flex flex-col items-center justify-center tabular-nums">
              <span className="text-lg sm:text-xl font-bold text-[var(--color-text-primary)]">
                {safePnlData.winRate}%
              </span>
              <span className="text-[9px] font-medium text-[var(--color-text-secondary)] uppercase mt-0.5">
                {t('performance.winRate')}
              </span>
            </div>
          </div>

          <div className="flex-1 min-w-0 grid grid-cols-2 gap-3 tabular-nums">
            <div className="rounded-xl bg-[var(--color-bg-tertiary)]/50 border border-[var(--color-border)] p-2.5 sm:p-3 min-w-0">
              <span className="text-[10px] font-medium text-[var(--color-text-secondary)] block mb-1">
                {t('performance.bestTrade')}
              </span>
              <div className="text-xs sm:text-sm font-semibold text-emerald-500">
                {safePnlData.bestTrade?.pnl ? (
                  <FormattedUsd value={safePnlData.bestTrade.pnl} signed />
                ) : (
                  '$0.00'
                )}
              </div>
              <span className="text-[11px] text-[var(--color-text-secondary)] flex items-center gap-1.5 mt-1 truncate">
                {safePnlData.bestTrade?.asset ? (
                  <>
                    <StellarAssetBadge
                      asset={safePnlData.bestTrade.asset}
                      className="w-3.5 h-3.5 rounded-full"
                    />
                    <span className="truncate">{safePnlData.bestTrade.asset}</span>
                  </>
                ) : (
                  <span>None</span>
                )}
              </span>
            </div>

            <div className="rounded-xl bg-[var(--color-bg-tertiary)]/50 border border-[var(--color-border)] p-2.5 sm:p-3 min-w-0">
              <span className="text-[10px] font-medium text-[var(--color-text-secondary)] block mb-1">
                {t('performance.worstTrade')}
              </span>
              <div className="text-xs sm:text-sm font-semibold text-rose-500">
                {safePnlData.worstTrade?.pnl ? (
                  <FormattedUsd value={safePnlData.worstTrade.pnl} />
                ) : (
                  '$0.00'
                )}
              </div>
              <span className="text-[11px] text-[var(--color-text-secondary)] flex items-center gap-1.5 mt-1 truncate">
                {safePnlData.worstTrade?.asset ? (
                  <>
                    <StellarAssetBadge
                      asset={safePnlData.worstTrade.asset}
                      className="w-3.5 h-3.5 rounded-full"
                    />
                    <span className="truncate">{safePnlData.worstTrade.asset}</span>
                  </>
                ) : (
                  <span>None</span>
                )}
              </span>
            </div>
          </div>
        </div>

        {safePnlData.disposalCount === 0 && (
          <p className="text-[11px] text-[var(--color-text-secondary)] mt-3">
            {t('performance.winRateHint')}
          </p>
        )}
      </div>

      <div className="mt-4 pt-3.5 border-t border-[var(--color-border)] grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
        <div className="min-w-0">
          <span className="text-[10px] font-medium text-[var(--color-text-secondary)] block mb-0.5">
            {t('performance.firstTrade')}
          </span>
          <span className="text-xs font-semibold text-[var(--color-text-primary)] truncate block">
            {safePnlData.firstTradeDate
              ? new Date(safePnlData.firstTradeDate).toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })
              : t('performance.none')}
          </span>
        </div>
        <div className="min-w-0">
          <span className="text-[10px] font-medium text-[var(--color-text-secondary)] block mb-0.5">
            {t('performance.lastTrade')}
          </span>
          <span className="text-xs font-semibold text-[var(--color-text-primary)] truncate block">
            {safePnlData.lastTradeDate
              ? new Date(safePnlData.lastTradeDate).toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })
              : t('performance.none')}
          </span>
        </div>
        <div className="min-w-0">
          <span className="text-[10px] font-medium text-[var(--color-text-secondary)] block mb-0.5">
            {t('performance.activeDays')}
          </span>
          <span className="text-xs font-semibold text-[var(--color-text-primary)] truncate block">
            {safePnlData.activeDays}
          </span>
        </div>
        <div className="min-w-0">
          <span className="text-[10px] font-medium text-[var(--color-text-secondary)] block mb-0.5">
            {t('performance.mostTraded')}
          </span>
          <span className="text-xs font-semibold text-[var(--color-text-primary)] truncate block">
            {safePnlData.mostTradedAsset}
          </span>
        </div>
      </div>
    </div>
  );

  const assetAllocationSection = (
    <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-2xl p-4 sm:p-5 flex flex-col h-full">
      <div className="flex items-center justify-between gap-2 mb-1">
        <div className="flex items-center justify-start gap-1.5">
          <h3 className="text-sm font-medium text-[var(--color-text-primary)]">
            {t('distribution.title')}
          </h3>
          <Tooltip content={t('distribution.tooltip')} position="top" unstyled>
            <Info className="w-3.5 h-3.5 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors" />
          </Tooltip>
        </div>
        {topAssets.length > 5 && (
          <button
            type="button"
            onClick={() => setShowAllPnlAssets(v => !v)}
            className="text-xs font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
          >
            {showAllPnlAssets
              ? t('common:actions.showTop5')
              : t('common:actions.showAll', { count: topAssets.length })}
          </button>
        )}
      </div>
      <p className="text-xs text-[var(--color-text-secondary)] mb-4">
        {t('distribution.subtitle')}
      </p>

      <div className="flex flex-col gap-3.5 flex-1 overflow-y-auto max-h-[320px] pr-0.5">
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

  const portfolioDiagnosticsSection = (
    <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-3.5 h-full">
      <div className="flex flex-col gap-3.5">
        <div>
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-medium text-[var(--color-text-primary)]">
              {t('diagnostics.title')}
            </h3>
            <Tooltip content={t('diagnostics.tooltip')} position="top" unstyled>
              <Info className="w-3.5 h-3.5 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors" />
            </Tooltip>
          </div>
          <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
            {t('diagnostics.subtitle')}
          </p>
        </div>

        {safePnlData.lowLiquidityAssets.length > 0 && (
          <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-3">
            <div className="flex items-center gap-2 mb-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span className="text-xs font-semibold text-amber-400">
                {t('diagnostics.lowLiquidityTitle')}
              </span>
            </div>
            <p className="text-[11px] text-amber-400/80 mb-2">
              {t('diagnostics.lowLiquidityDesc')}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {safePnlData.lowLiquidityAssets.map((asset: any, idx: number) => (
                <span
                  key={idx}
                  className="bg-amber-500/20 text-amber-300 text-[10px] px-2 py-0.5 rounded-md font-semibold"
                >
                  {asset.asset}
                </span>
              ))}
            </div>
          </div>
        )}

        {Object.keys(safePnlData.autoCostBasis).length > 0 && (
          <div className="bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded-xl p-3">
            <div className="flex items-center gap-2 mb-1.5">
              <Info className="w-3.5 h-3.5 text-[var(--color-text-secondary)] shrink-0" />
              <span className="text-xs font-semibold text-[var(--color-text-primary)]">
                {t('diagnostics.autoCostBasisTitle')}
              </span>
            </div>
            <p className="text-[11px] text-[var(--color-text-secondary)] mb-1.5">
              {t('diagnostics.autoCostBasisDesc')}
            </p>
            <div className="text-[11px] text-[var(--color-text-secondary)] font-medium tabular-nums">
              {t('diagnostics.assetsEstimated', {
                count: Object.keys(safePnlData.autoCostBasis).length,
              })}
            </div>
          </div>
        )}

        {safePnlData.lowLiquidityAssets.length === 0 &&
          Object.keys(safePnlData.autoCostBasis).length === 0 && (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-500/5 border border-emerald-500/15 text-xs text-emerald-500 font-medium">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{t('diagnostics.allHealthy')}</span>
            </div>
          )}
      </div>

      <div className="grid grid-cols-2 gap-3 pt-3.5 border-t border-[var(--color-border)] tabular-nums">
        <div className="flex flex-col">
          <span className="text-[10px] font-medium text-[var(--color-text-secondary)] mb-0.5">
            {t('diagnostics.rawTxCount')}
          </span>
          <span className="text-xs sm:text-sm font-semibold text-[var(--color-text-primary)]">
            {safePnlData.rawCount}
          </span>
        </div>
        <div className="flex flex-col">
          <span className="text-[10px] font-medium text-[var(--color-text-secondary)] mb-0.5">
            {t('diagnostics.collapsedTrades')}
          </span>
          <span className="text-xs sm:text-sm font-semibold text-[var(--color-text-primary)]">
            {safePnlData.collapsedCount}
          </span>
        </div>
      </div>
    </div>
  );

  const assetsList = (
    <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] flex flex-col h-[440px] lg:h-[calc(100vh-7rem)] lg:max-h-[680px] overflow-hidden">
      <div className="p-4 sm:p-5 border-b border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/50 shrink-0">
        <h3 className="text-sm font-medium text-[var(--color-text-primary)]">
          {t('assetsCard.title')}
        </h3>
        <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
          {t('assetsCard.subtitle')}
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

  const totalEquity = displayNetWorth + totalDefiValue;

  const kpiStrip = (
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 w-full tabular-nums">
      <div className="rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)] p-3.5 sm:p-4 flex flex-col justify-between min-w-0">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="text-xs font-medium text-[var(--color-text-secondary)] truncate">
            {t('kpi.totalEquity')}
          </span>
          <Tooltip content={t('kpi.totalEquityTooltip')} position="top" unstyled>
            <Info className="w-3.5 h-3.5 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors shrink-0" />
          </Tooltip>
        </div>
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className="text-lg sm:text-2xl font-bold text-[var(--color-text-primary)] tracking-tight truncate">
            <FormattedUsd value={totalEquity} />
          </span>
          <span className="text-[10px] sm:text-xs font-medium text-[var(--color-text-secondary)] shrink-0">
            USD
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-2.5 pt-2.5 border-t border-[var(--color-border)] text-[11px] text-[var(--color-text-secondary)]">
          <span className="truncate">
            {t('kpi.wallet')}:{' '}
            <strong className="text-[var(--color-text-primary)]">
              {formatUsd(displayNetWorth)}
            </strong>
          </span>
          <span className="truncate">
            {t('kpi.vaults')}:{' '}
            <strong className="text-[var(--color-text-primary)]">
              {formatUsd(totalDefiValue)}
            </strong>
          </span>
        </div>
      </div>

      <div className="rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)] p-3.5 sm:p-4 flex flex-col justify-between min-w-0">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="text-xs font-medium text-[var(--color-text-secondary)] truncate">
            {t('kpi.totalPnl')}
          </span>
          <span className="px-1.5 py-0.5 rounded border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] text-[10px] font-medium text-[var(--color-text-secondary)] uppercase shrink-0">
            {stellarTimeframe === 'custom' ? 'Custom' : stellarTimeframe.toUpperCase()} ·{' '}
            {pnlMethod}
          </span>
        </div>
        <div
          className={`text-lg sm:text-2xl font-bold tracking-tight truncate ${getSignedTone(
            safePnlData.totalPnL
          )}`}
        >
          <FormattedUsd value={safePnlData.totalPnL} signed={safePnlData.totalPnL !== 0} />
        </div>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-2.5 pt-2.5 border-t border-[var(--color-border)] text-[11px] text-[var(--color-text-secondary)]">
          <span className="truncate">
            {t('kpi.spent')}:{' '}
            <strong className="text-[var(--color-text-primary)]">
              {formatUsd(safePnlData.usdcSpent)}
            </strong>
          </span>
          <span className="truncate hidden sm:inline">
            {t('kpi.received')}:{' '}
            <strong className="text-[var(--color-text-primary)]">
              {formatUsd(safePnlData.usdcReceived)}
            </strong>
          </span>
          <span className="truncate">
            {t('kpi.net')}:{' '}
            <strong className={getSignedTone(safePnlData.netUSDCFlow)}>
              {formatUsd(safePnlData.netUSDCFlow, safePnlData.netUSDCFlow !== 0)}
            </strong>
          </span>
        </div>
      </div>

      <div className="rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)] p-3.5 sm:p-4 flex flex-col justify-between min-w-0">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="text-xs font-medium text-[var(--color-text-secondary)] truncate">
            {safePnlData.defiPositions.length > 0 ? t('kpi.defiVaults') : t('kpi.openPositions')}
          </span>
          <span className="px-1.5 py-0.5 rounded border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] text-[10px] font-medium text-[var(--color-text-secondary)] shrink-0">
            {safePnlData.defiPositions.length > 0
              ? t('kpi.activeCount', { count: safePnlData.defiPositions.length })
              : t('kpi.openCount', { count: safePnlData.positions.length })}
          </span>
        </div>
        <div className="text-lg sm:text-2xl font-bold text-[var(--color-text-primary)] tracking-tight truncate">
          <FormattedUsd
            value={safePnlData.defiPositions.length > 0 ? totalDefiValue : openPositionsTotalValue}
          />
        </div>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-2.5 pt-2.5 border-t border-[var(--color-border)] text-[11px] text-[var(--color-text-secondary)]">
          <span className="truncate">
            {t('kpi.yield')}:{' '}
            <strong className={getSignedTone(totalDefiPnl)}>
              <FormattedUsd value={totalDefiPnl} signed={totalDefiPnl !== 0} />
            </strong>
          </span>
          <span className="truncate">
            {t('kpi.assets')}:{' '}
            <strong className="text-[var(--color-text-primary)]">
              {safePnlData.positions.length}
            </strong>
          </span>
        </div>
      </div>

      <div className="rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)] p-3.5 sm:p-4 flex flex-col justify-between min-w-0">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="text-xs font-medium text-[var(--color-text-secondary)] truncate">
            {t('kpi.realizedVsUnrealized')}
          </span>
          <span className="px-1.5 py-0.5 rounded border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] text-[10px] font-medium text-[var(--color-text-secondary)] shrink-0">
            {t('kpi.daysActive', { count: safePnlData.activeDays })}
          </span>
        </div>
        <div className="flex items-baseline justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <span className="text-[10px] text-[var(--color-text-secondary)] block">
              {t('kpi.realized')}
            </span>
            <span
              className={`text-sm sm:text-base font-bold truncate block ${getSignedTone(
                safePnlData.totalRealized
              )}`}
            >
              <FormattedUsd
                value={safePnlData.totalRealized}
                signed={safePnlData.totalRealized !== 0}
              />
            </span>
          </div>
          <div className="text-right min-w-0">
            <span className="text-[10px] text-[var(--color-text-secondary)] block">
              {t('kpi.unrealized')}
            </span>
            <span
              className={`text-sm sm:text-base font-bold truncate block ${getSignedTone(
                safePnlData.totalUnrealized
              )}`}
            >
              <FormattedUsd
                value={safePnlData.totalUnrealized}
                signed={safePnlData.totalUnrealized !== 0}
              />
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-2.5 pt-2.5 border-t border-[var(--color-border)] text-[11px] text-[var(--color-text-secondary)]">
          <span className="truncate">
            {t('kpi.trades')}:{' '}
            <strong className="text-[var(--color-text-primary)]">{safePnlData.tradeCount}</strong>
          </span>
          <span className="truncate">
            {t('kpi.disposals')}:{' '}
            <strong className="text-[var(--color-text-primary)]">
              {safePnlData.disposalCount}
            </strong>
          </span>
        </div>
      </div>
    </div>
  );

  const mobileAppHeader = (
    <div className="flex flex-col gap-3 w-full bg-[var(--color-bg-secondary)] border border-[var(--color-border)] p-3.5 rounded-2xl">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex flex-col gap-1.5">
          <h2 className="text-base font-semibold text-[var(--color-text-primary)] tracking-tight truncate">
            {t('header.title')}
          </h2>
          <div className="flex items-center gap-1.5 flex-wrap">
            {stellarAddress && (
              <button
                type="button"
                onClick={() => handleCopyText(stellarAddress, 'mobile-addr')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] text-[11px] font-mono text-[var(--color-text-secondary)] cursor-pointer"
              >
                <span>{shortenAddress(stellarAddress)}</span>
                {copiedId === 'mobile-addr' ? (
                  <Check className="w-3 h-3 text-emerald-500" />
                ) : (
                  <Copy className="w-3 h-3 text-[var(--color-text-secondary)]" />
                )}
              </button>
            )}
            {isViewingPublicAddress && (
              <span className="px-2 py-0.5 rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] text-[var(--color-text-secondary)] font-medium text-[10px]">
                {t('header.publicView')}
              </span>
            )}
            {stellarPnlData && (
              <span className="text-[11px] text-[var(--color-text-secondary)] tabular-nums">
                {t('header.updatedAgo', { time: safePnlData.freshnessTime || '15m' })}
              </span>
            )}
          </div>
        </div>

        {!stellarPnlError && (
          <button
            type="button"
            onClick={() => setIsShareModalOpen(true)}
            disabled={loadingStellarPnl}
            className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl bg-brand text-white text-xs font-semibold shrink-0 disabled:opacity-50 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>{t('header.sharePnl')}</span>
          </button>
        )}
      </div>

      {!stellarPnlError && (
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={handleOpenCostBasis}
            disabled={loadingCostBasisDetails || loadingStellarPnl}
            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] hover:bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)] text-xs font-medium disabled:opacity-50 cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5 text-[var(--color-text-secondary)] shrink-0" />
            <span className="truncate">{t('header.costBasis')}</span>
          </button>
          <button
            type="button"
            onClick={handleExportReport}
            disabled={loadingCostBasisDetails || loadingStellarPnl}
            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] hover:bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)] text-xs font-medium disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[var(--color-text-secondary)] shrink-0" />
            <span className="truncate">{t('header.exportExcel')}</span>
          </button>
          <button
            type="button"
            onClick={() => setRefreshTick(t => t + 1)}
            disabled={loadingStellarPnl}
            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] hover:bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)] text-xs font-medium disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-[var(--color-text-secondary)] shrink-0 ${loadingStellarPnl ? 'animate-spin' : ''}`}
            />
            <span>{t('common:actions.refresh')}</span>
          </button>
        </div>
      )}

      <form
        onSubmit={e => {
          e.preventDefault();
          const val = new FormData(e.currentTarget).get('address') as string;
          if (val !== null) handleSetManualAddress(val.trim());
        }}
        className="relative flex items-center w-full"
      >
        <Search className="w-3.5 h-3.5 absolute left-3 text-[var(--color-text-secondary)] pointer-events-none" />
        <input
          key={manualAddress}
          name="address"
          type="text"
          disabled={loadingStellarPnl}
          defaultValue={manualAddress || ''}
          placeholder={t('header.searchPlaceholder')}
          className="w-full min-h-[40px] bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded-xl py-2 pl-9 pr-12 text-xs text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] focus:outline-none focus:border-[var(--color-border)] font-mono"
        />
        {manualAddress && (
          <button
            type="button"
            onClick={() => handleSetManualAddress('')}
            className="absolute right-2.5 text-[11px] font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] cursor-pointer"
          >
            {t('common:actions.clear')}
          </button>
        )}
      </form>

      <div className="flex flex-col gap-2 w-full">
        <div className="flex bg-[var(--color-bg-tertiary)] p-0.5 rounded-xl border border-[var(--color-border)] min-h-[40px] w-full">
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
              className={`flex-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer min-h-[34px] ${
                stellarTimeframe === tf.id
                  ? 'bg-brand text-white'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {tf.label}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 w-full">
          {methodToggle}
          {dateRangeTrigger}
        </div>
      </div>
    </div>
  );

  if (loadingStellarPnl) {
    return (
      <div className="relative flex flex-col gap-4 lg:gap-5 w-full max-w-[1600px] mx-auto pb-24 pt-2 sm:pt-4 px-3 sm:px-4 lg:px-6 min-h-screen font-sans overflow-x-clip">
        {isMobile ? mobileAppHeader : headerControls}

        <div className="absolute inset-0 top-40 z-10 flex flex-col items-center justify-start pointer-events-none mt-16">
          <div className="flex flex-col items-center text-center">
            <div className="w-12 h-12 relative mb-5">
              <div className="absolute inset-0 border-4 border-[var(--color-border)] rounded-full" />
              <div className="absolute inset-0 border-4 border-brand-primary border-t-transparent rounded-full animate-spin" />
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-[var(--color-text-primary)] mb-2 tracking-tight">
              {t('loading.title')}
            </h2>
            <p className="text-[var(--color-text-secondary)] font-medium max-w-[320px] text-sm leading-relaxed">
              {t('loading.description')}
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
      <div className="relative flex flex-col gap-4 lg:gap-5 w-full max-w-[1600px] mx-auto pb-24 pt-2 sm:pt-4 px-3 sm:px-4 lg:px-6 min-h-screen font-sans overflow-x-clip">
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
            {kpiStrip}

            <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--color-bg-secondary)]/95 backdrop-blur-md border border-[var(--color-border)] sticky top-2 z-20">
              {(
                [
                  { id: 'overview', label: t('tabs.overview') },
                  {
                    id: 'positions',
                    label: `${t('tabs.holdings')}${safePnlData.positions.length || safePnlData.defiPositions.length ? ` (${safePnlData.positions.length || safePnlData.defiPositions.length})` : ''}`,
                  },
                  {
                    id: 'trades',
                    label: `${t('tabs.trades')}${reversedTrades.length > 0 ? ` (${reversedTrades.length})` : ''}`,
                  },
                  { id: 'assets', label: t('tabs.assets') },
                ] as const
              ).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMobileTab(tab.id)}
                  className={`min-h-[40px] py-2 px-1.5 rounded-lg text-[11px] font-semibold transition-colors truncate cursor-pointer ${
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
                {assetAllocationSection}
                {tradePerformanceSection}
                {defiPositionsSection}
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
                {tradePerformanceSection}
              </>
            )}

            {mobileTab === 'assets' && assetsList}
          </div>
        ) : (
          <div className="flex flex-col gap-4 w-full">
            {kpiStrip}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch w-full">
              <div className="lg:col-span-8 flex flex-col">{chartSection}</div>
              <div className="lg:col-span-4 flex flex-col">{assetAllocationSection}</div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch w-full">
              <div className="lg:col-span-6 flex flex-col">{tradePerformanceSection}</div>
              <div className="lg:col-span-6 flex flex-col">{portfolioDiagnosticsSection}</div>
            </div>

            {defiPositionsSection}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start w-full">
              <div className="lg:col-span-8 flex flex-col gap-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)]">
                    {(
                      [
                        { id: 'all', label: t('tabs.allActivity') },
                        {
                          id: 'positions',
                          label: t('tabs.openPositions', { count: safePnlData.positions.length }),
                        },
                        {
                          id: 'trades',
                          label: t('tabs.tradesCount', { count: reversedTrades.length }),
                        },
                        {
                          id: 'disposals',
                          label: t('tabs.disposalsCount', { count: reversedDisposals.length }),
                        },
                      ] as const
                    ).map(tab => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setDesktopActivityTab(tab.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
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

              <div className="lg:col-span-4 flex flex-col lg:sticky lg:top-20">{assetsList}</div>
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
