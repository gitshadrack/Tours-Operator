import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface PWAInstallState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
  isIOS: boolean;
  isInIframe: boolean;
  browserHint: 'chromium' | 'safari' | 'firefox' | 'other';
}

const listeners = new Set<() => void>();
let initialized = false;

let state: PWAInstallState = {
  deferredPrompt: null,
  isInstalled: false,
  isIOS: false,
  isInIframe: false,
  browserHint: 'other',
};

function notifyListeners() {
  listeners.forEach((listener) => listener());
}

function detectEnvironment(): Pick<PWAInstallState, 'isInstalled' | 'isIOS' | 'isInIframe' | 'browserHint'> {
  if (typeof window === 'undefined') {
    return { isInstalled: false, isIOS: false, isInIframe: false, browserHint: 'other' };
  }

  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;

  const ua = window.navigator.userAgent.toLowerCase();
  const isIOSDevice =
    /iphone|ipad|ipod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);

  let isInIframe = false;
  try {
    isInIframe = window.self !== window.top;
  } catch {
    isInIframe = true;
  }

  let browserHint: PWAInstallState['browserHint'] = 'other';
  if (/firefox|fxios/.test(ua)) {
    browserHint = 'firefox';
  } else if (/edg\/|chrome|chromium|crios|opr\//.test(ua)) {
    browserHint = 'chromium';
  } else if (/safari/.test(ua)) {
    browserHint = 'safari';
  }

  return {
    isInstalled: isStandalone,
    isIOS: isIOSDevice,
    isInIframe,
    browserHint,
  };
}

/**
 * Registers global `beforeinstallprompt` / `appinstalled` listeners once at app boot
 * so early one-shot install events are never missed during splash screens or view switches.
 */
export function initPWAInstallListener() {
  if (typeof window === 'undefined' || initialized) return;
  initialized = true;

  state = {
    ...state,
    ...detectEnvironment(),
  };

  const handleBeforeInstallPrompt = (e: Event) => {
    e.preventDefault();
    state = {
      ...state,
      deferredPrompt: e as BeforeInstallPromptEvent,
    };
    notifyListeners();
  };

  const handleAppInstalled = () => {
    state = {
      ...state,
      isInstalled: true,
      deferredPrompt: null,
    };
    notifyListeners();
  };

  window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  window.addEventListener('appinstalled', handleAppInstalled);

  const displayModeQuery = window.matchMedia('(display-mode: standalone)');
  const handleDisplayModeChange = (ev: MediaQueryListEvent) => {
    if (ev.matches) {
      state = { ...state, isInstalled: true, deferredPrompt: null };
      notifyListeners();
    }
  };
  if (typeof displayModeQuery.addEventListener === 'function') {
    displayModeQuery.addEventListener('change', handleDisplayModeChange);
  }
}

initPWAInstallListener();

export function usePWAInstall() {
  const [, forceUpdate] = useState(0);

  useEffect(() => {
    initPWAInstallListener();
    const listener = () => forceUpdate((n) => n + 1);
    listeners.add(listener);
    // Sync immediately in case standalone/install state changed before mount
    listener();
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const install = async () => {
    const promptEvent = state.deferredPrompt;
    if (!promptEvent) return false;
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      state = {
        ...state,
        deferredPrompt: null,
        isInstalled: outcome === 'accepted' ? true : state.isInstalled,
      };
      notifyListeners();
      return outcome === 'accepted';
    } catch {
      state = { ...state, deferredPrompt: null };
      notifyListeners();
      return false;
    }
  };

  return {
    isInstallable: Boolean(state.deferredPrompt),
    isInstalled: state.isInstalled,
    isIOS: state.isIOS,
    isInIframe: state.isInIframe,
    browserHint: state.browserHint,
    install,
  };
}
