import { ethers } from 'ethers';

import type {
  ButtonLabelParams,
  BuyAmountParams,
  ErrorParams,
  MinReceivedParams,
} from '../types/swap.types';
import { isStellar } from './swapAssetUtils';

export { selectProvider, isProxyProvider } from './swapRoutingUtils';
export type { SwapProvider } from './swapRoutingUtils';

export function getCalculatedBuyAmount(params: BuyAmountParams): string {
  const {
    actionType,
    isGasless,
    selectedBuyAsset,
    activeQuoteSource,
    activeQuoteData,
    swapQuote,
    fusionQuote,
    isSameAssetSelected,
    feePayType,
  } = params;

  if (isSameAssetSelected) return 'SELECT DIFFERENT PAIR';

  const data = isGasless && fusionQuote ? fusionQuote : activeQuoteData || swapQuote || fusionQuote;
  if (!data) return '0.00';

  const source = activeQuoteSource ? String(activeQuoteSource).toUpperCase() : null;

  if (actionType === 'SWAP') {
    if (source === 'FUSION_PLUS' || source === 'FUSION' || (isGasless && fusionQuote)) {
      const fusionData = fusionQuote || data;
      const decimals = selectedBuyAsset?.decimals || 18;
      const amtRaw =
        fusionData.toTokenAmount || fusionData.dstTokenAmount || fusionData.outputAmount || '0';
      try {
        return ethers.formatUnits(amtRaw, decimals);
      } catch {
        return '0.00';
      }
    }
    if (source === 'STELLAR_SWAP' || source === 'STELLAR') {
      return data?.estimatedOutput || data?.outputAmount || '0.00';
    }
    return data?.outputAmount || data?.estimatedOutput || '0.00';
  }

  // BRIDGE mode
  if (source === 'BRIDGE' && data.minimumAmountOut) {
    if (feePayType === 'stablecoin' && data.fee?.stablecoin?.amount) {
      const netAmount = parseFloat(data.minimumAmountOut) - parseFloat(data.fee.stablecoin.amount);
      return netAmount > 0 ? netAmount.toString() : '0.00';
    }
    return data.minimumAmountOut;
  }

  if ((source === 'FUSION_PLUS' || source === 'FUSION') && data) {
    const decimals = selectedBuyAsset?.decimals || 18;
    const amtRaw = data.toTokenAmount || data.dstTokenAmount || data.outputAmount || '0';
    try {
      return ethers.formatUnits(amtRaw, decimals);
    } catch {
      return '0.00';
    }
  }

  if (source === 'NEAR_INTENT' && data) {
    if (data.amountOutFormatted) {
      return data.amountOutFormatted;
    }
    if (data.amountOut) {
      const decimals = selectedBuyAsset?.decimals || 6;
      try {
        return ethers.formatUnits(data.amountOut, decimals);
      } catch {
        return data.amountOut;
      }
    }
    return '0.00';
  }

  if (data.outputAmount) return data.outputAmount;
  if (data.estimatedOutput) return data.estimatedOutput;
  if (data.minimumAmountOut) return data.minimumAmountOut;

  return '0.00';
}

export function getMinimumReceived(params: MinReceivedParams): string {
  const {
    actionType,
    activeQuoteSource,
    activeQuoteData,
    swapQuote,
    fromChainId,
    selectedBuyAsset,
    userSlippageTolerance,
    calculatedBuyAmount,
  } = params;

  const data = activeQuoteData || swapQuote;
  if (!data) return '0.00';

  const source = activeQuoteSource ? String(activeQuoteSource).toUpperCase() : null;

  if ((source === 'FUSION_PLUS' || source === 'FUSION') && data) {
    const q = data;
    const preset = (q.recommended_preset || 'fast') as 'fast' | 'medium' | 'slow';
    const presetData = q.presets?.[preset];
    if (presetData?.auctionEndAmount) {
      const decimals = selectedBuyAsset?.decimals || 18;
      try {
        return ethers.formatUnits(presetData.auctionEndAmount, decimals);
      } catch {
        return '0.00';
      }
    }
  }

  if (actionType === 'BRIDGE') {
    if (source === 'BRIDGE' && data.minimumAmountOut) {
      return data.minimumAmountOut;
    }
    if (source === 'NEAR_INTENT' && data) {
      if (data.minAmountOut) {
        try {
          return ethers.formatUnits(data.minAmountOut, selectedBuyAsset?.decimals || 6);
        } catch {
          return '0.00';
        }
      }
      const outNum = parseFloat(calculatedBuyAmount || '0');
      if (outNum > 0 && userSlippageTolerance > 0) {
        return (outNum * (1 - userSlippageTolerance / 100)).toString();
      }
      return calculatedBuyAmount && calculatedBuyAmount !== '0.00' ? calculatedBuyAmount : '0.00';
    }
  }

  if (
    (isStellar(fromChainId) || source === 'STELLAR_SWAP' || source === 'STELLAR') &&
    data?.minimumOutput
  ) {
    return data.minimumOutput;
  }

  if (data?.minimumReceived) return data.minimumReceived;
  if (data?.minimumAmountOut) return data.minimumAmountOut;
  if (data?.minimumOutput) return data.minimumOutput;
  if (!data?.outputAmount || !selectedBuyAsset) return '0.00';

  try {
    const decimals = selectedBuyAsset.decimals || 18;
    const amountBN = ethers.parseUnits(data.outputAmount, decimals);
    const slippageBips = BigInt(Math.floor(userSlippageTolerance * 100));
    const minReceivedBN = (amountBN * (10000n - slippageBips)) / 10000n;
    return ethers.formatUnits(minReceivedBN, decimals);
  } catch {
    return calculatedBuyAmount;
  }
}

export function getConversionRate(sellAmount: string, buyAmount: string): string {
  const sellAmt = parseFloat(sellAmount);
  const buyAmt = parseFloat(buyAmount);
  if (isNaN(sellAmt) || sellAmt <= 0 || isNaN(buyAmt) || buyAmt <= 0) return '0.00';
  return (buyAmt / sellAmt).toFixed(6);
}

export function getButtonLabel(params: ButtonLabelParams): string {
  const {
    isFetchingSwapAssets,
    isQuoteLoading,
    isFetchingStellarAssets,
    sellAmount,
    isSameAssetSelected,
    errorMessage,
    isInsufficientBalance,
    isAmountLessThanFee,
    hasInsufficientStellarGas,
    hasInsufficientEvmGas,
    fromChainId,
    toChainId,
    selectedBuyAsset,
    nativeSymbol,
    missingWallets,
    isStellarAccountActive,
    sellAssetSymbol,
    isWrongChain,
    targetChainName,
    isApprovalNeeded,
    isUnsupportedPair,
    isWalletConnected,
  } = params;

  // 1. Not connected
  if (isWalletConnected === false || (missingWallets && missingWallets.length > 0)) {
    if (missingWallets && missingWallets.length === 1 && missingWallets[0] !== 'wallet') {
      const missing = String(missingWallets[0]).toLowerCase();
      if (missing === 'stellar') return 'Connect Stellar Wallet';
      if (missing === 'evm') return 'Connect EVM Wallet';
    }
    return 'Connect Wallet';
  }

  // 2. Empty amount
  if (!sellAmount || parseFloat(sellAmount) <= 0) {
    return 'Enter amount';
  }

  if (isSameAssetSelected) return 'Select different asset';

  // 3. Unsupported
  const lowerErr = errorMessage ? errorMessage.toLowerCase() : '';
  if (
    isUnsupportedPair ||
    (lowerErr &&
      (lowerErr.includes('not available') ||
        lowerErr.includes("isn't available") ||
        lowerErr.includes('available yet') ||
        lowerErr.includes('pair not supported') ||
        lowerErr.includes('pair not available') ||
        lowerErr.includes('unsupported')))
  ) {
    if (lowerErr.includes('testnet')) {
      return 'Not available on testnet';
    }
    return 'Pair not available';
  }

  // Loading states
  if (isFetchingSwapAssets || isQuoteLoading || isFetchingStellarAssets) {
    return 'Fetching quotes...';
  }

  // 4. Insufficient balance
  if (isInsufficientBalance) {
    return sellAssetSymbol ? `Insufficient ${sellAssetSymbol} balance` : 'Insufficient balance';
  }

  if (isAmountLessThanFee) return 'Amount less than fee';
  if (hasInsufficientStellarGas) return 'Insufficient XLM for fee';
  if (hasInsufficientEvmGas) {
    return `Insufficient ${nativeSymbol} for gas`;
  }

  // 5. Wrong chain
  if (isWrongChain) {
    return `Switch to ${targetChainName || 'network'}`;
  }

  // 6. Approval needed
  if (isApprovalNeeded) {
    return `Approve ${sellAssetSymbol || 'token'}`;
  }

  if (isStellar(toChainId) && isStellarAccountActive === false) {
    return 'Activate Account';
  }

  const isBuyClassic =
    selectedBuyAsset &&
    !selectedBuyAsset.isNative &&
    (typeof (selectedBuyAsset as any).asset?.isNative === 'function'
      ? !(selectedBuyAsset as any).asset.isNative()
      : true) &&
    Boolean(
      (selectedBuyAsset as any).issuer?.startsWith('G') ||
      (typeof (selectedBuyAsset as any).asset?.getIssuer === 'function' &&
        (selectedBuyAsset as any).asset.getIssuer()?.startsWith('G')) ||
      ((selectedBuyAsset as any).address?.startsWith('G') &&
        !(selectedBuyAsset as any).address?.startsWith('C')) ||
      ((selectedBuyAsset as any).contract?.startsWith('C') &&
        (selectedBuyAsset as any).issuer?.startsWith('G'))
    );

  if (
    isStellar(toChainId) &&
    isStellarAccountActive !== false &&
    isBuyClassic &&
    !selectedBuyAsset.hasTrustline
  ) {
    return isStellar(fromChainId) ? 'Add Trustline & Swap' : 'Add Trustline';
  }

  if (errorMessage) {
    if (errorMessage.includes('4 XLM')) {
      return 'Increase amount';
    }
    // Never show raw wallet error codes or overly long messages on the button
    const isRawCode = /^USER_REJECTED$|^ACTION_REJECTED$|^4001$/.test(errorMessage.trim());
    if (isRawCode) return 'Swap failed';
    return errorMessage.length > 45 ? 'Swap failed' : errorMessage;
  }

  // 7. Ready
  return 'Swap';
}

export function getErrorMessage(params: ErrorParams): string | null {
  const {
    bridgeTxStatus,
    bridgeErrorMsg,
    swapError,
    activeQuoteError,
    isInsufficientBalance,
    isAmountLessThanFee,
    hasInsufficientStellarGas,
    hasInsufficientEvmGas,
    isSameAssetSelected,
    actionType,
    crossChainWarning,
    activeQuoteData,
    feePayType,
    nativeSymbol,
    isStellarAccountActive,
    toChainId,
  } = params;

  if (
    isStellarAccountActive === false &&
    isStellar(toChainId) &&
    activeQuoteData &&
    activeQuoteData.amountOutFormatted &&
    parseFloat(activeQuoteData.amountOutFormatted) < 4
  ) {
    return `Need at least 4 XLM output to activate your Stellar wallet. You're getting ${parseFloat(activeQuoteData.amountOutFormatted).toFixed(2)} XLM — increase your input amount.`;
  }

  if (bridgeTxStatus === 'error' || bridgeErrorMsg)
    return bridgeErrorMsg || 'Transaction failed. Please try again.';
  if (swapError) return swapError;
  if (
    activeQuoteError &&
    activeQuoteError !== 'Trustline required' &&
    activeQuoteError !== 'Account activation required'
  ) {
    return activeQuoteError;
  }
  if (actionType === 'BRIDGE' && crossChainWarning) return crossChainWarning;
  if (isInsufficientBalance) return 'Insufficient balance for this transaction';
  if (isAmountLessThanFee) {
    const feeAmount = parseFloat(activeQuoteData?.fee?.stablecoin?.amount || '0');
    return `Amount must be greater than the bridge fee of ${feeAmount.toFixed(4)} USDC`;
  }
  if (hasInsufficientStellarGas) {
    let reqFee = 0.00001; // Stellar base tx fee = 100 stroops
    if (actionType === 'BRIDGE' && feePayType === 'native' && activeQuoteData?.fee?.native) {
      reqFee += parseFloat(activeQuoteData.fee.native.amount);
    }
    return `Insufficient XLM balance. You need at least ${reqFee.toFixed(5)} XLM (beyond reserve) for network fees.`;
  }
  if (hasInsufficientEvmGas) {
    return `Insufficient ${nativeSymbol} balance for gas fees.`;
  }
  if (isSameAssetSelected) return 'Please select different assets to swap';
  return null;
}
