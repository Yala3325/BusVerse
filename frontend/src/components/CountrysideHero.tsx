import { useState } from 'react';
import type { Language } from '@/types/transit';
import { t } from '@/utils/i18n';

interface CountrysideHeroProps {
  language: Language;
  compact?: boolean;
}

/**
 * Original Andhra Pradesh countryside vector & WebP hero banner:
 * Blue sky, Eastern Ghats hills, lush green agricultural fields, coconut palms,
 * curved highway, and a green-and-white APSRTC Palle Velugu bus.
 */
export function CountrysideHero({ language, compact = false }: CountrysideHeroProps) {
  const [webpReady, setWebpReady] = useState(true);

  return (
    <section
      aria-label={t(language, 'heroHeading')}
      className={`relative w-full overflow-hidden bg-gradient-to-b from-[#DBEAFE] via-[#E0F2FE] to-[#F8FAFC] ${
        compact
          ? 'rounded-[16px] border border-[#DCE3ED] min-h-[150px] pb-6 pt-4'
          : 'min-h-[29dvh] sm:min-h-[225px] pb-14 pt-5'
      }`}
    >
      {/* Pre-generated countryside WebP when present, with crisp inline SVG fallback */}
      {webpReady && (
        <img
          src="/images/hero/andhra-landscape.webp"
          alt="Andhra Pradesh countryside highway with APSRTC Palle Velugu bus"
          onError={() => setWebpReady(false)}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-bottom"
        />
      )}

      {/* Fallback & crisp vector overlay when WebP is unavailable */}
      {!webpReady && (
        <svg
          viewBox="0 0 800 260"
          fill="none"
          preserveAspectRatio="xMidYMax slice"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
        <defs>
          <linearGradient id="mmSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#CBE4FF" />
            <stop offset="70%" stopColor="#E6F3FF" />
            <stop offset="100%" stopColor="#F8FAFC" />
          </linearGradient>
        </defs>
        <rect width="800" height="260" fill="url(#mmSky)" />

        {/* Distant hills (Eastern Ghats) */}
        <path
          d="M0 175 Q110 112 230 154 T460 142 T700 132 L800 160 L800 260 L0 260 Z"
          fill="#BFE3C0"
        />
        <path
          d="M0 190 Q160 140 310 174 T620 160 L800 185 L800 260 L0 260 Z"
          fill="#DDEFCB"
        />

        {/* Green agricultural fields */}
        <path
          d="M0 195 Q240 168 480 192 T800 184 L800 260 L0 260 Z"
          fill="#C5E6A6"
        />
        <path
          d="M0 220 Q280 196 540 218 T800 210 L800 260 L0 260 Z"
          fill="#86EFAC"
          fillOpacity="0.6"
        />

        {/* Curved highway */}
        <path
          d="M-20 256 C180 214 390 224 820 194 L820 232 C420 254 200 248 -20 278 Z"
          fill="#475569"
        />
        <path
          d="M0 258 C195 224 410 235 805 210"
          stroke="#FFFFFF"
          strokeOpacity="0.88"
          strokeWidth="3"
          strokeDasharray="14 12"
          strokeLinecap="round"
        />

        {/* Coconut palms (Left) */}
        <g transform="translate(58 106)">
          <path d="M18 92 Q24 52 26 22" stroke="#78350F" strokeWidth="4.5" strokeLinecap="round" />
          <path d="M26 22 Q6 14 -2 24" stroke="#15803D" strokeWidth="4" strokeLinecap="round" />
          <path d="M26 22 Q12 4 6 8" stroke="#16A34A" strokeWidth="4" strokeLinecap="round" />
          <path d="M26 22 Q44 10 52 20" stroke="#16A34A" strokeWidth="4" strokeLinecap="round" />
          <path d="M26 22 Q46 28 48 40" stroke="#15803D" strokeWidth="3.5" strokeLinecap="round" />
        </g>

        {/* Coconut palms (Right) */}
        <g transform="translate(684 86)">
          <path d="M22 108 Q16 62 18 24" stroke="#78350F" strokeWidth="5" strokeLinecap="round" />
          <path d="M18 24 Q-4 14 -12 26" stroke="#16A34A" strokeWidth="4" strokeLinecap="round" />
          <path d="M18 24 Q2 2 14 -2" stroke="#15803D" strokeWidth="4" strokeLinecap="round" />
          <path d="M18 24 Q42 8 50 22" stroke="#16A34A" strokeWidth="4" strokeLinecap="round" />
          <path d="M18 24 Q42 28 44 42" stroke="#15803D" strokeWidth="3.5" strokeLinecap="round" />
        </g>

        {/* Green and White APSRTC Palle Velugu bus travelling on the curved highway */}
        <g transform="translate(530 183) rotate(-4.5)">
          <ellipse cx="44" cy="36" rx="42" ry="5" fill="#081733" fillOpacity="0.2" />
          <rect x="4" y="6" width="80" height="28" rx="6" fill="#FFFFFF" stroke="#15803D" strokeWidth="1.6" />
          <rect x="4" y="19" width="80" height="12" rx="3" fill="#16A34A" />
          <rect x="6" y="21" width="76" height="3" fill="#FACC15" />
          <rect x="10" y="9" width="14" height="9" rx="2" fill="#081733" fillOpacity="0.85" />
          <rect x="27" y="9" width="14" height="9" rx="2" fill="#081733" fillOpacity="0.85" />
          <rect x="44" y="9" width="14" height="9" rx="2" fill="#081733" fillOpacity="0.85" />
          <rect x="62" y="9" width="17" height="11" rx="2.5" fill="#081733" />
          <circle cx="80" cy="24" r="2.2" fill="#FEF08A" />
          <circle cx="22" cy="34" r="5.5" fill="#081733" stroke="#FFFFFF" strokeWidth="2" />
          <circle cx="66" cy="34" r="5.5" fill="#081733" stroke="#FFFFFF" strokeWidth="2" />
        </g>
        </svg>
      )}

      {/* Upper-left Hero Copy (matches approved layout) */}
      <div className="relative z-10 mx-auto max-w-lg px-4 text-left">
        <div className="inline-block max-w-[85%] rounded-[14px] bg-white/82 px-3.5 py-2 backdrop-blur-sm border border-white/85 shadow-sm">
          <h1
            className={`${
              compact ? 'text-[22px]' : 'text-[28px] min-[390px]:text-[31px] sm:text-[34px]'
            } font-extrabold leading-tight tracking-tight text-[#081733]`}
          >
            {t(language, 'heroHeading')}
          </h1>
          <p className="mt-1 font-telugu text-[15px] font-bold text-[#0045EE]">
            {language === 'te' ? t(language, 'tagline') : t(language, 'taglineTelugu')}
          </p>
        </div>
      </div>
    </section>
  );
}
