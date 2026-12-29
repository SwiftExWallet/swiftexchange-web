import { AlertCircle, CheckCircle, Loader2, RefreshCw, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Select from 'react-select';

import { PROVIDER_SERVICE_IDS } from '../../../constants/serviceAvailability';
import { useServiceAvailability } from '../../../hooks/useRouteMaintenance';
import { ActionGuard } from '../../commonfeature/components/ActionGuard';
import { WalletType } from '../../walletconnect/constants/Wallet';
import { useWalletStore } from '../../walletconnect/store/walletConnectStore';
import {
  type OnOffRampSide,
  type UnifiedAssetOption,
  type UnifiedFiatOption,
  type UnifiedPaymentMethodOption,
  createOnOffRampOrder,
  fetchOnOffRampAssets,
  fetchOnOffRampQuote,
} from '../service/onOffRampService';

interface MultiProviderRampFormProps {
  provider: 'banxa' | 'moonpay';
  side: OnOffRampSide;
  onOrderStateChange: (active: boolean) => void;
}

function getThemeSelectStyles() {
  const getVar = (name: string) =>
    typeof document !== 'undefined'
      ? getComputedStyle(document.documentElement).getPropertyValue(name).trim()
      : '';
  const bgColor = getVar('--color-bg-tertiary');
  const textColor = getVar('--color-text-primary');
  const borderColor = getVar('--color-border');
  const hoverBg = getVar('--color-bg-hover');
  const brandColor = getVar('--color-brand-primary');
  const mutedColor = getVar('--color-text-muted');

  return {
    control: (provided: any) => ({
      ...provided,
      borderRadius: '0.75rem',
      border: `1px solid ${borderColor}`,
      padding: '0.5rem',
      fontSize: '0.875rem',
      minHeight: '2.75rem',
      boxShadow: 'none',
      backgroundColor: bgColor,
      color: textColor,
      '&:hover': { borderColor: brandColor },
    }),
    menu: (provided: any) => ({
      ...provided,
      borderRadius: '0.75rem',
      border: `1px solid ${borderColor}`,
      backgroundColor: bgColor,
      zIndex: 9999,
    }),
    menuList: (provided: any) => ({
      ...provided,
      maxHeight: '200px',
      overflowY: 'auto',
    }),
    menuPortal: (provided: any) => ({
      ...provided,
      zIndex: 9999,
    }),
    option: (provided: any, state: any) => ({
      ...provided,
      fontSize: '0.875rem',
      padding: '0.75rem 1rem',
      backgroundColor: state.isSelected ? brandColor : state.isFocused ? hoverBg : bgColor,
      color: state.isSelected ? '#ffffff' : textColor,
      cursor: 'pointer',
    }),
    singleValue: (provided: any) => ({
      ...provided,
      fontSize: '0.875rem',
      color: textColor,
    }),
    input: (provided: any) => ({
      ...provided,
      fontSize: '0.875rem',
      color: textColor,
    }),
    placeholder: (provided: any) => ({
      ...provided,
      fontSize: '0.875rem',
      color: mutedColor,
    }),
  };
}

const MultiProviderRampForm = ({
  provider,
  side,
  onOrderStateChange,
}: MultiProviderRampFormProps) => {
  const serviceId = provider === 'banxa' ? PROVIDER_SERVICE_IDS.banxa : '';
  const providerAvailability = useServiceAvailability(
    serviceId,
    provider === 'banxa' ? 'Banxa' : 'MoonPay'
  );
  const { t } = useTranslation('trading');
  const connectedWallets = useWalletStore(state => state.connectedWallets);

  const [amount, setAmount] = useState('');
  const [outputAmount, setOutputAmount] = useState('');
  const [feeInfo, setFeeInfo] = useState<{ fee?: string; networkFee?: string } | null>(null);

  const [cryptoOptions, setCryptoOptions] = useState<UnifiedAssetOption[]>([]);
  const [fiatOptions, setFiatOptions] = useState<UnifiedFiatOption[]>([]);
  const [paymentMethodOptions, setPaymentMethodOptions] = useState<UnifiedPaymentMethodOption[]>(
    []
  );

  const [selectedCrypto, setSelectedCrypto] = useState<UnifiedAssetOption | null>(null);
  const [selectedFiat, setSelectedFiat] = useState<UnifiedFiatOption | null>(null);
  const [selectedMethod, setSelectedMethod] = useState<UnifiedPaymentMethodOption | null>(null);

  const [isLoadingAssets, setIsLoadingAssets] = useState(false);
  const [assetsError, setAssetsError] = useState('');
  const [isLoadingQuote, setIsLoadingQuote] = useState(false);
  const [quoteError, setQuoteError] = useState('');

  const [isCreatingOrder, setIsCreatingOrder] = useState(false);
  const [orderError, setOrderError] = useState('');
  const [orderSuccess, setOrderSuccess] = useState(false);
  const [paymentTab, setPaymentTab] = useState<Window | null>(null);

  const loadAssets = useCallback(async () => {
    setIsLoadingAssets(true);
    setAssetsError('');
    setQuoteError('');
    setOrderError('');
    setOutputAmount('');
    setFeeInfo(null);

    try {
      const result = await fetchOnOffRampAssets(provider, side);
      setCryptoOptions(result.cryptos);
      setFiatOptions(result.fiats);
      setPaymentMethodOptions(result.paymentMethods);
      setSelectedCrypto(result.cryptos[0] ?? null);
      setSelectedFiat(result.fiats[0] ?? null);
      setSelectedMethod(result.paymentMethods[0] ?? null);
    } catch (err) {
      setAssetsError(err instanceof Error ? err.message : 'Failed to load supported assets');
    } finally {
      setIsLoadingAssets(false);
    }
  }, [provider, side]);

  useEffect(() => {
    loadAssets();
  }, [loadAssets]);

  const fetchQuoteNow = useCallback(async () => {
    const num = Number(amount);
    if (!amount.trim() || !Number.isFinite(num) || num <= 0 || !selectedCrypto || !selectedFiat) {
      setOutputAmount('');
      setFeeInfo(null);
      setQuoteError('');
      return;
    }

    setIsLoadingQuote(true);
    setQuoteError('');

    try {
      const res = await fetchOnOffRampQuote({
        provider,
        side,
        amount,
        crypto: selectedCrypto.code,
        fiat: selectedFiat.currency,
        network: selectedCrypto.network,
        paymentMethodId: selectedMethod?.id,
      });
      setOutputAmount(res.outputAmount);
      setFeeInfo({ fee: res.feeAmount, networkFee: res.networkFeeAmount });
    } catch (err) {
      setOutputAmount('');
      setFeeInfo(null);
      setQuoteError(err instanceof Error ? err.message : 'Failed to fetch quote');
    } finally {
      setIsLoadingQuote(false);
    }
  }, [amount, provider, side, selectedCrypto, selectedFiat, selectedMethod]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchQuoteNow();
    }, 500);
    return () => clearTimeout(timer);
  }, [fetchQuoteNow]);

  useEffect(() => {
    const isActive = isCreatingOrder || !!(paymentTab && !paymentTab.closed);
    onOrderStateChange(isActive);
  }, [isCreatingOrder, paymentTab, onOrderStateChange]);

  useEffect(() => {
    if (!paymentTab) return;
    const interval = setInterval(() => {
      if (paymentTab.closed) {
        setPaymentTab(null);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [paymentTab]);

  const isStellarAsset =
    selectedCrypto?.network?.toLowerCase().includes('xlm') ||
    selectedCrypto?.network?.toLowerCase().includes('stellar') ||
    selectedCrypto?.symbol === 'XLM';

  const requiredWalletType = isStellarAsset ? WalletType.STELLAR : WalletType.EVM;
  const walletAddress = connectedWallets[requiredWalletType]?.address || '';

  const isFormValid = () => {
    const num = Number(amount);
    return (
      Boolean(selectedCrypto) &&
      Boolean(selectedFiat) &&
      Number.isFinite(num) &&
      num > 0 &&
      !isLoadingQuote &&
      !quoteError &&
      !isCreatingOrder &&
      !isLoadingAssets
    );
  };

  const handleCreateOrder = async () => {
    if (!selectedCrypto || !selectedFiat || !amount.trim()) return;
    setIsCreatingOrder(true);
    setOrderError('');
    setOrderSuccess(false);

    try {
      const { url } = await createOnOffRampOrder({
        provider,
        side,
        amount,
        crypto: selectedCrypto.code,
        fiat: selectedFiat.currency,
        network: selectedCrypto.network,
        paymentMethodId: selectedMethod?.id,
        walletAddress,
      });
      setOrderSuccess(true);
      const tab = window.open(url, '_blank');
      if (tab) setPaymentTab(tab);
      else setOrderError('Popup blocked. Please allow popups and try again.');
    } catch (err) {
      setOrderError(err instanceof Error ? err.message : 'Failed to create order');
    } finally {
      setIsCreatingOrder(false);
    }
  };

  const handleReset = () => {
    setAmount('');
    setOutputAmount('');
    setFeeInfo(null);
    setQuoteError('');
    setOrderError('');
    setOrderSuccess(false);
    if (paymentTab && !paymentTab.closed) {
      paymentTab.close();
      setPaymentTab(null);
    }
  };

  const menuPortalTarget = typeof document !== 'undefined' ? document.body : null;
  const selectStyles = getThemeSelectStyles();

  const cryptoSelect = (
    <Select
      options={cryptoOptions}
      value={selectedCrypto}
      onChange={opt => setSelectedCrypto(opt)}
      isSearchable
      isLoading={isLoadingAssets}
      styles={selectStyles}
      menuPortalTarget={menuPortalTarget}
      classNamePrefix="select"
      placeholder={t('fiat.selectAsset')}
    />
  );

  const fiatSelect = (
    <Select
      options={fiatOptions}
      value={selectedFiat}
      onChange={opt => setSelectedFiat(opt)}
      isSearchable
      isLoading={isLoadingAssets}
      styles={selectStyles}
      menuPortalTarget={menuPortalTarget}
      classNamePrefix="select"
      placeholder={t('fiat.selectCurrency')}
    />
  );

  return (
    <div className="space-y-4">
      {assetsError && (
        <div className="card bg-danger-bg border border-red-400/40">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0" />
              <p className="text-sm text-red-500">{assetsError}</p>
            </div>
            <button onClick={loadAssets} className="btn-ghost p-1 text-red-500" title="Retry">
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {provider === 'banxa' && paymentMethodOptions.length > 0 && (
        <div className="card">
          <label className="block text-sm font-semibold text-primary mb-3">
            {t('fiat.paymentMethod')}
          </label>
          <Select
            options={paymentMethodOptions}
            value={selectedMethod}
            onChange={opt => setSelectedMethod(opt)}
            styles={selectStyles}
            menuPortalTarget={menuPortalTarget}
            classNamePrefix="select"
          />
        </div>
      )}

      {/* You Pay */}
      <div className="card">
        <label className="block text-sm font-semibold text-primary mb-3">{t('fiat.youPay')}</label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={e => {
              const val = e.target.value;
              if (val === '' || /^\d*\.?\d*$/.test(val)) {
                setAmount(val);
              }
            }}
            className={`input flex-1 ${quoteError ? 'input-danger' : ''}`}
            placeholder={t('fiat.enterAmount')}
          />
          <div className="w-full sm:w-1/3">{side === 'buy' ? fiatSelect : cryptoSelect}</div>
        </div>

        {quoteError && (
          <div className="mt-3 card bg-danger-bg border-2 border-red-300">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0" />
                <p className="text-sm text-red-700">{quoteError}</p>
              </div>
              <button
                onClick={fetchQuoteNow}
                className="btn-ghost p-1 text-red-600 hover:text-red-700"
                title="Retry getting quote"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* You Get */}
      <div className="card">
        <label className="block text-sm font-semibold text-primary mb-3">{t('fiat.youGet')}</label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={isLoadingQuote ? t('fiat.loading') : outputAmount || '0.0'}
            readOnly
            className="input flex-1 bg-tertiary font-mono"
          />
          <div className="w-full sm:w-1/3">{side === 'buy' ? cryptoSelect : fiatSelect}</div>
        </div>

        {(feeInfo?.fee || feeInfo?.networkFee) && (
          <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted">
            {feeInfo.fee && (
              <span>
                {t('fiat.fee')}: {feeInfo.fee}
              </span>
            )}
            {feeInfo.networkFee && (
              <span>
                {t('fiat.networkFee')}: {feeInfo.networkFee}
              </span>
            )}
          </div>
        )}
      </div>

      {orderError && (
        <div className="card bg-danger-bg border-2 border-red-300">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0" />
              <p className="text-sm text-red-700">{orderError}</p>
            </div>
            <button
              onClick={() => setOrderError('')}
              className="btn-ghost p-1 text-red-600 hover:text-red-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {orderSuccess && paymentTab && !paymentTab.closed && (
        <div className="card bg-success-bg border-2 border-green-300">
          <div className="flex items-center gap-3 mb-4">
            <CheckCircle className="w-5 h-5 text-success flex-shrink-0" />
            <p className="text-green-700 text-sm font-semibold">{t('fiat.orderCreated')}</p>
          </div>
          <button
            onClick={() => {
              paymentTab.close();
              setPaymentTab(null);
            }}
            className="btn-danger btn w-full"
          >
            {t('fiat.closeExistingTab')}
          </button>
        </div>
      )}

      {/* Action Buttons */}
      <div className="space-y-2.5">
        {serviceId && providerAvailability.isUnavailable && (
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-2.5 text-xs text-muted">
            <span className="font-medium text-primary">{providerAvailability.name}:</span>{' '}
            {providerAvailability.message || 'Currently under maintenance. Please try again later.'}
          </div>
        )}
        <div className="flex flex-row gap-3">
          <ActionGuard
            requiredWallets={[requiredWalletType]}
            disabled={
              Boolean(serviceId && providerAvailability.isUnavailable) ||
              isCreatingOrder ||
              !!(paymentTab && !paymentTab.closed)
            }
          >
            <button
              onClick={handleCreateOrder}
              disabled={
                Boolean(serviceId && providerAvailability.isUnavailable) ||
                !isFormValid() ||
                !!(paymentTab && !paymentTab.closed)
              }
              className={`btn py-4 lg:py-5 flex-1 ${
                !(serviceId && providerAvailability.isUnavailable) &&
                isFormValid() &&
                !(paymentTab && !paymentTab.closed)
                  ? 'btn-primary'
                  : 'btn-secondary'
              }`}
            >
              {serviceId && providerAvailability.isUnavailable ? (
                providerAvailability.status === 'down' ? (
                  'Temporarily Offline'
                ) : (
                  'Under Maintenance'
                )
              ) : isCreatingOrder ? (
                <div className="flex items-center justify-center gap-2">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  {t('fiat.creatingOrder')}
                </div>
              ) : side === 'buy' ? (
                t('fiat.continueToPayment')
              ) : (
                t('fiat.continueToSell')
              )}
            </button>
          </ActionGuard>
          {(amount || orderError || orderSuccess) && (
            <button onClick={handleReset} className="btn-secondary btn py-4 lg:py-5 sm:w-auto px-6">
              {t('actions.reset', { ns: 'common', defaultValue: 'Reset' })}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default MultiProviderRampForm;
