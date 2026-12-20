import { ChevronDown } from 'lucide-react';
import React, { useEffect } from 'react';

import { IS_MAINNET_ENABLED, IS_TESTNET_ENABLED, type NetworkType } from '../config/chains';
import { useWalletStore } from '../store/walletConnectStore';

const NetworkSwitch: React.FC = () => {
  const network = useWalletStore(state => state.network);
  const setNetwork = useWalletStore(state => state.setNetwork);

  useEffect(() => {
    if (!IS_TESTNET_ENABLED) {
      if (network !== 'mainnet') {
        setNetwork('mainnet');
      }
      localStorage.setItem('network', 'mainnet');
      return;
    }

    if (!IS_MAINNET_ENABLED) {
      if (network !== 'testnet') {
        setNetwork('testnet');
      }
      localStorage.setItem('network', 'testnet');
      return;
    }

    const storedNetwork = localStorage.getItem('network');
    if (!storedNetwork) {
      localStorage.setItem('network', network);
    }
  }, [network, setNetwork]);

  const handleNetworkChange = async (newNetwork: NetworkType) => {
    if (newNetwork === network) return;
    try {
      await setNetwork(newNetwork);
    } catch (error) {
      console.error('[NetworkSwitch] Error switching network:', error);
      alert('Failed to switch network. Please try again.');
    }
  };

  if (!IS_TESTNET_ENABLED) {
    return (
      <div className="flex items-center h-8 px-2.5 rounded-lg bg-[var(--color-bg-tertiary)]/70 border border-[var(--color-border)]/70 text-[var(--color-text-primary)] text-xs font-medium tracking-wide select-none shrink-0">
        <span>Mainnet</span>
      </div>
    );
  }

  if (!IS_MAINNET_ENABLED) {
    return (
      <div className="flex items-center h-8 px-2.5 rounded-lg bg-[var(--color-bg-tertiary)]/70 border border-[var(--color-border)]/70 text-[var(--color-text-secondary)] text-xs font-medium tracking-wide select-none shrink-0">
        <span>Testnet</span>
      </div>
    );
  }

  return (
    <div className="relative flex items-center shrink-0">
      <div className="flex items-center h-8 px-2.5 rounded-lg bg-[var(--color-bg-tertiary)]/70 hover:bg-[var(--color-bg-tertiary)] border border-[var(--color-border)]/70 text-[var(--color-text-primary)] text-xs font-medium transition-colors">
        <select
          value={network}
          aria-label="Select network"
          onChange={e => handleNetworkChange(e.target.value as NetworkType)}
          className="bg-transparent text-xs font-medium cursor-pointer outline-none appearance-none pr-4 text-inherit select-none"
        >
          <option
            value="testnet"
            className="bg-[var(--color-bg-primary)] text-[var(--color-text-primary)]"
          >
            Testnet
          </option>
          <option
            value="mainnet"
            className="bg-[var(--color-bg-primary)] text-[var(--color-text-primary)]"
          >
            Mainnet
          </option>
        </select>
        <ChevronDown
          size={12}
          className="pointer-events-none text-[var(--color-text-secondary)] shrink-0 -ml-3"
        />
      </div>
    </div>
  );
};

export default NetworkSwitch;
