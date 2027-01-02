import { RefreshCw } from 'lucide-react';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Language, RouteDetail, ThemeMode, VehicleObservation } from '@/types/transit';
import { BUS_LIVERY_SPECS, buildTopViewBusSvg, resolveLiveryKey } from '@/utils/busSvgMarkers';
import { getBusCategory } from '@/utils/busCategories';
import { t } from '@/utils/i18n';
import { AP_CENTER, AP_DEFAULT_ZOOM, AP_MAX_ZOOM, AP_MIN_ZOOM } from '@/utils/mapConfig';
import { computeRouteArcLengths, haversineMeters, splitRouteAtDistance } from '@/utils/roadMatch';
import type { RadarViewportHandle } from './RadarViewport';

interface FallbackRasterMapProps {
  language: Language;
  theme: ThemeMode;
  vehicles: VehicleObservation[];
  selectedVehicleId: string | null;
  routeOverlay: RouteDetail | null;
  endpointMarkers?: {
    origin: { longitude: number; latitude: number; label: string };
    destination: { longitude: number; latitude: number; label: string };
  } | null;
  routeFitToken?: number;
  rangeCenter?: { longitude: number; latitude: number } | null;
  filterByRange?: boolean;
  isFollowing: boolean;
  onSelectVehicle: (vehicleId: string) => void;
  onStopFollowing: () => void;
  onClearRouteOverlay: () => void;
  onRetryWebGl?: () => void;
  onOpenAttribution?: () => void;
}

const TILE_SIZE = 256;

function lngLatToWorldPx(lng: number, lat: number, zoom: number): { x: number; y: number } {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function clampZoom(z: number): number {
  return Math.max(AP_MIN_ZOOM, Math.min(AP_MAX_ZOOM, Math.round(z)));
}

/**
 * Zero-dependency interactive OpenStreetMap raster tile map fallback for non-WebGL browsers
 * or hardware-disabled devices. Supports pan/drag, zoom, clickable rotating bus markers,
 * verified route polylines, origin/destination pins, and Follow Bus.
 */
export const FallbackRasterMap = forwardRef<RadarViewportHandle, FallbackRasterMapProps>(
  function FallbackRasterMap(
    {
      language,
      theme,
      vehicles,
      selectedVehicleId,
      routeOverlay,
      endpointMarkers = null,
      routeFitToken = 0,
      rangeCenter = null,
      filterByRange = false,
      isFollowing,
      onSelectVehicle,
      onStopFollowing,
      onClearRouteOverlay,
      onRetryWebGl,
      onOpenAttribution,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const [size, setSize] = useState<{ width: number; height: number }>({ width: 800, height: 500 });
    const [center, setCenter] = useState<[number, number]>(() =>
      rangeCenter ? [rangeCenter.longitude, rangeCenter.latitude] : AP_CENTER,
    );
    const [zoom, setZoom] = useState<number>(() => (filterByRange ? 11 : Math.round(AP_DEFAULT_ZOOM)));
    const [tileErrorCount, setTileErrorCount] = useState(0);
    const [tileVersion, setTileVersion] = useState(0);

    const dragRef = useRef<{
      startX: number;
      startY: number;
      originCenter: [number, number];
      moved: boolean;
    } | null>(null);

    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const updateSize = () => {
        if (el.clientWidth > 0 && el.clientHeight > 0) {
          setSize({ width: el.clientWidth, height: el.clientHeight });
        }
      };
      updateSize();
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        zoomIn: () => setZoom((z) => clampZoom(z + 1)),
        zoomOut: () => setZoom((z) => clampZoom(z - 1)),
        resetView: () => {
          setCenter(filterByRange && rangeCenter ? [rangeCenter.longitude, rangeCenter.latitude] : AP_CENTER);
          setZoom(filterByRange ? 11 : Math.round(AP_DEFAULT_ZOOM));
        },
        fitAllBuses: () => {
          const pts = vehicles.filter((v) => v.latitude !== null && v.longitude !== null);
          if (pts.length === 0) {
            setCenter(AP_CENTER);
            setZoom(Math.round(AP_DEFAULT_ZOOM));
            return;
          }
          const avgLon = pts.reduce((sum, v) => sum + (v.longitude ?? 0), 0) / pts.length;
          const avgLat = pts.reduce((sum, v) => sum + (v.latitude ?? 0), 0) / pts.length;
          setCenter([avgLon, avgLat]);
          setZoom(7);
        },
        flyToLocation: (longitude: number, latitude: number, nextZoom = 12) => {
          setCenter([longitude, latitude]);
          setZoom(clampZoom(nextZoom));
        },
      }),
      [vehicles, filterByRange, rangeCenter],
    );

    const selectedVehicle = useMemo(
      () => vehicles.find((v) => v.vehicleId === selectedVehicleId) ?? null,
      [vehicles, selectedVehicleId],
    );

    // Keep Follow Bus synchronized in fallback mode
    useEffect(() => {
      if (!isFollowing || !selectedVehicle) return;
      if (selectedVehicle.latitude === null || selectedVehicle.longitude === null) return;
      setCenter([selectedVehicle.longitude, selectedVehicle.latitude]);
      setZoom((z) => Math.max(z, 13));
    }, [isFollowing, selectedVehicle?.vehicleId, selectedVehicle?.latitude, selectedVehicle?.longitude]);

    // Fit route bounds when routeOverlay is applied
    useEffect(() => {
      if (!routeOverlay || routeFitToken === 0) return;
      const coords =
        routeOverlay.geometry.length >= 2
          ? routeOverlay.geometry
          : routeOverlay.stops.map((s) => [s.longitude, s.latitude] as [number, number]);
      if (coords.length === 0) return;
      let minLon = Infinity;
      let maxLon = -Infinity;
      let minLat = Infinity;
      let maxLat = -Infinity;
      for (const [lon, lat] of coords) {
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
      setCenter([(minLon + maxLon) / 2, (minLat + maxLat) / 2]);
      const span = Math.max(maxLon - minLon, maxLat - minLat);
      setZoom(span > 3 ? 7 : span > 1.2 ? 8 : span > 0.4 ? 10 : 12);
    }, [routeOverlay, routeFitToken]);

    const centerWorld = useMemo(
      () => lngLatToWorldPx(center[0], center[1], zoom),
      [center, zoom],
    );

    const worldToScreen = useCallback(
      (lng: number, lat: number) => {
        const pt = lngLatToWorldPx(lng, lat, zoom);
        return {
          x: pt.x - centerWorld.x + size.width / 2,
          y: pt.y - centerWorld.y + size.height / 2,
        };
      },
      [centerWorld, zoom, size.width, size.height],
    );

    // Visible OpenStreetMap raster tiles
    const tiles = useMemo(() => {
      const n = Math.pow(2, zoom);
      const minPxX = centerWorld.x - size.width / 2;
      const maxPxX = centerWorld.x + size.width / 2;
      const minPxY = centerWorld.y - size.height / 2;
      const maxPxY = centerWorld.y + size.height / 2;

      const startTileX = Math.floor(minPxX / TILE_SIZE);
      const endTileX = Math.floor(maxPxX / TILE_SIZE);
      const startTileY = Math.max(0, Math.floor(minPxY / TILE_SIZE));
      const endTileY = Math.min(n - 1, Math.floor(maxPxY / TILE_SIZE));

      const items: Array<{ key: string; url: string; left: number; top: number }> = [];
      for (let ty = startTileY; ty <= endTileY; ty++) {
        for (let tx = startTileX; tx <= endTileX; tx++) {
          const wrappedX = ((tx % n) + n) % n;
          items.push({
            key: `${zoom}-${wrappedX}-${ty}-${tileVersion}`,
            url: `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${ty}.png`,
            left: tx * TILE_SIZE - centerWorld.x + size.width / 2,
            top: ty * TILE_SIZE - centerWorld.y + size.height / 2,
          });
        }
      }
      return items;
    }, [centerWorld, size.width, size.height, zoom, tileVersion]);

    // Visible buses prioritized around viewport (cap DOM SVG markers cleanly at 250 for smooth mobile FPS)
    const visibleMarkers = useMemo(() => {
      const pad = 40;
      const candidates: Array<{
        bus: VehicleObservation;
        x: number;
        y: number;
        distSq: number;
        isSelected: boolean;
      }> = [];

      for (const bus of vehicles) {
        if (bus.latitude === null || bus.longitude === null) continue;
        const pos = worldToScreen(bus.longitude, bus.latitude);
        const isSelected = bus.vehicleId === selectedVehicleId;
        if (
          !isSelected &&
          (pos.x < -pad || pos.x > size.width + pad || pos.y < -pad || pos.y > size.height + pad)
        ) {
          continue;
        }
        const dx = pos.x - size.width / 2;
        const dy = pos.y - size.height / 2;
        candidates.push({
          bus,
          x: pos.x,
          y: pos.y,
          distSq: isSelected ? -1 : dx * dx + dy * dy,
          isSelected,
        });
      }

      if (candidates.length > 250) {
        candidates.sort((a, b) => a.distSq - b.distSq);
        return candidates.slice(0, 250);
      }
      return candidates;
    }, [vehicles, selectedVehicleId, worldToScreen, size.width, size.height]);

    const routePaths = useMemo(() => {
      if (!routeOverlay || routeOverlay.geometry.length < 2) {
        return { full: '', completed: '', upcoming: '' };
      }
      const toSvgPoints = (coords: Array<[number, number]>) =>
        coords
          .map(([lng, lat]) => {
            const p = worldToScreen(lng, lat);
            return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
          })
          .join(' ');

      if (selectedVehicle && selectedVehicle.latitude !== null && selectedVehicle.longitude !== null) {
        // Split route approximately by nearest point distance
        let bestIdx = 0;
        let bestD = Infinity;
        routeOverlay.geometry.forEach(([lng, lat], i) => {
          const d = haversineMeters(selectedVehicle.longitude!, selectedVehicle.latitude!, lng, lat);
          if (d < bestD) {
            bestD = d;
            bestIdx = i;
          }
        });
        if (bestIdx > 0 && bestD <= 450) {
          const arcLengths = computeRouteArcLengths(routeOverlay.geometry);
          const { completed, upcoming } = splitRouteAtDistance(
            routeOverlay.geometry,
            arcLengths,
            arcLengths[bestIdx] ?? 0,
          );
          return {
            full: '',
            completed: toSvgPoints(completed),
            upcoming: toSvgPoints(upcoming),
          };
        }
      }
      return { full: toSvgPoints(routeOverlay.geometry), completed: '', upcoming: '' };
    }, [routeOverlay, selectedVehicle, worldToScreen]);

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      dragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        originCenter: center,
        moved: false,
      };
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) > 4) {
        drag.moved = true;
        onStopFollowing();
      }
      if (!drag.moved) return;

      const scale = TILE_SIZE * Math.pow(2, zoom);
      const origWorld = lngLatToWorldPx(drag.originCenter[0], drag.originCenter[1], zoom);
      const nextWorldX = origWorld.x - dx;
      const nextWorldY = origWorld.y - dy;
      const nextLng = (nextWorldX / scale) * 360 - 180;
      const n = Math.PI - (2 * Math.PI * nextWorldY) / scale;
      const nextLat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
      setCenter([
        Math.max(74, Math.min(87.5, nextLng)),
        Math.max(10, Math.min(22, nextLat)),
      ]);
    };

    const handlePointerUp = () => {
      dragRef.current = null;
    };

    const originPt = useMemo(() => {
      if (endpointMarkers) {
        return {
          ...worldToScreen(endpointMarkers.origin.longitude, endpointMarkers.origin.latitude),
          label: endpointMarkers.origin.label,
        };
      }
      if (routeOverlay && routeOverlay.stops.length >= 2) {
        const s = routeOverlay.stops[0];
        return { ...worldToScreen(s.longitude, s.latitude), label: s.stopName };
      }
      return null;
    }, [endpointMarkers, routeOverlay, worldToScreen]);

    const destPt = useMemo(() => {
      if (endpointMarkers) {
        return {
          ...worldToScreen(endpointMarkers.destination.longitude, endpointMarkers.destination.latitude),
          label: endpointMarkers.destination.label,
        };
      }
      if (routeOverlay && routeOverlay.stops.length >= 2) {
        const s = routeOverlay.stops[routeOverlay.stops.length - 1];
        return { ...worldToScreen(s.longitude, s.latitude), label: s.stopName };
      }
      return null;
    }, [endpointMarkers, routeOverlay, worldToScreen]);

    return (
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={(e) => {
          e.preventDefault();
          setZoom((z) => clampZoom(z + (e.deltaY < 0 ? 1 : -1)));
        }}
        className={`relative h-full w-full select-none overflow-hidden touch-none ${
          theme === 'dark' ? 'bg-[#1F0911]' : 'bg-[#F5EEDC]'
        }`}
        aria-label={t(language, 'mapStageTitle')}
      >
        {/* Raster OSM Base Tiles */}
        <div className="pointer-events-none absolute inset-0">
          {tiles.map((tile) => (
            <img
              key={tile.key}
              src={tile.url}
              alt=""
              draggable={false}
              onError={() => setTileErrorCount((n) => n + 1)}
              style={{
                position: 'absolute',
                left: `${tile.left}px`,
                top: `${tile.top}px`,
                width: `${TILE_SIZE}px`,
                height: `${TILE_SIZE}px`,
                filter: theme === 'dark' ? 'invert(0.9) hue-rotate(180deg) brightness(0.9)' : undefined,
              }}
            />
          ))}
        </div>

        {/* Route Polylines SVG Overlay */}
        {routeOverlay && (
          <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
            {routePaths.full && (
              <polyline
                points={routePaths.full}
                fill="none"
                stroke="#C44317"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeOpacity="0.92"
              />
            )}
            {routePaths.completed && (
              <polyline
                points={routePaths.completed}
                fill="none"
                stroke="#94A3B8"
                strokeWidth="4"
                strokeDasharray="6 6"
                strokeLinecap="round"
              />
            )}
            {routePaths.upcoming && (
              <polyline
                points={routePaths.upcoming}
                fill="none"
                stroke="#C44317"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </svg>
        )}

        {/* Origin / Destination Markers */}
        {originPt && (
          <div
            style={{ left: `${originPt.x}px`, top: `${originPt.y}px` }}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#16A34A] px-2 py-0.5 text-[10px] font-bold text-white shadow"
          >
            From · {originPt.label.slice(0, 12)}
          </div>
        )}
        {destPt && (
          <div
            style={{ left: `${destPt.x}px`, top: `${destPt.y}px` }}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#071827] px-2 py-0.5 text-[10px] font-bold text-white shadow"
          >
            To · {destPt.label.slice(0, 12)}
          </div>
        )}

        {/* Interactive Miniature Bus Markers */}
        {visibleMarkers.map(({ bus, x, y, isSelected }) => {
          const spec = BUS_LIVERY_SPECS[resolveLiveryKey(bus.busCategory)];
          const svg = buildTopViewBusSvg(spec, isSelected ? 22 : 16);
          const categoryLabel =
            bus.busCategory === 'unclassified' ? 'APSRTC' : getBusCategory(bus.busCategory, language);
          return (
            <button
              key={bus.vehicleId}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectVehicle(bus.vehicleId);
              }}
              aria-label={`${categoryLabel} ${bus.serviceNumber ?? bus.registrationNumber ?? ''}`}
              style={{
                left: `${x}px`,
                top: `${y}px`,
                transform: `translate(-50%, -50%)`,
              }}
              className={`absolute flex items-center justify-center rounded-full p-1 transition-transform ${
                isSelected
                  ? 'z-30 ring-2 ring-[#C44317] bg-[#FF643C]/25 scale-110'
                  : 'z-10 hover:scale-110'
              }`}
            >
              <span
                style={{ transform: `rotate(${bus.bearing ?? 0}deg)` }}
                className="inline-block"
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            </button>
          );
        })}

        {/* Status Pill & Attribution / Raster Fallback Notice */}
        <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap items-center gap-2">
          <div className="pointer-events-auto inline-flex items-center gap-2 rounded-lg border border-[#E9DAC8] bg-[#FFFAF3]/95 px-2.5 py-1.5 text-[11px] font-semibold text-[#3D0718] shadow-sm">
            <span>
              {language === 'te'
                ? `రాస్టర్ మ్యాప్ (${vehicles.length.toLocaleString()} బస్సులు)`
                : `2D Compatibility Map · ${vehicles.length.toLocaleString()} buses`}
            </span>
            {onRetryWebGl && (
              <button
                type="button"
                onClick={onRetryWebGl}
                className="inline-flex items-center gap-1 rounded border border-[#E9DAC8] bg-white px-1.5 py-0.5 text-[10px] font-bold text-[#B83208] hover:border-[#B83208]"
              >
                <RefreshCw className="h-2.5 w-2.5" aria-hidden="true" />
                <span>{t(language, 'retryAction')}</span>
              </button>
            )}
          </div>

          {tileErrorCount > 3 && (
            <button
              type="button"
              onClick={() => {
                setTileErrorCount(0);
                setTileVersion((v) => v + 1);
              }}
              className="pointer-events-auto rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-900 shadow-sm"
            >
              Reload map tiles
            </button>
          )}
        </div>

        {routeOverlay && (
          <div className="absolute left-3 bottom-10 z-20 flex items-center gap-2 rounded-lg border border-[#E9DAC8] bg-[#FFFAF3] px-3 py-1.5 text-xs shadow-sm">
            <span className="max-w-[200px] truncate font-semibold text-[#360B19]">
              {routeOverlay.route.originStop && routeOverlay.route.destinationStop
                ? `${routeOverlay.route.originStop} → ${routeOverlay.route.destinationStop}`
                : routeOverlay.route.shortName || routeOverlay.route.longName}
            </span>
            <button
              type="button"
              onClick={onClearRouteOverlay}
              className="rounded border border-[#E9DAC8] px-2 py-0.5 text-[11px] font-bold text-[#B83208]"
            >
              {t(language, 'clearRouteOverlay')}
            </button>
          </div>
        )}

        <div className="absolute bottom-2 right-2 z-20 flex items-center gap-1.5">
          {onOpenAttribution && (
            <button
              type="button"
              onClick={onOpenAttribution}
              className="rounded-md border border-[#E9DAC8] bg-[#FFFAF3] px-2 py-1 text-[10px] font-medium text-[#65564F] shadow-sm"
            >
              © OpenStreetMap · APSRTC
            </button>
          )}
          <span className="rounded-md border border-[#E9DAC8] bg-[#FFFAF3] px-2 py-1 text-[10px] font-semibold text-[#65564F] shadow-sm">
            z{zoom}
          </span>
        </div>
      </div>
    );
  },
);
