import {
  ArrowUpDown,
  Bookmark,
  Calendar,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Crosshair,
  MapPin,
  Navigation,
  Radio,
  Search,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CountrysideHero } from '@/components/CountrysideHero';
import { StopAutocomplete } from '@/components/StopAutocomplete';
import {
  getAsiaKolkataTodayIso,
  getAsiaKolkataTomorrowIso,
} from '@/hooks/useMobileRouter';
import { fetchNearbyStops, resolveStopLocally, searchStops } from '@/services/journeyApi';
import type {
  FeedConnectionState,
  Language,
  RecentJourneySearch,
  SavedItem,
  StopSummary,
  VehicleObservation,
} from '@/types/transit';
import { ensureStopsIndexLoaded, type EnrichedStopOption } from '@/utils/stopAutocomplete';
import type { LiveStatistics } from '@/utils/vehicleStats';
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
  savedItems?: SavedItem[];
  vehicles?: VehicleObservation[];
  liveStats?: LiveStatistics;
  connectionState?: FeedConnectionState;
  onUpdateDraft: (next: MobileSearchDraft) => void;
  onRemoveSavedItem?: (id: string) => void;
  onSelectSavedItem?: (item: SavedItem) => void;
  onSubmitSearch: (resolved: MobileSearchDraft) => void;
  onSelectRecentJourney: (entry: RecentJourneySearch) => void;
  onDeleteRecentJourney: (fromQuery: string, toQuery: string) => void;
  onOpenLiveMap: () => void;
  onOpenNearbyStops: () => void;
  onOpenRecentJourneys?: () => void;
}

function getIsoDateInKolkata(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function formatRecentSearchedLabel(isoTimestamp: string, language: Language): string {
  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) return '';
  const todayIso = getAsiaKolkataTodayIso();
  const yesterdayIso = getIsoDateInKolkata(new Date(Date.now() - 86_400_000));
  const itemIso = getIsoDateInKolkata(dt);
  if (itemIso === todayIso) return t(language, 'todayLabel');
  if (itemIso === yesterdayIso) return language === 'te' ? 'నిన్న' : 'Yesterday';
  return new Intl.DateTimeFormat(language === 'te' ? 'te-IN' : 'en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  }).format(dt);
}

function formatJourneyDateDisplay(
  isoDate: string,
  todayIso: string,
  tomorrowIso: string,
  language: Language,
): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return isoDate;
  }
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const formatted = new Intl.DateTimeFormat(language === 'te' ? 'te-IN' : 'en-IN', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(dt);

  if (isoDate === todayIso) return `${t(language, 'todayLabel')}, ${formatted}`;
  if (isoDate === tomorrowIso) return `${t(language, 'tomorrowLabel')}, ${formatted}`;
  return formatted;
}

/**
 * Sanchari Yatra Screen 1 — Warm Cream & Terracotta Homepage (/):
 * Map-free daylight countryside hero + maroon serif heading with terracotta curved underline +
 * floating cream search card (#FFFAF3) + Quick Actions + localStorage Recent Journeys.
 */
export function MobileJourneySearchPage({
  language,
  draft,
  recentJourneys,
  recentStops,
  savedItems = [],
  vehicles = [],
  liveStats,
  connectionState = 'loading',
  onUpdateDraft,
  onRemoveSavedItem,
  onSelectSavedItem,
  onSubmitSearch,
  onSelectRecentJourney,
  onDeleteRecentJourney,
  onOpenLiveMap,
  onOpenNearbyStops,
  onOpenRecentJourneys,
}: MobileJourneySearchPageProps) {
  const dateInputRef = useRef<HTMLInputElement | null>(null);
  const todayIso = getAsiaKolkataTodayIso();
  const tomorrowIso = getAsiaKolkataTomorrowIso();

  const [fromOptions, setFromOptions] = useState<EnrichedStopOption[]>([]);
  const [toOptions, setToOptions] = useState<EnrichedStopOption[]>([]);
  const [fromLoading, setFromLoading] = useState(false);
  const [toLoading, setToLoading] = useState(false);
  const [fromFocused, setFromFocused] = useState(false);
  const [toFocused, setToFocused] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [detectingOrigin, setDetectingOrigin] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const isSameOriginAndDest =
    draft.fromQuery.trim().length > 0 &&
    draft.toQuery.trim().length > 0 &&
    draft.fromQuery.trim().toLowerCase() === draft.toQuery.trim().toLowerCase();

  useEffect(() => {
    void ensureStopsIndexLoaded();
  }, []);

  useEffect(() => {
    const q = draft.fromQuery.trim();
    if (!fromFocused || q.length < 1 || draft.fromStop?.stopName === q) {
      setFromOptions([]);
      setFromLoading(false);
      return;
    }
    let cancelled = false;
    setFromLoading(true);
    const timer = window.setTimeout(() => {
      void searchStops(q, 10)
        .then((res) => {
          if (!cancelled) setFromOptions(res);
        })
        .catch(() => {
          if (!cancelled) setFromOptions([]);
        })
        .finally(() => {
          if (!cancelled) setFromLoading(false);
        });
    }, 60);
    return () => {
      window.clearTimeout(timer);
      cancelled = true;
    };
  }, [draft.fromQuery, fromFocused, draft.fromStop?.stopName]);

  useEffect(() => {
    const q = draft.toQuery.trim();
    if (!toFocused || q.length < 1 || draft.toStop?.stopName === q) {
      setToOptions([]);
      setToLoading(false);
      return;
    }
    let cancelled = false;
    setToLoading(true);
    const timer = window.setTimeout(() => {
      void searchStops(q, 10)
        .then((res) => {
          if (!cancelled) setToOptions(res);
        })
        .catch(() => {
          if (!cancelled) setToOptions([]);
        })
        .finally(() => {
          if (!cancelled) setToLoading(false);
        });
    }, 60);
    return () => {
      window.clearTimeout(timer);
      cancelled = true;
    };
  }, [draft.toQuery, toFocused, draft.toStop?.stopName]);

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
      const resolveCandidate = async (
        selected: StopSummary | null,
        query: string,
      ): Promise<StopSummary | null> => {
        if (selected) return selected;
        const local = await resolveStopLocally(undefined, query);
        if (local) return local;
        const matches = await searchStops(query, 5).catch(() => []);
        return matches[0] ?? null;
      };

      const [fromStop, toStop] = await Promise.all([
        resolveCandidate(draft.fromStop, cleanFrom),
        resolveCandidate(draft.toStop, cleanTo),
      ]);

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

  const vehicleLookup = useMemo(() => {
    const map = new Map<string, VehicleObservation>();
    for (const v of vehicles) map.set(v.vehicleId, v);
    return map;
  }, [vehicles]);

  const canSearch = Boolean(draft.fromQuery.trim() && draft.toQuery.trim() && !isSameOriginAndDest);
  const activeDate = draft.journeyDate || todayIso;

  return (
    <div className="min-h-[calc(100dvh-60px)] w-full bg-[#FFF9F0] pb-12 text-[#360B19]">
      {/* Andhra Pradesh Countryside Hero */}
      <CountrysideHero language={language} />

      {/* Floating Cream Search Card Sitting Cleanly Below Hero Road */}
      <div className="relative z-20 page-container -mt-3 sm:-mt-5 max-w-lg space-y-5">
        <form
          onSubmit={(e) => void handleFindBuses(e)}
          className="rounded-[18px] border border-[#E9DAC8] bg-[#FFFAF3] p-4 shadow-[0_12px_32px_rgba(65,9,27,0.08)] space-y-3.5"
        >
          {/* Connected From / To Container with Circular Orange Swap Button */}
          <div className="relative rounded-[14px] border border-[#E9DAC8] bg-[#FFF9F0]/80">
            {/* From Input */}
            <div className="relative border-b border-[#E9DAC8] px-3.5 py-2.5 focus-within:bg-[#FFFAF3] rounded-t-[14px]">
              <div className="flex items-start gap-2.5 pr-14 min-w-0">
                <MapPin
                  className="mt-1 h-4 w-4 shrink-0 text-[#B83208]"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <label
                      htmlFor="mob-from-input"
                      className="text-[12px] font-semibold uppercase tracking-wide text-[#65564F]"
                    >
                      {t(language, 'fromStopLabel')}
                    </label>
                    <button
                      type="button"
                      onClick={handleUseCurrentLocation}
                      disabled={detectingOrigin}
                      className="inline-flex min-h-[28px] items-center gap-1 rounded-md px-1.5 text-[11px] font-bold text-[#B83208] hover:bg-[#FCE1D6]"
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
                  <StopAutocomplete
                    id="mob-from-input"
                    language={language}
                    value={draft.fromQuery}
                    placeholder={language === 'te' ? 'ఉదా. కడప' : 'e.g. Kadapa'}
                    options={fromOptions}
                    recentStops={recentStops}
                    isLoading={fromLoading}
                    isOpen={fromFocused}
                    onFocusOpen={() => {
                      void ensureStopsIndexLoaded();
                      setFromFocused(true);
                    }}
                    onBlurClose={() => setFromFocused(false)}
                    onChangeValue={(val) => {
                      setFromFocused(true);
                      setValidationError(null);
                      onUpdateDraft({
                        ...draft,
                        fromQuery: val,
                        fromStop: null,
                      });
                    }}
                    onClear={() => {
                      setFromFocused(true);
                      setValidationError(null);
                      setFromOptions([]);
                      onUpdateDraft({ ...draft, fromQuery: '', fromStop: null });
                    }}
                    onSelectStop={(stop) => {
                      setFromFocused(false);
                      setFromOptions([]);
                      setValidationError(null);
                      onUpdateDraft({
                        ...draft,
                        fromQuery: stop.stopName,
                        fromStop: stop,
                      });
                    }}
                    inputClassName="mt-0.5 w-full min-w-0 bg-transparent pr-7 text-[clamp(17px,4.5vw,21px)] font-bold text-[#360B19] placeholder:font-normal placeholder:text-[#65564F]/60 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Circular Orange Swap Button with Dedicated Right Gutter */}
            <div className="pointer-events-none absolute right-2.5 top-1/2 z-20 -translate-y-1/2">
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
                className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full border border-[#B83208]/35 bg-[#FCE1D6] text-[#B83208] shadow-sm transition-transform hover:bg-[#B83208] hover:text-white active:scale-95"
              >
                <ArrowUpDown className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* To Input */}
            <div className="relative px-3.5 py-2.5 focus-within:bg-[#FFFAF3] rounded-b-[14px]">
              <div className="flex items-start gap-2.5 pr-14 min-w-0">
                <Navigation
                  className="mt-1 h-4 w-4 shrink-0 text-[#B83208]"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <label
                    htmlFor="mob-to-input"
                    className="block text-[12px] font-semibold uppercase tracking-wide text-[#65564F]"
                  >
                    {t(language, 'toStopLabel')}
                  </label>
                  <StopAutocomplete
                    id="mob-to-input"
                    language={language}
                    value={draft.toQuery}
                    placeholder={language === 'te' ? 'ఉదా. కళ్యాణదుర్గం' : 'e.g. Kalyandurgam'}
                    options={toOptions}
                    recentStops={recentStops}
                    isLoading={toLoading}
                    isOpen={toFocused}
                    onFocusOpen={() => {
                      void ensureStopsIndexLoaded();
                      setToFocused(true);
                    }}
                    onBlurClose={() => setToFocused(false)}
                    onChangeValue={(val) => {
                      setToFocused(true);
                      setValidationError(null);
                      onUpdateDraft({
                        ...draft,
                        toQuery: val,
                        toStop: null,
                      });
                    }}
                    onClear={() => {
                      setToFocused(true);
                      setValidationError(null);
                      setToOptions([]);
                      onUpdateDraft({ ...draft, toQuery: '', toStop: null });
                    }}
                    onSelectStop={(stop) => {
                      setToFocused(false);
                      setToOptions([]);
                      setValidationError(null);
                      onUpdateDraft({
                        ...draft,
                        toQuery: stop.stopName,
                        toStop: stop,
                      });
                    }}
                    inputClassName="mt-0.5 w-full min-w-0 bg-transparent pr-7 text-[clamp(17px,4.5vw,21px)] font-bold text-[#360B19] placeholder:font-normal placeholder:text-[#65564F]/60 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Date Row: Calendar Icon (opens custom picker), Today & Tomorrow Pills (IST) */}
          <div className="rounded-[14px] border border-[#E9DAC8] bg-[#FFF9F0]/80 px-3.5 py-2.5 space-y-2.5">
            <div className="relative flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <Calendar className="h-5 w-5 shrink-0 text-[#B83208]" aria-hidden="true" />
                <div className="min-w-0">
                  <span className="block text-[12px] font-semibold uppercase tracking-wide text-[#65564F]">
                    {t(language, 'journeyDateLabel')}
                  </span>
                  <span className="block truncate text-[15px] font-bold text-[#360B19]">
                    {formatJourneyDateDisplay(activeDate, todayIso, tomorrowIso, language)}
                  </span>
                </div>
              </div>
              <ChevronDown className="h-5 w-5 shrink-0 text-[#65564F]" aria-hidden="true" />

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

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onUpdateDraft({ ...draft, journeyDate: todayIso })}
                className={`min-h-[40px] rounded-[12px] px-4 text-sm font-semibold transition-colors ${
                  activeDate === todayIso
                    ? 'bg-[#B83208] text-white'
                    : 'border border-[#E9DAC8] bg-[#FFFAF3] text-[#360B19] hover:border-[#B83208]'
                }`}
              >
                {t(language, 'todayLabel')}
              </button>
              <button
                type="button"
                onClick={() => onUpdateDraft({ ...draft, journeyDate: tomorrowIso })}
                className={`min-h-[40px] rounded-[12px] px-4 text-sm font-semibold transition-colors ${
                  activeDate === tomorrowIso
                    ? 'bg-[#B83208] text-white'
                    : 'border border-[#E9DAC8] bg-[#FFFAF3] text-[#360B19] hover:border-[#B83208]'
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

          {/* Full-width Terracotta Primary Search Button (48-54px) */}
          <button
            type="submit"
            disabled={!canSearch || submitting}
            className="flex h-[52px] w-full items-center justify-center gap-2 rounded-[12px] bg-[#B83208] text-[16px] sm:text-[17px] font-bold text-white shadow-sm transition-colors hover:bg-[#962706] disabled:opacity-50"
          >
            <Search className="h-5 w-5 text-white" aria-hidden="true" />
            <span>{submitting ? t(language, 'loadingText') : t(language, 'findJourneys')}</span>
          </button>

          {/* Prominent Track Live CTA Directly Below Find Buses */}
          <button
            type="button"
            onClick={onOpenLiveMap}
            className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-[12px] border-2 border-[#B83208]/40 bg-[#FFF8ED] px-4 py-2.5 text-left transition-colors hover:border-[#B83208] hover:bg-[#FCE1D6]/50"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#FCE1D6] text-[#B83208]">
                <Radio className="h-4.5 w-4.5" aria-hidden="true" />
                <span
                  aria-hidden="true"
                  className={`absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-[#FFF8ED] ${
                    connectionState === 'online' && (liveStats?.freshGPS ?? 0) > 0
                      ? 'bg-[#16803C]'
                      : connectionState === 'degraded' || connectionState === 'reconnecting'
                        ? 'bg-amber-500'
                        : connectionState === 'loading'
                          ? 'bg-[#B83208] motion-safe:animate-pulse'
                          : 'bg-[#DC2626]'
                  }`}
                />
              </span>
              <div className="min-w-0">
                <span className="block text-[16px] font-extrabold leading-tight text-[#3D0718]">
                  {t(language, 'trackLiveBtn')}
                </span>
                <span className="block truncate text-[12px] font-semibold text-[#65564F]">
                  {connectionState === 'online' && liveStats
                    ? language === 'te'
                      ? `కదులుతున్న బస్సులు ${liveStats.movingVehicles.toLocaleString()} · ఆంధ్రప్రదేశ్`
                      : `${t(language, 'movingBusesLabel')} ${liveStats.movingVehicles.toLocaleString()} · ${t(language, 'scopeAllBuses')}`
                    : connectionState === 'degraded' || connectionState === 'reconnecting'
                      ? t(language, 'feedLastKnown')
                      : connectionState === 'loading'
                        ? t(language, 'feedLoading')
                        : t(language, 'friendlyGpsUnavailable')}
                </span>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-[#B83208]" aria-hidden="true" />
          </button>
        </form>

        {/* Two Equal-Width Quick Actions (falls back cleanly to 1-col below 340px) */}
        <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onOpenRecentJourneys ?? onOpenLiveMap}
            className="flex min-h-[76px] items-center justify-between gap-2 rounded-[16px] border border-[#E9DAC8] bg-[#FFFAF3] p-3.5 text-left shadow-sm transition-colors hover:border-[#B83208]"
          >
            <div className="min-w-0 space-y-1">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#FCE1D6] text-[#B83208]">
                <Clock className="h-4 w-4" aria-hidden="true" />
              </span>
              <p className="text-[14px] font-bold leading-snug text-[#41091B]">
                {t(language, 'navRecent')}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#65564F]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenNearbyStops}
            className="flex min-h-[76px] items-center justify-between gap-2 rounded-[16px] border border-[#E9DAC8] bg-[#FFFAF3] p-3.5 text-left shadow-sm transition-colors hover:border-[#B83208]"
          >
            <div className="min-w-0 space-y-1">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-green-100 text-[#15803D]">
                <Compass className="h-4 w-4" aria-hidden="true" />
              </span>
              <p className="text-[14px] font-bold leading-snug text-[#41091B]">
                {t(language, 'nearbyTitle')}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#65564F]" aria-hidden="true" />
          </button>
        </div>

        {/* Favourite Routes & Saved Buses — Stored Locally Without Login */}
        {savedItems.length > 0 && (
          <section aria-label={t(language, 'navSaved')} className="space-y-2.5">
            <h2 className="font-serif text-[clamp(18px,4.8vw,22px)] font-bold text-[#41091B]">
              {t(language, 'navSaved')}
            </h2>
            <ul className="space-y-2.5">
              {savedItems.slice(0, 5).map((item) => {
                const revalidatedBus =
                  item.kind === 'bus' && item.id.startsWith('bus:')
                    ? vehicleLookup.get(item.id.slice(4)) ?? null
                    : null;
                return (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-1.5 rounded-[16px] border border-[#E9DAC8] bg-[#FFFAF3] p-2.5 pl-3.5 shadow-sm"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectSavedItem?.(item)}
                      className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 text-left"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Bookmark
                          className="h-4 w-4 shrink-0 text-[#B83208]"
                          fill="currentColor"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <span className="block truncate text-[14px] sm:text-[15px] font-bold text-[#360B19]">
                            {item.label}
                          </span>
                          <span className="block truncate text-[12px] text-[#65564F]">
                            {revalidatedBus
                              ? `${revalidatedBus.freshness === 'fresh' ? t(language, 'freshLabel') : t(language, 'feedLastKnown')}${revalidatedBus.speedKmh !== null ? ` · ${Math.round(revalidatedBus.speedKmh)} km/h` : ''}`
                              : item.subtitle}
                          </span>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-[#B83208]" aria-hidden="true" />
                    </button>
                    {onRemoveSavedItem && (
                      <button
                        type="button"
                        aria-label={`${t(language, 'removeSaved')} ${item.label}`}
                        onClick={() => onRemoveSavedItem(item.id)}
                        className="flex h-11 w-10 shrink-0 items-center justify-center rounded-lg text-[#65564F] hover:bg-red-50 hover:text-[#DC2626]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* Recent Journeys — Dark Maroon Serif Heading */}
        {recentJourneys.length > 0 && (
          <section aria-label={t(language, 'navRecent')} className="space-y-2.5">
            <h2 className="font-serif text-[clamp(18px,4.8vw,22px)] font-bold text-[#41091B]">
              {t(language, 'navRecent')}
            </h2>
            <ul className="space-y-2.5">
              {recentJourneys.slice(0, 4).map((item, idx) => {
                const whenLabel = formatRecentSearchedLabel(item.searchedAt, language);
                return (
                  <li
                    key={`${item.fromQuery}-${item.toQuery}-${idx}`}
                    className="flex items-center justify-between gap-1.5 rounded-[16px] border border-[#E9DAC8] bg-[#FFFAF3] p-2.5 pl-3.5 shadow-sm"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectRecentJourney(item)}
                      className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 text-left"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Clock className="h-4 w-4 shrink-0 text-[#B83208]" aria-hidden="true" />
                        <div className="min-w-0">
                          <span className="block truncate text-[14px] sm:text-[15px] font-bold text-[#360B19]">
                            {item.fromQuery} → {item.toQuery}
                          </span>
                          {whenLabel && (
                            <span className="block text-[12px] text-[#65564F]">{whenLabel}</span>
                          )}
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-[#B83208]" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${item.fromQuery} to ${item.toQuery}`}
                      onClick={() => onDeleteRecentJourney(item.fromQuery, item.toQuery)}
                      className="flex h-11 w-10 shrink-0 items-center justify-center rounded-lg text-[#65564F] hover:bg-red-50 hover:text-[#DC2626]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
