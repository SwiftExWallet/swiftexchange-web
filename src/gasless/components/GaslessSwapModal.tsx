import { Check, ChevronDown, ChevronUp, Copy, Loader2, X } from 'lucide-react';
import React, { useState } from 'react';

import { formatUnits } from 'viem';

import type {
  GaslessExecutionPhase,
  GaslessQuote,
  GaslessSigningRequest,
  GaslessStatusResult,
} from '../types';

interface GaslessSwapModalProps {
  isOpen: boolean;
  phase: GaslessExecutionPhase;
  quote: GaslessQuote | null;
  signingRequest: GaslessSigningRequest | null;
  statusResult: GaslessStatusResult | null;
  error: string | null;
  shouldFallbackToNormal: boolean;
  isWaitingOnMobileApp: boolean;
  onConfirm: () => void;
  onFallbackToNormal: () => void;
  onClose: () => void;
}

const PHASE_LABELS: Record<GaslessExecutionPhase, string> = {
  idle: 'Preparing...',
  checking_capabilities: 'Checking wallet support...',
  quoting: 'Fetching quote...',
  ready: 'Confirm swap',
  waiting_for_signature: 'Waiting for signature...',
  signed: 'Submitting order...',
  submitted: 'Confirming...',
  confirmed: 'Order submitted',
  failed: 'Could not complete',
};

function getProviderLabel(
  quote: GaslessQuote | null,
  signingRequest: GaslessSigningRequest | null
): string {
  if (!quote) return 'Swap';
  if (quote.providerId === 'pimlico_7702') return 'Gas Station';
  if (quote.providerId === 'oneinch_fusion_plus') return '1inch Fusion+';
  const permitMode = signingRequest?.metadata?.permitMode;
  if (permitMode === 'eip2612') return '1inch Fusion · EIP-2612';
  if (permitMode === 'permit2') return '1inch Fusion · Permit2';
  return '1inch Fusion';
}

function getStepIndex(phase: GaslessExecutionPhase, isPermitStep: boolean): number {
  if (phase === 'idle' || phase === 'checking_capabilities' || phase === 'quoting') return 0;
  if (phase === 'ready' || phase === 'waiting_for_signature') return isPermitStep ? 1 : 2;
  if (phase === 'signed' || phase === 'submitted') return 3;
  if (phase === 'confirmed') return 4;
  return 0;
}

export const GaslessSwapModal: React.FC<GaslessSwapModalProps> = ({
  isOpen,
  phase,
  quote,
  signingRequest,
  statusResult,
  error,
  shouldFallbackToNormal,
  isWaitingOnMobileApp,
  onConfirm,
  onFallbackToNormal,
  onClose,
}) => {
  const [showTypedData, setShowTypedData] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!isOpen) return null;

  const isBusy =
    phase === 'checking_capabilities' ||
    phase === 'quoting' ||
    phase === 'waiting_for_signature' ||
    phase === 'signed' ||
    phase === 'submitted';

  const isPermitStep = Boolean(signingRequest?.metadata?.permitStep);
  const hasPermitMode =
    signingRequest?.metadata?.permitMode === 'eip2612' ||
    signingRequest?.metadata?.permitMode === 'permit2';
  const providerLabel = getProviderLabel(quote, signingRequest);
  const currentStep = getStepIndex(phase, isPermitStep);
  const steps = hasPermitMode
    ? ['Quote', 'Permit', 'Order', 'Done']
    : ['Check', 'Sign', 'Submit', 'Done'];

  const handleCopy = (label: string, value: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(label);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-5 pb-6 sm:pb-5 text-[var(--color-text-primary)] shadow-2xl max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--color-border-dark)] sm:hidden" />

        <div className="flex items-center justify-between pb-3.5 border-b border-[var(--color-border)]">
          <div>
            <h3 className="text-base font-bold leading-tight">Confirm Swap</h3>
            <p className="text-[11px] text-[var(--color-text-secondary)] mt-0.5">{providerLabel}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {phase !== 'failed' && (
          <div className="mt-4 flex items-center justify-between gap-1.5">
            {steps.map((label, idx) => {
              const isDone = currentStep > idx || phase === 'confirmed';
              const isActive = currentStep === idx && phase !== 'confirmed';
              return (
                <div key={label} className="flex-1">
                  <div
                    className={`h-1 rounded-full transition-colors ${
                      isDone
                        ? 'bg-[var(--color-text-primary)]'
                        : isActive
                          ? 'bg-[var(--color-brand-primary)]'
                          : 'bg-[var(--color-bg-tertiary)]'
                    }`}
                  />
                  <p
                    className={`mt-1.5 text-[10px] font-semibold text-center ${
                      isDone || isActive
                        ? 'text-[var(--color-text-primary)]'
                        : 'text-[var(--color-text-muted)]'
                    }`}
                  >
                    {label}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3.5 py-3">
          {isBusy && (
            <Loader2 className="w-4 h-4 animate-spin text-[var(--color-text-primary)] shrink-0" />
          )}
          <div className="min-w-0">
            <p className="text-xs font-semibold">{PHASE_LABELS[phase]}</p>
            {isWaitingOnMobileApp && (
              <p className="text-[11px] text-[var(--color-text-secondary)] mt-0.5">
                Approve the request in your wallet app.
              </p>
            )}
          </div>
        </div>

        {quote && (phase === 'ready' || phase === 'waiting_for_signature') && (
          <div className="mt-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-primary)] divide-y divide-[var(--color-border)] text-xs">
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
              <span className="text-[var(--color-text-secondary)]">Estimated Gas Fee</span>
              <span className="font-semibold text-[var(--color-text-primary)] text-right">
                {quote.feeDisplay}
              </span>
            </div>
            {quote.providerId === 'pimlico_7702' && quote.estimatedBuyAmountRaw && (
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                <span className="text-[var(--color-text-secondary)]">Estimated Received</span>
                <span className="font-semibold font-mono text-[var(--color-text-primary)]">
                  {(() => {
                    try {
                      const val = Number(
                        formatUnits(BigInt(quote.estimatedBuyAmountRaw), quote.buyToken.decimals)
                      );
                      return `${val.toFixed(Math.min(6, quote.buyToken.decimals)).replace(/\.?0+$/, '')} ${quote.buyToken.symbol}`;
                    } catch {
                      return `${quote.estimatedBuyAmountRaw} ${quote.buyToken.symbol}`;
                    }
                  })()}
                </span>
              </div>
            )}
          </div>
        )}

        {signingRequest && (phase === 'ready' || phase === 'waiting_for_signature') && (
          <div className="mt-3 space-y-2.5">
            <p className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed px-0.5">
              {signingRequest.noticeDescription}
            </p>

            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-primary)] divide-y divide-[var(--color-border)] text-xs overflow-hidden">
              {signingRequest.readablePreview.map(item => (
                <div
                  key={item.label}
                  className="flex items-center justify-between gap-2 px-3.5 py-2"
                >
                  <span className="text-[var(--color-text-secondary)]">{item.label}</span>
                  <span className="font-mono text-[var(--color-text-primary)] text-right truncate max-w-[200px]">
                    {item.value}
                  </span>
                </div>
              ))}
            </div>

            {signingRequest.typedData && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowTypedData(!showTypedData)}
                  className="flex items-center gap-1 text-[11px] font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] transition-colors"
                >
                  {showTypedData ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  {showTypedData ? 'Hide payload' : 'View payload'}
                </button>
                {showTypedData && (
                  <pre className="mt-2 max-h-36 overflow-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-primary)] p-2.5 text-[10px] text-[var(--color-text-secondary)]">
                    {JSON.stringify(signingRequest.typedData, null, 2)}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}

        {phase === 'confirmed' && statusResult && (
          <div className="mt-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-primary)] divide-y divide-[var(--color-border)] text-xs">
            {[
              { label: 'Tx Hash', value: statusResult.txHash },
              { label: 'Order Hash', value: statusResult.orderHash },
              { label: 'UserOp Hash', value: statusResult.userOpHash },
            ]
              .filter(entry => Boolean(entry.value))
              .map(entry => (
                <div
                  key={entry.label}
                  className="flex items-center justify-between gap-2 px-3.5 py-2.5"
                >
                  <span className="text-[var(--color-text-secondary)] shrink-0">{entry.label}</span>
                  <button
                    type="button"
                    onClick={() => handleCopy(entry.label, entry.value!)}
                    className="inline-flex items-center gap-1.5 font-mono text-[var(--color-text-primary)] truncate"
                  >
                    <span className="truncate max-w-[180px]">{entry.value}</span>
                    {copiedKey === entry.label ? (
                      <Check className="w-3 h-3 shrink-0" />
                    ) : (
                      <Copy className="w-3 h-3 shrink-0 text-[var(--color-text-muted)]" />
                    )}
                  </button>
                </div>
              ))}
          </div>
        )}

        {error && (
          <div className="mt-3 max-h-32 overflow-y-auto break-words rounded-xl border border-[var(--color-danger)]/30 bg-[var(--color-danger-bg)] p-3 text-xs text-[var(--color-danger)]">
            {error}
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2">
          {phase === 'ready' && quote && (
            <button
              type="button"
              onClick={onConfirm}
              className="w-full rounded-xl bg-[var(--color-text-primary)] py-2.5 text-sm font-bold text-[var(--color-bg-secondary)] hover:opacity-90 active:scale-[0.99] transition-all"
            >
              {isPermitStep ? 'Sign Permit' : 'Confirm & Sign'}
            </button>
          )}

          {phase === 'failed' && shouldFallbackToNormal && (
            <button
              type="button"
              onClick={onFallbackToNormal}
              className="w-full rounded-xl bg-[var(--color-text-primary)] py-2.5 text-sm font-bold text-[var(--color-bg-secondary)] hover:opacity-90 transition-all"
            >
              Use Standard Swap
            </button>
          )}

          {(phase === 'confirmed' || phase === 'failed') && (
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-primary)] py-2.5 text-sm font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition-colors"
            >
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
