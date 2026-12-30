import type { GpsFreshness, VehicleObservation } from '@/types/transit';
import { haversineMeters } from '@/utils/roadMatch';

export const DEFAULT_FRESH_THRESHOLD_SEC = 180;
export const DEFAULT_DELAYED_THRESHOLD_SEC = 600;
export const DEFAULT_MOVING_SPEED_THRESHOLD_KMH = 3;
export const MIN_DISPLACEMENT_METERS = 15;
export const MIN_CONSECUTIVE_DT_SEC = 10;
export const MIN_STATIONARY_WINDOW_SEC = 45;
export const MAX_PLAUSIBLE_CALC_SPEED_KMH = 130;

export type NormalizedGPSStatus = 'fresh' | 'delayed' | 'unavailable';
export type VehicleMotionStatus =
  | 'moving'
  | 'stationary'
  | 'unknown'
  | 'delayed'
  | 'unavailable';

export interface PreviousVehicleSample {
  latitude: number;
  longitude: number;
  gpsTimestampMs: number;
  reportedSpeedKmh: number | null;
  motionStatus: VehicleMotionStatus;
}

export interface NormalizedVehicleRecord extends VehicleObservation {
  registrationNumber: string | null;
  serviceNumber: string | null;
  tripId: string | null;
  routeId: string | null;
  source: string | null;
  destination: string | null;
  category: VehicleObservation['busCategory'];
  speedKmh: number | null;
  heading: number | null;
  gpsTimestamp: string | null;
  gpsTimestampMs: number | null;
  gpsAgeSeconds: number | null;
  gpsStatus: NormalizedGPSStatus;
  motionStatus: VehicleMotionStatus;
  calculatedSpeedKmh: number | null;
  previousLatitude: number | null;
  previousLongitude: number | null;
  previousGpsTimestamp: string | null;
}

export interface LiveStatistics {
  totalUniqueVehicles: number;
  totalEvaluatedVehicles: number;
  freshGPS: number;
  delayedGPS: number;
  unavailableGPS: number;
  movingVehicles: number;
  stationaryVehicles: number;
  unknownMotion: number;
  lastFeedUpdate: string | null;
  lastSuccessfulFetch: string | null;
}

export interface StatsOptions {
  nowMs?: number;
  freshThresholdSec?: number;
  delayedThresholdSec?: number;
  speedThresholdKmh?: number;
  previousSamples?: ReadonlyMap<string, PreviousVehicleSample>;
  lastFeedUpdate?: string | null;
  lastSuccessfulFetch?: string | null;
}

/**
 * Parses Unix seconds, Unix milliseconds, or ISO-8601 strings into epoch milliseconds.
 * Never defaults to browser Date.now() when missing or malformed.
 */
export function parseGpsTimestampMs(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return raw > 1e12 ? raw : raw * 1000;
  }
  const clean = String(raw).trim();
  if (!clean) return null;
  const num = Number(clean);
  if (Number.isFinite(num) && num > 0) {
    return num > 1e12 ? num : num * 1000;
  }
  const parsed = Date.parse(clean);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Computes individual vehicle GPS age in seconds against `nowMs`.
 * Returns null if timestamp is missing, invalid, or implausibly > 120s in the future.
 */
export function calculateGPSAge(
  timestampRaw: string | number | null | undefined,
  nowMs = Date.now(),
): number | null {
  const tsMs = parseGpsTimestampMs(timestampRaw);
  if (tsMs === null) return null;
  const ageSec = (nowMs - tsMs) / 1000;
  if (ageSec < -120) return null;
  return Math.max(0, Math.round(ageSec));
}

export function isValidGpsCoordinate(lat: unknown, lon: unknown): boolean {
  if (typeof lat !== 'number' || typeof lon !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (lat === 0 && lon === 0) return false;
  return lat >= 8.0 && lat <= 25.0 && lon >= 73.0 && lon <= 89.0;
}

/**
 * Maps individual GPS age & coordinate validity to normalized 3-state GPS status.
 */
export function getVehicleGPSStatus(
  ageSeconds: number | null,
  hasValidCoords: boolean,
  freshThresholdSec = DEFAULT_FRESH_THRESHOLD_SEC,
  delayedThresholdSec = DEFAULT_DELAYED_THRESHOLD_SEC,
): NormalizedGPSStatus {
  if (!hasValidCoords || ageSeconds === null) return 'unavailable';
  if (ageSeconds <= freshThresholdSec) return 'fresh';
  if (ageSeconds <= delayedThresholdSec) return 'delayed';
  return 'unavailable';
}

export function toLegacyFreshness(status: NormalizedGPSStatus): GpsFreshness {
  if (status === 'fresh') return 'fresh';
  if (status === 'delayed') return 'stale';
  return 'unavailable';
}

/**
 * Normalizes speed values into km/h (handling m/s when flagged or raw numeric km/h),
 * keeping missing speed as null rather than treating missing as 0.
 */
export function normalizeSpeedKmh(
  speedRaw: number | null | undefined,
  unit: 'kmh' | 'mps' = 'kmh',
): number | null {
  if (typeof speedRaw !== 'number' || !Number.isFinite(speedRaw) || speedRaw < 0) {
    return null;
  }
  const kmh = unit === 'mps' ? speedRaw * 3.6 : speedRaw;
  if (kmh > 140) return null;
  return Math.round(kmh * 10) / 10;
}

/**
 * Computes conservative calculated speed (km/h) between consecutive GPS observations,
 * rejecting micro-jitter (<15m) and unrealistic jumps (>130 km/h).
 */
export function computeConsecutiveSpeedKmh(
  prev: Pick<PreviousVehicleSample, 'latitude' | 'longitude' | 'gpsTimestampMs'> | null | undefined,
  curLat: number | null,
  curLon: number | null,
  curTsMs: number | null,
): { calculatedSpeedKmh: number | null; displacementMeters: number; dtSeconds: number } {
  if (
    !prev ||
    curLat === null ||
    curLon === null ||
    curTsMs === null ||
    !isValidGpsCoordinate(prev.latitude, prev.longitude) ||
    !isValidGpsCoordinate(curLat, curLon)
  ) {
    return { calculatedSpeedKmh: null, displacementMeters: 0, dtSeconds: 0 };
  }

  const dtSeconds = (curTsMs - prev.gpsTimestampMs) / 1000;
  if (dtSeconds < MIN_CONSECUTIVE_DT_SEC) {
    return { calculatedSpeedKmh: null, displacementMeters: 0, dtSeconds: Math.max(0, dtSeconds) };
  }

  const displacementMeters = haversineMeters(prev.longitude, prev.latitude, curLon, curLat);
  if (displacementMeters < MIN_DISPLACEMENT_METERS) {
    return { calculatedSpeedKmh: 0, displacementMeters, dtSeconds };
  }

  const calcKmh = (displacementMeters / dtSeconds) * 3.6;
  if (!Number.isFinite(calcKmh) || calcKmh > MAX_PLAUSIBLE_CALC_SPEED_KMH) {
    return { calculatedSpeedKmh: null, displacementMeters, dtSeconds };
  }

  return {
    calculatedSpeedKmh: Math.round(calcKmh * 10) / 10,
    displacementMeters,
    dtSeconds,
  };
}

/**
 * Evidence-based movement classification for live APSRTC buses:
 * - Only fresh GPS buses enter 'moving' | 'stationary' | 'unknown'.
 * - Delayed/unavailable buses strictly keep 'delayed' | 'unavailable'.
 * - Missing speed is never treated as 0 (resolves to 'unknown' without >=45s stationary proof).
 */
export function getVehicleMotionStatus(
  gpsStatus: NormalizedGPSStatus,
  reportedSpeedKmh: number | null,
  currentStatus: string | null | undefined,
  consecutive: {
    calculatedSpeedKmh: number | null;
    displacementMeters: number;
    dtSeconds: number;
  },
  speedThresholdKmh = DEFAULT_MOVING_SPEED_THRESHOLD_KMH,
): VehicleMotionStatus {
  if (gpsStatus === 'unavailable') return 'unavailable';
  if (gpsStatus === 'delayed') return 'delayed';

  const calcKmh = consecutive.calculatedSpeedKmh;

  // Reported speed available
  if (reportedSpeedKmh !== null) {
    if (reportedSpeedKmh >= speedThresholdKmh) {
      if (currentStatus === 'STOPPED_AT' && calcKmh !== null && calcKmh < 1.5) {
        return 'stationary';
      }
      return 'moving';
    }
    // Reported speed < threshold: verify against consecutive movement before confirming stationary
    if (
      calcKmh !== null &&
      calcKmh >= speedThresholdKmh &&
      consecutive.displacementMeters >= MIN_DISPLACEMENT_METERS
    ) {
      return 'moving';
    }
    return 'stationary';
  }

  // Missing reported speed: rely solely on consecutive verified GPS movement window
  if (calcKmh !== null) {
    if (calcKmh >= speedThresholdKmh && consecutive.displacementMeters >= MIN_DISPLACEMENT_METERS) {
      return 'moving';
    }
    if (
      consecutive.dtSeconds >= MIN_STATIONARY_WINDOW_SEC &&
      consecutive.displacementMeters < MIN_DISPLACEMENT_METERS
    ) {
      return 'stationary';
    }
  }

  return 'unknown';
}

/**
 * Normalizes a VehicleObservation record with individual GPS age, status, speed, and motion state.
 */
export function normalizeVehicleData(
  raw: VehicleObservation,
  options: StatsOptions = {},
): NormalizedVehicleRecord {
  const nowMs = options.nowMs ?? Date.now();
  const freshThresholdSec = options.freshThresholdSec ?? DEFAULT_FRESH_THRESHOLD_SEC;
  const delayedThresholdSec = options.delayedThresholdSec ?? DEFAULT_DELAYED_THRESHOLD_SEC;
  const speedThresholdKmh = options.speedThresholdKmh ?? DEFAULT_MOVING_SPEED_THRESHOLD_KMH;

  const hasValidCoords = isValidGpsCoordinate(raw.latitude, raw.longitude);
  const tsMs = parseGpsTimestampMs(raw.observedAt);
  const ageSec = calculateGPSAge(tsMs, nowMs);
  const nonPassenger =
    raw.isPassengerService === false ||
    raw.scheduleRelationship === 'CANCELED' ||
    raw.vehicleStatus === 'in_depot' ||
    raw.vehicleStatus === 'no_trip';
  const gpsStatus = nonPassenger
    ? 'unavailable'
    : getVehicleGPSStatus(
        ageSec,
        hasValidCoords,
        freshThresholdSec,
        delayedThresholdSec,
      );
  const gpsIso = tsMs !== null ? new Date(tsMs).toISOString() : null;
  const reportedSpeedKmh = normalizeSpeedKmh(raw.speedKmh, 'kmh');
  const heading =
    typeof raw.bearing === 'number' && Number.isFinite(raw.bearing)
      ? ((raw.bearing % 360) + 360) % 360
      : null;

  const prev = options.previousSamples?.get(raw.vehicleId);
  const consecutive = computeConsecutiveSpeedKmh(
    prev,
    hasValidCoords ? raw.latitude : null,
    hasValidCoords ? raw.longitude : null,
    tsMs,
  );

  const motionStatus = getVehicleMotionStatus(
    gpsStatus,
    reportedSpeedKmh,
    raw.currentStatus,
    consecutive,
    speedThresholdKmh,
  );

  return {
    ...raw,
    registrationNumber: raw.registrationNumber ?? null,
    serviceNumber: raw.serviceNumber ?? null,
    tripId: raw.tripId ?? null,
    routeId: raw.routeId ?? null,
    source: raw.routeOrigin ?? null,
    destination: raw.routeDestination ?? null,
    category: raw.busCategory,
    latitude: hasValidCoords ? raw.latitude : null,
    longitude: hasValidCoords ? raw.longitude : null,
    bearing: heading,
    heading,
    speedKmh: reportedSpeedKmh,
    observedAt: gpsIso,
    gpsTimestamp: gpsIso,
    gpsTimestampMs: tsMs,
    gpsAgeSeconds: ageSec,
    gpsStatus,
    freshness: toLegacyFreshness(gpsStatus),
    motionStatus,
    calculatedSpeedKmh: consecutive.calculatedSpeedKmh,
    previousLatitude: prev?.latitude ?? null,
    previousLongitude: prev?.longitude ?? null,
    previousGpsTimestamp: prev ? new Date(prev.gpsTimestampMs).toISOString() : null,
  };
}

/**
 * Deduplicates vehicles strictly by verified vehicleId, retaining the newest GPS timestamp
 * (and preserving route metadata when newer sparse payload omits it).
 */
export function deduplicateVehicles<
  T extends Pick<
    VehicleObservation,
    'vehicleId' | 'observedAt' | 'latitude' | 'longitude' | 'serviceNumber' | 'routeOrigin' | 'routeDestination'
  >,
>(records: readonly T[]): T[] {
  const byId = new Map<string, T>();
  for (const rec of records) {
    const id = rec.vehicleId?.trim();
    if (!id) continue;
    const existing = byId.get(id);
    if (!existing) {
      byId.set(id, rec);
      continue;
    }
    const existingTs = parseGpsTimestampMs(existing.observedAt) ?? 0;
    const incomingTs = parseGpsTimestampMs(rec.observedAt) ?? 0;
    const existingValid = isValidGpsCoordinate(existing.latitude, existing.longitude);
    const incomingValid = isValidGpsCoordinate(rec.latitude, rec.longitude);

    if (incomingTs > existingTs || (incomingTs === existingTs && incomingValid && !existingValid)) {
      byId.set(id, {
        ...existing,
        ...rec,
        serviceNumber: rec.serviceNumber ?? existing.serviceNumber,
        routeOrigin: rec.routeOrigin ?? existing.routeOrigin,
        routeDestination: rec.routeDestination ?? existing.routeDestination,
      });
    }
  }
  return Array.from(byId.values());
}

/**
 * Computes consistent, scope-accurate GPS & movement statistics enforcing:
 * - freshGPS === movingVehicles + stationaryVehicles + unknownMotion
 * - totalEvaluatedVehicles === freshGPS + delayedGPS + unavailableGPS
 */
export function calculateLiveStatistics(
  vehicles: readonly VehicleObservation[],
  options: StatsOptions = {},
): LiveStatistics {
  const deduped = deduplicateVehicles(vehicles);
  const nowMs = options.nowMs ?? Date.now();
  const normalized = deduped.map((v) => normalizeVehicleData(v, { ...options, nowMs }));

  let freshGPS = 0;
  let delayedGPS = 0;
  let unavailableGPS = 0;
  let movingVehicles = 0;
  let stationaryVehicles = 0;
  let unknownMotion = 0;
  let newestMs: number | null = null;

  for (const v of normalized) {
    if (v.gpsTimestampMs !== null && (newestMs === null || v.gpsTimestampMs > newestMs)) {
      newestMs = v.gpsTimestampMs;
    }
    if (v.gpsStatus === 'fresh') {
      freshGPS += 1;
      if (v.motionStatus === 'moving') movingVehicles += 1;
      else if (v.motionStatus === 'stationary') stationaryVehicles += 1;
      else unknownMotion += 1;
    } else if (v.gpsStatus === 'delayed') {
      delayedGPS += 1;
    } else {
      unavailableGPS += 1;
    }
  }

  return {
    totalUniqueVehicles: normalized.length,
    totalEvaluatedVehicles: freshGPS + delayedGPS + unavailableGPS,
    freshGPS,
    delayedGPS,
    unavailableGPS,
    movingVehicles,
    stationaryVehicles,
    unknownMotion,
    lastFeedUpdate: options.lastFeedUpdate ?? (newestMs !== null ? new Date(newestMs).toISOString() : null),
    lastSuccessfulFetch: options.lastSuccessfulFetch ?? null,
  };
}
