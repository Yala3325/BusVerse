import type { BusCategory, GpsFreshness, VehicleObservation } from '@/types/transit';

export type FreshnessFilter = 'all' | GpsFreshness;

export interface VehicleFilterCriteria {
  query: string;
  categories: BusCategory[];
  freshness: FreshnessFilter;
}

/**
 * Pure filter function matching search query, verified bus categories, and GPS freshness.
 */
export function filterVehicles(
  vehicles: VehicleObservation[],
  criteria: VehicleFilterCriteria,
): VehicleObservation[] {
  const normalizedQuery = criteria.query.trim().toLowerCase();
  const hasCategoryFilter = criteria.categories.length > 0;

  return vehicles.filter((bus) => {
    if (criteria.freshness !== 'all' && bus.freshness !== criteria.freshness) {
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
