import { useEffect, useRef, useState } from 'react';
import { SanchariYatraLogo, SanchariYatraMark } from '@/components/SanchariYatraLogo';
import { ensureStopsIndexLoaded } from '@/utils/stopAutocomplete';
import './SplashScreen.css';

export const SPLASH_SESSION_KEY = 'sanchari_yatra_splash_seen';

const EXIT_START_MS = 1550;
const COMPLETE_MS = 1950;
const REDUCED_EXIT_MS = 550;
const REDUCED_COMPLETE_MS = 720;
const FAILSAFE_DISMISS_MS = 2850;

export function shouldShowEntrySplash(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(SPLASH_SESSION_KEY) !== '1';
  } catch {
    return false;
  }
}

export function markEntrySplashSeen(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SPLASH_SESSION_KEY, '1');
  } catch {
    // Ignore storage restriction cleanly.
  }
}

interface SplashScreenProps {
  onComplete: () => void;
}

/**
 * Official Sanchari Yatra Entry Splash Screen:
 * - Preserves exact warm cream (#FFF8EE), terracotta S-road + navy bus, Sanchari Yatra wordmark,
 *   Your Travel Companion tagline, terracotta progress bar, Powered by G³ Solutions, and Andhra countryside artwork.
 * - Preloads the lightweight location autocomplete index in parallel without waiting for GPS or map tiles.
 * - Guaranteed dismissal <= 2.85s (fail-safe < 3s) and clean scroll restoration.
 */
export function SplashScreen({ onComplete }: SplashScreenProps) {
  const [exiting, setExiting] = useState(false);
  const [emblemMissing, setEmblemMissing] = useState(false);
  const [wordmarkMissing, setWordmarkMissing] = useState(false);
  const [g3Src, setG3Src] = useState('/branding/g3-solutions-logo.webp');
  const [g3Missing, setG3Missing] = useState(false);
  const [countrysideMissing, setCountrysideMissing] = useState(false);
  const completedRef = useRef(false);

  useEffect(() => {
    // Lock background scrolling cleanly while splash overlay is visible.
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    // Mark session seen once the entrance sequence begins so F5/back-nav/deep links never loop.
    markEntrySplashSeen();

    // Warm essential static stop autocomplete index in parallel without blocking splash dismissal.
    void ensureStopsIndexLoaded().catch(() => []);

    const finish = () => {
      if (completedRef.current) return;
      completedRef.current = true;
      onComplete();
    };

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const exitDelay = prefersReduced ? REDUCED_EXIT_MS : EXIT_START_MS;
    const doneDelay = prefersReduced ? REDUCED_COMPLETE_MS : COMPLETE_MS;

    const exitTimer = window.setTimeout(() => {
      setExiting(true);
    }, exitDelay);

    const completeTimer = window.setTimeout(finish, doneDelay);

    // Hard fail-safe: guarantee dismissal under 3s regardless of slow network or stalled assets.
    const failSafeTimer = window.setTimeout(() => {
      setExiting(true);
      finish();
    }, FAILSAFE_DISMISS_MS);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(completeTimer);
      window.clearTimeout(failSafeTimer);
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [onComplete]);

  return (
    <div
      className={`sy-splash${exiting ? ' sy-splash--exiting' : ''}`}
      data-testid="sanchari-splash-screen"
      role="status"
      aria-label="Sanchari Yatra — Your Travel Companion"
    >
      {/* Main Centered Brand Stack */}
      <div className="sy-splash__center">
        {/* 300-700ms: S-shaped terracotta road + Navy APSRTC bus */}
        <div className="sy-splash__emblem-wrap">
          {!emblemMissing ? (
            <img
              src="/branding/sanchari-yatra-splash-emblem.webp"
              alt="Sanchari Yatra S-road and bus illustration"
              width={375}
              height={376}
              decoding="sync"
              onError={() => setEmblemMissing(true)}
              className="sy-splash__emblem-img"
            />
          ) : (
            <SanchariYatraMark size={136} />
          )}
        </div>

        {/* 700-1000ms: Sanchari Yatra wordmark + Your Travel Companion */}
        <div className="sy-splash__wordmark-wrap">
          {!wordmarkMissing ? (
            <img
              src="/branding/sanchari-yatra-splash-wordmark.webp"
              alt="Sanchari Yatra — Your Travel Companion"
              width={755}
              height={183}
              decoding="sync"
              onError={() => setWordmarkMissing(true)}
              className="sy-splash__wordmark-img"
            />
          ) : (
            <SanchariYatraLogo variant="full" />
          )}
        </div>

        {/* 1000-1500ms: Introductory terracotta progress bar */}
        <div className="sy-splash__progress-wrap" aria-hidden="true">
          <div className="sy-splash__progress-fill" />
        </div>

        {/* 1000-1500ms: Powered by G³ Solutions */}
        <div className="sy-splash__g3-wrap">
          {!g3Missing ? (
            <img
              src={g3Src}
              alt="Powered by G³ Solutions"
              width={165}
              height={182}
              decoding="sync"
              onError={() => {
                if (g3Src.endsWith('.webp')) {
                  setG3Src('/branding/g3-solutions-logo.png');
                } else {
                  setG3Missing(true);
                }
              }}
              className="sy-splash__g3-img"
            />
          ) : (
            <div className="sy-splash__g3-fallback">
              <span>Powered by</span>
              <span className="text-sm font-black tracking-wide text-[#0F7B47]">G³ SOLUTIONS</span>
            </div>
          )}
        </div>
      </div>

      {/* 0-300ms: Andhra Pradesh countryside illustration across bottom */}
      {!countrysideMissing && (
        <div className="sy-splash__countryside-wrap">
          <img
            src="/branding/sanchari-yatra-splash-countryside.webp"
            alt="Andhra Pradesh countryside, coconut palms, temple, mountains and highway"
            width={863}
            height={558}
            decoding="sync"
            onError={() => setCountrysideMissing(true)}
            className="sy-splash__countryside-img"
          />
        </div>
      )}
    </div>
  );
}
