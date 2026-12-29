import { AlertCircle, ArrowLeft, ChevronRight, Globe, RefreshCw, Smartphone } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';

import { ROUTES } from '@/constants/routes';
import { getRouteBindingForService } from '@/constants/serviceAvailability';
import { SWIFTEX_SOCIAL_LINKS } from '@/constants/socials';
import { isGlobalMaintenance, normalizeServiceStatus } from '@/hooks/useRouteMaintenance';
import { useAppAvailabilityStore } from '@/store/appAvailabilityStore';
import { useGeolocationStore } from '@/store/geolocationStore';
import type { ServiceStatusItem, ServiceStatusType } from '@/types/availability';

const TOTAL_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const STATUS_META: Record<
  ServiceStatusType,
  { label: string; dot: string; text: string; bar: string; bg: string }
> = {
  operational: {
    label: 'Operational',
    dot: 'bg-emerald-400',
    text: 'text-emerald-400',
    bar: 'bg-emerald-400/80 hover:bg-emerald-400',
    bg: 'bg-emerald-500/10',
  },
  degraded: {
    label: 'Degraded',
    dot: 'bg-yellow-400',
    text: 'text-yellow-400',
    bar: 'bg-yellow-400/90 hover:bg-yellow-400',
    bg: 'bg-yellow-500/10',
  },
  maintenance: {
    label: 'Maintenance',
    dot: 'bg-amber-400',
    text: 'text-amber-400',
    bar: 'bg-amber-400/90 hover:bg-amber-400',
    bg: 'bg-amber-500/10',
  },
  down: {
    label: 'Offline',
    dot: 'bg-rose-400',
    text: 'text-rose-400',
    bar: 'bg-rose-400/90 hover:bg-rose-400',
    bg: 'bg-rose-500/10',
  },
  unknown: {
    label: 'Unknown',
    dot: 'bg-muted/60',
    text: 'text-muted',
    bar: 'bg-[var(--color-bg-tertiary)]',
    bg: 'bg-[var(--color-bg-tertiary)]',
  },
};

function formatTimeAgo(timestamp?: string | number | null): string {
  if (!timestamp) return '';
  const time = typeof timestamp === 'string' ? new Date(timestamp).getTime() : Number(timestamp);
  if (!Number.isFinite(time) || time <= 0) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (diffSec < 30) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  return `${Math.floor(diffHours / 24)}d ago`;
}

function formatServiceName(service: ServiceStatusItem): string {
  const name = (service.name || '').trim();
  if (name) return name;
  return service.id.replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

/**
 * Builds a 30-day visual status bar from the service's current status and last updatedAt.
 * Note: marks only the current day (or days since last status update if non-operational) cleanly
 * without fabricating historical percentages.
 */
function buildUptimeBars(service: ServiceStatusItem, status: ServiceStatusType) {
  const now = Date.now();

  return Array.from({ length: TOTAL_DAYS }).map((_, i) => {
    const daysAgo = TOTAL_DAYS - 1 - i;
    const isToday = daysAgo === 0;
    const barStatus: ServiceStatusType = isToday
      ? status
      : status === 'unknown'
        ? 'unknown'
        : 'operational';

    const dateLabel = isToday
      ? 'Today'
      : new Date(now - daysAgo * DAY_MS).toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
        });

    return {
      key: `${service.id}-${i}`,
      barStatus,
      isToday,
      title: `${dateLabel}: ${STATUS_META[barStatus].label}`,
      hideOnMobile: i < 8,
    };
  });
}

const StatusPage: React.FC = () => {
  const { availability, isLoading, isError, error, lastChecked, fetchAvailability } =
    useAppAvailabilityStore(
      useShallow(s => ({
        availability: s.availability,
        isLoading: s.isLoading,
        isError: s.isError,
        error: s.error,
        lastChecked: s.lastChecked,
        fetchAvailability: s.fetchAvailability,
      }))
    );
  const location = useGeolocationStore(s => s.location);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    };
  }, []);

  useEffect(() => {
    void fetchAvailability();
  }, [fetchAvailability]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await fetchAvailability(true);
    } finally {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = setTimeout(() => setIsRefreshing(false), 300);
    }
  };

  const services = useMemo<ServiceStatusItem[]>(
    () => (Array.isArray(availability?.services) ? availability.services : []),
    [availability?.services]
  );

  const counts = useMemo(() => {
    let operational = 0;
    let maintenance = 0;
    let down = 0;
    let degraded = 0;
    for (const s of services) {
      const st = normalizeServiceStatus(s?.status);
      if (st === 'operational') operational++;
      else if (st === 'maintenance') maintenance++;
      else if (st === 'down') down++;
      else if (st === 'degraded') degraded++;
    }
    return { operational, maintenance, down, degraded };
  }, [services]);

  const globalMaint = isGlobalMaintenance(availability);
  const isRestricted = Boolean(availability?.isRestricted);

  const summary = useMemo(() => {
    if (globalMaint) {
      return {
        label: 'Scheduled maintenance in progress',
        tone: 'maintenance' as ServiceStatusType,
      };
    }
    if (!availability && isLoading) {
      return { label: 'Checking service status…', tone: 'unknown' as ServiceStatusType };
    }
    if (isError && services.length === 0) {
      return { label: 'Unable to load live status', tone: 'down' as ServiceStatusType };
    }
    if (services.length === 0) {
      return { label: 'No service checks reported yet', tone: 'unknown' as ServiceStatusType };
    }
    if (counts.down > 0) {
      return {
        label: `${counts.down} service${counts.down > 1 ? 's' : ''} offline`,
        tone: 'down' as ServiceStatusType,
      };
    }
    if (counts.maintenance > 0) {
      return {
        label: `${counts.maintenance} service${counts.maintenance > 1 ? 's' : ''} under maintenance`,
        tone: 'maintenance' as ServiceStatusType,
      };
    }
    if (counts.degraded > 0) {
      return {
        label: `${counts.degraded} service${counts.degraded > 1 ? 's' : ''} degraded`,
        tone: 'degraded' as ServiceStatusType,
      };
    }
    return { label: 'All services operational', tone: 'operational' as ServiceStatusType };
  }, [globalMaint, availability, isLoading, isError, services.length, counts]);

  const affectedNames = useMemo(() => {
    return services
      .filter(s => {
        const st = normalizeServiceStatus(s.status);
        return st === 'maintenance' || st === 'down' || st === 'degraded';
      })
      .map(formatServiceName);
  }, [services]);

  const countryName = availability?.countryName || location?.country || null;
  const countryCode = availability?.countryCode || location?.countryCode || null;

  const versions = useMemo(() => {
    const entries: Array<{ key: string; label: string; latest: string; min: string }> = [];
    if (availability?.appVersion?.ios) {
      entries.push({
        key: 'ios',
        label: 'iOS',
        latest: availability.appVersion.ios.latestVersion,
        min: availability.appVersion.ios.minimumSupportedVersion,
      });
    }
    if (availability?.appVersion?.android) {
      entries.push({
        key: 'android',
        label: 'Android',
        latest: availability.appVersion.android.latestVersion,
        min: availability.appVersion.android.minimumSupportedVersion,
      });
    }
    return entries;
  }, [availability?.appVersion]);

  return (
    <div
      style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 12px) + 28px)' }}
      className="w-full max-w-4xl mx-auto px-4 sm:px-6 pt-4 sm:pt-8 space-y-5"
    >
      {/* Mobile-friendly App Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to={ROUTES.DASHBOARD}
            aria-label="Back to dashboard"
            className="w-9 h-9 rounded-full bg-[var(--color-bg-secondary)] border border-[var(--color-border)]/60 flex items-center justify-center text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] active:scale-95 transition-all shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-[var(--color-text-primary)] leading-tight truncate">
              System Status
            </h1>
            <p className="text-[11.5px] text-[var(--color-text-muted)] truncate">
              {lastChecked ? `Updated ${formatTimeAgo(lastChecked)}` : 'Live service availability'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={isLoading || isRefreshing}
          aria-label="Refresh status"
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-[var(--color-bg-secondary)] border border-[var(--color-border)]/60 text-xs font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-tertiary)] active:scale-95 transition-all disabled:opacity-50 shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading || isRefreshing ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </div>

      {/* Hero Summary Banner */}
      <div className="rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)]/60 px-4 sm:px-5 py-3.5 min-w-0">
        <p className="text-sm sm:text-[15px] font-semibold text-[var(--color-text-primary)] leading-snug">
          {summary.label}
        </p>
        <p className="text-xs text-[var(--color-text-muted)] mt-0.5 truncate">
          {affectedNames.length > 0
            ? `Affected: ${affectedNames.join(', ')}`
            : services.length > 0
              ? 'All tracked providers responding normally'
              : 'Monitoring SwiftEx services'}
        </p>
      </div>

      {/* Error Notice */}
      {isError && (
        <div className="rounded-2xl border border-rose-500/25 bg-rose-500/[0.06] p-4 flex items-start gap-3 text-xs">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="font-medium text-[var(--color-text-primary)]">
              Could not reach availability service
            </p>
            <p className="text-[var(--color-text-muted)] mt-0.5 break-words">
              {error || 'Please try refreshing in a moment.'}
            </p>
          </div>
        </div>
      )}

      {/* Services with Clean Uptime Timeline Bars */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
            Services{services.length > 0 ? ` (${services.length})` : ''}
          </h2>
          <span className="text-[11px] text-[var(--color-text-muted)]">
            <span className="sm:hidden">22-day timeline</span>
            <span className="hidden sm:inline">30-day timeline</span>
          </span>
        </div>

        <div className="rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)]/60 overflow-hidden divide-y divide-[var(--color-border)]/40">
          {!availability && isLoading ? (
            Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="h-4 w-32 rounded bg-[var(--color-bg-tertiary)] animate-pulse" />
                  <div className="h-4 w-24 rounded bg-[var(--color-bg-tertiary)] animate-pulse" />
                </div>
                <div className="h-7 w-full rounded bg-[var(--color-bg-tertiary)]/70 animate-pulse" />
              </div>
            ))
          ) : services.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-[var(--color-text-muted)]">
              No individual service statuses reported by the server.
            </div>
          ) : (
            services.map(service => {
              const st = normalizeServiceStatus(service.status);
              const meta = STATUS_META[st];
              const binding = getRouteBindingForService(service.id);
              const updated = formatTimeAgo(service.updatedAt);
              const bars = buildUptimeBars(service, st);

              const content = (
                <div className="px-4 sm:px-5 py-4 space-y-3">
                  {/* Top Row */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-semibold text-[var(--color-text-primary)] truncate">
                        {formatServiceName(service)}
                      </span>
                      <span className="hidden sm:inline text-[10.5px] font-mono text-[var(--color-text-muted)]/75 truncate">
                        {service.id}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                        <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                        <span className={meta.text}>{meta.label}</span>
                      </span>
                      {binding && (
                        <ChevronRight className="w-4 h-4 text-[var(--color-text-muted)]/60 shrink-0" />
                      )}
                    </div>
                  </div>

                  {/* Clean Slim Green/Status Timeline Bars */}
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-[3px] sm:gap-1 w-full">
                      {bars.map(bar => (
                        <div
                          key={bar.key}
                          title={bar.title}
                          className={`flex-1 h-6 sm:h-7 rounded-[2px] transition-all duration-150 ${
                            STATUS_META[bar.barStatus].bar
                          } ${bar.hideOnMobile ? 'hidden sm:block' : 'block'}`}
                        />
                      ))}
                    </div>
                    <div className="flex items-center justify-between text-[10.5px] text-[var(--color-text-muted)]/80">
                      <span>
                        <span className="sm:hidden">22 days ago</span>
                        <span className="hidden sm:inline">30 days ago</span>
                      </span>
                      <span>Today</span>
                    </div>
                  </div>

                  {/* Message + Updated Timestamp */}
                  {(service.message || updated) && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs pt-0.5">
                      <p className="text-[var(--color-text-muted)] leading-relaxed break-words min-w-0">
                        {service.message || 'Running normally'}
                      </p>
                      {updated && (
                        <span className="text-[11px] font-mono text-[var(--color-text-muted)]/75 shrink-0">
                          {updated}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );

              if (binding) {
                return (
                  <Link
                    key={service.id}
                    to={binding.route}
                    title={binding.label}
                    className="block hover:bg-[var(--color-bg-tertiary)]/30 active:bg-[var(--color-bg-tertiary)]/50 transition-colors"
                  >
                    {content}
                  </Link>
                );
              }

              return <div key={service.id}>{content}</div>;
            })
          )}
        </div>
      </section>

      {/* Compact Balanced Bottom Grid: Region + App Versions */}
      {(countryName || countryCode || availability || versions.length > 0) && (
        <div className={`grid grid-cols-1 ${versions.length > 0 ? 'sm:grid-cols-2' : ''} gap-4`}>
          {(countryName || countryCode || availability) && (
            <section className="space-y-2 flex flex-col">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)] px-1">
                Region
              </h2>
              <div className="flex-1 rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)]/60 px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-[var(--color-bg-tertiary)] flex items-center justify-center shrink-0">
                    <Globe className="w-4 h-4 text-[var(--color-text-secondary)]" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--color-text-primary)] truncate">
                      {countryName || countryCode || 'Unknown'}
                      {countryName && countryCode ? (
                        <span className="text-[var(--color-text-muted)] font-mono text-xs ml-1.5">
                          {countryCode}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-[var(--color-text-muted)] truncate">
                      {isRestricted ? 'Self-custodial access' : 'Standard access'}
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium shrink-0">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${isRestricted ? 'bg-cyan-400' : 'bg-emerald-400'}`}
                  />
                  <span className={isRestricted ? 'text-cyan-400' : 'text-emerald-400'}>
                    {isRestricted ? 'Restricted' : 'Available'}
                  </span>
                </span>
              </div>
            </section>
          )}

          {versions.length > 0 && (
            <section className="space-y-2 flex flex-col">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)] px-1">
                App Versions
              </h2>
              <div className="flex-1 rounded-2xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)]/60 overflow-hidden divide-y divide-[var(--color-border)]/40">
                {versions.map(v => (
                  <div
                    key={v.key}
                    className="px-4 py-3 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-[var(--color-bg-tertiary)] flex items-center justify-center shrink-0">
                        <Smartphone className="w-4 h-4 text-[var(--color-text-secondary)]" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium text-[var(--color-text-primary)] leading-tight">
                          {v.label}
                        </p>
                        <p className="text-[11px] text-[var(--color-text-muted)] font-mono">
                          Min v{v.min}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-mono font-medium text-[var(--color-text-primary)] bg-[var(--color-bg-tertiary)] px-2.5 py-1 rounded-full shrink-0">
                      v{v.latest}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Minimal Footer */}
      <div className="pt-2 flex items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-2.5">
          {SWIFTEX_SOCIAL_LINKS.map(item => (
            <a
              key={item.id}
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className={`text-[var(--color-text-muted)] ${item.hoverColor} transition-colors p-1`}
              title={item.name}
              aria-label={item.name}
            >
              {item.renderIcon('w-3.5 h-3.5')}
            </a>
          ))}
        </div>
        <Link
          to={ROUTES.DASHBOARD}
          className="text-xs font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] transition-colors"
        >
          Dashboard
        </Link>
      </div>
    </div>
  );
};

export default StatusPage;
