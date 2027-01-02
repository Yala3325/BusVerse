import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchLiveVehicles } from '@/services/liveApi';
import type {
  FeedConnectionState,
  FeedStatus,
  FrontendErrorKind,
  GpsFreshness,
  RouteDetail,
  VehicleObservation,
} from '@/types/transit';
import {
  calculateLiveStatistics,
  type LiveStatistics,
  type NormalizedVehicleRecord,
} from '@/utils/vehicleStats';
import { NormalizedVehicleStore } from '@/utils/vehicleStore';

const DEFAULT_POLL_MS = 28000;
const MIN_POLL_MS = 20000;
const MAX_BACKOFF_MS = 60000;
const BASE_BACKOFF_MS = 3000;
const NON_RETRYABLE_COOLDOWN_MS = 120000;
const FRESH_THRESHOLD_SEC = 180;
const STALE_THRESHOLD_SEC = 600;
const MAX_CLIENT_PRESERVATION_MS = 30 * 60 * 1000;

function getPollIntervalMs(): number {
  const raw = Number(import.meta.env.VITE_POLL_INTERVAL_MS);
  if (Number.isFinite(raw) && raw >= MIN_POLL_MS) {
    return raw;
  }
  return DEFAULT_POLL_MS;
}

export function classifyFreshnessClient(
  observedAtIso: string | null,
  hasValidCoords: boolean,
  nowMs: number,
): GpsFreshness {
  if (!hasValidCoords || !observedAtIso) return 'unavailable';
  const obsMs = Date.parse(observedAtIso);
  if (!Number.isFinite(obsMs)) return 'unavailable';
  const ageSec = (nowMs - obsMs) / 1000;
  if (ageSec < -120) return 'unavailable';
  if (ageSec <= FRESH_THRESHOLD_SEC) return 'fresh';
  if (ageSec <= STALE_THRESHOLD_SEC) return 'stale';
  return 'unavailable';
}

export function reevaluateSnapshotFreshness(
  snapshot: VehicleObservation[],
  nowMs = Date.now(),
): {
  vehicles: VehicleObservation[];
  freshCount: number;
  staleCount: number;
  unavailableCount: number;
  newestFixAgeSeconds: number | null;
} {
  let freshCount = 0;
  let staleCount = 0;
  let unavailableCount = 0;
  let newestObsMs: number | null = null;

  const updated = snapshot.map((v) => {
    const hasCoords = v.latitude !== null && v.longitude !== null;
    const freshness = classifyFreshnessClient(v.observedAt, hasCoords, nowMs);
    if (freshness === 'fresh') freshCount += 1;
    else if (freshness === 'stale') staleCount += 1;
    else unavailableCount += 1;

    if (v.observedAt) {
      const obsMs = Date.parse(v.observedAt);
      if (Number.isFinite(obsMs) && (newestObsMs === null || obsMs > newestObsMs)) {
        newestObsMs = obsMs;
      }
    }

    return freshness === v.freshness ? v : { ...v, freshness };
  });

  const newestFixAgeSeconds =
    newestObsMs !== null ? Math.max(0, Math.round((nowMs - newestObsMs) / 1000)) : null;

  return {
    vehicles: updated,
    freshCount,
    staleCount,
    unavailableCount,
    newestFixAgeSeconds,
  };
}

function computeClientBackoffMs(consecutiveFailures: number, retryAfterSec: number | null): number {
  if (retryAfterSec !== null && retryAfterSec > 0) {
    const jitter = Math.random() * 1000;
    return Math.min(MAX_BACKOFF_MS, retryAfterSec * 1000 + Math.round(jitter));
  }
  const exp = Math.min(Math.max(0, consecutiveFailures - 1), 4);
  const base = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, exp));
  const jitter = Math.random() * 1200;
  return Math.round(base + jitter);
}

/**
 * Render-independent live GPS polling hook powered by Vercel Serverless Functions (`/api/live/vehicles`):
 * - Prevents overlapping requests across polls and tab switches.
 * - Exposes accurate 5-state GPS status (`loading`, `online`, `reconnecting`, `degraded`, `unavailable`).
 * - Honors HTTP Retry-After (429), backs off cleanly, avoids hammering permanent 403/404 errors.
 * - Preserves last-known bus positions and original GPS timestamps across outages without wiping the map.
 * - Automatically reconnects when internet returns (`online`) or browser tab regains visibility.
 */
export function useLiveVehicles() {
  const storeRef = useRef<NormalizedVehicleStore>(new NormalizedVehicleStore());
  const [vehicles, setVehicles] = useState<NormalizedVehicleRecord[]>([]);
  const [liveStats, setLiveStats] = useState<LiveStatistics>(() =>
    calculateLiveStatistics([]),
  );
  const [feedStatus, setFeedStatus] = useState<FeedStatus | null>(null);
  const [connectionState, setConnectionState] = useState<FeedConnectionState>('loading');
  const [frontendErrorKind, setFrontendErrorKind] = useState<FrontendErrorKind | null>(null);
  const [nextReconnectInSec, setNextReconnectInSec] = useState<number | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const inflightRef = useRef<boolean>(false);
  const pollTimerRef = useRef<number | null>(null);
  const hasConnectedOnceRef = useRef<boolean>(false);
  const consecutiveFailuresRef = useRef(0);
  const lastValidRef = useRef<{
    vehicles: NormalizedVehicleRecord[];
    status: FeedStatus;
    storedAtMs: number;
  } | null>(null);

  const clearScheduledPoll = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const scheduleNextPoll = useCallback(
    (delayMs: number, triggerFn: () => void) => {
      clearScheduledPoll();
      pollTimerRef.current = window.setTimeout(() => {
        if (document.visibilityState === 'visible') {
          triggerFn();
        } else {
          scheduleNextPoll(delayMs, triggerFn);
        }
      }, delayMs);
    },
    [clearScheduledPoll],
  );

  const loadSnapshot = useCallback(
    async (manualTrigger = false) => {
      if (inflightRef.current && !manualTrigger) {
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      inflightRef.current = true;
      setIsRefreshing(true);

      if (hasConnectedOnceRef.current && lastValidRef.current !== null) {
        setConnectionState((prev) => (prev === 'online' ? prev : 'reconnecting'));
      }

      const result = await fetchLiveVehicles(controller.signal);
      inflightRef.current = false;
      if (controller.signal.aborted) {
        setIsRefreshing(false);
        return;
      }
      setIsRefreshing(false);

      const nowMs = Date.now();
      const normalPollMs = getPollIntervalMs();

      if (result.ok) {
        hasConnectedOnceRef.current = true;
        consecutiveFailuresRef.current = 0;
        setFrontendErrorKind(null);
        const { payload } = result;

        if (payload.vehicles.length > 0) {
          const existingCount = storeRef.current.getAll().length;
          const isSuspiciousPartialDrop =
            existingCount >= 1000 &&
            (payload.status.activeSource === 'failover' ||
              payload.vehicles.length < Math.floor(existingCount * 0.45));

          const normalized = storeRef.current.ingest(payload.vehicles, {
            nowMs,
            preserveUnmentioned: isSuspiciousPartialDrop,
            lastFeedUpdate: payload.status.latestFixAt ?? payload.status.lastSuccessAt,
            lastSuccessfulFetch: payload.status.fetchedAt ?? new Date(nowMs).toISOString(),
          });
          const computedStats = storeRef.current.getStatistics(normalized, nowMs);
          const reconciledStatus: FeedStatus = {
            ...payload.status,
            reportedVehicleCount: computedStats.totalEvaluatedVehicles,
            freshVehicleCount: computedStats.freshGPS,
            staleVehicleCount: computedStats.delayedGPS,
            unavailableVehicleCount: computedStats.unavailableGPS,
            usingCachedSnapshot: payload.status.usingCachedSnapshot || isSuspiciousPartialDrop,
            message: isSuspiciousPartialDrop
              ? 'Partial upstream response detected; preserving last known positions for unmentioned buses.'
              : payload.status.message,
          };

          if (
            payload.status.usingCachedSnapshot ||
            payload.status.state === 'degraded' ||
            isSuspiciousPartialDrop
          ) {
            setConnectionState('degraded');
          } else {
            lastValidRef.current = {
              vehicles: normalized,
              status: reconciledStatus,
              storedAtMs: nowMs,
            };
            setConnectionState('online');
          }
          setVehicles(normalized);
          setLiveStats(computedStats);
          setFeedStatus(reconciledStatus);
          setNextReconnectInSec(reconciledStatus.retryInSeconds ?? null);
          scheduleNextPoll(normalPollMs, () => void loadSnapshot(false));
          return;
        }

        const saved = lastValidRef.current;
        if (saved && nowMs - saved.storedAtMs <= MAX_CLIENT_PRESERVATION_MS) {
          const reevalList = storeRef.current.reevaluateAll(nowMs);
          const computedStats = storeRef.current.getStatistics(reevalList, nowMs);
          setVehicles(reevalList);
          setLiveStats(computedStats);
          setConnectionState('degraded');
          setFeedStatus({
            ...payload.status,
            state: 'degraded',
            activeSource: 'cache',
            usingCachedSnapshot: true,
            lastSuccessAt: saved.status.lastSuccessAt,
            reportedVehicleCount: computedStats.totalEvaluatedVehicles,
            freshVehicleCount: computedStats.freshGPS,
            staleVehicleCount: computedStats.delayedGPS,
            unavailableVehicleCount: computedStats.unavailableGPS,
            newestFixAgeSeconds: saved.status.newestFixAgeSeconds,
            message:
              payload.status.message ||
              'Live tracking is temporarily unavailable. Showing the last known position.',
          });
          setNextReconnectInSec(Math.round(normalPollMs / 1000));
        } else {
          storeRef.current.clear();
          setVehicles([]);
          setLiveStats(calculateLiveStatistics([], { nowMs }));
          setConnectionState('unavailable');
          setFeedStatus(payload.status);
          setNextReconnectInSec(null);
        }

        scheduleNextPoll(normalPollMs, () => void loadSnapshot(false));
        return;
      }

      // Classify error and compute provider-friendly backoff (no hammering permanent 403/404s)
      consecutiveFailuresRef.current += 1;
      setFrontendErrorKind(result.errorKind);
      const delayMs = result.retryable
        ? computeClientBackoffMs(consecutiveFailuresRef.current, result.retryAfterSeconds)
        : NON_RETRYABLE_COOLDOWN_MS;
      const retrySec = Math.max(1, Math.round(delayMs / 1000));
      setNextReconnectInSec(retrySec);

      const saved = lastValidRef.current;
      if (saved && nowMs - saved.storedAtMs <= MAX_CLIENT_PRESERVATION_MS) {
        const reevalList = storeRef.current.reevaluateAll(nowMs);
        const computedStats = storeRef.current.getStatistics(reevalList, nowMs);
        setVehicles(reevalList);
        setLiveStats(computedStats);
        setConnectionState(
          result.retryable && consecutiveFailuresRef.current <= 2 ? 'reconnecting' : 'degraded',
        );
        setFeedStatus({
          state: 'degraded',
          provider: saved.status.provider,
          sourceUrl: saved.status.sourceUrl,
          activeSource: 'cache',
          usingCachedSnapshot: true,
          consecutiveFailures: consecutiveFailuresRef.current,
          circuitState: 'open',
          retryInSeconds: retrySec,
          lastErrorCode: result.errorKind,
          lastCheckedAt: new Date(nowMs).toISOString(),
          lastSuccessAt: saved.status.lastSuccessAt,
          reportedVehicleCount: computedStats.totalEvaluatedVehicles,
          freshVehicleCount: computedStats.freshGPS,
          staleVehicleCount: computedStats.delayedGPS,
          unavailableVehicleCount: computedStats.unavailableGPS,
          newestFixAgeSeconds: saved.status.newestFixAgeSeconds,
          message: result.message,
        });
      } else {
        setVehicles([]);
        setLiveStats(calculateLiveStatistics([], { nowMs }));
        setConnectionState(
          !hasConnectedOnceRef.current && result.retryable && consecutiveFailuresRef.current === 1
            ? 'reconnecting'
            : 'unavailable',
        );
        setFeedStatus({
          state: 'unavailable',
          sourceUrl: saved?.status.sourceUrl ?? '/api/live/vehicles',
          activeSource: 'none',
          usingCachedSnapshot: false,
          consecutiveFailures: consecutiveFailuresRef.current,
          circuitState: 'open',
          retryInSeconds: retrySec,
          lastErrorCode: result.errorKind,
          lastCheckedAt: new Date(nowMs).toISOString(),
          lastSuccessAt: saved?.status.lastSuccessAt ?? null,
          reportedVehicleCount: 0,
          freshVehicleCount: 0,
          staleVehicleCount: 0,
          unavailableVehicleCount: 0,
          newestFixAgeSeconds: null,
          message: result.message,
        });
      }

      scheduleNextPoll(delayMs, () => void loadSnapshot(false));
    },
    [scheduleNextPoll],
  );

  // Periodically re-evaluate ages of preserved coordinates while disconnected
  useEffect(() => {
    if (
      (connectionState !== 'degraded' && connectionState !== 'reconnecting') ||
      vehicles.length === 0
    ) {
      return;
    }
    const ticker = window.setInterval(() => {
      const nowMs = Date.now();
      const reevalList = storeRef.current.reevaluateAll(nowMs);
      const computedStats = storeRef.current.getStatistics(reevalList, nowMs);
      setVehicles(reevalList);
      setLiveStats(computedStats);
      setFeedStatus((prev) =>
        prev
          ? {
              ...prev,
              reportedVehicleCount: computedStats.totalEvaluatedVehicles,
              freshVehicleCount: computedStats.freshGPS,
              staleVehicleCount: computedStats.delayedGPS,
              unavailableVehicleCount: computedStats.unavailableGPS,
            }
          : prev,
      );
    }, 30000);
    return () => window.clearInterval(ticker);
  }, [connectionState, vehicles.length]);

  // Initial load + auto-recovery on online / visibility regain
  useEffect(() => {
    void loadSnapshot(false);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void loadSnapshot(false);
      }
    };
    const handleOnline = () => {
      consecutiveFailuresRef.current = 0;
      setFrontendErrorKind(null);
      if (lastValidRef.current !== null) {
        setConnectionState('reconnecting');
      }
      void loadSnapshot(true);
    };
    const handleOffline = () => {
      setFrontendErrorKind('offline');
      const hasSaved = Boolean(lastValidRef.current?.vehicles.length);
      setConnectionState(hasSaved ? 'degraded' : 'unavailable');
      setFeedStatus((prev) =>
        prev
          ? {
              ...prev,
              state: hasSaved ? 'degraded' : 'unavailable',
              activeSource: hasSaved ? 'cache' : 'none',
              usingCachedSnapshot: hasSaved,
              lastErrorCode: 'offline',
              message: 'Browser offline — showing last known bus locations.',
            }
          : prev,
      );
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      clearScheduledPoll();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      abortRef.current?.abort();
    };
  }, [loadSnapshot, clearScheduledPoll]);

  const hydrateVehicleRoute = useCallback((vehicleId: string, detail: RouteDetail) => {
    storeRef.current.hydrateFromRouteDetail(vehicleId, detail);
    const updated = storeRef.current.getAll();
    setVehicles(updated);
  }, []);

  const findVerifiedVehicle = useCallback(
    (identity: { vehicleId?: string | null; tripId?: string | null; serviceDate?: string | null }) =>
      storeRef.current.findVerified(identity),
    [],
  );

  return {
    vehicles,
    liveStats,
    feedStatus,
    connectionState,
    isLoading: connectionState === 'loading',
    isRefreshing,
    frontendErrorKind,
    nextReconnectInSec,
    refreshNow: () => loadSnapshot(true),
    hydrateVehicleRoute,
    findVerifiedVehicle,
  };
}
