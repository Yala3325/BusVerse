import { Info } from 'lucide-react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { prefetchVisibleVehicleShapes } from '@/services/routesApi';
import type {
  BusCategory,
  Language,
  RouteDetail,
  ThemeMode,
  VehicleObservation,
  ViewMode,
} from '@/types/transit';
import { FallbackRasterMap } from './FallbackRasterMap';
import {
  BUS_ARROW_ICON_ID,
  BUS_LABEL_BG_ID,
  BUS_LIVERY_SPECS,
  buildTopViewBusSvg,
  getVehicleSize,
  registerRealisticBusIcons,
  resolveLiveryKey,
} from '@/utils/busSvgMarkers';
import { getBusCategory } from '@/utils/busCategories';
import { t } from '@/utils/i18n';
import {
  AP_CENTER,
  AP_DEFAULT_ZOOM,
  AP_MAX_BOUNDS,
  AP_MAX_ZOOM,
  AP_MIN_ZOOM,
  getOrderedMapStyles,
} from '@/utils/mapConfig';
import { computeRouteArcLengths, haversineMeters, splitRouteAtDistance } from '@/utils/roadMatch';
import {
  filterVehiclesWithinRange,
  NEAR_BUS_RANGE_KM,
  NEAR_BUS_RANGE_METERS,
} from '@/utils/vehicleFilters';
import { type SelectedVehiclePosition, VehicleMotionEngine } from '@/utils/vehicleMotion';
import { ErrorBanner } from './StateViews';

const BUS_SOURCE_ID = 'busverse-vehicles';
const BUS_VIEWPORT_SOURCE_ID = 'busverse-viewport-vehicles';
const ROUTE_OVERLAY_SOURCE_ID = 'busverse-route-overlay';
const RANGE_CIRCLE_SOURCE_ID = 'busverse-range-circle';

function buildRangeCircleGeoJson(
  centerLng: number,
  centerLat: number,
  radiusMeters = NEAR_BUS_RANGE_METERS,
): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  const steps = 64;
  const earthRadiusM = 6_371_000;
  const latRad = (centerLat * Math.PI) / 180;
  const lonRad = (centerLng * Math.PI) / 180;
  const d = radiusMeters / earthRadiusM;
  const coords: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const brg = (i / steps) * 2 * Math.PI;
    const pLat = Math.asin(
      Math.sin(latRad) * Math.cos(d) + Math.cos(latRad) * Math.sin(d) * Math.cos(brg),
    );
    const pLon =
      lonRad +
      Math.atan2(
        Math.sin(brg) * Math.sin(d) * Math.cos(latRad),
        Math.cos(d) - Math.sin(latRad) * Math.sin(pLat),
      );
    coords.push([(pLon * 180) / Math.PI, (pLat * 180) / Math.PI]);
  }
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [coords] },
        properties: { radiusKm: NEAR_BUS_RANGE_KM },
      },
    ],
  };
}

function createSelectedBusMarkerElement(
  category: BusCategory,
  serviceLabel: string,
  zoom: number,
  isFreshLive: boolean,
): HTMLDivElement {
  const liveryKey = resolveLiveryKey(category);
  const spec = BUS_LIVERY_SPECS[liveryKey];
  const { widthPx } = getVehicleSize(zoom, true);
  const renderW = Math.max(18, Math.min(34, widthPx));
  const svgMarkup = buildTopViewBusSvg(spec, renderW);
  const categoryName = category === 'unclassified' ? 'APSRTC' : getBusCategory(category, 'en');
  const fullLabel = serviceLabel ? `${categoryName} · ${serviceLabel}` : categoryName;

  const wrap = document.createElement('div');
  wrap.className = 'pointer-events-none relative flex items-center justify-center';
  wrap.style.width = '88px';
  wrap.style.height = '88px';
  wrap.style.zIndex = '30';

  const halo = document.createElement('div');
  if (isFreshLive) {
    halo.className = 'bv-cyan-halo-pulse';
  }
  halo.style.position = 'absolute';
  halo.style.inset = '4px';
  halo.style.borderRadius = '9999px';
  halo.style.background = 'rgba(255, 100, 60, 0.2)';
  halo.style.border = '1.5px solid #C44317';
  wrap.appendChild(halo);

  const rotator = document.createElement('div');
  rotator.className = 'bv-veh-rotator';
  rotator.style.position = 'relative';
  rotator.style.display = 'flex';
  rotator.style.alignItems = 'center';
  rotator.style.justifyContent = 'center';
  rotator.style.transition = 'transform 120ms linear';
  rotator.innerHTML = svgMarkup;
  wrap.appendChild(rotator);

  const pill = document.createElement('div');
  pill.style.position = 'absolute';
  pill.style.left = 'calc(100% - 14px)';
  pill.style.top = '50%';
  pill.style.transform = 'translateY(-50%)';
  pill.style.background = '#FFFAF3';
  pill.style.color = '#41091B';
  pill.style.border = '1px solid #E9DAC8';
  pill.style.borderRadius = '8px';
  pill.style.padding = '3px 8px';
  pill.style.fontSize = '12px';
  pill.style.fontWeight = '700';
  pill.style.whiteSpace = 'nowrap';
  pill.style.boxShadow = '0 2px 8px rgba(65, 9, 27, 0.18)';
  pill.textContent = fullLabel;
  wrap.appendChild(pill);

  return wrap;
}

export interface RadarViewportHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
  fitAllBuses: () => void;
  flyToLocation: (longitude: number, latitude: number, zoom?: number, showUserPin?: boolean) => void;
}

interface EndpointMarkers {
  origin: { longitude: number; latitude: number; label: string };
  destination: { longitude: number; latitude: number; label: string };
}

interface RadarViewportProps {
  language: Language;
  theme: ThemeMode;
  viewMode: ViewMode;
  vehicles: VehicleObservation[];
  totalUnfilteredCount: number;
  selectedVehicleId: string | null;
  routeOverlay: RouteDetail | null;
  endpointMarkers?: EndpointMarkers | null;
  endpointPalette?: 'default' | 'mobile';
  routeFitToken?: number;
  bottomPaddingPx?: number;
  rangeCenter?: { longitude: number; latitude: number } | null;
  filterByRange?: boolean;
  isFollowing: boolean;
  usingCachedSnapshot?: boolean;
  feedErrorMessage: string | null;
  statusMessage: string | null;
  onSelectVehicle: (vehicleId: string) => void;
  onStopFollowing: () => void;
  onClearRouteOverlay: () => void;
  onClearFilters: () => void;
  onRetryFeed: () => void;
  onOpenAttribution: () => void;
  onMotionFlagsChange?: (flags: { isInterpolated: boolean; isRoadMatched: boolean }) => void;
  onViewportCenterChange?: (center: { longitude: number; latitude: number }) => void;
}

function buildRouteOverlayGeoJson(
  routeOverlay: RouteDetail | null,
  splitArcMeters: number | null = null,
): GeoJSON.FeatureCollection<GeoJSON.LineString | GeoJSON.Point> {
  if (!routeOverlay) {
    return { type: 'FeatureCollection', features: [] };
  }
  const features: Array<GeoJSON.Feature<GeoJSON.LineString | GeoJSON.Point>> = [];
  const lineCoords =
    routeOverlay.geometry.length >= 2
      ? routeOverlay.geometry
      : routeOverlay.stops.map((s) => [s.longitude, s.latitude] as [number, number]);

  if (lineCoords.length >= 2) {
    if (splitArcMeters !== null) {
      const arc = computeRouteArcLengths(lineCoords);
      const { completed, upcoming } = splitRouteAtDistance(lineCoords, arc, splitArcMeters);
      if (completed.length >= 2) {
        features.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: completed },
          properties: { segment: 'completed' },
        });
      }
      if (upcoming.length >= 2) {
        features.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: upcoming },
          properties: { segment: 'upcoming' },
        });
      }
    } else {
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: lineCoords },
        properties: { segment: 'upcoming' },
      });
    }
  }

  for (const stop of routeOverlay.stops) {
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [stop.longitude, stop.latitude] },
      properties: { stopName: stop.stopName, seq: stop.stopSequence },
    });
  }
  return { type: 'FeatureCollection', features };
}

function resolveStyleFontStack(map: maplibregl.Map): string[] {
  try {
    const layers = map.getStyle()?.layers ?? [];
    for (const layer of layers) {
      if (layer.type === 'symbol' && layer.layout && 'text-font' in layer.layout) {
        const font = layer.layout['text-font'];
        if (Array.isArray(font) && font.length > 0 && typeof font[0] === 'string') {
          return font as string[];
        }
      }
    }
  } catch {
    // Default OpenFreeMap font fallback.
  }
  return ['Noto Sans Regular'];
}

function attach3DBuildingsLayer(map: maplibregl.Map): void {
  try {
    if (map.getLayer('busverse-3d-buildings')) return;
    const style = map.getStyle();
    const sources = style?.sources ?? {};
    const vectorSourceName = Object.keys(sources).find((name) => {
      const src = sources[name];
      return src && src.type === 'vector';
    });
    if (!vectorSourceName) return;

    const layers = style?.layers ?? [];
    const hasBuildingLayer = layers.some(
      (layer) => 'source-layer' in layer && layer['source-layer'] === 'building',
    );
    if (!hasBuildingLayer) return;

    map.addLayer({
      id: 'busverse-3d-buildings',
      source: vectorSourceName,
      'source-layer': 'building',
      type: 'fill-extrusion',
      minzoom: 13.5,
      paint: {
        'fill-extrusion-color': '#CBD5E1',
        'fill-extrusion-height': ['to-number', ['get', 'render_height'], 12],
        'fill-extrusion-base': ['to-number', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': 0.55,
      },
    });
  } catch {
    // Ignore if active tile style omits building extrusion attributes.
  }
}

function applyReferenceLightMapColors(map: maplibregl.Map): void {
  try {
    const layers = map.getStyle()?.layers ?? [];
    for (const layer of layers) {
      const id = layer.id;
      if (id === 'background' && layer.type === 'background') {
        map.setPaintProperty(id, 'background-color', '#F5EEDC');
      } else if (id.startsWith('water') && layer.type === 'fill') {
        map.setPaintProperty(id, 'fill-color', '#A8DBE8');
      } else if (
        (id.includes('park') || id.includes('wood') || id.includes('grass') || id.includes('farmland')) &&
        layer.type === 'fill'
      ) {
        map.setPaintProperty(id, 'fill-color', '#DCE8C8');
      }
    }
  } catch {
    // Preserve default style colors if active style schema differs.
  }
}

function attachBusLayers(
  map: maplibregl.Map,
  geojson: GeoJSON.FeatureCollection<GeoJSON.Point>,
  routeGeoJson: GeoJSON.FeatureCollection<GeoJSON.LineString | GeoJSON.Point>,
  rangeGeoJson: GeoJSON.FeatureCollection<GeoJSON.Polygon>,
): void {
  applyReferenceLightMapColors(map);
  attach3DBuildingsLayer(map);
  const fontStack = resolveStyleFontStack(map);

  if (!map.getSource(RANGE_CIRCLE_SOURCE_ID)) {
    map.addSource(RANGE_CIRCLE_SOURCE_ID, { type: 'geojson', data: rangeGeoJson });
  }
  if (!map.getLayer('near-range-fill')) {
    map.addLayer({
      id: 'near-range-fill',
      type: 'fill',
      source: RANGE_CIRCLE_SOURCE_ID,
      paint: {
        'fill-color': '#C44317',
        'fill-opacity': 0.035,
      },
    });
  }
  if (!map.getLayer('near-range-outline')) {
    map.addLayer({
      id: 'near-range-outline',
      type: 'line',
      source: RANGE_CIRCLE_SOURCE_ID,
      paint: {
        'line-color': '#C44317',
        'line-width': 1.5,
        'line-opacity': 0.42,
        'line-dasharray': [4, 4],
      },
    });
  }

  if (!map.getSource(ROUTE_OVERLAY_SOURCE_ID)) {
    map.addSource(ROUTE_OVERLAY_SOURCE_ID, { type: 'geojson', data: routeGeoJson });
  }

  // White casing beneath highlighted route line for clean contrast on bright roads
  if (!map.getLayer('route-overlay-casing')) {
    map.addLayer({
      id: 'route-overlay-casing',
      type: 'line',
      source: ROUTE_OVERLAY_SOURCE_ID,
      filter: ['==', ['geometry-type'], 'LineString'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#FFFFFF',
        'line-width': 8.5,
        'line-opacity': 0.9,
      },
    });
  }

  // Completed portion (soft warm peach dashed)
  if (!map.getLayer('route-overlay-completed')) {
    map.addLayer({
      id: 'route-overlay-completed',
      type: 'line',
      source: ROUTE_OVERLAY_SOURCE_ID,
      filter: ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'segment'], 'completed']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#E07A57',
        'line-width': 5,
        'line-opacity': 0.92,
        'line-dasharray': [2, 1.5],
      },
    });
  }

  // Upcoming / active verified route line (Terracotta #C44317)
  if (!map.getLayer('route-overlay-line')) {
    map.addLayer({
      id: 'route-overlay-line',
      type: 'line',
      source: ROUTE_OVERLAY_SOURCE_ID,
      filter: ['all', ['==', ['geometry-type'], 'LineString'], ['!=', ['get', 'segment'], 'completed']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#C44317',
        'line-width': 7,
        'line-opacity': 0.96,
      },
    });
  }

  // White directional chevron arrows along route path
  if (!map.getLayer('route-overlay-arrows')) {
    map.addLayer({
      id: 'route-overlay-arrows',
      type: 'symbol',
      source: ROUTE_OVERLAY_SOURCE_ID,
      filter: ['==', ['geometry-type'], 'LineString'],
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 72,
        'icon-image': BUS_ARROW_ICON_ID,
        'icon-size': 0.72,
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
      },
    });
  }

  // Circular bus stop markers along the highlighted route
  if (!map.getLayer('route-overlay-stops')) {
    map.addLayer({
      id: 'route-overlay-stops',
      type: 'circle',
      source: ROUTE_OVERLAY_SOURCE_ID,
      filter: ['==', ['geometry-type'], 'Point'],
      paint: {
        'circle-radius': 4.8,
        'circle-color': '#FFFFFF',
        'circle-stroke-width': 2.4,
        'circle-stroke-color': '#C44317',
      },
    });
  }

  // Readable intermediate stop names when zoomed into route corridor
  if (!map.getLayer('route-overlay-stop-labels')) {
    map.addLayer({
      id: 'route-overlay-stop-labels',
      type: 'symbol',
      source: ROUTE_OVERLAY_SOURCE_ID,
      filter: ['==', ['geometry-type'], 'Point'],
      minzoom: 10.5,
      layout: {
        'text-field': ['get', 'stopName'],
        'text-font': fontStack,
        'text-size': 11,
        'text-offset': [0, 1.15],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': '#41091B',
        'text-halo-color': '#FFF9F0',
        'text-halo-width': 2,
      },
    });
  }

  void registerRealisticBusIcons(map);

  if (!map.getSource(BUS_SOURCE_ID)) {
    map.addSource(BUS_SOURCE_ID, {
      type: 'geojson',
      data: geojson,
      cluster: true,
      clusterMaxZoom: 10,
      clusterRadius: 42,
    });
  }

  if (!map.getSource(BUS_VIEWPORT_SOURCE_ID)) {
    map.addSource(BUS_VIEWPORT_SOURCE_ID, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }

  if (!map.getLayer('bus-clusters')) {
    map.addLayer({
      id: 'bus-clusters',
      type: 'circle',
      source: BUS_SOURCE_ID,
      maxzoom: 10.5,
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': ['step', ['get', 'point_count'], '#B83208', 50, '#962706', 200, '#41091B'],
        'circle-radius': ['step', ['get', 'point_count'], 15, 50, 19, 250, 24],
        'circle-stroke-width': 2,
        'circle-stroke-color': '#FFF9F0',
      },
    });
  }

  if (!map.getLayer('bus-cluster-count')) {
    map.addLayer({
      id: 'bus-cluster-count',
      type: 'symbol',
      source: BUS_SOURCE_ID,
      maxzoom: 10.5,
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['to-string', ['get', 'point_count_abbreviated']],
        'text-font': fontStack,
        'text-size': 11.5,
      },
      paint: {
        'text-color': '#FFFFFF',
      },
    });
  }

  // Isolated unclustered buses at low overview zoom (<10.5)
  if (!map.getLayer('bus-cluster-singles')) {
    map.addLayer({
      id: 'bus-cluster-singles',
      type: 'symbol',
      source: BUS_SOURCE_ID,
      maxzoom: 10.5,
      filter: ['!', ['has', 'point_count']],
      layout: {
        'icon-image': ['coalesce', ['get', 'iconId'], 'bus-svg-default'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.24, 7, 0.3, 10, 0.44],
        'icon-rotate': ['coalesce', ['get', 'bearing'], 0],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
      },
      paint: {
        'icon-opacity': ['case', ['==', ['get', 'freshness'], 'stale'], 0.72, 1],
      },
    });
  }

  // Warm orange halo around selected bus
  if (!map.getLayer('bus-selected-halo')) {
    map.addLayer({
      id: 'bus-selected-halo',
      type: 'circle',
      source: BUS_VIEWPORT_SOURCE_ID,
      minzoom: 10.5,
      filter: ['==', ['get', 'isSelected'], true],
      paint: {
        'circle-radius': 24,
        'circle-color': 'rgba(255, 100, 60, 0.2)',
        'circle-stroke-width': 2.2,
        'circle-stroke-color': '#C44317',
      },
    });
  }

  // High-FPS unclustered viewport miniature SVG vehicles at zoom >= 10.5 (never stalls Supercluster)
  if (!map.getLayer('bus-unclustered-vehicles')) {
    map.addLayer({
      id: 'bus-unclustered-vehicles',
      type: 'symbol',
      source: BUS_VIEWPORT_SOURCE_ID,
      minzoom: 10.5,
      layout: {
        'icon-image': ['coalesce', ['get', 'iconId'], 'bus-svg-default'],
        'icon-size': [
          'interpolate',
          ['linear'],
          ['zoom'],
          10.5,
          0.48,
          13,
          0.64,
          16,
          0.86,
          19,
          1.05,
        ],
        'icon-rotate': ['coalesce', ['get', 'bearing'], 0],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
      },
      paint: {
        'icon-opacity': ['case', ['==', ['get', 'freshness'], 'stale'], 0.72, 1],
      },
    });
  }

  // Floating horizontal white pill category labels beside buses (collision-managed)
  if (!map.getLayer('bus-category-labels')) {
    map.addLayer({
      id: 'bus-category-labels',
      type: 'symbol',
      source: BUS_VIEWPORT_SOURCE_ID,
      filter: ['!=', ['get', 'isSelected'], true],
      minzoom: 11.4,
      layout: {
        'icon-image': BUS_LABEL_BG_ID,
        'icon-text-fit': 'both',
        'icon-text-fit-padding': [3, 7, 3, 7],
        'text-field': ['to-string', ['get', 'categoryLabel']],
        'text-font': fontStack,
        'text-size': 12,
        'text-offset': [1.7, 0],
        'text-anchor': 'left',
        'text-optional': false,
        'icon-allow-overlap': false,
        'text-allow-overlap': false,
      },
      paint: {
        'text-color': '#102442',
      },
    });
  }
}

/**
 * Interactive MapLibre GL JS light map centered on Andhra Pradesh with GeoJSON clustering,
 * road-matched requestAnimationFrame movement, thick orange route segments, and Follow Bus.
 */
export const RadarViewport = forwardRef<RadarViewportHandle, RadarViewportProps>(
  function RadarViewport(
    {
      language,
      theme,
      viewMode,
      vehicles,
      totalUnfilteredCount,
      selectedVehicleId,
      routeOverlay,
      endpointMarkers = null,
      endpointPalette = 'default',
      routeFitToken = 0,
      bottomPaddingPx = 0,
      rangeCenter = null,
      filterByRange = false,
      isFollowing,
      usingCachedSnapshot = false,
      feedErrorMessage,
      statusMessage,
      onSelectVehicle,
      onStopFollowing,
      onClearRouteOverlay,
      onClearFilters,
      onRetryFeed: _onRetryFeed,
      onOpenAttribution,
      onMotionFlagsChange,
      onViewportCenterChange,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const mapRef = useRef<maplibregl.Map | null>(null);
    const userMarkerRef = useRef<maplibregl.Marker | null>(null);
    const selectedMarkerRef = useRef<maplibregl.Marker | null>(null);
    const originMarkerRef = useRef<maplibregl.Marker | null>(null);
    const destMarkerRef = useRef<maplibregl.Marker | null>(null);
    const motionEngineRef = useRef<VehicleMotionEngine>(new VehicleMotionEngine());

    const initialThemeRef = useRef<ThemeMode>(theme);
    const languageRef = useRef<Language>(language);
    const vehiclesRef = useRef(vehicles);
    const selectedVehicleIdRef = useRef(selectedVehicleId);
    const routeOverlayRef = useRef(routeOverlay);
    const isFollowingRef = useRef(isFollowing);
    const bottomPaddingRef = useRef(bottomPaddingPx);
    const usingCachedRef = useRef(usingCachedSnapshot);
    const viewModeRef = useRef(viewMode);
    const onSelectVehicleRef = useRef(onSelectVehicle);
    const onStopFollowingRef = useRef(onStopFollowing);
    const onMotionFlagsRef = useRef(onMotionFlagsChange);
    const onViewportCenterChangeRef = useRef(onViewportCenterChange);
    const lastFlagsRef = useRef<{ isInterpolated: boolean; isRoadMatched: boolean }>({
      isInterpolated: false,
      isRoadMatched: false,
    });
    const styleIndexRef = useRef(0);
    const tileFailureCountRef = useRef(0);
    const cameraBusyUntilRef = useRef(0);
    const lastFittedTokenRef = useRef(0);
    const savedCameraRef = useRef<{
      center: [number, number];
      zoom: number;
      bearing: number;
      pitch: number;
    } | null>(null);

    const [activeRangeCenter, setActiveRangeCenter] = useState<[number, number]>(() => {
      if (rangeCenter) return [rangeCenter.longitude, rangeCenter.latitude];
      if (endpointMarkers) return [endpointMarkers.origin.longitude, endpointMarkers.origin.latitude];
      const initSel = selectedVehicleId
        ? vehicles.find((v) => v.vehicleId === selectedVehicleId)
        : null;
      if (initSel && initSel.longitude !== null && initSel.latitude !== null) {
        return [initSel.longitude, initSel.latitude];
      }
      return AP_CENTER;
    });

    // Render ALL vehicles on statewide map unless filterByRange === true (explicit Nearby scope)
    const nearVehicles = useMemo(
      () =>
        filterByRange
          ? filterVehiclesWithinRange(
              vehicles,
              activeRangeCenter[0],
              activeRangeCenter[1],
              NEAR_BUS_RANGE_METERS,
              selectedVehicleId,
            )
          : vehicles,
      [filterByRange, vehicles, activeRangeCenter, selectedVehicleId],
    );

    languageRef.current = language;
    vehiclesRef.current = nearVehicles;
    selectedVehicleIdRef.current = selectedVehicleId;
    routeOverlayRef.current = routeOverlay;
    isFollowingRef.current = isFollowing;
    bottomPaddingRef.current = bottomPaddingPx;
    usingCachedRef.current = usingCachedSnapshot;
    viewModeRef.current = viewMode;
    onSelectVehicleRef.current = onSelectVehicle;
    onStopFollowingRef.current = onStopFollowing;
    onMotionFlagsRef.current = onMotionFlagsChange;
    onViewportCenterChangeRef.current = onViewportCenterChange;

    const initialGeoJson = useMemo(
      () =>
        motionEngineRef.current.sampleFrame(
          nearVehicles,
          selectedVehicleId,
          routeOverlay,
          performance.now(),
        ).geoJson,
      // Only compute initial snapshot when map boots; runtime updates flow via motion engine.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [],
    );
    const latestGeoJsonRef = useRef(initialGeoJson);
    const latestRouteGeoJsonRef = useRef(buildRouteOverlayGeoJson(routeOverlay, null));
    const latestRangeGeoJsonRef = useRef<GeoJSON.FeatureCollection<GeoJSON.Polygon>>(
      filterByRange
        ? buildRangeCircleGeoJson(activeRangeCenter[0], activeRangeCenter[1])
        : { type: 'FeatureCollection', features: [] },
    );

    const [isLoading, setIsLoading] = useState(true);
    const [mapError, setMapError] = useState<string | null>(null);
    const [useRasterFallback, setUseRasterFallback] = useState(false);
    const [currentZoom, setCurrentZoom] = useState(AP_DEFAULT_ZOOM);
    const [reloadToken, setReloadToken] = useState(0);
    const [shapeRevision, setShapeRevision] = useState(0);
    const [viewportMoveToken, setViewportMoveToken] = useState(0);
    const fallbackRef = useRef<RadarViewportHandle>(null);

    useImperativeHandle(
      ref,
      () => ({
        zoomIn: () => {
          if (useRasterFallback) {
            fallbackRef.current?.zoomIn();
            return;
          }
          cameraBusyUntilRef.current = performance.now() + 350;
          mapRef.current?.zoomIn({ duration: 250 });
        },
        zoomOut: () => {
          if (useRasterFallback) {
            fallbackRef.current?.zoomOut();
            return;
          }
          cameraBusyUntilRef.current = performance.now() + 350;
          mapRef.current?.zoomOut({ duration: 250 });
        },
        resetView: () => {
          if (useRasterFallback) {
            fallbackRef.current?.resetView();
            return;
          }
          cameraBusyUntilRef.current = performance.now() + 650;
          const targetCenter: [number, number] =
            filterByRange && rangeCenter
              ? [rangeCenter.longitude, rangeCenter.latitude]
              : AP_CENTER;
          setActiveRangeCenter(targetCenter);
          mapRef.current?.flyTo({
            center: targetCenter,
            zoom: filterByRange ? 10.6 : AP_DEFAULT_ZOOM,
            pitch: viewMode === '3d' ? 52 : 0,
            bearing: 0,
            duration: 600,
          });
        },
        fitAllBuses: () => {
          if (useRasterFallback) {
            fallbackRef.current?.fitAllBuses();
            return;
          }
          const map = mapRef.current;
          if (!map) return;
          cameraBusyUntilRef.current = performance.now() + 700;
          const pts = vehiclesRef.current.filter(
            (v) => v.latitude !== null && v.longitude !== null,
          );
          if (pts.length === 0) {
            map.flyTo({ center: AP_CENTER, zoom: AP_DEFAULT_ZOOM, bearing: 0, duration: 550 });
            return;
          }
          const bounds = new maplibregl.LngLatBounds(
            [pts[0].longitude!, pts[0].latitude!],
            [pts[0].longitude!, pts[0].latitude!],
          );
          for (const p of pts) {
            bounds.extend([p.longitude!, p.latitude!]);
          }
          map.fitBounds(bounds, {
            padding: { top: 48, right: 64, bottom: Math.max(48, bottomPaddingRef.current), left: 48 },
            maxZoom: 12,
            duration: 650,
          });
        },
        flyToLocation: (longitude: number, latitude: number, zoom = 11.2, showUserPin = false) => {
          if (useRasterFallback) {
            fallbackRef.current?.flyToLocation(longitude, latitude, zoom, showUserPin);
            return;
          }
          const map = mapRef.current;
          if (!map) return;

          setActiveRangeCenter([longitude, latitude]);
          if (showUserPin) {
            if (!userMarkerRef.current) {
              const dot = document.createElement('div');
              dot.className =
                'h-4 w-4 rounded-full border-2 border-white bg-[#1746D1] shadow-md ring-4 ring-[#1746D1]/25';
              userMarkerRef.current = new maplibregl.Marker({ element: dot });
            }
            userMarkerRef.current.setLngLat([longitude, latitude]).addTo(map);
          }
          map.flyTo({ center: [longitude, latitude], zoom, duration: 700 });
        },
      }),
      [viewMode, useRasterFallback],
    );

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      setIsLoading(true);
      setMapError(null);
      const styleChain = getOrderedMapStyles(initialThemeRef.current);
      styleIndexRef.current = 0;
      tileFailureCountRef.current = 0;

      const hasWebGl = (() => {
        try {
          const testCanvas = document.createElement('canvas');
          return Boolean(
            typeof window !== 'undefined' &&
              window.WebGLRenderingContext &&
              (testCanvas.getContext('webgl2') ||
                testCanvas.getContext('webgl') ||
                testCanvas.getContext('experimental-webgl')),
          );
        } catch {
          return false;
        }
      })();

      if (!hasWebGl) {
        setIsLoading(false);
        setMapError(null);
        setUseRasterFallback(true);
        return;
      }

      let disposed = false;
      let map: maplibregl.Map | null = null;
      let resizeObserver: ResizeObserver | null = null;
      let dimObserver: ResizeObserver | null = null;
      let loadCompleted = false;
      let fallbackTimerId: number | null = null;
      let initTimeoutId: number | null = null;
      let webglLostTimerId: number | null = null;
      let handleOrientationResize: (() => void) | null = null;
      let handleVisibilityRestore: (() => void) | null = null;
      let handleOnlineRecovery: (() => void) | null = null;

      const initMapNow = () => {
        if (disposed || map) return;
        const initCenter = savedCameraRef.current?.center ?? activeRangeCenter;
        const initZoom =
          savedCameraRef.current?.zoom ?? (filterByRange ? 10.6 : AP_DEFAULT_ZOOM);
        const initBearing = savedCameraRef.current?.bearing ?? 0;
        const initPitch = savedCameraRef.current?.pitch ?? (viewMode === '3d' ? 52 : 0);

        let created: maplibregl.Map;
        try {
          created = new maplibregl.Map({
            fadeDuration: 0,
            container,
            style: styleChain[0],
            center: initCenter,
            zoom: initZoom,
            bearing: initBearing,
            minZoom: AP_MIN_ZOOM,
            maxZoom: AP_MAX_ZOOM,
            maxBounds: AP_MAX_BOUNDS,
            pitch: initPitch,
            attributionControl: false,
          });
        } catch {
          setIsLoading(false);
          setMapError(null);
          setUseRasterFallback(true);
          return;
        }

        map = created;
        mapRef.current = created;

        const armStyleTimeout = (timeoutMs = 9500) => {
          if (initTimeoutId !== null) window.clearTimeout(initTimeoutId);
          initTimeoutId = window.setTimeout(() => {
            if (!loadCompleted && !disposed) {
              advanceToFallbackStyle('style_timeout');
            }
          }, timeoutMs);
        };

        const advanceToFallbackStyle = (_reason: string) => {
          if (fallbackTimerId !== null) {
            window.clearTimeout(fallbackTimerId);
            fallbackTimerId = null;
          }
          const nextIdx = styleIndexRef.current + 1;
          if (nextIdx >= styleChain.length) {
            // All WebGL vector styles failed -> fall back cleanly to interactive 2D OSM raster map
            setIsLoading(false);
            setMapError(null);
            setUseRasterFallback(true);
            return;
          }
          const delayMs = Math.min(2000, 300 * Math.pow(2, styleIndexRef.current));
          styleIndexRef.current = nextIdx;
          tileFailureCountRef.current = 0;
          fallbackTimerId = window.setTimeout(() => {
            if (disposed || mapRef.current !== created) return;
            try {
              armStyleTimeout(9000);
              created.setStyle(styleChain[nextIdx]);
            } catch {
              advanceToFallbackStyle('set_style_exception');
            }
          }, delayMs);
        };

        armStyleTimeout(10_500);

        const handleLoad = () => {
          loadCompleted = true;
          if (initTimeoutId !== null) {
            window.clearTimeout(initTimeoutId);
            initTimeoutId = null;
          }
          setIsLoading(false);
          setMapError(null);
          setCurrentZoom(Number(created.getZoom().toFixed(1)));
          const freshFrame = motionEngineRef.current.sampleFrame(
            vehiclesRef.current,
            selectedVehicleIdRef.current,
            routeOverlayRef.current,
            performance.now(),
          );
          latestGeoJsonRef.current = freshFrame.geoJson;
          attachBusLayers(
            created,
            latestGeoJsonRef.current,
            latestRouteGeoJsonRef.current,
            latestRangeGeoJsonRef.current,
          );
          const busSrc = created.getSource(BUS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
          busSrc?.setData(freshFrame.geoJson);
          const vpSrc = created.getSource(BUS_VIEWPORT_SOURCE_ID) as
            | maplibregl.GeoJSONSource
            | undefined;
          if (vpSrc && created.getZoom() >= 10.2) {
            const b = created.getBounds();
            vpSrc.setData({
              type: 'FeatureCollection',
              features: freshFrame.geoJson.features.filter((f) => {
                const [lng, lat] = f.geometry.coordinates;
                return (
                  lng >= b.getWest() - 0.15 &&
                  lng <= b.getEast() + 0.15 &&
                  lat >= b.getSouth() - 0.15 &&
                  lat <= b.getNorth() + 0.15
                );
              }),
            });
          }
        };

        const handleStyleLoad = () => {
          loadCompleted = true;
          if (initTimeoutId !== null) {
            window.clearTimeout(initTimeoutId);
            initTimeoutId = null;
          }
          setIsLoading(false);
          setMapError(null);
          const freshFrame = motionEngineRef.current.sampleFrame(
            vehiclesRef.current,
            selectedVehicleIdRef.current,
            routeOverlayRef.current,
            performance.now(),
          );
          latestGeoJsonRef.current = freshFrame.geoJson;
          attachBusLayers(
            created,
            latestGeoJsonRef.current,
            latestRouteGeoJsonRef.current,
            latestRangeGeoJsonRef.current,
          );
          const busSrc = created.getSource(BUS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
          busSrc?.setData(freshFrame.geoJson);
          const vpSrc = created.getSource(BUS_VIEWPORT_SOURCE_ID) as
            | maplibregl.GeoJSONSource
            | undefined;
          if (vpSrc && created.getZoom() >= 10.2) {
            const b = created.getBounds();
            vpSrc.setData({
              type: 'FeatureCollection',
              features: freshFrame.geoJson.features.filter((f) => {
                const [lng, lat] = f.geometry.coordinates;
                return (
                  lng >= b.getWest() - 0.15 &&
                  lng <= b.getEast() + 0.15 &&
                  lat >= b.getSouth() - 0.15 &&
                  lat <= b.getNorth() + 0.15
                );
              }),
            });
          }
        };

        const handleZoom = () => {
          setCurrentZoom(Number(created.getZoom().toFixed(1)));
        };

        const handleMoveEnd = () => {
          setViewportMoveToken((n) => n + 1);
          const c = created.getCenter();
          savedCameraRef.current = {
            center: [c.lng, c.lat],
            zoom: created.getZoom(),
            bearing: created.getBearing(),
            pitch: created.getPitch(),
          };
          setActiveRangeCenter((prev) => {
            const moved = haversineMeters(prev[0], prev[1], c.lng, c.lat);
            const threshold = isFollowingRef.current ? 2000 : 500;
            if (moved >= threshold) {
              onViewportCenterChangeRef.current?.({ longitude: c.lng, latitude: c.lat });
              return [c.lng, c.lat];
            }
            return prev;
          });
        };

        const handleError = (event: { error?: unknown }) => {
          const err = event?.error as { name?: string; status?: number; message?: string } | undefined;
          if (!err || err.name === 'AbortError' || err.message?.includes('abort')) {
            return;
          }
          const status = typeof err.status === 'number' ? err.status : null;
          const isFatalWebGl = Boolean(err.message && /webgl/i.test(err.message));
          if (isFatalWebGl) {
            setIsLoading(false);
            setUseRasterFallback(true);
            return;
          }
          const isHttpFailure =
            status !== null && [400, 401, 403, 404, 429, 500, 502, 503].includes(status);
          const isNetworkOrStyleErr =
            status === null &&
            Boolean(
              err.message &&
                /failed to fetch|network|cors|style|load|tile|ajax|timeout/i.test(err.message),
            );

          if ((isHttpFailure || isNetworkOrStyleErr) && (!loadCompleted || tileFailureCountRef.current >= 4)) {
            advanceToFallbackStyle(status ? `http_${status}` : 'network_error');
            return;
          }
          if (isHttpFailure || isNetworkOrStyleErr) {
            tileFailureCountRef.current += 1;
          }
        };

        created.on('load', handleLoad);
        created.on('style.load', handleStyleLoad);
        created.on('styleimagemissing', (e) => {
          if (!e.id) return;
          if (e.id.startsWith('bus-svg-') || e.id.startsWith('busverse-')) {
            return;
          }
          if (!created.hasImage(e.id)) {
            created.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) });
          }
        });
        created.on('zoomend', handleZoom);
        created.on('moveend', handleMoveEnd);
        created.on('dragstart', () => onStopFollowingRef.current());
        created.on('error', handleError);

        const canvas = created.getCanvas();
        canvas.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          if (webglLostTimerId !== null) window.clearTimeout(webglLostTimerId);
          webglLostTimerId = window.setTimeout(() => {
            if (!disposed) {
              setIsLoading(false);
              setUseRasterFallback(true);
            }
          }, 3500);
        });
        canvas.addEventListener('webglcontextrestored', () => {
          if (webglLostTimerId !== null) {
            window.clearTimeout(webglLostTimerId);
            webglLostTimerId = null;
          }
          created.resize();
          created.triggerRepaint();
        });

        const handleClusterClick = async (event: maplibregl.MapMouseEvent) => {
          const features = created.queryRenderedFeatures(event.point, { layers: ['bus-clusters'] });
          const cluster = features[0];
          if (!cluster || cluster.geometry.type !== 'Point') return;
          const clusterId = cluster.properties?.cluster_id as number | undefined;
          const source = created.getSource(BUS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
          if (clusterId === undefined || !source) return;
          const nextZoom = await source.getClusterExpansionZoom(clusterId);
          created.easeTo({
            center: cluster.geometry.coordinates as [number, number],
            zoom: nextZoom,
            duration: 450,
          });
        };

        const handleVehicleClick = (event: maplibregl.MapMouseEvent) => {
          const features = created.queryRenderedFeatures(event.point, {
            layers: ['bus-cluster-singles', 'bus-unclustered-vehicles', 'bus-category-labels'],
          });
          const vehicleId = features[0]?.properties?.vehicleId as string | undefined;
          if (vehicleId) {
            onSelectVehicleRef.current(vehicleId);
          }
        };

        const setPointer = () => {
          created.getCanvas().style.cursor = 'pointer';
        };
        const resetPointer = () => {
          created.getCanvas().style.cursor = '';
        };

        created.on('click', 'bus-clusters', handleClusterClick);
        created.on('click', 'bus-cluster-singles', handleVehicleClick);
        created.on('click', 'bus-unclustered-vehicles', handleVehicleClick);
        created.on('click', 'bus-category-labels', handleVehicleClick);
        for (const layer of [
          'bus-clusters',
          'bus-cluster-singles',
          'bus-unclustered-vehicles',
          'bus-category-labels',
        ]) {
          created.on('mouseenter', layer, setPointer);
          created.on('mouseleave', layer, resetPointer);
        }

        resizeObserver = new ResizeObserver(() => {
          created.resize();
        });
        resizeObserver.observe(container);
        handleOrientationResize = () => {
          window.setTimeout(() => created.resize(), 120);
        };
        handleVisibilityRestore = () => {
          if (document.visibilityState === 'visible') {
            window.setTimeout(() => created.resize(), 80);
          }
        };
        handleOnlineRecovery = () => {
          if (!loadCompleted) {
            setReloadToken((n) => n + 1);
          }
        };
        window.addEventListener('orientationchange', handleOrientationResize);
        document.addEventListener('visibilitychange', handleVisibilityRestore);
        window.addEventListener('online', handleOnlineRecovery);
      };

      if (container.clientWidth > 0 && container.clientHeight > 0) {
        initMapNow();
      } else {
        dimObserver = new ResizeObserver(() => {
          if (container.clientWidth > 0 && container.clientHeight > 0) {
            dimObserver?.disconnect();
            dimObserver = null;
            initMapNow();
          }
        });
        dimObserver.observe(container);
      }

      return () => {
        disposed = true;
        if (initTimeoutId !== null) window.clearTimeout(initTimeoutId);
        if (fallbackTimerId !== null) window.clearTimeout(fallbackTimerId);
        if (webglLostTimerId !== null) window.clearTimeout(webglLostTimerId);
        dimObserver?.disconnect();
        resizeObserver?.disconnect();
        if (handleOrientationResize) window.removeEventListener('orientationchange', handleOrientationResize);
        if (handleVisibilityRestore) document.removeEventListener('visibilitychange', handleVisibilityRestore);
        if (handleOnlineRecovery) window.removeEventListener('online', handleOnlineRecovery);
        userMarkerRef.current?.remove();
        userMarkerRef.current = null;
        selectedMarkerRef.current?.remove();
        selectedMarkerRef.current = null;
        originMarkerRef.current?.remove();
        originMarkerRef.current = null;
        destMarkerRef.current?.remove();
        destMarkerRef.current = null;
        map?.remove();
        mapRef.current = null;
      };
    }, [reloadToken, useRasterFallback]);

    // Sync 30 km anchor + pin when user's GPS location arrives or updates.
    useEffect(() => {
      if (!rangeCenter) return;
      const next: [number, number] = [rangeCenter.longitude, rangeCenter.latitude];
      setActiveRangeCenter(next);
      onViewportCenterChangeRef.current?.(rangeCenter);
      const map = mapRef.current;
      if (!map) return;
      if (!userMarkerRef.current) {
        const dot = document.createElement('div');
        dot.className =
          'h-4 w-4 rounded-full border-2 border-white bg-[#1746D1] shadow-md ring-4 ring-[#1746D1]/25';
        userMarkerRef.current = new maplibregl.Marker({ element: dot });
      }
      userMarkerRef.current.setLngLat(next).addTo(map);
      if (filterByRange && !selectedVehicleIdRef.current && !routeOverlayRef.current && !endpointMarkers) {
        map.flyTo({ center: next, zoom: 10.8, duration: 600 });
      }
    }, [rangeCenter?.longitude, rangeCenter?.latitude, filterByRange]);

    // Update the dashed 30 km boundary ring GeoJSON whenever activeRangeCenter or filterByRange changes.
    useEffect(() => {
      const circle: GeoJSON.FeatureCollection<GeoJSON.Polygon> = filterByRange
        ? buildRangeCircleGeoJson(activeRangeCenter[0], activeRangeCenter[1])
        : { type: 'FeatureCollection', features: [] };
      latestRangeGeoJsonRef.current = circle;
      const src = mapRef.current?.getSource(RANGE_CIRCLE_SOURCE_ID) as
        | maplibregl.GeoJSONSource
        | undefined;
      src?.setData(circle);
    }, [activeRangeCenter, filterByRange]);

    // Prefetch and cache verified GTFS shapes for visible moving buses in viewport.
    useEffect(() => {
      const map = mapRef.current;
      if (!map || nearVehicles.length === 0) return;

      const controller = new AbortController();
      const timer = window.setTimeout(() => {
        const bounds = map.getBounds();
        const inView = nearVehicles.filter((v) => {
          if (v.latitude === null || v.longitude === null) return false;
          if (v.freshness !== 'fresh' || v.speedKmh === null || v.speedKmh < 3) return false;
          if (!v.tripId && !v.routeId) return false;
          return bounds.contains([v.longitude, v.latitude]);
        });

        // Prioritize selected bus first, then moving buses nearest map center.
        const center = map.getCenter();
        const sorted = [...inView].sort((a, b) => {
          if (a.vehicleId === selectedVehicleId) return -1;
          if (b.vehicleId === selectedVehicleId) return 1;
          const da =
            Math.hypot((a.longitude ?? 0) - center.lng, (a.latitude ?? 0) - center.lat);
          const db =
            Math.hypot((b.longitude ?? 0) - center.lng, (b.latitude ?? 0) - center.lat);
          return da - db;
        });

        const candidates = sorted.slice(0, 40).map((v) => ({
          tripId: v.tripId,
          routeId: v.routeId,
        }));

        if (candidates.length === 0) return;
        void prefetchVisibleVehicleShapes(candidates, controller.signal).then((added) => {
          if (added && !controller.signal.aborted) {
            setShapeRevision((n) => n + 1);
          }
        });
      }, 250);

      return () => {
        window.clearTimeout(timer);
        controller.abort();
      };
    }, [nearVehicles, selectedVehicleId, viewportMoveToken]);

    // Drive continuous road-constrained GeoJSON updates via requestAnimationFrame, pausing when hidden or cached.
    useEffect(() => {
      const engine = motionEngineRef.current;
      const shouldAnimate = engine.ingest(
        nearVehicles,
        selectedVehicleId,
        routeOverlay,
        !usingCachedSnapshot,
      );
      let rafId = 0;
      let lastClusterPushMs = -Infinity;
      let lastFullPushMs = -Infinity;
      let lastRouteSplitMs = -Infinity;

      let activeMarkerKey = '';
      const syncSelectedMarker = (
        map: maplibregl.Map,
        pos: SelectedVehiclePosition | null,
      ) => {
        if (!pos) {
          selectedMarkerRef.current?.remove();
          selectedMarkerRef.current = null;
          activeMarkerKey = '';
          return;
        }
        const selectedBusObs = vehiclesRef.current.find((b) => b.vehicleId === pos.vehicleId);
        const isFreshLive =
          selectedBusObs?.freshness === 'fresh' && !usingCachedRef.current;
        const zoomLevel = Math.round(map.getZoom());
        const key = `${pos.vehicleId}:${pos.busCategory}:${pos.serviceLabel}:${zoomLevel}:${isFreshLive}`;
        if (!selectedMarkerRef.current || activeMarkerKey !== key) {
          selectedMarkerRef.current?.remove();
          activeMarkerKey = key;
          selectedMarkerRef.current = new maplibregl.Marker({
            element: createSelectedBusMarkerElement(
              pos.busCategory,
              pos.serviceLabel,
              zoomLevel,
              isFreshLive,
            ),
            rotationAlignment: 'viewport',
          });
        }
        const rotEl = selectedMarkerRef.current
          .getElement()
          .querySelector<HTMLElement>('.bv-veh-rotator');
        if (rotEl) {
          rotEl.style.transform = `rotate(${pos.bearing ?? 0}deg)`;
        }
        selectedMarkerRef.current.setLngLat([pos.longitude, pos.latitude]).addTo(map);
      };

      const pushFullFrame = (nowMs: number, force = false): boolean => {
        const frame = engine.sampleFrame(
          vehiclesRef.current,
          selectedVehicleIdRef.current,
          routeOverlayRef.current,
          nowMs,
        );
        latestGeoJsonRef.current = frame.geoJson;

        const map = mapRef.current;
        if (map) {
          // Cluster source is rebuilt ONLY on explicit/snapshot changes or every >=4s (prevents cancelling Supercluster workers).
          if (force || nowMs - lastClusterPushMs >= 4000) {
            lastClusterPushMs = nowMs;
            const busSource = map.getSource(BUS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
            if (busSource) {
              busSource.setData(frame.geoJson);
            }
          }

          // Unclustered viewport source updates smoothly at >=220ms whenever zoomed in >=10.2 without Supercluster lag.
          const zoom = map.getZoom();
          if (zoom >= 10.2 && (force || nowMs - lastFullPushMs >= 220)) {
            lastFullPushMs = nowMs;
            const vpSource = map.getSource(BUS_VIEWPORT_SOURCE_ID) as
              | maplibregl.GeoJSONSource
              | undefined;
            if (vpSource) {
              const b = map.getBounds();
              const padDeg = 0.15;
              const vpFeatures = frame.geoJson.features.filter((f) => {
                const [lng, lat] = f.geometry.coordinates;
                return (
                  lng >= b.getWest() - padDeg &&
                  lng <= b.getEast() + padDeg &&
                  lat >= b.getSouth() - padDeg &&
                  lat <= b.getNorth() + padDeg
                );
              });
              vpSource.setData({ type: 'FeatureCollection', features: vpFeatures });
            }
          }

          syncSelectedMarker(map, frame.selectedPosition);

          if (routeOverlayRef.current && (force || nowMs - lastRouteSplitMs >= 300)) {
            lastRouteSplitMs = nowMs;
            const splitArc = frame.selectedPosition?.arcLengthMeters ?? null;
            const nextRouteGeo = buildRouteOverlayGeoJson(routeOverlayRef.current, splitArc);
            latestRouteGeoJsonRef.current = nextRouteGeo;
            const routeSource = map.getSource(ROUTE_OVERLAY_SOURCE_ID) as
              | maplibregl.GeoJSONSource
              | undefined;
            if (routeSource) {
              routeSource.setData(nextRouteGeo);
            }
          }

          if (
            isFollowingRef.current &&
            frame.selectedPosition &&
            performance.now() > cameraBusyUntilRef.current &&
            !map.isZooming()
          ) {
            const { longitude, latitude, bearing } = frame.selectedPosition;
            const pad = {
              top: 0,
              right: 0,
              bottom: Math.max(0, bottomPaddingRef.current),
              left: 0,
            };
            if (viewModeRef.current === '3d' && bearing !== null) {
              map.jumpTo({ center: [longitude, latitude], bearing, padding: pad });
            } else {
              map.jumpTo({ center: [longitude, latitude], padding: pad });
            }
          }
        }

        const nextFlags = {
          isInterpolated: frame.selectedPosition?.isEstimatedMovement ?? false,
          isRoadMatched: frame.selectedPosition?.isRoadMatched ?? false,
        };
        if (
          nextFlags.isInterpolated !== lastFlagsRef.current.isInterpolated ||
          nextFlags.isRoadMatched !== lastFlagsRef.current.isRoadMatched
        ) {
          lastFlagsRef.current = nextFlags;
          onMotionFlagsRef.current?.(nextFlags);
        }

        return frame.hasActiveMotion;
      };

      const pushSelectedFast = (nowMs: number) => {
        const map = mapRef.current;
        const selectedId = selectedVehicleIdRef.current;
        if (!map || !selectedId) {
          if (map) syncSelectedMarker(map, null);
          return;
        }

        const pos = engine.sampleSelectedOnly(
          vehiclesRef.current,
          selectedId,
          routeOverlayRef.current,
          nowMs,
        );
        if (!pos) {
          syncSelectedMarker(map, null);
          return;
        }

        syncSelectedMarker(map, pos);

        if (
          isFollowingRef.current &&
          performance.now() > cameraBusyUntilRef.current &&
          !map.isZooming()
        ) {
          const pad = {
            top: 0,
            right: 0,
            bottom: Math.max(0, bottomPaddingRef.current),
            left: 0,
          };
          if (viewModeRef.current === '3d' && pos.bearing !== null) {
            map.jumpTo({ center: [pos.longitude, pos.latitude], bearing: pos.bearing, padding: pad });
          } else {
            map.jumpTo({ center: [pos.longitude, pos.latitude], padding: pad });
          }
        }

        const nextFlags = {
          isInterpolated: pos.isEstimatedMovement,
          isRoadMatched: pos.isRoadMatched,
        };
        if (
          nextFlags.isInterpolated !== lastFlagsRef.current.isInterpolated ||
          nextFlags.isRoadMatched !== lastFlagsRef.current.isRoadMatched
        ) {
          lastFlagsRef.current = nextFlags;
          onMotionFlagsRef.current?.(nextFlags);
        }
      };

      const step = (ts: number) => {
        if (document.visibilityState === 'hidden') {
          rafId = 0;
          return;
        }
        const map = mapRef.current;
        const zoom = map ? map.getZoom() : 7;
        const fullInterval = zoom >= 10.5 ? 160 : 400;

        let keepGoing = true;
        if (ts - lastFullPushMs >= fullInterval) {
          keepGoing = pushFullFrame(ts, false);
        } else {
          pushSelectedFast(ts);
        }

        if (keepGoing) {
          rafId = window.requestAnimationFrame(step);
        } else {
          rafId = 0;
        }
      };

      pushFullFrame(performance.now(), true);
      if (shouldAnimate && document.visibilityState === 'visible') {
        rafId = window.requestAnimationFrame(step);
      }

      const handleVisibility = () => {
        if (document.visibilityState === 'visible') {
          const active = pushFullFrame(performance.now(), true);
          if (active && rafId === 0) {
            rafId = window.requestAnimationFrame(step);
          }
        } else if (document.visibilityState === 'hidden' && rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      };
      document.addEventListener('visibilitychange', handleVisibility);

      return () => {
        document.removeEventListener('visibilitychange', handleVisibility);
        if (rafId) window.cancelAnimationFrame(rafId);
      };
    }, [nearVehicles, selectedVehicleId, routeOverlay, shapeRevision, usingCachedSnapshot, viewportMoveToken]);

    // Update cleared route overlay cleanly when routeOverlay resets to null
    useEffect(() => {
      if (routeOverlay !== null) return;
      const empty = buildRouteOverlayGeoJson(null, null);
      latestRouteGeoJsonRef.current = empty;
      const routeSource = mapRef.current?.getSource(ROUTE_OVERLAY_SOURCE_ID) as
        | maplibregl.GeoJSONSource
        | undefined;
      routeSource?.setData(empty);
    }, [routeOverlay]);

    // Fit map bounds once per explicit route selection token once the map style is ready
    useEffect(() => {
      const map = mapRef.current;
      if (
        !map ||
        isLoading ||
        !routeOverlay ||
        routeFitToken === 0 ||
        routeFitToken === lastFittedTokenRef.current
      ) {
        return;
      }
      lastFittedTokenRef.current = routeFitToken;
      const coords =
        routeOverlay.geometry.length >= 2
          ? routeOverlay.geometry
          : routeOverlay.stops.map((s) => [s.longitude, s.latitude] as [number, number]);
      if (coords.length >= 2) {
        cameraBusyUntilRef.current = performance.now() + 700;
        const bounds = coords.reduce(
          (acc, pt) => acc.extend(pt),
          new maplibregl.LngLatBounds(coords[0], coords[0]),
        );
        const container = map.getContainer();
        const ch = container?.clientHeight ?? 0;
        const cw = container?.clientWidth ?? 0;
        const padding =
          ch > 0 && ch < 320
            ? { top: 28, right: 72, bottom: 28, left: 72 }
            : {
                top: Math.max(24, Math.min(64, ch > 0 ? Math.floor(ch * 0.14) : 56)),
                right: Math.max(92, Math.min(120, cw > 0 ? Math.floor(cw * 0.24) : 96)),
                bottom: Math.max(24, Math.min(170, ch > 0 ? Math.floor(ch * 0.26) : 160)),
                left: Math.max(24, Math.min(64, cw > 0 ? Math.floor(cw * 0.16) : 56)),
              };
        map.fitBounds(bounds, {
          padding,
          duration: 650,
        });
      }
    }, [routeOverlay, routeFitToken, isLoading]);

    // Snap camera onto bus when Follow Bus is toggled on (accounting for bottom sheet padding)
    useEffect(() => {
      if (!isFollowing || !selectedVehicleId) return;
      const target = vehicles.find((bus) => bus.vehicleId === selectedVehicleId);
      if (!target || target.latitude === null || target.longitude === null) return;
      cameraBusyUntilRef.current = performance.now() + 550;
      const pad = {
        top: 0,
        right: 0,
        bottom: Math.max(0, bottomPaddingRef.current),
        left: 0,
      };
      mapRef.current?.easeTo({
        center: [target.longitude, target.latitude],
        zoom: Math.max(mapRef.current.getZoom(), 14),
        padding: pad,
        duration: 450,
      });
    }, [isFollowing, selectedVehicleId]);

    // Render Source (green A) and Destination (navy B) pins for highlighted routes/journeys
    useEffect(() => {
      const map = mapRef.current;
      originMarkerRef.current?.remove();
      originMarkerRef.current = null;
      destMarkerRef.current?.remove();
      destMarkerRef.current = null;
      if (!map) return;

      const effectiveEndpoints =
        endpointMarkers ??
        (routeOverlay && routeOverlay.stops.length >= 2
          ? {
              origin: {
                longitude: routeOverlay.stops[0].longitude,
                latitude: routeOverlay.stops[0].latitude,
                label: routeOverlay.stops[0].stopName,
              },
              destination: {
                longitude: routeOverlay.stops[routeOverlay.stops.length - 1].longitude,
                latitude: routeOverlay.stops[routeOverlay.stops.length - 1].latitude,
                label: routeOverlay.stops[routeOverlay.stops.length - 1].stopName,
              },
            }
          : null);

      if (!effectiveEndpoints) return;

      const makePin = (letter: string, bg: string, title: string) => {
        const el = document.createElement('div');
        el.title = title;
        el.className =
          'flex items-center gap-1 rounded-full border-2 border-white px-2 py-0.5 text-[10px] font-bold text-white shadow-md';
        el.style.backgroundColor = bg;
        el.textContent = `${letter} · ${title.slice(0, 14)}`;
        return el;
      };

      const originColor = endpointPalette === 'mobile' ? '#0645E8' : '#16A34A';
      const destColor = endpointPalette === 'mobile' ? '#FF7900' : '#071827';

      originMarkerRef.current = new maplibregl.Marker({
        element: makePin('From', originColor, effectiveEndpoints.origin.label),
        offset: [0, 18],
      })
        .setLngLat([effectiveEndpoints.origin.longitude, effectiveEndpoints.origin.latitude])
        .addTo(map);

      destMarkerRef.current = new maplibregl.Marker({
        element: makePin('To', destColor, effectiveEndpoints.destination.label),
        offset: [0, -18],
      })
        .setLngLat([
          effectiveEndpoints.destination.longitude,
          effectiveEndpoints.destination.latitude,
        ])
        .addTo(map);
    }, [endpointMarkers, routeOverlay, endpointPalette]);

    useEffect(() => {
      const map = mapRef.current;
      if (!map || initialThemeRef.current === theme) return;
      initialThemeRef.current = theme;
      const chain = getOrderedMapStyles(theme);
      styleIndexRef.current = 0;
      tileFailureCountRef.current = 0;
      map.setStyle(chain[0]);
    }, [theme]);

    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;
      map.easeTo({
        pitch: viewMode === '3d' ? 52 : 0,
        bearing: viewMode === '2d' ? 0 : map.getBearing(),
        duration: 420,
      });
    }, [viewMode]);

    if (useRasterFallback) {
      return (
        <FallbackRasterMap
          ref={fallbackRef}
          language={language}
          theme={theme}
          vehicles={nearVehicles}
          selectedVehicleId={selectedVehicleId}
          routeOverlay={routeOverlay}
          endpointMarkers={endpointMarkers}
          routeFitToken={routeFitToken}
          rangeCenter={rangeCenter}
          filterByRange={filterByRange}
          isFollowing={isFollowing}
          onSelectVehicle={onSelectVehicle}
          onStopFollowing={onStopFollowing}
          onClearRouteOverlay={onClearRouteOverlay}
          onRetryWebGl={() => {
            setUseRasterFallback(false);
            setReloadToken((n) => n + 1);
          }}
          onOpenAttribution={onOpenAttribution}
        />
      );
    }

    return (
      <div
        className="relative h-full w-full overflow-hidden bg-bv-bg"
        aria-label={t(language, 'mapStageTitle')}
      >
        <div ref={containerRef} className="h-full w-full" />

        {isLoading && !mapError && (
          <div
            role="status"
            className="pointer-events-none absolute left-3 top-3 z-10 rounded-lg border border-bv-border bg-bv-surface px-3 py-1.5 text-xs font-medium text-bv-text shadow-sm"
          >
            {t(language, 'mapLoading')}
          </div>
        )}

        {mapError && (
          <div className="absolute left-3 right-16 top-3 z-20 max-w-md space-y-2">
            <ErrorBanner
              message={mapError}
              retryLabel={t(language, 'retryAction')}
              onRetry={() => setReloadToken((token) => token + 1)}
            />
          </div>
        )}

        {statusMessage && !mapError && !feedErrorMessage && (
          <div className="pointer-events-none absolute left-3 top-3 z-10 max-w-xs rounded-lg border border-bv-border bg-bv-surface px-3 py-2 text-xs font-medium text-[#B83208] dark:text-[#F4A261] shadow-sm">
            {statusMessage}
          </div>
        )}

        {!endpointMarkers && !mapError && (
          <div className="pointer-events-none absolute right-16 top-3 z-10 inline-flex items-center gap-1.5 rounded-full border border-[#E9DAC8] bg-[#FFFFFF]/95 px-2.5 py-1 text-[11px] font-bold text-[#3D0718] shadow-sm backdrop-blur-sm">
            <span className="h-2 w-2 rounded-full bg-[#16803C]" aria-hidden="true" />
            <span>
              {filterByRange
                ? language === 'te'
                  ? `${NEAR_BUS_RANGE_KM} కి.మీ · ${nearVehicles.length}`
                  : `Nearby ${NEAR_BUS_RANGE_KM} km · ${nearVehicles.length}`
                : `${t(language, 'liveBusesStatLabel')} · ${nearVehicles.length.toLocaleString()}`}
            </span>
          </div>
        )}

        {!isLoading && !feedErrorMessage && totalUnfilteredCount > 0 && nearVehicles.length === 0 && (
          <div className="absolute left-3 top-3 z-20 flex items-center gap-3 rounded-lg border border-bv-border bg-bv-surface px-3.5 py-2.5 text-xs shadow-md">
            <div>
              <p className="font-semibold text-bv-text">
                {filterByRange
                  ? language === 'te'
                    ? `${NEAR_BUS_RANGE_KM} కి.మీ పరిధిలో బస్సులు లేవు`
                    : `No buses within ${NEAR_BUS_RANGE_KM} km`
                  : t(language, 'noResultsTitle')}
              </p>
              <p className="text-bv-muted">
                {filterByRange
                  ? language === 'te'
                    ? 'అన్ని రాష్ట్ర బస్సులను చూడటానికి "అన్ని బస్సులు" ఎంచుకోండి.'
                    : 'Switch to All Buses or pan to a town.'
                  : t(language, 'noResultsBody')}
              </p>
            </div>
            <button
              type="button"
              onClick={onClearFilters}
              className="shrink-0 rounded-md bg-[#B83208] px-2.5 py-1.5 font-semibold text-white hover:bg-[#962706]"
            >
              {t(language, 'clearFilters')}
            </button>
          </div>
        )}

        {routeOverlay && (
          <div className="absolute left-4 top-4 z-20 hidden lg:flex items-center gap-2 rounded-lg border border-[#B83208]/35 bg-bv-surface px-3 py-1.5 text-xs shadow-sm">
            <span className="h-2.5 w-2.5 rounded-full bg-[#B83208]" aria-hidden="true" />
            <span className="max-w-[260px] truncate font-semibold text-bv-text">
              {(() => {
                const routeName =
                  routeOverlay.route.originStop && routeOverlay.route.destinationStop
                    ? `${routeOverlay.route.originStop} → ${routeOverlay.route.destinationStop}`
                    : routeOverlay.route.longName;
                if (routeOverlay.route.shortName && routeName) {
                  return `${routeOverlay.route.shortName} · ${routeName}`;
                }
                return routeOverlay.route.shortName || routeName || t(language, 'routeScheduleLabel');
              })()}
            </span>
            <button
              type="button"
              onClick={onClearRouteOverlay}
              className="rounded border border-bv-border px-2 py-0.5 text-[11px] font-medium text-bv-muted hover:border-red-400 hover:text-red-500"
            >
              {t(language, 'clearRouteOverlay')}
            </button>
          </div>
        )}

        <div className="absolute bottom-2 right-2 lg:bottom-3 lg:right-3 z-10 hidden lg:flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenAttribution}
            aria-label={t(language, 'attributionButton')}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-bv-border bg-bv-surface px-2.5 text-[11px] font-medium text-bv-muted shadow-sm hover:text-bv-text"
          >
            <Info className="h-3 w-3 text-[#B83208] dark:text-[#F4A261]" aria-hidden="true" />
            <span>{t(language, 'attributionShort')}</span>
          </button>
          <span className="inline-flex h-7 items-center rounded-md border border-bv-border bg-bv-surface px-2 text-[11px] font-medium text-bv-muted shadow-sm">
            z{currentZoom.toFixed(1)}
          </span>
        </div>
      </div>
    );
  },
);

export default RadarViewport;
