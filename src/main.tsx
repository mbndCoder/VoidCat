import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { isEitaaMode } from './services/eitaaBridge';
import './index.css';

const AUTO_RELOAD_KEY = 'vc_auto_reload_ts';
const AUTO_RELOAD_COUNT_KEY = 'vc_auto_reload_count';
const AUTO_RELOAD_WINDOW_MS = 60_000;
const AUTO_RELOAD_MAX_ATTEMPTS = 2;

function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /dynamically imported module|loading chunk|importing a module script failed|failed to fetch.*chunk/i.test(msg);
}

function tryAutoReload(clearSwUpdates = false): boolean {
  try {
    const now = Date.now();
    const last = Number(window.sessionStorage.getItem(AUTO_RELOAD_KEY) || '0');
    const prevCount = Number(window.sessionStorage.getItem(AUTO_RELOAD_COUNT_KEY) || '0');
    const withinWindow = Number.isFinite(last) && now - last < AUTO_RELOAD_WINDOW_MS;
    const count = withinWindow && Number.isFinite(prevCount) ? prevCount : 0;
    if (count >= AUTO_RELOAD_MAX_ATTEMPTS) return false;
    window.sessionStorage.setItem(AUTO_RELOAD_KEY, String(now));
    window.sessionStorage.setItem(AUTO_RELOAD_COUNT_KEY, String(count + 1));

    const doReload = () => window.location.reload();
    if (clearSwUpdates && 'serviceWorker' in navigator) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.update().catch(() => {}))))
        .finally(doReload);
    } else {
      doReload();
    }
    return true;
  } catch {
    return false;
  }
}

if (typeof window !== 'undefined') {
  // Automatically refresh if a freshly deployed build replaced a lazy-loaded chunk.
  window.addEventListener('vite:preloadError', (ev) => {
    ev.preventDefault();
    tryAutoReload(true);
  });
  // Some browsers/WebViews reject dynamic import() without emitting vite:preloadError.
  window.addEventListener('unhandledrejection', (ev) => {
    if (isChunkLoadError(ev.reason)) {
      ev.preventDefault();
      tryAutoReload(true);
    }
  });
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.PROD && !isEitaaMode()) {
    registerSW({
      immediate: true,
      // Activate new Service Workers seamlessly for next open/refresh without forcing a mid-session reload.
      onNeedReload() {},
      onRegisteredSW(_swUrl, reg) {
        if (!reg) return;
        void reg.update().catch(() => {});
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            void reg.update().catch(() => {});
          }
        });
      },
    });
  } else if (!import.meta.env.PROD) {
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
  }
}

createRoot(document.getElementById('root')!).render(<App />);
