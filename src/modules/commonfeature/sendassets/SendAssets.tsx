import { AlertCircle, ChevronRight, Copy, Info, Loader2, RefreshCw, Wallet } from 'lucide-react';
import React, { useCallback, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import BigNumber from 'bignumber.js';

import { Tooltip } from '../../../components/common/Tooltip';
import PageLayout from '../../../components/layout/PageLayout';
import { toPlainString } from '../../evm/feature/swap/utils/swapAmountUtils';
import { getChainLogoUrl } from '../../evm/utils/Chainregistry';
import { StellarActivationBanner } from '../../walletconnect/components/StellarActivationBanner';
import { WalletType } from '../../walletconnect/constants/Wallet';
import { portfolioUtils } from '../../walletconnect/utils/portfolioUtils';
import { ActionGuard } from '../components/ActionGuard';
import TransactionButton from '../components/TransactionButton';
import { useAssetSelectorModal } from '../components/useAssetSelectorModal';
import { useSendAsset } from '../hook/useSendassets';

interface SendCryptoProps {
  onBack?: () => void;
}

// Formats a BigNumber amount, trimming trailing zeros, capped at 8 decimals for very high-precision assets
const formatAmount = (value: BigNumber, decimals: number): string => {
  const capped = decimals > 10 ? 8 : decimals;
  return value
    .toFixed(capped)
    .replace(/(\.[0-9]*[1-9])0+$/, '$1')
    .replace(/\.0+$/, '');
};

interface TransactionReviewProps {
  currentAsset: any;
  recipientAddress: string;
  amount: string;
  senderAddress?: string;
  memo: string;
  estimatedFees: any;
  totalAmount: BigNumber;
  currentChainLogo: string | null | undefined;
  needsTrustline: boolean;
  recipientNeedsTrustline: boolean;
  buttonLabel: string;
  onBack: () => void;
  onConfirm: () => void;
}

const TransactionReview = React.memo<TransactionReviewProps>(function TransactionReview({
  currentAsset,
  recipientAddress,
  amount,
  senderAddress,
  memo,
  estimatedFees,
  totalAmount,
  currentChainLogo,
  needsTrustline,
  recipientNeedsTrustline,
  buttonLabel,
  onBack,
  onConfirm,
}) {
  if (!currentAsset || !recipientAddress || !amount) return null;

  return (
    <div className="space-y-4 w-full overflow-hidden animate-fadeIn">
      <div className="relative overflow-hidden bg-gradient-to-r from-brand-primary/10 via-brand-primary/5 to-transparent rounded-2xl border border-brand-primary/20 p-4 backdrop-blur-md shadow-lg shadow-brand-primary/5">
        <div className="absolute -right-8 -top-8 w-24 h-24 bg-brand-primary/10 rounded-full blur-2xl pointer-events-none" />
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-brand-primary/20 flex items-center justify-center border border-brand-primary/30 shadow-inner">
            <Info className="w-5 h-5 text-brand-primary animate-pulse" />
          </div>
          <div>
            <h3 className="font-bold text-text-primary text-sm tracking-wide">Review Details</h3>
            <p className="text-text-secondary text-[11px] font-medium opacity-80">
              Confirm your transaction details before signing.
            </p>
          </div>
        </div>
      </div>

      <div className="bg-bg-tertiary/80 rounded-2xl overflow-hidden border border-divider/40 backdrop-blur-xl shadow-xl">
        <div className="p-4 space-y-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-wider font-extrabold text-text-muted flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-brand-primary animate-ping inline-block" />
                Live Route
              </span>
            </div>

            <div className="relative space-y-2">
              <div className="flex items-center gap-3 bg-bg-secondary/70 p-3 rounded-xl border border-divider/30 hover:border-brand-primary/30 transition-colors">
                <div className="w-8 h-8 rounded-lg bg-bg-primary flex items-center justify-center border border-divider/40">
                  <Wallet size={14} className="text-text-muted" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] font-bold text-text-muted leading-none mb-1">
                    From
                  </div>
                  <div className="text-xs font-mono text-text-primary truncate">
                    {senderAddress}
                  </div>
                </div>
              </div>

              <div className="absolute left-6 top-1/2 -translate-y-1/2 w-px h-4 bg-gradient-to-b from-brand-primary/40 to-brand-primary" />

              <div className="flex items-center gap-3 bg-bg-secondary/70 p-3 rounded-xl border border-divider/30 hover:border-brand-primary/30 transition-colors">
                <div className="w-8 h-8 rounded-lg bg-brand-primary/20 flex items-center justify-center border border-brand-primary/40">
                  <ChevronRight size={14} className="text-brand-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] font-bold text-text-muted leading-none mb-1">To</div>
                  <div className="text-xs font-mono text-text-primary truncate">
                    {recipientAddress}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between border-t border-divider/20 pt-4">
              <span className="text-[10px] uppercase tracking-wider font-extrabold text-text-muted">
                Transaction Breakdown
              </span>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-3 bg-bg-secondary/70 p-3.5 rounded-xl border border-divider/30">
                <div className="w-9 h-9 rounded-xl bg-brand-primary/20 flex items-center justify-center shrink-0 border border-brand-primary/30">
                  <span className="text-[11px] font-black text-brand-primary">
                    {currentAsset.symbol.slice(0, 2).toUpperCase()}
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] font-bold text-text-muted leading-none mb-1">
                    Sending Amount
                  </div>
                  <div
                    className="text-base font-black text-text-primary truncate tracking-tight"
                    title={`${amount} ${currentAsset.symbol}`}
                  >
                    {amount} {currentAsset.symbol}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 bg-bg-secondary/70 p-3 rounded-xl border border-divider/30">
                <div className="w-8 h-8 rounded-lg bg-bg-primary flex items-center justify-center shrink-0 overflow-hidden border border-divider/40">
                  {currentChainLogo ? (
                    <img src={currentChainLogo} alt="" className="w-4 h-4 rounded-full" />
                  ) : (
                    <Wallet size={14} className="text-text-muted" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] font-bold text-text-muted leading-none mb-1">
                    Network
                  </div>
                  <div className="text-xs text-text-primary font-bold truncate">
                    {currentAsset.network}
                  </div>
                </div>
              </div>

              {memo && currentAsset.type === 'stellar' && (
                <div className="flex items-center gap-3 bg-bg-secondary/70 p-3 rounded-xl border border-divider/30">
                  <div className="w-8 h-8 rounded-lg bg-bg-primary flex items-center justify-center shrink-0 border border-divider/40">
                    <Info size={14} className="text-text-muted" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[10px] font-bold text-text-muted leading-none mb-1">
                      Memo
                    </div>
                    <div className="text-xs text-text-primary font-medium break-all">{memo}</div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {recipientNeedsTrustline && currentAsset.type === 'stellar' && (
            <div className="bg-brand-primary/5 border border-brand-primary/20 rounded-xl p-3.5 flex gap-3 items-center">
              <div className="w-8 h-8 rounded-full bg-brand-primary/10 flex items-center justify-center shrink-0">
                <Info size={14} className="text-brand-primary" />
              </div>
              <div>
                <p className="text-[11px] font-bold text-brand-primary leading-tight">
                  Claimable Balance
                </p>
                <p className="text-[9px] text-text-secondary font-medium opacity-80 leading-tight mt-0.5">
                  Recipient lacks trustline. Asset will be sent as a claimable balance.
                </p>
              </div>
            </div>
          )}

          {needsTrustline && currentAsset.type === 'stellar' && (
            <div className="bg-brand-primary/5 border border-brand-primary/20 rounded-xl p-3.5 flex gap-3 items-center">
              <div className="w-8 h-8 rounded-full bg-brand-primary/10 flex items-center justify-center shrink-0">
                <RefreshCw size={14} className="text-brand-primary" />
              </div>
              <div>
                <p className="text-[11px] font-bold text-brand-primary leading-tight">
                  Add Trustline
                </p>
                <p className="text-[9px] text-text-secondary font-medium opacity-80 leading-tight mt-0.5">
                  Your account will first add a trustline for {currentAsset.symbol} in this
                  transaction.
                </p>
              </div>
            </div>
          )}

          <div className="pt-2">
            <div className="bg-bg-primary/50 rounded-xl p-4">
              <div className="space-y-2 mb-2">
                <div className="flex justify-between items-center gap-4 min-w-0 text-xs">
                  <span className="text-text-secondary font-medium shrink-0">Estimated Fee</span>
                  <span
                    className="font-bold text-text-primary truncate text-right flex-1"
                    title={`${estimatedFees?.totalCost || currentAsset.baseFee} ${currentAsset.symbol}`}
                  >
                    {estimatedFees?.totalCost || currentAsset.baseFee} {currentAsset.symbol}
                  </span>
                </div>
              </div>
              <div className="h-px bg-divider/10 my-3" />
              <div className="flex justify-between items-center gap-4 min-w-0">
                <span className="text-sm font-bold text-text-primary shrink-0">
                  Total {currentAsset.isNative ? 'Cost' : 'to Send'}
                </span>
                <span
                  className="text-xl font-black text-brand-primary truncate text-right flex-1"
                  title={`${totalAmount.toFixed(currentAsset.decimals)} ${currentAsset.symbol}`}
                >
                  {formatAmount(totalAmount, currentAsset.decimals)} {currentAsset.symbol}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <button onClick={onBack} className="btn-secondary btn py-4 rounded-xl font-bold">
          Edit
        </button>
        <TransactionButton label={buttonLabel} onClick={onConfirm} className="font-black" />
      </div>
    </div>
  );
});

interface TransactionStatusProps {
  step: string;
}

const TransactionStatus = React.memo<TransactionStatusProps>(function TransactionStatus({ step }) {
  if (step !== 'signing') return null;

  return (
    <div className="bg-bg-secondary border border-divider rounded-xl text-center py-12 px-6 max-w-sm mx-auto shadow-sm">
      <div className="relative w-20 h-20 mx-auto mb-6">
        <Loader2 className="w-20 h-20 animate-spin text-brand-primary opacity-20" />
        <div className="absolute inset-0 flex items-center justify-center">
          <Wallet size={32} className="text-brand-primary" />
        </div>
      </div>
      <h3 className="text-xl font-black text-text-primary mb-2">Check Wallet</h3>
      <p className="text-sm text-text-secondary font-medium px-4">
        Confirm the transaction signature in your wallet extensions.
      </p>
    </div>
  );
});

const SendAssets: React.FC<SendCryptoProps> = ({ onBack }) => {
  const { openAssetSelector } = useAssetSelectorModal();
  const { t } = useTranslation('trading');
  const recipientRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  const {
    recipientAddress,
    setRecipientAddress,
    amount,
    setAmount,
    memo,
    setMemo,
    balance,
    isFetchingBalance,
    transactionState,
    isEstimatingFees,
    estimatedFees,
    currentAsset,
    senderAddress,
    handleMaxClick,
    handleRefreshBalances,
    handleReviewTransaction,
    handleConfirmTransaction,
    handleBackToForm,
    copyToClipboard,
    formError,
    buttonLabel,
    needsTrustline,
    recipientNeedsTrustline,
    isFetchingRecipientTrust,
  } = useSendAsset(onBack);

  const handleRecipientChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = e.target.value;
      setRecipientAddress(val);
      if (currentAsset?.type === 'evm' && val.length === 42) {
        amountRef.current?.focus();
      } else if (currentAsset?.type === 'stellar' && val.length === 56) {
        amountRef.current?.focus();
      }
    },
    [setRecipientAddress, currentAsset]
  );

  const handleAmountChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = e.target.value;
      if (val === '' || /^\d*\.?\d*$/.test(val)) {
        setAmount(val);
      }
    },
    [setAmount]
  );

  const handleMemoChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setMemo(e.target.value);
    },
    [setMemo]
  );

  const handleCopySender = useCallback(() => {
    copyToClipboard(senderAddress || '', 'Sender address');
  }, [senderAddress, copyToClipboard]);

  const totalAmount = useMemo(() => {
    if (!currentAsset) return new BigNumber(0);
    const bnAmount = amount === '.' || !amount ? new BigNumber(0) : new BigNumber(amount);
    const fee = estimatedFees?.totalCost
      ? new BigNumber(estimatedFees.totalCost)
      : new BigNumber(currentAsset.baseFee);
    if (currentAsset.isNative) {
      return bnAmount.plus(fee);
    }
    return bnAmount;
  }, [amount, estimatedFees, currentAsset]);

  const isFormValid = useMemo(() => {
    return (
      !formError &&
      senderAddress &&
      !isEstimatingFees &&
      amount &&
      parseFloat(amount) > 0 &&
      !isFetchingBalance &&
      !!recipientAddress
    );
  }, [formError, senderAddress, isEstimatingFees, amount, isFetchingBalance, recipientAddress]);

  const currentChainLogo = useMemo(() => {
    if (!currentAsset) return null;
    const chainId = currentAsset.chainId;
    if (chainId === 'stellar' || chainId === 'pubnet') {
      return 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/stellar/info/logo.png';
    }
    return getChainLogoUrl(chainId as number);
  }, [currentAsset]);

  const renderForm = () => {
    return (
      <div className="space-y-4">
        {currentAsset?.type === 'stellar' && <StellarActivationBanner />}

        {senderAddress && (
          <div className="relative overflow-hidden bg-bg-tertiary/90 border border-divider/40 rounded-2xl p-4 backdrop-blur-xl shadow-lg transition-all hover:border-brand-primary/20">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-bg-secondary flex items-center justify-center border border-divider/40 shadow-inner">
                  <Wallet size={18} className="text-text-muted" />
                </div>
                <div>
                  <div className="text-[10px] font-extrabold text-text-muted uppercase tracking-wider mb-0.5">
                    Active Account
                  </div>
                  <div className="flex items-center gap-1.5">
                    <code className="text-xs font-mono text-text-primary opacity-90 font-bold">
                      {senderAddress.slice(0, 6)}...{senderAddress.slice(-4)}
                    </code>
                    <button
                      onClick={handleCopySender}
                      className="text-text-muted hover:text-brand-primary transition-colors p-1 rounded-md hover:bg-brand-primary/10"
                    >
                      <Copy size={12} />
                    </button>
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="flex items-center justify-end gap-1.5 mb-1">
                  <span className="text-[10px] font-extrabold text-text-muted uppercase tracking-wider leading-none mt-0.5">
                    Available
                  </span>
                  <button
                    onClick={handleRefreshBalances}
                    disabled={isFetchingBalance}
                    className={`p-0.5 hover:bg-white/5 rounded-full transition-all text-text-muted hover:text-brand-primary ${isFetchingBalance ? 'animate-spin text-brand-primary' : ''}`}
                  >
                    <RefreshCw size={10} />
                  </button>
                </div>
                <div className="text-xs font-black text-text-primary">
                  {isFetchingBalance ? (
                    <span className="inline-block w-14 h-3.5 bg-brand-primary/30 animate-pulse rounded-full align-middle" />
                  ) : (
                    <Tooltip
                      content={`${toPlainString(balance)} ${currentAsset?.symbol || ''}`}
                      unstyled
                    >
                      {portfolioUtils.formatBalance(balance)} {currentAsset?.symbol || ''}
                    </Tooltip>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <label className="block text-[11px] font-extrabold text-text-muted uppercase tracking-wider px-1">
            {t('send.selectAssetNetwork')}
          </label>
          <button
            onClick={() => openAssetSelector('SEND')}
            className="group relative w-full bg-bg-tertiary/90 hover:bg-bg-tertiary border border-divider/40 hover:border-brand-primary/30 rounded-2xl p-4 transition-all duration-200 active:scale-[0.99] text-left backdrop-blur-xl shadow-lg hover:shadow-brand-primary/5"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="relative">
                  {currentAsset?.logo ? (
                    <img
                      src={currentAsset.logo}
                      alt=""
                      className="w-12 h-12 rounded-2xl shadow-md border border-divider/50 object-cover"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-2xl bg-bg-secondary flex items-center justify-center text-sm font-bold text-text-secondary border border-divider">
                      {currentAsset?.symbol.slice(0, 2)}
                    </div>
                  )}
                  {currentChainLogo && (
                    <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-white flex items-center justify-center shadow-lg border border-divider overflow-hidden">
                      <img src={currentChainLogo} alt="" className="w-full h-full object-contain" />
                    </div>
                  )}
                </div>
                <div>
                  <div className="font-black text-lg text-text-primary leading-none mb-1">
                    {currentAsset?.symbol || t('send.selectAsset')}
                  </div>
                  <div className="text-[10px] text-brand-primary font-black uppercase tracking-widest bg-brand-primary/10 border border-brand-primary/20 px-2 py-0.5 rounded-lg inline-block">
                    {currentAsset?.network || 'All'}
                  </div>
                </div>
              </div>
              <ChevronRight
                size={18}
                className="text-text-muted group-hover:text-brand-primary transition-colors group-hover:translate-x-0.5"
              />
            </div>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3">
          <div className="group relative bg-bg-tertiary/90 border border-divider/40 focus-within:border-brand-primary/50 rounded-2xl overflow-hidden backdrop-blur-xl transition-all duration-200 shadow-md">
            <div className="p-4">
              <label
                htmlFor="recipientAddress"
                className="block text-[10px] font-extrabold text-text-muted uppercase tracking-wider mb-2"
              >
                {t('send.recipientAddress')}
              </label>
              <div className="bg-bg-secondary/70 rounded-xl px-3 h-14 flex items-center border border-divider/20 focus-within:border-brand-primary/40 transition-colors">
                <input
                  ref={recipientRef}
                  type="text"
                  id="recipientAddress"
                  className={`w-full bg-transparent border-none focus:ring-0 outline-none text-xs font-mono placeholder:text-text-muted ${
                    formError && formError.includes('address') ? 'text-danger' : 'text-text-primary'
                  }`}
                  placeholder={
                    currentAsset?.type === 'stellar'
                      ? t('send.stellarPlaceholder')
                      : t('send.evmPlaceholder')
                  }
                  value={recipientAddress}
                  onChange={handleRecipientChange}
                  autoFocus
                />
              </div>
            </div>
          </div>

          <div className="group relative bg-bg-tertiary/90 border border-divider/40 focus-within:border-brand-primary/50 rounded-2xl overflow-hidden backdrop-blur-xl transition-all duration-200 shadow-md">
            <div className="p-4">
              <div className="flex justify-between items-center mb-2">
                <label
                  htmlFor="amount"
                  className="text-[10px] font-extrabold text-text-muted uppercase tracking-wider"
                >
                  {t('send.amount')}
                </label>
                <button
                  type="button"
                  onClick={handleMaxClick}
                  className="text-[10px] font-black text-brand-primary uppercase hover:opacity-75 transition-opacity px-2 py-0.5 rounded-md bg-brand-primary/10 border border-brand-primary/20"
                >
                  {t('send.useMax')}
                </button>
              </div>
              <div className="bg-bg-secondary/70 rounded-xl px-3 h-14 flex items-center border border-divider/20 focus-within:border-brand-primary/40 transition-colors">
                <input
                  ref={amountRef}
                  type="text"
                  inputMode="decimal"
                  id="amount"
                  className={`flex-1 bg-transparent border-none focus:ring-0 outline-none text-lg font-black placeholder:text-text-muted ${
                    formError && (formError.includes('balance') || formError.includes('Amount'))
                      ? 'text-danger'
                      : 'text-text-primary'
                  }`}
                  placeholder="0.00"
                  value={amount}
                  onChange={handleAmountChange}
                />
                <span className="text-xs font-black text-text-muted ml-2 shrink-0 bg-bg-tertiary px-2 py-1 rounded-md border border-divider/30">
                  {currentAsset?.symbol}
                </span>
              </div>
            </div>
          </div>
        </div>

        {currentAsset?.type === 'stellar' && (
          <div className="group relative bg-bg-tertiary/90 border border-divider/40 focus-within:border-brand-primary/50 rounded-2xl overflow-hidden backdrop-blur-xl transition-all duration-200 shadow-md">
            <div className="p-4">
              <label
                htmlFor="memo"
                className="block text-[10px] font-extrabold text-text-muted uppercase tracking-wider mb-2"
              >
                {t('send.memo')}{' '}
                <span className="text-[8px] font-normal lowercase opacity-70">
                  {t('send.optional')}
                </span>
              </label>
              <div className="bg-bg-secondary/70 rounded-xl px-3 h-14 flex items-center border border-divider/20 focus-within:border-brand-primary/40 transition-colors">
                <input
                  type="text"
                  id="memo"
                  className="w-full bg-transparent border-none focus:ring-0 outline-none text-xs font-medium text-text-primary placeholder:text-text-muted"
                  placeholder={t('send.memoPlaceholder')}
                  value={memo}
                  onChange={handleMemoChange}
                />
              </div>
            </div>
          </div>
        )}

        {parseFloat(amount) > 0 && currentAsset && (
          <div className="bg-bg-tertiary/90 rounded-2xl p-4 border border-divider/40 backdrop-blur-xl shadow-lg">
            <div className="space-y-3">
              <div className="flex justify-between items-center text-xs">
                <span className="text-text-secondary font-medium">{t('send.estimatedFee')}</span>
                <div className="flex items-center gap-1.5 font-bold text-text-primary">
                  {isEstimatingFees ? (
                    <Loader2 size={10} className="animate-spin opacity-50 text-brand-primary" />
                  ) : (
                    `${estimatedFees?.totalCost || currentAsset.baseFee} ${currentAsset.symbol}`
                  )}
                </div>
              </div>
              <div className="h-px bg-divider/15" />
              <div className="flex justify-between items-center">
                <span className="text-sm font-bold text-text-primary">{t('send.totalToSend')}</span>
                <span className="text-lg font-black text-brand-primary tracking-tight">
                  {formatAmount(totalAmount, currentAsset.decimals)} {currentAsset.symbol}
                </span>
              </div>
            </div>
          </div>
        )}

        {formError && formError !== 'Connect wallet' && (
          <div className="bg-danger/10 border border-danger/20 rounded-2xl p-3.5 flex gap-3 items-center backdrop-blur-md">
            <AlertCircle size={14} className="text-danger shrink-0 animate-pulse" />
            <p className="text-[11px] font-bold text-danger leading-tight">{formError}</p>
          </div>
        )}

        <ActionGuard
          requiredWallets={[currentAsset?.type === 'stellar' ? WalletType.STELLAR : WalletType.EVM]}
        >
          <TransactionButton
            label={!senderAddress ? t('wallet.connectWallet') : buttonLabel}
            loadingLabel={
              isFetchingRecipientTrust ? t('send.checkingRecipient') : t('send.calculatingFees')
            }
            isLoading={isEstimatingFees || isFetchingRecipientTrust}
            isDisabled={senderAddress ? !isFormValid && !needsTrustline : false}
            onClick={handleReviewTransaction}
            className="mt-2"
          />
        </ActionGuard>
      </div>
    );
  };

  const renderStep = () => {
    switch (transactionState.step) {
      case 'form':
        return renderForm();
      case 'review':
        return (
          <TransactionReview
            currentAsset={currentAsset}
            recipientAddress={recipientAddress}
            amount={amount}
            senderAddress={senderAddress || undefined}
            memo={memo}
            estimatedFees={estimatedFees}
            totalAmount={totalAmount}
            currentChainLogo={currentChainLogo}
            needsTrustline={needsTrustline}
            recipientNeedsTrustline={recipientNeedsTrustline}
            buttonLabel={buttonLabel}
            onBack={handleBackToForm}
            onConfirm={handleConfirmTransaction}
          />
        );
      default:
        return <TransactionStatus step={transactionState.step} />;
    }
  };

  return (
    <PageLayout
      title={t('send.title')}
      subtitle={t('send.subtitle')}
      onBack={transactionState.step === 'form' ? onBack : handleBackToForm}
      maxWidth="lg"
      hasFooter={false}
      isBeta
      betaMessage="This feature is in Beta. Please double-check the network and address  crypto transactions can't be reversed."
    >
      <div className="w-full mx-auto">{renderStep()}</div>
    </PageLayout>
  );
};

export default SendAssets;
