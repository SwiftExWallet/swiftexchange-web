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
    icon: <Coins size={16} />,
    iconClass: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  },
  {
    id: 'perps',
    titleKey: 'dashboard.defi.perpsTitle',
    subtitleKey: 'dashboard.defi.perpsSubtitle',
    ctaKey: 'dashboard.defi.perpsCta',
    to: ROUTES.TRADING_PERPS,
    icon: <CandlestickChart size={16} />,
    iconClass: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
  },
  {
    id: 'rwa',
    titleKey: 'dashboard.defi.rwaTitle',
    subtitleKey: 'dashboard.defi.rwaSubtitle',
    ctaKey: 'dashboard.defi.rwaCta',
    to: ROUTES.TRADING_EVM_SWAP,
    icon: <Layers size={16} />,
    iconClass: 'bg-purple-500/10 text-purple-400 border-purple-500/20',
  },
  {
    id: 'pnl',
    titleKey: 'dashboard.defi.pnlTitle',
    subtitleKey: 'dashboard.defi.pnlSubtitle',
    ctaKey: 'dashboard.defi.pnlCta',
    to: ROUTES.PORTFOLIO,
    icon: <TrendingUp size={16} />,
    iconClass: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  },
] as const;

export const DefiQuickLinks: React.FC = () => {
  const { t } = useTranslation('trading');
  const DEFI_ITEMS: DefiItem[] = DEFI_ITEMS_META.map(item => ({
    ...item,
    title: t(item.titleKey),
    subtitle: t(item.subtitleKey),
    cta: t(item.ctaKey),
  }));
  return (
    <section
      aria-label="DeFi Products"
      className="rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)]/60 shadow-sm h-full flex flex-col overflow-hidden"
    >
      <div className="p-2.5 sm:p-3 grid grid-cols-2 gap-2 flex-1">
        {DEFI_ITEMS.map(item => (
          <Link
            key={item.id}
            to={item.to}
            className="group rounded-xl border border-[var(--color-border)]/50 bg-[var(--color-bg-tertiary)]/30 hover:bg-[var(--color-bg-tertiary)]/70 hover:border-[var(--color-brand-primary)]/40 p-3 flex flex-col justify-between gap-2.5 transition-all duration-200 outline-none focus:outline-none"
          >
            <div className="flex items-center justify-between gap-2">
              <div
                className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${item.iconClass}`}
              >
                {item.icon}
              </div>
              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[var(--color-text-muted)] group-hover:text-[var(--color-brand-primary)] transition-colors">
                <span>{item.cta}</span>
                <ArrowUpRight
                  size={12}
                  className="group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform"
                />
              </span>
            </div>

            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold text-[var(--color-text-primary)] group-hover:text-[var(--color-brand-primary)] transition-colors leading-tight">
                {item.title}
              </div>
              <p className="text-[11px] text-[var(--color-text-secondary)] truncate mt-0.5">
                {item.subtitle}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
};

export default DefiQuickLinks;
