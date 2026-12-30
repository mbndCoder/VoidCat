const LAST_BACKUP_KEY = 'voidcat_last_backup_export_at';
const LAST_BACKUP_DISMISS_KEY = 'voidcat_last_backup_remind_dismiss_at';

export const BACKUP_REMINDER_MIN_STARS = 15;
export const BACKUP_REMINDER_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;
export const BACKUP_REMINDER_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;

export function readBackupReminderTimestamps(): {
  lastBackupExportAt: number;
  lastBackupPromptDismissedAt: number;
} {
  try {
    const exp = Number.parseInt(localStorage.getItem(LAST_BACKUP_KEY) || '0', 10);
    const dis = Number.parseInt(localStorage.getItem(LAST_BACKUP_DISMISS_KEY) || '0', 10);
    return {
      lastBackupExportAt: Number.isFinite(exp) && exp > 0 ? exp : 0,
      lastBackupPromptDismissedAt: Number.isFinite(dis) && dis > 0 ? dis : 0,
    };
  } catch {
    return { lastBackupExportAt: 0, lastBackupPromptDismissedAt: 0 };
  }
}

export function recordBackupExported(nowMs: number = Date.now()): void {
  try {
    localStorage.setItem(LAST_BACKUP_KEY, String(nowMs));
  } catch {
    // ignore storage quota errors
  }
}

export function dismissBackupReminder(nowMs: number = Date.now()): void {
  try {
    localStorage.setItem(LAST_BACKUP_DISMISS_KEY, String(nowMs));
  } catch {
    // ignore storage quota errors
  }
}

export function shouldSuggestBackupReminder(params: {
  starsCount: number;
  lastBackupExportAt: number;
  lastBackupPromptDismissedAt: number;
  nowMs?: number;
}): boolean {
  const nowMs = params.nowMs ?? Date.now();
  if (!Number.isFinite(params.starsCount) || params.starsCount < BACKUP_REMINDER_MIN_STARS) {
    return false;
  }
  if (
    params.lastBackupPromptDismissedAt > 0 &&
    nowMs - params.lastBackupPromptDismissedAt < BACKUP_REMINDER_SNOOZE_MS
  ) {
    return false;
  }
  if (
    params.lastBackupExportAt > 0 &&
    nowMs - params.lastBackupExportAt < BACKUP_REMINDER_INTERVAL_MS
  ) {
    return false;
  }
  return true;
}
