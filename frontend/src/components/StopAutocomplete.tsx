import { Clock, Loader2, MapPin, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { Language, StopSummary } from '@/types/transit';
import type { EnrichedStopOption } from '@/utils/stopAutocomplete';
import { t } from '@/utils/i18n';

interface StopAutocompleteProps {
  id: string;
  label?: string;
  language: Language;
  value: string;
  placeholder: string;
  options: EnrichedStopOption[];
  recentStops?: StopSummary[];
  isLoading?: boolean;
  isOpen: boolean;
  onFocusOpen: () => void;
  onBlurClose: () => void;
  onChangeValue: (val: string) => void;
  onClear?: () => void;
  onSelectStop: (stop: EnrichedStopOption) => void;
  inputClassName?: string;
  compact?: boolean;
}

function highlightMatch(text: string, query: string) {
  const cleanQ = query.trim();
  if (!cleanQ) return text;
  const idx = text.toLowerCase().indexOf(cleanQ.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded bg-[#FCE1D6] px-0.5 text-[#3D0718]">
        {text.slice(idx, idx + cleanQ.length)}
      </mark>
      {text.slice(idx + cleanQ.length)}
    </>
  );
}

/**
 * Accessible ARIA combobox supporting character-1 APSRTC stop autocomplete,
 * keyboard ArrowUp/ArrowDown/Enter/Escape navigation, Telugu/alias labels, and 44px mobile targets.
 */
export function StopAutocomplete({
  id,
  language,
  value,
  placeholder,
  options,
  recentStops = [],
  isLoading = false,
  isOpen,
  onFocusOpen,
  onBlurClose,
  onChangeValue,
  onClear,
  onSelectStop,
  inputClassName,
  compact = false,
}: StopAutocompleteProps) {
  const listboxId = useId();
  const [activeIndex, setActiveIndex] = useState(-1);
  const closeTimerRef = useRef<number | null>(null);

  const showingRecents = isOpen && value.trim().length === 0 && recentStops.length > 0;
  const effectiveItems: EnrichedStopOption[] = showingRecents
    ? recentStops.slice(0, 6).map((s) => ({ ...s, isRecent: true }))
    : options;

  const showDropdown =
    isOpen &&
    (value.trim().length >= 1 || showingRecents);

  useEffect(() => {
    setActiveIndex(-1);
  }, [value, isOpen, options.length]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showDropdown || effectiveItems.length === 0) {
      if (e.key === 'Escape') onBlurClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % effectiveItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? effectiveItems.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0 && effectiveItems[activeIndex]) {
      e.preventDefault();
      onSelectStop(effectiveItems[activeIndex]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onBlurClose();
    }
  };

  return (
    <div className="relative">
      <div className="relative flex items-center">
        <input
          id={id}
          name={id}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={showDropdown}
          aria-controls={showDropdown ? listboxId : undefined}
          aria-activedescendant={
            showDropdown && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined
          }
          aria-label={placeholder}
          value={value}
          placeholder={placeholder}
          onFocus={() => {
            if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
            onFocusOpen();
          }}
          onBlur={() => {
            closeTimerRef.current = window.setTimeout(() => {
              onBlurClose();
            }, 190);
          }}
          onChange={(e) => onChangeValue(e.target.value)}
          onKeyDown={handleKeyDown}
          className={
            inputClassName ||
            'h-10 w-full rounded-lg border border-bv-border bg-bv-bg pl-3 pr-8 text-xs sm:text-sm text-bv-text placeholder:text-bv-muted focus:border-[#B83208] focus:bg-bv-surface focus:outline-none'
          }
        />

        {value.length > 0 && (
          <button
            type="button"
            aria-label={`Clear ${placeholder}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (onClear) onClear();
              else onChangeValue('');
            }}
            className="absolute right-1.5 flex h-7 w-7 items-center justify-center rounded-full text-[#65564F] hover:bg-[#FCE1D6] hover:text-[#B83208]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {showDropdown && (
        <ul
          id={listboxId}
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-[60] max-h-64 overflow-y-auto divide-y divide-[#E9DAC8] rounded-[14px] border border-[#E9DAC8] bg-[#FFFAF3] shadow-xl"
        >
          {showingRecents && (
            <li className="bg-[#FFF8ED] px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[#65564F]">
              {language === 'te' ? 'ఇటీవలి స్టాప్‌లు' : 'Recent stops'}
            </li>
          )}

          {isLoading && effectiveItems.length === 0 ? (
            <li className="flex items-center gap-2 px-3.5 py-3 text-xs text-[#65564F]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B83208]" aria-hidden="true" />
              <span>{t(language, 'loadingText')}</span>
            </li>
          ) : effectiveItems.length === 0 ? (
            <li className="px-3.5 py-3 text-xs font-medium text-[#65564F]">
              {language === 'te'
                ? 'సరిపోయే బస్ స్టాప్‌లు లేవు'
                : 'No matching locations'}
            </li>
          ) : (
            effectiveItems.map((stop, idx) => {
              const active = idx === activeIndex;
              return (
                <li
                  key={`${stop.stopId}-${idx}`}
                  id={`${listboxId}-opt-${idx}`}
                  role="option"
                  aria-selected={active}
                >
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onSelectStop(stop);
                    }}
                    className={`flex min-h-[46px] w-full items-center justify-between gap-2 px-3.5 ${
                      compact ? 'py-2' : 'py-2.5'
                    } text-left transition-colors ${
                      active ? 'bg-[#FCE1D6]' : 'hover:bg-[#FCE1D6]/55'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {stop.isRecent ? (
                        <Clock className="h-4 w-4 shrink-0 text-[#65564F]" aria-hidden="true" />
                      ) : (
                        <MapPin className="h-4 w-4 shrink-0 text-[#B83208]" aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                        <span className="block truncate text-sm font-bold text-[#360B19]">
                          {highlightMatch(stop.stopName, value)}
                        </span>
                        {(stop.teluguName || stop.district) && (
                          <span className="block truncate text-[11px] font-medium text-[#65564F]">
                            {[stop.teluguName, stop.district].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </div>
                    </div>

                    <span className="shrink-0 rounded-md border border-[#E9DAC8] bg-[#FFF8ED] px-1.5 py-0.5 text-[10px] font-semibold text-[#65564F]">
                      {stop.stopType || t(language, 'busStopLabel')}
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
