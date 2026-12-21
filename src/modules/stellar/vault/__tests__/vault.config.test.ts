import { describe, expect, it } from 'vitest';

import {
  getExplorerAccountUrl,
  getExplorerContractUrl,
  getExplorerTxUrl,
  getVaultEnvironment,
} from '../config/vault.config';

describe('vault.config', () => {
  it('returns testnet and mainnet vault environments', () => {
    const testnet = getVaultEnvironment('testnet');
    expect(testnet.network).toBe('testnet');
    expect(testnet.vaults.length).toBeGreaterThan(0);

    const mainnet = getVaultEnvironment('mainnet');
    expect(mainnet.network).toBe('mainnet');
    expect(mainnet.vaults.some(v => v.underlyingAsset.symbol === 'USDC')).toBe(true);
    expect(mainnet.vaults.some(v => v.underlyingAsset.symbol === 'EURC')).toBe(true);
  });

  it('builds explorer URLs for contracts, transactions, and accounts', () => {
    expect(getExplorerContractUrl('C123', 'testnet')).toBe(
      'https://stellar.expert/explorer/testnet/contract/C123'
    );
    expect(getExplorerTxUrl('TX123', 'mainnet')).toBe(
      'https://stellar.expert/explorer/public/tx/TX123'
    );
    expect(getExplorerAccountUrl('G123', 'mainnet')).toBe(
      'https://stellar.expert/explorer/public/account/G123'
    );
  });
});
