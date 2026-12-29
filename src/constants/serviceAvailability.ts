import { ROUTES } from './routes';

export interface RouteServiceBinding {
  serviceId: string;
  label: string;
  provider?: string;
  /** Set to false if the provider component is not currently mounted on this route. */
  mounted?: boolean;
}

export const ROUTE_SERVICE_MAP: Record<string, RouteServiceBinding[]> = {
  [ROUTES.TRADING_EVM_FIAT]: [
    { serviceId: 'kyc', label: 'Alchemy Pay', provider: 'alchemy', mounted: true },
    { serviceId: 'banxa_ramp_provider', label: 'Banxa', provider: 'banxa', mounted: false },
  ],
  [ROUTES.TRADING_EVM_SWAP]: [
    { serviceId: 'swap', label: 'Swap', mounted: true },
    { serviceId: 'eth-swap', label: 'EVM Swap', mounted: true },
  ],
  [ROUTES.TRADING_STELLAR]: [
    { serviceId: 'sdex', label: 'SDEX', mounted: true },
    { serviceId: 'new_offer', label: 'Orderbook', mounted: true },
  ],
  [ROUTES.PORTFOLIO]: [{ serviceId: 'portfolio', label: 'Portfolio', mounted: true }],
  [ROUTES.SEND]: [
    { serviceId: 'send_receive', label: 'Send & Receive', mounted: true },
    { serviceId: 'send_xlm', label: 'XLM Transfers', mounted: true },
  ],
  [ROUTES.RECEIVE]: [{ serviceId: 'send_receive', label: 'Send & Receive', mounted: true }],
  [ROUTES.DASHBOARD]: [{ serviceId: 'home', label: 'Dashboard', mounted: true }],
};

export const SERVICE_ID_TO_ROUTE: Record<string, { route: string; label: string }> = {
  kyc: { route: ROUTES.TRADING_EVM_FIAT, label: 'Open Fiat' },
  banxa_ramp_provider: { route: ROUTES.TRADING_EVM_FIAT, label: 'Open Fiat' },
  swap: { route: ROUTES.TRADING_EVM_SWAP, label: 'Open Swap' },
  'eth-swap': { route: ROUTES.TRADING_EVM_SWAP, label: 'Open Swap' },
  sdex: { route: ROUTES.TRADING_STELLAR, label: 'Open Spot' },
  new_offer: { route: ROUTES.TRADING_STELLAR, label: 'Open Spot' },
  portfolio: { route: ROUTES.PORTFOLIO, label: 'Open Portfolio' },
  send_receive: { route: ROUTES.SEND, label: 'Open Send' },
  send_xlm: { route: ROUTES.SEND, label: 'Open Send' },
  home: { route: ROUTES.DASHBOARD, label: 'Dashboard' },
};

export function getRouteBindingForService(
  serviceId: string
): { route: string; label: string } | null {
  const key = (serviceId || '').trim().toLowerCase();
  return SERVICE_ID_TO_ROUTE[key] ?? null;
}

export const PROVIDER_SERVICE_IDS = {
  alchemy: 'kyc',
  banxa: 'banxa_ramp_provider',
} as const;
