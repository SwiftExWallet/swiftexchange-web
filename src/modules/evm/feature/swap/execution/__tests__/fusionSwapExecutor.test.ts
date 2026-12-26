import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WalletType } from '../../../../../walletconnect/constants/Wallet';
import { execute1InchFusionSwap } from '../fusionSwapExecutor';

const mockReadAllowance = vi.hoisted(() => vi.fn());
const mockEnsureFusionAllowance = vi.hoisted(() => vi.fn());

vi.mock('../approvalExecutor', () => ({
  readAllowance: mockReadAllowance,
  ensureFusionAllowance: mockEnsureFusionAllowance,
}));

const SENDER = '0xaabbd1b8ac273bc50f2b7fc0be4b206bd91d1849';
const USDC_BASE = {
  address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  symbol: 'USDC',
  decimals: 6,
  chainId: 8453,
  isNative: false,
};
const ETH_BASE = {
  address: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
  symbol: 'ETH',
  decimals: 18,
  chainId: 8453,
  isNative: true,
};
const USDT_BSC = {
  address: '0x55d398326f99059fF775485246999027B3197955',
  symbol: 'USDT',
  decimals: 18,
  chainId: 56,
  isNative: false,
};

function makeQuote(overrides: Record<string, unknown> = {}) {
  return {
    quoteId: 'q-123',
    presets: {
      fast: {
        startAuctionIn: 10,
        auctionDuration: 180,
        secretsCount: 1,
      },
    },
    ...overrides,
  };
}

function makeDeps(preparePermit2?: ReturnType<typeof vi.fn>) {
  const provider = {
    request: vi.fn(async ({ method }: { method: string }) => {
      if (method === 'eth_chainId') return '0x2105'; // 8453 Base
      if (method === 'eth_signTypedData_v4') return '0x' + 'ab'.repeat(65);
      return null;
    }),
  };
  const build1InchFusionOrder = vi.fn().mockResolvedValue({
    orderHash: '0xorderhash',
    extension: '0x',
    quoteId: 'q-123',
    typedData: {
      domain: { chainId: 8453 },
      types: { Order: [] },
      primaryType: 'Order',
      message: {
        maker: SENDER,
        makerAsset: USDC_BASE.address,
        takerAsset: ETH_BASE.address,
        makingAmount: '1000000',
        takingAmount: '500000000000000',
        makerTraits: '0',
        salt: '1',
        receiver: SENDER,
      },
    },
  });
  const submit1InchFusionOrder = vi.fn().mockResolvedValue({ success: true });
  const simulateSwapTransaction = vi.fn().mockResolvedValue({
    canProceed: true,
    errors: [],
    warnings: [],
  });

  return {
    provider,
    deps: {
      simulateSwapTransaction,
      build1InchFusionOrder,
      submit1InchFusionOrder,
      getProvider: (type: WalletType) => (type === WalletType.EVM ? provider : null),
      ...(preparePermit2 ? { preparePermit2 } : {}),
    },
  };
}

describe('execute1InchFusionSwap permit-first flow', () => {
  beforeEach(() => {
    mockReadAllowance.mockReset();
    mockEnsureFusionAllowance.mockReset();
    mockReadAllowance.mockResolvedValue(0n);
    mockEnsureFusionAllowance.mockResolvedValue(undefined);
  });

  it('uses EIP-2612 off-chain permit on same-chain swaps without calling ensureFusionAllowance', async () => {
    const preparePermit2 = vi.fn().mockResolvedValue({
      mode: 'eip2612',
      typedData: {
        domain: {
          name: 'USD Coin',
          version: '2',
          chainId: 8453,
          verifyingContract: USDC_BASE.address,
        },
        types: { Permit: [] },
        primaryType: 'Permit',
        message: {
          owner: SENDER,
          spender: '0x111111125421ca6dc452d289314280a0f8842a65',
          value: '1000000',
          nonce: '3',
          deadline: '1900000000',
        },
      },
    });
    const { provider, deps } = makeDeps(preparePermit2);

    const hash = await execute1InchFusionSwap(
      8453,
      makeQuote(),
      'fast',
      SENDER,
      USDC_BASE,
      ETH_BASE,
      '1',
      deps
    );

    expect(hash).toBe('0xorderhash');
    expect(mockEnsureFusionAllowance).not.toHaveBeenCalled();
    expect(provider.request).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'eth_signTypedData_v4' })
    );
    expect(deps.build1InchFusionOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        eip2612: {
          signature: '0x' + 'ab'.repeat(65),
          value: '1000000',
          nonce: '3',
          deadline: '1900000000',
        },
      })
    );
    expect(deps.build1InchFusionOrder.mock.calls[0][0].usePermit2).toBeUndefined();
  });

  it('uses Permit2 off-chain signature when signatureRequired is true', async () => {
    const preparePermit2 = vi.fn().mockResolvedValue({
      mode: 'permit2',
      signatureRequired: true,
      typedData: {
        domain: {
          name: 'Permit2',
          chainId: 8453,
          verifyingContract: '0x000000000022d473030f116ddee9f6b43ac78ba3',
        },
        types: { PermitSingle: [] },
        primaryType: 'PermitSingle',
        message: {
          details: {
            token: USDC_BASE.address,
            amount: '1000000',
            expiration: '1900000000',
            nonce: '7',
          },
          spender: '0x111111125421ca6dc452d289314280a0f8842a65',
          sigDeadline: '1900000000',
        },
      },
    });
    const { deps } = makeDeps(preparePermit2);

    await execute1InchFusionSwap(8453, makeQuote(), 'fast', SENDER, USDC_BASE, ETH_BASE, '1', deps);

    expect(mockEnsureFusionAllowance).not.toHaveBeenCalled();
    expect(deps.build1InchFusionOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        usePermit2: true,
        permit2: {
          signature: '0x' + 'ab'.repeat(65),
          amount: '1000000',
          expiration: '1900000000',
          nonce: '7',
          sigDeadline: '1900000000',
        },
      })
    );
  });

  it('skips permit signing and on-chain approve when Permit2 signatureRequired is false', async () => {
    const preparePermit2 = vi.fn().mockResolvedValue({
      mode: 'permit2',
      signatureRequired: false,
    });
    const { provider, deps } = makeDeps(preparePermit2);

    await execute1InchFusionSwap(8453, makeQuote(), 'fast', SENDER, USDC_BASE, ETH_BASE, '1', deps);

    expect(mockEnsureFusionAllowance).not.toHaveBeenCalled();
    const signCalls = provider.request.mock.calls.filter(
      ([args]) => args.method === 'eth_signTypedData_v4'
    );
    expect(signCalls).toHaveLength(1); // Only the Fusion order itself
    expect(deps.build1InchFusionOrder).toHaveBeenCalledWith(
      expect.objectContaining({ usePermit2: true })
    );
  });

  it('skips permit signing and on-chain approve when mode is router', async () => {
    const preparePermit2 = vi.fn().mockResolvedValue({ mode: 'router' });
    const { deps } = makeDeps(preparePermit2);

    await execute1InchFusionSwap(8453, makeQuote(), 'fast', SENDER, USDC_BASE, ETH_BASE, '1', deps);

    expect(mockEnsureFusionAllowance).not.toHaveBeenCalled();
    expect(deps.build1InchFusionOrder.mock.calls[0][0].eip2612).toBeUndefined();
    expect(deps.build1InchFusionOrder.mock.calls[0][0].usePermit2).toBeUndefined();
  });

  it('falls back to on-chain approve when mode is approve', async () => {
    const preparePermit2 = vi.fn().mockResolvedValue({ mode: 'approve' });
    const { deps } = makeDeps(preparePermit2);

    await execute1InchFusionSwap(8453, makeQuote(), 'fast', SENDER, USDC_BASE, ETH_BASE, '1', deps);

    expect(mockEnsureFusionAllowance).toHaveBeenCalledTimes(1);
  });

  it('falls back to on-chain approve when preparePermit2 returns null', async () => {
    const preparePermit2 = vi.fn().mockResolvedValue(null);
    const { deps } = makeDeps(preparePermit2);

    await execute1InchFusionSwap(8453, makeQuote(), 'fast', SENDER, USDC_BASE, ETH_BASE, '1', deps);

    expect(mockEnsureFusionAllowance).toHaveBeenCalledTimes(1);
  });

  it('does not call preparePermit2 on cross-chain Fusion+ swaps', async () => {
    const preparePermit2 = vi.fn().mockResolvedValue({ mode: 'eip2612' });
    const { deps } = makeDeps(preparePermit2);

    await execute1InchFusionSwap(8453, makeQuote(), 'fast', SENDER, USDC_BASE, USDT_BSC, '1', deps);

    expect(preparePermit2).not.toHaveBeenCalled();
    expect(mockEnsureFusionAllowance).toHaveBeenCalledTimes(1);
  });

  it('throws immediately instead of falling back to on-chain approve when user rejects permit', async () => {
    const preparePermit2 = vi.fn().mockResolvedValue({
      mode: 'eip2612',
      typedData: {
        domain: {
          name: 'USD Coin',
          version: '2',
          chainId: 8453,
          verifyingContract: USDC_BASE.address,
        },
        types: { Permit: [] },
        primaryType: 'Permit',
        message: { value: '1000000', nonce: '1', deadline: '1900000000' },
      },
    });
    const { provider, deps } = makeDeps(preparePermit2);
    provider.request.mockImplementation(async ({ method }: { method: string }) => {
      if (method === 'eth_chainId') return '0x2105';
      if (method === 'eth_signTypedData_v4') {
        throw { code: 4001, message: 'User rejected the request' };
      }
      return null;
    });

    await expect(
      execute1InchFusionSwap(8453, makeQuote(), 'fast', SENDER, USDC_BASE, ETH_BASE, '1', deps)
    ).rejects.toThrow('User rejected');
    expect(mockEnsureFusionAllowance).not.toHaveBeenCalled();
  });
});
