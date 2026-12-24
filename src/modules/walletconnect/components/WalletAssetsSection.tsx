import {
  AlertCircle,
  ArrowUpRight,
  ChevronDown,
  Clock,
  MoreHorizontal,
  RefreshCw,
  Search,
  Wallet,
  X,
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { AutoSizer } from 'react-virtualized-auto-sizer';
import { FixedSizeList } from 'react-window';
import { useShallow } from 'zustand/react/shallow';

import RecentActivityPanel from '../../../components/dashboard/RecentActivityPanel';
import { useHideBalance } from '../../../components/dashboard/useHideBalance';
import { ROUTES } from '../../../constants/routes';
import { getChainLogoUrl } from '../../evm/utils/Chainregistry';
import { useWalletAssets } from '../hooks/useWalletAssets';
import { type Asset } from '../store/portfolioStore';
import type { ProviderStatus } from '../store/portfolioStore';
import { useWalletStore } from '../store/walletConnectStore';
import { portfolioUtils } from '../utils/portfolioUtils';

const ROW_HEIGHT = 64;
const MAX_LIST_HEIGHT = 540;

const formatRelativeTime = (ms: number): string => {
  const diff = Math.max(0, Date.now() - ms);
  const secs = Math.floor(diff / 1000);
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
};

const PROVIDER_LABELS: Record<string, string> = {
  evm: 'EVM',
  stellar: 'Stellar',
  dydx: 'dYdX',
};

const ProviderStaleBanners = ({
  providerStatus,
  onRetry,
  isRetrying,
}: {
  providerStatus: Record<string, ProviderStatus>;
  onRetry: () => void;
  isRetrying: boolean;
}) => {
  const staleProviders = Object.entries(providerStatus).filter(([, ps]) => ps.status === 'stale');

  if (staleProviders.length === 0) return null;

  return (
    <div className="flex flex-col gap-1.5 px-4 py-2.5 border-b border-[var(--color-border)]/45 bg-amber-500/5">
      {staleProviders.map(([id, ps]) => (
        <div key={id} className="flex items-center gap-2 text-xs">
          <Clock size={12} className="text-amber-400 shrink-0" />
          <span className="font-medium flex-1 text-amber-400/90">
            <span className="font-semibold">{PROVIDER_LABELS[id] ?? id}</span>
            {' data outdated'}
            {ps.lastSuccess && (
              <span className="font-normal opacity-75">
                {' · last synced '}
                {formatRelativeTime(ps.lastSuccess)}
              </span>
            )}
          </span>
          <button
            type="button"
            onClick={onRetry}
            disabled={isRetrying}
            className="flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-500/15 text-amber-400 hover:bg-amber-500/25 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw size={10} className={isRetrying ? 'animate-spin' : ''} />
            Retry
          </button>
        </div>
      ))}
    </div>
  );
};

const getChainIcon = (asset: Asset): string | undefined => {
  const chainId =
    asset.chainType === 'stellar'
      ? asset.chainName?.toLowerCase().includes('testnet')
        ? 'testnet'
        : 'pubnet'
      : asset.chainId;
  return getChainLogoUrl(chainId || 0);
};

const Shimmer = ({ className = 'h-4 w-16' }: { className?: string }) => (
  <div className={`${className} bg-[var(--color-bg-tertiary)] animate-pulse rounded-md`} />
);

const canTradeAsset = (asset: Asset): boolean => {
  if (asset.chainType === 'stellar') return true;
  if (asset.chainType === 'evm') return true;
  return false;
};

const MobileActionSheet = ({
  asset,
  isOpen,
  onClose,
  onTrade,
  onPerp,
  onSend,
  onReceive,
  hideBalance,
}: {
  asset: Asset;
  isOpen: boolean;
  onClose: () => void;
  onTrade: () => void;
  onPerp: () => void;
  onSend: () => void;
  onReceive: () => void;
  hideBalance: boolean;
}) => {
  const canTrade = canTradeAsset(asset);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const actions = [
    ...(canTrade ? [{ label: 'Spot', fn: onTrade }] : []),
    { label: 'Perp', fn: onPerp },
    { label: 'Receive', fn: onReceive },
    { label: 'Send', fn: onSend },
  ];

  return ReactDOM.createPortal(
    <div
      className="lg:hidden fixed inset-0 z-[9999] flex flex-col justify-end bg-black/60 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 16px)' }}
        className="bg-[var(--color-bg-secondary)] border-t border-[var(--color-border)] rounded-t-3xl"
      >
        <div className="flex justify-center pt-3 pb-2">
          <div className="w-10 h-1 rounded-full bg-[var(--color-border-dark)]" />
        </div>

        <div className="flex items-center gap-3 px-5 py-3.5 border-b border-[var(--color-border)]/45">
          <div className="relative shrink-0">
            <img
              src={
                asset.image ||
                `https://ui-avatars.com/api/?name=${encodeURIComponent(asset.symbol)}&background=random`
              }
              className="w-10 h-10 rounded-full object-cover bg-[var(--color-bg-tertiary)]"
              alt={asset.symbol}
              onError={e => {
                e.currentTarget.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(asset.symbol)}&background=random`;
              }}
            />
            <div className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[var(--color-bg-secondary)] border border-[var(--color-border)] flex items-center justify-center">
              {getChainIcon(asset) ? (
                <img
                  src={getChainIcon(asset)}
                  alt={asset.chainName}
                  className="w-2.5 h-2.5 rounded-full"
                />
              ) : (
                <span className="text-[7px] font-bold text-[var(--color-text-muted)]">
                  {asset.chainName?.[0]}
                </span>
              )}
            </div>
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-[var(--color-text-primary)] text-base leading-tight">
              {asset.symbol}
            </p>
            <p className="text-xs text-[var(--color-text-muted)] truncate">{asset.chainName}</p>
          </div>
          <div className="ml-auto text-right tabular-nums">
            <p className="font-semibold text-[var(--color-text-primary)] text-sm leading-tight">
              {hideBalance ? '••••' : portfolioUtils.formatBalance(asset.balance)}
            </p>
            <p className="text-xs text-[var(--color-text-muted)]">
              {hideBalance
                ? '••••'
                : portfolioUtils.formatUSD((asset.balance || 0) * (asset.current_price || 0))}
            </p>
          </div>
        </div>

        <div
          className="grid gap-2 px-4 py-4"
          style={{
            gridTemplateColumns: `repeat(${actions.length}, minmax(0, 1fr))`,
          }}
        >
          {actions.map(({ label, fn }) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                onClose();
                fn();
              }}
              className="py-2.5 rounded-xl bg-[var(--color-bg-tertiary)] border border-[var(--color-border)]/70 hover:bg-[var(--color-bg-hover)] text-[var(--color-text-primary)] font-semibold text-xs transition-colors cursor-pointer"
            >
              {label}
            </button>
          ))}
        </div>

        <div className="px-4 pb-3">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 rounded-xl text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] font-medium text-sm transition-colors cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

// Desktop portaled dropdown so rows inside virtualized list never clip the menu
const AssetMoreActions = ({
  onSend,
  onReceive,
  onOpenChange,
}: {
  onSend: () => void;
  onReceive: () => void;
  onOpenChange?: (open: boolean) => void;
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onOpenChange?.(isOpen);
  }, [isOpen, onOpenChange]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        btnRef.current &&
        !btnRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    };
    const close = () => setIsOpen(false);
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [isOpen]);

  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isOpen && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect();
      const menuWidth = 132;
      const openUp = window.innerHeight - rect.bottom < 100;
      setCoords({
        top: openUp ? rect.top - 84 : rect.bottom + 4,
        left: Math.max(8, rect.right - menuWidth),
      });
    }
    setIsOpen(v => !v);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        aria-label="More actions"
        className={`w-7 h-7 flex items-center justify-center rounded-lg text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-tertiary)] transition-colors cursor-pointer ${
          isOpen ? 'bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)]' : ''
        }`}
      >
        <MoreHorizontal size={16} />
      </button>
      {isOpen &&
        coords &&
        ReactDOM.createPortal(
          <div
            ref={menuRef}
            style={{ position: 'fixed', top: coords.top, left: coords.left, width: 132 }}
            className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-xl shadow-xl z-[9999] flex flex-col py-1"
          >
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                setIsOpen(false);
                onReceive();
              }}
              className="px-3.5 py-2 text-left text-xs font-medium hover:bg-[var(--color-bg-hover)] text-[var(--color-text-primary)] transition-colors cursor-pointer"
            >
              Receive
            </button>
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                setIsOpen(false);
                onSend();
              }}
              className="px-3.5 py-2 text-left text-xs font-medium hover:bg-[var(--color-bg-hover)] text-[var(--color-text-primary)] transition-colors cursor-pointer"
            >
              Send
            </button>
          </div>,
          document.body
        )}
    </>
  );
};

// Flat hairline-divided Asset Row
const AssetRow = memo(
  ({
    asset,
    onTrade,
    onPerp,
    onSend,
    onReceive,
    hideBalance,
    isLast,
    style,
  }: {
    asset: Asset;
    onTrade: (asset: Asset) => void;
    onPerp: (asset: Asset) => void;
    onSend: (asset: Asset) => void;
    onReceive: (asset: Asset) => void;
    hideBalance: boolean;
    isLast: boolean;
    style?: React.CSSProperties;
  }) => {
    const [sheetOpen, setSheetOpen] = useState(false);
    const [menuOpen, setMenuOpen] = useState(false);
    const isPriceLoading = asset.current_price === 0 && (asset.balance || 0) > 0;
    const isBalanceLoading = asset.balance === null;
    const usdValue = (asset.balance || 0) * (asset.current_price || 0);
    const canTrade = canTradeAsset(asset);
    const changePct = asset.price_change_percentage_24h || 0;
    const isGain = changePct >= 0;

    return (
      <>
        <div
          style={{
            ...style,
            boxSizing: 'border-box',
            zIndex: menuOpen ? 50 : 'auto',
          }}
        >
          <div
            onClick={() => {
              if (window.innerWidth < 1024) setSheetOpen(true);
            }}
            className={`grid grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(180px,1.5fr)_104px_80px_minmax(112px,1fr)_124px] items-center gap-3 h-full px-3.5 sm:px-5 hover:bg-[var(--color-bg-hover)]/65 transition-colors cursor-pointer lg:cursor-default group ${
              isLast ? '' : 'border-b border-[var(--color-border)]/35'
            }`}
          >
            {/* Asset */}
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative shrink-0">
                <img
                  src={
                    asset.image ||
                    `https://ui-avatars.com/api/?name=${encodeURIComponent(asset.symbol)}&background=random`
                  }
                  className="w-8 h-8 rounded-full bg-[var(--color-bg-tertiary)] object-cover"
                  alt={asset.symbol}
                  onError={e => {
                    e.currentTarget.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(asset.symbol)}&background=random`;
                  }}
                />
                <div className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[var(--color-bg-secondary)] border border-[var(--color-border)] flex items-center justify-center">
                  {getChainIcon(asset) ? (
                    <img
                      src={getChainIcon(asset)}
                      alt={asset.chainName}
                      className="w-2.5 h-2.5 rounded-full"
                    />
                  ) : (
                    <span className="text-[6px] font-bold text-[var(--color-text-muted)]">
                      {asset.chainType === 'stellar' ? asset.chainId : asset.chainName?.[0] || '?'}
                    </span>
                  )}
                </div>
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-[13.5px] text-[var(--color-text-primary)] truncate">
                    {asset.symbol}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--color-text-muted)]">
                  <span className="truncate">{asset.chainName}</span>
                  <span className="lg:hidden opacity-60">·</span>
                  <span className="lg:hidden tabular-nums">
                    {isPriceLoading
                      ? '—'
                      : `$${asset.current_price?.toLocaleString(undefined, { maximumFractionDigits: 2 })}`}
                  </span>
                  {!isPriceLoading && changePct !== 0 && (
                    <span
                      className={`lg:hidden font-medium tabular-nums ${
                        isGain ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {isGain ? '+' : ''}
                      {changePct.toFixed(2)}%
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Desktop Price */}
            <div className="hidden lg:flex justify-end tabular-nums text-[13px] text-[var(--color-text-secondary)]">
              {isPriceLoading ? (
                <Shimmer className="h-3.5 w-14" />
              ) : (
                `$${asset.current_price?.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
              )}
            </div>

            {/* Desktop 24h Change */}
            <div className="hidden lg:flex justify-end tabular-nums">
              {isPriceLoading ? (
                <Shimmer className="h-3.5 w-12" />
              ) : changePct !== 0 ? (
                <span
                  className={`text-xs font-semibold ${
                    isGain ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {isGain ? '+' : ''}
                  {changePct.toFixed(2)}%
                </span>
              ) : (
                <span className="text-xs text-[var(--color-text-muted)]">0.00%</span>
              )}
            </div>

            {/* Balance & USD Value */}
            <div className="text-right tabular-nums shrink-0">
              {isBalanceLoading ? (
                <>
                  <Shimmer className="h-3.5 w-14 ml-auto mb-1" />
                  <Shimmer className="h-3 w-10 ml-auto" />
                </>
              ) : (
                <>
                  <div className="text-[13px] font-semibold text-[var(--color-text-primary)] leading-tight">
                    {hideBalance ? '••••' : portfolioUtils.formatUSD(usdValue)}
                  </div>
                  <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5 leading-tight">
                    {hideBalance
                      ? '••••'
                      : `${portfolioUtils.formatBalance(asset.balance)} ${asset.symbol}`}
                  </div>
                </>
              )}
            </div>

            {/* Desktop Ghost Actions */}
            <div className="hidden lg:flex items-center justify-end gap-1 shrink-0">
              {canTrade && (
                <button
                  type="button"
                  onClick={() => onTrade(asset)}
                  className="px-2.5 py-1 text-[11.5px] font-medium rounded-lg text-[var(--color-text-secondary)] hover:text-white hover:bg-[var(--color-brand-primary)] transition-colors cursor-pointer"
                >
                  Spot
                </button>
              )}
              <button
                type="button"
                onClick={() => onPerp(asset)}
                className="px-2.5 py-1 text-[11.5px] font-medium rounded-lg text-[var(--color-text-secondary)] hover:text-white hover:bg-[var(--color-brand-primary)] transition-colors cursor-pointer"
              >
                Perp
              </button>
              <AssetMoreActions
                onSend={() => onSend(asset)}
                onReceive={() => onReceive(asset)}
                onOpenChange={setMenuOpen}
              />
            </div>
          </div>
        </div>

        <MobileActionSheet
          asset={asset}
          isOpen={sheetOpen}
          onClose={() => setSheetOpen(false)}
          onTrade={() => onTrade(asset)}
          onPerp={() => onPerp(asset)}
          onSend={() => onSend(asset)}
          onReceive={() => onReceive(asset)}
          hideBalance={hideBalance}
        />
      </>
    );
  }
);

AssetRow.displayName = 'AssetRow';

const SkeletonRows = () => (
  <div className="flex flex-col divide-y divide-[var(--color-border)]/35">
    {[1, 2, 3, 4, 5].map(i => (
      <div key={i} className="flex items-center gap-3 px-4 sm:px-5 py-3.5">
        <Shimmer className="w-8 h-8 rounded-full shrink-0" />
        <div className="flex-1">
          <Shimmer className="h-3.5 w-16 mb-1.5" />
          <Shimmer className="h-3 w-24" />
        </div>
        <div className="hidden lg:block">
          <Shimmer className="h-3.5 w-14" />
        </div>
        <div>
          <Shimmer className="h-3.5 w-14 ml-auto mb-1.5" />
          <Shimmer className="h-3 w-12 ml-auto" />
        </div>
      </div>
    ))}
  </div>
);

const WalletAssetsSection = () => {
  const { t } = useTranslation('trading');
  const navigate = useNavigate();
  const [hideBalance] = useHideBalance();

  const [activeTab, setActiveTab] = useState<'tokens' | 'activity'>('tokens');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedChain, setSelectedChain] = useState<string>('all');

  const { network, connectedWallets, openModal } = useWalletStore(
    useShallow(s => ({
      network: s.network,
      connectedWallets: s.connectedWallets,
      openModal: s.openModal,
    }))
  );
  const { assets, loading, isRefreshing, hasError, errorMessage, providerStatus, refetch } =
    useWalletAssets(network);

  const hasAnyConnectedWallet = useMemo(
    () => Object.values(connectedWallets).some(w => !!w?.address),
    [connectedWallets]
  );

  const positiveAssets = useMemo(() => assets.filter(asset => (asset.balance || 0) > 0), [assets]);

  const availableChains = useMemo(() => {
    const names = new Set<string>();
    positiveAssets.forEach(a => {
      if (a.chainName) names.add(a.chainName);
    });
    return Array.from(names).sort();
  }, [positiveAssets]);

  const effectiveChain =
    selectedChain !== 'all' && !availableChains.includes(selectedChain) ? 'all' : selectedChain;

  const displayedAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return positiveAssets.filter(asset => {
      if (effectiveChain !== 'all' && asset.chainName !== effectiveChain) return false;
      if (!q) return true;
      return (
        asset.symbol?.toLowerCase().includes(q) ||
        asset.name?.toLowerCase().includes(q) ||
        asset.chainName?.toLowerCase().includes(q)
      );
    });
  }, [positiveAssets, effectiveChain, searchQuery]);

  const handleTrade = useCallback(
    (asset: Asset) => {
      navigate(ROUTES.TRADING_EVM_SWAP, { state: { selectedAsset: asset } });
    },
    [navigate]
  );

  const handleSend = useCallback(
    (asset: Asset) => {
      const chainId = asset.chainType === 'stellar' ? 'stellar' : asset.chainId;
      navigate(`${ROUTES.SEND}?asset=${asset.symbol}&chainId=${chainId}`);
    },
    [navigate]
  );

  const handleReceive = useCallback(
    (asset: Asset) => {
      const chainId = asset.chainType === 'stellar' ? 'stellar' : asset.chainId;
      navigate(`${ROUTES.RECEIVE}?asset=${asset.symbol}&chainId=${chainId}`);
    },
    [navigate]
  );

  const handlePerp = useCallback(
    (_asset: Asset) => {
      if (_asset.chainType === 'stellar') {
        navigate(`${ROUTES.TRADING_EVM_SWAP}?asset=${_asset.symbol}`);
        return;
      }
      navigate(ROUTES.TRADING_PERPS);
    },
    [navigate]
  );

  const Row = useCallback(
    ({ index, style }: { index: number; style: React.CSSProperties }) => (
      <AssetRow
        asset={displayedAssets[index]}
        onTrade={handleTrade}
        onPerp={handlePerp}
        onSend={handleSend}
        onReceive={handleReceive}
        hideBalance={hideBalance}
        isLast={index === displayedAssets.length - 1}
        style={style}
      />
    ),
    [displayedAssets, handleTrade, handlePerp, handleSend, handleReceive, hideBalance]
  );

  const listHeight = Math.min(Math.max(displayedAssets.length, 1) * ROW_HEIGHT, MAX_LIST_HEIGHT);

  return (
    <section className="min-w-0 rounded-2xl border border-[var(--color-border)]/70 bg-[var(--color-bg-secondary)] overflow-hidden">
      {/* Tabs + Portfolio / History link */}
      <div className="flex items-center justify-between gap-3 px-4 sm:px-5 border-b border-[var(--color-border)]/50">
        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={() => setActiveTab('tokens')}
            className={`relative py-3 text-[13px] font-semibold transition-colors flex items-center gap-2 cursor-pointer outline-none ${
              activeTab === 'tokens'
                ? 'text-[var(--color-text-primary)]'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            <span>Tokens</span>
            {positiveAssets.length > 0 && (
              <span className="text-[11px] font-medium tabular-nums px-1.5 py-0.5 rounded-full bg-[var(--color-bg-tertiary)] text-[var(--color-text-muted)]">
                {positiveAssets.length}
              </span>
            )}
            {activeTab === 'tokens' && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] rounded-t-full bg-[var(--color-brand-primary)]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('activity')}
            className={`relative py-3 text-[13px] font-semibold transition-colors cursor-pointer outline-none ${
              activeTab === 'activity'
                ? 'text-[var(--color-text-primary)]'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            <span>{t('dashboard.activity')}</span>
            {activeTab === 'activity' && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] rounded-t-full bg-[var(--color-brand-primary)]" />
            )}
          </button>
        </div>

        {hasAnyConnectedWallet && (
          <button
            type="button"
            onClick={() =>
              navigate(activeTab === 'activity' ? ROUTES.TRANSACTIONS : ROUTES.PORTFOLIO)
            }
            className="hidden sm:inline-flex items-center gap-1 text-xs font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
          >
            <span>
              {activeTab === 'activity' ? 'Full History' : t('dashboard.viewFullPortfolio')}
            </span>
            <ArrowUpRight size={13} />
          </button>
        )}
      </div>

      {activeTab === 'activity' ? (
        <RecentActivityPanel />
      ) : (
        <>
          {/* Compact Filter Toolbar (Search + Network) */}
          {positiveAssets.length > 0 && (
            <div className="flex items-center gap-2 px-3.5 sm:px-5 py-2.5 sm:py-3 border-b border-[var(--color-border)]/45">
              <div className="relative flex-1 min-w-0 sm:max-w-xs">
                <Search
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] pointer-events-none"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search token or chain..."
                  aria-label="Search token or chain"
                  className="w-full h-8 pl-8 pr-7 rounded-lg bg-[var(--color-bg-tertiary)]/80 border border-[var(--color-border)]/70 focus:border-[var(--color-brand-primary)] text-xs text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] outline-none transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              {availableChains.length > 1 && (
                <div className="relative shrink-0">
                  <select
                    value={effectiveChain}
                    onChange={e => setSelectedChain(e.target.value)}
                    aria-label="Filter by network"
                    className="appearance-none h-8 pl-2.5 sm:pl-3 pr-6 sm:pr-7 max-w-[136px] sm:max-w-none truncate rounded-lg bg-[var(--color-bg-tertiary)]/80 border border-[var(--color-border)]/70 hover:border-[var(--color-border-dark)] text-xs font-medium text-[var(--color-text-primary)] outline-none cursor-pointer transition-colors"
                  >
                    <option value="all">All ({availableChains.length})</option>
                    {availableChains.map(chain => (
                      <option key={chain} value={chain}>
                        {chain}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={13}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] pointer-events-none"
                  />
                </div>
              )}
            </div>
          )}

          {/* Per-provider stale banners */}
          <ProviderStaleBanners
            providerStatus={providerStatus}
            onRetry={refetch}
            isRetrying={isRefreshing}
          />

          {/* Desktop Column Headers */}
          {displayedAssets.length > 0 && (
            <div className="hidden lg:grid grid-cols-[minmax(180px,1.5fr)_104px_80px_minmax(112px,1fr)_124px] items-center gap-3 px-5 py-2.5 border-b border-[var(--color-border)]/45 text-[11px] font-medium uppercase tracking-wider text-[var(--color-text-muted)]">
              <div>Asset</div>
              <div className="text-right">Price</div>
              <div className="text-right">24h</div>
              <div className="text-right">Balance</div>
              <div className="text-right">Actions</div>
            </div>
          )}

          {/* Table Body */}
          {hasError && positiveAssets.length === 0 ? (
            <div className="px-5 py-16 text-center flex flex-col items-center">
              <AlertCircle className="w-9 h-9 text-rose-400 mb-3 opacity-80" />
              <h4 className="font-semibold text-[var(--color-text-primary)] mb-1">
                Connection issue
              </h4>
              <p className="text-xs text-[var(--color-text-muted)] mb-5 max-w-xs">
                {errorMessage || 'Unable to sync portfolio. Check your connection and try again.'}
              </p>
              <button
                type="button"
                onClick={refetch}
                disabled={loading}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[var(--color-brand-primary)] hover:bg-[var(--color-brand-primary-hover)] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                {loading ? 'Refreshing…' : 'Retry'}
              </button>
            </div>
          ) : positiveAssets.length === 0 && loading ? (
            <SkeletonRows />
          ) : positiveAssets.length === 0 ? (
            <div className="px-5 py-16 text-center flex flex-col items-center">
              <div className="w-12 h-12 rounded-full bg-[var(--color-bg-tertiary)] border border-[var(--color-border)]/60 flex items-center justify-center mb-4">
                <Wallet size={20} className="text-[var(--color-text-muted)]" />
              </div>
              <p className="font-semibold text-sm text-[var(--color-text-primary)] mb-1">
                {hasAnyConnectedWallet ? t('dashboard.noAssets') : t('dashboard.connectToView')}
              </p>
              <p className="text-xs text-[var(--color-text-muted)] mb-5 max-w-xs">
                {hasAnyConnectedWallet
                  ? t('dashboard.noBalancesDesc')
                  : t('dashboard.connectToViewDesc')}
              </p>
              {hasAnyConnectedWallet ? (
                <button
                  type="button"
                  onClick={() => navigate(ROUTES.MY_ASSETS)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[var(--color-text-primary)] font-semibold text-xs bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] hover:bg-[var(--color-bg-hover)] transition-colors cursor-pointer"
                >
                  <span>{t('dashboard.viewFullPortfolio')}</span>
                  <ArrowUpRight size={13} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={openModal}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--color-brand-primary)] hover:bg-[var(--color-brand-primary-hover)] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Wallet size={14} />
                  {t('wallet.connectWallet')}
                </button>
              )}
            </div>
          ) : displayedAssets.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-sm font-medium text-[var(--color-text-primary)] mb-1">
                No matching tokens
              </p>
              <p className="text-xs text-[var(--color-text-muted)] mb-4">
                Try a different symbol or reset your filters.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedChain('all');
                }}
                className="px-4 py-1.5 rounded-full text-xs font-medium bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition-colors cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="w-full" style={{ height: listHeight }}>
              <AutoSizer
                renderProp={({ height, width }) => (
                  <FixedSizeList
                    height={height || 0}
                    itemCount={displayedAssets.length}
                    itemSize={ROW_HEIGHT}
                    width={width || 0}
                    className="hide-scrollbar"
                  >
                    {Row}
                  </FixedSizeList>
                )}
              />
            </div>
          )}

          {isRefreshing && assets.length > 0 && (
            <div className="flex items-center justify-center gap-2 py-2 border-t border-[var(--color-border)]/45">
              <RefreshCw size={11} className="animate-spin text-[var(--color-text-muted)]" />
              <span className="text-[10px] uppercase tracking-widest font-semibold text-[var(--color-text-muted)]">
                Updating…
              </span>
            </div>
          )}
        </>
      )}
    </section>
  );
};

export default memo(WalletAssetsSection);
