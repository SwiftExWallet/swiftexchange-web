/**
 * Core types & interfaces for the isolated, reusable Gasless module.
 * Designed so Swap, Send, and future flows can plug into any GaslessProvider.
 */

export interface Eip1193Provider {
  request: (args: {
    method: string;
    params?: unknown[] | Record<string, unknown>;
  }) => Promise<unknown>;
}

export interface GaslessCall {
  to: `0x${string}`;
  data: `0x${string}`;
  value?: bigint | string;
}

export interface GaslessTokenInfo {
  address: string;
  symbol: string;
  decimals: number;
  chainId: number;
  isNative?: boolean;
}

export interface WalletCapabilities {
  /** EIP-5792 wallet_getCapabilities supported */
  supportsGetCapabilities: boolean;
  /** EIP-5792 wallet_sendCalls + ERC-7677 paymasterService supported on this chain */
  supportsPaymasterService: boolean;
  /** Wallet supports signing an EIP-7702 authorization (native or custom method) */
  supportsEip7702: boolean;
  /** Optional custom EIP-7702 signing method exposed by our own extension/app */
  eip7702SignMethod?: string;
  /** Raw capabilities map returned by wallet_getCapabilities */
  rawCapabilities?: Record<string, unknown>;
  /** Human-readable reason if unsupported */
  reason?: string;
}

export type GaslessProviderId = 'oneinch_fusion' | 'oneinch_fusion_plus' | 'pimlico_7702';

export interface GaslessQuoteRequest {
  fromChainId: number;
  toChainId: number;
  sellToken: GaslessTokenInfo;
  buyToken: GaslessTokenInfo;
  amount: string; // raw base units (wei)
  humanAmount: string; // formatted decimal string
  senderAddress: `0x${string}`;
  recipientAddress?: `0x${string}`;
  slippageBps?: number;
  /** Optional pre-built calls for generic sponsored execution (e.g., Uniswap or Send) */
  calls?: GaslessCall[];
  /** Optional lazy resolver for swap calldata (e.g., Uniswap /swap) when Pimlico7702Provider is selected */
  resolveCalls?: () => Promise<GaslessCall[]>;
  /** Prefer Pimlico7702Provider over 1inch Fusion on same-chain swaps when wallet supports Pimlico */
  preferPimlicoUniswap?: boolean;
  /** Optional raw quote from existing quote hook */
  rawQuote?: Record<string, unknown>;
  preset?: 'fast' | 'medium' | 'slow';
}

export interface GaslessQuote {
  providerId: GaslessProviderId;
  providerLabel: string;
  fromChainId: number;
  toChainId: number;
  sellToken: GaslessTokenInfo;
  buyToken: GaslessTokenInfo;
  sellAmountRaw: string;
  estimatedBuyAmountRaw: string;
  minBuyAmountRaw: string;
  /** Gas fee in USD or output token (0 for sponsored) */
  feeDisplay: string;
  routeSummary: string;
  /** Unix timestamp (ms) when quote expires */
  expiresAt: number;
  /** Whether an ERC-20 approval is still required before/with this gasless action */
  requiresApproval: boolean;
  /** Whether EIP-2612 permit can cover approval gaslessly */
  supportsPermit: boolean;
  /** Provider-specific payload */
  raw: Record<string, unknown>;
}

export type SigningNoticeType = 'order' | 'authorization' | 'permit';

export interface GaslessSigningRequest {
  providerId: GaslessProviderId;
  chainId: number;
  /** Human-readable notice shown BEFORE wallet popup opens */
  noticeTitle: string;
  noticeDescription: string;
  noticeType: SigningNoticeType;
  /** Human-readable typed data / call summary for safety preview */
  readablePreview: Array<{ label: string; value: string }>;
  /** EIP-712 typed data (for Fusion / Fusion+ / Permit) */
  typedData?: {
    domain: Record<string, unknown>;
    types: Record<string, Array<{ name: string; type: string }>>;
    primaryType: string;
    message: Record<string, unknown>;
  };
  /** Batched calls (for wallet_sendCalls / Pimlico 7702) */
  calls?: GaslessCall[];
  /** Optional delegation address (must pass allowlist check) */
  delegationAddress?: `0x${string}`;
  /** Provider-specific metadata carried to submit() */
  metadata: Record<string, unknown>;
}

export interface GaslessSignedPayload {
  providerId: GaslessProviderId;
  signingRequest: GaslessSigningRequest;
  signature: string;
  /** For wallet_sendCalls, wallet returns a call bundle ID directly */
  bundleId?: string;
  /** Optional EIP-7702 signed authorization object */
  authorization?: Record<string, unknown>;
  /** Optional permit signature if approval was combined */
  permitSignature?: string;
}

export type GaslessExecutionPhase =
  | 'idle'
  | 'checking_capabilities'
  | 'quoting'
  | 'ready'
  | 'waiting_for_signature'
  | 'signed'
  | 'submitted'
  | 'confirmed'
  | 'failed';

export interface GaslessStatusResult {
  phase: GaslessExecutionPhase;
  txHash?: string;
  orderHash?: string;
  userOpHash?: string;
  explorerUrl?: string;
  error?: string;
  reason?: string;
}

export interface GaslessProvider {
  readonly id: GaslessProviderId;
  readonly label: string;

  isSupported(
    chainId: number,
    token: GaslessTokenInfo,
    walletCaps: WalletCapabilities,
    toChainId?: number
  ): Promise<{ supported: boolean; reason?: string }>;

  quote(request: GaslessQuoteRequest): Promise<GaslessQuote>;

  buildSigningRequest(
    quote: GaslessQuote,
    walletAddress: `0x${string}`,
    provider: Eip1193Provider,
    walletCaps: WalletCapabilities
  ): Promise<GaslessSigningRequest>;

  submit(
    signed: GaslessSignedPayload,
    provider: Eip1193Provider,
    walletCaps: WalletCapabilities
  ): Promise<{ id: string; txHash?: string; orderHash?: string; userOpHash?: string }>;

  getStatus(id: string, chainId: number, provider?: Eip1193Provider): Promise<GaslessStatusResult>;
}
