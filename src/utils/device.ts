import { useEffect, useState } from 'react';

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let activeSentinel: WakeLockSentinelLike | null = null;
let sharedAudioCtx: AudioContext | null = null;

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/**
 * Unlocks / resumes the shared Web AudioContext inside a synchronous user tap gesture
 * so Android Chrome's autoplay policy never silences subsequent timer chimes or tempo ticks.
 */
export function unlockAudioContext(): void {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    // Silent 1-sample buffer primes iOS/Android hardware audio playback cleanly
    const buf = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
  } catch {
    // Ignore audio context restrictions
  }
}

/**
 * Triggers a very light haptic tick for tempo phase transitions or breath timer endpoints.
 */
export function triggerSubtleHaptic(pattern: number | number[] = 12): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore vibration denial
  }
}

/**
 * Requests Screen Wake Lock so the Pixel 8 Pro display stays awake during rest periods.
 */
export async function requestWakeLock(): Promise<boolean> {
  try {
    if (activeSentinel && !activeSentinel.released) return true;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    };
    if (!nav.wakeLock) return false;
    activeSentinel = await nav.wakeLock.request('screen');
    return true;
  } catch {
    return false;
  }
}

export async function releaseWakeLock(): Promise<void> {
  try {
    if (activeSentinel && !activeSentinel.released) {
      await activeSentinel.release();
    }
  } catch {
    // Ignore release error
  } finally {
    activeSentinel = null;
  }
}

/**
 * Triggers vibration + optional synthesized Web Audio double-chime + optional background
 * system notification when rest timer finishes.
 */
export function triggerRestCompleteFeedback(
  soundEnabled = true,
  notificationsEnabled = false,
  label = 'Rest Timer'
): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([200, 100, 200]);
    }
  } catch {
    // Ignore vibration denial
  }

  if (
    notificationsEnabled &&
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'granted' &&
    typeof document !== 'undefined' &&
    document.visibilityState !== 'visible'
  ) {
    try {
      if ('serviceWorker' in navigator && navigator.serviceWorker.ready) {
        void navigator.serviceWorker.ready.then((reg) =>
          reg.showNotification('Rest Complete — Ready for Next Set', {
            body: `${label} finished. Time to lift!`,
            icon: './icons/icon-192.png',
            tag: 'mesowise-rest-complete',
          })
        );
      } else {
        new Notification('Rest Complete — Ready for Next Set', {
          body: `${label} finished. Time to lift!`,
          icon: './icons/icon-192.png',
          tag: 'mesowise-rest-complete',
        });
      }
    } catch {
      // Ignore notification restrictions
    }
  }

  if (!soundEnabled) return;

  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;

    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.18, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration);
    };

    playTone(587.33, 0, 0.22); // D5
    playTone(880, 0.18, 0.35); // A5
  } catch {
    // Audio playback may be blocked if no prior gesture
  }
}

/**
 * Triggers a subtle 10-second "Get Ready" warning haptic + soft tone before rest ends.
 */
export function triggerRestWarningFeedback(soundEnabled = true): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([80, 60, 80]);
    }
  } catch {
    // Ignore vibration denial
  }
  if (!soundEnabled) return;
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;
    [0, 0.14].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now + offset);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.09, now + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.1);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.11);
    });
  } catch {
    // Ignore audio denial
  }
}

/**
 * Triggers a crisp short haptic pulse when checking off a completed set on Android.
 */
export function triggerSetCompleteHaptic(): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(18);
    }
  } catch {
    // Ignore vibration denial
  }
}

/**
 * Plays a gentle short tick for eccentric tempo pacer phase transitions.
 */
export function playTempoTick(highPitch = false): void {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(highPitch ? 780 : 440, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  } catch {
    // Ignore audio denial
  }
}

/**
 * Captures browser `beforeinstallprompt` event for one-tap PWA install on Android Chrome.
 */
export function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(display-mode: standalone)').matches;
  });

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const promptInstall = async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    setDeferredPrompt(null);
    if (outcome === 'accepted') {
      setIsInstalled(true);
      return true;
    }
    return false;
  };

  return {
    canInstall: deferredPrompt !== null && !isInstalled,
    isInstalled,
    promptInstall,
  };
}

/**
 * Automatically acquires and re-acquires Screen Wake Lock after Android tab/screen resume.
 */
export function useAutoWakeLock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) {
      void releaseWakeLock();
      return;
    }

    void requestWakeLock();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      void releaseWakeLock();
    };
  }, [enabled]);
}

/**
 * Tracks live browser connectivity for offline gym training indicator.
 */
export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}

/**
 * Listens for service worker updates dispatched from main.tsx so users can refresh safely between sets.
 */
export function useSwUpdateAvailable(): {
  updateReady: boolean;
  applyUpdate: () => void;
} {
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    const onUpdate = () => setUpdateReady(true);
    window.addEventListener('mesowise-sw-update', onUpdate);
    return () => window.removeEventListener('mesowise-sw-update', onUpdate);
  }, []);

  const applyUpdate = () => {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      let reloaded = false;
      const doReload = () => {
        if (reloaded) return;
        reloaded = true;
        window.location.reload();
      };
      void navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          if (reg?.waiting) {
            navigator.serviceWorker.addEventListener('controllerchange', doReload, {
              once: true,
            });
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            window.setTimeout(doReload, 600);
          } else {
            doReload();
          }
        })
        .catch(() => doReload());
      return;
    }
    window.location.reload();
  };

  return { updateReady, applyUpdate };
}

/**
 * Requests browser Notification permission inside a user gesture for background rest timer alerts.
 */
export async function requestNotificationPermission(): Promise<boolean> {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    if (Notification.permission === 'granted') return true;
    if (Notification.permission === 'denied') return false;
    const res = await Notification.requestPermission();
    return res === 'granted';
  } catch {
    return false;
  }
}

/**
 * Requests and inspects StorageManager durable persistence (`navigator.storage.persist()`)
 * so Android Chrome protects IndexedDB workout logs from low-disk eviction.
 */
export function usePersistentStorageStatus() {
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [usageKb, setUsageKb] = useState<number | null>(null);

  useEffect(() => {
    let mounted = true;
    const check = async () => {
      try {
        if (typeof navigator === 'undefined' || !navigator.storage) return;
        if (navigator.storage.persisted) {
          const isPersisted = await navigator.storage.persisted();
          if (mounted) setPersisted(isPersisted);
        }
        if (navigator.storage.estimate) {
          const est = await navigator.storage.estimate();
          if (mounted && typeof est.usage === 'number') {
            setUsageKb(Math.max(1, Math.round(est.usage / 1024)));
          }
        }
      } catch {
        // Ignore storage API restrictions
      }
    };
    void check();
    return () => {
      mounted = false;
    };
  }, []);

  const ensurePersisted = async (): Promise<boolean> => {
    try {
      if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
      const ok = await navigator.storage.persist();
      setPersisted(ok);
      return ok;
    } catch {
      return false;
    }
  };

  return { persisted, usageKb, ensurePersisted };
}
