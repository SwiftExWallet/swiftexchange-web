import {
  Infinity as InfinityIcon,
  BarChart2,
  CandlestickChart,
  Coins,
  Flame,
  History,
  Landmark,
  LayoutDashboard,
  PieChart,
  QrCode,
  Repeat2,
  SendHorizontal,
  X,
} from 'lucide-react';
import type { FC, JSX } from 'react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { ROUTES } from '../../constants/routes';
import { RESTRICTED_TRADING_LOCATIONS } from '../../modules/commonfeature/constants/compliance';
import { useGeolocationGuard } from '../../modules/commonfeature/hook/useGeolocationGuard';

interface NavItem {
  href: string;
  label: string;
  icon: JSX.Element;
  queryParam?: string;
  isRestricted?: boolean;
  badge?: string;
  badgeColor?: string;
  isHot?: boolean;
  emoji?: string;
}

interface NavSection {
  title?: string;
  items: NavItem[];
}

const Sidebar: FC = () => {
  const { t } = useTranslation('common');
  const [isOpen, setIsOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const activeItem = location.pathname;

  const { isRestricted: isDydxRestricted } = useGeolocationGuard(RESTRICTED_TRADING_LOCATIONS);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const sidebar = document.getElementById('sidebar');
      const hamburger = document.getElementById('hamburger-btn');

      if (
        isOpen &&
        sidebar &&
        hamburger &&
        !sidebar.contains(event.target as Node) &&
        !hamburger.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  useEffect(() => {
    const handleToggle = () => setIsOpen(v => !v);
    window.addEventListener('sidebar:toggle', handleToggle);
    return () => window.removeEventListener('sidebar:toggle', handleToggle);
  }, []);

  const navSections: NavSection[] = [
    {
      items: [
        {
          href: ROUTES.DASHBOARD,
          label: t('nav.dashboard'),
          icon: <LayoutDashboard className="w-[17px] h-[17px]" />,
        },
        {
          href: ROUTES.SEND,
          label: t('nav.send'),
          icon: <SendHorizontal className="w-[17px] h-[17px]" />,
        },
        {
          href: ROUTES.RECEIVE,
          label: t('nav.receive'),
          icon: <QrCode className="w-[17px] h-[17px]" />,
        },
      ],
    },
    {
      items: [
        {
          href: ROUTES.TRADING_EVM_SWAP,
          label: t('nav.swap'),
          icon: <Repeat2 className="w-[17px] h-[17px]" />,
        },
        {
          href: ROUTES.TRADING_STELLAR,
          label: t('nav.spot'),
          icon: <CandlestickChart className="w-[17px] h-[17px]" />,
        },
        {
          href: ROUTES.TRADING_PERPS,
          label: t('nav.perps'),
          icon: <InfinityIcon className="w-[17px] h-[17px]" />,
          isRestricted: isDydxRestricted,
          isHot: true,
        },
        {
          href: ROUTES.EARN,
          label: t('nav.earn'),
          icon: <Coins className="w-[17px] h-[17px]" />,
        },
      ],
    },
    {
      items: [
        {
          href: ROUTES.MARKETS,
          label: t('nav.markets'),
          icon: <BarChart2 className="w-[17px] h-[17px]" />,
          queryParam: '?view=markets',
        },
        {
          href: ROUTES.TRANSACTIONS,
          label: t('nav.history'),
          icon: <History className="w-[17px] h-[17px]" />,
        },
        {
          href: ROUTES.TRADING_EVM_FIAT,
          label: t('nav.fiat'),
          icon: <Landmark className="w-[17px] h-[17px]" />,
        },
        {
          href: ROUTES.PORTFOLIO,
          label: t('nav.portfolio'),
          icon: <PieChart className="w-[17px] h-[17px]" />,
        },
      ],
    },
  ];

  const handleNavClick = (item: NavItem) => {
    if (item.isRestricted) return;
    setIsOpen(false);
    if (item.queryParam) {
      navigate(`${item.href}${item.queryParam}`);
    }
  };

  const renderItem = (item: NavItem) => {
    const isActive =
      activeItem === item.href ||
      (item.href !== ROUTES.HOME && activeItem.startsWith(`${item.href}/`));

    if (isActive) {
      const activeContent = (
        <div
          style={{ background: 'var(--color-bg-tertiary)' }}
          className="relative w-full flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-lg border border-[var(--color-border)]/70 select-none cursor-pointer"
        >
          {item.isHot && !item.isRestricted ? (
            <span className="absolute top-1 right-1 leading-none text-orange-400">
              <Flame className="w-2.5 h-2.5 fill-orange-400 text-orange-400" />
            </span>
          ) : item.emoji && !item.isRestricted ? (
            <span className="absolute top-1 right-1 text-[10px] leading-none select-none">
              {item.emoji}
            </span>
          ) : item.badge && !item.isRestricted ? (
            <span className="absolute top-1 right-1 text-[8px] font-mono font-medium px-1 py-0.5 rounded leading-none bg-blue-500/15 text-blue-400 border border-blue-500/25">
              {item.badge}
            </span>
          ) : null}
          <span className="shrink-0 text-[var(--color-text-primary)]">{item.icon}</span>
          <span className="text-[10px] leading-tight font-semibold text-center tracking-tight whitespace-nowrap text-[var(--color-text-primary)]">
            {item.label}
          </span>
        </div>
      );

      return item.queryParam ? (
        <button
          key={item.href}
          onClick={() => handleNavClick(item)}
          className="w-full block outline-none focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-border-dark)] rounded-lg"
          title={item.isRestricted ? `${item.label} (Restricted in your region)` : item.label}
        >
          {activeContent}
        </button>
      ) : (
        <Link
          key={item.href}
          to={item.href}
          onClick={() => handleNavClick(item)}
          className="w-full block outline-none focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-border-dark)] rounded-lg"
          title={item.isRestricted ? `${item.label} (Restricted in your region)` : item.label}
        >
          {activeContent}
        </Link>
      );
    }

    const itemClasses = `
      relative w-full flex flex-col items-center justify-center gap-1 py-2 px-1
      rounded-lg transition-all duration-200 group select-none outline-none focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-border-dark)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-tertiary)]/70
      ${item.isRestricted ? 'opacity-40 cursor-not-allowed grayscale pointer-events-none' : 'cursor-pointer'}
    `;

    const content = (
      <>
        {item.isRestricted && <X className="w-3.5 h-3.5 absolute top-1 right-1 text-rose-400" />}
        {item.isHot && !item.isRestricted ? (
          <span className="absolute top-1 right-1 leading-none text-orange-400/90">
            <Flame className="w-2.5 h-2.5 fill-orange-400/90 text-orange-400/90" />
          </span>
        ) : item.emoji && !item.isRestricted ? (
          <span className="absolute top-1 right-1 text-[10px] leading-none select-none">
            {item.emoji}
          </span>
        ) : item.badge && !item.isRestricted ? (
          <span
            className={`absolute top-1 right-1 text-[8px] font-mono font-bold px-1 py-0.5 rounded-full leading-none scale-90 ${
              item.badgeColor || 'bg-brand-primary/20 text-brand-primary'
            }`}
          >
            {item.badge}
          </span>
        ) : null}

        <span className="shrink-0 transition-transform duration-200 group-hover:scale-105">
          {item.icon}
        </span>

        <span className="text-[10px] leading-tight font-medium text-center tracking-tight whitespace-nowrap">
          {item.label}
        </span>
      </>
    );

    if (item.queryParam) {
      return (
        <button
          key={item.href}
          onClick={() => handleNavClick(item)}
          className={itemClasses}
          title={item.isRestricted ? `${item.label} (Restricted in your region)` : item.label}
        >
          {content}
        </button>
      );
    }

    return (
      <Link
        key={item.href}
        to={item.href}
        onClick={() => handleNavClick(item)}
        className={itemClasses}
        title={item.isRestricted ? `${item.label} (Restricted in your region)` : item.label}
      >
        {content}
      </Link>
    );
  };

  return (
    <>
      {isOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-black/50 backdrop-blur-xs z-[99998] transition-opacity"
          onClick={() => setIsOpen(false)}
        />
      )}

      <aside
        id="sidebar"
        className={`
          fixed left-0 top-0 bottom-0 z-[99999] 
          bg-[var(--color-bg-primary)]
          transition-all duration-200 w-[74px]
          flex flex-col border-r border-[var(--color-border)]/50 select-none
          ${isOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full lg:translate-x-0'}
        `}
      >
        <div className="h-14 shrink-0 flex flex-col items-center justify-center border-b border-[var(--color-border)]/40 relative">
          <Link
            to={ROUTES.DASHBOARD}
            className="flex items-center justify-center w-8 h-8 rounded-lg transition-transform hover:scale-105"
            title="SwiftEx Exchange"
          >
            <img src="/logo.png" alt="SwiftEx" className="w-full h-full object-contain" />
          </Link>
        </div>

        <nav className="flex-1 px-1.5 py-2 space-y-1.5 overflow-y-auto hide-scrollbar">
          {navSections.map((section, idx) => (
            <div key={idx} className="space-y-0.5">
              {idx > 0 && <div className="my-1.5 mx-1 border-t border-[var(--color-border)]/30" />}
              {section.items.map(renderItem)}
            </div>
          ))}
        </nav>
      </aside>

      <div className="hidden lg:block shrink-0 w-[74px]" />
    </>
  );
};

export default Sidebar;
