import { ExternalLink, X } from 'lucide-react';
import type { Language } from '@/types/transit';
import { t } from '@/utils/i18n';

interface AttributionModalProps {
  language: Language;
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Displays dataset, open transit, and OpenStreetMap attributions.
 */
export function AttributionModal({ language, isOpen, onClose }: AttributionModalProps) {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="attribution-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="relative z-10 w-full max-w-md rounded-xl border border-bv-border bg-bv-surface p-5 shadow-xl"
      >
        <div className="flex items-center justify-between gap-2 border-b border-bv-border pb-3">
          <h2 id="attribution-modal-title" className="text-base font-bold text-bv-text">
            {t(language, 'attributionTitle')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t(language, 'closeModal')}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-bv-border text-bv-muted hover:text-bv-text"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <ul className="mt-4 space-y-3 text-xs leading-relaxed text-bv-muted">
          <li className="rounded-lg border border-bv-border bg-bv-bg p-3">
            <p className="font-semibold text-bv-text">APSRTC Transit Feeds & Static GTFS</p>
            <p className="mt-1">
              APSRTC Live Track (apsrtclivetrack.com), collected and compiled by{' '}
              <a
                href="https://github.com/reclaimchennai/apsrtc"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 font-medium text-[#0045EE] dark:text-[#60A5FA] hover:underline"
              >
                reclaim.city (ODbL v1.0 / DbCL v1.0)
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
              .
            </p>
          </li>
          <li className="rounded-lg border border-bv-border bg-bv-bg p-3">
            <p className="font-semibold text-bv-text">Map Tiles, Roads & Rendering</p>
            <p className="mt-1">
              Map data ©{' '}
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noreferrer"
                className="font-medium text-[#0045EE] dark:text-[#60A5FA] hover:underline"
              >
                OpenStreetMap contributors
              </a>{' '}
              (ODbL) · Vector tiles by OpenFreeMap · Rendered with MapLibre GL JS.
            </p>
          </li>
        </ul>
      </div>
    </div>
  );
}
