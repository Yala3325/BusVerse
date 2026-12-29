import { Bus, ChevronDown, ChevronUp } from 'lucide-react';
import type { DelayPrediction, Language, RouteDetail, VehicleObservation } from '@/types/transit';
import { getCategoryLabel, t } from '@/utils/i18n';
import { SelectedBusCard } from './SelectedBusCard';

interface MobileBottomSheetProps {
  language: Language;
  isExpanded: boolean;
  onToggleExpand: () => void;
  vehicles: VehicleObservation[];
  selectedBus: VehicleObservation | null;
  busRoute?: RouteDetail | null;
  delayPrediction?: DelayPrediction | null;
  isSaved: boolean;
  isFollowing: boolean;
  usingCachedSnapshot?: boolean;
  onSelectBus: (bus: VehicleObservation) => void;
  onCloseSelectedBus: () => void;
  onToggleSave: (bus: VehicleObservation) => void;
  onToggleFollow: () => void;
  onViewTransitExplorer: () => void;
  onOpen3DCoach: () => void;
}

/**
 * Expandable mobile bottom sheet sitting cleanly above the 4-tab mobile bottom nav.
 */
export function MobileBottomSheet({
  language,
  isExpanded,
  onToggleExpand,
  vehicles,
  selectedBus,
  busRoute = null,
  delayPrediction = null,
  isSaved,
  isFollowing,
  usingCachedSnapshot = false,
  onSelectBus,
  onCloseSelectedBus,
  onToggleSave,
  onToggleFollow,
  onViewTransitExplorer,
  onOpen3DCoach,
}: MobileBottomSheetProps) {
  if (selectedBus) {
    return (
      <div className="lg:hidden fixed inset-x-3 bottom-16 z-30 flex justify-center">
        <SelectedBusCard
          language={language}
          bus={selectedBus}
          busRoute={busRoute}
          delayPrediction={delayPrediction}
          isFollowing={isFollowing}
          isSaved={isSaved}
          isInterpolated={selectedBus.isInterpolated}
          isRoadMatched={selectedBus.isRoadMatched}
          usingCachedSnapshot={usingCachedSnapshot}
          onToggleFollow={onToggleFollow}
          onToggleSave={onToggleSave}
          onViewTransitExplorer={onViewTransitExplorer}
          onOpen3DCoach={onOpen3DCoach}
          onClose={onCloseSelectedBus}
        />
      </div>
    );
  }

  const previewList = vehicles.slice(0, 40);

  return (
    <section
      aria-label={t(language, 'tabLiveBuses')}
      style={{ height: isExpanded ? '48vh' : '52px' }}
      className="lg:hidden fixed inset-x-0 bottom-14 z-20 flex flex-col overflow-hidden rounded-t-xl border-t border-x border-bv-border bg-bv-surface shadow-lg transition-[height] duration-200"
    >
      <button
        type="button"
        onClick={onToggleExpand}
        aria-expanded={isExpanded}
        className="flex h-[52px] w-full shrink-0 items-center justify-between px-4 text-left"
      >
        <div className="min-w-0">
          <div className="mb-1 h-1 w-8 rounded-full bg-bv-border" aria-hidden="true" />
          <p className="truncate text-xs font-semibold text-bv-text">
            {t(language, 'tabLiveBuses')} ({vehicles.length.toLocaleString()})
          </p>
        </div>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-bv-border text-bv-muted">
          {isExpanded ? (
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
          )}
        </span>
      </button>

      {isExpanded && (
        <div className="flex-1 overflow-y-auto divide-y divide-bv-border border-t border-bv-border">
          {previewList.map((bus) => {
            const serviceLabel =
              bus.serviceNumber ??
              bus.registrationNumber ??
              t(language, 'apsrtcBusLabel');
            const sourceDest =
              bus.routeOrigin && bus.routeDestination
                ? `${bus.routeOrigin} → ${bus.routeDestination}`
                : bus.upcomingStopName ?? t(language, 'unknownValue');
            const categoryText =
              bus.busCategory === 'unclassified'
                ? t(language, 'unknownValue')
                : getCategoryLabel(language, bus.busCategory);

            return (
              <button
                key={bus.vehicleId}
                type="button"
                onClick={() => onSelectBus(bus)}
                className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left hover:bg-bv-bg"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#0645E8]/10 text-[#0645E8] dark:text-[#00B8CF]">
                  <Bus className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-bold text-bv-text">{serviceLabel}</span>
                    <span className="shrink-0 text-[10px] font-medium text-bv-muted">
                      {categoryText}
                    </span>
                  </div>
                  <p className="truncate text-[11px] text-bv-muted">{sourceDest}</p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
