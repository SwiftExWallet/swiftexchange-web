import { ArrowUpRight, Clock, RefreshCw } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';

import { ROUTES } from '@/constants/routes';
import {
  type SwapOrder,
  getSwapOrdersByWallet,
} from '@/modules/evm/service/evmTransactionStatusService';
import {
  type LocalTransaction,
  getLocalTransactions,
} from '@/modules/evm/service/localTransactionService';
import {
  findChain,
  getChainLogoUrl,
  getGlobalAssetMetadata,
  isStellarChainId,
} from '@/modules/evm/utils/Chainregistry';
import { useWalletStore } from '@/modules/walletconnect/store/walletConnectStore';
import {
  CCTP_SUPPORTED_EVM_CHAINS,
  type CctpBridgeTransfer,
} from '@/service/evmToStellarCctpService';

const MAX_RECENT_ITEMS = 6;
const CACHE_TTL_MS = 60_000;
const STELLAR_LOGO =
  'https://coin-images.coingecko.com/coins/images/100/large/Stellar_symbol_black_RGB.png';

interface RecentActivityItem {
  hash: string;
  title: string;
  subtitle: string;
  amountLabel?: string;
  secondaryAmountLabel?: string;
  fromToken?: string;
  toToken?: string;
  fromChainLogo?: string;
  toChainLogo?: string;
  showDualIcon: boolean;
  status: 'success' | 'pending' | 'failed';
  timestamp: number;
}

interface CacheEntry {
  items: RecentActivityItem[];
  fetchedAt: number;
}

const activityCache = new Map<string, CacheEntry>();

function normalizeStatus(raw?: string): 'success' | 'pending' | 'failed' {
  if (!raw) return 'pending';
  const s = raw.toLowerCase();
  if (s === 'completed' || s === 'executed' || s === 'success' || s === 'filled') return 'success';
  if (
    s === 'failed' ||
    s === 'cancelled' ||
    s === 'expired' ||
    s === 'invalid' ||
    s === 'refunded' ||
    s === 'exhausted'
  ) {
    return 'failed';
  }
  return 'pending';
}

function formatNumericAmount(raw?: string | number | null): string {
  if (raw === null || raw === undefined || raw === '') return '';
  const num = typeof raw === 'number' ? raw : parseFloat(String(raw));
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num < 0.000001) return '<0.000001';
  if (num < 0.01) return num.toFixed(6).replace(/\.?0+$/, '');
  if (num < 1) return num.toFixed(4).replace(/\.?0+$/, '');
  if (num >= 1000) return num.toLocaleString(undefined, { maximumFractionDigits: 2 });
  return num.toFixed(4).replace(/\.?0+$/, '');
}

function formatRelative(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const secs = Math.floor(diff / 1000);
  if (secs < 60) return 'Just now';
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(ts).toLocaleDateString();
}

function shortHash(hash: string): string {
  if (!hash || hash.length < 12) return hash;
  return `${hash.slice(0, 6)}…${hash.slice(-4)}`;
}

function resolveChainLogo(chainSymbol: string | number | undefined, network: string): string {
  if (!chainSymbol) return '';
  const s = String(chainSymbol).toUpperCase();
  if (
    s === 'STR' ||
    s === 'SRB' ||
    s === 'STELLAR' ||
    s === 'PUBNET' ||
    s === 'TESTNET' ||
    isStellarChainId(chainSymbol)
  ) {
    return STELLAR_LOGO;
  }
  const found = findChain(String(chainSymbol), network as any);
  const id = found ? found.chainId : chainSymbol;
  return getChainLogoUrl(id) || '';
}

function mapOrder(order: SwapOrder, network: string): RecentActivityItem {
  const fromToken = order.fromToken || '';
  const toToken = order.toToken || '';
  const isDiffToken = Boolean(
    fromToken && toToken && fromToken.toUpperCase() !== toToken.toUpperCase()
  );
  const isDiffChain = Boolean(
    order.fromChain &&
    order.toChain &&
    order.fromChain.toUpperCase() !== order.toChain.toUpperCase()
  );

  const txTypeLabel = order.txType || (isDiffChain ? 'Bridge' : isDiffToken ? 'Swap' : 'Transfer');
  const lowerType = txTypeLabel.toLowerCase();
  const isApproval = lowerType.includes('approval') || lowerType.includes('approve');

  const title = isApproval
    ? `Approve ${fromToken || toToken || 'Token'}`
    : isDiffToken
      ? `${fromToken} → ${toToken}`
      : isDiffChain
        ? `Bridge ${fromToken || toToken}`
        : fromToken || toToken || shortHash(order.txHash);

  const chainLabel = isDiffChain
    ? `${order.fromChain} → ${order.toChain}`
    : order.fromChain || order.toChain || '';

  const amtOut = formatNumericAmount(order.amountOut);
  const amtIn = formatNumericAmount(order.amountIn);

  let amountLabel: string | undefined;
  let secondaryAmountLabel: string | undefined;

  if (!isApproval) {
    if (amtOut && toToken) {
      amountLabel = `+${amtOut} ${toToken}`;
      if (isDiffToken && amtIn && fromToken) {
        secondaryAmountLabel = `-${amtIn} ${fromToken}`;
      }
    } else if (amtIn && fromToken) {
      amountLabel = `${amtIn} ${fromToken}`;
    }
  }

  return {
    hash: order.txHash,
    title,
    subtitle: [txTypeLabel, chainLabel].filter(Boolean).join(' · '),
    amountLabel,
    secondaryAmountLabel,
    fromToken: fromToken || toToken,
    toToken: isApproval ? undefined : toToken,
    fromChainLogo: resolveChainLogo(order.fromChain, network),
    toChainLogo: isDiffChain ? resolveChainLogo(order.toChain, network) : undefined,
    showDualIcon: !isApproval && (isDiffToken || isDiffChain) && Boolean(toToken),
    status: normalizeStatus(order.status),
    timestamp: order.createdAt ? new Date(order.createdAt).getTime() : Date.now(),
  };
}

function resolveBridgeEvmChain(
  bt: CctpBridgeTransfer,
  network: 'mainnet' | 'testnet'
): { symbol: string; name: string; logo: string } {
  const key = (bt.direction === 'STELLAR_TO_EVM' ? bt.destinationChain : bt.sourceChain) || '';
  const lower = key.toLowerCase();
  const match = CCTP_SUPPORTED_EVM_CHAINS.find(
    c =>
      c.mainnet.sourceChainKey === lower ||
      c.testnet.sourceChainKey === lower ||
      c.id === lower ||
      (bt.sourceChainId &&
        (c.mainnet.chainId === Number(bt.sourceChainId) ||
          c.testnet.chainId === Number(bt.sourceChainId)))
  );
  if (match) {
    return {
      symbol: match.symbol,
      name: match[network].displayName || match.name,
      logo: match.logo,
    };
  }
  return { symbol: 'ETH', name: key || 'EVM', logo: '' };
}

function mapBridgeTransfer(
  bt: CctpBridgeTransfer,
  network: 'mainnet' | 'testnet'
): RecentActivityItem {
  const isEvmSource = bt.direction !== 'STELLAR_TO_EVM';
  const evm = resolveBridgeEvmChain(bt, network);
  const fromLabel = isEvmSource ? evm.name : 'Stellar';
  const toLabel = isEvmSource ? 'Stellar' : evm.name;
  const amt = formatNumericAmount(bt.amount);

  return {
    hash: bt.sourceTxHash || bt.id,
    title: 'Bridge USDC',
    subtitle: `CCTP · ${fromLabel} → ${toLabel}`,
    amountLabel: amt ? `${amt} USDC` : undefined,
    fromToken: 'USDC',
    toToken: 'USDC',
    fromChainLogo: isEvmSource ? evm.logo : STELLAR_LOGO,
    toChainLogo: isEvmSource ? STELLAR_LOGO : evm.logo,
    showDualIcon: true,
    status: normalizeStatus(bt.status),
    timestamp: bt.createdAt ? new Date(bt.createdAt).getTime() : Date.now(),
  };
}

function mapLocalTx(tx: LocalTransaction, network: string): RecentActivityItem {
  const desc = tx.description || '';
  const typeLabel = tx.type ? tx.type.charAt(0).toUpperCase() + tx.type.slice(1) : 'Transaction';
  const swapMatch = desc.match(/Swap\s+(?:([\d.]+)\s+)?([A-Za-z0-9]+)\s+to\s+([A-Za-z0-9]+)/i);
  const sendMatch = desc.match(/(?:Send|Transfer)\s+(?:([\d.]+)\s+)?([A-Za-z0-9]+)/i);

  let fromToken = '';
  let toToken = '';
  let amountLabel: string | undefined;

  if (swapMatch) {
    if (swapMatch[1]) amountLabel = `${formatNumericAmount(swapMatch[1])} ${swapMatch[2]}`;
    fromToken = swapMatch[2];
    toToken = swapMatch[3];
  } else if (sendMatch) {
    if (sendMatch[1]) amountLabel = `${formatNumericAmount(sendMatch[1])} ${sendMatch[2]}`;
    fromToken = sendMatch[2];
  }

  return {
    hash: tx.hash,
    title: desc || typeLabel,
    subtitle: `${typeLabel} · ${shortHash(tx.hash)}`,
    amountLabel,
    fromToken: fromToken || undefined,
    toToken: toToken || undefined,
    fromChainLogo: resolveChainLogo(tx.chainId, network),
    showDualIcon: Boolean(
      fromToken && toToken && fromToken.toUpperCase() !== toToken.toUpperCase()
    ),
    status: normalizeStatus(tx.status),
    timestamp: tx.timestamp || Date.now(),
  };
}

const TokenAvatar = ({
  symbol,
  chainLogo,
  borderClass = 'border-[var(--color-border)]/70',
}: {
  symbol?: string;
  chainLogo?: string;
  borderClass?: string;
}) => {
  const logo = symbol ? getGlobalAssetMetadata(symbol)?.logoURI : undefined;
  const fallback = symbol ? symbol.slice(0, 2).toUpperCase() : 'TX';

  return (
    <div className="relative w-8 h-8 shrink-0">
      <div
        className={`w-8 h-8 rounded-full bg-[var(--color-bg-tertiary)] border ${borderClass} flex items-center justify-center overflow-hidden`}
      >
        {logo ? (
          <img
            src={logo}
            alt={symbol || ''}
            className="w-full h-full object-cover"
            onError={e => {
              e.currentTarget.style.display = 'none';
            }}
          />
        ) : (
          <span className="text-[10px] font-bold text-[var(--color-text-secondary)]">
            {fallback}
          </span>
        )}
      </div>
      {chainLogo && (
        <img
          src={chainLogo}
          alt=""
          className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border border-[var(--color-bg-secondary)] bg-[var(--color-bg-secondary)] object-cover"
        />
      )}
    </div>
  );
};

const STATUS_BADGE: Record<RecentActivityItem['status'], { label: string; cls: string }> = {
  success: { label: 'Success', cls: 'bg-emerald-500/10 text-emerald-400' },
  pending: { label: 'Pending', cls: 'bg-amber-500/10 text-amber-400' },
  failed: { label: 'Failed', cls: 'bg-rose-500/10 text-rose-400' },
};

const RecentActivityPanel = () => {
  const { connectedWallets, network } = useWalletStore(
    useShallow(s => ({
      connectedWallets: s.connectedWallets,
      network: s.network,
    }))
  );

  const addresses = useMemo(() => {
    return Object.values(connectedWallets)
      .map(w => w?.address)
      .filter((addr): addr is string => Boolean(addr));
  }, [connectedWallets]);

  const cacheKey = useMemo(
    () =>
      `${network}:${addresses
        .map(a => a.toLowerCase())
        .sort()
        .join(',')}`,
    [network, addresses]
  );

  const [items, setItems] = useState<RecentActivityItem[]>(() => {
    const cached = activityCache.get(cacheKey);
    return cached ? cached.items : [];
  });
  const [loading, setLoading] = useState(false);

  const loadRecent = useCallback(
    async (force = false) => {
      if (addresses.length === 0) {
        setItems([]);
        return;
      }

      const cached = activityCache.get(cacheKey);
      if (!force && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
        setItems(cached.items);
        return;
      }

      const localItems = getLocalTransactions(addresses, network).map(tx =>
        mapLocalTx(tx, network)
      );
      if (localItems.length > 0 && !cached) {
        setItems(localItems.slice(0, MAX_RECENT_ITEMS));
      }

      setLoading(true);
      try {
        const responses = await Promise.all(
          addresses.map(addr => getSwapOrdersByWallet(addr, 1, MAX_RECENT_ITEMS).catch(() => null))
        );

        const remoteItems: RecentActivityItem[] = [];
        responses.forEach(res => {
          if (res?.data && Array.isArray(res.data)) {
            res.data.forEach(order => remoteItems.push(mapOrder(order, network)));
          }
          if (res?.bridgeTransfers?.data && Array.isArray(res.bridgeTransfers.data)) {
            res.bridgeTransfers.data.forEach(bt =>
              remoteItems.push(mapBridgeTransfer(bt, network))
            );
          }
        });

        const seen = new Set<string>();
        const merged: RecentActivityItem[] = [];
        [...localItems, ...remoteItems].forEach(item => {
          const key = item.hash.toLowerCase();
          if (!key || seen.has(key)) return;
          seen.add(key);
          merged.push(item);
        });

        merged.sort((a, b) => b.timestamp - a.timestamp);
        const top = merged.slice(0, MAX_RECENT_ITEMS);

        activityCache.set(cacheKey, { items: top, fetchedAt: Date.now() });
        setItems(top);
      } finally {
        setLoading(false);
      }
    },
    [addresses, network, cacheKey]
  );

  useEffect(() => {
    void loadRecent(false);
  }, [loadRecent]);

  if (addresses.length === 0) {
    return (
      <div className="px-5 py-14 text-center">
        <Clock size={20} className="mx-auto text-[var(--color-text-muted)] mb-2.5 opacity-70" />
        <p className="text-sm font-medium text-[var(--color-text-primary)] mb-1">
          No wallet connected
        </p>
        <p className="text-xs text-[var(--color-text-muted)]">
          Connect a wallet to see your recent transactions.
        </p>
      </div>
    );
  }

  return (
    <div>
      {loading && items.length === 0 ? (
        <div className="divide-y divide-[var(--color-border)]/35">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="flex items-center gap-3 px-4 sm:px-5 py-3">
              <div className="w-8 h-8 rounded-full bg-[var(--color-bg-tertiary)] animate-pulse shrink-0" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3.5 w-32 bg-[var(--color-bg-tertiary)] animate-pulse rounded" />
                <div className="h-3 w-20 bg-[var(--color-bg-tertiary)] animate-pulse rounded" />
              </div>
              <div className="h-5 w-14 bg-[var(--color-bg-tertiary)] animate-pulse rounded-full" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="px-5 py-14 text-center">
          <Clock size={20} className="mx-auto text-[var(--color-text-muted)] mb-2.5 opacity-70" />
          <p className="text-sm font-medium text-[var(--color-text-primary)] mb-1">
            No recent activity
          </p>
          <p className="text-xs text-[var(--color-text-muted)] mb-4">
            Your recent swaps, transfers, and bridges will show up here.
          </p>
          <Link
            to={ROUTES.TRANSACTIONS}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-medium bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition-colors"
          >
            <span>Open full history</span>
            <ArrowUpRight size={13} />
          </Link>
        </div>
      ) : (
        <div className="divide-y divide-[var(--color-border)]/35">
          {items.map(item => {
            const badge = STATUS_BADGE[item.status];
            return (
              <Link
                key={item.hash}
                to={`${ROUTES.TRANSACTIONS}?hash=${encodeURIComponent(item.hash)}`}
                className="flex items-center gap-3 px-3.5 sm:px-5 py-3 hover:bg-[var(--color-bg-hover)]/65 transition-colors group"
              >
                {/* Token Icon(s) + Chain Badge */}
                {item.showDualIcon ? (
                  <div
                    className="relative shrink-0 flex items-center"
                    style={{ width: 48, height: 32 }}
                  >
                    <div className="z-10">
                      <TokenAvatar symbol={item.fromToken} chainLogo={item.fromChainLogo} />
                    </div>
                    <div className="-ml-4">
                      <TokenAvatar
                        symbol={item.toToken}
                        chainLogo={item.toChainLogo || item.fromChainLogo}
                        borderClass="border-[var(--color-bg-secondary)]"
                      />
                    </div>
                  </div>
                ) : (
                  <TokenAvatar symbol={item.fromToken} chainLogo={item.fromChainLogo} />
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold text-[var(--color-text-primary)] truncate group-hover:text-[var(--color-brand-accent)] transition-colors">
                      {item.title}
                    </span>
                    <span
                      className={`hidden sm:inline-flex px-1.5 py-0.5 rounded-full text-[10px] font-semibold leading-none shrink-0 ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--color-text-muted)] truncate mt-0.5">
                    {item.subtitle} · {formatRelative(item.timestamp)}
                  </div>
                </div>

                <div className="text-right shrink-0 tabular-nums">
                  {item.amountLabel ? (
                    <>
                      <div
                        className={`text-[12.5px] font-semibold leading-tight ${
                          item.amountLabel.startsWith('+')
                            ? 'text-emerald-400'
                            : 'text-[var(--color-text-primary)]'
                        }`}
                      >
                        {item.amountLabel}
                      </div>
                      {item.secondaryAmountLabel && (
                        <div className="text-[11px] text-[var(--color-text-muted)] leading-tight mt-0.5">
                          {item.secondaryAmountLabel}
                        </div>
                      )}
                    </>
                  ) : (
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  )}
                  {item.amountLabel && (
                    <span
                      className={`sm:hidden inline-flex mt-0.5 px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold leading-none ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* Footer: Refresh + View Full History */}
      <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-2.5 border-t border-[var(--color-border)]/45 bg-[var(--color-bg-tertiary)]/30">
        <button
          type="button"
          onClick={() => void loadRecent(true)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
          <span>{loading ? 'Refreshing…' : 'Refresh'}</span>
        </button>

        <Link
          to={ROUTES.TRANSACTIONS}
          className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-brand-accent)] hover:text-[var(--color-brand-primary-hover)] transition-colors"
        >
          <span>View full history</span>
          <ArrowUpRight size={13} />
        </Link>
      </div>
    </div>
  );
};

export default memo(RecentActivityPanel);
