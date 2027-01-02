import {
  Bookmark,
  Compass,
  Download,
  History,
  Home,
  Info,
  Languages,
  Menu,
  Radio,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { BrandLogo } from '@/components/BrandLogo';
import type { MobilePageKind } from '@/hooks/useMobileRouter';
import type { Language, ThemeMode } from '@/types/transit';

interface MobileHeaderProps {
  language: Language;
  theme?: ThemeMode;
  activePage: MobilePageKind;
  savedCount: number;
  showInstallOption?: boolean;
  onInstallApp?: () => void;
  onNavigate: (to: string) => void;
  onToggleLanguage: () => void;
}

/**
 * Clean white responsive Sanchari Yatra navigation header (62px) with subtle bottom border,
 * Sanchari Yatra logo (38px icon + 22px wordmark) on the left and hamburger drawer on the right.
 */
export function MobileHeader({
  language,
  theme = 'light',
  activePage,
  savedCount,
  showInstallOption = false,
  onInstallApp,
  onNavigate,
  onToggleLanguage,
}: MobileHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [activePage]);

  const navItems: Array<{ id: MobilePageKind; to: string; label: string; icon: typeof Home }> = [
    { id: 'home', to: '/', label: language === 'te' ? 'హోమ్' : 'Home', icon: Home },
    { id: 'home', to: '/', label: language === 'te' ? 'బస్సులను వెతకండి' : 'Find Buses', icon: Search },
    { id: 'live', to: '/live', label: language === 'te' ? 'లైవ్ ట్రాక్' : 'Track Live', icon: Radio },
    { id: 'nearby', to: '/nearby', label: language === 'te' ? 'సమీప బస్ స్టాప్‌లు' : 'Nearby Stops', icon: Compass },
    {
      id: 'recent',
      to: '/recent',
      label: language === 'te' ? 'ఇటీవలి ప్రయాణాలు' : 'Recent Journeys',
      icon: History,
    },
    {
      id: 'saved',
      to: '/saved',
      label:
        savedCount > 0
          ? `${language === 'te' ? 'సేవ్ చేసిన బస్సులు' : 'Saved Buses'} (${savedCount})`
          : language === 'te'
            ? 'సేవ్ చేసిన బస్సులు'
            : 'Saved Buses',
      icon: Bookmark,
    },
    {
      id: 'settings',
      to: '/settings',
      label: language === 'te' ? 'సెట్టింగ్‌లు' : 'Settings',
      icon: Settings,
    },
    {
      id: 'about',
      to: '/about',
      label: language === 'te' ? 'సంచారి యాత్ర గురించి' : 'About Sanchari Yatra',
      icon: Info,
    },
  ];

  return (
    <>
      <header className="sanchari-mobile-header sticky top-0 z-40 flex w-full shrink-0 items-center justify-between gap-1.5 border-b border-[#E9DAC8] bg-[#FFF9F0] text-[#41091B] shadow-sm dark:border-bv-border dark:bg-bv-surface dark:text-bv-text">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          aria-label="Sanchari Yatra Home"
          className="sanchari-header-brand min-h-[44px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B83208] rounded-lg"
        >
          <BrandLogo language={language} theme={theme} compact />
        </button>

        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={onToggleLanguage}
            aria-label="Switch language"
            className="inline-flex h-10 sm:h-11 items-center gap-1 rounded-[12px] border border-[#E9DAC8] bg-[#FFFAF3] px-2 sm:px-2.5 text-[11px] sm:text-xs font-bold text-[#B83208] hover:border-[#B83208] dark:border-bv-border dark:bg-bv-bg dark:text-[#F4A261]"
          >
            <Languages className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{language === 'en' ? 'తెలుగు' : 'EN'}</span>
          </button>

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-label="Open menu"
            className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-[12px] text-[#41091B] hover:bg-[#FCE1D6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B83208] dark:text-[#FFF9F0] dark:hover:bg-white/10"
          >
            {menuOpen ? (
              <X className="h-6 w-6" aria-hidden="true" />
            ) : (
              <Menu className="h-6 w-6" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      {menuOpen && (
        <div
          className="fixed inset-0 top-[56px] min-[360px]:top-[60px] min-[390px]:top-[64px] min-[431px]:top-[66px] md:top-[68px] z-50 flex flex-col bg-black/40"
          onClick={() => setMenuOpen(false)}
        >
          <nav
            aria-label="Mobile navigation menu"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[calc(100dvh-60px)] w-full overflow-y-auto border-b border-bv-border bg-bv-surface px-4 py-3 shadow-xl space-y-1"
          >
            {navItems.map(({ id, to, label, icon: Icon }, idx) => {
              const isActive =
                idx === 0
                  ? activePage === 'home'
                  : idx === 1
                    ? activePage === 'results'
                    : id === activePage;

              return (
                <button
                  key={`${label}-${idx}`}
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigate(to);
                  }}
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-[12px] px-3 text-[15px] font-semibold transition-colors ${
                    isActive
                      ? 'bg-[#FCE1D6] text-[#B83208]'
                      : 'text-bv-text hover:bg-bv-bg'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0 text-[#B83208]" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}

            <div className="pt-2 border-t border-bv-border space-y-2">
              {showInstallOption && onInstallApp && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onInstallApp();
                  }}
                  className="flex min-h-[44px] w-full items-center gap-3 rounded-[12px] border border-[#B83208]/30 bg-[#FFF9F0] px-3 text-[15px] font-bold text-[#B83208] hover:bg-[#FCE1D6]"
                >
                  <Download className="h-4 w-4 shrink-0 text-[#B83208]" aria-hidden="true" />
                  <span>
                    {language === 'te' ? 'సంచారి యాత్ర యాప్ ఇన్‌స్టాల్' : 'Install Sanchari Yatra'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onToggleLanguage();
                  setMenuOpen(false);
                }}
                className="flex min-h-[44px] w-full items-center justify-between rounded-[12px] border border-bv-border bg-bv-bg px-3 text-sm font-semibold text-bv-text"
              >
                <span>{language === 'te' ? 'భాష (Language)' : 'Language'}</span>
                <span className="rounded-md bg-[#FCE1D6] px-2.5 py-1 text-xs font-bold text-[#B83208]">
                  {language === 'en' ? 'English → తెలుగు' : 'తెలుగు → English'}
                </span>
              </button>
            </div>
          </nav>
        </div>
      )}
    </>
  );
}
