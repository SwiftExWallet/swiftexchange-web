import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createCctpBridge,
  formatBridgeError,
  generateCctpIdempotencyKey,
  getCctpBridgeQuote,
  validateEvmAddress,
  validateStellarAddress,
  validateUsdcAmount,
} from '../evmToStellarCctpService';

const { mockFetchProxy } = vi.hoisted(() => ({
  mockFetchProxy: vi.fn(),
}));

vi.mock('../apiService', () => ({
  fetchApiResponseFromProxy: mockFetchProxy,
}));

vi.mock('../apiConfig', () => ({
  getCurrentNetwork: vi.fn(() => 'mainnet'),
}));

describe('evmToStellarCctpService', () => {
  const validEvm = '0x1111111111111111111111111111111111111111';
  const validStellar = 'GBG422AFCVE5D2W7G6W3ZG4A5RILR54QPZMO3ILJIIZVUYJ5YCEWAHYH';

  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchProxy.mockResolvedValue({ data: { id: 'tx-1', status: 'PENDING_SOURCE_TX' } });
  });

  it('validates EVM and Stellar addresses and USDC amounts', () => {
    expect(validateEvmAddress(validEvm).valid).toBe(true);
    expect(validateEvmAddress('not-an-address').valid).toBe(false);

    expect(validateStellarAddress(validStellar).valid).toBe(true);
    expect(validateStellarAddress('GABC').valid).toBe(false);

    expect(validateUsdcAmount('10.123456').valid).toBe(true);
    expect(validateUsdcAmount('10.1234567').valid).toBe(false);
    expect(validateUsdcAmount('0').valid).toBe(false);
  });

  it('formats bridge errors into standard codes', () => {
    expect(formatBridgeError(new Error('User rejected request')).error.code).toBe('USER_REJECTED');
    expect(formatBridgeError(new Error('Invalid amount')).error.code).toBe('INVALID_AMOUNT');
    expect(formatBridgeError(new Error('Invalid Stellar address')).error.code).toBe(
      'INVALID_ADDRESS'
    );
  });

  it('generates valid UUID v4 idempotency keys', () => {
    const k1 = generateCctpIdempotencyKey();
    const k2 = generateCctpIdempotencyKey();
    expect(k1).toMatch(/^[0-9a-f-]{36}$/i);
    expect(k1).not.toBe(k2);
  });

  it('requests quote with normalized payload', async () => {
    await getCctpBridgeQuote({
      evmAddress: validEvm,
      stellarAddress: validStellar,
      amount: '5.5',
      direction: 'EVM_TO_STELLAR',
      sourceChain: 'base',
    });

    expect(mockFetchProxy).toHaveBeenCalledWith(
      '/bridge/quote',
      'POST',
      expect.objectContaining({
        direction: 'EVM_TO_STELLAR',
        evmAddress: validEvm,
        stellarAddress: validStellar,
        amount: '5.5',
        sourceChain: 'base',
      }),
      1,
      false,
      undefined
    );
  });

  it('auto-generates idempotencyKey for STELLAR_TO_EVM in createCctpBridge', async () => {
    await createCctpBridge({
      evmAddress: validEvm,
      stellarAddress: validStellar,
      amount: '10',
      direction: 'STELLAR_TO_EVM',
      destinationChain: 'base',
    });

    const payload = mockFetchProxy.mock.calls[0][2];
    expect(payload.destinationChain).toBe('base');
    expect(payload.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('auto-generates idempotencyKey for EVM_TO_STELLAR in createCctpBridge when omitted', async () => {
    await createCctpBridge({
      evmAddress: validEvm,
      stellarAddress: validStellar,
      amount: '10',
      direction: 'EVM_TO_STELLAR',
      sourceChain: 'base',
    });

    const payload = mockFetchProxy.mock.calls[0][2];
    expect(payload.sourceChain).toBe('base');
    expect(payload.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/i);
  });
});
