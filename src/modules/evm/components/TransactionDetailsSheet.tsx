import { X } from 'lucide-react';
import React from 'react';

import { type LocalTransactionWithStatus } from '../hook/useLocalTransactions';
import { type TransactionItem } from '../service/EvmTransactionService';
import TransactionDetailsView from './TransactionDetailsView';

interface TransactionDetailsSheetProps {
  transaction: TransactionItem | LocalTransactionWithStatus;
  isOpen: boolean;
  onClose: () => void;
  chainId: number | string;
  incoming?: boolean;
  isSelf?: boolean;
  onRefresh?: () => void;
  backendStatus?: any;
}

const TransactionDetailsSheet: React.FC<TransactionDetailsSheetProps> = ({
  transaction,
  isOpen,
  onClose,
  chainId,
  incoming,
  isSelf,
  onRefresh,
  backendStatus,
}) => {
  React.useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end md:hidden">
      <div
        className="fixed inset-0 bg-black/65 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
      />
      <div
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 12px)' }}
        className="relative w-full max-h-[86dvh] bg-[var(--color-bg-secondary)] border-t border-[var(--color-border)]/70 rounded-t-3xl flex flex-col overflow-hidden"
      >
        {/* Drag handle */}
        <div className="flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1 rounded-full bg-[var(--color-border-dark)]" />
        </div>

        <div className="flex items-center justify-between px-5 py-2.5 border-b border-[var(--color-border)]/50 shrink-0">
          <h2 className="text-[15px] font-semibold text-[var(--color-text-primary)] tracking-tight">
            Transaction Details
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="w-8 h-8 flex items-center justify-center rounded-full bg-[var(--color-bg-tertiary)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition-colors cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          <TransactionDetailsView
            transaction={transaction}
            chainId={chainId}
            incoming={incoming}
            isSelf={isSelf}
            onRefresh={onRefresh}
            backendStatus={backendStatus}
            embedded
          />
        </div>
      </div>
    </div>
  );
};

export default TransactionDetailsSheet;
