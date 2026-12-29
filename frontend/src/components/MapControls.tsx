import { LocateFixed, Minus, Plus, RotateCcw } from 'lucide-react';
import type { Language, ViewMode } from '@/types/transit';
import { t } from '@/utils/i18n';

interface MapControlsProps {
  language: Language;
  viewMode: ViewMode;
  showViewToggle?: boolean;
  showReset?: boolean;
  touchLarge?: boolean;
  onToggleViewMode: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onLocate: () => void;
  onResetView: () => void;
}

/**
 * Compact floating map controls supporting desktop 2D/3D/Reset and mobile 44x44px touch buttons.
 */
export function MapControls({
  language,
  viewMode,
  showViewToggle = true,
  showReset = true,
  touchLarge = false,
  onToggleViewMode,
  onZoomIn,
  onZoomOut,
  onLocate,
  onResetView,
}: MapControlsProps) {
  const sizeCls = touchLarge ? 'h-11 w-11' : 'h-10 w-10';
  const buttonBase = `flex ${sizeCls} items-center justify-center rounded-lg border border-bv-border bg-bv-surface text-bv-text shadow-sm transition-colors hover:border-[#0645E8] hover:text-[#0645E8] dark:hover:border-[#00B8CF] dark:hover:text-[#00B8CF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0645E8]`;

  return (
    <div className="flex flex-col gap-2" aria-label="Map controls">
      {showViewToggle && (
        <button
          type="button"
          onClick={onToggleViewMode}
          aria-label={t(language, 'viewModeLabel')}
          aria-pressed={viewMode === '3d'}
          title={t(language, 'viewModeLabel')}
          className={`flex ${sizeCls} items-center justify-center rounded-lg border shadow-sm text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0645E8] ${
            viewMode === '3d'
              ? 'border-[#0645E8] bg-[#0645E8] text-white'
              : 'border-bv-border bg-bv-surface text-bv-text hover:border-[#0645E8] hover:text-[#0645E8]'
          }`}
        >
          {viewMode === '3d' ? t(language, 'view3d') : t(language, 'view2d')}
        </button>
      )}

      {!showViewToggle && (
        <button
          type="button"
          onClick={onLocate}
          aria-label={t(language, 'locateMe')}
          title={t(language, 'locateMe')}
          className={buttonBase}
        >
          <LocateFixed className="h-4 w-4 text-[#0645E8] dark:text-[#00B8CF]" aria-hidden="true" />
        </button>
      )}

      <div className="flex flex-col overflow-hidden rounded-lg border border-bv-border bg-bv-surface shadow-sm">
        <button
          type="button"
          onClick={onZoomIn}
          aria-label={t(language, 'zoomIn')}
          title={t(language, 'zoomIn')}
          className={`flex ${sizeCls} items-center justify-center border-b border-bv-border text-bv-text hover:bg-bv-bg hover:text-[#0645E8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0645E8]`}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onZoomOut}
          aria-label={t(language, 'zoomOut')}
          title={t(language, 'zoomOut')}
          className={`flex ${sizeCls} items-center justify-center text-bv-text hover:bg-bv-bg hover:text-[#0645E8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0645E8]`}
        >
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {showViewToggle && (
        <button
          type="button"
          onClick={onLocate}
          aria-label={t(language, 'locateMe')}
          title={t(language, 'locateMe')}
          className={buttonBase}
        >
          <LocateFixed className="h-4 w-4" aria-hidden="true" />
        </button>
      )}

      {showReset && (
        <button
          type="button"
          onClick={onResetView}
          aria-label={t(language, 'resetView')}
          title={t(language, 'resetView')}
          className={buttonBase}
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
