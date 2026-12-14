import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import React, { useState } from 'react';

import {
  CCTP_MESSAGE_TRANSMITTER_V2,
  CCTP_STELLAR_MESSAGE_TRANSMITTER,
  type CctpRecoveryState,
} from '../../../../../service/cctpRecoveryService';
import type { CctpEvmChainConfig } from '../../../../../service/evmToStellarCctpService';

interface CctpManualClaimPanelProps {
  currentNetwork: 'mainnet' | 'testnet';
  supportedEvmChains: CctpEvmChainConfig[];
  defaultSourceChainId: number;
  recovery: CctpRecoveryState | null;
  claimableBurns: CctpRecoveryState[];
  isScanningBurns: boolean;
  onBack: () => void;
  onLookup: (
    txHash: string,
    sourceKind: 'EVM' | 'STELLAR',
    sourceChainId?: number
  ) => Promise<unknown>;
  onClaim: (override?: CctpRecoveryState) => Promise<unknown>;
  onReattest: () => Promise<unknown>;
  onRefreshBurns: () => Promise<unknown>;
}

const ProofCopyRows: React.FC<{
  item: CctpRecoveryState;
  currentNetwork: 'mainnet' | 'testnet';
  copiedKey: string | null;
  onCopy: (val: string, key: string) => void;
}> = ({ item, currentNetwork, copiedKey, onCopy }) => {
  if (!item.message || !item.attestation) return null;

  const isStellarDest = item.phase === 'CLAIMABLE_STELLAR' || item.sourceKind === 'EVM';
  const contractAddress = isStellarDest
    ? CCTP_STELLAR_MESSAGE_TRANSMITTER[currentNetwork]
    : CCTP_MESSAGE_TRANSMITTER_V2[currentNetwork];
  const methodLabel = isStellarDest
    ? 'receive_message(caller, message, attestation)'
    : 'receiveMessage(message, attestation)';

  const rows = [
    {
      key: `${item.txHash}_contract`,
      label: 'MessageTransmitter Contract',
      value: contractAddress,
    },
    { key: `${item.txHash}_message`, label: 'Message (bytes)', value: item.message },
    { key: `${item.txHash}_attestation`, label: 'Attestation (bytes)', value: item.attestation },
  ];

  return (
    <div className="mt-2 pt-2.5 border-t border-divider/40 space-y-2">
      <div className="text-[11px] text-muted">
        Submit via <span className="font-mono text-primary/90">{methodLabel}</span> from any wallet
        with gas. Funds always mint to the original recipient.
      </div>
      {rows.map(row => (
        <div
          key={row.key}
          className="flex items-center justify-between gap-2 rounded-lg bg-tertiary/80 border border-divider/40 px-2.5 py-1.5"
        >
          <div className="min-w-0">
            <div className="text-[10px] font-medium text-muted">{row.label}</div>
            <div className="text-[11px] font-mono text-primary truncate">{row.value}</div>
          </div>
          <button
            type="button"
            onClick={() => onCopy(row.value, row.key)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-secondary border border-divider/50 hover:bg-hover text-[10px] font-semibold text-primary shrink-0 transition-colors"
          >
            {copiedKey === row.key ? (
              <>
                <Check size={11} className="text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy size={11} />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      ))}
    </div>
  );
};

export const CctpManualClaimPanel: React.FC<CctpManualClaimPanelProps> = ({
  currentNetwork,
  supportedEvmChains,
  defaultSourceChainId,
  recovery,
  claimableBurns,
  isScanningBurns,
  onBack,
  onLookup,
  onClaim,
  onReattest,
  onRefreshBurns,
}) => {
  const [sourceSelection, setSourceSelection] = useState<string>(String(defaultSourceChainId));
  const [txHashInput, setTxHashInput] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [expandedProofHash, setExpandedProofHash] = useState<string | null>(null);

  const handleCopy = (val: string, key: string) => {
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleLookupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = txHashInput.trim();
    if (!trimmed) return;
    if (sourceSelection === 'STELLAR') {
      await onLookup(trimmed, 'STELLAR');
    } else {
      await onLookup(trimmed, 'EVM', Number(sourceSelection));
    }
  };

  const isChecking =
    recovery?.phase === 'CHECKING' ||
    recovery?.phase === 'REATTESTING' ||
    recovery?.phase === 'CLAIMING';

  return (
    <div className="space-y-4 pt-1">
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-divider/40">
        <div>
          <h3 className="text-sm font-semibold text-primary tracking-tight">
            Pending Claims &amp; Manual Mint
          </h3>
          <p className="text-[11px] text-muted mt-0.5">
            Fallback claim if automatic relaying does not finalize.
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-tertiary border border-divider/50 hover:bg-hover text-xs font-medium text-primary transition-colors shrink-0"
        >
          <ArrowLeft size={13} />
          <span>Back</span>
        </button>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-divider/40 bg-tertiary/40 px-3.5 py-3 text-[11px] text-muted leading-relaxed">
        <Info size={14} className="shrink-0 mt-0.5 text-brand" />
        <p>
          <span className="text-primary font-medium">No gas in your destination wallet?</span>{' '}
          Connect any wallet with gas on the destination chain and click{' '}
          <span className="text-primary font-medium">Claim USDC</span>, or copy the proof to submit
          externally. Funds always mint to the original recipient.
        </p>
      </div>

      <form onSubmit={handleLookupSubmit} className="space-y-2.5">
        <div className="text-xs font-semibold text-primary">Lookup by Burn Transaction Hash</div>
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative sm:w-44 shrink-0">
            <select
              value={sourceSelection}
              onChange={e => setSourceSelection(e.target.value)}
              className="w-full h-10 appearance-none bg-tertiary border border-divider/60 rounded-xl pl-3 pr-8 text-xs font-medium text-primary focus:outline-none focus:border-brand cursor-pointer"
            >
              {supportedEvmChains.map(c => (
                <option key={c.id} value={String(c[currentNetwork].chainId)}>
                  From {c[currentNetwork].displayName || c.name}
                </option>
              ))}
              <option value="STELLAR">From Stellar</option>
            </select>
            <ChevronDown
              size={14}
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted"
            />
          </div>
          <input
            type="text"
            value={txHashInput}
            onChange={e => setTxHashInput(e.target.value)}
            placeholder="Paste source burn tx hash (0x... or Stellar hash)"
            className="flex-1 h-10 bg-tertiary border border-divider/60 rounded-xl px-3 text-xs font-mono text-primary placeholder:text-muted/50 focus:outline-none focus:border-brand"
          />
          <button
            type="submit"
            disabled={!txHashInput.trim() || isChecking}
            className="h-10 px-4 rounded-xl bg-brand hover:bg-brand/90 text-white text-xs font-semibold disabled:opacity-40 transition-colors shrink-0 flex items-center justify-center gap-1.5"
          >
            {recovery?.phase === 'CHECKING' ? (
              <>
                <Loader2 size={13} className="animate-spin" />
                <span>Checking</span>
              </>
            ) : (
              <span>Check</span>
            )}
          </button>
        </div>
      </form>

      {recovery && (
        <div className="rounded-xl bg-tertiary/70 border border-divider/50 p-3.5 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                <span>{recovery.amountUsdc ? `${recovery.amountUsdc} USDC` : 'CCTP Transfer'}</span>
                <span className="text-muted font-normal">
                  {recovery.sourceChainName ||
                    (recovery.sourceKind === 'STELLAR' ? 'Stellar' : 'EVM')}{' '}
                  → {recovery.destinationChainName || 'Destination'}
                </span>
              </div>
              <div className="text-[11px] text-muted mt-0.5">{recovery.humanMessage}</div>
            </div>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-md shrink-0 uppercase ${
                recovery.phase === 'CLAIMED'
                  ? 'bg-emerald-500/10 text-emerald-400'
                  : recovery.phase === 'CLAIMABLE_EVM' || recovery.phase === 'CLAIMABLE_STELLAR'
                    ? 'bg-brand/15 text-brand'
                    : recovery.phase === 'EXPIRED_NEEDS_REATTEST'
                      ? 'bg-amber-500/10 text-amber-400'
                      : recovery.phase === 'ERROR'
                        ? 'bg-red-500/10 text-red-400'
                        : 'bg-secondary text-muted'
              }`}
            >
              {recovery.phase.replace(/_/g, ' ')}
            </span>
          </div>

          {(recovery.phase === 'CLAIMABLE_EVM' || recovery.phase === 'CLAIMABLE_STELLAR') && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void onClaim()}
                  className="flex-1 py-2 px-3 rounded-lg bg-brand hover:bg-brand/90 text-white font-semibold text-xs transition-colors"
                >
                  Claim USDC
                  {recovery.destinationChainName ? ` on ${recovery.destinationChainName}` : ''}
                </button>
                {recovery.message && recovery.attestation && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedProofHash(prev =>
                        prev === recovery.txHash ? null : recovery.txHash
                      )
                    }
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-secondary border border-divider/50 hover:bg-hover text-xs font-medium text-primary transition-colors"
                  >
                    <span>Copy Proof</span>
                    {expandedProofHash === recovery.txHash ? (
                      <ChevronUp size={13} />
                    ) : (
                      <ChevronDown size={13} />
                    )}
                  </button>
                )}
              </div>
              {expandedProofHash === recovery.txHash && (
                <ProofCopyRows
                  item={recovery}
                  currentNetwork={currentNetwork}
                  copiedKey={copiedKey}
                  onCopy={handleCopy}
                />
              )}
            </div>
          )}

          {recovery.phase === 'EXPIRED_NEEDS_REATTEST' && (
            <button
              type="button"
              onClick={() => void onReattest()}
              className="w-full py-2 rounded-lg bg-amber-500/15 border border-amber-500/30 hover:bg-amber-500/25 text-amber-300 font-semibold text-xs transition-colors"
            >
              Re-attest &amp; Check
            </button>
          )}

          {recovery.phase === 'ATTESTATION_PENDING' && (
            <button
              type="button"
              onClick={() =>
                void onLookup(recovery.txHash, recovery.sourceKind, recovery.sourceChainId)
              }
              className="px-3 py-1.5 rounded-lg bg-secondary border border-divider/50 hover:bg-hover text-primary font-medium text-[11px]"
            >
              Re-check Attestation
            </button>
          )}

          {recovery.phase === 'CLAIMED' &&
            recovery.mintTxHash &&
            recovery.destinationExplorerUrl && (
              <a
                href={`${recovery.destinationExplorerUrl}/tx/${recovery.mintTxHash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-emerald-400 hover:underline text-xs font-medium"
              >
                <span>View Claim Transaction</span>
                <ExternalLink size={12} />
              </a>
            )}
        </div>
      )}

      <div className="space-y-2 pt-1">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-primary">
            Discovered Unclaimed Burns ({claimableBurns.length})
          </span>
          <button
            type="button"
            disabled={isScanningBurns}
            onClick={() => void onRefreshBurns()}
            className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-primary transition-colors"
          >
            <RefreshCw size={11} className={isScanningBurns ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>

        {claimableBurns.length === 0 ? (
          <div className="rounded-xl bg-tertiary/35 border border-divider/30 px-4 py-6 text-center text-xs text-muted">
            No pending unclaimed burns in local history. Use the tx hash lookup above to claim from
            any wallet.
          </div>
        ) : (
          <div className="space-y-2">
            {claimableBurns.map(item => (
              <div
                key={item.txHash}
                className="rounded-xl bg-tertiary/70 border border-divider/40 p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="font-semibold text-primary">
                        {item.amountUsdc ? `${item.amountUsdc} USDC` : 'USDC'}
                      </span>
                      <span className="text-muted/60">·</span>
                      <span className="text-[11px] text-muted truncate">
                        {item.sourceChainName ||
                          (item.sourceKind === 'STELLAR' ? 'Stellar' : 'EVM')}{' '}
                        → {item.destinationChainName || 'Destination'}
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-muted/70 truncate mt-0.5">
                      {item.txHash}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {(item.phase === 'CLAIMABLE_EVM' || item.phase === 'CLAIMABLE_STELLAR') && (
                      <>
                        {item.message && item.attestation && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedProofHash(prev =>
                                prev === item.txHash ? null : item.txHash
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-secondary border border-divider/50 hover:bg-hover text-[11px] font-medium text-primary transition-colors"
                          >
                            {expandedProofHash === item.txHash ? 'Hide Proof' : 'Copy Proof'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void onClaim(item)}
                          className="px-3 py-1.5 rounded-lg bg-brand hover:bg-brand/90 text-white font-semibold text-[11px] transition-colors"
                        >
                          Claim
                        </button>
                      </>
                    )}
                    {item.phase === 'CLAIMING' && (
                      <span className="inline-flex items-center gap-1 text-brand text-[11px] font-medium">
                        <Loader2 size={12} className="animate-spin" />
                        <span>Claiming</span>
                      </span>
                    )}
                    {item.phase === 'EXPIRED_NEEDS_REATTEST' && (
                      <button
                        type="button"
                        onClick={() => {
                          void onLookup(item.txHash, item.sourceKind, item.sourceChainId).then(() =>
                            onReattest()
                          );
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 font-semibold text-[11px] hover:bg-amber-500/25"
                      >
                        Re-attest
                      </button>
                    )}
                    {item.phase === 'ATTESTATION_PENDING' && (
                      <span className="text-[11px] text-muted">Attesting…</span>
                    )}
                  </div>
                </div>

                {item.error && <div className="text-[11px] text-red-400">{item.error}</div>}

                {expandedProofHash === item.txHash && (
                  <ProofCopyRows
                    item={item}
                    currentNetwork={currentNetwork}
                    copiedKey={copiedKey}
                    onCopy={handleCopy}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
