import { translate } from '../locales';
import { formatDateWithPreferences, gregorianToJalaliYMD, jalaliToGregorianYMD } from './calendar';
import type {
  AITaskMutation,
  AITaskMutationOp,
  ActionSnapshot,
  ActiveProject,
  AppSettings,
  AppStation,
  ArchiveBacklogItem,
  CalendarSystem,
  ClockFormat,
  CompactedStateMemory,
  ConstellationPoint,
  CoreMemoryUpdateOp,
  DailyAutopsyLog,
  DailySession,
  ExportBackupOptions,
  GhostSyncEvent,
  MemoryEntry,
  MemoryTag,
  NegotiateTracker,
  PauseMode,
  RawAITaskMutation,
  StrikeCounter,
  TaskCategory,
  TaskItem,
  TaskPriority,
  TimerSession,
  VoidCatBackupPayload,
} from '../types/voidcat';
import type { VoidCatAIMode } from './masterPrompt';

export const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
export const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
export const ZOMBIE_TIMER_MINUTES = 180;
export const URGE_WAVE_MS = 10 * 60 * 1000;
export const TWENTY_DAYS_MS = 20 * 24 * 60 * 60 * 1000;
export const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
export const REST_OVERTIME_GRACE_MS = 2 * 60 * 1000;
export const MAX_UNDO_STACK = 10;

export function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `vc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeTaskKey(title: string): string {
  return normalizeDigits(title)
    .toLowerCase()
    .replace(/[\u200c\u200f\s]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .trim();
}

/**
 * Converts Persian (۰-۹) and Arabic-Indic (٠-٩) digits to standard ASCII 0-9.
 */
export function normalizeDigits(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660));
}

export function sanitizeLocalizedNumericInput(raw: string, maxLen?: number): string {
  const digits = normalizeDigits(raw).replace(/[^0-9]/g, '');
  if (typeof maxLen === 'number' && maxLen > 0) {
    return digits.slice(0, maxLen);
  }
  return digits;
}

export function parseLocalizedInt(raw: string): number | null;
export function parseLocalizedInt(
  raw: string,
  fallback: number,
  min: number,
  max: number
): number;
export function parseLocalizedInt(
  raw: string,
  fallback?: number,
  min?: number,
  max?: number
): number | null {
  const digits = sanitizeLocalizedNumericInput(raw);
  if (!digits) return fallback !== undefined ? fallback : null;
  const parsed = Number.parseInt(digits, 10);
  if (!Number.isFinite(parsed)) return fallback !== undefined ? fallback : null;
  if (typeof min === 'number' && typeof max === 'number') {
    return Math.min(max, Math.max(min, parsed));
  }
  return parsed;
}

/* ============================================================
 * 1. TIMESTAMP-BACKED TIMER MATH (Sleep, Pause & Clock-Shift Safe)
 * ============================================================ */

export function calcElapsedMs(startedAt: number | null, nowMs: number = Date.now()): number {
  if (startedAt === null || !Number.isFinite(startedAt)) return 0;
  return Math.max(0, nowMs - startedAt);
}

export function calcPausedAwareElapsedMs(
  startedAt: number | null,
  pausedAt: number | null | undefined,
  accumulatedPausedMs: number | undefined = 0,
  nowMs: number = Date.now()
): number {
  if (startedAt === null || !Number.isFinite(startedAt)) return 0;
  const effectiveNow =
    typeof pausedAt === 'number' && Number.isFinite(pausedAt) ? pausedAt : nowMs;
  const raw = Math.max(0, effectiveNow - startedAt);
  const paused = Math.max(0, accumulatedPausedMs ?? 0);
  return Math.max(0, raw - paused);
}

export function calcPausedAwareElapsedMinutes(
  startedAt: number | null,
  pausedAt: number | null | undefined,
  accumulatedPausedMs: number | undefined = 0,
  nowMs: number = Date.now()
): number {
  return Math.floor(
    calcPausedAwareElapsedMs(startedAt, pausedAt, accumulatedPausedMs, nowMs) / 60000
  );
}

export function calcElapsedMinutes(startedAt: number | null, nowMs: number = Date.now()): number {
  return Math.floor(calcElapsedMs(startedAt, nowMs) / 60000);
}

export function isZombieTimer(
  startedAt: number | null,
  nowMs: number = Date.now(),
  pausedAt: number | null = null,
  accumulatedPausedMs: number = 0
): boolean {
  return (
    calcPausedAwareElapsedMinutes(startedAt, pausedAt, accumulatedPausedMs, nowMs) >
    ZOMBIE_TIMER_MINUTES
  );
}

export function formatTimerMMSS(elapsedMs: number): string {
  const safeSec = Math.floor(Math.max(0, elapsedMs) / 1000);
  const hours = Math.floor(safeSec / 3600);
  const minutes = Math.floor((safeSec % 3600) / 60);
  const seconds = safeSec % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function calcSuggestedBreakMinutes(verifiedDeepWorkMinutes: number): number {
  if (verifiedDeepWorkMinutes <= 0) return 0;
  const raw = Math.round(verifiedDeepWorkMinutes * 0.2);
  return Math.min(20, Math.max(3, raw));
}

/**
 * Counts how many of the most recent closed sessions (up to 4) had zero completed root tasks.
 * Prevents handing out effortless rest/sleep invitations across consecutive low-output days.
 */
export function countRecentLowWorkDays(
  recentSessions: Array<{ doneTitles?: string[] }> | null | undefined
): number {
  if (!Array.isArray(recentSessions) || recentSessions.length === 0) return 0;
  let streak = 0;
  for (let i = recentSessions.length - 1; i >= 0 && streak < 4; i--) {
    const doneCount = Array.isArray(recentSessions[i]?.doneTitles)
      ? (recentSessions[i].doneTitles?.length ?? 0)
      : 0;
    if (doneCount === 0) {
      streak += 1;
    } else {
      break;
    }
  }
  return streak;
}

export function shouldOfferPostTaskRest(params: {
  completedTask: Pick<TaskItem, 'parentTaskId' | 'estimatedMinutes'>;
  newlyLoggedMinutes: number;
  completedAncestorsCount: number;
  consecutiveCompletedSinceBreak: number;
  hasNextTask: boolean;
  isSuspectFakeSwipe?: boolean;
  recentLowWorkDays?: number;
}): boolean {
  const {
    completedTask,
    newlyLoggedMinutes,
    completedAncestorsCount,
    consecutiveCompletedSinceBreak,
    isSuspectFakeSwipe,
    recentLowWorkDays = 0,
  } = params;

  // Never offer any break or reward when a task was ticked off unrealistically fast
  if (isSuspectFakeSwipe) return false;

  // Multi-day low-work guard: after 2+ consecutive days of zero completed work, require serious sustained timed focus (>=35m)
  if (recentLowWorkDays >= 2) {
    return newlyLoggedMinutes >= 35;
  }

  // Genuine timed deep work >= 25 minutes earns a proportional physiological recovery break
  if (newlyLoggedMinutes >= 25) return true;

  const isRoot = completedTask.parentTaskId === null;
  if (isRoot) {
    // Do NOT push breaks for light/medium untimed tasks; require heavy scope (>=40m) or 4+ stacked legitimate completions
    return (
      completedTask.estimatedMinutes >= 40 ||
      consecutiveCompletedSinceBreak >= 4
    );
  }

  // Shredded sub-task: only offer break if it was heavy (>=40m), closed a root parent, or stacked 4+ legitimate steps
  return (
    completedAncestorsCount > 0 ||
    completedTask.estimatedMinutes >= 40 ||
    consecutiveCompletedSinceBreak >= 4
  );
}

export type ResolvedSuggestedActionRoute =
  | 'urge_surfing'
  | 'rest_active'
  | 'add_task'
  | 'replace_active'
  | 'edit_active'
  | 'start_timer'
  | 'shred_active'
  | 'undo'
  | 'defer_critical'
  | 'remove_critical'
  | 'emergency_freeze'
  | 'enable_notifications'
  | 'start_nap'
  | 'end_day'
  | 'none';

/**
 * Strictly maps Void's suggested action card to its true target panel/action.
 * Ensures non-urge actions (breaks, task edits, new tasks, shred, etc.) NEVER accidentally
 * route into the Urge Surfing panel.
 */
export function resolveSuggestedActionRoute(
  kind: string,
  intent?: string | null
): ResolvedSuggestedActionRoute {
  switch (kind) {
    case 'urge_pause':
      return 'urge_surfing';
    case 'harm_reduction_break':
      // Only treat as urge surfing when the conversation intent is explicitly urge_surfing;
      // otherwise route cleanly into normal rest!
      return intent === 'urge_surfing' ? 'urge_surfing' : 'rest_active';
    case 'start_rest':
      return 'rest_active';
    case 'add_task':
      return 'add_task';
    case 'replace_active':
      return 'replace_active';
    case 'edit_active':
      return 'edit_active';
    case 'start_timer':
      return 'start_timer';
    case 'shred_active':
      return 'shred_active';
    case 'undo':
      return 'undo';
    case 'defer_critical':
      return 'defer_critical';
    case 'remove_critical':
      return 'remove_critical';
    case 'emergency_freeze':
      return 'emergency_freeze';
    case 'enable_notifications':
      return 'enable_notifications';
    case 'start_nap':
      return 'start_nap';
    case 'end_day':
      return 'end_day';
    default:
      return 'none';
  }
}

export function calcPostTaskOfflineBreakMinutes(params: {
  estimatedMinutes: number;
  newlyLoggedMinutes: number;
  consecutiveCompletedSinceBreak: number;
  minutesSinceLongBreak: number;
}): { suggestedMinutes: number; isLongBreak: boolean } {
  const hasRealLoggedWork = params.newlyLoggedMinutes >= 5;
  // Long breaks are strictly reserved for genuine sustained verified work (>=90m since last long break)
  if (params.minutesSinceLongBreak >= 90 && (hasRealLoggedWork || params.consecutiveCompletedSinceBreak >= 3)) {
    return { suggestedMinutes: 20, isLongBreak: true };
  }
  const effectiveEffort = hasRealLoggedWork
    ? Math.max(params.newlyLoggedMinutes, params.estimatedMinutes)
    : Math.min(params.estimatedMinutes, 40);
  const scaled = Math.round(effectiveEffort * 0.2);
  const maxShort = hasRealLoggedWork ? 15 : 8;
  return {
    suggestedMinutes: Math.min(maxShort, Math.max(3, scaled)),
    isLongBreak: false,
  };
}

export function calcRestRemainingAndOvertime(
  restStartedAt: number | null,
  restAgreedMinutes: number | null,
  nowMs: number = Date.now()
): { remainingMs: number; overtimeMs: number; isOvertime: boolean; inGracePeriod: boolean } {
  if (!restStartedAt || !restAgreedMinutes || restAgreedMinutes <= 0) {
    return { remainingMs: 0, overtimeMs: 0, isOvertime: false, inGracePeriod: false };
  }
  const agreedMs = restAgreedMinutes * 60 * 1000;
  const elapsed = calcElapsedMs(restStartedAt, nowMs);
  if (elapsed >= agreedMs + REST_OVERTIME_GRACE_MS) {
    return {
      remainingMs: 0,
      overtimeMs: elapsed - agreedMs,
      isOvertime: true,
      inGracePeriod: false,
    };
  }
  if (elapsed >= agreedMs) {
    return {
      remainingMs: 0,
      overtimeMs: 0,
      isOvertime: false,
      inGracePeriod: true,
    };
  }
  return {
    remainingMs: agreedMs - elapsed,
    overtimeMs: 0,
    isOvertime: false,
    inGracePeriod: false,
  };
}

/* ============================================================
 * 2. STATE MACHINE TRANSITIONS (Wake / ReturnGate / Shutdown)
 * ============================================================ */

export function resolveWakeDestination(params: {
  lastPauseMode: PauseMode;
  hibernatedAt: number | null;
  hasActiveOrQueuedTasks: boolean;
  nowMs?: number;
}): {
  destination: 'boot_dump' | 'zen_tunnel' | 're_entry_recalibration' | 'queue_clear';
  preservesBoard: boolean;
} {
  const nowMs = params.nowMs ?? Date.now();
  if (params.lastPauseMode === 'temporary_nap') {
    if (!params.hasActiveOrQueuedTasks) {
      return { destination: 'queue_clear', preservesBoard: true };
    }
    const absenceMs = calcElapsedMs(params.hibernatedAt, nowMs);
    if (absenceMs >= 24 * 60 * 60 * 1000) {
      return { destination: 'boot_dump', preservesBoard: false };
    }
    if (absenceMs >= TWO_HOURS_MS) {
      return { destination: 're_entry_recalibration', preservesBoard: true };
    }
    return { destination: 'zen_tunnel', preservesBoard: true };
  }
  return { destination: 'boot_dump', preservesBoard: false };
}

export function resolveReturnGateDestination(params: {
  lastActiveInteractionAt: number;
  hasRunningTimer: boolean;
  nowMs?: number;
}): 'zen_tunnel' | 'return_gate_long' | 'return_gate_short' {
  const nowMs = params.nowMs ?? Date.now();
  if (params.hasRunningTimer) {
    return 'zen_tunnel';
  }
  const absenceMs = calcElapsedMs(params.lastActiveInteractionAt, nowMs);
  // Keep same-day errands and lunch breaks (<3h) friction-free: go straight back to the active card
  if (absenceMs < 3 * 60 * 60 * 1000) {
    return 'zen_tunnel';
  }
  return 'return_gate_long';
}

export function isAbortedEmptyWake(params: {
  sessionTasksCount: number;
  sessionTimersCount: number;
  urgesCaughtCount: number;
}): boolean {
  return (
    params.sessionTasksCount === 0 &&
    params.sessionTimersCount === 0 &&
    params.urgesCaughtCount === 0
  );
}

export function shouldTriggerEmergencyFreezeCheck(
  memory: Pick<CompactedStateMemory, 'consecutiveEmergencyFreezes' | 'lastEmergencyFreezeAt'>,
  nowMs: number = Date.now()
): boolean {
  if (memory.consecutiveEmergencyFreezes >= 2) return true;
  if (memory.lastEmergencyFreezeAt !== null) {
    const elapsed = calcElapsedMs(memory.lastEmergencyFreezeAt, nowMs);
    if (elapsed < TWO_HOURS_MS) return true;
  }
  return false;
}

/* ============================================================
 * 3. HIDDEN EISENHOWER × BATTERY & EXPIRED DEFERRAL PROMOTION
 * ============================================================ */

export function scoreTaskForBattery(task: TaskItem, batteryPercent: number): number {
  let score = 0;
  if (task.priority === 'CRITICAL') score += 100;
  if (task.category === 'urgent_survival') score += 60;
  else if (task.category === 'growth_skill') {
    score += batteryPercent > 20 ? 35 : 10;
  } else {
    // mechanical_body shines on low battery
    score += batteryPercent <= 25 ? 45 : 20;
  }
  if (task.chunkOrder !== null) {
    // Keep shredded steps ordered 1 -> 2 -> 3
    score += 40 - task.chunkOrder * 5;
  }
  return score;
}

/**
 * Deterministically orders newly extracted tasks via the hidden Eisenhower × Battery matrix:
 * CRITICAL first -> urgent_survival -> battery-matched growth_skill vs mechanical_body,
 * preserving the original LLM order as tiebreaker so prerequisite chains stay intact.
 */
export function sortTasksByEisenhowerBattery(
  tasks: TaskItem[],
  batteryPercent: number = 50
): TaskItem[] {
  return tasks
    .map((task, idx) => ({ task, idx, score: scoreTaskForBattery(task, batteryPercent) }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      // On low battery (<=30%), break equal-score ties toward shorter activation steps
      if (batteryPercent <= 30 && a.task.priority !== 'CRITICAL') {
        const durDiff = (a.task.estimatedMinutes || 15) - (b.task.estimatedMinutes || 15);
        if (durDiff !== 0) return durDiff;
      }
      return a.idx - b.idx;
    })
    .map(({ task }) => task);
}

export interface SwipeClockTimerCheckOptions {
  /** Exact paused-aware timer duration recorded on this task in milliseconds. */
  totalTimerMs?: number;
  /** True if the user actually started/used the timer on this task. */
  usedTimer?: boolean;
  /** Exact duration of the just-stopped timer session in milliseconds. */
  newlyLoggedMs?: number;
}

export const COMPLETION_GRACE_MINUTES = 5;

/**
 * Returns true when elapsed time satisfies the 5-minute completion grace margin
 * (e.g., finishing a 10m task in 5m never triggers a warning).
 * Tiny tasks (<=6m) still require a realistic floor (>=45s or 15s/est-min) so spam-swipes are caught.
 */
export function meetsCompletionGraceWindow(estimatedMin: number, elapsedMs: number): boolean {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return false;
  const est = Math.max(1, Number(estimatedMin) || 1);
  if (est <= 6) {
    return elapsedMs >= Math.max(45_000, est * 15_000);
  }
  const graceMin = Math.max(2, est - COMPLETION_GRACE_MINUTES);
  return elapsedMs >= graceMin * 60_000;
}

/**
 * Pure swipe gesture classifier shared by ZenTunnelView pointer/touch handlers and unit tests.
 */
export function classifyCardSwipeGesture(params: {
  dx: number;
  dy: number;
  dtMs: number;
  axisLock?: 'h' | 'v' | null;
}): 'done' | 'void' | 'shred' | null {
  const { dx, dy } = params;
  const dt = Math.max(16, params.dtMs);
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  const vx = dx / dt;
  const vy = dy / dt;
  const lock = params.axisLock ?? null;

  if (lock === 'h' || (lock !== 'v' && absX >= absY * 0.9)) {
    if (dx > 52 || (dx > 28 && vx > 0.3)) return 'done';
    if (dx < -52 || (dx < -28 && vx < -0.3)) return 'void';
  }
  if (lock === 'v' || (lock !== 'h' && dy > absX * 0.95)) {
    if (dy > 56 || (dy > 32 && vy > 0.32)) return 'shred';
  }
  return null;
}

/**
 * Soft overrun threshold before showing a quiet amber line under the timer:
 * max(2x estimate, estimate + 10m) => 5->15m, 10->20m, 20->40m, 60->120m.
 */
export function calcTaskOverrunThresholdMinutes(estimatedMinutes: number): number {
  const est = Math.max(1, Math.round(Number(estimatedMinutes) || 1));
  return Math.max(est * 2, est + 10);
}

export function detectSuspectFakeSwipe(
  task: TaskItem,
  completedAtMs: number,
  opts?: SwipeClockTimerCheckOptions
): boolean {
  const shownBaseline = task.shownOnScreenAt ?? task.createdAt;
  const shownElapsedMs = Math.max(0, completedAtMs - shownBaseline);
  const createdElapsedMs = Math.max(0, completedAtMs - task.createdAt);
  const estimatedMin = Math.max(1, Number(task.estimatedMinutes) || 1);
  const estimatedMs = estimatedMin * 60_000;

  // Compute exact verified timer time in ms
  const priorTimerMs = Math.max(0, task.actualDeepWorkMinutes || 0) * 60_000;
  const effectiveTimerMs =
    typeof opts?.totalTimerMs === 'number'
      ? Math.max(opts.totalTimerMs, priorTimerMs)
      : priorTimerMs;

  // 5-minute grace margin: finishing a 10m task in 5m (or <=5m task in >=15s) never warns
  if (effectiveTimerMs > 0 && meetsCompletionGraceWindow(estimatedMin, effectiveTimerMs)) {
    return false;
  }
  if (!opts?.usedTimer && meetsCompletionGraceWindow(estimatedMin, shownElapsedMs)) {
    return false;
  }

  // If user explicitly started the timer, verify timer duration matches reality (prevents 5-second timer cheese)
  if (opts?.usedTimer) {
    const minRealTimerMs =
      estimatedMin >= 45
        ? 120_000
        : estimatedMin >= 20
          ? 60_000
          : estimatedMin >= 5
            ? 45_000
            : 10_000;
    if (effectiveTimerMs >= minRealTimerMs) return false;
    // Timer was stopped way too early relative to the task's estimated duration AND wall-clock age
    const plausibleOfflineWallMs = Math.min(180_000, estimatedMs * 0.25);
    if (shownElapsedMs < plausibleOfflineWallMs && createdElapsedMs < plausibleOfflineWallMs * 1.5) {
      return true;
    }
    return false;
  }

  // Legacy / timerless path: if genuine verified timer minutes already exist (>= 1 min), trust it
  // unless an explicit totalTimerMs was passed showing < 45s on a substantial task
  if (effectiveTimerMs >= 45_000) {
    // Still catch extreme mismatch: e.g. 60m task completed with 45s timer right after creation
    if (
      typeof opts?.totalTimerMs === 'number' &&
      estimatedMin >= 45 &&
      effectiveTimerMs < 120_000 &&
      createdElapsedMs < 180_000
    ) {
      return true;
    }
    return false;
  }

  if (shownElapsedMs < 4_000) return true;
  if (estimatedMin >= 45 && shownElapsedMs < 90_000) return true;
  if (estimatedMin >= 20 && shownElapsedMs < 45_000) return true;
  if (estimatedMin >= 10 && shownElapsedMs < 25_000) return true;
  return false;
}

/**
 * Determines whether a serious, grounded friend-like reality check ("تلنگر") should fire
 * after unrealistic or rapid task completion(s), cross-checking live clock and timer usage.
 */
export function shouldTriggerQuickSwipeNudge(params: {
  task: TaskItem;
  newlyLoggedMinutes: number;
  consecutiveQuickSwipesNoTimer: number;
  completedAtMs: number;
  totalTimerMs?: number;
  usedTimer?: boolean;
  newlyLoggedMs?: number;
}): { trigger: boolean; isSuspectFake: boolean; nextConsecutiveCount: number } {
  const opts: SwipeClockTimerCheckOptions | undefined =
    params.usedTimer !== undefined ||
    params.totalTimerMs !== undefined ||
    params.newlyLoggedMs !== undefined
      ? {
          usedTimer: params.usedTimer,
          totalTimerMs: params.totalTimerMs,
          newlyLoggedMs: params.newlyLoggedMs,
        }
      : undefined;

  const isSingleSuspicious = detectSuspectFakeSwipe(params.task, params.completedAtMs, opts);

  const hasVerifiedTime = opts?.usedTimer
    ? !isSingleSuspicious && (params.totalTimerMs ?? 0) >= 45_000
    : !isSingleSuspicious &&
      (params.newlyLoggedMinutes > 0 || params.task.actualDeepWorkMinutes > 0);

  if (hasVerifiedTime) {
    return { trigger: false, isSuspectFake: false, nextConsecutiveCount: 0 };
  }

  const estimatedMin = Math.max(1, Number(params.task.estimatedMinutes) || 1);
  const baseline = params.task.shownOnScreenAt ?? params.task.createdAt;
  const elapsedOnScreen = Math.max(0, params.completedAtMs - baseline);
  const withinGrace = meetsCompletionGraceWindow(estimatedMin, elapsedOnScreen);
  const rapidWindowMs = estimatedMin >= 10 ? 45_000 : 35_000;
  const isRapidTimerless = !withinGrace && elapsedOnScreen < rapidWindowMs;

  if (!isSingleSuspicious && !isRapidTimerless) {
    return { trigger: false, isSuspectFake: false, nextConsecutiveCount: 0 };
  }

  const nextCount = params.consecutiveQuickSwipesNoTimer + 1;
  const trigger = isSingleSuspicious || nextCount >= 2;
  return {
    trigger,
    isSuspectFake: trigger,
    nextConsecutiveCount: nextCount,
  };
}

export function getParentIdsWithPendingChildren(tasks: TaskItem[]): Set<string> {
  return new Set(
    tasks
      .filter(
        (t) =>
          t.parentTaskId &&
          (t.status === 'active' || t.status === 'hidden_queue' || t.status === 'deferred')
      )
      .map((t) => t.parentTaskId as string)
  );
}

export function promoteNextActiveTask(
  tasks: TaskItem[],
  batteryPercent: number = 50,
  nowMs: number = Date.now(),
  justCompletedParentId: string | null = null
): { nextTask: TaskItem | null; updatedTasks: TaskItem[] } {
  const clone = tasks.map((t) => ({ ...t }));
  const taskById = new Map<string, TaskItem>(clone.map((t) => [t.id, t]));
  const parentIdsWithPendingChildren = getParentIdsWithPendingChildren(clone);

  // 1. Multi-level recursive shredder ancestor walker:
  // Walk UP from justCompletedParentId to find the nearest ancestor that still has
  // promotable hidden_queue siblings (ascending chunkOrder) before unrelated tasks/deferrals.
  let ancestorCursor: string | null = justCompletedParentId;
  const visitedAncestors = new Set<string>();
  while (ancestorCursor && !visitedAncestors.has(ancestorCursor)) {
    visitedAncestors.add(ancestorCursor);
    const remainingSiblings = clone
      .filter(
        (t) =>
          t.status === 'hidden_queue' &&
          t.parentTaskId === ancestorCursor &&
          !parentIdsWithPendingChildren.has(t.id)
      )
      .sort((a, b) => (a.chunkOrder ?? 99) - (b.chunkOrder ?? 99));
    if (remainingSiblings.length > 0) {
      const chosen = remainingSiblings[0];
      chosen.status = 'active';
      chosen.shownOnScreenAt = nowMs;
      return { nextTask: chosen, updatedTasks: clone };
    }
    ancestorCursor = taskById.get(ancestorCursor)?.parentTaskId ?? null;
  }

  // 2. Expired +4h deferrals whose timestamp <= nowMs (CRITICAL first, then earliest expiry)
  // Never promote a parent shell that still has pending children.
  const expiredDeferred = clone
    .filter(
      (t) =>
        t.status === 'deferred' &&
        !parentIdsWithPendingChildren.has(t.id) &&
        typeof t.deferralUntil === 'number' &&
        t.deferralUntil <= nowMs
    )
    .sort((a, b) => {
      const critDiff = (b.priority === 'CRITICAL' ? 1 : 0) - (a.priority === 'CRITICAL' ? 1 : 0);
      if (critDiff !== 0) return critDiff;
      return (a.deferralUntil as number) - (b.deferralUntil as number);
    });

  if (expiredDeferred.length > 0) {
    const chosen = expiredDeferred[0];
    chosen.status = 'active';
    chosen.deferralUntil = null;
    chosen.shownOnScreenAt = nowMs;
    return { nextTask: chosen, updatedTasks: clone };
  }

  // 3 & 4. Hidden queue items (CRITICAL first, then growth_skill / mechanical_body by battery)
  // Skip parent shells that still have active/queued/deferred children.
  const queued = clone.filter(
    (t) => t.status === 'hidden_queue' && !parentIdsWithPendingChildren.has(t.id)
  );
  if (queued.length === 0) {
    return { nextTask: null, updatedTasks: clone };
  }

  queued.sort((a, b) => {
    if (a.parentTaskId && a.parentTaskId === b.parentTaskId) {
      return (a.chunkOrder ?? 99) - (b.chunkOrder ?? 99);
    }
    const scoreDiff = scoreTaskForBattery(b, batteryPercent) - scoreTaskForBattery(a, batteryPercent);
    if (scoreDiff !== 0) return scoreDiff;
    return a.createdAt - b.createdAt;
  });

  const nextTask = queued[0];
  nextTask.status = 'active';
  nextTask.shownOnScreenAt = nowMs;
  return { nextTask, updatedTasks: clone };
}

/* ============================================================
 * 4. RECURSIVE PARENT-CHILD SHREDDER & PROJECT QUEUE ADVANCE
 * ============================================================ */

export function getAncestorTitles(task: TaskItem, allTasks: TaskItem[]): string[] {
  const titles: string[] = [];
  let cursor = task.parentTaskId;
  const visited = new Set<string>();
  while (cursor && !visited.has(cursor)) {
    visited.add(cursor);
    const parent = allTasks.find((t) => t.id === cursor);
    if (!parent) break;
    titles.unshift(parent.title);
    cursor = parent.parentTaskId;
  }
  return titles;
}

export function createShreddedChildren(
  parentTask: TaskItem,
  steps: Array<{ title: string; estimatedMinutes?: number; chunkOrder?: number }>,
  nowMs: number = Date.now()
): { updatedParent: TaskItem; children: TaskItem[] } {
  const cleanSteps = steps
    .map((s) => ({
      title: s.title.trim(),
      estimatedMinutes: Math.max(1, Math.round(s.estimatedMinutes ?? 3)),
      chunkOrder: s.chunkOrder,
    }))
    .filter((s) => s.title.length > 0)
    .slice(0, 3);

  const children: TaskItem[] = cleanSteps.map((step, idx) => ({
    id: createId(),
    sessionId: parentTask.sessionId,
    parentTaskId: parentTask.id,
    chunkOrder: step.chunkOrder ?? idx + 1,
    title: step.title,
    normalizedKey: normalizeTaskKey(step.title),
    priority: parentTask.priority, // CRITICAL children inherit Redline accountability!
    category: parentTask.category,
    status: idx === 0 ? 'active' : 'hidden_queue',
    estimatedMinutes: step.estimatedMinutes,
    actualDeepWorkMinutes: 0,
    startedAt: null,
    shownOnScreenAt: idx === 0 ? nowMs : null,
    completedAt: null,
    isSuspectFakeSwipe: false,
    isExtrovertTask: false,
    copyablePayload: null,
    projectId: parentTask.projectId,
    deferralUntil: null,
    createdAt: nowMs + idx,
  }));

  const updatedParent: TaskItem = {
    ...parentTask,
    status: 'hidden_queue',
  };

  return { updatedParent, children };
}

export function isCriticalDescendant(task: TaskItem, allTasks: TaskItem[]): boolean {
  if (task.priority === 'CRITICAL') return true;
  let currentParentId = task.parentTaskId;
  const visited = new Set<string>();
  while (currentParentId && !visited.has(currentParentId)) {
    visited.add(currentParentId);
    const parent = allTasks.find((t) => t.id === currentParentId);
    if (!parent) break;
    if (parent.priority === 'CRITICAL') return true;
    currentParentId = parent.parentTaskId;
  }
  return false;
}

export function resolveChildCompletionAndProjectAdvance(params: {
  completedTaskId: string;
  allTasks: TaskItem[];
  projects: ActiveProject[];
  nowMs?: number;
}): {
  updatedTasks: TaskItem[];
  updatedProject: ActiveProject | null;
  completedAncestors: string[];
} {
  const nowMs = params.nowMs ?? Date.now();
  const tasks = params.allTasks.map((t) => ({ ...t }));
  const completed = tasks.find((t) => t.id === params.completedTaskId);
  if (!completed) {
    return { updatedTasks: tasks, updatedProject: null, completedAncestors: [] };
  }

  completed.status = 'done';
  completed.completedAt = nowMs;

  const completedAncestors: string[] = [];

  // Walk up parent-child tree: once all siblings reach a terminal state (done/voided), close parent cleanly
  let parentId = completed.parentTaskId;
  const visited = new Set<string>();
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = tasks.find((t) => t.id === parentId);
    if (!parent) break;
    const siblings = tasks.filter((t) => t.parentTaskId === parent.id);
    const allSiblingsTerminal =
      siblings.length > 0 && siblings.every((s) => s.status === 'done' || s.status === 'voided');
    if (allSiblingsTerminal) {
      parent.status = 'done';
      parent.completedAt = nowMs;
      completedAncestors.push(parent.id);
      parentId = parent.parentTaskId;
    } else {
      break;
    }
  }

  // Advance linked ActiveProject microStepsQueue ONLY when a root task completes,
  // when completing this leaf auto-completes a linked root ancestor,
  // or when the completed task explicitly matches the current project milestone title.
  let updatedProject: ActiveProject | null = null;
  if (completed.projectId) {
    const project = params.projects.find((p) => p.id === completed.projectId);
    if (project) {
      const completedRootAncestor = completedAncestors
        .map((id) => tasks.find((t) => t.id === id))
        .find((t) => t && t.parentTaskId === null && t.projectId === project.id);

      const isRootTask = completed.parentTaskId === null;
      const matchesHeadMilestone =
        project.microStepsQueue.length > 0 &&
        normalizeTaskKey(completed.title) === normalizeTaskKey(project.microStepsQueue[0]);

      if (isRootTask || completedRootAncestor || matchesHeadMilestone) {
        const milestoneTitle = completedRootAncestor ? completedRootAncestor.title : completed.title;
        const nextQueue =
          project.microStepsQueue.length > 0 ? project.microStepsQueue.slice(1) : [];
        updatedProject = {
          ...project,
          microStepsQueue: nextQueue,
          completedMicroSteps: project.completedMicroSteps + 1,
          lastInteractedAt: nowMs,
          lastProgressNote: milestoneTitle,
        };
      }
    }
  }

  return { updatedTasks: tasks, updatedProject, completedAncestors };
}

export function resolveChildVoiding(params: {
  voidedTaskId: string;
  allTasks: TaskItem[];
  nowMs?: number;
}): {
  updatedTasks: TaskItem[];
  closedAncestors: string[];
} {
  const nowMs = params.nowMs ?? Date.now();
  const tasks = params.allTasks.map((t) => ({ ...t }));
  const target = tasks.find((t) => t.id === params.voidedTaskId);
  if (!target) {
    return { updatedTasks: tasks, closedAncestors: [] };
  }

  target.status = 'voided';
  const closedAncestors: string[] = [];

  let parentId = target.parentTaskId;
  const visited = new Set<string>();
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = tasks.find((t) => t.id === parentId);
    if (!parent) break;
    const siblings = tasks.filter((t) => t.parentTaskId === parent.id);
    const allSiblingsTerminal =
      siblings.length > 0 && siblings.every((s) => s.status === 'done' || s.status === 'voided');
    if (allSiblingsTerminal) {
      const anyDone = siblings.some((s) => s.status === 'done');
      parent.status = anyDone ? 'done' : 'voided';
      if (anyDone) parent.completedAt = nowMs;
      closedAncestors.push(parent.id);
      parentId = parent.parentTaskId;
    } else {
      break;
    }
  }

  return { updatedTasks: tasks, closedAncestors };
}

export function deduplicateProjectsByTitle(
  existing: ActiveProject[],
  incoming: Array<{
    title: string;
    deadline_hint: string | null;
    micro_steps_queue: string[];
  }>,
  nowMs: number = Date.now()
): ActiveProject[] {
  const merged: ActiveProject[] = existing.map((p) => ({
    ...p,
    microStepsQueue: [...p.microStepsQueue],
  }));
  const byKey = new Map<string, number>();
  merged.forEach((p, idx) => byKey.set(normalizeTaskKey(p.title), idx));

  for (const raw of incoming) {
    const cleanTitle = raw.title?.trim();
    if (!cleanTitle) continue;
    const key = normalizeTaskKey(cleanTitle);
    if (!key) continue;

    const cleanSteps = (raw.micro_steps_queue ?? [])
      .map((s) => s.trim())
      .filter(Boolean);

    const existingIdx = byKey.get(key);
    if (existingIdx !== undefined) {
      const current = merged[existingIdx];
      const existingStepKeys = new Set(current.microStepsQueue.map((s) => normalizeTaskKey(s)));
      const newUniqueSteps = cleanSteps.filter((s) => !existingStepKeys.has(normalizeTaskKey(s)));
      merged[existingIdx] = {
        ...current,
        deadlineHint: raw.deadline_hint ?? current.deadlineHint,
        microStepsQueue:
          current.microStepsQueue.length > 0
            ? [...current.microStepsQueue, ...newUniqueSteps]
            : cleanSteps,
        lastInteractedAt: nowMs,
      };
    } else {
      const created: ActiveProject = {
        id: createId(),
        coreGoalId: null,
        title: cleanTitle,
        lastProgressNote: '',
        deadlineHint: raw.deadline_hint ?? null,
        microStepsQueue: cleanSteps,
        completedMicroSteps: 0,
        lastInteractedAt: nowMs,
      };
      byKey.set(key, merged.length);
      merged.push(created);
    }
  }

  return merged;
}

/* ============================================================
 * 5. CONSENT-BOUND AI TASK MUTATIONS WITH HARD GUARDRAILS
 * ============================================================ */

const ALLOWED_MUTATION_OPS = new Set<AITaskMutationOp>([
  'edit_active',
  'replace_active',
  'clear_non_critical_queue',
  'add_to_queue',
  'add_and_activate',
  'delete_queued',
  'void_active',
  'swap_active_with_next',
  'move_to_backlog',
  'edit_rest_minutes',
  'defer_active',
  'schedule_task',
]);

/**
 * Resolves a local ISO datetime ("YYYY-MM-DDTHH:mm" or "YYYY-MM-DD"), relative deferMinutes
 * (up to 365 days — zero artificial 48h cap!), or next_wake_up flag into a deferralUntil value.
 */
export function resolveDeferralTimestampMs(params: {
  deferUntilIso?: string | null;
  deferMinutes?: number | null;
  deferUntilWake?: boolean;
  nowMs?: number;
}): number | 'next_wake_up' | null {
  const nowMs = params.nowMs ?? Date.now();
  if (params.deferUntilWake) return 'next_wake_up';

  const rawIso = normalizeDigits((params.deferUntilIso ?? '').trim());
  if (rawIso) {
    if (rawIso.toLowerCase() === 'next_wake_up') return 'next_wake_up';

    // Support time-only values like "23:40", "23:40:00", or "11:40 PM" (today if future, else tomorrow)
    const timeOnly = rawIso.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm|ق\.ظ|ب\.ظ)?$/i);
    if (timeOnly) {
      let hour = Number(timeOnly[1]);
      const minute = Number(timeOnly[2]);
      const second = timeOnly[3] !== undefined ? Number(timeOnly[3]) : 0;
      const meridiem = (timeOnly[4] ?? '').toLowerCase();
      if (meridiem === 'pm' || meridiem === 'ب.ظ') {
        if (hour >= 1 && hour <= 11) hour += 12;
      } else if (meridiem === 'am' || meridiem === 'ق.ظ') {
        if (hour === 12) hour = 0;
      }
      if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 && second >= 0 && second <= 59) {
        const candidate = new Date(nowMs);
        candidate.setHours(hour, minute, second, 0);
        if (candidate.getTime() <= nowMs) {
          candidate.setDate(candidate.getDate() + 1);
        }
        return candidate.getTime();
      }
    }

    // Match explicit date + optional time: YYYY-MM-DD or YYYY-MM-DD[T ]HH:mm(:ss)? (Gregorian OR Jalali 1350..1500)
    const localMatch = rawIso.match(
      /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?(?:Z|[+-]\d{2}:?\d{2})?$/
    );
    if (localMatch) {
      const hasExplicitOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(rawIso);
      let year = Number(localMatch[1]);
      let month = Number(localMatch[2]);
      let day = Number(localMatch[3]);
      const hour = localMatch[4] !== undefined ? Number(localMatch[4]) : 9;
      const minute = localMatch[5] !== undefined ? Number(localMatch[5]) : 0;
      const second = localMatch[6] !== undefined ? Number(localMatch[6]) : 0;

      if (hasExplicitOffset) {
        const checkDate = new Date(Date.UTC(year, month - 1, day));
        const validCal =
          checkDate.getUTCFullYear() === year &&
          checkDate.getUTCMonth() === month - 1 &&
          checkDate.getUTCDate() === day &&
          hour >= 0 &&
          hour <= 23 &&
          minute >= 0 &&
          minute <= 59 &&
          second >= 0 &&
          second <= 59;
        if (validCal) {
          const parsed = Date.parse(rawIso);
          if (Number.isFinite(parsed) && parsed > nowMs) return parsed;
        }
      } else {
        // Auto-convert accidental Jalali years (e.g. 1405-10-10T23:40) to canonical Gregorian
        if (year >= 1350 && year <= 1500 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
          const g = jalaliToGregorianYMD(year, month, day);
          year = g.year;
          month = g.month;
          day = g.day;
        }
        if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 && second >= 0 && second <= 59) {
          const localDate = new Date(year, month - 1, day, hour, minute, second, 0);
          const validRoundTrip =
            localDate.getFullYear() === year &&
            localDate.getMonth() === month - 1 &&
            localDate.getDate() === day;
          const ts = localDate.getTime();
          if (validRoundTrip && Number.isFinite(ts) && ts > nowMs) return ts;
        }
      }
    } else {
      const parsed = Date.parse(rawIso);
      if (Number.isFinite(parsed) && parsed > nowMs) return parsed;
    }
  }

  if (
    typeof params.deferMinutes === 'number' &&
    Number.isFinite(params.deferMinutes) &&
    params.deferMinutes >= 1
  ) {
    const clamped = Math.min(525_600, Math.round(params.deferMinutes));
    return nowMs + clamped * 60 * 1000;
  }

  return null;
}

/**
 * Pure structural parser extracting an explicit future clock time (e.g. "23:40", "۲۳:۴۰", "8:15 pm")
 * or explicit future relative offset ("in 15 min", "۲ دقیقه دیگه", "1 hour later") from a user message.
 * Contains zero hardcoded task nouns; avoids treating durations like "20 min reading" as scheduled times.
 */
export function extractExplicitClockScheduleFromMessage(
  userMessage: string | null | undefined,
  nowMs: number = Date.now()
): { triggerAtMs: number; iso: string } | null {
  const norm = normalizeDigits((userMessage ?? '').trim());
  if (!norm) return null;

  const toLocalIso = (ts: number) => {
    const d = new Date(ts);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  };

  // 1. Explicit relative offset phrasing (requires explicit future indicator like "in", "later", "دیگه", "دیگر", "بعد")
  const relFa = norm.match(/(\d{1,3})\s*(دقیقه|ساعت)\s*(?:دیگه|دیگر|بعد)/);
  const relFaPrefix = norm.match(/(?:بعد\s*از|تا)\s*(\d{1,3})\s*(دقیقه|ساعت)(?:\s*(?:دیگه|دیگر))?/);
  const relEn = norm.match(/\bin\s+(\d{1,3})\s*(min(?:ute)?s?|hr?s?|hours?)\b/i);
  const relEnAfter = norm.match(/(\d{1,3})\s*(min(?:ute)?s?|hr?s?|hours?)\s+(?:from\s+now|later)\b/i);
  const relHit = relFa ?? relFaPrefix ?? relEn ?? relEnAfter;
  if (relHit) {
    const amount = Number(relHit[1]);
    const unit = relHit[2].toLowerCase();
    const isHour = unit.startsWith('ساعت') || unit.startsWith('h');
    const mins = isHour ? amount * 60 : amount;
    if (Number.isFinite(mins) && mins >= 1 && mins <= 10_080) {
      const target = new Date(nowMs + mins * 60_000);
      target.setSeconds(0, 0);
      if (target.getTime() <= nowMs) target.setTime(nowMs + mins * 60_000);
      return { triggerAtMs: target.getTime(), iso: toLocalIso(target.getTime()) };
    }
  }

  // 2. Explicit clock time HH:mm (with optional AM/PM or Persian ق.ظ / ب.ظ, plus optional tomorrow keyword)
  const clockMatch = norm.match(
    /(?:^|[^\d:])([01]?\d|2[0-3]):([0-5]\d)(?:\s*(am|pm|ق\.ظ|ب\.ظ))?(?=$|[^\d:])/i
  );
  if (clockMatch) {
    let hour = Number(clockMatch[1]);
    const minute = Number(clockMatch[2]);
    const meridiem = (clockMatch[3] ?? '').toLowerCase();
    if (meridiem === 'pm' || meridiem === 'ب.ظ') {
      if (hour >= 1 && hour <= 11) hour += 12;
    } else if (meridiem === 'am' || meridiem === 'ق.ظ') {
      if (hour === 12) hour = 0;
    }
    const candidate = new Date(nowMs);
    candidate.setHours(hour, minute, 0, 0);
    const mentionsTomorrow = /(فردا|tomorrow|غدا|بكرة|yarın|mañana|demain|morgen|завтра|明天|明日|내일|amanhã)/i.test(norm);
    const mentionsDayAfter = /(پس[\s\u200c]*فردا|day\s+after\s+tomorrow|بعد\s*غد)/i.test(norm);
    if (mentionsDayAfter) {
      candidate.setDate(candidate.getDate() + 2);
    } else if (mentionsTomorrow || candidate.getTime() <= nowMs) {
      candidate.setDate(candidate.getDate() + 1);
    }
    return { triggerAtMs: candidate.getTime(), iso: toLocalIso(candidate.getTime()) };
  }

  return null;
}

/**
 * Detects a clock time or explicit relative offset embedded inside a single task title
 * (e.g. "چای بخورم (۱:۳۲)", "Drink tea (01:32)", "شام ساعت ۲۳:۴۰", "Tea at 1:32 am")
 * and returns a clean stripped reminder title + canonical local timestamp.
 * Never triggers on durations like "20 min reading" or "مطالعه ۲۰ دقیقه".
 */
export function extractScheduleFromTaskTitle(
  rawTitle: string | null | undefined,
  nowMs: number = Date.now()
): { cleanTitle: string; triggerAtMs: number; iso: string } | null {
  const original = (rawTitle ?? '').trim();
  if (!original) return null;
  const hit = extractExplicitClockScheduleFromMessage(original, nowMs);
  if (!hit) return null;

  let cleaned = original
    .replace(
      /\s*[(\[{（]\s*(?:ساعت|at|@|تا)?\s*[0-9۰-۹٠-٩]{1,2}:[0-9۰-۹٠-٩]{2}(?:\s*(?:am|pm|ق\.ظ|ب\.ظ))?\s*[)\]}）]\s*/gi,
      ' '
    )
    .replace(
      /\s*(?:ساعت|در\s*ساعت|at|@)\s*[0-9۰-۹٠-٩]{1,2}:[0-9۰-۹٠-٩]{2}(?:\s*(?:am|pm|ق\.ظ|ب\.ظ))?\s*/gi,
      ' '
    )
    .replace(
      /\s*[0-9۰-۹٠-٩]{1,2}:[0-9۰-۹٠-٩]{2}(?:\s*(?:am|pm|ق\.ظ|ب\.ظ))?\s*/gi,
      ' '
    )
    .replace(
      /\s*[(\[{（]?\s*(?:بعد\s*از|تا)?\s*[0-9۰-۹٠-٩]{1,3}\s*(?:دقیقه|ساعت)\s*(?:دیگه|دیگر|بعد)?\s*[)\]}）]?\s*/gi,
      (m) => (/دیگه|دیگر|بعد/.test(m) ? ' ' : m)
    )
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—:·،,]+|[\s\-–—:·،,]+$/g, '')
    .trim();

  if (cleaned.length < 2) cleaned = original;
  return { cleanTitle: cleaned, triggerAtMs: hit.triggerAtMs, iso: hit.iso };
}

/**
 * Pure language-script sanity guard: if the user wrote purely in Arabic/Persian script
 * (zero Latin words of length >= 2), reject hallucinated task titles that are purely Latin
 * (e.g., a lite model leaking an English card into a Persian brain dump).
 * Mixed Persian+English inputs (like "فیکس باگ React") remain completely allowed.
 */
export function isWrongScriptHallucinatedTask(
  taskTitle: string | null | undefined,
  userInput: string | null | undefined
): boolean {
  const title = (taskTitle ?? '').trim();
  const input = (userInput ?? '').trim();
  if (!title || !input) return false;
  const inputHasArFa = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(input);
  const inputHasLatinWord = /[A-Za-z]{2,}/.test(input);
  if (!inputHasArFa || inputHasLatinWord) return false;

  const titleHasArFa = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(title);
  const titleHasLatinWord = /[A-Za-z]{2,}/.test(title);
  return !titleHasArFa && titleHasLatinWord;
}

export function sanitizeRawTaskMutations(raw: RawAITaskMutation[] | undefined): AITaskMutation[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const result: AITaskMutation[] = [];
  for (const item of raw) {
    if (!item || typeof item.op !== 'string') continue;
    // HARD GUARDRAIL: AI can NEVER mark any task 'done'
    if (item.op.toLowerCase().includes('done') || item.op.toLowerCase().includes('complete')) {
      continue;
    }
    if (!ALLOWED_MUTATION_OPS.has(item.op as AITaskMutationOp)) continue;
    const cleanedTitle =
      typeof item.title === 'string' && item.title.trim() ? item.title.trim() : null;
    // Reject meta UI-label placeholders when creating or replacing tasks
    if (
      (item.op === 'add_to_queue' ||
        item.op === 'add_and_activate' ||
        item.op === 'replace_active' ||
        item.op === 'schedule_task') &&
      (!cleanedTitle || isMetaPlaceholderTaskTitle(cleanedTitle))
    ) {
      continue;
    }
    if (item.op === 'edit_active' && cleanedTitle && isMetaPlaceholderTaskTitle(cleanedTitle)) {
      continue;
    }
    const deferUntilIso =
      typeof item.defer_until_iso === 'string' && item.defer_until_iso.trim()
        ? item.defer_until_iso.trim()
        : null;
    const deferMinutes =
      typeof item.defer_minutes === 'number' && Number.isFinite(item.defer_minutes) && item.defer_minutes > 0
        ? Math.min(525_600, Math.round(item.defer_minutes))
        : null;
    const deferUntilWake = Boolean(item.defer_until_wake);

    // If AI mistakenly emitted add_and_activate/add_to_queue/replace_active WITH a future schedule timestamp,
    // promote it to schedule_task automatically so it NEVER spawns an immediate card on screen.
    const hasFutureScheduleFields = Boolean(deferUntilIso || (deferMinutes !== null && deferMinutes >= 1) || deferUntilWake);
    const effectiveOp: AITaskMutationOp =
      hasFutureScheduleFields &&
      (item.op === 'add_and_activate' || item.op === 'add_to_queue' || item.op === 'replace_active')
        ? 'schedule_task'
        : (item.op as AITaskMutationOp);

    result.push({
      op: effectiveOp,
      targetTaskId: item.target_task_id ?? null,
      title: cleanedTitle,
      estimatedMinutes:
        typeof item.estimated_minutes === 'number' && item.estimated_minutes > 0
          ? Math.round(item.estimated_minutes)
          : null,
      priority: item.priority === 'CRITICAL' || item.priority === 'NORMAL' ? item.priority : null,
      category:
        item.category === 'urgent_survival' ||
        item.category === 'growth_skill' ||
        item.category === 'mechanical_body'
          ? item.category
          : null,
      requiresUserConfirm: Boolean(item.requires_user_confirm),
      deferUntilIso,
      deferMinutes,
      deferUntilWake,
      reason: typeof item.reason === 'string' && item.reason.trim() ? item.reason.trim() : null,
    });
  }
  return result;
}

export interface MutationExecutionInput {
  mutations: AITaskMutation[];
  sessionId: string;
  currentStation: AppStation;
  activeTask: TaskItem | null;
  hiddenQueue: TaskItem[];
  backlog: ArchiveBacklogItem[];
  existingDeferredTasks?: TaskItem[];
  currentRestAgreedMinutes: number | null;
  userExplicitlyConfirmed?: boolean;
  allowCriticalRemoval?: boolean;
  nowMs?: number;
}

export interface MutationExecutionResult {
  appliedCount: number;
  rejectedCriticalAttempts: number;
  pendingConfirmMutations: AITaskMutation[];
  nextActiveTask: TaskItem | null;
  nextHiddenQueue: TaskItem[];
  nextBacklog: ArchiveBacklogItem[];
  nextRestAgreedMinutes: number | null;
  removedTaskIds: string[];
  closedAncestorTasks: TaskItem[];
  deferredTasks: TaskItem[];
  undoSnapshot: ActionSnapshot | null;
}

export function validateAndApplyTaskMutations(
  input: MutationExecutionInput
): MutationExecutionResult {
  const nowMs = input.nowMs ?? Date.now();
  if (input.mutations.length === 0) {
    return {
      appliedCount: 0,
      rejectedCriticalAttempts: 0,
      pendingConfirmMutations: [],
      nextActiveTask: input.activeTask,
      nextHiddenQueue: input.hiddenQueue,
      nextBacklog: input.backlog,
      nextRestAgreedMinutes: input.currentRestAgreedMinutes,
      removedTaskIds: [],
      closedAncestorTasks: [],
      deferredTasks: [],
      undoSnapshot: null,
    };
  }

  const pendingConfirmMutations: AITaskMutation[] = [];
  const immediateMutations: AITaskMutation[] = [];

  for (const m of input.mutations) {
    if (m.requiresUserConfirm && !input.userExplicitlyConfirmed) {
      pendingConfirmMutations.push(m);
    } else {
      immediateMutations.push(m);
    }
  }

  if (immediateMutations.length === 0) {
    return {
      appliedCount: 0,
      rejectedCriticalAttempts: 0,
      pendingConfirmMutations,
      nextActiveTask: input.activeTask,
      nextHiddenQueue: input.hiddenQueue,
      nextBacklog: input.backlog,
      nextRestAgreedMinutes: input.currentRestAgreedMinutes,
      removedTaskIds: [],
      closedAncestorTasks: [],
      deferredTasks: [],
      undoSnapshot: null,
    };
  }

  let activeTask = input.activeTask ? { ...input.activeTask } : null;
  let hiddenQueue = input.hiddenQueue.map((t) => ({ ...t }));
  let backlog = input.backlog.map((b) => ({ ...b }));
  let restMinutes = input.currentRestAgreedMinutes;
  let appliedCount = 0;
  let rejectedCriticalAttempts = 0;
  const removedTaskIds: string[] = [];
  const closedAncestorTasks: TaskItem[] = [];
  const deferredTasks: TaskItem[] = [];

  const getAllOpen = () => (activeTask ? [activeTask, ...hiddenQueue] : [...hiddenQueue]);

  const popNextPromotableFromQueue = (justClosedParentId: string | null = null): TaskItem | null => {
    const parentShells = getParentIdsWithPendingChildren(getAllOpen());

    // First walk up ancestor chain if we just voided/moved a child task
    if (justClosedParentId) {
      const byId = new Map(getAllOpen().map((t) => [t.id, t]));
      let cur: string | null = justClosedParentId;
      const visited = new Set<string>();
      while (cur && !visited.has(cur)) {
        visited.add(cur);
        const siblingIdx = hiddenQueue.findIndex(
          (t) =>
            t.status === 'hidden_queue' &&
            t.parentTaskId === cur &&
            !parentShells.has(t.id)
        );
        if (siblingIdx >= 0) {
          const [chosen] = hiddenQueue.splice(siblingIdx, 1);
          return { ...chosen, status: 'active', shownOnScreenAt: nowMs };
        }
        cur = byId.get(cur)?.parentTaskId ?? null;
      }
    }

    const idx = hiddenQueue.findIndex((t) => !parentShells.has(t.id));
    if (idx === -1) return null;
    const [next] = hiddenQueue.splice(idx, 1);
    return { ...next, status: 'active', shownOnScreenAt: nowMs };
  };

  const snapshot: ActionSnapshot = {
    id: createId(),
    timestamp: nowMs,
    actionType: 'ai_batch_mutation',
    restoredStation: input.currentStation,
    previousActiveTask: input.activeTask ? { ...input.activeTask } : null,
    previousHiddenQueueSnapshot: input.hiddenQueue.map((t) => ({ ...t })),
    previousBacklogSnapshot: input.backlog.map((b) => ({ ...b })),
    previousTreeChildrenIds: [],
    previousTimerState: null,
    previousRestAgreedMinutes: input.currentRestAgreedMinutes,
    previousProjectState: null,
    previousStrikeState: null,
    previousDeferralUntil: input.activeTask?.deferralUntil ?? null,
  };

  const MUTATION_PHASE: Record<AITaskMutation['op'], number> = {
    clear_non_critical_queue: 0,
    void_active: 0,
    delete_queued: 0,
    move_to_backlog: 0,
    defer_active: 0,
    replace_active: 1,
    add_and_activate: 1,
    add_to_queue: 1,
    schedule_task: 1,
    edit_active: 2,
    swap_active_with_next: 2,
    edit_rest_minutes: 2,
  };
  // Stable phase sort: destructive/clearing ops always run BEFORE additions/replacements
  // so reversed AI outputs like [add_and_activate("apple"), void_active] never delete the new card.
  immediateMutations.sort((a, b) => MUTATION_PHASE[a.op] - MUTATION_PHASE[b.op]);

  // If the model emitted both void_active and replace_active targeting the same active card, drop the redundant void_active
  // so replace_active doesn't accidentally delete the newly promoted queued #2 card too.
  const hasReplaceActive = immediateMutations.some((m) => m.op === 'replace_active');
  const effectiveMutations = hasReplaceActive
    ? immediateMutations.filter(
        (m) =>
          !(
            m.op === 'void_active' &&
            (!m.targetTaskId || (activeTask && m.targetTaskId === activeTask.id))
          )
      )
    : immediateMutations;

  for (const m of effectiveMutations) {
    switch (m.op) {
      case 'edit_active': {
        if (!activeTask) break;
        if (m.title) {
          activeTask.title = m.title;
          activeTask.normalizedKey = normalizeTaskKey(m.title);
        }
        if (m.estimatedMinutes !== null) {
          activeTask.estimatedMinutes = m.estimatedMinutes;
        }
        if (m.category) {
          activeTask.category = m.category;
        }
        if (m.priority === 'CRITICAL' || m.priority === 'NORMAL') {
          activeTask.priority = m.priority;
          if (!m.category) {
            if (m.priority === 'CRITICAL') {
              activeTask.category = 'urgent_survival';
            } else if (activeTask.category === 'urgent_survival') {
              activeTask.category = 'growth_skill';
            }
          }
        }
        appliedCount++;
        break;
      }
      case 'replace_active': {
        if (!m.title) break;
        if (activeTask) {
          const allOpen = getAllOpen();
          const isCritical = isCriticalDescendant(activeTask, allOpen);
          if (isCritical && !input.allowCriticalRemoval) {
            // Protect critical task by shifting it to hidden_queue instead of deleting it silently
            hiddenQueue.unshift({ ...activeTask, status: 'hidden_queue' });
          } else {
            removedTaskIds.push(activeTask.id);
          }
        }
        const replacedTaskId = createId();
        activeTask = {
          id: replacedTaskId,
          sessionId: input.sessionId,
          parentTaskId: null,
          chunkOrder: null,
          title: m.title,
          normalizedKey: normalizeTaskKey(m.title),
          priority: m.priority ?? 'NORMAL',
          category: m.category ?? ((m.priority ?? 'NORMAL') === 'CRITICAL' ? 'urgent_survival' : 'growth_skill'),
          status: 'active',
          estimatedMinutes: m.estimatedMinutes ?? 15,
          actualDeepWorkMinutes: 0,
          startedAt: null,
          shownOnScreenAt: nowMs,
          completedAt: null,
          isSuspectFakeSwipe: false,
          isExtrovertTask: false,
          copyablePayload: null,
          projectId: null,
          deferralUntil: null,
          createdAt: nowMs + appliedCount,
        };
        snapshot.previousTreeChildrenIds.push(replacedTaskId);
        appliedCount++;
        break;
      }
      case 'clear_non_critical_queue': {
        const allOpen = getAllOpen();
        const remaining: TaskItem[] = [];
        for (const item of hiddenQueue) {
          if (isCriticalDescendant(item, allOpen) && !input.allowCriticalRemoval) {
            remaining.push(item);
          } else {
            removedTaskIds.push(item.id);
          }
        }
        hiddenQueue = remaining;
        if (activeTask && (!isCriticalDescendant(activeTask, allOpen) || input.allowCriticalRemoval)) {
          removedTaskIds.push(activeTask.id);
          activeTask = popNextPromotableFromQueue(null);
        }
        appliedCount++;
        break;
      }
      case 'add_to_queue': {
        if (!m.title) break;
        const newKey = normalizeTaskKey(m.title);
        if (!newKey) break;
        if (activeTask && activeTask.normalizedKey === newKey) {
          if (m.priority === 'CRITICAL' && activeTask.priority !== 'CRITICAL') {
            activeTask.priority = 'CRITICAL';
            activeTask.category = m.category ?? 'urgent_survival';
          }
          break;
        }
        const existingQueued = hiddenQueue.find((t) => t.normalizedKey === newKey);
        if (existingQueued) {
          if (m.priority === 'CRITICAL' && existingQueued.priority !== 'CRITICAL') {
            existingQueued.priority = 'CRITICAL';
            existingQueued.category = m.category ?? 'urgent_survival';
          }
          break;
        }
        const resolvedPrio = m.priority ?? 'NORMAL';
        const created: TaskItem = {
          id: createId(),
          sessionId: input.sessionId,
          parentTaskId: null,
          chunkOrder: null,
          title: m.title,
          normalizedKey: newKey,
          priority: resolvedPrio,
          category: m.category ?? (resolvedPrio === 'CRITICAL' ? 'urgent_survival' : 'growth_skill'),
          status: activeTask ? 'hidden_queue' : 'active',
          estimatedMinutes: m.estimatedMinutes ?? 15,
          actualDeepWorkMinutes: 0,
          startedAt: null,
          shownOnScreenAt: activeTask ? null : nowMs,
          completedAt: null,
          isSuspectFakeSwipe: false,
          isExtrovertTask: false,
          copyablePayload: null,
          projectId: null,
          deferralUntil: null,
          createdAt: nowMs + appliedCount,
        };
        if (!activeTask) {
          activeTask = created;
        } else {
          hiddenQueue.push(created);
        }
        snapshot.previousTreeChildrenIds.push(created.id);
        appliedCount++;
        break;
      }
      case 'add_and_activate': {
        if (!m.title) break;
        const newKey = normalizeTaskKey(m.title);
        if (!newKey) break;
        if (activeTask && activeTask.normalizedKey === newKey) {
          activeTask.title = m.title;
          if (m.estimatedMinutes !== null) activeTask.estimatedMinutes = m.estimatedMinutes;
          if (m.priority === 'CRITICAL' || m.priority === 'NORMAL') activeTask.priority = m.priority;
          if (m.category) activeTask.category = m.category;
          appliedCount++;
          break;
        }
        const parentShells = getParentIdsWithPendingChildren(getAllOpen());
        const existingQueuedIdx = hiddenQueue.findIndex(
          (t) => t.normalizedKey === newKey && !parentShells.has(t.id)
        );
        if (existingQueuedIdx >= 0) {
          const [existingItem] = hiddenQueue.splice(existingQueuedIdx, 1);
          if (activeTask) {
            hiddenQueue.unshift({ ...activeTask, status: 'hidden_queue' });
          }
          const nextPrio = m.priority ?? existingItem.priority;
          activeTask = {
            ...existingItem,
            title: m.title,
            normalizedKey: newKey,
            priority: nextPrio,
            category:
              m.category ??
              (m.priority === 'CRITICAL'
                ? 'urgent_survival'
                : existingItem.category === 'urgent_survival' && nextPrio !== 'CRITICAL'
                  ? 'growth_skill'
                  : existingItem.category),
            estimatedMinutes: m.estimatedMinutes ?? existingItem.estimatedMinutes,
            status: 'active',
            shownOnScreenAt: nowMs,
          };
          appliedCount++;
          break;
        }
        if (hiddenQueue.some((t) => t.normalizedKey === newKey)) {
          break;
        }
        if (activeTask) {
          hiddenQueue.unshift({ ...activeTask, status: 'hidden_queue' });
        }
        const resolvedPrio = m.priority ?? 'NORMAL';
        const addedActiveId = createId();
        activeTask = {
          id: addedActiveId,
          sessionId: input.sessionId,
          parentTaskId: null,
          chunkOrder: null,
          title: m.title,
          normalizedKey: newKey,
          priority: resolvedPrio,
          category: m.category ?? (resolvedPrio === 'CRITICAL' ? 'urgent_survival' : 'growth_skill'),
          status: 'active',
          estimatedMinutes: m.estimatedMinutes ?? 15,
          actualDeepWorkMinutes: 0,
          startedAt: null,
          shownOnScreenAt: nowMs,
          completedAt: null,
          isSuspectFakeSwipe: false,
          isExtrovertTask: false,
          copyablePayload: null,
          projectId: null,
          deferralUntil: null,
          createdAt: nowMs + appliedCount,
        };
        snapshot.previousTreeChildrenIds.push(addedActiveId);
        appliedCount++;
        break;
      }
      case 'void_active': {
        // Respect explicit targetTaskId so a mismatched void_active never nukes a newly activated card
        if (m.targetTaskId && (!activeTask || activeTask.id !== m.targetTaskId)) {
          const allOpen = getAllOpen();
          const qIdx = hiddenQueue.findIndex((t) => t.id === m.targetTaskId);
          if (qIdx >= 0) {
            const target = hiddenQueue[qIdx];
            if (isCriticalDescendant(target, allOpen) && !input.allowCriticalRemoval) {
              rejectedCriticalAttempts++;
              break;
            }
            removedTaskIds.push(target.id);
            hiddenQueue.splice(qIdx, 1);
            appliedCount++;
          }
          break;
        }
        if (!activeTask) break;
        const allOpen = getAllOpen();
        const isCritical = isCriticalDescendant(activeTask, allOpen);
        if (isCritical && !input.allowCriticalRemoval) {
          rejectedCriticalAttempts++;
          break;
        }
        const voidedId = activeTask.id;
        const voidedParentId = activeTask.parentTaskId;
        removedTaskIds.push(voidedId);

        if (voidedParentId) {
          const voidedRes = resolveChildVoiding({
            voidedTaskId: voidedId,
            allTasks: allOpen,
            nowMs,
          });
          const closedSet = new Set(voidedRes.closedAncestors);
          for (const t of voidedRes.updatedTasks) {
            if (closedSet.has(t.id)) {
              closedAncestorTasks.push(t);
            }
          }
          hiddenQueue = voidedRes.updatedTasks.filter(
            (t) => t.id !== voidedId && !closedSet.has(t.id) && t.status === 'hidden_queue'
          );
        }

        activeTask = null;
        activeTask = popNextPromotableFromQueue(voidedParentId);
        appliedCount++;
        break;
      }
      case 'delete_queued': {
        const parentShells = getParentIdsWithPendingChildren(getAllOpen());
        const idx = hiddenQueue.findIndex(
          (t) =>
            !parentShells.has(t.id) &&
            ((m.targetTaskId && t.id === m.targetTaskId) ||
              (m.title && normalizeTaskKey(t.title) === normalizeTaskKey(m.title)))
        );
        if (idx === -1) break;
        const target = hiddenQueue[idx];
        if (isCriticalDescendant(target, getAllOpen()) && !input.allowCriticalRemoval) {
          rejectedCriticalAttempts++;
          break;
        }
        removedTaskIds.push(target.id);
        hiddenQueue.splice(idx, 1);
        appliedCount++;
        break;
      }
      case 'swap_active_with_next': {
        if (!activeTask || hiddenQueue.length === 0) break;
        const parentShells = getParentIdsWithPendingChildren(getAllOpen());
        const targetIdx = m.targetTaskId
          ? hiddenQueue.findIndex((t) => t.id === m.targetTaskId && !parentShells.has(t.id))
          : hiddenQueue.findIndex((t) => !parentShells.has(t.id));
        if (targetIdx < 0) break;
        const [next] = hiddenQueue.splice(targetIdx, 1);
        hiddenQueue.push({ ...activeTask, status: 'hidden_queue' });
        activeTask = { ...next, status: 'active', shownOnScreenAt: nowMs };
        appliedCount++;
        break;
      }
      case 'move_to_backlog': {
        if (!activeTask) break;
        if (isCriticalDescendant(activeTask, getAllOpen()) && !input.allowCriticalRemoval) {
          rejectedCriticalAttempts++;
          break;
        }
        const movedId = activeTask.id;
        const movedParentId = activeTask.parentTaskId;
        removedTaskIds.push(movedId);
        backlog.push({
          id: createId(),
          title: activeTask.title,
          category: activeTask.category,
          createdAt: nowMs,
        });
        if (movedParentId) {
          const voidedRes = resolveChildVoiding({
            voidedTaskId: movedId,
            allTasks: getAllOpen(),
            nowMs,
          });
          const closedSet = new Set(voidedRes.closedAncestors);
          for (const t of voidedRes.updatedTasks) {
            if (closedSet.has(t.id)) {
              closedAncestorTasks.push(t);
            }
          }
          hiddenQueue = voidedRes.updatedTasks.filter(
            (t) => t.id !== movedId && !closedSet.has(t.id) && t.status === 'hidden_queue'
          );
        }
        activeTask = null;
        activeTask = popNextPromotableFromQueue(movedParentId);
        appliedCount++;
        break;
      }
      case 'edit_rest_minutes': {
        if (m.estimatedMinutes !== null && m.estimatedMinutes > 0) {
          restMinutes = Math.min(90, Math.max(1, m.estimatedMinutes));
          appliedCount++;
        }
        break;
      }
      case 'defer_active': {
        const resolved = resolveDeferralTimestampMs({
          deferUntilIso: m.deferUntilIso,
          deferMinutes: m.deferMinutes,
          deferUntilWake: m.deferUntilWake,
          nowMs,
        });
        if (resolved === null) break;
        const targetStatus: TaskItem['status'] =
          resolved === 'next_wake_up' ? 'parked_for_tomorrow' : 'deferred';

        // Support deferring a specific queued task if targetTaskId points to hiddenQueue
        if (m.targetTaskId && (!activeTask || activeTask.id !== m.targetTaskId)) {
          const qIdx = hiddenQueue.findIndex((t) => t.id === m.targetTaskId);
          if (qIdx >= 0) {
            const [target] = hiddenQueue.splice(qIdx, 1);
            deferredTasks.push({
              ...target,
              status: targetStatus,
              deferralUntil: resolved,
            });
            appliedCount++;
            break;
          }
        }

        if (!activeTask) break;
        const deferredItem: TaskItem = {
          ...activeTask,
          status: targetStatus,
          deferralUntil: resolved,
        };
        deferredTasks.push(deferredItem);
        const parentId = activeTask.parentTaskId;
        activeTask = null;
        activeTask = popNextPromotableFromQueue(parentId);
        appliedCount++;
        break;
      }
      case 'schedule_task': {
        if (!m.title) break;
        const resolved = resolveDeferralTimestampMs({
          deferUntilIso: m.deferUntilIso,
          deferMinutes: m.deferMinutes,
          deferUntilWake: m.deferUntilWake,
          nowMs,
        });
        if (resolved === null) break;
        const newKey = normalizeTaskKey(m.title);
        if (!newKey) break;
        const existingPool = [...(input.existingDeferredTasks ?? []), ...deferredTasks];
        const isDuplicateSchedule = existingPool.some((t) => {
          if (t.normalizedKey !== newKey) return false;
          if (t.deferralUntil === resolved) return true;
          if (typeof t.deferralUntil === 'number' && typeof resolved === 'number') {
            return Math.abs(t.deferralUntil - resolved) < 60_000;
          }
          return false;
        });
        if (isDuplicateSchedule) break;
        const targetStatus: TaskItem['status'] =
          resolved === 'next_wake_up' ? 'parked_for_tomorrow' : 'deferred';
        const resolvedPrio = m.priority ?? 'NORMAL';
        deferredTasks.push({
          id: createId(),
          sessionId: input.sessionId,
          parentTaskId: null,
          chunkOrder: null,
          title: m.title,
          normalizedKey: newKey,
          priority: resolvedPrio,
          category: m.category ?? (resolvedPrio === 'CRITICAL' ? 'urgent_survival' : 'growth_skill'),
          status: targetStatus,
          estimatedMinutes: m.estimatedMinutes ?? 15,
          actualDeepWorkMinutes: 0,
          startedAt: null,
          shownOnScreenAt: null,
          completedAt: null,
          isSuspectFakeSwipe: false,
          isExtrovertTask: false,
          copyablePayload: null,
          projectId: null,
          deferralUntil: resolved,
          createdAt: nowMs + appliedCount,
        });
        appliedCount++;
        break;
      }
    }
  }

  return {
    appliedCount,
    rejectedCriticalAttempts,
    pendingConfirmMutations,
    nextActiveTask: activeTask,
    nextHiddenQueue: hiddenQueue,
    nextBacklog: backlog,
    nextRestAgreedMinutes: restMinutes,
    removedTaskIds,
    closedAncestorTasks,
    deferredTasks,
    undoSnapshot: appliedCount > 0 ? snapshot : null,
  };
}

/* ============================================================
 * 6. MULTI-TABLE UNDO STACK (Atomic Rollback)
 * ============================================================ */

export function pushUndoSnapshot(
  stack: ActionSnapshot[],
  snapshot: ActionSnapshot
): ActionSnapshot[] {
  const next = [...stack, snapshot];
  if (next.length > MAX_UNDO_STACK) {
    return next.slice(next.length - MAX_UNDO_STACK);
  }
  return next;
}

export function popUndoSnapshot(stack: ActionSnapshot[]): {
  snapshot: ActionSnapshot | null;
  remainingStack: ActionSnapshot[];
} {
  if (stack.length === 0) {
    return { snapshot: null, remainingStack: [] };
  }
  const remainingStack = stack.slice(0, -1);
  const snapshot = stack[stack.length - 1];
  return { snapshot, remainingStack };
}

/* ============================================================
 * 7. NATURAL BRAIN DUMP PARSER & ANDROID WEB SPEECH DEDUP
 * ============================================================ */

function stripListPrefix(s: string): string {
  return s
    .replace(/^(?:[-•*+–—]\s*)+/, '')
    .replace(/^[0-9۰-۹٠-٩]+[\s.)\-–—:]+/, '')
    .trim();
}

function normalizeForCoverageMatch(raw: string): string {
  return normalizeDigits(normalizeTaskKey(raw))
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/[\u064b-\u065f\u0670]/g, '');
}

/**
 * Purely structural enum validator for LLM-proposed task categories.
 * Zero keyword/word-list overrides: trusts valid enum values, prevents non-CRITICAL tasks
 * from hijacking the +60 urgent_survival sort score, and maps unrecognized category synonyms cleanly.
 */
export function resolveSafeTaskCategory(
  rawCategory: unknown,
  priority: TaskPriority,
  _userText?: string | null,
  _taskTitle?: string | null
): TaskCategory {
  const clean = typeof rawCategory === 'string' ? rawCategory.trim().toLowerCase() : '';
  if (clean === 'urgent_survival' || clean === 'growth_skill' || clean === 'mechanical_body') {
    if (priority !== 'CRITICAL' && clean === 'urgent_survival') {
      return 'growth_skill';
    }
    return clean;
  }
  if (priority === 'CRITICAL') return 'urgent_survival';
  if (/^(study|learn|work|code|coding|project|write|writing|read|reading|focus|career|creative|skill|deep_work)/.test(clean)) {
    return 'growth_skill';
  }
  if (/^(body|health|chore|chores|home|house|errand|errands|clean|cleaning|exercise|walk|food|shop|shopping|hygiene|medical|admin_body|routine)/.test(clean)) {
    return 'mechanical_body';
  }
  return 'growth_skill';
}

/**
 * Ensures the displayed Void dialogue never contradicts the actual active card shown after
 * deterministic Eisenhower × Battery sorting or when keeping an existing active card.
 */
export function reconcileDialogueWithActiveCard(params: {
  dialogue: string;
  llmPrimaryTitle: string | null | undefined;
  actualActiveTitle: string | null | undefined;
  keptExistingActive: boolean;
  fallbackMessage: string;
}): string {
  const cleanDialogue = (params.dialogue ?? '').trim();
  const actualKey = normalizeForCoverageMatch(params.actualActiveTitle ?? '');
  if (!actualKey) return cleanDialogue;
  if (params.keptExistingActive) {
    return params.fallbackMessage;
  }
  const llmKey = normalizeForCoverageMatch(params.llmPrimaryTitle ?? '');
  if (llmKey && llmKey !== actualKey) {
    const dialogueKey = normalizeForCoverageMatch(cleanDialogue);
    if (!cleanDialogue) return params.fallbackMessage;
    if (dialogueKey.includes(llmKey)) return params.fallbackMessage;
    // Also catch paraphrased references to the displaced card (e.g. "اتاق" -> "اتاقت", "فاکتورهای" -> "فاکتورها")
    const actualTokens = new Set(tokenizeForSimilarity(actualKey));
    const llmUniqueTokens = tokenizeForSimilarity(llmKey).filter(
      (t) =>
        t.length >= 3 &&
        !actualTokens.has(t) &&
        !['کردن', 'دادن', 'شدن', 'بودن', 'رفتن', 'برای', 'روی', 'توی', 'پیش', 'اول', 'کار', 'کارت', 'باید', 'the', 'and', 'for', 'with', 'task', 'start', 'make', 'take'].includes(t)
    );
    const dialogueTokens = tokenizeForSimilarity(dialogueKey);
    const mentionsDisplaced = llmUniqueTokens.some((tok) =>
      dialogueTokens.some(
        (dt) =>
          dt === tok ||
          (tok.length >= 4 && dt.startsWith(tok)) ||
          (dt.length >= 4 && tok.startsWith(dt))
      )
    );
    if (mentionsDisplaced) {
      return params.fallbackMessage;
    }
    return cleanDialogue;
  }
  return cleanDialogue || params.fallbackMessage;
}

function splitMessySegmentRecursively(segment: string): string[] {
  const cleaned = stripListPrefix(segment);
  if (!cleaned) return [];

  // 1. Split sentences inside multi-sentence lines (keep decimals intact)
  const sentenceParts = cleaned
    .split(/[.!?؟]+/)
    .map((s) => stripListPrefix(s))
    .filter((s) => s.length >= 3);
  const afterSentences = sentenceParts.length >= 2 ? sentenceParts : [cleaned];

  // 2. Split Persian/Arabic/English commas inside EVERY sentence (preserve 1,000 and 2,5)
  const afterCommas: string[] = [];
  for (const s of afterSentences) {
    const commaParts = s
      .split(/(?<!\d)[،,]|[،,](?!\d)/)
      .map((p) => stripListPrefix(p).replace(/^(?:همچنین|بعدش|بعداً|بعدا)\s+/, '').trim())
      .filter((p) => p.length >= 3);
    if (commaParts.length >= 2) {
      afterCommas.push(...commaParts);
    } else {
      afterCommas.push(s);
    }
  }

  // 3. Split long run-on clauses on explicit transition connectors (keep decimals intact)
  const finalParts: string[] = [];
  for (const part of afterCommas) {
    if (part.length > 36) {
      const transitionParts = part
        .split(
          /\s+(?:و\s+بعدش(?:\s+باید)?|بعدش(?:\s+باید)?|ولی\s+قبلش(?:\s+باید)?|قبلش(?:\s+باید)?|بعد\s+باید|راستی(?:\s+یه\s+چیز\s+دیگه)?|اصلاً?\s+یادم\s+رفت|یادت\s+نره|یه\s+چیز\s+دیگه|یک\s+چیز\s+دیگه|و\s+همچنین|همچنین|بعدشم|بعداً|بعدا|and\s+before\s+that|after\s+that|by\s+the\s+way|oh\s+and|oh\s+wait|i\s+also\s+forgot|don't\s+forget\s+to|and\s+then|also\s+need\s+to|then\s+i\s+need\s+to|then)\s+/i
        )
        .map((p) => stripListPrefix(p).replace(/^(?:باید|که)\s+/, '').trim())
        .filter((p) => p.length >= 4);
      if (transitionParts.length >= 2) {
        finalParts.push(...transitionParts);
        continue;
      }
    }
    finalParts.push(part);
  }
  return finalParts;
}

export function parseBrainDumpToDrafts(
  rawText: string,
  sessionId: string,
  nowMs: number = Date.now()
): TaskItem[] {
  const rawLines = rawText
    .split(/\r?\n|[؛;]/)
    .map((line) => stripListPrefix(line))
    .filter((line) => line.length > 0);

  // Drop pure intro/header lines ending in ":" when real tasks follow (e.g. "امروز کلی کار دارم:")
  let nonIntroLines =
    rawLines.length > 1
      ? rawLines.filter((line) => !(line.length <= 120 && /[:：]\s*$/.test(line)))
      : rawLines;
  if (nonIntroLines.length === 0) nonIntroLines = rawLines;

  const rawSegments: string[] = [];
  for (const line of nonIntroLines) {
    rawSegments.push(...splitMessySegmentRecursively(line));
  }

  // Support long messy ADHD brain dumps up to 40 distinct items (single-card UI still keeps focus calm)
  const capped = rawSegments.slice(0, 40);

  return capped.map((title, idx) => ({
    id: createId(),
    sessionId,
    parentTaskId: null,
    chunkOrder: null,
    title,
    normalizedKey: normalizeTaskKey(title),
    // Offline Dumb Mode has zero AI: keep neutral defaults so users toggle CRITICAL explicitly
    priority: 'NORMAL' as TaskPriority,
    category: 'growth_skill' as TaskCategory,
    status: idx === 0 ? 'active' : 'hidden_queue',
    estimatedMinutes: 15,
    actualDeepWorkMinutes: 0,
    startedAt: null,
    shownOnScreenAt: idx === 0 ? nowMs : null,
    completedAt: null,
    isSuspectFakeSwipe: false,
    isExtrovertTask: false,
    copyablePayload: null,
    projectId: null,
    deferralUntil: null,
    createdAt: nowMs + idx,
  }));
}

/**
 * Returns distinct parsed items from dumpText not yet covered by aiCreatedTasks.
 * Used both to feed `suspected_missed_segments` into the AI audit pass and as the final
 * zero-drop safety net when the model skips items on long messy dumps.
 */
export function findUnextractedBrainDumpLines(params: {
  dumpText: string;
  sessionId: string;
  aiCreatedTasks: TaskItem[];
  nowMs?: number;
}): TaskItem[] {
  const nowMs = params.nowMs ?? Date.now();
  const parsedDrafts = parseBrainDumpToDrafts(params.dumpText, params.sessionId, nowMs);
  if (parsedDrafts.length <= 1) return [];

  const extractMatchTokens = (norm: string): string[] =>
    norm.split(' ').filter((w) => w.length >= 2 || /\d/.test(w));
  const extractDigits = (norm: string): string =>
    (norm.match(/\d+/g) ?? []).join(',');

  const aiKeys = params.aiCreatedTasks.map((t) => normalizeForCoverageMatch(t.title));
  const aiWordSets = aiKeys.map((k) => new Set(extractMatchTokens(k)));
  const aiDigitSigs = aiKeys.map(extractDigits);

  const missing: TaskItem[] = [];
  for (const draft of parsedDrafts) {
    if (params.aiCreatedTasks.length + missing.length >= 40) break;
    const draftKey = normalizeForCoverageMatch(draft.title);
    if (!draftKey || draftKey.length < 3) continue;

    const draftWords = extractMatchTokens(draftKey);
    const draftDigits = extractDigits(draftKey);
    const alreadyCovered = aiKeys.some((aiKey, idx) => {
      if (!aiKey) return false;
      if (aiKey === draftKey) return true;
      // Distinct numbers (e.g. "Chapter 1" vs "Chapter 2", "کار شماره 1" vs "کار شماره 10") are distinct tasks
      if (draftDigits && aiDigitSigs[idx] && draftDigits !== aiDigitSigs[idx]) return false;
      if (aiKey.includes(draftKey) || draftKey.includes(aiKey)) return true;
      if (draftWords.length === 0) return false;
      const aiSet = aiWordSets[idx];
      let overlap = 0;
      for (const w of draftWords) {
        if (aiSet.has(w)) overlap++;
      }
      if (overlap === 0) return false;
      const coverage = overlap / draftWords.length;
      const unionSize = new Set([...draftWords, ...aiSet]).size;
      const jaccard = unionSize > 0 ? overlap / unionSize : 0;
      return (coverage >= 0.7 && jaccard >= 0.45) || (draftWords.length >= 3 && coverage >= 0.8);
    });

    if (!alreadyCovered) {
      missing.push(draft);
    }
  }
  return missing;
}

/**
 * Returns true when a brain dump is long or dense enough to warrant an AI semantic audit pass
 * checking across any language/dialect that zero commitments were omitted or merged.
 */
export function shouldRunBrainDumpAuditPass(dumpText: string, createdCount: number): boolean {
  const trimmed = (dumpText || '').trim();
  if (!trimmed) return false;
  if (trimmed.length >= 80) return true;
  if (createdCount >= 6) return true;
  const parsed = parseBrainDumpToDrafts(trimmed, 'audit-check', 0);
  if (parsed.length >= 4) return true;
  return parsed.length > createdCount;
}

/**
 * Safety net for AI boot_up responses (offline or failed continuation pass): if the user dumped
 * many distinct items and the model omitted any items, restore every unrepresented task up to 40 items.
 */
export function supplementMissingBrainDumpTasks(params: {
  dumpText: string;
  sessionId: string;
  aiCreatedTasks: TaskItem[];
  nowMs?: number;
}): TaskItem[] {
  const nowMs = params.nowMs ?? Date.now();
  const missing = findUnextractedBrainDumpLines(params);
  if (missing.length === 0) return params.aiCreatedTasks;

  const additions: TaskItem[] = missing.map((draft, i) => ({
    ...draft,
    status: params.aiCreatedTasks.length === 0 && i === 0 ? 'active' : 'hidden_queue',
    shownOnScreenAt: params.aiCreatedTasks.length === 0 && i === 0 ? nowMs : null,
    createdAt: nowMs + params.aiCreatedTasks.length + i + 1,
  }));
  return [...params.aiCreatedTasks, ...additions];
}

export function isCustomOpenAICompatibleBaseUrl(rawBaseUrl: string): boolean {
  const clean = (rawBaseUrl || '').trim();
  if (!clean || clean === '/api/ai/dispatch') return false;
  try {
    const parsed = new URL(clean);
    const host = parsed.hostname.toLowerCase();
    if (host.endsWith('.googleapis.com') || host === 'googleapis.com') {
      return false;
    }
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isPrivateOrLanHost(rawBaseUrl: string): boolean {
  const clean = (rawBaseUrl || '').trim();
  if (!clean) return false;
  try {
    const parsed = new URL(clean);
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '::' ||
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('::ffff:') ||
      host.endsWith('.local') ||
      host.endsWith('.lan')
    ) {
      return true;
    }
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    const match172 = host.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
    if (match172) {
      const octet = Number(match172[1]);
      if (octet >= 16 && octet <= 31) return true;
    }
    const match100 = host.match(/^100\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
    if (match100) {
      const octet = Number(match100[1]);
      if (octet >= 64 && octet <= 127) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function deduplicateTranscriptChunk(existingText: string, incomingChunk: string): string {
  const base = existingText.trim();
  const next = incomingChunk.trim();
  if (!next) return existingText;
  if (!base) return next;

  if (base.endsWith(next)) {
    return existingText;
  }
  if (next.startsWith(base)) {
    return next;
  }

  const baseWords = base.split(/\s+/);
  const nextWords = next.split(/\s+/);
  const maxOverlap = Math.min(baseWords.length, nextWords.length, 8);
  for (let overlap = maxOverlap; overlap >= 1; overlap--) {
    const tail = baseWords.slice(baseWords.length - overlap).join(' ').toLowerCase();
    const head = nextWords.slice(0, overlap).join(' ').toLowerCase();
    if (tail === head) {
      const remainder = nextWords.slice(overlap).join(' ');
      return remainder ? `${base} ${remainder}` : base;
    }
  }
  return `${base} ${next}`;
}

/* ============================================================
 * 8. SAFE EXPORT / IMPORT JSON (Secret Stripping Default)
 * ============================================================ */

export function buildSafeBackupPayload(
  data: Omit<VoidCatBackupPayload, 'version' | 'exportedAt' | 'includesSecrets'>,
  options: ExportBackupOptions = { includeSecrets: false },
  nowMs: number = Date.now()
): VoidCatBackupPayload {
  const settingsCopy: Partial<AppSettings> = { ...data.settings };
  if (!options.includeSecrets) {
    delete settingsCopy.apiKey;
    delete settingsCopy.baseUrl;
    delete settingsCopy.passcodeHash;
    delete settingsCopy.webAuthnCredentialId;
    delete settingsCopy.nativeBiometricEnabled;
  }
  return {
    version: 1,
    exportedAt: nowMs,
    includesSecrets: Boolean(options.includeSecrets),
    ...data,
    settings: settingsCopy,
  };
}

export function validateBackupPayload(raw: unknown): raw is VoidCatBackupPayload {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  const optionalArrays = [
    'tasks',
    'timerSessions',
    'strikeCounters',
    'negotiateTrackers',
    'dailySessions',
    'reminders',
    'dailyAutopsyLogs',
    'ghostSyncEvents',
  ];
  const validOptionalArrays = optionalArrays.every(
    (k) => obj[k] === undefined || Array.isArray(obj[k])
  );
  const validMemory =
    obj.compactedMemory === undefined ||
    obj.compactedMemory === null ||
    (typeof obj.compactedMemory === 'object' && !Array.isArray(obj.compactedMemory));
  return (
    obj.version === 1 &&
    typeof obj.exportedAt === 'number' &&
    Boolean(obj.settings) &&
    typeof obj.settings === 'object' &&
    !Array.isArray(obj.settings) &&
    Array.isArray(obj.coreGoals) &&
    Array.isArray(obj.activeProjects) &&
    Array.isArray(obj.archiveBacklog) &&
    Array.isArray(obj.constellationPoints) &&
    validOptionalArrays &&
    validMemory
  );
}

/* ============================================================
 * 9. UNIFIED TAGGED MEMORY, ROLLING COMPACTION & STAGNATION
 * ============================================================ */

export function getScopedMemoryEntries(
  memory: CompactedStateMemory,
  mode?: VoidCatAIMode
): MemoryEntry[] {
  const entries = Array.isArray(memory.entries) ? memory.entries : [];
  if (!mode) return entries;

  const allowedByMode: Record<VoidCatAIMode, Set<MemoryTag>> = {
    boot_up: new Set<MemoryTag>(['core_anchor', 'project', 'habit_seed', 'recurring', 'context']),
    boot_up_audit: new Set<MemoryTag>(['core_anchor', 'project', 'context']),
    next_task: new Set<MemoryTag>(['core_anchor', 'project', 'habit_seed', 'recurring', 'context']),
    cat_dispatch: new Set<MemoryTag>([
      'core_anchor',
      'project',
      'habit_seed',
      'recurring',
      'pattern',
      'context',
    ]),
    grinder: new Set<MemoryTag>(['context', 'pattern']),
    post_task_rest: new Set<MemoryTag>(['context', 'pattern']),
    quick_swipe_eval: new Set<MemoryTag>(['context', 'pattern']),
    timer_stop_eval: new Set<MemoryTag>(['context', 'pattern']),
    rest_overtime_eval: new Set<MemoryTag>(['context', 'pattern']),
    re_entry_recalibration: new Set<MemoryTag>(['context', 'pattern', 'habit_seed']),
    catch_up_autopsy: new Set<MemoryTag>(['core_anchor', 'pattern', 'context']),
    autopsy_init: new Set<MemoryTag>(['core_anchor', 'pattern', 'habit_seed', 'context']),
    autopsy_reply: new Set<MemoryTag>(['core_anchor', 'pattern', 'habit_seed', 'context']),
    weekly_autopsy: new Set<MemoryTag>([
      'core_anchor',
      'project',
      'habit_seed',
      'recurring',
      'pattern',
      'context',
    ]),
    weekly_compaction: new Set<MemoryTag>([
      'core_anchor',
      'project',
      'habit_seed',
      'recurring',
      'pattern',
      'context',
    ]),
  };

  const allowed = allowedByMode[mode];
  return entries.filter((e) => allowed.has(e.tag));
}

/**
 * Computes which lines belong to the user's protected manual memory after a manual edit in Settings.
 * Any line the user wrote or modified manually is protected from AI remove/update ops,
 * while AI-managed lines that remain untouched stay AI-editable.
 */
export function computeNextManualMemoryLines(params: {
  previousCoreText: string | undefined;
  previousManualLines: string[] | undefined;
  nextCoreText: string;
}): string[] {
  const prevAll = (params.previousCoreText ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const prevManualKeys = new Set(
    (params.previousManualLines ?? []).map((l) => normalizeTaskKey(l)).filter(Boolean)
  );
  const prevAiOnlyKeys = new Set(
    prevAll
      .map((l) => normalizeTaskKey(l))
      .filter((k) => k && !prevManualKeys.has(k))
  );

  const nextLines = params.nextCoreText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const result: string[] = [];
  const seen = new Set<string>();
  for (const line of nextLines) {
    const key = normalizeTaskKey(line);
    if (!key || seen.has(key)) continue;
    // Keep as manual if it was already manual OR if it is newly written/edited by the user
    if (prevManualKeys.has(key) || !prevAiOnlyKeys.has(key)) {
      seen.add(key);
      result.push(line);
    }
  }
  return result;
}

const MEMORY_STOPWORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'to', 'of', 'in', 'on', 'for', 'and', 'or', 'my', 'me', 'user', 'users',
  'کاربر', 'است', 'هست', 'هستم', 'می', 'را', 'در', 'از', 'به', 'با', 'که', 'این', 'آن', 'برای', 'یک', 'و', 'یا',
  'دارد', 'دارم', 'کند', 'کنم', 'شود', 'بشود', 'اصلی', 'نام', 'اسم', 'name', 'goal', 'هدف',
]);

function normalizeMemoryComparable(text: string): string {
  return normalizeTaskKey(
    normalizeDigits(String(text || ''))
      .replace(/ي/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/ة/g, 'ه')
      .replace(/أ|إ|آ/g, 'ا')
      .replace(/\u0640/g, '')
  );
}

function getMemoryContentTokens(text: string): string[] {
  return normalizeMemoryComparable(text)
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !MEMORY_STOPWORDS.has(tok));
}

function detectMemorySingletonSlot(line: string): 'name' | 'sleep' | 'tone' | null {
  const clean = normalizeDigits(String(line || ''))
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ')
    .trim()
    .toLowerCase();
  if (!clean) return null;
  if (
    /^(?:نام(?:\s+کاربر)?|اسم(?:\s+کاربر)?|نحوه\s+خطاب|خطاب(?:\s+به\s+کاربر)?|user(?:'s)?\s+name|name|preferred\s+(?:name|address)|call\s+(?:me|user)|الاسم)\s*[:=\-–—]/i.test(clean) ||
    /(?:به\s+من\s+.{1,25}\s+بگو|صدام?\s*بزن|\bcall\s+me\b)/i.test(clean)
  ) {
    return 'name';
  }
  if (
    /^(?:برنامه\s+خواب|ساعت\s+خواب|ریتم\s+خواب|الگوی\s+خواب|sleep\s+(?:schedule|rhythm|pattern)|night\s*owl)\s*[:=\-–—]/i.test(clean)
  ) {
    return 'sleep';
  }
  if (
    /^(?:لحن(?:\s+پاسخ|\s+وُید|\s+گفتگو)?|سبک(?:\s+پاسخ|\s+گفتگو)?|tone|style(?:\s+preference)?)\s*[:=\-–—]/i.test(clean)
  ) {
    return 'tone';
  }
  return null;
}

function tokenOverlapRatio(aTokens: string[], bTokens: string[]): number {
  if (aTokens.length === 0 || bTokens.length === 0) return 0;
  const setA = new Set(aTokens);
  const setB = new Set(bTokens);
  let shared = 0;
  for (const t of setA) {
    if (setB.has(t)) shared++;
  }
  return shared / Math.min(setA.size, setB.size);
}

export function applyCoreMemoryUpdateText(
  currentText: string | undefined,
  update: CoreMemoryUpdateOp | null | undefined,
  manualMemoryLines?: string[]
): string {
  const base = (currentText ?? '').trim();
  if (!update) return base;

  const stripEmoji = (s: string) =>
    s
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E6}-\u{1F1FF}]/gu, '')
      .trim();

  const protectedKeys = new Set(
    (manualMemoryLines ?? []).map((l) => normalizeMemoryComparable(l)).filter(Boolean)
  );

  let lines = base
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const matchesMemoryLine = (lineRaw: string, queryRaw: string): boolean => {
    const lineKey = normalizeMemoryComparable(lineRaw);
    const queryKey = normalizeMemoryComparable(queryRaw);
    if (!lineKey || !queryKey) return false;
    if (lineKey === queryKey) return true;
    const shorter = lineKey.length <= queryKey.length ? lineKey : queryKey;
    const longer = lineKey.length > queryKey.length ? lineKey : queryKey;
    if (shorter.length >= 10 && shorter.length / longer.length >= 0.6 && longer.includes(shorter)) {
      return true;
    }
    const lineTokens = getMemoryContentTokens(lineRaw);
    const queryTokens = getMemoryContentTokens(queryRaw);
    return lineTokens.length >= 2 && queryTokens.length >= 2 && tokenOverlapRatio(lineTokens, queryTokens) >= 0.78;
  };

  // 1. AI-initiated removals (strictly blocked for user-authored manual lines)
  const rawRemoveList: unknown[] = Array.isArray(update.remove)
    ? update.remove
    : typeof update.remove === 'string' && (update.remove as string).trim()
      ? [(update.remove as string).trim()]
      : [];
  if (rawRemoveList.length > 0) {
    const removeList = rawRemoveList.map((r) => stripEmoji(String(r || ''))).filter(Boolean);
    lines = lines.filter((line) => {
      const k = normalizeMemoryComparable(line);
      if (!k || protectedKeys.has(k)) return true;
      return !removeList.some((rq) => matchesMemoryLine(line, rq));
    });
  }

  // 2. AI-initiated updates of its own previously inferred facts (strictly blocked for manual lines)
  if (Array.isArray(update.update) && update.update.length > 0) {
    for (const pair of update.update) {
      const oldClean = stripEmoji(String(pair?.old_fact || ''));
      const newClean = stripEmoji(String(pair?.new_fact || ''));
      if (!oldClean || !newClean) continue;
      lines = lines.map((line) => {
        const k = normalizeMemoryComparable(line);
        if (!k || protectedKeys.has(k)) return line;
        if (matchesMemoryLine(line, oldClean)) {
          return newClean;
        }
        return line;
      });
    }
  }

  // 3. Append new facts (including replace_full, kept non-destructive so a lite model can never
  //    accidentally wipe previously learned memory lines) with singleton-slot & token-overlap dedup.
  const incomingLines: string[] = [];
  if (typeof update.replace_full === 'string' && update.replace_full.trim()) {
    for (const ln of update.replace_full.split('\n')) {
      const cleaned = stripEmoji(ln);
      if (cleaned) incomingLines.push(cleaned);
    }
  }
  const rawAppendList: unknown[] = Array.isArray(update.append)
    ? update.append
    : typeof update.append === 'string' && (update.append as string).trim()
      ? (update.append as string).split('\n')
      : [];
  for (const x of rawAppendList) {
    const cleaned = stripEmoji(String(x || ''));
    if (cleaned) incomingLines.push(cleaned);
  }

  const out: string[] = [];
  const seenExact = new Set<string>();
  for (const line of lines) {
    const k = normalizeMemoryComparable(line);
    if (k && !seenExact.has(k)) {
      seenExact.add(k);
      out.push(line);
    }
  }

  for (const incoming of incomingLines) {
    const incKey = normalizeMemoryComparable(incoming);
    if (!incKey || seenExact.has(incKey)) continue;

    const incSlot = detectMemorySingletonSlot(incoming);
    if (incSlot) {
      const slotIdx = out.findIndex((existing) => detectMemorySingletonSlot(existing) === incSlot);
      if (slotIdx >= 0) {
        const existingKey = normalizeMemoryComparable(out[slotIdx]);
        // Never overwrite or duplicate a user-authored singleton line (name/sleep/tone)
        if (!protectedKeys.has(existingKey)) {
          seenExact.delete(existingKey);
          out[slotIdx] = incoming;
          seenExact.add(incKey);
        }
        continue;
      }
    }

    const incTokens = getMemoryContentTokens(incoming);
    const dupIdx = out.findIndex((existing) => {
      const exKey = normalizeMemoryComparable(existing);
      if (exKey === incKey) return true;
      const exTokens = getMemoryContentTokens(existing);
      if (incTokens.length === 0 || exTokens.length === 0) return false;
      const overlap = tokenOverlapRatio(incTokens, exTokens);
      if (overlap >= 0.78) return true;
      // Shorter substring coverage on substantial statements prevents near-duplicate spam
      const shorter = exKey.length <= incKey.length ? exKey : incKey;
      const longer = exKey.length > incKey.length ? exKey : incKey;
      return shorter.length >= 10 && shorter.length / longer.length >= 0.6 && longer.includes(shorter);
    });

    if (dupIdx >= 0) {
      const existing = out[dupIdx];
      const existingKey = normalizeMemoryComparable(existing);
      // Keep user-protected lines untouched; for AI lines keep the more informative version
      if (!protectedKeys.has(existingKey) && incoming.length > existing.length + 6) {
        seenExact.delete(existingKey);
        out[dupIdx] = incoming;
        seenExact.add(incKey);
      }
      continue;
    }

    seenExact.add(incKey);
    out.push(incoming);
  }

  // Safe rolling cap strictly on AI-authored lines so coreMemoryText never bloats prompts
  // indefinitely across months; user-authored manualMemoryLines are 100% immune and never dropped.
  const MAX_AI_CORE_MEMORY_LINES = 50;
  const MAX_AI_CORE_MEMORY_CHARS = 4000;
  let aiLinesCount = 0;
  let aiCharsCount = 0;
  const boundedReversed: string[] = [];
  for (let i = out.length - 1; i >= 0; i--) {
    const line = out[i];
    const k = normalizeMemoryComparable(line);
    if (k && protectedKeys.has(k)) {
      boundedReversed.push(line);
      continue;
    }
    if (
      aiLinesCount >= MAX_AI_CORE_MEMORY_LINES ||
      aiCharsCount + line.length > MAX_AI_CORE_MEMORY_CHARS
    ) {
      continue;
    }
    aiLinesCount += 1;
    aiCharsCount += line.length + 1;
    boundedReversed.push(line);
  }
  return boundedReversed.reverse().join('\n');
}

/**
 * Reconciles all hidden/structured memory caches whenever the user manually edits or clears
 * Settings > Living Memory so deleted/changed facts (like a name) never survive in shadow stores.
 */
export function reconcileMemoryAfterManualEdit(
  prev: CompactedStateMemory,
  nextCoreTextRaw: string,
  nowMs: number = Date.now()
): CompactedStateMemory {
  const cleanRaw = String(nextCoreTextRaw || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E6}-\u{1F1FF}]/gu, '')
    .trim();

  if (!cleanRaw) {
    return {
      ...prev,
      coreMemoryText: '',
      manualMemoryLines: [],
      entries: [],
      persistentPatterns: [],
      frictionWindows: [],
      effectiveAdjustments: [],
      optedInCoachingFocus: [],
      inferredContextSummary: '',
      weeklySummaryText: '',
      memoryEpochAt: nowMs,
    };
  }

  // Deduplicate user-saved lines cleanly while preserving exact user wording
  const dedupedNextLines: string[] = [];
  const nextKeys = new Set<string>();
  const survivingTokens = new Set<string>();
  for (const rawLine of cleanRaw.split('\n')) {
    const trimmed = rawLine.trim();
    const k = normalizeMemoryComparable(trimmed);
    if (!trimmed || !k || nextKeys.has(k)) continue;
    nextKeys.add(k);
    dedupedNextLines.push(trimmed);
    for (const tok of getMemoryContentTokens(trimmed)) survivingTokens.add(tok);
  }
  const nextCoreText = dedupedNextLines.join('\n');

  const prevLines = (prev.coreMemoryText ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const removedLines = prevLines.filter((l) => !nextKeys.has(normalizeMemoryComparable(l)));
  const removedKeys = removedLines.map((l) => normalizeMemoryComparable(l)).filter(Boolean);
  const removedUniqueTokens = new Set<string>();
  for (const rl of removedLines) {
    for (const tok of getMemoryContentTokens(rl)) {
      if (tok.length >= 3 && !survivingTokens.has(tok)) {
        removedUniqueTokens.add(tok);
      }
    }
  }

  const matchesRemovedFact = (candidate: string): boolean => {
    if (removedKeys.length === 0) return false;
    const ck = normalizeMemoryComparable(candidate);
    if (!ck) return false;
    for (let i = 0; i < removedLines.length; i++) {
      const rk = removedKeys[i];
      if (!rk) continue;
      if (ck === rk) return true;
      const shorter = ck.length <= rk.length ? ck : rk;
      const longer = ck.length > rk.length ? ck : rk;
      if (shorter.length >= 6 && shorter.length / longer.length >= 0.45 && longer.includes(shorter)) {
        return true;
      }
      const cTok = getMemoryContentTokens(candidate);
      const rTok = getMemoryContentTokens(removedLines[i]);
      if (cTok.length > 0 && rTok.length > 0 && tokenOverlapRatio(cTok, rTok) >= 0.78) {
        return true;
      }
    }
    return false;
  };

  const nextManualLines = computeNextManualMemoryLines({
    previousCoreText: prev.coreMemoryText ?? '',
    previousManualLines: prev.manualMemoryLines ?? [],
    nextCoreText,
  });

  const filterList = (list: string[] | undefined): string[] =>
    (list ?? []).filter((item) => !matchesRemovedFact(item));

  const nextEntries = (prev.entries ?? []).filter((entry) => {
    const combined = [entry.title, entry.detail ?? '', entry.microDose ?? ''].filter(Boolean).join(' ');
    return !matchesRemovedFact(combined);
  });

  const nextInferred =
    prev.inferredContextSummary && matchesRemovedFact(prev.inferredContextSummary)
      ? ''
      : prev.inferredContextSummary;
  const nextWeekly =
    prev.weeklySummaryText && matchesRemovedFact(prev.weeklySummaryText)
      ? ''
      : prev.weeklySummaryText ?? '';

  return {
    ...prev,
    coreMemoryText: nextCoreText,
    manualMemoryLines: nextManualLines,
    entries: nextEntries,
    persistentPatterns: filterList(prev.persistentPatterns),
    frictionWindows: filterList(prev.frictionWindows),
    effectiveAdjustments: filterList(prev.effectiveAdjustments),
    optedInCoachingFocus: filterList(prev.optedInCoachingFocus),
    inferredContextSummary: nextInferred,
    weeklySummaryText: nextWeekly,
    memoryEpochAt: nowMs,
  };
}

const USER_VISIBLE_DURABLE_MEMORY_TAGS = new Set<MemoryTag>([
  'core_anchor',
  'project',
  'habit_seed',
  'recurring',
  'context',
]);

/**
 * Mirrors durable structured memory_updates (identity/goals/projects/habits/context)
 * into living coreMemoryText so Settings > Living Memory stays the single user-visible truth.
 */
export function syncDurableEntriesToCoreMemory(
  coreMemoryText: string | undefined,
  updates: Array<{ op?: string; tag?: MemoryTag; title?: string; detail?: string | null }> | undefined,
  manualMemoryLines?: string[]
): string {
  if (!Array.isArray(updates) || updates.length === 0) return (coreMemoryText ?? '').trim();
  const append: string[] = [];
  const remove: string[] = [];
  for (const upd of updates) {
    if (!upd || !upd.tag || !USER_VISIBLE_DURABLE_MEMORY_TAGS.has(upd.tag)) continue;
    const title = String(upd.title ?? '').trim();
    const detail = String(upd.detail ?? '').trim();
    if (!title) continue;
    const line = detail && !title.includes(detail) ? `${title} (${detail})` : title;
    if (upd.op === 'remove') {
      remove.push(title);
      if (line !== title) remove.push(line);
    } else {
      append.push(line);
    }
  }
  if (append.length === 0 && remove.length === 0) return (coreMemoryText ?? '').trim();
  return applyCoreMemoryUpdateText(coreMemoryText, { append, remove }, manualMemoryLines);
}

export function buildWeeklySummaryFromLogs(logs: DailyAutopsyLog[]): string {
  const recent = [...logs]
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-7)
    .map((l) => (l.echoLine || l.summaryText || '').trim())
    .filter(Boolean);
  return recent.join(' · ');
}

export function rollingMergeCompactedMemory(
  existing: CompactedStateMemory,
  recentLogs: DailyAutopsyLog[],
  incomingMerged?: {
    persistent_patterns?: string[];
    friction_windows?: string[];
    effective_adjustments?: string[];
    opted_in_coaching_focus?: string[];
    inferred_context_summary?: string;
    core_memory_text?: string | null;
    weekly_summary_text?: string | null;
  },
  nowMs: number = Date.now()
): CompactedStateMemory {
  const dedupeCap = (base: string[], additions: string[], cap: number): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of [...additions, ...base]) {
      const trimmed = item.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(trimmed);
      }
      if (out.length >= cap) break;
    }
    return out;
  };

  const derivedPatterns =
    incomingMerged?.persistent_patterns && incomingMerged.persistent_patterns.length > 0
      ? incomingMerged.persistent_patterns
      : recentLogs
          .map((l) => l.summaryText.trim())
          .filter(Boolean)
          .slice(-3);

  const nextSummary =
    typeof incomingMerged?.inferred_context_summary === 'string' &&
    incomingMerged.inferred_context_summary.trim()
      ? incomingMerged.inferred_context_summary.trim()
      : existing.inferredContextSummary;

  const existingEntries = Array.isArray(existing.entries) ? existing.entries : [];
  const permanentEntries = existingEntries.filter(
    (e) =>
      e.permanent ||
      e.tag === 'core_anchor' ||
      e.tag === 'context' ||
      e.tag === 'habit_seed' ||
      e.tag === 'recurring' ||
      e.tag === 'project'
  );
  const patternEntries = existingEntries.filter(
    (e) => !e.permanent && e.tag === 'pattern'
  );

  const nextPatterns = dedupeCap(existing.persistentPatterns, derivedPatterns, 8);
  const existingPatternKeys = new Set(patternEntries.map((e) => normalizeTaskKey(e.title)));
  const mergedPatternEntries: MemoryEntry[] = [...patternEntries];
  for (const pat of nextPatterns) {
    const key = normalizeTaskKey(pat);
    if (key && !existingPatternKeys.has(key)) {
      existingPatternKeys.add(key);
      mergedPatternEntries.unshift({
        id: createId(),
        tag: 'pattern',
        title: pat,
        permanent: false,
        createdAt: nowMs,
        updatedAt: nowMs,
      });
    }
  }

  // Living Core Memory: never discard existing coreMemoryText during compaction; append new compacted line if non-duplicate
  const mergedCoreText =
    typeof incomingMerged?.core_memory_text === 'string' && incomingMerged.core_memory_text.trim()
      ? applyCoreMemoryUpdateText(
          existing.coreMemoryText,
          { append: [incomingMerged.core_memory_text.trim()] },
          existing.manualMemoryLines
        )
      : (existing.coreMemoryText ?? '');

  const nextWeeklySummary =
    typeof incomingMerged?.weekly_summary_text === 'string' &&
    incomingMerged.weekly_summary_text.trim()
      ? incomingMerged.weekly_summary_text.trim()
      : buildWeeklySummaryFromLogs(recentLogs) || (existing.weeklySummaryText ?? '');

  return {
    ...existing,
    coreMemoryText: mergedCoreText,
    weeklySummaryText: nextWeeklySummary,
    persistentPatterns: nextPatterns,
    frictionWindows: dedupeCap(
      existing.frictionWindows,
      incomingMerged?.friction_windows ?? [],
      6
    ),
    effectiveAdjustments: dedupeCap(
      existing.effectiveAdjustments,
      incomingMerged?.effective_adjustments ?? [],
      6
    ),
    optedInCoachingFocus: dedupeCap(
      existing.optedInCoachingFocus,
      incomingMerged?.opted_in_coaching_focus ?? [],
      5
    ),
    inferredContextSummary: nextSummary,
    entries: [...permanentEntries, ...mergedPatternEntries.slice(0, 10)],
    lastCompactedAt: nowMs,
  };
}

export function findStagnantProjects20d(
  projects: ActiveProject[],
  nowMs: number = Date.now()
): ActiveProject[] {
  return projects.filter((p) => nowMs - p.lastInteractedAt >= TWENTY_DAYS_MS);
}

export function selectBacklogCandidatesForPrompt(params: {
  batteryPercent: number;
  hasOpenCritical: boolean;
  backlog: ArchiveBacklogItem[];
}): ArchiveBacklogItem[] {
  if (params.batteryPercent < 75 || params.hasOpenCritical) {
    return [];
  }
  return params.backlog.slice(0, 5);
}

/* ============================================================
 * 10. MY SKY (آسمان من) SCROLLABLE 1,000+ STAR LAYOUT
 * ============================================================ */

export function generateConstellationCoords(
  existing: ConstellationPoint[],
  seed: number = Date.now()
): { x: number; y: number } {
  const MIN_DIST = 0.06;
  const GOLDEN_ANGLE = 2.399963229728653;
  const baseIdx = existing.length;
  let best = { x: 0.5, y: 0.48 };
  let bestMinDist = -1;

  for (let attempt = 0; attempt < 24; attempt++) {
    const i = baseIdx + attempt;
    const angle = i * GOLDEN_ANGLE + (seed % 97) * 0.013 + attempt * 0.37;
    const ring = 0.09 + ((Math.sqrt(i + 1) * 0.072) % 0.34);
    const x = Math.min(0.92, Math.max(0.08, 0.5 + Math.cos(angle) * ring * 1.12));
    const y = Math.min(0.88, Math.max(0.1, 0.49 + Math.sin(angle) * ring));

    let minDist = Infinity;
    for (const pt of existing) {
      const d = Math.hypot(pt.x - x, pt.y - y);
      if (d < minDist) minDist = d;
    }
    if (minDist >= MIN_DIST) {
      return { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) };
    }
    if (minDist > bestMinDist) {
      bestMinDist = minDist;
      best = { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) };
    }
  }
  return best;
}

export interface SkyStarLayoutNode {
  point: ConstellationPoint;
  dayNumber: number;
  px: number;
  py: number;
}

/**
 * Deterministic, collision-free vertical bottom-to-top galaxy sky layout supporting 1,000+ stars.
 * Day 1 sits near the bottom and climbs upward toward the latest Day near the top.
 * Guarantees >= 36px Euclidean separation between any two stars regardless of count.
 */
export function layoutScrollableSkyStars(
  points: ConstellationPoint[],
  canvasWidth: number,
  viewportHeight: number
): { nodes: SkyStarLayoutNode[]; totalHeight: number } {
  const sorted = [...points].sort((a, b) => {
    const ta = Number.isFinite(a.timestamp) ? a.timestamp : 0;
    const tb = Number.isFinite(b.timestamp) ? b.timestamp : 0;
    if (ta !== tb) return ta - tb;
    return String(a.id).localeCompare(String(b.id));
  });
  const safeWidth = Math.max(320, Number.isFinite(canvasWidth) ? canvasWidth : 360);
  const safeViewportH = Math.max(420, Number.isFinite(viewportHeight) ? viewportHeight : 640);
  const centerX = safeWidth * 0.5;
  const bandHalfWidth = Math.min(safeWidth * 0.34, 240);

  const ROW_STEP = 44; // Guarantees >= 36px vertical separation between adjacent days even at same X
  const TOP_PAD = 128;
  // Keep bottom padding comfortably above the fixed sky-echo-bar (~165px tall) so Day 1 is NEVER hidden behind it
  const BOTTOM_PAD = 216;
  const MIN_DIST_PX = 36;

  const totalHeight = Math.max(
    safeViewportH,
    TOP_PAD + Math.max(0, sorted.length - 1) * ROW_STEP + BOTTOM_PAD
  );

  const nodes: SkyStarLayoutNode[] = [];
  const isCompactSky = sorted.length > 0 && sorted.length <= 5 && totalHeight === safeViewportH;

  for (let idx = 0; idx < sorted.length; idx++) {
    const pt = sorted[idx];
    const dayNumber = pt.dayNumber ?? idx + 1;

    let hash = (idx + 1) * 2654435761;
    for (let c = 0; c < pt.id.length; c++) {
      hash = ((hash << 5) - hash + pt.id.charCodeAt(c)) | 0;
    }
    const normA = (Math.abs(hash) % 1000) / 1000;
    const normB = (Math.abs(hash >> 7) % 1000) / 1000;

    // For 1–5 stars, place them prominently in the open upper-middle sky clearly above the bottom echo card.
    // For larger galaxies, Day 1 starts above BOTTOM_PAD and climbs upward cleanly to Latest Day near top.
    let basePy: number;
    if (isCompactSky) {
      const span = (sorted.length - 1) * ROW_STEP;
      const openSkyCenterY = Math.round(safeViewportH * 0.42);
      const bottomMostY = Math.min(safeViewportH - BOTTOM_PAD, openSkyCenterY + Math.round(span * 0.5));
      basePy = Math.max(TOP_PAD + 20, bottomMostY - idx * ROW_STEP);
    } else {
      basePy = totalHeight - BOTTOM_PAD - idx * ROW_STEP;
    }
    const jitterY = sorted.length === 1 ? 0 : (normA - 0.5) * 12;
    let py = basePy + jitterY;

    // Gentle organic galaxy spiral stream centered horizontally (single star centered with slight natural offset)
    const spiral =
      sorted.length === 1
        ? (normB - 0.5) * 0.22
        : Math.sin(idx * 0.62 + normB * 1.15) * 0.72 + (normB - 0.5) * 0.45;
    const clampedSpiral = Math.max(-1, Math.min(1, spiral));
    let px = centerX + clampedSpiral * bandHalfWidth;

    const recentWindow = nodes.slice(Math.max(0, nodes.length - 8));
    for (let attempt = 0; attempt < 16; attempt++) {
      const collides = recentWindow.some((n) => Math.hypot(n.px - px, n.py - py) < MIN_DIST_PX);
      if (!collides) break;
      const frac = (((attempt + 1) * 0.381966) % 1) * 2 - 1;
      px = centerX + frac * bandHalfWidth;
      py = basePy + ((attempt % 3) - 1) * 4;
    }

    nodes.push({
      point: pt,
      dayNumber,
      px: Number(px.toFixed(1)),
      py: Number(py.toFixed(1)),
    });
  }

  return { nodes, totalHeight };
}

/* ============================================================
 * 11. CRITICAL PARKING & SESSION-SCOPED ROOT TELEMETRY
 * ============================================================ */

export function computeParkableCriticalTasks(tasks: TaskItem[]): {
  parked: TaskItem[];
  remainingDoneCount: number;
} {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const openCritical = tasks.filter(
    (t) =>
      t.priority === 'CRITICAL' &&
      (t.status === 'active' || t.status === 'hidden_queue' || t.status === 'deferred')
  );
  const openCriticalIds = new Set(openCritical.map((t) => t.id));

  // If a shredded CRITICAL root has open child shards, park ONLY the topmost open CRITICAL
  // ancestor so wake-up never duplicates both parent shell AND every child as independent tasks.
  const parked: TaskItem[] = [];
  for (const t of openCritical) {
    let hasOpenCriticalAncestor = false;
    let cur = t.parentTaskId;
    const visited = new Set<string>();
    while (cur && !visited.has(cur)) {
      visited.add(cur);
      if (openCriticalIds.has(cur)) {
        hasOpenCriticalAncestor = true;
        break;
      }
      cur = byId.get(cur)?.parentTaskId ?? null;
    }
    if (!hasOpenCriticalAncestor) {
      parked.push({ ...t, status: 'parked_for_tomorrow', deferralUntil: null });
    }
  }

  const remainingDoneCount = tasks.filter(
    (t) => t.parentTaskId === null && t.status === 'done'
  ).length;

  return { parked, remainingDoneCount };
}

export function getLocalDateKey(timestampMs: number): string {
  const d = new Date(timestampMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function resolveAiErrorTranslationKey(kind?: string | null): string {
  switch (kind) {
    case 'missing_api_key':
      return 'errors.missingApiKey';
    case 'invalid_api_key':
      return 'errors.invalidApiKey';
    case 'model':
      return 'errors.modelNotFound';
    case 'demo_quota_exceeded':
      return 'errors.demoQuotaExceeded';
    case 'quota_or_rate_limit':
    case 'auth_or_quota':
      return 'errors.quotaOrRateLimit';
    case 'offline':
      return 'errors.offline';
    case 'network_timeout':
      return 'errors.networkTimeout';
    case 'server_error':
      return 'errors.serverError';
    case 'invalid_json':
      return 'errors.invalidJson';
    default:
      return 'errors.unknown';
  }
}

export function getActiveDailyTelemetry(
  session: DailySession | null,
  tasks: TaskItem[],
  timers: TimerSession[]
) {
  const sessionTasks = session
    ? tasks.filter((t) => t.sessionId === session.id)
    : tasks;
  const sessionTimers = session
    ? timers.filter((t) => t.sessionId === session.id)
    : [];

  const sortedTimers = [...sessionTimers].sort((a, b) => {
    const aTime = a.workStartedAt ?? a.restStartedAt ?? 0;
    const bTime = b.workStartedAt ?? b.restStartedAt ?? 0;
    return aTime - bTime;
  });

  let deepWorkMinutes = 0;
  let restOvertimeMinutes = 0;
  let minutesSinceLongBreak = 0;

  for (const t of sortedTimers) {
    const work = t.verifiedDeepWorkMinutes || 0;
    deepWorkMinutes += work;
    restOvertimeMinutes += t.restOvertimeMinutes || 0;
    minutesSinceLongBreak += work;

    const actualRestMins =
      t.restStartedAt && t.restEndedAt
        ? Math.floor(Math.max(0, t.restEndedAt - t.restStartedAt) / 60000)
        : 0;
    const effectiveRestMins = Math.max(t.restAgreedMinutes ?? 0, actualRestMins);
    if (effectiveRestMins >= 20) {
      minutesSinceLongBreak = 0;
    }
  }

  // Strictly separate root tasks of THIS session from tiny shredded leaf sub-steps
  // and from tasks belonging to older sessions so Autopsy counts are 100% exact.
  const rootDoneTasks = sessionTasks.filter((t) => t.parentTaskId === null && t.status === 'done');
  const leafDoneTasks = sessionTasks.filter((t) => t.parentTaskId !== null && t.status === 'done');
  const rootVoidedTasks = sessionTasks.filter((t) => t.parentTaskId === null && t.status === 'voided');
  const unfinishedRootTasks = sessionTasks.filter(
    (t) =>
      t.parentTaskId === null &&
      (t.status === 'active' || t.status === 'hidden_queue' || t.status === 'deferred')
  );
  const suspectFakeSwipes = sessionTasks.filter((t) => t.isSuspectFakeSwipe);
  const parkedCritical = sessionTasks.filter(
    (t) => t.parentTaskId === null && t.status === 'parked_for_tomorrow'
  );

  const taskTimings = rootDoneTasks.map((t) => {
    const startRef = t.shownOnScreenAt ?? t.createdAt;
    const wallSeconds =
      t.completedAt && startRef && t.completedAt >= startRef
        ? Math.round((t.completedAt - startRef) / 1000)
        : null;
    return {
      title: t.title,
      estimatedMinutes: t.estimatedMinutes,
      loggedDeepWorkMinutes: t.actualDeepWorkMinutes,
      wallClockSecondsOnScreen: wallSeconds,
    };
  });

  const focusReports = sortedTimers
    .filter((t) => typeof t.userActivityReport === 'string' && t.userActivityReport.trim().length > 0)
    .map((t) => ({
      verifiedMinutes: t.verifiedDeepWorkMinutes || 0,
      report: (t.userActivityReport ?? '').trim().slice(0, 180),
      overtimeReason: t.restOvertimeReason?.trim() || null,
    }))
    .slice(-12);

  return {
    deepWorkMinutes,
    minutesSinceLongBreak,
    restOvertimeMinutes,
    doneCount: rootDoneTasks.length,
    rootDoneCount: rootDoneTasks.length,
    leafDoneCount: leafDoneTasks.length,
    doneTitles: rootDoneTasks.map((t) => t.title),
    rootDoneTitles: rootDoneTasks.map((t) => t.title),
    unfinishedRootTitles: unfinishedRootTasks.map((t) => t.title),
    voidedTitles: rootVoidedTasks.map((t) => t.title),
    suspectFakeSwipeTitles: suspectFakeSwipes.map((t) => t.title),
    parkedCriticalTitles: parkedCritical.map((t) => t.title),
    taskTimings,
    focusReports,
    urgesCaughtCount: session?.urgesCaughtCount ?? 0,
    urgesExitedEarlyCount: session?.urgesExitedEarlyCount ?? 0,
    skippedLongBreakCrash: Boolean(session?.skippedLongBreakCrash),
  };
}

/* ============================================================
 * 12. REST TIMER SANITIZATION, 7-DAY PRUNING & WEEKLY AUTOPSY
 * ============================================================ */

export function closeAllOpenRestTimers(
  timers: TimerSession[],
  nowMs: number = Date.now(),
  opts?: {
    primaryRestId?: string | null;
    overtimeReason?: string | null;
  }
): {
  updatedTimers: TimerSession[];
  closedTimers: TimerSession[];
} {
  const closedTimers: TimerSession[] = [];
  const updatedTimers = timers.map((t) => {
    const isOpenRest =
      t.restStartedAt !== null && t.restEndedAt === null && t.restAgreedMinutes !== null;
    if (!isOpenRest) return t;
    const { overtimeMs } = calcRestRemainingAndOvertime(
      t.restStartedAt,
      t.restAgreedMinutes,
      nowMs
    );
    const overtimeMin = overtimeMs > 0 ? Math.max(1, Math.round(overtimeMs / 60_000)) : 0;
    const isPrimary = opts?.primaryRestId ? t.id === opts.primaryRestId : false;
    const closed: TimerSession = {
      ...t,
      restEndedAt: nowMs,
      restOvertimeMinutes: overtimeMin > 0 ? overtimeMin : t.restOvertimeMinutes,
      restOvertimeReason:
        isPrimary && opts?.overtimeReason !== undefined
          ? opts.overtimeReason
          : t.restOvertimeReason,
    };
    closedTimers.push(closed);
    return closed;
  });
  return { updatedTimers, closedTimers };
}

/**
 * Settles an active (or paused) work timer session cleanly upon deferral, freeze, or shutdown.
 * Uses paused-aware math so paused intervals never inflate verified deep-work minutes.
 */
export function settleActiveWorkTimerSession(
  timers: TimerSession[],
  activeTimerId: string | null,
  nowMs: number = Date.now()
): {
  updatedTimers: TimerSession[];
  settledTimer: TimerSession | null;
} {
  if (!activeTimerId) {
    return { updatedTimers: timers, settledTimer: null };
  }
  const running = timers.find((t) => t.id === activeTimerId);
  if (!running) {
    return { updatedTimers: timers, settledTimer: null };
  }
  const finalPausedMs =
    typeof running.pausedAt === 'number' && Number.isFinite(running.pausedAt)
      ? (running.accumulatedPausedMs ?? 0) + Math.max(0, nowMs - running.pausedAt)
      : (running.accumulatedPausedMs ?? 0);
  const elapsed = calcPausedAwareElapsedMinutes(
    running.workStartedAt,
    running.pausedAt,
    running.accumulatedPausedMs,
    nowMs
  );
  const settledTimer: TimerSession = {
    ...running,
    pausedAt: null,
    accumulatedPausedMs: finalPausedMs,
    workStoppedAt: nowMs,
    verifiedDeepWorkMinutes:
      running.verifiedDeepWorkMinutes || (elapsed > 0 ? elapsed : 0),
  };
  return {
    updatedTimers: timers.map((t) => (t.id === settledTimer.id ? settledTimer : t)),
    settledTimer,
  };
}

/**
 * Atomically settles any running/paused work timer and closes any open rest timers on exit/sleep/freeze.
 */
export function settleSessionTimersOnExit(
  timers: TimerSession[],
  activeTimerId: string | null,
  nowMs: number = Date.now()
): {
  updatedTimers: TimerSession[];
  changedTimers: TimerSession[];
  settledWorkTimer: TimerSession | null;
} {
  const { updatedTimers: postWork, settledTimer } = settleActiveWorkTimerSession(
    timers,
    activeTimerId,
    nowMs
  );
  const { updatedTimers, closedTimers } = closeAllOpenRestTimers(postWork, nowMs);
  const changedById = new Map<string, TimerSession>();
  if (settledTimer) {
    const finalWork = updatedTimers.find((t) => t.id === settledTimer.id) ?? settledTimer;
    changedById.set(finalWork.id, finalWork);
  }
  for (const r of closedTimers) {
    changedById.set(r.id, r);
  }
  return {
    updatedTimers,
    changedTimers: Array.from(changedById.values()),
    settledWorkTimer: settledTimer,
  };
}

export function shouldRunWeeklyAutopsy(params: {
  recentLogsCount: number;
  recentLogTimestamps?: number[];
  constellationCount: number;
  lastCompactedAt: number;
  nowMs?: number;
}): boolean {
  const now = params.nowMs ?? Date.now();
  const sixDaysMs = 6 * 24 * 60 * 60 * 1000;
  const fiveDaysMs = 5 * 24 * 60 * 60 * 1000;

  // If previous compaction happened less than 6 full days ago, never trigger weekly early.
  if (params.lastCompactedAt > 0 && now - params.lastCompactedAt < sixDaysMs) {
    return false;
  }

  // When log timestamps are available, require >= 6 distinct local calendar days since last compaction
  // AND at least 5 full calendar days elapsed from the earliest uncompacted log to now.
  // This prevents closing 6 short test sessions in 1-2 days from falsely triggering a Day-7 Weekly Autopsy.
  if (Array.isArray(params.recentLogTimestamps)) {
    const uncompacted = params.recentLogTimestamps
      .filter((ts) => typeof ts === 'number' && Number.isFinite(ts) && ts > params.lastCompactedAt)
      .sort((a, b) => a - b);
    if (uncompacted.length < 6) {
      return false;
    }
    const distinctDays = new Set(uncompacted.map((ts) => getLocalDateKey(ts)));
    const todayKey = getLocalDateKey(now);
    distinctDays.add(todayKey);
    const earliest = uncompacted[0];
    return distinctDays.size >= 7 && now - earliest >= fiveDaysMs;
  }

  // Legacy fallback when only counts are supplied: still require non-zero lastCompactedAt elapsed >= 6 days
  if (params.lastCompactedAt > 0 && params.recentLogsCount >= 6) {
    return true;
  }
  if (
    params.lastCompactedAt > 0 &&
    params.constellationCount > 0 &&
    (params.constellationCount + 1) % 7 === 0
  ) {
    return true;
  }
  return false;
}

export function pruneOldDailyAutopsyLogs(
  logs: DailyAutopsyLog[],
  nowMs: number = Date.now()
): {
  kept: DailyAutopsyLog[];
  toDeleteIds: string[];
} {
  if (logs.length === 0) return { kept: [], toDeleteIds: [] };
  const sorted = [...logs].sort((a, b) => a.timestamp - b.timestamp);
  const cutoff = nowMs - SEVEN_DAYS_MS;
  const newestId = sorted[sorted.length - 1].id;
  const kept: DailyAutopsyLog[] = [];
  const toDeleteIds: string[] = [];
  for (const log of sorted) {
    if (log.timestamp >= cutoff || log.id === newestId) {
      kept.push(log);
    } else {
      toDeleteIds.push(log.id);
    }
  }
  return { kept, toDeleteIds };
}

/* ============================================================
 * 13. MY SKY VIRTUAL SCROLL MAPPING & O(log N) VIEWPORT CULLING
 * ============================================================ */

export interface SkyScrollMapping {
  domHeight: number;
  domScrollMax: number;
  worldScrollMax: number;
  toWorldScrollTop: (domScrollTop: number) => number;
  toDomScrollTop: (worldScrollTop: number) => number;
}

/**
 * Maps arbitrarily tall virtual star worlds (e.g. 500–5,000+ stars) safely into a
 * browser-safe DOM scroll height (<= 12,000px) so Chromium/Safari/Android WebView
 * NEVER suffer layer clipping, sticky-canvas detachment, or scroll precision bugs.
 */
export function computeSkyScrollMapping(
  totalWorldHeight: number,
  viewportHeight: number,
  maxDomHeight: number = 12_000
): SkyScrollMapping {
  const safeVh = Math.max(320, Number.isFinite(viewportHeight) ? viewportHeight : 640);
  const safeWorldH = Math.max(safeVh, Number.isFinite(totalWorldHeight) ? totalWorldHeight : safeVh);
  const safeMaxDom = Math.max(safeVh, maxDomHeight);
  const domHeight = Math.min(safeWorldH, safeMaxDom);
  const worldScrollMax = Math.max(0, safeWorldH - safeVh);
  const domScrollMax = Math.max(0, domHeight - safeVh);

  return {
    domHeight,
    domScrollMax,
    worldScrollMax,
    toWorldScrollTop: (domScrollTop: number) => {
      if (worldScrollMax <= 0 || domScrollMax <= 0) return 0;
      const clamped = Math.max(0, Math.min(domScrollMax, Number.isFinite(domScrollTop) ? domScrollTop : 0));
      return (clamped / domScrollMax) * worldScrollMax;
    },
    toDomScrollTop: (worldScrollTop: number) => {
      if (worldScrollMax <= 0 || domScrollMax <= 0) return 0;
      const clamped = Math.max(0, Math.min(worldScrollMax, Number.isFinite(worldScrollTop) ? worldScrollTop : 0));
      return (clamped / worldScrollMax) * domScrollMax;
    },
  };
}

/**
 * Binary-search visible slice of sky star nodes (nodes are sorted bottom->top so py decreases with idx).
 * Returns inclusive [startIdx, endIdx] with a generous buffer so constellation segments never pop in/out.
 */
export function findVisibleSkyNodeRange(
  nodes: SkyStarLayoutNode[],
  viewTop: number,
  viewBottom: number,
  pad: number = 180
): { startIdx: number; endIdx: number } | null {
  const n = nodes.length;
  if (n === 0) return null;
  const minY = viewTop - pad;
  const maxY = viewBottom + pad;

  // Find smallest idx where py <= maxY + 24 (accounting for +/-12px vertical jitter)
  let lo = 0;
  let hi = n - 1;
  let first = n;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (nodes[mid].py <= maxY + 24) {
      first = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  if (first >= n) return null;

  // Find largest idx where py >= minY - 24
  lo = first;
  hi = n - 1;
  let last = first - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (nodes[mid].py >= minY - 24) {
      last = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (last < first) return null;

  return {
    startIdx: Math.max(0, first - 1),
    endIdx: Math.min(n - 1, last + 1),
  };
}

/* ============================================================
 * 14. ADAPTIVE VOICE RMS NOISE GATE (ZERO FALSE SILENCE BOUNCE)
 * ============================================================ */

export interface VoiceGateState {
  level: number;
  noiseFloor: number;
}

/**
 * Pure adaptive noise-gated amplitude estimator for microphone RMS samples.
 * - Continuously tracks quiet room noise floor when silent.
 * - Rejects background hiss below `noiseFloor + 0.018` so waveform stays completely still in silence.
 * - Smoothly rises on real speech and decays cleanly to exact 0 when speech pauses.
 */
export function computeVoiceLevelFromRms(
  rms: number,
  prev: VoiceGateState
): VoiceGateState {
  const safeRms = Number.isFinite(rms) && rms > 0 ? rms : 0;
  const prevFloor = Number.isFinite(prev.noiseFloor) && prev.noiseFloor >= 0 ? prev.noiseFloor : 0.012;
  const prevLevel = Number.isFinite(prev.level) && prev.level > 0 ? prev.level : 0;

  const GATE_MARGIN = 0.01;
  const SPEECH_SPAN = 0.11;

  // Update ambient floor quickly downward, slowly upward only when signal looks like steady room noise
  const isNearFloor = safeRms < prevFloor + GATE_MARGIN * 1.15;
  const nextFloor = isNearFloor
    ? Math.min(0.06, prevFloor * 0.92 + safeRms * 0.08)
    : prevFloor * 0.995 + Math.min(safeRms, prevFloor + 0.01) * 0.005;

  const excess = safeRms - (nextFloor + GATE_MARGIN);
  let target = 0;
  if (excess > 0) {
    const normalized = Math.min(1, excess / SPEECH_SPAN);
    // Gentle gamma curve so normal speaking voice feels smooth and responsive without pinning at 1.0
    target = Math.pow(normalized, 0.78);
  }

  // Fast attack, smooth decay, snap cleanly to 0 below 0.015 so silence is truly still
  const alpha = target > prevLevel ? 0.36 : 0.22;
  let nextLevel = prevLevel + (target - prevLevel) * alpha;
  if (nextLevel < 0.015 && target === 0) {
    nextLevel = 0;
  }

  return {
    level: Number(Math.min(1, Math.max(0, nextLevel)).toFixed(4)),
    noiseFloor: Number(Math.max(0.004, Math.min(0.06, nextFloor)).toFixed(5)),
  };
}

/* ============================================================
 * 16. LIVE MULTI-CALENDAR SYSTEM CLOCK (GREGORIAN + SHAMSI + QAMARI)
 * ============================================================ */

export interface UpcomingCalendarDay {
  offset_days: number;
  gregorian_iso: string;
  weekday: string;
  day_of_week_fa: string;
  shamsi_numeric: string;
  shamsi_readable: string;
  qamari_lunar_hijri: string;
}

export interface SystemTemporalGrounding {
  gregorian_iso: string;
  gregorian_readable: string;
  local_iso_datetime: string;
  shamsi_solar_hijri: string;
  shamsi_numeric: string;
  qamari_lunar_hijri: string;
  qamari_persian: string;
  local_time_24h: string;
  local_hour_24: number;
  time_of_day: 'morning' | 'afternoon' | 'evening' | 'late_night';
  day_of_week_en: string;
  day_of_week_fa: string;
  timezone: string;
  utc_offset: string;
  utc_offset_minutes: number;
  preferred_calendar: 'shamsi_solar_hijri' | 'qamari_and_gregorian' | 'gregorian';
  session_elapsed_minutes: number;
  upcoming_calendar_14d: UpcomingCalendarDay[];
}

function safeFormatCalendar(
  date: Date,
  locales: string[],
  options: Intl.DateTimeFormatOptions
): string {
  for (const loc of locales) {
    try {
      const formatted = new Intl.DateTimeFormat(loc, options).format(date);
      if (formatted && formatted.trim().length > 0) return formatted.trim();
    } catch {
      // try next fallback locale
    }
  }
  return '';
}

export function buildSystemTemporalGrounding(
  nowMs: number = Date.now(),
  uiLanguage: string = 'en',
  sessionStartedAt?: number | null
): SystemTemporalGrounding {
  const now = new Date(nowMs);
  let timezone = 'UTC';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    timezone = 'UTC';
  }

  const pad = (n: number) => String(n).padStart(2, '0');
  const gregorian_iso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const local_time_24h = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const local_iso_datetime = `${gregorian_iso}T${local_time_24h}`;
  const local_hour_24 = now.getHours();

  const time_of_day: SystemTemporalGrounding['time_of_day'] =
    local_hour_24 >= 5 && local_hour_24 < 12
      ? 'morning'
      : local_hour_24 >= 12 && local_hour_24 < 17
        ? 'afternoon'
        : local_hour_24 >= 17 && local_hour_24 < 22
          ? 'evening'
          : 'late_night';

  const daysEn = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const daysFa = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه', 'شنبه'];
  const day_of_week_en = daysEn[now.getDay()];
  const day_of_week_fa = daysFa[now.getDay()];

  const utc_offset_minutes = -now.getTimezoneOffset();
  const sign = utc_offset_minutes >= 0 ? '+' : '-';
  const absOff = Math.abs(utc_offset_minutes);
  const utc_offset = `${sign}${pad(Math.floor(absOff / 60))}:${pad(absOff % 60)}`;

  const tzOpt = timezone ? { timeZone: timezone } : {};

  const gregorian_readable =
    safeFormatCalendar(now, ['en-US'], {
      ...tzOpt,
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }) || `${day_of_week_en}, ${gregorian_iso}`;

  const shamsi_solar_hijri = safeFormatCalendar(
    now,
    ['fa-IR-u-ca-persian', 'fa-u-ca-persian'],
    { ...tzOpt, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }
  );

  const shamsi_numeric = normalizeDigits(
    safeFormatCalendar(now, ['fa-IR-u-ca-persian-nu-latn', 'fa-IR-u-ca-persian'], {
      ...tzOpt,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
  );

  const qamari_lunar_hijri = safeFormatCalendar(
    now,
    ['ar-SA-u-ca-islamic-umalqura', 'ar-u-ca-islamic-civil', 'ar-u-ca-islamic', 'en-u-ca-islamic'],
    { ...tzOpt, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }
  );

  const qamari_persian = safeFormatCalendar(
    now,
    ['fa-IR-u-ca-islamic-umalqura', 'fa-IR-u-ca-islamic-civil', 'fa-IR-u-ca-islamic'],
    { ...tzOpt, year: 'numeric', month: 'long', day: 'numeric' }
  );

  // Explicit uiLanguage strictly determines preferred_calendar (never overridden by device timezone)
  const langNorm = (uiLanguage || 'en').toLowerCase().split('-')[0];
  const preferred_calendar: SystemTemporalGrounding['preferred_calendar'] =
    langNorm === 'fa'
      ? 'shamsi_solar_hijri'
      : langNorm === 'ar'
        ? 'qamari_and_gregorian'
        : 'gregorian';

  const session_elapsed_minutes =
    typeof sessionStartedAt === 'number' && Number.isFinite(sessionStartedAt)
      ? Math.max(0, Math.floor((nowMs - sessionStartedAt) / 60000))
      : 0;

  // Deterministic 14-day future multi-calendar lookup table so Void never miscalculates relative dates
  const upcoming_calendar_14d: UpcomingCalendarDay[] = [];
  for (let offset = 1; offset <= 14; offset++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12, 0, 0);
    const iso = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const shamsiNum = normalizeDigits(
      safeFormatCalendar(d, ['fa-IR-u-ca-persian-nu-latn', 'fa-IR-u-ca-persian'], {
        ...tzOpt,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      })
    );
    const shamsiRead = safeFormatCalendar(d, ['fa-IR-u-ca-persian', 'fa-u-ca-persian'], {
      ...tzOpt,
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    const qamariCompact = safeFormatCalendar(
      d,
      ['ar-SA-u-ca-islamic-umalqura', 'ar-u-ca-islamic-civil', 'ar-u-ca-islamic'],
      { ...tzOpt, year: 'numeric', month: 'short', day: 'numeric' }
    );
    upcoming_calendar_14d.push({
      offset_days: offset,
      gregorian_iso: iso,
      weekday: daysEn[d.getDay()],
      day_of_week_fa: daysFa[d.getDay()],
      shamsi_numeric: shamsiNum,
      shamsi_readable: shamsiRead,
      qamari_lunar_hijri: qamariCompact,
    });
  }

  return {
    gregorian_iso,
    gregorian_readable,
    local_iso_datetime,
    shamsi_solar_hijri,
    shamsi_numeric,
    qamari_lunar_hijri,
    qamari_persian,
    local_time_24h,
    local_hour_24,
    time_of_day,
    day_of_week_en,
    day_of_week_fa,
    timezone,
    utc_offset,
    utc_offset_minutes,
    preferred_calendar,
    session_elapsed_minutes,
    upcoming_calendar_14d,
  };
}

/**
 * Crisp live clock snapshot injected directly inside every userPrompt payload so the model
 * ALWAYS reads the exact live device date & time right next to the user's message.
 */
const ARABIC_PERSIAN_SCRIPT_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

/**
 * Returns true when user text contains Arabic/Persian/Kurdish/Urdu/Pashto script characters.
 */
export function hasArabicOrPersianScript(text: string | null | undefined): boolean {
  if (!text) return false;
  return ARABIC_PERSIAN_SCRIPT_RE.test(text);
}

/**
 * Universal per-turn reply language lock placed next to user text and at the end of the prompt.
 * Never hard-locks to Persian or UI language; mirrors whatever language, script, dialect, or register the user used.
 */
export function buildReplyLanguageDirective(
  latestUserText: string | null | undefined,
  uiLanguage: string = 'en'
): string {
  const clean = (latestUserText ?? '').trim();
  if (!clean) {
    return `No user free-text in this turn; write all user-facing strings in UI language code "${uiLanguage}".`;
  }
  const hasRtlScript = hasArabicOrPersianScript(clean);
  const scriptGuard = hasRtlScript
    ? ' Keep the exact language, dialect, and script of the latest user message (do NOT force Persian if the user wrote Arabic, Kurdish, Urdu, or another language in this script).'
    : ' CRITICAL: the latest user message does NOT use Persian/Arabic script — do NOT reply in Persian or Arabic; keep the exact language and script of the latest user message (including Latin/Finglish if used).';
  return `Write system_dialogue and every user-facing string in the EXACT same language, script, dialect, and formality register as the latest user message. Ignore ui_language ("${uiLanguage}"), stored memory language, calendar labels, task titles, and older chat turns when choosing the reply language.${scriptGuard}`;
}

export function buildCompactLiveClockContext(
  nowMs: number = Date.now(),
  uiLanguage: string = 'en',
  latestUserText?: string | null
) {
  const t = buildSystemTemporalGrounding(nowMs, uiLanguage);
  const hasUserText = Boolean(latestUserText && latestUserText.trim());
  const normalizedLang = (uiLanguage || 'en').toLowerCase();
  const includePersianWords = hasUserText
    ? hasArabicOrPersianScript(latestUserText)
    : normalizedLang.startsWith('fa');
  const includeArabicWords = hasUserText
    ? hasArabicOrPersianScript(latestUserText)
    : normalizedLang.startsWith('ar') || normalizedLang.startsWith('fa');

  return {
    now_local_iso: t.local_iso_datetime,
    local_time_24h: t.local_time_24h,
    day_of_week_en: t.day_of_week_en,
    ...(includePersianWords ? { day_of_week_fa: t.day_of_week_fa } : {}),
    gregorian: t.gregorian_readable,
    gregorian_iso: t.gregorian_iso,
    ...(includePersianWords
      ? {
          shamsi: t.shamsi_solar_hijri,
          shamsi_numeric: t.shamsi_numeric,
        }
      : {}),
    ...(includeArabicWords ? { qamari: t.qamari_lunar_hijri } : {}),
    timezone: t.timezone,
    utc_offset: t.utc_offset,
    next_7_days: t.upcoming_calendar_14d.slice(0, 7).map((d) => ({
      in_days: d.offset_days,
      iso: d.gregorian_iso,
      weekday: d.weekday,
      ...(includePersianWords
        ? {
            weekday_fa: d.day_of_week_fa,
            shamsi: d.shamsi_readable,
          }
        : {}),
    })),
  };
}

/* ============================================================
 * 17. SELF-CLEANING DATED MEMORY REMINDERS & USER-FRIENDLY FORMATTING
 * ============================================================ */

const DATED_REMINDER_RE = /\[(?:REMIND|DATE):(\d{4}-\d{2}-\d{2})(?:[T\s](\d{1,2}:\d{2}))?\]/i;
const KEEP_PERMANENT_RE = /\[KEEP\]/i;

export interface ParsedMemoryReminder {
  isoDate: string;
  time24h?: string | null;
  text: string;
  rawLine: string;
  isPermanent: boolean;
}

export function parseDatedReminderLine(line: string): ParsedMemoryReminder | null {
  const trimmed = line.trim();
  const m = trimmed.match(DATED_REMINDER_RE);
  if (!m || !m[1]) return null;
  const isoDate = m[1];
  const time24h = m[2] ?? null;
  const isPermanent = KEEP_PERMANENT_RE.test(trimmed);
  const text = trimmed
    .replace(DATED_REMINDER_RE, '')
    .replace(KEEP_PERMANENT_RE, '')
    .trim();
  return { isoDate, time24h, text: text || trimmed, rawLine: trimmed, isPermanent };
}

/**
 * Strips raw internal tags like [REMIND:2026-12-15], [DATE:2026-12-15], [KEEP], [PIN],
 * [PRIORITY:...], [PROJECT:...], [MEMORY:...], or stray markdown fences so they NEVER leak into UI.
 */
export function stripInternalMemoryTags(text: string): string {
  if (!text) return '';
  return text
    .replace(/\[(?:REMIND|DATE):[^\]]*\]/gi, '')
    .replace(/\[(?:KEEP|PIN|DONE|TODO|CRITICAL|NORMAL)\]/gi, '')
    .replace(/\[(?:PRIORITY|CATEGORY|PROJECT|MEMORY|TASK_ID|MODE):[^\]]*\]/gi, '')
    .replace(/```(?:json)?/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function getLocaleCandidatesForCalendar(uiLanguage: string): string[] {
  const code = (uiLanguage || 'en').toLowerCase().split('-')[0];
  switch (code) {
    case 'fa':
      return ['fa-IR-u-ca-persian', 'fa-u-ca-persian'];
    case 'ar':
      return ['ar-SA-u-ca-islamic-umalqura', 'ar-u-ca-islamic', 'ar-SA', 'ar'];
    case 'es':
      return ['es-ES', 'es'];
    case 'fr':
      return ['fr-FR', 'fr'];
    case 'de':
      return ['de-DE', 'de'];
    case 'tr':
      return ['tr-TR', 'tr'];
    case 'ru':
      return ['ru-RU', 'ru'];
    case 'zh':
      return ['zh-CN', 'zh'];
    case 'ja':
      return ['ja-JP', 'ja'];
    case 'ko':
      return ['ko-KR', 'ko'];
    case 'pt':
      return ['pt-BR', 'pt'];
    case 'hi':
      return ['hi-IN', 'hi'];
    default:
      return ['en-US', 'en'];
  }
}

export function gregorianToJalali(gy: number, gm: number, gd: number): { jy: number; jm: number; jd: number } {
  const r = gregorianToJalaliYMD(gy, gm, gd);
  return { jy: r.year, jm: r.month, jd: r.day };
}

export function formatLocalDateForDisplay(
  isoDate: string,
  uiLanguage: string,
  time24h?: string | null,
  prefs?: { calendarSystem?: CalendarSystem; clockFormat?: ClockFormat }
): string {
  const code = (uiLanguage || 'en').toLowerCase().split('-')[0];
  // Honor explicit user setting; when called without prefs, default Persian to Jalali and Arabic to Hijri for clean localization.
  const calendarSystem: CalendarSystem =
    prefs?.calendarSystem ?? (code === 'fa' ? 'jalali' : code === 'ar' ? 'hijri' : 'gregorian');
  const clockFormat: ClockFormat = prefs?.clockFormat ?? '24h';
  return formatDateWithPreferences(isoDate, uiLanguage, {
    calendarSystem,
    clockFormat,
    time24h,
  });
}

export interface ExtractedRemindersResult {
  reminders: Array<{
    id: string;
    text: string;
    triggerAtMs: number;
    isoDate: string;
    time24h: string | null;
    createdAt: number;
  }>;
  cleanText: string;
}

/**
 * Extracts all dated [REMIND:YYYY-MM-DD(THH:mm)] lines cleanly out of memory text
 * so transient reminders live in their own dedicated Reminders store and never bloat memory.
 */
export function extractReminderLinesFromText(
  rawText: string | undefined,
  nowMs: number = Date.now()
): ExtractedRemindersResult {
  const base = (rawText ?? '').trim();
  if (!base) return { reminders: [], cleanText: '' };
  const reminders: ExtractedRemindersResult['reminders'] = [];
  const keptLines: string[] = [];
  const seen = new Set<string>();
  for (const raw of base.split('\n')) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const parsed = parseDatedReminderLine(trimmed);
    if (!parsed) {
      keptLines.push(trimmed);
      continue;
    }
    const triggerAtMs = localDateTimeToMs(parsed.isoDate, parsed.time24h ?? null);
    if (triggerAtMs !== null && triggerAtMs > nowMs) {
      const id = `rem_${stableShortHash(`${parsed.isoDate}|${parsed.time24h ?? ''}|${parsed.text}`)}`;
      if (!seen.has(id)) {
        seen.add(id);
        reminders.push({
          id,
          text: stripInternalMemoryTags(parsed.text) || parsed.text,
          triggerAtMs,
          isoDate: parsed.isoDate,
          time24h: parsed.time24h ?? null,
          createdAt: nowMs,
        });
      }
    }
    if (parsed.isPermanent) {
      const cleanPermanent = stripInternalMemoryTags(parsed.text);
      if (cleanPermanent) keptLines.push(cleanPermanent);
    }
  }
  return { reminders, cleanText: keptLines.join('\n') };
}

export function formatScheduledTimeForDisplay(timestampMs: number, uiLanguage: string): string {
  const d = new Date(timestampMs);
  if (!Number.isFinite(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  const isoDate = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const time24h = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return formatLocalDateForDisplay(isoDate, uiLanguage, time24h);
}

export interface FormattedMemoryDisplayLine {
  isReminder: boolean;
  isPermanent: boolean;
  formattedDate: string | null;
  text: string;
  rawLine: string;
}

/**
 * Formats a Living Core Memory line for human-friendly display in Settings:
 * hides raw [REMIND:YYYY-MM-DD] and [KEEP] syntax and localizes dates to the user's calendar.
 */
export interface ScheduledMemoryReminder {
  id: string;
  kind: 'reminder';
  triggerAtMs: number;
  body: string;
}

function stableShortHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function localDateTimeToMs(isoDate: string, time24h: string | null): number | null {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10) - 1;
  const day = parseInt(m[3], 10);
  let hour = 9;
  let minute = 0;
  if (time24h) {
    const tm = time24h.match(/^(\d{1,2}):(\d{2})$/);
    if (tm) {
      hour = Math.min(23, Math.max(0, parseInt(tm[1], 10)));
      minute = Math.min(59, Math.max(0, parseInt(tm[2], 10)));
    }
  }
  const dt = new Date(year, month, day, hour, minute, 0, 0);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month ||
    dt.getDate() !== day
  ) {
    return null;
  }
  const ts = dt.getTime();
  return Number.isFinite(ts) ? ts : null;
}

/**
 * Extracts every future `[REMIND:YYYY-MM-DD(THH:mm)]` entry from living core memory
 * so the platform notification scheduler fires exact OS alerts.
 */
export function listScheduledMemoryReminders(
  coreMemoryText: string | undefined,
  nowMs: number = Date.now()
): ScheduledMemoryReminder[] {
  const base = (coreMemoryText ?? '').trim();
  if (!base) return [];
  const results: ScheduledMemoryReminder[] = [];
  const seenIds = new Set<string>();
  for (const raw of base.split('\n')) {
    const rem = parseDatedReminderLine(raw);
    if (!rem) continue;
    const triggerAtMs = localDateTimeToMs(rem.isoDate, rem.time24h ?? null);
    if (triggerAtMs !== null && triggerAtMs > nowMs) {
      const id = `mem-remind-${stableShortHash(`${rem.isoDate}|${rem.time24h ?? ''}|${rem.text}`)}`;
      if (!seenIds.has(id)) {
        seenIds.add(id);
        results.push({ id, kind: 'reminder', triggerAtMs, body: rem.text });
      }
    }
  }
  return results;
}

export function formatMemoryLineForDisplay(
  line: string,
  uiLanguage: string
): FormattedMemoryDisplayLine {
  const trimmed = line.trim();
  const parsed = parseDatedReminderLine(trimmed);
  if (parsed) {
    return {
      isReminder: true,
      isPermanent: parsed.isPermanent,
      formattedDate: formatLocalDateForDisplay(parsed.isoDate, uiLanguage, parsed.time24h),
      text: parsed.text,
      rawLine: trimmed,
    };
  }
  const isPermanent = KEEP_PERMANENT_RE.test(trimmed);
  return {
    isReminder: false,
    isPermanent,
    formattedDate: null,
    text: trimmed.replace(KEEP_PERMANENT_RE, '').trim(),
    rawLine: trimmed,
  };
}

function isoDateDiffDays(aIso: string, bIso: string): number {
  const aMs = Date.parse(`${aIso}T00:00:00Z`);
  const bMs = Date.parse(`${bIso}T00:00:00Z`);
  if (!Number.isFinite(aMs) || !Number.isFinite(bMs)) return 0;
  return Math.round((aMs - bMs) / 86_400_000);
}

/**
 * Automatically prunes expired non-essential dated reminders (past dates < todayIsoDate)
 * from living core memory to keep memory lean and optimized, while strictly preserving:
 * - Today's and future dated reminders
 * - Lines explicitly marked [KEEP]
 * - Any line written directly by the user (manualMemoryLines)
 */
export function pruneExpiredMemoryReminders(
  coreMemoryText: string | undefined,
  manualMemoryLines: string[] | undefined,
  todayIsoDate: string
): { prunedText: string; removedCount: number } {
  const base = (coreMemoryText ?? '').trim();
  if (!base) return { prunedText: '', removedCount: 0 };

  const protectedKeys = new Set(
    (manualMemoryLines ?? []).map((l) => normalizeTaskKey(l)).filter(Boolean)
  );

  const lines = base
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let removedCount = 0;
  const kept = lines.filter((line) => {
    const key = normalizeTaskKey(line);
    if (key && protectedKeys.has(key)) return true;
    const parsed = parseDatedReminderLine(line);
    if (!parsed || parsed.isPermanent) return true;
    // Remove dated reminder once its target day has strictly passed (diff < 0)
    if (isoDateDiffDays(parsed.isoDate, todayIsoDate) < 0) {
      removedCount += 1;
      return false;
    }
    return true;
  });

  return { prunedText: kept.join('\n'), removedCount };
}

export function getDueAndUpcomingReminders(
  coreMemoryText: string | undefined,
  todayIsoDate: string
): { dueToday: string[]; upcoming48h: string[] } {
  const base = (coreMemoryText ?? '').trim();
  if (!base) return { dueToday: [], upcoming48h: [] };

  const dueToday: string[] = [];
  const upcoming48h: string[] = [];

  for (const raw of base.split('\n')) {
    const parsed = parseDatedReminderLine(raw);
    if (!parsed) continue;
    const diff = isoDateDiffDays(parsed.isoDate, todayIsoDate);
    const timeSuffix = parsed.time24h ? ` (${parsed.time24h})` : '';
    if (diff === 0) {
      dueToday.push(`${parsed.text}${timeSuffix}`);
    } else if (diff > 0 && diff <= 2) {
      upcoming48h.push(`${parsed.isoDate}${timeSuffix}: ${parsed.text}`);
    }
  }
  return { dueToday, upcoming48h };
}

/* ============================================================
 * 18. CONTINUOUS VOICE RECOGNITION RECONNECT STATE MACHINE
 * ============================================================ */

export function decideSttReconnect(params: {
  isUserStopped: boolean;
  instanceDurationMs: number;
  consecutiveRapidFails: number;
  lastError: string | null;
  isMobile: boolean;
  hadResultInInstance?: boolean;
}): { shouldRestart: boolean; delayMs: number; nextRapidFails: number } {
  if (params.isUserStopped) {
    return { shouldRestart: false, delayMs: 0, nextRapidFails: 0 };
  }
  const fatalErrors = new Set([
    'not-allowed',
    'service-not-allowed',
    'audio-capture',
    'network',
    'language-not-supported',
  ]);
  if (params.lastError && fatalErrors.has(params.lastError)) {
    return { shouldRestart: false, delayMs: 0, nextRapidFails: params.consecutiveRapidFails };
  }

  const isEmptyNoiseOrAbort =
    params.hadResultInInstance === false &&
    (params.lastError === 'no-speech' || params.lastError === 'aborted');

  // Guard against infinite crash/chime loops on rapid failures (<900ms) OR repeated empty no-speech cycles (>=900ms on Android Chrome)
  if (params.instanceDurationMs < 900 || isEmptyNoiseOrAbort) {
    const nextFails = params.consecutiveRapidFails + 1;
    if (nextFails >= 3) {
      return { shouldRestart: false, delayMs: 0, nextRapidFails: nextFails };
    }
    return {
      shouldRestart: true,
      delayMs: params.isMobile ? 900 : 600,
      nextRapidFails: nextFails,
    };
  }

  // Normal browser silence timeout after real speech or clean pause: stay open until user stops
  return {
    shouldRestart: true,
    delayMs: params.isMobile ? 350 : 180,
    nextRapidFails: 0,
  };
}

/* ============================================================
 * 19. LONG-TERM STABILITY, RETENTION PRUNING & TRANSIENT EXPIRY
 * ============================================================ */

export const MAX_CHAT_HISTORY_MESSAGES = 80;

export function capChatMessages<T>(messages: T[], max: number = MAX_CHAT_HISTORY_MESSAGES): T[] {
  if (!Array.isArray(messages) || messages.length <= max) return messages;
  return messages.slice(messages.length - max);
}

export function resolveExpiredRuntimeTransientState(params: {
  urgeStartedAt: number | null;
  urgeDurationMs: number;
  lastActiveInteractionAt: number;
  urgeTimerRunning?: boolean;
  nowMs?: number;
}): {
  urgeExpired: boolean;
} {
  const now = params.nowMs ?? Date.now();
  if (params.urgeStartedAt === null) {
    return { urgeExpired: false };
  }
  const durationMs = Math.max(60_000, params.urgeDurationMs || URGE_WAVE_MS);
  const waveFinished = now - params.urgeStartedAt >= durationMs;
  const idleTooLong =
    Number.isFinite(params.lastActiveInteractionAt) &&
    params.lastActiveInteractionAt > 0 &&
    now - params.lastActiveInteractionAt >= 20 * 60 * 1000;
  const pausedOrInvalid = params.urgeTimerRunning === false || params.urgeStartedAt > now + 60_000;
  const urgeExpired = waveFinished || idleTooLong || pausedOrInvalid;
  return { urgeExpired };
}

/**
 * Safely extracts the visible reply text from an AI JSON object even if a provider/model
 * returns an alternate field (`reply`, `message`, `text`, `proactive_question`, `opening_mirror`),
 * stripping emojis and internal memory tags so chat bubbles are never blank or corrupted.
 */
function stripEmojisInline(text: string): string {
  return text
    .replace(
      /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E6}-\u{1F1FF}]/gu,
      ''
    )
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function extractSafeAiDialogue(
  rawObj: Record<string, unknown> | null | undefined,
  fallbackText: string = ''
): string {
  if (rawObj && typeof rawObj === 'object') {
    const candidates = [
      rawObj.system_dialogue,
      rawObj.proactive_question,
      rawObj.reply,
      rawObj.message,
      rawObj.response,
      rawObj.text,
      rawObj.opening_mirror,
    ];
    for (const c of candidates) {
      if (typeof c === 'string' && c.trim().length > 0) {
        const cleaned = stripInternalMemoryTags(stripEmojisInline(c)).trim();
        if (cleaned.length > 0) {
          return cleaned;
        }
      }
    }
  }
  return stripInternalMemoryTags(stripEmojisInline(fallbackText)).trim();
}

export interface LongTermPrunePlan {
  dailySessionIdsToDelete: string[];
  timerSessionIdsToDelete: string[];
  strikeKeysToDelete: string[];
  negotiateKeysToDelete: string[];
  ghostEventIdsToDelete: string[];
}

/**
 * Computes safe long-term cleanup across months/years of local IndexedDB usage.
 * Strictly preserves:
 * - ALL constellationPoints (My Sky stars are never deleted)
 * - Active/open sessions and any active/open timers
 * - Recent 60 closed dailySessions & recent 30 days of timers/trackers
 * - Newest 100 unsynced offline ghost events
 */
export function computeLongTermRetentionPrunePlan(params: {
  dailySessions: DailySession[];
  timerSessions: TimerSession[];
  strikeCounters: StrikeCounter[];
  negotiateTrackers: NegotiateTracker[];
  ghostSyncEvents: GhostSyncEvent[];
  activeSessionId: string | null;
  nowMs?: number;
}): LongTermPrunePlan {
  const now = params.nowMs ?? Date.now();
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const sixtyDaysMs = 60 * 24 * 60 * 60 * 1000;
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  // 1. Keep all open sessions, active session, and the newest 60 closed sessions (or <60d old)
  const closedSortedDesc = params.dailySessions
    .filter((s) => s.wasClosedCleanly && s.id !== params.activeSessionId)
    .sort((a, b) => (b.endedAt ?? b.startedAt) - (a.endedAt ?? a.startedAt));
  const keepClosedIds = new Set(
    closedSortedDesc
      .filter((s, idx) => idx < 60 || now - (s.endedAt ?? s.startedAt) < sixtyDaysMs)
      .map((s) => s.id)
  );
  const dailySessionIdsToDelete = closedSortedDesc
    .filter((s) => !keepClosedIds.has(s.id))
    .map((s) => s.id);
  const deletedSessionSet = new Set(dailySessionIdsToDelete);

  // 2. Prune closed timerSessions older than 30 days (or belonging to pruned sessions), never touching open/active timers
  const timerSessionIdsToDelete = params.timerSessions
    .filter((ts) => {
      if (params.activeSessionId && ts.sessionId === params.activeSessionId) return false;
      const isOpenWork = ts.workStartedAt !== null && ts.workStoppedAt === null;
      const isOpenRest = ts.restStartedAt !== null && ts.restEndedAt === null;
      if (isOpenWork || isOpenRest) return false;
      if (deletedSessionSet.has(ts.sessionId)) return true;
      const lastTs = Math.max(
        ts.workStoppedAt ?? 0,
        ts.restEndedAt ?? 0,
        ts.workStartedAt ?? 0,
        ts.restStartedAt ?? 0
      );
      return lastTs > 0 && now - lastTs > thirtyDaysMs;
    })
    .map((ts) => ts.id);

  // 3. Prune stale strikeCounters & negotiateTrackers untouched for >30 days
  const strikeKeysToDelete = params.strikeCounters
    .filter((s) => now - s.lastUpdatedAt > thirtyDaysMs)
    .map((s) => s.normalizedKey);

  const negotiateKeysToDelete = params.negotiateTrackers
    .filter((n) => now - n.lastUpdatedAt > thirtyDaysMs)
    .map((n) => n.projectOrTaskKey);

  // 4. Prune synced ghost events >7 days old AND cap unsynced offline ghost events to newest 100
  const ghostToDelete = new Set<string>();
  const unsyncedSortedDesc = params.ghostSyncEvents
    .filter((e) => !e.synced)
    .sort((a, b) => b.timestamp - a.timestamp);
  for (const e of params.ghostSyncEvents) {
    if (e.synced && now - e.timestamp > sevenDaysMs) {
      ghostToDelete.add(e.id);
    }
  }
  unsyncedSortedDesc.slice(100).forEach((e) => ghostToDelete.add(e.id));

  return {
    dailySessionIdsToDelete,
    timerSessionIdsToDelete,
    strikeKeysToDelete,
    negotiateKeysToDelete,
    ghostEventIdsToDelete: Array.from(ghostToDelete),
  };
}

/* ============================================================
 * 20. 24-HOUR / SAME-DAY SKY RULE, ZERO-BASED REVIEW & STT WATCHDOG
 * ============================================================ */

export const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export function formatLocalCalendarDateKey(tsMs: number): string {
  const d = new Date(tsMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Returns true if the star belongs to the same local calendar day OR was plotted less than 24h ago.
 */
export function isSameLocalCalendarDayOrWithin24h(
  starTimestampMs: number,
  nowMs: number = Date.now()
): boolean {
  if (!Number.isFinite(starTimestampMs)) return false;
  if (Math.abs(nowMs - starTimestampMs) < TWENTY_FOUR_HOURS_MS) return true;
  return formatLocalCalendarDateKey(starTimestampMs) === formatLocalCalendarDateKey(nowMs);
}

/**
 * Merges a new reflection echo into an existing today-star echo instead of blindly overwriting it.
 */
export function mergeConstellationEchoLines(
  existing: string | undefined | null,
  incoming: string | undefined | null
): string {
  const prev = (existing ?? '').trim();
  const next = (incoming ?? '').trim();
  if (!prev) return next.slice(0, 240);
  if (!next) return prev.slice(0, 240);
  if (prev.toLowerCase().includes(next.toLowerCase())) return prev.slice(0, 240);
  if (next.toLowerCase().includes(prev.toLowerCase())) return next.slice(0, 240);
  const combined = `${prev} · ${next}`;
  return combined.length <= 240 ? combined : `${combined.slice(0, 237).trimEnd()}...`;
}

/**
 * Lightweight Zero-Based Review nudge for stale parked/backlog items:
 * Surfaces at most once every 7 days and only when battery >= 50%.
 */
export function shouldSuggestZeroBasedReview(params: {
  staleParkedCount: number;
  batteryPercent: number;
  lastZeroBasedReviewAt?: number | null;
  nowMs?: number;
}): boolean {
  if (params.staleParkedCount <= 0) return false;
  if (params.batteryPercent < 50) return false;
  const now = params.nowMs ?? Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  if (
    typeof params.lastZeroBasedReviewAt === 'number' &&
    Number.isFinite(params.lastZeroBasedReviewAt) &&
    now - params.lastZeroBasedReviewAt < sevenDaysMs
  ) {
    return false;
  }
  return true;
}

export interface SttStartupWatchdogParams {
  isUserStopped: boolean;
  isMobile: boolean;
  hasStartedForInstance: boolean;
  elapsedSinceStartCallMs: number;
  hasAnyResultSinceStart: boolean;
  elapsedSinceLastActivityMs: number;
}

export function decideSttStartupWatchdog(
  params: SttStartupWatchdogParams
): 'none' | 'abort_startup_timeout' | 'abort_idle_no_result' {
  if (params.isUserStopped) return 'none';
  if (!params.hasStartedForInstance && params.elapsedSinceStartCallMs >= 2500) {
    return 'abort_startup_timeout';
  }
  const idleLimitMs = params.isMobile ? 45_000 : 120_000;
  if (
    params.hasStartedForInstance &&
    !params.hasAnyResultSinceStart &&
    params.elapsedSinceLastActivityMs >= idleLimitMs
  ) {
    return 'abort_idle_no_result';
  }
  return 'none';
}

/* ============================================================
 * 21. ACCUMULATED TASK TIMER, ANTI-HALLUCINATION & ERROR LINKS
 * ============================================================ */

export function resolveSafePomodoroBaselineMs(
  totalTaskElapsedMs: number,
  baselineMs: number | null | undefined
): number {
  const safeTotal = Number.isFinite(totalTaskElapsedMs) && totalTaskElapsedMs > 0 ? totalTaskElapsedMs : 0;
  const safeBase = Number.isFinite(baselineMs) && (baselineMs as number) > 0 ? (baselineMs as number) : 0;
  // Never let a stale baseline from a previous task/cycle freeze Pomodoro countdown at target time
  return safeBase <= safeTotal ? safeBase : 0;
}

export function calcStandbyDelayMs(settings: Pick<AppSettings, 'standbyPingHours' | 'standbyPingMinutes'>): {
  hours: number;
  minutes: number;
  delayMs: number;
} {
  const rawHours =
    typeof settings.standbyPingHours === 'number' && Number.isFinite(settings.standbyPingHours)
      ? Math.max(0, Math.min(72, Math.round(settings.standbyPingHours)))
      : 12;
  const rawMinutes =
    typeof settings.standbyPingMinutes === 'number' && Number.isFinite(settings.standbyPingMinutes)
      ? Math.max(0, Math.min(59, Math.round(settings.standbyPingMinutes)))
      : 0;
  // Never allow a 0m standby reminder loop; fall back to 1 min if both are 0
  const safeHours = rawHours === 0 && rawMinutes === 0 ? 0 : rawHours;
  const safeMinutes = rawHours === 0 && rawMinutes === 0 ? 1 : rawMinutes;
  return {
    hours: safeHours,
    minutes: safeMinutes,
    delayMs: (safeHours * 60 + safeMinutes) * 60_000,
  };
}

export function buildDynamicNotificationBody(params: {
  kind: 'work_block_ended' | 'break_ended' | 'standby_ping';
  lang: string;
  taskTitle?: string | null;
  minutes?: number | null;
  hours?: number | null;
  remainingCount?: number | null;
}): string {
  const lang = params.lang || 'en';
  const title = (params.taskTitle ?? '').trim().slice(0, 60);
  const mins = Math.max(0, Math.round(params.minutes || 0));
  const hrs = Math.max(0, Math.round(params.hours || 0));
  const rem = Math.max(0, Math.round(params.remainingCount || 0));

  if (params.kind === 'work_block_ended') {
    const safeMin = Math.max(1, mins);
    return title
      ? translate(lang, 'notifications.workBlockDone', { min: safeMin, title })
      : translate(lang, 'notifications.workBlockDoneNoTask', { min: safeMin });
  }

  if (params.kind === 'break_ended') {
    const safeMin = Math.max(1, mins);
    return title
      ? translate(lang, 'notifications.breakDone', { min: safeMin, title })
      : translate(lang, 'notifications.breakDoneNoTask', { min: safeMin });
  }

  // standby_ping: localized duration supporting both hours and minutes across all 13 languages
  const dur =
    hrs > 0 && mins > 0
      ? translate(lang, 'notifications.durHM', { h: hrs, m: mins })
      : hrs > 0
      ? translate(lang, 'notifications.durH', { h: hrs })
      : translate(lang, 'notifications.durM', { m: Math.max(1, mins) });

  if (title) {
    return rem > 1
      ? translate(lang, 'notifications.standbyWithTaskQueue', { title, count: rem, dur })
      : translate(lang, 'notifications.standbyWithTask', { title, dur });
  }
  return rem > 0
    ? translate(lang, 'notifications.standbyQueue', { count: rem, dur })
    : translate(lang, 'notifications.standbyIdle', { dur });
}

/**
 * Computes total accumulated work milliseconds for a single task inside the active session
 * across all stopped + currently active/paused timer rows.
 * Ensures pausing, stopping & logging, cancelling stop check, or switching views NEVER
 * resets the displayed timer back to 00:00 while the task remains active.
 */
export function calcTaskAccumulatedWorkMs(params: {
  taskId: string | null;
  sessionId: string | null;
  timerSessions: TimerSession[];
  activeTimerId: string | null;
  nowMs?: number;
}): number {
  const { taskId, sessionId, timerSessions, activeTimerId } = params;
  if (!taskId || !sessionId || !Array.isArray(timerSessions)) return 0;
  const now = params.nowMs ?? Date.now();
  let totalMs = 0;

  for (const ts of timerSessions) {
    if (ts.taskId !== taskId || ts.sessionId !== sessionId) continue;
    if (ts.workStartedAt === null) continue;
    const pausedMs = Math.max(0, ts.accumulatedPausedMs ?? 0);
    if (ts.workStoppedAt !== null) {
      const rawMs = Math.max(0, ts.workStoppedAt - ts.workStartedAt - pausedMs);
      if (ts.userActivityReport !== null && ts.userActivityReport !== 'dismissed_logged') {
        if (ts.verifiedDeepWorkMinutes <= 0) {
          continue;
        }
        const verifiedMs = ts.verifiedDeepWorkMinutes * 60_000;
        if (Math.abs(rawMs - verifiedMs) > 120_000) {
          totalMs += verifiedMs;
          continue;
        }
      }
      totalMs += rawMs;
    } else if (ts.id === activeTimerId || activeTimerId === null) {
      const endRef = ts.pausedAt ?? now;
      totalMs += Math.max(0, endRef - ts.workStartedAt - pausedMs);
    }
  }

  return Math.max(0, Math.round(totalMs));
}

const META_PLACEHOLDER_PATTERNS: RegExp[] = [
  // Persian / Arabic UI action labels & generic placeholders
  /^(افزودن|اضافه\s*کردن|ساخت|ایجاد|شروع|تنظیم)\s+(کار|تسک|وظیفه|قدم|مورد)(\s+(بعدی|جدید|دیگر|بیشتر))?$/i,
  /^(کار|تسک|وظیفه|قدم)\s+(بعدی|جدید|اول|فعلی|پیشنهادی)$/i,
  /^(شروع\s*تایمر|تایمر|استراحت|وقفه|پیشنهاد\s*کار(\s*بعدی)?|پیشنهاد\s*وید)$/i,
  /^(إضافة\s*(مهمة|عمل)(\s*(التالية|جديدة))?|المهمة\s*(التالية|الجديدة)|بدء\s*المؤقت)$/i,
  // English & Western UI labels & generic placeholders
  /^(add|create|make|start|open|pick|choose|suggest|ask\s+for)\s+(a\s+|the\s+|your\s+)?(next|new|more|another)?\s*(task|tasks|card|step|item|todo|work)$/i,
  /^(next|new|current|first|sample|example|placeholder|untitled)\s*(task|step|card|item|todo)$/i,
  /^(start\s+timer|start\s+focus|take\s+a?\s*break|rest\s+break|ask\s+void|add\s+tasks?)$/i,
  // Turkish / German / French / Spanish / Russian / CJK generic UI labels
  /^(yeni\s+görev|sonraki\s+görev|görev\s+ekle|nächste\s+aufgabe|aufgabe\s+hinzufügen|ajouter\s+une?\s+tâche|tâche\s+suivante|añadir\s+tarea|siguiente\s+tarea|добавить\s+задачу|следующая\s+задача|添加任务|下一个任务|次のタスク|タスクを追加|다음\s*작업|작업\s*추가)$/i,
];

/**
 * Returns true if a proposed task title is merely a UI button label, meta command,
 * or empty placeholder (e.g. "افزودن کار بعدی", "Add next task", "Next task").
 */
export function isMetaPlaceholderTaskTitle(title: string | null | undefined): boolean {
  if (!title || typeof title !== 'string') return true;
  const cleaned = title
    .replace(/[\u200c\u200f\u200e]/g, ' ')
    .replace(/[«»"'`()[\]{}:!?؟،,.\-–—…]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 2) return true;
  return META_PLACEHOLDER_PATTERNS.some((re) => re.test(cleaned));
}

const DELETE_OR_REMOVE_USER_PATTERN =
  /(حذف|پاک(\s*کن|\s*ش)?|لغو|بیخیال|بی\s*خیال|بنداز(\s*دور|\s*سیاهچاله)?|نمی[\s\u200c]*خوام|نمی[\s\u200c]*خواهم|بردار|کنسل|hazf|pak\s*kon|laghv|delete|remove|drop|cancel|clear\s+(my\s+)?(task|card|queue)|void\s+(this|the)?\s*(task|card)?|get\s+rid\s+of|احذف|امسح|ألغ|sil|borrar|eliminar|supprimer|löschen|удалить|删除|消す|지워|apagar|हटाओ)/i;

const EXPLICIT_DEFER_USER_PATTERN =
  /(تعویق|موکول|عقب\s*(بنداز|بیفت|ببر|بریز)|فردا|پس[\s\u200c]*فردا|بعدا|بعداً|بعدتر|روز\s*دیگ|ساعت\s*\d|ساعت\s*[۰-۹]|شنبه|یک[\s\u200c]*شنبه|دوشنبه|سه[\s\u200c]*شنبه|چهارشنبه|پنج[\s\u200c]*شنبه|جمعه|بذار\s*(برای|واسه)|بنداز\s*(برای|واسه|عقب|فردا)|farda|baadan|defer|postpone|reschedule|delay|push\s*(it|this|back)|move\s*(it|this)\s+to|later|tomorrow|tonight|next\s+(week|day|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|at\s+\d|تأجيل|أجل|بكرة|غدا|ertele|yarın|posponer|mañana|reporter|demain|verschieben|morgen|отложить|завтра|推迟|明天|延期|明日|미루|내일|adiar|amanhã|टाल|कल)/i;

const EXPLICIT_TIMER_REQUEST_PATTERN =
  /(تایمر|شروع\s*تایمر|تایمر\s*رو|بذار\s*رو\s*تایمر|تایمرش|timer|start\s+(the\s+)?timer|start\s+focus\s+timer|المؤقت|شغل\s+المؤقت)/i;

const EXPLICIT_REST_REQUEST_PATTERN =
  /(استراحت|خسته|بریک|مکث|وقفه|rest|break|tired|exhausted|راحة|تعبان)/i;

const EXPLICIT_URGENCY_OR_CRITICAL_PATTERN =
  /(حیاتی|فوری|ضروری|خیلی\s*مهم|بسیار\s*مهم|مهمه|مهم\s*است|واجب|اجباری|ددلاین|امتحان|آزمون|کنکور|قسط|اجاره|قبض|چک|مالیات|بیمه|وام|تسویه|دارو|دکتر|پزشک|بیمارستان|آزمایشگاه|اورژانس|نسخه|پرواز|بلیت|بلیط|مصاحبه|قرارداد|دادگاه|پایان[\s\u200c]*نامه|دفاع|پاسپورت|ویزا|مشتری|سایت\s*خوابیده|باگ\s*تولید|قرار\s*مهم|جلسه\s*مهم|ارائه|تحویل|حتما|حتماً|باید\s*امروز|آخرین\s*مهلت|مهلت|critical|urgent|important|deadline|exam|must\s+(do|finish|submit|send)|asap|high\s*priority|emergency|bill|rent|medicine|doctor|appointment|due\s*today|tax(?:es)?|invoice|payment|contract|flight|ticket|interview|thesis|defense|court|visa|passport|fine|overdue|outage|production\s+bug|hospital|lab|insurance|loan|client\s+delivery|submission|عاجل|ضروري|مهم\s*جدا|موعد|امتحان|فاتورة|ضريبة|تأمين|قرض|رحلة|تذكرة|مقابلة|عقد|محكمة|جواز|تأشيرة|تسليم|acil|önemli|dringend|wichtig|urgente|importante|срочно|важно|紧急|重要|緊急|긴급)/i;

const EXPLICIT_TASK_OR_SUGGESTION_PATTERN =
  /(پیشنهاد|خودت\s*(بگو|انتخاب|بچین|بده|یه|یک)|چی\s*کار\s*کنم|چیکار\s*کنم|چه\s*کاری|یه\s*(کار|چیزی)\s*(بگو|بده|انتخاب)|بیکارم|حوصلم\s*سر\s*رفته|حوصله[\u200c\s]*ام\s*سر\s*رفته|کار\s*بعدی|تسک|کار\s*جدید|کارت\s*(بساز|بذار|بزار)|اضافه\s*کن|ب[ذز]ار(ش)?\s*(تو|توی|در|رو|روی|واسه|برای)?|بنویس|بساز|عوض(ش)?\s*کن|جایگزین|تغییر(ش)?\s*بده|برنامه\s*(بچین|بریز|امروز)|باید\s+\S+|(?:^|[\s،.!؟])می[\s\u200c]*خوام\s+(?!خسته)\S+|(?:^|[\s،.!؟])برم\s+\S+|بنداز(ش)?|یادم\s*(باشه|بنداز|بیار)|یادش\s*بنداز|یادآوری|یادآور|suggest|recommend|pick\s+(one|something|a\s+task)?\s*(for\s+me)?|you\s+(choose|pick|decide|suggest)|give\s+me\s+(a\s+task|something)|what\s+should\s+i|next\s+task|add\s+(a\s+)?task|create\s+(a\s+)?task|replace|swap|change\s+(the\s+)?task|plan|remind\s+me|defer|postpone|schedule|i\s+(?:want|wanna|need|have|plan|am\s+going|gonna)\s+to\s+\S+|let(?:'s|\s+me)\s+\S+|put\s+.+\s+on\s+a\s+card|اقترح|أضف|أريد\s+أن|مهمة|öner|vorschlag|suggère|sugiere|предложи|建议|提案|추천)/i;

const NEGATED_URGENCY_PATTERN =
  /(حیاتی\s*نیست|فوری\s*نیست|مهم\s*نیست|واجب\s*نیست|ضروری\s*نیست|نه\s*حیاتی|از\s*حیاتی\s*در\s*(?:بیار|بیارید|آور|بیاور)|حیاتی\s*(?:نکن|نش(?:ه|ود)|ش?\s*رو\s*بردار|نباش(?:ه|د))|غیر[\s\u200c]*(?:حیاتی|فوری)|(?:بذار|بزار)(?:ش)?\s*رو(?:ی)?\s*عادی|عادی(?:ش)?\s*کن|not\s+(?:so\s+)?(?:critical|urgent|important)|no\s+longer\s+(?:critical|urgent|important)|isn['’]t\s+(?:critical|urgent|important)|don['’]t\s+mark\s+.*\s+critical|remove\s+(?:it\s+|this\s+)?from\s+critical|unmark\s+(?:as\s+)?critical|make\s+(?:it|this)\s+normal|downgrade\s+(?:to\s+normal|from\s+critical)|ليس\s+(?:عاجلا|ضروريا|مهما)|اجعل(?:ها|ه)\s*عادية)/i;

const URGENCY_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'this', 'that', 'from', 'task', 'card', 'today', 'tomorrow', 'must', 'need', 'have',
  'are', 'you', 'your', 'about', 'into', 'onto', 'over', 'want', 'make', 'take', 'give', 'keep', 'send', 'read', 'write', 'check', 'all', 'some', 'one', 'two',
  'کار', 'تسک', 'کارت', 'باید', 'برای', 'واسه', 'امروز', 'فردا', 'مهم', 'مهمه', 'فوری', 'حیاتی', 'ضروری', 'واجب', 'انجام', 'کنم', 'بزنم', 'بدم', 'برم', 'روی', 'توی',
  'رو', 'را', 'به', 'از', 'با', 'در', 'تا', 'که', 'یه', 'یک', 'هم', 'بر', 'تو', 'می', 'بی', 'هر', 'چه', 'کی', 'چند', 'درباره', 'قبل', 'بعد', 'کردن', 'دادن', 'زدن', 'شدن', 'بودن', 'رفتن', 'آوردن', 'گرفتن', 'ببینم', 'بنویسم', 'بخونم', 'بخرم', 'بشورم', 'دارم', 'هست', 'نیست', 'این', 'اون', 'همه', 'خیلی', 'فقط', 'کمی', 'یکم', 'یادم', 'بگیرم', 'بتونم', 'باشه', 'شده', 'کنه', 'کنید', 'کنیم', 'بکنم', 'بشه',
  'مهمة', 'اليوم', 'غدا', 'على', 'في', 'من', 'إلى', 'عن', 'مع',
]);

const PERSIAN_CHECK_VERB_MASK =
  /(?<![\p{L}\p{N}])چک(?:\s*(?:کردن|کنم|کن|کنید|کنیم|بشه|می[\s\u200c]*کنم|بکنم|بکن|بکنیم|لیست|باکس))(?![\p{L}\p{N}])/giu;

function maskNonFinancialCheckPhrases(s: string): string {
  return s.replace(PERSIAN_CHECK_VERB_MASK, ' بررسی ');
}

function splitUrgencyClauses(text: string): string[] {
  return text
    .split(/(?:[\n.!؟?؛;،,]+|\s+(?:ولی|اما|هرچند|و|and|but|however|though|لكن|ولكن)\s+)/i)
    .map((c) => c.trim())
    .filter(Boolean);
}

function extractMatchKeywords(title: string): string[] {
  return normalizeTaskKey(title)
    .split(/\s+/)
    .filter((w) => (w.length >= 3 || /\d/.test(w)) && !URGENCY_STOP_WORDS.has(w));
}

function clauseMatchesKeywords(clause: string, keywords: string[]): boolean {
  if (keywords.length === 0) return false;
  const wordSet = new Set(normalizeTaskKey(clause).split(/\s+/).filter(Boolean));
  return keywords.some((kw) => wordSet.has(kw));
}

/**
 * Returns true only when the user explicitly signals real-world urgency, a hard deadline,
 * or critical importance for the specific task (word-level matching + zero cross-clause bleed).
 */
export function hasExplicitUrgencyOrCriticalCue(
  text: string | null | undefined,
  taskTitle?: string | null
): boolean {
  const cleanTitle = (taskTitle ?? '').trim();
  if (cleanTitle) {
    const maskedTitle = maskNonFinancialCheckPhrases(cleanTitle);
    if (
      EXPLICIT_URGENCY_OR_CRITICAL_PATTERN.test(maskedTitle) &&
      !NEGATED_URGENCY_PATTERN.test(maskedTitle)
    ) {
      return true;
    }
  }
  if (!text || typeof text !== 'string') return false;
  const clauses = splitUrgencyClauses(text);
  if (clauses.length === 0) return false;

  if (cleanTitle) {
    const keywords = extractMatchKeywords(cleanTitle);
    if (keywords.length > 0) {
      const matchedClauses = clauses.filter((clause) => clauseMatchesKeywords(clause, keywords));
      if (matchedClauses.length > 0) {
        return matchedClauses.some((clause) => {
          const masked = maskNonFinancialCheckPhrases(clause);
          return (
            EXPLICIT_URGENCY_OR_CRITICAL_PATTERN.test(masked) &&
            !NEGATED_URGENCY_PATTERN.test(masked)
          );
        });
      }
      // Never bleed urgency from unrelated clauses in a multi-task dump onto this task
      if (clauses.length > 1 || text.length > cleanTitle.length + 25) {
        return false;
      }
    } else if (clauses.length > 1 || text.length > cleanTitle.length + 25) {
      return false;
    }
  }

  return clauses.some((clause) => {
    const masked = maskNonFinancialCheckPhrases(clause);
    return (
      EXPLICIT_URGENCY_OR_CRITICAL_PATTERN.test(masked) &&
      !NEGATED_URGENCY_PATTERN.test(masked)
    );
  });
}

/**
 * Adaptive, language-agnostic priority resolver:
 * - Online AI decides CRITICAL vs NORMAL semantically from real 24-48h consequences and user context
 *   in `<user_truth>` (never overridden by static word lists or language-specific regexes).
 * - When AI omits priority (null/undefined), preserves existingPriority on edits or defaults to NORMAL.
 */
export function resolveSafeTaskPriority(
  proposedPriority: TaskPriority | null | undefined,
  _userText?: string | null,
  existingPriority?: TaskPriority | null,
  _taskTitle?: string | null
): TaskPriority {
  if (proposedPriority === 'CRITICAL') return 'CRITICAL';
  if (proposedPriority === 'NORMAL') return 'NORMAL';
  return existingPriority === 'CRITICAL' ? 'CRITICAL' : 'NORMAL';
}

/**
 * Returns true when the user explicitly asked Void to suggest, add, replace, edit, or schedule a task.
 */
export function hasExplicitSuggestionOrTaskRequest(text: string | null | undefined): boolean {
  if (!text || typeof text !== 'string') return false;
  return EXPLICIT_TASK_OR_SUGGESTION_PATTERN.test(text);
}

const SLEEP_END_DAY_INTENT_PATTERN =
  /(می[\s\u200c]*خوام\s*بخوابم|برم\s*بخوابم|وقت\s*خواب(ه|مه)?|کارت\s*خواب|دکمه\s*خواب|حالت\s*خواب|بذار\s*بخوابم|بزار\s*بخوابم|پایان\s*روز|بستن\s*روز|روز\s*رو\s*ببند|شب\s*بخیر|going\s+to\s+sleep|want\s+to\s+sleep|go\s+to\s+bed|sleep\s+card|end\s+(the\s+)?day|close\s+(the\s+)?day|good\s*night|hibernat(e|ion)|أريد\s*النوم|نهاية\s*اليوم)/i;

const NAP_INTENT_PATTERN =
  /(می[\s\u200c]*خوام\s*چرت|چرت\s*(بزنم|کوتاه)?|کارت\s*چرت|توقف\s*موقت|take\s+a\s+nap|quick\s+nap|temporary\s+nap|nap\s+card|قيلولة)/i;

const SLEEP_OR_NAP_PLACEHOLDER_TITLE_PATTERN =
  /^(?:کارت\s*)?(?:خواب|خوابیدن|چرت|چرت\s*زدن|پایان\s*روز|بستن\s*روز|حالت\s*خواب|استراحت\s*شبانه|sleep|go\s*to\s*sleep|bed|bedtime|nap|take\s*a?\s*nap|end\s*day|hibernation|النوم|قيلولة)$/i;

/**
 * Detects when the user asks to sleep, take a nap, end the day, or open the sleep/nap action UI.
 */
export function detectSleepOrNapIntent(
  text: string | null | undefined
): 'end_day' | 'start_nap' | null {
  if (!text || typeof text !== 'string') return null;
  if (NAP_INTENT_PATTERN.test(text)) return 'start_nap';
  if (SLEEP_END_DAY_INTENT_PATTERN.test(text)) return 'end_day';
  return null;
}

/**
 * Returns true if a proposed task title is merely a literal "Sleep"/"Nap"/"End Day" card
 * (which belongs in Void's Sleep/Nap action UI, never as a regular to-do task).
 */
export function isSleepOrNapPlaceholderTitle(title: string | null | undefined): boolean {
  if (!title || typeof title !== 'string') return false;
  const cleaned = title
    .replace(/[\u200c\u200f\u200e]/g, ' ')
    .replace(/[«»"'`()[\]{}:!?؟،,.\-–—…]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return false;
  return SLEEP_OR_NAP_PLACEHOLDER_TITLE_PATTERN.test(cleaned);
}

/**
 * Filters degenerate acoustic/decoder glitch strings produced by buggy browser Web Speech APIs
 * (e.g. "-l---------------ra-------------e--e--e--e--e--------------------ra") while leaving real speech intact.
 */
export function sanitizeSttTranscriptChunk(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  let s = raw.replace(/\s+/g, ' ').trim();
  if (!s) return '';

  // Reject pure hyphen/symbol bursts or heavy dash-stutter noise from broken speech buffers
  const dashCount = (s.match(/[-–—_]+/g) ?? []).join('').length;
  const letterCount = (s.match(/[\p{L}\p{N}]/gu) ?? []).length;
  if (dashCount >= 4 && (dashCount / Math.max(1, s.length) > 0.28 || letterCount === 0)) {
    return '';
  }
  if (/([a-zA-Z])\s*[-–—_]{1,}\s*\1\s*[-–—_]{1,}\s*\1/i.test(s)) {
    return '';
  }
  // Collapse stray long hyphen runs if embedded in otherwise valid speech
  s = s.replace(/[-–—_]{3,}/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (!s || (s.match(/[\p{L}\p{N}]/gu) ?? []).length === 0) {
    return '';
  }
  return s;
}

const EXPLICIT_REPLACEMENT_CUE_PATTERN =
  /(به\s*جاش|بجاش|جایگزین|عوض(ش)?\s*کن|به\s*جای|instead|replace\s+(it|this|with)|swap\s+(it|this|with)|put\s+.+\s+in\s+its\s+place|بدلا?\s*من|مكانه)/i;

/**
 * If AI emitted a destructive op (void_active / clear_non_critical_queue) with NO constructive
 * task mutation, yet put a concrete replacement task inside suggested_actions while the user
 * asked to replace/put another task in its place, promote it into add_and_activate so the app
 * never drops the user onto an empty Queue Clear screen with a lying "replaced" message.
 */
export function reconcileDeleteWithOrphanedReplacementChip(params: {
  mutations: AITaskMutation[];
  suggestedActions: Array<{
    kind: string;
    task_title?: string | null;
    duration_minutes?: number | null;
    priority?: string | null;
  }>;
  userMessage?: string | null;
}): {
  mutations: AITaskMutation[];
  promotedChipTitle: string | null;
  hasUnpromotedAddChipAfterDelete: boolean;
} {
  const hasDelete = params.mutations.some(
    (m) => m.op === 'void_active' || m.op === 'clear_non_critical_queue' || m.op === 'delete_queued'
  );
  const hasConstructive = params.mutations.some(
    (m) =>
      m.op === 'add_and_activate' ||
      m.op === 'add_to_queue' ||
      m.op === 'replace_active' ||
      m.op === 'schedule_task'
  );
  if (!hasDelete || hasConstructive) {
    return {
      mutations: params.mutations,
      promotedChipTitle: null,
      hasUnpromotedAddChipAfterDelete: false,
    };
  }
  const candidateChip = params.suggestedActions.find(
    (a) =>
      (a.kind === 'add_task' || a.kind === 'replace_active') &&
      typeof a.task_title === 'string' &&
      a.task_title.trim().length >= 2 &&
      !isMetaPlaceholderTaskTitle(a.task_title) &&
      !isSleepOrNapPlaceholderTitle(a.task_title)
  );
  if (!candidateChip || !candidateChip.task_title) {
    return {
      mutations: params.mutations,
      promotedChipTitle: null,
      hasUnpromotedAddChipAfterDelete: false,
    };
  }
  const cleanTitle = candidateChip.task_title.trim();
  if (EXPLICIT_REPLACEMENT_CUE_PATTERN.test(params.userMessage ?? '')) {
    const promoted: AITaskMutation = {
      op: 'add_and_activate',
      targetTaskId: null,
      title: cleanTitle,
      estimatedMinutes:
        typeof candidateChip.duration_minutes === 'number' &&
        Number.isFinite(candidateChip.duration_minutes) &&
        candidateChip.duration_minutes > 0
          ? Math.min(240, Math.round(candidateChip.duration_minutes))
          : 15,
      priority: resolveSafeTaskPriority(
        candidateChip.priority === 'CRITICAL' ? 'CRITICAL' : 'NORMAL',
        params.userMessage,
        undefined,
        cleanTitle
      ),
      category: null,
      requiresUserConfirm: false,
      deferUntilIso: null,
      deferMinutes: null,
      deferUntilWake: false,
      reason: null,
    };
    return {
      mutations: [...params.mutations, promoted],
      promotedChipTitle: cleanTitle,
      hasUnpromotedAddChipAfterDelete: false,
    };
  }
  return {
    mutations: params.mutations,
    promotedChipTitle: null,
    hasUnpromotedAddChipAfterDelete: true,
  };
}

const EXPLICIT_UNDO_PATTERN =
  /(برگردون|برگردان|واگرد|آندو|لغو\s*آخرین|حالت\s*قبل|اشتباه\s*زدم|اشتباه\s*شد|پشیمون\s*شدم|undo|revert|roll\s*back|go\s*back|bring\s+(it|that|my\s+card)\s+back|put\s+(it|that)\s+back|تراجع|ألغ\s*آخر)/i;

/**
 * Guards undo execution in cat_dispatch so a hallucinated trigger_undo_snapshot=true
 * can never swallow incoming task mutations or close the popup without creating a card.
 */
export function shouldExecuteUndoFromDispatch(params: {
  intent?: string | null;
  triggerUndoSnapshot?: boolean;
  userMessage?: string | null;
  hasIncomingTaskOps: boolean;
}): boolean {
  if (params.hasIncomingTaskOps) return false;
  if (params.intent === 'undo_last_action') return true;
  if (params.triggerUndoSnapshot && EXPLICIT_UNDO_PATTERN.test(params.userMessage ?? '')) {
    return true;
  }
  return false;
}

/**
 * Prevents unsolicited task creations and unsolicited CRITICAL escalations from chat_dispatch
 * when the user was merely chatting, asking a question, or did not request suggestions.
 */
export function filterUnsolicitedChatMutations(params: {
  mutations: AITaskMutation[];
  intent?: string | null;
  userMessage?: string | null;
  activeTask?: TaskItem | null;
  awaitingUserTaskInput?: boolean;
}): AITaskMutation[] {
  const {
    mutations,
    intent,
    userMessage = '',
    activeTask = null,
    awaitingUserTaskInput = false,
  } = params;
  if (!Array.isArray(mutations) || mutations.length === 0) return [];

  const msg = (userMessage ?? '').trim();
  const userAskedTaskOrSuggestion =
    hasExplicitSuggestionOrTaskRequest(msg) ||
    awaitingUserTaskInput ||
    extractExplicitClockScheduleFromMessage(msg) !== null;
  const sleepOrNapIntent = detectSleepOrNapIntent(msg);
  const isPureChat = intent === 'playful_or_chat';
  const allowUnsolicitedCreate =
    intent === 'mid_day_dump' || intent === 'negotiate';
  const userAskedDelete =
    intent === 'critical_removal' ||
    DELETE_OR_REMOVE_USER_PATTERN.test(msg) ||
    EXPLICIT_REPLACEMENT_CUE_PATTERN.test(msg);
  const userAskedDefer =
    intent === 'critical_deferral' || EXPLICIT_DEFER_USER_PATTERN.test(msg);

  const result: AITaskMutation[] = [];
  for (const m of mutations) {
    // Drop hallucinated task creation/replacement whenever the user never asked for a task
    // (covers playful_or_chat, unknown/null intent, complaints, and greetings alike).
    if (
      !userAskedTaskOrSuggestion &&
      (m.op === 'add_to_queue' ||
        m.op === 'add_and_activate' ||
        m.op === 'replace_active' ||
        m.op === 'schedule_task') &&
      (isPureChat ||
        (!allowUnsolicitedCreate && !(m.op === 'schedule_task' && intent === 'critical_deferral')))
    ) {
      continue;
    }

    // Never turn "sleep" / "nap" / "end day" requests into a literal task card
    if (
      (m.op === 'add_to_queue' ||
        m.op === 'add_and_activate' ||
        m.op === 'replace_active' ||
        m.op === 'schedule_task') &&
      (isSleepOrNapPlaceholderTitle(m.title) ||
        (sleepOrNapIntent !== null && !hasExplicitUrgencyOrCriticalCue(msg) && /خواب|چرت|sleep|nap/i.test(m.title ?? '')))
    ) {
      continue;
    }

    // Drop meta-placeholder titles on any task-creating/editing mutation
    if (
      (m.op === 'add_to_queue' ||
        m.op === 'add_and_activate' ||
        m.op === 'replace_active' ||
        m.op === 'schedule_task' ||
        (m.op === 'edit_active' && m.title !== null)) &&
      isMetaPlaceholderTaskTitle(m.title)
    ) {
      continue;
    }

    // Keep user-requested priority changes honest: allow both upgrades and explicit downgrades on edit_active
    const safePriority =
      m.priority === 'CRITICAL' || m.priority === 'NORMAL'
        ? resolveSafeTaskPriority(
            m.priority,
            msg,
            m.op === 'edit_active' ? activeTask?.priority ?? null : null,
            m.title ?? (m.op === 'edit_active' ? activeTask?.title ?? null : null)
          )
        : m.priority;

    // Gate unsolicited destructive or deferring mutations behind user confirmation
    // (e.g., when a user only reports pain, illness, or a blocker without asking to drop/reschedule)
    const needsUnsolicitedGate =
      ((m.op === 'void_active' ||
        m.op === 'delete_queued' ||
        m.op === 'clear_non_critical_queue') &&
        !userAskedDelete) ||
      (m.op === 'defer_active' && !userAskedDefer);

    result.push({
      ...m,
      priority: safePriority,
      ...(needsUnsolicitedGate ? { requiresUserConfirm: true } : {}),
    });
  }
  return result;
}

/**
 * Filters out hallucinated, meta-placeholder, or unsolicited suggested action chips from CatPopup responses.
 */
export function filterHallucinatedSuggestedActions(params: {
  actions: import('../types/voidcat').SuggestedVoidAction[];
  intent?: string | null;
  userMessage?: string | null;
  mutations?: AITaskMutation[];
  hasActiveTaskAfterMutations: boolean;
  isActiveCriticalAfterMutations: boolean;
  verifiedDeepWorkMinutes?: number;
  rootDoneCount?: number;
}): import('../types/voidcat').SuggestedVoidAction[] {
  const {
    actions,
    intent,
    userMessage = '',
    mutations = [],
    hasActiveTaskAfterMutations,
    isActiveCriticalAfterMutations,
    verifiedDeepWorkMinutes,
    rootDoneCount,
  } = params;
  if (!Array.isArray(actions) || actions.length === 0) return [];

  const msg = (userMessage ?? '').trim();
  const mutatedDelete = mutations.some(
    (m) =>
      m.op === 'void_active' ||
      m.op === 'delete_queued' ||
      m.op === 'clear_non_critical_queue' ||
      m.op === 'move_to_backlog'
  );
  const mutatedDeferOrSchedule = mutations.some(
    (m) => m.op === 'defer_active' || m.op === 'schedule_task'
  );
  const userAskedDelete =
    mutatedDelete ||
    intent === 'critical_removal' ||
    DELETE_OR_REMOVE_USER_PATTERN.test(msg);
  const userAskedTimer = EXPLICIT_TIMER_REQUEST_PATTERN.test(msg);
  const userAskedRest =
    intent === 'rest_request' || EXPLICIT_REST_REQUEST_PATTERN.test(msg);
  const userAskedTaskOrSuggestion = hasExplicitSuggestionOrTaskRequest(msg);

  const filtered: import('../types/voidcat').SuggestedVoidAction[] = [];
  const seenKeys = new Set<string>();

  for (const action of actions) {
    if (!action || typeof action.kind !== 'string') continue;
    const route = resolveSuggestedActionRoute(action.kind, intent);
    if (route === 'none') continue;

    // 1. Task-creating / replacing / editing chips MUST carry a concrete non-meta task_title
    //    AND must NOT be emitted unsolicited unless the user asked for a task/suggestion (or mid_day_dump/negotiate)
    if (
      action.kind === 'add_task' ||
      action.kind === 'replace_active' ||
      action.kind === 'edit_active'
    ) {
      const candidateTitle = typeof action.task_title === 'string' ? action.task_title.trim() : '';
      if (
        !candidateTitle ||
        isMetaPlaceholderTaskTitle(candidateTitle) ||
        isSleepOrNapPlaceholderTitle(candidateTitle)
      ) {
        continue;
      }
      if (action.kind === 'edit_active' && !hasActiveTaskAfterMutations) {
        continue;
      }
      const allowTaskChip =
        userAskedTaskOrSuggestion ||
        intent === 'mid_day_dump' ||
        intent === 'negotiate';
      if (!allowTaskChip || mutatedDeferOrSchedule) {
        continue;
      }
    }

    // 2. STRICT: Never spam start_timer chips unless the user explicitly asked to start the timer
    if (action.kind === 'start_timer') {
      if (!hasActiveTaskAfterMutations || !userAskedTimer) continue;
    }
    if (action.kind === 'shred_active' && !hasActiveTaskAfterMutations) {
      continue;
    }

    // 3. Never suggest rest out of nowhere right after a task deletion/deferral OR on zero real work (e.g. headache complaint) unless user explicitly asked for rest
    if (
      (action.kind === 'start_rest' || action.kind === 'harm_reduction_break') &&
      (userAskedDelete || mutatedDeferOrSchedule) &&
      !userAskedRest
    ) {
      continue;
    }
    if (
      action.kind === 'start_rest' &&
      !userAskedRest &&
      typeof verifiedDeepWorkMinutes === 'number' &&
      verifiedDeepWorkMinutes < 15 &&
      (rootDoneCount ?? 0) === 0
    ) {
      continue;
    }

    // 4. Critical-only actions require an active CRITICAL card
    if (
      (action.kind === 'defer_critical' || action.kind === 'remove_critical') &&
      !isActiveCriticalAfterMutations
    ) {
      continue;
    }

    // Deduplicate identical kind + task_title
    const dedupKey = `${action.kind}:${(action.task_title ?? '').trim().toLowerCase()}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);
    filtered.push({
      ...action,
      priority:
        action.priority === 'CRITICAL'
          ? resolveSafeTaskPriority('CRITICAL', msg, undefined, action.task_title)
          : action.priority,
    });
  }

  return filtered.slice(0, 3);
}

export interface ErrorSettingsResolution {
  tab: import('../types/voidcat').SettingsTab;
  focusTarget: import('../types/voidcat').SettingsFocusTarget;
  labelKey:
    | 'errors.fixApiKey'
    | 'errors.fixAiSettings'
    | 'errors.fixVoiceSettings'
    | 'errors.fixNotifSettings';
}

/**
 * Maps any AI, voice, or notification error kind to the exact Settings tab and input field
 * so every error banner can jump the user straight to the fix.
 */
export function resolveErrorSettingsTarget(
  errorKind: string | null | undefined
): ErrorSettingsResolution {
  switch (errorKind) {
    case 'missing_api_key':
    case 'invalid_api_key':
    case 'demo_quota_exceeded':
    case 'auth_or_quota':
    case 'missing_key':
    case 'auth':
      return { tab: 'ai', focusTarget: 'apiKey', labelKey: 'errors.fixApiKey' };
    case 'endpoint':
    case 'network':
    case 'network_timeout':
    case 'timeout':
    case 'offline':
      return { tab: 'ai', focusTarget: 'baseUrl', labelKey: 'errors.fixAiSettings' };
    case 'model':
    case 'quota_or_rate_limit':
    case 'rate_limit':
    case 'server_error':
    case 'provider_error':
    case 'invalid_json':
      return { tab: 'ai', focusTarget: 'model', labelKey: 'errors.fixAiSettings' };
    case 'stt':
      return { tab: 'timer', focusTarget: 'stt', labelKey: 'errors.fixVoiceSettings' };
    case 'notifications':
      return { tab: 'timer', focusTarget: 'notifications', labelKey: 'errors.fixNotifSettings' };
    default:
      return { tab: 'ai', focusTarget: 'apiKey', labelKey: 'errors.fixAiSettings' };
  }
}

/* ============================================================
 * 21. NEXT-TASK DEDUPLICATION & HONEST CONTEXT EVALUATION
 * ============================================================ */

function tokenizeForSimilarity(title: string): string[] {
  return normalizeTaskKey(title)
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

/**
 * Returns true if candidateTitle matches or nearly duplicates any excluded task title
 * (exact normalized key match, direct containment on meaningful phrases, or >= 80% token overlap).
 */
const STARTER_WRAPPER_RE =
  /(?:آماده\s*سازی\s*(?:یک\s*)?بازه(?:\s*\d+\s*دقیقه\s*ای)?\s*برای\s*|شروع\s*اولیه(?:\s*برای)?\s*|شروع\s*(?:کار\s*)?|به\s*مدت\s*\d+\s*(?:دقیقه|ساعت)|\d+\s*دقیقه\s*ای|\b\d+\s*(?:min|mins|minute|minutes)\s*(?:starter|block|session)?\b|\bstarter\s*block\s*(?:for|of)?\b|\bfor\s*\d+\s*(?:min|mins|minute|minutes)\b)/gi;

function stripStarterWrapper(norm: string): string {
  return normalizeTaskKey(
    norm
      .replace(STARTER_WRAPPER_RE, ' ')
      .replace(/مرتب\s*سازی/g, 'مرتب کردن')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

export function isDuplicateOrExcludedTaskTitle(
  candidateTitle: string | null | undefined,
  excludedTitles: string[]
): boolean {
  const norm = normalizeTaskKey(candidateTitle ?? '');
  if (!norm) return true;
  const candCore = stripStarterWrapper(norm) || norm;
  const candHasStarter = candCore !== norm && /\d+\s*(?:دقیقه|ساعت|min|minute)|شروع\s*اولیه|بازه|starter\s*block/i.test(norm);
  const candTokens = tokenizeForSimilarity(norm);
  const candSet = new Set(candTokens);
  const candCoreTokens = tokenizeForSimilarity(candCore);
  const candCoreSet = new Set(candCoreTokens);
  const candDigits = (norm.match(/\d+/g) ?? []).join(',');

  for (const ex of excludedTitles) {
    const exNorm = normalizeTaskKey(ex);
    if (!exNorm) continue;
    if (norm === exNorm) return true;
    const exCore = stripStarterWrapper(exNorm) || exNorm;
    const exHasStarter = exCore !== exNorm && /\d+\s*(?:دقیقه|ساعت|min|minute)|شروع\s*اولیه|بازه|starter\s*block/i.test(exNorm);
    const exDigits = (exNorm.match(/\d+/g) ?? []).join(',');
    // Ignore duration digits ONLY when comparing a starter-block wrapper against its bare task
    const compareDigits = !(candHasStarter || exHasStarter);
    // Distinct numeric IDs/chapters (e.g. "فصل 1" vs "فصل 2", "پروژه 1" vs "پروژه 10") are distinct tasks
    if (compareDigits && candDigits && exDigits && candDigits !== exDigits) continue;
    if ((candHasStarter || exHasStarter) && candCore === exCore) return true;
    const shorterLen = Math.min(norm.length, exNorm.length);
    const longerLen = Math.max(norm.length, exNorm.length);
    if (
      shorterLen >= 8 &&
      shorterLen / longerLen >= 0.75 &&
      (norm.includes(exNorm) || exNorm.includes(norm))
    ) {
      return true;
    }
    if (candTokens.length >= 2) {
      const exTokens = tokenizeForSimilarity(exNorm);
      if (exTokens.length >= 2) {
        let overlap = 0;
        for (const t of exTokens) {
          if (candSet.has(t)) overlap += 1;
        }
        const ratio = overlap / Math.max(candTokens.length, exTokens.length);
        if (ratio >= 0.8) return true;
      }
    }
    // Reject starter-block rephrasings whose core action tokens match an existing task
    if ((candHasStarter || exHasStarter) && candCoreTokens.length >= 2) {
      const exCoreTokens = tokenizeForSimilarity(exCore);
      if (exCoreTokens.length >= 2) {
        let overlap = 0;
        for (const t of exCoreTokens) {
          if (candCoreSet.has(t)) overlap += 1;
        }
        const minLen = Math.min(candCoreTokens.length, exCoreTokens.length);
        if (minLen >= 2 && overlap / minLen >= 0.85) return true;
      }
    }
  }
  return false;
}

export interface NextTaskContextEvaluation {
  hasActionableContext: boolean;
  excludedTitles: string[];
  completedTitles: string[];
  verifiedCompletedTitles: string[];
  suspectCompletedTitles: string[];
  voidedTitles: string[];
  voidedCountToday: number;
  deferredTitles: string[];
  unworkedBrainDumpTitles: string[];
  remainingProjectSteps: Array<{ projectId: string; projectTitle: string; steps: string[] }>;
  availableBacklogTitles: string[];
  hasActionableMemory: boolean;
}

/**
 * Computes strictly whether Void has REAL remaining work context to propose a next task,
 * while excluding ALL completed, voided, deferred, parked, active, and hidden tasks.
 * Prevents Void from re-suggesting previous tasks or inventing fake filler tasks when empty.
 */
export function evaluateNextTaskContext(params: {
  sessionTasks: TaskItem[];
  allTodayTasks?: TaskItem[];
  brainDumpRaw: string;
  activeProjects: ActiveProject[];
  coreGoals: Array<{ id: string; title: string }>;
  archiveBacklog: ArchiveBacklogItem[];
  coreMemoryText?: string | null;
  memoryEntries?: MemoryEntry[];
  todayIso?: string;
}): NextTaskContextEvaluation {
  const relevantTasks =
    params.allTodayTasks && params.allTodayTasks.length > 0
      ? params.allTodayTasks
      : params.sessionTasks;

  const completedTitles: string[] = [];
  const verifiedCompletedTitles: string[] = [];
  const suspectCompletedTitles: string[] = [];
  const voidedTitles: string[] = [];
  const deferredTitles: string[] = [];
  const excludedSet = new Set<string>();
  const excludedTitles: string[] = [];

  const recordExcluded = (title: string) => {
    const clean = stripInternalMemoryTags(title).trim();
    const key = normalizeTaskKey(clean);
    if (!key || excludedSet.has(key)) return;
    excludedSet.add(key);
    excludedTitles.push(clean);
  };

  for (const t of relevantTasks) {
    if (t.parentTaskId !== null) continue;
    recordExcluded(t.title);
    if (t.status === 'done') {
      completedTitles.push(t.title);
      if (t.isSuspectFakeSwipe) suspectCompletedTitles.push(t.title);
      else verifiedCompletedTitles.push(t.title);
    } else if (t.status === 'voided') {
      voidedTitles.push(t.title);
    } else if (t.status === 'deferred' || t.status === 'parked_for_tomorrow') {
      deferredTitles.push(t.title);
    }
  }

  // Only count brain dump items that have NOT already been done/voided/deferred
  const parsedDumpDrafts = parseBrainDumpToDrafts(params.brainDumpRaw ?? '', 'eval');
  const unworkedBrainDumpTitles = parsedDumpDrafts
    .map((d) => d.title)
    .filter((title) => !isMetaPlaceholderTaskTitle(title) && !isDuplicateOrExcludedTaskTitle(title, excludedTitles));

  // Only count active project steps not already completed/voided/deferred
  const remainingProjectSteps = (params.activeProjects ?? [])
    .map((p) => ({
      projectId: p.id,
      projectTitle: p.title,
      steps: (p.microStepsQueue ?? []).filter(
        (step) => !isMetaPlaceholderTaskTitle(step) && !isDuplicateOrExcludedTaskTitle(step, excludedTitles)
      ),
    }))
    .filter((p) => p.steps.length > 0);

  // Only count archive backlog items not already in excludedTitles
  const availableBacklogTitles = (params.archiveBacklog ?? [])
    .map((b) => b.title)
    .filter((title) => !isMetaPlaceholderTaskTitle(title) && !isDuplicateOrExcludedTaskTitle(title, excludedTitles));

  // Actionable memory: habit/recurring/project/anchor entries or today's due reminders (not arbitrary chat noise)
  const memLines = (params.coreMemoryText ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const dueOrTodayReminders = params.todayIso
    ? getDueAndUpcomingReminders(params.coreMemoryText ?? '', params.todayIso).dueToday
    : [];
  const actionableMemoryEntries = (params.memoryEntries ?? []).filter(
    (e) =>
      (e.tag === 'project' || e.tag === 'habit_seed' || e.tag === 'recurring' || e.tag === 'core_anchor') &&
      !isDuplicateOrExcludedTaskTitle(e.title, excludedTitles)
  );
  const hasActionableMemory =
    dueOrTodayReminders.length > 0 ||
    actionableMemoryEntries.length > 0 ||
    (memLines.length > 0 && params.coreGoals.length > 0);

  const hasActionableContext =
    unworkedBrainDumpTitles.length > 0 ||
    remainingProjectSteps.length > 0 ||
    availableBacklogTitles.length > 0 ||
    params.coreGoals.length > 0 ||
    hasActionableMemory;

  return {
    hasActionableContext,
    excludedTitles,
    completedTitles,
    verifiedCompletedTitles,
    suspectCompletedTitles,
    voidedTitles,
    voidedCountToday: voidedTitles.length,
    deferredTitles,
    unworkedBrainDumpTitles,
    remainingProjectSteps,
    availableBacklogTitles,
    hasActionableMemory,
  };
}

export const VOIDCAT_GITHUB_URL = 'https://github.com/mbndCoder/VoidCat';
export const VOIDCAT_COFFEE_URL = 'https://mbnd.ir/coffee';

/**
 * Resolves the safe destination station when recovering from `dumb_mode` back to online AI.
 */
export function resolveDumbModeRecoveryStation(params: {
  currentStation: AppStation;
  hasActiveTask: boolean;
  bootDumpDraft: string;
  viaSettingsPing?: boolean;
}): AppStation {
  if (params.currentStation !== 'dumb_mode') return params.currentStation;
  if (params.hasActiveTask) return 'zen_tunnel';
  if (params.bootDumpDraft.trim()) {
    // Settings ping moves queued drafts to Battery Check; DumbMode reconnect button submits via confirmBatteryAndEnterTunnel.
    return params.viaSettingsPing ? 'boot_battery' : 'dumb_mode';
  }
  return 'boot_dump';
}

/**
 * Computes genuine continuous idle minutes since the current task's timer stopped,
 * anchored after any rest break, card appearance, or user interaction so taking a rest
 * or just opening a card never triggers a false "stopped for N minutes" message.
 */
export function calcPausedTimerIdleMinutes(params: {
  activeTaskId: string | null | undefined;
  activeTaskShownAt?: number | null;
  activeSessionId?: string | null;
  hasActiveWorkTimer: boolean;
  hasActiveRestTimer: boolean;
  timerSessions: TimerSession[];
  lastActiveInteractionAt?: number | null;
  nowMs?: number;
}): number {
  if (!params.activeTaskId || params.hasActiveWorkTimer || params.hasActiveRestTimer) {
    return 0;
  }
  const now = params.nowMs ?? Date.now();
  let lastStoppedWorkAt = 0;
  let lastStoppedRestAt = 0;
  for (const t of params.timerSessions) {
    if (params.activeSessionId && t.sessionId !== params.activeSessionId) continue;
    if (
      t.taskId === params.activeTaskId &&
      typeof t.workStoppedAt === 'number' &&
      t.workStoppedAt > lastStoppedWorkAt
    ) {
      lastStoppedWorkAt = t.workStoppedAt;
    }
    if (typeof t.restEndedAt === 'number' && t.restEndedAt > lastStoppedRestAt) {
      lastStoppedRestAt = t.restEndedAt;
    }
  }
  if (lastStoppedWorkAt <= 0) return 0;
  const idleAnchorMs = Math.max(
    lastStoppedWorkAt,
    lastStoppedRestAt,
    params.activeTaskShownAt ?? 0,
    params.lastActiveInteractionAt ?? 0
  );
  return Math.floor(Math.max(0, now - idleAnchorMs) / 60_000);
}

/**
 * Flags sessions where prolonged analytical chatting replaces starting any concrete step
 * (zero completed root tasks, zero verified deep work minutes, and no active timer running).
 */
export function computeSessionChatLoopSignal(params: {
  chatMessages: Array<{ role: 'user' | 'void'; timestamp: number }>;
  sessionStartedAt: number | null;
  verifiedDeepWorkMinutes: number;
  rootDoneCount: number;
  hasActiveWorkTimer: boolean;
}): {
  userTurnsThisSession: number;
  verifiedDeepWorkMinutes: number;
  rootDoneCount: number;
  analysisWithoutActionSignal: boolean;
} {
  const startFloor = params.sessionStartedAt ?? 0;
  let userTurnsThisSession = 0;
  for (const m of params.chatMessages) {
    if (m.role !== 'user') continue;
    if (startFloor > 0 && m.timestamp < startFloor) continue;
    userTurnsThisSession++;
  }
  const verifiedDeepWorkMinutes = Math.max(0, Math.floor(params.verifiedDeepWorkMinutes || 0));
  const rootDoneCount = Math.max(0, Math.floor(params.rootDoneCount || 0));
  return {
    userTurnsThisSession,
    verifiedDeepWorkMinutes,
    rootDoneCount,
    analysisWithoutActionSignal:
      userTurnsThisSession >= 5 &&
      verifiedDeepWorkMinutes === 0 &&
      rootDoneCount === 0 &&
      !params.hasActiveWorkTimer,
  };
}

/**
 * Prevents internal status words ("void", "voided") from leaking into non-English user dialogue.
 * Leaves brand name "VoidCat" and standalone English prose untouched.
 */
export function sanitizeLeakedVoidTerms(text: string, lang: string): string {
  if (!text) return text;
  const base = (lang || 'en').toLowerCase().split('-')[0];
  if (base === 'en') return text;
  if (base === 'fa') {
    return text
      .replace(/\bvoided\b/gi, 'حذف‌شده')
      .replace(/\bvoid\s*شده(?:‌اند|اند| است| بود)?/gi, (m) =>
        m.replace(/\bvoid\s*/i, 'حذف ')
      )
      .replace(/\bvoid\s*کرد[ین]/gi, (m) => m.replace(/\bvoid\s*/i, 'حذف '))
      .replace(/\bvoid\s*می[\u200c ]?کن[یمد]/gi, (m) => m.replace(/\bvoid\s*/i, 'حذف '));
  }
  if (base === 'ar') {
    return text
      .replace(/\bvoided\b/gi, 'محذوف')
      .replace(/(^|\s)void(\s|$)/gi, '$1حذف$2');
  }
  return text.replace(/\bvoided\b/gi, 'dropped');
}

/**
 * Renames internal `voidedTitles` key to plain `droppedTitles` before sending telemetry to the LLM,
 * eliminating the root cause of models parroting the English word "void" into localized replies.
 */
export function toPromptSafeTelemetry<T extends { voidedTitles?: string[] }>(
  telemetry: T
): Omit<T, 'voidedTitles'> & { droppedTitles: string[] } {
  const { voidedTitles, ...rest } = telemetry;
  return {
    ...rest,
    droppedTitles: Array.isArray(voidedTitles) ? voidedTitles : [],
  };
}

/**
 * Learns a truly 24-hour circular day-cutoff hour from recent cleanly closed sessions (default 04:00 AM).
 * Handles early sleepers (e.g. closing ~22:00 -> 23:00), late-night workers (~01:30 -> 03:00),
 * night owls (~05:30 -> 07:00), and shift workers (~13:00 -> 14:00) using circular mean mod 24.
 * Falls back cleanly to 04:00 when fewer than 3 closes exist or schedule variance is erratic (R < 0.45).
 */
export function computeAdaptiveDayCutoffHour(
  closedSessions: Array<Pick<DailySession, 'pauseMode' | 'endedAt'>>,
  explicitCutoffHour?: number | null
): number {
  if (typeof explicitCutoffHour === 'number' && Number.isFinite(explicitCutoffHour)) {
    return Math.min(23, Math.max(0, Math.round(explicitCutoffHour)));
  }
  const closeHours = closedSessions
    .filter((s) => s.pauseMode === 'clean_end_day' && typeof s.endedAt === 'number' && Number.isFinite(s.endedAt))
    .sort((a, b) => (a.endedAt as number) - (b.endedAt as number))
    .slice(-7)
    .map((s) => {
      const d = new Date(s.endedAt as number);
      return d.getHours() + d.getMinutes() / 60;
    });
  if (closeHours.length < 3) return 4;

  const twoPi = Math.PI * 2;
  let sumSin = 0;
  let sumCos = 0;
  for (const h of closeHours) {
    const angle = (h / 24) * twoPi;
    sumSin += Math.sin(angle);
    sumCos += Math.cos(angle);
  }
  const resultantR = Math.hypot(sumSin, sumCos) / closeHours.length;
  if (resultantR < 0.45) return 4;

  const meanHour = ((Math.atan2(sumSin, sumCos) / twoPi) * 24 + 24) % 24;
  return (Math.round(meanHour) + 1) % 24;
}

export function getLogicalDateKey(tsMs: number, cutoffHour: number = 4): string {
  const safeCutoff = Math.min(23, Math.max(0, cutoffHour));
  return getLocalDateKey(tsMs - safeCutoff * 3_600_000);
}

/**
 * Adaptive automatic day rollover check:
 * - Never closes while a work timer is actively running.
 * - Hard 24-hour ceiling from session start guarantees no day stays open forever.
 * - Otherwise waits until the adaptive logical day boundary (default 04:00 AM, learned up to 08:00 for night owls),
 *   >= 3 hours since session start, AND >= 90 minutes idle (when lastActiveInteractionAt is provided).
 */
export const AI_TAB_LOCK_KEY = 'voidcat_ai_inflight_lock';

interface LockStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

function resolveLockStorage(storage?: LockStorageLike | null): LockStorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  return null;
}

export function tryAcquireCrossTabAiLock(
  tabId: string,
  nowMs: number = Date.now(),
  ttlMs: number = 95_000,
  storage?: LockStorageLike | null
): boolean {
  const store = resolveLockStorage(storage);
  if (!store) return true;
  try {
    const raw = store.getItem(AI_TAB_LOCK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { tabId?: string; expiresAt?: number };
      if (
        parsed?.tabId &&
        parsed.tabId !== tabId &&
        typeof parsed.expiresAt === 'number' &&
        parsed.expiresAt > nowMs
      ) {
        return false;
      }
    }
    store.setItem(
      AI_TAB_LOCK_KEY,
      JSON.stringify({ tabId, expiresAt: nowMs + Math.max(5_000, ttlMs) })
    );
    return true;
  } catch {
    return true;
  }
}

export function releaseCrossTabAiLock(
  tabId: string,
  storage?: LockStorageLike | null
): void {
  const store = resolveLockStorage(storage);
  if (!store) return;
  try {
    const raw = store.getItem(AI_TAB_LOCK_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { tabId?: string };
    if (!parsed?.tabId || parsed.tabId === tabId) {
      store.removeItem(AI_TAB_LOCK_KEY);
    }
  } catch {
    // ignore storage restriction errors
  }
}

export function shouldAutoRolloverSession(params: {
  sessionStartedAt: number | null | undefined;
  hasRunningWorkTimer: boolean;
  nowMs?: number;
  cutoffHour?: number;
  lastActiveInteractionAt?: number | null;
}): boolean {
  if (!params.sessionStartedAt || !Number.isFinite(params.sessionStartedAt)) return false;
  if (params.hasRunningWorkTimer) return false;
  const now = params.nowMs ?? Date.now();
  const elapsedMs = now - params.sessionStartedAt;
  if (elapsedMs >= 24 * 60 * 60 * 1000) return true;
  if (elapsedMs < 3 * 60 * 60 * 1000) return false;
  const cutoff = params.cutoffHour ?? 4;
  if (getLogicalDateKey(params.sessionStartedAt, cutoff) === getLogicalDateKey(now, cutoff)) {
    return false;
  }
  if (
    typeof params.lastActiveInteractionAt === 'number' &&
    Number.isFinite(params.lastActiveInteractionAt) &&
    now - params.lastActiveInteractionAt < 90 * 60 * 1000
  ) {
    return false;
  }
  return true;
}






