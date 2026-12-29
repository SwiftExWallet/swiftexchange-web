import { buildUnifiedNamespaces } from '../../config/chains';
import { setupWalletConnectListeners } from './eventListeners';
import { connectWithReownModal, getOrCreateProvider, getSessionMetadata } from './providerRegistry';
import type { UnifiedConnectionResult, WalletServiceContext, WalletSession } from './types';

export async function connectUnified(
  ctx: WalletServiceContext,
  walletId: string
): Promise<UnifiedConnectionResult> {
  ctx.emitState('evm', 'connecting');
  ctx.emitState('stellar', 'connecting');

  let provider: any;

  try {
    provider = await getOrCreateProvider(ctx, 'unified');
    const namespaces = buildUnifiedNamespaces(ctx.currentNetwork);

    const networkTag = (ctx.currentNetwork || 'mainnet').toUpperCase();
    console.info(
      `[WalletConnect:${networkTag}] Initializing unified pairing for wallet: ${walletId}`
    );

    const session = await connectWithReownModal({
      ctx,
      key: 'unified',
      provider,
      walletId,
      logTag: `[WalletConnect:${networkTag}]`,
      connectParams: { ...namespaces },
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
        const connector = (provider as any).__universalConnector;
        if (connector?.disconnect) {
          await connector.disconnect();
        } else {
          await provider.disconnect?.();
        }
      } catch {
        // ignore
      }
      throw new Error('Wallet approved session without any supported EVM or Stellar accounts');
    }

    console.info(`[WalletConnect:${networkTag}] ✓ Unified session established:`, {
      peer: meta.peerName,
      evm: result.evm ? `${result.evm.evmAddress} (Chain ${result.evm.evmChainId})` : 'none',
      stellar: result.stellar
        ? `${result.stellar.stellarAddress} (${result.stellar.stellarChainId})`
        : 'none',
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
    ctx.modals.get('unified')?.closeModal();
    if (provider && !provider.session) {
      ctx.providers.delete('unified');
    }
    ctx.emitState('evm', 'failed');
    ctx.emitState('stellar', 'failed');
    throw error;
  }
}
