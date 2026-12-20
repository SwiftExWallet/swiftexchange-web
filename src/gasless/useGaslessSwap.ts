import { useCallback, useEffect, useRef, useState } from 'react';

import {
  detectWalletCapabilities,
  ensureWalletChain,
  isFusionChainSupported,
  isPimlico7702ChainSupported,
  toHexChainId,
  withTimeout,
} from './capabilities';
import { GASLESS_CONFIG } from './config';
import { createDevLocalSigner } from './devLocalSigner';
import {
  Pimlico7702Provider,
  buildErc20ApproveCall,
  getPimlicoProxyUrl,
  isAllowed7702Delegation,
} from './pimlico';
import { OneInchFusionPlusProvider } from './providers/OneInchFusionPlusProvider';
import {
  ONEINCH_LIMIT_ORDER_PROTOCOL,
  OneInchFusionProvider,
} from './providers/OneInchFusionProvider';
import type {
  Eip1193Provider,
  GaslessCall,
  GaslessExecutionPhase,
  GaslessProvider,
  GaslessQuote,
  GaslessQuoteRequest,
  GaslessSigningRequest,
  GaslessStatusResult,
  WalletCapabilities,
} from './types';

export function isGaslessFeatureEnabled(): boolean {
  return typeof import.meta !== 'undefined' && import.meta.env?.VITE_GASLESS_ENABLED === 'true';
}

const SIGN_TIMEOUT_MS = 120_000;

function isUserRejectionError(err: unknown): boolean {
  const e = err as { code?: number; message?: string };
  if (e?.code === 4001) return true;
  const msg = (e?.message || '').toLowerCase();
  return (
    msg.includes('user rejected') ||
    msg.includes('user denied') ||
    msg.includes('user cancelled') ||
    msg.includes('user_rejected')
  );
}

export interface UseGaslessSwapState {
  isEnabled: boolean;
  isModalOpen: boolean;
  phase: GaslessExecutionPhase;
  capabilities: WalletCapabilities | null;
  activeProvider: GaslessProvider | null;
  quote: GaslessQuote | null;
  signingRequest: GaslessSigningRequest | null;
  statusResult: GaslessStatusResult | null;
  error: string | null;
  /** True when gasless is not available for this wallet/chain and normal swap should be offered */
  shouldFallbackToNormal: boolean;
  /** True when user switched to mobile wallet app (WalletConnect) */
  isWaitingOnMobileApp: boolean;
}

export function useGaslessSwap() {
  const isEnabled = isGaslessFeatureEnabled();

  const [state, setState] = useState<UseGaslessSwapState>({
    isEnabled,
    isModalOpen: false,
    phase: 'idle',
    capabilities: null,
    activeProvider: null,
    quote: null,
    signingRequest: null,
    statusResult: null,
    error: null,
    shouldFallbackToNormal: false,
    isWaitingOnMobileApp: false,
  });

  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const lastRequestRef = useRef<GaslessQuoteRequest | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    const handleVisibility = () => {
      if (!mountedRef.current) return;
      setState(prev =>
        prev.phase === 'waiting_for_signature'
          ? { ...prev, isWaitingOnMobileApp: document.visibilityState === 'hidden' }
          : prev
      );
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }
    return () => {
      mountedRef.current = false;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, []);

  const reset = useCallback(() => {
    if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    setState({
      isEnabled,
      isModalOpen: false,
      phase: 'idle',
      capabilities: null,
      activeProvider: null,
      quote: null,
      signingRequest: null,
      statusResult: null,
      error: null,
      shouldFallbackToNormal: false,
      isWaitingOnMobileApp: false,
    });
  }, [isEnabled]);

  const selectGaslessProvider = useCallback(
    async (
      request: GaslessQuoteRequest,
      walletProvider: Eip1193Provider
    ): Promise<{
      provider: GaslessProvider;
      capabilities: WalletCapabilities;
    }> => {
      const capabilities = await detectWalletCapabilities(
        walletProvider,
        request.senderAddress,
        request.fromChainId
      );

      // 1. If pre-built calls were passed (e.g., Uniswap batch or Send/Transfer), use Pimlico7702Provider
      if (request.calls && request.calls.length > 0) {
        const pimlico = new Pimlico7702Provider();
        const check = await pimlico.isSupported(
          request.fromChainId,
          request.sellToken,
          capabilities
        );
        if (!check.supported) {
          throw Object.assign(new Error(check.reason || 'Gasless not available for this wallet'), {
            fallbackToNormal: true,
          });
        }
        return { provider: pimlico, capabilities };
      }

      // 2. Cross-chain EVM -> 1inch Fusion+
      if (request.fromChainId !== request.toChainId) {
        const fusionPlus = new OneInchFusionPlusProvider();
        const check = await fusionPlus.isSupported(
          request.fromChainId,
          request.sellToken,
          capabilities,
          request.toChainId
        );
        if (!check.supported) {
          throw Object.assign(new Error(check.reason || 'Gasless cross-chain not supported'), {
            fallbackToNormal: true,
          });
        }
        return { provider: fusionPlus, capabilities };
      }

      // 3. Same-chain EVM -> if wallet supports Pimlico and caller prefers Pimlico/Uniswap (or native sell / non-Fusion chain),
      //    prefer Pimlico7702Provider; otherwise prefer 1inch Fusion, then Pimlico7702 fallback.
      const walletSupportsPimlico =
        capabilities.supportsPaymasterService || capabilities.supportsEip7702;

      if (
        walletSupportsPimlico &&
        (request.preferPimlicoUniswap ||
          request.calls?.length ||
          request.sellToken.isNative ||
          !isFusionChainSupported(request.fromChainId)) &&
        isPimlico7702ChainSupported(request.fromChainId)
      ) {
        const pimlico = new Pimlico7702Provider();
        const check = await pimlico.isSupported(
          request.fromChainId,
          request.sellToken,
          capabilities
        );
        if (check.supported) {
          return { provider: pimlico, capabilities };
        }
      }

      if (isFusionChainSupported(request.fromChainId) && !request.sellToken.isNative) {
        const fusion = new OneInchFusionProvider();
        const check = await fusion.isSupported(
          request.fromChainId,
          request.sellToken,
          capabilities,
          request.toChainId
        );
        if (check.supported) {
          return { provider: fusion, capabilities };
        }
      }

      if (isPimlico7702ChainSupported(request.fromChainId)) {
        const pimlico = new Pimlico7702Provider();
        const check = await pimlico.isSupported(
          request.fromChainId,
          request.sellToken,
          capabilities
        );
        if (check.supported) {
          return { provider: pimlico, capabilities };
        }
        throw Object.assign(new Error(check.reason || 'Gasless not available for this wallet'), {
          fallbackToNormal: true,
        });
      }

      throw Object.assign(new Error(`Gasless is not supported on chain ${request.fromChainId}.`), {
        fallbackToNormal: true,
      });
    },
    []
  );

  /**
   * Opens the Gasless modal, checks wallet capabilities, fetches quote, and prepares
   * the readable signing preview (does NOT prompt wallet until user clicks Confirm).
   */
  const prepareGaslessSwap = useCallback(
    async (request: GaslessQuoteRequest, walletProvider: Eip1193Provider | null) => {
      if (!isEnabled) return;
      lastRequestRef.current = request;
      if (!walletProvider || !request.senderAddress) {
        setState(prev => ({
          ...prev,
          isModalOpen: true,
          phase: 'failed',
          error: 'Please connect your EVM wallet first.',
          shouldFallbackToNormal: false,
        }));
        return;
      }

      setState(prev => ({
        ...prev,
        isModalOpen: true,
        phase: 'checking_capabilities',
        error: null,
        shouldFallbackToNormal: false,
        statusResult: null,
      }));

      try {
        await ensureWalletChain(walletProvider, request.fromChainId);

        const { provider, capabilities } = await selectGaslessProvider(request, walletProvider);
        console.info('[Gasless] Selected provider:', {
          providerId: provider.id,
          fromChainId: request.fromChainId,
          toChainId: request.toChainId,
          preferPimlicoUniswap: Boolean(request.preferPimlicoUniswap),
          capabilities,
        });
        setState(prev => ({
          ...prev,
          phase: 'quoting',
          capabilities,
          activeProvider: provider,
        }));

        let resolvedRequest = request;
        if (
          provider.id === 'pimlico_7702' &&
          (!request.calls || request.calls.length === 0) &&
          request.resolveCalls
        ) {
          const calls = await request.resolveCalls();
          resolvedRequest = { ...request, calls };
        }

        const quote = await provider.quote(resolvedRequest);
        const signingRequest = await provider.buildSigningRequest(
          quote,
          request.senderAddress,
          walletProvider,
          capabilities
        );

        // If Fusion/Fusion+ needs an on-chain approval and token doesn't support permit,
        // Pimlico 7702/5792 is required to sponsor the 1st-time approve().
        // Never allow signing & submitting an unapproved order that will 400 at 1inch.
        if (
          signingRequest.metadata.needsOnChainApproval &&
          !signingRequest.metadata.canPermit &&
          !capabilities.supportsPaymasterService &&
          !capabilities.supportsEip7702
        ) {
          throw Object.assign(
            new Error(
              'Gasless not available for this wallet: 1st-time token approval is required, and this wallet does not support EIP-7702 or ERC-7677 paymasterService.'
            ),
            { fallbackToNormal: true }
          );
        }

        if (!mountedRef.current) return;
        setState(prev => ({
          ...prev,
          phase: 'ready',
          quote,
          signingRequest,
        }));
      } catch (err: unknown) {
        if (!mountedRef.current) return;
        const e = err as { message?: string; fallbackToNormal?: boolean };
        setState(prev => ({
          ...prev,
          phase: 'failed',
          error: e?.message || 'Gasless quote failed.',
          shouldFallbackToNormal: Boolean(e?.fallbackToNormal ?? true),
        }));
      }
    },
    [isEnabled, selectGaslessProvider]
  );

  /**
   * Executes the single user signing step and submits to 1inch or Pimlico.
   */
  const confirmAndSign = useCallback(
    async (walletProvider: Eip1193Provider | null, senderAddress: `0x${string}`) => {
      const { activeProvider, signingRequest, capabilities, quote } = state;
      if (!walletProvider || !activeProvider || !signingRequest || !capabilities || !quote) {
        return;
      }

      if (Date.now() > quote.expiresAt) {
        setState(prev => ({
          ...prev,
          phase: 'failed',
          error: 'Quote expired. Please refresh or use normal swap.',
          shouldFallbackToNormal: true,
        }));
        return;
      }

      if (
        signingRequest.delegationAddress &&
        !isAllowed7702Delegation(signingRequest.delegationAddress)
      ) {
        setState(prev => ({
          ...prev,
          phase: 'failed',
          error: 'Security check failed: untrusted EIP-7702 delegation address.',
          shouldFallbackToNormal: true,
        }));
        return;
      }

      setState(prev => ({
        ...prev,
        phase: 'waiting_for_signature',
        error: null,
      }));

      try {
        await ensureWalletChain(walletProvider, signingRequest.chainId);

        // If Fusion/Fusion+ needs approval without permit AND wallet supports Pimlico 7702/5792,
        // sponsor the approve() call first via Pimlico7702Provider.
        if (
          signingRequest.metadata.needsOnChainApproval &&
          !signingRequest.metadata.canPermit &&
          (capabilities.supportsPaymasterService || capabilities.supportsEip7702)
        ) {
          const pimlico = new Pimlico7702Provider();
          const backendApproveTx = signingRequest.metadata.approveTx as
            { to: `0x${string}`; data: `0x${string}`; value?: string } | undefined;
          const approveCall = backendApproveTx
            ? {
                to: backendApproveTx.to,
                data: backendApproveTx.data,
                value: BigInt(backendApproveTx.value || '0'),
              }
            : buildErc20ApproveCall(
                quote.sellToken.address as `0x${string}`,
                ONEINCH_LIMIT_ORDER_PROTOCOL,
                BigInt(quote.sellAmountRaw)
              );
          const approveQuote = await pimlico.quote({
            fromChainId: quote.fromChainId,
            toChainId: quote.fromChainId,
            sellToken: quote.sellToken,
            buyToken: quote.buyToken,
            amount: quote.sellAmountRaw,
            humanAmount: '',
            senderAddress,
            calls: [approveCall],
          });
          const approveReq = await pimlico.buildSigningRequest(
            approveQuote,
            senderAddress,
            walletProvider,
            capabilities
          );
          const approveSignResult = await executeWalletSign(
            walletProvider,
            senderAddress,
            approveReq,
            capabilities,
            pimlico
          );
          const approveSubmitted = await pimlico.submit(
            {
              providerId: pimlico.id,
              signingRequest: approveReq,
              signature: approveSignResult.signature,
              bundleId: approveSignResult.bundleId,
            },
            walletProvider,
            capabilities
          );

          // Wait for the sponsored approve() to confirm on-chain before submitting Fusion/Fusion+ order
          let approveConfirmed = false;
          for (let attempt = 0; attempt < GASLESS_CONFIG.receiptPollMaxAttempts; attempt++) {
            if (!mountedRef.current) return;
            const approveStatus = await pimlico.getStatus(
              approveSubmitted.id,
              quote.fromChainId,
              walletProvider
            );
            if (approveStatus.phase === 'confirmed') {
              approveConfirmed = true;
              break;
            }
            if (approveStatus.phase === 'failed') {
              throw new Error(approveStatus.reason || 'Sponsored token approval failed on-chain.');
            }
            await new Promise(resolve => setTimeout(resolve, GASLESS_CONFIG.receiptPollIntervalMs));
          }
          if (!approveConfirmed) {
            throw new Error('Timed out waiting for sponsored token approval confirmation.');
          }
        }

        // If Fusion returned an EIP-2612 or Permit2 off-chain permit step, sign permit first,
        // build the real Fusion order with the permit attached, then sign the order (0 gas total!).
        let finalSigningRequest = signingRequest;
        let permitSignature: string | undefined;
        if (signingRequest.metadata.permitStep && activeProvider.id === 'oneinch_fusion') {
          const permitSignResult = await executeWalletSign(
            walletProvider,
            senderAddress,
            signingRequest,
            capabilities,
            activeProvider
          );
          permitSignature = permitSignResult.signature;
          finalSigningRequest = await (
            activeProvider as OneInchFusionProvider
          ).buildOrderAfterPermit(signingRequest, permitSignature, senderAddress);

          if (!mountedRef.current) return;
          setState(prev => ({
            ...prev,
            signingRequest: finalSigningRequest,
            phase: 'waiting_for_signature',
          }));
        }

        const signResult = await executeWalletSign(
          walletProvider,
          senderAddress,
          finalSigningRequest,
          capabilities,
          activeProvider
        );
        const signature = signResult.signature;
        const bundleId = signResult.bundleId;

        if (!mountedRef.current) return;
        setState(prev => ({
          ...prev,
          phase: 'signed',
          isWaitingOnMobileApp: false,
        }));

        const submitted = await activeProvider.submit(
          {
            providerId: activeProvider.id,
            signingRequest: finalSigningRequest,
            signature,
            bundleId,
            permitSignature,
          },
          walletProvider,
          capabilities
        );

        if (!mountedRef.current) return;
        setState(prev => ({
          ...prev,
          phase: 'submitted',
          statusResult: {
            phase: 'submitted',
            txHash: submitted.txHash,
            orderHash: submitted.orderHash,
            userOpHash: submitted.userOpHash,
          },
        }));

        // Poll for final receipt
        const poll = async (attemptsLeft: number) => {
          if (!mountedRef.current) return;
          const status = await activeProvider.getStatus(
            submitted.id,
            signingRequest.chainId,
            walletProvider
          );
          if (!mountedRef.current) return;

          if (status.phase === 'confirmed' || status.phase === 'failed' || attemptsLeft <= 0) {
            setState(prev => ({
              ...prev,
              phase: status.phase === 'failed' ? 'failed' : 'confirmed',
              statusResult: status,
              error: status.reason || null,
            }));
            return;
          }

          pollTimerRef.current = setTimeout(() => {
            poll(attemptsLeft - 1);
          }, GASLESS_CONFIG.receiptPollIntervalMs);
        };

        await poll(GASLESS_CONFIG.receiptPollMaxAttempts);
      } catch (err: unknown) {
        if (!mountedRef.current) return;
        const rejected = isUserRejectionError(err);
        const msg = rejected
          ? 'Signature cancelled in wallet.'
          : (err as { message?: string })?.message || 'Gasless transaction failed.';

        setState(prev => ({
          ...prev,
          phase: 'failed',
          isWaitingOnMobileApp: false,
          error: msg,
          shouldFallbackToNormal: !rejected,
        }));
      }
    },
    [state]
  );

  /**
   * Reusable helper so Send, Transfer, or any other module can execute
   * arbitrary sponsored calls via Pimlico7702Provider.
   */
  const executeSponsoredCalls = useCallback(
    async (params: {
      chainId: number;
      senderAddress: `0x${string}`;
      calls: GaslessCall[];
      walletProvider: Eip1193Provider;
    }) => {
      const dummyToken = {
        address: '0x0000000000000000000000000000000000000000',
        symbol: 'CALL',
        decimals: 18,
        chainId: params.chainId,
      };
      await prepareGaslessSwap(
        {
          fromChainId: params.chainId,
          toChainId: params.chainId,
          sellToken: dummyToken,
          buyToken: dummyToken,
          amount: '0',
          humanAmount: '0',
          senderAddress: params.senderAddress,
          calls: params.calls,
        },
        params.walletProvider
      );
    },
    [prepareGaslessSwap]
  );

  /**
   * DEV-ONLY helper: executes the full website gasless flow (Pimlico 7702 or Fusion/Fusion+)
   * using an in-memory local private key from the modal when WalletConnect lacks 7702 support.
   */
  const confirmWithLocalKey = useCallback(
    async (rawPrivateKey: string) => {
      if (!import.meta.env.DEV) return;
      const baseReq = lastRequestRef.current;
      if (!baseReq) {
        setState(prev => ({
          ...prev,
          phase: 'failed',
          error: 'No swap request found. Please enter an amount and click Swap first.',
        }));
        return;
      }

      setState(prev => ({
        ...prev,
        phase: 'checking_capabilities',
        error: null,
        shouldFallbackToNormal: false,
      }));

      try {
        const { account, provider: localProvider } = createDevLocalSigner(
          rawPrivateKey,
          baseReq.fromChainId
        );
        const req: GaslessQuoteRequest = {
          ...baseReq,
          senderAddress: account.address,
        };

        const { provider, capabilities } = await selectGaslessProvider(req, localProvider);
        setState(prev => ({
          ...prev,
          phase: 'quoting',
          capabilities,
          activeProvider: provider,
        }));

        let resolvedReq = req;
        if (
          provider.id === 'pimlico_7702' &&
          (!req.calls || req.calls.length === 0) &&
          req.resolveCalls
        ) {
          const calls = await req.resolveCalls();
          resolvedReq = { ...req, calls };
        }

        const quote = await provider.quote(resolvedReq);
        const signingReq = await provider.buildSigningRequest(
          quote,
          account.address,
          localProvider,
          capabilities
        );

        setState(prev => ({
          ...prev,
          phase: 'waiting_for_signature',
          quote,
          signingRequest: signingReq,
        }));

        // If Fusion/Fusion+ needs approval, execute it via Pimlico local account first
        if (signingReq.metadata.needsOnChainApproval && !signingReq.metadata.canPermit) {
          const pimlico = new Pimlico7702Provider();
          const approveCall = buildErc20ApproveCall(
            quote.sellToken.address as `0x${string}`,
            ONEINCH_LIMIT_ORDER_PROTOCOL,
            BigInt(quote.sellAmountRaw)
          );
          const approveQuote = await pimlico.quote({
            fromChainId: quote.fromChainId,
            toChainId: quote.fromChainId,
            sellToken: quote.sellToken,
            buyToken: quote.buyToken,
            amount: quote.sellAmountRaw,
            humanAmount: '',
            senderAddress: account.address,
            calls: [approveCall],
          });
          const approveReq = await pimlico.buildSigningRequest(
            approveQuote,
            account.address,
            localProvider,
            capabilities
          );
          const approveSubmitted = await pimlico.submitWithLocalAccount(account, approveReq);

          let approveConfirmed = false;
          for (let attempt = 0; attempt < GASLESS_CONFIG.receiptPollMaxAttempts; attempt++) {
            if (!mountedRef.current) return;
            const approveStatus = await pimlico.getStatus(
              approveSubmitted.id,
              quote.fromChainId,
              localProvider
            );
            if (approveStatus.phase === 'confirmed') {
              approveConfirmed = true;
              break;
            }
            if (approveStatus.phase === 'failed') {
              throw new Error(approveStatus.reason || 'Sponsored token approval failed on-chain.');
            }
            await new Promise(resolve => setTimeout(resolve, GASLESS_CONFIG.receiptPollIntervalMs));
          }
          if (!approveConfirmed) {
            throw new Error('Timed out waiting for sponsored token approval confirmation.');
          }
        }

        let submitted: { id: string; txHash?: string; orderHash?: string; userOpHash?: string };
        if (provider.id === 'pimlico_7702') {
          submitted = await (provider as Pimlico7702Provider).submitWithLocalAccount(
            account,
            signingReq
          );
        } else {
          let finalSigningReq = signingReq;
          let permitSignature: string | undefined;
          if (signingReq.metadata.permitStep && provider.id === 'oneinch_fusion') {
            const permitSignResult = await executeWalletSign(
              localProvider,
              account.address,
              signingReq,
              capabilities,
              provider
            );
            permitSignature = permitSignResult.signature;
            finalSigningReq = await (provider as OneInchFusionProvider).buildOrderAfterPermit(
              signingReq,
              permitSignature,
              account.address
            );
            if (!mountedRef.current) return;
            setState(prev => ({ ...prev, signingRequest: finalSigningReq }));
          }

          const signResult = await executeWalletSign(
            localProvider,
            account.address,
            finalSigningReq,
            capabilities,
            provider
          );
          if (!mountedRef.current) return;
          setState(prev => ({ ...prev, phase: 'signed' }));
          submitted = await provider.submit(
            {
              providerId: provider.id,
              signingRequest: finalSigningReq,
              signature: signResult.signature,
              bundleId: signResult.bundleId,
              permitSignature,
            },
            localProvider,
            capabilities
          );
        }

        if (!mountedRef.current) return;
        setState(prev => ({
          ...prev,
          phase: 'submitted',
          statusResult: {
            phase: 'submitted',
            txHash: submitted.txHash,
            orderHash: submitted.orderHash,
            userOpHash: submitted.userOpHash,
          },
        }));

        const poll = async (attemptsLeft: number) => {
          if (!mountedRef.current) return;
          const status = await provider.getStatus(submitted.id, signingReq.chainId, localProvider);
          if (!mountedRef.current) return;
          if (status.phase === 'confirmed' || status.phase === 'failed' || attemptsLeft <= 0) {
            setState(prev => ({
              ...prev,
              phase: status.phase === 'failed' ? 'failed' : 'confirmed',
              statusResult: status,
              error: status.reason || null,
            }));
            return;
          }
          pollTimerRef.current = setTimeout(() => {
            poll(attemptsLeft - 1);
          }, GASLESS_CONFIG.receiptPollIntervalMs);
        };
        await poll(GASLESS_CONFIG.receiptPollMaxAttempts);
      } catch (err: unknown) {
        if (!mountedRef.current) return;
        setState(prev => ({
          ...prev,
          phase: 'failed',
          error: (err as { message?: string })?.message || 'Local test signing failed.',
          shouldFallbackToNormal: false,
        }));
      }
    },
    [selectGaslessProvider]
  );

  return {
    ...state,
    prepareGaslessSwap,
    confirmAndSign,
    confirmWithLocalKey,
    executeSponsoredCalls,
    reset,
  };
}

async function executeWalletSign(
  walletProvider: Eip1193Provider,
  senderAddress: `0x${string}`,
  signingRequest: GaslessSigningRequest,
  capabilities: WalletCapabilities,
  _provider: GaslessProvider
): Promise<{ signature: string; bundleId?: string }> {
  void _provider;
  // Path A: EIP-712 typed data (1inch Fusion / Fusion+ / Permit)
  if (signingRequest.typedData) {
    const payloadJson = JSON.stringify(signingRequest.typedData);
    const typedDataReq = {
      method: 'eth_signTypedData_v4',
      params: [senderAddress, payloadJson],
    };
    console.info('[Gasless][RPC -> Wallet] Request:', {
      method: typedDataReq.method,
      chainId: signingRequest.chainId,
      senderAddress,
      typedData: signingRequest.typedData,
    });
    try {
      const signature = (await withTimeout(
        walletProvider.request(typedDataReq),
        SIGN_TIMEOUT_MS,
        'Timed out waiting for wallet signature. Please check your wallet app.'
      )) as string;
      console.info('[Gasless][RPC <- Wallet] eth_signTypedData_v4 response:', signature);
      return { signature };
    } catch (err: unknown) {
      const e = err as { code?: number; message?: string; data?: unknown };
      console.warn('[Gasless][RPC <- Wallet] eth_signTypedData_v4 error:', {
        code: e?.code,
        message: e?.message,
        data: e?.data,
      });
      const code = e?.code;
      if (code === -32601 || code === 4200) {
        const fallbackReq = {
          method: 'eth_signTypedData',
          params: [senderAddress, payloadJson],
        };
        console.info('[Gasless][RPC -> Wallet] Fallback request:', {
          method: fallbackReq.method,
          senderAddress,
        });
        const fallbackSig = (await withTimeout(
          walletProvider.request(fallbackReq),
          SIGN_TIMEOUT_MS,
          'Timed out waiting for wallet signature. Please check your wallet app.'
        )) as string;
        console.info('[Gasless][RPC <- Wallet] eth_signTypedData response:', fallbackSig);
        return { signature: fallbackSig };
      }
      throw err;
    }
  }

  // Path B1: EIP-5792 wallet_sendCalls with ERC-7677 paymasterService
  if (signingRequest.calls && capabilities.supportsPaymasterService) {
    const sendCallsReq = {
      method: 'wallet_sendCalls',
      params: [
        {
          version: '1.0',
          chainId: toHexChainId(signingRequest.chainId),
          from: senderAddress,
          calls: signingRequest.calls.map(c => ({
            to: c.to,
            data: c.data,
            value: `0x${BigInt(c.value ?? 0n).toString(16)}`,
          })),
          capabilities: {
            paymasterService: {
              url: getPimlicoProxyUrl(signingRequest.chainId),
            },
          },
        },
      ],
    };
    console.info('[Gasless][RPC -> Wallet] Request (wallet_sendCalls):', sendCallsReq);

    try {
      const res = (await withTimeout(
        walletProvider.request(sendCallsReq),
        SIGN_TIMEOUT_MS,
        'Timed out waiting for wallet_sendCalls confirmation.'
      )) as string | { id: string };
      console.info('[Gasless][RPC <- Wallet] wallet_sendCalls response:', res);

      const bundleId = typeof res === 'string' ? res : res?.id;
      return { signature: '0x', bundleId };
    } catch (err: unknown) {
      const e = err as { code?: number; message?: string; data?: unknown };
      console.error('[Gasless][RPC <- Wallet] wallet_sendCalls error:', {
        code: e?.code,
        message: e?.message,
        data: e?.data,
      });
      throw err;
    }
  }

  // Path B2: EIP-7702 authorization signing (extension/mobile custom or standard method)
  const signMethod = capabilities.eip7702SignMethod || 'wallet_signAuthorization';
  const authReq = {
    method: signMethod,
    params: [
      {
        chainId: toHexChainId(signingRequest.chainId),
        contractAddress: signingRequest.delegationAddress,
        from: senderAddress,
      },
    ],
  };
  console.info('[Gasless][RPC -> Wallet] Request (EIP-7702 Auth):', authReq);

  try {
    const authSig = (await withTimeout(
      walletProvider.request(authReq),
      SIGN_TIMEOUT_MS,
      'Timed out waiting for EIP-7702 authorization signature.'
    )) as string;
    console.info(`[Gasless][RPC <- Wallet] ${signMethod} response:`, authSig);
    return { signature: authSig };
  } catch (err: unknown) {
    const e = err as { code?: number; message?: string; data?: unknown };
    console.error(`[Gasless][RPC <- Wallet] ${signMethod} error:`, {
      code: e?.code,
      message: e?.message,
      data: e?.data,
    });
    throw err;
  }
}
