import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  LayoutList,
  PanelBottom,
  PanelTop,
} from 'lucide-react';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AutoSizer } from 'react-virtualized-auto-sizer';
import { FixedSizeList, type ListChildComponentProps } from 'react-window';

import { useMarketStore } from '../../core/stores/marketStore';
import { useOrderEntryStore } from '../../core/stores/orderEntryStore';
import { useTradeStore } from '../../core/stores/tradeStore';
import { useOnClickOutside } from '../../hooks/useOnClickOutside';
import { useOrderbook } from '../../hooks/useOrderbook';
import { useTrades } from '../../hooks/useTrades';
import { safeFormatNumber } from '../../utils/precision';

interface OrderbookRowProps {
  price: number;
  displaySize: number;
  displayCumTotal: number;
  cumPct: number;
  sizePct: number;
  isAsk: boolean;
  isQuoteUnit: boolean;
  formatPrice: (v: number) => string;
  formatVal: (v: number, isQuote: boolean) => string;
}

const OrderbookRow = memo(function OrderbookRow({
  price,
  displaySize,
  displayCumTotal,
  cumPct,
  sizePct,
  isAsk,
  isQuoteUnit,
  formatPrice,
  formatVal,
}: OrderbookRowProps) {
  return (
    <div
      className="flex justify-between items-center px-2 py-0.5 my-[0.5px] hover:bg-hover/80 cursor-pointer relative leading-none shrink-0 group select-none transition-colors duration-100"
      onClick={() => useOrderEntryStore.getState().applyOrderbookPrice(price.toString())}
    >
      <div
        className={`absolute inset-y-0 right-0 pointer-events-none ob-depth-bar ${
          isAsk ? 'ob-depth-bar--ask-soft' : 'ob-depth-bar--bid-soft'
        }`}
        style={{ width: `${cumPct}%` }}
      />
      <div
        className={`absolute inset-y-0 right-0 pointer-events-none ob-depth-bar ${
          isAsk ? 'ob-depth-bar--ask-strong' : 'ob-depth-bar--bid-strong'
        }`}
        style={{ width: `${sizePct}%` }}
      />
      <span
        className={`font-mono-tabular text-[12px] font-medium z-10 ${
          isAsk ? 'text-danger' : 'text-success'
        }`}
      >
        {formatPrice(price)}
      </span>
      <div className="flex items-center z-10">
        <span className="font-mono-tabular text-[12px] text-primary opacity-90 w-[72px] text-right">
          {formatVal(displaySize, isQuoteUnit)}
        </span>
        <span className="font-mono-tabular text-[12px] text-secondary w-[72px] text-right">
          {formatVal(displayCumTotal, isQuoteUnit)}
        </span>
      </div>
    </div>
  );
});

function formatPrice(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '--';
  const dec = val < 1 ? (val < 0.001 ? 6 : 4) : 2;
  return safeFormatNumber(val, 1, dec, '--');
}

function formatVal(val: number, isUsdt: boolean): string {
  if (!Number.isFinite(val) || val < 0) return '0.00';
  if (isUsdt) {
    if (val >= 1000000) return `${(val / 1000000).toFixed(2)}M`;
    if (val >= 10000) return `${(val / 1000).toFixed(2)}K`;
    if (val >= 1000) return safeFormatNumber(val, 1, 2, '0.00');
    if (val >= 1) return safeFormatNumber(val, 2, 2, '0.00');
    return val.toFixed(3);
  }
  if (val >= 10000) return `${(val / 1000).toFixed(2)}K`;
  if (val >= 1000) return safeFormatNumber(val, 0, 1, '0');
  if (val >= 1) return safeFormatNumber(val, 2, 3, '0.00');
  return safeFormatNumber(val, 3, 5, '0.000');
}

/** Aggregate orderbook levels by tick precision */
function aggregateLevels(
  levels: { price: string; size: string }[],
  precision: number,
  isAsk: boolean
): { price: string; size: string }[] {
  if (!levels || levels.length === 0 || !precision || precision <= 0) return levels;
  const grouped = new Map<number, number>();
  for (const lvl of levels) {
    const px = parseFloat(lvl.price);
    const sz = parseFloat(lvl.size);
    if (isNaN(px) || isNaN(sz) || px <= 0) continue;
    const bucket = isAsk
      ? Math.ceil(px / precision) * precision
      : Math.floor(px / precision) * precision;
    const key = Number(bucket.toPrecision(10));
    grouped.set(key, (grouped.get(key) || 0) + sz);
  }
  const result: { price: string; size: string }[] = [];
  for (const [px, sz] of grouped.entries()) {
    result.push({ price: px.toString(), size: sz.toString() });
  }
  result.sort((a, b) =>
    isAsk ? parseFloat(a.price) - parseFloat(b.price) : parseFloat(b.price) - parseFloat(a.price)
  );
  return result;
}

function buildCumulative(levels: { price: string; size: string }[]) {
  let runningBase = 0;
  let runningQuote = 0;
  return levels.map(l => {
    const px = parseFloat(l.price);
    const sz = parseFloat(l.size);
    runningBase += sz;
    runningQuote += sz * px;
    return {
      price: px,
      size: sz,
      cumTotalBase: runningBase,
      quoteSize: sz * px,
      cumTotalQuote: runningQuote,
    };
  });
}

const MidPriceBadge = memo(function MidPriceBadge({
  symbol,
  fallbackPrice,
}: {
  symbol: string;
  fallbackPrice: number;
}) {
  const latestPair = useTradeStore(state => {
    const map = state.tradesBySymbol;
    const withHyphen = symbol.includes('-') ? symbol : symbol.replace(/(USDT|USDC)$/, '-$1');
    const noHyphen = symbol.replace('-', '');
    const list =
      (map[symbol]?.length ? map[symbol] : undefined) ||
      (map[withHyphen]?.length ? map[withHyphen] : undefined) ||
      (map[noHyphen]?.length ? map[noHyphen] : undefined) ||
      [];
    const t0 = list[0];
    const t1 = list[1];
    return t0 ? `${t0.price}|${t1?.price ?? ''}|${t0.side}` : '';
  });

  const [p0, p1, side] = latestPair ? latestPair.split('|') : ['', '', ''];
  const lastPrice = p0 ? parseFloat(p0) : fallbackPrice;
  const isPriceUp = p0 && p1 ? parseFloat(p0) >= parseFloat(p1) : p0 ? side === 'buy' : true;

  return (
    <div
      className="flex items-center gap-1.5 cursor-pointer hover:opacity-80 transition-opacity"
      onClick={() =>
        lastPrice > 0 && useOrderEntryStore.getState().applyOrderbookPrice(lastPrice.toString())
      }
      title="Click to fill price"
    >
      <span
        className={`font-mono-tabular text-[14px] font-bold ${
          isPriceUp ? 'text-success' : 'text-danger'
        }`}
      >
        {lastPrice > 0 ? formatPrice(lastPrice) : '—'}
      </span>
      {isPriceUp ? (
        <ArrowUp size={13} strokeWidth={2.5} className="text-success" />
      ) : (
        <ArrowDown size={13} strokeWidth={2.5} className="text-danger" />
      )}
    </div>
  );
});

const TradesTabList = memo(function TradesTabList({ quote }: { quote: string }) {
  const trades = useTrades();
  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Trades Column Headers */}
      <div className="flex items-center justify-between px-2 py-1 text-[10px] text-secondary/70 font-medium border-b border-color shrink-0 h-[24px]">
        <span>Price({quote})</span>
        <div className="flex">
          <span className="w-[75px] text-right">Size({quote || 'USDT'})</span>
          <span className="w-[65px] text-right">Time</span>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-hidden">
        {trades.length === 0 ? (
          <div className="text-center text-muted py-8 text-[11px]">Waiting for trades…</div>
        ) : (
          <AutoSizer
            renderProp={({ height, width }) => (
              <FixedSizeList
                height={height || 200}
                width={width || 240}
                itemCount={trades.length}
                itemSize={20}
                itemData={{ trades, formatPrice }}
                className="ob-scroll"
              >
                {({ index, style, data }: ListChildComponentProps) => {
                  const trade = data.trades[index];
                  const px = parseFloat(trade.price);
                  const sz = parseFloat(trade.size);
                  const isBuy = trade.side === 'buy';
                  const d = new Date(trade.timestamp);
                  const t = `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}:${d.getSeconds().toString().padStart(2, '0')}`;
                  const quoteVal = px * sz;

                  return (
                    <div
                      key={trade.id}
                      style={style}
                      className="trade-row-enter flex justify-between items-center px-2 py-[2.5px] hover:bg-hover cursor-pointer leading-none"
                      onClick={() =>
                        useOrderEntryStore.getState().applyOrderbookPrice(px.toString())
                      }
                    >
                      <span
                        className={`font-mono-tabular text-[11px] font-medium ${
                          isBuy ? 'text-success' : 'text-danger'
                        }`}
                      >
                        {data.formatPrice(px)}
                      </span>
                      <div className="flex">
                        <span className="font-mono-tabular text-[11px] text-primary opacity-80 w-[75px] text-right">
                          {quoteVal >= 1000
                            ? safeFormatNumber(quoteVal, 2, 2)
                            : Number.isFinite(quoteVal)
                              ? quoteVal.toFixed(4)
                              : '--'}
                        </span>
                        <span className="font-mono-tabular text-[11px] text-secondary w-[65px] text-right">
                          {t}
                        </span>
                      </div>
                    </div>
                  );
                }}
              </FixedSizeList>
            )}
          />
        )}
      </div>
    </div>
  );
});

const TabBtn: React.FC<{
  id: 'Book' | 'Trades';
  label: string;
  isActive: boolean;
  onSelect: (id: 'Book' | 'Trades') => void;
}> = memo(({ id, label, isActive, onSelect }) => (
  <button
    onClick={() => onSelect(id)}
    className={`flex-1 py-1.5 text-center text-[11px] font-medium transition-colors cursor-pointer ${
      isActive
        ? 'text-primary border-b-2 border-brand font-semibold'
        : 'text-secondary hover:text-primary'
    }`}
  >
    {label}
  </button>
));

const ViewBtn: React.FC<{
  mode: 'both' | 'bids' | 'asks';
  title: string;
  isActive: boolean;
  onSelect: (mode: 'both' | 'bids' | 'asks') => void;
  icon: React.ReactNode;
  activeColor: string;
}> = memo(({ mode, title, isActive, onSelect, icon, activeColor }) => (
  <button
    onClick={() => onSelect(mode)}
    title={title}
    className={`flex items-center justify-center w-[20px] h-[20px] rounded transition-colors cursor-pointer ${
      isActive ? activeColor : 'text-secondary hover:text-primary hover:bg-hover/60'
    }`}
  >
    {icon}
  </button>
));

export const OrderbookPanel: React.FC = () => {
  const { t } = useTranslation('trading');
  const [activeTab, setActiveTab] = useState<'Book' | 'Trades'>('Book');
  const [viewMode, setViewMode] = useState<'both' | 'bids' | 'asks'>('both');
  const [unit, setUnit] = useState<'QUOTE' | 'BASE'>('QUOTE');
  const [isUnitOpen, setIsUnitOpen] = useState(false);
  const [isPrecisionOpen, setIsPrecisionOpen] = useState(false);

  const unitDropdownRef = useRef<HTMLDivElement>(null);
  const precisionDropdownRef = useRef<HTMLDivElement>(null);

  const orderbook = useOrderbook();
  const symbol = useMarketStore(state => state.selectedSymbol);
  const cleanSymbol = symbol.includes('-')
    ? symbol
    : symbol.endsWith('USDC')
      ? symbol.replace(/USDC$/, '-USDC')
      : symbol.endsWith('USDT')
        ? symbol.replace(/USDT$/, '-USDT')
        : `${symbol}-USDC`;
  const market = useMarketStore(
    state =>
      state.markets[symbol] || state.markets[cleanSymbol] || state.markets[symbol.replace('-', '')]
  );
  const [base, quote] = (cleanSymbol.includes('-') ? cleanSymbol : `${cleanSymbol}-USDC`).split(
    '-'
  );

  const tickSize = market?.tickSize || 0.1;
  const precisionOptions = useMemo(() => {
    return [tickSize, tickSize * 10, tickSize * 100, tickSize * 1000].map(v =>
      Number(v.toPrecision(6))
    );
  }, [tickSize]);

  const [selectedPrecision, setSelectedPrecision] = useState<number>(tickSize);

  useEffect(() => {
    setSelectedPrecision(tickSize);
  }, [tickSize]);

  const closeUnitDropdown = useCallback(() => setIsUnitOpen(false), []);
  const closePrecisionDropdown = useCallback(() => setIsPrecisionOpen(false), []);
  useOnClickOutside(unitDropdownRef, closeUnitDropdown);
  useOnClickOutside(precisionDropdownRef, closePrecisionDropdown);

  const rowsPerSide = viewMode === 'both' ? 11 : 30;

  const rawAsks = useMemo(() => {
    const sliced = (orderbook.asks || []).slice(0, viewMode === 'bids' ? 0 : rowsPerSide * 4);
    const aggregated = aggregateLevels(sliced, selectedPrecision, true);
    return aggregated.slice(0, viewMode === 'bids' ? 0 : rowsPerSide);
  }, [orderbook.asks, viewMode, rowsPerSide, selectedPrecision]);

  const rawBids = useMemo(() => {
    const sliced = (orderbook.bids || []).slice(0, viewMode === 'asks' ? 0 : rowsPerSide * 4);
    const aggregated = aggregateLevels(sliced, selectedPrecision, false);
    return aggregated.slice(0, viewMode === 'asks' ? 0 : rowsPerSide);
  }, [orderbook.bids, viewMode, rowsPerSide, selectedPrecision]);

  const askRows = useMemo(() => buildCumulative(rawAsks).reverse(), [rawAsks]);
  const bidRows = useMemo(() => buildCumulative(rawBids), [rawBids]);

  const isQuoteUnit = unit === 'QUOTE';

  const maxAskCum =
    askRows.length > 0 ? (isQuoteUnit ? askRows[0].cumTotalQuote : askRows[0].cumTotalBase) : 1;
  const maxBidCum =
    bidRows.length > 0
      ? isQuoteUnit
        ? bidRows[bidRows.length - 1].cumTotalQuote
        : bidRows[bidRows.length - 1].cumTotalBase
      : 1;
  const maxCumTotal = Math.max(maxAskCum, maxBidCum, 1);

  const maxRowSize = useMemo(() => {
    let max = 1;
    for (const r of askRows) {
      const val = isQuoteUnit ? r.quoteSize : r.size;
      if (val > max) max = val;
    }
    for (const r of bidRows) {
      const val = isQuoteUnit ? r.quoteSize : r.size;
      if (val > max) max = val;
    }
    return max;
  }, [askRows, bidRows, isQuoteUnit]);

  const lowestAsk = orderbook.asks?.[0] ? parseFloat(orderbook.asks[0].price) : 0;
  const highestBid = orderbook.bids?.[0] ? parseFloat(orderbook.bids[0].price) : 0;
  const spread = lowestAsk > 0 && highestBid > 0 ? lowestAsk - highestBid : 0;
  const spreadPct = lowestAsk > 0 ? (spread / lowestAsk) * 100 : 0;
  const midFallbackPrice = lowestAsk || highestBid;

  // Bid/Ask Imbalance calculation
  const totalBidVol = bidRows.length > 0 ? bidRows[bidRows.length - 1].cumTotalQuote : 0;
  const totalAskVol = askRows.length > 0 ? askRows[0].cumTotalQuote : 0;
  const totalVol = totalBidVol + totalAskVol;
  const bidPercent = totalVol > 0 ? Math.round((totalBidVol / totalVol) * 100) : 50;
  const askPercent = 100 - bidPercent;

  return (
    <div className="w-full h-full min-h-0 bg-secondary border border-color rounded-lg overflow-hidden flex flex-col select-none">
      {/* Tab Header */}
      <div className="flex border-b border-color shrink-0 h-[32px]">
        <TabBtn
          id="Book"
          label={t('perps.orderBook')}
          isActive={activeTab === 'Book'}
          onSelect={setActiveTab}
        />
        <TabBtn
          id="Trades"
          label={t('perps.trades')}
          isActive={activeTab === 'Trades'}
          onSelect={setActiveTab}
        />
      </div>

      {activeTab === 'Book' ? (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {/* Controls Row (Order Book Only) */}
          <div className="flex items-center justify-between px-2 py-0.5 border-b border-color shrink-0 h-[28px]">
            <div className="flex items-center gap-0.5">
              <ViewBtn
                mode="both"
                title="Both"
                isActive={viewMode === 'both'}
                onSelect={setViewMode}
                activeColor="text-brand bg-brand/15"
                icon={<LayoutList size={11} strokeWidth={2} />}
              />
              <ViewBtn
                mode="bids"
                title="Bids only"
                isActive={viewMode === 'bids'}
                onSelect={setViewMode}
                activeColor="text-success bg-success/15"
                icon={<PanelBottom size={11} strokeWidth={2} />}
              />
              <ViewBtn
                mode="asks"
                title="Asks only"
                isActive={viewMode === 'asks'}
                onSelect={setViewMode}
                activeColor="text-danger bg-danger/15"
                icon={<PanelTop size={11} strokeWidth={2} />}
              />
            </div>

            {/* Dropdowns for Precision and Unit */}
            <div className="flex items-center gap-2">
              {/* Precision Dropdown */}
              <div className="relative" ref={precisionDropdownRef}>
                <button
                  type="button"
                  onClick={() => {
                    setIsPrecisionOpen(!isPrecisionOpen);
                    setIsUnitOpen(false);
                  }}
                  className="flex items-center gap-0.5 text-[11px] text-secondary hover:text-primary transition-colors cursor-pointer px-1 py-0.5 rounded hover:bg-hover/60"
                >
                  <span>{selectedPrecision}</span>
                  <ChevronDown size={10} strokeWidth={2} className="opacity-70" />
                </button>

                {isPrecisionOpen && (
                  <div className="absolute right-0 top-full mt-1 bg-secondary border border-color rounded-md shadow-lg py-1 z-50 min-w-[70px]">
                    {precisionOptions.map(p => (
                      <button
                        key={p}
                        onClick={() => {
                          setSelectedPrecision(p);
                          setIsPrecisionOpen(false);
                        }}
                        className={`w-full text-left px-2 py-1 text-[11px] flex items-center justify-between hover:bg-hover transition-colors cursor-pointer ${
                          selectedPrecision === p ? 'text-brand font-semibold' : 'text-primary'
                        }`}
                      >
                        <span>{p}</span>
                        {selectedPrecision === p && <Check size={10} className="text-brand" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Unit Dropdown (QUOTE vs BASE) */}
              <div className="relative" ref={unitDropdownRef}>
                <button
                  type="button"
                  onClick={() => {
                    setIsUnitOpen(!isUnitOpen);
                    setIsPrecisionOpen(false);
                  }}
                  className="flex items-center gap-0.5 text-[11px] text-secondary hover:text-primary transition-colors cursor-pointer px-1 py-0.5 rounded hover:bg-hover/60"
                >
                  <span className="font-medium">{unit === 'QUOTE' ? quote : base}</span>
                  <ChevronDown size={10} strokeWidth={2} className="opacity-70" />
                </button>

                {isUnitOpen && (
                  <div className="absolute right-0 top-full mt-1 bg-secondary border border-color rounded-md shadow-lg py-1 z-50 min-w-[80px]">
                    <button
                      onClick={() => {
                        setUnit('BASE');
                        setIsUnitOpen(false);
                      }}
                      className={`w-full text-left px-2 py-1 text-[11px] flex items-center justify-between hover:bg-hover transition-colors cursor-pointer ${
                        unit === 'BASE' ? 'text-brand font-semibold' : 'text-primary'
                      }`}
                    >
                      <span>{base}</span>
                      {unit === 'BASE' && <Check size={10} className="text-brand" />}
                    </button>
                    <button
                      onClick={() => {
                        setUnit('QUOTE');
                        setIsUnitOpen(false);
                      }}
                      className={`w-full text-left px-2 py-1 text-[11px] flex items-center justify-between hover:bg-hover transition-colors cursor-pointer ${
                        unit === 'QUOTE' ? 'text-brand font-semibold' : 'text-primary'
                      }`}
                    >
                      <span>{quote}</span>
                      {unit === 'QUOTE' && <Check size={10} className="text-brand" />}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Bid/Ask Imbalance Ratio Indicator */}
          <div className="flex h-[3px] w-full shrink-0">
            <div
              className="bg-danger/80 transition-all duration-300"
              style={{ width: `${askPercent}%` }}
              title={`Asks: ${askPercent}%`}
            />
            <div
              className="bg-success/80 transition-all duration-300"
              style={{ width: `${bidPercent}%` }}
              title={`Bids: ${bidPercent}%`}
            />
          </div>

          <div className="flex items-center justify-between px-2 py-1 text-[10px] text-secondary/70 font-medium shrink-0 h-[20px]">
            <span>Price({quote || 'USDC'})</span>
            <div className="flex">
              <span className="w-[72px] text-right">
                Size({unit === 'QUOTE' ? quote || 'USDC' : base})
              </span>
              <span className="w-[72px] text-right">
                Total({unit === 'QUOTE' ? quote || 'USDC' : base})
              </span>
            </div>
          </div>

          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {viewMode !== 'bids' && (
              <div
                className={`flex flex-col ${viewMode === 'both' ? 'flex-1 min-h-0 justify-end overflow-hidden' : 'flex-1 min-h-0 ob-scroll overflow-y-auto'} pb-0.5`}
              >
                {askRows.length === 0 ? (
                  <div className="text-center text-muted py-6 text-[11px]">Waiting for data…</div>
                ) : (
                  askRows.map(row => {
                    const displaySize = isQuoteUnit ? row.quoteSize : row.size;
                    const displayCum = isQuoteUnit ? row.cumTotalQuote : row.cumTotalBase;
                    return (
                      <OrderbookRow
                        key={`ask-${row.price}`}
                        price={row.price}
                        displaySize={displaySize}
                        displayCumTotal={displayCum}
                        cumPct={Math.min(100, (displayCum / (maxCumTotal || 1)) * 100)}
                        sizePct={Math.min(100, (displaySize / (maxRowSize || 1)) * 100)}
                        isAsk={true}
                        isQuoteUnit={isQuoteUnit}
                        formatPrice={formatPrice}
                        formatVal={formatVal}
                      />
                    );
                  })
                )}
              </div>
            )}

            <div className="flex items-center justify-between px-2.5 py-1.5 shrink-0 select-none">
              <MidPriceBadge symbol={symbol} fallbackPrice={midFallbackPrice} />

              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="text-secondary/60">{t('perps.spread')}</span>
                {spread > 0 ? (
                  <>
                    <span className="font-mono-tabular text-secondary/80 font-medium">
                      {formatPrice(spread)}
                    </span>
                    <span className="font-mono-tabular text-secondary/50">
                      ({spreadPct.toFixed(2)}%)
                    </span>
                  </>
                ) : (
                  <span className="font-mono-tabular text-secondary/50">—</span>
                )}
              </div>
            </div>

            {viewMode !== 'asks' && (
              <div
                className={`flex flex-col ${viewMode === 'both' ? 'flex-1 min-h-0 overflow-hidden' : 'flex-1 min-h-0 ob-scroll overflow-y-auto'} pt-0.5`}
              >
                {bidRows.length === 0 ? (
                  <div className="text-center text-muted py-6 text-[11px]">Waiting for data…</div>
                ) : (
                  bidRows.map(row => {
                    const displaySize = isQuoteUnit ? row.quoteSize : row.size;
                    const displayCum = isQuoteUnit ? row.cumTotalQuote : row.cumTotalBase;
                    return (
                      <OrderbookRow
                        key={`bid-${row.price}`}
                        price={row.price}
                        displaySize={displaySize}
                        displayCumTotal={displayCum}
                        cumPct={Math.min(100, (displayCum / (maxCumTotal || 1)) * 100)}
                        sizePct={Math.min(100, (displaySize / (maxRowSize || 1)) * 100)}
                        isAsk={false}
                        isQuoteUnit={isQuoteUnit}
                        formatPrice={formatPrice}
                        formatVal={formatVal}
                      />
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <TradesTabList quote={quote} />
      )}
    </div>
  );
};
