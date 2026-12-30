import {
  ArrowLeft,
  Check,
  ChevronRight,
  Compass,
  History,
  Info,
  Languages,
  Moon,
  Sun,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { BrandLogo } from '@/components/BrandLogo';
import { EmptyState } from '@/components/StateViews';
import type { Language, RecentJourneySearch, ThemeMode } from '@/types/transit';
import { t } from '@/utils/i18n';

interface MobileRecentSearchesPageProps {
  language: Language;
  recentJourneys: RecentJourneySearch[];
  onBack: () => void;
  onSelectJourney: (entry: RecentJourneySearch) => void;
  onRemoveJourney: (fromQuery: string, toQuery: string) => void;
  onClearAll: () => void;
}

export function MobileRecentSearchesPage({
  language,
  recentJourneys,
  onBack,
  onSelectJourney,
  onRemoveJourney,
  onClearAll,
}: MobileRecentSearchesPageProps) {
  return (
    <div className="min-h-[calc(100dvh-62px)] bg-bv-bg pb-10">
      <div className="flex items-center justify-between gap-2 border-b border-bv-border bg-bv-surface px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] text-bv-text"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <h1 className="truncate text-lg font-bold text-bv-text">
            {language === 'te' ? 'ఇటీవలి శోధనలు' : 'Recent Searches'}
          </h1>
        </div>
        {recentJourneys.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex min-h-[40px] items-center gap-1 rounded-[12px] border border-bv-border bg-[#FFF9F0] px-2.5 text-xs font-semibold text-[#DC2626]"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{language === 'te' ? 'అన్నీ తొలగించు' : 'Clear all'}</span>
          </button>
        )}
      </div>

      <div className="mx-auto max-w-lg px-4 pt-4">
        {recentJourneys.length === 0 ? (
          <EmptyState
            title={language === 'te' ? 'ఇటీవలి శోధనలు లేవు' : 'No recent journeys yet'}
            body={
              language === 'te'
                ? 'మీరు వెతికిన మార్గాలు త్వరిత పునఃశోధన కోసం ఇక్కడ కనిపిస్తాయి.'
                : 'Journeys you search on the homepage appear here for one-tap access.'
            }
            icon={<History className="h-5 w-5" aria-hidden="true" />}
          />
        ) : (
          <ul className="space-y-2.5">
            {recentJourneys.map((item, idx) => (
              <li
                key={`${item.fromQuery}-${item.toQuery}-${idx}`}
                className="flex min-h-[60px] items-center justify-between gap-2 rounded-[16px] border border-bv-border bg-bv-surface p-2.5 pl-3.5 shadow-sm hover:border-[#B83208]"
              >
                <button
                  type="button"
                  onClick={() => onSelectJourney(item)}
                  className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-bold text-bv-text">
                      {item.fromQuery} → {item.toQuery}
                    </p>
                    <p className="mt-0.5 text-xs text-bv-muted">
                      {new Date(item.searchedAt).toLocaleString([], {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#B83208]" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveJourney(item.fromQuery, item.toQuery)}
                  aria-label={`${t(language, 'removeSaved')} ${item.fromQuery} to ${item.toQuery}`}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] text-bv-muted hover:bg-red-50 hover:text-[#DC2626]"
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

interface MobileSettingsPageProps {
  language: Language;
  theme: ThemeMode;
  onBack: () => void;
  onToggleLanguage: () => void;
  onToggleTheme: () => void;
  onClearLocalData: () => void;
}

export function MobileSettingsPage({
  language,
  theme,
  onBack,
  onToggleLanguage,
  onToggleTheme,
  onClearLocalData,
}: MobileSettingsPageProps) {
  const [locationNote, setLocationNote] = useState<string | null>(null);
  const [cleared, setCleared] = useState(false);

  const checkLocationPermission = () => {
    if (!('geolocation' in navigator)) {
      setLocationNote(t(language, 'geolocationUnsupported'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocationNote(
          `${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`,
        );
      },
      () => {
        setLocationNote(t(language, 'geolocationDenied'));
      },
      { timeout: 6000 },
    );
  };

  return (
    <div className="min-h-[calc(100dvh-62px)] bg-bv-bg pb-10">
      <div className="flex items-center gap-2 border-b border-bv-border bg-bv-surface px-3.5 py-2.5">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] text-bv-text"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <h1 className="text-lg font-bold text-bv-text">
          {language === 'te' ? 'సెట్టింగ్‌లు' : 'Settings'}
        </h1>
      </div>

      <div className="mx-auto max-w-lg px-4 pt-4 space-y-3">
        <div className="rounded-[16px] border border-bv-border bg-bv-surface p-4 shadow-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Languages className="h-5 w-5 shrink-0 text-[#B83208]" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-bv-text">
                {language === 'te' ? 'భాష' : 'Language'}
              </p>
              <p className="text-xs text-bv-muted">English / తెలుగు</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleLanguage}
            className="min-h-[44px] rounded-[12px] bg-[#B83208] px-3.5 text-xs font-bold text-white hover:bg-[#962706]"
          >
            {language === 'en' ? 'Switch to తెలుగు' : 'Switch to English'}
          </button>
        </div>

        <div className="rounded-[16px] border border-bv-border bg-bv-surface p-4 shadow-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {theme === 'dark' ? (
              <Moon className="h-5 w-5 shrink-0 text-[#F4A261]" aria-hidden="true" />
            ) : (
              <Sun className="h-5 w-5 shrink-0 text-[#B83208]" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold text-bv-text">
                {language === 'te' ? 'థీమ్' : 'Appearance'}
              </p>
              <p className="text-xs text-bv-muted">
                {theme === 'dark' ? 'Dark mode' : 'Warm Cream (default)'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="min-h-[44px] rounded-[12px] border border-bv-border bg-bv-bg px-3.5 text-xs font-bold text-bv-text"
          >
            {theme === 'dark' ? 'Use Cream' : 'Use Dark'}
          </button>
        </div>

        <div className="rounded-[16px] border border-bv-border bg-bv-surface p-4 shadow-sm space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Compass className="h-5 w-5 shrink-0 text-[#B83208]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-bv-text">
                  {language === 'te' ? 'లొకేషన్ ప్రాధాన్యత' : 'Location Access'}
                </p>
                <p className="text-xs text-bv-muted">
                  {language === 'te'
                    ? 'సమీప బస్ స్టాప్‌ల కోసం ఉపయోగించబడుతుంది'
                    : 'Used only for Nearby Stops & map recenter'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={checkLocationPermission}
              className="min-h-[44px] shrink-0 rounded-[12px] border border-[#B83208] bg-[#FFF9F0] px-3 text-xs font-bold text-[#B83208]"
            >
              {language === 'te' ? 'తనిఖీ చేయండి' : 'Check GPS'}
            </button>
          </div>
          {locationNote && (
            <p className="rounded-lg bg-bv-bg px-3 py-1.5 text-xs text-bv-muted">{locationNote}</p>
          )}
        </div>

        <div className="rounded-[16px] border border-bv-border bg-bv-surface p-4 shadow-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {cleared ? (
              <Check className="h-5 w-5 shrink-0 text-[#16A34A]" aria-hidden="true" />
            ) : (
              <Trash2 className="h-5 w-5 shrink-0 text-[#DC2626]" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold text-bv-text">
                {language === 'te' ? 'లోకల్ డేటా తొలగించండి' : 'Stored Browser Data'}
              </p>
              <p className="text-xs text-bv-muted">
                {cleared
                  ? language === 'te'
                    ? 'ఇటీవలి శోధనలు మరియు సేవ్ చేసినవి క్లియర్ అయ్యాయి'
                    : 'Recent searches & saved items cleared'
                  : language === 'te'
                    ? 'ఇటీవలి ప్రయాణాలు, స్టాప్‌లు మరియు సేవ్ చేసిన బస్సులు'
                    : 'Recent searches, stops & saved buses on this device'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onClearLocalData();
              setCleared(true);
            }}
            className="min-h-[44px] shrink-0 rounded-[12px] border border-red-200 bg-red-50 px-3.5 text-xs font-bold text-[#DC2626]"
          >
            {language === 'te' ? 'క్లియర్ చేయండి' : 'Clear Data'}
          </button>
        </div>
      </div>
    </div>
  );
}

interface MobileAboutPageProps {
  language: Language;
  onBack: () => void;
  onOpenAttribution: () => void;
}

export function MobileAboutPage({ language, onBack, onOpenAttribution }: MobileAboutPageProps) {
  return (
    <div className="min-h-[calc(100dvh-62px)] bg-bv-bg pb-10">
      <div className="flex items-center gap-2 border-b border-bv-border bg-bv-surface px-3.5 py-2.5">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] text-bv-text"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <h1 className="text-lg font-bold text-bv-text">
          {language === 'te' ? 'సంచారి యాత్ర గురించి' : 'About Sanchari Yatra'}
        </h1>
      </div>

      <div className="mx-auto max-w-lg px-4 pt-4 space-y-4">
        <section className="rounded-[16px] border border-bv-border bg-bv-surface p-5 shadow-sm space-y-3">
          <div className="inline-block rounded-xl border border-bv-border bg-bv-bg px-3.5 py-2.5">
            <BrandLogo language={language} />
          </div>
          <p className="font-telugu text-sm font-bold text-[#B83208]">
            సంచారి యాత్ర · మీ ప్రయాణానికి మా తోడు
          </p>
          <p className="text-[15px] leading-relaxed text-bv-text">
            {language === 'te'
              ? 'సంచారి యాత్ర (మీ ప్రయాణానికి మా తోడు) అనేది ఆంధ్రప్రదేశ్ అంతటా ఉన్న APSRTC బస్సుల అసలు GPS స్థానాలు, రూట్ సమయాలు మరియు వర్గం ఫోటోలను చూపించే స్వతంత్ర ప్రయాణ సహాయక వేదిక.'
              : 'Sanchari Yatra (“Your Travel Companion”) is an independent APSRTC bus tracking and journey planning platform for Andhra Pradesh providing real-time GPS tracking, verified GTFS timetables, and genuine service-category details.'}
          </p>
          <p className="rounded-[12px] border border-[#E9DAC8] bg-[#FCE1D6]/45 p-3 text-xs leading-relaxed text-[#360B19] dark:border-white/10 dark:bg-white/5 dark:text-[#FFF9F0]">
            {language === 'te'
              ? 'గమనిక: సంచారి యాత్ర ఒక స్వతంత్ర వేదిక మాత్రమే; ఇది అధికారిక APSRTC లేదా ప్రభుత్వ అప్లికేషన్ కాదు. ప్రతి లైవ్ బస్సు స్థానానికి Reclaim.city (ODbL v1.0) ద్వారా అందిన నిజమైన GPS డేటా ఆధారం.'
              : 'Disclosure: Sanchari Yatra is an independent passenger platform and is NOT an official APSRTC or government application. Every live bus marker reflects verified GPS telemetry via Reclaim.city (ODbL v1.0).'}
          </p>
          <button
            type="button"
            onClick={onOpenAttribution}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[12px] bg-[#B83208] text-sm font-bold text-white hover:bg-[#962706]"
          >
            <Info className="h-4 w-4" aria-hidden="true" />
            <span>{t(language, 'attributionButton')}</span>
          </button>
        </section>
      </div>
    </div>
  );
}
