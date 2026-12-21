import { fireEvent, render, screen } from '@testing-library/react';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { VaultActivitySection } from '../components/VaultActivitySection';
import { TESTNET_VAULT_CONFIG } from '../config/vault.config';
import { useVaultActivity } from '../hook/useVaultActivity';

vi.mock('../hook/useVaultActivity', () => ({
  useVaultActivity: vi.fn(),
}));

const mockedUseVaultActivity = vi.mocked(useVaultActivity);

describe('VaultActivitySection', () => {
  const vault = TESTNET_VAULT_CONFIG.vaults[0];

  beforeEach(() => {
    mockedUseVaultActivity.mockReturnValue({
      activities: [
        {
          id: '1',
          type: 'deposit',
          vaultId: vault.id,
          vaultName: vault.name,
          vaultAddress: vault.vaultAddress,
          amount: '10.00',
          symbol: 'USDC',
          txHash: 'TXHASHDEPOSIT123456',
          timestamp: Date.now() - 10_000,
          status: 'confirmed',
        },
        {
          id: '2',
          type: 'withdraw',
          vaultId: vault.id,
          vaultName: vault.name,
          vaultAddress: vault.vaultAddress,
          amount: '5.00',
          symbol: 'USDC',
          txHash: 'TXHASHWITHDRAW123456',
          timestamp: Date.now() - 60_000,
          status: 'confirmed',
        },
      ],
      isLoading: false,
      isLoadingMore: false,
      hasMore: false,
      sentinelRef: { current: null },
      refreshHistory: vi.fn(),
      fetchMore: vi.fn(),
    });
  });

  it('prompts wallet connection when userAddress is empty', () => {
    const onOpenConnectModal = vi.fn();
    render(
      <VaultActivitySection
        vault={vault}
        userAddress=""
        network="testnet"
        onOpenConnectModal={onOpenConnectModal}
      />
    );

    const btn = screen.getByRole('button', { name: /Connect Stellar Wallet/i });
    fireEvent.click(btn);
    expect(onOpenConnectModal).toHaveBeenCalledTimes(1);
  });

  it('filters activities by deposit and withdraw', () => {
    render(<VaultActivitySection vault={vault} userAddress="GUSER123" network="testnet" />);

    expect(screen.getAllByText('+10.00 USDC').length).toBeGreaterThan(0);
    expect(screen.getAllByText('-5.00 USDC').length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByRole('button', { name: /Deposits \(1\)/i })[0]);
    expect(screen.getAllByText('+10.00 USDC').length).toBeGreaterThan(0);
    expect(screen.queryByText('-5.00 USDC')).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: /Withdrawals \(1\)/i })[0]);
    expect(screen.getAllByText('-5.00 USDC').length).toBeGreaterThan(0);
    expect(screen.queryByText('+10.00 USDC')).not.toBeInTheDocument();
  });

  it('switches to On-Chain Governance tab', () => {
    render(<VaultActivitySection vault={vault} userAddress="GUSER123" network="testnet" />);
    fireEvent.click(screen.getByRole('tab', { name: /On-Chain Governance/i }));
    expect(screen.getByText('On-Chain Roles & Governance')).toBeInTheDocument();
  });
});
