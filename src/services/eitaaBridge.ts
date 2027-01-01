export interface EitaaWebAppApi {
  initData?: string;
  initDataUnsafe?: { user?: { id?: number; first_name?: string; language_code?: string } };
  version?: string;
  platform?: string;
  colorScheme?: 'light' | 'dark';
  ready?: () => void;
  expand?: () => void;
  close?: () => void;
  disableVerticalSwipes?: () => void;
  enableClosingConfirmation?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  openLink?: (url: string) => void;
  BackButton?: {
    show?: () => void;
    hide?: () => void;
    onClick?: (cb: () => void) => void;
    offClick?: (cb: () => void) => void;
  };
}

declare global {
  interface Window {
    Eitaa?: { WebApp?: EitaaWebAppApi };
  }
}

const EITAA_SDK_URL = 'https://developer.eitaa.com/eitaa-web-app.js';
const EITAA_SESSION_FLAG = 'vc_eitaa_mode';

let sdkPromise: Promise<EitaaWebAppApi | null> | null = null;
let authSent = false;
let backClickHandler: (() => void) | null = null;
let activeBackCallback: (() => void) | null = null;

/**
 * Returns true when running as the dedicated Eitaa Mini-App build (`VITE_PLATFORM=eitaa`)
 * OR when opened via `/?eitaa=1` (latched in sessionStorage for reload stability).
 * Always returns false for normal Web, Android, iOS, and Desktop VoidCat users.
 */
export function isEitaaMode(): boolean {
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_PLATFORM === 'eitaa') {
    return true;
  }
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('eitaa') === '0') {
      window.sessionStorage.removeItem(EITAA_SESSION_FLAG);
      return false;
    }
    if (params.get('eitaa') === '1') {
      window.sessionStorage.setItem(EITAA_SESSION_FLAG, '1');
      return true;
    }
    if (window.sessionStorage.getItem(EITAA_SESSION_FLAG) === '1') return true;
  } catch {
    // ignore storage errors
  }
  return Boolean(window.Eitaa?.WebApp?.initData);
}

export function getEitaaWebApp(): EitaaWebAppApi | null {
  if (typeof window === 'undefined') return null;
  return window.Eitaa?.WebApp ?? null;
}

/**
 * Loads Eitaa's official JS SDK strictly from Eitaa's domain (never bundled locally).
 * Only called when `isEitaaMode()` is true, keeping main VoidCat 100% free of external scripts.
 */
export function ensureEitaaSdkLoaded(): Promise<EitaaWebAppApi | null> {
  if (!isEitaaMode() || typeof document === 'undefined') return Promise.resolve(null);
  const existing = getEitaaWebApp();
  if (existing) return Promise.resolve(existing);
  if (sdkPromise) return sdkPromise;

  sdkPromise = new Promise((resolve) => {
    const already = document.querySelector(`script[src="${EITAA_SDK_URL}"]`) as HTMLScriptElement | null;
    if (already) {
      already.addEventListener('load', () => resolve(getEitaaWebApp()), { once: true });
      already.addEventListener('error', () => resolve(null), { once: true });
      setTimeout(() => resolve(getEitaaWebApp()), 4_000);
      return;
    }
    const script = document.createElement('script');
    script.src = EITAA_SDK_URL;
    script.async = true;
    script.onload = () => resolve(getEitaaWebApp());
    script.onerror = () => resolve(null);
    document.head.prepend(script);
    setTimeout(() => resolve(getEitaaWebApp()), 5_000);
  });
  return sdkPromise;
}

export async function initEitaaWebApp(): Promise<void> {
  const wa = await ensureEitaaSdkLoaded();
  if (!wa) return;
  try {
    wa.ready?.();
    wa.expand?.();
    wa.disableVerticalSwipes?.();
  } catch {
    // safe no-op outside Eitaa client
  }
}

export function syncEitaaTheme(isDark: boolean): void {
  if (!isEitaaMode()) return;
  const wa = getEitaaWebApp();
  if (!wa) return;
  const color = isDark ? '#0D0C0B' : '#DFD5C0';
  try {
    wa.setHeaderColor?.(color);
    wa.setBackgroundColor?.(color);
  } catch {
    // ignore unsupported client versions
  }
}

export function syncEitaaBackButton(show: boolean, onBack: () => void): void {
  if (!isEitaaMode()) return;
  const wa = getEitaaWebApp();
  const bb = wa?.BackButton;
  if (!bb) return;
  activeBackCallback = onBack;
  if (!backClickHandler) {
    backClickHandler = () => {
      activeBackCallback?.();
    };
    try {
      bb.onClick?.(backClickHandler);
    } catch {
      // ignore
    }
  }
  try {
    if (show) {
      bb.show?.();
    } else {
      bb.hide?.();
    }
  } catch {
    // ignore
  }
}

/**
 * Sends raw signed `initData` strictly to our Worker (`/api/eitaa/auth`) for HMAC-SHA256 verification
 * and one-time welcome message delivery (never trusts `initDataUnsafe` on the client).
 */
export async function authenticateEitaaAndWelcome(): Promise<void> {
  if (!isEitaaMode() || authSent) return;
  const wa = await ensureEitaaSdkLoaded();
  const initData = wa?.initData?.trim() || '';
  if (!initData) return;
  authSent = true;
  try {
    await fetch('/api/eitaa/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData }),
    });
  } catch {
    // Non-blocking: offline mode and UI remain completely usable
    authSent = false;
  }
}

export function openExternalInEitaa(url: string): boolean {
  if (!isEitaaMode()) return false;
  const wa = getEitaaWebApp();
  if (wa?.openLink) {
    try {
      wa.openLink(url);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
