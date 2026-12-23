import { ArrowLeft } from 'lucide-react';
import React from 'react';

interface PageLayoutProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  children: React.ReactNode;
  className?: string;
  showBackButton?: boolean;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '7xl' | 'full';
  hasFooter?: boolean;
  footerContent?: React.ReactNode;
  headerActions?: React.ReactNode;
  isBeta?: boolean;
  betaMessage?: string;
}

const PageLayout: React.FC<PageLayoutProps> = ({
  title,
  subtitle,
  onBack,
  children,
  className = '',
  showBackButton = true,
  maxWidth = 'lg',
  hasFooter = false,
  footerContent,
  headerActions,
}) => {
  const maxWidthClasses = {
    sm: 'max-w-md',
    md: 'max-w-lg',
    lg: 'max-w-3xl',
    xl: 'max-w-5xl',
    '2xl': 'max-w-6xl',
    '7xl': 'max-w-7xl',
    full: 'max-w-full',
  };

  const minHeightClasses = {
    sm: 'sm:min-h-[380px]',
    md: 'sm:min-h-[440px]',
    lg: 'sm:min-h-[480px]',
    xl: 'sm:min-h-[520px]',
    '2xl': 'sm:min-h-[560px]',
    '7xl': 'sm:min-h-[580px] lg:h-[calc(100dvh-5.5rem)]',
    full: 'sm:min-h-[580px] h-full',
  };

  const isWide = maxWidth === '7xl' || maxWidth === 'full';

  return (
    <div
      className={`relative flex flex-col items-center justify-start min-h-[calc(100dvh-3.5rem)] sm:min-h-[calc(100dvh-5rem)] p-0 sm:px-5 lg:px-8 ${
        isWide ? 'sm:py-4' : 'sm:py-6 lg:py-8'
      } pb-12 sm:pb-10 bg-[var(--color-bg-primary)] overflow-x-clip transition-colors`}
    >
      {/* Main Clean Container — flush full-width on mobile, crisp framed card on desktop */}
      <div
        className={`
          w-full ${maxWidthClasses[maxWidth]} ${minHeightClasses[maxWidth]}
          relative
          bg-[var(--color-bg-primary)] sm:bg-[var(--color-bg-secondary)]
          sm:border sm:border-[var(--color-border)]/70
          sm:rounded-2xl
          flex flex-col
          sm:overflow-hidden
          transition-colors duration-200
          ${className}
        `}
      >
        {/* Header */}
        <div className="shrink-0 px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-4 border-b border-[var(--color-border)]/50">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2.5 md:gap-4">
            <div className="flex items-center gap-3 min-w-0">
              {showBackButton && onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="shrink-0 w-8 h-8 rounded-lg border border-[var(--color-border)]/70 bg-[var(--color-bg-secondary)] sm:bg-[var(--color-bg-tertiary)]/60 hover:border-[var(--color-border-dark)] flex items-center justify-center text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition-colors cursor-pointer"
                  aria-label="Go back"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <div className="flex-1 min-w-0">
                <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[var(--color-text-primary)] truncate leading-tight">
                  {title}
                </h1>
                {subtitle && (
                  <p className="text-xs text-[var(--color-text-muted)] mt-0.5 truncate">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>
            {headerActions && (
              <div className="w-full md:w-auto min-w-0 max-w-full">{headerActions}</div>
            )}
          </div>
        </div>

        {/* Content Area — natural scroll on mobile, clean internal scroll on wide desktop views */}
        <div className="flex-1 sm:overflow-y-auto scrollbar-thin px-3.5 py-3.5 sm:p-5 max-w-full min-h-[240px]">
          {children}
        </div>

        {/* Footer Area */}
        {hasFooter && footerContent && (
          <div className="shrink-0 px-4 py-3 sm:p-4 border-t border-[var(--color-border)]/50 bg-[var(--color-bg-secondary)] sm:bg-[var(--color-bg-tertiary)]/30">
            {footerContent}
          </div>
        )}
      </div>
    </div>
  );
};

export default PageLayout;
