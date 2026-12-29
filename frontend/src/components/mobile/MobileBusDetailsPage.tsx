import { ArrowLeft, Bookmark, Clock, Crosshair, Gauge, MapPin } from 'lucide-react';
import { type RefObject, Suspense, lazy, useEffect, useRef } from 'react';
import type { RadarViewportHandle } from '@/components/RadarViewport';
import { EmptyState, LoadingSkeleton } from '@/components/StateViews';
import type { Language, RouteDetail, VehicleObservation } from '@/types/transit';
import { getCategoryLabel, t } from '@/utils/i18n';
import { computeRouteArcLengths, computeTripProgress, haversineMeters } from '@/utils/roadMatch';

const RadarViewport = lazy(() => import('@/components/RadarViewport'));

interface MobileBusDetailsPageProps {
  language: Language;
  busId: string;
  bus: VehicleObservation | null;
  busRoute: RouteDetail | null;
  isSaved: boolean;
  isFollowing: boolean;
  usingCachedSnapshot: boolean;
  onBack: () => void;
  onToggleSaveBus: (bus: VehicleObservation) => void;
  onFollowOnLiveMap: (bus: VehicleObservation) => void;
  onViewRouteMap: (bus: VehicleObservation) => void;
}

function formatGpsTimestamp(iso: string | null, unknown: string): string {
  if (!iso) return unknown;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return unknown;
  const ageSec = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000));
  const ageStr = ageSec < 60 ? `${ageSec}s ago` : `${Math.round(ageSec / 60)}m ago`;
  return `${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} (${ageStr})`;
}

function formatGtfsClock(raw: string | null, unknown: string): string {
  if (!raw) return unknown;
  const parts = raw.split(':');
  if (parts.length < 2) return raw;
  const h = Number(parts[0]);
  const m = parts[1];
  if (!Number.isFinite(h)) return raw;
  if (h >= 24) return `${String(h % 24).padStart(2, '0')}:${m} (+1d)`;
  return `${String(h).padStart(2, '0')}:${m}`;
}

/**
 * Representative APSRTC coach vector illustration (clean local asset, ₹0 external calls).
 */
function RepresentativeBusIllustration() {
  return (
    <svg
      viewBox="0 0 220 96"
      fill="none"
      aria-label="APSRTC bus illustration"
      className="h-20 w-44 shrink-0"
    >
      <ellipse cx="110" cy="86" rx="92" ry="6" fill="#CBD5E1" fillOpacity="0.6" />
      <rect x="20" y="18" width="180" height="56" rx="14" fill="#FFFFFF" stroke="#0645E8" strokeWidth="3" />
      <path d="M22 32H198" stroke="#0645E8" strokeWidth="8" />
      <path d="M22 60H198" stroke="#00BCD4" strokeWidth="4" />
      <rect x="34" y="26" width="32" height="22" rx="4" fill="#DBEAFE" stroke="#031B2B" strokeWidth="2" />
      <rect x="74" y="26" width="32" height="22" rx="4" fill="#DBEAFE" stroke="#031B2B" strokeWidth="2" />
      <rect x="114" y="26" width="32" height="22" rx="4" fill="#DBEAFE" stroke="#031B2B" strokeWidth="2" />
      <rect x="154" y="24" width="34" height="26" rx="5" fill="#031B2B" />
      <circle cx="60" cy="74" r="11" fill="#0B1534" stroke="#FFFFFF" strokeWidth="3" />
      <circle cx="60" cy="74" r="4" fill="#CBD5E1" />
      <circle cx="164" cy="74" r="11" fill="#0B1534" stroke="#FFFFFF" strokeWidth="3" />
      <circle cx="164" cy="74" r="4" fill="#CBD5E1" />
      <rect x="184" y="54" width="12" height="6" rx="2" fill="#FF7900" />
    </svg>
  );
}

/**
 * Mobile Page 4 — Bus Details (/bus/:id):
 * White telemetry card with APSRTC coach illustration, light grey route summary panel,
 * vertical "Stops & timing" timeline (Green completed, Orange current/dest, Blue upcoming, Grey unknown),
 * compact route map with "View route map" button, and full-width "Follow bus" footer button.
 */
export function MobileBusDetailsPage({
  language,
  busId,
  bus,
  busRoute,
  isSaved,
  isFollowing,
  usingCachedSnapshot,
  onBack,
  onToggleSaveBus,
  onFollowOnLiveMap,
  onViewRouteMap,
}: MobileBusDetailsPageProps) {
  const mapRef = useRef<RadarViewportHandle>(null) as RefObject<RadarViewportHandle>;
  const unknown = t(language, 'unknownValue');

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [busId]);

  if (!bus) {
    return (
      <div className="min-h-[calc(100dvh-56px)] bg-[#F8FAFC] p-4 space-y-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex h-11 w-11 items-center justify-center rounded-lg bg-white border border-[#CBD5E1] text-[#0B1534]"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <h1 className="text-lg font-bold text-[#0B1534]">
            {language === 'te' ? 'బస్సు వివరాలు' : 'Bus details'}
          </h1>
        </div>
        <EmptyState
          title={t(language, 'loadingText')}
          body={t(language, 'noBusSelectedExplorerBody')}
        />
      </div>
    );
  }

  const serviceNo = bus.serviceNumber || busRoute?.route.shortName || bus.registrationNumber || busId;
  const routeTitle =
    bus.routeOrigin && bus.routeDestination
      ? `${bus.routeOrigin} → ${bus.routeDestination}`
      : busRoute?.route.originStop && busRoute?.route.destinationStop
        ? `${busRoute.route.originStop} → ${busRoute.route.destinationStop}`
        : busRoute?.route.longName || unknown;

  const isFreshLive = bus.freshness === 'fresh' && !usingCachedSnapshot;
  const categoryText =
    bus.busCategory !== 'unclassified' ? getCategoryLabel(language, bus.busCategory) : null;

  const stops = busRoute?.stops ?? [];
  const { currentIndex } = computeTripProgress(stops, bus.currentStopSequence, bus.upcomingStopId);

  let routeDistanceKm: number | null = null;
  if (busRoute?.geometry && busRoute.geometry.length >= 2) {
    const arc = computeRouteArcLengths(busRoute.geometry);
    const km = arc[arc.length - 1] / 1000;
    if (km > 0.5) routeDistanceKm = Math.round(km);
  } else if (stops.length >= 2) {
    const km =
      haversineMeters(
        stops[0].longitude,
        stops[0].latitude,
        stops[stops.length - 1].longitude,
        stops[stops.length - 1].latitude,
      ) / 1000;
    if (km > 0.5) routeDistanceKm = Math.round(km);
  }

  return (
    <div className="min-h-[calc(100dvh-56px)] bg-[#F8FAFC] pb-8">
      {/* Header Strip */}
      <div className="flex items-center justify-between gap-2 border-b border-[#CBD5E1] bg-white px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#0B1534] hover:bg-[#F8FAFC]"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <h1 className="truncate text-lg font-bold text-[#0B1534]">
            {language === 'te' ? 'బస్సు వివరాలు' : 'Bus details'}
          </h1>
        </div>

        <button
          type="button"
          onClick={() => onToggleSaveBus(bus)}
          aria-pressed={isSaved}
          aria-label="Save bus"
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border ${
            isSaved
              ? 'border-[#FF7900] bg-orange-50 text-[#FF7900]'
              : 'border-[#CBD5E1] bg-white text-[#475569]'
          }`}
        >
          <Bookmark className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="mx-auto max-w-lg px-4 pt-4 space-y-4">
        {/* White Rounded Info Card */}
        <section className="rounded-[12px] border border-[#CBD5E1] bg-white p-4 shadow-sm space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-md bg-[#0645E8] px-2 py-0.5 text-xs font-bold text-white">
                  {serviceNo}
                </span>
                {categoryText && (
                  <span className="rounded-md bg-[#DBEAFE] px-2 py-0.5 text-[11px] font-semibold text-[#0645E8]">
                    {categoryText}
                  </span>
                )}
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    isFreshLive ? 'bg-[#16A34A] text-white' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {isFreshLive
                    ? language === 'te'
                      ? 'లైవ్'
                      : 'Live'
                    : t(language, 'lastKnownLocationTag')}
                </span>
              </div>
              <p className="text-sm font-bold text-[#0B1534]">
                {bus.registrationNumber ?? unknown}
                {bus.depot ? ` · ${bus.depot}` : ''}
              </p>
            </div>
          </div>

          <div className="flex justify-center py-1">
            <RepresentativeBusIllustration />
          </div>

          <div className="grid grid-cols-2 gap-2.5 border-t border-[#CBD5E1]/70 pt-3 text-xs">
            <div className="rounded-lg bg-[#F8FAFC] p-2.5">
              <span className="flex items-center gap-1 text-[11px] text-[#475569]">
                <Gauge className="h-3.5 w-3.5 text-[#0645E8]" aria-hidden="true" />
                {t(language, 'fieldSpeed')}
              </span>
              <p className="mt-0.5 text-sm font-bold text-[#0B1534]">
                {bus.speedKmh !== null ? `${bus.speedKmh.toFixed(1)} km/h` : unknown}
              </p>
            </div>
            <div className="rounded-lg bg-[#F8FAFC] p-2.5">
              <span className="flex items-center gap-1 text-[11px] text-[#475569]">
                <Clock className="h-3.5 w-3.5 text-[#0645E8]" aria-hidden="true" />
                {t(language, 'fieldLastUpdate')}
              </span>
              <p className="mt-0.5 text-xs font-bold text-[#0B1534]">
                {formatGpsTimestamp(bus.observedAt, unknown)}
              </p>
            </div>
          </div>
        </section>

        {/* Light Grey Route Summary Panel */}
        <section className="rounded-[12px] border border-[#CBD5E1] bg-[#F1F5F9] p-3.5 space-y-1.5">
          <p className="text-sm font-bold text-[#0B1534]">{routeTitle}</p>
          <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-[#475569]">
            <span>
              {t(language, 'serviceLabelPrefix')}: <strong className="text-[#0B1534]">{serviceNo}</strong>
            </span>
            {routeDistanceKm !== null && (
              <span>
                {language === 'te' ? 'దూరం' : 'Distance'}:{' '}
                <strong className="text-[#0B1534]">{routeDistanceKm} km</strong>
              </span>
            )}
          </div>
        </section>

        {/* Vertical Timeline: Stops & timing */}
        <section className="rounded-[12px] border border-[#CBD5E1] bg-white p-4 shadow-sm">
          <h2 className="mb-3 text-sm font-bold text-[#0B1534]">
            {language === 'te' ? 'స్టాప్‌లు & సమయాలు' : 'Stops & timing'}
          </h2>

          {stops.length === 0 ? (
            <p className="text-xs text-[#475569]">
              {t(language, 'unknownValue')} — GTFS stop sequence unavailable for this vehicle.
            </p>
          ) : (
            <ol className="relative ml-2.5 border-l-2 border-[#0645E8] pl-5 space-y-3">
              {stops.map((stop, idx) => {
                const hasProgress = currentIndex >= 0;
                const isCompleted = hasProgress && idx < currentIndex;
                const isCurrentOrDest =
                  (hasProgress && idx === currentIndex) || (!hasProgress && idx === stops.length - 1);
                const isUpcoming = hasProgress && idx > currentIndex;

                const dotColor = !hasProgress
                  ? idx === stops.length - 1
                    ? 'border-[#FF7900] bg-[#FF7900]'
                    : 'border-[#94A3B8] bg-[#94A3B8]'
                  : isCurrentOrDest
                    ? 'border-[#FF7900] bg-[#FF7900]'
                    : isCompleted
                      ? 'border-[#16A34A] bg-[#16A34A]'
                      : isUpcoming
                        ? 'border-[#0645E8] bg-white'
                        : 'border-[#94A3B8] bg-[#94A3B8]';

                const estTime =
                  hasProgress && idx === currentIndex && bus.upcomingEtaAt
                    ? new Date(bus.upcomingEtaAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : null;

                return (
                  <li key={`${stop.stopSequence}-${stop.stopId}`} className="relative text-xs">
                    <span
                      aria-hidden="true"
                      className={`absolute -left-[27px] top-1 h-3 w-3 rounded-full border-2 ${dotColor}`}
                    />
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-[#0B1534]">
                        {stop.stopName}
                      </span>
                      <div className="shrink-0 text-right tabular-nums">
                        <span className="block font-bold text-[#0B1534]">
                          {formatGtfsClock(stop.arrivalTime ?? stop.departureTime, unknown)}
                        </span>
                        {estTime && (
                          <span className="block text-[10px] font-bold text-[#FF7900]">
                            Est: {estTime}
                          </span>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {/* Compact Geographical Route Map */}
        <section className="rounded-[12px] border border-[#CBD5E1] bg-white overflow-hidden shadow-sm">
          <div className="relative h-[200px] w-full">
            <Suspense fallback={<LoadingSkeleton label={t(language, 'mapLoading')} />}>
              <RadarViewport
                ref={mapRef}
                language={language}
                theme="light"
                viewMode="2d"
                vehicles={[bus]}
                totalUnfilteredCount={1}
                selectedVehicleId={bus.vehicleId}
                routeOverlay={busRoute}
                endpointPalette="mobile"
                routeFitToken={1}
                isFollowing={false}
                feedErrorMessage={null}
                statusMessage={null}
                onSelectVehicle={() => {}}
                onStopFollowing={() => {}}
                onClearRouteOverlay={() => {}}
                onClearFilters={() => {}}
                onRetryFeed={() => {}}
                onOpenAttribution={() => {}}
              />
            </Suspense>
          </div>
          <div className="border-t border-[#CBD5E1] p-3">
            <button
              type="button"
              onClick={() => onViewRouteMap(bus)}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[10px] border border-[#CBD5E1] bg-white text-xs font-bold text-[#0645E8] hover:bg-[#F8FAFC]"
            >
              <MapPin className="h-4 w-4" aria-hidden="true" />
              <span>{language === 'te' ? 'రూట్ మ్యాప్ చూడండి' : 'View route map'}</span>
            </button>
          </div>
        </section>

        {/* Bottom Full-Width Follow Bus Button */}
        <button
          type="button"
          disabled={bus.latitude === null || bus.longitude === null}
          onClick={() => onFollowOnLiveMap(bus)}
          className={`flex h-12 w-full items-center justify-center gap-2 rounded-[10px] text-sm font-bold text-white shadow-sm disabled:opacity-45 ${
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
    </div>
  );
}
