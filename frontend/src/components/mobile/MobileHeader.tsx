import {
  Bookmark,
  Compass,
  History,
  Home,
  Info,
  Menu,
  Radio,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { BrandLogo } from '@/components/BrandLogo';
import type { MobilePageKind } from '@/hooks/useMobileRouter';
import type { Language } from '@/types/transit';

interface MobileHeaderProps {
  language: Language;
  activePage: MobilePageKind;
  savedCount: number;
  onNavigate: (to: string) => void;
  onToggleLanguage: () => void;
}

/**
 * Sticky 60px dark navy (#061D34) responsive header featuring the orbital-pin BusVerse logo
 * on the left and accessible hamburger drawer navigation on the right.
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
    { id: 'home', to: '/', label: language === 'te' ? 'హోమ్' : 'Home', icon: Home },
    { id: 'home', to: '/', label: language === 'te' ? 'బస్సులు వెతకండి' : 'Find Buses', icon: Search },
    { id: 'live', to: '/live', label: language === 'te' ? 'లైవ్ ట్రాకింగ్' : 'Live Tracking', icon: Radio },
    { id: 'nearby', to: '/nearby', label: language === 'te' ? 'సమీప స్టాప్‌లు' : 'Nearby Stops', icon: Compass },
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
      id: 'recent',
      to: '/recent',
      label: language === 'te' ? 'ఇటీవలి శోధనలు' : 'Recent Searches',
      icon: History,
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
      label: language === 'te' ? 'బస్‌వర్స్ గురించి' : 'About BusVerse',
      icon: Info,
    },
  ];

  return (
    <>
      <header className="sticky top-0 z-40 flex h-[60px] w-full shrink-0 items-center justify-between bg-[#061D34] px-4 text-white shadow-sm">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          aria-label="BusVerse Home"
          className="flex min-h-[44px] items-center text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C6D7] rounded-lg"
        >
          <BrandLogo language={language} compact onDarkHeader />
        </button>

        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-expanded={menuOpen}
          aria-label="Open menu"
          className="flex h-11 w-11 items-center justify-center rounded-lg text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C6D7]"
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
          className="fixed inset-0 top-[60px] z-50 flex flex-col bg-black/45"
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
                      ? 'bg-[#0952D9]/10 text-[#0952D9]'
                      : 'text-bv-text hover:bg-bv-bg'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0 text-[#0952D9]" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}

            <div className="pt-2 border-t border-bv-border">
              <button
                type="button"
                onClick={() => {
                  onToggleLanguage();
                  setMenuOpen(false);
                }}
                className="flex min-h-[44px] w-full items-center justify-between rounded-[12px] border border-bv-border bg-bv-bg px-3 text-sm font-semibold text-bv-text"
              >
                <span>{language === 'te' ? 'భాష మార్చండి' : 'Switch Language'}</span>
                <span className="rounded-md bg-[#0952D9]/10 px-2.5 py-1 text-xs font-bold text-[#0952D9]">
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
