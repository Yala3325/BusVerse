import { Bookmark, Compass, Languages, Moon, Navigation, Radio, Route, Sun } from 'lucide-react';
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
  onSelectTab,
  onToggleLanguage,
  onToggleTheme,
}: TopNavbarProps) {
  const navItems: Array<{ id: NavTab; label: string; icon: typeof Navigation }> = [
    { id: 'journey', label: t(language, 'navJourney'), icon: Navigation },
    { id: 'radar', label: t(language, 'navRadar'), icon: Radio },
    { id: 'explorer', label: t(language, 'navExplorer'), icon: Route },
    { id: 'nearby', label: t(language, 'navNearby'), icon: Compass },
    {
      id: 'saved',
      label: savedCount > 0 ? `${t(language, 'navSaved')} (${savedCount})` : t(language, 'navSaved'),
      icon: Bookmark,
    },
  ];

  return (
    <header className="sticky top-0 z-40 flex h-16 shrink-0 items-center justify-between gap-2 border-b border-bv-border bg-bv-surface px-4 sm:px-6 text-bv-text">
      <button
        type="button"
        onClick={() => onSelectTab('journey')}
        className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0045EE] rounded-lg"
      >
        <BrandLogo language={language} theme={theme} />
      </button>

      {/* Desktop Navigation Tabs */}
      <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-1">
        {navItems.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={active ? 'page' : undefined}
              className={`inline-flex h-11 items-center gap-1.5 rounded-[12px] px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#0045EE] text-white'
                  : 'text-[#253858] dark:text-slate-200 hover:bg-[#EAF3FF] hover:text-[#0045EE] dark:hover:bg-white/10'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right Status & Preferences */}
      <div className="flex items-center gap-2 shrink-0">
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
          className="inline-flex h-10 items-center gap-1 rounded-[12px] border border-bv-border bg-bv-bg px-3 text-xs font-semibold text-bv-text hover:border-[#0045EE] hover:text-[#0045EE]"
        >
          <Languages className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t(language, 'switchLanguage')}</span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? t(language, 'switchToLight') : t(language, 'switchToDark')}
          title={theme === 'dark' ? t(language, 'switchToLight') : t(language, 'switchToDark')}
          className="flex h-10 w-10 items-center justify-center rounded-[12px] border border-bv-border bg-bv-bg text-bv-text hover:border-[#0045EE]"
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
