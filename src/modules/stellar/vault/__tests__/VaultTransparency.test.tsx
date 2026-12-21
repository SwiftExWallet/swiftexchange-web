import { fireEvent, render, screen } from '@testing-library/react';

import { describe, expect, it, vi } from 'vitest';

import { VaultTransparency } from '../components/VaultTransparency';
import { TESTNET_VAULT_CONFIG } from '../config/vault.config';

describe('VaultTransparency', () => {
  const vault = TESTNET_VAULT_CONFIG.vaults[0];

  it('renders all governance roles and contract links', () => {
    render(<VaultTransparency vault={vault} network="testnet" />);

    expect(screen.getByText('Vault Manager')).toBeInTheDocument();
    expect(screen.getByText('Rebalance Manager')).toBeInTheDocument();
    expect(screen.getByText('Emergency Manager')).toBeInTheDocument();
    expect(screen.getByText('Fee Receiver')).toBeInTheDocument();
    expect(screen.getByText('View Contract on Stellar Expert')).toBeInTheDocument();
  });

  it('copies role address when copy button is clicked', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<VaultTransparency vault={vault} network="testnet" />);
    const copyBtn = screen.getByRole('button', { name: /Copy Vault Manager address/i });
    fireEvent.click(copyBtn);

    expect(writeText).toHaveBeenCalledWith(vault.roles.vaultManager);
  });
});
