import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  ShieldCheck,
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
  idle: 'Preparing...',
  checking_capabilities: 'Checking wallet gasless support...',
  quoting: 'Fetching gasless quote...',
  ready: 'Ready to sign',
  waiting_for_signature: 'Waiting for signature in your wallet...',
  signed: 'Signed! Submitting gasless transaction...',
  submitted: 'Submitted! Waiting for confirmation...',
  confirmed: 'Gasless transaction confirmed!',
  failed: 'Gasless transaction could not complete',
};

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

  if (!isOpen) return null;

  const isBusy =
    phase === 'checking_capabilities' ||
    phase === 'quoting' ||
    phase === 'waiting_for_signature' ||
    phase === 'signed' ||
    phase === 'submitted';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#12141a] p-5 text-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Zap className="w-5 h-5 text-green-400" />
            <h3 className="text-base font-bold">Gasless Execution</h3>
            {quote && (
              <span className="rounded-full bg-green-500/15 border border-green-500/30 px-2 py-0.5 text-[10px] font-bold text-green-400">
                {quote.providerId === 'pimlico_7702'
                  ? 'Pimlico 7702'
                  : quote.providerId === 'oneinch_fusion_plus'
                    ? '1inch Fusion+'
                    : '1inch Fusion'}
              </span>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-white/60 hover:text-white hover:bg-white/10"
            aria-label="Close gasless modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Status Banner */}
        <div className="mt-4 flex items-center gap-3 rounded-xl bg-white/5 p-3">
          {isBusy && <Loader2 className="w-5 h-5 animate-spin text-green-400 shrink-0" />}
          {phase === 'confirmed' && <CheckCircle2 className="w-5 h-5 text-green-400 shrink-0" />}
          {phase === 'failed' && <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />}
          {phase === 'ready' && <ShieldCheck className="w-5 h-5 text-green-400 shrink-0" />}
          <div className="text-sm">
            <p className="font-semibold">{PHASE_LABELS[phase]}</p>
            {isWaitingOnMobileApp && (
              <p className="text-xs text-white/60 mt-0.5">
                Approve the request in your mobile wallet app, then return here.
              </p>
            )}
          </div>
        </div>

        {/* Signing Notice & Readable Preview */}
        {signingRequest && (phase === 'ready' || phase === 'waiting_for_signature') && (
          <div className="mt-4 space-y-3">
            <div className="rounded-xl border border-green-500/20 bg-green-500/10 p-3">
              <p className="text-xs font-bold uppercase tracking-wider text-green-400">
                {signingRequest.noticeTitle}
              </p>
              <p className="text-xs text-white/80 mt-1">{signingRequest.noticeDescription}</p>
            </div>

            <div className="rounded-xl bg-white/5 p-3 space-y-2 text-xs">
              {signingRequest.readablePreview.map(item => (
                <div key={item.label} className="flex items-center justify-between gap-2">
                  <span className="text-white/60">{item.label}</span>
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
                  className="flex items-center gap-1 text-xs text-white/60 hover:text-white"
                >
                  {showTypedData ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  {showTypedData ? 'Hide typed data' : 'Inspect typed data'}
                </button>
                {showTypedData && (
                  <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-black/50 p-2 text-[10px] text-white/70">
                    {JSON.stringify(signingRequest.typedData, null, 2)}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}

        {/* Confirmed Details */}
        {phase === 'confirmed' && statusResult && (
          <div className="mt-4 rounded-xl bg-green-500/10 border border-green-500/20 p-3 text-xs space-y-1">
            {statusResult.txHash && (
              <p className="break-all">
                <span className="text-white/60">Tx Hash: </span>
                <span className="font-mono">{statusResult.txHash}</span>
              </p>
            )}
            {statusResult.orderHash && (
              <p className="break-all">
                <span className="text-white/60">Order Hash: </span>
                <span className="font-mono">{statusResult.orderHash}</span>
              </p>
            )}
            {statusResult.userOpHash && (
              <p className="break-all">
                <span className="text-white/60">UserOp Hash: </span>
                <span className="font-mono">{statusResult.userOpHash}</span>
              </p>
            )}
          </div>
        )}

        {/* Error & Fallback */}
        {error && (
          <div className="mt-4 max-h-36 overflow-y-auto break-all rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-200">
            {error}
          </div>
        )}

        {/* Actions */}
        <div className="mt-5 flex flex-col gap-2">
          {phase === 'ready' && quote && (
            <button
              type="button"
              onClick={onConfirm}
              className="w-full rounded-xl bg-green-500 py-3 text-sm font-bold text-black hover:bg-green-400 transition-colors"
            >
              Confirm & Sign Gasless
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
              className="w-full rounded-xl bg-white/10 py-2.5 text-sm font-semibold text-white hover:bg-white/20 transition-colors"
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
