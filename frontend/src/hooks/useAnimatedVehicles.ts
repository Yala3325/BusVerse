import { useEffect, useRef, useState } from 'react';
import type { RouteDetail, VehicleObservation } from '@/types/transit';
import { matchPointToRoute } from '@/utils/roadMatch';

interface TweenState {
  fromLon: number;
  fromLat: number;
  toLon: number;
  toLat: number;
  startTime: number;
  observedAt: string | null;
}

const TWEEN_DURATION_MS = 1400;

/**
 * Smoothly animates vehicle markers between consecutive genuine GPS observations.
 * Stops movement immediately whenever observedAt/coordinates stop changing (no extrapolation).
 * Applies verified route-geometry road matching to the active selected route.
 */
export function useAnimatedVehicles(
  vehicles: VehicleObservation[],
  selectedVehicleId: string | null,
  activeRoute: RouteDetail | null,
): VehicleObservation[] {
  const tweenMapRef = useRef<Map<string, TweenState>>(new Map());
  const [rendered, setRendered] = useState<VehicleObservation[]>(vehicles);

  useEffect(() => {
    const now = performance.now();
    const nextTweens = tweenMapRef.current;
    let hasActiveTween = false;

    for (const v of vehicles) {
      if (v.latitude === null || v.longitude === null) continue;

      let targetLon = v.longitude;
      let targetLat = v.latitude;
      if (
        activeRoute &&
        (v.vehicleId === selectedVehicleId || (v.routeId && v.routeId === activeRoute.route.routeId)) &&
        activeRoute.geometry.length >= 2
      ) {
        const snapped = matchPointToRoute(v.longitude, v.latitude, activeRoute.geometry);
        if (snapped.matched) {
          targetLon = snapped.longitude;
          targetLat = snapped.latitude;
        }
      }

      const prev = nextTweens.get(v.vehicleId);
      if (!prev) {
        nextTweens.set(v.vehicleId, {
          fromLon: targetLon,
          fromLat: targetLat,
          toLon: targetLon,
          toLat: targetLat,
          startTime: now - TWEEN_DURATION_MS,
          observedAt: v.observedAt,
        });
      } else if (
        v.observedAt !== prev.observedAt &&
        (Math.abs(targetLon - prev.toLon) > 1e-6 || Math.abs(targetLat - prev.toLat) > 1e-6)
      ) {
        const elapsed = Math.min(1, (now - prev.startTime) / TWEEN_DURATION_MS);
        const curLon = prev.fromLon + (prev.toLon - prev.fromLon) * elapsed;
        const curLat = prev.fromLat + (prev.toLat - prev.fromLat) * elapsed;
        nextTweens.set(v.vehicleId, {
          fromLon: curLon,
          fromLat: curLat,
          toLon: targetLon,
          toLat: targetLat,
          startTime: now,
          observedAt: v.observedAt,
        });
        hasActiveTween = true;
      }
    }

    const applyFrame = (frameNow: number): boolean => {
      let stillAnimating = false;
      const nextList = vehicles.map((v) => {
        if (v.latitude === null || v.longitude === null) return v;
        const tw = nextTweens.get(v.vehicleId);
        if (!tw) return v;

        const progress = Math.min(1, Math.max(0, (frameNow - tw.startTime) / TWEEN_DURATION_MS));
        if (progress < 1) stillAnimating = true;

        const eased = 1 - (1 - progress) * (1 - progress);
        const lon = tw.fromLon + (tw.toLon - tw.fromLon) * eased;
        const lat = tw.fromLat + (tw.toLat - tw.fromLat) * eased;

        let roadMatched = false;
        let bearing = v.bearing;
        if (
          activeRoute &&
          (v.vehicleId === selectedVehicleId || (v.routeId && v.routeId === activeRoute.route.routeId)) &&
          activeRoute.geometry.length >= 2
        ) {
          const snapped = matchPointToRoute(v.longitude, v.latitude, activeRoute.geometry);
          roadMatched = snapped.matched;
          if (snapped.matched && snapped.bearing !== null && bearing === null) {
            bearing = snapped.bearing;
          }
        }

        if (progress < 1 || roadMatched) {
          return {
            ...v,
            longitude: lon,
            latitude: lat,
            bearing,
            isInterpolated: progress < 1,
            isRoadMatched: roadMatched,
          };
        }
        return v;
      });
      setRendered(nextList);
      return stillAnimating;
    };

    let rafId = 0;
    const step = (ts: number) => {
      const keepGoing = applyFrame(ts);
      if (keepGoing) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    if (hasActiveTween) {
      rafId = window.requestAnimationFrame(step);
    } else {
      applyFrame(now);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [vehicles, selectedVehicleId, activeRoute]);

  return rendered;
}
