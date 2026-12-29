import { Bookmark, Compass, Home, Radio } from 'lucide-react';
import type { Language, NavTab } from '@/types/transit';
import { t } from '@/utils/i18n';

interface MobileBottomNavProps {
  language: Language;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
}

/**
 * Mobile bottom navigation (360px+): Home (Journey Finder), Live (Radar), Nearby, and Saved.
 */
export function MobileBottomNav({ language, activeTab, onSelectTab }: MobileBottomNavProps) {
  const tabs: Array<{ id: NavTab; label: string; icon: typeof Home }> = [
    { id: 'journey', label: t(language, 'mobileNavHome'), icon: Home },
    { id: 'radar', label: t(language, 'mobileNavLive'), icon: Radio },
    { id: 'nearby', label: t(language, 'mobileNavNearby'), icon: Compass },
    { id: 'saved', label: t(language, 'mobileNavSaved'), icon: Bookmark },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="lg:hidden fixed inset-x-0 bottom-0 z-40 grid h-14 grid-cols-4 border-t border-bv-border bg-bv-surface"
    >
      {tabs.map(({ id, label, icon: Icon }) => {
        const isActive = activeTab === id || (id === 'radar' && activeTab === 'explorer');
        return (
          <button
            key={id}
            type="button"
            onClick={() => onSelectTab(id)}
            aria-current={isActive ? 'page' : undefined}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-semibold transition-colors ${
              isActive ? 'text-[#0645E8] dark:text-[#00B8CF]' : 'text-bv-muted hover:text-bv-text'
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            <span className="max-w-full truncate">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
