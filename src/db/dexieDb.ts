import Dexie, { type Table } from 'dexie';
import { isEitaaMode } from '../services/eitaaBridge';
import type {
  ActiveProject,
  AppSettings,
  ArchiveBacklogItem,
  CompactedStateMemory,
  ConstellationPoint,
  CoreGoal,
  DailyAutopsyLog,
  DailySession,
  GhostSyncEvent,
  MemoryEntry,
  NegotiateTracker,
  PomodoroConfig,
  ScheduledReminder,
  StrikeCounter,
  TaskItem,
  TimerSession,
  VoidCatBackupPayload,
} from '../types/voidcat';
import {
  buildSafeBackupPayload,
  computeLongTermRetentionPrunePlan,
  createId,
  extractReminderLinesFromText,
  pruneOldDailyAutopsyLogs,
  validateBackupPayload,
} from '../core/logic';

const SUPPORTED_LOCALE_CODES = new Set([
  'fa',
  'en',
  'ar',
  'es',
  'fr',
  'de',
  'tr',
  'ru',
  'zh',
  'ja',
  'ko',
  'pt',
  'hi',
]);

export const DEFAULT_POMODORO_CONFIG: PomodoroConfig = {
  workMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  cyclesBeforeLongBreak: 4,
};

export function detectSystemUiLanguage(): string {
  if (typeof navigator === 'undefined') return 'en';
  const candidates: string[] = [];
  if (Array.isArray(navigator.languages)) {
    candidates.push(...navigator.languages);
  }
  if (navigator.language) {
    candidates.push(navigator.language);
  }
  for (const raw of candidates) {
    const code = raw.toLowerCase().split(/[-_]/)[0];
    if (SUPPORTED_LOCALE_CODES.has(code)) {
      return code;
    }
  }
  return 'en';
}

export class VoidCatDatabase extends Dexie {
  settings!: Table<AppSettings, string>;
  coreGoals!: Table<CoreGoal, string>;
  activeProjects!: Table<ActiveProject, string>;
  archiveBacklog!: Table<ArchiveBacklogItem, string>;
  tasks!: Table<TaskItem, string>;
  timerSessions!: Table<TimerSession, string>;
  strikeCounters!: Table<StrikeCounter, string>;
  negotiateTrackers!: Table<NegotiateTracker, string>;
  dailySessions!: Table<DailySession, string>;
  compactedMemory!: Table<CompactedStateMemory, string>;
  dailyAutopsyLogs!: Table<DailyAutopsyLog, string>;
  ghostSyncEvents!: Table<GhostSyncEvent, string>;
  constellationPoints!: Table<ConstellationPoint, string>;
  reminders!: Table<ScheduledReminder, string>;

  constructor() {
    super('VoidCatLocalDB');
    this.version(1).stores({
      settings: 'id',
      coreGoals: 'id, createdAt',
      activeProjects: 'id, coreGoalId, lastInteractedAt',
      archiveBacklog: 'id, category, createdAt',
      tasks: 'id, sessionId, parentTaskId, status, priority, projectId, createdAt',
      timerSessions: 'id, taskId, sessionId',
      strikeCounters: 'normalizedKey, priority, lastUpdatedAt',
      negotiateTrackers: 'projectOrTaskKey, lastUpdatedAt',
      dailySessions: 'id, startedAt, wasClosedCleanly',
      compactedMemory: 'id',
      dailyAutopsyLogs: 'id, sessionId, timestamp',
      ghostSyncEvents: 'id, timestamp, synced',
      constellationPoints: 'id, sessionId, timestamp',
    });
    this.version(2).stores({
      settings: 'id',
      coreGoals: 'id, createdAt',
      activeProjects: 'id, coreGoalId, lastInteractedAt',
      archiveBacklog: 'id, category, createdAt',
      tasks: 'id, sessionId, parentTaskId, status, priority, projectId, createdAt',
      timerSessions: 'id, taskId, sessionId',
      strikeCounters: 'normalizedKey, priority, lastUpdatedAt',
      negotiateTrackers: 'projectOrTaskKey, lastUpdatedAt',
      dailySessions: 'id, startedAt, wasClosedCleanly',
      compactedMemory: 'id',
      dailyAutopsyLogs: 'id, sessionId, timestamp',
      ghostSyncEvents: 'id, timestamp, synced',
      constellationPoints: 'id, sessionId, timestamp',
      reminders: 'id, triggerAtMs, createdAt',
    });
  }
}

export const db = new VoidCatDatabase();

export function createDefaultSettings(): AppSettings {
  const now = Date.now();
  return {
    id: 'singleton',
    aiAdapter: 'custom_http',
    baseUrl: '',
    apiKey: '',
    customModelId: '',
    useDemoMode: false,
    sttEngine: 'decoupled_tinyasr_silero_vad',
    localSttModelPack: null,
    localSttDownloaded: false,
    theme: 'auto',
    uiLanguage: isEitaaMode() ? 'fa' : detectSystemUiLanguage(),
    hapticEnabled: false,
    soundEffectsEnabled: false,
    silentStandbyPingEnabled: false,
    standbyPingHours: 12,
    standbyPingMinutes: 0,
    breakEndNudgeEnabled: false,
    stealthModeEnabled: false,
    desktopMiniPillEnabled: false,
    timerMode: 'ascending',
    pomodoroConfig: { ...DEFAULT_POMODORO_CONFIG },
    dayCutoffHour: null,
    calendarSystem: 'gregorian',
    clockFormat: '24h',
    customStyleOverride: null,
    customStyleDisclaimerAccepted: false,
    privacyLockEnabled: false,
    passcodeHash: null,
    webAuthnCredentialId: null,
    nativeBiometricEnabled: false,
    uiScale: 'normal',
    storagePersisted: false,
    onboardingCompleted: false,
    lastStagnationCheckAt: now,
    firstInstallAt: now,
  };
}

export function createDefaultCompactedMemory(): CompactedStateMemory {
  return {
    id: 'singleton',
    coreMemoryText: '',
    manualMemoryLines: [],
    weeklySummaryText: '',
    persistentPatterns: [],
    frictionWindows: [],
    effectiveAdjustments: [],
    optedInCoachingFocus: [],
    inferredContextSummary: '',
    entries: [],
    lastCompactedAt: Date.now(),
    zeroDayStreak: 0,
    consecutiveEmergencyFreezes: 0,
    lastEmergencyFreezeAt: null,
  };
}

export async function initializeLocalDatabase(): Promise<{
  settings: AppSettings;
  memory: CompactedStateMemory;
}> {
  let settings = await db.settings.get('singleton');
  if (!settings) {
    settings = createDefaultSettings();
    await db.settings.put(settings);
  } else {
    let dirty = false;
    const next: AppSettings = { ...settings };

    // Clean only legacy proxy baseUrl; NEVER strip user-chosen model IDs such as gemini-4-hydrogen
    if (next.baseUrl === '/api/ai/dispatch') {
      next.baseUrl = '';
      dirty = true;
    }
    if (!next.timerMode) {
      next.timerMode = 'ascending';
      dirty = true;
    }
    if (!next.pomodoroConfig) {
      next.pomodoroConfig = { ...DEFAULT_POMODORO_CONFIG };
      dirty = true;
    }
    if (typeof next.soundEffectsEnabled !== 'boolean') {
      next.soundEffectsEnabled = false;
      dirty = true;
    }
    if (typeof next.silentStandbyPingEnabled !== 'boolean') {
      next.silentStandbyPingEnabled = false;
      dirty = true;
    }
    if (typeof next.breakEndNudgeEnabled !== 'boolean') {
      next.breakEndNudgeEnabled = false;
      dirty = true;
    }
    if (typeof next.stealthModeEnabled !== 'boolean') {
      next.stealthModeEnabled = false;
      dirty = true;
    }
    if (typeof next.desktopMiniPillEnabled !== 'boolean') {
      next.desktopMiniPillEnabled = false;
      dirty = true;
    }
    if (next.hapticEnabled !== false) {
      next.hapticEnabled = false;
      dirty = true;
    }
    if (typeof next.standbyPingHours !== 'number' || !Number.isFinite(next.standbyPingHours)) {
      next.standbyPingHours = 12;
      dirty = true;
    }
    if (typeof next.standbyPingMinutes !== 'number' || !Number.isFinite(next.standbyPingMinutes)) {
      next.standbyPingMinutes = 0;
      dirty = true;
    }
    if (next.calendarSystem !== 'gregorian' && next.calendarSystem !== 'jalali' && next.calendarSystem !== 'hijri') {
      next.calendarSystem = 'gregorian';
      dirty = true;
    }
    if (next.clockFormat !== '24h' && next.clockFormat !== '12h') {
      next.clockFormat = '24h';
      dirty = true;
    }
    // Upgrade only obsolete model alias cleanly; preserve explicit user-selected chips like gemini-3.5-flash-lite
    if (next.aiAdapter === 'gemini_rest' && next.customModelId === 'gemini-3.8-flash') {
      next.customModelId = 'gemini-flash-latest';
      dirty = true;
    }
    if (dirty) {
      settings = next;
      await db.settings.put(settings);
    }
  }

  let memory = await db.compactedMemory.get('singleton');
  if (!memory) {
    memory = createDefaultCompactedMemory();
    await db.compactedMemory.put(memory);
  } else {
    let memDirty = false;
    let nextMem: CompactedStateMemory = { ...memory };
    if (!Array.isArray(nextMem.entries)) {
      const [coreGoals, activeProjects] = await Promise.all([
        db.coreGoals.toArray(),
        db.activeProjects.toArray(),
      ]);
      const now = Date.now();
      const migrated: MemoryEntry[] = [];
      for (const g of coreGoals) {
        migrated.push({
          id: `anchor_${g.id}`,
          tag: 'core_anchor',
          title: g.title,
          permanent: true,
          createdAt: g.createdAt || now,
          updatedAt: now,
        });
      }
      for (const p of activeProjects) {
        migrated.push({
          id: `proj_${p.id}`,
          tag: 'project',
          title: p.title,
          detail: p.deadlineHint ?? undefined,
          permanent: false,
          createdAt: p.lastInteractedAt || now,
          updatedAt: now,
        });
      }
      for (const focus of nextMem.optedInCoachingFocus ?? []) {
        if (focus.trim()) {
          migrated.push({
            id: createId(),
            tag: 'habit_seed',
            title: focus.trim(),
            permanent: true,
            createdAt: now,
            updatedAt: now,
          });
        }
      }
      for (const pat of nextMem.persistentPatterns ?? []) {
        if (pat.trim()) {
          migrated.push({
            id: createId(),
            tag: 'pattern',
            title: pat.trim(),
            permanent: false,
            createdAt: now,
            updatedAt: now,
          });
        }
      }
      if (nextMem.inferredContextSummary?.trim()) {
        migrated.push({
          id: createId(),
          tag: 'context',
          title: nextMem.inferredContextSummary.trim(),
          permanent: true,
          createdAt: now,
          updatedAt: now,
        });
      }
      nextMem = { ...nextMem, entries: migrated };
      memDirty = true;
    }

    if (typeof nextMem.coreMemoryText !== 'string') {
      const lines: string[] = [];
      for (const e of nextMem.entries ?? []) {
        if (e.title.trim()) {
          lines.push(e.detail ? `- ${e.title.trim()} (${e.detail.trim()})` : `- ${e.title.trim()}`);
        }
      }
      if (lines.length === 0 && nextMem.inferredContextSummary?.trim()) {
        lines.push(`- ${nextMem.inferredContextSummary.trim()}`);
      }
      nextMem = {
        ...nextMem,
        coreMemoryText: lines.join('\n'),
        weeklySummaryText: nextMem.weeklySummaryText ?? '',
      };
      memDirty = true;
    }

    if (memDirty) {
      memory = nextMem;
      await db.compactedMemory.put(memory);
    }
  }

  // Read persistence status silently on boot without triggering an intrusive browser popup on Screen Zero.
  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persisted) {
    try {
      const granted = await navigator.storage.persisted();
      if (granted !== settings.storagePersisted) {
        settings = { ...settings, storagePersisted: granted };
        await db.settings.put(settings);
      }
    } catch {
      // Ignore unsupported storage.persisted in restricted frames
    }
  }

  // One-time non-destructive migration: move any legacy [REMIND:...] lines out of coreMemoryText
  // into the dedicated `reminders` table so Void's memory stays lean and pure.
  if (memory.coreMemoryText && /\[(?:REMIND|DATE):/i.test(memory.coreMemoryText)) {
    const extracted = extractReminderLinesFromText(memory.coreMemoryText, Date.now());
    if (extracted.reminders.length > 0) {
      await db.reminders.bulkPut(extracted.reminders);
    }
    const nextManual = (memory.manualMemoryLines ?? [])
      .map((l) => extractReminderLinesFromText(l, Date.now()).cleanText)
      .filter(Boolean);
    memory = {
      ...memory,
      coreMemoryText: extracted.cleanText,
      manualMemoryLines: nextManual,
    };
    await db.compactedMemory.put(memory);
  }

  return { settings, memory };
}

/**
 * Politely request persistent storage only after the user actively commits to saving data.
 * Handles denial silently without blocking or alarming the user.
 */
export async function requestPersistentStorageSafe(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    const already = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    const granted = already || (await navigator.storage.persist());
    const current = await db.settings.get('singleton');
    if (current && current.storagePersisted !== granted) {
      await db.settings.put({ ...current, storagePersisted: granted });
    }
    return granted;
  } catch {
    return false;
  }
}

/**
 * Nightly Cognitive Wipe: clears ephemeral daily tasks while preserving
 * CoreGoals, ActiveProjects, ArchiveBacklog, and parked_for_tomorrow CRITICAL tasks.
 */
export async function clearDailyTasksPreservingVault(sessionId?: string): Promise<void> {
  await db.transaction('rw', db.tasks, async () => {
    const all = await db.tasks.toArray();
    const idsToDelete = all
      .filter((t) => {
        if (t.status === 'parked_for_tomorrow') return false;
        if (sessionId && t.sessionId !== sessionId) return false;
        return true;
      })
      .map((t) => t.id);

    if (idsToDelete.length > 0) {
      await db.tasks.bulkDelete(idsToDelete);
    }
  });
}

export async function exportFullBackup(includeSecrets: boolean): Promise<VoidCatBackupPayload> {
  const [
    settings,
    coreGoals,
    activeProjects,
    archiveBacklog,
    tasks,
    timerSessions,
    strikeCounters,
    negotiateTrackers,
    dailySessions,
    compactedMemory,
    reminders,
    dailyAutopsyLogs,
    ghostSyncEvents,
    constellationPoints,
  ] = await Promise.all([
    db.settings.get('singleton'),
    db.coreGoals.toArray(),
    db.activeProjects.toArray(),
    db.archiveBacklog.toArray(),
    db.tasks.toArray(),
    db.timerSessions.toArray(),
    db.strikeCounters.toArray(),
    db.negotiateTrackers.toArray(),
    db.dailySessions.toArray(),
    db.compactedMemory.get('singleton'),
    db.reminders.toArray(),
    db.dailyAutopsyLogs.toArray(),
    db.ghostSyncEvents.toArray(),
    db.constellationPoints.toArray(),
  ]);

  return buildSafeBackupPayload(
    {
      settings: settings ?? createDefaultSettings(),
      coreGoals,
      activeProjects,
      archiveBacklog,
      tasks,
      timerSessions,
      strikeCounters,
      negotiateTrackers,
      dailySessions,
      compactedMemory: compactedMemory ?? null,
      reminders,
      dailyAutopsyLogs,
      ghostSyncEvents,
      constellationPoints,
    },
    { includeSecrets }
  );
}

export async function importFullBackup(raw: unknown): Promise<{ ok: boolean; error?: string }> {
  if (!validateBackupPayload(raw)) {
    return { ok: false, error: 'Invalid VoidCat backup format.' };
  }

  const currentSettings = (await db.settings.get('singleton')) ?? createDefaultSettings();
  const mergedPasscodeHash =
    raw.includesSecrets && raw.settings.passcodeHash !== undefined
      ? raw.settings.passcodeHash
      : currentSettings.passcodeHash;
  const mergedSettings: AppSettings = {
    ...createDefaultSettings(),
    ...currentSettings,
    ...raw.settings,
    id: 'singleton',
    // Keep local endpoint & secrets intact when importing a secret-free backup so a shared JSON cannot redirect local apiKey
    aiAdapter:
      raw.includesSecrets && raw.settings.aiAdapter !== undefined
        ? raw.settings.aiAdapter
        : currentSettings.aiAdapter,
    baseUrl:
      raw.includesSecrets && raw.settings.baseUrl !== undefined
        ? raw.settings.baseUrl
        : currentSettings.baseUrl,
    customModelId:
      raw.includesSecrets && raw.settings.customModelId !== undefined
        ? raw.settings.customModelId
        : currentSettings.customModelId,
    apiKey:
      raw.includesSecrets && raw.settings.apiKey !== undefined
        ? raw.settings.apiKey
        : currentSettings.apiKey,
    passcodeHash: mergedPasscodeHash,
    nativeBiometricEnabled:
      raw.includesSecrets && raw.settings.nativeBiometricEnabled !== undefined
        ? raw.settings.nativeBiometricEnabled
        : currentSettings.nativeBiometricEnabled,
    // Never leave privacy lock enabled without a real passcode hash (prevents permanent lockout)
    privacyLockEnabled:
      Boolean(mergedPasscodeHash) &&
      Boolean(raw.settings.privacyLockEnabled ?? currentSettings.privacyLockEnabled),
  };

  await db.transaction(
    'rw',
    [
      db.settings,
      db.coreGoals,
      db.activeProjects,
      db.archiveBacklog,
      db.tasks,
      db.timerSessions,
      db.strikeCounters,
      db.negotiateTrackers,
      db.dailySessions,
      db.compactedMemory,
      db.reminders,
      db.dailyAutopsyLogs,
      db.ghostSyncEvents,
      db.constellationPoints,
    ],
    async () => {
      await Promise.all([
        db.coreGoals.clear(),
        db.activeProjects.clear(),
        db.archiveBacklog.clear(),
        db.tasks.clear(),
        db.timerSessions.clear(),
        db.strikeCounters.clear(),
        db.negotiateTrackers.clear(),
        db.dailySessions.clear(),
        db.reminders.clear(),
        db.dailyAutopsyLogs.clear(),
        db.ghostSyncEvents.clear(),
        db.constellationPoints.clear(),
        db.compactedMemory.clear(),
      ]);

      await db.settings.put(mergedSettings);
      if (raw.coreGoals.length) await db.coreGoals.bulkPut(raw.coreGoals);
      if (raw.activeProjects.length) await db.activeProjects.bulkPut(raw.activeProjects);
      if (raw.archiveBacklog.length) await db.archiveBacklog.bulkPut(raw.archiveBacklog);
      if (raw.tasks?.length) await db.tasks.bulkPut(raw.tasks);
      if (raw.timerSessions?.length) await db.timerSessions.bulkPut(raw.timerSessions);
      if (raw.strikeCounters?.length) await db.strikeCounters.bulkPut(raw.strikeCounters);
      if (raw.negotiateTrackers?.length) await db.negotiateTrackers.bulkPut(raw.negotiateTrackers);
      if (raw.dailySessions?.length) await db.dailySessions.bulkPut(raw.dailySessions);
      if (raw.compactedMemory) {
        await db.compactedMemory.put({ ...raw.compactedMemory, id: 'singleton' });
      }
      if (raw.reminders?.length) await db.reminders.bulkPut(raw.reminders);
      if (raw.dailyAutopsyLogs?.length) await db.dailyAutopsyLogs.bulkPut(raw.dailyAutopsyLogs);
      if (raw.ghostSyncEvents?.length) await db.ghostSyncEvents.bulkPut(raw.ghostSyncEvents);
      if (raw.constellationPoints?.length) {
        await db.constellationPoints.bulkPut(raw.constellationPoints);
      }
    }
  );

  return { ok: true };
}

export async function pruneOldSyncedGhostEvents(nowMs: number = Date.now()): Promise<void> {
  const cutoff = nowMs - 7 * 24 * 60 * 60 * 1000;
  const stale = await db.ghostSyncEvents
    .filter((e) => e.synced && e.timestamp < cutoff)
    .toArray();
  if (stale.length > 0) {
    await db.ghostSyncEvents.bulkDelete(stale.map((e) => e.id));
  }
}

export async function pruneLongTermDatabaseRecords(
  activeSessionId: string | null,
  nowMs: number = Date.now()
): Promise<{ prunedTimerIds: string[] }> {
  const [
    dailySessions,
    timerSessions,
    strikeCounters,
    negotiateTrackers,
    ghostSyncEvents,
    dailyAutopsyLogs,
  ] = await Promise.all([
    db.dailySessions.toArray(),
    db.timerSessions.toArray(),
    db.strikeCounters.toArray(),
    db.negotiateTrackers.toArray(),
    db.ghostSyncEvents.toArray(),
    db.dailyAutopsyLogs.toArray(),
  ]);

  const plan = computeLongTermRetentionPrunePlan({
    dailySessions,
    timerSessions,
    strikeCounters,
    negotiateTrackers,
    ghostSyncEvents,
    activeSessionId,
    nowMs,
  });
  const autopsyPrune = pruneOldDailyAutopsyLogs(dailyAutopsyLogs, nowMs);

  await db.transaction(
    'rw',
    [
      db.dailySessions,
      db.timerSessions,
      db.strikeCounters,
      db.negotiateTrackers,
      db.ghostSyncEvents,
      db.dailyAutopsyLogs,
    ],
    async () => {
      const ops: Promise<unknown>[] = [];
      if (plan.dailySessionIdsToDelete.length > 0) {
        ops.push(db.dailySessions.bulkDelete(plan.dailySessionIdsToDelete));
      }
      if (plan.timerSessionIdsToDelete.length > 0) {
        ops.push(db.timerSessions.bulkDelete(plan.timerSessionIdsToDelete));
      }
      if (plan.strikeKeysToDelete.length > 0) {
        ops.push(db.strikeCounters.bulkDelete(plan.strikeKeysToDelete));
      }
      if (plan.negotiateKeysToDelete.length > 0) {
        ops.push(db.negotiateTrackers.bulkDelete(plan.negotiateKeysToDelete));
      }
      if (plan.ghostEventIdsToDelete.length > 0) {
        ops.push(db.ghostSyncEvents.bulkDelete(plan.ghostEventIdsToDelete));
      }
      if (autopsyPrune.toDeleteIds.length > 0) {
        ops.push(db.dailyAutopsyLogs.bulkDelete(autopsyPrune.toDeleteIds));
      }
      if (ops.length > 0) {
        await Promise.all(ops);
      }
    }
  );
  return { prunedTimerIds: plan.timerSessionIdsToDelete };
}

export async function factoryResetAllData(): Promise<void> {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem('voidcat_standby_ping_schedule_v1');
      window.localStorage.removeItem('voidcat_task_reminders_v1');
      window.localStorage.removeItem('voidcat_notif_dedup_v1');
    }
  } catch {
    // ignore storage errors
  }
  await db.delete();
  await db.open();
  await initializeLocalDatabase();
}
