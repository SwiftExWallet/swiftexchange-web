import { Check, Copy, ExternalLink, Info } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { NetworkType } from '@/modules/walletconnect/config/chains';

import type { SingleVaultConfig } from '../config/vault.config';
import { getExplorerAccountUrl, getExplorerContractUrl } from '../config/vault.config';
import { copyTextToClipboard, shortenAddress } from '../utils/vaultFormatters';

interface VaultTransparencyProps {
  vault: SingleVaultConfig;
  network: NetworkType;
}

export const VaultTransparency: React.FC<VaultTransparencyProps> = ({ vault, network }) => {
  const { t } = useTranslation('trading');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopy = async (key: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (!ok) return;
    setCopiedKey(key);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedKey(null), 2000);
  };

  const roles = [
    {
      title: t('earn.vaultManager'),
      address: vault.roles.vaultManager,
      desc: t('earn.vaultManagerDesc'),
    },
    {
      title: t('earn.rebalanceManager'),
      address: vault.roles.rebalanceManager,
      desc: t('earn.rebalanceManagerDesc'),
    },
    {
      title: t('earn.emergencyManager'),
      address: vault.roles.emergencyManager,
      desc: t('earn.emergencyManagerDesc'),
    },
    {
      title: t('earn.feeReceiver'),
      address: vault.roles.feeReceiver,
      desc: t('earn.feeReceiverDesc'),
    },
  ];

  return (
    <div className="divide-y divide-(--color-border)">
      <div className="p-4 sm:px-6 flex flex-wrap items-center justify-between gap-3 bg-(--color-bg-tertiary)/20">
        <h4 className="text-xs font-bold tracking-wider text-brand-primary uppercase">
          {t('earn.onChainRolesTitle')}
        </h4>
        <span className="text-xs text-(--color-text-secondary)">
          {t('earn.permissionlessSoroban')}
        </span>
      </div>

      <div className="p-4 sm:px-6 flex items-start gap-2.5 text-xs text-(--color-text-secondary) bg-brand-primary/5">
        <Info className="w-4 h-4 text-brand-primary shrink-0 mt-0.5" />
        <p>{t('earn.governanceNote')}</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-(--color-border)">
        {roles.map(r => (
          <div key={r.title} className="p-5 space-y-2">
            <div className="text-xs font-bold text-(--color-text-primary)">{r.title}</div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs text-(--color-text-secondary) truncate">
                {r.address ? shortenAddress(r.address, 8, 6) : 'On-Chain Managed'}
              </span>
              {r.address && (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopy(r.title, r.address)}
                    aria-label={`Copy ${r.title} address`}
                    className="p-1 hover:bg-(--color-bg-hover) rounded-lg text-(--color-text-secondary) hover:text-(--color-text-primary) transition-colors cursor-pointer"
                    title="Copy address"
                  >
                    {copiedKey === r.title ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <a
                    href={getExplorerAccountUrl(r.address, network)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-1 hover:bg-(--color-bg-hover) rounded-lg text-(--color-text-secondary) hover:text-brand-primary transition-colors"
                    title="View on Stellar Expert"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </div>
            <div className="text-[11px] text-(--color-text-muted) leading-relaxed">{r.desc}</div>
          </div>
        ))}
      </div>

      <div className="p-4 sm:px-6 flex flex-wrap items-center justify-between gap-3 text-xs bg-(--color-bg-tertiary)/20">
        <div className="flex flex-wrap items-center gap-4">
          <div className="text-(--color-text-secondary)">
            {t('earn.vaultContract')}{' '}
            <a
              href={getExplorerContractUrl(vault.vaultAddress, network)}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-brand-primary hover:underline font-semibold"
            >
              {shortenAddress(vault.vaultAddress, 8, 6)}
            </a>
          </div>
          <div className="text-(--color-text-secondary)">
            {t('earn.strategyEngine')}{' '}
            <a
              href={getExplorerContractUrl(vault.strategyAddress, network)}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-brand-primary hover:underline font-semibold"
            >
              {shortenAddress(vault.strategyAddress, 8, 6)}
            </a>
          </div>
        </div>

        <a
          href={getExplorerContractUrl(vault.vaultAddress, network)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-(--color-bg-secondary) hover:bg-(--color-bg-hover) border border-(--color-border) text-xs font-semibold text-(--color-text-primary) transition-colors"
        >
          <span>{t('earn.viewContractExplorer')}</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
    </div>
  );
};
