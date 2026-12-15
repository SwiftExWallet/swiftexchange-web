import { initReactI18next } from 'react-i18next';

import i18n from 'i18next';

import enCommon from '../locales/en/common.json';
import enPortfolio from '../locales/en/portfolio.json';
import enTrading from '../locales/en/trading.json';

export const LANGUAGE_STORAGE_KEY = 'swiftex_language';

export const SUPPORTED_LANGUAGES = [
  { code: 'en', shortLabel: 'EN', nativeName: 'English', flag: '🇺🇸', dir: 'ltr' },
  { code: 'es', shortLabel: 'ES', nativeName: 'Español', flag: '🇪🇸', dir: 'ltr' },
  { code: 'pt', shortLabel: 'PT', nativeName: 'Português', flag: '🇧🇷', dir: 'ltr' },
  { code: 'fr', shortLabel: 'FR', nativeName: 'Français', flag: '🇫🇷', dir: 'ltr' },
  { code: 'de', shortLabel: 'DE', nativeName: 'Deutsch', flag: '🇩🇪', dir: 'ltr' },
  { code: 'tr', shortLabel: 'TR', nativeName: 'Türkçe', flag: '🇹🇷', dir: 'ltr' },
  { code: 'ar', shortLabel: 'AR', nativeName: 'العربية', flag: '🇦🇪', dir: 'rtl' },
] as const;

export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number]['code'];

const LOADERS: Record<
  Exclude<SupportedLanguage, 'en'>,
  () => Promise<{
    common: typeof enCommon;
    portfolio: typeof enPortfolio;
    trading: typeof enTrading;
  }>
> = {
  es: async () => ({
    common: (await import('../locales/es/common.json')).default,
    portfolio: (await import('../locales/es/portfolio.json')).default,
    trading: (await import('../locales/es/trading.json')).default,
  }),
  pt: async () => ({
    common: (await import('../locales/pt/common.json')).default,
    portfolio: (await import('../locales/pt/portfolio.json')).default,
    trading: (await import('../locales/pt/trading.json')).default,
  }),
  fr: async () => ({
    common: (await import('../locales/fr/common.json')).default,
    portfolio: (await import('../locales/fr/portfolio.json')).default,
    trading: (await import('../locales/fr/trading.json')).default,
  }),
  de: async () => ({
    common: (await import('../locales/de/common.json')).default,
    portfolio: (await import('../locales/de/portfolio.json')).default,
    trading: (await import('../locales/de/trading.json')).default,
  }),
  tr: async () => ({
    common: (await import('../locales/tr/common.json')).default,
    portfolio: (await import('../locales/tr/portfolio.json')).default,
    trading: (await import('../locales/tr/trading.json')).default,
  }),
  ar: async () => ({
    common: (await import('../locales/ar/common.json')).default,
    portfolio: (await import('../locales/ar/portfolio.json')).default,
    trading: (await import('../locales/ar/trading.json')).default,
  }),
};

const isSupportedLanguage = (value: string | null): value is SupportedLanguage =>
  SUPPORTED_LANGUAGES.some(lang => lang.code === value);

const getInitialLanguage = (): SupportedLanguage => {
  if (typeof window === 'undefined') return 'en';
  const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
  if (isSupportedLanguage(stored)) return stored;
  const browserLang = window.navigator.language?.split('-')[0]?.toLowerCase() ?? null;
  return isSupportedLanguage(browserLang) ? browserLang : 'en';
};

const applyDocumentAttributes = (lng: SupportedLanguage) => {
  if (typeof document === 'undefined') return;
  const meta = SUPPORTED_LANGUAGES.find(l => l.code === lng);
  document.documentElement.lang = lng;
  document.documentElement.dir = meta?.dir ?? 'ltr';
};

async function ensureLanguageLoaded(lng: SupportedLanguage): Promise<void> {
  if (lng === 'en' || i18n.hasResourceBundle(lng, 'common')) return;
  const loader = LOADERS[lng];
  const bundle = await loader();
  i18n.addResourceBundle(lng, 'common', bundle.common, true, true);
  i18n.addResourceBundle(lng, 'portfolio', bundle.portfolio, true, true);
  i18n.addResourceBundle(lng, 'trading', bundle.trading, true, true);
}

export async function changeAppLanguage(lng: SupportedLanguage): Promise<void> {
  await ensureLanguageLoaded(lng);
  await i18n.changeLanguage(lng);
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lng);
  }
  applyDocumentAttributes(lng);
}

const initialLanguage = getInitialLanguage();

void i18n.use(initReactI18next).init({
  resources: {
    en: {
      common: enCommon,
      portfolio: enPortfolio,
      trading: enTrading,
    },
  },
  lng: 'en',
  fallbackLng: 'en',
  defaultNS: 'common',
  ns: ['common', 'portfolio', 'trading'],
  interpolation: {
    escapeValue: false,
  },
});

if (initialLanguage !== 'en') {
  void changeAppLanguage(initialLanguage);
} else {
  applyDocumentAttributes('en');
}

export default i18n;
