import type { Language, ThemeMode } from '@/types/transit';

interface SanchariPinIconProps {
  size?: number;
}

/**
 * Sanchari Yatra geometric logo mark:
 * Royal blue (#0045EE) location pin enclosing a crisp white front-facing bus
 * with clear blue windshield, twin headlights, side mirrors, wheels, and a
 * turquoise (#00D6B2) curved route line ending at a circular destination point.
 */
export function SanchariPinIcon({ size = 40 }: SanchariPinIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      {/* Royal Blue Location Pin */}
      <path
        d="M64 8C38.6 8 18 28.4 18 53.6C18 82.8 53.2 114.2 61.1 120.8C62.8 122.2 65.2 122.2 66.9 120.8C74.8 114.2 110 82.8 110 53.6C110 28.4 89.4 8 64 8Z"
        fill="#0045EE"
      />

      {/* Side Mirrors */}
      <rect x="33" y="40" width="6" height="12" rx="3" fill="#FFFFFF" />
      <rect x="89" y="40" width="6" height="12" rx="3" fill="#FFFFFF" />

      {/* Front-Facing White Bus Body */}
      <rect x="40" y="26" width="48" height="45" rx="11" fill="#FFFFFF" />

      {/* Clear Blue Windshield */}
      <rect
        x="45.5"
        y="31.5"
        width="37"
        height="17.5"
        rx="4.5"
        fill="#7CC4FF"
        stroke="#081733"
        strokeWidth="1.6"
      />
      <path
        d="M50 35.5H77"
        stroke="#FFFFFF"
        strokeOpacity="0.7"
        strokeWidth="2.2"
        strokeLinecap="round"
      />

      {/* Twin Headlights & Grille */}
      <circle cx="50" cy="59" r="4" fill="#0045EE" />
      <circle cx="78" cy="59" r="4" fill="#0045EE" />
      <rect x="57" y="57.5" width="14" height="3.2" rx="1.6" fill="#64748B" fillOpacity="0.55" />

      {/* Bus Wheels */}
      <rect x="46" y="70.5" width="8.5" height="6.5" rx="3" fill="#FFFFFF" />
      <rect x="73.5" y="70.5" width="8.5" height="6.5" rx="3" fill="#FFFFFF" />

      {/* Small Turquoise Curved Route Line & Circular Destination Point (#00D6B2) */}
      <path
        d="M44 85C54 93 74 91 84 82"
        stroke="#00D6B2"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <circle cx="86" cy="80" r="6" fill="#00D6B2" stroke="#FFFFFF" strokeWidth="2.2" />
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
 * Horizontal Sanchari Yatra logo lockup:
 * Desktop: 46px pin icon + bold spaced wordmark.
 * Mobile (compact): 38px pin icon + 22px spaced wordmark fitting >=320px viewports cleanly.
 */
export function BrandLogo({
  language,
  theme = 'light',
  compact = false,
  onDarkHeader = false,
}: BrandLogoProps) {
  const isDarkSurface = onDarkHeader || theme === 'dark';
  return (
    <div className="flex items-center gap-2 min-w-0 shrink-0">
      <SanchariPinIcon size={compact ? 38 : 46} />
      <div className="min-w-0">
        <span
          className={`block truncate font-extrabold leading-none tracking-tight ${
            compact
              ? 'text-[19px] min-[360px]:text-[22px]'
              : 'text-[24px] sm:text-[26px]'
          }`}
        >
          {language === 'te' ? (
            <>
              <span className={isDarkSurface ? 'text-white' : 'text-[#081733]'}>సంచారి </span>
              <span className={isDarkSurface ? 'text-[#60A5FA]' : 'text-[#0045EE]'}>యాత్ర</span>
            </>
          ) : (
            <>
              <span className={isDarkSurface ? 'text-white' : 'text-[#081733]'}>Sanchari </span>
              <span className={isDarkSurface ? 'text-[#60A5FA]' : 'text-[#0045EE]'}>Yatra</span>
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
