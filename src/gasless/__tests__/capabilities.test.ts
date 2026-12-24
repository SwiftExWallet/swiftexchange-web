import { describe, expect, it, vi } from 'vitest';

import {
  detectWalletCapabilities,
  ensureWalletChain,
  isPimlico7702ChainSupported,
} from '../capabilities';
import type { Eip1193Provider } from '../types';

const TEST_ADDRESS = '0x1111111111111111111111111111111111111111';

describe('gasless capabilities & chain validation', () => {
  it('detects ERC-7677 paymasterService capability on Base Sepolia (84532)', async () => {
    const provider: Eip1193Provider = {
      request: vi.fn().mockResolvedValue({
        '0x14a34': {
          paymasterService: { supported: true },
        },
      }),
    };

    const caps = await detectWalletCapabilities(provider, TEST_ADDRESS, 84532);
    expect(caps.supportsGetCapabilities).toBe(true);
    expect(caps.supportsPaymasterService).toBe(true);
    expect(caps.supportsEip7702).toBe(false);
  });

  it('detects custom EIP-7702 authorization support', async () => {
    const provider: Eip1193Provider = {
      request: vi.fn().mockResolvedValue({
        '0xaa36a7': {
          eip7702: { supported: true, method: 'swiftex_sign7702' },
        },
      }),
    };

    const caps = await detectWalletCapabilities(provider, TEST_ADDRESS, 11155111);
    expect(caps.supportsEip7702).toBe(true);
    expect(caps.eip7702SignMethod).toBe('swiftex_sign7702');
  });

  it('gracefully handles third-party wallets (e.g. MetaMask) that reject wallet_getCapabilities', async () => {
    const provider: Eip1193Provider = {
      request: vi.fn().mockRejectedValue({ code: -32601, message: 'Method not found' }),
    };

    const caps = await detectWalletCapabilities(provider, TEST_ADDRESS, 1);
    expect(caps.supportsGetCapabilities).toBe(false);
    expect(caps.supportsPaymasterService).toBe(false);
    expect(caps.supportsEip7702).toBe(false);
    expect(caps.reason).toContain('wallet_getCapabilities');
  });

  it('waits for a slow phone wallet and does not call a timeout "unsupported"', async () => {
    vi.useFakeTimers();
    try {
      const slow: Eip1193Provider = {
        request: () =>
          new Promise(resolve =>
            setTimeout(
              () => resolve({ '0x2105': { paymasterService: { supported: true } } }),
              9_000
            )
          ),
      };
      const answered = detectWalletCapabilities(slow, TEST_ADDRESS, 8453);
      await vi.advanceTimersByTimeAsync(9_000);
      expect((await answered).supportsPaymasterService).toBe(true);

      const silent = detectWalletCapabilities(
        { request: () => new Promise(() => {}) },
        TEST_ADDRESS,
        8453
      );
      await vi.advanceTimersByTimeAsync(15_000);
      expect((await silent).reason).toContain('did not answer in time');
    } finally {
      vi.useRealTimers();
    }
  });

  it('validates Pimlico 7702 testnet and mainnet chain support', () => {
    expect(isPimlico7702ChainSupported(11155111)).toBe(true); // Sepolia
    expect(isPimlico7702ChainSupported(84532)).toBe(true); // Base Sepolia
    expect(isPimlico7702ChainSupported(8453)).toBe(true); // Base
    expect(isPimlico7702ChainSupported(43114)).toBe(false); // Avalanche does not support EIP-7702
    expect(isPimlico7702ChainSupported(999999)).toBe(false); // Unsupported
  });

  it('handles wrong network and user rejection (4001) on wallet_switchEthereumChain', async () => {
    const provider: Eip1193Provider = {
      request: vi.fn().mockImplementation(async ({ method }) => {
        if (method === 'eth_chainId') return '0x1';
        if (method === 'wallet_switchEthereumChain') {
          throw { code: 4001, message: 'User rejected the request' };
        }
        return null;
      }),
    };

    await expect(ensureWalletChain(provider, 8453)).rejects.toThrow('User rejected network switch');
  });
});
