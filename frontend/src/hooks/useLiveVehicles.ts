import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchLiveVehicles } from '@/services/liveApi';
import type { FeedConnectionState, FeedStatus, VehicleObservation } from '@/types/transit';

const DEFAULT_POLL_MS = 20000;
const MIN_POLL_MS = 15000;

function getPollIntervalMs(): number {
  const raw = Number(import.meta.env.VITE_POLL_INTERVAL_MS);
  if (Number.isFinite(raw) && raw >= MIN_POLL_MS) {
    return raw;
  }
  return DEFAULT_POLL_MS;
}

/**
 * Polls live APSRTC GPS observations at a provider-safe interval (>= 15s),
 * pausing when the browser tab is hidden and preserving honest feed status.
 */
export function useLiveVehicles() {
  const [vehicles, setVehicles] = useState<VehicleObservation[]>([]);
  const [feedStatus, setFeedStatus] = useState<FeedStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const abortRef = useRef<AbortController | null>(null);

  const loadSnapshot = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const payload = await fetchLiveVehicles(controller.signal);
    if (controller.signal.aborted) return;

    setVehicles(payload.vehicles);
    setFeedStatus(payload.status);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    const intervalMs = getPollIntervalMs();
    void loadSnapshot();

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadSnapshot();
      }
    }, intervalMs);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void loadSnapshot();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      abortRef.current?.abort();
    };
  }, [loadSnapshot]);

  const connectionState: FeedConnectionState = isLoading
    ? 'loading'
    : feedStatus?.state ?? 'unavailable';

  return {
    vehicles,
    feedStatus,
    connectionState,
    isLoading,
    refreshNow: loadSnapshot,
  };
}
