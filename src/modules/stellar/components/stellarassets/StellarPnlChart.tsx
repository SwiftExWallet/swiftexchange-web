import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AreaSeries, ColorType, type ISeriesApi, type Time, createChart } from 'lightweight-charts';

export interface StellarChartPoint {
  date: string;
  realizedPnl: number;
  holdingsValue?: number;
}

export interface StellarChartData {
  from?: string;
  to?: string;
  granularity?: string;
  points?: StellarChartPoint[];
}

interface StellarPnlChartProps {
  chart?: StellarChartData | null;
  disposals?: any[];
  totalUnrealized?: number;
  totalRealized?: number;
}

const StellarPnlChart: React.FC<StellarPnlChartProps> = ({
  chart,
  disposals = [],
  totalUnrealized = 0,
  totalRealized,
}) => {
  const { t } = useTranslation('portfolio');
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<any>(null);
  const seriesRef = useRef<ISeriesApi<'Area'> | null>(null);

  const [activeMetric, setActiveMetric] = useState<'pnl' | 'holdings'>('pnl');
  const [hasData, setHasData] = useState(true);
  const [metricValue, setMetricValue] = useState(0);

  const hasHoldingsPoints = Boolean(
    chart?.points && chart.points.some(p => (p.holdingsValue ?? 0) > 0)
  );

  useEffect(() => {
    let chartPoints: { time: Time; value: number }[] = [];

    if (chart?.points && chart.points.length > 0) {
      if (activeMetric === 'holdings') {
        chartPoints = chart.points.map(p => ({
          time: p.date as Time,
          value: p.holdingsValue ?? 0,
        }));
        const lastVal = chartPoints[chartPoints.length - 1]?.value ?? 0;
        setMetricValue(lastVal);
      } else {
        chartPoints = chart.points.map(p => ({
          time: p.date as Time,
          value: p.realizedPnl,
        }));
        const lastVal =
          totalRealized !== undefined
            ? totalRealized
            : (chartPoints[chartPoints.length - 1]?.value ?? 0);
        setMetricValue(lastVal + totalUnrealized);
      }
    } else if (disposals && disposals.length > 0) {
      const dailyPnl: Record<string, number> = {};
      disposals.forEach(d => {
        if (d.date && typeof d.pnl === 'number') {
          if (!dailyPnl[d.date]) dailyPnl[d.date] = 0;
          dailyPnl[d.date] += d.pnl;
        }
      });

      const sortedDates = Object.keys(dailyPnl).sort();
      let cumulative = 0;
      chartPoints = sortedDates.map(date => {
        cumulative += dailyPnl[date];
        return { time: date as Time, value: cumulative };
      });

      const today = new Date().toISOString().split('T')[0];
      const finalValue = cumulative + totalUnrealized;
      if (chartPoints.length === 0 || chartPoints[chartPoints.length - 1].time !== today) {
        chartPoints.push({ time: today as Time, value: finalValue });
      } else {
        chartPoints[chartPoints.length - 1].value = finalValue;
      }
      setMetricValue(finalValue);
    }

    if (chartPoints.length === 0) {
      const today = new Date();
      const past = new Date(today);
      past.setDate(today.getDate() - 7);
      const pastStr = past.toISOString().split('T')[0];
      const todayStr = today.toISOString().split('T')[0];
      chartPoints = [
        { time: pastStr as Time, value: 0 },
        { time: todayStr as Time, value: 0 },
      ];
      setMetricValue(0);
    }

    setHasData(true);

    if (chartContainerRef.current) {
      if (chartRef.current) {
        try {
          chartRef.current.remove();
        } catch {
          // ignore
        }
      }

      const getChartHeight = () => (window.innerWidth < 640 ? 240 : 320);

      const handleResize = () => {
        if (chartRef.current && chartContainerRef.current) {
          chartRef.current.applyOptions({
            width: chartContainerRef.current.clientWidth,
            height: getChartHeight(),
          });
        }
      };

      const chartInstance = createChart(chartContainerRef.current, {
        layout: {
          background: { type: ColorType.Solid, color: 'transparent' },
          textColor: '#9ca3af',
        },
        grid: {
          vertLines: { color: 'rgba(255, 255, 255, 0.05)' },
          horzLines: { color: 'rgba(255, 255, 255, 0.05)' },
        },
        rightPriceScale: {
          borderVisible: false,
        },
        timeScale: {
          borderVisible: false,
          timeVisible: true,
        },
        crosshair: {
          mode: 0,
        },
        width: chartContainerRef.current.clientWidth,
        height: getChartHeight(),
      });

      chartRef.current = chartInstance;

      const isPositive = metricValue >= 0;
      const lineColor =
        activeMetric === 'holdings' ? '#3b82f6' : isPositive ? '#10b981' : '#f43f5e';
      const topColor =
        activeMetric === 'holdings'
          ? 'rgba(59, 130, 246, 0.3)'
          : isPositive
            ? 'rgba(16, 185, 129, 0.3)'
            : 'rgba(244, 63, 94, 0.3)';
      const bottomColor = 'rgba(0, 0, 0, 0)';

      const areaSeries = chartInstance.addSeries(AreaSeries, {
        lineColor,
        topColor,
        bottomColor,
        lineWidth: 2,
        priceFormat: {
          type: 'price',
          precision: 4,
          minMove: 0.0001,
        },
      });

      areaSeries.setData(chartPoints);
      chartInstance.timeScale().fitContent();
      seriesRef.current = areaSeries;

      window.addEventListener('resize', handleResize);

      return () => {
        window.removeEventListener('resize', handleResize);
        chartInstance.remove();
      };
    }
  }, [chart, disposals, totalUnrealized, totalRealized, activeMetric, metricValue]);

  return (
    <div className="bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-2xl p-4 sm:p-5 flex flex-col h-full">
      <div className="flex justify-between items-start gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-medium text-[var(--color-text-primary)]">
              {activeMetric === 'holdings'
                ? t('chart.portfolioValue')
                : t('chart.cumulativeRealizedPnl')}
            </h3>
            {hasHoldingsPoints && (
              <div className="flex items-center bg-[var(--color-bg-tertiary)] rounded-lg p-0.5 border border-[var(--color-border)]">
                <button
                  type="button"
                  onClick={() => setActiveMetric('pnl')}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                    activeMetric === 'pnl'
                      ? 'bg-[var(--color-brand-primary)] text-white'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  {t('chart.pnl')}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveMetric('holdings')}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                    activeMetric === 'holdings'
                      ? 'bg-[var(--color-brand-primary)] text-white'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  {t('chart.value')}
                </button>
              </div>
            )}
          </div>
          <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">{t('chart.subtitle')}</p>
        </div>
        {hasData && (
          <div className="text-right tabular-nums shrink-0">
            <span
              className={`text-lg sm:text-xl font-bold whitespace-nowrap ${
                activeMetric === 'holdings'
                  ? 'text-[var(--color-text-primary)]'
                  : metricValue > 0
                    ? 'text-emerald-500'
                    : metricValue < 0
                      ? 'text-rose-500'
                      : 'text-[var(--color-text-primary)]'
              }`}
            >
              {activeMetric !== 'holdings' && metricValue > 0 ? '+' : ''}
              {metricValue.toLocaleString('en-US', {
                style: 'currency',
                currency: 'USD',
                minimumFractionDigits: 4,
              })}
            </span>
          </div>
        )}
      </div>

      <div ref={chartContainerRef} className="w-full h-[240px] sm:h-[320px] relative" />
    </div>
  );
};

export default StellarPnlChart;
