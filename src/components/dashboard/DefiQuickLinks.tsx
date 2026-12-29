import { ArrowUpRight, CandlestickChart, Coins, Layers, TrendingUp } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { ROUTES } from '@/constants/routes';

interface DefiItem {
  id: string;
  title: string;
  subtitle: string;
  cta: string;
  to: string;
  icon: React.ReactNode;
  iconClass: string;
}

const DEFI_ITEMS_META = [
  {
    id: 'earn',
    titleKey: 'dashboard.defi.earnTitle',
    subtitleKey: 'dashboard.defi.earnSubtitle',
    ctaKey: 'dashboard.defi.earnCta',
    to: ROUTES.EARN,
    icon: <Coins size={15} />,
    iconClass: 'bg-emerald-500/10 text-emerald-400',
  },
  {
    id: 'perps',
    titleKey: 'dashboard.defi.perpsTitle',
    subtitleKey: 'dashboard.defi.perpsSubtitle',
    ctaKey: 'dashboard.defi.perpsCta',
    to: ROUTES.TRADING_PERPS,
    icon: <CandlestickChart size={15} />,
    iconClass: 'bg-blue-500/10 text-blue-400',
  },
  {
    id: 'rwa',
    titleKey: 'dashboard.defi.rwaTitle',
    subtitleKey: 'dashboard.defi.rwaSubtitle',
    ctaKey: 'dashboard.defi.rwaCta',
    to: ROUTES.TRADING_EVM_SWAP,
    icon: <Layers size={15} />,
    iconClass: 'bg-violet-500/10 text-violet-400',
  },
  {
    id: 'pnl',
    titleKey: 'dashboard.defi.pnlTitle',
    subtitleKey: 'dashboard.defi.pnlSubtitle',
    ctaKey: 'dashboard.defi.pnlCta',
    to: ROUTES.PORTFOLIO,
    icon: <TrendingUp size={15} />,
    iconClass: 'bg-amber-500/10 text-amber-400',
  },
] as const;

interface DefiQuickLinksProps {
  variant?: 'grid' | 'strip';
}

export const DefiQuickLinks: React.FC<DefiQuickLinksProps> = ({ variant = 'grid' }) => {
  const { t } = useTranslation('trading');
  const DEFI_ITEMS: DefiItem[] = DEFI_ITEMS_META.map(item => ({
    ...item,
    title: t(item.titleKey),
    subtitle: t(item.subtitleKey),
    cta: t(item.ctaKey),
  }));

  if (variant === 'strip') {
    return (
      <section
        aria-label="DeFi Products"
        className="flex items-center gap-2 overflow-x-auto hide-scrollbar py-0.5"
      >
        {DEFI_ITEMS.map(item => (
          <Link
            key={item.id}
            to={item.to}
            className="shrink-0 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--color-bg-secondary)] border border-[var(--color-border)]/70 hover:bg-[var(--color-bg-hover)] transition-colors"
          >
            <span
              className={`w-5 h-5 rounded-md flex items-center justify-center ${item.iconClass}`}
            >
              {item.icon}
            </span>
            <span className="text-xs font-semibold text-[var(--color-text-primary)] whitespace-nowrap">
              {item.title}
            </span>
          </Link>
        ))}
      </section>
    );
  }

  return (
    <section
      aria-label="DeFi Products"
      className="rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)]/70 overflow-hidden grid grid-cols-2"
    >
      {DEFI_ITEMS.map((item, idx) => {
        const isLeft = idx % 2 === 0;
        const isTop = idx < 2;
        return (
          <Link
            key={item.id}
            to={item.to}
            className={`group flex flex-col justify-between gap-2 px-3.5 py-3 hover:bg-[var(--color-bg-hover)]/70 transition-colors outline-none focus-visible:bg-[var(--color-bg-hover)] ${
              isLeft ? 'border-r border-[var(--color-border)]/45' : ''
            } ${isTop ? 'border-b border-[var(--color-border)]/45' : ''}`}
          >
            <div className="flex items-center justify-between gap-2">
              <div
                className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${item.iconClass}`}
              >
                {item.icon}
              </div>
              <ArrowUpRight
                size={13}
                className="text-[var(--color-text-muted)] group-hover:text-[var(--color-text-primary)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0"
              />
            </div>

            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-[var(--color-text-primary)] group-hover:text-[var(--color-brand-accent)] transition-colors leading-tight truncate">
                {item.title}
              </div>
              <p className="text-[10.5px] text-[var(--color-text-muted)] truncate mt-0.5">
                {item.subtitle}
              </p>
            </div>
          </Link>
        );
      })}
    </section>
  );
};

export default DefiQuickLinks;
