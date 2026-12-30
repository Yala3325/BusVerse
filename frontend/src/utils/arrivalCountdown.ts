import type { Language, OrderedStop, RouteDetail, VehicleObservation } from '@/types/transit';
import { computeRouteArcLengths, computeTripProgress, matchPointToRoute } from '@/utils/roadMatch';

export type ArrivalBadgeKind =
  | 'arriving_soon'
  | 'estimated_arrival'
  | 'at_stop'
  | 'delayed'
  | 'departed'
  | 'scheduled'
  | 'eta_unavailable';

export interface ArrivalCountdownInfo {
  kind: ArrivalBadgeKind;
  isLiveSupported: boolean;
  isEstimated: boolean;
  countdownMinutes: number | null;
  expectedTimeLabel: string | null;
  scheduledTimeLabel: string | null;
  delayMinutes: number | null;
  gpsAgeLabel: string | null;
  primaryText: string;
  secondaryText: string | null;
}

function formatClockTime(dateMs: number, language: Language): string {
  return new Intl.DateTimeFormat(language === 'te' ? 'te-IN' : 'en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(dateMs));
}

function formatGtfsScheduleClock(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const parts = raw.split(':');
  if (parts.length < 2) return raw;
  const h = Number(parts[0]);
  const m = parts[1];
  if (!Number.isFinite(h)) return raw;
  const hh = String(h % 24).padStart(2, '0');
  return h >= 24 ? `${hh}:${m} (+1d)` : `${hh}:${m}`;
}

export function formatGpsAgeLabel(
  observedAt: string | null | undefined,
  language: Language,
  nowMs = Date.now(),
): string | null {
  if (!observedAt) return null;
  const ms = Date.parse(observedAt);
  if (!Number.isFinite(ms)) return null;
  const ageSec = Math.max(0, Math.round((nowMs - ms) / 1000));
  if (ageSec < 60) {
    return language === 'te'
      ? `చివరి GPS ${ageSec} సెకన్ల క్రితం`
      : `Last GPS update ${ageSec} sec ago`;
  }
  const mins = Math.round(ageSec / 60);
  if (mins < 60) {
    return language === 'te'
      ? `చివరి GPS ${mins} నిమి క్రితం`
      : `Last GPS update ${mins} min ago`;
  }
  return language === 'te'
    ? `చివరి GPS ${Math.round(mins / 60)} గం క్రితం`
    : `Last GPS update ${Math.round(mins / 60)} hr ago`;
}

/**
 * Computes an honest arrival countdown using verified provider ETAs / trip updates and
 * route-geometry progress (never raw straight-line distance × instantaneous speed alone).
 * Stops presenting an estimate as live when supporting GPS becomes stale or cached.
 */
export function computeVerifiedArrivalCountdown(
  bus: VehicleObservation | null | undefined,
  routeDetail: RouteDetail | null | undefined,
  targetStop: OrderedStop | null | undefined = null,
  usingCachedSnapshot = false,
  language: Language = 'en',
  nowMs = Date.now(),
): ArrivalCountdownInfo {
  const gpsAgeLabel = formatGpsAgeLabel(bus?.observedAt, language, nowMs);
  const stops = routeDetail?.stops ?? [];
  const hasFreshLiveGps = Boolean(
    bus &&
      !usingCachedSnapshot &&
      bus.freshness === 'fresh' &&
      bus.latitude !== null &&
      bus.longitude !== null,
  );

  const scheduledRaw =
    targetStop?.arrivalTime ??
    targetStop?.departureTime ??
    bus?.scheduledArrivalAt ??
    null;
  const scheduledTimeLabel = formatGtfsScheduleClock(scheduledRaw);

  if (!bus) {
    return {
      kind: scheduledTimeLabel ? 'scheduled' : 'eta_unavailable',
      isLiveSupported: false,
      isEstimated: false,
      countdownMinutes: null,
      expectedTimeLabel: null,
      scheduledTimeLabel,
      delayMinutes: null,
      gpsAgeLabel: null,
      primaryText: scheduledTimeLabel
        ? language === 'te'
          ? `షెడ్యూల్ సమయం ${scheduledTimeLabel}`
          : `Scheduled at ${scheduledTimeLabel}`
        : language === 'te'
          ? 'అంచనా సమయం అందుబాటులో లేదు'
          : 'ETA unavailable',
      secondaryText: null,
    };
  }

  const delayMinutes =
    typeof bus.upcomingStopDelaySec === 'number' && Number.isFinite(bus.upcomingStopDelaySec)
      ? Math.round(bus.upcomingStopDelaySec / 60)
      : null;

  // Check if bus already passed the target stop along route order
  if (stops.length > 0 && targetStop) {
    const progress = computeTripProgress(stops, bus.currentStopSequence, bus.upcomingStopId);
    const targetIdx = stops.findIndex(
      (s) =>
        s.stopId === targetStop.stopId ||
        s.stopSequence === targetStop.stopSequence,
    );
    if (progress.currentIndex >= 0 && targetIdx >= 0) {
      if (progress.currentIndex > targetIdx) {
        return {
          kind: 'departed',
          isLiveSupported: hasFreshLiveGps,
          isEstimated: false,
          countdownMinutes: null,
          expectedTimeLabel: null,
          scheduledTimeLabel,
          delayMinutes,
          gpsAgeLabel,
          primaryText: language === 'te' ? 'బయలుదేరింది' : 'Departed',
          secondaryText: scheduledTimeLabel
            ? `${language === 'te' ? 'షెడ్యూల్' : 'Scheduled'}: ${scheduledTimeLabel}`
            : null,
        };
      }
      if (
        progress.currentIndex === targetIdx &&
        bus.currentStatus === 'STOPPED_AT' &&
        hasFreshLiveGps
      ) {
        return {
          kind: 'at_stop',
          isLiveSupported: true,
          isEstimated: true,
          countdownMinutes: 0,
          expectedTimeLabel: formatClockTime(nowMs, language),
          scheduledTimeLabel,
          delayMinutes,
          gpsAgeLabel,
          primaryText: language === 'te' ? 'స్టాప్ వద్ద ఉంది' : 'At stop',
          secondaryText: gpsAgeLabel,
        };
      }
    }
  }

  // Stop presenting countdown as live if supporting GPS is stale/cached/unavailable
  if (!hasFreshLiveGps) {
    return {
      kind: scheduledTimeLabel ? 'scheduled' : 'eta_unavailable',
      isLiveSupported: false,
      isEstimated: false,
      countdownMinutes: null,
      expectedTimeLabel: null,
      scheduledTimeLabel,
      delayMinutes,
      gpsAgeLabel,
      primaryText: scheduledTimeLabel
        ? language === 'te'
          ? `షెడ్యూల్ సమయం ${scheduledTimeLabel}`
          : `Scheduled ${scheduledTimeLabel}`
        : language === 'te'
          ? 'అంచనా రాక సమయం అందుబాటులో లేదు'
          : 'ETA unavailable',
      secondaryText:
        language === 'te' ? 'తాజా GPS లేదు — చివరి స్థానం' : 'Last known location (live ETA paused)',
    };
  }

  // 1. Prefer authoritative TripUpdate provider ETA when targeting upcoming stop or no specific stop passed
  if (bus.upcomingEtaAt && (!targetStop || targetStop.stopId === bus.upcomingStopId)) {
    const etaMs = Date.parse(bus.upcomingEtaAt);
    if (Number.isFinite(etaMs)) {
      const diffMin = Math.round((etaMs - nowMs) / 60000);
      if (diffMin >= -1 && diffMin <= 360) {
        const clampedMin = Math.max(0, diffMin);
        const expectedTimeLabel = formatClockTime(etaMs, language);
        const isDelayed = delayMinutes !== null && delayMinutes >= 5;
        const kind: ArrivalBadgeKind =
          clampedMin <= 2 ? 'arriving_soon' : isDelayed ? 'delayed' : 'estimated_arrival';

        const primaryText =
          clampedMin <= 2
            ? language === 'te'
              ? 'త్వరలో వస్తోంది'
              : 'Arriving soon'
            : isDelayed
              ? language === 'te'
                ? `${clampedMin} నిమిషాల్లో రాక (${delayMinutes} నిమి ఆలస్యం)`
                : `Delayed · Arriving in ${clampedMin} min`
              : language === 'te'
                ? `${clampedMin} నిమిషాల్లో వస్తుంది`
                : `Arriving in ${clampedMin} min`;

        const secondaryText =
          language === 'te'
            ? `అంచనా సమయం ${expectedTimeLabel}`
            : `Expected at ${expectedTimeLabel}${
                scheduledTimeLabel ? ` · Scheduled ${scheduledTimeLabel}` : ''
              }`;

        return {
          kind,
          isLiveSupported: true,
          isEstimated: true,
          countdownMinutes: clampedMin,
          expectedTimeLabel,
          scheduledTimeLabel,
          delayMinutes,
          gpsAgeLabel,
          primaryText,
          secondaryText,
        };
      }
    }
  }

  // 2. Fallback: route-geometry remaining distance + conservative corridor speed + intermediate stop dwell
  if (
    routeDetail &&
    routeDetail.geometry.length >= 2 &&
    bus.latitude !== null &&
    bus.longitude !== null
  ) {
    const target = targetStop ?? stops[stops.length - 1] ?? null;
    if (target) {
      const arc = computeRouteArcLengths(routeDetail.geometry);
      const busMatch = matchPointToRoute(bus.longitude, bus.latitude, routeDetail.geometry, arc);
      const stopMatch = matchPointToRoute(
        target.longitude,
        target.latitude,
        routeDetail.geometry,
        arc,
      );
      if (
        busMatch.matched &&
        stopMatch.matched &&
        typeof busMatch.arcLengthMeters === 'number' &&
        typeof stopMatch.arcLengthMeters === 'number' &&
        stopMatch.arcLengthMeters > busMatch.arcLengthMeters
      ) {
        const remainingMeters = stopMatch.arcLengthMeters - busMatch.arcLengthMeters;
        // Count remaining intermediate stops along sequence (each adds ~45s stop dwell)
        const curSeq = bus.currentStopSequence ?? 0;
        const intermediateStops = stops.filter(
          (s) => s.stopSequence > curSeq && s.stopSequence < target.stopSequence,
        ).length;

        const corridorKmh =
          bus.speedKmh !== null && bus.speedKmh >= 12 ? Math.min(62, bus.speedKmh * 0.85) : 34;
        const travelSec = remainingMeters / (corridorKmh / 3.6) + intermediateStops * 45;
        const etaMins = Math.max(1, Math.round(travelSec / 60));
        if (etaMins <= 480) {
          const expectedMs = nowMs + etaMins * 60_000;
          const expectedTimeLabel = formatClockTime(expectedMs, language);
          const kind: ArrivalBadgeKind =
            etaMins <= 2 ? 'arriving_soon' : 'estimated_arrival';

          return {
            kind,
            isLiveSupported: true,
            isEstimated: true,
            countdownMinutes: etaMins,
            expectedTimeLabel,
            scheduledTimeLabel,
            delayMinutes,
            gpsAgeLabel,
            primaryText:
              etaMins <= 2
                ? language === 'te'
                  ? 'త్వరలో వస్తోంది'
                  : 'Arriving soon'
                : language === 'te'
                  ? `${etaMins} నిమిషాల్లో అంచనా రాక`
                  : `Arriving in ${etaMins} min`,
            secondaryText:
              language === 'te'
                ? `అంచనా సమయం ${expectedTimeLabel} (${Math.round(remainingMeters / 1000)} కి.మీ మిగిలింది)`
                : `Expected at ${expectedTimeLabel} (~${Math.round(remainingMeters / 1000)} km left)`,
          };
        }
      }
    }
  }

  return {
    kind: scheduledTimeLabel ? 'scheduled' : 'eta_unavailable',
    isLiveSupported: hasFreshLiveGps,
    isEstimated: false,
    countdownMinutes: null,
    expectedTimeLabel: null,
    scheduledTimeLabel,
    delayMinutes,
    gpsAgeLabel,
    primaryText: scheduledTimeLabel
      ? language === 'te'
        ? `షెడ్యూల్ సమయం ${scheduledTimeLabel}`
        : `Scheduled ${scheduledTimeLabel}`
      : language === 'te'
        ? 'అంచనా రాక సమయం అందుబాటులో లేదు'
        : 'ETA unavailable',
    secondaryText: gpsAgeLabel,
  };
}
