import { Crosshair, LocateFixed, Minus, Navigation, Plus, RotateCcw } from 'lucide-react';
import type { Language, ViewMode } from '@/types/transit';
import { t } from '@/utils/i18n';

interface MapControlsProps {
  language: Language;
  viewMode: ViewMode;
  showViewToggle?: boolean;
  showReset?: boolean;
  touchLarge?: boolean;
  hasSelectedBus?: boolean;
  isFollowing?: boolean;
  onToggleFollow?: () => void;
  onRecenterBus?: () => void;
  onToggleViewMode: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onLocate: () => void;
  onResetView: () => void;
}

/**
 * Compact warm-cream floating map controls keeping >=44px touch targets above the bottom sheet:
 * My location, Recenter selected bus, Zoom in/out, Follow Bus, and 2D/3D toggle.
 */
export function MapControls({
  language,
  viewMode,
  showViewToggle = true,
  showReset = true,
  touchLarge = false,
  hasSelectedBus = false,
  isFollowing = false,
  onToggleFollow,
  onRecenterBus,
  onToggleViewMode,
  onZoomIn,
  onZoomOut,
  onLocate,
  onResetView,
}: MapControlsProps) {
  const sizeCls = touchLarge ? 'h-11 w-11' : 'h-10 w-10';
  const buttonBase = `flex ${sizeCls} items-center justify-center rounded-[14px] border border-[#E9DAC8] bg-[#FFFAF3] text-[#41091B] shadow-md transition-colors hover:border-[#B83208] hover:text-[#B83208] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B83208]`;

  return (
    <div className="flex flex-col gap-2" aria-label="Map controls">
      {showViewToggle && (
        <button
          type="button"
          onClick={onToggleViewMode}
          aria-label={t(language, 'viewModeLabel')}
          aria-pressed={viewMode === '3d'}
          title={t(language, 'viewModeLabel')}
          className={`flex ${sizeCls} items-center justify-center rounded-[14px] border shadow-md text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B83208] ${
            viewMode === '3d'
              ? 'border-[#B83208] bg-[#B83208] text-white'
              : 'border-[#E9DAC8] bg-[#FFFAF3] text-[#41091B] hover:border-[#B83208] hover:text-[#B83208]'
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
          <LocateFixed className="h-4 w-4 text-[#B83208]" aria-hidden="true" />
        </button>
      )}

      <div className="flex flex-col overflow-hidden rounded-[14px] border border-[#E9DAC8] bg-[#FFFAF3] shadow-md">
        <button
          type="button"
          onClick={onZoomIn}
          aria-label={t(language, 'zoomIn')}
          title={t(language, 'zoomIn')}
          className={`flex ${sizeCls} items-center justify-center border-b border-[#E9DAC8] text-[#41091B] hover:bg-[#FCE1D6]/60 hover:text-[#B83208] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#B83208]`}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onZoomOut}
          aria-label={t(language, 'zoomOut')}
          title={t(language, 'zoomOut')}
          className={`flex ${sizeCls} items-center justify-center text-[#41091B] hover:bg-[#FCE1D6]/60 hover:text-[#B83208] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#B83208]`}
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

      {hasSelectedBus && onRecenterBus && (
        <button
          type="button"
          onClick={onRecenterBus}
          aria-label={language === 'te' ? 'బస్సుపైకి రీసెంటర్' : 'Recenter selected bus'}
          title={language === 'te' ? 'బస్సుపైకి రీసెంటర్' : 'Recenter selected bus'}
          className={buttonBase}
        >
          <Crosshair className="h-4 w-4 text-[#B83208]" aria-hidden="true" />
        </button>
      )}

      {hasSelectedBus && onToggleFollow && (
        <button
          type="button"
          onClick={onToggleFollow}
          aria-pressed={isFollowing}
          aria-label={isFollowing ? t(language, 'followingBus') : t(language, 'followBus')}
          title={isFollowing ? t(language, 'followingBus') : t(language, 'followBus')}
          className={`flex ${sizeCls} items-center justify-center rounded-[14px] border shadow-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B83208] ${
            isFollowing
              ? 'border-[#B83208] bg-[#B83208] text-white'
              : 'border-[#E9DAC8] bg-[#FFFAF3] text-[#41091B] hover:border-[#B83208] hover:text-[#B83208]'
          }`}
        >
          <Navigation className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
