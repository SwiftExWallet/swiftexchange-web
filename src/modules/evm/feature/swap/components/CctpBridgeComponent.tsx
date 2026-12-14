import {
  AlertCircle,
  ArrowRight,
  ArrowUpDown,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
  X,
  Zap,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useAssetSelectorModal } from '../../../../commonfeature/components/useAssetSelectorModal';
import { WalletType } from '../../../../walletconnect/constants/Wallet';
import { useWalletAssets } from '../../../../walletconnect/hooks/useWalletAssets';
import { useWalletConnect } from '../../../../walletconnect/hooks/useWalletConnect';
import { portfolioUtils } from '../../../../walletconnect/utils/portfolioUtils';
import { useEvmToStellarCctp } from '../hooks/useEvmToStellarCctp';
import { CctpManualClaimPanel } from './CctpManualClaimPanel';

const STELLAR_LOGO =
  'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/stellar/info/logo.png';
const USDC_LOGO =
  'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48/logo.png';

interface CctpBridgeComponentProps {
  currentNetwork: 'mainnet' | 'testnet';
  onBackToSwap?: () => void;
}

export const CctpBridgeComponent: React.FC<CctpBridgeComponentProps> = ({ currentNetwork }) => {
  const { t } = useTranslation('trading');
  const { connectedWallets, getProvider, openModal } = useWalletConnect();
  const { openAssetSelector } = useAssetSelectorModal();
  const evmWallet = connectedWallets[WalletType.EVM];
  const stellarWallet = connectedWallets[WalletType.STELLAR];

  const evmAddress = evmWallet?.address || '';
  const stellarAddress = stellarWallet?.address || '';

  const {
    assets,
    loading: assetsLoading,
    isRefreshing: assetsRefreshing,
    refetch: refetchAssets,
  } = useWalletAssets(currentNetwork);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [manualHash, setManualHash] = useState('');
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualSubmitting, setManualSubmitting] = useState(false);
  const [showClaimPanel, setShowClaimPanel] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [isRefreshingBalance, setIsRefreshingBalance] = useState(false);
  const hasFetchedRef = useRef(false);

  const {
    direction,
    toggleDirection,
    selectedEvmChain,
    setSelectedEvmChainId,
    supportedEvmChains,
    amount,
    setAmount,
    isAvax,
    quote,
    setQuote,
    transfer,
    loading,
    isFetchingQuote,
    isSigning,
    message,
    error,
    status,
    getQuote,
    startBridge,
    retrySignature,
    refreshStatus,
    manualSubmitTxHash,
    recovery,
    claimableBurns,
    isScanningBurns,
    scanUnclaimedBurns,
    checkClaimStatus,
    reattestAndCheck,
    executeManualClaim,
    reset,
  } = useEvmToStellarCctp({
    evmAddress,
    stellarAddress,
    evmProvider: getProvider(WalletType.EVM),
    stellarProvider: getProvider(WalletType.STELLAR),
    network: currentNetwork,
  });

  const selectedChainId = selectedEvmChain[currentNetwork].chainId;
  const nativeGasSymbol = isAvax ? 'AVAX' : 'ETH';

  useEffect(() => {
    hasFetchedRef.current = false;
    refetchAssets().finally(() => {
      hasFetchedRef.current = true;
    });
  }, [evmAddress, stellarAddress, selectedChainId, refetchAssets]);

  const handleRefreshBalance = useCallback(async () => {
    setIsRefreshingBalance(true);
    try {
      await refetchAssets();
    } finally {
      setIsRefreshingBalance(false);
    }
  }, [refetchAssets]);

  const evmUsdcBalance = useMemo(() => {
    const asset = assets.find(
      a =>
        a.chainType === 'evm' &&
        Number(a.chainId) === Number(selectedChainId) &&
        a.symbol?.toUpperCase() === 'USDC' &&
        !a.isNative
    );
    return asset?.balance ?? null;
  }, [assets, selectedChainId]);

  const stellarUsdcBalance = useMemo(() => {
    const asset = assets.find(
      a => a.chainType === 'stellar' && a.symbol?.toUpperCase() === 'USDC' && !a.isNative
    );
    return asset?.balance ?? null;
  }, [assets]);

  const evmNativeBalance = useMemo(() => {
    const asset = assets.find(
      a =>
        a.chainType === 'evm' &&
        Number(a.chainId) === Number(selectedChainId) &&
        a.isNative === true
    );
    return asset?.balance ?? null;
  }, [assets, selectedChainId]);

  const stellarXlmBalance = useMemo(() => {
    const asset = assets.find(
      a => a.chainType === 'stellar' && a.symbol?.toUpperCase() === 'XLM' && a.isNative === true
    );
    return asset?.balance ?? null;
  }, [assets]);

  const sourceUsdcBalance = direction === 'EVM_TO_STELLAR' ? evmUsdcBalance : stellarUsdcBalance;
  const sourceNativeBalance = direction === 'EVM_TO_STELLAR' ? evmNativeBalance : stellarXlmBalance;
  const sourceNativeSymbol = direction === 'EVM_TO_STELLAR' ? nativeGasSymbol : 'XLM';
  const isBalanceLoading =
    assetsLoading || assetsRefreshing || isRefreshingBalance || !hasFetchedRef.current;
  const minGasThreshold =
    direction === 'EVM_TO_STELLAR' && ['arbitrum', 'base', 'optimism'].includes(selectedEvmChain.id)
      ? 0.00005
      : 0.001;
  const hasLowGas =
    !isBalanceLoading && sourceNativeBalance !== null && sourceNativeBalance < minGasThreshold;

  const handleCopy = (text: string, field: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleMaxAmount = () => {
    if (sourceUsdcBalance !== null && sourceUsdcBalance > 0) {
      setAmount(sourceUsdcBalance.toString());
    }
  };

  const evmExplorerUrl = selectedEvmChain[currentNetwork].explorerUrl;
  const stellarExplorerBase =
    currentNetwork === 'testnet'
      ? 'https://stellar.expert/explorer/testnet/tx'
      : 'https://stellar.expert/explorer/public/tx';

  const isEvmSource = direction === 'EVM_TO_STELLAR';
  const selectedChainDisplayName =
    selectedEvmChain[currentNetwork]?.displayName || selectedEvmChain.name;

  const isSignRequired =
    (status === 'APPROVAL_SIGNATURE_REQUIRED' && !transfer?.approvalTxHash) ||
    ((status === 'BRIDGE_SIGNATURE_REQUIRED' || status === 'BURN_SIGNATURE_REQUIRED') &&
      !transfer?.sourceTxHash) ||
    (status === 'STELLAR_SIGNATURE_REQUIRED' && !transfer?.destinationTxHash) ||
    (status === 'MINT_SIGNATURE_REQUIRED' && !transfer?.destinationTxHash);

  const displayStatus =
    transfer?.sourceTxHash &&
    (status === 'BRIDGE_SIGNATURE_REQUIRED' || status === 'BURN_SIGNATURE_REQUIRED')
      ? 'SOURCE_PENDING'
      : status;

  interface TimelineStep {
    id: string;
    number: number;
    title: string;
    description: string;
    status: 'completed' | 'active' | 'failed' | 'cancelled' | 'pending';
    statusLabel: string;
    txHash?: string | null;
    txUrl?: string | null;
    extraNote?: string | null;
    requiresAction?: boolean;
    actionLabel?: string;
    onAction?: () => void;
  }

  const verticalSteps = useMemo<TimelineStep[]>(() => {
    if (!transfer) return [];

    const terminalState: 'failed' | 'cancelled' | null =
      status === 'FAILED' ? 'failed' : status === 'CANCELLED' ? 'cancelled' : null;
    const errLower = (error || transfer.error || '').toLowerCase();
    const isApprovalError =
      errLower.includes('approv') || transfer.signingRequest?.purpose === 'APPROVAL';

    if (direction === 'EVM_TO_STELLAR') {
      const isApproveDone = Boolean(
        transfer.approvalTxHash ||
        transfer.sourceTxHash ||
        transfer.attestation ||
        [
          'BRIDGE_SIGNATURE_REQUIRED',
          'SOURCE_PENDING',
          'ATTESTATION_PENDING',
          'STELLAR_SIGNATURE_REQUIRED',
          'DESTINATION_PENDING',
          'COMPLETED',
        ].includes(status)
      );
      const isApproveAction = status === 'APPROVAL_SIGNATURE_REQUIRED' && !transfer.approvalTxHash;
      const isApprovePending = status === 'APPROVAL_PENDING';
      const isStep1Terminal = Boolean(
        terminalState &&
        !isApproveDone &&
        !transfer.sourceTxHash &&
        (isApprovalError || !transfer.approvalTxHash)
      );
      const step1Status: TimelineStep['status'] = isApproveDone
        ? 'completed'
        : isStep1Terminal && terminalState
          ? terminalState
          : isApproveAction || isApprovePending
            ? 'active'
            : 'pending';

      const isDepositDone = Boolean(
        transfer.attestation ||
        [
          'ATTESTATION_PENDING',
          'STELLAR_SIGNATURE_REQUIRED',
          'DESTINATION_PENDING',
          'COMPLETED',
        ].includes(status) ||
        (Boolean(transfer.sourceTxHash) && !terminalState)
      );
      const isDepositAction = status === 'BRIDGE_SIGNATURE_REQUIRED' && !transfer.sourceTxHash;
      const isDepositPending =
        Boolean(transfer.sourceTxHash && !transfer.attestation && status === 'SOURCE_PENDING') ||
        (status === 'BRIDGE_SIGNATURE_REQUIRED' && Boolean(transfer.sourceTxHash));
      const isStep2Terminal = Boolean(
        terminalState &&
        !isStep1Terminal &&
        !transfer.attestation &&
        !transfer.destinationTxHash &&
        (!transfer.sourceTxHash ||
          errLower.includes('revert') ||
          errLower.includes('deposit') ||
          errLower.includes('burn'))
      );
      const step2Status: TimelineStep['status'] =
        isDepositDone || (Boolean(transfer.sourceTxHash) && !isStep2Terminal && terminalState)
          ? 'completed'
          : isStep2Terminal && terminalState
            ? terminalState
            : isDepositAction || isDepositPending || Boolean(transfer.sourceTxHash)
              ? 'active'
              : 'pending';

      const isAttestationDone = Boolean(
        transfer.attestation ||
        ['STELLAR_SIGNATURE_REQUIRED', 'DESTINATION_PENDING', 'COMPLETED'].includes(status)
      );
      const isAttestationPending =
        !isAttestationDone &&
        !terminalState &&
        (status === 'ATTESTATION_PENDING' ||
          (Boolean(transfer.sourceTxHash) && !transfer.attestation));
      const isStep3Terminal = Boolean(
        terminalState && !isStep1Terminal && !isStep2Terminal && !isAttestationDone
      );
      const step3Status: TimelineStep['status'] = isAttestationDone
        ? 'completed'
        : isStep3Terminal && terminalState
          ? terminalState
          : isAttestationPending
            ? 'active'
            : 'pending';

      const isMintDone = status === 'COMPLETED' || Boolean(transfer.destinationTxHash);
      const isMintAction = status === 'STELLAR_SIGNATURE_REQUIRED' && !transfer.destinationTxHash;
      const isMintPending = status === 'DESTINATION_PENDING';
      const isStep4Terminal = Boolean(terminalState && !isMintDone && isAttestationDone);
      const step4Status: TimelineStep['status'] = isMintDone
        ? 'completed'
        : isStep4Terminal && terminalState
          ? terminalState
          : isMintAction || isMintPending
            ? 'active'
            : 'pending';

      return [
        {
          id: 'approval',
          number: 1,
          title: 'USDC Token Approval',
          description: `Allow Circle TokenMessenger router to spend USDC on ${selectedChainDisplayName}`,
          status: step1Status,
          statusLabel: isApproveDone
            ? 'Approved'
            : step1Status === 'failed'
              ? 'Failed'
              : step1Status === 'cancelled'
                ? 'Cancelled'
                : isApproveAction
                  ? 'Action Required'
                  : isApprovePending
                    ? 'Confirming...'
                    : 'Pending',
          txHash: transfer.approvalTxHash,
          txUrl: transfer.approvalTxHash ? `${evmExplorerUrl}/tx/${transfer.approvalTxHash}` : null,
          requiresAction: isApproveAction,
          actionLabel: `Approve USDC in ${selectedChainDisplayName} Wallet`,
          onAction: retrySignature,
        },
        {
          id: 'deposit',
          number: 2,
          title: 'Deposit & Burn USDC',
          description: `Burn USDC on ${selectedChainDisplayName} via Circle CCTP contract`,
          status: step2Status,
          statusLabel:
            step2Status === 'completed'
              ? 'Burn Confirmed'
              : step2Status === 'failed'
                ? 'Failed'
                : step2Status === 'cancelled'
                  ? 'Cancelled'
                  : isDepositAction
                    ? 'Action Required'
                    : Boolean(transfer.sourceTxHash) || isDepositPending
                      ? 'Confirming On-Chain...'
                      : 'Pending',
          txHash: transfer.sourceTxHash,
          txUrl: transfer.sourceTxHash ? `${evmExplorerUrl}/tx/${transfer.sourceTxHash}` : null,
          requiresAction: isDepositAction,
          actionLabel: `Sign & Broadcast Deposit in ${selectedChainDisplayName} Wallet`,
          onAction: retrySignature,
        },
        {
          id: 'attestation',
          number: 3,
          title: 'Circle Iris Verification',
          description: 'Decentralized Circle validator network issues signed burn attestation',
          status: step3Status,
          statusLabel: isAttestationDone
            ? 'Attestation Verified'
            : step3Status === 'failed'
              ? 'Failed'
              : step3Status === 'cancelled'
                ? 'Cancelled'
                : isAttestationPending
                  ? 'Verifying (~1-2 min)...'
                  : 'Pending',
          extraNote: transfer.attestation
            ? `Proof: ${transfer.attestation.slice(0, 10)}...${transfer.attestation.slice(-6)}`
            : null,
        },
        {
          id: 'mint',
          number: 4,
          title: 'Mint USDC on Stellar',
          description: `Receive native USDC in Stellar wallet (${stellarAddress ? `${stellarAddress.slice(0, 6)}...${stellarAddress.slice(-4)}` : 'Stellar'})`,
          status: step4Status,
          statusLabel: isMintDone
            ? 'Mint Completed'
            : step4Status === 'failed'
              ? 'Failed'
              : step4Status === 'cancelled'
                ? 'Cancelled'
                : isMintAction
                  ? 'Action Required'
                  : isMintPending
                    ? 'Submitting to Stellar...'
                    : 'Pending',
          txHash: transfer.destinationTxHash,
          txUrl: transfer.destinationTxHash
            ? `${stellarExplorerBase}/${transfer.destinationTxHash}`
            : null,
          requiresAction: isMintAction,
          actionLabel: 'Sign & Mint in Stellar Wallet',
          onAction: retrySignature,
        },
      ];
    } else {
      const isApproveDone = Boolean(
        transfer.approvalTxHash ||
        transfer.forwarded ||
        transfer.sourceTxHash ||
        transfer.attestation ||
        [
          'BURN_SIGNATURE_REQUIRED',
          'BRIDGE_SIGNATURE_REQUIRED',
          'SOURCE_PENDING',
          'ATTESTATION_PENDING',
          'DESTINATION_PENDING',
          'COMPLETED',
        ].includes(status)
      );
      const isApproveAction = status === 'APPROVAL_SIGNATURE_REQUIRED' && !transfer.approvalTxHash;
      const isApprovePending = status === 'APPROVAL_PENDING';
      const isStep1Terminal = Boolean(terminalState && !isApproveDone);
      const step1Status: TimelineStep['status'] = isApproveDone
        ? 'completed'
        : isStep1Terminal && terminalState
          ? terminalState
          : isApproveAction || isApprovePending
            ? 'active'
            : 'pending';

      const isBurnDone = Boolean(
        transfer.attestation ||
        [
          'ATTESTATION_PENDING',
          'MINT_SIGNATURE_REQUIRED',
          'DESTINATION_PENDING',
          'COMPLETED',
        ].includes(status) ||
        (Boolean(transfer.sourceTxHash) && !terminalState)
      );
      const isBurnAction =
        !transfer.sourceTxHash &&
        ([
          'BURN_SIGNATURE_REQUIRED',
          'BRIDGE_SIGNATURE_REQUIRED',
          'STELLAR_SIGNATURE_REQUIRED',
        ].includes(status) ||
          (status === 'APPROVAL_SIGNATURE_REQUIRED' && Boolean(transfer.approvalTxHash)));
      const isStep2Terminal = Boolean(
        terminalState &&
        !isStep1Terminal &&
        !transfer.attestation &&
        !transfer.destinationTxHash &&
        (!transfer.sourceTxHash ||
          errLower.includes('revert') ||
          errLower.includes('burn') ||
          errLower.includes('rejected'))
      );
      const step2Status: TimelineStep['status'] =
        isBurnDone || (Boolean(transfer.sourceTxHash) && !isStep2Terminal && terminalState)
          ? 'completed'
          : isStep2Terminal && terminalState
            ? terminalState
            : isBurnAction || (Boolean(transfer.sourceTxHash) && !transfer.attestation)
              ? 'active'
              : 'pending';

      const isAttestDone = Boolean(
        transfer.attestation ||
        ['MINT_SIGNATURE_REQUIRED', 'DESTINATION_PENDING', 'COMPLETED'].includes(status)
      );
      const isAttestPending = !isAttestDone && !terminalState && status === 'ATTESTATION_PENDING';
      const isStep3Terminal = Boolean(
        terminalState && !isStep1Terminal && !isStep2Terminal && !isAttestDone
      );
      const step3Status: TimelineStep['status'] = isAttestDone
        ? 'completed'
        : isStep3Terminal && terminalState
          ? terminalState
          : isAttestPending
            ? 'active'
            : 'pending';

      const isMintDone = status === 'COMPLETED' || Boolean(transfer.destinationTxHash);
      const isMintAction = status === 'MINT_SIGNATURE_REQUIRED' && !transfer.destinationTxHash;
      const isMintPending = status === 'DESTINATION_PENDING';
      const isStep4Terminal = Boolean(terminalState && !isMintDone && isAttestDone);
      const step4Status: TimelineStep['status'] = isMintDone
        ? 'completed'
        : isStep4Terminal && terminalState
          ? terminalState
          : isMintAction || isMintPending
            ? 'active'
            : 'pending';

      return [
        {
          id: 'stellar_approval',
          number: 1,
          title: 'Approve USDC on Stellar',
          description: 'Authorize CCTP TokenMessenger contract to access USDC on Stellar',
          status: step1Status,
          statusLabel: isApproveDone
            ? 'Approved'
            : step1Status === 'failed'
              ? 'Failed'
              : step1Status === 'cancelled'
                ? 'Cancelled'
                : isApproveAction
                  ? 'Action Required'
                  : isApprovePending
                    ? 'Confirming on Stellar...'
                    : 'Pending',
          txHash: transfer.approvalTxHash,
          txUrl: transfer.approvalTxHash
            ? `${stellarExplorerBase}/${transfer.approvalTxHash}`
            : null,
          requiresAction: isApproveAction,
          actionLabel: 'Sign Approval in Stellar Wallet',
          onAction: retrySignature,
        },
        {
          id: 'stellar_burn',
          number: 2,
          title: 'Burn USDC on Stellar',
          description: 'Initiate CCTP transfer on Stellar network via Circle TokenMessenger',
          status: step2Status,
          statusLabel:
            step2Status === 'completed'
              ? 'Burn Confirmed'
              : step2Status === 'failed'
                ? 'Failed'
                : step2Status === 'cancelled'
                  ? 'Cancelled'
                  : isBurnAction
                    ? 'Action Required'
                    : transfer.sourceTxHash
                      ? 'Confirming On-Chain...'
                      : 'Pending',
          txHash: transfer.sourceTxHash,
          txUrl: transfer.sourceTxHash ? `${stellarExplorerBase}/${transfer.sourceTxHash}` : null,
          requiresAction: isBurnAction,
          actionLabel:
            status === 'APPROVAL_SIGNATURE_REQUIRED' && transfer.approvalTxHash
              ? 'Proceed to Burn USDC'
              : 'Sign & Broadcast Burn on Stellar',
          onAction: retrySignature,
        },
        {
          id: 'attestation',
          number: 3,
          title: 'Circle Iris Verification',
          description: 'Decentralized Circle validator network issues signed burn attestation',
          status: step3Status,
          statusLabel: isAttestDone
            ? 'Attestation Verified'
            : step3Status === 'failed'
              ? 'Failed'
              : step3Status === 'cancelled'
                ? 'Cancelled'
                : isAttestPending
                  ? 'Verifying...'
                  : 'Pending',
          extraNote: transfer.attestation
            ? `Proof: ${transfer.attestation.slice(0, 10)}...${transfer.attestation.slice(-6)}`
            : null,
        },
        {
          id: 'evm_mint',
          number: 4,
          title: `Mint USDC on ${selectedChainDisplayName}`,
          description: `Submit attestation to Circle TokenMessenger on ${selectedChainDisplayName}`,
          status: step4Status,
          statusLabel: isMintDone
            ? 'Mint Completed'
            : step4Status === 'failed'
              ? 'Failed'
              : step4Status === 'cancelled'
                ? 'Cancelled'
                : isMintAction
                  ? 'Action Required'
                  : isMintPending
                    ? 'Submitting to EVM...'
                    : 'Pending',
          txHash: transfer.destinationTxHash,
          txUrl: transfer.destinationTxHash
            ? `${evmExplorerUrl}/tx/${transfer.destinationTxHash}`
            : null,
          requiresAction: isMintAction,
          actionLabel: `Sign & Mint in ${selectedChainDisplayName} Wallet`,
          onAction: retrySignature,
        },
      ];
    }
  }, [
    transfer,
    direction,
    status,
    selectedChainDisplayName,
    evmExplorerUrl,
    stellarExplorerBase,
    stellarAddress,
    error,
    retrySignature,
  ]);

  const allowedCctpNetworks = useMemo(() => {
    return supportedEvmChains
      .filter(
        c => direction === 'EVM_TO_STELLAR' || currentNetwork === 'mainnet' || c.id === 'ethereum'
      )
      .map(c => c[currentNetwork].chainId);
  }, [supportedEvmChains, direction, currentNetwork]);

  const openEvmChainSelector = useCallback(() => {
    if (transfer) return;
    openAssetSelector('BRIDGE', {
      defaultNetwork: selectedChainId,
      allowedNetworks: allowedCctpNetworks,
      allowedSymbols: ['USDC'],
      onSelect: (asset: any) => {
        if (asset?.chainId) {
          setSelectedEvmChainId(Number(asset.chainId));
          setQuote(null);
        }
      },
    });
  }, [
    transfer,
    openAssetSelector,
    selectedChainId,
    allowedCctpNetworks,
    setSelectedEvmChainId,
    setQuote,
  ]);

  return (
    <div className="mx-auto w-full max-w-full overflow-hidden space-y-3 font-sans">
      {/* Avalanche Informational Alert Banner (Clean & Non-Crowded) */}
      {isAvax && (
        <div className="flex items-center gap-2 p-2.5 sm:p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-200 text-xs animate-fade-in">
          <Info size={14} className="shrink-0 text-amber-400" />
          <p className="text-[11px] leading-snug">
            <strong className="text-amber-100">Avalanche Notice:</strong> Fast Transfer is not
            supported on Avalanche. Transfers execute with standard ~15–20 min finality.
          </p>
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div className="flex items-start gap-3 rounded-2xl border border-red-500/20 bg-red-500/10 p-3.5 text-xs text-red-400 animate-fade-in">
          <AlertCircle size={18} className="shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="font-semibold">Bridge Notice</p>
            <p className="mt-0.5 break-words opacity-90">{error}</p>
          </div>
        </div>
      )}

      {!transfer && showClaimPanel ? (
        <CctpManualClaimPanel
          currentNetwork={currentNetwork}
          supportedEvmChains={supportedEvmChains}
          defaultSourceChainId={selectedChainId}
          recovery={recovery}
          claimableBurns={claimableBurns}
          isScanningBurns={isScanningBurns}
          onBack={() => setShowClaimPanel(false)}
          onLookup={checkClaimStatus}
          onClaim={executeManualClaim}
          onReattest={reattestAndCheck}
          onRefreshBurns={scanUnclaimedBurns}
        />
      ) : !transfer ? (
        <div className="space-y-0 relative">
          {/* Pay Card - Monolithic Native Swap Style */}
          <div className="bg-tertiary rounded-2xl p-4 py-6 lg:p-6 shadow-sm relative overflow-hidden flex flex-col border border-divider/50 w-full max-w-full">
            <div
              className={`absolute left-0 top-0 bottom-0 w-1 bg-brand transition-all duration-300 ${
                isInputFocused ? 'opacity-100 scale-y-100' : 'opacity-0 scale-y-50'
              }`}
            />

            <div className="flex justify-between items-center mb-4 sm:mb-6">
              <label className="text-xs font-black uppercase tracking-[0.15em] text-muted opacity-90">
                You Pay
              </label>
              {sourceUsdcBalance !== null && sourceUsdcBalance > 0 && (
                <button
                  type="button"
                  onClick={handleMaxAmount}
                  className="text-[10px] font-black text-brand hover:scale-110 active:scale-95 transition-all px-3 py-1 bg-brand/10 border border-brand/20 rounded-full"
                >
                  MAX
                </button>
              )}
            </div>

            <div className="flex items-center gap-3 sm:gap-4">
              {isEvmSource ? (
                <button
                  type="button"
                  onClick={openEvmChainSelector}
                  disabled={Boolean(transfer)}
                  className="flex items-center gap-2 bg-secondary rounded-2xl px-3 sm:px-4 py-2.5 sm:py-3 hover:bg-hover active:scale-[0.98] transition-all relative group flex-[0_0_auto] min-w-0 disabled:opacity-60 disabled:cursor-not-allowed"
                  style={{ width: 'clamp(120px, 32vw, 160px)' }}
                >
                  <div className="relative min-w-[36px] sm:min-w-[40px]">
                    <img
                      src={USDC_LOGO}
                      className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-tertiary object-cover shadow-sm"
                      alt="USDC"
                    />
                    <img
                      src={selectedEvmChain.logo}
                      className="absolute -bottom-1 -right-1 w-4 h-4 sm:w-4.5 sm:h-4.5 rounded-full border-2 border-secondary bg-secondary object-contain"
                      alt={selectedChainDisplayName}
                    />
                  </div>
                  <div className="flex flex-col items-start pr-1 min-w-0 overflow-hidden">
                    <span className="font-bold text-[13px] sm:text-[15px] leading-tight truncate w-full text-primary">
                      USDC
                    </span>
                    <span className="text-[8px] sm:text-[9px] text-muted font-bold tracking-tight truncate w-full uppercase">
                      {selectedChainDisplayName}
                    </span>
                  </div>
                  <ChevronDown
                    size={13}
                    className="text-muted group-hover:text-primary transition-all ml-auto flex-shrink-0"
                  />
                </button>
              ) : (
                <div
                  className="flex items-center gap-2 bg-secondary rounded-2xl px-3 sm:px-4 py-2.5 sm:py-3 relative group flex-[0_0_auto] min-w-0"
                  style={{ width: 'clamp(120px, 32vw, 160px)' }}
                >
                  <div className="relative min-w-[36px] sm:min-w-[40px]">
                    <img
                      src={USDC_LOGO}
                      className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-tertiary object-cover shadow-sm"
                      alt="USDC"
                    />
                    <img
                      src={STELLAR_LOGO}
                      className="absolute -bottom-1 -right-1 w-4 h-4 sm:w-4.5 sm:h-4.5 rounded-full border-2 border-secondary bg-secondary object-contain"
                      alt="Stellar"
                    />
                  </div>
                  <div className="flex flex-col items-start pr-1 min-w-0 overflow-hidden">
                    <span className="font-bold text-[13px] sm:text-[15px] leading-tight truncate w-full text-primary">
                      USDC
                    </span>
                    <span className="text-[8px] sm:text-[9px] text-muted font-bold tracking-tight truncate w-full uppercase">
                      STELLAR
                    </span>
                  </div>
                </div>
              )}

              {/* Amount Input */}
              <div className="flex-1 w-0 min-w-0">
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={amount}
                  onFocus={() => setIsInputFocused(true)}
                  onBlur={() => setIsInputFocused(false)}
                  onChange={e => {
                    const val = e.target.value;
                    if (/^\d*\.?\d*$/.test(val)) {
                      setAmount(val);
                    }
                  }}
                  className={`w-full bg-transparent border-none text-right font-black focus:ring-0 p-0 placeholder:text-muted/10 transition-all outline-none min-w-0 block ${
                    amount.length > 10
                      ? 'text-xl sm:text-2xl md:text-3xl'
                      : amount.length > 7
                        ? 'text-2xl sm:text-3xl md:text-4xl'
                        : 'text-3xl sm:text-4xl'
                  } text-primary`}
                />
              </div>
            </div>

            {/* Bottom Row */}
            <div className="mt-4 sm:mt-6 space-y-2">
              <div className="flex flex-wrap justify-between items-center gap-2 text-[10px] sm:text-[11px] font-bold">
                <div className="flex items-center gap-1.5 sm:gap-2 text-muted">
                  <button
                    type="button"
                    onClick={handleRefreshBalance}
                    disabled={isBalanceLoading}
                    className="flex items-center gap-1 hover:text-brand transition-colors disabled:opacity-50"
                    title="Refresh balances"
                  >
                    <span>Balance:</span>
                    <RefreshCw
                      size={9}
                      className={`shrink-0 ${isBalanceLoading ? 'animate-spin' : ''}`}
                    />
                  </button>
                  {isBalanceLoading ? (
                    <span className="w-20 h-3 rounded animate-shimmer-brand bg-white/10 inline-block" />
                  ) : (
                    <span className="text-primary font-black">
                      {sourceUsdcBalance !== null
                        ? `${portfolioUtils.formatBalance(sourceUsdcBalance)} USDC`
                        : '--'}
                    </span>
                  )}
                  {isEvmSource
                    ? !evmAddress && (
                        <button
                          type="button"
                          onClick={() => openModal?.()}
                          className="text-brand hover:underline font-bold ml-1"
                        >
                          (Connect EVM)
                        </button>
                      )
                    : !stellarAddress && (
                        <button
                          type="button"
                          onClick={() => openModal?.()}
                          className="text-brand hover:underline font-bold ml-1"
                        >
                          ({t('cctp.connectStellar')})
                        </button>
                      )}
                </div>
                <span className="text-muted font-semibold">
                  ≈ ${amount && parseFloat(amount) > 0 ? parseFloat(amount).toFixed(2) : '0.00'} USD
                </span>
              </div>

              <div className="flex flex-wrap justify-between items-center gap-2 text-[10px] sm:text-[11px] font-bold">
                <div className="flex items-center gap-1.5 text-muted">
                  <span>Gas ({sourceNativeSymbol}):</span>
                  {isBalanceLoading ? (
                    <span className="w-16 h-3 rounded animate-shimmer-brand bg-white/10 inline-block" />
                  ) : (
                    <span
                      className={`font-black ${hasLowGas ? 'text-red-400' : sourceNativeBalance !== null && sourceNativeBalance > 0 ? 'text-emerald-400' : 'text-muted'}`}
                    >
                      {sourceNativeBalance !== null
                        ? `${portfolioUtils.formatBalance(sourceNativeBalance)} ${sourceNativeSymbol}`
                        : '--'}
                    </span>
                  )}
                  {hasLowGas && (
                    <span className="text-red-400 text-[9px] font-bold bg-red-500/10 border border-red-500/20 px-1.5 py-0.5 rounded-full">
                      {t('cctp.lowGas')}
                    </span>
                  )}
                </div>
                <span className="text-[9px] text-muted/60 font-semibold">
                  {t('cctp.neededForTxFees')}
                </span>
              </div>
            </div>
          </div>

          {/* Swap Middle Button matching native swap UI */}
          <div className="flex justify-center -my-4 lg:-my-5 relative z-10">
            <div className="relative flex items-center justify-center w-12 h-12 md:w-14 md:h-14">
              <button
                type="button"
                onClick={toggleDirection}
                disabled={Boolean(transfer)}
                className="w-10 h-10 md:w-12 md:h-12 rounded-full bg-secondary flex items-center justify-center shadow-lg hover:scale-115 active:scale-90 transition-all duration-300 text-brand group backdrop-blur-md border border-white/10 hover:border-brand/40 relative z-10 disabled:opacity-40"
                title="Switch bridge direction"
              >
                <ArrowUpDown
                  size={18}
                  className="group-hover:rotate-180 transition-transform duration-500"
                />
              </button>
            </div>
          </div>

          {/* Receive Card - Monolithic Native Swap Style */}
          <div className="bg-tertiary rounded-2xl p-4 py-6 lg:p-6 shadow-sm relative overflow-hidden flex flex-col border border-divider/50 w-full max-w-full">
            <div className="flex justify-between items-center mb-4 sm:mb-6">
              <label className="text-xs font-black uppercase tracking-[0.15em] text-muted opacity-90">
                You Receive
              </label>
              {quote?.estimatedTime && (
                <span className="text-[10px] font-bold text-muted">
                  {String(quote.estimatedTime)}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 sm:gap-4">
              {!isEvmSource ? (
                <button
                  type="button"
                  onClick={openEvmChainSelector}
                  disabled={Boolean(transfer)}
                  className="flex items-center gap-2 bg-secondary rounded-2xl px-3 sm:px-4 py-2.5 sm:py-3 hover:bg-hover active:scale-[0.98] transition-all relative group flex-[0_0_auto] min-w-0 disabled:opacity-60 disabled:cursor-not-allowed"
                  style={{ width: 'clamp(120px, 32vw, 160px)' }}
                >
                  <div className="relative min-w-[36px] sm:min-w-[40px]">
                    <img
                      src={USDC_LOGO}
                      className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-tertiary object-cover shadow-sm"
                      alt="USDC"
                    />
                    <img
                      src={selectedEvmChain.logo}
                      className="absolute -bottom-1 -right-1 w-4 h-4 sm:w-4.5 sm:h-4.5 rounded-full border-2 border-secondary bg-secondary object-contain"
                      alt={selectedChainDisplayName}
                    />
                  </div>
                  <div className="flex flex-col items-start pr-1 min-w-0 overflow-hidden">
                    <span className="font-bold text-[13px] sm:text-[15px] leading-tight truncate w-full text-primary">
                      USDC
                    </span>
                    <span className="text-[8px] sm:text-[9px] text-muted font-bold tracking-tight truncate w-full uppercase">
                      {selectedChainDisplayName}
                    </span>
                  </div>
                  <ChevronDown
                    size={13}
                    className="text-muted group-hover:text-primary transition-all ml-auto flex-shrink-0"
                  />
                </button>
              ) : (
                <div
                  className="flex items-center gap-2 bg-secondary rounded-2xl px-3 sm:px-4 py-2.5 sm:py-3 relative group flex-[0_0_auto] min-w-0"
                  style={{ width: 'clamp(120px, 32vw, 160px)' }}
                >
                  <div className="relative min-w-[36px] sm:min-w-[40px]">
                    <img
                      src={USDC_LOGO}
                      className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-tertiary object-cover shadow-sm"
                      alt="USDC"
                    />
                    <img
                      src={STELLAR_LOGO}
                      className="absolute -bottom-1 -right-1 w-4 h-4 sm:w-4.5 sm:h-4.5 rounded-full border-2 border-secondary bg-secondary object-contain"
                      alt="Stellar"
                    />
                  </div>
                  <div className="flex flex-col items-start pr-1 min-w-0 overflow-hidden">
                    <span className="font-bold text-[13px] sm:text-[15px] leading-tight truncate w-full text-primary">
                      USDC
                    </span>
                    <span className="text-[8px] sm:text-[9px] text-muted font-bold tracking-tight truncate w-full uppercase">
                      STELLAR
                    </span>
                  </div>
                </div>
              )}

              {/* Output Display */}
              <div className="flex-1 w-0 min-w-0 flex flex-col items-end">
                <div className="max-w-full overflow-x-auto whitespace-nowrap scrollbar-hide">
                  <div
                    className={`font-black text-primary transition-all duration-300 tabular-nums ${
                      (quote?.minimumReceived || amount || '').length > 10
                        ? 'text-xl sm:text-2xl md:text-3xl'
                        : (quote?.minimumReceived || amount || '').length > 7
                          ? 'text-2xl sm:text-3xl md:text-4xl'
                          : 'text-3xl sm:text-4xl'
                    }`}
                  >
                    {isFetchingQuote ? (
                      <div className="flex flex-col items-end gap-1.5 py-1">
                        <div className="w-32 sm:w-44 h-8 sm:h-9 rounded-xl animate-shimmer-brand bg-white/5" />
                      </div>
                    ) : quote ? (
                      <span>{quote.minimumReceived}</span>
                    ) : (
                      '0.00'
                    )}
                  </div>
                </div>
                {quote && parseFloat(quote.minimumReceived) > 0 && (
                  <div className="text-[11px] font-bold text-muted/60 mt-1">
                    ≈ ${parseFloat(quote.minimumReceived).toFixed(2)} USD
                  </div>
                )}
              </div>
            </div>

            {/* Bottom Row */}
            <div className="mt-4 sm:mt-6 flex flex-wrap justify-between items-center gap-2 text-[10px] sm:text-[11px] font-bold">
              <div className="flex items-center gap-1.5 sm:gap-2 text-muted">
                <span>Balance:</span>
                {isBalanceLoading ? (
                  <span className="w-20 h-3 rounded animate-shimmer-brand bg-white/10 inline-block" />
                ) : (
                  <span className="text-primary font-black">
                    {!isEvmSource
                      ? evmUsdcBalance !== null
                        ? `${portfolioUtils.formatBalance(evmUsdcBalance)} USDC`
                        : '--'
                      : stellarUsdcBalance !== null
                        ? `${portfolioUtils.formatBalance(stellarUsdcBalance)} USDC`
                        : '--'}
                  </span>
                )}
                {!isEvmSource
                  ? !evmAddress && (
                      <button
                        type="button"
                        onClick={() => openModal?.()}
                        className="text-brand hover:underline font-bold ml-1"
                      >
                        (Connect EVM)
                      </button>
                    )
                  : !stellarAddress && (
                      <button
                        type="button"
                        onClick={() => openModal?.()}
                        className="text-brand hover:underline font-bold ml-1"
                      >
                        ({t('cctp.connectStellar')})
                      </button>
                    )}
              </div>
              <span className="text-muted font-semibold">1 USDC = 1 USDC (Native)</span>
            </div>

            {/* QUOTE BREAKDOWN - SEAMLESS INLINE MONOLITHIC DISPLAY (NO BORDER BOX) */}
            <div className="pt-4 sm:pt-5 mt-4 sm:mt-5 border-t border-dotted border-white/10 space-y-1">
              <div className="flex items-center justify-between py-2 border-b border-white/5">
                <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                  {t('cctp.provider')}
                </span>
                <div className="flex items-center gap-1.5">
                  <img src={USDC_LOGO} className="w-4 h-4 rounded-full" alt="Circle Iris CCTP" />
                  <span className="text-[11px] font-bold text-primary">Circle Iris CCTP</span>
                </div>
              </div>

              <div className="flex items-center justify-between py-2 border-b border-white/5">
                <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                  {t('swap.route')}
                </span>
                <span className="text-[11px] font-bold text-primary">
                  {isEvmSource
                    ? `${selectedChainDisplayName} → Stellar`
                    : `Stellar → ${selectedChainDisplayName}`}
                </span>
              </div>

              {quote?.estimatedTime && (
                <div className="flex items-center justify-between py-2 border-b border-white/5">
                  <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                    Transfer Time
                  </span>
                  <span className="text-[11px] font-bold text-primary">
                    {String(quote.estimatedTime)}
                  </span>
                </div>
              )}

              {quote && (
                <>
                  <div className="flex items-center justify-between py-2 border-b border-white/5">
                    <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                      Protocol Fee ({quote.feeBps ? `${Number(quote.feeBps) / 100}%` : '0.5%'})
                    </span>
                    <span className="text-[11px] font-bold text-primary">
                      {quote.protocolFee} USDC
                    </span>
                  </div>

                  <div className="flex items-center justify-between py-2 border-b border-white/5">
                    <span className="text-[10px] font-black uppercase tracking-widest text-muted">
                      Circle Network Fee
                    </span>
                    <span className="text-[11px] font-bold text-primary">
                      {Number(quote.forwardFee) > 0 ? quote.forwardFee : quote.maxFee} USDC
                    </span>
                  </div>

                  <div className="flex items-center justify-between py-2">
                    <span className="text-[10px] font-black uppercase tracking-widest text-primary">
                      Guaranteed Minimum
                    </span>
                    <span className="text-xs font-black text-emerald-400">
                      {quote.minimumReceived} USDC
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>
          {/* Low Gas Warning Banner */}
          {hasLowGas && (evmAddress || stellarAddress) && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-300 animate-fade-in">
              <Info size={14} className="shrink-0 mt-0.5 text-amber-400" />
              <p className="leading-snug">
                <strong className="text-amber-200">
                  {sourceNativeSymbol} balance is very low.
                </strong>{' '}
                You may not have enough gas to complete this bridge transaction. Please top up{' '}
                {sourceNativeSymbol} before proceeding.
              </p>
            </div>
          )}

          {quote && (
            <div className="flex items-start gap-2.5 rounded-xl border border-brand/25 bg-brand/5 px-3 py-2.5 text-xs text-primary/90">
              <Info size={14} className="shrink-0 mt-0.5 text-brand" />
              <p className="leading-snug">
                If you receive a message to claim your deposit, you must also sign the claim
                transaction in your wallet to complete receipt.
              </p>
            </div>
          )}

          {/* ACTION BUTTON */}
          <div className="pt-3">
            {!evmAddress || !stellarAddress ? (
              <button
                type="button"
                onClick={() => openModal?.()}
                className="w-full py-4 px-4 rounded-2xl bg-brand text-white font-bold text-sm hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2 shadow-lg shadow-brand/20"
              >
                <span>{!evmAddress ? 'Connect EVM Wallet' : 'Connect Stellar Wallet'}</span>
              </button>
            ) : !quote ? (
              <button
                type="button"
                onClick={() => getQuote()}
                disabled={loading || isFetchingQuote || !amount || parseFloat(amount) <= 0}
                className="w-full py-4 px-4 rounded-2xl bg-brand text-white font-bold text-sm hover:opacity-95 active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2 shadow-lg shadow-brand/20"
              >
                {isFetchingQuote ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Fetching Best CCTP Quote...</span>
                  </>
                ) : !amount || parseFloat(amount) <= 0 ? (
                  <span>Enter USDC Amount</span>
                ) : (
                  <span>Get Bridge Quote</span>
                )}
              </button>
            ) : (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => getQuote()}
                  disabled={loading || isFetchingQuote}
                  className="p-4 rounded-2xl bg-secondary border border-divider/50 hover:bg-hover text-muted hover:text-primary transition-all shrink-0"
                  title="Refresh Quote"
                >
                  <RefreshCw size={16} className={isFetchingQuote ? 'animate-spin' : ''} />
                </button>
                <button
                  type="button"
                  onClick={startBridge}
                  disabled={loading || isFetchingQuote}
                  className="flex-1 py-4 px-4 rounded-2xl bg-brand text-white font-bold text-sm hover:opacity-95 active:scale-[0.99] disabled:opacity-40 transition-all flex items-center justify-center gap-2 shadow-lg shadow-brand/20"
                >
                  {loading ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      <span>Initiating Transfer...</span>
                    </>
                  ) : (
                    <>
                      <span>Bridge {quote.amount} USDC</span>
                      <ArrowRight size={16} />
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Transfer Execution & Vertical Stepper Card */
        <div className="bg-secondary/60 backdrop-blur-md rounded-2xl p-4 sm:p-6 border border-divider/40 space-y-5 animate-fade-in">
          {/* Header Info */}
          <div className="flex items-center justify-between pb-3 border-b border-divider/40">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-muted">
                Bridge Progress (
                {isEvmSource
                  ? `${selectedChainDisplayName} → Stellar`
                  : `Stellar → ${selectedChainDisplayName}`}
                )
              </span>
              <div className="flex items-center gap-2 mt-0.5">
                <p className="text-xs font-mono text-muted/80">
                  ID: {transfer.id.slice(0, 10)}...{transfer.id.slice(-6)}
                </p>
                <button
                  type="button"
                  onClick={() => handleCopy(transfer.id, 'transferId')}
                  className="text-muted hover:text-primary p-0.5 rounded transition-colors"
                  title="Copy Transfer ID"
                >
                  {copiedField === 'transferId' ? (
                    <Check size={12} className="text-emerald-400" />
                  ) : (
                    <Copy size={12} />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => refreshStatus?.()}
                  disabled={loading}
                  className="text-muted hover:text-brand p-0.5 rounded transition-colors"
                  title="Refresh Status"
                >
                  <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
                </button>
              </div>
            </div>
            <span
              className={`text-xs px-2.5 py-1 rounded-full font-bold uppercase ${
                displayStatus === 'COMPLETED'
                  ? 'bg-emerald-500/20 text-emerald-400'
                  : displayStatus === 'FAILED'
                    ? 'bg-red-500/20 text-red-400'
                    : displayStatus === 'CANCELLED'
                      ? 'bg-orange-500/20 text-orange-400'
                      : isSignRequired
                        ? 'bg-amber-500/20 text-amber-400 animate-pulse'
                        : 'bg-brand/20 text-brand'
              }`}
            >
              {displayStatus.replace(/_/g, ' ')}
            </span>
          </div>

          <div className="space-y-2.5 py-1">
            {verticalSteps.map((step, idx) => {
              const isLast = idx === verticalSteps.length - 1;
              const isCompleted = step.status === 'completed';
              const isActive = step.status === 'active';
              const isFailed = step.status === 'failed';
              const isCancelled = step.status === 'cancelled';

              return (
                <div key={step.id} className="relative flex gap-3">
                  <div className="flex flex-col items-center">
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-semibold transition-colors shrink-0 ${
                        isCompleted
                          ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-400'
                          : isFailed
                            ? 'bg-red-500/15 border border-red-500/40 text-red-400'
                            : isCancelled
                              ? 'bg-amber-500/15 border border-amber-500/40 text-amber-400'
                              : isActive
                                ? step.requiresAction
                                  ? 'bg-amber-500/15 border border-amber-500/50 text-amber-400'
                                  : 'bg-brand/15 border border-brand/50 text-brand'
                                : 'bg-secondary border border-divider/50 text-muted/60'
                      }`}
                    >
                      {isCompleted ? (
                        <Check size={13} className="stroke-[2.5]" />
                      ) : isFailed || isCancelled ? (
                        <X size={13} className="stroke-[2.5]" />
                      ) : isActive && !step.requiresAction ? (
                        <Loader2 size={12} className="animate-spin text-brand" />
                      ) : (
                        <span>{step.number}</span>
                      )}
                    </div>
                    {!isLast && (
                      <div
                        className={`w-px flex-1 my-1 transition-colors ${
                          isCompleted
                            ? 'bg-emerald-500/40'
                            : isFailed
                              ? 'bg-red-500/30'
                              : isCancelled
                                ? 'bg-amber-500/30'
                                : isActive
                                  ? 'bg-brand/40'
                                  : 'bg-divider/30'
                        }`}
                      />
                    )}
                  </div>

                  <div
                    className={`flex-1 rounded-xl p-3 border transition-colors ${
                      isFailed
                        ? 'bg-red-500/5 border-red-500/30'
                        : isCancelled
                          ? 'bg-amber-500/5 border-amber-500/30'
                          : isActive
                            ? step.requiresAction
                              ? 'bg-secondary border-amber-500/40'
                              : 'bg-secondary border-brand/40'
                            : isCompleted
                              ? 'bg-secondary/60 border-divider/40'
                              : 'bg-secondary/30 border-divider/25 opacity-60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h4
                        className={`text-xs font-semibold ${
                          isFailed
                            ? 'text-red-400'
                            : isCancelled
                              ? 'text-amber-400'
                              : isActive
                                ? 'text-primary'
                                : isCompleted
                                  ? 'text-primary/90'
                                  : 'text-muted'
                        }`}
                      >
                        {step.title}
                      </h4>
                      <span
                        className={`text-[10px] font-medium px-2 py-0.5 rounded-md shrink-0 ${
                          isCompleted
                            ? 'bg-emerald-500/10 text-emerald-400'
                            : isFailed
                              ? 'bg-red-500/10 text-red-400'
                              : isCancelled
                                ? 'bg-amber-500/10 text-amber-400'
                                : isActive
                                  ? step.requiresAction
                                    ? 'bg-amber-500/10 text-amber-400'
                                    : 'bg-brand/10 text-brand'
                                  : 'bg-secondary text-muted/60'
                        }`}
                      >
                        {step.statusLabel}
                      </span>
                    </div>

                    <p className="text-[11px] text-muted mt-0.5 leading-relaxed">
                      {step.description}
                    </p>

                    {/* Tx Hash Link */}
                    {step.txHash && step.txUrl && (
                      <div className="mt-2 pt-2 border-t border-divider/30 flex items-center justify-between text-[11px]">
                        <span className="text-muted font-mono">
                          Tx: {step.txHash.slice(0, 8)}...{step.txHash.slice(-6)}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCopy(step.txHash!, `step_${step.id}`)}
                            className="text-muted hover:text-primary p-0.5"
                            title="Copy Hash"
                          >
                            {copiedField === `step_${step.id}` ? (
                              <Check size={12} className="text-emerald-400" />
                            ) : (
                              <Copy size={12} />
                            )}
                          </button>
                          <a
                            href={step.txUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-brand hover:underline flex items-center gap-0.5 font-medium"
                          >
                            <span>Explorer</span>
                            <ExternalLink size={11} />
                          </a>
                        </div>
                      </div>
                    )}

                    {/* Extra note (Attestation proof) */}
                    {step.extraNote && (
                      <div className="mt-1.5 text-[11px] font-mono text-emerald-400/90 flex items-center gap-1">
                        <Check size={11} />
                        <span>{step.extraNote}</span>
                      </div>
                    )}

                    {/* Step Action Button right inside this step */}
                    {step.requiresAction && step.onAction && (
                      <div className="space-y-2 mt-2.5">
                        <button
                          type="button"
                          onClick={step.onAction}
                          disabled={isSigning}
                          className="w-full py-2.5 px-3 rounded-lg bg-brand hover:bg-brand/90 text-white font-semibold text-xs disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
                        >
                          {isSigning ? (
                            <>
                              <Loader2 size={13} className="animate-spin" />
                              <span>Confirming in Wallet...</span>
                            </>
                          ) : (
                            <>
                              <Zap size={13} className="fill-current text-white" />
                              <span>{step.actionLabel}</span>
                            </>
                          )}
                        </button>

                        {/* Manual Tx Hash Option (for cases where mobile wallet doesn't return hash across bridge) */}
                        <div className="pt-1 text-center">
                          {!showManualInput ? (
                            <button
                              type="button"
                              onClick={() => setShowManualInput(true)}
                              className="text-[11px] text-muted hover:text-brand transition-colors underline"
                            >
                              Signed in wallet but not progressing? Enter Tx Hash
                            </button>
                          ) : (
                            <div className="p-2.5 rounded-lg bg-secondary border border-divider/50 space-y-1.5 text-left">
                              <span className="text-[10px] text-muted font-semibold block">
                                Enter 64-character transaction hash:
                              </span>
                              <div className="flex gap-1.5">
                                <input
                                  type="text"
                                  value={manualHash}
                                  onChange={e => setManualHash(e.target.value)}
                                  placeholder="0a08dc... or 0x..."
                                  className="flex-1 bg-tertiary px-2 py-1 text-xs font-mono rounded border border-divider/40 text-primary placeholder:text-muted/40 focus:outline-none focus:border-brand"
                                />
                                <button
                                  type="button"
                                  disabled={!manualHash.trim() || manualSubmitting}
                                  onClick={async () => {
                                    if (!manualHash.trim()) return;
                                    setManualSubmitting(true);
                                    try {
                                      await manualSubmitTxHash(manualHash.trim());
                                      setManualHash('');
                                      setShowManualInput(false);
                                    } finally {
                                      setManualSubmitting(false);
                                    }
                                  }}
                                  className="px-2.5 py-1 bg-brand text-white text-xs font-bold rounded hover:opacity-90 disabled:opacity-40 shrink-0 flex items-center gap-1"
                                >
                                  {manualSubmitting ? (
                                    <Loader2 size={12} className="animate-spin" />
                                  ) : (
                                    'Submit'
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setShowManualInput(false)}
                                  className="px-2 py-1 text-xs text-muted hover:text-primary rounded border border-divider/40 shrink-0"
                                >
                                  Close
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Dynamic Status Message */}
          {status !== 'COMPLETED' && status !== 'FAILED' && status !== 'CANCELLED' && (
            <div className="flex items-start gap-2.5 rounded-xl border border-brand/25 bg-brand/5 px-3 py-2.5 text-xs text-primary/90">
              <Info size={14} className="shrink-0 mt-0.5 text-brand" />
              <p className="leading-snug">
                If you receive a message to claim your deposit, you must also sign the claim
                transaction in your wallet to complete receipt.
              </p>
            </div>
          )}
          {message && (
            <div className="p-3 rounded-xl bg-secondary/80 border border-divider/40 flex items-center gap-2 text-xs text-primary">
              {(loading ||
                isSigning ||
                [
                  'SOURCE_PENDING',
                  'ATTESTATION_PENDING',
                  'DESTINATION_PENDING',
                  'APPROVAL_PENDING',
                ].includes(status)) && (
                <Loader2 size={14} className="animate-spin text-brand shrink-0" />
              )}
              <span>{message}</span>
            </div>
          )}

          {/* Completed State Celebration */}
          {status === 'COMPLETED' && (
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-center space-y-2">
              <div className="flex items-center justify-center gap-1.5 text-emerald-400 font-bold text-sm">
                <CheckCircle2 size={18} />
                <span>Bridge Transfer Successful!</span>
              </div>
              <p className="text-xs text-muted">
                Received native USDC on {isEvmSource ? 'Stellar' : selectedChainDisplayName}.
              </p>
              <button
                type="button"
                onClick={reset}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition-all shadow-sm"
              >
                Start New Transfer
              </button>
            </div>
          )}

          {/* Failed or Cancelled State */}
          {(status === 'FAILED' || status === 'CANCELLED') && (
            <div
              className={`p-4 rounded-xl border space-y-3 ${
                status === 'CANCELLED'
                  ? 'bg-orange-500/10 border-orange-500/20'
                  : 'bg-red-500/10 border-red-500/20'
              }`}
            >
              <div
                className={`flex items-center gap-2 font-bold text-xs ${
                  status === 'CANCELLED' ? 'text-orange-400' : 'text-red-400'
                }`}
              >
                <AlertCircle size={16} />{' '}
                {status === 'CANCELLED' ? 'Transfer Cancelled / Rejected' : 'Transfer Failed'}
              </div>
              <p className="text-xs text-muted">
                {error ||
                  (status === 'CANCELLED'
                    ? 'Transaction was rejected or cancelled in your wallet.'
                    : 'An error occurred during transfer execution.')}
              </p>
              <div className="flex gap-2">
                {status === 'CANCELLED' && (
                  <button
                    type="button"
                    onClick={retrySignature}
                    className="flex-1 py-2 rounded-lg bg-brand hover:bg-brand/90 text-white font-semibold text-xs transition-colors"
                  >
                    Retry Signing
                  </button>
                )}
                {status === 'FAILED' && transfer?.sourceTxHash && !transfer?.destinationTxHash && (
                  <button
                    type="button"
                    disabled={
                      recovery?.phase === 'CHECKING' ||
                      recovery?.phase === 'REATTESTING' ||
                      recovery?.phase === 'CLAIMING'
                    }
                    onClick={() =>
                      checkClaimStatus(
                        transfer.sourceTxHash!,
                        direction === 'STELLAR_TO_EVM' ? 'STELLAR' : 'EVM',
                        selectedChainId
                      )
                    }
                    className="flex-1 py-2 rounded-lg bg-amber-500/15 border border-amber-500/30 hover:bg-amber-500/25 text-amber-300 font-semibold text-xs transition-colors disabled:opacity-50"
                  >
                    {recovery?.phase === 'CHECKING' ? 'Checking...' : 'Check & Claim'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={reset}
                  className="flex-1 py-2 rounded-lg bg-secondary border border-divider/50 hover:bg-hover text-primary font-semibold text-xs transition-colors"
                >
                  {status === 'FAILED' ? 'Start New Transfer' : 'Dismiss'}
                </button>
              </div>

              {status === 'FAILED' && recovery && (
                <div className="p-3 rounded-xl bg-secondary/90 border border-divider/50 space-y-2 text-xs">
                  <div className="flex items-center gap-2 text-primary">
                    {(recovery.phase === 'CHECKING' ||
                      recovery.phase === 'REATTESTING' ||
                      recovery.phase === 'CLAIMING') && (
                      <Loader2 size={13} className="animate-spin text-brand shrink-0" />
                    )}
                    <span>{recovery.humanMessage}</span>
                  </div>
                  {recovery.phase === 'ATTESTATION_PENDING' && (
                    <button
                      type="button"
                      onClick={() =>
                        checkClaimStatus(
                          recovery.txHash,
                          recovery.sourceKind,
                          recovery.sourceChainId
                        )
                      }
                      className="px-3 py-1.5 rounded-lg bg-secondary border border-divider/50 hover:bg-hover text-primary font-semibold text-[11px]"
                    >
                      Re-check Attestation
                    </button>
                  )}
                  {recovery.phase === 'EXPIRED_NEEDS_REATTEST' && (
                    <button
                      type="button"
                      onClick={reattestAndCheck}
                      className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs transition-all"
                    >
                      Re-attest &amp; Check
                    </button>
                  )}
                  {(recovery.phase === 'CLAIMABLE_EVM' ||
                    recovery.phase === 'CLAIMABLE_STELLAR') && (
                    <button
                      type="button"
                      onClick={() => void executeManualClaim()}
                      className="w-full py-2 rounded-lg bg-brand hover:opacity-90 text-white font-semibold text-xs transition-all"
                    >
                      Claim USDC
                      {recovery.destinationChainName ? ` on ${recovery.destinationChainName}` : ''}
                    </button>
                  )}
                  {recovery.phase === 'CLAIMED' &&
                    recovery.mintTxHash &&
                    recovery.destinationExplorerUrl && (
                      <a
                        href={`${recovery.destinationExplorerUrl}/tx/${recovery.mintTxHash}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-400 hover:underline text-[11px] font-medium"
                      >
                        <span>View Claim Tx</span>
                        <ExternalLink size={11} />
                      </a>
                    )}
                </div>
              )}
            </div>
          )}

          {/* Reset link for non-completed transfers so user is never stuck */}
          {status !== 'COMPLETED' && status !== 'FAILED' && status !== 'CANCELLED' && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={reset}
                className="text-[11px] text-muted hover:text-red-400 hover:underline transition-colors"
              >
                Cancel & Reset Transfer
              </button>
            </div>
          )}
        </div>
      )}

      {/* Auto-Discovered Unclaimed Burns (compact fintech card, only when unclaimed burns exist) */}
      {status === 'IDLE' && !showClaimPanel && claimableBurns.length > 0 && (
        <div className="rounded-xl bg-secondary/70 border border-divider/50 p-3 space-y-2">
          <div className="flex items-center justify-between px-0.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              <span>Pending Claim ({claimableBurns.length})</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowClaimPanel(true)}
                className="text-[11px] font-medium text-brand hover:underline"
              >
                Manual / Copy Proof
              </button>
              <button
                type="button"
                disabled={isScanningBurns}
                onClick={() => void scanUnclaimedBurns()}
                title="Refresh"
                className="text-muted hover:text-primary transition-colors p-0.5"
              >
                <RefreshCw size={11} className={isScanningBurns ? 'animate-spin' : ''} />
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            {claimableBurns.map(item => (
              <div
                key={item.txHash}
                className="px-3 py-2 rounded-lg bg-tertiary/70 border border-divider/30 space-y-1"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="font-semibold text-primary">
                        {item.amountUsdc ? `${item.amountUsdc} USDC` : 'USDC'}
                      </span>
                      <span className="text-muted/60">•</span>
                      <span className="text-[11px] text-muted truncate">
                        {item.sourceChainName ||
                          (item.sourceKind === 'STELLAR' ? 'Stellar' : 'EVM')}{' '}
                        → {item.destinationChainName || 'Destination'}
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-muted/60 truncate">
                      {item.txHash.slice(0, 10)}...{item.txHash.slice(-8)}
                    </div>
                  </div>

                  {(item.phase === 'CLAIMABLE_EVM' || item.phase === 'CLAIMABLE_STELLAR') && (
                    <button
                      type="button"
                      onClick={() => void executeManualClaim(item)}
                      className="px-3 py-1.5 rounded-lg bg-brand text-white font-semibold text-[11px] hover:opacity-90 active:scale-[0.98] transition-all shrink-0"
                    >
                      Claim
                    </button>
                  )}
                  {item.phase === 'CLAIMING' && (
                    <span className="inline-flex items-center gap-1 text-brand text-[11px] font-medium shrink-0">
                      <Loader2 size={12} className="animate-spin" />
                      <span>Claiming</span>
                    </span>
                  )}
                  {item.phase === 'EXPIRED_NEEDS_REATTEST' && (
                    <button
                      type="button"
                      onClick={() => {
                        void checkClaimStatus(
                          item.txHash,
                          item.sourceKind,
                          item.sourceChainId
                        ).then(() => reattestAndCheck());
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 font-semibold text-[11px] hover:bg-amber-500/30 shrink-0"
                    >
                      Re-attest
                    </button>
                  )}
                  {item.phase === 'ATTESTATION_PENDING' && (
                    <span className="text-[11px] text-muted shrink-0">Attesting…</span>
                  )}
                </div>

                {item.error && <div className="text-[10px] text-red-400">{item.error}</div>}
              </div>
            ))}
          </div>
        </div>
      )}
      {!transfer && !showClaimPanel && (
        <div className="flex justify-end px-1">
          <button
            type="button"
            onClick={() => setShowClaimPanel(true)}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted hover:text-primary transition-colors"
          >
            <span>Pending Claims / Manual Mint</span>
            {claimableBurns.length > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 text-[10px] font-semibold">
                {claimableBurns.length}
              </span>
            )}
          </button>
        </div>
      )}
    </div>
  );
};

export default CctpBridgeComponent;
