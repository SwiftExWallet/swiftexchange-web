import { useCallback, useRef, useState } from 'react';

import { signStellarTransactionOnly } from '@/modules/stellar/utils/transactionService';
import { WalletType } from '@/modules/walletconnect/constants/Wallet';
import { useWalletConnect } from '@/modules/walletconnect/hooks/useWalletConnect';
import { useWalletStore } from '@/modules/walletconnect/store/walletConnectStore';
import * as FreighterApi from '@stellar/freighter-api';

import type { SingleVaultConfig } from '../config/vault.config';
import { getVaultEnvironment } from '../config/vault.config';
import { VaultService } from '../service/vaultService';
import { getVaultActivityKey, useVaultActivityStore } from '../store/vaultActivityStore';
import type { VaultActionMode, VaultTxState } from '../types/vault.types';
import { formatTokenUnits } from '../utils/vaultFormatters';

function mapVaultTxError(mode: VaultActionMode, rawMsg: string, assetSymbol: string): string {
  if (rawMsg.includes('User rejected') || rawMsg.includes('cancelled')) {
    return 'Transaction was cancelled by user.';
  }
  if (mode === 'deposit' && (rawMsg.includes('#13') || rawMsg.includes('balance'))) {
    return `Insufficient balance of ${assetSymbol} in your wallet.`;
  }
  if (mode === 'withdraw' && rawMsg.includes('liquidity')) {
    return 'Underlying pool liquidity is currently constrained. Please try a smaller amount.';
  }
  return rawMsg;
}

export const useVaultAction = (vault: SingleVaultConfig) => {
  const currentNetwork = useWalletStore(state => state.network);
  const { connectedWallets, getProvider } = useWalletConnect();
  const stellarAddress = connectedWallets.stellar?.address || '';

  const [txState, setTxState] = useState<VaultTxState>({
    step: 'idle',
  });
  const submittingRef = useRef(false);

  const resetTxState = useCallback(() => {
    setTxState({ step: 'idle' });
  }, []);

  const getSignerProvider = useCallback(async (): Promise<any> => {
    const fromKit = getProvider(WalletType.STELLAR);
    if (fromKit) return fromKit;

    try {
      const isFreighterConnected = await FreighterApi.isConnected();
      if (isFreighterConnected) {
        return {
          _isFreighter: true,
          signTransaction: (xdrToSign: string, opts: any) =>
            FreighterApi.signTransaction(xdrToSign, opts),
        };
      }
    } catch {
      // not available
    }

    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.freighterApi && typeof w.freighterApi.signTransaction === 'function') {
        return w.freighterApi;
      }
      if (w.freighter && typeof w.freighter.signTransaction === 'function') {
        return w.freighter;
      }
      if (w.stellar && typeof w.stellar.signTransaction === 'function') {
        return w.stellar;
      }
    }
    return null;
  }, [getProvider]);

  const executeAction = useCallback(
    async (mode: VaultActionMode, amountStroops: bigint, displayAmountStroops?: bigint) => {
      if (submittingRef.current) return;
      if (!stellarAddress) {
        setTxState({ step: 'failed', errorMessage: 'Please connect your Stellar wallet first.' });
        return;
      }
      if (amountStroops <= 0n) {
        setTxState({
          step: 'failed',
          errorMessage: `Please enter a valid ${mode === 'deposit' ? 'deposit' : 'withdrawal'} amount.`,
        });
        return;
      }

      const env = getVaultEnvironment(currentNetwork);
      submittingRef.current = true;

      try {
        setTxState({ step: 'building' });
        const { xdr } =
          mode === 'deposit'
            ? await VaultService.buildDepositTransaction(
                vault,
                stellarAddress,
                amountStroops,
                currentNetwork
              )
            : await VaultService.buildWithdrawTransaction(
                vault,
                stellarAddress,
                amountStroops,
                currentNetwork
              );

        setTxState({ step: 'awaiting_signature' });
        const provider = await getSignerProvider();
        if (!provider) {
          throw new Error(
            'No compatible Stellar wallet provider found. Please connect Freighter or SwiftEx Extension.'
          );
        }

        const signedXdr = await signStellarTransactionOnly(
          xdr,
          env.networkPassphrase,
          provider,
          currentNetwork
        );

        setTxState({ step: 'submitting' });
        const hash = await VaultService.submitSignedTransaction(signedXdr, currentNetwork);

        setTxState({ step: 'pending', txHash: hash });
        await VaultService.pollTransactionStatus(hash, currentNetwork);

        const effectiveUnits = displayAmountStroops ?? amountStroops;
        try {
          const storedKey = `swiftex_vault_principal_${vault.id}_${stellarAddress}`;
          const prev = BigInt(localStorage.getItem(storedKey) || '0');
          const nextPrincipal =
            mode === 'deposit'
              ? prev + effectiveUnits
              : prev > effectiveUnits
                ? prev - effectiveUnits
                : 0n;
          localStorage.setItem(storedKey, nextPrincipal.toString());
        } catch {
          // Ignore storage quota/privacy restrictions
        }

        const actKey = getVaultActivityKey(currentNetwork, stellarAddress, vault.vaultAddress);
        useVaultActivityStore.getState().addActivity(actKey, {
          id: hash,
          type: mode,
          vaultId: vault.id,
          vaultName: vault.name,
          vaultAddress: vault.vaultAddress,
          amount: formatTokenUnits(effectiveUnits, vault.underlyingAsset.decimals),
          symbol: vault.underlyingAsset.symbol,
          txHash: hash,
          timestamp: Date.now(),
          status: 'confirmed',
        });

        setTxState({ step: 'success', txHash: hash });
        return hash;
      } catch (err: any) {
        console.error(`[useVaultAction] ${mode} error:`, err);
        const rawMsg = err?.message || String(err);
        setTxState({
          step: 'failed',
          errorMessage: mapVaultTxError(mode, rawMsg, vault.underlyingAsset.symbol),
        });
        throw err;
      } finally {
        submittingRef.current = false;
      }
    },
    [vault, stellarAddress, currentNetwork, getSignerProvider]
  );

  const executeDeposit = useCallback(
    (amountStroops: bigint) => executeAction('deposit', amountStroops),
    [executeAction]
  );

  const executeWithdraw = useCallback(
    (sharesToBurn: bigint, underlyingStroops?: bigint) =>
      executeAction('withdraw', sharesToBurn, underlyingStroops),
    [executeAction]
  );

  return {
    txState,
    resetTxState,
    executeDeposit,
    executeWithdraw,
  };
};
