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
 * Compact top navigation bar featuring the new BusVerse orbital-pin logo,
 * 5 desktop views (Journey Finder default), live GPS pill, EN/TE switcher, and Light/Dark toggle.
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
    <header className="sticky top-0 z-40 flex h-[60px] shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#061D34] px-4 sm:px-6 text-white">
      <button
        type="button"
        onClick={() => onSelectTab('journey')}
        className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C6D7] rounded-lg"
      >
        <BrandLogo language={language} theme={theme} onDarkHeader />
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
              className={`inline-flex h-10 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#0952D9] text-white'
                  : 'text-slate-200 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right Status & Preferences */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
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
          className="inline-flex h-9 items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2.5 text-[11px] font-semibold text-white hover:border-[#00C6D7]"
        >
          <Languages className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t(language, 'switchLanguage')}</span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? t(language, 'switchToLight') : t(language, 'switchToDark')}
          title={theme === 'dark' ? t(language, 'switchToLight') : t(language, 'switchToDark')}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white hover:border-[#00C6D7]"
        >
          {theme === 'dark' ? (
            <Sun className="h-4 w-4 text-amber-300" aria-hidden="true" />
          ) : (
            <Moon className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>
    </header>
  );
}
