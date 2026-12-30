import {
  Bookmark,
  Box,
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
  Gauge,
  Route,
  Sparkles,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { BusPhoto } from '@/components/BusPhoto';
import type { DelayPrediction, Language, RouteDetail, VehicleObservation } from '@/types/transit';
import { computeVerifiedArrivalCountdown } from '@/utils/arrivalCountdown';
import { getBusAmenities, getBusBadgeColor, getBusCategory, normalizeBusType } from '@/utils/busCategories';
import { t } from '@/utils/i18n';
import { computeTripProgress } from '@/utils/roadMatch';

interface SelectedBusCardProps {
  language: Language;
  bus: VehicleObservation;
  busRoute: RouteDetail | null;
  delayPrediction: DelayPrediction | null;
  isFollowing: boolean;
  isSaved: boolean;
  isInterpolated?: boolean;
  isRoadMatched?: boolean;
  usingCachedSnapshot?: boolean;
  onToggleFollow: () => void;
  onToggleSave: (bus: VehicleObservation) => void;
  onViewTransitExplorer?: () => void;
  onOpen3DCoach: () => void;
  onClose: () => void;
}

function formatGpsTime(iso: string | null, unknown: string): string {
  if (!iso) return unknown;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return unknown;
  const ageSec = Math.max(0, Math.round((Date.now() - parsed.getTime()) / 1000));
  const ageText = ageSec < 60 ? `${ageSec}s ago` : `${Math.round(ageSec / 60)}m ago`;
  return `${parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · ${ageText}`;
}

/**
 * Compact floating Selected Bus card anchored on the map with Follow Bus, Transit Explorer link, and Close.
 */
export function SelectedBusCard({
  language,
  bus,
  busRoute,
  delayPrediction,
  isFollowing,
  isSaved,
  isInterpolated = false,
  isRoadMatched = false,
  usingCachedSnapshot = false,
  onToggleFollow,
  onToggleSave,
  onViewTransitExplorer,
  onOpen3DCoach,
  onClose,
}: SelectedBusCardProps) {
  const [expanded, setExpanded] = useState(false);
  const unknown = t(language, 'unknownValue');

  const routeOriginDest =
    bus.routeOrigin && bus.routeDestination
      ? `${bus.routeOrigin} → ${bus.routeDestination}`
      : busRoute?.route.originStop && busRoute?.route.destinationStop
        ? `${busRoute.route.originStop} → ${busRoute.route.destinationStop}`
        : busRoute?.route.longName || unknown;

  const speedText = bus.speedKmh !== null ? `${bus.speedKmh.toFixed(1)} km/h` : unknown;
  const normCategory = normalizeBusType(bus.rawServiceType ?? bus.busCategory, {
    electric: bus.busCategory === 'electric',
  });
  const categoryText =
    normCategory === 'unclassified'
      ? t(language, 'apsrtcBusLabel')
      : getBusCategory(normCategory, language);
  const badgeStyle = getBusBadgeColor(normCategory);
  const amenities = getBusAmenities(normCategory, bus.ac, bus.seatsTotal, language);
  const lastUpdateText = formatGpsTime(bus.observedAt, unknown);

  const isOutdatedLocation =
    bus.latitude !== null &&
    bus.longitude !== null &&
    (bus.freshness !== 'fresh' || usingCachedSnapshot);

  const freshnessBadge =
    bus.freshness === 'fresh' && !usingCachedSnapshot
      ? { label: t(language, 'freshLabel'), cls: 'bg-emerald-50 dark:bg-emerald-500/15 text-[#16A34A] dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/40' }
      : isOutdatedLocation
        ? { label: t(language, 'lastKnownLocationTag'), cls: 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/40' }
        : { label: t(language, 'unavailableLabel'), cls: 'bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 border-red-200 dark:border-red-500/40' };

  const stops = busRoute?.stops ?? [];
  const { currentIndex, progressPct } = computeTripProgress(
    stops,
    bus.currentStopSequence,
    bus.upcomingStopId,
  );
  const nextStopObj =
    currentIndex >= 0 ? stops[currentIndex] : stops.find((s) => s.stopId === bus.upcomingStopId) ?? null;
  const arrivalCountdown = computeVerifiedArrivalCountdown(
    bus,
    busRoute,
    nextStopObj,
    usingCachedSnapshot,
    language,
  );

  const serviceShort =
    bus.serviceNumber ||
    busRoute?.route.shortName ||
    (categoryText !== unknown ? categoryText : t(language, 'apsrtcBusLabel'));

  return (
    <section
      aria-label={t(language, 'selectedBusTitle')}
      className="w-full max-w-[390px] rounded-[16px] border border-bv-border bg-bv-surface p-3.5 shadow-lg text-bv-text"
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <BusPhoto
            category={normCategory}
            rawServiceType={bus.rawServiceType}
            language={language}
            className="h-14 w-14 shrink-0 rounded-[10px]"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex max-w-[120px] truncate items-center rounded bg-[#F97316] px-1.5 py-0.5 text-[11px] font-bold text-white">
                {serviceShort}
              </span>
              <span
                className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${badgeStyle.bg} ${badgeStyle.text} ${badgeStyle.border}`}
              >
                {categoryText}
              </span>
              {amenities.acLabel && (
                <span className="rounded border border-bv-border bg-bv-bg px-1.5 py-0.5 text-[10px] font-semibold text-bv-muted">
                  {amenities.acLabel}
                </span>
              )}
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${freshnessBadge.cls}`}
              >
                {freshnessBadge.label}
              </span>
            </div>
            <p className="mt-1 truncate text-xs font-bold text-bv-text">
              {bus.registrationNumber ?? bus.depot ?? unknown}
            </p>
            <p className="truncate text-xs font-medium text-bv-muted" title={routeOriginDest}>
              {routeOriginDest}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={t(language, 'closeModal')}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-bv-border text-bv-muted hover:bg-bv-bg hover:text-bv-text"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <dl className="mt-2.5 grid grid-cols-2 gap-2 border-t border-bv-border pt-2.5 text-xs">
        <div>
          <dt className="text-[11px] text-bv-muted">{t(language, 'fieldCategory')}</dt>
          <dd className="truncate font-semibold text-bv-text">{categoryText}</dd>
        </div>
        <div>
          <dt className="flex items-center gap-1 text-[11px] text-bv-muted">
            <Gauge className="h-3 w-3 text-[#B83208] dark:text-[#F4A261]" aria-hidden="true" />
            <span>{t(language, 'fieldSpeed')}</span>
          </dt>
          <dd className="truncate font-semibold text-bv-text">{speedText}</dd>
        </div>
        <div className="col-span-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <dt className="flex items-center gap-1 text-[11px] text-bv-muted">
              <Clock className="h-3 w-3 text-bv-muted" aria-hidden="true" />
              <span>{t(language, 'fieldLastUpdate')}</span>
            </dt>
            <dd className="truncate font-medium text-bv-text">{lastUpdateText}</dd>
          </div>
          <span className="shrink-0 rounded border border-bv-border bg-bv-bg px-1.5 py-0.5 text-[10px] font-medium text-bv-muted">
            {isOutdatedLocation
              ? t(language, 'lastKnownLocationTag')
              : isInterpolated
                ? t(language, 'interpolatedRouteTag')
                : isRoadMatched
                  ? `${t(language, 'gpsReportedTag')} · ${t(language, 'roadMatchedTag')}`
                  : t(language, 'gpsReportedTag')}
          </span>
        </div>
      </dl>

      {expanded && (
        <div className="mt-2.5 space-y-2 border-t border-bv-border pt-2.5 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <p className="text-[11px] text-bv-muted">{t(language, 'fieldNextStop')}</p>
              <p className="truncate font-semibold text-bv-text">
                {bus.upcomingStopName ?? nextStopObj?.stopName ?? unknown}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-bv-muted">{t(language, 'fieldEta')}</p>
              <p className="truncate font-semibold text-[#15803D]">
                {arrivalCountdown.primaryText}
              </p>
              {arrivalCountdown.secondaryText && (
                <p className="truncate text-[10px] text-bv-muted">
                  {arrivalCountdown.secondaryText}
                </p>
              )}
            </div>
          </div>

          {stops.length > 0 && currentIndex >= 0 && (
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px]">
                <span className="font-medium text-bv-muted">{t(language, 'tripProgressTitle')}</span>
                <span className="font-bold text-[#0645E8] dark:text-[#00B8CF]">{progressPct}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-bv-border">
                <div
                  className="h-full rounded-full bg-[#0645E8] dark:bg-[#00B8CF]"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {delayPrediction?.available && delayPrediction.predictedDelayMinutes !== null && (
            <div className="flex items-center justify-between rounded-lg border border-bv-border bg-bv-bg px-2.5 py-1.5 text-[11px]">
              <span className="inline-flex items-center gap-1 font-semibold text-[#0645E8] dark:text-[#00B8CF]">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                {t(language, 'mlDelayTitle')}
              </span>
              <span className="font-bold text-bv-text">
                {delayPrediction.predictedDelayMinutes >= 0 ? '+' : ''}
                {delayPrediction.predictedDelayMinutes.toFixed(1)} min
              </span>
            </div>
          )}

          <div className="flex items-center gap-2 pt-0.5">
            {onViewTransitExplorer && (bus.tripId || bus.routeId) && (
              <button
                type="button"
                onClick={onViewTransitExplorer}
                className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-bv-border bg-bv-bg px-2 py-1.5 text-[11px] font-semibold text-bv-text hover:border-[#0645E8] hover:text-[#0645E8]"
              >
                <Route className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t(language, 'viewDetailsBtn')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpen3DCoach}
              className="flex items-center justify-center gap-1 rounded-lg border border-bv-border bg-bv-bg px-2.5 py-1.5 text-[11px] font-semibold text-bv-text hover:border-[#0645E8] hover:text-[#0645E8]"
            >
              <Box className="h-3.5 w-3.5" aria-hidden="true" />
              <span>3D Coach</span>
            </button>
          </div>
        </div>
      )}

      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          disabled={bus.latitude === null || bus.longitude === null}
          onClick={onToggleFollow}
          aria-pressed={isFollowing}
          className={`flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-45 ${
            isFollowing
              ? 'bg-[#F97316] text-white'
              : 'bg-[#0645E8] text-white hover:opacity-95'
          }`}
        >
          <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isFollowing ? t(language, 'followingBus') : t(language, 'followBus')}</span>
        </button>

        <button
          type="button"
          onClick={() => onToggleSave(bus)}
          aria-pressed={isSaved}
          aria-label={isSaved ? t(language, 'removeSaved') : 'Save bus'}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
            isSaved
              ? 'border-[#F97316] bg-orange-50 dark:bg-orange-500/15 text-[#F97316]'
              : 'border-bv-border bg-bv-surface text-bv-muted hover:text-bv-text'
          }`}
        >
          <Bookmark className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-label={expanded ? 'Hide details' : 'More details'}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-bv-border bg-bv-surface text-bv-muted hover:text-bv-text"
        >
          {expanded ? (
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>
    </section>
  );
}
