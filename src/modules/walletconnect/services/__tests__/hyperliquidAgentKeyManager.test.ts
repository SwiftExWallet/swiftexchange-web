import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  HyperliquidIsolatedSigner,
  deriveHyperliquidAgentKey,
  getStoredAgentAddress,
  hasStoredAgentKey,
  purgeAgentKey,
  restoreAgentWallet,
  revokeHyperliquidAgentKey,
} from '../hyperliquidAgentKeyManager';

const {
  mockInitialize,
  mockGetOrCreateAgentKey,
  mockGetAddress,
  mockSignTypedData,
  mockRevokeKey,
  mockTransportRequest,
  mockApproveAgent,
} = vi.hoisted(() => ({
  mockInitialize: vi.fn(),
  mockGetOrCreateAgentKey: vi.fn(),
  mockGetAddress: vi.fn(),
  mockSignTypedData: vi.fn(),
  mockRevokeKey: vi.fn(),
  mockTransportRequest: vi.fn(),
  mockApproveAgent: vi.fn(),
}));

vi.mock('../signerIframeBridge', () => ({
  signerIframeBridge: {
    cachedAgentAddress: null as string | null,
    initialize: mockInitialize,
    getOrCreateAgentKey: mockGetOrCreateAgentKey,
    getAddress: mockGetAddress,
    signTypedData: mockSignTypedData,
    revokeKey: mockRevokeKey,
  },
}));

vi.mock('../keyVaultIndexedDB', () => ({
  destroyAESKey: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@nktkas/hyperliquid', () => ({
  HttpTransport: class MockHttpTransport {
    request = mockTransportRequest;
  },
}));

vi.mock('@nktkas/hyperliquid/api/exchange', () => ({
  approveAgent: mockApproveAgent,
}));

vi.mock('ethers', () => ({
  BrowserProvider: class MockBrowserProvider {
    getSigner = vi
      .fn()
      .mockResolvedValue({ address: '0xUser000000000000000000000000000000000001' });
  },
  Wallet: vi.fn(),
}));

vi.mock('../../store/walletConnectStore', () => ({
  useWalletStore: {
    getState: vi.fn(() => ({
      network: 'mainnet',
      connectedWallets: {
        evm: { address: '0xUser000000000000000000000000000000000001' },
      },
    })),
  },
}));

describe('hyperliquidAgentKeyManager', () => {
  const userAddr = '0xUser000000000000000000000000000000000001';
  const agentAddr = '0xAgent00000000000000000000000000000000001';

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    mockInitialize.mockResolvedValue(true);
    mockGetOrCreateAgentKey.mockResolvedValue(agentAddr);
    mockGetAddress.mockResolvedValue(agentAddr);
    mockRevokeKey.mockResolvedValue(true);
    mockSignTypedData.mockResolvedValue('0xsig');
  });

  it('HyperliquidIsolatedSigner delegates signTypedData to signerIframeBridge', async () => {
    const signer = new HyperliquidIsolatedSigner(agentAddr);
    await expect(signer.getAddress()).resolves.toBe(agentAddr);
    const sig = await signer.signTypedData({ name: 'HL' }, { Order: [] }, { px: 1 });
    expect(sig).toBe('0xsig');
    expect(mockSignTypedData).toHaveBeenCalledWith({ name: 'HL' }, { Order: [] }, { px: 1 });
  });

  it('deriveHyperliquidAgentKey throws when signerIframeBridge fails to initialize', async () => {
    mockInitialize.mockResolvedValue(false);
    await expect(deriveHyperliquidAgentKey(userAddr, {}, false)).rejects.toThrow(
      'Signer Service Unavailable'
    );
  });

  it('deriveHyperliquidAgentKey reuses already-approved agent via userRole and stores public address', async () => {
    mockTransportRequest.mockResolvedValueOnce({
      role: 'agent',
      data: { user: userAddr },
    });

    const result = await deriveHyperliquidAgentKey(userAddr, {}, false);
    expect(result.agentAddress).toBe(agentAddr);
    expect(mockApproveAgent).not.toHaveBeenCalled();
    expect(getStoredAgentAddress(false)).toBe(agentAddr);
    expect(hasStoredAgentKey(false)).toBe(true);
  });

  it('deriveHyperliquidAgentKey calls approveAgent when not yet registered on-chain', async () => {
    mockTransportRequest.mockResolvedValue(null);
    mockApproveAgent.mockResolvedValue({ status: 'ok' });

    const result = await deriveHyperliquidAgentKey(userAddr, {}, true);
    expect(result.agentAddress).toBe(agentAddr);
    expect(mockApproveAgent).toHaveBeenCalledTimes(1);
    expect(getStoredAgentAddress(true)).toBe(agentAddr);
  });

  it('restoreAgentWallet returns HyperliquidIsolatedSigner when stored address matches bridge address', async () => {
    localStorage.setItem('_sx_hl_agentaddr_mainnet', agentAddr);
    const restored = await restoreAgentWallet(false);
    expect(restored).toBeInstanceOf(HyperliquidIsolatedSigner);
    await expect(restored?.getAddress()).resolves.toBe(agentAddr);
  });

  it('restoreAgentWallet returns null when bridge fails to initialize', async () => {
    mockInitialize.mockResolvedValue(false);
    await expect(restoreAgentWallet(false)).resolves.toBeNull();
  });

  it('purgeAgentKey clears network-scoped localStorage without revoking shared bridge key for other networks', () => {
    localStorage.setItem('_sx_hl_agentaddr_testnet', agentAddr);
    localStorage.setItem('_sx_hl_agentaddr_mainnet', agentAddr);

    purgeAgentKey(true);
    expect(getStoredAgentAddress(true)).toBeNull();
    expect(getStoredAgentAddress(false)).toBe(agentAddr);
    expect(mockRevokeKey).not.toHaveBeenCalled();

    purgeAgentKey();
    expect(getStoredAgentAddress(false)).toBeNull();
    expect(mockRevokeKey).toHaveBeenCalledTimes(1);
  });

  it('revokeHyperliquidAgentKey submits zero-address approveAgent and purges local key', async () => {
    localStorage.setItem('_sx_hl_agentaddr_mainnet', agentAddr);
    mockApproveAgent.mockResolvedValue({ status: 'ok' });

    await revokeHyperliquidAgentKey(userAddr, {}, false);
    expect(mockApproveAgent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        agentAddress: '0x0000000000000000000000000000000000000000',
      })
    );
    expect(getStoredAgentAddress(false)).toBeNull();
  });
});
