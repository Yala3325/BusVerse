import {
  Accessibility,
  Bookmark,
  Clock,
  Crosshair,
  Gauge,
  MapPin,
  Navigation,
  Route,
  Sparkles,
} from 'lucide-react';
import type { DelayPrediction, Language, RouteDetail, VehicleObservation } from '@/types/transit';
import { getCategoryLabel, t } from '@/utils/i18n';
import { computeTripProgress } from '@/utils/roadMatch';
import { EmptyState, LoadingSkeleton } from './StateViews';

interface BusDetailsContentProps {
  language: Language;
  bus: VehicleObservation | null;
  busRoute?: RouteDetail | null;
  siblingVehicles?: VehicleObservation[];
  delayPrediction?: DelayPrediction | null;
  isLoading?: boolean;
  isSaved?: boolean;
  isFollowing?: boolean;
  onToggleSave?: (bus: VehicleObservation) => void;
  onToggleFollow?: () => void;
  onViewRoute?: (bus: VehicleObservation) => void;
  onSelectSibling?: (vehicleId: string) => void;
}

function formatGpsTimestamp(iso: string | null, unknown: string): string {
  if (!iso) return unknown;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return unknown;
  const ageSec = Math.max(0, Math.round((Date.now() - parsed.getTime()) / 1000));
  const ageText = ageSec < 60 ? `${ageSec}s ago` : `${Math.round(ageSec / 60)}m ago`;
  return `${parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} (${ageText})`;
}

function formatDelayBadge(delaySec: number | null, onTimeLabel: string): string | null {
  if (delaySec === null) return null;
  const min = Math.round(delaySec / 60);
  if (Math.abs(min) <= 1) return onTimeLabel;
  return min > 0 ? `+${min} min` : `${min} min`;
}

/**
 * Renders genuine telemetry, separated scheduled vs estimated arrivals, route progress timeline,
 * sibling buses on the same route, and gated ML SHAP explanations.
 */
export function BusDetailsContent({
  language,
  bus,
  busRoute = null,
  siblingVehicles = [],
  delayPrediction = null,
  isLoading = false,
  isSaved = false,
  isFollowing = false,
  onToggleSave,
  onToggleFollow,
  onViewRoute,
  onSelectSibling,
}: BusDetailsContentProps) {
  if (isLoading) {
    return <LoadingSkeleton label={t(language, 'loadingText')} />;
  }

  if (!bus) {
    return (
      <EmptyState
        title={t(language, 'noBusSelectedTitle')}
        body={t(language, 'noBusSelectedBody')}
      />
    );
  }

  const unknown = t(language, 'unknownValue');
  const routeLabel =
    bus.routeOrigin && bus.routeDestination
      ? `${bus.routeOrigin} → ${bus.routeDestination}`
      : busRoute?.route.longName || bus.routeId || unknown;
  const coordsLabel =
    bus.latitude !== null && bus.longitude !== null
      ? `${bus.latitude.toFixed(5)}, ${bus.longitude.toFixed(5)}`
      : unknown;
  const speedLabel = bus.speedKmh !== null ? `${bus.speedKmh.toFixed(1)} km/h` : unknown;

  const etaFormatted = bus.upcomingEtaAt
    ? `${new Date(bus.upcomingEtaAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : unknown;
  const delayBadge = formatDelayBadge(bus.upcomingStopDelaySec, t(language, 'delayOnTime'));

  const freshnessBadgeColor =
    bus.freshness === 'fresh'
      ? 'bg-teal-500/15 text-bv-teal border-teal-500/40'
      : bus.freshness === 'stale'
        ? 'bg-amber-500/15 text-bv-warning border-amber-500/40'
        : 'bg-red-500/15 text-bv-error border-red-500/40';

  const freshnessLabel =
    bus.freshness === 'fresh'
      ? t(language, 'freshLabel')
      : bus.freshness === 'stale'
        ? t(language, 'staleLabel')
        : t(language, 'unavailableLabel');

  const stops = busRoute?.stops ?? [];
  const { currentIndex, progressPct } = computeTripProgress(
    stops,
    bus.currentStopSequence,
    bus.upcomingStopId,
  );

  return (
    <div className="space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-xs font-medium text-bv-muted whitespace-nowrap">
              {t(language, 'fieldVehicleId')}
            </p>
            <span
              className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${freshnessBadgeColor}`}
            >
              {freshnessLabel}
            </span>
            {bus.isRoadMatched && (
              <span className="whitespace-nowrap rounded-full border border-sky-400/40 bg-sky-400/15 px-2 py-0.5 text-[10px] font-semibold text-bv-sky">
                {t(language, 'roadMatchedTag')}
              </span>
            )}
          </div>
          <h3 className="mt-0.5 truncate text-base font-bold text-bv-text">
            {bus.registrationNumber ?? bus.vehicleId}
          </h3>
          {bus.lowFloor && (
            <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-bv-teal">
              <Accessibility className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t(language, 'accessibleTag')}</span>
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onToggleFollow && (
            <button
              type="button"
              disabled={bus.latitude === null || bus.longitude === null}
              onClick={onToggleFollow}
              aria-pressed={isFollowing}
              title={
                bus.latitude === null || bus.longitude === null
                  ? t(language, 'followDisabledNoGps')
                  : undefined
              }
              className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors disabled:opacity-45 ${
                isFollowing
                  ? 'border-bv-sky bg-sky-400/15 text-bv-sky'
                  : 'border-bv-border bg-bv-bg text-bv-text hover:border-bv-teal'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isFollowing ? t(language, 'followingBus') : t(language, 'followBus')}</span>
            </button>
          )}
          {onToggleSave && (
            <button
              type="button"
              onClick={() => onToggleSave(bus)}
              aria-pressed={isSaved}
              aria-label={isSaved ? t(language, 'removeSaved') : `Save ${bus.registrationNumber ?? bus.vehicleId}`}
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                isSaved
                  ? 'border-bv-teal bg-teal-500/15 text-bv-teal'
                  : 'border-bv-border bg-bv-bg text-bv-muted hover:text-bv-text'
              }`}
            >
              <Bookmark className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-2 text-xs">
        <DetailTile
          label={t(language, 'fieldService')}
          value={bus.serviceNumber ?? busRoute?.route.shortName ?? bus.routeId ?? unknown}
        />
        <DetailTile
          label={t(language, 'fieldCategory')}
          value={getCategoryLabel(language, bus.busCategory)}
        />
        <DetailTile label={t(language, 'depotLabel')} value={bus.depot ?? unknown} />
        <DetailTile
          label={t(language, 'fieldSpeed')}
          value={speedLabel}
          icon={<Gauge className="h-3.5 w-3.5 text-bv-teal" aria-hidden="true" />}
        />
        <DetailTile label={t(language, 'fieldRoute')} value={routeLabel} fullWidth />
        <DetailTile
          label={t(language, 'fieldNextStop')}
          value={bus.upcomingStopName ?? bus.upcomingStopId ?? unknown}
          icon={<Navigation className="h-3.5 w-3.5 text-bv-sky" aria-hidden="true" />}
          fullWidth
        />
        <DetailTile
          label={t(language, 'scheduledArrivalField')}
          value={bus.scheduledArrivalAt ?? unknown}
          icon={<Clock className="h-3.5 w-3.5 text-bv-muted" aria-hidden="true" />}
        />
        <DetailTile
          label={`${t(language, 'estimatedLabel')}${delayBadge ? ` (${delayBadge})` : ''}`}
          value={etaFormatted}
          icon={<Clock className="h-3.5 w-3.5 text-bv-teal" aria-hidden="true" />}
        />
        <DetailTile
          label={t(language, 'fieldCoords')}
          value={coordsLabel}
          icon={<MapPin className="h-3.5 w-3.5 text-bv-sky" aria-hidden="true" />}
          fullWidth
        />
        <DetailTile
          label={t(language, 'fieldLastUpdate')}
          value={formatGpsTimestamp(bus.observedAt, unknown)}
          fullWidth
        />
      </dl>

      {/* Route Progress & Intermediate Stops */}
      {stops.length > 0 && (
        <section className="rounded-xl border border-bv-border bg-bv-bg p-3 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-bv-text">{t(language, 'tripProgressTitle')}</span>
            {currentIndex >= 0 && (
              <span className="font-bold text-bv-teal">{progressPct}%</span>
            )}
          </div>
          {currentIndex >= 0 && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-bv-surface">
              <div
                className="h-full rounded-full bg-bv-teal transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}
          <ol className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
            {stops.map((stop, idx) => {
              const isCurrent = idx === currentIndex;
              const isPassed = currentIndex >= 0 && idx < currentIndex;
              return (
                <li
                  key={`${stop.stopSequence}-${stop.stopId}`}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 ${
                    isCurrent
                      ? 'border border-teal-500/40 bg-teal-500/15 font-semibold text-bv-teal'
                      : isPassed
                        ? 'text-bv-muted opacity-65'
                        : 'text-bv-text'
                  }`}
                >
                  <span className="truncate">
                    {stop.stopSequence}. {stop.stopName}
                  </span>
                  <span className="shrink-0 text-[11px] tabular-nums">
                    {stop.arrivalTime ?? stop.departureTime ?? ''}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {/* Sibling Live Buses on Same Route */}
      {siblingVehicles.length > 0 && onSelectSibling && (
        <section className="rounded-xl border border-bv-border bg-bv-bg p-3 space-y-2 text-xs">
          <p className="font-semibold text-bv-text">
            {t(language, 'alsoOnRouteTitle')} ({siblingVehicles.length})
          </p>
          <div className="flex flex-wrap gap-1.5">
            {siblingVehicles.slice(0, 6).map((sib) => (
              <button
                key={sib.vehicleId}
                type="button"
                onClick={() => onSelectSibling(sib.vehicleId)}
                className="rounded-lg border border-bv-border bg-bv-surface px-2.5 py-1 text-[11px] font-medium text-bv-sky hover:border-bv-teal"
              >
                {sib.registrationNumber ?? sib.vehicleId}
                {sib.speedKmh !== null ? ` · ${sib.speedKmh.toFixed(0)} km/h` : ''}
              </button>
            ))}
          </div>
        </section>
      )}

      {delayPrediction && (
        <div className="rounded-xl border border-bv-border bg-bv-bg p-3 text-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-bv-text">
              <Sparkles className="h-3.5 w-3.5 text-bv-teal" aria-hidden="true" />
              {t(language, 'mlDelayTitle')}
            </span>
            <span className="rounded-full border border-teal-500/35 bg-teal-500/10 px-2 py-0.5 text-[10px] font-semibold text-bv-teal">
              {t(language, 'mlPredictionTag')}
            </span>
          </div>

          {delayPrediction.available && delayPrediction.predictedDelayMinutes !== null ? (
            <>
              <p className="font-bold text-sm text-bv-text">
                {Math.abs(delayPrediction.predictedDelayMinutes) < 0.5
                  ? t(language, 'mlDelayOnTime')
                  : delayPrediction.predictedDelayMinutes > 0
                    ? `+${delayPrediction.predictedDelayMinutes.toFixed(1)} ${t(language, 'mlDelayLate')}`
                    : `${delayPrediction.predictedDelayMinutes.toFixed(1)} ${t(language, 'mlDelayEarly')}`}
              </p>
              {delayPrediction.topFactors.length > 0 && (
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-bv-muted mb-1">
                    {t(language, 'mlShapFactors')}
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {delayPrediction.topFactors.map((factor) => (
                      <span
                        key={factor.feature}
                        className="rounded-md border border-bv-border bg-bv-surface px-2 py-0.5 text-[11px] text-bv-text"
                      >
                        {factor.feature}: {factor.impactMinutes >= 0 ? '+' : ''}
                        {factor.impactMinutes.toFixed(1)}m
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {delayPrediction.evaluation && (
                <p className="text-[10px] text-bv-muted">
                  {delayPrediction.evaluation.modelName} · {t(language, 'mlModelMae')}: ±
                  {delayPrediction.evaluation.maeMinutes} min
                </p>
              )}
            </>
          ) : (
            <p className="text-[11px] text-bv-muted">
              {delayPrediction.reasonCode === 'failed_gate'
                ? t(language, 'mlDelayFailedGate')
                : delayPrediction.reasonCode === 'missing_ml_deps'
                  ? t(language, 'mlDelayMissingDeps')
                  : t(language, 'mlDelayAwaiting')}
            </p>
          )}
        </div>
      )}

      {onViewRoute && (bus.tripId || bus.routeId) && (
        <button
          type="button"
          onClick={() => onViewRoute(bus)}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-sky-400/40 bg-sky-400/10 text-xs font-semibold text-bv-sky hover:bg-sky-400/20"
        >
          <Route className="h-4 w-4" aria-hidden="true" />
          <span>{t(language, 'viewRouteStops')}</span>
        </button>
      )}
    </div>
  );
}

function DetailTile({
  label,
  value,
  icon,
  fullWidth = false,
}: {
  label: string;
  value: string;
  icon?: React.ReactNode;
  fullWidth?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border border-bv-border bg-bv-bg p-2.5 ${fullWidth ? 'col-span-2' : ''}`}
    >
      <dt className="flex items-center gap-1 text-[11px] text-bv-muted">
        {icon}
        <span className="truncate">{label}</span>
      </dt>
      <dd className="mt-1 truncate font-semibold text-bv-text">{value}</dd>
    </div>
  );
}
