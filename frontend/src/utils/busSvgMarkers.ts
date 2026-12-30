import type maplibregl from 'maplibre-gl';
import type { BusCategory } from '@/types/transit';

export interface BusLiverySpec {
  iconId: string;
  primary: string;
  secondary: string;
  roofAccent: string;
  hasAcUnit: boolean;
  label: string;
}

export const BUS_ARROW_ICON_ID = 'busverse-route-arrow';

export const BUS_LIVERY_SPECS: Record<
  'pallevelugu' | 'express' | 'super_luxury' | 'ultra_deluxe' | 'indra' | 'garuda' | 'amaravathi' | 'default',
  BusLiverySpec
> = {
  pallevelugu: {
    iconId: 'bus-svg-pallevelugu',
    primary: '#16A34A',
    secondary: '#FACC15',
    roofAccent: '#E2E8F0',
    hasAcUnit: false,
    label: 'Palle Velugu',
  },
  express: {
    iconId: 'bus-svg-express',
    primary: '#0952D9',
    secondary: '#E0F2FE',
    roofAccent: '#CBD5E1',
    hasAcUnit: false,
    label: 'Express',
  },
  super_luxury: {
    iconId: 'bus-svg-super-luxury',
    primary: '#DC2626',
    secondary: '#FCA5A5',
    roofAccent: '#CBD5E1',
    hasAcUnit: false,
    label: 'Super Luxury',
  },
  ultra_deluxe: {
    iconId: 'bus-svg-ultra-deluxe',
    primary: '#7C3AED',
    secondary: '#DDD6FE',
    roofAccent: '#CBD5E1',
    hasAcUnit: false,
    label: 'Ultra Deluxe',
  },
  indra: {
    iconId: 'bus-svg-indra',
    primary: '#00C6D7',
    secondary: '#CFFAFE',
    roofAccent: '#E2E8F0',
    hasAcUnit: true,
    label: 'Indra',
  },
  garuda: {
    iconId: 'bus-svg-garuda',
    primary: '#F97316',
    secondary: '#FFEDD5',
    roofAccent: '#E2E8F0',
    hasAcUnit: true,
    label: 'Garuda',
  },
  amaravathi: {
    iconId: 'bus-svg-amaravathi',
    primary: '#D97706',
    secondary: '#FEF3C7',
    roofAccent: '#F8FAFC',
    hasAcUnit: true,
    label: 'Amaravathi',
  },
  default: {
    iconId: 'bus-svg-default',
    primary: '#334155',
    secondary: '#CBD5E1',
    roofAccent: '#E2E8F0',
    hasAcUnit: false,
    label: 'APSRTC',
  },
};

export function resolveLiveryKey(
  category: BusCategory | string | null | undefined,
): keyof typeof BUS_LIVERY_SPECS {
  if (!category) return 'default';
  if (category === 'pallevelugu' || category === 'city_ordinary') return 'pallevelugu';
  if (category === 'express' || category === 'metro_express') return 'express';
  if (category === 'super_luxury' || category === 'night_rider') return 'super_luxury';
  if (category === 'ultra_deluxe' || category === 'vennela') return 'ultra_deluxe';
  if (category === 'indra' || category === 'metro_luxury' || category === 'electric') return 'indra';
  if (category === 'garuda' || category === 'garuda_plus' || category === 'dolphin_cruise') {
    return 'garuda';
  }
  if (category === 'amaravathi') return 'amaravathi';
  return 'default';
}

export function getBusIconIdForCategory(category: BusCategory | string | null | undefined): string {
  return BUS_LIVERY_SPECS[resolveLiveryKey(category)].iconId;
}

/**
 * Generates a realistic top-down miniature APSRTC bus SVG pointing North (0 deg bearing)
 * with shadow, side mirrors, panoramic front windshield, side windows, roof details,
 * headlights, taillights, and authentic APSRTC category livery stripes.
 */
export function buildTopViewBusSvg(spec: BusLiverySpec, sizePx = 64): string {
  const heightPx = Math.round(sizePx * 1.65);
  const acUnitMarkup = spec.hasAcUnit
    ? `
      <rect x="20" y="34" width="24" height="32" rx="4" fill="#F8FAFC" stroke="#94A3B8" stroke-width="1.2"/>
      <rect x="23" y="38" width="18" height="8" rx="1.5" fill="#CBD5E1"/>
      <rect x="23" y="50" width="18" height="10" rx="1.5" fill="#CBD5E1"/>
      <circle cx="27" cy="42" r="2.2" fill="#64748B"/>
      <circle cx="37" cy="42" r="2.2" fill="#64748B"/>
    `
    : `
      <rect x="22" y="36" width="20" height="12" rx="3" fill="${spec.roofAccent}" stroke="#94A3B8" stroke-width="1"/>
      <rect x="22" y="58" width="20" height="12" rx="3" fill="${spec.roofAccent}" stroke="#94A3B8" stroke-width="1"/>
      <line x1="25" y1="42" x2="39" y2="42" stroke="#94A3B8" stroke-width="1"/>
    `;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${heightPx}" viewBox="0 0 64 106" fill="none">
    <!-- Subtle ground shadow -->
    <rect x="13" y="10" width="40" height="88" rx="10" fill="#061D34" fill-opacity="0.22"/>
    <!-- Left & Right Wing Mirrors -->
    <rect x="7" y="18" width="6" height="4" rx="1.5" fill="#1E293B"/>
    <rect x="51" y="18" width="6" height="4" rx="1.5" fill="#1E293B"/>
    <!-- Main Coach Body (White base) -->
    <rect x="12" y="8" width="40" height="86" rx="9" fill="#FFFFFF" stroke="#0F172A" stroke-opacity="0.35" stroke-width="1.3"/>
    <!-- Side Livery Accent Stripes (Left & Right) -->
    <rect x="12.5" y="17" width="4.5" height="68" rx="1.5" fill="${spec.primary}"/>
    <rect x="47" y="17" width="4.5" height="68" rx="1.5" fill="${spec.primary}"/>
    <!-- Side Windows Strip -->
    <rect x="13.5" y="26" width="2.2" height="52" rx="1" fill="#0F172A" fill-opacity="0.72"/>
    <rect x="48.3" y="26" width="2.2" height="52" rx="1" fill="#0F172A" fill-opacity="0.72"/>
    <!-- Roof Color Ribbon & Secondary Trim -->
    <rect x="17" y="24" width="30" height="58" rx="5" fill="#F8FAFC" stroke="${spec.secondary}" stroke-width="1.6"/>
    <path d="M17 75 L32 82 L47 75 L47 84 C47 87 44 90 40 90 L24 90 C20 90 17 87 17 84 Z" fill="${spec.primary}"/>
    <rect x="19" y="76" width="26" height="4" rx="2" fill="${spec.secondary}"/>
    <!-- Front Bumper & Headlights (North) -->
    <path d="M15 11 C15 9 18 8 22 8 L42 8 C46 8 49 9 49 11 L49 14 L15 14 Z" fill="${spec.primary}"/>
    <ellipse cx="20" cy="10.2" rx="3" ry="1.8" fill="#FEF08A"/>
    <ellipse cx="44" cy="10.2" rx="3" ry="1.8" fill="#FEF08A"/>
    <!-- Panoramic Front Windshield -->
    <path d="M17.5 14 C17.5 12.5 19.5 12 22 12 L42 12 C44.5 12 46.5 12.5 46.5 14 L45 23 C44.5 24.5 43 25 41 25 L23 25 C21 25 19.5 24.5 19 23 Z" fill="#0F172A"/>
    <path d="M21 15 L41 15 L39 18.5 L22.5 18.5 Z" fill="#38BDF8" fill-opacity="0.32"/>
    <!-- Roof Hardware (AC Pod or Ventilation Hatches) -->
    ${acUnitMarkup}
    <!-- Rear Window & Red Taillights -->
    <rect x="21" y="88" width="22" height="3.2" rx="1.2" fill="#0F172A" fill-opacity="0.8"/>
    <rect x="16" y="90" width="5" height="2.6" rx="1" fill="#EF4444"/>
    <rect x="43" y="90" width="5" height="2.6" rx="1" fill="#EF4444"/>
  </svg>`;
}

function buildRouteArrowSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none">
    <path d="M7 15 L12 8 L17 15" stroke="#FFFFFF" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
}

function loadSvgAsImage(svgText: string, width: number, height: number): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image(width, height);
    const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = encoded;
  });
}

/**
 * Registers all category-specific realistic SVG bus icons & route directional arrows into MapLibre.
 */
export async function registerRealisticBusIcons(map: maplibregl.Map): Promise<void> {
  const w = 64;
  const h = Math.round(w * 1.65);

  const tasks: Array<Promise<void>> = Object.values(BUS_LIVERY_SPECS).map(async (spec) => {
    if (map.hasImage(spec.iconId)) return;
    try {
      const img = await loadSvgAsImage(buildTopViewBusSvg(spec, w), w, h);
      if (!map.hasImage(spec.iconId)) {
        map.addImage(spec.iconId, img, { pixelRatio: 2 });
      }
    } catch {
      // Ignore individual SVG decode race on hot unmount.
    }
  });

  if (!map.hasImage(BUS_ARROW_ICON_ID)) {
    tasks.push(
      loadSvgAsImage(buildRouteArrowSvg(), 24, 24)
        .then((img) => {
          if (!map.hasImage(BUS_ARROW_ICON_ID)) {
            map.addImage(BUS_ARROW_ICON_ID, img, { pixelRatio: 2 });
          }
        })
        .catch(() => {}),
    );
  }

  await Promise.all(tasks);
}
