import { fetchApiResponseFromServer } from '../../../service/apiService';

export type OnOffRampProvider = 'alchemy' | 'banxa' | 'moonpay';
export type OnOffRampSide = 'buy' | 'sell';

export interface UnifiedAssetOption {
  value: string;
  label: string;
  code: string;
  symbol: string;
  network: string;
  networkLabel?: string;
  icon?: string;
}

export interface UnifiedFiatOption {
  value: string;
  label: string;
  currency: string;
  name?: string;
}

export interface UnifiedPaymentMethodOption {
  value: string;
  label: string;
  id: string;
}

export interface OnOffRampAssetsResult {
  cryptos: UnifiedAssetOption[];
  fiats: UnifiedFiatOption[];
  paymentMethods: UnifiedPaymentMethodOption[];
}

export interface OnOffRampQuoteResult {
  outputAmount: string;
  feeAmount?: string;
  networkFeeAmount?: string;
  raw: unknown;
}

const DEFAULT_MOONPAY_FIATS: UnifiedFiatOption[] = [
  { value: 'usd', label: 'USD - US Dollar', currency: 'USD', name: 'US Dollar' },
  { value: 'eur', label: 'EUR - Euro', currency: 'EUR', name: 'Euro' },
  { value: 'gbp', label: 'GBP - British Pound', currency: 'GBP', name: 'British Pound' },
  { value: 'cad', label: 'CAD - Canadian Dollar', currency: 'CAD', name: 'Canadian Dollar' },
  { value: 'aud', label: 'AUD - Australian Dollar', currency: 'AUD', name: 'Australian Dollar' },
];

export function extractCheckoutUrl(payload: unknown): string | null {
  if (!payload) return null;
  if (typeof payload === 'string') {
    return /^https?:\/\//i.test(payload) ? payload : null;
  }
  if (typeof payload !== 'object') return null;

  const obj = payload as Record<string, unknown>;
  const directKeys = ['url', 'checkoutUrl', 'checkout_url', 'payUrl', 'redirectUrl'];
  for (const key of directKeys) {
    const val = obj[key];
    if (typeof val === 'string' && /^https?:\/\//i.test(val)) {
      return val;
    }
  }

  for (const nestedKey of ['success', 'data', 'order', 'result']) {
    if (obj[nestedKey]) {
      const found = extractCheckoutUrl(obj[nestedKey]);
      if (found) return found;
    }
  }
  return null;
}

function unwrapArray(value: unknown): any[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj.data)) return obj.data;
    if (Array.isArray(obj.coins)) return obj.coins;
    if (Array.isArray(obj.fiats)) return obj.fiats;
    if (Array.isArray(obj.paymentMethods)) return obj.paymentMethods;
  }
  return [];
}

function normalizeBanxaAssets(raw: any): OnOffRampAssetsResult {
  const root = raw?.data?.crypto_assets ? raw.data : raw;
  const rawCryptos = unwrapArray(root?.crypto_assets);
  const rawFiats = unwrapArray(root?.fiat_currencies);
  const rawMethods = unwrapArray(root?.payment_methods);

  const cryptos: UnifiedAssetOption[] = [];
  for (const c of rawCryptos) {
    const symbol = String(c.coin_code || c.code || c.symbol || '').toUpperCase();
    const name = String(c.coin_name || c.name || symbol);
    if (!symbol) continue;

    const blockchains = Array.isArray(c.blockchains)
      ? c.blockchains
      : Array.isArray(c.supported_blockchains)
        ? c.supported_blockchains
        : [];

    if (blockchains.length > 0) {
      for (const b of blockchains) {
        const net = String(b.code || b.blockchain || b.network || b.id || '');
        const netDesc = String(b.description || b.name || net);
        if (!net) continue;
        cryptos.push({
          value: `${symbol}_${net}`,
          label: `${symbol} (${netDesc})`,
          code: symbol,
          symbol,
          network: net,
          networkLabel: netDesc,
          icon: typeof c.logo === 'string' ? c.logo : undefined,
        });
      }
    } else {
      const net = String(c.blockchain || c.network || symbol);
      cryptos.push({
        value: `${symbol}_${net}`,
        label: `${symbol} (${name})`,
        code: symbol,
        symbol,
        network: net,
        icon: typeof c.logo === 'string' ? c.logo : undefined,
      });
    }
  }

  const fiats: UnifiedFiatOption[] = rawFiats
    .map((f: any) => {
      const currency = String(f.fiat_code || f.code || f.currency || '').toUpperCase();
      const name = String(f.fiat_name || f.name || currency);
      return currency ? { value: currency, label: `${currency} - ${name}`, currency, name } : null;
    })
    .filter((x): x is UnifiedFiatOption => Boolean(x));

  const paymentMethods: UnifiedPaymentMethodOption[] = rawMethods
    .map((m: any) => {
      const id = String(m.id ?? m.paymentMethodId ?? '');
      const label = String(m.name || m.description || `Method #${id}`);
      return id ? { value: id, label, id } : null;
    })
    .filter((x): x is UnifiedPaymentMethodOption => Boolean(x));

  return {
    cryptos,
    fiats: fiats.length > 0 ? fiats : DEFAULT_MOONPAY_FIATS,
    paymentMethods,
  };
}

function normalizeMoonPayAssets(raw: any): OnOffRampAssetsResult {
  const groups = Array.isArray(raw?.groups) ? raw.groups : [];
  const cryptos: UnifiedAssetOption[] = [];

  for (const g of groups) {
    const currencies = Array.isArray(g?.currencies) ? g.currencies : [];
    for (const c of currencies) {
      const code = String(c.code || '');
      const symbol = String(c.symbol || code).toUpperCase();
      const chainLabel = String(c.chainLabel || g.label || c.network || '');
      if (!code) continue;
      cryptos.push({
        value: code,
        label: `${symbol} (${chainLabel})`,
        code,
        symbol,
        network: String(c.network || g.network || ''),
        networkLabel: chainLabel,
      });
    }
  }

  return {
    cryptos,
    fiats: DEFAULT_MOONPAY_FIATS,
    paymentMethods: [],
  };
}

export async function fetchOnOffRampAssets(
  provider: 'banxa' | 'moonpay',
  side: OnOffRampSide
): Promise<OnOffRampAssetsResult> {
  const res = await fetchApiResponseFromServer<any>(
    `/on-off-ramp/assets?provider=${encodeURIComponent(provider)}&side=${encodeURIComponent(side)}`,
    'GET'
  );
  if (!res.data) {
    throw new Error('Failed to load supported assets');
  }
  return provider === 'banxa' ? normalizeBanxaAssets(res.data) : normalizeMoonPayAssets(res.data);
}

export async function fetchOnOffRampQuote(params: {
  provider: 'banxa' | 'moonpay';
  side: OnOffRampSide;
  amount: string;
  crypto: string;
  fiat: string;
  network?: string;
  paymentMethodId?: string;
}): Promise<OnOffRampQuoteResult> {
  const body =
    params.provider === 'moonpay'
      ? {
          provider: 'moonpay',
          side: params.side,
          code: params.crypto,
          crypto: params.crypto,
          amount: Number(params.amount),
          fiat: params.fiat.toLowerCase(),
        }
      : {
          provider: 'banxa',
          side: params.side,
          paymentMethodId: params.paymentMethodId || '6003',
          crypto: params.crypto,
          blockchain: params.network,
          network: params.network,
          fiat: params.fiat.toUpperCase(),
          ...(params.side === 'buy'
            ? { fiatAmount: params.amount }
            : { cryptoAmount: params.amount }),
        };

  const res = await fetchApiResponseFromServer<any>('/on-off-ramp/quote', 'POST', body);
  const payload = res.data;
  if (!payload) {
    throw new Error('No quote data received');
  }

  if (params.provider === 'moonpay') {
    const out = payload.outputAmount ?? payload.quoteCurrencyAmount ?? payload.baseCurrencyAmount;
    if (out === undefined || out === null) {
      throw new Error('Invalid quote response');
    }
    return {
      outputAmount: String(out),
      feeAmount: payload.feeAmount !== undefined ? String(payload.feeAmount) : undefined,
      networkFeeAmount:
        payload.networkFeeAmount !== undefined ? String(payload.networkFeeAmount) : undefined,
      raw: payload,
    };
  }

  // Banxa quote parsing
  const dataNode = payload.data?.data ?? payload.data ?? payload;
  const prices = Array.isArray(dataNode?.prices) ? dataNode.prices[0] : dataNode;
  const out =
    params.side === 'buy'
      ? (prices?.coin_amount ?? prices?.coinAmount ?? prices?.cryptoAmount ?? dataNode?.coinAmount)
      : (prices?.fiat_amount ?? prices?.fiatAmount ?? dataNode?.fiatAmount);

  if (out === undefined || out === null) {
    throw new Error('Invalid Banxa quote response');
  }

  return {
    outputAmount: String(out),
    feeAmount: prices?.fee_amount !== undefined ? String(prices.fee_amount) : undefined,
    networkFeeAmount: prices?.network_fee !== undefined ? String(prices.network_fee) : undefined,
    raw: payload,
  };
}

export async function createOnOffRampOrder(params: {
  provider: 'banxa' | 'moonpay';
  side: OnOffRampSide;
  amount: string;
  crypto: string;
  fiat: string;
  network?: string;
  paymentMethodId?: string;
  walletAddress?: string;
}): Promise<{ url: string; raw: unknown }> {
  if (params.provider === 'moonpay') {
    const res = await fetchApiResponseFromServer<any>('/on-off-ramp/link', 'POST', {
      provider: 'moonpay',
      side: params.side,
      code: params.crypto,
      crypto: params.crypto,
      amount: Number(params.amount),
      fiat: params.fiat.toLowerCase(),
      ...(params.walletAddress ? { wallet: params.walletAddress } : {}),
    });
    const url = extractCheckoutUrl(res.data);
    if (!url) {
      throw new Error('Checkout link could not be generated');
    }
    return { url, raw: res.data };
  }

  const res = await fetchApiResponseFromServer<any>('/on-off-ramp/order', 'POST', {
    provider: 'banxa',
    side: params.side,
    paymentMethodId: params.paymentMethodId || '6003',
    crypto: params.crypto,
    blockchain: params.network,
    network: params.network,
    fiat: params.fiat.toUpperCase(),
    walletAddress: params.walletAddress || '',
    ...(params.side === 'buy' ? { fiatAmount: params.amount } : { cryptoAmount: params.amount }),
  });

  const url = extractCheckoutUrl(res.data);
  if (!url) {
    throw new Error('Checkout link could not be generated');
  }
  return { url, raw: res.data };
}
