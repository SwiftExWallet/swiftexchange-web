import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ArrowUpDown,
  ChevronDown,
  Fuel,
  RefreshCw,
  Settings,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { ethers } from 'ethers';

import { Tooltip } from '../../../../../components/common/Tooltip';
import PageLayout from '../../../../../components/layout/PageLayout';
import { GasStationInfoModal, GaslessSwapModal, useGaslessSwap } from '../../../../../gasless';
import { GASLESS_CONFIG } from '../../../../../gasless/config';
import { Pimlico7702Provider } from '../../../../../gasless/pimlico';
import { useNotificationStore } from '../../../../../store/notificationStore';
import { useSwapStore } from '../../../../../store/swapStore';
import { useTransactionModalStore } from '../../../../../store/transactionModalStore';
import { rejectPendingWCRequest } from '../../../../../utils/walletConnectUtils';
import { ActionGuard } from '../../../../commonfeature/components/ActionGuard';
import TransactionButton from '../../../../commonfeature/components/TransactionButton';
import { useAssetSelectorModal } from '../../../../commonfeature/components/useAssetSelectorModal';
import { AttestationModal } from '../../../../rwa/components/AttestationModal';
import { OrderProgressModal } from '../../../../rwa/components/OrderProgressModal';
import { findEvmRwaAsset } from '../../../../rwa/data/assets';
import { useRwaSwapIntegration } from '../../../../rwa/hooks/useRwaSwapIntegration';
import { payOptionsFor } from '../../../../rwa/utils/tradeRules';
import { StellarActivationBanner } from '../../../../walletconnect/components/StellarActivationBanner';
import { getStellarConfig } from '../../../../walletconnect/config/chains';
import { WalletType } from '../../../../walletconnect/constants/Wallet';
import { useStellarAccountStatus } from '../../../../walletconnect/hooks/useStellarAccountStatus';
import { useWalletConnect } from '../../../../walletconnect/hooks/useWalletConnect';
import { useGlobalTxStore } from '../../../../walletconnect/store/globalTxStore';
import { usePortfolioStore } from '../../../../walletconnect/store/portfolioStore';
import { useWalletStore } from '../../../../walletconnect/store/walletConnectStore';
import { portfolioUtils } from '../../../../walletconnect/utils/portfolioUtils';
import { getTokensForChain } from '../../../service/tokenListService';
import {
  getAssetsForChain,
  getChainById,
  getGlobalAssetMetadata,
  isEvmChain,
  normalizeTokenForDisplay,
} from '../../../utils/Chainregistry';
import { switchOrAddChain } from '../../../utils/evmChainUtils';
import { useAmmService } from '../hooks/useAmmService';
import { useEvmSwap } from '../hooks/useEvmSwap';
import { useNearIntentCrossChain } from '../hooks/useNearIntentCrossChain';
import { useStellarAssets } from '../hooks/useStellarAssets';
import { useSwapAssetDefaults } from '../hooks/useSwapAssetDefaults';
import { useSwapError } from '../hooks/useSwapError';
import { useSwapExecution } from '../hooks/useSwapExecution';
import { useSwapQuote } from '../hooks/useSwapQuote';
import { useSwapValidation } from '../hooks/useSwapValidation';
import { getSwapQuote, prepareSwapTransaction } from '../services/evmSwapService';
import type { FusionQuote } from '../types/swap.types';
import { calculateMaxSwapAmount, toPlainString } from '../utils/swapAmountUtils';
import { isSameAsset, isStellar, matchesAddress } from '../utils/swapAssetUtils';
import { parseSwapError } from '../utils/swapErrorHandler';
import { ActivationModal } from './ActivationModal';
import CctpBridgeComponent from './CctpBridgeComponent';
import FusionQuoteScreen from './FusionQuoteScreen';
import { QuoteCountdownBadge, SwapMiddleProgressRing } from './QuoteRefreshTimer';
import SlippageSettingsModal from './SlippageSettingsModal';
import { SwapExecutionScreen } from './SwapExecutionScreen';

interface SwapAssetsProps {
  onClose?: () => void;
}

const SwapAssets: React.FC<SwapAssetsProps> = ({ onClose }) => {
  const { t } = useTranslation('trading');
  const navigate = useNavigate();
  const { connectedWallets, getProvider } = useWalletConnect();
  const showToast = useNotificationStore(s => s.showToast);

  const evmWallet = connectedWallets[WalletType.EVM];
  const stellarWallet = connectedWallets[WalletType.STELLAR];
  const isConnected = !!evmWallet || !!stellarWallet;
  const evmAddress = evmWallet?.address || '';
  const stellarAddress = stellarWallet?.address || '';
  const currentChainId = evmWallet?.chainId || null;
  const currentNetwork = useWalletStore((state: any) => state.network) as 'mainnet' | 'testnet';

  const fromChainId = useSwapStore(s => s.fromChainId);
  const setFromChainId = useSwapStore(s => s.setFromChainId);
  const toChainId = useSwapStore(s => s.toChainId);
  const setToChainId = useSwapStore(s => s.setToChainId);
  const sellAssetSymbol = useSwapStore(s => s.sellAssetSymbol);
  const setSellAssetSymbol = useSwapStore(s => s.setSellAssetSymbol);
  const sellAssetAddress = useSwapStore(s => s.sellAssetAddress);
  const setSellAssetAddress = useSwapStore(s => s.setSellAssetAddress);
  const buyAssetSymbol = useSwapStore(s => s.buyAssetSymbol);
  const setBuyAssetSymbol = useSwapStore(s => s.setBuyAssetSymbol);
  const buyAssetAddress = useSwapStore(s => s.buyAssetAddress);
  const setBuyAssetAddress = useSwapStore(s => s.setBuyAssetAddress);
  const sellAmount = useSwapStore(s => s.sellAmount);
  const setSellAmount = useSwapStore(s => s.setSellAmount);
  const isGasless = useSwapStore(s => s.isGasless);
  const setIsGasless = useSwapStore(s => s.setIsGasless);
  const userSlippageTolerance = useSwapStore(s => s.userSlippageTolerance);
  const setUserSlippageTolerance = useSwapStore(s => s.setUserSlippageTolerance);
  const isDynamicSlippage = useSwapStore(s => s.isDynamicSlippage);
  const feePayType = useSwapStore(s => s.feePayType);
  const setFeePayType = useSwapStore(s => s.setFeePayType);
  const resetInputs = useSwapStore(s => s.resetInputs);

  const ammService = useAmmService(fromChainId, toChainId, currentNetwork);
  const gasless = useGaslessSwap();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [trustlineRefreshNonce, setTrustlineRefreshNonce] = useState(0);

  useEffect(() => {
    const handleRefresh = () => setTrustlineRefreshNonce(prev => prev + 1);
    window.addEventListener('stellar-trustline-added', handleRefresh);
    window.addEventListener('stellar-balance-changed', handleRefresh);
    return () => {
      window.removeEventListener('stellar-trustline-added', handleRefresh);
      window.removeEventListener('stellar-balance-changed', handleRefresh);
    };
  }, []);

  const [crossChainWarning, setCrossChainWarning] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [showStellarRoutes, setShowStellarRoutes] = useState(false);
  const [gaslessRoute, setGaslessRoute] = useState<'fusion' | 'pimlico_uniswap'>(() =>
    GASLESS_CONFIG.sameChainDefaultRoute === 'fusion' ? 'fusion' : 'pimlico_uniswap'
  );
  const [gasStationEstimate, setGasStationEstimate] = useState<{
    gasTokenSymbol: string;
    gasTokenAddress: string;
    gasTokenDecimals: number;
    baseGasFeeFormatted: string;
    surchargeFormatted: string;
    totalGasFeeFormatted: string;
    totalGasFeeRaw: string;
    surchargePercent: number;
    paidInBuyToken: boolean;
    paidInSellToken: boolean;
  } | null>(null);
  const [isGasStationEstimating, setIsGasStationEstimating] = useState(false);
  const [isGasStationInfoOpen, setIsGasStationInfoOpen] = useState(false);
  const [swapTab, setSwapTab] = useState<'swap' | 'cctp'>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('tab') === 'cctp') return 'cctp';
    }
    return 'swap';
  });
  const [maxGasNotice, setMaxGasNotice] = useState<string | null>(null);

  const rwa = useRwaSwapIntegration({
    fromChainId,
    toChainId,
    sellAddress: sellAssetAddress,
    buyAddress: buyAssetAddress,
    sellAmount,
    evmAddress,
    getProvider: () => getProvider(WalletType.EVM),
  });

  const actionType = useMemo(
    () =>
      fromChainId === toChainId || (isStellar(fromChainId) && isStellar(toChainId))
        ? 'SWAP'
        : 'BRIDGE',
    [fromChainId, toChainId]
  );

  const requiredWallets = useMemo(() => {
    const wallets = new Set<WalletType>();
    if (isStellar(fromChainId)) wallets.add(WalletType.STELLAR);
    else wallets.add(WalletType.EVM);

    if (actionType === 'BRIDGE') {
      if (isStellar(toChainId)) wallets.add(WalletType.STELLAR);
      else wallets.add(WalletType.EVM);
    }
    return Array.from(wallets);
  }, [actionType, fromChainId, toChainId]);

  const missingWallets = useMemo(() => {
    return requiredWallets.filter(type => !connectedWallets[type]);
  }, [requiredWallets, connectedWallets]);

  const isSellWalletConnected = useMemo(() => {
    if (isStellar(fromChainId)) return !!stellarAddress;
    return !!evmAddress;
  }, [fromChainId, stellarAddress, evmAddress]);

  const { openAssetSelector } = useAssetSelectorModal();
  const inputRef = useRef<HTMLInputElement>(null);

  const {
    txHash: swapTxHash,
    assets: swapAssets,
    error: swapError,
    isFetchingAssets: isFetchingSwapAssets,
    quoteLoading: swapQuoteLoading,
    fetchTokenList,
    updateTokenBalances,
    performSwap,
    performFusionSwap,
    reset: resetSwap,
  } = useEvmSwap({
    chainId: fromChainId,
    senderAddress: evmAddress,
    getProvider,
  });

  const { isChainSwitching, setIsChainSwitching } = useSwapAssetDefaults({
    connectedWallets,
    currentChainId: currentChainId !== null ? Number(currentChainId) : null,
    currentNetwork,
    isConnected,
    getProvider,
  });

  const { isActive: isStellarAccountActive } = useStellarAccountStatus(stellarAddress);

  useEffect(() => {
    if (isStellar(toChainId) && isStellarAccountActive === false && buyAssetSymbol !== 'XLM') {
      setBuyAssetSymbol('XLM');
      setBuyAssetAddress('native');
    }
  }, [toChainId, isStellarAccountActive, buyAssetSymbol, setBuyAssetSymbol, setBuyAssetAddress]);

  const bridgeTxStatus = useSwapStore(s => s.pendingTxStatus);
  const bridgeErrorMsg = useSwapStore(s => s.pendingTxErrorMsg);
  const setBridgeTxStatus = useSwapStore(s => s.setPendingTxStatus);
  const setBridgeErrorMsg = useSwapStore(s => s.setPendingTxErrorMsg);
  const clearPendingTx = useSwapStore(s => s.clearPendingTx);

  const fromChainConfig = getChainById(fromChainId);
  const toChainConfig = getChainById(toChainId);

  // AmmSwapService lifecycle is managed by useAmmService above.

  // useStellarAssets must be declared before the selectedSellAsset/selectedBuyAsset
  // useMemos below — both reference stellarAssets for Stellar chain matching.
  const { stellarAssets, isFetchingStellarAssets } = useStellarAssets({
    fromChainId,
    toChainId,
    ammService,
    stellarAddress,
    sellAssetSymbol,
    sellAssetAddress,
    buyAssetSymbol,
    buyAssetAddress,
    actionType,
    isStellarAccountActive,
    bridgeTxStatus,
    trustlineRefreshNonce,
    setSellAssetSymbol,
    setSellAssetAddress,
    setBuyAssetSymbol,
    setBuyAssetAddress,
  });

  const selectedSellAsset = useMemo(() => {
    if (isStellar(fromChainId)) {
      const stellarMatch = sellAssetAddress
        ? stellarAssets.find((a: any) => matchesAddress(a, sellAssetAddress))
        : stellarAssets.find((a: any) => a.symbol === sellAssetSymbol);
      if (stellarMatch) return stellarMatch;
      const chainAssets = getAssetsForChain(fromChainId);
      const chainAsset = sellAssetAddress
        ? chainAssets.find((a: any) => matchesAddress(a, sellAssetAddress))
        : chainAssets.find((a: any) => a.symbol === sellAssetSymbol);
      if (chainAsset) {
        return {
          id: `stellar-${fromChainId}-${chainAsset.symbol}-${chainAsset.address || ''}`,
          symbol: chainAsset.symbol,
          name: chainAsset.name || chainAsset.symbol,
          logoURI: chainAsset.logoURI || getGlobalAssetMetadata(chainAsset.symbol)?.logoURI,
          balance: '0',
          decimals: chainAsset.decimals || 7,
          isNative: chainAsset.isNative,
          chainId: fromChainId,
          address: chainAsset.address,
          contract: (chainAsset as any).contract,
          issuer: (chainAsset as any).issuer,
        };
      }
      if (sellAssetSymbol) {
        return {
          id: `stellar-${fromChainId}-${sellAssetSymbol}`,
          symbol: sellAssetSymbol,
          name: sellAssetSymbol,
          logoURI: getGlobalAssetMetadata(sellAssetSymbol)?.logoURI,
          balance: '0',
          decimals: 7,
          isNative: sellAssetSymbol === 'XLM',
          chainId: fromChainId,
          address: sellAssetAddress || 'native',
        };
      }
      return undefined;
    }

    if (sellAssetAddress) {
      const match = swapAssets.find((a: any) => matchesAddress(a, sellAssetAddress));
      if (match) return match;
    }
    const symbolMatch = swapAssets.find((a: any) => a.symbol === sellAssetSymbol);
    if (symbolMatch) return symbolMatch;

    const chainAssets = getAssetsForChain(fromChainId);
    const chainAsset = chainAssets.find((a: any) =>
      sellAssetAddress
        ? matchesAddress(a, sellAssetAddress) || a.symbol === sellAssetSymbol
        : a.symbol === sellAssetSymbol
    );
    if (chainAsset) return chainAsset;

    const destTokens = getTokensForChain(fromChainId);
    const tokenMatch = destTokens.find((t: any) =>
      sellAssetAddress
        ? matchesAddress(t, sellAssetAddress) || t.symbol === sellAssetSymbol
        : t.symbol === sellAssetSymbol
    );
    if (tokenMatch) return tokenMatch;

    if (sellAssetSymbol) {
      const chainConfig = getChainById(fromChainId);
      const nativeSymbol = (
        chainConfig?.nativeCurrency?.symbol ||
        (chainConfig as any)?.symbol ||
        ''
      )?.toUpperCase();
      const isNativeCurrency = Boolean(
        nativeSymbol && nativeSymbol === sellAssetSymbol.toUpperCase()
      );

      const isExplicitlyNative =
        sellAssetAddress &&
        (sellAssetAddress.toLowerCase() === 'native' ||
          sellAssetAddress.toLowerCase() === '0x0000000000000000000000000000000000000000' ||
          sellAssetAddress.toLowerCase() === '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee');

      const isNative = isExplicitlyNative || (isNativeCurrency && !sellAssetAddress);

      const rwaFallback = findEvmRwaAsset(fromChainId, sellAssetAddress);
      if (rwaFallback) {
        const storeMatch = usePortfolioStore
          .getState()
          .assets.find(
            a =>
              String(a.chainId) === String(fromChainId) &&
              matchesAddress(a, rwaFallback.address || sellAssetAddress)
          );
        return {
          id: `rwa-${rwaFallback.id}`,
          symbol: rwaFallback.symbol,
          name: rwaFallback.name,
          logoURI: rwaFallback.logo || undefined,
          balance:
            storeMatch && storeMatch.balance !== null && storeMatch.balance !== undefined
              ? toPlainString(storeMatch.balance)
              : '0',
          decimals: rwaFallback.decimals,
          isNative: false,
          address: rwaFallback.address || '',
          chainId: rwaFallback.chainId || Number(fromChainId),
        };
      }

      const knownTokenAddr =
        chainConfig?.tokens?.[sellAssetSymbol.toUpperCase()] ||
        chainConfig?.tokens?.[sellAssetSymbol] ||
        chainAssets.find((a: any) => a.symbol.toUpperCase() === sellAssetSymbol.toUpperCase())
          ?.address;

      const resolvedAddress = isNative
        ? '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'
        : sellAssetAddress && !isExplicitlyNative
          ? sellAssetAddress
          : knownTokenAddr || '';

      const isStable = ['USDC', 'USDT'].includes(sellAssetSymbol.toUpperCase());
      const decimals = isNative ? (chainConfig?.nativeCurrency?.decimals ?? 18) : isStable ? 6 : 18;

      return {
        id: `evm-${fromChainId}-${sellAssetSymbol}`,
        symbol: sellAssetSymbol,
        name: sellAssetSymbol,
        logoURI: getGlobalAssetMetadata(sellAssetSymbol)?.logoURI,
        balance: '0',
        decimals,
        isNative,
        address: resolvedAddress,
        chainId: Number(fromChainId) || fromChainId,
      };
    }
    return undefined;
  }, [swapAssets, sellAssetSymbol, sellAssetAddress, stellarAssets, fromChainId]);

  const selectedBuyAsset = useMemo(() => {
    if (isStellar(toChainId)) {
      const stellarMatch = buyAssetAddress
        ? stellarAssets.find((a: any) => matchesAddress(a, buyAssetAddress))
        : stellarAssets.find((a: any) => a.symbol === buyAssetSymbol);
      if (stellarMatch) return stellarMatch;
      const chainAssets = getAssetsForChain(toChainId);
      const chainAsset = buyAssetAddress
        ? chainAssets.find((a: any) => matchesAddress(a, buyAssetAddress))
        : chainAssets.find((a: any) => a.symbol === buyAssetSymbol);
      if (chainAsset) {
        return {
          id: `stellar-${toChainId}-${chainAsset.symbol}-${chainAsset.address || ''}`,
          symbol: chainAsset.symbol,
          name: chainAsset.name || chainAsset.symbol,
          logoURI: chainAsset.logoURI || getGlobalAssetMetadata(chainAsset.symbol)?.logoURI,
          balance: '0',
          decimals: chainAsset.decimals || 7,
          isNative: chainAsset.isNative,
          chainId: toChainId,
          address: chainAsset.address,
          contract: (chainAsset as any).contract,
          issuer: (chainAsset as any).issuer,
        };
      }
      if (buyAssetSymbol) {
        const isXlm = buyAssetSymbol.toUpperCase() === 'XLM';
        const chainConfig = getChainById(toChainId);
        const knownAddr = chainConfig?.tokens?.[buyAssetSymbol.toUpperCase()] || '';

        const resolvedAddress = isXlm
          ? 'native'
          : buyAssetAddress && buyAssetAddress !== 'native'
            ? buyAssetAddress
            : knownAddr;

        return {
          id: `stellar-${toChainId}-${buyAssetSymbol}`,
          symbol: buyAssetSymbol,
          name: buyAssetSymbol,
          logoURI: getGlobalAssetMetadata(buyAssetSymbol)?.logoURI,
          balance: '0',
          decimals: 7,
          isNative: isXlm,
          chainId: toChainId,
          address: resolvedAddress,
        };
      }
      return undefined;
    }

    const destTokens = getTokensForChain(toChainId);
    if (buyAssetAddress) {
      const match = destTokens.find((t: any) => matchesAddress(t, buyAssetAddress));
      if (match) return match;
    }
    const symbolMatch = destTokens.find((t: any) => t.symbol === buyAssetSymbol);
    if (symbolMatch) return symbolMatch;

    if (String(toChainId) === String(fromChainId)) {
      if (buyAssetAddress) {
        const match = swapAssets.find((a: any) => matchesAddress(a, buyAssetAddress));
        if (match) return match;
      }
      const swapSymbolMatch = swapAssets.find((a: any) => a.symbol === buyAssetSymbol);
      if (swapSymbolMatch) return swapSymbolMatch;
    }

    const chainAssets = getAssetsForChain(toChainId);
    const chainAsset = chainAssets.find((a: any) =>
      buyAssetAddress
        ? matchesAddress(a, buyAssetAddress) || a.symbol === buyAssetSymbol
        : a.symbol === buyAssetSymbol
    );
    if (chainAsset) return chainAsset;

    if (buyAssetSymbol) {
      const rwaFallback = findEvmRwaAsset(toChainId, buyAssetAddress);
      if (rwaFallback) {
        const storeMatch = usePortfolioStore
          .getState()
          .assets.find(
            a =>
              String(a.chainId) === String(toChainId) &&
              matchesAddress(a, rwaFallback.address || buyAssetAddress)
          );
        return {
          id: `rwa-${rwaFallback.id}`,
          symbol: rwaFallback.symbol,
          name: rwaFallback.name,
          logoURI: rwaFallback.logo || undefined,
          balance:
            storeMatch && storeMatch.balance !== null && storeMatch.balance !== undefined
              ? toPlainString(storeMatch.balance)
              : '0',
          decimals: rwaFallback.decimals,
          isNative: false,
          address: rwaFallback.address || '',
          chainId: rwaFallback.chainId || Number(toChainId),
        };
      }

      const chainConfig = getChainById(toChainId);
      const nativeSymbol = (
        chainConfig?.nativeCurrency?.symbol ||
        (chainConfig as any)?.symbol ||
        ''
      )?.toUpperCase();
      const isNativeCurrency = Boolean(
        nativeSymbol && nativeSymbol === buyAssetSymbol.toUpperCase()
      );

      const isExplicitlyNative =
        buyAssetAddress &&
        (buyAssetAddress.toLowerCase() === 'native' ||
          buyAssetAddress.toLowerCase() === '0x0000000000000000000000000000000000000000' ||
          buyAssetAddress.toLowerCase() === '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee');

      const isNative = isExplicitlyNative || (isNativeCurrency && !buyAssetAddress);

      const knownTokenAddr =
        chainConfig?.tokens?.[buyAssetSymbol.toUpperCase()] ||
        chainConfig?.tokens?.[buyAssetSymbol] ||
        chainAssets.find((a: any) => a.symbol.toUpperCase() === buyAssetSymbol.toUpperCase())
          ?.address;

      const resolvedAddress = isNative
        ? '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'
        : buyAssetAddress && !isExplicitlyNative
          ? buyAssetAddress
          : knownTokenAddr || '';

      const isStable = ['USDC', 'USDT'].includes(buyAssetSymbol.toUpperCase());
      const decimals = isNative ? (chainConfig?.nativeCurrency?.decimals ?? 18) : isStable ? 6 : 18;

      return {
        id: `evm-${toChainId}-${buyAssetSymbol}`,
        symbol: buyAssetSymbol,
        name: buyAssetSymbol,
        logoURI: getGlobalAssetMetadata(buyAssetSymbol)?.logoURI,
        balance: '0',
        decimals,
        isNative,
        address: resolvedAddress,
        chainId: Number(toChainId) || toChainId,
      };
    }
    return undefined;
  }, [swapAssets, buyAssetSymbol, buyAssetAddress, stellarAssets, toChainId, fromChainId]);

  // Synchronize resolved asset addresses to swapStore if they were missing or empty
  useEffect(() => {
    if (selectedSellAsset?.address && !sellAssetAddress) {
      setSellAssetAddress(selectedSellAsset.address);
    }
    if (selectedBuyAsset?.address && !buyAssetAddress) {
      setBuyAssetAddress(selectedBuyAsset.address);
    }
  }, [
    selectedSellAsset?.address,
    selectedBuyAsset?.address,
    sellAssetAddress,
    buyAssetAddress,
    setSellAssetAddress,
    setBuyAssetAddress,
  ]);

  // Reset any stale pending transaction status on initial mount so quote fetching is never blocked
  useEffect(() => {
    const status = useSwapStore.getState().pendingTxStatus;
    if (status !== 'idle' && status !== 'preparing' && status !== 'signing') {
      useSwapStore.getState().clearPendingTx();
    }
  }, []);

  const isSameAssetSelected = useMemo(() => {
    return (
      actionType === 'SWAP' &&
      String(fromChainId) === String(toChainId) &&
      isSameAsset(selectedSellAsset, selectedBuyAsset) &&
      !!selectedSellAsset
    );
  }, [actionType, fromChainId, toChainId, selectedSellAsset, selectedBuyAsset]);

  // showFusionScreen is declared inside useSwapExecution (below), but useSwapQuote
  // needs it to gate quote polling while the Fusion confirmation screen is visible.
  // A ref lets us pass the live value without reordering the hooks.
  const showFusionScreenRef = useRef(false);

  const { currentQuote, setCurrentQuote, isQuoteLoading, fetchUnifiedQuote } = useSwapQuote({
    sellAmount: rwa.isActive ? '' : sellAmount,
    showFusionScreen: showFusionScreenRef.current || gasless.isModalOpen,
    actionType,
    fromChainId,
    toChainId,
    ammService,
    selectedSellAsset,
    selectedBuyAsset,
    userSlippageTolerance,
    sellAssetSymbol,
    buyAssetSymbol,
    fromChainConfig,
    toChainConfig,
    setFeePayType,
    setCrossChainWarning,
    setBridgeErrorMsg,
    resetSwap,
    swapError,
    bridgeTxStatus,
    swapQuoteLoading,
    isSameAssetSelected,
    evmAddress,
    stellarAddress,
    isStellarAccountActive,
    currentNetwork,
    isGasless:
      gaslessRoute === 'fusion' &&
      (isGasless ||
        (isEvmChain(fromChainId) &&
          isEvmChain(toChainId) &&
          String(fromChainId) === String(toChainId))),
  });

  const { executeDeposit: executeNearIntentDeposit } = useNearIntentCrossChain({
    evmAddress,
    stellarAddress,
    getProvider,
    currentNetwork,
  });

  const toggleRoute = useCallback(() => {
    setCurrentQuote(prev => {
      if (!prev.alternativeQuote) return prev;
      return {
        ...prev,
        source: prev.alternativeQuote.source,
        data: prev.alternativeQuote.data,
        alternativeQuote: {
          source: prev.source,
          data: prev.data,
        },
      };
    });
  }, [setCurrentQuote]);

  const resetQuotes = useCallback(() => {
    resetSwap();
    setCurrentQuote({ source: null, data: null, error: null, loading: false });
    setBridgeErrorMsg(null);
    setCrossChainWarning(null);
    setBridgeTxStatus('idle');
  }, [resetSwap, setCurrentQuote, setBridgeErrorMsg, setBridgeTxStatus]);

  const handleReset = useCallback(() => {
    resetSwap();
    useSwapStore.getState().clearPendingTx();
    setCurrentQuote({ source: null, data: null, error: null, loading: false });
    setCrossChainWarning(null);
    setMaxGasNotice(null);
    setSellAmount('');
    setShowFusionScreen(false);
  }, [resetSwap, setCurrentQuote, setSellAmount]);

  const {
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
  } = useSwapExecution({
    sellAmount,
    selectedSellAsset,
    selectedBuyAsset,
    fromChainId,
    toChainId,
    actionType,
    isGasless: isGasless || gaslessRoute === 'fusion',
    feePayType,
    sellAssetSymbol,
    buyAssetSymbol,
    stellarAddress,
    evmAddress,
    currentNetwork,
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
  });

  showFusionScreenRef.current = showFusionScreen;

  const isSameChainEvm = useMemo(() => {
    return (
      isEvmChain(fromChainId) && isEvmChain(toChainId) && String(fromChainId) === String(toChainId)
    );
  }, [fromChainId, toChainId]);

  const isWrongChain = useMemo(() => {
    return Boolean(
      isEvmChain(fromChainId) &&
      evmWallet &&
      currentChainId !== null &&
      Number(currentChainId) !== Number(fromChainId)
    );
  }, [fromChainId, evmWallet, currentChainId]);

  const targetChainName = fromChainConfig?.name || 'network';

  useEffect(() => {
    const isEvmToEvm = !isStellar(fromChainId) && !isStellar(toChainId);
    if (gasless.isEnabled) {
      if (!isEvmToEvm && isGasless) {
        setIsGasless(false);
      }
    } else if (!isSameChainEvm && isGasless) {
      setIsGasless(false);
    }
  }, [fromChainId, toChainId, isSameChainEvm, isGasless, setIsGasless, gasless.isEnabled]);

  const hasPositiveSellAmount = parseFloat(sellAmount || '0') > 0;
  const gasSellAssetAddress = (selectedSellAsset as { address?: string } | null)?.address || '';
  const gasSellAssetDecimals = (selectedSellAsset as { decimals?: number } | null)?.decimals ?? 18;
  const gasSellAssetIsNative = Boolean(
    (selectedSellAsset as { isNative?: boolean } | null)?.isNative
  );
  const gasBuyAssetAddress = (selectedBuyAsset as { address?: string } | null)?.address || '';
  const gasBuyAssetDecimals = (selectedBuyAsset as { decimals?: number } | null)?.decimals ?? 18;
  const gasBuyAssetIsNative = Boolean(
    (selectedBuyAsset as { isNative?: boolean } | null)?.isNative
  );

  useEffect(() => {
    const active =
      gasless.isEnabled &&
      isGasless &&
      gaslessRoute === 'pimlico_uniswap' &&
      isSameChainEvm &&
      Boolean(evmAddress) &&
      Boolean(sellAssetSymbol) &&
      Boolean(buyAssetSymbol) &&
      hasPositiveSellAmount;

    if (!active) {
      setGasStationEstimate(null);
      setIsGasStationEstimating(false);
      return;
    }

    let cancelled = false;
    setIsGasStationEstimating(true);
    const provider = new Pimlico7702Provider();

    provider
      .estimateGasStationFee(
        Number(fromChainId),
        evmAddress as `0x${string}`,
        {
          address: gasSellAssetAddress,
          symbol: sellAssetSymbol,
          decimals: gasSellAssetDecimals,
          chainId: Number(fromChainId),
          isNative: gasSellAssetIsNative,
        },
        {
          address: gasBuyAssetAddress,
          symbol: buyAssetSymbol,
          decimals: gasBuyAssetDecimals,
          chainId: Number(toChainId),
          isNative: gasBuyAssetIsNative,
        }
      )
      .then(result => {
        if (!cancelled) {
          setGasStationEstimate(result);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setGasStationEstimate(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsGasStationEstimating(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    gasless.isEnabled,
    isGasless,
    gaslessRoute,
    isSameChainEvm,
    evmAddress,
    fromChainId,
    toChainId,
    gasSellAssetAddress,
    gasSellAssetDecimals,
    gasSellAssetIsNative,
    gasBuyAssetAddress,
    gasBuyAssetDecimals,
    gasBuyAssetIsNative,
    sellAssetSymbol,
    buyAssetSymbol,
    hasPositiveSellAmount,
  ]);

  const {
    isInsufficientBalance,
    buttonLabel,
    isErrorState,
    isLoadingExecution,
    calculatedBuyAmount,
    conversionRate,
    minimumReceived,
    isSwapDisabled,
  } = useSwapValidation({
    sellAmount,
    selectedSellAsset,
    selectedBuyAsset,
    actionType,
    feePayType,
    fromChainId,
    toChainId,
    stellarAssets,
    swapAssets,
    currentQuote,
    isGasless: isGasless || gaslessRoute === 'fusion',
    bridgeTxStatus,
    bridgeErrorMsg,
    swapError,
    crossChainWarning,
    isFetchingSwapAssets,
    isQuoteLoading,
    isFetchingStellarAssets,
    userSlippageTolerance,
    showFusionScreen,
    missingWallets,
    isStellarAccountActive,
    currentNetwork,
    sellAssetSymbol,
    isWrongChain,
    targetChainName,
    isApprovalNeeded: executionApprovalRequired === true,
    isUnsupportedPair: currentQuote.error === "This pair isn't available yet",
    isWalletConnected: isConnected,
  });

  useEffect(() => {
    if (fromChainId && !isStellar(fromChainId)) {
      fetchTokenList();
    }
  }, [fromChainId, fetchTokenList]);

  const hasSwapAssets = swapAssets.length > 0;

  useEffect(() => {
    if (isConnected && !isChainSwitching) {
      if (isStellar(fromChainId)) {
        return;
      }
      if (selectedSellAsset) {
        updateTokenBalances(selectedSellAsset as any);
      }
    }
  }, [
    selectedSellAsset?.address,
    isConnected,
    evmAddress,
    stellarAddress,
    isChainSwitching,
    updateTokenBalances,
    hasSwapAssets,
    actionType,
    fromChainId,
  ]);

  const initializedChainsRef = useRef<{ from: any; to: any }>({ from: null, to: null });

  useEffect(() => {
    if (swapAssets.length > 0 && !isChainSwitching && !isStellar(fromChainId)) {
      if (
        initializedChainsRef.current.from === fromChainId &&
        initializedChainsRef.current.to === toChainId
      ) {
        return;
      }

      const assetsChainId = swapAssets[0]?.chainId;
      if (assetsChainId && String(assetsChainId) !== String(fromChainId)) {
        return;
      }

      const isSellRwa = Boolean(findEvmRwaAsset(fromChainId, sellAssetAddress));

      let currentSellInEvm = swapAssets.find(a =>
        sellAssetAddress ? matchesAddress(a, sellAssetAddress) : a.symbol === sellAssetSymbol
      );

      if (!currentSellInEvm && !isSellRwa) {
        currentSellInEvm = swapAssets.find(a => a.symbol === sellAssetSymbol);
      }

      let finalSell = currentSellInEvm;
      if (!finalSell && !isSellRwa) {
        const nativeAsset = swapAssets.find(a => a.isNative);
        finalSell = nativeAsset || swapAssets[0];
      }

      if (finalSell) {
        if (finalSell.symbol !== sellAssetSymbol) setSellAssetSymbol(finalSell.symbol);
        if (finalSell.address !== sellAssetAddress) setSellAssetAddress(finalSell.address || '');
      }

      if (fromChainId === toChainId) {
        const isBuyRwa = Boolean(findEvmRwaAsset(toChainId, buyAssetAddress));
        let currentBuyInEvm = swapAssets.find(a =>
          buyAssetAddress ? matchesAddress(a, buyAssetAddress) : a.symbol === buyAssetSymbol
        );

        if (!currentBuyInEvm && !isBuyRwa) {
          currentBuyInEvm = swapAssets.find(a => a.symbol === buyAssetSymbol);
        }

        let bestBuy = currentBuyInEvm;

        if (!isBuyRwa && (!bestBuy || (finalSell && isSameAsset(finalSell, bestBuy)))) {
          const nativeAsset = swapAssets.find(a => a.isNative);

          bestBuy =
            (finalSell && isSameAsset(finalSell, nativeAsset)
              ? swapAssets.find(a => !isSameAsset(a, finalSell))
              : nativeAsset) ||
            swapAssets.find(a => !isSameAsset(a, finalSell)) ||
            swapAssets[1] ||
            swapAssets[0];
        }

        if (bestBuy) {
          if (bestBuy.symbol !== buyAssetSymbol) setBuyAssetSymbol(bestBuy.symbol);
          if (bestBuy.address !== buyAssetAddress) setBuyAssetAddress(bestBuy.address || '');
        }
      } else {
        const isBuyRwa = Boolean(findEvmRwaAsset(toChainId, buyAssetAddress));
        let destTokens: any[] = [];
        if (isStellar(toChainId)) {
          destTokens = stellarAssets.length > 0 ? stellarAssets : getAssetsForChain(toChainId);
        } else {
          destTokens = getTokensForChain(toChainId);
        }

        if (destTokens.length > 0 && !isBuyRwa) {
          const currentBuyInDest = destTokens.find(a =>
            buyAssetAddress ? matchesAddress(a, buyAssetAddress) : a.symbol === buyAssetSymbol
          );
          if (!currentBuyInDest) {
            const nativeAsset = destTokens.find(a => a.isNative);
            const sameSymbolAsset = destTokens.find(a => a.symbol === finalSell?.symbol);

            const bestBuy = sameSymbolAsset || nativeAsset || destTokens[0];
            if (bestBuy) {
              setBuyAssetSymbol(bestBuy.symbol);
              setBuyAssetAddress(bestBuy.address || '');
            }
          }
        }
      }
      initializedChainsRef.current = { from: fromChainId, to: toChainId };
    }
  }, [
    swapAssets,
    sellAssetSymbol,
    sellAssetAddress,
    buyAssetSymbol,
    buyAssetAddress,
    isChainSwitching,
    fromChainId,
    toChainId,
    stellarAssets,
  ]);

  useEffect(() => {
    if (!sellAmount || parseFloat(sellAmount) <= 0) {
      resetQuotes();
    }
  }, [sellAmount, resetQuotes]);

  useEffect(() => {
    setBridgeErrorMsg(null);
    if (bridgeTxStatus === 'error') setBridgeTxStatus('idle');
  }, [
    fromChainId,
    toChainId,
    sellAssetSymbol,
    buyAssetSymbol,
    setBridgeErrorMsg,
    setBridgeTxStatus,
  ]);

  useSwapError({
    swapError,
    bridgeErrorMsg,
    bridgeTxStatus,
    resetSwap,
    setBridgeErrorMsg,
    setBridgeTxStatus,
    setIsWaitingForWallet,
    isSubmittingRef,
  });

  const handleMaxAmount = useCallback(() => {
    if (!selectedSellAsset || selectedSellAsset.balance === undefined) return;

    const rawBal = Number(selectedSellAsset.balance || 0);
    const maxAmt = calculateMaxSwapAmount({
      balance: selectedSellAsset.balance,
      decimals: selectedSellAsset.decimals || 18,
      isNative: selectedSellAsset.isNative,
      chainId: fromChainId,
      isGasless: isGasless || currentQuote.source === 'FUSION_PLUS',
      networkFee: currentQuote.source === 'EVM_SWAP' ? currentQuote.data?.networkFee : undefined,
      actionType,
      feePayType,
      bridgeNativeFee: currentQuote.data?.fee?.native?.amount || null,
    });

    if (rawBal > 0 && selectedSellAsset.isNative && maxAmt === '0') {
      setMaxGasNotice(
        `Your ${sellAssetSymbol} balance is too low to cover the network gas fee reserve.`
      );
      return;
    }

    setMaxGasNotice(null);
    setSellAmount(maxAmt);
  }, [
    selectedSellAsset,
    sellAssetSymbol,
    fromChainId,
    isGasless,
    currentQuote.source,
    currentQuote.data,
    actionType,
    feePayType,
    setSellAmount,
  ]);

  const handleAssetSwap = useCallback(() => {
    const prevSell = sellAssetSymbol;
    const prevSellAddr = sellAssetAddress;
    const prevFromChain = fromChainId;
    const prevToChain = toChainId;

    const resolveTokenAddr = (
      targetChainId: number | string,
      symbol: string,
      currentAddr: string
    ) => {
      if (!symbol) return currentAddr;
      if (isStellar(targetChainId)) {
        return symbol.toUpperCase() === 'XLM' ? 'native' : currentAddr;
      }
      const tokens = [...getTokensForChain(targetChainId), ...getAssetsForChain(targetChainId)];
      const matched = tokens.find(t => t.symbol?.toUpperCase() === symbol.toUpperCase());
      if (matched) {
        return matched.isNative
          ? '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'
          : matched.address || '';
      }
      return currentAddr;
    };

    const newSellAddr = resolveTokenAddr(prevToChain, buyAssetSymbol, buyAssetAddress);
    const newBuyAddr = resolveTokenAddr(prevFromChain, prevSell, prevSellAddr);

    setSellAssetSymbol(buyAssetSymbol);
    setSellAssetAddress(newSellAddr);
    setBuyAssetSymbol(prevSell);
    setBuyAssetAddress(newBuyAddr);
    setFromChainId(prevToChain);
    setToChainId(prevFromChain);

    setSellAmount('');
    handleReset();
  }, [
    buyAssetSymbol,
    buyAssetAddress,
    sellAssetSymbol,
    sellAssetAddress,
    fromChainId,
    toChainId,
    setSellAssetSymbol,
    setSellAssetAddress,
    setBuyAssetSymbol,
    setBuyAssetAddress,
    setFromChainId,
    setToChainId,
    setSellAmount,
    handleReset,
  ]);

  const handleChainSelectInModal = useCallback(
    async (newChainId: number | string, isSource: boolean) => {
      const finalFromId = isSource ? newChainId : fromChainId;
      const finalToId = !isSource ? newChainId : toChainId;

      if (finalFromId !== finalToId && (isStellar(finalFromId) || isStellar(finalToId))) {
        const fromCfg = getChainById(finalFromId);
        const toCfg = getChainById(finalToId);

        const fromSupported =
          fromCfg?.bridgeSupportTokens?.map((t: any) => t.symbol.toUpperCase()) || [];
        const toSupported =
          toCfg?.bridgeSupportTokens?.map((t: any) => t.symbol.toUpperCase()) || [];

        if (isStellar(finalFromId) && !fromSupported.includes(sellAssetSymbol.toUpperCase())) {
          const fallback = fromSupported.includes('USDC')
            ? 'USDC'
            : fromSupported.includes('XLM')
              ? 'XLM'
              : fromSupported[0];
          if (fallback) {
            setSellAssetSymbol(fallback);
            setSellAssetAddress('');
          }
        }

        if (isStellar(finalToId) && !toSupported.includes(buyAssetSymbol.toUpperCase())) {
          const fallback = toSupported.includes('USDC')
            ? 'USDC'
            : toSupported.includes('XLM')
              ? 'XLM'
              : toSupported[0];
          if (fallback) {
            setBuyAssetSymbol(fallback);
            setBuyAssetAddress('');
          }
        }
      }

      if (isEvmChain(newChainId)) {
        if (evmWallet && isSource) {
          setFromChainId(newChainId);
          setIsChainSwitching(true);
          try {
            const provider = getProvider(WalletType.EVM);
            if (provider) {
              await switchOrAddChain(provider, newChainId);
            }
          } catch (err: any) {
            console.warn('[SwapAssets] Chain switch prompt delayed or rejected:', err);
          } finally {
            setIsChainSwitching(false);
          }
        } else {
          if (isSource) setFromChainId(newChainId);
          else setToChainId(newChainId);
        }
      } else {
        if (isSource) setFromChainId(newChainId);
        else setToChainId(newChainId);
      }
    },
    [
      evmWallet,
      getProvider,
      fromChainId,
      toChainId,
      sellAssetSymbol,
      buyAssetSymbol,
      setSellAssetSymbol,
      setBuyAssetSymbol,
      setFromChainId,
      setToChainId,
      setSellAssetAddress,
      setBuyAssetAddress,
    ]
  );

  const handleRefreshBalances = useCallback(async () => {
    if (!isConnected || isChainSwitching) return;

    setIsRefreshing(true);
    try {
      if (isStellar(fromChainId)) {
        if (stellarAddress && ammService) {
          // useStellarAssets re-fetches when trustlineRefreshNonce changes.
          // It calls getAssetsWithBalances (with reserve calc + hasTrustline)
          // so no separate getAccountData mapping is needed here.
          setTrustlineRefreshNonce(prev => prev + 1);
        }
      } else {
        if (selectedSellAsset) {
          await updateTokenBalances(selectedSellAsset as any);
        }
      }
    } catch (err) {
      console.error('Refresh balances failed:', err);
    } finally {
      setTimeout(() => setIsRefreshing(false), 800);
    }
  }, [
    isConnected,
    isChainSwitching,
    fromChainId,
    stellarAddress,
    ammService,
    selectedSellAsset,
    updateTokenBalances,
    setIsRefreshing,
  ]);

  const buyAssetPriceUsd = useMemo(() => {
    if (!selectedBuyAsset) return null;
    const quotePrices = currentQuote.data?.prices?.usd;
    const priceStr =
      quotePrices?.toToken ||
      quotePrices?.dstToken ||
      quotePrices?.toAsset ||
      (selectedBuyAsset as any)?.price ||
      (selectedBuyAsset as any)?.priceUSD;
    if (priceStr) {
      const parsed = parseFloat(priceStr);
      if (!isNaN(parsed) && parsed > 0) return parsed;
    }
    return null;
  }, [selectedBuyAsset, currentQuote.data]);

  const calculatedBuyAmountUsd = useMemo(() => {
    const amt = parseFloat(calculatedBuyAmount);
    if (isNaN(amt) || amt <= 0 || !buyAssetPriceUsd) return null;
    return amt * buyAssetPriceUsd;
  }, [calculatedBuyAmount, buyAssetPriceUsd]);

  const signingWallet = isStellar(fromChainId)
    ? connectedWallets[WalletType.STELLAR]
    : connectedWallets[WalletType.EVM];
  const executionLoadingLabel = (() => {
    if (bridgeTxStatus === 'signing') return 'CHECK WALLET...';
    if (executionCurrentStep === 'approving') return 'APPROVING TOKEN...';
    return 'BUILDING ORDER...';
  })();

  // Normalize display for native-address tokens on ETH L2 chains
  const normalizedSellDisplay = selectedSellAsset
    ? normalizeTokenForDisplay(
        {
          symbol: (selectedSellAsset as any).symbol,
          name: (selectedSellAsset as any).name,
          logoURI: (selectedSellAsset as any).logoURI,
          address: (selectedSellAsset as any).address,
          isNative: (selectedSellAsset as any).isNative,
          type: (selectedSellAsset as any).type,
        },
        fromChainId
      )
    : null;

  const normalizedBuyDisplay = selectedBuyAsset
    ? normalizeTokenForDisplay(
        {
          symbol: (selectedBuyAsset as any).symbol,
          name: (selectedBuyAsset as any).name,
          logoURI: (selectedBuyAsset as any).logoURI,
          address: (selectedBuyAsset as any).address,
          isNative: (selectedBuyAsset as any).isNative,
          type: (selectedBuyAsset as any).type,
        },
        toChainId
      )
    : null;

  const displayButtonLabel = useMemo(() => {
    if (buttonLabel === 'Connect EVM Wallet') return t('wallet.connectEvmWallet');
    if (buttonLabel === 'Connect Stellar Wallet') return t('wallet.connectStellarWallet');
    if (buttonLabel === 'Connect Wallet') return t('wallet.connectWallet');
    if (buttonLabel === 'Enter amount') return t('swap.enterAmount');
    if (buttonLabel === 'Pair not available') return t('swap.pairNotAvailable');
    if (buttonLabel === 'Not available on testnet') return t('swap.notAvailableTestnet');
    return buttonLabel;
  }, [buttonLabel, t]);

  return (
    <PageLayout
      title={swapTab === 'cctp' ? t('swap.cctpTitle') : t('swap.title')}
      subtitle={swapTab === 'cctp' ? t('swap.cctpSubtitle') : t('swap.subtitle')}
      onBack={onClose}
      showBackButton={!!onClose}
      maxWidth="lg"
      isBeta
      betaMessage="This feature is in Beta. Please double-check the network and address crypto transactions can't be reversed."
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-1.5 p-1 bg-secondary/80 rounded-xl border border-divider/40 w-fit">
          <button
            type="button"
            onClick={() => setSwapTab('swap')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
              swapTab === 'swap' ? 'bg-brand text-white shadow-sm' : 'text-muted hover:text-primary'
            }`}
          >
            {t('swap.subtitle')}
          </button>
          <button
            type="button"
            onClick={() => setSwapTab('cctp')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
              swapTab === 'cctp' ? 'bg-brand text-white shadow-sm' : 'text-muted hover:text-primary'
            }`}
          >
            <span>Circle CCTP</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-white/20 text-white font-extrabold uppercase">
              USDC
            </span>
          </button>
        </div>

        {swapTab === 'swap' &&
          gasless.isEnabled &&
          !isStellar(fromChainId) &&
          !isStellar(toChainId) && (
            <button
              type="button"
              onClick={() => setIsGasStationInfoOpen(true)}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                isGasless
                  ? 'bg-[var(--color-bg-secondary)] border-[var(--color-border-dark)] text-[var(--color-text-primary)]'
                  : 'bg-[var(--color-bg-primary)] border-[var(--color-border)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
              title="Open Gas Station settings"
            >
              <Fuel size={13} />
              <span>{t('swap.gasStation')}</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                  isGasless
                    ? 'bg-[var(--color-text-primary)] text-[var(--color-bg-secondary)]'
                    : 'bg-[var(--color-bg-tertiary)] text-[var(--color-text-muted)]'
                }`}
              >
                {isGasless ? 'ON' : 'OFF'}
              </span>
            </button>
          )}
      </div>

      {swapTab === 'cctp' ? (
        <CctpBridgeComponent
          currentNetwork={currentNetwork}
          onBackToSwap={() => setSwapTab('swap')}
        />
      ) : isLoadingExecution && executionCurrentStep !== 'preparing' ? (
        <SwapExecutionScreen
          actionType={actionType}
          fromChainId={fromChainId}
          toChainId={toChainId}
          sellAsset={selectedSellAsset}
          buyAsset={selectedBuyAsset}
          sellAmount={sellAmount}
          calculatedBuyAmount={calculatedBuyAmount}
          isWaitingForWallet={isWaitingForWallet}
          signingWallet={signingWallet}
          onDismiss={async () => {
            const { status, pendingRequest, clearPending } = useGlobalTxStore.getState();
            if (status === 'pending' && pendingRequest) {
              const provider = getProvider(
                isStellar(fromChainId) ? WalletType.STELLAR : WalletType.EVM
              );
              if (provider) {
                useNotificationStore.getState().showToast({
                  type: 'EVM_SWAP',
                  title: 'Cancelling...',
                  message: 'If you already approved this in your wallet, this may not stop it.',
                  dontSave: true,
                });
                await rejectPendingWCRequest(provider, pendingRequest.id, pendingRequest.topic);
              }
              clearPending();
            }
            swapAbortRef.current?.abort();
            resetLoadingState();
            clearPendingTx();
            resetInputs();
            setSellAmount('');
          }}
          isApprovalRequired={executionApprovalRequired}
          currentStep={executionCurrentStep}
          status={bridgeTxStatus === 'error' ? 'error' : 'pending'}
          errorMsg={bridgeErrorMsg}
          isStellarAccountActive={isStellarAccountActive}
        />
      ) : (
        <div className="mx-auto lg:px-2 sm:px-0 w-full max-w-full overflow-hidden space-y-4">
          {isStellar(fromChainId) && (
            <div className="flex flex-col gap-4">
              <StellarActivationBanner
                onSwitchToEVM={
                  isConnected
                    ? () => {
                        setFromChainId(137);
                        setToChainId(137);
                        setSellAssetSymbol('USDT');
                        setBuyAssetSymbol('USDC');
                        setSellAssetAddress('');
                        setBuyAssetAddress('');
                      }
                    : undefined
                }
              />
              {isStellarAccountActive !== false && (
                <div className="relative overflow-hidden rounded-[16px] border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm flex flex-col justify-center p-4 sm:px-5 sm:py-4 w-full min-h-[110px] group">
                  <div className="absolute inset-0 z-0 pointer-events-none">
                    <img
                      src="/38823-560x240.jpg"
                      alt="Stellar Portfolio Background"
                      className="absolute right-0 top-0 bottom-0 h-full w-[150%] sm:w-[90%] object-cover object-right sm:object-right opacity-90 transition-transform duration-1000 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-r from-[var(--color-bg-secondary)] via-[var(--color-bg-secondary)]/90 to-transparent" />
                  </div>

                  <div className="relative z-10 flex flex-col max-w-[240px] sm:max-w-[320px]">
                    <h3 className="text-base sm:text-base font-black text-[var(--color-text-primary)] tracking-tight leading-tight">
                      Track Your{' '}
                      <span className="text-[var(--color-brand-accent)]">Stellar Portfolio</span>
                    </h3>
                    <p className="text-[10px] sm:text-[11px] text-[var(--color-text-secondary)] mt-1 leading-snug font-medium">
                      Real-time PnL, performance insights, and net worth across all your wallets.
                    </p>
                    <button
                      onClick={() => navigate('/stellar/portfolio')}
                      className="mt-3 w-fit flex items-center gap-1.5 px-4 py-1.5 sm:py-2 bg-[var(--color-brand-primary)] hover:bg-[var(--color-brand-primary-hover)] text-[var(--color-text-inverse)] font-bold text-[11px] sm:text-xs rounded-full transition-all active:scale-95 shadow-sm"
                    >
                      Explore PnL{' '}
                      <ArrowRight
                        size={13}
                        className="group-hover:translate-x-1 transition-transform"
                      />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {currentNetwork === 'testnet' &&
            actionType === 'BRIDGE' &&
            (isStellar(fromChainId) || isStellar(toChainId)) && (
              <div className="flex items-start gap-3 rounded-2xl border border-amber-500/20 bg-amber-500/10 p-4 mb-3 animate-fade-in shadow-sm">
                <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 shrink-0 mt-0.5">
                  <AlertTriangle size={18} />
                </div>
                <div className="flex-1 min-w-0">
                  <h4 className="text-xs font-bold text-amber-400 uppercase tracking-wider">
                    Cross-Chain Swaps Unsupported on Testnet
                  </h4>
                  <p className="text-xs text-muted mt-1 leading-relaxed">
                    Stellar ↔ EVM swaps via NEAR Intents are only available on{' '}
                    <span className="font-bold text-primary">Mainnet</span>. Please switch to
                    Mainnet in the top navigation to bridge assets.
                  </p>
                </div>
              </div>
            )}

          {/* Pay Card */}
          <div
            className={`bg-tertiary rounded-2xl p-4 py-6 lg:p-6 relative overflow-hidden flex flex-col border transition-colors w-full max-w-full ${
              isInputFocused ? 'border-[var(--color-border-dark)]' : 'border-divider/50'
            }`}
          >
            <div className="flex justify-between items-center mb-4 sm:mb-6">
              <label className="text-xs font-black uppercase tracking-[0.15em] text-muted opacity-90">
                {t('swap.youPay')}
              </label>
              {isSellWalletConnected && (
                <button
                  onClick={handleMaxAmount}
                  className="text-[10px] font-bold text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] px-2.5 py-1 bg-[var(--color-bg-tertiary)] hover:bg-[var(--color-bg-hover)] border border-[var(--color-border)] rounded-full transition-colors"
                >
                  {t('swap.max')}
                </button>
              )}
            </div>

            <div className="flex items-center gap-3 sm:gap-4">
              <button
                onClick={() =>
                  openAssetSelector(actionType, {
                    defaultNetwork: fromChainId,
                    pairedChainId: toChainId,
                    ...(rwa.isActive && rwa.side === 'buy' && rwa.activeAsset?.chainId
                      ? {
                          forceNetwork: rwa.activeAsset.chainId,
                          allowedAddresses: payOptionsFor(rwa.activeAsset).map(t => t.address),
                        }
                      : {}),
                    onSelect: async (a: any) => {
                      const stellarTargetId = getStellarConfig(currentNetwork).chainId;
                      const targetChainId = isStellar(a.chainId)
                        ? stellarTargetId
                        : Number(a.chainId);
                      const isNat = !!a.isNative || a.symbol === 'XLM';
                      const effAddress = isNat
                        ? 'native'
                        : a.contract || a.address || a.issuer || '';
                      const didChange =
                        String(fromChainId) !== String(targetChainId) ||
                        sellAssetSymbol.toUpperCase() !== String(a.symbol || '').toUpperCase() ||
                        (sellAssetAddress || '').toLowerCase() !== effAddress.toLowerCase();
                      setSellAssetSymbol(a.symbol);
                      setSellAssetAddress(effAddress);
                      if (didChange) {
                        setSellAmount('');
                        setMaxGasNotice(null);
                        setCurrentQuote({ source: null, data: null, error: null, loading: false });
                      }
                      if (
                        a.isRwa &&
                        a.rwaAsset &&
                        (a.rwaAsset.chain === 'ETH' || a.rwaAsset.chain === 'BSC')
                      ) {
                        const opts = payOptionsFor(a.rwaAsset);
                        const curOk =
                          String(toChainId) === String(targetChainId) &&
                          opts.some(
                            p => p.address.toLowerCase() === (buyAssetAddress || '').toLowerCase()
                          );
                        if (!curOk && opts[0]) {
                          setToChainId(targetChainId);
                          setBuyAssetSymbol(opts[0].symbol);
                          setBuyAssetAddress(opts[0].address);
                        }
                      }
                      try {
                        await handleChainSelectInModal(targetChainId, true);
                      } catch (err) {
                        console.warn('[SwapAssets] Source chain switch failed or rejected:', err);
                      }
                    },
                  })
                }
                className="flex items-center gap-2 bg-secondary rounded-2xl px-3 sm:px-4 py-2.5 sm:py-3 hover:bg-hover active:scale-[0.98] transition-all relative group flex-[0_0_auto] min-w-0"
                style={{ width: 'clamp(132px, 34vw, 172px)' }}
              >
                <div className="relative min-w-[36px] sm:min-w-[40px]">
                  <img
                    src={
                      normalizedSellDisplay?.logoURI ||
                      (selectedSellAsset as any)?.logoURI ||
                      `https://ui-avatars.com/api/?name=${sellAssetSymbol}&background=random`
                    }
                    className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-tertiary object-cover shadow-sm"
                    alt={normalizedSellDisplay?.symbol || sellAssetSymbol}
                    onError={e => {
                      e.currentTarget.src = `https://ui-avatars.com/api/?name=${normalizedSellDisplay?.symbol || sellAssetSymbol}&background=random`;
                    }}
                  />
                  <img
                    src={fromChainConfig?.logoURI}
                    className="absolute -bottom-1 -right-1 w-4 h-4 sm:w-4.5 sm:h-4.5 rounded-full border-2 border-secondary bg-secondary"
                    alt={fromChainConfig?.name}
                  />
                </div>
                <div className="flex flex-col items-start pr-1 min-w-0 overflow-hidden">
                  <span className="font-bold text-[13px] sm:text-[15px] leading-tight truncate w-full">
                    {normalizedSellDisplay?.symbol || sellAssetSymbol || 'Select'}
                  </span>
                  <span className="text-[8px] sm:text-[9px] text-muted font-bold tracking-tight truncate w-full uppercase">
                    {fromChainConfig?.name}
                  </span>
                </div>
                <ChevronDown
                  size={13}
                  className="text-muted group-hover:text-primary transition-all ml-auto flex-shrink-0"
                />
              </button>

              <div className="flex-1 w-0 min-w-0">
                <input
                  ref={inputRef}
                  type="text"
                  inputMode="decimal"
                  placeholder="0.00"
                  onFocus={() => setIsInputFocused(true)}
                  onBlur={() => setIsInputFocused(false)}
                  className={`w-full bg-transparent border-none text-right font-black focus:ring-0 p-0 placeholder:text-muted/10 transition-all outline-none min-w-0 block ${
                    sellAmount.length > 10
                      ? 'text-xl sm:text-2xl md:text-3xl'
                      : sellAmount.length > 7
                        ? 'text-2xl sm:text-3xl md:text-4xl'
                        : 'text-3xl sm:text-4xl'
                  }`}
                  value={sellAmount}
                  onChange={e => {
                    let val = e.target.value.replace(/[^0-9.]/g, '');
                    const parts = val.split('.');
                    if (parts.length > 2) {
                      val = parts[0] + '.' + parts.slice(1).join('');
                    }
                    if (parts.length === 2 && selectedSellAsset) {
                      const decimals = selectedSellAsset.decimals || 18;
                      if (parts[1].length > decimals) {
                        val = parts[0] + '.' + parts[1].slice(0, decimals);
                      }
                    }
                    setMaxGasNotice(null);
                    setSellAmount(val);
                  }}
                />
              </div>
            </div>

            <div className="mt-4 sm:mt-6 flex flex-wrap justify-between items-center gap-2 text-[10px] sm:text-[11px] font-bold">
              <div className="flex items-center gap-1.5 sm:gap-2 text-muted">
                {!isSellWalletConnected ? (
                  <span className="text-muted text-[10px] sm:text-[11px] font-medium">
                    {t('swap.connectForBalance')}
                  </span>
                ) : (
                  <>
                    <button
                      onClick={handleRefreshBalances}
                      disabled={isRefreshing}
                      className={`p-1 sm:p-1.5 hover:bg-white/5 rounded-full transition-all ${isRefreshing ? 'animate-spin text-brand' : ''}`}
                    >
                      <RefreshCw size={12} />
                    </button>
                    <span>{t('swap.balance')}</span>
                    <span className="text-primary font-black">
                      {isRefreshing || (selectedSellAsset as any)?.balance === undefined ? (
                        <span className="inline-block w-14 h-3.5 bg-brand/30 animate-pulse rounded-full align-middle ml-1" />
                      ) : (
                        <Tooltip
                          content={`${toPlainString((selectedSellAsset as any)?.balance)} ${sellAssetSymbol}`}
                          unstyled
                        >
                          {portfolioUtils.formatBalance((selectedSellAsset as any)?.balance || '0')}{' '}
                          {sellAssetSymbol}
                        </Tooltip>
                      )}
                    </span>
                  </>
                )}
              </div>
              {isInsufficientBalance && (
                <span className="text-red-500 bg-red-500/10 px-2 sm:px-3 py-0.5 sm:py-1 rounded-full font-black flex items-center gap-1 sm:gap-1.5 text-[9px] sm:text-[11px] transition-all">
                  <span className="filter drop-shadow-[0_0_2px_rgba(239,68,68,0.5)]">☹️</span>
                  <span className="hidden xs:inline">{t('swap.insufficientBalance')}</span>
                  <span className="xs:hidden">{t('swap.insufficient')}</span>
                </span>
              )}
            </div>
            {maxGasNotice && (
              <div className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-amber-400">
                <AlertCircle size={13} className="shrink-0" />
                <span>{maxGasNotice}</span>
              </div>
            )}
          </div>

          {/* Swap Middle Button */}
          <div className="flex justify-center -my-4 lg:-my-5 relative z-10">
            <div className="relative flex items-center justify-center w-12 h-12 md:w-14 md:h-14">
              <SwapMiddleProgressRing isQuoteLoading={isQuoteLoading} />

              <button
                onClick={handleAssetSwap}
                className="w-10 h-10 md:w-12 md:h-12 rounded-full bg-secondary flex items-center justify-center shadow-lg hover:scale-115 active:scale-90 transition-all duration-300 text-brand group backdrop-blur-md border border-white/10 hover:border-brand/40 relative z-10"
              >
                <ArrowUpDown
                  size={18}
                  className="group-hover:rotate-180 transition-transform duration-500"
                />
              </button>
            </div>
          </div>
          <div className="bg-tertiary rounded-2xl  p-4 py-6 lg:p-6 shadow-sm relative overflow-hidden flex flex-col border border-divider/50 w-full max-w-full">
            <div className="flex justify-between items-center mb-4 sm:mb-6">
              <label className="text-xs font-black uppercase tracking-[0.15em] text-muted opacity-90">
                {t('swap.youReceive')}
              </label>
            </div>

            <div className="flex items-center gap-3 sm:gap-4">
              <button
                onClick={() =>
                  openAssetSelector(actionType, {
                    defaultNetwork: toChainId,
                    pairedChainId: fromChainId,
                    ...(rwa.isActive && rwa.side === 'sell' && rwa.activeAsset?.chainId
                      ? {
                          forceNetwork: rwa.activeAsset.chainId,
                          allowedAddresses: payOptionsFor(rwa.activeAsset).map(t => t.address),
                        }
                      : {}),
                    onSelect: (a: any) => {
                      const stellarTargetId = getStellarConfig(currentNetwork).chainId;
                      const targetChainId = isStellar(a.chainId)
                        ? stellarTargetId
                        : Number(a.chainId);
                      const isNat = !!a.isNative || a.symbol === 'XLM';
                      const effAddress = isNat
                        ? 'native'
                        : a.contract || a.address || a.issuer || '';
                      const didChange =
                        String(toChainId) !== String(targetChainId) ||
                        buyAssetSymbol.toUpperCase() !== String(a.symbol || '').toUpperCase() ||
                        (buyAssetAddress || '').toLowerCase() !== effAddress.toLowerCase();
                      setBuyAssetSymbol(a.symbol);
                      setBuyAssetAddress(effAddress);
                      if (didChange) {
                        setSellAmount('');
                        setMaxGasNotice(null);
                        setCurrentQuote({ source: null, data: null, error: null, loading: false });
                      }
                      if (
                        a.isRwa &&
                        a.rwaAsset &&
                        (a.rwaAsset.chain === 'ETH' || a.rwaAsset.chain === 'BSC')
                      ) {
                        const opts = payOptionsFor(a.rwaAsset);
                        const curOk =
                          String(fromChainId) === String(targetChainId) &&
                          opts.some(
                            p => p.address.toLowerCase() === (sellAssetAddress || '').toLowerCase()
                          );
                        if (!curOk && opts[0]) {
                          setSellAssetSymbol(opts[0].symbol);
                          setSellAssetAddress(opts[0].address);
                          setToChainId(targetChainId);
                          if (String(fromChainId) !== String(targetChainId)) {
                            showToast({
                              type: 'EVM_SWAP',
                              title: 'Network Updated',
                              message: `Switched pair to ${a.rwaAsset.chain === 'BSC' ? 'BNB Chain' : 'Ethereum'} ${opts[0].symbol} for ${a.symbol}.`,
                              dontSave: true,
                            });
                          }
                          handleChainSelectInModal(targetChainId, true);
                          return;
                        }
                      }
                      handleChainSelectInModal(targetChainId, false);
                    },
                  })
                }
                className="flex items-center gap-2 bg-secondary rounded-2xl px-3 sm:px-4 py-2.5 sm:py-3 hover:bg-hover active:scale-[0.98] transition-all relative group flex-[0_0_auto] min-w-0"
                style={{ width: 'clamp(132px, 34vw, 172px)' }}
              >
                <div className="relative min-w-[36px] sm:min-w-[40px]">
                  <img
                    src={
                      normalizedBuyDisplay?.logoURI ||
                      (selectedBuyAsset as any)?.logoURI ||
                      `https://ui-avatars.com/api/?name=${buyAssetSymbol}&background=random`
                    }
                    className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-tertiary object-cover shadow-sm"
                    alt={normalizedBuyDisplay?.symbol || buyAssetSymbol}
                    onError={e => {
                      e.currentTarget.src = `https://ui-avatars.com/api/?name=${normalizedBuyDisplay?.symbol || buyAssetSymbol}&background=random`;
                    }}
                  />
                  <img
                    src={toChainConfig?.logoURI}
                    className="absolute -bottom-1 -right-1 w-4 h-4 sm:w-4.5 sm:h-4.5 rounded-full border-2 border-secondary bg-secondary"
                    alt={toChainConfig?.name}
                  />
                </div>
                <div className="flex flex-col items-start pr-1 min-w-0 overflow-hidden">
                  <span className="font-bold text-[13px] sm:text-[15px] leading-tight truncate w-full">
                    {normalizedBuyDisplay?.symbol || buyAssetSymbol || 'Select'}
                  </span>
                  <span className="text-[8px] sm:text-[9px] text-muted font-bold tracking-tight truncate w-full uppercase">
                    {toChainConfig?.name?.split(' ')[0]}
                  </span>
                </div>
                <ChevronDown
                  size={13}
                  className="text-muted group-hover:text-primary transition-all ml-auto flex-shrink-0"
                />
              </button>

              <div className="flex-1 w-0 min-w-0 flex flex-col items-end">
                <div className="max-w-full overflow-x-auto whitespace-nowrap scrollbar-hide">
                  <div
                    className={`font-black text-primary transition-all duration-300 ${
                      isSameAssetSelected
                        ? 'text-sm sm:text-base opacity-40 tracking-wider'
                        : (calculatedBuyAmount || '').length > 10
                          ? 'text-xl sm:text-2xl md:text-3xl tabular-nums'
                          : (calculatedBuyAmount || '').length > 7
                            ? 'text-2xl sm:text-3xl md:text-4xl tabular-nums'
                            : 'text-3xl sm:text-4xl tabular-nums'
                    }`}
                  >
                    {rwa.isActive ? (
                      rwa.quoteLoading ? (
                        <div className="flex flex-col items-end gap-1.5 py-1">
                          <div className="w-32 sm:w-44 h-8 sm:h-9 rounded-xl animate-shimmer-brand" />
                        </div>
                      ) : rwa.calculatedBuyAmount && !isSameAssetSelected ? (
                        <span>{rwa.calculatedBuyAmount}</span>
                      ) : (
                        '--'
                      )
                    ) : currentQuote.loading || swapQuoteLoading ? (
                      <div className="flex flex-col items-end gap-1.5 py-1">
                        <div className="w-32 sm:w-44 h-8 sm:h-9 rounded-xl animate-shimmer-brand" />
                      </div>
                    ) : currentQuote.data &&
                      (!currentQuote.error ||
                        currentQuote.error === 'Trustline required' ||
                        currentQuote.error === 'Account activation required') &&
                      !isSameAssetSelected ? (
                      <span>{calculatedBuyAmount}</span>
                    ) : (
                      '--'
                    )}
                  </div>
                </div>
                {currentQuote.loading || swapQuoteLoading ? (
                  <div className="w-20 h-3 rounded-md animate-shimmer opacity-50 mt-1" />
                ) : (
                  calculatedBuyAmountUsd !== null &&
                  !isSameAssetSelected && (
                    <div className="text-[11px] font-bold text-muted/60 mt-1">
                      ~$
                      {calculatedBuyAmountUsd.toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </div>
                  )
                )}
                {currentQuote.data && !isSameAssetSelected && !isErrorState && (
                  <QuoteCountdownBadge
                    isQuoteLoading={isQuoteLoading}
                    onRefresh={fetchUnifiedQuote}
                  />
                )}
              </div>
            </div>

            <div
              className={`grid transition-all duration-500 ease-in-out ${
                currentQuote.data || (currentQuote.loading && parseFloat(sellAmount) > 0)
                  ? 'grid-rows-[1fr] opacity-100 mt-4'
                  : 'grid-rows-[0fr] opacity-0 mt-0 pointer-events-none'
              }`}
            >
              <div className="overflow-hidden">
                <div className="pt-5 sm:pt-6 border-t border-dotted border-white/10 space-y-1">
                  {currentQuote.loading && !currentQuote.data && parseFloat(sellAmount) > 0 ? (
                    <div className="space-y-2.5 py-1 animate-fade-in">
                      <div className="flex items-center justify-between py-2 border-b border-white/5">
                        <div className="w-16 h-3 rounded bg-white/5 animate-shimmer" />
                        <div className="w-28 h-4 rounded-md animate-shimmer-brand" />
                      </div>
                      <div className="flex items-center justify-between py-2 border-b border-white/5">
                        <div className="w-12 h-3 rounded bg-white/5 animate-shimmer" />
                        <div className="w-36 h-3.5 rounded-md animate-shimmer" />
                      </div>
                      <div className="flex items-center justify-between py-2 border-b border-white/5">
                        <div className="w-20 h-3 rounded bg-white/5 animate-shimmer" />
                        <div className="w-24 h-3.5 rounded-md animate-shimmer" />
                      </div>
                      <div className="flex items-center justify-between py-2">
                        <div className="w-20 h-3 rounded bg-white/5 animate-shimmer" />
                        <div className="w-24 h-3.5 rounded-md animate-shimmer-brand" />
                      </div>
                    </div>
                  ) : (
                    <>
                      {currentNetwork !== 'testnet' && currentQuote.alternativeQuote && (
                        <div className="flex items-center justify-between py-3 border-b border-white/5">
                          <div className="flex flex-col">
                            <span className="text-[11px] font-black uppercase tracking-widest text-[#00E08B]">
                              {t('swap.bestRate')}
                            </span>
                            <span className="text-[10px] text-muted mt-0.5 font-medium">
                              {t('swap.routeNear')}
                            </span>
                          </div>

                          <button
                            onClick={toggleRoute}
                            className={`relative inline-flex h-[22px] w-[42px] shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                              currentQuote.source === 'NEAR_INTENT' ? 'bg-[#00E08B]' : 'bg-white/10'
                            }`}
                            role="switch"
                            aria-checked={currentQuote.source === 'NEAR_INTENT'}
                          >
                            <span
                              aria-hidden="true"
                              className={`pointer-events-none inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                                currentQuote.source === 'NEAR_INTENT'
                                  ? 'translate-x-5'
                                  : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      )}
                      {currentQuote.data && (
                        <div className="flex items-center justify-between py-2 border-b border-white/5">
                          <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                            Provider
                          </span>

                          <div className="flex items-center gap-1.5">
                            {currentQuote.source === 'FUSION_PLUS' && (
                              <img
                                src="https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0x111111111117dC0aa78b770fA6A738034120C302/logo.png"
                                className="w-4 h-4 rounded-full"
                                alt="1inch Fusion+"
                              />
                            )}
                            {currentQuote.source === 'NEAR_INTENT' && (
                              <div className="w-4 h-4 rounded-full bg-white flex items-center justify-center p-0.5">
                                <img
                                  src="https://cryptologos.cc/logos/near-protocol-near-logo.png"
                                  className="w-full h-full object-contain"
                                  alt="NEAR"
                                />
                              </div>
                            )}
                            {currentQuote.data?.provider === 'UNISWAP' && (
                              <img
                                src="https://cryptologos.cc/logos/uniswap-uni-logo.png"
                                className="w-4 h-4 rounded-full"
                                alt="Uniswap"
                              />
                            )}

                            {(currentQuote.source === 'STELLAR_SWAP' || isStellar(fromChainId)) && (
                              <img
                                src={
                                  currentQuote.data?.source === 'SOROSWAP'
                                    ? '/soroswap.png'
                                    : currentQuote.data?.source === 'AQUARIUS'
                                      ? '/aqua-logo.png'
                                      : 'https://cryptologos.cc/logos/stellar-xlm-logo.png'
                                }
                                className="w-4 h-4 rounded-full object-contain"
                                alt={
                                  currentQuote.data?.source === 'SOROSWAP'
                                    ? 'Soroswap'
                                    : currentQuote.data?.source === 'AQUARIUS'
                                      ? 'Aquarius'
                                      : 'Stellar'
                                }
                              />
                            )}

                            <span className="text-[11px] font-black text-brand uppercase tracking-wider">
                              {currentQuote.source === 'FUSION_PLUS'
                                ? '1inch Fusion+'
                                : currentQuote.source === 'NEAR_INTENT'
                                  ? 'NEAR Intents'
                                  : currentQuote.source === 'STELLAR_SWAP' || isStellar(fromChainId)
                                    ? currentQuote.data?.provider ||
                                      (currentQuote.data?.source === 'SOROSWAP'
                                        ? 'Soroswap Router'
                                        : currentQuote.data?.source === 'AQUARIUS'
                                          ? 'Aquarius Router'
                                          : 'Classic Horizon AMM')
                                    : currentQuote.data?.provider ||
                                      currentQuote.source ||
                                      'UNISWAP'}
                            </span>
                          </div>
                        </div>
                      )}
                      <div className="flex items-center justify-between py-2 border-b border-white/5">
                        <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                          {t('swap.rate')}
                        </span>
                        <span className="text-[11px] font-black text-primary truncate ml-2 flex-1 w-0 text-right min-w-0">
                          1 {sellAssetSymbol} ≈ {portfolioUtils.formatBalance(conversionRate)}{' '}
                          {buyAssetSymbol}
                        </span>
                      </div>

                      {/* Stellar Swap Quote Details */}
                      {isStellar(fromChainId) &&
                        (currentQuote.source === 'STELLAR_SWAP' || currentQuote.data) && (
                          <>
                            {/* Route */}
                            <div className="flex items-center justify-between py-2 border-b border-white/5">
                              <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                                {t('swap.route')}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <span className="text-[11px] font-black text-primary">
                                  {sellAssetSymbol} → {buyAssetSymbol}
                                </span>
                                {currentQuote.data?.path?.hops && (
                                  <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-white/5 text-muted border border-white/10">
                                    {currentQuote.data.path.hops === 1
                                      ? t('swap.direct')
                                      : t('swap.hops', { count: currentQuote.data.path.hops })}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Compare Stellar Routes (Soroswap vs Aquarius vs Classic Horizon AMM) */}
                            {Array.isArray(currentQuote.data?.routeQuotes) &&
                              currentQuote.data.routeQuotes.length > 1 && (
                                <div className="py-2 border-b border-white/5">
                                  <button
                                    type="button"
                                    onClick={() => setShowStellarRoutes(prev => !prev)}
                                    className="w-full flex items-center justify-between text-[10px] font-bold uppercase tracking-widest text-muted hover:text-primary transition-colors cursor-pointer"
                                  >
                                    <span>
                                      Compare Routes ({currentQuote.data.routeQuotes.length})
                                    </span>
                                    <ChevronDown
                                      size={12}
                                      className={`transition-transform ${showStellarRoutes ? 'rotate-180' : ''}`}
                                    />
                                  </button>

                                  {showStellarRoutes && (
                                    <div className="mt-2 space-y-1.5">
                                      {currentQuote.data.routeQuotes.map((rq: any) => {
                                        const isSelected = currentQuote.data?.source === rq.source;
                                        return (
                                          <button
                                            key={rq.source}
                                            type="button"
                                            onClick={() =>
                                              setCurrentQuote(prev => ({
                                                ...prev,
                                                data: rq.quote,
                                              }))
                                            }
                                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                                              isSelected
                                                ? 'border-brand/50 bg-brand/10'
                                                : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.06]'
                                            }`}
                                          >
                                            <div className="min-w-0">
                                              <div className="flex items-center gap-1.5">
                                                <span className="text-[11px] font-bold text-primary truncate">
                                                  {rq.provider}
                                                </span>
                                                {rq.isBest && (
                                                  <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400">
                                                    Best
                                                  </span>
                                                )}
                                              </div>
                                              <span className="text-[10px] text-muted">
                                                Impact: {Number(rq.priceImpact || 0).toFixed(2)}%
                                              </span>
                                            </div>
                                            <div className="text-right shrink-0">
                                              <div className="text-[11px] font-mono font-bold text-primary">
                                                {portfolioUtils.formatBalance(rq.estimatedOutput)}{' '}
                                                {buyAssetSymbol}
                                              </div>
                                              <div
                                                className={`text-[10px] font-semibold ${
                                                  rq.isBest ? 'text-emerald-400' : 'text-muted'
                                                }`}
                                              >
                                                {rq.isBest
                                                  ? 'Best rate'
                                                  : `${Number(rq.diffPct).toFixed(2)}%`}
                                              </div>
                                            </div>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              )}

                            {/* Price Impact */}
                            <div className="flex items-center justify-between py-2 border-b border-white/5">
                              <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                                {t('swap.priceImpact')}
                              </span>
                              <span
                                className={`text-[11px] font-black ${
                                  (Number(
                                    currentQuote.data?.priceImpact ??
                                      currentQuote.data?.priceImpactPercent
                                  ) || 0) > 5
                                    ? 'text-red-500'
                                    : (Number(
                                          currentQuote.data?.priceImpact ??
                                            currentQuote.data?.priceImpactPercent
                                        ) || 0) > 2
                                      ? 'text-yellow-500'
                                      : 'text-green-500'
                                }`}
                              >
                                {(
                                  Number(
                                    currentQuote.data?.priceImpact ??
                                      currentQuote.data?.priceImpactPercent
                                  ) || 0
                                ).toFixed(2)}
                                %
                              </span>
                            </div>

                            {/* Max Slippage */}
                            <div className="flex items-center justify-between py-2 border-b border-white/5">
                              <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                                {t('swap.maxSlippage')}
                              </span>
                              <button
                                onClick={() => setIsSettingsOpen(true)}
                                className="flex items-center gap-1.5 group"
                                title="Open swap settings"
                              >
                                <span className="text-[11px] font-black text-primary">
                                  {isDynamicSlippage
                                    ? t('swap.autoSlippage', { pct: userSlippageTolerance })
                                    : `${userSlippageTolerance}%`}
                                </span>
                                <Settings
                                  size={11}
                                  className="text-muted group-hover:text-brand transition-colors"
                                />
                              </button>
                            </div>

                            {/* Network Fee */}
                            <div className="flex items-center justify-between py-2 border-b border-white/5">
                              <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                                {t('swap.networkFee')}
                              </span>
                              <span className="text-[11px] font-black text-primary">
                                ~0.00001 XLM
                              </span>
                            </div>
                          </>
                        )}

                      {/* EVM Swap Quote Details */}
                      {(actionType === 'SWAP' || currentQuote.source === 'FUSION_PLUS') &&
                        !isStellar(fromChainId) && (
                          <>
                            <div className="flex items-center justify-between py-2 border-b border-white/5">
                              <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                                {t('swap.maxSlippage')}
                              </span>
                              <button
                                onClick={() => setIsSettingsOpen(true)}
                                className="flex items-center gap-1.5 group"
                                title="Open swap settings"
                              >
                                <span
                                  className={`text-[11px] font-black ${isGasless && showFusionScreen ? 'text-green-500' : 'text-primary'}`}
                                >
                                  {isGasless && showFusionScreen
                                    ? t('swap.none')
                                    : isDynamicSlippage
                                      ? t('swap.autoSlippage', { pct: userSlippageTolerance })
                                      : `${userSlippageTolerance}%`}
                                </span>
                                <Settings
                                  size={11}
                                  className="text-muted group-hover:text-brand transition-colors"
                                />
                              </button>
                            </div>

                            {actionType === 'SWAP' && (
                              <>
                                <div className="flex items-center justify-between py-2 border-b border-white/5 gap-2">
                                  <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                                    {isGasless &&
                                    gaslessRoute === 'pimlico_uniswap' &&
                                    isSameChainEvm
                                      ? `${t('swap.networkFee')} (${t('swap.gasStation')})`
                                      : t('swap.networkFee')}
                                  </span>
                                  {isGasless && showFusionScreen ? (
                                    <div className="flex items-center gap-2">
                                      {currentQuote.data?.networkFee &&
                                        currentQuote.data.networkFee > 0 && (
                                          <span className="text-[11px] font-black text-muted line-through opacity-60">
                                            ~{currentQuote.data.networkFee.toFixed(6)}{' '}
                                            {fromChainConfig?.nativeCurrency.symbol}
                                          </span>
                                        )}
                                      <span className="text-[11px] font-black text-green-500">
                                        {t('swap.free')}
                                      </span>
                                    </div>
                                  ) : isGasless &&
                                    gaslessRoute === 'pimlico_uniswap' &&
                                    isSameChainEvm ? (
                                    <div className="text-right min-w-0">
                                      {isGasStationEstimating ? (
                                        <span className="text-[11px] font-black text-muted">
                                          Estimating...
                                        </span>
                                      ) : gasStationEstimate ? (
                                        <>
                                          <span className="text-[11px] font-black text-[var(--color-text-primary)] block">
                                            ~{gasStationEstimate.totalGasFeeFormatted}{' '}
                                            {gasStationEstimate.gasTokenSymbol}
                                          </span>
                                          {gasStationEstimate.surchargePercent > 0 && (
                                            <span className="text-[10px] font-semibold text-[var(--color-text-muted)] block">
                                              {t('swap.gasStationInclFee', {
                                                pct: gasStationEstimate.surchargePercent,
                                              })}
                                            </span>
                                          )}
                                        </>
                                      ) : currentQuote.data?.networkFee &&
                                        currentQuote.data.networkFee > 0 ? (
                                        <span className="text-[11px] font-black text-[var(--color-text-primary)] block">
                                          ~{(currentQuote.data.networkFee * 1.1).toFixed(6)}{' '}
                                          {fromChainConfig?.nativeCurrency.symbol}
                                        </span>
                                      ) : (
                                        <span className="text-[11px] font-black text-[var(--color-text-muted)]">
                                          —
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-[11px] font-black text-primary">
                                      {currentQuote.data?.networkFee &&
                                      currentQuote.data.networkFee > 0
                                        ? `~${currentQuote.data.networkFee.toFixed(6)} ${fromChainConfig?.nativeCurrency.symbol}`
                                        : '—'}
                                    </span>
                                  )}
                                </div>
                              </>
                            )}
                          </>
                        )}
                      {actionType === 'BRIDGE' && (
                        <>
                          {currentQuote.source === 'FUSION_PLUS' &&
                            currentQuote.data &&
                            (() => {
                              const q = currentQuote.data;
                              const preset = (q.recommended_preset ||
                                'fast') as keyof FusionQuote['presets'];
                              const presetData = q.presets?.[preset];
                              const totalTime = presetData
                                ? presetData.startAuctionIn + presetData.auctionDuration
                                : 180;
                              const formattedTime =
                                totalTime < 60
                                  ? `${totalTime}s`
                                  : `${Math.round(totalTime / 60)} min`;
                              return (
                                <>
                                  <div className="flex items-center justify-between py-2 border-b border-white/5">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                                      {t('swap.priceImpact')}
                                    </span>
                                    <span
                                      className={`text-[11px] font-black ${q.priceImpactPercent > 2 ? 'text-orange-500' : 'text-primary'}`}
                                    >
                                      {q.priceImpactPercent > 0
                                        ? q.priceImpactPercent > 5
                                          ? `${q.priceImpactPercent.toFixed(2)}% High`
                                          : `${q.priceImpactPercent.toFixed(2)}%`
                                        : '0.00%'}
                                    </span>
                                  </div>

                                  <div className="flex items-center justify-between py-2 border-b border-white/5">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                                      {t('swap.protocolFee')}
                                    </span>
                                    <span className="text-[11px] font-black text-primary">
                                      {q.fee?.bps ? `${(q.fee.bps / 100).toFixed(2)}%` : '0.30%'}
                                    </span>
                                  </div>

                                  <div className="flex items-center justify-between py-2 border-b border-white/5">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                                      {t('swap.estimatedFee')}
                                    </span>
                                    <span className="text-[11px] font-black text-primary">
                                      {(() => {
                                        try {
                                          const feeRaw =
                                            presetData?.tokenFee ||
                                            presetData?.costInDstToken ||
                                            '0';
                                          const addr = q.feeToken?.toLowerCase();

                                          const feeTokenInfo = (() => {
                                            if (!addr) {
                                              return {
                                                symbol: buyAssetSymbol,
                                                decimals: selectedBuyAsset?.decimals || 18,
                                                price:
                                                  q.prices?.usd?.toToken || q.prices?.usd?.dstToken,
                                              };
                                            }
                                            if (
                                              selectedSellAsset?.address?.toLowerCase() === addr
                                            ) {
                                              return {
                                                symbol: sellAssetSymbol,
                                                decimals: selectedSellAsset.decimals || 18,
                                                price:
                                                  q.prices?.usd?.fromToken ||
                                                  q.prices?.usd?.srcToken,
                                              };
                                            }
                                            if (selectedBuyAsset?.address?.toLowerCase() === addr) {
                                              return {
                                                symbol: buyAssetSymbol,
                                                decimals: selectedBuyAsset.decimals || 18,
                                                price:
                                                  q.prices?.usd?.toToken || q.prices?.usd?.dstToken,
                                              };
                                            }
                                            const found = swapAssets.find(
                                              a => a.address?.toLowerCase() === addr
                                            );
                                            if (found) {
                                              return {
                                                symbol: found.symbol,
                                                decimals: found.decimals || 18,
                                                price:
                                                  (found as any).price || (found as any).priceUSD,
                                              };
                                            }
                                            const destTokens = getTokensForChain(toChainId);
                                            const foundDest = destTokens.find(
                                              t => t.address?.toLowerCase() === addr
                                            );
                                            if (foundDest) {
                                              return {
                                                symbol: foundDest.symbol,
                                                decimals: foundDest.decimals || 18,
                                                price:
                                                  (foundDest as any).price ||
                                                  (foundDest as any).priceUSD,
                                              };
                                            }
                                            if (
                                              addr === '0xd6df932a45c0f255f85145f286ea0b292b21c90b'
                                            ) {
                                              return {
                                                symbol: 'ARB',
                                                decimals: 18,
                                                price:
                                                  q.prices?.usd?.fromToken ||
                                                  q.prices?.usd?.srcToken ||
                                                  0.9,
                                              };
                                            }
                                            return {
                                              symbol: buyAssetSymbol,
                                              decimals: selectedBuyAsset?.decimals || 18,
                                              price:
                                                q.prices?.usd?.toToken || q.prices?.usd?.dstToken,
                                            };
                                          })();

                                          const feeDec = feeTokenInfo.decimals;
                                          const feeValue = parseFloat(
                                            ethers.formatUnits(feeRaw, feeDec)
                                          );
                                          const feeTokenPrice = parseFloat(
                                            feeTokenInfo.price || '0'
                                          );

                                          const feeFormatted =
                                            feeValue >= 0.0001
                                              ? feeValue.toFixed(4)
                                              : feeValue.toFixed(6);

                                          const feeUsd =
                                            feeTokenPrice > 0 ? feeValue * feeTokenPrice : 0;
                                          const feeUsdFormatted =
                                            feeUsd > 0
                                              ? ` (~$${feeUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })})`
                                              : '';

                                          return `${feeFormatted} ${feeTokenInfo.symbol}${feeUsdFormatted}`;
                                        } catch (err) {
                                          console.error('Failed to calculate token fee:', err);
                                          return '—';
                                        }
                                      })()}
                                    </span>
                                  </div>

                                  <div className="flex items-center justify-between py-2 border-b border-white/5">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                                      Est. Time
                                    </span>
                                    <span className="text-[11px] font-black text-primary">
                                      ~{formattedTime}
                                    </span>
                                  </div>
                                </>
                              );
                            })()}

                          {currentQuote.source === 'NEAR_INTENT' && currentQuote.data && (
                            <>
                              <div className="flex items-center justify-between py-2 border-b border-white/5">
                                <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                                  Est. Time
                                </span>
                                <span className="text-[11px] font-black text-primary">
                                  ~{Math.max(1, Math.round(currentQuote.data.timeEstimate / 60))}{' '}
                                  min
                                </span>
                              </div>
                              {currentQuote.data.withdrawFee && (
                                <div className="flex items-center justify-between py-2 border-b border-white/5">
                                  <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                                    Withdraw Fee
                                  </span>
                                  <span className="text-[11px] font-black text-primary">
                                    {parseFloat(
                                      ethers.formatUnits(
                                        currentQuote.data.withdrawFee || '0',
                                        selectedBuyAsset?.decimals || 18
                                      )
                                    ).toFixed(4)}{' '}
                                    {buyAssetSymbol}
                                  </span>
                                </div>
                              )}
                            </>
                          )}
                        </>
                      )}
                      {(() => {
                        const isGasStationMode =
                          gasless.isEnabled &&
                          isGasless &&
                          gaslessRoute === 'pimlico_uniswap' &&
                          isSameChainEvm;

                        let displayReceiveAmount = minimumReceived;
                        if (isGasStationMode) {
                          const baseEstimate =
                            calculatedBuyAmount &&
                            calculatedBuyAmount !== '0.00' &&
                            calculatedBuyAmount !== 'SELECT DIFFERENT PAIR'
                              ? calculatedBuyAmount
                              : minimumReceived;
                          if (gasStationEstimate?.paidInBuyToken) {
                            try {
                              const gross = ethers.parseUnits(
                                baseEstimate,
                                gasStationEstimate.gasTokenDecimals
                              );
                              const fee = BigInt(gasStationEstimate.totalGasFeeRaw);
                              displayReceiveAmount =
                                gross > fee
                                  ? ethers.formatUnits(
                                      gross - fee,
                                      gasStationEstimate.gasTokenDecimals
                                    )
                                  : '0';
                            } catch {
                              displayReceiveAmount = baseEstimate;
                            }
                          } else {
                            displayReceiveAmount = baseEstimate;
                          }
                        }

                        return (
                          <>
                            <div className="flex items-center justify-between py-2">
                              <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                                {isGasStationMode
                                  ? t('swap.estimatedReceived')
                                  : t('swap.minReceived')}
                              </span>
                              <span className="text-[12px] font-black text-brand truncate ml-2 flex-1 w-0 text-right min-w-0">
                                {portfolioUtils.formatBalance(displayReceiveAmount)}{' '}
                                {buyAssetSymbol}
                              </span>
                            </div>
                            {gasless.isEnabled &&
                              isGasless &&
                              isSameChainEvm &&
                              selectedSellAsset &&
                              !(selectedSellAsset as any).isNative && (
                                <div className="flex items-center justify-between pt-2 mt-1 border-t border-white/5 text-[11px]">
                                  <span className="text-muted">
                                    {gaslessRoute === 'fusion'
                                      ? 'Route: 0-gas Permit'
                                      : 'Route: Gas Station'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setGaslessRoute(
                                        gaslessRoute === 'fusion' ? 'pimlico_uniswap' : 'fusion'
                                      )
                                    }
                                    className="font-bold text-brand hover:opacity-80 transition-opacity"
                                  >
                                    {gaslessRoute === 'fusion'
                                      ? 'Use Gas Station instead'
                                      : 'Check 0-gas Permit quote →'}
                                  </button>
                                </div>
                              )}
                          </>
                        );
                      })()}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="relative group/action ">
            {bridgeTxStatus === 'preparing' && !isWaitingForWallet && (
              <div className="flex items-center gap-2 bg-blue-500/8 border border-blue-500/20 rounded-2xl px-4 py-2.5 mb-2 animate-in fade-in slide-in-from-top-2 duration-300">
                <span className="text-blue-400 text-sm leading-none animate-spin">⟳</span>
                <p className="text-[11px] font-semibold text-blue-400/80">
                  Building your swap order — please wait, do not close this window.
                </p>
              </div>
            )}
            {(Number(currentQuote.data?.priceImpact) > 5 ||
              (currentQuote.data?.priceImpactPercent || 0) > 5) &&
              !isLoadingExecution &&
              !isErrorState && (
                <div className="flex items-start gap-3 rounded-xl border border-yellow-500/20 bg-yellow-500/10 px-4 py-3 mb-3">
                  <div className="mt-0.5 text-yellow-500">⚠️</div>

                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-yellow-700 dark:text-yellow-300">
                      {t('swap.highPriceImpact')}
                    </p>

                    <p className="mt-1 text-xs text-yellow-700/80 dark:text-yellow-200/80">
                      {t('swap.highPriceImpactDesc')}
                    </p>
                  </div>
                </div>
              )}

            {currentQuote.error &&
              !rwa.isActive &&
              !isLoadingExecution &&
              (() => {
                const isTrustlineErr =
                  currentQuote.error === 'Trustline required' ||
                  currentQuote.error === 'Account activation required' ||
                  currentQuote.error?.toLowerCase().includes('trustline') ||
                  currentQuote.error?.toLowerCase().includes('missing a trustline');

                if (isTrustlineErr) {
                  const needsActivation = currentQuote.error === 'Account activation required';
                  return (
                    <div className="flex items-start gap-3 rounded-xl border border-blue-500/20 bg-blue-500/10 px-4 py-3 mb-3">
                      <div className="mt-0.5 text-blue-500">
                        <AlertCircle size={16} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                          {needsActivation ? 'Account Not Activated' : 'Trustline Required'}
                        </p>
                        <p className="mt-1 text-xs text-blue-700/80 dark:text-blue-200/80">
                          {needsActivation
                            ? 'Your Stellar account needs to be activated with a minimum XLM balance before receiving tokens.'
                            : `You need a ${buyAssetSymbol} trustline on Stellar to receive this asset.`}
                        </p>
                        {!needsActivation && stellarAddress && (
                          <button
                            onClick={handleUnifiedSwap}
                            disabled={isLoadingExecution}
                            className="mt-2 text-xs font-semibold text-blue-600 dark:text-blue-300 underline underline-offset-2 hover:text-blue-800 dark:hover:text-blue-100 transition-colors"
                          >
                            Add Trustline →
                          </button>
                        )}
                      </div>
                    </div>
                  );
                }

                if (!isConnected || (missingWallets && missingWallets.length > 0)) {
                  return null;
                }

                return (
                  <div className="flex items-start gap-3 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 mb-3">
                    <div className="mt-0.5 text-red-500">
                      <AlertCircle size={16} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-red-700 dark:text-red-300">
                        Quote Error
                      </p>
                      <p className="mt-1 text-xs text-red-700/80 dark:text-red-200/80">
                        {currentQuote.error}
                      </p>
                    </div>
                  </div>
                );
              })()}

            {rwa.isActive && rwa.quoteError && (
              <div className="flex items-start gap-2 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 mb-3 text-xs text-red-400">
                <AlertCircle size={16} className="shrink-0 mt-0.5" />
                <span>{rwa.quoteError}</span>
              </div>
            )}
            {rwa.isActive && rwa.quoteOk && (
              <div className="rounded-xl bg-tertiary border border-divider/40 px-4 py-3 mb-3 space-y-1.5 text-xs">
                {rwa.rateLabel && (
                  <div className="flex items-center justify-between">
                    <span className="text-muted">Rate</span>
                    <span className="font-bold text-primary">{rwa.rateLabel}</span>
                  </div>
                )}
                {rwa.feePctLabel && (
                  <div className="flex items-center justify-between">
                    <span className="text-muted">Provider Fee</span>
                    <span className="font-bold text-primary">{rwa.feePctLabel}</span>
                  </div>
                )}
                {rwa.minReceivedText && (
                  <div className="flex items-center justify-between">
                    <span className="text-muted">Min. Received</span>
                    <span className="font-bold text-brand">{rwa.minReceivedText}</span>
                  </div>
                )}
                {rwa.closedLabel && (
                  <div className="flex items-center justify-between">
                    <span className="text-muted">Market</span>
                    <span className="font-medium text-amber-400">{rwa.closedLabel}</span>
                  </div>
                )}
                {rwa.activeAsset?.termsUrl && (
                  <div className="flex items-center justify-between">
                    <span className="text-muted uppercase">{rwa.activeAsset.issuer}</span>
                    <a
                      href={rwa.activeAsset.termsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-brand hover:underline"
                    >
                      Issuer Terms
                    </a>
                  </div>
                )}
              </div>
            )}
            <ActionGuard
              title={t('wallet.connectWallet')}
              requiredWallets={requiredWallets}
              disabled={rwa.isActive ? rwa.submitting : isLoadingExecution}
            >
              <TransactionButton
                label={
                  rwa.isActive && !isWrongChain
                    ? rwa.submitting
                      ? t('swap.submittingOrder')
                      : isInsufficientBalance
                        ? `${t('swap.insufficient')} ${sellAssetSymbol}`
                        : `${rwa.side === 'buy' ? t('dashboard.buy') : 'Sell'} ${rwa.activeAsset?.symbol}`
                    : displayButtonLabel
                }
                loadingLabel={rwa.isActive ? t('swap.submittingOrder') : executionLoadingLabel}
                isLoading={rwa.isActive ? rwa.submitting : isLoadingExecution}
                isDisabled={
                  rwa.isActive && !isWrongChain
                    ? !rwa.canExecute || isInsufficientBalance
                    : isSwapDisabled
                }
                isError={
                  rwa.isActive
                    ? Boolean(rwa.quoteError) || isInsufficientBalance
                    : !!isErrorState && !isLoadingExecution
                }
                onClick={
                  isWrongChain
                    ? async () => {
                        try {
                          const provider = getProvider(WalletType.EVM);
                          if (provider) await switchOrAddChain(provider, fromChainId);
                        } catch (e) {
                          console.warn('[SwapAssets] Chain switch failed:', e);
                        }
                      }
                    : rwa.isActive
                      ? rwa.executeSwap
                      : gasless.isEnabled &&
                          (isGasless || gaslessRoute === 'fusion') &&
                          !isStellar(fromChainId) &&
                          !isStellar(toChainId) &&
                          selectedSellAsset &&
                          selectedBuyAsset
                        ? () => {
                            const sellDecimals = (selectedSellAsset as any).decimals ?? 18;
                            const rawAmt = ethers
                              .parseUnits(sellAmount || '0', sellDecimals)
                              .toString();
                            gasless.prepareGaslessSwap(
                              {
                                fromChainId: Number(fromChainId),
                                toChainId: Number(toChainId),
                                sellToken: {
                                  address: (selectedSellAsset as any).address || '',
                                  symbol: sellAssetSymbol,
                                  decimals: sellDecimals,
                                  chainId: Number(fromChainId),
                                  isNative: Boolean((selectedSellAsset as any).isNative),
                                },
                                buyToken: {
                                  address: (selectedBuyAsset as any).address || '',
                                  symbol: buyAssetSymbol,
                                  decimals: (selectedBuyAsset as any).decimals ?? 18,
                                  chainId: Number(toChainId),
                                  isNative: Boolean((selectedBuyAsset as any).isNative),
                                },
                                amount: rawAmt,
                                humanAmount: sellAmount,
                                senderAddress: evmAddress as `0x${string}`,
                                rawQuote: currentQuote.data ?? undefined,
                                preferPimlicoUniswap:
                                  gaslessRoute === 'pimlico_uniswap' ||
                                  currentQuote.source === 'EVM_SWAP',
                                resolveCalls: async () => {
                                  const tokenInPayload = {
                                    address: (selectedSellAsset as any).address || '',
                                    symbol: sellAssetSymbol,
                                    decimals: sellDecimals,
                                    chainId: Number(fromChainId),
                                    isNative: Boolean((selectedSellAsset as any).isNative),
                                  };
                                  const tokenOutPayload = {
                                    address: (selectedBuyAsset as any).address || '',
                                    symbol: buyAssetSymbol,
                                    decimals: (selectedBuyAsset as any).decimals ?? 18,
                                    chainId: Number(toChainId),
                                    isNative: Boolean((selectedBuyAsset as any).isNative),
                                  };
                                  const evmQuote =
                                    currentQuote.source === 'EVM_SWAP' && currentQuote.data
                                      ? (currentQuote.data as any)
                                      : await getSwapQuote(Number(fromChainId), {
                                          tokenIn: {
                                            ...tokenInPayload,
                                            name: sellAssetSymbol,
                                            balance: '0',
                                            logoUri: null,
                                          },
                                          tokenOut: {
                                            ...tokenOutPayload,
                                            name: buyAssetSymbol,
                                            balance: '0',
                                            logoUri: null,
                                          },
                                          amount: sellAmount,
                                          recipient: evmAddress,
                                          slippage: userSlippageTolerance.toString(),
                                        });
                                  const txs = await prepareSwapTransaction({
                                    chainId: Number(fromChainId),
                                    quote: evmQuote,
                                    tokenIn: tokenInPayload,
                                    tokenOut: tokenOutPayload,
                                    amount: sellAmount,
                                    senderAddress: evmAddress,
                                    slippageTolerance: userSlippageTolerance,
                                  });
                                  return txs
                                    .filter(tx => tx && tx.to && tx.data)
                                    .map(tx => ({
                                      to: tx.to as `0x${string}`,
                                      data: tx.data as `0x${string}`,
                                      value: BigInt(tx.value || '0'),
                                    }));
                                },
                              },
                              getProvider(WalletType.EVM)
                            );
                          }
                        : handleUnifiedSwap
                }
                className={`relative z-10 ${isErrorState && !isLoadingExecution ? ' border-t-red-500/20 mt-5' : 'mt-5'}`}
              />
            </ActionGuard>

            {rwa.isActive && (
              <>
                <AttestationModal
                  open={rwa.showAttestation}
                  country={rwa.country}
                  onAccept={rwa.acceptAttestation}
                  onDecline={() => rwa.setShowAttestation(false)}
                />
                <OrderProgressModal
                  record={rwa.activeOrder}
                  onClose={() => rwa.setActiveOrder(null)}
                />
              </>
            )}
          </div>
        </div>
      )}

      {showFusionScreen && currentQuote.data && !isLoadingExecution && (
        <FusionQuoteScreen
          quote={currentQuote.data}
          chainId={fromChainId}
          sellAsset={selectedSellAsset}
          buyAsset={selectedBuyAsset}
          onBack={() => {
            setShowFusionScreen(false);
          }}
          loading={isFusionLoading}
          fusionStatus={
            executionCurrentStep === 'approving' || executionCurrentStep === 'signing'
              ? executionCurrentStep
              : 'idle'
          }
          error={swapError || bridgeErrorMsg}
          txHash={swapTxHash}
          onRefreshQuote={undefined}
          onConfirm={async preset => {
            setIsFusionLoading(true);

            try {
              const hash = await performFusionSwap(
                selectedSellAsset as any,
                selectedBuyAsset as any,
                sellAmount,
                preset,
                setSwapProgressStatus,
                currentQuote.data,
                () => setBridgeTxStatus('signing')
              );
              handleReset();
              showToast({
                type: 'EVM_SWAP',
                title: 'Order Submitted',
                message: `Gasless order for ${sellAmount} ${sellAssetSymbol} submitted successfully.`,
              });
              if (hash) {
                useTransactionModalStore.getState().openModal({
                  status: 'success',
                  type: 'Swap',
                  hash,
                  explorerUrl: fromChainConfig?.blockExplorerUrl
                    ? `${fromChainConfig.blockExplorerUrl}/tx/${hash}`
                    : undefined,
                  networkName: fromChainConfig?.name,
                  isStellar: false,
                });
              }
            } catch (err) {
              console.error('Fusion swap failed:', err);
              const errMsg = parseSwapError(err);
              if (errMsg === 'User cancelled the transaction') {
                resetLoadingState();
                return;
              }
              setBridgeErrorMsg(errMsg);
              resetLoadingState();
              setBridgeTxStatus('error');
              useTransactionModalStore.getState().openModal({
                status: 'error',
                type: 'Swap',
                error: errMsg,
                isStellar: false,
              });
              showToast({
                type: 'EVM_SWAP',
                title: 'Swap Failed',
                message: errMsg,
                dontSave: true,
              });
            } finally {
              setIsFusionLoading(false);
            }
          }}
        />
      )}
      <SlippageSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        userSlippageTolerance={userSlippageTolerance}
        setUserSlippageTolerance={setUserSlippageTolerance}
        isStellar={isStellar(fromChainId) || isStellar(toChainId)}
        showSameChainProvider={isSameChainEvm}
        sameChainProvider={gaslessRoute}
        setSameChainProvider={setGaslessRoute}
      />
      <ActivationModal />
      <GaslessSwapModal
        isOpen={gasless.isModalOpen}
        phase={gasless.phase}
        quote={gasless.quote}
        signingRequest={gasless.signingRequest}
        statusResult={gasless.statusResult}
        error={gasless.error}
        shouldFallbackToNormal={gasless.shouldFallbackToNormal}
        isWaitingOnMobileApp={gasless.isWaitingOnMobileApp}
        onConfirm={() =>
          gasless.confirmAndSign(getProvider(WalletType.EVM), evmAddress as `0x${string}`)
        }
        onFallbackToNormal={() => {
          setIsGasless(false);
          gasless.reset();
        }}
        onClose={gasless.reset}
      />
      <GasStationInfoModal
        isOpen={isGasStationInfoOpen}
        onClose={() => setIsGasStationInfoOpen(false)}
        isEnabled={isGasless}
        onToggle={enabled => setIsGasless(enabled)}
        chainName={fromChainConfig?.name}
        chainIcon={fromChainConfig?.logoURI}
        nativeSymbol={fromChainConfig?.nativeCurrency?.symbol}
        estimatedFeeText={
          gasStationEstimate
            ? `~${gasStationEstimate.totalGasFeeFormatted} ${gasStationEstimate.gasTokenSymbol}`
            : currentQuote.data?.networkFee && currentQuote.data.networkFee > 0
              ? `~${(currentQuote.data.networkFee * 1.1).toFixed(6)} ${fromChainConfig?.nativeCurrency.symbol}`
              : undefined
        }
      />
    </PageLayout>
  );
};

export default SwapAssets;
