import { fetchApiResponseFromProxy } from '../../../service/apiService';
import type { CctpBridgeTransfer } from '../../../service/evmToStellarCctpService';
import { parseSwapError } from '../utils/swapErrorHandler';

export interface TransactionStatusRequest {
  walletType: string;
  txHash: string;
  provider: string;
}

export interface StoreSwapOrderRequest {
  txHash: string;
  walletAddress: string;
  provider: string;

  fromChain: string;
  fromAddress?: string;
  fromToken: string;

  toChain: string;
  toAddress?: string;
  toToken: string;

  amountIn: string;
  amountOut: string;

  memo?: string;
  usdValue?: number;

  requestId?: string;
  quoteId?: string;

  txType?:
    | 'Native Transfer'
    | 'Token Transfer'
    | 'Token Approval'
    | 'Swap'
    | 'Bridge'
    | 'Contract Call'
    | 'Unknown';
}

export interface StoreSwapOrderResponse {
  deviceId: string;

  txHash: string;
  provider: string;

  quoteId?: string;

  walletAddress: string;

  fromChain: string;
  toChain: string;

  fromToken: string;
  toToken: string;

  amountIn: string;
  amountOut: string;

  status: string;

  blockNumber: number | null;
  confirmedAt: string | null;

  deviceFcmToken: string;

  _id: string;

  createdAt: string;
  updatedAt: string;

  __v: number;
  txType?: string;
}

export interface SwapOrder {
  _id: string;

  requestId?: string;
  quoteId?: string;

  txHash: string;
  provider: string;

  walletAddress: string;

  fromChain: string;
  toChain: string;

  fromToken: string;
  toToken: string;

  amountIn: string;
  amountOut: string;

  status: string;

  blockNumber: number | null;
  confirmedAt: string | null;

  createdAt: string;
  updatedAt: string;

  __v: number;
  txType?: string;
}

export interface BridgeTransfersPage {
  data: CctpBridgeTransfer[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface SwapOrdersResponse {
  data: SwapOrder[];

  total: number;

  page: number;
  limit: number;

  totalPages: number;

  hasNext: boolean;
  hasPrev: boolean;

  bridgeTransfers?: BridgeTransfersPage;
}

// Chain alias mapping
const CHAIN_ALIAS_MAP: Record<string, string> = {
  BNB: 'BSC',
  STELLAR: 'STR',
  SOROBAN: 'SRB',
  PUBNET: 'STR',
  TESTNET: 'STR',
  POLYGON: 'POL',
  ARBITRUM: 'ARB',
  OPTIMISM: 'OPT',
  AVALANCHE: 'AVAX',
};

// Normalize chain name
function normalizeChain(chain: string): string {
  if (!chain) return chain;
  return CHAIN_ALIAS_MAP[chain.toUpperCase()] ?? chain;
}

// Get transaction status
export async function getTransactionStatus(payload: TransactionStatusRequest): Promise<any> {
  try {
    const res = await fetchApiResponseFromProxy<any>(
      '/swapOrders/bridgeOrderStatus',
      'POST',
      payload
    );

    const data = res.data?.data || res.data;

    if (!data) {
      throw new Error('Failed to fetch transaction status');
    }

    return data;
  } catch (error: any) {
    const message = parseSwapError(error);

    throw new Error(message);
  }
}

const recentSwapOrderRequests = new Map<
  string,
  { promise: Promise<StoreSwapOrderResponse>; expiresAt: number }
>();
const SWAP_ORDER_DEDUPE_TTL_MS = 30_000;

export async function storeSwapOrder(
  payload: StoreSwapOrderRequest
): Promise<StoreSwapOrderResponse> {
  const dedupeKey = payload.txHash
    ? `${String(payload.txHash).toLowerCase()}:${payload.txType || ''}`
    : '';
  if (dedupeKey) {
    const existing = recentSwapOrderRequests.get(dedupeKey);
    if (existing && existing.expiresAt > Date.now()) {
      return existing.promise;
    }
  }

  const requestPromise = (async (): Promise<StoreSwapOrderResponse> => {
    try {
      // Whitelist only valid fields defined in backend StoreSwapOrderDto
      const ALLOWED_KEYS = new Set([
        'quoteId',
        'txHash',
        'provider',
        'walletAddress',
        'fromAddress',
        'toAddress',
        'fromChain',
        'toChain',
        'fromToken',
        'toToken',
        'amountIn',
        'amountOut',
        'txType',
        'status',
        'encryptedFusionSecrets',
        'memo',
        'usdValue',
        'depositAddress',
      ]);

      const sanitizedPayload: any = {};
      for (const [key, val] of Object.entries(payload)) {
        if (ALLOWED_KEYS.has(key) && val !== undefined && val !== null && val !== '') {
          sanitizedPayload[key] = val;
        }
      }

      if (sanitizedPayload.fromChain) {
        sanitizedPayload.fromChain = normalizeChain(sanitizedPayload.fromChain);
      }
      if (sanitizedPayload.toChain) {
        sanitizedPayload.toChain = normalizeChain(sanitizedPayload.toChain);
      }

      const res = await fetchApiResponseFromProxy<any>(
        '/swapOrders/store',
        'POST',
        sanitizedPayload,
        1, // retries
        true // keepalive
      );

      const data = res.data?.data || res.data;

      if (!data) {
        throw new Error('Failed to store swap order');
      }

      return data;
    } catch (error: any) {
      if (dedupeKey) {
        recentSwapOrderRequests.delete(dedupeKey);
      }
      const message = parseSwapError(error);

      throw new Error(message);
    }
  })();

  if (dedupeKey) {
    recentSwapOrderRequests.set(dedupeKey, {
      promise: requestPromise,
      expiresAt: Date.now() + SWAP_ORDER_DEDUPE_TTL_MS,
    });
  }

  return requestPromise;
}

// Get swap orders by wallet
export async function getSwapOrdersByWallet(
  address: string,
  page: number = 1,
  limit: number = 10
): Promise<SwapOrdersResponse> {
  try {
    const res = await fetchApiResponseFromProxy<any>(
      `/swapOrders/orderByWallet?address=${address}&limit=${limit}&page=${page}`,
      'GET'
    );

    const data = res.data?.data || res.data;

    if (!data) {
      throw new Error('Failed to fetch swap orders');
    }

    return data;
  } catch (error: any) {
    const message = parseSwapError(error);

    throw new Error(message);
  }
}

export interface UpdateSwapOrderStatusRequest {
  txHash: string;
  orderStatus: string;
}

// Update swap order status
export async function updateSwapOrderStatus(payload: UpdateSwapOrderStatusRequest): Promise<any> {
  try {
    const res = await fetchApiResponseFromProxy<any>('/swapOrders/updateStatus', 'PUT', payload);

    const data = res.data?.data || res.data;

    if (!data) {
      throw new Error('Failed to update swap order status');
    }

    return data;
  } catch (error: any) {
    const message = parseSwapError(error);

    throw new Error(message);
  }
}

export interface FusionOrderFill {
  txHash: string;
  filledMakerAmount: string;
  filledAuctionTakerAmount: string;
  takerFeeAmount: string;
  status: string;
}

export interface FusionOrderStatusResponse {
  status: string;
  makingAmount?: string;
  takingAmount?: string;
  auctionStartDate?: number;
  auctionDuration?: number;
  fills?: FusionOrderFill[];
}

const TERMINAL_FUSION_STATUSES = new Set([
  'executed',
  'completed',
  'expired',
  'refunded',
  'cancelled',
  'failed',
  'filled',
]);
const fusionStatusInFlight = new Map<string, Promise<FusionOrderStatusResponse>>();
const fusionStatusCache = new Map<string, { data: FusionOrderStatusResponse; expiresAt: number }>();

// Get 1inch Fusion Order Status
export async function getFusionOrderStatus(
  chain: string,
  orderHash: string,
  swapProvider: string
): Promise<FusionOrderStatusResponse> {
  const key = `${chain}:${orderHash.toLowerCase()}:${swapProvider}`;
  const now = Date.now();
  const cached = fusionStatusCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const existing = fusionStatusInFlight.get(key);
  if (existing) {
    return existing;
  }

  const request = (async () => {
    try {
      const res = await fetchApiResponseFromProxy<any>(
        `/swap/1inch/orderStatus?chain=${chain}&orderHash=${orderHash}&swapProvider=${swapProvider}`,
        'GET'
      );

      const data = res.data?.data || res.data;
      if (!data) throw new Error('Failed to fetch Fusion order status');

      const typed = data as FusionOrderStatusResponse;
      const statusLower = (typed.status || '').toLowerCase();
      const ttlMs = TERMINAL_FUSION_STATUSES.has(statusLower) ? 10 * 60_000 : 10_000;
      fusionStatusCache.set(key, { data: typed, expiresAt: Date.now() + ttlMs });

      return typed;
    } catch (error: any) {
      const message = parseSwapError(error);
      throw new Error(message);
    } finally {
      fusionStatusInFlight.delete(key);
    }
  })();

  fusionStatusInFlight.set(key, request);
  return request;
}
