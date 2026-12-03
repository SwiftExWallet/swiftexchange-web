import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { ROUTES } from '@/constants/routes';
import { useAssetSelectorModal } from '@/modules/commonfeature/components/useAssetSelectorModal';
import { usePortfolioStore } from '@/modules/walletconnect/store/portfolioStore';
import { useWalletStore } from '@/modules/walletconnect/store/walletConnectStore';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import QuickActions from '../QuickActions';

vi.mock('@/modules/commonfeature/components/useAssetSelectorModal', () => ({
  useAssetSelectorModal: vi.fn(),
}));

vi.mock('@/modules/walletconnect/store/walletConnectStore', () => ({
  useWalletStore: vi.fn(),
}));

vi.mock('@/modules/walletconnect/store/portfolioStore', () => ({
  usePortfolioStore: vi.fn(),
}));

describe('QuickActions', () => {
  const openAssetSelector = vi.fn();
  const refreshAssets = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAssetSelectorModal).mockReturnValue({ openAssetSelector } as any);
    vi.mocked(useWalletStore).mockImplementation((selector: any) =>
      selector({ network: 'mainnet', connectedWallets: { stellar: { address: 'G123' } } })
    );
    vi.mocked(usePortfolioStore).mockImplementation((selector: any) =>
      selector({
        assets: [],
        isLoading: false,
        isFetching: false,
        refreshAssets,
      })
    );
  });

  it('triggers Send and Receive asset selectors and links Swap, Buy, and Activity', () => {
    render(
      <MemoryRouter>
        <QuickActions />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Send/i }));
    expect(openAssetSelector).toHaveBeenCalledWith('SEND');

    fireEvent.click(screen.getByRole('button', { name: /Receive/i }));
    expect(openAssetSelector).toHaveBeenCalledWith('RECEIVE');

    expect(screen.getByRole('link', { name: /Swap/i })).toHaveAttribute(
      'href',
      ROUTES.TRADING_EVM_SWAP
    );
    expect(screen.getByRole('link', { name: /Buy/i })).toHaveAttribute(
      'href',
      ROUTES.TRADING_EVM_FIAT
    );
    expect(screen.getByRole('link', { name: /Activity/i })).toHaveAttribute(
      'href',
      ROUTES.TRANSACTIONS
    );

    fireEvent.click(screen.getByRole('button', { name: /Refresh Portfolio/i }));
    expect(refreshAssets).toHaveBeenCalledTimes(1);
  });
});
