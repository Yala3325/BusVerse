import { useEffect, useState } from 'react';
import type { ThemeMode } from '@/types/transit';

const STORAGE_KEY = 'sanchari_yatra_theme_v1';

/**
 * Manages Light/Dark theme state (defaulting strictly to Warm Cream & Terracotta light theme)
 * synced with <html>.dark class and mobile PWA theme-color.
 */
export function useTheme(): [ThemeMode, () => void] {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#2A0C16' : '#FFF9F0');
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Ignore storage quota errors in private browsing modes.
    }
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  return [theme, toggleTheme];
}
