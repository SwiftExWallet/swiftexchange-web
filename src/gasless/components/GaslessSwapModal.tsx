import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import React, { useState } from 'react';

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
  onDevLocalSign?: (privateKey: string) => void;
  onFallbackToNormal: () => void;
  onClose: () => void;
}

const PHASE_LABELS: Record<GaslessExecutionPhase, string> = {
  idle: 'Preparing swap...',
  checking_capabilities: 'Checking wallet gasless support...',
  quoting: 'Fetching best gasless quote...',
  ready: 'Ready to confirm',
  waiting_for_signature: 'Waiting for wallet signature...',
  signed: 'Signed! Submitting to network...',
  submitted: 'Submitted! Confirming on-chain...',
  confirmed: 'Gasless swap confirmed!',
  failed: 'Gasless swap could not complete',
};

function getProviderBadge(
  quote: GaslessQuote | null,
  signingRequest: GaslessSigningRequest | null
): string {
  if (!quote) return 'Gasless';
  if (quote.providerId === 'pimlico_7702') return 'Pimlico 7702';
  if (quote.providerId === 'oneinch_fusion_plus') return '1inch Fusion+';
  const permitMode = signingRequest?.metadata?.permitMode;
  if (permitMode === 'eip2612') return 'Fusion · EIP-2612';
  if (permitMode === 'permit2') return 'Fusion · Permit2';
  return '1inch Fusion';
}

function getStepIndex(phase: GaslessExecutionPhase, isPermitStep: boolean): number {
  if (phase === 'idle' || phase === 'checking_capabilities' || phase === 'quoting') return 0;
  if (phase === 'ready') return isPermitStep ? 1 : 2;
  if (phase === 'waiting_for_signature') return isPermitStep ? 1 : 2;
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
  onDevLocalSign,
  onFallbackToNormal,
  onClose,
}) => {
  const [showTypedData, setShowTypedData] = useState(false);
  const [showDevSigner, setShowDevSigner] = useState(false);
  const [devPrivateKey, setDevPrivateKey] = useState('');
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
  const badgeText = getProviderBadge(quote, signingRequest);
  const currentStep = getStepIndex(phase, isPermitStep);

  const steps = hasPermitMode
    ? ['Quote', 'Permit', 'Order', 'Done']
    : ['Check', 'Authorize', 'Submit', 'Done'];

  const handleCopy = (label: string, value: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(label);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0e1117] p-5 text-white shadow-[0_24px_80px_rgba(0,0,0,0.65)]">
        {/* Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30">
              <Zap className="w-4 h-4 text-emerald-400 fill-emerald-400/30" />
            </div>
            <div>
              <h3 className="text-sm font-bold leading-tight">Gasless Swap</h3>
              {quote && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-400">
                  <Sparkles className="w-2.5 h-2.5" />
                  {badgeText}
                </span>
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Close gasless modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Visual Step Progress Bar */}
        {phase !== 'failed' && (
          <div className="mt-4 flex items-center justify-between px-1">
            {steps.map((label, idx) => {
              const isDone = currentStep > idx || phase === 'confirmed';
              const isActive = currentStep === idx && phase !== 'confirmed';
              return (
                <React.Fragment key={label}>
                  <div className="flex flex-col items-center gap-1">
                    <div
                      className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold transition-all ${
                        isDone
                          ? 'bg-emerald-500 text-black'
                          : isActive
                            ? 'bg-emerald-500/20 border border-emerald-400 text-emerald-300'
                            : 'bg-white/5 border border-white/10 text-white/40'
                      }`}
                    >
                      {isDone ? <Check className="w-3 h-3 stroke-[3]" /> : idx + 1}
                    </div>
                    <span
                      className={`text-[10px] font-semibold ${
                        isDone || isActive ? 'text-white/90' : 'text-white/35'
                      }`}
                    >
                      {label}
                    </span>
                  </div>
                  {idx < steps.length - 1 && (
                    <div
                      className={`mb-4 h-0.5 flex-1 mx-1.5 rounded-full transition-colors ${
                        currentStep > idx ? 'bg-emerald-500/70' : 'bg-white/10'
                      }`}
                    />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        )}

        {/* Status Banner */}
        <div
          className={`mt-4 flex items-center gap-3 rounded-xl border p-3 ${
            phase === 'failed'
              ? 'border-amber-500/25 bg-amber-500/10'
              : phase === 'confirmed'
                ? 'border-emerald-500/30 bg-emerald-500/10'
                : 'border-white/10 bg-white/[0.04]'
          }`}
        >
          {isBusy && <Loader2 className="w-5 h-5 animate-spin text-emerald-400 shrink-0" />}
          {phase === 'confirmed' && <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />}
          {phase === 'failed' && <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />}
          {phase === 'ready' && <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />}
          <div className="text-sm min-w-0">
            <p className="font-semibold leading-snug">{PHASE_LABELS[phase]}</p>
            {isWaitingOnMobileApp && (
              <p className="text-xs text-white/60 mt-0.5">
                Approve the request in your mobile wallet app, then return here.
              </p>
            )}
          </div>
        </div>

        {/* Highlighted Fee Pill (visible when quote ready) */}
        {quote && (phase === 'ready' || phase === 'waiting_for_signature') && (
          <div className="mt-3 flex items-center justify-between rounded-xl border border-emerald-500/20 bg-emerald-500/[0.07] px-3.5 py-2.5 text-xs">
            <span className="text-white/70 font-medium">Estimated Gas Fee</span>
            <span className="font-bold text-emerald-400">{quote.feeDisplay}</span>
          </div>
        )}

        {/* Signing Notice & Readable Preview */}
        {signingRequest && (phase === 'ready' || phase === 'waiting_for_signature') && (
          <div className="mt-3 space-y-3">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                {signingRequest.noticeTitle}
              </p>
              <p className="text-xs text-white/70 mt-1 leading-relaxed">
                {signingRequest.noticeDescription}
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.03] divide-y divide-white/5 text-xs overflow-hidden">
              {signingRequest.readablePreview.map(item => (
                <div key={item.label} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="text-white/55">{item.label}</span>
                  <span className="font-mono text-white text-right truncate max-w-[220px]">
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
                  className="flex items-center gap-1.5 text-[11px] font-medium text-white/50 hover:text-white transition-colors"
                >
                  {showTypedData ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  {showTypedData ? 'Hide signature payload' : 'Inspect signature payload'}
                </button>
                {showTypedData && (
                  <pre className="mt-2 max-h-40 overflow-auto rounded-xl border border-white/10 bg-black/60 p-2.5 text-[10px] text-white/70">
                    {JSON.stringify(signingRequest.typedData, null, 2)}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}

        {/* Confirmed Details */}
        {phase === 'confirmed' && statusResult && (
          <div className="mt-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3 text-xs space-y-2">
            {[
              { label: 'Tx Hash', value: statusResult.txHash },
              { label: 'Order Hash', value: statusResult.orderHash },
              { label: 'UserOp Hash', value: statusResult.userOpHash },
            ]
              .filter(entry => Boolean(entry.value))
              .map(entry => (
                <div key={entry.label} className="flex items-center justify-between gap-2">
                  <span className="text-white/60 shrink-0">{entry.label}</span>
                  <button
                    type="button"
                    onClick={() => handleCopy(entry.label, entry.value!)}
                    className="inline-flex items-center gap-1.5 font-mono text-emerald-300 hover:text-emerald-200 truncate"
                    title="Copy hash"
                  >
                    <span className="truncate max-w-[200px]">{entry.value}</span>
                    {copiedKey === entry.label ? (
                      <Check className="w-3 h-3 shrink-0" />
                    ) : (
                      <Copy className="w-3 h-3 shrink-0" />
                    )}
                  </button>
                </div>
              ))}
          </div>
        )}

        {/* Error Box */}
        {error && (
          <div className="mt-4 max-h-36 overflow-y-auto break-all rounded-xl border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-200">
            {error}
          </div>
        )}

        {/* Actions */}
        <div className="mt-5 flex flex-col gap-2">
          {phase === 'ready' && quote && (
            <button
              type="button"
              onClick={onConfirm}
              className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-black hover:bg-emerald-400 active:scale-[0.99] transition-all shadow-lg shadow-emerald-500/20"
            >
              {isPermitStep ? 'Sign Permit & Continue (0 gas)' : 'Confirm & Sign Gasless'}
            </button>
          )}

          {phase === 'failed' && shouldFallbackToNormal && (
            <button
              type="button"
              onClick={onFallbackToNormal}
              className="w-full rounded-xl bg-white text-black py-3 text-sm font-bold hover:bg-white/90 transition-colors"
            >
              Switch to Normal Swap
            </button>
          )}

          {(phase === 'confirmed' || phase === 'failed') && (
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-xl bg-white/10 py-2.5 text-sm font-semibold text-white hover:bg-white/15 transition-colors"
            >
              Close
            </button>
          )}
        </div>

        {/* DEV-ONLY Local Test Signer (stripped in production builds) */}
        {import.meta.env.DEV && onDevLocalSign && (phase === 'ready' || phase === 'failed') && (
          <div className="mt-4 border-t border-white/10 pt-3">
            <button
              type="button"
              onClick={() => setShowDevSigner(!showDevSigner)}
              className="flex items-center justify-between w-full text-[11px] font-semibold text-amber-400/90 hover:text-amber-300"
            >
              <span>DEV ONLY: Test Sign with Local Private Key</span>
              {showDevSigner ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
            {showDevSigner && (
              <div className="mt-2 space-y-2 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3">
                <p className="text-[10px] text-amber-200/80">
                  Memory-only for local testing when WalletConnect lacks EIP-7702. Never saved or
                  logged.
                </p>
                <input
                  type="password"
                  autoComplete="off"
                  value={devPrivateKey}
                  onChange={e => setDevPrivateKey(e.target.value)}
                  placeholder="Paste test private key (64 hex chars)"
                  className="w-full rounded-lg border border-white/10 bg-black/50 px-2.5 py-2 text-xs text-white placeholder:text-white/30 focus:outline-none focus:border-amber-400/50"
                />
                <button
                  type="button"
                  disabled={!devPrivateKey.trim()}
                  onClick={() => {
                    const key = devPrivateKey;
                    setDevPrivateKey('');
                    setShowDevSigner(false);
                    onDevLocalSign(key);
                  }}
                  className="w-full rounded-lg bg-amber-500 py-2 text-xs font-bold text-black hover:bg-amber-400 disabled:opacity-40 transition-colors"
                >
                  Test Sign & Execute (Dev)
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
