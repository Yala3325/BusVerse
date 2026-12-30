import { useCallback, useEffect, useState } from 'react';
import type { RecentJourneySearch, StopSummary } from '@/types/transit';

const JOURNEY_STORAGE_KEY = 'busverse_recent_journeys_v1';
const STOP_STORAGE_KEY = 'busverse_recent_stops_v1';
const MAX_RECENT_JOURNEYS = 8;
const MAX_RECENT_STOPS = 6;

export function useRecentSearches() {
  const [recentJourneys, setRecentJourneys] = useState<RecentJourneySearch[]>(() => {
    try {
      const raw = window.localStorage.getItem(JOURNEY_STORAGE_KEY);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as RecentJourneySearch[]) : [];
    } catch {
      return [];
    }
  });

  const [recentStops, setRecentStops] = useState<StopSummary[]>(() => {
    try {
      const raw = window.localStorage.getItem(STOP_STORAGE_KEY);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as StopSummary[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(JOURNEY_STORAGE_KEY, JSON.stringify(recentJourneys));
    } catch {
      // Ignore private browsing quota errors.
    }
  }, [recentJourneys]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STOP_STORAGE_KEY, JSON.stringify(recentStops));
    } catch {
      // Ignore private browsing quota errors.
    }
  }, [recentStops]);

  const recordJourney = useCallback((entry: Omit<RecentJourneySearch, 'searchedAt'>) => {
    const cleanFrom = entry.fromQuery.trim();
    const cleanTo = entry.toQuery.trim();
    if (!cleanFrom || !cleanTo) return;
    setRecentJourneys((prev) => {
      const filtered = prev.filter(
        (item) =>
          !(
            item.fromQuery.toLowerCase() === cleanFrom.toLowerCase() &&
            item.toQuery.toLowerCase() === cleanTo.toLowerCase()
          ),
      );
      return [
        { ...entry, fromQuery: cleanFrom, toQuery: cleanTo, searchedAt: new Date().toISOString() },
        ...filtered,
      ].slice(0, MAX_RECENT_JOURNEYS);
    });
  }, []);

  const recordStop = useCallback((stop: StopSummary) => {
    if (!stop.stopName) return;
    setRecentStops((prev) => {
      const filtered = prev.filter((item) => item.stopId !== stop.stopId);
      return [stop, ...filtered].slice(0, MAX_RECENT_STOPS);
    });
  }, []);

  const removeJourney = useCallback((fromQuery: string, toQuery: string) => {
    const fLower = fromQuery.trim().toLowerCase();
    const tLower = toQuery.trim().toLowerCase();
    setRecentJourneys((prev) =>
      prev.filter(
        (item) =>
          !(item.fromQuery.toLowerCase() === fLower && item.toQuery.toLowerCase() === tLower),
      ),
    );
  }, []);

  const clearRecentJourneys = useCallback(() => {
    setRecentJourneys([]);
  }, []);

  const clearAllHistory = useCallback(() => {
    setRecentJourneys([]);
    setRecentStops([]);
  }, []);

  return {
    recentJourneys,
    recentStops,
    recordJourney,
    recordStop,
    removeJourney,
    clearRecentJourneys,
    clearAllHistory,
  };
}
