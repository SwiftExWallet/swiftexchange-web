import { AlertTriangle } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import PageLayout from '../../../components/layout/PageLayout';
import { ROUTES } from '../../../constants/routes';
import { PROVIDER_SERVICE_IDS } from '../../../constants/serviceAvailability';
import { useServiceAvailability } from '../../../hooks/useRouteMaintenance';
import AlchemyCryptoBuy from './AlchemyCryptoBuy';
import AlchemyCryptoSell from './AlchemyCryptoSell';

const AlchemyPayIntegration = () => {
  const { t } = useTranslation('trading');
  const [activeTab, setActiveTab] = useState<'buy' | 'sell'>('buy');
  const [isTransactionActive, setIsTransactionActive] = useState(false);
  const alchemyAvailability = useServiceAvailability(PROVIDER_SERVICE_IDS.alchemy, 'Alchemy Pay');

  const onClose = () => {
    if (isTransactionActive) return;
    console.log('Back button clicked');
  };

  const footerContent = (
    <div className="text-center text-muted">
      <p className="text-sm">
        {t('fiat.poweredBy')} |{' '}
        <a
          href="https://alchemypay.org"
          target="_blank"
          rel="noopener noreferrer"
          className="text-brand hover:text-brand-hover transition-colors"
        >
          {t('fiat.learnMore')}
        </a>
      </p>
    </div>
  );

  const tabs: { id: 'buy' | 'sell'; label: string; icon: string }[] = [
    { id: 'buy', label: t('fiat.buyCrypto'), icon: '↙' },
    { id: 'sell', label: t('fiat.sellCrypto'), icon: '↗' },
  ];

  return (
    <PageLayout
      title={t('fiat.title')}
      subtitle={t('fiat.subtitle')}
      onBack={isTransactionActive ? undefined : onClose}
      showBackButton={!onClose && !isTransactionActive}
      maxWidth="lg"
      hasFooter
      footerContent={footerContent}
      isBeta
      betaMessage="This feature is in Beta. Please double-check the network and address crypto transactions can't be reversed."
    >
      <div className="max-w-5xl mx-auto space-y-4">
        {alchemyAvailability.isUnavailable && (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-4 py-3 text-xs">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle size={15} className="text-amber-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-medium text-primary">
                  {alchemyAvailability.name}{' '}
                  {alchemyAvailability.status === 'down'
                    ? 'is temporarily offline'
                    : 'is under maintenance'}
                </p>
                <p className="text-muted mt-0.5 leading-relaxed">
                  {alchemyAvailability.message ||
                    'Please check back shortly or view live service status.'}
                </p>
              </div>
            </div>
            <Link
              to={ROUTES.STATUS}
              className="text-[11px] font-medium text-amber-400 hover:underline shrink-0"
            >
              Status
            </Link>
          </div>
        )}

        <div className="p-2 rounded-lg bg-primary">
          <div className="grid grid-cols-2 gap-2">
            {tabs.map(tab => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  disabled={isTransactionActive && !isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative py-1 lg:py-2 px-2 text-sm font-semibold rounded-lg transition-all duration-200 ${
                    isActive
                      ? tab.id === 'buy'
                        ? 'bg-green-500 text-white shadow-md'
                        : 'bg-red-500 text-white shadow-md'
                      : 'bg-transparent text-secondary hover:bg-hover'
                  } ${isTransactionActive && !isActive ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  <span className="flex items-center justify-center gap-2">
                    <span className="text-lg">{tab.icon}</span>
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="relative">
          {isTransactionActive && (
            <div className="absolute top-4 right-4 z-10 flex items-center gap-2 px-3 py-1.5 bg-brand-primary/10 text-brand-primary rounded-full text-xs font-bold animate-pulse">
              <div className="w-2 h-2 rounded-full bg-brand-primary" />
              {t('fiat.transactionInProgress')}
            </div>
          )}
          <div className={activeTab === 'buy' ? 'block' : 'hidden'}>
            <AlchemyCryptoBuy onOrderStateChange={setIsTransactionActive} />
          </div>
          <div className={activeTab === 'sell' ? 'block' : 'hidden'}>
            <AlchemyCryptoSell onOrderStateChange={setIsTransactionActive} />
          </div>
        </div>
      </div>
    </PageLayout>
  );
};

export default AlchemyPayIntegration;
