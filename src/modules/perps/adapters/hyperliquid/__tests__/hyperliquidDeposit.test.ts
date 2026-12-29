import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useExchangeManager } from '../../../core/ExchangeManager';
import { getHyperliquidConfig } from '../../../core/config/networks';
import { depositToHyperliquid } from '../api/deposit';

const transferMock = vi.fn();

vi.mock('ethers', async importOriginal => {
  const actual = await importOriginal<typeof import('ethers')>();

  class MockBrowserProvider {
    provider: any;
    constructor(p: any) {
      this.provider = p;
    }
    async getSigner() {
      return {
        getAddress: async () => '0xUserAddress',
      };
    }
    async getNetwork() {
      return {
        chainId: BigInt(this.provider?._mockChainId ?? 42161),
      };
    }
    async getFeeData() {
      return (
        this.provider?._mockFeeData ?? {
          maxFeePerGas: 20_000_000n,
          maxPriorityFeePerGas: 0n,
          gasPrice: 20_000_000n,
        }
      );
    }
    async getBlock() {
      return {
        baseFeePerGas: this.provider?._mockBaseFee ?? 20_002_000n,
      };
    }
  }

  class MockContract {
    address: string;
    abi: any;
    signer: any;
    constructor(address: string, abi: any, signer: any) {
      this.address = address;
      this.abi = abi;
      this.signer = signer;
    }
    async transfer(...args: any[]) {
      return transferMock(...args);
    }
  }

  return {
    ...actual,
    BrowserProvider: MockBrowserProvider,
    Contract: MockContract,
  };
});

describe('Hyperliquid Deposit & Network Configuration', () => {
  beforeEach(() => {
    transferMock.mockReset();
    transferMock.mockResolvedValue({
      hash: '0xmockedtxhash123',
      wait: async () => ({ status: 1 }),
    });
  });
  it('correctly returns mainnet Arbitrum One bridge and USDC configurations', () => {
    const config = getHyperliquidConfig('mainnet');

    expect(config.l1ChainId).toBe(42161);
    expect(config.isTestnet).toBe(false);
    expect(config.depositBridge.toLowerCase()).toBe('0x2df1c51e09aecf9cacb7bc98cb1742757f163df7');
    expect(config.usdcAddress.toLowerCase()).toBe('0xaf88d065e77c8cc2239327c5edb3a432268e5831');
  });

  it('correctly returns testnet Arbitrum Sepolia bridge and USDC configurations', () => {
    const config = getHyperliquidConfig('testnet');

    expect(config.l1ChainId).toBe(421614);
    expect(config.isTestnet).toBe(true);
    expect(config.depositBridge.toLowerCase()).toBe('0x08cfc1b6b2dcf36a1480b99353a354aa8ac56f89');
    expect(config.usdcAddress.toLowerCase()).toBe('0x75faf114eafb1bdbe2f0316df893fd58ce46aa4d');
  });

  it('rejects deposit if wallet is on incorrect chain for testnet', async () => {
    useExchangeManager.setState({ currentNetwork: 'testnet' });

    const mockProviderOnMainnet = { _mockChainId: 42161 }; // Arbitrum One instead of Sepolia

    await expect(depositToHyperliquid(mockProviderOnMainnet, '50')).rejects.toThrow(
      /Network mismatch: Wallet is connected to chain 42161, but Hyperliquid testnet requires Arbitrum Sepolia/
    );
  });

  it('rejects deposit if wallet is on incorrect chain for mainnet', async () => {
    useExchangeManager.setState({ currentNetwork: 'mainnet' });

    const mockProviderOnBsc = { _mockChainId: 56 }; // BSC instead of Arbitrum One

    await expect(depositToHyperliquid(mockProviderOnBsc, '50')).rejects.toThrow(
      /Network mismatch: Wallet is connected to chain 56, but Hyperliquid mainnet requires Arbitrum One/
    );
  });

  it('successfully executes deposit on Arbitrum Sepolia when on testnet', async () => {
    useExchangeManager.setState({ currentNetwork: 'testnet' });

    const mockProviderOnSepolia = { _mockChainId: 421614 };
    const progressMessages: string[] = [];

    const res = await depositToHyperliquid(mockProviderOnSepolia, '25.5', progress => {
      progressMessages.push(progress.step);
    });

    expect(res.txHash).toBe('0xmockedtxhash123');
    expect(res.amount).toBe('25.5');
    expect(res.asset).toBe('USDC');
    expect(res.chainId).toBe(421614);
    expect(progressMessages).toContain('DEPOSITING');
  });

  it('rejects deposit below 5 USDC on mainnet', async () => {
    useExchangeManager.setState({ currentNetwork: 'mainnet' });

    const mockProviderOnMainnet = { _mockChainId: 42161 };

    await expect(depositToHyperliquid(mockProviderOnMainnet, '1')).rejects.toThrow(
      /Minimum deposit on Hyperliquid Mainnet is 5 USDC/
    );
  });

  it('successfully executes deposit on Arbitrum One when on mainnet', async () => {
    useExchangeManager.setState({ currentNetwork: 'mainnet' });

    const mockProviderOnMainnet = { _mockChainId: 42161 };
    const steps: string[] = [];

    const res = await depositToHyperliquid(mockProviderOnMainnet, '100', p => {
      steps.push(p.step);
    });

    expect(res.txHash).toBe('0xmockedtxhash123');
    expect(res.amount).toBe('100');
    expect(res.asset).toBe('USDC');
    expect(res.chainId).toBe(42161);
    expect(steps[0]).toBe('APPROVING');
    expect(steps).toContain('DEPOSITING');
    const overrides = transferMock.mock.calls[0]?.[2];
    expect(overrides?.maxFeePerGas).toBeGreaterThan(20_002_000n);
    expect(overrides?.maxPriorityFeePerGas).toBeGreaterThanOrEqual(1_000_000n);
  });

  it('retries once with a higher gas buffer on baseFee spike', async () => {
    useExchangeManager.setState({ currentNetwork: 'mainnet' });
    transferMock
      .mockRejectedValueOnce(
        new Error(
          'max fee per gas less than block base fee: maxFeePerGas: 20000000 baseFee: 20002000'
        )
      )
      .mockResolvedValueOnce({
        hash: '0xretryhash456',
        wait: async () => ({ status: 1 }),
      });

    const mockProviderOnMainnet = { _mockChainId: 42161 };
    const res = await depositToHyperliquid(mockProviderOnMainnet, '5');

    expect(res.txHash).toBe('0xretryhash456');
    expect(transferMock).toHaveBeenCalledTimes(2);
    expect(transferMock.mock.calls[1]?.[2]?.maxFeePerGas).toBeGreaterThan(
      transferMock.mock.calls[0]?.[2]?.maxFeePerGas
    );
  });
});
