import { Bookmark, ChevronRight, Trash2 } from 'lucide-react';
import type {
  Language,
  RouteDetail,
  RouteSummary,
  SavedItem,
  VehicleObservation,
} from '@/types/transit';
import { t } from '@/utils/i18n';
import { NearbyAndPlannerPanel } from './NearbyAndPlannerPanel';
import { RouteExplorer } from './RouteExplorer';
import { EmptyState } from './StateViews';

interface WorkspacePanelsProps {
  language: Language;
  idPrefix?: string;
  activeTab: 'routes' | 'nearby' | 'saved';
  vehicles: VehicleObservation[];
  savedItems: SavedItem[];
  preselectedRoute: RouteDetail | null;
  onRemoveSaved: (id: string) => void;
  onToggleSaveRoute: (route: RouteSummary) => void;
  onShowRouteOnMap: (detail: RouteDetail) => void;
  onClearPreselectedRoute: () => void;
  onSelectNearbyBus?: (vehicleId: string) => void;
  onSelectJourneyRoute?: (tripId: string, routeId: string) => void;
  onTrackLiveBus?: (vehicleId: string, tripId: string, routeId: string) => void;
  onSelectSavedItem?: (item: SavedItem) => void;
}

/**
 * Responsive secondary views for Routes, Nearby/Planner, and Saved tabs.
 */
export function WorkspacePanels({
  language,
  idPrefix = 'desktop',
  activeTab,
  vehicles,
  savedItems,
  preselectedRoute,
  onRemoveSaved,
  onToggleSaveRoute,
  onShowRouteOnMap,
  onClearPreselectedRoute,
  onSelectNearbyBus,
  onSelectJourneyRoute,
  onTrackLiveBus,
  onSelectSavedItem,
}: WorkspacePanelsProps) {
  if (activeTab === 'routes') {
    return (
      <div className="h-full overflow-y-auto p-4 pb-24 lg:p-6">
        <RouteExplorer
          language={language}
          vehicles={vehicles}
          savedItems={savedItems}
          preselectedRoute={preselectedRoute}
          onToggleSaveRoute={onToggleSaveRoute}
          onShowRouteOnMap={onShowRouteOnMap}
          onClearPreselected={onClearPreselectedRoute}
        />
      </div>
    );
  }

  if (activeTab === 'nearby') {
    return (
      <div className="h-full overflow-y-auto p-4 pb-24 lg:p-6">
        <NearbyAndPlannerPanel
          language={language}
          idPrefix={idPrefix}
          initialSubMode="nearby"
          onSelectNearbyBus={onSelectNearbyBus}
          onSelectJourneyRoute={onSelectJourneyRoute}
          onTrackLiveBus={onTrackLiveBus}
        />
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-4 pb-24 lg:p-6">
      <div className="mx-auto max-w-2xl space-y-3">
        <h2 className="text-base font-bold text-bv-text">{t(language, 'savedTitle')}</h2>
        {savedItems.length === 0 ? (
          <EmptyState
            title={t(language, 'savedEmptyTitle')}
            body={t(language, 'savedEmptyBody')}
            icon={<Bookmark className="h-5 w-5" aria-hidden="true" />}
          />
        ) : (
          <ul className="space-y-2">
            {savedItems.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-bv-border bg-bv-surface p-3.5"
              >
                <button
                  type="button"
                  onClick={() => onSelectSavedItem?.(item)}
                  className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left hover:text-[#0045EE] dark:hover:text-[#60A5FA]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-bv-text">{item.label}</p>
                    <p className="truncate text-xs text-bv-muted">{item.subtitle}</p>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-bv-muted" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveSaved(item.id)}
                  aria-label={`${t(language, 'removeSaved')} ${item.label}`}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-bv-border text-bv-muted hover:border-bv-error hover:text-bv-error"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
