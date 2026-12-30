import { LIVE_API_BASE } from '@/services/apiConfig';
import type { FrontendErrorKind, VehicleObservation, VehiclesPayload } from '@/types/transit';

const REQUEST_TIMEOUT_MS = 16000;

export type LiveFetchResult =
  | { ok: true; payload: VehiclesPayload }
  | {
      ok: false;
      errorKind: FrontendErrorKind;
      httpStatus: number | null;
      retryAfterSeconds: number | null;
      retryable: boolean;
      message: string;
    };

function parseRetryAfterHeader(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const numeric = Number(headerVal);
  if (Number.isFinite(numeric) && numeric >= 0) {
    return Math.max(1, Math.ceil(numeric));
  }
  const parsedDate = Date.parse(headerVal);
  if (Number.isFinite(parsedDate)) {
    return Math.max(1, Math.ceil((parsedDate - Date.now()) / 1000));
  }
  return null;
}

function classifyHttpStatus(status: number): {
  errorKind: FrontendErrorKind;
  retryable: boolean;
} {
  if (status === 403) return { errorKind: 'http_403', retryable: false };
  if (status === 404) return { errorKind: 'http_404', retryable: false };
  if (status === 413) return { errorKind: 'payload_limit', retryable: false };
  if (status === 429) return { errorKind: 'http_429', retryable: true };
  if (status === 500) return { errorKind: 'http_500', retryable: true };
  if (status === 503) return { errorKind: 'http_503', retryable: true };
  if (status >= 500 || status === 408) {
    return { errorKind: 'server_error', retryable: true };
  }
  return { errorKind: 'network_error', retryable: false };
}

function hydrateVehiclesPayload(raw: unknown): VehiclesPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const candidate = raw as Partial<VehiclesPayload>;
  if (!candidate.status || typeof candidate.status !== 'object') return null;
  if (!['online', 'degraded', 'unavailable'].includes(candidate.status.state)) return null;
  if (!Array.isArray(candidate.vehicles)) return null;

  const fallbackReceivedAt =
    candidate.status.fetchedAt ?? candidate.status.lastCheckedAt ?? new Date().toISOString();

  const hydratedVehicles: VehicleObservation[] = [];
  for (const item of candidate.vehicles) {
    if (!item || typeof item !== 'object') continue;
    const rawVeh = item as Partial<VehicleObservation>;
    if (!rawVeh.vehicleId) continue;
    hydratedVehicles.push({
      vehicleId: rawVeh.vehicleId,
      registrationNumber: rawVeh.registrationNumber ?? null,
      tripId: rawVeh.tripId ?? null,
      routeId: rawVeh.routeId ?? null,
      serviceNumber: rawVeh.serviceNumber ?? null,
      busCategory: rawVeh.busCategory ?? 'unclassified',
      rawServiceType: rawVeh.rawServiceType ?? null,
      ac: rawVeh.ac ?? null,
      lowFloor: rawVeh.lowFloor ?? null,
      operator: rawVeh.operator ?? null,
      vehicleStatus: rawVeh.vehicleStatus ?? null,
      depot: rawVeh.depot ?? null,
      startDate: rawVeh.startDate ?? null,
      scheduleRelationship: rawVeh.scheduleRelationship ?? null,
      occupancyStatus: rawVeh.occupancyStatus ?? null,
      isPassengerService: rawVeh.isPassengerService ?? true,
      seatsFree: typeof rawVeh.seatsFree === 'number' ? rawVeh.seatsFree : null,
      seatsTotal: typeof rawVeh.seatsTotal === 'number' ? rawVeh.seatsTotal : null,
      latitude: typeof rawVeh.latitude === 'number' ? rawVeh.latitude : null,
      longitude: typeof rawVeh.longitude === 'number' ? rawVeh.longitude : null,
      bearing: typeof rawVeh.bearing === 'number' ? rawVeh.bearing : null,
      speedKmh: typeof rawVeh.speedKmh === 'number' ? rawVeh.speedKmh : null,
      observedAt: rawVeh.observedAt ?? null,
      receivedAt: rawVeh.receivedAt ?? fallbackReceivedAt,
      freshness: rawVeh.freshness ?? 'unavailable',
      currentStatus: rawVeh.currentStatus ?? null,
      currentStopSequence: rawVeh.currentStopSequence ?? null,
      upcomingStopId: rawVeh.upcomingStopId ?? null,
      upcomingStopName: rawVeh.upcomingStopName ?? null,
      routeOrigin: rawVeh.routeOrigin ?? null,
      routeDestination: rawVeh.routeDestination ?? null,
      upcomingStopDelaySec: rawVeh.upcomingStopDelaySec ?? null,
      scheduledArrivalAt: rawVeh.scheduledArrivalAt ?? null,
      upcomingEtaAt: rawVeh.upcomingEtaAt ?? null,
      etaSource: rawVeh.etaSource ?? null,
    });
  }

  return {
    status: candidate.status,
    vehicles: hydratedVehicles,
  };
}

/**
 * Fetches live APSRTC vehicle positions from the same-origin Vercel Serverless endpoint
 * (`/api/live/vehicles`), independent of the Render ML/GTFS service.
 */
export async function fetchLiveVehicles(signal?: AbortSignal): Promise<LiveFetchResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      errorKind: 'offline',
      httpStatus: null,
      retryAfterSeconds: null,
      retryable: true,
      message: 'Browser is offline.',
    };
  }

  const timeoutController = new AbortController();
  let timedOut = false;
  const timerId = globalThis.setTimeout(() => {
    timedOut = true;
    timeoutController.abort();
  }, REQUEST_TIMEOUT_MS);

  const onExternalAbort = () => timeoutController.abort();
  signal?.addEventListener('abort', onExternalAbort);

  try {
    const response = await fetch(`${LIVE_API_BASE}/api/live/vehicles`, {
      signal: timeoutController.signal,
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      const { errorKind, retryable } = classifyHttpStatus(response.status);
      const retryAfterSeconds = parseRetryAfterHeader(response.headers.get('retry-after'));
      return {
        ok: false,
        errorKind,
        httpStatus: response.status,
        retryAfterSeconds,
        retryable,
        message: `Live tracking endpoint returned HTTP ${response.status}.`,
      };
    }

    let rawJson: unknown;
    try {
      rawJson = await response.json();
    } catch {
      return {
        ok: false,
        errorKind: 'invalid_payload',
        httpStatus: response.status,
        retryAfterSeconds: null,
        retryable: true,
        message: 'Live tracking endpoint returned invalid JSON.',
      };
    }

    const hydrated = hydrateVehiclesPayload(rawJson);
    if (!hydrated) {
      return {
        ok: false,
        errorKind: 'invalid_payload',
        httpStatus: response.status,
        retryAfterSeconds: null,
        retryable: true,
        message: 'Received malformed live telemetry payload.',
      };
    }

    return { ok: true, payload: hydrated };
  } catch (error) {
    if (signal?.aborted && !timedOut) {
      return {
        ok: false,
        errorKind: 'network_error',
        httpStatus: null,
        retryAfterSeconds: null,
        retryable: false,
        message: 'Request superseded.',
      };
    }
    if (timedOut) {
      return {
        ok: false,
        errorKind: 'timeout',
        httpStatus: null,
        retryAfterSeconds: null,
        retryable: true,
        message: 'Live tracking request timed out.',
      };
    }
    const reason = error instanceof Error ? error.message : 'Network error';
    return {
      ok: false,
      errorKind: 'network_error',
      httpStatus: null,
      retryAfterSeconds: null,
      retryable: true,
      message: `Live GPS connection interrupted (${reason}).`,
    };
  } finally {
    globalThis.clearTimeout(timerId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function checkVercelLiveHealth(signal?: AbortSignal): Promise<boolean> {
  try {
    const resp = await fetch(`${LIVE_API_BASE}/api/health`, {
      signal,
      headers: { Accept: 'application/json' },
    });
    return resp.ok;
  } catch {
    return false;
  }
}
