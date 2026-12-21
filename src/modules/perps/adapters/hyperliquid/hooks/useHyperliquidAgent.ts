import { useCallback, useEffect, useRef } from 'react';

import type { Wallet } from 'ethers';
import { create } from 'zustand';

import { useNotificationStore } from '../../../../../store/notificationStore';
import {
  HyperliquidIsolatedSigner,
  deriveHyperliquidAgentKey,
  emergencyPurgeLocalAgent,
  encryptAndStoreAgentKey,
  getStoredAgentAddress,
  hasStoredAgentKey,
  purgeAgentKey,
  restoreAgentWallet,
  revokeHyperliquidAgentKey,
} from '../../../../walletconnect/services/hyperliquidAgentKeyManager';
import { walletService } from '../../../../walletconnect/services/walletService';
import { useWalletStore } from '../../../../walletconnect/store/walletConnectStore';
import { useExchangeManager } from '../../../core/ExchangeManager';

export type DeriveState = 'idle' | 'signing' | 'ready' | 'error';

interface HyperliquidAgentStoreState {
  hyperliquidSigner: HyperliquidIsolatedSigner | Wallet | null;
  agentAddress: string | null;
  deriveState: DeriveState;
  error: Error | null;
  isRestoring: boolean;
  isRevoking: boolean;
  setHyperliquidSigner: (
    signer: HyperliquidIsolatedSigner | Wallet | null,
    address?: string | null
  ) => void;
  setDeriveState: (state: DeriveState) => void;
  setError: (error: Error | null) => void;
  deriveAgentKey: (
    userAddr: string
  ) => Promise<{ agentAddress: string; wallet: HyperliquidIsolatedSigner | Wallet }>;
  revokeSession: () => Promise<void>;
  emergencyPurgeSession: () => Promise<void>;
  restoreKey: () => Promise<HyperliquidIsolatedSigner | Wallet | null>;
  purge: () => void;
}

const activeHlRestorePromises = new Map<
  string,
  Promise<HyperliquidIsolatedSigner | Wallet | null>
>();
let lastFailedHlRestoreKey = '';
let lastFailedHlRestoreTime = 0;

export const useHyperliquidAgentStore = create<HyperliquidAgentStoreState>((set, get) => ({
  hyperliquidSigner: null,
  agentAddress: null,
  deriveState: 'idle',
  error: null,
  isRestoring: false,
  isRevoking: false,

  setHyperliquidSigner: (signer, address) =>
    set({
      hyperliquidSigner: signer,
      agentAddress: address ?? (signer ? signer.address : null),
      deriveState: signer ? 'ready' : 'idle',
    }),

  setDeriveState: deriveState => set({ deriveState }),
  setError: error => set({ error }),

  revokeSession: async () => {
    const userAddr = useWalletStore.getState().connectedWallets.evm?.address;
    if (!userAddr) throw new Error('EVM wallet not connected');
    if (get().isRevoking) return;

    set({ isRevoking: true, error: null });
    try {
      const provider =
        walletService.getProvider('evm') ||
        (typeof window !== 'undefined' ? (window as any).ethereum : null);
      if (!provider) throw new Error('EVM provider not available');

      const isTestnet = useWalletStore.getState().network === 'testnet';
      await revokeHyperliquidAgentKey(userAddr, provider, isTestnet);

      set({
        hyperliquidSigner: null,
        agentAddress: null,
        deriveState: 'idle',
        isRevoking: false,
        error: null,
      });

      useNotificationStore.getState().showToast({
        type: 'SYSTEM',
        title: 'Session Revoked',
        message: 'Hyperliquid 1-click session has been revoked and purged.',
        status: 'success',
      });
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      set({ error: err, isRevoking: false });
      throw err;
    }
  },

  emergencyPurgeSession: async () => {
    const isTestnet = useWalletStore.getState().network === 'testnet';
    await emergencyPurgeLocalAgent(isTestnet);
    set({
      hyperliquidSigner: null,
      agentAddress: null,
      deriveState: 'idle',
      isRevoking: false,
      error: null,
    });
    useNotificationStore.getState().showToast({
      type: 'SYSTEM',
      title: 'Session Purged',
      message: 'Local Hyperliquid trading session has been purged.',
      status: 'info',
    });
  },

  restoreKey: async () => {
    const isTestnet = useWalletStore.getState().network === 'testnet';
    if (!hasStoredAgentKey(isTestnet)) {
      if (
        get().hyperliquidSigner !== null ||
        get().agentAddress !== null ||
        get().deriveState !== 'idle'
      ) {
        set({ hyperliquidSigner: null, agentAddress: null, deriveState: 'idle' });
      }
      return null;
    }

    const current = get().hyperliquidSigner;
    const currentStoredAddr = getStoredAgentAddress(isTestnet);
    if (
      current &&
      (get().agentAddress || '').toLowerCase() === (currentStoredAddr || '').toLowerCase()
    ) {
      return current;
    }

    const restoreKeyId = `${isTestnet}_${currentStoredAddr}`;
    if (lastFailedHlRestoreKey === restoreKeyId && Date.now() - lastFailedHlRestoreTime < 5000) {
      return null;
    }

    const existingPromise = activeHlRestorePromises.get(restoreKeyId);
    if (existingPromise) return existingPromise;

    set({ isRestoring: true });
    const restorePromise = (async () => {
      try {
        const wallet = await restoreAgentWallet(isTestnet);
        if ((useWalletStore.getState().network === 'testnet') !== isTestnet) return null;
        if (wallet) {
          lastFailedHlRestoreKey = '';
          set({
            hyperliquidSigner: wallet,
            agentAddress: wallet.address,
            deriveState: 'ready',
            isRestoring: false,
            error: null,
          });
          return wallet;
        }
      } catch (e) {
        console.error('[HyperliquidAgentStore] Failed to restore agent wallet:', e);
      } finally {
        activeHlRestorePromises.delete(restoreKeyId);
      }

      if ((useWalletStore.getState().network === 'testnet') !== isTestnet) {
        set({ isRestoring: false });
        return null;
      }

      lastFailedHlRestoreKey = restoreKeyId;
      lastFailedHlRestoreTime = Date.now();
      if (
        get().hyperliquidSigner !== null ||
        get().agentAddress !== null ||
        get().deriveState !== 'idle'
      ) {
        set({
          isRestoring: false,
          hyperliquidSigner: null,
          agentAddress: null,
          deriveState: 'idle',
        });
      } else {
        set({ isRestoring: false });
      }
      return null;
    })();

    activeHlRestorePromises.set(restoreKeyId, restorePromise);
    return restorePromise;
  },

  deriveAgentKey: async (userAddr: string) => {
    if (!userAddr) throw new Error('EVM wallet not connected');
    if (get().deriveState === 'signing') {
      throw new Error('Derivation request is already in progress. Please check your wallet.');
    }

    set({ deriveState: 'signing', error: null });

    try {
      const provider =
        walletService.getProvider('evm') ||
        (typeof window !== 'undefined' ? (window as any).ethereum : null);
      if (!provider) throw new Error('EVM provider not available');

      const isTestnet = useWalletStore.getState().network === 'testnet';
      const result = await deriveHyperliquidAgentKey(userAddr, provider, isTestnet);
      await encryptAndStoreAgentKey(result.agentAddress, isTestnet);

      set({
        hyperliquidSigner: result.wallet,
        agentAddress: result.agentAddress,
        deriveState: 'ready',
        error: null,
      });
      return result;
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      set({ error: err, deriveState: 'error' });
      throw err;
    }
  },

  purge: () => {
    const isTestnet = useWalletStore.getState().network === 'testnet';
    purgeAgentKey(isTestnet);
    set({
      hyperliquidSigner: null,
      agentAddress: null,
      deriveState: 'idle',
      error: null,
      isRestoring: false,
      isRevoking: false,
    });
  },
}));

export interface UseHyperliquidAgentResult {
  hyperliquidSigner: HyperliquidIsolatedSigner | Wallet | null;
  userAddr: string | null;
  agentAddress: string | null;
  deriveState: DeriveState;
  error: Error | null;
  deriveAgentKey: () => Promise<void>;
  revokeSession: () => Promise<void>;
  emergencyPurgeSession: () => void;
  isRevoking: boolean;
  purge: () => void;
  isReady: boolean;
}

export function useHyperliquidAgent(): UseHyperliquidAgentResult {
  const currentExchange = useExchangeManager(s => s.currentExchange);
  const evmWallet = useWalletStore(state => state.connectedWallets.evm);
  const userAddr = evmWallet?.address ?? null;
  const network = useWalletStore(state => state.network);
  const isTestnet = network === 'testnet';

  const hyperliquidSigner = useHyperliquidAgentStore(s => s.hyperliquidSigner);
  const agentAddress = useHyperliquidAgentStore(s => s.agentAddress);
  const deriveState = useHyperliquidAgentStore(s => s.deriveState);
  const error = useHyperliquidAgentStore(s => s.error);
  const isRevoking = useHyperliquidAgentStore(s => s.isRevoking);

  const restoreKey = useHyperliquidAgentStore(s => s.restoreKey);
  const deriveAgentKeyStore = useHyperliquidAgentStore(s => s.deriveAgentKey);
  const revokeSessionStore = useHyperliquidAgentStore(s => s.revokeSession);
  const emergencyPurgeSessionStore = useHyperliquidAgentStore(s => s.emergencyPurgeSession);
  const purgeStore = useHyperliquidAgentStore(s => s.purge);

  const lastRestoredKeyRef = useRef<string | null>(null);

  // Stable refs for store actions to avoid adding them to useEffect deps
  const restoreKeyRef = useRef(restoreKey);
  const purgeStoreRef = useRef(purgeStore);
  restoreKeyRef.current = restoreKey;
  purgeStoreRef.current = purgeStore;

  useEffect(() => {
    if (currentExchange !== 'hyperliquid') {
      lastRestoredKeyRef.current = null;
      return;
    }

    const key = `${userAddr}_${network}_${currentExchange}`;
    if (userAddr) {
      if (lastRestoredKeyRef.current !== key) {
        lastRestoredKeyRef.current = key;
        restoreKeyRef.current();
      }
    } else {
      lastRestoredKeyRef.current = null;
      // Read via store snapshot — avoids adding hyperliquidSigner to deps
      if (useHyperliquidAgentStore.getState().hyperliquidSigner) {
        purgeStoreRef.current();
      }
    }
    // hyperliquidSigner intentionally NOT in deps — prevents signer set → re-run loop
  }, [userAddr, network, currentExchange]);

  const deriveAgentKey = useCallback(async () => {
    if (!userAddr) throw new Error('EVM wallet not connected');
    await deriveAgentKeyStore(userAddr);
  }, [userAddr, deriveAgentKeyStore]);

  const isReady = (deriveState === 'ready' || hasStoredAgentKey(isTestnet)) && !!hyperliquidSigner;

  return {
    hyperliquidSigner,
    userAddr,
    agentAddress,
    deriveState,
    error,
    deriveAgentKey,
    revokeSession: revokeSessionStore,
    emergencyPurgeSession: emergencyPurgeSessionStore,
    isRevoking,
    purge: purgeStore,
    isReady,
  };
}
