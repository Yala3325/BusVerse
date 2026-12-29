import type { Language, ThemeMode } from '@/types/transit';
import { t } from '@/utils/i18n';

interface BusVerseMarkProps {
  variant?: ThemeMode;
  size?: number;
}

/**
 * Scalable BusVerse vector icon combining a stylized bus, GPS location pin, and orbital road.
 */
export function BusVerseMark({ variant = 'light', size = 36 }: BusVerseMarkProps) {
  const isDark = variant === 'dark';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        width="128"
        height="128"
        rx="28"
        fill={isDark ? '#0F2336' : '#071827'}
        stroke={isDark ? '#00B8CF' : 'none'}
        strokeOpacity={isDark ? 0.35 : 0}
        strokeWidth="3"
      />
      {/* Orbital road arc */}
      <path
        d="M22 76C16 52 38 28 70 24C98 20 116 38 108 62C102 80 78 96 46 98"
        stroke="#00B8CF"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <path
        d="M28 84C36 96 58 104 82 96"
        stroke="#0645E8"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeDasharray="6 6"
      />
      {/* GPS location pin framing the bus */}
      <path
        d="M64 16C43 16 28 31 28 50C28 73 56 101 62 108C63.1 109.2 64.9 109.2 66 108C72 101 100 73 100 50C100 31 85 16 64 16Z"
        fill="#0645E8"
        fillOpacity="0.25"
        stroke="#00B8CF"
        strokeWidth="3.5"
      />
      {/* Bus silhouette */}
      <rect x="44" y="34" width="40" height="36" rx="8" fill="#FFFFFF" />
      <rect x="49" y="40" width="30" height="13" rx="3" fill="#071827" />
      <circle cx="52" cy="61" r="3" fill="#0645E8" />
      <circle cx="76" cy="61" r="3" fill="#0645E8" />
      <rect x="57" y="59.5" width="14" height="3" rx="1.5" fill="#00B8CF" />
      <path d="M50 70v4M78 70v4" stroke="#FFFFFF" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}

interface BrandLogoProps {
  language: Language;
  theme?: ThemeMode;
  compact?: boolean;
}

/**
 * BusVerse brand identity with orbital bus-pin vector mark and "APSRTC Bus Tracking" subtitle.
 */
export function BrandLogo({ language, theme = 'light', compact = false }: BrandLogoProps) {
  return (
    <div className="flex items-center gap-2.5 min-w-0 shrink-0">
      <BusVerseMark variant={theme} size={compact ? 32 : 36} />
      <div className="min-w-0">
        <span className="block truncate text-sm sm:text-base font-bold leading-tight tracking-tight text-bv-text">
          {t(language, 'brandName')}
        </span>
        {!compact && (
          <span className="block truncate text-[11px] font-medium leading-tight text-bv-muted">
            {t(language, 'tagline')}
          </span>
        )}
      </div>
    </div>
  );
}
