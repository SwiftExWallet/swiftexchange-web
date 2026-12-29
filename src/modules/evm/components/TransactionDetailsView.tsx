import {
  ArrowDown,
  ArrowDownLeft,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { type LocalTransactionWithStatus } from '../hook/useLocalTransactions';
import { type TransactionItem } from '../service/EvmTransactionService';
import {
  type FusionOrderStatusResponse,
  getFusionOrderStatus,
} from '../service/evmTransactionStatusService';
import {
  getAssetByAddress,
  getChainLogoUrl,
  getChainName,
  getExplorerUrl,
  getGlobalAssetMetadata,
  isStellarChainId,
} from '../utils/Chainregistry';
import { formatAssetName, formatTxAmount, getDisplayAmountWithSign } from '../utils/formatAmount';

interface TransactionDetailsViewProps {
  transaction: TransactionItem | LocalTransactionWithStatus;
  chainId: number | string;
  incoming?: boolean;
  isSelf?: boolean;
  onRefresh?: () => void;
  backendStatus?: any;
  onClose?: () => void;
  embedded?: boolean;
}

const formatCompactNumber = (raw: string | number | undefined | null): string => {
  if (raw === null || raw === undefined || raw === '') return '—';
  const str = String(raw).trim();
  const num = Number(str);
  if (!Number.isFinite(num)) return str;
  if (num !== 0 && Math.abs(num) < 0.000001) return '<0.000001';
  if (str.includes('.') && str.split('.')[1].length > 6) {
    return num.toFixed(6).replace(/\.?0+$/, '');
  }
  return str;
};

const TransactionDetailsView: React.FC<TransactionDetailsViewProps> = ({
  transaction,
  chainId,
  incoming = false,
  isSelf = false,
  onRefresh,
  backendStatus,
  onClose,
  embedded = false,
}) => {
  const { t } = useTranslation('trading');
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [fusionDetails, setFusionDetails] = useState<FusionOrderStatusResponse | null>(null);

  const chainSymbol = getChainName(chainId);
  const logoUrl = getChainLogoUrl(chainId);

  const handleCopy = (text: string, field: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const txProvider = (transaction as any).provider;
  const isFusion = txProvider === 'ONEINCH_FUSION' || txProvider === 'ONEINCH_FUSION_PLUS';
  const isNearIntent = txProvider === 'NEARINTENT';
  const isLocal = 'type' in transaction;
  const isBackendOrder = (transaction as any).isBackendOrder;

  const rawStatus =
    isFusion && fusionDetails?.status
      ? fusionDetails.status
      : backendStatus?.status ||
        (transaction as any).rawStatus ||
        (isLocal ? (transaction as LocalTransactionWithStatus).status : 'success');

  const getStatusType = (s: string | undefined): 'success' | 'failed' | 'pending' => {
    if (!s) return 'pending';
    const lower = s.toLowerCase();
    if (
      lower === 'completed' ||
      lower === 'executed' ||
      lower === 'success' ||
      lower === 'filled'
    ) {
      return 'success';
    }
    if (
      lower === 'failed' ||
      lower === 'cancelled' ||
      lower === 'expired' ||
      lower === 'invalid' ||
      lower === 'refunded'
    ) {
      return 'failed';
    }
    return 'pending';
  };
  const status = getStatusType(rawStatus);
  const type = isLocal ? (transaction as LocalTransactionWithStatus).type : 'transaction';
  const description = isLocal ? (transaction as LocalTransactionWithStatus).description : null;

  const cleanLabel = (desc: string | null | undefined, defaultType: string) => {
    if (!desc) return `${defaultType.charAt(0).toUpperCase() + defaultType.slice(1)}`;
    return desc.replace(/\s*\(Step \d+\/\d+\)/i, '').replace(/\s*for Swap/i, '');
  };

  const displayType = isLocal ? (description ? cleanLabel(description, type) : type) : type;
  const txHash = transaction.hash;
  const fromChainSymbol = (transaction as any).fromChainSymbol;

  useEffect(() => {
    if (!isFusion || !txHash) return;
    let cancelled = false;
    const chain = fromChainSymbol || getChainName(chainId) || 'ETH';
    getFusionOrderStatus(chain, txHash, txProvider)
      .then(res => {
        if (!cancelled) setFusionDetails(res);
      })
      .catch(err => {
        if (!cancelled) console.error('Failed to load Fusion order details:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [isFusion, txHash, fromChainSymbol, chainId, txProvider]);

  let displayHash = transaction.hash;
  let showExplorerLink = true;

  if (isFusion) {
    if (fusionDetails?.fills && fusionDetails.fills.length > 0) {
      displayHash = fusionDetails.fills[0].txHash;
    } else {
      showExplorerLink = false;
    }
  }

  const explorerChainId =
    isStellarChainId(chainId) && (transaction as LocalTransactionWithStatus).network === 'testnet'
      ? 'TESTNET'
      : chainId;
  const explorerLinkUrl = isNearIntent
    ? `https://explorer.near-intents.org/transactions/${transaction.hash}`
    : getExplorerUrl(explorerChainId, 'tx', displayHash);
  const timestamp = isLocal
    ? (transaction as LocalTransactionWithStatus).timestamp
    : (transaction as TransactionItem).metadata?.blockTimestamp
      ? new Date((transaction as TransactionItem).metadata.blockTimestamp).getTime()
      : null;
  const destinationHash =
    backendStatus?.destinationHash ||
    (isLocal ? (transaction as LocalTransactionWithStatus).destinationHash : null);

  const getTransactionAssetSymbol = (txItem: any): string => {
    if (txItem.isBackendOrder) return txItem.fromToken || '';
    const desc = txItem.description || '';
    const swapMatch = desc.match(/Swap\s+(?:[\d.]+\s+)?([A-Za-z0-9]+)/i);
    if (swapMatch) return swapMatch[1];
    const approveMatch = desc.match(/Approve\s+([A-Za-z0-9]+)/i);
    if (approveMatch) return approveMatch[1];
    const sendMatch = desc.match(/(?:Send|Transfer|Bridge)\s+(?:[\d.]+\s+)?([A-Za-z0-9]+)/i);
    if (sendMatch) return sendMatch[1];
    return '';
  };

  let assetLogo: string | undefined;
  let assetSymbol = '';
  if (!isLocal) {
    const tx = transaction as TransactionItem;
    assetSymbol = formatAssetName(tx);
    if (tx.asset) assetLogo = getGlobalAssetMetadata(tx.asset)?.logoURI;
    if (!assetLogo && tx.rawContract?.address) {
      assetLogo = getAssetByAddress(chainId, tx.rawContract.address)?.logoURI;
    }
  } else {
    assetSymbol = getTransactionAssetSymbol(transaction);
    if (assetSymbol) assetLogo = getGlobalAssetMetadata(assetSymbol)?.logoURI;
  }

  const getStatusBadge = () => {
    const rawLower = (rawStatus || '').toLowerCase();
    const labelMap: Record<string, string> = {
      pending: t('transactions.statusPending'),
      success: t('transactions.statusSuccess'),
      failed: t('transactions.statusFailed'),
      expired: t('transactions.statusExpired'),
      executed: t('transactions.statusExecuted'),
      completed: t('transactions.statusCompleted'),
      cancelled: t('transactions.statusCancelled'),
      refunded: t('transactions.statusRefunded'),
    };
    const displayLabel = labelMap[rawLower] || labelMap[status] || status;

    if (status === 'pending') {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/10 text-amber-400 inline-flex items-center gap-1.5">
          <Loader2 size={11} className="animate-spin" /> {displayLabel}
        </span>
      );
    }
    if (status === 'success') {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 inline-flex items-center gap-1">
          <Check size={11} /> {displayLabel}
        </span>
      );
    }
    if (rawLower === 'expired' || rawLower === 'refunded') {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/10 text-amber-400 inline-flex items-center gap-1">
          {displayLabel}
        </span>
      );
    }
    return (
      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/10 text-rose-400 inline-flex items-center gap-1">
        {displayLabel}
      </span>
    );
  };

  const amountIn = (transaction as any).amountIn;
  const amount = isBackendOrder
    ? `-${formatCompactNumber(amountIn)}`
    : isLocal
      ? '—'
      : getDisplayAmountWithSign(formatTxAmount(transaction as TransactionItem), incoming, isSelf);
  const assetName = isBackendOrder
    ? (transaction as any).fromToken || ''
    : isLocal
      ? ''
      : formatAssetName(transaction as TransactionItem);

  const wrapperClasses = embedded
    ? 'flex flex-col bg-transparent'
    : 'flex flex-col h-full bg-[var(--color-bg-secondary)] rounded-2xl overflow-hidden border border-[var(--color-border)]/70';

  return (
    <div className={wrapperClasses}>
      {/* Compact Hero */}
      <div className="px-5 py-5 flex flex-col items-center justify-center border-b border-[var(--color-border)]/50 relative">
        {((isLocal && onRefresh) || onClose) && (
          <div className="absolute top-3.5 right-3.5 flex items-center gap-1.5">
            {isLocal && onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                aria-label="Refresh status"
                title="Refresh Status"
                className="w-8 h-8 flex items-center justify-center rounded-lg text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition-colors cursor-pointer"
              >
                <RefreshCw size={15} className={status === 'pending' ? 'animate-spin' : ''} />
              </button>
            )}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close details"
                title="Close Details"
                className="w-8 h-8 flex items-center justify-center rounded-lg text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            )}
          </div>
        )}

        <div className="relative w-12 h-12 mb-3">
          <div
            className={`w-12 h-12 rounded-full flex items-center justify-center border border-[var(--color-border)]/70 overflow-hidden bg-[var(--color-bg-tertiary)] ${
              type === 'approval' ? 'bg-blue-500/10 border-blue-500/25' : ''
            }`}
          >
            {type === 'approval' ? (
              <ShieldCheck className="w-6 h-6 text-blue-400" />
            ) : assetLogo ? (
              <img
                src={assetLogo}
                alt={assetSymbol || chainSymbol}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-sm font-bold text-[var(--color-text-primary)]">
                {assetSymbol ? assetSymbol.slice(0, 3).toUpperCase() : chainSymbol.slice(0, 2)}
              </span>
            )}
          </div>
          {logoUrl && (
            <img
              src={logoUrl}
              alt={chainSymbol}
              className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full border-2 border-[var(--color-bg-secondary)] object-cover bg-[var(--color-bg-secondary)]"
            />
          )}
        </div>

        {!isLocal || isBackendOrder ? (
          <div className="text-center">
            <div
              className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight tabular-nums leading-tight"
              title={String(amountIn ?? '')}
            >
              {amount}{' '}
              <span className="text-base font-semibold text-[var(--color-text-muted)]">
                {assetName}
              </span>
            </div>
            <div className="text-xs font-medium text-[var(--color-text-muted)] mt-1">
              {cleanLabel(description, type)}
            </div>
          </div>
        ) : (
          <div className="text-lg font-bold text-[var(--color-text-primary)] tracking-tight text-center max-w-[85%] leading-snug">
            {cleanLabel(description, type)}
          </div>
        )}

        <div className="flex items-center gap-2 mt-2.5">{getStatusBadge()}</div>
      </div>

      {/* Body */}
      <div className="px-4 sm:px-5 py-4 space-y-5 overflow-y-auto flex-1">
        {isBackendOrder && (
          <div className="space-y-2">
            <h4 className="text-[10.5px] font-semibold text-[var(--color-text-muted)] uppercase tracking-wider px-0.5">
              {t('transactions.orderDetails')}
            </h4>

            <div className="bg-[var(--color-bg-tertiary)]/60 rounded-xl border border-[var(--color-border)]/60 p-3.5 space-y-2.5">
              {/* You Pay */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-[var(--color-bg-secondary)] flex items-center justify-center border border-[var(--color-border)]/60 overflow-hidden shrink-0">
                    {getGlobalAssetMetadata((transaction as any).fromToken)?.logoURI ? (
                      <img
                        src={getGlobalAssetMetadata((transaction as any).fromToken)?.logoURI}
                        alt={(transaction as any).fromToken}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-[10px] font-bold text-[var(--color-text-primary)]">
                        {(transaction as any).fromToken?.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] text-[var(--color-text-muted)] block uppercase tracking-wider font-medium leading-none mb-1">
                      {t('transactions.youPay')}
                    </span>
                    <div className="text-[13.5px] font-semibold text-[var(--color-text-primary)] tabular-nums truncate leading-none">
                      {formatCompactNumber((transaction as any).amountIn)}{' '}
                      <span className="text-xs font-medium text-[var(--color-text-muted)]">
                        {(transaction as any).fromToken}
                      </span>
                    </div>
                  </div>
                </div>

                <span className="inline-flex items-center gap-1.5 bg-[var(--color-bg-secondary)] px-2 py-1 rounded-lg border border-[var(--color-border)]/60 shrink-0">
                  {getChainLogoUrl((transaction as any).fromChainSymbol || chainId) && (
                    <img
                      src={getChainLogoUrl((transaction as any).fromChainSymbol || chainId)}
                      alt=""
                      className="w-3.5 h-3.5 rounded-full"
                    />
                  )}
                  <span className="text-[11px] font-semibold text-[var(--color-text-secondary)]">
                    {(transaction as any).fromChainSymbol}
                  </span>
                </span>
              </div>

              {/* Clean divider */}
              <div className="flex items-center gap-2 py-0.5">
                <div className="h-px bg-[var(--color-border)]/50 flex-1" />
                <div className="w-6 h-6 rounded-full bg-[var(--color-bg-secondary)] border border-[var(--color-border)]/60 flex items-center justify-center text-[var(--color-text-muted)]">
                  <ArrowDown size={12} />
                </div>
                <div className="h-px bg-[var(--color-border)]/50 flex-1" />
              </div>

              {/* You Receive */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-[var(--color-bg-secondary)] flex items-center justify-center border border-[var(--color-border)]/60 overflow-hidden shrink-0">
                    {getGlobalAssetMetadata((transaction as any).toToken)?.logoURI ? (
                      <img
                        src={getGlobalAssetMetadata((transaction as any).toToken)?.logoURI}
                        alt={(transaction as any).toToken}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-[10px] font-bold text-[var(--color-text-primary)]">
                        {(transaction as any).toToken?.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] text-[var(--color-text-muted)] block uppercase tracking-wider font-medium leading-none mb-1">
                      {t('transactions.youReceive')}
                    </span>
                    <div
                      className="text-[13.5px] font-semibold text-emerald-400 tabular-nums truncate leading-none"
                      title={String((transaction as any).amountOut ?? '')}
                    >
                      {formatCompactNumber((transaction as any).amountOut)}{' '}
                      <span className="text-xs font-medium text-[var(--color-text-muted)]">
                        {(transaction as any).toToken}
                      </span>
                    </div>
                  </div>
                </div>

                <span className="inline-flex items-center gap-1.5 bg-[var(--color-bg-secondary)] px-2 py-1 rounded-lg border border-[var(--color-border)]/60 shrink-0">
                  {getChainLogoUrl(
                    (transaction as any).toChainSymbol ||
                      (transaction as any).fromChainSymbol ||
                      chainId
                  ) && (
                    <img
                      src={getChainLogoUrl(
                        (transaction as any).toChainSymbol ||
                          (transaction as any).fromChainSymbol ||
                          chainId
                      )}
                      alt=""
                      className="w-3.5 h-3.5 rounded-full"
                    />
                  )}
                  <span className="text-[11px] font-semibold text-[var(--color-text-secondary)]">
                    {(transaction as any).toChainSymbol || (transaction as any).fromChainSymbol}
                  </span>
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Info List */}
        <div className="space-y-2">
          <h4 className="text-[10.5px] font-semibold text-[var(--color-text-muted)] uppercase tracking-wider px-0.5">
            {t('transactions.transactionInfo')}
          </h4>

          <div className="divide-y divide-[var(--color-border)]/40 rounded-xl border border-[var(--color-border)]/60 bg-[var(--color-bg-tertiary)]/30">
            <div className="flex justify-between items-center gap-2 px-3.5 py-2.5">
              <span className="text-xs text-[var(--color-text-muted)]">
                {t('transactions.txHash')}
              </span>
              <div className="flex items-center gap-1.5">
                <span
                  className="text-xs font-mono text-[var(--color-text-primary)]"
                  title={displayHash}
                >
                  {displayHash.slice(0, 6)}…{displayHash.slice(-4)}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(displayHash, 'hash')}
                  aria-label="Copy transaction hash"
                  className="p-1 hover:bg-[var(--color-bg-hover)] rounded-md text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                >
                  {copiedField === 'hash' ? (
                    <Check size={13} className="text-emerald-400" />
                  ) : (
                    <Copy size={13} />
                  )}
                </button>
                {showExplorerLink && (
                  <a
                    href={explorerLinkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-1 hover:bg-[var(--color-bg-hover)] rounded-md text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] transition-colors"
                    title="View on Explorer"
                  >
                    <ExternalLink size={13} />
                  </a>
                )}
              </div>
            </div>

            {destinationHash && (
              <div className="flex justify-between items-center gap-2 px-3.5 py-2.5">
                <span className="text-xs text-[var(--color-text-muted)]">Dest. Hash</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-mono text-emerald-400" title={destinationHash}>
                    {destinationHash.slice(0, 6)}…{destinationHash.slice(-4)}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(destinationHash, 'dest_hash')}
                    aria-label="Copy destination hash"
                    className="p-1 hover:bg-[var(--color-bg-hover)] rounded-md text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                  >
                    {copiedField === 'dest_hash' ? (
                      <Check size={13} className="text-emerald-400" />
                    ) : (
                      <Copy size={13} />
                    )}
                  </button>
                </div>
              </div>
            )}

            {!isLocal && (
              <div className="flex justify-between items-center gap-2 px-3.5 py-2.5">
                <span className="text-xs text-[var(--color-text-muted)]">Block</span>
                <a
                  href={getExplorerUrl(
                    chainId,
                    'block',
                    String(parseInt((transaction as TransactionItem).blockNum, 16))
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-mono text-[var(--color-brand-accent)] hover:underline flex items-center gap-1"
                >
                  {parseInt((transaction as TransactionItem).blockNum, 16)}
                  <ExternalLink size={10} />
                </a>
              </div>
            )}

            <div className="flex justify-between items-center gap-2 px-3.5 py-2.5">
              <span className="text-xs text-[var(--color-text-muted)]">Time</span>
              <span className="text-xs text-[var(--color-text-primary)] font-medium tabular-nums">
                {timestamp
                  ? new Date(timestamp).toLocaleString()
                  : isLocal
                    ? 'Just now'
                    : 'Unknown'}
              </span>
            </div>

            <div className="flex justify-between items-center gap-2 px-3.5 py-2.5">
              <span className="text-xs text-[var(--color-text-muted)]">Network</span>
              <span className="text-xs font-semibold text-[var(--color-text-primary)]">
                {chainSymbol}
              </span>
            </div>

            <div className="flex justify-between items-center gap-2 px-3.5 py-2.5">
              <span className="text-xs text-[var(--color-text-muted)]">Type</span>
              <span className="text-xs font-semibold text-[var(--color-text-primary)] capitalize">
                {displayType}
              </span>
            </div>
          </div>
        </div>

        {/* Addresses (when available) */}
        {(!isLocal || (isLocal && type === 'bridge')) && (
          <div className="space-y-2">
            <h4 className="text-[10.5px] font-semibold text-[var(--color-text-muted)] uppercase tracking-wider px-0.5">
              Transfer Details
            </h4>
            <div className="bg-[var(--color-bg-tertiary)]/50 p-3 rounded-xl border border-[var(--color-border)]/60 space-y-1">
              <div className="flex justify-between items-center">
                <span className="text-[10px] text-[var(--color-text-muted)] font-semibold uppercase tracking-wider">
                  From
                </span>
                <button
                  type="button"
                  onClick={() =>
                    handleCopy(
                      isLocal
                        ? (transaction as LocalTransactionWithStatus).from || ''
                        : (transaction as TransactionItem).from,
                      'from'
                    )
                  }
                  aria-label="Copy sender address"
                  className="p-1 hover:bg-[var(--color-bg-hover)] rounded text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                >
                  {copiedField === 'from' ? (
                    <Check size={12} className="text-emerald-400" />
                  ) : (
                    <Copy size={12} />
                  )}
                </button>
              </div>
              <div className="font-mono text-xs text-[var(--color-text-primary)] break-all">
                {isLocal
                  ? (transaction as LocalTransactionWithStatus).from || '—'
                  : (transaction as TransactionItem).from}
              </div>
            </div>

            <div className="flex justify-center -my-1 relative z-10">
              <div className="bg-[var(--color-bg-secondary)] p-1 rounded-full border border-[var(--color-border)]/60 text-[var(--color-text-muted)]">
                <ArrowDownLeft size={13} />
              </div>
            </div>

            <div className="bg-[var(--color-bg-tertiary)]/50 p-3 rounded-xl border border-[var(--color-border)]/60 space-y-1">
              <div className="flex justify-between items-center">
                <span className="text-[10px] text-[var(--color-text-muted)] font-semibold uppercase tracking-wider">
                  Recipient (To)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    handleCopy(
                      isLocal
                        ? (transaction as LocalTransactionWithStatus).to || ''
                        : (transaction as TransactionItem).to,
                      'to'
                    )
                  }
                  aria-label="Copy recipient address"
                  className="p-1 hover:bg-[var(--color-bg-hover)] rounded text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                >
                  {copiedField === 'to' ? (
                    <Check size={12} className="text-emerald-400" />
                  ) : (
                    <Copy size={12} />
                  )}
                </button>
              </div>
              <div className="font-mono text-xs text-[var(--color-text-primary)] break-all">
                {isLocal
                  ? (transaction as LocalTransactionWithStatus).to || '—'
                  : (transaction as TransactionItem).to}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default TransactionDetailsView;
