import { Check, ChevronDown, Copy, KeyRound, Loader2, Plus, ShieldOff, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';

import { useAsterAgent } from '../../perps/adapters/aster/hooks/useAsterAgent';
import { useHyperliquidAgent } from '../../perps/adapters/hyperliquid/hooks/useHyperliquidAgent';
import { useExchangeManager } from '../../perps/core/ExchangeManager';
import { EVM_WALLETS, STELLAR_WALLETS, WalletType } from '../constants/Wallet';
import { useWalletStore } from '../store/walletConnectStore';

const ALL_WALLETS = [...EVM_WALLETS, ...STELLAR_WALLETS];

const WALLETCONNECT_ICON =
  'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRWu9CeO85RIMN2ixs9U_6YhnatWBxtCzn6L_e7QRO_CiEV1SB0LGbSXJijfHYt0N46slY&usqp=CAU';

function getWalletIcon(walletId: string, type: string, peerIcon?: string): string {
  if (peerIcon) return peerIcon;
  const match = ALL_WALLETS.find(w => w.id === walletId && w.type === type);
  if (match) return match.icon;
  if (walletId === 'walletconnect') return WALLETCONNECT_ICON;
  return WALLETCONNECT_ICON;
}

export const ConnectWalletButton: React.FC = () => {
  const { t } = useTranslation('trading');
  const { connectedWallets, openModal, disconnect, disconnectAll } = useWalletStore(
    useShallow(s => ({
      connectedWallets: s.connectedWallets,
      openModal: s.openModal,
      disconnect: s.disconnect,
      disconnectAll: s.disconnectAll,
    }))
  );
  const currentExchange = useExchangeManager(s => s.currentExchange);
  const asterAgent = useAsterAgent();
  const hyperliquidAgent = useHyperliquidAgent();
  const activeAgent = currentExchange === 'hyperliquid' ? hyperliquidAgent : asterAgent;
  const [showDropdown, setShowDropdown] = useState(false);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  );
  const [copiedAddress, setCopiedAddress] = useState<string | null>(null);
  const [disconnectHint, setDisconnectHint] = useState<string | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  const formatAddress = (addr: string) => `${addr.slice(0, 6)}...${addr.slice(-4)}`;

  const copyToClipboard = async (address: string) => {
    try {
      await navigator.clipboard.writeText(address);
      setCopiedAddress(address);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedAddress(null);
        copyTimerRef.current = null;
      }, 2000);
    } catch (e) {
      console.error('Failed to copy address to clipboard:', e);
    }
  };

  const handleAddWallet = () => {
    setShowDropdown(false);
    openModal();
  };

  const handleDisconnectAll = async () => {
    setShowDropdown(false);
    await disconnectAll();
  };

  const handleDisconnect = async (type: WalletType) => {
    const isFreighter = connectedWallets.stellar?.walletId === 'freighter' && type === 'stellar';
    await disconnect(type);
    if (isFreighter) {
      setDisconnectHint(
        'To also remove this site permission from Freighter: Freighter -> Settings -> Connected dApps.'
      );
    }
    if (Object.keys(connectedWallets).length <= 1) setShowDropdown(false);
  };

  const validConnectedWallets = Object.entries(connectedWallets).filter(
    ([type, conn]) =>
      type &&
      type !== 'undefined' &&
      conn?.address &&
      Object.values(WalletType).includes(type as WalletType)
  ) as [WalletType, NonNullable<(typeof connectedWallets)[WalletType]>][];

  const hasConnections = validConnectedWallets.length > 0;

  if (!hasConnections) {
    return (
      <div className="relative inline-flex p-[2px] rounded-xl overflow-hidden shadow-[0_0_20px_rgba(59,130,246,0.35)] hover:shadow-[0_0_25px_rgba(59,130,246,0.55)] transition-all duration-300 group cursor-pointer">
        <div className="absolute -inset-[200%] animate-[spin_3.5s_linear_infinite] bg-[conic-gradient(from_0deg_at_50%_50%,transparent_0%,#3b82f6_20%,#93c5fd_30%,#ffffff_35%,transparent_38%,transparent_50%,#3b82f6_70%,#93c5fd_80%,#ffffff_85%,transparent_88%)] will-change-transform opacity-95" />
        <button
          onClick={openModal}
          style={{
            background: 'var(--color-bg-secondary)',
            color: 'var(--color-text-primary)',
          }}
          className="relative flex items-center justify-center gap-1.5 hover:bg-[var(--color-bg-hover)] rounded-[10px] px-4 py-1.5 text-sm font-semibold transition-colors duration-200 cursor-pointer select-none"
        >
          <span className="font-bold tracking-wide">{t('wallet.connect')}</span>
        </button>
      </div>
    );
  }

  // Select primary active address to display (Aster-style: clean address + dropdown)
  const primaryWallet =
    validConnectedWallets.find(([type]) => type === 'evm')?.[1] || validConnectedWallets[0]?.[1];
  const primaryAddress = primaryWallet ? formatAddress(primaryWallet.address) : '';

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        onClick={() => setShowDropdown(v => !v)}
        className="flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1.5 rounded-lg bg-[var(--color-bg-tertiary)]/70 hover:bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)] transition-all cursor-pointer select-none group shadow-xs active:scale-[0.98]"
        title={primaryAddress}
      >
        <div className="flex items-center -space-x-1.5">
          {validConnectedWallets.slice(0, 2).map(([type, conn]) => (
            <div
              key={type}
              className="w-5 h-5 rounded-full flex items-center justify-center overflow-hidden flex-shrink-0 ring-1.5 ring-[var(--color-bg-primary)] bg-[var(--color-bg-secondary)]"
              title={conn.peerName || conn.walletId}
            >
              <img
                src={getWalletIcon(conn.walletId, type, conn.peerIcon)}
                alt={conn.peerName || conn.walletId}
                className="w-full h-full object-contain"
                onError={e => {
                  const img = e.currentTarget as HTMLImageElement;
                  if (img.src !== WALLETCONNECT_ICON) {
                    img.src = WALLETCONNECT_ICON;
                  }
                }}
              />
            </div>
          ))}
        </div>

        <span className="hidden sm:inline text-xs font-semibold tracking-wide font-mono text-[var(--color-text-primary)]">
          {primaryAddress}
        </span>

        <ChevronDown
          size={13}
          className={`text-[var(--color-text-secondary)] group-hover:text-[var(--color-text-primary)] transition-transform duration-200 ${
            showDropdown ? 'rotate-180' : ''
          }`}
        />
      </button>

      {showDropdown &&
        (() => {
          const panel = (
            <>
              <div
                className={
                  isMobile
                    ? 'fixed inset-0 z-[99990] bg-black/60 backdrop-blur-[2px]'
                    : 'fixed inset-0 z-40'
                }
                onClick={() => setShowDropdown(false)}
              />

              <div
                style={{
                  background: 'var(--color-bg-secondary)',
                }}
                className={
                  isMobile
                    ? 'fixed bottom-0 left-0 right-0 w-full z-[99999] overflow-hidden border-t border-[var(--color-border)] rounded-t-3xl shadow-2xl pb-[env(safe-area-inset-bottom)]'
                    : 'absolute top-full right-0 mt-2 w-80 z-50 overflow-hidden border border-[var(--color-border)] rounded-xl shadow-premium'
                }
              >
                <div className="lg:hidden flex justify-center pt-4 pb-1">
                  <div className="w-12 h-1.5 rounded-full bg-divider/20" />
                </div>

                <div
                  style={{ borderBottom: '1px solid var(--color-border)' }}
                  className="flex items-center justify-between px-6 py-4"
                >
                  <span
                    style={{ color: 'var(--color-text-primary)' }}
                    className="text-sm font-semibold"
                  >
                    Connected Wallets
                  </span>
                  <button
                    onClick={() => setShowDropdown(false)}
                    style={{ color: 'var(--color-text-muted)' }}
                    className="p-1 rounded hover:bg-[var(--color-bg-hover)] transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="overflow-y-auto max-h-72 scrollbar-thin">
                  {validConnectedWallets.map(([type, conn]) => {
                    const icon = getWalletIcon(conn.walletId, type, conn.peerIcon);
                    const typeLabel = type === 'evm' ? 'EVM' : 'Stellar';

                    return (
                      <div
                        key={type}
                        style={{ borderBottom: '1px solid var(--color-border)' }}
                        className="flex items-center gap-4 px-6 py-4 last:border-b-0 hover:bg-[var(--color-bg-hover)] transition-colors"
                      >
                        <div
                          style={{ background: 'var(--color-bg-tertiary)', flexShrink: 0 }}
                          className="w-9 h-9 rounded-full flex items-center justify-center overflow-hidden"
                        >
                          <img
                            src={icon}
                            alt={conn.peerName || conn.walletId}
                            className="w-7 h-7 object-contain rounded-full"
                            onError={e => {
                              e.currentTarget.style.display = 'none';
                              const p = e.currentTarget.parentElement;
                              if (p) {
                                p.textContent = type[0].toUpperCase();
                                p.style.color = 'var(--color-text-muted)';
                                p.style.fontWeight = '700';
                              }
                            }}
                          />
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 mb-0.5">
                            <div
                              style={{ background: 'var(--color-success)' }}
                              className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                            />
                            <span
                              style={{ color: 'var(--color-text-primary)' }}
                              className="text-xs font-semibold"
                            >
                              {typeLabel}
                            </span>
                            <span style={{ color: 'var(--color-text-muted)' }} className="text-xs">
                              · {conn.peerName || conn.walletId}
                            </span>
                          </div>
                          <div className="flex items-center gap-1">
                            <span
                              style={{ color: 'var(--color-text-secondary)' }}
                              className="text-xs font-mono truncate"
                            >
                              {formatAddress(conn.address)}
                            </span>
                            <button
                              onClick={() => copyToClipboard(conn.address)}
                              style={{ color: 'var(--color-text-muted)' }}
                              className="p-0.5 rounded hover:bg-[var(--color-bg-hover)] transition-colors flex-shrink-0 cursor-pointer"
                              title="Copy"
                            >
                              {copiedAddress === conn.address ? (
                                <Check
                                  className="w-3 h-3"
                                  style={{ color: 'var(--color-success)' }}
                                />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        </div>

                        <button
                          onClick={() => handleDisconnect(type)}
                          style={{
                            background: 'var(--color-danger-bg)',
                            color: 'var(--color-danger)',
                            borderRadius: '0.5rem',
                            flexShrink: 0,
                          }}
                          className="p-1.5 hover:opacity-80 transition-opacity cursor-pointer"
                          title="Disconnect"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {validConnectedWallets.some(([type]) => type === 'evm') && (
                  <div
                    style={{
                      background: 'color-mix(in srgb, var(--color-bg-tertiary) 90%, #3b82f6 10%)',
                      borderTop: '1px solid var(--color-border)',
                    }}
                    className="px-5 py-3 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <KeyRound className="w-3.5 h-3.5 text-blue-400" />
                        <span
                          style={{ color: 'var(--color-text-primary)' }}
                          className="text-xs font-semibold"
                        >
                          1-Click Trading (
                          {currentExchange === 'hyperliquid' ? 'Hyperliquid' : 'Aster'})
                        </span>
                      </div>
                      {activeAgent.isReady ? (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                          {currentExchange === 'hyperliquid' ? 'Active' : 'Active (30d)'}
                        </span>
                      ) : (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-zinc-500/10 text-zinc-400 border border-zinc-500/20">
                          Inactive
                        </span>
                      )}
                    </div>

                    {activeAgent.isReady ? (
                      <div className="flex items-center justify-between pt-0.5">
                        <div className="text-[11px]" style={{ color: 'var(--color-text-muted)' }}>
                          {currentExchange === 'aster' && asterAgent.timeRemaining ? (
                            <span>Expires in {asterAgent.timeRemaining}</span>
                          ) : currentExchange === 'hyperliquid' ? (
                            <span>Agent Key Active</span>
                          ) : (
                            <span>30-day validity</span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={activeAgent.isRevoking}
                          onClick={async () => {
                            setRevokeError(null);
                            try {
                              await activeAgent.revokeSession();
                            } catch (err: any) {
                              setRevokeError(
                                err?.message ||
                                  `Failed to revoke session on ${currentExchange === 'hyperliquid' ? 'Hyperliquid' : 'Aster'}`
                              );
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 transition-all cursor-pointer disabled:opacity-50"
                        >
                          {activeAgent.isRevoking ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>Revoking...</span>
                            </>
                          ) : (
                            <>
                              <ShieldOff className="w-3 h-3" />
                              <span>Revoke Session</span>
                            </>
                          )}
                        </button>
                      </div>
                    ) : (
                      <div className="text-[11px]" style={{ color: 'var(--color-text-muted)' }}>
                        Orders will require wallet confirmation.
                      </div>
                    )}

                    {revokeError && (
                      <div className="text-[10px] text-rose-400 flex items-center justify-between gap-1 pt-1">
                        <span className="truncate">{revokeError}</span>
                        <button
                          type="button"
                          onClick={() => {
                            activeAgent.emergencyPurgeSession();
                            setRevokeError(null);
                          }}
                          className="underline flex-shrink-0 cursor-pointer hover:text-rose-300"
                        >
                          Purge Local
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {disconnectHint && (
                  <div
                    style={{
                      background: 'var(--color-bg-tertiary)',
                      borderTop: '1px solid var(--color-border)',
                    }}
                    className="px-4 py-2.5 text-[11px] text-[var(--color-text-muted)] flex items-start justify-between gap-2"
                  >
                    <span>💡 {disconnectHint}</span>
                    <button
                      type="button"
                      onClick={() => setDisconnectHint(null)}
                      className="p-0.5 hover:text-white"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )}

                <div
                  style={{ borderTop: '1px solid var(--color-border)' }}
                  className="flex gap-2 p-3"
                >
                  <button
                    onClick={handleAddWallet}
                    style={{
                      background: 'var(--color-brand-primary)',
                      color: '#fff',
                      borderRadius: '0.5rem',
                    }}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Wallet
                  </button>
                  <button
                    onClick={handleDisconnectAll}
                    style={{
                      background: 'var(--color-danger-bg)',
                      color: 'var(--color-danger)',
                      borderRadius: '0.5rem',
                    }}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold hover:opacity-80 transition-opacity cursor-pointer"
                  >
                    Disconnect All
                  </button>
                </div>
              </div>
            </>
          );
          return isMobile && typeof document !== 'undefined'
            ? createPortal(panel, document.body)
            : panel;
        })()}
    </div>
  );
};
