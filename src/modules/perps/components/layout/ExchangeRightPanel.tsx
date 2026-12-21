import { ExternalLink, HelpCircle, Sparkles } from 'lucide-react';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

import BigNumber from 'bignumber.js';

import { useNotificationStore } from '../../../../store/notificationStore';
import { parseAsterError } from '../../adapters/aster/api/errors';
import { useAsterAgent } from '../../adapters/aster/hooks/useAsterAgent';
import { useAsterDataSync } from '../../adapters/aster/hooks/useAsterDataSync';
import { useOrders } from '../../adapters/aster/hooks/useOrders';
import { useHyperliquidAgent } from '../../adapters/hyperliquid/hooks/useHyperliquidAgent';
import { useHyperliquidDataStream } from '../../adapters/hyperliquid/hooks/useHyperliquidDataStream';
import { useExchangeManager } from '../../core/ExchangeManager';
import { useAccountStore } from '../../core/stores/accountStore';
import { useMarketStore } from '../../core/stores/marketStore';
import { usePositionStore } from '../../core/stores/positionStore';
import { useTickerStore } from '../../core/stores/tickerStore';
import { useTradeCalculations } from '../../hooks/useTradeCalculations';
import { useUnifiedExecution } from '../../services/useUnifiedExecution';
import { formatPriceToTick, formatQuantityToStep } from '../../utils/precision';
import { toAsterSymbol } from '../../utils/symbol';
import { AccountModal } from '../trade/AccountModal';
import { AssetModeModal } from '../trade/AssetModeModal';
import { LeverageModal } from '../trade/LeverageModal';
import { MarginModeModal } from '../trade/MarginModeModal';
import { OrderForm } from '../trade/OrderForm';

const useLiveTotalPnl = (positions: Record<string, any>) => {
  return useTickerStore(state => {
    const assetCtxByMarket = state.assetCtxByMarket;
    return Object.values(positions).reduce((acc, p) => {
      const isLong = parseFloat(p.size) > 0;
      const markPrice =
        assetCtxByMarket[p.symbol]?.markPx ||
        assetCtxByMarket[p.symbol.replace('-', '')]?.markPx ||
        assetCtxByMarket[p.symbol.replace('USDT', '-USDT')]?.markPx ||
        p.markPrice ||
        '0';
      const entryVal = parseFloat(p.entryPrice);
      const markVal = parseFloat(markPrice);
      const absSize = Math.abs(parseFloat(p.size));
      const pnlVal = isLong ? (markVal - entryVal) * absSize : (entryVal - markVal) * absSize;
      return acc + pnlVal;
    }, 0);
  });
};

const useTotalWalletBalance = (balances: Record<string, any>) => {
  return useTickerStore(state => {
    const assetCtxByMarket = state.assetCtxByMarket;
    return Object.values(balances).reduce((acc, b) => {
      if (b.usdValue && !isNaN(parseFloat(b.usdValue))) {
        return acc + parseFloat(b.usdValue);
      }
      let price = 1;
      if (b.asset !== 'USDT' && b.asset !== 'USDC') {
        const symbol = `${b.asset}USDT`;
        const markPrice =
          assetCtxByMarket[symbol]?.markPx || assetCtxByMarket[`${b.asset}-USDT`]?.markPx;
        if (markPrice) {
          price = parseFloat(markPrice);
        } else if (b.asset === 'ASTER') {
          price = 0.7483;
        } else {
          price = 0;
        }
      }
      return acc + parseFloat(b.total) * price;
    }, 0);
  });
};

export const ExchangeOrderFormPanel: React.FC = () => {
  const asterAgent = useAsterAgent();
  const hyperliquidAgent = useHyperliquidAgent();
  const currentExchange = useExchangeManager(s => s.currentExchange);
  const currentNetwork = useExchangeManager(s => s.currentNetwork);
  const activeAgent = currentExchange === 'hyperliquid' ? hyperliquidAgent : asterAgent;
  const { userAddr } = activeAgent;
  const market = useMarketStore(state => state.markets[state.selectedSymbol]);

  useAsterDataSync(
    currentExchange === 'aster' && asterAgent.isReady ? asterAgent.asterSigner : null,
    currentExchange === 'aster' ? asterAgent.userAddr : null
  );
  useHyperliquidDataStream(currentExchange === 'hyperliquid' ? hyperliquidAgent.userAddr : null);

  const { executeOrder } = useUnifiedExecution();
  const { placeChase, placeBatch } = useOrders(asterAgent.asterSigner, userAddr);
  const selectedSymbol = useMarketStore(state => state.selectedSymbol);
  const assetCtx = useTickerStore(state => state.assetCtxByMarket[selectedSymbol]);
  const currentMarketPrice = parseFloat(assetCtx?.midPx || assetCtx?.markPx || '0') || 0;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeModal, setActiveModal] = useState<
    'margin' | 'leverage' | 'account' | 'assetMode' | null
  >(null);
  const [accountModalTab, setAccountModalTab] = useState<
    'deposit' | 'withdraw' | 'history' | 'faucet'
  >('deposit');

  const handlePlaceOrder = async (payload: any) => {
    if (!activeAgent.isReady || !userAddr) return;

    setIsSubmitting(true);
    try {
      let tif = payload.timeInForce;
      if (payload.isPostOnly) {
        tif = 'GTX';
      }

      const currentMarket =
        market ||
        useMarketStore.getState().markets[payload.symbol] ||
        useMarketStore.getState().markets[payload.symbol.replace(/([A-Z]+)USD(T?)/, '$1-USD$2')];

      let finalSize = String(payload.size || '0');
      if (payload.sizeAsset === 'quote') {
        let conversionPrice = '1';
        if (
          (payload.type === 'LIMIT' ||
            payload.type === 'POST_ONLY' ||
            payload.type === 'STOP' ||
            payload.type === 'TAKE_PROFIT') &&
          payload.price &&
          new BigNumber(payload.price).gt(0)
        ) {
          conversionPrice = String(payload.price);
        } else {
          const assetCtx = useTickerStore.getState().getAssetCtx(payload.symbol);
          conversionPrice =
            assetCtx?.markPx && new BigNumber(assetCtx.markPx).gt(0) ? assetCtx.markPx : '1';
        }

        if (new BigNumber(conversionPrice).gt(0)) {
          finalSize = new BigNumber(payload.size).div(conversionPrice).toString();
        }
      }

      const stepSize = currentMarket?.stepSize || '0.001';
      const tickSize = currentMarket?.tickSize || '0.1';

      const formattedQty = formatQuantityToStep(finalSize, stepSize);
      const formattedPrice = payload.price ? formatPriceToTick(payload.price, tickSize) : undefined;
      const formattedStopPrice = payload.stopPrice
        ? formatPriceToTick(payload.stopPrice, tickSize)
        : undefined;
      const formattedActivation = payload.activationPrice
        ? formatPriceToTick(payload.activationPrice, tickSize)
        : undefined;

      let res: any = null;

      if (payload.type === 'SCALED') {
        const rawLower = parseFloat(payload.scaledPriceLower || '0');
        const rawUpper = parseFloat(payload.scaledPriceUpper || '0');
        const n = parseInt(payload.scaledOrderCount || '5', 10);
        const dist = payload.scaledDistribution || 'FLAT';
        const tSize = parseFloat(finalSize || '0');

        if (n < 2 || n > 20) throw new Error('Order count must be between 2 and 20');
        if (rawLower <= 0 || rawUpper <= 0)
          throw new Error('Please enter valid Lower and Upper prices');

        const pLower = Math.min(rawLower, rawUpper);
        const pUpper = Math.max(rawLower, rawUpper);
        if (pLower === pUpper) throw new Error('Lower and Upper prices cannot be identical');

        const priceStep = (pUpper - pLower) / (n - 1);
        const sumWeights = (n * (n + 1)) / 2;

        const scaledOrders: any[] = [];
        for (let i = 0; i < n; i++) {
          const price = pLower + priceStep * i;

          let size = tSize / n;
          if (dist === 'ASCENDING') size = (tSize * (i + 1)) / sumWeights;
          if (dist === 'DESCENDING') size = (tSize * (n - i)) / sumWeights;

          const fPrice = formatPriceToTick(price, tickSize);
          const fSize = formatQuantityToStep(size, stepSize);

          if (fPrice && fSize && parseFloat(fSize) > 0) {
            scaledOrders.push({
              symbol: toAsterSymbol(payload.symbol),
              side: payload.side,
              type: 'LIMIT',
              quantity: fSize,
              price: fPrice,
              timeInForce: 'GTC',
              reduceOnly: false,
            });
          }
        }

        if (scaledOrders.length === 0)
          throw new Error('Calculated sizes are too small for market step size');

        const minNotional =
          currentMarket?.minNotional || (currentExchange === 'hyperliquid' ? 10.0 : 5.0);
        for (const o of scaledOrders) {
          const splitNotional = parseFloat(o.price) * parseFloat(o.quantity);
          if (splitNotional < minNotional) {
            throw new Error(
              `Each split order must have at least $${minNotional.toFixed(2)} notional (current split is $${splitNotional.toFixed(2)}). Please increase total size or reduce order count.`
            );
          }
        }

        res = await placeBatch(scaledOrders);
      } else if (payload.type === 'CHASE') {
        const formattedChaseOffset = payload.chaseOffset
          ? formatPriceToTick(payload.chaseOffset, tickSize)
          : '0';
        const formattedMaxChaseOffset =
          payload.maxChaseDifferenceEnabled &&
          payload.maxChaseOffset &&
          parseFloat(payload.maxChaseOffset) > 0
            ? formatPriceToTick(payload.maxChaseOffset, tickSize)
            : undefined;

        res = await placeChase({
          symbol: toAsterSymbol(payload.symbol),
          side: payload.side,
          quantity: formattedQty || payload.size,
          quantityUnit: 'BASE',
          reduceOnly: payload.isReduceOnly,
          chaseOffset: formattedChaseOffset,
          maxChaseOffset: formattedMaxChaseOffset,
        });
      } else {
        const isMarket = payload.type === 'MARKET';
        const isTrailingStop = payload.type === 'TRAILING_STOP_MARKET';
        const isPostOnly = payload.type === 'POST_ONLY';

        const attachedTp =
          payload.attachedTpEnabled &&
          payload.attachedTpPrice &&
          new BigNumber(payload.attachedTpPrice).gt(0)
            ? formatPriceToTick(payload.attachedTpPrice, tickSize)
            : undefined;

        const attachedSl =
          payload.attachedSlEnabled &&
          payload.attachedSlPrice &&
          new BigNumber(payload.attachedSlPrice).gt(0)
            ? formatPriceToTick(payload.attachedSlPrice, tickSize)
            : undefined;

        res = await executeOrder({
          symbol: payload.symbol,
          side: payload.side,
          type: payload.type,
          price: !isMarket && !isTrailingStop ? formattedPrice || '0' : '0',
          size: formattedQty || payload.size,
          reduceOnly: isPostOnly ? false : payload.isReduceOnly,
          timeInForce: !isMarket && !isTrailingStop ? (isPostOnly ? 'GTX' : tif) : undefined,
          stopPrice: !isMarket && !isTrailingStop ? formattedStopPrice : undefined,
          callbackRate: isTrailingStop ? payload.callbackRate || '1.0' : undefined,
          activationPrice: isTrailingStop ? formattedActivation : undefined,
          currentPrice: currentMarketPrice,
          attachedTpPrice: attachedTp,
          attachedSlPrice: attachedSl,
        });

        if (currentExchange !== 'hyperliquid') {
          if (attachedTp) {
            const oppositeSide: 'BUY' | 'SELL' = payload.side === 'BUY' ? 'SELL' : 'BUY';
            try {
              await executeOrder({
                symbol: payload.symbol,
                side: oppositeSide,
                type: 'TAKE_PROFIT_MARKET',
                price: '0',
                size: formattedQty || payload.size,
                reduceOnly: true,
                stopPrice: attachedTp,
                workingType: payload.attachedTpTrigger || 'MARK_PRICE',
                currentPrice: currentMarketPrice,
              });
            } catch (tpErr: any) {
              console.warn('Attached Take Profit order notice:', tpErr);
              useNotificationStore.getState().showToast({
                type: 'SYSTEM',
                status: 'error',
                title: 'Take Profit Failed',
                message: tpErr?.message || 'Failed to place attached Take Profit order',
              });
            }
          }

          if (attachedSl) {
            const oppositeSide: 'BUY' | 'SELL' = payload.side === 'BUY' ? 'SELL' : 'BUY';
            try {
              await executeOrder({
                symbol: payload.symbol,
                side: oppositeSide,
                type: 'STOP_MARKET',
                price: '0',
                size: formattedQty || payload.size,
                reduceOnly: true,
                stopPrice: attachedSl,
                workingType: payload.attachedSlTrigger || 'MARK_PRICE',
                currentPrice: currentMarketPrice,
              });
            } catch (slErr: any) {
              console.warn('Attached Stop Loss order notice:', slErr);
              useNotificationStore.getState().showToast({
                type: 'SYSTEM',
                status: 'error',
                title: 'Stop Loss Failed',
                message: slErr?.message || 'Failed to place attached Stop Loss order',
              });
            }
          }
        }
      }

      const txHash =
        res?.newChainData?.hash || (Array.isArray(res) && res[0]?.newChainData?.hash) || undefined;
      const explorerBase =
        currentNetwork === 'testnet'
          ? 'https://www.asterdex-testnet.com/en/explorer/tx/'
          : 'https://www.asterdex.com/en/explorer/tx/';

      const typeLabel =
        payload.type === 'TRAILING_STOP_MARKET'
          ? 'Trailing Stop'
          : payload.type === 'POST_ONLY'
            ? 'Post Only (Maker)'
            : payload.type === 'CHASE'
              ? 'Chase'
              : payload.type === 'SCALED'
                ? `Scaled (${payload.scaledOrderCount} orders)`
                : payload.type;

      useNotificationStore.getState().showToast({
        type: 'DYDX',
        title: 'Order Placed',
        status: 'success',
        message: `${payload.side} ${typeLabel} ${formattedQty || payload.size} ${payload.symbol.split('-')[0]} placed successfully.`,
        txHash: txHash || undefined,
        explorerUrl: txHash ? `${explorerBase}${txHash}` : undefined,
      });
    } catch (err: any) {
      console.error('Failed to place order:', err);
      const parsedErr = parseAsterError(err);
      const errorMsg =
        parsedErr.userMessage || err?.userMessage || err?.message || 'Failed to place order';

      useNotificationStore.getState().showToast({
        type: 'DYDX',
        title: 'Order Failed',
        status: 'error',
        message: errorMsg,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-secondary border border-color rounded-lg h-full min-h-0 flex flex-col overflow-hidden relative">
      <OrderForm
        onSubmitOrder={handlePlaceOrder}
        isLoading={isSubmitting}
        onOpenMarginModal={() => setActiveModal('margin')}
        onOpenLeverageModal={() => setActiveModal('leverage')}
        onOpenDepositModal={() => {
          setAccountModalTab('deposit');
          setActiveModal('account');
        }}
      />

      <AssetModeModal isOpen={activeModal === 'assetMode'} onClose={() => setActiveModal(null)} />
      <MarginModeModal isOpen={activeModal === 'margin'} onClose={() => setActiveModal(null)} />
      <LeverageModal isOpen={activeModal === 'leverage'} onClose={() => setActiveModal(null)} />
      <AccountModal
        isOpen={activeModal === 'account'}
        onClose={() => setActiveModal(null)}
        initialTab={accountModalTab}
      />
    </div>
  );
};

export const ExchangeAccountPanel: React.FC = () => {
  const { t } = useTranslation('trading');
  const asterAgent = useAsterAgent();
  const hyperliquidAgent = useHyperliquidAgent();
  const currentExchange = useExchangeManager(s => s.currentExchange);
  const currentNetwork = useExchangeManager(s => s.currentNetwork);
  const activeAgent = currentExchange === 'hyperliquid' ? hyperliquidAgent : asterAgent;
  const isAgentReady = activeAgent.isReady;
  const isLoadingBalance = useAccountStore(state => state.isLoading);
  const market = useMarketStore(state => state.markets[state.selectedSymbol]);

  const [activeModal, setActiveModal] = useState<
    'margin' | 'leverage' | 'account' | 'assetMode' | null
  >(null);
  const [accountModalTab, setAccountModalTab] = useState<
    'deposit' | 'withdraw' | 'history' | 'faucet'
  >('deposit');

  const handleOpenAccount = (tab: 'deposit' | 'withdraw' | 'history' | 'faucet') => {
    setAccountModalTab(tab);
    setActiveModal('account');
  };

  const { totalMaintenanceMargin, crossMarginRatio } = useTradeCalculations(
    market?.symbol || 'BTCUSDT',
    '0',
    'quote',
    1,
    'cross'
  );

  const balances = useAccountStore(state => state.balances);
  const multiAssetsMargin = useAccountStore(state => state.multiAssetsMargin);
  const storeMarginBalance = useAccountStore(state => state.totalMarginBalance);
  const positions = usePositionStore(state => state.positions);
  const totalPnl = useLiveTotalPnl(positions);
  const calculatedWalletBalance = useTotalWalletBalance(balances);

  const isAster = currentExchange === 'aster';

  // Perp Total Value is the total USD valuation of all assets in the perpetual account
  const perpTotalValue = calculatedWalletBalance;
  const perpCurrency = isAster ? 'USD' : 'USDC';

  // Margin Equity:
  // In Multi-Asset Mode on Aster: storeMarginBalance (multi-asset collateral equity in USD)
  // In Single-Asset Mode on Aster: settlement asset balance (USDT) + totalPnl in USDT
  // On Hyperliquid: (USDC balance + totalPnl) in USDC
  const marginEquity = isAster
    ? multiAssetsMargin && storeMarginBalance && parseFloat(storeMarginBalance) > 0
      ? parseFloat(storeMarginBalance)
      : parseFloat(balances['USDT']?.total || balances['USDT']?.marginBalance || '0') + totalPnl
    : parseFloat(
        balances['USDC']?.marginBalance ||
          balances['USDC']?.total ||
          balances['USD']?.marginBalance ||
          balances['USD']?.total ||
          '0'
      );

  const marginCurrency = isAster ? (multiAssetsMargin ? 'USD' : 'USDT') : 'USDC';

  return (
    <div className="bg-secondary border border-color rounded-lg p-3 space-y-2.5 h-full min-h-0 overflow-y-auto scrollbar-thin flex flex-col justify-between">
      <div className="space-y-2.5">
        {/* Action Buttons: Aster Style Segmented Action Row */}
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => handleOpenAccount('deposit')}
            className="flex-1 bg-brand hover:bg-brand-hover text-white py-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer text-center shadow-xs"
          >
            {t('perps.deposit')}
          </button>
          <button
            type="button"
            onClick={() => handleOpenAccount('withdraw')}
            className="flex-1 bg-tertiary hover:bg-hover border border-color text-secondary hover:text-primary py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer text-center"
          >
            {t('perps.withdraw')}
          </button>
        </div>

        {/* Testnet Faucet Quick Link if on Testnet */}
        {currentNetwork === 'testnet' && isAster && (
          <a
            href="https://www.asterdex-testnet.com/en/faucet"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full bg-warning/10 hover:bg-warning/20 text-warning border border-warning/30 py-1.5 rounded-md text-[11px] font-medium transition-all cursor-pointer flex items-center justify-center gap-1.5"
          >
            <Sparkles size={12} className="text-warning" />
            <span>Claim Aster Testnet Faucet</span>
            <ExternalLink size={10} className="opacity-70" />
          </a>
        )}

        {currentNetwork === 'testnet' && !isAster && (
          <a
            href="https://app.hyperliquid-testnet.xyz"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 py-1.5 rounded-md text-[11px] font-medium transition-all cursor-pointer flex items-center justify-center gap-1.5"
          >
            <Sparkles size={12} className="text-cyan-400" />
            <span>Claim Hyperliquid Testnet Faucet</span>
            <ExternalLink size={10} className="opacity-70" />
          </a>
        )}

        {/* Account Equity Section */}
        <div className="space-y-1">
          <h4 className="text-[11px] font-medium text-primary mb-0.5">
            {t('perps.accountEquity')}
          </h4>
          <div className="flex justify-between items-center text-[11px] text-secondary">
            <span>{t('perps.spotTotalValue')}</span>
            {isLoadingBalance ? (
              <div className="h-3 w-16 bg-gradient-to-r from-tertiary via-hover to-tertiary bg-[length:200%_100%] animate-pulse rounded" />
            ) : (
              <span className="text-primary font-medium">
                {isAgentReady ? `0.00 ${perpCurrency}` : '--'}
              </span>
            )}
          </div>
          <div className="flex justify-between items-center text-[11px] text-secondary">
            <span>{t('perps.perpTotalValue')}</span>
            {isLoadingBalance ? (
              <div className="h-3 w-16 bg-gradient-to-r from-tertiary via-hover to-tertiary bg-[length:200%_100%] animate-pulse rounded" />
            ) : (
              <span className="text-primary font-medium">
                {isAgentReady ? `${perpTotalValue.toFixed(2)} ${perpCurrency}` : '--'}
              </span>
            )}
          </div>
          <div className="flex justify-between items-center text-[11px] text-secondary">
            <span>Perpetuals Unrealized Pnl</span>
            {isLoadingBalance ? (
              <div className="h-3 w-16 bg-gradient-to-r from-tertiary via-hover to-tertiary bg-[length:200%_100%] animate-pulse rounded" />
            ) : (
              <span
                className={`font-medium ${
                  !isAgentReady
                    ? 'text-primary'
                    : totalPnl > 0
                      ? 'text-success'
                      : totalPnl < 0
                        ? 'text-danger'
                        : 'text-primary'
                }`}
              >
                {!isAgentReady
                  ? '--'
                  : `${totalPnl > 0 ? '+' : ''}${totalPnl.toFixed(2)} ${perpCurrency}`}
              </span>
            )}
          </div>
        </div>

        {/* Margin Section */}
        <div className="space-y-1">
          <h4 className="text-[11px] font-medium text-primary mb-0.5">Margin</h4>
          <div className="flex justify-between items-center text-[11px] text-secondary">
            <span>Account Margin Ratio</span>
            <div className="flex items-center gap-1">
              {isAgentReady && !isLoadingBalance && (
                <div
                  className={`w-2 h-2 rounded-full ${
                    crossMarginRatio > 80
                      ? 'bg-danger'
                      : crossMarginRatio > 50
                        ? 'bg-warning'
                        : 'bg-success'
                  }`}
                />
              )}
              {isLoadingBalance ? (
                <div className="h-3 w-10 bg-gradient-to-r from-tertiary via-hover to-tertiary bg-[length:200%_100%] animate-pulse rounded" />
              ) : (
                <span
                  className={`font-medium ${
                    !isAgentReady
                      ? 'text-primary'
                      : crossMarginRatio > 80
                        ? 'text-danger'
                        : crossMarginRatio > 50
                          ? 'text-warning'
                          : 'text-success'
                  }`}
                >
                  {isAgentReady ? `${crossMarginRatio.toFixed(2)}%` : '--'}
                </span>
              )}
            </div>
          </div>
          <div className="flex justify-between items-center text-[11px] text-secondary">
            <span>Account Maintenance Margin</span>
            {isLoadingBalance ? (
              <div className="h-3 w-16 bg-gradient-to-r from-tertiary via-hover to-tertiary bg-[length:200%_100%] animate-pulse rounded" />
            ) : (
              <span className="text-primary font-medium">
                {isAgentReady ? `${totalMaintenanceMargin.toFixed(2)} ${marginCurrency}` : '--'}
              </span>
            )}
          </div>
          <div className="flex justify-between items-center text-[11px] text-secondary">
            <span className="flex items-center gap-1">
              Account Equity <HelpCircle size={10} className="text-secondary" />
            </span>
            {isLoadingBalance ? (
              <div className="h-3 w-16 bg-gradient-to-r from-tertiary via-hover to-tertiary bg-[length:200%_100%] animate-pulse rounded" />
            ) : (
              <span className="text-primary font-medium">
                {isAgentReady ? `${marginEquity.toFixed(2)} ${marginCurrency}` : '--'}
              </span>
            )}
          </div>
        </div>
      </div>

      {isAster && (
        <button
          type="button"
          onClick={() => setActiveModal('assetMode')}
          className="w-full py-2 px-3 text-[11px] flex items-center justify-between text-secondary bg-tertiary rounded-md hover:text-primary hover:bg-hover transition-colors cursor-pointer mt-1 border border-color shadow-2xs"
        >
          <div className="flex items-center gap-2">
            <span className="font-semibold text-primary">
              {multiAssetsMargin ? 'Multi-Asset Mode' : 'Single-Asset Mode'}
            </span>
          </div>
          <span className="text-[10px] text-muted hover:text-primary transition-colors">
            Switch Mode
          </span>
        </button>
      )}

      {isAster && isAgentReady && (
        <div className="w-full py-1.5 px-3 text-[11px] flex items-center justify-between text-secondary bg-tertiary/70 rounded-md mt-1 border border-color">
          <div className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
            <span className="text-primary font-medium text-[10px]">Session Active</span>
            <span className="text-[10px] text-muted font-mono">
              ({asterAgent.timeRemaining || '30d'})
            </span>
          </div>
          <button
            type="button"
            disabled={asterAgent.isRevoking}
            onClick={async () => {
              try {
                await asterAgent.revokeSession();
              } catch (e) {
                console.error('Revocation failed:', e);
              }
            }}
            className="text-[10px] text-rose-400 hover:text-rose-300 font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            {asterAgent.isRevoking ? 'Revoking...' : 'Revoke'}
          </button>
        </div>
      )}

      <AssetModeModal isOpen={activeModal === 'assetMode'} onClose={() => setActiveModal(null)} />
      <AccountModal
        isOpen={activeModal === 'account'}
        onClose={() => setActiveModal(null)}
        initialTab={accountModalTab}
      />
    </div>
  );
};

export const ExchangeRightPanel: React.FC = () => {
  return (
    <div className="w-full shrink-0 flex flex-col gap-1 overflow-y-auto scrollbar-thin h-full">
      <div className="shrink-0">
        <ExchangeOrderFormPanel />
      </div>
      <div className="shrink-0">
        <ExchangeAccountPanel />
      </div>
    </div>
  );
};
