import type { Language, ThemeMode } from '@/types/transit';

interface ManaMitraPinIconProps {
  size?: number;
}

/**
 * Reusable royal-blue location pin enclosing a white front-facing bus with windshield,
 * headlights, side mirrors, and wheels (transparent background).
 */
export function ManaMitraPinIcon({ size = 40 }: ManaMitraPinIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M64 8C38.6 8 18 28.4 18 53.6C18 82.8 53.2 114.2 61.1 120.8C62.8 122.2 65.2 122.2 66.9 120.8C74.8 114.2 110 82.8 110 53.6C110 28.4 89.4 8 64 8Z"
        fill="#0045EE"
      />
      <rect x="33" y="42" width="6" height="12" rx="3" fill="#FFFFFF" />
      <rect x="89" y="42" width="6" height="12" rx="3" fill="#FFFFFF" />
      <rect x="40" y="28" width="48" height="46" rx="11" fill="#FFFFFF" />
      <rect x="45.5" y="34" width="37" height="17" rx="4.5" fill="#081733" />
      <path
        d="M50 37.5H78"
        stroke="#EAF3FF"
        strokeOpacity="0.45"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="50" cy="61" r="4" fill="#0045EE" />
      <circle cx="78" cy="61" r="4" fill="#0045EE" />
      <rect x="56.5" y="59.5" width="15" height="3.2" rx="1.6" fill="#64748B" fillOpacity="0.5" />
      <rect x="46" y="73.5" width="8.5" height="6.5" rx="3" fill="#FFFFFF" />
      <rect x="73.5" y="73.5" width="8.5" height="6.5" rx="3" fill="#FFFFFF" />
    </svg>
  );
}

interface BrandLogoProps {
  language: Language;
  theme?: ThemeMode;
  compact?: boolean;
  onDarkHeader?: boolean;
}

/**
 * ManaMitra horizontal logo lockup:
 * Blue pin bus symbol + bold wordmark ("Mana" #081733, "Mitra" #0045EE) / "మన మిత్ర".
 */
export function BrandLogo({
  language,
  theme = 'light',
  compact = false,
  onDarkHeader = false,
}: BrandLogoProps) {
  const isDarkSurface = onDarkHeader || theme === 'dark';
  return (
    <div className="flex items-center gap-2.5 min-w-0 shrink-0">
      <ManaMitraPinIcon size={compact ? 38 : 44} />
      <div className="min-w-0">
        <span
          className={`block truncate font-extrabold leading-none tracking-tight ${
            compact ? 'text-[24px]' : 'text-[24px] sm:text-[26px]'
          }`}
        >
          {language === 'te' ? (
            <>
              <span className={isDarkSurface ? 'text-white' : 'text-[#081733]'}>మన </span>
              <span className={isDarkSurface ? 'text-[#60A5FA]' : 'text-[#0045EE]'}>మిత్ర</span>
            </>
          ) : (
            <>
              <span className={isDarkSurface ? 'text-white' : 'text-[#081733]'}>Mana</span>
              <span className={isDarkSurface ? 'text-[#60A5FA]' : 'text-[#0045EE]'}>Mitra</span>
            </>
          )}
        </span>
        {!compact && (
          <span
            className={`mt-0.5 block truncate text-[11px] font-medium leading-tight ${
              isDarkSurface ? 'text-slate-300' : 'text-[#64748B]'
            }`}
          >
            {language === 'te' ? 'మీ ప్రయాణానికి మా తోడు' : 'Your Travel Companion'}
          </span>
        )}
      </div>
    </div>
  );
}
