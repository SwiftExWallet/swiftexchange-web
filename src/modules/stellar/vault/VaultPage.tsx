import {
  AlertTriangle,
  ChevronDown,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import PageLayout from '@/components/layout/PageLayout';
import { getChainById } from '@/modules/evm/utils/Chainregistry';
import { useWalletConnect } from '@/modules/walletconnect/hooks/useWalletConnect';

import { VaultActionConsole } from './components/VaultActionConsole';
import { VaultActivitySection } from './components/VaultActivitySection';
import { VaultRateModel } from './components/VaultRateModel';
import { getExplorerContractUrl } from './config/vault.config';
import { useVaultData } from './hook/useVaultData';
import type { VaultActionMode } from './types/vault.types';
import { formatCompactNumber, formatCurrency, stroopsToNumber } from './utils/vaultFormatters';

const VaultTokenIcon: React.FC<{
  iconUrl?: string;
  symbol: string;
  sizeClass?: string;
  textClass?: string;
}> = ({ iconUrl, symbol, sizeClass = 'w-12 h-12', textClass = 'text-xl' }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [iconUrl, symbol]);

  return (
    <span
      className={`${sizeClass} rounded-full bg-blue-500/15 border border-white/10 text-blue-400 flex items-center justify-center font-mono font-black ${textClass} overflow-hidden shrink-0`}
    >
      {iconUrl && !failed ? (
        <img
          src={iconUrl}
          alt={symbol}
          className="w-full h-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <span>{symbol === 'EURC' ? '€' : symbol?.[0] || '$'}</span>
      )}
    </span>
  );
};

const VaultSummaryRow: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children,
}) => (
  <div className="px-4 py-3.5 sm:px-6 flex items-center justify-between gap-3">
    <span className="text-(--color-text-secondary) text-xs sm:text-sm">{label}</span>
    <div className="text-right">{children}</div>
  </div>
);

export const VaultPage: React.FC = () => {
  const { t } = useTranslation('trading');
  const { connectedWallets, openModal } = useWalletConnect();
  const stellarAddress = connectedWallets.stellar?.address || '';

  const { network, vaultConfigs, metrics, positions, usdPrices, isLoading, error, refreshData } =
    useVaultData();

  const [selectedVaultId, setSelectedVaultId] = useState<string>(
    vaultConfigs[0]?.id || 'swiftex-usdc-vault'
  );
  const [actionTab, setActionTab] = useState<VaultActionMode>('deposit');
  const [prefilledAmount, setPrefilledAmount] = useState<string | undefined>(undefined);
  const [showAnalytics, setShowAnalytics] = useState<boolean>(false);

  const selectedVault = vaultConfigs.find(v => v.id === selectedVaultId) || vaultConfigs[0];

  useEffect(() => {
    if (vaultConfigs.length > 0 && !vaultConfigs.some(v => v.id === selectedVaultId)) {
      setSelectedVaultId(vaultConfigs[0].id);
      setPrefilledAmount(undefined);
    }
  }, [vaultConfigs, selectedVaultId]);

  const handleSelectVault = (vaultId: string) => {
    if (vaultId === selectedVault?.id) return;
    setSelectedVaultId(vaultId);
    setPrefilledAmount(undefined);
  };

  const currentMetrics = selectedVault ? metrics[selectedVault.id] : undefined;
  const currentPosition = selectedVault ? positions[selectedVault.id] : undefined;

  const apy = currentMetrics?.realizedApyPercent ?? 0;
  const totalAssetsNum = currentMetrics
    ? stroopsToNumber(currentMetrics.totalAssets, selectedVault.underlyingAsset.decimals)
    : 0;
  const usdPrice =
    (selectedVault && usdPrices[selectedVault.id]) ??
    selectedVault.underlyingAsset.oraclePriceUsd ??
    1;
  const totalAssetsUsd = totalAssetsNum * usdPrice;
  const utilization = currentMetrics?.utilizationPercent ?? 0;
  const hasDeposit = Boolean(currentPosition && currentPosition.shares > 0n);
  const hasYield = Boolean(currentPosition && currentPosition.accruedYield > 0n);

  const handleHarvestClick = () => {
    if (currentPosition?.formatted?.yield) {
      const cleanYield = currentPosition.formatted.yield.replace('+', '').trim();
      setActionTab('withdraw');
      setPrefilledAmount(cleanYield);
    }
  };

  const formattedTvl =
    totalAssetsUsd > 1000
      ? `$${formatCompactNumber(totalAssetsUsd)}`
      : formatCurrency(totalAssetsUsd);

  const strategyExplorerUrl = getExplorerContractUrl(selectedVault.strategyAddress, network);

  const activeChain = getChainById(network === 'mainnet' ? 'pubnet' : 'testnet');
  const pubnetChain = getChainById('pubnet');
  const getTokenIconUrl = (vaultItem: typeof selectedVault) =>
    vaultItem.underlyingAsset.iconUrl ||
    activeChain?.assets.find(a => a.symbol === vaultItem.underlyingAsset.symbol)?.logoURI ||
    pubnetChain?.assets.find(a => a.symbol === vaultItem.underlyingAsset.symbol)?.logoURI;

  const tokenSymbol = selectedVault.underlyingAsset.symbol;
  const tokenIconUrl = getTokenIconUrl(selectedVault);

  return (
    <PageLayout
      title={t('earn.title')}
      subtitle={t('earn.subtitleToken', { token: tokenSymbol })}
      maxWidth="7xl"
      isBeta
      headerActions={
        <div className="flex items-center gap-2">
          {vaultConfigs.length > 1 ? (
            <div
              role="tablist"
              aria-label="Select Earn Vault"
              className="inline-flex items-center p-1 rounded-xl bg-(--color-bg-tertiary) border border-(--color-border) gap-1"
            >
              {vaultConfigs.map(v => {
                const isActive = v.id === selectedVault.id;
                const vApy = metrics[v.id]?.realizedApyPercent;
                const vIcon = getTokenIconUrl(v);
                const vSymbol = v.underlyingAsset.symbol;
                const vHasDeposit = Boolean(positions[v.id] && positions[v.id].shares > 0n);

                return (
                  <button
                    key={v.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => handleSelectVault(v.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer outline-none focus:outline-none ${
                      isActive
                        ? 'bg-(--color-bg-secondary) text-(--color-text-primary) shadow-sm'
                        : 'text-(--color-text-secondary) hover:text-(--color-text-primary) hover:bg-(--color-bg-hover)/50'
                    }`}
                  >
                    <VaultTokenIcon
                      iconUrl={vIcon}
                      symbol={vSymbol}
                      sizeClass="w-4 h-4"
                      textClass="text-[10px]"
                    />
                    <span>{vSymbol}</span>
                    {vApy !== undefined && (
                      <span
                        className={`font-mono text-[11px] ${
                          isActive ? 'text-emerald-400' : 'text-(--color-text-muted)'
                        }`}
                      >
                        {vApy.toFixed(2)}%
                      </span>
                    )}
                    {vHasDeposit && (
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"
                        title="Active position"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            vaultConfigs.length === 1 && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-(--color-bg-tertiary) border border-(--color-border) text-xs font-semibold text-(--color-text-primary)">
                <VaultTokenIcon
                  iconUrl={tokenIconUrl}
                  symbol={tokenSymbol}
                  sizeClass="w-4 h-4"
                  textClass="text-[10px]"
                />
                <span>{selectedVault.name}</span>
                {currentMetrics && (
                  <span className="font-mono text-[11px] text-emerald-400">
                    {apy.toFixed(2)}% APY
                  </span>
                )}
              </div>
            )
          )}

          <button
            type="button"
            onClick={refreshData}
            disabled={isLoading}
            aria-label="Refresh On-Chain Data"
            className="p-2 rounded-xl bg-(--color-bg-tertiary) hover:bg-(--color-bg-hover) text-(--color-text-secondary) hover:text-(--color-text-primary) transition border border-(--color-border) cursor-pointer disabled:opacity-50"
            title="Refresh On-Chain Data"
          >
            <RefreshCw
              className={`w-4 h-4 ${isLoading ? 'animate-spin text-brand-primary' : ''}`}
            />
          </button>
        </div>
      }
    >
      <div className="p-0 sm:p-2 space-y-4">
        {error && Object.keys(metrics).length === 0 ? (
          <div className="sm:rounded-2xl sm:border sm:border-(--color-border) sm:bg-(--color-bg-secondary) p-6 sm:p-12 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="max-w-md mx-auto space-y-1.5">
              <h3 className="text-sm font-bold text-(--color-text-primary)">
                Soroban RPC Sync Issue
              </h3>
              <p className="text-xs text-(--color-text-secondary)">
                {error || 'Unable to establish live connection with Stellar Soroban RPC.'}
              </p>
            </div>
            <button
              type="button"
              onClick={refreshData}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-primary hover:bg-brand-primary-hover text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Connection</span>
            </button>
          </div>
        ) : isLoading && !currentMetrics ? (
          <div className="rounded-2xl border border-(--color-border) bg-(--color-bg-secondary) p-6 sm:p-8 space-y-5 animate-pulse">
            <div className="flex flex-col items-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-(--color-bg-tertiary)" />
              <div className="h-9 w-36 bg-(--color-bg-tertiary) rounded-lg" />
              <div className="h-4 w-56 bg-(--color-bg-tertiary)/70 rounded" />
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 h-64 bg-(--color-bg-tertiary)/60 rounded-xl" />
              <div className="lg:col-span-5 h-64 bg-(--color-bg-tertiary)/60 rounded-xl" />
            </div>
            <div className="flex items-center justify-center gap-2 text-xs font-mono text-(--color-text-muted)">
              <Loader2 className="w-4 h-4 animate-spin text-brand-primary" />
              <span>Loading live Blend vault rates...</span>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
            {/* LEFT: Clean Hero + Key-Value Summary + How It Works */}
            <div className="lg:col-span-7 sm:rounded-2xl sm:border sm:border-(--color-border) sm:bg-(--color-bg-secondary) overflow-hidden">
              {/* Centered Clean Hero */}
              <div className="px-5 py-6 sm:px-8 sm:py-7 text-center border-b border-(--color-border) bg-(--color-bg-tertiary)/15">
                <div className="flex justify-center">
                  <VaultTokenIcon
                    iconUrl={tokenIconUrl}
                    symbol={tokenSymbol}
                    sizeClass="w-12 h-12"
                    textClass="text-xl"
                  />
                </div>
                <div className="mt-3 flex items-baseline justify-center gap-1.5">
                  <span className="text-4xl sm:text-5xl font-black tracking-tight text-emerald-400 font-mono">
                    {apy.toFixed(2)}%
                  </span>
                  <span className="text-sm font-bold text-(--color-text-secondary) uppercase tracking-wider">
                    APY
                  </span>
                </div>
                <p className="mt-1.5 text-xs sm:text-sm text-(--color-text-secondary)">
                  {selectedVault.name} • {selectedVault.underlyingProtocol} • Auto-compounding
                </p>
              </div>

              {/* Clean Key-Value Rows */}
              <div className="divide-y divide-(--color-border) text-sm">
                <VaultSummaryRow label="Your position">
                  {!stellarAddress ? (
                    <button
                      type="button"
                      onClick={openModal}
                      className="text-xs font-semibold text-brand-primary hover:underline cursor-pointer"
                    >
                      Connect wallet
                    </button>
                  ) : hasDeposit ? (
                    <span className="font-mono font-bold text-(--color-text-primary) text-xs sm:text-sm">
                      {currentPosition?.formatted?.underlying || '0.00'} {tokenSymbol}
                    </span>
                  ) : (
                    <span className="text-(--color-text-muted) text-xs sm:text-sm">None yet</span>
                  )}
                </VaultSummaryRow>

                {stellarAddress && hasDeposit && (
                  <VaultSummaryRow label="Earned interest">
                    <button
                      type="button"
                      onClick={hasYield ? handleHarvestClick : undefined}
                      disabled={!hasYield}
                      className={`font-mono font-semibold text-xs sm:text-sm ${
                        hasYield
                          ? 'text-emerald-400 hover:text-emerald-300 cursor-pointer'
                          : 'text-(--color-text-muted) cursor-default'
                      }`}
                      title={hasYield ? 'Click to withdraw accrued interest' : undefined}
                    >
                      {currentPosition?.formatted?.yield || '+0.000000'} {tokenSymbol}
                    </button>
                  </VaultSummaryRow>
                )}

                <VaultSummaryRow label={t('earn.vaultTvl')}>
                  <span className="font-mono font-semibold text-(--color-text-primary) text-xs sm:text-sm">
                    {formattedTvl}{' '}
                    <span className="text-(--color-text-muted) font-normal">
                      ({totalAssetsNum.toFixed(2)} {tokenSymbol})
                    </span>
                  </span>
                </VaultSummaryRow>

                <VaultSummaryRow label={t('earn.rewards')}>
                  <span className="font-medium text-(--color-text-primary) text-xs sm:text-sm">
                    {t('earn.autoCompounded')}
                  </span>
                </VaultSummaryRow>

                <VaultSummaryRow label={t('earn.withdraw')}>
                  <span className="font-medium text-(--color-text-primary) text-xs sm:text-sm">
                    {t('earn.anyTime')}
                  </span>
                </VaultSummaryRow>

                <VaultSummaryRow label={t('earn.strategy')}>
                  <a
                    href={strategyExplorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-brand-primary hover:underline text-xs sm:text-sm"
                  >
                    <span>{selectedVault.underlyingProtocol}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </VaultSummaryRow>
              </div>

              {/* How It Works */}
              <div className="px-4 py-4 sm:px-6 sm:py-5 border-t border-(--color-border) bg-(--color-bg-tertiary)/10 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-(--color-text-secondary)">
                  {t('earn.howItWorks')}
                </h3>
                <ul className="space-y-2 text-xs text-(--color-text-secondary)">
                  <li className="flex items-start gap-2.5">
                    <span className="w-4 h-4 rounded-full bg-brand-primary/15 text-brand-primary font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      Deposit {selectedVault.underlyingAsset.symbol} — funds deploy 100% into the
                      audited Blend lending pool.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-4 h-4 rounded-full bg-emerald-500/15 text-emerald-400 font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span>
                      Borrower interest &amp; BLND rewards auto-compound into your{' '}
                      <span className="font-mono text-(--color-text-primary)">
                        {selectedVault.symbol}
                      </span>{' '}
                      share value.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-4 h-4 rounded-full bg-purple-500/15 text-purple-400 font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span>
                      Withdraw principal + yield anytime; protocol fee applies only to earned yield.
                    </span>
                  </li>
                </ul>

                <div className="pt-2 flex items-center gap-1.5 text-[11px] text-(--color-text-muted)">
                  <ShieldCheck className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span>
                    Non-custodial DeFindex vault •{' '}
                    {selectedVault.isUpgradable ? 'Upgradable • Split Roles' : 'Immutable'}
                  </span>
                </div>
              </div>
            </div>

            {/* RIGHT: Focused Deposit / Withdraw Action Console */}
            <div className="lg:col-span-5 border-t border-(--color-border) sm:border sm:rounded-2xl sm:bg-(--color-bg-secondary) pt-5 px-2 pb-2 sm:p-6">
              <VaultActionConsole
                vault={selectedVault}
                position={currentPosition}
                userAddress={stellarAddress}
                network={network}
                onSuccess={refreshData}
                onOpenConnectModal={openModal}
                externalTab={actionTab}
                prefilledAmount={prefilledAmount}
                apy={apy}
                feeBps={currentMetrics?.feeBps}
              />
            </div>
          </div>
        )}

        {/* Collapsible Advanced Market & Interest Rate Model */}
        {!isLoading && currentMetrics && (
          <div className="border-t border-(--color-border) sm:border sm:rounded-2xl sm:bg-(--color-bg-secondary) overflow-hidden">
            <button
              type="button"
              aria-expanded={showAnalytics}
              onClick={() => setShowAnalytics(prev => !prev)}
              className="w-full px-4 py-3.5 sm:px-6 flex items-center justify-between text-left hover:bg-(--color-bg-tertiary)/30 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-brand-primary" />
                <span className="text-xs sm:text-sm font-semibold text-(--color-text-primary)">
                  Blend Pool Interest Rate &amp; Utilization Model
                </span>
                <span className="hidden sm:inline-block text-[11px] font-mono text-(--color-text-muted)">
                  • {utilization.toFixed(1)}% deployed
                </span>
              </div>
              <ChevronDown
                className={`w-4 h-4 text-(--color-text-secondary) transition-transform ${
                  showAnalytics ? 'rotate-180' : ''
                }`}
              />
            </button>

            {showAnalytics && (
              <div className="border-t border-(--color-border)">
                <VaultRateModel
                  data={currentMetrics.interestRateModel}
                  utilizationPercent={currentMetrics.utilizationPercent ?? 0}
                  currentApr={apy}
                  baseApr={currentMetrics.interestRateModel?.baseApr ?? 0.05}
                  targetUtil={currentMetrics.interestRateModel?.targetUtilization ?? 70.0}
                  maxUtil={currentMetrics.interestRateModel?.maxUtilization ?? 95.0}
                />
              </div>
            )}
          </div>
        )}

        {/* Activity History */}
        <div className="border-t border-(--color-border) sm:border sm:rounded-2xl sm:bg-(--color-bg-secondary) overflow-hidden">
          <VaultActivitySection
            vault={selectedVault}
            userAddress={stellarAddress}
            network={network}
            onOpenConnectModal={openModal}
          />
        </div>
      </div>
    </PageLayout>
  );
};

export default VaultPage;
