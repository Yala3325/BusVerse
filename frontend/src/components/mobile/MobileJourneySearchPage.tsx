import {
  ArrowUpDown,
  Calendar,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Crosshair,
  Map as MapIcon,
  Search,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CountrysideHero } from '@/components/CountrysideHero';
import {
  getAsiaKolkataTodayIso,
  getAsiaKolkataTomorrowIso,
} from '@/hooks/useMobileRouter';
import { fetchNearbyStops, searchStops } from '@/services/journeyApi';
import type { Language, RecentJourneySearch, StopSummary } from '@/types/transit';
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
  recentJourneys: RecentJourneySearch[];
  recentStops: StopSummary[];
  onUpdateDraft: (next: MobileSearchDraft) => void;
  onSubmitSearch: (resolved: MobileSearchDraft) => void;
  onSelectRecentJourney: (entry: RecentJourneySearch) => void;
  onDeleteRecentJourney: (fromQuery: string, toQuery: string) => void;
  onOpenLiveMap: () => void;
  onOpenNearbyStops: () => void;
}

function formatJourneyDateDisplay(
  isoDate: string,
  todayIso: string,
  tomorrowIso: string,
  language: Language,
): string {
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
    return `${t(language, 'todayLabel')}, ${formatted}`;
  }
  if (isoDate === tomorrowIso) {
    return `${t(language, 'tomorrowLabel')}, ${formatted}`;
  }
  return formatted;
}

/**
 * ManaMitra Homepage (First Reference Screen):
 * Andhra Pradesh countryside hero ("Find your bus" / "మీ ప్రయాణానికి మా తోడు"),
 * overlapping floating white search card with Green/Blue dots + connecting vertical line + circular Swap,
 * IST Today/Tomorrow/Custom date selector, Quick Actions (Live map, Nearby stops), and Recent Searches.
 * Strictly ZERO map or tile downloads on "/".
 */
export function MobileJourneySearchPage({
  language,
  draft,
  recentJourneys,
  recentStops,
  onUpdateDraft,
  onSubmitSearch,
  onSelectRecentJourney,
  onDeleteRecentJourney,
  onOpenLiveMap,
  onOpenNearbyStops,
}: MobileJourneySearchPageProps) {
  const todayIso = getAsiaKolkataTodayIso();
  const tomorrowIso = getAsiaKolkataTomorrowIso();

  const [fromOptions, setFromOptions] = useState<StopSummary[]>([]);
  const [toOptions, setToOptions] = useState<StopSummary[]>([]);
  const [fromFocused, setFromFocused] = useState(false);
  const [toFocused, setToFocused] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [detectingOrigin, setDetectingOrigin] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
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

  const isSameOriginAndDest = (() => {
    const fId = draft.fromStop?.stopId;
    const tId = draft.toStop?.stopId;
    if (fId && tId && fId === tId) return true;
    const fq = draft.fromQuery.trim().toLowerCase();
    const tq = draft.toQuery.trim().toLowerCase();
    return fq.length > 0 && tq.length > 0 && fq === tq;
  })();

  const handleUseCurrentLocation = () => {
    if (!('geolocation' in navigator)) {
      setValidationError(t(language, 'geolocationUnsupported'));
      return;
    }
    setDetectingOrigin(true);
    setValidationError(null);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const nearby = await fetchNearbyStops(position.coords.latitude, position.coords.longitude, 15);
          if (nearby.length > 0) {
            const closest = nearby[0].stop;
            onUpdateDraft({
              ...draft,
              fromQuery: closest.stopName,
              fromStop: closest,
            });
            setFromFocused(false);
            setFromOptions([]);
          } else {
            setValidationError(t(language, 'noNearbyStops'));
          }
        } catch {
          setValidationError(t(language, 'noNearbyStops'));
        } finally {
          setDetectingOrigin(false);
        }
      },
      () => {
        setDetectingOrigin(false);
        setValidationError(t(language, 'geolocationDenied'));
      },
      { enableHighAccuracy: false, timeout: 9000 },
    );
  };

  const handleFindBuses = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanFrom = draft.fromQuery.trim();
    const cleanTo = draft.toQuery.trim();
    if (!cleanFrom || !cleanTo || submitting) return;

    if (isSameOriginAndDest) {
      setValidationError(
        language === 'te'
          ? 'ప్రారంభ మరియు గమ్య స్టాప్‌లు వేర్వేరుగా ఉండాలి.'
          : 'Origin and destination stops must be different.',
      );
      return;
    }

    setValidationError(null);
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

      if (fromStop && toStop && fromStop.stopId === toStop.stopId) {
        setValidationError(
          language === 'te'
            ? 'ప్రారంభ మరియు గమ్య స్టాప్‌లు వేర్వేరుగా ఉండాలి.'
            : 'Origin and destination stops must be different.',
        );
        return;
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

  const canSearch = Boolean(draft.fromQuery.trim() && draft.toQuery.trim() && !isSameOriginAndDest);
  const activeDate = draft.journeyDate || todayIso;

  const fromShowRecent = fromFocused && draft.fromQuery.trim().length < 2 && recentStops.length > 0;
  const toShowRecent = toFocused && draft.toQuery.trim().length < 2 && recentStops.length > 0;

  return (
    <div className="min-h-[calc(100dvh-62px)] bg-[#F8FAFC] pb-10 text-[#081733]">
      {/* Andhra Pradesh Countryside Hero */}
      <div className="h-[205px] sm:h-[225px] w-full">
        <CountrysideHero language={language} />
      </div>

      {/* Floating White Journey Search Card Overlapping Hero */}
      <div className="relative z-20 mx-auto -mt-12 max-w-md px-4 space-y-5">
        <form
          onSubmit={(e) => void handleFindBuses(e)}
          className="rounded-[16px] border border-[#DCE3ED] bg-white p-4 shadow-md space-y-3.5"
        >
          {/* Connected From / To Group with Thin Vertical Connecting Line & Circular Swap Button */}
          <div className="relative rounded-[14px] border border-[#DCE3ED] bg-[#F8FAFC]/70">
            {/* Thin vertical connecting line between green dot and blue dot */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-[21px] top-[34px] bottom-[34px] w-0 border-l-2 border-dashed border-[#DCE3ED]"
            />

            {/* From Input */}
            <div className="relative border-b border-[#DCE3ED] px-3.5 py-2.5 focus-within:bg-white rounded-t-[14px]">
              <div className="flex items-center gap-3 pr-12">
                <span
                  aria-hidden="true"
                  className="relative z-10 h-3.5 w-3.5 shrink-0 rounded-full border-2 border-white bg-[#16A34A] ring-2 ring-[#DCFCE7]"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="mob-from-input"
                      className="block text-[11px] font-semibold uppercase tracking-wide text-[#64748B]"
                    >
                      {t(language, 'fromStopLabel')}
                    </label>
                    <button
                      type="button"
                      onClick={handleUseCurrentLocation}
                      disabled={detectingOrigin}
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-[#0045EE] hover:bg-[#EAF3FF]"
                    >
                      <Crosshair className="h-3 w-3" aria-hidden="true" />
                      <span>
                        {detectingOrigin
                          ? language === 'te'
                            ? 'వెతుకుతోంది...'
                            : 'Locating...'
                          : language === 'te'
                            ? 'నా దగ్గర'
                            : 'Near me'}
                      </span>
                    </button>
                  </div>
                  <input
                    id="mob-from-input"
                    type="text"
                    autoComplete="off"
                    value={draft.fromQuery}
                    onFocus={() => setFromFocused(true)}
                    onBlur={() => window.setTimeout(() => setFromFocused(false), 180)}
                    onChange={(e) => {
                      setFromFocused(true);
                      setValidationError(null);
                      onUpdateDraft({
                        ...draft,
                        fromQuery: e.target.value,
                        fromStop: null,
                      });
                    }}
                    placeholder={language === 'te' ? 'ఉదా. కడప' : 'e.g. Kadapa'}
                    className="mt-0.5 w-full bg-transparent text-[15px] font-bold text-[#081733] placeholder:font-normal placeholder:text-[#94A3B8] focus:outline-none"
                  />
                </div>
              </div>

              {(fromOptions.length > 0 || fromShowRecent) && (
                <ul className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-52 overflow-y-auto divide-y divide-[#DCE3ED] rounded-[14px] border border-[#DCE3ED] bg-white shadow-lg">
                  {fromShowRecent && (
                    <li className="bg-[#F8FAFC] px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                      {language === 'te' ? 'ఇటీవలి స్టాప్‌లు' : 'Recent stops'}
                    </li>
                  )}
                  {(fromOptions.length > 0 ? fromOptions : recentStops).map((stop) => (
                    <li key={stop.stopId}>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setFromFocused(false);
                          setFromOptions([]);
                          setValidationError(null);
                          onUpdateDraft({
                            ...draft,
                            fromQuery: stop.stopName,
                            fromStop: stop,
                          });
                        }}
                        className="flex min-h-[44px] w-full items-center justify-between px-3.5 py-2 text-left text-sm hover:bg-[#EAF3FF]/50"
                      >
                        <span className="font-semibold text-[#081733]">{stop.stopName}</span>
                        <span className="text-[11px] text-[#64748B]">{t(language, 'busStopLabel')}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Circular Swap Locations Button */}
            <div className="pointer-events-none absolute right-3 top-1/2 z-20 -translate-y-1/2">
              <button
                type="button"
                aria-label={t(language, 'swapStops')}
                onClick={() => {
                  setFromFocused(false);
                  setToFocused(false);
                  setFromOptions([]);
                  setToOptions([]);
                  setValidationError(null);
                  onUpdateDraft({
                    ...draft,
                    fromQuery: draft.toQuery,
                    toQuery: draft.fromQuery,
                    fromStop: draft.toStop,
                    toStop: draft.fromStop,
                  });
                }}
                className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full border border-[#DCE3ED] bg-white text-[#0045EE] shadow-sm transition-transform hover:bg-[#EAF3FF] active:scale-95"
              >
                <ArrowUpDown className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* To Input */}
            <div className="relative px-3.5 py-2.5 focus-within:bg-white rounded-b-[14px]">
              <div className="flex items-center gap-3 pr-12">
                <span
                  aria-hidden="true"
                  className="relative z-10 h-3.5 w-3.5 shrink-0 rounded-full border-2 border-white bg-[#0045EE] ring-2 ring-[#EAF3FF]"
                />
                <div className="min-w-0 flex-1">
                  <label
                    htmlFor="mob-to-input"
                    className="block text-[11px] font-semibold uppercase tracking-wide text-[#64748B]"
                  >
                    {t(language, 'toStopLabel')}
                  </label>
                  <input
                    id="mob-to-input"
                    type="text"
                    autoComplete="off"
                    value={draft.toQuery}
                    onFocus={() => setToFocused(true)}
                    onBlur={() => window.setTimeout(() => setToFocused(false), 180)}
                    onChange={(e) => {
                      setToFocused(true);
                      setValidationError(null);
                      onUpdateDraft({
                        ...draft,
                        toQuery: e.target.value,
                        toStop: null,
                      });
                    }}
                    placeholder={language === 'te' ? 'ఉదా. కళ్యాణదుర్గం' : 'e.g. Kalyandurgam'}
                    className="mt-0.5 w-full bg-transparent text-[15px] font-bold text-[#081733] placeholder:font-normal placeholder:text-[#94A3B8] focus:outline-none"
                  />
                </div>
              </div>

              {(toOptions.length > 0 || toShowRecent) && (
                <ul className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-52 overflow-y-auto divide-y divide-[#DCE3ED] rounded-[14px] border border-[#DCE3ED] bg-white shadow-lg">
                  {toShowRecent && (
                    <li className="bg-[#F8FAFC] px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                      {language === 'te' ? 'ఇటీవలి స్టాప్‌లు' : 'Recent stops'}
                    </li>
                  )}
                  {(toOptions.length > 0 ? toOptions : recentStops).map((stop) => (
                    <li key={stop.stopId}>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setToFocused(false);
                          setToOptions([]);
                          setValidationError(null);
                          onUpdateDraft({
                            ...draft,
                            toQuery: stop.stopName,
                            toStop: stop,
                          });
                        }}
                        className="flex min-h-[44px] w-full items-center justify-between px-3.5 py-2 text-left text-sm hover:bg-[#EAF3FF]/50"
                      >
                        <span className="font-semibold text-[#081733]">{stop.stopName}</span>
                        <span className="text-[11px] text-[#64748B]">{t(language, 'busStopLabel')}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Date Section: Calendar Icon + Today + Tomorrow + Custom Date Picker (IST) */}
          <div className="rounded-[14px] border border-[#DCE3ED] bg-[#F8FAFC]/70 px-3.5 py-2.5 space-y-2">
            <div className="relative flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <Calendar className="h-5 w-5 shrink-0 text-[#0045EE]" aria-hidden="true" />
                <div className="min-w-0">
                  <span className="block text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                    {t(language, 'journeyDateLabel')}
                  </span>
                  <span className="block truncate text-[15px] font-bold text-[#081733]">
                    {formatJourneyDateDisplay(activeDate, todayIso, tomorrowIso, language)}
                  </span>
                </div>
              </div>
              <ChevronDown className="h-5 w-5 shrink-0 text-[#64748B]" aria-hidden="true" />

              <input
                ref={dateInputRef}
                id="mob-journey-date"
                aria-label={t(language, 'journeyDateLabel')}
                type="date"
                value={activeDate}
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

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onUpdateDraft({ ...draft, journeyDate: todayIso })}
                className={`min-h-[38px] rounded-[10px] px-3.5 text-xs font-semibold transition-colors ${
                  activeDate === todayIso
                    ? 'bg-[#0045EE] text-white'
                    : 'border border-[#DCE3ED] bg-white text-[#253858]'
                }`}
              >
                {t(language, 'todayLabel')}
              </button>
              <button
                type="button"
                onClick={() => onUpdateDraft({ ...draft, journeyDate: tomorrowIso })}
                className={`min-h-[38px] rounded-[10px] px-3.5 text-xs font-semibold transition-colors ${
                  activeDate === tomorrowIso
                    ? 'bg-[#0045EE] text-white'
                    : 'border border-[#DCE3ED] bg-white text-[#253858]'
                }`}
              >
                {t(language, 'tomorrowLabel')}
              </button>
            </div>
          </div>

          {(validationError || isSameOriginAndDest) && (
            <p role="alert" className="text-xs font-semibold text-[#DC2626]">
              {validationError ||
                (language === 'te'
                  ? 'ప్రారంభ మరియు గమ్య స్టాప్‌లు వేర్వేరుగా ఉండాలి.'
                  : 'Origin and destination stops must be different.')}
            </p>
          )}

          {/* Full-width Royal Blue Button: Find buses */}
          <button
            type="submit"
            disabled={!canSearch || submitting}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-[12px] bg-[#0045EE] text-[16px] font-semibold text-white shadow-sm transition-colors hover:bg-[#0039CC] disabled:opacity-50"
          >
            <Search className="h-4 w-4 text-white" aria-hidden="true" />
            <span>{submitting ? t(language, 'loadingText') : t(language, 'findJourneys')}</span>
          </button>
        </form>

        {/* Two Quick Action Cards: Live map & Nearby stops */}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onOpenLiveMap}
            className="flex min-h-[78px] items-center justify-between gap-2 rounded-[16px] border border-[#DCE3ED] bg-white p-3.5 text-left shadow-sm transition-colors hover:border-[#0045EE]"
          >
            <div className="min-w-0 space-y-1">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#EAF3FF] text-[#0045EE]">
                <MapIcon className="h-4 w-4" aria-hidden="true" />
              </span>
              <p className="truncate text-[14px] font-bold text-[#081733]">
                {language === 'te' ? 'లైవ్ మ్యాప్' : 'Live map'}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenNearbyStops}
            className="flex min-h-[78px] items-center justify-between gap-2 rounded-[16px] border border-[#DCE3ED] bg-white p-3.5 text-left shadow-sm transition-colors hover:border-[#0045EE]"
          >
            <div className="min-w-0 space-y-1">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#DCFCE7] text-[#16A34A]">
                <Compass className="h-4 w-4" aria-hidden="true" />
              </span>
              <p className="truncate text-[14px] font-bold text-[#081733]">
                {t(language, 'nearbyTitle')}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden="true" />
          </button>
        </div>

        {/* Recent Searches directly on Homepage (Repeat or Delete) */}
        {recentJourneys.length > 0 && (
          <section aria-label={t(language, 'navRecent')} className="space-y-2.5">
            <h2 className="text-[13px] font-bold uppercase tracking-wider text-[#64748B]">
              {t(language, 'navRecent')}
            </h2>
            <ul className="space-y-2">
              {recentJourneys.slice(0, 4).map((item, idx) => (
                <li
                  key={`${item.fromQuery}-${item.toQuery}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-[16px] border border-[#DCE3ED] bg-white px-3.5 py-2 shadow-sm"
                >
                  <button
                    type="button"
                    onClick={() => onSelectRecentJourney(item)}
                    className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <Clock className="h-4 w-4 shrink-0 text-[#0045EE]" aria-hidden="true" />
                    <span className="truncate text-[14px] font-semibold text-[#081733]">
                      {item.fromQuery} → {item.toQuery}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${item.fromQuery} to ${item.toQuery}`}
                    onClick={() => onDeleteRecentJourney(item.fromQuery, item.toQuery)}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#64748B] hover:bg-red-50 hover:text-[#DC2626]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
