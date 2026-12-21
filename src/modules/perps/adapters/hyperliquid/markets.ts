import type { Market } from '../../core/models';
import { marketStore } from '../../core/stores/marketStore';
import { type AssetCtx, useTickerStore } from '../../core/stores/tickerStore';
import { HttpTransport } from '../../core/transport/http';
import { HyperliquidMapper } from './mapper';
import type { HlMetaResponse } from './mapper';

export class HyperliquidMarkets extends HttpTransport {
  private inFlightMarkets: Promise<Market[]> | null = null;
  private lastMarketsAt = 0;

  constructor(baseUrl: string = 'https://api.hyperliquid.xyz') {
    super({
      baseUrl,
      timeoutMs: 15000,
      maxRetries: 3,
    });
  }

  /**
   * Fetches the market metadata, updates the normalized store, and returns the models.
   */
  public async getMarkets(): Promise<Market[]> {
    if (marketStore.isHydrated() && Date.now() - this.lastMarketsAt < 15_000) {
      return marketStore.getAllMarkets();
    }

    if (this.inFlightMarkets) {
      return this.inFlightMarkets;
    }

    this.inFlightMarkets = (async () => {
      const response = await this.post<any[]>('/info', {
        type: 'metaAndAssetCtxs',
      });

      const meta: HlMetaResponse = response[0];
      const assetCtxs: any[] = response[1];

      const mapped = HyperliquidMapper.mapMarkets(meta);
      marketStore.setMarkets(mapped);
      this.lastMarketsAt = Date.now();

      if (Array.isArray(assetCtxs) && meta?.universe) {
        const contexts: Record<string, AssetCtx> = {};
        assetCtxs.forEach((ctx, index) => {
          const coin = meta.universe[index]?.name;
          if (coin) {
            const uiSymbol = `${coin}-USDC`;
            ctx.nextFundingTime = HyperliquidMapper.getNextFundingTime();
            contexts[uiSymbol] = ctx;
          }
        });
        useTickerStore.getState().setMultipleAssetCtxs(contexts);
      }

      return mapped;
    })().finally(() => {
      this.inFlightMarkets = null;
    });

    return this.inFlightMarkets;
  }

  /**
   * Fetches historical candles (k-lines) for a specific coin.
   */
  public async getCandles(
    coin: string,
    interval: string,
    startTime: number,
    endTime: number
  ): Promise<import('../../core/models').Candle[]> {
    const response = await this.post<any[]>('/info', {
      type: 'candleSnapshot',
      req: {
        coin,
        interval,
        startTime,
        endTime,
      },
    });

    return HyperliquidMapper.mapCandle(response);
  }
}
