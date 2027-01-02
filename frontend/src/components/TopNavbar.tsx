import { Bookmark, Compass, Download, Languages, Moon, Navigation, Radio, Route, Sun } from 'lucide-react';
import type {
  FeedConnectionState,
  FeedStatus,
  FrontendErrorKind,
  Language,
  NavTab,
  ThemeMode,
} from '@/types/transit';
import { t } from '@/utils/i18n';
import { BrandLogo } from './BrandLogo';
import { FeedStatusBadge } from './FeedStatusBadge';

interface TopNavbarProps {
  language: Language;
  theme: ThemeMode;
  activeTab: NavTab;
  connectionState: FeedConnectionState;
  liveCount: number | null;
  feedStatus?: FeedStatus | null;
  frontendErrorKind?: FrontendErrorKind | null;
  nextReconnectInSec?: number | null;
  onRetryFeed?: () => void;
  savedCount: number;
  canInstallApp?: boolean;
  onInstallApp?: () => void;
  onSelectTab: (tab: NavTab) => void;
  onToggleLanguage: () => void;
  onToggleTheme: () => void;
}

/**
 * Clean white desktop header featuring Sanchari Yatra horizontal logo (46px pin + wordmark),
 * horizontal navigation tabs, live GPS status pill, English/Telugu switcher, and Light/Dark toggle.
 */
export function TopNavbar({
  language,
  theme,
  activeTab,
  connectionState,
  liveCount,
  feedStatus = null,
  frontendErrorKind = null,
  nextReconnectInSec = null,
  onRetryFeed,
  savedCount,
  canInstallApp = false,
  onInstallApp,
  onSelectTab,
  onToggleLanguage,
  onToggleTheme,
}: TopNavbarProps) {
  const navItems: Array<{ id: NavTab; label: string; shortLabel: string; icon: typeof Navigation }> = [
    { id: 'journey', label: t(language, 'navJourney'), shortLabel: t(language, 'navJourney'), icon: Navigation },
    { id: 'radar', label: t(language, 'navRadar'), shortLabel: t(language, 'mobileNavLive'), icon: Radio },
    { id: 'explorer', label: t(language, 'navExplorer'), shortLabel: t(language, 'navExplorer'), icon: Route },
    { id: 'nearby', label: t(language, 'navNearby'), shortLabel: t(language, 'mobileNavNearby'), icon: Compass },
    {
      id: 'saved',
      label: savedCount > 0 ? `${t(language, 'navSaved')} (${savedCount})` : t(language, 'navSaved'),
      shortLabel: savedCount > 0 ? `${t(language, 'mobileNavSaved')} (${savedCount})` : t(language, 'mobileNavSaved'),
      icon: Bookmark,
    },
  ];

  return (
    <header className="sanchari-desktop-header sticky top-0 z-40 flex w-full shrink-0 items-center justify-between gap-2 border-b border-[#E9DAC8] bg-[#FFF9F0] text-[#360B19] shadow-sm dark:border-bv-border dark:bg-bv-surface dark:text-bv-text">
      <button
        type="button"
        onClick={() => onSelectTab('journey')}
        aria-label="Sanchari Yatra Home"
        className="sanchari-header-brand min-h-[44px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B83208] rounded-lg"
      >
        <BrandLogo language={language} theme={theme} />
      </button>

      {/* Desktop Navigation Tabs */}
      <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-0.5 xl:gap-1 min-w-0">
        {navItems.map(({ id, label, shortLabel, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={active ? 'page' : undefined}
              className={`inline-flex h-10 xl:h-11 items-center gap-1 xl:gap-1.5 rounded-[12px] px-2 xl:px-3.5 text-[11px] xl:text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#B83208] text-white'
                  : 'text-[#360B19] dark:text-[#FFF9F0] hover:bg-[#FCE1D6] hover:text-[#B83208] dark:hover:bg-white/10'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="xl:hidden">{shortLabel}</span>
              <span className="hidden xl:inline">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right Status & Preferences */}
      <div className="flex items-center gap-1.5 xl:gap-2 shrink-0">
        {canInstallApp && onInstallApp && (
          <button
            type="button"
            onClick={onInstallApp}
            aria-label="Install Sanchari Yatra"
            className="inline-flex h-10 items-center gap-1.5 rounded-[12px] border border-[#B83208]/35 bg-[#FFFAF3] px-2.5 text-xs font-bold text-[#B83208] hover:bg-[#FCE1D6]"
          >
            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden xl:inline">Install Sanchari Yatra</span>
          </button>
        )}

        <FeedStatusBadge
          state={connectionState}
          language={language}
          liveCount={liveCount}
          feedStatus={feedStatus}
          frontendErrorKind={frontendErrorKind}
          nextReconnectInSec={nextReconnectInSec}
          onRetry={onRetryFeed}
          compact
        />

        <button
          type="button"
          onClick={onToggleLanguage}
          aria-label="Switch language"
          className="inline-flex h-10 items-center gap-1 rounded-[12px] border border-[#E9DAC8] bg-[#FFFAF3] px-2 xl:px-3 text-xs font-semibold text-[#360B19] hover:border-[#B83208] hover:text-[#B83208] dark:border-bv-border dark:bg-bv-bg dark:text-bv-text"
        >
          <Languages className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t(language, 'switchLanguage')}</span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? t(language, 'switchToLight') : t(language, 'switchToDark')}
          title={theme === 'dark' ? t(language, 'switchToLight') : t(language, 'switchToDark')}
          className="flex h-10 w-10 items-center justify-center rounded-[12px] border border-[#E9DAC8] bg-[#FFFAF3] text-[#360B19] hover:border-[#B83208] dark:border-bv-border dark:bg-bv-bg dark:text-bv-text"
        >
          {theme === 'dark' ? (
            <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
          ) : (
            <Moon className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>
    </header>
  );
}
