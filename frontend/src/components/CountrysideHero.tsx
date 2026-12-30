import { useState } from 'react';
import type { Language } from '@/types/transit';
import { t } from '@/utils/i18n';

interface CountrysideHeroProps {
  language: Language;
  compact?: boolean;
}

/**
 * Warm Andhra Pradesh daylight countryside hero:
 * Displays the photorealistic Palle Velugu countryside highway banner cleanly
 * without duplicate overlay text or road/bus cropping across mobile viewports.
 */
export function CountrysideHero({ language, compact = false }: CountrysideHeroProps) {
  const [imageReady, setImageReady] = useState(true);

  return (
    <section
      aria-label={t(language, 'heroHeading')}
      className={`relative w-full overflow-hidden bg-[#FFF9F0] ${
        compact ? 'rounded-[18px] border border-[#E9DAC8]' : ''
      }`}
    >
      <h1 className="sr-only">{t(language, 'heroHeading')}</h1>

      {imageReady ? (
        <div
          className={
            compact
              ? 'w-full overflow-hidden rounded-[18px]'
              : 'mx-auto w-full max-w-[540px] sm:overflow-hidden sm:rounded-b-[20px]'
          }
        >
          <img
            src="/images/hero/andhra-landscape.jpg"
            alt={
              language === 'te'
                ? 'ఆంధ్రప్రదేశ్ గ్రామీణ రహదారిపై APSRTC పల్లె వెలుగు బస్సు'
                : 'Find your bus — APSRTC Palle Velugu bus in rural Andhra Pradesh'
            }
            onError={() => setImageReady(false)}
            className="block w-full h-auto object-cover object-center"
          />
          {language === 'te' && (
            <div className="bg-[#FFF9F0] px-4 pt-1.5 pb-1 text-center">
              <p className="font-telugu text-[14px] font-bold text-[#B83208]">
                {t(language, 'tagline')}
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="mx-auto max-w-lg px-4 py-6 text-left">
          <p className="font-serif text-[clamp(28px,8vw,40px)] font-black leading-[1.08] text-[#41091B]">
            {t(language, 'heroHeading')}
          </p>
          <p className="mt-1 font-telugu text-[14px] font-bold text-[#B83208]">
            {language === 'te' ? t(language, 'tagline') : t(language, 'taglineTelugu')}
          </p>
        </div>
      )}
    </section>
  );
}
