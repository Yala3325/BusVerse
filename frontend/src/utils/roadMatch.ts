import type { OrderedStop } from '@/types/transit';

const METERS_PER_DEG_LAT = 111_132;
const EARTH_RADIUS_M = 6_371_000;
const MAX_ROAD_MATCH_METERS = 250;

export interface RoadMatchResult {
  longitude: number;
  latitude: number;
  bearing: number | null;
  matched: boolean;
  distanceMeters?: number;
  arcLengthMeters?: number;
}

export function haversineMeters(
  lonA: number,
  latA: number,
  lonB: number,
  latB: number,
): number {
  const toRad = Math.PI / 180;
  const dLat = (latB - latA) * toRad;
  const dLon = (lonB - lonA) * toRad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(latA * toRad) * Math.cos(latB * toRad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function angleDifferenceDegrees(a: number, b: number): number {
  const diff = Math.abs((((a - b) % 360) + 540) % 360 - 180);
  return diff;
}

export function computeRouteArcLengths(geometry: Array<[number, number]>): number[] {
  if (geometry.length === 0) return [];
  const arc: number[] = [0];
  for (let i = 1; i < geometry.length; i++) {
    const segLen = haversineMeters(
      geometry[i - 1][0],
      geometry[i - 1][1],
      geometry[i][0],
      geometry[i][1],
    );
    arc.push(arc[i - 1] + segLen);
  }
  return arc;
}

/**
 * Projects a genuine GPS point onto the nearest segment of a verified route geometry
 * if within 250m; otherwise returns the original coordinates untouched.
 */
export function matchPointToRoute(
  longitude: number,
  latitude: number,
  geometry: Array<[number, number]>,
  arcLengths?: number[],
): RoadMatchResult {
  if (geometry.length < 2) {
    return { longitude, latitude, bearing: null, matched: false };
  }

  const cumulative =
    arcLengths && arcLengths.length === geometry.length
      ? arcLengths
      : computeRouteArcLengths(geometry);

  const cosLat = Math.cos((latitude * Math.PI) / 180);
  let bestDistSqMeters = Infinity;
  let bestLon = longitude;
  let bestLat = latitude;
  let bestBearing: number | null = null;
  let bestArcLength = 0;

  for (let i = 0; i < geometry.length - 1; i++) {
    const [lonA, latA] = geometry[i];
    const [lonB, latB] = geometry[i + 1];

    const ax = (lonA - longitude) * METERS_PER_DEG_LAT * cosLat;
    const ay = (latA - latitude) * METERS_PER_DEG_LAT;
    const bx = (lonB - longitude) * METERS_PER_DEG_LAT * cosLat;
    const by = (latB - latitude) * METERS_PER_DEG_LAT;

    const abx = bx - ax;
    const aby = by - ay;
    const abLenSq = abx * abx + aby * aby;
    if (abLenSq < 1e-6) continue;

    const t = Math.max(0, Math.min(1, -(ax * abx + ay * aby) / abLenSq));
    const px = ax + t * abx;
    const py = ay + t * aby;
    const distSq = px * px + py * py;

    if (distSq < bestDistSqMeters) {
      bestDistSqMeters = distSq;
      bestLon = lonA + t * (lonB - lonA);
      bestLat = latA + t * (latB - latA);
      const rad = Math.atan2(abx, aby);
      bestBearing = ((rad * 180) / Math.PI + 360) % 360;
      const segLengthMeters = cumulative[i + 1] - cumulative[i];
      bestArcLength = cumulative[i] + t * segLengthMeters;
    }
  }

  if (bestDistSqMeters <= MAX_ROAD_MATCH_METERS * MAX_ROAD_MATCH_METERS) {
    return {
      longitude: bestLon,
      latitude: bestLat,
      bearing: bestBearing,
      matched: true,
      distanceMeters: Math.sqrt(bestDistSqMeters),
      arcLengthMeters: bestArcLength,
    };
  }
  return { longitude, latitude, bearing: null, matched: false };
}

/**
 * Matches a bus to a GTFS geometry while validating travel heading so buses
 * never run backwards along opposite-direction carriageways.
 */
export function matchPointToRouteDirectional(
  longitude: number,
  latitude: number,
  gpsBearing: number | null,
  geometry: Array<[number, number]>,
  fromTrip: boolean,
): {
  matched: boolean;
  longitude: number;
  latitude: number;
  bearing: number | null;
  arcLengthMeters: number;
  orientedGeometry: Array<[number, number]>;
  arcLengths: number[];
} {
  const forwardArc = computeRouteArcLengths(geometry);
  const forwardMatch = matchPointToRoute(longitude, latitude, geometry, forwardArc);
  if (!forwardMatch.matched || forwardMatch.arcLengthMeters === undefined) {
    return {
      matched: false,
      longitude,
      latitude,
      bearing: null,
      arcLengthMeters: 0,
      orientedGeometry: geometry,
      arcLengths: forwardArc,
    };
  }

  if (gpsBearing === null || forwardMatch.bearing === null) {
    return {
      matched: true,
      longitude: forwardMatch.longitude,
      latitude: forwardMatch.latitude,
      bearing: forwardMatch.bearing,
      arcLengthMeters: forwardMatch.arcLengthMeters,
      orientedGeometry: geometry,
      arcLengths: forwardArc,
    };
  }

  const diff = angleDifferenceDegrees(gpsBearing, forwardMatch.bearing);
  if (diff <= 105) {
    return {
      matched: true,
      longitude: forwardMatch.longitude,
      latitude: forwardMatch.latitude,
      bearing: forwardMatch.bearing,
      arcLengthMeters: forwardMatch.arcLengthMeters,
      orientedGeometry: geometry,
      arcLengths: forwardArc,
    };
  }

  // Representative route shapes can run opposite to the return trip; reverse cleanly if opposite matches GPS bearing.
  if (!fromTrip && diff >= 125) {
    const reversed = [...geometry].reverse();
    const reversedArc = computeRouteArcLengths(reversed);
    const total = reversedArc[reversedArc.length - 1] ?? 0;
    const revBearing = (forwardMatch.bearing + 180) % 360;
    if (angleDifferenceDegrees(gpsBearing, revBearing) <= 85) {
      return {
        matched: true,
        longitude: forwardMatch.longitude,
        latitude: forwardMatch.latitude,
        bearing: revBearing,
        arcLengthMeters: Math.max(0, total - forwardMatch.arcLengthMeters),
        orientedGeometry: reversed,
        arcLengths: reversedArc,
      };
    }
  }

  // Unreliable direction match -> fall back to genuine GPS position cleanly.
  return {
    matched: false,
    longitude,
    latitude,
    bearing: null,
    arcLengthMeters: 0,
    orientedGeometry: geometry,
    arcLengths: forwardArc,
  };
}

/**
 * Samples a point and tangent bearing along a verified route geometry at a given arc length (meters).
 */
export function sampleRouteAtDistance(
  geometry: Array<[number, number]>,
  arcLengths: number[],
  targetMeters: number,
): { longitude: number; latitude: number; bearing: number | null } {
  if (geometry.length === 0) {
    return { longitude: 0, latitude: 0, bearing: null };
  }
  if (geometry.length === 1 || arcLengths.length !== geometry.length) {
    return { longitude: geometry[0][0], latitude: geometry[0][1], bearing: null };
  }

  const total = arcLengths[arcLengths.length - 1];
  const clamped = Math.max(0, Math.min(total, targetMeters));

  for (let i = 0; i < geometry.length - 1; i++) {
    const startS = arcLengths[i];
    const endS = arcLengths[i + 1];
    if (clamped <= endS || i === geometry.length - 2) {
      const segLen = endS - startS;
      const frac = segLen > 1e-3 ? Math.max(0, Math.min(1, (clamped - startS) / segLen)) : 0;
      const [lonA, latA] = geometry[i];
      const [lonB, latB] = geometry[i + 1];
      const cosLat = Math.cos((latA * Math.PI) / 180);
      const dx = (lonB - lonA) * METERS_PER_DEG_LAT * cosLat;
      const dy = (latB - latA) * METERS_PER_DEG_LAT;
      const bearing =
        Math.abs(dx) + Math.abs(dy) > 1e-3
          ? ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360
          : null;
      return {
        longitude: lonA + frac * (lonB - lonA),
        latitude: latA + frac * (latB - latA),
        bearing,
      };
    }
  }

  const last = geometry[geometry.length - 1];
  return { longitude: last[0], latitude: last[1], bearing: null };
}

/**
 * Splits a verified route geometry into completed and upcoming LineStrings at a snapped arc distance.
 */
export function splitRouteAtDistance(
  geometry: Array<[number, number]>,
  arcLengths: number[],
  splitMeters: number,
): { completed: Array<[number, number]>; upcoming: Array<[number, number]> } {
  if (geometry.length < 2 || arcLengths.length !== geometry.length) {
    return { completed: [], upcoming: geometry };
  }
  const total = arcLengths[arcLengths.length - 1];
  if (splitMeters <= 5) {
    return { completed: [], upcoming: geometry };
  }
  if (splitMeters >= total - 5) {
    return { completed: geometry, upcoming: [] };
  }

  const splitPoint = sampleRouteAtDistance(geometry, arcLengths, splitMeters);
  const splitCoord: [number, number] = [splitPoint.longitude, splitPoint.latitude];
  const completed: Array<[number, number]> = [geometry[0]];
  const upcoming: Array<[number, number]> = [splitCoord];

  for (let i = 1; i < geometry.length; i++) {
    if (arcLengths[i] < splitMeters) {
      completed.push(geometry[i]);
    } else {
      upcoming.push(geometry[i]);
    }
  }
  completed.push(splitCoord);

  return {
    completed: completed.length >= 2 ? completed : [],
    upcoming: upcoming.length >= 2 ? upcoming : [],
  };
}

/**
 * Estimates trip progress percentage (0-100) from currentStopSequence or stop list.
 */
export function computeTripProgress(
  stops: OrderedStop[],
  currentStopSequence: number | null,
  upcomingStopId: string | null,
): { currentIndex: number; progressPct: number } {
  if (stops.length === 0) return { currentIndex: -1, progressPct: 0 };

  let idx = -1;
  if (currentStopSequence !== null) {
    idx = stops.findIndex((s) => s.stopSequence >= currentStopSequence);
  }
  if (idx === -1 && upcomingStopId) {
    idx = stops.findIndex((s) => s.stopId === upcomingStopId);
  }
  if (idx === -1) return { currentIndex: -1, progressPct: 0 };
  const pct = stops.length <= 1 ? 100 : Math.round((idx / (stops.length - 1)) * 100);
  return { currentIndex: idx, progressPct: Math.max(0, Math.min(100, pct)) };
}
