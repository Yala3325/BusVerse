import { useCallback, useEffect, useState } from 'react';
import type { SavedItem } from '@/types/transit';

const STORAGE_KEY = 'busverse_saved_items';

/**
 * Persists user-bookmarked APSRTC routes and buses in localStorage without requiring login.
 */
export function useSavedItems() {
  const [items, setItems] = useState<SavedItem[]>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as SavedItem[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Ignore storage errors gracefully.
    }
  }, [items]);

  const removeItem = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toggleItem = useCallback((candidate: Omit<SavedItem, 'savedAt'>) => {
    setItems((prev) => {
      const exists = prev.some((item) => item.id === candidate.id);
      if (exists) {
        return prev.filter((item) => item.id !== candidate.id);
      }
      return [{ ...candidate, savedAt: new Date().toISOString() }, ...prev];
    });
  }, []);

  const clearAll = useCallback(() => {
    setItems([]);
  }, []);

  return { items, removeItem, toggleItem, clearAll };
}
