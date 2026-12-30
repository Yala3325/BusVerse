import { AlertTriangle, ChevronDown, Loader2, Radio, RefreshCw, ShieldAlert, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FeedConnectionState, FeedStatus, FrontendErrorKind, Language } from '@/types/transit';
import { t } from '@/utils/i18n';

interface FeedStatusBadgeProps {
  state: FeedConnectionState;
  language: Language;
  liveCount?: number | null;
  feedStatus?: FeedStatus | null;
  frontendErrorKind?: FrontendErrorKind | null;
  nextReconnectInSec?: number | null;
  onRetry?: () => void;
  compact?: boolean;
}

const STATE_STYLES: Record<FeedConnectionState, { pill: string; dot: string }> = {
  online: {
    pill: 'border-emerald-200 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 text-[#16A34A] dark:text-emerald-300',
    dot: 'bg-[#16A34A]',
  },
  reconnecting: {
    pill: 'border-amber-200 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300',
    dot: 'bg-amber-500',
  },
  degraded: {
    pill: 'border-amber-200 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300',
    dot: 'bg-amber-500',
  },
  unavailable: {
    pill: 'border-red-200 dark:border-red-500/40 bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300',
    dot: 'bg-red-500',
  },
  loading: {
    pill: 'border-[#E9DAC8] dark:border-amber-500/40 bg-[#FCE1D6] dark:bg-amber-500/15 text-[#B83208] dark:text-[#F4A261]',
    dot: 'bg-[#B83208]',
  },
};

function formatTimeShort(iso: string | null | undefined, unknown: string): string {
  if (!iso) return unknown;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return unknown;
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/**
 * Compact 5-state GPS status badge:
 * Connecting · Live GPS · Reconnecting · Last known location · GPS unavailable
 */
export function FeedStatusBadge({
  state,
  language,
  liveCount = null,
  feedStatus = null,
  frontendErrorKind = null,
  nextReconnectInSec = null,
  onRetry,
  compact = false,
}: FeedStatusBadgeProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  const isFailover = state === 'online' && feedStatus?.activeSource === 'failover';

  let labelText = t(language, 'feedLoading');
  if (state === 'online') {
    const base = isFailover ? t(language, 'feedFailover') : t(language, 'feedOnline');
    labelText =
      typeof liveCount === 'number' && liveCount > 0 ? `${base} · ${liveCount.toLocaleString()}` : base;
  } else if (state === 'reconnecting') {
    labelText = t(language, 'feedReconnecting');
  } else if (state === 'degraded') {
    labelText =
      typeof liveCount === 'number' && liveCount > 0
        ? `${t(language, 'feedLastKnown')} · ${liveCount.toLocaleString()}`
        : t(language, 'feedLastKnown');
  } else if (state === 'unavailable') {
    labelText = t(language, 'feedUnavailable');
  }

  const Icon =
    state === 'unavailable'
      ? WifiOff
      : state === 'degraded'
        ? AlertTriangle
        : state === 'loading' || state === 'reconnecting'
          ? Loader2
          : isFailover
            ? ShieldAlert
            : Radio;

  const unknown = t(language, 'unknownValue');
  const retrySec = nextReconnectInSec ?? feedStatus?.retryInSeconds ?? null;
  const sourceLabel = frontendErrorKind
    ? t(language, 'sourceBackendOfflineLabel')
    : feedStatus?.activeSource === 'failover'
      ? t(language, 'sourceFailoverLabel')
      : feedStatus?.activeSource === 'cache'
        ? t(language, 'sourceCacheLabel')
        : t(language, 'sourcePrimaryLabel');

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        aria-expanded={open}
        aria-live="polite"
        title={feedStatus?.message ?? labelText}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap transition-opacity hover:opacity-90 ${STATE_STYLES[state].pill}`}
      >
        {state === 'online' ? (
          <span className={`h-2 w-2 shrink-0 rounded-full ${STATE_STYLES[state].dot}`} aria-hidden="true" />
        ) : (
          <Icon
            className={`h-3 w-3 shrink-0 ${state === 'loading' || state === 'reconnecting' ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
        )}
        <span className={compact ? 'max-w-[144px] sm:max-w-none truncate' : ''}>{labelText}</span>
        <ChevronDown className="h-3 w-3 opacity-70" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="GPS Feed Health"
          className="absolute right-0 top-9 z-50 w-72 rounded-xl border border-bv-border bg-bv-surface p-3.5 text-xs text-bv-text shadow-xl space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2 border-b border-bv-border pb-2">
            <span className="font-bold text-bv-text">{sourceLabel}</span>
            {typeof feedStatus?.cacheTtlSeconds === 'number' && (
              <span className="rounded bg-[#FCE1D6] dark:bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#B83208] dark:text-[#F4A261]">
                TTL {feedStatus.cacheTtlSeconds}s
              </span>
            )}
          </div>

          {feedStatus && (
            <dl className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border border-bv-border bg-bv-bg p-1.5">
                <dt className="text-[10px] text-bv-muted">{t(language, 'freshLabel')}</dt>
                <dd className="font-bold text-[#16A34A]">{feedStatus.freshVehicleCount.toLocaleString()}</dd>
              </div>
              <div className="rounded-lg border border-bv-border bg-bv-bg p-1.5">
                <dt className="text-[10px] text-bv-muted">{t(language, 'staleLabel')}</dt>
                <dd className="font-bold text-amber-600 dark:text-amber-300">
                  {feedStatus.staleVehicleCount.toLocaleString()}
                </dd>
              </div>
              <div className="rounded-lg border border-bv-border bg-bv-bg p-1.5">
                <dt className="text-[10px] text-bv-muted">{t(language, 'unavailableLabel')}</dt>
                <dd className="font-bold text-bv-muted">
                  {feedStatus.unavailableVehicleCount.toLocaleString()}
                </dd>
              </div>
            </dl>
          )}

          <div className="space-y-1 text-[11px] text-bv-muted">
            <div className="flex justify-between gap-2">
              <span>{t(language, 'lastGenuineFixLabel')}</span>
              <span className="font-semibold text-bv-text">
                {formatTimeShort(feedStatus?.latestFixAt ?? feedStatus?.lastSuccessAt, unknown)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span>{t(language, 'lastCheckedLabel')}</span>
              <span className="font-semibold text-bv-text">
                {formatTimeShort(feedStatus?.fetchedAt ?? feedStatus?.lastCheckedAt, unknown)}
              </span>
            </div>
            {retrySec !== null && retrySec > 0 && (
              <div className="flex justify-between gap-2 text-amber-700 dark:text-amber-300">
                <span>{t(language, 'reconnectingInLabel')}</span>
                <span className="font-semibold">{retrySec}s</span>
              </div>
            )}
          </div>

          {feedStatus?.message && (
            <p className="rounded-lg border border-bv-border bg-bv-bg p-2 text-[11px] leading-snug text-bv-muted">
              {feedStatus.message}
            </p>
          )}

          {onRetry && (
            <button
              type="button"
              onClick={() => {
                onRetry();
                setOpen(false);
              }}
              className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[#B83208] text-xs font-semibold text-white hover:bg-[#962706]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t(language, 'reconnectNowLabel')}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
