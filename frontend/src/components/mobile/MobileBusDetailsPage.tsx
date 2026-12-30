import {
  ArrowLeft,
  Bookmark,
  Check,
  Clock,
  Crosshair,
  Gauge,
  MapPin,
} from 'lucide-react';
import { type RefObject, Suspense, lazy, useEffect, useRef } from 'react';
import { BusPhoto } from '@/components/BusPhoto';
import type { RadarViewportHandle } from '@/components/RadarViewport';
import { EmptyState, LoadingSkeleton } from '@/components/StateViews';
import type { Language, RouteDetail, VehicleObservation } from '@/types/transit';
import {
  getBusAmenities,
  getBusBadgeColor,
  getBusCategory,
  getBusLiveStatus,
  normalizeBusType,
} from '@/utils/busCategories';
import { t } from '@/utils/i18n';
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

function parseClockMins(raw: string | null): number | null {
  if (!raw) return null;
  const parts = raw.split(':').map(Number);
  if (parts.length < 2 || parts.some((n) => Number.isNaN(n))) return null;
  return parts[0] * 60 + parts[1];
}

/**
 * Premium Bus Details Page (/bus/:id) matching Section 12:
 * Large actual APSRTC category photograph, service & registration details, verified AC/Non-AC badge,
 * route summary (schedule dep/arr, duration, distance), vertical stop timeline
 * (green checkmarks completed, blue current, grey upcoming), compact route map, and sticky Track Live CTA.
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
      <div className="min-h-[calc(100dvh-60px)] bg-bv-bg p-4 space-y-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex h-11 w-11 items-center justify-center rounded-[12px] bg-bv-surface border border-bv-border text-bv-text"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <h1 className="text-lg font-bold text-bv-text">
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

  const category = normalizeBusType(bus.rawServiceType ?? bus.busCategory, {
    electric: bus.busCategory === 'electric',
  });
  const categoryName = getBusCategory(category, language);
  const badgeStyle = getBusBadgeColor(category);
  const amenities = getBusAmenities(category, bus.ac, bus.seatsTotal, language);
  const liveStatus = getBusLiveStatus(bus, usingCachedSnapshot, language);

  const serviceNo = bus.serviceNumber || busRoute?.route.shortName || null;
  const routeTitle =
    bus.routeOrigin && bus.routeDestination
      ? `${bus.routeOrigin} → ${bus.routeDestination}`
      : busRoute?.route.originStop && busRoute?.route.destinationStop
        ? `${busRoute.route.originStop} → ${busRoute.route.destinationStop}`
        : busRoute?.route.longName || unknown;

  const stops = busRoute?.stops ?? [];
  const { currentIndex } = computeTripProgress(stops, bus.currentStopSequence, bus.upcomingStopId);

  const firstStop = stops[0] ?? null;
  const lastStop = stops.length > 0 ? stops[stops.length - 1] : null;
  const depRaw = firstStop?.departureTime ?? firstStop?.arrivalTime ?? null;
  const arrRaw = lastStop?.arrivalTime ?? lastStop?.departureTime ?? null;
  const depMin = parseClockMins(depRaw);
  const arrMin = parseClockMins(arrRaw);
  const totalDurationText =
    depMin !== null && arrMin !== null && arrMin >= depMin
      ? `${Math.floor((arrMin - depMin) / 60)}h ${(arrMin - depMin) % 60}m`
      : null;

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
    <div className="min-h-[calc(100dvh-60px)] bg-bv-bg flex flex-col">
      {/* Header Strip */}
      <div className="flex items-center justify-between gap-2 border-b border-bv-border bg-bv-surface px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] text-bv-text hover:bg-bv-bg"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <h1 className="truncate text-lg font-bold text-bv-text">
            {language === 'te' ? 'బస్సు వివరాలు' : 'Bus details'}
          </h1>
        </div>

        <button
          type="button"
          onClick={() => onToggleSaveBus(bus)}
          aria-pressed={isSaved}
          aria-label="Save bus"
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border ${
            isSaved
              ? 'border-[#F97316] bg-orange-50 text-[#F97316]'
              : 'border-bv-border bg-bv-surface text-bv-muted'
          }`}
        >
          <Bookmark className="h-4 w-4" fill={isSaved ? 'currentColor' : 'none'} aria-hidden="true" />
        </button>
      </div>

      <div className="mx-auto w-full max-w-lg flex-1 px-4 pt-4 pb-6 space-y-4">
        {/* Large Actual Category Photo & Live Summary Card */}
        <section className="rounded-[16px] border border-bv-border bg-bv-surface p-4 shadow-sm space-y-3.5">
          <BusPhoto
            category={category}
            rawServiceType={bus.rawServiceType}
            language={language}
            className="h-44 sm:h-52 w-full rounded-[14px]"
          />

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${badgeStyle.bg} ${badgeStyle.text} ${badgeStyle.border}`}
              >
                {categoryName}
              </span>
              {amenities.acLabel && (
                <span className="rounded-md border border-bv-border bg-bv-bg px-2 py-0.5 text-[11px] font-semibold text-bv-text">
                  {amenities.acLabel}
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  liveStatus.state === 'live'
                    ? 'bg-[#16A34A] text-white'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {liveStatus.state === 'live' && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                {liveStatus.label}
              </span>
            </div>

            <h2 className="text-[22px] font-bold leading-tight text-bv-text">{categoryName}</h2>
            <p className="text-sm font-semibold text-bv-muted">
              {serviceNo ? `APSRTC · Service ${serviceNo}` : 'APSRTC Vehicle'}
              {bus.registrationNumber ? ` · ${bus.registrationNumber}` : ''}
              {bus.depot ? ` · ${bus.depot} Depot` : ''}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 border-t border-bv-border pt-3 text-xs">
            <div className="rounded-[12px] bg-bv-bg p-2.5">
              <span className="flex items-center gap-1 text-[11px] text-bv-muted">
                <Gauge className="h-3.5 w-3.5 text-[#0952D9]" aria-hidden="true" />
                {t(language, 'fieldSpeed')}
              </span>
              <p className="mt-0.5 text-sm font-bold text-bv-text">
                {bus.speedKmh !== null ? `${bus.speedKmh.toFixed(1)} km/h` : unknown}
              </p>
            </div>
            <div className="rounded-[12px] bg-bv-bg p-2.5">
              <span className="flex items-center gap-1 text-[11px] text-bv-muted">
                <Clock className="h-3.5 w-3.5 text-[#0952D9]" aria-hidden="true" />
                {t(language, 'fieldLastUpdate')}
              </span>
              <p className="mt-0.5 text-xs font-bold text-bv-text">
                {formatGpsTimestamp(bus.observedAt, unknown)}
              </p>
            </div>
          </div>
        </section>

        {/* Route Schedule Summary */}
        <section className="rounded-[16px] border border-bv-border bg-bv-surface p-4 shadow-sm space-y-2.5">
          <p className="text-base font-bold text-bv-text">{routeTitle}</p>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div>
              <span className="block text-[11px] text-bv-muted">Departure</span>
              <strong className="text-[15px] text-bv-text">{formatGtfsClock(depRaw, unknown)}</strong>
            </div>
            <div>
              <span className="block text-[11px] text-bv-muted">Arrival</span>
              <strong className="text-[15px] text-bv-text">{formatGtfsClock(arrRaw, unknown)}</strong>
            </div>
            <div>
              <span className="block text-[11px] text-bv-muted">Duration / Dist</span>
              <strong className="text-[13px] text-bv-text">
                {totalDurationText ?? unknown}
                {routeDistanceKm ? ` · ${routeDistanceKm} km` : ''}
              </strong>
            </div>
          </div>
        </section>

        {/* Vertical Journey Timeline (Green Check Completed / Blue Current / Grey Upcoming) */}
        <section className="rounded-[16px] border border-bv-border bg-bv-surface p-4 shadow-sm">
          <h3 className="mb-3.5 text-sm font-bold text-bv-text">
            {language === 'te' ? 'ప్రయాణ టైమ్‌లైన్ & స్టాప్‌లు' : 'Journey Timeline'}
          </h3>

          {stops.length === 0 ? (
            <p className="text-xs text-bv-muted">
              {t(language, 'unknownValue')} — GTFS stop sequence unavailable for this vehicle.
            </p>
          ) : (
            <ol className="relative ml-3 border-l-2 border-[#DCE5F0] pl-5 space-y-3.5">
              {stops.map((stop, idx) => {
                const hasProgress = currentIndex >= 0;
                const isCompleted = hasProgress && idx < currentIndex;
                const isCurrent = hasProgress && idx === currentIndex;

                const estTime =
                  isCurrent && bus.upcomingEtaAt
                    ? new Date(bus.upcomingEtaAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : null;

                const delayMin =
                  isCurrent && typeof bus.upcomingStopDelaySec === 'number'
                    ? Math.round(bus.upcomingStopDelaySec / 60)
                    : null;

                return (
                  <li key={`${stop.stopSequence}-${stop.stopId}`} className="relative text-xs">
                    {isCompleted ? (
                      <span
                        aria-label="Completed stop"
                        className="absolute -left-[29px] top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#16A34A] text-white"
                      >
                        <Check className="h-2.5 w-2.5 stroke-[3]" aria-hidden="true" />
                      </span>
                    ) : isCurrent ? (
                      <span
                        aria-label="Current stop"
                        className="absolute -left-[29px] top-0.5 h-4 w-4 rounded-full border-2 border-white bg-[#0952D9] ring-2 ring-[#0952D9]/35"
                      />
                    ) : (
                      <span
                        aria-label="Upcoming stop"
                        className="absolute -left-[27px] top-1 h-3 w-3 rounded-full border-2 border-[#94A3B8] bg-bv-surface"
                      />
                    )}

                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`text-[13px] font-semibold ${
                          isCurrent ? 'text-[#0952D9]' : 'text-bv-text'
                        }`}
                      >
                        {stop.stopName}
                      </span>
                      <div className="shrink-0 text-right tabular-nums">
                        <span className="block font-bold text-bv-text">
                          {formatGtfsClock(stop.arrivalTime ?? stop.departureTime, unknown)}
                        </span>
                        {estTime && (
                          <span className="block text-[11px] font-bold text-[#0952D9]">
                            Est: {estTime}
                          </span>
                        )}
                        {delayMin !== null && delayMin > 0 && (
                          <span className="block text-[10px] font-bold text-[#F97316]">
                            +{delayMin} min late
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
        <section className="rounded-[16px] border border-bv-border bg-bv-surface overflow-hidden shadow-sm">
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
          <div className="border-t border-bv-border p-3">
            <button
              type="button"
              onClick={() => onViewRouteMap(bus)}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[12px] border border-bv-border bg-bv-surface text-xs font-bold text-[#0952D9] hover:bg-bv-bg"
            >
              <MapPin className="h-4 w-4" aria-hidden="true" />
              <span>{language === 'te' ? 'రూట్ మ్యాప్ చూడండి' : 'View route map'}</span>
            </button>
          </div>
        </section>
      </div>

      {/* Sticky Bottom Track Live Button */}
      <div className="sticky bottom-0 z-30 border-t border-bv-border bg-bv-surface/95 px-4 py-3 backdrop-blur-sm">
        <div className="mx-auto max-w-lg">
          <button
            type="button"
            disabled={bus.latitude === null || bus.longitude === null}
            onClick={() => onFollowOnLiveMap(bus)}
            className={`flex h-12 w-full items-center justify-center gap-2 rounded-[12px] text-[15px] font-bold text-white shadow-sm disabled:opacity-45 ${
              isFollowing ? 'bg-[#F97316]' : 'bg-[#0952D9]'
            }`}
          >
            <Crosshair className="h-4 w-4" aria-hidden="true" />
            <span>
              {isFollowing
                ? t(language, 'followingBus')
                : language === 'te'
                  ? 'లైవ్ ట్రాక్ చేయండి'
                  : 'Track Live'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
