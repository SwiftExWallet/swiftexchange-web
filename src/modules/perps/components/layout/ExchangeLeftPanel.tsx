import { ChevronDown } from 'lucide-react';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorBoundary } from '@/components/core/ErrorBoundary';

import { useAsterAgent } from '../../adapters/aster/hooks/useAsterAgent';
import { useHyperliquidAgent } from '../../adapters/hyperliquid/hooks/useHyperliquidAgent';
import { useExchangeManager } from '../../core/ExchangeManager';
import { useMarketStore } from '../../core/stores/marketStore';
import { useOrderStore } from '../../core/stores/orderStore';
import { usePositionStore } from '../../core/stores/positionStore';
import TradingChart from '../chart';
import DepthChart from '../chart/DepthChart';
import { DetailsTab } from '../chart/DetailsTab';
import { ExchangeTopBar } from './ExchangeTopBar';
import { AssetsTab } from './tabs/AssetsTab';
import { FundingHistoryTab } from './tabs/FundingHistoryTab';
import { OpenOrdersTab } from './tabs/OpenOrdersTab';
import { OrderHistoryTab } from './tabs/OrderHistoryTab';
import { PositionsTab } from './tabs/PositionsTab';
import { TradeHistoryTab } from './tabs/TradeHistoryTab';
import { TransactionHistoryTab } from './tabs/TransactionHistoryTab';

interface ExchangeChartPanelProps {
  hideTopBar?: boolean;
}

export const ExchangeChartPanel: React.FC<ExchangeChartPanelProps> = ({ hideTopBar }) => {
  const [activeTab, setActiveTab] = useState<'price' | 'depth' | 'details'>('price');

  return (
    <>
      {!hideTopBar && <ExchangeTopBar />}

      <div className="flex-1 w-full h-full bg-primary relative">
        <div className="absolute inset-0">
          {activeTab === 'price' && (
            <ErrorBoundary widgetName="Price Chart">
              <TradingChart activeChartTab={activeTab} onChartTabChange={setActiveTab} />
            </ErrorBoundary>
          )}
          {activeTab === 'depth' && (
            <ErrorBoundary widgetName="Depth Chart">
              <DepthChart activeChartTab={activeTab} onChartTabChange={setActiveTab} />
            </ErrorBoundary>
          )}
          {activeTab === 'details' && (
            <DetailsTab activeChartTab={activeTab} onChartTabChange={setActiveTab} />
          )}
        </div>
      </div>
    </>
  );
};

export const ExchangePositionsPanel: React.FC = () => {
  const { t } = useTranslation('trading');
  const [activeTab, setActiveTab] = useState('Positions');
  const [historyTimeRange, setHistoryTimeRange] = useState<'1d' | '1w'>('1w');
  const [hideOtherSymbols, setHideOtherSymbols] = useState(false);
  const [hideCanceled, setHideCanceled] = useState(false);

  const positions = usePositionStore(state => state.positions);
  const orders = useOrderStore(state => state.orders);
  const selectedSymbol = useMarketStore(state => state.selectedSymbol);
  const asterSymbol = selectedSymbol.replace('-', '');

  const { asterSigner, userAddr: asterUserAddr } = useAsterAgent();
  const { hyperliquidSigner, userAddr: hlUserAddr } = useHyperliquidAgent();
  const currentExchange = useExchangeManager(state => state.currentExchange);
  const userAddr = currentExchange === 'hyperliquid' ? hlUserAddr : asterUserAddr;
  const activeSigner = currentExchange === 'hyperliquid' ? hyperliquidSigner : asterSigner;

  React.useEffect(() => {
    if (currentExchange === 'hyperliquid' && activeTab === 'Transaction History') {
      setActiveTab('Funding History');
    } else if (currentExchange === 'aster' && activeTab === 'Funding History') {
      setActiveTab('Transaction History');
    }
  }, [currentExchange, activeTab]);

  const renderTabContent = () => {
    switch (activeTab) {
      case 'Assets':
        return <AssetsTab />;
      case 'Positions':
        return <PositionsTab signer={activeSigner} userAddr={userAddr!} />;
      case 'Open Orders':
        return (
          <OpenOrdersTab
            signer={activeSigner}
            userAddr={userAddr!}
            hideOtherSymbols={hideOtherSymbols}
            currentSymbol={selectedSymbol}
          />
        );
      case 'Order History':
        return (
          <OrderHistoryTab
            signer={activeSigner}
            userAddr={userAddr!}
            asterSymbol={asterSymbol}
            timeRange={historyTimeRange}
            hideOtherSymbols={hideOtherSymbols}
            hideCanceled={hideCanceled}
          />
        );
      case 'Trade History':
        return (
          <TradeHistoryTab
            signer={activeSigner}
            userAddr={userAddr!}
            asterSymbol={asterSymbol}
            timeRange={historyTimeRange}
            hideOtherSymbols={hideOtherSymbols}
          />
        );
      case 'Transaction History':
        return <TransactionHistoryTab signer={activeSigner} userAddr={userAddr!} />;
      case 'Funding History':
        return (
          <FundingHistoryTab
            userAddr={userAddr!}
            timeRange={historyTimeRange}
            hideOtherSymbols={hideOtherSymbols}
            asterSymbol={asterSymbol}
          />
        );
      default:
        return (
          <div className="flex-1 overflow-y-auto flex items-center justify-center h-full">
            <div className="flex flex-col items-center gap-1.5">
              <div className="w-8 h-8 rounded-full bg-tertiary flex items-center justify-center text-muted mb-1">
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
                >
                  <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
                  <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path>
                  <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>
                </svg>
              </div>
              <span className="text-primary text-[13px] font-medium">No data found</span>
              <span className="text-muted text-[11px]">
                Your {activeTab.toLowerCase()} will show up here
              </span>
            </div>
          </div>
        );
    }
  };

  const tabs = React.useMemo(() => {
    if (currentExchange === 'hyperliquid') {
      return [
        'Open Orders',
        'Positions',
        'Assets',
        'Order History',
        'Trade History',
        'Funding History',
      ];
    }
    return [
      'Open Orders',
      'Positions',
      'Assets',
      'Order History',
      'Trade History',
      'Transaction History',
    ];
  }, [currentExchange]);

  return (
    <div className="flex flex-col h-full relative min-w-0">
      <div className="flex items-center justify-between px-3 h-8.5 border-b border-white/[0.04] text-[11px] text-secondary shrink-0 bg-secondary gap-3">
        <div className="flex items-center gap-4 h-full whitespace-nowrap overflow-x-auto scrollbar-none">
          {tabs.map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`h-full px-1 flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === tab
                  ? 'text-primary font-semibold border-b-2 border-brand'
                  : 'text-secondary hover:text-primary font-medium'
              }`}
            >
              <span>
                {tab === 'Open Orders'
                  ? t('perps.openOrders')
                  : tab === 'Positions'
                    ? t('perps.positions')
                    : tab === 'Assets'
                      ? t('perps.assets')
                      : tab === 'Order History'
                        ? t('perps.orderHistory')
                        : tab === 'Trade History'
                          ? t('perps.tradeHistory')
                          : tab === 'Funding History'
                            ? t('perps.fundingHistory')
                            : tab}
              </span>
              {tab === 'Open Orders' && (
                <span className="bg-tertiary text-secondary font-mono-tabular text-[9.5px] py-0.5 px-1.5 rounded">
                  {
                    Object.values(orders).filter(
                      o => o.status === 'new' || o.status === 'partially_filled'
                    ).length
                  }
                </span>
              )}
              {tab === 'Positions' && (
                <span className="bg-tertiary text-secondary font-mono-tabular text-[9.5px] py-0.5 px-1.5 rounded">
                  {Object.keys(positions).length}
                </span>
              )}
            </button>
          ))}
        </div>
        {(activeTab === 'Open Orders' ||
          activeTab === 'Order History' ||
          activeTab === 'Trade History' ||
          activeTab === 'Transaction History' ||
          activeTab === 'Funding History') && (
          <div className="flex items-center gap-3 shrink-0 text-[11px]">
            {(activeTab === 'Order History' ||
              activeTab === 'Trade History' ||
              activeTab === 'Transaction History' ||
              activeTab === 'Funding History') && (
              <div className="relative inline-flex items-center">
                <select
                  value={historyTimeRange}
                  onChange={e => setHistoryTimeRange(e.target.value as any)}
                  className="bg-tertiary text-secondary hover:text-primary border border-white/[0.08] rounded px-2 py-0.5 text-[10.5px] outline-none cursor-pointer pr-4 appearance-none transition-colors"
                >
                  <option value="1d">1 day</option>
                  <option value="1w">1 week</option>
                </select>
                <ChevronDown
                  size={10}
                  className="absolute right-1 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
                />
              </div>
            )}

            <label className="flex items-center gap-1.5 text-secondary hover:text-primary cursor-pointer transition-colors select-none text-[11px]">
              <input
                type="checkbox"
                checked={hideOtherSymbols}
                onChange={e => setHideOtherSymbols(e.target.checked)}
                className="rounded border-white/[0.1] bg-tertiary text-brand focus:ring-0 cursor-pointer w-3 h-3"
              />
              <span>Hide other symbols</span>
            </label>

            {activeTab === 'Order History' && (
              <label className="flex items-center gap-1.5 text-secondary hover:text-primary cursor-pointer transition-colors select-none text-[11px]">
                <input
                  type="checkbox"
                  checked={hideCanceled}
                  onChange={e => setHideCanceled(e.target.checked)}
                  className="rounded border-white/[0.1] bg-tertiary text-brand focus:ring-0 cursor-pointer w-3 h-3"
                />
                <span>Hide canceled</span>
              </label>
            )}
          </div>
        )}
      </div>
      <div className="flex-1 overflow-hidden relative bg-secondary">{renderTabContent()}</div>
    </div>
  );
};
