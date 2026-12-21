import React from 'react';
import { useTranslation } from 'react-i18next';

import type { InterestRateModelData } from '../types/vault.types';

interface VaultRateModelProps {
  data?: Partial<InterestRateModelData>;
  utilizationPercent?: number;
  currentApr?: number;
  baseApr?: number;
  targetUtil?: number;
  maxUtil?: number;
}

export const VaultRateModel: React.FC<VaultRateModelProps> = ({
  data,
  utilizationPercent = 0,
  currentApr = 0,
  baseApr = 2.5,
  targetUtil = 80.0,
  maxUtil = 90.0,
}) => {
  const { t } = useTranslation('trading');
  const currentUtil = data?.currentUtilization ?? utilizationPercent;
  const targetU = data?.targetUtilization ?? targetUtil;
  const maxU = data?.maxUtilization ?? maxUtil;
  const effectiveApr = data?.currentApr ?? currentApr;
  const effectiveBaseApr = data?.baseApr ?? baseApr;
  const maxApr = 25.0;

  const clampUtil = Math.max(0, Math.min(100, currentUtil));

  const xMin = 28;
  const xMax = 454;
  const yMin = 18;
  const yMax = 135;
  const chartWidth = xMax - xMin;
  const chartHeight = yMax - yMin;

  const clampY = (y: number) => Math.max(yMin, Math.min(yMax, y));

  const kinkX = xMin + (targetU / 100) * chartWidth;
  const y0 = clampY(yMax - (effectiveBaseApr / maxApr) * chartHeight);
  const yKink = clampY(yMax - (effectiveApr / maxApr) * chartHeight);

  let currentY = y0;
  if (clampUtil <= targetU && targetU > 0) {
    const ratio = clampUtil / targetU;
    currentY = clampY(y0 - ratio * (y0 - yKink));
  } else if (100 > targetU) {
    const ratio = (clampUtil - targetU) / (100 - targetU);
    currentY = clampY(yKink - ratio * (yKink - yMin));
  }
  const currentX = xMin + (clampUtil / 100) * chartWidth;

  const curvePath = `M ${xMin},${y0.toFixed(1)} L ${kinkX.toFixed(1)},${yKink.toFixed(1)} L ${xMax},${yMin.toFixed(1)}`;
  const areaPath = `M ${xMin},${yMax} L ${xMin},${y0.toFixed(1)} L ${kinkX.toFixed(1)},${yKink.toFixed(1)} L ${xMax},${yMin.toFixed(1)} L ${xMax},${yMax} Z`;

  const yTicks = [
    { fraction: 0, label: '25%' },
    { fraction: 0.33, label: '16%' },
    { fraction: 0.66, label: '8%' },
    { fraction: 1, label: '0%' },
  ];
  const xTicks = [
    { fraction: 0, label: '0%', anchor: 'start' as const },
    { fraction: 0.25, label: '25%', anchor: 'middle' as const },
    { fraction: 0.5, label: '50%', anchor: 'middle' as const },
    { fraction: 0.75, label: '75%', anchor: 'middle' as const },
    { fraction: 1, label: '100%', anchor: 'end' as const },
  ];

  return (
    <div className="select-none divide-y divide-(--color-border)">
      <div className="p-5 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-xs font-bold tracking-wider text-brand-primary uppercase">
            Interest Rate & Utilization Model
          </h3>

          <div className="flex items-center gap-4 text-xs font-mono">
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-400 inline-block" />
              <span className="text-(--color-text-secondary)">
                Current ({effectiveApr.toFixed(2)}%)
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-(--color-text-muted) inline-block" />
              <span className="text-(--color-text-secondary)">
                Base ({effectiveBaseApr.toFixed(2)}%)
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-brand-primary inline-block" />
              <span className="text-(--color-text-secondary)">Util ({clampUtil.toFixed(1)}%)</span>
            </div>
          </div>
        </div>

        <div className="w-full h-44 relative -ml-1">
          <svg
            viewBox="0 0 460 155"
            preserveAspectRatio="none"
            role="img"
            aria-label={`Interest rate model chart: current utilization ${clampUtil.toFixed(1)}%, current APR ${effectiveApr.toFixed(2)}%`}
            className="w-full h-full overflow-visible"
          >
            <defs>
              <linearGradient id="rateGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-brand-primary)" stopOpacity="0.25" />
                <stop offset="100%" stopColor="var(--color-brand-primary)" stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {yTicks.map(tick => {
              const y = yMin + chartHeight * tick.fraction;
              const isBase = tick.fraction === 1;
              return (
                <g key={tick.label}>
                  <line
                    x1={xMin}
                    y1={y}
                    x2={xMax}
                    y2={y}
                    stroke="currentColor"
                    className="text-(--color-border)"
                    strokeDasharray={isBase ? undefined : '3,3'}
                    opacity={isBase ? undefined : '0.5'}
                  />
                  <text
                    x="22"
                    y={y + 3}
                    fill="var(--color-text-muted)"
                    fontSize="8"
                    fontFamily="monospace"
                    textAnchor="end"
                  >
                    {tick.label}
                  </text>
                </g>
              );
            })}

            <line
              x1={xMin}
              y1={yMin}
              x2={xMin}
              y2={yMax}
              stroke="currentColor"
              className="text-(--color-border)"
              opacity="0.5"
            />

            {xTicks.map(tick => (
              <text
                key={tick.label}
                x={xMin + chartWidth * tick.fraction}
                y={yMax + 14}
                fill="var(--color-text-muted)"
                fontSize="8"
                fontFamily="monospace"
                textAnchor={tick.anchor}
              >
                {tick.label}
              </text>
            ))}

            <path d={areaPath} fill="url(#rateGradient)" />

            <path
              d={curvePath}
              fill="none"
              stroke="#f59e0b"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            <line
              x1={currentX}
              y1={yMin}
              x2={currentX}
              y2={yMax}
              stroke="var(--color-brand-primary)"
              strokeWidth="1.5"
              strokeDasharray="4,4"
              opacity="0.8"
            />

            <circle
              cx={currentX}
              cy={currentY}
              r="5.5"
              fill="var(--color-brand-primary)"
              stroke="var(--color-bg-secondary)"
              strokeWidth="2"
              className="drop-shadow-[0_0_8px_var(--color-brand-primary)]"
            />
          </svg>
        </div>
      </div>

      <div className="grid grid-cols-2 divide-x divide-(--color-border) bg-(--color-bg-tertiary)/20">
        <div className="p-4 sm:px-6">
          <div className="text-[11px] text-(--color-text-secondary)">{t('earn.currentUtil')}</div>
          <div className="text-sm font-bold text-brand-primary font-mono mt-0.5">
            {clampUtil.toFixed(2)}%
          </div>
        </div>

        <div className="p-4 sm:px-6 flex items-center justify-between">
          <div>
            <div className="text-[11px] text-(--color-text-secondary)">{t('earn.targetUtil')}</div>
            <div className="text-sm font-bold text-(--color-text-primary) font-mono mt-0.5">
              {targetU.toFixed(2)}%
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10px] text-(--color-text-muted)">{t('earn.maxUtil')}</div>
            <div className="text-xs font-mono font-bold text-(--color-text-secondary)">
              {maxU.toFixed(2)}%
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
