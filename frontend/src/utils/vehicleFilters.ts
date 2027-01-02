import type { BusCategory, GpsFreshness, RouteDetail, VehicleObservation } from '@/types/transit';
import { haversineMeters } from '@/utils/roadMatch';
import type { VehicleMotionStatus } from '@/utils/vehicleStats';

export const NEAR_BUS_RANGE_KM = 30;
export const NEAR_BUS_RANGE_METERS = NEAR_BUS_RANGE_KM * 1000;

export type FreshnessFilter = 'all' | GpsFreshness;

export interface VehicleFilterCriteria {
  query: string;
  categories: BusCategory[];
  freshness: FreshnessFilter;
  motionFilter?: 'all' | VehicleMotionStatus;
}

/**
 * Returns true only for buses that have valid coordinates and are active passenger services
 * (not parked in depot, off-trip, canceled, or unavailable).
 */
export function isAvailableVehicle(bus: VehicleObservation): boolean {
  if (bus.freshness === 'unavailable' || bus.latitude === null || bus.longitude === null) {
    return false;
  }
  if (bus.isPassengerService === false || bus.scheduleRelationship === 'CANCELED') {
    return false;
  }
  if (bus.vehicleStatus === 'in_depot' || bus.vehicleStatus === 'no_trip') {
    return false;
  }
  return true;
}

/**
 * Filters vehicles to genuine available buses strictly within `maxDistanceMeters` (default 30 km)
 * of `[centerLongitude, centerLatitude]`, always preserving an explicitly selected bus.
 */
export function filterVehiclesWithinRange(
  vehicles: VehicleObservation[],
  centerLongitude: number,
  centerLatitude: number,
  maxDistanceMeters = NEAR_BUS_RANGE_METERS,
  selectedVehicleId: string | null = null,
): VehicleObservation[] {
  return vehicles.filter((bus) => {
    if (!isAvailableVehicle(bus)) return false;
    if (selectedVehicleId && bus.vehicleId === selectedVehicleId) return true;
    return (
      haversineMeters(centerLongitude, centerLatitude, bus.longitude!, bus.latitude!) <=
      maxDistanceMeters
    );
  });
}

export function isEligibleLiveVehicle(bus: VehicleObservation): boolean {
  return isAvailableVehicle(bus) && bus.freshness === 'fresh';
}

/**
 * Mode 2 (Selected Route /live?route=<id>) strict filter:
 * Matches ONLY vehicles belonging to the verified GTFS routeId or exact service identifier.
 * Never falls back to unrelated statewide buses when 0 live buses match.
 */
export function filterVehiclesForSelectedRoute(
  vehicles: VehicleObservation[],
  routeParam: string | null | undefined,
  routeDetail: RouteDetail | null | undefined,
  selectedVehicleId: string | null = null,
): VehicleObservation[] {
  const verifiedRouteId = routeDetail?.route.routeId?.trim() || null;
  const targetParam = routeParam?.trim() || null;
  if (!verifiedRouteId && !targetParam) {
    return vehicles;
  }

  const targetLower = targetParam?.toLowerCase() ?? null;
  const routeShortLower = routeDetail?.route.shortName?.trim().toLowerCase() || null;

  return vehicles.filter((bus) => {
    if (selectedVehicleId && bus.vehicleId === selectedVehicleId) {
      return true;
    }
    if (verifiedRouteId && bus.routeId === verifiedRouteId) {
      return true;
    }
    if (targetParam && bus.routeId === targetParam) {
      return true;
    }
    // Only match serviceNumber when no distinct conflicting GTFS routeId is attached
    if (targetLower && bus.serviceNumber && bus.serviceNumber.trim().toLowerCase() === targetLower) {
      return !verifiedRouteId || !bus.routeId || bus.routeId === verifiedRouteId;
    }
    if (
      routeShortLower &&
      bus.serviceNumber &&
      bus.serviceNumber.trim().toLowerCase() === routeShortLower &&
      (!bus.routeId || bus.routeId === verifiedRouteId)
    ) {
      return true;
    }
    return false;
  });
}

/**
 * Pure filter function matching search query, verified bus categories, GPS freshness,
 * AC filter, and motion status. Defaults (`freshness === 'all'`, `motionFilter === 'all'`)
 * show all eligible fresh live passenger vehicles unless delayed/unavailable are requested.
 */
export function filterVehicles(
  vehicles: VehicleObservation[],
  criteria: VehicleFilterCriteria & { acOnly?: boolean },
): VehicleObservation[] {
  const normalizedQuery = criteria.query.trim().toLowerCase();
  const hasCategoryFilter = criteria.categories.length > 0;
  const motionFilter = criteria.motionFilter ?? 'all';

  return vehicles.filter((bus) => {
    if (criteria.acOnly && bus.ac !== true) {
      return false;
    }

    if (motionFilter !== 'all') {
      const busMotion = (bus as { motionStatus?: VehicleMotionStatus }).motionStatus;
      if (busMotion) {
        if (busMotion !== motionFilter) return false;
      } else if (motionFilter === 'delayed' && bus.freshness !== 'stale') {
        return false;
      } else if (motionFilter === 'unavailable' && bus.freshness !== 'unavailable') {
        return false;
      } else if (
        (motionFilter === 'moving' || motionFilter === 'stationary' || motionFilter === 'unknown') &&
        bus.freshness !== 'fresh'
      ) {
        return false;
      }
    } else if (criteria.freshness === 'all') {
      // Default statewide live view shows all eligible fresh live vehicles cleanly
      if (!isEligibleLiveVehicle(bus)) {
        return false;
      }
    } else if (criteria.freshness !== bus.freshness) {
      return false;
    } else if (criteria.freshness !== 'unavailable' && (bus.latitude === null || bus.longitude === null)) {
      return false;
    }

    if (hasCategoryFilter && !criteria.categories.includes(bus.busCategory)) {
      return false;
    }

    if (!normalizedQuery) {
      return true;
    }

    const searchableFields = [
      bus.registrationNumber,
      bus.serviceNumber,
      bus.routeOrigin,
      bus.routeDestination,
      bus.depot,
      bus.upcomingStopName,
    ];

    return searchableFields.some(
      (field) => field !== null && field !== undefined && field.toLowerCase().includes(normalizedQuery),
    );
  });
}
