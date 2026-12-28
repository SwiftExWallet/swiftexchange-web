export interface CctpTimelineStep {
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

export interface CctpStatusMeta {
  label: string;
  tone: 'emerald' | 'amber' | 'red' | 'brand' | 'muted';
  isActionRequired: boolean;
  isTerminal: boolean;
  isPendingWait: boolean;
}

export function getCctpStatusMeta(status: string, hasSourceTx: boolean): CctpStatusMeta {
  const effective =
    hasSourceTx && (status === 'BRIDGE_SIGNATURE_REQUIRED' || status === 'BURN_SIGNATURE_REQUIRED')
      ? 'SOURCE_PENDING'
      : (status || 'CREATED').toUpperCase();

  switch (effective) {
    case 'COMPLETED':
      return {
        label: 'Completed',
        tone: 'emerald',
        isActionRequired: false,
        isTerminal: true,
        isPendingWait: false,
      };
    case 'FAILED':
      return {
        label: 'Failed',
        tone: 'red',
        isActionRequired: true,
        isTerminal: true,
        isPendingWait: false,
      };
    case 'CANCELLED':
      return {
        label: 'Cancelled',
        tone: 'amber',
        isActionRequired: false,
        isTerminal: true,
        isPendingWait: false,
      };
    case 'APPROVAL_SIGNATURE_REQUIRED':
      return {
        label: 'Approval Needed',
        tone: 'amber',
        isActionRequired: true,
        isTerminal: false,
        isPendingWait: false,
      };
    case 'BRIDGE_SIGNATURE_REQUIRED':
    case 'BURN_SIGNATURE_REQUIRED':
      return {
        label: 'Signature Needed',
        tone: 'amber',
        isActionRequired: true,
        isTerminal: false,
        isPendingWait: false,
      };
    case 'STELLAR_SIGNATURE_REQUIRED':
    case 'MINT_SIGNATURE_REQUIRED':
      return {
        label: 'Ready to Mint',
        tone: 'amber',
        isActionRequired: true,
        isTerminal: false,
        isPendingWait: false,
      };
    case 'APPROVAL_PENDING':
      return {
        label: 'Confirming Approval',
        tone: 'brand',
        isActionRequired: false,
        isTerminal: false,
        isPendingWait: true,
      };
    case 'SOURCE_PENDING':
      return {
        label: 'Confirming Burn',
        tone: 'brand',
        isActionRequired: false,
        isTerminal: false,
        isPendingWait: true,
      };
    case 'ATTESTATION_PENDING':
      return {
        label: 'Circle Verifying',
        tone: 'brand',
        isActionRequired: false,
        isTerminal: false,
        isPendingWait: true,
      };
    case 'DESTINATION_PENDING':
      return {
        label: 'Minting USDC',
        tone: 'brand',
        isActionRequired: false,
        isTerminal: false,
        isPendingWait: true,
      };
    default:
      return {
        label: 'Initializing',
        tone: 'muted',
        isActionRequired: false,
        isTerminal: false,
        isPendingWait: true,
      };
  }
}
