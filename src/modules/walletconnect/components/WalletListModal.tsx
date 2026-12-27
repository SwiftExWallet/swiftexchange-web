import { ArrowLeft, Check, Copy, ShieldCheck, Sparkles, Wallet, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';

import { ROUTES } from '../../../constants/routes';
import router from '../../../routes';
import { useAsterAgent } from '../../perps/adapters/aster/hooks/useAsterAgent';
import { useHyperliquidAgent } from '../../perps/adapters/hyperliquid/hooks/useHyperliquidAgent';
import { useExchangeManager } from '../../perps/core/ExchangeManager';
import { EVM_WALLETS, STELLAR_WALLETS, type WalletConfig } from '../constants/Wallet';
import { useExtensionDetector } from '../hooks/useWalletConnect';
import { type WalletType, useWalletStore } from '../store/walletConnectStore';
import { WalletConnectFallback } from './WalletConnectFallback';

const WALLETCONNECT_ICON =
  'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRWu9CeO85RIMN2ixs9U_6YhnatWBxtCzn6L_e7QRO_CiEV1SB0LGbSXJijfHYt0N46slY&usqp=CAU';

export const WalletListModal: React.FC = () => {
  const isModalOpen = useWalletStore(s => s.isModalOpen);
  if (!isModalOpen) return null;
  return <WalletListModalContent />;
};

const WalletListModalContent: React.FC = () => {
  const { t } = useTranslation('trading');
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

  const handleCopyAddress = useCallback((address: string) => {
    if (!address || !navigator?.clipboard) return;
    navigator.clipboard.writeText(address).catch(() => undefined);
    setCopiedAddress(address);
    window.setTimeout(() => setCopiedAddress(prev => (prev === address ? null : prev)), 1600);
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
    }, 600);
    return () => window.clearTimeout(timer);
  }, [isModalOpen, viewMode, isSetupDone, handleComplete]);

  useEffect(() => {
    return () => {
      if (connectTimeoutRef.current) window.clearTimeout(connectTimeoutRef.current);
      if (errorTimeoutRef.current) window.clearTimeout(errorTimeoutRef.current);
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
      clearConnectTimeout();
      setConnectingWallet(null);

      const currentWallets = useWalletStore.getState().connectedWallets;
      if (
        useWalletStore.getState().isModalOpen &&
        (currentWallets.evm?.address || currentWallets.stellar?.address)
      ) {
        if (!useWalletStore.getState().isAuthenticated) {
          setViewMode('onboarding');
        } else {
          handleComplete();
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
      clearConnectTimeout();
      setConnectingWallet(null);

      const currentWallets = useWalletStore.getState().connectedWallets;
      if (
        useWalletStore.getState().isModalOpen &&
        (currentWallets.evm?.address || currentWallets.stellar?.address)
      ) {
        if (!useWalletStore.getState().isAuthenticated) {
          setViewMode('onboarding');
        } else {
          handleComplete();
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
        clearConnectTimeout();
        setConnectingWallet(null);

        const currentWallets = useWalletStore.getState().connectedWallets;
        const isEvmReady = Boolean(currentWallets.evm?.address);
        const isStellarReady = Boolean(currentWallets.stellar?.address);

        if (!useWalletStore.getState().isModalOpen) {
          return;
        }

        if (
          (wallet.type === 'evm' && isEvmReady) ||
          (wallet.type === 'stellar' && isStellarReady)
        ) {
          if (!useWalletStore.getState().isAuthenticated) {
            setViewMode('onboarding');
          } else {
            handleComplete();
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
      handleComplete,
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
            style={{
              borderColor: 'color-mix(in srgb, #3b82f6 35%, var(--color-border))',
              background: 'color-mix(in srgb, var(--color-bg-secondary) 88%, #3b82f6 6%)',
            }}
            className="flex items-center gap-3 p-3 rounded-2xl border hover:border-blue-400 hover:shadow-[0_0_18px_rgba(59,130,246,0.3)] hover:bg-[color-mix(in_srgb,var(--color-bg-secondary)_75%,#3b82f6_12%)] transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed group relative w-full text-left"
          >
            {isConnecting && (
              <div
                style={{
                  background: 'color-mix(in srgb, var(--color-bg-secondary) 85%, transparent)',
                }}
                className="absolute inset-0 flex items-center justify-center rounded-2xl backdrop-blur-sm z-10"
              >
                <div
                  style={{
                    borderColor: '#3b82f6',
                    borderTopColor: 'transparent',
                  }}
                  className="w-5 h-5 border-2 rounded-full animate-spin"
                />
              </div>
            )}

            <div
              style={{ background: 'var(--color-bg-tertiary)' }}
              className="w-12 h-12 rounded-xl flex items-center justify-center p-1 border border-blue-500/30 shadow-sm group-hover:scale-105 group-hover:border-blue-400 transition-all flex-shrink-0"
            >
              <img
                src={icon}
                alt={name}
                className="w-10 h-10 object-contain rounded-lg"
                onError={e => {
                  e.currentTarget.style.display = 'none';
                  const p = e.currentTarget.parentElement;
                  if (p) {
                    p.textContent = name[0];
                    p.style.color = 'var(--color-text-muted)';
                    p.style.fontWeight = '700';
                    p.style.fontSize = '1.1rem';
                  }
                }}
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1.5">
                <span
                  style={{ color: 'var(--color-text-primary)' }}
                  className="text-xs font-bold truncate group-hover:text-blue-300 transition-colors"
                >
                  {name}
                </span>
                {badge && (
                  <span className="text-[8px] font-bold px-1.5 py-0.5 rounded-md bg-blue-500/20 text-blue-300 border border-blue-500/40 uppercase tracking-wider leading-none shadow-[0_0_8px_rgba(59,130,246,0.35)] flex-shrink-0">
                    {badge}
                  </span>
                )}
              </div>
              <p className="text-[10px] text-blue-300/80 font-medium truncate mt-0.5">
                EVM + Stellar Dual
              </p>
            </div>
          </button>
        );
      }

      // Icon-first grid card with big icon and reduced padding
      return (
        <button
          key={id}
          onClick={onClick}
          disabled={disabled}
          style={{
            borderColor: 'var(--color-border)',
            background: 'var(--color-bg-tertiary)',
          }}
          className="flex flex-col items-center justify-center gap-2 p-2.5 rounded-2xl border hover:border-[var(--color-brand-primary)] hover:bg-[color-mix(in_srgb,var(--color-brand-primary)_8%,transparent)] hover:shadow-lg transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed group relative aspect-square"
        >
          {isConnecting && (
            <div
              style={{
                background: 'color-mix(in srgb, var(--color-bg-secondary) 85%, transparent)',
              }}
              className="absolute inset-0 flex items-center justify-center rounded-2xl backdrop-blur-sm z-10"
            >
              <div
                style={{
                  borderColor: 'var(--color-brand-primary)',
                  borderTopColor: 'transparent',
                }}
                className="w-5 h-5 border-2 rounded-full animate-spin"
              />
            </div>
          )}

          <div className="relative flex items-center justify-center">
            <div
              style={{ background: 'var(--color-bg-secondary)' }}
              className="w-14 h-14 rounded-2xl flex items-center justify-center p-1 border border-[var(--color-border)] shadow-sm group-hover:scale-105 group-hover:border-[var(--color-brand-primary)]/50 transition-all flex-shrink-0"
            >
              <img
                src={icon}
                alt={name}
                className="w-11 h-11 object-contain rounded-xl"
                onError={e => {
                  e.currentTarget.style.display = 'none';
                  const p = e.currentTarget.parentElement;
                  if (p) {
                    p.textContent = name[0];
                    p.style.color = 'var(--color-text-muted)';
                    p.style.fontWeight = '700';
                    p.style.fontSize = '1.2rem';
                  }
                }}
              />
            </div>
            {isInstalled && (
              <span
                className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[var(--color-bg-secondary)] shadow-sm"
                title="Installed"
              />
            )}
          </div>

          <span
            style={{ color: 'var(--color-text-primary)' }}
            className="text-[11px] font-semibold text-center leading-tight line-clamp-1 group-hover:text-[var(--color-brand-primary)] transition-colors px-1 w-full"
          >
            {name}
          </span>
        </button>
      );
    },
    []
  );

  const renderWalletGrid = useCallback(
    (wallets: WalletConfig[], disabled: boolean) => (
      <div className="grid grid-cols-4 gap-2.5">
        {wallets.map(wallet => {
          const key = `${wallet.type}-${wallet.id}`;
          const isWalletInstalled = isInstalled(wallet.id);
          return renderWalletCard({
            id: key,
            name: wallet.name,
            icon: wallet.icon,
            isInstalled: isWalletInstalled,
            isConnecting: connectingWallet === key,
            onClick: () => handleWalletClick(wallet),
            disabled,
            variant: 'grid',
          });
        })}
      </div>
    ),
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
              <p
                style={{ color: 'var(--color-text-muted)' }}
                className="text-xs font-mono mt-0.5 truncate"
              >
                {config?.name ?? 'Wallet'} •{' '}
                {activeWallet ? formatAddress(activeWallet.address) : ''}
              </p>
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
                        Signing in wallet...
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
                    : 'Confirm the signature request in your wallet to verify ownership.'}
              </p>
              {authError && !isAuthenticated && (
                <div className="mt-1.5 p-2 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-[11px]">
                  {authError}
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
              Cancel and finish later
            </button>
          </div>
        )}
      </div>
    );
  };

  if (!isModalOpen) return null;

  const isUnifiedConnecting = connectingWallet === 'unified-wc';

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end md:items-center justify-center animate-fade-in"
      style={{ background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(8px)' }}
      onClick={handleModalClose}
    >
      <div
        style={{
          background: 'var(--color-bg-secondary)',
          borderColor: 'var(--color-border)',
        }}
        className={`w-full md:w-[480px] rounded-t-3xl md:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col border ${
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
                  ? t('wallet.accountSetup')
                  : anyConnected
                    ? t('wallet.connectedWallets')
                    : t('wallet.connectWallet')}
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

        <div className="p-6 overflow-y-auto scrollbar-thin space-y-5 flex-1">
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
                          {t('wallet.evmWallet')}
                        </span>
                        {!isSetupDone && (
                          <button
                            onClick={() => setViewMode('onboarding')}
                            className="text-[11px] font-semibold text-amber-400 hover:underline"
                          >
                            {t('wallet.completeSetup')}
                          </button>
                        )}
                      </div>
                      {renderConnectedCard('evm')}
                    </div>
                  )}

                  {stellarConnected && (
                    <div className="space-y-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--color-text-muted)]">
                        {t('wallet.stellarWallet')}
                      </span>
                      {renderConnectedCard('stellar')}
                    </div>
                  )}
                </div>
              )}

              {(!evmConnected || !stellarConnected) && (
                <div className="space-y-5">
                  {!evmConnected && !stellarConnected && (
                    <div className="relative p-[1.5px] rounded-2xl overflow-hidden shadow-[0_0_28px_-4px_rgba(59,130,246,0.28)]">
                      <div className="absolute -inset-[150%] animate-[spin_7s_linear_infinite] bg-[conic-gradient(from_0deg_at_50%_50%,transparent_0%,rgba(59,130,246,0.05)_15%,rgba(96,165,250,0.85)_35%,rgba(147,197,253,1)_45%,rgba(99,102,241,0.7)_55%,rgba(59,130,246,0.05)_75%,transparent_100%)] opacity-95 will-change-transform" />
                      <div
                        style={{
                          background:
                            'color-mix(in srgb, var(--color-bg-secondary) 95%, #1e3a8a 5%)',
                        }}
                        className="relative rounded-2xl p-3.5 space-y-3"
                      >
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-blue-300">
                            {t('wallet.unifiedMultiChain')}
                          </h3>
                          <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/40 uppercase tracking-wider shadow-[0_0_10px_rgba(59,130,246,0.3)]">
                            {t('wallet.recommended')}
                          </span>
                        </div>
                        <p style={{ color: 'var(--color-text-muted)' }} className="text-xs">
                          {t('wallet.unifiedDesc')}
                        </p>

                        <div className="grid grid-cols-2 gap-2.5 pt-0.5">
                          {renderWalletCard({
                            id: 'unified-swiftex',
                            name: 'SwiftEx Wallet',
                            icon: '/logo.png',
                            badge: 'REC',
                            isConnecting: connectingWallet === 'unified-swiftex',
                            onClick: handleSwiftExUnifiedConnect,
                            disabled: isAnyActionInProgress,
                            variant: 'unified',
                          })}

                          {renderWalletCard({
                            id: 'unified-wc',
                            name: 'WalletConnect',
                            icon: WALLETCONNECT_ICON,
                            isConnecting: isUnifiedConnecting,
                            onClick: handleUnifiedConnect,
                            disabled: isAnyActionInProgress,
                            variant: 'unified',
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  {!evmConnected && (
                    <div className="space-y-2.5">
                      <div>
                        <h3
                          style={{ color: 'var(--color-text-primary)' }}
                          className="text-xs font-bold uppercase tracking-wider"
                        >
                          {t('wallet.evmWallets')}
                        </h3>
                        <p style={{ color: 'var(--color-text-muted)' }} className="text-xs mt-0.5">
                          {t('wallet.evmWalletsDesc')}
                        </p>
                      </div>
                      {renderWalletGrid(dynamicEvmWallets, isAnyActionInProgress)}
                    </div>
                  )}

                  {!stellarConnected && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3
                            style={{ color: 'var(--color-text-primary)' }}
                            className="text-xs font-bold uppercase tracking-wider"
                          >
                            {evmConnected
                              ? t('wallet.addStellarWallet')
                              : t('wallet.stellarWallets')}
                          </h3>
                          <p
                            style={{ color: 'var(--color-text-muted)' }}
                            className="text-xs mt-0.5"
                          >
                            {t('wallet.stellarWalletsDesc')}
                          </p>
                        </div>
                        {evmConnected && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20">
                            {t('wallet.multiChain')}
                          </span>
                        )}
                      </div>
                      {renderWalletGrid(dynamicStellarWallets, isAnyActionInProgress)}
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
                    {t('wallet.startTrading')}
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
