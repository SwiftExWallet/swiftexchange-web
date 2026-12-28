import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { ROUTE_SERVICE_MAP } from '@/constants/serviceAvailability';
import { useAppAvailabilityStore } from '@/store/appAvailabilityStore';
import type {
  AppAvailabilityResponse,
  ServiceStatusItem,
  ServiceStatusType,
} from '@/types/availability';

export type RouteMaintenanceState = 'none' | 'partial' | 'all';

export interface RouteMaintenanceInfo {
  state: RouteMaintenanceState;
  status: ServiceStatusType;
  affected: Array<{ id: string; label: string; status: ServiceStatusType; message: string }>;
  healthy: Array<{ id: string; label: string }>;
  tooltip: string | null;
}

export interface ProviderAvailabilityInfo {
  isUnavailable: boolean;
  isDegraded: boolean;
  status: ServiceStatusType;
  message: string;
  name: string;
  updatedAt: string | null;
}

export function normalizeServiceStatus(raw?: string | null): ServiceStatusType {
  const s = (raw || '').trim().toLowerCase();
  if (s === 'operational') return 'operational';
  if (s === 'degraded') return 'degraded';
  if (s === 'maintenance') return 'maintenance';
  if (s === 'down') return 'down';
  return 'unknown';
}

export function isServiceUnavailableStatus(status: ServiceStatusType): boolean {
  return status === 'maintenance' || status === 'down';
}

export function isGlobalMaintenance(availability?: AppAvailabilityResponse | null): boolean {
  const flag = availability?.maintenance;
  return flag === true || String(flag ?? '').toLowerCase() === 'true';
}

export function computeRouteMaintenance(
  services: ServiceStatusItem[] | undefined,
  route: string
): RouteMaintenanceInfo {
  const bindings = (ROUTE_SERVICE_MAP[route] || []).filter(b => b.mounted !== false);
  if (!services || services.length === 0 || bindings.length === 0) {
    return { state: 'none', status: 'operational', affected: [], healthy: [], tooltip: null };
  }

  const byId = new Map<string, ServiceStatusItem>();
  for (const svc of services) {
    if (svc?.id) byId.set(svc.id.toLowerCase(), svc);
  }

  // Track only services actually present in the backend payload (never assume missing ones are down)
  const tracked = bindings
    .map(binding => {
      const svc = byId.get(binding.serviceId.toLowerCase());
      if (!svc) return null;
      return {
        id: svc.id,
        label: svc.name || binding.label,
        status: normalizeServiceStatus(svc.status),
        message: (svc.message || '').trim(),
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  if (tracked.length === 0) {
    return { state: 'none', status: 'operational', affected: [], healthy: [], tooltip: null };
  }

  const affected = tracked.filter(t => isServiceUnavailableStatus(t.status));
  const healthy = tracked.filter(t => !isServiceUnavailableStatus(t.status));

  if (affected.length === 0) {
    const hasDegraded = tracked.some(t => t.status === 'degraded');
    return {
      state: 'none',
      status: hasDegraded ? 'degraded' : 'operational',
      affected: [],
      healthy: healthy.map(h => ({ id: h.id, label: h.label })),
      tooltip: hasDegraded ? 'Some services are experiencing degraded performance' : null,
    };
  }

  const hasDown = affected.some(a => a.status === 'down');
  const status: ServiceStatusType = hasDown ? 'down' : 'maintenance';
  const state: RouteMaintenanceState = healthy.length === 0 ? 'all' : 'partial';

  const affectedNames = affected.map(a => a.label).join(', ');
  const tooltip =
    state === 'all'
      ? affected[0].message ||
        `${affectedNames} ${status === 'down' ? 'offline' : 'under maintenance'}`
      : `${affectedNames} ${status === 'down' ? 'offline' : 'under maintenance'} · ${healthy.map(h => h.label).join(', ')} available`;

  return {
    state,
    status,
    affected,
    healthy: healthy.map(h => ({ id: h.id, label: h.label })),
    tooltip,
  };
}

export function useRouteMaintenanceMap(): Record<string, RouteMaintenanceInfo> {
  const services = useAppAvailabilityStore(s => s.availability?.services);
  return useMemo(() => {
    const map: Record<string, RouteMaintenanceInfo> = {};
    for (const route of Object.keys(ROUTE_SERVICE_MAP)) {
      map[route] = computeRouteMaintenance(services, route);
    }
    return map;
  }, [services]);
}

export function useServiceAvailability(
  serviceId: string,
  fallbackName = ''
): ProviderAvailabilityInfo {
  const { availability } = useAppAvailabilityStore(
    useShallow(s => ({
      availability: s.availability,
    }))
  );

  return useMemo(() => {
    const normalizedId = serviceId.trim().toLowerCase();
    const match = normalizedId
      ? availability?.services?.find(s => s?.id?.toLowerCase() === normalizedId)
      : undefined;
    if (!match) {
      return {
        isUnavailable: false,
        isDegraded: false,
        status: 'operational',
        message: '',
        name: fallbackName || serviceId,
        updatedAt: null,
      };
    }

    const status = normalizeServiceStatus(match.status);
    return {
      isUnavailable: isServiceUnavailableStatus(status),
      isDegraded: status === 'degraded',
      status,
      message: (match.message || '').trim(),
      name: match.name || fallbackName || serviceId,
      updatedAt: match.updatedAt || null,
    };
  }, [availability, serviceId, fallbackName]);
}
