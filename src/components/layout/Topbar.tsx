import { Bell, Droplets, Flame, Menu } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';

import { ROUTES } from '../../constants/routes';
import { useRouteMaintenanceMap } from '../../hooks/useRouteMaintenance';
import { FundWalletModal } from '../../modules/commonfeature/components/FundWalletModal';
import { ConnectWalletButton } from '../../modules/walletconnect/components/ConnectWalletButton';
import NetworkSwitch from '../../modules/walletconnect/components/NetworkSwitch';
import { useWalletConnect } from '../../modules/walletconnect/hooks/useWalletConnect';
import { hasStoredAgentKey } from '../../modules/walletconnect/services/asterAgentKeyManager';
import { useWalletStore } from '../../modules/walletconnect/store/walletConnectStore';
import { useNotificationStore } from '../../store/notificationStore';
import ThemeToggle from '../../utils/ThemeToggle';
import { LanguageSwitcher } from '../common/LanguageSwitcher';

const Topbar: React.FC = () => {
  const { t } = useTranslation('common');
  const { connectedWallets, isRestoringSession } = useWalletConnect();
  const currentNetwork = useWalletStore(state => state.network);
  const navigate = useNavigate();
  const loc = useLocation();
  const routeMaintenanceMap = useRouteMaintenanceMap();
  const hasRedirected = useRef(false);

  const { notifications, setGlobalPanelOpen } = useNotificationStore(
    useShallow(s => ({
      notifications: s.notifications,
      setGlobalPanelOpen: s.setGlobalPanelOpen,
    }))
  );
  const unreadCount = useMemo(() => notifications.filter(n => !n.read).length, [notifications]);

  const isAnyWalletConnected = Object.keys(connectedWallets).length > 0;

  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isFundModalOpen, setIsFundModalOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const cb = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setIsMoreOpen(false);
      }
    };
    if (isMoreOpen) document.addEventListener('mousedown', cb);
    return () => document.removeEventListener('mousedown', cb);
  }, [isMoreOpen]);

  useEffect(() => {
    if (isRestoringSession) return;

    if (isAnyWalletConnected && !hasRedirected.current && loc.pathname === ROUTES.HOME) {
      hasRedirected.current = true;
      if (connectedWallets.evm && hasStoredAgentKey()) {
        navigate(ROUTES.TRADING_PERPS);
      } else {
        navigate(ROUTES.DASHBOARD);
      }
    }
  }, [isAnyWalletConnected, isRestoringSession, navigate, loc.pathname, connectedWallets]);

  return (
    <>
      <header className="sticky top-0 z-50 h-14 w-full bg-[var(--color-bg-primary)]/90 backdrop-blur-xl border-b border-[var(--color-border)]/50 flex items-center justify-between gap-2 px-2.5 sm:px-5 select-none transition-colors">
        {/* Left side: Hamburger on mobile + Brand / Quick Navigation */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0 relative z-20">
          <button
            type="button"
            id="hamburger-btn"
            onClick={() => window.dispatchEvent(new CustomEvent('sidebar:toggle'))}
            className="lg:hidden flex items-center justify-center w-9 h-9 rounded-lg text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-tertiary)] transition-colors shrink-0 cursor-pointer"
            aria-label={t('nav.toggleNavigation')}
          >
            <Menu size={18} />
          </button>

          {/* Quick Exchange Nav Pills (Desktop) */}
          <div className="hidden md:flex items-center gap-1 bg-[var(--color-bg-tertiary)]/50 p-0.5 rounded-lg border border-[var(--color-border)]/30 text-xs font-medium">
            {[
              { label: t('nav.spot'), href: ROUTES.TRADING_STELLAR },
              { label: t('nav.perps'), href: ROUTES.TRADING_PERPS, isHot: true },
              { label: t('nav.swap'), href: ROUTES.TRADING_EVM_SWAP },
              { label: t('nav.markets'), href: ROUTES.MARKETS },
              { label: t('nav.earn'), href: ROUTES.EARN },
            ].map(tab => {
              const isActive = loc.pathname === tab.href;
              const maint = routeMaintenanceMap[tab.href];
              const hasMaint = maint && maint.state !== 'none';
              return (
                <button
                  key={tab.href}
                  onClick={() => navigate(tab.href)}
                  title={maint?.tooltip || tab.label}
                  className={`relative px-2.5 py-1 rounded-md transition-all cursor-pointer flex items-center gap-1 ${
                    isActive
                      ? 'bg-[var(--color-bg-primary)] text-[var(--color-text-primary)] shadow-sm font-semibold'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-primary)]/40'
                  }`}
                >
                  <span>{tab.label}</span>
                  {hasMaint ? (
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        maint.status === 'down' ? 'bg-rose-400' : 'bg-amber-400'
                      }`}
                    />
                  ) : tab.isHot ? (
                    <Flame size={12} className="text-orange-400 fill-orange-400 shrink-0" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right side: Network Switch, Faucet (Testnet), Connect Wallet, Language, Theme, Notifications */}
        <div className="flex items-center justify-end gap-1.5 sm:gap-2.5 min-w-0 relative z-10">
          <NetworkSwitch />

          {currentNetwork === 'testnet' && (
            <button
              type="button"
              onClick={() => setIsFundModalOpen(true)}
              className="flex items-center justify-center gap-1.5 h-8 px-2 sm:px-2.5 rounded-lg bg-[var(--color-bg-tertiary)]/70 hover:bg-[var(--color-bg-tertiary)] border border-[var(--color-border)]/70 text-[var(--color-text-primary)] text-xs font-medium transition-colors cursor-pointer select-none shrink-0"
              title="Testnet Faucet & Liquidity"
              aria-label={t('nav.fundWallet')}
            >
              <Droplets size={13} className="text-[var(--color-text-secondary)] shrink-0" />
              <span className="hidden sm:inline font-medium tracking-wide">
                {t('nav.fundWallet')}
              </span>
            </button>
          )}

          <ConnectWalletButton />

          <LanguageSwitcher />

          <ThemeToggle />

          {isAnyWalletConnected && (
            <button
              type="button"
              onClick={() => setGlobalPanelOpen(true)}
              className="relative flex items-center justify-center w-8 h-8 rounded-lg text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-tertiary)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer shrink-0"
              title={t('nav.notifications')}
              aria-label={t('nav.notifications')}
            >
              <Bell size={16} />
              {unreadCount > 0 && (
                <span className="absolute right-1.5 top-1.5 flex h-1.5 w-1.5 rounded-full bg-rose-500" />
              )}
            </button>
          )}
        </div>
      </header>

      <FundWalletModal isOpen={isFundModalOpen} onClose={() => setIsFundModalOpen(false)} />
    </>
  );
};

export default Topbar;
