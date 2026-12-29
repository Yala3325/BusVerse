import type { BusCategory, Language } from '@/types/transit';
import { getCategoryLabel, t } from '@/utils/i18n';
import type { FreshnessFilter } from '@/utils/vehicleFilters';

const MOBILE_CATEGORIES: BusCategory[] = [
  'express',
  'pallevelugu',
  'super_luxury',
  'ultra_deluxe',
  'indra',
  'garuda',
  'amaravathi',
  'electric',
];

interface MobileFilterStripProps {
  language: Language;
  selectedCategories: BusCategory[];
  freshnessFilter: FreshnessFilter;
  onToggleCategory: (category: BusCategory) => void;
  onChangeFreshness: (next: FreshnessFilter) => void;
  onClearCategories: () => void;
}

/**
 * Compact horizontal touch-friendly filter pills overlaid cleanly on mobile viewports.
 */
export function MobileFilterStrip({
  language,
  selectedCategories,
  freshnessFilter,
  onToggleCategory,
  onChangeFreshness,
  onClearCategories,
}: MobileFilterStripProps) {
  return (
    <div
      aria-label={t(language, 'categoriesTitle')}
      className="lg:hidden flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5"
    >
      <button
        type="button"
        onClick={onClearCategories}
        aria-pressed={selectedCategories.length === 0}
        className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold shadow-sm transition-colors ${
          selectedCategories.length === 0
            ? 'border-[#0645E8] bg-[#0645E8] text-white'
            : 'border-bv-border bg-bv-surface text-bv-text'
        }`}
      >
        {t(language, 'allCategories')}
      </button>

      <button
        type="button"
        onClick={() => onChangeFreshness(freshnessFilter === 'fresh' ? 'all' : 'fresh')}
        aria-pressed={freshnessFilter === 'fresh'}
        className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold shadow-sm transition-colors ${
          freshnessFilter === 'fresh'
            ? 'border-[#0645E8] bg-[#0645E8] text-white'
            : 'border-bv-border bg-bv-surface text-bv-muted'
        }`}
      >
        {t(language, 'freshLabel')}
      </button>

      {MOBILE_CATEGORIES.map((category) => {
        const active = selectedCategories.includes(category);
        return (
          <button
            key={category}
            type="button"
            onClick={() => onToggleCategory(category)}
            aria-pressed={active}
            className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold shadow-sm transition-colors ${
              active
                ? 'border-[#0645E8] bg-[#0645E8] text-white'
                : 'border-bv-border bg-bv-surface text-bv-text'
            }`}
          >
            {getCategoryLabel(language, category)}
          </button>
        );
      })}
    </div>
  );
}
