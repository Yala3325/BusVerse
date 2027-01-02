/**
 * Shared APSRTC GTFS-RT ingestion, validation, normalization, failover, and caching
 * helpers for Vercel Serverless Functions (zero Render dependency, ₹0 free-tier).
 */

export const APPROVED_UPSTREAM_URLS = {
  vehiclePositions: 'https://maps.reclaim.city/apsrtc/rt/vehicle_positions.json',
  tripUpdates: 'https://maps.reclaim.city/apsrtc/rt/trip_updates.json',
  vehiclesInfo: 'https://maps.reclaim.city/apsrtc/rt/vehicles_info.json',
  status: 'https://maps.reclaim.city/apsrtc/rt/status.json',
  restFailover: 'https://api.reclaim.city/transit/v1/buses?system=apsrtc',
} as const;

export const PROVIDER_ATTRIBUTION =
  'APSRTC Live Track via reclaim.city (ODbL v1.0 / DbCL v1.0)';
export const CACHE_TTL_SECONDS = 20;
export const STALE_REVALIDATE_SECONDS = 25;
export const EDGE_CACHE_HEADER = `public, s-maxage=${CACHE_TTL_SECONDS}, stale-while-revalidate=${STALE_REVALIDATE_SECONDS}`;

const FRESH_THRESHOLD_SEC = 180;
const STALE_THRESHOLD_SEC = 600;
const REQUEST_TIMEOUT_MS = 8500;
const MIN_LAT = 8.0;
const MAX_LAT = 25.0;
const MIN_LON = 73.0;
const MAX_LON = 89.0;

export type GpsFreshness = 'fresh' | 'stale' | 'unavailable';
export type FeedState = 'online' | 'degraded' | 'unavailable';
export type FeedSourceKind = 'primary' | 'failover' | 'cache' | 'none';
export type BusCategory =
  | 'pallevelugu'
  | 'express'
  | 'ultra_deluxe'
  | 'super_luxury'
  | 'indra'
  | 'garuda'
  | 'garuda_plus'
  | 'amaravathi'
  | 'night_rider'
  | 'metro_express'
  | 'city_ordinary'
  | 'vennela'
  | 'dolphin_cruise'
  | 'metro_luxury'
  | 'electric'
  | 'unclassified';

const CATEGORY_KEYWORDS: ReadonlyArray<readonly [string, BusCategory]> = [
  ['GARUDA PLUS', 'garuda_plus'],
  ['GARUDA-PLUS', 'garuda_plus'],
  ['GARUDA', 'garuda'],
  ['AMARAVATHI', 'amaravathi'],
  ['AMARAVATI', 'amaravathi'],
  ['VENNELA', 'vennela'],
  ['DOLPHIN CRUISE', 'dolphin_cruise'],
  ['DOLPHIN', 'dolphin_cruise'],
  ['INDRA', 'indra'],
  ['METRO LUXURY', 'metro_luxury'],
  ['GREEN METRO', 'metro_luxury'],
  ['METRO EXPRESS', 'metro_express'],
  ['METRO DELUXE', 'metro_express'],
  ['CITY ORDINARY', 'city_ordinary'],
  ['NIGHT RIDER', 'night_rider'],
  ['NIGHTRIDER', 'night_rider'],
  ['SUPER LUXURY', 'super_luxury'],
  ['SUPERLUXURY', 'super_luxury'],
  ['ULTRA DELUXE', 'ultra_deluxe'],
  ['DELUXE', 'ultra_deluxe'],
  ['PALLE VELUGU', 'pallevelugu'],
  ['PALLEVELUGU', 'pallevelugu'],
  ['TELUGU VELUGU', 'pallevelugu'],
  ['GREEN SAPTAGIRI', 'electric'],
  ['ELECTRIC', 'electric'],
  ['EV ', 'electric'],
  ['EXPRESS', 'express'],
];

export interface CompactVehicleRecord {
  vehicleId: string;
  registrationNumber?: string;
  tripId?: string;
  routeId?: string;
  startDate?: string;
  scheduleRelationship?: string;
  occupancyStatus?: string;
  isPassengerService?: boolean;
  serviceNumber?: string;
  busCategory: BusCategory;
  rawServiceType?: string;
  ac?: boolean;
  lowFloor?: boolean;
  operator?: string;
  vehicleStatus?: string;
  depot?: string;
  seatsFree?: number;
  seatsTotal?: number;
  routeOrigin?: string;
  routeDestination?: string;
  latitude: number | null;
  longitude: number | null;
  bearing: number | null;
  speedKmh: number | null;
  observedAt: string | null;
  freshness: GpsFreshness;
  currentStatus?: string;
  currentStopSequence?: number;
  upcomingStopId?: string;
  upcomingStopName?: string;
  upcomingStopDelaySec?: number;
  upcomingEtaAt?: string;
  etaSource?: 'provider_estimate';
}

export interface LiveFeedStatus {
  state: FeedState;
  provider: string;
  sourceUrl: string;
  activeSource: FeedSourceKind;
  usingCachedSnapshot: boolean;
  fetchedAt: string;
  latestFixAt: string | null;
  cacheTtlSeconds: number;
  cacheAgeSeconds: number;
  dataFreshness: GpsFreshness;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  reportedVehicleCount: number;
  freshVehicleCount: number;
  staleVehicleCount: number;
  unavailableVehicleCount: number;
  newestFixAgeSeconds: number | null;
  payloadBytes?: number;
  lastErrorCode?: string | null;
  message: string | null;
}

export interface LiveVehiclesEnvelope {
  status: LiveFeedStatus;
  vehicles: CompactVehicleRecord[];
}

interface TripUpdateSummary {
  stopId?: string;
  delay?: number;
  etaEpoch?: number;
  scheduleRelationship?: string;
  startDate?: string;
  skippedStopIds?: string[];
  skippedStopSequences?: number[];
}

export interface NormalizedTripUpdate {
  tripId?: string;
  startDate?: string;
  scheduleRelationship?: string;
  vehicleId?: string;
  upcomingStopId?: string;
  delaySeconds?: number;
  etaAt?: string;
  skippedStopIds?: string[];
  skippedStopSequences?: number[];
}

class UpstreamHttpError extends Error {
  status: number;
  code: string;
  retryAfterSec?: number;

  constructor(status: number, code: string, message: string, retryAfterSec?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

// Ephemeral warm-instance coalescing & short-lived fallback only (never durable global state).
const inflightMap = new Map<string, Promise<unknown>>();
let warmVehiclesSnapshot: {
  envelope: LiveVehiclesEnvelope;
  storedAtMs: number;
} | null = null;
let warmTripUpdatesSnapshot: {
  data: Record<string, unknown>;
  storedAtMs: number;
} | null = null;
let warmVehicleInfoSnapshot: {
  data: Record<string, unknown>;
  storedAtMs: number;
} | null = null;

function singleFlight<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inflightMap.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const created = fn().finally(() => {
    inflightMap.delete(key);
  });
  inflightMap.set(key, created);
  return created;
}

function parseEpochSeconds(raw: unknown): number | null {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null;
  if (typeof raw === 'string') {
    const clean = raw.trim();
    if (!clean) return null;
    const num = Number(clean);
    if (Number.isFinite(num) && num > 0) {
      return num > 1e12 ? num * 0.001 : num;
    }
    const parsedIso = Date.parse(clean);
    return Number.isFinite(parsedIso) && parsedIso > 0 ? parsedIso * 0.001 : null;
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw > 1e12 ? raw * 0.001 : raw;
  }
  return null;
}

function epochToIso(epochSec: number): string {
  return new Date(epochSec * 1000).toISOString();
}

function isValidCoordinate(lat: unknown, lon: unknown): boolean {
  if (typeof lat !== 'number' || typeof lon !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (lat === 0 && lon === 0) return false;
  return lat >= MIN_LAT && lat <= MAX_LAT && lon >= MIN_LON && lon <= MAX_LON;
}

export function classifyFreshness(
  observedEpochSec: number | null,
  referenceEpochSec: number,
  hasValidCoords: boolean,
): GpsFreshness {
  if (!hasValidCoords || observedEpochSec === null) return 'unavailable';
  const ageSec = referenceEpochSec - observedEpochSec;
  if (ageSec < -120) return 'unavailable';
  if (ageSec <= FRESH_THRESHOLD_SEC) return 'fresh';
  if (ageSec <= STALE_THRESHOLD_SEC) return 'stale';
  return 'unavailable';
}

const VERIFIED_AC_CATEGORIES: ReadonlySet<BusCategory> = new Set([
  'indra',
  'garuda',
  'garuda_plus',
  'amaravathi',
  'vennela',
  'dolphin_cruise',
  'metro_luxury',
  'electric',
]);

function mapBusCategory(info: Record<string, unknown> | undefined): BusCategory {
  if (!info) return 'unclassified';
  const joined = [info.service, info.bus_type, info.type, info.category, info.service_type, info.coach]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ')
    .toUpperCase()
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ');
  for (const [keyword, cat] of CATEGORY_KEYWORDS) {
    if (joined.includes(keyword)) return cat;
  }
  if (info.electric === true) return 'electric';
  return 'unclassified';
}

function inferVerifiedAc(info: Record<string, unknown> | undefined, category: BusCategory): boolean | undefined {
  if (!info) return undefined;
  if (typeof info.ac === 'boolean') return info.ac;
  if (VERIFIED_AC_CATEGORIES.has(category)) return true;
  if (
    category === 'pallevelugu' ||
    category === 'express' ||
    category === 'ultra_deluxe' ||
    category === 'super_luxury' ||
    category === 'metro_express' ||
    category === 'city_ordinary'
  ) {
    return false;
  }
  return undefined;
}

function parseRetryAfter(headerVal: string | null): number | undefined {
  if (!headerVal) return undefined;
  const seconds = Number(headerVal);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
  const dateMs = Date.parse(headerVal);
  if (Number.isFinite(dateMs)) {
    return Math.max(1, Math.ceil((dateMs - Date.now()) / 1000));
  }
  return undefined;
}

function isApprovedUpstreamUrl(url: string): boolean {
  return (Object.values(APPROVED_UPSTREAM_URLS) as readonly string[]).includes(url);
}

async function fetchJsonStrict(url: string, retries = 1): Promise<unknown> {
  if (!isApprovedUpstreamUrl(url)) {
    throw new UpstreamHttpError(403, 'forbidden_upstream', 'URL not in approved APSRTC allowlist');
  }

  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const resp = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'BusVerse-Serverless/2.0',
        },
      });
      if (!resp.ok) {
        const retryAfter = parseRetryAfter(resp.headers.get('retry-after'));
        const retryable = [408, 425, 429, 500, 502, 503, 504].includes(resp.status);
        const err = new UpstreamHttpError(
          resp.status,
          `http_${resp.status}`,
          `Upstream returned HTTP ${resp.status}`,
          retryAfter,
        );
        if (!retryable || attempt === retries) throw err;
        lastErr = err;
      } else {
        try {
          return await resp.json();
        } catch {
          throw new UpstreamHttpError(502, 'invalid_json', 'Upstream returned malformed JSON');
        }
      }
    } catch (err) {
      if (err instanceof UpstreamHttpError && ![408, 425, 429, 500, 502, 503, 504].includes(err.status)) {
        throw err;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        lastErr = new UpstreamHttpError(504, 'timeout', 'Upstream GPS feed timed out');
      } else if (err instanceof UpstreamHttpError) {
        lastErr = err;
      } else {
        lastErr = new UpstreamHttpError(502, 'network_error', err instanceof Error ? err.message : 'Fetch error');
      }
      if (attempt === retries) throw lastErr;
    } finally {
      clearTimeout(timer);
    }

    const jitter = Math.floor(Math.random() * 200);
    await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1) + jitter));
  }

  throw lastErr;
}

export function extractVehiclesInfoMap(raw: unknown): Record<string, Record<string, unknown>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const root =
    obj.v && typeof obj.v === 'object' && !Array.isArray(obj.v)
      ? (obj.v as Record<string, unknown>)
      : obj.vehicles && typeof obj.vehicles === 'object' && !Array.isArray(obj.vehicles)
        ? (obj.vehicles as Record<string, unknown>)
        : obj;

  const clean: Record<string, Record<string, unknown>> = {};
  for (const [k, v] of Object.entries(root)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      clean[k] = v as Record<string, unknown>;
    }
  }
  return clean;
}

export function indexTripUpdates(raw: unknown): Map<string, TripUpdateSummary> {
  const map = new Map<string, TripUpdateSummary>();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return map;
  const entities = (raw as { entity?: unknown }).entity;
  if (!Array.isArray(entities)) return map;

  for (const entity of entities) {
    if (!entity || typeof entity !== 'object') continue;
    const tu = (entity as { tripUpdate?: unknown }).tripUpdate;
    if (!tu || typeof tu !== 'object') continue;

    const trip = (tu as { trip?: Record<string, unknown> }).trip;
    const veh = (tu as { vehicle?: Record<string, unknown> }).vehicle;
    const scheduleRelationship =
      typeof trip?.scheduleRelationship === 'string' && trip.scheduleRelationship
        ? trip.scheduleRelationship.toUpperCase()
        : 'SCHEDULED';
    const startDate =
      typeof trip?.startDate === 'string' && trip.startDate ? trip.startDate : undefined;

    const stopUpdatesRaw = (tu as { stopTimeUpdate?: unknown }).stopTimeUpdate;
    const stopUpdates = Array.isArray(stopUpdatesRaw) ? stopUpdatesRaw : [];
    if (scheduleRelationship !== 'CANCELED' && stopUpdates.length === 0) continue;

    const skippedStopIds: string[] = [];
    const skippedStopSequences: number[] = [];
    let firstStop: Record<string, unknown> | null = null;

    for (const su of stopUpdates) {
      if (!su || typeof su !== 'object') continue;
      const suRec = su as Record<string, unknown>;
      const suRel =
        typeof suRec.scheduleRelationship === 'string'
          ? suRec.scheduleRelationship.toUpperCase()
          : 'SCHEDULED';
      if (suRel === 'SKIPPED') {
        if (suRec.stopId != null) skippedStopIds.push(String(suRec.stopId));
        if (typeof suRec.stopSequence === 'number') skippedStopSequences.push(suRec.stopSequence);
        continue;
      }
      if (!firstStop) firstStop = suRec;
    }

    const arrival =
      firstStop?.arrival && typeof firstStop.arrival === 'object'
        ? (firstStop.arrival as Record<string, unknown>)
        : {};
    const departure =
      firstStop?.departure && typeof firstStop.departure === 'object'
        ? (firstStop.departure as Record<string, unknown>)
        : {};
    const delayVal =
      typeof arrival.delay === 'number' && Number.isFinite(arrival.delay)
        ? Math.round(arrival.delay)
        : typeof departure.delay === 'number' && Number.isFinite(departure.delay)
          ? Math.round(departure.delay)
          : undefined;
    const etaEpoch = (parseEpochSeconds(arrival.time) ?? parseEpochSeconds(departure.time)) ?? undefined;

    const summary: TripUpdateSummary = {
      stopId: firstStop?.stopId != null ? String(firstStop.stopId) : undefined,
      delay: delayVal,
      etaEpoch,
      scheduleRelationship,
      startDate,
      skippedStopIds,
      skippedStopSequences,
    };

    if (typeof trip?.tripId === 'string' && trip.tripId) {
      if (startDate) map.set(`tripdate:${trip.tripId}:${startDate}`, summary);
      map.set(`trip:${trip.tripId}`, summary);
    }
    if (typeof veh?.id === 'string' && veh.id) map.set(`veh:${veh.id}`, summary);
  }
  return map;
}

export function normalizeTripUpdatesList(raw: unknown, limit = 500): NormalizedTripUpdate[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new UpstreamHttpError(502, 'invalid_schema', 'Invalid trip_updates JSON payload');
  }
  const entities = (raw as { entity?: unknown }).entity;
  if (!Array.isArray(entities)) {
    throw new UpstreamHttpError(502, 'invalid_schema', 'trip_updates payload missing entity list');
  }

  const out: NormalizedTripUpdate[] = [];
  const seen = new Set<string>();
  const indexed = indexTripUpdates(raw);

  for (const entity of entities) {
    if (!entity || typeof entity !== 'object') continue;
    const tu = (entity as { tripUpdate?: Record<string, unknown> }).tripUpdate;
    if (!tu || typeof tu !== 'object') continue;
    const trip = tu.trip && typeof tu.trip === 'object' ? (tu.trip as Record<string, unknown>) : undefined;
    const veh = tu.vehicle && typeof tu.vehicle === 'object' ? (tu.vehicle as Record<string, unknown>) : undefined;
    const tripId = typeof trip?.tripId === 'string' && trip.tripId ? trip.tripId : undefined;
    const startDate = typeof trip?.startDate === 'string' && trip.startDate ? trip.startDate : undefined;
    const vehicleId = typeof veh?.id === 'string' && veh.id ? veh.id : undefined;
    const key = `${tripId ?? ''}:${startDate ?? ''}:${vehicleId ?? ''}`;
    if (seen.has(key)) continue;
    const match =
      (tripId && startDate ? indexed.get(`tripdate:${tripId}:${startDate}`) : undefined) ??
      (tripId ? indexed.get(`trip:${tripId}`) : undefined) ??
      (vehicleId ? indexed.get(`veh:${vehicleId}`) : undefined);
    if (!match) continue;
    seen.add(key);

    out.push({
      tripId,
      startDate,
      scheduleRelationship: match.scheduleRelationship,
      vehicleId,
      upcomingStopId: match.stopId,
      delaySeconds: match.delay,
      etaAt: match.etaEpoch ? epochToIso(match.etaEpoch) : undefined,
      skippedStopIds: match.skippedStopIds?.length ? match.skippedStopIds : undefined,
      skippedStopSequences: match.skippedStopSequences?.length ? match.skippedStopSequences : undefined,
    });
    if (out.length >= limit) break;
  }

  return out;
}

export function normalizePrimaryVehicles(
  positionsRaw: unknown,
  tripUpdatesRaw: unknown,
  vehiclesInfoRaw: unknown,
  statusRaw: unknown,
  referenceEpochSec = Date.now() / 1000,
): LiveVehiclesEnvelope {
  if (!positionsRaw || typeof positionsRaw !== 'object' || Array.isArray(positionsRaw)) {
    throw new UpstreamHttpError(502, 'invalid_schema', 'GTFS-RT payload root is not a JSON object');
  }
  const posObj = positionsRaw as Record<string, unknown>;
  if (posObj.error) {
    throw new UpstreamHttpError(502, 'upstream_error', `Upstream feed error: ${String(posObj.error)}`);
  }
  if (!Array.isArray(posObj.entity)) {
    throw new UpstreamHttpError(502, 'invalid_schema', 'GTFS-RT payload missing entity array');
  }

  const fetchedIso = epochToIso(referenceEpochSec);
  const tripIndex = indexTripUpdates(tripUpdatesRaw);
  const infoMap = extractVehiclesInfoMap(vehiclesInfoRaw);
  const statusObj =
    statusRaw && typeof statusRaw === 'object' && !Array.isArray(statusRaw)
      ? (statusRaw as Record<string, unknown>)
      : null;

  const vehicles: CompactVehicleRecord[] = [];
  let freshCount = 0;
  let staleCount = 0;
  let unavailableCount = 0;
  let newestFixEpoch: number | null = null;
  let validCoordCount = 0;

  for (const entity of posObj.entity) {
    if (!entity || typeof entity !== 'object') continue;
    const ent = entity as Record<string, unknown>;
    const vehWrap = ent.vehicle;
    if (!vehWrap || typeof vehWrap !== 'object') continue;
    const vw = vehWrap as Record<string, unknown>;
    const vehMeta =
      vw.vehicle && typeof vw.vehicle === 'object' ? (vw.vehicle as Record<string, unknown>) : {};

    const vehicleId = String(vehMeta.id ?? ent.id ?? '').trim();
    if (!vehicleId) continue;

    const pos = vw.position && typeof vw.position === 'object' ? (vw.position as Record<string, unknown>) : {};
    const validCoords = isValidCoordinate(pos.latitude, pos.longitude);
    if (validCoords) validCoordCount += 1;

    const obsEpoch = parseEpochSeconds(vw.timestamp);
    const freshness = classifyFreshness(obsEpoch, referenceEpochSec, validCoords);
    if (freshness === 'fresh') freshCount += 1;
    else if (freshness === 'stale') staleCount += 1;
    else unavailableCount += 1;

    if (obsEpoch !== null && (newestFixEpoch === null || obsEpoch > newestFixEpoch)) {
      newestFixEpoch = obsEpoch;
    }

    const bearing =
      typeof pos.bearing === 'number' && Number.isFinite(pos.bearing) ? Math.round(pos.bearing * 10) / 10 : null;
    const speedKmh =
      typeof pos.speed === 'number' && Number.isFinite(pos.speed) && pos.speed >= 0
        ? Math.round(pos.speed * 3.6 * 10) / 10
        : null;

    const tripMeta = vw.trip && typeof vw.trip === 'object' ? (vw.trip as Record<string, unknown>) : {};
    const tripId = typeof tripMeta.tripId === 'string' && tripMeta.tripId ? tripMeta.tripId : undefined;
    const routeId = typeof tripMeta.routeId === 'string' && tripMeta.routeId ? tripMeta.routeId : undefined;
    const startDate =
      typeof tripMeta.startDate === 'string' && tripMeta.startDate ? tripMeta.startDate : undefined;
    const tripSchedRel =
      typeof tripMeta.scheduleRelationship === 'string' && tripMeta.scheduleRelationship
        ? tripMeta.scheduleRelationship.toUpperCase()
        : undefined;
    const occupancyStatus =
      typeof vw.occupancyStatus === 'string' && vw.occupancyStatus ? vw.occupancyStatus : undefined;

    const infoRow = infoMap[vehicleId];
    const serviceRaw = infoRow?.route ?? infoRow?.service_number ?? infoRow?.route_number;
    const serviceNumber = typeof serviceRaw === 'string' && serviceRaw.trim() ? serviceRaw.trim() : undefined;

    const tuMatch =
      (tripId && startDate ? tripIndex.get(`tripdate:${tripId}:${startDate}`) : undefined) ??
      (tripId ? tripIndex.get(`trip:${tripId}`) : undefined) ??
      tripIndex.get(`veh:${vehicleId}`);
    const effSchedRel = tuMatch?.scheduleRelationship ?? tripSchedRel;
    const infoStatus = typeof infoRow?.status === 'string' ? infoRow.status.trim() : undefined;
    const isPassengerService =
      infoStatus !== 'in_depot' &&
      infoStatus !== 'no_trip' &&
      effSchedRel !== 'CANCELED' &&
      !(tripId === undefined && infoRow?.trip === 'none');
    let etaIso = tuMatch?.etaEpoch ? epochToIso(tuMatch.etaEpoch) : undefined;
    if (!etaIso && infoRow?.next_stop_at) {
      const parsedEta = parseEpochSeconds(infoRow.next_stop_at);
      if (parsedEta) etaIso = epochToIso(parsedEta);
    }

    const regRaw = vehMeta.licensePlate ?? vehMeta.label;
    const registration = typeof regRaw === 'string' && regRaw.trim() ? regRaw.trim() : undefined;

    const category = mapBusCategory(infoRow);
    const verifiedAc = inferVerifiedAc(infoRow, category);
    const rawSvc =
      typeof infoRow?.service === 'string' && infoRow.service.trim().length > 1
        ? infoRow.service.trim()
        : undefined;

    const record: CompactVehicleRecord = {
      vehicleId,
      busCategory: category,
      latitude: validCoords ? (pos.latitude as number) : null,
      longitude: validCoords ? (pos.longitude as number) : null,
      bearing,
      speedKmh,
      observedAt: obsEpoch !== null ? epochToIso(obsEpoch) : null,
      freshness,
    };

    if (
      rawSvc &&
      (rawSvc.toUpperCase().includes('SAPTAGIRI') ||
        rawSvc.toUpperCase().includes('AERO') ||
        rawSvc.toUpperCase().includes('GREEN METRO') ||
        rawSvc.toUpperCase().includes('ULTRA PALLEVELUGU'))
    ) {
      record.rawServiceType = rawSvc;
    }
    if (registration) record.registrationNumber = registration;
    if (tripId) record.tripId = tripId;
    if (routeId) record.routeId = routeId;
    if (startDate) record.startDate = startDate;
    if (effSchedRel) record.scheduleRelationship = effSchedRel;
    if (occupancyStatus) record.occupancyStatus = occupancyStatus;
    if (!isPassengerService) record.isPassengerService = false;
    if (serviceNumber) record.serviceNumber = serviceNumber;
    if (verifiedAc !== undefined) record.ac = verifiedAc;
    if (typeof infoRow?.seats_free === 'number' && Number.isInteger(infoRow.seats_free)) {
      record.seatsFree = infoRow.seats_free;
    }
    if (typeof infoRow?.seats === 'number' && Number.isInteger(infoRow.seats)) {
      record.seatsTotal = infoRow.seats;
    }
    if (
      Array.isArray(infoRow?.between) &&
      infoRow.between.length === 2 &&
      typeof infoRow.between[0] === 'string' &&
      typeof infoRow.between[1] === 'string'
    ) {
      record.routeOrigin = infoRow.between[0].trim();
      record.routeDestination = infoRow.between[1].trim();
    }
    if (typeof infoRow?.low_floor === 'boolean') record.lowFloor = infoRow.low_floor;
    if (typeof infoRow?.operator === 'string' && infoRow.operator.trim()) {
      record.operator = infoRow.operator.trim();
    }
    if (typeof infoRow?.status === 'string' && infoRow.status.trim()) {
      record.vehicleStatus = infoRow.status.trim();
    }
    if (typeof infoRow?.depot === 'string' && infoRow.depot.trim()) {
      record.depot = infoRow.depot.trim();
    }
    if (typeof vw.currentStatus === 'string' && vw.currentStatus) record.currentStatus = vw.currentStatus;
    if (typeof vw.currentStopSequence === 'number' && Number.isInteger(vw.currentStopSequence)) {
      record.currentStopSequence = vw.currentStopSequence;
    }
    const stopId = vw.stopId != null ? String(vw.stopId) : tuMatch?.stopId;
    if (stopId) record.upcomingStopId = stopId;
    if (typeof infoRow?.next_stop === 'string' && infoRow.next_stop.trim()) {
      record.upcomingStopName = infoRow.next_stop.trim();
    }
    if (tuMatch?.delay !== undefined) record.upcomingStopDelaySec = tuMatch.delay;
    if (etaIso) record.upcomingEtaAt = etaIso;
    if (etaIso || tuMatch?.delay !== undefined) record.etaSource = 'provider_estimate';

    vehicles.push(record);
  }

  if (vehicles.length > 0 && validCoordCount === 0) {
    throw new UpstreamHttpError(502, 'invalid_coordinates', 'GTFS-RT payload contained 0 valid coordinates');
  }

  const newestAgeSec = newestFixEpoch !== null ? Math.max(0, Math.round(referenceEpochSec - newestFixEpoch)) : null;
  const reportedCount =
    typeof statusObj?.vehicles === 'number' && Number.isFinite(statusObj.vehicles)
      ? statusObj.vehicles
      : vehicles.length;
  const state: FeedState = freshCount > 0 ? 'online' : vehicles.length > 0 ? 'degraded' : 'unavailable';
  const dataFreshness: GpsFreshness =
    freshCount > 0 ? 'fresh' : staleCount > 0 ? 'stale' : 'unavailable';

  return {
    status: {
      state,
      provider: PROVIDER_ATTRIBUTION,
      sourceUrl: APPROVED_UPSTREAM_URLS.vehiclePositions,
      activeSource: 'primary',
      usingCachedSnapshot: false,
      fetchedAt: fetchedIso,
      latestFixAt: newestFixEpoch !== null ? epochToIso(newestFixEpoch) : null,
      cacheTtlSeconds: CACHE_TTL_SECONDS,
      cacheAgeSeconds: 0,
      dataFreshness,
      lastCheckedAt: fetchedIso,
      lastSuccessAt: fetchedIso,
      reportedVehicleCount: reportedCount,
      freshVehicleCount: freshCount,
      staleVehicleCount: staleCount,
      unavailableVehicleCount: unavailableCount,
      newestFixAgeSeconds: newestAgeSec,
      message: vehicles.length > 0 ? null : 'Upstream feed returned zero vehicle observations.',
    },
    vehicles,
  };
}

export function normalizeRestFailover(
  raw: unknown,
  tripUpdatesRaw: unknown,
  vehiclesInfoRaw: unknown,
  referenceEpochSec = Date.now() / 1000,
): LiveVehiclesEnvelope {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new UpstreamHttpError(502, 'invalid_schema', 'Failover payload is not an object');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.error) {
    throw new UpstreamHttpError(502, 'upstream_error', String(obj.error));
  }
  const rows = Array.isArray(obj.buses) ? obj.buses : null;
  if (!rows || rows.length === 0) {
    throw new UpstreamHttpError(502, 'empty_failover', 'Failover response contained no bus rows');
  }

  const fetchedIso = epochToIso(referenceEpochSec);
  const feedAgeSec = typeof obj.feed_age_s === 'number' && Number.isFinite(obj.feed_age_s) ? obj.feed_age_s : 0;
  const infoMap = extractVehiclesInfoMap(vehiclesInfoRaw);
  const tripIndex = indexTripUpdates(tripUpdatesRaw);

  const vehicles: CompactVehicleRecord[] = [];
  let freshCount = 0;
  let staleCount = 0;
  let unavailableCount = 0;
  let newestFixEpoch: number | null = null;
  let validCoordCount = 0;

  for (const rawItem of rows) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const item = rawItem as Record<string, unknown>;
    const vehicleId = String(item.id ?? item.vehicle_id ?? item.bus ?? '').trim();
    if (!vehicleId) continue;

    const validCoords = isValidCoordinate(item.lat, item.lon);
    if (validCoords) validCoordCount += 1;

    let obsEpoch = parseEpochSeconds(item.timestamp);
    if (obsEpoch === null && typeof item.fix_age_s === 'number' && Number.isFinite(item.fix_age_s)) {
      obsEpoch = Math.max(1, referenceEpochSec - Math.max(item.fix_age_s, feedAgeSec));
    }
    const freshness = classifyFreshness(obsEpoch, referenceEpochSec, validCoords);
    if (freshness === 'fresh') freshCount += 1;
    else if (freshness === 'stale') staleCount += 1;
    else unavailableCount += 1;

    if (obsEpoch !== null && (newestFixEpoch === null || obsEpoch > newestFixEpoch)) {
      newestFixEpoch = obsEpoch;
    }

    const bearing =
      typeof item.bearing === 'number' && Number.isFinite(item.bearing) ? Math.round(item.bearing * 10) / 10 : null;
    const speedKmh =
      typeof item.speed_kmh === 'number' && Number.isFinite(item.speed_kmh) && item.speed_kmh >= 0
        ? Math.round(item.speed_kmh * 10) / 10
        : typeof item.speed === 'number' && Number.isFinite(item.speed) && item.speed >= 0
          ? Math.round(item.speed * 3.6 * 10) / 10
          : null;

    const infoRow = infoMap[vehicleId];
    const tripId = typeof item.trip_id === 'string' && item.trip_id ? item.trip_id : undefined;
    const routeId = typeof item.route_id === 'string' && item.route_id ? item.route_id : undefined;
    const serviceRaw = item.route ?? infoRow?.route;
    const serviceNumber = typeof serviceRaw === 'string' && serviceRaw.trim() ? serviceRaw.trim() : undefined;
    const tuMatch =
      (tripId ? tripIndex.get(`trip:${tripId}`) : undefined) ?? tripIndex.get(`veh:${vehicleId}`);

    const rec: CompactVehicleRecord = {
      vehicleId,
      registrationNumber: vehicleId,
      busCategory: mapBusCategory(infoRow),
      latitude: validCoords ? (item.lat as number) : null,
      longitude: validCoords ? (item.lon as number) : null,
      bearing,
      speedKmh,
      observedAt: obsEpoch !== null ? epochToIso(obsEpoch) : null,
      freshness,
    };
    if (tripId) rec.tripId = tripId;
    if (routeId) rec.routeId = routeId;
    if (serviceNumber) rec.serviceNumber = serviceNumber;
    if (typeof item.status === 'string' && item.status) rec.currentStatus = item.status;
    if (tuMatch?.stopId) rec.upcomingStopId = tuMatch.stopId;
    if (tuMatch?.delay !== undefined) rec.upcomingStopDelaySec = tuMatch.delay;
    if (tuMatch?.etaEpoch) {
      rec.upcomingEtaAt = epochToIso(tuMatch.etaEpoch);
      rec.etaSource = 'provider_estimate';
    }
    vehicles.push(rec);
  }

  if (validCoordCount === 0 || newestFixEpoch === null) {
    throw new UpstreamHttpError(502, 'invalid_failover', 'Failover payload lacked coordinates or fix ages');
  }

  const newestAgeSec = Math.max(0, Math.round(referenceEpochSec - newestFixEpoch));
  const state: FeedState = freshCount > 0 ? 'online' : vehicles.length > 0 ? 'degraded' : 'unavailable';

  return {
    status: {
      state,
      provider: PROVIDER_ATTRIBUTION,
      sourceUrl: APPROVED_UPSTREAM_URLS.restFailover,
      activeSource: 'failover',
      usingCachedSnapshot: false,
      fetchedAt: fetchedIso,
      latestFixAt: epochToIso(newestFixEpoch),
      cacheTtlSeconds: CACHE_TTL_SECONDS,
      cacheAgeSeconds: 0,
      dataFreshness: freshCount > 0 ? 'fresh' : 'stale',
      lastCheckedAt: fetchedIso,
      lastSuccessAt: fetchedIso,
      reportedVehicleCount: vehicles.length,
      freshVehicleCount: freshCount,
      staleVehicleCount: staleCount,
      unavailableVehicleCount: unavailableCount,
      newestFixAgeSeconds: newestAgeSec,
      message: 'Primary GTFS-RT feed temporarily unavailable; serving limited verified Reclaim REST sample.',
    },
    vehicles,
  };
}

export async function getLiveVehiclesSnapshot(): Promise<{
  httpStatus: number;
  cacheHeader: string;
  envelope: LiveVehiclesEnvelope;
}> {
  return singleFlight('vehicles', async () => {
    const nowEpoch = Date.now() / 1000;
    const nowIso = epochToIso(nowEpoch);

    // Try primary GTFS-RT endpoints in parallel; companion feeds fall back to short warm cache.
    try {
      const [posRes, tuRes, infoRes, statusRes] = await Promise.allSettled([
        fetchJsonStrict(APPROVED_UPSTREAM_URLS.vehiclePositions, 1),
        fetchJsonStrict(APPROVED_UPSTREAM_URLS.tripUpdates, 0),
        fetchJsonStrict(APPROVED_UPSTREAM_URLS.vehiclesInfo, 0),
        fetchJsonStrict(APPROVED_UPSTREAM_URLS.status, 0),
      ]);

      if (posRes.status !== 'fulfilled') {
        throw posRes.reason;
      }

      let tripUpdatesRaw: unknown = null;
      if (tuRes.status === 'fulfilled' && tuRes.value && typeof tuRes.value === 'object') {
        tripUpdatesRaw = tuRes.value;
        warmTripUpdatesSnapshot = {
          data: tuRes.value as Record<string, unknown>,
          storedAtMs: Date.now(),
        };
      } else if (warmTripUpdatesSnapshot && Date.now() - warmTripUpdatesSnapshot.storedAtMs < 300_000) {
        tripUpdatesRaw = warmTripUpdatesSnapshot.data;
      }

      let vehiclesInfoRaw: unknown = null;
      if (infoRes.status === 'fulfilled' && infoRes.value && typeof infoRes.value === 'object') {
        vehiclesInfoRaw = infoRes.value;
        warmVehicleInfoSnapshot = {
          data: infoRes.value as Record<string, unknown>,
          storedAtMs: Date.now(),
        };
      } else if (warmVehicleInfoSnapshot && Date.now() - warmVehicleInfoSnapshot.storedAtMs < 600_000) {
        vehiclesInfoRaw = warmVehicleInfoSnapshot.data;
      }

      const statusRaw = statusRes.status === 'fulfilled' ? statusRes.value : null;
      const envelope = normalizePrimaryVehicles(
        posRes.value,
        tripUpdatesRaw,
        vehiclesInfoRaw,
        statusRaw,
        nowEpoch,
      );
      const byteSize = new TextEncoder().encode(JSON.stringify(envelope)).length;
      envelope.status.payloadBytes = byteSize;

      warmVehiclesSnapshot = { envelope, storedAtMs: Date.now() };
      return { httpStatus: 200, cacheHeader: EDGE_CACHE_HEADER, envelope };
    } catch (primaryErr) {
      // BUG-02 fix: if we already hold a healthy recent primary snapshot (<=20 min), preserve all
      // ~6,400 vehicles with re-evaluated timestamps instead of dropping live count to ~384 failover sample!
      const errCode = primaryErr instanceof UpstreamHttpError ? primaryErr.code : 'upstream_error';
      const errMsg =
        primaryErr instanceof Error ? primaryErr.message : 'Upstream APSRTC feed unavailable.';

      if (
        warmVehiclesSnapshot &&
        warmVehiclesSnapshot.envelope.vehicles.length >= 1000 &&
        Date.now() - warmVehiclesSnapshot.storedAtMs <= 1_200_000
      ) {
        const prev = warmVehiclesSnapshot.envelope;
        const cacheAgeSec = Math.max(1, Math.round((Date.now() - warmVehiclesSnapshot.storedAtMs) / 1000));
        const updatedVehicles = prev.vehicles.map((v) => ({
          ...v,
          freshness: classifyFreshness(
            parseEpochSeconds(v.observedAt),
            nowEpoch,
            v.latitude !== null && v.longitude !== null,
          ),
        }));
        const fresh = updatedVehicles.filter((v) => v.freshness === 'fresh').length;
        const stale = updatedVehicles.filter((v) => v.freshness === 'stale').length;
        const unavailable = updatedVehicles.length - fresh - stale;

        const degradedEnvelope: LiveVehiclesEnvelope = {
          status: {
            ...prev.status,
            state: 'degraded',
            activeSource: 'cache',
            usingCachedSnapshot: true,
            fetchedAt: nowIso,
            cacheAgeSeconds: cacheAgeSec,
            dataFreshness: fresh > 0 ? 'fresh' : stale > 0 ? 'stale' : 'unavailable',
            lastCheckedAt: nowIso,
            freshVehicleCount: fresh,
            staleVehicleCount: stale,
            unavailableVehicleCount: unavailable,
            lastErrorCode: errCode,
            message: `Upstream APSRTC feed temporarily interrupted (${errCode}). Serving last known locations.`,
          },
          vehicles: updatedVehicles,
        };
        return {
          httpStatus: 200,
          cacheHeader: 'no-store, max-age=0',
          envelope: degradedEnvelope,
        };
      }

      // Cold-start fallback: use Reclaim REST sample ONLY when no healthy primary warm cache exists,
      // and never edge-cache it long-term.
      try {
        const restRaw = await fetchJsonStrict(APPROVED_UPSTREAM_URLS.restFailover, 0);
        const fbEnvelope = normalizeRestFailover(
          restRaw,
          warmTripUpdatesSnapshot?.data ?? null,
          warmVehicleInfoSnapshot?.data ?? null,
          nowEpoch,
        );
        fbEnvelope.status.payloadBytes = new TextEncoder().encode(JSON.stringify(fbEnvelope)).length;
        return { httpStatus: 200, cacheHeader: 'public, s-maxage=10, stale-while-revalidate=10', envelope: fbEnvelope };
      } catch {
        // Both failed: honest 503
        const httpStatus = primaryErr instanceof UpstreamHttpError ? primaryErr.status : 503;
        return {
          httpStatus,
          cacheHeader: 'no-store, max-age=0',
          envelope: {
            status: {
              state: 'unavailable',
              provider: PROVIDER_ATTRIBUTION,
              sourceUrl: APPROVED_UPSTREAM_URLS.vehiclePositions,
              activeSource: 'none',
              usingCachedSnapshot: false,
              fetchedAt: nowIso,
              latestFixAt: null,
              cacheTtlSeconds: CACHE_TTL_SECONDS,
              cacheAgeSeconds: 0,
              dataFreshness: 'unavailable',
              lastCheckedAt: nowIso,
              lastSuccessAt: null,
              reportedVehicleCount: 0,
              freshVehicleCount: 0,
              staleVehicleCount: 0,
              unavailableVehicleCount: 0,
              newestFixAgeSeconds: null,
              lastErrorCode: errCode,
              message: `Live GPS feed unavailable (${errMsg}).`,
            },
            vehicles: [],
          },
        };
      }
    }
  });
}

export async function getTripUpdatesSnapshot(limit = 500) {
  return singleFlight(`trip-updates:${limit}`, async () => {
    const raw = await fetchJsonStrict(APPROVED_UPSTREAM_URLS.tripUpdates, 1);
    const updates = normalizeTripUpdatesList(raw, limit);
    const nowIso = new Date().toISOString();
    return {
      provider: PROVIDER_ATTRIBUTION,
      sourceUrl: APPROVED_UPSTREAM_URLS.tripUpdates,
      fetchedAt: nowIso,
      cacheTtlSeconds: CACHE_TTL_SECONDS,
      count: updates.length,
      updates,
    };
  });
}

export async function getVehicleInfoSnapshot(vehicleId?: string | null) {
  return singleFlight(`vehicle-info:${vehicleId ?? 'all'}`, async () => {
    const raw = await fetchJsonStrict(APPROVED_UPSTREAM_URLS.vehiclesInfo, 1);
    const map = extractVehiclesInfoMap(raw);
    const nowIso = new Date().toISOString();

    if (vehicleId) {
      const entry = map[vehicleId] ?? null;
      return {
        provider: PROVIDER_ATTRIBUTION,
        sourceUrl: APPROVED_UPSTREAM_URLS.vehiclesInfo,
        fetchedAt: nowIso,
        cacheTtlSeconds: 60,
        vehicleId,
        found: Boolean(entry),
        info: entry,
      };
    }

    return {
      provider: PROVIDER_ATTRIBUTION,
      sourceUrl: APPROVED_UPSTREAM_URLS.vehiclesInfo,
      fetchedAt: nowIso,
      cacheTtlSeconds: 60,
      vehicleCount: Object.keys(map).length,
      vehicles: map,
    };
  });
}

export async function getFeedStatusSnapshot() {
  return singleFlight('status', async () => {
    const nowIso = new Date().toISOString();
    const raw = await fetchJsonStrict(APPROVED_UPSTREAM_URLS.status, 1);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new UpstreamHttpError(502, 'invalid_schema', 'Upstream status payload invalid');
    }
    const statusObj = raw as Record<string, unknown>;
    const ok = Boolean(statusObj.ok);
    const newestAge =
      typeof statusObj.newest_fix_age_s === 'number' ? statusObj.newest_fix_age_s : null;
    const generatedSec = parseEpochSeconds(statusObj.generated);

    return {
      provider: PROVIDER_ATTRIBUTION,
      sourceUrl: APPROVED_UPSTREAM_URLS.status,
      fetchedAt: nowIso,
      latestFixAt: generatedSec !== null ? epochToIso(generatedSec) : null,
      feedStatus: ok ? ('online' as const) : ('degraded' as const),
      dataFreshness: newestAge !== null && newestAge <= FRESH_THRESHOLD_SEC ? ('fresh' as const) : ('stale' as const),
      cacheTtlSeconds: CACHE_TTL_SECONDS,
      vehicleCount: typeof statusObj.vehicles === 'number' ? statusObj.vehicles : 0,
      onTripCount: typeof statusObj.on_trip === 'number' ? statusObj.on_trip : null,
      newestFixAgeSeconds: newestAge,
      consecutiveFailures:
        typeof statusObj.consecutive_failures === 'number' ? statusObj.consecutive_failures : 0,
      raw: statusObj,
    };
  });
}

export function jsonResponse(
  body: unknown,
  httpStatus = 200,
  cacheControl = 'no-store, max-age=0',
): Response {
  return new Response(JSON.stringify(body), {
    status: httpStatus,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'CDN-Cache-Control': cacheControl,
      'Vercel-CDN-Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
