import {
  ArrowUpDown,
  Bookmark,
  Calendar,
  ChevronDown,
  ChevronRight,
  Compass,
  Crosshair,
  History,
  Map as MapIcon,
  MapPin,
  Search,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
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
  savedCount: number;
  onUpdateDraft: (next: MobileSearchDraft) => void;
  onSubmitSearch: (resolved: MobileSearchDraft) => void;
  onOpenLiveMap: () => void;
  onOpenNearbyStops: () => void;
  onOpenSavedBuses: () => void;
  onOpenRecentJourneys: () => void;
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
    return language === 'te' ? `ఈరోజు, ${formatted}` : `Today, ${formatted}`;
  }
  if (isoDate === tomorrowIso) {
    return language === 'te' ? `రేపు, ${formatted}` : `Tomorrow, ${formatted}`;
  }
  return formatted;
}

/**
 * Lightweight, map-free Homepage (/) matching Section 3:
 * "Where are you going?" headline, white 16px rounded search card with From/To autocomplete,
 * Today/Tomorrow IST shortcuts, current-location detection, identical-stop validation,
 * and 4 quick-action cards below. Zero MapLibre initialization or map tile loading on "/".
 */
export function MobileJourneySearchPage({
  language,
  draft,
  recentJourneys,
  recentStops,
  savedCount,
  onUpdateDraft,
  onSubmitSearch,
  onOpenLiveMap,
  onOpenNearbyStops,
  onOpenSavedBuses,
  onOpenRecentJourneys,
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
    <div className="min-h-[calc(100dvh-60px)] bg-bv-bg px-4 pt-6 pb-10 text-bv-text">
      <div className="mx-auto max-w-md space-y-5">
        {/* Heading & Subtitle */}
        <div className="space-y-1.5 text-center">
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-bv-text">
            {language === 'te' ? 'మీరు ఎక్కడికి వెళ్తున్నారు?' : 'Where are you going?'}
          </h1>
          <p className="text-[14px] leading-relaxed text-bv-muted">
            {language === 'te'
              ? 'APSRTC బస్సులను కనుగొనండి మరియు మీ ప్రయాణాన్ని రియల్ టైమ్‌లో ట్రాక్ చేయండి.'
              : 'Find APSRTC buses and track your journey in real time.'}
          </p>
        </div>

        {/* Premium White Search Card */}
        <form
          onSubmit={(e) => void handleFindBuses(e)}
          className="rounded-[16px] border border-bv-border bg-bv-surface p-4 shadow-sm space-y-3.5"
        >
          <div className="relative space-y-2.5">
            {/* From Input */}
            <div className="relative rounded-[14px] border border-bv-border bg-bv-bg/60 px-3.5 py-2.5 focus-within:border-[#0952D9] focus-within:bg-bv-surface focus-within:ring-2 focus-within:ring-[#0952D9]/15">
              <div className="flex items-center gap-2.5 pr-12">
                <MapPin className="h-5 w-5 shrink-0 text-[#0952D9]" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="mob-from-input"
                      className="block text-[11px] font-semibold uppercase tracking-wide text-bv-muted"
                    >
                      {t(language, 'fromStopLabel')}
                    </label>
                    <button
                      type="button"
                      onClick={handleUseCurrentLocation}
                      disabled={detectingOrigin}
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-[#0952D9] hover:bg-[#0952D9]/10"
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
                    className="mt-0.5 w-full bg-transparent text-[15px] font-bold text-bv-text placeholder:font-normal placeholder:text-[#94A3B8] focus:outline-none"
                  />
                </div>
              </div>

              {(fromOptions.length > 0 || fromShowRecent) && (
                <ul className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-52 overflow-y-auto divide-y divide-bv-border rounded-[14px] border border-bv-border bg-bv-surface shadow-lg">
                  {fromShowRecent && (
                    <li className="bg-bv-bg/70 px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-bv-muted">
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
                        className="flex min-h-[44px] w-full items-center justify-between px-3.5 py-2 text-left text-sm hover:bg-bv-bg"
                      >
                        <span className="font-semibold text-bv-text">{stop.stopName}</span>
                        <span className="text-[11px] text-bv-muted">{t(language, 'busStopLabel')}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Swap Button */}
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
                className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-[12px] border border-bv-border bg-bv-surface text-[#0952D9] shadow-sm active:scale-95"
              >
                <ArrowUpDown className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* To Input */}
            <div className="relative rounded-[14px] border border-bv-border bg-bv-bg/60 px-3.5 py-2.5 focus-within:border-[#0952D9] focus-within:bg-bv-surface focus-within:ring-2 focus-within:ring-[#0952D9]/15">
              <div className="flex items-center gap-2.5 pr-12">
                <MapPin className="h-5 w-5 shrink-0 text-[#00C6D7]" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <label
                    htmlFor="mob-to-input"
                    className="block text-[11px] font-semibold uppercase tracking-wide text-bv-muted"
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
                    className="mt-0.5 w-full bg-transparent text-[15px] font-bold text-bv-text placeholder:font-normal placeholder:text-[#94A3B8] focus:outline-none"
                  />
                </div>
              </div>

              {(toOptions.length > 0 || toShowRecent) && (
                <ul className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-52 overflow-y-auto divide-y divide-bv-border rounded-[14px] border border-bv-border bg-bv-surface shadow-lg">
                  {toShowRecent && (
                    <li className="bg-bv-bg/70 px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-bv-muted">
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
                        className="flex min-h-[44px] w-full items-center justify-between px-3.5 py-2 text-left text-sm hover:bg-bv-bg"
                      >
                        <span className="font-semibold text-bv-text">{stop.stopName}</span>
                        <span className="text-[11px] text-bv-muted">{t(language, 'busStopLabel')}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Journey Date + Today / Tomorrow Shortcuts */}
          <div className="rounded-[14px] border border-bv-border bg-bv-bg/60 px-3.5 py-2.5 space-y-2">
            <div className="relative flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <Calendar className="h-5 w-5 shrink-0 text-[#0952D9]" aria-hidden="true" />
                <div className="min-w-0">
                  <span className="block text-[11px] font-semibold uppercase tracking-wide text-bv-muted">
                    {t(language, 'journeyDateLabel')}
                  </span>
                  <span className="block truncate text-[15px] font-bold text-bv-text">
                    {formatJourneyDateDisplay(activeDate, todayIso, tomorrowIso, language)}
                  </span>
                </div>
              </div>
              <ChevronDown className="h-5 w-5 shrink-0 text-bv-muted" aria-hidden="true" />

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

            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => onUpdateDraft({ ...draft, journeyDate: todayIso })}
                className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition-colors ${
                  activeDate === todayIso
                    ? 'bg-[#0952D9] text-white'
                    : 'border border-bv-border bg-bv-surface text-bv-text'
                }`}
              >
                {language === 'te' ? 'ఈరోజు' : 'Today'}
              </button>
              <button
                type="button"
                onClick={() => onUpdateDraft({ ...draft, journeyDate: tomorrowIso })}
                className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition-colors ${
                  activeDate === tomorrowIso
                    ? 'bg-[#0952D9] text-white'
                    : 'border border-bv-border bg-bv-surface text-bv-text'
                }`}
              >
                {language === 'te' ? 'రేపు' : 'Tomorrow'}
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

          {/* Royal Blue Find Buses CTA */}
          <button
            type="submit"
            disabled={!canSearch || submitting}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-[12px] bg-[#0952D9] text-[15px] font-bold text-white shadow-sm transition-opacity hover:opacity-95 disabled:opacity-50"
          >
            <Search className="h-4 w-4 text-white" aria-hidden="true" />
            <span>{submitting ? t(language, 'loadingText') : t(language, 'findJourneys')}</span>
          </button>
        </form>

        {/* Four Quick Action Cards Below Search Card */}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onOpenLiveMap}
            className="flex min-h-[82px] items-center justify-between gap-2 rounded-[16px] border border-bv-border bg-bv-surface p-3.5 text-left shadow-sm hover:border-[#0952D9]"
          >
            <div className="min-w-0 space-y-1">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0952D9]/10 text-[#0952D9]">
                <MapIcon className="h-4 w-4" aria-hidden="true" />
              </span>
              <p className="truncate text-[13px] font-bold text-bv-text">
                {language === 'te' ? 'లైవ్ ట్రాకింగ్' : 'Live Bus Tracking'}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-bv-muted" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenNearbyStops}
            className="flex min-h-[82px] items-center justify-between gap-2 rounded-[16px] border border-bv-border bg-bv-surface p-3.5 text-left shadow-sm hover:border-[#0952D9]"
          >
            <div className="min-w-0 space-y-1">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#00C6D7]/15 text-[#0E7490]">
                <Compass className="h-4 w-4" aria-hidden="true" />
              </span>
              <p className="truncate text-[13px] font-bold text-bv-text">
                {language === 'te' ? 'సమీప స్టాప్‌లు' : 'Nearby Bus Stops'}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-bv-muted" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenSavedBuses}
            className="flex min-h-[82px] items-center justify-between gap-2 rounded-[16px] border border-bv-border bg-bv-surface p-3.5 text-left shadow-sm hover:border-[#0952D9]"
          >
            <div className="min-w-0 space-y-1">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#16A34A]/12 text-[#16A34A]">
                <Bookmark className="h-4 w-4" aria-hidden="true" />
              </span>
              <p className="truncate text-[13px] font-bold text-bv-text">
                {language === 'te' ? 'సేవ్ చేసిన బస్సులు' : 'Saved Buses'}
                {savedCount > 0 ? ` (${savedCount})` : ''}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-bv-muted" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenRecentJourneys}
            className="flex min-h-[82px] items-center justify-between gap-2 rounded-[16px] border border-bv-border bg-bv-surface p-3.5 text-left shadow-sm hover:border-[#0952D9]"
          >
            <div className="min-w-0 space-y-1">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#F97316]/12 text-[#C2410C]">
                <History className="h-4 w-4" aria-hidden="true" />
              </span>
              <p className="truncate text-[13px] font-bold text-bv-text">
                {language === 'te' ? 'ఇటీవలి ప్రయాణాలు' : 'Recent Journeys'}
                {recentJourneys.length > 0 ? ` (${recentJourneys.length})` : ''}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-bv-muted" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
