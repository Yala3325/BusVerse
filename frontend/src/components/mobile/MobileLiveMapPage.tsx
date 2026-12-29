import {
  Bus,
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
  Gauge,
  Info,
  Radar,
  X,
} from 'lucide-react';
import { type RefObject, Suspense, lazy, useState } from 'react';
import { FeedStatusBadge } from '@/components/FeedStatusBadge';
import { MapControls } from '@/components/MapControls';
import type { RadarViewportHandle } from '@/components/RadarViewport';
import { SearchBarWithResults } from '@/components/SearchBarWithResults';
import { LoadingSkeleton } from '@/components/StateViews';
import type {
  FeedConnectionState,
  FeedStatus,
  FrontendErrorKind,
  Language,
  RouteDetail,
  RouteSummary,
  StopSummary,
  VehicleObservation,
} from '@/types/transit';
import { getCategoryLabel, t } from '@/utils/i18n';

const RadarViewport = lazy(() => import('@/components/RadarViewport'));

interface MobileLiveMapPageProps {
  language: Language;
  connectionState: FeedConnectionState;
  feedStatus: FeedStatus | null;
  frontendErrorKind: FrontendErrorKind | null;
  nextReconnectInSec: number | null;
  searchQuery: string;
  vehicles: VehicleObservation[];
  filteredVehicles: VehicleObservation[];
  selectedBus: VehicleObservation | null;
  routeOverlay: RouteDetail | null;
  routeFitToken: number;
  isFollowing: boolean;
  usingCachedSnapshot: boolean;
  statusMessage: string | null;
  mapRef: RefObject<RadarViewportHandle>;
  onSearchChange: (q: string) => void;
  onSelectBus: (bus: VehicleObservation) => void;
  onSelectBusById: (vehicleId: string) => void;
  onSelectRoute: (route: RouteSummary) => void;
  onSelectStop: (stop: StopSummary) => void;
  onLocate: () => void;
  onStopFollowing: () => void;
  onToggleFollow: () => void;
  onClearRouteOverlay: () => void;
  onClearFilters: () => void;
  onRetryFeed: () => void;
  onOpenAttribution: () => void;
  onOpenBusDetails: (busId: string) => void;
}

function formatGpsTime(iso: string | null, unknown: string): string {
  if (!iso) return unknown;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return unknown;
  const ageSec = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000));
  const ageStr = ageSec < 60 ? `${ageSec}s ago` : `${Math.round(ageSec / 60)}m ago`;
  return `${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · ${ageStr}`;
}

/**
 * Mobile Page 3 — Live Map (/live):
 * Sub-header (blue Radar icon, Live Radar heading, GPS status, selected route pill, full-width search),
 * interactive MapLibre map, right floating controls (Current location, Zoom in, Zoom out),
 * and expandable white bottom sheet with green Live badge (fresh GPS only) and Follow bus CTA.
 */
export function MobileLiveMapPage({
  language,
  connectionState,
  feedStatus,
  frontendErrorKind,
  nextReconnectInSec,
  searchQuery,
  vehicles,
  filteredVehicles,
  selectedBus,
  routeOverlay,
  routeFitToken,
  isFollowing,
  usingCachedSnapshot,
  statusMessage,
  mapRef,
  onSearchChange,
  onSelectBus,
  onSelectBusById,
  onSelectRoute,
  onSelectStop,
  onLocate,
  onStopFollowing,
  onToggleFollow,
  onClearRouteOverlay,
  onClearFilters,
  onRetryFeed,
  onOpenAttribution,
  onOpenBusDetails,
}: MobileLiveMapPageProps) {
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [motionFlags, setMotionFlags] = useState<{
    isInterpolated: boolean;
    isRoadMatched: boolean;
  }>({ isInterpolated: false, isRoadMatched: false });

  const unknown = t(language, 'unknownValue');
  const routeTitle =
    routeOverlay?.route.originStop && routeOverlay.route.destinationStop
      ? `${routeOverlay.route.originStop} → ${routeOverlay.route.destinationStop}`
      : routeOverlay?.route.longName ?? null;

  const isSelectedFreshLive =
    selectedBus !== null &&
    selectedBus.freshness === 'fresh' &&
    !usingCachedSnapshot;

  const busRouteLabel =
    selectedBus?.routeOrigin && selectedBus?.routeDestination
      ? `${selectedBus.routeOrigin} → ${selectedBus.routeDestination}`
      : routeTitle || unknown;

  const previewList = filteredVehicles.slice(0, 40);

  return (
    <div className="flex h-[calc(100dvh-56px)] flex-col overflow-hidden bg-[#F8FAFC]">
      {/* Live Radar Control Header */}
      <div className="z-30 shrink-0 border-b border-[#CBD5E1] bg-white px-4 py-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Radar className="h-5 w-5 shrink-0 text-[#0645E8]" aria-hidden="true" />
            <h1 className="truncate text-base font-bold text-[#0B1534]">
              {t(language, 'navRadar')}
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
          <div className="flex items-center justify-between gap-2 rounded-lg bg-[#DBEAFE] px-2.5 py-1 text-xs text-[#0645E8]">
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
      </div>

      {/* Interactive Map Stage */}
      <div className="relative flex-1 min-h-0">
        <Suspense fallback={<LoadingSkeleton label={t(language, 'mapLoading')} />}>
          <RadarViewport
            ref={mapRef}
            language={language}
            theme="light"
            viewMode="2d"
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

        {/* Right Floating Map Controls: Current location, Zoom in, Zoom out */}
        <div className="absolute right-3 top-3 z-20">
          <MapControls
            language={language}
            viewMode="2d"
            showViewToggle={false}
            showReset={false}
            touchLarge
            onToggleViewMode={() => {}}
            onZoomIn={() => mapRef.current?.zoomIn()}
            onZoomOut={() => mapRef.current?.zoomOut()}
            onLocate={onLocate}
            onResetView={() => {}}
          />
        </div>

        {/* White Expandable Bottom Sheet */}
        <section
          aria-label="Live bus sheet"
          className="absolute inset-x-0 bottom-0 z-30 flex flex-col rounded-t-2xl border-t border-[#CBD5E1] bg-white shadow-2xl"
          style={{
            maxHeight: sheetExpanded ? '58%' : undefined,
          }}
        >
          {/* Drag Handle + Expand/Collapse */}
          <div className="flex items-center justify-between px-4 pt-2 pb-1">
            <span className="w-9" aria-hidden="true" />
            <div className="h-1 w-10 rounded-full bg-[#CBD5E1]" aria-hidden="true" />
            <button
              type="button"
              onClick={() => setSheetExpanded((p) => !p)}
              aria-expanded={sheetExpanded}
              aria-label={sheetExpanded ? 'Collapse bus sheet' : 'Expand bus sheet'}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#475569] hover:bg-[#F8FAFC]"
            >
              {sheetExpanded ? (
                <ChevronDown className="h-5 w-5" aria-hidden="true" />
              ) : (
                <ChevronUp className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>

          {selectedBus ? (
            <div className="px-4 pb-4 space-y-3 overflow-y-auto">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#FF7900] text-white">
                    <Bus className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-bold text-[#0B1534]">
                        {selectedBus.serviceNumber ||
                          selectedBus.registrationNumber ||
                          t(language, 'apsrtcBusLabel')}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          isSelectedFreshLive
                            ? 'bg-[#16A34A] text-white'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {isSelectedFreshLive
                          ? language === 'te'
                            ? 'లైవ్'
                            : 'Live'
                          : selectedBus.latitude !== null
                            ? t(language, 'lastKnownLocationTag')
                            : t(language, 'unavailableLabel')}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-[#475569]">{busRouteLabel}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenBusDetails(selectedBus.vehicleId)}
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg bg-[#DBEAFE] px-2.5 text-xs font-bold text-[#0645E8]"
                >
                  <Info className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{language === 'te' ? 'వివరాలు' : 'Details'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-[10px] bg-[#F8FAFC] px-3 py-2 text-xs">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Gauge className="h-3.5 w-3.5 shrink-0 text-[#0645E8]" aria-hidden="true" />
                  <span className="truncate font-bold text-[#0B1534]">
                    {selectedBus.speedKmh !== null
                      ? `${selectedBus.speedKmh.toFixed(1)} km/h`
                      : unknown}
                  </span>
                </div>
                <div className="flex items-center justify-end gap-1 min-w-0 text-[11px] text-[#475569]">
                  <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{formatGpsTime(selectedBus.observedAt, unknown)}</span>
                </div>
              </div>

              {motionFlags.isInterpolated && isSelectedFreshLive && (
                <p className="text-[10px] font-medium text-[#475569]">
                  {t(language, 'interpolatedRouteTag')} · {selectedBus.registrationNumber ?? ''}
                </p>
              )}

              <button
                type="button"
                disabled={selectedBus.latitude === null || selectedBus.longitude === null}
                onClick={onToggleFollow}
                className={`flex h-12 w-full items-center justify-center gap-2 rounded-[10px] text-sm font-bold text-white transition-colors disabled:opacity-45 ${
                  isFollowing ? 'bg-[#FF7900]' : 'bg-[#0645E8]'
                }`}
              >
                <Crosshair className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isFollowing
                    ? t(language, 'followingBus')
                    : language === 'te'
                      ? 'బస్సును అనుసరించండి'
                      : 'Follow bus'}
                </span>
              </button>
            </div>
          ) : (
            <div className="px-4 pb-3 space-y-2 overflow-y-auto">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-[#0B1534]">
                  {t(language, 'tabLiveBuses')} ({filteredVehicles.length.toLocaleString()})
                </p>
                <p className="text-[11px] text-[#475569]">
                  {language === 'te' ? 'మ్యాప్‌పై బస్సు నొక్కండి' : 'Tap any bus marker'}
                </p>
              </div>

              {sheetExpanded && (
                <ul className="divide-y divide-[#CBD5E1]/60 max-h-60 overflow-y-auto">
                  {previewList.map((bus) => (
                    <li key={bus.vehicleId}>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectBus(bus);
                          setSheetExpanded(false);
                        }}
                        className="flex min-h-[48px] w-full items-center justify-between gap-2 py-2 text-left"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[#0B1534]">
                            {bus.serviceNumber || bus.registrationNumber || t(language, 'apsrtcBusLabel')}
                          </p>
                          <p className="truncate text-[11px] text-[#475569]">
                            {bus.routeOrigin && bus.routeDestination
                              ? `${bus.routeOrigin} → ${bus.routeDestination}`
                              : getCategoryLabel(language, bus.busCategory)}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs font-semibold text-[#0645E8]">
                          {bus.speedKmh !== null ? `${bus.speedKmh.toFixed(0)} km/h` : ''}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
