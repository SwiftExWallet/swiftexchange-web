import { decodeFunctionData, erc20Abi, getAddress } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  PIMLICO_SIMPLE_7702_ACCOUNT,
  Pimlico7702Provider,
  buildErc20ApproveCall,
  computeGasServiceFeeBreakdown,
  getPimlicoProxyUrl,
  isAllowed7702Delegation,
} from '../pimlico';
import type { Eip1193Provider, GaslessQuote, GaslessTokenInfo, WalletCapabilities } from '../types';
import { buildWalletSendCallsRequest } from '../useGaslessSwap';

const mockReadContract = vi.hoisted(() => vi.fn());

vi.mock('viem', async importOriginal => {
  const actual = await importOriginal<typeof import('viem')>();
  return {
    ...actual,
    createPublicClient: vi.fn((args: unknown) => ({
      ...actual.createPublicClient(args as Parameters<typeof actual.createPublicClient>[0]),
      readContract: mockReadContract,
    })),
  };
});

const TEST_PAYMASTER = '0x888888888888Ec68A58AB8094Cc1AD20Ba3D2402' as const;
const TEST_ROUTER = '0x111111125421ca6dc452d289314280a0f8842a65' as const;
const TEST_SENDER = '0x1111111111111111111111111111111111111111' as const;

const TEST_TOKEN: GaslessTokenInfo = {
  address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  symbol: 'USDC',
  decimals: 6,
  chainId: 11155111,
};

const SUPPORTED_CAPS: WalletCapabilities = {
  supportsGetCapabilities: true,
  supportsPaymasterService: true,
  supportsEip7702: true,
  eip7702SignMethod: 'wallet_signAuthorization',
};

const UNSUPPORTED_CAPS: WalletCapabilities = {
  supportsGetCapabilities: false,
  supportsPaymasterService: false,
  supportsEip7702: false,
  reason: 'Gasless not available for this wallet',
};

function makeGasTokenQuote(overrides: Record<string, unknown> = {}): GaslessQuote {
  const routerApprove = buildErc20ApproveCall(
    TEST_TOKEN.address as `0x${string}`,
    TEST_ROUTER,
    1_000_000n
  );
  return {
    providerId: 'pimlico_7702',
    providerLabel: 'Gas Station (Zero Native Gas)',
    fromChainId: 8453,
    toChainId: 8453,
    sellToken: { ...TEST_TOKEN, chainId: 8453 },
    buyToken: { ...TEST_TOKEN, chainId: 8453 },
    sellAmountRaw: '1000000',
    estimatedBuyAmountRaw: '1000000',
    minBuyAmountRaw: '1000000',
    feeDisplay: '~0.01 USDC (Gas Station)',
    routeSummary: 'Gas Station · USDC Gas',
    expiresAt: Date.now() + 60_000,
    requiresApproval: false,
    supportsPermit: false,
    raw: {
      calls: [
        {
          to: routerApprove.to,
          data: routerApprove.data,
          value: '0',
        },
      ],
      gasTokenAddress: TEST_TOKEN.address.toLowerCase(),
      gasTokenSymbol: 'USDC',
      gasTokenDecimals: 6,
      gasTokenPaymaster: TEST_PAYMASTER,
      estimatedGasFeeRaw: '10000', // 0.01 USDC
      ...overrides,
    },
  };
}

describe('Pimlico7702Provider', () => {
  beforeEach(() => {
    mockReadContract.mockReset();
  });

  it('enforces the audited Pimlico Simple7702Account delegation allowlist', () => {
    expect(isAllowed7702Delegation(PIMLICO_SIMPLE_7702_ACCOUNT)).toBe(true);
    expect(isAllowed7702Delegation('0x000000000000000000000000000000000000dead')).toBe(false);
    expect(isAllowed7702Delegation(undefined)).toBe(false);
  });

  it('rejects unsupported chains and unsupported wallets cleanly', async () => {
    const provider = new Pimlico7702Provider();

    const badChain = await provider.isSupported(999999, TEST_TOKEN, SUPPORTED_CAPS);
    expect(badChain.supported).toBe(false);

    const badWallet = await provider.isSupported(11155111, TEST_TOKEN, UNSUPPORTED_CAPS);
    expect(badWallet.supported).toBe(false);
    expect(badWallet.reason).toContain('Gasless not available');
  });

  it('quotes and builds a signing request for batched approve + swap calls on Sepolia', async () => {
    mockReadContract.mockResolvedValue(2_000_000n); // 2 USDC balance & allowance
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      let result: unknown = { quotes: [] };
      if (body.method === 'pimlico_getTokenQuotes') {
        result = {
          quotes: [
            {
              paymaster: TEST_PAYMASTER,
              token: TEST_TOKEN.address,
              postOpGas: '0x4a2e',
              exchangeRate: '0x645f30',
              exchangeRateNativeToUsd: '0x5b3a40',
            },
          ],
        };
      } else if (body.method === 'pimlico_getUserOperationGasPrice') {
        result = {
          slow: { maxFeePerGas: '0x3b9aca00', maxPriorityFeePerGas: '0x59682f00' },
          standard: { maxFeePerGas: '0x3b9aca00', maxPriorityFeePerGas: '0x59682f00' },
          fast: { maxFeePerGas: '0x3b9aca00', maxPriorityFeePerGas: '0x59682f00' },
        };
      }
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id ?? 1, result }), {
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const pimlico = new Pimlico7702Provider();
      const mockWallet: Eip1193Provider = {
        request: vi.fn().mockResolvedValue('bundle-123'),
      };

      const approveCall = buildErc20ApproveCall(
        TEST_TOKEN.address as `0x${string}`,
        '0x111111125421ca6dc452d289314280a0f8842a65',
        1000000n
      );

      const quote = await pimlico.quote({
        fromChainId: 11155111,
        toChainId: 11155111,
        sellToken: TEST_TOKEN,
        buyToken: TEST_TOKEN,
        amount: '1000000',
        humanAmount: '1',
        senderAddress: '0x1111111111111111111111111111111111111111',
        calls: [approveCall],
      });

      expect(quote.feeDisplay).toContain('USDC');
      expect(quote.feeDisplay).not.toContain('Sponsored');

      const signingReq = await pimlico.buildSigningRequest(
        quote,
        '0x1111111111111111111111111111111111111111',
        mockWallet,
        SUPPORTED_CAPS
      );

      expect(signingReq.noticeType).toBe('authorization');
      expect(signingReq.delegationAddress).toBe(PIMLICO_SIMPLE_7702_ACCOUNT);

      const submitted = await pimlico.submit(
        {
          providerId: 'pimlico_7702',
          signingRequest: signingReq,
          signature: '0x',
          bundleId: 'bundle-123',
        },
        mockWallet,
        SUPPORTED_CAPS
      );
      expect(submitted.id).toBe('bundle-123');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects quote upfront when no supported gas token is available instead of showing $0.00 Sponsored', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      const result = body.method === 'pimlico_getSupportedTokens' ? [] : { quotes: [] };
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id ?? 1, result }), {
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const pimlico = new Pimlico7702Provider();
      await expect(
        pimlico.quote({
          fromChainId: 11155111,
          toChainId: 11155111,
          sellToken: { ...TEST_TOKEN, address: '0x0000000000000000000000000000000000000001' },
          buyToken: { ...TEST_TOKEN, address: '0x0000000000000000000000000000000000000002' },
          amount: '1000000',
          humanAmount: '1',
          senderAddress: TEST_SENDER,
          calls: [
            buildErc20ApproveCall(TEST_TOKEN.address as `0x${string}`, TEST_ROUTER, 1_000_000n),
          ],
        })
      ).rejects.toMatchObject({
        message: expect.stringContaining('Hold a supported gas token'),
        fallbackToNormal: true,
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('sends Pimlico calls to our backend, which holds the key', () => {
    vi.stubEnv('VITE_BASE_SERVER_URL_TEST', 'https://api.example/api/v1/');
    vi.stubEnv('VITE_BASE_SERVER_URL_PROD', 'https://api.example/api/v1/');
    expect(getPimlicoProxyUrl(8453)).toBe('https://api.example/api/v1/gasless/rpc/8453');
    vi.unstubAllEnvs();
  });

  it('asks for the token quote of EntryPoint v0.8, so the approval goes to the paymaster that charges', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      const result = body.method === 'pimlico_getSupportedTokens' ? [] : { quotes: [] };
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id ?? 1, result }), {
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      await new Pimlico7702Provider().getSupportedGasTokenQuote(
        8453,
        '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
      );
      const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
      expect(body.method).toBe('pimlico_getTokenQuotes');
      expect(body.params[1]).toBe('0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('blocks untrusted 7702 delegation addresses on submit', async () => {
    const pimlico = new Pimlico7702Provider();
    const mockWallet: Eip1193Provider = { request: vi.fn() };

    await expect(
      pimlico.submit(
        {
          providerId: 'pimlico_7702',
          signature: '0x1234',
          signingRequest: {
            providerId: 'pimlico_7702',
            chainId: 11155111,
            noticeTitle: 'Auth',
            noticeDescription: 'Auth',
            noticeType: 'authorization',
            readablePreview: [],
            delegationAddress: '0x000000000000000000000000000000000000dead',
            metadata: {},
          },
        },
        mockWallet,
        SUPPORTED_CAPS
      )
    ).rejects.toThrow('Blocked untrusted EIP-7702 delegation address');
  });

  it('computes Gas Station fee breakdown with configurable surcharge (default 10% and 0%)', () => {
    const baseFee = 1_000_000n; // 1.00 USDC (6 decimals)

    const with10Pct = computeGasServiceFeeBreakdown(baseFee, 1000, 6);
    expect(with10Pct.surchargeRaw).toBe(100_000n);
    expect(with10Pct.totalGasFeeRaw).toBe(1_100_000n);
    expect(with10Pct.surchargePercent).toBe(10);
    expect(with10Pct.baseGasFeeFormatted).toBe('1');
    expect(with10Pct.surchargeFormatted).toBe('0.1');
    expect(with10Pct.totalGasFeeFormatted).toBe('1.1');

    const with0Pct = computeGasServiceFeeBreakdown(baseFee, 0, 6);
    expect(with0Pct.surchargeRaw).toBe(0n);
    expect(with0Pct.totalGasFeeRaw).toBe(1_000_000n);
    expect(with0Pct.surchargePercent).toBe(0);
    expect(with0Pct.totalGasFeeFormatted).toBe('1');

    const with5Pct = computeGasServiceFeeBreakdown(baseFee, 500, 6);
    expect(with5Pct.surchargeRaw).toBe(50_000n);
    expect(with5Pct.totalGasFeeRaw).toBe(1_050_000n);
    expect(with5Pct.surchargePercent).toBe(5);
  });

  it('prepends approve(paymaster, 0.2 USDC) when allowance is below threshold', async () => {
    mockReadContract.mockResolvedValue(0n);

    const pimlico = new Pimlico7702Provider();
    const mockWallet: Eip1193Provider = { request: vi.fn() };
    const signingReq = await pimlico.buildSigningRequest(
      makeGasTokenQuote(),
      TEST_SENDER,
      mockWallet,
      SUPPORTED_CAPS
    );

    expect(mockReadContract).toHaveBeenCalledWith(
      expect.objectContaining({
        functionName: 'allowance',
        args: [TEST_SENDER, TEST_PAYMASTER],
      })
    );
    expect(signingReq.calls).toHaveLength(2);
    expect(signingReq.metadata.paymasterApprovalPrepended).toBe(true);
    expect(signingReq.metadata.paymasterApprovalAmountRaw).toBe('200000'); // 0.2 USDC
    expect(signingReq.metadata.gasTokenAddress).toBe(getAddress(TEST_TOKEN.address));

    const decoded = decodeFunctionData({
      abi: erc20Abi,
      data: signingReq.calls![0].data,
    });
    expect(decoded.functionName).toBe('approve');
    expect(decoded.args).toEqual([TEST_PAYMASTER, 200_000n]);
  });

  it('skips paymaster approve when existing allowance covers threshold and fee', async () => {
    mockReadContract.mockResolvedValue(500_000n); // 0.5 USDC

    const pimlico = new Pimlico7702Provider();
    const mockWallet: Eip1193Provider = { request: vi.fn() };
    const signingReq = await pimlico.buildSigningRequest(
      makeGasTokenQuote(),
      TEST_SENDER,
      mockWallet,
      SUPPORTED_CAPS
    );

    expect(signingReq.calls).toHaveLength(1);
    expect(signingReq.metadata.paymasterApprovalPrepended).toBe(false);
  });

  it('uses 2x estimated gas fee when it exceeds config paymasterApprovalAmount', async () => {
    mockReadContract.mockResolvedValue(0n);

    const pimlico = new Pimlico7702Provider();
    const mockWallet: Eip1193Provider = { request: vi.fn() };
    const signingReq = await pimlico.buildSigningRequest(
      makeGasTokenQuote({ estimatedGasFeeRaw: '300000' }), // 0.3 USDC fee -> 0.6 USDC buffer
      TEST_SENDER,
      mockWallet,
      SUPPORTED_CAPS
    );

    expect(signingReq.calls).toHaveLength(2);
    expect(signingReq.metadata.paymasterApprovalAmountRaw).toBe('600000');
  });

  it('does not prepend a duplicate paymaster approve call', async () => {
    mockReadContract.mockResolvedValue(0n);

    const existingApprove = buildErc20ApproveCall(
      TEST_TOKEN.address as `0x${string}`,
      TEST_PAYMASTER,
      200_000n
    );

    const pimlico = new Pimlico7702Provider();
    const mockWallet: Eip1193Provider = { request: vi.fn() };
    const signingReq = await pimlico.buildSigningRequest(
      makeGasTokenQuote({
        calls: [{ to: existingApprove.to, data: existingApprove.data, value: '0' }],
      }),
      TEST_SENDER,
      mockWallet,
      SUPPORTED_CAPS
    );

    expect(mockReadContract).not.toHaveBeenCalled();
    expect(signingReq.calls).toHaveLength(1);
    expect(signingReq.metadata.paymasterApprovalPrepended).toBe(false);
  });

  it('includes ERC-7677 paymasterService.context.token in wallet_sendCalls when gas token is set', async () => {
    mockReadContract.mockResolvedValue(500_000n);

    const pimlico = new Pimlico7702Provider();
    const mockWallet: Eip1193Provider = { request: vi.fn() };
    const withGasToken = await pimlico.buildSigningRequest(
      makeGasTokenQuote(),
      TEST_SENDER,
      mockWallet,
      SUPPORTED_CAPS
    );

    const sendCallsWithToken = buildWalletSendCallsRequest(TEST_SENDER, withGasToken);
    expect(sendCallsWithToken.method).toBe('wallet_sendCalls');
    expect(sendCallsWithToken.params[0].capabilities.paymasterService).toEqual({
      url: expect.stringContaining('/gasless/rpc/8453'),
      context: { token: getAddress(TEST_TOKEN.address) },
    });

    const withoutGasToken = await pimlico.buildSigningRequest(
      makeGasTokenQuote({
        gasTokenAddress: undefined,
        gasTokenPaymaster: undefined,
      }),
      TEST_SENDER,
      mockWallet,
      SUPPORTED_CAPS
    );
    const sendCallsNoToken = buildWalletSendCallsRequest(TEST_SENDER, withoutGasToken);
    expect(sendCallsNoToken.params[0].capabilities.paymasterService).toEqual({
      url: expect.stringContaining('/gasless/rpc/8453'),
    });
    expect(sendCallsNoToken.params[0].capabilities.paymasterService).not.toHaveProperty('context');
  });

  it('scales paymaster approval for 18-decimal tokens and falls back to approving if allowance read fails', async () => {
    mockReadContract.mockRejectedValue(new Error('RPC timeout'));

    const pimlico = new Pimlico7702Provider();
    const mockWallet: Eip1193Provider = { request: vi.fn() };
    const signingReq = await pimlico.buildSigningRequest(
      makeGasTokenQuote({
        gasTokenDecimals: 18,
        estimatedGasFeeRaw: '10000000000000000', // 0.01 USDT (18 dec)
      }),
      TEST_SENDER,
      mockWallet,
      SUPPORTED_CAPS
    );

    expect(signingReq.calls).toHaveLength(2);
    expect(signingReq.metadata.paymasterApprovalPrepended).toBe(true);
    expect(signingReq.metadata.paymasterApprovalAmountRaw).toBe('200000000000000000'); // 0.2 USDT (18 dec)
  });
});
