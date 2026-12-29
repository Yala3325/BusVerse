import { describe, expect, it } from 'vitest';
import type { VehicleObservation } from '@/types/transit';
import { projectVehiclesTo3D } from '@/utils/geo3d';
import { getCategoryLabel, t, type TranslationKey } from '@/utils/i18n';
import { computeTripProgress, computeRouteArcLengths, matchPointToRoute, splitRouteAtDistance } from '@/utils/roadMatch';
import { filterVehicles } from '@/utils/vehicleFilters';
import { VehicleMotionEngine } from '@/utils/vehicleMotion';

const SAMPLE_VEHICLES: VehicleObservation[] = [
  {
    vehicleId: 'v1',
    registrationNumber: 'AP39Z0824',
    tripId: 'ICP2_1',
    routeId: 'icp2-ichapuram-ramachandrapuram',
    serviceNumber: 'ICP2',
    busCategory: 'super_luxury',
    ac: false,
    depot: 'ICHAPURAM',
    latitude: 19.0493,
    longitude: 84.63491,
    bearing: 44.7,
    speedKmh: 56.0,
    observedAt: '2026-12-28T10:20:22+00:00',
    receivedAt: '2026-12-28T10:22:37+00:00',
    freshness: 'fresh',
    currentStatus: 'IN_TRANSIT_TO',
    currentStopSequence: 29,
    upcomingStopId: '5331',
    upcomingStopDelaySec: 0,
    upcomingEtaAt: null,
    etaSource: null,
  },
  {
    vehicleId: 'v2',
    registrationNumber: null,
    tripId: null,
    routeId: null,
    serviceNumber: null,
    busCategory: 'unclassified',
    ac: null,
    depot: null,
    latitude: null,
    longitude: null,
    bearing: null,
    speedKmh: null,
    observedAt: null,
    receivedAt: '2026-12-28T10:22:37+00:00',
    freshness: 'unavailable',
    currentStatus: null,
    currentStopSequence: null,
    upcomingStopId: null,
    upcomingStopDelaySec: null,
    upcomingEtaAt: null,
    etaSource: null,
  },
];

describe('BusVerse core frontend utilities', () => {
  it('filters vehicles by search query, category, and GPS freshness', () => {
    expect(
      filterVehicles(SAMPLE_VEHICLES, { query: 'AP39Z', categories: [], freshness: 'all' }),
    ).toHaveLength(1);

    expect(
      filterVehicles(SAMPLE_VEHICLES, {
        query: '',
        categories: ['super_luxury'],
        freshness: 'fresh',
      }),
    ).toHaveLength(1);

    expect(
      filterVehicles(SAMPLE_VEHICLES, {
        query: '',
        categories: ['garuda'],
        freshness: 'all',
      }),
    ).toHaveLength(0);
  });

  it('projects only vehicles with genuine GPS coordinates into 3D space', () => {
    const projected = projectVehiclesTo3D(SAMPLE_VEHICLES, 'v1');
    expect(projected.anchor?.vehicleId).toBe('v1');
    expect(projected.items).toHaveLength(1);
    expect(projected.items[0].x).toBe(0);
    expect(projected.items[0].z).toBe(0);
  });

  it('maintains bilingual English and Telugu parity', () => {
    const keys: TranslationKey[] = [
      'brandName',
      'tagline',
      'feedUnavailable',
      'illustrative3dBadge',
      'mlDelayTitle',
      'mlDelayAwaiting',
      'mlDelayFailedGate',
      'mlDelayMissingDeps',
      'recenter3d',
    ];
    for (const key of keys) {
      expect(t('en', key).length).toBeGreaterThan(0);
      expect(t('te', key).length).toBeGreaterThan(0);
    }
    expect(getCategoryLabel('te', 'pallevelugu')).toBe('పల్లెవెలుగు');
  });

  it('snaps nearby GPS points onto verified route geometry and computes progress', () => {
    const snapped = matchPointToRoute(80.648, 16.5066, [
      [80.64, 16.5062],
      [80.66, 16.5062],
    ]);
    expect(snapped.matched).toBe(true);
    expect(snapped.latitude).toBeCloseTo(16.5062, 4);

    const progress = computeTripProgress(
      [
        { stopId: 's1', stopName: 'A', stopSequence: 1, latitude: 16.5, longitude: 80.6, arrivalTime: '08:00', departureTime: '08:00' },
        { stopId: 's2', stopName: 'B', stopSequence: 2, latitude: 16.51, longitude: 80.61, arrivalTime: '08:15', departureTime: '08:15' },
        { stopId: 's3', stopName: 'C', stopSequence: 3, latitude: 16.52, longitude: 80.62, arrivalTime: '08:30', departureTime: '08:30' },
      ],
      2,
      's2',
    );
    expect(progress.currentIndex).toBe(1);
    expect(progress.progressPct).toBe(50);
  });

  it('splits verified route geometry into completed and upcoming segments', () => {
    const geom: Array<[number, number]> = [
      [80.6, 16.5],
      [80.61, 16.5],
      [80.62, 16.5],
    ];
    const arc = computeRouteArcLengths(geom);
    const mid = arc[1];
    const split = splitRouteAtDistance(geom, arc, mid);
    expect(split.completed.length).toBeGreaterThanOrEqual(2);
    expect(split.upcoming.length).toBeGreaterThanOrEqual(2);
  });

  it('stops motion when GPS is stale and prevents unrealistic teleport jumps', () => {
    const engine = new VehicleMotionEngine();
    const baseBus = SAMPLE_VEHICLES[0];
    engine.ingest([baseBus], null, null);

    // Unrealistic >2.5 km jump within one poll should snap cleanly without active tweening
    const farJump = {
      ...baseBus,
      latitude: 17.5,
      longitude: 83.2,
      observedAt: '2026-12-28T10:20:45+00:00',
    };
    const tweenAfterJump = engine.ingest([farJump], null, null);
    expect(tweenAfterJump).toBe(false);

    // Stale feed stops animation cleanly
    const staleBus = {
      ...farJump,
      freshness: 'stale' as const,
      latitude: 17.501,
      observedAt: '2026-12-28T10:21:10+00:00',
    };
    const tweenWhenStale = engine.ingest([staleBus], null, null);
    expect(tweenWhenStale).toBe(false);
  });

  it('advances moving buses continuously along curved route geometry and rotates bearing', () => {
    const engine = new VehicleMotionEngine();
    const nowIso = new Date().toISOString();
    const movingBus: VehicleObservation = {
      ...SAMPLE_VEHICLES[0],
      latitude: 16.5,
      longitude: 80.6,
      bearing: 90,
      speedKmh: 54, // 15 m/s
      observedAt: nowIso,
      freshness: 'fresh',
    };
    const curvedRoute = {
      route: {
        routeId: movingBus.routeId!,
        shortName: 'ICP2',
        longName: 'Curve Test',
        routeDesc: '',
        tripCount: 1,
      },
      sampleTripId: movingBus.tripId,
      headsign: null,
      geometry: [
        [80.6, 16.5],
        [80.605, 16.5], // ~533m East (bearing ~90)
        [80.605, 16.51], // ~1111m North (bearing ~0)
      ] as Array<[number, number]>,
      stops: [],
      scheduleSource: 'official_schedule',
    };

    const t0 = performance.now();
    const active = engine.ingest([movingBus], movingBus.vehicleId, curvedRoute);
    expect(active).toBe(true);

    // 10 seconds later at 15 m/s (~150m East):
    const snap10 = engine.sampleFrame([movingBus], movingBus.vehicleId, curvedRoute, t0 + 10000);
    expect(snap10.selectedPosition?.isEstimatedMovement).toBe(true);
    expect(snap10.selectedPosition?.gpsLongitude).toBe(80.6);
    expect(snap10.selectedPosition?.longitude).toBeGreaterThan(80.6008);
    expect(snap10.selectedPosition?.bearing).toBeCloseTo(90, 0);

    // Stationary bus (0 km/h) must not extrapolate
    const stoppedBus = { ...movingBus, vehicleId: 'v-stopped', speedKmh: 0 };
    const stoppedActive = engine.ingest([stoppedBus], stoppedBus.vehicleId, curvedRoute);
    expect(stoppedActive).toBe(false);
  });
});
