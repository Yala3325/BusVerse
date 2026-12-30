import en from '@/locales/en.json';
import te from '@/locales/te.json';
import type { BusCategory, Language } from '@/types/transit';

const TRANSLATIONS = { en, te } as const;

export type TranslationKey = keyof typeof en;

export function t(language: Language, key: TranslationKey): string {
  return TRANSLATIONS[language][key];
}

const CATEGORY_LABELS: Record<Language, Record<BusCategory, string>> = {
  en: {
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
    electric: 'Electric AC',
    unclassified: 'Service type unavailable',
  },
  te: {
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
  },
};

export function getCategoryLabel(language: Language, category: BusCategory): string {
  return CATEGORY_LABELS[language][category];
}
