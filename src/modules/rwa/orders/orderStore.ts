import type { RwaOrderRecord } from '../types/rwa.types';
import { isFinal } from './orderState';

const MAX_RECORDS = 30;
const keyFor = (wallet: string): string => `rwa_orders_v1:${wallet.toLowerCase()}`;

export const loadOrders = (wallet: string | null | undefined): RwaOrderRecord[] => {
  if (typeof window === 'undefined' || !wallet) return [];
  try {
    const raw = localStorage.getItem(keyFor(wallet));
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    const active = parsed.filter(r => r && !isFinal(r.stage));
    if (active.length !== parsed.length) {
      saveOrders(wallet, active);
    }
    return active;
  } catch {
    return [];
  }
};

const saveOrders = (wallet: string, records: RwaOrderRecord[]): void => {
  if (typeof window === 'undefined' || !wallet) return;
  try {
    const active = records.filter(r => !isFinal(r.stage));
    if (active.length === 0) {
      localStorage.removeItem(keyFor(wallet));
      return;
    }
    localStorage.setItem(keyFor(wallet), JSON.stringify(active.slice(0, MAX_RECORDS)));
  } catch {
    // ignore quota errors
  }
};

export const upsertOrder = (wallet: string, record: RwaOrderRecord): RwaOrderRecord[] => {
  const list = loadOrders(wallet);
  if (isFinal(record.stage)) {
    const next = list.filter(r => r.id !== record.id);
    saveOrders(wallet, next);
    return next;
  }
  const idx = list.findIndex(r => r.id === record.id);
  const next = idx >= 0 ? list.map((r, i) => (i === idx ? record : r)) : [record, ...list];
  saveOrders(wallet, next);
  return next;
};

export const renameOrder = (
  wallet: string,
  oldId: string,
  record: RwaOrderRecord
): RwaOrderRecord[] => {
  const list = loadOrders(wallet).filter(r => r.id !== oldId && r.id !== record.id);
  const next = isFinal(record.stage) ? list : [record, ...list];
  saveOrders(wallet, next);
  return next;
};
