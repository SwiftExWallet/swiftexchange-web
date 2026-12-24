import { Fuel, X } from 'lucide-react';
import React from 'react';

interface GasStationInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
  isEnabled: boolean;
  onToggle: (enabled: boolean) => void;
  chainName?: string;
  chainIcon?: string;
  nativeSymbol?: string;
  estimatedFeeText?: string;
}

export const GasStationInfoModal: React.FC<GasStationInfoModalProps> = ({
  isOpen,
  onClose,
  isEnabled,
  onToggle,
  chainName,
  chainIcon,
  nativeSymbol = 'ETH',
  estimatedFeeText,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-5 pb-6 sm:pb-5 text-[var(--color-text-primary)] shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--color-border-dark)] sm:hidden" />

        <div className="flex items-center justify-between pb-3.5 border-b border-[var(--color-border)]">
          <div className="flex items-center gap-2.5">
            <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--color-bg-primary)] border border-[var(--color-border)]">
              <Fuel className="w-4 h-4 text-[var(--color-text-primary)]" />
              {chainIcon && (
                <img
                  src={chainIcon}
                  alt={chainName || 'chain'}
                  className="w-4 h-4 rounded-full object-cover absolute -bottom-1 -right-1 ring-2 ring-[var(--color-bg-secondary)]"
                />
              )}
            </div>
            <div>
              <h3 className="text-sm font-bold leading-tight">Gas Station</h3>
              <p className="text-[11px] text-[var(--color-text-secondary)]">
                {chainName ? `Cover gas on ${chainName}` : `No ${nativeSymbol} needed`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition-colors"
            aria-label="Close Gas Station"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="mt-3.5 text-xs text-[var(--color-text-secondary)] leading-relaxed">
          Swap without holding {nativeSymbol} for gas. Network fees are settled from your token
          balance and reflected in your quote before you sign.
        </p>

        <div className="mt-4 flex items-center justify-between rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3.5 py-3">
          <div>
            <p className="text-xs font-bold text-[var(--color-text-primary)]">Enable Gas Station</p>
            <p className="text-[11px] text-[var(--color-text-secondary)] mt-0.5">
              {estimatedFeeText ? `Est. fee: ${estimatedFeeText}` : 'Pay gas in ERC-20 tokens'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onToggle(!isEnabled)}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
              isEnabled
                ? 'bg-[var(--color-text-primary)]'
                : 'bg-[var(--color-bg-tertiary)] border border-[var(--color-border-dark)]'
            }`}
            aria-label="Toggle Gas Station"
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                isEnabled
                  ? 'translate-x-6 bg-[var(--color-bg-secondary)]'
                  : 'translate-x-1 bg-[var(--color-text-muted)]'
              }`}
            />
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full rounded-xl bg-[var(--color-text-primary)] py-2.5 text-sm font-bold text-[var(--color-bg-secondary)] hover:opacity-90 active:scale-[0.99] transition-all"
        >
          Done
        </button>
      </div>
    </div>
  );
};
