import { type PerpNetwork, getHyperliquidConfig } from '../../core/config/networks';
import type { PerpExchange } from '../../core/interfaces/exchange';
import type { Market, OrderBook, Ticker } from '../../core/models';
import { HyperliquidMarkets } from './markets';
import { HyperliquidOrderBook } from './orderbook';
import { HyperliquidSigner } from './signer';
import { HyperliquidWebSocket } from './websocket';

export class HyperliquidClient implements PerpExchange {
  public readonly network: PerpNetwork;
  private readonly marketsApi: HyperliquidMarkets;
  private readonly orderBookApi: HyperliquidOrderBook;
  private readonly wsClient: HyperliquidWebSocket;
  public readonly signer: HyperliquidSigner;
  private l2FallbackTimers = new Map<string, ReturnType<typeof setInterval>>();
  private l2FallbackInFlight = new Set<string>();
  private l2AbortControllers = new Map<string, AbortController>();

  constructor(network: PerpNetwork = 'mainnet') {
    this.network = network;
    const config = getHyperliquidConfig(network);
    this.marketsApi = new HyperliquidMarkets(config.restUrl);
    this.orderBookApi = new HyperliquidOrderBook(config.restUrl);
    this.wsClient = new HyperliquidWebSocket(config.wsUrl);
    this.signer = new HyperliquidSigner();
  }

  public async connect(): Promise<void> {
    await this.wsClient.connect();
  }

  public async disconnect(): Promise<void> {
    for (const timer of this.l2FallbackTimers.values()) {
      clearInterval(timer);
    }
    this.l2FallbackTimers.clear();
    this.l2FallbackInFlight.clear();
    for (const ctrl of this.l2AbortControllers.values()) {
      ctrl.abort();
    }
    this.l2AbortControllers.clear();
    this.wsClient.disconnect();
  }

  public async getMarkets(): Promise<Market[]> {
    return this.marketsApi.getMarkets();
  }

  public async getOrderBook(symbol: string): Promise<OrderBook> {
    const coin = this.extractCoinFromSymbol(symbol);
    return this.orderBookApi.getOrderBook(coin);
  }

  public async subscribeOrderBook(
    symbol: string,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    _callback?: (ob: OrderBook) => void
  ): Promise<void> {
    const coin = this.extractCoinFromSymbol(symbol);
    // 1. Subscribe to real-time L2 + BBO WS streams
    this.wsClient.subscribeL2Book(coin);

    // 2. Concurrently fetch instant REST L2 snapshot to eliminate any render delay
    this.orderBookApi.getOrderBook(coin).catch(err => {
      console.warn('[HyperliquidClient] HTTP initial L2 snapshot fallback error:', err);
    });

    // 3. Lightweight 1s fallback depth refresh when public l2Book WS is quiet
    if (!this.l2FallbackTimers.has(coin)) {
      const timer = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        if (this.l2FallbackInFlight.has(coin)) return;
        const lastWsAt = this.wsClient.getLastL2BookAt(coin);
        if (Date.now() - lastWsAt < 950) return;

        this.l2FallbackInFlight.add(coin);
        const ctrl = new AbortController();
        this.l2AbortControllers.set(coin, ctrl);
        this.orderBookApi
          .getOrderBook(coin, ctrl.signal)
          .catch(() => {
            // ignore transient fallback errors
          })
          .finally(() => {
            this.l2FallbackInFlight.delete(coin);
            if (this.l2AbortControllers.get(coin) === ctrl) {
              this.l2AbortControllers.delete(coin);
            }
          });
      }, 1000);
      this.l2FallbackTimers.set(coin, timer);
    }
  }

  public async unsubscribeOrderBook(symbol: string): Promise<void> {
    const coin = this.extractCoinFromSymbol(symbol);
    const timer = this.l2FallbackTimers.get(coin);
    if (timer !== undefined) {
      clearInterval(timer);
      this.l2FallbackTimers.delete(coin);
    }
    const ctrl = this.l2AbortControllers.get(coin);
    if (ctrl) {
      ctrl.abort();
      this.l2AbortControllers.delete(coin);
    }
    this.l2FallbackInFlight.delete(coin);
    this.wsClient.unsubscribeL2Book(coin);
  }

  public async subscribeTicker(
    symbol: string,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    _callback?: (ticker: Ticker) => void
  ): Promise<void> {
    const coin = this.extractCoinFromSymbol(symbol);
    this.wsClient.subscribeTrades(coin);
    this.wsClient.subscribeActiveAssetCtx(coin);
  }

  public async unsubscribeTicker(symbol: string): Promise<void> {
    const coin = this.extractCoinFromSymbol(symbol);
    this.wsClient.unsubscribeTrades(coin);
    this.wsClient.unsubscribeActiveAssetCtx(coin);
  }

  public subscribeCandles(coin: string, interval: string): void {
    this.wsClient.subscribeCandles(coin, interval);
  }

  public unsubscribeCandles(coin: string, interval: string): void {
    this.wsClient.unsubscribeCandles(coin, interval);
  }

  public async getCandles(
    coin: string,
    interval: string,
    startTime: number,
    endTime: number
  ): Promise<import('../../core/models').Candle[]> {
    const cleanCoin = this.extractCoinFromSymbol(coin);
    return this.marketsApi.getCandles(cleanCoin, interval, startTime, endTime);
  }

  private extractCoinFromSymbol(symbol: string): string {
    if (!symbol) return '';
    return (
      symbol
        .replace(/[-_]/g, '')
        .toUpperCase()
        .replace(/(USDT|USDC|USD)+$/g, '') || symbol
    );
  }
}
