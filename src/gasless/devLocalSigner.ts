import { createPublicClient, http } from 'viem';
import { type LocalAccount, privateKeyToAccount } from 'viem/accounts';
import {
  type Chain,
  arbitrum,
  avalanche,
  base,
  baseSepolia,
  bsc,
  gnosis,
  mainnet,
  optimism,
  polygon,
  sepolia,
} from 'viem/chains';

import type { Eip1193Provider } from './types';

const DEV_VIEM_CHAINS: Record<number, Chain> = {
  1: mainnet,
  10: optimism,
  56: bsc,
  100: gnosis,
  137: polygon,
  8453: base,
  42161: arbitrum,
  43114: avalanche,
  84532: baseSepolia,
  11155111: sepolia,
};

export interface LocalTestSigner {
  account: LocalAccount;
  provider: Eip1193Provider;
}

/**
 * DEV-ONLY in-memory EIP-1193 provider backed by a local test private key.
 * Never persists or logs the key. Stripped from production builds via `import.meta.env.DEV`.
 */
export function createDevLocalSigner(rawPrivateKey: string, chainId: number): LocalTestSigner {
  if (!import.meta.env.DEV) {
    throw new Error('Local test signer is only available in development mode.');
  }

  const trimmed = rawPrivateKey.trim();
  const normalized = (trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`) as `0x${string}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(normalized)) {
    throw new Error('Invalid private key format (expected 64 hex characters).');
  }

  const chain = DEV_VIEM_CHAINS[chainId];
  if (!chain) {
    throw new Error(`Unsupported chainId ${chainId} for local test signer.`);
  }

  const account = privateKeyToAccount(normalized);
  const publicClient = createPublicClient({ chain, transport: http() });
  const hexChainId = `0x${chainId.toString(16)}`;

  const provider: Eip1193Provider = {
    request: async ({ method, params }) => {
      switch (method) {
        case 'eth_accounts':
        case 'eth_requestAccounts':
          return [account.address];
        case 'eth_chainId':
          return hexChainId;
        case 'wallet_switchEthereumChain':
          return null;
        case 'wallet_getCapabilities':
          return {
            [hexChainId]: {
              eip7702: { supported: true },
              paymasterService: { supported: false },
            },
          };
        case 'wallet_signAuthorization':
          return '0x';
        case 'eth_signTypedData_v4':
        case 'eth_signTypedData': {
          const arr = Array.isArray(params) ? params : [];
          const rawTyped = typeof arr[1] === 'string' ? JSON.parse(arr[1]) : arr[1];
          return account.signTypedData({
            domain: rawTyped.domain,
            types: rawTyped.types,
            primaryType: rawTyped.primaryType,
            message: rawTyped.message,
          });
        }
        default:
          return publicClient.request({
            method: method as never,
            params: params as never,
          });
      }
    },
  };

  return { account, provider };
}
