import type { RouteDetail, VehicleObservation } from '@/types/transit';
import {
  calculateLiveStatistics,
  deduplicateVehicles,
  isValidGpsCoordinate,
  normalizeVehicleData,
  parseGpsTimestampMs,
  type LiveStatistics,
  type NormalizedVehicleRecord,
  type PreviousVehicleSample,
} from '@/utils/vehicleStats';

export interface VehicleLookupIdentity {
  vehicleId?: string | null;
  tripId?: string | null;
  serviceDate?: string | null;
}

function sameConfirmedTrip(
  a: Pick<VehicleObservation, 'tripId' | 'startDate'>,
  b: Pick<VehicleObservation, 'tripId' | 'startDate'>,
): boolean {
  if (!a.tripId || !b.tripId) return false;
  if (a.tripId !== b.tripId) return false;
  if (a.startDate && b.startDate) {
    return a.startDate.replace(/-/g, '') === b.startDate.replace(/-/g, '');
  }
  return true;
}

/**
 * Centralized normalized vehicle data store preventing:
 * - Out-of-order / older API responses from overwriting newer GPS timestamps.
 * - Cross-component mismatches (Search Card vs Selected Card vs Live Map vs Details Page).
 * - Loss of verified route/service metadata during sparse GPS refreshes.
 * - Accidental matching of unrelated buses by service number alone.
 */
export class NormalizedVehicleStore {
  private records = new Map<string, NormalizedVehicleRecord>();
  private previousSamples = new Map<string, PreviousVehicleSample>();
  private lastFeedUpdate: string | null = null;
  private lastSuccessfulFetch: string | null = null;

  getAll(): NormalizedVehicleRecord[] {
    return Array.from(this.records.values());
  }

  getById(vehicleId: string | null | undefined): NormalizedVehicleRecord | null {
    if (!vehicleId) return null;
    return this.records.get(vehicleId) ?? null;
  }

  /**
   * Matches only via verified vehicleId or (tripId, serviceDate). Never matches by serviceNumber alone.
   */
  findVerified(identity: VehicleLookupIdentity): NormalizedVehicleRecord | null {
    if (identity.vehicleId) {
      const exact = this.records.get(identity.vehicleId);
      if (exact) return exact;
    }
    if (!identity.tripId) return null;
    const targetDate = identity.serviceDate?.replace(/-/g, '') ?? null;
    let fallbackTripMatch: NormalizedVehicleRecord | null = null;

    for (const rec of this.records.values()) {
      if (rec.tripId !== identity.tripId) continue;
      if (targetDate && rec.startDate) {
        if (rec.startDate.replace(/-/g, '') === targetDate) {
          return rec;
        }
        continue;
      }
      if (!fallbackTripMatch) {
        fallbackTripMatch = rec;
      } else {
        // Ambiguous tripId without matching startDate -> do not guess
        return null;
      }
    }
    return fallbackTripMatch;
  }

  ingest(
    incomingRaw: readonly VehicleObservation[],
    options: {
      nowMs?: number;
      lastFeedUpdate?: string | null;
      lastSuccessfulFetch?: string | null;
      preserveUnmentioned?: boolean;
    } = {},
  ): NormalizedVehicleRecord[] {
    const nowMs = options.nowMs ?? Date.now();
    if (options.lastFeedUpdate !== undefined) this.lastFeedUpdate = options.lastFeedUpdate;
    if (options.lastSuccessfulFetch !== undefined) {
      this.lastSuccessfulFetch = options.lastSuccessfulFetch;
    }

    const deduped = deduplicateVehicles(incomingRaw);
    const nextMap = new Map<string, NormalizedVehicleRecord>();

    if (options.preserveUnmentioned) {
      for (const [id, existing] of this.records.entries()) {
        nextMap.set(id, existing);
      }
    }

    for (const raw of deduped) {
      const id = raw.vehicleId?.trim();
      if (!id) continue;

      const existing = this.records.get(id);
      const existingTs = existing ? parseGpsTimestampMs(existing.observedAt) : null;
      const incomingTs = parseGpsTimestampMs(raw.observedAt);

      // Monotonic timestamp guard: never let an older API observation overwrite newer verified telemetry
      if (
        existing &&
        existingTs !== null &&
        incomingTs !== null &&
        incomingTs < existingTs
      ) {
        const reevalExisting = normalizeVehicleData(existing, {
          nowMs,
          previousSamples: this.previousSamples,
        });
        nextMap.set(id, reevalExisting);
        continue;
      }

      // Record verified previous sample when a genuinely newer valid GPS fix arrives
      if (
        existing &&
        existingTs !== null &&
        incomingTs !== null &&
        incomingTs > existingTs &&
        isValidGpsCoordinate(existing.latitude, existing.longitude)
      ) {
        this.previousSamples.set(id, {
          latitude: existing.latitude!,
          longitude: existing.longitude!,
          gpsTimestampMs: existingTs,
          reportedSpeedKmh: existing.speedKmh,
          motionStatus: existing.motionStatus,
        });
      }

      const preserveTripMeta = Boolean(existing && sameConfirmedTrip(existing, raw));
      const sameRouteOnly = Boolean(
        existing && !raw.tripId && existing.routeId && raw.routeId === existing.routeId,
      );
      const shouldPreserveRoute = preserveTripMeta || sameRouteOnly;

      const mergedRaw: VehicleObservation = existing
        ? {
            ...raw,
            registrationNumber: raw.registrationNumber ?? existing.registrationNumber,
            depot: raw.depot ?? existing.depot,
            serviceNumber: raw.serviceNumber ?? (shouldPreserveRoute ? existing.serviceNumber : null),
            routeId: raw.routeId ?? (preserveTripMeta ? existing.routeId : null),
            routeOrigin: raw.routeOrigin ?? (shouldPreserveRoute ? existing.routeOrigin : null),
            routeDestination:
              raw.routeDestination ?? (shouldPreserveRoute ? existing.routeDestination : null),
            rawServiceType: raw.rawServiceType ?? existing.rawServiceType,
            busCategory:
              raw.busCategory !== 'unclassified'
                ? raw.busCategory
                : shouldPreserveRoute
                  ? existing.busCategory
                  : 'unclassified',
          }
        : raw;

      const normalized = normalizeVehicleData(mergedRaw, {
        nowMs,
        previousSamples: this.previousSamples,
      });
      nextMap.set(id, normalized);
    }

    this.records = nextMap;
    return this.getAll();
  }

  /**
   * Re-evaluates GPS ages & motion classifications for all cached vehicles against `nowMs`
   * (used during network drops without fabricating coordinates).
   */
  reevaluateAll(nowMs = Date.now()): NormalizedVehicleRecord[] {
    const updated = new Map<string, NormalizedVehicleRecord>();
    for (const [id, rec] of this.records.entries()) {
      updated.set(
        id,
        normalizeVehicleData(rec, {
          nowMs,
          previousSamples: this.previousSamples,
        }),
      );
    }
    this.records = updated;
    return this.getAll();
  }

  /**
   * Hydrates confirmed route origin/destination/serviceNumber from verified GTFS RouteDetail
   * back into the canonical store so all views stay consistent.
   */
  hydrateFromRouteDetail(vehicleId: string, detail: RouteDetail): void {
    const existing = this.records.get(vehicleId);
    if (!existing) return;
    if (
      existing.routeId &&
      detail.route.routeId &&
      existing.routeId !== detail.route.routeId
    ) {
      return;
    }

    const enriched: NormalizedVehicleRecord = {
      ...existing,
      routeId: existing.routeId ?? detail.route.routeId,
      serviceNumber: existing.serviceNumber ?? (detail.route.shortName || null),
      routeOrigin: existing.routeOrigin ?? (detail.route.originStop || null),
      routeDestination: existing.routeDestination ?? (detail.route.destinationStop || null),
      source: existing.source ?? (detail.route.originStop || null),
      destination: existing.destination ?? (detail.route.destinationStop || null),
    };
    this.records.set(vehicleId, enriched);
  }

  getStatistics(subset?: readonly VehicleObservation[], nowMs = Date.now()): LiveStatistics {
    return calculateLiveStatistics(subset ?? this.getAll(), {
      nowMs,
      previousSamples: this.previousSamples,
      lastFeedUpdate: this.lastFeedUpdate,
      lastSuccessfulFetch: this.lastSuccessfulFetch,
    });
  }

  clear(): void {
    this.records.clear();
    this.previousSamples.clear();
    this.lastFeedUpdate = null;
    this.lastSuccessfulFetch = null;
  }
}
