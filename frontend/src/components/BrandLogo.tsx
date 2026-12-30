import type { Language, ThemeMode } from '@/types/transit';

interface BusVerseMarkProps {
  variant?: ThemeMode;
  size?: number;
}

/**
 * Scalable BusVerse vector mark:
 * Cyan (#00C6D7) location pin, white front-facing bus inside the pin, and white elliptical orbit.
 */
export function BusVerseMark({ size = 36 }: BusVerseMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <ellipse
        cx="64"
        cy="66"
        rx="49"
        ry="24"
        transform="rotate(-16 64 66)"
        stroke="#FFFFFF"
        strokeOpacity="0.88"
        strokeWidth="5"
      />
      <path
        d="M64 14C43.5 14 27 30.2 27 50.5C27 74.5 55.2 103.5 61.6 110.2C62.9 111.6 65.1 111.6 66.4 110.2C72.8 103.5 101 74.5 101 50.5C101 30.2 84.5 14 64 14Z"
        fill="#00C6D7"
      />
      <rect x="44" y="33" width="40" height="36" rx="8" fill="#FFFFFF" />
      <rect x="49.5" y="39" width="29" height="13.5" rx="3" fill="#061D34" />
      <circle cx="52.5" cy="60.5" r="3" fill="#0952D9" />
      <circle cx="75.5" cy="60.5" r="3" fill="#0952D9" />
      <rect x="57.5" y="59" width="13" height="3" rx="1.5" fill="#00C6D7" />
      <path d="M50.5 69.5v4.5M77.5 69.5v4.5" stroke="#FFFFFF" strokeWidth="3.5" strokeLinecap="round" />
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
 * BusVerse brand lockup featuring "Bus" in white + "Verse" in cyan (#00C6D7) on dark navy headers.
 */
export function BrandLogo({
  language,
  compact = false,
  onDarkHeader = true,
}: BrandLogoProps) {
  return (
    <div className="flex items-center gap-2.5 min-w-0 shrink-0">
      <BusVerseMark size={compact ? 32 : 36} />
      <div className="min-w-0">
        <span className="block truncate text-[19px] font-bold leading-none tracking-tight">
          {language === 'te' ? (
            <>
              <span className={onDarkHeader ? 'text-white' : 'text-[#102442] dark:text-white'}>
                బస్
              </span>
              <span className="text-[#00C6D7]">వర్స్</span>
            </>
          ) : (
            <>
              <span className={onDarkHeader ? 'text-white' : 'text-[#102442] dark:text-white'}>
                Bus
              </span>
              <span className="text-[#00C6D7]">Verse</span>
            </>
          )}
        </span>
        {!compact && (
          <span
            className={`mt-0.5 block truncate text-[10px] font-medium leading-tight ${
              onDarkHeader ? 'text-slate-300' : 'text-bv-muted'
            }`}
          >
            {language === 'te' ? 'APSRTC లైవ్ ట్రాకింగ్' : 'APSRTC Bus Tracking'}
          </span>
        )}
      </div>
    </div>
  );
}
