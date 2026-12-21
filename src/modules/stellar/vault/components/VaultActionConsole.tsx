import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  Sparkles,
  Wallet2,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { NetworkType } from '@/modules/walletconnect/config/chains';

import type { SingleVaultConfig } from '../config/vault.config';
import { getExplorerTxUrl } from '../config/vault.config';
import { useVaultAction } from '../hook/useVaultAction';
import { VaultService } from '../service/vaultService';
import type { UserVaultPosition, VaultTxStep } from '../types/vault.types';
import {
  copyTextToClipboard,
  formatMaxTokenUnits,
  parseTokenUnits,
  sanitizeDecimalInput,
  shortenAddress,
} from '../utils/vaultFormatters';

interface VaultActionConsoleProps {
  vault: SingleVaultConfig;
  position?: UserVaultPosition;
  userAddress: string;
  network: NetworkType;
  onSuccess: () => void;
  onOpenConnectModal?: () => void;
  externalTab?: 'deposit' | 'withdraw';
  prefilledAmount?: string;
  apy?: number;
  feeBps?: number;
}

const TX_STEP_ORDER: VaultTxStep[] = [
  'idle',
  'building',
  'simulating',
  'awaiting_signature',
  'submitting',
  'pending',
  'success',
];

const TX_STEPS = [
  {
    key: 'build' as const,
    title: 'Prepare transaction',
    description: 'Simulating contract call & building envelope',
  },
  {
    key: 'sign' as const,
    title: 'Wallet signature',
    description: 'Waiting for wallet approval',
    activeDescription: 'Confirm transaction in your wallet',
  },
  {
    key: 'submit' as const,
    title: 'Broadcast',
    description: 'Submitting to Stellar Soroban RPC',
  },
  {
    key: 'confirm' as const,
    title: 'Confirmation',
    description: 'Finalizing on Stellar ledger',
  },
];

type StepKey = (typeof TX_STEPS)[number]['key'];
type StepStatus = 'pending' | 'active' | 'completed';

function getTxStepStatus(txStep: VaultTxStep, stepName: StepKey): StepStatus {
  const idx = TX_STEP_ORDER.indexOf(txStep);
  switch (stepName) {
    case 'build':
      if (idx > 2) return 'completed';
      return idx === 1 || idx === 2 ? 'active' : 'pending';
    case 'sign':
      if (idx > 3) return 'completed';
      return idx === 3 ? 'active' : 'pending';
    case 'submit':
      if (idx > 4) return 'completed';
      return idx === 4 ? 'active' : 'pending';
    case 'confirm':
      if (idx >= 6) return 'completed';
      return idx === 5 ? 'active' : 'pending';
  }
}

export const VaultActionConsole: React.FC<VaultActionConsoleProps> = ({
  vault,
  position,
  userAddress,
  network,
  onSuccess,
  onOpenConnectModal,
  externalTab,
  prefilledAmount,
  apy,
  feeBps,
}) => {
  const { t } = useTranslation('trading');
  const [activeTab, setActiveTab] = useState<'deposit' | 'withdraw'>('deposit');
  const [amountStr, setAmountStr] = useState<string>('');
  const [walletBalanceStr, setWalletBalanceStr] = useState<string>('0.00');
  const [walletBalanceStroops, setWalletBalanceStroops] = useState<bigint>(0n);
  const [isLoadingBalance, setIsLoadingBalance] = useState<boolean>(false);
  const [copiedHash, setCopiedHash] = useState<boolean>(false);
  const [submittedAmount, setSubmittedAmount] = useState<string>('');
  const [submittedTab, setSubmittedTab] = useState<'deposit' | 'withdraw'>('deposit');

  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const decimals = vault?.underlyingAsset?.decimals ?? 7;
  const assetSymbol = vault?.underlyingAsset?.symbol ?? '';

  const { txState, resetTxState, executeDeposit, executeWithdraw } = useVaultAction(vault);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    if (externalTab) {
      setActiveTab(externalTab);
    }
  }, [externalTab]);

  useEffect(() => {
    if (prefilledAmount !== undefined) {
      setAmountStr(sanitizeDecimalInput(prefilledAmount, decimals));
    }
  }, [prefilledAmount, decimals]);

  const loadDepositBalance = useCallback(() => {
    if (!userAddress) {
      setWalletBalanceStr('0.00');
      setWalletBalanceStroops(0n);
      return;
    }

    setIsLoadingBalance(true);
    VaultService.fetchUserWalletBalance(
      vault.underlyingAsset.contractId,
      userAddress,
      network,
      decimals
    )
      .then(res => {
        setWalletBalanceStr(res.balanceFormatted);
        setWalletBalanceStroops(res.stroops);
      })
      .finally(() => setIsLoadingBalance(false));
  }, [userAddress, vault.underlyingAsset.contractId, network, decimals]);

  // Keep displayed balance synced without wiping user input or txState on 20s polling
  useEffect(() => {
    if (activeTab === 'deposit') {
      loadDepositBalance();
    } else {
      setWalletBalanceStr(position?.formatted?.underlying || '0.00');
      setWalletBalanceStroops(position?.underlyingAssets ?? 0n);
    }
  }, [activeTab, loadDepositBalance, position]);

  // Reset input & tx state only when switching tabs, wallets, or vaults
  useEffect(() => {
    resetTxState();
    setAmountStr('');
  }, [activeTab, userAddress, vault.id, resetTxState]);

  const handleMaxClick = () => {
    setAmountStr(formatMaxTokenUnits(walletBalanceStroops, decimals));
  };

  const handlePercentageClick = (pct: number) => {
    if (pct === 100) {
      handleMaxClick();
      return;
    }
    if (walletBalanceStroops <= 0n) return;
    const pctStroops = (walletBalanceStroops * BigInt(pct)) / 100n;
    setAmountStr(formatMaxTokenUnits(pctStroops, decimals));
  };

  const handleCopyHash = async (hash: string) => {
    const ok = await copyTextToClipboard(hash);
    if (!ok) return;
    setCopiedHash(true);
    if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    copyTimeoutRef.current = setTimeout(() => setCopiedHash(false), 2000);
  };

  const handleReset = () => {
    resetTxState();
    setAmountStr('');
    if (activeTab === 'deposit') loadDepositBalance();
  };

  const effectiveApy = apy !== undefined && apy >= 0 ? apy : 0;
  const numAmount = parseFloat(amountStr);
  const isValidPositiveAmount = !isNaN(numAmount) && numAmount > 0;
  const estAnnualYield = isValidPositiveAmount ? (numAmount * effectiveApy) / 100 : 0;
  const estMonthlyYield = estAnnualYield / 12;

  const parsedInputStroops = parseTokenUnits(amountStr, decimals);
  const isZeroOrNegative = parsedInputStroops <= 0n;
  const isExceedingBalance = parsedInputStroops > walletBalanceStroops;
  const hasAvailableBalance = walletBalanceStroops > 0n;

  const isProcessing =
    txState.step === 'building' ||
    txState.step === 'simulating' ||
    txState.step === 'awaiting_signature' ||
    txState.step === 'submitting' ||
    txState.step === 'pending';

  const handleSubmit = async () => {
    if (!userAddress) {
      if (onOpenConnectModal) onOpenConnectModal();
      return;
    }
    if (isZeroOrNegative || isExceedingBalance || isProcessing) return;

    setSubmittedAmount(amountStr);
    setSubmittedTab(activeTab);

    try {
      if (activeTab === 'deposit') {
        await executeDeposit(parsedInputStroops);
      } else {
        const userShares = position?.shares ?? 0n;
        const userUnderlying = position?.underlyingAssets ?? 0n;
        let sharesToBurn = parsedInputStroops;
        if (userShares > 0n && userUnderlying > 0n) {
          sharesToBurn =
            parsedInputStroops >= userUnderlying
              ? userShares
              : (parsedInputStroops * userShares) / userUnderlying;
          if (sharesToBurn <= 0n) sharesToBurn = 1n;
          if (sharesToBurn > userShares) sharesToBurn = userShares;
        }
        await executeWithdraw(sharesToBurn, parsedInputStroops);
      }
      onSuccess();
    } catch {
      // Handled in useVaultAction state
    }
  };

  const activeStepNumber =
    TX_STEPS.findIndex(s => getTxStepStatus(txState.step, s.key) === 'active') + 1 ||
    TX_STEPS.length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Vault action mode"
          className="inline-flex p-1 bg-(--color-bg-tertiary) border border-(--color-border) rounded-xl gap-1"
        >
          {(['deposit', 'withdraw'] as const).map(tab => {
            const isTabActive = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={isTabActive}
                onClick={() => {
                  setActiveTab(tab);
                  resetTxState();
                }}
                disabled={isProcessing}
                className={`px-4 py-1.5 rounded-lg text-xs font-semibold capitalize transition-all cursor-pointer outline-none focus:outline-none ${
                  isTabActive
                    ? 'bg-(--color-bg-secondary) text-(--color-text-primary) shadow-sm'
                    : 'text-(--color-text-secondary) hover:text-(--color-text-primary)'
                }`}
              >
                {tab}
              </button>
            );
          })}
        </div>

        <div className="text-xs text-(--color-text-secondary) flex items-center gap-1.5">
          <span>Available</span>
          <span className="font-mono font-semibold text-(--color-text-primary)">
            {isLoadingBalance ? '...' : walletBalanceStr} {assetSymbol}
          </span>
        </div>
      </div>

      {txState.step === 'success' ? (
        <div className="p-5 rounded-2xl bg-(--color-bg-tertiary)/40 border border-(--color-border) space-y-5">
          <div className="flex flex-col items-center text-center space-y-2.5 pt-1">
            <div className="w-12 h-12 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h4 className="text-base font-bold text-(--color-text-primary)">
                {submittedTab === 'deposit' ? 'Deposit confirmed' : 'Withdrawal confirmed'}
              </h4>
              <p className="text-xs text-(--color-text-secondary)">
                Finalized on the Stellar Soroban ledger
              </p>
            </div>
          </div>

          <div className="bg-(--color-bg-secondary) border border-(--color-border) rounded-xl divide-y divide-(--color-border) text-xs">
            <div className="px-3.5 py-2.5 flex justify-between items-center">
              <span className="text-(--color-text-secondary)">Amount</span>
              <span className="font-mono font-bold text-(--color-text-primary)">
                {submittedAmount || amountStr} {assetSymbol}
              </span>
            </div>
            <div className="px-3.5 py-2.5 flex justify-between items-center">
              <span className="text-(--color-text-secondary)">Vault</span>
              <span className="font-medium text-(--color-text-primary)">{vault?.name ?? ''}</span>
            </div>
            <div className="px-3.5 py-2.5 flex justify-between items-center">
              <span className="text-(--color-text-secondary)">Status</span>
              <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                Confirmed
              </span>
            </div>
            {txState.txHash && (
              <div className="px-3.5 py-2.5 flex justify-between items-center">
                <span className="text-(--color-text-secondary)">Transaction</span>
                <button
                  type="button"
                  onClick={() => handleCopyHash(txState.txHash!)}
                  className="flex items-center gap-1.5 text-[11px] font-mono text-(--color-text-secondary) hover:text-(--color-text-primary) transition-colors cursor-pointer outline-none"
                  title="Copy transaction hash"
                >
                  <span>{shortenAddress(txState.txHash, 8, 6)}</span>
                  {copiedHash ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            )}
          </div>

          <div className="space-y-2">
            {txState.txHash && (
              <a
                href={getExplorerTxUrl(txState.txHash, network)}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-outline w-full flex items-center justify-center gap-2 font-semibold text-xs cursor-pointer"
              >
                <span>View on Stellar Expert</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}

            <button
              type="button"
              onClick={handleReset}
              className="btn btn-primary w-full text-xs font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      ) : isProcessing ? (
        <div className="p-5 rounded-2xl bg-(--color-bg-tertiary)/40 border border-(--color-border) space-y-5">
          <div className="flex items-center justify-between pb-3.5 border-b border-(--color-border)">
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-(--color-text-primary)">
                {activeTab === 'deposit' ? 'Depositing' : 'Withdrawing'} {amountStr} {assetSymbol}
              </div>
              <div className="text-[11px] text-(--color-text-muted)">
                Step {activeStepNumber} of {TX_STEPS.length}
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-primary/10 text-brand-primary text-[11px] font-medium">
              <Loader2 className="w-3 h-3 animate-spin" />
              {t('earn.inProgress')}
            </span>
          </div>

          <div className="space-y-0">
            {TX_STEPS.map((step, index) => {
              const status = getTxStepStatus(txState.step, step.key);
              const isLast = index === TX_STEPS.length - 1;
              const titleColor =
                status === 'active'
                  ? 'text-(--color-text-primary)'
                  : status === 'completed'
                    ? 'text-emerald-400'
                    : 'text-(--color-text-muted)';
              const desc =
                status === 'active' && step.activeDescription
                  ? step.activeDescription
                  : step.description;

              return (
                <div key={step.key} className="flex items-stretch gap-3">
                  <div className="flex flex-col items-center">
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                        status === 'completed'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : status === 'active'
                            ? 'bg-brand-primary/15 text-brand-primary'
                            : 'bg-(--color-bg-secondary) border border-(--color-border) text-(--color-text-muted)'
                      }`}
                    >
                      {status === 'completed' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : status === 'active' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <span className="w-1.5 h-1.5 rounded-full bg-current opacity-60" />
                      )}
                    </div>
                    {!isLast && (
                      <div
                        className={`w-px flex-1 min-h-[18px] my-1 ${
                          status === 'completed' ? 'bg-emerald-500/40' : 'bg-(--color-border)'
                        }`}
                      />
                    )}
                  </div>
                  <div className={`space-y-0.5 ${isLast ? 'pb-0' : 'pb-4'}`}>
                    <p className={`text-xs font-semibold leading-6 ${titleColor}`}>{step.title}</p>
                    <p className="text-[11px] text-(--color-text-muted)">{desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-3.5">
          {!userAddress && (
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-brand-primary/10 border border-brand-primary/20 text-xs text-(--color-text-primary)">
              <div className="flex items-center gap-2">
                <Wallet2 className="w-4 h-4 text-brand-primary shrink-0" />
                <span>{t('earn.connectToEarn')}</span>
              </div>
              {onOpenConnectModal && (
                <button
                  type="button"
                  onClick={onOpenConnectModal}
                  className="btn btn-primary btn-sm text-xs font-bold cursor-pointer"
                >
                  {t('wallet.connect')}
                </button>
              )}
            </div>
          )}

          <div className="bg-(--color-bg-tertiary) border border-(--color-border) rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between text-xs text-(--color-text-secondary)">
              <span className="font-medium">
                {activeTab === 'deposit' ? t('earn.depositAmount') : t('earn.withdrawAmount')}
              </span>
              <span className="font-mono text-[11px] text-(--color-text-muted)">
                Max: {walletBalanceStr}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                inputMode="decimal"
                aria-label={activeTab === 'deposit' ? 'Deposit amount' : 'Withdraw amount'}
                placeholder="0.00"
                value={amountStr}
                onChange={e => setAmountStr(sanitizeDecimalInput(e.target.value, decimals))}
                disabled={isProcessing}
                className="w-full bg-transparent text-2xl font-bold font-mono text-(--color-text-primary) placeholder-(--color-text-muted) focus:outline-none"
              />
              <button
                type="button"
                onClick={handleMaxClick}
                disabled={isProcessing || !hasAvailableBalance}
                className="px-3 py-1.5 rounded-lg text-xs font-bold font-mono text-brand-primary bg-(--color-bg-secondary) hover:bg-(--color-bg-hover) border border-(--color-border) cursor-pointer outline-none focus:outline-none focus:ring-0 ring-0 hover:border-brand-primary/40 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                MAX
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1.5 pt-2.5 border-t border-(--color-border)/50">
              {[25, 50, 75, 100].map(pct => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => handlePercentageClick(pct)}
                  disabled={isProcessing || !hasAvailableBalance}
                  className="py-1 text-center rounded-lg text-xs font-mono font-semibold bg-(--color-bg-secondary) hover:bg-(--color-bg-hover) text-(--color-text-secondary) hover:text-(--color-text-primary) border border-(--color-border) transition-colors cursor-pointer outline-none focus:outline-none focus:ring-0 ring-0 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {pct}%
                </button>
              ))}
            </div>
          </div>

          {isExceedingBalance && (
            <div className="flex items-center gap-2 text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl p-3">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                Entered amount exceeds your available balance ({walletBalanceStr}{' '}
                {vault.underlyingAsset.symbol}).
              </span>
            </div>
          )}

          {txState.step === 'failed' && txState.errorMessage && (
            <div className="space-y-2 p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-400">
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{t('earn.txFailed')}</span>
              </div>
              <p className="text-[11px] text-red-300 leading-relaxed">{txState.errorMessage}</p>
              <button
                type="button"
                onClick={resetTxState}
                className="btn btn-secondary btn-sm mt-1 text-xs text-red-300 border-red-500/30 hover:bg-red-500/20 cursor-pointer"
              >
                {t('earn.dismissRetry')}
              </button>
            </div>
          )}

          <div className="bg-(--color-bg-tertiary) rounded-xl p-3.5 space-y-2 text-xs text-(--color-text-secondary) border border-(--color-border)">
            <div className="flex justify-between items-center">
              <span>{t('earn.currentApy')}</span>
              <span className="font-mono font-semibold text-emerald-400">
                {effectiveApy.toFixed(2)}%
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span>{t('earn.yieldFee')}</span>
              <span className="font-mono text-(--color-text-primary)">
                {feeBps !== undefined
                  ? `${(feeBps / 100).toFixed(2)}% (${t('earn.onYield')})`
                  : '--'}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span>{t('earn.estimatedNetworkFee')}</span>
              <span className="font-mono text-(--color-text-primary)">~0.00001 XLM</span>
            </div>

            {activeTab === 'deposit' && isValidPositiveAmount && (
              <div className="pt-2.5 mt-1 border-t border-(--color-border)/60 flex items-center justify-between text-xs text-emerald-400 font-medium">
                <span className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Est. Monthly Return</span>
                </span>
                <span className="font-mono font-bold">
                  ~+{estMonthlyYield.toFixed(2)} {vault.underlyingAsset.symbol}
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleSubmit}
            disabled={isProcessing || isZeroOrNegative || isExceedingBalance}
            className={`btn btn-primary w-full py-3.5 text-sm font-bold rounded-xl shadow-md flex items-center justify-center gap-2 cursor-pointer transition-all ${
              isZeroOrNegative || isExceedingBalance ? 'opacity-60 cursor-not-allowed' : ''
            }`}
          >
            <span>
              {activeTab === 'deposit' ? t('earn.confirmDeposit') : t('earn.confirmWithdraw')}{' '}
              {amountStr ? `${amountStr} ${vault.underlyingAsset.symbol}` : ''}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
