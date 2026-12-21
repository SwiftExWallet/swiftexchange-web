import { describe, expect, it, vi } from 'vitest';

import {
  convertToAssets,
  convertToShares,
  copyTextToClipboard,
  formatCompactNumber,
  formatCurrency,
  formatMaxTokenUnits,
  formatPreciseUnits,
  formatTokenUnits,
  parseTokenUnits,
  sanitizeDecimalInput,
  shortenAddress,
  stroopsToNumber,
} from '../utils/vaultFormatters';

describe('vaultFormatters', () => {
  it('parses token units to stroops with rounding down', () => {
    expect(parseTokenUnits('')).toBe(0n);
    expect(parseTokenUnits('  ')).toBe(0n);
    expect(parseTokenUnits('-5')).toBe(0n);
    expect(parseTokenUnits('1,234.56')).toBe(12345600000n);
    expect(parseTokenUnits('0.00000019', 7)).toBe(1n);
  });

  it('formats token units and precise units', () => {
    expect(formatTokenUnits(0n)).toBe('0.00');
    expect(formatTokenUnits(123456789n, 7)).toBe('12.34');
    expect(formatPreciseUnits(0n, 7, 4)).toBe('0.0000');
    expect(formatPreciseUnits(123456789n, 7, 4)).toBe('12.3456');
    expect(formatMaxTokenUnits(0n, 7)).toBe('0.00');
    expect(formatMaxTokenUnits(500_000_000n, 7)).toBe('50.00');
    expect(formatMaxTokenUnits(2_499_123n, 7)).toBe('0.2499123');
    expect(formatMaxTokenUnits(12_500_000n, 7)).toBe('1.25');
  });

  it('converts stroops to number safely', () => {
    expect(stroopsToNumber(10000000n, 7)).toBe(1);
    expect(stroopsToNumber('invalid', 7)).toBe(0);
  });

  it('formats currency and compact numbers', () => {
    expect(formatCurrency(1234.5)).toBe('$1,234.50');
    expect(formatCurrency('NaN')).toBe('$0.00');
    expect(formatCompactNumber(500)).toBe('500.00');
    expect(formatCompactNumber(2500)).toBe('2.50K');
    expect(formatCompactNumber(3_400_000)).toBe('3.40M');
    expect(formatCompactNumber(1_500_000_000)).toBe('1.50B');
  });

  it('shortens long addresses and leaves short strings intact', () => {
    expect(shortenAddress('GBQH5CABCDEF12345678903YWO', 6, 4)).toBe('GBQH5C...3YWO');
    expect(shortenAddress('SHORT', 6, 4)).toBe('SHORT');
    expect(shortenAddress('')).toBe('');
  });

  it('sanitizes decimal inputs cleanly', () => {
    expect(sanitizeDecimalInput('abc12.345xyz', 2)).toBe('12.34');
    expect(sanitizeDecimalInput('.5', 7)).toBe('0.5');
    expect(sanitizeDecimalInput('1.2.3.4', 7)).toBe('1.234');
    expect(sanitizeDecimalInput('abc', 7)).toBe('');
  });

  it('converts between shares and assets', () => {
    expect(convertToAssets(0n, 100n, 100n)).toBe(0n);
    expect(convertToAssets(50n, 200n, 100n)).toBe(100n);
    expect(convertToShares(0n, 100n, 100n)).toBe(0n);
    expect(convertToShares(100n, 0n, 0n)).toBe(100n);
    expect(convertToShares(100n, 200n, 100n)).toBe(50n);
  });

  it('copies text to clipboard safely', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    expect(await copyTextToClipboard('hello')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello');
  });
});
