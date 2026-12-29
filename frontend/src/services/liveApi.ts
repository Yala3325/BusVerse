import { API_BASE_URL } from '@/services/apiConfig';
import type { VehiclesPayload } from '@/types/transit';

const REQUEST_TIMEOUT_MS = 22000;

/**
 * Fetches cached, normalized live APSRTC GPS observations from the BusVerse backend.
 * Returns an honest unavailable payload on network/server failure without fabricating data.
 */
export async function fetchLiveVehicles(signal?: AbortSignal): Promise<VehiclesPayload> {
  const timeoutController = new AbortController();
  const timerId = window.setTimeout(() => timeoutController.abort(), REQUEST_TIMEOUT_MS);

  const onExternalAbort = () => timeoutController.abort();
  signal?.addEventListener('abort', onExternalAbort);

  try {
    const response = await fetch(`${API_BASE_URL.replace(/\/$/, '')}/api/v1/vehicles`, {
      signal: timeoutController.signal,
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = (await response.json()) as VehiclesPayload;
    return data;
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Network error';
    return {
      status: {
        state: 'unavailable',
        sourceUrl: `${API_BASE_URL}/api/v1/vehicles`,
        lastCheckedAt: new Date().toISOString(),
        lastSuccessAt: null,
        reportedVehicleCount: 0,
        freshVehicleCount: 0,
        staleVehicleCount: 0,
        unavailableVehicleCount: 0,
        newestFixAgeSeconds: null,
        message: `Unable to reach BusVerse live feed (${reason}).`,
      },
      vehicles: [],
    };
  } finally {
    window.clearTimeout(timerId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}
