import { useCallback, useEffect, useRef, useState } from 'react';

import { ethers } from 'ethers';

import { notifyWalletSignRequest } from '../../../../../utils/walletConnectUtils';
import { WalletType } from '../../../../walletconnect/constants/Wallet';
import { usePortfolioStore } from '../../../../walletconnect/store/portfolioStore';
import { simulateSwapTransaction } from '../../../service/evmSimulationService';
import { storeSwapOrder } from '../../../service/evmTransactionStatusService';
import {
  type TokenInfo,
  fetchSingleTokenBalance,
  getTokensForChain,
} from '../../../service/tokenListService';
import { getChainById, isEvmChain } from '../../../utils/Chainregistry';
import { getEVMNetworkConfig } from '../../../utils/evmUtils';
import { simulateEVMTransaction } from '../../../utils/evmUtils';
import { rpcManager } from '../../../utils/rpcProvider';
import { executeSwap } from '../execution/evmSwapExecutor';
import { execute1InchFusionSwap } from '../execution/fusionSwapExecutor';
import { prepareSwapTransaction } from '../services/evmSwapService';
import { build1InchFusionOrder, submit1InchFusionOrder } from '../services/fusionOrderService';
import type { FusionQuote, SwapQuote } from '../types/swap.types';
import { toPlainString } from '../utils/swapAmountUtils';
import { matchesAddress } from '../utils/swapAssetUtils';
import { parseSwapError } from '../utils/swapErrorHandler';

export { toPlainString };

interface UseEvmSwapProps {
  chainId: number | string;
  senderAddress: string;
  getProvider: (type: WalletType) => any;
}

interface UseEvmSwapState {
  txHash: string | null;
  assets: TokenInfo[];
  loading: boolean;
  error: string | null;
  isFetchingAssets: boolean;
  quoteLoading: boolean;
  isGasless: boolean;
  userSlippageTolerance: number;
  recommendedSlippage: string | null;
}

interface UseEvmSwapActions {
  fetchTokenList: () => void;
  updateTokenBalances: (sellToken?: TokenInfo, buyToken?: TokenInfo) => Promise<void>;

  performSwap: (
    quote: any,
    sellAsset: TokenInfo,
    buyAsset: TokenInfo,
    sellAmount: string,
    slippageTolerance: number,
    onBeforeSign?: () => void,
    onProgress?: (step: 'approving' | 'signing') => void
  ) => Promise<string>;

  performFusionSwap: (
    sellAsset: TokenInfo,
    buyAsset: TokenInfo,
    sellAmount: string,
    preset?: string,
    onProgress?: (step: 'approving' | 'signing') => void,
    currentFusionQuote?: any,
    onBeforeSign?: () => void
  ) => Promise<string>;

  setGasless: (enabled: boolean) => void;
  setUserSlippageTolerance: (slippage: number) => void;
  setRecommendedSlippage: (slippage: string | null) => void;
  reset: () => void;
}

export const useEvmSwap = ({
  chainId,
  senderAddress,
  getProvider,
}: UseEvmSwapProps): UseEvmSwapState & UseEvmSwapActions => {
  const [state, setState] = useState<UseEvmSwapState>({
    txHash: null,
    assets: [],
    loading: false,
    error: null,
    isFetchingAssets: false,
    quoteLoading: false,
    isGasless: false,
    userSlippageTolerance: 1.0,
    recommendedSlippage: null,
  });

  const isSubmittingRef = useRef(false);
  const activeSwapId = useRef<string | null>(null);
  const quoteAbortController = useRef<AbortController | null>(null);
  const latestQuoteRequestId = useRef<number>(0);
  const isMounted = useRef<boolean>(true);
  const balanceUpdateTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      quoteAbortController.current?.abort();
      if (balanceUpdateTimeoutRef.current) {
        clearTimeout(balanceUpdateTimeoutRef.current);
      }
    };
  }, []);

  const updateState = useCallback((updates: Partial<UseEvmSwapState>) => {
    if (!isMounted.current) return;
    setState(prev => ({ ...prev, ...updates }));
  }, []);

  const fetchTokenList = useCallback(() => {
    if (!chainId || !isEvmChain(chainId)) {
      updateState({
        error: 'Unsupported network for EVM swap',
        assets: [],
        isFetchingAssets: false,
      });
      return;
    }

    updateState({ isFetchingAssets: true, error: null });

    try {
      const tokens = getTokensForChain(chainId);
      if (!tokens.length) {
        updateState({
          error: 'No tokens available for this network',
          assets: [],
          isFetchingAssets: false,
        });
        return;
      }

      const storeAssets = usePortfolioStore.getState().assets;
      const tokensWithBalances = tokens.map(token => {
        const storeAsset = storeAssets.find(
          a =>
            String(a.chainId) === String(chainId) &&
            a.symbol?.toUpperCase() === token.symbol?.toUpperCase() &&
            (token.isNative ? a.isNative : matchesAddress(a, token.address))
        );
        return {
          ...token,
          balance:
            storeAsset && storeAsset.balance !== null
              ? toPlainString(storeAsset.balance)
              : undefined,
        };
      });

      updateState({ assets: tokensWithBalances, isFetchingAssets: false });
    } catch (err) {
      console.error('Failed to load token list:', err);
      updateState({
        error: 'Failed to load token list',
        assets: [],
        isFetchingAssets: false,
      });
    }
  }, [chainId, updateState]);

  useEffect(() => {
    const handleAssetsRegistered = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail && String(detail.chainId) === String(chainId)) {
        fetchTokenList();
      }
    };

    globalThis.addEventListener('dynamic_assets_registered', handleAssetsRegistered);
    return () => {
      globalThis.removeEventListener('dynamic_assets_registered', handleAssetsRegistered);
    };
  }, [chainId, fetchTokenList]);

  const updateTokenBalances = useCallback(
    async (sellToken?: TokenInfo, buyToken?: TokenInfo) => {
      if (!senderAddress || !chainId) return;

      const rawTokens = [sellToken, buyToken].filter(
        (t): t is TokenInfo => !!t && (!t.chainId || String(t.chainId) === String(chainId))
      );
      const seen = new Set<string>();
      const tokensToFetch = rawTokens.filter(t => {
        const key = (t.isNative ? 'native' : t.address || '').toLowerCase();
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      if (tokensToFetch.length === 0) return;

      try {
        const portfolioState = usePortfolioStore.getState();
        const storeAssets = portfolioState.assets || [];
        let provider: any;
        try {
          provider = getProvider(WalletType.EVM);
        } catch {
          provider = undefined;
        }

        let ethersProvider: ethers.BrowserProvider | null = null;
        let providerMatchesChain = false;
        if (provider) {
          try {
            ethersProvider = new ethers.BrowserProvider(provider);
            const network = await ethersProvider.getNetwork();
            providerMatchesChain = Number(network.chainId) === Number(chainId);
          } catch {
            ethersProvider = null;
            providerMatchesChain = false;
          }
        }

        const syncPortfolioBalance = (
          token: TokenInfo,
          bal: string,
          existing?: (typeof storeAssets)[number]
        ) => {
          if (typeof portfolioState.updateAsset !== 'function') return;
          const numericBal = parseFloat(bal);
          if (!Number.isFinite(numericBal)) return;
          const numChainId = Number(chainId);
          if (existing) {
            if (existing.balance !== numericBal) {
              portfolioState.updateAsset({ ...existing, balance: numericBal });
            }
            return;
          }
          if (numericBal > 0) {
            const config = getEVMNetworkConfig(chainId);
            portfolioState.updateAsset({
              id: `evm-${numChainId}-${token.address}`,
              symbol: token.symbol,
              name: token.name,
              image: token.logoURI || '',
              balance: numericBal,
              current_price: 0,
              price_change_percentage_24h: 0,
              chainId: numChainId,
              chainName: config.name,
              chainType: 'evm',
              address: token.address,
              decimals: token.decimals,
              isNative: token.isNative,
            });
          }
        };

        const updates = await Promise.all(
          tokensToFetch.map(async token => {
            const storeAsset = storeAssets.find(
              a =>
                String(a.chainId) === String(chainId) &&
                a.symbol?.toUpperCase() === token.symbol?.toUpperCase() &&
                (token.isNative ? a.isNative : matchesAddress(a, token.address))
            );

            if (ethersProvider && providerMatchesChain) {
              try {
                const liveBal = await fetchSingleTokenBalance(
                  senderAddress,
                  ethersProvider,
                  token.address,
                  !!token.isNative,
                  token.decimals
                );
                syncPortfolioBalance(token, liveBal, storeAsset);
                return { token, address: token.address, balance: liveBal };
              } catch (err) {
                console.warn(`Provider balance fetch failed for ${token.symbol}:`, err);
              }
            }

            if (storeAsset && storeAsset.balance !== null && storeAsset.balance !== undefined) {
              const storeBal = toPlainString(storeAsset.balance);
              if (storeBal !== '0') {
                return { token, address: token.address, balance: storeBal };
              }
            }

            try {
              const config = getEVMNetworkConfig(chainId);
              const rpcBal = await rpcManager.fetchWithFallback(
                chainId,
                config.rpcUrls,
                async rpcProvider =>
                  fetchSingleTokenBalance(
                    senderAddress,
                    rpcProvider,
                    token.address,
                    !!token.isNative,
                    token.decimals
                  )
              );

              syncPortfolioBalance(token, rpcBal, storeAsset);
              return { token, address: token.address, balance: rpcBal };
            } catch (err) {
              console.error(`Final RPC fallback failed for ${token.symbol}:`, err);
            }

            return { token, address: token.address, balance: '0' };
          })
        );

        if (!isMounted.current) return;

        setState(prev => {
          const newAssets = [...prev.assets];
          let hasChanges = false;

          updates.forEach(({ token, address, balance }) => {
            const index = newAssets.findIndex(
              a =>
                matchesAddress(a, address) ||
                (a.address && a.address.toLowerCase() === address.toLowerCase())
            );
            if (index !== -1) {
              if (newAssets[index].balance !== balance) {
                newAssets[index] = { ...newAssets[index], balance };
                hasChanges = true;
              }
            } else if (address) {
              newAssets.push({ ...token, balance });
              hasChanges = true;
            }
          });

          return hasChanges ? { ...prev, assets: newAssets } : prev;
        });
      } catch (err) {
        console.error('Balance update process failed:', err);
      }
    },
    [chainId, senderAddress, getProvider]
  );

  const performSwap = useCallback(
    async (
      quote: SwapQuote,
      sellAsset: TokenInfo,
      buyAsset: TokenInfo,
      sellAmount: string,
      slippageTolerance: number,
      onBeforeSign?: () => void,
      onProgress?: (step: 'approving' | 'signing') => void
    ): Promise<string> => {
      if (isSubmittingRef.current) throw new Error('Transaction is already in progress');

      const swapId = Date.now().toString();
      activeSwapId.current = swapId;
      isSubmittingRef.current = true;
      updateState({ loading: true, error: null, txHash: null });

      try {
        if (!quote) throw new Error('No quote available');
        if (!senderAddress) throw new Error('No wallet connected');

        const hash = await executeSwap(
          chainId,
          quote,
          sellAsset,
          buyAsset,
          senderAddress,
          sellAmount,
          slippageTolerance,
          {
            prepareSwapTransaction,
            simulateEVMTransaction,
            getProvider,
          },
          approvalHash => {
            storeSwapOrder({
              txHash: approvalHash,
              walletAddress: senderAddress,
              provider: 'EVMTX',
              fromChain: getChainById(chainId)?.symbol || '',
              fromToken: sellAsset.symbol,
              toChain: getChainById(buyAsset.chainId || chainId)?.symbol || '',
              toToken: buyAsset.symbol,
              amountIn: sellAmount,
              amountOut: quote.outputAmount,
              txType: 'Token Approval',
            } as any).catch(err =>
              console.error('Failed to store swap approval order on backend:', err)
            );
          },
          swapHash => {
            storeSwapOrder({
              txHash: swapHash,
              walletAddress: senderAddress,
              provider: quote.provider || 'UNISWAP',
              fromChain: getChainById(chainId)?.symbol || '',
              fromToken: sellAsset.symbol,
              toChain: getChainById(buyAsset.chainId || chainId)?.symbol || '',
              toToken: buyAsset.symbol,
              amountIn: sellAmount,
              amountOut: quote.outputAmount,
              txType: 'Swap',
            } as any).catch(err => console.error('Failed to store swap order on backend:', err));
          },
          () => {
            onBeforeSign?.();
            notifyWalletSignRequest(buyAsset.symbol).catch(console.error);
          },
          onProgress
        );

        if (activeSwapId.current === swapId) {
          updateState({ txHash: hash, loading: false });
        }

        if (balanceUpdateTimeoutRef.current) clearTimeout(balanceUpdateTimeoutRef.current);
        balanceUpdateTimeoutRef.current = setTimeout(() => {
          if (isMounted.current) {
            updateTokenBalances(sellAsset, buyAsset);
          }
        }, 5000);

        return hash;
      } catch (err: any) {
        const errorMsg = parseSwapError(err);
        if (activeSwapId.current === swapId) {
          updateState({ error: errorMsg, loading: false, txHash: null });
        }
        throw new Error(errorMsg);
      } finally {
        isSubmittingRef.current = false;
        if (activeSwapId.current === swapId) {
          activeSwapId.current = null;
        }
      }
    },
    [chainId, senderAddress, getProvider, updateTokenBalances, updateState]
  );

  const performFusionSwap = useCallback(
    async (
      sellAsset: TokenInfo,
      buyAsset: TokenInfo,
      sellAmount: string,
      preset?: string,
      onProgress?: (step: 'approving' | 'signing') => void,
      currentFusionQuote?: FusionQuote | null,
      onBeforeSign?: () => void
    ): Promise<string> => {
      if (isSubmittingRef.current) throw new Error('Transaction is already in progress');

      const fQuote = currentFusionQuote;
      const swapId = Date.now().toString();
      activeSwapId.current = swapId;
      isSubmittingRef.current = true;
      updateState({ loading: true, error: null, txHash: null });

      try {
        if (!fQuote) throw new Error('No fusion quote available');
        if (!senderAddress) throw new Error('No wallet connected');

        const hash = await execute1InchFusionSwap(
          chainId,
          fQuote,
          preset || 'fast',
          senderAddress,
          sellAsset,
          buyAsset,
          sellAmount,
          {
            simulateSwapTransaction,
            build1InchFusionOrder,
            submit1InchFusionOrder,
            getProvider,
          },
          onProgress,
          approvalHash => {
            storeSwapOrder({
              txHash: approvalHash,
              walletAddress: senderAddress,
              provider: 'EVMTX',
              fromChain: getChainById(chainId)?.symbol,
              fromToken: sellAsset.symbol,
              toChain: getChainById(buyAsset.chainId || chainId)?.symbol,
              toToken: buyAsset.symbol,
              quoteId: fQuote.quoteId,
              amountIn: sellAmount,
              amountOut:
                fQuote.toTokenAmount || fQuote.dstTokenAmount
                  ? ethers.formatUnits(
                      fQuote.toTokenAmount || fQuote.dstTokenAmount || '0',
                      buyAsset.decimals || 18
                    )
                  : '0',
              txType: 'Token Approval',
            } as any).catch(backendErr =>
              console.error('Failed to store fusion swap approval order on backend:', backendErr)
            );
          },
          () => {
            onBeforeSign?.();
            notifyWalletSignRequest(buyAsset.symbol).catch(console.error);
          }
        );

        const isCrossChain = String(chainId) !== String(buyAsset.chainId || chainId);
        try {
          await storeSwapOrder({
            txHash: hash,
            walletAddress: senderAddress,
            provider: isCrossChain ? 'ONEINCH_FUSION_PLUS' : 'ONEINCH_FUSION',
            fromChain: getChainById(chainId)?.symbol,
            fromToken: sellAsset.symbol,
            toChain: getChainById(buyAsset.chainId || chainId)?.symbol,
            toToken: buyAsset.symbol,
            quoteId: fQuote.quoteId,
            amountIn: sellAmount,
            amountOut:
              fQuote.toTokenAmount || fQuote.dstTokenAmount
                ? ethers.formatUnits(
                    fQuote.toTokenAmount || fQuote.dstTokenAmount || '0',
                    buyAsset.decimals || 18
                  )
                : '0',
            txType: 'Swap',
          } as any);
        } catch (backendErr) {
          console.error('Failed to store fusion swap order on backend:', backendErr);
        }

        if (activeSwapId.current === swapId) {
          updateState({ txHash: hash, loading: false });
        }

        if (balanceUpdateTimeoutRef.current) clearTimeout(balanceUpdateTimeoutRef.current);
        balanceUpdateTimeoutRef.current = setTimeout(() => {
          if (isMounted.current) {
            updateTokenBalances(sellAsset, buyAsset);
          }
        }, 8000);

        return hash;
      } catch (err: any) {
        const errorMsg = parseSwapError(err);
        if (activeSwapId.current === swapId) {
          updateState({ error: errorMsg, loading: false, txHash: null });
        }
        throw new Error(errorMsg);
      } finally {
        isSubmittingRef.current = false;
        if (activeSwapId.current === swapId) {
          activeSwapId.current = null;
        }
      }
    },
    [chainId, senderAddress, getProvider, updateTokenBalances, updateState]
  );

  const reset = useCallback(() => {
    activeSwapId.current = null;
    isSubmittingRef.current = false;
    latestQuoteRequestId.current++;
    quoteAbortController.current?.abort();

    updateState({
      quoteLoading: false,
      error: null,
      txHash: null,
    });
  }, [updateState]);

  const setGasless = useCallback(
    (enabled: boolean) => {
      updateState({ isGasless: enabled });
    },
    [updateState]
  );

  const setUserSlippageTolerance = useCallback(
    (slippage: number) => {
      updateState({ userSlippageTolerance: slippage });
    },
    [updateState]
  );

  const setRecommendedSlippage = useCallback(
    (slippage: string | null) => {
      updateState({ recommendedSlippage: slippage });
    },
    [updateState]
  );

  return {
    ...state,
    fetchTokenList,
    updateTokenBalances,
    performSwap,
    performFusionSwap,
    setGasless,
    setUserSlippageTolerance,
    setRecommendedSlippage,
    reset,
  };
};
