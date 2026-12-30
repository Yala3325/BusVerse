import { useState } from 'react';
import type { Language } from '@/types/transit';
import { t } from '@/utils/i18n';

interface CountrysideHeroProps {
  language: Language;
  compact?: boolean;
}

/**
 * Warm Andhra Pradesh daylight countryside hero:
 * Agricultural green fields, coconut palms, hills, countryside highway,
 * and visible green-and-yellow APSRTC Palle Velugu coach beneath crisp HTML serif heading.
 */
export function CountrysideHero({ language, compact = false }: CountrysideHeroProps) {
  const [webpReady, setWebpReady] = useState(true);

  return (
    <section
      aria-label={t(language, 'heroHeading')}
      className={`relative w-full overflow-hidden bg-gradient-to-b from-[#FCE9D2] via-[#EBF2D8] to-[#FFF9F0] ${
        compact
          ? 'rounded-[18px] border border-[#E9DAC8] min-h-[175px] pb-8 pt-4'
          : 'min-h-[240px] h-[clamp(240px,38svh,360px)] pt-5 pb-14'
      }`}
    >
      {/* Responsive Daylight Countryside Image (complete coach preserved cleanly) */}
      {webpReady && (
        <img
          src="/images/hero/andhra-landscape.webp"
          alt="Andhra Pradesh countryside agricultural fields and green-yellow APSRTC Palle Velugu bus"
          onError={() => setWebpReady(false)}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-right-bottom"
        />
      )}

      {/* Vector Fallback if WebP unavailable */}
      {!webpReady && (
        <svg
          viewBox="0 0 800 280"
          fill="none"
          preserveAspectRatio="xMidYMax slice"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <defs>
            <linearGradient id="syWarmSky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FDF0DC" />
              <stop offset="65%" stopColor="#EBF3D8" />
              <stop offset="100%" stopColor="#FFF9F0" />
            </linearGradient>
          </defs>
          <rect width="800" height="280" fill="url(#syWarmSky)" />
          <path
            d="M0 185 Q120 124 250 162 T490 148 T720 138 L800 168 L800 280 L0 280 Z"
            fill="#C7DFB8"
          />
          <path
            d="M0 206 Q200 176 460 198 T800 186 L800 280 L0 280 Z"
            fill="#DCE8C8"
          />
          <path
            d="M-20 264 C180 226 390 232 820 200 L820 242 C420 264 200 258 -20 288 Z"
            fill="#574E4A"
          />
          <path
            d="M0 266 C195 234 410 243 805 218"
            stroke="#FFF9F0"
            strokeWidth="3"
            strokeDasharray="14 12"
            strokeLinecap="round"
          />
          <g transform="translate(684 96)">
            <path d="M22 108 Q16 62 18 24" stroke="#78350F" strokeWidth="5" strokeLinecap="round" />
            <path d="M18 24 Q-4 14 -12 26" stroke="#15803D" strokeWidth="4" strokeLinecap="round" />
            <path d="M18 24 Q2 2 14 -2" stroke="#16853B" strokeWidth="4" strokeLinecap="round" />
            <path d="M18 24 Q42 8 50 22" stroke="#16853B" strokeWidth="4" strokeLinecap="round" />
          </g>
          <g transform="translate(520 190) rotate(-4)">
            <rect x="4" y="6" width="82" height="28" rx="6" fill="#FFFFFF" stroke="#15803D" strokeWidth="1.6" />
            <rect x="4" y="19" width="82" height="12" rx="3" fill="#16853B" />
            <rect x="6" y="21" width="78" height="3" fill="#FACC15" />
            <rect x="10" y="9" width="14" height="9" rx="2" fill="#062654" />
            <rect x="27" y="9" width="14" height="9" rx="2" fill="#062654" />
            <rect x="44" y="9" width="14" height="9" rx="2" fill="#062654" />
            <rect x="62" y="9" width="17" height="11" rx="2.5" fill="#062654" />
            <circle cx="22" cy="34" r="5.5" fill="#360B19" stroke="#FFFFFF" strokeWidth="2" />
            <circle cx="66" cy="34" r="5.5" fill="#360B19" stroke="#FFFFFF" strokeWidth="2" />
          </g>
        </svg>
      )}

      {/* Subtle warm top wash ensuring HTML serif text stays crisp */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-[#FFF9F0]/80 via-[#FFF9F0]/40 to-transparent"
      />

      {/* HTML Bold Maroon Serif Heading with Curved Terracotta Underline */}
      <div className="relative z-10 page-container max-w-lg text-left">
        <div className="inline-block">
          <h1
            className={`font-serif font-black leading-[1.08] tracking-tight text-[#41091B] ${
              compact ? 'text-[24px] sm:text-[28px]' : 'text-[clamp(30px,8.5vw,46px)]'
            }`}
          >
            {t(language, 'heroHeading')}
          </h1>
          {/* Curved Terracotta Underline */}
          <svg
            viewBox="0 0 220 14"
            fill="none"
            aria-hidden="true"
            className="mt-0.5 h-3 w-40 sm:w-48"
          >
            <path
              d="M3 10C56 2.5 148 2 216 9"
              stroke="#B83208"
              strokeWidth="4.5"
              strokeLinecap="round"
            />
          </svg>
          <p className="mt-1 font-telugu text-[14px] sm:text-[15px] font-bold text-[#B83208]">
            {language === 'te' ? t(language, 'tagline') : t(language, 'taglineTelugu')}
          </p>
        </div>
      </div>
    </section>
  );
}
