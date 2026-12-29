import { AlertCircle, Bus, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ThemeMode } from '@/types/transit';
import { BusVerseMark } from './BrandLogo';

export function LoadingSkeleton({ label, theme = 'light' }: { label: string; theme?: ThemeMode }) {
  return (
    <div className="flex flex-col justify-center space-y-3 p-5" role="status" aria-label={label}>
      <div className="flex items-center gap-2.5">
        <div className="animate-pulse">
          <BusVerseMark variant={theme} size={28} />
        </div>
        <span className="text-xs font-medium text-bv-muted">{label}</span>
      </div>
      <div className="h-4 w-2/3 animate-pulse rounded bg-bv-border" />
      <div className="h-14 w-full animate-pulse rounded-xl bg-bv-border" />
      <div className="h-14 w-full animate-pulse rounded-xl bg-bv-border" />
    </div>
  );
}

interface EmptyStateProps {
  title: string;
  body: string;
  icon?: ReactNode;
}

export function EmptyState({ title, body, icon }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-bv-border bg-bv-bg p-6 text-center">
      <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-[#0645E8]/10 text-[#0645E8] dark:text-[#00B8CF]">
        {icon ?? <Bus className="h-5 w-5" aria-hidden="true" />}
      </div>
      <h3 className="text-sm font-semibold text-bv-text">{title}</h3>
      <p className="mt-1 max-w-xs text-xs leading-relaxed text-bv-muted">{body}</p>
    </div>
  );
}

interface ErrorBannerProps {
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
}

export function ErrorBanner({ message, retryLabel, onRetry }: ErrorBannerProps) {
  return (
    <div
      role="alert"
      className="flex items-center justify-between gap-3 rounded-xl border border-red-200 dark:border-red-500/40 bg-red-50 dark:bg-red-500/15 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 shadow-sm"
    >
      <div className="flex items-center gap-2 min-w-0">
        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="truncate font-medium">{message}</span>
      </div>
      {onRetry && retryLabel && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-red-300 dark:border-red-500/40 bg-bv-surface px-2.5 py-1 font-semibold hover:opacity-90"
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          <span>{retryLabel}</span>
        </button>
      )}
    </div>
  );
}
