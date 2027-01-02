import { Bus, ChevronLeft, ChevronRight } from 'lucide-react';
import { type RefObject, Suspense, lazy, useEffect, useMemo, useState } from 'react';
import type {
  BusCategory,
  DelayPrediction,
  FeedConnectionState,
  Language,
  RouteDetail,
  RouteSummary,
  StopSummary,
  ThemeMode,
  VehicleObservation,
  ViewMode,
} from '@/types/transit';
import { formatVehicleCorridor } from '@/utils/busCategories';
import { getCategoryLabel, t } from '@/utils/i18n';
import { AP_CENTER } from '@/utils/mapConfig';
import {
  filterVehiclesForSelectedRoute,
  filterVehiclesWithinRange,
  NEAR_BUS_RANGE_KM,
  NEAR_BUS_RANGE_METERS,
  type FreshnessFilter,
} from '@/utils/vehicleFilters';
import { MapLegend } from './MapLegend';
import { MapControls } from './MapControls';
import { LiveStatsDashboard, type MotionCounterFilter, type TelemetryScope } from './LiveStatsDashboard';
import { MobileBottomSheet } from './MobileBottomSheet';
import { MobileFilterStrip } from './MobileFilterStrip';
import type { RadarViewportHandle } from './RadarViewport';
import { SearchBarWithResults } from './SearchBarWithResults';
import { SelectedBusCard } from './SelectedBusCard';
import { EmptyState, LoadingSkeleton, StatsDashboardSkeleton } from './StateViews';
import { calculateLiveStatistics, type LiveStatistics } from '@/utils/vehicleStats';

const RadarViewport = lazy(() => import('./RadarViewport'));

const CATEGORY_FILTER_ORDER: BusCategory[] = [
  'express',
  'pallevelugu',
  'super_luxury',
  'ultra_deluxe',
  'indra',
  'garuda',
  'amaravathi',
  'electric',
];

const INITIAL_VISIBLE_BUSES = 100;

interface LiveRadarPageProps {
  language: Language;
  theme: ThemeMode;
  viewMode: ViewMode;
  connectionState: FeedConnectionState;
  searchQuery: string;
  vehicles: VehicleObservation[];
  filteredVehicles: VehicleObservation[];
  liveStats?: LiveStatistics;
  selectedBus: VehicleObservation | null;
  selectedBusRoute: RouteDetail | null;
  delayPrediction: DelayPrediction | null;
  routeOverlay: RouteDetail | null;
  requestedRouteParam?: string | null;
  requestedBusId?: string | null;
  routeFitToken: number;
  selectedCategories: BusCategory[];
  freshnessFilter: FreshnessFilter;
  motionFilter?: MotionCounterFilter;
  acOnly?: boolean;
  isFollowing: boolean;
  isSaved: boolean;
  usingCachedSnapshot?: boolean;
  rangeCenter?: { longitude: number; latitude: number } | null;
  feedErrorMessage: string | null;
  statusMessage: string | null;
  mapRef: RefObject<RadarViewportHandle>;
  onSearchChange: (q: string) => void;
  onToggleCategory: (category: BusCategory) => void;
  onClearCategories: () => void;
  onChangeFreshness: (next: FreshnessFilter) => void;
  onChangeMotionFilter?: (next: MotionCounterFilter) => void;
  onToggleAcOnly?: () => void;
  onClearAllFilters: () => void;
  onSelectBus: (bus: VehicleObservation) => void;
  onSelectBusById: (vehicleId: string) => void;
  onSelectRoute: (route: RouteSummary) => void;
  onSelectStop: (stop: StopSummary) => void;
  onToggleViewMode: () => void;
  onLocate: () => void;
  onResetMap: () => void;
  onStopFollowing: () => void;
  onToggleFollow: () => void;
  onToggleSaveBus: (bus: VehicleObservation) => void;
  onClearSelection: () => void;
  onClearRouteOverlay: () => void;
  onShowAllBuses?: () => void;
  onRetryFeed: () => void;
  onOpenAttribution: () => void;
  onOpenTransitExplorer: () => void;
  onOpen3DCoach: () => void;
}

/**
 * Dedicated Live Radar view: Statewide APSRTC tracking map with bus/route search,
 * category & GPS freshness filters, moving directional buses, and Follow Bus.
 */
export function LiveRadarPage({
  language,
  theme,
  viewMode,
  connectionState,
  searchQuery,
  vehicles,
  filteredVehicles,
  liveStats,
  selectedBus,
  selectedBusRoute,
  delayPrediction,
  routeOverlay,
  requestedRouteParam = null,
  requestedBusId = null,
  routeFitToken,
  selectedCategories,
  freshnessFilter,
  motionFilter = 'all',
  acOnly = false,
  isFollowing,
  isSaved,
  usingCachedSnapshot = false,
  rangeCenter = null,
  feedErrorMessage,
  statusMessage,
  mapRef,
  onSearchChange,
  onToggleCategory,
  onClearCategories,
  onChangeFreshness,
  onChangeMotionFilter,
  onToggleAcOnly,
  onClearAllFilters,
  onSelectBus,
  onSelectBusById,
  onSelectRoute,
  onSelectStop,
  onToggleViewMode,
  onLocate,
  onResetMap,
  onStopFollowing,
  onToggleFollow,
  onToggleSaveBus,
  onClearSelection,
  onClearRouteOverlay,
  onShowAllBuses,
  onRetryFeed,
  onOpenAttribution,
  onOpenTransitExplorer,
  onOpen3DCoach,
}: LiveRadarPageProps) {
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_BUSES);
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const hasExplicitRouteRequest = Boolean(requestedRouteParam || routeOverlay);
  const [telemetryScope, setTelemetryScope] = useState<TelemetryScope>(() =>
    requestedRouteParam ? 'route' : 'all',
  );
  const [viewportCenter, setViewportCenter] = useState<{ longitude: number; latitude: number } | null>(
    null,
  );
  const [motionFlags, setMotionFlags] = useState<{
    isInterpolated: boolean;
    isRoadMatched: boolean;
  }>({ isInterpolated: false, isRoadMatched: false });

  useEffect(() => {
    if (requestedRouteParam) {
      setTelemetryScope('route');
    } else if (!routeOverlay && telemetryScope === 'route') {
      setTelemetryScope('all');
    }
  }, [requestedRouteParam, routeOverlay]);

  const activeAnchor = viewportCenter ?? rangeCenter ?? {
    longitude: AP_CENTER[0],
    latitude: AP_CENTER[1],
  };

  const activeRouteIdForStats =
    requestedRouteParam ?? routeOverlay?.route.routeId ?? selectedBus?.routeId ?? null;

  // Scope buses consistently across Modes 1/2/3:
  // - Mode 1 ('all'): All eligible statewide buses.
  // - Mode 2 ('route'): ONLY vehicles matching the requested/selected route (never falls back to all buses!).
  // - Nearby ('nearby'): 30 km around active anchor.
  const scopedMapVehicles = useMemo(() => {
    if (telemetryScope === 'nearby') {
      return filterVehiclesWithinRange(
        filteredVehicles,
        activeAnchor.longitude,
        activeAnchor.latitude,
        NEAR_BUS_RANGE_METERS,
        selectedBus?.vehicleId ?? null,
      );
    }
    if (telemetryScope === 'route' && (requestedRouteParam || activeRouteIdForStats)) {
      return filterVehiclesForSelectedRoute(
        filteredVehicles,
        requestedRouteParam ?? activeRouteIdForStats,
        routeOverlay,
        selectedBus?.vehicleId ?? null,
      );
    }
    return filteredVehicles;
  }, [
    telemetryScope,
    filteredVehicles,
    activeAnchor.longitude,
    activeAnchor.latitude,
    selectedBus,
    requestedRouteParam,
    activeRouteIdForStats,
    routeOverlay,
  ]);

  const orderedBuses = useMemo(() => {
    const score = (b: VehicleObservation): number => {
      let s = b.freshness === 'fresh' ? 10 : b.freshness === 'stale' ? 4 : 0;
      if (b.serviceNumber) s += 3;
      if (b.routeOrigin && b.routeDestination) s += 2;
      if (selectedBus && b.vehicleId === selectedBus.vehicleId) s += 50;
      return s;
    };
    return [...scopedMapVehicles].sort((a, b) => score(b) - score(a));
  }, [scopedMapVehicles, selectedBus]);

  const displayedBuses = useMemo(
    () => orderedBuses.slice(0, visibleLimit),
    [orderedBuses, visibleLimit],
  );

  const availableCategories = useMemo(() => {
    const present = new Set(vehicles.map((v) => v.busCategory));
    return CATEGORY_FILTER_ORDER.filter(
      (cat) => cat === 'express' || cat === 'pallevelugu' || present.has(cat),
    );
  }, [vehicles]);

  const nearbyRawVehicles = useMemo(
    () =>
      filterVehiclesWithinRange(
        vehicles,
        activeAnchor.longitude,
        activeAnchor.latitude,
        NEAR_BUS_RANGE_METERS,
        selectedBus?.vehicleId ?? null,
      ),
    [vehicles, activeAnchor.longitude, activeAnchor.latitude, selectedBus?.vehicleId],
  );

  const routeRawVehicles = useMemo(
    () =>
      activeRouteIdForStats
        ? filterVehiclesForSelectedRoute(
            vehicles,
            requestedRouteParam ?? activeRouteIdForStats,
            routeOverlay,
            selectedBus?.vehicleId ?? null,
          )
        : [],
    [vehicles, requestedRouteParam, activeRouteIdForStats, routeOverlay, selectedBus?.vehicleId],
  );

  const isServiceTrackingUnavailable =
    (telemetryScope === 'route' && hasExplicitRouteRequest && scopedMapVehicles.length === 0) ||
    Boolean(requestedBusId && !selectedBus && connectionState !== 'loading' && vehicles.length > 0);

  const scopedStats = useMemo(() => {
    if (telemetryScope === 'all') {
      return liveStats ?? calculateLiveStatistics(vehicles);
    }
    if (telemetryScope === 'route' && activeRouteIdForStats) {
      return calculateLiveStatistics(routeRawVehicles);
    }
    return calculateLiveStatistics(nearbyRawVehicles);
  }, [telemetryScope, liveStats, vehicles, nearbyRawVehicles, routeRawVehicles, activeRouteIdForStats]);

  const scopeBadgeLabel =
    telemetryScope === 'nearby'
      ? `${NEAR_BUS_RANGE_KM} km`
      : telemetryScope === 'route' && (requestedRouteParam || activeRouteIdForStats)
        ? routeOverlay?.route.shortName || requestedRouteParam || t(language, 'scopeSelectedRoute')
        : t(language, 'scopeAllBuses');

  const freshnessPills: Array<{ id: FreshnessFilter; label: string; dotClass: string }> = [
    { id: 'all', label: t(language, 'allFreshness'), dotClass: 'bg-[#B83208]' },
    { id: 'fresh', label: t(language, 'freshLabel'), dotClass: 'bg-[#16A34A]' },
    { id: 'stale', label: t(language, 'staleLabel'), dotClass: 'bg-amber-500' },
  ];

  return (
    <div className="relative flex h-full flex-1 min-h-0 overflow-hidden bg-bv-bg">
      {/* Collapsible Desktop Radar Sidebar */}
      <aside
        aria-label={t(language, 'navRadar')}
        className={`hidden lg:flex shrink-0 flex-col border-r border-bv-border bg-bv-surface transition-all duration-200 ${panelCollapsed ? 'w-12' : 'w-[310px]'
          }`}
      >
        <div className="flex items-center justify-between border-b border-bv-border px-3 py-2.5">
          {!panelCollapsed && (
            <span className="text-xs font-bold uppercase tracking-wider text-bv-text">
              {t(language, 'navRadar')} ({orderedBuses.length.toLocaleString()} · {scopeBadgeLabel})
            </span>
          )}
          <button
            type="button"
            onClick={() => setPanelCollapsed((p) => !p)}
            aria-label={t(language, 'toggleSidebar')}
            className="ml-auto flex h-8 w-8 items-center justify-center rounded-lg border border-bv-border text-bv-muted hover:text-bv-text"
          >
            {panelCollapsed ? (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {!panelCollapsed && (
          <>
            <div className="border-b border-bv-border p-3 space-y-2.5">
              <SearchBarWithResults
                id="radar-bus-search"
                language={language}
                value={searchQuery}
                results={filteredVehicles}
                onChange={onSearchChange}
                onSelectBus={onSelectBus}
                onSelectRoute={onSelectRoute}
                onSelectStop={onSelectStop}
              />

              {connectionState === 'loading' && vehicles.length === 0 ? (
                <StatsDashboardSkeleton />
              ) : (
                <LiveStatsDashboard
                  language={language}
                  stats={scopedStats}
                  scope={telemetryScope}
                  activeFilter={motionFilter}
                  hasRouteScope={Boolean(requestedRouteParam || activeRouteIdForStats)}
                  onChangeScope={(nextScope) => {
                    if (nextScope === 'all' && requestedRouteParam && onShowAllBuses) {
                      onShowAllBuses();
                      return;
                    }
                    setTelemetryScope(nextScope);
                  }}
                  onSelectFilter={onChangeMotionFilter}
                  compact
                />
              )}

              {/* GPS Freshness Filter */}
              <div className="grid grid-cols-3 gap-1.5">
                {freshnessPills.map((fp) => {
                  const active = freshnessFilter === fp.id;
                  return (
                    <button
                      key={fp.id}
                      type="button"
                      onClick={() => onChangeFreshness(fp.id)}
                      aria-pressed={active}
                      className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${active
                        ? 'border-[#B83208] bg-[#FCE1D6] text-[#B83208] dark:border-[#F4A261] dark:text-[#F4A261]'
                        : 'border-bv-border bg-bv-bg text-bv-muted hover:text-bv-text'
                        }`}
                    >
                      <span className={`h-2 w-2 rounded-full ${fp.dotClass}`} aria-hidden="true" />
                      <span className="truncate">{fp.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Service Categories */}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  aria-pressed={selectedCategories.length === 0 && !acOnly}
                  onClick={onClearCategories}
                  className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors ${selectedCategories.length === 0 && !acOnly
                    ? 'border-[#B83208] bg-[#B83208] text-white'
                    : 'border-bv-border bg-bv-bg text-bv-muted hover:text-bv-text'
                    }`}
                >
                  {t(language, 'allCategories')}
                </button>
                {onToggleAcOnly && (
                  <button
                    type="button"
                    aria-pressed={acOnly}
                    onClick={onToggleAcOnly}
                    className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors ${acOnly
                      ? 'border-[#0891B2] bg-[#0891B2] text-white'
                      : 'border-bv-border bg-bv-bg text-bv-muted hover:text-bv-text'
                      }`}
                  >
                    {t(language, 'acOnlyFilter')}
                  </button>
                )}
                {availableCategories.map((category) => {
                  const selected = selectedCategories.includes(category);
                  return (
                    <button
                      key={category}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onToggleCategory(category)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors ${selected
                        ? 'border-[#B83208] bg-[#B83208] text-white'
                        : 'border-bv-border bg-bv-bg text-bv-muted hover:text-bv-text'
                        }`}
                    >
                      {getCategoryLabel(language, category)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Scrollable Live Bus List */}
            <div className="flex-1 overflow-y-auto divide-y divide-bv-border">
              {connectionState === 'loading' && vehicles.length === 0 ? (
                <LoadingSkeleton label={t(language, 'loadingText')} theme={theme} />
              ) : displayedBuses.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    title={t(language, 'noResultsTitle')}
                    body={t(language, 'noResultsBody')}
                  />
                </div>
              ) : (
                <>
                  {displayedBuses.map((bus) => {
                    const isSelected = selectedBus?.vehicleId === bus.vehicleId;
                    const unknown = t(language, 'unknownValue');
                    const serviceLabel =
                      bus.serviceNumber ||
                      bus.registrationNumber ||
                      (bus.busCategory !== 'unclassified'
                        ? getCategoryLabel(language, bus.busCategory)
                        : t(language, 'apsrtcBusLabel'));
                    const sourceDest = formatVehicleCorridor(bus, null, language);
                    const catLabel =
                      bus.busCategory === 'unclassified'
                        ? t(language, 'apsrtcBusLabel')
                        : getCategoryLabel(language, bus.busCategory);
                    const plateOrDepot = bus.registrationNumber ?? bus.depot ?? unknown;
                    const freshnessDot =
                      bus.freshness === 'fresh' && !usingCachedSnapshot
                        ? 'bg-[#16A34A]'
                        : bus.latitude !== null && bus.longitude !== null
                          ? 'bg-amber-500'
                          : 'bg-red-500';

                    return (
                      <button
                        key={bus.vehicleId}
                        type="button"
                        onClick={() => onSelectBus(bus)}
                        aria-pressed={isSelected}
                        className={`flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors ${isSelected
                          ? 'bg-orange-50/90 dark:bg-orange-500/15 border-l-4 border-l-[#F97316]'
                          : 'hover:bg-bv-bg border-l-4 border-l-transparent'
                          }`}
                      >
                        <span
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${isSelected
                            ? 'bg-[#F97316] text-white'
                            : 'bg-[#0645E8]/10 text-[#0645E8] dark:text-[#00B8CF]'
                            }`}
                          aria-hidden="true"
                        >
                          <Bus className="h-3.5 w-3.5" />
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate text-xs font-bold text-bv-text">
                              {serviceLabel}
                            </span>
                            <span className="inline-flex shrink-0 items-center gap-1 rounded border border-bv-border bg-bv-surface px-1.5 py-0.5 text-[10px] font-medium text-bv-muted">
                              <span className={`h-1.5 w-1.5 rounded-full ${freshnessDot}`} />
                              {catLabel}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[11px] font-medium text-bv-muted">
                            {sourceDest}
                          </p>
                          <div className="mt-0.5 flex items-center justify-between text-[10px] text-bv-muted">
                            <span className="truncate">{plateOrDepot}</span>
                            {bus.speedKmh !== null && (
                              <span className="font-semibold text-bv-text">
                                {bus.speedKmh.toFixed(0)} km/h
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}

                  {orderedBuses.length > visibleLimit && (
                    <div className="p-3 text-center">
                      <button
                        type="button"
                        onClick={() => setVisibleLimit((n) => n + 100)}
                        className="w-full rounded-lg border border-bv-border bg-bv-bg py-2 text-xs font-semibold text-[#B83208] hover:border-[#B83208]"
                      >
                        {t(language, 'showMoreBtn')} ({(orderedBuses.length - visibleLimit).toLocaleString()} {language === 'te' ? 'మిగిలాయి' : 'remaining'})
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </aside>

      {/* Full-screen Map Viewport */}
      <div className="relative flex-1 min-w-0 h-full">
        <Suspense fallback={<LoadingSkeleton label={t(language, 'mapLoading')} theme={theme} />}>
          <RadarViewport
            ref={mapRef}
            language={language}
            theme={theme}
            viewMode={viewMode}
            vehicles={scopedMapVehicles}
            totalUnfilteredCount={vehicles.length}
            selectedVehicleId={selectedBus?.vehicleId ?? null}
            routeOverlay={routeOverlay}
            routeFitToken={routeFitToken}
            filterByRange={telemetryScope === 'nearby'}
            rangeCenter={rangeCenter}
            isFollowing={isFollowing}
            usingCachedSnapshot={usingCachedSnapshot}
            feedErrorMessage={feedErrorMessage}
            statusMessage={statusMessage}
            onSelectVehicle={onSelectBusById}
            onStopFollowing={onStopFollowing}
            onClearRouteOverlay={onClearRouteOverlay}
            onClearFilters={onClearAllFilters}
            onRetryFeed={onRetryFeed}
            onOpenAttribution={onOpenAttribution}
            onMotionFlagsChange={setMotionFlags}
            onViewportCenterChange={setViewportCenter}
          />
        </Suspense>

        {/* Mode 2 / Mode 3 Unavailable Notice when selected service/bus has no live GPS */}
        {isServiceTrackingUnavailable && (
          <div
            role="status"
            className="absolute left-4 top-4 z-30 max-w-sm rounded-[14px] border border-[#E9DAC8] bg-[#FFFAF3] p-3.5 shadow-lg text-xs text-[#360B19] space-y-2.5"
          >
            <div>
              <p className="font-serif text-sm font-bold text-[#41091B]">
                {routeOverlay?.route.shortName || requestedRouteParam || requestedBusId || 'APSRTC Service'}
              </p>
              <p className="mt-1 font-semibold text-[#B83208]">
                {language === 'te'
                  ? 'ఈ సర్వీసుకు ప్రస్తుతం లైవ్ ట్రాకింగ్ అందుబాటులో లేదు.'
                  : 'Live tracking is currently unavailable for this service.'}
              </p>
              {routeOverlay?.route.originStop && routeOverlay?.route.destinationStop && (
                <p className="mt-1 text-[11px] text-[#65564F]">
                  {routeOverlay.route.originStop} → {routeOverlay.route.destinationStop}
                  {routeOverlay.stops.length > 0 ? ` · ${routeOverlay.stops.length} ${t(language, 'stopsShortLabel')}` : ''}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onRetryFeed}
                className="rounded-lg border border-[#E9DAC8] bg-[#FFF8ED] px-2.5 py-1.5 font-bold text-[#3D0718] hover:border-[#B83208]"
              >
                {t(language, 'refreshFeedBtn')}
              </button>
              {(routeOverlay?.route.routeId || requestedRouteParam) && (
                <button
                  type="button"
                  onClick={onOpenTransitExplorer}
                  className="rounded-lg border border-[#E9DAC8] bg-[#FFF8ED] px-2.5 py-1.5 font-bold text-[#3D0718] hover:border-[#B83208]"
                >
                  {t(language, 'viewRouteStops')}
                </button>
              )}
              {onShowAllBuses && (
                <button
                  type="button"
                  onClick={onShowAllBuses}
                  className="rounded-lg bg-[#B83208] px-3 py-1.5 font-bold text-white hover:bg-[#962706]"
                >
                  {t(language, 'scopeAllBuses')}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Bottom-Left Compact Map Legend */}
        <div className={`hidden lg:block absolute z-20 ${selectedBus ? 'top-4 left-4' : 'bottom-4 left-4'}`}>
          <MapLegend language={language} />
        </div>

        {/* Mobile Floating Search + Category Strip */}
        <div className="lg:hidden pointer-events-none absolute inset-x-0 top-0 z-20 p-2.5 space-y-2">
          <div className="pointer-events-auto rounded-xl border border-bv-border bg-bv-surface p-2 shadow-md">
            <SearchBarWithResults
              id="mobile-radar-search"
              language={language}
              value={searchQuery}
              results={filteredVehicles}
              onChange={onSearchChange}
              onSelectBus={onSelectBus}
              onSelectRoute={onSelectRoute}
              onSelectStop={onSelectStop}
            />
          </div>
          <div className="pointer-events-auto">
            <MobileFilterStrip
              language={language}
              selectedCategories={selectedCategories}
              freshnessFilter={freshnessFilter}
              onToggleCategory={onToggleCategory}
              onChangeFreshness={onChangeFreshness}
              onClearCategories={onClearCategories}
            />
          </div>
        </div>

        {/* Right-side Floating Map Controls */}
        <div className="absolute right-2.5 top-[116px] lg:top-4 lg:right-4 z-20">
          <MapControls
            language={language}
            viewMode={viewMode}
            hasSelectedBus={Boolean(selectedBus && selectedBus.latitude !== null && selectedBus.longitude !== null)}
            isFollowing={isFollowing}
            onToggleFollow={onToggleFollow}
            onRecenterBus={() => {
              if (selectedBus?.longitude != null && selectedBus?.latitude != null) {
                mapRef.current?.flyToLocation(selectedBus.longitude, selectedBus.latitude, 14);
              }
            }}
            onFitAllBuses={() => mapRef.current?.fitAllBuses()}
            onRefreshFeed={onRetryFeed}
            onToggleViewMode={onToggleViewMode}
            onZoomIn={() => mapRef.current?.zoomIn()}
            onZoomOut={() => mapRef.current?.zoomOut()}
            onLocate={onLocate}
            onResetView={onResetMap}
          />
        </div>

        {/* Desktop Bottom-Left Selected Bus Card */}
        {selectedBus && (
          <div className="hidden lg:block absolute bottom-4 left-4 z-20 w-[370px] max-w-[calc(100%-2rem)]">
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

        {/* Mobile Bottom Sheet */}
        <MobileBottomSheet
          language={language}
          isExpanded={sheetExpanded}
          onToggleExpand={() => setSheetExpanded((prev) => !prev)}
          vehicles={filteredVehicles}
          selectedBus={selectedBus}
          busRoute={selectedBusRoute}
          delayPrediction={delayPrediction}
          isSaved={isSaved}
          isFollowing={isFollowing}
          usingCachedSnapshot={usingCachedSnapshot}
          onSelectBus={onSelectBus}
          onCloseSelectedBus={onClearSelection}
          onToggleSave={onToggleSaveBus}
          onToggleFollow={onToggleFollow}
          onViewTransitExplorer={onOpenTransitExplorer}
          onOpen3DCoach={onOpen3DCoach}
        />
      </div>
    </div>
  );
}
