import { API_BASE_URL as BASE } from '@/services/apiConfig';
import type { DelayPrediction, VehicleObservation } from '@/types/transit';

/**
 * Requests a gated BusVerse ML delay prediction + SHAP factors for a live vehicle.
 */
export async function fetchDelayPrediction(
  bus: VehicleObservation,
  signal?: AbortSignal,
): Promise<DelayPrediction> {
  try {
    const params = new URLSearchParams();
    if (bus.observedAt) params.set('observed_at', bus.observedAt);
    if (bus.upcomingStopId) params.set('stop_id', bus.upcomingStopId);
    if (bus.currentStopSequence && bus.currentStopSequence > 0) {
      params.set('stop_sequence', String(bus.currentStopSequence));
    }
    if (bus.upcomingStopDelaySec !== null) {
      params.set('prev_delay_seconds', String(bus.upcomingStopDelaySec));
    }
    if (bus.speedKmh !== null && bus.speedKmh >= 0) {
      params.set('current_speed_kmh', String(bus.speedKmh));
    }

    const response = await fetch(`${BASE}/api/v1/predict-delay?${params.toString()}`, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as DelayPrediction;
  } catch {
    return {
      available: false,
      source: 'ml_prediction',
      predictedDelayMinutes: null,
      topFactors: [],
      evaluation: null,
      message: 'ML delay prediction service unavailable.',
    };
  }
}
