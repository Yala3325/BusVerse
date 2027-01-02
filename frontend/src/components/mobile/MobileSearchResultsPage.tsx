import {
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Bookmark,
  Bus,
  ExternalLink,
  Navigation,
  SlidersHorizontal,
} from 'lucide-react';
import { type RefObject, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { BusPhoto } from '@/components/BusPhoto';
import type { RadarViewportHandle } from '@/components/RadarViewport';
import { BackgroundUpdatingPill, EmptyState, ErrorBanner, LoadingSkeleton, ResultCardListSkeleton } from '@/components/StateViews';
import {
  fetchJourneySearchProgressive,
  resolveStopLocally,
  SCHEDULE_UNAVAILABLE_ERROR,
  searchStops,
} from '@/services/journeyApi';
import { fetchRouteDetail, fetchTripDetail } from '@/services/routesApi';
import type {
  AvailabilityStatus,
  BusCategory,
  JourneyLeg,
  JourneyOption,
  JourneySearchCounts,
  Language,
  RouteDetail,
  SavedItem,
  StopSummary,
  VehicleObservation,
} from '@/types/transit';
import { computeVerifiedArrivalCountdown } from '@/utils/arrivalCountdown';
import {
  getBusAmenities,
  getBusCategory,
  normalizeBusType,
} from '@/utils/busCategories';
import { formatGtfsClockIst, formatIstDateHeading } from '@/utils/formatTime';
import { t } from '@/utils/i18n';
import { computeRouteArcLengths, haversineMeters } from '@/utils/roadMatch';

const RadarViewport = lazy(() => import('@/components/RadarViewport'));

interface MobileSearchResultsPageProps {
  language: Language;
  fromStopId: string;
  toStopId: string;
  fromName: string;
  toName: string;
  journeyDate: string;
  vehicles: VehicleObservation[];
  savedItems: SavedItem[];
  onBack: () => void;
  onEditSearch: () => void;
  onTrackBus: (leg: JourneyLeg) => void;
  onOpenBusDetails: (busId: string, leg?: JourneyLeg) => void;
  onToggleSaveLeg: (leg: JourneyLeg) => void;
  onToggleSaveCorridor?: (payload: {
    fromStopId: string;
    toStopId: string;
    fromName: string;
    toName: string;
  }) => void;
}

type CategoryFilterKey = 'all' | 'ac' | 'non_ac' | 'live' | BusCategory;
type ResultsSortKey = 'earliest_dep' | 'earliest_arr' | 'shortest_dur' | 'live_first';

const PRIORITY_CATEGORIES: BusCategory[] = [
  'pallevelugu',
  'express',
  'super_luxury',
  'ultra_deluxe',
  'indra',
  'garuda',
  'garuda_plus',
  'amaravathi',
  'metro_express',
  'city_ordinary',
];

function getResultsCategoryBadgeCls(category: BusCategory): string {
  switch (category) {
    case 'pallevelugu':
    case 'city_ordinary':
      return 'bg-green-100 text-green-800 border-green-300';
    case 'express':
    case 'metro_express':
      return 'bg-sky-100 text-sky-800 border-sky-300';
    case 'super_luxury':
      return 'bg-red-100 text-red-800 border-red-300';
    case 'ultra_deluxe':
      return 'bg-purple-100 text-purple-800 border-purple-300';
    case 'indra':
    case 'metro_luxury':
      return 'bg-cyan-100 text-cyan-800 border-cyan-300';
    case 'garuda':
    case 'garuda_plus':
    case 'amaravathi':
      return 'bg-amber-100 text-amber-900 border-amber-300';
    default:
      return 'bg-[#FFF9F0] text-[#360B19] border-[#E9DAC8]';
  }
}

function parseClockSeconds(raw: string | null): number {
  if (!raw) return 999_999;
  const parts = raw.split(':').map(Number);
  if (parts.length < 2 || parts.some((n) => Number.isNaN(n))) return 999_999;
  return parts[0] * 3600 + parts[1] * 60 + (parts[2] || 0);
}

function formatClock(raw: string | null): string {
  return formatGtfsClockIst(raw, '--:--');
}

function formatDuration(minutes: number | null, minShort: string): string | null {
  if (minutes === null) return null;
  if (minutes < 60) return `${minutes} ${minShort}`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatDateHeading(iso: string, language: Language): string {
  return formatIstDateHeading(iso, language);
}

function resolveOptionCategory(
  leg: JourneyLeg | undefined,
  matchedVehicle: VehicleObservation | null,
  routeCategoryMap?: Map<string, BusCategory>,
): BusCategory {
  if (matchedVehicle) {
    const fromVehicle = normalizeBusType(
      matchedVehicle.rawServiceType ?? matchedVehicle.busCategory,
      { electric: matchedVehicle.busCategory === 'electric' },
    );
    if (fromVehicle !== 'unclassified') return fromVehicle;
  }
  const fromLeg = normalizeBusType(leg?.busCategory);
  if (fromLeg !== 'unclassified') return fromLeg;
  if (leg?.routeId && routeCategoryMap) {
    const fromRoute = routeCategoryMap.get(leg.routeId);
    if (fromRoute && fromRoute !== 'unclassified') return fromRoute;
  }
  return 'unclassified';
}

function formatResultsCategoryName(category: BusCategory, language: Language): string {
  if (category === 'unclassified') {
    return language === 'te' ? 'APSRTC సర్వీస్' : 'APSRTC Service';
  }
  return getBusCategory(category, language);
}

function getAvailabilityBadgeMeta(
  status: AvailabilityStatus | undefined,
  delaySeconds: number | null | undefined,
  language: Language,
): { label: string; cls: string } {
  const effective: AvailabilityStatus = status ?? 'SCHEDULED_UNCONFIRMED';
  if (effective === 'LIVE_APPROACHING') {
    const delayed = typeof delaySeconds === 'number' && delaySeconds >= 300;
    return {
      label: delayed
        ? `${t(language, 'statusLiveApproaching')} (+${Math.round(delaySeconds / 60)}m)`
        : t(language, 'statusLiveApproaching'),
      cls: 'bg-green-100 text-[#15803D] border border-green-300',
    };
  }
  if (effective === 'DELAYED') {
    return {
      label:
        typeof delaySeconds === 'number' && delaySeconds >= 60
          ? `${t(language, 'statusDelayed')} (+${Math.round(delaySeconds / 60)}m)`
          : t(language, 'statusDelayed'),
      cls: 'bg-orange-100 text-[#B83208] border border-orange-300',
    };
  }
  if (effective === 'SCHEDULED') {
    return {
      label: t(language, 'statusScheduled'),
      cls: 'bg-blue-50 text-[#0645E8] border border-blue-200',
    };
  }
  if (effective === 'CANCELLED') {
    return {
      label: t(language, 'statusCancelled'),
      cls: 'bg-red-100 text-[#DC2626] border border-red-300',
    };
  }
  return {
    label: t(language, 'statusScheduledUnconfirmed'),
    cls: 'bg-amber-50 text-amber-900 border border-amber-300',
  };
}

/**
 * Sanchari Yatra Screen 2 — Warm Cream & Terracotta Bus Search Results (/results):
 * Maroon serif route heading + actual count + scrollable filter chips with counts +
 * responsive horizontal CSS grid cards (~46% coach photo left, category badge/timings/corridor right,
 * full-width Track (outlined) + View route (filled terracotta) action row below).
 */
export function MobileSearchResultsPage({
  language,
  fromStopId,
  toStopId,
  fromName,
  toName,
  journeyDate,
  vehicles,
  savedItems,
  onBack,
  onEditSearch,
  onTrackBus,
  onOpenBusDetails,
  onToggleSaveLeg,
  onToggleSaveCorridor,
}: MobileSearchResultsPageProps) {
  const mapRef = useRef<RadarViewportHandle>(null) as RefObject<RadarViewportHandle>;
  const mapPreviewSectionRef = useRef<HTMLElement | null>(null);
  const stateStorageKey = `sanchari_res_${fromStopId}_${toStopId}_${journeyDate}`;

  const [loading, setLoading] = useState(true);
  const [searchStage, setSearchStage] = useState<string | null>('Finding direct buses...');
  const [checkingLiveGps, setCheckingLiveGps] = useState(false);
  const [findingConnecting, setFindingConnecting] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const vehiclesRef = useRef<VehicleObservation[]>(vehicles);
  vehiclesRef.current = vehicles;
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [options, setOptions] = useState<JourneyOption[]>([]);
  const [transferOptions, setTransferOptions] = useState<JourneyOption[]>([]);
  const [counts, setCounts] = useState<JourneySearchCounts | null>(null);
  const [calendarReliability, setCalendarReliability] = useState<string>('single_daily_unconfirmed');

  const [filterKey, setFilterKey] = useState<CategoryFilterKey>(() => {
    try {
      const saved = window.sessionStorage.getItem(`${stateStorageKey}_filter`);
      return (saved as CategoryFilterKey) || 'all';
    } catch {
      return 'all';
    }
  });
  const [sortKey, setSortKey] = useState<ResultsSortKey>(() => {
    try {
      const saved = window.sessionStorage.getItem(`${stateStorageKey}_sort`);
      return (saved as ResultsSortKey) || 'earliest_dep';
    } catch {
      return 'earliest_dep';
    }
  });
  const [showAllResults, setShowAllResults] = useState(false);
  const [selectedCardIdx, setSelectedCardIdx] = useState<number>(0);
  const [resultTab, setResultTab] = useState<'direct' | 'connecting'>('direct');

  const [routeOverlay, setRouteOverlay] = useState<RouteDetail | null>(null);
  const [routeFitToken, setRouteFitToken] = useState(0);
  const [originCoord, setOriginCoord] = useState<StopSummary | null>(null);
  const [destCoord, setDestCoord] = useState<StopSummary | null>(null);
  const [selectedRouteDistanceKm, setSelectedRouteDistanceKm] = useState<number | null>(null);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(`${stateStorageKey}_filter`, filterKey);
      window.sessionStorage.setItem(`${stateStorageKey}_sort`, sortKey);
    } catch {
      // Ignore sessionStorage errors cleanly.
    }
  }, [stateStorageKey, filterKey, sortKey]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setSearchStage('Finding direct buses...');
    setCheckingLiveGps(false);
    setFindingConnecting(false);
    setErrorMsg(null);
    setOptions([]);
    setTransferOptions([]);
    setCounts(null);
    setRouteOverlay(null);
    setSelectedRouteDistanceKm(null);
    setShowAllResults(false);

    const resolveEndpoint = async (rawId: string, rawName: string): Promise<StopSummary | null> => {
      const local = await resolveStopLocally(rawId, rawName);
      if (local) return local;
      const matches = await searchStops(rawName || rawId, 3).catch(() => []);
      return matches[0] ?? null;
    };

    const resolveAndFetch = async () => {
      try {
        const [fromResolved, toResolved] = await Promise.all([
          resolveEndpoint(fromStopId, fromName),
          resolveEndpoint(toStopId, toName),
        ]);

        if (!active || controller.signal.aborted) return;

        let resolvedFromId = fromStopId;
        let resolvedToId = toStopId;
        let resolvedFromName = fromName;
        let resolvedToName = toName;

        if (fromResolved) {
          setOriginCoord(fromResolved);
          if (!resolvedFromId || resolvedFromId === resolvedFromName) {
            resolvedFromId = fromResolved.stopId;
          }
          resolvedFromName = fromResolved.stopName;
        }
        if (toResolved) {
          setDestCoord(toResolved);
          if (!resolvedToId || resolvedToId === resolvedToName) {
            resolvedToId = toResolved.stopId;
          }
          resolvedToName = toResolved.stopName;
        }

        const res = await fetchJourneySearchProgressive(
          resolvedFromId,
          resolvedToId,
          resolvedFromName,
          resolvedToName,
          journeyDate,
          {
            onStage: (lbl) => {
              if (!active || controller.signal.aborted) return;
              setSearchStage(lbl);
              if (lbl === 'Checking live GPS...') setCheckingLiveGps(true);
              if (lbl === 'Finding connecting journeys...') setFindingConnecting(true);
            },
            onDirectReady: (partial) => {
              if (!active || controller.signal.aborted) return;
              setOptions(partial.directOptions);
              setTransferOptions(partial.transferOptions);
              setCounts(partial.counts);
              setCalendarReliability(partial.calendarReliability || 'single_daily_unconfirmed');
              setSelectedCardIdx(0);
              setLoading(false);
              setCheckingLiveGps(true);
              setFindingConnecting(partial.transferOptions.length === 0);
              setSearchStage(null);
            },
          },
          controller.signal,
          vehiclesRef.current,
        );
        if (!active || controller.signal.aborted) return;

        setOptions(res.directOptions);
        setTransferOptions(res.transferOptions);
        setCounts(res.counts);
        setCalendarReliability(res.calendarReliability || 'single_daily_unconfirmed');
        setSelectedCardIdx(0);
        setSearchStage(null);
        setCheckingLiveGps(false);
        setFindingConnecting(false);

        const firstLeg =
          res.directOptions[0]?.legs.find((l) => l.mode !== 'walk') ??
          res.transferOptions[0]?.legs.find((l) => l.mode !== 'walk') ??
          res.directOptions[0]?.legs[0];
        if (firstLeg && firstLeg.tripId !== 'walk') {
          void loadRouteForLeg(firstLeg, () => active && !controller.signal.aborted);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : SCHEDULE_UNAVAILABLE_ERROR);
        }
      } finally {
        if (active && !controller.signal.aborted) {
          setLoading(false);
          setSearchStage(null);
          setCheckingLiveGps(false);
          setFindingConnecting(false);
        }
      }
    };

    const loadRouteForLeg = async (leg: JourneyLeg, canApply: () => boolean) => {
      try {
        const detail =
          leg.tripId && leg.tripId !== 'walk'
            ? await fetchTripDetail(leg.tripId).catch(() =>
                leg.routeId ? fetchRouteDetail(leg.routeId) : null,
              )
            : leg.routeId
              ? await fetchRouteDetail(leg.routeId)
              : null;

        if (!canApply() || !detail) return;
        setRouteOverlay(detail);
        setRouteFitToken((n) => n + 1);

        if (detail.geometry.length >= 2) {
          const arc = computeRouteArcLengths(detail.geometry);
          const km = arc[arc.length - 1] / 1000;
          if (km > 0.5) setSelectedRouteDistanceKm(Math.round(km));
        }
      } catch {
        // Preserve endpoint view cleanly.
      }
    };

    void resolveAndFetch();
    return () => {
      active = false;
      controller.abort();
    };
  }, [fromStopId, toStopId, fromName, toName, journeyDate, reloadNonce]);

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

  const availableStats = useMemo(() => {
    const catCounts = new Map<BusCategory, number>();
    let acCount = 0;
    let nonAcCount = 0;
    let liveCount = 0;

    for (const opt of options) {
      const leg = opt.legs.find((l) => l.mode !== 'walk') ?? opt.legs[0];
      const matched = leg?.liveVehicleId ? vehicleMap.get(leg.liveVehicleId) ?? null : null;
      const cat = resolveOptionCategory(leg, matched, routeCategoryMap);
      if (cat !== 'unclassified') {
        catCounts.set(cat, (catCounts.get(cat) ?? 0) + 1);
      }
      const amenities = getBusAmenities(cat, matched?.ac, matched?.seatsTotal, language);
      if (amenities.acLabel === 'AC') acCount += 1;
      if (amenities.acLabel && amenities.acLabel !== 'AC') nonAcCount += 1;
      if (matched && matched.freshness === 'fresh') liveCount += 1;
    }

    return { catCounts, acCount, nonAcCount, liveCount };
  }, [options, vehicleMap, routeCategoryMap, language]);

  const filterChips = useMemo(() => {
    const chips: Array<{ id: CategoryFilterKey; label: string }> = [
      { id: 'all', label: `${t(language, 'allCategories')} (${options.length})` },
    ];
    for (const cat of PRIORITY_CATEGORIES) {
      const count = availableStats.catCounts.get(cat) ?? 0;
      if (count > 0) {
        chips.push({ id: cat, label: `${getBusCategory(cat, language)} (${count})` });
      }
    }
    if (availableStats.acCount > 0) {
      chips.push({ id: 'ac', label: `AC (${availableStats.acCount})` });
    }
    if (availableStats.nonAcCount > 0) {
      chips.push({
        id: 'non_ac',
        label: `${language === 'te' ? 'నాన్-AC' : 'Non-AC'} (${availableStats.nonAcCount})`,
      });
    }
    if (availableStats.liveCount > 0) {
      chips.push({
        id: 'live',
        label: `${language === 'te' ? 'లైవ్' : 'Live'} (${availableStats.liveCount})`,
      });
    }
    return chips;
  }, [availableStats, options.length, language]);

  const filteredAndSortedOptions = useMemo(() => {
    const filtered = options.filter((opt) => {
      const leg = opt.legs.find((l) => l.mode !== 'walk') ?? opt.legs[0];
      const matched = leg?.liveVehicleId ? vehicleMap.get(leg.liveVehicleId) ?? null : null;
      const cat = resolveOptionCategory(leg, matched, routeCategoryMap);
      const amenities = getBusAmenities(cat, matched?.ac, matched?.seatsTotal, language);

      if (filterKey === 'all') return true;
      if (filterKey === 'ac') return amenities.acLabel === 'AC';
      if (filterKey === 'non_ac') return amenities.acLabel !== null && amenities.acLabel !== 'AC';
      if (filterKey === 'live') return Boolean(matched && matched.freshness === 'fresh');
      return cat === filterKey;
    });

    return [...filtered].sort((a, b) => {
      const aFirst = a.legs.find((l) => l.mode !== 'walk') ?? a.legs[0];
      const bFirst = b.legs.find((l) => l.mode !== 'walk') ?? b.legs[0];
      const aLast = a.legs[a.legs.length - 1] ?? aFirst;
      const bLast = b.legs[b.legs.length - 1] ?? bFirst;

      if (sortKey === 'earliest_arr') {
        return parseClockSeconds(aLast?.arrivalTime ?? null) - parseClockSeconds(bLast?.arrivalTime ?? null);
      }
      if (sortKey === 'shortest_dur') {
        return (a.totalDurationMinutes ?? 99999) - (b.totalDurationMinutes ?? 99999);
      }
      if (sortKey === 'live_first') {
        const aLive = aFirst?.liveVehicleId ? 0 : 1;
        const bLive = bFirst?.liveVehicleId ? 0 : 1;
        if (aLive !== bLive) return aLive - bLive;
      }
      return parseClockSeconds(aFirst?.departureTime ?? null) - parseClockSeconds(bFirst?.departureTime ?? null);
    });
  }, [options, filterKey, sortKey, vehicleMap, routeCategoryMap, language]);

  const handleSelectPreview = async (idx: number, leg: JourneyLeg, scrollToMap: boolean) => {
    setSelectedCardIdx(idx);
    try {
      const detail =
        leg.tripId && leg.tripId !== 'walk'
          ? await fetchTripDetail(leg.tripId).catch(() =>
              leg.routeId ? fetchRouteDetail(leg.routeId) : null,
            )
          : leg.routeId
            ? await fetchRouteDetail(leg.routeId)
            : null;
      if (detail) {
        setRouteOverlay(detail);
        setRouteFitToken((n) => n + 1);
      }
    } catch {
      // Preserve current overlay if detail fails.
    }
    if (scrollToMap) {
      mapPreviewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const fallbackDistanceKm =
    originCoord && destCoord
      ? Math.round(
          haversineMeters(
            originCoord.longitude,
            originCoord.latitude,
            destCoord.longitude,
            destCoord.latitude,
          ) / 1000,
        )
      : null;

  const visibleLimit = showAllResults
    ? filteredAndSortedOptions.length
    : Math.min(4, filteredAndSortedOptions.length);
  const initialOptions = filteredAndSortedOptions.slice(0, visibleLimit);
  const remainingCount = Math.max(0, filteredAndSortedOptions.length - visibleLimit);

  const selectedOpt = filteredAndSortedOptions[selectedCardIdx] ?? filteredAndSortedOptions[0] ?? null;
  const selectedLeg = selectedOpt?.legs.find((l) => l.mode !== 'walk') ?? selectedOpt?.legs[0] ?? null;

  const endpointMarkers =
    originCoord && destCoord
      ? {
          origin: {
            longitude: originCoord.longitude,
            latitude: originCoord.latitude,
            label: originCoord.stopName,
          },
          destination: {
            longitude: destCoord.longitude,
            latitude: destCoord.latitude,
            label: destCoord.stopName,
          },
        }
      : null;

  const mapVehicles = useMemo(() => {
    if (!selectedLeg?.routeId) return vehicles.filter((v) => v.freshness === 'fresh').slice(0, 120);
    const matching = vehicles.filter((v) => v.routeId === selectedLeg.routeId);
    return matching.length > 0 ? matching : [];
  }, [vehicles, selectedLeg?.routeId]);

  const titleRoute = `${fromName || fromStopId} → ${toName || toStopId}`;

  return (
    <div className="min-h-[calc(100dvh-60px)] w-full bg-[#FFF9F0] pb-12 text-[#360B19]">
      {/* Top Section: Maroon Serif Journey Heading + Bus Icon + Actual Count */}
      <div className="border-b border-[#E9DAC8] bg-[#FFFAF3] px-4 py-3">
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to search"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] text-[#41091B] hover:bg-[#FCE1D6]"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>

          <div className="min-w-0 flex-1 pt-0.5">
            <div className="flex items-center gap-1.5">
              <Bus className="h-4 w-4 shrink-0 text-[#B83208]" aria-hidden="true" />
              <h1 className="font-serif text-[clamp(18px,5vw,25px)] font-bold leading-snug text-[#41091B] break-words">
                {titleRoute}
              </h1>
            </div>
            <p className="mt-0.5 text-[13px] text-[#65564F]">
              {formatDateHeading(journeyDate, language)} ·{' '}
              {loading
                ? t(language, 'loadingText')
                : counts
                  ? [
                      counts.liveApproachingCount > 0
                        ? `${counts.liveApproachingCount} ${language === 'te' ? 'లైవ్' : 'live approaching'}`
                        : null,
                      counts.upcomingScheduledCount > 0
                        ? `${counts.upcomingScheduledCount} ${language === 'te' ? 'షెడ్యూల్డ్' : 'scheduled'}`
                        : null,
                      counts.unconfirmedTimetableCount > 0
                        ? `${counts.unconfirmedTimetableCount} ${language === 'te' ? 'నిర్ధారణ లేనివి' : 'unconfirmed'}`
                        : null,
                      counts.directTotalCount === 0 && counts.connectingCount > 0
                        ? `${counts.connectingCount} ${language === 'te' ? 'కనెక్టింగ్' : 'connecting'}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') ||
                    (language === 'te' ? 'నేరుగా బస్సులు లేవు' : '0 direct buses')
                  : `${filteredAndSortedOptions.length} ${language === 'te' ? 'బస్సులు' : 'direct buses'}`}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {onToggleSaveCorridor && (
              <button
                type="button"
                aria-label={language === 'te' ? 'మార్గాన్ని సేవ్ చేయండి' : 'Save route'}
                aria-pressed={savedItems.some(
                  (it) =>
                    it.id ===
                    `journey:${(fromName || fromStopId).toLowerCase()}->${(toName || toStopId).toLowerCase()}`,
                )}
                onClick={() =>
                  onToggleSaveCorridor({
                    fromStopId,
                    toStopId,
                    fromName: fromName || fromStopId,
                    toName: toName || toStopId,
                  })
                }
                className={`flex h-11 w-11 items-center justify-center rounded-[12px] border ${
                  savedItems.some(
                    (it) =>
                      it.id ===
                      `journey:${(fromName || fromStopId).toLowerCase()}->${(toName || toStopId).toLowerCase()}`,
                  )
                    ? 'border-[#B83208] bg-[#FCE1D6] text-[#B83208]'
                    : 'border-[#E9DAC8] bg-[#FFF9F0] text-[#65564F]'
                }`}
              >
                <Bookmark
                  className="h-4 w-4"
                  fill={
                    savedItems.some(
                      (it) =>
                        it.id ===
                        `journey:${(fromName || fromStopId).toLowerCase()}->${(toName || toStopId).toLowerCase()}`,
                    )
                      ? 'currentColor'
                      : 'none'
                  }
                  aria-hidden="true"
                />
              </button>
            )}
            <button
              type="button"
              onClick={onEditSearch}
              className="min-h-[44px] shrink-0 rounded-[12px] border border-[#E9DAC8] bg-[#FFF9F0] px-3 text-xs font-bold text-[#B83208] hover:border-[#B83208]"
            >
              {language === 'te' ? 'మార్చు' : 'Edit'}
            </button>
          </div>
        </div>

        {/* Dedicated Direct Buses vs Connecting Journeys Tabs (Direct Selected by Default) */}
        <div
          role="tablist"
          aria-label={language === 'te' ? 'ప్రయాణ రకాలు' : 'Journey type tabs'}
          className="mt-3 grid grid-cols-2 gap-2"
        >
          <button
            type="button"
            role="tab"
            aria-selected={resultTab === 'direct'}
            onClick={() => setResultTab('direct')}
            className={`min-h-[44px] rounded-[12px] border px-3 py-2 text-xs font-bold transition-colors ${
              resultTab === 'direct'
                ? 'border-[#B83208] bg-[#B83208] text-white shadow-sm'
                : 'border-[#E9DAC8] bg-[#FFF9F0] text-[#360B19] hover:border-[#B83208]'
            }`}
          >
            {language === 'te' ? 'నేరుగా వెళ్లే బస్సులు' : 'Direct Buses'} ({filteredAndSortedOptions.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={resultTab === 'connecting'}
            onClick={() => setResultTab('connecting')}
            className={`min-h-[44px] rounded-[12px] border px-3 py-2 text-xs font-bold transition-colors ${
              resultTab === 'connecting'
                ? 'border-[#B83208] bg-[#B83208] text-white shadow-sm'
                : 'border-[#E9DAC8] bg-[#FFF9F0] text-[#360B19] hover:border-[#B83208]'
            }`}
          >
            {language === 'te' ? 'బస్సు మారాల్సిన ప్రయాణాలు' : 'Connecting Journeys'} ({transferOptions.length})
          </button>
        </div>

        {/* Category Filter Chips (Horizontal scroll ONLY inside this row) */}
        {resultTab === 'direct' && (
          <div className="mt-3 flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#E9DAC8] bg-[#FFF9F0] text-[#65564F]"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </span>
            {filterChips.map((chip) => {
              const active = filterKey === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setFilterKey(chip.id);
                    setSelectedCardIdx(0);
                  }}
                  className={`min-h-[38px] shrink-0 rounded-full px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#B83208] text-white'
                      : 'border border-[#E9DAC8] bg-[#FFF9F0] text-[#360B19] hover:border-[#B83208]'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Sort Row */}
        {!loading && resultTab === 'direct' && options.length > 1 && (
          <div className="mt-2.5 flex items-center justify-between gap-2 pt-1 text-xs">
            <span className="inline-flex items-center gap-1 font-semibold text-[#65564F]">
              <ArrowUpDown className="h-3.5 w-3.5 text-[#B83208]" aria-hidden="true" />
              <span>{t(language, 'sortByLabel')}</span>
            </span>
            <select
              aria-label={t(language, 'sortByLabel')}
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as ResultsSortKey)}
              className="min-h-[38px] rounded-[10px] border border-[#E9DAC8] bg-[#FFF9F0] px-2.5 text-xs font-semibold text-[#360B19]"
            >
              <option value="earliest_dep">{t(language, 'sortEarliest')}</option>
              <option value="earliest_arr">{t(language, 'sortEarliestArrival')}</option>
              <option value="shortest_dur">{t(language, 'sortDuration')}</option>
              <option value="live_first">{t(language, 'sortLiveFirst')}</option>
            </select>
          </div>
        )}
      </div>

      <div className="page-container max-w-2xl pt-4 space-y-4">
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

        {errorMsg && (
          <ErrorBanner
            message={errorMsg}
            retryLabel={language === 'te' ? 'మళ్ళీ ప్రయత్నించండి' : 'Retry'}
            onRetry={() => setReloadNonce((n) => n + 1)}
          />
        )}

        {loading ? (
          <ResultCardListSkeleton count={3} />
        ) : errorMsg && options.length === 0 && transferOptions.length === 0 ? null : resultTab === 'direct' ? (
          filteredAndSortedOptions.length === 0 ? (
            <div className="space-y-3">
              <EmptyState
                title={t(language, 'friendlyNoDirect')}
                body={
                  filterKey !== 'all'
                    ? language === 'te'
                      ? 'ఎంచుకున్న ఫిల్టర్‌కు బస్సులు లేవు. అన్నీ చూడటానికి ఫిల్టర్ మార్చండి.'
                      : 'No services match this category filter. Tap "All" above to see all available services.'
                    : transferOptions.length > 0
                      ? language === 'te'
                        ? `ఈ ప్రయాణానికి నేరుగా బస్సులు లేవు, కానీ ${transferOptions.length} కనెక్టింగ్ ప్రయాణాలు ఉన్నాయి.`
                        : `No direct buses found. ${transferOptions.length} connecting journey options are available in the Connecting Journeys tab.`
                      : t(language, 'noJourneysFound')
                }
              />
              {transferOptions.length > 0 && (
                <button
                  type="button"
                  onClick={() => setResultTab('connecting')}
                  className="flex min-h-[44px] w-full items-center justify-center rounded-[12px] border border-[#B83208] bg-[#FCE1D6] px-4 text-xs font-bold text-[#B83208]"
                >
                  {language === 'te'
                    ? `కనెక్టింగ్ ప్రయాణాలు చూడండి (${transferOptions.length})`
                    : `View Connecting Journeys (${transferOptions.length})`}
                </button>
              )}
            </div>
          ) : (
            <>
              {calendarReliability === 'single_daily_unconfirmed' &&
                counts &&
                counts.unconfirmedTimetableCount > 0 && (
                  <div className="rounded-[12px] border border-amber-300 bg-amber-50/90 px-3 py-2 text-[12px] text-amber-900">
                    {t(language, 'unconfirmedCalendarNotice')}
                  </div>
                )}

              {/* Direct Buses List */}
              <ul className="space-y-4">
                {initialOptions.map((opt, idx) => {
                  const mainLeg = opt.legs.find((l) => l.mode !== 'walk') ?? opt.legs[0];
                  const lastLeg = opt.legs[opt.legs.length - 1] ?? mainLeg;
                  if (!mainLeg) return null;

                  const isSelected = idx === selectedCardIdx;
                  const matchedVehicle = mainLeg.liveVehicleId
                    ? vehicleMap.get(mainLeg.liveVehicleId) ?? null
                    : null;
                  const category = resolveOptionCategory(mainLeg, matchedVehicle, routeCategoryMap);
                  const categoryName = formatResultsCategoryName(category, language);
                  const badgeCls = getResultsCategoryBadgeCls(category);
                  const effectiveStatus: AvailabilityStatus =
                    matchedVehicle && matchedVehicle.freshness === 'fresh'
                      ? 'LIVE_APPROACHING'
                      : matchedVehicle && matchedVehicle.freshness !== 'fresh' && opt.availabilityStatus === 'LIVE_APPROACHING'
                        ? 'SCHEDULED'
                        : opt.availabilityStatus ?? mainLeg.availabilityStatus ?? 'SCHEDULED_UNCONFIRMED';
                  const statusBadge = getAvailabilityBadgeMeta(
                    effectiveStatus,
                    matchedVehicle?.upcomingStopDelaySec ?? mainLeg.delaySeconds,
                    language,
                  );
                  const countdownInfo = matchedVehicle
                    ? computeVerifiedArrivalCountdown(matchedVehicle, null, null, false, language)
                    : null;
                  const amenities = getBusAmenities(
                    category,
                    matchedVehicle?.ac,
                    mainLeg.seatsTotal ?? matchedVehicle?.seatsTotal,
                    language,
                  );
                  const seatsLeft = matchedVehicle?.seatsFree ?? mainLeg.seatsFree ?? null;
                  const serviceNo =
                    matchedVehicle?.serviceNumber ||
                    mainLeg.serviceNumber ||
                    mainLeg.shortName ||
                    null;
                  const durationText = formatDuration(
                    opt.totalDurationMinutes,
                    t(language, 'minutesShort'),
                  );
                  const distanceText =
                    isSelected && selectedRouteDistanceKm
                      ? `${selectedRouteDistanceKm} km`
                      : fallbackDistanceKm
                        ? `~${fallbackDistanceKm} km`
                        : null;

                  const cardKey = `${mainLeg.tripId}-${idx}`;
                  const saveId = mainLeg.liveVehicleId
                    ? `bus:${mainLeg.liveVehicleId}`
                    : `route:${mainLeg.routeId}`;
                  const isSaved = savedItems.some((item) => item.id === saveId);

                  return (
                    <li
                      key={cardKey}
                      className={`rounded-[16px] border bg-[#FFFAF3] p-4 shadow-sm transition-colors ${
                        isSelected
                          ? 'border-[#B83208] ring-1 ring-[#B83208]/30'
                          : 'border-[#E9DAC8]'
                      }`}
                    >
                      {/* Grid: ~44% Coach Photo Left + Details Right (stacks cleanly at <350px) */}
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          if (mainLeg.liveVehicleId) {
                            onOpenBusDetails(mainLeg.liveVehicleId, mainLeg);
                          } else {
                            void handleSelectPreview(idx, mainLeg, true);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            if (mainLeg.liveVehicleId) {
                              onOpenBusDetails(mainLeg.liveVehicleId, mainLeg);
                            } else {
                              void handleSelectPreview(idx, mainLeg, true);
                            }
                          }
                        }}
                        className="grid grid-cols-1 min-[350px]:grid-cols-[44%_minmax(0,1fr)] gap-3 items-center cursor-pointer text-left focus-visible:outline-none"
                      >
                        <BusPhoto
                          category={category}
                          rawServiceType={matchedVehicle?.rawServiceType}
                          language={language}
                          className="aspect-[16/10] w-full rounded-[12px] border-[#E9DAC8] bg-[#FFF9F0]"
                        />

                        <div className="min-w-0 space-y-1.5">
                          <div className="flex items-start justify-between gap-1.5">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <span
                                className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-bold ${badgeCls}`}
                              >
                                {categoryName}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10.5px] font-bold leading-snug ${statusBadge.cls}`}
                              >
                                {statusBadge.label}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleSaveLeg(mainLeg);
                              }}
                              aria-label="Toggle favourite bus"
                              aria-pressed={isSaved}
                              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border transition-colors ${
                                isSaved
                                  ? 'border-[#B83208] bg-[#FCE1D6] text-[#B83208]'
                                  : 'border-[#E9DAC8] bg-[#FFF9F0] text-[#65564F] hover:text-[#B83208]'
                              }`}
                            >
                              <Bookmark
                                className="h-4 w-4"
                                fill={isSaved ? 'currentColor' : 'none'}
                                aria-hidden="true"
                              />
                            </button>
                          </div>

                          {/* Large Departure Time + Arrival */}
                          <div className="flex flex-wrap items-baseline gap-1.5 leading-none">
                            <span className="font-serif text-[clamp(20px,5.5vw,26px)] font-black text-[#41091B]">
                              {formatClock(mainLeg.departureTime)}
                            </span>
                            <ArrowRight className="h-4 w-4 shrink-0 text-[#B83208] self-center" aria-hidden="true" />
                            <span className="text-[15px] font-bold text-[#65564F]">
                              {formatClock(lastLeg.arrivalTime)}
                            </span>
                          </div>

                          {/* Wrappable Route Corridor + Duration / Service */}
                          <p className="text-[13px] font-semibold leading-snug text-[#360B19] break-words">
                            {mainLeg.fromStopName} → {lastLeg.toStopName}
                          </p>

                          <p className="text-[12px] text-[#65564F] leading-snug">
                            {serviceNo ? `${t(language, 'serviceLabelPrefix')} ${serviceNo}` : 'APSRTC'}
                            {durationText ? ` · ${durationText}` : ''}
                            {distanceText ? ` · ${distanceText}` : ''}
                            {amenities.acLabel ? ` · ${amenities.acLabel}` : ''}
                            {seatsLeft !== null ? ` · ~${seatsLeft} free` : ''}
                          </p>

                          {countdownInfo?.isLiveSupported && countdownInfo.isEstimated && (
                            <p className="text-[11px] font-bold text-[#15803D]">
                              {countdownInfo.primaryText}
                              {matchedVehicle?.speedKmh !== null && matchedVehicle?.speedKmh !== undefined
                                ? ` · ${Math.round(matchedVehicle.speedKmh)} km/h`
                                : ''}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Full-Width Bottom Actions Row (Track Live + View Route) */}
                      <div className="mt-3.5 grid grid-cols-2 gap-2.5 border-t border-[#E9DAC8] pt-3">
                        <button
                          type="button"
                          onClick={() => onTrackBus(mainLeg)}
                          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border-2 border-[#B83208] bg-[#FFF8ED] px-3 text-[15px] font-semibold text-[#B83208] transition-colors hover:bg-[#FCE1D6]"
                        >
                          <Navigation className="h-4 w-4" aria-hidden="true" />
                          <span>{t(language, 'trackLiveBtn')}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleSelectPreview(idx, mainLeg, true)}
                          className="flex min-h-[44px] items-center justify-center rounded-[12px] bg-[#B83208] px-3 text-[15px] font-semibold text-white transition-colors hover:bg-[#962706]"
                        >
                          {t(language, 'showRouteBtn')}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {!showAllResults && remainingCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAllResults(true)}
                  className="flex min-h-[44px] w-full items-center justify-center rounded-[12px] border border-[#E9DAC8] bg-[#FFFAF3] text-xs font-bold text-[#B83208] shadow-sm hover:bg-[#FCE1D6]/50"
                >
                  {language === 'te'
                    ? `మరో ${remainingCount} బస్సులను చూడండి`
                    : `View all ${filteredAndSortedOptions.length} buses (+${remainingCount} more)`}
                </button>
              )}
            </>
          )
        ) : transferOptions.length === 0 ? (
          <EmptyState
            title={t(language, 'noResultsTitle')}
            body={t(language, 'noJourneysFound')}
          />
        ) : (
          <section aria-label={t(language, 'connectingServicesHeading')} className="space-y-3">
            <ul className="space-y-3">
              {transferOptions.map((tOpt, tIdx) => {
                const leg1 = tOpt.legs.find((l) => l.mode !== 'walk') ?? tOpt.legs[0];
                const lastLeg = tOpt.legs[tOpt.legs.length - 1] ?? leg1;
                if (!leg1 || !lastLeg) return null;
                const busLegsCount = tOpt.legs.filter((l) => l.mode !== 'walk').length;
                const transfersCount = Math.max(1, busLegsCount - 1);
                const transferBadge =
                  transfersCount === 1
                    ? t(language, 'oneTransfer')
                    : language === 'te'
                      ? `${transfersCount} మార్పులు`
                      : `${transfersCount} Transfers`;
                return (
                  <li
                    key={`tr-${leg1.tripId}-${lastLeg.tripId}-${tIdx}`}
                    className="rounded-[16px] border border-[#E9DAC8] bg-[#FFFAF3] p-4 text-xs shadow-sm space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-serif text-[18px] font-black text-[#41091B]">
                        {formatClock(leg1.departureTime)} → {formatClock(lastLeg.arrivalTime)}
                      </span>
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                        {transferBadge} · {tOpt.totalDurationMinutes ?? '--'}{' '}
                        {t(language, 'minutesShort')}
                        {tOpt.transferWaitMinutes !== null ? ` · Wait ${tOpt.transferWaitMinutes}m` : ''}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {tOpt.legs.map((l, legIdx) =>
                        l.mode === 'walk' ? (
                          <p key={`w-${legIdx}`} className="text-[11px] text-[#65564F]">
                            {l.fromStopName} · {l.longName}
                          </p>
                        ) : (
                          <div
                            key={`l-${l.tripId}-${legIdx}`}
                            className="space-y-2 rounded-lg border border-[#E9DAC8] bg-[#FFF9F0] px-2.5 py-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-[#360B19]">
                                {l.serviceNumber || l.shortName} · {l.fromStopName} → {l.toStopName}
                              </span>
                              <span className="font-bold text-[#B83208] tabular-nums">
                                {formatClock(l.departureTime)}–{formatClock(l.arrivalTime)}
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-2 pt-0.5">
                              <button
                                type="button"
                                onClick={() => onTrackBus(l)}
                                className="flex min-h-[36px] items-center justify-center gap-1 rounded-[10px] border border-[#B83208] bg-[#FFF8ED] px-2 text-xs font-bold text-[#B83208]"
                              >
                                <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{t(language, 'trackLiveBtn')}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSelectPreview(tIdx, l, true)}
                                className="flex min-h-[36px] items-center justify-center rounded-[10px] bg-[#B83208] px-2 text-xs font-bold text-white"
                              >
                                {t(language, 'showRouteBtn')}
                              </button>
                            </div>
                          </div>
                        ),
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {!loading && (filteredAndSortedOptions.length > 0 || transferOptions.length > 0) && (
          <>

            {/* Official APSRTC Reservation Verification Link */}
            <div className="flex items-center justify-between gap-2 rounded-[12px] border border-[#E9DAC8] bg-[#FFFAF3] px-3.5 py-2.5 text-xs">
              <span className="text-[#65564F]">{t(language, 'officialBookingCta')}</span>
              <a
                href="https://www.apsrtconline.in/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 font-bold text-[#B83208] hover:underline"
              >
                <span>apsrtconline.in</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>

            {/* Complete Stop Timeline & Warm Route Map Preview */}
            <section
              ref={mapPreviewSectionRef}
              aria-label="Route map preview"
              className="rounded-[16px] border border-[#E9DAC8] bg-[#FFFAF3] overflow-hidden shadow-sm"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#E9DAC8] px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate font-serif text-sm font-bold text-[#41091B]">
                    {selectedLeg
                      ? `${selectedLeg.serviceNumber || selectedLeg.shortName || ''} · ${titleRoute}`
                      : titleRoute}
                  </p>
                  <p className="text-xs text-[#65564F]">
                    {selectedRouteDistanceKm
                      ? `${selectedRouteDistanceKm} km · ${routeOverlay?.stops.length ?? 0} ${t(language, 'stopsShortLabel')}`
                      : `${routeOverlay?.stops.length ?? 0} ${t(language, 'stopsShortLabel')}`}
                  </p>
                </div>
                {selectedLeg && (
                  <button
                    type="button"
                    onClick={() => onTrackBus(selectedLeg)}
                    className="min-h-[38px] shrink-0 rounded-[10px] bg-[#FCE1D6] px-3 text-xs font-bold text-[#B83208]"
                  >
                    {language === 'te' ? 'లైవ్ మ్యాప్' : 'Open Live Map'}
                  </button>
                )}
              </div>

              <div className="relative h-[260px] w-full">
                <Suspense fallback={<LoadingSkeleton label={t(language, 'mapLoading')} />}>
                  <RadarViewport
                    ref={mapRef}
                    language={language}
                    theme="light"
                    viewMode="2d"
                    vehicles={mapVehicles}
                    totalUnfilteredCount={vehicles.length}
                    selectedVehicleId={selectedLeg?.liveVehicleId ?? null}
                    routeOverlay={routeOverlay}
                    endpointMarkers={endpointMarkers}
                    endpointPalette="mobile"
                    routeFitToken={routeFitToken}
                    isFollowing={false}
                    feedErrorMessage={null}
                    statusMessage={null}
                    onSelectVehicle={(vid) => onOpenBusDetails(vid, selectedLeg ?? undefined)}
                    onStopFollowing={() => {}}
                    onClearRouteOverlay={() => setRouteOverlay(null)}
                    onClearFilters={() => {}}
                    onRetryFeed={() => {}}
                    onOpenAttribution={() => {}}
                  />
                </Suspense>
              </div>

              {routeOverlay && routeOverlay.stops.length > 0 && (
                <div className="border-t border-[#E9DAC8] p-4">
                  <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#65564F]">
                    {t(language, 'tripProgressTitle')} ({routeOverlay.stops.length})
                  </h3>
                  <ol className="max-h-56 overflow-y-auto divide-y divide-[#E9DAC8] text-xs">
                    {routeOverlay.stops.map((stop) => (
                      <li
                        key={`${stop.stopSequence}-${stop.stopId}`}
                        className="flex items-center justify-between gap-2 py-2"
                      >
                        <span className="font-semibold text-[#360B19]">{stop.stopName}</span>
                        <span className="shrink-0 font-bold text-[#41091B] tabular-nums">
                          {formatClock(stop.arrivalTime ?? stop.departureTime)}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
