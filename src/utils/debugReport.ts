import { Capacitor } from '@capacitor/core';
import type { AppSettings } from '../types/voidcat';

export interface SafeDebugReportInput {
  appVersion?: string;
  settings: AppSettings;
  isOfflineDumbMode: boolean;
  lastAiErrorKind: string | null;
  lastDemoResetIso?: string | null;
  tasksCount: number;
  starsCount: number;
  tinyAsrSupported: boolean;
  notificationPermission?: string;
}

function summarizeUaFamily(ua: string): string {
  if (!ua) return 'unknown';
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
  if (/macintosh|mac os/i.test(ua)) return 'macos';
  if (/windows/i.test(ua)) return 'windows';
  if (/linux/i.test(ua)) return 'linux';
  return 'other';
}

function summarizeBrowserFamily(ua: string): string {
  if (!ua) return 'unknown';
  if (/edg\//i.test(ua)) return 'edge';
  if (/firefox|fxios/i.test(ua)) return 'firefox';
  if (/chrome|crios/i.test(ua)) return 'chrome';
  if (/safari/i.test(ua)) return 'safari';
  return 'webview_or_other';
}

/**
 * Generates a strictly redacted diagnostic snapshot for GitHub bug reports.
 * Never includes API keys, custom base URLs, passcode hashes, task titles, chats, or memory lines.
 */
export function buildSafeDebugReport(input: SafeDebugReportInput): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const platform = (() => {
    try {
      if (Capacitor.isNativePlatform()) return `capacitor:${Capacitor.getPlatform()}`;
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
      return 'tauri:desktop';
    }
    return 'web';
  })();

  const mode = input.isOfflineDumbMode
    ? 'offline_manual'
    : input.settings.useDemoMode
      ? 'demo_worker'
      : 'byok';

  const hasApiKey = Boolean((input.settings.apiKey || '').trim());
  const safeModel = input.settings.useDemoMode
    ? 'demo_default'
    : (input.settings.customModelId || '').trim().slice(0, 80) || '(default)';

  const lines = [
    `VoidCat Debug Report (no keys / no task content)`,
    `- version: ${input.appVersion ?? '1.0.10'}`,
    `- platform: ${platform} (${summarizeUaFamily(ua)} / ${summarizeBrowserFamily(ua)})`,
    `- language: ${input.settings.uiLanguage} | theme: ${input.settings.theme} | scale: ${input.settings.uiScale ?? 'normal'}`,
    `- mode: ${mode} | adapter: ${input.settings.aiAdapter} | has_api_key: ${hasApiKey} | model: ${safeModel}`,
    `- last_ai_error_kind: ${input.lastAiErrorKind ?? 'none'}`,
    ...(input.lastDemoResetIso ? [`- demo_reset_utc: ${input.lastDemoResetIso}`] : []),
    `- timer_mode: ${input.settings.timerMode ?? 'ascending'} | stealth: ${Boolean(input.settings.stealthModeEnabled)}`,
    `- tinyasr: supported=${input.tinyAsrSupported} downloaded=${Boolean(input.settings.localSttDownloaded)} pack=${input.settings.localSttModelPack ?? 'none'}`,
    `- storage_persisted: ${Boolean(input.settings.storagePersisted)} | notif_perm: ${input.notificationPermission ?? 'unknown'}`,
    `- counts: tasks=${input.tasksCount} stars=${input.starsCount}`,
    `- online_flag: ${typeof navigator !== 'undefined' ? navigator.onLine : 'unknown'}`,
  ];

  return lines.join('\n');
}
