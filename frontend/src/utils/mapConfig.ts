import type { ThemeMode } from '@/types/transit';

/** Central Andhra Pradesh coordinates (Vijayawada / Amaravati corridor). */
export const AP_CENTER: [number, number] = [80.648, 16.5062];
export const AP_DEFAULT_ZOOM = 7.1;
export const AP_MIN_ZOOM = 5.2;
export const AP_MAX_ZOOM = 18;

/** Generous bounding box covering Andhra Pradesh and immediate interstate border hubs. */
export const AP_MAX_BOUNDS: [[number, number], [number, number]] = [
  [75.5, 11.5],
  [86.2, 20.5],
];

export const MAP_STYLES: Record<ThemeMode, string> = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};

export const FALLBACK_MAP_STYLE = 'https://tiles.openfreemap.org/styles/positron';
