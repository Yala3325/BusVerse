import type { BusCategory, Language, VehicleObservation } from '@/types/transit';

export interface CategoryBadgeStyle {
  bg: string;
  text: string;
  border: string;
  hex: string;
  markerHex: string;
}

export interface BusAmenitiesInfo {
  acLabel: string | null;
  classLabel: string | null;
  seatsLabel: string | null;
}

export interface BusLiveStatusInfo {
  state: 'live' | 'delayed' | 'stale' | 'unavailable';
  badgeColor: 'green' | 'orange' | 'grey' | 'red';
  label: string;
}

export const getBusPhoto = getBusImage;

const VEHICLE_SVG_MAP: Record<BusCategory, string> = {
  pallevelugu: '/vehicles/palle-velugu.svg',
  express: '/vehicles/express.svg',
  super_luxury: '/vehicles/super-luxury.svg',
  ultra_deluxe: '/vehicles/ultra-deluxe.svg',
  indra: '/vehicles/indra.svg',
  garuda: '/vehicles/garuda.svg',
  garuda_plus: '/vehicles/garuda-plus.svg',
  amaravathi: '/vehicles/amaravathi.svg',
  night_rider: '/vehicles/super-luxury.svg',
  metro_express: '/vehicles/express.svg',
  city_ordinary: '/vehicles/city-ordinary.svg',
  vennela: '/vehicles/ultra-deluxe.svg',
  dolphin_cruise: '/vehicles/garuda.svg',
  metro_luxury: '/vehicles/indra.svg',
  electric: '/vehicles/indra.svg',
  unclassified: '/vehicles/default.svg',
};

export function getVehicleAsset(category: BusCategory | string | null | undefined): string {
  const norm = normalizeBusType(category);
  return VEHICLE_SVG_MAP[norm] ?? '/vehicles/default.svg';
}

export const getBusMarker = getVehicleAsset;
export const normalizeBusCategory = normalizeBusType;

export interface NormalizedBusDetails {
  category: BusCategory;
  categoryLabel: string;
  imageUrl: string;
  badgeStyle: CategoryBadgeStyle;
  amenities: BusAmenitiesInfo;
  liveStatus: BusLiveStatusInfo;
  serviceNumber: string | null;
  registrationNumber: string | null;
  depot: string | null;
}

const KNOWN_CATEGORIES: ReadonlySet<BusCategory> = new Set([
  'pallevelugu',
  'express',
  'ultra_deluxe',
  'super_luxury',
  'indra',
  'garuda',
  'garuda_plus',
  'amaravathi',
  'night_rider',
  'metro_express',
  'city_ordinary',
  'vennela',
  'dolphin_cruise',
  'metro_luxury',
  'electric',
  'unclassified',
]);

/**
 * Normalizes verified APSRTC service/category labels strictly without guessing from service numbers.
 * Unrecognized codes (e.g. "Y" or null) resolve cleanly to "unclassified".
 */
export function normalizeBusType(
  raw: string | null | undefined,
  options?: { electric?: boolean | null },
): BusCategory {
  if (raw && KNOWN_CATEGORIES.has(raw as BusCategory)) {
    return raw as BusCategory;
  }

  const text = (raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');

  if (text.includes('GARUDA PLUS')) return 'garuda_plus';
  if (text.includes('GARUDA')) return 'garuda';
  if (text.includes('AMARAVATHI') || text.includes('AMARAVATI')) return 'amaravathi';
  if (text.includes('VENNELA')) return 'vennela';
  if (text.includes('DOLPHIN CRUISE') || text.includes('DOLPHIN')) return 'dolphin_cruise';
  if (text.includes('INDRA')) return 'indra';
  if (text.includes('METRO LUXURY') || text.includes('GREEN METRO')) return 'metro_luxury';
  if (text.includes('METRO EXPRESS') || text.includes('METRO DELUXE')) return 'metro_express';
  if (text.includes('CITY ORDINARY')) return 'city_ordinary';
  if (text.includes('NIGHT RIDER') || text.includes('NIGHTRIDER')) return 'night_rider';
  if (text.includes('SUPER LUXURY') || text.includes('SUPERLUXURY')) return 'super_luxury';
  if (text.includes('ULTRA DELUXE') || text === 'DELUXE') return 'ultra_deluxe';
  if (
    text.includes('PALLE VELUGU') ||
    text.includes('PALLEVELUGU') ||
    text.includes('TELUGU VELUGU')
  ) {
    return 'pallevelugu';
  }
  if (text.includes('GREEN SAPTAGIRI') || options?.electric === true || text.includes('ELECTRIC')) {
    return 'electric';
  }
  if (text.includes('EXPRESS')) return 'express';

  return 'unclassified';
}

const EN_CATEGORY_LABELS: Record<BusCategory, string> = {
  pallevelugu: 'Palle Velugu',
  express: 'Express',
  ultra_deluxe: 'Ultra Deluxe',
  super_luxury: 'Super Luxury',
  indra: 'Indra AC',
  garuda: 'Garuda',
  garuda_plus: 'Garuda Plus',
  amaravathi: 'Amaravathi',
  night_rider: 'Night Rider',
  metro_express: 'Metro Express',
  city_ordinary: 'City Ordinary',
  vennela: 'Vennela AC',
  dolphin_cruise: 'Dolphin Cruise AC',
  metro_luxury: 'Metro Luxury AC',
  electric: 'Green Electric AC',
  unclassified: 'Service type unavailable',
};

const TE_CATEGORY_LABELS: Record<BusCategory, string> = {
  pallevelugu: 'పల్లె వెలుగు',
  express: 'ఎక్స్‌ప్రెస్',
  ultra_deluxe: 'అల్ట్రా డీలక్స్',
  super_luxury: 'సూపర్ లగ్జరీ',
  indra: 'ఇంద్ర AC',
  garuda: 'గరుడ',
  garuda_plus: 'గరుడ ప్లస్',
  amaravathi: 'అమరావతి',
  night_rider: 'నైట్ రైడర్',
  metro_express: 'మెట్రో ఎక్స్‌ప్రెస్',
  city_ordinary: 'సిటీ ఆర్డినరీ',
  vennela: 'వెన్నెల AC',
  dolphin_cruise: 'డాల్ఫిన్ క్రూజ్ AC',
  metro_luxury: 'మెట్రో లగ్జరీ AC',
  electric: 'ఎలక్ట్రిక్ AC',
  unclassified: 'సర్వీస్ రకం అందుబాటులో లేదు',
};

export function getBusCategory(
  category: BusCategory | string | null | undefined,
  language: Language = 'en',
): string {
  const norm = normalizeBusType(category);
  return language === 'te' ? TE_CATEGORY_LABELS[norm] : EN_CATEGORY_LABELS[norm];
}

const CATEGORY_IMAGE_MAP: Record<BusCategory, string> = {
  pallevelugu: '/images/buses/palle-velugu.webp',
  express: '/images/buses/express.webp',
  ultra_deluxe: '/images/buses/ultra-deluxe.webp',
  super_luxury: '/images/buses/super-luxury.webp',
  indra: '/images/buses/indra.webp',
  garuda: '/images/buses/garuda.webp',
  garuda_plus: '/images/buses/garuda-plus.webp',
  amaravathi: '/images/buses/amaravathi.webp',
  // No verified Wikimedia Commons photo exists for APSRTC Night Rider -> clean default fallback
  night_rider: '/images/buses/default.webp',
  metro_express: '/images/buses/metro-express.webp',
  city_ordinary: '/images/buses/city-ordinary.webp',
  vennela: '/images/buses/vennela.webp',
  dolphin_cruise: '/images/buses/dolphin-cruise.webp',
  metro_luxury: '/images/buses/green-metro.webp',
  electric: '/images/buses/green-metro.webp',
  unclassified: '/images/buses/default.webp',
};

export function getBusImage(
  category: BusCategory | string | null | undefined,
  rawServiceType?: string | null,
): string {
  const rawUpper = (rawServiceType ?? '').toUpperCase();
  if (rawUpper.includes('SAPTAGIRI EXPRESS') || rawUpper.includes('SAPTHAGIRI EXPRESS')) {
    return '/images/buses/sapthagiri-express.webp';
  }
  const norm = normalizeBusType(category ?? rawServiceType);
  return CATEGORY_IMAGE_MAP[norm] ?? '/images/buses/default.webp';
}

const BADGE_STYLES: Record<BusCategory, CategoryBadgeStyle> = {
  pallevelugu: {
    bg: 'bg-[#16A34A]/10',
    text: 'text-[#15803D]',
    border: 'border-[#16A34A]/25',
    hex: '#16A34A',
    markerHex: '#16A34A',
  },
  express: {
    bg: 'bg-[#0952D9]/10',
    text: 'text-[#0952D9]',
    border: 'border-[#0952D9]/25',
    hex: '#0952D9',
    markerHex: '#0952D9',
  },
  ultra_deluxe: {
    bg: 'bg-[#7C3AED]/10',
    text: 'text-[#6D28D9]',
    border: 'border-[#7C3AED]/25',
    hex: '#7C3AED',
    markerHex: '#7C3AED',
  },
  super_luxury: {
    bg: 'bg-[#F97316]/12',
    text: 'text-[#C2410C]',
    border: 'border-[#F97316]/30',
    hex: '#F97316',
    markerHex: '#F97316',
  },
  indra: {
    bg: 'bg-[#00C6D7]/15',
    text: 'text-[#0E7490]',
    border: 'border-[#00C6D7]/35',
    hex: '#00C6D7',
    markerHex: '#00C6D7',
  },
  garuda: {
    bg: 'bg-[#4F46E5]/10',
    text: 'text-[#4338CA]',
    border: 'border-[#4F46E5]/25',
    hex: '#4F46E5',
    markerHex: '#4F46E5',
  },
  garuda_plus: {
    bg: 'bg-[#4338CA]/12',
    text: 'text-[#312E81]',
    border: 'border-[#4338CA]/30',
    hex: '#4338CA',
    markerHex: '#4F46E5',
  },
  amaravathi: {
    bg: 'bg-[#D97706]/14',
    text: 'text-[#92400E]',
    border: 'border-[#D97706]/35',
    hex: '#D97706',
    markerHex: '#D97706',
  },
  night_rider: {
    bg: 'bg-[#102442]/10',
    text: 'text-[#102442]',
    border: 'border-[#102442]/20',
    hex: '#102442',
    markerHex: '#1E293B',
  },
  metro_express: {
    bg: 'bg-[#0284C7]/10',
    text: 'text-[#0369A1]',
    border: 'border-[#0284C7]/25',
    hex: '#0284C7',
    markerHex: '#0952D9',
  },
  city_ordinary: {
    bg: 'bg-[#0D9488]/10',
    text: 'text-[#0F766E]',
    border: 'border-[#0D9488]/25',
    hex: '#0D9488',
    markerHex: '#16A34A',
  },
  vennela: {
    bg: 'bg-[#6D28D9]/10',
    text: 'text-[#5B21B6]',
    border: 'border-[#6D28D9]/25',
    hex: '#6D28D9',
    markerHex: '#4F46E5',
  },
  dolphin_cruise: {
    bg: 'bg-[#1D4ED8]/10',
    text: 'text-[#1E40AF]',
    border: 'border-[#1D4ED8]/25',
    hex: '#1D4ED8',
    markerHex: '#4F46E5',
  },
  metro_luxury: {
    bg: 'bg-[#00C6D7]/15',
    text: 'text-[#0E7490]',
    border: 'border-[#00C6D7]/35',
    hex: '#00C6D7',
    markerHex: '#00C6D7',
  },
  electric: {
    bg: 'bg-[#059669]/10',
    text: 'text-[#047857]',
    border: 'border-[#059669]/25',
    hex: '#059669',
    markerHex: '#00C6D7',
  },
  unclassified: {
    bg: 'bg-[#64748B]/10',
    text: 'text-[#64748B]',
    border: 'border-[#DCE5F0]',
    hex: '#64748B',
    markerHex: '#0952D9',
  },
};

export function getBusBadgeColor(
  category: BusCategory | string | null | undefined,
): CategoryBadgeStyle {
  const norm = normalizeBusType(category);
  return BADGE_STYLES[norm];
}

const VERIFIED_AC_CLASSES: ReadonlySet<BusCategory> = new Set([
  'indra',
  'garuda',
  'garuda_plus',
  'amaravathi',
  'vennela',
  'dolphin_cruise',
  'metro_luxury',
  'electric',
]);

const VERIFIED_NON_AC_CLASSES: ReadonlySet<BusCategory> = new Set([
  'pallevelugu',
  'express',
  'ultra_deluxe',
  'super_luxury',
  'metro_express',
  'city_ordinary',
]);

export function getBusAmenities(
  category: BusCategory | string | null | undefined,
  ac?: boolean | null,
  seatsTotal?: number | null,
  language: Language = 'en',
): BusAmenitiesInfo {
  const norm = normalizeBusType(category);
  let acLabel: string | null = null;
  if (ac === true || VERIFIED_AC_CLASSES.has(norm)) {
    acLabel = 'AC';
  } else if (ac === false || VERIFIED_NON_AC_CLASSES.has(norm)) {
    acLabel = language === 'te' ? 'నాన్-AC' : 'Non-AC';
  }

  let classLabel: string | null = null;
  if (norm === 'pallevelugu' || norm === 'city_ordinary') {
    classLabel = language === 'te' ? 'ఆర్డినరీ' : 'Ordinary';
  } else if (norm === 'express' || norm === 'metro_express') {
    classLabel = language === 'te' ? 'ఎక్స్‌ప్రెస్' : 'Express';
  } else if (norm === 'ultra_deluxe') {
    classLabel = language === 'te' ? 'డీలక్స్' : 'Deluxe';
  } else if (norm === 'super_luxury' || norm === 'night_rider') {
    classLabel = language === 'te' ? 'లగ్జరీ' : 'Luxury';
  } else if (VERIFIED_AC_CLASSES.has(norm)) {
    classLabel = language === 'te' ? 'ప్రీమియం AC' : 'AC Coach';
  }

  const seatsLabel =
    typeof seatsTotal === 'number' && seatsTotal > 0
      ? `${seatsTotal} ${language === 'te' ? 'సీట్లు' : 'seats'}`
      : null;

  return { acLabel, classLabel, seatsLabel };
}

export function getGPSStatus(
  bus: VehicleObservation | null | undefined,
  usingCachedSnapshot = false,
  language: Language = 'en',
): BusLiveStatusInfo {
  if (!bus || bus.latitude === null || bus.longitude === null || bus.freshness === 'unavailable') {
    return {
      state: 'unavailable',
      badgeColor: 'red',
      label: language === 'te' ? 'ట్రాకింగ్ అందుబాటులో లేదు' : 'Tracking unavailable',
    };
  }
  if (usingCachedSnapshot) {
    return {
      state: 'stale',
      badgeColor: 'grey',
      label: language === 'te' ? 'చివరిగా తెలిసిన స్థానం' : 'Last known location',
    };
  }
  if (bus.freshness === 'fresh') {
    return {
      state: 'live',
      badgeColor: 'green',
      label: language === 'te' ? 'లైవ్' : 'Live',
    };
  }
  return {
    state: 'delayed',
    badgeColor: 'orange',
    label: language === 'te' ? 'ఆలస్యం GPS' : 'Delayed GPS',
  };
}

export function getBusLiveStatus(
  bus: VehicleObservation | null | undefined,
  usingCachedSnapshot = false,
  language: Language = 'en',
): BusLiveStatusInfo {
  return getGPSStatus(bus, usingCachedSnapshot, language);
}

export function formatVehicleCorridor(
  bus: Pick<VehicleObservation, 'routeOrigin' | 'routeDestination' | 'upcomingStopName' | 'depot' | 'routeId'>,
  routeDetail: { route: { originStop?: string | null; destinationStop?: string | null; longName?: string | null } } | null | undefined = null,
  language: Language = 'en',
): string {
  if (bus.routeOrigin && bus.routeDestination) {
    return `${bus.routeOrigin} → ${bus.routeDestination}`;
  }
  if (routeDetail?.route.originStop && routeDetail?.route.destinationStop) {
    return `${routeDetail.route.originStop} → ${routeDetail.route.destinationStop}`;
  }
  if (routeDetail?.route.longName) {
    return routeDetail.route.longName;
  }
  if (bus.upcomingStopName) {
    return `${language === 'te' ? 'తదుపరి' : 'Next'}: ${bus.upcomingStopName}`;
  }
  if (bus.depot) {
    return `${bus.depot} ${language === 'te' ? 'డిపో' : 'Depot'}`;
  }
  return language === 'te' ? 'APSRTC సర్వీస్' : 'APSRTC Service';
}

export function getBusDetails(
  bus: VehicleObservation,
  usingCachedSnapshot = false,
  language: Language = 'en',
): NormalizedBusDetails {
  const category = normalizeBusType(bus.rawServiceType ?? bus.busCategory, {
    electric: bus.busCategory === 'electric',
  });
  return {
    category,
    categoryLabel: getBusCategory(category, language),
    imageUrl: getBusImage(category, bus.rawServiceType),
    badgeStyle: getBusBadgeColor(category),
    amenities: getBusAmenities(category, bus.ac, bus.seatsTotal, language),
    liveStatus: getBusLiveStatus(bus, usingCachedSnapshot, language),
    serviceNumber: bus.serviceNumber,
    registrationNumber: bus.registrationNumber,
    depot: bus.depot,
  };
}
