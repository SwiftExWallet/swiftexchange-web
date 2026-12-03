import { Check, Copy, Filter, Info, Layers, RefreshCw, Share2 } from 'lucide-react';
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

const KNOWN_STELLAR_ICONS: Record<string, string> = {
  XLM: 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/stellar/info/logo.png',
  AQUA: '/aqua-logo.png',
  USDT: 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0xdAC17F958D2ee523a2206206994597C13D831ec7/logo.png',
  USDT0:
    'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0xdAC17F958D2ee523a2206206994597C13D831ec7/logo.png',
  USDC: 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48/logo.png',
  EURC: 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0x1aBaEA1f7C250DC88698707C3971a823ac29E309/logo.png',
  BTC: 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/bitcoin/info/logo.png',
  WBTC: 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/bitcoin/info/logo.png',
  ETH: 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/info/logo.png',
  WETH: 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/info/logo.png',
  XTAR: 'https://dogstarcoin.com/logo.png',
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
      className={`${className} bg-gradient-to-br from-brand-primary/20 to-purple-500/20 border border-[var(--color-border)] flex items-center justify-center shrink-0 select-none overflow-hidden`}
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

  const handleSetManualAddress = (addr: string) => {
    setManualAddress(addr);
    if (addr) {
      searchParams.set('address', addr);
    } else {
      searchParams.delete('address');
    }
    setSearchParams(searchParams, { replace: true });
  };

  const [stellarPnlData, setStellarPnlData] = useState<any>(null);
  const [loadingStellarPnl, setLoadingStellarPnl] = useState(
    () => !!(urlAddress || connectedAddress)
  );
  const [stellarPnlError, setStellarPnlError] = useState<string | null>(null);

  const isMobile = useIsMobile();

  // States for Performance Card
  const [stellarTimeframe, setStellarTimeframe] = useState<'1w' | '1m' | '2m' | '3m' | 'custom'>(
    '1w'
  );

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

  const handleCopyText = useCallback((text: string, id: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(prev => (prev === id ? null : prev)), 1500);
  }, []);

  const getStellarDateRange = useCallback(() => {
    const formatDateToDDMMYY = (date: Date) => {
      const dd = String(date.getDate()).padStart(2, '0');
      const mm = String(date.getMonth() + 1).padStart(2, '0');
      const yy = String(date.getFullYear()).slice(-2);
      return `${dd}/${mm}/${yy}`;
    };

    let fromStr: string;
    let toStr: string;

    if (isDateRangeActive && fromDate && toDate) {
      const parseCalendarDate = (dateStr: string) => {
        const parts = dateStr.split('-');
        const year = parts[0].slice(-2);
        const month = parts[1];
        const day = parts[2];
        return `${day}/${month}/${year}`;
      };
      fromStr = parseCalendarDate(fromDate);
      toStr = parseCalendarDate(toDate);
    } else {
      const toDateObj = new Date();
      const fromDateObj = new Date();

      const daysMap: Record<string, number> = { '1w': 7, '1m': 30, '2m': 60, '3m': 90 };
      const days = daysMap[stellarTimeframe] ?? 30; // fallback to 30 if custom but dates not set yet
      fromDateObj.setDate(fromDateObj.getDate() - days);

      fromStr = formatDateToDDMMYY(fromDateObj);
      toStr = formatDateToDDMMYY(toDateObj);
    }

    return { fromStr, toStr };
  }, [isDateRangeActive, fromDate, toDate, stellarTimeframe]);

  useEffect(() => {
    if (!stellarAddress) return;

    let isMounted = true;
    setLoadingStellarPnl(true);
    setStellarPnlError(null);

    const { fromStr, toStr } = getStellarDateRange();

    fetchStellarPnl(stellarAddress, fromStr, toStr, true)
      .then(data => {
        if (!isMounted) return;
        setStellarPnlData(data || null);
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
  }, [stellarAddress, getStellarDateRange, refreshTick]);

  const handleAssetClick = (asset: any) => {
    navigate(`/send?asset=${asset.ticker}&chainId=stellar`);
  };

  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportStep, setExportStep] = useState(0);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportTimeframe, setExportTimeframe] = useState<string>('1m');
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
    if (stellarAddress) {
      const stored = localStorage.getItem(`swiftex_stellar_cost_basis_${stellarAddress}`);
      if (stored) {
        try {
          setStellarCostBasis(JSON.parse(stored));
        } catch (e) {
          console.warn('Failed to parse local cost basis:', e);
          setStellarCostBasis({});
        }
      } else {
        setStellarCostBasis({});
      }
    } else {
      setStellarCostBasis({});
    }
  }, [stellarAddress]);

  const handleCostBasisChange = (
    asset: string,
    field: 'openingAmount' | 'costPerUnit',
    value: string
  ) => {
    if (value !== '' && !/^\d*\.?\d*$/.test(value)) return;
    if (!stellarAddress) return;

    setStellarCostBasis(prev => {
      const current = prev[asset] || { openingAmount: '', costPerUnit: '' };
      const updated = { ...prev, [asset]: { ...current, [field]: value } };
      localStorage.setItem(`swiftex_stellar_cost_basis_${stellarAddress}`, JSON.stringify(updated));
      return updated;
    });
  };

  const handleClearAllCostBasis = () => {
    if (!stellarAddress) return;
    if (window.confirm('Are you sure you want to clear all custom cost basis entries?')) {
      setStellarCostBasis({});
      localStorage.removeItem(`swiftex_stellar_cost_basis_${stellarAddress}`);
    }
  };

  const handleOpenCostBasis = async () => {
    if (!stellarAddress || loadingCostBasisDetails) return;

    if (stellarDetailedData?.positions && stellarDetailedData.positions.length > 0) {
      setIsCostBasisModalOpen(true);
      return;
    }

    setLoadingCostBasisDetails(true);
    try {
      const { fromStr, toStr } = getStellarDateRange();
      const fullData: any = await fetchStellarPnl(stellarAddress, fromStr, toStr, true);
      if (fullData) {
        setStellarDetailedData(fullData);
        setIsCostBasisModalOpen(true);
      } else {
        throw new Error('No position data returned from server');
      }
    } catch (err) {
      console.error('Failed to fetch positions:', err);
      alert(
        err instanceof Error
          ? err.message
          : 'Failed to fetch position data for cost basis adjustment'
      );
    } finally {
      setLoadingCostBasisDetails(false);
    }
  };

  const handleExportReport = () => {
    setExportTimeframe(stellarTimeframe);
    setExportFromDate(fromDate);
    setExportToDate(toDate);
    setExportStep(0);
    setExportError(null);
    setIsExportModalOpen(true);
  };

  const handleStartExport = useCallback(
    async (
      selTimeframe: any,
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

        const periodLabel =
          isCustom && selFromDate && selToDate
            ? `${selFromDate} to ${selToDate}`
            : selTimeframe === '1w'
              ? 'Last 1 Week'
              : selTimeframe === '1m'
                ? 'Last 1 Month'
                : selTimeframe === '2m'
                  ? 'Last 2 Months'
                  : 'Last 3 Months';

        let fromStr = '';
        let toStr = '';

        const formatDateToDDMMYY = (dateObj: Date) => {
          const y = dateObj.getFullYear().toString().slice(-2);
          const m = String(dateObj.getMonth() + 1).padStart(2, '0');
          const d = String(dateObj.getDate()).padStart(2, '0');
          return `${d}/${m}/${y}`;
        };

        if (isCustom && selFromDate && selToDate) {
          const parseCalendarDate = (dateStr: string) => {
            const parts = dateStr.split('-');
            const year = parts[0].slice(-2);
            const month = parts[1];
            const day = parts[2];
            return `${day}/${month}/${year}`;
          };
          fromStr = parseCalendarDate(selFromDate);
          toStr = parseCalendarDate(selToDate);
        } else {
          const daysMap = { '1w': 7, '1m': 30, '2m': 60, '3m': 90 };
          const days = daysMap[selTimeframe as '1w' | '1m' | '2m' | '3m'] ?? 30;
          const cutoff = new Date(Date.now() - days * 86400000);
          fromStr = formatDateToDDMMYY(cutoff);
          toStr = formatDateToDDMMYY(new Date());
        }

        await delay(500);

        setExportStep(2);
        let fullData = preloadedData;
        if (!fullData) {
          fullData = (await fetchStellarPnl(stellarAddress, fromStr, toStr, true)) as any;
        }
        if (!fullData) {
          throw new Error('No report data returned from server');
        }
        if (!preloadedData) {
          setStellarDetailedData(fullData);
        }

        await delay(500);

        setExportStep(3);
        exportStellarReport({
          address: stellarAddress,
          period: periodLabel,
          ...fullData,
          positions: fullData.positions?.map((pos: any) => {
            const config = stellarCostBasis[pos.asset];
            const autoKey = `${pos.asset}::${pos.issuer || 'native'}`;
            const autoVal = fullData.autoCostBasis?.[autoKey];

            const openingAmount =
              config?.openingAmount !== undefined && config?.openingAmount !== ''
                ? parseFloat(config.openingAmount)
                : (autoVal?.amount ?? null);

            const openingCostPerUnit =
              config?.costPerUnit !== undefined && config?.costPerUnit !== ''
                ? parseFloat(config.costPerUnit)
                : (autoVal?.price ?? null);

            return { ...pos, openingAmount, openingCostPerUnit };
          }),
        });

        await delay(500);
        setExportStep(4);
      } catch (err: any) {
        console.error('[Stellar Export] Failed to export report:', err);
        setExportError(err?.message || 'Failed to export report');
      }
    },
    [stellarAddress, stellarCostBasis]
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
      netUSDCFlow: stellarPnlData?.netUSDCFlow ?? 0,
      lowLiquidityAssets: stellarPnlData?.lowLiquidityAssets || [],
      autoCostBasis: stellarPnlData?.autoCostBasis || {},
      freshnessTime: stellarPnlData?.freshnessTime || null,
    };
  }, [stellarPnlData]);

  const reversedTrades = useMemo(() => {
    return safePnlData.trades.length > 0 ? [...safePnlData.trades].reverse() : [];
  }, [safePnlData.trades]);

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

  if (!stellarAddress) {
    return (
      <div className="w-full max-w-[100vw] flex items-center justify-center min-h-[600px] py-12 px-4">
        <div className="relative w-full max-w-[620px] p-[2px] rounded-[2.5rem] overflow-hidden shadow-[0_0_35px_-5px_rgba(59,130,246,0.3)]">
          <div className="absolute -inset-[200%] animate-[spin_7s_linear_infinite] bg-[conic-gradient(from_0deg_at_50%_50%,transparent_0%,#3b82f6_20%,#93c5fd_30%,#ffffff_35%,transparent_38%,transparent_50%,#3b82f6_70%,#93c5fd_80%,#ffffff_85%,transparent_88%)] will-change-transform opacity-90" />

          <div className="relative z-10 w-full min-h-[400px] flex flex-col items-center justify-center bg-[var(--color-bg-secondary)] rounded-[2.4rem] p-8 sm:p-12 text-center overflow-hidden border border-[var(--color-border)]">
            <div className="absolute top-0 left-0 right-0 h-48 w-full overflow-hidden z-0 pointer-events-none">
              <img
                src="/5ed91b71e3c44c41b4e5274b67ba6ba6.png"
                alt="Stellar Portfolio"
                className="w-full h-full object-cover object-center opacity-70"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[var(--color-bg-secondary)]/80 to-[var(--color-bg-secondary)] z-10" />
            </div>

            <div className="relative z-20 mt-16 flex flex-col items-center w-full">
              <h2 className="text-2xl sm:text-3xl font-black text-[var(--color-text-primary)] tracking-tight mb-2">
                Stellar Portfolio Tracker
              </h2>
              <p className="text-[var(--color-text-secondary)] text-[13px] sm:text-sm leading-relaxed mb-8 max-w-md">
                Connect your Stellar wallet or enter any public Stellar address below to explore
                trading analytics, asset PnL, and performance charts.
              </p>

              <form
                onSubmit={e => {
                  e.preventDefault();
                  const val = new FormData(e.currentTarget).get('address') as string;
                  if (val) handleSetManualAddress(val.trim());
                }}
                className="w-full flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
              >
                <div className="relative flex-1">
                  <div className="absolute inset-y-0 left-4 flex items-center pointer-events-none text-[var(--color-text-secondary)]">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="11" cy="11" r="8"></circle>
                      <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                    </svg>
                  </div>
                  <input
                    name="address"
                    type="text"
                    placeholder="Enter Stellar address (G...)"
                    className="w-full h-full bg-[var(--color-bg-primary)] border border-[var(--color-border)] rounded-2xl py-3.5 pl-12 pr-5 text-sm text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] focus:outline-none focus:border-blue-500 transition-all font-mono"
                  />
                </div>
                <button
                  type="submit"
                  className="px-6 py-3.5 bg-[var(--color-brand-primary)] text-white rounded-2xl text-sm font-bold hover:opacity-90 transition-all shadow-md w-full sm:w-auto flex-shrink-0 cursor-pointer"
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
                onClick={openModal}
                className="w-full py-3.5 px-5 rounded-2xl bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] hover:border-blue-500/50 hover:bg-[color-mix(in_srgb,var(--color-brand-primary)_6%,transparent)] text-sm font-bold text-[var(--color-text-primary)] transition-all flex items-center justify-center gap-2 cursor-pointer group"
              >
                Connect Stellar Wallet
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const headerControls = (
    <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 w-full bg-[var(--color-bg-secondary)] border border-[var(--color-border)] p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl shadow-sm">
      {/* Identity (Left) */}
      <div className="flex-shrink-0 mr-auto pr-2 flex flex-col justify-center">
        <div className="flex items-center gap-2 sm:gap-3">
          <h2 className="text-lg sm:text-xl font-bold text-[var(--color-text-primary)] tracking-tight">
            Portfolio Dashboard
          </h2>
          {stellarPnlData && (
            <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 shadow-sm ml-1">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">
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
          {stellarPnlData && (
            <div className="flex sm:hidden items-center gap-1.5 px-2 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 ml-1">
              <span className="relative flex h-1.5 w-1.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500"></span>
              </span>
              <span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">
                Fresh: {stellarPnlData?.freshnessTime || '15 mins'}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Controls (Right side container) */}
      <div className="flex flex-wrap items-center gap-3 xl:gap-4">
        {/* Search */}
        <form
          onSubmit={e => {
            e.preventDefault();
            const val = new FormData(e.currentTarget).get('address') as string;
            if (val !== null) handleSetManualAddress(val.trim());
          }}
          className="relative flex items-center w-full sm:w-[220px]"
        >
          <div className="absolute left-3 text-[var(--color-text-secondary)]">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
          </div>
          <input
            key={manualAddress}
            name="address"
            type="text"
            disabled={loadingStellarPnl}
            defaultValue={manualAddress || ''}
            placeholder="Search address (G...)"
            className="w-full bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded-xl py-2 pl-9 pr-8 text-xs text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] focus:outline-none focus:border-brand-primary/50 focus:ring-1 focus:ring-brand-primary/20 transition-all disabled:opacity-50 h-[34px]"
          />
          {manualAddress && (
            <button
              type="button"
              disabled={loadingStellarPnl}
              onClick={() => handleSetManualAddress('')}
              className="absolute right-2.5 text-[var(--color-text-secondary)] hover:text-rose-500 transition-colors bg-[var(--color-bg-tertiary)] p-0.5 rounded-md disabled:opacity-50"
              title="Clear and return to connected wallet"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
          )}
        </form>

        <div className="hidden xl:block w-[1px] h-8 bg-[var(--color-border)] mx-1"></div>

        {/* Date Filters */}
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="flex bg-[var(--color-bg-tertiary)] p-0.5 rounded-xl border border-[var(--color-border)] h-[34px] shrink-0">
            {(
              [
                { id: '1w', label: '1W' },
                { id: '1m', label: '1M' },
                { id: '2m', label: '2M' },
                { id: '3m', label: '3M' },
              ] as const
            ).map(tf => (
              <button
                key={tf.id}
                onClick={() => {
                  setStellarTimeframe(tf.id as any);
                  setFromDate('');
                  setToDate('');
                }}
                disabled={loadingStellarPnl}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all disabled:opacity-50 ${
                  stellarTimeframe === tf.id
                    ? 'bg-brand text-white  shadow-sm'
                    : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="flex-1 min-w-[110px] sm:flex-none sm:w-[125px]">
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
                max={toDate || undefined}
              />
            </div>
            <div className="flex-1 min-w-[110px] sm:flex-none sm:w-[125px]">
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
                max={new Date().toISOString().split('T')[0]}
              />
            </div>
          </div>
        </div>

        <div className="hidden xl:block w-[1px] h-8 bg-[var(--color-border)] mx-1"></div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setRefreshTick(t => t + 1)}
            disabled={loadingStellarPnl}
            title="Refresh PnL data"
            className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[var(--color-bg-tertiary)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-all font-bold text-xs border border-[var(--color-border)] disabled:opacity-50 h-[34px] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStellarPnl ? 'animate-spin' : ''}`} />
            <span className="sm:hidden">Refresh</span>
          </button>
          {!stellarPnlError && (
            <>
              <button
                onClick={() => setIsShareModalOpen(true)}
                disabled={loadingStellarPnl}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-500/10 text-blue-400 hover:bg-blue-500/20 transition-all font-bold text-xs border border-blue-500/20 disabled:opacity-50 h-[34px] cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                Share PnL
              </button>
              <button
                onClick={handleOpenCostBasis}
                disabled={loadingCostBasisDetails || loadingStellarPnl}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 transition-all font-bold text-xs border border-emerald-500/20 disabled:opacity-50 h-[34px] cursor-pointer"
              >
                {loadingCostBasisDetails ? (
                  <div className="w-3.5 h-3.5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
                ) : (
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="12" cy="12" r="10"></circle>
                    <path d="M12 8v4l3 3"></path>
                  </svg>
                )}
                Cost Basis
              </button>
              <button
                onClick={handleExportReport}
                disabled={loadingCostBasisDetails || loadingStellarPnl}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-500/10 text-purple-400 hover:bg-purple-500/20 transition-all font-bold text-xs border border-purple-500/20 disabled:opacity-50 h-[34px] cursor-pointer"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                  <polyline points="7 10 12 15 17 10"></polyline>
                  <line x1="12" y1="15" x2="12" y2="3"></line>
                </svg>
                Export
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );

  const chartSection = (
    <div className="flex flex-col gap-4 sm:gap-6">
      <StellarPnlChart
        chart={safePnlData.chart}
        disposals={[...safePnlData.disposals].reverse()}
        totalUnrealized={safePnlData.totalUnrealized}
        totalRealized={safePnlData.totalRealized}
      />
    </div>
  );

  const defiPositionsSection = safePnlData.defiPositions.length > 0 && (
    <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-sm relative overflow-hidden">
      <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-emerald-500/40 via-teal-400/20 to-transparent" />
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

  const tablesSection = (
    <>
      {!loadingStellarPnl && (
        <div className="flex flex-col gap-4 sm:gap-6">
          {(isMobile
            ? mobileTab === 'trades'
            : desktopActivityTab === 'all' || desktopActivityTab === 'trades') && (
            <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-3xl p-4 sm:p-6 shadow-sm overflow-hidden flex flex-col">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-bold text-[var(--color-text-primary)] tracking-tight shrink-0">
                  Recent Trades
                </h3>
                <span className="px-2 py-0.5 rounded-md bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase">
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
                      const isProfit = (trade.pnlNum || 0) > 0;
                      const isLoss = (trade.pnlNum || 0) < 0;
                      const pnlColor = isProfit
                        ? 'text-emerald-500'
                        : isLoss
                          ? 'text-rose-500'
                          : 'text-[var(--color-text-secondary)]';
                      const cleanAction = String(trade.action || '')
                        .replace(/\s+/g, ' ')
                        .trim();
                      return (
                        <div
                          key={`${trade.date}-${idx}`}
                          className="rounded-2xl bg-[var(--color-bg-tertiary)]/50 border border-[var(--color-border)] p-3 flex flex-col gap-2"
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
                            <span className="text-[10px] text-[var(--color-text-secondary)] shrink-0">
                              {trade.date}
                            </span>
                          </div>
                          {trade.label && (
                            <div className="text-[11px] font-medium text-[var(--color-text-secondary)] truncate">
                              {trade.label}
                            </div>
                          )}
                          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--color-border)]">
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
                              <span className={`text-[11px] font-bold truncate block ${pnlColor}`}>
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
                              const isProfit = (trade.pnlNum || 0) > 0;
                              const isLoss = (trade.pnlNum || 0) < 0;
                              const pnlColor = isProfit
                                ? 'text-emerald-500'
                                : isLoss
                                  ? 'text-rose-500'
                                  : 'text-[var(--color-text-secondary)]';
                              const cleanAction = String(trade.action || '')
                                .replace(/\s+/g, ' ')
                                .trim();
                              return (
                                <div
                                  style={style}
                                  className="flex items-center group hover:bg-[var(--color-bg-tertiary)]/50 transition-colors border-b border-[var(--color-border)] px-4 sm:px-0"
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

          {(isMobile
            ? mobileTab === 'positions'
            : desktopActivityTab === 'all' || desktopActivityTab === 'positions') &&
            safePnlData.positions.length > 0 && (
              <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-3xl p-4 sm:p-6 shadow-sm overflow-hidden flex flex-col">
                <div className="flex items-center justify-between mb-4 shrink-0">
                  <h3 className="text-sm font-bold text-[var(--color-text-primary)] tracking-tight">
                    Open Positions
                  </h3>
                  <span className="px-2 py-0.5 rounded-md bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase">
                    {safePnlData.positions.length}{' '}
                    {safePnlData.positions.length === 1 ? 'Position' : 'Positions'}
                  </span>
                </div>
                {!isMobile && (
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
                {isMobile ? (
                  <div className="flex flex-col gap-2.5 max-h-[420px] overflow-y-auto pr-0.5">
                    {safePnlData.positions.map((pos: any, idx: number) => {
                      const isProfit = (pos.unrealized || 0) > 0;
                      const isLoss = (pos.unrealized || 0) < 0;
                      const pnlColor = isProfit
                        ? 'text-emerald-500'
                        : isLoss
                          ? 'text-rose-500'
                          : 'text-[var(--color-text-primary)]';
                      return (
                        <div
                          key={`${pos.asset}-${pos.issuer || idx}`}
                          className="rounded-2xl bg-[var(--color-bg-tertiary)]/50 border border-[var(--color-border)] p-3 flex flex-col gap-2"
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
                                    <span className="px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-500 text-[9px] font-bold uppercase">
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
                            <div className="text-right shrink-0">
                              <div className="text-xs font-bold text-[var(--color-text-primary)]">
                                {formatUsd(pos.currentValue)}
                              </div>
                              <div className={`text-[11px] font-bold ${pnlColor}`}>
                                {pos.unrealized ? formatUsd(pos.unrealized, true) : '-'}
                              </div>
                            </div>
                          </div>
                          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--color-border)]">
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
                              const isProfit = (pos.unrealized || 0) > 0;
                              const isLoss = (pos.unrealized || 0) < 0;
                              const pnlColor = isProfit
                                ? 'text-emerald-500'
                                : isLoss
                                  ? 'text-rose-500'
                                  : 'text-[var(--color-text-primary)]';
                              return (
                                <div
                                  style={style}
                                  className="flex items-center group hover:bg-[var(--color-bg-tertiary)]/50 transition-colors border-b border-[var(--color-border)] px-4 sm:px-0"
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
                                          <span className="px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-500 text-[9px] font-bold uppercase">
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
                )}
              </div>
            )}

          {(isMobile
            ? mobileTab === 'trades'
            : desktopActivityTab === 'all' || desktopActivityTab === 'disposals') &&
            safePnlData.disposals.length > 0 && (
              <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-3xl p-4 sm:p-6 shadow-sm overflow-hidden flex flex-col">
                <div className="flex items-center justify-between mb-4 shrink-0">
                  <h3 className="text-sm font-bold text-[var(--color-text-primary)] tracking-tight">
                    Disposals
                  </h3>
                  <span className="px-2 py-0.5 rounded-md bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[10px] font-bold text-[var(--color-text-secondary)] uppercase">
                    {safePnlData.disposals.length}
                  </span>
                </div>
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
                <div
                  className="overflow-x-auto overflow-y-hidden mt-1 -mx-4 sm:mx-0"
                  style={{ height: Math.min(360, Math.max(88, safePnlData.disposals.length * 48)) }}
                >
                  <div className="min-w-[500px] h-full">
                    <AutoSizer
                      renderProp={({ height, width }) => (
                        <List
                          height={height || 0}
                          width={width || 0}
                          itemCount={safePnlData.disposals.length}
                          itemSize={48}
                          itemData={[...safePnlData.disposals].reverse()}
                        >
                          {({ index, style, data }: any) => {
                            const disp = data[index];
                            const isProfit = (disp.pnl || 0) > 0;
                            const isLoss = (disp.pnl || 0) < 0;
                            const pnlColor = isProfit
                              ? 'text-emerald-500'
                              : isLoss
                                ? 'text-rose-500'
                                : 'text-[var(--color-text-primary)]';
                            return (
                              <div
                                style={style}
                                className="flex items-center group hover:bg-[var(--color-bg-tertiary)]/50 transition-colors border-b border-[var(--color-border)] px-4 sm:px-0"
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
                                <div className="w-[20%] text-[11px] sm:text-xs font-medium text-[var(--color-text-primary)] whitespace-nowrap truncate pr-2">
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
              </div>
            )}
        </div>
      )}
    </>
  );

  const netWorthSection = (
    <div className="rounded-2xl sm:rounded-3xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)] p-4 sm:p-6 relative overflow-hidden shadow-sm flex flex-col justify-between group">
      {/* Subtle dynamic ambient glow */}
      <div
        className={`absolute -top-12 -right-12 w-44 h-44 rounded-full blur-3xl pointer-events-none opacity-25 transition-all ${
          safePnlData.totalPnL >= 0 ? 'bg-emerald-500' : 'bg-rose-500'
        }`}
      />

      <div className="relative z-10">
        <div className="flex items-start justify-between">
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
        <div className="mt-3.5 sm:mt-6">
          <div className="flex items-baseline gap-1.5 tabular-nums">
            <span className="text-3xl sm:text-4xl font-black text-[var(--color-text-primary)] tracking-tighter">
              $
              {(isViewingPublicAddress
                ? safePnlData.positions?.reduce(
                    (sum: number, pos: any) => sum + (pos.currentValue || 0),
                    0
                  ) || safePnlData.totalPortfolioValue
                : stellarTotal || safePnlData.totalPortfolioValue || 0
              ).toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
            <span className="text-xs sm:text-sm text-brand-primary font-bold">USD</span>
          </div>
        </div>

        {/* Quick Crypto Metric Chips */}
        <div className="flex flex-wrap items-center gap-1.5 mt-4 pt-3 border-t border-[var(--color-border)]">
          <div className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[10px] font-medium text-[var(--color-text-secondary)]">
            <span>Realized:</span>
            <span
              className={`font-bold ${safePnlData.totalRealized >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}
            >
              {formatUsd(safePnlData.totalRealized, true)}
            </span>
          </div>
          <div className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[10px] font-medium text-[var(--color-text-secondary)]">
            <span>Unrealized:</span>
            <span
              className={`font-bold ${safePnlData.totalUnrealized > 0 ? 'text-emerald-500' : safePnlData.totalUnrealized < 0 ? 'text-rose-500' : 'text-[var(--color-text-primary)]'}`}
            >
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
    <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-3xl p-4 sm:p-5 shadow-sm flex flex-col justify-center h-full">
      <div className="flex items-center gap-4 sm:gap-6">
        <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
          <svg className="w-full h-full transform -rotate-90 drop-shadow-sm" viewBox="0 0 36 36">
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
          <div className="absolute flex flex-col items-center justify-center">
            <span className="text-xl font-black text-[var(--color-text-primary)]">
              {safePnlData.winRate}%
            </span>
            <span className="text-[8px] font-bold text-[var(--color-text-secondary)] uppercase mt-0.5">
              Win Rate
            </span>
          </div>
        </div>
        <div className="flex flex-col">
          <h3 className="text-sm font-black text-purple-400 uppercase tracking-widest mb-2 flex items-center gap-1.5">
            <Tooltip
              content="Breakdown of win rate, best/worst trades, and total transactions."
              position="top"
              unstyled
            >
              <Info className="w-3.5 h-3.5 text-purple-400/70 hover:text-purple-400 transition-colors" />
            </Tooltip>
            Trade Outcome Analysis
          </h3>
          <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">
            Out of{' '}
            <strong className="text-[var(--color-text-primary)]">{safePnlData.tradeCount}</strong>{' '}
            trades, win rate
            <strong className="text-[var(--color-text-primary)]"> {safePnlData.winRate}%</strong>.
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
          <div className="mt-4 pt-4 border-t border-[var(--color-border)] grid grid-cols-2 gap-4">
            <div>
              <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider block mb-1">
                Best Trade
              </span>
              <span className="text-xs font-bold text-emerald-500">
                {safePnlData.bestTrade?.pnl
                  ? `+${safePnlData.bestTrade.pnl.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 6 })}`
                  : '$0.00'}
              </span>
              <span className="text-[9px] text-[var(--color-text-secondary)] ml-1 flex items-center gap-1.5 mt-1">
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
                {safePnlData.worstTrade?.pnl
                  ? `${safePnlData.worstTrade.pnl.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 6 })}`
                  : '$0.00'}
              </span>
              <span className="text-[9px] text-[var(--color-text-secondary)] ml-1 flex items-center gap-1.5 mt-1">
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
    <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-3xl p-5 shadow-sm flex flex-col justify-between h-full relative overflow-hidden">
      <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-purple-500/20 via-purple-500/10 to-transparent"></div>
      <div className="flex items-center justify-start mb-4">
        <h3 className="text-xs font-black text-purple-400 uppercase tracking-widest flex items-center gap-2">
          <Tooltip
            content="Overview of your trading activity span and active days."
            position="top"
            unstyled
          >
            <Info className="w-3.5 h-3.5 text-purple-400/70 hover:text-purple-400 transition-colors" />
          </Tooltip>
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
            <line x1="16" y1="2" x2="16" y2="6"></line>
            <line x1="8" y1="2" x2="8" y2="6"></line>
            <line x1="3" y1="10" x2="21" y2="10"></line>
          </svg>
          Trading Timeline
        </h3>
      </div>

      <div className="relative pl-4 mb-6 border-l-2 border-[var(--color-border)] ml-2 space-y-4">
        <div className="relative">
          <div className="absolute -left-[23px] top-1 w-3 h-3 bg-white rounded-full border-2 border-purple-500 shadow-[0_0_8px_rgba(168,85,247,0.5)]"></div>
          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider block mb-0.5">
            First Trade
          </span>
          <span className="text-xs font-bold text-[var(--color-text-primary)]">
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
          <div className="absolute -left-[23px] top-1 w-3 h-3 bg-purple-400 rounded-full border-2 border-purple-600 shadow-[0_0_8px_rgba(168,85,247,0.5)]"></div>
          <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider block mb-0.5">
            Last Trade
          </span>
          <span className="text-xs font-bold text-[var(--color-text-primary)]">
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

      <div className="flex items-center justify-between pt-3 border-t border-[var(--color-border)]">
        <div className="text-[10px] text-[var(--color-text-secondary)]">
          Active Days:{' '}
          <strong className="text-[var(--color-text-primary)]">{safePnlData.activeDays}</strong>
        </div>
        <div className="text-[10px] text-[var(--color-text-secondary)]">
          Most Traded:{' '}
          <strong className="text-[var(--color-text-primary)]">
            {safePnlData.mostTradedAsset}
          </strong>
        </div>
      </div>
    </div>
  );

  // Parse positions for PnL Distribution (Top 5 by absolute PnL impact)
  const topAssets =
    safePnlData.positions.length > 0
      ? [...safePnlData.positions]
          .map(p => ({ ...p, totalAssetPnl: (p.realizedPnL || 0) + (p.unrealized || 0) }))
          .sort((a: any, b: any) => Math.abs(b.totalAssetPnl) - Math.abs(a.totalAssetPnl))
      : [];
  const totalAbsPnl =
    topAssets.reduce((sum: number, p: any) => sum + Math.abs(p.totalAssetPnl), 0) || 1;

  const assetAllocationSection = (
    <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-3xl p-5 sm:p-6 shadow-sm flex flex-col">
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
            const colorClass = isPositive
              ? 'bg-gradient-to-r from-emerald-500 to-teal-400 shadow-[0_0_8px_rgba(16,185,129,0.3)]'
              : 'bg-gradient-to-r from-rose-500 to-pink-500 shadow-[0_0_8px_rgba(244,63,94,0.3)]';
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
                      <span className="px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-500 text-[9px] font-bold uppercase shrink-0">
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
                    className={`font-bold shrink-0 ${isPositive ? 'text-emerald-500' : 'text-rose-500'}`}
                  >
                    {formatUsd(asset.totalAssetPnl, true)}
                  </span>
                </div>
                <div className="w-full h-2.5 bg-[var(--color-bg-tertiary)] rounded-full overflow-hidden p-0.5 border border-[var(--color-border)]">
                  <div
                    className={`h-full ${colorClass} rounded-full transition-all duration-1000`}
                    style={{ width: `${pct}%` }}
                  ></div>
                </div>
              </div>
            );
          })
        ) : (
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between items-center text-xs">
              <span className="font-bold text-[var(--color-text-primary)] flex items-center gap-1.5">
                <StellarAssetBadge asset="XLM" className="w-4 h-4 rounded-full" />
                XLM
              </span>
              <span className="font-medium text-[var(--color-text-secondary)]">$0.00 (0.0%)</span>
            </div>
            <div className="w-full h-2 bg-[var(--color-bg-tertiary)] rounded-full overflow-hidden p-0.5 border border-[var(--color-border)]">
              <div className="h-full bg-slate-500/20 rounded-full" style={{ width: '0%' }}></div>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  const detailedMetricsSection = (
    <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-sm">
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
            { label: 'Total PnL', value: safePnlData.totalPnL, signed: true },
            { label: 'Unrealized', value: safePnlData.totalUnrealized, signed: true },
            { label: 'Realized', value: safePnlData.totalRealized, signed: true },
          ].map((metric, idx) => (
            <div
              key={metric.label}
              className={`flex flex-col ${idx === 2 ? 'text-right sm:text-left' : ''}`}
            >
              <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider mb-0.5">
                {metric.label}
              </span>
              <span
                className={`text-xs sm:text-sm font-bold ${
                  Number(metric.value) > 0
                    ? 'text-emerald-500'
                    : Number(metric.value) < 0
                      ? 'text-rose-500'
                      : 'text-[var(--color-text-primary)]'
                }`}
              >
                {formatUsd(Number(metric.value), metric.signed && Number(metric.value) > 0)}
              </span>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 pt-3 border-t border-[var(--color-border)]/60">
          <div className="flex flex-col">
            <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider mb-0.5">
              USDC Spent
            </span>
            <span className="text-xs sm:text-sm font-bold text-[var(--color-text-primary)]">
              {formatUsd(Number(safePnlData.usdcSpent))}
            </span>
          </div>
          <div className="flex flex-col text-right sm:text-left">
            <span className="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider mb-0.5">
              Net USDC Flow
            </span>
            <span
              className={`text-xs sm:text-sm font-bold ${
                Number(safePnlData.netUSDCFlow) > 0
                  ? 'text-emerald-500'
                  : Number(safePnlData.netUSDCFlow) < 0
                    ? 'text-rose-500'
                    : 'text-[var(--color-text-primary)]'
              }`}
            >
              {formatUsd(Number(safePnlData.netUSDCFlow))}
            </span>
          </div>
        </div>
      </div>
    </div>
  );

  const portfolioDiagnosticsSection = (
    <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-3xl p-5 sm:p-6 shadow-sm flex flex-col gap-4">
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
          <div className="flex items-center gap-2 mb-2">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-amber-500"
            >
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
              <line x1="12" y1="9" x2="12" y2="13"></line>
              <line x1="12" y1="17" x2="12.01" y2="17"></line>
            </svg>
            <span className="text-xs font-bold text-amber-500">Low Liquidity Warning</span>
          </div>
          <p className="text-[10px] text-amber-500/80 mb-2">
            The following assets have very low trading volume. Values may be inaccurate.
          </p>
          <div className="flex flex-wrap gap-2">
            {safePnlData.lowLiquidityAssets.map((asset: any, idx: number) => (
              <span
                key={idx}
                className="bg-amber-500/20 text-amber-600 dark:text-amber-400 text-[10px] px-2 py-1 rounded-md font-bold"
              >
                {asset.asset}
              </span>
            ))}
          </div>
        </div>
      )}

      {Object.keys(safePnlData.autoCostBasis).length > 0 && (
        <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-3">
          <div className="flex items-center gap-2 mb-2">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-blue-500"
            >
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="12" y1="16" x2="12" y2="12"></line>
              <line x1="12" y1="8" x2="12.01" y2="8"></line>
            </svg>
            <span className="text-xs font-bold text-blue-500">Auto Cost Basis</span>
          </div>
          <p className="text-[10px] text-blue-500/80 mb-2">
            Cost basis was auto-estimated for some assets due to missing historical data.
          </p>
          <div className="text-[10px] text-blue-500 font-medium">
            {Object.keys(safePnlData.autoCostBasis).length} assets estimated
          </div>
        </div>
      )}

      {safePnlData.lowLiquidityAssets.length === 0 &&
        Object.keys(safePnlData.autoCostBasis).length === 0 && (
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-500/5 border border-emerald-500/15 text-[11px] text-emerald-500 font-medium">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
            <span>All diagnostics healthy (0 anomalies)</span>
          </div>
        )}

      <div className="grid grid-cols-2 gap-2 mt-2 pt-4 border-t border-[var(--color-border)]">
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
    <div className="rounded-2xl sm:rounded-3xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] flex flex-col shadow-sm h-[440px] sm:h-[460px] overflow-hidden">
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

  const displayNetWorth = isViewingPublicAddress
    ? safePnlData.positions?.reduce((sum: number, pos: any) => sum + (pos.currentValue || 0), 0) ||
      safePnlData.totalPortfolioValue
    : stellarTotal || safePnlData.totalPortfolioValue || 0;

  const desktopKpiStrip = (
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5 w-full">
      <div className="rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)] p-4 relative overflow-hidden">
        <div
          className={`absolute -top-8 -right-8 w-24 h-24 rounded-full blur-2xl opacity-20 pointer-events-none ${
            safePnlData.totalPnL >= 0 ? 'bg-emerald-500' : 'bg-rose-500'
          }`}
        />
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
        <div className="flex items-center gap-3 mt-2 pt-2 border-t border-[var(--color-border)] text-[10px] text-[var(--color-text-secondary)]">
          <span>
            Realized:{' '}
            <strong
              className={safePnlData.totalRealized >= 0 ? 'text-emerald-500' : 'text-rose-500'}
            >
              {formatUsd(safePnlData.totalRealized, true)}
            </strong>
          </span>
          <span>
            Unrealized:{' '}
            <strong className="text-[var(--color-text-primary)]">
              {formatUsd(safePnlData.totalUnrealized)}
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
          className={`text-2xl font-black tracking-tight ${
            safePnlData.totalPnL > 0
              ? 'text-emerald-500'
              : safePnlData.totalPnL < 0
                ? 'text-rose-500'
                : 'text-[var(--color-text-primary)]'
          }`}
        >
          {formatUsd(safePnlData.totalPnL, safePnlData.totalPnL !== 0)}
        </div>
        <div className="flex items-center gap-3 mt-2 pt-2 border-t border-[var(--color-border)] text-[10px] text-[var(--color-text-secondary)]">
          <span>
            Spent:{' '}
            <strong className="text-[var(--color-text-primary)]">
              {formatUsd(safePnlData.usdcSpent)}
            </strong>
          </span>
          <span>
            Net Flow:{' '}
            <strong className="text-[var(--color-text-primary)]">
              {formatUsd(safePnlData.netUSDCFlow)}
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
            : formatUsd(
                safePnlData.positions.reduce(
                  (s: number, p: any) => s + Number(p.currentValue || 0),
                  0
                )
              )}
        </div>
        <div className="flex items-center gap-3 mt-2 pt-2 border-t border-[var(--color-border)] text-[10px] text-[var(--color-text-secondary)]">
          <span>
            Yield:{' '}
            <strong className={totalDefiPnl >= 0 ? 'text-emerald-500' : 'text-rose-500'}>
              {formatUsd(totalDefiPnl, true)}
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
        <div className="flex items-center gap-3 mt-2 pt-2 border-t border-[var(--color-border)] text-[10px] text-[var(--color-text-secondary)]">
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
    <div className="flex flex-col gap-2.5 w-full bg-[var(--color-bg-secondary)] border border-[var(--color-border)] p-3.5 rounded-xl shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-black text-[var(--color-text-primary)] tracking-tight">
          Stellar Portfolio
        </h2>
        {stellarPnlData && (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-[9px] font-bold text-emerald-500 uppercase tracking-wider shrink-0">
            <span className="relative flex h-1.5 w-1.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500"></span>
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
            className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-all cursor-pointer ${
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
          {(
            [
              { id: '1w', label: '1W' },
              { id: '1m', label: '1M' },
              { id: '2m', label: '2M' },
              { id: '3m', label: '3M' },
            ] as const
          ).map(tf => (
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
                  ? 'bg-brand text-white shadow-sm'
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
              Export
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
              className="w-full bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded-xl py-2 px-3 text-xs text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] focus:outline-none focus:border-brand-primary/50"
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
              max={toDate || undefined}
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
              max={new Date().toISOString().split('T')[0]}
            />
          </div>
        </div>
      )}
    </div>
  );

  if (loadingStellarPnl) {
    return (
      <div className="relative flex flex-col gap-4 lg:gap-6 w-full max-w-[1600px] mx-auto pb-24 pt-2 sm:pt-4 px-3 sm:px-4 lg:px-6 min-h-screen font-sans">
        {isMobile ? mobileAppHeader : headerControls}

        <div className="absolute inset-0 top-40 z-10 flex flex-col items-center justify-start pointer-events-none mt-16">
          <div className="flex flex-col items-center text-center">
            <div className="w-14 h-14 relative mb-6">
              <div className="absolute inset-0 border-4 border-[var(--color-border)] rounded-full"></div>
              <div className="absolute inset-0 border-4 border-brand-primary border-t-transparent rounded-full animate-spin"></div>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-[var(--color-text-primary)] mb-2 tracking-tight">
              Analyzing Portfolio...
            </h2>
            <p className="text-[var(--color-text-secondary)] font-medium max-w-[320px] text-sm leading-relaxed">
              We are collecting heavy data and crunching the numbers for your trades. This could
              take a moment.
            </p>
          </div>
        </div>

        <div className="flex flex-col xl:flex-row gap-6 w-full opacity-30 animate-pulse pointer-events-none blur-[2px] select-none">
          <div className="w-full xl:w-8/12 flex flex-col gap-6">
            <div className="h-[400px] bg-[var(--color-bg-secondary)] rounded-3xl border border-[var(--color-border)] shadow-sm"></div>
            <div className="h-[300px] bg-[var(--color-bg-secondary)] rounded-3xl border border-[var(--color-border)] shadow-sm"></div>
          </div>
          <div className="w-full xl:w-4/12 flex flex-col gap-6">
            <div className="h-[160px] bg-[var(--color-bg-secondary)] rounded-3xl border border-[var(--color-border)] shadow-sm"></div>
            <div className="h-[220px] bg-[var(--color-bg-secondary)] rounded-3xl border border-[var(--color-border)] shadow-sm"></div>
            <div className="h-[400px] bg-[var(--color-bg-secondary)] rounded-3xl border border-[var(--color-border)] shadow-sm"></div>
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
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="shrink-0"
              >
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="12" y1="8" x2="12" y2="12"></line>
                <line x1="12" y1="16" x2="12.01" y2="16"></line>
              </svg>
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

            <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--color-bg-secondary)]/90 backdrop-blur-md border border-[var(--color-border)] sticky top-2 z-20 shadow-md">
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
                      ? 'bg-brand text-white shadow-sm'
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
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-1 p-1 rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)]">
                    {(
                      [
                        { id: 'all', label: 'All Activity' },
                        {
                          id: 'positions',
                          label: `Open Positions (${safePnlData.positions.length})`,
                        },
                        { id: 'trades', label: `Trades (${reversedTrades.length})` },
                        { id: 'disposals', label: `Disposals (${safePnlData.disposals.length})` },
                      ] as const
                    ).map(tab => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setDesktopActivityTab(tab.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          desktopActivityTab === tab.id
                            ? 'bg-brand text-white shadow-sm'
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

      {/* Modals */}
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
            stellarTimeframe === 'custom',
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
