import { WalletConnectModal } from '@walletconnect/modal';

import { sendCustomNotification } from '../../../../service/notificationService';
import { isMobileDevice } from '../../../../utils/walletConnectUtils';
import {
  WALLETCONNECT_PROJECT_ID,
  buildUnifiedNamespaces,
  getEVMChains,
  getStellarConfig,
} from '../../config/chains';
import { WALLET_METADATA_MAP } from '../../constants/Wallet';
import { setupWalletConnectListeners } from './eventListeners';
import { getOrCreateProvider } from './providerRegistry';
import type { UnifiedConnectionResult, WalletServiceContext, WalletSession } from './types';

const CONNECTION_TIMEOUT_MS = 120_000;

function getSessionMetadata(walletId: string, peerMetadata?: any) {
  const fallback = WALLET_METADATA_MAP[walletId] || WALLET_METADATA_MAP['walletconnect'];
  return {
    peerName: peerMetadata?.name || fallback?.name || walletId,
    peerIcon: peerMetadata?.icons?.[0] || fallback?.icon || '',
    peerRedirect: peerMetadata?.redirect || undefined,
  };
}

export async function connectUnified(
  ctx: WalletServiceContext,
  walletId: string
): Promise<UnifiedConnectionResult> {
  ctx.emitState('evm', 'connecting');
  ctx.emitState('stellar', 'connecting');

  let provider: any;
  let modal: WalletConnectModal | undefined;

  try {
    provider = await getOrCreateProvider(ctx, 'unified');
    const namespaces = buildUnifiedNamespaces(ctx.currentNetwork);

    const evmChains = getEVMChains(ctx.currentNetwork).map(c => `eip155:${c.chainId}`);
    const stellarConfig = getStellarConfig(ctx.currentNetwork);
    const stellarChain = `stellar:${stellarConfig.chainId}`;

    modal = new WalletConnectModal({
      projectId: WALLETCONNECT_PROJECT_ID,
      chains: [...evmChains, stellarChain],
      themeMode: 'dark',
      explorerRecommendedWalletIds: [
        'a4604022bf9199ca6d762c5663d8a6186a9ca4b607b9dcb29bcb81054d6f1091', // SwiftEx Wallet
        '4622a2b2d6af1c9844944291e5e7351a6aa24cd7b23099efac1b2fd875da31a0', // Trust Wallet
        'c57ca95b47569778a828d19178114f4db188b89b763c899ba0be274e97267d96', // MetaMask
        'a797aa35c0fadbfc1a53e7f675162ed5226968b44a19ee3d24385c64d1d3c393', // Phantom
        'aee5083aac025c4c3f1c9afc31ea89dbddca0b1c248195bef469fc4886ae3ab2', // HOT Wallet
      ],
    });
    ctx.modals.set('unified', modal);

    const networkTag = (ctx.currentNetwork || 'mainnet').toUpperCase();
    console.info(
      `[WalletConnect:${networkTag}] Initializing unified pairing for wallet: ${walletId}`
    );

    const session = await new Promise<any>((resolve, reject) => {
      let sessionResolved = false;
      let modalOpened = false;

      const onDisplayUri = (uri: string) => {
        console.info(`[WalletConnect:${networkTag}] WC URI generated — opening modal/deeplink`);
        ctx.openMobileDeepLink(walletId, uri);
        if (!isMobileDevice() || walletId === 'walletconnect') {
          modal!.openModal({ uri });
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
        ctx.modals.delete('unified');
        clearTimeout(timeout);
        unsubscribe();
        try {
          if (typeof provider.removeListener === 'function') {
            provider.removeListener('display_uri', onDisplayUri);
          } else if (typeof provider.off === 'function') {
            provider.off('display_uri', onDisplayUri);
          }
        } catch {
          // ignore
        }
      };

      const settleReject = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        modal!.closeModal();
        reject(err);
      };

      ctx.cancelActiveConnection = (reason = 'Connection cancelled by user') => {
        provider.abortPairing?.();
        settleReject(new Error(reason));
      };

      const timeout = setTimeout(() => {
        console.warn(
          `[WalletConnect:${networkTag}] Connection timed out after ${CONNECTION_TIMEOUT_MS / 1000}s`
        );
        provider.abortPairing?.();
        settleReject(new Error('Connection timeout'));
      }, CONNECTION_TIMEOUT_MS);

      const unsubscribe = modal!.subscribeModal(state => {
        if (state.open) {
          modalOpened = true;
          console.info(
            `[WalletConnect:${networkTag}] QR modal opened — waiting for wallet approval...`
          );
        } else if (modalOpened && !state.open) {
          if (!sessionResolved) {
            console.info(
              `[WalletConnect:${networkTag}] Modal closed before session resolved — treating as user cancel`
            );
            cleanup();
            provider.abortPairing?.();
            reject(new Error('User closed the modal'));
          } else {
            console.debug(
              `[WalletConnect:${networkTag}] Modal closed after session resolved — ignoring`
            );
          }
        }
      });

      provider.on('display_uri', onDisplayUri);

      provider
        .connect({ ...namespaces })
        .then((s: any) => {
          if (settled) return;
          settled = true;
          sessionResolved = true;
          console.info(
            `[WalletConnect:${networkTag}] ✓ provider.connect() resolved — session established`
          );
          cleanup();
          modal!.closeModal();
          resolve(s);
        })
        .catch((err: any) => {
          console.error(
            `[WalletConnect:${networkTag}] ✕ provider.connect() failed:`,
            err?.message ?? err
          );
          settleReject(err instanceof Error ? err : new Error(String(err)));
        });
    });

    const result: UnifiedConnectionResult = {};
    const peerMetadata = session.peer?.metadata;
    const meta = getSessionMetadata(walletId, peerMetadata);

    const evmAccounts: string[] = session.namespaces?.eip155?.accounts ?? [];
    if (evmAccounts.length > 0 && typeof evmAccounts[0] === 'string') {
      const parts = evmAccounts[0].split(':');
      if (parts.length >= 3) {
        const [, chainIdStr, address] = parts;
        if (address && address.startsWith('0x') && address.length >= 8) {
          const evmSession: WalletSession = {
            type: 'evm',
            walletId,
            evmAddress: address,
            evmChainId: parseInt(chainIdStr, 10),
            connectionMode: 'unified',
            peerName: meta.peerName,
            peerIcon: meta.peerIcon,
            peerRedirect: meta.peerRedirect,
          };
          ctx.sessions.set('evm', evmSession);
          ctx.providers.set('evm', provider);
          result.evm = evmSession;
          ctx.emitState('evm', 'connected');
        } else {
          ctx.emitState('evm', 'idle');
        }
      } else {
        ctx.emitState('evm', 'idle');
      }
    } else {
      ctx.emitState('evm', 'idle');
    }

    const stellarAccounts: string[] = session.namespaces?.stellar?.accounts ?? [];
    if (stellarAccounts.length > 0 && typeof stellarAccounts[0] === 'string') {
      const parts = stellarAccounts[0].split(':');
      if (parts.length >= 3) {
        const [, chainId, address] = parts;
        if (
          address &&
          (address.startsWith('G') || address.startsWith('C') || /^[A-Z0-9]+$/i.test(address)) &&
          address.length >= 20
        ) {
          const stellarSession: WalletSession = {
            type: 'stellar',
            walletId,
            stellarAddress: address,
            stellarChainId: chainId,
            connectionMode: 'unified',
            peerName: meta.peerName,
            peerIcon: meta.peerIcon,
            peerRedirect: meta.peerRedirect,
          };
          ctx.sessions.set('stellar', stellarSession);
          ctx.providers.set('stellar', provider);
          result.stellar = stellarSession;
          ctx.emitState('stellar', 'connected');
        } else {
          ctx.emitState('stellar', 'idle');
        }
      } else {
        ctx.emitState('stellar', 'idle');
      }
    } else {
      ctx.emitState('stellar', 'idle');
    }

    if (!result.evm && !result.stellar) {
      try {
        await provider.disconnect?.();
      } catch {
        // ignore
      }
      throw new Error('Wallet approved session without any supported EVM or Stellar accounts');
    }

    console.info(`[WalletConnect:${networkTag}] ✓ Unified session established`, {
      peer: meta.peerName,
      evmChainId: result.evm?.evmChainId ?? 'none',
      stellarChainId: result.stellar?.stellarChainId ?? 'none',
    });

    if (result.evm) {
      setupWalletConnectListeners(ctx, provider, 'evm');
    }
    if (result.stellar) {
      setupWalletConnectListeners(ctx, provider, 'stellar');
    }

    ctx.saveSession();
    return result;
  } catch (error: any) {
    modal?.closeModal();
    if (provider && !provider.session) {
      ctx.providers.delete('unified');
    }
    ctx.emitState('evm', 'failed');
    ctx.emitState('stellar', 'failed');
    throw error;
  }
}
