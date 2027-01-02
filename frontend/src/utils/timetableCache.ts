import type { AvailabilityStatus, JourneyOption, JourneySearchResponse } from '@/types/transit';

const IDB_NAME = 'sanchari_yatra_gtfs_v1';
const IDB_VERSION = 1;
const STORE_PARTITIONS = 'partitions';
const STORE_SCHEDULES = 'schedules';
const META_VERSION_KEY = 'meta:datasetVersion';
const SCHEDULE_TTL_MS = 24 * 60 * 60 * 1000;

interface PartitionEnvelope<T> {
  key: string;
  version: string;
  storedAtMs: number;
  value: T;
}

interface ScheduleEnvelope {
  key: string;
  version: string;
  journeyDate: string;
  storedAtMs: number;
  value: JourneySearchResponse;
}

const memoryPartitionCache = new Map<string, { version: string; value: unknown }>();
const memoryScheduleCache = new Map<string, ScheduleEnvelope>();
let activeDatasetVersion: string | null = null;
let idbPromise: Promise<IDBDatabase | null> | null = null;

function openTimetableDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PARTITIONS)) {
          db.createObjectStore(STORE_PARTITIONS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_SCHEDULES)) {
          db.createObjectStore(STORE_SCHEDULES, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return idbPromise;
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  const db = await openTimetableDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut<T>(storeName: string, record: T): Promise<void> {
  const db = await openTimetableDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbClearAll(): Promise<void> {
  const db = await openTimetableDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([STORE_PARTITIONS, STORE_SCHEDULES], 'readwrite');
      tx.objectStore(STORE_PARTITIONS).clear();
      tx.objectStore(STORE_SCHEDULES).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function ensureCacheDatasetVersion(version: string): Promise<void> {
  if (!version) return;
  if (activeDatasetVersion === version) return;

  // Check if IndexedDB holds stale dataset version partitions and invalidate cleanly.
  const stored = await idbGet<PartitionEnvelope<string>>(STORE_PARTITIONS, META_VERSION_KEY);
  if (stored && stored.value && stored.value !== version) {
    memoryPartitionCache.clear();
    memoryScheduleCache.clear();
    await idbClearAll();
  }
  activeDatasetVersion = version;
  await idbPut<PartitionEnvelope<string>>(STORE_PARTITIONS, {
    key: META_VERSION_KEY,
    version,
    storedAtMs: Date.now(),
    value: version,
  });
}

export async function getCachedPartition<T>(key: string, version: string): Promise<T | null> {
  const mem = memoryPartitionCache.get(key);
  if (mem && mem.version === version) {
    return mem.value as T;
  }
  const stored = await idbGet<PartitionEnvelope<T>>(STORE_PARTITIONS, key);
  if (stored && stored.version === version) {
    memoryPartitionCache.set(key, { version, value: stored.value });
    return stored.value;
  }
  return null;
}

export async function setCachedPartition<T>(key: string, version: string, value: T): Promise<void> {
  memoryPartitionCache.set(key, { version, value });
  await idbPut<PartitionEnvelope<T>>(STORE_PARTITIONS, {
    key,
    version,
    storedAtMs: Date.now(),
    value,
  });
}

export function buildScheduleCacheKey(params: {
  originStopId: string;
  destinationStopId: string;
  journeyDate: string;
  datasetVersion: string;
  direction: 'direct' | 'full';
}): string {
  return [
    'v1',
    params.datasetVersion || 'default',
    params.originStopId.trim().toLowerCase(),
    params.destinationStopId.trim().toLowerCase(),
    params.journeyDate || 'today',
    params.direction,
  ].join(':');
}

/**
 * Strip transient GPS availability fields before persisting static timetables so live GPS
 * status is NEVER persisted as permanent schedule data.
 */
export function stripLiveFieldsFromSchedule(resp: JourneySearchResponse): JourneySearchResponse {
  const cleanOption = (opt: JourneyOption): JourneyOption => {
    const baseStatus: AvailabilityStatus =
      opt.scheduleConfirmed === true ? 'SCHEDULED' : 'SCHEDULED_UNCONFIRMED';
    return {
      ...opt,
      availabilityStatus: baseStatus,
      legs: opt.legs.map((leg) => ({
        ...leg,
        liveVehicleId: null,
        liveRegistration: null,
        liveSpeedKmh: null,
        liveFreshness: null,
        liveObservedAt: null,
        delayedDepartureTime: null,
        delaySeconds: null,
        availabilityStatus:
          leg.mode === 'walk'
            ? leg.availabilityStatus
            : leg.scheduleConfirmed
              ? 'SCHEDULED'
              : 'SCHEDULED_UNCONFIRMED',
      })),
    };
  };

  const directOptions = resp.directOptions.map(cleanOption);
  const transferOptions = resp.transferOptions.map(cleanOption);
  return {
    ...resp,
    directOptions,
    transferOptions,
    counts: {
      liveApproachingCount: 0,
      upcomingScheduledCount: directOptions.filter((o) => o.availabilityStatus === 'SCHEDULED').length,
      unconfirmedTimetableCount: directOptions.filter(
        (o) => o.availabilityStatus !== 'SCHEDULED',
      ).length,
      connectingCount: transferOptions.length,
      directTotalCount: directOptions.length,
    },
  };
}

export async function getCachedVerifiedSchedule(params: {
  originStopId: string;
  destinationStopId: string;
  journeyDate: string;
  datasetVersion: string;
  direction: 'direct' | 'full';
}): Promise<JourneySearchResponse | null> {
  const key = buildScheduleCacheKey(params);
  const nowMs = Date.now();

  const mem = memoryScheduleCache.get(key);
  if (
    mem &&
    mem.version === params.datasetVersion &&
    nowMs - mem.storedAtMs <= SCHEDULE_TTL_MS
  ) {
    return mem.value;
  }

  const stored = await idbGet<ScheduleEnvelope>(STORE_SCHEDULES, key);
  if (
    stored &&
    stored.version === params.datasetVersion &&
    nowMs - stored.storedAtMs <= SCHEDULE_TTL_MS
  ) {
    memoryScheduleCache.set(key, stored);
    return stored.value;
  }

  return null;
}

export async function setCachedVerifiedSchedule(
  params: {
    originStopId: string;
    destinationStopId: string;
    journeyDate: string;
    datasetVersion: string;
    direction: 'direct' | 'full';
  },
  response: JourneySearchResponse,
): Promise<void> {
  const key = buildScheduleCacheKey(params);
  const staticOnly = stripLiveFieldsFromSchedule(response);
  const envelope: ScheduleEnvelope = {
    key,
    version: params.datasetVersion,
    journeyDate: params.journeyDate,
    storedAtMs: Date.now(),
    value: staticOnly,
  };
  memoryScheduleCache.set(key, envelope);
  await idbPut<ScheduleEnvelope>(STORE_SCHEDULES, envelope);
}

export function clearMemoryTimetableCache(): void {
  memoryPartitionCache.clear();
  memoryScheduleCache.clear();
  activeDatasetVersion = null;
}
