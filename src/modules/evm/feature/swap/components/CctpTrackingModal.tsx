import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  X,
  Zap,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import type { CctpRecoveryState } from '../../../../../service/cctpRecoveryService';
import type { CctpBridgeTransfer } from '../../../../../service/evmToStellarCctpService';
import { type CctpStatusMeta, type CctpTimelineStep, getCctpStatusMeta } from './cctpStatusMeta';

const STELLAR_LOGO =
  'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/stellar/info/logo.png';
const USDC_LOGO =
  'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48/logo.png';

export interface CctpTransferDetailsProps {
  transfer: CctpBridgeTransfer;
  status: string;
  evmChainName: string;
  evmChainLogo?: string;
  evmExplorerUrl: string;
  stellarExplorerBase: string;
  stellarAddress?: string;
  steps?: CctpTimelineStep[];
  loading?: boolean;
  isSigning?: boolean;
  message?: string | null;
  error?: string | null;
  recovery?: CctpRecoveryState | null;
  onClose?: () => void;
  onRefresh?: () => void;
  onRetrySignature?: () => void;
  onManualSubmitTxHash?: (hash: string) => Promise<void>;
  onCheckClaim?: () => void;
  onReattest?: () => void;
  onExecuteManualClaim?: () => Promise<void> | void;
  onStartNew?: () => void;
  onCancelTransfer?: () => void;
  onOpenInBridge?: () => void;
}

export interface CctpTrackingModalProps extends CctpTransferDetailsProps {
  isOpen: boolean;
  onClose: () => void;
}

// Ref-counted body scroll lock that preserves scroll position across iOS/Android/desktop
let scrollLockCount = 0;
let savedScrollY = 0;
let savedBodyStyles: Partial<CSSStyleDeclaration> = {};

function lockBodyScroll(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (scrollLockCount === 0) {
    savedScrollY = window.scrollY || window.pageYOffset || 0;
    const body = document.body;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;

    savedBodyStyles = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overflow: body.style.overflow,
      paddingRight: body.style.paddingRight,
    };

    body.style.position = 'fixed';
    body.style.top = `-${savedScrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      body.style.paddingRight = `${scrollbarWidth}px`;
    }
  }
  scrollLockCount += 1;
}

function unlockBodyScroll(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  scrollLockCount = Math.max(0, scrollLockCount - 1);
  if (scrollLockCount === 0) {
    const body = document.body;
    body.style.position = savedBodyStyles.position ?? '';
    body.style.top = savedBodyStyles.top ?? '';
    body.style.left = savedBodyStyles.left ?? '';
    body.style.right = savedBodyStyles.right ?? '';
    body.style.width = savedBodyStyles.width ?? '';
    body.style.overflow = savedBodyStyles.overflow ?? '';
    body.style.paddingRight = savedBodyStyles.paddingRight ?? '';
    window.scrollTo({ top: savedScrollY, behavior: 'auto' });
  }
}

const STATUS_DOT: Record<CctpStatusMeta['tone'], string> = {
  emerald: 'bg-emerald-400',
  amber: 'bg-amber-400',
  red: 'bg-rose-400',
  brand: 'bg-brand',
  muted: 'bg-muted/60',
};

const STATUS_TEXT: Record<CctpStatusMeta['tone'], string> = {
  emerald: 'text-emerald-400/90',
  amber: 'text-amber-400',
  red: 'text-rose-400',
  brand: 'text-brand',
  muted: 'text-muted',
};

const ElapsedTimer: React.FC<{ startTime: number }> = ({ startTime }) => {
  const [elapsedSec, setElapsedSec] = useState(() =>
    Math.max(0, Math.floor((Date.now() - startTime) / 1000))
  );

  useEffect(() => {
    setElapsedSec(Math.max(0, Math.floor((Date.now() - startTime) / 1000)));
    const timer = window.setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - startTime) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [startTime]);

  const mins = Math.floor(elapsedSec / 60);
  const secs = elapsedSec % 60;
  return (
    <span className="inline-flex items-center gap-1 tabular-nums text-[11px] text-muted font-medium">
      <Clock size={11} className="shrink-0 opacity-70" />
      <span>
        {mins}:{secs.toString().padStart(2, '0')}
      </span>
    </span>
  );
};

function buildDefaultSteps(params: {
  transfer: CctpBridgeTransfer;
  status: string;
  evmChainName: string;
  evmExplorerUrl: string;
  stellarExplorerBase: string;
  stellarAddress?: string;
  error?: string | null;
  onRetrySignature?: () => void;
}): CctpTimelineStep[] {
  const {
    transfer,
    status,
    evmChainName,
    evmExplorerUrl,
    stellarExplorerBase,
    stellarAddress,
    error,
    onRetrySignature,
  } = params;

  const isEvmSource = transfer.direction !== 'STELLAR_TO_EVM';
  const terminalState: 'failed' | 'cancelled' | null =
    status === 'FAILED' ? 'failed' : status === 'CANCELLED' ? 'cancelled' : null;
  const errLower = (error || transfer.error || '').toLowerCase();
  const isApprovalError =
    errLower.includes('approv') || transfer.signingRequest?.purpose === 'APPROVAL';

  const shortStellar = stellarAddress
    ? `${stellarAddress.slice(0, 6)}...${stellarAddress.slice(-4)}`
    : transfer.stellarAddress
      ? `${transfer.stellarAddress.slice(0, 6)}...${transfer.stellarAddress.slice(-4)}`
      : 'Stellar';

  if (isEvmSource) {
    const isApproveDone = Boolean(
      transfer.approvalTxHash ||
      transfer.sourceTxHash ||
      transfer.attestation ||
      [
        'BRIDGE_SIGNATURE_REQUIRED',
        'SOURCE_PENDING',
        'ATTESTATION_PENDING',
        'STELLAR_SIGNATURE_REQUIRED',
        'DESTINATION_PENDING',
        'COMPLETED',
      ].includes(status)
    );
    const isApproveAction = status === 'APPROVAL_SIGNATURE_REQUIRED' && !transfer.approvalTxHash;
    const isApprovePending = status === 'APPROVAL_PENDING';
    const isStep1Terminal = Boolean(
      terminalState &&
      !isApproveDone &&
      !transfer.sourceTxHash &&
      (isApprovalError || !transfer.approvalTxHash)
    );
    const step1Status: CctpTimelineStep['status'] = isApproveDone
      ? 'completed'
      : isStep1Terminal && terminalState
        ? terminalState
        : isApproveAction || isApprovePending
          ? 'active'
          : 'pending';

    const isDepositDone = Boolean(
      transfer.attestation ||
      [
        'ATTESTATION_PENDING',
        'STELLAR_SIGNATURE_REQUIRED',
        'DESTINATION_PENDING',
        'COMPLETED',
      ].includes(status) ||
      (Boolean(transfer.sourceTxHash) && !terminalState)
    );
    const isDepositAction = status === 'BRIDGE_SIGNATURE_REQUIRED' && !transfer.sourceTxHash;
    const isDepositPending =
      Boolean(transfer.sourceTxHash && !transfer.attestation && status === 'SOURCE_PENDING') ||
      (status === 'BRIDGE_SIGNATURE_REQUIRED' && Boolean(transfer.sourceTxHash));
    const isStep2Terminal = Boolean(
      terminalState &&
      !isStep1Terminal &&
      !transfer.attestation &&
      !transfer.destinationTxHash &&
      (!transfer.sourceTxHash ||
        errLower.includes('revert') ||
        errLower.includes('deposit') ||
        errLower.includes('burn'))
    );
    const step2Status: CctpTimelineStep['status'] =
      isDepositDone || (Boolean(transfer.sourceTxHash) && !isStep2Terminal && terminalState)
        ? 'completed'
        : isStep2Terminal && terminalState
          ? terminalState
          : isDepositAction || isDepositPending || Boolean(transfer.sourceTxHash)
            ? 'active'
            : 'pending';

    const isAttestDone = Boolean(
      transfer.attestation ||
      ['STELLAR_SIGNATURE_REQUIRED', 'DESTINATION_PENDING', 'COMPLETED'].includes(status)
    );
    const isAttestPending =
      !isAttestDone &&
      !terminalState &&
      (status === 'ATTESTATION_PENDING' ||
        (Boolean(transfer.sourceTxHash) && !transfer.attestation));
    const isStep3Terminal = Boolean(
      terminalState && !isStep1Terminal && !isStep2Terminal && !isAttestDone
    );
    const step3Status: CctpTimelineStep['status'] = isAttestDone
      ? 'completed'
      : isStep3Terminal && terminalState
        ? terminalState
        : isAttestPending
          ? 'active'
          : 'pending';

    const isMintDone = status === 'COMPLETED' || Boolean(transfer.destinationTxHash);
    const isMintAction = status === 'STELLAR_SIGNATURE_REQUIRED' && !transfer.destinationTxHash;
    const isMintPending = status === 'DESTINATION_PENDING';
    const isStep4Terminal = Boolean(terminalState && !isMintDone && isAttestDone);
    const step4Status: CctpTimelineStep['status'] = isMintDone
      ? 'completed'
      : isStep4Terminal && terminalState
        ? terminalState
        : isMintAction || isMintPending
          ? 'active'
          : 'pending';

    return [
      {
        id: 'approval',
        number: 1,
        title: 'Approve USDC',
        description: `Authorize CCTP router to spend USDC on ${evmChainName}.`,
        status: step1Status,
        statusLabel: isApproveDone
          ? 'Approved'
          : step1Status === 'failed'
            ? 'Failed'
            : step1Status === 'cancelled'
              ? 'Cancelled'
              : isApproveAction
                ? 'Sign in Wallet'
                : isApprovePending
                  ? 'Confirming'
                  : 'Pending',
        txHash: transfer.approvalTxHash,
        txUrl: transfer.approvalTxHash ? `${evmExplorerUrl}/tx/${transfer.approvalTxHash}` : null,
        requiresAction: Boolean(isApproveAction && onRetrySignature),
        actionLabel: `Approve USDC on ${evmChainName}`,
        onAction: onRetrySignature,
      },
      {
        id: 'deposit',
        number: 2,
        title: 'Burn USDC',
        description: `Deposit & burn USDC on ${evmChainName} via Circle CCTP.`,
        status: step2Status,
        statusLabel:
          step2Status === 'completed'
            ? 'Confirmed'
            : step2Status === 'failed'
              ? 'Failed'
              : step2Status === 'cancelled'
                ? 'Cancelled'
                : isDepositAction
                  ? 'Sign in Wallet'
                  : 'Confirming',
        txHash: transfer.sourceTxHash,
        txUrl: transfer.sourceTxHash ? `${evmExplorerUrl}/tx/${transfer.sourceTxHash}` : null,
        requiresAction: Boolean(isDepositAction && onRetrySignature),
        actionLabel: `Sign & Bridge on ${evmChainName}`,
        onAction: onRetrySignature,
      },
      {
        id: 'attestation',
        number: 3,
        title: 'Circle Verification',
        description: transfer.fast
          ? 'Circle Iris issues signed attestation (~1–2 min fast finality).'
          : 'Circle Iris issues signed attestation (~15–20 min standard finality).',
        status: step3Status,
        statusLabel: isAttestDone
          ? 'Verified'
          : step3Status === 'failed'
            ? 'Failed'
            : step3Status === 'cancelled'
              ? 'Cancelled'
              : isAttestPending
                ? 'Verifying'
                : 'Pending',
        extraNote: transfer.attestation
          ? `Proof: ${transfer.attestation.slice(0, 10)}...${transfer.attestation.slice(-6)}`
          : null,
      },
      {
        id: 'mint',
        number: 4,
        title: 'Mint on Stellar',
        description: `Receive native USDC in ${shortStellar}.`,
        status: step4Status,
        statusLabel: isMintDone
          ? 'Minted'
          : step4Status === 'failed'
            ? 'Failed'
            : step4Status === 'cancelled'
              ? 'Cancelled'
              : isMintAction
                ? 'Action needed'
                : isMintPending
                  ? 'Minting'
                  : 'Pending',
        txHash: transfer.destinationTxHash,
        txUrl: transfer.destinationTxHash
          ? `${stellarExplorerBase}/${transfer.destinationTxHash}`
          : null,
        requiresAction: Boolean(isMintAction && onRetrySignature),
        actionLabel: 'Sign & Mint on Stellar',
        onAction: onRetrySignature,
      },
    ];
  }

  // STELLAR_TO_EVM
  const isApproveDone = Boolean(
    transfer.approvalTxHash ||
    transfer.forwarded ||
    transfer.sourceTxHash ||
    transfer.attestation ||
    [
      'BURN_SIGNATURE_REQUIRED',
      'BRIDGE_SIGNATURE_REQUIRED',
      'SOURCE_PENDING',
      'ATTESTATION_PENDING',
      'DESTINATION_PENDING',
      'COMPLETED',
    ].includes(status)
  );
  const isApproveAction = status === 'APPROVAL_SIGNATURE_REQUIRED' && !transfer.approvalTxHash;
  const isApprovePending = status === 'APPROVAL_PENDING';
  const isStep1Terminal = Boolean(terminalState && !isApproveDone);
  const step1Status: CctpTimelineStep['status'] = isApproveDone
    ? 'completed'
    : isStep1Terminal && terminalState
      ? terminalState
      : isApproveAction || isApprovePending
        ? 'active'
        : 'pending';

  const isBurnDone = Boolean(
    transfer.attestation ||
    ['ATTESTATION_PENDING', 'MINT_SIGNATURE_REQUIRED', 'DESTINATION_PENDING', 'COMPLETED'].includes(
      status
    ) ||
    (Boolean(transfer.sourceTxHash) && !terminalState)
  );
  const isBurnAction =
    !transfer.sourceTxHash &&
    ([
      'BURN_SIGNATURE_REQUIRED',
      'BRIDGE_SIGNATURE_REQUIRED',
      'STELLAR_SIGNATURE_REQUIRED',
    ].includes(status) ||
      (status === 'APPROVAL_SIGNATURE_REQUIRED' && Boolean(transfer.approvalTxHash)));
  const isStep2Terminal = Boolean(
    terminalState &&
    !isStep1Terminal &&
    !transfer.attestation &&
    !transfer.destinationTxHash &&
    (!transfer.sourceTxHash ||
      errLower.includes('revert') ||
      errLower.includes('burn') ||
      errLower.includes('rejected'))
  );
  const step2Status: CctpTimelineStep['status'] =
    isBurnDone || (Boolean(transfer.sourceTxHash) && !isStep2Terminal && terminalState)
      ? 'completed'
      : isStep2Terminal && terminalState
        ? terminalState
        : isBurnAction || (Boolean(transfer.sourceTxHash) && !transfer.attestation)
          ? 'active'
          : 'pending';

  const isAttestDone = Boolean(
    transfer.attestation ||
    ['MINT_SIGNATURE_REQUIRED', 'DESTINATION_PENDING', 'COMPLETED'].includes(status)
  );
  const isAttestPending = !isAttestDone && !terminalState && status === 'ATTESTATION_PENDING';
  const isStep3Terminal = Boolean(
    terminalState && !isStep1Terminal && !isStep2Terminal && !isAttestDone
  );
  const step3Status: CctpTimelineStep['status'] = isAttestDone
    ? 'completed'
    : isStep3Terminal && terminalState
      ? terminalState
      : isAttestPending
        ? 'active'
        : 'pending';

  const isMintDone = status === 'COMPLETED' || Boolean(transfer.destinationTxHash);
  const isMintAction = status === 'MINT_SIGNATURE_REQUIRED' && !transfer.destinationTxHash;
  const isMintPending = status === 'DESTINATION_PENDING';
  const isStep4Terminal = Boolean(terminalState && !isMintDone && isAttestDone);
  const step4Status: CctpTimelineStep['status'] = isMintDone
    ? 'completed'
    : isStep4Terminal && terminalState
      ? terminalState
      : isMintAction || isMintPending
        ? 'active'
        : 'pending';

  return [
    {
      id: 'stellar_approval',
      number: 1,
      title: 'Approve on Stellar',
      description: 'Authorize CCTP TokenMessenger to spend USDC on Stellar.',
      status: step1Status,
      statusLabel: isApproveDone
        ? 'Approved'
        : step1Status === 'failed'
          ? 'Failed'
          : step1Status === 'cancelled'
            ? 'Cancelled'
            : isApproveAction
              ? 'Sign in Wallet'
              : 'Confirming',
      txHash: transfer.approvalTxHash,
      txUrl: transfer.approvalTxHash ? `${stellarExplorerBase}/${transfer.approvalTxHash}` : null,
      requiresAction: Boolean(isApproveAction && onRetrySignature),
      actionLabel: 'Sign Approval in Stellar Wallet',
      onAction: onRetrySignature,
    },
    {
      id: 'stellar_burn',
      number: 2,
      title: 'Burn on Stellar',
      description: 'Initiate CCTP USDC burn on Stellar.',
      status: step2Status,
      statusLabel:
        step2Status === 'completed'
          ? 'Confirmed'
          : step2Status === 'failed'
            ? 'Failed'
            : step2Status === 'cancelled'
              ? 'Cancelled'
              : isBurnAction
                ? 'Sign in Wallet'
                : 'Confirming',
      txHash: transfer.sourceTxHash,
      txUrl: transfer.sourceTxHash ? `${stellarExplorerBase}/${transfer.sourceTxHash}` : null,
      requiresAction: Boolean(isBurnAction && onRetrySignature),
      actionLabel: 'Sign & Burn on Stellar',
      onAction: onRetrySignature,
    },
    {
      id: 'attestation',
      number: 3,
      title: 'Circle Verification',
      description: 'Circle Iris issues signed burn attestation.',
      status: step3Status,
      statusLabel: isAttestDone
        ? 'Verified'
        : step3Status === 'failed'
          ? 'Failed'
          : step3Status === 'cancelled'
            ? 'Cancelled'
            : isAttestPending
              ? 'Verifying'
              : 'Pending',
      extraNote: transfer.attestation
        ? `Proof: ${transfer.attestation.slice(0, 10)}...${transfer.attestation.slice(-6)}`
        : null,
    },
    {
      id: 'evm_mint',
      number: 4,
      title: `Mint on ${evmChainName}`,
      description: `Receive native USDC on ${evmChainName}.`,
      status: step4Status,
      statusLabel: isMintDone
        ? 'Minted'
        : step4Status === 'failed'
          ? 'Failed'
          : step4Status === 'cancelled'
            ? 'Cancelled'
            : isMintAction
              ? 'Action needed'
              : isMintPending
                ? 'Minting'
                : 'Pending',
      txHash: transfer.destinationTxHash,
      txUrl: transfer.destinationTxHash
        ? `${evmExplorerUrl}/tx/${transfer.destinationTxHash}`
        : null,
      requiresAction: Boolean(isMintAction && onRetrySignature),
      actionLabel: `Sign & Mint on ${evmChainName}`,
      onAction: onRetrySignature,
    },
  ];
}

function formatShortDate(value?: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Clean, restrained CCTP transfer view shared by:
 * - History desktop right sidebar (embedded)
 * - History mobile bottom sheet (embedded)
 * - Active tracking modal (portal)
 */
export const CctpTransferDetailsView: React.FC<
  CctpTransferDetailsProps & { variant?: 'sidebar' | 'sheet' | 'modal' }
> = ({
  transfer,
  status,
  evmChainName,
  evmChainLogo,
  evmExplorerUrl,
  stellarExplorerBase,
  stellarAddress,
  steps: providedSteps,
  loading = false,
  isSigning = false,
  message,
  error,
  recovery,
  onClose,
  onRefresh,
  onRetrySignature,
  onManualSubmitTxHash,
  onCheckClaim,
  onReattest,
  onExecuteManualClaim,
  onStartNew,
  onCancelTransfer,
  onOpenInBridge,
  variant = 'sidebar',
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualHash, setManualHash] = useState('');
  const [manualSubmitting, setManualSubmitting] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const isEvmSource = transfer.direction !== 'STELLAR_TO_EVM';
  const meta = getCctpStatusMeta(status, Boolean(transfer.sourceTxHash));
  const startedAt = useMemo(() => {
    const raw = transfer.createdAt ? new Date(transfer.createdAt).getTime() : NaN;
    return Number.isFinite(raw) ? raw : Date.now();
  }, [transfer.createdAt]);

  useEffect(() => {
    setShowManualInput(false);
    setManualHash('');
    setConfirmCancel(false);
  }, [transfer.id]);

  const steps = useMemo(
    () =>
      providedSteps ??
      buildDefaultSteps({
        transfer,
        status,
        evmChainName,
        evmExplorerUrl,
        stellarExplorerBase,
        stellarAddress,
        error,
        onRetrySignature,
      }),
    [
      providedSteps,
      transfer,
      status,
      evmChainName,
      evmExplorerUrl,
      stellarExplorerBase,
      stellarAddress,
      error,
      onRetrySignature,
    ]
  );

  const handleCopy = (val: string, key: string) => {
    if (!navigator?.clipboard) return;
    navigator.clipboard.writeText(val).catch(() => undefined);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(prev => (prev === key ? null : prev)), 1800);
  };

  const fromChainLabel = isEvmSource ? evmChainName : 'Stellar';
  const toChainLabel = isEvmSource ? 'Stellar' : evmChainName;
  const fromChainLogo = isEvmSource ? evmChainLogo : STELLAR_LOGO;
  const toChainLogo = isEvmSource ? STELLAR_LOGO : evmChainLogo;

  const canSafeCancel =
    Boolean(onCancelTransfer) &&
    !meta.isTerminal &&
    !transfer.sourceTxHash &&
    !transfer.approvalTxHash;

  const activeStepWithAction = steps.find(
    s => s.status === 'active' && s.requiresAction && s.onAction
  );
  const createdLabel = formatShortDate(transfer.createdAt);
  const showFooter =
    Boolean(activeStepWithAction?.onAction) ||
    (variant === 'modal' && !meta.isTerminal) ||
    (status === 'COMPLETED' && (variant === 'modal' || Boolean(onStartNew))) ||
    status === 'CANCELLED' ||
    status === 'FAILED' ||
    Boolean(onOpenInBridge && meta.isActionRequired);

  const containerClass =
    variant === 'sidebar'
      ? 'bg-[var(--color-bg-secondary)] border border-[var(--color-border)]/70 rounded-2xl flex flex-col overflow-hidden'
      : 'flex flex-col flex-1 min-h-0 overflow-hidden';

  return (
    <div className={containerClass}>
      {/* Header */}
      <div
        className={`px-5 ${variant === 'sheet' ? 'pt-3' : 'pt-5'} pb-4 border-b border-[var(--color-border)]/40 shrink-0 space-y-4`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT[meta.tone]}`} />
            <span
              className={`text-xs font-medium tracking-tight truncate ${STATUS_TEXT[meta.tone]}`}
            >
              {meta.label}
            </span>
            {meta.isPendingWait && (
              <>
                <span className="text-[var(--color-border-dark)]">·</span>
                <ElapsedTimer startTime={startedAt} />
              </>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                aria-label="Refresh transfer status"
                title="Refresh"
                className="w-7 h-7 flex items-center justify-center rounded-lg text-muted hover:text-primary hover:bg-[var(--color-bg-tertiary)] transition-colors disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              </button>
            )}
            {onClose && variant !== 'sheet' && (
              <button
                type="button"
                onClick={onClose}
                aria-label={meta.isTerminal ? 'Close' : 'Minimize bridge tracker'}
                title={meta.isTerminal ? 'Close' : 'Minimize'}
                className="w-7 h-7 flex items-center justify-center rounded-lg text-muted hover:text-primary hover:bg-[var(--color-bg-tertiary)] transition-colors cursor-pointer"
              >
                <X size={15} />
              </button>
            )}
          </div>
        </div>

        {/* Amount & Route */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center shrink-0">
              <div className="relative w-8 h-8">
                <img
                  src={USDC_LOGO}
                  alt="USDC"
                  className="w-8 h-8 rounded-full object-cover bg-[var(--color-bg-tertiary)]"
                />
                {fromChainLogo && (
                  <img
                    src={fromChainLogo}
                    alt={fromChainLabel}
                    className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-[var(--color-bg-secondary)] bg-[var(--color-bg-secondary)] object-contain"
                  />
                )}
              </div>
              <ArrowRight size={12} className="mx-1.5 text-muted/60 shrink-0" />
              <div className="relative w-8 h-8">
                <img
                  src={USDC_LOGO}
                  alt="USDC"
                  className="w-8 h-8 rounded-full object-cover bg-[var(--color-bg-tertiary)]"
                />
                {toChainLogo && (
                  <img
                    src={toChainLogo}
                    alt={toChainLabel}
                    className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-[var(--color-bg-secondary)] bg-[var(--color-bg-secondary)] object-contain"
                  />
                )}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[17px] font-semibold text-primary leading-tight tracking-tight tabular-nums truncate">
                {transfer.amount ? `${transfer.amount} USDC` : 'USDC Bridge'}
              </div>
              <div className="text-[11.5px] text-muted truncate mt-0.5">
                {fromChainLabel} → {toChainLabel}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleCopy(transfer.id, 'id')}
            className="inline-flex items-center gap-1 text-[10.5px] font-mono text-muted hover:text-primary px-2 py-1 rounded-md bg-[var(--color-bg-tertiary)]/70 hover:bg-[var(--color-bg-tertiary)] transition-colors shrink-0 cursor-pointer"
            title="Copy Transfer ID"
          >
            <span>
              {transfer.id.slice(0, 6)}…{transfer.id.slice(-4)}
            </span>
            {copiedKey === 'id' ? (
              <Check size={11} className="text-emerald-400" />
            ) : (
              <Copy size={11} className="opacity-70" />
            )}
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div
        ref={scrollContainerRef}
        style={{ WebkitOverflowScrolling: 'touch' }}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 space-y-4"
      >
        {/* Minimal Timeline Stepper */}
        <div>
          {steps.map((step, idx) => {
            const isLast = idx === steps.length - 1;
            const isCompleted = step.status === 'completed';
            const isActive = step.status === 'active';
            const isFailed = step.status === 'failed';
            const isCancelled = step.status === 'cancelled';
            const isExpanded = isActive || isFailed || isCancelled;

            return (
              <div key={step.id} className="flex gap-3">
                {/* Rail */}
                <div className="flex flex-col items-center shrink-0 pt-0.5">
                  <div
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-semibold transition-colors ${
                      isCompleted
                        ? 'bg-[var(--color-bg-tertiary)] text-emerald-400/90'
                        : isFailed
                          ? 'bg-rose-500/15 text-rose-400'
                          : isCancelled
                            ? 'bg-amber-500/15 text-amber-400'
                            : isActive
                              ? step.requiresAction
                                ? 'bg-amber-500/15 text-amber-400'
                                : 'bg-brand/15 text-brand'
                              : 'bg-[var(--color-bg-tertiary)]/50 text-muted/50'
                    }`}
                  >
                    {isCompleted ? (
                      <Check size={11} className="stroke-[2.5]" />
                    ) : isFailed || isCancelled ? (
                      <X size={11} className="stroke-[2.5]" />
                    ) : isActive && !step.requiresAction ? (
                      <Loader2 size={11} className="animate-spin text-brand" />
                    ) : (
                      <span>{step.number}</span>
                    )}
                  </div>
                  {!isLast && (
                    <div className="w-px flex-1 min-h-[16px] my-1 bg-[var(--color-border)]/45" />
                  )}
                </div>

                {/* Content */}
                <div className={`flex-1 min-w-0 ${isLast ? 'pb-0' : 'pb-3'}`}>
                  {isExpanded ? (
                    <div
                      className={`rounded-xl p-3 border space-y-2 ${
                        isFailed
                          ? 'bg-rose-500/[0.06] border-rose-500/25'
                          : isCancelled
                            ? 'bg-amber-500/[0.06] border-amber-500/25'
                            : step.requiresAction
                              ? 'bg-[var(--color-bg-tertiary)]/80 border-amber-500/30'
                              : 'bg-[var(--color-bg-tertiary)]/60 border-[var(--color-border)]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-[12.5px] font-semibold ${
                            isFailed
                              ? 'text-rose-400'
                              : isCancelled
                                ? 'text-amber-400'
                                : 'text-primary'
                          }`}
                        >
                          {step.title}
                        </span>
                        <span
                          className={`text-[10.5px] font-medium shrink-0 ${
                            isFailed
                              ? 'text-rose-400'
                              : isCancelled
                                ? 'text-amber-400'
                                : step.requiresAction
                                  ? 'text-amber-400'
                                  : 'text-muted'
                          }`}
                        >
                          {step.statusLabel}
                        </span>
                      </div>

                      <p className="text-[11.5px] text-muted leading-relaxed">{step.description}</p>

                      {step.txHash && step.txUrl && (
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--color-border)]/35 text-[11px]">
                          <span className="font-mono text-muted truncate">
                            {step.txHash.slice(0, 8)}…{step.txHash.slice(-6)}
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleCopy(step.txHash!, `tx_${step.id}`)}
                              className="text-muted hover:text-primary cursor-pointer"
                              title="Copy hash"
                            >
                              {copiedKey === `tx_${step.id}` ? (
                                <Check size={11} className="text-emerald-400" />
                              ) : (
                                <Copy size={11} />
                              )}
                            </button>
                            <a
                              href={step.txUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-muted hover:text-primary inline-flex items-center gap-0.5 font-medium transition-colors"
                            >
                              <span>Explorer</span>
                              <ExternalLink size={10} />
                            </a>
                          </div>
                        </div>
                      )}

                      {step.requiresAction && onManualSubmitTxHash && (
                        <div className="pt-0.5">
                          {!showManualInput ? (
                            <button
                              type="button"
                              onClick={() => setShowManualInput(true)}
                              className="text-[11px] text-muted hover:text-primary underline underline-offset-2 cursor-pointer"
                            >
                              Already signed? Paste tx hash
                            </button>
                          ) : (
                            <div className="p-2.5 rounded-lg bg-[var(--color-bg-secondary)] border border-[var(--color-border)]/50 space-y-2">
                              <span className="text-[10.5px] font-medium text-muted block">
                                Transaction hash
                              </span>
                              <div className="flex gap-1.5">
                                <input
                                  type="text"
                                  value={manualHash}
                                  onChange={e => setManualHash(e.target.value)}
                                  placeholder="0x... or Stellar hash"
                                  className="flex-1 min-w-0 bg-[var(--color-bg-tertiary)] px-2.5 py-1.5 text-xs font-mono rounded-lg border border-[var(--color-border)]/50 text-primary placeholder:text-muted/40 focus:outline-none focus:border-brand"
                                />
                                <button
                                  type="button"
                                  disabled={!manualHash.trim() || manualSubmitting}
                                  onClick={async () => {
                                    if (!manualHash.trim()) return;
                                    setManualSubmitting(true);
                                    try {
                                      await onManualSubmitTxHash(manualHash.trim());
                                      setManualHash('');
                                      setShowManualInput(false);
                                    } finally {
                                      setManualSubmitting(false);
                                    }
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-brand text-white text-xs font-semibold hover:opacity-90 disabled:opacity-40 shrink-0 cursor-pointer"
                                >
                                  {manualSubmitting ? (
                                    <Loader2 size={12} className="animate-spin" />
                                  ) : (
                                    'Submit'
                                  )}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 min-h-[22px]">
                      <span
                        className={`text-[12.5px] font-medium truncate ${
                          isCompleted ? 'text-primary/90' : 'text-muted/55'
                        }`}
                      >
                        {step.title}
                      </span>
                      <div className="flex items-center gap-2 shrink-0 text-[11px]">
                        {isCompleted && step.txHash && step.txUrl ? (
                          <a
                            href={step.txUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-muted hover:text-primary transition-colors"
                            title="View transaction"
                          >
                            <span>
                              {step.txHash.slice(0, 5)}…{step.txHash.slice(-4)}
                            </span>
                            <ExternalLink size={10} className="opacity-70" />
                          </a>
                        ) : (
                          <span className={isCompleted ? 'text-muted' : 'text-muted/45'}>
                            {step.statusLabel}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Subtle Metadata Details (sidebar / completed view) */}
        {(variant !== 'modal' || meta.isTerminal) && (
          <div className="pt-3 border-t border-[var(--color-border)]/40 space-y-2 text-[11.5px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Protocol</span>
              <span className="text-primary font-medium">Circle CCTP</span>
            </div>
            {transfer.fast !== undefined && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">Finality</span>
                <span className="text-primary font-medium">
                  {transfer.fast ? 'Fast' : 'Standard'}
                </span>
              </div>
            )}
            {createdLabel && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">Initiated</span>
                <span className="text-primary font-medium tabular-nums">{createdLabel}</span>
              </div>
            )}
            {transfer.destinationTxHash && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">Mint Tx</span>
                <a
                  href={
                    isEvmSource
                      ? `${stellarExplorerBase}/${transfer.destinationTxHash}`
                      : `${evmExplorerUrl}/tx/${transfer.destinationTxHash}`
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-primary hover:underline"
                >
                  <span>
                    {transfer.destinationTxHash.slice(0, 6)}…{transfer.destinationTxHash.slice(-4)}
                  </span>
                  <ExternalLink size={10} className="opacity-70" />
                </a>
              </div>
            )}
          </div>
        )}

        {/* Live status message */}
        {message && !meta.isTerminal && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--color-bg-tertiary)]/50 text-[11.5px] text-muted">
            {(loading || isSigning || meta.isPendingWait) && (
              <Loader2 size={12} className="animate-spin text-brand shrink-0" />
            )}
            <span className="leading-snug">{message}</span>
          </div>
        )}

        {/* Error / Cancelled Notice */}
        {(status === 'FAILED' || status === 'CANCELLED') && (
          <div
            className={`rounded-xl p-3 border space-y-1.5 ${
              status === 'CANCELLED'
                ? 'bg-amber-500/[0.06] border-amber-500/20'
                : 'bg-rose-500/[0.06] border-rose-500/20'
            }`}
          >
            <div
              className={`flex items-center gap-1.5 text-xs font-medium ${
                status === 'CANCELLED' ? 'text-amber-400' : 'text-rose-400'
              }`}
            >
              <AlertCircle size={13} className="shrink-0" />
              <span>{status === 'CANCELLED' ? 'Transfer cancelled' : 'Transfer failed'}</span>
            </div>
            <p className="text-[11.5px] text-muted leading-relaxed break-words">
              {error ||
                transfer.error ||
                (status === 'CANCELLED'
                  ? 'Transaction was rejected or cancelled in your wallet.'
                  : 'An error occurred during transfer execution.')}
            </p>
          </div>
        )}

        {/* Recovery Panel (only when active on FAILED) */}
        {status === 'FAILED' && recovery && (
          <div className="rounded-xl p-3 bg-[var(--color-bg-tertiary)]/70 border border-[var(--color-border)]/50 space-y-2.5 text-xs">
            <div className="flex items-center gap-2 text-primary">
              {(recovery.phase === 'CHECKING' ||
                recovery.phase === 'REATTESTING' ||
                recovery.phase === 'CLAIMING') && (
                <Loader2 size={13} className="animate-spin text-brand shrink-0" />
              )}
              <span className="leading-snug">{recovery.humanMessage}</span>
            </div>

            {recovery.phase === 'ATTESTATION_PENDING' && onCheckClaim && (
              <button
                type="button"
                onClick={onCheckClaim}
                className="w-full py-2 rounded-lg bg-[var(--color-bg-secondary)] border border-[var(--color-border)]/60 hover:bg-[var(--color-bg-hover)] text-primary font-semibold text-xs cursor-pointer"
              >
                Re-check Attestation
              </button>
            )}

            {recovery.phase === 'EXPIRED_NEEDS_REATTEST' && onReattest && (
              <button
                type="button"
                onClick={onReattest}
                className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs cursor-pointer"
              >
                Re-attest &amp; Check
              </button>
            )}

            {(recovery.phase === 'CLAIMABLE_EVM' || recovery.phase === 'CLAIMABLE_STELLAR') &&
              onExecuteManualClaim && (
                <button
                  type="button"
                  onClick={() => void onExecuteManualClaim()}
                  className="w-full py-2 rounded-lg bg-brand hover:opacity-90 text-white font-semibold text-xs cursor-pointer"
                >
                  Claim USDC
                  {recovery.destinationChainName ? ` on ${recovery.destinationChainName}` : ''}
                </button>
              )}

            {recovery.phase === 'CLAIMED' &&
              recovery.mintTxHash &&
              recovery.destinationExplorerUrl && (
                <a
                  href={`${recovery.destinationExplorerUrl}/tx/${recovery.mintTxHash}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-primary hover:underline text-[11.5px] font-medium"
                >
                  <span>View Claim Transaction</span>
                  <ExternalLink size={11} />
                </a>
              )}
          </div>
        )}

        {/* Two-step Safe Cancel (only before any tx is broadcast) */}
        {canSafeCancel && (
          <div className="pt-1 flex justify-center">
            {!confirmCancel ? (
              <button
                type="button"
                onClick={() => setConfirmCancel(true)}
                className="text-[11px] font-medium text-muted hover:text-rose-400 transition-colors cursor-pointer"
              >
                Cancel unsigned transfer
              </button>
            ) : (
              <div className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-rose-500/[0.08] border border-rose-500/20">
                <span className="text-[11px] text-rose-300 font-medium">Cancel this transfer?</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmCancel(false)}
                    className="px-2.5 py-1 rounded-lg bg-[var(--color-bg-secondary)] text-[11px] font-semibold text-primary hover:bg-[var(--color-bg-hover)] cursor-pointer"
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmCancel(false);
                      onCancelTransfer?.();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-rose-500 text-white text-[11px] font-semibold hover:bg-rose-400 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer (shown only when an action is actually relevant) */}
      {showFooter && (
        <div className="px-5 py-3.5 border-t border-[var(--color-border)]/40 bg-[var(--color-bg-secondary)] shrink-0">
          {activeStepWithAction?.onAction ? (
            <button
              type="button"
              onClick={activeStepWithAction.onAction}
              disabled={isSigning}
              className="w-full py-2.5 px-4 rounded-xl bg-brand hover:opacity-95 active:scale-[0.99] text-white font-semibold text-[13px] disabled:opacity-50 transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              {isSigning ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>Confirming in Wallet...</span>
                </>
              ) : (
                <>
                  <Zap size={13} className="fill-current" />
                  <span>{activeStepWithAction.actionLabel}</span>
                </>
              )}
            </button>
          ) : status === 'COMPLETED' ? (
            <div className="flex gap-2">
              {variant === 'modal' && onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-[var(--color-bg-tertiary)] border border-[var(--color-border)]/60 hover:bg-[var(--color-bg-hover)] text-primary font-medium text-[13px] transition-colors cursor-pointer"
                >
                  Done
                </button>
              )}
              {onStartNew && (
                <button
                  type="button"
                  onClick={onStartNew}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-primary text-[var(--color-bg-primary)] hover:opacity-90 font-semibold text-[13px] transition-opacity cursor-pointer"
                >
                  New Bridge
                </button>
              )}
            </div>
          ) : status === 'CANCELLED' ? (
            <div className="flex gap-2">
              {onRetrySignature && (
                <button
                  type="button"
                  onClick={onRetrySignature}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-brand hover:opacity-95 text-white font-semibold text-[13px] transition-all cursor-pointer"
                >
                  Retry Signing
                </button>
              )}
              {(onStartNew || onClose) && (
                <button
                  type="button"
                  onClick={onStartNew || onClose}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-[var(--color-bg-tertiary)] border border-[var(--color-border)]/60 hover:bg-[var(--color-bg-hover)] text-primary font-medium text-[13px] transition-colors cursor-pointer"
                >
                  Dismiss
                </button>
              )}
            </div>
          ) : status === 'FAILED' ? (
            <div className="flex gap-2">
              {onCheckClaim && transfer.sourceTxHash && !transfer.destinationTxHash && (
                <button
                  type="button"
                  disabled={
                    recovery?.phase === 'CHECKING' ||
                    recovery?.phase === 'REATTESTING' ||
                    recovery?.phase === 'CLAIMING'
                  }
                  onClick={onCheckClaim}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-amber-500/15 border border-amber-500/30 hover:bg-amber-500/25 text-amber-300 font-semibold text-[13px] transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {recovery?.phase === 'CHECKING' ? 'Checking...' : 'Check & Claim'}
                </button>
              )}
              {onOpenInBridge && (
                <button
                  type="button"
                  onClick={onOpenInBridge}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-brand hover:opacity-95 text-white font-semibold text-[13px] transition-all cursor-pointer"
                >
                  Open in Bridge
                </button>
              )}
              {(onStartNew || (variant === 'modal' && onClose)) && (
                <button
                  type="button"
                  onClick={onStartNew || onClose}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-[var(--color-bg-tertiary)] border border-[var(--color-border)]/60 hover:bg-[var(--color-bg-hover)] text-primary font-medium text-[13px] transition-colors cursor-pointer"
                >
                  {onStartNew ? 'Start New' : 'Close'}
                </button>
              )}
            </div>
          ) : onOpenInBridge && meta.isActionRequired ? (
            <div className="flex gap-2">
              {variant === 'modal' && onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-[var(--color-bg-tertiary)] border border-[var(--color-border)]/60 hover:bg-[var(--color-bg-hover)] text-primary font-medium text-[13px] transition-colors cursor-pointer"
                >
                  Close
                </button>
              )}
              <button
                type="button"
                onClick={onOpenInBridge}
                className="flex-1 py-2.5 px-4 rounded-xl bg-brand hover:opacity-95 text-white font-semibold text-[13px] transition-all cursor-pointer"
              >
                Continue in Bridge
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <p className="text-[11px] text-muted leading-snug">
                Safe to close — continues tracking in History.
              </p>
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--color-bg-tertiary)] border border-[var(--color-border)]/60 hover:bg-[var(--color-bg-hover)] text-primary font-medium text-xs transition-colors shrink-0 cursor-pointer"
                >
                  Hide
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const CctpTrackingModal: React.FC<CctpTrackingModalProps> = ({
  isOpen,
  onClose,
  ...props
}) => {
  // Ref-counted body scroll lock (no iOS background scroll, no desktop scrollbar jump)
  useEffect(() => {
    if (!isOpen) return;
    lockBodyScroll();
    return () => {
      unlockBodyScroll();
    };
  }, [isOpen]);

  // Close safely on Escape (never cancels transfer)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-[70] flex flex-col justify-end sm:items-center sm:justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="CCTP Bridge Progress"
    >
      <div
        className="fixed inset-0 bg-black/65 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
      />
      <div
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        className="relative z-10 w-full sm:max-w-[420px] max-h-[88dvh] sm:max-h-[min(86dvh,700px)] bg-[var(--color-bg-secondary)] border-t sm:border border-[var(--color-border)]/70 rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden shrink-0">
          <div className="w-10 h-1 rounded-full bg-[var(--color-border-dark)]" />
        </div>

        <CctpTransferDetailsView {...props} onClose={onClose} variant="modal" />
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};

export default CctpTrackingModal;
