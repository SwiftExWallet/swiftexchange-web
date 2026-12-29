import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Clock,
  CreditCard,
  Eye,
  EyeOff,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { FC, JSX } from 'react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { ROUTES } from '@/constants/routes';
import { useAssetSelectorModal } from '@/modules/commonfeature/components/useAssetSelectorModal';
import { usePortfolioStore } from '@/modules/walletconnect/store/portfolioStore';
import { useWalletStore } from '@/modules/walletconnect/store/walletConnectStore';
import { portfolioUtils } from '@/modules/walletconnect/utils/portfolioUtils';

import { useHideBalance } from './useHideBalance';

interface Action {
  name: string;
  icon: JSX.Element;
  mobileIcon: JSX.Element;
  primary?: boolean;
  to?: string;
  onClick?: () => void;
}

const QuickActions: FC = () => {
  const { t } = useTranslation('trading');
  const { openAssetSelector } = useAssetSelectorModal();
  const [hideBalance, toggleHideBalance] = useHideBalance();

  const network = useWalletStore(state => state.network);
  const connectedWallets = useWalletStore(state => state.connectedWallets);
  const assets = usePortfolioStore(state => state.assets);
  const loading = usePortfolioStore(state => state.isLoading);
  const isRefreshing = usePortfolioStore(state => state.isFetching);
  const refreshAssets = usePortfolioStore(state => state.refreshAssets);

  const filteredAssets = useMemo(() => assets.filter(asset => (asset.balance || 0) > 0), [assets]);
  const totalValue = useMemo(
    () => portfolioUtils.calculateTotalUSD(filteredAssets),
    [filteredAssets]
  );
  const portfolioChange = useMemo(
    () => portfolioUtils.calculatePortfolioChange(filteredAssets),
    [filteredAssets]
  );
  const isPositive = portfolioChange >= 0;

  const actions: Action[] = [
    {
      name: t('dashboard.buy'),
      icon: <CreditCard size={14} strokeWidth={2} />,
      mobileIcon: <CreditCard size={18} strokeWidth={1.9} />,
      primary: true,
      to: ROUTES.TRADING_EVM_FIAT,
    },
    {
      name: t('dashboard.swap'),
      icon: <ArrowLeftRight size={14} strokeWidth={2} />,
      mobileIcon: <ArrowLeftRight size={18} strokeWidth={1.9} />,
      to: ROUTES.TRADING_EVM_SWAP,
    },
    {
      name: t('dashboard.send'),
      icon: <ArrowUpRight size={14} strokeWidth={2} />,
      mobileIcon: <ArrowUpRight size={18} strokeWidth={1.9} />,
      onClick: () => openAssetSelector('SEND'),
    },
    {
      name: t('dashboard.receive'),
      icon: <ArrowDownLeft size={14} strokeWidth={2} />,
      mobileIcon: <ArrowDownLeft size={18} strokeWidth={1.9} />,
      onClick: () => openAssetSelector('RECEIVE'),
    },
    {
      name: t('dashboard.activity'),
      icon: <Clock size={14} strokeWidth={2} />,
      mobileIcon: <Clock size={18} strokeWidth={1.9} />,
      to: ROUTES.TRANSACTIONS,
    },
  ];

  return (
    <section
      aria-label={t('dashboard.portfolio')}
      className="rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)]/70 p-4 sm:px-5 sm:py-4 flex flex-col gap-3.5 xl:flex-row xl:items-center xl:justify-between"
    >
      {/* Left: Compact Hero Balance */}
      <div className="flex items-start justify-between gap-3 xl:justify-start">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              {t('dashboard.portfolio')}
            </span>
            {!loading && filteredAssets.length > 0 && (
              <span
                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10.5px] font-semibold tabular-nums leading-none ${
                  isPositive ? 'bg-emerald-500/10 text-emerald-400' : 'bg-rose-500/10 text-rose-400'
                }`}
              >
                {isPositive ? <TrendingUp size={10} /> : <TrendingDown size={10} />}
                {hideBalance ? '••%' : `${isPositive ? '+' : ''}${portfolioChange.toFixed(2)}%`}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[28px] sm:text-3xl font-bold tracking-tight tabular-nums text-[var(--color-text-primary)] leading-none">
              {loading ? (
                <span className="inline-block h-8 w-32 bg-[var(--color-bg-tertiary)] animate-pulse rounded-lg align-middle" />
              ) : hideBalance ? (
                '••••••'
              ) : (
                portfolioUtils.formatUSD(totalValue)
              )}
            </span>

            {!loading && (
              <button
                type="button"
                onClick={toggleHideBalance}
                aria-label={hideBalance ? 'Show balance' : 'Hide balance'}
                title={hideBalance ? 'Show balance' : 'Hide balance'}
                className="p-1.5 rounded-lg text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition-colors cursor-pointer"
              >
                {hideBalance ? <Eye size={15} /> : <EyeOff size={15} />}
              </button>
            )}
          </div>
        </div>

        {/* Mobile/Tablet Refresh (hidden on xl where it sits cleanly beside action pills) */}
        <button
          type="button"
          onClick={() => refreshAssets(connectedWallets, network)}
          disabled={loading || isRefreshing}
          className={`xl:hidden flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--color-border)]/70 bg-[var(--color-bg-tertiary)]/60 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition-all active:scale-95 shrink-0 cursor-pointer ${
            loading || isRefreshing ? 'opacity-50 cursor-not-allowed' : ''
          }`}
          title={t('dashboard.refreshPortfolio')}
          aria-label={t('dashboard.refreshPortfolio')}
        >
          <RefreshCw
            size={14}
            className={isRefreshing ? 'animate-spin text-[var(--color-brand-primary)]' : ''}
          />
        </button>
      </div>

      {/* Mobile: 5-column Icon-Above-Label Bar (1 clean row on every phone) */}
      <div className="grid grid-cols-5 gap-1.5 sm:hidden pt-0.5">
        {actions.map(action => {
          const iconBox = action.primary
            ? 'w-11 h-11 rounded-2xl flex items-center justify-center bg-[var(--color-brand-primary)] text-white shadow-xs transition-transform active:scale-95'
            : 'w-11 h-11 rounded-2xl flex items-center justify-center bg-[var(--color-bg-tertiary)] border border-[var(--color-border)]/70 text-[var(--color-text-primary)] transition-colors active:scale-95';

          const content = (
            <>
              <span className={iconBox}>{action.mobileIcon}</span>
              <span className="text-[11px] font-medium text-[var(--color-text-secondary)] truncate max-w-full">
                {action.name}
              </span>
            </>
          );

          if (action.to) {
            return (
              <Link
                key={action.name}
                to={action.to}
                className="flex flex-col items-center gap-1.5 py-0.5 outline-none"
              >
                {content}
              </Link>
            );
          }

          return (
            <button
              key={action.name}
              type="button"
              onClick={action.onClick}
              className="flex flex-col items-center gap-1.5 py-0.5 outline-none cursor-pointer"
            >
              {content}
            </button>
          );
        })}
      </div>

      {/* Desktop/Tablet: Tight Horizontal Pill Bar + Refresh */}
      <div className="hidden sm:flex items-center gap-2 flex-wrap xl:flex-nowrap shrink-0">
        {actions.map(action => {
          const baseClasses = action.primary
            ? 'inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-full text-[12.5px] font-semibold bg-[var(--color-brand-primary)] hover:bg-[var(--color-brand-primary-hover)] text-white transition-all active:scale-[0.98] cursor-pointer shadow-xs whitespace-nowrap'
            : 'inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-full text-[12.5px] font-medium bg-[var(--color-bg-tertiary)]/80 hover:bg-[var(--color-bg-hover)] text-[var(--color-text-primary)] border border-[var(--color-border)]/70 hover:border-[var(--color-border-dark)] transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap';

          const inner = (
            <>
              <span
                className={action.primary ? 'text-white' : 'text-[var(--color-text-secondary)]'}
              >
                {action.icon}
              </span>
              <span>{action.name}</span>
            </>
          );

          if (action.to) {
            return (
              <Link key={action.name} to={action.to} className={baseClasses}>
                {inner}
              </Link>
            );
          }

          return (
            <button
              key={action.name}
              type="button"
              onClick={action.onClick}
              className={baseClasses}
            >
              {inner}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => refreshAssets(connectedWallets, network)}
          disabled={loading || isRefreshing}
          className={`hidden xl:flex items-center justify-center w-9 h-9 rounded-full border border-[var(--color-border)]/70 bg-[var(--color-bg-tertiary)]/60 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition-all active:scale-95 shrink-0 cursor-pointer ${
            loading || isRefreshing ? 'opacity-50 cursor-not-allowed' : ''
          }`}
          title={t('dashboard.refreshPortfolio')}
          aria-label={t('dashboard.refreshPortfolio')}
        >
          <RefreshCw
            size={14}
            className={isRefreshing ? 'animate-spin text-[var(--color-brand-primary)]' : ''}
          />
        </button>
      </div>
    </section>
  );
};

export default QuickActions;
