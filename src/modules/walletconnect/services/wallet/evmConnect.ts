import { getEVMChains } from '../../config/chains';
import { WALLET_METADATA_MAP } from '../../constants/Wallet';
import { setupEVMListeners, setupWalletConnectListeners } from './eventListeners';
import {
  connectWithReownModal,
  getOrCreateProvider,
  isExtensionInstalled,
  resolveEvmProvider,
  wrapProviderRequests,
} from './providerRegistry';
import type { WalletServiceContext, WalletSession } from './types';

function getSessionMetadata(walletId: string, peerMetadata?: any) {
  const fallback = WALLET_METADATA_MAP[walletId] || WALLET_METADATA_MAP['walletconnect'];
  return {
    peerName: peerMetadata?.name || fallback?.name || walletId,
    peerIcon: peerMetadata?.icons?.[0] || fallback?.icon || '',
    peerRedirect: peerMetadata?.redirect || undefined,
  };
}

// ---------------------------------------------------------------------------
// connectChainWallet — public entry point
// ---------------------------------------------------------------------------

export async function connectChainWallet(
  ctx: WalletServiceContext,
  walletId: string
): Promise<WalletSession> {
  const type = 'evm';
  ctx.emitState(type, 'connecting');

  try {
    let provider: any;
    let evmAddress: string | undefined;
    let evmChainId: number | undefined;
    let peerName: string | undefined;
    let peerIcon: string | undefined;
    let peerRedirect: { native?: string; universal?: string } | undefined;

    const networkTag = (ctx.currentNetwork || 'mainnet').toUpperCase();
    let isExtension = isExtensionInstalled(ctx, walletId);

    console.info(
      `[WalletConnect:${networkTag}] Connecting EVM wallet: ${walletId} (Method: ${isExtension ? 'Injected Extension' : 'WalletConnect QR'})`
    );

    if (isExtension) {
      try {
        const result = await connectExtension(ctx, walletId);
        provider = result.provider;
        evmAddress = result.evmAddress;
        evmChainId = result.evmChainId;
        const meta = getSessionMetadata(walletId);
        peerName = meta.peerName;
        peerIcon = meta.peerIcon;
        peerRedirect = meta.peerRedirect;
      } catch (extError: any) {
        if (
          extError?.message?.includes('not found') ||
          extError?.message?.includes('not installed')
        ) {
          isExtension = false;
          const result = await connectWalletConnectSingle(ctx, walletId);
          provider = result.provider;
          evmAddress = result.evmAddress;
          evmChainId = result.evmChainId;
          peerName = result.peerName;
          peerIcon = result.peerIcon;
          peerRedirect = result.peerRedirect;
        } else {
          throw extError;
        }
      }
    } else {
      const result = await connectWalletConnectSingle(ctx, walletId);
      provider = result.provider;
      evmAddress = result.evmAddress;
      evmChainId = result.evmChainId;
      peerName = result.peerName;
      peerIcon = result.peerIcon;
      peerRedirect = result.peerRedirect;
    }

    const session: WalletSession = {
      type,
      walletId,
      evmAddress,
      evmChainId,
      connectionMode: isExtension ? undefined : 'separate',
      peerName,
      peerIcon,
      peerRedirect,
    };

    console.info(
      `[WalletConnect:${networkTag}] ✓ EVM Wallet connected: ${evmAddress} on Chain ${evmChainId}`
    );

    ctx.sessions.set(type, session);
    ctx.providers.set(type, provider);
    ctx.emitState(type, 'connected');
    ctx.saveSession();
    return session;
  } catch (error: any) {
    ctx.emitState(type, 'failed');
    throw error;
  }
}

// ---------------------------------------------------------------------------
// connectExtension — uses resolveEvmProvider
// ---------------------------------------------------------------------------

export async function connectExtension(
  ctx: WalletServiceContext,
  walletId: string
): Promise<{ provider: any; evmAddress?: string; evmChainId?: number }> {
  const evmProvider = await resolveEvmProvider(ctx, walletId);

  if (!evmProvider) {
    throw new Error(
      `Provider for ${walletId} not found. Please ensure the extension is installed and active.`
    );
  }

  wrapProviderRequests(ctx, evmProvider);

  const accounts: string[] = await evmProvider.request({ method: 'eth_requestAccounts' });
  const chainIdHex: string = await evmProvider.request({ method: 'eth_chainId' });
  const evmAddress = accounts[0];
  const evmChainId = parseInt(chainIdHex, 16);
  setupEVMListeners(ctx, evmProvider);

  if (!evmAddress) throw new Error('No accounts returned from extension');
  return { provider: evmProvider, evmAddress, evmChainId };
}

// ---------------------------------------------------------------------------
// connectWalletConnectSingle — WC single-namespace EVM
// ---------------------------------------------------------------------------

export async function connectWalletConnectSingle(
  ctx: WalletServiceContext,
  walletId: string
): Promise<{
  provider: any;
  evmAddress?: string;
  evmChainId?: number;
  peerName?: string;
  peerIcon?: string;
  peerRedirect?: { native?: string; universal?: string };
}> {
  const provider = await getOrCreateProvider(ctx, 'evm');
  const evmChains = getEVMChains(ctx.currentNetwork).map(c => `eip155:${c.chainId}`);

  const eip155Namespace = {
    methods: [
      'eth_sendTransaction',
      'eth_signTypedData_v4',
      'eth_signTypedData',
      'personal_sign',
      'wallet_switchEthereumChain',
      'wallet_addEthereumChain',
      'wallet_getCapabilities',
      'wallet_sendCalls',
      'wallet_getCallsStatus',
      'wallet_signAuthorization',
    ],
    chains: evmChains,
    events: ['chainChanged', 'accountsChanged'],
  };

  // Use optionalNamespaces on both mainnet and testnet to prevent rigid rejection by wallets
  // that do not support every single chain in the list (e.g. Ethereum-only or subset wallets).
  const connectParams = {
    optionalNamespaces: { eip155: eip155Namespace },
    requiredNamespaces: {},
  };

  const session = await connectWithReownModal({
    ctx,
    key: 'evm',
    provider,
    walletId,
    logTag: '[WalletConnect:EVM]',
    connectParams,
  });

  const namespacesRes = session.namespaces;
  const eip155Acc = namespacesRes?.eip155?.accounts?.[0];

  if (!eip155Acc || typeof eip155Acc !== 'string') {
    throw new Error('EVM account not returned');
  }

  const parts = eip155Acc.split(':');
  if (parts.length < 3) {
    throw new Error('Malformed CAIP-10 EVM account format');
  }

  const [, chainIdStr, addr] = parts;
  const evmChainId = parseInt(chainIdStr, 10);
  if (!addr || !/^0x[a-fA-F0-9]{40}$/i.test(addr)) {
    throw new Error('Invalid EVM address returned by wallet');
  }
  const evmAddress = addr;
  setupWalletConnectListeners(ctx, provider, 'evm');
  const peerMetadata = session.peer?.metadata;
  const meta = getSessionMetadata(walletId, peerMetadata);
  return {
    provider,
    evmAddress,
    evmChainId,
    peerName: meta.peerName,
    peerIcon: meta.peerIcon,
    peerRedirect: meta.peerRedirect,
  };
}
