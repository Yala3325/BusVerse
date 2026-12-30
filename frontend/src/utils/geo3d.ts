import type { BusCategory, GpsFreshness, RouteDetail, VehicleObservation } from '@/types/transit';

const METERS_PER_DEG_LAT = 111_132;
const SCENE_SCALE = 0.04; // 1 scene unit = 25 meters
const MAX_SCENE_RADIUS_UNITS = 180; // ~4.5 km local radius around focused bus

export interface ProjectedBus3D {
  vehicle: VehicleObservation;
  x: number;
  z: number;
  yawRad: number;
  bodyColor: string;
  beaconColor: string;
}

export interface ProjectedRoadSegment3D {
  midX: number;
  midZ: number;
  length: number;
  yawRad: number;
}

export interface ProjectedStop3D {
  stopId: string;
  stopName: string;
  x: number;
  z: number;
}

const CATEGORY_COLORS: Record<BusCategory, string> = {
  pallevelugu: '#16A34A',
  express: '#0952D9',
  ultra_deluxe: '#7C3AED',
  super_luxury: '#F97316',
  indra: '#00C6D7',
  garuda: '#4F46E5',
  garuda_plus: '#4338CA',
  amaravathi: '#D97706',
  night_rider: '#102442',
  metro_express: '#0284C7',
  city_ordinary: '#0D9488',
  vennela: '#6D28D9',
  dolphin_cruise: '#1D4ED8',
  metro_luxury: '#059669',
  electric: '#059669',
  unclassified: '#64748B',
};

const FRESHNESS_COLORS: Record<GpsFreshness, string> = {
  fresh: '#14B8A6',
  stale: '#F59E0B',
  unavailable: '#EF4444',
};

function projectPoint(
  lat: number,
  lon: number,
  anchorLat: number,
  anchorLon: number,
  cosLat: number,
): { x: number; z: number } {
  const dxMeters = (lon - anchorLon) * METERS_PER_DEG_LAT * cosLat;
  const dzMeters = -(lat - anchorLat) * METERS_PER_DEG_LAT;
  return { x: dxMeters * SCENE_SCALE || 0, z: dzMeters * SCENE_SCALE || 0 };
}

/**
 * Projects genuine WGS84 coordinates around an anchor bus/origin into local 3D scene units,
 * including verified route geometry road segments and stops when available.
 */
export function projectVehiclesTo3D(
  vehicles: VehicleObservation[],
  selectedVehicleId: string | null,
  routeOverlay: RouteDetail | null = null,
): {
  anchor: VehicleObservation | null;
  items: ProjectedBus3D[];
  roadSegments: ProjectedRoadSegment3D[];
  stops3D: ProjectedStop3D[];
} {
  const withCoords = vehicles.filter(
    (v): v is VehicleObservation & { latitude: number; longitude: number } =>
      v.latitude !== null && v.longitude !== null,
  );
  if (withCoords.length === 0) {
    return { anchor: null, items: [], roadSegments: [], stops3D: [] };
  }

  const anchor =
    withCoords.find((v) => v.vehicleId === selectedVehicleId) ??
    withCoords.find((v) => v.freshness === 'fresh') ??
    withCoords[0];

  const cosLat = Math.cos((anchor.latitude * Math.PI) / 180);
  const projected: Array<{ distSq: number; item: ProjectedBus3D }> = [];

  for (const v of withCoords) {
    const { x, z } = projectPoint(v.latitude, v.longitude, anchor.latitude, anchor.longitude, cosLat);
    const distSq = x * x + z * z;
    if (distSq > MAX_SCENE_RADIUS_UNITS * MAX_SCENE_RADIUS_UNITS) {
      continue;
    }

    const bearingDeg = v.bearing ?? 0;
    projected.push({
      distSq,
      item: {
        vehicle: v,
        x,
        z,
        yawRad: -((bearingDeg * Math.PI) / 180),
        bodyColor: CATEGORY_COLORS[v.busCategory],
        beaconColor: FRESHNESS_COLORS[v.freshness],
      },
    });
  }

  projected.sort((a, b) => a.distSq - b.distSq);

  const roadSegments: ProjectedRoadSegment3D[] = [];
  const stops3D: ProjectedStop3D[] = [];

  if (routeOverlay) {
    const rawLine =
      routeOverlay.geometry.length >= 2
        ? routeOverlay.geometry
        : routeOverlay.stops.map((s) => [s.longitude, s.latitude] as [number, number]);

    for (let i = 0; i < rawLine.length - 1; i++) {
      const [lonA, latA] = rawLine[i];
      const [lonB, latB] = rawLine[i + 1];
      const a = projectPoint(latA, lonA, anchor.latitude, anchor.longitude, cosLat);
      const b = projectPoint(latB, lonB, anchor.latitude, anchor.longitude, cosLat);
      if (
        Math.hypot(a.x, a.z) > MAX_SCENE_RADIUS_UNITS * 1.4 &&
        Math.hypot(b.x, b.z) > MAX_SCENE_RADIUS_UNITS * 1.4
      ) {
        continue;
      }
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const length = Math.hypot(dx, dz);
      if (length < 0.2) continue;
      roadSegments.push({
        midX: (a.x + b.x) / 2,
        midZ: (a.z + b.z) / 2,
        length: length + 0.6,
        yawRad: Math.atan2(-dx, -dz),
      });
    }

    for (const stop of routeOverlay.stops) {
      const pt = projectPoint(stop.latitude, stop.longitude, anchor.latitude, anchor.longitude, cosLat);
      if (Math.hypot(pt.x, pt.z) <= MAX_SCENE_RADIUS_UNITS) {
        stops3D.push({
          stopId: stop.stopId,
          stopName: stop.stopName,
          x: pt.x,
          z: pt.z,
        });
      }
    }
  }

  return {
    anchor,
    items: projected.slice(0, 24).map((entry) => entry.item),
    roadSegments,
    stops3D,
  };
}

export function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}
