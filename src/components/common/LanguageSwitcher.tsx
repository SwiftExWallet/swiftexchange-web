import { Check, ChevronDown, Globe } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SUPPORTED_LANGUAGES, type SupportedLanguage, changeAppLanguage } from '../../i18n/config';

export const LanguageSwitcher: React.FC = () => {
  const { i18n, t } = useTranslation('common');
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const currentCode = (i18n.language?.split('-')[0] || 'en') as SupportedLanguage;
  const currentLang =
    SUPPORTED_LANGUAGES.find(lang => lang.code === currentCode) ?? SUPPORTED_LANGUAGES[0];

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const handleSelect = async (code: SupportedLanguage) => {
    setIsOpen(false);
    await changeAppLanguage(code);
  };

  return (
    <div className="relative shrink-0" ref={containerRef}>
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        aria-label={t('language.select')}
        aria-expanded={isOpen}
        title={t('language.select')}
        className="inline-flex items-center gap-1 sm:gap-1.5 h-8 px-2 sm:px-2.5 rounded-lg bg-[var(--color-bg-tertiary)]/70 border border-[var(--color-border)]/70 text-xs font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-tertiary)] transition-colors cursor-pointer"
      >
        <Globe className="hidden sm:block w-3.5 h-3.5 text-[var(--color-text-secondary)] shrink-0" />
        <span className="font-medium">{currentLang.shortLabel}</span>
        <ChevronDown
          className={`w-3 h-3 text-[var(--color-text-secondary)] transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-48 rounded-xl bg-[var(--color-bg-secondary)] border border-[var(--color-border)] shadow-xl py-1.5 z-50"
        >
          {SUPPORTED_LANGUAGES.map(lang => {
            const isActive = lang.code === currentLang.code;
            return (
              <button
                key={lang.code}
                type="button"
                role="menuitem"
                onClick={() => void handleSelect(lang.code)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)] font-semibold'
                    : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-tertiary)]/60 hover:text-[var(--color-text-primary)]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className="text-sm leading-none shrink-0">{lang.flag}</span>
                  <span className="truncate">{lang.nativeName}</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10px] font-mono text-[var(--color-text-secondary)]">
                    {lang.shortLabel}
                  </span>
                  {isActive && <Check className="w-3 h-3 text-emerald-500" />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
