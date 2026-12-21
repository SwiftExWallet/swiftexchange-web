import { create } from 'zustand';

interface OrderbookEntry {
  price: string;
  amount: string;
  price_r?: { n: number; d: number };
}

interface OrderbookData {
  bids: OrderbookEntry[];
  asks: OrderbookEntry[];
  base?: any;
  counter?: any;
}

interface StellarOrderbookState {
  orderbook: OrderbookData | null;
  isStreaming: boolean;
  lastUpdate: number | null;
  error: string | null;
  streamCloseFunction: (() => void) | null;

  setOrderbook: (data: OrderbookData) => void;
  setStreaming: (isStreaming: boolean) => void;
  setError: (error: string | null) => void;
  setStreamCloseFunction: (fn: (() => void) | null) => void;
  reset: () => void;
}

let pendingOrderbook: OrderbookData | null = null;
let orderbookRafId: number | null = null;

export const useStellarOrderbookStore = create<StellarOrderbookState>(set => ({
  orderbook: null,
  isStreaming: false,
  lastUpdate: null,
  error: null,
  streamCloseFunction: null,

  setOrderbook: data => {
    if (typeof requestAnimationFrame === 'undefined') {
      set({ orderbook: data, lastUpdate: Date.now(), error: null });
      return;
    }

    if (orderbookRafId === null) {
      set({ orderbook: data, lastUpdate: Date.now(), error: null });
      orderbookRafId = requestAnimationFrame(() => {
        orderbookRafId = null;
        if (pendingOrderbook !== null) {
          const next = pendingOrderbook;
          pendingOrderbook = null;
          set({ orderbook: next, lastUpdate: Date.now(), error: null });
        }
      });
    } else {
      pendingOrderbook = data;
    }
  },

  setStreaming: isStreaming => set({ isStreaming }),

  setError: error => set({ error, isStreaming: false }),

  setStreamCloseFunction: fn => set({ streamCloseFunction: fn }),

  reset: () => {
    if (orderbookRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(orderbookRafId);
    }
    orderbookRafId = null;
    pendingOrderbook = null;
    set({
      orderbook: null,
      isStreaming: false,
      lastUpdate: null,
      error: null,
      streamCloseFunction: null,
    });
  },
}));
