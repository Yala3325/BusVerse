import type { Language, ThemeMode } from '@/types/transit';

interface SanchariPinIconProps {
  size?: number;
}

/**
 * Sanchari Yatra geometric logo mark:
 * Deep navy (#062654) location pin enclosing a crisp white front-facing bus
 * and a green (#16853B) curved journey line (transparent background).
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
      {/* Navy Blue Location Pin */}
      <path
        d="M64 8C38.6 8 18 28.4 18 53.6C18 82.8 53.2 114.2 61.1 120.8C62.8 122.2 65.2 122.2 66.9 120.8C74.8 114.2 110 82.8 110 53.6C110 28.4 89.4 8 64 8Z"
        fill="#062654"
      />

      {/* Side Mirrors */}
      <rect x="33" y="40" width="6" height="12" rx="3" fill="#FFFFFF" />
      <rect x="89" y="40" width="6" height="12" rx="3" fill="#FFFFFF" />

      {/* Front-Facing White Bus Body */}
      <rect x="40" y="26" width="48" height="45" rx="11" fill="#FFFFFF" />

      {/* Windshield & Cabin Glass */}
      <rect
        x="45.5"
        y="31.5"
        width="37"
        height="17.5"
        rx="4.5"
        fill="#DCE9F9"
        stroke="#062654"
        strokeWidth="1.6"
      />
      <path
        d="M50 35.5H77"
        stroke="#FFFFFF"
        strokeOpacity="0.8"
        strokeWidth="2.2"
        strokeLinecap="round"
      />

      {/* Headlights & Grille */}
      <circle cx="50" cy="59" r="4" fill="#B7350B" />
      <circle cx="78" cy="59" r="4" fill="#B7350B" />
      <rect x="57" y="57.5" width="14" height="3.2" rx="1.6" fill="#062654" fillOpacity="0.35" />

      {/* Bus Wheels */}
      <rect x="46" y="70.5" width="8.5" height="6.5" rx="3" fill="#FFFFFF" />
      <rect x="73.5" y="70.5" width="8.5" height="6.5" rx="3" fill="#FFFFFF" />

      {/* Green Curved Journey Line & Endpoint (#16853B) */}
      <path
        d="M42 85C53 95 73 92 86 81"
        stroke="#16853B"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <circle cx="87" cy="80" r="5.5" fill="#16853B" stroke="#FFFFFF" strokeWidth="2" />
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
 * Horizontal Sanchari Yatra serif wordmark:
 * Sanchari (#062654 dark navy) + Yatra (#B7350B terracotta orange) / సంచారి యాత్ర.
 */
export function BrandLogo({
  language,
  theme = 'light',
  compact = false,
  onDarkHeader = false,
}: BrandLogoProps) {
  const isDarkSurface = onDarkHeader || theme === 'dark';
  return (
    <div className="flex items-center gap-1.5 min-[360px]:gap-2 min-w-0">
      <SanchariPinIcon size={compact ? 34 : 42} />
      <div className="min-w-0">
        <span
          className={`block truncate font-serif font-black leading-none tracking-tight ${
            compact
              ? 'text-[17px] min-[360px]:text-[20px] sm:text-[22px]'
              : 'text-[20px] xl:text-[25px]'
          }`}
        >
          {language === 'te' ? (
            <>
              <span className={isDarkSurface ? 'text-[#FFF9F0]' : 'text-[#062654]'}>సంచారి </span>
              <span className={isDarkSurface ? 'text-[#F4A261]' : 'text-[#B7350B]'}>యాత్ర</span>
            </>
          ) : (
            <>
              <span className={isDarkSurface ? 'text-[#FFF9F0]' : 'text-[#062654]'}>Sanchari </span>
              <span className={isDarkSurface ? 'text-[#F4A261]' : 'text-[#B7350B]'}>Yatra</span>
            </>
          )}
        </span>
        {!compact && (
          <span
            className={`mt-0.5 hidden xl:block truncate text-[11px] font-medium leading-tight ${
              isDarkSurface ? 'text-[#CBB8AE]' : 'text-[#65564F]'
            }`}
          >
            {language === 'te' ? 'మీ ప్రయాణానికి మా తోడు' : 'Your Travel Companion'}
          </span>
        )}
      </div>
    </div>
  );
}
