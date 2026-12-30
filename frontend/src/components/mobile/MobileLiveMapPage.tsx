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
import { type RefObject, Suspense, lazy, useRef, useState } from 'react';
import { BusPhoto } from '@/components/BusPhoto';
import { FeedStatusBadge } from '@/components/FeedStatusBadge';
import { MapControls } from '@/components/MapControls';
import type { RadarViewportHandle } from '@/components/RadarViewport';
import { SearchBarWithResults } from '@/components/SearchBarWithResults';
import { LoadingSkeleton } from '@/components/StateViews';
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
import {
  getBusAmenities,
  getBusCategory,
  getGPSStatus,
  normalizeBusType,
} from '@/utils/busCategories';
import { t } from '@/utils/i18n';
import { computeTripProgress, haversineMeters } from '@/utils/roadMatch';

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
  viewMode: ViewMode;
  vehicles: VehicleObservation[];
  filteredVehicles: VehicleObservation[];
  selectedBus: VehicleObservation | null;
  selectedBusRoute: RouteDetail | null;
  routeOverlay: RouteDetail | null;
  routeFitToken: number;
  isFollowing: boolean;
  usingCachedSnapshot: boolean;
  statusMessage: string | null;
  mapRef: RefObject<RadarViewportHandle>;
  onSearchChange: (q: string) => void;
  onToggleCategory: (cat: BusCategory) => void;
  onClearCategories: () => void;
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
  onClearFilters: () => void;
  onRetryFeed: () => void;
  onOpenAttribution: () => void;
  onOpenBusDetails: (busId: string) => void;
}

const LIVE_CATEGORIES: Array<{ id: BusCategory; dotHex: string }> = [
  { id: 'pallevelugu', dotHex: '#16A34A' },
  { id: 'express', dotHex: '#0045EE' },
  { id: 'super_luxury', dotHex: '#DC2626' },
  { id: 'ultra_deluxe', dotHex: '#7C3AED' },
  { id: 'indra', dotHex: '#00C6D7' },
  { id: 'garuda', dotHex: '#F97316' },
  { id: 'amaravathi', dotHex: '#D97706' },
];

function formatGpsAgeCompact(iso: string | null, unknown: string): string {
  if (!iso) return unknown;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return unknown;
  const ageSec = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000));
  if (ageSec < 60) return `${ageSec} sec ago`;
  const mins = Math.round(ageSec / 60);
  if (mins < 60) return `${mins} min ago`;
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * Full-screen Real-Time Tracking Page (/live):
 * Realistic top-view miniature SVG bus markers on light roads with royal blue route arrows,
 * transparent cyan selected halo, 3-detent draggable white bottom sheet (28% / 55% / 90%),
 * 2-column Speed / GPS update divider row, and full-width Follow Bus CTA with drag-pause Recenter.
 */
export function MobileLiveMapPage({
  language,
  connectionState,
  feedStatus,
  frontendErrorKind,
  nextReconnectInSec,
  searchQuery,
  selectedCategories,
  viewMode,
  vehicles,
  filteredVehicles,
  selectedBus,
  selectedBusRoute,
  routeOverlay,
  routeFitToken,
  isFollowing,
  usingCachedSnapshot,
  statusMessage,
  mapRef,
  onSearchChange,
  onToggleCategory,
  onClearCategories,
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
  onClearFilters,
  onRetryFeed,
  onOpenAttribution,
  onOpenBusDetails,
}: MobileLiveMapPageProps) {
  const [detent, setDetent] = useState<SheetDetent>('collapsed');
  const [followPausedByDrag, setFollowPausedByDrag] = useState(false);
  const [shareToast, setShareToast] = useState(false);
  const dragStartYRef = useRef<number | null>(null);
  const [motionFlags, setMotionFlags] = useState<{
    isInterpolated: boolean;
    isRoadMatched: boolean;
  }>({ isInterpolated: false, isRoadMatched: false });

  const unknown = t(language, 'unknownValue');
  const routeTitle =
    routeOverlay?.route.originStop && routeOverlay.route.destinationStop
      ? `${routeOverlay.route.originStop} → ${routeOverlay.route.destinationStop}`
      : routeOverlay?.route.longName ?? null;

  const selectedCategory = selectedBus
    ? normalizeBusType(selectedBus.rawServiceType ?? selectedBus.busCategory, {
        electric: selectedBus.busCategory === 'electric',
      })
    : 'unclassified';

  const busCategoryLabel = getBusCategory(selectedCategory, language);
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
    detent === 'full' ? '88dvh' : detent === 'half' ? '55dvh' : '265px';

  const statusPillCls =
    gpsStatus.badgeColor === 'green'
      ? 'bg-[#DCFCE7] text-[#16A34A] border border-[#16A34A]/25'
      : gpsStatus.badgeColor === 'orange'
        ? 'bg-[#F97316] text-white'
        : gpsStatus.badgeColor === 'red'
          ? 'bg-[#DC2626] text-white'
          : 'bg-[#64748B] text-white';

  const previewList = filteredVehicles.slice(0, 40);

  return (
    <div className="flex h-[calc(100dvh-62px)] flex-col overflow-hidden bg-bv-bg">
      {/* Compact Live Tracking Sub-header */}
      <div className="z-30 shrink-0 border-b border-bv-border bg-bv-surface px-4 py-2 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Radar className="h-5 w-5 shrink-0 text-[#0045EE]" aria-hidden="true" />
            <h1 className="truncate text-base font-bold text-bv-text">
              {language === 'te' ? 'లైవ్ ట్రాకింగ్' : 'Live Tracking'}
            </h1>
          </div>

          <FeedStatusBadge
            state={connectionState}
            language={language}
            liveCount={feedStatus?.reportedVehicleCount ?? vehicles.length}
            feedStatus={feedStatus}
            frontendErrorKind={frontendErrorKind}
            nextReconnectInSec={nextReconnectInSec}
            onRetry={onRetryFeed}
            compact
          />
        </div>

        {routeTitle && (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-[#EAF3FF] px-2.5 py-1 text-xs text-[#0045EE]">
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

        {/* Category Filter Pills matching Realistic Vehicle Livery Colors */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={onClearCategories}
            aria-pressed={selectedCategories.length === 0}
            className={`min-h-[32px] shrink-0 rounded-full px-3 text-[11px] font-semibold transition-colors ${
              selectedCategories.length === 0
                ? 'bg-[#0045EE] text-white'
                : 'border border-bv-border bg-bv-bg text-bv-text'
            }`}
          >
            {t(language, 'allCategories')}
          </button>
          {LIVE_CATEGORIES.map(({ id, dotHex }) => {
            const active = selectedCategories.includes(id);
            return (
              <button
                key={id}
                type="button"
                onClick={() => onToggleCategory(id)}
                aria-pressed={active}
                className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold transition-colors ${
                  active
                    ? 'bg-[#0045EE] text-white'
                    : 'border border-bv-border bg-bv-surface text-bv-text'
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
      </div>

      {/* Interactive Road Map Stage */}
      <div className="relative flex-1 min-h-0">
        <Suspense fallback={<LoadingSkeleton label={t(language, 'mapLoading')} />}>
          <RadarViewport
            ref={mapRef}
            language={language}
            theme="light"
            viewMode={viewMode}
            vehicles={filteredVehicles}
            totalUnfilteredCount={vehicles.length}
            selectedVehicleId={selectedBus?.vehicleId ?? null}
            routeOverlay={routeOverlay}
            endpointPalette="mobile"
            routeFitToken={routeFitToken}
            bottomPaddingPx={selectedBus ? 220 : 0}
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
          />
        </Suspense>

        {/* Floating Recenter Button when user manually pans away from Followed bus */}
        {selectedBus && followPausedByDrag && !isFollowing && (
          <button
            type="button"
            onClick={handleResumeFollow}
            className="absolute left-3 top-3 z-20 inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#DCE3ED] bg-white px-3.5 text-xs font-bold text-[#0045EE] shadow-md hover:bg-[#F8FAFC]"
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{language === 'te' ? 'బస్సుపైకి రీసెంటర్' : 'Recenter Bus'}</span>
          </button>
        )}

        {/* Right Floating White Rounded Zoom & Map Controls */}
        <div className="absolute right-3 top-3 z-20">
          <MapControls
            language={language}
            viewMode={viewMode}
            showViewToggle
            showReset
            touchLarge
            onToggleViewMode={onToggleViewMode}
            onZoomIn={() => mapRef.current?.zoomIn()}
            onZoomOut={() => mapRef.current?.zoomOut()}
            onLocate={onLocate}
            onResetView={onResetMap}
          />
        </div>

        {/* 3-Detent Draggable White Bus Information Bottom Sheet (28% / 55% / 90%) */}
        <section
          aria-label="Live bus sheet"
          className="absolute inset-x-0 bottom-0 z-30 flex flex-col rounded-t-[24px] border-t border-[#DCE3ED] bg-white shadow-[0_-8px_28px_rgba(8,23,51,0.14)] transition-[max-height] duration-200 pb-[env(safe-area-inset-bottom)]"
          style={{
            maxHeight: selectedBus ? sheetMaxHeight : detent === 'collapsed' ? '140px' : '58dvh',
          }}
        >
          {/* Draggable Grab Handle + Cycle Detents */}
          <div
            onPointerDown={handlePointerDown}
            onPointerUp={handlePointerUp}
            className="flex touch-none items-center justify-between px-4 pt-2 pb-1 cursor-grab active:cursor-grabbing"
          >
            <span className="w-10" aria-hidden="true" />
            <div className="h-1.5 w-11 rounded-full bg-[#CBD5E1]" aria-hidden="true" />
            <button
              type="button"
              onClick={cycleDetent}
              aria-expanded={detent !== 'collapsed'}
              aria-label={detent === 'full' ? 'Collapse bus sheet' : 'Expand bus sheet'}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F4F7FB]"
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
              <div className="flex-1 overflow-y-auto px-4 pb-2 space-y-3">
                {/* TOP ROW: Category Photo + Large Bold Category + Green Live Badge + Service & Corridor */}
                <div className="flex items-start gap-3">
                  <BusPhoto
                    category={selectedCategory}
                    rawServiceType={selectedBus.rawServiceType}
                    language={language}
                    className="h-14 w-14 sm:h-16 sm:w-16 shrink-0 rounded-[12px]"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="truncate text-[20px] sm:text-[22px] font-bold leading-tight text-[#102442]">
                        {busCategoryLabel}
                      </h2>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusPillCls}`}
                      >
                        {gpsStatus.badgeColor === 'green' && (
                          <span className="h-1.5 w-1.5 rounded-full bg-[#16A34A]" />
                        )}
                        <span>{gpsStatus.label}</span>
                      </span>
                    </div>

                    <p className="mt-0.5 truncate text-[13px] font-semibold text-[#64748B]">
                      {selectedBus.serviceNumber
                        ? `${selectedBus.serviceNumber}`
                        : selectedBus.registrationNumber || 'APSRTC'}
                      {busRouteLabel !== unknown ? ` · ${busRouteLabel}` : ''}
                    </p>
                  </div>
                </div>

                {/* SECOND ROW: Two Equal-Width Columns with Thin Vertical Divider (Speed | GPS update) */}
                <div className="grid grid-cols-2 divide-x divide-[#DCE5F0] rounded-[12px] border border-[#DCE5F0] bg-[#F4F7FB] py-2">
                  <div className="px-3 text-center">
                    <p className="text-[15px] font-bold text-[#102442]">
                      {selectedBus.speedKmh !== null
                        ? `${Math.round(selectedBus.speedKmh)} km/h`
                        : unknown}
                    </p>
                    <p className="text-[11px] font-medium text-[#64748B]">
                      {language === 'te' ? 'వేగం' : 'Speed'}
                    </p>
                  </div>
                  <div className="px-3 text-center">
                    <p className="truncate text-[15px] font-bold text-[#102442]">
                      {formatGpsAgeCompact(selectedBus.observedAt, unknown)}
                    </p>
                    <p className="text-[11px] font-medium text-[#64748B]">
                      {language === 'te' ? 'GPS అప్‌డేట్' : 'GPS update'}
                    </p>
                  </div>
                </div>

                {/* HALF / FULL EXPANDED DETAILS (Section 14) */}
                {detent !== 'collapsed' && (
                  <div className="space-y-3 border-t border-[#DCE5F0] pt-3 text-xs">
                    <div className="grid grid-cols-2 gap-2.5 rounded-[12px] bg-[#F4F7FB] p-3">
                      <div>
                        <span className="block text-[10px] uppercase text-[#64748B]">
                          Category & Class
                        </span>
                        <strong className="text-[#102442]">
                          {busCategoryLabel}
                          {amenities.acLabel ? ` · ${amenities.acLabel}` : ''}
                        </strong>
                      </div>
                      <div>
                        <span className="block text-[10px] uppercase text-[#64748B]">
                          Service / Reg No
                        </span>
                        <strong className="text-[#102442]">
                          {selectedBus.serviceNumber ?? unknown} ·{' '}
                          {selectedBus.registrationNumber ?? unknown}
                        </strong>
                      </div>
                      {selectedBus.depot && (
                        <div>
                          <span className="block text-[10px] uppercase text-[#64748B]">Depot</span>
                          <strong className="text-[#102442]">{selectedBus.depot}</strong>
                        </div>
                      )}
                      {remainingKm !== null && (
                        <div>
                          <span className="block text-[10px] uppercase text-[#64748B]">
                            Remaining Distance
                          </span>
                          <strong className="text-[#102442]">~{remainingKm} km</strong>
                        </div>
                      )}
                      {previousStop && (
                        <div>
                          <span className="block text-[10px] uppercase text-[#64748B]">
                            Previous Stop
                          </span>
                          <strong className="text-[#102442]">{previousStop.stopName}</strong>
                        </div>
                      )}
                      {nextStop && (
                        <div>
                          <span className="block text-[10px] uppercase text-[#64748B]">
                            Next Stop
                          </span>
                          <strong className="text-[#102442]">{nextStop.stopName}</strong>
                        </div>
                      )}
                      {selectedBus.latitude !== null && selectedBus.longitude !== null && (
                        <div>
                          <span className="block text-[10px] uppercase text-[#64748B]">
                            Current Location
                          </span>
                          <strong className="font-mono text-[11px] text-[#102442]">
                            {selectedBus.latitude.toFixed(4)}, {selectedBus.longitude.toFixed(4)}
                          </strong>
                        </div>
                      )}
                      {selectedBus.upcomingEtaAt && (
                        <div>
                          <span className="block text-[10px] uppercase text-[#64748B]">
                            Estimated Arrival
                          </span>
                          <strong className="text-[#102442]">
                            {new Date(selectedBus.upcomingEtaAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </strong>
                        </div>
                      )}
                    </div>

                    {activeStops.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
                          <span>Journey progress</span>
                          <span>{progressPct}%</span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#DCE3ED]">
                          <div
                            className="h-full rounded-full bg-[#0045EE]"
                            style={{ width: `${Math.max(4, progressPct)}%` }}
                          />
                        </div>
                        <ul className="max-h-48 overflow-y-auto divide-y divide-[#DCE3ED] rounded-[12px] border border-[#DCE3ED] px-3">
                          {activeStops.map((s, idx) => {
                            const done = currentIndex >= 0 && idx < currentIndex;
                            const curr = currentIndex >= 0 && idx === currentIndex;
                            return (
                              <li
                                key={`${s.stopId}-${s.stopSequence}`}
                                className="flex items-center justify-between py-2 text-xs"
                              >
                                <span
                                  className={`font-medium ${curr ? 'font-bold text-[#0045EE]' : 'text-[#081733]'}`}
                                >
                                  {done ? '✓ ' : curr ? '● ' : '○ '}
                                  {s.stopName}
                                </span>
                                <span className="text-[#64748B] tabular-nums">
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
                        className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-[12px] border border-[#DCE3ED] bg-[#F8FAFC] text-xs font-bold text-[#081733] hover:border-[#0045EE]"
                      >
                        {shareToast ? (
                          <Check className="h-3.5 w-3.5 text-[#16A34A]" aria-hidden="true" />
                        ) : (
                          <Share2 className="h-3.5 w-3.5 text-[#0045EE]" aria-hidden="true" />
                        )}
                        <span>{shareToast ? 'Link copied' : 'Share tracking'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenBusDetails(selectedBus.vehicleId)}
                        className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-[12px] border border-[#0045EE] bg-white text-xs font-bold text-[#0045EE]"
                      >
                        <Info className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{language === 'te' ? 'పూర్తి వివరాలు' : 'Bus Details'}</span>
                      </button>
                    </div>

                    {motionFlags.isInterpolated && gpsStatus.badgeColor === 'green' && (
                      <p className="text-[11px] text-[#64748B]">{t(language, 'interpolatedRouteTag')}</p>
                    )}
                  </div>
                )}
              </div>

              {/* BOTTOM CTA: Full-width ~52px Royal Blue Follow Bus Button */}
              <div className="shrink-0 px-4 pt-1 pb-3">
                <button
                  type="button"
                  disabled={selectedBus.latitude === null || selectedBus.longitude === null}
                  onClick={() => {
                    setFollowPausedByDrag(false);
                    onToggleFollow();
                  }}
                  className={`flex h-[52px] w-full items-center justify-center gap-2 rounded-[12px] text-[15px] font-bold text-white transition-colors disabled:opacity-45 ${
                    isFollowing ? 'bg-[#F97316]' : 'bg-[#0045EE] hover:bg-[#0039CC]'
                  }`}
                >
                  <Navigation className="h-4 w-4 text-white" aria-hidden="true" />
                  <span>
                    {isFollowing
                      ? language === 'te'
                        ? 'బస్సును అనుసరిస్తోంది'
                        : 'Following Bus'
                      : language === 'te'
                        ? 'బస్సును అనుసరించండి'
                        : 'Follow Bus'}
                  </span>
                </button>
              </div>
            </>
          ) : (
            <div className="flex-1 overflow-y-auto px-4 pb-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-[#102442]">
                  {t(language, 'tabLiveBuses')} ({filteredVehicles.length.toLocaleString()})
                </p>
                <p className="text-[11px] text-[#64748B]">
                  {language === 'te' ? 'మ్యాప్‌పై బస్సు నొక్కండి' : 'Tap any bus on the road'}
                </p>
              </div>

              {detent !== 'collapsed' && (
                <ul className="divide-y divide-[#DCE5F0] max-h-60 overflow-y-auto">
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
                            <p className="truncate text-xs font-bold text-[#102442]">
                              {getBusCategory(cat, language)}
                              {bus.serviceNumber ? ` · ${bus.serviceNumber}` : ''}
                            </p>
                            <p className="truncate text-[11px] text-[#64748B]">
                              {bus.routeOrigin && bus.routeDestination
                                ? `${bus.routeOrigin} → ${bus.routeDestination}`
                                : bus.registrationNumber ?? unknown}
                            </p>
                          </div>
                          <span className="shrink-0 text-xs font-semibold text-[#0045EE]">
                            {bus.speedKmh !== null ? `${bus.speedKmh.toFixed(0)} km/h` : ''}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
