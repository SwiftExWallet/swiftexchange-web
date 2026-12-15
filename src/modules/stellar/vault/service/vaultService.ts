import type { NetworkType } from '@/modules/walletconnect/config/chains';
import * as StellarSDK from '@stellar/stellar-sdk';

import type { SingleVaultConfig } from '../config/vault.config';
import { getVaultEnvironment } from '../config/vault.config';
import type {
  InterestRateModelData,
  UserVaultPosition,
  VaultActivityRecord,
  VaultMetrics,
} from '../types/vault.types';
import { convertToAssets, formatPreciseUnits, formatTokenUnits } from '../utils/vaultFormatters';

const rpcServers = new Map<string, StellarSDK.rpc.Server>();
const horizonServers = new Map<string, StellarSDK.Horizon.Server>();

export const getRpcServer = (
  network: NetworkType = 'testnet',
  urlOverride?: string
): StellarSDK.rpc.Server => {
  const env = getVaultEnvironment(network);
  const url = urlOverride || env.rpcUrl;
  let server = rpcServers.get(url);
  if (!server) {
    server = new StellarSDK.rpc.Server(url);
    rpcServers.set(url, server);
  }
  return server;
};

export const getHorizonServer = (network: NetworkType = 'testnet'): StellarSDK.Horizon.Server => {
  const env = getVaultEnvironment(network);
  let server = horizonServers.get(env.horizonUrl);
  if (!server) {
    server = new StellarSDK.Horizon.Server(env.horizonUrl);
    horizonServers.set(env.horizonUrl, server);
  }
  return server;
};

const FALLBACK_SIMULATION_ACCOUNT = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const RPC_SIMULATION_TIMEOUT_MS = 15_000;
const STATIC_META_TTL_MS = 5 * 60_000;
const METRICS_CACHE_TTL_MS = 10_000;

const strategyPoolCache = new Map<string, string>();
const feeBpsCache = new Map<string, { value: number; expiresAt: number }>();
const bstopRateCache = new Map<string, { value: number; expiresAt: number }>();
const metricsCache = new Map<string, { value: VaultMetrics; expiresAt: number }>();
const inFlightMetrics = new Map<string, Promise<VaultMetrics>>();

const withTimeout = <T>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
  Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
    ),
  ]);

export class VaultService {
  /**
   * Simulates a read-only Soroban contract operation and returns the decoded native value.
   */
  private static async simulateReadOnly<T = unknown>(
    network: NetworkType,
    sourceAddress: string,
    operation: StellarSDK.xdr.Operation
  ): Promise<T | null> {
    const rpc = getRpcServer(network);
    const env = getVaultEnvironment(network);
    const dummyAccount = new StellarSDK.Account(
      sourceAddress || FALLBACK_SIMULATION_ACCOUNT,
      '100'
    );
    const tx = new StellarSDK.TransactionBuilder(dummyAccount, {
      fee: '100',
      networkPassphrase: env.networkPassphrase,
    })
      .addOperation(operation)
      .setTimeout(30)
      .build();

    const sim = await withTimeout(
      rpc.simulateTransaction(tx),
      RPC_SIMULATION_TIMEOUT_MS,
      'Soroban RPC simulation'
    );
    if (StellarSDK.rpc.Api.isSimulationSuccess(sim) && sim.result) {
      return StellarSDK.scValToNative(sim.result.retval) as T;
    }
    return null;
  }

  /**
   * Builds and simulates/prepares a write Soroban vault transaction.
   */
  private static async buildPreparedVaultTx(
    userAddress: string,
    operation: StellarSDK.xdr.Operation,
    network: NetworkType
  ): Promise<string> {
    const rpc = getRpcServer(network);
    const env = getVaultEnvironment(network);
    const account = await rpc.getAccount(userAddress);

    const rawTx = new StellarSDK.TransactionBuilder(account, {
      fee: '100000',
      networkPassphrase: env.networkPassphrase,
    })
      .addOperation(operation)
      .setTimeout(300)
      .build();

    const prepared = await rpc.prepareTransaction(rawTx);
    return prepared.toXDR();
  }

  private static decodeScValParam(param: any): unknown {
    const raw = param?.value ?? param;
    if (!raw || typeof raw !== 'string') return undefined;
    const scVal = StellarSDK.xdr.ScVal.fromXDR(raw, 'base64');
    return StellarSDK.scValToNative(scVal);
  }

  private static decodeScValString(param: any): string {
    const val = this.decodeScValParam(param);
    return typeof val === 'string' ? val : (val as any)?.toString?.() || '';
  }

  /**
   * Fetches live on-chain metrics for a vault
   */
  static clearMetricsCache(): void {
    metricsCache.clear();
  }

  static async fetchVaultMetrics(
    vault: SingleVaultConfig,
    network: NetworkType = 'testnet'
  ): Promise<VaultMetrics> {
    const cacheKey = `${network}:${vault.id}`;
    const now = Date.now();
    const cached = metricsCache.get(cacheKey);
    if (cached && now < cached.expiresAt) {
      return cached.value;
    }

    const existing = inFlightMetrics.get(cacheKey);
    if (existing) {
      return existing;
    }

    const promise = this._fetchVaultMetricsInternal(vault, network)
      .then(result => {
        metricsCache.set(cacheKey, { value: result, expiresAt: Date.now() + METRICS_CACHE_TTL_MS });
        return result;
      })
      .finally(() => {
        inFlightMetrics.delete(cacheKey);
      });

    inFlightMetrics.set(cacheKey, promise);
    return promise;
  }

  private static async _fetchVaultMetricsInternal(
    vault: SingleVaultConfig,
    network: NetworkType = 'testnet'
  ): Promise<VaultMetrics> {
    const contract = new StellarSDK.Contract(vault.vaultAddress);
    const simAccount = vault.roles.vaultManager || FALLBACK_SIMULATION_ACCOUNT;

    let totalAssets = 0n;
    let totalShares = 0n;
    let idleAmount = 0n;
    let investedAmount = 0n;

    const feeKey = `${network}:${vault.vaultAddress}`;
    const cachedFee = feeBpsCache.get(feeKey);
    const hasValidFee = cachedFee && Date.now() < cachedFee.expiresAt;
    let feeBps = hasValidFee ? cachedFee.value : 0;

    let fundsFailed = false;
    let supplyFailed = false;

    const [rawFunds, rawSupply, rawFees, rawIrm] = await Promise.all([
      this.simulateReadOnly<any[]>(
        network,
        simAccount,
        contract.call('fetch_total_managed_funds')
      ).catch(e => {
        fundsFailed = true;
        console.warn(`[VaultService] Failed to fetch total managed funds for ${vault.id}:`, e);
        return null;
      }),
      this.simulateReadOnly<unknown>(network, simAccount, contract.call('total_supply')).catch(
        e => {
          supplyFailed = true;
          console.warn(`[VaultService] Failed to fetch total supply for ${vault.id}:`, e);
          return null;
        }
      ),
      hasValidFee
        ? Promise.resolve(null)
        : this.simulateReadOnly<unknown>(network, simAccount, contract.call('get_fees')).catch(
            () => null
          ),
      VaultService.fetchInterestRateModel(vault, network, 0).catch(() => null),
    ]);

    if (fundsFailed && supplyFailed) {
      throw new Error('Soroban RPC request failed or timed out');
    }

    if (Array.isArray(rawFunds) && rawFunds.length > 0) {
      const item = rawFunds[0];
      totalAssets = BigInt(item.total_amount?.toString() || '0');
      idleAmount = BigInt(item.idle_amount?.toString() || '0');
      investedAmount = BigInt(item.invested_amount?.toString() || '0');
    }

    if (rawSupply !== null && rawSupply !== undefined) {
      totalShares = BigInt(rawSupply.toString() || '0');
    }

    if (!hasValidFee && rawFees !== null && rawFees !== undefined) {
      feeBps = Array.isArray(rawFees) ? Number(rawFees[0] || 0) : Number(rawFees || 0);
      feeBpsCache.set(feeKey, { value: feeBps, expiresAt: Date.now() + STATIC_META_TTL_MS });
    }

    let sharePrice = 1.0;
    if (totalShares > 0n && totalAssets > 0n) {
      sharePrice = Number(totalAssets) / Number(totalShares);
    }

    let interestRateModel: InterestRateModelData | undefined;
    if (rawIrm) {
      const vaultNetFactor = Math.max(0, 1 - feeBps / 10000);
      interestRateModel = {
        ...rawIrm,
        supplyAprPercent: rawIrm.supplyAprPercent * vaultNetFactor,
      };
    }

    const dynamicSupplyApy = interestRateModel?.supplyAprPercent ?? 0;
    const realizedApyPercent = dynamicSupplyApy;
    const utilizationPercent =
      totalAssets > 0n ? (Number(investedAmount) / Number(totalAssets)) * 100 : 0;

    return {
      vaultId: vault.id,
      totalAssets,
      totalShares,
      idleAmount,
      investedAmount,
      sharePrice,
      realizedApyPercent,
      targetApyPercent: dynamicSupplyApy,
      utilizationPercent,
      oraclePriceUsd: vault.underlyingAsset.oraclePriceUsd,
      feeBps,
      lastUpdated: Date.now(),
      interestRateModel,
    };
  }

  /**
   * Fetches user's vault position
   */
  static async fetchUserPosition(
    vault: SingleVaultConfig,
    userAddress: string,
    network: NetworkType = 'testnet',
    prefetchedMetrics?: VaultMetrics
  ): Promise<UserVaultPosition> {
    if (!userAddress) {
      return {
        vaultId: vault.id,
        userAddress: '',
        shares: 0n,
        underlyingAssets: 0n,
        depositedPrincipal: 0n,
        accruedYield: 0n,
        poolSharePercentage: 0,
        formatted: { shares: '0.00', underlying: '0.00', deposited: '0.00', yield: '+0.00' },
      };
    }

    const contract = new StellarSDK.Contract(vault.vaultAddress);

    let userShares = 0n;
    try {
      const rawBal = await this.simulateReadOnly<unknown>(
        network,
        userAddress,
        contract.call('balance', new StellarSDK.Address(userAddress).toScVal())
      );
      if (rawBal !== null && rawBal !== undefined) {
        userShares = BigInt(rawBal.toString() || '0');
      }
    } catch (e) {
      console.warn(`[VaultService] Failed to query user share balance for ${userAddress}:`, e);
    }

    const metrics = prefetchedMetrics ?? (await this.fetchVaultMetrics(vault, network));
    const underlyingAssets = convertToAssets(userShares, metrics.totalAssets, metrics.totalShares);

    // Track user principal from localStorage or baseline 1:1
    const storedPrincipalKey = `swiftex_vault_principal_${vault.id}_${userAddress}`;
    let depositedPrincipal = 0n;
    try {
      const cached = localStorage.getItem(storedPrincipalKey);
      if (cached) {
        depositedPrincipal = BigInt(cached);
      } else if (userShares > 0n) {
        depositedPrincipal = userShares;
      }
    } catch {
      depositedPrincipal = userShares;
    }

    // Pure on-chain yield calculation from contract share price appreciation
    let accruedYield = 0n;
    if (underlyingAssets > depositedPrincipal && depositedPrincipal > 0n) {
      accruedYield = underlyingAssets - depositedPrincipal;
    } else if (underlyingAssets > userShares && userShares > 0n) {
      accruedYield = underlyingAssets - userShares;
    }

    const poolSharePercentage =
      metrics.totalShares > 0n ? (Number(userShares) / Number(metrics.totalShares)) * 100 : 0;
    const decimals = vault.underlyingAsset.decimals;

    return {
      vaultId: vault.id,
      userAddress,
      shares: userShares,
      underlyingAssets,
      depositedPrincipal,
      accruedYield,
      poolSharePercentage,
      formatted: {
        shares: formatPreciseUnits(userShares, decimals),
        underlying: formatTokenUnits(underlyingAssets, decimals),
        deposited: formatTokenUnits(depositedPrincipal, decimals),
        yield: `+${formatPreciseUnits(accruedYield, decimals, 6)}`,
      },
    };
  }

  /**
   * Fetches user's wallet balance for the underlying token (e.g. USDC)
   */
  static async fetchUserWalletBalance(
    assetContractId: string,
    userAddress: string,
    network: NetworkType = 'testnet',
    decimals: number = 7
  ): Promise<{ balanceFormatted: string; stroops: bigint }> {
    if (!userAddress) return { balanceFormatted: '0.00', stroops: 0n };

    const tokenContract = new StellarSDK.Contract(assetContractId);

    try {
      const rawBal = await this.simulateReadOnly<unknown>(
        network,
        userAddress,
        tokenContract.call('balance', new StellarSDK.Address(userAddress).toScVal())
      );

      if (rawBal !== null && rawBal !== undefined) {
        const val = BigInt(rawBal.toString() || '0');
        return {
          balanceFormatted: formatTokenUnits(val, decimals),
          stroops: val,
        };
      }
    } catch (e) {
      console.warn(`[VaultService] Failed to fetch token balance for ${userAddress}:`, e);
    }

    return { balanceFormatted: '0.00', stroops: 0n };
  }

  /**
   * Builds and prepares an unsigned Soroban Deposit Transaction XDR
   */
  static async buildDepositTransaction(
    vault: SingleVaultConfig,
    userAddress: string,
    amountStroops: bigint,
    network: NetworkType = 'testnet'
  ): Promise<{ xdr: string; minShares: bigint }> {
    const metrics = await this.fetchVaultMetrics(vault, network);
    const expectedShares =
      metrics.totalShares > 0n && metrics.totalAssets > 0n
        ? (amountStroops * metrics.totalShares) / metrics.totalAssets
        : amountStroops;

    // 0.5% slippage protection
    const minShares = (expectedShares * 995n) / 1000n;

    const amountsDesiredVec = StellarSDK.xdr.ScVal.scvVec([
      StellarSDK.nativeToScVal(amountStroops, { type: 'i128' }),
    ]);
    const amountsMinVec = StellarSDK.xdr.ScVal.scvVec([
      StellarSDK.nativeToScVal(minShares, { type: 'i128' }),
    ]);

    const contract = new StellarSDK.Contract(vault.vaultAddress);
    const xdr = await this.buildPreparedVaultTx(
      userAddress,
      contract.call(
        'deposit',
        amountsDesiredVec,
        amountsMinVec,
        new StellarSDK.Address(userAddress).toScVal(),
        StellarSDK.xdr.ScVal.scvBool(true)
      ),
      network
    );

    return { xdr, minShares };
  }

  /**
   * Builds and prepares an unsigned Soroban Withdraw Transaction XDR
   */
  static async buildWithdrawTransaction(
    vault: SingleVaultConfig,
    userAddress: string,
    sharesToBurn: bigint,
    network: NetworkType = 'testnet'
  ): Promise<{ xdr: string; expectedAssets: bigint }> {
    const metrics = await this.fetchVaultMetrics(vault, network);
    const expectedAssets = convertToAssets(sharesToBurn, metrics.totalAssets, metrics.totalShares);

    // 0.5% slippage protection
    const minAssets = (expectedAssets * 995n) / 1000n;

    const amountsMinVec = StellarSDK.xdr.ScVal.scvVec([
      StellarSDK.nativeToScVal(minAssets, { type: 'i128' }),
    ]);

    const contract = new StellarSDK.Contract(vault.vaultAddress);
    const xdr = await this.buildPreparedVaultTx(
      userAddress,
      contract.call(
        'withdraw',
        StellarSDK.nativeToScVal(sharesToBurn, { type: 'i128' }),
        amountsMinVec,
        new StellarSDK.Address(userAddress).toScVal()
      ),
      network
    );

    return { xdr, expectedAssets };
  }

  /**
   * Submits a signed transaction to Soroban RPC
   */
  static async submitSignedTransaction(
    signedXdr: string,
    network: NetworkType = 'testnet'
  ): Promise<string> {
    const rpc = getRpcServer(network);
    const env = getVaultEnvironment(network);
    const tx = StellarSDK.TransactionBuilder.fromXDR(signedXdr, env.networkPassphrase);
    const sendRes = await rpc.sendTransaction(tx);

    if (sendRes.status === 'ERROR') {
      const errorMsg =
        (sendRes as any).errorResult?.result?.switch?.name ||
        (sendRes as any).error ||
        'Transaction rejected by Soroban RPC';
      throw new Error(errorMsg);
    }

    return sendRes.hash;
  }

  /**
   * Polls Soroban RPC until transaction achieves finality
   */
  static async pollTransactionStatus(
    txHash: string,
    network: NetworkType = 'testnet',
    maxAttempts: number = 30
  ): Promise<{ success: boolean; hash: string }> {
    const rpc = getRpcServer(network);
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      await new Promise(r => setTimeout(r, 1500));
      const res = await rpc.getTransaction(txHash);
      if (res.status === 'SUCCESS') {
        return { success: true, hash: txHash };
      }
      if (res.status === 'FAILED') {
        throw new Error('Transaction execution failed on-chain.');
      }
    }
    throw new Error('Transaction confirmation timed out. Please verify on Stellar Expert.');
  }

  /**
   * Fetches user's transaction history strictly for this DeFindex vault from Horizon (indexed ledger replica)
   * Ensures 0 Soroban RPC overhead and isolates DeFindex operations.
   */
  static async fetchVaultHistoryFromHorizon(
    userAddress: string,
    vault: SingleVaultConfig,
    network: NetworkType = 'testnet',
    cursor?: string,
    limit: number = 25
  ): Promise<{ records: VaultActivityRecord[]; nextCursor?: string; isDone: boolean }> {
    if (!userAddress) return { records: [], isDone: true };
    try {
      const horizon = getHorizonServer(network);
      let currentCursor = cursor;
      let isDone = false;
      const vaultActivities: VaultActivityRecord[] = [];
      let batchCount = 0;
      const MAX_BATCHES = 4; // Scan up to 100 Horizon operations per call to find vault events

      while (batchCount < MAX_BATCHES && !isDone && vaultActivities.length < limit) {
        batchCount++;
        let callBuilder = horizon.operations().forAccount(userAddress).order('desc').limit(limit);

        if (currentCursor) {
          callBuilder = callBuilder.cursor(currentCursor);
        }

        const res = await callBuilder.call();
        const records = res.records || [];
        if (records.length === 0) {
          isDone = true;
          break;
        }

        const lastRecordCursor = records[records.length - 1].paging_token;
        if (!lastRecordCursor || lastRecordCursor === currentCursor) {
          isDone = true;
          break;
        }
        currentCursor = lastRecordCursor;

        if (records.length < limit) {
          isDone = true;
        }

        for (const op of records) {
          if (op.type !== 'invoke_host_function') continue;

          const anyOp = op as any;
          if (!Array.isArray(anyOp.parameters) || anyOp.parameters.length < 2) continue;

          try {
            const contractAddress = this.decodeScValString(anyOp.parameters[0]);
            if (contractAddress !== vault.vaultAddress) continue;

            const fnName = this.decodeScValString(anyOp.parameters[1]);
            if (fnName !== 'deposit' && fnName !== 'withdraw') continue;

            let parsedAmount = '';
            if (anyOp.parameters.length >= 3) {
              try {
                const v2 = this.decodeScValParam(anyOp.parameters[2]);
                const valItem = Array.isArray(v2) ? v2[0] : v2;
                if (typeof valItem === 'bigint' || typeof valItem === 'number') {
                  parsedAmount = formatTokenUnits(valItem, vault.underlyingAsset.decimals);
                }
              } catch {
                // fallback
              }
            }

            vaultActivities.push({
              id: op.id,
              type: fnName === 'withdraw' ? 'withdraw' : 'deposit',
              vaultId: vault.id,
              vaultName: vault.name,
              vaultAddress: vault.vaultAddress,
              amount: parsedAmount || '0.00',
              symbol: vault.underlyingAsset.symbol,
              txHash: op.transaction_hash,
              timestamp: new Date(op.created_at).getTime(),
              status: 'confirmed',
            });
          } catch {
            // ignore corrupted operation entries
          }
        }
      }

      return { records: vaultActivities, nextCursor: currentCursor, isDone };
    } catch (err) {
      console.warn('[VaultService] Failed to fetch vault history from Horizon:', err);
      return { records: [], isDone: true };
    }
  }

  static async fetchInterestRateModel(
    vault: SingleVaultConfig,
    network: NetworkType = 'testnet',
    feeBps: number = 0
  ): Promise<(InterestRateModelData & { supplyAprPercent: number }) | null> {
    try {
      const rpc = getRpcServer(network);
      const simAccount = vault.roles.vaultManager || FALLBACK_SIMULATION_ACCOUNT;

      const poolCacheKey = `${network}:${vault.strategyAddress}`;
      let poolAddress = strategyPoolCache.get(poolCacheKey) || '';

      if (!poolAddress) {
        try {
          const entry: any = await rpc.getContractData(
            vault.strategyAddress,
            StellarSDK.xdr.ScVal.scvLedgerKeyContractInstance()
          );
          const storage =
            entry?.val?.value?.val?.instance?.storage ||
            (typeof entry?.val?.contractData === 'function'
              ? entry.val.contractData().val().instance().storage()
              : []) ||
            [];

          for (const item of storage) {
            if (typeof item?.key === 'function') {
              const k = StellarSDK.scValToNative(item.key());
              if (k === 'Config' || (Array.isArray(k) && k[0] === 'Config')) {
                const cfg = StellarSDK.scValToNative(item.val());
                if (cfg?.pool) {
                  poolAddress = String(cfg.pool);
                  break;
                }
              }
            } else {
              const plain = JSON.parse(JSON.stringify(item));
              if (plain?.key?.vec?.[0]?.symbol === 'Config' && Array.isArray(plain?.val?.map)) {
                const poolEntry = plain.val.map.find((m: any) => m?.key?.symbol === 'pool');
                if (poolEntry?.val?.address) {
                  poolAddress = String(poolEntry.val.address);
                  break;
                }
              }
            }
          }
        } catch {
          // Fallback to get_pool()
        }

        if (!poolAddress) {
          const strategyContract = new StellarSDK.Contract(vault.strategyAddress);
          const rawPool = await this.simulateReadOnly<unknown>(
            network,
            simAccount,
            strategyContract.call('get_pool')
          );
          if (typeof rawPool === 'string') poolAddress = rawPool;
        }

        if (poolAddress) {
          strategyPoolCache.set(poolCacheKey, poolAddress);
        }
      }

      if (!poolAddress) return null;

      // 2. Query Blend Pool `get_reserve(asset)` (rate curve & utilization) and `get_config()`
      //    (pool-level `bstop_rate`, i.e., Backstop Take Rate) in parallel on-chain.
      const poolContract = new StellarSDK.Contract(poolAddress);
      const bstopKey = `${network}:${poolAddress}`;
      const cachedBstop = bstopRateCache.get(bstopKey);
      const hasValidBstop = cachedBstop && Date.now() < cachedBstop.expiresAt;

      const [reserve, poolCfg] = await Promise.all([
        this.simulateReadOnly<any>(
          network,
          simAccount,
          poolContract.call(
            'get_reserve',
            new StellarSDK.Address(vault.underlyingAsset.contractId).toScVal()
          )
        ),
        hasValidBstop
          ? Promise.resolve(null)
          : this.simulateReadOnly<any>(network, simAccount, poolContract.call('get_config')).catch(
              () => null
            ),
      ]);

      if (reserve) {
        const cfg = reserve?.config;
        const data = reserve?.data;
        if (cfg && data) {
          const scalar = Number(reserve.scalar || 1e7);
          const targetUtil = Number(cfg.util || 0) / scalar;
          const maxUtil = Number(cfg.max_util || 0) / scalar;
          const rBase = (Number(cfg.r_base || 0) / scalar) * 100;
          const rOne = (Number(cfg.r_one || 0) / scalar) * 100;
          const rTwo = (Number(cfg.r_two || 0) / scalar) * 100;
          const rThree = (Number(cfg.r_three || 0) / scalar) * 100;
          const irMod = Number(data.ir_mod || scalar) / scalar;

          let backstopTakeRatio = hasValidBstop ? cachedBstop.value : 0;
          if (!hasValidBstop && poolCfg) {
            const rawBstopRate = Number(poolCfg?.bstop_rate || 0);
            if (Number.isFinite(rawBstopRate) && rawBstopRate > 0) {
              backstopTakeRatio = Math.min(Math.max(rawBstopRate / scalar, 0), 1);
              bstopRateCache.set(bstopKey, {
                value: backstopTakeRatio,
                expiresAt: Date.now() + STATIC_META_TTL_MS,
              });
            }
          }

          // Actual supplied & borrowed amounts = b_supply * b_rate and d_supply * d_rate
          const totalSupplied = Number(data.b_supply || 0) * Number(data.b_rate || 0);
          const totalBorrowed = Number(data.d_supply || 0) * Number(data.d_rate || 0);
          const utilRatio = totalSupplied > 0 ? Math.min(totalBorrowed / totalSupplied, 1) : 0;

          // Blend 3-slope piecewise linear borrow APR, scaled by reactive `ir_mod`
          let borrowApr = rBase;
          if (utilRatio <= targetUtil && targetUtil > 0) {
            borrowApr = rBase + (rOne * utilRatio) / targetUtil;
          } else if (utilRatio <= maxUtil && maxUtil > targetUtil) {
            borrowApr = rBase + rOne + (rTwo * (utilRatio - targetUtil)) / (maxUtil - targetUtil);
          } else if (utilRatio > maxUtil && 1 > maxUtil) {
            borrowApr = rBase + rOne + rTwo + (rThree * (utilRatio - maxUtil)) / (1 - maxUtil);
          }
          borrowApr = borrowApr * irMod;

          // Net Lender Supply APR:
          // 1. Gross supply rate = borrowApr * utilization
          // 2. Blend Backstop takes `backstopTakeRatio` (e.g. 20%), leaving `1 - backstopTakeRatio` (80%) for lenders
          // 3. DeFindex Vault takes `feeBps` (e.g. 500 bps = 5%) on earned yield, leaving `1 - feeBps / 10000` (95%)
          const lenderShare = Math.max(0, 1 - backstopTakeRatio);
          const vaultNetFactor = Math.max(0, 1 - feeBps / 10000);
          const supplyAprPercent = borrowApr * utilRatio * lenderShare * vaultNetFactor;

          return {
            currentApr: borrowApr,
            baseApr: rBase,
            currentUtilization: utilRatio * 100,
            targetUtilization: targetUtil * 100,
            maxUtilization: maxUtil * 100,
            collateralFactor: Number(cfg.c_factor || 0) / scalar,
            liabilityFactor: Number(cfg.l_factor || 0) / scalar,
            supplyAprPercent,
          };
        }
      }
    } catch {
      return null;
    }
    return null;
  }
}
