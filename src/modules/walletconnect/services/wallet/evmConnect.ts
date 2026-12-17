import { WalletConnectModal } from '@walletconnect/modal';

import { sendCustomNotification } from '../../../../service/notificationService';
import { isMobileDevice } from '../../../../utils/walletConnectUtils';
import { WALLETCONNECT_PROJECT_ID, getEVMChains } from '../../config/chains';
import { WALLET_METADATA_MAP } from '../../constants/Wallet';
import { setupEVMListeners, setupWalletConnectListeners } from './eventListeners';
import {
  getOrCreateProvider,
  isExtensionInstalled,
  resolveEvmProvider,
  wrapProviderRequests,
} from './providerRegistry';
import type { WalletServiceContext, WalletSession } from './types';

const CONNECTION_TIMEOUT_MS = 120_000;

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

    console.info(`[WalletConnect:${networkTag}] ✓ EVM Wallet connected on Chain ${evmChainId}`);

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

  const modal = new WalletConnectModal({
    projectId: WALLETCONNECT_PROJECT_ID,
    chains: evmChains,
    themeMode: 'dark',
    explorerRecommendedWalletIds: [
      'a4604022bf9199ca6d762c5663d8a6186a9ca4b607b9dcb29bcb81054d6f1091', // SwiftEx Wallet
      '4622a2b2d6af1c9844944291e5e7351a6aa24cd7b23099efac1b2fd875da31a0', // Trust Wallet
      'c57ca95b47569778a828d19178114f4db188b89b763c899ba0be274e97267d96', // MetaMask
      'a797aa35c0fadbfc1a53e7f675162ed5226968b44a19ee3d24385c64d1d3c393', // Phantom
      'aee5083aac025c4c3f1c9afc31ea89dbddca0b1c248195bef469fc4886ae3ab2', // HOT Wallet
    ],
  });
  ctx.modals.set('evm', modal);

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

  return new Promise((resolve, reject) => {
    let sessionResolved = false;
    let modalOpened = false;

    const onDisplayUri = (uri: string) => {
      console.info('[WalletConnect:EVM] WC URI generated — opening modal/deeplink');
      ctx.openMobileDeepLink(walletId, uri);
      if (!isMobileDevice() || walletId === 'walletconnect') {
        modal.openModal({ uri });
      }
      const token = localStorage.getItem('device_token');
      if (token) {
        sendCustomNotification(token, {
          title: 'Connection Request',
          body: 'Please open your wallet to connect.',
        }).catch(err => {
          console.error(err);
        });
      }
    };

    let settled = false;
    const cleanup = () => {
      ctx.cancelActiveConnection = undefined;
      ctx.modals.delete('evm');
      clearTimeout(timeout);
      unsubscribe();
      try {
        if (typeof provider.removeListener === 'function') {
          provider.removeListener('display_uri', onDisplayUri);
        } else if (typeof provider.off === 'function') {
          provider.off('display_uri', onDisplayUri);
        }
      } catch (err) {
        void err;
      }
    };

    const settleReject = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      modal.closeModal();
      reject(err);
    };

    ctx.cancelActiveConnection = (reason = 'Connection cancelled by user') => {
      provider.abortPairing?.();
      settleReject(new Error(reason));
    };

    const timeout = setTimeout(() => {
      console.warn('[WalletConnect:EVM] Connection timed out');
      provider.abortPairing?.();
      settleReject(new Error('Connection timeout'));
    }, CONNECTION_TIMEOUT_MS);

    const unsubscribe = modal.subscribeModal(state => {
      if (state.open) {
        modalOpened = true;
        console.info('[WalletConnect:EVM] QR modal opened — waiting for wallet approval...');
      } else if (modalOpened && !state.open) {
        if (!sessionResolved) {
          console.info(
            '[WalletConnect:EVM] Modal closed before session resolved — treating as user cancel'
          );
          cleanup();
          provider.abortPairing?.();
          reject(new Error('User closed the modal'));
        } else {
          console.debug('[WalletConnect:EVM] Modal closed after session resolved — ignoring');
        }
      }
    });

    provider.on('display_uri', onDisplayUri);

    provider
      .connect(connectParams as any)
      .then((session: any) => {
        if (settled) return;
        settled = true;
        sessionResolved = true;
        console.info('[WalletConnect:EVM] ✓ provider.connect() resolved — session established');
        cleanup();
        modal.closeModal();

        const namespacesRes = session.namespaces;
        const eip155Acc = namespacesRes?.eip155?.accounts?.[0];

        if (!eip155Acc || typeof eip155Acc !== 'string') {
          reject(new Error('EVM account not returned'));
          return;
        }

        const parts = eip155Acc.split(':');
        if (parts.length < 3) {
          reject(new Error('Malformed CAIP-10 EVM account format'));
          return;
        }

        const [, chainIdStr, addr] = parts;
        const evmChainId = parseInt(chainIdStr, 10);
        if (!addr || !/^0x[a-fA-F0-9]{40}$/i.test(addr)) {
          reject(new Error('Invalid EVM address returned by wallet'));
          return;
        }
        const evmAddress = addr;
        setupWalletConnectListeners(ctx, provider, 'evm');
        const peerMetadata = session.peer?.metadata;
        const meta = getSessionMetadata(walletId, peerMetadata);
        resolve({
          provider,
          evmAddress,
          evmChainId,
          peerName: meta.peerName,
          peerIcon: meta.peerIcon,
          peerRedirect: meta.peerRedirect,
        });
      })
      .catch((error: any) => {
        console.error('[WalletConnect:EVM] ✕ provider.connect() failed:', error?.message ?? error);
        settleReject(error instanceof Error ? error : new Error(String(error)));
      });
  });
}
