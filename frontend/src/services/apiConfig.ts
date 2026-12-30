const envBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? '';
const isLoopbackUrl = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(envBase);
const isLocalDevHost =
  typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname);

/**
 * Resolves API base URLs safely for Hybrid Vercel + Render deployments:
 * - LIVE_API_BASE is ALWAYS same-origin ("" -> "/api/live/*") so Core Live Radar runs
 *   on Vercel Serverless Functions with zero cross-origin hops and zero dependency on Render.
 * - API_BASE_URL is same-origin ("" -> "/api/v1/*") in production and local Vite dev proxy,
 *   never leaking localhost/127.0.0.1 into production or mobile browser bundles.
 */
export const LIVE_API_BASE = '';

const isVercelHost =
  typeof window !== 'undefined' &&
  (window.location.hostname.endsWith('.vercel.app') ||
    window.location.hostname === 'sanchariyatra.vercel.app' ||
    window.location.hostname === 'bus-verse.vercel.app');

const resolvedBackendBase = import.meta.env.DEV
  ? isLoopbackUrl || !isLocalDevHost
    ? ''
    : envBase
  : isLoopbackUrl || isVercelHost
    ? ''
    : envBase;

export const API_BASE_URL = resolvedBackendBase.replace(/\/$/, '');
