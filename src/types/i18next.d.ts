import type enCommon from '../locales/en/common.json';
import type enPortfolio from '../locales/en/portfolio.json';
import type enTrading from '../locales/en/trading.json';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common';
    resources: {
      common: typeof enCommon;
      portfolio: typeof enPortfolio;
      trading: typeof enTrading;
    };
  }
}
