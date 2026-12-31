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
const TIMED_NOTIFS_STORAGE_KEY = 'voidcat_timed_notifs_v1';
const NOTIF_DEDUP_STORAGE_KEY = 'voidcat_notif_dedup_v1';
const MAX_TIMEOUT_CHUNK_MS = 6 * 60 * 60 * 1000; // Re-arm in safe 6h chunks so multi-day schedules never overflow 32-bit timer

let standbyTimerHandle: ReturnType<typeof setTimeout> | null = null;
let standbyListenersAttached = false;
let notifHeartbeatHandle: ReturnType<typeof setInterval> | null = null;
let tauriNotifListenerAttached = false;
let capNotifListenerAttached = false;
const taskReminderHandles = new Map<string, ReturnType<typeof setTimeout>>();
const timedNotificationHandles = new Map<string, ReturnType<typeof setTimeout>>();

export type NotificationDeliveryChannel =
  | 'capacitor'
  | 'tauri'
  | 'web_direct'
  | 'web_sw'
  | 'in_app_only';

export interface NotificationDispatchResult {
  delivered: boolean;
  via: NotificationDeliveryChannel;
  error?: string;
}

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
  isReminder?: boolean;
  triggerAtMs?: number;
}

type InAppNotificationListener = (payload: InAppNotificationPayload) => void;
const inAppListeners = new Set<InAppNotificationListener>();

type ReminderFiredListener = (reminderId: string) => void;
const reminderFiredListeners = new Set<ReminderFiredListener>();

export function subscribeReminderFired(listener: ReminderFiredListener): () => void {
  reminderFiredListeners.add(listener);
  return () => {
    reminderFiredListeners.delete(listener);
  };
}

function getNativeAndroidReminders(): {
  schedule?: (id: string, triggerAtMs: number, title: string, body: string) => boolean;
  cancel?: (id: string) => void;
  requestPermissionIfNeeded?: () => void;
} | null {
  if (typeof window === 'undefined') return null;
  const r = (
    window as unknown as {
      VoidCatReminders?: {
        schedule?: (id: string, triggerAtMs: number, title: string, body: string) => boolean;
        cancel?: (id: string) => void;
        requestPermissionIfNeeded?: () => void;
      };
    }
  ).VoidCatReminders;
  return r && typeof r.schedule === 'function' ? r : null;
}

export function dispatchReminderNotificationIfNeeded(
  reminderId: string,
  title: string,
  body: string,
  triggerAtMs: number
): void {
  if (typeof window === 'undefined') return;
  if (!claimNotificationDispatch(`task:${reminderId}:${triggerAtMs}`)) return;
  const isNative = Boolean(getCapacitorLocalNotifications() || getNativeAndroidReminders() || isTauriDesktop());
  if (isNative) {
    // Always display in-app toast & soft chime if app is visible when fireDueReminders converts the card;
    // native AlarmManager/Rust scheduler already handles background OS notification when closed.
    emitInAppNotification({
      title: title || 'VoidCat',
      body,
      tag: `voidcat-task-${reminderId}`,
      isReminder: true,
      triggerAtMs: Date.now(),
    });
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      playVoidSoundCue(true, 'gentle_ping');
    }
    return;
  }
  void dispatchGentleNotification(title || 'VoidCat', body, `voidcat-task-${reminderId}`);
}

function emitReminderFired(reminderId: string): void {
  reminderFiredListeners.forEach((fn) => {
    try {
      fn(reminderId);
    } catch {
      // ignore listener error
    }
  });
}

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
  deleteChannel?: (opts: { id: string }) => Promise<void>;
  schedule: (opts: unknown) => Promise<void>;
  cancel?: (opts: unknown) => Promise<void>;
  addListener?: (
    eventName: string,
    listenerFunc: (event: unknown) => void
  ) => Promise<{ remove: () => Promise<void> }>;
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
    // Delete legacy channel that used the harsh OS default notification tone
    await plugin.deleteChannel?.({ id: 'voidcat_reminders_v2' }).catch(() => undefined);
    await plugin.createChannel({
      id: 'voidcat_reminders_v3',
      name: 'VoidCat Reminders',
      description: 'Gentle break-end, timer, and scheduled reminder alerts',
      importance: 4,
      visibility: 1,
      vibration: false,
      sound: 'voidcat_gentle.wav',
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

export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(getCapacitorLocalNotifications());
}

export function getCurrentNotificationPermission(): VoidNotificationPermissionState {
  if (typeof window === 'undefined') return 'unsupported';
  if (getCapacitorLocalNotifications()) {
    return 'Notification' in window ? Notification.permission : 'default';
  }
  if (typeof window.isSecureContext === 'boolean' && !window.isSecureContext) {
    return 'unsupported';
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

function getTauriEventListener():
  | ((event: string, handler: (ev: { payload?: unknown }) => void) => Promise<() => void>)
  | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    __TAURI__?: {
      event?: {
        listen?: (
          event: string,
          handler: (ev: { payload?: unknown }) => void
        ) => Promise<() => void>;
      };
    };
  };
  return typeof w.__TAURI__?.event?.listen === 'function' ? w.__TAURI__.event.listen : null;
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
      const status = await tauriInvoke<{
        supported?: boolean;
        ok?: boolean;
        error?: string | null;
      }>('check_desktop_notification_status');
      if (status && typeof status.ok === 'boolean') {
        if (!status.supported) return 'unsupported';
        if (!status.ok) return 'denied';
        return 'granted';
      }
    } catch {
      // Older desktop binary without custom command — probe plugin fallback
    }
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
  const nativeRem = getNativeAndroidReminders();
  if (nativeRem?.requestPermissionIfNeeded) {
    try {
      nativeRem.requestPermissionIfNeeded();
    } catch {
      // fall through
    }
  }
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

  if (typeof window.isSecureContext === 'boolean' && !window.isSecureContext) {
    return 'unsupported';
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
    const embedded = isEmbeddedIframe();
    // Prefer standard Promise-based Notification.requestPermission() so Chromium/Firefox/Safari
    // keep transient user activation cleanly without callback/Promise double-settlement bugs.
    const result = await new Promise<NotificationPermission>((resolve) => {
      let settled = false;
      let timerId: ReturnType<typeof setTimeout> | null = null;
      const done = (p: NotificationPermission) => {
        if (!settled) {
          settled = true;
          if (timerId) clearTimeout(timerId);
          resolve(p);
        }
      };
      try {
        const maybePromise = Notification.requestPermission();
        if (
          maybePromise &&
          typeof (maybePromise as Promise<NotificationPermission>).then === 'function'
        ) {
          (maybePromise as Promise<NotificationPermission>)
            .then(done)
            .catch(() => done(Notification.permission));
        } else {
          Notification.requestPermission((cbPerm) => done(cbPerm));
        }
      } catch {
        // Legacy callback-only browser fallback
        Notification.requestPermission((cbPerm) => done(cbPerm));
      }
      // Only short-timeout inside a cross-origin iframe where prompts can be silently dropped;
      // on normal tabs never abort early while the user is reading the permission dialog.
      if (embedded) {
        timerId = setTimeout(() => done(Notification.permission), 3500);
      }
    });

    if (result === 'default' && embedded) {
      return 'iframe_blocked';
    }
    return result;
  } catch {
    return isEmbeddedIframe() ? 'iframe_blocked' : 'denied';
  }
}

export const requestNotificationPermissionSafe = requestNotificationPermissionIfNeeded;

async function dispatchGentleNotificationDetailed(
  title: string,
  body: string,
  tag: string,
  opts?: { skipInAppChime?: boolean; silentOsOnly?: boolean; allowPermissionPrompt?: boolean }
): Promise<NotificationDispatchResult> {
  // Always notify any mounted in-app toast listener unless caller explicitly wants background OS-only silent ping
  if (!opts?.silentOsOnly) {
    emitInAppNotification({
      title,
      body,
      tag,
      isReminder: tag.startsWith('voidcat-task-rem_') || tag.startsWith('voidcat-task-mem-remind-'),
      triggerAtMs: Date.now(),
    });
  }

  if (typeof window === 'undefined') {
    return { delivered: false, via: 'in_app_only' };
  }

  const isForegroundVisible =
    typeof document !== 'undefined' && document.visibilityState === 'visible';
  let osDelivered = false;
  let via: NotificationDeliveryChannel = 'in_app_only';
  let lastError: string | undefined;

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
              channelId: opts?.silentOsOnly ? 'voidcat_soft_nudges' : 'voidcat_reminders_v3',
              smallIcon: 'ic_stat_voidcat',
              largeIcon: 'vc_notif_large',
              iconColor: '#24272D',
            },
          ],
        });
        osDelivered = true;
        via = 'capacitor';
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  // Native Tauri desktop backend: uses notify-rust directly so real D-Bus/macOS/Windows errors propagate
  // (unlike tauri-plugin-notification's Linux show_tracked which silently swallows errors).
  if (!osDelivered && isTauriDesktop()) {
    const tauriInvoke = getTauriNotifInvoker();
    if (tauriInvoke) {
      try {
        await tauriInvoke('show_desktop_notification', {
          title,
          body,
          // Suppress harsh OS default desktop beep when app plays its own gentle chime
          silent: Boolean(opts?.silentOsOnly || (!opts?.skipInAppChime && isForegroundVisible)),
        });
        osDelivered = true;
        via = 'tauri';
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        // Only fall back to plugin:notification|notify if the custom command itself is missing (older binary)
        const errText = lastError.toLowerCase();
        const commandMissing =
          errText.includes('not found') || errText.includes('unknown command');
        if (commandMissing) {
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
              via = 'tauri';
              lastError = undefined;
            }
          } catch (pluginErr) {
            lastError = pluginErr instanceof Error ? pluginErr.message : String(pluginErr);
          }
        }
      }
    }
  }

  if (!osDelivered && !isTauriDesktop() && 'Notification' in window && Notification.permission === 'granted') {
    const isMobileWeb =
      typeof navigator !== 'undefined' && /android|iphone|ipad|ipod/i.test(navigator.userAgent);
    const notifTag =
      tag === 'voidcat-test-notification' ? `${tag}-${Date.now()}` : tag;
    const notifOptions: NotificationOptions = {
      body,
      tag: notifTag,
      // Suppress harsh browser/OS default beep when VoidCat plays its own gentle chime
      ...(opts?.silentOsOnly || (!opts?.skipInAppChime && isForegroundVisible) ? { silent: true } : {}),
      icon: '/cat/voidcat_icon_192.png',
      badge: '/cat/voidcat_icon_192.png',
    };

    const trySwNotification = async (): Promise<boolean> => {
      if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
      try {
        const reg =
          (await navigator.serviceWorker.getRegistration()) ??
          (await registerNotificationServiceWorker());
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(title, notifOptions);
          via = 'web_sw';
          return true;
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
      return false;
    };

    const tryDirectNotification = (): boolean => {
      try {
        const n = new Notification(title, notifOptions);
        n.onclick = () => {
          try {
            window.focus();
            n.close();
          } catch {
            // ignore
          }
        };
        via = 'web_direct';
        return true;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        return false;
      }
    };

    // On mobile web, SW showNotification is required (new Notification throws Illegal constructor).
    // On backgrounded desktop tabs, prefer SW so OS Notification Center stays persistent & click focuses tab.
    // On foreground desktop tabs, direct Notification pops up instantly without waiting for SW readiness.
    if (isMobileWeb || !isForegroundVisible) {
      osDelivered = await trySwNotification();
      if (!osDelivered) {
        osDelivered = tryDirectNotification();
      }
    } else {
      osDelivered = tryDirectNotification();
      if (!osDelivered) {
        osDelivered = await trySwNotification();
      }
    }
  }

  // Play our subtle, normal, non-stressful micro-chime when the tab is active in foreground
  // or when OS notification could not be shown (unless another UI sound cue already played)
  if (!opts?.skipInAppChime && (!osDelivered || isForegroundVisible)) {
    playVoidSoundCue(true, 'gentle_ping');
  }

  return {
    delivered: osDelivered,
    via,
    ...(lastError && !osDelivered ? { error: lastError } : {}),
  };
}

async function dispatchGentleNotification(
  title: string,
  body: string,
  tag: string,
  opts?: { skipInAppChime?: boolean; silentOsOnly?: boolean; allowPermissionPrompt?: boolean }
): Promise<boolean> {
  const res = await dispatchGentleNotificationDetailed(title, body, tag, opts);
  return res.delivered;
}

export async function sendTestNotificationDetailed(
  title: string,
  body: string
): Promise<NotificationDispatchResult> {
  return dispatchGentleNotificationDetailed(title, body, 'voidcat-test-notification', {
    allowPermissionPrompt: true,
  });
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
    if (
      !getCapacitorLocalNotifications() &&
      !isTauriDesktop() &&
      claimNotificationDispatch(`standby:${scheduled.triggerAtMs}`)
    ) {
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
    if (
      !getCapacitorLocalNotifications() &&
      !getNativeAndroidReminders() &&
      !isTauriDesktop() &&
      claimNotificationDispatch(`task:${item.taskId}:${item.triggerAtMs}`)
    ) {
      void dispatchGentleNotification(
        item.title || 'VoidCat',
        item.body,
        `voidcat-task-${item.taskId}`
      );
    }
    // ALWAYS notify the store on ALL platforms so db.reminders deletes the fired item
    // and converts it into a real persistent TaskItem card immediately!
    emitReminderFired(item.taskId);
  }
  if (getCapacitorLocalNotifications() || getNativeAndroidReminders()) return;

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

interface StoredTimedNotif {
  tag: 'voidcat-break-end' | 'voidcat-pomodoro-end';
  triggerAtMs: number;
  title: string;
  body: string;
}

function readStoredTimedNotifs(): StoredTimedNotif[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TIMED_NOTIFS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is StoredTimedNotif =>
        r &&
        (r.tag === 'voidcat-break-end' || r.tag === 'voidcat-pomodoro-end') &&
        typeof r.triggerAtMs === 'number' &&
        Number.isFinite(r.triggerAtMs) &&
        typeof r.body === 'string'
    );
  } catch {
    return [];
  }
}

function writeStoredTimedNotifs(list: StoredTimedNotif[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (list.length === 0) {
      window.localStorage.removeItem(TIMED_NOTIFS_STORAGE_KEY);
    } else {
      window.localStorage.setItem(TIMED_NOTIFS_STORAGE_KEY, JSON.stringify(list));
    }
  } catch {
    // ignore storage errors
  }
}

function armTimedNotifsFromStorage(): void {
  timedNotificationHandles.forEach((handle) => clearTimeout(handle));
  timedNotificationHandles.clear();

  const stored = readStoredTimedNotifs();
  if (stored.length === 0) return;

  const now = Date.now();
  const remainingList: StoredTimedNotif[] = [];
  const dueList: StoredTimedNotif[] = [];

  for (const item of stored) {
    if (item.triggerAtMs - now <= 0) {
      dueList.push(item);
    } else {
      remainingList.push(item);
    }
  }

  if (remainingList.length !== stored.length) {
    writeStoredTimedNotifs(remainingList);
  }

  for (const item of dueList) {
    if (
      !getCapacitorLocalNotifications() &&
      !isTauriDesktop() &&
      claimNotificationDispatch(`timed:${item.tag}:${item.triggerAtMs}`)
    ) {
      void dispatchGentleNotification(item.title || 'VoidCat', item.body, item.tag);
    }
  }
  if (getCapacitorLocalNotifications()) return;

  for (const item of remainingList) {
    const delay = Math.max(500, item.triggerAtMs - now);
    const chunk = Math.min(delay, MAX_TIMEOUT_CHUNK_MS);
    const handle = setTimeout(() => {
      timedNotificationHandles.delete(item.tag);
      armTimedNotifsFromStorage();
    }, chunk);
    timedNotificationHandles.set(item.tag, handle);
  }
}

function scheduleTauriDesktopNotif(
  tag: string,
  triggerAtMs: number,
  title: string,
  body: string,
  silent = false
): void {
  if (!isTauriDesktop()) return;
  const tauriInvoke = getTauriNotifInvoker();
  if (!tauriInvoke) return;
  void tauriInvoke('schedule_desktop_notification', {
    tag,
    triggerAtMs,
    title,
    body,
    silent,
  }).catch(() => undefined);
}

function cancelTauriDesktopNotif(tag: string): void {
  if (!isTauriDesktop()) return;
  const tauriInvoke = getTauriNotifInvoker();
  if (!tauriInvoke) return;
  void tauriInvoke('cancel_desktop_notification', { tag }).catch(() => undefined);
}

function ensureStandbyLifecycleListeners(): void {
  if (standbyListenersAttached || typeof window === 'undefined') return;
  standbyListenersAttached = true;
  const recheck = () => {
    armStandbyTimerFromStorage();
    armTimedNotifsFromStorage();
    armTaskRemindersFromStorage();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      recheck();
    }
  });
  window.addEventListener('focus', recheck);

  // Wall-clock reconciliation heartbeat so background-throttled tabs/webviews catch up promptly
  if (!notifHeartbeatHandle) {
    notifHeartbeatHandle = setInterval(recheck, 10_000);
  }

  // Subscribe to native Capacitor local notifications (Android/iOS) so open app converts card immediately
  const capNotif = getCapacitorLocalNotifications();
  if (capNotif?.addListener && !capNotifListenerAttached) {
    capNotifListenerAttached = true;
    const handleCapNotif = (ev: unknown) => {
      const payload = (ev as { notification?: { extra?: { reminderId?: string }; id?: number; title?: string; body?: string }; extra?: { reminderId?: string }; title?: string; body?: string }) ?? {};
      const notif = payload.notification ?? payload;
      const remId = notif?.extra?.reminderId;
      if (remId) {
        emitReminderFired(remId);
      }
      if (notif?.body) {
        emitInAppNotification({
          title: notif.title || 'VoidCat',
          body: notif.body,
          tag: remId ? `voidcat-task-${remId}` : 'voidcat-native',
          isReminder: Boolean(remId),
          triggerAtMs: Date.now(),
        });
      }
    };
    void capNotif.addListener('localNotificationReceived', handleCapNotif).catch(() => undefined);
    void capNotif.addListener('localNotificationActionPerformed', handleCapNotif).catch(() => undefined);
  }

  // Subscribe to native Tauri Rust scheduler fired events so in-app toast & gentle chime sync cleanly
  if (!tauriNotifListenerAttached && isTauriDesktop()) {
    const listen = getTauriEventListener();
    if (listen) {
      tauriNotifListenerAttached = true;
      void listen('voidcat-desktop-notif-fired', (ev) => {
        const p = ev.payload as
          | { tag?: string; title?: string; body?: string; ok?: boolean }
          | undefined;
        if (!p?.tag || !p?.body) return;
        if (p.tag === 'voidcat-standby-ping') {
          clearStoredStandby();
        } else if (p.tag === 'voidcat-break-end' || p.tag === 'voidcat-pomodoro-end') {
          const next = readStoredTimedNotifs().filter((x) => x.tag !== p.tag);
          writeStoredTimedNotifs(next);
        } else if (p.tag.startsWith('task-')) {
          const taskId = p.tag.slice(5);
          const next = readStoredTaskReminders().filter((x) => x.taskId !== taskId);
          writeStoredTaskReminders(next);
          emitReminderFired(taskId);
        }
        emitInAppNotification({
          title: p.title || 'VoidCat',
          body: p.body,
          tag: p.tag,
          isReminder: p.tag.startsWith('task-rem_') || p.tag.startsWith('task-mem-remind-'),
          triggerAtMs: Date.now(),
        });
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
          playVoidSoundCue(true, 'gentle_ping');
        }
      }).catch(() => {
        tauriNotifListenerAttached = false;
      });
    }
  }
}

export function getScheduledRemindersCount(): number {
  const now = Date.now();
  let count = 0;
  const standby = readStoredStandby();
  if (standby && standby.triggerAtMs > now) count += 1;
  count += readStoredTimedNotifs().filter((r) => r.triggerAtMs > now).length;
  count += readStoredTaskReminders().filter((r) => r.triggerAtMs > now).length;
  return count;
}

export function cancelStandbyPing(): void {
  clearStoredStandby();
  cancelTauriDesktopNotif('voidcat-standby-ping');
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

export function resumePersistedStandbyPing(): void {
  ensureStandbyLifecycleListeners();
  const now = Date.now();
  const standby = readStoredStandby();
  if (standby && standby.triggerAtMs > now) {
    scheduleTauriDesktopNotif('voidcat-standby-ping', standby.triggerAtMs, 'VoidCat', standby.message);
  }
  for (const t of readStoredTimedNotifs()) {
    if (t.triggerAtMs > now) {
      scheduleTauriDesktopNotif(t.tag, t.triggerAtMs, t.title || 'VoidCat', t.body);
    }
  }
  for (const r of readStoredTaskReminders()) {
    if (r.triggerAtMs > now) {
      scheduleTauriDesktopNotif(`task-${r.taskId}`, r.triggerAtMs, r.title || 'VoidCat', r.body);
    }
  }
  armStandbyTimerFromStorage();
  armTimedNotifsFromStorage();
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
                channelId: 'voidcat_reminders_v3',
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
      scheduleTauriDesktopNotif('voidcat-standby-ping', safeTriggerAt, 'VoidCat', body);
      armStandbyTimerFromStorage();
    }
  }

  cancelStandbyPing(): void {
    cancelStandbyPing();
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
                channelId: 'voidcat_reminders_v3',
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

    const nextTimed = [
      ...readStoredTimedNotifs().filter((x) => x.tag !== tag),
      { tag, triggerAtMs, title, body },
    ];
    writeStoredTimedNotifs(nextTimed);
    ensureStandbyLifecycleListeners();
    scheduleTauriDesktopNotif(tag, triggerAtMs, title, body);
    armTimedNotifsFromStorage();
  }

  cancelTimedNotification(tag: 'voidcat-break-end' | 'voidcat-pomodoro-end'): void {
    const existing = timedNotificationHandles.get(tag);
    if (existing) {
      clearTimeout(existing);
      timedNotificationHandles.delete(tag);
    }
    const nextTimed = readStoredTimedNotifs().filter((x) => x.tag !== tag);
    writeStoredTimedNotifs(nextTimed);
    cancelTauriDesktopNotif(tag);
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
    const nativeRem = getNativeAndroidReminders();
    if (nativeRem?.schedule) {
      try {
        nativeRem.requestPermissionIfNeeded?.();
        const ok = nativeRem.schedule(taskId, safeTrigger, title || 'VoidCat', cleanBody);
        if (ok !== false) {
          nativeScheduled = true;
        }
      } catch {
        // fall through to Capacitor plugin
      }
    }
    const capNotif = getCapacitorLocalNotifications();
    if (!nativeScheduled && capNotif) {
      try {
        await ensureAndroidNotificationChannel(capNotif);
        const taskNotifId = stableTaskNotifId(taskId);
        await capNotif.cancel?.({ notifications: [{ id: taskNotifId }] }).catch(() => undefined);
        let perm = await capNotif.checkPermissions?.();
        if (perm?.display !== 'granted') {
          perm = await capNotif.requestPermissions?.();
        }
        if (perm?.display === 'granted') {
          await capNotif.schedule({
            notifications: [
              {
                id: taskNotifId,
                title: title || 'VoidCat',
                body: cleanBody,
                channelId: 'voidcat_reminders_v3',
                smallIcon: 'ic_stat_voidcat',
                largeIcon: 'vc_notif_large',
                iconColor: '#24272D',
                extra: { reminderId: taskId },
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
      scheduleTauriDesktopNotif(
        `task-${taskId}`,
        safeTrigger,
        title || 'VoidCat',
        cleanBody
      );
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
    cancelTauriDesktopNotif(`task-${taskId}`);
    getNativeAndroidReminders()?.cancel?.(taskId);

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
      if (
        (existing.taskId.startsWith('mem-remind-') || existing.taskId.startsWith('rem_')) &&
        !activeIds.has(existing.taskId)
      ) {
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
