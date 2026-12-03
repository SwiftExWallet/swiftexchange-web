import { act, renderHook } from '@testing-library/react';

import { signStellarTransactionOnly } from '@/modules/stellar/utils/transactionService';
import { useWalletConnect } from '@/modules/walletconnect/hooks/useWalletConnect';
import { useWalletStore } from '@/modules/walletconnect/store/walletConnectStore';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MAINNET_VAULT_CONFIG } from '../config/vault.config';
import { useVaultAction } from '../hook/useVaultAction';
import { VaultService } from '../service/vaultService';
import { useVaultActivityStore } from '../store/vaultActivityStore';

vi.mock('@/modules/stellar/utils/transactionService', () => ({
  signStellarTransactionOnly: vi.fn(),
}));

vi.mock('@/modules/walletconnect/hooks/useWalletConnect', () => ({
  useWalletConnect: vi.fn(),
}));

vi.mock('@/modules/walletconnect/store/walletConnectStore', () => ({
  useWalletStore: vi.fn(),
}));

vi.mock('@stellar/freighter-api', () => ({
  isConnected: vi.fn().mockResolvedValue(false),
  signTransaction: vi.fn(),
}));

vi.mock('../service/vaultService', () => ({
  VaultService: {
    buildDepositTransaction: vi.fn(),
    buildWithdrawTransaction: vi.fn(),
    submitSignedTransaction: vi.fn(),
    pollTransactionStatus: vi.fn(),
  },
}));

describe('useVaultAction', () => {
  const eurcVault = MAINNET_VAULT_CONFIG.vaults[1];

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useVaultActivityStore.getState().clearAll();

    vi.mocked(useWalletStore).mockImplementation((selector: any) =>
      selector({ network: 'mainnet' })
    );
    vi.mocked(useWalletConnect).mockReturnValue({
      connectedWallets: { stellar: { address: 'GUSER123' } },
      getProvider: vi.fn().mockReturnValue({ signTransaction: vi.fn() }),
    } as any);
  });

  it('executes deposit flow and records activity with vault decimals', async () => {
    vi.mocked(VaultService.buildDepositTransaction).mockResolvedValue({
      xdr: 'UNSIGNED_XDR',
      minShares: 100n,
    });
    vi.mocked(signStellarTransactionOnly).mockResolvedValue('SIGNED_XDR');
    vi.mocked(VaultService.submitSignedTransaction).mockResolvedValue('TXHASH_DEP');
    vi.mocked(VaultService.pollTransactionStatus).mockResolvedValue({
      success: true,
      hash: 'TXHASH_DEP',
    });

    const { result } = renderHook(() => useVaultAction(eurcVault));

    await act(async () => {
      const hash = await result.current.executeDeposit(25_000_000n);
      expect(hash).toBe('TXHASH_DEP');
    });

    expect(result.current.txState).toEqual({ step: 'success', txHash: 'TXHASH_DEP' });
    const activities = useVaultActivityStore
      .getState()
      .getActivities(`mainnet:guser123:${eurcVault.vaultAddress.toLowerCase()}`);
    expect(activities[0]?.amount).toBe('2.50');
    expect(activities[0]?.symbol).toBe('EURC');
  });

  it('maps insufficient balance error using the vault asset symbol', async () => {
    vi.mocked(VaultService.buildDepositTransaction).mockRejectedValue(
      new Error('Error(Contract, #13)')
    );

    const { result } = renderHook(() => useVaultAction(eurcVault));

    await act(async () => {
      await expect(result.current.executeDeposit(10_000_000n)).rejects.toThrow();
    });

    expect(result.current.txState).toEqual({
      step: 'failed',
      errorMessage: 'Insufficient balance of EURC in your wallet.',
    });
  });

  it('rejects gracefully when wallet is disconnected or amount is zero', async () => {
    vi.mocked(useWalletConnect).mockReturnValue({
      connectedWallets: {},
      getProvider: vi.fn(),
    } as any);

    const { result } = renderHook(() => useVaultAction(eurcVault));

    await act(async () => {
      await result.current.executeDeposit(10_000_000n);
    });
    expect(result.current.txState.step).toBe('failed');
    expect(result.current.txState.errorMessage).toMatch(/connect your Stellar wallet/i);
  });
});
