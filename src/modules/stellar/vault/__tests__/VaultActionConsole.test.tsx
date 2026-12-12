import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { VaultActionConsole } from '../components/VaultActionConsole';
import { TESTNET_VAULT_CONFIG } from '../config/vault.config';
import { useVaultAction } from '../hook/useVaultAction';
import { VaultService } from '../service/vaultService';
import type { UserVaultPosition } from '../types/vault.types';

vi.mock('../hook/useVaultAction', () => ({
  useVaultAction: vi.fn(),
}));

vi.mock('../service/vaultService', () => ({
  VaultService: {
    fetchUserWalletBalance: vi.fn(),
  },
}));

const mockedUseVaultAction = vi.mocked(useVaultAction);
const mockedFetchBalance = vi.mocked(VaultService.fetchUserWalletBalance);

describe('VaultActionConsole', () => {
  const vault = TESTNET_VAULT_CONFIG.vaults[0];
  const executeDeposit = vi.fn();
  const executeWithdraw = vi.fn();
  const resetTxState = vi.fn();

  const position: UserVaultPosition = {
    vaultId: vault.id,
    userAddress: 'GUSER123',
    shares: 10_000_000n,
    underlyingAssets: 12_000_000n,
    depositedPrincipal: 10_000_000n,
    accruedYield: 2_000_000n,
    poolSharePercentage: 10,
    formatted: {
      shares: '1.0000',
      underlying: '1.20',
      deposited: '1.00',
      yield: '+0.200000',
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockedFetchBalance.mockResolvedValue({
      balanceFormatted: '50.00',
      stroops: 500_000_000n,
    });
    mockedUseVaultAction.mockReturnValue({
      txState: { step: 'idle' },
      resetTxState,
      executeDeposit,
      executeWithdraw,
    });
  });

  it('sanitizes decimal input and handles percentage presets', async () => {
    render(
      <VaultActionConsole
        vault={vault}
        position={position}
        userAddress="GUSER123"
        network="testnet"
        onSuccess={vi.fn()}
        apy={5.5}
      />
    );

    await waitFor(() => expect(screen.getByText(/50\.00 USDC/)).toBeInTheDocument());

    const input = screen.getByLabelText('Deposit amount') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'abc12.34xyz' } });
    expect(input.value).toBe('12.34');

    fireEvent.click(screen.getByRole('button', { name: '50%' }));
    expect(input.value).toBe('25.00');

    fireEvent.click(screen.getByRole('button', { name: 'MAX' }));
    expect(input.value).toBe('50.00');
  });

  it('preserves typed input when position updates from 20s polling', async () => {
    const { rerender } = render(
      <VaultActionConsole
        vault={vault}
        position={position}
        userAddress="GUSER123"
        network="testnet"
        onSuccess={vi.fn()}
      />
    );

    const input = screen.getByLabelText('Deposit amount') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '15.5' } });

    rerender(
      <VaultActionConsole
        vault={vault}
        position={{ ...position, accruedYield: 2_100_000n }}
        userAddress="GUSER123"
        network="testnet"
        onSuccess={vi.fn()}
      />
    );

    expect(input.value).toBe('15.5');
  });

  it('handles MAX withdraw without false exceeding-balance error and converts to shares', async () => {
    executeWithdraw.mockResolvedValue('TXHASH123');
    const onSuccess = vi.fn();

    render(
      <VaultActionConsole
        vault={vault}
        position={position}
        userAddress="GUSER123"
        network="testnet"
        onSuccess={onSuccess}
      />
    );

    fireEvent.click(screen.getByRole('tab', { name: /withdraw/i }));
    fireEvent.click(screen.getByRole('button', { name: 'MAX' }));

    expect(screen.queryByText(/exceeds your available balance/i)).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /Confirm withdraw|earn\.confirmWithdraw/i })
    );
    await waitFor(() => {
      expect(executeWithdraw).toHaveBeenCalledWith(10_000_000n, 12_000_000n);
      expect(onSuccess).toHaveBeenCalled();
    });
  });

  it('withdraws full sub-cent precision balance (e.g. 0.2499123) without leaving dust', async () => {
    executeWithdraw.mockResolvedValue('TXHASH_FULL');
    const dustPosition: UserVaultPosition = {
      vaultId: vault.id,
      userAddress: 'GUSER123',
      shares: 2_450_000n,
      underlyingAssets: 2_499_123n,
      depositedPrincipal: 2_450_000n,
      accruedYield: 49_123n,
      poolSharePercentage: 1,
      formatted: {
        shares: '0.2450',
        underlying: '0.24',
        deposited: '0.24',
        yield: '+0.004912',
      },
    };

    render(
      <VaultActionConsole
        vault={vault}
        position={dustPosition}
        userAddress="GUSER123"
        network="testnet"
        onSuccess={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('tab', { name: /withdraw/i }));
    fireEvent.click(screen.getByRole('button', { name: 'MAX' }));

    const input = screen.getByLabelText('Withdraw amount') as HTMLInputElement;
    expect(input.value).toBe('0.2499123');

    fireEvent.click(
      screen.getByRole('button', { name: /Confirm withdraw|earn\.confirmWithdraw/i })
    );
    await waitFor(() => {
      expect(executeWithdraw).toHaveBeenCalledWith(2_450_000n, 2_499_123n);
    });
  });

  it('renders clean step tracker during processing and confirmation on success', () => {
    mockedUseVaultAction.mockReturnValue({
      txState: { step: 'awaiting_signature' },
      resetTxState,
      executeDeposit,
      executeWithdraw,
    });

    const { rerender } = render(
      <VaultActionConsole
        vault={vault}
        position={position}
        userAddress="GUSER123"
        network="testnet"
        onSuccess={vi.fn()}
      />
    );

    expect(screen.getByText('Step 2 of 4')).toBeInTheDocument();
    expect(screen.getByText('Confirm transaction in your wallet')).toBeInTheDocument();

    mockedUseVaultAction.mockReturnValue({
      txState: { step: 'success', txHash: 'ABCDEF1234567890ABCDEF' },
      resetTxState,
      executeDeposit,
      executeWithdraw,
    });

    rerender(
      <VaultActionConsole
        vault={vault}
        position={position}
        userAddress="GUSER123"
        network="testnet"
        onSuccess={vi.fn()}
      />
    );

    expect(screen.getByText('Deposit confirmed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
  });
});
