import { API_BASE_URL as BASE } from '@/services/apiConfig';
import type { GtfsStatus, RouteDetail, RouteSummary } from '@/types/transit';

const tripShapeCache = new Map<string, Array<[number, number]>>();
const routeShapeCache = new Map<string, Array<[number, number]>>();
const attemptedTrips = new Set<string>();
const attemptedRoutes = new Set<string>();
const inflightTrips = new Set<string>();
const inflightRoutes = new Set<string>();

export async function fetchGtfsStatus(): Promise<GtfsStatus> {
  try {
    const response = await fetch(`${BASE}/api/v1/gtfs/status`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as GtfsStatus;
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Network error';
    return {
      available: false,
      routeCount: 0,
      stopCount: 0,
      tripCount: 0,
      feedVersion: null,
      message: `GTFS backend unavailable (${reason}).`,
    };
  }
}

export async function searchRoutes(query: string): Promise<RouteSummary[]> {
  const params = new URLSearchParams({ q: query, limit: '40' });
  const response = await fetch(`${BASE}/api/v1/routes?${params.toString()}`);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return (await response.json()) as RouteSummary[];
}

export async function fetchRouteDetail(routeId: string): Promise<RouteDetail> {
  const response = await fetch(`${BASE}/api/v1/routes/${encodeURIComponent(routeId)}`);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const detail = (await response.json()) as RouteDetail;
  if (detail.geometry.length >= 2) {
    routeShapeCache.set(routeId, detail.geometry);
  }
  return detail;
}

export async function fetchTripDetail(tripId: string): Promise<RouteDetail> {
  const response = await fetch(`${BASE}/api/v1/trips/${encodeURIComponent(tripId)}`);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const detail = (await response.json()) as RouteDetail;
  if (detail.geometry.length >= 2) {
    tripShapeCache.set(tripId, detail.geometry);
  }
  return detail;
}

export function getCachedShapeForVehicle(
  tripId: string | null,
  routeId: string | null,
): { geometry: Array<[number, number]>; fromTrip: boolean; key: string } | null {
  if (tripId) {
    const tripGeom = tripShapeCache.get(tripId);
    if (tripGeom && tripGeom.length >= 2) {
      return { geometry: tripGeom, fromTrip: true, key: `trip:${tripId}` };
    }
  }
  if (routeId) {
    const routeGeom = routeShapeCache.get(routeId);
    if (routeGeom && routeGeom.length >= 2) {
      return { geometry: routeGeom, fromTrip: false, key: `route:${routeId}` };
    }
  }
  return null;
}

/**
 * Prefetches verified GTFS road polylines for visible moving buses and caches them in RAM.
 */
export async function prefetchVisibleVehicleShapes(
  candidates: Array<{ tripId: string | null; routeId: string | null }>,
  signal?: AbortSignal,
): Promise<boolean> {
  const tripIds: string[] = [];
  const routeIds: string[] = [];

  for (const item of candidates) {
    if (
      item.tripId &&
      !tripShapeCache.has(item.tripId) &&
      !attemptedTrips.has(item.tripId) &&
      !inflightTrips.has(item.tripId)
    ) {
      if (tripIds.length < 35) {
        tripIds.push(item.tripId);
        inflightTrips.add(item.tripId);
      }
    }
    if (
      item.routeId &&
      !routeShapeCache.has(item.routeId) &&
      !attemptedRoutes.has(item.routeId) &&
      !inflightRoutes.has(item.routeId)
    ) {
      if (routeIds.length < 35) {
        routeIds.push(item.routeId);
        inflightRoutes.add(item.routeId);
      }
    }
  }

  if (tripIds.length === 0 && routeIds.length === 0) {
    return false;
  }

  try {
    const params = new URLSearchParams();
    if (tripIds.length > 0) params.set('trip_ids', tripIds.join(','));
    if (routeIds.length > 0) params.set('route_ids', routeIds.join(','));

    const response = await fetch(`${BASE}/api/v1/shapes/batch?${params.toString()}`, {
      method: 'GET',
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return false;
    const data = (await response.json()) as {
      byTrip?: Record<string, Array<[number, number]>>;
      byRoute?: Record<string, Array<[number, number]>>;
    };
    let added = false;
    for (const id of tripIds) attemptedTrips.add(id);
    for (const id of routeIds) attemptedRoutes.add(id);
    for (const [k, coords] of Object.entries(data.byTrip ?? {})) {
      if (coords.length >= 2) {
        tripShapeCache.set(k, coords);
        added = true;
      }
    }
    for (const [k, coords] of Object.entries(data.byRoute ?? {})) {
      if (coords.length >= 2) {
        routeShapeCache.set(k, coords);
        added = true;
      }
    }
    return added;
  } catch {
    return false;
  } finally {
    for (const id of tripIds) inflightTrips.delete(id);
    for (const id of routeIds) inflightRoutes.delete(id);
  }
}
