import { TrendingDown, TrendingUp } from 'lucide-react';
import { memo, useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ROUTES } from '@/constants/routes';
import { getChainLogoUrl } from '@/modules/evm/utils/Chainregistry';
import { type Asset, usePortfolioStore } from '@/modules/walletconnect/store/portfolioStore';
import { portfolioUtils } from '@/modules/walletconnect/utils/portfolioUtils';

const getChainIcon = (asset: Asset): string | undefined => {
  const chainId =
    asset.chainType === 'stellar'
      ? asset.chainName?.toLowerCase().includes('testnet')
        ? 'testnet'
        : 'pubnet'
      : asset.chainId;
  return getChainLogoUrl(chainId || 0);
};

const Sparkline = ({
  data,
  isGain,
  width = 52,
  height = 20,
}: {
  data: number[];
  isGain: boolean;
  width?: number;
  height?: number;
}) => {
  const uniqueId = useId();
  if (!data || data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;

  const pad = 2;
  const h = height - pad * 2;
  const pts = data.map((val, i) => ({
    x: (i / (data.length - 1)) * width,
    y: pad + h - ((val - min) / range) * h,
  }));

  let pathD = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const curr = pts[i];
    const next = pts[i + 1];
    const cp1x = curr.x + (next.x - curr.x) / 2;
    pathD += ` C ${cp1x} ${curr.y}, ${cp1x} ${next.y}, ${next.x} ${next.y}`;
  }

  const areaD = `${pathD} L ${width} ${height} L 0 ${height} Z`;
  const strokeColor = isGain ? '#10b981' : '#f43f5e';
  const gradId = `spark-${uniqueId.replace(/:/g, '')}`;
  const lastPt = pts[pts.length - 1];

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="overflow-visible"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity={0.28} />
          <stop offset="100%" stopColor={strokeColor} stopOpacity={0.0} />
        </linearGradient>
      </defs>
      <path d={areaD} fill={`url(#${gradId})`} />
      <path
        d={pathD}
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={lastPt.x} cy={lastPt.y} r="1.75" fill={strokeColor} />
    </svg>
  );
};

interface TopMoversPanelProps {
  variant?: 'card' | 'strip';
}

const TopMoversPanel = ({ variant = 'card' }: TopMoversPanelProps) => {
  const navigate = useNavigate();
  const assets = usePortfolioStore(s => s.assets);
  const [moverTab, setMoverTab] = useState<'gainers' | 'losers'>('gainers');

  const { topGainers, topLosers } = useMemo(() => {
    const positive = assets.filter(a => (a.balance || 0) > 0);
    const gainMap = new Map<string, Asset>();
    const lossMap = new Map<string, Asset>();

    [...positive]
      .filter(a => (a.price_change_percentage_24h || 0) > 0)
      .sort((a, b) => (b.price_change_percentage_24h || 0) - (a.price_change_percentage_24h || 0))
      .forEach(a => {
        if (!gainMap.has(a.symbol)) gainMap.set(a.symbol, a);
      });

    [...positive]
      .filter(a => (a.price_change_percentage_24h || 0) < 0)
      .sort((a, b) => (a.price_change_percentage_24h || 0) - (b.price_change_percentage_24h || 0))
      .forEach(a => {
        if (!lossMap.has(a.symbol)) lossMap.set(a.symbol, a);
      });

    return {
      topGainers: Array.from(gainMap.values()).slice(0, 5),
      topLosers: Array.from(lossMap.values()).slice(0, 5),
    };
  }, [assets]);

  if (topGainers.length === 0 && topLosers.length === 0) {
    return null;
  }

  const handleSelect = (asset: Asset) => {
    navigate(ROUTES.TRADING_EVM_SWAP, { state: { selectedAsset: asset } });
  };

  if (variant === 'strip') {
    const combined = [
      ...topGainers.map(a => ({ asset: a, isGain: true })),
      ...topLosers.map(a => ({ asset: a, isGain: false })),
    ];

    return (
      <div className="flex items-center gap-2 overflow-x-auto hide-scrollbar py-0.5">
        <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)] shrink-0 pr-0.5">
          Movers
        </span>
        {combined.map(({ asset, isGain }) => {
          const pct = asset.price_change_percentage_24h || 0;
          return (
            <button
              key={asset.id}
              type="button"
              onClick={() => handleSelect(asset)}
              className="shrink-0 inline-flex items-center gap-2 px-2.5 py-1.5 rounded-full bg-[var(--color-bg-secondary)] border border-[var(--color-border)]/70 hover:bg-[var(--color-bg-hover)] transition-colors cursor-pointer"
            >
              <img
                src={asset.image}
                alt={asset.symbol}
                className="w-4 h-4 rounded-full object-cover bg-[var(--color-bg-tertiary)]"
                onError={e => {
                  e.currentTarget.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(asset.symbol)}&background=random`;
                }}
              />
              <span className="text-xs font-semibold text-[var(--color-text-primary)]">
                {asset.symbol}
              </span>
              <span
                className={`text-[11px] font-semibold tabular-nums ${
                  isGain ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {isGain ? '+' : ''}
                {pct.toFixed(2)}%
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  const activeTab =
    moverTab === 'gainers' && topGainers.length === 0
      ? 'losers'
      : moverTab === 'losers' && topLosers.length === 0
        ? 'gainers'
        : moverTab;
  const activeMovers = activeTab === 'gainers' ? topGainers : topLosers;

  return (
    <aside className="rounded-2xl border border-[var(--color-border)]/70 bg-[var(--color-bg-secondary)] overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--color-border)]/50">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)] flex items-center gap-1.5">
          {activeTab === 'gainers' ? (
            <TrendingUp size={13} className="text-emerald-400" />
          ) : (
            <TrendingDown size={13} className="text-rose-400" />
          )}
          Top Movers
        </span>

        <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--color-bg-tertiary)] border border-[var(--color-border)]/60">
          <button
            type="button"
            onClick={() => setMoverTab('gainers')}
            disabled={topGainers.length === 0}
            className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              activeTab === 'gainers'
                ? 'bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)] shadow-xs'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            Gainers
          </button>
          <button
            type="button"
            onClick={() => setMoverTab('losers')}
            disabled={topLosers.length === 0}
            className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              activeTab === 'losers'
                ? 'bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)] shadow-xs'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            Losers
          </button>
        </div>
      </div>

      <div className="divide-y divide-[var(--color-border)]/35">
        {activeMovers.map(asset => {
          const isGain = activeTab === 'gainers';
          const pct = asset.price_change_percentage_24h || 0;
          return (
            <div
              key={asset.id}
              onClick={() => handleSelect(asset)}
              className="flex items-center gap-3 px-4 py-2.5 hover:bg-[var(--color-bg-hover)]/65 cursor-pointer transition-colors group select-none"
            >
              <div className="relative shrink-0">
                <img
                  src={asset.image}
                  className="w-7 h-7 rounded-full bg-[var(--color-bg-tertiary)] object-cover"
                  alt={asset.symbol}
                  onError={e => {
                    e.currentTarget.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(asset.symbol)}&background=random`;
                  }}
                />
                <div className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[var(--color-bg-secondary)] border border-[var(--color-border)] flex items-center justify-center">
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

              <div className="flex-1 min-w-0">
                <div className="font-semibold text-[13px] text-[var(--color-text-primary)] truncate group-hover:text-[var(--color-brand-accent)] transition-colors">
                  {asset.symbol}
                </div>
                <div className="text-[11px] tabular-nums text-[var(--color-text-muted)] truncate">
                  {portfolioUtils.formatUSD(asset.current_price)}
                </div>
              </div>

              {asset.sparkline && asset.sparkline.length > 1 && (
                <div className="shrink-0 opacity-90">
                  <Sparkline data={asset.sparkline} isGain={isGain} width={48} height={18} />
                </div>
              )}

              <span
                className={`text-xs font-semibold tabular-nums px-2 py-0.5 rounded-full shrink-0 ${
                  isGain ? 'bg-emerald-500/10 text-emerald-400' : 'bg-rose-500/10 text-rose-400'
                }`}
              >
                {isGain ? '+' : ''}
                {pct.toFixed(2)}%
              </span>
            </div>
          );
        })}
      </div>
    </aside>
  );
};

export default memo(TopMoversPanel);
