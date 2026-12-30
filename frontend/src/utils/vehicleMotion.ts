import { getCachedShapeForVehicle } from '@/services/routesApi';
import type { BusCategory, RouteDetail, VehicleObservation } from '@/types/transit';
import { getBusCategory, normalizeBusType } from '@/utils/busCategories';
import { getBusIconIdForCategory } from '@/utils/busSvgMarkers';
import {
  haversineMeters,
  matchPointToRouteDirectional,
  sampleRouteAtDistance,
} from '@/utils/roadMatch';

interface VehicleMotionState {
  // Retained genuine GPS observation (never overwritten by animation estimates)
  gpsLon: number;
  gpsLat: number;
  gpsBearing: number | null;
  gpsSpeedKmh: number | null;
  observedAt: string | null;
  observedEpochMs: number;
  freshness: VehicleObservation['freshness'];

  // Smooth shortest-angle bearing interpolation state
  currentBearing: number | null;
  targetBearing: number | null;

  // Route-constrained continuous motion state
  routeKey: string | null;
  orientedGeometry: Array<[number, number]> | null;
  arcLengths: number[] | null;
  routeTotalMeters: number;
  anchorArcMeters: number;
  displayedArcMeters: number;
  blendOffsetMeters: number;
  velocityMs: number;
  canExtrapolate: boolean;
  isRoadMatched: boolean;
  anchorPerfMs: number;

  // Fallback short tween when verified route shape is unavailable
  fallbackFromLon: number;
  fallbackFromLat: number;
  fallbackToLon: number;
  fallbackToLat: number;
  fallbackStartPerfMs: number;
  fallbackBearing: number | null;
}

export interface SelectedVehiclePosition {
  vehicleId: string;
  busCategory: BusCategory;
  serviceLabel: string;
  longitude: number;
  latitude: number;
  gpsLongitude: number;
  gpsLatitude: number;
  bearing: number | null;
  isEstimatedMovement: boolean;
  isRoadMatched: boolean;
  arcLengthMeters: number | null;
}

export interface LiveRenderSnapshot {
  geoJson: GeoJSON.FeatureCollection<GeoJSON.Point>;
  hasActiveMotion: boolean;
  movingRoadCount: number;
  selectedPosition: SelectedVehiclePosition | null;
}

const FALLBACK_TWEEN_MS = 1800;
const MIN_STEP_METERS = 2;
const MIN_MOVING_SPEED_KMH = 3;
const MAX_SPEED_KMH = 120;
const MAX_PLAUSIBLE_JUMP_METERS = 2500;
const MAX_MINOR_BACKTRACK_METERS = 450;
// Calibrated to APSRTC upstream ~90s refresh cadence with strict bounded cap
const MAX_EXTRAPOLATION_WINDOW_SEC = 75;
const MAX_GPS_AGE_SEC = 180;
const MAX_EXTRAPOLATION_METERS = 1500;
const CORRECTION_TAU_SEC = 2.2;

/**
 * Shortest-angle linear interpolation in [0, 360) degrees so turns never spin ~340 deg backwards.
 */
export function lerpAngleDeg(fromDeg: number, toDeg: number, alpha: number): number {
  const f = ((fromDeg % 360) + 360) % 360;
  const t = ((toDeg % 360) + 360) % 360;
  const diff = ((t - f + 540) % 360) - 180;
  return (((f + diff * Math.max(0, Math.min(1, alpha))) % 360) + 360) % 360;
}

/**
 * Computes reliable geodesic travel bearing (0=North..359) from consecutive coordinates
 * or validated GPS bearing when reported.
 */
export function getVehicleHeading(
  reportedBearing: number | null,
  prevLon: number | null,
  prevLat: number | null,
  nextLon: number,
  nextLat: number,
): number | null {
  if (reportedBearing !== null && Number.isFinite(reportedBearing)) {
    return ((reportedBearing % 360) + 360) % 360;
  }
  if (prevLon === null || prevLat === null) return null;
  const dist = haversineMeters(prevLon, prevLat, nextLon, nextLat);
  if (dist < 2) return null;

  const phi1 = (prevLat * Math.PI) / 180;
  const phi2 = (nextLat * Math.PI) / 180;
  const dLambda = ((nextLon - prevLon) * Math.PI) / 180;
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

/**
 * Real-time, road-constrained GPS motion engine.
 *
 * - Retains genuine GPS observations separately from estimated animated coordinates.
 * - Matches vehicles onto verified GTFS polylines (validating direction of travel).
 * - Advances continuously along road curves using elapsed time and reported speed via requestAnimationFrame.
 * - Smoothly blends GPS corrections without jumping backwards or teleporting.
 * - Stops extrapolation for stationary buses, stale/aged GPS fixes, or unmatched off-road routes.
 */
export class VehicleMotionEngine {
  private states = new Map<string, VehicleMotionState>();

  private resolveShape(
    v: VehicleObservation,
    selectedVehicleId: string | null,
    activeRoute: RouteDetail | null,
  ): { geometry: Array<[number, number]>; fromTrip: boolean; key: string } | null {
    if (
      activeRoute &&
      (v.vehicleId === selectedVehicleId || v.routeId === activeRoute.route.routeId)
    ) {
      const activeGeom =
        activeRoute.geometry.length >= 2
          ? activeRoute.geometry
          : activeRoute.stops.length >= 2
            ? activeRoute.stops.map((s) => [s.longitude, s.latitude] as [number, number])
            : null;
      if (activeGeom) {
        return {
          geometry: activeGeom,
          fromTrip: Boolean(v.tripId && activeRoute.sampleTripId === v.tripId),
          key: `active:${activeRoute.route.routeId}`,
        };
      }
    }
    return getCachedShapeForVehicle(v.tripId, v.routeId);
  }

  ingest(
    vehicles: VehicleObservation[],
    selectedVehicleId: string | null,
    activeRoute: RouteDetail | null,
    allowExtrapolation = true,
  ): boolean {
    const now = performance.now();
    const wallNow = Date.now();
    let hasActiveMotion = false;
    const activeIds = new Set<string>();

    for (const v of vehicles) {
      if (v.latitude === null || v.longitude === null) continue;
      activeIds.add(v.vehicleId);

      const obsEpochMs = v.observedAt ? Date.parse(v.observedAt) : NaN;
      const gpsAgeSec = Number.isFinite(obsEpochMs)
        ? Math.max(0, (wallNow - obsEpochMs) / 1000)
        : Infinity;

      const shape = this.resolveShape(v, selectedVehicleId, activeRoute);
      const match = shape
        ? matchPointToRouteDirectional(
            v.longitude,
            v.latitude,
            v.bearing,
            shape.geometry,
            shape.fromTrip,
          )
        : null;

      const isRoadMatched = Boolean(match?.matched);
      const matchedLon = isRoadMatched && match ? match.longitude : v.longitude;
      const matchedLat = isRoadMatched && match ? match.latitude : v.latitude;
      const matchedArc = isRoadMatched && match ? match.arcLengthMeters : 0;
      const routeTotal =
        isRoadMatched && match && match.arcLengths.length > 0
          ? match.arcLengths[match.arcLengths.length - 1]
          : 0;

      const isStationary =
        v.speedKmh === null ||
        v.speedKmh < MIN_MOVING_SPEED_KMH ||
        v.currentStatus === 'STOPPED_AT';
      const canExtrapolate =
        allowExtrapolation &&
        v.freshness === 'fresh' &&
        !isStationary &&
        isRoadMatched &&
        gpsAgeSec <= MAX_GPS_AGE_SEC &&
        matchedArc < routeTotal - 5;

      const clampedSpeedKmh =
        v.speedKmh !== null ? Math.min(MAX_SPEED_KMH, Math.max(0, v.speedKmh)) : 0;
      const velocityMs = canExtrapolate ? clampedSpeedKmh / 3.6 : 0;

      const prev = this.states.get(v.vehicleId);
      if (!prev) {
        const initHeading = v.bearing ?? match?.bearing ?? null;
        this.states.set(v.vehicleId, {
          gpsLon: v.longitude,
          gpsLat: v.latitude,
          gpsBearing: v.bearing,
          gpsSpeedKmh: v.speedKmh,
          observedAt: v.observedAt,
          observedEpochMs: obsEpochMs,
          freshness: v.freshness,
          currentBearing: initHeading,
          targetBearing: initHeading,
          routeKey: isRoadMatched && shape ? shape.key : null,
          orientedGeometry: isRoadMatched && match ? match.orientedGeometry : null,
          arcLengths: isRoadMatched && match ? match.arcLengths : null,
          routeTotalMeters: routeTotal,
          anchorArcMeters: matchedArc,
          displayedArcMeters: matchedArc,
          blendOffsetMeters: 0,
          velocityMs,
          canExtrapolate,
          isRoadMatched,
          anchorPerfMs: now,
          fallbackFromLon: matchedLon,
          fallbackFromLat: matchedLat,
          fallbackToLon: matchedLon,
          fallbackToLat: matchedLat,
          fallbackStartPerfMs: now - FALLBACK_TWEEN_MS,
          fallbackBearing: v.bearing ?? match?.bearing ?? null,
        });
        if (canExtrapolate) hasActiveMotion = true;
        continue;
      }

      // Advance prev displayed position to current timestamp before integrating new state.
      let curLon = prev.fallbackToLon;
      let curLat = prev.fallbackToLat;
      let curArc = prev.displayedArcMeters;
      if (prev.isRoadMatched && prev.orientedGeometry && prev.arcLengths) {
        const stepped = computeStateArc(prev, now, wallNow);
        curArc = stepped.arcMeters;
        const sampled = sampleRouteAtDistance(prev.orientedGeometry, prev.arcLengths, curArc);
        curLon = sampled.longitude;
        curLat = sampled.latitude;
      } else {
        const p = Math.min(
          1,
          Math.max(0, (now - prev.fallbackStartPerfMs) / FALLBACK_TWEEN_MS),
        );
        curLon = prev.fallbackFromLon + (prev.fallbackToLon - prev.fallbackFromLon) * p;
        curLat = prev.fallbackFromLat + (prev.fallbackToLat - prev.fallbackFromLat) * p;
      }

      const timestampAdvanced =
        v.observedAt !== null && prev.observedAt !== null && v.observedAt !== prev.observedAt;
      const shapeJustBound = !prev.isRoadMatched && isRoadMatched;
      const distGpsMeters = haversineMeters(prev.gpsLon, prev.gpsLat, v.longitude, v.latitude);
      const hasNewFix = timestampAdvanced || distGpsMeters >= MIN_STEP_METERS;
      const computedHeading = getVehicleHeading(
        v.bearing ?? match?.bearing ?? null,
        prev.gpsLon,
        prev.gpsLat,
        v.longitude,
        v.latitude,
      );
      if (computedHeading !== null && (!isStationary || distGpsMeters >= MIN_STEP_METERS)) {
        if (prev.currentBearing === null) prev.currentBearing = computedHeading;
        prev.targetBearing = computedHeading;
      }

      // Retain genuine GPS telemetry separately
      prev.gpsLon = v.longitude;
      prev.gpsLat = v.latitude;
      prev.gpsBearing = v.bearing;
      prev.gpsSpeedKmh = v.speedKmh;
      prev.observedAt = v.observedAt;
      prev.observedEpochMs = obsEpochMs;
      prev.freshness = v.freshness;

      if (v.freshness !== 'fresh') {
        // Stale or unavailable GPS: lock to verified GPS coordinates and halt extrapolation.
        prev.canExtrapolate = false;
        prev.velocityMs = 0;
        prev.isRoadMatched = isRoadMatched;
        prev.routeKey = isRoadMatched && shape ? shape.key : null;
        prev.orientedGeometry = isRoadMatched && match ? match.orientedGeometry : null;
        prev.arcLengths = isRoadMatched && match ? match.arcLengths : null;
        prev.routeTotalMeters = routeTotal;
        prev.anchorArcMeters = matchedArc;
        prev.displayedArcMeters = matchedArc;
        prev.blendOffsetMeters = 0;
        prev.anchorPerfMs = now;
        prev.fallbackFromLon = matchedLon;
        prev.fallbackFromLat = matchedLat;
        prev.fallbackToLon = matchedLon;
        prev.fallbackToLat = matchedLat;
        prev.fallbackStartPerfMs = now - FALLBACK_TWEEN_MS;
        prev.fallbackBearing = v.bearing ?? match?.bearing ?? null;
        continue;
      }

      if (isRoadMatched && match && shape) {
        const sameRoute = prev.routeKey === shape.key && prev.isRoadMatched;
        prev.routeKey = shape.key;
        prev.orientedGeometry = match.orientedGeometry;
        prev.arcLengths = match.arcLengths;
        prev.routeTotalMeters = routeTotal;
        prev.isRoadMatched = true;
        prev.canExtrapolate = canExtrapolate;
        prev.velocityMs = velocityMs;

        if (!sameRoute || shapeJustBound) {
          prev.anchorArcMeters = matchedArc;
          prev.displayedArcMeters = matchedArc;
          prev.blendOffsetMeters = 0;
          prev.anchorPerfMs = now;
        } else if (hasNewFix) {
          const deltaArc = matchedArc - curArc;
          if (
            Math.abs(deltaArc) > MAX_PLAUSIBLE_JUMP_METERS ||
            deltaArc < -MAX_MINOR_BACKTRACK_METERS
          ) {
            prev.anchorArcMeters = matchedArc;
            prev.displayedArcMeters = matchedArc;
            prev.blendOffsetMeters = 0;
            prev.anchorPerfMs = now;
          } else if (deltaArc >= 0) {
            // True GPS is ahead of or aligned with estimate -> smoothly decay catch-up offset.
            prev.anchorArcMeters = matchedArc;
            prev.displayedArcMeters = curArc;
            prev.blendOffsetMeters = curArc - matchedArc;
            prev.anchorPerfMs = now;
          } else {
            // Bus slowed behind estimate (-450m <= delta < 0): hold smoothly forward-only without backing up.
            prev.anchorArcMeters = matchedArc;
            prev.displayedArcMeters = curArc;
            prev.blendOffsetMeters = 0;
            prev.anchorPerfMs = now;
          }
        } else {
          prev.displayedArcMeters = curArc;
        }

        if (canExtrapolate) hasActiveMotion = true;
        continue;
      }

      // Fallback mode (no verified route shape matched): never extrapolate off-road across terrain.
      prev.isRoadMatched = false;
      prev.canExtrapolate = false;
      prev.velocityMs = 0;
      prev.routeKey = null;
      prev.orientedGeometry = null;
      prev.arcLengths = null;
      prev.fallbackBearing = v.bearing;

      if (hasNewFix && distGpsMeters >= MIN_STEP_METERS) {
        if (distGpsMeters > MAX_PLAUSIBLE_JUMP_METERS) {
          prev.fallbackFromLon = v.longitude;
          prev.fallbackFromLat = v.latitude;
          prev.fallbackToLon = v.longitude;
          prev.fallbackToLat = v.latitude;
          prev.fallbackStartPerfMs = now - FALLBACK_TWEEN_MS;
        } else {
          prev.fallbackFromLon = curLon;
          prev.fallbackFromLat = curLat;
          prev.fallbackToLon = v.longitude;
          prev.fallbackToLat = v.latitude;
          prev.fallbackStartPerfMs = now;
          hasActiveMotion = true;
        }
      }
    }

    for (const id of this.states.keys()) {
      if (!activeIds.has(id)) {
        this.states.delete(id);
      }
    }

    return hasActiveMotion;
  }

  /**
   * Ultra-lightweight O(1) sampler for the selected bus and Follow Bus camera at 60fps.
   */
  sampleSelectedOnly(
    vehicles: VehicleObservation[],
    selectedVehicleId: string | null,
    activeRoute: RouteDetail | null,
    frameNow = performance.now(),
  ): SelectedVehiclePosition | null {
    if (!selectedVehicleId) return null;
    const v = vehicles.find((item) => item.vehicleId === selectedVehicleId);
    if (!v || v.latitude === null || v.longitude === null) return null;

    const wallNow = Date.now();
    const normCategory = normalizeBusType(v.rawServiceType ?? v.busCategory, {
      electric: v.busCategory === 'electric',
    });
    const serviceLabel = v.serviceNumber ?? v.registrationNumber ?? '';
    const st = this.states.get(selectedVehicleId);
    if (!st) {
      if (activeRoute) {
        const geom =
          activeRoute.geometry.length >= 2
            ? activeRoute.geometry
            : activeRoute.stops.map((s) => [s.longitude, s.latitude] as [number, number]);
        if (geom.length >= 2) {
          const m = matchPointToRouteDirectional(v.longitude, v.latitude, v.bearing, geom, true);
          if (m.matched) {
            return {
              vehicleId: v.vehicleId,
              busCategory: normCategory,
              serviceLabel,
              longitude: m.longitude,
              latitude: m.latitude,
              gpsLongitude: v.longitude,
              gpsLatitude: v.latitude,
              bearing: m.bearing ?? v.bearing,
              isEstimatedMovement: false,
              isRoadMatched: true,
              arcLengthMeters: m.arcLengthMeters,
            };
          }
        }
      }
      return {
        vehicleId: v.vehicleId,
        busCategory: normCategory,
        serviceLabel,
        longitude: v.longitude,
        latitude: v.latitude,
        gpsLongitude: v.longitude,
        gpsLatitude: v.latitude,
        bearing: v.bearing,
        isEstimatedMovement: false,
        isRoadMatched: false,
        arcLengthMeters: null,
      };
    }

    if (st.isRoadMatched && st.orientedGeometry && st.arcLengths) {
      const stepped = computeStateArc(st, frameNow, wallNow);
      st.displayedArcMeters = stepped.arcMeters;
      const pt = sampleRouteAtDistance(st.orientedGeometry, st.arcLengths, stepped.arcMeters);
      const targetAngle = pt.bearing ?? st.targetBearing ?? st.gpsBearing;
      if (targetAngle !== null) {
        st.currentBearing =
          st.currentBearing !== null
            ? lerpAngleDeg(st.currentBearing, targetAngle, 0.28)
            : targetAngle;
      }
      return {
        vehicleId: v.vehicleId,
        busCategory: normCategory,
        serviceLabel,
        longitude: pt.longitude,
        latitude: pt.latitude,
        gpsLongitude: v.longitude,
        gpsLatitude: v.latitude,
        bearing: st.currentBearing ?? pt.bearing ?? v.bearing,
        isEstimatedMovement: stepped.isEstimated,
        isRoadMatched: true,
        arcLengthMeters: stepped.arcMeters,
      };
    }

    const rawProgress = Math.min(
      1,
      Math.max(0, (frameNow - st.fallbackStartPerfMs) / FALLBACK_TWEEN_MS),
    );
    const eased = 1 - Math.pow(1 - rawProgress, 2);
    const targetAngle = st.targetBearing ?? st.fallbackBearing ?? st.gpsBearing;
    if (targetAngle !== null) {
      st.currentBearing =
        st.currentBearing !== null
          ? lerpAngleDeg(st.currentBearing, targetAngle, rawProgress < 1 ? 0.25 : 1)
          : targetAngle;
    }
    return {
      vehicleId: v.vehicleId,
      busCategory: normCategory,
      serviceLabel,
      longitude: st.fallbackFromLon + (st.fallbackToLon - st.fallbackFromLon) * eased,
      latitude: st.fallbackFromLat + (st.fallbackToLat - st.fallbackFromLat) * eased,
      gpsLongitude: v.longitude,
      gpsLatitude: v.latitude,
      bearing: st.currentBearing ?? v.bearing ?? st.fallbackBearing,
      isEstimatedMovement: v.freshness === 'fresh' && rawProgress < 1,
      isRoadMatched: false,
      arcLengthMeters: null,
    };
  }

  sampleFrame(
    vehicles: VehicleObservation[],
    selectedVehicleId: string | null,
    activeRoute: RouteDetail | null,
    frameNow = performance.now(),
  ): LiveRenderSnapshot {
    const wallNow = Date.now();
    const features: GeoJSON.Feature<GeoJSON.Point>[] = [];
    let hasActiveMotion = false;
    let movingRoadCount = 0;
    let selectedPosition: SelectedVehiclePosition | null = null;

    for (const v of vehicles) {
      if (v.latitude === null || v.longitude === null) continue;
      const st = this.states.get(v.vehicleId);

      let lon = v.longitude;
      let lat = v.latitude;
      let bearing = v.bearing;
      let isEstimatedMovement = false;
      let isRoadMatched = false;
      let arcLengthMeters: number | null = null;

      if (st) {
        if (st.isRoadMatched && st.orientedGeometry && st.arcLengths) {
          const stepped = computeStateArc(st, frameNow, wallNow);
          st.displayedArcMeters = stepped.arcMeters;
          arcLengthMeters = stepped.arcMeters;
          isRoadMatched = true;
          isEstimatedMovement = stepped.isEstimated;
          if (stepped.isEstimated || st.canExtrapolate) {
            hasActiveMotion = true;
            movingRoadCount += 1;
          }

          const pt = sampleRouteAtDistance(
            st.orientedGeometry,
            st.arcLengths,
            stepped.arcMeters,
          );
          lon = pt.longitude;
          lat = pt.latitude;
          const targetAngle = pt.bearing ?? st.targetBearing ?? st.gpsBearing;
          if (targetAngle !== null) {
            st.currentBearing =
              st.currentBearing !== null
                ? lerpAngleDeg(st.currentBearing, targetAngle, 0.28)
                : targetAngle;
            bearing = st.currentBearing;
          }
        } else {
          const rawProgress = Math.min(
            1,
            Math.max(0, (frameNow - st.fallbackStartPerfMs) / FALLBACK_TWEEN_MS),
          );
          const active = v.freshness === 'fresh' && rawProgress < 1;
          if (active) {
            hasActiveMotion = true;
            isEstimatedMovement = true;
          }
          const eased = 1 - Math.pow(1 - rawProgress, 2);
          lon = st.fallbackFromLon + (st.fallbackToLon - st.fallbackFromLon) * eased;
          lat = st.fallbackFromLat + (st.fallbackToLat - st.fallbackFromLat) * eased;
          const targetAngle = st.targetBearing ?? st.fallbackBearing ?? bearing;
          if (targetAngle !== null) {
            st.currentBearing =
              st.currentBearing !== null
                ? lerpAngleDeg(st.currentBearing, targetAngle, active ? 0.25 : 1)
                : targetAngle;
            bearing = st.currentBearing;
          }
        }
      } else if (activeRoute && v.vehicleId === selectedVehicleId) {
        const geom =
          activeRoute.geometry.length >= 2
            ? activeRoute.geometry
            : activeRoute.stops.map((s) => [s.longitude, s.latitude] as [number, number]);
        if (geom.length >= 2) {
          const m = matchPointToRouteDirectional(v.longitude, v.latitude, v.bearing, geom, true);
          if (m.matched) {
            lon = m.longitude;
            lat = m.latitude;
            arcLengthMeters = m.arcLengthMeters;
            isRoadMatched = true;
            if (m.bearing !== null) bearing = m.bearing;
          }
        }
      }

      const normCategory = normalizeBusType(v.rawServiceType ?? v.busCategory, {
        electric: v.busCategory === 'electric',
      });
      const serviceLabel = v.serviceNumber ?? v.registrationNumber ?? '';
      const categoryLabel =
        normCategory === 'unclassified' ? 'APSRTC' : getBusCategory(normCategory, 'en');
      const iconId = getBusIconIdForCategory(normCategory);

      if (v.vehicleId === selectedVehicleId) {
        selectedPosition = {
          vehicleId: v.vehicleId,
          busCategory: normCategory,
          serviceLabel,
          longitude: lon,
          latitude: lat,
          gpsLongitude: v.longitude,
          gpsLatitude: v.latitude,
          bearing,
          isEstimatedMovement,
          isRoadMatched,
          arcLengthMeters,
        };
      }

      features.push({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [lon, lat],
        },
        properties: {
          vehicleId: v.vehicleId,
          busCategory: normCategory,
          iconId,
          categoryLabel,
          serviceBadge: serviceLabel ? `${categoryLabel} · ${serviceLabel}` : categoryLabel,
          freshness: v.freshness,
          bearing: bearing ?? 0,
          hasBearing: bearing !== null,
          isSelected: v.vehicleId === selectedVehicleId,
          isEstimatedMovement,
          isRoadMatched,
          serviceNumber: serviceLabel || v.vehicleId,
        },
      });
    }

    return {
      geoJson: { type: 'FeatureCollection', features },
      hasActiveMotion,
      movingRoadCount,
      selectedPosition,
    };
  }
}

function computeStateArc(
  state: VehicleMotionState,
  frameNow: number,
  wallNow: number,
): { arcMeters: number; isEstimated: boolean } {
  if (!state.canExtrapolate || !state.arcLengths) {
    return { arcMeters: state.displayedArcMeters, isEstimated: false };
  }

  const elapsedSec = Math.max(0, (frameNow - state.anchorPerfMs) / 1000);
  const gpsAgeSec = Number.isFinite(state.observedEpochMs)
    ? Math.max(0, (wallNow - state.observedEpochMs) / 1000)
    : Infinity;

  if (elapsedSec > MAX_EXTRAPOLATION_WINDOW_SEC || gpsAgeSec > MAX_GPS_AGE_SEC) {
    return { arcMeters: state.displayedArcMeters, isEstimated: false };
  }

  const rawAdvance = Math.min(MAX_EXTRAPOLATION_METERS, state.velocityMs * elapsedSec);
  const blendDecay =
    state.blendOffsetMeters !== 0
      ? state.blendOffsetMeters * Math.exp(-elapsedSec / CORRECTION_TAU_SEC)
      : 0;

  const candidateArc = state.anchorArcMeters + rawAdvance + blendDecay;
  const monotonicArc = Math.max(state.displayedArcMeters, candidateArc);
  const clampedArc = Math.min(state.routeTotalMeters, monotonicArc);

  const isEstimated =
    clampedArc > state.anchorArcMeters + 0.5 && clampedArc < state.routeTotalMeters - 1;

  return { arcMeters: clampedArc, isEstimated };
}

/**
 * Feeds new GPS observations into a shared VehicleMotionEngine instance.
 */
export function updateVehiclePosition(
  engine: VehicleMotionEngine,
  vehicles: VehicleObservation[],
  selectedVehicleId: string | null,
  activeRoute: RouteDetail | null,
  allowExtrapolation = true,
): boolean {
  return engine.ingest(vehicles, selectedVehicleId, activeRoute, allowExtrapolation);
}

/**
 * Samples the current animation frame from a VehicleMotionEngine instance.
 */
export function animateVehicle(
  engine: VehicleMotionEngine,
  vehicles: VehicleObservation[],
  selectedVehicleId: string | null,
  activeRoute: RouteDetail | null,
  frameNow = performance.now(),
): LiveRenderSnapshot {
  return engine.sampleFrame(vehicles, selectedVehicleId, activeRoute, frameNow);
}
