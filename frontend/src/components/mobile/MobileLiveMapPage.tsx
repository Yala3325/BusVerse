import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
  Gauge,
  Info,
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
  getBusBadgeColor,
  getBusCategory,
  getBusLiveStatus,
  normalizeBusType,
} from '@/utils/busCategories';
import { t } from '@/utils/i18n';
import { computeTripProgress, haversineMeters } from '@/utils/roadMatch';

const RadarViewport = lazy(() => import('@/components/RadarViewport'));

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
  { id: 'express', dotHex: '#0952D9' },
  { id: 'super_luxury', dotHex: '#DC2626' },
  { id: 'ultra_deluxe', dotHex: '#7C3AED' },
  { id: 'indra', dotHex: '#00C6D7' },
  { id: 'garuda', dotHex: '#F97316' },
  { id: 'amaravathi', dotHex: '#D97706' },
];

function formatGpsTime(iso: string | null, unknown: string): string {
  if (!iso) return unknown;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return unknown;
  const ageSec = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000));
  const ageStr = ageSec < 60 ? `${ageSec}s ago` : `${Math.round(ageSec / 60)}m ago`;
  return `${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · ${ageStr}`;
}

/**
 * Full-screen Real-Time Tracking Page (/live) implementing Sections 9, 10, 11 & 13:
 * Category-colored SVG bus markers, smooth road-constrained animation, right floating controls,
 * and a touch-draggable bottom sheet showing actual APSRTC category photograph + telemetry.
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
  const [sheetExpanded, setSheetExpanded] = useState(false);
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
  const busBadgeStyle = getBusBadgeColor(selectedCategory);
  const busLiveStatus = getBusLiveStatus(selectedBus, usingCachedSnapshot, language);

  const busRouteLabel =
    selectedBus?.routeOrigin && selectedBus?.routeDestination
      ? `${selectedBus.routeOrigin} → ${selectedBus.routeDestination}`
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
    const shareTitle = `BusVerse · ${busCategoryLabel} ${selectedBus.serviceNumber ?? ''}`;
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
      // User dismissed share sheet cleanly.
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragStartYRef.current = e.clientY;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const deltaY = e.clientY - dragStartYRef.current;
    dragStartYRef.current = null;
    if (deltaY < -28) {
      setSheetExpanded(true);
    } else if (deltaY > 28) {
      setSheetExpanded(false);
    }
  };

  const previewList = filteredVehicles.slice(0, 40);

  return (
    <div className="flex h-[calc(100dvh-60px)] flex-col overflow-hidden bg-bv-bg">
      {/* Live Tracking Sub-header */}
      <div className="z-30 shrink-0 border-b border-bv-border bg-bv-surface px-4 py-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Radar className="h-5 w-5 shrink-0 text-[#0952D9]" aria-hidden="true" />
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
          <div className="flex items-center justify-between gap-2 rounded-lg bg-[#0952D9]/10 px-2.5 py-1 text-xs text-[#0952D9]">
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
            onSelectBus(bus);
            setSheetExpanded(false);
          }}
          onSelectRoute={onSelectRoute}
          onSelectStop={onSelectStop}
        />

        {/* Category Filter Strip matching SVG Map Marker Colors */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={onClearCategories}
            aria-pressed={selectedCategories.length === 0}
            className={`min-h-[32px] shrink-0 rounded-full px-3 text-[11px] font-semibold transition-colors ${
              selectedCategories.length === 0
                ? 'bg-[#0952D9] text-white'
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
                    ? 'bg-[#0952D9] text-white'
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

      {/* Interactive Map Stage */}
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
            isFollowing={isFollowing}
            usingCachedSnapshot={usingCachedSnapshot}
            feedErrorMessage={null}
            statusMessage={statusMessage}
            onSelectVehicle={onSelectBusById}
            onStopFollowing={onStopFollowing}
            onClearRouteOverlay={onClearRouteOverlay}
            onClearFilters={onClearFilters}
            onRetryFeed={onRetryFeed}
            onOpenAttribution={onOpenAttribution}
            onMotionFlagsChange={setMotionFlags}
          />
        </Suspense>

        {/* Right Floating Map Controls */}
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

        {/* Touch-Draggable Mobile Bottom Sheet */}
        <section
          aria-label="Live bus sheet"
          className="absolute inset-x-0 bottom-0 z-30 flex flex-col rounded-t-[20px] border-t border-bv-border bg-bv-surface shadow-2xl transition-[max-height] duration-200"
          style={{
            maxHeight: sheetExpanded ? '64%' : '230px',
          }}
        >
          {/* Draggable Grab Handle + Expand Toggle */}
          <div
            onPointerDown={handlePointerDown}
            onPointerUp={handlePointerUp}
            className="flex touch-none items-center justify-between px-4 pt-2 pb-1 cursor-grab active:cursor-grabbing"
          >
            <span className="w-10" aria-hidden="true" />
            <div className="h-1.5 w-11 rounded-full bg-bv-border" aria-hidden="true" />
            <button
              type="button"
              onClick={() => setSheetExpanded((p) => !p)}
              aria-expanded={sheetExpanded}
              aria-label={sheetExpanded ? 'Collapse bus sheet' : 'Expand bus sheet'}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-bv-muted hover:bg-bv-bg"
            >
              {sheetExpanded ? (
                <ChevronDown className="h-5 w-5" aria-hidden="true" />
              ) : (
                <ChevronUp className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>

          {selectedBus ? (
            <>
              <div className="flex-1 overflow-y-auto px-4 pb-3 space-y-3">
                {/* Collapsed Row: Category Photo, Bold Category Name, Green Live, Service No, Origin -> Dest, Speed & Timestamp */}
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <BusPhoto
                      category={selectedCategory}
                      rawServiceType={selectedBus.rawServiceType}
                      language={language}
                      className="h-16 w-16 shrink-0 rounded-[12px]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h2 className="truncate text-[18px] sm:text-[20px] font-bold leading-tight text-bv-text">
                          {busCategoryLabel}
                        </h2>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            busLiveStatus.state === 'live'
                              ? 'bg-[#16A34A] text-white'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {busLiveStatus.state === 'live' && (
                            <span className="h-1.5 w-1.5 rounded-full bg-white" />
                          )}
                          {busLiveStatus.label}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs font-semibold text-bv-muted">
                        {selectedBus.serviceNumber
                          ? `APSRTC · Service ${selectedBus.serviceNumber}`
                          : selectedBus.registrationNumber || t(language, 'apsrtcBusLabel')}
                        {busRouteLabel !== unknown ? ` · ${busRouteLabel}` : ''}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs font-medium text-bv-muted">
                        <span className="inline-flex items-center gap-1 font-bold text-bv-text">
                          <Gauge className="h-3.5 w-3.5 text-[#0952D9]" aria-hidden="true" />
                          {selectedBus.speedKmh !== null
                            ? `${selectedBus.speedKmh.toFixed(1)} km/h`
                            : unknown}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px]">
                          <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                          {formatGpsTime(selectedBus.observedAt, unknown)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Expanded Details: Reg, Depot, Current location, Next stop, Remaining distance, Expected arrival, Stop timeline */}
                {sheetExpanded && (
                  <div className="space-y-3 border-t border-bv-border pt-3 text-xs">
                    <div className="grid grid-cols-2 gap-2 rounded-[12px] bg-bv-bg p-3">
                      <div>
                        <span className="block text-[10px] uppercase text-bv-muted">
                          Origin → Destination
                        </span>
                        <strong className="text-bv-text">{busRouteLabel}</strong>
                      </div>
                      <div>
                        <span className="block text-[10px] uppercase text-bv-muted">
                          Registration / Depot
                        </span>
                        <strong className="text-bv-text">
                          {selectedBus.registrationNumber ?? unknown}
                          {selectedBus.depot ? ` · ${selectedBus.depot}` : ''}
                        </strong>
                      </div>
                      {previousStop && (
                        <div>
                          <span className="block text-[10px] uppercase text-bv-muted">
                            Previous Stop
                          </span>
                          <strong className="text-bv-text">{previousStop.stopName}</strong>
                        </div>
                      )}
                      {nextStop && (
                        <div>
                          <span className="block text-[10px] uppercase text-bv-muted">Next Stop</span>
                          <strong className="text-bv-text">{nextStop.stopName}</strong>
                        </div>
                      )}
                      {remainingKm !== null && (
                        <div>
                          <span className="block text-[10px] uppercase text-bv-muted">
                            Remaining Distance
                          </span>
                          <strong className="text-bv-text">~{remainingKm} km</strong>
                        </div>
                      )}
                      {selectedBus.latitude !== null && selectedBus.longitude !== null && (
                        <div>
                          <span className="block text-[10px] uppercase text-bv-muted">
                            Current Location
                          </span>
                          <strong className="font-mono text-[11px] text-bv-text">
                            {selectedBus.latitude.toFixed(4)}, {selectedBus.longitude.toFixed(4)}
                          </strong>
                        </div>
                      )}
                      {selectedBus.upcomingEtaAt && (
                        <div>
                          <span className="block text-[10px] uppercase text-bv-muted">
                            Expected Arrival
                          </span>
                          <strong className="text-bv-text">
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
                        <div className="flex items-center justify-between text-[11px] font-semibold text-bv-muted">
                          <span>Journey progress</span>
                          <span>{progressPct}%</span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-bv-bg">
                          <div
                            className="h-full rounded-full bg-[#0952D9]"
                            style={{ width: `${Math.max(4, progressPct)}%` }}
                          />
                        </div>
                        <ul className="max-h-36 overflow-y-auto divide-y divide-bv-border rounded-[12px] border border-bv-border px-3">
                          {activeStops.map((s, idx) => {
                            const done = currentIndex >= 0 && idx < currentIndex;
                            const curr = currentIndex >= 0 && idx === currentIndex;
                            return (
                              <li
                                key={`${s.stopId}-${s.stopSequence}`}
                                className="flex items-center justify-between py-2 text-xs"
                              >
                                <span className="font-medium text-bv-text">
                                  {done ? '✓ ' : curr ? '● ' : '○ '}
                                  {s.stopName}
                                </span>
                                <span className="text-bv-muted tabular-nums">
                                  {(s.arrivalTime ?? s.departureTime ?? '--:--').slice(0, 5)}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}

                    {motionFlags.isInterpolated && busLiveStatus.state === 'live' && (
                      <p className="text-[11px] text-bv-muted">{t(language, 'interpolatedRouteTag')}</p>
                    )}
                  </div>
                )}
              </div>

              {/* Sticky Action Footer: Full-Width Blue Follow Bus CTA + Share/Details */}
              <div className="shrink-0 space-y-2 border-t border-bv-border bg-bv-surface px-4 py-3">
                <button
                  type="button"
                  disabled={selectedBus.latitude === null || selectedBus.longitude === null}
                  onClick={onToggleFollow}
                  className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[12px] text-sm font-bold text-white transition-colors disabled:opacity-45 ${
                    isFollowing ? 'bg-[#F97316]' : 'bg-[#0952D9]'
                  }`}
                >
                  <Crosshair className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {isFollowing
                      ? t(language, 'followingBus')
                      : language === 'te'
                        ? 'బస్సును అనుసరించండి'
                        : 'Follow Bus'}
                  </span>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleShareBus()}
                    className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-[10px] border border-bv-border bg-bv-bg text-xs font-bold text-bv-text hover:border-[#0952D9]"
                  >
                    {shareToast ? (
                      <Check className="h-3.5 w-3.5 text-[#16A34A]" aria-hidden="true" />
                    ) : (
                      <Share2 className="h-3.5 w-3.5 text-[#0952D9]" aria-hidden="true" />
                    )}
                    <span>{shareToast ? 'Link copied' : 'Share'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenBusDetails(selectedBus.vehicleId)}
                    className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-[10px] border border-[#0952D9] bg-bv-surface text-xs font-bold text-[#0952D9]"
                  >
                    <Info className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{language === 'te' ? 'పూర్తి వివరాలు' : 'Bus Details'}</span>
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 overflow-y-auto px-4 pb-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-bv-text">
                  {t(language, 'tabLiveBuses')} ({filteredVehicles.length.toLocaleString()})
                </p>
                <p className="text-[11px] text-bv-muted">
                  {language === 'te' ? 'మ్యాప్‌పై బస్సు నొక్కండి' : 'Tap any bus marker'}
                </p>
              </div>

              {sheetExpanded && (
                <ul className="divide-y divide-bv-border max-h-60 overflow-y-auto">
                  {previewList.map((bus) => {
                    const cat = normalizeBusType(bus.rawServiceType ?? bus.busCategory);
                    return (
                      <li key={bus.vehicleId}>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectBus(bus);
                            setSheetExpanded(false);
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
                            <p className="truncate text-xs font-bold text-bv-text">
                              {getBusCategory(cat, language)}
                              {bus.serviceNumber ? ` · ${bus.serviceNumber}` : ''}
                            </p>
                            <p className="truncate text-[11px] text-bv-muted">
                              {bus.routeOrigin && bus.routeDestination
                                ? `${bus.routeOrigin} → ${bus.routeDestination}`
                                : bus.registrationNumber ?? unknown}
                            </p>
                          </div>
                          <span className="shrink-0 text-xs font-semibold text-[#0952D9]">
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
