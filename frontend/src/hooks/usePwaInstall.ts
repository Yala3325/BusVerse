import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

export function isStandaloneInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  const mqStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone =
    typeof (window.navigator as { standalone?: boolean }).standalone === 'boolean' &&
    Boolean((window.navigator as { standalone?: boolean }).standalone);
  return mqStandalone || iosStandalone;
}

export function isIosSafariBrowser(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/i.test(ua) || (ua.includes('Mac') && 'ontouchend' in document);
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
  return isIos && isSafari;
}

export interface PwaInstallState {
  isInstalled: boolean;
  canPromptNative: boolean;
  showIosOption: boolean;
  showInstallOption: boolean;
  iosSheetOpen: boolean;
  openIosSheet: () => void;
  closeIosSheet: () => void;
  triggerInstall: () => Promise<void>;
}

/**
 * Manages Chromium/Android `beforeinstallprompt`, Safari iOS Add-to-Home-Screen instructional
 * sheet, and standalone detection cleanly without interrupting unsupported browsers.
 */
export function usePwaInstall(): PwaInstallState {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isStandaloneInstalled());
  const [isIosSafari] = useState<boolean>(() => isIosSafariBrowser());
  const [iosSheetOpen, setIosSheetOpen] = useState(false);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setIosSheetOpen(false);
    };
    const mq =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null;
    const onDisplayModeChange = (ev: MediaQueryListEvent) => {
      if (ev.matches) {
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    mq?.addEventListener?.('change', onDisplayModeChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
      mq?.removeEventListener?.('change', onDisplayModeChange);
    };
  }, []);

  const triggerInstall = useCallback(async () => {
    if (isInstalled) return;
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setIsInstalled(true);
        }
      } catch {
        // Ignore prompt failure cleanly.
      } finally {
        setDeferredPrompt(null);
      }
      return;
    }
    if (isIosSafari) {
      setIosSheetOpen(true);
    }
  }, [isInstalled, deferredPrompt, isIosSafari]);

  const canPromptNative = !isInstalled && deferredPrompt !== null;
  const showIosOption = !isInstalled && !canPromptNative && isIosSafari;

  return {
    isInstalled,
    canPromptNative,
    showIosOption,
    showInstallOption: canPromptNative || showIosOption,
    iosSheetOpen,
    openIosSheet: () => setIosSheetOpen(true),
    closeIosSheet: () => setIosSheetOpen(false),
    triggerInstall,
  };
}
