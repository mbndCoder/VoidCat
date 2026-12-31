import { Capacitor } from '@capacitor/core';
import { ForegroundService } from '@capawesome-team/capacitor-android-foreground-service';
import type { PlatformBridge } from '../types/voidcat';
import { playVoidSoundCue } from './soundEffects';

const FOREGROUND_NOTIF_ID = 7801;
let foregroundServiceRunning = false;
let fgsChannelReady = false;
let fgTickerHandle: ReturnType<typeof setInterval> | null = null;
let fgPermChecked = false;

function formatClockMMSS(totalMs: number): string {
  const safe = Math.max(0, Math.floor(totalMs / 1000));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

async function ensureAndroidNotifPermissionForFgs(): Promise<void> {
  if (fgPermChecked || typeof window === 'undefined') return;
  fgPermChecked = true;
  try {
    const capNotif = getCapacitorLocalNotifications();
    if (!capNotif) return;
    const perm = await capNotif.checkPermissions?.();
    if (perm?.display !== 'granted') {
      await capNotif.requestPermissions?.();
    }
  } catch {
    // ignore
  }
}

export async function startOrUpdateForegroundTimer(title: string, body: string): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
    await ensureAndroidNotifPermissionForFgs();
    if (!fgsChannelReady) {
      await ForegroundService.createNotificationChannel({
        id: 'voidcat_active_session',
        name: 'VoidCat Active Timer',
        description: 'Keeps active focus and break timers alive in the background',
        importance: 2,
      }).catch(() => undefined);
      fgsChannelReady = true;
    }

    if (!foregroundServiceRunning) {
      await ForegroundService.startForegroundService({
        id: FOREGROUND_NOTIF_ID,
        title,
        body,
        smallIcon: 'ic_stat_voidcat',
        silent: true,
        notificationChannelId: 'voidcat_active_session',
      });
      foregroundServiceRunning = true;
    } else {
      await ForegroundService.updateForegroundService({
        id: FOREGROUND_NOTIF_ID,
        title,
        body,
        smallIcon: 'ic_stat_voidcat',
        silent: true,
        notificationChannelId: 'voidcat_active_session',
      });
    }
  } catch {
    // non-Android or missing notification permission — fail quietly without breaking timer
  }
}

export interface LiveForegroundTimerParams {
  mode: 'work_asc' | 'work_pomo' | 'rest';
  title: string;
  label: string;
  /** For work_asc: base accumulated ms before current startAtMs; for work_pomo/rest: target end timestamp ms */
  anchorMs: number;
  baseAccumulatedMs?: number;
}

/**
 * Starts a persistent Android ForegroundService notification whose body updates with
 * exact wall-clock MM:SS every second (silent/onlyAlertOnce so it never buzzes).
 * Never stopped when the app moves to background — only on explicit pause, stop, or sleep.
 */
export async function startLiveForegroundTimer(params: LiveForegroundTimerParams): Promise<void> {
  if (fgTickerHandle) {
    clearInterval(fgTickerHandle);
    fgTickerHandle = null;
  }
  if (typeof window === 'undefined') return;

  // Prefer native Android chronometer ForegroundService (VoidCatTimer):
  // SystemUI renders a true live-ticking MM:SS clock in honey-amber (#E59A46)
  // even when Android freezes or throttles the WebView JS thread.
  const nativeTimer = (
    window as unknown as {
      VoidCatTimer?: {
        start?: (title: string, label: string, anchorMs: number, isCountdown: boolean) => void;
        stop?: () => void;
      };
    }
  ).VoidCatTimer;
  if (nativeTimer?.start) {
    try {
      const isCountdown = params.mode !== 'work_asc';
      const anchorMs = isCountdown
        ? params.anchorMs
        : Math.max(0, params.anchorMs - (params.baseAccumulatedMs ?? 0));
      nativeTimer.start(params.title, params.label, anchorMs, isCountdown);
      foregroundServiceRunning = true;
      return;
    } catch {
      // fall through to plugin fallback
    }
  }

  const renderBody = () => {
    const now = Date.now();
    let displayMs = 0;
    if (params.mode === 'work_asc') {
      displayMs = Math.max(0, (params.baseAccumulatedMs ?? 0) + (now - params.anchorMs));
    } else {
      displayMs = Math.max(0, params.anchorMs - now);
    }
    return `${formatClockMMSS(displayMs)} · ${params.label}`;
  };
  await startOrUpdateForegroundTimer(params.title, renderBody());
  try {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
  } catch {
    return;
  }
  fgTickerHandle = setInterval(() => {
    void startOrUpdateForegroundTimer(params.title, renderBody());
  }, 1000);
}

export async function stopForegroundTimer(): Promise<void> {
  if (fgTickerHandle) {
    clearInterval(fgTickerHandle);
    fgTickerHandle = null;
  }
  if (typeof window === 'undefined') return;
  const nativeTimer = (
    window as unknown as {
      VoidCatTimer?: {
        stop?: () => void;
      };
    }
  ).VoidCatTimer;
  if (nativeTimer?.stop) {
    try {
      nativeTimer.stop();
    } catch {
      // ignore
    }
  }
  if (!foregroundServiceRunning) return;
  foregroundServiceRunning = false;
  try {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
    await ForegroundService.stopForegroundService();
  } catch {
    // ignore
  }
}

/**
 * True sticky-immersive fullscreen helper for Stealth / Calm focus mode:
 * - On native Android, invokes VoidCatFullscreen.setFullscreen() injected into MainActivity
 *   to hide BOTH the status bar and bottom navigation bar (like a video player).
 * - On web/PWA/desktop browsers, falls back to standard Fullscreen API cleanly.
 */
export async function setImmersiveFullscreen(enabled: boolean): Promise<void> {
  if (typeof window === 'undefined') return;
  const nativeFs = (
    window as unknown as {
      VoidCatFullscreen?: { setFullscreen?: (flag: boolean) => void };
    }
  ).VoidCatFullscreen;
  if (nativeFs?.setFullscreen) {
    try {
      nativeFs.setFullscreen(enabled);
      return;
    } catch {
      // fall through
    }
  }
  try {
    if (enabled) {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined);
      }
    } else if (document.fullscreenElement && document.exitFullscreen) {
      await document.exitFullscreen().catch(() => undefined);
    }
  } catch {
    // ignore unsupported fullscreen API
  }
}

const STANDBY_STORAGE_KEY = 'voidcat_standby_ping_schedule_v1';
const TASK_REMINDERS_STORAGE_KEY = 'voidcat_task_reminders_v1';
const NOTIF_DEDUP_STORAGE_KEY = 'voidcat_notif_dedup_v1';
const MAX_TIMEOUT_CHUNK_MS = 6 * 60 * 60 * 1000; // Re-arm in safe 6h chunks so multi-day schedules never overflow 32-bit timer

let standbyTimerHandle: ReturnType<typeof setTimeout> | null = null;
let standbyListenersAttached = false;
const taskReminderHandles = new Map<string, ReturnType<typeof setTimeout>>();
const timedNotificationHandles = new Map<string, ReturnType<typeof setTimeout>>();

function claimNotificationDispatch(dedupKey: string): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const now = Date.now();
    const raw = window.localStorage.getItem(NOTIF_DEDUP_STORAGE_KEY);
    const map: Record<string, number> = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    const pruned: Record<string, number> = {};
    for (const [k, ts] of Object.entries(map)) {
      if (typeof ts === 'number' && now - ts < 10 * 60 * 1000) {
        pruned[k] = ts;
      }
    }
    if (pruned[dedupKey] && now - pruned[dedupKey] < 30_000) {
      return false;
    }
    pruned[dedupKey] = now;
    window.localStorage.setItem(NOTIF_DEDUP_STORAGE_KEY, JSON.stringify(pruned));
  } catch {
    // ignore storage errors
  }
  return true;
}

export interface InAppNotificationPayload {
  title: string;
  body: string;
  tag: string;
}

type InAppNotificationListener = (payload: InAppNotificationPayload) => void;
const inAppListeners = new Set<InAppNotificationListener>();

export function subscribeInAppNotifications(listener: InAppNotificationListener): () => void {
  inAppListeners.add(listener);
  return () => {
    inAppListeners.delete(listener);
  };
}

function emitInAppNotification(payload: InAppNotificationPayload): void {
  inAppListeners.forEach((fn) => {
    try {
      fn(payload);
    } catch {
      // ignore listener error
    }
  });
}

interface StoredStandbySchedule {
  triggerAtMs: number;
  message: string;
}

export function isTauriDesktop(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown };
  return Boolean(w.__TAURI__ || w.__TAURI_INTERNALS__);
}

type CapacitorLocalNotificationsPlugin = {
  checkPermissions?: () => Promise<{ display?: string }>;
  requestPermissions?: () => Promise<{ display?: string }>;
  createChannel?: (opts: unknown) => Promise<void>;
  schedule: (opts: unknown) => Promise<void>;
  cancel?: (opts: unknown) => Promise<void>;
};

let androidNotifChannelReady = false;

function getCapacitorLocalNotifications(): CapacitorLocalNotificationsPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (
    window as unknown as {
      Capacitor?: { Plugins?: { LocalNotifications?: CapacitorLocalNotificationsPlugin } };
    }
  ).Capacitor;
  return cap?.Plugins?.LocalNotifications ?? null;
}

async function ensureAndroidNotificationChannel(
  plugin: CapacitorLocalNotificationsPlugin
): Promise<void> {
  if (androidNotifChannelReady || !plugin.createChannel) return;
  try {
    await plugin.createChannel({
      id: 'voidcat_reminders_v2',
      name: 'VoidCat Reminders',
      description: 'Break-end, timer, and scheduled task reminders',
      importance: 4,
      visibility: 1,
      vibration: false,
    });
    await plugin.createChannel({
      id: 'voidcat_soft_nudges',
      name: 'VoidCat Quiet Nudges',
      description: 'Silent background task overrun notices',
      importance: 2,
      visibility: 1,
      vibration: false,
    });
    androidNotifChannelReady = true;
  } catch {
    // non-Android or older plugin ignores channel creation
  }
}

const PBKDF2_ITERATIONS = 120_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function legacyHashPasscode(pin: string): Promise<string> {
  const normalized = `voidcat-v1:${pin.trim()}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(normalized);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return bytesToHex(new Uint8Array(digest));
  }
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a_${(hash >>> 0).toString(16)}`;
}

async function derivePbkdf2Hex(
  pin: string,
  salt: Uint8Array,
  iterations: number
): Promise<string> {
  const keyMat = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin.trim()),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    keyMat,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

export async function hashPasscode(pin: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.getRandomValues === 'function') {
    const salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    const derivedHex = await derivePbkdf2Hex(pin, salt, PBKDF2_ITERATIONS);
    return `pbkdf2_v2:${PBKDF2_ITERATIONS}:${bytesToHex(salt)}:${derivedHex}`;
  }
  return legacyHashPasscode(pin);
}

export async function verifyPasscode(
  pin: string,
  storedHash: string | null | undefined
): Promise<{ ok: boolean; needsUpgrade: boolean }> {
  if (!storedHash) return { ok: false, needsUpgrade: false };
  const canUpgrade =
    typeof crypto !== 'undefined' &&
    Boolean(crypto.subtle) &&
    typeof crypto.getRandomValues === 'function';

  if (storedHash.startsWith('pbkdf2_v2:')) {
    if (!canUpgrade) return { ok: false, needsUpgrade: false };
    const parts = storedHash.split(':');
    if (parts.length !== 4) return { ok: false, needsUpgrade: false };
    const iterations = Number.parseInt(parts[1], 10);
    const salt = hexToBytes(parts[2]);
    const expectedHex = parts[3];
    if (!Number.isFinite(iterations) || iterations < 10_000 || iterations > 1_000_000 || !salt || !expectedHex) {
      return { ok: false, needsUpgrade: false };
    }
    const derivedHex = await derivePbkdf2Hex(pin, salt, iterations);
    return {
      ok: constantTimeEqual(derivedHex, expectedHex.toLowerCase()),
      needsUpgrade: false,
    };
  }

  if (storedHash.startsWith('fnv1a_')) {
    const normalized = `voidcat-v1:${pin.trim()}`;
    let hash = 2166136261;
    for (let i = 0; i < normalized.length; i++) {
      hash ^= normalized.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const candidate = `fnv1a_${(hash >>> 0).toString(16)}`;
    return { ok: constantTimeEqual(candidate, storedHash), needsUpgrade: canUpgrade };
  }

  const legacySha = await legacyHashPasscode(pin);
  return {
    ok: constantTimeEqual(legacySha, storedHash.toLowerCase()),
    needsUpgrade: canUpgrade,
  };
}

export type VoidNotificationPermissionState =
  | NotificationPermission
  | 'unsupported'
  | 'iframe_blocked';

let swRegPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return Promise.resolve(null);
  }
  if (!('serviceWorker' in navigator)) return Promise.resolve(null);
  if (!swRegPromise) {
    swRegPromise = (async (): Promise<ServiceWorkerRegistration | null> => {
      try {
        const existing =
          (await navigator.serviceWorker.getRegistration('/')) ??
          (await navigator.serviceWorker.getRegistration());
        if (existing) return existing;

        const isProdEnv = Boolean(
          (import.meta as { env?: { PROD?: boolean } }).env?.PROD
        );
        if (isProdEnv) {
          // Production PWA registers /sw.js at root (with importScripts('/sw-notify.js'));
          // never register a second worker at scope '/' that would steal control and cause reloads.
          const readyOrNull = await Promise.race([
            navigator.serviceWorker.ready.catch(() => null),
            new Promise<null>((res) => setTimeout(() => res(null), 1500)),
          ]);
          return (
            readyOrNull ??
            (await navigator.serviceWorker.getRegistration().catch(() => undefined)) ??
            null
          );
        }

        // Dev fallback: isolate notification worker sub-scope so it never collides with root registration.
        return await navigator.serviceWorker.register('/sw-notify.js', {
          scope: '/__voidcat_notify_sw/',
        });
      } catch {
        return navigator.serviceWorker
          .getRegistration()
          .then((r) => r ?? null)
          .catch(() => null);
      }
    })().then((reg) => {
      if (!reg) {
        swRegPromise = null;
      }
      return reg;
    });
  }
  return swRegPromise;
}

export function isEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function getCurrentNotificationPermission(): VoidNotificationPermissionState {
  if (typeof window === 'undefined') return 'unsupported';
  if (getCapacitorLocalNotifications()) {
    return 'Notification' in window ? Notification.permission : 'default';
  }
  if (!('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

/**
 * MUST be called directly inside a user click/change handler BEFORE any async DB await,
 * so mobile and desktop browsers preserve transient user activation and show the native
 * OS/browser permission prompt.
 */
function getTauriNotifInvoker():
  | (<T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>)
  | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    __TAURI__?: {
      core?: { invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T> };
    };
    __TAURI_INTERNALS__?: {
      invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    };
  };
  return w.__TAURI__?.core?.invoke ?? w.__TAURI_INTERNALS__?.invoke ?? null;
}

export async function getEffectiveNotificationPermission(): Promise<VoidNotificationPermissionState> {
  if (typeof window === 'undefined') return 'unsupported';

  const capNotif = getCapacitorLocalNotifications();
  if (capNotif) {
    try {
      const perm = await capNotif.checkPermissions?.();
      if (perm?.display === 'granted') return 'granted';
      if (perm?.display === 'denied') return 'denied';
      if (perm?.display) return 'default';
    } catch {
      // fall through
    }
  }

  const tauriInvoke = getTauriNotifInvoker();
  if (tauriInvoke && isTauriDesktop()) {
    try {
      const granted = await tauriInvoke<boolean | null>('plugin:notification|is_permission_granted');
      if (granted === true) return 'granted';
      if (granted === false) return 'denied';
      return 'default';
    } catch {
      // fall through to Web Notification API
    }
  }

  return getCurrentNotificationPermission();
}

export async function requestNotificationPermissionIfNeeded(): Promise<VoidNotificationPermissionState> {
  if (typeof window === 'undefined') return 'unsupported';

  // Prefer native Capacitor LocalNotifications permission prompt on Android/iOS
  const capNotif = getCapacitorLocalNotifications();
  if (capNotif) {
    try {
      await ensureAndroidNotificationChannel(capNotif);
      const perm = await capNotif.requestPermissions?.();
      if (perm?.display === 'granted') return 'granted';
      if (perm?.display === 'denied') return 'denied';
      if (perm?.display) return 'default';
    } catch {
      // fall through to Web Notification API
    }
  }

  // Prefer native Tauri notification plugin on Linux/Windows/macOS desktop
  const tauriInvoke = getTauriNotifInvoker();
  if (tauriInvoke && isTauriDesktop()) {
    try {
      const granted = await tauriInvoke<boolean | null>('plugin:notification|is_permission_granted');
      if (granted === true) return 'granted';
      const perm = await tauriInvoke<string>('plugin:notification|request_permission');
      if (perm === 'granted') return 'granted';
      if (perm === 'denied') return 'denied';
      return 'default';
    } catch {
      // fall through to Web Notification API
    }
  }

  if (!('Notification' in window)) {
    return 'unsupported';
  }

  // Kick off service worker registration in parallel (does not block permission prompt)
  void registerNotificationServiceWorker();

  if (Notification.permission === 'granted' || Notification.permission === 'denied') {
    return Notification.permission;
  }

  try {
    // Support both Promise-based and legacy callback-based Notification.requestPermission
    const result = await new Promise<NotificationPermission>((resolve) => {
      let settled = false;
      const done = (p: NotificationPermission) => {
        if (!settled) {
          settled = true;
          resolve(p);
        }
      };
      const maybePromise = Notification.requestPermission((cbPerm) => done(cbPerm));
      if (maybePromise && typeof (maybePromise as Promise<NotificationPermission>).then === 'function') {
        (maybePromise as Promise<NotificationPermission>).then(done).catch(() => done('denied'));
      }
      // Safety timeout if browser silently suppresses prompt inside a cross-origin iframe
      setTimeout(() => done(Notification.permission), 3500);
    });

    if (result === 'default' && isEmbeddedIframe()) {
      return 'iframe_blocked';
    }
    return result;
  } catch {
    return isEmbeddedIframe() ? 'iframe_blocked' : 'denied';
  }
}

export const requestNotificationPermissionSafe = requestNotificationPermissionIfNeeded;

async function dispatchGentleNotification(
  title: string,
  body: string,
  tag: string,
  opts?: { skipInAppChime?: boolean; silentOsOnly?: boolean; allowPermissionPrompt?: boolean }
): Promise<boolean> {
  // Always notify any mounted in-app toast listener unless caller explicitly wants background OS-only silent ping
  if (!opts?.silentOsOnly) {
    emitInAppNotification({ title, body, tag });
  }

  if (typeof window === 'undefined') return false;

  const isForegroundVisible =
    typeof document !== 'undefined' && document.visibilityState === 'visible';
  let osDelivered = false;

  // Prefer native Capacitor LocalNotifications immediate dispatch when wrapped natively.
  // Omit `schedule` so Android posts instantaneously via NotificationManager.notify()
  // instead of being delayed by AlarmManager exact-alarm batching.
  const capNotif = getCapacitorLocalNotifications();
  if (capNotif) {
    try {
      await ensureAndroidNotificationChannel(capNotif);
      const perm = await capNotif.checkPermissions?.();
      const finalPerm =
        perm?.display === 'granted' || !opts?.allowPermissionPrompt
          ? perm
          : await capNotif.requestPermissions?.();
      if (finalPerm?.display === 'granted') {
        await capNotif.schedule({
          notifications: [
            {
              id:
                tag === 'voidcat-standby-ping'
                  ? 7701
                  : tag === 'voidcat-test-notification'
                    ? 7709
                    : tag === 'voidcat-task-overrun'
                      ? 7705
                      : 7702,
              title,
              body,
              channelId: opts?.silentOsOnly ? 'voidcat_soft_nudges' : 'voidcat_reminders_v2',
              smallIcon: 'ic_stat_voidcat',
              largeIcon: 'vc_notif_large',
              iconColor: '#24272D',
            },
          ],
        });
        osDelivered = true;
      }
    } catch {
      // fall through to Web Notification API
    }
  }

  // Native Tauri desktop notification plugin (Linux notify-rust, Windows toast, macOS UserNotifications)
  if (!osDelivered && isTauriDesktop()) {
    const tauriInvoke = getTauriNotifInvoker();
    if (tauriInvoke) {
      try {
        let granted = await tauriInvoke<boolean | null>('plugin:notification|is_permission_granted');
        if (granted !== true && opts?.allowPermissionPrompt) {
          const perm = await tauriInvoke<string>('plugin:notification|request_permission');
          granted = perm === 'granted';
        }
        if (granted === true) {
          await tauriInvoke('plugin:notification|notify', {
            options: { title, body },
          });
          osDelivered = true;
        }
      } catch {
        // fall through to Web Notification API
      }
    }
  }

  if (!osDelivered && 'Notification' in window && Notification.permission === 'granted') {
    const isMobileWeb =
      typeof navigator !== 'undefined' && /android|iphone|ipad|ipod/i.test(navigator.userAgent);
    const notifTag =
      tag === 'voidcat-test-notification' ? `${tag}-${Date.now()}` : tag;
    const notifOptions: NotificationOptions = {
      body,
      tag: notifTag,
      ...(opts?.silentOsOnly ? { silent: true } : {}),
      icon: '/cat/voidcat_icon_192.png',
      badge: '/cat/voidcat_icon_192.png',
    };

    // On desktop web browsers, direct Notification API pops up immediately and reliably
    // (never hangs waiting on an unready SW). On Android/mobile browsers, SW showNotification
    // is required because new Notification(...) throws Illegal constructor.
    if (!isMobileWeb) {
      try {
        new Notification(title, notifOptions);
        osDelivered = true;
      } catch {
        osDelivered = false;
      }
    }

    if (!osDelivered && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg =
          (await navigator.serviceWorker.getRegistration()) ??
          (await registerNotificationServiceWorker());
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(title, notifOptions);
          osDelivered = true;
        }
      } catch {
        // Fallback to direct Notification constructor below
      }
    }

    if (!osDelivered && isMobileWeb) {
      try {
        new Notification(title, notifOptions);
        osDelivered = true;
      } catch {
        osDelivered = false;
      }
    }
  }

  // Play our subtle, normal, non-stressful micro-chime when the tab is active in foreground
  // or when OS notification could not be shown (unless another UI sound cue already played)
  if (!opts?.skipInAppChime && (!osDelivered || isForegroundVisible)) {
    playVoidSoundCue(true, 'gentle_ping');
  }

  return osDelivered;
}

export async function sendTestSilentNotification(title: string, body: string): Promise<boolean> {
  return dispatchGentleNotification(title, body, 'voidcat-test-notification', {
    allowPermissionPrompt: true,
  });
}

export const sendTestNotification = sendTestSilentNotification;

function readStoredStandby(): StoredStandbySchedule | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STANDBY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredStandbySchedule>;
    if (typeof parsed.triggerAtMs === 'number' && Number.isFinite(parsed.triggerAtMs)) {
      return {
        triggerAtMs: parsed.triggerAtMs,
        message: typeof parsed.message === 'string' && parsed.message.trim()
          ? parsed.message
          : 'Void is on standby.',
      };
    }
    return null;
  } catch {
    return null;
  }
}

function clearStoredStandby(): void {
  if (standbyTimerHandle) {
    clearTimeout(standbyTimerHandle);
    standbyTimerHandle = null;
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(STANDBY_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }
}

function armStandbyTimerFromStorage(): void {
  if (standbyTimerHandle) {
    clearTimeout(standbyTimerHandle);
    standbyTimerHandle = null;
  }
  const scheduled = readStoredStandby();
  if (!scheduled) return;

  const remaining = scheduled.triggerAtMs - Date.now();
  if (remaining <= 0) {
    clearStoredStandby();
    if (!getCapacitorLocalNotifications() && claimNotificationDispatch(`standby:${scheduled.triggerAtMs}`)) {
      void dispatchGentleNotification('VoidCat', scheduled.message, 'voidcat-standby-ping');
    }
    return;
  }
  if (getCapacitorLocalNotifications()) return;

  // Schedule next wake chunk (handles full 1..72h range reliably without 32-bit setTimeout overflow)
  const chunk = Math.min(remaining, MAX_TIMEOUT_CHUNK_MS);
  standbyTimerHandle = setTimeout(() => {
    standbyTimerHandle = null;
    armStandbyTimerFromStorage();
  }, chunk);
}

interface StoredTaskReminder {
  taskId: string;
  triggerAtMs: number;
  title: string;
  body: string;
}

function stableTaskNotifId(taskId: string): number {
  let h = 2166136261;
  for (let i = 0; i < taskId.length; i++) {
    h ^= taskId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 8000 + ((h >>> 0) % 90000);
}

function readStoredTaskReminders(): StoredTaskReminder[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TASK_REMINDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is StoredTaskReminder =>
        r &&
        typeof r.taskId === 'string' &&
        typeof r.triggerAtMs === 'number' &&
        Number.isFinite(r.triggerAtMs) &&
        typeof r.body === 'string'
    );
  } catch {
    return [];
  }
}

function writeStoredTaskReminders(list: StoredTaskReminder[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (list.length === 0) {
      window.localStorage.removeItem(TASK_REMINDERS_STORAGE_KEY);
    } else {
      window.localStorage.setItem(TASK_REMINDERS_STORAGE_KEY, JSON.stringify(list));
    }
  } catch {
    // ignore storage errors
  }
}

function armTaskRemindersFromStorage(): void {
  taskReminderHandles.forEach((handle) => clearTimeout(handle));
  taskReminderHandles.clear();

  const stored = readStoredTaskReminders();
  if (stored.length === 0) return;

  const now = Date.now();
  const remainingList: StoredTaskReminder[] = [];
  const dueList: StoredTaskReminder[] = [];

  for (const item of stored) {
    const delay = item.triggerAtMs - now;
    if (delay <= 0) {
      dueList.push(item);
      continue;
    }
    remainingList.push(item);
  }

  // Persist pruned list BEFORE dispatching so concurrent focus events or tabs never double-fire
  if (remainingList.length !== stored.length) {
    writeStoredTaskReminders(remainingList);
  }

  for (const item of dueList) {
    if (!getCapacitorLocalNotifications() && claimNotificationDispatch(`task:${item.taskId}:${item.triggerAtMs}`)) {
      void dispatchGentleNotification(
        item.title || 'VoidCat',
        item.body,
        `voidcat-task-${item.taskId}`
      );
    }
  }
  if (getCapacitorLocalNotifications()) return;

  for (const item of remainingList) {
    const delay = Math.max(1000, item.triggerAtMs - now);
    const chunk = Math.min(delay, MAX_TIMEOUT_CHUNK_MS);
    const handle = setTimeout(() => {
      taskReminderHandles.delete(item.taskId);
      armTaskRemindersFromStorage();
    }, chunk);
    taskReminderHandles.set(item.taskId, handle);
  }
}

function ensureStandbyLifecycleListeners(): void {
  if (standbyListenersAttached || typeof window === 'undefined') return;
  standbyListenersAttached = true;
  const recheck = () => {
    if (document.visibilityState === 'visible') {
      armStandbyTimerFromStorage();
      armTaskRemindersFromStorage();
    }
  };
  document.addEventListener('visibilitychange', recheck);
  window.addEventListener('focus', () => {
    armStandbyTimerFromStorage();
    armTaskRemindersFromStorage();
  });
}

export function cancelStandbyPing(): void {
  clearStoredStandby();
}

export function resumePersistedStandbyPing(): void {
  ensureStandbyLifecycleListeners();
  armStandbyTimerFromStorage();
  armTaskRemindersFromStorage();
}

export function getScheduledStandbyPingTimestamp(): number | null {
  return readStoredStandby()?.triggerAtMs ?? null;
}

class DefaultWebPlatformBridge implements PlatformBridge {
  async syncWidgetState(
    state: 'hibernation' | 'idle_pending' | 'active_timer',
    payload?: { timerStartedAt?: number | null }
  ): Promise<void> {
    if (typeof window === 'undefined') return;
    const tauri = (
      window as unknown as {
        __TAURI__?: {
          core?: { invoke?: (cmd: string, args?: unknown) => Promise<void> };
          invoke?: (cmd: string, args?: unknown) => Promise<void>;
        };
      }
    ).__TAURI__;
    const invokeFn = tauri?.core?.invoke ?? tauri?.invoke;
    if (invokeFn) {
      try {
        await invokeFn('sync_voidcat_widget', { state, ...payload });
      } catch {
        // Ignore if native plugin is absent
      }
    }
  }

  async scheduleStandbyPing(triggerAtMs: number, message?: string): Promise<void> {
    if (typeof window === 'undefined') return;
    ensureStandbyLifecycleListeners();

    const safeTriggerAt = Number.isFinite(triggerAtMs) ? triggerAtMs : 0;
    const delay = safeTriggerAt - Date.now();
    if (delay <= 0) {
      clearStoredStandby();
      return;
    }

    const body = message?.trim() || 'Void is on standby.';
    try {
      window.localStorage.setItem(
        STANDBY_STORAGE_KEY,
        JSON.stringify({ triggerAtMs: safeTriggerAt, message: body } satisfies StoredStandbySchedule)
      );
    } catch {
      // ignore storage quota errors
    }

    // Prefer native Capacitor LocalNotifications when running natively so OS alarms
    // and JS fallback timers never double-fire on Android.
    let nativeScheduled = false;
    const capNotif = getCapacitorLocalNotifications();
    if (capNotif) {
      try {
        await ensureAndroidNotificationChannel(capNotif);
        await capNotif.cancel?.({ notifications: [{ id: 7701 }] }).catch(() => undefined);
        const perm = await capNotif.checkPermissions?.();
        if (perm?.display === 'granted') {
          await capNotif.schedule({
            notifications: [
              {
                id: 7701,
                title: 'VoidCat',
                body,
                channelId: 'voidcat_reminders_v2',
                smallIcon: 'ic_stat_voidcat',
                largeIcon: 'vc_notif_large',
                iconColor: '#24272D',
                schedule: { at: new Date(safeTriggerAt), allowWhileIdle: true },
              },
            ],
          });
          nativeScheduled = true;
        }
      } catch {
        // ignore native plugin fallback
      }
    }

    if (!nativeScheduled) {
      armStandbyTimerFromStorage();
    }
  }

  cancelStandbyPing(): void {
    clearStoredStandby();
    if (typeof window !== 'undefined') {
      const cap = (
        window as unknown as {
          Capacitor?: {
            Plugins?: {
              LocalNotifications?: {
                cancel?: (opts: unknown) => Promise<void>;
              };
            };
          };
        }
      ).Capacitor;
      if (cap?.Plugins?.LocalNotifications?.cancel) {
        void cap.Plugins.LocalNotifications.cancel({ notifications: [{ id: 7701 }] }).catch(
          () => undefined
        );
      }
    }
  }

  async notifyBreakEnded(
    title: string,
    body: string,
    opts?: { skipInAppChime?: boolean }
  ): Promise<void> {
    this.cancelTimedNotification('voidcat-break-end');
    await dispatchGentleNotification(title, body, 'voidcat-break-end', opts);
  }

  async notifyPomodoroEnded(
    title: string,
    body: string,
    opts?: { skipInAppChime?: boolean }
  ): Promise<void> {
    this.cancelTimedNotification('voidcat-pomodoro-end');
    await dispatchGentleNotification(title, body, 'voidcat-pomodoro-end', opts);
  }

  async notifyTaskOverrun(title: string, body: string): Promise<void> {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') return;
    await dispatchGentleNotification(title, body, 'voidcat-task-overrun', {
      skipInAppChime: true,
      silentOsOnly: true,
    });
  }

  async scheduleTimedNotification(
    tag: 'voidcat-break-end' | 'voidcat-pomodoro-end',
    triggerAtMs: number,
    title: string,
    body: string
  ): Promise<void> {
    if (typeof window === 'undefined') return;
    this.cancelTimedNotification(tag);

    const delayMs = triggerAtMs - Date.now();
    if (!Number.isFinite(delayMs) || delayMs <= 0) return;

    const notifId = tag === 'voidcat-break-end' ? 7703 : 7704;

    // Prefer native Capacitor LocalNotifications for true OS background wake without JS duplicate
    let nativeScheduled = false;
    const capNotif = getCapacitorLocalNotifications();
    if (capNotif) {
      try {
        await ensureAndroidNotificationChannel(capNotif);
        await capNotif.cancel?.({ notifications: [{ id: notifId }] }).catch(() => undefined);
        const perm = await capNotif.checkPermissions?.();
        if (perm?.display === 'granted') {
          await capNotif.schedule({
            notifications: [
              {
                id: notifId,
                title,
                body,
                channelId: 'voidcat_reminders_v2',
                smallIcon: 'ic_stat_voidcat',
                largeIcon: 'vc_notif_large',
                iconColor: '#24272D',
                schedule: { at: new Date(triggerAtMs), allowWhileIdle: true },
              },
            ],
          });
          nativeScheduled = true;
        }
      } catch {
        // ignore native plugin fallback
      }
    }

    if (nativeScheduled) return;

    // Web/PWA fallback timer: re-arm in safe 6h chunks until triggerAtMs arrives
    const armChunk = () => {
      const remaining = triggerAtMs - Date.now();
      if (remaining <= 0) {
        timedNotificationHandles.delete(tag);
        void dispatchGentleNotification(title, body, tag);
        return;
      }
      const handle = setTimeout(armChunk, Math.min(remaining, MAX_TIMEOUT_CHUNK_MS));
      timedNotificationHandles.set(tag, handle);
    };
    armChunk();
  }

  cancelTimedNotification(tag: 'voidcat-break-end' | 'voidcat-pomodoro-end'): void {
    const existing = timedNotificationHandles.get(tag);
    if (existing) {
      clearTimeout(existing);
      timedNotificationHandles.delete(tag);
    }
    if (typeof window !== 'undefined') {
      const notifId = tag === 'voidcat-break-end' ? 7703 : 7704;
      const cap = (
        window as unknown as {
          Capacitor?: {
            Plugins?: {
              LocalNotifications?: {
                cancel?: (opts: unknown) => Promise<void>;
              };
            };
          };
        }
      ).Capacitor;
      if (cap?.Plugins?.LocalNotifications?.cancel) {
        void cap.Plugins.LocalNotifications.cancel({ notifications: [{ id: notifId }] }).catch(
          () => undefined
        );
      }
    }
  }

  async scheduleTaskReminder(
    taskId: string,
    triggerAtMs: number,
    title: string,
    body: string
  ): Promise<void> {
    if (typeof window === 'undefined') return;
    ensureStandbyLifecycleListeners();
    this.cancelTaskReminder(taskId);

    const safeTrigger = Number.isFinite(triggerAtMs) ? triggerAtMs : 0;
    if (safeTrigger <= Date.now()) return;

    const cleanBody = body.trim() || title.trim() || 'VoidCat';
    const nextList = [
      ...readStoredTaskReminders().filter((r) => r.taskId !== taskId),
      { taskId, triggerAtMs: safeTrigger, title: title || 'VoidCat', body: cleanBody },
    ];
    writeStoredTaskReminders(nextList);

    let nativeScheduled = false;
    const capNotif = getCapacitorLocalNotifications();
    if (capNotif) {
      try {
        await ensureAndroidNotificationChannel(capNotif);
        const taskNotifId = stableTaskNotifId(taskId);
        await capNotif.cancel?.({ notifications: [{ id: taskNotifId }] }).catch(() => undefined);
        const perm = await capNotif.checkPermissions?.();
        if (perm?.display === 'granted') {
          await capNotif.schedule({
            notifications: [
              {
                id: taskNotifId,
                title: title || 'VoidCat',
                body: cleanBody,
                channelId: 'voidcat_reminders_v2',
                smallIcon: 'ic_stat_voidcat',
                largeIcon: 'vc_notif_large',
                iconColor: '#24272D',
                schedule: { at: new Date(safeTrigger), allowWhileIdle: true },
              },
            ],
          });
          nativeScheduled = true;
        }
      } catch {
        // ignore native plugin fallback
      }
    }

    if (!nativeScheduled) {
      armTaskRemindersFromStorage();
    }
  }

  cancelTaskReminder(taskId: string): void {
    const existing = taskReminderHandles.get(taskId);
    if (existing) {
      clearTimeout(existing);
      taskReminderHandles.delete(taskId);
    }
    const nextList = readStoredTaskReminders().filter((r) => r.taskId !== taskId);
    writeStoredTaskReminders(nextList);

    if (typeof window !== 'undefined') {
      const cap = (
        window as unknown as {
          Capacitor?: {
            Plugins?: {
              LocalNotifications?: {
                cancel?: (opts: unknown) => Promise<void>;
              };
            };
          };
        }
      ).Capacitor;
      if (cap?.Plugins?.LocalNotifications?.cancel) {
        void cap.Plugins.LocalNotifications.cancel({
          notifications: [{ id: stableTaskNotifId(taskId) }],
        }).catch(() => undefined);
      }
    }
  }

  async syncMemoryReminders(
    reminders: Array<{ id: string; triggerAtMs: number; title: string; body: string }>
  ): Promise<void> {
    if (typeof window === 'undefined') return;
    const activeIds = new Set(reminders.map((r) => r.id));
    for (const existing of readStoredTaskReminders()) {
      if (existing.taskId.startsWith('mem-remind-') && !activeIds.has(existing.taskId)) {
        this.cancelTaskReminder(existing.taskId);
      }
    }
    for (const rem of reminders) {
      await this.scheduleTaskReminder(rem.id, rem.triggerAtMs, rem.title, rem.body);
    }
  }

  async invokeDecoupledStt(_audioPcm: Float32Array, _pack: string): Promise<string> {
    throw new Error('LOCAL_STT_BRIDGE_UNAVAILABLE');
  }
}

export const platformBridge: PlatformBridge = new DefaultWebPlatformBridge();

/**
 * Opens an external http(s) URL reliably across ALL platforms:
 * - Tauri desktop (Linux WebKitGTK, Windows WebView2, macOS WKWebView) via plugin-opener
 * - Capacitor Android via native Intent.ACTION_VIEW JS bridge (VoidCatExternalLink)
 * - Capacitor iOS via system browser target
 * Returns true if handled natively (so caller should preventDefault on <a>).
 */
export function openExternalUrlIfNative(rawUrl: string): boolean {
  if (typeof window === 'undefined') return false;
  let safeUrl = '';
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    safeUrl = parsed.toString();
  } catch {
    return false;
  }

  // 1. Tauri 2.0 desktop (Linux/macOS/Windows)
  const w = window as unknown as {
    __TAURI__?: {
      opener?: { openUrl?: (url: string) => Promise<void> };
      core?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
    };
    VoidCatExternalLink?: { open?: (url: string) => void };
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  };

  if (w.__TAURI__) {
    if (typeof w.__TAURI__.opener?.openUrl === 'function') {
      void w.__TAURI__.opener.openUrl(safeUrl).catch(() => {
        window.open(safeUrl, '_blank', 'noopener,noreferrer');
      });
      return true;
    }
    if (typeof w.__TAURI__.core?.invoke === 'function') {
      void w.__TAURI__.core.invoke('plugin:opener|open_url', { url: safeUrl }).catch(() => {
        window.open(safeUrl, '_blank', 'noopener,noreferrer');
      });
      return true;
    }
  }

  // 2. Capacitor Android native Intent.ACTION_VIEW bridge
  if (w.VoidCatExternalLink?.open) {
    try {
      w.VoidCatExternalLink.open(safeUrl);
      return true;
    } catch {
      // fall through
    }
  }

  // 3. Capacitor iOS/other native fallback
  if (w.Capacitor?.isNativePlatform?.()) {
    window.open(safeUrl, '_system');
    return true;
  }

  return false;
}
