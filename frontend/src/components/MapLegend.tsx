import { Layers, X } from 'lucide-react';
import { useState } from 'react';
import type { Language } from '@/types/transit';
import { BUS_LIVERY_SPECS, buildTopViewBusSvg } from '@/utils/busSvgMarkers';
import { t } from '@/utils/i18n';

interface MapLegendProps {
  language: Language;
  compact?: boolean;
}

const LEGEND_CATEGORIES: Array<{
  key: keyof typeof BUS_LIVERY_SPECS;
  labelEn: string;
  labelTe: string;
}> = [
  { key: 'pallevelugu', labelEn: 'Palle Velugu', labelTe: 'పల్లె వెలుగు' },
  { key: 'express', labelEn: 'Express', labelTe: 'ఎక్స్‌ప్రెస్' },
  { key: 'super_luxury', labelEn: 'Super Luxury', labelTe: 'సూపర్ లగ్జరీ' },
  { key: 'ultra_deluxe', labelEn: 'Ultra Deluxe', labelTe: 'అల్ట్రా డీలక్స్' },
  { key: 'indra', labelEn: 'AC / Garuda / Indra', labelTe: 'ఏసీ / గరుడ / ఇంద్ర' },
  { key: 'default', labelEn: 'Other APSRTC', labelTe: 'ఇతర APSRTC' },
];

/**
 * Compact interactive map legend explaining category liveries, GPS status dots, and selected halo.
 */
export function MapLegend({ language, compact = false }: MapLegendProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        aria-expanded={open}
        aria-label={t(language, 'mapLegendTitle')}
        className={`inline-flex items-center gap-1.5 rounded-[12px] border border-[#E9DAC8] bg-[#FFFFFF] text-[#3D0718] shadow-md transition-colors hover:border-[#B83208] hover:text-[#B83208] ${
          compact ? 'min-h-[38px] px-2.5 text-[11px] font-bold' : 'min-h-[40px] px-3 text-xs font-bold'
        }`}
      >
        <Layers className="h-3.5 w-3.5 text-[#B83208]" aria-hidden="true" />
        <span>{t(language, 'mapLegendTitle')}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t(language, 'mapLegendTitle')}
          className="absolute bottom-11 left-0 z-40 w-64 rounded-[14px] border border-[#E9DAC8] bg-[#FFFAF3] p-3 shadow-xl text-xs text-[#360B19] space-y-2.5"
        >
          <div className="flex items-center justify-between border-b border-[#E9DAC8] pb-1.5">
            <span className="font-serif text-[13px] font-bold text-[#41091B]">
              {t(language, 'mapLegendTitle')}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t(language, 'closeModal')}
              className="flex h-6 w-6 items-center justify-center rounded border border-[#E9DAC8] text-[#65564F] hover:text-[#B83208]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <ul className="grid grid-cols-2 gap-1.5">
            {LEGEND_CATEGORIES.map((item) => {
              const svg = buildTopViewBusSvg(BUS_LIVERY_SPECS[item.key], 14);
              return (
                <li key={item.key} className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="inline-flex h-7 w-5 shrink-0 items-center justify-center"
                    aria-hidden="true"
                    dangerouslySetInnerHTML={{ __html: svg }}
                  />
                  <span className="truncate text-[11px] font-semibold">
                    {language === 'te' ? item.labelTe : item.labelEn}
                  </span>
                </li>
              );
            })}
          </ul>

          <div className="space-y-1 border-t border-[#E9DAC8] pt-2 text-[11px]">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#15803D]" />
              <span>{language === 'te' ? 'తాజా లైవ్ జీపీఎస్' : 'Fresh live GPS (<=3m)'}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#F97316]" />
              <span>{language === 'te' ? 'ఆలస్యమైన / చివరిగా తెలిసిన స్థానం' : 'Delayed / last known'}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-full border-2 border-[#C44317] bg-[#FCE1D6]" />
              <span>{language === 'te' ? 'ఎంచుకున్న బస్సు & రూట్' : 'Selected bus & route'}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
