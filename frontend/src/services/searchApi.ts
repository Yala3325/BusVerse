import { API_BASE_URL } from '@/services/apiConfig';
import type { UnifiedSearchResults } from '@/types/transit';

/**
 * Queries unified categorized search across live buses, GTFS routes, and stops/towns.
 */
export async function fetchUnifiedSearch(
  query: string,
  signal?: AbortSignal,
): Promise<UnifiedSearchResults> {
  const params = new URLSearchParams({ q: query.trim(), limit: '6' });
  const response = await fetch(`${API_BASE_URL}/api/v1/search?${params.toString()}`, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as UnifiedSearchResults;
}
