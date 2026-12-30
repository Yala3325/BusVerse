import type { StyleSpecification } from 'maplibre-gl';
import type { ThemeMode } from '@/types/transit';

/** Central Andhra Pradesh coordinates (Vijayawada / Amaravati corridor). */
export const AP_CENTER: [number, number] = [80.648, 16.5062];
export const AP_DEFAULT_ZOOM = 7.0;
export const AP_MIN_ZOOM = 5.0;
export const AP_MAX_ZOOM = 18;

/** Generous bounding box covering Andhra Pradesh and interstate corridors (Bengaluru, Chennai, Hyderabad, Odisha). */
export const AP_MAX_BOUNDS: [[number, number], [number, number]] = [
  [74.0, 10.0],
  [87.5, 22.0],
];

export const MAP_STYLES: Record<ThemeMode, string> = {
  light: 'https://tiles.openfreemap.org/styles/bright',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};

export const FALLBACK_MAP_STYLE = 'https://tiles.openfreemap.org/styles/positron';

export const CARTO_FALLBACK_STYLES: Record<ThemeMode, string> = {
  light: 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json',
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
};

/**
 * Zero-key, self-contained MapLibre StyleSpecification backed by standard OSM raster tiles.
 * Used automatically if vector style JSON endpoints are rate-limited, offline, or fail TLS/CORS.
 */
export function buildOsmRasterFallbackStyle(theme: ThemeMode = 'light'): StyleSpecification {
  const isDark = theme === 'dark';
  return {
    version: 8,
    name: isDark ? 'OSM Raster Fallback Dark' : 'OSM Raster Fallback Light',
    sources: {
      'osm-raster': {
        type: 'raster',
        tiles: [
          'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        ],
        tileSize: 256,
        maxzoom: 19,
        attribution: '© OpenStreetMap contributors',
      },
    },
    layers: [
      {
        id: 'background',
        type: 'background',
        paint: {
          'background-color': isDark ? '#1F0911' : '#F5EEDC',
        },
      },
      {
        id: 'osm-tiles',
        type: 'raster',
        source: 'osm-raster',
        paint: {
          'raster-opacity': isDark ? 0.82 : 0.96,
          'raster-saturation': isDark ? -0.35 : -0.1,
        },
      },
    ],
  };
}

export function getOrderedMapStyles(theme: ThemeMode): Array<string | StyleSpecification> {
  if (theme === 'dark') {
    return [
      MAP_STYLES.dark,
      CARTO_FALLBACK_STYLES.dark,
      buildOsmRasterFallbackStyle('dark'),
    ];
  }
  return [
    MAP_STYLES.light,
    CARTO_FALLBACK_STYLES.light,
    FALLBACK_MAP_STYLE,
    buildOsmRasterFallbackStyle('light'),
  ];
}
