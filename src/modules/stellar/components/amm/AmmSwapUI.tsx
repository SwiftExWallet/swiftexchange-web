import {
  AlertCircle,
  ArrowUpDown,
  CheckCircle,
  ChevronDown,
  Clock,
  RefreshCw,
  Settings,
} from 'lucide-react';
import { Suspense, lazy, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';

import { ErrorBoundary } from '@/components/core/ErrorBoundary';

// import InfoBanner from '../../../../components/common/InfoBanner';
import { useTransactionModalStore } from '../../../../store/transactionModalStore';
import { storeSwapOrder } from '../../../evm/service/evmTransactionStatusService';
import { getTokenIcon } from '../../../evm/utils/ChainUrlHelpers';
import { getChainById } from '../../../evm/utils/Chainregistry';
import { useIsMobile } from '../../../perps/components/chart/hooks/useIsMobile';
import { WalletType } from '../../../walletconnect/constants/Wallet';
import { useWalletConnect } from '../../../walletconnect/hooks/useWalletConnect';
import { useWalletStore } from '../../../walletconnect/store/walletConnectStore';
import { portfolioUtils } from '../../../walletconnect/utils/portfolioUtils';
import { SUCCESS_MESSAGES, UI_STRINGS } from '../../constants/ammSwapConstants';
import { useAmmSwap } from '../../hook/useAmmSwap';
import { useStickySidebar } from '../../hook/useStickySidebar';
import { StellarBaseService } from '../../service/StellarBaseService';
import { useAmmSwapStore } from '../../store/ammSwapStore';
import { StellarAccountPanel } from '../account/StellarAccountPanel';
import { StellarShimmerSkeleton } from '../common/StellarShimmerSkeleton';
import StellarAssetSelectorModal from '../modals/StellarAssetSelectorModal';
import { SettingsPanel, SwapDetails } from './AmmSwapSubComponents';
import { XlmReserveButton } from './XlmReserveInfo';

const StellarTradingChart = lazy(() => import('../chart/StellarTradingChart'));
const TradeTransactionUI = lazy(() => import('../TradeTransactionUI'));

const AmmSwapUI = () => {
  const { t } = useTranslation('trading');
  const isMobile = useIsMobile();
  const { sidebarRef, stickyStyle } = useStickySidebar();
  const [mobileTab, setMobileTab] = useState<'swap' | 'chart'>('swap');
  const [showSettings, setShowSettings] = useState(false);
  const [swapStatus, setSwapStatus] = useState<'pending' | 'success' | null>(null);
  const [selectingAssetFor, setSelectingAssetFor] = useState<'from' | 'to' | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  const { connectedWallets, getProvider, openModal } = useWalletConnect();
  const currentNetwork = useWalletStore(state => state.network);
  const stellarWallet = connectedWallets[WalletType.STELLAR];
  const stellarAddress = stellarWallet?.address || '';

  const {
    fromToken,
    toToken,
    fromAmount,
    toAmount,
    quote,
    isLoading,
    error,
    isInsufficientBalance,
    spendableBalance,
    slippageTolerance,
    availableTokens,
    setFromToken,
    setToToken,
    setFromAmount,
    setSlippageTolerance,
    swapTokens,
    refreshQuote,
    ensureToTokenTrustline,
    buildTransaction,
    executeSwapWithWalletConnect,
    reset,
    subentryCount,
    timeLeft,
    fetchTokens,
    isRefreshingTokens,
  } = useAmmSwap({
    userAddress: stellarAddress,
  });

  const {
    setDefaultSlippage,
    isDynamicSlippage,
    setIsDynamicSlippage,
    setSelectedChartPair,
    preSelectedToken,
    setPreSelectedToken,
  } = useAmmSwapStore(
    useShallow(s => ({
      setDefaultSlippage: s.setDefaultSlippage,
      isDynamicSlippage: s.isDynamicSlippage,
      setIsDynamicSlippage: s.setIsDynamicSlippage,
      setSelectedChartPair: s.setSelectedChartPair,
      preSelectedToken: s.preSelectedToken,
      setPreSelectedToken: s.setPreSelectedToken,
    }))
  );

  const isMainnet = currentNetwork === 'mainnet';
  const stellarChainId = isMainnet ? 'pubnet' : 'testnet';
  const chainConfig = getChainById(stellarChainId);

  useEffect(() => {
    if (preSelectedToken && availableTokens.length > 0) {
      const tokenToSelect = availableTokens.find(
        t =>
          t.code === preSelectedToken.code &&
          (!preSelectedToken.issuer || t.issuer === preSelectedToken.issuer)
      );
      if (tokenToSelect) {
        setFromToken(tokenToSelect);
        const xlm = availableTokens.find(t => t.code === 'XLM');
        if (xlm && tokenToSelect.code !== 'XLM') {
          setToToken(xlm);
        }
      }
      setPreSelectedToken(null);
    }
  }, [preSelectedToken, availableTokens, setFromToken, setToToken, setPreSelectedToken]);

  useEffect(() => {
    if (availableTokens.length === 0) return;

    const sellAsset = searchParams.get('sellAsset');
    const buyAsset = searchParams.get('buyAsset');

    if (sellAsset && sellAsset !== fromToken?.code) {
      const token = availableTokens.find(t => t.code === sellAsset);
      if (token) setFromToken(token);
    }

    if (buyAsset && buyAsset !== toToken?.code) {
      const token = availableTokens.find(t => t.code === buyAsset);
      if (token) setToToken(token);
    }
  }, [availableTokens, searchParams, fromToken?.code, toToken?.code]);

  useEffect(() => {
    if (fromToken || toToken) {
      const newParams = new URLSearchParams(searchParams);
      let needsUpdate = false;
      if (fromToken && newParams.get('sellAsset') !== fromToken.code) {
        newParams.set('sellAsset', fromToken.code);
        needsUpdate = true;
      }
      if (toToken && newParams.get('buyAsset') !== toToken.code) {
        newParams.set('buyAsset', toToken.code);
        needsUpdate = true;
      }
      if (needsUpdate) {
        setSearchParams(newParams, { replace: true });
      }
    }
  }, [fromToken?.code, toToken?.code]);

  useEffect(() => {
    if (fromToken && toToken) {
      setSelectedChartPair({
        base: fromToken.code,
        counter: toToken.code,
        baseIssuer: fromToken.issuer,
        counterIssuer: toToken.issuer,
      });
    }
  }, [fromToken?.code, fromToken?.issuer, toToken?.code, toToken?.issuer, setSelectedChartPair]);

  const xlmToken = availableTokens.find(t => t.code === 'XLM');
  const xlmBalance = xlmToken?.balance || '0';

  const spendableXlm = portfolioUtils.formatBalance(
    StellarBaseService.calculateSpendableBalance(xlmBalance, subentryCount, true)
  );

  const toTokenSpendable = toToken
    ? StellarBaseService.calculateSpendableBalance(
        toToken.balance || '0',
        subentryCount,
        toToken.code === 'XLM' || toToken.asset?.isNative() || false
      )
    : '0';

  const handleSlippageChange = (slippage: number, dynamic = false) => {
    setIsDynamicSlippage(dynamic);
    setSlippageTolerance(slippage);
    setDefaultSlippage(slippage);
  };

  const handleSwap = async () => {
    if (!fromToken || !toToken) {
      setSwapStatus(null);
      return;
    }

    if (!stellarWallet) {
      openModal();
      return;
    }

    setSwapStatus('pending');
    try {
      const provider = getProvider(WalletType.STELLAR);

      if (!provider) {
        throw new Error('Stellar wallet provider not available');
      }

      await ensureToTokenTrustline(provider);

      const tx = await buildTransaction();
      const txHash = await executeSwapWithWalletConnect(tx, provider);

      try {
        await storeSwapOrder({
          txHash,
          walletAddress: stellarAddress,
          provider: 'STELLAR',
          fromChain: 'STR',
          toChain: 'STR',
          fromToken: fromToken.code,
          toToken: toToken.code,
          amountIn: fromAmount,
          amountOut: toAmount || '0',
          txType: 'Swap',
        });
      } catch (err) {
        console.error('Failed to store stellar swap order on backend:', err);
      }

      useTransactionModalStore.getState().openModal({
        status: 'success',
        type: 'Swap',
        hash: txHash,
        isStellar: true,
      });

      setSwapStatus('success');
      setTimeout(() => {
        setSwapStatus(null);
        reset();
      }, 3000);
    } catch (err: any) {
      setSwapStatus(null);
      useTransactionModalStore.getState().openModal({
        status: 'error',
        type: 'Swap',
        error: err?.message || 'Transaction failed',
        isStellar: true,
      });
      console.error('Swap failed:', err);
    }
  };

  const canSwap =
    fromAmount &&
    parseFloat(fromAmount) > 0 &&
    !isLoading &&
    quote &&
    stellarWallet &&
    !isInsufficientBalance;

  const renderSwapForm = () => (
    <div className="mx-auto space-y-6  w-full max-w-lg">
      <div className="flex items-center justify-between mb-4">
        <h4 className="heading-4">Swap</h4>
        <div className="flex items-center gap-2 relative">
          <XlmReserveButton xlmBalance={xlmBalance} trustlineCount={subentryCount} />
          <button
            onClick={refreshQuote}
            disabled={!quote || isLoading}
            className="btn btn-ghost btn-sm"
          >
            <RefreshCw className={`w-4 h-4 text-text-muted ${isLoading ? 'animate-spin' : ''}`} />
          </button>
          <button onClick={() => setShowSettings(!showSettings)} className="btn btn-ghost btn-sm">
            <Settings className="w-4 h-4 text-text-muted" />
          </button>
          <SettingsPanel
            slippage={slippageTolerance}
            onSlippageChange={handleSlippageChange}
            isOpen={showSettings}
            onClose={() => setShowSettings(false)}
            isDynamic={isDynamicSlippage}
          />
        </div>
      </div>

      {/* Pay Card */}
      <div className="bg-tertiary rounded-2xl p-4 lg:p-6 relative overflow-hidden flex flex-col border border-color">
        <div className="flex justify-between items-center mb-4">
          <label className="text-xs font-black uppercase tracking-[0.15em] text-muted opacity-90">
            {t('swap.youPay')}
          </label>
          <button
            onClick={() => {
              setFromAmount(spendableBalance);
            }}
            className="text-[10px] font-black text-brand hover:scale-110 active:scale-95 transition-all px-3 py-1 bg-brand/10 border border-brand/20 rounded-full"
          >
            MAX
          </button>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => setSelectingAssetFor('from')}
            className="flex items-center gap-2 bg-secondary rounded-2xl px-3 py-2.5 hover:bg-hover active:scale-[0.98] transition-all relative group min-w-0"
            style={{ width: 'clamp(130px, 35vw, 160px)' }}
          >
            <div className="relative min-w-[36px]">
              {(() => {
                const icon =
                  fromToken?.icon ||
                  getTokenIcon(fromToken?.code || '', chainConfig, fromToken?.issuer);
                return (
                  <img
                    key={
                      fromToken?.code
                        ? `${fromToken.code}-${fromToken.issuer || 'native'}`
                        : 'placeholder'
                    }
                    src={
                      icon ||
                      `https://ui-avatars.com/api/?name=${fromToken?.code || 'S'}&background=random`
                    }
                    className="w-9 h-9 rounded-full bg-tertiary object-cover"
                    alt=""
                    onError={e => {
                      (e.target as HTMLImageElement).src =
                        `https://ui-avatars.com/api/?name=${fromToken?.code || 'S'}&background=random`;
                    }}
                  />
                );
              })()}
              <img
                src={chainConfig?.nativeCurrency.logoURI}
                className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-secondary bg-secondary"
                alt=""
              />
            </div>
            <div className="flex flex-col items-start pr-1 min-w-0 overflow-hidden text-left">
              <span className="font-bold text-[13px] leading-tight truncate w-full">
                {fromToken ? fromToken.name || fromToken.code : 'Select'}
              </span>
              <span className="text-[8px] text-muted font-bold tracking-tight truncate w-full lowercase normal-case">
                {fromToken
                  ? fromToken.homeDomain || (fromToken.asset.isNative() ? 'stellar.org' : 'Stellar')
                  : 'stellar'}
              </span>
            </div>
            <ChevronDown
              size={13}
              className="text-muted group-hover:text-primary transition-all ml-auto flex-shrink-0"
            />
          </button>

          <div className="flex-1 min-w-0 relative">
            <input
              type="text"
              inputMode="decimal"
              value={fromAmount}
              onChange={e => {
                const val = e.target.value;
                if (val === '' || /^\d*\.?\d*$/.test(val)) {
                  setFromAmount(val);
                }
              }}
              placeholder="0.00"
              className={`peer w-full bg-transparent border-none text-right font-black focus:ring-0 p-0 placeholder:text-muted/10 truncate transition-all outline-none ${
                fromAmount.length > 10
                  ? 'text-lg sm:text-2xl'
                  : fromAmount.length > 7
                    ? 'text-xl sm:text-2xl'
                    : 'text-2xl sm:text-3xl'
              }`}
              disabled={isLoading}
            />
            <div className="absolute left-[-12px] top-1/2 -translate-y-1/2 w-[2px] h-8 bg-brand opacity-0 transition-opacity peer-focus:opacity-100" />
          </div>
        </div>

        <div className="mt-4 flex justify-between items-center text-[10px] font-bold">
          <div className="flex items-center gap-2 text-muted">
            <span>{t('spot.spendableBalance')}</span>
            <span className="text-primary font-black">
              {fromToken ? portfolioUtils.formatBalance(spendableBalance) : '0.0000'}{' '}
              {fromToken?.code}
            </span>
            <button
              onClick={() => fetchTokens(true)}
              className="p-1 hover:bg-white/5 rounded transition-colors ml-1 text-muted hover:text-primary"
            >
              <RefreshCw size={10} className={isRefreshingTokens ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>
      </div>

      <div className="flex justify-center -mt-10 relative z-10">
        <button
          onClick={swapTokens}
          className="w-12 h-12 rounded-full bg-secondary flex items-center justify-center hover:scale-110 active:scale-90 transition-all duration-300 text-brand group backdrop-blur-md border border-color"
        >
          <ArrowUpDown
            size={18}
            className="group-hover:rotate-180 transition-transform duration-500"
          />
        </button>
      </div>

      <div className="bg-tertiary rounded-2xl -mt-10 p-4 lg:p-6 relative overflow-hidden flex flex-col border border-color">
        <div className="flex justify-between items-center mb-4">
          <label className="text-xs font-black uppercase tracking-[0.15em] text-muted opacity-90">
            {t('swap.youReceive')}
          </label>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => setSelectingAssetFor('to')}
            className="flex items-center gap-2 bg-secondary rounded-2xl px-3 py-2.5 hover:bg-hover active:scale-[0.98] transition-all relative group min-w-0"
            style={{ width: 'clamp(130px, 35vw, 160px)' }}
          >
            <div className="relative min-w-[36px]">
              {(() => {
                const icon =
                  toToken?.icon || getTokenIcon(toToken?.code || '', chainConfig, toToken?.issuer);
                return (
                  <img
                    key={
                      toToken?.code
                        ? `${toToken.code}-${toToken.issuer || 'native'}`
                        : 'placeholder'
                    }
                    src={
                      icon ||
                      `https://ui-avatars.com/api/?name=${toToken?.code || 'S'}&background=random`
                    }
                    className="w-9 h-9 rounded-full bg-tertiary object-cover"
                    alt=""
                    onError={e => {
                      (e.target as HTMLImageElement).src =
                        `https://ui-avatars.com/api/?name=${toToken?.code || 'S'}&background=random`;
                    }}
                  />
                );
              })()}
              <img
                src={chainConfig?.nativeCurrency.logoURI}
                className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-secondary bg-secondary"
                alt=""
              />
            </div>
            <div className="flex flex-col items-start pr-1 min-w-0 overflow-hidden text-left">
              <span className="font-bold text-[13px] leading-tight truncate w-full">
                {toToken ? toToken.name || toToken.code : 'Select'}
              </span>
              <span className="text-[8px] text-muted font-bold tracking-tight truncate w-full lowercase normal-case">
                {toToken
                  ? toToken.homeDomain || (toToken.asset.isNative() ? 'stellar.org' : 'Stellar')
                  : 'stellar'}
              </span>
            </div>
            <ChevronDown
              size={13}
              className="text-muted group-hover:text-primary transition-all ml-auto flex-shrink-0"
            />
          </button>

          <div className="flex-1 text-right min-w-0">
            <div
              className={`font-black text-primary tabular-nums overflow-x-auto whitespace-nowrap scrollbar-hide ${
                (toAmount || '').length > 10
                  ? 'text-lg sm:text-2xl'
                  : (toAmount || '').length > 7
                    ? 'text-xl sm:text-2xl'
                    : 'text-2xl sm:text-3xl'
              }`}
            >
              {isLoading ? (
                <div className="w-28 sm:w-36 h-7 sm:h-8 rounded-lg animate-shimmer-brand ml-auto" />
              ) : (
                toAmount || '0.00'
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 flex justify-between items-center text-[10px] font-bold">
          <div className="flex items-center gap-2 text-muted">
            <span>{t('spot.spendableBalance')}</span>
            <span className="text-primary font-black">
              {toToken ? portfolioUtils.formatBalance(toTokenSpendable) : '0.0000'} {toToken?.code}
            </span>
            <button
              onClick={() => fetchTokens(true)}
              className="p-1 hover:bg-white/5 rounded transition-colors ml-1 text-muted hover:text-primary"
            >
              <RefreshCw size={10} className={isRefreshingTokens ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>
      </div>

      {isInsufficientBalance && !error && (
        <div className="flex items-start gap-2 p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl animate-fade-in mt-4">
          <AlertCircle size={14} className="text-amber-500 mt-0.5 flex-shrink-0" />
          <p className="text-xs font-bold text-amber-500 uppercase tracking-wider">
            Insufficient {fromToken?.code} balance (Spendable: {spendableBalance} {fromToken?.code})
          </p>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-xl animate-fade-in mt-4">
          <AlertCircle size={14} className="text-red-500 mt-0.5 flex-shrink-0" />
          <p className="text-xs font-bold text-red-500 uppercase tracking-widest">{error}</p>
        </div>
      )}

      <SwapDetails quote={quote} isLoading={isLoading} />

      <button
        onClick={handleSwap}
        disabled={stellarWallet ? !canSwap || swapStatus === 'pending' : false}
        className={`w-full py-4 sm:py-5 rounded-2xl font-black text-xs sm:text-sm uppercase tracking-[0.2em] transition-all duration-500 mt-6 ${
          !stellarWallet
            ? 'btn btn-primary bg-brand hover:bg-brand-hover text-white cursor-pointer'
            : canSwap && swapStatus !== 'pending'
              ? 'btn btn-primary'
              : 'bg-tertiary text-muted opacity-50 cursor-not-allowed border border-divider'
        }`}
      >
        {!stellarWallet ? (
          t('wallet.connectWallet')
        ) : swapStatus === 'pending' ? (
          <span className="flex items-center justify-center gap-2">
            <RefreshCw className="w-5 h-5 animate-spin" />
            SWAPPING...
          </span>
        ) : swapStatus === 'success' ? (
          <span className="flex items-center justify-center gap-2">
            <CheckCircle className="w-5 h-5" />
            {SUCCESS_MESSAGES.SWAP_SUCCESS}
          </span>
        ) : !fromAmount ? (
          UI_STRINGS.ENTER_AMOUNT
        ) : isInsufficientBalance ? (
          `INSUFFICIENT ${fromToken?.code || ''} BALANCE`
        ) : !toToken?.asset?.isNative() && toToken?.code !== 'XLM' && !toToken?.hasTrustline ? (
          `Add Trustline & Swap`
        ) : (
          UI_STRINGS.SWAP_BUTTON
        )}
      </button>

      {quote && (
        <div className="flex items-center justify-center gap-2 text-[10px] font-bold text-muted uppercase tracking-[0.1em] mt-4">
          <Clock size={12} />
          {isLoading ? 'Refreshing...' : `Quote expires in ${timeLeft}s`}
        </div>
      )}
    </div>
  );

  if (availableTokens.length === 0 && !fromToken) {
    return <StellarShimmerSkeleton view="swap" />;
  }

  return (
    <>
      {isMobile ? (
        /* ============ MOBILE-OPTIMIZED 2-TAB AMM SWAP LAYOUT ============ */
        <div className="flex flex-col gap-2 w-full">
          {/* Segmented Switcher: Swap vs Chart */}
          <div className="flex bg-[var(--color-bg-secondary)] border border-[var(--color-border)]/60 rounded-xl p-1 mb-1">
            <button
              onClick={() => setMobileTab('swap')}
              className={`flex-1 py-2 text-xs font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer ${
                mobileTab === 'swap'
                  ? 'bg-[var(--color-brand-primary)] text-white shadow-xs'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              Swap
            </button>
            <button
              onClick={() => setMobileTab('chart')}
              className={`flex-1 py-2 text-xs font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer ${
                mobileTab === 'chart'
                  ? 'bg-[var(--color-brand-primary)] text-white shadow-xs'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              Chart
            </button>
          </div>

          {mobileTab === 'swap' ? (
            <>
              {/* Swap Form on Mobile - Top Priority */}
              <div className="w-full bg-[var(--color-bg-secondary)] p-4 sm:p-5 rounded-2xl border border-[var(--color-border)]/60 shadow-sm">
                {renderSwapForm()}
              </div>

              {/* Stellar Account Summary on Mobile */}
              <StellarAccountPanel
                xlmBalance={xlmBalance}
                spendableXlm={spendableXlm}
                subentryCount={subentryCount}
              />

              {/* Trade History directly underneath on Mobile */}
              <div className="w-full bg-[var(--color-bg-secondary)] rounded-2xl border border-[var(--color-border)]/60 overflow-hidden shadow-sm min-h-[300px]">
                <Suspense
                  fallback={
                    <div className="w-full h-32 flex items-center justify-center bg-secondary">
                      <div className="w-6 h-6 border-2 border-brand border-t-transparent rounded-full animate-spin" />
                    </div>
                  }
                >
                  <TradeTransactionUI />
                </Suspense>
              </div>
            </>
          ) : (
            /* Chart View on Mobile */
            <div className="w-full h-[400px] sm:h-[460px] bg-[var(--color-bg-secondary)] rounded-2xl overflow-hidden shrink-0 border border-[var(--color-border)]/60 shadow-sm">
              <ErrorBoundary widgetName="Trading Chart">
                <Suspense
                  fallback={
                    <div className="w-full h-full flex items-center justify-center bg-secondary">
                      <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin"></div>
                    </div>
                  }
                >
                  <StellarTradingChart />
                </Suspense>
              </ErrorBoundary>
            </div>
          )}
        </div>
      ) : (
        /* ============ DESKTOP PRO 2-COLUMN LAYOUT ============ */
        <div className="flex flex-col lg:flex-row gap-2 lg:gap-3 items-start w-full">
          {/* Left Column: Chart (Top) + Trade Transactions (Bottom) */}
          <div className="flex-1 min-w-0 flex flex-col gap-2 w-full">
            <div className="w-full h-[400px] sm:h-[460px] lg:h-[520px] bg-[var(--color-bg-secondary)] rounded-2xl overflow-hidden shrink-0 border border-[var(--color-border)]/60 shadow-sm">
              <ErrorBoundary widgetName="Trading Chart">
                <Suspense
                  fallback={
                    <div className="w-full h-full flex items-center justify-center bg-secondary">
                      <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin"></div>
                    </div>
                  }
                >
                  <StellarTradingChart />
                </Suspense>
              </ErrorBoundary>
            </div>

            <div className="w-full bg-[var(--color-bg-secondary)] rounded-2xl border border-[var(--color-border)]/60 overflow-hidden shadow-sm min-h-[300px]">
              <Suspense
                fallback={
                  <div className="w-full h-32 flex items-center justify-center bg-secondary">
                    <div className="w-6 h-6 border-2 border-brand border-t-transparent rounded-full animate-spin" />
                  </div>
                }
              >
                <TradeTransactionUI />
              </Suspense>
            </div>
          </div>

          {/* Right Column: AMM Swap Form + Stellar Account Panel (Ecommerce-style sticky natural height) */}
          <div
            ref={sidebarRef}
            style={stickyStyle}
            className="w-full lg:w-[400px] xl:w-[440px] shrink-0 flex flex-col gap-2 h-fit"
          >
            <div className="w-full bg-[var(--color-bg-secondary)] p-4 sm:p-5 rounded-2xl border border-[var(--color-border)]/60 shadow-sm">
              {renderSwapForm()}
            </div>

            <StellarAccountPanel
              xlmBalance={xlmBalance}
              spendableXlm={spendableXlm}
              subentryCount={subentryCount}
            />
          </div>
        </div>
      )}

      <StellarAssetSelectorModal
        isOpen={selectingAssetFor !== null}
        onClose={() => setSelectingAssetFor(null)}
        tokens={availableTokens}
        selectedToken={selectingAssetFor === 'from' ? fromToken : toToken}
        onSelect={token => {
          if (selectingAssetFor === 'from') {
            setFromToken(token);
          } else {
            setToToken(token);
          }
        }}
        title={`Select ${selectingAssetFor === 'from' ? 'Pay' : 'Receive'} Asset`}
      />
    </>
  );
};

export default AmmSwapUI;
