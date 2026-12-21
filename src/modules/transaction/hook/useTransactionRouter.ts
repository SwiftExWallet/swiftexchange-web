import { useCallback, useEffect } from 'react';

import { WalletType } from '../../walletconnect/constants/Wallet';
import { useWalletConnect } from '../../walletconnect/hooks/useWalletConnect';
import {
  type TransactionRequest,
  type TransactionResponse,
  transactionRouter,
} from '../router/transactionRouter';

export const useTransactionRouter = () => {
  const { connectedWallets, getProvider } = useWalletConnect();
  useEffect(() => {
    const walletTypes = [WalletType.EVM, WalletType.STELLAR, WalletType.COSMOS];

    walletTypes.forEach(walletType => {
      const wallet = connectedWallets[walletType];

      if (wallet) {
        const provider = getProvider(walletType);

        if (provider && wallet.chainId) {
          transactionRouter.registerSession(
            walletType,
            provider,
            wallet.address,
            wallet.chainId,
            wallet.walletId
          );
        } else {
          console.warn(
            `[useTransactionRouter] ${walletType} connected without provider or chainId`
          );
        }
      } else if (transactionRouter.hasActiveSession(walletType)) {
        transactionRouter.unregisterSession(walletType);
      }
    });
  }, [connectedWallets, getProvider]);

  const sendTransaction = useCallback(
    async (request: TransactionRequest): Promise<TransactionResponse> => {
      return transactionRouter.routeTransaction(request);
    },
    []
  );

  const canHandleTransaction = useCallback((type: 'evm' | 'stellar' | 'cosmos'): boolean => {
    const walletType =
      type === 'evm' ? WalletType.EVM : type === 'stellar' ? WalletType.STELLAR : WalletType.COSMOS;

    return transactionRouter.hasActiveSession(walletType);
  }, []);

  const getSessionInfo = useCallback((walletType: WalletType) => {
    return transactionRouter.getSession(walletType);
  }, []);

  const getAllSessions = useCallback(() => {
    return transactionRouter.getAllSessions();
  }, []);

  return {
    sendTransaction,
    canHandleTransaction,
    getSessionInfo,
    getAllSessions,
    activeTransactionsCount: 0,
  };
};
