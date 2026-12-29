import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchLiveVehicles } from '@/services/liveApi';
import type {
  FeedConnectionState,
  FeedStatus,
  FrontendErrorKind,
  GpsFreshness,
  VehicleObservation,
} from '@/types/transit';

const DEFAULT_POLL_MS = 28000;
const MIN_POLL_MS = 20000;
const MAX_BACKOFF_MS = 60000;
const BASE_BACKOFF_MS = 3000;
const NON_RETRYABLE_COOLDOWN_MS = 120000;
const FRESH_THRESHOLD_SEC = 120;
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
  const [vehicles, setVehicles] = useState<VehicleObservation[]>([]);
  const [feedStatus, setFeedStatus] = useState<FeedStatus | null>(null);
  const [connectionState, setConnectionState] = useState<FeedConnectionState>('loading');
  const [frontendErrorKind, setFrontendErrorKind] = useState<FrontendErrorKind | null>(null);
  const [nextReconnectInSec, setNextReconnectInSec] = useState<number | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const inflightRef = useRef<boolean>(false);
  const pollTimerRef = useRef<number | null>(null);
  const hasConnectedOnceRef = useRef<boolean>(false);
  const consecutiveFailuresRef = useRef(0);
  const lastValidRef = useRef<{
    vehicles: VehicleObservation[];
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

      if (hasConnectedOnceRef.current && lastValidRef.current !== null) {
        setConnectionState((prev) => (prev === 'online' ? prev : 'reconnecting'));
      }

      const result = await fetchLiveVehicles(controller.signal);
      inflightRef.current = false;
      if (controller.signal.aborted) return;

      const nowMs = Date.now();
      const normalPollMs = getPollIntervalMs();

      if (result.ok) {
        hasConnectedOnceRef.current = true;
        consecutiveFailuresRef.current = 0;
        setFrontendErrorKind(null);
        const { payload } = result;

        if (payload.vehicles.length > 0) {
          if (payload.status.usingCachedSnapshot || payload.status.state === 'degraded') {
            setConnectionState('degraded');
          } else {
            lastValidRef.current = {
              vehicles: payload.vehicles,
              status: payload.status,
              storedAtMs: nowMs,
            };
            setConnectionState('online');
          }
          setVehicles(payload.vehicles);
          setFeedStatus(payload.status);
          setNextReconnectInSec(payload.status.retryInSeconds ?? null);
          scheduleNextPoll(normalPollMs, () => void loadSnapshot(false));
          return;
        }

        const saved = lastValidRef.current;
        if (saved && nowMs - saved.storedAtMs <= MAX_CLIENT_PRESERVATION_MS) {
          const reeval = reevaluateSnapshotFreshness(saved.vehicles, nowMs);
          setVehicles(reeval.vehicles);
          setConnectionState('degraded');
          setFeedStatus({
            ...payload.status,
            state: 'degraded',
            activeSource: 'cache',
            usingCachedSnapshot: true,
            lastSuccessAt: saved.status.lastSuccessAt,
            reportedVehicleCount: reeval.vehicles.length,
            freshVehicleCount: reeval.freshCount,
            staleVehicleCount: reeval.staleCount,
            unavailableVehicleCount: reeval.unavailableCount,
            newestFixAgeSeconds: reeval.newestFixAgeSeconds,
            message:
              payload.status.message ||
              'GPS feed temporarily interrupted. Showing last known bus locations.',
          });
          setNextReconnectInSec(Math.round(normalPollMs / 1000));
        } else {
          setVehicles([]);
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
        const reeval = reevaluateSnapshotFreshness(saved.vehicles, nowMs);
        setVehicles(reeval.vehicles);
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
          reportedVehicleCount: reeval.vehicles.length,
          freshVehicleCount: reeval.freshCount,
          staleVehicleCount: reeval.staleCount,
          unavailableVehicleCount: reeval.unavailableCount,
          newestFixAgeSeconds: reeval.newestFixAgeSeconds,
          message: result.message,
        });
      } else {
        setVehicles([]);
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
      const reeval = reevaluateSnapshotFreshness(vehicles, nowMs);
      setVehicles(reeval.vehicles);
      setFeedStatus((prev) =>
        prev
          ? {
              ...prev,
              freshVehicleCount: reeval.freshCount,
              staleVehicleCount: reeval.staleCount,
              unavailableVehicleCount: reeval.unavailableCount,
              newestFixAgeSeconds: reeval.newestFixAgeSeconds,
            }
          : prev,
      );
    }, 30000);
    return () => window.clearInterval(ticker);
  }, [connectionState, vehicles]);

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

  return {
    vehicles,
    feedStatus,
    connectionState,
    isLoading: connectionState === 'loading',
    frontendErrorKind,
    nextReconnectInSec,
    refreshNow: () => loadSnapshot(true),
  };
}
