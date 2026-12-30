import {
  ArrowLeft,
  Bookmark,
  Bus,
  CheckCircle2,
  Circle,
  Clock,
  Crosshair,
  Gauge,
  Map as MapIcon,
  Navigation,
  Radio,
  Sparkles,
} from 'lucide-react';
import type {
  DelayPrediction,
  Language,
  RouteDetail,
  RouteSummary,
  SavedItem,
  VehicleObservation,
} from '@/types/transit';
import { getCategoryLabel, t } from '@/utils/i18n';
import { computeTripProgress } from '@/utils/roadMatch';
import { RouteExplorer } from './RouteExplorer';
import { EmptyState } from './StateViews';

interface TransitExplorerPageProps {
  language: Language;
  vehicles: VehicleObservation[];
  savedItems: SavedItem[];
  selectedBus: VehicleObservation | null;
  busRoute: RouteDetail | null;
  delayPrediction: DelayPrediction | null;
  preselectedRoute: RouteDetail | null;
  isFollowing: boolean;
  isSaved: boolean;
  usingCachedSnapshot?: boolean;
  onToggleFollow: () => void;
  onToggleSaveBus: (bus: VehicleObservation) => void;
  onToggleSaveRoute: (route: RouteSummary) => void;
  onShowRouteOnRadar: (detail: RouteDetail) => void;
  onTrackOnRadar: () => void;
  onSelectBusById: (vehicleId: string) => void;
  onClearPreselectedRoute: () => void;
  onBackToRadar: () => void;
}

function formatGpsClock(iso: string | null, unknown: string): string {
  if (!iso) return unknown;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return unknown;
  const ageSec = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000));
  const ageText = ageSec < 60 ? `${ageSec}s ago` : `${Math.round(ageSec / 60)}m ago`;
  return `${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} (${ageText})`;
}

function formatGtfsClock(raw: string | null | undefined, unknown: string): string {
  if (!raw) return unknown;
  const parts = raw.split(':');
  if (parts.length < 2) return raw;
  const hour = Number(parts[0]);
  const min = parts[1];
  if (!Number.isFinite(hour)) return raw;
  if (hour >= 24) {
    return `${String(hour % 24).padStart(2, '0')}:${min} (+1d)`;
  }
  return `${String(hour).padStart(2, '0')}:${min}`;
}

/**
 * Dedicated Transit Explorer page:
 * Shows selected vehicle telemetry, scheduled vs estimated arrivals separately,
 * and an ordered vertical stop timeline (completed / current / upcoming when supported)
 * alongside full GTFS route browsing.
 */
export function TransitExplorerPage({
  language,
  vehicles,
  savedItems,
  selectedBus,
  busRoute,
  delayPrediction,
  preselectedRoute,
  isFollowing,
  isSaved,
  usingCachedSnapshot = false,
  onToggleFollow,
  onToggleSaveBus,
  onToggleSaveRoute,
  onShowRouteOnRadar,
  onTrackOnRadar,
  onSelectBusById,
  onClearPreselectedRoute,
  onBackToRadar,
}: TransitExplorerPageProps) {
  const unknown = t(language, 'unknownValue');

  const siblingVehicles = selectedBus?.routeId
    ? vehicles.filter(
        (v) => v.routeId === selectedBus.routeId && v.vehicleId !== selectedBus.vehicleId,
      )
    : [];

  const stops = busRoute?.stops ?? [];
  const { currentIndex, progressPct } = selectedBus
    ? computeTripProgress(stops, selectedBus.currentStopSequence, selectedBus.upcomingStopId)
    : { currentIndex: -1, progressPct: 0 };

  const remainingStops =
    currentIndex >= 0 && stops.length > 0 ? Math.max(0, stops.length - 1 - currentIndex) : null;

  return (
    <div className="h-full flex-1 overflow-y-auto bg-bv-bg p-4 pb-24 lg:p-6">
      <div className="mx-auto max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left / Primary Column: Selected Bus Telemetry & Vertical Stop Timeline */}
        <section aria-label="Selected bus transit explorer" className="lg:col-span-7 space-y-4">
          {selectedBus ? (
            <>
              <div className="rounded-xl border border-bv-border bg-bv-surface p-4 sm:p-5 shadow-sm space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {(selectedBus.serviceNumber || busRoute?.route.shortName) && (
                        <span className="rounded bg-[#071827] px-2 py-0.5 text-xs font-bold text-white">
                          {selectedBus.serviceNumber || busRoute?.route.shortName}
                        </span>
                      )}
                      <h1 className="text-lg font-bold text-bv-text">
                        {selectedBus.registrationNumber ?? selectedBus.depot ?? unknown}
                      </h1>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          selectedBus.freshness === 'fresh'
                            ? 'border-emerald-200 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 text-[#16A34A] dark:text-emerald-300'
                            : selectedBus.freshness === 'stale'
                              ? 'border-amber-200 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              : 'border-red-200 dark:border-red-500/40 bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300'
                        }`}
                      >
                        {selectedBus.freshness === 'fresh' && !usingCachedSnapshot
                          ? t(language, 'freshLabel')
                          : selectedBus.latitude !== null && selectedBus.longitude !== null
                            ? t(language, 'lastKnownLocationTag')
                            : t(language, 'unavailableLabel')}
                      </span>
                    </div>

                    <p className="mt-1.5 text-sm font-semibold text-bv-text">
                      {selectedBus.routeOrigin && selectedBus.routeDestination
                        ? `${selectedBus.routeOrigin} → ${selectedBus.routeDestination}`
                        : busRoute?.route.originStop && busRoute?.route.destinationStop
                          ? `${busRoute.route.originStop} → ${busRoute.route.destinationStop}`
                          : busRoute?.route.longName || unknown}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={selectedBus.latitude === null || selectedBus.longitude === null}
                      onClick={() => {
                        onToggleFollow();
                        onTrackOnRadar();
                      }}
                      className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors disabled:opacity-45 ${
                        isFollowing
                          ? 'bg-[#F97316] text-white'
                          : 'bg-[#0045EE] text-white hover:bg-[#0039CC]'
                      }`}
                    >
                      <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isFollowing ? t(language, 'followingBus') : t(language, 'followBus')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={onBackToRadar}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-bv-border bg-bv-bg px-3 text-xs font-semibold text-bv-text hover:border-[#0645E8]"
                    >
                      <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t(language, 'navRadar')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleSaveBus(selectedBus)}
                      aria-pressed={isSaved}
                      aria-label="Save bus"
                      className={`flex h-9 w-9 items-center justify-center rounded-lg border ${
                        isSaved
                          ? 'border-[#F97316] bg-orange-50 dark:bg-orange-500/15 text-[#F97316]'
                          : 'border-bv-border bg-bv-bg text-bv-muted hover:text-bv-text'
                      }`}
                    >
                      <Bookmark className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Telemetry Grid */}
                <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 border-t border-bv-border pt-3 text-xs">
                  <TelemetryBox
                    label={t(language, 'fieldCategory')}
                    value={
                      selectedBus.busCategory === 'unclassified'
                        ? unknown
                        : getCategoryLabel(language, selectedBus.busCategory)
                    }
                  />
                  <TelemetryBox
                    label={t(language, 'fieldSpeed')}
                    value={selectedBus.speedKmh !== null ? `${selectedBus.speedKmh.toFixed(1)} km/h` : unknown}
                    icon={<Gauge className="h-3.5 w-3.5 text-[#0645E8] dark:text-[#00B8CF]" />}
                  />
                  <TelemetryBox
                    label={t(language, 'fieldLastUpdate')}
                    value={formatGpsClock(selectedBus.observedAt, unknown)}
                    icon={<Clock className="h-3.5 w-3.5 text-bv-muted" />}
                  />
                  <TelemetryBox
                    label={t(language, 'fieldNextStop')}
                    value={selectedBus.upcomingStopName ?? unknown}
                    icon={<Navigation className="h-3.5 w-3.5 text-[#0645E8] dark:text-[#00B8CF]" />}
                  />
                  <TelemetryBox
                    label={t(language, 'scheduledArrivalField')}
                    value={formatGtfsClock(selectedBus.scheduledArrivalAt, unknown)}
                  />
                  <TelemetryBox
                    label={t(language, 'estimatedLabel')}
                    value={
                      selectedBus.upcomingEtaAt
                        ? new Date(selectedBus.upcomingEtaAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : unknown
                    }
                  />
                </dl>

                {/* Remaining Journey Info (Only when supported by data) */}
                {stops.length > 0 && currentIndex >= 0 && (
                  <div className="rounded-lg border border-bv-border bg-bv-bg p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-bv-text">
                        {t(language, 'tripProgressTitle')}
                      </span>
                      <span className="font-bold text-[#0645E8] dark:text-[#00B8CF]">
                        {progressPct}%
                        {remainingStops !== null
                          ? ` · ${remainingStops} ${
                              language === 'en' && remainingStops === 1
                                ? 'stop left'
                                : `${t(language, 'stopsShortLabel')} left`
                            }`
                          : ''}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-bv-border">
                      <div
                        className="h-full rounded-full bg-[#0645E8] dark:bg-[#00B8CF]"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Gated AI Delay Prediction */}
                {delayPrediction && (
                  <div className="rounded-lg border border-bv-border bg-bv-bg p-3 text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-bv-text">
                        <Sparkles className="h-3.5 w-3.5 text-[#0645E8] dark:text-[#00B8CF]" aria-hidden="true" />
                        {t(language, 'mlDelayTitle')}
                      </span>
                      <span className="rounded-full border border-bv-border bg-bv-surface px-2 py-0.5 text-[10px] font-semibold text-[#0645E8] dark:text-[#00B8CF]">
                        {t(language, 'mlPredictionTag')}
                      </span>
                    </div>
                    {delayPrediction.available && delayPrediction.predictedDelayMinutes !== null ? (
                      <p className="font-bold text-bv-text">
                        {delayPrediction.predictedDelayMinutes >= 0 ? '+' : ''}
                        {delayPrediction.predictedDelayMinutes.toFixed(1)} {t(language, 'mlDelayLate')}
                        {delayPrediction.topFactors.length > 0 && (
                          <span className="ml-2 font-normal text-bv-muted">
                            ({delayPrediction.topFactors
                              .slice(0, 3)
                              .map((f) => `${f.feature}: ${f.impactMinutes >= 0 ? '+' : ''}${f.impactMinutes.toFixed(1)}m`)
                              .join(', ')})
                          </span>
                        )}
                      </p>
                    ) : (
                      <p className="text-bv-muted">{t(language, 'mlDelayAwaiting')}</p>
                    )}
                  </div>
                )}
              </div>

              {/* Vertical Stop Timeline */}
              {stops.length > 0 && (
                <div className="rounded-xl border border-bv-border bg-bv-surface p-4 sm:p-5 shadow-sm">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-sm font-bold text-bv-text">
                      {t(language, 'tripProgressTitle')} ({stops.length} {t(language, 'stopsShortLabel')})
                    </h2>
                    <span className="text-[11px] font-medium text-bv-muted">
                      {t(language, 'officialScheduleTag')}
                    </span>
                  </div>

                  <ol className="relative ml-3 border-l-2 border-bv-border pl-5 space-y-2.5">
                    {stops.map((stop, idx) => {
                      const hasProgress = currentIndex >= 0;
                      const isCompleted = hasProgress && idx < currentIndex;
                      const isCurrent = hasProgress && idx === currentIndex;
                      const isNextEstMatch =
                        isCurrent && selectedBus.upcomingEtaAt
                          ? new Date(selectedBus.upcomingEtaAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : null;

                      return (
                        <li
                          key={`${stop.stopSequence}-${stop.stopId}`}
                          className={`relative rounded-lg border p-3 text-xs transition-colors ${
                            isCurrent
                              ? 'border-[#F97316] bg-orange-50/70 dark:bg-orange-500/15'
                              : isCompleted
                                ? 'border-bv-border bg-bv-bg opacity-75'
                                : 'border-bv-border bg-bv-surface'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`absolute -left-[29px] top-3.5 flex h-4 w-4 items-center justify-center rounded-full border-2 bg-bv-surface ${
                              isCurrent
                                ? 'border-[#F97316] text-[#F97316]'
                                : isCompleted
                                  ? 'border-[#16A34A] text-[#16A34A]'
                                  : 'border-[#0645E8] text-[#0645E8]'
                            }`}
                          >
                            {isCompleted ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : (
                              <Circle className="h-2.5 w-2.5 fill-current" />
                            )}
                          </span>

                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-bv-text">
                                  {stop.stopSequence}. {stop.stopName}
                                </span>
                                {hasProgress && (
                                  <span
                                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                      isCurrent
                                        ? 'bg-[#F97316] text-white'
                                        : isCompleted
                                          ? 'bg-emerald-100 dark:bg-emerald-500/20 text-[#16A34A] dark:text-emerald-300'
                                          : 'bg-blue-50 dark:bg-cyan-500/15 text-[#0645E8] dark:text-[#00B8CF]'
                                    }`}
                                  >
                                    {isCurrent
                                      ? t(language, 'currentStopState')
                                      : isCompleted
                                        ? t(language, 'completedStopState')
                                        : t(language, 'upcomingStopState')}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="shrink-0 text-right tabular-nums space-y-0.5">
                              <p className="font-semibold text-bv-text">
                                {formatGtfsClock(stop.arrivalTime ?? stop.departureTime, unknown)}
                              </p>
                              {isNextEstMatch && (
                                <p className="text-[10px] font-bold text-[#F97316]">
                                  Est: {isNextEstMatch}
                                </p>
                              )}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}

              {/* Other Live Buses on Same Route */}
              {siblingVehicles.length > 0 && (
                <div className="rounded-xl border border-bv-border bg-bv-surface p-4 space-y-2">
                  <p className="text-xs font-bold text-bv-text">
                    {t(language, 'alsoOnRouteTitle')} ({siblingVehicles.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {siblingVehicles.slice(0, 8).map((sib) => (
                      <button
                        key={sib.vehicleId}
                        type="button"
                        onClick={() => onSelectBusById(sib.vehicleId)}
                        className="inline-flex items-center gap-1 rounded-lg border border-bv-border bg-bv-bg px-2.5 py-1.5 text-[11px] font-semibold text-[#0645E8] dark:text-[#00B8CF] hover:border-[#0645E8]"
                      >
                        <Radio className="h-3 w-3" aria-hidden="true" />
                        <span>
                          {sib.registrationNumber ?? sib.depot ?? t(language, 'apsrtcBusLabel')}
                          {sib.speedKmh !== null ? ` · ${sib.speedKmh.toFixed(0)} km/h` : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3">
              <EmptyState
                title={t(language, 'noBusSelectedExplorerTitle')}
                body={t(language, 'noBusSelectedExplorerBody')}
                icon={<Bus className="h-5 w-5" aria-hidden="true" />}
              />
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={onBackToRadar}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#0645E8] px-4 text-xs font-semibold text-white hover:opacity-95"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>{t(language, 'navRadar')}</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Right Column: Full GTFS Route Explorer */}
        <aside aria-label={t(language, 'routesEmptyTitle')} className="lg:col-span-5">
          <RouteExplorer
            language={language}
            vehicles={vehicles}
            savedItems={savedItems}
            preselectedRoute={preselectedRoute}
            onToggleSaveRoute={onToggleSaveRoute}
            onShowRouteOnMap={onShowRouteOnRadar}
            onClearPreselected={onClearPreselectedRoute}
          />
        </aside>
      </div>
    </div>
  );
}

function TelemetryBox({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-bv-border bg-bv-bg p-2.5">
      <dt className="flex items-center gap-1 text-[11px] text-bv-muted">
        {icon}
        <span className="truncate">{label}</span>
      </dt>
      <dd className="mt-1 truncate font-semibold text-bv-text">{value}</dd>
    </div>
  );
}
