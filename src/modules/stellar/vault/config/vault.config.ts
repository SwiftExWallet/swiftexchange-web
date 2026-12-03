import type { NetworkType } from '@/modules/walletconnect/config/chains';
import { Networks } from '@stellar/stellar-sdk';

export interface VaultAssetConfig {
  code: string;
  symbol: string;
  name: string;
  decimals: number;
  contractId: string;
  issuer?: string;
  iconUrl?: string;
  coingeckoId?: string;
  oraclePriceUsd: number;
}

export interface SingleVaultConfig {
  id: string;
  name: string;
  symbol: string;
  description: string;
  poolLabel: string;
  vaultAddress: string;
  strategyAddress: string;
  strategyName: string;
  underlyingProtocol: string;
  underlyingAsset: VaultAssetConfig;
  targetApyPercent: number;
  isUpgradable: boolean;
  expectedApyBps: number;
  roles: {
    vaultManager: string;
    rebalanceManager: string;
    emergencyManager: string;
    feeReceiver: string;
  };
}

export interface NetworkVaultEnvironment {
  network: NetworkType;
  networkPassphrase: string;
  rpcUrl: string;
  horizonUrl: string;
  explorerBaseUrl: string;
  factoryAddress: string;
  vaults: SingleVaultConfig[];
}

export const TESTNET_VAULT_CONFIG: NetworkVaultEnvironment = {
  network: 'testnet',
  networkPassphrase: Networks.TESTNET,
  rpcUrl:
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_SOROBAN_RPC_URL) ||
    'https://soroban-testnet.stellar.org',
  horizonUrl:
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_HORIZON_URL) ||
    'https://horizon-testnet.stellar.org',
  explorerBaseUrl: 'https://stellar.expert/explorer/testnet',
  factoryAddress: 'CDSCWE4GLNBYYTES2OCYDFQA2LLY4RBIAX6ZI32VSUXD7GO6HRPO4A32',
  vaults: [
    {
      id: 'swiftex-usdc-vault',
      name: 'SwiftEx USDC Vault',
      symbol: 'swUSDC',
      description:
        'Upgradable single-asset vault deployed via DeFindex factory with Blend Protocol yield strategy.',
      poolLabel: 'Upgradable Blend Strategy',
      vaultAddress: 'CBTKWXDJFXTJBWZRCOWODBR2Y7FPK5A6LX6TI5USVOJCIR6QXUABGDPS',
      strategyAddress: 'CALLOM5I7XLQPPOPQMYAHUWW4N7O3JKT42KQ4ASEEVBXDJQNJOALFSUY',
      strategyName: 'Blend Testnet USDC Strategy',
      underlyingProtocol: 'Blend Protocol',
      targetApyPercent: 0,
      isUpgradable: true,
      expectedApyBps: 0,
      underlyingAsset: {
        code: 'USDC',
        symbol: 'USDC',
        name: 'Blend Testnet USD Coin',
        decimals: 7,
        contractId: 'CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU',
        issuer: 'GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56',
        oraclePriceUsd: 1.0,
      },
      roles: {
        vaultManager: 'GBGTSXNXED7NYEDCHVQZ7FF3J2QHPYFI3DA5UOZIFIHBQ444RA6NOTPY',
        rebalanceManager: 'GC5NTTVH3VTWLYIE2OX4WK7KKDGWQHZFWYJVOQTMBSNVFOKID7XXDQ75',
        emergencyManager: 'GBWSVCCTWXP2Y6FT22HQL37GTJJLKZQGW2ZMNUTTF2QGHJ7XHTS34YXD',
        feeReceiver: 'GA75EEBNJHRGABDM2FDVDMXAPXWULBHTHX7Q7LVWTFHVLAKWC4YOKOPY',
      },
    },
  ],
};

export const MAINNET_VAULT_CONFIG: NetworkVaultEnvironment = {
  network: 'mainnet',
  networkPassphrase: Networks.PUBLIC,
  rpcUrl:
    (typeof import.meta !== 'undefined' &&
      (import.meta as any).env?.VITE_SOROBAN_MAINNET_RPC_URL) ||
    'https://mainnet.sorobanrpc.com',
  horizonUrl:
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_HORIZON_MAINNET_URL) ||
    'https://horizon.stellar.org',
  explorerBaseUrl: 'https://stellar.expert/explorer/public',
  factoryAddress: 'CA2A544F3C46L76U3G4I6636R5775P34Y775O3QG4N5P7A7E4F2T5A55',
  vaults: [
    {
      id: 'swiftex-usdc-mainnet',
      name: 'SwiftEx USDC Vault',
      symbol: 'sxUSDC',
      description:
        'Upgradable single-asset vault deployed via DeFindex factory with Blend Protocol yield strategy.',
      poolLabel: 'Upgradable Blend Strategy',
      vaultAddress: 'CAU2JVUBWMQJIZGN3RJH5J7MYXDYMZXUHSBMGSUX776M363DASKEKTYF',
      strategyAddress: 'CDB2WMKQQNVZMEBY7Q7GZ5C7E7IAFSNMZ7GGVD6WKTCEWK7XOIAVZSAP',
      strategyName: 'Blend Mainnet USDC Strategy',
      underlyingProtocol: 'Blend Protocol',
      targetApyPercent: 0,
      isUpgradable: true,
      expectedApyBps: 0,
      underlyingAsset: {
        code: 'USDC',
        symbol: 'USDC',
        name: 'USD Coin',
        decimals: 7,
        contractId: 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75',
        issuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
        oraclePriceUsd: 1.0,
      },
      roles: {
        vaultManager: 'GDN5C6BOV6IZWH6LIPHSHYGK2DNI7K77OPN5KHOTKCWRVL2EJOMSXVT4',
        rebalanceManager: 'GCYUQDAMSCAROATHWWSGGLRD6AKFVGCNMETQ5WJDTFKQ57HGIPW6CDBJ',
        emergencyManager: 'GCT23BQLGWA77CKEDKDGAMHP2X3YVRUF2IWTLKFJG4ULGJQOOM6KZITW',
        feeReceiver: 'GCKTFMGOC5MFGSNSY3GKOOV3IGB7HRRWIQWFKVXMVSYY3ATEBSUH5VBS',
      },
    },
    {
      id: 'swiftex-eurc-mainnet',
      name: 'SwiftEx EURC Vault',
      symbol: 'sxEURC',
      description:
        'Upgradable single-asset EURC vault deployed via DeFindex factory with Blend Protocol yield strategy.',
      poolLabel: 'Upgradable Blend Strategy',
      vaultAddress: 'CCP6XFPDALTD7KARBN3RQLT4776SSN4VKI4AOI52DCT4RNJKEA3NXQH7',
      strategyAddress: 'CC5CE6MWISDXT3MLNQ7R3FVILFVFEIH3COWGH45GJKL6BD2ZHF7F7JVI',
      strategyName: 'Blend Mainnet EURC Strategy',
      underlyingProtocol: 'Blend Protocol',
      targetApyPercent: 0,
      isUpgradable: true,
      expectedApyBps: 0,
      underlyingAsset: {
        code: 'EURC',
        symbol: 'EURC',
        name: 'Euro Coin',
        decimals: 7,
        contractId: 'CDTKPWPLOURQA2SGTKTUQOWRCBZEORB4BWBOMJ3D3ZTQQSGE5F6JBQLV',
        issuer: 'GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2',
        iconUrl: 'https://coin-images.coingecko.com/coins/images/26045/large/EURC.png?1769615705',
        coingeckoId: 'euro-coin',
        oraclePriceUsd: 1.08,
      },
      roles: {
        vaultManager: 'GDN5C6BOV6IZWH6LIPHSHYGK2DNI7K77OPN5KHOTKCWRVL2EJOMSXVT4',
        rebalanceManager: 'GCYUQDAMSCAROATHWWSGGLRD6AKFVGCNMETQ5WJDTFKQ57HGIPW6CDBJ',
        emergencyManager: 'GCT23BQLGWA77CKEDKDGAMHP2X3YVRUF2IWTLKFJG4ULGJQOOM6KZITW',
        feeReceiver: 'GCKTFMGOC5MFGSNSY3GKOOV3IGB7HRRWIQWFKVXMVSYY3ATEBSUH5VBS',
      },
    },
  ],
};

/**
 * Returns network-matched vault configuration dynamically based on active application network state
 */
export const getVaultEnvironment = (network: NetworkType = 'testnet'): NetworkVaultEnvironment => {
  return network === 'mainnet' ? MAINNET_VAULT_CONFIG : TESTNET_VAULT_CONFIG;
};

const buildExplorerUrl = (
  kind: 'contract' | 'tx' | 'account',
  identifier: string,
  network: NetworkType = 'testnet'
): string => {
  const env = getVaultEnvironment(network);
  return `${env.explorerBaseUrl}/${kind}/${identifier}`;
};

export const getExplorerContractUrl = (address: string, network: NetworkType = 'testnet'): string =>
  buildExplorerUrl('contract', address, network);

export const getExplorerTxUrl = (txHash: string, network: NetworkType = 'testnet'): string =>
  buildExplorerUrl('tx', txHash, network);

export const getExplorerAccountUrl = (address: string, network: NetworkType = 'testnet'): string =>
  buildExplorerUrl('account', address, network);
