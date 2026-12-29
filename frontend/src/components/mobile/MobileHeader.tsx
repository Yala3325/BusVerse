import { Bookmark, Compass, Home, Languages, Menu, Navigation, Radio, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { MobilePageKind } from '@/hooks/useMobileRouter';
import type { Language } from '@/types/transit';
import { t } from '@/utils/i18n';

interface MobileHeaderProps {
  language: Language;
  activePage: MobilePageKind;
  savedCount: number;
  onNavigate: (to: string) => void;
  onToggleLanguage: () => void;
}

/**
 * Common mobile website header matching the approved specification:
 * Full-width #031B2B navy bar (56px), BusVerse logo on left (white bus inside cyan pin + white orbital road,
 * "Bus" in white, "Verse" in cyan), and white hamburger menu icon on right.
 */
export function MobileHeader({
  language,
  activePage,
  savedCount,
  onNavigate,
  onToggleLanguage,
}: MobileHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [activePage]);

  const navItems: Array<{ id: MobilePageKind; to: string; label: string; icon: typeof Home }> = [
    { id: 'home', to: '/', label: t(language, 'mobileNavHome'), icon: Home },
    { id: 'home', to: '/', label: t(language, 'navJourney'), icon: Navigation },
    { id: 'live', to: '/live', label: t(language, 'navRadar'), icon: Radio },
    { id: 'nearby', to: '/nearby', label: t(language, 'navNearby'), icon: Compass },
    {
      id: 'saved',
      to: '/saved',
      label: savedCount > 0 ? `${t(language, 'navSaved')} (${savedCount})` : t(language, 'navSaved'),
      icon: Bookmark,
    },
  ];

  return (
    <>
      <header className="sticky top-0 z-40 flex h-14 w-full shrink-0 items-center justify-between bg-[#031B2B] px-4 text-white shadow-sm">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          aria-label="BusVerse Home"
          className="flex min-h-[44px] items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00BCD4] rounded-lg"
        >
          {/* BusVerse mark: white bus inside cyan location pin + white orbital road */}
          <svg
            width="34"
            height="34"
            viewBox="0 0 128 128"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <path
              d="M18 76C12 52 36 28 70 24C98 20 116 38 108 62C102 80 78 96 44 98"
              stroke="#FFFFFF"
              strokeWidth="5.5"
              strokeLinecap="round"
            />
            <path
              d="M28 86C38 97 60 105 84 96"
              stroke="#FFFFFF"
              strokeOpacity="0.7"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray="6 6"
            />
            <path
              d="M64 16C43 16 28 31 28 50C28 73 56 101 62 108C63.1 109.2 64.9 109.2 66 108C72 101 100 73 100 50C100 31 85 16 64 16Z"
              fill="#00BCD4"
            />
            <rect x="44" y="34" width="40" height="36" rx="8" fill="#FFFFFF" />
            <rect x="49" y="40" width="30" height="13" rx="3" fill="#031B2B" />
            <circle cx="52" cy="61" r="3" fill="#0645E8" />
            <circle cx="76" cy="61" r="3" fill="#0645E8" />
            <rect x="57" y="59.5" width="14" height="3" rx="1.5" fill="#00BCD4" />
            <path d="M50 70v4M78 70v4" stroke="#FFFFFF" strokeWidth="3.5" strokeLinecap="round" />
          </svg>

          <span className="text-[19px] font-bold tracking-tight leading-none">
            {language === 'te' ? (
              <>
                <span className="text-white">బస్</span>
                <span className="text-[#00BCD4]">వర్స్</span>
              </>
            ) : (
              <>
                <span className="text-white">Bus</span>
                <span className="text-[#00BCD4]">Verse</span>
              </>
            )}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-expanded={menuOpen}
          aria-label="Open menu"
          className="flex h-11 w-11 items-center justify-center rounded-lg text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00BCD4]"
        >
          {menuOpen ? (
            <X className="h-6 w-6 text-white" aria-hidden="true" />
          ) : (
            <Menu className="h-6 w-6 text-white" aria-hidden="true" />
          )}
        </button>
      </header>

      {menuOpen && (
        <div
          className="fixed inset-0 top-14 z-50 flex flex-col bg-black/45"
          onClick={() => setMenuOpen(false)}
        >
          <nav
            aria-label="Mobile navigation menu"
            onClick={(e) => e.stopPropagation()}
            className="w-full border-b border-[#CBD5E1] bg-white px-4 py-3 shadow-xl space-y-1"
          >
            {navItems.map(({ to, label, icon: Icon }, idx) => {
              const isActive =
                (idx === 0 && activePage === 'home') ||
                (to === '/live' && activePage === 'live') ||
                (to === '/nearby' && activePage === 'nearby') ||
                (to === '/saved' && activePage === 'saved');

              return (
                <button
                  key={`${label}-${idx}`}
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigate(to);
                  }}
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-[10px] px-3 text-sm font-semibold transition-colors ${
                    isActive
                      ? 'bg-[#DBEAFE] text-[#0645E8]'
                      : 'text-[#0B1534] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0 text-[#0645E8]" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}

            <div className="my-2 border-t border-[#CBD5E1] pt-2">
              <button
                type="button"
                onClick={() => {
                  onToggleLanguage();
                  setMenuOpen(false);
                }}
                className="flex min-h-[44px] w-full items-center justify-between rounded-[10px] bg-[#F8FAFC] px-3 text-sm font-semibold text-[#0B1534] border border-[#CBD5E1]"
              >
                <span className="flex items-center gap-3">
                  <Languages className="h-4 w-4 text-[#0645E8]" aria-hidden="true" />
                  <span>{language === 'te' ? 'భాషా సెట్టింగ్‌లు' : 'Language Settings'}</span>
                </span>
                <span className="rounded-md bg-[#DBEAFE] px-2 py-0.5 text-xs font-bold text-[#0645E8]">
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
