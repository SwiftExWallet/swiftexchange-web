import { describe, expect, it, vi } from 'vitest';

import {
  PIMLICO_SIMPLE_7702_ACCOUNT,
  Pimlico7702Provider,
  buildErc20ApproveCall,
  isAllowed7702Delegation,
} from '../pimlico';
import type { Eip1193Provider, GaslessTokenInfo, WalletCapabilities } from '../types';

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

describe('Pimlico7702Provider', () => {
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

    expect(quote.feeDisplay).toContain('$0.00');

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
});
