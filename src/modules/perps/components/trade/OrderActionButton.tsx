import { AlertCircle, Loader2, Wallet, Zap } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

import { useWalletStore } from '../../../walletconnect/store/walletConnectStore';
import { useAsterAgent } from '../../adapters/aster/hooks/useAsterAgent';
import { useHyperliquidAgent } from '../../adapters/hyperliquid/hooks/useHyperliquidAgent';
import { useExchangeManager } from '../../core/ExchangeManager';

interface OrderActionButtonProps {
  onSubmit: (side: 'BUY' | 'SELL') => void;
  isLoading?: boolean;
  onOpenDepositModal: () => void;
  walletBalance: number;
  actionSubtext?: string;
}

export const OrderActionButton: React.FC<OrderActionButtonProps> = ({
  onSubmit,
  isLoading,
  onOpenDepositModal,
  walletBalance,
  actionSubtext,
}) => {
  const { t } = useTranslation('trading');
  const isEvmConnected = useWalletStore(state => !!state.connectedWallets.evm?.address);
  const openWalletModal = useWalletStore(state => state.openModal);

  const asterAgent = useAsterAgent();
  const hyperliquidAgent = useHyperliquidAgent();
  const currentExchange = useExchangeManager(s => s.currentExchange);
  const currentNetwork = useExchangeManager(s => s.currentNetwork);
  const activeAgent = currentExchange === 'hyperliquid' ? hyperliquidAgent : asterAgent;
  const { isReady: isAgentReady, deriveAgentKey, deriveState, error: deriveError } = activeAgent;
  const hasFunds = walletBalance > 0;
  const quoteAsset = currentExchange === 'hyperliquid' ? 'USDC' : 'USDT';
  const rawIsDepositError =
    deriveState === 'error' &&
    (deriveError?.message?.includes('Must deposit') ||
      deriveError?.message?.includes('after deposit') ||
      deriveError?.message?.includes('-5050'));
  const isDepositError = !hasFunds && rawIsDepositError;
  const effectiveDeriveState = hasFunds && rawIsDepositError ? 'idle' : deriveState;
  const isSignerOffline =
    effectiveDeriveState === 'error' &&
    (deriveError?.message?.includes('Signer') ||
      deriveError?.message?.includes('offline') ||
      deriveError?.message?.includes('Unavailable'));
  const isAgentSlotError =
    effectiveDeriveState === 'error' && deriveError?.message?.includes('already used');

  if (!isEvmConnected) {
    return (
      <button
        type="button"
        onClick={openWalletModal}
        className="w-full bg-brand hover:bg-brand-hover text-white rounded-lg py-2.5 font-semibold text-[13px] transition-all mt-2 cursor-pointer shadow-sm flex items-center justify-center gap-2"
      >
        <Wallet className="w-4 h-4" />
        <span>{t('wallet.connectEvmWallet')}</span>
      </button>
    );
  }

  if (!isAgentReady) {
    const isSigning = effectiveDeriveState === 'signing';
    const isError = effectiveDeriveState === 'error';

    return (
      <div className="mt-2 space-y-1.5">
        <button
          type="button"
          onClick={() => {
            if (isDepositError) {
              onOpenDepositModal();
            } else {
              Promise.resolve(deriveAgentKey()).catch(() => {});
            }
          }}
          disabled={isSigning}
          className={`w-full h-10 rounded-lg font-semibold text-[13px] transition-all flex items-center justify-center gap-2 cursor-pointer select-none active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed ${
            isSigning
              ? 'bg-brand/80 text-white cursor-wait'
              : isError
                ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30 hover:bg-rose-500/25'
                : 'bg-brand hover:bg-brand-hover text-white shadow-[0_2px_12px_rgba(var(--color-brand-rgb),0.3)] hover:shadow-[0_4px_20px_rgba(var(--color-brand-rgb),0.45)]'
          }`}
        >
          {isSigning ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin text-white" />
              <span>Waiting for Wallet Signature...</span>
            </>
          ) : isError ? (
            <>
              <AlertCircle className="w-4 h-4 text-rose-400" />
              <span>
                {isDepositError
                  ? currentNetwork === 'testnet'
                    ? 'Claim Faucet to Activate'
                    : 'Deposit to Activate'
                  : isSignerOffline
                    ? 'Trading Engine Maintenance — Retry'
                    : isAgentSlotError
                      ? 'Reconnecting Key Vault — Retry'
                      : 'Signature Rejected — Try Again'}
              </span>
            </>
          ) : (
            <>
              <Zap className="w-4 h-4 text-white fill-white" />
              <span>Enable 1-Click Trading</span>
            </>
          )}
        </button>

        <p className="text-[10px] text-center text-secondary leading-tight">
          {isSigning
            ? 'Confirm the signature request in your wallet'
            : isDepositError
              ? `Account requires initial deposit or faucet funds to activate ${currentExchange === 'hyperliquid' ? 'Hyperliquid' : 'Aster'}`
              : isSignerOffline
                ? 'Secure trading engine is undergoing a brief update. Our team is actively working on it.'
                : isAgentSlotError
                  ? 'Key vault has been refreshed with a clean agent key. Click to activate.'
                  : `One-time signature to activate gas-free execution on ${currentExchange === 'hyperliquid' ? 'Hyperliquid' : 'Aster'}`}
        </p>
      </div>
    );
  }

  const handleAction = (side: 'BUY' | 'SELL') => {
    if (!hasFunds) {
      onOpenDepositModal();
      return;
    }
    onSubmit(side);
  };

  return (
    <div className="mt-2 space-y-1.5">
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => handleAction('BUY')}
          disabled={isLoading}
          className="flex-1 h-10 flex flex-col items-center justify-center rounded-lg font-semibold text-[13px] bg-success text-white hover:bg-success/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm cursor-pointer active:scale-[0.99]"
        >
          <span>{isLoading ? 'Placing...' : !hasFunds ? 'Deposit / Buy' : 'Buy / Long'}</span>
          {actionSubtext && hasFunds && (
            <span className="text-[10px] font-medium opacity-90">{actionSubtext}</span>
          )}
        </button>
        <button
          type="button"
          onClick={() => handleAction('SELL')}
          disabled={isLoading}
          className="flex-1 h-10 flex flex-col items-center justify-center rounded-lg font-semibold text-[13px] bg-danger text-white hover:bg-danger/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm cursor-pointer active:scale-[0.99]"
        >
          <span>{isLoading ? 'Placing...' : !hasFunds ? 'Deposit / Sell' : 'Sell / Short'}</span>
          {actionSubtext && hasFunds && (
            <span className="text-[10px] font-medium opacity-90">{actionSubtext}</span>
          )}
        </button>
      </div>

      {!hasFunds && (
        <div className="flex items-center justify-center gap-1.5 text-[11px] text-secondary">
          <span>Available Margin: 0.00 {quoteAsset}</span>
          <span>•</span>
          <button
            type="button"
            onClick={onOpenDepositModal}
            className="text-brand hover:underline font-medium cursor-pointer"
          >
            {currentNetwork === 'testnet' ? 'Claim Testnet Faucet' : 'Deposit Funds'}
          </button>
        </div>
      )}
    </div>
  );
};
