import { AlertCircle, Bus, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ThemeMode } from '@/types/transit';
import { SanchariYatraLogo, SanchariYatraMark } from './SanchariYatraLogo';

export function LoadingSkeleton({ label, theme }: { label: string; theme?: ThemeMode }) {
  return (
    <div className="flex flex-col justify-center space-y-3 p-4" role="status" aria-label={label}>
      <div className="flex items-center gap-2.5">
        <div className="motion-safe:animate-pulse">
          <SanchariYatraMark size={30} darkSurface={theme === 'dark'} />
        </div>
        <span className="text-xs font-medium text-bv-muted">{label}</span>
      </div>
      <div className="h-4 w-2/3 motion-safe:animate-pulse rounded bg-[#E9DAC8]/70" />
      <ResultCardListSkeleton count={3} />
    </div>
  );
}

export function ResultCardListSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-3" aria-hidden="true">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-[16px] border border-[#E9DAC8] bg-[#FFFAF3] p-4 shadow-sm space-y-3"
        >
          <div className="grid grid-cols-1 min-[350px]:grid-cols-[44%_minmax(0,1fr)] gap-3 items-center">
            <div className="aspect-[16/10] w-full rounded-[12px] bg-[#E9DAC8]/60 motion-safe:animate-pulse" />
            <div className="space-y-2">
              <div className="h-4 w-24 rounded-md bg-[#E9DAC8]/70 motion-safe:animate-pulse" />
              <div className="h-6 w-36 rounded-md bg-[#E9DAC8]/80 motion-safe:animate-pulse" />
              <div className="h-3.5 w-28 rounded bg-[#E9DAC8]/55 motion-safe:animate-pulse" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="h-11 rounded-[12px] bg-[#E9DAC8]/60 motion-safe:animate-pulse" />
            <div className="h-11 rounded-[12px] bg-[#E9DAC8]/75 motion-safe:animate-pulse" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function StatsDashboardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="rounded-[14px] border border-[#E9DAC8] bg-[#FFFAF3] p-2.5 space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="h-6 w-40 rounded-full bg-[#E9DAC8]/60 motion-safe:animate-pulse" />
        <div className="h-4 w-24 rounded bg-[#E9DAC8]/60 motion-safe:animate-pulse" />
      </div>
      <div className="grid grid-cols-2 min-[420px]:grid-cols-3 sm:grid-cols-5 gap-1.5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="h-[44px] rounded-[10px] border border-[#E9DAC8] bg-[#FFF9F0] motion-safe:animate-pulse"
          />
        ))}
      </div>
    </div>
  );
}

export function StopTimelineSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div aria-hidden="true" className="space-y-3 p-1">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center justify-between gap-3 py-1">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="h-3.5 w-3.5 rounded-full bg-[#E9DAC8]/80 motion-safe:animate-pulse" />
            <div className="h-4 w-44 rounded bg-[#E9DAC8]/65 motion-safe:animate-pulse" />
          </div>
          <div className="h-4 w-14 rounded bg-[#E9DAC8]/55 motion-safe:animate-pulse" />
        </div>
      ))}
    </div>
  );
}

export function MapInfoSkeleton({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      className="flex h-full w-full flex-col items-center justify-center bg-[#F5EEDC] p-6 text-center space-y-3"
    >
      <SanchariYatraLogo variant="loading" />
      <p className="font-serif text-sm font-bold text-[#41091B]">{label}</p>
      <div className="h-3 w-44 rounded-full bg-[#E9DAC8]/80 motion-safe:animate-pulse" />
    </div>
  );
}

export function BackgroundUpdatingPill({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="inline-flex items-center gap-1.5 rounded-full border border-[#E9DAC8] bg-[#FFFAF3] px-2.5 py-1 text-[11px] font-semibold text-[#65564F] shadow-sm"
    >
      <span className="h-2 w-2 rounded-full bg-[#B83208] motion-safe:animate-pulse" aria-hidden="true" />
      <span>{label}</span>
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
      <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-[#FCE1D6] text-[#B83208] dark:bg-white/10 dark:text-[#F4A261]">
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
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 dark:border-red-500/40 bg-red-50 dark:bg-red-500/15 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 shadow-sm"
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="font-medium break-words">{message}</span>
      </div>
      {onRetry && retryLabel && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-red-300 dark:border-red-500/40 bg-bv-surface px-3 py-1 font-semibold hover:opacity-90"
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          <span>{retryLabel}</span>
        </button>
      )}
    </div>
  );
}
