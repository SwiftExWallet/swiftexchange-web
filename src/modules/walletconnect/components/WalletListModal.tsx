import {
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { ROUTES } from '../../../constants/routes';
import router from '../../../routes';
import { useAsterAgent } from '../../perps/adapters/aster/hooks/useAsterAgent';
import { useHyperliquidAgent } from '../../perps/adapters/hyperliquid/hooks/useHyperliquidAgent';
import { useExchangeManager } from '../../perps/core/ExchangeManager';
import { EVM_WALLETS, STELLAR_WALLETS, type WalletConfig } from '../constants/Wallet';
import { useExtensionDetector } from '../hooks/useWalletConnect';
import { isSafeWalletRedirectUrl } from '../services/wallet/providerRegistry';
import { type WalletType, useWalletStore } from '../store/walletConnectStore';
import { WalletConnectFallback } from './WalletConnectFallback';

const WALLETCONNECT_ICON =
  'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRWu9CeO85RIMN2ixs9U_6YhnatWBxtCzn6L_e7QRO_CiEV1SB0LGbSXJijfHYt0N46slY&usqp=CAU';
const LAST_WALLET_STORAGE_KEY = '_sx_last_wallet_id';

function saveLastWalletId(walletId: string): void {
  try {
    localStorage.setItem(LAST_WALLET_STORAGE_KEY, walletId);
  } catch {
    // ignore storage errors
  }
}

function getLastWalletId(): string | null {
  try {
    return localStorage.getItem(LAST_WALLET_STORAGE_KEY);
  } catch {
    return null;
  }
}

function formatFriendlyAuthError(err: string): string {
  const lower = err.toLowerCase();
  if (lower.includes('reject') || lower.includes('declined') || lower.includes('4001')) {
    return 'Signature declined — tap Retry Sign when you are ready.';
  }
  if (lower.includes('timeout') || lower.includes('timed out')) {
    return "Wallet didn't respond in time — open your wallet app and tap Retry Sign.";
  }
  return err;
}

export const WalletListModal: React.FC = () => {
  const isModalOpen = useWalletStore(s => s.isModalOpen);
  if (!isModalOpen) return null;
  return <WalletListModalContent />;
};

const WalletListModalContent: React.FC = () => {
  const {
    connectedWallets,
    isModalOpen,
    closeModal,
    connectWallet,
    connectUnified,
    disconnect,
    connectionStatus,
    isAuthenticated,
    isAuthenticating,
    authError,
    authenticateEvm,
    authenticateStellar,
    pairingUri,
  } = useWalletStore(
    useShallow(s => ({
      connectedWallets: s.connectedWallets,
      isModalOpen: s.isModalOpen,
      closeModal: s.closeModal,
      connectWallet: s.connectWallet,
      connectUnified: s.connectUnified,
      disconnect: s.disconnect,
      connectionStatus: s.connectionStatus,
      isAuthenticated: s.isAuthenticated,
      isAuthenticating: s.isAuthenticating,
      authError: s.authError,
      authenticateEvm: s.authenticateEvm,
      authenticateStellar: s.authenticateStellar,
      pairingUri: s.pairingUri,
    }))
  );

  const asterAgent = useAsterAgent();
  const hyperliquidAgent = useHyperliquidAgent();
  const currentExchange = useExchangeManager(s => s.currentExchange);
  const activeAgent = currentExchange === 'hyperliquid' ? hyperliquidAgent : asterAgent;

  const [connectingWallet, setConnectingWallet] = useState<string | null>(null);
  const [disconnectingType, setDisconnectingType] = useState<WalletType | null>(null);
  const [copiedAddress, setCopiedAddress] = useState<string | null>(null);

  const copyTimerRef = useRef<number | null>(null);

  const handleCopyAddress = useCallback((address: string) => {
    if (!address || !navigator?.clipboard) return;
    navigator.clipboard.writeText(address).catch(() => undefined);
    setCopiedAddress(address);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedAddress(prev => (prev === address ? null : prev));
      copyTimerRef.current = null;
    }, 1600);
  }, []);
  const [viewMode, setViewMode] = useState<'onboarding' | 'wallets'>(() => {
    const state = useWalletStore.getState();
    const hasEvm = Boolean(state.connectedWallets.evm?.address);
    const hasStellar = Boolean(state.connectedWallets.stellar?.address);
    return (hasEvm || hasStellar) && !state.isAuthenticated ? 'onboarding' : 'wallets';
  });
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [error, setError] = useState<string | null>(null);
  const connectTimeoutRef = useRef<number | null>(null);
  const errorTimeoutRef = useRef<number | null>(null);
  const { isInstalled, discoveredExtensions } = useExtensionDetector();

  const dynamicEvmWallets = useMemo(() => {
    const list: WalletConfig[] = [...EVM_WALLETS];
    if (discoveredExtensions) {
      for (const ext of discoveredExtensions) {
        if (ext.type === 'evm') {
          // Match by id, rdns, or injectedIds to prevent duplicates when
          // EIP-6963 rdns (e.g. 'io.metamask') differs from static id ('metamask')
          const extRdns = (ext as any).rdns as string | undefined;
          const idx = list.findIndex(
            w =>
              w.id === ext.id ||
              (extRdns && (w.rdns === extRdns || w.id === extRdns)) ||
              w.injectedIds?.some(inj => ext.id.includes(inj))
          );
          if (idx !== -1) {
            list[idx] = {
              ...list[idx],
              name: ext.name || list[idx].name,
              icon: ext.icon || list[idx].icon,
              rdns: extRdns || list[idx].rdns,
            };
          } else {
            list.push({
              id: ext.id,
              name: ext.name,
              icon: ext.icon || WALLETCONNECT_ICON,
              type: 'evm',
              rdns: extRdns,
            });
          }
        }
      }
    }
    return list;
  }, [discoveredExtensions]);

  const dynamicStellarWallets = useMemo(() => {
    const list: WalletConfig[] = [...STELLAR_WALLETS];
    if (discoveredExtensions) {
      for (const ext of discoveredExtensions) {
        if (ext.type === 'stellar') {
          // Match by id, rdns, or injectedIds to prevent duplicates
          const extRdns = (ext as any).rdns as string | undefined;
          const idx = list.findIndex(
            w =>
              w.id === ext.id ||
              (extRdns && (w.rdns === extRdns || w.id === extRdns)) ||
              w.injectedIds?.some(inj => ext.id.includes(inj))
          );
          if (idx !== -1) {
            list[idx] = {
              ...list[idx],
              name: ext.name || list[idx].name,
              icon: ext.icon || list[idx].icon,
              rdns: extRdns || list[idx].rdns,
            };
          } else {
            list.push({
              id: ext.id,
              name: ext.name,
              icon: ext.icon || WALLETCONNECT_ICON,
              type: 'stellar',
              rdns: extRdns,
            });
          }
        }
      }
    }
    return list;
  }, [discoveredExtensions]);

  const activeConnectingWalletId = useMemo(() => {
    if (!connectingWallet) return null;
    if (connectingWallet === 'unified-wc') return 'walletconnect';
    if (connectingWallet === 'unified-swiftex') return 'swiftex';
    if (connectingWallet.startsWith('evm-')) return connectingWallet.replace('evm-', '');
    if (connectingWallet.startsWith('stellar-')) return connectingWallet.replace('stellar-', '');
    return connectingWallet;
  }, [connectingWallet]);

  const activeConnectingConfig = useMemo(() => {
    if (!activeConnectingWalletId) return null;
    return (
      [...dynamicEvmWallets, ...dynamicStellarWallets].find(
        w => w.id === activeConnectingWalletId
      ) || {
        id: activeConnectingWalletId,
        name: activeConnectingWalletId === 'walletconnect' ? 'WalletConnect' : 'Wallet',
        icon: WALLETCONNECT_ICON,
        type: 'evm' as any,
      }
    );
  }, [activeConnectingWalletId, dynamicEvmWallets, dynamicStellarWallets]);

  const evmConnected = Boolean(connectedWallets.evm?.address);
  const stellarConnected = Boolean(connectedWallets.stellar?.address);
  const anyConnected = evmConnected || stellarConnected;
  const isSetupDone = evmConnected ? isAuthenticated : stellarConnected ? isAuthenticated : false;

  const handleComplete = useCallback(() => {
    closeModal();
    if (window.location.pathname !== ROUTES.DASHBOARD) {
      router.navigate(ROUTES.DASHBOARD);
    }
  }, [closeModal]);

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    if (!isModalOpen || viewMode !== 'onboarding' || !isSetupDone) return;
    const timer = window.setTimeout(() => {
      handleComplete();
    }, 400);
    return () => window.clearTimeout(timer);
  }, [isModalOpen, viewMode, isSetupDone, handleComplete]);

  useEffect(() => {
    return () => {
      if (connectTimeoutRef.current) window.clearTimeout(connectTimeoutRef.current);
      if (errorTimeoutRef.current) window.clearTimeout(errorTimeoutRef.current);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const clearConnectTimeout = useCallback(() => {
    if (connectTimeoutRef.current) {
      window.clearTimeout(connectTimeoutRef.current);
      connectTimeoutRef.current = null;
    }
  }, []);

  const clearErrorTimeout = useCallback(() => {
    if (errorTimeoutRef.current) {
      window.clearTimeout(errorTimeoutRef.current);
      errorTimeoutRef.current = null;
    }
  }, []);

  const startConnectTimeout = useCallback(() => {
    clearConnectTimeout();
    connectTimeoutRef.current = window.setTimeout(() => {
      setConnectingWallet(null);
      setError('Connection timed out. Please try again.');
    }, 125_000);
  }, [clearConnectTimeout]);

  const showError = useCallback(
    (message: string) => {
      clearErrorTimeout();
      setError(message);
      errorTimeoutRef.current = window.setTimeout(() => {
        setError(null);
        errorTimeoutRef.current = null;
      }, 5000);
    },
    [clearErrorTimeout]
  );

  const handleUnifiedConnect = useCallback(async () => {
    if (connectingWallet || disconnectingType) return;
    setConnectingWallet('unified-wc');
    setError(null);
    startConnectTimeout();
    try {
      await connectUnified('walletconnect');
      saveLastWalletId('walletconnect');
      clearConnectTimeout();
      setConnectingWallet(null);

      const currentWallets = useWalletStore.getState().connectedWallets;
      const hasEvm = Boolean(currentWallets.evm?.address);
      const hasStellar = Boolean(currentWallets.stellar?.address);
      const authed = useWalletStore.getState().isAuthenticated;

      if (!useWalletStore.getState().isModalOpen) return;

      if (hasEvm || hasStellar) {
        if (!authed) {
          setViewMode('onboarding');
        } else if (hasEvm && hasStellar) {
          handleComplete();
        } else {
          setViewMode('wallets');
        }
      } else {
        setViewMode('wallets');
      }
    } catch (err: any) {
      clearConnectTimeout();
      setConnectingWallet(null);
      setViewMode('wallets');
      const msg = err?.message || '';
      if (!msg.includes('cancelled') && !msg.includes('User closed')) {
        showError(msg || 'Connection failed. Please try again.');
      }
    }
  }, [
    connectUnified,
    connectingWallet,
    disconnectingType,
    handleComplete,
    clearConnectTimeout,
    startConnectTimeout,
    showError,
  ]);

  const handleSwiftExUnifiedConnect = useCallback(async () => {
    if (connectingWallet || disconnectingType) return;
    setConnectingWallet('unified-swiftex');
    setError(null);
    startConnectTimeout();
    try {
      await connectUnified('swiftex');
      saveLastWalletId('swiftex');
      clearConnectTimeout();
      setConnectingWallet(null);

      const currentWallets = useWalletStore.getState().connectedWallets;
      const hasEvm = Boolean(currentWallets.evm?.address);
      const hasStellar = Boolean(currentWallets.stellar?.address);
      const authed = useWalletStore.getState().isAuthenticated;

      if (!useWalletStore.getState().isModalOpen) return;

      if (hasEvm || hasStellar) {
        if (!authed) {
          setViewMode('onboarding');
        } else if (hasEvm && hasStellar) {
          handleComplete();
        } else {
          setViewMode('wallets');
        }
      } else {
        setViewMode('wallets');
      }
    } catch (err: any) {
      clearConnectTimeout();
      setConnectingWallet(null);
      setViewMode('wallets');
      const msg = err?.message || '';
      if (!msg.includes('cancelled') && !msg.includes('User closed')) {
        showError(msg || 'Connection failed. Please try again.');
      }
    }
  }, [
    connectUnified,
    connectingWallet,
    disconnectingType,
    handleComplete,
    clearConnectTimeout,
    startConnectTimeout,
    showError,
  ]);

  const handleWalletClick = useCallback(
    async (wallet: WalletConfig) => {
      if (connectingWallet || disconnectingType) return;
      const key = `${wallet.type}-${wallet.id}`;
      setConnectingWallet(key);
      setError(null);
      startConnectTimeout();
      try {
        await connectWallet(wallet.type as WalletType, wallet.id);
        saveLastWalletId(wallet.id);
        clearConnectTimeout();
        setConnectingWallet(null);

        const currentWallets = useWalletStore.getState().connectedWallets;
        const isEvmReady = Boolean(currentWallets.evm?.address);
        const isStellarReady = Boolean(currentWallets.stellar?.address);
        const authed = useWalletStore.getState().isAuthenticated;

        if (!useWalletStore.getState().isModalOpen) {
          return;
        }

        if (
          (wallet.type === 'evm' && isEvmReady) ||
          (wallet.type === 'stellar' && isStellarReady)
        ) {
          if (!authed) {
            setViewMode('onboarding');
          } else {
            setViewMode('wallets');
          }
        } else {
          setViewMode('wallets');
        }
      } catch (err: any) {
        clearConnectTimeout();
        setConnectingWallet(null);
        setViewMode('wallets');
        const msg = err?.message || '';
        if (
          !msg.includes('cancelled') &&
          !msg.includes('User closed') &&
          !msg.includes('aborted')
        ) {
          showError(msg || 'Connection failed. Please try again.');
        }
      }
    },
    [
      connectWallet,
      connectingWallet,
      disconnectingType,
      clearConnectTimeout,
      startConnectTimeout,
      showError,
    ]
  );

  const handleDisconnect = useCallback(
    async (type: WalletType) => {
      if (disconnectingType || connectingWallet) return;
      setDisconnectingType(type);
      setError(null);
      try {
        await disconnect(type);
        setDisconnectingType(null);
      } catch (err: any) {
        setDisconnectingType(null);
        showError(err?.message || 'Failed to disconnect. Please try again.');
      }
    },
    [disconnect, disconnectingType, connectingWallet, showError]
  );

  const handleModalClose = useCallback(() => {
    if (
      disconnectingType ||
      connectionStatus.evm?.state === 'signing' ||
      activeAgent.deriveState === 'signing'
    )
      return;
    clearConnectTimeout();
    clearErrorTimeout();
    setConnectingWallet(null);
    setError(null);
    setViewMode('wallets');
    closeModal();
  }, [
    activeAgent.deriveState,
    clearConnectTimeout,
    clearErrorTimeout,
    closeModal,
    connectionStatus.evm?.state,
    disconnectingType,
  ]);

  const formatAddress = useCallback((addr?: string) => {
    if (!addr) return '';
    if (addr.length < 10) return addr;
    return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
  }, []);

  const getWalletConfig = useCallback(
    (type: WalletType, id: string): WalletConfig | undefined =>
      [...dynamicEvmWallets, ...dynamicStellarWallets].find(w => w.type === type && w.id === id),
    [dynamicEvmWallets, dynamicStellarWallets]
  );

  const isAnyActionInProgress = connectingWallet !== null || disconnectingType !== null;
  const isSigning =
    connectionStatus.evm?.state === 'signing' || activeAgent.deriveState === 'signing';

  const renderConnectedCard = useCallback(
    (type: WalletType) => {
      const connected = connectedWallets[type];
      if (!connected) return null;

      const config = getWalletConfig(type, connected.walletId);
      const isDisconnecting = disconnectingType === type;

      return (
        <div
          style={{
            borderColor: 'var(--color-border)',
            background: 'var(--color-bg-tertiary)',
          }}
          className="flex items-center justify-between gap-3 p-3 rounded-2xl border transition-all hover:border-[var(--color-brand-primary)]/40"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div
              style={{ background: 'var(--color-bg-secondary)' }}
              className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 border border-[var(--color-border)] shadow-sm"
            >
              {config ? (
                <img
                  src={config.icon}
                  alt={config.name}
                  className="w-7 h-7 rounded-full object-contain"
                  onError={e => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              ) : (
                <Wallet className="w-5 h-5 text-[var(--color-brand-primary)]" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span
                  style={{ color: 'var(--color-text-primary)' }}
                  className="text-xs font-semibold truncate"
                >
                  {config?.name ?? (type === 'evm' ? 'EVM Wallet' : 'Stellar Wallet')}
                </span>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              </div>
              <div className="flex items-center gap-1.5 mt-0.5">
                <p
                  style={{ color: 'var(--color-text-muted)' }}
                  className="text-[11px] font-mono truncate"
                >
                  {formatAddress(connected.address)}
                </p>
                <button
                  type="button"
                  onClick={() => handleCopyAddress(connected.address)}
                  className="text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] transition-colors shrink-0 cursor-pointer"
                  title="Copy address"
                  aria-label="Copy wallet address"
                >
                  {copiedAddress === connected.address ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleDisconnect(type)}
            disabled={isDisconnecting || isAnyActionInProgress}
            className="px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium text-[var(--color-text-muted)] hover:text-rose-400 hover:bg-rose-500/10 border border-transparent hover:border-rose-500/20 transition-all disabled:opacity-50 shrink-0 cursor-pointer"
          >
            {isDisconnecting ? 'Disconnecting…' : 'Disconnect'}
          </button>
        </div>
      );
    },
    [
      connectedWallets,
      disconnectingType,
      isAnyActionInProgress,
      copiedAddress,
      handleCopyAddress,
      formatAddress,
      getWalletConfig,
      handleDisconnect,
    ]
  );

  const renderWalletCard = useCallback(
    ({
      id,
      name,
      icon,
      badge,
      isConnecting,
      onClick,
      disabled,
      isInstalled,
      variant = 'grid',
    }: {
      id: string;
      name: string;
      icon: string;
      badge?: string;
      isConnecting: boolean;
      onClick: () => void;
      disabled: boolean;
      isInstalled?: boolean;
      variant?: 'grid' | 'unified';
    }) => {
      if (variant === 'unified') {
        return (
          <button
            key={id}
            onClick={onClick}
            disabled={disabled}
            className="flex items-center gap-3 w-full px-3 py-2.5 rounded-xl bg-[var(--color-bg-tertiary)]/80 hover:bg-[var(--color-bg-hover)] border border-[var(--color-border)]/70 hover:border-[var(--color-border-dark)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed group relative text-left cursor-pointer"
          >
            {isConnecting && (
              <div
                style={{
                  background: 'color-mix(in srgb, var(--color-bg-secondary) 85%, transparent)',
                }}
                className="absolute inset-0 flex items-center justify-center rounded-xl backdrop-blur-sm z-10"
              >
                <div className="w-4 h-4 border-2 border-[var(--color-brand-primary)] border-t-transparent rounded-full animate-spin" />
              </div>
            )}

            <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-[var(--color-bg-secondary)] border border-[var(--color-border)]/60 overflow-hidden flex-shrink-0">
              <img
                src={icon}
                alt={name}
                className="w-6 h-6 object-contain rounded"
                onError={e => {
                  e.currentTarget.style.display = 'none';
                  const p = e.currentTarget.parentElement;
                  if (p) {
                    p.textContent = name[0];
                    p.style.color = 'var(--color-text-muted)';
                    p.style.fontWeight = '600';
                    p.style.fontSize = '0.9rem';
                  }
                }}
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-[var(--color-text-primary)]">{name}</span>
                {badge && (
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-400 leading-none">
                    {badge}
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--color-text-muted)] leading-snug">
                {id === 'unified-swiftex' ? 'EVM & Stellar' : 'EVM & Stellar · QR code'}
              </p>
            </div>

            <ChevronRight className="w-4 h-4 text-[var(--color-text-muted)] group-hover:text-[var(--color-text-primary)] transition-colors flex-shrink-0" />
          </button>
        );
      }

      return (
        <button
          key={id}
          onClick={onClick}
          disabled={disabled}
          className="flex items-center gap-3 w-full px-3 py-2 rounded-xl hover:bg-[var(--color-bg-tertiary)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed group relative text-left cursor-pointer"
        >
          {isConnecting && (
            <div
              style={{
                background: 'color-mix(in srgb, var(--color-bg-secondary) 85%, transparent)',
              }}
              className="absolute inset-0 flex items-center justify-center rounded-xl backdrop-blur-sm z-10"
            >
              <div className="w-4 h-4 border-2 border-[var(--color-brand-primary)] border-t-transparent rounded-full animate-spin" />
            </div>
          )}

          <div className="relative flex-shrink-0">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-[var(--color-bg-tertiary)] border border-[var(--color-border)]/50 overflow-hidden">
              <img
                src={icon}
                alt={name}
                className="w-5 h-5 object-contain rounded"
                onError={e => {
                  e.currentTarget.style.display = 'none';
                  const p = e.currentTarget.parentElement;
                  if (p) {
                    p.textContent = name[0];
                    p.style.color = 'var(--color-text-muted)';
                    p.style.fontWeight = '600';
                    p.style.fontSize = '0.85rem';
                  }
                }}
              />
            </div>
          </div>

          <span className="text-sm font-medium text-[var(--color-text-primary)] flex-1 truncate">
            {name}
          </span>

          <div className="flex items-center gap-2 flex-shrink-0">
            {badge && (
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[var(--color-bg-tertiary)] text-[var(--color-text-secondary)]">
                {badge}
              </span>
            )}
            {isInstalled && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" title="Installed" />
            )}
          </div>
        </button>
      );
    },
    []
  );

  const renderWalletGrid = useCallback(
    (wallets: WalletConfig[], disabled: boolean) => {
      const lastId = getLastWalletId();
      const sorted = lastId
        ? [...wallets].sort((a, b) => (a.id === lastId ? -1 : b.id === lastId ? 1 : 0))
        : wallets;
      return (
        <div className="space-y-0.5">
          {sorted.map(wallet => {
            const key = `${wallet.type}-${wallet.id}`;
            const isWalletInstalled = isInstalled(wallet.id);
            return renderWalletCard({
              id: key,
              name: wallet.name,
              icon: wallet.icon,
              badge: lastId === wallet.id ? 'Recent' : undefined,
              isInstalled: isWalletInstalled,
              isConnecting: connectingWallet === key,
              onClick: () => handleWalletClick(wallet),
              disabled,
              variant: 'grid',
            });
          })}
        </div>
      );
    },
    [connectingWallet, handleWalletClick, renderWalletCard, isInstalled]
  );

  const renderOnboardingView = () => {
    const activeWallet = connectedWallets.evm?.address
      ? connectedWallets.evm
      : connectedWallets.stellar?.address
        ? connectedWallets.stellar
        : null;

    if (!activeWallet || !activeWallet.address) {
      return (
        <div className="text-center py-6 space-y-3">
          <p style={{ color: 'var(--color-text-muted)' }} className="text-xs">
            No active wallet connection found. Please select a wallet to connect.
          </p>
          <button
            onClick={() => setViewMode('wallets')}
            style={{ background: 'var(--color-brand-primary)', color: '#fff' }}
            className="px-4 py-2 rounded-xl text-xs font-semibold hover:opacity-90 transition-opacity"
          >
            Back to Wallet List
          </button>
        </div>
      );
    }

    const config = getWalletConfig(activeWallet.type, activeWallet.walletId);

    return (
      <div className="space-y-5 pt-1 animate-fade-in">
        <div className="text-center pb-1">
          <h3 style={{ color: 'var(--color-text-primary)' }} className="text-base font-semibold">
            {isSetupDone ? 'Account Ready' : 'Setting Up Your Trading Account'}
          </h3>
          <p style={{ color: 'var(--color-text-muted)' }} className="text-xs mt-1">
            {isSetupDone
              ? 'Your wallet is securely connected.'
              : 'Complete the steps below to authenticate.'}
          </p>
        </div>

        <div
          style={{
            background: 'var(--color-bg-tertiary)',
            borderColor: 'var(--color-border)',
          }}
          className="p-4 rounded-2xl border space-y-4 shadow-sm"
        >
          <div className="flex items-start gap-3.5">
            <div className="flex flex-col items-center">
              <div className="w-6 h-6 rounded-full bg-emerald-500 text-black flex items-center justify-center flex-shrink-0 shadow-sm shadow-emerald-500/20">
                <Check className="w-3.5 h-3.5 stroke-[3]" />
              </div>
              <div className="w-0.5 h-8 my-1 bg-emerald-500/40" />
            </div>

            <div className="flex-1 pb-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: '#10b981' }} className="text-xs font-semibold">
                  1. Wallet Connected
                </span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  Connected
                </span>
              </div>
              <div
                style={{ color: 'var(--color-text-muted)' }}
                className="text-xs font-mono mt-0.5 space-y-0.5"
              >
                {connectedWallets.evm?.address && (
                  <p className="truncate">EVM • {formatAddress(connectedWallets.evm.address)}</p>
                )}
                {connectedWallets.stellar?.address && (
                  <p className="truncate">
                    Stellar • {formatAddress(connectedWallets.stellar.address)}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-start gap-3.5">
            <div className="flex flex-col items-center">
              <div
                style={{
                  borderColor: isAuthenticated
                    ? '#10b981'
                    : isAuthenticating
                      ? 'var(--color-brand-primary)'
                      : 'var(--color-border)',
                  background: isAuthenticated
                    ? '#10b981'
                    : isAuthenticating
                      ? 'color-mix(in srgb, var(--color-brand-primary) 15%, transparent)'
                      : 'transparent',
                }}
                className="w-6 h-6 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-colors"
              >
                {isAuthenticated ? (
                  <Check className="w-3.5 h-3.5 text-black stroke-[3]" />
                ) : isAuthenticating ? (
                  <div className="w-3 h-3 border-2 border-[var(--color-brand-primary)] border-t-transparent rounded-full animate-spin" />
                ) : (
                  <ShieldCheck className="w-3 h-3 text-[var(--color-text-muted)]" />
                )}
              </div>
            </div>

            <div className="flex-1 pb-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span
                  style={{
                    color: isAuthenticated ? '#10b981' : 'var(--color-text-primary)',
                  }}
                  className="text-xs font-semibold"
                >
                  2. Sign In to SwiftEx
                </span>
                {!isAuthenticated && (
                  <div>
                    {isAuthenticating ? (
                      <span className="text-[11px] font-medium text-[var(--color-brand-primary)] animate-pulse flex items-center gap-1">
                        Waiting in {config?.name ?? 'wallet'}...
                      </span>
                    ) : (
                      <button
                        onClick={() =>
                          activeWallet?.type === 'stellar'
                            ? authenticateStellar()
                            : authenticateEvm()
                        }
                        disabled={isAnyActionInProgress}
                        style={{ color: 'var(--color-brand-primary)' }}
                        className="text-xs font-semibold hover:underline"
                      >
                        {authError ? 'Retry Sign' : 'Sign In'}
                      </button>
                    )}
                  </div>
                )}
              </div>
              <p style={{ color: 'var(--color-text-muted)' }} className="text-xs mt-0.5">
                {isAuthenticated
                  ? 'Wallet ownership verified.'
                  : activeWallet?.type === 'stellar'
                    ? 'This is only a login signature. No fee, no payment.'
                    : `Confirm the signature request in ${config?.name ?? 'your wallet'} to verify ownership.`}
              </p>
              {isAuthenticating &&
                !isAuthenticated &&
                !isInstalled(activeWallet.walletId) &&
                (activeWallet.peerRedirect?.native || activeWallet.peerRedirect?.universal) && (
                  <button
                    type="button"
                    onClick={() => {
                      const href =
                        activeWallet.peerRedirect?.universal || activeWallet.peerRedirect?.native;
                      if (href && isSafeWalletRedirectUrl(href)) {
                        window.open(href, '_blank', 'noopener');
                      }
                    }}
                    className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[var(--color-brand-primary)]/15 text-[var(--color-brand-primary)] hover:bg-[var(--color-brand-primary)]/25 transition-colors"
                  >
                    <span>Open {config?.name ?? 'Wallet'}</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              {authError && !isAuthenticated && (
                <div className="mt-1.5 p-2 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-[11px]">
                  {formatFriendlyAuthError(authError)}
                </div>
              )}
            </div>
          </div>
        </div>

        {isSetupDone ? (
          <div className="pt-2 text-center animate-fade-in">
            <p className="text-xs text-emerald-400 font-medium flex items-center justify-center gap-1.5 animate-pulse">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Setup complete • Redirecting to dashboard...</span>
            </p>
          </div>
        ) : (
          <div className="pt-2 text-center">
            <button
              onClick={handleModalClose}
              style={{ color: 'var(--color-text-muted)' }}
              className="text-xs hover:opacity-80 transition-opacity"
            >
              Skip for now (stay connected)
            </button>
          </div>
        )}
      </div>
    );
  };

  if (!isModalOpen) return null;

  const isUnifiedConnecting =
    connectingWallet === 'unified-wc' || connectingWallet === 'unified-swiftex';
  const isReownOverlayActive =
    isUnifiedConnecting ||
    connectingWallet === 'evm-walletconnect' ||
    connectingWallet === 'stellar-walletconnect';

  const filteredEvmWallets =
    !evmConnected && !stellarConnected
      ? dynamicEvmWallets.filter(w => w.id !== 'swiftex')
      : dynamicEvmWallets;
  const filteredStellarWallets =
    !evmConnected && !stellarConnected
      ? dynamicStellarWallets.filter(w => w.id !== 'swiftex')
      : dynamicStellarWallets;

  return (
    <div
      className={`fixed inset-0 z-[60] flex items-end md:items-center justify-center transition-opacity duration-150 ${
        isReownOverlayActive ? 'opacity-0 pointer-events-none' : 'opacity-100 animate-fade-in'
      }`}
      style={{ background: 'rgba(0,0,0,0.68)', backdropFilter: 'blur(6px)' }}
      onClick={handleModalClose}
    >
      <div
        style={{
          background: 'var(--color-bg-secondary)',
          borderColor: 'var(--color-border)',
        }}
        className={`w-full md:w-[390px] rounded-t-3xl md:rounded-2xl shadow-2xl max-h-[86vh] flex flex-col border ${
          isMobile ? 'animate-slide-up' : 'animate-fade-in'
        }`}
        onClick={e => e.stopPropagation()}
      >
        {isMobile && (
          <div className="pt-2.5 pb-1 flex justify-center flex-shrink-0">
            <div
              style={{ background: 'var(--color-border-dark)' }}
              className="w-10 h-1 rounded-full"
            />
          </div>
        )}

        {/* Modal Header */}
        <div
          style={{ borderColor: 'var(--color-border)' }}
          className="flex items-center justify-between px-6 py-4 border-b flex-shrink-0"
        >
          <div className="flex items-center gap-2.5">
            {viewMode === 'onboarding' && (
              <button
                onClick={() => setViewMode('wallets')}
                style={{ color: 'var(--color-text-muted)' }}
                className="p-1 -ml-1 rounded-lg hover:bg-[var(--color-bg-hover)] transition-colors"
                title="Wallet List"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div>
              <h2
                style={{ color: 'var(--color-text-primary)' }}
                className="text-base font-bold tracking-tight"
              >
                {viewMode === 'onboarding'
                  ? 'Account Setup'
                  : anyConnected
                    ? 'Connected Wallets'
                    : 'Connect Wallet'}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleModalClose}
              disabled={isAnyActionInProgress || isSigning}
              style={{ color: 'var(--color-text-muted)' }}
              className="p-1.5 rounded-xl hover:bg-[var(--color-bg-hover)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {error && (
          <div
            style={{
              background: 'var(--color-danger-bg)',
              borderColor: 'var(--color-danger)',
              color: 'var(--color-danger)',
            }}
            className="mx-6 mt-3 p-3 rounded-xl border text-xs text-center animate-fade-in font-medium"
          >
            {error}
          </div>
        )}

        <div className="px-4 py-4 overflow-y-auto scrollbar-none space-y-4 flex-1">
          {viewMode === 'onboarding' ? (
            renderOnboardingView()
          ) : (
            <>
              {anyConnected && (
                <div className="space-y-3">
                  {evmConnected && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--color-text-muted)]">
                          EVM Wallet
                        </span>
                        {!isSetupDone && (
                          <button
                            onClick={() => setViewMode('onboarding')}
                            className="text-[11px] font-semibold text-amber-400 hover:underline"
                          >
                            Complete Setup →
                          </button>
                        )}
                      </div>
                      {renderConnectedCard('evm')}
                    </div>
                  )}

                  {stellarConnected && (
                    <div className="space-y-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--color-text-muted)]">
                        Stellar Wallet
                      </span>
                      {renderConnectedCard('stellar')}
                    </div>
                  )}
                </div>
              )}

              {(!evmConnected || !stellarConnected) && (
                <div className="space-y-4">
                  {!evmConnected && !stellarConnected && (
                    <div className="space-y-2">
                      {renderWalletCard({
                        id: 'unified-swiftex',
                        name: 'SwiftEx Wallet',
                        icon: '/logo.png',
                        badge: 'Recommended',
                        isConnecting: connectingWallet === 'unified-swiftex',
                        onClick: handleSwiftExUnifiedConnect,
                        disabled: isAnyActionInProgress,
                        variant: 'unified',
                      })}
                      {renderWalletCard({
                        id: 'unified-wc',
                        name: 'WalletConnect',
                        icon: WALLETCONNECT_ICON,
                        isConnecting: connectingWallet === 'unified-wc',
                        onClick: handleUnifiedConnect,
                        disabled: isAnyActionInProgress,
                        variant: 'unified',
                      })}
                    </div>
                  )}

                  {!evmConnected && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between px-3 pb-1">
                        <span className="text-[11px] font-medium text-[var(--color-text-muted)] uppercase tracking-wider">
                          {stellarConnected ? 'Add EVM Wallet' : 'EVM'}
                        </span>
                      </div>
                      {renderWalletGrid(filteredEvmWallets, isAnyActionInProgress)}
                    </div>
                  )}

                  {!stellarConnected && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between px-3 pb-1">
                        <span className="text-[11px] font-medium text-[var(--color-text-muted)] uppercase tracking-wider">
                          {evmConnected ? 'Add Stellar Wallet' : 'Stellar'}
                        </span>
                      </div>
                      {renderWalletGrid(filteredStellarWallets, isAnyActionInProgress)}
                    </div>
                  )}
                </div>
              )}

              {anyConnected && isSetupDone && (
                <div className="pt-2">
                  <button
                    onClick={handleComplete}
                    style={{ background: 'var(--color-brand-primary)', color: '#fff' }}
                    className="w-full py-3 px-4 rounded-xl text-sm font-semibold hover:opacity-90 transition-opacity flex items-center justify-center gap-2 shadow-md"
                  >
                    Start Trading
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {connectingWallet && !isSigning && (
          <div
            style={{ background: 'color-mix(in srgb, var(--color-bg-secondary) 96%, transparent)' }}
            className="absolute inset-0 flex items-center justify-center rounded-t-3xl md:rounded-3xl backdrop-blur-sm z-20 p-6"
          >
            <div className="text-center w-full max-w-xs flex flex-col items-center">
              <div className="relative mb-4">
                <div
                  style={{
                    background: 'var(--color-bg-tertiary)',
                    borderColor: 'var(--color-border)',
                  }}
                  className="w-16 h-16 rounded-2xl flex items-center justify-center border shadow-md p-2"
                >
                  {activeConnectingConfig?.icon ? (
                    <img
                      src={activeConnectingConfig.icon}
                      alt={activeConnectingConfig.name}
                      className="w-full h-full object-contain rounded-xl"
                      onError={e => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                  ) : (
                    <Wallet className="w-8 h-8 text-[var(--color-brand-primary)]" />
                  )}
                </div>
                <div
                  style={{
                    borderColor: 'var(--color-brand-primary)',
                    borderTopColor: 'transparent',
                  }}
                  className="absolute -inset-1.5 border-2 rounded-2xl animate-spin pointer-events-none"
                />
              </div>

              <h4
                style={{ color: 'var(--color-text-primary)' }}
                className="font-bold text-base mb-1"
              >
                {activeConnectingConfig
                  ? `Connecting to ${activeConnectingConfig.name}`
                  : 'Connecting Wallet...'}
              </h4>

              <div className="w-full mt-2">
                <WalletConnectFallback
                  walletConfig={activeConnectingConfig}
                  pairingUri={pairingUri}
                  isMobile={isMobile}
                  error={error}
                  isExtension={
                    activeConnectingWalletId ? isInstalled(activeConnectingWalletId) : false
                  }
                  onRetry={() => {
                    if (activeConnectingWalletId) {
                      const w = [...dynamicEvmWallets, ...dynamicStellarWallets].find(
                        x => x.id === activeConnectingWalletId
                      );
                      if (w) handleWalletClick(w);
                    }
                  }}
                  onCancel={handleModalClose}
                />
              </div>

              <button
                onClick={handleModalClose}
                style={{ color: 'var(--color-text-muted)', background: 'var(--color-bg-tertiary)' }}
                className="px-4 py-1.5 rounded-xl text-xs hover:opacity-80 transition-opacity mt-3"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
