import type { Language } from '@/types/transit';

export const IST_TIMEZONE = 'Asia/Kolkata';

/**
 * Normalizes Unix seconds, Unix milliseconds, or ISO-8601 strings (respecting explicit offsets)
 * into absolute Unix epoch milliseconds. Never fabricates Date.now() for missing inputs.
 */
export function parseAbsoluteTimestampMs(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return raw > 1e12 ? Math.round(raw) : Math.round(raw * 1000);
  }
  const clean = String(raw).trim();
  if (!clean) return null;
  const numeric = Number(clean);
  if (Number.isFinite(numeric) && numeric > 0) {
    return numeric > 1e12 ? Math.round(numeric) : Math.round(numeric * 1000);
  }
  // Handle naive "YYYY-MM-DD HH:MM:SS" safely as IST if lacking an explicit offset
  const normalized =
    /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?$/.test(clean)
      ? `${clean.replace(' ', 'T')}+05:30`
      : clean;
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Computes conservative GPS observation age in seconds against `nowMs`.
 * Returns null if timestamp is missing, invalid, or >120s in the future.
 */
export function computeGpsAgeSeconds(
  raw: string | number | null | undefined,
  nowMs = Date.now(),
): number | null {
  const tsMs = parseAbsoluteTimestampMs(raw);
  if (tsMs === null) return null;
  const diffSec = (nowMs - tsMs) / 1000;
  if (diffSec < -120) return null;
  return Math.max(0, Math.round(diffSec));
}

/**
 * Formats an absolute timestamp in strict Asia/Kolkata (IST) regardless of device timezone.
 */
export function formatIstTime(
  raw: string | number | null | undefined,
  includeSeconds = true,
  fallback = '—',
): string {
  const tsMs = parseAbsoluteTimestampMs(raw);
  if (tsMs === null) return fallback;
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: IST_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      ...(includeSeconds ? { second: '2-digit' } : {}),
      hour12: true,
    }).format(new Date(tsMs));
  } catch {
    return fallback;
  }
}

/**
 * Formats a YYYY-MM-DD date string strictly in Asia/Kolkata calendar context.
 */
export function formatIstDateHeading(isoDate: string, language: Language): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 6, 0, 0));
  try {
    return new Intl.DateTimeFormat(language === 'te' ? 'te-IN' : 'en-IN', {
      timeZone: IST_TIMEZONE,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(dt);
  } catch {
    return isoDate;
  }
}

/**
 * Formats GTFS HH:MM:SS schedule clocks (including >=24:00:00 overnight services) cleanly.
 */
export function formatGtfsClockIst(raw: string | null | undefined, fallback = '--:--'): string {
  if (!raw) return fallback;
  const parts = raw.trim().split(':');
  if (parts.length < 2) return raw;
  const hour = Number(parts[0]);
  const minute = Number(parts[1]);
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || hour < 0 || minute < 0 || minute >= 60) {
    return fallback;
  }
  const dayOffset = Math.floor(hour / 24);
  const normHour = hour % 24;
  const hhmm = `${String(normHour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return dayOffset > 0 ? `${hhmm} (+${dayOffset}d)` : hhmm;
}

/**
 * Formats relative GPS age alongside strict IST clock time (e.g. "04:15:10 pm IST · 24s ago").
 */
export function formatGpsAgeIst(
  raw: string | number | null | undefined,
  language: Language,
  fallback: string,
  nowMs = Date.now(),
  compact = false,
): string {
  const ageSec = computeGpsAgeSeconds(raw, nowMs);
  if (ageSec === null) return fallback;

  const ageLabel =
    ageSec < 60
      ? language === 'te'
        ? `${ageSec} సె. క్రితం`
        : `${ageSec}s ago`
      : ageSec < 3600
        ? language === 'te'
          ? `${Math.round(ageSec / 60)} ని. క్రితం`
          : `${Math.round(ageSec / 60)}m ago`
        : formatIstTime(raw, false, fallback);

  if (compact) return ageLabel;
  const clockIst = formatIstTime(raw, true, fallback);
  return `${clockIst} IST · ${ageLabel}`;
}
