import { Check, ChevronRight, Copy, RefreshCw } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import { ROUTES } from '../../constants/routes';
import { SWIFTEX_SOCIAL_LINKS } from '../../constants/socials';
import { IS_TESTNET_ENABLED } from '../../modules/walletconnect/config/chains';
import { useWalletStore } from '../../modules/walletconnect/store/walletConnectStore';
import router from '../../routes';
import { API_CONFIG } from '../../service/apiConfig';
import { useAppAvailabilityStore } from '../../store/appAvailabilityStore';

type ConnectionQuality = 'optimal' | 'good' | 'fair' | 'poor' | 'offline';

interface PingStats {
  latency: number | null;
  quality: ConnectionQuality;
  lastChecked: Date | null;
  isChecking: boolean;
}

const truncateAddress = (addr?: string) => {
  if (!addr) return '';
  return `${addr.slice(0, 4)}…${addr.slice(-4)}`;
};

const UtcClock: React.FC = () => {
  const [utcTime, setUtcTime] = useState<string>('');

  useEffect(() => {
    const updateTime = () => {
      setUtcTime(new Date().toISOString().substring(11, 19) + ' UTC');
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <span className="text-[var(--color-text-muted)] shrink-0 hidden lg:inline tabular-nums">
      {utcTime || '--:--:-- UTC'}
    </span>
  );
};

export const NetworkMonitor: React.FC = () => {
  const network = useWalletStore(state => state.network);
  const connectedWallets = useWalletStore(state => state.connectedWallets);

  const evmWallet = connectedWallets.evm;
  const stellarWallet = connectedWallets.stellar;
  const activeWalletAddress = evmWallet?.address || stellarWallet?.address || '';
  const activeWalletPrefix = evmWallet ? 'EVM' : 'Stellar';
  const isAnyConnected = Boolean(activeWalletAddress);

  const overallStatus = useAppAvailabilityStore(state => state.getOverallStatus());

  const [stats, setStats] = useState<PingStats>({
    latency: null,
    quality: 'optimal',
    lastChecked: null,
    isChecking: false,
  });

  const [isOpen, setIsOpen] = useState(false);
  const [copiedWallet, setCopiedWallet] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const isMountedRef = useRef(true);

  const getQuality = (rtt: number | null, isOnline: boolean): ConnectionQuality => {
    if (!isOnline || rtt === null) return 'offline';
    if (rtt < 120) return 'optimal';
    if (rtt < 300) return 'good';
    if (rtt < 700) return 'fair';
    return 'poor';
  };

  const measureLatency = useCallback(async () => {
    if (!navigator.onLine) {
      if (isMountedRef.current) {
        setStats(prev => ({
          ...prev,
          latency: null,
          quality: 'offline',
          lastChecked: new Date(),
          isChecking: false,
        }));
      }
      return;
    }

    setStats(prev => ({ ...prev, isChecking: true }));
    const startTime = performance.now();

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);

      const targetUrl = API_CONFIG.serverUrl
        ? `${API_CONFIG.serverUrl.replace(/\/api\/v1\/?$/, '')}/?_t=${Date.now()}`
        : `${window.location.origin}/?_t=${Date.now()}`;

      await fetch(targetUrl, {
        method: 'HEAD',
        mode: 'no-cors',
        cache: 'no-store',
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      const rtt = Math.round(performance.now() - startTime);

      if (isMountedRef.current) {
        setStats({
          latency: rtt,
          quality: getQuality(rtt, true),
          lastChecked: new Date(),
          isChecking: false,
        });
      }
    } catch {
      try {
        const localStart = performance.now();
        const localController = new AbortController();
        const localTimeout = setTimeout(() => localController.abort(), 3000);

        await fetch(`${window.location.origin}/favicon.ico?_t=${Date.now()}`, {
          method: 'HEAD',
          cache: 'no-store',
          signal: localController.signal,
        });

        clearTimeout(localTimeout);
        const localRtt = Math.round(performance.now() - localStart);

        if (isMountedRef.current) {
          setStats({
            latency: localRtt,
            quality: getQuality(localRtt, true),
            lastChecked: new Date(),
            isChecking: false,
          });
        }
      } catch {
        if (isMountedRef.current) {
          setStats({
            latency: null,
            quality: 'poor',
            lastChecked: new Date(),
            isChecking: false,
          });
        }
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    measureLatency();

    const interval = setInterval(measureLatency, 15000);
    const handleOnline = () => measureLatency();
    const handleOffline = () => {
      setStats({
        latency: null,
        quality: 'offline',
        lastChecked: new Date(),
        isChecking: false,
      });
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      isMountedRef.current = false;
      clearInterval(interval);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [measureLatency]);

  const connectionColor = {
    optimal: 'text-emerald-400',
    good: 'text-emerald-400',
    fair: 'text-amber-400',
    poor: 'text-rose-400',
    offline: 'text-rose-400',
  }[stats.quality];

  const connectionDot = {
    optimal: 'bg-emerald-400',
    good: 'bg-emerald-400',
    fair: 'bg-amber-400',
    poor: 'bg-rose-400',
    offline: 'bg-rose-500',
  }[stats.quality];

  const connectionLabel = {
    optimal: 'Optimal',
    good: 'Good',
    fair: 'Moderate',
    poor: 'Slow',
    offline: 'Offline',
  }[stats.quality];

  const gatewayMeta =
    stats.quality === 'offline'
      ? { label: 'Offline', cls: 'text-rose-400' }
      : stats.latency === null && stats.lastChecked
        ? { label: 'Unreachable', cls: 'text-amber-400' }
        : { label: 'Connected', cls: 'text-emerald-400' };

  const serviceMeta =
    stats.quality === 'offline'
      ? { label: 'Offline', dot: 'bg-rose-500', text: 'text-rose-400' }
      : overallStatus === 'down'
        ? { label: 'Outage', dot: 'bg-rose-500', text: 'text-rose-400' }
        : overallStatus === 'maintenance'
          ? { label: 'Maintenance', dot: 'bg-amber-400', text: 'text-amber-400' }
          : overallStatus === 'degraded'
            ? { label: 'Degraded', dot: 'bg-yellow-400', text: 'text-yellow-400' }
            : { label: 'Operational', dot: 'bg-emerald-400', text: 'text-emerald-400' };

  const networkLabel = IS_TESTNET_ENABLED && network === 'testnet' ? 'Testnet' : 'Mainnet';

  const handleCopyWallet = () => {
    if (!activeWalletAddress || !navigator?.clipboard) return;
    navigator.clipboard.writeText(activeWalletAddress).catch(() => undefined);
    setCopiedWallet(true);
    window.setTimeout(() => setCopiedWallet(false), 1600);
  };

  return (
    <div
      ref={dropdownRef}
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      className="fixed bottom-0 lg:left-[74px] left-0 right-0 z-30 min-h-7 bg-[var(--color-bg-primary)]/95 backdrop-blur-md border-t border-[var(--color-border)]/40 text-[10.5px] font-mono text-[var(--color-text-muted)] select-none px-2.5 sm:px-3.5 flex items-center justify-between gap-2"
    >
      {/* Left: Platform status + social links + clock + wallet */}
      <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 truncate">
        <button
          type="button"
          onClick={() => router.navigate(ROUTES.STATUS)}
          className="inline-flex items-center gap-1.5 shrink-0 py-1 hover:opacity-85 transition-opacity cursor-pointer bg-transparent border-0 p-0 text-left"
          title="View System Status"
        >
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${serviceMeta.dot}`} />
          <span className="font-sans font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors">
            {serviceMeta.label}
          </span>
        </button>

        <span className="text-[var(--color-border-dark)] hidden md:inline">·</span>

        <div
          className="hidden md:flex items-center gap-1.5 shrink-0"
          title="SwiftEx Official Channels"
        >
          {SWIFTEX_SOCIAL_LINKS.map(item => (
            <a
              key={item.id}
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className={`text-[var(--color-text-muted)] ${item.hoverColor} transition-colors flex items-center justify-center p-0.5 cursor-pointer`}
              title={`SwiftEx on ${item.name}`}
              aria-label={item.name}
            >
              {item.renderIcon('w-3 h-3')}
            </a>
          ))}
        </div>

        <span className="text-[var(--color-border-dark)] hidden lg:inline">·</span>
        <UtcClock />

        {isAnyConnected && (
          <>
            <span className="text-[var(--color-border-dark)] hidden xl:inline">·</span>
            <span className="hidden xl:inline text-[var(--color-text-secondary)] truncate tabular-nums">
              {activeWalletPrefix}: {truncateAddress(activeWalletAddress)}
            </span>
          </>
        )}
      </div>

      {/* Right: Network + Connection Latency Trigger */}
      <div className="flex items-center gap-2 shrink-0">
        <span className="hidden sm:inline font-sans text-[10.5px] text-[var(--color-text-muted)]">
          {networkLabel}
        </span>

        <span className="hidden sm:inline text-[var(--color-border-dark)]">·</span>

        <button
          type="button"
          onClick={() => setIsOpen(prev => !prev)}
          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md transition-colors cursor-pointer hover:bg-[var(--color-bg-tertiary)]/80 ${
            isOpen
              ? 'bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)]'
              : 'text-[var(--color-text-secondary)]'
          }`}
          title="Connection & Network Details"
          aria-expanded={isOpen}
        >
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${connectionDot}`} />
          <span
            className={`tabular-nums font-medium ${stats.quality === 'offline' ? 'text-rose-400' : ''}`}
          >
            {stats.quality === 'offline'
              ? 'Offline'
              : stats.latency !== null
                ? `${stats.latency} ms`
                : '—'}
          </span>
        </button>
      </div>

      {/* Clean Diagnostics Popover */}
      {isOpen && (
        <div className="absolute bottom-8 right-2 sm:right-3 w-64 max-w-[calc(100vw-1rem)] rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)]/70 shadow-2xl overflow-hidden text-xs font-sans z-50">
          {/* Header */}
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[var(--color-border)]/40">
            <span className="text-[12.5px] font-semibold text-[var(--color-text-primary)]">
              Network &amp; Status
            </span>
            <button
              type="button"
              onClick={() => measureLatency()}
              disabled={stats.isChecking}
              className="w-6 h-6 flex items-center justify-center rounded-lg text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-tertiary)] transition-colors cursor-pointer disabled:opacity-50"
              title="Re-check connection"
              aria-label="Re-check connection"
            >
              <RefreshCw size={12} className={stats.isChecking ? 'animate-spin' : ''} />
            </button>
          </div>

          {/* Connection Rows */}
          <div className="px-3.5 py-2.5 space-y-2 text-[11.5px]">
            <div className="flex items-center justify-between">
              <span className="text-[var(--color-text-muted)]">Connection</span>
              <span className={`font-medium ${connectionColor}`}>{connectionLabel}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--color-text-muted)]">Latency</span>
              <span className="font-mono font-medium text-[var(--color-text-primary)] tabular-nums">
                {stats.latency !== null ? `${stats.latency} ms` : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--color-text-muted)]">Gateway</span>
              <span className={`font-medium ${gatewayMeta.cls}`}>{gatewayMeta.label}</span>
            </div>
          </div>

          {/* Platform Rows */}
          <div className="px-3.5 py-2.5 border-t border-[var(--color-border)]/40 space-y-2 text-[11.5px]">
            <div className="flex items-center justify-between">
              <span className="text-[var(--color-text-muted)]">Services</span>
              <span className={`inline-flex items-center gap-1.5 font-medium ${serviceMeta.text}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${serviceMeta.dot}`} />
                {serviceMeta.label}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--color-text-muted)]">Network</span>
              <span className="font-medium text-[var(--color-text-primary)]">{networkLabel}</span>
            </div>
            {isAnyConnected && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--color-text-muted)]">Wallet</span>
                <button
                  type="button"
                  onClick={handleCopyWallet}
                  className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
                  title="Copy address"
                >
                  <span>
                    {activeWalletPrefix}: {truncateAddress(activeWalletAddress)}
                  </span>
                  {copiedWallet ? (
                    <Check size={11} className="text-emerald-400" />
                  ) : (
                    <Copy size={11} className="opacity-65" />
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Footer Link */}
          <button
            type="button"
            onClick={() => {
              setIsOpen(false);
              router.navigate(ROUTES.STATUS);
            }}
            className="w-full px-3.5 py-2.5 border-t border-[var(--color-border)]/40 flex items-center justify-between text-[11.5px] font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-tertiary)]/60 transition-colors cursor-pointer"
          >
            <span>System Status</span>
            <ChevronRight size={13} className="opacity-70" />
          </button>
        </div>
      )}
    </div>
  );
};
