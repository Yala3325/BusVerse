import { useEffect, useState } from 'react';
import type { Language } from '@/types/transit';

const STORAGE_KEY = 'busverse_language';

/**
 * Manages English ('en') and Telugu ('te') language preference in localStorage.
 */
export function useLanguage(): [Language, () => void] {
  const [language, setLanguage] = useState<Language>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      return saved === 'te' ? 'te' : 'en';
    } catch {
      return 'en';
    }
  });

  useEffect(() => {
    document.documentElement.lang = language;
    try {
      window.localStorage.setItem(STORAGE_KEY, language);
    } catch {
      // Ignore storage errors gracefully.
    }
  }, [language]);

  const toggleLanguage = () => setLanguage((prev) => (prev === 'en' ? 'te' : 'en'));
  return [language, toggleLanguage];
}
