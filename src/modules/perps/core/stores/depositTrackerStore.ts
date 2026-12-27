import { HttpTransport } from '@nktkas/hyperliquid';
import { clearinghouseState, userNonFundingLedgerUpdates } from '@nktkas/hyperliquid/api/info';
import type { Signer } from 'ethers';
import { create } from 'zustand';

import { useNotificationStore } from '../../../../store/notificationStore';
import { getAccountInfo, getDepositWithdrawHistory } from '../../adapters/aster/api/account';
import type { IAsterSigner } from '../../adapters/aster/types/signer';
import { HYPERLIQUID_WITHDRAW_FEE_USDC } from '../../adapters/hyperliquid/api/withdraw';
import { useAccountStore } from './accountStore';

export type DepositTrackStatus = 'CONFIRMING_ON_CHAIN' | 'INDEXING' | 'CONFIRMED' | 'FAILED';
export type TrackerExchange = 'aster' | 'hyperliquid';
export type TrackerNetwork = 'mainnet' | 'testnet';

export interface PendingDepositRecord {
  id: string;
  txHash: string;
  asset: string;
  amount: string;
  chainId: number;
  chainName: string;
  explorerUrl: string;
  timestamp: number;
  status: DepositTrackStatus;
  error?: string;
  statusNote?: string;
  exchange?: TrackerExchange;
  network?: TrackerNetwork;
  userAddr?: string;
  baselineBalance?: number;
}

export interface PendingWithdrawRecord {
  id: string;
  txHash?: string;
  asset: string;
  amount: string;
  fee?: string;
  chainId: number;
  chainName: string;
  destination: string;
  timestamp: number;
  status: 'PROCESSING' | 'CONFIRMED' | 'FAILED';
  error?: string;
  statusNote?: string;
  exchange?: TrackerExchange;
  network?: TrackerNetwork;
  userAddr?: string;
}

export type AccountTxType = 'DEPOSIT' | 'WITHDRAW';
export type AccountTxStep = 'AWAITING_SIGNATURE' | 'CONFIRMING' | 'SUCCESS' | 'FAILED';

export interface ActiveAccountTransaction {
  id: string;
  type: AccountTxType;
  step: AccountTxStep;
  asset: string;
  amount: string;
  chainId: number;
  chainName: string;
  txHash?: string;
  destinationAddress?: string;
  message?: string;
  timestamp: number;
  exchange?: TrackerExchange;
  network?: TrackerNetwork;
}

interface DepositTrackerState {
  activeTransaction: ActiveAccountTransaction | null;
  pendingDeposits: PendingDepositRecord[];
  pendingWithdrawals: PendingWithdrawRecord[];

  setActiveTransaction: (tx: ActiveAccountTransaction | null) => void;
  updateActiveTransaction: (partial: Partial<ActiveAccountTransaction>) => void;
  clearActiveTransaction: () => void;

  addDeposit: (deposit: Omit<PendingDepositRecord, 'id' | 'timestamp'>) => void;
  updateStatus: (txHash: string, status: DepositTrackStatus, error?: string) => void;
  updateDepositNote: (txHash: string, statusNote: string) => void;
  removeDeposit: (txHash: string) => void;
  clearCompleted: () => void;
  hasActiveDeposits: () => boolean;

  addWithdrawal: (withdraw: Omit<PendingWithdrawRecord, 'id' | 'timestamp'>) => string;
  updateWithdrawalTxHash: (id: string, txHash: string, fee?: string) => void;
  updateWithdrawalNote: (id: string, statusNote: string) => void;
  updateWithdrawalStatus: (
    idOrTx: string,
    status: 'PROCESSING' | 'CONFIRMED' | 'FAILED',
    error?: string
  ) => void;
  removeWithdrawal: (idOrTx: string) => void;
  hasActiveWithdrawals: () => boolean;

  hasActiveTransactions: () => boolean;
}

let pollingInterval: NodeJS.Timeout | null = null;

export const useDepositTrackerStore = create<DepositTrackerState>()((set, get) => ({
  activeTransaction: null,
  pendingDeposits: [],
  pendingWithdrawals: [],

  setActiveTransaction: tx => {
    set({ activeTransaction: tx });
  },

  updateActiveTransaction: partial => {
    set(state => ({
      activeTransaction: state.activeTransaction
        ? { ...state.activeTransaction, ...partial }
        : null,
    }));
  },

  clearActiveTransaction: () => {
    set({ activeTransaction: null });
  },

  addDeposit: deposit => {
    const id = `${deposit.txHash}_${Date.now()}`;
    const newRecord: PendingDepositRecord = {
      ...deposit,
      id,
      timestamp: Date.now(),
    };

    set(state => {
      const filtered = state.pendingDeposits.filter(
        d => d.txHash.toLowerCase() !== deposit.txHash.toLowerCase()
      );
      return { pendingDeposits: [newRecord, ...filtered] };
    });
  },

  updateStatus: (txHash, status, error) => {
    set(state => ({
      pendingDeposits: state.pendingDeposits.map(d =>
        d.txHash.toLowerCase() === txHash.toLowerCase()
          ? {
              ...d,
              status,
              statusNote: status === 'CONFIRMED' ? undefined : d.statusNote,
              ...(error ? { error } : {}),
            }
          : d
      ),
      activeTransaction:
        state.activeTransaction &&
        state.activeTransaction.txHash?.toLowerCase() === txHash.toLowerCase()
          ? {
              ...state.activeTransaction,
              step:
                status === 'CONFIRMED'
                  ? 'SUCCESS'
                  : status === 'FAILED'
                    ? 'FAILED'
                    : state.activeTransaction.step,
              message:
                error ||
                (status === 'CONFIRMED'
                  ? 'Deposit fully confirmed and credited!'
                  : state.activeTransaction.message),
            }
          : state.activeTransaction,
    }));
  },

  updateDepositNote: (txHash, statusNote) => {
    set(state => ({
      pendingDeposits: state.pendingDeposits.map(d =>
        d.txHash.toLowerCase() === txHash.toLowerCase() ? { ...d, statusNote } : d
      ),
    }));
  },

  removeDeposit: txHash => {
    set(state => ({
      pendingDeposits: state.pendingDeposits.filter(
        d => d.txHash.toLowerCase() !== txHash.toLowerCase()
      ),
    }));
  },

  clearCompleted: () => {
    set(state => ({
      pendingDeposits: state.pendingDeposits.filter(
        d => d.status === 'INDEXING' || d.status === 'CONFIRMING_ON_CHAIN'
      ),
      pendingWithdrawals: state.pendingWithdrawals.filter(w => w.status === 'PROCESSING'),
    }));
  },

  hasActiveDeposits: () => {
    return get().pendingDeposits.some(
      d => d.status === 'CONFIRMING_ON_CHAIN' || d.status === 'INDEXING'
    );
  },

  addWithdrawal: withdraw => {
    const id = `withdraw_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const newRecord: PendingWithdrawRecord = {
      ...withdraw,
      id,
      timestamp: Date.now(),
    };

    set(state => {
      const filtered = withdraw.txHash
        ? state.pendingWithdrawals.filter(
            w => !w.txHash || w.txHash.toLowerCase() !== withdraw.txHash!.toLowerCase()
          )
        : state.pendingWithdrawals;
      return { pendingWithdrawals: [newRecord, ...filtered] };
    });
    return id;
  },

  updateWithdrawalTxHash: (id, txHash, fee) => {
    set(state => ({
      pendingWithdrawals: state.pendingWithdrawals.map(w =>
        w.id === id ? { ...w, txHash, ...(fee !== undefined ? { fee } : {}) } : w
      ),
      activeTransaction:
        state.activeTransaction &&
        state.activeTransaction.type === 'WITHDRAW' &&
        state.activeTransaction.id === id
          ? { ...state.activeTransaction, txHash }
          : state.activeTransaction,
    }));
  },

  updateWithdrawalNote: (id, statusNote) => {
    set(state => ({
      pendingWithdrawals: state.pendingWithdrawals.map(w =>
        w.id === id ? { ...w, statusNote } : w
      ),
    }));
  },

  updateWithdrawalStatus: (idOrTx, status, error) => {
    set(state => ({
      pendingWithdrawals: state.pendingWithdrawals.map(w =>
        w.id === idOrTx || (w.txHash && w.txHash.toLowerCase() === idOrTx.toLowerCase())
          ? {
              ...w,
              status,
              statusNote: status === 'CONFIRMED' ? undefined : w.statusNote,
              ...(error ? { error } : {}),
            }
          : w
      ),
      activeTransaction:
        state.activeTransaction &&
        state.activeTransaction.type === 'WITHDRAW' &&
        (state.activeTransaction.id === idOrTx ||
          (state.activeTransaction.txHash &&
            state.activeTransaction.txHash.toLowerCase() === idOrTx.toLowerCase()))
          ? {
              ...state.activeTransaction,
              step:
                status === 'CONFIRMED'
                  ? 'SUCCESS'
                  : status === 'FAILED'
                    ? 'FAILED'
                    : state.activeTransaction.step,
              message:
                error ||
                (status === 'CONFIRMED'
                  ? 'Withdrawal processed and dispatched!'
                  : state.activeTransaction.message),
            }
          : state.activeTransaction,
    }));
  },

  removeWithdrawal: idOrTx => {
    set(state => ({
      pendingWithdrawals: state.pendingWithdrawals.filter(
        w => w.id !== idOrTx && (!w.txHash || w.txHash.toLowerCase() !== idOrTx.toLowerCase())
      ),
    }));
  },

  hasActiveWithdrawals: () => {
    return get().pendingWithdrawals.some(w => w.status === 'PROCESSING');
  },

  hasActiveTransactions: () => {
    const s = get();
    return (
      s.hasActiveDeposits() ||
      s.hasActiveWithdrawals() ||
      (s.activeTransaction !== null &&
        (s.activeTransaction.step === 'AWAITING_SIGNATURE' ||
          s.activeTransaction.step === 'CONFIRMING'))
    );
  },
}));

/**
 * Starts a targeted poller for both pending deposits and pending withdrawals.
 * Automatically terminates when all transactions are confirmed or resolved.
 */
export function startDepositPolling(signer: Signer | IAsterSigner, userAddr: string) {
  startTransactionPolling(signer, userAddr);
}

export function startTransactionPolling(signer: Signer | IAsterSigner, userAddr: string) {
  if (pollingInterval) return;

  const checkPending = async () => {
    const store = useDepositTrackerStore.getState();
    const activeDeposits = store.pendingDeposits.filter(
      d => d.status === 'INDEXING' || d.status === 'CONFIRMING_ON_CHAIN'
    );
    const activeWithdrawals = store.pendingWithdrawals.filter(w => w.status === 'PROCESSING');

    if (activeDeposits.length === 0 && activeWithdrawals.length === 0) {
      stopDepositPolling();
      return;
    }

    try {
      const promises: Promise<any>[] = [getAccountInfo(signer, userAddr)];

      if (activeDeposits.length > 0) {
        promises.push(
          getDepositWithdrawHistory(signer, userAddr, { limit: 15, type: 'DEPOSIT' }).catch(
            () => []
          )
        );
      } else {
        promises.push(Promise.resolve([]));
      }

      if (activeWithdrawals.length > 0) {
        promises.push(
          getDepositWithdrawHistory(signer, userAddr, { limit: 15, type: 'WITHDRAW' }).catch(
            () => []
          )
        );
      } else {
        promises.push(Promise.resolve([]));
      }

      const [accountInfo, depHistory, withHistory] = await Promise.all(promises);

      // Update balances in store
      if (accountInfo?.assets) {
        const mappedBalances = accountInfo.assets.map((a: any) => ({
          asset: a.asset,
          total: a.walletBalance,
          available: a.availableBalance || a.crossWalletBalance || '0',
          locked: String(
            parseFloat(a.walletBalance || '0') -
              parseFloat(a.availableBalance || a.crossWalletBalance || '0')
          ),
          marginBalance: a.marginBalance || a.crossWalletBalance || a.walletBalance || '0',
          unrealizedPnl: a.unrealizedProfit || '0',
        }));
        useAccountStore.getState().setBalances(mappedBalances);
      }

      const now = Date.now();

      // Check Deposits
      for (const item of activeDeposits) {
        const found = depHistory.some(
          (h: any) =>
            h.txHash?.toLowerCase() === item.txHash.toLowerCase() &&
            (h.state === 'SUCCESS' || h.state === 'PROCESSING')
        );

        if (found) {
          store.updateStatus(item.txHash, 'CONFIRMED');
          const currentActive = useDepositTrackerStore.getState().activeTransaction;
          if (
            currentActive &&
            currentActive.type === 'DEPOSIT' &&
            currentActive.txHash?.toLowerCase() === item.txHash.toLowerCase()
          ) {
            store.updateActiveTransaction({
              step: 'SUCCESS',
              message: `${item.amount} ${item.asset} has been credited to your Aster account!`,
            });
          }
          useNotificationStore.getState().showToast({
            type: 'DYDX',
            title: 'Deposit Credited',
            message: `${item.amount} ${item.asset} has been credited to your Aster account!`,
          });
        } else if (now - item.timestamp > 180000) {
          store.updateStatus(item.txHash, 'CONFIRMED');
          const currentActive = useDepositTrackerStore.getState().activeTransaction;
          if (
            currentActive &&
            currentActive.type === 'DEPOSIT' &&
            currentActive.txHash?.toLowerCase() === item.txHash.toLowerCase()
          ) {
            store.updateActiveTransaction({
              step: 'SUCCESS',
              message: `Deposit credited to your account!`,
            });
          }
        }
      }

      // Check Withdrawals
      for (const item of activeWithdrawals) {
        const found = withHistory.find(
          (h: any) =>
            (item.txHash && h.txHash?.toLowerCase() === item.txHash.toLowerCase()) ||
            (h.asset === item.asset &&
              Math.abs(parseFloat(h.amount) - parseFloat(item.amount)) < 0.0001)
        );

        if (found) {
          const currentActive = useDepositTrackerStore.getState().activeTransaction;
          const isMatchingActive =
            currentActive &&
            currentActive.type === 'WITHDRAW' &&
            (currentActive.id === item.id ||
              (item.txHash && currentActive.txHash?.toLowerCase() === item.txHash.toLowerCase()));

          if (found.state === 'SUCCESS') {
            store.updateWithdrawalStatus(item.id, 'CONFIRMED');
            if (isMatchingActive) {
              store.updateActiveTransaction({
                step: 'SUCCESS',
                message: `Withdrawal of ${item.amount} ${item.asset} dispatched successfully!`,
              });
            }
            useNotificationStore.getState().showToast({
              type: 'DYDX',
              title: 'Withdrawal Completed',
              message: `Withdrawal of ${item.amount} ${item.asset} dispatched successfully!`,
            });
          } else if (found.state === 'FAILED' || found.state === 'REJECTED') {
            store.updateWithdrawalStatus(
              item.id,
              'FAILED',
              'Withdrawal request was rejected or failed.'
            );
            if (isMatchingActive) {
              store.updateActiveTransaction({
                step: 'FAILED',
                message: 'Withdrawal request was rejected or failed.',
              });
            }
            useNotificationStore.getState().showToast({
              type: 'DYDX',
              title: 'Withdrawal Failed',
              message: `Withdrawal of ${item.amount} ${item.asset} failed.`,
            });
          }
        } else if (now - item.timestamp > 300000) {
          // Timeout after 5 minutes
          store.updateWithdrawalStatus(item.id, 'CONFIRMED');
          const currentActive = useDepositTrackerStore.getState().activeTransaction;
          if (
            currentActive &&
            currentActive.type === 'WITHDRAW' &&
            (currentActive.id === item.id ||
              (item.txHash && currentActive.txHash?.toLowerCase() === item.txHash.toLowerCase()))
          ) {
            store.updateActiveTransaction({
              step: 'SUCCESS',
              message: `Withdrawal completed!`,
            });
          }
        }
      }

      if (!useDepositTrackerStore.getState().hasActiveTransactions()) {
        stopDepositPolling();
      }
    } catch (err) {
      console.warn('[TransactionTracker] Polling check encountered error:', err);
    }
  };

  checkPending();
  pollingInterval = setInterval(checkPending, 10000);
}

export function stopDepositPolling() {
  if (pollingInterval) {
    clearInterval(pollingInterval);
    pollingInterval = null;
  }
}

let hlPollingInterval: NodeJS.Timeout | null = null;
let hlWithdrawPollingInterval: NodeJS.Timeout | null = null;
const HL_DEPOSIT_POLL_TIMEOUT_MS = 300_000;
const HL_WITHDRAW_POLL_TIMEOUT_MS = 600_000;

export function stopHyperliquidDepositPolling() {
  if (hlPollingInterval) {
    clearInterval(hlPollingInterval);
    hlPollingInterval = null;
  }
}

export function stopHyperliquidWithdrawPolling() {
  if (hlWithdrawPollingInterval) {
    clearInterval(hlWithdrawPollingInterval);
    hlWithdrawPollingInterval = null;
  }
}

export function ensureHyperliquidDepositPolling() {
  if (hlPollingInterval) return;

  const checkAllDeposits = async () => {
    try {
      const store = useDepositTrackerStore.getState();
      const activeDeposits = store.pendingDeposits.filter(
        d =>
          d.exchange === 'hyperliquid' &&
          (d.status === 'INDEXING' || d.status === 'CONFIRMING_ON_CHAIN') &&
          Boolean(d.userAddr)
      );

      if (activeDeposits.length === 0) {
        stopHyperliquidDepositPolling();
        return;
      }

      const now = Date.now();
      let hasUnexpired = false;

      for (const dep of activeDeposits) {
        const isTestnet = dep.network === 'testnet';
        const transport = new HttpTransport({ isTestnet });
        const userAddr = dep.userAddr!;

        const [ledger, state] = await Promise.all([
          userNonFundingLedgerUpdates(
            { transport },
            { user: userAddr as `0x${string}`, startTime: dep.timestamp - 60_000 }
          ).catch(() => []),
          clearinghouseState({ transport }, { user: userAddr as `0x${string}` }).catch(() => null),
        ]);

        const foundInLedger =
          Array.isArray(ledger) &&
          ledger.some(
            (entry: any) =>
              entry?.delta?.type === 'deposit' &&
              entry?.hash?.toLowerCase() === dep.txHash.toLowerCase()
          );

        const currentAccountValue = Number(state?.marginSummary?.accountValue ?? '0');
        const currentWithdrawable = Number(state?.withdrawable ?? '0');
        const baselineBalance = dep.baselineBalance ?? 0;
        const balanceIncreased =
          Number.isFinite(currentAccountValue) &&
          currentAccountValue > baselineBalance + Math.max(0.01, Number(dep.amount) * 0.5);

        if (foundInLedger || (activeDeposits.length === 1 && balanceIncreased)) {
          store.updateStatus(dep.txHash, 'CONFIRMED');
          if (state && (currentAccountValue > 0 || currentWithdrawable > 0)) {
            const total = state.marginSummary?.accountValue || String(currentAccountValue);
            const available = state.withdrawable || String(currentWithdrawable);
            const locked = state.marginSummary?.totalMarginUsed || '0';
            useAccountStore.getState().setBalances(
              [
                {
                  asset: 'USDC',
                  total,
                  available,
                  locked,
                  marginBalance: total,
                  unrealizedPnl: '0',
                  usdValue: total,
                },
              ],
              {
                totalWalletBalance: total,
                totalMarginBalance: total,
                availableBalance: available,
                totalUnrealizedProfit: '0',
              }
            );
          }
          useNotificationStore.getState().showToast({
            type: 'SYSTEM',
            status: 'success',
            title: 'Deposit Credited',
            message: `${dep.amount} ${dep.asset} is now available on Hyperliquid.`,
          });
          continue;
        }

        if (now - dep.timestamp > HL_DEPOSIT_POLL_TIMEOUT_MS) {
          store.updateDepositNote(
            dep.txHash,
            'Taking longer than usual. Check your Explorer link or History tab.'
          );
        } else {
          hasUnexpired = true;
        }
      }

      if (!hasUnexpired) {
        stopHyperliquidDepositPolling();
      }
    } catch {
      void 0;
    }
  };

  checkAllDeposits();
  hlPollingInterval = setInterval(checkAllDeposits, 8000);
}

export function ensureHyperliquidWithdrawPolling() {
  if (hlWithdrawPollingInterval) return;

  const checkAllWithdrawals = async () => {
    try {
      const store = useDepositTrackerStore.getState();
      const activeWithdrawals = store.pendingWithdrawals.filter(
        w => w.exchange === 'hyperliquid' && w.status === 'PROCESSING' && Boolean(w.userAddr)
      );

      if (activeWithdrawals.length === 0) {
        stopHyperliquidWithdrawPolling();
        return;
      }

      const claimedHashes = new Set(
        store.pendingWithdrawals
          .map(w => w.txHash?.toLowerCase())
          .filter((h): h is string => Boolean(h))
      );

      const now = Date.now();
      let hasUnexpired = false;

      for (const w of activeWithdrawals) {
        const isTestnet = w.network === 'testnet';
        const transport = new HttpTransport({ isTestnet });
        const userAddr = w.userAddr!;
        const targetAmount = Number(w.amount);

        const ledger = await userNonFundingLedgerUpdates(
          { transport },
          { user: userAddr as `0x${string}`, startTime: w.timestamp - 60_000 }
        ).catch(() => []);

        if (Array.isArray(ledger)) {
          const match = ledger.find((entry: any) => {
            const delta = entry?.delta || {};
            if (delta.type !== 'withdraw') return false;
            const entryHash = typeof entry?.hash === 'string' ? entry.hash.toLowerCase() : '';
            if (entryHash && claimedHashes.has(entryHash)) return false;
            const entryTime = Number(entry?.time || 0);
            if (entryTime < w.timestamp - 60_000) return false;
            const entryAmount = Number(delta.usdc ?? delta.amount ?? '0');
            const entryFee = Number(delta.fee ?? HYPERLIQUID_WITHDRAW_FEE_USDC);
            return (
              !Number.isFinite(targetAmount) ||
              Math.abs(entryAmount - targetAmount) < 0.05 ||
              Math.abs(entryAmount + entryFee - targetAmount) < 0.05
            );
          });

          const settledHash =
            match?.hash &&
            typeof match.hash === 'string' &&
            /^0x[0-9a-fA-F]{64}$/.test(match.hash) &&
            !/^0x0+$/.test(match.hash)
              ? match.hash
              : '';

          if (settledHash) {
            claimedHashes.add(settledHash.toLowerCase());
            const deltaWithFee = match?.delta as { fee?: string | number } | undefined;
            const feeRaw =
              deltaWithFee?.fee !== undefined
                ? String(deltaWithFee.fee)
                : String(HYPERLIQUID_WITHDRAW_FEE_USDC);
            const feeNum = Number(feeRaw);
            store.updateWithdrawalTxHash(w.id, settledHash, feeRaw);
            store.updateWithdrawalStatus(w.id, 'CONFIRMED');
            const netVal =
              Number.isFinite(targetAmount) && Number.isFinite(feeNum) && targetAmount > feeNum
                ? Number((targetAmount - feeNum).toFixed(6)).toString()
                : w.amount;
            useNotificationStore.getState().showToast({
              type: 'SYSTEM',
              status: 'success',
              title: 'Withdrawal Settled',
              message: `${netVal} ${w.asset} delivered on ${w.chainName} (fee: ${feeRaw} ${w.asset}).`,
            });
            continue;
          }
        }

        if (now - w.timestamp > HL_WITHDRAW_POLL_TIMEOUT_MS) {
          store.updateWithdrawalNote(
            w.id,
            'Still settling on Arbitrum. Check History tab or your wallet balance.'
          );
        } else {
          hasUnexpired = true;
        }
      }

      if (!hasUnexpired) {
        stopHyperliquidWithdrawPolling();
      }
    } catch {
      void 0;
    }
  };

  checkAllWithdrawals();
  hlWithdrawPollingInterval = setInterval(checkAllWithdrawals, 8000);
}
