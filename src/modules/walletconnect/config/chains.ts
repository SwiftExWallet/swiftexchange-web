import type { CustomCaipNetwork } from '@reown/appkit-common';
import type { UniversalConnectorConfig } from '@reown/appkit-universal-connector';
import { Networks } from '@stellar/stellar-sdk';

import { getEvmChainsForNetwork } from '../../evm/utils/Chainregistry';

export interface EVMChainConfig {
  chainId: number | string;
  name: string;
  rpcUrls: string[];
  nativeCurrency: {
    coingeckoId: any;
    logoURI: any;
    name: string;
    symbol: string;
    decimals: number;
  };
  blockExplorerUrl: string;
  logoUrl: string;
  minGasGwei?: number;
}

export interface StellarChainConfig {
  network: 'PUBLIC' | 'TESTNET';
  networkPassphrase: string;
  horizonUrl: string;
  chainId: string;
  logoUrl: string;
}

export type NetworkType = 'mainnet' | 'testnet';

export const IS_TESTNET_ENABLED = import.meta.env.VITE_ENABLE_TESTNET === 'true';
export const IS_MAINNET_ENABLED =
  import.meta.env.VITE_ENABLE_MAINNET !== 'false' || !IS_TESTNET_ENABLED;

export const getEVMChains = (network: NetworkType): EVMChainConfig[] => {
  const chains = getEvmChainsForNetwork(network);

  return chains.map(c => ({
    chainId: c.chainId,
    name: c.name,
    rpcUrls: c.rpcUrls,
    nativeCurrency: {
      name: c.nativeCurrency.name,
      symbol: c.nativeCurrency.symbol,
      decimals: c.nativeCurrency.decimals,
      coingeckoId: c.nativeCurrency.coingeckoId,
      logoURI: c.nativeCurrency.logoURI,
    },
    blockExplorerUrl: c.blockExplorerUrl,
    logoUrl: c.logoURI || 'https://coin-images.coingecko.com/coins/images/279/large/ethereum.png',
    minGasGwei: c.minGasGwei,
  }));
};

export const STELLAR_CONFIG_MAINNET: StellarChainConfig = {
  network: 'PUBLIC',
  networkPassphrase: Networks?.PUBLIC || 'Public Global Stellar Network ; September 2015',
  horizonUrl: 'https://horizon.stellar.org',
  chainId: 'pubnet',
  logoUrl:
    'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/stellar/info/logo.png',
};

export const STELLAR_CONFIG_TESTNET: StellarChainConfig = {
  network: 'TESTNET',
  networkPassphrase: Networks?.TESTNET || 'Test SDF Network ; September 2015',
  horizonUrl: 'https://horizon-testnet.stellar.org',
  chainId: 'testnet',
  logoUrl:
    'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/stellar/info/logo.png',
};

export const STELLAR_CHAIN_IDS = {
  MAINNET: 'pubnet',
  TESTNET: 'testnet',
} as const;

export const isStellarChainId = (chainId: string | number | null | undefined): boolean =>
  chainId === 'pubnet' || chainId === 'testnet' || chainId === 'stellar';

export const getStellarConfig = (network: NetworkType | string): StellarChainConfig => {
  return network === 'mainnet' || network === 'pubnet'
    ? STELLAR_CONFIG_MAINNET
    : STELLAR_CONFIG_TESTNET;
};

export const WALLETCONNECT_PROJECT_ID: string =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_WALLETCONNECT_PROJECT_ID) || '';

if (!WALLETCONNECT_PROJECT_ID && typeof window !== 'undefined') {
  console.warn(
    '[WalletConnect] VITE_WALLETCONNECT_PROJECT_ID is not configured. WalletConnect QR and pairing features may fail.'
  );
}

export const WALLETCONNECT_METADATA = {
  name: 'SwiftExchange',
  description: 'Trade Swiftly, Trade Securely',
  url: typeof window !== 'undefined' ? window.location.origin : 'https://app.swiftexchange.io',
  icons: [
    typeof window !== 'undefined'
      ? `${window.location.origin}/logo.png`
      : 'https://app.swiftexchange.io/logo.png',
  ],
};

export const buildUnifiedNamespaces = (
  network: NetworkType
): {
  requiredNamespaces: Record<string, unknown>;
  optionalNamespaces: Record<string, unknown>;
} => {
  const evmChains = getEVMChains(network).map(c => `eip155:${c.chainId}`);
  const stellarConfig = getStellarConfig(network);
  const stellarChain = `stellar:${stellarConfig.chainId}`;

  const evmNamespace = {
    methods: [
      'eth_sendTransaction',
      'eth_signTransaction',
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

  return {
    requiredNamespaces: {},
    optionalNamespaces: {
      eip155: evmNamespace,
      stellar: {
        methods: [
          'stellar_signMessage',
          'stellar_signTransaction',
          'stellar_signAndSubmitXDR',
          'stellar_signXDR',
        ],
        chains: [stellarChain],
        events: ['accountsChanged'],
      },
    },
  };
};

export const REOWN_FEATURED_WALLET_IDS = [
  'a4604022bf9199ca6d762c5663d8a6186a9ca4b607b9dcb29bcb81054d6f1091', // SwiftEx Wallet
  '4622a2b2d6af1c9844944291e5e7351a6aa24cd7b23099efac1b2fd875da31a0', // Trust Wallet
  'c57ca95b47569778a828d19178114f4db188b89b763c899ba0be274e97267d96', // MetaMask
  'a797aa35c0fadbfc1a53e7f675162ed5226968b44a19ee3d24385c64d1d3c393', // Phantom
  'aee5083aac025c4c3f1c9afc31ea89dbddca0b1c248195bef469fc4886ae3ab2', // HOT Wallet
];

export const buildReownNetworks = (
  network: NetworkType,
  scope: 'unified' | 'evm' | 'stellar' = 'unified'
): UniversalConnectorConfig['networks'] => {
  const networks: UniversalConnectorConfig['networks'] = [];

  if (scope === 'unified' || scope === 'evm') {
    const evmChains: CustomCaipNetwork<'eip155'>[] = getEVMChains(network).map(c => ({
      id: Number(c.chainId),
      chainNamespace: 'eip155' as const,
      caipNetworkId: `eip155:${c.chainId}` as `eip155:${string}`,
      name: c.name,
      nativeCurrency: {
        name: c.nativeCurrency.name,
        symbol: c.nativeCurrency.symbol,
        decimals: c.nativeCurrency.decimals,
      },
      rpcUrls: {
        default: { http: c.rpcUrls },
      },
      blockExplorers: c.blockExplorerUrl
        ? { default: { name: c.name, url: c.blockExplorerUrl } }
        : undefined,
    }));

    networks.push({
      namespace: 'eip155',
      chains: evmChains,
      methods: [
        'eth_sendTransaction',
        'eth_signTransaction',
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
      events: ['chainChanged', 'accountsChanged'],
    });
  }

  if (scope === 'unified' || scope === 'stellar') {
    const stellarConfig = getStellarConfig(network);
    const stellarNetwork: CustomCaipNetwork<'stellar'> = {
      id: stellarConfig.chainId,
      chainNamespace: 'stellar' as const,
      caipNetworkId: `stellar:${stellarConfig.chainId}` as `stellar:${string}`,
      name: stellarConfig.network === 'PUBLIC' ? 'Stellar Pubnet' : 'Stellar Testnet',
      nativeCurrency: {
        name: 'Lumens',
        symbol: 'XLM',
        decimals: 7,
      },
      rpcUrls: {
        default: { http: [stellarConfig.horizonUrl] },
      },
    };

    networks.push({
      namespace: 'stellar',
      chains: [stellarNetwork],
      methods: [
        'stellar_signMessage',
        'stellar_signTransaction',
        'stellar_signAndSubmitXDR',
        'stellar_signXDR',
      ],
      events: ['accountsChanged'],
    });
  }

  return networks;
};
