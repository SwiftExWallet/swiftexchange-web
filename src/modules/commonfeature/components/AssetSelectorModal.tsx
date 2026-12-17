import { Check, Copy, Search, SearchX, X } from 'lucide-react';
import { type FC, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { AutoSizer } from 'react-virtualized-auto-sizer';
import { FixedSizeList } from 'react-window';
import { useShallow } from 'zustand/react/shallow';

import { POPULAR } from '@/modules/rwa/data/groups';
import { useRwaAvailability } from '@/modules/rwa/hooks/useRwaAvailability';
import type { RwaCategory } from '@/modules/rwa/types/rwa.types';

import {
  type NearIntentToken,
  fetchNearIntentTokens,
  getEvmChainId,
} from '../../evm/feature/swap/services/oneClickApi';
import { getTokensForChain } from '../../evm/service/tokenListService';
import { getChainById, getChainsForNetwork } from '../../evm/utils/Chainregistry';
import { isSoroswapTestnetSupported } from '../../stellar/service/soroswapService';
import {
  getEVMChains,
  getStellarConfig,
  isStellarChainId,
} from '../../walletconnect/config/chains';
import { useWalletAssets } from '../../walletconnect/hooks/useWalletAssets';
import { useWalletStore } from '../../walletconnect/store/walletConnectStore';
import { portfolioUtils } from '../../walletconnect/utils/portfolioUtils';
import { useAssetSelectorModal } from './useAssetSelectorModal';

const ROW_HEIGHT = 72;
const DYDX_CHAIN_ID = 'dydx-mainnet-1';

interface NetworkOption {
  id: string | number;
  name: string;
  logo?: string;
  sendEnable: boolean;
  receiveEnable: boolean;
  bridgeEnable: boolean;
  swapEnable: boolean;
}

const AssetSelectorModal: FC = () => {
  const { t } = useTranslation('trading');
  const navigate = useNavigate();
  const {
    isOpen,
    actionType,
    defaultNetwork,
    forceNetwork,
    pairedChainId,
    showAllStellarAssets,
    allowedAddresses,
    allowedNetworks,
    allowedSymbols,
    onSelect,
    closeAssetSelector,
  } = useAssetSelectorModal();
  const { network: currentNetwork, connectedWallets } = useWalletStore(
    useShallow(s => ({ network: s.network, connectedWallets: s.connectedWallets }))
  );
  const { assets: walletAssets } = useWalletAssets(currentNetwork);

  const isChainConnected = useCallback(
    (cId: string | number | undefined) => {
      if (!cId) return false;
      if (cId === 'pubnet' || cId === 'testnet' || cId === 'stellar') {
        return !!connectedWallets.stellar?.address;
      }

      return !!connectedWallets.evm?.address;
    },
    [connectedWallets]
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNetwork, setSelectedNetwork] = useState<string | number>('all');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [registryVersion, setRegistryVersion] = useState(0);
  const [nearTokens, setNearTokens] = useState<NearIntentToken[]>([]);
  const { rwaVisible, assets: rwaAssets } = useRwaAvailability();
  const [assetCategory, setAssetCategory] = useState<'tokens' | 'rwa'>('tokens');
  const [rwaSubCategory, setRwaSubCategory] = useState<'all' | RwaCategory>('all');

  const rwaNetworkIds = useMemo(() => {
    const stellarId = getStellarConfig(currentNetwork).chainId;
    return new Set(rwaAssets.map(a => String(a.chain === 'XLM' ? stellarId : a.chainId)));
  }, [rwaAssets, currentNetwork]);

  useEffect(() => {
    if (!isOpen) return;
    if (currentNetwork === 'mainnet') {
      fetchNearIntentTokens('mainnet').then(setNearTokens).catch(console.error);
    } else {
      setNearTokens([]);
    }
  }, [isOpen, currentNetwork]);

  useEffect(() => {
    const handleUpdate = () => setRegistryVersion(v => v + 1);
    window.addEventListener('dynamic_assets_registered', handleUpdate);
    return () => window.removeEventListener('dynamic_assets_registered', handleUpdate);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setSelectedNetwork(
        forceNetwork || defaultNetwork || (allowedNetworks?.length ? allowedNetworks[0] : 'all')
      );
      setSearchQuery('');
      setAssetCategory('tokens');
      setRwaSubCategory('all');
    }
  }, [isOpen, defaultNetwork, forceNetwork, allowedNetworks]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const networks = useMemo(() => {
    const stellarConfig = getStellarConfig(currentNetwork);
    const allNetworks: NetworkOption[] = [
      {
        id: 'all',
        name: 'All Networks',
        sendEnable: true,
        receiveEnable: true,
        bridgeEnable: true,
        swapEnable: true,
      },
      ...getEVMChains(currentNetwork).map(
        c =>
          ({
            id: c.chainId,
            name: c.name,
            logo: c.logoUrl,
            ...getChainById(c.chainId),
          }) as any
      ),
      {
        id: stellarConfig.chainId,
        name: 'Stellar',
        logo: stellarConfig.logoUrl,
        ...getChainById(stellarConfig.chainId),
      } as any,
    ];

    const allowedNetSet = allowedNetworks?.length
      ? new Set(allowedNetworks.map(id => String(id)))
      : null;

    return allNetworks.filter(net => {
      if (forceNetwork && net.id !== forceNetwork) return false;
      if (net.id === 'all' && (forceNetwork || allowedNetSet)) return false;
      if (allowedNetSet && !allowedNetSet.has(String(net.id))) return false;
      if (net.id === 'all') return true;
      // On testnet, always show ALL chains in every action type —
      // testnet EVM chains have swapEnable/bridgeEnable: false to avoid production routing,
      // but we still want them visible in the UI for testing purposes.
      if (currentNetwork === 'testnet') return true;
      if (actionType === 'SEND') return net.sendEnable;
      if (actionType === 'RECEIVE') return net.receiveEnable;
      if (actionType === 'SWAP') return net.swapEnable;
      if (actionType === 'BRIDGE') return net.bridgeEnable;
      return true;
    });
  }, [currentNetwork, actionType, forceNetwork, allowedNetworks]);

  const allNetworkOption = networks.find(n => n.id === 'all') || null;
  const chainNetworks = networks.filter(n => n.id !== 'all');

  const effectiveActionType = useMemo(() => {
    if (selectedNetwork === 'all') return actionType;
    if (pairedChainId && selectedNetwork !== pairedChainId) {
      if (actionType === 'SWAP' || actionType === 'BRIDGE') return 'BRIDGE';
    }
    if (pairedChainId && selectedNetwork === pairedChainId) {
      if (actionType === 'SWAP' || actionType === 'BRIDGE') return 'SWAP';
    }
    return actionType;
  }, [selectedNetwork, pairedChainId, actionType]);

  const filteredAssets = useMemo(() => {
    let result: any[] = [];
    const stellarConfig = getStellarConfig(currentNetwork);
    const showRwaFilter =
      rwaVisible &&
      currentNetwork === 'mainnet' &&
      !allowedAddresses?.length &&
      !allowedSymbols?.length &&
      (effectiveActionType === 'SWAP' || effectiveActionType === 'BRIDGE');

    if (showRwaFilter && assetCategory === 'rwa') {
      result = rwaAssets
        .filter(
          a =>
            (a.chain === 'ETH' || a.chain === 'BSC') &&
            (rwaSubCategory === 'all' || a.category === rwaSubCategory)
        )
        .map(a => {
          const cid = a.chain === 'XLM' ? stellarConfig.chainId : a.chainId!;
          const addr = a.chain === 'XLM' ? a.stellarIssuer : a.address;
          const bal =
            walletAssets.find(
              w =>
                String(w.chainId) === String(cid) &&
                ((addr && w.address?.toLowerCase() === addr.toLowerCase()) ||
                  (a.chain === 'XLM' &&
                    w.symbol === a.code &&
                    (w as any).issuer === a.stellarIssuer))
            )?.balance || 0;
          return {
            id: `rwa-${a.id}`,
            symbol: a.symbol,
            name: a.name,
            image: a.logo,
            logoURI: a.logo,
            chainId: cid,
            address: addr,
            contract: a.chain === 'XLM' ? a.stellarIssuer : a.address,
            issuer: a.stellarIssuer,
            decimals: a.decimals,
            isNative: false,
            isRwa: true,
            rwaAsset: a,
            balance: bal,
          };
        });

      if (allowedAddresses && allowedAddresses.length > 0) {
        const allowedSet = new Set(allowedAddresses.map(a => a.toLowerCase()));
        result = result.filter(a => a.address && allowedSet.has(String(a.address).toLowerCase()));
      }

      if (selectedNetwork !== 'all') {
        result = result.filter(a => String(a.chainId) === String(selectedNetwork));
      }
      if (debouncedSearch.trim()) {
        const q = debouncedSearch.toLowerCase();
        result = result.filter(
          a =>
            a.symbol.toLowerCase().includes(q) ||
            a.name.toLowerCase().includes(q) ||
            (a.rwaAsset?.underlying || '').toLowerCase().includes(q) ||
            (a.address && a.address.toLowerCase().includes(q))
        );
      }
      return result.sort((a, b) => {
        const ta = String(a.rwaAsset?.underlying || a.symbol).toUpperCase();
        const tb = String(b.rwaAsset?.underlying || b.symbol).toUpperCase();
        const ia = POPULAR.findIndex(p => p.toUpperCase() === ta);
        const ib = POPULAR.findIndex(p => p.toUpperCase() === tb);
        if (ia !== -1 || ib !== -1) {
          return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
        }
        return (
          (Number(b.balance) || 0) - (Number(a.balance) || 0) || a.symbol.localeCompare(b.symbol)
        );
      });
    }

    if (effectiveActionType === 'SEND') {
      // SEND: show only portfolio tokens (user must have balance to send)
      walletAssets.forEach(wa => {
        const isWANative =
          !!wa.isNative ||
          !wa.address ||
          wa.address.toLowerCase() === '0x0000000000000000000000000000000000000000' ||
          wa.address.toLowerCase() === 'native';
        result.push({
          id: `send-${wa.chainId}-${wa.symbol}-${isWANative ? 'native' : (wa as any).contract || wa.address || ''}`,
          symbol: wa.symbol,
          name: wa.name,
          image: wa.image || '',
          chainId: wa.chainId,
          address: wa.address,
          contract: (wa as any).contract,
          issuer: (wa as any).issuer,
          domain: (wa as any).domain,
          decimals: wa.decimals,
          isNative: wa.isNative,
          balance: wa.balance || 0,
          chainType: wa.chainType,
        });
      });

      // On testnet EVM: show native tokens as fallback when portfolio is empty
      if (currentNetwork === 'testnet') {
        const evmTestnetChains = getChainsForNetwork('testnet').filter(
          c => typeof c.chainId === 'number'
        );
        evmTestnetChains.forEach(chainConfig => {
          const alreadyInResult = result.some(
            r => String(r.chainId) === String(chainConfig.chainId) && r.isNative
          );
          if (!alreadyInResult && chainConfig.nativeCurrency) {
            result.push({
              id: `send-${chainConfig.chainId}-${chainConfig.nativeCurrency.symbol}-native`,
              symbol: chainConfig.nativeCurrency.symbol,
              name: chainConfig.nativeCurrency.name,
              image: chainConfig.nativeCurrency.logoURI || chainConfig.logoURI || '',
              chainId: chainConfig.chainId,
              address: '0x0000000000000000000000000000000000000000',
              decimals: chainConfig.nativeCurrency.decimals,
              isNative: true,
              balance: 0,
              chainType: 'evm',
            });
          }
        });
      }

      // Stellar fallback for SEND
      const hasStellarInSend = result.some(
        r => r.chainType === 'stellar' || isStellarChainId(r.chainId)
      );
      if (!hasStellarInSend) {
        const stellarChainConfig = getChainById(stellarConfig.chainId);
        result.push({
          id: `send-${stellarConfig.chainId}-XLM-native`,
          symbol: 'XLM',
          name: 'Stellar Lumens',
          image:
            stellarChainConfig?.nativeCurrency?.logoURI ||
            stellarChainConfig?.logoURI ||
            'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/stellar/info/logo.png',
          chainId: stellarConfig.chainId,
          address: 'native',
          decimals: 7,
          isNative: true,
          balance: 0,
          chainType: 'stellar',
        });
      }
    } else if (
      effectiveActionType === 'RECEIVE' ||
      effectiveActionType === 'SWAP' ||
      effectiveActionType === 'BRIDGE'
    ) {
      // RECEIVE: show ALL registry tokens (user can receive any token, balance shown if available)
      // SWAP/BRIDGE: same registry-based approach
      const networkChainConfigs = getChainsForNetwork(currentNetwork as any);
      const allPossibleChains = [...networkChainConfigs.map(c => c.chainId), stellarConfig.chainId];
      if (currentNetwork === 'mainnet') {
        allPossibleChains.push(DYDX_CHAIN_ID);
      }

      const targetChains =
        selectedNetwork === 'all'
          ? Array.from(new Set(allPossibleChains)).filter(chainId => {
              const chainConfig = getChainById(chainId);
              if (!chainConfig) return false;
              // On testnet: include ALL chains (EVM + Stellar) for both SWAP and BRIDGE
              // so tokens are shown even when swapEnable/bridgeEnable is false
              if (currentNetwork === 'testnet') return true;
              if (effectiveActionType === 'SWAP') {
                return chainConfig.swapEnabled || (chainConfig as any).swapEnable;
              }
              if (effectiveActionType === 'BRIDGE') return chainConfig.bridgeEnable;
              return true;
            })
          : [selectedNetwork];

      targetChains.forEach(activeChainId => {
        const registryTokens = getTokensForChain(activeChainId);
        let validTokens = [...registryTokens];

        if (
          effectiveActionType === 'SWAP' &&
          currentNetwork === 'testnet' &&
          isStellarChainId(activeChainId)
        ) {
          validTokens = validTokens.filter(t => isSoroswapTestnetSupported(t));
        }

        if (effectiveActionType === 'BRIDGE' && currentNetwork === 'mainnet') {
          const isStellarInvolved =
            isStellarChainId(activeChainId) || isStellarChainId(pairedChainId);

          if (isStellarInvolved && !showAllStellarAssets) {
            const intentsSupportedSymbols = nearTokens
              .filter(nt => {
                if (isStellarChainId(activeChainId)) {
                  return nt.blockchain?.toLowerCase().includes('stellar');
                }
                const tChainId = getEvmChainId(nt);
                return String(tChainId) === String(activeChainId);
              })
              .map(nt => nt.symbol.toUpperCase());

            const combinedSupportedSymbols = Array.from(new Set([...intentsSupportedSymbols]));

            if (combinedSupportedSymbols.length > 0) {
              validTokens = registryTokens.filter(t =>
                combinedSupportedSymbols.includes(t.symbol.toUpperCase())
              );
            }
          }
        }

        const customWalletAssetsForChain = walletAssets.filter(
          wa => String(wa.chainId) === String(activeChainId)
        );
        for (const wa of customWalletAssetsForChain) {
          if (
            effectiveActionType === 'SWAP' &&
            currentNetwork === 'testnet' &&
            isStellarChainId(activeChainId) &&
            !isSoroswapTestnetSupported(wa)
          ) {
            continue;
          }
          const alreadyExists = validTokens.some(vt =>
            vt.isNative && wa.isNative
              ? vt.symbol.toUpperCase() === wa.symbol.toUpperCase()
              : isStellarChainId(activeChainId) && currentNetwork === 'testnet'
                ? vt.symbol.toUpperCase() === wa.symbol.toUpperCase()
                : (vt.address || '').toLowerCase() === (wa.address || '').toLowerCase()
          );
          if (!alreadyExists) {
            validTokens.push({
              chainId: activeChainId,
              address: wa.address || '',
              contract:
                (wa as any).contract || (wa.address?.startsWith('C') ? wa.address : undefined),
              name: wa.name || wa.symbol,
              symbol: wa.symbol,
              decimals: wa.decimals || 7,
              logoURI: wa.image,
              isNative: wa.isNative,
              type: wa.chainType === 'stellar' ? 'STELLAR' : 'ERC20',
            });
          }
        }

        if (isStellarChainId(activeChainId) && currentNetwork === 'testnet') {
          const seen = new Set<string>();
          validTokens = validTokens.filter(t => {
            const sym =
              t.isNative || t.symbol?.toUpperCase() === 'XLM' ? 'XLM' : t.symbol?.toUpperCase();
            if (!sym || seen.has(sym)) return false;
            seen.add(sym);
            return true;
          });
        }

        validTokens.forEach(t => {
          const isTNative =
            !!t.isNative ||
            (isStellarChainId(activeChainId)
              ? t.symbol?.toUpperCase() === 'XLM' && (!t.issuer || t.issuer === 'native')
              : !t.address ||
                t.address.toLowerCase() === '0x0000000000000000000000000000000000000000' ||
                t.address.toLowerCase() === 'native');
          result.push({
            id: `${effectiveActionType.toLowerCase()}-${activeChainId}-${t.symbol}-${isTNative ? 'native' : (t as any).contract || t.address || ''}`,
            symbol: t.symbol,
            name: t.name,
            image: t.logoURI,
            chainId: activeChainId,
            address: t.address,
            contract: (t as any).contract,
            issuer: (t as any).issuer,
            domain: (t as any).domain,
            decimals: t.decimals,
            isNative: isTNative,
            balance:
              walletAssets.find(w => {
                if (String(w.chainId) !== String(activeChainId)) return false;
                if (
                  isStellarChainId(activeChainId) &&
                  currentNetwork === 'testnet' &&
                  w.symbol.toUpperCase() === t.symbol.toUpperCase()
                ) {
                  return true;
                }
                const wIsNative =
                  !!w.isNative ||
                  !w.address ||
                  w.address.toLowerCase() === '0x0000000000000000000000000000000000000000' ||
                  w.address.toLowerCase() === 'native';
                if (wIsNative && isTNative) {
                  return w.symbol.toUpperCase() === t.symbol.toUpperCase();
                }
                if (!wIsNative && !isTNative) {
                  const tAddr = (t.address || '').toLowerCase();
                  const wAddr = (w.address || '').toLowerCase();
                  const tContract = ((t as any).contract || '').toLowerCase();
                  const wContract = ((w as any).contract || '').toLowerCase();
                  const tIssuer = ((t as any).issuer || '').toLowerCase();
                  const wIssuer = ((w as any).issuer || '').toLowerCase();

                  if (tContract && wContract && tContract === wContract) return true;
                  if (tContract && wAddr && tContract === wAddr) return true;
                  if (tAddr && wContract && tAddr === wContract) return true;
                  if (tIssuer && wIssuer && tIssuer === wIssuer) return true;
                  if (tIssuer && wAddr && tIssuer === wAddr) return true;
                  if (tAddr && wIssuer && tAddr === wIssuer) return true;
                  if (tAddr && wAddr && tAddr === wAddr) return true;

                  if (!isStellarChainId(activeChainId) && !tAddr && !wAddr) {
                    return w.symbol.toUpperCase() === t.symbol.toUpperCase();
                  }
                }
                return false;
              })?.balance || 0,
          });
        });
      });
    }

    if (allowedAddresses && allowedAddresses.length > 0) {
      const allowedSet = new Set(allowedAddresses.map(a => a.toLowerCase()));
      result = result.filter(a => a.address && allowedSet.has(String(a.address).toLowerCase()));
    }

    if (allowedSymbols && allowedSymbols.length > 0) {
      const allowedSymSet = new Set(allowedSymbols.map(s => s.toUpperCase()));
      result = result.filter(a => a.symbol && allowedSymSet.has(String(a.symbol).toUpperCase()));
    }

    if (selectedNetwork !== 'all') {
      result = result.filter(
        a =>
          String(a.chainId) === String(selectedNetwork) ||
          (isStellarChainId(selectedNetwork) &&
            (a.chainType === 'stellar' || isStellarChainId(a.chainId))) ||
          selectedNetwork === DYDX_CHAIN_ID
      );
    }

    if (debouncedSearch.trim()) {
      const q = debouncedSearch.toLowerCase();
      result = result.filter(
        a =>
          a.symbol.toLowerCase().includes(q) ||
          (a.name && a.name.toLowerCase().includes(q)) ||
          (a.domain && a.domain.toLowerCase().includes(q)) ||
          (a.address && q.length > 5 && a.address.toLowerCase().includes(q)) ||
          (a.address && a.address.toLowerCase() === q) ||
          (a.contract && q.length > 5 && a.contract.toLowerCase().includes(q)) ||
          (a.contract && a.contract.toLowerCase() === q)
      );
    }

    return result.sort((a, b) => {
      if (a.isNative && !b.isNative) return -1;
      if (!a.isNative && b.isNative) return 1;
      return a.symbol.toLowerCase().localeCompare(b.symbol.toLowerCase());
    });
  }, [
    currentNetwork,
    walletAssets,
    selectedNetwork,
    debouncedSearch,
    effectiveActionType,
    pairedChainId,
    showAllStellarAssets,
    registryVersion,
    nearTokens,
    rwaVisible,
    rwaAssets,
    assetCategory,
    rwaSubCategory,
    allowedAddresses,
    allowedSymbols,
  ]);

  const handleSelect = useCallback(
    (asset: any) => {
      const isAssetNative =
        !!asset.isNative ||
        (isStellarChainId(asset.chainId)
          ? asset.symbol?.toUpperCase() === 'XLM' && (!asset.issuer || asset.issuer === 'native')
          : !asset.address ||
            asset.address.toLowerCase() === '0x0000000000000000000000000000000000000000' ||
            asset.address.toLowerCase() === 'native');
      const addressVal = isAssetNative
        ? 'native'
        : isStellarChainId(asset.chainId)
          ? asset.contract || asset.issuer || asset.address || ''
          : asset.address;

      if (onSelect) {
        onSelect(asset);
        closeAssetSelector();
        if (actionType === 'SEND' || actionType === 'RECEIVE') {
          const path = actionType === 'SEND' ? '/send' : '/receive';
          const cId = isStellarChainId(asset.chainId)
            ? 'stellar'
            : asset.chainId === DYDX_CHAIN_ID
              ? 'dydx'
              : asset.chainId;
          navigate(`${path}?asset=${asset.symbol}&chainId=${cId}&address=${addressVal}`, {
            replace: true,
          });
        }
        return;
      }
      const cId = isStellarChainId(asset.chainId)
        ? 'stellar'
        : asset.chainId === DYDX_CHAIN_ID
          ? 'dydx'
          : asset.chainId;
      const path =
        actionType === 'SEND'
          ? '/send'
          : actionType === 'RECEIVE'
            ? '/receive'
            : actionType === 'BRIDGE'
              ? '/bridge'
              : '/swap';
      navigate(`${path}?asset=${asset.symbol}&chainId=${cId}&address=${addressVal}`, {
        replace: true,
      });
      closeAssetSelector();
    },
    [actionType, navigate, closeAssetSelector, onSelect]
  );

  const handleCopyAddress = useCallback((e: React.MouseEvent, asset: any) => {
    e.stopPropagation();
    const addr = asset.address || asset.contract;
    if (!addr) return;
    navigator.clipboard.writeText(addr);
    setCopiedId(asset.id);
    setTimeout(() => setCopiedId(null), 2000);
  }, []);

  const AssetRow = useCallback(
    ({ index, style }: any) => {
      const asset = filteredAssets[index];
      const chainConfig = getChainById(asset.chainId || 0);
      const showBalance = actionType === 'SEND' || actionType === 'SWAP' || actionType === 'BRIDGE';

      return (
        <div style={{ ...style, padding: '0 16px' }}>
          <div
            role="button"
            tabIndex={0}
            onClick={() => handleSelect(asset)}
            onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && handleSelect(asset)}
            className="group flex w-full items-center justify-between px-3 py-3 rounded-2xl hover:bg-bg-hover transition-all text-left cursor-pointer"
          >
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <div className="relative flex-shrink-0">
                <img
                  src={asset.image || asset.logoURI}
                  alt=""
                  className="w-10 h-10 rounded-full bg-bg-tertiary object-cover"
                />
                {chainConfig?.logoURI && (
                  <img
                    src={chainConfig.logoURI}
                    alt=""
                    className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-bg-secondary"
                  />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[15px] font-bold text-text-primary">{asset.symbol}</span>
                  {asset.isRwa && asset.rwaAsset?.issuer && (
                    <span className="text-[10px] bg-brand-primary/15 text-brand-primary px-1.5 py-0.5 rounded-md font-bold uppercase">
                      {asset.rwaAsset.issuer}
                    </span>
                  )}
                  {asset.isNative ? (
                    <span className="text-[10px] bg-primary text-brand-primary px-1.5 py-1 rounded-md font-black uppercase">
                      Native
                    </span>
                  ) : (
                    <span className="text-[10px] bg-bg-tertiary text-text-secondary px-1.5 py-0.5 rounded-md font-bold uppercase overflow-hidden text-ellipsis whitespace-nowrap max-w-[80px]">
                      {(asset.address || asset.contract)?.slice(0, 6)}...
                      {(asset.address || asset.contract)?.slice(-4)}
                    </span>
                  )}
                  {(asset.address || asset.contract) && !asset.isNative && (
                    <button
                      onClick={e => handleCopyAddress(e, asset)}
                      className="p-1 hover:bg-bg-tertiary rounded-md text-text-muted transition-colors"
                    >
                      {copiedId === asset.id ? (
                        <Check size={12} className="text-green-500" />
                      ) : (
                        <Copy size={12} />
                      )}
                    </button>
                  )}
                </div>
                <div className="text-xs text-text-secondary truncate">
                  {asset.domain
                    ? `${asset.name || asset.symbol} • ${asset.domain}`
                    : asset.name || asset.symbol}
                </div>
              </div>
            </div>
            {showBalance && (
              <div className="text-right ml-4">
                <div className="text-[14px] font-bold text-text-primary">
                  {isChainConnected(asset.chainId)
                    ? portfolioUtils.formatBalance(asset.balance || 0)
                    : '--'}
                </div>
              </div>
            )}
          </div>
        </div>
      );
    },
    [filteredAssets, handleSelect, actionType, copiedId, handleCopyAddress, isChainConnected]
  );

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 backdrop-blur-sm">
      <div className="absolute inset-0" onClick={closeAssetSelector} />
      <div
        className={`relative w-full ${
          !forceNetwork ? 'sm:max-w-2xl max-w-lg' : 'max-w-lg'
        } bg-bg-secondary rounded-t-[24px] shadow-2xl flex flex-col h-[85vh] sm:h-[78vh] border border-divider border-b-0 animate-slide-up overflow-hidden`}
      >
        <div className="flex justify-center pt-3 pb-1">
          <div className="w-9 h-1 rounded-full bg-bg-tertiary" />
        </div>

        <div className="flex flex-1 min-h-0 overflow-hidden">
          <div className="flex-1 min-w-0 flex flex-col">
            <div className="px-5 pt-2 pb-3 flex items-center justify-between">
              <h2 className="text-base font-bold text-text-primary uppercase tracking-widest">
                {effectiveActionType === 'SEND'
                  ? t('modal.send')
                  : effectiveActionType === 'RECEIVE'
                    ? t('modal.receive')
                    : effectiveActionType === 'BRIDGE'
                      ? t('modal.bridge')
                      : t('modal.swap')}
              </h2>
              <button
                onClick={closeAssetSelector}
                className="sm:hidden w-8 h-8 flex items-center justify-center bg-bg-tertiary rounded-full text-text-secondary hover:text-text-primary transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            <div className="px-5 pb-3 space-y-2.5">
              <div className="relative">
                <Search
                  className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted"
                  size={16}
                />
                <input
                  type="text"
                  placeholder={
                    assetCategory === 'rwa'
                      ? t('modal.searchRwaPlaceholder')
                      : t('modal.searchPlaceholder')
                  }
                  className="w-full bg-bg-primary border-none pl-11 pr-4 py-2.5 rounded-xl text-sm focus:ring-1 focus:ring-brand/30 transition-all"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                />
              </div>

              {rwaVisible &&
                currentNetwork === 'mainnet' &&
                !allowedAddresses?.length &&
                !allowedSymbols?.length &&
                (effectiveActionType === 'SWAP' || effectiveActionType === 'BRIDGE') && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-5 border-b border-divider/60 px-1">
                      <button
                        type="button"
                        onClick={() => setAssetCategory('tokens')}
                        className={`pb-2 text-xs font-bold border-b-2 transition-all ${
                          assetCategory === 'tokens'
                            ? 'border-brand text-text-primary'
                            : 'border-transparent text-text-muted hover:text-text-primary'
                        }`}
                      >
                        Tokens
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAssetCategory('rwa');
                          if (
                            selectedNetwork !== 'all' &&
                            !rwaNetworkIds.has(String(selectedNetwork))
                          ) {
                            setSelectedNetwork('all');
                          }
                        }}
                        className={`pb-2 text-xs font-bold border-b-2 transition-all ${
                          assetCategory === 'rwa'
                            ? 'border-brand text-text-primary'
                            : 'border-transparent text-text-muted hover:text-text-primary'
                        }`}
                      >
                        Stocks &amp; RWA
                      </button>
                    </div>

                    {assetCategory === 'rwa' && (
                      <div className="flex items-center gap-1.5 overflow-x-auto hide-scrollbar pt-0.5">
                        {(
                          [
                            ['all', 'All'],
                            ['stock', 'Stocks'],
                            ['etf', 'ETFs'],
                            ['gold', 'Gold'],
                            ['treasury', 'Treasuries'],
                          ] as const
                        ).map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setRwaSubCategory(key)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all ${
                              rwaSubCategory === key
                                ? 'bg-brand/20 text-brand border border-brand/40'
                                : 'bg-bg-tertiary text-text-secondary hover:text-text-primary'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    )}

                    {assetCategory === 'rwa' &&
                      pairedChainId &&
                      selectedNetwork !== 'all' &&
                      String(selectedNetwork) !== String(pairedChainId) && (
                        <p className="text-[11px] text-text-muted">
                          Same-chain swap: selecting an asset here switches the pair to{' '}
                          <span className="font-semibold text-text-primary">
                            {getChainById(selectedNetwork)?.name || 'this network'}
                          </span>
                          .
                        </p>
                      )}
                  </div>
                )}
            </div>

            {!forceNetwork && (
              <div className="sm:hidden pb-3 px-4 flex items-center gap-1.5 border-b border-divider overflow-x-auto hide-scrollbar">
                {allNetworkOption && (
                  <button
                    onClick={() => setSelectedNetwork(allNetworkOption.id)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all flex-shrink-0 ${
                      selectedNetwork === 'all'
                        ? 'bg-white/10 text-text-primary border border-white/15'
                        : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    All
                  </button>
                )}
                {chainNetworks
                  .filter(net => assetCategory !== 'rwa' || rwaNetworkIds.has(String(net.id)))
                  .map(net => (
                    <button
                      key={net.id}
                      onClick={() => setSelectedNetwork(net.id)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all flex-shrink-0 ${
                        selectedNetwork === net.id
                          ? 'bg-white/10 text-text-primary border border-white/15'
                          : 'text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {net.logo && <img src={net.logo} alt="" className="w-4 h-4 rounded-full" />}
                      {net.name}
                    </button>
                  ))}
              </div>
            )}

            <div className="flex-1 overflow-hidden">
              {filteredAssets.length > 0 ? (
                <AutoSizer
                  renderProp={({ height, width }) => (
                    <FixedSizeList
                      height={height || 0}
                      itemCount={filteredAssets.length}
                      itemSize={ROW_HEIGHT}
                      width={width || 0}
                    >
                      {AssetRow}
                    </FixedSizeList>
                  )}
                />
              ) : (
                <div className="flex flex-col items-center justify-center h-full text-center px-10">
                  <div className="w-16 h-16 bg-bg-tertiary rounded-full flex items-center justify-center mb-4">
                    <SearchX size={32} className="text-text-muted opacity-25" />
                  </div>
                  <h3 className="text-base font-bold text-text-primary mb-1">No assets found</h3>
                  <p className="text-sm text-text-secondary leading-relaxed">
                    {searchQuery
                      ? `No results for "${searchQuery}" on this network.`
                      : 'No assets available on this network.'}
                  </p>
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      className="mt-6 text-brand font-bold text-xs uppercase tracking-widest hover:underline"
                    >
                      Clear search
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {!forceNetwork && (
            <div className="hidden sm:flex sm:w-52 border-l border-divider flex-col bg-bg-primary/40">
              <div className="px-4 pt-2.5 pb-3 flex items-center justify-between border-b border-divider/60">
                <span className="text-xs font-bold text-text-primary uppercase tracking-wider">
                  {t('modal.selectNetwork')}
                </span>
                <button
                  onClick={closeAssetSelector}
                  className="w-7 h-7 flex items-center justify-center bg-bg-tertiary rounded-full text-text-secondary hover:text-text-primary transition-colors"
                >
                  <X size={15} />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-1">
                {allNetworkOption && (
                  <button
                    type="button"
                    onClick={() => setSelectedNetwork(allNetworkOption.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-xs font-semibold transition-all ${
                      selectedNetwork === 'all'
                        ? 'bg-white/10 text-text-primary'
                        : 'text-text-secondary hover:text-text-primary hover:bg-white/5'
                    }`}
                  >
                    <span>{t('modal.allNetworks')}</span>
                    {selectedNetwork === 'all' && (
                      <Check size={14} className="shrink-0 text-text-primary" />
                    )}
                  </button>
                )}
                {chainNetworks
                  .filter(net => assetCategory !== 'rwa' || rwaNetworkIds.has(String(net.id)))
                  .map(net => {
                    const active = String(selectedNetwork) === String(net.id);
                    return (
                      <button
                        key={net.id}
                        type="button"
                        onClick={() => setSelectedNetwork(net.id)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-xs font-semibold transition-all ${
                          active
                            ? 'bg-white/10 text-text-primary'
                            : 'text-text-secondary hover:text-text-primary hover:bg-white/5'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {net.logo && (
                            <img src={net.logo} alt="" className="w-4 h-4 rounded-full shrink-0" />
                          )}
                          <span className="truncate">{net.name}</span>
                        </div>
                        {active && <Check size={14} className="shrink-0 text-text-primary" />}
                      </button>
                    );
                  })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default AssetSelectorModal;
