import {
  ArrowLeft,
  Bookmark,
  Bus,
  Check,
  Clock,
  Crosshair,
  Gauge,
  MapPin,
} from 'lucide-react';
import { type RefObject, Suspense, lazy, useEffect, useRef } from 'react';
import { BusPhoto } from '@/components/BusPhoto';
import type { RadarViewportHandle } from '@/components/RadarViewport';
import { EmptyState, MapInfoSkeleton } from '@/components/StateViews';
import type { Language, RouteDetail, VehicleObservation } from '@/types/transit';
import { computeVerifiedArrivalCountdown } from '@/utils/arrivalCountdown';
import {
  getBusAmenities,
  getBusBadgeColor,
  getBusCategory,
  getGPSStatus,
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
 * Sanchari Yatra Screen 4 — Bus Details & Journey Timeline (/bus/:id):
 * Top bus photo stage + overlapping cream content panel (#FFF9F0 / #FFFAF3),
 * bold maroon serif category headline, horizontal route summary row,
 * vertical terracotta stop timeline with #FCE1D6 light-peach current stop highlight,
 * and sticky full-width terracotta "Track on map" button with generous bottom clearance.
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
      <div className="min-h-[calc(100dvh-60px)] bg-[#FFF9F0] p-4 flex flex-col justify-between gap-4">
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="flex h-11 w-11 items-center justify-center rounded-[12px] bg-[#FFFAF3] border border-[#E9DAC8] text-[#41091B]"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <h1 className="font-serif text-[22px] font-bold text-[#41091B]">
              {t(language, 'viewDetailsBtn')}
            </h1>
          </div>
          <EmptyState
            title={
              busRoute?.route.shortName
                ? `${t(language, 'serviceLabelPrefix')} ${busRoute.route.shortName}`
                : `${t(language, 'serviceLabelPrefix')} ${busId}`
            }
            body={t(language, 'statusScheduledUnconfirmed')}
          />
        </div>

        <button
          type="button"
          onClick={() =>
            onViewRouteMap({
              vehicleId: busId,
              registrationNumber: null,
              tripId: busRoute?.route.routeId ?? busId,
              routeId: busRoute?.route.routeId ?? busId,
              serviceNumber: busRoute?.route.shortName ?? busId,
              busCategory: 'unclassified',
              ac: null,
              depot: null,
              latitude: null,
              longitude: null,
              bearing: null,
              speedKmh: null,
              observedAt: null,
              receivedAt: new Date().toISOString(),
              freshness: 'unavailable',
              currentStatus: null,
              currentStopSequence: null,
              upcomingStopId: null,
              upcomingStopDelaySec: null,
              upcomingEtaAt: null,
              etaSource: null,
            })
          }
          className="flex h-12 w-full items-center justify-center gap-2 rounded-[12px] bg-[#B83208] hover:bg-[#962706] text-[16px] font-bold text-white shadow-sm"
        >
          <Crosshair className="h-4 w-4" aria-hidden="true" />
          <span>{t(language, 'trackLiveBtn')}</span>
        </button>
      </div>
    );
  }

  const category = normalizeBusType(bus.rawServiceType ?? bus.busCategory, {
    electric: bus.busCategory === 'electric',
  });
  const categoryName =
    category === 'unclassified'
      ? t(language, 'apsrtcBusLabel')
      : getBusCategory(category, language);
  const badgeStyle = getBusBadgeColor(category);
  const amenities = getBusAmenities(category, bus.ac, bus.seatsTotal, language);
  const gpsStatus = getGPSStatus(bus, usingCachedSnapshot, language);

  const serviceNo = bus.serviceNumber || busRoute?.route.shortName || null;
  const routeTitle =
    bus.routeOrigin && bus.routeDestination
      ? `${bus.routeOrigin} → ${bus.routeDestination}`
      : busRoute?.route.originStop && busRoute?.route.destinationStop
        ? `${busRoute.route.originStop} → ${busRoute.route.destinationStop}`
        : busRoute?.route.longName || unknown;

  const stops = busRoute?.stops ?? [];
  const { currentIndex } = computeTripProgress(stops, bus.currentStopSequence, bus.upcomingStopId);
  const nextStopObj =
    currentIndex >= 0
      ? stops[currentIndex]
      : stops.find((s) => s.stopId === bus.upcomingStopId) ?? null;
  const arrivalCountdown = computeVerifiedArrivalCountdown(
    bus,
    busRoute,
    nextStopObj,
    usingCachedSnapshot,
    language,
  );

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
    <div className="min-h-[calc(100dvh-60px)] w-full bg-[#FFF9F0] flex flex-col text-[#360B19]">
      {/* Sub-header */}
      <div className="flex items-center justify-between gap-2 border-b border-[#E9DAC8] bg-[#FFFAF3] px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] text-[#41091B] hover:bg-[#FCE1D6]"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <h1 className="truncate font-serif text-[clamp(20px,5.5vw,26px)] font-bold text-[#41091B]">
            {t(language, 'viewDetailsBtn')}
          </h1>
        </div>

        <button
          type="button"
          onClick={() => onToggleSaveBus(bus)}
          aria-pressed={isSaved}
          aria-label="Save bus"
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border ${
            isSaved
              ? 'border-[#B83208] bg-[#FCE1D6] text-[#B83208]'
              : 'border-[#E9DAC8] bg-[#FFF9F0] text-[#65564F]'
          }`}
        >
          <Bookmark className="h-4 w-4" fill={isSaved ? 'currentColor' : 'none'} aria-hidden="true" />
        </button>
      </div>

      {/* Large APSRTC Category Photograph Stage */}
      <div className="relative w-full bg-gradient-to-b from-[#F5E6D3] to-[#E9DAC8]/70 px-4 pt-4 pb-10">
        <div className="mx-auto max-w-lg">
          <BusPhoto
            category={category}
            rawServiceType={bus.rawServiceType}
            language={language}
            className="h-48 sm:h-56 w-full rounded-[16px] border-[#E9DAC8] bg-[#FFFAF3]"
          />
        </div>
      </div>

      {/* Overlapping Cream Content Panel */}
      <div className="relative z-10 -mt-5 flex-1 rounded-t-[24px] border-t border-[#E9DAC8] bg-[#FFF9F0] pt-5 pb-24">
        <div className="page-container max-w-lg space-y-4">
          {/* Bus Information Card */}
          <section className="rounded-[16px] border border-[#E9DAC8] bg-[#FFFAF3] p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${badgeStyle.bg} ${badgeStyle.text} ${badgeStyle.border}`}
              >
                {categoryName}
              </span>
              {amenities.acLabel && (
                <span className="rounded-md border border-[#E9DAC8] bg-[#FFF9F0] px-2 py-0.5 text-[11px] font-semibold text-[#360B19]">
                  {amenities.acLabel}
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  gpsStatus.badgeColor === 'green'
                    ? 'bg-green-100 text-[#15803D]'
                    : gpsStatus.badgeColor === 'orange'
                      ? 'bg-[#FCE1D6] text-[#B83208]'
                      : 'bg-[#FFF9F0] text-[#65564F] border border-[#E9DAC8]'
                }`}
              >
                {gpsStatus.badgeColor === 'green' && (
                  <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
                )}
                {gpsStatus.label}
              </span>
            </div>

            <div>
              <h2 className="font-serif text-[clamp(20px,5.5vw,26px)] font-black leading-tight text-[#41091B]">
                APSRTC {categoryName}
                {serviceNo ? ` · ${serviceNo}` : ''}
              </h2>
              <p className="mt-1 text-sm font-semibold text-[#360B19] break-words">
                {routeTitle}
              </p>
              <p className="mt-0.5 text-xs text-[#65564F]">
                {bus.registrationNumber ?? unknown}
                {bus.depot ? ` · ${bus.depot} ${t(language, 'depotLabel')}` : ''}
              </p>
            </div>

            {/* Compact Horizontal Information Row */}
            <div className="grid grid-cols-3 gap-2 border-t border-[#E9DAC8] pt-3 text-xs">
              <div>
                <span className="block text-[11px] text-[#65564F]">{t(language, 'departureLabel')}</span>
                <strong className="font-serif text-[16px] text-[#41091B]">
                  {formatGtfsClock(depRaw, unknown)}
                </strong>
              </div>
              <div>
                <span className="block text-[11px] text-[#65564F]">{t(language, 'arrivalLabel')}</span>
                <strong className="font-serif text-[16px] text-[#41091B]">
                  {formatGtfsClock(arrRaw, unknown)}
                </strong>
              </div>
              <div>
                <span className="block text-[11px] text-[#65564F]">{t(language, 'journeyTimeLabel')}</span>
                <strong className="text-[13px] text-[#360B19]">
                  {totalDurationText ?? unknown}
                  {routeDistanceKm ? ` · ${routeDistanceKm} km` : ''}
                </strong>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1 text-xs">
              <div className="rounded-[12px] border border-[#E9DAC8] bg-[#FFF9F0] p-2.5">
                <span className="flex items-center gap-1 text-[11px] text-[#65564F]">
                  <Gauge className="h-3.5 w-3.5 text-[#B83208]" aria-hidden="true" />
                  {t(language, 'fieldSpeed')}
                </span>
                <p className="mt-0.5 text-[15px] font-bold text-[#41091B]">
                  {bus.speedKmh !== null ? `${bus.speedKmh.toFixed(1)} km/h` : unknown}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#E9DAC8] bg-[#FFF9F0] p-2.5">
                <span className="flex items-center gap-1 text-[11px] text-[#65564F]">
                  <Clock className="h-3.5 w-3.5 text-[#B83208]" aria-hidden="true" />
                  {t(language, 'fieldLastUpdate')}
                </span>
                <p className="mt-0.5 text-xs font-bold text-[#41091B]">
                  {formatGpsTimestamp(bus.observedAt, unknown)}
                </p>
              </div>
              <div className="col-span-2 rounded-[12px] border border-[#E9DAC8] bg-[#FFF9F0] p-2.5">
                <span className="block text-[11px] text-[#65564F]">
                  {t(language, 'fieldEta')}
                  {nextStopObj ? ` · ${nextStopObj.stopName}` : bus.upcomingStopName ? ` · ${bus.upcomingStopName}` : ''}
                </span>
                <p className="mt-0.5 text-sm font-bold text-[#15803D]">
                  {arrivalCountdown.primaryText}
                </p>
                {arrivalCountdown.secondaryText && (
                  <p className="mt-0.5 text-[11px] text-[#65564F]">
                    {arrivalCountdown.secondaryText}
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Vertical Terracotta Journey Timeline (Current Stop Highlighted in Light Peach #FCE1D6) */}
          <section className="rounded-[16px] border border-[#E9DAC8] bg-[#FFFAF3] p-4 shadow-sm">
            <h3 className="mb-3.5 font-serif text-base font-bold text-[#41091B]">
              {t(language, 'tripProgressTitle')}
            </h3>

            {stops.length === 0 ? (
              <p className="text-xs text-[#65564F]">
                {t(language, 'unknownValue')} — GTFS stop sequence unavailable for this vehicle.
              </p>
            ) : (
              <ol className="relative ml-3 border-l-2 border-[#C44317]/40 pl-5 space-y-2">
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
                    <li
                      key={`${stop.stopSequence}-${stop.stopId}`}
                      className={`relative rounded-[12px] px-3 py-2 text-xs transition-colors ${
                        isCurrent ? 'bg-[#FCE1D6] border border-[#B83208]/25' : ''
                      }`}
                    >
                      {isCompleted ? (
                        <span
                          aria-label={t(language, 'completedStopState')}
                          className="absolute -left-[29px] top-2.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#15803D] text-white"
                        >
                          <Check className="h-2.5 w-2.5 stroke-[3]" aria-hidden="true" />
                        </span>
                      ) : isCurrent ? (
                        <span
                          aria-label={t(language, 'currentStopState')}
                          className="absolute -left-[31px] top-2 flex h-5 w-5 items-center justify-center rounded-full bg-[#B83208] text-white ring-4 ring-[#FCE1D6]"
                        >
                          <Bus className="h-3 w-3" aria-hidden="true" />
                        </span>
                      ) : (
                        <span
                          aria-label={t(language, 'upcomingStopState')}
                          className="absolute -left-[27px] top-3 h-3 w-3 rounded-full border-2 border-[#C44317]/60 bg-[#FFFAF3]"
                        />
                      )}

                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span
                            className={`block text-[14px] leading-snug break-words ${
                              isCurrent
                                ? 'font-extrabold text-[#41091B]'
                                : isCompleted
                                  ? 'font-semibold text-[#65564F]'
                                  : 'font-semibold text-[#360B19]'
                            }`}
                          >
                            {stop.stopName}
                          </span>
                          {isCurrent && (
                            <span className="text-[11px] font-bold text-[#B83208]">
                              {t(language, 'currentStopState')}
                            </span>
                          )}
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <span className="block font-bold text-[#41091B]">
                            {formatGtfsClock(stop.arrivalTime ?? stop.departureTime, unknown)}
                          </span>
                          {estTime && (
                            <span className="block text-[11px] font-bold text-[#B83208]">
                              Est: {estTime}
                            </span>
                          )}
                          {delayMin !== null && delayMin > 0 && (
                            <span className="block text-[10px] font-bold text-[#B83208]">
                              +{delayMin} min delay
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

          {/* Compact Route Map */}
          <section className="rounded-[16px] border border-[#E9DAC8] bg-[#FFFAF3] overflow-hidden shadow-sm">
            <div className="relative h-[200px] w-full">
              <Suspense fallback={<MapInfoSkeleton label={t(language, 'mapLoading')} />}>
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
            <div className="border-t border-[#E9DAC8] p-3">
              <button
                type="button"
                onClick={() => onViewRouteMap(bus)}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[12px] border border-[#E9DAC8] bg-[#FFF9F0] text-xs font-bold text-[#B83208] hover:bg-[#FCE1D6]/60"
              >
                <MapPin className="h-4 w-4" aria-hidden="true" />
                <span>{t(language, 'showRouteOnMap')}</span>
              </button>
            </div>
          </section>
        </div>
      </div>

      {/* Sticky Full-Width Terracotta "Track Live" Button (never hidden when GPS unavailable) */}
      <div className="sticky bottom-0 z-30 border-t border-[#E9DAC8] bg-[#FFF9F0]/95 px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur-sm">
        <div className="mx-auto max-w-lg">
          <button
            type="button"
            aria-pressed={isFollowing}
            onClick={() => onFollowOnLiveMap(bus)}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-[12px] bg-[#B83208] hover:bg-[#962706] text-[16px] font-bold text-white shadow-sm"
          >
            <Crosshair className="h-4 w-4" aria-hidden="true" />
            <span>
              {t(language, 'trackLiveBtn')}
              {bus.latitude === null || bus.longitude === null
                ? ` · ${t(language, 'unavailableLabel')}`
                : bus.freshness !== 'fresh' || usingCachedSnapshot
                  ? ` · ${t(language, 'lastKnownLocationTag')}`
                  : ''}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
