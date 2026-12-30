import type maplibregl from 'maplibre-gl';
import type { BusCategory } from '@/types/transit';
import { getVehicleAsset } from '@/utils/busCategories';

export interface BusLiverySpec {
  iconId: string;
  assetPath: string;
  primary: string;
  secondary: string;
  roofAccent: string;
  hasAcUnit: boolean;
  label: string;
}

export const BUS_ARROW_ICON_ID = 'busverse-route-arrow';
export const BUS_LABEL_BG_ID = 'busverse-label-bg';

export const BUS_LIVERY_SPECS: Record<
  | 'pallevelugu'
  | 'express'
  | 'super_luxury'
  | 'ultra_deluxe'
  | 'indra'
  | 'garuda'
  | 'garuda_plus'
  | 'amaravathi'
  | 'city_ordinary'
  | 'default',
  BusLiverySpec
> = {
  pallevelugu: {
    iconId: 'bus-svg-pallevelugu',
    assetPath: '/vehicles/palle-velugu.svg',
    primary: '#16A34A',
    secondary: '#FACC15',
    roofAccent: '#E2E8F0',
    hasAcUnit: false,
    label: 'Palle Velugu',
  },
  express: {
    iconId: 'bus-svg-express',
    assetPath: '/vehicles/express.svg',
    primary: '#0952D9',
    secondary: '#38BDF8',
    roofAccent: '#E2E8F0',
    hasAcUnit: false,
    label: 'Express',
  },
  super_luxury: {
    iconId: 'bus-svg-super-luxury',
    assetPath: '/vehicles/super-luxury.svg',
    primary: '#DC2626',
    secondary: '#FDE047',
    roofAccent: '#F1F5F9',
    hasAcUnit: false,
    label: 'Super Luxury',
  },
  ultra_deluxe: {
    iconId: 'bus-svg-ultra-deluxe',
    assetPath: '/vehicles/ultra-deluxe.svg',
    primary: '#7C3AED',
    secondary: '#DDD6FE',
    roofAccent: '#E2E8F0',
    hasAcUnit: false,
    label: 'Ultra Deluxe',
  },
  indra: {
    iconId: 'bus-svg-indra',
    assetPath: '/vehicles/indra.svg',
    primary: '#00C6D7',
    secondary: '#CFFAFE',
    roofAccent: '#F1F5F9',
    hasAcUnit: true,
    label: 'Indra AC',
  },
  garuda: {
    iconId: 'bus-svg-garuda',
    assetPath: '/vehicles/garuda.svg',
    primary: '#F97316',
    secondary: '#FFEDD5',
    roofAccent: '#F1F5F9',
    hasAcUnit: true,
    label: 'Garuda',
  },
  garuda_plus: {
    iconId: 'bus-svg-garuda-plus',
    assetPath: '/vehicles/garuda-plus.svg',
    primary: '#4338CA',
    secondary: '#F97316',
    roofAccent: '#F1F5F9',
    hasAcUnit: true,
    label: 'Garuda Plus',
  },
  amaravathi: {
    iconId: 'bus-svg-amaravathi',
    assetPath: '/vehicles/amaravathi.svg',
    primary: '#D97706',
    secondary: '#FDE68A',
    roofAccent: '#F8FAFC',
    hasAcUnit: true,
    label: 'Amaravathi',
  },
  city_ordinary: {
    iconId: 'bus-svg-city-ordinary',
    assetPath: '/vehicles/city-ordinary.svg',
    primary: '#0D9488',
    secondary: '#CCFBF1',
    roofAccent: '#E2E8F0',
    hasAcUnit: false,
    label: 'City Ordinary',
  },
  default: {
    iconId: 'bus-svg-default',
    assetPath: '/vehicles/default.svg',
    primary: '#64748B',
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
  if (category === 'pallevelugu') return 'pallevelugu';
  if (category === 'city_ordinary') return 'city_ordinary';
  if (category === 'express' || category === 'metro_express') return 'express';
  if (category === 'super_luxury' || category === 'night_rider') return 'super_luxury';
  if (category === 'ultra_deluxe' || category === 'vennela') return 'ultra_deluxe';
  if (category === 'indra' || category === 'metro_luxury' || category === 'electric') return 'indra';
  if (category === 'garuda_plus') return 'garuda_plus';
  if (category === 'garuda' || category === 'dolphin_cruise') return 'garuda';
  if (category === 'amaravathi') return 'amaravathi';
  return 'default';
}

export function getBusIconIdForCategory(category: BusCategory | string | null | undefined): string {
  return BUS_LIVERY_SPECS[resolveLiveryKey(category)].iconId;
}

/**
 * Returns zoom-proportional miniature vehicle pixel dimensions (width x length),
 * scaled ~20% larger for the active selected vehicle.
 */
export function getVehicleSize(
  zoom: number,
  isSelected = false,
): { widthPx: number; lengthPx: number } {
  let w = 8;
  let l = 18;
  if (zoom >= 19) {
    w = 26;
    l = 62;
  } else if (zoom >= 16) {
    w = 22;
    l = 52;
  } else if (zoom >= 13) {
    w = 17;
    l = 40;
  } else if (zoom >= 10) {
    w = 12;
    l = 28;
  }
  if (isSelected) {
    w = Math.round(w * 1.2);
    l = Math.round(l * 1.2);
  }
  return { widthPx: w, lengthPx: l };
}

export function buildTopViewBusSvg(spec: BusLiverySpec, widthPx = 64): string {
  const heightPx = Math.round(widthPx * 1.75);
  const acPod = spec.hasAcUnit
    ? `
      <rect x="20" y="34" width="24" height="32" rx="4" fill="#F1F5F9" stroke="#64748B" stroke-width="1.2"/>
      <circle cx="27" cy="43" r="3" fill="#64748B"/>
      <circle cx="37" cy="43" r="3" fill="#64748B"/>
      <rect x="23" y="52" width="18" height="9" rx="2" fill="#CBD5E1"/>
    `
    : `
      <rect x="22" y="34" width="20" height="12" rx="2.5" fill="${spec.roofAccent}" stroke="#94A3B8" stroke-width="1"/>
      <rect x="22" y="56" width="20" height="12" rx="2.5" fill="${spec.roofAccent}" stroke="#94A3B8" stroke-width="1"/>
    `;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}" viewBox="0 0 64 112" fill="none">
    <rect x="13" y="10" width="40" height="94" rx="11" fill="#061D34" fill-opacity="0.22"/>
    <rect x="6" y="18" width="6" height="4.5" rx="1.5" fill="#1E293B"/>
    <rect x="52" y="18" width="6" height="4.5" rx="1.5" fill="#1E293B"/>
    <rect x="11" y="7" width="42" height="94" rx="10" fill="${spec.primary}" stroke="#0F172A" stroke-opacity="0.4" stroke-width="1.4"/>
    <rect x="12.5" y="25" width="3" height="58" rx="1.2" fill="#0F172A" fill-opacity="0.78"/>
    <rect x="48.5" y="25" width="3" height="58" rx="1.2" fill="#0F172A" fill-opacity="0.78"/>
    <rect x="15.5" y="20" width="2.5" height="68" rx="1" fill="${spec.secondary}"/>
    <rect x="46" y="20" width="2.5" height="68" rx="1" fill="${spec.secondary}"/>
    <rect x="18" y="25" width="28" height="60" rx="5" fill="#FFFFFF" stroke="#F1F5F9" stroke-width="1"/>
    ${acPod}
    <rect x="20" y="77" width="24" height="4.5" rx="2" fill="${spec.primary}"/>
    <path d="M14 11 C14 8.5 17 7 22 7 L42 7 C47 7 50 8.5 50 11 L50 14 L14 14 Z" fill="${spec.primary}"/>
    <ellipse cx="19" cy="10.2" rx="3.2" ry="1.8" fill="#FEF08A"/>
    <ellipse cx="45" cy="10.2" rx="3.2" ry="1.8" fill="#FEF08A"/>
    <path d="M16.5 13.5 C16.5 12 18.5 11.5 22 11.5 L42 11.5 C45.5 11.5 47.5 12 47.5 13.5 L45.8 23.5 C45.2 25 43.5 25.5 41 25.5 L23 25.5 C20.5 25.5 18.8 25 18.2 23.5 Z" fill="#0F172A"/>
    <path d="M20.5 14.5 L42 14.5 L40 18.5 L22 18.5 Z" fill="#94A3B8" fill-opacity="0.35"/>
    <rect x="20" y="91" width="24" height="4" rx="1.5" fill="#0F172A" fill-opacity="0.82"/>
    <rect x="14.5" y="96.5" width="6" height="3" rx="1.2" fill="#EF4444"/>
    <rect x="43.5" y="96.5" width="6" height="3" rx="1.2" fill="#EF4444"/>
  </svg>`;
}

function buildRouteArrowSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none">
    <path d="M7 15 L12 8 L17 15" stroke="#FFFFFF" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
}

function buildLabelBgCanvas(): ImageData | null {
  const w = 64;
  const h = 36;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, w, h);
  ctx.shadowColor = 'rgba(6, 29, 52, 0.16)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1.5;

  const r = 10;
  const x = 3;
  const y = 3;
  const rw = w - 6;
  const rh = h - 7;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + rw - r, y);
  ctx.quadraticCurveTo(x + rw, y, x + rw, y + r);
  ctx.lineTo(x + rw, y + rh - r);
  ctx.quadraticCurveTo(x + rw, y + rh, x + rw - r, y + rh);
  ctx.lineTo(x + r, y + rh);
  ctx.quadraticCurveTo(x, y + rh, x, y + rh - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = '#DCE5F0';
  ctx.stroke();

  return ctx.getImageData(0, 0, w, h);
}

function loadImageUrl(url: string, width: number, height: number): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image(width, height);
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = url;
  });
}

function rasterizeImageToHiDpiData(
  img: HTMLImageElement,
  width: number,
  height: number,
  scale = 2,
): ImageData | HTMLImageElement {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return img;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } catch {
    return img;
  }
}

/**
 * Loads static /vehicles/*.svg assets (with inline SVG fallback), rasterizes to 2x RGBA ImageData
 * for 100% WebGL compatibility across desktop/mobile browsers, and registers stretchable
 * white label badges & route chevron arrows into MapLibre GL JS.
 */
export async function registerRealisticBusIcons(map: maplibregl.Map): Promise<void> {
  const w = 64;
  const h = 112;

  if (!map.hasImage(BUS_LABEL_BG_ID)) {
    const bgData = buildLabelBgCanvas();
    if (bgData) {
      map.addImage(BUS_LABEL_BG_ID, bgData, {
        pixelRatio: 2,
        stretchX: [[14, 50]],
        stretchY: [[11, 24]],
        content: [12, 8, 52, 26],
      });
    }
  }

  // Pre-seed exact 2x transparent placeholders synchronously so MapLibre never logs missing-image warnings on frame 1
  const emptyBusCanvas = document.createElement('canvas');
  emptyBusCanvas.width = w * 2;
  emptyBusCanvas.height = h * 2;
  const emptyBusData = emptyBusCanvas.getContext('2d')?.getImageData(0, 0, w * 2, h * 2) ?? null;

  const tasks: Array<Promise<void>> = Object.values(BUS_LIVERY_SPECS).map(async (spec) => {
    try {
      if (emptyBusData && !map.hasImage(spec.iconId)) {
        map.addImage(spec.iconId, emptyBusData, { pixelRatio: 2 });
      }
      const staticImg = await loadImageUrl(spec.assetPath, w, h).catch(() =>
        loadImageUrl(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildTopViewBusSvg(spec, w))}`, w, h),
      );
      const raster = rasterizeImageToHiDpiData(staticImg, w, h, 2);
      if (map.hasImage(spec.iconId)) {
        if (raster instanceof ImageData && raster.width === w * 2 && raster.height === h * 2) {
          map.updateImage(spec.iconId, raster);
        } else {
          map.removeImage(spec.iconId);
          map.addImage(spec.iconId, raster, { pixelRatio: 2 });
        }
      } else {
        map.addImage(spec.iconId, raster, { pixelRatio: 2 });
      }
    } catch {
      // Ignore hot unmount race conditions.
    }
  });

  if (!map.hasImage(BUS_ARROW_ICON_ID)) {
    tasks.push(
      loadImageUrl(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildRouteArrowSvg())}`, 24, 24)
        .then((img) => {
          const raster = rasterizeImageToHiDpiData(img, 24, 24, 2);
          if (map.hasImage(BUS_ARROW_ICON_ID)) {
            map.updateImage(BUS_ARROW_ICON_ID, raster);
          } else {
            map.addImage(BUS_ARROW_ICON_ID, raster, { pixelRatio: 2 });
          }
        })
        .catch(() => {}),
    );
  }

  await Promise.all(tasks);
  try {
    map.triggerRepaint();
  } catch {
    // Ignore if unmounted during async icon load.
  }
}

export { getVehicleAsset };
