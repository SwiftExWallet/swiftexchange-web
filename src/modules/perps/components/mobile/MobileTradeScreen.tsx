import {
  AlertCircle,
  ArrowLeft,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  Plus,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useShallow } from 'zustand/react/shallow';

import BigNumber from 'bignumber.js';

import { useNotificationStore } from '../../../../store/notificationStore';
import { useWalletStore } from '../../../walletconnect/store/walletConnectStore';
import { parseAsterError } from '../../adapters/aster/api/errors';
import { useAsterAgent } from '../../adapters/aster/hooks/useAsterAgent';
import { useOrders } from '../../adapters/aster/hooks/useOrders';
import { useHyperliquidAgent } from '../../adapters/hyperliquid/hooks/useHyperliquidAgent';
import { useExchangeManager } from '../../core/ExchangeManager';
import { useAccountStore } from '../../core/stores/accountStore';
import { useLeverageStore } from '../../core/stores/leverageStore';
import { useMarketStore } from '../../core/stores/marketStore';
import { type OrderType, useOrderEntryStore } from '../../core/stores/orderEntryStore';
import { useOrderbookStore } from '../../core/stores/orderbookStore';
import { usePositionStore } from '../../core/stores/positionStore';
import { useTickerStore } from '../../core/stores/tickerStore';
import { useTradeCalculations } from '../../hooks/useTradeCalculations';
import { type UnifiedOrderParams, useUnifiedExecution } from '../../services/useUnifiedExecution';
import { calculateLiquidationPrice } from '../../utils/liquidationCalculator';
import { validateOrder } from '../../utils/orderValidation';
import {
  formatPriceToTick,
  formatQuantityToStep,
  safeDecimals,
  safeFormatNumber,
} from '../../utils/precision';
import { ExchangeNetworkSelector } from '../layout/ExchangeNetworkSelector';
import { AccountModal } from '../trade/AccountModal';
import { LeverageModal } from '../trade/LeverageModal';
import { TpSlSection } from '../trade/TpSlSection';
import { MobileMiniOrderbook } from './MobileMiniOrderbook';

interface MobileTradeScreenProps {
  onBack: () => void;
  side: 'BUY' | 'SELL';
  onSwitchSide: (side: 'BUY' | 'SELL') => void;
}

const PERCENT_BUTTONS = [25, 50, 75, 100];

const ADVANCED_ORDER_TYPES: {
  label: string;
  value: OrderType;
  badge: string;
  badgeColor: string;
  description: string;
}[] = [
  {
    label: 'Stop Limit',
    value: 'STOP',
    badge: 'Conditional',
    badgeColor: 'text-amber-400 bg-amber-400/10 border-amber-400/20',
    description: 'Trigger at stop price, then place a limit order at specified target price',
  },
  {
    label: 'Stop Market',
    value: 'STOP_MARKET',
    badge: 'Trigger',
    badgeColor: 'text-amber-400 bg-amber-400/10 border-amber-400/20',
    description: 'Trigger at stop price, then execute immediately at best market price',
  },
  {
    label: 'Trailing Stop',
    value: 'TRAILING_STOP_MARKET',
    badge: 'Algo',
    badgeColor: 'text-purple-400 bg-purple-400/10 border-purple-400/20',
    description:
      'Tracks market peak price and triggers execution when price reverses by callback %',
  },
  {
    label: 'Post Only',
    value: 'POST_ONLY',
    badge: 'Maker (GTX)',
    badgeColor: 'text-blue-400 bg-blue-400/10 border-blue-400/20',
    description: 'Guaranteed maker order (GTX) to capture rebates and eliminate taker fees',
  },
  {
    label: 'Chase Order',
    value: 'CHASE',
    badge: 'Algo',
    badgeColor: 'text-cyan-400 bg-cyan-400/10 border-cyan-400/20',
    description: 'Dynamically readjusts order price to chase best bid/ask or offset gap',
  },
  {
    label: 'Scaled Order',
    value: 'SCALED',
    badge: 'Algo',
    badgeColor: 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20',
    description: 'Distributes size across multiple limit orders within a defined price range',
  },
];

const getOrderTypeLabel = (type: OrderType): string => {
  switch (type) {
    case 'MARKET':
      return 'Market';
    case 'LIMIT':
      return 'Limit';
    case 'STOP':
      return 'Stop Limit';
    case 'STOP_MARKET':
      return 'Stop Market';
    case 'TRAILING_STOP_MARKET':
      return 'Trailing Stop';
    case 'POST_ONLY':
      return 'Post Only';
    case 'CHASE':
      return 'Chase Order';
    case 'SCALED':
      return 'Scaled Order';
    default:
      return type;
  }
};

const isAdvancedOrder = (type: OrderType): boolean => {
  return type !== 'MARKET' && type !== 'LIMIT';
};

export const MobileTradeScreen: React.FC<MobileTradeScreenProps> = ({
  onBack,
  side,
  onSwitchSide,
}) => {
  const isLong = side === 'BUY';
  const store = useOrderEntryStore(
    useShallow(s => ({
      activationPrice: s.activationPrice,
      attachedSlEnabled: s.attachedSlEnabled,
      attachedSlPrice: s.attachedSlPrice,
      attachedSlTrigger: s.attachedSlTrigger,
      attachedTpEnabled: s.attachedTpEnabled,
      attachedTpPrice: s.attachedTpPrice,
      attachedTpTrigger: s.attachedTpTrigger,
      callbackRate: s.callbackRate,
      chaseOffset: s.chaseOffset,
      chasePriceMode: s.chasePriceMode,
      isReduceOnly: s.isReduceOnly,
      leverage: s.leverage,
      leverageBySymbol: s.leverageBySymbol,
      marginType: s.marginType,
      marginTypeBySymbol: s.marginTypeBySymbol,
      maxChaseDifferenceEnabled: s.maxChaseDifferenceEnabled,
      maxChaseOffset: s.maxChaseOffset,
      orderType: s.orderType,
      price: s.price,
      scaledDistribution: s.scaledDistribution,
      scaledOrderCount: s.scaledOrderCount,
      scaledPriceLower: s.scaledPriceLower,
      scaledPriceUpper: s.scaledPriceUpper,
      setActivationPrice: s.setActivationPrice,
      setAttachedSlEnabled: s.setAttachedSlEnabled,
      setAttachedSlPrice: s.setAttachedSlPrice,
      setAttachedSlTrigger: s.setAttachedSlTrigger,
      setAttachedTpEnabled: s.setAttachedTpEnabled,
      setAttachedTpPrice: s.setAttachedTpPrice,
      setAttachedTpTrigger: s.setAttachedTpTrigger,
      setCallbackRate: s.setCallbackRate,
      setChaseOffset: s.setChaseOffset,
      setChasePriceMode: s.setChasePriceMode,
      setOrderType: s.setOrderType,
      setPrice: s.setPrice,
      setScaledDistribution: s.setScaledDistribution,
      setScaledOrderCount: s.setScaledOrderCount,
      setScaledPriceLower: s.setScaledPriceLower,
      setScaledPriceUpper: s.setScaledPriceUpper,
      setSize: s.setSize,
      setSizeAsset: s.setSizeAsset,
      setStopPrice: s.setStopPrice,
      side: s.side,
      size: s.size,
      sizeAsset: s.sizeAsset,
      stopPrice: s.stopPrice,
      syncForSymbol: s.syncForSymbol,
      timeInForce: s.timeInForce,
    }))
  );
  const selectedSymbol = useMarketStore(state => state.selectedSymbol);
  const markets = useMarketStore(state => state.markets);
  const currentMarket = markets[selectedSymbol] || markets[selectedSymbol.replace('-', '')];
  const baseAsset = currentMarket?.baseAsset || selectedSymbol.split('-')[0] || 'BTC';
  const quoteAsset = currentMarket?.quoteAsset || selectedSymbol.split('-')[1] || 'USDT';

  const cleanSym = selectedSymbol.replace('-', '');
  const markPriceStr = useTickerStore(
    state =>
      state.assetCtxByMarket[cleanSym]?.markPx ||
      state.assetCtxByMarket[`${cleanSym}USDT`]?.markPx ||
      state.assetCtxByMarket[selectedSymbol]?.markPx ||
      '0'
  );
  const currentPrice = parseFloat(markPriceStr) || 0;

  const currentExchange = useExchangeManager(state => state.currentExchange);
  const currentNetwork = useExchangeManager(state => state.currentNetwork);
  const { isReady, loading: isSigning, executeOrder } = useUnifiedExecution();
  const asterAgent = useAsterAgent();
  const hyperliquidAgent = useHyperliquidAgent();
  const activeAgent = currentExchange === 'hyperliquid' ? hyperliquidAgent : asterAgent;
  const { isReady: isAgentReady, deriveAgentKey, deriveState, error: deriveError } = activeAgent;
  const isEvmConnected = useWalletStore(state => !!state.connectedWallets.evm?.address);
  const openWalletModal = useWalletStore(state => state.openModal);
  const rawIsDepositError =
    deriveState === 'error' &&
    (deriveError?.message?.includes('Must deposit') ||
      deriveError?.message?.includes('after deposit') ||
      deriveError?.message?.includes('-5050'));
  const isSignerOffline =
    deriveState === 'error' &&
    (deriveError?.message?.includes('Signer') ||
      deriveError?.message?.includes('offline') ||
      deriveError?.message?.includes('Unavailable'));

  useEffect(() => {
    if (currentExchange === 'hyperliquid') {
      const currentType = useOrderEntryStore.getState().orderType;
      if (
        currentType === 'SCALED' ||
        currentType === 'CHASE' ||
        currentType === 'TRAILING_STOP_MARKET'
      ) {
        useOrderEntryStore.getState().setOrderType('LIMIT');
      }
    }
  }, [currentExchange]);

  // Sync store for symbol
  useEffect(() => {
    if (selectedSymbol) {
      store.syncForSymbol(selectedSymbol);
    }
  }, [selectedSymbol]);

  // Decimals
  const baseDecimals = safeDecimals(currentMarket?.stepSize, 3, 8);
  const priceDecimals = safeDecimals(currentMarket?.tickSize, 2, 8);

  // Active Leverage & Margin Mode
  const symbolLeverage =
    store.leverageBySymbol[selectedSymbol] ||
    store.leverageBySymbol[cleanSym] ||
    store.leverage ||
    (currentMarket?.maxLeverage ? Math.min(currentMarket.maxLeverage, 100) : 20);
  const symbolMarginType =
    store.marginTypeBySymbol[selectedSymbol] ||
    store.marginTypeBySymbol[cleanSym] ||
    store.marginType ||
    'cross';

  // Balances
  const balances = useAccountStore(state => state.balances);
  const availableBalanceStr = useAccountStore(state => state.availableBalance);
  const totalMarginBalanceStr = useAccountStore(state => state.totalMarginBalance);
  const totalWalletBalanceStr = useAccountStore(state => state.totalWalletBalance);
  const isAccountLoading = useAccountStore(state => state.isLoading);

  // Calculations from desktop hook
  const {
    orderCost,
    maxPossibleSize,
    walletBalance: calcWalletBalance,
  } = useTradeCalculations(
    selectedSymbol,
    store.size || '0',
    store.sizeAsset,
    symbolLeverage,
    symbolMarginType
  );
  const maxOrderSize = maxPossibleSize;

  // Robust live available margin determination
  const availableMargin = useMemo(() => {
    if (calcWalletBalance > 0) return calcWalletBalance;
    if (availableBalanceStr && parseFloat(availableBalanceStr) > 0) {
      return parseFloat(availableBalanceStr);
    }
    const qBal = balances[quoteAsset] || balances['USDT'] || balances['USDC'] || balances['USD'];
    if (qBal) {
      return parseFloat(qBal.available || qBal.total || '0');
    }
    if (totalMarginBalanceStr && parseFloat(totalMarginBalanceStr) > 0) {
      return parseFloat(totalMarginBalanceStr);
    }
    if (totalWalletBalanceStr && parseFloat(totalWalletBalanceStr) > 0) {
      return parseFloat(totalWalletBalanceStr);
    }
    return 0;
  }, [
    calcWalletBalance,
    availableBalanceStr,
    balances,
    quoteAsset,
    totalMarginBalanceStr,
    totalWalletBalanceStr,
  ]);

  const positions = usePositionStore(state => state.positions);
  const bracketsBySymbol = useLeverageStore(state => state.bracketsBySymbol);

  const hasFunds =
    availableMargin > 0 ||
    calcWalletBalance > 0 ||
    (totalWalletBalanceStr ? parseFloat(totalWalletBalanceStr) > 0 : false) ||
    (totalMarginBalanceStr ? parseFloat(totalMarginBalanceStr) > 0 : false) ||
    Object.keys(positions).length > 0;

  const estimatedLiquidationPrice = useMemo(() => {
    const numSize = parseFloat(store.size || '0');
    if (!numSize || numSize <= 0 || isNaN(numSize)) return null;

    const entryPx =
      store.orderType === 'LIMIT' && parseFloat(store.price) > 0
        ? parseFloat(store.price)
        : currentPrice;

    if (!entryPx || entryPx <= 0) return null;

    const symNoDash = cleanSym;
    const brackets = bracketsBySymbol[symNoDash] || bracketsBySymbol[selectedSymbol];

    let mmr = 0.005;
    if (brackets && brackets.length > 0) {
      const notional = store.sizeAsset === 'quote' ? numSize : numSize * entryPx;
      const matched =
        brackets.find(b => notional <= b.notionalCap) || brackets[brackets.length - 1];
      if (matched) {
        mmr = matched.maintMarginRatio || 0.005;
      }
    }

    const lev = Math.max(1, symbolLeverage);

    // If order size > 0 and in cross margin mode with wallet balance, calculate exact cross margin liq price
    if (numSize > 0 && symbolMarginType === 'cross' && availableMargin > 0) {
      let baseQty = numSize;
      if (store.sizeAsset === 'quote') {
        baseQty = numSize / entryPx;
      }
      const positionAmt = isLong ? String(baseQty) : String(-baseQty);

      const crossLiq = calculateLiquidationPrice({
        position: {
          symbol: selectedSymbol,
          size: positionAmt,
          entryPrice: String(entryPx),
          markPrice: String(entryPx),
          liquidationPrice: '0',
          unrealizedPnl: '0',
          leverage: lev,
          marginType: 'cross',
          isolatedMargin: '0',
        },
        allPositions: Object.values(positions),
        balances,
        isMultiAsset: false,
        bracketsBySymbol,
      });

      if (crossLiq !== null && crossLiq > 0) {
        return crossLiq;
      }
    }

    // Standard isolated or baseline leverage liquidation formula
    if (isLong) {
      const denom = 1 - mmr;
      if (denom <= 0) return null;
      const liq = (entryPx * (1 - 1 / lev)) / denom;
      return liq > 0 ? liq : null;
    } else {
      const denom = 1 + mmr;
      if (denom <= 0) return null;
      const liq = (entryPx * (1 + 1 / lev)) / denom;
      return liq > 0 ? liq : null;
    }
  }, [
    currentPrice,
    store.price,
    store.size,
    store.sizeAsset,
    store.orderType,
    cleanSym,
    selectedSymbol,
    symbolLeverage,
    symbolMarginType,
    isLong,
    availableMargin,
    balances,
    positions,
    bracketsBySymbol,
  ]);

  const { placeChase, placeBatch } = useOrders(asterAgent.asterSigner, asterAgent.userAddr);

  // Live orderbook reference for Chase Orders (best bid/ask)
  const book = useOrderbookStore(state => state.books[selectedSymbol] || state.books[cleanSym]);
  const bestBid =
    book?.bids?.[0]?.price || (currentPrice > 0 ? currentPrice.toFixed(priceDecimals) : '--');
  const bestAsk =
    book?.asks?.[0]?.price || (currentPrice > 0 ? currentPrice.toFixed(priceDecimals) : '--');

  const gapNum = parseFloat(store.chaseOffset) || 0;
  const numBestBid = parseFloat(bestBid);
  const numBestAsk = parseFloat(bestAsk);
  const yourBid =
    !isNaN(numBestBid) && numBestBid > 0 ? (numBestBid - gapNum).toFixed(priceDecimals) : bestBid;
  const yourAsk =
    !isNaN(numBestAsk) && numBestAsk > 0 ? (numBestAsk + gapNum).toFixed(priceDecimals) : bestAsk;

  // Validation
  const relevantBalances = useMemo(() => Object.values(balances), [balances]);
  const validation = useMemo(() => {
    return validateOrder(
      currentMarket,
      currentPrice,
      relevantBalances,
      side,
      store.orderType,
      store.price,
      store.size,
      store.sizeAsset,
      store.stopPrice,
      store.callbackRate,
      maxOrderSize,
      store.scaledPriceLower,
      store.scaledPriceUpper,
      store.scaledOrderCount,
      store.attachedTpEnabled,
      store.attachedTpPrice,
      store.attachedSlEnabled,
      store.attachedSlPrice
    );
  }, [
    currentMarket,
    currentPrice,
    relevantBalances,
    side,
    store.orderType,
    store.price,
    store.size,
    store.sizeAsset,
    store.stopPrice,
    store.callbackRate,
    maxOrderSize,
    store.scaledPriceLower,
    store.scaledPriceUpper,
    store.scaledOrderCount,
    store.attachedTpEnabled,
    store.attachedTpPrice,
    store.attachedSlEnabled,
    store.attachedSlPrice,
  ]);

  const [showOrderTypeMenu, setShowOrderTypeMenu] = useState(false);
  const [showLeverageModal, setShowLeverageModal] = useState(false);
  const [accountModalTab, setAccountModalTab] = useState<'deposit' | 'withdraw' | 'faucet' | null>(
    null
  );
  const [sliderVal, setSliderVal] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (submitError) {
      setSubmitError(null);
    }
  }, [
    store.size,
    store.price,
    store.stopPrice,
    store.callbackRate,
    store.attachedTpPrice,
    store.attachedSlPrice,
    store.orderType,
    store.side,
    store.sizeAsset,
  ]);

  // Effective limit price
  const activePrice =
    store.orderType === 'LIMIT' || store.orderType === 'POST_ONLY'
      ? parseFloat(store.price) || currentPrice
      : currentPrice;

  // Slider change handler
  const handleSliderChange = (percent: number) => {
    setSliderVal(percent);
    if (!currentPrice || currentPrice <= 0 || availableMargin <= 0) return;

    const maxUsd = new BigNumber(availableMargin).times(symbolLeverage).times(0.98);
    const targetUsd = maxUsd.times(percent).dividedBy(100);

    if (store.sizeAsset === 'quote') {
      store.setSize(targetUsd.isGreaterThan(0) ? targetUsd.toFixed(2, BigNumber.ROUND_DOWN) : '');
    } else {
      const targetBase = targetUsd.dividedBy(currentPrice);
      if (currentMarket?.stepSize) {
        store.setSize(
          targetBase.isGreaterThan(0)
            ? formatQuantityToStep(targetBase.toString(), currentMarket.stepSize)
            : ''
        );
      } else {
        store.setSize(
          targetBase.isGreaterThan(0) ? targetBase.toFixed(baseDecimals, BigNumber.ROUND_DOWN) : ''
        );
      }
    }
  };

  // Quick fill price from orderbook
  const handleSelectPriceFromBook = (px: string) => {
    if (store.orderType === 'MARKET') {
      store.setOrderType('LIMIT');
    }
    store.setPrice(px);
  };

  // Toggle size currency (Base token vs Quote USD)
  const handleCurrencyToggle = () => {
    const newAsset = store.sizeAsset === 'base' ? 'quote' : 'base';
    const bnSize = new BigNumber(store.size);
    if (!bnSize.isNaN() && bnSize.isGreaterThan(0) && currentPrice > 0) {
      if (newAsset === 'quote') {
        store.setSize(bnSize.times(currentPrice).toFixed(2, BigNumber.ROUND_DOWN));
      } else if (currentMarket?.stepSize) {
        store.setSize(
          formatQuantityToStep(bnSize.dividedBy(currentPrice).toString(), currentMarket.stepSize)
        );
      } else {
        store.setSize(bnSize.dividedBy(currentPrice).toFixed(baseDecimals, BigNumber.ROUND_DOWN));
      }
    }
    store.setSizeAsset(newAsset);
  };

  // Fill BBO price
  const handleBboFill = () => {
    if (currentPrice > 0) {
      store.setPrice(currentPrice.toFixed(priceDecimals));
    }
  };

  // Order submission supporting standard and advanced order types
  const handleSubmitOrder = async () => {
    if (isSubmitting || !isReady) return;
    if (!validation.isValid && validation.error) {
      setSubmitError(validation.error);
      useNotificationStore.getState().showToast({
        type: 'SYSTEM',
        title: 'Validation Error',
        status: 'error',
        message: validation.error,
      });
      return;
    }
    setSubmitError(null);

    const numSize = parseFloat(store.size);
    if (!numSize || numSize <= 0) {
      useNotificationStore.getState().showToast({
        type: 'SYSTEM',
        title: 'Invalid Size',
        status: 'error',
        message: 'Please enter a valid order size.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      let finalSize = store.size;
      if (store.sizeAsset === 'quote') {
        const conversionPrice = activePrice > 0 ? activePrice : currentPrice;
        if (conversionPrice > 0) {
          finalSize = new BigNumber(store.size).dividedBy(conversionPrice).toString();
        }
      }

      const formattedQty = currentMarket?.stepSize
        ? formatQuantityToStep(finalSize, currentMarket.stepSize)
        : finalSize;
      const formattedPrice =
        currentMarket?.tickSize && store.price
          ? formatPriceToTick(store.price, currentMarket.tickSize)
          : store.price;
      const formattedStopPrice =
        currentMarket?.tickSize && store.stopPrice
          ? formatPriceToTick(store.stopPrice, currentMarket.tickSize)
          : store.stopPrice;
      const formattedActivation =
        currentMarket?.tickSize && store.activationPrice
          ? formatPriceToTick(store.activationPrice, currentMarket.tickSize)
          : store.activationPrice;

      let res: any = null;

      if (store.orderType === 'SCALED') {
        const pLower = parseFloat(store.scaledPriceLower || '0');
        const pUpper = parseFloat(store.scaledPriceUpper || '0');
        const n = parseInt(store.scaledOrderCount || '5', 10);
        const dist = store.scaledDistribution || 'FLAT';
        const tSize = parseFloat(finalSize || '0');

        if (n < 2 || n > 20) throw new Error('Order count must be between 2 and 20');
        if (pLower <= 0 || pUpper <= 0 || pLower >= pUpper) throw new Error('Invalid price range');

        const priceStep = (pUpper - pLower) / (n - 1);
        const sumWeights = (n * (n + 1)) / 2;

        const scaledOrders: any[] = [];
        for (let i = 0; i < n; i++) {
          const price = pLower + priceStep * i;
          let size = tSize / n;
          if (dist === 'ASCENDING') size = (tSize * (i + 1)) / sumWeights;
          if (dist === 'DESCENDING') size = (tSize * (n - i)) / sumWeights;

          const fPrice = currentMarket?.tickSize
            ? formatPriceToTick(price, currentMarket.tickSize)
            : price.toString();
          const fSize = currentMarket?.stepSize
            ? formatQuantityToStep(size, currentMarket.stepSize)
            : size.toString();

          if (fPrice && fSize && parseFloat(fSize) > 0) {
            scaledOrders.push({
              symbol: cleanSym,
              side,
              type: 'LIMIT',
              quantity: fSize,
              price: fPrice,
              timeInForce: 'GTC',
              reduceOnly: store.isReduceOnly,
            });
          }
        }

        if (scaledOrders.length === 0) {
          throw new Error('Calculated sizes are too small for market step size');
        }

        const minNotional = currentMarket?.minNotional || 5.0;
        for (const o of scaledOrders) {
          const splitNotional = parseFloat(o.price) * parseFloat(o.quantity);
          if (splitNotional < minNotional) {
            throw new Error(
              `Each split order must have at least $${minNotional.toFixed(2)} USDT notional (current split is $${splitNotional.toFixed(2)} USDT). Please increase total size or reduce order count.`
            );
          }
        }

        res = await placeBatch(scaledOrders);
      } else if (store.orderType === 'CHASE') {
        const formattedChaseOffset =
          currentMarket?.tickSize && store.chaseOffset
            ? formatPriceToTick(store.chaseOffset, currentMarket.tickSize)
            : store.chaseOffset || '0';
        const formattedMaxChaseOffset =
          store.maxChaseDifferenceEnabled &&
          store.maxChaseOffset &&
          parseFloat(store.maxChaseOffset) > 0 &&
          currentMarket?.tickSize
            ? formatPriceToTick(store.maxChaseOffset, currentMarket.tickSize)
            : undefined;

        res = await placeChase({
          symbol: cleanSym,
          side,
          quantity: formattedQty || store.size,
          quantityUnit: 'BASE',
          reduceOnly: store.isReduceOnly,
          chaseOffset: formattedChaseOffset,
          maxChaseOffset: formattedMaxChaseOffset,
        });
      } else {
        const isMarket = store.orderType === 'MARKET';
        const isTrailingStop = store.orderType === 'TRAILING_STOP_MARKET';
        const isPostOnly = store.orderType === 'POST_ONLY';

        res = await executeOrder({
          symbol: selectedSymbol,
          side,
          type: store.orderType as UnifiedOrderParams['type'],
          price: !isMarket && !isTrailingStop ? formattedPrice || '0' : '0',
          size: formattedQty || finalSize,
          reduceOnly: store.isReduceOnly,
          timeInForce:
            !isMarket && !isTrailingStop
              ? isPostOnly
                ? 'GTX'
                : store.timeInForce || 'GTC'
              : undefined,
          stopPrice: !isMarket && !isTrailingStop ? formattedStopPrice : undefined,
          callbackRate: isTrailingStop ? store.callbackRate || '1.0' : undefined,
          activationPrice: isTrailingStop ? formattedActivation : undefined,
          currentPrice,
        });

        if (
          store.attachedTpEnabled &&
          store.attachedTpPrice &&
          parseFloat(store.attachedTpPrice) > 0
        ) {
          const oppositeSide: 'BUY' | 'SELL' = side === 'BUY' ? 'SELL' : 'BUY';
          const formattedTp = currentMarket?.tickSize
            ? formatPriceToTick(store.attachedTpPrice, currentMarket.tickSize)
            : store.attachedTpPrice;
          try {
            await executeOrder({
              symbol: selectedSymbol,
              side: oppositeSide,
              type: 'TAKE_PROFIT_MARKET',
              price: '0',
              size: formattedQty || finalSize,
              reduceOnly: true,
              stopPrice: formattedTp,
              workingType: store.attachedTpTrigger || 'MARK_PRICE',
              currentPrice,
            });
          } catch (tpErr: any) {
            useNotificationStore.getState().showToast({
              type: 'SYSTEM',
              title: 'Attached TP Failed',
              status: 'warning',
              message: tpErr?.message || 'Primary order placed, but attached TP order failed.',
            });
          }
        }

        if (
          store.attachedSlEnabled &&
          store.attachedSlPrice &&
          parseFloat(store.attachedSlPrice) > 0
        ) {
          const oppositeSide: 'BUY' | 'SELL' = side === 'BUY' ? 'SELL' : 'BUY';
          const formattedSl = currentMarket?.tickSize
            ? formatPriceToTick(store.attachedSlPrice, currentMarket.tickSize)
            : store.attachedSlPrice;
          try {
            await executeOrder({
              symbol: selectedSymbol,
              side: oppositeSide,
              type: 'STOP_MARKET',
              price: '0',
              size: formattedQty || finalSize,
              reduceOnly: true,
              stopPrice: formattedSl,
              workingType: store.attachedSlTrigger || 'MARK_PRICE',
              currentPrice,
            });
          } catch (slErr: any) {
            useNotificationStore.getState().showToast({
              type: 'SYSTEM',
              title: 'Attached SL Failed',
              status: 'warning',
              message: slErr?.message || 'Primary order placed, but attached SL order failed.',
            });
          }
        }
      }

      const txHash =
        res?.newChainData?.hash || (Array.isArray(res) && res[0]?.newChainData?.hash) || undefined;
      const explorerBase =
        currentNetwork === 'testnet'
          ? 'https://www.asterdex-testnet.com/en/explorer/tx/'
          : 'https://www.asterdex.com/en/explorer/tx/';

      useNotificationStore.getState().showToast({
        type: 'DYDX',
        title: `${isLong ? 'Long' : 'Short'} Order Placed`,
        status: 'success',
        message: `${side} ${getOrderTypeLabel(store.orderType)} ${formattedQty || finalSize} ${baseAsset} placed successfully.`,
        txHash,
        explorerUrl: txHash ? `${explorerBase}${txHash}` : undefined,
      });

      store.setSize('');
      setSliderVal(0);
    } catch (err: any) {
      console.error('Mobile order execution error:', err);
      const parsedErr = parseAsterError(err);
      useNotificationStore.getState().showToast({
        type: 'SYSTEM',
        title: 'Order Failed',
        status: 'error',
        message:
          parsedErr.userMessage ||
          err?.userMessage ||
          err?.message ||
          'Failed to execute mobile order.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Required margin display
  const displayMargin = useMemo(() => {
    return orderCost > 0 ? orderCost.toFixed(2) : '0.00';
  }, [orderCost]);

  // Submit button text helper
  const submitButtonText = useMemo(() => {
    if (isSubmitting || isSigning) return 'Placing Order...';
    if (store.orderType === 'CHASE') {
      return isLong ? 'Place Chase Long' : 'Place Chase Short';
    }
    if (store.orderType === 'SCALED') {
      return isLong ? 'Place Scaled Long' : 'Place Scaled Short';
    }
    if (store.orderType === 'TRAILING_STOP_MARKET') {
      return isLong ? 'Place Trailing Long' : 'Place Trailing Short';
    }
    if (store.orderType === 'STOP' || store.orderType === 'STOP_MARKET') {
      return isLong ? 'Place Stop Long' : 'Place Stop Short';
    }
    return isLong ? 'Open Long' : 'Open Short';
  }, [isSubmitting, isSigning, store.orderType, isLong]);

  return (
    <div className="flex flex-col h-full w-full bg-bg-primary text-text-primary font-sans select-none">
      <div className="flex items-center justify-between px-3 py-2 bg-bg-secondary border-b border-border-color shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={onBack}
            className="w-8 h-8 rounded-full bg-bg-tertiary flex items-center justify-center text-text-primary hover:bg-bg-hover transition-colors cursor-pointer border border-border-color shrink-0"
          >
            <ArrowLeft size={16} />
          </button>
          <div className="flex flex-col min-w-0 leading-tight">
            <span
              className={`text-[14px] font-bold truncate ${isLong ? 'text-success' : 'text-danger'}`}
            >
              {isLong ? 'Open Long' : 'Open Short'}
            </span>
            <span className="text-[11px] text-text-muted font-mono-tabular truncate">
              {baseAsset} ${currentPrice ? currentPrice.toLocaleString('en-US') : '--'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <ExchangeNetworkSelector />
          <div className="relative">
            <button
              onClick={() => setShowOrderTypeMenu(true)}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer shadow-xs ${
                isAdvancedOrder(store.orderType)
                  ? 'bg-brand/15 border-brand text-brand font-bold'
                  : 'bg-bg-tertiary hover:bg-bg-hover border-border-color text-text-primary'
              }`}
            >
              <span>{getOrderTypeLabel(store.orderType)}</span>
              <ChevronDown
                size={11}
                className={isAdvancedOrder(store.orderType) ? 'text-brand' : 'text-text-secondary'}
              />
            </button>
          </div>
        </div>
      </div>

      {showOrderTypeMenu &&
        createPortal(
          <div
            className="fixed inset-0 z-[99999] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs"
            onClick={() => setShowOrderTypeMenu(false)}
          >
            <div
              className="w-full max-w-sm bg-secondary border border-white/[0.08] rounded-t-3xl sm:rounded-2xl p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl space-y-3 animate-slide-up text-primary max-h-[85vh] overflow-y-auto"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-primary">Select Order Type</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowOrderTypeMenu(false)}
                  className="w-7 h-7 rounded-full bg-tertiary flex items-center justify-center text-secondary hover:text-primary transition-colors cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="text-[10.5px] font-semibold text-muted uppercase tracking-wider px-0.5">
                  Standard Execution
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      store.setOrderType('MARKET');
                      setShowOrderTypeMenu(false);
                    }}
                    className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer ${
                      store.orderType === 'MARKET'
                        ? 'border-brand bg-brand/10 text-brand shadow-xs'
                        : 'border-white/[0.08] bg-tertiary text-secondary hover:text-primary'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-xs font-bold text-primary">Market</span>
                      {store.orderType === 'MARKET' && <Check size={13} className="text-brand" />}
                    </div>
                    <div className="text-[10px] text-muted leading-tight">
                      Instant fill at best price
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      store.setOrderType('LIMIT');
                      if (!store.price || store.price === '0') store.setPrice(String(currentPrice));
                      setShowOrderTypeMenu(false);
                    }}
                    className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer ${
                      store.orderType === 'LIMIT'
                        ? 'border-brand bg-brand/10 text-brand shadow-xs'
                        : 'border-white/[0.08] bg-tertiary text-secondary hover:text-primary'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-xs font-bold text-primary">Limit</span>
                      {store.orderType === 'LIMIT' && <Check size={13} className="text-brand" />}
                    </div>
                    <div className="text-[10px] text-muted leading-tight">
                      Fill at specified target price
                    </div>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-[10.5px] font-semibold text-muted uppercase tracking-wider">
                    Advanced Orders
                  </span>
                  <span className="text-[9.5px] font-medium text-brand bg-brand/10 px-1.5 py-0.5 rounded-full border border-brand/20">
                    Conditional & Algo
                  </span>
                </div>

                <div className="space-y-1.5">
                  {(currentExchange === 'hyperliquid'
                    ? ADVANCED_ORDER_TYPES.filter(
                        item =>
                          item.value !== 'SCALED' &&
                          item.value !== 'CHASE' &&
                          item.value !== 'TRAILING_STOP_MARKET'
                      )
                    : ADVANCED_ORDER_TYPES
                  ).map(item => {
                    const isSelected = store.orderType === item.value;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() => {
                          store.setOrderType(item.value);
                          if (
                            (item.value === 'STOP' || item.value === 'STOP_MARKET') &&
                            (!store.stopPrice || store.stopPrice === '0')
                          ) {
                            store.setStopPrice(String(currentPrice));
                          }
                          if (item.value === 'SCALED') {
                            if (!store.scaledPriceLower || store.scaledPriceLower === '0') {
                              store.setScaledPriceLower(
                                (currentPrice * 0.98).toFixed(priceDecimals)
                              );
                            }
                            if (!store.scaledPriceUpper || store.scaledPriceUpper === '0') {
                              store.setScaledPriceUpper(
                                (currentPrice * 1.02).toFixed(priceDecimals)
                              );
                            }
                          }
                          setShowOrderTypeMenu(false);
                        }}
                        className={`w-full p-2.5 rounded-xl text-left border transition-all cursor-pointer flex items-start justify-between gap-2 ${
                          isSelected
                            ? 'border-brand bg-brand/10 shadow-xs'
                            : 'border-white/[0.08] bg-tertiary hover:bg-hover'
                        }`}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 mb-0.5">
                            <span
                              className={`text-xs font-bold ${isSelected ? 'text-brand' : 'text-primary'}`}
                            >
                              {item.label}
                            </span>
                            <span
                              className={`text-[9px] font-semibold px-1.5 py-0.2 rounded border ${item.badgeColor}`}
                            >
                              {item.badge}
                            </span>
                          </div>
                          <p className="text-[10.5px] text-muted leading-tight line-clamp-2">
                            {item.description}
                          </p>
                        </div>
                        {isSelected && <Check size={14} className="text-brand shrink-0 mt-0.5" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      <div className="flex-1 flex overflow-hidden min-h-0 bg-secondary pb-6">
        <div className="flex-1 flex flex-col justify-between p-3.5 overflow-y-auto scrollbar-none space-y-3">
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onSwitchSide('BUY')}
                className={`h-9 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer select-none active:scale-[0.98] ${
                  isLong
                    ? 'bg-success text-white shadow-xs'
                    : 'bg-tertiary text-secondary hover:text-primary hover:bg-hover'
                }`}
              >
                <span>Long</span>
              </button>
              <button
                type="button"
                onClick={() => onSwitchSide('SELL')}
                className={`h-9 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer select-none active:scale-[0.98] ${
                  !isLong
                    ? 'bg-danger text-white shadow-xs'
                    : 'bg-tertiary text-secondary hover:text-primary hover:bg-hover'
                }`}
              >
                <span>Short</span>
              </button>
            </div>

            <div className="p-2.5 bg-tertiary/70 border border-white/[0.08] rounded-xl shadow-xs space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[10px] text-muted font-medium block">Margin Req.</span>
                  <div className="text-lg font-bold font-mono-tabular tracking-tight text-primary">
                    ${displayMargin}
                  </div>
                </div>
                <div className="text-right">
                  <div className="flex items-center justify-end gap-1 text-[10px] text-text-muted font-medium">
                    <Wallet size={10} className="text-text-secondary" />
                    <span>Avail. Balance</span>
                  </div>
                  <div className="flex items-center justify-end gap-1 mt-0.5">
                    <span className="text-[13px] font-bold font-mono-tabular text-text-primary">
                      ${availableMargin.toFixed(2)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setAccountModalTab('deposit')}
                      className="px-1.5 py-0.5 rounded-md bg-brand/15 hover:bg-brand/25 text-brand text-[10px] font-bold flex items-center gap-0.5 cursor-pointer transition-colors border border-brand/30 shadow-2xs shrink-0"
                      title="Deposit Margin"
                    >
                      <Plus size={10} strokeWidth={2.5} />
                      <span>Add</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAccountModalTab('withdraw')}
                      className="px-1.5 py-0.5 rounded-md bg-bg-tertiary hover:bg-hover text-text-secondary hover:text-text-primary text-[10px] font-medium flex items-center cursor-pointer transition-colors border border-border-color shrink-0"
                      title="Withdraw Margin"
                    >
                      <span>Out</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1.5 border-t border-white/[0.04] text-[10px] text-secondary">
                <span className="text-muted">Max:</span>
                <span className="font-semibold text-primary font-mono-tabular">
                  {maxPossibleSize > 0
                    ? `${maxPossibleSize.toFixed(store.sizeAsset === 'quote' ? 2 : baseDecimals)} ${store.sizeAsset === 'quote' ? quoteAsset : baseAsset}`
                    : `--`}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="relative py-1">
                <div
                  className="w-full h-2.5 bg-tertiary rounded-full relative flex items-center cursor-pointer p-0.5 border border-white/[0.04]"
                  onClick={e => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const clickX = e.clientX - rect.left;
                    const pct = Math.max(0, Math.min(100, Math.round((clickX / rect.width) * 100)));
                    handleSliderChange(pct);
                  }}
                >
                  <div
                    className="bg-brand h-full rounded-full flex items-center justify-end pr-0.5 transition-all duration-75"
                    style={{ width: `${Math.max(sliderVal, 5)}%` }}
                  >
                    <div className="w-3.5 h-3.5 rounded-full bg-white shadow-md shrink-0 translate-x-1" />
                  </div>

                  <div className="absolute inset-0 flex justify-between items-center px-2 pointer-events-none">
                    <div className="w-1 h-1 rounded-full bg-secondary/50" />
                    <div className="w-1 h-1 rounded-full bg-secondary/50" />
                    <div className="w-1 h-1 rounded-full bg-secondary/50" />
                    <div className="w-1 h-1 rounded-full bg-secondary/50" />
                  </div>
                </div>

                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={sliderVal}
                  onChange={e => handleSliderChange(Number(e.target.value))}
                  className="absolute inset-0 w-full opacity-0 cursor-pointer h-full"
                />
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {PERCENT_BUTTONS.map(pct => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => handleSliderChange(pct)}
                    className={`py-0.5 rounded-lg text-[10.5px] font-semibold transition-colors cursor-pointer border ${
                      sliderVal === pct
                        ? 'bg-brand text-white border-brand'
                        : 'bg-tertiary text-secondary border-white/[0.08] hover:text-primary hover:bg-hover'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>

            {submitError && (
              <div className="flex items-center gap-1.5 text-[11px] text-danger bg-danger/10 border border-danger/25 rounded-lg px-2.5 py-1.5 leading-snug">
                <AlertCircle size={13} className="shrink-0 text-danger" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="space-y-2 pt-0.5 text-[12px]">
              {(store.orderType === 'STOP' || store.orderType === 'STOP_MARKET') && (
                <div className="flex items-center justify-between bg-tertiary border border-white/[0.08] rounded-xl px-3 py-2 focus-within:border-brand transition-colors">
                  <span className="text-secondary font-medium shrink-0">Trigger Price</span>
                  <div className="flex items-center gap-1.5 flex-1 justify-end">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={store.stopPrice}
                      onChange={e => {
                        const val = e.target.value;
                        if (val === '' || /^\d*\.?\d*$/.test(val)) store.setStopPrice(val);
                      }}
                      placeholder={currentPrice ? currentPrice.toFixed(priceDecimals) : '0.00'}
                      className="w-full text-right bg-transparent text-primary font-mono text-[13px] font-medium outline-none placeholder:text-muted"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (currentPrice > 0)
                          store.setStopPrice(currentPrice.toFixed(priceDecimals));
                      }}
                      className="px-2 py-0.5 rounded bg-secondary text-[10px] font-semibold text-secondary hover:text-primary transition-colors border border-white/[0.08] shrink-0 cursor-pointer"
                      title="Set to Mark Price"
                    >
                      Mark
                    </button>
                  </div>
                </div>
              )}

              {(store.orderType === 'LIMIT' ||
                store.orderType === 'POST_ONLY' ||
                store.orderType === 'STOP') && (
                <div className="flex items-center justify-between bg-tertiary border border-white/[0.08] rounded-xl px-3 py-2 focus-within:border-brand transition-colors">
                  <span className="text-secondary font-medium shrink-0">Price</span>
                  <div className="flex items-center gap-1.5 flex-1 justify-end">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={store.price}
                      onChange={e => {
                        const val = e.target.value;
                        if (val === '' || /^\d*\.?\d*$/.test(val)) store.setPrice(val);
                      }}
                      placeholder={currentPrice ? currentPrice.toFixed(priceDecimals) : '0.00'}
                      className="w-full text-right bg-transparent text-primary font-mono text-[13px] font-medium outline-none placeholder:text-muted"
                    />
                    <button
                      type="button"
                      onClick={handleBboFill}
                      className="px-2 py-0.5 rounded bg-secondary text-[10px] font-semibold text-secondary hover:text-primary transition-colors border border-white/[0.08] shrink-0 cursor-pointer"
                      title="Set to Best Bid/Offer"
                    >
                      BBO
                    </button>
                  </div>
                </div>
              )}

              {store.orderType === 'POST_ONLY' && (
                <div className="text-[11px] text-brand bg-brand/10 border border-brand/20 rounded-xl px-3 py-1.5 flex items-center justify-between font-medium">
                  <span>Post Only (Maker Only)</span>
                  <span className="font-mono text-[10px] font-bold bg-brand/20 text-brand px-1.5 py-0.5 rounded">
                    TIF: GTX
                  </span>
                </div>
              )}

              {store.orderType === 'TRAILING_STOP_MARKET' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between bg-tertiary border border-white/[0.08] rounded-xl px-3 py-2 focus-within:border-brand transition-colors">
                    <span className="text-secondary font-medium shrink-0">Activation</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={store.activationPrice}
                      onChange={e => {
                        const val = e.target.value;
                        if (val === '' || /^\d*\.?\d*$/.test(val)) store.setActivationPrice(val);
                      }}
                      placeholder="Optional (Market price)"
                      className="w-full text-right bg-transparent text-primary font-mono text-[13px] font-medium outline-none placeholder:text-muted"
                    />
                  </div>

                  <div className="flex items-center justify-between bg-tertiary border border-white/[0.08] rounded-xl px-3 py-2 focus-within:border-brand transition-colors">
                    <span className="text-secondary font-medium shrink-0">Callback %</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={store.callbackRate}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === '' || /^\d*\.?\d*$/.test(val)) store.setCallbackRate(val);
                        }}
                        placeholder="0.1 to 5.0"
                        className="w-24 text-right bg-transparent text-primary font-mono text-[13px] font-medium outline-none placeholder:text-muted"
                      />
                      <span className="text-muted text-xs">%</span>
                    </div>
                  </div>

                  <div className="flex gap-1.5">
                    {['0.5', '1.0', '2.0', '3.0', '5.0'].map(rate => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => store.setCallbackRate(rate)}
                        className={`flex-1 py-1 text-[10px] font-semibold rounded-lg border transition-colors cursor-pointer ${
                          store.callbackRate === rate
                            ? 'bg-brand/20 border-brand text-brand font-bold'
                            : 'bg-tertiary border-white/[0.08] text-secondary hover:text-primary'
                        }`}
                      >
                        {rate}%
                      </button>
                    ))}
                  </div>
                  <div className="text-[10px] text-secondary bg-tertiary/60 border border-white/[0.08] rounded-lg p-2 leading-snug">
                    Tracks peak price and triggers execution when price reverses by{' '}
                    <strong className="text-primary">{store.callbackRate || '1.0'}%</strong>.
                  </div>
                </div>
              )}

              {store.orderType === 'CHASE' && (
                <div className="space-y-2 bg-tertiary/80 border border-white/[0.08] rounded-xl p-2.5">
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-secondary font-medium">Chase Mode</span>
                    <div className="flex gap-1 bg-secondary p-0.5 rounded-lg border border-white/[0.08]">
                      <button
                        type="button"
                        onClick={() => {
                          store.setChasePriceMode('BBO');
                          store.setChaseOffset('0');
                        }}
                        className={`px-2 py-0.5 text-[10px] font-semibold rounded-md transition-colors cursor-pointer ${
                          store.chasePriceMode === 'BBO'
                            ? 'bg-brand text-white'
                            : 'text-secondary hover:text-primary'
                        }`}
                      >
                        Best BBO
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          store.setChasePriceMode('GAP');
                          if (!store.chaseOffset || store.chaseOffset === '0') {
                            store.setChaseOffset(
                              currentMarket?.tickSize ? String(currentMarket.tickSize) : '0.5'
                            );
                          }
                        }}
                        className={`px-2 py-0.5 text-[10px] font-semibold rounded-md transition-colors cursor-pointer ${
                          store.chasePriceMode === 'GAP'
                            ? 'bg-brand text-white'
                            : 'text-secondary hover:text-primary'
                        }`}
                      >
                        Gap Offset
                      </button>
                    </div>
                  </div>

                  {store.chasePriceMode === 'GAP' && (
                    <div className="flex items-center justify-between bg-secondary border border-white/[0.08] rounded-lg px-2.5 py-1.5 focus-within:border-brand">
                      <span className="text-muted text-[11px]">Gap offset</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={store.chaseOffset}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === '' || /^\d*\.?\d*$/.test(val)) store.setChaseOffset(val);
                        }}
                        placeholder="0.00"
                        className="w-full text-right bg-transparent text-primary font-mono text-xs font-medium outline-none"
                      />
                    </div>
                  )}

                  <div className="flex items-center justify-between text-[10.5px] font-mono pt-0.5 text-secondary">
                    <div className="flex items-center gap-1">
                      <span className="text-muted text-[10px]">
                        {store.chasePriceMode === 'GAP' ? 'Your Bid' : 'Best Bid'}:
                      </span>
                      <span className="text-success font-semibold">
                        {store.chasePriceMode === 'GAP' ? yourBid : bestBid}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-muted text-[10px]">
                        {store.chasePriceMode === 'GAP' ? 'Your Ask' : 'Best Ask'}:
                      </span>
                      <span className="text-danger font-semibold">
                        {store.chasePriceMode === 'GAP' ? yourAsk : bestAsk}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {store.orderType === 'SCALED' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-tertiary border border-white/[0.08] rounded-xl px-2.5 py-1.5 focus-within:border-brand">
                      <label className="text-[10px] text-muted block">Price Lower</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={store.scaledPriceLower}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === '' || /^\d*\.?\d*$/.test(val)) store.setScaledPriceLower(val);
                        }}
                        placeholder="0.00"
                        className="w-full bg-transparent text-primary text-xs font-mono outline-none"
                      />
                    </div>
                    <div className="bg-tertiary border border-white/[0.08] rounded-xl px-2.5 py-1.5 focus-within:border-brand">
                      <label className="text-[10px] text-muted block">Price Upper</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={store.scaledPriceUpper}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === '' || /^\d*\.?\d*$/.test(val)) store.setScaledPriceUpper(val);
                        }}
                        placeholder="0.00"
                        className="w-full bg-transparent text-primary text-xs font-mono outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between bg-tertiary border border-white/[0.08] rounded-xl px-3 py-1.5 focus-within:border-brand">
                    <span className="text-secondary font-medium text-xs">Order Count</span>
                    <input
                      type="number"
                      min={2}
                      max={20}
                      value={store.scaledOrderCount}
                      onChange={e => store.setScaledOrderCount(e.target.value)}
                      placeholder="2 - 20"
                      className="w-20 text-right bg-transparent text-primary font-mono text-xs font-medium outline-none"
                    />
                  </div>

                  <div className="flex gap-1 bg-tertiary p-1 rounded-xl border border-white/[0.08] text-xs">
                    {['FLAT', 'ASCENDING', 'DESCENDING'].map(dist => (
                      <button
                        key={dist}
                        type="button"
                        onClick={() => store.setScaledDistribution(dist as any)}
                        className={`flex-1 py-1 text-center rounded-lg transition-colors cursor-pointer text-[10.5px] font-semibold ${
                          store.scaledDistribution === dist
                            ? 'bg-secondary text-primary shadow-xs'
                            : 'text-secondary hover:text-primary'
                        }`}
                      >
                        {dist === 'FLAT'
                          ? 'Flat'
                          : dist === 'ASCENDING'
                            ? 'Scale Up'
                            : 'Scale Down'}
                      </button>
                    ))}
                  </div>

                  {store.scaledPriceLower && store.scaledPriceUpper && store.scaledOrderCount && (
                    <div className="text-[10px] text-secondary bg-brand/5 p-2 rounded-lg border border-brand/15 text-center leading-snug">
                      Splits size into{' '}
                      <strong className="text-brand">{store.scaledOrderCount}</strong> limit orders
                      between <strong className="text-primary">{store.scaledPriceLower}</strong> and{' '}
                      <strong className="text-primary">{store.scaledPriceUpper}</strong>.
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between bg-tertiary border border-white/[0.08] rounded-xl px-3 py-2 focus-within:border-brand transition-colors">
                <span className="text-secondary font-medium shrink-0">Size</span>
                <div className="flex items-center gap-1.5 flex-1 justify-end">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={store.size}
                    onChange={e => {
                      const val = e.target.value;
                      if (val === '' || /^\d*\.?\d*$/.test(val)) {
                        store.setSize(val);
                        setSliderVal(0);
                      }
                    }}
                    placeholder="0.00"
                    className="w-full text-right bg-transparent text-primary font-mono text-[13px] font-medium outline-none placeholder:text-muted"
                  />
                  <button
                    type="button"
                    onClick={handleCurrencyToggle}
                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-secondary text-[11px] font-semibold text-primary hover:text-brand transition-colors border border-white/[0.08] shrink-0 cursor-pointer"
                    title="Toggle Base / Quote Currency"
                  >
                    <span>{store.sizeAsset === 'base' ? baseAsset : quoteAsset}</span>
                    <ArrowUpDown size={11} className="text-muted" />
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowLeverageModal(true)}
                className="w-full flex items-center justify-between py-1 px-1 hover:bg-hover rounded-lg transition-colors text-left cursor-pointer"
              >
                <span className="text-secondary font-medium">Leverage</span>
                <div className="flex items-center gap-1 text-primary font-semibold font-mono">
                  <span className="capitalize">{symbolMarginType}</span>
                  <span>{symbolLeverage}x</span>
                  <ChevronRight size={14} className="text-muted" />
                </div>
              </button>

              {store.orderType !== 'SCALED' && store.orderType !== 'CHASE' && (
                <div className="space-y-1.5 border-t border-white/[0.04] pt-1.5">
                  <div className="flex items-center justify-between py-0.5 px-1">
                    <span className="text-secondary font-medium">Take Profit / Stop Loss</span>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={store.attachedTpEnabled || store.attachedSlEnabled}
                        onChange={e => {
                          store.setAttachedTpEnabled(e.target.checked);
                          store.setAttachedSlEnabled(e.target.checked);
                        }}
                        className="rounded border-white/[0.08] bg-tertiary text-brand w-3.5 h-3.5 cursor-pointer"
                      />
                      <span className="text-[11px] text-secondary">Enable</span>
                    </label>
                  </div>

                  {(store.attachedTpEnabled || store.attachedSlEnabled) && (
                    <TpSlSection
                      entryPrice={activePrice}
                      currentPrice={currentPrice}
                      markPrice={currentPrice}
                      size={store.size}
                      sizeAsset={store.sizeAsset}
                      leverage={symbolLeverage}
                      side={side}
                      onSideChange={onSwitchSide}
                      quoteAsset={quoteAsset}
                      baseAsset={baseAsset}
                      priceDecimals={priceDecimals}
                      tickSize={currentMarket?.tickSize}
                      attachedTpEnabled={store.attachedTpEnabled}
                      attachedTpPrice={store.attachedTpPrice}
                      attachedTpTrigger={store.attachedTpTrigger}
                      attachedSlEnabled={store.attachedSlEnabled}
                      attachedSlPrice={store.attachedSlPrice}
                      attachedSlTrigger={store.attachedSlTrigger}
                      onTpPriceChange={store.setAttachedTpPrice}
                      onSlPriceChange={store.setAttachedSlPrice}
                      onTpTriggerChange={store.setAttachedTpTrigger}
                      onSlTriggerChange={store.setAttachedSlTrigger}
                    />
                  )}
                </div>
              )}

              <div className="flex items-center justify-between py-1 px-1">
                <span className="text-secondary font-medium">Liquidation price</span>
                <span className="text-warning font-mono font-bold tracking-tight">
                  {estimatedLiquidationPrice != null && estimatedLiquidationPrice > 0
                    ? `$${safeFormatNumber(estimatedLiquidationPrice, priceDecimals, priceDecimals)}`
                    : '—'}
                </span>
              </div>
            </div>
          </div>

          <div className="pt-2">
            {!isEvmConnected ? (
              <button
                type="button"
                onClick={openWalletModal}
                className="w-full h-11 bg-brand hover:bg-brand-hover text-white rounded-xl font-bold text-sm transition-all cursor-pointer shadow-md flex items-center justify-center gap-2 active:scale-[0.99]"
              >
                <Wallet size={16} />
                <span>Connect EVM Wallet</span>
              </button>
            ) : !isAgentReady ? (
              (() => {
                const isDepositError = !hasFunds && rawIsDepositError;
                const effectiveDeriveState = hasFunds && rawIsDepositError ? 'idle' : deriveState;
                return (
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (isDepositError) {
                          setAccountModalTab('deposit');
                        } else {
                          Promise.resolve(deriveAgentKey()).catch(() => {});
                        }
                      }}
                      disabled={effectiveDeriveState === 'signing'}
                      className={`w-full h-11 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer select-none active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed ${
                        effectiveDeriveState === 'signing'
                          ? 'bg-brand/80 text-white cursor-wait'
                          : effectiveDeriveState === 'error'
                            ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30 hover:bg-rose-500/25'
                            : 'bg-brand hover:bg-brand-hover text-white shadow-md'
                      }`}
                    >
                      {effectiveDeriveState === 'signing' ? (
                        <>
                          <Loader2 size={16} className="animate-spin text-white" />
                          <span>Waiting for Signature...</span>
                        </>
                      ) : effectiveDeriveState === 'error' ? (
                        <>
                          <AlertCircle size={16} className="text-rose-400" />
                          <span>
                            {isDepositError
                              ? currentNetwork === 'testnet'
                                ? 'Claim Faucet to Activate'
                                : 'Deposit to Activate'
                              : isSignerOffline
                                ? 'Trading Engine Maintenance — Retry'
                                : 'Signature Rejected — Try Again'}
                          </span>
                        </>
                      ) : (
                        <>
                          <Zap size={16} className="text-white fill-white" />
                          <span>Enable 1-Click Trading</span>
                        </>
                      )}
                    </button>
                    <p className="text-[10.5px] text-center text-text-muted leading-tight">
                      {effectiveDeriveState === 'signing'
                        ? 'Confirm signature request in your wallet'
                        : isDepositError
                          ? `Initial deposit or faucet required to activate ${currentExchange === 'hyperliquid' ? 'Hyperliquid' : 'Aster'}`
                          : isSignerOffline
                            ? 'Secure trading engine is undergoing a brief update. Our team is actively working on it.'
                            : `One-time signature to activate gas-free trading on ${currentExchange === 'hyperliquid' ? 'Hyperliquid' : 'Aster'}`}
                    </p>
                  </div>
                );
              })()
            ) : isAccountLoading && !hasFunds ? (
              <button
                type="button"
                disabled
                className="w-full h-11 rounded-xl font-bold text-sm text-text-muted bg-bg-tertiary border border-border-color flex items-center justify-center gap-2 cursor-wait"
              >
                <Loader2 size={16} className="animate-spin text-brand" />
                <span>Loading Balance...</span>
              </button>
            ) : !hasFunds ? (
              <button
                type="button"
                onClick={() => setAccountModalTab('deposit')}
                className="w-full h-11 bg-brand hover:bg-brand-hover text-white rounded-xl font-bold text-sm transition-all cursor-pointer shadow-md flex items-center justify-center gap-2 active:scale-[0.99]"
              >
                <Wallet size={16} />
                <span>
                  {currentNetwork === 'testnet' ? 'Claim Faucet / Deposit' : 'Deposit Funds'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmitOrder}
                disabled={isSubmitting || isSigning || !isReady}
                className={`w-full h-11 rounded-xl font-bold text-sm text-white transition-all shadow-md active:scale-[0.99] cursor-pointer flex items-center justify-center gap-2 ${
                  isLong ? 'bg-success hover:bg-success/90' : 'bg-danger hover:bg-danger/90'
                } disabled:opacity-50 disabled:cursor-not-allowed`}
              >
                <span>{submitButtonText}</span>
              </button>
            )}
          </div>
        </div>

        <div className="w-[120px] shrink-0 border-l border-border-color px-1 py-1 flex flex-col h-full bg-bg-secondary">
          <MobileMiniOrderbook
            currentPrice={currentPrice}
            tickSize={currentMarket?.tickSize}
            onSelectPrice={handleSelectPriceFromBook}
          />
        </div>
      </div>

      <LeverageModal isOpen={showLeverageModal} onClose={() => setShowLeverageModal(false)} />

      <AccountModal
        isOpen={accountModalTab !== null}
        onClose={() => setAccountModalTab(null)}
        initialTab={accountModalTab || 'deposit'}
      />
    </div>
  );
};
