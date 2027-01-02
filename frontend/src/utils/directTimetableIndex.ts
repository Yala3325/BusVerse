import type {
  AvailabilityStatus,
  BusCategory,
  JourneyLeg,
  JourneyOption,
  JourneySearchResponse,
  VehicleObservation,
} from '@/types/transit';
import { ensureStopsIndexLoaded, searchIndexedStops, type EnrichedStopOption } from './stopAutocomplete';
import {
  ensureCacheDatasetVersion,
  getCachedPartition,
  setCachedPartition,
} from './timetableCache';

export interface TimetableManifest {
  version: string;
  routeCount: number;
  tripCount: number;
  stopTimeCount: number;
  stopBucketCount: number;
  tripChunkSize: number;
  tripChunkCount: number;
  calendarReliability: string;
}

// [routeId, shortName, longName, category]
type CompactRouteRow = [string, string, string, string];
// [tripId, routeIdx, serviceCal, tripShortName, headsign, directionId]
type CompactTripRow = [string, number, string, string, string, string];
// [tIdx, stopSeq, depMin, arrMin]
type StopPostingRow = [number, number, number, number];
type StopBucketShard = Record<string, StopPostingRow[]>;

const TIMETABLE_BASE = '/data/timetable';
let manifestPromise: Promise<TimetableManifest | null> | null = null;
let cachedManifest: TimetableManifest | null = null;

export function fnv1a32(value: string): number {
  const bytes = new TextEncoder().encode(value);
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i += 1) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function formatMinutesAsHhMmSs(totalMin: number): string {
  const clamped = Math.max(0, Math.round(totalMin));
  const hrs = Math.floor(clamped / 60);
  const mins = clamped % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:00`;
}

export function getIstClockParts(referenceDate = new Date()): {
  todayIso: string;
  nowSec: number;
  nowHhMmSs: string;
} {
  const todayIso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(referenceDate);

  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
    .format(referenceDate)
    .split(':')
    .map(Number);

  const h = Number.isFinite(timeParts[0]) ? timeParts[0] : 0;
  const m = Number.isFinite(timeParts[1]) ? timeParts[1] : 0;
  const s = Number.isFinite(timeParts[2]) ? timeParts[2] : 0;
  const hh = String(h).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return {
    todayIso,
    nowSec: h * 3600 + m * 60 + s,
    nowHhMmSs: `${hh}:${mm}:${ss}`,
  };
}

async function fetchJsonFast<T>(url: string, signal?: AbortSignal): Promise<T | null> {
  try {
    const resp = await fetch(url, { signal, headers: { Accept: 'application/json' } });
    if (!resp.ok) return null;
    return (await resp.json()) as T;
  } catch {
    return null;
  }
}

export async function getTimetableManifest(signal?: AbortSignal): Promise<TimetableManifest | null> {
  if (cachedManifest) return cachedManifest;
  if (!manifestPromise) {
    manifestPromise = (async () => {
      const m = await fetchJsonFast<TimetableManifest>(`${TIMETABLE_BASE}/manifest.v1.json`, signal);
      if (m && m.version && m.stopBucketCount > 0) {
        cachedManifest = m;
        await ensureCacheDatasetVersion(m.version);
        return m;
      }
      return null;
    })().finally(() => {
      manifestPromise = null;
    });
  }
  return manifestPromise;
}

async function loadRoutesTable(
  version: string,
  signal?: AbortSignal,
): Promise<CompactRouteRow[] | null> {
  const key = `routes:${version}`;
  const cached = await getCachedPartition<CompactRouteRow[]>(key, version);
  if (cached) return cached;
  const rows = await fetchJsonFast<CompactRouteRow[]>(`${TIMETABLE_BASE}/routes.v1.json`, signal);
  if (rows) {
    await setCachedPartition(key, version, rows);
  }
  return rows;
}

async function loadStopBucket(
  bucketIdx: number,
  version: string,
  signal?: AbortSignal,
): Promise<StopBucketShard | null> {
  const padded = String(bucketIdx).padStart(3, '0');
  const key = `stop:${padded}`;
  const cached = await getCachedPartition<StopBucketShard>(key, version);
  if (cached) return cached;
  const data = await fetchJsonFast<StopBucketShard>(
    `${TIMETABLE_BASE}/stops/b${padded}.json`,
    signal,
  );
  if (data) {
    await setCachedPartition(key, version, data);
  }
  return data;
}

async function loadTripChunk(
  chunkIdx: number,
  version: string,
  signal?: AbortSignal,
): Promise<CompactTripRow[] | null> {
  const padded = String(chunkIdx).padStart(2, '0');
  const key = `trip:${padded}`;
  const cached = await getCachedPartition<CompactTripRow[]>(key, version);
  if (cached) return cached;
  const data = await fetchJsonFast<CompactTripRow[]>(
    `${TIMETABLE_BASE}/trips/t${padded}.json`,
    signal,
  );
  if (data) {
    await setCachedPartition(key, version, data);
  }
  return data;
}

function buildCandidateStopMap(
  stopId: string,
  stopName: string | undefined,
  indexedStops: EnrichedStopOption[],
): Map<string, string> {
  const result = new Map<string, string>();
  const byId = new Map<string, EnrichedStopOption>();
  for (const s of indexedStops) {
    byId.set(s.stopId, s);
  }

  const primary = byId.get(stopId);
  if (primary) {
    result.set(primary.stopId, primary.stopName);
  } else if (stopName) {
    result.set(stopId, stopName);
  }

  const queryTerm = primary?.stopName || stopName || stopId;
  if (queryTerm && indexedStops.length > 0) {
    const qLower = queryTerm.toLowerCase();
    const matches = searchIndexedStops(queryTerm, indexedStops, 6);
    for (const m of matches) {
      const mLower = m.stopName.toLowerCase();
      const isTownSibling =
        m.stopId === stopId ||
        mLower === qLower ||
        mLower.startsWith(`${qLower} `) ||
        mLower.startsWith(`${qLower}-`);
      if (isTownSibling && result.size < 3) {
        result.set(m.stopId, m.stopName);
      }
    }
  }
  return result;
}

export async function searchDirectTimetableIndexed(params: {
  fromStopId: string;
  toStopId: string;
  fromName?: string;
  toName?: string;
  journeyDate?: string;
  onlyUpcoming?: boolean;
  limit?: number;
  signal?: AbortSignal;
}): Promise<{
  verifiedIndexHit: boolean;
  datasetVersion: string;
  response: JourneySearchResponse;
} | null> {
  const [manifest, indexedStops] = await Promise.all([
    getTimetableManifest(params.signal),
    ensureStopsIndexLoaded().catch(() => [] as EnrichedStopOption[]),
  ]);
  if (!manifest || params.signal?.aborted) return null;

  const routes = await loadRoutesTable(manifest.version, params.signal);
  if (!routes || params.signal?.aborted) return null;

  const { todayIso, nowSec, nowHhMmSs } = getIstClockParts();
  const targetDate = params.journeyDate?.trim() || todayIso;
  const isToday = targetDate === todayIso;
  const isPastDate = targetDate < todayIso;

  const emptyResp: JourneySearchResponse = {
    journeyDate: targetDate,
    searchTimeIst: nowHhMmSs,
    calendarReliability:
      (manifest.calendarReliability as JourneySearchResponse['calendarReliability']) ||
      'single_daily_unconfirmed',
    directOptions: [],
    transferOptions: [],
    counts: {
      liveApproachingCount: 0,
      upcomingScheduledCount: 0,
      unconfirmedTimetableCount: 0,
      connectingCount: 0,
      directTotalCount: 0,
    },
  };

  if (isPastDate) {
    return { verifiedIndexHit: true, datasetVersion: manifest.version, response: emptyResp };
  }

  const originMap = buildCandidateStopMap(params.fromStopId, params.fromName, indexedStops);
  const destMapRaw = buildCandidateStopMap(params.toStopId, params.toName, indexedStops);
  // Remove any overlapping origin ID from destination candidates cleanly
  const destMap = new Map<string, string>();
  for (const [sid, sname] of destMapRaw.entries()) {
    if (!originMap.has(sid)) {
      destMap.set(sid, sname);
    }
  }
  if (originMap.size === 0 || destMap.size === 0) return null;

  // Fetch only the required bucket shards for origin and destination candidate stop IDs concurrently
  const neededBuckets = new Set<number>();
  for (const sid of originMap.keys()) neededBuckets.add(fnv1a32(sid) % manifest.stopBucketCount);
  for (const sid of destMap.keys()) neededBuckets.add(fnv1a32(sid) % manifest.stopBucketCount);

  const bucketList = Array.from(neededBuckets);
  const loadedBuckets = await Promise.all(
    bucketList.map((b) => loadStopBucket(b, manifest.version, params.signal)),
  );
  if (params.signal?.aborted) return null;

  const bucketByNum = new Map<number, StopBucketShard>();
  for (let i = 0; i < bucketList.length; i += 1) {
    const data = loadedBuckets[i];
    if (!data) return null; // Partition failed to fetch -> allow backend fallback cleanly
    bucketByNum.set(bucketList[i], data);
  }

  // Group origin & dest postings by trip index (tIdx) for fast O(|origin| + |dest|) intersection
  const originByTrip = new Map<number, Array<{ stopId: string; stopName: string; seq: number; depMin: number }>>();
  const destByTrip = new Map<number, Array<{ stopId: string; stopName: string; seq: number; arrMin: number }>>();

  let foundOriginStopInShards = false;
  let foundDestStopInShards = false;

  for (const [sid, sname] of originMap.entries()) {
    const bk = bucketByNum.get(fnv1a32(sid) % manifest.stopBucketCount);
    const rows = bk?.[sid];
    if (rows && rows.length > 0) {
      foundOriginStopInShards = true;
      for (let i = 0; i < rows.length; i += 1) {
        const [tIdx, seq, depMin] = rows[i];
        let arr = originByTrip.get(tIdx);
        if (!arr) {
          arr = [];
          originByTrip.set(tIdx, arr);
        }
        arr.push({ stopId: sid, stopName: sname, seq, depMin });
      }
    }
  }

  for (const [sid, sname] of destMap.entries()) {
    const bk = bucketByNum.get(fnv1a32(sid) % manifest.stopBucketCount);
    const rows = bk?.[sid];
    if (rows && rows.length > 0) {
      foundDestStopInShards = true;
      for (let i = 0; i < rows.length; i += 1) {
        const [tIdx, seq, _depMin, arrMin] = rows[i];
        let arr = destByTrip.get(tIdx);
        if (!arr) {
          arr = [];
          destByTrip.set(tIdx, arr);
        }
        arr.push({ stopId: sid, stopName: sname, seq, arrMin });
      }
    }
  }

  // Ensure both stops are genuinely present in our verified GTFS index before trusting a 0-bus result
  const verifiedBothStopsKnown =
    indexedStops.some((s) => originMap.has(s.stopId)) &&
    indexedStops.some((s) => destMap.has(s.stopId));
  if (!verifiedBothStopsKnown && (!foundOriginStopInShards || !foundDestStopInShards)) {
    return null;
  }

  interface CandidateLegMatch {
    tIdx: number;
    fromStopId: string;
    fromStopName: string;
    toStopId: string;
    toStopName: string;
    seqA: number;
    seqB: number;
    depMin: number;
    arrMin: number;
  }

  const candidateMatches: CandidateLegMatch[] = [];
  const onlyUpcoming = params.onlyUpcoming !== false;
  const boardingCutoffSec = nowSec - 120;

  for (const [tIdx, dRows] of destByTrip.entries()) {
    const oRows = originByTrip.get(tIdx);
    if (!oRows) continue;

    // Loop-safe matching: for each destination stop occurrence sorted by seq, choose the latest
    // boarding occurrence strictly before it (so out-and-back loop trips never emit false early legs).
    const sortedOrig = [...oRows].sort((a, b) => a.seq - b.seq);
    const sortedDest = [...dRows].sort((a, b) => a.seq - b.seq);

    for (const dRow of sortedDest) {
      let chosenOrigin: (typeof sortedOrig)[number] | null = null;
      for (const oRow of sortedOrig) {
        if (oRow.seq < dRow.seq) {
          chosenOrigin = oRow;
        }
      }
      if (!chosenOrigin) continue;

      const depSec = chosenOrigin.depMin * 60;
      if (isToday && onlyUpcoming && depSec < boardingCutoffSec) {
        continue;
      }

      candidateMatches.push({
        tIdx,
        fromStopId: chosenOrigin.stopId,
        fromStopName: chosenOrigin.stopName,
        toStopId: dRow.stopId,
        toStopName: dRow.stopName,
        seqA: chosenOrigin.seq,
        seqB: dRow.seq,
        depMin: chosenOrigin.depMin,
        arrMin: dRow.arrMin,
      });
      break;
    }
  }

  if (candidateMatches.length === 0) {
    return {
      verifiedIndexHit: true,
      datasetVersion: manifest.version,
      response: emptyResp,
    };
  }

  // Sort chronologically first and pre-slice with 3x dedup headroom so corridor searches only download minimal trip chunks
  candidateMatches.sort((a, b) => a.depMin - b.depMin);
  const topCandidates = candidateMatches.slice(0, Math.max((params.limit ?? 20) * 3, 45));

  // Fetch only the trip chunks containing matched trips concurrently
  const neededChunks = Array.from(
    new Set(topCandidates.map((m) => Math.floor(m.tIdx / manifest.tripChunkSize))),
  );
  const loadedChunks = await Promise.all(
    neededChunks.map((c) => loadTripChunk(c, manifest.version, params.signal)),
  );
  if (params.signal?.aborted) return null;

  const chunkMap = new Map<number, CompactTripRow[]>();
  for (let i = 0; i < neededChunks.length; i += 1) {
    const ch = loadedChunks[i];
    if (!ch) return null;
    chunkMap.set(neededChunks[i], ch);
  }

  const dedupSignatures = new Set<string>();
  const built: Array<{ depMin: number; opt: JourneyOption }> = [];

  for (const m of topCandidates) {
    const cIdx = Math.floor(m.tIdx / manifest.tripChunkSize);
    const localOffset = m.tIdx % manifest.tripChunkSize;
    const tripRow = chunkMap.get(cIdx)?.[localOffset];
    if (!tripRow) continue;

    const [tripId, routeIdx, _serviceCal, tripShort, headsign] = tripRow;
    const routeRow = routes[routeIdx];
    if (!routeRow) continue;

    const [routeId, routeShort, routeLong, categoryStr] = routeRow;
    const shortName = (tripShort || routeShort || '').trim();
    const depStr = formatMinutesAsHhMmSs(m.depMin);
    const arrStr = formatMinutesAsHhMmSs(m.arrMin);
    const sigKey = `${shortName || routeId}|${m.fromStopId}|${m.toStopId}|${depStr}|${arrStr}`;
    if (dedupSignatures.has(sigKey)) continue;
    dedupSignatures.add(sigKey);

    const durMin = m.arrMin >= m.depMin ? Math.max(1, m.arrMin - m.depMin) : null;
    const busCategory = (categoryStr || 'unclassified') as BusCategory;

    const leg: JourneyLeg = {
      mode: 'bus',
      routeId,
      shortName: shortName || routeId,
      longName: routeLong || headsign || '',
      tripId,
      fromStopId: m.fromStopId,
      fromStopName: m.fromStopName,
      toStopId: m.toStopId,
      toStopName: m.toStopName,
      fromStopSequence: m.seqA,
      toStopSequence: m.seqB,
      departureTime: depStr,
      arrivalTime: arrStr,
      durationMinutes: durMin,
      stopCount: Math.max(1, m.seqB - m.seqA),
      busCategory,
      serviceDate: targetDate,
      boardingDate: targetDate,
      availabilityStatus: 'SCHEDULED_UNCONFIRMED',
      scheduleConfirmed: false,
    };

    built.push({
      depMin: m.depMin,
      opt: {
        kind: 'direct',
        label: shortName || null,
        totalDurationMinutes: durMin,
        transferWaitMinutes: null,
        availabilityStatus: 'SCHEDULED_UNCONFIRMED',
        scheduleConfirmed: false,
        legs: [leg],
        scheduleSource: 'gtfs_indexed_direct',
      },
    });
  }

  built.sort((a, b) => a.depMin - b.depMin);
  const limit = params.limit ?? 20;
  const directOptions = built.slice(0, limit).map((x) => x.opt);

  return {
    verifiedIndexHit: true,
    datasetVersion: manifest.version,
    response: {
      journeyDate: targetDate,
      searchTimeIst: nowHhMmSs,
      calendarReliability:
        (manifest.calendarReliability as JourneySearchResponse['calendarReliability']) ||
        'single_daily_unconfirmed',
      directOptions,
      transferOptions: [],
      counts: {
        liveApproachingCount: 0,
        upcomingScheduledCount: 0,
        unconfirmedTimetableCount: directOptions.length,
        connectingCount: 0,
        directTotalCount: directOptions.length,
      },
    },
  };
}

/**
 * Pure non-blocking overlay: attaches genuine live GPS matches from active vehicles onto
 * already-loaded schedule options without stalling schedule rendering or mutating caches.
 */
export function overlayLiveVehiclesOnSearchResponse(
  response: JourneySearchResponse,
  vehicles: VehicleObservation[],
): JourneySearchResponse {
  if (!vehicles || vehicles.length === 0) return response;

  const byTrip = new Map<string, VehicleObservation>();
  for (const v of vehicles) {
    if (!v.tripId || v.isPassengerService === false || v.scheduleRelationship === 'CANCELED') continue;
    const prev = byTrip.get(v.tripId);
    if (!prev || (prev.freshness !== 'fresh' && v.freshness === 'fresh')) {
      byTrip.set(v.tripId, v);
    }
  }
  if (byTrip.size === 0) return response;

  const enrichOption = (opt: JourneyOption): JourneyOption => {
    let bestStatus: AvailabilityStatus = opt.availabilityStatus ?? 'SCHEDULED_UNCONFIRMED';
    let confirmed = Boolean(opt.scheduleConfirmed);
    const enrichedLegs = opt.legs.map((leg) => {
      if (leg.mode === 'walk' || !leg.tripId) return leg;
      const match = byTrip.get(leg.tripId);
      if (!match || match.freshness === 'unavailable') return leg;
      const delaySec = match.upcomingStopDelaySec ?? null;
      const nextStatus: AvailabilityStatus =
        match.freshness === 'fresh'
          ? 'LIVE_APPROACHING'
          : delaySec !== null && delaySec >= 300
            ? 'DELAYED'
            : leg.scheduleConfirmed
              ? 'SCHEDULED'
              : 'LIVE_APPROACHING';
      if (nextStatus === 'LIVE_APPROACHING') bestStatus = 'LIVE_APPROACHING';
      confirmed = true;
      return {
        ...leg,
        liveVehicleId: match.vehicleId,
        liveRegistration: match.registrationNumber,
        liveSpeedKmh: match.speedKmh,
        liveFreshness: match.freshness,
        liveObservedAt: match.observedAt,
        delaySeconds: delaySec,
        availabilityStatus: nextStatus,
      };
    });

    return {
      ...opt,
      availabilityStatus: bestStatus,
      scheduleConfirmed: confirmed,
      legs: enrichedLegs,
    };
  };

  const directOptions = response.directOptions.map(enrichOption);
  const transferOptions = response.transferOptions.map(enrichOption);

  return {
    ...response,
    directOptions,
    transferOptions,
    counts: {
      liveApproachingCount: directOptions.filter((o) => o.availabilityStatus === 'LIVE_APPROACHING')
        .length,
      upcomingScheduledCount: directOptions.filter(
        (o) => o.availabilityStatus === 'SCHEDULED' || o.availabilityStatus === 'DELAYED',
      ).length,
      unconfirmedTimetableCount: directOptions.filter(
        (o) =>
          o.availabilityStatus === undefined || o.availabilityStatus === 'SCHEDULED_UNCONFIRMED',
      ).length,
      connectingCount: transferOptions.length,
      directTotalCount: directOptions.length,
    },
  };
}
