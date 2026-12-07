import { ethers } from 'ethers';

import { sendCustomNotification } from '../../../service/notificationService';
import { sendEVMTransaction } from '../../../utils/walletConnectUtils';
import { parseRawChainId, switchOrAddChain } from '../../evm/utils/evmChainUtils';
import { WalletType } from '../../walletconnect/constants/Wallet';

export interface TransactionRequest {
  type: 'evm' | 'stellar';
  network: string;
  networkKey: number | string;
  from: string;
  to: string;
  amount: string;
  data?: any;
  memo?: string;
  unsignedTx?: string;
}

export interface TransactionResponse {
  hash?: string;
  status: 'success' | 'failed';
  error?: string;
}

interface WalletSession {
  provider: any;
  address: string;
  chainId: string | number;
  walletId: string;
}

class TransactionRouter {
  private sessions = new Map<WalletType, WalletSession>();

  registerSession(
    type: WalletType,
    provider: any,
    address: string,
    chainId: string | number,
    walletId: string
  ): void {
    if (!provider || !address) {
      console.error(`[Router] Invalid session data for ${type}`, { provider, address });
      return;
    }

    this.sessions.set(type, { provider, address, chainId, walletId });
  }

  unregisterSession(type: WalletType): void {
    this.sessions.delete(type);
  }

  getSession(type: WalletType): WalletSession | null {
    return this.sessions.get(type) || null;
  }

  hasActiveSession(type: WalletType): boolean {
    return this.sessions.has(type);
  }

  getAllSessions(): Map<WalletType, WalletSession> {
    return new Map(this.sessions);
  }

  getActiveTransactionsCount(): number {
    return 0;
  }

  clearAllSessions(): void {
    this.sessions.clear();
  }

  async routeTransaction(request: TransactionRequest): Promise<TransactionResponse> {
    const token = localStorage.getItem('device_token');
    if (token) {
      sendCustomNotification(token, {
        title: 'Transaction Request',
        body: `New ${request.type} transaction of ${request.amount} to ${request.to}`,
      }).catch(err => {
        console.error(err);
      });
    }

    const walletType = this.getWalletType(request.type);
    const session = this.getSession(walletType);

    if (!session) {
      throw new Error(`Please connect your ${request.type.toUpperCase()} wallet first.`);
    }

    if (!session.provider) {
      throw new Error(`Provider not available for ${request.type.toUpperCase()} wallet.`);
    }

    if (session.address.toLowerCase() !== request.from.toLowerCase()) {
      throw new Error('Connected wallet address does not match transaction sender.');
    }

    let result: TransactionResponse;

    switch (request.type) {
      case 'evm':
        result = await this.handleEVMTransaction(session, request);
        break;
      case 'stellar':
        result = await this.handleStellarTransaction(session, request);
        break;
      default:
        throw new Error(`Unsupported transaction type: ${request.type}`);
    }

    return result;
  }

  private ensureProviderNamespaces(provider: any): void {
    if (
      provider.session &&
      (!provider.namespaces || Object.keys(provider.namespaces).length === 0)
    ) {
      console.log('[Router] Patching provider namespaces from session...');
      provider.namespaces = provider.session.namespaces;
    }
  }

  private async handleEVMTransaction(
    session: WalletSession,
    request: TransactionRequest
  ): Promise<TransactionResponse> {
    const { provider } = session;

    try {
      const amountInWei = BigInt(Math.floor(parseFloat(request.amount) * 1e18));
      this.ensureProviderNamespaces(provider);

      const chainId =
        typeof request.networkKey === 'number'
          ? request.networkKey
          : parseInt(String(session.chainId)) || 1;

      // Pre-flight check: ensure connected wallet is on target chain before simulation/signing
      if (typeof provider.request === 'function') {
        try {
          const rawChainId = await provider.request({ method: 'eth_chainId' });
          const currentChainId = parseRawChainId(rawChainId);
          if (currentChainId !== Number(chainId)) {
            console.log(
              `[Router] Chain mismatch detected. Active: ${currentChainId}, Target: ${chainId}. Requesting chain switch...`
            );
            await switchOrAddChain(provider, chainId);
          }
        } catch (switchErr: any) {
          console.error('[Router] Chain switch before send failed:', switchErr);
          throw new Error(
            `Wallet is on the wrong network. Please switch your wallet to ${request.network || `Chain ID ${chainId}`} to proceed.`
          );
        }
      }

      let txParams: any = {};
      let gasLimitBigInt: bigint = BigInt(21000);

      if (request.unsignedTx) {
        // If the backend already built the fully signed transaction, parse and use it!
        console.log('[Router] Using backend-prepared unsignedTx');
        const parsedTx = ethers.Transaction.from(request.unsignedTx);
        txParams = {
          from: session.address,
          to: parsedTx.to,
          value: '0x' + parsedTx.value.toString(16),
          data: parsedTx.data !== '0x' ? parsedTx.data : '0x',
          chainId: chainId,
          nonce: parsedTx.nonce,
        };

        if (parsedTx.gasLimit) txParams.gasLimit = '0x' + parsedTx.gasLimit.toString(16);
        if (parsedTx.maxFeePerGas)
          txParams.maxFeePerGas = '0x' + parsedTx.maxFeePerGas.toString(16);
        if (parsedTx.maxPriorityFeePerGas)
          txParams.maxPriorityFeePerGas = '0x' + parsedTx.maxPriorityFeePerGas.toString(16);
        if (parsedTx.gasPrice && !parsedTx.maxFeePerGas)
          txParams.gasPrice = '0x' + parsedTx.gasPrice.toString(16);
        if (parsedTx.type !== null) txParams.type = parsedTx.type;

        // Perform strict simulation to check for reverts, gas limits, and balance issues
        try {
          const { simulateEVMTransaction } = await import('../../evm/utils/evmUtils');
          const sim = await simulateEVMTransaction(
            chainId,
            txParams.from,
            txParams.to,
            txParams.value,
            txParams.data
          );

          // If simulation estimated a higher gas limit than encoded (e.g. smart contracts), auto-adjust!
          const simGas = sim.gasLimit;
          const encodedGas = parsedTx.gasLimit ? BigInt(parsedTx.gasLimit) : BigInt(0);
          if (simGas > encodedGas) {
            console.log(
              `[Router] Simulation estimated higher gas limit: ${simGas.toString()} > ${encodedGas.toString()}. Adjusting gas limit.`
            );
            txParams.gasLimit = '0x' + simGas.toString(16);
          }
        } catch (simError: any) {
          throw new Error(`Simulation failed: ${simError.message}`);
        }
      } else {
        txParams = {
          from: session.address,
          to: request.to,
          value: '0x' + amountInWei.toString(16),
          data:
            request.data &&
            typeof request.data === 'string' &&
            request.data.startsWith('0x') &&
            request.data.length > 2
              ? request.data
              : '0x',
          chainId: chainId,
        };

        gasLimitBigInt = txParams.data === '0x' ? BigInt(21000) : BigInt(100000);

        try {
          const { simulateEVMTransaction } = await import('../../evm/utils/evmUtils');
          const sim = await simulateEVMTransaction(
            chainId,
            txParams.from,
            txParams.to,
            txParams.value,
            txParams.data
          );
          gasLimitBigInt = sim.gasLimit;

          if (sim.feeData.maxFeePerGas)
            txParams.maxFeePerGas = '0x' + sim.feeData.maxFeePerGas.toString(16);
          if (sim.feeData.maxPriorityFeePerGas)
            txParams.maxPriorityFeePerGas = '0x' + sim.feeData.maxPriorityFeePerGas.toString(16);
        } catch (simError: any) {
          if (simError.message.includes('Insufficient funds')) throw simError;
        }

        txParams.gasLimit = '0x' + gasLimitBigInt.toString(16);
        txParams.gas = txParams.gasLimit;
      }

      // Enforce minGasGwei safety check on txParams
      try {
        const { getEVMNetworkConfig } = await import('../../evm/utils/evmUtils');
        const minGasConfig = getEVMNetworkConfig(chainId);
        const minGasGwei = (minGasConfig as any).minGasGwei ?? 0;
        if (minGasGwei > 0) {
          const minGasPrice = ethers.parseUnits(minGasGwei.toString(), 'gwei');
          if (
            txParams.maxPriorityFeePerGas !== undefined &&
            txParams.maxPriorityFeePerGas !== null
          ) {
            let maxPriorityFee = BigInt(txParams.maxPriorityFeePerGas);
            if (maxPriorityFee < minGasPrice) {
              const diff = minGasPrice - maxPriorityFee;
              maxPriorityFee = minGasPrice;
              txParams.maxPriorityFeePerGas = '0x' + maxPriorityFee.toString(16);
              if (txParams.maxFeePerGas !== undefined && txParams.maxFeePerGas !== null) {
                txParams.maxFeePerGas = '0x' + (BigInt(txParams.maxFeePerGas) + diff).toString(16);
              }
            }
          }
          if (txParams.gasPrice !== undefined && txParams.gasPrice !== null) {
            const gasPrice = BigInt(txParams.gasPrice);
            if (gasPrice < minGasPrice) {
              txParams.gasPrice = '0x' + minGasPrice.toString(16);
            }
          }
        }
      } catch (minGasError) {
        console.warn('[Router] Failed to enforce minGasGwei check:', minGasError);
      }

      // Send EVM transaction via unified provider dispatcher (supports both WalletConnect and Injected on all networks)
      const lastTxHash = await sendEVMTransaction(provider, chainId, txParams);

      return { hash: lastTxHash, status: 'success' };
    } catch (error: any) {
      console.error('EVM Transaction Error:', error);
      throw error;
    }
  }

  private async handleStellarTransaction(
    session: WalletSession,
    request: TransactionRequest
  ): Promise<TransactionResponse> {
    try {
      if (!request.data?.xdr) {
        throw new Error('Stellar transaction requires XDR data');
      }

      this.ensureProviderNamespaces(session.provider);

      const STELLAR_PASSPHRASES: Record<string, string> = {
        pubnet: 'Public Global Stellar Network ; September 2015',
        mainnet: 'Public Global Stellar Network ; September 2015',
        PUBNET: 'Public Global Stellar Network ; September 2015',
        publink: 'Public Global Stellar Network ; September 2015',
        testnet: 'Test SDF Network ; September 2015',
        TESTNET: 'Test SDF Network ; September 2015',
      };

      const networkKeyStr = String(request.networkKey);

      const resolvedPassphrase =
        request.data.networkPassphrase ||
        STELLAR_PASSPHRASES[networkKeyStr] ||
        STELLAR_PASSPHRASES[request.data.network] ||
        'Test SDF Network ; September 2015';

      const resolvedNetwork =
        request.data.network ||
        (['pubnet', 'mainnet', 'PUBLIC', 'publink'].includes(networkKeyStr) ? 'PUBNET' : 'TESTNET');

      const { normalizeStellarHash, signAndSubmitTransaction } =
        await import('../../stellar/utils/transactionService');

      const result = await signAndSubmitTransaction({
        xdr: request.data.xdr,
        network: resolvedNetwork.toUpperCase(),
        networkPassphrase: resolvedPassphrase,
        provider: session.provider,
        stellarAddress: session.address,
      });

      const normalizedHash = normalizeStellarHash(result.hash);
      if (!result.success || !normalizedHash) {
        throw new Error(result.error || 'Stellar transaction failed');
      }

      return {
        status: 'success',
        hash: normalizedHash,
      };
    } catch (error: any) {
      console.error('[Router] Stellar transaction failed:', error?.message || error);

      let errorMessage = error.message || 'Stellar transaction failed';
      if (error.response?.data?.extras?.result_codes?.transaction) {
        errorMessage = `Stellar Error: ${error.response.data.extras.result_codes.transaction}`;
        if (error.response.data.extras.result_codes.operations) {
          errorMessage += ` (${error.response.data.extras.result_codes.operations.join(', ')})`;
        }
      } else if (error.data?.extras?.result_codes?.transaction) {
        errorMessage = `Stellar Error: ${error.data.extras.result_codes.transaction}`;
      } else if (error.response?.data?.detail) {
        errorMessage = `Stellar Error: ${error.response.data.detail}`;
      } else if (typeof error === 'object' && error !== null) {
        const errorJson = JSON.stringify(error).toLowerCase();
        if (errorJson.includes('tx_bad_seq'))
          errorMessage = 'Stellar Error: tx_bad_seq (Sequence Number Mismatch)';
        else if (errorJson.includes('tx_insufficient_balance'))
          errorMessage = 'Stellar Error: tx_insufficient_balance';
      }

      const enhancedError = new Error(errorMessage);
      (enhancedError as any).originalError = error;
      (enhancedError as any).code = error.code;
      throw enhancedError;
    }
  }

  private getWalletType(type: 'evm' | 'stellar'): WalletType {
    const mapping: Record<string, WalletType> = {
      evm: WalletType.EVM,
      stellar: WalletType.STELLAR,
    };

    return mapping[type];
  }
}

export const transactionRouter = new TransactionRouter();
