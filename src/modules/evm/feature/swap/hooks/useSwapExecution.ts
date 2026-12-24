import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { Horizon } from '@stellar/stellar-sdk';
import { ethers } from 'ethers';

import { useActivationStore } from '../../../../../store/activationStore';
import { useNotificationStore } from '../../../../../store/notificationStore';
import { useSwapStore } from '../../../../../store/swapStore';
import { useTransactionModalStore } from '../../../../../store/transactionModalStore';
import { StellarBaseService } from '../../../../stellar/service/StellarBaseService';
import { AmmSwapService } from '../../../../stellar/service/ammSwapService';
import { AquariusService } from '../../../../stellar/service/aquariusService';
import { SoroswapService } from '../../../../stellar/service/soroswapService';
import {
  buildTrustlineTransaction,
  signAndSubmitTrustline,
} from '../../../../stellar/utils/assetUtils/assetUtils';
import { getStellarConfig } from '../../../../walletconnect/config/chains';
import { WalletType } from '../../../../walletconnect/constants/Wallet';
import { usePortfolioStore } from '../../../../walletconnect/store/portfolioStore';
import { storeSwapOrder } from '../../../service/evmTransactionStatusService';
import { getChainById } from '../../../utils/Chainregistry';
import { getEVMNetworkConfig } from '../../../utils/evmUtils';
import { get1InchFusionQuote } from '../services/fusionOrderService';
import type { UnifiedQuote } from '../types/swap.types';
import { isStellar } from '../utils/swapAssetUtils';
import { parseSwapError } from '../utils/swapErrorHandler';
import { getCalculatedBuyAmount } from '../utils/swapQuoteUtils';

export interface UseSwapExecutionParams {
  sellAmount: string;
  selectedSellAsset: any;
  selectedBuyAsset: any;
  fromChainId: number | string;
  toChainId: number | string;
  actionType: 'SWAP' | 'BRIDGE';
  isGasless: boolean;
  feePayType: 'native' | 'stablecoin';
  sellAssetSymbol: string;
  buyAssetSymbol: string;
  stellarAddress: string;
  evmAddress: string;
  currentNetwork: 'mainnet' | 'testnet';
  userSlippageTolerance: number;
  fromChainConfig: any;
  isStellarAccountActive?: boolean | null;

  // quote data
  currentQuote: UnifiedQuote;
  setCurrentQuote: (q: UnifiedQuote) => void;

  // services
  ammService: any;
  getProvider: (type: WalletType) => any;
  performSwap: (
    quote: any,
    sellAsset: any,
    buyAsset: any,
    amount: string,
    slippage: number,
    onBeforeSign: () => void,
    onProgress?: (step: 'approving' | 'signing') => void
  ) => Promise<string>;
  performFusionSwap: (
    sellAsset: any,
    buyAsset: any,
    amount: string,
    preset: string,
    onProgress: any,
    quote: any,
    onBeforeSign: () => void
  ) => Promise<string>;

  // state triggers
  handleReset: () => void;
  resetSwap: () => void;
  resetInputs: () => void;
  setSellAmount: (amt: string) => void;
  executeNearIntentDeposit?: (sellAsset: any, amount: string, quote: any) => Promise<string>;
}

export function useSwapExecution(params: UseSwapExecutionParams) {
  const {
    sellAmount,
    selectedSellAsset,
    selectedBuyAsset,
    fromChainId,
    toChainId,
    actionType,
    isGasless,
    feePayType,
    sellAssetSymbol,
    buyAssetSymbol,
    stellarAddress,
    evmAddress,
    userSlippageTolerance,
    fromChainConfig,
    currentQuote,
    setCurrentQuote,
    ammService,
    getProvider,
    performSwap,
    performFusionSwap,

    handleReset,
    resetSwap,
    resetInputs,
    setSellAmount,
    executeNearIntentDeposit,
    isStellarAccountActive,
    currentNetwork,
  } = params;

  const navigate = useNavigate();

  const [isFusionLoading, setIsFusionLoading] = useState(false);
  const [isWaitingForWallet, setIsWaitingForWallet] = useState(false);
  const [showFusionScreen, setShowFusionScreen] = useState(false);

  const executionApprovalRequired = useSwapStore(s => s.executionApprovalRequired);
  const executionCurrentStep = useSwapStore(s => s.executionCurrentStep);
  const setExecutionApprovalRequired = useSwapStore(s => s.setExecutionApprovalRequired);
  const setExecutionCurrentStep = useSwapStore(s => s.setExecutionCurrentStep);

  const isSubmittingRef = useRef(false);
  const swapAbortRef = useRef<AbortController | null>(null);
  const activationPollingRef = useRef<NodeJS.Timeout | null>(null);

  const showToast = useNotificationStore(s => s.showToast);
  const openModal = useTransactionModalStore(s => s.openModal);

  const setBridgeTxStatus = useSwapStore(s => s.setPendingTxStatus);
  const setBridgeErrorMsg = useSwapStore(s => s.setPendingTxErrorMsg);
  const setPendingTxFromChainId = useSwapStore(s => s.setPendingTxFromChainId);

  const trackDydxIntent = useCallback((txHash: string, amountOut: string) => {
    try {
      const parsedAmount = parseFloat(amountOut || '0');
      if (parsedAmount > 0 && localStorage.getItem('pending_dydx_intent') === 'true') {
        localStorage.setItem(
          'dydx_intent_' + txHash,
          JSON.stringify({
            amountOut,
            timestamp: Date.now(),
          })
        );
        localStorage.removeItem('pending_dydx_intent');
        return true;
      } else if (parsedAmount <= 0) {
        localStorage.removeItem('pending_dydx_intent');
      }
    } catch {
      // ignore
    }
    return false;
  }, []);

  useEffect(() => {
    return () => {
      swapAbortRef.current?.abort();
      if (activationPollingRef.current) clearInterval(activationPollingRef.current);
    };
  }, []);

  const resetLoadingState = useCallback(() => {
    setBridgeTxStatus('idle');
    setIsFusionLoading(false);
    setShowFusionScreen(false);
    setIsWaitingForWallet(false);
    setExecutionApprovalRequired(null);
    setExecutionCurrentStep('preparing');
    resetSwap();
    isSubmittingRef.current = false;
    if (activationPollingRef.current) clearInterval(activationPollingRef.current);
  }, [resetSwap, setBridgeTxStatus, setExecutionApprovalRequired, setExecutionCurrentStep]);

  const setSwapProgressStatus = useCallback(
    (status: 'approving' | 'signing') => {
      setBridgeTxStatus(status === 'signing' ? 'signing' : 'preparing');
      setExecutionCurrentStep(status);
      if (useSwapStore.getState().executionApprovalRequired === null) {
        setExecutionApprovalRequired(status === 'approving');
      }
    },
    [setBridgeTxStatus, setExecutionApprovalRequired, setExecutionCurrentStep]
  );

  const executeStellarSwap = async (checkAborted: () => void, quote: UnifiedQuote) => {
    if (!quote.data || !ammService || !stellarAddress) {
      setBridgeTxStatus('idle');
      return;
    }
    try {
      setExecutionApprovalRequired(false);
      setExecutionCurrentStep('preparing');
      setBridgeTxStatus('preparing');

      let tx: any = null;
      const isSoroswap = quote.data?.source === 'SOROSWAP';
      const isAquarius = quote.data?.source === 'AQUARIUS';
      let soroService: SoroswapService | null = null;
      let aquaService: AquariusService | null = null;

      if (isSoroswap) {
        soroService = new SoroswapService(ammService.horizonUrl, ammService.networkPassphrase);
        const assetIn = soroService.getContractId(selectedSellAsset || quote.data.fromAsset);
        const assetOut = soroService.getContractId(selectedBuyAsset || quote.data.toAsset);
        const prepared = await soroService.prepareSwap({
          assetIn,
          assetOut,
          amount: sellAmount,
          slippageBps: Math.round(userSlippageTolerance * 100),
          from: stellarAddress,
        });
        tx = { xdr: prepared.xdr, isSoroswap: true };
      } else if (isAquarius) {
        aquaService = new AquariusService(ammService.horizonUrl, ammService.networkPassphrase);
        tx = await aquaService.buildSwapTransaction(stellarAddress, quote.data, {
          slippageTolerance: userSlippageTolerance,
        });
      } else {
        tx = await ammService.buildSwapTransaction(stellarAddress, quote.data, {
          slippageTolerance: userSlippageTolerance,
        });
      }

      checkAborted();
      setExecutionCurrentStep('signing');
      setBridgeTxStatus('signing');
      setPendingTxFromChainId(fromChainId);
      const computedOutAmount = getCalculatedBuyAmount({
        actionType,
        isGasless,
        showFusionScreen,
        selectedBuyAsset,
        activeQuoteSource: quote.source,
        activeQuoteData: quote.data,
        isSameAssetSelected: false,
        feePayType,
      });
      const provider = getProvider(WalletType.STELLAR) as any;
      setIsWaitingForWallet(true);
      try {
        let hash: string;
        if (isSoroswap && soroService) {
          hash = await soroService.executeSoroswap(tx.xdr, provider, stellarAddress);
        } else if (isAquarius && aquaService) {
          hash = await aquaService.executeSwap(tx.xdr, provider, stellarAddress);
        } else {
          hash = await ammService.executeSwapWithWalletConnect(tx, provider);
        }

        if (hash) {
          try {
            await storeSwapOrder({
              txHash: hash,
              walletAddress: stellarAddress,
              provider: 'STELLAR',
              fromChain: isSoroswap ? 'SRB' : 'STR',
              toChain: isSoroswap ? 'SRB' : 'STR',
              fromToken: sellAssetSymbol,
              toToken: buyAssetSymbol,
              amountIn: sellAmount,
              amountOut: computedOutAmount || '0',
              txType: 'Swap',
            });
          } catch (err) {
            console.error('Failed to store stellar swap order on backend:', err);
          }
        }
        const wasTracked = hash ? trackDydxIntent(hash, computedOutAmount) : false;
        resetLoadingState();
        showToast({
          type: 'STELLAR',
          title: 'Swap Transaction Sent',
          message: `Swapping ${sellAmount} ${sellAssetSymbol} \u2192 ${buyAssetSymbol}`,
        });
        openModal({
          status: 'success',
          type: 'Swap',
          hash,
          isStellar: true,
        });
        if (wasTracked) {
          navigate(`/transactions?tab=recent&hash=${hash}`);
        }
      } finally {
        setIsWaitingForWallet(false);
      }
    } catch (err) {
      if ((err as any)?.name === 'AbortError') {
        resetLoadingState();
        return;
      }
      console.error('Stellar swap execution failed:', err);
      const errMsg = parseSwapError(err);
      if (errMsg === 'User cancelled the transaction') {
        resetLoadingState();
        return;
      }
      setBridgeErrorMsg(errMsg);
      setBridgeTxStatus('error');
      openModal({
        status: 'error',
        type: 'Swap',
        error: errMsg,
        isStellar: true,
      });
      showToast({
        type: 'STELLAR',
        title: 'Swap Failed',
        message: errMsg,
        dontSave: true,
      });
    }
  };

  const executeEvmSwap = async (checkAborted: () => void, quote: UnifiedQuote) => {
    if (quote.source !== 'EVM_SWAP' || !quote.data || !selectedSellAsset || !selectedBuyAsset) {
      setBridgeTxStatus('idle');
      return;
    }
    try {
      const onBeforeSign = () => {
        checkAborted();
        setBridgeTxStatus('signing');
        setIsWaitingForWallet(true);
      };
      const hash = await performSwap(
        quote.data,
        selectedSellAsset as any,
        selectedBuyAsset as any,
        sellAmount,
        userSlippageTolerance,
        onBeforeSign,
        setSwapProgressStatus
      );
      const computedOutAmount = getCalculatedBuyAmount({
        actionType,
        isGasless,
        showFusionScreen,
        selectedBuyAsset,
        activeQuoteSource: quote.source,
        activeQuoteData: quote.data,
        isSameAssetSelected: false,
        feePayType,
      });
      const wasTracked = hash ? trackDydxIntent(hash, computedOutAmount) : false;
      handleReset();
      showToast({
        type: 'EVM_SWAP',
        title: 'Swap Transaction Sent',
        message: `Swapping ${sellAmount} ${sellAssetSymbol} \u2192 ${buyAssetSymbol}`,
      });
      openModal({
        status: 'success',
        type: 'Swap',
        hash,
        explorerUrl:
          fromChainConfig?.blockExplorerUrl && hash
            ? `${fromChainConfig.blockExplorerUrl}/tx/${hash}`
            : undefined,
        networkName: fromChainConfig?.name,
        isStellar: false,
      });
      if (wasTracked) {
        navigate(`/transactions?tab=recent&hash=${hash}`);
      }
    } catch (err) {
      if ((err as any)?.name === 'AbortError') {
        resetLoadingState();
        return;
      }
      console.error('Swap execution failed:', err);
      const errMsg = parseSwapError(err);
      if (errMsg === 'User cancelled the transaction') {
        resetLoadingState();
        return;
      }
      setBridgeErrorMsg(errMsg);
      setBridgeTxStatus('error');
      openModal({
        status: 'error',
        type: 'Swap',
        error: errMsg,
        isStellar: false,
      });
      showToast({ type: 'EVM_SWAP', title: 'Swap Failed', message: errMsg, dontSave: true });
    } finally {
      setIsWaitingForWallet(false);
    }
  };

  const executeEvmNearIntentBridge = async (checkAborted: () => void, quote: UnifiedQuote) => {
    if (currentNetwork === 'testnet') {
      const errMsg = 'Cross-chain swaps via NEAR Intents are not supported on Testnet.';
      setBridgeErrorMsg(errMsg);
      setBridgeTxStatus('error');
      showToast({ type: 'BRIDGE', title: 'Bridge Unavailable', message: errMsg, dontSave: true });
      return;
    }

    if (!executeNearIntentDeposit) {
      setBridgeTxStatus('idle');
      return;
    }
    setExecutionApprovalRequired(false);
    setExecutionCurrentStep('preparing');
    setBridgeTxStatus('preparing');
    setPendingTxFromChainId(fromChainId);

    try {
      const {
        fetchNearIntentTokens,
        isStellarBlockchain,
        getNearIntentQuote,
        matchNearIntentToken,
        safeParseUnits,
      } = await import('../services/oneClickApi');
      const nearTokens = await fetchNearIntentTokens(currentNetwork);

      const nearSellAsset = matchNearIntentToken(
        nearTokens,
        sellAssetSymbol,
        (selectedSellAsset as any)?.address,
        fromChainId
      );

      if (!nearSellAsset) throw new Error('Could not resolve NEAR Intent asset for deposit');

      const nearBuyAsset = matchNearIntentToken(
        nearTokens,
        buyAssetSymbol,
        (selectedBuyAsset as any)?.address,
        toChainId
      );

      if (!nearBuyAsset) throw new Error('Could not resolve NEAR Intent destination asset');

      const isStellarOrigin = isStellarBlockchain(nearSellAsset.blockchain);
      const isStellarDest = nearBuyAsset ? isStellarBlockchain(nearBuyAsset.blockchain) : false;

      const recipient = isStellarDest ? stellarAddress : evmAddress;
      const refundTo = isStellarOrigin ? stellarAddress : evmAddress;

      if (!recipient || !refundTo) {
        throw new Error(
          isStellarDest
            ? 'Connect your Stellar wallet to receive this asset'
            : 'Connect your EVM wallet to receive this asset'
        );
      }

      const liveQuotePayload = {
        dry: false,
        depositMode: (isStellarOrigin ? 'MEMO' : 'SIMPLE') as 'MEMO' | 'SIMPLE',
        swapType: 'EXACT_INPUT' as const,
        slippageTolerance: userSlippageTolerance * 100,
        originAsset: nearSellAsset.assetId,
        depositType: 'ORIGIN_CHAIN',
        destinationAsset: nearBuyAsset.assetId,
        amount: safeParseUnits(sellAmount, nearSellAsset.decimals),
        recipient,
        recipientType: 'DESTINATION_CHAIN' as const,
        refundTo,
        refundType: 'ORIGIN_CHAIN',
        deadline: new Date(Date.now() + 900000).toISOString(), // 15 minutes
      };

      const liveQuoteRes = await getNearIntentQuote(liveQuotePayload, currentNetwork);
      const liveQuote = liveQuoteRes.quote;

      if (!liveQuote?.depositAddress) {
        throw new Error('Could not get a deposit address for this transaction. Please retry.');
      }

      // Check slippage against the quote the user actually saw (quote snapshot, not live state)
      let shownAmountOutStr =
        (quote.data as any)?.amountOutFormatted || (quote.data as any)?.amountOut || '0';
      if (
        (quote.data as any)?.amountOut &&
        !(quote.data as any)?.amountOutFormatted &&
        nearBuyAsset?.decimals
      ) {
        try {
          shownAmountOutStr = ethers.formatUnits(
            (quote.data as any).amountOut,
            nearBuyAsset.decimals
          );
        } catch {
          // ignore parsing errors
        }
      }

      let liveAmountOutStr = liveQuote.amountOutFormatted || liveQuote.amountOut || '0';
      if (liveQuote.amountOut && !liveQuote.amountOutFormatted && nearBuyAsset?.decimals) {
        try {
          liveAmountOutStr = ethers.formatUnits(liveQuote.amountOut, nearBuyAsset.decimals);
        } catch {
          // ignore parsing errors
        }
      }

      const shownAmountOut = parseFloat(shownAmountOutStr);
      const liveAmountOut = parseFloat(liveAmountOutStr);
      const slippageThreshold = 1 - userSlippageTolerance / 100;

      if (shownAmountOut > 0 && liveAmountOut / shownAmountOut < slippageThreshold) {
        throw new Error(
          `Price moved too much: expected ~${shownAmountOut}, live quote is ${liveAmountOut}. ` +
            `Please review and confirm again.`
        );
      }

      if (isStellar(toChainId) && isStellarAccountActive === false) {
        // Hard guard: reject if the live quote doesn't give enough XLM to activate the account
        const MIN_ACTIVATION_XLM = 4;
        if (liveAmountOut < MIN_ACTIVATION_XLM) {
          throw new Error(
            `Minimum 4 XLM required for wallet activation. You need at least ${MIN_ACTIVATION_XLM} XLM but this swap only gives ${liveAmountOut.toFixed(4)} XLM. Please increase your input amount.`
          );
        }
      }

      checkAborted();
      setExecutionCurrentStep('signing');
      setBridgeTxStatus('signing');
      setIsWaitingForWallet(true);

      const hash = await executeNearIntentDeposit(nearSellAsset, sellAmount, liveQuote);
      setIsWaitingForWallet(false);
      checkAborted();

      if (!isStellarOrigin && evmAddress && hash && hash.startsWith('0x')) {
        const { ethers } = await import('ethers');
        const evmProvider = getProvider(WalletType.EVM);
        if (evmProvider) {
          const provider = new ethers.BrowserProvider(evmProvider);
          // 120-second timeout prevents indefinite hang on congested networks / re-orgs
          const receipt = await provider.waitForTransaction(hash, 1, 120_000);
          if (receipt && receipt.status === 0) {
            throw new Error('Transaction reverted on-chain.');
          }
        }
      }

      const computedOutAmount = liveQuote.amountOutFormatted || liveQuote.amountOut;
      const wasTracked = hash ? trackDydxIntent(hash, computedOutAmount) : false;

      if (hash) {
        storeSwapOrder({
          txHash: liveQuote?.depositAddress || hash,
          walletAddress: evmAddress || stellarAddress,
          provider: 'NEARINTENT',
          memo: isStellarOrigin ? liveQuote.depositMemo : undefined,
          fromChain: getChainById(fromChainId)?.symbol || String(fromChainId),
          fromToken: sellAssetSymbol,
          toChain: getChainById(toChainId)?.symbol || String(toChainId),
          toToken: buyAssetSymbol,
          amountIn: sellAmount,
          amountOut: computedOutAmount,
          txType: 'Bridge',
        }).catch(err => {
          console.error('Failed to store near intent bridge order on backend:', err);
        });
      }

      if (isStellar(toChainId) && isStellarAccountActive === false) {
        useActivationStore.getState().setPendingActivation({
          quoteHash: hash || '',
          depositAddress: liveQuote.depositAddress,
          originalDestAsset: {
            symbol: buyAssetSymbol,
            address: (selectedBuyAsset as any)?.address || '',
          },
          status: 'pending_bridge',
          startedAt: Date.now(),
        });
        handleReset();
        return;
      }

      handleReset();
      showToast({
        type: 'BRIDGE',
        title: 'Bridge Initiated',
        message: `Transferring ${sellAmount} ${sellAssetSymbol} to ${buyAssetSymbol} via NEAR Intents`,
      });
      openModal({
        status: 'success',
        type: 'Bridge',
        hash,
        explorerUrl:
          fromChainConfig?.blockExplorerUrl && hash
            ? `${fromChainConfig.blockExplorerUrl}/tx/${hash}`
            : undefined,
        networkName: fromChainConfig?.name,
        isStellar: isStellar(fromChainId),
      });
      if (wasTracked && hash) {
        navigate(`/transactions?tab=recent&hash=${hash}`);
      }
    } catch (err: any) {
      if ((err as any)?.name === 'AbortError') {
        resetLoadingState();
        return;
      }
      console.error('NEAR Intents swap failed:', err);
      const errMsg = parseSwapError(err);
      setBridgeErrorMsg(errMsg);
      setBridgeTxStatus('error');
      openModal({
        status: 'error',
        type: 'Bridge',
        error: errMsg,
        isStellar: isStellar(fromChainId),
      });
      showToast({ type: 'BRIDGE', title: 'Bridge Failed', message: errMsg, dontSave: true });
    } finally {
      setIsWaitingForWallet(false);
    }
  };

  const handleUnifiedSwap = useCallback(async () => {
    if (!sellAmount) return;
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    swapAbortRef.current?.abort();
    const abortCtrl = new AbortController();
    swapAbortRef.current = abortCtrl;
    const { signal } = abortCtrl;
    const checkAborted = () => {
      if (signal.aborted) throw new DOMException('Swap aborted', 'AbortError');
    };

    // Snapshot the quote BEFORE any await. If the 30-second refresh timer fires
    // mid-execution and overwrites React state, this swap continues with the
    // exact quote data the user confirmed rather than a stale/updated version.
    const quoteSnapshot = currentQuote;

    const executeSwapFlow = async () => {
      if (isGasless && !isStellar(fromChainId) && !isStellar(toChainId)) {
        if (!selectedSellAsset || !selectedBuyAsset) {
          setBridgeTxStatus('idle');
          return;
        }
        if (quoteSnapshot.source === 'FUSION_PLUS' && quoteSnapshot.data && !quoteSnapshot.error) {
          setShowFusionScreen(true);
          setBridgeTxStatus('idle');
          return;
        }
        setIsFusionLoading(true);
        try {
          const { safeParseUnits } = await import('../services/oneClickApi');
          const { AGGREGATOR_NATIVE_ADDRESS } = await import('../constants/swap.constants');

          const normalizedTokenIn = (selectedSellAsset as any).isNative
            ? AGGREGATOR_NATIVE_ADDRESS.toLowerCase()
            : (selectedSellAsset as any).address;
          const normalizedTokenOut = (selectedBuyAsset as any).isNative
            ? AGGREGATOR_NATIVE_ADDRESS.toLowerCase()
            : (selectedBuyAsset as any).address;

          const sellDecimals = (selectedSellAsset as any)?.decimals ?? 18;
          const parsedAmount = safeParseUnits(sellAmount, sellDecimals);

          const fQuote = await get1InchFusionQuote(
            fromChainId,
            {
              tokenIn: normalizedTokenIn,
              tokenOut: normalizedTokenOut,
              amount: parsedAmount,
              walletAddress: evmAddress || '0x0000000000000000000000000000000000000000',
            },
            toChainId,
            abortCtrl.signal
          );

          setCurrentQuote({
            source: 'FUSION_PLUS',
            data: fQuote,
            error: null,
            loading: false,
          });

          setShowFusionScreen(true);
          setBridgeTxStatus('idle');
        } catch (err) {
          setBridgeErrorMsg(parseSwapError(err));
          resetLoadingState();
        } finally {
          setIsFusionLoading(false);
        }
        return;
      }

      const isBuyClassic =
        selectedBuyAsset &&
        !(selectedBuyAsset as any).isNative &&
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
            (selectedBuyAsset as any).issuer?.startsWith('G')) ||
          (typeof quoteSnapshot.data?.toAsset?.getIssuer === 'function' &&
            quoteSnapshot.data.toAsset.getIssuer()?.startsWith('G'))
        );

      const isSoroswap = quoteSnapshot.data?.source === 'SOROSWAP';
      const isAquarius = quoteSnapshot.data?.source === 'AQUARIUS';

      const isSettingTrustline =
        isStellar(toChainId) &&
        isStellarAccountActive !== false &&
        isBuyClassic &&
        !(selectedBuyAsset as any).hasTrustline &&
        (isSoroswap || isAquarius || !isStellar(fromChainId));

      if (isSettingTrustline) {
        setExecutionCurrentStep('setting_trustline');
        setBridgeTxStatus('preparing');
        setIsWaitingForWallet(true);
        try {
          const stellarConfig = getStellarConfig(currentNetwork);
          const server = new Horizon.Server(stellarConfig.horizonUrl);
          const stellarProvider = getProvider(WalletType.STELLAR);
          const buyAssetIssuer =
            (selectedBuyAsset as any)?.issuer ||
            (typeof (selectedBuyAsset as any)?.asset?.getIssuer === 'function'
              ? (selectedBuyAsset as any).asset.getIssuer()
              : undefined) ||
            ((selectedBuyAsset as any)?.address?.startsWith('G')
              ? (selectedBuyAsset as any).address
              : undefined) ||
            (typeof quoteSnapshot.data?.toAsset?.getIssuer === 'function'
              ? quoteSnapshot.data.toAsset.getIssuer()
              : undefined);

          if (!buyAssetIssuer) {
            throw new Error('Missing issuer for Stellar asset trustline.');
          }

          const rawCode = (
            selectedBuyAsset?.symbol ||
            (typeof (selectedBuyAsset as any)?.asset?.getCode === 'function'
              ? (selectedBuyAsset as any).asset.getCode()
              : '') ||
            buyAssetSymbol ||
            ''
          ).split(/[:-]/)[0];

          const xdr = await buildTrustlineTransaction({
            server,
            stellarAddress,
            assetCode: rawCode,
            assetIssuer: buyAssetIssuer,
            currentNetwork,
          });

          const networkPassphrase = stellarConfig.networkPassphrase || '';
          const trustlineResult = await signAndSubmitTrustline(
            xdr,
            stellarConfig.network === 'PUBLIC' ? 'mainnet' : 'testnet',
            networkPassphrase,
            stellarProvider
          );

          if (!trustlineResult.success)
            throw new Error(trustlineResult.error || 'Failed to set up trustline.');
          setIsWaitingForWallet(false);

          try {
            AmmSwapService.clearAccountCache();
            StellarBaseService.clearAccountCache();
          } catch (e) {
            console.error(e);
          }
          window.dispatchEvent(new Event('stellar-trustline-added'));
          window.dispatchEvent(new Event('stellar-balance-changed'));

          const shouldAutoSwap = actionType === 'SWAP' && isStellar(fromChainId);
          showToast({
            type: 'STELLAR',
            title: 'Trustline Added',
            message: shouldAutoSwap
              ? `Trustline created for ${rawCode}. Proceeding with your swap...`
              : `Trustline created for ${rawCode}. You can now execute your swap!`,
          });

          if (!shouldAutoSwap) {
            resetLoadingState();
            openModal({
              status: 'success',
              type: 'Trustline',
              hash: trustlineResult.transactionHash,
              isStellar: true,
            });
            return;
          }
        } catch (err: any) {
          setIsWaitingForWallet(false);
          if ((err as any)?.name === 'AbortError') throw err;
          throw new Error(`Trustline setup failed: ${err.message}`);
        }
      }

      if (!isGasless && !isStellar(fromChainId) && evmAddress) {
        try {
          const chainConfig = getEVMNetworkConfig(fromChainId);
          const nativeSymbol = chainConfig.nativeCurrency.symbol;
          const storeAssets = usePortfolioStore.getState().assets;
          const nativeAsset = storeAssets.find(
            (a: any) => String(a.chainId) === String(fromChainId) && a.isNative
          );
          const nativeBalance = parseFloat(nativeAsset?.balance?.toString() || '0');

          if (nativeBalance <= 0) {
            const errMsg = `Insufficient ${nativeSymbol} to pay gas. Please top up and try again.`;
            setBridgeErrorMsg(errMsg);
            setBridgeTxStatus('error');
            showToast({
              type: 'EVM_SWAP',
              title: 'Insufficient Gas',
              message: errMsg,
              dontSave: true,
            });
            resetLoadingState();
            return;
          }
        } catch (gasErr: any) {
          void gasErr;
        }
      }

      if (actionType === 'SWAP') {
        if (!quoteSnapshot.data) {
          setBridgeTxStatus('idle');
          return;
        }
        if (isStellar(fromChainId)) {
          await executeStellarSwap(checkAborted, quoteSnapshot);
        } else {
          await executeEvmSwap(checkAborted, quoteSnapshot);
        }
      } else {
        if (isStellar(fromChainId) && !stellarAddress) {
          setBridgeTxStatus('idle');
          return;
        }
        if (isStellar(toChainId) && !stellarAddress) {
          setBridgeTxStatus('idle');
          return;
        }
        if (!isStellar(fromChainId) && !evmAddress) {
          setBridgeTxStatus('idle');
          return;
        }
        if (!quoteSnapshot.data) {
          setBridgeTxStatus('idle');
          return;
        }

        try {
          if (quoteSnapshot.source === 'NEAR_INTENT' && quoteSnapshot.data) {
            await executeEvmNearIntentBridge(checkAborted, quoteSnapshot);
          } else if (quoteSnapshot.source === 'FUSION_PLUS' && quoteSnapshot.data) {
            setShowFusionScreen(true);
            setBridgeTxStatus('idle');
            return;
          }
        } catch (err: any) {
          if ((err as any)?.name === 'AbortError') {
            resetLoadingState();
            return;
          }
          console.error('Bridge failed:', err);
          const errMsg = parseSwapError(err);
          setBridgeErrorMsg(errMsg);
          setBridgeTxStatus('error');
          openModal({
            status: 'error',
            type: 'Bridge',
            error: errMsg,
            isStellar: isStellar(fromChainId),
          });
          showToast({
            type: 'BRIDGE',
            title: 'Transaction Failed',
            message: errMsg,
            dontSave: true,
          });
        }
      }
    };

    try {
      setBridgeErrorMsg(null);
      resetSwap();
      setBridgeTxStatus('preparing');
      await executeSwapFlow();
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        resetLoadingState();
        return;
      }
      console.error('Execution failed:', err);
      const errMsg = parseSwapError(err);
      setBridgeErrorMsg(errMsg);
      setBridgeTxStatus('error');
      openModal({
        status: 'error',
        type: actionType === 'SWAP' ? 'Swap' : 'Bridge',
        error: errMsg,
        isStellar: isStellar(fromChainId),
      });
      showToast({
        type: actionType === 'SWAP' ? 'EVM_SWAP' : 'BRIDGE',
        title: 'Transaction Failed',
        message: errMsg,
        dontSave: true,
      });
    } finally {
      isSubmittingRef.current = false;
    }
  }, [
    sellAmount,
    isGasless,
    fromChainId,
    toChainId,
    selectedSellAsset,
    selectedBuyAsset,
    actionType,
    stellarAddress,
    evmAddress,
    currentQuote,
    setCurrentQuote,
    ammService,
    getProvider,
    performSwap,
    performFusionSwap,

    handleReset,
    resetSwap,
    resetInputs,
    setSellAmount,
    executeNearIntentDeposit,
  ]);

  return {
    isFusionLoading,
    setIsFusionLoading,
    isWaitingForWallet,
    setIsWaitingForWallet,
    showFusionScreen,
    setShowFusionScreen,
    isSubmittingRef,
    swapAbortRef,
    resetLoadingState,
    setSwapProgressStatus,
    handleUnifiedSwap,
    executionApprovalRequired,
    executionCurrentStep,
  };
}
