import {
  Check,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Info,
  Navigation,
  Radar,
  Share2,
  X,
} from 'lucide-react';
import { type RefObject, Suspense, lazy, useEffect, useRef, useState } from 'react';
import { BusPhoto } from '@/components/BusPhoto';
import { FeedStatusBadge } from '@/components/FeedStatusBadge';
import { LiveStatsDashboard, type MotionCounterFilter, type TelemetryScope } from '@/components/LiveStatsDashboard';
import { MapControls } from '@/components/MapControls';
import { MapLegend } from '@/components/MapLegend';
import type { RadarViewportHandle } from '@/components/RadarViewport';
import { SearchBarWithResults } from '@/components/SearchBarWithResults';
import { MapInfoSkeleton, StatsDashboardSkeleton } from '@/components/StateViews';
import type {
  BusCategory,
  FeedConnectionState,
  FeedStatus,
  FrontendErrorKind,
  Language,
  RouteDetail,
  RouteSummary,
  StopSummary,
  VehicleObservation,
  ViewMode,
} from '@/types/transit';
import { computeVerifiedArrivalCountdown } from '@/utils/arrivalCountdown';
import {
  getBusAmenities,
  getBusCategory,
  getGPSStatus,
  normalizeBusType,
} from '@/utils/busCategories';
import { formatGpsAgeIst } from '@/utils/formatTime';
import { t } from '@/utils/i18n';
import { AP_CENTER } from '@/utils/mapConfig';
import { computeTripProgress, haversineMeters } from '@/utils/roadMatch';
import {
  filterVehiclesForSelectedRoute,
  filterVehiclesWithinRange,
  NEAR_BUS_RANGE_KM,
  NEAR_BUS_RANGE_METERS,
} from '@/utils/vehicleFilters';
import { calculateLiveStatistics, type LiveStatistics } from '@/utils/vehicleStats';

const RadarViewport = lazy(() => import('@/components/RadarViewport'));

type SheetDetent = 'collapsed' | 'half' | 'full';

interface MobileLiveMapPageProps {
  language: Language;
  connectionState: FeedConnectionState;
  feedStatus: FeedStatus | null;
  frontendErrorKind: FrontendErrorKind | null;
  nextReconnectInSec: number | null;
  searchQuery: string;
  selectedCategories: BusCategory[];
  motionFilter?: MotionCounterFilter;
  acOnly?: boolean;
  viewMode: ViewMode;
  vehicles: VehicleObservation[];
  filteredVehicles: VehicleObservation[];
  liveStats?: LiveStatistics;
  selectedBus: VehicleObservation | null;
  selectedBusRoute: RouteDetail | null;
  routeOverlay: RouteDetail | null;
  requestedRouteParam?: string | null;
  requestedBusId?: string | null;
  routeFitToken: number;
  isFollowing: boolean;
  usingCachedSnapshot: boolean;
  rangeCenter?: { longitude: number; latitude: number } | null;
  statusMessage: string | null;
  mapRef: RefObject<RadarViewportHandle>;
  onSearchChange: (q: string) => void;
  onToggleCategory: (cat: BusCategory) => void;
  onClearCategories: () => void;
  onChangeMotionFilter?: (next: MotionCounterFilter) => void;
  onToggleAcOnly?: () => void;
  onToggleViewMode: () => void;
  onSelectBus: (bus: VehicleObservation) => void;
  onSelectBusById: (vehicleId: string) => void;
  onSelectRoute: (route: RouteSummary) => void;
  onSelectStop: (stop: StopSummary) => void;
  onLocate: () => void;
  onResetMap: () => void;
  onStopFollowing: () => void;
  onToggleFollow: () => void;
  onClearRouteOverlay: () => void;
  onShowAllBuses?: () => void;
  onClearFilters: () => void;
  onRetryFeed: () => void;
  onOpenAttribution: () => void;
  onOpenBusDetails: (busId: string) => void;
}

const LIVE_CATEGORIES: Array<{ id: BusCategory; dotHex: string }> = [
  { id: 'pallevelugu', dotHex: '#15803D' },
  { id: 'express', dotHex: '#0284C7' },
  { id: 'super_luxury', dotHex: '#B83208' },
  { id: 'ultra_deluxe', dotHex: '#7C3AED' },
  { id: 'indra', dotHex: '#0891B2' },
  { id: 'garuda', dotHex: '#D97706' },
  { id: 'amaravathi', dotHex: '#B45309' },
];

function formatGpsAgeCompact(iso: string | null, language: Language, unknown: string): string {
  return formatGpsAgeIst(iso, language, unknown, Date.now(), true);
}

/**
 * Sanchari Yatra Screen 3 — Warm Cream & Terracotta Live Tracking Map (/live):
 * Warm cream land (#F5EEDC), terracotta route (#C44317), white directional arrows,
 * miniature SVG buses with warm orange halo, and draggable cream bottom sheet (23% / 55% / 85%).
 */
export function MobileLiveMapPage({
  language,
  connectionState,
  feedStatus,
  frontendErrorKind,
  nextReconnectInSec,
  searchQuery,
  selectedCategories,
  motionFilter = 'all',
  acOnly = false,
  viewMode,
  vehicles,
  filteredVehicles,
  liveStats,
  selectedBus,
  selectedBusRoute,
  routeOverlay,
  requestedRouteParam = null,
  requestedBusId = null,
  routeFitToken,
  isFollowing,
  usingCachedSnapshot,
  rangeCenter = null,
  statusMessage,
  mapRef,
  onSearchChange,
  onToggleCategory,
  onClearCategories,
  onChangeMotionFilter,
  onToggleAcOnly,
  onToggleViewMode,
  onSelectBus,
  onSelectBusById,
  onSelectRoute,
  onSelectStop,
  onLocate,
  onResetMap,
  onStopFollowing,
  onToggleFollow,
  onClearRouteOverlay,
  onShowAllBuses,
  onClearFilters,
  onRetryFeed,
  onOpenAttribution,
  onOpenBusDetails,
}: MobileLiveMapPageProps) {
  const [detent, setDetent] = useState<SheetDetent>('collapsed');
  const [shareToast, setShareToast] = useState(false);
  const [followPausedByDrag, setFollowPausedByDrag] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(60);
  const hasExplicitRouteRequest = Boolean(requestedRouteParam || routeOverlay);
  const [telemetryScope, setTelemetryScope] = useState<TelemetryScope>(() =>
    requestedRouteParam ? 'route' : 'all',
  );
  const [viewportCenter, setViewportCenter] = useState<{ longitude: number; latitude: number } | null>(
    null,
  );
  const dragStartYRef = useRef<number | null>(null);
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

  useEffect(() => {
    // Re-trigger subtle viewport adjustment cleanly after bottom-sheet detent transition.
    const timer = window.setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
    }, 240);
    return () => window.clearTimeout(timer);
  }, [detent, selectedBus?.vehicleId]);

  const unknown = t(language, 'unknownValue');
  const routeTitle =
    routeOverlay?.route.originStop && routeOverlay.route.destinationStop
      ? `${routeOverlay.route.originStop} → ${routeOverlay.route.destinationStop}`
      : routeOverlay?.route.longName ?? null;

  const selectedCategory = selectedBus
    ? normalizeBusType(selectedBus.rawServiceType ?? selectedBus.busCategory, {
        electric: busCategoryIsElectric(selectedBus.busCategory),
      })
    : 'unclassified';

  const busCategoryLabel =
    selectedCategory === 'unclassified'
      ? t(language, 'apsrtcBusLabel')
      : getBusCategory(selectedCategory, language);
  const amenities = getBusAmenities(
    selectedCategory,
    selectedBus?.ac,
    selectedBus?.seatsTotal,
    language,
  );
  const gpsStatus = getGPSStatus(selectedBus, usingCachedSnapshot, language);

  const originText =
    selectedBus?.routeOrigin ??
    selectedBusRoute?.route.originStop ??
    routeOverlay?.route.originStop ??
    null;
  const destText =
    selectedBus?.routeDestination ??
    selectedBusRoute?.route.destinationStop ??
    routeOverlay?.route.destinationStop ??
    null;
  const busRouteLabel =
    originText && destText
      ? `${originText} → ${destText}`
      : routeTitle || unknown;

  const activeStops = selectedBusRoute?.stops ?? routeOverlay?.stops ?? [];
  const { currentIndex, progressPct } = selectedBus
    ? computeTripProgress(
        activeStops,
        selectedBus.currentStopSequence,
        selectedBus.upcomingStopId,
      )
    : { currentIndex: -1, progressPct: 0 };

  const previousStop = currentIndex > 0 ? activeStops[currentIndex - 1] : null;
  const nextStop = currentIndex >= 0 ? activeStops[currentIndex] : activeStops[0] ?? null;
  const lastStop = activeStops.length > 0 ? activeStops[activeStops.length - 1] : null;
  const remainingKm =
    selectedBus?.latitude !== null &&
    selectedBus?.latitude !== undefined &&
    selectedBus?.longitude !== null &&
    selectedBus?.longitude !== undefined &&
    lastStop
      ? Math.max(
          0,
          Math.round(
            haversineMeters(
              selectedBus.longitude,
              selectedBus.latitude,
              lastStop.longitude,
              lastStop.latitude,
            ) / 1000,
          ),
        )
      : null;

  const handleShareBus = async () => {
    if (!selectedBus) return;
    const shareUrl = `${window.location.origin}/live?bus=${encodeURIComponent(selectedBus.vehicleId)}`;
    const shareTitle = `Sanchari Yatra · ${busCategoryLabel} ${selectedBus.serviceNumber ?? ''}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: shareTitle, url: shareUrl });
        return;
      }
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
        setShareToast(true);
        window.setTimeout(() => setShareToast(false), 2000);
      }
    } catch {
      // User dismissed native share cleanly.
    }
  };

  const cycleDetent = () => {
    setDetent((prev) => (prev === 'collapsed' ? 'half' : prev === 'half' ? 'full' : 'collapsed'));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragStartYRef.current = e.clientY;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const deltaY = e.clientY - dragStartYRef.current;
    dragStartYRef.current = null;
    if (deltaY < -35) {
      setDetent((prev) => (prev === 'collapsed' ? 'half' : 'full'));
    } else if (deltaY > 35) {
      setDetent((prev) => (prev === 'full' ? 'half' : 'collapsed'));
    }
  };

  const handleMapDragPause = () => {
    if (isFollowing) {
      setFollowPausedByDrag(true);
    }
    onStopFollowing();
  };

  const handleResumeFollow = () => {
    setFollowPausedByDrag(false);
    if (!isFollowing) {
      onToggleFollow();
    }
  };

  const sheetMaxHeight =
    detent === 'full' ? '85dvh' : detent === 'half' ? '55dvh' : '24dvh';

  const statusPillCls =
    gpsStatus.badgeColor === 'green'
      ? 'bg-green-100 text-[#15803D] border border-[#15803D]/30'
      : gpsStatus.badgeColor === 'orange'
        ? 'bg-[#FCE1D6] text-[#B83208] border border-[#B83208]/30'
        : gpsStatus.badgeColor === 'red'
          ? 'bg-red-100 text-[#DC2626] border border-red-300'
          : 'bg-[#FFF9F0] text-[#65564F] border border-[#E9DAC8]';

  const activeAnchor = viewportCenter ?? rangeCenter ?? {
    longitude: AP_CENTER[0],
    latitude: AP_CENTER[1],
  };

  const activeRouteIdForStats =
    requestedRouteParam ?? routeOverlay?.route.routeId ?? selectedBus?.routeId ?? null;

  const scopedMapVehicles =
    telemetryScope === 'nearby'
      ? filterVehiclesWithinRange(
          filteredVehicles,
          activeAnchor.longitude,
          activeAnchor.latitude,
          NEAR_BUS_RANGE_METERS,
          selectedBus?.vehicleId ?? null,
        )
      : telemetryScope === 'route' && (requestedRouteParam || activeRouteIdForStats)
        ? filterVehiclesForSelectedRoute(
            filteredVehicles,
            requestedRouteParam ?? activeRouteIdForStats,
            routeOverlay,
            selectedBus?.vehicleId ?? null,
          )
        : filteredVehicles;

  const previewList = scopedMapVehicles.slice(0, visibleLimit);
  const serviceBadgeText = selectedBus?.serviceNumber || selectedBus?.registrationNumber || null;

  const nearbyRawVehicles = filterVehiclesWithinRange(
    vehicles,
    activeAnchor.longitude,
    activeAnchor.latitude,
    NEAR_BUS_RANGE_METERS,
    selectedBus?.vehicleId ?? null,
  );
  const routeRawVehicles = activeRouteIdForStats
    ? filterVehiclesForSelectedRoute(
        vehicles,
        requestedRouteParam ?? activeRouteIdForStats,
        routeOverlay,
        selectedBus?.vehicleId ?? null,
      )
    : [];
  const isServiceTrackingUnavailable =
    (telemetryScope === 'route' && hasExplicitRouteRequest && scopedMapVehicles.length === 0) ||
    Boolean(requestedBusId && !selectedBus && connectionState !== 'loading' && vehicles.length > 0);
  const scopedStats =
    telemetryScope === 'all'
      ? liveStats ?? calculateLiveStatistics(vehicles)
      : telemetryScope === 'route' && activeRouteIdForStats
        ? calculateLiveStatistics(routeRawVehicles)
        : calculateLiveStatistics(nearbyRawVehicles);

  const scopeBadgeText =
    telemetryScope === 'nearby'
      ? `${NEAR_BUS_RANGE_KM} km`
      : telemetryScope === 'route' && (requestedRouteParam || activeRouteIdForStats)
        ? routeOverlay?.route.shortName || requestedRouteParam || t(language, 'scopeSelectedRoute')
        : t(language, 'scopeAllBuses');

  const selectedArrivalInfo = selectedBus
    ? computeVerifiedArrivalCountdown(
        selectedBus,
        selectedBusRoute ?? routeOverlay,
        nextStop,
        usingCachedSnapshot,
        language,
      )
    : null;

  return (
    <div className="flex h-[calc(100dvh-60px)] w-full flex-col bg-[#FFF9F0]">
      {/* Compact Cream Live Tracking Sub-header */}
      <div className="z-30 shrink-0 border-b border-[#E9DAC8] bg-[#FFFAF3] px-4 py-2 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Radar className="h-5 w-5 shrink-0 text-[#B83208]" aria-hidden="true" />
            <h1 className="truncate font-serif text-[17px] font-bold text-[#41091B]">
              {t(language, 'trackLiveBtn')}
            </h1>
          </div>

          <FeedStatusBadge
            state={connectionState}
            language={language}
            liveCount={
              vehicles.length > 0
                ? (liveStats?.freshGPS ?? vehicles.filter((v) => v.freshness === 'fresh').length)
                : (feedStatus?.freshVehicleCount ?? 0)
            }
            feedStatus={feedStatus}
            frontendErrorKind={frontendErrorKind}
            nextReconnectInSec={nextReconnectInSec}
            onRetry={onRetryFeed}
            compact
          />
        </div>

        {routeTitle && (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-[#FCE1D6] px-2.5 py-1 text-xs text-[#B83208]">
            <span className="truncate font-semibold">
              {selectedBus?.serviceNumber || routeOverlay?.route.shortName
                ? `${selectedBus?.serviceNumber || routeOverlay?.route.shortName} · `
                : ''}
              {routeTitle}
            </span>
            <button
              type="button"
              onClick={onClearRouteOverlay}
              aria-label={t(language, 'clearRouteOverlay')}
              className="shrink-0 rounded p-0.5 hover:bg-white/60"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        <SearchBarWithResults
          id="mobile-live-radar-search"
          language={language}
          value={searchQuery}
          results={filteredVehicles}
          onChange={onSearchChange}
          onSelectBus={(bus) => {
            setFollowPausedByDrag(false);
            onSelectBus(bus);
            setDetent('collapsed');
          }}
          onSelectRoute={onSelectRoute}
          onSelectStop={onSelectStop}
        />

        {/* Category Filter Pills + Collapsible Live Movement Dashboard */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={() => setStatsOpen((p) => !p)}
            aria-expanded={statsOpen}
            className={`min-h-[34px] shrink-0 rounded-full border px-3 text-[11px] font-bold transition-colors ${
              statsOpen || motionFilter !== 'all'
                ? 'border-[#B83208] bg-[#FCE1D6] text-[#B83208]'
                : 'border-[#E9DAC8] bg-[#FFF9F0] text-[#41091B]'
            }`}
          >
            {language === 'te' ? 'గణాంకాలు' : 'Stats'} · {scopedStats.movingVehicles} {t(language, 'movingBusesLabel')}
          </button>
          <button
            type="button"
            onClick={onClearCategories}
            aria-pressed={selectedCategories.length === 0 && !acOnly}
            className={`min-h-[34px] shrink-0 rounded-full px-3 text-[11px] font-semibold transition-colors ${
              selectedCategories.length === 0 && !acOnly
                ? 'bg-[#B83208] text-white'
                : 'border border-[#E9DAC8] bg-[#FFF9F0] text-[#360B19]'
            }`}
          >
            {t(language, 'allCategories')}
          </button>
          {onToggleAcOnly && (
            <button
              type="button"
              onClick={onToggleAcOnly}
              aria-pressed={acOnly}
              className={`min-h-[34px] shrink-0 rounded-full px-3 text-[11px] font-semibold transition-colors ${
                acOnly
                  ? 'bg-[#0891B2] text-white'
                  : 'border border-[#E9DAC8] bg-[#FFF9F0] text-[#360B19]'
              }`}
            >
              {t(language, 'acOnlyFilter')}
            </button>
          )}
          {LIVE_CATEGORIES.map(({ id, dotHex }) => {
            const active = selectedCategories.includes(id);
            return (
              <button
                key={id}
                type="button"
                onClick={() => onToggleCategory(id)}
                aria-pressed={active}
                className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold transition-colors ${
                  active
                    ? 'bg-[#B83208] text-white'
                    : 'border border-[#E9DAC8] bg-[#FFF9F0] text-[#360B19]'
                }`}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: active ? '#FFFFFF' : dotHex }}
                  aria-hidden="true"
                />
                <span>{getBusCategory(id, language)}</span>
              </button>
            );
          })}
        </div>

        {statsOpen && (
          <div className="pt-0.5">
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
          </div>
        )}
      </div>

      {/* Flexible Warm Map Container + Cream Bottom Sheet */}
      <div className="map-container">
        <Suspense fallback={<MapInfoSkeleton label={t(language, 'mapLoading')} />}>
          <RadarViewport
            ref={mapRef}
            language={language}
            theme="light"
            viewMode={viewMode}
            vehicles={scopedMapVehicles}
            totalUnfilteredCount={vehicles.length}
            selectedVehicleId={selectedBus?.vehicleId ?? null}
            routeOverlay={routeOverlay}
            endpointPalette="mobile"
            routeFitToken={routeFitToken}
            bottomPaddingPx={selectedBus ? 185 : 0}
            filterByRange={telemetryScope === 'nearby'}
            rangeCenter={rangeCenter}
            isFollowing={isFollowing}
            usingCachedSnapshot={usingCachedSnapshot}
            feedErrorMessage={null}
            statusMessage={statusMessage}
            onSelectVehicle={(vid) => {
              setFollowPausedByDrag(false);
              onSelectBusById(vid);
            }}
            onStopFollowing={handleMapDragPause}
            onClearRouteOverlay={onClearRouteOverlay}
            onClearFilters={onClearFilters}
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
            className="absolute left-3 right-16 top-3 z-30 rounded-[14px] border border-[#E9DAC8] bg-[#FFFAF3] p-3 shadow-lg text-xs text-[#360B19] space-y-2"
          >
            <div>
              <p className="font-serif text-[14px] font-bold text-[#41091B]">
                {routeOverlay?.route.shortName || requestedRouteParam || requestedBusId || 'APSRTC Service'}
              </p>
              <p className="mt-0.5 font-semibold text-[#B83208]">
                {language === 'te'
                  ? 'ఈ సర్వీసుకు ప్రస్తుతం లైవ్ ట్రాకింగ్ అందుబాటులో లేదు.'
                  : 'Live tracking is currently unavailable for this service.'}
              </p>
              {routeOverlay?.route.originStop && routeOverlay?.route.destinationStop && (
                <p className="mt-0.5 text-[11px] text-[#65564F]">
                  {routeOverlay.route.originStop} → {routeOverlay.route.destinationStop}
                  {routeOverlay.stops.length > 0 ? ` · ${routeOverlay.stops.length} ${t(language, 'stopsShortLabel')}` : ''}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onRetryFeed}
                className="min-h-[36px] rounded-lg border border-[#E9DAC8] bg-[#FFF8ED] px-2.5 font-bold text-[#3D0718]"
              >
                {t(language, 'refreshFeedBtn')}
              </button>
              {onShowAllBuses && (
                <button
                  type="button"
                  onClick={onShowAllBuses}
                  className="min-h-[36px] rounded-lg bg-[#B83208] px-3 font-bold text-white"
                >
                  {t(language, 'scopeAllBuses')}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Bottom-Left Compact Map Legend */}
        {!selectedBus && (
          <div className="absolute bottom-[138px] left-3 z-20">
            <MapLegend language={language} compact />
          </div>
        )}

        {/* Floating Recenter Pill */}
        {selectedBus && followPausedByDrag && !isFollowing && (
          <button
            type="button"
            onClick={handleResumeFollow}
            className="absolute left-3 top-3 z-20 inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-[#E9DAC8] bg-[#FFFAF3] px-3.5 text-xs font-bold text-[#B83208] shadow-md hover:bg-[#FCE1D6]"
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{language === 'te' ? 'బస్సుపైకి రీసెంటర్' : 'Recenter Bus'}</span>
          </button>
        )}

        {/* Right Floating Map Controls */}
        <div className="absolute right-3 top-3 z-20">
          <MapControls
            language={language}
            viewMode={viewMode}
            showViewToggle
            showReset
            touchLarge
            hasSelectedBus={Boolean(selectedBus && selectedBus.latitude !== null && selectedBus.longitude !== null)}
            isFollowing={isFollowing}
            onToggleFollow={() => {
              setFollowPausedByDrag(false);
              onToggleFollow();
            }}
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

        {/* Cream Draggable Bottom Information Sheet (Collapsed ~24dvh / Half 55dvh / Expanded 85dvh) */}
        <section
          aria-label="Live bus tracking details"
          className="absolute inset-x-0 bottom-0 z-30 flex flex-col rounded-t-[24px] border-t border-[#E9DAC8] bg-[#FFFAF3] shadow-[0_-10px_28px_rgba(65,9,27,0.14)] transition-[max-height] duration-200 pb-[env(safe-area-inset-bottom)]"
          style={{
            maxHeight: selectedBus ? sheetMaxHeight : detent === 'collapsed' ? '130px' : '58dvh',
          }}
        >
          {/* Drag Handle + Detent Switcher */}
          <div
            onPointerDown={handlePointerDown}
            onPointerUp={handlePointerUp}
            className="flex touch-none items-center justify-between px-4 pt-2 pb-1 cursor-grab active:cursor-grabbing"
          >
            <span className="w-10" aria-hidden="true" />
            <div className="h-1.5 w-11 rounded-full bg-[#CBB8AE]" aria-hidden="true" />
            <button
              type="button"
              onClick={cycleDetent}
              aria-expanded={detent !== 'collapsed'}
              aria-label={detent === 'full' ? 'Collapse bus sheet' : 'Expand bus sheet'}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#65564F] hover:bg-[#FCE1D6]"
            >
              {detent === 'full' ? (
                <ChevronDown className="h-5 w-5" aria-hidden="true" />
              ) : (
                <ChevronUp className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>

          {selectedBus ? (
            <>
              <div className="flex-1 overflow-y-auto px-4 pb-2 space-y-2.5">
                {/* Summary Row: Photo + Maroon Serif Category · Service + Green Live Pill + Speed/Age */}
                <div className="flex items-start gap-3">
                  <BusPhoto
                    category={selectedCategory}
                    rawServiceType={selectedBus.rawServiceType}
                    language={language}
                    className="h-14 w-16 shrink-0 rounded-[12px]"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="truncate font-serif text-[clamp(16px,4.4vw,20px)] font-bold leading-tight text-[#41091B]">
                        {busCategoryLabel}
                        {serviceBadgeText ? ` · ${serviceBadgeText}` : ''}
                      </h2>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusPillCls}`}
                      >
                        {gpsStatus.badgeColor === 'green' && (
                          <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
                        )}
                        <span>{gpsStatus.label}</span>
                      </span>
                    </div>

                    <p className="mt-0.5 truncate text-[13px] font-semibold text-[#360B19]">
                      {busRouteLabel}
                    </p>
                    <p className="mt-0.5 text-[12px] font-medium text-[#65564F]">
                      {selectedBus.speedKmh !== null
                        ? `${Math.round(selectedBus.speedKmh)} km/h`
                        : unknown}{' '}
                      · {formatGpsAgeCompact(selectedBus.observedAt, language, unknown)}
                      {selectedArrivalInfo?.isLiveSupported && selectedArrivalInfo.isEstimated
                        ? ` · ${selectedArrivalInfo.primaryText}`
                        : ''}
                    </p>
                  </div>
                </div>

                {/* Expanded Panel Details */}
                {detent !== 'collapsed' && (
                  <div className="space-y-3 border-t border-[#E9DAC8] pt-3 text-xs">
                    <div className="grid grid-cols-2 gap-2.5 rounded-[12px] border border-[#E9DAC8] bg-[#FFF9F0] p-3">
                      <div>
                        <span className="block text-[10px] uppercase text-[#65564F]">
                          Category & Class
                        </span>
                        <strong className="text-[#360B19]">
                          {busCategoryLabel}
                          {amenities.acLabel ? ` · ${amenities.acLabel}` : ''}
                        </strong>
                      </div>
                      <div>
                        <span className="block text-[10px] uppercase text-[#65564F]">
                          Service / Reg No
                        </span>
                        <strong className="text-[#360B19]">
                          {selectedBus.serviceNumber ?? unknown} ·{' '}
                          {selectedBus.registrationNumber ?? unknown}
                        </strong>
                      </div>
                      {selectedBus.depot && (
                        <div>
                          <span className="block text-[10px] uppercase text-[#65564F]">Depot</span>
                          <strong className="text-[#360B19]">{selectedBus.depot}</strong>
                        </div>
                      )}
                      {remainingKm !== null && (
                        <div>
                          <span className="block text-[10px] uppercase text-[#65564F]">
                            Remaining Distance
                          </span>
                          <strong className="text-[#360B19]">~{remainingKm} km</strong>
                        </div>
                      )}
                      {previousStop && (
                        <div>
                          <span className="block text-[10px] uppercase text-[#65564F]">
                            Previous Stop
                          </span>
                          <strong className="text-[#360B19]">{previousStop.stopName}</strong>
                        </div>
                      )}
                      {nextStop && (
                        <div>
                          <span className="block text-[10px] uppercase text-[#65564F]">
                            {t(language, 'fieldNextStop')}
                          </span>
                          <strong className="text-[#360B19]">{nextStop.stopName}</strong>
                        </div>
                      )}
                      {selectedArrivalInfo && (
                        <div className="col-span-2 rounded-lg border border-[#E9DAC8] bg-[#FFFAF3] px-2.5 py-2">
                          <span className="block text-[10px] uppercase text-[#65564F]">
                            {t(language, 'fieldEta')}
                          </span>
                          <strong className="text-[#15803D]">{selectedArrivalInfo.primaryText}</strong>
                          {selectedArrivalInfo.secondaryText && (
                            <span className="block text-[11px] text-[#65564F]">
                              {selectedArrivalInfo.secondaryText}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {activeStops.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-semibold text-[#65564F]">
                          <span>Journey progress</span>
                          <span>{progressPct}%</span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#E9DAC8]">
                          <div
                            className="h-full rounded-full bg-[#C44317]"
                            style={{ width: `${Math.max(4, progressPct)}%` }}
                          />
                        </div>
                        <ul className="max-h-48 overflow-y-auto divide-y divide-[#E9DAC8] rounded-[12px] border border-[#E9DAC8] bg-[#FFF9F0] px-3">
                          {activeStops.map((s, idx) => {
                            const done = currentIndex >= 0 && idx < currentIndex;
                            const curr = currentIndex >= 0 && idx === currentIndex;
                            return (
                              <li
                                key={`${s.stopId}-${s.stopSequence}`}
                                className="flex items-center justify-between py-2 text-xs"
                              >
                                <span
                                  className={`font-medium ${curr ? 'font-bold text-[#B83208]' : 'text-[#360B19]'}`}
                                >
                                  {done ? '✓ ' : curr ? '● ' : '○ '}
                                  {s.stopName}
                                </span>
                                <span className="text-[#65564F] tabular-nums">
                                  {(s.arrivalTime ?? s.departureTime ?? '--:--').slice(0, 5)}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleShareBus()}
                        className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-[12px] border border-[#E9DAC8] bg-[#FFF9F0] text-xs font-bold text-[#360B19] hover:border-[#B83208]"
                      >
                        {shareToast ? (
                          <Check className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                        ) : (
                          <Share2 className="h-3.5 w-3.5 text-[#B83208]" aria-hidden="true" />
                        )}
                        <span>{shareToast ? 'Link copied' : 'Share tracking'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenBusDetails(selectedBus.vehicleId)}
                        className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-[12px] border border-[#B83208] bg-[#FFFAF3] text-xs font-bold text-[#B83208]"
                      >
                        <Info className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{language === 'te' ? 'పూర్తి వివరాలు' : 'Bus Details'}</span>
                      </button>
                    </div>

                    {motionFlags.isInterpolated && gpsStatus.badgeColor === 'green' && (
                      <p className="text-[11px] text-[#65564F]">{t(language, 'interpolatedRouteTag')}</p>
                    )}
                  </div>
                )}
              </div>

              {/* Sticky Terracotta Follow Bus CTA */}
              <div className="shrink-0 px-4 pt-1 pb-2.5">
                <button
                  type="button"
                  disabled={selectedBus.latitude === null || selectedBus.longitude === null}
                  onClick={() => {
                    setFollowPausedByDrag(false);
                    onToggleFollow();
                  }}
                  className={`flex h-12 w-full items-center justify-center gap-2 rounded-[12px] text-[16px] font-bold text-white transition-colors disabled:opacity-45 ${
                    isFollowing ? 'bg-[#41091B]' : 'bg-[#B83208] hover:bg-[#962706]'
                  }`}
                >
                  <Navigation className="h-4 w-4 text-white" aria-hidden="true" />
                  <span>
                    {isFollowing
                      ? t(language, 'exitFollowBtn')
                      : t(language, 'followBus')}
                  </span>
                </button>
              </div>
            </>
          ) : (
            <div className="flex-1 overflow-y-auto px-4 pb-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="font-serif text-xs font-bold text-[#41091B]">
                  {t(language, 'tabLiveBuses')} ({scopedMapVehicles.length.toLocaleString()} · {scopeBadgeText})
                </p>
                <p className="text-[11px] text-[#65564F]">
                  {language === 'te' ? 'మ్యాప్‌పై బస్సు నొక్కండి' : 'Tap any bus on the road'}
                </p>
              </div>

              {detent !== 'collapsed' && (
                <>
                <ul className="divide-y divide-[#E9DAC8] max-h-60 overflow-y-auto">
                  {previewList.map((bus) => {
                    const cat = normalizeBusType(bus.rawServiceType ?? bus.busCategory);
                    return (
                      <li key={bus.vehicleId}>
                        <button
                          type="button"
                          onClick={() => {
                            setFollowPausedByDrag(false);
                            onSelectBus(bus);
                            setDetent('collapsed');
                          }}
                          className="flex min-h-[52px] w-full items-center justify-between gap-2.5 py-2 text-left"
                        >
                          <BusPhoto
                            category={cat}
                            rawServiceType={bus.rawServiceType}
                            language={language}
                            className="h-10 w-10 shrink-0 rounded-lg"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-bold text-[#41091B]">
                              {getBusCategory(cat, language)}
                              {bus.serviceNumber ? ` · ${bus.serviceNumber}` : ''}
                            </p>
                            <p className="truncate text-[11px] text-[#65564F]">
                              {bus.routeOrigin && bus.routeDestination
                                ? `${bus.routeOrigin} → ${bus.routeDestination}`
                                : bus.registrationNumber ?? unknown}
                            </p>
                          </div>
                          <span className="shrink-0 text-xs font-bold text-[#B83208]">
                            {bus.speedKmh !== null ? `${bus.speedKmh.toFixed(0)} km/h` : ''}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {scopedMapVehicles.length > visibleLimit && (
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((n) => n + 60)}
                    className="flex min-h-[40px] w-full items-center justify-center rounded-[10px] border border-[#E9DAC8] bg-[#FFF9F0] text-xs font-bold text-[#B83208]"
                  >
                    {t(language, 'showMoreBtn')} ({(scopedMapVehicles.length - visibleLimit).toLocaleString()})
                  </button>
                )}
                </>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function busCategoryIsElectric(cat: BusCategory): boolean {
  return cat === 'electric';
}
