import { render, screen } from '@testing-library/react';

import { describe, expect, it } from 'vitest';

import { VaultRateModel } from '../components/VaultRateModel';

describe('VaultRateModel', () => {
  it('renders utilization metrics and accessible SVG chart', () => {
    render(
      <VaultRateModel
        utilizationPercent={62.5}
        currentApr={7.42}
        baseApr={1.5}
        targetUtil={80}
        maxUtil={90}
      />
    );

    expect(screen.getByText('Current (7.42%)')).toBeInTheDocument();
    expect(screen.getByText('Base (1.50%)')).toBeInTheDocument();
    expect(screen.getByText('Util (62.5%)')).toBeInTheDocument();
    expect(screen.getByText('62.50%')).toBeInTheDocument();
    expect(screen.getByText('80.00%')).toBeInTheDocument();
    expect(screen.getByText('90.00%')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Interest rate model chart/i })).toBeInTheDocument();
  });

  it('clamps out-of-range utilization and high APR safely', () => {
    render(<VaultRateModel utilizationPercent={150} currentApr={45} baseApr={30} />);
    expect(screen.getByText('Util (100.0%)')).toBeInTheDocument();
    expect(screen.getByText('100.00%')).toBeInTheDocument();
  });
});
