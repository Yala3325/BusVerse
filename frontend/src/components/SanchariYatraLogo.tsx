import type { Language, ThemeMode } from '@/types/transit';

export type LogoVariant = 'full' | 'compact' | 'icon' | 'dark' | 'loading';

interface SanchariYatraMarkProps {
  size?: number;
  darkSurface?: boolean;
}

/**
 * Vector Sanchari Yatra emblem retained solely for inline skeleton / non-header UI accents
 * and missing-artwork fallbacks so the splash screen and PWA icons remain untouched.
 */
export function SanchariYatraMark({ size = 44, darkSurface = false }: SanchariYatraMarkProps) {
  const busFill = darkSurface ? '#1E3A8A' : '#001B44';
  const busStroke = darkSurface ? '#FFF8ED' : '#001B44';
  const roadColor = '#B83B0B';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <ellipse cx="64" cy="115" rx="34" ry="5" fill="#001B44" fillOpacity="0.12" />
      <path
        d="M 28 111
           C 28 91, 95 94, 95 69
           C 95 49, 44 55, 44 36
           C 44 25, 62 20, 76 19
           L 86 24
           C 69 27, 60 31, 60 37
           C 60 47, 111 45, 111 71
           C 111 101, 49 101, 51 114
           Z"
        fill={roadColor}
      />
      <path
        d="M 40 112 C 41 96, 103 97, 103 70 C 103 48, 52 51, 52 36 C 52 27, 65 23, 81 22"
        stroke="#FFFFFF"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeDasharray="7 6"
      />
      <g transform="translate(62, 4)">
        <ellipse cx="19" cy="30.5" rx="14" ry="2.6" fill="#001B44" fillOpacity="0.22" />
        <rect x="0.5" y="10" width="3" height="6.5" rx="1.5" fill={busFill} />
        <rect x="34.5" y="10" width="3" height="6.5" rx="1.5" fill={busFill} />
        <rect
          x="3.5"
          y="2"
          width="31"
          height="25.5"
          rx="6.5"
          fill={busFill}
          stroke={busStroke}
          strokeWidth="1.2"
        />
        <rect x="11" y="0.5" width="16" height="2.4" rx="1.2" fill={roadColor} />
        <rect x="6.5" y="5.5" width="25" height="10.5" rx="2.8" fill="#FFF8ED" />
        <line
          x1="9"
          y1="8.5"
          x2="22"
          y2="8.5"
          stroke="#001B44"
          strokeOpacity="0.2"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <circle cx="9.5" cy="21" r="2.2" fill="#FFF8ED" />
        <circle cx="28.5" cy="21" r="2.2" fill="#FFF8ED" />
        <rect x="14.5" y="19.5" width="9" height="3" rx="1.5" fill="#B83B0B" />
        <rect x="6.5" y="26.5" width="5.5" height="4" rx="1.8" fill={busFill} />
        <rect x="26" y="26.5" width="5.5" height="4" rx="1.8" fill={busFill} />
      </g>
    </svg>
  );
}

interface SanchariYatraLogoProps {
  language?: Language;
  theme?: ThemeMode;
  variant?: LogoVariant;
  compact?: boolean;
  onDarkHeader?: boolean;
  className?: string;
}

const HEADER_LOGO_VERSION = 'v=1';

/**
 * Official Sanchari Yatra Horizontal Header Logo Component:
 * Renders the approved transparent horizontal logo artwork across Mobile, Tablet, Desktop, and Dark Mode
 * headers with WebP/PNG <picture> optimization, intrinsic dimensions (1921x446), and zero CLS.
 */
export function SanchariYatraLogo({
  language = 'en',
  theme = 'light',
  variant,
  compact = false,
  onDarkHeader = false,
  className = '',
}: SanchariYatraLogoProps) {
  const resolvedVariant: LogoVariant =
    variant ?? (onDarkHeader || theme === 'dark' ? (compact ? 'compact' : 'dark') : compact ? 'compact' : 'full');
  const isDarkSurface = resolvedVariant === 'dark' || onDarkHeader || theme === 'dark';

  if (resolvedVariant === 'icon') {
    return <SanchariYatraMark size={compact ? 36 : 44} darkSurface={isDarkSurface} />;
  }

  if (resolvedVariant === 'loading') {
    return (
      <div className={`inline-flex flex-col items-center gap-2 ${className}`}>
        <div className="motion-safe:animate-pulse">
          <SanchariYatraMark size={56} darkSurface={isDarkSurface} />
        </div>
        <div className="text-center">
          <p className="font-serif text-[22px] font-black leading-none tracking-tight">
            <span className={isDarkSurface ? 'text-[#FFF8ED]' : 'text-[#001B44]'}>
              {language === 'te' ? 'సంచారి ' : 'Sanchari '}
            </span>
            <span className="text-[#B83B0B]">
              {language === 'te' ? 'యాత్ర' : 'Yatra'}
            </span>
          </p>
          <p
            className={`mt-1 text-[10px] font-semibold uppercase tracking-[0.14em] ${
              isDarkSurface ? 'text-[#E9DAC8]' : 'text-[#001B44]'
            }`}
          >
            {language === 'te' ? 'మీ ప్రయాణానికి మా తోడు' : 'Your Travel Companion'}
          </p>
        </div>
      </div>
    );
  }

  const webpSrc = isDarkSurface
    ? `/branding/sanchari-yatra-header-logo-dark.webp?${HEADER_LOGO_VERSION}`
    : `/branding/sanchari-yatra-header-logo.webp?${HEADER_LOGO_VERSION}`;
  const pngSrc = isDarkSurface
    ? `/branding/sanchari-yatra-header-logo-dark.png?${HEADER_LOGO_VERSION}`
    : `/branding/sanchari-yatra-header-logo.png?${HEADER_LOGO_VERSION}`;

  return (
    <span className={`sanchari-header-brand ${className}`}>
      <picture>
        <source srcSet={webpSrc} type="image/webp" />
        <img
          src={pngSrc}
          alt="Sanchari Yatra"
          width={1921}
          height={446}
          className="sanchari-header-logo"
          loading="eager"
          decoding="async"
          draggable={false}
        />
      </picture>
    </span>
  );
}
