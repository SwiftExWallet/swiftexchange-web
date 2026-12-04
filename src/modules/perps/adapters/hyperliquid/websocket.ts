import { PerpEvent, perpEventBus } from '../../core/events';
import { orderBookStore } from '../../core/stores/orderbookStore';
import { type AssetCtx, useTickerStore } from '../../core/stores/tickerStore';
import { tradeStore } from '../../core/stores/tradeStore';
import { WebSocketManager } from '../../core/websocket/manager';
import { HyperliquidMapper } from './mapper';

export class HyperliquidWebSocket extends WebSocketManager {
  private pendingL2Books = new Map<
    string,
    { symbol: string; bids: any[]; asks: any[]; updateId: number }
  >();
  private pendingBbo = new Map<
    string,
    {
      symbol: string;
      bestBid: { price: string; size: string } | null;
      bestAsk: { price: string; size: string } | null;
      updateId: number;
    }
  >();
  private lastL2BookAt = new Map<string, number>();
  private l2RafId: number | null = null;

  constructor(url: string = 'wss://api.hyperliquid.xyz/ws') {
    super({
      url,
      pingIntervalMs: 50000,
      reconnectBaseDelayMs: 1000,
    });
  }

  private clearPendingL2(): void {
    if (this.l2RafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.l2RafId);
    }
    this.l2RafId = null;
    this.pendingL2Books.clear();
    this.pendingBbo.clear();
  }

  private flushPendingBooks = (): void => {
    this.l2RafId = null;
    this.pendingL2Books.forEach(book => {
      orderBookStore.applySnapshot(book.symbol, book.bids, book.asks, book.updateId);
    });
    this.pendingL2Books.clear();

    this.pendingBbo.forEach(bbo => {
      orderBookStore.applyTopOfBook(bbo.symbol, bbo.bestBid, bbo.bestAsk, bbo.updateId);
    });
    this.pendingBbo.clear();
  };

  private scheduleBookFlush(): void {
    if (typeof requestAnimationFrame === 'function') {
      if (this.l2RafId === null) {
        this.l2RafId = requestAnimationFrame(this.flushPendingBooks);
      }
    } else {
      this.flushPendingBooks();
    }
  }

  public getLastL2BookAt(coin: string): number {
    return this.lastL2BookAt.get(coin) ?? 0;
  }

  public override disconnect(): void {
    this.clearPendingL2();
    super.disconnect();
  }

  protected override handleClose(event: CloseEvent): void {
    this.clearPendingL2();
    super.handleClose(event);
  }

  protected ping(): void {
    this.send({ method: 'ping' });
  }

  protected onReconnect(): void {
    this.send({ method: 'subscribe', subscription: { type: 'allMids' } });

    for (const [topicId] of this.subscriptions.entries()) {
      if (topicId.startsWith('l2Book:')) {
        const coin = topicId.split(':')[1];
        this.send({ method: 'subscribe', subscription: { type: 'l2Book', coin } });
      } else if (topicId.startsWith('bbo:')) {
        const coin = topicId.split(':')[1];
        this.send({ method: 'subscribe', subscription: { type: 'bbo', coin } });
      } else if (topicId.startsWith('trades:')) {
        const coin = topicId.split(':')[1];
        this.send({ method: 'subscribe', subscription: { type: 'trades', coin } });
      } else if (topicId.startsWith('activeAssetCtx:')) {
        const coin = topicId.split(':')[1];
        this.send({ method: 'subscribe', subscription: { type: 'activeAssetCtx', coin } });
      } else if (topicId.startsWith('candle:')) {
        const [, coin, interval] = topicId.split(':');
        this.send({ method: 'subscribe', subscription: { type: 'candle', coin, interval } });
      }
    }
  }

  public subscribeL2Book(coin: string): void {
    const topicId = `l2Book:${coin}`;
    this.subscribe(topicId, { method: 'subscribe', subscription: { type: 'l2Book', coin } });
    this.subscribe(`bbo:${coin}`, { method: 'subscribe', subscription: { type: 'bbo', coin } });
  }

  public unsubscribeL2Book(coin: string): void {
    const topicId = `l2Book:${coin}`;
    this.unsubscribe(topicId, { method: 'unsubscribe', subscription: { type: 'l2Book', coin } });
    this.unsubscribe(`bbo:${coin}`, {
      method: 'unsubscribe',
      subscription: { type: 'bbo', coin },
    });
    this.lastL2BookAt.delete(coin);
    this.pendingL2Books.delete(`${coin}-USDC`);
    this.pendingBbo.delete(`${coin}-USDC`);
  }

  public subscribeTrades(coin: string): void {
    const topicId = `trades:${coin}`;
    this.subscribe(topicId, { method: 'subscribe', subscription: { type: 'trades', coin } });
  }

  public unsubscribeTrades(coin: string): void {
    const topicId = `trades:${coin}`;
    this.unsubscribe(topicId, { method: 'unsubscribe', subscription: { type: 'trades', coin } });
  }

  public subscribeActiveAssetCtx(coin: string): void {
    const topicId = `activeAssetCtx:${coin}`;
    this.subscribe(topicId, {
      method: 'subscribe',
      subscription: { type: 'activeAssetCtx', coin },
    });
  }

  public unsubscribeActiveAssetCtx(coin: string): void {
    const topicId = `activeAssetCtx:${coin}`;
    this.unsubscribe(topicId, {
      method: 'unsubscribe',
      subscription: { type: 'activeAssetCtx', coin },
    });
  }

  public subscribeCandles(coin: string, interval: string): void {
    const topicId = `candle:${coin}:${interval}`;
    this.subscribe(topicId, {
      method: 'subscribe',
      subscription: { type: 'candle', coin, interval },
    });
  }

  public unsubscribeCandles(coin: string, interval: string): void {
    const topicId = `candle:${coin}:${interval}`;
    this.unsubscribe(topicId, {
      method: 'unsubscribe',
      subscription: { type: 'candle', coin, interval },
    });
  }

  protected handleMessage(event: MessageEvent): void {
    try {
      const data = JSON.parse(event.data);

      if (data.channel === 'pong') return;

      if (data.channel === 'l2Book' && data.data) {
        if (data.data.coin) {
          this.lastL2BookAt.set(data.data.coin, Date.now());
        }
        const mappedBook = HyperliquidMapper.mapOrderBook(data.data);
        const updateId = mappedBook.updateId ?? data.data.time ?? 0;
        this.pendingL2Books.set(mappedBook.symbol, {
          symbol: mappedBook.symbol,
          bids: mappedBook.bids,
          asks: mappedBook.asks,
          updateId,
        });
        this.scheduleBookFlush();
      }

      if (data.channel === 'bbo' && data.data) {
        const { coin, time, bbo } = data.data;
        if (coin && Array.isArray(bbo)) {
          const [rawBid, rawAsk] = bbo;
          const symbol = `${coin}-USDC`;
          this.pendingBbo.set(symbol, {
            symbol,
            bestBid: rawBid?.px
              ? { price: String(rawBid.px), size: String(rawBid.sz ?? '0') }
              : null,
            bestAsk: rawAsk?.px
              ? { price: String(rawAsk.px), size: String(rawAsk.sz ?? '0') }
              : null,
            updateId: Number(time ?? 0),
          });
          this.scheduleBookFlush();
        }
      }

      if (data.channel === 'trades' && data.data) {
        const trades = data.data;
        if (trades && trades.length > 0) {
          const mappedTrades = HyperliquidMapper.mapTrade(trades);
          if (mappedTrades.length > 0) {
            tradeStore.addTrades(mappedTrades[0].symbol, mappedTrades);
          }
        }
      }

      if (data.channel === 'activeAssetCtx' && data.data) {
        const { coin, ctx } = data.data;
        if (coin && ctx) {
          const uiSymbol = `${coin}-USDC`;
          ctx.nextFundingTime = HyperliquidMapper.getNextFundingTime();
          useTickerStore.getState().setAssetCtx(uiSymbol, ctx);
        }
      }

      if (data.channel === 'candle' && data.data) {
        const mappedCandles = HyperliquidMapper.mapCandle([data.data]);
        if (mappedCandles.length > 0) {
          perpEventBus.emit(PerpEvent.CANDLE_UPDATED, mappedCandles[0]);
        }
      }

      if (data.channel === 'allMids' && data.data?.mids) {
        const mids = data.data.mids;
        const currentMap = useTickerStore.getState().assetCtxByMarket;
        const updates: Record<string, AssetCtx> = {};
        for (const [coin, midPx] of Object.entries(mids)) {
          const uiSymbol = `${coin}-USDC`;
          const existing = currentMap[uiSymbol];
          if (existing) {
            updates[uiSymbol] = { ...existing, markPx: midPx as string, midPx: midPx as string };
          }
        }
        if (Object.keys(updates).length > 0) {
          useTickerStore.getState().setMultipleAssetCtxs(updates);
        }
      }

      if (data.channel === 'webData2' && data.data) {
        const assetCtxs = data.data.assetCtxs;
        const meta = data.data.meta;
        if (Array.isArray(assetCtxs) && meta?.universe) {
          const contexts: Record<string, AssetCtx> = {};
          assetCtxs.forEach((ctx: any, index: number) => {
            const coin = meta.universe[index]?.name;
            if (coin) {
              const uiSymbol = `${coin}-USDC`;
              ctx.nextFundingTime = HyperliquidMapper.getNextFundingTime();
              contexts[uiSymbol] = ctx;
            }
          });
          useTickerStore.getState().setMultipleAssetCtxs(contexts);
        }
      }
    } catch (e) {
      console.error('Failed to parse Hyperliquid WS message', e);
    }
  }
}
