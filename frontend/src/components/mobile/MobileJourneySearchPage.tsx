import { ArrowUpDown, Bus, Calendar, ChevronDown, ChevronRight, Map as MapIcon, MapPin, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { getAsiaKolkataTodayIso } from '@/hooks/useMobileRouter';
import { searchStops } from '@/services/journeyApi';
import type { Language, StopSummary } from '@/types/transit';
import { t } from '@/utils/i18n';

export interface MobileSearchDraft {
  fromQuery: string;
  toQuery: string;
  fromStop: StopSummary | null;
  toStop: StopSummary | null;
  journeyDate: string;
}

interface MobileJourneySearchPageProps {
  language: Language;
  draft: MobileSearchDraft;
  onUpdateDraft: (next: MobileSearchDraft) => void;
  onSubmitSearch: (resolved: MobileSearchDraft) => void;
  onOpenLiveMap: () => void;
  onOpenNearbyStops: () => void;
}

function formatJourneyDateDisplay(isoDate: string, todayIso: string, language: Language): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const formatted = new Intl.DateTimeFormat(language === 'te' ? 'te-IN' : 'en-IN', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(dt);
  if (isoDate === todayIso) {
    return language === 'te' ? `ఈరోజు, ${formatted}` : `Today, ${formatted}`;
  }
  return formatted;
}

/**
 * Mobile Page 1 — Journey Search (/):
 * Lightweight, map-free mobile homepage with centered headline, 3 stacked input cards,
 * right-aligned square Swap button, full-width 48px #0645E8 CTA, and 2 equal-width shortcut cards.
 */
export function MobileJourneySearchPage({
  language,
  draft,
  onUpdateDraft,
  onSubmitSearch,
  onOpenLiveMap,
  onOpenNearbyStops,
}: MobileJourneySearchPageProps) {
  const todayIso = getAsiaKolkataTodayIso();
  const [fromOptions, setFromOptions] = useState<StopSummary[]>([]);
  const [toOptions, setToOptions] = useState<StopSummary[]>([]);
  const [fromFocused, setFromFocused] = useState(false);
  const [toFocused, setToFocused] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!fromFocused || draft.fromQuery.trim().length < 2 || draft.fromStop?.stopName === draft.fromQuery) {
      setFromOptions([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const list = await searchStops(draft.fromQuery);
        if (active) setFromOptions(list);
      } catch {
        if (active) setFromOptions([]);
      }
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [draft.fromQuery, draft.fromStop?.stopName, fromFocused]);

  useEffect(() => {
    if (!toFocused || draft.toQuery.trim().length < 2 || draft.toStop?.stopName === draft.toQuery) {
      setToOptions([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const list = await searchStops(draft.toQuery);
        if (active) setToOptions(list);
      } catch {
        if (active) setToOptions([]);
      }
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [draft.toQuery, draft.toStop?.stopName, toFocused]);

  const handleFindBuses = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanFrom = draft.fromQuery.trim();
    const cleanTo = draft.toQuery.trim();
    if (!cleanFrom || !cleanTo || submitting) return;

    setSubmitting(true);
    setFromFocused(false);
    setToFocused(false);
    setFromOptions([]);
    setToOptions([]);

    try {
      let fromStop = draft.fromStop;
      let toStop = draft.toStop;

      if (!fromStop) {
        const matches = await searchStops(cleanFrom).catch(() => []);
        if (matches.length > 0) fromStop = matches[0];
      }
      if (!toStop) {
        const matches = await searchStops(cleanTo).catch(() => []);
        if (matches.length > 0) toStop = matches[0];
      }

      const resolved: MobileSearchDraft = {
        fromQuery: fromStop?.stopName ?? cleanFrom,
        toQuery: toStop?.stopName ?? cleanTo,
        fromStop,
        toStop,
        journeyDate: draft.journeyDate || todayIso,
      };
      onUpdateDraft(resolved);
      onSubmitSearch(resolved);
    } finally {
      setSubmitting(false);
    }
  };

  const canSearch = Boolean(draft.fromQuery.trim() && draft.toQuery.trim());

  return (
    <div className="min-h-[calc(100dvh-56px)] bg-[#F8FAFC] px-4 pt-6 pb-8">
      <div className="mx-auto max-w-md space-y-5">
        {/* Centered Heading & Subtitle */}
        <div className="text-center space-y-1.5 pt-1">
          <h1 className="text-[24px] font-bold tracking-tight text-[#0B1534]">
            {language === 'te' ? 'మీ బస్సును కనుగొనండి' : 'Find your bus'}
          </h1>
          <p className="text-[13px] leading-relaxed text-[#475569]">
            {language === 'te'
              ? 'ఆంధ్రప్రదేశ్ అంతటా APSRTC బస్సులను ట్రాక్ చేయండి మరియు మీ ప్రయాణాన్ని ప్లాన్ చేయండి'
              : 'Track APSRTC buses and plan your journey across Andhra Pradesh'}
          </p>
        </div>

        {/* Vertically Stacked Search Form */}
        <form onSubmit={(e) => void handleFindBuses(e)} className="space-y-3">
          <div className="relative space-y-3">
            {/* Input 1: From */}
            <div className="relative rounded-[12px] border border-[#CBD5E1] bg-white px-3.5 py-2.5 shadow-sm focus-within:border-[#0645E8] focus-within:ring-2 focus-within:ring-[#0645E8]/15">
              <div className="flex items-center gap-3">
                <MapPin className="h-5 w-5 shrink-0 text-[#0645E8]" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <label
                    htmlFor="mob-from-input"
                    className="block text-[11px] font-medium text-[#475569]"
                  >
                    {t(language, 'fromStopLabel')}
                  </label>
                  <input
                    id="mob-from-input"
                    type="text"
                    autoComplete="off"
                    value={draft.fromQuery}
                    onFocus={() => setFromFocused(true)}
                    onChange={(e) => {
                      setFromFocused(true);
                      onUpdateDraft({
                        ...draft,
                        fromQuery: e.target.value,
                        fromStop: null,
                      });
                    }}
                    placeholder={language === 'te' ? 'ప్రారంభం (ఉదా. కడప)' : 'Enter origin (e.g. Kadapa)'}
                    className="mt-0.5 w-full bg-transparent text-[15px] font-bold text-[#0B1534] placeholder:font-normal placeholder:text-[#94A3B8] focus:outline-none"
                  />
                </div>
              </div>

              {fromOptions.length > 0 && (
                <ul className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-52 overflow-y-auto divide-y divide-[#CBD5E1]/60 rounded-[12px] border border-[#CBD5E1] bg-white shadow-lg">
                  {fromOptions.map((stop) => (
                    <li key={stop.stopId}>
                      <button
                        type="button"
                        onClick={() => {
                          setFromFocused(false);
                          setFromOptions([]);
                          onUpdateDraft({
                            ...draft,
                            fromQuery: stop.stopName,
                            fromStop: stop,
                          });
                        }}
                        className="flex min-h-[44px] w-full items-center justify-between px-3.5 py-2 text-left text-sm hover:bg-[#F8FAFC]"
                      >
                        <span className="font-semibold text-[#0B1534]">{stop.stopName}</span>
                        <span className="text-[11px] text-[#475569]">{t(language, 'busStopLabel')}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Right-aligned Square Swap Button between From and To */}
            <div className="pointer-events-none absolute right-3.5 top-[50%] z-20 -translate-y-1/2" style={{ marginTop: '-2px' }}>
              <button
                type="button"
                aria-label={t(language, 'swapStops')}
                onClick={() => {
                  setFromFocused(false);
                  setToFocused(false);
                  setFromOptions([]);
                  setToOptions([]);
                  onUpdateDraft({
                    ...draft,
                    fromQuery: draft.toQuery,
                    toQuery: draft.fromQuery,
                    fromStop: draft.toStop,
                    toStop: draft.fromStop,
                  });
                }}
                className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-[10px] border border-[#CBD5E1] bg-white text-[#0645E8] shadow-sm active:scale-95"
              >
                <ArrowUpDown className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Input 2: To */}
            <div className="relative rounded-[12px] border border-[#CBD5E1] bg-white px-3.5 py-2.5 shadow-sm focus-within:border-[#0645E8] focus-within:ring-2 focus-within:ring-[#0645E8]/15">
              <div className="flex items-center gap-3 pr-10">
                <MapPin className="h-5 w-5 shrink-0 text-[#0645E8]" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <label
                    htmlFor="mob-to-input"
                    className="block text-[11px] font-medium text-[#475569]"
                  >
                    {t(language, 'toStopLabel')}
                  </label>
                  <input
                    id="mob-to-input"
                    type="text"
                    autoComplete="off"
                    value={draft.toQuery}
                    onFocus={() => setToFocused(true)}
                    onChange={(e) => {
                      setToFocused(true);
                      onUpdateDraft({
                        ...draft,
                        toQuery: e.target.value,
                        toStop: null,
                      });
                    }}
                    placeholder={
                      language === 'te' ? 'గమ్యం (ఉదా. కళ్యాణదుర్గం)' : 'Enter destination (e.g. Kalyandurgam)'
                    }
                    className="mt-0.5 w-full bg-transparent text-[15px] font-bold text-[#0B1534] placeholder:font-normal placeholder:text-[#94A3B8] focus:outline-none"
                  />
                </div>
              </div>

              {toOptions.length > 0 && (
                <ul className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-52 overflow-y-auto divide-y divide-[#CBD5E1]/60 rounded-[12px] border border-[#CBD5E1] bg-white shadow-lg">
                  {toOptions.map((stop) => (
                    <li key={stop.stopId}>
                      <button
                        type="button"
                        onClick={() => {
                          setToFocused(false);
                          setToOptions([]);
                          onUpdateDraft({
                            ...draft,
                            toQuery: stop.stopName,
                            toStop: stop,
                          });
                        }}
                        className="flex min-h-[44px] w-full items-center justify-between px-3.5 py-2 text-left text-sm hover:bg-[#F8FAFC]"
                      >
                        <span className="font-semibold text-[#0B1534]">{stop.stopName}</span>
                        <span className="text-[11px] text-[#475569]">{t(language, 'busStopLabel')}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Input 3: Journey date (Asia/Kolkata default) */}
          <div className="relative rounded-[12px] border border-[#CBD5E1] bg-white px-3.5 py-2.5 shadow-sm focus-within:border-[#0645E8]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Calendar className="h-5 w-5 shrink-0 text-[#0645E8]" aria-hidden="true" />
                <div className="min-w-0">
                  <span className="block text-[11px] font-medium text-[#475569]">
                    {t(language, 'journeyDateLabel')}
                  </span>
                  <span className="block truncate text-[15px] font-bold text-[#0B1534]">
                    {formatJourneyDateDisplay(draft.journeyDate || todayIso, todayIso, language)}
                  </span>
                </div>
              </div>
              <ChevronDown className="h-5 w-5 shrink-0 text-[#475569]" aria-hidden="true" />
            </div>

            <input
              ref={dateInputRef}
              id="mob-journey-date"
              aria-label={t(language, 'journeyDateLabel')}
              type="date"
              value={draft.journeyDate || todayIso}
              min={todayIso}
              onChange={(e) =>
                onUpdateDraft({
                  ...draft,
                  journeyDate: e.target.value || todayIso,
                })
              }
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </div>

          {/* Primary Royal Blue Button (48px height, 10px radius) */}
          <button
            type="submit"
            disabled={!canSearch || submitting}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-[10px] bg-[#0645E8] text-[15px] font-bold text-white shadow-sm transition-opacity hover:opacity-95 disabled:opacity-50"
          >
            <Search className="h-4 w-4 text-white" aria-hidden="true" />
            <span>{submitting ? t(language, 'loadingText') : t(language, 'findJourneys')}</span>
          </button>
        </form>

        {/* Two Equal-Width Shortcut Cards Below Button */}
        <div className="grid grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            onClick={onOpenLiveMap}
            className="flex min-h-[84px] items-center justify-between gap-2 rounded-[12px] border border-[#CBD5E1] bg-white p-3.5 text-left shadow-sm active:bg-[#F8FAFC]"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#DBEAFE] text-[#0645E8]">
                <MapIcon className="h-4 w-4" aria-hidden="true" />
              </div>
              <p className="truncate text-[13px] font-bold text-[#0B1534]">
                {language === 'te' ? 'లైవ్ మ్యాప్' : 'Live map'}
              </p>
              <p className="truncate text-[11px] text-[#475569]">
                {language === 'te' ? 'బస్సులను చూడండి' : 'Track buses now'}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#475569]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenNearbyStops}
            className="flex min-h-[84px] items-center justify-between gap-2 rounded-[12px] border border-[#CBD5E1] bg-white p-3.5 text-left shadow-sm active:bg-[#F8FAFC]"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#DBEAFE] text-[#0645E8]">
                <Bus className="h-4 w-4" aria-hidden="true" />
              </div>
              <p className="truncate text-[13px] font-bold text-[#0B1534]">
                {language === 'te' ? 'సమీప స్టాప్‌లు' : 'Nearby stops'}
              </p>
              <p className="truncate text-[11px] text-[#475569]">
                {language === 'te' ? 'APSRTC స్టాప్‌లు' : 'Find APSRTC stops'}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#475569]" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
