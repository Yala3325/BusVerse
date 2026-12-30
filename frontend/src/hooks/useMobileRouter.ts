import { useCallback, useEffect, useRef, useState } from 'react';

export type MobilePageKind =
  | 'home'
  | 'results'
  | 'live'
  | 'bus'
  | 'nearby'
  | 'saved'
  | 'recent'
  | 'settings'
  | 'about';

export interface MobileRouteState {
  page: MobilePageKind;
  busId: string | null;
  params: URLSearchParams;
  fullPath: string;
}

function formatDateInIst(offsetDays = 0): string {
  const targetMs = Date.now() + offsetDays * 86_400_000;
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(targetMs));
  } catch {
    const dt = new Date(targetMs);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}

/**
 * Returns today's YYYY-MM-DD calendar date in Asia/Kolkata (IST).
 */
export function getAsiaKolkataTodayIso(): string {
  return formatDateInIst(0);
}

/**
 * Returns tomorrow's YYYY-MM-DD calendar date in Asia/Kolkata (IST).
 */
export function getAsiaKolkataTomorrowIso(): string {
  return formatDateInIst(1);
}

export function parseMobileLocation(pathname: string, search: string): MobileRouteState {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);

  if (cleanPath === '/results') {
    return { page: 'results', busId: null, params, fullPath: `${cleanPath}${search}` };
  }
  if (cleanPath === '/live') {
    return {
      page: 'live',
      busId: params.get('bus'),
      params,
      fullPath: `${cleanPath}${search}`,
    };
  }
  if (cleanPath.startsWith('/bus/')) {
    const rawId = cleanPath.slice('/bus/'.length);
    return {
      page: 'bus',
      busId: rawId ? decodeURIComponent(rawId) : null,
      params,
      fullPath: `${cleanPath}${search}`,
    };
  }
  if (cleanPath === '/nearby') {
    return { page: 'nearby', busId: null, params, fullPath: `${cleanPath}${search}` };
  }
  if (cleanPath === '/saved') {
    return { page: 'saved', busId: null, params, fullPath: `${cleanPath}${search}` };
  }
  if (cleanPath === '/recent') {
    return { page: 'recent', busId: null, params, fullPath: `${cleanPath}${search}` };
  }
  if (cleanPath === '/settings') {
    return { page: 'settings', busId: null, params, fullPath: `${cleanPath}${search}` };
  }
  if (cleanPath === '/about') {
    return { page: 'about', busId: null, params, fullPath: `${cleanPath}${search}` };
  }
  return { page: 'home', busId: null, params, fullPath: `/${search}` };
}

/**
 * Media-query hook keeping Desktop (>=1024px) completely isolated from mobile routing/lazy maps.
 */
export function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true,
  );

  useEffect(() => {
    const mql = window.matchMedia('(min-width: 1024px)');
    const onChange = (event: MediaQueryListEvent) => setIsDesktop(event.matches);
    setIsDesktop(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  return isDesktop;
}

/**
 * Native History API router supporting back/forward buttons, deep links,
 * full page refreshes, and scroll position restoration on Back.
 */
export function useMobileRouter() {
  const scrollCacheRef = useRef<Map<string, number>>(new Map());
  const [route, setRoute] = useState<MobileRouteState>(() =>
    typeof window !== 'undefined'
      ? parseMobileLocation(window.location.pathname, window.location.search)
      : { page: 'home', busId: null, params: new URLSearchParams(), fullPath: '/' },
  );

  useEffect(() => {
    const handlePopState = () => {
      const next = parseMobileLocation(window.location.pathname, window.location.search);
      setRoute(next);
      const savedY = scrollCacheRef.current.get(next.fullPath);
      if (typeof savedY === 'number') {
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: savedY, behavior: 'instant' as ScrollBehavior });
        });
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = useCallback((to: string, options?: { replace?: boolean }) => {
    const currentKey = `${window.location.pathname}${window.location.search}`;
    scrollCacheRef.current.set(currentKey, window.scrollY);

    const targetUrl = new URL(to, window.location.origin);
    const nextPath = `${targetUrl.pathname}${targetUrl.search}`;
    if (options?.replace) {
      window.history.replaceState(null, '', nextPath);
    } else {
      window.history.pushState(null, '', nextPath);
    }
    setRoute(parseMobileLocation(targetUrl.pathname, targetUrl.search));
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const goBack = useCallback(
    (fallback = '/') => {
      if (window.history.length > 1) {
        window.history.back();
      } else {
        navigate(fallback, { replace: true });
      }
    },
    [navigate],
  );

  return { route, navigate, goBack };
}
