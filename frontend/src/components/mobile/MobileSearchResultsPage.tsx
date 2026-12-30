import {
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Bookmark,
  Navigation,
  SlidersHorizontal,
} from 'lucide-react';
import { type RefObject, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { BusPhoto } from '@/components/BusPhoto';
import type { RadarViewportHandle } from '@/components/RadarViewport';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '@/components/StateViews';
import { fetchJourneyOptions, searchStops } from '@/services/journeyApi';
import { fetchRouteDetail, fetchTripDetail } from '@/services/routesApi';
import type {
  BusCategory,
  JourneyLeg,
  JourneyOption,
  Language,
  RouteDetail,
  SavedItem,
  StopSummary,
  VehicleObservation,
} from '@/types/transit';
import {
  getBusAmenities,
  getBusBadgeColor,
  getBusCategory,
  normalizeBusType,
} from '@/utils/busCategories';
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
}

type CategoryFilterKey = 'all' | 'ac' | 'non_ac' | 'live' | BusCategory;
type ResultsSortKey = 'earliest_dep' | 'earliest_arr' | 'shortest_dur' | 'live_first';

const PRIORITY_CATEGORIES: BusCategory[] = [
  'pallevelugu',
  'express',
  'ultra_deluxe',
  'super_luxury',
  'indra',
  'garuda',
  'garuda_plus',
  'amaravathi',
  'metro_express',
  'city_ordinary',
];

function parseClockSeconds(raw: string | null): number {
  if (!raw) return 999_999;
  const parts = raw.split(':').map(Number);
  if (parts.length < 2 || parts.some((n) => Number.isNaN(n))) return 999_999;
  return parts[0] * 3600 + parts[1] * 60 + (parts[2] || 0);
}

function formatClock(raw: string | null): string {
  if (!raw) return '--:--';
  const parts = raw.split(':');
  if (parts.length < 2) return raw;
  const h = Number(parts[0]);
  const m = parts[1];
  if (!Number.isFinite(h)) return raw;
  return `${String(h % 24).padStart(2, '0')}:${m}`;
}

function formatDuration(minutes: number | null, minShort: string): string | null {
  if (minutes === null) return null;
  if (minutes < 60) return `${minutes} ${minShort}`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatDateHeading(iso: string, language: Language): string {
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return iso;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat(language === 'te' ? 'te-IN' : 'en-IN', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(dt);
}

function resolveOptionCategory(
  leg: JourneyLeg | undefined,
  matchedVehicle: VehicleObservation | null,
): BusCategory {
  if (matchedVehicle) {
    return normalizeBusType(matchedVehicle.rawServiceType ?? matchedVehicle.busCategory, {
      electric: matchedVehicle.busCategory === 'electric',
    });
  }
  return normalizeBusType(leg?.busCategory);
}

/**
 * ManaMitra Search Results (/results — Second Reference Screen):
 * Top journey bar, filter chips, 4 sort options, white 16px result cards
 * with left 124x92 actual APSRTC category photograph (object-contain), bold category/service/timings,
 * blue filled "Track bus" button, royal blue "View route" text action opening complete stop timeline/map preview.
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
}: MobileSearchResultsPageProps) {
  const mapRef = useRef<RadarViewportHandle>(null) as RefObject<RadarViewportHandle>;
  const mapPreviewSectionRef = useRef<HTMLElement | null>(null);
  const stateStorageKey = `manamitra_res_${fromStopId}_${toStopId}_${journeyDate}`;

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [options, setOptions] = useState<JourneyOption[]>([]);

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
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    setShowAllResults(false);

    const resolveAndFetch = async () => {
      try {
        let resolvedFromId = fromStopId;
        let resolvedToId = toStopId;
        let resolvedFromName = fromName;
        let resolvedToName = toName;

        const [fromMatches, toMatches] = await Promise.all([
          searchStops(fromName || fromStopId).catch(() => []),
          searchStops(toName || toStopId).catch(() => []),
        ]);

        if (active && fromMatches.length > 0) {
          setOriginCoord(fromMatches[0]);
          if (!resolvedFromId || resolvedFromId === resolvedFromName) {
            resolvedFromId = fromMatches[0].stopId;
          }
          resolvedFromName = fromMatches[0].stopName;
        }
        if (active && toMatches.length > 0) {
          setDestCoord(toMatches[0]);
          if (!resolvedToId || resolvedToId === resolvedToName) {
            resolvedToId = toMatches[0].stopId;
          }
          resolvedToName = toMatches[0].stopName;
        }

        const list = await fetchJourneyOptions(
          resolvedFromId,
          resolvedToId,
          resolvedFromName,
          resolvedToName,
          journeyDate,
        );
        if (!active) return;
        setOptions(list);
        setSelectedCardIdx(0);

        const firstLeg = list[0]?.legs.find((l) => l.mode !== 'walk') ?? list[0]?.legs[0];
        if (firstLeg && firstLeg.tripId !== 'walk') {
          void loadRouteForLeg(firstLeg, active);
        }
      } catch (err) {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load matching buses.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    const loadRouteForLeg = async (leg: JourneyLeg, isStillActive: boolean) => {
      try {
        const detail =
          leg.tripId && leg.tripId !== 'walk'
            ? await fetchTripDetail(leg.tripId).catch(() =>
                leg.routeId ? fetchRouteDetail(leg.routeId) : null,
              )
            : leg.routeId
              ? await fetchRouteDetail(leg.routeId)
              : null;

        if (!isStillActive || !detail) return;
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
    };
  }, [fromStopId, toStopId, fromName, toName, journeyDate]);

  const vehicleMap = useMemo(() => {
    const map = new Map<string, VehicleObservation>();
    for (const v of vehicles) {
      map.set(v.vehicleId, v);
    }
    return map;
  }, [vehicles]);

  const availableStats = useMemo(() => {
    const presentCats = new Set<BusCategory>();
    let hasAc = false;
    let hasNonAc = false;
    let hasLive = false;

    for (const opt of options) {
      const leg = opt.legs.find((l) => l.mode !== 'walk') ?? opt.legs[0];
      const matched = leg?.liveVehicleId ? vehicleMap.get(leg.liveVehicleId) ?? null : null;
      const cat = resolveOptionCategory(leg, matched);
      if (cat !== 'unclassified') presentCats.add(cat);
      const amenities = getBusAmenities(cat, matched?.ac, matched?.seatsTotal, language);
      if (amenities.acLabel === 'AC') hasAc = true;
      if (amenities.acLabel && amenities.acLabel !== 'AC') hasNonAc = true;
      if (matched && matched.freshness === 'fresh') hasLive = true;
    }

    return { presentCats, hasAc, hasNonAc, hasLive };
  }, [options, vehicleMap, language]);

  const filterChips = useMemo(() => {
    const chips: Array<{ id: CategoryFilterKey; label: string }> = [
      { id: 'all', label: t(language, 'allCategories') },
    ];
    for (const cat of PRIORITY_CATEGORIES) {
      if (availableStats.presentCats.has(cat)) {
        chips.push({ id: cat, label: getBusCategory(cat, language) });
      }
    }
    if (availableStats.hasAc) {
      chips.push({ id: 'ac', label: 'AC' });
    }
    if (availableStats.hasNonAc) {
      chips.push({ id: 'non_ac', label: language === 'te' ? 'నాన్-AC' : 'Non-AC' });
    }
    if (availableStats.hasLive) {
      chips.push({ id: 'live', label: language === 'te' ? 'లైవ్ బస్సులు' : 'Live buses' });
    }
    return chips;
  }, [availableStats, language]);

  const filteredAndSortedOptions = useMemo(() => {
    const filtered = options.filter((opt) => {
      const leg = opt.legs.find((l) => l.mode !== 'walk') ?? opt.legs[0];
      const matched = leg?.liveVehicleId ? vehicleMap.get(leg.liveVehicleId) ?? null : null;
      const cat = resolveOptionCategory(leg, matched);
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
  }, [options, filterKey, sortKey, vehicleMap, language]);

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
    <div className="min-h-[calc(100dvh-62px)] bg-[#F8FAFC] pb-10">
      {/* Top Bar */}
      <div className="border-b border-[#DCE3ED] bg-white px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to search"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] text-[#081733] hover:bg-[#EAF3FF]"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>

          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[20px] sm:text-[22px] font-bold text-[#081733]">{titleRoute}</h1>
            <p className="truncate text-[13px] text-[#64748B]">
              {formatDateHeading(journeyDate, language)} ·{' '}
              {loading
                ? t(language, 'loadingText')
                : `${filteredAndSortedOptions.length} ${language === 'te' ? 'బస్సులు' : 'buses'}`}
            </p>
          </div>

          <button
            type="button"
            onClick={onEditSearch}
            className="min-h-[44px] shrink-0 rounded-[12px] border border-[#DCE3ED] bg-white px-3 text-xs font-bold text-[#0045EE] hover:bg-[#EAF3FF]"
          >
            {language === 'te' ? 'మార్చు' : 'Edit'}
          </button>
        </div>

        {/* Filter Chips */}
        <div className="mt-3 flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#DCE3ED] bg-[#F8FAFC] text-[#64748B]"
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
                className={`min-h-[36px] shrink-0 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#0045EE] text-white'
                    : 'border border-[#DCE3ED] bg-white text-[#253858]'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        {/* Sort Controls */}
        {!loading && options.length > 1 && (
          <div className="mt-2.5 flex items-center justify-between gap-2 pt-1 text-xs">
            <span className="inline-flex items-center gap-1 font-semibold text-[#64748B]">
              <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t(language, 'sortByLabel')}</span>
            </span>
            <select
              aria-label={t(language, 'sortByLabel')}
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as ResultsSortKey)}
              className="min-h-[36px] rounded-[10px] border border-[#DCE3ED] bg-[#F8FAFC] px-2.5 text-xs font-semibold text-[#081733]"
            >
              <option value="earliest_dep">{t(language, 'sortEarliest')}</option>
              <option value="earliest_arr">{t(language, 'sortEarliestArrival')}</option>
              <option value="shortest_dur">{t(language, 'sortDuration')}</option>
              <option value="live_first">{t(language, 'sortLiveFirst')}</option>
            </select>
          </div>
        )}
      </div>

      <div className="mx-auto max-w-2xl px-4 pt-4 space-y-4">
        {errorMsg && <ErrorBanner message={errorMsg} />}

        {loading ? (
          <LoadingSkeleton label={t(language, 'loadingText')} />
        ) : filteredAndSortedOptions.length === 0 ? (
          <EmptyState
            title={t(language, 'noResultsTitle')}
            body={
              filterKey !== 'all'
                ? language === 'te'
                  ? 'ఎంచుకున్న ఫిల్టర్‌కు బస్సులు లేవు. అన్నీ చూడటానికి ఫిల్టర్ మార్చండి.'
                  : 'No services match this category filter. Tap "All" above to see all available services.'
                : t(language, 'noJourneysFound')
            }
          />
        ) : (
          <>
            {/* Premium White Bus Result Cards */}
            <ul className="space-y-4">
              {initialOptions.map((opt, idx) => {
                const mainLeg = opt.legs.find((l) => l.mode !== 'walk') ?? opt.legs[0];
                const lastLeg = opt.legs[opt.legs.length - 1] ?? mainLeg;
                if (!mainLeg) return null;

                const isSelected = idx === selectedCardIdx;
                const matchedVehicle = mainLeg.liveVehicleId
                  ? vehicleMap.get(mainLeg.liveVehicleId) ?? null
                  : null;
                const category = resolveOptionCategory(mainLeg, matchedVehicle);
                const categoryName = getBusCategory(category, language);
                const badgeStyle = getBusBadgeColor(category);
                const amenities = getBusAmenities(
                  category,
                  matchedVehicle?.ac,
                  matchedVehicle?.seatsTotal,
                  language,
                );
                const isLiveFresh = Boolean(matchedVehicle && matchedVehicle.freshness === 'fresh');
                const serviceNo =
                  mainLeg.serviceNumber ||
                  mainLeg.shortName ||
                  matchedVehicle?.serviceNumber ||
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
                    className={`rounded-[16px] border bg-white p-4 shadow-sm transition-colors ${
                      isSelected
                        ? 'border-[#0045EE] ring-1 ring-[#0045EE]/25'
                        : 'border-[#DCE3ED]'
                    }`}
                  >
                    {/* Top: Left 124-140px Actual Photograph + Right Bold Service Info */}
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
                      className="flex cursor-pointer items-start gap-3.5 text-left focus-visible:outline-none"
                    >
                      <BusPhoto
                        category={category}
                        rawServiceType={matchedVehicle?.rawServiceType}
                        language={language}
                        className="h-[92px] w-[120px] sm:h-[102px] sm:w-[140px] shrink-0 rounded-[12px]"
                      />

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h2 className="truncate text-[20px] sm:text-[22px] font-bold leading-tight text-[#081733]">
                              {categoryName}
                            </h2>
                            <p className="mt-0.5 truncate text-[13px] font-semibold text-[#64748B]">
                              {serviceNo
                                ? `${t(language, 'serviceLabelPrefix')} ${serviceNo}`
                                : 'APSRTC Scheduled'}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleSaveLeg(mainLeg);
                            }}
                            aria-label="Toggle favourite bus"
                            aria-pressed={isSaved}
                            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border transition-colors ${
                              isSaved
                                ? 'border-[#F97316] bg-orange-50 text-[#F97316]'
                                : 'border-[#DCE3ED] bg-[#F8FAFC] text-[#64748B] hover:text-[#0045EE]'
                            }`}
                          >
                            <Bookmark
                              className="h-4 w-4"
                              fill={isSaved ? 'currentColor' : 'none'}
                              aria-hidden="true"
                            />
                          </button>
                        </div>

                        {/* Departure → Arrival & Source → Destination */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[19px] sm:text-[20px] font-bold leading-none text-[#081733]">
                          <span>{formatClock(mainLeg.departureTime)}</span>
                          <ArrowRight className="h-4 w-4 text-[#0045EE]" aria-hidden="true" />
                          <span>{formatClock(lastLeg.arrivalTime)}</span>
                          {durationText && (
                            <span className="ml-auto text-xs font-semibold text-[#64748B]">
                              {durationText}
                              {distanceText ? ` · ${distanceText}` : ''}
                            </span>
                          )}
                        </div>

                        <p className="truncate text-[13px] font-medium text-[#253858]">
                          {mainLeg.fromStopName} → {lastLeg.toStopName}
                        </p>

                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          {amenities.acLabel && (
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${badgeStyle.bg} ${badgeStyle.text} ${badgeStyle.border}`}
                            >
                              {amenities.acLabel}
                            </span>
                          )}
                          {isLiveFresh && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-[11px] font-bold text-[#16A34A]">
                              <span className="h-1.5 w-1.5 rounded-full bg-[#16A34A]" />
                              Live
                            </span>
                          )}
                          {opt.kind === 'transfer' && (
                            <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                              {t(language, 'oneTransfer')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Bottom Actions: Blue Filled Track bus + Royal Blue View route text action */}
                    <div className="mt-3.5 flex items-center justify-between gap-3 border-t border-[#DCE3ED] pt-3">
                      <button
                        type="button"
                        onClick={() => onTrackBus(mainLeg)}
                        className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[12px] bg-[#0045EE] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[#0039CC]"
                      >
                        <Navigation className="h-4 w-4 text-white" aria-hidden="true" />
                        <span>{t(language, 'trackLiveBtn')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleSelectPreview(idx, mainLeg, true)}
                        className="flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] px-4 text-[14px] font-semibold text-[#0045EE] hover:bg-[#EAF3FF]"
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
                className="flex min-h-[44px] w-full items-center justify-center rounded-[12px] border border-[#DCE3ED] bg-white text-xs font-bold text-[#0045EE] shadow-sm hover:bg-[#EAF3FF]/50"
              >
                {language === 'te'
                  ? `మరో ${remainingCount} బస్సులను చూడండి`
                  : `View all ${filteredAndSortedOptions.length} buses (+${remainingCount} more)`}
              </button>
            )}

            {/* Complete Stop Timeline & Route Map Preview */}
            <section
              ref={mapPreviewSectionRef}
              aria-label="Route map preview"
              className="rounded-[16px] border border-[#DCE3ED] bg-white overflow-hidden shadow-sm"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#DCE3ED] px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-[#081733]">
                    {selectedLeg
                      ? `${selectedLeg.serviceNumber || selectedLeg.shortName || ''} · ${titleRoute}`
                      : titleRoute}
                  </p>
                  <p className="text-xs text-[#64748B]">
                    {selectedRouteDistanceKm
                      ? `${selectedRouteDistanceKm} km · ${routeOverlay?.stops.length ?? 0} ${t(language, 'stopsShortLabel')}`
                      : `${routeOverlay?.stops.length ?? 0} ${t(language, 'stopsShortLabel')}`}
                  </p>
                </div>
                {selectedLeg && (
                  <button
                    type="button"
                    onClick={() => onTrackBus(selectedLeg)}
                    className="min-h-[38px] shrink-0 rounded-[10px] bg-[#EAF3FF] px-3 text-xs font-bold text-[#0045EE]"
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
                <div className="border-t border-[#DCE3ED] p-4">
                  <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    {t(language, 'tripProgressTitle')} ({routeOverlay.stops.length})
                  </h3>
                  <ol className="max-h-56 overflow-y-auto divide-y divide-[#DCE3ED] text-xs">
                    {routeOverlay.stops.map((stop) => (
                      <li
                        key={`${stop.stopSequence}-${stop.stopId}`}
                        className="flex items-center justify-between py-2"
                      >
                        <span className="font-semibold text-[#081733]">{stop.stopName}</span>
                        <span className="font-bold text-[#253858] tabular-nums">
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
