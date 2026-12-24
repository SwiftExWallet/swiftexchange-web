import { X } from 'lucide-react';
import React, { useEffect, useState } from 'react';

import { useSwapStore } from '../../../../../store/swapStore';

interface SlippageSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  userSlippageTolerance: number;
  setUserSlippageTolerance: (val: number) => void;
  recommendedSlippage?: string | null;
  isStellar?: boolean;
  showSameChainProvider?: boolean;
  sameChainProvider?: 'fusion' | 'pimlico_uniswap';
  setSameChainProvider?: (provider: 'fusion' | 'pimlico_uniswap') => void;
}

const SlippageSettingsModal: React.FC<SlippageSettingsModalProps> = ({
  isOpen,
  onClose,
  userSlippageTolerance,
  setUserSlippageTolerance,
  recommendedSlippage,
  isStellar,
  showSameChainProvider,
  sameChainProvider = 'pimlico_uniswap',
  setSameChainProvider,
}) => {
  const [inputValue, setInputValue] = useState(userSlippageTolerance.toString());

  const useUnlimitedApproval = useSwapStore(s => s.useUnlimitedApproval);
  const setUseUnlimitedApproval = useSwapStore(s => s.setUseUnlimitedApproval);
  const isDynamicSlippage = useSwapStore(s => s.isDynamicSlippage);
  const setIsDynamicSlippage = useSwapStore(s => s.setIsDynamicSlippage);

  useEffect(() => {
    if (isOpen) {
      setInputValue(userSlippageTolerance.toString());
    }
  }, [isOpen, userSlippageTolerance]);

  if (!isOpen) return null;

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (val === '' || /^\d*\.?\d*$/.test(val)) {
      setInputValue(val);
      const parsed = parseFloat(val);
      if (!isNaN(parsed) && parsed > 0) {
        setIsDynamicSlippage(false);
        setUserSlippageTolerance(Math.min(parsed, 50));
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-sm bg-[var(--color-bg-secondary)] border border-[var(--color-border)] text-[var(--color-text-primary)] rounded-t-2xl sm:rounded-2xl p-5 pb-6 sm:pb-5 shadow-2xl max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--color-border-dark)] sm:hidden" />

        <div className="flex items-center justify-between mb-5">
          <h2 className="text-base font-bold tracking-tight">Swap Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition-colors"
            aria-label="Close settings"
          >
            <X size={16} />
          </button>
        </div>

        {/* Slippage */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              Max Slippage
            </span>
            {recommendedSlippage && (
              <button
                type="button"
                onClick={() => {
                  const val = parseFloat(recommendedSlippage);
                  if (!isNaN(val)) {
                    setIsDynamicSlippage(false);
                    setInputValue(recommendedSlippage);
                    setUserSlippageTolerance(val);
                  }
                }}
                className="text-[11px] font-semibold text-[var(--color-brand-primary)] hover:underline"
              >
                Use {recommendedSlippage}%
              </button>
            )}
          </div>

          <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-[var(--color-bg-primary)] border border-[var(--color-border)]">
            <button
              type="button"
              onClick={() => {
                setIsDynamicSlippage(true);
                setUserSlippageTolerance(0.5);
                setInputValue('0.5');
              }}
              className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                isDynamicSlippage
                  ? 'bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)] shadow-sm border border-[var(--color-border-dark)]'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] border border-transparent'
              }`}
            >
              Auto
            </button>
            {[0.5, 1, 1.5, 2].map(val => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setIsDynamicSlippage(false);
                  setUserSlippageTolerance(val);
                  setInputValue(val.toString());
                }}
                className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                  !isDynamicSlippage && userSlippageTolerance === val
                    ? 'bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)] shadow-sm border border-[var(--color-border-dark)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] border border-transparent'
                }`}
              >
                {val}%
              </button>
            ))}
          </div>

          <div className="flex items-center rounded-xl bg-[var(--color-bg-primary)] border border-[var(--color-border)] px-3.5 py-2.5 focus-within:border-[var(--color-border-dark)] transition-colors">
            <span className="text-xs font-medium text-[var(--color-text-muted)] shrink-0">
              Custom
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={inputValue}
              onChange={handleInputChange}
              className="w-full bg-transparent text-right font-semibold text-sm text-[var(--color-text-primary)] outline-none px-2 placeholder:text-[var(--color-text-muted)]"
              placeholder="0.5"
            />
            <span className="text-xs font-semibold text-[var(--color-text-muted)] shrink-0">%</span>
          </div>

          <p className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed">
            {isDynamicSlippage
              ? 'Auto adjusts slippage based on current market conditions.'
              : 'Trades revert if price moves against you by more than this percentage.'}
          </p>
        </div>

        {/* Same-chain provider (resets to Uniswap on reload) */}
        {!isStellar && showSameChainProvider && setSameChainProvider && (
          <div className="mt-5 pt-5 border-t border-[var(--color-border)]">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)] block mb-3">
              Swap Provider
            </span>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--color-bg-primary)] border border-[var(--color-border)]">
              <button
                type="button"
                onClick={() => setSameChainProvider('pimlico_uniswap')}
                className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                  sameChainProvider === 'pimlico_uniswap'
                    ? 'bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)] shadow-sm border border-[var(--color-border-dark)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] border border-transparent'
                }`}
              >
                Uniswap
              </button>
              <button
                type="button"
                onClick={() => setSameChainProvider('fusion')}
                className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                  sameChainProvider === 'fusion'
                    ? 'bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)] shadow-sm border border-[var(--color-border-dark)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] border border-transparent'
                }`}
              >
                1inch Fusion
              </button>
            </div>
          </div>
        )}

        {/* Token Approval (EVM only) */}
        {!isStellar && (
          <div className="mt-5 pt-5 border-t border-[var(--color-border)]">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[var(--color-text-primary)]">
                  Unlimited Approval
                </p>
                <p className="text-[11px] text-[var(--color-text-secondary)] mt-0.5">
                  {useUnlimitedApproval
                    ? 'Approve once for future swaps.'
                    : 'Approve exact amount each swap.'}
                </p>
              </div>
              <button
                id="unlimited-approval-toggle"
                type="button"
                role="switch"
                aria-checked={useUnlimitedApproval}
                onClick={() => setUseUnlimitedApproval(!useUnlimitedApproval)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors ${
                  useUnlimitedApproval
                    ? 'bg-[var(--color-text-primary)]'
                    : 'bg-[var(--color-bg-tertiary)] border border-[var(--color-border-dark)]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full transition-transform my-auto ${
                    useUnlimitedApproval
                      ? 'translate-x-6 bg-[var(--color-bg-secondary)]'
                      : 'translate-x-1 bg-[var(--color-text-muted)]'
                  }`}
                />
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full mt-6 bg-[var(--color-text-primary)] text-[var(--color-bg-secondary)] text-sm font-bold py-2.5 rounded-xl hover:opacity-90 active:scale-[0.99] transition-all"
        >
          Done
        </button>
      </div>
    </div>
  );
};

export default SlippageSettingsModal;
