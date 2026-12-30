import { Bus } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { BusCategory, Language } from '@/types/transit';
import { getBusCategory, getBusPhoto } from '@/utils/busCategories';

interface BusPhotoProps {
  category: BusCategory | string | null | undefined;
  rawServiceType?: string | null;
  language?: Language;
  className?: string;
}

const DEFAULT_IMAGE = '/images/buses/default.webp';

/**
 * Displays verified local WebP APSRTC bus category photographs using object-contain
 * inside a clean light backdrop so the entire vehicle remains clearly visible without cropping.
 */
export function BusPhoto({
  category,
  rawServiceType = null,
  language = 'en',
  className = 'h-[92px] w-[128px] rounded-[12px]',
}: BusPhotoProps) {
  const primarySrc = getBusPhoto(category, rawServiceType);
  const [src, setSrc] = useState<string>(primarySrc);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    setSrc(primarySrc);
    setUnavailable(false);
  }, [primarySrc]);

  const label = getBusCategory(category, language);

  if (unavailable) {
    return (
      <div
        role="img"
        aria-label={label}
        className={`flex flex-col items-center justify-center gap-1 border border-[#DCE3ED] bg-[#EAF3FF]/60 text-[#64748B] ${className}`}
      >
        <Bus className="h-6 w-6 text-[#0045EE]" aria-hidden="true" />
        <span className="px-1.5 text-center text-[10px] font-semibold leading-tight">
          APSRTC
        </span>
      </div>
    );
  }

  return (
    <div
      className={`overflow-hidden border border-[#DCE3ED] bg-[#F8FAFC] p-1 flex items-center justify-center ${className}`}
    >
      <img
        src={src}
        alt={`APSRTC ${label} bus`}
        loading="lazy"
        decoding="async"
        onError={() => {
          if (src !== DEFAULT_IMAGE) {
            setSrc(DEFAULT_IMAGE);
          } else {
            setUnavailable(true);
          }
        }}
        className="h-full w-full rounded-[8px] object-contain object-center"
      />
    </div>
  );
}
