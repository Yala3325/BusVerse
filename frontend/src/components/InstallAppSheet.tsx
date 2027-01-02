import { PlusSquare, Share, X } from 'lucide-react';
import type { Language } from '@/types/transit';

interface InstallAppSheetProps {
  open: boolean;
  language: Language;
  onClose: () => void;
}

/**
 * Clean cream & terracotta iOS Safari instructional bottom sheet for adding
 * Sanchari Yatra to the iPhone / iPad home screen.
 */
export function InstallAppSheet({ open, language, onClose }: InstallAppSheetProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ios-install-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-[20px] sm:rounded-[20px] border border-[#E9DAC8] bg-[#FFF9F0] p-5 text-[#360B19] shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/apple-touch-icon.png?v=2"
              alt="Sanchari Yatra"
              width={44}
              height={44}
              className="h-11 w-11 rounded-[10px] border border-[#E9DAC8] object-contain"
            />
            <div>
              <h2
                id="ios-install-title"
                className="font-serif text-base font-black text-[#41091B]"
              >
                {language === 'te'
                  ? 'మీ హోమ్ స్క్రీన్‌కు సంచారి యాత్రను జోడించండి'
                  : 'Add Sanchari Yatra to your Home Screen'}
              </h2>
              <p className="text-xs text-[#65564F]">Sanchari Yatra · sanchariyatra.vercel.app</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E9DAC8] bg-[#FFFAF3] text-[#41091B]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <ol className="space-y-2.5 text-sm font-medium text-[#360B19]">
          <li className="flex items-center gap-2.5 rounded-xl border border-[#E9DAC8] bg-[#FFFAF3] px-3 py-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#B83208] text-xs font-bold text-white">
              1
            </span>
            <Share className="h-4 w-4 shrink-0 text-[#B83208]" aria-hidden="true" />
            <span>
              {language === 'te' ? 'Step 1: Share బటన్‌ను నొక్కండి.' : 'Step 1: Tap the Share button.'}
            </span>
          </li>
          <li className="flex items-center gap-2.5 rounded-xl border border-[#E9DAC8] bg-[#FFFAF3] px-3 py-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#B83208] text-xs font-bold text-white">
              2
            </span>
            <PlusSquare className="h-4 w-4 shrink-0 text-[#B83208]" aria-hidden="true" />
            <span>
              {language === 'te'
                ? 'Step 2: Add to Home Screen ఎంచుకోండి.'
                : 'Step 2: Select Add to Home Screen.'}
            </span>
          </li>
          <li className="flex items-center gap-2.5 rounded-xl border border-[#E9DAC8] bg-[#FFFAF3] px-3 py-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#B83208] text-xs font-bold text-white">
              3
            </span>
            <span>{language === 'te' ? 'Step 3: Add నొక్కండి.' : 'Step 3: Tap Add.'}</span>
          </li>
        </ol>

        <button
          type="button"
          onClick={onClose}
          className="flex h-11 w-full items-center justify-center rounded-[12px] bg-[#B83208] text-sm font-bold text-white hover:bg-[#962706]"
        >
          {language === 'te' ? 'మూసివేయండి' : 'Close'}
        </button>
      </div>
    </div>
  );
}
