import {
  ArrowLeftRight,
  Calendar,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Map as MapIcon,
  Radio,
  Search,
} from 'lucide-react';
import { type RefObject, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { BusPhoto } from '@/components/BusPhoto';
import { CountrysideHero } from '@/components/CountrysideHero';
import { StopAutocomplete } from '@/components/StopAutocomplete';
import {
  fetchJourneySearchProgressive,
  resolveStopLocally,
  SCHEDULE_UNAVAILABLE_ERROR,
  searchStops,
} from '@/services/journeyApi';
import type {
  AvailabilityStatus,
  BusCategory,
  DelayPrediction,
  FeedConnectionState,
  JourneyLeg,
  JourneyOption,
  JourneySearchCounts,
  Language,
  RouteDetail,
  SavedItem,
  StopSummary,
  ThemeMode,
  VehicleObservation,
  ViewMode,
} from '@/types/transit';
import { ensureStopsIndexLoaded, type EnrichedStopOption } from '@/utils/stopAutocomplete';
import type { LiveStatistics } from '@/utils/vehicleStats';
import { computeVerifiedArrivalCountdown } from '@/utils/arrivalCountdown';
import { getBusAmenities, getBusBadgeColor, getBusCategory, normalizeBusType } from '@/utils/busCategories';
import { formatGtfsClockIst } from '@/utils/formatTime';
import { t } from '@/utils/i18n';
import { MapControls } from './MapControls';
import type { RadarViewportHandle } from './RadarViewport';
import { SelectedBusCard } from './SelectedBusCard';
import { BackgroundUpdatingPill, EmptyState, ErrorBanner, LoadingSkeleton, ResultCardListSkeleton } from './StateViews';

const RadarViewport = lazy(() => import('./RadarViewport'));

type JourneySortKey = 'earliest' | 'duration' | 'category';

const QUICK_ROUTES: Array<{ from: string; to: string }> = [
  { from: 'Kadapa', to: 'Kalyandurgam' },
  { from: 'Vijayawada', to: 'Tirupati' },
  { from: 'Anantapur', to: 'Kalyandurgam' },
];

interface JourneyFinderPageProps {
  language: Language;
  theme: ThemeMode;
  viewMode: ViewMode;
  vehicles: VehicleObservation[];
  liveStats?: LiveStatistics;
  connectionState?: FeedConnectionState;
  savedItems?: SavedItem[];
  selectedBus: VehicleObservation | null;
  selectedBusRoute: RouteDetail | null;
  delayPrediction: DelayPrediction | null;
  routeOverlay: RouteDetail | null;
  routeFitToken: number;
  isFollowing: boolean;
  isSaved: boolean;
  usingCachedSnapshot?: boolean;
  rangeCenter?: { longitude: number; latitude: number } | null;
  feedErrorMessage: string | null;
  statusMessage: string | null;
  mapRef: RefObject<RadarViewportHandle>;
  onToggleViewMode: () => void;
  onLocate: () => void;
  onResetMap: () => void;
  onSelectBusById: (vehicleId: string) => void;
  onStopFollowing: () => void;
  onToggleFollow: () => void;
  onToggleSaveBus: (bus: VehicleObservation) => void;
  onClearSelection: () => void;
  onClearRouteOverlay: () => void;
  onRetryFeed: () => void;
  onOpenAttribution: () => void;
  onOpenLiveRadar?: () => void;
  onOpenTransitExplorer: () => void;
  onOpen3DCoach: () => void;
  onViewJourneyRoute: (tripId: string, routeId: string, leg: JourneyLeg) => void;
  onTrackLiveJourneyBus: (vehicleId: string | null, tripId: string, routeId: string, leg: JourneyLeg) => void;
  onSelectSavedItem?: (item: SavedItem) => void;
}

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatClock(raw: string | null): string | null {
  if (!raw) return null;
  return formatGtfsClockIst(raw, raw);
}

function formatDuration(minutes: number | null, minUnit: string): string | null {
  if (minutes === null) return null;
  if (minutes < 60) return `${minutes} ${minUnit}`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function safeCategoryLabel(language: Language, cat: string | null | undefined): string {
  const norm = normalizeBusType(cat);
  if (norm === 'unclassified') {
    return language === 'te' ? 'APSRTC సర్వీస్' : 'APSRTC Service';
  }
  return getBusCategory(norm, language);
}

function parseDepSec(opt: JourneyOption): number {
  const raw = opt.legs[0]?.departureTime;
  if (!raw) return 999_999;
  const parts = raw.split(':').map(Number);
  if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return 999_999;
  return parts[0] * 3600 + parts[1] * 60 + (parts[2] || 0);
}

/**
 * Default Journey Finder landing workspace:
 * Prominent horizontal From/Swap/To/Date search + 40% Results Cards / 60% Interactive Map split.
 */
export function JourneyFinderPage({
  language,
  theme,
  viewMode,
  vehicles,
  liveStats,
  connectionState = 'online',
  savedItems = [],
  selectedBus,
  selectedBusRoute,
  delayPrediction,
  routeOverlay,
  routeFitToken,
  isFollowing,
  isSaved,
  usingCachedSnapshot = false,
  rangeCenter = null,
  feedErrorMessage,
  statusMessage,
  mapRef,
  onToggleViewMode,
  onLocate,
  onResetMap,
  onSelectBusById,
  onStopFollowing,
  onToggleFollow,
  onToggleSaveBus,
  onClearSelection,
  onClearRouteOverlay,
  onRetryFeed,
  onOpenAttribution,
  onOpenLiveRadar,
  onOpenTransitExplorer,
  onOpen3DCoach,
  onViewJourneyRoute,
  onTrackLiveJourneyBus,
  onSelectSavedItem,
}: JourneyFinderPageProps) {
  const todayIso = getLocalTodayIso();
  const [fromQuery, setFromQuery] = useState('');
  const [toQuery, setToQuery] = useState('');
  const [journeyDate, setJourneyDate] = useState(todayIso);
  const [fromOptions, setFromOptions] = useState<EnrichedStopOption[]>([]);
  const [toOptions, setToOptions] = useState<EnrichedStopOption[]>([]);
  const [fromLoading, setFromLoading] = useState(false);
  const [toLoading, setToLoading] = useState(false);
  const [fromDropdownAllowed, setFromDropdownAllowed] = useState(false);
  const [toDropdownAllowed, setToDropdownAllowed] = useState(false);
  const [selectedFrom, setSelectedFrom] = useState<StopSummary | null>(null);
  const [selectedTo, setSelectedTo] = useState<StopSummary | null>(null);
  const [journeys, setJourneys] = useState<JourneyOption[] | null>(null);
  const [journeyCounts, setJourneyCounts] = useState<JourneySearchCounts | null>(null);
  const [calendarReliability, setCalendarReliability] = useState<string>('single_daily_unconfirmed');
  const [searchStage, setSearchStage] = useState<string | null>(null);
  const [findingConnecting, setFindingConnecting] = useState(false);
  const [checkingLiveGps, setCheckingLiveGps] = useState(false);
  const [sortBy, setSortBy] = useState<JourneySortKey>('earliest');
  const [resultTab, setResultTab] = useState<'direct' | 'connecting'>('direct');
  const searchAbortRef = useRef<AbortController | null>(null);
  const vehiclesRef = useRef<VehicleObservation[]>(vehicles);
  vehiclesRef.current = vehicles;
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeCardKey, setActiveCardKey] = useState<string | null>(null);
  const [focusedRouteId, setFocusedRouteId] = useState<string | null>(null);
  const [endpointMarkers, setEndpointMarkers] = useState<{
    origin: { longitude: number; latitude: number; label: string };
    destination: { longitude: number; latitude: number; label: string };
  } | null>(null);
  const [motionFlags, setMotionFlags] = useState<{
    isInterpolated: boolean;
    isRoadMatched: boolean;
  }>({ isInterpolated: false, isRoadMatched: false });

  useEffect(() => {
    void ensureStopsIndexLoaded();
  }, []);

  useEffect(() => {
    if (!fromDropdownAllowed || fromQuery.trim().length < 1 || selectedFrom?.stopName === fromQuery) {
      setFromOptions([]);
      setFromLoading(false);
      return;
    }
    let active = true;
    setFromLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const list = await searchStops(fromQuery, 10);
        if (active) setFromOptions(list);
      } catch {
        if (active) setFromOptions([]);
      } finally {
        if (active) setFromLoading(false);
      }
    }, 60);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [fromQuery, fromDropdownAllowed, selectedFrom?.stopName]);

  useEffect(() => {
    if (!toDropdownAllowed || toQuery.trim().length < 1 || selectedTo?.stopName === toQuery) {
      setToOptions([]);
      setToLoading(false);
      return;
    }
    let active = true;
    setToLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const list = await searchStops(toQuery, 10);
        if (active) setToOptions(list);
      } catch {
        if (active) setToOptions([]);
      } finally {
        if (active) setToLoading(false);
      }
    }, 60);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [toQuery, toDropdownAllowed, selectedTo?.stopName]);

  const runSearch = async (overrideFrom?: string, overrideTo?: string) => {
    const cleanFrom = (overrideFrom ?? fromQuery).trim();
    const cleanTo = (overrideTo ?? toQuery).trim();
    if (!cleanFrom || !cleanTo) return;

    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setIsLoading(true);
    setSearchStage('Finding direct buses...');
    setFindingConnecting(false);
    setCheckingLiveGps(false);
    setErrorMsg(null);
    setJourneys([]);
    setJourneyCounts(null);
    setResultTab('direct');
    setFromDropdownAllowed(false);
    setToDropdownAllowed(false);
    setFromOptions([]);
    setToOptions([]);
    setActiveCardKey(null);
    setFocusedRouteId(null);
    onClearRouteOverlay();

    try {
      let fromStopObj = overrideFrom ? null : selectedFrom;
      let toStopObj = overrideTo ? null : selectedTo;

      const resolveOne = async (
        existing: StopSummary | null,
        rawQuery: string,
      ): Promise<StopSummary | null> => {
        if (existing) return existing;
        const local = await resolveStopLocally(undefined, rawQuery);
        if (local) return local;
        const matches = await searchStops(rawQuery, 5).catch(() => []);
        return matches[0] ?? null;
      };

      const [resolvedFrom, resolvedTo] = await Promise.all([
        resolveOne(fromStopObj, cleanFrom),
        resolveOne(toStopObj, cleanTo),
      ]);
      if (controller.signal.aborted) return;

      fromStopObj = resolvedFrom;
      toStopObj = resolvedTo;
      if (!overrideFrom && fromStopObj) setSelectedFrom(fromStopObj);
      if (!overrideTo && toStopObj) setSelectedTo(toStopObj);

      if (fromStopObj && toStopObj) {
        setEndpointMarkers({
          origin: {
            longitude: fromStopObj.longitude,
            latitude: fromStopObj.latitude,
            label: fromStopObj.stopName,
          },
          destination: {
            longitude: toStopObj.longitude,
            latitude: toStopObj.latitude,
            label: toStopObj.stopName,
          },
        });
      } else {
        setEndpointMarkers(null);
      }

      const res = await fetchJourneySearchProgressive(
        fromStopObj?.stopId ?? cleanFrom,
        toStopObj?.stopId ?? cleanTo,
        fromStopObj?.stopName ?? cleanFrom,
        toStopObj?.stopName ?? cleanTo,
        journeyDate,
        {
          onStage: (lbl) => {
            if (controller.signal.aborted) return;
            setSearchStage(lbl);
            if (lbl === 'Checking live GPS...') setCheckingLiveGps(true);
            if (lbl === 'Finding connecting journeys...') setFindingConnecting(true);
          },
          onDirectReady: (partial) => {
            if (controller.signal.aborted) return;
            setJourneys([...partial.directOptions, ...partial.transferOptions]);
            setJourneyCounts(partial.counts);
            setCalendarReliability(partial.calendarReliability || 'single_daily_unconfirmed');
            setIsLoading(false);
            setCheckingLiveGps(true);
            setFindingConnecting(partial.transferOptions.length === 0);
            setSearchStage(null);
          },
        },
        controller.signal,
        vehiclesRef.current,
      );
      if (controller.signal.aborted) return;
      setJourneys([...res.directOptions, ...res.transferOptions]);
      setJourneyCounts(res.counts);
      setCalendarReliability(res.calendarReliability || 'single_daily_unconfirmed');
      setSearchStage(null);
      setCheckingLiveGps(false);
      setFindingConnecting(false);
    } catch (err) {
      if (controller.signal.aborted) return;
      setErrorMsg(err instanceof Error ? err.message : SCHEDULE_UNAVAILABLE_ERROR);
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false);
        setSearchStage(null);
        setCheckingLiveGps(false);
        setFindingConnecting(false);
      }
    }
  };

  const sortOptions = (list: JourneyOption[]): JourneyOption[] => {
    return [...list].sort((a, b) => {
      if (sortBy === 'duration') {
        const da = a.totalDurationMinutes ?? 99999;
        const db = b.totalDurationMinutes ?? 99999;
        if (da !== db) return da - db;
        return parseDepSec(a) - parseDepSec(b);
      }
      if (sortBy === 'category') {
        const ca = a.legs[0]?.busCategory ?? 'zzz';
        const cb = b.legs[0]?.busCategory ?? 'zzz';
        if (ca !== cb) return ca.localeCompare(cb);
        return parseDepSec(a) - parseDepSec(b);
      }
      return parseDepSec(a) - parseDepSec(b);
    });
  };

  const directOptions = useMemo(
    () => sortOptions((journeys ?? []).filter((o) => o.kind === 'direct')),
    [journeys, sortBy],
  );
  const transferOptions = useMemo(
    () => sortOptions((journeys ?? []).filter((o) => o.kind === 'transfer')),
    [journeys, sortBy],
  );

  // Filter live map buses to the selected route when highlighting a journey result, or show statewide buses otherwise
  const mapVehicles = useMemo(() => {
    if (!focusedRouteId) return vehicles;
    const associated = vehicles.filter(
      (v) => v.routeId === focusedRouteId || (selectedBus && v.vehicleId === selectedBus.vehicleId),
    );
    return associated.length > 0 ? associated : vehicles;
  }, [vehicles, focusedRouteId, selectedBus]);

  const associatedLiveCount = useMemo(() => {
    if (!focusedRouteId) return 0;
    return vehicles.filter((v) => v.routeId === focusedRouteId).length;
  }, [vehicles, focusedRouteId]);

  const vehicleMap = useMemo(() => {
    const map = new Map<string, VehicleObservation>();
    for (const v of vehicles) {
      map.set(v.vehicleId, v);
    }
    return map;
  }, [vehicles]);

  const routeCategoryMap = useMemo(() => {
    const buckets = new Map<string, Set<BusCategory>>();
    for (const v of vehicles) {
      if (!v.routeId) continue;
      const cat = normalizeBusType(v.rawServiceType ?? v.busCategory, {
        electric: v.busCategory === 'electric',
      });
      if (cat === 'unclassified') continue;
      let set = buckets.get(v.routeId);
      if (!set) {
        set = new Set<BusCategory>();
        buckets.set(v.routeId, set);
      }
      set.add(cat);
    }
    const resolved = new Map<string, BusCategory>();
    for (const [routeId, cats] of buckets.entries()) {
      if (cats.size === 1) {
        const only = cats.values().next().value;
        if (only) resolved.set(routeId, only);
      }
    }
    return resolved;
  }, [vehicles]);

  return (
    <div className="flex h-full flex-1 flex-col min-h-0 overflow-hidden bg-bv-bg">
      {/* Horizontal Search Panel — overflow-visible ensures autocomplete dropdowns never clip */}
      <section
        aria-label={t(language, 'navJourney')}
        className="z-30 w-full shrink-0 overflow-visible border-b border-bv-border bg-bv-surface px-3 py-3 xl:px-5"
      >
        <div className="mx-auto w-full max-w-7xl min-w-0">
          <div className="grid w-full min-w-0 grid-cols-1 gap-2 md:grid-cols-[minmax(0,1fr)_36px_minmax(0,1fr)_136px_auto] xl:grid-cols-[minmax(0,1fr)_40px_minmax(0,1fr)_160px_auto] md:items-end">
            <div className="min-w-0">
              <label
                htmlFor="jf-from-input"
                className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-bv-muted"
              >
                {t(language, 'fromStopLabel')}
              </label>
              <StopAutocomplete
                id="jf-from-input"
                language={language}
                value={fromQuery}
                placeholder={t(language, 'originStopPlaceholder')}
                options={fromOptions}
                isLoading={fromLoading}
                isOpen={fromDropdownAllowed}
                onFocusOpen={() => {
                  void ensureStopsIndexLoaded();
                  setFromDropdownAllowed(true);
                }}
                onBlurClose={() => setFromDropdownAllowed(false)}
                onChangeValue={(val) => {
                  setFromQuery(val);
                  setSelectedFrom(null);
                  setFromDropdownAllowed(true);
                }}
                onClear={() => {
                  setFromQuery('');
                  setSelectedFrom(null);
                  setFromOptions([]);
                  setFromDropdownAllowed(true);
                }}
                onSelectStop={(stop) => {
                  setSelectedFrom(stop);
                  setFromQuery(stop.stopName);
                  setFromDropdownAllowed(false);
                  setFromOptions([]);
                }}
                compact
              />
            </div>

            <div className="flex justify-center md:pb-0.5">
              <button
                type="button"
                aria-label={t(language, 'swapStops')}
                title={t(language, 'swapStops')}
                onClick={() => {
                  const prevStop = selectedFrom;
                  const prevQ = fromQuery;
                  setFromDropdownAllowed(false);
                  setToDropdownAllowed(false);
                  setFromOptions([]);
                  setToOptions([]);
                  setSelectedFrom(selectedTo);
                  setFromQuery(toQuery);
                  setSelectedTo(prevStop);
                  setToQuery(prevQ);
                }}
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-bv-border bg-bv-bg text-[#B83208] hover:border-[#B83208] hover:bg-[#FCE1D6]"
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="min-w-0">
              <label
                htmlFor="jf-to-input"
                className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-bv-muted"
              >
                {t(language, 'toStopLabel')}
              </label>
              <StopAutocomplete
                id="jf-to-input"
                language={language}
                value={toQuery}
                placeholder={t(language, 'destStopPlaceholder')}
                options={toOptions}
                isLoading={toLoading}
                isOpen={toDropdownAllowed}
                onFocusOpen={() => {
                  void ensureStopsIndexLoaded();
                  setToDropdownAllowed(true);
                }}
                onBlurClose={() => setToDropdownAllowed(false)}
                onChangeValue={(val) => {
                  setToQuery(val);
                  setSelectedTo(null);
                  setToDropdownAllowed(true);
                }}
                onClear={() => {
                  setToQuery('');
                  setSelectedTo(null);
                  setToOptions([]);
                  setToDropdownAllowed(true);
                }}
                onSelectStop={(stop) => {
                  setSelectedTo(stop);
                  setToQuery(stop.stopName);
                  setToDropdownAllowed(false);
                  setToOptions([]);
                }}
                compact
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="jf-date-input"
                className="mb-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-bv-muted"
              >
                <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{t(language, 'journeyDateLabel')}</span>
              </label>
              <input
                id="jf-date-input"
                name="jf-date"
                type="date"
                value={journeyDate}
                min={todayIso}
                onChange={(e) => setJourneyDate(e.target.value || todayIso)}
                className="h-10 w-full min-w-0 rounded-lg border border-bv-border bg-bv-bg px-2 text-xs sm:text-sm font-medium text-bv-text focus:border-[#B83208] focus:bg-bv-surface focus:outline-none"
              />
            </div>

            <button
              type="button"
              disabled={!fromQuery.trim() || !toQuery.trim() || isLoading}
              onClick={() => void runSearch()}
              className="flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-[12px] bg-[#B83208] px-3.5 xl:px-5 text-xs sm:text-sm font-bold text-white shadow-sm whitespace-nowrap hover:bg-[#962706] disabled:opacity-45"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>{t(language, 'findJourneys')}</span>
            </button>
          </div>

          {onOpenLiveRadar && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#B83208]/35 bg-[#FFF8ED] px-3.5 py-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FCE1D6] text-[#B83208]">
                  <Radio className="h-4 w-4" aria-hidden="true" />
                  <span
                    aria-hidden="true"
                    className={`absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#FFF8ED] ${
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
                  <p className="text-xs font-extrabold text-[#3D0718]">
                    {t(language, 'trackLiveBtn')} · {t(language, 'scopeAllBuses')}
                  </p>
                  <p className="truncate text-[11px] font-medium text-[#65564F]">
                    {connectionState === 'online' && liveStats
                      ? language === 'te'
                        ? `ఆంధ్రప్రదేశ్‌ అంతటా కదులుతున్న బస్సులు: ${liveStats.movingVehicles.toLocaleString()}`
                        : `Live statewide tracking across Andhra Pradesh · ${liveStats.movingVehicles.toLocaleString()} ${t(language, 'movingBusesLabel')}`
                      : connectionState === 'degraded' || connectionState === 'reconnecting'
                        ? t(language, 'feedLastKnown')
                        : connectionState === 'loading'
                          ? t(language, 'feedLoading')
                          : t(language, 'friendlyGpsUnavailable')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenLiveRadar}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-[10px] bg-[#B83208] px-3.5 text-xs font-bold text-white shadow-sm hover:bg-[#962706]"
              >
                <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t(language, 'trackLiveBtn')}</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Main Split Workspace: Centered Map-Free Landing before search; Left 40% Results / Right 60% Interactive Map after search */}
      <div className="flex flex-1 flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden">
        {/* Left Results Column (expands cleanly across centered workspace on empty homepage) */}
        <section
          aria-label="Available bus services"
          className={`flex w-full shrink-0 flex-col bg-bv-bg lg:overflow-y-auto p-3 sm:p-4 space-y-3 ${
            journeys === null && !isLoading && !routeOverlay && !selectedBus
              ? 'lg:flex-1 lg:mx-auto lg:max-w-3xl'
              : 'lg:shrink lg:h-full lg:w-[40%] lg:min-w-[390px] lg:max-w-[540px] border-b lg:border-b-0 lg:border-r border-bv-border'
          }`}
        >
          {journeyDate !== todayIso && journeys !== null && (
            <div className="rounded-lg border border-bv-border bg-bv-surface px-3 py-2 text-[11px] font-medium text-bv-muted">
              {t(language, 'futureDateScheduleNote')}
            </div>
          )}

          {errorMsg && (
            <ErrorBanner
              message={errorMsg}
              retryLabel={language === 'te' ? 'మళ్ళీ ప్రయత్నించండి' : 'Retry'}
              onRetry={() => void runSearch()}
            />
          )}

          {(searchStage || checkingLiveGps || findingConnecting) && (
            <div className="flex flex-wrap items-center gap-2">
              {searchStage && <BackgroundUpdatingPill label={searchStage} />}
              {checkingLiveGps && searchStage !== 'Checking live GPS...' && (
                <BackgroundUpdatingPill label="Checking live GPS..." />
              )}
              {findingConnecting && searchStage !== 'Finding connecting journeys...' && (
                <BackgroundUpdatingPill label="Finding connecting journeys..." />
              )}
            </div>
          )}

          {isLoading ? (
            <div className="space-y-2.5">
              {!searchStage && <BackgroundUpdatingPill label="Finding direct buses..." />}
              <ResultCardListSkeleton count={3} />
            </div>
          ) : journeys === null ? (
            <div className="space-y-3">
              <CountrysideHero compact language={language} />
              {savedItems.length > 0 && (
                <div className="rounded-[16px] border border-bv-border bg-bv-surface p-3.5 space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#B83208]">
                    {t(language, 'navSaved')} ({savedItems.length})
                  </p>
                  <div className="grid grid-cols-1 gap-2">
                    {savedItems.slice(0, 4).map((item) => {
                      const busMatch =
                        item.kind === 'bus' && item.id.startsWith('bus:')
                          ? vehicleMap.get(item.id.slice(4)) ?? null
                          : null;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            if (item.kind === 'journey' && item.fromName && item.toName) {
                              setFromQuery(item.fromName);
                              setToQuery(item.toName);
                              void runSearch(item.fromName, item.toName);
                            } else {
                              onSelectSavedItem?.(item);
                            }
                          }}
                          className="flex min-h-[44px] items-center justify-between gap-2 rounded-xl border border-bv-border bg-bv-bg px-3 py-2 text-left text-xs hover:border-[#B83208]"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-bold text-bv-text">{item.label}</p>
                            <p className="truncate text-[11px] text-bv-muted">{item.subtitle}</p>
                          </div>
                          {busMatch && (
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                busMatch.freshness === 'fresh'
                                  ? 'bg-emerald-100 text-[#15803D]'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {busMatch.freshness === 'fresh'
                                ? t(language, 'freshLabel')
                                : t(language, 'feedLastKnown')}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="rounded-[16px] border border-bv-border bg-bv-surface p-4">
                <h2 className="text-sm font-bold text-bv-text">{t(language, 'navJourney')}</h2>
                <p className="mt-1 text-xs leading-relaxed text-bv-muted">
                  {language === 'te'
                    ? 'ఆంధ్రప్రదేశ్ అంతటా ఉన్న ఏపీఎస్‌ఆర్‌టీసీ బస్సు స్టాప్‌ల మధ్య డైరెక్ట్ మరియు కనెక్టింగ్ బస్సులు, సమయాలు మరియు లైవ్ జీపీఎస్ ట్రాకింగ్ వివరాలను చూడండి.'
                    : 'Search any APSRTC origin and destination across Andhra Pradesh (English, alternate spellings, or Telugu stop names) to view scheduled direct & connecting buses and track active trips live.'}
                </p>
                <div className="mt-3">
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-bv-muted">
                    {t(language, 'popularSearchesLabel')}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_ROUTES.map((pair) => (
                      <button
                        key={`${pair.from}-${pair.to}`}
                        type="button"
                        onClick={() => {
                          setFromDropdownAllowed(false);
                          setToDropdownAllowed(false);
                          setFromOptions([]);
                          setToOptions([]);
                          setFromQuery(pair.from);
                          setToQuery(pair.to);
                          setSelectedFrom(null);
                          setSelectedTo(null);
                          void runSearch(pair.from, pair.to);
                        }}
                        className="rounded-lg border border-bv-border bg-bv-bg px-2.5 py-1.5 text-xs font-semibold text-bv-text hover:border-[#B83208] hover:text-[#B83208]"
                      >
                        {pair.from} → {pair.to}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : journeys.length === 0 ? (
            errorMsg ? null : (
              <EmptyState
                title={t(language, 'noResultsTitle')}
                body={t(language, 'noJourneysFound')}
              />
            )
          ) : (
            <>
              {/* Sort & Reconciled Availability Count Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-bv-border bg-bv-surface px-3 py-2">
                <span className="text-xs font-bold text-bv-text">
                  {(() => {
                    let liveDirect = 0;
                    let schedDirect = 0;
                    let unconfDirect = 0;
                    for (const opt of directOptions) {
                      const hasLiveMatch = opt.legs.some(
                        (l) => l.liveVehicleId && vehicleMap.get(l.liveVehicleId)?.freshness === 'fresh',
                      );
                      if (hasLiveMatch || opt.availabilityStatus === 'LIVE_APPROACHING') {
                        liveDirect += 1;
                      } else if (opt.availabilityStatus === 'SCHEDULED' || opt.availabilityStatus === 'DELAYED') {
                        schedDirect += 1;
                      } else {
                        unconfDirect += 1;
                      }
                    }
                    return `${liveDirect} live · ${schedDirect} scheduled · ${unconfDirect} unconfirmed · ${transferOptions.length} ${language === 'te' ? 'కనెక్టింగ్' : 'connecting'}`;
                  })()}
                </span>
                <div className="flex items-center gap-1">
                  {(
                    [
                      ['earliest', t(language, 'sortEarliest')],
                      ['duration', t(language, 'sortDuration')],
                      ['category', t(language, 'sortCategory')],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSortBy(key)}
                      className={`rounded-md px-2 py-1 text-[10px] font-semibold transition-colors ${
                        sortBy === key
                          ? 'bg-[#B83208] text-white'
                          : 'text-bv-muted hover:bg-bv-bg hover:text-bv-text'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {calendarReliability === 'single_daily_unconfirmed' &&
                journeyCounts &&
                journeyCounts.unconfirmedTimetableCount > 0 && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50/90 px-3 py-2 text-[11px] text-amber-900">
                    {t(language, 'unconfirmedCalendarNotice')}
                  </div>
                )}

              {focusedRouteId && associatedLiveCount > 0 && (
                <div className="flex items-center justify-between rounded-lg border border-emerald-200 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 px-3 py-1.5 text-xs text-[#16A34A] dark:text-emerald-300">
                  <span className="font-semibold">
                    {associatedLiveCount} {t(language, 'associatedBusesLabel')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setFocusedRouteId(null)}
                    className="text-[11px] font-bold underline"
                  >
                    Show all buses
                  </button>
                </div>
              )}

              {/* Dedicated Direct Buses vs Connecting Journeys Tabs */}
              <div role="tablist" aria-label="Journey type tabs" className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  role="tab"
                  aria-selected={resultTab === 'direct'}
                  onClick={() => setResultTab('direct')}
                  className={`min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                    resultTab === 'direct'
                      ? 'border-[#B83208] bg-[#B83208] text-white'
                      : 'border-bv-border bg-bv-surface text-bv-text hover:border-[#B83208]'
                  }`}
                >
                  {language === 'te' ? 'నేరుగా వెళ్లే బస్సులు' : 'Direct Buses'} ({directOptions.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={resultTab === 'connecting'}
                  onClick={() => setResultTab('connecting')}
                  className={`min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                    resultTab === 'connecting'
                      ? 'border-[#B83208] bg-[#B83208] text-white'
                      : 'border-bv-border bg-bv-surface text-bv-text hover:border-[#B83208]'
                  }`}
                >
                  {language === 'te' ? 'బస్సు మారాల్సిన ప్రయాణాలు' : 'Connecting Journeys'} ({transferOptions.length})
                </button>
              </div>

              {/* Direct Services Tab */}
              {resultTab === 'direct' ? (
                directOptions.length > 0 ? (
                  <section className="space-y-2">
                    <ul className="space-y-2.5">
                      {directOptions.map((opt, idx) => {
                        const cardKey = `d-${idx}-${opt.legs.map((l) => l.tripId).join('-')}`;
                        return (
                          <JourneyResultCard
                            key={cardKey}
                            language={language}
                            option={opt}
                            isSelected={activeCardKey === cardKey}
                            vehicleMap={vehicleMap}
                            routeCategoryMap={routeCategoryMap}
                            onViewRoute={(leg) => {
                              setActiveCardKey(cardKey);
                              setFocusedRouteId(leg.routeId || null);
                              onViewJourneyRoute(leg.tripId, leg.routeId, leg);
                            }}
                            onTrackLive={(vid, leg) => {
                              setActiveCardKey(cardKey);
                              setFocusedRouteId(leg.routeId || null);
                              onTrackLiveJourneyBus(vid, leg.tripId, leg.routeId, leg);
                            }}
                          />
                        );
                      })}
                    </ul>
                  </section>
                ) : (
                  <div className="space-y-2">
                    <EmptyState
                      title={t(language, 'friendlyNoDirect')}
                      body={
                        transferOptions.length > 0
                          ? language === 'te'
                            ? `నేరుగా బస్సులు లేవు. ${transferOptions.length} కనెక్టింగ్ ప్రయాణాలు అందుబాటులో ఉన్నాయి.`
                            : `No direct buses found. Switch to Connecting Journeys (${transferOptions.length}) to see transfer options.`
                          : t(language, 'noJourneysFound')
                      }
                    />
                    {transferOptions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setResultTab('connecting')}
                        className="flex min-h-[40px] w-full items-center justify-center rounded-xl border border-[#B83208] bg-[#FCE1D6] text-xs font-bold text-[#B83208]"
                      >
                        {language === 'te'
                          ? `కనెక్టింగ్ ప్రయాణాలు చూడండి (${transferOptions.length})`
                          : `View Connecting Journeys (${transferOptions.length})`}
                      </button>
                    )}
                  </div>
                )
              ) : transferOptions.length > 0 ? (
                <section className="space-y-2">
                  <ul className="space-y-2.5">
                    {transferOptions.map((opt, idx) => {
                      const cardKey = `t-${idx}-${opt.legs.map((l) => l.tripId).join('-')}`;
                      return (
                        <JourneyResultCard
                          key={cardKey}
                          language={language}
                          option={opt}
                          isSelected={activeCardKey === cardKey}
                          vehicleMap={vehicleMap}
                          routeCategoryMap={routeCategoryMap}
                          onViewRoute={(leg) => {
                            setActiveCardKey(cardKey);
                            setFocusedRouteId(leg.routeId || null);
                            onViewJourneyRoute(leg.tripId, leg.routeId, leg);
                          }}
                          onTrackLive={(vid, leg) => {
                            setActiveCardKey(cardKey);
                            setFocusedRouteId(leg.routeId || null);
                            onTrackLiveJourneyBus(vid, leg.tripId, leg.routeId, leg);
                          }}
                        />
                      );
                    })}
                  </ul>
                </section>
              ) : (
                <EmptyState
                  title={t(language, 'noResultsTitle')}
                  body={t(language, 'noJourneysFound')}
                />
              )}

              <div className="flex items-center justify-between gap-2 rounded-xl border border-bv-border bg-bv-surface px-3 py-2 text-[11px]">
                <span className="text-bv-muted">{t(language, 'officialBookingCta')}</span>
                <a
                  href="https://www.apsrtconline.in/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 font-bold text-[#B83208] hover:underline"
                >
                  <span>apsrtconline.in</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
            </>
          )}
        </section>

        {/* Right 60% Interactive Map Column (rendered after search or selection so homepage stays clean) */}
        {(journeys !== null || isLoading || routeOverlay !== null || selectedBus !== null) && (
        <section
          aria-label={t(language, 'mapStageTitle')}
          className="relative h-[340px] shrink-0 lg:h-full lg:flex-1 lg:min-h-0"
        >
          <Suspense fallback={<LoadingSkeleton label={t(language, 'mapLoading')} theme={theme} />}>
            <RadarViewport
              ref={mapRef}
              language={language}
              theme={theme}
              viewMode={viewMode}
              vehicles={mapVehicles}
              totalUnfilteredCount={vehicles.length}
              selectedVehicleId={selectedBus?.vehicleId ?? null}
              routeOverlay={routeOverlay}
              endpointMarkers={endpointMarkers}
              routeFitToken={routeFitToken}
              rangeCenter={rangeCenter}
              isFollowing={isFollowing}
              usingCachedSnapshot={usingCachedSnapshot}
              feedErrorMessage={feedErrorMessage}
              statusMessage={statusMessage}
              onSelectVehicle={onSelectBusById}
              onStopFollowing={onStopFollowing}
              onClearRouteOverlay={() => {
                setFocusedRouteId(null);
                onClearRouteOverlay();
              }}
              onClearFilters={() => setFocusedRouteId(null)}
              onRetryFeed={onRetryFeed}
              onOpenAttribution={onOpenAttribution}
              onMotionFlagsChange={setMotionFlags}
            />
          </Suspense>

          <div className="absolute right-3 top-3 z-20">
            <MapControls
              language={language}
              viewMode={viewMode}
              onToggleViewMode={onToggleViewMode}
              onZoomIn={() => mapRef.current?.zoomIn()}
              onZoomOut={() => mapRef.current?.zoomOut()}
              onLocate={onLocate}
              onResetView={onResetMap}
            />
          </div>

          {selectedBus && (
            <div className="fixed inset-x-3 bottom-16 z-30 flex justify-center lg:absolute lg:inset-x-auto lg:bottom-4 lg:left-4 lg:z-20 lg:block lg:w-[370px] lg:max-w-[calc(100%-2rem)]">
              <SelectedBusCard
                language={language}
                bus={selectedBus}
                busRoute={selectedBusRoute}
                delayPrediction={delayPrediction}
                isFollowing={isFollowing}
                isSaved={isSaved}
                isInterpolated={motionFlags.isInterpolated}
                isRoadMatched={motionFlags.isRoadMatched}
                usingCachedSnapshot={usingCachedSnapshot}
                onToggleFollow={onToggleFollow}
                onToggleSave={onToggleSaveBus}
                onViewTransitExplorer={onOpenTransitExplorer}
                onOpen3DCoach={onOpen3DCoach}
                onClose={onClearSelection}
              />
            </div>
          )}
        </section>
        )}
      </div>
    </div>
  );
}

function JourneyResultCard({
  language,
  option,
  isSelected,
  vehicleMap,
  routeCategoryMap,
  onViewRoute,
  onTrackLive,
}: {
  language: Language;
  option: JourneyOption;
  isSelected: boolean;
  vehicleMap: Map<string, VehicleObservation>;
  routeCategoryMap: Map<string, BusCategory>;
  onViewRoute: (leg: JourneyLeg) => void;
  onTrackLive: (vehicleId: string | null, leg: JourneyLeg) => void;
}) {
  const [expanded, setExpanded] = useState(option.legs.length > 1);
  const unknown = t(language, 'unknownValue');
  const firstBusLeg = option.legs.find((l) => l.mode !== 'walk') ?? option.legs[0];
  const durText = formatDuration(option.totalDurationMinutes, t(language, 'minutesShort'));
  const matchedVehicle = firstBusLeg?.liveVehicleId ? vehicleMap.get(firstBusLeg.liveVehicleId) : undefined;
  const hasAnyLive = option.legs.some(
    (l) => Boolean(l.liveVehicleId) && (vehicleMap.size === 0 || vehicleMap.has(l.liveVehicleId!)),
  );
  const arrivalInfo = matchedVehicle
    ? computeVerifiedArrivalCountdown(matchedVehicle, null, null, false, language)
    : null;
  const rawFromLeg = normalizeBusType(firstBusLeg?.busCategory);
  const rawFromVehicle = matchedVehicle
    ? normalizeBusType(matchedVehicle.rawServiceType ?? matchedVehicle.busCategory, {
        electric: matchedVehicle.busCategory === 'electric',
      })
    : 'unclassified';
  const normCat =
    rawFromVehicle !== 'unclassified'
      ? rawFromVehicle
      : rawFromLeg !== 'unclassified'
        ? rawFromLeg
        : (firstBusLeg?.routeId && routeCategoryMap.get(firstBusLeg.routeId)) || 'unclassified';
  const badgeStyle = getBusBadgeColor(normCat);
  const amenities = getBusAmenities(normCat, matchedVehicle?.ac, matchedVehicle?.seatsTotal, language);

  return (
    <li
      className={`rounded-[16px] border bg-bv-surface p-3.5 shadow-sm transition-colors ${
        isSelected
          ? 'border-[#B83208] ring-2 ring-[#B83208]/20'
          : 'border-bv-border hover:border-[#B83208]/50'
      }`}
    >
      {/* Header Badges + Actual Category Photo */}
      <div className="flex items-start gap-3">
        <BusPhoto
          category={normCat}
          rawServiceType={matchedVehicle?.rawServiceType}
          language={language}
          className="h-[72px] w-[72px] shrink-0 rounded-[10px]"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-start justify-between gap-2 text-xs">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-bv-text">
                {safeCategoryLabel(language, normCat)}
              </p>
              <p className="truncate text-[11px] font-semibold text-bv-muted">
                {firstBusLeg && (firstBusLeg.serviceNumber || firstBusLeg.shortName)
                  ? `APSRTC · Service ${firstBusLeg.serviceNumber || firstBusLeg.shortName}`
                  : 'APSRTC Service'}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {durText && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-bv-text">
                  <Clock className="h-3.5 w-3.5 text-[#B83208]" aria-hidden="true" />
                  {durText}
                </span>
              )}
              <button
                type="button"
                onClick={() => setExpanded((p) => !p)}
                aria-label="Toggle leg details"
                className="flex h-6 w-6 items-center justify-center rounded border border-bv-border text-bv-muted md:hidden"
              >
                {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span
              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badgeStyle.bg} ${badgeStyle.text} ${badgeStyle.border}`}
            >
              {amenities.classLabel ?? safeCategoryLabel(language, normCat)}
            </span>
            {amenities.acLabel && (
              <span className="rounded border border-bv-border bg-bv-bg px-1.5 py-0.5 text-[10px] font-semibold text-bv-text">
                {amenities.acLabel}
              </span>
            )}
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                option.kind === 'direct'
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 text-[#16A34A] dark:text-emerald-300'
                  : 'bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300'
              }`}
            >
              {option.kind === 'direct'
                ? t(language, 'directTrip')
                : (() => {
                    const transfers = Math.max(
                      1,
                      option.legs.filter((l) => l.mode !== 'walk').length - 1,
                    );
                    return transfers === 1
                      ? t(language, 'oneTransfer')
                      : language === 'te'
                        ? `${transfers} మార్పులు`
                        : `${transfers} Transfers`;
                  })()}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                hasAnyLive
                  ? 'border-emerald-200 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 text-[#16A34A] dark:text-emerald-300'
                  : (option.availabilityStatus as AvailabilityStatus) === 'SCHEDULED'
                    ? 'border-blue-200 bg-blue-50 text-[#0645E8]'
                    : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              <Radio className="h-2.5 w-2.5" aria-hidden="true" />
              <span>
                {hasAnyLive
                  ? t(language, 'statusLiveApproaching')
                  : option.availabilityStatus === 'SCHEDULED'
                    ? t(language, 'statusScheduled')
                    : t(language, 'statusScheduledUnconfirmed')}
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* Primary Leg Summary */}
      {firstBusLeg && (
        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-bv-border pt-2 text-xs">
          <div className="min-w-0">
            <p className="truncate font-semibold text-bv-text">
              {firstBusLeg.fromStopName} → {option.legs[option.legs.length - 1]?.toStopName || firstBusLeg.toStopName}
            </p>
            <p className="truncate text-[11px] text-bv-muted">
              {firstBusLeg.longName}
              {firstBusLeg.delaySeconds !== null && firstBusLeg.delaySeconds !== undefined
                ? ` · ${
                    Math.abs(Math.round(firstBusLeg.delaySeconds / 60)) <= 1
                      ? t(language, 'delayOnTime')
                      : `${Math.round(firstBusLeg.delaySeconds / 60) > 0 ? '+' : ''}${Math.round(firstBusLeg.delaySeconds / 60)} min delay`
                  }`
                : ''}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <div className="font-bold text-[#B83208] dark:text-[#F4A261]">
              {formatClock(firstBusLeg.departureTime) ?? unknown} →{' '}
              {formatClock(option.legs[option.legs.length - 1]?.arrivalTime ?? firstBusLeg.arrivalTime) ?? unknown}
            </div>
            {arrivalInfo?.isLiveSupported && arrivalInfo.isEstimated && (
              <p className="text-[10px] font-bold text-[#15803D]">{arrivalInfo.primaryText}</p>
            )}
          </div>
        </div>
      )}

      {/* Detailed Legs (always on desktop or expanded on mobile) */}
      <div className={`${expanded ? 'block' : 'hidden md:block'} mt-2.5 space-y-2`}>
        {option.legs.map((leg, i) => (
          <div
            key={`${leg.tripId}-${i}`}
            className="rounded-lg border border-bv-border bg-bv-bg p-2.5 text-xs space-y-1.5"
          >
            {leg.mode === 'walk' ? (
              <p className="text-bv-muted">
                {leg.fromStopName} · {leg.longName}
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5">
                    {(leg.serviceNumber || leg.shortName) && (
                      <span className="rounded bg-[#B83208] px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {leg.serviceNumber || leg.shortName}
                      </span>
                    )}
                    <span className="font-semibold text-bv-text">
                      {leg.fromStopName} → {leg.toStopName}
                    </span>
                  </div>
                  <span className="text-[11px] font-semibold text-bv-text">
                    {formatClock(leg.departureTime) ?? unknown} –{' '}
                    {formatClock(leg.arrivalTime) ?? unknown}
                    {leg.stopCount > 0 ? ` · ${leg.stopCount} ${t(language, 'stopsShortLabel')}` : ''}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {(() => {
                    const matchedLegVehicle =
                      leg.liveVehicleId && (vehicleMap.size === 0 || vehicleMap.has(leg.liveVehicleId))
                        ? vehicleMap.get(leg.liveVehicleId) ?? null
                        : null;
                    const hasTrackableLive = Boolean(leg.liveVehicleId) && (vehicleMap.size === 0 || Boolean(matchedLegVehicle));
                    const isFreshLeg = matchedLegVehicle ? matchedLegVehicle.freshness === 'fresh' : hasTrackableLive;
                    return (
                      <button
                        type="button"
                        onClick={() => onTrackLive(hasTrackableLive ? leg.liveVehicleId! : null, leg)}
                        className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                          isFreshLeg
                            ? 'bg-[#B83208] text-white hover:bg-[#962706]'
                            : hasTrackableLive
                              ? 'bg-[#F97316] text-white hover:opacity-95'
                              : 'border border-[#E9DAC8] bg-[#FFF8ED] text-[#65564F] hover:border-[#B83208] hover:text-[#B83208]'
                        }`}
                      >
                        <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {t(language, 'trackLiveBtn')}
                          {hasTrackableLive && leg.liveSpeedKmh != null
                            ? ` (${leg.liveSpeedKmh.toFixed(0)} km/h)`
                            : !hasTrackableLive
                              ? ` · ${language === 'te' ? 'షెడ్యూల్' : 'Schedule'}`
                              : ''}
                        </span>
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => onViewRoute(leg)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#B83208]/45 bg-bv-surface px-2.5 py-1.5 text-[11px] font-semibold text-[#B83208] dark:text-[#F4A261] hover:bg-[#FCE1D6]"
                  >
                    <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t(language, 'showRouteBtn')}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        ))}

        {option.kind === 'transfer' && option.transferWaitMinutes !== null && (
          <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
            {option.transferWaitMinutes} {t(language, 'minutesShort')} {t(language, 'transferWait')}
          </p>
        )}
      </div>
    </li>
  );
}
