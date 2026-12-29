import { AlertTriangle, Loader2, Radio, WifiOff } from 'lucide-react';
import type { FeedConnectionState, Language } from '@/types/transit';
import { t } from '@/utils/i18n';

interface FeedStatusBadgeProps {
  state: FeedConnectionState;
  language: Language;
  liveCount?: number | null;
  compact?: boolean;
}

const STATE_STYLES: Record<FeedConnectionState, { pill: string; dot: string }> = {
  online: {
    pill: 'border-emerald-200 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 text-[#16A34A] dark:text-emerald-300',
    dot: 'bg-[#16A34A]',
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
    pill: 'border-blue-200 dark:border-cyan-500/40 bg-blue-50 dark:bg-cyan-500/15 text-[#0645E8] dark:text-[#00B8CF]',
    dot: 'bg-[#0645E8]',
  },
};

/**
 * Displays honest GPS feed availability and verified live vehicle count.
 */
export function FeedStatusBadge({
  state,
  language,
  liveCount = null,
  compact = false,
}: FeedStatusBadgeProps) {
  const labelKey =
    state === 'online'
      ? 'feedOnline'
      : state === 'degraded'
        ? 'feedDegraded'
        : state === 'unavailable'
          ? 'feedUnavailable'
          : 'feedLoading';

  const Icon =
    state === 'unavailable'
      ? WifiOff
      : state === 'degraded'
        ? AlertTriangle
        : state === 'loading'
          ? Loader2
          : Radio;

  const baseText = t(language, labelKey);
  const displayText =
    state === 'online' && typeof liveCount === 'number' && liveCount > 0
      ? `${baseText} · ${liveCount.toLocaleString()}`
      : baseText;

  return (
    <span
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${STATE_STYLES[state].pill}`}
    >
      {state === 'online' ? (
        <span className={`h-2 w-2 shrink-0 rounded-full ${STATE_STYLES[state].dot}`} aria-hidden="true" />
      ) : (
        <Icon
          className={`h-3 w-3 shrink-0 ${state === 'loading' ? 'animate-spin' : ''}`}
          aria-hidden="true"
        />
      )}
      <span className={compact ? 'max-w-[116px] truncate' : ''}>{displayText}</span>
    </span>
  );
}
