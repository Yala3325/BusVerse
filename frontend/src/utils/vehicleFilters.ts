import type { BusCategory, GpsFreshness, VehicleObservation } from '@/types/transit';
import { haversineMeters } from '@/utils/roadMatch';

export const NEAR_BUS_RANGE_KM = 30;
export const NEAR_BUS_RANGE_METERS = NEAR_BUS_RANGE_KM * 1000;

export type FreshnessFilter = 'all' | GpsFreshness;

export interface VehicleFilterCriteria {
  query: string;
  categories: BusCategory[];
  freshness: FreshnessFilter;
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

/**
 * Pure filter function matching search query, verified bus categories, and GPS freshness.
 * By default (`freshness === 'all'`), excludes unavailable vehicles with missing or expired GPS.
 */
export function filterVehicles(
  vehicles: VehicleObservation[],
  criteria: VehicleFilterCriteria,
): VehicleObservation[] {
  const normalizedQuery = criteria.query.trim().toLowerCase();
  const hasCategoryFilter = criteria.categories.length > 0;

  return vehicles.filter((bus) => {
    if (criteria.freshness === 'all') {
      if (!isAvailableVehicle(bus)) {
        return false;
      }
    } else if (bus.freshness !== criteria.freshness) {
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
