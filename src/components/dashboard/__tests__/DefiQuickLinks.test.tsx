import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { ROUTES } from '@/constants/routes';
import { describe, expect, it } from 'vitest';

import { DefiQuickLinks } from '../DefiQuickLinks';

describe('DefiQuickLinks', () => {
  it('renders Earn, Perps, RWA, and Stellar PnL links pointing to their exact routes', () => {
    render(
      <MemoryRouter>
        <DefiQuickLinks />
      </MemoryRouter>
    );

    expect(screen.getByRole('link', { name: /Earn/i })).toHaveAttribute('href', ROUTES.EARN);
    expect(screen.getByRole('link', { name: /Perps/i })).toHaveAttribute(
      'href',
      ROUTES.TRADING_PERPS
    );
    expect(screen.getByRole('link', { name: /RWA/i })).toHaveAttribute(
      'href',
      ROUTES.TRADING_EVM_SWAP
    );
    expect(screen.getByRole('link', { name: /Stellar PnL/i })).toHaveAttribute(
      'href',
      ROUTES.PORTFOLIO
    );
  });
});
