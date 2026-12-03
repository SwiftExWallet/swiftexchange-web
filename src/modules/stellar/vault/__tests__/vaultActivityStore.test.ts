import { beforeEach, describe, expect, it } from 'vitest';

import { getVaultActivityKey, useVaultActivityStore } from '../store/vaultActivityStore';
import type { VaultActivityRecord } from '../types/vault.types';

const makeRecord = (overrides: Partial<VaultActivityRecord> = {}): VaultActivityRecord => ({
  id: 'id-1',
  type: 'deposit',
  vaultId: 'v1',
  vaultName: 'SwiftEx USDC Vault',
  vaultAddress: 'CVAULT',
  amount: '10.00',
  symbol: 'USDC',
  txHash: 'hash-1',
  timestamp: 1000,
  status: 'confirmed',
  ...overrides,
});

describe('vaultActivityStore', () => {
  beforeEach(() => {
    useVaultActivityStore.getState().clearAll();
  });

  it('builds normalized activity keys', () => {
    expect(getVaultActivityKey('Mainnet', ' GABC ', ' CXYZ ')).toBe('mainnet:gabc:cxyz');
  });

  it('adds and deduplicates activities', () => {
    const key = 'testnet:g1:c1';
    const store = useVaultActivityStore.getState();
    store.addActivity(key, makeRecord({ id: '1', txHash: 'h1', amount: '5.00' }));
    store.addActivity(key, makeRecord({ id: '1', txHash: 'h1', amount: '10.00' }));

    const list = useVaultActivityStore.getState().getActivities(key);
    expect(list).toHaveLength(1);
    expect(list[0].amount).toBe('10.00');
  });

  it('appends, merges, and sorts activities descending by timestamp', () => {
    const key = 'testnet:g1:c1';
    const store = useVaultActivityStore.getState();
    store.appendActivities(
      key,
      [
        makeRecord({ id: '1', txHash: 'h1', timestamp: 100 }),
        makeRecord({ id: '2', txHash: 'h2', timestamp: 300 }),
      ],
      'cursor-1',
      false
    );
    store.appendActivities(
      key,
      [makeRecord({ id: '3', txHash: 'h3', timestamp: 200 })],
      undefined,
      true
    );

    const state = useVaultActivityStore.getState();
    expect(state.getActivities(key).map(r => r.id)).toEqual(['2', '3', '1']);
    expect(state.isDoneByVault[key]).toBe(true);
  });

  it('resets a single vault key', () => {
    const key = 'testnet:g1:c1';
    const store = useVaultActivityStore.getState();
    store.addActivity(key, makeRecord());
    store.markFetched(key);
    store.resetVault(key);

    const state = useVaultActivityStore.getState();
    expect(state.getActivities(key)).toEqual([]);
    expect(state.hasFetchedOnce[key]).toBe(false);
  });
});
