import { BrowserProvider, Contract, parseUnits } from 'ethers';

import { useExchangeManager } from '../../../core/ExchangeManager';
import { type PerpNetwork, getHyperliquidConfig } from '../../../core/config/networks';

export const HYPERLIQUID_BRIDGE_ADDRESS_ARBITRUM = '0x2Df1c51E09aECF9cacB7bc98cB1742757f163dF7';

export const USDC_ADDRESS_ARBITRUM = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831';

export const HYPERLIQUID_MIN_DEPOSIT_MAINNET = 5;

export type DepositProgress = {
  step: 'SWITCHING_NETWORK' | 'APPROVING' | 'DEPOSITING' | 'SUCCESS' | 'FAILED';
  message: string;
  txHash?: string;
};

const ERC20_ABI = [
  'function transfer(address to, uint256 amount) public returns (bool)',
  'function approve(address spender, uint256 amount) public returns (bool)',
  'function allowance(address owner, address spender) public view returns (uint256)',
  'function balanceOf(address account) public view returns (uint256)',
];

const ARBITRUM_MIN_PRIORITY_FEE = 1_000_000n;

function isBaseFeeTooLowError(err: any): boolean {
  const text = `${err?.shortMessage || ''} ${err?.reason || ''} ${err?.info?.error?.message || ''} ${err?.message || ''}`;
  return /max fee per gas less than block base fee|fee too low|replacement transaction underpriced/i.test(
    text
  );
}

async function buildBufferedFeeOverrides(
  browserProvider: BrowserProvider,
  bufferPercent: bigint = 150n
): Promise<Record<string, bigint>> {
  if (typeof browserProvider.getFeeData !== 'function') {
    return {};
  }
  try {
    const feeData = await browserProvider.getFeeData();
    let latestBaseFee = 0n;
    if (typeof browserProvider.getBlock === 'function') {
      const latestBlock = await browserProvider.getBlock('latest').catch(() => null);
      if (latestBlock?.baseFeePerGas) {
        latestBaseFee = BigInt(latestBlock.baseFeePerGas);
      }
    }

    const rawMaxFee = feeData?.maxFeePerGas ? BigInt(feeData.maxFeePerGas) : 0n;
    const rawGasPrice = feeData?.gasPrice ? BigInt(feeData.gasPrice) : 0n;
    const rawPriority = feeData?.maxPriorityFeePerGas ? BigInt(feeData.maxPriorityFeePerGas) : 0n;

    if (latestBaseFee > 0n || rawMaxFee > 0n) {
      const baseEstimate = [latestBaseFee, rawMaxFee, rawGasPrice].reduce(
        (a, b) => (a > b ? a : b),
        0n
      );
      const maxPriorityFeePerGas =
        rawPriority > ARBITRUM_MIN_PRIORITY_FEE ? rawPriority : ARBITRUM_MIN_PRIORITY_FEE;
      const maxFeePerGas = (baseEstimate * bufferPercent) / 100n + maxPriorityFeePerGas;
      return { maxFeePerGas, maxPriorityFeePerGas };
    }

    if (rawGasPrice > 0n) {
      return { gasPrice: (rawGasPrice * bufferPercent) / 100n };
    }
  } catch {
    return {};
  }
  return {};
}

export async function depositToHyperliquid(
  provider: any,
  amount: string,
  onProgress?: (progress: DepositProgress) => void,
  networkOverride?: PerpNetwork
): Promise<{ txHash: string; amount: string; asset: string; chainId: number }> {
  const browserProvider = new BrowserProvider(provider);
  const signer = await browserProvider.getSigner();

  const network = networkOverride || useExchangeManager.getState().currentNetwork;
  const config = getHyperliquidConfig(network);

  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new Error('Please enter a valid deposit amount.');
  }

  if (!config.isTestnet && numericAmount < HYPERLIQUID_MIN_DEPOSIT_MAINNET) {
    throw new Error(
      `Minimum deposit on Hyperliquid Mainnet is ${HYPERLIQUID_MIN_DEPOSIT_MAINNET} USDC. Deposits below ${HYPERLIQUID_MIN_DEPOSIT_MAINNET} USDC are not credited by Hyperliquid.`
    );
  }

  const providerNetwork = await browserProvider.getNetwork();
  const currentChainId = Number(providerNetwork.chainId);

  if (currentChainId !== config.l1ChainId) {
    const targetChainName = config.isTestnet ? 'Arbitrum Sepolia (421614)' : 'Arbitrum One (42161)';
    throw new Error(
      `Network mismatch: Wallet is connected to chain ${currentChainId}, but Hyperliquid ${network} requires ${targetChainName}. Please switch your network.`
    );
  }

  const parsedAmount = parseUnits(amount, 6);
  const usdcContract = new Contract(config.usdcAddress, ERC20_ABI, signer);
  const chainLabel = config.isTestnet ? 'Arbitrum Sepolia' : 'Arbitrum One';

  if (typeof signer.getAddress === 'function') {
    const userAddress = await signer.getAddress();
    if (typeof usdcContract.balanceOf === 'function') {
      const tokenBalance: bigint = await usdcContract.balanceOf(userAddress);
      if (tokenBalance < parsedAmount) {
        throw new Error(`Insufficient USDC balance on ${chainLabel}.`);
      }
    }
    if (typeof browserProvider.getBalance === 'function') {
      const ethBalance: bigint = await browserProvider.getBalance(userAddress);
      if (ethBalance === 0n) {
        throw new Error(`Insufficient ETH on ${chainLabel} for gas fees.`);
      }
    }
  }

  onProgress?.({
    step: 'APPROVING',
    message: `Confirm the ${amount} USDC transfer in your wallet...`,
  });

  const feeOverrides = await buildBufferedFeeOverrides(browserProvider, 150n);
  let tx: any;
  try {
    tx = await usdcContract.transfer(config.depositBridge, parsedAmount, feeOverrides);
  } catch (err: any) {
    if (!isBaseFeeTooLowError(err)) {
      throw err;
    }
    onProgress?.({
      step: 'APPROVING',
      message: 'Network gas fee updated. Retrying with adjusted gas buffer...',
    });
    const retryFeeOverrides = await buildBufferedFeeOverrides(browserProvider, 200n);
    tx = await usdcContract.transfer(config.depositBridge, parsedAmount, retryFeeOverrides);
  }

  onProgress?.({
    step: 'DEPOSITING',
    message: `Transaction broadcasted. Waiting for confirmation on ${chainLabel}...`,
    txHash: tx.hash,
  });

  const receipt = await tx.wait();
  if (receipt && receipt.status === 0) {
    throw new Error(`Deposit transaction reverted on ${chainLabel}.`);
  }

  return {
    txHash: tx.hash,
    amount,
    asset: 'USDC',
    chainId: config.l1ChainId,
  };
}
