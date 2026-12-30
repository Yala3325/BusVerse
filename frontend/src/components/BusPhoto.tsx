import { Bus } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { BusCategory, Language } from '@/types/transit';
import { getBusCategory, getBusImage } from '@/utils/busCategories';

interface BusPhotoProps {
  category: BusCategory | string | null | undefined;
  rawServiceType?: string | null;
  language?: Language;
  className?: string;
}

const DEFAULT_IMAGE = '/images/buses/default.webp';

/**
 * Displays verified local WebP APSRTC bus category photographs with lazy loading
 * and neutral graceful fallback (never showing unrelated stock images).
 */
export function BusPhoto({
  category,
  rawServiceType = null,
  language = 'en',
  className = 'h-[108px] w-[108px] rounded-[12px]',
}: BusPhotoProps) {
  const primarySrc = getBusImage(category, rawServiceType);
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
        className={`flex flex-col items-center justify-center gap-1 border border-[#DCE5F0] bg-[#F4F7FB] text-[#64748B] ${className}`}
      >
        <Bus className="h-6 w-6 text-[#0952D9]" aria-hidden="true" />
        <span className="px-1.5 text-center text-[10px] font-semibold leading-tight">
          APSRTC
        </span>
      </div>
    );
  }

  return (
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
      className={`border border-[#DCE5F0] bg-[#F4F7FB] object-cover object-center ${className}`}
    />
  );
}
