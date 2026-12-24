import { Loader2 } from 'lucide-react';
import React from 'react';

interface TransactionButtonProps {
  label: React.ReactNode;
  loadingLabel?: React.ReactNode;
  successLabel?: React.ReactNode;

  isLoading?: boolean;
  isSuccess?: boolean;
  isError?: boolean;
  isDisabled?: boolean;

  onClick: () => void;
  className?: string;
  icon?: React.ReactNode;
}

const TransactionButton: React.FC<TransactionButtonProps> = ({
  label,
  loadingLabel = 'PROCESSING...',
  successLabel = 'COMPLETE!',
  isLoading = false,
  isSuccess = false,
  isError = false,
  isDisabled = false,
  onClick,
  className = '',
  icon,
}) => {
  const baseStyles =
    'w-full inline-flex items-center justify-center gap-2.5 px-5 py-3.5 sm:py-4 rounded-2xl min-h-[52px] sm:min-h-[56px] font-semibold text-[15px] sm:text-base tracking-tight transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)]/50';

  const stateStyles = isError
    ? 'bg-rose-600 text-white hover:bg-rose-500 active:scale-[0.99] cursor-pointer'
    : isSuccess
      ? 'bg-emerald-600 text-white cursor-default'
      : isDisabled && !isLoading
        ? 'bg-[var(--color-bg-tertiary)] border border-[var(--color-border)]/80 text-[var(--color-text-muted)] cursor-not-allowed'
        : isLoading
          ? 'bg-[var(--color-brand-primary)]/85 text-white cursor-wait'
          : 'bg-[var(--color-brand-primary)] hover:bg-[var(--color-brand-primary-hover)] text-white active:scale-[0.99] cursor-pointer shadow-xs';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={isDisabled || isLoading || isSuccess}
      className={`${baseStyles} ${stateStyles} ${className}`}
    >
      {isLoading ? (
        <>
          <Loader2 className="w-5 h-5 animate-spin shrink-0" />
          <span>{loadingLabel}</span>
        </>
      ) : isSuccess ? (
        <span>{successLabel}</span>
      ) : (
        <>
          {icon}
          <span>{label}</span>
        </>
      )}
    </button>
  );
};

export default TransactionButton;
