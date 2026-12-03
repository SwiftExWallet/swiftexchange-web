import { fireEvent, render, screen } from '@testing-library/react';

import { useWalletConnect } from '@/modules/walletconnect/hooks/useWalletConnect';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { VaultPage } from '../VaultPage';
import { MAINNET_VAULT_CONFIG } from '../config/vault.config';
import { useVaultData } from '../hook/useVaultData';

vi.mock('@/components/layout/PageLayout', () => ({
  default: ({ title, headerActions, children }: any) => (
    <div>
      <h1>{title}</h1>
      <div>{headerActions}</div>
      <div>{children}</div>
    </div>
  ),
}));

vi.mock('@/modules/evm/utils/Chainregistry', () => ({
  getChainById: vi.fn().mockReturnValue({ assets: [] }),
}));

vi.mock('@/modules/walletconnect/hooks/useWalletConnect', () => ({
  useWalletConnect: vi.fn(),
}));

vi.mock('../hook/useVaultData', () => ({
  useVaultData: vi.fn(),
}));

vi.mock('../components/VaultActionConsole', () => ({
  VaultActionConsole: ({ vault, externalTab, prefilledAmount }: any) => (
    <div data-testid="action-console">
      <span>{vault.id}</span>
      <span>{externalTab}</span>
      <span>{prefilledAmount ?? ''}</span>
    </div>
  ),
}));

vi.mock('../components/VaultActivitySection', () => ({
  VaultActivitySection: () => <div data-testid="activity-section" />,
}));

vi.mock('../components/VaultRateModel', () => ({
  VaultRateModel: () => <div data-testid="rate-model" />,
}));

describe('VaultPage', () => {
  const vaults = MAINNET_VAULT_CONFIG.vaults;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useWalletConnect).mockReturnValue({
      connectedWallets: { stellar: { address: 'GUSER123' } },
      openModal: vi.fn(),
    } as any);
  });

  it('renders error retry state when initial RPC load fails', () => {
    const refreshData = vi.fn();
    vi.mocked(useVaultData).mockReturnValue({
      network: 'mainnet',
      stellarAddress: 'GUSER123',
      vaultConfigs: vaults,
      metrics: {},
      positions: {},
      walletBalances: {},
      usdPrices: {},
      totalUserDepositedUsd: 0,
      totalTvlUsd: 0,
      isLoading: false,
      error: 'RPC timeout',
      refreshData,
    });

    render(<VaultPage />);
    expect(screen.getByText('Soroban RPC Sync Issue')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Retry Connection/i }));
    expect(refreshData).toHaveBeenCalledTimes(1);
  });

  it('switches vaults, toggles rate model, and prefills yield on harvest click', () => {
    vi.mocked(useVaultData).mockReturnValue({
      network: 'mainnet',
      stellarAddress: 'GUSER123',
      vaultConfigs: vaults,
      metrics: {
        [vaults[0].id]: {
          vaultId: vaults[0].id,
          totalAssets: 70_800_000n,
          totalShares: 70_000_000n,
          idleAmount: 0n,
          investedAmount: 70_800_000n,
          sharePrice: 1.01,
          realizedApyPercent: 5.56,
          targetApyPercent: 5.56,
          utilizationPercent: 80,
          oraclePriceUsd: 1,
          feeBps: 500,
          lastUpdated: Date.now(),
        },
        [vaults[1].id]: {
          vaultId: vaults[1].id,
          totalAssets: 50_000_000n,
          totalShares: 50_000_000n,
          idleAmount: 0n,
          investedAmount: 50_000_000n,
          sharePrice: 1,
          realizedApyPercent: 0.24,
          targetApyPercent: 0.24,
          utilizationPercent: 20,
          oraclePriceUsd: 1.08,
          feeBps: 500,
          lastUpdated: Date.now(),
        },
      },
      positions: {
        [vaults[0].id]: {
          vaultId: vaults[0].id,
          userAddress: 'GUSER123',
          shares: 10_000_000n,
          underlyingAssets: 10_001_350n,
          depositedPrincipal: 10_000_000n,
          accruedYield: 1_350n,
          poolSharePercentage: 14,
          formatted: {
            shares: '1.0000',
            underlying: '1.00',
            deposited: '1.00',
            yield: '+0.000135',
          },
        },
      },
      walletBalances: {},
      usdPrices: { [vaults[0].id]: 1, [vaults[1].id]: 1.08 },
      totalUserDepositedUsd: 1,
      totalTvlUsd: 12.48,
      isLoading: false,
      error: null,
      refreshData: vi.fn(),
    });

    render(<VaultPage />);

    expect(screen.getAllByText('5.56%').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText(/\+0\.000135 USDC/));
    expect(screen.getByTestId('action-console')).toHaveTextContent('withdraw');
    expect(screen.getByTestId('action-console')).toHaveTextContent('0.000135');

    fireEvent.click(screen.getByRole('tab', { name: /EURC/i }));
    expect(screen.getByTestId('action-console')).toHaveTextContent(vaults[1].id);

    fireEvent.click(screen.getByRole('button', { name: /Blend Pool Interest Rate/i }));
    expect(screen.getByTestId('rate-model')).toBeInTheDocument();
  });
});
