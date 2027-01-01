import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  MAX_UNDO_STACK,
  SEVEN_DAYS_MS,
  URGE_WAVE_MS,
  applyCoreMemoryUpdateText,
  buildCompactLiveClockContext,
  buildReplyLanguageDirective,
  buildDynamicNotificationBody,
  buildSystemTemporalGrounding,
  buildWeeklySummaryFromLogs,
  calcPausedAwareElapsedMinutes,
  calcPausedAwareElapsedMs,
  calcPostTaskOfflineBreakMinutes,
  calcRestRemainingAndOvertime,
  calcStandbyDelayMs,
  calcSuggestedBreakMinutes,
  calcTaskAccumulatedWorkMs,
  capChatMessages,
  closeAllOpenRestTimers,
  computeAdaptiveDayCutoffHour,
  settleActiveWorkTimerSession,
  settleSessionTimersOnExit,
  computeNextManualMemoryLines,
  computeParkableCriticalTasks,
  computeSessionChatLoopSignal,
  countRecentLowWorkDays,
  createId,
  createShreddedChildren,
  deduplicateProjectsByTitle,
  detectSleepOrNapIntent,
  detectSuspectFakeSwipe,
  evaluateNextTaskContext,
  extractExplicitClockScheduleFromMessage,
  extractReminderLinesFromText,
  extractScheduleFromTaskTitle,
  extractSafeAiDialogue,
  filterHallucinatedSuggestedActions,
  filterUnsolicitedChatMutations,
  findStagnantProjects20d,
  generateConstellationCoords,
  getActiveDailyTelemetry,
  getAncestorTitles,
  getLocalDateKey,
  getLogicalDateKey,
  hasExplicitUrgencyOrCriticalCue,
  isAbortedEmptyWake,
  isCriticalDescendant,
  isDuplicateOrExcludedTaskTitle,
  isMetaPlaceholderTaskTitle,
  isWrongScriptHallucinatedTask,
  isSameLocalCalendarDayOrWithin24h,
  isZombieTimer,
  mergeConstellationEchoLines,
  normalizeTaskKey,
  parseBrainDumpToDrafts,
  popUndoSnapshot,
  promoteNextActiveTask,
  pruneExpiredMemoryReminders,
  pruneOldDailyAutopsyLogs,
  pushUndoSnapshot,
  reconcileDialogueWithActiveCard,
  reconcileMemoryAfterManualEdit,
  resolveChildCompletionAndProjectAdvance,
  resolveChildVoiding,
  resolveDeferralTimestampMs,
  resolveAiErrorTranslationKey,
  resolveExpiredRuntimeTransientState,
  resolveReturnGateDestination,
  resolveSafePomodoroBaselineMs,
  resolveSafeTaskCategory,
  resolveSafeTaskPriority,
  resolveDumbModeRecoveryStation,
  resolveSuggestedActionRoute,
  resolveWakeDestination,
  rollingMergeCompactedMemory,
  reconcileDeleteWithOrphanedReplacementChip,
  releaseCrossTabAiLock,
  sanitizeLeakedVoidTerms,
  sanitizeRawTaskMutations,
  selectBacklogCandidatesForPrompt,
  shouldAutoRolloverSession,
  shouldOfferPostTaskRest,
  shouldExecuteUndoFromDispatch,
  shouldRunWeeklyAutopsy,
  findUnextractedBrainDumpLines,
  shouldRunBrainDumpAuditPass,
  shouldTriggerEmergencyFreezeCheck,
  shouldTriggerQuickSwipeNudge,
  sortTasksByEisenhowerBattery,
  stripInternalMemoryTags,
  supplementMissingBrainDumpTasks,
  syncDurableEntriesToCoreMemory,
  toPromptSafeTelemetry,
  tryAcquireCrossTabAiLock,
  validateAndApplyTaskMutations,
} from '../core/logic';
import {
  type VoidCatAIMode,
  buildMasterSystemPrompt,
  stripEmojis,
} from '../core/masterPrompt';
import {
  clearDailyTasksPreservingVault,
  createDefaultCompactedMemory,
  createDefaultSettings,
  db,
  factoryResetAllData,
  initializeLocalDatabase,
  pruneLongTermDatabaseRecords,
  pruneOldSyncedGhostEvents,
  requestPersistentStorageSafe,
} from '../db/dexieDb';
import { resetTypewriterRegistry } from '../components/TypewriterText';
import { translate } from '../locales';
import {
  type AIErrorKind,
  cancelActiveAiRequests,
  clearDemoQuotaState,
  formatDemoResetLocalTime,
  getAiCancelEpoch,
  getLastDemoQuotaResetIso,
  getLastDemoQuotaScope,
  invokeVoidCatAI,
  pingAIProvider,
  setQaSimulatedFailure,
  shouldUseDemoMode,
} from '../services/aiAdapter';
import {
  cancelStandbyPing,
  dispatchReminderNotificationIfNeeded,
  getCurrentNotificationPermission,
  platformBridge,
  registerNotificationServiceWorker,
  requestNotificationPermissionSafe,
  resumePersistedStandbyPing,
  startLiveForegroundTimer,
  stopForegroundTimer,
  subscribeReminderFired,
} from '../services/platformBridge';
import { playVoidSoundCue } from '../services/soundEffects';
import { configureVoiceStt } from '../services/stt';
import { getTinyAsrCacheStatus } from '../services/tinyAsr';
import type {
  AITaskMutation,
  ActionSnapshot,
  ActiveProject,
  AppSettings,
  AppStation,
  ArchiveBacklogItem,
  AutopsyResponse,
  BootUpParseResponse,
  CatDispatchResponse,
  CatEyeState,
  CatchUpAutopsyResponse,
  CompactedStateMemory,
  ConstellationPoint,
  CoreGoal,
  DailySession,
  GrinderResponse,
  MemoryEntry,
  MemoryTag,
  MemoryUpdateOp,
  NextTaskResponse,
  PostTaskRestEvalResponse,
  QuickSwipeEvalResponse,
  ReEntryRecalibrationResponse,
  RestOvertimeEvalResponse,
  ScheduledReminder,
  SettingsFocusTarget,
  SettingsTab,
  SuggestedVoidAction,
  TaskCategory,
  TaskItem,
  TaskPriority,
  TimerSession,
  TimerStopEvalResponse,
  VoidChatMessage,
  WeeklyCompactionResponse,
} from '../types/voidcat';

const BROADCAST_CHANNEL_NAME = 'voidcat_state_sync';
const TAB_ID = createId();
let activeAiCallGen = 0;
let isCompletingNightlyWipe = false;
let lastParkedCriticalBeforeAutopsy: TaskItem[] = [];

function launchLiveForegroundTimerForState(
  state: VoidCatStore,
  nowMs: number = Date.now()
): void {
  const lang = state.settings.uiLanguage;
  const activeRest = state.activeRestTimerId
    ? state.timerSessions.find((t) => t.id === state.activeRestTimerId) ?? null
    : null;
  if (activeRest && activeRest.restStartedAt && activeRest.restAgreedMinutes) {
    void startLiveForegroundTimer({
      mode: 'rest',
      title: translate(lang, 'restActive.title'),
      label: translate(lang, 'notifications.breakRunning'),
      anchorMs: activeRest.restStartedAt + activeRest.restAgreedMinutes * 60_000,
    });
    return;
  }
  const activeTimer = state.activeTimerId
    ? state.timerSessions.find((t) => t.id === state.activeTimerId) ?? null
    : null;
  if (!activeTimer || activeTimer.pausedAt || !activeTimer.workStartedAt) return;
  const activeTask = state.tasks.find((t) => t.id === activeTimer.taskId) ?? null;
  const taskTitle = activeTask?.title ?? 'VoidCat';
  const priorElapsedMs = calcTaskAccumulatedWorkMs({
    taskId: activeTask?.id ?? null,
    sessionId: activeTask?.sessionId ?? state.activeSessionId,
    timerSessions: state.timerSessions,
    activeTimerId: activeTimer.id,
    nowMs,
  });
  if (state.settings.timerMode === 'pomodoro') {
    const targetMs =
      ((state.settings.pomodoroConfig?.workMinutes ?? 25) + (state.pomodoroExtraMinutes ?? 0)) *
      60_000;
    const safeBase = resolveSafePomodoroBaselineMs(priorElapsedMs, state.pomodoroCycleBaselineMs);
    const cycleElapsed = Math.max(0, priorElapsedMs - safeBase);
    void startLiveForegroundTimer({
      mode: 'work_pomo',
      title: taskTitle,
      label: translate(lang, 'notifications.timerRunning'),
      anchorMs: nowMs + Math.max(0, targetMs - cycleElapsed),
    });
    return;
  }
  void startLiveForegroundTimer({
    mode: 'work_asc',
    title: taskTitle,
    label: translate(lang, 'notifications.timerRunning'),
    anchorMs: nowMs,
    baseAccumulatedMs: priorElapsedMs,
  });
}

async function rolloverStaleSessionRecord(params: {
  openSession: DailySession;
  tasks: TaskItem[];
  timerSessions: TimerSession[];
  constellationPoints: ConstellationPoint[];
  lang: string;
  cutoffHour?: number;
  now: number;
}): Promise<{
  closedSession: DailySession;
  tasks: TaskItem[];
  constellationPoints: ConstellationPoint[];
  timerSessions: TimerSession[];
  autoRolloverNotice: string;
}> {
  const { openSession, lang, now } = params;
  const cutoffHour = params.cutoffHour ?? 4;
  const { updatedTimers: settledTimers, changedTimers } = settleSessionTimersOnExit(
    params.timerSessions,
    null,
    now
  );
  if (changedTimers.length > 0) {
    await db.timerSessions.bulkPut(changedTimers);
  }
  const staleTasks = params.tasks.filter((t) => t.sessionId === openSession.id);
  const staleTel = getActiveDailyTelemetry(openSession, staleTasks, settledTimers);
  const staleDateKey = getLogicalDateKey(openSession.startedAt, cutoffHour);
  const verifiedRootDoneCount = staleTasks.filter(
    (t) => t.parentTaskId === null && t.status === 'done' && !t.isSuspectFakeSwipe
  ).length;
  const hasRealWork = verifiedRootDoneCount > 0 || staleTel.deepWorkMinutes > 0;

  // Preserve open CRITICAL commitments before closing the stale calendar day
  const criticalOpen = staleTasks.filter(
    (t) =>
      (t.status === 'active' || t.status === 'hidden_queue') &&
      isCriticalDescendant(t, staleTasks)
  );
  if (criticalOpen.length > 0) {
    const parked = criticalOpen.map((t) => ({
      ...t,
      status: 'parked_for_tomorrow' as const,
      deferralUntil: null,
    }));
    await db.tasks.bulkPut(parked);
  }

  let nextTasks = await db.tasks.toArray();
  let nextPoints = params.constellationPoints;
  let closedSession: DailySession;

  if (hasRealWork) {
    let pastTs = Math.min(
      now - 60_000,
      openSession.startedAt +
        Math.max(60_000, Math.min(staleTel.deepWorkMinutes * 60_000, 12 * 3600_000))
    );
    if (getLogicalDateKey(pastTs, cutoffHour) !== staleDateKey) {
      pastTs = Math.min(now - 60_000, openSession.startedAt + 60_000);
    }
    const summaryText = translate(lang, 'store.offlineAutopsyEffort', {
      count: verifiedRootDoneCount,
      min: staleTel.deepWorkMinutes,
    });
    await db.dailyAutopsyLogs.put({
      id: createId(),
      sessionId: openSession.id,
      timestamp: pastTs,
      summaryText,
      doneTitles: staleTel.rootDoneTitles,
      unfinishedTitles: staleTel.unfinishedRootTitles,
      voidedTitles: staleTel.voidedTitles,
      echoLine: summaryText,
    });
    await clearDailyTasksPreservingVault(openSession.id);
    nextTasks = await db.tasks.toArray();

    const hasStarOnThatDay = params.constellationPoints.some(
      (p) => getLogicalDateKey(p.timestamp, cutoffHour) === staleDateKey
    );
    if (!hasStarOnThatDay) {
      const coords = generateConstellationCoords(params.constellationPoints, pastTs);
      const maxDay = params.constellationPoints.reduce(
        (acc, p, idx) => Math.max(acc, p.dayNumber ?? idx + 1),
        0
      );
      const newStar: ConstellationPoint = {
        id: createId(),
        sessionId: openSession.id,
        x: coords.x,
        y: coords.y,
        dayNumber: maxDay + 1,
        echoLine: summaryText,
        intensity:
          verifiedRootDoneCount >= 2 || staleTel.deepWorkMinutes >= 25 ? 'deep' : 'light',
        timestamp: pastTs,
      };
      await db.constellationPoints.put(newStar);
      nextPoints = [...params.constellationPoints, newStar];
    }

    closedSession = {
      ...openSession,
      endedAt: pastTs,
      wasClosedCleanly: true,
      pauseMode: 'clean_end_day',
      endedIntoHibernationAt: pastTs,
    };
  } else {
    closedSession = {
      ...openSession,
      endedAt: now,
      wasClosedCleanly: true,
      pauseMode: 'aborted_empty_wake',
      endedIntoHibernationAt: now,
    };
  }

  await db.dailySessions.put(closedSession);
  const autoRolloverNotice = hasRealWork
    ? translate(lang, 'store.autoRolloverWorked', {
        count: verifiedRootDoneCount,
        min: staleTel.deepWorkMinutes,
      })
    : translate(lang, 'store.autoRolloverEmpty');
  return {
    closedSession,
    tasks: nextTasks,
    constellationPoints: nextPoints,
    timerSessions: settledTimers,
    autoRolloverNotice,
  };
}

export interface PendingTimerCheck {
  timerSessionId: string;
  elapsedMinutes: number;
  isZombie: boolean;
}

export interface PendingRestOffer {
  suggestedMinutes: number;
  effortRecognition: string | null;
  dialogue: string;
  isLongBreakAdvice: boolean;
  isShiftEnd: boolean;
  biologicalNote: string | null;
}

export interface PendingDeferralOffer {
  reason: string;
  suggestedMinutes?: number | null;
  options: Array<'+4_hours' | 'next_wake_up'>;
}

export interface PendingEscapeCheck {
  question: string;
  queuedTasks: Array<{ title: string; priority?: TaskPriority }>;
}

export interface AutopsyState {
  mode: 'nightly' | 'catch_up' | 'weekly';
  stage: 'question' | 'tweak' | 'offline_ready';
  turnCount: number;
  effortRecognition: string | null;
  dialogue: string;
  question: string | null;
  environmentalTweak: string | null;
  skyEchoLine: string | null;
}

export interface VoidCatStore {
  /* Persisted Runtime State */
  currentStation: AppStation;
  activeSessionId: string | null;
  tutorialReturnStation: AppStation | null;
  lastActiveInteractionAt: number;
  urgeStartedAt: number | null;
  urgeDurationMs: number;
  urgeTitle: string | null;
  urgeReplacement: string | null;
  urgeDialogue: string | null;
  urgeTimerRunning: boolean;
  undoStack: ActionSnapshot[];
  activeTabLockId: string;
  bootDumpDraft: string;
  batteryDraft: number;
  pomodoroCompletedCycles: number;
  pomodoroExtraMinutes: number;
  pomodoroCycleBaselineMs: number;
  effectiveDayCutoffHour: number;

  /* Hydrated DB Collections */
  hydrated: boolean;
  settings: AppSettings;
  memory: CompactedStateMemory;
  coreGoals: CoreGoal[];
  activeProjects: ActiveProject[];
  archiveBacklog: ArchiveBacklogItem[];
  tasks: TaskItem[];
  timerSessions: TimerSession[];
  reminders: ScheduledReminder[];
  constellationPoints: ConstellationPoint[];
  currentSession: DailySession | null;
  lastClosedSession: DailySession | null;

  /* Ephemeral UI States */
  catEyeState: CatEyeState;
  isAiBusy: boolean;
  isOfflineDumbMode: boolean;
  lastAiErrorKind: AIErrorKind | null;
  lastAiErrorMessage: string | null;
  lastDialogue: string | null;
  lastDialogueTaskId: string | null;
  lastAutoRolloverNotice: string | null;
  chatMessages: VoidChatMessage[];
  silentSystemEvents: Array<{ kind: string; summary: string; timestamp: number }>;
  settingsOpen: boolean;
  settingsInitialTab: SettingsTab;
  settingsFocusTarget: SettingsFocusTarget;
  privacyModalOpen: boolean;
  catPopupOpen: boolean;
  catPopupInitialTool: 'edit' | 'shred' | 'defer' | 'mid_day' | 'freeze' | null;
  skyOverlayOpen: boolean;
  catchUpToFreshBoot: boolean;
  undoToastVisible: boolean;
  undoToastMessage: string | null;
  redlineBlockedBanner: boolean;
  redlineBlockedTaskId: string | null;
  freezeWakeCheckBanner: boolean;
  stagnantProjectReview: ActiveProject | null;
  midDayDumpCount: number;
  consecutiveTasksSinceBreak: number;
  consecutiveQuickSwipesNoTimer: number;
  recentNextTaskSuggestions: string[];
  tutorialMode: 'ai' | 'offline';
  skippedLongBreakAt: number | null;
  pendingTimerCheck: PendingTimerCheck | null;
  pendingRestOffer: PendingRestOffer | null;
  pendingMutations: AITaskMutation[];
  pendingStyleProposal: string | null;
  pendingDeferralOffer: PendingDeferralOffer | null;
  pendingEscapeCheck: PendingEscapeCheck | null;
  activeTimerId: string | null;
  activeRestTimerId: string | null;
  autopsyState: AutopsyState | null;
  dumbModeDrafts: TaskItem[];
  dumbModeSourceDump: string;
  shutdownReturnStation: AppStation | null;
  shutdownIsEmptyWake: boolean;
  bootDumpReturnStation: AppStation | null;

  /* Actions */
  hydrate: () => Promise<void>;
  resetRuntimeBeforeImport: () => void;
  touchInteraction: () => void;
  reconnectAI: (opts?: { viaSettings?: boolean }) => Promise<boolean>;
  switchToOfflineMode: () => void;
  switchToOnlineMode: () => void;
  cancelActiveAiOperation: () => void;
  clearLastAiError: () => void;
  setSettingsOpen: (open: boolean) => void;
  openSettingsAt: (tab: SettingsTab, focusTarget?: SettingsFocusTarget) => void;
  clearSettingsFocusTarget: () => void;
  setPrivacyModalOpen: (open: boolean) => void;
  setCatPopupOpen: (open: boolean) => void;
  openCatPopupTo: (tool: 'edit' | 'shred' | 'defer' | 'mid_day' | 'freeze') => void;
  setSkyOverlayOpen: (open: boolean) => void;
  dismissUndoToast: () => void;
  dismissRedlineBanner: () => void;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  unlockPrivacyLock: () => Promise<void>;

  /* Onboarding & Tutorial */
  tourActive: boolean;
  completeScreenZero: (mode: 'ai' | 'offline') => Promise<void>;
  openTutorialFromSettings: () => void;
  setTourView: (patch: {
    currentStation?: AppStation;
    settingsOpen?: boolean;
    settingsInitialTab?: SettingsTab;
    catPopupOpen?: boolean;
    isOfflineDumbMode?: boolean;
    redlineBlockedBanner?: boolean;
    taskPriority?: TaskPriority;
    showTimerCheck?: boolean;
    showRestActive?: boolean;
    showUrgeActive?: boolean;
  }) => void;
  finishTutorial: () => Promise<void>;

  /* Hibernation & Return Gate */
  wakeUp: () => Promise<void>;
  returnGateContinue: () => Promise<void>;
  returnGateEndPreviousDay: () => Promise<void>;
  submitReEntryRecalibration: (focusBattery: number) => Promise<void>;
  cancelReEntryRecalibration: () => void;

  /* Boot-Up */
  setBootDumpDraft: (text: string) => void;
  setBatteryDraft: (value: number) => void;
  proceedFromBrainDump: () => void;
  goBackToBrainDump: () => void;
  goBackFromDumbMode: () => void;
  resolveStagnantProject: (projectId: string, decision: 'keep' | 'archive' | 'delete') => Promise<void>;
  confirmBatteryAndEnterTunnel: () => Promise<void>;
  addDumbModeDraft: (title: string, priority: TaskPriority, minutes: number) => boolean;
  removeDumbModeDraft: (id: string) => void;
  updateDumbModeDraft: (id: string, patch: Partial<TaskItem>) => void;
  enterTunnelFromDumbMode: () => Promise<void>;

  /* Zen Tunnel, Pause/Resume & Swipes */
  getActiveTask: () => TaskItem | null;
  getActiveTimer: () => TimerSession | null;
  getActiveRestTimer: () => TimerSession | null;
  toggleWorkTimer: () => Promise<void>;
  pauseWorkTimer: () => Promise<void>;
  resumeWorkTimer: () => Promise<void>;
  extendPomodoroMinutes: (deltaMinutes: number) => void;
  stepPomodoroPhase: (direction: 'prev' | 'next') => Promise<void>;
  stopAndLogWorkTimer: () => Promise<void>;
  submitTimerReport: (params: {
    classification: 'pure_work' | 'mixed' | 'pure_distraction';
    reportText: string;
    overrideMinutes?: number;
    frictionTag?: string | null;
  }) => Promise<void>;
  dismissTimerCheck: () => Promise<void>;
  resumeCancelledTimerCheck: () => Promise<void>;
  updatePendingRestMinutes: (minutes: number) => void;
  startRestKeepingActiveTask: () => Promise<void>;
  finishTaskAndStartRest: () => Promise<void>;
  skipRestOffer: () => void;
  swipeRightDone: () => Promise<void>;
  swipeLeftVoid: () => Promise<'voided' | 'redline_blocked'>;
  forceRemoveCriticalTask: (reason?: string) => Promise<void>;
  swipeDownShred: () => Promise<'shredded' | 'manual_needed'>;

  /* Conversational Void Sheet & Direct Controls */
  sendCatMessage: (userMessage: string) => Promise<void>;
  executeSuggestedVoidAction: (action: SuggestedVoidAction) => Promise<void>;
  confirmPendingMutations: () => Promise<void>;
  rejectPendingMutations: () => void;
  acceptStyleOverride: () => Promise<void>;
  rejectStyleOverride: () => void;
  clearPendingDeferralOffer: () => void;
  confirmPendingEscapeQueue: () => Promise<void>;
  rejectPendingEscapeQueue: () => void;
  quickEditActiveTask: (
    title: string,
    estimatedMinutes: number,
    opts?: { priority?: TaskPriority; microNote?: string | null }
  ) => Promise<void>;
  updateTaskMicroNote: (taskId: string, microNote: string) => Promise<void>;
  applyManualShred: (steps: string[]) => Promise<void>;
  deferCriticalTask: (
    reason: string,
    option: '+4_hours' | 'next_wake_up' | number | { untilMs: number }
  ) => Promise<void>;
  checkDueScheduledTasks: () => Promise<number>;
  addReminder: (input: { text: string; triggerAtMs: number }) => Promise<ScheduledReminder | null>;
  updateReminder: (id: string, input: { text: string; triggerAtMs: number }) => Promise<ScheduledReminder | null>;
  deleteReminder: (id: string) => Promise<void>;
  fireDueReminders: (nowMs?: number, firedId?: string) => Promise<number>;
  addMidDayThought: (
    title: string,
    priority?: TaskPriority,
    estimatedMinutes?: number,
    activateNow?: boolean
  ) => Promise<void>;
  undoLastAction: () => Promise<boolean>;
  startUrgeSurfing: (
    replacement?: string,
    durationMinutes?: number,
    dialogue?: string,
    title?: string
  ) => Promise<void>;
  exitUrgeSurfing: (earlyExit: boolean) => Promise<void>;
  editRestMinutesLive: (minutes: number) => Promise<void>;
  stopRestEarly: () => Promise<void>;
  enterRestOvertime: () => void;
  submitRestOvertimeFeedback: (reason: string) => Promise<void>;
  triggerEmergencyFreeze: (reason: string) => Promise<void>;
  pullBacklogToTunnel: () => Promise<void>;
  startFreshDumpFromQueueClear: () => void;
  cancelBootDumpToReturnStation: () => void;
  dismissZeroBasedReview: () => Promise<void>;
  dropStaleBacklogAndParked: () => Promise<void>;
  requestNextTaskFromAI: () => Promise<boolean>;

  /* Shutdown, Mind Parking, Autopsy & My Sky */
  initiateShutdown: () => Promise<void>;
  cancelShutdown: () => void;
  cancelAutopsy: () => void;
  confirmEmptyWakeSleep: () => Promise<void>;
  chooseTemporaryNap: () => Promise<void>;
  chooseFullEndDay: (parkCriticalConfirmed?: boolean) => Promise<void>;
  submitAutopsyReply: (replyText: string) => Promise<void>;
  completeNightlyWipeAndPlotStar: (mode?: 'new' | 'update_today') => Promise<void>;
  updateConstellationEcho: (pointId: string, echoLine: string) => Promise<void>;
  enterHibernationFromSky: () => Promise<void>;

  /* Unified Void Memory & Settings Data Management */
  addMemoryEntry: (entry: {
    tag: MemoryTag;
    title: string;
    detail?: string;
    microDose?: string;
    cadence?: string;
    priority?: TaskPriority;
    permanent?: boolean;
  }) => Promise<void>;
  updateMemoryEntry: (id: string, patch: Partial<MemoryEntry>) => Promise<void>;
  deleteMemoryEntry: (id: string) => Promise<void>;
  addCoreGoal: (title: string) => Promise<void>;
  deleteCoreGoal: (id: string) => Promise<void>;
  addActiveProject: (title: string, deadlineHint?: string, coreGoalId?: string | null) => Promise<void>;
  deleteActiveProject: (id: string) => Promise<void>;
  addBacklogItem: (title: string, category?: TaskCategory) => Promise<void>;
  deleteBacklogItem: (id: string) => Promise<void>;
  updateCoreMemoryText: (text: string) => Promise<void>;
  clearSevenDayMemoryBuffer: () => Promise<void>;
  removeCoachingFocus: (item: string) => Promise<void>;
  performFactoryReset: () => Promise<void>;
  syncFromOtherTab: () => Promise<void>;

  /* QA Time-Travel Simulator (?qa=1 only) */
  qaFastForwardInteraction: (hours: number) => Promise<void>;
  qaSimulateZombieTimer: () => Promise<void>;
  qaSeedAutopsyLogsForCompaction: () => Promise<void>;
  qaRunWeeklyCompactionNow: () => Promise<void>;
  qaSeedStars: (count: number) => Promise<void>;
  qaClearStars: () => Promise<void>;
  qaSeedSampleTasks: () => Promise<void>;
  qaJumpToStation: (target: string) => Promise<void>;
  qaSetSimulatedFailure: (kind: AIErrorKind | null) => void;
}

let bc: BroadcastChannel | null = null;
if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
  try {
    bc = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
  } catch {
    bc = null;
  }
}

function broadcastChange(type: string) {
  if (!bc) return;
  try {
    bc.postMessage({ sender: TAB_ID, type, ts: Date.now() });
  } catch {
    // ignore broadcast errors
  }
}

let undoToastTimeout: ReturnType<typeof setTimeout> | null = null;
let aiErrorToastTimeout: ReturnType<typeof setTimeout> | null = null;

function scheduleAiErrorAutoClear(clearFn: () => void, ms = 10_000) {
  if (aiErrorToastTimeout) clearTimeout(aiErrorToastTimeout);
  aiErrorToastTimeout = setTimeout(() => {
    aiErrorToastTimeout = null;
    clearFn();
  }, ms);
}

function getLocalizedErrorMessage(lang: string, kind?: AIErrorKind | null): string {
  const isDemo = shouldUseDemoMode(useVoidCatStore.getState().settings);
  if (kind === 'demo_quota_exceeded' && !isDemo) {
    return translate(lang, resolveAiErrorTranslationKey('quota_or_rate_limit'));
  }
  const resolvedKey =
    kind === 'demo_quota_exceeded' && getLastDemoQuotaScope() === 'global'
      ? 'errors.demoQuotaGlobal'
      : resolveAiErrorTranslationKey(kind);
  const base = translate(lang, resolvedKey);
  if (kind === 'demo_quota_exceeded') {
    const localTime = formatDemoResetLocalTime(getLastDemoQuotaResetIso(), lang);
    if (localTime) {
      return `${base} ${translate(lang, 'errors.demoResetTime', { time: localTime })}`;
    }
  }
  return base;
}

interface PreTourSnapshot {
  currentStation: AppStation;
  settingsOpen: boolean;
  settingsInitialTab: SettingsTab;
  catPopupOpen: boolean;
  isOfflineDumbMode: boolean;
  redlineBlockedBanner: boolean;
  redlineBlockedTaskId: string | null;
  tasks: TaskItem[];
  activeSessionId: string | null;
  currentSession: DailySession | null;
  timerSessions: TimerSession[];
  pendingTimerCheck: { timerSessionId: string; elapsedMinutes: number; isZombie: boolean } | null;
  activeRestTimerId: string | null;
  urgeStartedAt: number | null;
  urgeTimerRunning: boolean;
  urgeDurationMs: number;
  urgeTitle: string | null;
  urgeReplacement: string | null;
  urgeDialogue: string | null;
}

let preTourSnapshot: PreTourSnapshot | null = null;
const TOUR_SESSION_ID = '__tour_session__';
const TOUR_TASK_ID = '__tour_task__';
const TOUR_REST_ID = '__tour_rest__';

function buildTourSampleTask(lang: string, priority: TaskPriority): TaskItem {
  const title = translate(lang, 'store.seedTaskTitle');
  const now = Date.now();
  return {
    id: TOUR_TASK_ID,
    sessionId: TOUR_SESSION_ID,
    parentTaskId: null,
    chunkOrder: null,
    title,
    normalizedKey: normalizeTaskKey(title),
    priority,
    category: 'growth_skill',
    status: 'active',
    estimatedMinutes: 15,
    actualDeepWorkMinutes: 0,
    startedAt: null,
    shownOnScreenAt: now,
    completedAt: null,
    isSuspectFakeSwipe: false,
    isExtrovertTask: false,
    copyablePayload: null,
    projectId: null,
    deferralUntil: null,
    createdAt: now,
  };
}

function buildTourSampleSession(): DailySession {
  const now = Date.now();
  return {
    id: TOUR_SESSION_ID,
    startedAt: now,
    endedAt: null,
    batteryStart: 60,
    batteryRecalibratedPostLeisure: null,
    brainDumpRaw: '',
    wasZeroDay: false,
    wasEmergencyFrozen: false,
    emergencyFreezeReason: null,
    wasClosedCleanly: false,
    pauseMode: null,
    urgesCaughtCount: 0,
    urgesExitedEarlyCount: 0,
    endedIntoHibernationAt: null,
  };
}

function applyMemoryUpdatesToMemory(
  current: CompactedStateMemory,
  updates: MemoryUpdateOp[] | undefined
): CompactedStateMemory {
  if (!Array.isArray(updates) || updates.length === 0) return current;
  const now = Date.now();
  const entries: MemoryEntry[] = Array.isArray(current.entries) ? [...current.entries] : [];

  for (const upd of updates) {
    const cleanTitle = stripEmojis(upd.title || '').trim();
    if (!cleanTitle) continue;
    const key = normalizeTaskKey(cleanTitle);

    if (upd.op === 'remove') {
      const idx = entries.findIndex(
        (e) => e.tag === upd.tag && normalizeTaskKey(e.title) === key
      );
      if (idx >= 0) entries.splice(idx, 1);
      continue;
    }

    const existingIdx = entries.findIndex(
      (e) => e.tag === upd.tag && normalizeTaskKey(e.title) === key
    );
    if (existingIdx >= 0) {
      entries[existingIdx] = {
        ...entries[existingIdx],
        title: cleanTitle,
        detail: upd.detail ? stripEmojis(upd.detail) : entries[existingIdx].detail,
        microDose: upd.micro_dose ? stripEmojis(upd.micro_dose) : entries[existingIdx].microDose,
        cadence: upd.cadence ? stripEmojis(upd.cadence) : entries[existingIdx].cadence,
        priority: upd.priority ?? entries[existingIdx].priority,
        updatedAt: now,
      };
    } else {
      entries.push({
        id: createId(),
        tag: upd.tag,
        title: cleanTitle,
        detail: upd.detail ? stripEmojis(upd.detail) : undefined,
        microDose: upd.micro_dose ? stripEmojis(upd.micro_dose) : undefined,
        cadence: upd.cadence ? stripEmojis(upd.cadence) : undefined,
        priority: upd.priority ?? undefined,
        permanent:
          upd.permanent ??
          (upd.tag === 'core_anchor' ||
            upd.tag === 'context' ||
            upd.tag === 'habit_seed' ||
            upd.tag === 'recurring'),
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  // Keep memory lean over months: preserve all permanent entries and newest 60 non-permanent entries
  const permanentEntries = entries.filter((e) => e.permanent);
  const ephemeralEntries = entries
    .filter((e) => !e.permanent)
    .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt))
    .slice(0, 60);

  // Mirror durable structured entries into coreMemoryText so Settings > Living Memory stays the single visible truth
  const mirroredCoreMemoryText = syncDurableEntriesToCoreMemory(
    current.coreMemoryText,
    updates,
    current.manualMemoryLines
  );

  return {
    ...current,
    coreMemoryText: mirroredCoreMemoryText,
    entries: [...permanentEntries, ...ephemeralEntries].sort((a, b) => a.createdAt - b.createdAt),
  };
}

let reminderListenerAttached = false;

function syncRemindersListToPlatform(reminders: ScheduledReminder[]): void {
  const now = Date.now();
  const future = reminders.filter((r) => r.triggerAtMs > now);
  void platformBridge.syncMemoryReminders?.(
    future.map((r) => ({
      id: r.id,
      triggerAtMs: r.triggerAtMs,
      title: 'VoidCat',
      body: r.text,
    }))
  );
}

function toIsoDateAndTime24(tsMs: number): { isoDate: string; time24h: string } {
  const d = new Date(tsMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    isoDate: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time24h: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

function syncMemoryRemindersToPlatform(
  coreMemoryText: string | undefined,
  nowMs: number = Date.now()
): void {
  // Keep dedicated `reminders` store in sync with OS schedulers; also capture any legacy inline [REMIND:...] safely.
  const extracted = extractReminderLinesFromText(coreMemoryText, nowMs);
  const storeReminders = useVoidCatStore.getState?.()?.reminders ?? [];
  const combined = [...storeReminders];
  const seen = new Set(combined.map((r) => r.id));
  for (const r of extracted.reminders) {
    if (!seen.has(r.id)) {
      seen.add(r.id);
      combined.push(r);
    }
  }
  if (combined.length > 0 || storeReminders.length === 0) {
    syncRemindersListToPlatform(combined);
  }
}

function applyAndPruneCoreMemory(
  existingText: string | undefined,
  updateOp: Parameters<typeof applyCoreMemoryUpdateText>[1],
  manualLines: string[] | undefined,
  uiLanguage: AppSettings['uiLanguage'],
  nowMs: number = Date.now()
): string {
  const merged = applyCoreMemoryUpdateText(existingText, updateOp, manualLines);
  const todayIso = buildSystemTemporalGrounding(nowMs, uiLanguage).gregorian_iso;
  const pruned = pruneExpiredMemoryReminders(merged, manualLines, todayIso).prunedText;
  const extracted = extractReminderLinesFromText(pruned, nowMs);
  // Route any AI-emitted [REMIND:...] lines straight into the dedicated Reminders table (never polluting Memory)
  if (extracted.reminders.length > 0) {
    void (async () => {
      const current = useVoidCatStore.getState().reminders ?? [];
      const existingIds = new Set(current.map((r) => r.id));
      const added = extracted.reminders.filter((r) => !existingIds.has(r.id));
      if (added.length > 0) {
        await db.reminders.bulkPut(added);
        const nextList = [...current, ...added].sort((a, b) => a.triggerAtMs - b.triggerAtMs);
        useVoidCatStore.setState({ reminders: nextList });
        syncRemindersListToPlatform(nextList);
      }
    })();
  }
  return extracted.cleanText;
}

async function buildCurrentPromptContext(
  state: VoidCatStore,
  batteryPercent: number,
  mode: VoidCatAIMode,
  latestUserText?: string | null
): Promise<{ systemPrompt: string; ghostIds: string[] }> {
  const [strikes, negotiates, unsyncedGhost, recentLogsDesc] = await Promise.all([
    db.strikeCounters.toArray(),
    db.negotiateTrackers.toArray(),
    db.ghostSyncEvents.filter((e) => !e.synced).limit(20).toArray(),
    db.dailyAutopsyLogs.orderBy('timestamp').reverse().limit(7).toArray(),
  ]);

  const openCritical = state.tasks.some(
    (t) =>
      t.priority === 'CRITICAL' &&
      (t.status === 'active' || t.status === 'hidden_queue' || t.status === 'deferred')
  );
  const parkedCritical = state.tasks.filter((t) => t.status === 'parked_for_tomorrow');
  const backlogCandidates = selectBacklogCandidatesForPrompt({
    batteryPercent,
    hasOpenCritical: openCritical,
    backlog: state.archiveBacklog,
  });
  const stagnantProjects20d = findStagnantProjects20d(state.activeProjects);
  const hoursSinceFreeze =
    state.memory.lastEmergencyFreezeAt !== null
      ? Number(((Date.now() - state.memory.lastEmergencyFreezeAt) / 3_600_000).toFixed(1))
      : null;

  const activeSessionTasks = state.activeSessionId
    ? state.tasks.filter((t) => t.sessionId === state.activeSessionId)
    : state.tasks;
  const todayDoneTitles = activeSessionTasks
    .filter((t) => t.parentTaskId === null && t.status === 'done')
    .map((t) => t.title);
  const todayVoidedTitles = activeSessionTasks
    .filter((t) => t.parentTaskId === null && t.status === 'voided')
    .map((t) => t.title);
  const memoryEpochAt = state.memory.memoryEpochAt ?? 0;
  const recentChatSummary =
    mode === 'cat_dispatch' || mode === 'next_task'
      ? []
      : state.chatMessages
          .filter((m) => memoryEpochAt === 0 || m.timestamp >= memoryEpochAt)
          .slice(-6)
          .map((m) => ({
            role: m.role,
            text: m.text.slice(0, 240),
          }));

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const deviceHint: 'ios' | 'android' | 'desktop' = /iPhone|iPad|iPod/i.test(ua)
    ? 'ios'
    : /Android/i.test(ua)
      ? 'android'
      : 'desktop';
  const osPermission = getCurrentNotificationPermission();
  const inAppEnabled = Boolean(
    state.settings.silentStandbyPingEnabled || state.settings.breakEndNudgeEnabled
  );

  const systemPrompt = buildMasterSystemPrompt(
    {
      compactedMemory: state.memory,
      coreGoals: state.coreGoals,
      activeProjects: state.activeProjects,
      archiveBacklogCandidates: backlogCandidates,
      parkedCritical,
      threeStrikeStatus: strikes
        .filter((s) => s.consecutiveDrops >= 3)
        .sort((a, b) => b.lastUpdatedAt - a.lastUpdatedAt)
        .slice(0, 15),
      minimalistTrapSuspects: negotiates
        .filter((n) => n.consecutiveOpenOnlyDays >= 3)
        .sort((a, b) => b.lastUpdatedAt - a.lastUpdatedAt)
        .slice(0, 15),
      stagnantProjects20d,
      recentSessions: [...recentLogsDesc].reverse(),
      todayDoneTitles,
      todayVoidedTitles,
      recentChatSummary,
      recentSystemEvents: (state.silentSystemEvents ?? []).slice(-12),
      sessionStartedAt: state.currentSession?.startedAt ?? null,
      hoursSinceLastEmergencyFreeze: hoursSinceFreeze,
      customStyleOverride: state.settings.customStyleOverride,
      uiLanguage: state.settings.uiLanguage,
      batteryPercent,
      latestUserText: latestUserText ?? null,
      offlineSyncDelta: unsyncedGhost.map((g) => g.payloadJson),
      reminders: state.reminders,
      notificationStatus: { inAppEnabled, osPermission, deviceHint },
    },
    mode
  );

  return {
    systemPrompt,
    ghostIds: unsyncedGhost.map((g) => g.id),
  };
}

async function queueGhostSyncEvent(payload: Record<string, unknown>) {
  await db.ghostSyncEvents.put({
    id: createId(),
    timestamp: Date.now(),
    payloadJson: JSON.stringify(payload),
    synced: false,
  });
}

async function acknowledgeGhostSyncEvents(ids: string[]) {
  if (ids.length === 0) return;
  for (const id of ids) {
    await db.ghostSyncEvents.update(id, { synced: true });
  }
  await pruneOldSyncedGhostEvents();
}

function syncPomodoroEndNotification(
  state: Pick<
    VoidCatStore,
    | 'settings'
    | 'timerSessions'
    | 'activeTimerId'
    | 'activeSessionId'
    | 'pomodoroCycleBaselineMs'
    | 'pomodoroExtraMinutes'
    | 'getActiveTask'
  >,
  nowMs: number
): void {
  if (state.settings.timerMode !== 'pomodoro' || !state.settings.breakEndNudgeEnabled) {
    platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
    return;
  }
  const activeTask = state.getActiveTask();
  const totalElapsedMs = calcTaskAccumulatedWorkMs({
    taskId: activeTask?.id ?? null,
    sessionId: activeTask?.sessionId ?? state.activeSessionId,
    timerSessions: state.timerSessions,
    activeTimerId: state.activeTimerId,
    nowMs,
  });
  const safeBaselineMs = resolveSafePomodoroBaselineMs(
    totalElapsedMs,
    state.pomodoroCycleBaselineMs
  );
  const cycleElapsedMs = Math.max(0, totalElapsedMs - safeBaselineMs);
  const totalWorkMins =
    (state.settings.pomodoroConfig.workMinutes || 25) + (state.pomodoroExtraMinutes ?? 0);
  const totalTargetMs = totalWorkMins * 60_000;
  const remMs = totalTargetMs - cycleElapsedMs;
  if (remMs <= 1000) {
    platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
    return;
  }
  void platformBridge.scheduleTimedNotification?.(
    'voidcat-pomodoro-end',
    nowMs + remMs,
    'VoidCat',
    buildDynamicNotificationBody({
      kind: 'work_block_ended',
      lang: state.settings.uiLanguage,
      taskTitle: activeTask?.title,
      minutes: totalWorkMins,
    })
  );
}

export const useVoidCatStore = create<VoidCatStore>()(
  persist(
    (set, get) => ({
      currentStation: 'screen_zero',
      tourActive: false,
      activeSessionId: null,
      tutorialReturnStation: null,
      lastActiveInteractionAt: Date.now(),
      urgeStartedAt: null,
      urgeDurationMs: URGE_WAVE_MS,
      urgeTitle: null,
      urgeReplacement: null,
      urgeDialogue: null,
      urgeTimerRunning: false,
      undoStack: [],
      activeTabLockId: TAB_ID,
      bootDumpDraft: '',
      batteryDraft: 50,
      pomodoroCompletedCycles: 0,
      pomodoroExtraMinutes: 0,
      pomodoroCycleBaselineMs: 0,
      effectiveDayCutoffHour: 4,

      hydrated: false,
      settings: createDefaultSettings(),
      memory: createDefaultCompactedMemory(),
      coreGoals: [],
      activeProjects: [],
      archiveBacklog: [],
      tasks: [],
      timerSessions: [],
      reminders: [],
      constellationPoints: [],
      currentSession: null,
      lastClosedSession: null,

      catEyeState: 'ready',
      isAiBusy: false,
      isOfflineDumbMode: false,
      lastAiErrorKind: null,
      lastAiErrorMessage: null,
      lastDialogue: null,
      lastDialogueTaskId: null,
      lastAutoRolloverNotice: null,
      chatMessages: [],
      silentSystemEvents: [],
      settingsOpen: false,
      settingsInitialTab: 'ai',
      settingsFocusTarget: null,
      privacyModalOpen: false,
      catPopupOpen: false,
      catPopupInitialTool: null,
      skyOverlayOpen: false,
      catchUpToFreshBoot: false,
      undoToastVisible: false,
      undoToastMessage: null,
      redlineBlockedBanner: false,
      redlineBlockedTaskId: null,
      freezeWakeCheckBanner: false,
      stagnantProjectReview: null,
      midDayDumpCount: 0,
      consecutiveTasksSinceBreak: 0,
      consecutiveQuickSwipesNoTimer: 0,
      recentNextTaskSuggestions: [],
      tutorialMode: 'ai',
      skippedLongBreakAt: null,
      pendingTimerCheck: null,
      pendingRestOffer: null,
      pendingMutations: [],
      pendingStyleProposal: null,
      pendingDeferralOffer: null,
      pendingEscapeCheck: null,
      activeTimerId: null,
      activeRestTimerId: null,
      autopsyState: null,
      dumbModeDrafts: [],
      dumbModeSourceDump: '',
      shutdownReturnStation: null,
      shutdownIsEmptyWake: false,
      bootDumpReturnStation: null,

      hydrate: async () => {
        const { settings, memory } = await initializeLocalDatabase();
        const [
          coreGoals,
          activeProjects,
          archiveBacklog,
          rawTasks,
          timerSessions,
          dailySessions,
          constellationPoints,
          hydratedReminders,
        ] = await Promise.all([
          db.coreGoals.toArray(),
          db.activeProjects.toArray(),
          db.archiveBacklog.toArray(),
          db.tasks.toArray(),
          db.timerSessions.toArray(),
          db.dailySessions.orderBy('startedAt').toArray(),
          db.constellationPoints.orderBy('timestamp').toArray(),
          db.reminders.orderBy('triggerAtMs').toArray(),
        ]);

        // Heal any stale legacy hardcoded English QA-seeded dummy tasks left over from earlier versions
        const legacyQaDummyKeys = new Set([
          'finish core system verification pass',
          'review secondary backlog notes',
        ]);
        const staleQaDummyIds = rawTasks
          .filter((t) => legacyQaDummyKeys.has(t.normalizedKey))
          .map((t) => t.id);
        if (staleQaDummyIds.length > 0) {
          await db.tasks.bulkDelete(staleQaDummyIds);
        }
        const tasks =
          staleQaDummyIds.length > 0
            ? rawTasks.filter((t) => !legacyQaDummyKeys.has(t.normalizedKey))
            : rawTasks;

        const latestSession = dailySessions.length ? dailySessions[dailySessions.length - 1] : null;
        const openSession =
          latestSession && !latestSession.wasClosedCleanly ? latestSession : null;
        const lastClosedSession =
          [...dailySessions].reverse().find((s) => s.wasClosedCleanly) ?? null;

        const now = Date.now();
        let hydratedTimers = timerSessions;

        // Scope running timers strictly to the open session and auto-close any leaked/orphaned rest rows
        const openRestRows = hydratedTimers.filter(
          (ts) =>
            ts.restStartedAt !== null && ts.restEndedAt === null && ts.restAgreedMinutes !== null
        );
        const validSessionRests = openSession
          ? openRestRows.filter((ts) => ts.sessionId === openSession.id)
          : [];
        const runningRest =
          validSessionRests.length > 0
            ? validSessionRests[validSessionRests.length - 1]
            : undefined;
        const orphanedRests = openRestRows.filter((ts) => ts.id !== runningRest?.id);
        if (orphanedRests.length > 0) {
          const orphanIds = new Set(orphanedRests.map((r) => r.id));
          const closedOrphans: TimerSession[] = [];
          hydratedTimers = hydratedTimers.map((ts) => {
            if (!orphanIds.has(ts.id)) return ts;
            const closed: TimerSession = { ...ts, restEndedAt: now };
            closedOrphans.push(closed);
            return closed;
          });
          await db.timerSessions.bulkPut(closedOrphans);
        }

        // Close any orphaned running work timers pointing to non-active/deleted tasks
        const activeTaskIds = new Set(
          tasks
            .filter((t) => openSession && t.sessionId === openSession.id && t.status === 'active')
            .map((t) => t.id)
        );
        const orphanWorkTimers = hydratedTimers.filter(
          (ts) =>
            ts.workStartedAt !== null &&
            ts.workStoppedAt === null &&
            (!openSession || ts.sessionId !== openSession.id || !activeTaskIds.has(ts.taskId))
        );
        if (orphanWorkTimers.length > 0) {
          const orphanWorkIds = new Set(orphanWorkTimers.map((ts) => ts.id));
          const closedWorkOrphans: TimerSession[] = [];
          hydratedTimers = hydratedTimers.map((ts) => {
            if (!orphanWorkIds.has(ts.id)) return ts;
            const closed: TimerSession = { ...ts, pausedAt: null, workStoppedAt: now };
            closedWorkOrphans.push(closed);
            return closed;
          });
          await db.timerSessions.bulkPut(closedWorkOrphans);
        }

        const runningTimer = openSession
          ? hydratedTimers.find(
              (ts) =>
                ts.sessionId === openSession.id &&
                ts.workStartedAt !== null &&
                ts.workStoppedAt === null &&
                activeTaskIds.has(ts.taskId)
            )
          : undefined;

        let effectiveTasks = tasks;
        let effectivePoints = constellationPoints;
        let effectiveOpenSession = openSession;
        let effectiveLastClosed = lastClosedSession;
        let effectiveRunningTimer = runningTimer;
        let effectiveRunningRest = runningRest;

        const adaptiveCutoffHour = computeAdaptiveDayCutoffHour(
          dailySessions.filter((s) => s.wasClosedCleanly),
          settings.dayCutoffHour
        );
        let autoRolloverNoticeFromHydrate: string | null = null;
        if (
          effectiveOpenSession &&
          !effectiveRunningRest &&
          shouldAutoRolloverSession({
            sessionStartedAt: effectiveOpenSession.startedAt,
            hasRunningWorkTimer: Boolean(effectiveRunningTimer),
            nowMs: now,
            cutoffHour: adaptiveCutoffHour,
            lastActiveInteractionAt: get().lastActiveInteractionAt,
          })
        ) {
          const rolled = await rolloverStaleSessionRecord({
            openSession: effectiveOpenSession,
            tasks: effectiveTasks,
            timerSessions: hydratedTimers,
            constellationPoints: effectivePoints,
            lang: settings.uiLanguage,
            cutoffHour: adaptiveCutoffHour,
            now,
          });
          effectiveTasks = rolled.tasks;
          effectivePoints = rolled.constellationPoints;
          hydratedTimers = rolled.timerSessions;
          effectiveLastClosed = rolled.closedSession;
          autoRolloverNoticeFromHydrate = rolled.autoRolloverNotice;
          effectiveOpenSession = null;
          effectiveRunningTimer = undefined;
          effectiveRunningRest = undefined;
          void stopForegroundTimer();
        }

        const state = get();
        let nextStation: AppStation = state.currentStation;

        // Check ?autostart=1 query param for instant testable entry into ZenTunnel
        const params =
          typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
        if (params?.get('autostart') === '1' && !settings.onboardingCompleted) {
          const updatedSettings: AppSettings = { ...settings, onboardingCompleted: true };
          await db.settings.put(updatedSettings);
          const sessionId = createId();
          const newSession: DailySession = {
            id: sessionId,
            startedAt: now,
            endedAt: null,
            batteryStart: 60,
            batteryRecalibratedPostLeisure: null,
            brainDumpRaw: '',
            wasZeroDay: false,
            wasEmergencyFrozen: false,
            emergencyFreezeReason: null,
            wasClosedCleanly: false,
            pauseMode: null,
            urgesCaughtCount: 0,
            urgesExitedEarlyCount: 0,
            endedIntoHibernationAt: null,
          };
          const seedTitle = translate(updatedSettings.uiLanguage, 'store.seedTaskTitle');
          const seedTask: TaskItem = {
            id: createId(),
            sessionId,
            parentTaskId: null,
            chunkOrder: null,
            title: seedTitle,
            normalizedKey: normalizeTaskKey(seedTitle),
            priority: 'NORMAL',
            category: 'growth_skill',
            status: 'active',
            estimatedMinutes: 15,
            actualDeepWorkMinutes: 0,
            startedAt: null,
            shownOnScreenAt: now,
            completedAt: null,
            isSuspectFakeSwipe: false,
            isExtrovertTask: false,
            copyablePayload: null,
            projectId: null,
            deferralUntil: null,
            createdAt: now,
          };
          await db.dailySessions.put(newSession);
          await db.tasks.put(seedTask);
          set({
            hydrated: true,
            settings: updatedSettings,
            memory,
            coreGoals,
            activeProjects,
            archiveBacklog,
            tasks: [...tasks, seedTask],
            timerSessions,
            constellationPoints,
            currentSession: newSession,
            activeSessionId: sessionId,
            lastClosedSession,
            currentStation: 'zen_tunnel',
            lastActiveInteractionAt: now,
          });
          return;
        }

        const { urgeExpired } = resolveExpiredRuntimeTransientState({
          urgeStartedAt: state.urgeStartedAt,
          urgeDurationMs: state.urgeDurationMs,
          lastActiveInteractionAt: state.lastActiveInteractionAt,
          urgeTimerRunning: state.urgeTimerRunning,
          nowMs: now,
        });
        const effectiveUrgeStartedAt = urgeExpired ? null : state.urgeStartedAt;

        if (settings.privacyLockEnabled && settings.passcodeHash) {
          nextStation = 'privacy_lock';
        } else if (!settings.onboardingCompleted) {
          nextStation =
            state.currentStation === 'interactive_tutorial'
              ? 'interactive_tutorial'
              : 'screen_zero';
        } else if (effectiveUrgeStartedAt !== null && !urgeExpired) {
          nextStation = 'urge_surfing';
        } else if (effectiveRunningRest) {
          const { isOvertime } = calcRestRemainingAndOvertime(
            effectiveRunningRest.restStartedAt,
            effectiveRunningRest.restAgreedMinutes
          );
          nextStation = isOvertime ? 'rest_overtime' : 'rest_active';
        } else if (effectiveOpenSession && (state.currentStation === 'socratic_autopsy' || state.currentStation === 'catch_up_autopsy') && state.autopsyState) {
          nextStation = state.currentStation;
        } else if (effectiveOpenSession) {
          const activeOrQueued = effectiveTasks.filter(
            (t) =>
              t.sessionId === effectiveOpenSession.id &&
              (t.status === 'active' || t.status === 'hidden_queue' || t.status === 'deferred')
          );
          if (activeOrQueued.length === 0 && state.currentStation === 'hibernation') {
            nextStation = 'hibernation';
          } else if (activeOrQueued.length === 0 && state.currentStation === 'boot_dump') {
            nextStation = 'boot_dump';
          } else if (activeOrQueued.length === 0 && state.currentStation === 'boot_battery') {
            nextStation = 'boot_battery';
          } else if (activeOrQueued.length === 0 && state.currentStation === 'dumb_mode') {
            nextStation = 'dumb_mode';
          } else if (activeOrQueued.length === 0) {
            nextStation = 'queue_clear';
          } else if (effectiveOpenSession.postLeisureIntent) {
            nextStation = 're_entry_recalibration';
          } else {
            const dest = resolveReturnGateDestination({
              lastActiveInteractionAt: state.lastActiveInteractionAt,
              hasRunningTimer: Boolean(effectiveRunningTimer),
            });
            nextStation = dest === 'zen_tunnel' ? 'zen_tunnel' : 'return_gate';
          }
        } else {
          nextStation = 'hibernation';
        }

        // Long-term retention pruning: keeps IndexedDB lean over months/years while strictly preserving My Sky stars & active session
        const { prunedTimerIds } = await pruneLongTermDatabaseRecords(
          effectiveOpenSession?.id ?? null,
          now
        );
        if (prunedTimerIds.length > 0) {
          const prunedSet = new Set(prunedTimerIds);
          hydratedTimers = hydratedTimers.filter((ts) => !prunedSet.has(ts.id));
        }

        // Auto-clean expired dated memory reminders (preserving [KEEP] and user manualMemoryLines)
        let hydratedMemory = memory;
        const todayIso = buildSystemTemporalGrounding(now, settings.uiLanguage).gregorian_iso;
        const prunedReminders = pruneExpiredMemoryReminders(
          memory.coreMemoryText,
          memory.manualMemoryLines,
          todayIso
        );
        if (prunedReminders.removedCount > 0) {
          hydratedMemory = { ...memory, coreMemoryText: prunedReminders.prunedText };
          await db.compactedMemory.put(hydratedMemory);
        }

        // Long-term tag hygiene: self-heal any legacy raw [REMIND:...]/[KEEP] tags leaked into stars or chat history
        const sanitizedStars: ConstellationPoint[] = [];
        const starsToPersist: ConstellationPoint[] = [];
        for (const pt of effectivePoints) {
          if (pt.echoLine) {
            const cleanEcho = stripInternalMemoryTags(stripEmojis(pt.echoLine));
            if (cleanEcho !== pt.echoLine) {
              const fixed = { ...pt, echoLine: cleanEcho || null };
              sanitizedStars.push(fixed);
              starsToPersist.push(fixed);
              continue;
            }
          }
          sanitizedStars.push(pt);
        }
        if (starsToPersist.length > 0) {
          await db.constellationPoints.bulkPut(starsToPersist);
        }
        const cleanedChatHistory = (state.chatMessages ?? [])
          .map((m) =>
            m.role === 'void'
              ? { ...m, text: stripInternalMemoryTags(stripEmojis(m.text)), animate: false }
              : m
          )
          .filter((m) => typeof m.text === 'string' && m.text.trim().length > 0);

        const stagnant = findStagnantProjects20d(activeProjects);

        set({
          hydrated: true,
          isAiBusy: false,
          settings,
          memory: hydratedMemory,
          coreGoals,
          activeProjects,
          archiveBacklog,
          tasks: effectiveTasks,
          timerSessions: hydratedTimers,
          reminders: hydratedReminders,
          constellationPoints: sanitizedStars,
          chatMessages: autoRolloverNoticeFromHydrate ? [] : cleanedChatHistory,
          currentSession: effectiveOpenSession,
          activeSessionId: effectiveOpenSession?.id ?? null,
          lastClosedSession: effectiveLastClosed,
          ...(autoRolloverNoticeFromHydrate ? { lastAutoRolloverNotice: autoRolloverNoticeFromHydrate } : {}),
          effectiveDayCutoffHour: adaptiveCutoffHour,
          activeTimerId: effectiveRunningTimer?.id ?? null,
          activeRestTimerId: effectiveRunningRest?.id ?? null,
          urgeStartedAt: effectiveUrgeStartedAt,
          urgeTimerRunning: urgeExpired ? false : Boolean(effectiveUrgeStartedAt !== null),
          ...(urgeExpired
            ? { urgeTitle: null, urgeReplacement: null, urgeDialogue: null }
            : {}),
          ...(nextStation === 'return_gate' ? { catPopupOpen: false } : {}),
          currentStation: nextStation,
          stagnantProjectReview: stagnant[0] ?? null,
          catEyeState:
            nextStation === 'hibernation'
              ? 'hibernation'
              : state.isOfflineDumbMode
                ? 'offline'
                : 'ready',
        });

        // Register minimal notification Service Worker for reliable Android/PWA local notifications
        void registerNotificationServiceWorker();

        // Sync already-downloaded offline voice pack metadata (e.g. if settings were reset while pack remains cached)
        void getTinyAsrCacheStatus()
          .then(async (st) => {
            if (!st.supported || !st.runtimeReady || st.installedModels.length === 0) return;
            const cur = get().settings;
            const curValid = Boolean(
              cur.localSttModelPack && st.installedModels.includes(cur.localSttModelPack)
            );
            const targetPack = curValid ? cur.localSttModelPack! : st.installedModels[0];
            if (cur.localSttModelPack !== targetPack || !cur.localSttDownloaded) {
              const patched: AppSettings = {
                ...cur,
                sttEngine: 'decoupled_tinyasr_silero_vad',
                localSttModelPack: targetPack,
                localSttDownloaded: true,
              };
              await db.settings.put(patched);
              set({ settings: patched });
            }
          })
          .catch(() => undefined);

        resumePersistedStandbyPing();
        if (!settings.silentStandbyPingEnabled) {
          cancelStandbyPing();
        }

        if (!reminderListenerAttached) {
          reminderListenerAttached = true;
          subscribeReminderFired((firedId) => {
            void get().fireDueReminders(Date.now(), firedId);
          });
        }
        // Promote any scheduled/deferred tasks and auto-delete only fired reminders
        await get().checkDueScheduledTasks();
        await get().fireDueReminders(now);
        syncRemindersListToPlatform(get().reminders);
        if (settings.silentStandbyPingEnabled || settings.breakEndNudgeEnabled) {
          for (const dt of get().tasks) {
            if (
              dt.status === 'deferred' &&
              typeof dt.deferralUntil === 'number' &&
              dt.deferralUntil > now
            ) {
              const leadMs =
                dt.priority === 'CRITICAL' && dt.deferralUntil - now >= 60 * 60_000
                  ? 15 * 60_000
                  : 0;
              void platformBridge.scheduleTaskReminder?.(
                dt.id,
                Math.max(now + 5000, dt.deferralUntil - leadMs),
                'VoidCat',
                dt.title
              );
            }
          }
        }

        await platformBridge.syncWidgetState(
          nextStation === 'hibernation'
            ? 'hibernation'
            : effectiveRunningTimer || effectiveRunningRest
            ? 'active_timer'
            : 'idle_pending',
          { timerStartedAt: effectiveRunningTimer?.workStartedAt ?? effectiveRunningRest?.restStartedAt ?? null }
        );
        if (effectiveRunningTimer && !effectiveRunningTimer.pausedAt) {
          launchLiveForegroundTimerForState(get(), now);
        } else if (effectiveRunningRest) {
          launchLiveForegroundTimerForState(get(), now);
        } else {
          void stopForegroundTimer();
        }
      },

      resetRuntimeBeforeImport: () => {
        activeAiCallGen += 1;
        cancelActiveAiRequests();
        releaseCrossTabAiLock(TAB_ID);
        platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
        platformBridge.cancelTimedNotification?.('voidcat-break-end');
        void stopForegroundTimer();
        lastParkedCriticalBeforeAutopsy = [];
        set({
          activeSessionId: null,
          tutorialReturnStation: null,
          bootDumpReturnStation: null,
          shutdownReturnStation: null,
          shutdownIsEmptyWake: false,
          isAiBusy: false,
          urgeStartedAt: null,
          urgeTimerRunning: false,
          urgeDurationMs: URGE_WAVE_MS,
          urgeTitle: null,
          urgeReplacement: null,
          urgeDialogue: null,
          undoStack: [],
          bootDumpDraft: '',
          batteryDraft: 50,
          pomodoroCompletedCycles: 0,
          pomodoroExtraMinutes: 0,
          pomodoroCycleBaselineMs: 0,
          effectiveDayCutoffHour: 4,
          lastAutoRolloverNotice: null,
          stagnantProjectReview: null,
          midDayDumpCount: 0,
          consecutiveTasksSinceBreak: 0,
          recentNextTaskSuggestions: [],
          skippedLongBreakAt: null,
          chatMessages: [],
          silentSystemEvents: [],
          pendingTimerCheck: null,
          pendingRestOffer: null,
          pendingMutations: [],
          pendingStyleProposal: null,
          pendingDeferralOffer: null,
          pendingEscapeCheck: null,
          activeTimerId: null,
          activeRestTimerId: null,
          autopsyState: null,
          dumbModeDrafts: [],
          dumbModeSourceDump: '',
          redlineBlockedBanner: false,
          redlineBlockedTaskId: null,
          lastDialogue: null,
          lastDialogueTaskId: null,
          consecutiveQuickSwipesNoTimer: 0,
        });
      },

      touchInteraction: () => {
        set({ lastActiveInteractionAt: Date.now() });
      },

      switchToOfflineMode: () => {
        activeAiCallGen += 1;
        cancelActiveAiRequests();
        releaseCrossTabAiLock(TAB_ID);
        if (aiErrorToastTimeout) {
          clearTimeout(aiErrorToastTimeout);
          aiErrorToastTimeout = null;
        }
        const curStation = get().currentStation;
        const nextStation: AppStation =
          curStation === 'boot_dump' || curStation === 'boot_battery'
            ? 'dumb_mode'
            : curStation;
        set({
          isAiBusy: false,
          isOfflineDumbMode: true,
          currentStation: nextStation,
          catEyeState: 'offline',
          lastAiErrorKind: null,
          lastAiErrorMessage: null,
          lastActiveInteractionAt: Date.now(),
        });
        broadcastChange('offline_mode_switch');
      },

      switchToOnlineMode: () => {
        activeAiCallGen += 1;
        cancelActiveAiRequests();
        releaseCrossTabAiLock(TAB_ID);
        if (aiErrorToastTimeout) {
          clearTimeout(aiErrorToastTimeout);
          aiErrorToastTimeout = null;
        }
        const current = get();
        const hasActiveTask = current.tasks.some(
          (t) =>
            t.status === 'active' &&
            (!current.activeSessionId || t.sessionId === current.activeSessionId)
        );
        const recoveredStation = resolveDumbModeRecoveryStation({
          currentStation: current.currentStation,
          hasActiveTask,
          bootDumpDraft: current.bootDumpDraft,
          viaSettingsPing: true,
        });
        set({
          isAiBusy: false,
          isOfflineDumbMode: false,
          lastAiErrorKind: null,
          lastAiErrorMessage: null,
          currentStation: recoveredStation,
          catEyeState: recoveredStation === 'hibernation' ? 'hibernation' : 'ready',
          lastActiveInteractionAt: Date.now(),
        });
        broadcastChange('online_mode_switch');
      },

      cancelActiveAiOperation: () => {
        activeAiCallGen += 1;
        cancelActiveAiRequests();
        releaseCrossTabAiLock(TAB_ID);
        const st = get();
        let nextStation: AppStation = st.currentStation;
        if (
          (st.currentStation === 'socratic_autopsy' ||
            st.currentStation === 'catch_up_autopsy') &&
          !st.autopsyState
        ) {
          nextStation = st.getActiveTask()
            ? 'zen_tunnel'
            : st.currentSession
              ? 'queue_clear'
              : 'return_gate';
        }
        set({
          isAiBusy: false,
          currentStation: nextStation,
          catEyeState: st.isOfflineDumbMode ? 'offline' : 'ready',
        });
      },

      reconnectAI: async (opts) => {
        const state = get();
        if (state.isAiBusy) return !state.isOfflineDumbMode;
        const myGen = ++activeAiCallGen;
        const myCancelEpoch = getAiCancelEpoch();
        set({
          isAiBusy: true,
          catEyeState: 'thinking',
          lastAiErrorMessage: null,
        });
        try {
          const res = await pingAIProvider(state.settings);
          if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch() || res.errorKind === 'cancelled') {
            return !get().isOfflineDumbMode;
          }
          if (res.ok) {
            if (aiErrorToastTimeout) {
              clearTimeout(aiErrorToastTimeout);
              aiErrorToastTimeout = null;
            }
            const current = get();
            const hasActiveTask = current.tasks.some(
              (t) =>
                t.status === 'active' &&
                (!current.activeSessionId || t.sessionId === current.activeSessionId)
            );
            const recoveredStation = resolveDumbModeRecoveryStation({
              currentStation: current.currentStation,
              hasActiveTask,
              bootDumpDraft: current.bootDumpDraft,
              viaSettingsPing: Boolean(opts?.viaSettings),
            });
            set({
              isAiBusy: false,
              isOfflineDumbMode: false,
              lastAiErrorKind: null,
              lastAiErrorMessage: null,
              currentStation: recoveredStation,
              catEyeState:
                recoveredStation === 'hibernation' ? 'hibernation' : 'ready',
            });
            return true;
          }
          const errKind: AIErrorKind = res.errorKind ?? 'network_timeout';
          const localizedErr = getLocalizedErrorMessage(state.settings.uiLanguage, errKind);
          if (!opts?.viaSettings) {
            scheduleAiErrorAutoClear(() => set({ lastAiErrorMessage: null }));
          }
          set({
            isAiBusy: false,
            isOfflineDumbMode: true,
            lastAiErrorKind: errKind,
            lastAiErrorMessage: opts?.viaSettings ? null : localizedErr,
            catEyeState: 'offline',
          });
          return false;
        } catch {
          if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch()) {
            return !get().isOfflineDumbMode;
          }
          const localizedErr = getLocalizedErrorMessage(
            state.settings.uiLanguage,
            'network_timeout'
          );
          if (!opts?.viaSettings) {
            scheduleAiErrorAutoClear(() => set({ lastAiErrorMessage: null }));
          }
          set({
            isAiBusy: false,
            isOfflineDumbMode: true,
            lastAiErrorKind: 'network_timeout',
            lastAiErrorMessage: opts?.viaSettings ? null : localizedErr,
            catEyeState: 'offline',
          });
          return false;
        } finally {
          if (myGen === activeAiCallGen && get().isAiBusy) {
            set({ isAiBusy: false });
          }
        }
      },

      clearLastAiError: () => {
        if (aiErrorToastTimeout) {
          clearTimeout(aiErrorToastTimeout);
          aiErrorToastTimeout = null;
        }
        set({ lastAiErrorMessage: null });
      },

      setSettingsOpen: (open) =>
        set((state) => ({
          settingsOpen: open,
          ...(open ? {} : { settingsFocusTarget: null }),
          settingsInitialTab: open ? state.settingsInitialTab : 'ai',
        })),
      openSettingsAt: (tab, focusTarget = null) =>
        set({
          settingsOpen: true,
          settingsInitialTab: tab,
          settingsFocusTarget: focusTarget,
          catPopupOpen: false,
        }),
      clearSettingsFocusTarget: () => set({ settingsFocusTarget: null }),
      setPrivacyModalOpen: (open) => set({ privacyModalOpen: open }),
      setCatPopupOpen: (open) =>
        set((state) => ({
          catPopupOpen: open,
          ...(open
            ? {
                redlineBlockedBanner: false,
                redlineBlockedTaskId: null,
              }
            : {
                catPopupInitialTool: null,
                // Freeze typewriter animation on previously seen messages so reopening never re-types old text
                chatMessages: state.chatMessages.map((m) =>
                  m.animate ? { ...m, animate: false } : m
                ),
              }),
        })),
      openCatPopupTo: (tool) =>
        set({
          catPopupOpen: true,
          catPopupInitialTool: tool,
          redlineBlockedBanner: false,
          redlineBlockedTaskId: null,
        }),
      setSkyOverlayOpen: (open) =>
        set((state) => ({
          skyOverlayOpen: open,
          ...(open ? { catPopupOpen: false } : {}),
          ...(open && state.catPopupOpen ? { catPopupInitialTool: null } : {}),
        })),
      dismissUndoToast: () => set({ undoToastVisible: false }),
      dismissRedlineBanner: () =>
        set({ redlineBlockedBanner: false, redlineBlockedTaskId: null }),

      updateSettings: async (patch) => {
        const current = get().settings;
        const next = { ...current, ...patch, id: 'singleton' as const };
        const aiConfigChanged =
          patch.aiAdapter !== undefined ||
          patch.baseUrl !== undefined ||
          patch.apiKey !== undefined ||
          patch.customModelId !== undefined;
        if (aiConfigChanged && !shouldUseDemoMode(next)) {
          clearDemoQuotaState();
        }
        set({
          settings: next,
          ...(aiConfigChanged
            ? {
                lastAiErrorKind: null,
                lastAiErrorMessage: null,
              }
            : {}),
        });
        await db.settings.put(next);
        if (
          patch.silentStandbyPingEnabled !== undefined ||
          patch.standbyPingHours !== undefined ||
          patch.standbyPingMinutes !== undefined
        ) {
          if (next.silentStandbyPingEnabled) {
            const { hours, minutes, delayMs } = calcStandbyDelayMs(next);
            await platformBridge.scheduleStandbyPing(
              Date.now() + delayMs,
              buildDynamicNotificationBody({
                kind: 'standby_ping',
                lang: next.uiLanguage,
                taskTitle: get().getActiveTask()?.title,
                hours,
                minutes,
                remainingCount: get().tasks.filter(
                  (t) =>
                    t.status === 'active' ||
                    t.status === 'hidden_queue' ||
                    t.status === 'parked_for_tomorrow'
                ).length,
              })
            );
          } else {
            cancelStandbyPing();
          }
        }
        if (patch.breakEndNudgeEnabled === false) {
          platformBridge.cancelTimedNotification?.('voidcat-break-end');
          platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
        } else if (patch.breakEndNudgeEnabled === true) {
          const curState = get();
          const nowMs = Date.now();
          if (curState.activeTimerId) {
            syncPomodoroEndNotification(curState, nowMs);
          }
          if (curState.activeRestTimerId) {
            const activeRest = curState.timerSessions.find(
              (ts) => ts.id === curState.activeRestTimerId
            );
            const restMinutes = activeRest?.restAgreedMinutes ?? 0;
            if (activeRest?.restStartedAt && restMinutes > 0) {
              const restEndMs = activeRest.restStartedAt + restMinutes * 60_000;
              if (restEndMs > nowMs) {
                void platformBridge.scheduleTimedNotification?.(
                  'voidcat-break-end',
                  restEndMs,
                  'VoidCat',
                  buildDynamicNotificationBody({
                    kind: 'break_ended',
                    lang: next.uiLanguage,
                    taskTitle: curState.getActiveTask()?.title,
                    minutes: restMinutes,
                  })
                );
              }
            }
          }
        }
        broadcastChange('settings');
      },

      unlockPrivacyLock: async () => {
        const state = get();
        const { settings, currentSession, tasks, activeTimerId, activeRestTimerId, timerSessions } =
          state;
        const now = Date.now();
        if (!settings.onboardingCompleted) {
          set({ currentStation: 'screen_zero' });
          return;
        }
        const { urgeExpired } = resolveExpiredRuntimeTransientState({
          urgeStartedAt: state.urgeStartedAt,
          urgeDurationMs: state.urgeDurationMs,
          lastActiveInteractionAt: state.lastActiveInteractionAt,
          urgeTimerRunning: state.urgeTimerRunning,
          nowMs: now,
        });
        if (state.urgeStartedAt && !urgeExpired) {
          set({ currentStation: 'urge_surfing', lastActiveInteractionAt: now });
          return;
        }
        if (urgeExpired) {
          set({
            urgeStartedAt: null,
            urgeTimerRunning: false,
            urgeTitle: null,
            urgeReplacement: null,
            urgeDialogue: null,
          });
        }
        if (activeRestTimerId) {
          const rt = timerSessions.find((t) => t.id === activeRestTimerId);
          if (rt && rt.restStartedAt && !rt.restEndedAt && currentSession && !currentSession.wasClosedCleanly) {
            const { isOvertime } = calcRestRemainingAndOvertime(
              rt.restStartedAt,
              rt.restAgreedMinutes ?? null
            );
            set({
              currentStation: isOvertime ? 'rest_overtime' : 'rest_active',
              lastActiveInteractionAt: now,
            });
            return;
          }
          set({ activeRestTimerId: null });
        }
        if (currentSession && !currentSession.wasClosedCleanly) {
          const sessionTasks = tasks.filter((t) => t.sessionId === currentSession.id);
          const hasOpenTasks = sessionTasks.some(
            (t) => t.status === 'active' || t.status === 'hidden_queue' || t.status === 'deferred'
          );
          if (!hasOpenTasks) {
            const hadAnyTasks = sessionTasks.length > 0;
            const prevStation = state.currentStation;
            const restored =
              prevStation === 'boot_dump' ||
              prevStation === 'boot_battery' ||
              prevStation === 'dumb_mode' ||
              prevStation === 'hibernation' ||
              prevStation === 'queue_clear'
                ? prevStation
                : hadAnyTasks
                ? 'queue_clear'
                : 'boot_dump';
            set({
              currentStation: restored,
              lastActiveInteractionAt: now,
            });
            return;
          }
          if (currentSession.postLeisureIntent) {
            set({ currentStation: 're_entry_recalibration', lastActiveInteractionAt: now });
            return;
          }
          const gate = resolveReturnGateDestination({
            lastActiveInteractionAt: state.lastActiveInteractionAt,
            hasRunningTimer: Boolean(activeTimerId),
          });
          set({
            currentStation: gate === 'zen_tunnel' ? 'zen_tunnel' : 'return_gate',
            ...(gate !== 'zen_tunnel' ? { catPopupOpen: false } : {}),
            lastActiveInteractionAt: now,
          });
          return;
        }
        set({ currentStation: 'hibernation', catEyeState: 'hibernation' });
      },

      completeScreenZero: async (mode) => {
        const current = get().settings;
        const updated: AppSettings = { ...current, onboardingCompleted: true };
        await db.settings.put(updated);
        preTourSnapshot = null;
        set({
          settings: updated,
          tourActive: true,
          tutorialMode: mode,
          isOfflineDumbMode: mode === 'offline',
          lastAiErrorKind: null,
          lastAiErrorMessage: null,
          catEyeState: mode === 'offline' ? 'offline' : 'ready',
          currentStation: mode === 'offline' ? 'dumb_mode' : 'screen_zero',
          tutorialReturnStation: null,
          currentSession: null,
          activeSessionId: null,
          dumbModeDrafts: [],
          chatMessages: [],
          lastDialogue: null,
          lastDialogueTaskId: null,
          urgeStartedAt: null,
          urgeTimerRunning: false,
          urgeTitle: null,
          urgeReplacement: null,
          urgeDialogue: null,
          catPopupOpen: false,
          settingsOpen: false,
          lastActiveInteractionAt: Date.now(),
        });
      },

      openTutorialFromSettings: () => {
        const s = get();
        preTourSnapshot = {
          currentStation: s.currentStation,
          settingsOpen: false,
          settingsInitialTab: s.settingsInitialTab,
          catPopupOpen: s.catPopupOpen,
          isOfflineDumbMode: s.isOfflineDumbMode,
          redlineBlockedBanner: s.redlineBlockedBanner,
          redlineBlockedTaskId: s.redlineBlockedTaskId,
          tasks: s.tasks,
          activeSessionId: s.activeSessionId,
          currentSession: s.currentSession,
          timerSessions: s.timerSessions,
          pendingTimerCheck: s.pendingTimerCheck,
          activeRestTimerId: s.activeRestTimerId,
          urgeStartedAt: s.urgeStartedAt,
          urgeTimerRunning: s.urgeTimerRunning,
          urgeDurationMs: s.urgeDurationMs,
          urgeTitle: s.urgeTitle,
          urgeReplacement: s.urgeReplacement,
          urgeDialogue: s.urgeDialogue,
        };
        const offline = s.isOfflineDumbMode;
        set({
          settingsOpen: false,
          catPopupOpen: false,
          tourActive: true,
          tutorialMode: offline ? 'offline' : 'ai',
          tutorialReturnStation: s.currentStation,
        });
      },

      setTourView: (patch) => {
        const s = get();
        if (!s.tourActive) return;
        const now = Date.now();
        const lang = s.settings.uiLanguage;
        const needTask =
          patch.currentStation === 'zen_tunnel' ||
          patch.currentStation === 'rest_prompt' ||
          patch.showTimerCheck ||
          patch.showRestActive ||
          patch.catPopupOpen ||
          patch.redlineBlockedBanner;

        const baseTasks = preTourSnapshot
          ? preTourSnapshot.tasks
          : s.tasks.filter((t) => t.id !== TOUR_TASK_ID);
        const baseTimers = preTourSnapshot
          ? preTourSnapshot.timerSessions
          : s.timerSessions.filter((t) => t.id !== TOUR_REST_ID);

        let nextTasks = baseTasks;
        let nextSessionId = preTourSnapshot ? preTourSnapshot.activeSessionId : s.activeSessionId;
        let nextSession = preTourSnapshot ? preTourSnapshot.currentSession : s.currentSession;

        if (needTask) {
          const priority = patch.taskPriority ?? 'NORMAL';
          const sampleTask = buildTourSampleTask(lang, priority);
          nextSession = buildTourSampleSession();
          nextSessionId = TOUR_SESSION_ID;
          nextTasks = [...baseTasks.filter((t) => t.id !== TOUR_TASK_ID), sampleTask];
        }

        let nextTimers = baseTimers;
        let nextActiveRestId: string | null = null;
        if (patch.showRestActive) {
          const restTimer: TimerSession = {
            id: TOUR_REST_ID,
            taskId: TOUR_TASK_ID,
            sessionId: TOUR_SESSION_ID,
            workStartedAt: null,
            workStoppedAt: null,
            verifiedDeepWorkMinutes: 0,
            userActivityReport: null,
            restAgreedMinutes: 5,
            restStartedAt: now - 15_000,
            restEndedAt: null,
            restOvertimeMinutes: 0,
            restOvertimeReason: null,
            hoardingAlertTriggeredAt: null,
          };
          nextTimers = [...baseTimers.filter((t) => t.id !== TOUR_REST_ID), restTimer];
          nextActiveRestId = TOUR_REST_ID;
        }

        set({
          ...(patch.currentStation !== undefined ? { currentStation: patch.currentStation } : {}),
          ...(patch.settingsOpen !== undefined ? { settingsOpen: patch.settingsOpen } : {}),
          ...(patch.settingsInitialTab !== undefined
            ? { settingsInitialTab: patch.settingsInitialTab }
            : {}),
          ...(patch.catPopupOpen !== undefined ? { catPopupOpen: patch.catPopupOpen } : {}),
          ...(patch.isOfflineDumbMode !== undefined
            ? { isOfflineDumbMode: patch.isOfflineDumbMode }
            : {}),
          redlineBlockedBanner: Boolean(patch.redlineBlockedBanner),
          redlineBlockedTaskId: patch.redlineBlockedBanner ? TOUR_TASK_ID : null,
          tasks: nextTasks,
          currentSession: nextSession,
          activeSessionId: nextSessionId,
          timerSessions: nextTimers,
          activeRestTimerId: nextActiveRestId,
          pendingTimerCheck: patch.showTimerCheck
            ? { timerSessionId: TOUR_REST_ID, elapsedMinutes: 20, isZombie: false }
            : null,
          ...(patch.showUrgeActive
            ? {
                urgeStartedAt: now,
                urgeTimerRunning: true,
                urgeDurationMs: URGE_WAVE_MS,
                urgeTitle: null,
                urgeReplacement: null,
                urgeDialogue: null,
              }
            : { urgeStartedAt: null, urgeTimerRunning: false }),
        });
      },

      finishTutorial: async () => {
        const snap = preTourSnapshot;
        const returnStation = get().tutorialReturnStation;
        const startOffline = get().tutorialMode === 'offline';
        preTourSnapshot = null;

        if (snap) {
          set({
            ...snap,
            tourActive: false,
            tutorialReturnStation: null,
            lastActiveInteractionAt: Date.now(),
          });
          return;
        }
        if (returnStation) {
          set({
            tourActive: false,
            currentStation: returnStation,
            tutorialReturnStation: null,
            settingsOpen: false,
            catPopupOpen: false,
            redlineBlockedBanner: false,
            pendingTimerCheck: null,
            activeRestTimerId: null,
            lastActiveInteractionAt: Date.now(),
          });
          return;
        }
        const sessionId = createId();
        const session: DailySession = {
          id: sessionId,
          startedAt: Date.now(),
          endedAt: null,
          batteryStart: 50,
          batteryRecalibratedPostLeisure: null,
          brainDumpRaw: '',
          wasZeroDay: false,
          wasEmergencyFrozen: false,
          emergencyFreezeReason: null,
          wasClosedCleanly: false,
          pauseMode: null,
          urgesCaughtCount: 0,
          urgesExitedEarlyCount: 0,
          endedIntoHibernationAt: null,
        };
        await db.dailySessions.put(session);
        set({
          tourActive: false,
          settingsOpen: false,
          catPopupOpen: false,
          redlineBlockedBanner: false,
          pendingTimerCheck: null,
          activeRestTimerId: null,
          urgeStartedAt: null,
          urgeTimerRunning: false,
          urgeDurationMs: URGE_WAVE_MS,
          urgeTitle: null,
          urgeReplacement: null,
          urgeDialogue: null,
          tasks: get().tasks.filter((t) => t.id !== TOUR_TASK_ID),
          timerSessions: get().timerSessions.filter((t) => t.id !== TOUR_REST_ID),
          currentSession: session,
          activeSessionId: sessionId,
          isOfflineDumbMode: startOffline,
          currentStation: startOffline ? 'dumb_mode' : 'boot_dump',
          bootDumpReturnStation: null,
          bootDumpDraft: '',
          batteryDraft: 50,
          ...(startOffline ? { lastAiErrorKind: null, lastAiErrorMessage: null } : {}),
          chatMessages: [],
          pomodoroCompletedCycles: 0,
          lastActiveInteractionAt: Date.now(),
        });
        await platformBridge.syncWidgetState('idle_pending');
      },

      wakeUp: async () => {
        const state = get();
        const now = Date.now();
        cancelStandbyPing();
        set({ lastAutoRolloverNotice: null });

        // Check both in-memory lastClosedSession and currentSession for temporary_nap
        const last = state.lastClosedSession ?? state.currentSession;
        const scopedTasks = last
          ? state.tasks.filter((t) => t.sessionId === last.id)
          : state.tasks;
        const openTasks = scopedTasks.filter(
          (t) => t.status === 'active' || t.status === 'hidden_queue' || t.status === 'deferred'
        );

        const wakeDecision = resolveWakeDestination({
          lastPauseMode: last?.pauseMode ?? null,
          hibernatedAt: last?.endedIntoHibernationAt ?? null,
          hasActiveOrQueuedTasks: openTasks.length > 0,
          nowMs: now,
        });

        if (wakeDecision.preservesBoard && last && !state.catchUpToFreshBoot) {
          const reopened: DailySession = {
            ...last,
            wasClosedCleanly: false,
            pauseMode: null,
            endedIntoHibernationAt: null,
          };
          await db.dailySessions.put(reopened);

          // Ensure there is an active task promoted if only hidden_queue/expired deferred tasks exist
          let nextAllTasks = state.tasks;
          if (openTasks.length > 0 && !openTasks.some((t) => t.status === 'active')) {
            const otherTasks = state.tasks.filter((t) => t.sessionId !== reopened.id);
            const { updatedTasks } = promoteNextActiveTask(
              scopedTasks,
              reopened.batteryStart ?? 50,
              now
            );
            await db.tasks.bulkPut(updatedTasks);
            nextAllTasks = [...otherTasks, ...updatedTasks];
          }

          set({
            currentSession: reopened,
            lastClosedSession: null,
            activeSessionId: reopened.id,
            tasks: nextAllTasks,
            currentStation: reopened.postLeisureIntent
              ? 're_entry_recalibration'
              : wakeDecision.destination,
            catchUpToFreshBoot: false,
            urgeStartedAt: null,
            urgeTimerRunning: false,
            urgeTitle: null,
            urgeReplacement: null,
            urgeDialogue: null,
            dumbModeDrafts: [],
            catEyeState: state.isOfflineDumbMode ? 'offline' : 'ready',
            lastActiveInteractionAt: now,
          });
          await platformBridge.syncWidgetState('idle_pending');
          broadcastChange('wake_nap');
          return;
        }

        // Fresh day cycle
        const sessionId = createId();
        const session: DailySession = {
          id: sessionId,
          startedAt: Date.now(),
          endedAt: null,
          batteryStart: 50,
          batteryRecalibratedPostLeisure: null,
          brainDumpRaw: '',
          wasZeroDay: false,
          wasEmergencyFrozen: false,
          emergencyFreezeReason: null,
          wasClosedCleanly: false,
          pauseMode: null,
          urgesCaughtCount: 0,
          urgesExitedEarlyCount: 0,
          endedIntoHibernationAt: null,
        };
        await db.dailySessions.put(session);

        // Promote any parked_for_tomorrow CRITICAL tasks into this new session's hidden_queue
        const parked = state.tasks.filter((t) => t.status === 'parked_for_tomorrow');
        const updatedTasks = state.tasks.map((t) =>
          t.status === 'parked_for_tomorrow'
            ? { ...t, sessionId, status: 'hidden_queue' as const, deferralUntil: null }
            : t
        );
        if (parked.length > 0) {
          await db.tasks.bulkPut(updatedTasks.filter((t) => t.sessionId === sessionId));
        }

        const freezeCheck = shouldTriggerEmergencyFreezeCheck(state.memory);
        const stagnant = findStagnantProjects20d(state.activeProjects);
        const wakeOffline = state.isOfflineDumbMode;

        set({
          currentSession: session,
          activeSessionId: sessionId,
          tasks: updatedTasks,
          currentStation: wakeOffline ? 'dumb_mode' : 'boot_dump',
          bootDumpReturnStation: null,
          ...(wakeOffline ? { lastAiErrorKind: null, lastAiErrorMessage: null } : {}),
          catchUpToFreshBoot: false,
          bootDumpDraft: '',
          batteryDraft: 50,
          dumbModeDrafts: [],
          chatMessages: [],
          lastDialogue: null,
          lastDialogueTaskId: null,
          urgeStartedAt: null,
          urgeTimerRunning: false,
          urgeTitle: null,
          urgeReplacement: null,
          urgeDialogue: null,
          pomodoroCompletedCycles: 0,
          midDayDumpCount: 0,
          skippedLongBreakAt: null,
          freezeWakeCheckBanner: freezeCheck,
          stagnantProjectReview: stagnant[0] ?? null,
          catEyeState: state.isOfflineDumbMode ? 'offline' : 'ready',
          lastActiveInteractionAt: Date.now(),
        });
        await platformBridge.syncWidgetState('idle_pending');
        broadcastChange('wake_fresh');
      },

      returnGateContinue: async () => {
        const state = get();
        const dest = resolveReturnGateDestination({
          lastActiveInteractionAt: state.lastActiveInteractionAt,
          hasRunningTimer: Boolean(state.activeTimerId),
        });
        set({
          urgeStartedAt: null,
          urgeTimerRunning: false,
          urgeTitle: null,
          urgeReplacement: null,
          urgeDialogue: null,
          catPopupOpen: false,
          currentStation:
            dest === 'return_gate_long' || state.currentSession?.postLeisureIntent
              ? 're_entry_recalibration'
              : 'zen_tunnel',
          lastActiveInteractionAt: Date.now(),
        });
      },

      returnGateEndPreviousDay: async () => {
        const state = get();
        if (state.isAiBusy) return;
        const lang = state.settings.uiLanguage;
        const session = state.currentSession;
        const sessionTasks = state.tasks.filter((t) => !session || t.sessionId === session.id);
        const { parked } = computeParkableCriticalTasks(sessionTasks);

        if (parked.length > 0) {
          const parkedIdSet = new Set(parked.map((p) => p.id));
          lastParkedCriticalBeforeAutopsy = sessionTasks
            .filter((t) => parkedIdSet.has(t.id))
            .map((t) => ({ ...t }));
          await db.tasks.bulkPut(parked);
          const parkedMap = new Map(parked.map((p) => [p.id, p]));
          set({ tasks: state.tasks.map((t) => parkedMap.get(t.id) ?? t) });
        } else {
          lastParkedCriticalBeforeAutopsy = [];
        }

        const telemetry = getActiveDailyTelemetry(session, sessionTasks, state.timerSessions);

        if (state.isOfflineDumbMode) {
          await queueGhostSyncEvent({ type: 'catch_up_offline', sessionId: session?.id, telemetry });
          set({
            currentStation: 'catch_up_autopsy',
            autopsyState: {
              mode: 'catch_up',
              stage: 'offline_ready',
              turnCount: 0,
              effortRecognition:
                telemetry.doneCount > 0
                  ? translate(lang, 'store.offlineCatchUpEffort', { count: telemetry.doneCount })
                  : null,
              dialogue: translate(lang, 'store.offlineCatchUpDialogue'),
              question: null,
              environmentalTweak: null,
              skyEchoLine: translate(lang, 'store.offlineCatchUpEcho'),
            },
          });
          return;
        }

        const prevStationBeforeCatchUp = state.currentStation;
        const myGen = ++activeAiCallGen;
        const myCancelEpoch = getAiCancelEpoch();
        set({ isAiBusy: true, catEyeState: 'thinking', currentStation: 'catch_up_autopsy' });
        try {
          const { systemPrompt, ghostIds } = await buildCurrentPromptContext(
            get(),
            session?.batteryStart ?? 50,
            'catch_up_autopsy'
          );
          if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch()) return;
          const res = await invokeVoidCatAI<CatchUpAutopsyResponse>({
            settings: state.settings,
            systemInstruction: systemPrompt,
            userPrompt: JSON.stringify({
              mode: 'catch_up_autopsy',
              live_local_clock: buildCompactLiveClockContext(Date.now(), lang),
              battery_percent: session?.batteryStart ?? 50,
              telemetry: toPromptSafeTelemetry(telemetry),
            }),
          });
          if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch() || res.errorKind === 'cancelled') {
            if (!get().autopsyState && get().currentStation === 'catch_up_autopsy') {
              set({ currentStation: prevStationBeforeCatchUp });
            }
            return;
          }

          if (res.ok && res.data) {
            await acknowledgeGhostSyncEvents(ghostIds);
            set({
              isAiBusy: false,
              catEyeState: 'ready',
              lastAiErrorKind: null,
              lastAiErrorMessage: null,
              autopsyState: {
                mode: 'catch_up',
                stage: res.data.single_question ? 'question' : 'tweak',
                turnCount: 1,
                effortRecognition: null,
                dialogue: sanitizeLeakedVoidTerms(stripEmojis(res.data.opening_mirror || ''), lang),
                question: res.data.single_question
                  ? sanitizeLeakedVoidTerms(stripEmojis(res.data.single_question), lang)
                  : null,
                environmentalTweak: null,
                skyEchoLine: res.data.sky_echo_line
                  ? sanitizeLeakedVoidTerms(stripEmojis(res.data.sky_echo_line), lang)
                  : null,
              },
            });
          } else {
            await queueGhostSyncEvent({ type: 'catch_up_offline', sessionId: session?.id, telemetry });
            const errKind = res.errorKind ?? 'network_timeout';
            scheduleAiErrorAutoClear(() => set({ lastAiErrorMessage: null }));
            set({
              isAiBusy: false,
              catEyeState: errKind === 'offline' ? 'offline' : 'ready',
              lastAiErrorKind: errKind,
              lastAiErrorMessage: getLocalizedErrorMessage(lang, errKind),
              autopsyState: {
                mode: 'catch_up',
                stage: 'offline_ready',
                turnCount: 0,
                effortRecognition:
                  telemetry.doneCount > 0
                    ? translate(lang, 'store.offlineCatchUpEffort', { count: telemetry.doneCount })
                    : null,
                dialogue: translate(lang, 'store.offlineCatchUpDialogue'),
                question: null,
                environmentalTweak: null,
                skyEchoLine: translate(lang, 'store.offlineCatchUpEcho'),
              },
            });
          }
        } finally {
          if (myGen === activeAiCallGen && get().isAiBusy) {
            set({ isAiBusy: false });
          }
        }
      },

      submitReEntryRecalibration: async (focusBattery) => {
        const state = get();
        const lang = state.settings.uiLanguage;
        const session = state.currentSession;
        const now = Date.now();
        if (session) {
          const updated: DailySession = {
            ...session,
            batteryRecalibratedPostLeisure: focusBattery,
            postLeisureIntent: false,
          };
          await db.dailySessions.put(updated);
          set({ currentSession: updated });
        }

        const active = get().getActiveTask();
        if (!state.isOfflineDumbMode && !get().isAiBusy) {
          const myGen = ++activeAiCallGen;
          const myCancelEpoch = getAiCancelEpoch();
          set({ isAiBusy: true, catEyeState: 'thinking' });
          try {
            const { systemPrompt, ghostIds } = await buildCurrentPromptContext(
              get(),
              focusBattery,
              're_entry_recalibration'
            );
            if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch()) return;
            const res = await invokeVoidCatAI<ReEntryRecalibrationResponse>({
              settings: state.settings,
              systemInstruction: systemPrompt,
              userPrompt: JSON.stringify({
                mode: 're_entry_recalibration',
                live_local_clock: buildCompactLiveClockContext(now, lang),
                focus_battery_percent: focusBattery,
                current_active_task: active?.title ?? null,
              }),
            });
            if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch() || res.errorKind === 'cancelled') {
              return;
            }
            set({ isAiBusy: false, catEyeState: res.ok ? 'ready' : 'offline' });

            if (res.ok && res.data?.bridge_micro_task?.title) {
              await acknowledgeGhostSyncEvents(ghostIds);
              const cleanBridgeTitle = stripEmojis(res.data.bridge_micro_task.title).trim();
              if (cleanBridgeTitle && !isMetaPlaceholderTaskTitle(cleanBridgeTitle)) {
                const bridgeKey = normalizeTaskKey(cleanBridgeTitle);
                const latestTasks = get().tasks;
                const existingBridge = latestTasks.find(
                  (t) =>
                    t.sessionId === (session?.id ?? t.sessionId) &&
                    (t.status === 'active' || t.status === 'hidden_queue') &&
                    t.normalizedKey === bridgeKey
                );
                let nextTasks: TaskItem[];
                if (existingBridge) {
                  nextTasks = latestTasks.map((t) =>
                    t.id === existingBridge.id
                      ? { ...t, status: 'active' as const, shownOnScreenAt: now }
                      : t.status === 'active'
                        ? { ...t, status: 'hidden_queue' as const }
                        : t
                  );
                } else {
                  const bridge: TaskItem = {
                    id: createId(),
                    sessionId: session?.id ?? createId(),
                    parentTaskId: null,
                    chunkOrder: null,
                    title: cleanBridgeTitle,
                    normalizedKey: bridgeKey,
                    priority: 'NORMAL',
                    category: res.data.bridge_micro_task.category ?? 'mechanical_body',
                    status: 'active',
                    estimatedMinutes: 2,
                    actualDeepWorkMinutes: 0,
                    startedAt: null,
                    shownOnScreenAt: now,
                    completedAt: null,
                    isSuspectFakeSwipe: false,
                    isExtrovertTask: false,
                    copyablePayload: null,
                    projectId: null,
                    deferralUntil: null,
                    createdAt: now,
                  };
                  const demoted = latestTasks.map((t) =>
                    t.status === 'active' ? { ...t, status: 'hidden_queue' as const } : t
                  );
                  nextTasks = [...demoted, bridge];
                }
                await db.tasks.bulkPut(nextTasks);
                set({
                  tasks: nextTasks,
                  lastDialogue: stripInternalMemoryTags(stripEmojis(res.data.system_dialogue || '')),
                  currentStation: 'zen_tunnel',
                  lastActiveInteractionAt: now,
                });
                return;
              }
            }
          } finally {
            if (myGen === activeAiCallGen && get().isAiBusy) {
              set({ isAiBusy: false });
            }
          }
        }

        // Never inject unsolicited fake fallback tasks when returning with no active card
        set({
          currentStation: active ? 'zen_tunnel' : 'queue_clear',
          lastActiveInteractionAt: now,
        });
      },

      cancelReEntryRecalibration: () => {
        const state = get();
        const active = state.getActiveTask();
        const target: AppStation = active
          ? 'zen_tunnel'
          : state.currentSession
            ? 'queue_clear'
            : 'boot_dump';
        set({
          isAiBusy: false,
          currentStation: target,
          lastActiveInteractionAt: Date.now(),
        });
      },

      setBootDumpDraft: (text) =>
        set({ bootDumpDraft: text, lastActiveInteractionAt: Date.now() }),
      setBatteryDraft: (value) =>
        set({ batteryDraft: value, lastActiveInteractionAt: Date.now() }),
      proceedFromBrainDump: () =>
        set((s) => ({
          currentStation: s.isOfflineDumbMode ? 'dumb_mode' : 'boot_battery',
          lastActiveInteractionAt: Date.now(),
        })),
      goBackToBrainDump: () =>
        set((s) => ({
          currentStation: s.isOfflineDumbMode ? 'dumb_mode' : 'boot_dump',
          lastActiveInteractionAt: Date.now(),
        })),

      goBackFromDumbMode: () => {
        const state = get();
        if (state.bootDumpReturnStation) {
          state.cancelBootDumpToReturnStation();
          return;
        }
        if (state.lastAiErrorKind || state.lastAiErrorMessage || state.bootDumpDraft.trim()) {
          set({ currentStation: 'boot_dump', lastActiveInteractionAt: Date.now() });
          return;
        }
        set({ currentStation: 'screen_zero', lastActiveInteractionAt: Date.now() });
      },

      resolveStagnantProject: async (projectId, decision) => {
        const state = get();
        const proj = state.activeProjects.find((p) => p.id === projectId);
        if (!proj) {
          set({ stagnantProjectReview: null });
          return;
        }
        if (decision === 'keep') {
          const updated = { ...proj, lastInteractedAt: Date.now() };
          await db.activeProjects.put(updated);
          set({
            activeProjects: state.activeProjects.map((p) => (p.id === projectId ? updated : p)),
            stagnantProjectReview: null,
          });
        } else if (decision === 'archive') {
          const item: ArchiveBacklogItem = {
            id: createId(),
            title: proj.title,
            category: 'growth_skill',
            createdAt: Date.now(),
          };
          await db.archiveBacklog.put(item);
          await db.activeProjects.delete(projectId);
          set({
            activeProjects: state.activeProjects.filter((p) => p.id !== projectId),
            archiveBacklog: [...state.archiveBacklog, item],
            stagnantProjectReview: null,
          });
        } else {
          await db.activeProjects.delete(projectId);
          set({
            activeProjects: state.activeProjects.filter((p) => p.id !== projectId),
            stagnantProjectReview: null,
          });
        }
      },

      confirmBatteryAndEnterTunnel: async () => {
        void requestPersistentStorageSafe();
        const state = get();
        if (state.isAiBusy) return;
        const lang = state.settings.uiLanguage;
        const sessionId = state.activeSessionId ?? createId();
        const battery = state.batteryDraft;
        const dumpText = state.bootDumpDraft.trim();
        const isZeroDay = battery === 0 && dumpText.length < 12;
        const now = Date.now();

        const session: DailySession = state.currentSession
          ? {
              ...state.currentSession,
              batteryStart: battery,
              brainDumpRaw: dumpText,
              wasZeroDay: isZeroDay,
            }
          : {
              id: sessionId,
              startedAt: now,
              endedAt: null,
              batteryStart: battery,
              batteryRecalibratedPostLeisure: null,
              brainDumpRaw: dumpText,
              wasZeroDay: isZeroDay,
              wasEmergencyFrozen: false,
              emergencyFreezeReason: null,
              wasClosedCleanly: false,
              pauseMode: null,
              urgesCaughtCount: 0,
              urgesExitedEarlyCount: 0,
              endedIntoHibernationAt: null,
            };

        await db.dailySessions.put(session);

        if (isZeroDay && !state.currentSession?.wasZeroDay) {
          const nextMem: CompactedStateMemory = {
            ...state.memory,
            zeroDayStreak: state.memory.zeroDayStreak + 1,
          };
          await db.compactedMemory.put(nextMem);
          set({ memory: nextMem });
        }

        // Never ask AI to fabricate unsolicited tasks when the brain dump is completely empty (unless zero-day recovery)
        if (!dumpText && !isZeroDay) {
          const existingOpen = state.tasks.filter(
            (t) =>
              t.sessionId === session.id &&
              (t.status === 'active' || t.status === 'hidden_queue')
          );
          if (state.isOfflineDumbMode && existingOpen.length === 0) {
            set({
              currentSession: session,
              activeSessionId: session.id,
              dumbModeDrafts: [],
              currentStation: 'dumb_mode',
              lastActiveInteractionAt: now,
            });
            return;
          }
          set({
            currentSession: session,
            activeSessionId: session.id,
            currentStation: existingOpen.length > 0 ? 'zen_tunnel' : 'queue_clear',
            lastActiveInteractionAt: now,
          });
          return;
        }

        if (state.isOfflineDumbMode) {
          // Offline mode is a clean manual card builder; never auto-shred long raw dumps into truncated rows
          const nextDrafts = [...get().dumbModeDrafts];
          if (nextDrafts.length === 0 && isZeroDay) {
            const zeroTitle = translate(lang, 'store.zeroDayTaskTitle');
            nextDrafts.push({
              id: createId(),
              sessionId: session.id,
              parentTaskId: null,
              chunkOrder: null,
              title: zeroTitle,
              normalizedKey: normalizeTaskKey(zeroTitle),
              priority: 'NORMAL',
              category: 'mechanical_body',
              status: 'active',
              estimatedMinutes: 10,
              actualDeepWorkMinutes: 0,
              startedAt: null,
              shownOnScreenAt: now,
              completedAt: null,
              isSuspectFakeSwipe: false,
              isExtrovertTask: false,
              copyablePayload: null,
              projectId: null,
              deferralUntil: null,
              createdAt: now,
            });
          }
          set({
            currentSession: session,
            activeSessionId: session.id,
            dumbModeDrafts: nextDrafts,
            dumbModeSourceDump: dumpText,
            currentStation: 'dumb_mode',
            lastActiveInteractionAt: now,
          });
          return;
        }

        if (!tryAcquireCrossTabAiLock(TAB_ID)) {
          scheduleAiErrorAutoClear(() => set({ lastAiErrorMessage: null }));
          set({
            lastAiErrorKind: 'network_timeout',
            lastAiErrorMessage: translate(lang, 'hud.aiConnecting'),
          });
          return;
        }
        const myGen = ++activeAiCallGen;
        const myCancelEpoch = getAiCancelEpoch();
        set({
          isAiBusy: true,
          catEyeState: 'thinking',
          currentSession: session,
          activeSessionId: session.id,
        });

        try {
          let res: Awaited<ReturnType<typeof invokeVoidCatAI<BootUpParseResponse>>>;
          let ghostIds: string[] = [];
          let bootSystemPrompt = '';
          try {
            const ctxRes = await buildCurrentPromptContext(get(), battery, 'boot_up', dumpText);
            if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch()) return;
            ghostIds = ctxRes.ghostIds;
            bootSystemPrompt = ctxRes.systemPrompt;
            res = await invokeVoidCatAI<BootUpParseResponse>({
              settings: state.settings,
              systemInstruction: ctxRes.systemPrompt,
              userPrompt: JSON.stringify({
                mode: 'boot_up',
                live_local_clock: buildCompactLiveClockContext(now, lang, dumpText),
                brain_dump_text: dumpText,
                reply_language_rule: buildReplyLanguageDirective(dumpText, lang),
                battery_percent: battery,
              }),
              validate: (obj) =>
                typeof obj.system_dialogue === 'string' &&
                (obj.needs_clarification === true ||
                  Boolean(obj.clarification_question?.trim()) ||
                  Boolean(obj.primary_task?.title?.trim()) ||
                  (Array.isArray(obj.hidden_queue) &&
                    obj.hidden_queue.some((h) => Boolean(h?.title?.trim()))) ||
                  (Array.isArray(obj.scheduled_reminders) &&
                    obj.scheduled_reminders.some((r) => Boolean(r?.title?.trim())))),
              options: dumpText.length >= 180 ? { timeoutMs: 75_000 } : undefined,
            });
          } catch (err) {
            res = {
              ok: false,
              errorKind: 'network_timeout',
              errorMessage: err instanceof Error ? err.message : 'Network error',
            };
          }

          if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch() || res.errorKind === 'cancelled') {
            return;
          }

          if (!res.ok || !res.data) {
            const drafts = parseBrainDumpToDrafts(dumpText, session.id);
            const errKind = res.errorKind ?? 'network_timeout';
            const existingOpen = get().tasks.filter(
              (t) =>
                t.sessionId === session.id &&
                (t.status === 'active' || t.status === 'hidden_queue')
            );
            const keepExistingTunnel = existingOpen.length > 0 && drafts.length === 0;
            scheduleAiErrorAutoClear(() => set({ lastAiErrorMessage: null }));
            const keepManualDrafts =
              get().dumbModeDrafts.length > 0 && dumpText === get().dumbModeSourceDump;
            set({
              isAiBusy: false,
              ...(errKind === 'offline' ? { isOfflineDumbMode: true } : {}),
              catEyeState: errKind === 'offline' ? 'offline' : 'ready',
              lastAiErrorKind: errKind,
              lastAiErrorMessage: getLocalizedErrorMessage(lang, errKind),
              dumbModeDrafts: keepManualDrafts ? get().dumbModeDrafts : drafts,
              dumbModeSourceDump: dumpText,
              currentStation: keepExistingTunnel ? 'zen_tunnel' : 'dumb_mode',
              lastActiveInteractionAt: now,
            });
            return;
          }

          await acknowledgeGhostSyncEvents(ghostIds);
          if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch()) return;
          const parsed = res.data;

          // Persist durable identity/goals BEFORE any clarification early return so user details are never dropped
          if (parsed.core_memory_update) {
            const nextCoreText = applyAndPruneCoreMemory(
              get().memory.coreMemoryText,
              parsed.core_memory_update,
              get().memory.manualMemoryLines,
              get().settings.uiLanguage,
              now
            );
            if (nextCoreText !== (get().memory.coreMemoryText ?? '')) {
              const nextMem: CompactedStateMemory = { ...get().memory, coreMemoryText: nextCoreText };
              await db.compactedMemory.put(nextMem);
              set({ memory: nextMem });
            }
          }

          const hasHiddenQueueTasks =
            Array.isArray(parsed.hidden_queue) &&
            parsed.hidden_queue.some((h) => Boolean(h?.title?.trim()));

          // If Void needs a brief clarification before guessing tasks, open Void chat sheet cleanly
          // (never drop real tasks when hidden_queue is already populated!)
          if (parsed.needs_clarification && parsed.clarification_question?.trim() && !parsed.primary_task?.title && !hasHiddenQueueTasks) {
            const clarifyText = stripInternalMemoryTags(stripEmojis(parsed.clarification_question.trim()));
            set({
              isAiBusy: false,
              catEyeState: 'ready',
              lastAiErrorKind: null,
              lastAiErrorMessage: null,
              lastDialogue: clarifyText,
              lastDialogueTaskId: null,
              chatMessages: [
                ...get().chatMessages,
                ...(dumpText
                  ? [{ id: createId(), role: 'user' as const, text: dumpText, timestamp: now, animate: false }]
                  : []),
                {
                  id: createId(),
                  role: 'void' as const,
                  text: clarifyText,
                  timestamp: Date.now(),
                  animate: true,
                },
              ].slice(-30),
              catPopupOpen: true,
              currentStation: 'queue_clear',
              lastActiveInteractionAt: now,
            });
            return;
          }

          const createdTasks: TaskItem[] = [];
          const seenCreatedNorms = new Set<string>();
          const seenCreatedTitles: string[] = [];
          const bootScheduledReminders: ScheduledReminder[] = [];
          const seenReminderKeys = new Set(
            get().reminders.map((r) => `${normalizeTaskKey(r.text)}@${Math.round(r.triggerAtMs / 60_000)}`)
          );

          const queueBootReminder = (rawTitle: string | null | undefined, triggerAtMs: number) => {
            if (!rawTitle || !Number.isFinite(triggerAtMs) || triggerAtMs <= now) return false;
            const cleanText = stripInternalMemoryTags(stripEmojis(rawTitle)).trim();
            if (!cleanText || isMetaPlaceholderTaskTitle(cleanText)) return false;
            if (isWrongScriptHallucinatedTask(cleanText, dumpText)) return false;
            const remKey = `${normalizeTaskKey(cleanText)}@${Math.round(triggerAtMs / 60_000)}`;
            if (seenReminderKeys.has(remKey)) return true;
            seenReminderKeys.add(remKey);
            const { isoDate, time24h } = toIsoDateAndTime24(triggerAtMs);
            bootScheduledReminders.push({
              id: `rem_${createId()}`,
              text: cleanText,
              triggerAtMs,
              isoDate,
              time24h,
              createdAt: now,
            });
            return true;
          };

          if (Array.isArray(parsed.scheduled_reminders)) {
            for (const sr of parsed.scheduled_reminders) {
              if (!sr?.title) continue;
              const explicitTs = resolveDeferralTimestampMs({
                deferUntilIso: sr.defer_until_iso,
                nowMs: now,
              });
              if (typeof explicitTs === 'number' && explicitTs > now) {
                const titleSched = extractScheduleFromTaskTitle(sr.title, now);
                queueBootReminder(titleSched ? titleSched.cleanTitle : sr.title, explicitTs);
              } else {
                const titleSched = extractScheduleFromTaskTitle(sr.title, now);
                if (titleSched && titleSched.triggerAtMs > now) {
                  queueBootReminder(titleSched.cleanTitle, titleSched.triggerAtMs);
                }
              }
            }
          }

          const pushUniqueCreated = (
            rawItem: {
              title?: string | null;
              priority?: TaskPriority | null;
              category?: TaskCategory | null;
              estimated_minutes?: number | null;
              is_extrovert_task?: boolean | null;
              copyable_payload?: string | null;
              project_id?: string | null;
              defer_until_iso?: string | null;
            },
            orderOffset: number
          ) => {
            if (!rawItem?.title) return;
            const cleanTitle = stripInternalMemoryTags(stripEmojis(rawItem.title));
            if (isMetaPlaceholderTaskTitle(cleanTitle)) return;
            if (isWrongScriptHallucinatedTask(cleanTitle, dumpText)) return;

            // Route any future-timed task strictly to Reminders (NO premature active card!)
            const explicitDeferTs = rawItem.defer_until_iso
              ? resolveDeferralTimestampMs({ deferUntilIso: rawItem.defer_until_iso, nowMs: now })
              : null;
            if (typeof explicitDeferTs === 'number' && explicitDeferTs > now) {
              const titleSched = extractScheduleFromTaskTitle(cleanTitle, now);
              queueBootReminder(titleSched ? titleSched.cleanTitle : cleanTitle, explicitDeferTs);
              return;
            }
            const embeddedSched = extractScheduleFromTaskTitle(cleanTitle, now);
            if (embeddedSched && embeddedSched.triggerAtMs > now) {
              queueBootReminder(embeddedSched.cleanTitle, embeddedSched.triggerAtMs);
              return;
            }

            const norm = normalizeTaskKey(cleanTitle);
            if (
              !norm ||
              seenCreatedNorms.has(norm) ||
              isDuplicateOrExcludedTaskTitle(cleanTitle, seenCreatedTitles)
            ) {
              return;
            }
            seenCreatedNorms.add(norm);
            seenCreatedTitles.push(cleanTitle);
            const isFirst = createdTasks.length === 0;
            const safePrio = resolveSafeTaskPriority(rawItem.priority, dumpText, undefined, cleanTitle);
            createdTasks.push({
              id: createId(),
              sessionId: session.id,
              parentTaskId: null,
              chunkOrder: null,
              title: cleanTitle,
              normalizedKey: norm,
              priority: safePrio,
              category: resolveSafeTaskCategory(rawItem.category, safePrio, dumpText, cleanTitle),
              status: isFirst ? 'active' : 'hidden_queue',
              estimatedMinutes: Math.max(1, Math.round(rawItem.estimated_minutes || 15)),
              actualDeepWorkMinutes: 0,
              startedAt: null,
              shownOnScreenAt: isFirst ? now : null,
              completedAt: null,
              isSuspectFakeSwipe: false,
              isExtrovertTask: Boolean(rawItem.is_extrovert_task),
              copyablePayload: rawItem.copyable_payload ?? null,
              projectId: rawItem.project_id ?? null,
              deferralUntil: null,
              createdAt: now + orderOffset,
            });
          };

          if (parsed.primary_task && parsed.primary_task.title) {
            pushUniqueCreated(parsed.primary_task, 0);
          }

          if (Array.isArray(parsed.hidden_queue)) {
            parsed.hidden_queue.forEach((item, idx) => {
              pushUniqueCreated(item, idx + 1);
            });
          }

          const existingBacklogKeys = new Set(
            get().archiveBacklog.map((b) => normalizeTaskKey(b.title))
          );
          const newBacklog: ArchiveBacklogItem[] = [];
          (parsed.archived_backlog ?? []).forEach((b, idx) => {
            if (!b?.title) return;
            const cleanB = stripEmojis(b.title);
            const keyB = normalizeTaskKey(cleanB);
            if (!keyB || existingBacklogKeys.has(keyB)) return;
            existingBacklogKeys.add(keyB);
            newBacklog.push({
              id: createId(),
              title: cleanB,
              category: b.category ?? 'growth_skill',
              createdAt: now + idx,
            });
          });
          if (newBacklog.length) await db.archiveBacklog.bulkPut(newBacklog);

          const incomingCleanProjects = (parsed.new_or_updated_projects ?? [])
            .filter((p) => p?.title)
            .map((p) => ({
              title: stripEmojis(p.title),
              deadline_hint: p.deadline_hint ?? null,
              micro_steps_queue: Array.isArray(p.micro_steps_queue)
                ? p.micro_steps_queue.map(stripEmojis).filter(Boolean)
                : [],
            }));
          const mergedProjects = deduplicateProjectsByTitle(
            get().activeProjects,
            incomingCleanProjects,
            now
          );
          if (incomingCleanProjects.length > 0) {
            await db.activeProjects.bulkPut(mergedProjects);
          }

          // For non-trivial/messy dumps in ANY language or dialect, run up to 2 semantic AI audit passes
          // comparing meaning (not word lists) against the ORIGINAL dumpText + already_extracted_titles.
          // Only fall back to deterministic splitting if an audit pass genuinely fails due to network/error,
          // so AI-curated cards never get polluted by raw verbatim sentences or cross-dialect duplicates.
          let enrichedTasks = createdTasks;
          if (
            enrichedTasks.length > 0 &&
            enrichedTasks.length < 40 &&
            shouldRunBrainDumpAuditPass(dumpText, enrichedTasks.length)
          ) {
            const auditCtxRes = await buildCurrentPromptContext(
              get(),
              battery,
              'boot_up_audit',
              dumpText
            );
            const auditSystemPrompt = auditCtxRes.systemPrompt || bootSystemPrompt;
            for (let pass = 0; pass < 2; pass++) {
              if (enrichedTasks.length >= 40) break;
              if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch()) return;
              try {
                type AuditTaskItem = NonNullable<BootUpParseResponse['primary_task']>;
                const contRes = await invokeVoidCatAI<{
                  missing_tasks?: AuditTaskItem[];
                  scheduled_reminders?: BootUpParseResponse['scheduled_reminders'];
                  primary_task?: AuditTaskItem | null;
                  hidden_queue?: AuditTaskItem[];
                }>({
                  settings: state.settings,
                  systemInstruction: auditSystemPrompt,
                  userPrompt: JSON.stringify({
                    mode: 'boot_up_audit',
                    audit_pass: true,
                    live_local_clock: buildCompactLiveClockContext(now, lang, dumpText),
                    brain_dump_text: dumpText,
                    already_extracted_titles: enrichedTasks.map((t) => t.title),
                    already_scheduled_reminders: bootScheduledReminders.map((r) => r.text),
                    extracted_count: enrichedTasks.length,
                    projects_are_not_cards: true,
                    audit_note:
                      'Check brain_dump_text clause by clause against already_extracted_titles AND already_scheduled_reminders for THREE failure modes: (1) genuinely omitted real actions, (2) larger goals parked only inside projects, and (3) two distinct actions bundled into one existing card title. Put any future-timed/clock-scheduled clause ONLY in scheduled_reminders (never in missing_tasks, zero parenthetical clock times). Keep EVERY title in brain_dump_text\'s exact language & script — NEVER translate into English or another language. If zero actions are missing, return {"missing_tasks": [], "scheduled_reminders": []}.',
                    reply_language_rule: buildReplyLanguageDirective(dumpText, lang),
                    battery_percent: battery,
                  }),
                  validate: (obj) =>
                    Array.isArray(obj.missing_tasks) ||
                    Array.isArray(obj.scheduled_reminders) ||
                    Array.isArray(obj.hidden_queue) ||
                    obj.primary_task === null,
                  options: dumpText.length >= 180 ? { timeoutMs: 75_000 } : undefined,
                });
                if (
                  myGen !== activeAiCallGen ||
                  myCancelEpoch !== getAiCancelEpoch() ||
                  contRes.errorKind === 'cancelled'
                ) {
                  return;
                }
                if (!contRes.ok || !contRes.data) {
                  const rescuedOnErr = supplementMissingBrainDumpTasks({
                    dumpText,
                    sessionId: session.id,
                    aiCreatedTasks: enrichedTasks,
                    nowMs: now,
                  });
                  enrichedTasks = rescuedOnErr.map((t, idx) =>
                    idx < enrichedTasks.length
                      ? t
                      : { ...t, priority: 'NORMAL', category: 'growth_skill' }
                  );
                  break;
                }
                const contParsed = contRes.data;
                if (Array.isArray(contParsed.scheduled_reminders)) {
                  for (const sr of contParsed.scheduled_reminders) {
                    if (!sr?.title) continue;
                    const explicitTs = resolveDeferralTimestampMs({
                      deferUntilIso: sr.defer_until_iso,
                      nowMs: now,
                    });
                    const titleSched = extractScheduleFromTaskTitle(sr.title, now);
                    if (typeof explicitTs === 'number' && explicitTs > now) {
                      queueBootReminder(titleSched ? titleSched.cleanTitle : sr.title, explicitTs);
                    } else if (titleSched && titleSched.triggerAtMs > now) {
                      queueBootReminder(titleSched.cleanTitle, titleSched.triggerAtMs);
                    }
                  }
                }
                const contRaw = Array.isArray(contParsed.missing_tasks)
                  ? contParsed.missing_tasks
                  : [
                      ...(contParsed.primary_task?.title ? [contParsed.primary_task] : []),
                      ...(Array.isArray(contParsed.hidden_queue) ? contParsed.hidden_queue : []),
                    ];
                if (contRaw.length === 0) break;
                const existingNorms = new Set(enrichedTasks.map((t) => t.normalizedKey));
                const existingTitles = enrichedTasks.map((t) => t.title);
                const remNorms = new Set(bootScheduledReminders.map((r) => normalizeTaskKey(r.text)));
                let addedInPass = 0;
                contRaw.forEach((item, idx) => {
                  if (!item?.title || enrichedTasks.length >= 40) return;
                  const cleanItemTitle = stripInternalMemoryTags(stripEmojis(item.title));
                  if (isMetaPlaceholderTaskTitle(cleanItemTitle)) return;
                  if (isWrongScriptHallucinatedTask(cleanItemTitle, dumpText)) return;
                  const explicitContTs = item.defer_until_iso
                    ? resolveDeferralTimestampMs({ deferUntilIso: item.defer_until_iso, nowMs: now })
                    : null;
                  if (typeof explicitContTs === 'number' && explicitContTs > now) {
                    const titleSched = extractScheduleFromTaskTitle(cleanItemTitle, now);
                    queueBootReminder(titleSched ? titleSched.cleanTitle : cleanItemTitle, explicitContTs);
                    return;
                  }
                  const embeddedContSched = extractScheduleFromTaskTitle(cleanItemTitle, now);
                  if (embeddedContSched && embeddedContSched.triggerAtMs > now) {
                    queueBootReminder(embeddedContSched.cleanTitle, embeddedContSched.triggerAtMs);
                    return;
                  }
                  const norm = normalizeTaskKey(cleanItemTitle);
                  if (
                    !norm ||
                    existingNorms.has(norm) ||
                    remNorms.has(norm) ||
                    isDuplicateOrExcludedTaskTitle(cleanItemTitle, existingTitles)
                  ) {
                    return;
                  }
                  existingNorms.add(norm);
                  existingTitles.push(cleanItemTitle);
                  const safeContPrio = resolveSafeTaskPriority(item.priority, dumpText, undefined, cleanItemTitle);
                  enrichedTasks = [
                    ...enrichedTasks,
                    {
                      id: createId(),
                      sessionId: session.id,
                      parentTaskId: null,
                      chunkOrder: null,
                      title: cleanItemTitle,
                      normalizedKey: norm,
                      priority: safeContPrio,
                      category: resolveSafeTaskCategory(item.category, safeContPrio, dumpText, cleanItemTitle),
                      status: 'hidden_queue',
                      estimatedMinutes: Math.max(1, Math.round(item.estimated_minutes || 15)),
                      actualDeepWorkMinutes: 0,
                      startedAt: null,
                      shownOnScreenAt: null,
                      completedAt: null,
                      isSuspectFakeSwipe: false,
                      isExtrovertTask: Boolean(item.is_extrovert_task),
                      copyablePayload: item.copyable_payload ?? null,
                      projectId: item.project_id ?? null,
                      deferralUntil: null,
                      createdAt: now + enrichedTasks.length + idx + 1,
                    },
                  ];
                  addedInPass++;
                });
                if (addedInPass === 0) break;
              } catch {
                if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch()) return;
                const rescuedOnThrow = supplementMissingBrainDumpTasks({
                  dumpText,
                  sessionId: session.id,
                  aiCreatedTasks: enrichedTasks,
                  nowMs: now,
                });
                enrichedTasks = rescuedOnThrow.map((t, idx) =>
                  idx < enrichedTasks.length
                    ? t
                    : { ...t, priority: 'NORMAL', category: 'growth_skill' }
                );
                break;
              }
            }
          }

          if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch()) return;

          const existingSessionTasks = get().tasks.filter(
            (t) =>
              t.sessionId === session.id &&
              (t.status === 'hidden_queue' || t.status === 'active')
          );
          const existingSessionNorms = new Set(existingSessionTasks.map((t) => t.normalizedKey));
          const existingSessionTitles = existingSessionTasks.map((t) => t.title);
          const keptExistingActive = existingSessionTasks.some((t) => t.status === 'active');
          const llmPrimaryTitle = parsed.primary_task?.title
            ? stripInternalMemoryTags(stripEmojis(parsed.primary_task.title))
            : null;
          // Enforce hidden Eisenhower × Battery ordering on every brain dump so CRITICAL/high-impact
          // items always surface first even if the LLM returned them further down hidden_queue,
          // and strictly deduplicate against already-open tasks in this session.
          const dedupedNewTasks = enrichedTasks.filter((t) => {
            if (existingSessionNorms.has(t.normalizedKey)) return false;
            if (isDuplicateOrExcludedTaskTitle(t.title, existingSessionTitles)) return false;
            existingSessionNorms.add(t.normalizedKey);
            existingSessionTitles.push(t.title);
            return true;
          });
          const sortedNewTasks = sortTasksByEisenhowerBattery(dedupedNewTasks, battery).map((t) => ({
            ...t,
            status: 'hidden_queue' as const,
            shownOnScreenAt: null,
          }));
          const combined = [...existingSessionTasks, ...sortedNewTasks];

          let hasActive = false;
          const normalizedCombined = combined.map((t) => {
            if (t.status === 'active') {
              if (!hasActive) {
                hasActive = true;
                return { ...t, shownOnScreenAt: t.shownOnScreenAt ?? now };
              }
              return { ...t, status: 'hidden_queue' as const };
            }
            return t;
          });

          let finalTasks = normalizedCombined;
          if (!hasActive && finalTasks.length > 0) {
            const promoted = promoteNextActiveTask(finalTasks, battery, now);
            finalTasks = promoted.updatedTasks;
          }

          if (finalTasks.length > 0) {
            await db.tasks.bulkPut(finalTasks);
          }

          if (bootScheduledReminders.length > 0) {
            await db.reminders.bulkPut(bootScheduledReminders);
            for (const rem of bootScheduledReminders) {
              await platformBridge.scheduleTaskReminder?.(
                rem.id,
                rem.triggerAtMs,
                'VoidCat',
                rem.text
              );
            }
            const nextReminders = [...get().reminders, ...bootScheduledReminders].sort(
              (a, b) => a.triggerAtMs - b.triggerAtMs
            );
            set({ reminders: nextReminders });
          }

          const otherTasks = get().tasks.filter((t) => t.sessionId !== session.id);

          const rawBootDialogue = extractSafeAiDialogue(
            parsed as unknown as Record<string, unknown>,
            ''
          );
          const bootActiveTask = finalTasks.find((t) => t.status === 'active') ?? null;
          const bootDialogue = reconcileDialogueWithActiveCard({
            dialogue: rawBootDialogue,
            llmPrimaryTitle: bootActiveTask ? llmPrimaryTitle : null,
            actualActiveTitle: bootActiveTask?.title ?? null,
            keptExistingActive,
            fallbackMessage: bootActiveTask
              ? translate(
                  lang,
                  keptExistingActive ? 'bootDump.keptActiveCard' : 'bootDump.sortedActiveCard',
                  { count: dedupedNewTasks.length, title: bootActiveTask.title }
                )
              : rawBootDialogue,
          });

          const bootChatAdditions: VoidChatMessage[] = [
            ...(dumpText
              ? [{ id: createId(), role: 'user' as const, text: dumpText, timestamp: now, animate: false }]
              : []),
            ...(bootDialogue
              ? [{ id: createId(), role: 'void' as const, text: bootDialogue, timestamp: now + 1, animate: false }]
              : []),
          ];

          set({
            isAiBusy: false,
            isOfflineDumbMode: false,
            dumbModeDrafts: [],
            dumbModeSourceDump: '',
            catEyeState: 'ready',
            lastAiErrorKind: null,
            lastAiErrorMessage: null,
            lastDialogue: bootDialogue,
            lastDialogueTaskId: bootActiveTask?.id ?? null,
            chatMessages: capChatMessages(
              [
                ...get().chatMessages.map((m) => (m.animate ? { ...m, animate: false } : m)),
                ...bootChatAdditions,
              ],
              80
            ),
            redlineBlockedBanner: false,
            redlineBlockedTaskId: null,
            tasks: [...otherTasks, ...finalTasks],
            archiveBacklog: [...get().archiveBacklog, ...newBacklog],
            activeProjects: mergedProjects,
            currentStation: finalTasks.length > 0 ? 'zen_tunnel' : 'queue_clear',
            bootDumpDraft: '',
            lastActiveInteractionAt: now,
          });
          broadcastChange('boot_complete');
        } finally {
          releaseCrossTabAiLock(TAB_ID);
          if (myGen === activeAiCallGen && get().isAiBusy) {
            set({ isAiBusy: false });
          }
        }
      },

      addDumbModeDraft: (title, priority, minutes) => {
        const clean = title.trim();
        if (!clean) return false;
        const normKey = normalizeTaskKey(clean);
        if (!normKey) return false;
        const sessionId = get().activeSessionId ?? createId();
        const existing = get().dumbModeDrafts;
        if (existing.some((t) => t.normalizedKey === normKey)) return false;
        const next: TaskItem = {
          id: createId(),
          sessionId,
          parentTaskId: null,
          chunkOrder: null,
          title: clean,
          normalizedKey: normKey,
          priority,
          category: priority === 'CRITICAL' ? 'urgent_survival' : 'growth_skill',
          status: existing.length === 0 ? 'active' : 'hidden_queue',
          estimatedMinutes: Math.max(1, Math.round(minutes || 15)),
          actualDeepWorkMinutes: 0,
          startedAt: null,
          shownOnScreenAt: null,
          completedAt: null,
          isSuspectFakeSwipe: false,
          isExtrovertTask: false,
          copyablePayload: null,
          projectId: null,
          deferralUntil: null,
          createdAt: Date.now(),
        };
        set({ dumbModeDrafts: [...existing, next] });
        return true;
      },

      removeDumbModeDraft: (id) => {
        const filtered = get().dumbModeDrafts.filter((t) => t.id !== id);
        if (filtered.length > 0 && !filtered.some((t) => t.status === 'active')) {
          filtered[0] = { ...filtered[0], status: 'active' };
        }
        set({ dumbModeDrafts: filtered });
      },

      updateDumbModeDraft: (id, patch) => {
        const currentDrafts = get().dumbModeDrafts;
        const proposedKey = patch.title !== undefined ? normalizeTaskKey(patch.title) : null;
        if (
          proposedKey !== null &&
          (!proposedKey ||
            currentDrafts.some((t) => t.id !== id && t.normalizedKey === proposedKey))
        ) {
          return;
        }
        set({
          dumbModeDrafts: currentDrafts.map((t) =>
            t.id === id
              ? {
                  ...t,
                  ...patch,
                  normalizedKey: proposedKey ?? t.normalizedKey,
                }
              : t
          ),
        });
      },

      enterTunnelFromDumbMode: async () => {
        void requestPersistentStorageSafe();
        const state = get();
        const now = Date.now();
        let session = state.currentSession;
        let sessionId = state.activeSessionId;

        // Always ensure a real persisted DailySession exists so offline tasks stay strictly isolated to this session
        if (!session || !sessionId || session.wasClosedCleanly) {
          sessionId = createId();
          session = {
            id: sessionId,
            startedAt: now,
            endedAt: null,
            batteryStart: state.batteryDraft ?? 50,
            batteryRecalibratedPostLeisure: null,
            brainDumpRaw: state.bootDumpDraft.trim(),
            wasZeroDay: false,
            wasEmergencyFrozen: false,
            emergencyFreezeReason: null,
            wasClosedCleanly: false,
            pauseMode: null,
            urgesCaughtCount: 0,
            urgesExitedEarlyCount: 0,
            endedIntoHibernationAt: null,
          };
          await db.dailySessions.put(session);
        }

        const draftByKey = new Map<string, TaskItem>();
        state.dumbModeDrafts
          .filter((t) => typeof t.title === 'string' && t.title.trim().length > 0)
          .forEach((t, idx) => {
            const cleanTitle = t.title.trim();
            const key = normalizeTaskKey(cleanTitle);
            if (!key) return;
            const prev = draftByKey.get(key);
            if (prev) {
              if (t.priority === 'CRITICAL' && prev.priority !== 'CRITICAL') {
                draftByKey.set(key, { ...prev, priority: 'CRITICAL', category: 'urgent_survival' });
              }
              return;
            }
            draftByKey.set(key, {
              ...t,
              sessionId: sessionId!,
              title: cleanTitle,
              normalizedKey: key,
              status: 'hidden_queue' as const,
              shownOnScreenAt: null,
              createdAt: now + idx,
            });
          });
        const drafts = Array.from(draftByKey.values());

        // Preserve completed/voided/deferred history of this session in state (never drop them from state while leaving them in IndexedDB)
        const sessionHistoricalTasks = state.tasks.filter(
          (t) =>
            t.sessionId === sessionId &&
            t.status !== 'active' &&
            t.status !== 'hidden_queue'
        );
        const existingOpenTasks = state.tasks.filter(
          (t) =>
            t.sessionId === sessionId &&
            (t.status === 'active' || t.status === 'hidden_queue')
        );

        // When entering from Offline Dumb Mode with newly entered drafts, prioritize ONLY the user's fresh drafts
        // and cleanly void stale unworked normal tasks — while strictly preserving any CRITICAL / parked commitments!
        let openPool: TaskItem[];
        let retiredOpenTasks: TaskItem[] = [];
        if (drafts.length > 0 && state.isOfflineDumbMode) {
          const preservedCritical = existingOpenTasks.filter((t) =>
            isCriticalDescendant(t, state.tasks)
          );
          const draftKeys = new Set(drafts.map((d) => d.normalizedKey));
          const uniqueCritical = preservedCritical.filter((t) => !draftKeys.has(t.normalizedKey));
          retiredOpenTasks = existingOpenTasks
            .filter((t) => !isCriticalDescendant(t, state.tasks))
            .map((t) => ({
              ...t,
              status: 'voided' as const,
              shownOnScreenAt: null,
            }));
          openPool = [...drafts, ...uniqueCritical];
        } else if (drafts.length > 0) {
          const draftKeys = new Set(drafts.map((d) => d.normalizedKey));
          retiredOpenTasks = existingOpenTasks
            .filter((t) => draftKeys.has(t.normalizedKey))
            .map((t) => ({ ...t, status: 'voided' as const, shownOnScreenAt: null }));
          const demotedExisting = existingOpenTasks
            .filter((t) => !draftKeys.has(t.normalizedKey))
            .map((t) => (t.status === 'active' ? { ...t, status: 'hidden_queue' as const } : t));
          openPool = [...drafts, ...demotedExisting];
        } else {
          openPool = existingOpenTasks.map((t) =>
            t.status === 'active' ? { ...t, status: 'hidden_queue' as const } : t
          );
        }

        const finalOpenTasks =
          openPool.length > 0
            ? promoteNextActiveTask(
                openPool,
                session.batteryStart ?? 50,
                now
              ).updatedTasks
            : [];

        const toPersist = [...retiredOpenTasks, ...finalOpenTasks];
        if (toPersist.length > 0) {
          await db.tasks.bulkPut(toPersist);
        }
        await queueGhostSyncEvent({
          type: 'dumb_mode_boot',
          sessionId,
          count: finalOpenTasks.length,
        });
        const otherSessionTasks = state.tasks.filter((t) => t.sessionId !== sessionId);
        const nextActive = finalOpenTasks.find((t) => t.status === 'active') ?? null;
        set({
          currentSession: session,
          activeSessionId: sessionId,
          tasks: [...otherSessionTasks, ...sessionHistoricalTasks, ...retiredOpenTasks, ...finalOpenTasks],
          dumbModeDrafts: [],
          dumbModeSourceDump: '',
          bootDumpDraft: '',
          lastDialogue: null,
          lastDialogueTaskId: nextActive?.id ?? null,
          currentStation: finalOpenTasks.length > 0 ? 'zen_tunnel' : 'queue_clear',
          lastActiveInteractionAt: now,
        });
      },

      getActiveTask: () => {
        const { tasks, activeSessionId } = get();
        if (!activeSessionId) return null;
        return (
          tasks.find(
            (t) => t.status === 'active' && t.sessionId === activeSessionId
          ) ?? null
        );
      },

      getActiveTimer: () => {
        const { timerSessions, activeTimerId } = get();
        if (!activeTimerId) return null;
        return timerSessions.find((t) => t.id === activeTimerId) ?? null;
      },

      getActiveRestTimer: () => {
        const { timerSessions, activeRestTimerId } = get();
        if (!activeRestTimerId) return null;
        return timerSessions.find((t) => t.id === activeRestTimerId) ?? null;
      },

      toggleWorkTimer: async () => {
        const state = get();
        const activeTask = state.getActiveTask();
        if (!activeTask) return;

        const running = state.getActiveTimer();
        if (!running) {
          playVoidSoundCue(state.settings.soundEffectsEnabled, 'timer_start');
          const now = Date.now();
          const newTimer: TimerSession = {
            id: createId(),
            taskId: activeTask.id,
            sessionId: activeTask.sessionId,
            workStartedAt: now,
            workStoppedAt: null,
            pausedAt: null,
            accumulatedPausedMs: 0,
            verifiedDeepWorkMinutes: 0,
            userActivityReport: null,
            restAgreedMinutes: null,
            restStartedAt: null,
            restEndedAt: null,
            restOvertimeMinutes: 0,
            restOvertimeReason: null,
            hoardingAlertTriggeredAt: null,
          };
          await db.timerSessions.put(newTimer);
          const updatedTask = { ...activeTask, startedAt: activeTask.startedAt ?? now };
          await db.tasks.put(updatedTask);
          const curElapsedMs = calcTaskAccumulatedWorkMs({
            taskId: activeTask.id,
            sessionId: activeTask.sessionId,
            timerSessions: state.timerSessions,
            activeTimerId: null,
            nowMs: now,
          });
          const safeBaseline = resolveSafePomodoroBaselineMs(
            curElapsedMs,
            state.pomodoroCycleBaselineMs
          );
          set({
            timerSessions: [...state.timerSessions, newTimer],
            tasks: state.tasks.map((t) => (t.id === updatedTask.id ? updatedTask : t)),
            activeTimerId: newTimer.id,
            pomodoroExtraMinutes: 0,
            pomodoroCycleBaselineMs: safeBaseline,
            lastActiveInteractionAt: now,
          });
          await platformBridge.syncWidgetState('active_timer', { timerStartedAt: now });
          launchLiveForegroundTimerForState(get(), now);
          syncPomodoroEndNotification(get(), now);
          broadcastChange('timer_start');
        } else if (running.pausedAt) {
          await get().resumeWorkTimer();
        } else {
          await get().pauseWorkTimer();
        }
      },

      pauseWorkTimer: async () => {
        const state = get();
        const running = state.getActiveTimer();
        if (!running || running.pausedAt) return;
        playVoidSoundCue(state.settings.soundEffectsEnabled, 'timer_stop');
        platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
        void stopForegroundTimer();
        const now = Date.now();
        const paused: TimerSession = { ...running, pausedAt: now };
        await db.timerSessions.put(paused);
        set({
          timerSessions: state.timerSessions.map((t) => (t.id === paused.id ? paused : t)),
          lastActiveInteractionAt: now,
        });
        await platformBridge.syncWidgetState('idle_pending');
        broadcastChange('timer_pause');
      },

      resumeWorkTimer: async () => {
        const state = get();
        const running = state.getActiveTimer();
        if (!running || !running.pausedAt) return;
        playVoidSoundCue(state.settings.soundEffectsEnabled, 'timer_start');
        const now = Date.now();
        const addedPause = Math.max(0, now - running.pausedAt);
        const resumed: TimerSession = {
          ...running,
          pausedAt: null,
          accumulatedPausedMs: (running.accumulatedPausedMs ?? 0) + addedPause,
        };
        await db.timerSessions.put(resumed);
        set({
          timerSessions: state.timerSessions.map((t) => (t.id === resumed.id ? resumed : t)),
          lastActiveInteractionAt: now,
        });
        await platformBridge.syncWidgetState('active_timer', {
          timerStartedAt: resumed.workStartedAt,
        });
        launchLiveForegroundTimerForState(get(), now);
        syncPomodoroEndNotification(get(), now);
        broadcastChange('timer_resume');
      },

      extendPomodoroMinutes: (deltaMinutes) => {
        const delta = Math.round(deltaMinutes || 0);
        if (!delta) return;
        const nextExtra = Math.max(0, Math.min(120, (get().pomodoroExtraMinutes ?? 0) + delta));
        const now = Date.now();
        set({
          pomodoroExtraMinutes: nextExtra,
          lastActiveInteractionAt: now,
        });
        const state = get();
        const running = state.getActiveTimer();
        if (running && !running.pausedAt) {
          syncPomodoroEndNotification(state, now);
          launchLiveForegroundTimerForState(state, now);
        }
      },

      stepPomodoroPhase: async (direction) => {
        const state = get();
        if (state.settings.timerMode !== 'pomodoro') return;
        const now = Date.now();
        const cfg = state.settings.pomodoroConfig;
        const activeTask = state.getActiveTask();
        const sessionId = activeTask?.sessionId ?? state.activeSessionId ?? createId();

        // Helper to close any running work timer without popping the log modal
        let nextTimers = state.timerSessions;
        if (state.activeTimerId) {
          const running = nextTimers.find((t) => t.id === state.activeTimerId);
          if (running) {
            const elapsed = calcPausedAwareElapsedMinutes(
              running.workStartedAt,
              running.pausedAt,
              running.accumulatedPausedMs,
              now
            );
            const closedWork: TimerSession = {
              ...running,
              pausedAt: null,
              workStoppedAt: now,
              verifiedDeepWorkMinutes: elapsed > 0 ? elapsed : running.verifiedDeepWorkMinutes,
            };
            await db.timerSessions.put(closedWork);
            nextTimers = nextTimers.map((t) => (t.id === closedWork.id ? closedWork : t));
          }
        }

        const isInBreak =
          state.currentStation === 'rest_active' || state.currentStation === 'rest_overtime';

        if (isInBreak) {
          const { updatedTimers: cleanedTimers, closedTimers } = closeAllOpenRestTimers(
            nextTimers,
            now
          );
          if (closedTimers.length > 0) {
            await db.timerSessions.bulkPut(closedTimers);
          }
          const nextCycles =
            direction === 'prev'
              ? Math.max(0, state.pomodoroCompletedCycles - 1)
              : state.pomodoroCompletedCycles;
          const nextBaselineMs = calcTaskAccumulatedWorkMs({
            taskId: activeTask?.id ?? null,
            sessionId: activeTask?.sessionId ?? sessionId,
            timerSessions: cleanedTimers,
            activeTimerId: null,
            nowMs: now,
          });
          set({
            timerSessions: cleanedTimers,
            activeTimerId: null,
            activeRestTimerId: null,
            pendingRestOffer: null,
            pomodoroExtraMinutes: 0,
            pomodoroCycleBaselineMs: nextBaselineMs,
            pomodoroCompletedCycles: nextCycles,
            currentStation: activeTask ? 'zen_tunnel' : 'queue_clear',
            lastActiveInteractionAt: now,
          });
          await platformBridge.syncWidgetState('idle_pending');
          broadcastChange('pomodoro_step');
          return;
        }

        // Currently in work phase (zen_tunnel or rest_prompt)
        if (direction === 'prev') {
          if (state.activeTimerId) {
            // Reset running work cycle cleanly to start of this work phase
            const nextBaselineMs = calcTaskAccumulatedWorkMs({
              taskId: activeTask?.id ?? null,
              sessionId: activeTask?.sessionId ?? sessionId,
              timerSessions: nextTimers,
              activeTimerId: null,
              nowMs: now,
            });
            set({
              timerSessions: nextTimers,
              activeTimerId: null,
              pomodoroExtraMinutes: 0,
              pomodoroCycleBaselineMs: nextBaselineMs,
              pendingRestOffer: null,
              currentStation: activeTask ? 'zen_tunnel' : 'queue_clear',
              lastActiveInteractionAt: now,
            });
            await platformBridge.syncWidgetState('idle_pending');
            broadcastChange('pomodoro_step');
            return;
          }
          if (state.pomodoroCompletedCycles <= 0) return;
          const prevCycle = state.pomodoroCompletedCycles;
          const isLong =
            cfg.cyclesBeforeLongBreak > 0 && prevCycle % cfg.cyclesBeforeLongBreak === 0;
          const breakMins = isLong ? cfg.longBreakMinutes : cfg.shortBreakMinutes;
          const { updatedTimers: cleanedTimers, closedTimers } = closeAllOpenRestTimers(
            nextTimers,
            now
          );
          if (closedTimers.length > 0) {
            await db.timerSessions.bulkPut(closedTimers);
          }
          const restTimer: TimerSession = {
            id: createId(),
            taskId: activeTask?.id ?? 'rest_only',
            sessionId,
            workStartedAt: null,
            workStoppedAt: null,
            verifiedDeepWorkMinutes: 0,
            userActivityReport: null,
            restAgreedMinutes: breakMins,
            restStartedAt: now,
            restEndedAt: null,
            restOvertimeMinutes: 0,
            restOvertimeReason: null,
            hoardingAlertTriggeredAt: null,
          };
          await db.timerSessions.put(restTimer);
          set({
            timerSessions: [...cleanedTimers, restTimer],
            activeTimerId: null,
            activeRestTimerId: restTimer.id,
            pendingRestOffer: null,
            pomodoroExtraMinutes: 0,
            currentStation: 'rest_active',
            lastActiveInteractionAt: now,
          });
          await platformBridge.syncWidgetState('active_timer', { timerStartedAt: now });
          broadcastChange('pomodoro_step');
          return;
        }

        // direction === 'next': jump from work block directly into scheduled short/long Pomodoro break
        const nextCycles = state.pomodoroCompletedCycles + 1;
        const isLong =
          cfg.cyclesBeforeLongBreak > 0 && nextCycles % cfg.cyclesBeforeLongBreak === 0;
        const breakMins = isLong ? cfg.longBreakMinutes : cfg.shortBreakMinutes;
        const { updatedTimers: cleanedTimers, closedTimers } = closeAllOpenRestTimers(
          nextTimers,
          now
        );
        if (closedTimers.length > 0) {
          await db.timerSessions.bulkPut(closedTimers);
        }
        const restTimer: TimerSession = {
          id: createId(),
          taskId: activeTask?.id ?? 'rest_only',
          sessionId,
          workStartedAt: null,
          workStoppedAt: null,
          verifiedDeepWorkMinutes: 0,
          userActivityReport: null,
          restAgreedMinutes: breakMins,
          restStartedAt: now,
          restEndedAt: null,
          restOvertimeMinutes: 0,
          restOvertimeReason: null,
          hoardingAlertTriggeredAt: null,
        };
        await db.timerSessions.put(restTimer);
        set({
          timerSessions: [...cleanedTimers, restTimer],
          activeTimerId: null,
          activeRestTimerId: restTimer.id,
          pendingRestOffer: null,
          pomodoroExtraMinutes: 0,
          pomodoroCompletedCycles: nextCycles,
          currentStation: 'rest_active',
          lastActiveInteractionAt: now,
        });
        await platformBridge.syncWidgetState('active_timer', { timerStartedAt: now });
        broadcastChange('pomodoro_step');
      },

      stopAndLogWorkTimer: async () => {
        const state = get();
        const activeTask = state.getActiveTask();
        const running = state.getActiveTimer();
        if (!running || !activeTask) return;
        playVoidSoundCue(state.settings.soundEffectsEnabled, 'timer_stop');
        platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');

        const now = Date.now();
        const elapsedMin = Math.max(
          1,
          calcPausedAwareElapsedMinutes(
            running.workStartedAt,
            running.pausedAt,
            running.accumulatedPausedMs,
            now
          )
        );
        const zombie =
          !running.pausedAt &&
          isZombieTimer(running.workStartedAt, now, running.pausedAt, running.accumulatedPausedMs);

        const snapshot: ActionSnapshot = {
          id: createId(),
          timestamp: now,
          actionType: 'timer_stop',
          restoredStation: 'zen_tunnel',
          previousActiveTask: activeTask,
          previousHiddenQueueSnapshot: null,
          previousBacklogSnapshot: null,
          previousTreeChildrenIds: [],
          previousTimerState: { ...running },
          previousRestAgreedMinutes: null,
          previousProjectState: null,
          previousStrikeState: null,
          previousDeferralUntil: activeTask.deferralUntil,
        };

        const finalPausedMs = running.pausedAt
          ? (running.accumulatedPausedMs ?? 0) + Math.max(0, now - running.pausedAt)
          : running.accumulatedPausedMs ?? 0;

        const stopped: TimerSession = {
          ...running,
          pausedAt: null,
          accumulatedPausedMs: finalPausedMs,
          workStoppedAt: now,
        };
        await db.timerSessions.put(stopped);
        set({
          timerSessions: state.timerSessions.map((t) => (t.id === stopped.id ? stopped : t)),
          activeTimerId: null,
          undoStack: pushUndoSnapshot(state.undoStack, snapshot),
          pendingTimerCheck: {
            timerSessionId: stopped.id,
            elapsedMinutes: elapsedMin,
            isZombie: zombie,
          },
          lastActiveInteractionAt: now,
        });
        await platformBridge.syncWidgetState('idle_pending');
        void stopForegroundTimer();
        broadcastChange('timer_stop');
      },

      submitTimerReport: async ({ classification, reportText, overrideMinutes, frictionTag }) => {
        const state = get();
        const lang = state.settings.uiLanguage;
        const check = state.pendingTimerCheck;
        if (!check) return;
        const timer = state.timerSessions.find((t) => t.id === check.timerSessionId);
        if (!timer) {
          set({ pendingTimerCheck: null });
          return;
        }

        const effectiveMin =
          typeof overrideMinutes === 'number' && overrideMinutes >= 0
            ? Math.round(overrideMinutes)
            : check.elapsedMinutes;

        const verifiedDeep =
          classification === 'pure_distraction'
            ? 0
            : classification === 'mixed'
            ? Math.max(1, Math.round(effectiveMin * 0.5))
            : effectiveMin;

        const cleanTag = (frictionTag ?? '').trim();
        const cleanReport = reportText.trim();
        const combinedReport = [cleanTag, cleanReport].filter(Boolean).join(' — ');

        const updatedTimer: TimerSession = {
          ...timer,
          verifiedDeepWorkMinutes: verifiedDeep,
          userActivityReport: combinedReport || classification,
        };
        await db.timerSessions.put(updatedTimer);

        const activeTask = state.getActiveTask();
        if (activeTask && verifiedDeep > 0) {
          const nextTask = {
            ...activeTask,
            actualDeepWorkMinutes: activeTask.actualDeepWorkMinutes + verifiedDeep,
          };
          await db.tasks.put(nextTask);
          set({
            tasks: state.tasks.map((t) => (t.id === nextTask.id ? nextTask : t)),
          });
        }

        const updatedTimers = state.timerSessions.map((t) =>
          t.id === updatedTimer.id ? updatedTimer : t
        );

        const telemetry = getActiveDailyTelemetry(state.currentSession, state.tasks, updatedTimers);
        const minutesSinceLongBreak = telemetry.minutesSinceLongBreak;

        let nextPomodoroCycles = state.pomodoroCompletedCycles;
        // Scientifically grounded rest gating: no unearned break on pure distraction or tiny <5m blocks
        let suggestedBreak =
          classification === 'pure_distraction' || verifiedDeep < 5
            ? 0
            : classification === 'mixed'
            ? Math.min(5, calcSuggestedBreakMinutes(verifiedDeep))
            : calcSuggestedBreakMinutes(verifiedDeep);

        if (state.settings.timerMode === 'pomodoro' && classification === 'pure_work' && verifiedDeep >= 10) {
          nextPomodoroCycles += 1;
          const cfg = state.settings.pomodoroConfig;
          const isLongCycle =
            cfg.cyclesBeforeLongBreak > 0 && nextPomodoroCycles % cfg.cyclesBeforeLongBreak === 0;
          suggestedBreak = isLongCycle ? cfg.longBreakMinutes : cfg.shortBreakMinutes;
        }

        let effortRecognition: string | null =
          verifiedDeep > 0 ? translate(lang, 'store.loggedWork', { min: verifiedDeep }) : null;
        let dialogue =
          classification === 'pure_distraction'
            ? translate(lang, 'store.distractionNote')
            : translate(lang, 'store.swipeBeforeRestNote');

        let isLongBreakAdvice =
          minutesSinceLongBreak >= 90 && classification === 'pure_work' && verifiedDeep >= 15;
        let biologicalNote: string | null = isLongBreakAdvice
          ? translate(lang, 'store.longBreakAdvice')
          : null;

        if (!state.isOfflineDumbMode && !get().isAiBusy) {
          const myGen = ++activeAiCallGen;
          const myCancelEpoch = getAiCancelEpoch();
          set({ isAiBusy: true, catEyeState: 'thinking' });
          try {
            const { systemPrompt, ghostIds } = await buildCurrentPromptContext(
              get(),
              state.currentSession?.batteryStart ?? 50,
              'timer_stop_eval'
            );
            if (myGen === activeAiCallGen && myCancelEpoch === getAiCancelEpoch()) {
              const aiRes = await invokeVoidCatAI<TimerStopEvalResponse>({
                settings: state.settings,
                systemInstruction: systemPrompt,
                userPrompt: JSON.stringify({
                  mode: 'timer_stop_eval',
                  live_local_clock: buildCompactLiveClockContext(Date.now(), lang, combinedReport),
                  battery_percent: state.currentSession?.batteryStart ?? 50,
                  elapsed_minutes: effectiveMin,
                  was_zombie_timer_over_180m: check.isZombie,
                  user_classification: classification,
                  friction_tag: cleanTag || null,
                  user_report: combinedReport,
                  minutes_since_long_break: minutesSinceLongBreak,
                  active_task_title: activeTask?.title ?? '',
                  task_estimated_minutes: activeTask?.estimatedMinutes ?? 15,
                }),
              });
              if (myGen === activeAiCallGen && myCancelEpoch === getAiCancelEpoch() && aiRes.errorKind !== 'cancelled') {
                set({ isAiBusy: false, catEyeState: aiRes.ok ? 'ready' : 'offline' });

                if (aiRes.ok && aiRes.data) {
                  await acknowledgeGhostSyncEvents(ghostIds);
                  if (aiRes.data.core_memory_update) {
                    const nextCore = applyAndPruneCoreMemory(
                      get().memory.coreMemoryText,
                      aiRes.data.core_memory_update,
                      get().memory.manualMemoryLines,
                      get().settings.uiLanguage
                    );
                    if (nextCore !== (get().memory.coreMemoryText ?? '')) {
                      const nextMem = { ...get().memory, coreMemoryText: nextCore };
                      await db.compactedMemory.put(nextMem);
                      set({ memory: nextMem });
                    }
                  }
                  if (aiRes.data.effort_recognition) {
                    effortRecognition = stripInternalMemoryTags(stripEmojis(aiRes.data.effort_recognition));
                  }
                  if (aiRes.data.system_dialogue) {
                    dialogue = stripInternalMemoryTags(stripEmojis(aiRes.data.system_dialogue));
                  }
                  if (aiRes.data.action_recommendation) {
                    if (
                      classification !== 'pure_distraction' &&
                      verifiedDeep >= 5 &&
                      state.settings.timerMode !== 'pomodoro' &&
                      aiRes.data.action_recommendation.suggested_20pct_minutes > 0
                    ) {
                      const maxBreak = isLongBreakAdvice ? 30 : 12;
                      suggestedBreak = Math.min(
                        maxBreak,
                        Math.max(1, Math.round(aiRes.data.action_recommendation.suggested_20pct_minutes))
                      );
                    }
                    if (
                      minutesSinceLongBreak >= 90 &&
                      verifiedDeep >= 15 &&
                      classification === 'pure_work' &&
                      aiRes.data.action_recommendation.type === 'long_30m_non_coercive_advice'
                    ) {
                      isLongBreakAdvice = true;
                    }
                    if (aiRes.data.action_recommendation.biological_tradeoff_note) {
                      biologicalNote = stripEmojis(
                        aiRes.data.action_recommendation.biological_tradeoff_note
                      );
                    }
                  }
                }
              }
            }
          } finally {
            if (myGen === activeAiCallGen && get().isAiBusy) {
              set({ isAiBusy: false });
            }
          }
        }

        // Send structured focus report summary silently in background telemetry (last 30 persisted)
        const nowMsg = Date.now();
        const silentEventSummary = `Timer stopped on "${activeTask?.title ?? 'task'}": ${effectiveMin}m elapsed, ${verifiedDeep}m verified (${classification})${
          combinedReport ? ` — reason: ${combinedReport.slice(0, 200)}` : ''
        }`;
        const nextSilentEvents = [
          ...(get().silentSystemEvents ?? []),
          { kind: 'timer_stop_report', summary: silentEventSummary, timestamp: nowMsg },
        ].slice(-30);

        const finalTimers = get().timerSessions.map((t) =>
          t.id === updatedTimer.id ? updatedTimer : t
        );
        if (classification === 'pure_distraction' || suggestedBreak <= 0) {
          set({
            timerSessions: finalTimers,
            pomodoroCompletedCycles: nextPomodoroCycles,
            pendingTimerCheck: null,
            pendingRestOffer: null,
            silentSystemEvents: nextSilentEvents,
            lastDialogue: dialogue,
            lastDialogueTaskId: activeTask?.id ?? null,
            currentStation: 'zen_tunnel',
          });
        } else {
          set({
            timerSessions: updatedTimers,
            pomodoroCompletedCycles: nextPomodoroCycles,
            pendingTimerCheck: null,
            pendingRestOffer: {
              suggestedMinutes: suggestedBreak,
              effortRecognition,
              dialogue,
              isLongBreakAdvice,
              isShiftEnd: false,
              biologicalNote,
            },
            silentSystemEvents: nextSilentEvents,
            lastDialogue: dialogue,
            lastDialogueTaskId: activeTask?.id ?? null,
            currentStation: 'rest_prompt',
          });
        }
      },

      dismissTimerCheck: async () => {
        const state = get();
        const check = state.pendingTimerCheck;
        if (!check) return;
        const timer = state.timerSessions.find((t) => t.id === check.timerSessionId);
        // Never silently discard elapsed work minutes when user dismisses/cancels focus check
        if (timer && timer.verifiedDeepWorkMinutes === 0 && !check.isZombie && check.elapsedMinutes > 0) {
          const savedTimer: TimerSession = {
            ...timer,
            verifiedDeepWorkMinutes: check.elapsedMinutes,
            userActivityReport: timer.userActivityReport || 'dismissed_logged',
          };
          await db.timerSessions.put(savedTimer);
          const activeTask = state.getActiveTask();
          let nextTasks = state.tasks;
          if (activeTask && activeTask.id === timer.taskId) {
            const nextTask = {
              ...activeTask,
              actualDeepWorkMinutes: activeTask.actualDeepWorkMinutes + check.elapsedMinutes,
            };
            await db.tasks.put(nextTask);
            nextTasks = state.tasks.map((t) => (t.id === nextTask.id ? nextTask : t));
          }
          set({
            timerSessions: state.timerSessions.map((t) => (t.id === savedTimer.id ? savedTimer : t)),
            tasks: nextTasks,
            pendingTimerCheck: null,
          });
          return;
        }
        set({ pendingTimerCheck: null });
      },

      resumeCancelledTimerCheck: async () => {
        const state = get();
        const check = state.pendingTimerCheck;
        if (!check) return;
        const timer = state.timerSessions.find((t) => t.id === check.timerSessionId);
        if (!timer) {
          set({ pendingTimerCheck: null });
          return;
        }
        const now = Date.now();
        const pauseGap = timer.workStoppedAt ? Math.max(0, now - timer.workStoppedAt) : 0;
        const reopened: TimerSession = {
          ...timer,
          workStoppedAt: null,
          pausedAt: null,
          accumulatedPausedMs: (timer.accumulatedPausedMs ?? 0) + pauseGap,
        };
        await db.timerSessions.put(reopened);
        const nextTimers = state.timerSessions.map((t) => (t.id === reopened.id ? reopened : t));
        let nextExtraMinutes = state.pomodoroExtraMinutes ?? 0;
        if (state.settings.timerMode === 'pomodoro') {
          const activeTask = state.getActiveTask();
          const totalElapsedMs = calcTaskAccumulatedWorkMs({
            taskId: activeTask?.id ?? timer.taskId,
            sessionId: activeTask?.sessionId ?? timer.sessionId,
            timerSessions: nextTimers,
            activeTimerId: reopened.id,
            nowMs: now,
          });
          const cycleElapsedMs = Math.max(0, totalElapsedMs - (state.pomodoroCycleBaselineMs ?? 0));
          const workMinutes = state.settings.pomodoroConfig.workMinutes || 25;
          const targetMs = (workMinutes + nextExtraMinutes) * 60_000;
          if (cycleElapsedMs >= targetMs - 1000) {
            nextExtraMinutes = Math.min(
              120,
              Math.max(nextExtraMinutes + 5, Math.ceil(cycleElapsedMs / 60_000) - workMinutes + 5)
            );
          }
        }
        set({
          timerSessions: nextTimers,
          activeTimerId: reopened.id,
          pomodoroExtraMinutes: nextExtraMinutes,
          pendingTimerCheck: null,
          lastActiveInteractionAt: now,
        });
        await platformBridge.syncWidgetState('active_timer', {
          timerStartedAt: reopened.workStartedAt,
        });
        syncPomodoroEndNotification(get(), now);
        broadcastChange('timer_resume');
      },

      updatePendingRestMinutes: (minutes) => {
        const offer = get().pendingRestOffer;
        if (!offer) return;
        set({
          pendingRestOffer: {
            ...offer,
            suggestedMinutes: Math.min(90, Math.max(1, Math.round(minutes))),
          },
        });
      },

      startRestKeepingActiveTask: async () => {
        const state = get();
        const offer = state.pendingRestOffer;
        const activeTask = state.getActiveTask();
        const now = Date.now();
        const mins = Math.min(90, Math.max(1, Math.round(offer?.suggestedMinutes ?? 5)));
        const sessionId = activeTask?.sessionId ?? state.activeSessionId ?? createId();

        // Close any lingering open rest rows before creating a new break
        const { updatedTimers: cleanedTimers, closedTimers } = closeAllOpenRestTimers(
          state.timerSessions,
          now
        );
        if (closedTimers.length > 0) {
          await db.timerSessions.bulkPut(closedTimers);
        }

        const restTimer: TimerSession = {
          id: createId(),
          taskId: activeTask?.id ?? 'rest_only',
          sessionId,
          workStartedAt: null,
          workStoppedAt: null,
          verifiedDeepWorkMinutes: 0,
          userActivityReport: null,
          restAgreedMinutes: mins,
          restStartedAt: now,
          restEndedAt: null,
          restOvertimeMinutes: 0,
          restOvertimeReason: null,
          hoardingAlertTriggeredAt: null,
        };
        await db.timerSessions.put(restTimer);

        const snapshot: ActionSnapshot = {
          id: createId(),
          timestamp: now,
          actionType: 'rest_start',
          restoredStation: activeTask ? 'zen_tunnel' : 'queue_clear',
          previousActiveTask: activeTask ? { ...activeTask } : null,
          previousHiddenQueueSnapshot: null,
          previousBacklogSnapshot: null,
          previousTreeChildrenIds: [],
          previousTimerState: null,
          previousRestAgreedMinutes: mins,
          previousProjectState: null,
          previousStrikeState: null,
          previousDeferralUntil: null,
          createdRestTimerId: restTimer.id,
        };

        set({
          timerSessions: [...cleanedTimers, restTimer],
          activeRestTimerId: restTimer.id,
          pendingRestOffer: null,
          consecutiveTasksSinceBreak: 0,
          undoStack: pushUndoSnapshot(state.undoStack, snapshot),
          currentStation: 'rest_active',
          lastActiveInteractionAt: now,
        });
        await platformBridge.syncWidgetState('active_timer', { timerStartedAt: now });
        launchLiveForegroundTimerForState(get(), now);
        platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
        if (state.settings.breakEndNudgeEnabled) {
          void platformBridge.scheduleTimedNotification?.(
            'voidcat-break-end',
            now + mins * 60_000,
            'VoidCat',
            buildDynamicNotificationBody({ kind: 'break_ended', lang: state.settings.uiLanguage, taskTitle: state.getActiveTask()?.title, minutes: mins })
          );
        }
        broadcastChange('rest_start');
      },

      finishTaskAndStartRest: async () => {
        const state = get();
        if (state.getActiveTask()) {
          await state.swipeRightDone();
        } else {
          await state.startRestKeepingActiveTask();
        }
      },

      skipRestOffer: () => {
        const state = get();
        const offer = state.pendingRestOffer;
        const activeTask = state.getActiveTask();
        const hasActive = Boolean(activeTask);
        const now = Date.now();
        platformBridge.cancelTimedNotification?.('voidcat-break-end');
        const { updatedTimers, closedTimers } = closeAllOpenRestTimers(state.timerSessions, now);
        if (closedTimers.length > 0) {
          void db.timerSessions.bulkPut(closedTimers);
        }
        const nextBaselineMs = calcTaskAccumulatedWorkMs({
          taskId: activeTask?.id ?? null,
          sessionId: activeTask?.sessionId ?? state.activeSessionId,
          timerSessions: updatedTimers,
          activeTimerId: null,
          nowMs: now,
        });
        set({
          timerSessions: updatedTimers,
          activeRestTimerId: null,
          pendingRestOffer: null,
          pomodoroCycleBaselineMs: nextBaselineMs,
          pomodoroExtraMinutes: 0,
          currentStation: hasActive ? 'zen_tunnel' : 'queue_clear',
          skippedLongBreakAt: offer?.isLongBreakAdvice ? now : state.skippedLongBreakAt,
        });
        broadcastChange('rest_skip');
      },

      swipeRightDone: async () => {
        const state = get();
        const activeTask = state.getActiveTask();
        if (!activeTask) return;
        platformBridge.cancelTaskReminder?.(activeTask.id);
        playVoidSoundCue(state.settings.soundEffectsEnabled, 'done');

        const now = Date.now();
        let updatedTimers = state.timerSessions;
        let stoppedTimerState: Partial<TimerSession> | null = null;
        let newlyLoggedMinutes = 0;
        let newlyLoggedMs = 0;
        if (state.activeTimerId) {
          void stopForegroundTimer();
          const running = state.timerSessions.find((t) => t.id === state.activeTimerId);
          if (running) {
            stoppedTimerState = { ...running };
            newlyLoggedMs = calcPausedAwareElapsedMs(
              running.workStartedAt,
              running.pausedAt,
              running.accumulatedPausedMs,
              now
            );
            // Strictly require >= 45 real timer seconds before counting as 1 verified minute (prevents 3s timer bypass)
            const computedMinutes =
              newlyLoggedMs >= 45_000 ? Math.max(1, Math.round(newlyLoggedMs / 60_000)) : 0;
            newlyLoggedMinutes = running.verifiedDeepWorkMinutes || computedMinutes;
            const closed: TimerSession = {
              ...running,
              pausedAt: null,
              workStoppedAt: now,
              verifiedDeepWorkMinutes: newlyLoggedMinutes,
            };
            await db.timerSessions.put(closed);
            updatedTimers = state.timerSessions.map((t) => (t.id === closed.id ? closed : t));
          }
        }

        const totalTaskTimerMs = calcTaskAccumulatedWorkMs({
          taskId: activeTask.id,
          sessionId: activeTask.sessionId,
          timerSessions: updatedTimers,
          activeTimerId: null,
          nowMs: now,
        });
        const usedTimerOnTask =
          Boolean(stoppedTimerState) ||
          totalTaskTimerMs > 0 ||
          updatedTimers.some(
            (ts) => ts.taskId === activeTask.id && ts.sessionId === activeTask.sessionId && ts.workStartedAt !== null
          );

        const linkedProject = activeTask.projectId
          ? state.activeProjects.find((p) => p.id === activeTask.projectId) ?? null
          : null;

        const { updatedTasks, updatedProject, completedAncestors } =
          resolveChildCompletionAndProjectAdvance({
            completedTaskId: activeTask.id,
            allTasks: state.tasks,
            projects: state.activeProjects,
            nowMs: now,
          });

        const previousParentStates =
          completedAncestors.length > 0
            ? state.tasks
                .filter((t) => completedAncestors.includes(t.id))
                .map((t) => ({ ...t }))
            : null;

        const target = updatedTasks.find((t) => t.id === activeTask.id);
        if (target) {
          if (newlyLoggedMinutes > 0) {
            target.actualDeepWorkMinutes += newlyLoggedMinutes;
          }
          if (
            detectSuspectFakeSwipe(target, now, {
              totalTimerMs: totalTaskTimerMs,
              usedTimer: usedTimerOnTask,
              newlyLoggedMs,
            })
          ) {
            target.isSuspectFakeSwipe = true;
          }
        }

        let nextMemory = state.memory;
        if (state.memory.zeroDayStreak > 0) {
          nextMemory = { ...state.memory, zeroDayStreak: 0 };
          await db.compactedMemory.put(nextMemory);
        }

        const sessionTasks = updatedTasks.filter((t) => t.sessionId === activeTask.sessionId);
        const otherTasks = updatedTasks.filter((t) => t.sessionId !== activeTask.sessionId);

        let createdProjectFollowUpId: string | null = null;
        if (updatedProject && updatedProject.microStepsQueue.length > 0) {
          const nextStepTitle = updatedProject.microStepsQueue[0]?.trim();
          const nextStepKey = nextStepTitle ? normalizeTaskKey(nextStepTitle) : '';
          const alreadyInSession =
            nextStepKey.length > 0 &&
            sessionTasks.some(
              (t) =>
                t.normalizedKey === nextStepKey &&
                (t.status === 'active' || t.status === 'hidden_queue' || t.status === 'deferred')
            );
          if (nextStepTitle && nextStepKey && !alreadyInSession) {
            createdProjectFollowUpId = createId();
            sessionTasks.push({
              id: createdProjectFollowUpId,
              sessionId: activeTask.sessionId,
              parentTaskId: null,
              chunkOrder: null,
              title: nextStepTitle,
              normalizedKey: nextStepKey,
              priority: 'NORMAL',
              category: activeTask.category,
              status: 'hidden_queue',
              estimatedMinutes: 15,
              actualDeepWorkMinutes: 0,
              startedAt: null,
              shownOnScreenAt: null,
              completedAt: null,
              isSuspectFakeSwipe: false,
              isExtrovertTask: false,
              copyablePayload: null,
              projectId: updatedProject.id,
              deferralUntil: null,
              createdAt: now + 1,
            });
          }
        }

        const { nextTask, updatedTasks: promotedSessionTasks } = promoteNextActiveTask(
          sessionTasks,
          state.currentSession?.batteryStart ?? 50,
          now,
          activeTask.parentTaskId
        );

        // Evaluate rapid / unrealistic completion against live clock + timer BEFORE rest logic so fake swipes NEVER earn breaks or rewards
        const quickSwipeCheck = shouldTriggerQuickSwipeNudge({
          task: target ?? activeTask,
          newlyLoggedMinutes,
          newlyLoggedMs,
          totalTimerMs: totalTaskTimerMs,
          usedTimer: usedTimerOnTask,
          consecutiveQuickSwipesNoTimer: state.consecutiveQuickSwipesNoTimer ?? 0,
          completedAtMs: now,
        });
        if (quickSwipeCheck.isSuspectFake && target) {
          target.isSuspectFakeSwipe = true;
          // Propagate suspect flag to auto-completed parent shells (e.g. 60m task shredded into 3 steps all ticked in 1s)
          for (const ancId of completedAncestors) {
            const anc = updatedTasks.find((t) => t.id === ancId);
            if (!anc) continue;
            const familyIds = new Set<string>([anc.id]);
            let added = true;
            while (added) {
              added = false;
              for (const candidate of updatedTasks) {
                if (candidate.parentTaskId && familyIds.has(candidate.parentTaskId) && !familyIds.has(candidate.id)) {
                  familyIds.add(candidate.id);
                  added = true;
                }
              }
            }
            const familyTimerMs = updatedTimers
              .filter((ts) => ts.sessionId === activeTask.sessionId && familyIds.has(ts.taskId))
              .reduce((acc, ts) => acc + calcPausedAwareElapsedMs(ts.workStartedAt, ts.pausedAt, ts.accumulatedPausedMs, ts.workStoppedAt ?? now), 0);
            const minAncMs = anc.estimatedMinutes >= 20 ? 120_000 : 45_000;
            if (familyTimerMs < minAncMs) {
              anc.isSuspectFakeSwipe = true;
            }
          }
        }

        const finalTasks = [...otherTasks, ...promotedSessionTasks];
        await db.tasks.bulkPut(promotedSessionTasks);
        if (updatedProject) {
          await db.activeProjects.put(updatedProject);
        }

        let nextStation: AppStation = nextTask ? 'zen_tunnel' : 'queue_clear';
        let activeRestTimerId: string | null = null;
        let createdRestTimerId: string | null = null;
        let nextPendingRestOffer: PendingRestOffer | null = null;
        // Fake / unrealistic swipes do NOT accumulate break credit
        const nextConsecutiveTasks = quickSwipeCheck.isSuspectFake
          ? state.consecutiveTasksSinceBreak ?? 0
          : (state.consecutiveTasksSinceBreak ?? 0) + 1;
        let finalConsecutiveTasks = nextConsecutiveTasks;

        if (state.currentStation === 'rest_prompt' && state.pendingRestOffer) {
          const { updatedTimers: cleanedTimers, closedTimers } = closeAllOpenRestTimers(
            updatedTimers,
            now
          );
          if (closedTimers.length > 0) {
            await db.timerSessions.bulkPut(closedTimers);
          }
          const restTimer: TimerSession = {
            id: createId(),
            taskId: activeTask.id,
            sessionId: activeTask.sessionId,
            workStartedAt: null,
            workStoppedAt: null,
            verifiedDeepWorkMinutes: 0,
            userActivityReport: null,
            restAgreedMinutes: state.pendingRestOffer.suggestedMinutes,
            restStartedAt: now,
            restEndedAt: null,
            restOvertimeMinutes: 0,
            restOvertimeReason: null,
            hoardingAlertTriggeredAt: null,
          };
          await db.timerSessions.put(restTimer);
          updatedTimers = [...cleanedTimers, restTimer];
          activeRestTimerId = restTimer.id;
          createdRestTimerId = restTimer.id;
          finalConsecutiveTasks = 0;
          nextStation = 'rest_active';
          await platformBridge.syncWidgetState('active_timer', { timerStartedAt: now });
          platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
          if (state.settings.breakEndNudgeEnabled) {
            void platformBridge.scheduleTimedNotification?.(
              'voidcat-break-end',
              now + state.pendingRestOffer.suggestedMinutes * 60_000,
              'VoidCat',
              buildDynamicNotificationBody({ kind: 'break_ended', lang: state.settings.uiLanguage, taskTitle: state.getActiveTask()?.title, minutes: state.pendingRestOffer.suggestedMinutes })
            );
          }
        } else {
          const telemetryAfterDone = getActiveDailyTelemetry(
            state.currentSession,
            finalTasks,
            updatedTimers
          );
          const isShreddedMicro = activeTask.parentTaskId !== null;
          const remainingQueueCount = finalTasks.filter(
            (t) =>
              t.sessionId === activeTask.sessionId &&
              (t.status === 'active' || t.status === 'hidden_queue')
          ).length;
          const recentAutopsyRows = await db.dailyAutopsyLogs
            .orderBy('timestamp')
            .toArray()
            .then((rows) => rows.slice(-4))
            .catch(() => []);
          const recentLowWorkDays = countRecentLowWorkDays(recentAutopsyRows);
          const offerPostRest = shouldOfferPostTaskRest({
            completedTask: target ?? activeTask,
            newlyLoggedMinutes,
            completedAncestorsCount: completedAncestors.length,
            consecutiveCompletedSinceBreak: nextConsecutiveTasks,
            hasNextTask: remainingQueueCount > 0,
            isSuspectFakeSwipe: quickSwipeCheck.isSuspectFake,
            recentLowWorkDays,
          });

          if (offerPostRest) {
            const lang = state.settings.uiLanguage;
            const offlineCalc = calcPostTaskOfflineBreakMinutes({
              estimatedMinutes: activeTask.estimatedMinutes,
              newlyLoggedMinutes,
              consecutiveCompletedSinceBreak: nextConsecutiveTasks,
              minutesSinceLongBreak: telemetryAfterDone.minutesSinceLongBreak,
            });
            let suggestedMins = offlineCalc.suggestedMinutes;
            let effortRecognition: string | null =
              newlyLoggedMinutes > 0
                ? translate(lang, 'store.loggedWork', { min: newlyLoggedMinutes })
                : null;
            let dialogue = translate(lang, 'store.postDoneRestPrompt');
            let isLongBreakAdvice = offlineCalc.isLongBreak;
            let biologicalNote: string | null = isLongBreakAdvice
              ? translate(lang, 'store.longBreakAdvice')
              : null;

            if (!state.isOfflineDumbMode && !get().isAiBusy) {
              const myGen = ++activeAiCallGen;
              const myCancelEpoch = getAiCancelEpoch();
              set({ isAiBusy: true, catEyeState: 'thinking' });
              try {
                const { systemPrompt, ghostIds } = await buildCurrentPromptContext(
                  get(),
                  state.currentSession?.batteryStart ?? 50,
                  'post_task_rest',
                  activeTask.title
                );
                if (myGen === activeAiCallGen && myCancelEpoch === getAiCancelEpoch()) {
                  const aiRest = await invokeVoidCatAI<PostTaskRestEvalResponse>({
                    settings: state.settings,
                    systemInstruction: systemPrompt,
                    userPrompt: JSON.stringify({
                      mode: 'post_task_rest',
                      live_local_clock: buildCompactLiveClockContext(Date.now(), lang, activeTask.title),
                      completed_task_title: activeTask.title,
                      reply_language_rule: buildReplyLanguageDirective(
                        activeTask.title,
                        state.settings.uiLanguage
                      ),
                      was_shredded_subtask: isShreddedMicro,
                      estimated_minutes: activeTask.estimatedMinutes,
                      logged_timer_minutes: newlyLoggedMinutes,
                      consecutive_tasks_without_break: nextConsecutiveTasks,
                      minutes_since_long_break: telemetryAfterDone.minutesSinceLongBreak,
                      remaining_queue_count: remainingQueueCount,
                      battery_percent: state.currentSession?.batteryStart ?? 50,
                    }),
                  });
                  if (myGen === activeAiCallGen && myCancelEpoch === getAiCancelEpoch() && aiRest.errorKind !== 'cancelled') {
                    set({ isAiBusy: false, catEyeState: aiRest.ok ? 'ready' : 'offline' });

                    if (aiRest.ok && aiRest.data) {
                      await acknowledgeGhostSyncEvents(ghostIds);
                      if (!aiRest.data.offer_rest || (aiRest.data.suggested_minutes ?? 0) <= 0) {
                        suggestedMins = 0;
                      } else {
                        const allowLong = telemetryAfterDone.minutesSinceLongBreak >= 90 && newlyLoggedMinutes >= 15;
                        const maxCap = allowLong ? 30 : 10;
                        suggestedMins = Math.min(
                          maxCap,
                          Math.max(1, Math.round(aiRest.data.suggested_minutes))
                        );
                        if (aiRest.data.effort_recognition) {
                          effortRecognition = stripEmojis(aiRest.data.effort_recognition);
                        }
                        if (aiRest.data.system_dialogue) {
                          dialogue = stripEmojis(aiRest.data.system_dialogue);
                        }
                        isLongBreakAdvice = allowLong && Boolean(aiRest.data.is_long_break);
                        biologicalNote = aiRest.data.biological_note
                          ? stripEmojis(aiRest.data.biological_note)
                          : null;
                      }
                    }
                  }
                }
              } finally {
                if (myGen === activeAiCallGen && get().isAiBusy) {
                  set({ isAiBusy: false });
                }
              }
            }

            if (suggestedMins > 0) {
              nextPendingRestOffer = {
                suggestedMinutes: suggestedMins,
                effortRecognition,
                dialogue,
                isLongBreakAdvice,
                isShiftEnd: false,
                biologicalNote,
              };
              nextStation = 'rest_prompt';
            }
          }
          await platformBridge.syncWidgetState('idle_pending');
        }

        const snapshot: ActionSnapshot = {
          id: createId(),
          timestamp: now,
          actionType: 'swipe_done',
          restoredStation: state.currentStation,
          previousActiveTask: { ...activeTask },
          previousHiddenQueueSnapshot: state.tasks
            .filter((t) => t.sessionId === activeTask.sessionId && t.status === 'hidden_queue')
            .map((t) => ({ ...t })),
          previousBacklogSnapshot: null,
          previousTreeChildrenIds: [],
          previousTimerState: stoppedTimerState,
          previousRestAgreedMinutes: state.pendingRestOffer?.suggestedMinutes ?? null,
          previousProjectState: linkedProject ? { ...linkedProject } : null,
          previousStrikeState: null,
          previousDeferralUntil: activeTask.deferralUntil,
          createdProjectFollowUpId,
          createdRestTimerId,
          previousParentStates,
          previousPomodoroCycleBaselineMs: state.pomodoroCycleBaselineMs,
          previousRestOffer: state.pendingRestOffer ? { ...state.pendingRestOffer } : null,
        };

        let nextDialogue: string | null = null;
        let nextDialogueTaskId: string | null = null;
        const nextSilentEvents = [...(get().silentSystemEvents ?? [])];
        const shouldFetchAiQuickSwipeNudge =
          quickSwipeCheck.trigger && nextStation !== 'rest_active' && !state.isOfflineDumbMode;

        if (quickSwipeCheck.trigger && nextStation !== 'rest_active') {
          // Always show an immediate honest nudge (both offline AND online while quick_swipe_eval loads);
          // if online AI returns a sharper reply, it upgrades this line cleanly, and on silent failure this stays visible.
          nextDialogue = translate(state.settings.uiLanguage, 'store.quickSwipeNudge');
          nextDialogueTaskId = nextTask?.id ?? null;
          nextSilentEvents.push({
            kind: 'rapid_unverified_completion',
            summary: `User marked "${activeTask.title}" (est. ${activeTask.estimatedMinutes}m) done almost instantly without verified timer work (rapid count: ${quickSwipeCheck.nextConsecutiveCount}). Break blocked and reality-check nudge shown.`,
            timestamp: now,
          });
        } else if (nextPendingRestOffer?.dialogue) {
          nextDialogue = stripInternalMemoryTags(nextPendingRestOffer.dialogue);
          nextDialogueTaskId = nextTask?.id ?? null;
        }

        if (undoToastTimeout) clearTimeout(undoToastTimeout);
        undoToastTimeout = setTimeout(() => {
          set({ undoToastVisible: false });
        }, 4500);

        set({
          tasks: finalTasks,
          timerSessions: updatedTimers,
          activeTimerId: null,
          pomodoroExtraMinutes: 0,
          pomodoroCycleBaselineMs: 0,
          activeRestTimerId,
          activeProjects: updatedProject
            ? state.activeProjects.map((p) => (p.id === updatedProject.id ? updatedProject : p))
            : state.activeProjects,
          memory: nextMemory,
          pendingRestOffer: nextPendingRestOffer,
          consecutiveTasksSinceBreak: finalConsecutiveTasks,
          consecutiveQuickSwipesNoTimer: quickSwipeCheck.nextConsecutiveCount,
          silentSystemEvents: nextSilentEvents.slice(-20),
          lastDialogue: nextDialogue,
          lastDialogueTaskId: nextDialogueTaskId,
          undoStack: pushUndoSnapshot(state.undoStack, snapshot),
          undoToastVisible: true,
          undoToastMessage: activeTask.title,
          redlineBlockedBanner: false,
          redlineBlockedTaskId: null,
          currentStation: nextStation,
          lastActiveInteractionAt: now,
        });
        broadcastChange('swipe_done');

        // When online, ask Void AI to generate a personalized, human quick-swipe reality check grounded in live clock & timer
        if (shouldFetchAiQuickSwipeNudge) {
          const targetNextId = nextTask?.id ?? null;
          const wallClockSeconds = activeTask.shownOnScreenAt
            ? Math.max(0, Math.round((now - activeTask.shownOnScreenAt) / 1000))
            : 0;
          const taskCreatedSecondsAgo = Math.max(0, Math.round((now - activeTask.createdAt) / 1000));
          const totalTimerSeconds = Math.max(0, Math.round(totalTaskTimerMs / 1000));
          void (async () => {
            try {
              const cur = get();
              if (cur.isAiBusy) return;
              const { systemPrompt } = await buildCurrentPromptContext(
                cur,
                cur.currentSession?.batteryStart ?? 50,
                'quick_swipe_eval',
                activeTask.title
              );
              const aiRes = await invokeVoidCatAI<QuickSwipeEvalResponse>({
                settings: cur.settings,
                systemInstruction: systemPrompt,
                userPrompt: JSON.stringify({
                  mode: 'quick_swipe_eval',
                  live_local_clock: buildCompactLiveClockContext(
                    Date.now(),
                    cur.settings.uiLanguage,
                    activeTask.title
                  ),
                  completed_task_title: activeTask.title,
                  reply_language_rule: buildReplyLanguageDirective(
                    activeTask.title,
                    cur.settings.uiLanguage
                  ),
                  estimated_minutes: activeTask.estimatedMinutes,
                  wall_clock_seconds: wallClockSeconds,
                  task_created_seconds_ago: taskCreatedSecondsAgo,
                  used_timer: usedTimerOnTask,
                  total_timer_seconds: totalTimerSeconds,
                  verified_timer_minutes: newlyLoggedMinutes,
                  consecutive_quick_swipes: quickSwipeCheck.nextConsecutiveCount,
                  next_task_title: nextTask?.title ?? null,
                }),
                validate: (obj) =>
                  typeof obj.system_dialogue === 'string' && obj.system_dialogue.trim().length > 0,
              });
              if (aiRes.ok && aiRes.data?.system_dialogue) {
                const after = get();
                const currentActiveId = after.getActiveTask()?.id ?? null;
                const stillOnExpectedView =
                  !after.catPopupOpen &&
                  (after.currentStation === 'zen_tunnel' || after.currentStation === 'queue_clear') &&
                  currentActiveId === targetNextId;
                if (stillOnExpectedView) {
                  set({
                    lastDialogue: stripInternalMemoryTags(stripEmojis(aiRes.data.system_dialogue)),
                    lastDialogueTaskId: targetNextId,
                  });
                }
              }
            } catch {
              // Silent fail: never leak AI errors or canned defaults on background quick-swipe comment
            }
          })();
        }
      },

      swipeLeftVoid: async () => {
        const state = get();
        const activeTask = state.getActiveTask();
        if (!activeTask) return 'voided';

        if (isCriticalDescendant(activeTask, state.tasks)) {
          playVoidSoundCue(state.settings.soundEffectsEnabled, 'redline');
          set({
            redlineBlockedBanner: true,
            redlineBlockedTaskId: activeTask.id,
            lastActiveInteractionAt: Date.now(),
          });
          return 'redline_blocked';
        }

        platformBridge.cancelTaskReminder?.(activeTask.id);
        playVoidSoundCue(state.settings.soundEffectsEnabled, 'void');
        const now = Date.now();

        let updatedTimers = state.timerSessions;
        let stoppedTimerState: Partial<TimerSession> | null = null;
        if (state.activeTimerId) {
          void stopForegroundTimer();
          const running = state.timerSessions.find((t) => t.id === state.activeTimerId);
          if (running) {
            stoppedTimerState = { ...running };
            const closed: TimerSession = {
              ...running,
              pausedAt: null,
              workStoppedAt: now,
            };
            await db.timerSessions.put(closed);
            updatedTimers = state.timerSessions.map((t) => (t.id === closed.id ? closed : t));
          }
        }

        let nextSession = state.currentSession;
        if (state.skippedLongBreakAt && nextSession && !nextSession.skippedLongBreakCrash) {
          nextSession = { ...nextSession, skippedLongBreakCrash: true };
          await db.dailySessions.put(nextSession);
        }

        const prevStrike = (await db.strikeCounters.get(activeTask.normalizedKey)) ?? null;
        const nextStrike = {
          normalizedKey: activeTask.normalizedKey,
          priority: activeTask.priority,
          consecutiveDrops: (prevStrike?.consecutiveDrops ?? 0) + 1,
          lastUpdatedAt: now,
          day3PromptShown: prevStrike?.day3PromptShown ?? false,
        };
        await db.strikeCounters.put(nextStrike);

        const { updatedTasks: resolvedVoidTasks, closedAncestors } = resolveChildVoiding({
          voidedTaskId: activeTask.id,
          allTasks: state.tasks,
          nowMs: now,
        });
        const previousParentStates =
          closedAncestors.length > 0
            ? state.tasks
                .filter((t) => closedAncestors.includes(t.id))
                .map((t) => ({ ...t }))
            : null;

        const snapshot: ActionSnapshot = {
          id: createId(),
          timestamp: now,
          actionType: 'swipe_void',
          restoredStation: 'zen_tunnel',
          previousActiveTask: { ...activeTask },
          previousHiddenQueueSnapshot: state.tasks
            .filter((t) => t.sessionId === activeTask.sessionId && t.status === 'hidden_queue')
            .map((t) => ({ ...t })),
          previousBacklogSnapshot: null,
          previousTreeChildrenIds: [],
          previousTimerState: stoppedTimerState,
          previousRestAgreedMinutes: null,
          previousProjectState: null,
          previousStrikeState: prevStrike,
          createdStrikeKey: prevStrike ? null : activeTask.normalizedKey,
          previousDeferralUntil: activeTask.deferralUntil,
          previousParentStates,
          previousPomodoroCycleBaselineMs: state.pomodoroCycleBaselineMs,
        };

        const sessionTasks = resolvedVoidTasks.filter((t) => t.sessionId === activeTask.sessionId);
        const otherTasks = resolvedVoidTasks.filter((t) => t.sessionId !== activeTask.sessionId);
        const { nextTask, updatedTasks: promoted } = promoteNextActiveTask(
          sessionTasks,
          state.currentSession?.batteryStart ?? 50,
          now,
          activeTask.parentTaskId
        );
        await db.tasks.bulkPut(promoted);

        if (undoToastTimeout) clearTimeout(undoToastTimeout);
        undoToastTimeout = setTimeout(() => set({ undoToastVisible: false }), 4500);

        set({
          currentSession: nextSession,
          tasks: [...otherTasks, ...promoted],
          timerSessions: updatedTimers,
          activeTimerId: null,
          pomodoroExtraMinutes: 0,
          pomodoroCycleBaselineMs: 0,
          pendingRestOffer: null,
          undoStack: pushUndoSnapshot(state.undoStack, snapshot),
          undoToastVisible: true,
          undoToastMessage: activeTask.title,
          redlineBlockedBanner: false,
          redlineBlockedTaskId: null,
          lastDialogue: null,
          lastDialogueTaskId: null,
          currentStation: nextTask ? 'zen_tunnel' : 'queue_clear',
          lastActiveInteractionAt: now,
        });
        broadcastChange('swipe_void');
        return 'voided';
      },

      forceRemoveCriticalTask: async (reason) => {
        const state = get();
        const activeTask = state.getActiveTask();
        if (!activeTask) return;
        platformBridge.cancelTaskReminder?.(activeTask.id);
        playVoidSoundCue(state.settings.soundEffectsEnabled, 'void');
        const now = Date.now();

        let updatedTimers = state.timerSessions;
        let stoppedTimerState: Partial<TimerSession> | null = null;
        if (state.activeTimerId) {
          void stopForegroundTimer();
          const running = state.timerSessions.find((t) => t.id === state.activeTimerId);
          if (running) {
            stoppedTimerState = { ...running };
            const closed: TimerSession = { ...running, pausedAt: null, workStoppedAt: now };
            await db.timerSessions.put(closed);
            updatedTimers = state.timerSessions.map((t) => (t.id === closed.id ? closed : t));
          }
        }

        const { updatedTasks: resolvedVoidTasks, closedAncestors } = resolveChildVoiding({
          voidedTaskId: activeTask.id,
          allTasks: state.tasks,
          nowMs: now,
        });
        const previousParentStates =
          closedAncestors.length > 0
            ? state.tasks
                .filter((t) => closedAncestors.includes(t.id))
                .map((t) => ({ ...t }))
            : null;

        const snapshot: ActionSnapshot = {
          id: createId(),
          timestamp: now,
          actionType: 'critical_removal',
          restoredStation: 'zen_tunnel',
          previousActiveTask: { ...activeTask },
          previousHiddenQueueSnapshot: state.tasks
            .filter((t) => t.sessionId === activeTask.sessionId && t.status === 'hidden_queue')
            .map((t) => ({ ...t })),
          previousBacklogSnapshot: null,
          previousTreeChildrenIds: [],
          previousTimerState: stoppedTimerState,
          previousRestAgreedMinutes: null,
          previousProjectState: null,
          previousStrikeState: null,
          previousDeferralUntil: activeTask.deferralUntil,
          previousParentStates,
          previousPomodoroCycleBaselineMs: state.pomodoroCycleBaselineMs,
        };

        const sessionTasks = resolvedVoidTasks.filter((t) => t.sessionId === activeTask.sessionId);
        const otherTasks = resolvedVoidTasks.filter((t) => t.sessionId !== activeTask.sessionId);
        const { nextTask, updatedTasks: promoted } = promoteNextActiveTask(
          sessionTasks,
          state.currentSession?.batteryStart ?? 50,
          now,
          activeTask.parentTaskId
        );
        await db.tasks.bulkPut(promoted);
        await queueGhostSyncEvent({
          type: 'critical_manual_removal',
          taskId: activeTask.id,
          title: activeTask.title,
          reason: reason?.trim() || 'user_confirmed',
        });

        const cleanReason = reason?.trim() ?? '';
        const silentRemovalSummary = cleanReason
          ? `Consciously removed CRITICAL task "${activeTask.title}". Reason: ${cleanReason}`
          : `Consciously removed CRITICAL task "${activeTask.title}".`;
        const nextSilentEvents = [
          ...(state.silentSystemEvents ?? []),
          { kind: 'critical_removal', summary: silentRemovalSummary, timestamp: now },
        ].slice(-20);

        if (undoToastTimeout) clearTimeout(undoToastTimeout);
        undoToastTimeout = setTimeout(() => set({ undoToastVisible: false }), 4500);

        set({
          tasks: [...otherTasks, ...promoted],
          timerSessions: updatedTimers,
          activeTimerId: null,
          pendingRestOffer: null,
          silentSystemEvents: nextSilentEvents,
          undoStack: pushUndoSnapshot(state.undoStack, snapshot),
          undoToastVisible: true,
          undoToastMessage: activeTask.title,
          redlineBlockedBanner: false,
          redlineBlockedTaskId: null,
          lastDialogue: null,
          lastDialogueTaskId: null,
          catPopupOpen: false,
          currentStation: nextTask ? 'zen_tunnel' : 'queue_clear',
          lastActiveInteractionAt: now,
        });
        broadcastChange('critical_removal');

        // Silent background Void memory extraction (never injects fake user bubbles into visible chat)
        if (!state.isOfflineDumbMode && cleanReason) {
          void (async () => {
            try {
              const { systemPrompt, ghostIds } = await buildCurrentPromptContext(
                get(),
                state.currentSession?.batteryStart ?? 50,
                'cat_dispatch'
              );
              const aiRes = await invokeVoidCatAI<CatDispatchResponse>({
                settings: get().settings,
                systemInstruction: systemPrompt,
                userPrompt: JSON.stringify({
                  mode: 'cat_dispatch',
                  live_local_clock: buildCompactLiveClockContext(Date.now(), get().settings.uiLanguage, cleanReason),
                  user_message: `[SILENT_SYSTEM_TELEMETRY] User consciously removed CRITICAL task "${activeTask.title}". Reason: ${cleanReason}. Do NOT mutate tasks. Update core_memory_update ONLY if this reveals a genuinely enduring fact or dated reminder.`,
                  active_task: get().getActiveTask(),
                }),
              });
              if (aiRes.ok && aiRes.data) {
                await acknowledgeGhostSyncEvents(ghostIds);
                if (aiRes.data.core_memory_update) {
                  const curMem = get().memory;
                  const nextMem: CompactedStateMemory = {
                    ...curMem,
                    coreMemoryText: applyAndPruneCoreMemory(
                      curMem.coreMemoryText,
                      aiRes.data.core_memory_update,
                      curMem.manualMemoryLines,
                      get().settings.uiLanguage
                    ),
                  };
                  await db.compactedMemory.put(nextMem);
                  set({ memory: nextMem });
                }
                const replyText = stripInternalMemoryTags(stripEmojis(aiRes.data.system_dialogue || ''));
                if (replyText) {
                  const activeAfter = get().getActiveTask();
                  set({
                    lastDialogue: replyText,
                    lastDialogueTaskId: activeAfter?.id ?? null,
                  });
                }
              }
            } catch {
              // Non-blocking
            }
          })();
        }
      },

      swipeDownShred: async () => {
        const state = get();
        if (state.isAiBusy) return 'manual_needed';
        const activeTask = state.getActiveTask();
        if (!activeTask) return 'manual_needed';
        playVoidSoundCue(state.settings.soundEffectsEnabled, 'shred');

        if (state.isOfflineDumbMode) {
          set({ catPopupOpen: true, catPopupInitialTool: 'shred' });
          return 'manual_needed';
        }
        if (!tryAcquireCrossTabAiLock(TAB_ID)) {
          set({ catPopupOpen: true, catPopupInitialTool: 'shred' });
          return 'manual_needed';
        }

        const myGen = ++activeAiCallGen;
        const myCancelEpoch = getAiCancelEpoch();
        set({ isAiBusy: true, catEyeState: 'thinking' });
        try {
          const { systemPrompt, ghostIds } = await buildCurrentPromptContext(
            get(),
            state.currentSession?.batteryStart ?? 50,
            'grinder'
          );
          if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch()) {
            return 'manual_needed';
          }
          const ancestorTitles = getAncestorTitles(activeTask, state.tasks);
          const res = await invokeVoidCatAI<GrinderResponse>({
            settings: state.settings,
            systemInstruction: systemPrompt,
            userPrompt: JSON.stringify({
              mode: 'grinder',
              live_local_clock: buildCompactLiveClockContext(Date.now(), state.settings.uiLanguage, activeTask.title),
              battery_percent: state.currentSession?.batteryStart ?? 50,
              parent_task_id: activeTask.id,
              task_title: activeTask.title,
              ancestor_titles: ancestorTitles,
              priority: activeTask.priority,
              estimated_minutes: activeTask.estimatedMinutes,
            }),
            validate: (obj) => Array.isArray(obj.chunked_steps) && obj.chunked_steps.length > 0,
          });
          if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch() || res.errorKind === 'cancelled') {
            return 'manual_needed';
          }

          if (!res.ok || !res.data) {
            const errKind = res.errorKind ?? 'network_timeout';
            scheduleAiErrorAutoClear(() => set({ lastAiErrorMessage: null }));
            set({
              isAiBusy: false,
              ...(errKind === 'offline' ? { isOfflineDumbMode: true } : {}),
              catEyeState: errKind === 'offline' ? 'offline' : 'ready',
              lastAiErrorKind: errKind,
              lastAiErrorMessage: getLocalizedErrorMessage(state.settings.uiLanguage, errKind),
              catPopupOpen: true,
              catPopupInitialTool: 'shred',
            });
            return 'manual_needed';
          }

          await acknowledgeGhostSyncEvents(ghostIds);
          if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch()) {
            return 'manual_needed';
          }
          const now = Date.now();
          const { updatedParent, children } = createShreddedChildren(
            activeTask,
            res.data.chunked_steps.map((s) => ({
              title: stripInternalMemoryTags(stripEmojis(s.title)),
              estimatedMinutes: s.estimated_minutes,
              chunkOrder: s.chunk_order,
            })),
            now
          );
          if (children[0]) {
            children[0] = { ...children[0], shownOnScreenAt: now };
          }

          let nextTimers = state.timerSessions;
          let prevTimerSnapshot: Partial<TimerSession> | null = null;
          if (state.activeTimerId && children[0]) {
            const running = state.timerSessions.find((t) => t.id === state.activeTimerId);
            if (running && running.taskId === activeTask.id) {
              prevTimerSnapshot = { ...running };
              const transferred: TimerSession = { ...running, taskId: children[0].id };
              await db.timerSessions.put(transferred);
              nextTimers = state.timerSessions.map((t) =>
                t.id === transferred.id ? transferred : t
              );
            }
          }

          const snapshot: ActionSnapshot = {
            id: createId(),
            timestamp: now,
            actionType: 'swipe_shred',
            restoredStation: 'zen_tunnel',
            previousActiveTask: { ...activeTask },
            previousHiddenQueueSnapshot: null,
            previousBacklogSnapshot: null,
            previousTreeChildrenIds: children.map((c) => c.id),
            previousTimerState: prevTimerSnapshot,
            previousRestAgreedMinutes: null,
            previousProjectState: null,
            previousStrikeState: null,
            previousDeferralUntil: activeTask.deferralUntil,
          };

          const freshStateAfterShred = get();
          const nextTasks = [
            ...freshStateAfterShred.tasks.map((t) => (t.id === updatedParent.id ? updatedParent : t)),
            ...children,
          ];
          await db.tasks.bulkPut([updatedParent, ...children]);

          if (undoToastTimeout) clearTimeout(undoToastTimeout);
          undoToastTimeout = setTimeout(() => set({ undoToastVisible: false }), 4500);

          const shredDialogue = stripEmojis(res.data.system_dialogue || '');
          const prevChat = get().chatMessages;
          const prevLastVoid = [...prevChat].reverse().find((m) => m.role === 'void');
          const isDuplicateShredMsg = Boolean(
            shredDialogue &&
              prevLastVoid &&
              prevLastVoid.text.trim() === shredDialogue.trim()
          );
          const shredChat: VoidChatMessage[] =
            shredDialogue && !isDuplicateShredMsg
              ? [
                  ...prevChat,
                  {
                    id: createId(),
                    role: 'void' as const,
                    text: shredDialogue,
                    timestamp: now,
                    animate: false,
                  },
                ].slice(-60)
              : prevChat;

          set({
            isAiBusy: false,
            catEyeState: 'ready',
            lastAiErrorKind: null,
            lastAiErrorMessage: null,
            tasks: nextTasks,
            timerSessions: nextTimers,
            pendingRestOffer: null,
            lastDialogue: shredDialogue,
            lastDialogueTaskId: children[0]?.id ?? null,
            chatMessages: shredChat,
            redlineBlockedBanner: false,
            redlineBlockedTaskId: null,
            undoStack: pushUndoSnapshot(get().undoStack, snapshot),
            undoToastVisible: true,
            undoToastMessage: activeTask.title,
            lastActiveInteractionAt: now,
          });
          broadcastChange('swipe_shred');
          return 'shredded';
        } finally {
          releaseCrossTabAiLock(TAB_ID);
          if (myGen === activeAiCallGen && get().isAiBusy) {
            set({ isAiBusy: false });
          }
        }
      },

      sendCatMessage: async (userMessage) => {
        const cleanMsg = userMessage.trim();
        if (!cleanMsg) return;
        const state = get();
        if (state.isAiBusy) return;
        const lang = state.settings.uiLanguage;
        const activeTask = state.getActiveTask();
        const activeRest = state.getActiveRestTimer();
        const hiddenQueue = state.tasks.filter(
          (t) =>
            t.status === 'hidden_queue' &&
            (!state.activeSessionId || t.sessionId === state.activeSessionId)
        );
        const now = Date.now();

        const userChatItem: VoidChatMessage = {
          id: createId(),
          role: 'user',
          text: cleanMsg,
          timestamp: now,
          animate: false,
        };

        // Respect intentional Offline Mode / current offline state: reply cleanly with manual card controls
        // without slow network stalls or unexpected server env-key calls. Reconnect button remains explicit above.
        if (state.isOfflineDumbMode) {
          const voidOfflineReply: VoidChatMessage = {
            id: createId(),
            role: 'void',
            text: translate(lang, 'catPopup.offlineHint'),
            timestamp: now,
            animate: false,
          };
          set({
            catEyeState: 'offline',
            chatMessages: capChatMessages(
              [
                ...state.chatMessages.map((m) => (m.animate ? { ...m, animate: false } : m)),
                userChatItem,
                voidOfflineReply,
              ],
              80
            ),
            lastActiveInteractionAt: now,
          });
          return;
        }
        if (!tryAcquireCrossTabAiLock(TAB_ID)) {
          set({
            lastAiErrorKind: 'quota_or_rate_limit',
            lastAiErrorMessage: translate(lang, 'errors.quotaOrRateLimit'),
          });
          return;
        }

        const myGen = ++activeAiCallGen;
        const myCancelEpoch = getAiCancelEpoch();
        set({
          isAiBusy: true,
          catEyeState: 'thinking',
          pendingDeferralOffer: null,
          pendingEscapeCheck: null,
          chatMessages: capChatMessages(
            [
              ...state.chatMessages.map((m) => (m.animate ? { ...m, animate: false } : m)),
              userChatItem,
            ],
            80
          ),
          lastActiveInteractionAt: now,
        });
        try {
        const { systemPrompt, ghostIds } = await buildCurrentPromptContext(
          get(),
          state.currentSession?.batteryStart ?? 50,
          'cat_dispatch',
          cleanMsg
        );
        if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch()) return;
        const allRecent = get().chatMessages;
        const memEpoch = get().memory.memoryEpochAt ?? 0;
        const priorMessagesRaw =
          allRecent.length > 0 &&
          allRecent[allRecent.length - 1].role === 'user' &&
          allRecent[allRecent.length - 1].text === cleanMsg
            ? allRecent.slice(0, -1)
            : allRecent;
        const priorMessages =
          memEpoch > 0
            ? priorMessagesRaw.filter((m) => m.timestamp >= memEpoch)
            : priorMessagesRaw;
        const previousChatTurns = priorMessages
          .slice(-6)
          .map((m) => ({ role: m.role, text: m.text }));
        const sessionTel = getActiveDailyTelemetry(
          state.currentSession,
          state.tasks,
          state.timerSessions
        );
        const chatLoopSignal = computeSessionChatLoopSignal({
          chatMessages: allRecent,
          sessionStartedAt: state.currentSession?.startedAt ?? null,
          verifiedDeepWorkMinutes: sessionTel.deepWorkMinutes,
          rootDoneCount: sessionTel.rootDoneCount,
          hasActiveWorkTimer: Boolean(state.activeTimerId),
        });
        const res = await invokeVoidCatAI<CatDispatchResponse>({
          settings: state.settings,
          systemInstruction: systemPrompt,
          userPrompt: JSON.stringify({
            mode: 'cat_dispatch',
            live_local_clock: buildCompactLiveClockContext(now, lang, cleanMsg),
            battery_percent: state.currentSession?.batteryStart ?? 50,
            current_station: state.currentStation,
            user_message: cleanMsg,
            reply_language_rule: buildReplyLanguageDirective(cleanMsg, lang),
            previous_chat_turns: previousChatTurns,
            session_action_vs_chat: {
              user_turns: chatLoopSignal.userTurnsThisSession,
              verified_work_min: chatLoopSignal.verifiedDeepWorkMinutes,
              root_done: chatLoopSignal.rootDoneCount,
              analysis_loop_signal: chatLoopSignal.analysisWithoutActionSignal,
            },
            active_task: activeTask
              ? {
                  id: activeTask.id,
                  title: activeTask.title,
                  priority: activeTask.priority,
                  estimated_minutes: activeTask.estimatedMinutes,
                }
              : null,
            hidden_queue_preview: hiddenQueue.slice(0, 6).map((t) => ({
              id: t.id,
              title: t.title,
              priority: t.priority,
            })),
            active_rest_minutes:
              activeRest?.restAgreedMinutes ?? state.pendingRestOffer?.suggestedMinutes ?? null,
            ghost_queue_count: state.midDayDumpCount,
          }),
          validate: (obj) => {
            const rec = obj as unknown as Record<string, unknown>;
            const hasText = extractSafeAiDialogue(rec).length > 0;
            const hasMutations = Array.isArray(rec.task_mutations) && rec.task_mutations.length > 0;
            const hasActions = Array.isArray(rec.suggested_actions) && rec.suggested_actions.length > 0;
            return hasText || hasMutations || hasActions;
          },
        });

        if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch() || res.errorKind === 'cancelled') {
          return;
        }
        if (!res.ok || !res.data) {
          const errKind = res.errorKind ?? 'network_timeout';
          const localizedErr = getLocalizedErrorMessage(lang, errKind);
          scheduleAiErrorAutoClear(() => set({ lastAiErrorMessage: null }));
          set({
            isAiBusy: false,
            ...(errKind === 'offline' ? { isOfflineDumbMode: true } : {}),
            catEyeState: errKind === 'offline' ? 'offline' : 'ready',
            lastAiErrorKind: errKind,
            lastAiErrorMessage: localizedErr,
            chatMessages: capChatMessages(
              [
                ...get().chatMessages,
                {
                  id: createId(),
                  role: 'void' as const,
                  text: localizedErr,
                  timestamp: Date.now(),
                  animate: false,
                },
              ],
              80
            ),
          });
          return;
        }

        await acknowledgeGhostSyncEvents(ghostIds);
        const fresh = get();
        const freshLang = fresh.settings.uiLanguage;
        const freshActiveTask = fresh.getActiveTask();
        const freshActiveRest = fresh.getActiveRestTimer();
        const freshHiddenQueue = fresh.tasks.filter(
          (t) =>
            t.status === 'hidden_queue' &&
            (!fresh.activeSessionId || t.sessionId === fresh.activeSessionId)
        );
        const d = res.data;
        const dialogue = sanitizeLeakedVoidTerms(
          extractSafeAiDialogue(
            d as unknown as Record<string, unknown>,
            translate(freshLang, 'catPopup.readySubtitle')
          ),
          freshLang
        );
        let suggestedActions: SuggestedVoidAction[] = Array.isArray(d.suggested_actions)
          ? d.suggested_actions
              .filter((a) => a && typeof a.kind === 'string' && typeof a.label === 'string')
              .map((a) => {
                // Never misroute a normal rest/break suggestion into Urge Surfing
                let normalizedKind = a.kind;
                if (normalizedKind === 'harm_reduction_break' && d.intent !== 'urge_surfing') {
                  normalizedKind = 'start_rest';
                }
                return {
                  ...a,
                  kind: normalizedKind,
                  id: a.id || createId(),
                  label: stripEmojis(a.label),
                  task_title: a.task_title ? stripEmojis(a.task_title) : null,
                  urge_title: a.urge_title ? stripEmojis(a.urge_title) : null,
                  replacement_action: a.replacement_action
                    ? stripEmojis(a.replacement_action)
                    : null,
                  reason: a.reason ? stripEmojis(a.reason) : null,
                };
              })
          : [];

        // Deterministically strip unsolicited `start_rest` chips (e.g. on "I have a headache")
        // unless the user explicitly asked to rest/nap OR earned real sustained focus (>=25m).
        const userAskedForRest =
          /(استراحت|بریک|چرت|بخواب|خواب|مکث|وقفه|rest|break|nap|sleep|pause|راحة|قيلولة|نوم|mola|uyku|descanso|siesta|pause|repos|pausa|ruhe|schlaf|перерыв|отдых|сон|休息|睡觉|休憩|휴식|आराम)/i.test(
            cleanMsg
          );
        const liveTelemetry = getActiveDailyTelemetry(fresh.currentSession, fresh.tasks, fresh.timerSessions);
        if (!userAskedForRest && liveTelemetry.deepWorkMinutes < 25) {
          suggestedActions = suggestedActions.filter((a) => a.kind !== 'start_rest');
        }

        // Synthesize explicit preview-and-confirm action when urge_surfing is returned
        if (
          d.intent === 'urge_surfing' &&
          d.urge_surfing?.activate_10m_wave_timer &&
          !suggestedActions.some(
            (a) => a.kind === 'urge_pause' || a.kind === 'harm_reduction_break'
          )
        ) {
          const mins = d.urge_surfing.suggested_minutes ?? 10;
          suggestedActions.push({
            id: createId(),
            kind: 'urge_pause',
            label: translate(freshLang, 'catPopup.actionStartUrge', { min: mins }),
            duration_minutes: mins,
            urge_title: d.urge_surfing.urge_title ? stripEmojis(d.urge_surfing.urge_title) : null,
            replacement_action: d.urge_surfing.replacement_action_suggestion
              ? stripEmojis(d.urge_surfing.replacement_action_suggestion)
              : null,
          });
        }

        // Persist one-time Urge Pause explanation flag so Void explains it only once ever
        const offeredUrgeAction = suggestedActions.some(
          (a) => a.kind === 'urge_pause' || a.kind === 'harm_reduction_break'
        );
        if (offeredUrgeAction && !get().memory.urgeSurfingExplained) {
          const memWithFlag = { ...get().memory, urgeSurfingExplained: true };
          await db.compactedMemory.put(memWithFlag);
          set({ memory: memWithFlag });
        }

        if (
          (d.intent === 'critical_removal' || d.critical_removal?.allowed) &&
          freshActiveTask &&
          isCriticalDescendant(freshActiveTask, get().tasks) &&
          !suggestedActions.some((a) => a.kind === 'remove_critical')
        ) {
          suggestedActions.push({
            id: createId(),
            kind: 'remove_critical',
            label: translate(freshLang, 'catPopup.actionRemoveCritical'),
            reason: d.critical_removal?.reason ? stripEmojis(d.critical_removal.reason) : cleanMsg,
          });
        }

        if (
          d.intent === 'emergency_freeze' &&
          d.emergency_freeze?.triggered &&
          !suggestedActions.some((a) => a.kind === 'emergency_freeze')
        ) {
          suggestedActions.push({
            id: createId(),
            kind: 'emergency_freeze',
            label: translate(freshLang, 'catPopup.actionEmergencyFreeze'),
            reason: stripEmojis(d.emergency_freeze.short_factual_reason || cleanMsg.slice(0, 40)),
          });
        }

        const voidReplyItem: VoidChatMessage = {
          id: createId(),
          role: 'void',
          text: dialogue,
          timestamp: Date.now(),
          animate: true,
          suggestedActions: suggestedActions.length > 0 ? suggestedActions : undefined,
        };

        // Apply any durable memory updates from Void (both structured entries and living coreMemoryText)
        if (
          (Array.isArray(d.memory_updates) && d.memory_updates.length > 0) ||
          d.core_memory_update
        ) {
          let updatedMem = applyMemoryUpdatesToMemory(get().memory, d.memory_updates);
          if (d.core_memory_update) {
            updatedMem = {
              ...updatedMem,
              coreMemoryText: applyAndPruneCoreMemory(
                updatedMem.coreMemoryText,
                d.core_memory_update,
                updatedMem.manualMemoryLines,
                get().settings.uiLanguage
              ),
            };
          }
          await db.compactedMemory.put(updatedMem);
          syncMemoryRemindersToPlatform(updatedMem.coreMemoryText, Date.now());
          set({ memory: updatedMem });
        }

        // Track negotiate / minimalist trap repetitions ONLY on genuine negotiation/avoidance (never on clarifying chat)
        const hasTaskNegotiationOp =
          (Array.isArray(d.task_mutations) && d.task_mutations.length > 0) ||
          Boolean(d.deferral?.accepted) ||
          Boolean(d.rest_negotiation?.approved_rest_minutes);
        if (
          freshActiveTask &&
          (d.intent === 'minimalist_trap_warning' ||
            (d.intent === 'negotiate' && hasTaskNegotiationOp))
        ) {
          const prevNeg = (await db.negotiateTrackers.get(freshActiveTask.normalizedKey)) ?? null;
          await db.negotiateTrackers.put({
            projectOrTaskKey: freshActiveTask.normalizedKey,
            consecutiveOpenOnlyDays: (prevNeg?.consecutiveOpenOnlyDays ?? 0) + 1,
            lastUpdatedAt: Date.now(),
          });
        }

        // Pre-compute sanitized task mutations & mid-day queue items before undo handling
        // so a stray hallucinated trigger_undo_snapshot=true can never drop card creation.
        const awaitingTaskReply =
          !freshActiveTask &&
          (fresh.currentStation === 'queue_clear' || fresh.currentStation === 'boot_dump');
        const filteredSanitized = filterUnsolicitedChatMutations({
          mutations: sanitizeRawTaskMutations(d.task_mutations),
          intent: d.intent,
          userMessage: cleanMsg,
          activeTask: freshActiveTask,
          awaitingUserTaskInput: awaitingTaskReply,
        });
        // Filter out wrong-script hallucinated task creations (e.g. English task leaked into pure Persian prompt)
        const scriptFiltered = filteredSanitized.filter((m) => {
          if (
            (m.op === 'add_and_activate' ||
              m.op === 'add_to_queue' ||
              m.op === 'replace_active' ||
              m.op === 'schedule_task') &&
            isWrongScriptHallucinatedTask(m.title, cleanMsg)
          ) {
            return false;
          }
          return true;
        });

        const msgClockSchedule = extractExplicitClockScheduleFromMessage(cleanMsg, Date.now());
        const deferralFallbackMs = (() => {
          const fromAiDeferral = resolveDeferralTimestampMs({
            deferUntilIso: d.deferral?.defer_until_iso,
            deferMinutes: d.deferral?.suggested_defer_minutes,
            nowMs: Date.now(),
          });
          if (typeof fromAiDeferral === 'number' && fromAiDeferral > Date.now()) {
            return { triggerAtMs: fromAiDeferral, iso: d.deferral?.defer_until_iso ?? undefined };
          }
          return msgClockSchedule;
        })();

        const createMutCount = scriptFiltered.filter(
          (m) => m.op === 'add_and_activate' || m.op === 'add_to_queue' || m.op === 'replace_active'
        ).length;

        // Per-item precision:
        // (1) If the item's own title contains a clock time (e.g. "چای بخورم (۱:۳۲)"), promote ONLY that item to schedule_task and strip "(۱:۳۲)".
        // (2) Only fall back to the whole-message timestamp when there is EXACTLY 1 creation mutation,
        //     so "الان میخوام لپ تاپ کار کنم ۱:۳۲ هم چای بخورم" never wrongly schedules the immediate laptop task!
        const promotedSanitized = scriptFiltered.map((m) => {
          if (
            (m.op === 'add_and_activate' || m.op === 'add_to_queue' || m.op === 'replace_active') &&
            !m.deferUntilIso &&
            !m.deferMinutes &&
            !m.deferUntilWake &&
            m.title
          ) {
            const titleSched = extractScheduleFromTaskTitle(m.title, Date.now());
            if (titleSched && titleSched.triggerAtMs > Date.now()) {
              return {
                ...m,
                op: 'schedule_task' as const,
                title: titleSched.cleanTitle,
                deferUntilIso: titleSched.iso,
                deferMinutes: null,
              };
            }
            if (createMutCount === 1 && deferralFallbackMs) {
              return {
                ...m,
                op: 'schedule_task' as const,
                deferUntilIso: deferralFallbackMs.iso ?? new Date(deferralFallbackMs.triggerAtMs).toISOString(),
                deferMinutes: null,
              };
            }
          }
          return m;
        });

        const reconciledDeleteSwap = reconcileDeleteWithOrphanedReplacementChip({
          mutations: promotedSanitized,
          suggestedActions,
          userMessage: cleanMsg,
        });
        const sanitized = reconciledDeleteSwap.mutations;
        if (reconciledDeleteSwap.promotedChipTitle) {
          suggestedActions = suggestedActions.filter(
            (a) =>
              !(
                (a.kind === 'add_task' || a.kind === 'replace_active') &&
                a.task_title &&
                normalizeTaskKey(a.task_title) === normalizeTaskKey(reconciledDeleteSwap.promotedChipTitle!)
              )
          );
          voidReplyItem.suggestedActions = suggestedActions.length > 0 ? suggestedActions : undefined;
        }
        const queuedMidDay =
          d.intent === 'mid_day_dump' && d.mid_day_queue && Array.isArray(d.mid_day_queue.queued_tasks)
            ? d.mid_day_queue.queued_tasks
                .filter(
                  (qt) =>
                    qt?.title &&
                    !isMetaPlaceholderTaskTitle(stripEmojis(qt.title)) &&
                    !isWrongScriptHallucinatedTask(stripEmojis(qt.title), cleanMsg)
                )
                .map((qt) => ({
                  title: stripEmojis(qt.title),
                  priority: resolveSafeTaskPriority(qt.priority, cleanMsg, undefined, stripEmojis(qt.title)),
                }))
            : [];
        const hasIncomingTaskOps = sanitized.length > 0 || queuedMidDay.length > 0;

        // Undo intent (strictly guarded against spurious trigger_undo_snapshot flags)
        if (
          shouldExecuteUndoFromDispatch({
            intent: d.intent,
            triggerUndoSnapshot: Boolean(d.trigger_undo_snapshot),
            userMessage: cleanMsg,
            hasIncomingTaskOps,
          })
        ) {
          await get().undoLastAction();
          set({
            isAiBusy: false,
            isOfflineDumbMode: false,
            catEyeState: 'ready',
            catPopupOpen: false,
            lastAiErrorKind: null,
            lastAiErrorMessage: null,
            lastDialogue: dialogue,
            chatMessages: capChatMessages([...get().chatMessages, voidReplyItem], 80),
          });
          return;
        }

        // Deferral handling: execute directly whenever the user already specified a time/date;
        // ONLY open the manual time-picker form when AI explicitly needs a picker (needs_time_picker=true or missing time)
        // and no defer_active/schedule_task mutation is already present.
        const rawMutOps = Array.isArray(d.task_mutations) ? d.task_mutations.map((m) => m?.op) : [];
        const hasDirectDeferMutation =
          rawMutOps.includes('defer_active') || rawMutOps.includes('schedule_task');
        let executedDirectDeferral = false;

        if (!hasDirectDeferMutation && d.intent === 'critical_deferral' && d.deferral?.accepted) {
          const resolvedDirect = resolveDeferralTimestampMs({
            deferUntilIso: d.deferral.defer_until_iso,
            deferMinutes: d.deferral.suggested_defer_minutes,
            nowMs: Date.now(),
          });
          const wantsPicker = Boolean(d.deferral.needs_time_picker) || d.deferral.execute_immediately === false;

          if (!wantsPicker && resolvedDirect !== null && freshActiveTask) {
            executedDirectDeferral = true;
            await get().deferCriticalTask(
              cleanMsg,
              typeof resolvedDirect === 'number' ? { untilMs: resolvedDirect } : 'next_wake_up'
            );
          } else {
            const validOptions = (d.deferral.remind_options ?? ['next_wake_up']).filter(
              (o): o is '+4_hours' | 'next_wake_up' => o === '+4_hours' || o === 'next_wake_up'
            );
            const suggestedMins =
              typeof d.deferral.suggested_defer_minutes === 'number' &&
              Number.isFinite(d.deferral.suggested_defer_minutes) &&
              d.deferral.suggested_defer_minutes >= 10
                ? Math.min(525_600, Math.round(d.deferral.suggested_defer_minutes))
                : undefined;
            set({
              pendingDeferralOffer: {
                reason: cleanMsg,
                options: validOptions.length ? validOptions : ['next_wake_up'],
                suggestedMinutes: suggestedMins,
              },
            });
          }
        }

        // Post-leisure intent -> mark currentSession so next return triggers Re-Entry Recalibration
        if (
          d.intent === 'post_leisure_intent' ||
          d.rest_negotiation?.post_leisure_recalibration_needed
        ) {
          const curSession = get().currentSession;
          if (curSession) {
            const updatedSession: DailySession = {
              ...curSession,
              postLeisureIntent: true,
            };
            await db.dailySessions.put(updatedSession);
            set({ currentSession: updatedSession });
          }
        }

        // Coaching focus / habit seed update
        if (d.coaching_focus_update) {
          const cleanFocus = stripEmojis(d.coaching_focus_update);
          const nextMem = applyMemoryUpdatesToMemory(
            {
              ...get().memory,
              optedInCoachingFocus: Array.from(
                new Set([...get().memory.optedInCoachingFocus, cleanFocus])
              ).slice(-5),
            },
            [{ op: 'add', tag: 'habit_seed', title: cleanFocus, permanent: true }]
          );
          await db.compactedMemory.put(nextMem);
          set({ memory: nextMem });
        }

        // Custom Style Override (requires one-time disclaimer)
        if (d.intent === 'custom_style_request' && d.style_override_proposal?.linguistic_tone_only) {
          const proposed = stripEmojis(d.style_override_proposal.linguistic_tone_only);
          if (!get().settings.customStyleDisclaimerAccepted) {
            set({
              isAiBusy: false,
              isOfflineDumbMode: false,
              catEyeState: 'ready',
              lastDialogue: dialogue,
              pendingStyleProposal: proposed,
              chatMessages: capChatMessages([...get().chatMessages, voidReplyItem], 80),
            });
            return;
          }
          await get().updateSettings({ customStyleOverride: proposed });
        }

        // Mid-day dump (with escape check support, safe priority enforcement & dedup against task_mutations)
        let appliedMidDayQueue = false;
        if (d.intent === 'mid_day_dump' && d.mid_day_queue) {
          const mutTitleKeys = new Set(
            sanitized
              .filter(
                (m) =>
                  m.title &&
                  (m.op === 'add_to_queue' ||
                    m.op === 'add_and_activate' ||
                    m.op === 'replace_active' ||
                    m.op === 'schedule_task')
              )
              .map((m) => normalizeTaskKey(m.title!))
              .filter(Boolean)
          );
          const queued = queuedMidDay.filter((qt) => !mutTitleKeys.has(normalizeTaskKey(qt.title)));
          if (d.mid_day_queue.require_escape_check && queued.length > 0) {
            set({
              pendingEscapeCheck: {
                question: stripEmojis(d.mid_day_queue.escape_check_question || dialogue),
                queuedTasks: queued,
              },
            });
          } else {
            for (const qt of queued) {
              const titleSched = extractScheduleFromTaskTitle(qt.title, Date.now());
              if (titleSched && titleSched.triggerAtMs > Date.now()) {
                await get().addReminder({
                  text: titleSched.cleanTitle,
                  triggerAtMs: titleSched.triggerAtMs,
                });
                appliedMidDayQueue = true;
              } else if (queued.length === 1 && sanitized.length === 0 && msgClockSchedule && msgClockSchedule.triggerAtMs > Date.now()) {
                await get().addReminder({
                  text: qt.title,
                  triggerAtMs: msgClockSchedule.triggerAtMs,
                });
                appliedMidDayQueue = true;
              } else {
                await get().addMidDayThought(qt.title, qt.priority);
                appliedMidDayQueue = true;
              }
            }
          }
        }

        // Rest negotiation / live break edit
        let executedLiveRestEdit = false;
        if (d.intent === 'rest_request' && d.rest_negotiation?.approved_rest_minutes) {
          const mins = d.rest_negotiation.approved_rest_minutes;
          const liveStation = get().currentStation;
          if (liveStation === 'rest_active' || liveStation === 'rest_overtime') {
            await get().editRestMinutesLive(mins);
            executedLiveRestEdit = true;
          } else if (!suggestedActions.some((a) => a.kind === 'start_rest')) {
            suggestedActions.push({
              id: createId(),
              kind: 'start_rest',
              label: translate(freshLang, 'catPopup.actionStartRest', { min: mins }),
              duration_minutes: mins,
            });
            voidReplyItem.suggestedActions = suggestedActions;
          }
        }

        // Consent-Bound Task Mutations (computed strictly against fresh post-await state + anti-hallucination filter)
        let appliedDirectMutation = appliedMidDayQueue;
        let hasPendingConfirmation = false;
        if (sanitized.length > 0) {
          const latestBeforeMut = get();
          let sessionId = latestBeforeMut.activeSessionId;
          let ensuredSession = latestBeforeMut.currentSession;
          if (!sessionId || !ensuredSession) {
            const mutSessNow = Date.now();
            sessionId = sessionId ?? createId();
            ensuredSession = {
              id: sessionId,
              startedAt: mutSessNow,
              endedAt: null,
              batteryStart: latestBeforeMut.batteryDraft ?? 50,
              batteryRecalibratedPostLeisure: null,
              brainDumpRaw: cleanMsg,
              wasZeroDay: false,
              wasEmergencyFrozen: false,
              emergencyFreezeReason: null,
              wasClosedCleanly: false,
              pauseMode: null,
              urgesCaughtCount: 0,
              urgesExitedEarlyCount: 0,
              endedIntoHibernationAt: null,
            };
            await db.dailySessions.put(ensuredSession);
            set({ currentSession: ensuredSession, activeSessionId: sessionId });
          }
          const liveActive = get().getActiveTask();
          const liveHidden = get().tasks.filter(
            (t) => t.status === 'hidden_queue' && t.sessionId === sessionId
          );
          const liveRest = get().getActiveRestTimer();
          const liveDeferred = get().tasks.filter(
            (t) =>
              t.sessionId === sessionId &&
              (t.status === 'deferred' || t.status === 'parked_for_tomorrow')
          );
          const result = validateAndApplyTaskMutations({
            mutations: sanitized,
            sessionId,
            currentStation: latestBeforeMut.currentStation,
            activeTask: liveActive,
            hiddenQueue: liveHidden,
            backlog: latestBeforeMut.archiveBacklog,
            existingDeferredTasks: liveDeferred,
            currentRestAgreedMinutes:
              liveRest?.restAgreedMinutes ?? latestBeforeMut.pendingRestOffer?.suggestedMinutes ?? null,
            allowCriticalRemoval: Boolean(d.critical_removal?.allowed),
          });

          if (result.appliedCount > 0) {
            appliedDirectMutation = true;
            const mutNow = Date.now();
            const otherTasks = latestBeforeMut.tasks.filter(
              (t) =>
                t.sessionId !== sessionId ||
                (t.status !== 'active' && t.status !== 'hidden_queue')
            );
            const updatedActiveAndQueue = [
              ...(result.nextActiveTask
                ? [
                    {
                      ...result.nextActiveTask,
                      shownOnScreenAt: result.nextActiveTask.shownOnScreenAt ?? mutNow,
                    },
                  ]
                : []),
              ...result.nextHiddenQueue,
            ];
            if (updatedActiveAndQueue.length > 0) {
              await db.tasks.bulkPut(updatedActiveAndQueue);
            }
            const existingDeferredToPersist: TaskItem[] = [];
            if (result.deferredTasks.length > 0) {
              const existingIdsSet = new Set(latestBeforeMut.tasks.map((t) => t.id));
              const mirrorAdded: ScheduledReminder[] = [];
              for (const dt of result.deferredTasks) {
                const isExistingCard = existingIdsSet.has(dt.id);
                if (typeof dt.deferralUntil === 'number' && dt.deferralUntil > mutNow) {
                  const cleanText = stripInternalMemoryTags(stripEmojis(dt.title)).trim();
                  const { isoDate, time24h } = toIsoDateAndTime24(dt.deferralUntil);
                  const rem: ScheduledReminder = {
                    id: isExistingCard ? `rem_task_${dt.id}` : `rem_${createId()}`,
                    text: cleanText || dt.title,
                    triggerAtMs: dt.deferralUntil,
                    isoDate,
                    time24h,
                    createdAt: mutNow,
                  };
                  mirrorAdded.push(rem);
                  // Future reminders live strictly in `db.reminders` until trigger time arrives;
                  // only existing deferred cards remain updated in `db.tasks`.
                  if (isExistingCard) {
                    existingDeferredToPersist.push(dt);
                  }
                  await platformBridge.scheduleTaskReminder?.(
                    rem.id,
                    dt.deferralUntil,
                    'VoidCat',
                    rem.text
                  );
                } else {
                  existingDeferredToPersist.push(dt);
                }
              }
              if (existingDeferredToPersist.length > 0) {
                await db.tasks.bulkPut(existingDeferredToPersist);
              }
              if (mirrorAdded.length > 0) {
                await db.reminders.bulkPut(mirrorAdded);
                const merged = [
                  ...get().reminders.filter((r) => !mirrorAdded.some((m) => m.id === r.id)),
                  ...mirrorAdded,
                ].sort((a, b) => a.triggerAtMs - b.triggerAtMs);
                set({ reminders: merged });
              }
            }
            if (result.closedAncestorTasks.length > 0) {
              await db.tasks.bulkPut(result.closedAncestorTasks);
            }
            if (result.removedTaskIds.length > 0) {
              for (const removedId of result.removedTaskIds) {
                platformBridge.cancelTaskReminder?.(removedId);
              }
              await db.tasks.bulkDelete(result.removedTaskIds);
            }
            if (result.nextBacklog.length !== latestBeforeMut.archiveBacklog.length) {
              await db.archiveBacklog.bulkPut(result.nextBacklog);
            }
            if (
              result.nextRestAgreedMinutes !== null &&
              result.nextRestAgreedMinutes !==
                (liveRest?.restAgreedMinutes ?? latestBeforeMut.pendingRestOffer?.suggestedMinutes)
            ) {
              await get().editRestMinutesLive(result.nextRestAgreedMinutes);
            }

            // Never orphan activeTimerId if active task was replaced, swapped, or removed
            let nextTimersAfterMut = get().timerSessions;
            let nextActiveTimerIdAfterMut = get().activeTimerId;
            let closedTimerForSnapshot: Partial<TimerSession> | null = null;
            if (
              nextActiveTimerIdAfterMut &&
              liveActive &&
              result.nextActiveTask?.id !== liveActive.id
            ) {
              const running = nextTimersAfterMut.find((t) => t.id === nextActiveTimerIdAfterMut);
              if (running) {
                closedTimerForSnapshot = { ...running };
                const elapsed = calcPausedAwareElapsedMinutes(
                  running.workStartedAt,
                  running.pausedAt,
                  running.accumulatedPausedMs,
                  mutNow
                );
                const closedWork: TimerSession = {
                  ...running,
                  pausedAt: null,
                  workStoppedAt: mutNow,
                  verifiedDeepWorkMinutes:
                    running.verifiedDeepWorkMinutes || (elapsed > 0 ? elapsed : 0),
                };
                await db.timerSessions.put(closedWork);
                nextTimersAfterMut = nextTimersAfterMut.map((t) =>
                  t.id === closedWork.id ? closedWork : t
                );
              }
              nextActiveTimerIdAfterMut = null;
              platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
              await platformBridge.syncWidgetState('idle_pending');
            }

            const closedMap = new Map(result.closedAncestorTasks.map((t) => [t.id, t]));
            const deferredMap = new Map(existingDeferredToPersist.map((t) => [t.id, t]));
            const mergedOthers = otherTasks.map((t) => deferredMap.get(t.id) ?? closedMap.get(t.id) ?? t);
            for (const closed of result.closedAncestorTasks) {
              if (!mergedOthers.some((t) => t.id === closed.id)) {
                mergedOthers.push(closed);
              }
            }
            for (const dt of existingDeferredToPersist) {
              if (!mergedOthers.some((t) => t.id === dt.id)) {
                mergedOthers.push(dt);
              }
            }

            const snapshotWithTimer =
              result.undoSnapshot && closedTimerForSnapshot
                ? { ...result.undoSnapshot, previousTimerState: closedTimerForSnapshot }
                : result.undoSnapshot;

            if (undoToastTimeout) clearTimeout(undoToastTimeout);
            undoToastTimeout = setTimeout(() => set({ undoToastVisible: false }), 4500);

            set({
              tasks: [...mergedOthers, ...updatedActiveAndQueue],
              timerSessions: nextTimersAfterMut,
              activeTimerId: nextActiveTimerIdAfterMut,
              archiveBacklog: result.nextBacklog,
              undoStack: snapshotWithTimer
                ? pushUndoSnapshot(get().undoStack, snapshotWithTimer)
                : get().undoStack,
              undoToastVisible: Boolean(snapshotWithTimer),
              undoToastMessage: result.nextActiveTask?.title ?? liveActive?.title ?? '',
              currentStation:
                latestBeforeMut.currentStation === 'zen_tunnel' && !result.nextActiveTask
                  ? 'queue_clear'
                  : (latestBeforeMut.currentStation === 'queue_clear' ||
                      latestBeforeMut.currentStation === 'boot_dump' ||
                      latestBeforeMut.currentStation === 'boot_battery' ||
                      latestBeforeMut.currentStation === 'dumb_mode' ||
                      latestBeforeMut.currentStation === 'hibernation' ||
                      latestBeforeMut.currentStation === 'return_gate') &&
                    result.nextActiveTask
                    ? 'zen_tunnel'
                    : latestBeforeMut.currentStation,
            });
          }

          if (result.pendingConfirmMutations.length > 0) {
            hasPendingConfirmation = true;
            set({ pendingMutations: result.pendingConfirmMutations });
          } else if (
            result.appliedCount === 0 &&
            sanitized.length > 0 &&
            sanitized.every(
              (m) =>
                m.op === 'add_to_queue' ||
                m.op === 'add_and_activate' ||
                m.op === 'schedule_task'
            )
          ) {
            // Keep Void truthful when deterministic duplicate guard blocked re-adding an existing card
            voidReplyItem.text = translate(freshLang, 'dumbMode.duplicateToast');
          }
        }

        const activeAfterChat = get().getActiveTask();
        const isActiveCriticalAfter = Boolean(
          activeAfterChat && isCriticalDescendant(activeAfterChat, get().tasks)
        );
        suggestedActions = filterHallucinatedSuggestedActions({
          actions: suggestedActions,
          intent: d.intent,
          userMessage: cleanMsg,
          mutations: sanitized,
          hasActiveTaskAfterMutations: Boolean(activeAfterChat),
          isActiveCriticalAfterMutations: isActiveCriticalAfter,
          verifiedDeepWorkMinutes: sessionTel.deepWorkMinutes,
          rootDoneCount: sessionTel.rootDoneCount,
        });
        // Deterministic safety net: if the user scheduled/deferred a future task while notifications are OFF,
        // ALWAYS offer the enable_notifications button chip even if a lighter AI model omitted it.
        const scheduledOrDeferred = sanitized.some(
          (m) => m.op === 'schedule_task' || m.op === 'defer_active'
        );
        const curOsPerm = getCurrentNotificationPermission();
        const notifCurrentlyOff =
          (!get().settings.silentStandbyPingEnabled && !get().settings.breakEndNudgeEnabled) ||
          curOsPerm === 'default' ||
          curOsPerm === 'denied';
        if (
          scheduledOrDeferred &&
          notifCurrentlyOff &&
          curOsPerm !== 'unsupported' &&
          !suggestedActions.some((a) => a.kind === 'enable_notifications')
        ) {
          suggestedActions.push({
            id: createId(),
            kind: 'enable_notifications',
            label: translate(freshLang, 'catPopup.actionEnableNotifications'),
          });
        }
        // Deterministic safety net: if the user asked to sleep, end the day, take a nap, or asked for a "sleep card",
        // ALWAYS attach the real end_day / start_nap action chip instead of leaving them with empty chat or a fake task.
        const sleepNapIntent = detectSleepOrNapIntent(cleanMsg);
        if (
          sleepNapIntent &&
          !suggestedActions.some((a) => a.kind === sleepNapIntent)
        ) {
          suggestedActions.unshift({
            id: createId(),
            kind: sleepNapIntent,
            label: translate(
              freshLang,
              sleepNapIntent === 'start_nap' ? 'shutdown.tempNapBtn' : 'queueClear.shutdownBtn'
            ),
          });
        }
        voidReplyItem.suggestedActions =
          suggestedActions.length > 0 ? suggestedActions : undefined;

        // Consent-bound full app control (battery, theme, language, font scale, timer config/control,
        // day cutoff, sound, stealth, offline toggle, standby reminders, opening views).
        // Never touches passcodeHash, apiKey, or factory reset.
        let executedAppAction = false;
        let navigatedToOtherView = false;
        let requestedOfflineMode: boolean | null = null;
        const rawAppActions = Array.isArray(d.app_actions) ? d.app_actions : [];
        const supportedLangs = new Set(['en', 'fa', 'ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'tr', 'zh']);
        for (const aa of rawAppActions) {
          if (!aa || typeof aa.kind !== 'string') continue;
          try {
            if (aa.kind === 'set_battery' && typeof aa.value === 'number' && Number.isFinite(aa.value)) {
              const pct = Math.max(0, Math.min(100, Math.round(aa.value)));
              get().setBatteryDraft(pct);
              const sess = get().currentSession;
              if (sess) {
                const updatedSess: DailySession = { ...sess, batteryStart: pct };
                await db.dailySessions.put(updatedSess);
                set({ currentSession: updatedSess });
              }
              executedAppAction = true;
            } else if (
              aa.kind === 'set_theme' &&
              (aa.value === 'auto' || aa.value === 'void' || aa.value === 'clay')
            ) {
              await get().updateSettings({ theme: aa.value });
              executedAppAction = true;
            } else if (
              aa.kind === 'set_language' &&
              typeof aa.value === 'string' &&
              supportedLangs.has(aa.value.toLowerCase().split('-')[0])
            ) {
              await get().updateSettings({ uiLanguage: aa.value.toLowerCase().split('-')[0] });
              executedAppAction = true;
            } else if (
              aa.kind === 'set_font_scale' &&
              (aa.value === 'normal' || aa.value === 'large' || aa.value === 'xlarge')
            ) {
              await get().updateSettings({ uiScale: aa.value });
              executedAppAction = true;
            } else if (
              aa.kind === 'set_timer_mode' &&
              (aa.value === 'ascending' || aa.value === 'pomodoro')
            ) {
              const prevPomo = get().settings.pomodoroConfig;
              await get().updateSettings({
                timerMode: aa.value,
                pomodoroConfig: {
                  ...prevPomo,
                  ...(typeof aa.work_minutes === 'number' && aa.work_minutes >= 1 && aa.work_minutes <= 180
                    ? { workMinutes: Math.round(aa.work_minutes) }
                    : {}),
                  ...(typeof aa.short_break_minutes === 'number' && aa.short_break_minutes >= 1 && aa.short_break_minutes <= 60
                    ? { shortBreakMinutes: Math.round(aa.short_break_minutes) }
                    : {}),
                  ...(typeof aa.long_break_minutes === 'number' && aa.long_break_minutes >= 5 && aa.long_break_minutes <= 90
                    ? { longBreakMinutes: Math.round(aa.long_break_minutes) }
                    : {}),
                  ...(typeof aa.blocks_before_long_break === 'number' && aa.blocks_before_long_break >= 1 && aa.blocks_before_long_break <= 12
                    ? { cyclesBeforeLongBreak: Math.round(aa.blocks_before_long_break) }
                    : {}),
                },
              });
              executedAppAction = true;
            } else if (aa.kind === 'set_day_cutoff_hour') {
              if (aa.value === null || aa.value === 'auto') {
                await get().updateSettings({ dayCutoffHour: null });
                executedAppAction = true;
              } else if (typeof aa.value === 'number' && Number.isFinite(aa.value)) {
                const clampedCutoff = Math.max(0, Math.min(23, Math.round(aa.value)));
                await get().updateSettings({ dayCutoffHour: clampedCutoff });
                set({ effectiveDayCutoffHour: clampedCutoff });
                executedAppAction = true;
              }
            } else if (aa.kind === 'set_sound_enabled' && typeof aa.value === 'boolean') {
              await get().updateSettings({ soundEffectsEnabled: aa.value });
              executedAppAction = true;
            } else if (aa.kind === 'set_stealth_mode' && typeof aa.value === 'boolean') {
              await get().updateSettings({ stealthModeEnabled: aa.value });
              executedAppAction = true;
            } else if (aa.kind === 'set_offline_mode' && typeof aa.value === 'boolean') {
              requestedOfflineMode = aa.value;
              set({ isOfflineDumbMode: aa.value, catEyeState: aa.value ? 'offline' : 'ready' });
              executedAppAction = true;
            } else if (aa.kind === 'set_standby_ping' && typeof aa.value === 'boolean') {
              await get().updateSettings({
                silentStandbyPingEnabled: aa.value,
                ...(typeof aa.hours === 'number' && Number.isFinite(aa.hours)
                  ? { standbyPingHours: Math.max(0, Math.min(72, Math.round(aa.hours))) }
                  : {}),
                ...(typeof aa.minutes === 'number' && Number.isFinite(aa.minutes)
                  ? { standbyPingMinutes: Math.max(0, Math.min(59, Math.round(aa.minutes))) }
                  : {}),
              });
              executedAppAction = true;
            } else if (aa.kind === 'timer_control' && typeof aa.value === 'string') {
              if (aa.value === 'start' || aa.value === 'resume') {
                if (get().activeTimerId) await get().resumeWorkTimer();
                else await get().toggleWorkTimer();
                executedAppAction = true;
              } else if (aa.value === 'pause') {
                await get().pauseWorkTimer();
                executedAppAction = true;
              } else if ((aa.value === 'stop' || aa.value === 'reset') && get().activeTimerId) {
                await get().stopAndLogWorkTimer();
                executedAppAction = true;
              }
            } else if (aa.kind === 'open_view' && typeof aa.value === 'string') {
              if (aa.value === 'end_day' || aa.value === 'nap') {
                // Gate session-ending / board-parking navigation behind a one-tap chip instead of yanking the user out of chat
                const chipKind = aa.value === 'end_day' ? 'end_day' : 'start_nap';
                if (!suggestedActions.some((a) => a.kind === chipKind)) {
                  suggestedActions.unshift({
                    id: createId(),
                    kind: chipKind,
                    label: translate(
                      freshLang,
                      chipKind === 'start_nap' ? 'shutdown.tempNapBtn' : 'queueClear.shutdownBtn'
                    ),
                  });
                  voidReplyItem.suggestedActions = suggestedActions;
                }
                hasPendingConfirmation = true;
              } else {
                if (aa.value === 'settings_ai') get().openSettingsAt('ai');
                else if (aa.value === 'settings_timer') get().openSettingsAt('timer');
                else if (aa.value === 'settings_memory') get().openSettingsAt('memory');
                else if (aa.value === 'settings_appearance') get().openSettingsAt('appearance');
                else if (aa.value === 'sky') get().setSkyOverlayOpen(true);
                else if (aa.value === 'privacy') get().setPrivacyModalOpen(true);
                else if (aa.value === 'tutorial') get().openTutorialFromSettings();
                else if (aa.value === 'brain_dump') get().startFreshDumpFromQueueClear();
                else if (aa.value === 'urge_pause') await get().startUrgeSurfing();
                executedAppAction = true;
                navigatedToOtherView = true;
              }
            }
          } catch {
            // keep chat resilient even if a single app action fails
          }
        }

        const hasBlockingConfirmOrForm =
          hasPendingConfirmation ||
          reconciledDeleteSwap.hasUnpromotedAddChipAfterDelete ||
          Boolean(get().pendingEscapeCheck) ||
          Boolean(get().pendingDeferralOffer) ||
          Boolean(get().pendingStyleProposal);
        // Close CatPopup immediately only after an executed card/session mutation or navigation.
        // Never slam CatPopup shut for passive app_actions (e.g., battery/sound changes) when no card changed.
        const didExecuteDirectChange =
          appliedDirectMutation ||
          executedDirectDeferral ||
          executedLiveRestEdit ||
          navigatedToOtherView;

        // Close CatPopup immediately after any executed direct change (even if secondary hint chips exist)
        // so the user sees the new/updated card or station right away. Keep open only for pure chat,
        // clarifications, or blocking confirmation/form prompts.
        const finalOfflineMode = requestedOfflineMode ?? false;
        set({
          isAiBusy: false,
          isOfflineDumbMode: finalOfflineMode,
          catEyeState: finalOfflineMode ? 'offline' : 'ready',
          ...(didExecuteDirectChange && !hasBlockingConfirmOrForm
            ? { catPopupOpen: false }
            : {}),
          lastAiErrorKind: null,
          lastAiErrorMessage: null,
          lastDialogue: dialogue,
          lastDialogueTaskId: activeAfterChat?.id ?? null,
          chatMessages: capChatMessages([...get().chatMessages, voidReplyItem], 80),
        });
        } finally {
          releaseCrossTabAiLock(TAB_ID);
          if (myGen === activeAiCallGen && get().isAiBusy) {
            set({ isAiBusy: false });
          }
        }
      },

      executeSuggestedVoidAction: async (action) => {
        const state = get();
        const route = resolveSuggestedActionRoute(action.kind);

        const closeRunningWorkTimer = async (now: number) => {
          const cur = get();
          if (!cur.activeTimerId) {
            return { nextTimers: cur.timerSessions, prevTimerSnapshot: null as Partial<TimerSession> | null };
          }
          const running = cur.timerSessions.find((t) => t.id === cur.activeTimerId);
          if (!running) {
            return { nextTimers: cur.timerSessions, prevTimerSnapshot: null as Partial<TimerSession> | null };
          }
          const prevTimerSnapshot: Partial<TimerSession> = { ...running };
          const elapsed = calcPausedAwareElapsedMinutes(
            running.workStartedAt,
            running.pausedAt,
            running.accumulatedPausedMs,
            now
          );
          const closedWork: TimerSession = {
            ...running,
            pausedAt: null,
            workStoppedAt: now,
            verifiedDeepWorkMinutes:
              running.verifiedDeepWorkMinutes || (elapsed > 0 ? elapsed : 0),
          };
          await db.timerSessions.put(closedWork);
          platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
          return {
            nextTimers: cur.timerSessions.map((t) => (t.id === closedWork.id ? closedWork : t)),
            prevTimerSnapshot,
          };
        };

        if (route === 'urge_surfing') {
          await state.startUrgeSurfing(
            action.replacement_action ?? undefined,
            action.duration_minutes ?? 10,
            action.reason ?? undefined,
            action.urge_title ?? action.label ?? undefined
          );
          return;
        }
        if (route === 'rest_active') {
          const now = Date.now();
          const mins = Math.min(90, Math.max(1, Math.round(action.duration_minutes ?? 5)));
          const activeTask = state.getActiveTask();
          const sessionId = activeTask?.sessionId ?? state.activeSessionId ?? createId();

          const { nextTimers: timersAfterWork, prevTimerSnapshot } = await closeRunningWorkTimer(now);
          const { updatedTimers: cleanedTimers, closedTimers } = closeAllOpenRestTimers(
            timersAfterWork,
            now
          );
          if (closedTimers.length > 0) {
            await db.timerSessions.bulkPut(closedTimers);
          }

          const restTimer: TimerSession = {
            id: createId(),
            taskId: activeTask?.id ?? 'rest_only',
            sessionId,
            workStartedAt: null,
            workStoppedAt: null,
            verifiedDeepWorkMinutes: 0,
            userActivityReport: null,
            restAgreedMinutes: mins,
            restStartedAt: now,
            restEndedAt: null,
            restOvertimeMinutes: 0,
            restOvertimeReason: null,
            hoardingAlertTriggeredAt: null,
          };
          await db.timerSessions.put(restTimer);

          const snapshot: ActionSnapshot = {
            id: createId(),
            timestamp: now,
            actionType: 'rest_start',
            restoredStation: state.currentStation,
            previousActiveTask: activeTask ? { ...activeTask } : null,
            previousHiddenQueueSnapshot: null,
            previousBacklogSnapshot: null,
            previousTreeChildrenIds: [],
            previousTimerState: prevTimerSnapshot,
            previousRestAgreedMinutes: mins,
            previousProjectState: null,
            previousStrikeState: null,
            previousDeferralUntil: null,
            createdRestTimerId: restTimer.id,
            previousRestOffer: state.pendingRestOffer ? { ...state.pendingRestOffer } : null,
          };

          if (undoToastTimeout) clearTimeout(undoToastTimeout);
          undoToastTimeout = setTimeout(() => set({ undoToastVisible: false }), 4500);

          set({
            timerSessions: [...cleanedTimers, restTimer],
            activeTimerId: null,
            activeRestTimerId: restTimer.id,
            pendingRestOffer: null,
            consecutiveTasksSinceBreak: 0,
            undoStack: pushUndoSnapshot(state.undoStack, snapshot),
            undoToastVisible: true,
            undoToastMessage: `${mins}m`,
            catPopupOpen: false,
            currentStation: 'rest_active',
            lastDialogue: action.reason || state.lastDialogue,
            lastActiveInteractionAt: now,
          });
          await platformBridge.syncWidgetState('active_timer', { timerStartedAt: now });
          if (state.settings.breakEndNudgeEnabled) {
            void platformBridge.scheduleTimedNotification?.(
              'voidcat-break-end',
              now + mins * 60_000,
              'VoidCat',
              buildDynamicNotificationBody({ kind: 'break_ended', lang: state.settings.uiLanguage, taskTitle: state.getActiveTask()?.title, minutes: mins })
            );
          }
          broadcastChange('rest_start');
          return;
        }
        if (route === 'add_task') {
          const cleanTitle = stripEmojis(action.task_title || '').trim();
          if (!cleanTitle || isMetaPlaceholderTaskTitle(cleanTitle)) {
            set({ catPopupOpen: false });
            return;
          }
          const now = Date.now();
          let sessionId = state.activeSessionId;
          if (!sessionId || !state.currentSession) {
            sessionId = sessionId ?? createId();
            const newSess: DailySession = {
              id: sessionId,
              startedAt: now,
              endedAt: null,
              batteryStart: state.batteryDraft ?? 50,
              batteryRecalibratedPostLeisure: null,
              brainDumpRaw: cleanTitle,
              wasZeroDay: false,
              wasEmergencyFrozen: false,
              emergencyFreezeReason: null,
              wasClosedCleanly: false,
              pauseMode: null,
              urgesCaughtCount: 0,
              urgesExitedEarlyCount: 0,
              endedIntoHibernationAt: null,
            };
            await db.dailySessions.put(newSess);
            set({ currentSession: newSess, activeSessionId: sessionId });
          }
          const prevActive = get().getActiveTask();
          const prevHidden = get()
            .tasks.filter((t) => t.sessionId === sessionId && t.status === 'hidden_queue')
            .map((t) => ({ ...t }));
          const { nextTimers: timersAfterWork, prevTimerSnapshot } = await closeRunningWorkTimer(now);

          const mins = Math.min(240, Math.max(1, Math.round(action.duration_minutes ?? 15)));
          const priority = action.priority === 'CRITICAL' ? 'CRITICAL' : 'NORMAL';
          const newTask: TaskItem = {
            id: createId(),
            sessionId,
            parentTaskId: null,
            chunkOrder: null,
            title: cleanTitle,
            normalizedKey: normalizeTaskKey(cleanTitle),
            priority,
            category: priority === 'CRITICAL' ? 'urgent_survival' : 'growth_skill',
            status: 'active',
            estimatedMinutes: mins,
            actualDeepWorkMinutes: 0,
            startedAt: null,
            shownOnScreenAt: now,
            completedAt: null,
            isSuspectFakeSwipe: false,
            isExtrovertTask: false,
            copyablePayload: null,
            projectId: null,
            deferralUntil: null,
            createdAt: now,
          };
          const demoted = get().tasks.map((t) =>
            t.sessionId === sessionId && t.status === 'active'
              ? { ...t, status: 'hidden_queue' as const }
              : t
          );
          const nextTasks = [...demoted, newTask];
          await db.tasks.bulkPut(nextTasks.filter((t) => t.sessionId === sessionId));

          const snapshot: ActionSnapshot = {
            id: createId(),
            timestamp: now,
            actionType: 'ai_batch_mutation',
            restoredStation: state.currentStation,
            previousActiveTask: prevActive ? { ...prevActive } : null,
            previousHiddenQueueSnapshot: prevHidden,
            previousBacklogSnapshot: null,
            previousTreeChildrenIds: [newTask.id],
            previousTimerState: prevTimerSnapshot,
            previousRestAgreedMinutes: null,
            previousProjectState: null,
            previousStrikeState: null,
            previousDeferralUntil: null,
          };

          if (undoToastTimeout) clearTimeout(undoToastTimeout);
          undoToastTimeout = setTimeout(() => set({ undoToastVisible: false }), 4500);

          set({
            tasks: nextTasks,
            timerSessions: timersAfterWork,
            activeTimerId: null,
            undoStack: pushUndoSnapshot(state.undoStack, snapshot),
            undoToastVisible: true,
            undoToastMessage: cleanTitle,
            currentStation: 'zen_tunnel',
            catPopupOpen: false,
            pendingRestOffer: null,
            lastActiveInteractionAt: now,
          });
          if (prevTimerSnapshot) {
            await platformBridge.syncWidgetState('idle_pending');
          }
          broadcastChange('task_added');
          return;
        }
        if (route === 'replace_active') {
          const cleanTitle = stripEmojis(action.task_title || '').trim();
          const activeTask = state.getActiveTask();
          if (activeTask && cleanTitle && !isMetaPlaceholderTaskTitle(cleanTitle)) {
            const now = Date.now();
            const sessionId = activeTask.sessionId ?? state.activeSessionId ?? createId();
            const hiddenQueue = state.tasks.filter(
              (t) => t.sessionId === sessionId && t.status === 'hidden_queue'
            );
            const { nextTimers: timersAfterWork, prevTimerSnapshot } = await closeRunningWorkTimer(now);
            const result = validateAndApplyTaskMutations({
              mutations: [
                {
                  op: 'replace_active',
                  targetTaskId: activeTask.id,
                  title: cleanTitle,
                  estimatedMinutes: action.duration_minutes ?? activeTask.estimatedMinutes,
                  priority: action.priority ?? activeTask.priority,
                  category: null,
                  requiresUserConfirm: false,
                },
              ],
              sessionId,
              currentStation: state.currentStation,
              activeTask,
              hiddenQueue,
              backlog: state.archiveBacklog,
              currentRestAgreedMinutes: null,
            });
            if (result.appliedCount > 0) {
              const otherTasks = state.tasks.filter(
                (t) =>
                  t.sessionId !== sessionId ||
                  (t.status !== 'active' && t.status !== 'hidden_queue')
              );
              const updatedActiveAndQueue = [
                ...(result.nextActiveTask
                  ? [{ ...result.nextActiveTask, shownOnScreenAt: now }]
                  : []),
                ...result.nextHiddenQueue,
              ];
              if (updatedActiveAndQueue.length > 0) {
                await db.tasks.bulkPut(updatedActiveAndQueue);
              }
              if (result.closedAncestorTasks.length > 0) {
                await db.tasks.bulkPut(result.closedAncestorTasks);
              }
              if (result.removedTaskIds.length > 0) {
                await db.tasks.bulkDelete(result.removedTaskIds);
              }
              const closedMap = new Map(result.closedAncestorTasks.map((t) => [t.id, t]));
              const mergedOthers = otherTasks.map((t) => closedMap.get(t.id) ?? t);
              for (const closed of result.closedAncestorTasks) {
                if (!mergedOthers.some((t) => t.id === closed.id)) {
                  mergedOthers.push(closed);
                }
              }
              const snapWithTimer =
                result.undoSnapshot && prevTimerSnapshot
                  ? { ...result.undoSnapshot, previousTimerState: prevTimerSnapshot }
                  : result.undoSnapshot;
              if (undoToastTimeout) clearTimeout(undoToastTimeout);
              undoToastTimeout = setTimeout(() => set({ undoToastVisible: false }), 4500);
              set({
                tasks: [...mergedOthers, ...updatedActiveAndQueue],
                timerSessions: timersAfterWork,
                activeTimerId: null,
                pomodoroCycleBaselineMs: 0,
                undoStack: snapWithTimer
                  ? pushUndoSnapshot(state.undoStack, snapWithTimer)
                  : state.undoStack,
                undoToastVisible: Boolean(snapWithTimer),
                undoToastMessage: cleanTitle,
                currentStation: 'zen_tunnel',
                catPopupOpen: false,
                lastActiveInteractionAt: now,
              });
              if (prevTimerSnapshot) {
                await platformBridge.syncWidgetState('idle_pending');
              }
            } else {
              await state.quickEditActiveTask(
                cleanTitle,
                action.duration_minutes ?? activeTask.estimatedMinutes
              );
              set({ currentStation: 'zen_tunnel', catPopupOpen: false });
            }
          } else if (cleanTitle && !isMetaPlaceholderTaskTitle(cleanTitle)) {
            await state.executeSuggestedVoidAction({ ...action, kind: 'add_task' });
          } else {
            set({ catPopupOpen: false });
          }
          return;
        }
        if (route === 'edit_active') {
          const cleanTitle = stripEmojis(action.task_title || '').trim();
          const activeTask = state.getActiveTask();
          if (activeTask && cleanTitle && !isMetaPlaceholderTaskTitle(cleanTitle)) {
            await state.quickEditActiveTask(
              cleanTitle,
              action.duration_minutes ?? activeTask.estimatedMinutes
            );
            set({ currentStation: 'zen_tunnel', catPopupOpen: false });
          } else if (cleanTitle && !isMetaPlaceholderTaskTitle(cleanTitle)) {
            await state.executeSuggestedVoidAction({ ...action, kind: 'add_task' });
          } else {
            set({ catPopupOpen: false });
          }
          return;
        }
        if (route === 'start_timer') {
          const hasActive = Boolean(state.getActiveTask());
          set({
            catPopupOpen: false,
            currentStation: hasActive ? 'zen_tunnel' : state.currentStation,
          });
          if (hasActive && !state.activeTimerId) {
            await get().toggleWorkTimer();
          }
          return;
        }
        if (route === 'undo') {
          await state.undoLastAction();
          set({ catPopupOpen: false });
          return;
        }
        if (route === 'defer_critical') {
          const suggestedMins =
            typeof action.duration_minutes === 'number' &&
            Number.isFinite(action.duration_minutes) &&
            action.duration_minutes >= 10
              ? Math.min(525_600, Math.round(action.duration_minutes))
              : undefined;
          set({
            pendingDeferralOffer: {
              reason: action.reason || action.label,
              suggestedMinutes: suggestedMins,
              options: ['+4_hours', 'next_wake_up'],
            },
          });
          return;
        }
        if (route === 'remove_critical') {
          await state.forceRemoveCriticalTask(action.reason || action.label);
          set({ catPopupOpen: false });
          return;
        }
        if (route === 'emergency_freeze') {
          await state.triggerEmergencyFreeze(action.reason || action.label);
          set({ catPopupOpen: false });
          return;
        }
        if (route === 'shred_active') {
          set({ catPopupOpen: false, currentStation: 'zen_tunnel' });
          await state.swipeDownShred();
          return;
        }
        if (route === 'enable_notifications') {
          const perm = await requestNotificationPermissionSafe();
          const curLang = get().settings.uiLanguage;
          if (perm === 'granted') {
            await get().updateSettings({
              silentStandbyPingEnabled: true,
              breakEndNudgeEnabled: true,
            });
            const nowMs = Date.now();
            for (const dt of get().tasks) {
              if (dt.status === 'deferred' && typeof dt.deferralUntil === 'number' && dt.deferralUntil > nowMs) {
                const leadMs =
                  dt.priority === 'CRITICAL' && dt.deferralUntil - nowMs >= 60 * 60_000
                    ? 15 * 60_000
                    : 0;
                await platformBridge.scheduleTaskReminder?.(
                  dt.id,
                  Math.max(nowMs + 5000, dt.deferralUntil - leadMs),
                  'VoidCat',
                  dt.title
                );
              }
            }
            set({
              chatMessages: capChatMessages(
                [
                  ...get().chatMessages,
                  {
                    id: createId(),
                    role: 'void' as const,
                    text: translate(curLang, 'catPopup.notifEnabledMsg'),
                    timestamp: nowMs,
                    animate: false,
                  },
                ],
                80
              ),
            });
          } else {
            set({
              chatMessages: capChatMessages(
                [
                  ...get().chatMessages,
                  {
                    id: createId(),
                    role: 'void' as const,
                    text: translate(curLang, 'catPopup.notifDeniedMsg'),
                    timestamp: Date.now(),
                    animate: false,
                  },
                ],
                80
              ),
            });
          }
          return;
        }
        if (route === 'start_nap') {
          set({ catPopupOpen: false });
          await get().chooseTemporaryNap();
          return;
        }
        if (route === 'end_day') {
          set({ catPopupOpen: false });
          await get().initiateShutdown();
        }
      },

      confirmPendingMutations: async () => {
        const state = get();
        if (state.pendingMutations.length === 0) return;
        const sessionId = state.activeSessionId ?? createId();
        const activeTask = state.getActiveTask();
        const hiddenQueue = state.tasks.filter(
          (t) => t.sessionId === sessionId && t.status === 'hidden_queue'
        );
        const activeRest = state.getActiveRestTimer();

        const liveDeferred = state.tasks.filter(
          (t) =>
            t.sessionId === sessionId &&
            (t.status === 'deferred' || t.status === 'parked_for_tomorrow')
        );
        const result = validateAndApplyTaskMutations({
          mutations: state.pendingMutations,
          sessionId,
          currentStation: state.currentStation,
          activeTask,
          hiddenQueue,
          backlog: state.archiveBacklog,
          existingDeferredTasks: liveDeferred,
          currentRestAgreedMinutes:
            activeRest?.restAgreedMinutes ?? state.pendingRestOffer?.suggestedMinutes ?? null,
          userExplicitlyConfirmed: true,
        });

        let nextTimersAfterMut = get().timerSessions;
        let nextActiveTimerIdAfterMut = get().activeTimerId;
        let closedTimerForSnapshot: Partial<TimerSession> | null = null;
        if (
          nextActiveTimerIdAfterMut &&
          activeTask &&
          result.nextActiveTask?.id !== activeTask.id
        ) {
          const mutNow = Date.now();
          const running = nextTimersAfterMut.find((t) => t.id === nextActiveTimerIdAfterMut);
          if (running) {
            closedTimerForSnapshot = { ...running };
            const elapsed = calcPausedAwareElapsedMinutes(
              running.workStartedAt,
              running.pausedAt,
              running.accumulatedPausedMs,
              mutNow
            );
            const closedWork: TimerSession = {
              ...running,
              pausedAt: null,
              workStoppedAt: mutNow,
              verifiedDeepWorkMinutes:
                running.verifiedDeepWorkMinutes || (elapsed > 0 ? elapsed : 0),
            };
            await db.timerSessions.put(closedWork);
            nextTimersAfterMut = nextTimersAfterMut.map((t) =>
              t.id === closedWork.id ? closedWork : t
            );
          }
          nextActiveTimerIdAfterMut = null;
          platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
          await platformBridge.syncWidgetState('idle_pending');
        }

        const otherTasks = state.tasks.filter(
          (t) =>
            t.sessionId !== sessionId || (t.status !== 'active' && t.status !== 'hidden_queue')
        );
        const updatedActiveAndQueue = [
          ...(result.nextActiveTask
            ? [
                {
                  ...result.nextActiveTask,
                  shownOnScreenAt: result.nextActiveTask.shownOnScreenAt ?? Date.now(),
                },
              ]
            : []),
          ...result.nextHiddenQueue,
        ];
        if (updatedActiveAndQueue.length > 0) {
          await db.tasks.bulkPut(updatedActiveAndQueue);
        }
        const existingDeferredToPersistConfirm: TaskItem[] = [];
        if (result.deferredTasks.length > 0) {
          const existingIdsSet = new Set(state.tasks.map((t) => t.id));
          const nowMs = Date.now();
          const mirrorAdded: ScheduledReminder[] = [];
          for (const dt of result.deferredTasks) {
            const isExistingCard = existingIdsSet.has(dt.id);
            if (typeof dt.deferralUntil === 'number' && dt.deferralUntil > nowMs) {
              const cleanText = stripInternalMemoryTags(stripEmojis(dt.title)).trim();
              const { isoDate, time24h } = toIsoDateAndTime24(dt.deferralUntil);
              const rem: ScheduledReminder = {
                id: isExistingCard ? `rem_task_${dt.id}` : `rem_${createId()}`,
                text: cleanText || dt.title,
                triggerAtMs: dt.deferralUntil,
                isoDate,
                time24h,
                createdAt: nowMs,
              };
              mirrorAdded.push(rem);
              if (isExistingCard) {
                existingDeferredToPersistConfirm.push(dt);
              }
              await platformBridge.scheduleTaskReminder?.(
                rem.id,
                dt.deferralUntil,
                'VoidCat',
                rem.text
              );
            } else {
              existingDeferredToPersistConfirm.push(dt);
            }
          }
          if (existingDeferredToPersistConfirm.length > 0) {
            await db.tasks.bulkPut(existingDeferredToPersistConfirm);
          }
          if (mirrorAdded.length > 0) {
            await db.reminders.bulkPut(mirrorAdded);
            const merged = [
              ...get().reminders.filter((r) => !mirrorAdded.some((m) => m.id === r.id)),
              ...mirrorAdded,
            ].sort((a, b) => a.triggerAtMs - b.triggerAtMs);
            set({ reminders: merged });
          }
        }
        if (result.closedAncestorTasks.length > 0) {
          await db.tasks.bulkPut(result.closedAncestorTasks);
        }
        if (result.removedTaskIds.length > 0) {
          for (const removedId of result.removedTaskIds) {
            platformBridge.cancelTaskReminder?.(removedId);
          }
          await db.tasks.bulkDelete(result.removedTaskIds);
        }
        if (result.nextBacklog.length !== state.archiveBacklog.length) {
          await db.archiveBacklog.bulkPut(result.nextBacklog);
        }
        if (result.nextRestAgreedMinutes !== null && activeRest) {
          await get().editRestMinutesLive(result.nextRestAgreedMinutes);
        }

        const closedMap = new Map(result.closedAncestorTasks.map((t) => [t.id, t]));
        const deferredMap = new Map(existingDeferredToPersistConfirm.map((t) => [t.id, t]));
        const mergedOthers = otherTasks.map((t) => deferredMap.get(t.id) ?? closedMap.get(t.id) ?? t);
        for (const closed of result.closedAncestorTasks) {
          if (!mergedOthers.some((t) => t.id === closed.id)) {
            mergedOthers.push(closed);
          }
        }
        for (const dt of existingDeferredToPersistConfirm) {
          if (!mergedOthers.some((t) => t.id === dt.id)) {
            mergedOthers.push(dt);
          }
        }

        const snapshotWithTimer =
          result.undoSnapshot && closedTimerForSnapshot
            ? { ...result.undoSnapshot, previousTimerState: closedTimerForSnapshot }
            : result.undoSnapshot;
        set({
          tasks: [...mergedOthers, ...updatedActiveAndQueue],
          timerSessions: nextTimersAfterMut,
          activeTimerId: nextActiveTimerIdAfterMut,
          archiveBacklog: result.nextBacklog,
          pendingMutations: [],
          catPopupOpen: false,
          undoStack: snapshotWithTimer
            ? pushUndoSnapshot(state.undoStack, snapshotWithTimer)
            : state.undoStack,
          currentStation:
            state.currentStation === 'zen_tunnel' && !result.nextActiveTask
              ? 'queue_clear'
              : state.currentStation === 'queue_clear' && result.nextActiveTask
                ? 'zen_tunnel'
                : state.currentStation,
        });
      },

      rejectPendingMutations: () => set({ pendingMutations: [] }),

      acceptStyleOverride: async () => {
        const proposed = get().pendingStyleProposal;
        if (!proposed) return;
        await get().updateSettings({
          customStyleDisclaimerAccepted: true,
          customStyleOverride: proposed,
        });
        set({ pendingStyleProposal: null });
      },

      rejectStyleOverride: () => set({ pendingStyleProposal: null }),

      clearPendingDeferralOffer: () => set({ pendingDeferralOffer: null }),

      confirmPendingEscapeQueue: async () => {
        const pending = get().pendingEscapeCheck;
        if (!pending) return;
        for (const qt of pending.queuedTasks) {
          await get().addMidDayThought(qt.title, qt.priority);
        }
        set({ pendingEscapeCheck: null, catPopupOpen: false });
      },

      rejectPendingEscapeQueue: () => set({ pendingEscapeCheck: null }),

      quickEditActiveTask: async (title, estimatedMinutes, opts) => {
        const state = get();
        const activeTask = state.getActiveTask();
        const cleanTitle = title.trim();
        if (!activeTask || !cleanTitle) return;
        const now = Date.now();
        const snapshot: ActionSnapshot = {
          id: createId(),
          timestamp: now,
          actionType: 'task_edit',
          restoredStation: state.currentStation,
          previousActiveTask: { ...activeTask },
          previousHiddenQueueSnapshot: null,
          previousBacklogSnapshot: null,
          previousTreeChildrenIds: [],
          previousTimerState: null,
          previousRestAgreedMinutes: null,
          previousProjectState: null,
          previousStrikeState: null,
          previousDeferralUntil: activeTask.deferralUntil,
        };
        const nextPriority = opts?.priority ?? activeTask.priority;
        const nextCategory =
          opts?.priority !== undefined
            ? opts.priority === 'CRITICAL'
              ? 'urgent_survival'
              : activeTask.category === 'urgent_survival'
                ? 'growth_skill'
                : activeTask.category
            : activeTask.category;
        const nextMicroNote =
          opts?.microNote !== undefined
            ? stripEmojis(opts.microNote ?? '').trim().slice(0, 140) || null
            : activeTask.microNote;
        const updated: TaskItem = {
          ...activeTask,
          title: cleanTitle,
          normalizedKey: normalizeTaskKey(cleanTitle),
          priority: nextPriority,
          category: nextCategory,
          microNote: nextMicroNote,
          estimatedMinutes: Math.max(1, Math.round(estimatedMinutes || activeTask.estimatedMinutes)),
        };
        await db.tasks.put(updated);
        if (undoToastTimeout) clearTimeout(undoToastTimeout);
        undoToastTimeout = setTimeout(() => set({ undoToastVisible: false }), 4500);
        set({
          tasks: state.tasks.map((t) => (t.id === updated.id ? updated : t)),
          undoStack: pushUndoSnapshot(state.undoStack, snapshot),
          undoToastVisible: true,
          undoToastMessage: updated.title,
          lastActiveInteractionAt: now,
        });
      },

      updateTaskMicroNote: async (taskId, microNote) => {
        const state = get();
        const target = state.tasks.find((t) => t.id === taskId);
        if (!target) return;
        const cleanNote = stripEmojis(microNote).trim().slice(0, 140) || null;
        const updated: TaskItem = { ...target, microNote: cleanNote };
        await db.tasks.put(updated);
        set({
          tasks: state.tasks.map((t) => (t.id === updated.id ? updated : t)),
          lastActiveInteractionAt: Date.now(),
        });
      },

      applyManualShred: async (steps) => {
        const state = get();
        const activeTask = state.getActiveTask();
        const clean = steps.map((s) => s.trim()).filter(Boolean).slice(0, 3);
        if (!activeTask || clean.length === 0) return;

        const now = Date.now();
        playVoidSoundCue(state.settings.soundEffectsEnabled, 'shred');
        const { updatedParent, children } = createShreddedChildren(
          activeTask,
          clean.map((title, idx) => ({
            title,
            estimatedMinutes: Math.max(2, Math.round(activeTask.estimatedMinutes / clean.length)),
            chunkOrder: idx + 1,
          })),
          now
        );
        if (children[0]) {
          children[0] = { ...children[0], shownOnScreenAt: now };
        }

        let nextTimers = state.timerSessions;
        let prevTimerSnapshot: Partial<TimerSession> | null = null;
        if (state.activeTimerId && children[0]) {
          const running = state.timerSessions.find((t) => t.id === state.activeTimerId);
          if (running && running.taskId === activeTask.id) {
            prevTimerSnapshot = { ...running };
            const transferred: TimerSession = { ...running, taskId: children[0].id };
            await db.timerSessions.put(transferred);
            nextTimers = state.timerSessions.map((t) =>
              t.id === transferred.id ? transferred : t
            );
          }
        }

        const snapshot: ActionSnapshot = {
          id: createId(),
          timestamp: now,
          actionType: 'swipe_shred',
          restoredStation: 'zen_tunnel',
          previousActiveTask: { ...activeTask },
          previousHiddenQueueSnapshot: null,
          previousBacklogSnapshot: null,
          previousTreeChildrenIds: children.map((c) => c.id),
          previousTimerState: prevTimerSnapshot,
          previousRestAgreedMinutes: null,
          previousProjectState: null,
          previousStrikeState: null,
          previousDeferralUntil: activeTask.deferralUntil,
        };

        await db.tasks.bulkPut([updatedParent, ...children]);
        if (undoToastTimeout) clearTimeout(undoToastTimeout);
        undoToastTimeout = setTimeout(() => set({ undoToastVisible: false }), 4500);
        set({
          tasks: [
            ...state.tasks.map((t) => (t.id === updatedParent.id ? updatedParent : t)),
            ...children,
          ],
          timerSessions: nextTimers,
          pendingRestOffer: null,
          undoStack: pushUndoSnapshot(state.undoStack, snapshot),
          undoToastVisible: true,
          undoToastMessage: activeTask.title,
          redlineBlockedBanner: false,
          redlineBlockedTaskId: null,
          catPopupOpen: false,
          lastActiveInteractionAt: now,
        });
      },

      deferCriticalTask: async (reason, option) => {
        const state = get();
        const activeTask = state.getActiveTask();
        if (!activeTask) return;
        const isCritical = isCriticalDescendant(activeTask, state.tasks);
        const cleanReason =
          reason.trim() ||
          (isCritical ? '' : translate(state.settings.uiLanguage, 'catPopup.defaultNormalDeferReason'));
        if (!cleanReason) return;
        const now = Date.now();
        const deferralUntil: number | 'next_wake_up' =
          typeof option === 'object' && option !== null && typeof option.untilMs === 'number' && Number.isFinite(option.untilMs) && option.untilMs > now
            ? option.untilMs
            : typeof option === 'number' && Number.isFinite(option) && option > 0
              ? now + Math.round(option) * 60 * 1000
              : option === '+4_hours'
                ? now + 4 * 60 * 60 * 1000
                : 'next_wake_up';

        // Never leave activeTimerId orphaned when deferring the active task (paused-aware)
        let prevTimerSnapshot: Partial<TimerSession> | null = null;
        if (state.activeTimerId) {
          const prev = state.timerSessions.find((t) => t.id === state.activeTimerId);
          if (prev) prevTimerSnapshot = { ...prev };
        }
        const { updatedTimers: nextTimers, settledTimer: closedWork } = settleActiveWorkTimerSession(
          state.timerSessions,
          state.activeTimerId,
          now
        );
        if (closedWork) {
          await db.timerSessions.put(closedWork);
          platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
        }

        const snapshot: ActionSnapshot = {
          id: createId(),
          timestamp: now,
          actionType: 'deferral',
          restoredStation: 'zen_tunnel',
          previousActiveTask: { ...activeTask },
          previousHiddenQueueSnapshot: state.tasks
            .filter((t) => t.sessionId === activeTask.sessionId && t.status === 'hidden_queue')
            .map((t) => ({ ...t })),
          previousBacklogSnapshot: null,
          previousTreeChildrenIds: [],
          previousTimerState: prevTimerSnapshot,
          previousRestAgreedMinutes: null,
          previousProjectState: null,
          previousStrikeState: null,
          previousDeferralUntil: activeTask.deferralUntil,
        };

        const updatedStatus = deferralUntil === 'next_wake_up' ? 'parked_for_tomorrow' : 'deferred';
        const modified = state.tasks.map((t) =>
          t.id === activeTask.id
            ? { ...t, status: updatedStatus as TaskItem['status'], deferralUntil }
            : t
        );
        const sessionTasks = modified.filter((t) => t.sessionId === activeTask.sessionId);
        const otherTasks = modified.filter((t) => t.sessionId !== activeTask.sessionId);
        const { nextTask, updatedTasks: promoted } = promoteNextActiveTask(
          sessionTasks,
          state.currentSession?.batteryStart ?? 50,
          now
        );
        await db.tasks.bulkPut(promoted);
        await queueGhostSyncEvent({
          type: 'critical_deferral',
          taskId: activeTask.id,
          reason: cleanReason,
          option,
        });

        // Schedule real reminder notification when user enabled notifications in Settings
        const notifEnabled =
          state.settings.silentStandbyPingEnabled || state.settings.breakEndNudgeEnabled;
        if (notifEnabled && typeof deferralUntil === 'number' && deferralUntil > now) {
          const leadMs =
            activeTask.priority === 'CRITICAL' && deferralUntil - now >= 60 * 60_000
              ? 15 * 60_000
              : 0;
          await platformBridge.scheduleTaskReminder?.(
            activeTask.id,
            Math.max(now + 5000, deferralUntil - leadMs),
            'VoidCat',
            activeTask.title
          );
        }

        const nextSilentEvents = [
          ...(state.silentSystemEvents ?? []),
          {
            kind: 'critical_deferral',
            summary: `Deferred task "${activeTask.title}" until ${
              typeof deferralUntil === 'number' ? new Date(deferralUntil).toISOString() : deferralUntil
            }. Reason: ${cleanReason}`,
            timestamp: now,
          },
        ].slice(-30);

        if (undoToastTimeout) clearTimeout(undoToastTimeout);
        undoToastTimeout = setTimeout(() => set({ undoToastVisible: false }), 4500);

        set({
          tasks: [...otherTasks, ...promoted],
          timerSessions: nextTimers,
          activeTimerId: null,
          silentSystemEvents: nextSilentEvents,
          undoStack: pushUndoSnapshot(state.undoStack, snapshot),
          undoToastVisible: true,
          undoToastMessage: activeTask.title,
          pendingDeferralOffer: null,
          redlineBlockedBanner: false,
          redlineBlockedTaskId: null,
          lastDialogue: null,
          lastDialogueTaskId: null,
          catPopupOpen: false,
          currentStation: nextTask ? 'zen_tunnel' : 'queue_clear',
          lastActiveInteractionAt: now,
        });
        if (prevTimerSnapshot) {
          await platformBridge.syncWidgetState('idle_pending');
        }
      },

      addReminder: async ({ text, triggerAtMs }) => {
        const cleanText = stripInternalMemoryTags(stripEmojis(text)).trim();
        if (!cleanText || !Number.isFinite(triggerAtMs) || triggerAtMs <= Date.now()) {
          return null;
        }
        const now = Date.now();
        const { isoDate, time24h } = toIsoDateAndTime24(triggerAtMs);
        const rem: ScheduledReminder = {
          id: `rem_${createId()}`,
          text: cleanText,
          triggerAtMs,
          isoDate,
          time24h,
          createdAt: now,
        };
        await db.reminders.put(rem);
        const nextList = [...get().reminders, rem].sort((a, b) => a.triggerAtMs - b.triggerAtMs);
        set({ reminders: nextList });
        await platformBridge.scheduleTaskReminder?.(rem.id, rem.triggerAtMs, 'VoidCat', rem.text);
        broadcastChange('reminders');
        return rem;
      },

      updateReminder: async (id, { text, triggerAtMs }) => {
        const cleanText = stripInternalMemoryTags(stripEmojis(text)).trim();
        if (!id || !cleanText || !Number.isFinite(triggerAtMs) || triggerAtMs <= Date.now()) {
          return null;
        }
        const existing = await db.reminders.get(id);
        if (!existing) return null;
        const { isoDate, time24h } = toIsoDateAndTime24(triggerAtMs);
        const updated: ScheduledReminder = {
          ...existing,
          text: cleanText,
          triggerAtMs,
          isoDate,
          time24h,
        };
        platformBridge.cancelTaskReminder?.(id);
        await db.reminders.put(updated);
        const nextList = get()
          .reminders.map((r) => (r.id === id ? updated : r))
          .sort((a, b) => a.triggerAtMs - b.triggerAtMs);
        set({ reminders: nextList });
        await platformBridge.scheduleTaskReminder?.(
          updated.id,
          updated.triggerAtMs,
          'VoidCat',
          updated.text
        );
        broadcastChange('reminders');
        return updated;
      },

      deleteReminder: async (id) => {
        if (!id) return;
        platformBridge.cancelTaskReminder?.(id);
        await db.reminders.delete(id);
        set({ reminders: get().reminders.filter((r) => r.id !== id) });
        broadcastChange('reminders');
      },

      fireDueReminders: async (nowMs = Date.now(), firedId) => {
        // Atomic Dexie read-write transaction so concurrent tickers/events/tabs never double-create a task card
        const txResult = await db.transaction(
          'rw',
          db.reminders,
          db.dailySessions,
          db.tasks,
          async () => {
            const dbList = await db.reminders.toArray();
            if (!dbList.length) return null;
            const due = dbList.filter(
              (r) => (firedId && r.id === firedId) || r.triggerAtMs <= nowMs
            );
            if (!due.length) return null;

            const dueIds = new Set(due.map((r) => r.id));
            const remaining = dbList
              .filter((r) => !dueIds.has(r.id))
              .sort((a, b) => a.triggerAtMs - b.triggerAtMs);
            await db.reminders.bulkDelete(due.map((r) => r.id));

            const curState = get();
            let targetSessionId = curState.activeSessionId;
            let nextSession = curState.currentSession;
            let createdNewSession = false;
            if (!targetSessionId || !nextSession || nextSession.wasClosedCleanly) {
              targetSessionId = createId();
              nextSession = {
                id: targetSessionId,
                startedAt: nowMs,
                endedAt: null,
                batteryStart: curState.batteryDraft ?? 50,
                batteryRecalibratedPostLeisure: null,
                brainDumpRaw: '',
                wasZeroDay: false,
                wasEmergencyFrozen: false,
                emergencyFreezeReason: null,
                wasClosedCleanly: false,
                pauseMode: null,
                urgesCaughtCount: 0,
                urgesExitedEarlyCount: 0,
                endedIntoHibernationAt: null,
                skippedLongBreakCrash: false,
              };
              await db.dailySessions.put(nextSession);
              createdNewSession = true;
            }

            const dbSessionTasks = await db.tasks
              .where('sessionId')
              .equals(targetSessionId)
              .toArray();
            const existingKeys = new Set(
              dbSessionTasks
                .filter((t) => t.status === 'active' || t.status === 'hidden_queue')
                .map((t) => t.normalizedKey)
            );
            const activeInSession = dbSessionTasks.find((t) => t.status === 'active') ?? null;
            const hasRunningWorkTimer = Boolean(curState.activeTimerId);
            // If no focus timer is running, promote the newly-fired reminder straight to the screen
            // immediately (zero AI/network delay) and safely park the idle previous card in hidden_queue.
            const demotedTasks: TaskItem[] = [];
            let hasActiveInSession = Boolean(activeInSession && hasRunningWorkTimer);

            const createdCards: TaskItem[] = [];
            for (let i = 0; i < due.length; i++) {
              const r = due[i];
              const cleanTitle = stripInternalMemoryTags(stripEmojis(r.text)).trim();
              const normKey = normalizeTaskKey(cleanTitle);
              if (!cleanTitle || !normKey || existingKeys.has(normKey)) continue;
              existingKeys.add(normKey);
              const becomeActive = !hasActiveInSession;
              if (becomeActive) {
                hasActiveInSession = true;
                if (activeInSession && demotedTasks.length === 0) {
                  demotedTasks.push({ ...activeInSession, status: 'hidden_queue' });
                }
              }
              createdCards.push({
                id: createId(),
                sessionId: targetSessionId,
                parentTaskId: null,
                chunkOrder: null,
                title: cleanTitle,
                normalizedKey: normKey,
                priority: hasExplicitUrgencyOrCriticalCue(cleanTitle, cleanTitle)
                  ? 'CRITICAL'
                  : 'NORMAL',
                category: 'urgent_survival',
                status: becomeActive ? 'active' : 'hidden_queue',
                estimatedMinutes: 15,
                actualDeepWorkMinutes: 0,
                startedAt: null,
                shownOnScreenAt: becomeActive ? nowMs : null,
                completedAt: null,
                isSuspectFakeSwipe: false,
                isExtrovertTask: false,
                copyablePayload: null,
                projectId: null,
                deferralUntil: null,
                createdAt: nowMs + i,
              });
            }
            if (demotedTasks.length > 0 || createdCards.length > 0) {
              await db.tasks.bulkPut([...demotedTasks, ...createdCards]);
            }

            return { due, remaining, createdCards, demotedTasks, nextSession, targetSessionId, createdNewSession };
          }
        );

        if (!txResult) return 0;
        const { due, remaining, createdCards, demotedTasks, nextSession, targetSessionId } = txResult;
        for (const r of due) {
          platformBridge.cancelTaskReminder?.(r.id);
          dispatchReminderNotificationIfNeeded(r.id, 'VoidCat', r.text, r.triggerAtMs);
        }

        const latestState = get();
        const demotedIds = new Set(demotedTasks.map((t) => t.id));
        const existingTaskIds = new Set(latestState.tasks.map((t) => t.id));
        const newCardsOnly = createdCards.filter((c) => !existingTaskIds.has(c.id));
        const shouldOpenTunnel =
          newCardsOnly.some((t) => t.status === 'active') &&
          (latestState.currentStation === 'queue_clear' ||
            latestState.currentStation === 'hibernation' ||
            latestState.currentStation === 'boot_dump');

        set({
          reminders: remaining,
          ...(newCardsOnly.length > 0 || demotedIds.size > 0
            ? {
                tasks: [
                  ...latestState.tasks.map((t) =>
                    demotedIds.has(t.id) ? { ...t, status: 'hidden_queue' as const } : t
                  ),
                  ...newCardsOnly,
                ],
                currentSession: nextSession,
                activeSessionId: targetSessionId,
              }
            : {}),
          ...(shouldOpenTunnel ? { currentStation: 'zen_tunnel', catEyeState: 'ready' } : {}),
        });
        broadcastChange('reminders');
        return due.length;
      },

      checkDueScheduledTasks: async () => {
        const state = get();
        const now = Date.now();
        await get().fireDueReminders(now);

        // Keep legacy inline dated memory reminders pruned even when app stays open across midnight
        const todayIsoNow = buildSystemTemporalGrounding(now, state.settings.uiLanguage).gregorian_iso;
        const curMem = get().memory;
        const prunedMem = pruneExpiredMemoryReminders(
          curMem.coreMemoryText,
          curMem.manualMemoryLines,
          todayIsoNow
        );
        if (prunedMem.removedCount > 0) {
          const nextMem = { ...curMem, coreMemoryText: prunedMem.prunedText };
          await db.compactedMemory.put(nextMem);
          set({ memory: nextMem });
        }

        // Auto-rollover stale sessions from an earlier local calendar day when waking the app without reload
        const safeRolloverStation =
          state.currentStation !== 'privacy_lock' &&
          state.currentStation !== 'socratic_autopsy' &&
          state.currentStation !== 'catch_up_autopsy' &&
          state.currentStation !== 'shutdown_validation' &&
          state.currentStation !== 'survival_sky' &&
          state.currentStation !== 'rest_active' &&
          state.currentStation !== 'rest_overtime';
        const closedSessionsForCutoff = await db.dailySessions
          .toArray()
          .then((list) => list.filter((s) => s.wasClosedCleanly))
          .catch(() => []);
        const adaptiveCutoff = computeAdaptiveDayCutoffHour(
          closedSessionsForCutoff,
          state.settings.dayCutoffHour
        );
        if (
          safeRolloverStation &&
          state.currentSession &&
          shouldAutoRolloverSession({
            sessionStartedAt: state.currentSession.startedAt,
            hasRunningWorkTimer: Boolean(state.activeTimerId),
            nowMs: now,
            cutoffHour: adaptiveCutoff,
            lastActiveInteractionAt: state.lastActiveInteractionAt,
          })
        ) {
          const rolled = await rolloverStaleSessionRecord({
            openSession: state.currentSession,
            tasks: state.tasks,
            timerSessions: state.timerSessions,
            constellationPoints: state.constellationPoints,
            lang: state.settings.uiLanguage,
            cutoffHour: adaptiveCutoff,
            now,
          });
          set({
            tasks: rolled.tasks,
            constellationPoints: rolled.constellationPoints,
            timerSessions: rolled.timerSessions,
            currentSession: null,
            activeSessionId: null,
            lastClosedSession: rolled.closedSession,
            lastAutoRolloverNotice: rolled.autoRolloverNotice,
            effectiveDayCutoffHour: adaptiveCutoff,
            chatMessages: [],
            activeTimerId: null,
            activeRestTimerId: null,
            currentStation: 'hibernation',
            catEyeState: 'hibernation',
            lastActiveInteractionAt: now,
          });
          void stopForegroundTimer();
          await platformBridge.syncWidgetState('hibernation');
          broadcastChange('auto_day_rollover');
          return 0;
        }

        // Auto-expire any finished or abandoned urge wave when returning after a long absence
        if (state.urgeStartedAt !== null) {
          const { urgeExpired } = resolveExpiredRuntimeTransientState({
            urgeStartedAt: state.urgeStartedAt,
            urgeDurationMs: state.urgeDurationMs,
            lastActiveInteractionAt: state.lastActiveInteractionAt,
            urgeTimerRunning: state.urgeTimerRunning,
            nowMs: now,
          });
          if (urgeExpired) {
            const hasActive = Boolean(state.getActiveTask());
            set({
              urgeStartedAt: null,
              urgeTimerRunning: false,
              urgeTitle: null,
              urgeReplacement: null,
              urgeDialogue: null,
              ...(state.currentStation === 'urge_surfing'
                ? { currentStation: hasActive ? 'zen_tunnel' : 'queue_clear' }
                : {}),
            });
          }
        }

        const dueTasks = state.tasks.filter(
          (t) =>
            t.status === 'deferred' &&
            typeof t.deferralUntil === 'number' &&
            Number.isFinite(t.deferralUntil) &&
            t.deferralUntil <= now
        );
        if (dueTasks.length === 0 || !state.activeSessionId || state.currentStation === 'hibernation') {
          return 0;
        }

        const targetSessionId = state.activeSessionId ?? dueTasks[0].sessionId;
        let hasActiveInSession = state.tasks.some(
          (t) => t.status === 'active' && t.sessionId === targetSessionId
        );
        const dueIdSet = new Set(dueTasks.map((t) => t.id));
        const promotedList: TaskItem[] = [];

        const updatedAll = state.tasks.map((t) => {
          if (!dueIdSet.has(t.id)) return t;
          const becomeActive = !hasActiveInSession;
          if (becomeActive) hasActiveInSession = true;
          const nextTask: TaskItem = {
            ...t,
            sessionId: targetSessionId,
            status: becomeActive ? 'active' : 'hidden_queue',
            deferralUntil: null,
            shownOnScreenAt: becomeActive ? now : null,
          };
          promotedList.push(nextTask);
          platformBridge.cancelTaskReminder?.(t.id);
          return nextTask;
        });

        await db.tasks.bulkPut(promotedList);
        const shouldEnterTunnel =
          state.currentStation === 'queue_clear' &&
          promotedList.some((t) => t.status === 'active');

        set({
          tasks: updatedAll,
          ...(shouldEnterTunnel ? { currentStation: 'zen_tunnel' } : {}),
        });
        return promotedList.length;
      },

      addMidDayThought: async (
        title,
        priority = 'NORMAL',
        estimatedMinutes = 15,
        activateNow = false
      ) => {
        const clean = stripEmojis(title).trim();
        if (!clean) return;
        const normKey = normalizeTaskKey(clean);
        if (!normKey) return;
        const state = get();
        const now = Date.now();
        let sessionId = state.activeSessionId;
        let nextSession = state.currentSession;
        if (!sessionId || !nextSession || nextSession.wasClosedCleanly) {
          sessionId = createId();
          nextSession = {
            id: sessionId,
            startedAt: now,
            endedAt: null,
            batteryStart: state.batteryDraft ?? 50,
            batteryRecalibratedPostLeisure: null,
            brainDumpRaw: '',
            wasZeroDay: false,
            wasEmergencyFrozen: false,
            emergencyFreezeReason: null,
            wasClosedCleanly: false,
            pauseMode: null,
            urgesCaughtCount: 0,
            urgesExitedEarlyCount: 0,
            endedIntoHibernationAt: null,
          };
          await db.dailySessions.put(nextSession);
        }

        const existingOpenMatch = get().tasks.find(
          (t) =>
            t.sessionId === sessionId &&
            (t.status === 'active' || t.status === 'hidden_queue') &&
            t.normalizedKey === normKey
        );
        if (existingOpenMatch) {
          if (activateNow && existingOpenMatch.status === 'hidden_queue') {
            const curActive = get().getActiveTask();
            const promoted: TaskItem = {
              ...existingOpenMatch,
              status: 'active',
              shownOnScreenAt: now,
            };
            const toPut: TaskItem[] = curActive
              ? [{ ...curActive, status: 'hidden_queue', shownOnScreenAt: null }, promoted]
              : [promoted];
            await db.tasks.bulkPut(toPut);
            const putMap = new Map(toPut.map((t) => [t.id, t]));
            set({
              tasks: get().tasks.map((t) => putMap.get(t.id) ?? t),
              currentStation:
                get().currentStation === 'queue_clear' || get().currentStation === 'dumb_mode'
                  ? 'zen_tunnel'
                  : get().currentStation,
              lastActiveInteractionAt: now,
            });
          }
          return;
        }

        const prevActive = state.getActiveTask();
        const shouldBecomeActive = Boolean(!prevActive || activateNow);
        const safeMins = Math.min(240, Math.max(1, Math.round(estimatedMinutes || 15)));

        let nextTimers = state.timerSessions;
        let nextActiveTimerId = state.activeTimerId;
        let settledPrevTimer: Partial<TimerSession> | null = null;
        if (activateNow && prevActive && state.activeTimerId) {
          const prev = state.timerSessions.find((t) => t.id === state.activeTimerId);
          if (prev) settledPrevTimer = { ...prev };
          const settled = settleActiveWorkTimerSession(state.timerSessions, state.activeTimerId, now);
          nextTimers = settled.updatedTimers;
          if (settled.settledTimer) {
            await db.timerSessions.put(settled.settledTimer);
            nextActiveTimerId = null;
            platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
          }
        }

        const demotedActive: TaskItem | null =
          activateNow && prevActive
            ? { ...prevActive, status: 'hidden_queue', shownOnScreenAt: null }
            : null;

        const item: TaskItem = {
          id: createId(),
          sessionId: sessionId!,
          parentTaskId: null,
          chunkOrder: null,
          title: clean,
          normalizedKey: normalizeTaskKey(clean),
          priority,
          category: priority === 'CRITICAL' ? 'urgent_survival' : 'growth_skill',
          status: shouldBecomeActive ? 'active' : 'hidden_queue',
          estimatedMinutes: safeMins,
          actualDeepWorkMinutes: 0,
          startedAt: null,
          shownOnScreenAt: shouldBecomeActive ? now : null,
          completedAt: null,
          isSuspectFakeSwipe: false,
          isExtrovertTask: false,
          copyablePayload: null,
          projectId: null,
          deferralUntil: null,
          createdAt: now,
        };

        const toPut: TaskItem[] = demotedActive ? [demotedActive, item] : [item];
        await db.tasks.bulkPut(toPut);

        const nextTasks = state.tasks
          .map((t) => (demotedActive && t.id === demotedActive.id ? demotedActive : t))
          .concat(item);

        const snapshot: ActionSnapshot = {
          id: createId(),
          timestamp: now,
          actionType: 'ai_batch_mutation',
          restoredStation: state.currentStation,
          previousActiveTask: prevActive ? { ...prevActive } : null,
          previousHiddenQueueSnapshot: state.tasks
            .filter((t) => t.sessionId === sessionId && t.status === 'hidden_queue')
            .map((t) => ({ ...t })),
          previousBacklogSnapshot: null,
          previousTreeChildrenIds: [item.id],
          previousTimerState: settledPrevTimer,
          previousRestAgreedMinutes: null,
          previousProjectState: null,
          previousStrikeState: null,
          previousDeferralUntil: null,
        };
        if (undoToastTimeout) clearTimeout(undoToastTimeout);
        undoToastTimeout = setTimeout(() => set({ undoToastVisible: false }), 4500);

        set({
          activeSessionId: sessionId,
          currentSession: nextSession,
          tasks: nextTasks,
          timerSessions: nextTimers,
          activeTimerId: nextActiveTimerId,
          midDayDumpCount: state.midDayDumpCount + 1,
          undoStack: pushUndoSnapshot(state.undoStack, snapshot),
          undoToastVisible: true,
          undoToastMessage: item.title,
          currentStation:
            shouldBecomeActive && (state.currentStation === 'queue_clear' || state.currentStation === 'dumb_mode')
              ? 'zen_tunnel'
              : state.currentStation,
          lastActiveInteractionAt: now,
        });
      },

      undoLastAction: async () => {
        const state = get();
        const { snapshot, remainingStack } = popUndoSnapshot(state.undoStack);
        if (!snapshot) return false;
        set({ undoToastVisible: false });

        let nextTasks = [...state.tasks];

        if (snapshot.previousTreeChildrenIds.length > 0) {
          const rmSet = new Set(snapshot.previousTreeChildrenIds);
          nextTasks = nextTasks.filter((t) => !rmSet.has(t.id));
          await db.tasks.bulkDelete(snapshot.previousTreeChildrenIds);
        }

        if (snapshot.createdProjectFollowUpId) {
          nextTasks = nextTasks.filter((t) => t.id !== snapshot.createdProjectFollowUpId);
          await db.tasks.delete(snapshot.createdProjectFollowUpId);
        }

        if (snapshot.previousParentStates && snapshot.previousParentStates.length > 0) {
          for (const prevParent of snapshot.previousParentStates) {
            const idx = nextTasks.findIndex((t) => t.id === prevParent.id);
            if (idx >= 0) nextTasks[idx] = { ...prevParent };
            else nextTasks.push({ ...prevParent });
          }
          await db.tasks.bulkPut(snapshot.previousParentStates);
        }

        if (snapshot.previousActiveTask) {
          const prevActive = { ...snapshot.previousActiveTask };
          const demotedRows: TaskItem[] = [];
          nextTasks = nextTasks.map((t) => {
            if (t.sessionId === prevActive.sessionId && t.status === 'active' && t.id !== prevActive.id) {
              const demoted = { ...t, status: 'hidden_queue' as const };
              demotedRows.push(demoted);
              return demoted;
            }
            return t;
          });
          const idx = nextTasks.findIndex((t) => t.id === prevActive.id);
          if (idx >= 0) {
            nextTasks[idx] = prevActive;
          } else {
            nextTasks.push(prevActive);
          }
          await db.tasks.bulkPut([...demotedRows, prevActive]);
        }

        if (snapshot.previousHiddenQueueSnapshot) {
          for (const qItem of snapshot.previousHiddenQueueSnapshot) {
            const idx = nextTasks.findIndex((t) => t.id === qItem.id);
            if (idx >= 0) nextTasks[idx] = { ...qItem };
            else nextTasks.push({ ...qItem });
          }
          await db.tasks.bulkPut(snapshot.previousHiddenQueueSnapshot);
        }

        if (snapshot.previousBacklogSnapshot) {
          await db.archiveBacklog.clear();
          if (snapshot.previousBacklogSnapshot.length) {
            await db.archiveBacklog.bulkPut(snapshot.previousBacklogSnapshot);
          }
        }

        if (snapshot.previousProjectState) {
          await db.activeProjects.put(snapshot.previousProjectState);
        }

        if (snapshot.previousStrikeState) {
          await db.strikeCounters.put(snapshot.previousStrikeState);
        } else if (snapshot.createdStrikeKey) {
          await db.strikeCounters.delete(snapshot.createdStrikeKey);
        }

        let nextTimers = state.timerSessions;
        let nextActiveTimerId = state.activeTimerId;
        let nextActiveRestTimerId = state.activeRestTimerId;

        if (snapshot.createdRestTimerId) {
          nextTimers = nextTimers.filter((t) => t.id !== snapshot.createdRestTimerId);
          await db.timerSessions.delete(snapshot.createdRestTimerId);
          if (nextActiveRestTimerId === snapshot.createdRestTimerId) {
            nextActiveRestTimerId = null;
          }
        }

        if (snapshot.previousTimerState?.id) {
          const restoredTimer = snapshot.previousTimerState as TimerSession;
          await db.timerSessions.put(restoredTimer);
          nextTimers = nextTimers.map((t) => (t.id === restoredTimer.id ? restoredTimer : t));
          if (restoredTimer.workStartedAt && !restoredTimer.workStoppedAt) {
            nextActiveTimerId = restoredTimer.id;
          }
        }

        if (snapshot.previousRestAgreedMinutes !== null && nextActiveRestTimerId) {
          const rt = nextTimers.find((t) => t.id === nextActiveRestTimerId);
          if (rt) {
            const updatedRt = { ...rt, restAgreedMinutes: snapshot.previousRestAgreedMinutes };
            await db.timerSessions.put(updatedRt);
            nextTimers = nextTimers.map((t) => (t.id === updatedRt.id ? updatedRt : t));
          }
        }

        const restoredRestOffer: PendingRestOffer | null =
          snapshot.restoredStation === 'rest_prompt'
            ? snapshot.previousRestOffer ??
              (snapshot.previousRestAgreedMinutes
                ? {
                    suggestedMinutes: snapshot.previousRestAgreedMinutes,
                    effortRecognition: null,
                    dialogue: translate(state.settings.uiLanguage, 'store.postDoneRestPrompt'),
                    isLongBreakAdvice: false,
                    isShiftEnd: false,
                    biologicalNote: null,
                  }
                : null)
            : null;

        if (!nextActiveRestTimerId) {
          platformBridge.cancelTimedNotification?.('voidcat-break-end');
        }
        if (!nextActiveTimerId) {
          platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
        }

        set({
          tasks: nextTasks,
          timerSessions: nextTimers,
          activeTimerId: nextActiveTimerId,
          activeRestTimerId: nextActiveRestTimerId,
          pendingTimerCheck: null,
          pendingRestOffer: restoredRestOffer,
          ...(typeof snapshot.previousPomodoroCycleBaselineMs === 'number'
            ? { pomodoroCycleBaselineMs: snapshot.previousPomodoroCycleBaselineMs }
            : {}),
          archiveBacklog: snapshot.previousBacklogSnapshot ?? state.archiveBacklog,
          activeProjects: snapshot.previousProjectState
            ? state.activeProjects.map((p) =>
                p.id === snapshot.previousProjectState!.id ? snapshot.previousProjectState! : p
              )
            : state.activeProjects,
          undoStack: remainingStack,
          undoToastVisible: false,
          redlineBlockedBanner: false,
          redlineBlockedTaskId: null,
          lastDialogue: null,
          lastDialogueTaskId: null,
          currentStation: snapshot.restoredStation,
          lastActiveInteractionAt: Date.now(),
        });
        await platformBridge.syncWidgetState(
          nextActiveTimerId || nextActiveRestTimerId ? 'active_timer' : 'idle_pending'
        );
        broadcastChange('undo');
        return true;
      },

      startUrgeSurfing: async (replacement, durationMinutes = 10, dialogue, title) => {
        const state = get();
        const now = Date.now();
        const clampedMins = Math.min(45, Math.max(1, Math.round(durationMinutes || 10)));
        if (state.currentSession) {
          const updated = {
            ...state.currentSession,
            urgesCaughtCount: state.currentSession.urgesCaughtCount + 1,
          };
          await db.dailySessions.put(updated);
          set({ currentSession: updated });
        }
        // Auto-start countdown immediately for Urge Surfing (no pause button)
        set({
          urgeStartedAt: now,
          urgeTimerRunning: true,
          urgeDurationMs: clampedMins * 60 * 1000,
          urgeTitle: title?.trim() ? stripEmojis(title.trim()) : null,
          urgeReplacement: replacement?.trim() ? stripEmojis(replacement.trim()) : null,
          urgeDialogue: dialogue?.trim() ? stripEmojis(dialogue.trim()) : null,
          currentStation: 'urge_surfing',
          catPopupOpen: false,
          lastActiveInteractionAt: now,
        });
      },

      exitUrgeSurfing: async (earlyExit) => {
        const state = get();
        if (earlyExit && state.currentSession) {
          const updated = {
            ...state.currentSession,
            urgesExitedEarlyCount: state.currentSession.urgesExitedEarlyCount + 1,
          };
          await db.dailySessions.put(updated);
          set({ currentSession: updated });
        }
        const hasActive = Boolean(get().getActiveTask());
        set({
          urgeStartedAt: null,
          urgeTimerRunning: false,
          urgeDurationMs: URGE_WAVE_MS,
          urgeTitle: null,
          urgeReplacement: null,
          urgeDialogue: null,
          currentStation: hasActive ? 'zen_tunnel' : 'queue_clear',
          lastActiveInteractionAt: Date.now(),
        });
      },

      editRestMinutesLive: async (minutes) => {
        const state = get();
        const clamped = Math.min(90, Math.max(1, Math.round(minutes)));
        if (state.currentStation === 'rest_prompt' && state.pendingRestOffer) {
          set({
            pendingRestOffer: { ...state.pendingRestOffer, suggestedMinutes: clamped },
          });
          return;
        }
        const rt = state.getActiveRestTimer();
        if (!rt) return;

        const now = Date.now();
        const snapshot: ActionSnapshot = {
          id: createId(),
          timestamp: now,
          actionType: 'rest_edit',
          restoredStation: state.currentStation,
          previousActiveTask: null,
          previousHiddenQueueSnapshot: null,
          previousBacklogSnapshot: null,
          previousTreeChildrenIds: [],
          previousTimerState: { ...rt },
          previousRestAgreedMinutes: rt.restAgreedMinutes,
          previousProjectState: null,
          previousStrikeState: null,
          previousDeferralUntil: null,
        };

        const updated: TimerSession = { ...rt, restAgreedMinutes: clamped };
        await db.timerSessions.put(updated);
        const { isOvertime } = calcRestRemainingAndOvertime(updated.restStartedAt, clamped, now);
        if (undoToastTimeout) clearTimeout(undoToastTimeout);
        undoToastTimeout = setTimeout(() => set({ undoToastVisible: false }), 4500);
        set({
          timerSessions: state.timerSessions.map((t) => (t.id === updated.id ? updated : t)),
          undoStack: pushUndoSnapshot(state.undoStack, snapshot),
          undoToastVisible: true,
          undoToastMessage: `${clamped}m`,
          currentStation: isOvertime ? 'rest_overtime' : 'rest_active',
          lastActiveInteractionAt: now,
        });
        if (!isOvertime && state.settings.breakEndNudgeEnabled && updated.restStartedAt) {
          void platformBridge.scheduleTimedNotification?.(
            'voidcat-break-end',
            updated.restStartedAt + clamped * 60_000,
            'VoidCat',
            buildDynamicNotificationBody({ kind: 'break_ended', lang: state.settings.uiLanguage, taskTitle: state.getActiveTask()?.title, minutes: clamped })
          );
          launchLiveForegroundTimerForState(get(), now);
        } else {
          platformBridge.cancelTimedNotification?.('voidcat-break-end');
          if (isOvertime) {
            void stopForegroundTimer();
          } else {
            launchLiveForegroundTimerForState(get(), now);
          }
        }
      },

      stopRestEarly: async () => {
        const state = get();
        const now = Date.now();
        platformBridge.cancelTimedNotification?.('voidcat-break-end');
        const { updatedTimers, closedTimers } = closeAllOpenRestTimers(state.timerSessions, now);
        if (closedTimers.length > 0) {
          await db.timerSessions.bulkPut(closedTimers);
        }
        const activeTask = state.getActiveTask();
        const hasActive = Boolean(activeTask);
        const nextBaselineMs = calcTaskAccumulatedWorkMs({
          taskId: activeTask?.id ?? null,
          sessionId: activeTask?.sessionId ?? state.activeSessionId,
          timerSessions: updatedTimers,
          activeTimerId: null,
          nowMs: now,
        });
        set({
          timerSessions: updatedTimers,
          activeRestTimerId: null,
          pendingRestOffer: null,
          pomodoroCycleBaselineMs: nextBaselineMs,
          currentStation: hasActive ? 'zen_tunnel' : 'queue_clear',
          lastActiveInteractionAt: now,
        });
        await platformBridge.syncWidgetState('idle_pending');
        void stopForegroundTimer();
        broadcastChange('rest_stop');
      },

      enterRestOvertime: () => {
        if (get().currentStation === 'rest_active') {
          set({ currentStation: 'rest_overtime' });
        }
      },

      submitRestOvertimeFeedback: async (reason) => {
        const state = get();
        const rt = state.getActiveRestTimer();
        const now = Date.now();
        const cleanReason = reason.trim();

        const { updatedTimers, closedTimers } = closeAllOpenRestTimers(state.timerSessions, now, {
          primaryRestId: rt?.id ?? null,
          overtimeReason: cleanReason || 'logged',
        });
        if (closedTimers.length > 0) {
          await db.timerSessions.bulkPut(closedTimers);
        }

        const primaryClosed = rt
          ? closedTimers.find((c) => c.id === rt.id) ?? closedTimers[0] ?? null
          : closedTimers[0] ?? null;
        const overtimeMin = primaryClosed?.restOvertimeMinutes ?? 1;

        let nextSession = state.currentSession;
        if (
          overtimeMin >= 15 &&
          state.skippedLongBreakAt &&
          nextSession &&
          !nextSession.skippedLongBreakCrash
        ) {
          nextSession = { ...nextSession, skippedLongBreakCrash: true };
          await db.dailySessions.put(nextSession);
        }

        const activeTask = state.getActiveTask();
        const hasActive = Boolean(activeTask);
        const nextBaselineMs = calcTaskAccumulatedWorkMs({
          taskId: activeTask?.id ?? null,
          sessionId: activeTask?.sessionId ?? state.activeSessionId,
          timerSessions: updatedTimers,
          activeTimerId: null,
          nowMs: now,
        });
        platformBridge.cancelTimedNotification?.('voidcat-break-end');
        // Record break overtime silently in background telemetry (no fake user chat bubbles!)
        const nextSilentEvents = [
          ...(state.silentSystemEvents ?? []),
          {
            kind: 'rest_overtime',
            summary: `Rest overtime +${overtimeMin}m${cleanReason ? ` — note: ${cleanReason.slice(0, 180)}` : ''}`,
            timestamp: now,
          },
        ].slice(-30);

        // Exit rest_overtime IMMEDIATELY before optional AI reflection so slow/failing AI never traps the user
        set({
          currentSession: nextSession,
          timerSessions: updatedTimers,
          activeRestTimerId: null,
          pendingRestOffer: null,
          pomodoroCycleBaselineMs: nextBaselineMs,
          silentSystemEvents: nextSilentEvents,
          lastDialogue: null,
          lastDialogueTaskId: null,
          currentStation: hasActive ? 'zen_tunnel' : 'queue_clear',
          lastActiveInteractionAt: now,
        });
        await platformBridge.syncWidgetState('idle_pending');
        void stopForegroundTimer();
        broadcastChange('rest_stop');

        if (!state.isOfflineDumbMode && cleanReason) {
          try {
            const { systemPrompt, ghostIds } = await buildCurrentPromptContext(
              get(),
              state.currentSession?.batteryStart ?? 50,
              'rest_overtime_eval'
            );
            const aiRes = await invokeVoidCatAI<RestOvertimeEvalResponse>({
              settings: state.settings,
              systemInstruction: systemPrompt,
              userPrompt: JSON.stringify({
                mode: 'rest_overtime_eval',
                live_local_clock: buildCompactLiveClockContext(Date.now(), state.settings.uiLanguage, cleanReason),
                overtime_minutes: overtimeMin,
                user_reason: cleanReason,
              }),
            });
            if (aiRes.ok && aiRes.data) {
              await acknowledgeGhostSyncEvents(ghostIds);
              if (aiRes.data.core_memory_update) {
                const nextCore = applyAndPruneCoreMemory(
                  get().memory.coreMemoryText,
                  aiRes.data.core_memory_update,
                  get().memory.manualMemoryLines,
                  get().settings.uiLanguage
                );
                if (nextCore !== (get().memory.coreMemoryText ?? '')) {
                  const nextMem = { ...get().memory, coreMemoryText: nextCore };
                  await db.compactedMemory.put(nextMem);
                  set({ memory: nextMem });
                }
              }
              if (aiRes.data.system_dialogue) {
                const replyText = stripEmojis(aiRes.data.system_dialogue);
                const activeAfter = get().getActiveTask();
                set({
                  lastDialogue: replyText,
                  lastDialogueTaskId: activeAfter?.id ?? null,
                });
              }
            }
          } catch {
            // Non-blocking reflection; user is already safely back in workspace
          }
        }
      },

      triggerEmergencyFreeze: async (reason) => {
        const state = get();
        const now = Date.now();
        const session = state.currentSession;
        const sessionTasks = state.tasks.filter((t) => !session || t.sessionId === session.id);

        const { updatedTimers, changedTimers } = settleSessionTimersOnExit(
          state.timerSessions,
          state.activeTimerId,
          now
        );
        if (changedTimers.length > 0) {
          await db.timerSessions.bulkPut(changedTimers);
        }
        platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
        platformBridge.cancelTimedNotification?.('voidcat-break-end');

        const { parked } = computeParkableCriticalTasks(sessionTasks);
        if (parked.length > 0) {
          await db.tasks.bulkPut(parked);
        }

        if (session) {
          const closedSession: DailySession = {
            ...session,
            endedAt: now,
            wasEmergencyFrozen: true,
            emergencyFreezeReason: reason.trim() || 'emergency',
            wasClosedCleanly: true,
            pauseMode: 'emergency_freeze',
            endedIntoHibernationAt: now,
          };
          await db.dailySessions.put(closedSession);
          set({ lastClosedSession: closedSession, currentSession: null, activeSessionId: null });
        }

        const nextMem: CompactedStateMemory = {
          ...state.memory,
          consecutiveEmergencyFreezes: state.memory.consecutiveEmergencyFreezes + 1,
          lastEmergencyFreezeAt: now,
        };
        await db.compactedMemory.put(nextMem);

        const parkedMap = new Map(parked.map((p) => [p.id, p]));
        set({
          tasks: state.tasks.map((t) => parkedMap.get(t.id) ?? t),
          timerSessions: updatedTimers,
          memory: nextMem,
          activeTimerId: null,
          activeRestTimerId: null,
          pendingRestOffer: null,
          catPopupOpen: false,
          currentStation: 'hibernation',
          catEyeState: 'hibernation',
          lastActiveInteractionAt: now,
        });
        await platformBridge.syncWidgetState('hibernation');
        void stopForegroundTimer();
        if (state.settings.silentStandbyPingEnabled) {
          const { hours, minutes, delayMs } = calcStandbyDelayMs(state.settings);
          await platformBridge.scheduleStandbyPing(
            now + delayMs,
            buildDynamicNotificationBody({
              kind: 'standby_ping',
              lang: state.settings.uiLanguage,
              taskTitle: state.getActiveTask()?.title,
              hours,
              minutes,
              remainingCount: state.tasks.filter(
                (t) =>
                  t.status === 'active' ||
                  t.status === 'hidden_queue' ||
                  t.status === 'parked_for_tomorrow'
              ).length,
            })
          );
        }
      },

      pullBacklogToTunnel: async () => {
        const state = get();
        if (state.archiveBacklog.length === 0) return;
        const chosen = state.archiveBacklog[0];
        const now = Date.now();
        let sessionId = state.activeSessionId;
        let nextSession: DailySession | null = state.currentSession;
        if (!sessionId || !nextSession) {
          sessionId = sessionId ?? createId();
          const createdSession: DailySession = {
            id: sessionId,
            startedAt: now,
            endedAt: null,
            batteryStart: state.batteryDraft,
            batteryRecalibratedPostLeisure: null,
            brainDumpRaw: '',
            wasZeroDay: false,
            wasEmergencyFrozen: false,
            emergencyFreezeReason: null,
            wasClosedCleanly: false,
            pauseMode: null,
            urgesCaughtCount: 0,
            urgesExitedEarlyCount: 0,
            endedIntoHibernationAt: null,
          };
          nextSession = createdSession;
          await db.dailySessions.put(createdSession);
        }
        const newTask: TaskItem = {
          id: createId(),
          sessionId,
          parentTaskId: null,
          chunkOrder: null,
          title: chosen.title,
          normalizedKey: normalizeTaskKey(chosen.title),
          priority: 'NORMAL',
          category: chosen.category,
          status: 'active',
          estimatedMinutes: 15,
          actualDeepWorkMinutes: 0,
          startedAt: null,
          shownOnScreenAt: now,
          completedAt: null,
          isSuspectFakeSwipe: false,
          isExtrovertTask: false,
          copyablePayload: null,
          projectId: null,
          deferralUntil: null,
          createdAt: now,
        };
        await db.tasks.put(newTask);
        await db.archiveBacklog.delete(chosen.id);
        set({
          activeSessionId: sessionId,
          currentSession: nextSession,
          tasks: [...state.tasks, newTask],
          archiveBacklog: state.archiveBacklog.slice(1),
          currentStation: 'zen_tunnel',
          lastActiveInteractionAt: now,
        });
      },

      startFreshDumpFromQueueClear: () => {
        const state = get();
        const isOffline = state.isOfflineDumbMode;
        set({
          bootDumpReturnStation: state.currentStation,
          currentStation: isOffline ? 'dumb_mode' : 'boot_dump',
          bootDumpDraft: '',
          lastDialogue: null,
          lastDialogueTaskId: null,
          ...(isOffline
            ? { dumbModeDrafts: [], lastAiErrorKind: null, lastAiErrorMessage: null }
            : {}),
          lastActiveInteractionAt: Date.now(),
        });
      },

      cancelBootDumpToReturnStation: () => {
        const state = get();
        const ret = state.bootDumpReturnStation;
        const fallback: AppStation = state.getActiveTask() ? 'zen_tunnel' : 'queue_clear';
        set({
          bootDumpReturnStation: null,
          currentStation: ret ?? fallback,
          lastActiveInteractionAt: Date.now(),
        });
      },

      dismissZeroBasedReview: async () => {
        const nextMem: CompactedStateMemory = {
          ...get().memory,
          lastZeroBasedReviewAt: Date.now(),
        };
        await db.compactedMemory.put(nextMem);
        set({ memory: nextMem });
      },

      dropStaleBacklogAndParked: async () => {
        const state = get();
        const now = Date.now();
        const staleCutoff = now - SEVEN_DAYS_MS;
        const staleBacklogIds = state.archiveBacklog
          .filter((b) => b.createdAt < staleCutoff)
          .map((b) => b.id);
        if (staleBacklogIds.length > 0) {
          await db.archiveBacklog.bulkDelete(staleBacklogIds);
        }
        const staleParkedIds = state.tasks
          .filter((t) => t.status === 'parked_for_tomorrow' && t.createdAt < staleCutoff)
          .map((t) => t.id);
        if (staleParkedIds.length > 0) {
          await db.tasks.bulkDelete(staleParkedIds);
        }
        const nextMem: CompactedStateMemory = {
          ...state.memory,
          lastZeroBasedReviewAt: now,
        };
        await db.compactedMemory.put(nextMem);
        const staleBacklogSet = new Set(staleBacklogIds);
        const staleParkedSet = new Set(staleParkedIds);
        set({
          archiveBacklog: state.archiveBacklog.filter((b) => !staleBacklogSet.has(b.id)),
          tasks: state.tasks.filter((t) => !staleParkedSet.has(t.id)),
          memory: nextMem,
          lastActiveInteractionAt: now,
        });
      },

      requestNextTaskFromAI: async () => {
        const state = get();
        if (state.isAiBusy) return false;
        const lang = state.settings.uiLanguage;
        const now = Date.now();
        const battery = state.currentSession?.batteryStart ?? state.batteryDraft ?? 50;
        const todayIso = buildSystemTemporalGrounding(now, lang).gregorian_iso;
        const existingSessionId = state.activeSessionId;
        const sessionTasks = existingSessionId
          ? state.tasks.filter((t) => t.sessionId === existingSessionId)
          : [];
        const allTodayTasks = state.tasks.filter(
          (t) =>
            (existingSessionId && t.sessionId === existingSessionId) ||
            now - t.createdAt < 24 * 60 * 60_000
        );

        const memEpoch = state.memory.memoryEpochAt ?? 0;
        // Isolate real user chat turns from auto-generated next_task prompts so repeated taps
        // on "Ask Void for Next Step" never cling to or echo the previous next_task reply.
        const realChatMessages = (state.chatMessages ?? []).filter(
          (m) => (memEpoch === 0 || m.timestamp >= memEpoch) && m.source !== 'next_task'
        );
        const hasRealUserChat = realChatMessages.some((m) => m.role === 'user');
        const previousChatTurns = hasRealUserChat
          ? realChatMessages.slice(-10).map((m) => ({ role: m.role, text: m.text }))
          : [];
        // Never re-inject the stale morning brainDumpRaw once the user has actually talked to Void in chat
        const effectiveBrainDumpForNext =
          hasRealUserChat ? '' : state.currentSession?.brainDumpRaw ?? '';

        const evalCtx = evaluateNextTaskContext({
          sessionTasks,
          allTodayTasks,
          brainDumpRaw: effectiveBrainDumpForNext,
          activeProjects: state.activeProjects,
          coreGoals: state.coreGoals,
          archiveBacklog: state.archiveBacklog,
          coreMemoryText: state.memory.coreMemoryText,
          memoryEntries: state.memory.entries,
          todayIso,
        });

        const avoidRepeatSuggestions = (state.recentNextTaskSuggestions ?? []).slice(-6);
        const previousVoidMessage = null;

        if (!tryAcquireCrossTabAiLock(TAB_ID)) {
          return false;
        }
        const myGen = ++activeAiCallGen;
        const myCancelEpoch = getAiCancelEpoch();
        set({
          isAiBusy: true,
          catEyeState: 'thinking',
          lastAiErrorKind: null,
          lastAiErrorMessage: null,
          lastActiveInteractionAt: now,
        });
        try {
          const { systemPrompt, ghostIds } = await buildCurrentPromptContext(
            get(),
            battery,
            'next_task'
          );
          if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch()) return false;
          const res = await invokeVoidCatAI<NextTaskResponse>({
            settings: state.settings,
            systemInstruction: systemPrompt,
            userPrompt: JSON.stringify({
              mode: 'next_task',
              live_local_clock: buildCompactLiveClockContext(Date.now(), lang),
              has_known_context: evalCtx.hasActionableContext,
              excluded_titles: evalCtx.excludedTitles,
              completed_today: evalCtx.completedTitles,
              verified_completed_today: evalCtx.verifiedCompletedTitles,
              rapid_unverified_completed_today: evalCtx.suspectCompletedTitles,
              voided_today: evalCtx.voidedTitles,
              voided_today_count: evalCtx.voidedCountToday,
              verified_deep_work_minutes_today: getActiveDailyTelemetry(
                state.currentSession,
                state.tasks,
                state.timerSessions
              ).deepWorkMinutes,
              rest_minutes_today: state.timerSessions
                .filter(
                  (ts) =>
                    (!existingSessionId || ts.sessionId === existingSessionId) &&
                    ts.restStartedAt !== null
                )
                .reduce(
                  (acc, ts) =>
                    acc +
                    Math.max(
                      0,
                      Math.round(((ts.restEndedAt ?? now) - (ts.restStartedAt as number)) / 60_000)
                    ),
                  0
                ),
              deferred_today: evalCtx.deferredTitles,
              unworked_brain_dump_items: evalCtx.unworkedBrainDumpTitles,
              remaining_project_steps: evalCtx.remainingProjectSteps.map((p) => ({
                id: p.projectId,
                title: p.projectTitle,
                remaining_steps: p.steps.slice(0, 4),
              })),
              available_backlog: evalCtx.availableBacklogTitles.slice(0, 6),
              core_goals: state.coreGoals.map((g) => g.title),
              battery_percent: battery,
              previous_chat_turns: previousChatTurns,
              already_suggested_do_not_repeat: avoidRepeatSuggestions,
              ...(previousVoidMessage ? { previous_void_message: previousVoidMessage } : {}),
            }),
            validate: (obj) =>
              typeof obj.system_dialogue === 'string' ||
              typeof obj.proactive_question === 'string' ||
              Boolean(obj.primary_task && typeof obj.primary_task.title === 'string') ||
              (Array.isArray(obj.hidden_queue) && obj.hidden_queue.length > 0),
          });

          if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch() || res.errorKind === 'cancelled') {
            return false;
          }
          if (!res.ok || !res.data) {
            const errKind = res.errorKind ?? 'network_timeout';
            const localizedErr = getLocalizedErrorMessage(lang, errKind);
            scheduleAiErrorAutoClear(() => set({ lastAiErrorMessage: null }));
            set({
              isAiBusy: false,
              ...(errKind === 'offline' ? { isOfflineDumbMode: true } : {}),
              catEyeState: errKind === 'offline' ? 'offline' : 'ready',
              lastAiErrorKind: errKind,
              lastAiErrorMessage: localizedErr,
            });
            return false;
          }

          await acknowledgeGhostSyncEvents(ghostIds);
          set({ isOfflineDumbMode: false });
          const parsed = res.data;
          const created: TaskItem[] = [];
          const blockedTitles = [...evalCtx.excludedTitles];
          const urgencyContextText = [
            effectiveBrainDumpForNext,
            ...evalCtx.unworkedBrainDumpTitles,
            ...evalCtx.availableBacklogTitles,
            state.memory.coreMemoryText ?? '',
          ].join('\n');

          let sessionId = existingSessionId;
          let nextSession: DailySession | null = state.currentSession;

          const hasSubstantiveUserChat = realChatMessages.some((m) => {
            if (m.role !== 'user') return false;
            const cleaned = m.text.trim().replace(/[.!?؟،,;:\s]+$/g, '').toLowerCase();
            if (!cleaned) return false;
            const pureGreeting = /^(hi|hello|hey|yo|سلام|درود|خوبی|چطوری|مرحبا|hola|salut|bonjour|hallo|merhaba|привет|你好|嗨|こんにちは|안녕|olá|oi|नमस्ते)(\s+(void|وُید|وید|cat|there|دوست|من))?$/i;
            return !pureGreeting.test(cleaned);
          });
          const canCreateTasks =
            (evalCtx.hasActionableContext || hasSubstantiveUserChat) && !parsed.needs_user_input;

          if (canCreateTasks && parsed.primary_task?.title) {
            const cleanTitle = stripInternalMemoryTags(stripEmojis(parsed.primary_task.title));
            const normKey = normalizeTaskKey(cleanTitle);
            if (
              normKey &&
              !isMetaPlaceholderTaskTitle(cleanTitle) &&
              !isDuplicateOrExcludedTaskTitle(cleanTitle, blockedTitles)
            ) {
              blockedTitles.push(cleanTitle);
              sessionId = sessionId ?? createId();
              const safeNextPrimaryPrio = resolveSafeTaskPriority(parsed.primary_task.priority, urgencyContextText, undefined, cleanTitle);
              created.push({
                id: createId(),
                sessionId,
                parentTaskId: null,
                chunkOrder: null,
                title: cleanTitle,
                normalizedKey: normKey,
                priority: safeNextPrimaryPrio,
                category: resolveSafeTaskCategory(parsed.primary_task.category, safeNextPrimaryPrio, urgencyContextText, cleanTitle),
                status: 'active',
                estimatedMinutes: Math.max(1, Math.round(parsed.primary_task.estimated_minutes || 15)),
                actualDeepWorkMinutes: 0,
                startedAt: null,
                shownOnScreenAt: now,
                completedAt: null,
                isSuspectFakeSwipe: false,
                isExtrovertTask: Boolean(parsed.primary_task.is_extrovert_task),
                copyablePayload: parsed.primary_task.copyable_payload ?? null,
                projectId: parsed.primary_task.project_id ?? null,
                deferralUntil: null,
                createdAt: now,
              });
            }
          }

          if (canCreateTasks && Array.isArray(parsed.hidden_queue)) {
            parsed.hidden_queue.forEach((item, idx) => {
              if (!item?.title) return;
              const cleanTitle = stripInternalMemoryTags(stripEmojis(item.title));
              const normKey = normalizeTaskKey(cleanTitle);
              if (
                !normKey ||
                isMetaPlaceholderTaskTitle(cleanTitle) ||
                isDuplicateOrExcludedTaskTitle(cleanTitle, blockedTitles)
              ) {
                return;
              }
              blockedTitles.push(cleanTitle);
              sessionId = sessionId ?? createId();
              const isFirst = created.length === 0;
              const safeNextItemPrio = resolveSafeTaskPriority(item.priority, urgencyContextText, undefined, cleanTitle);
              created.push({
                id: createId(),
                sessionId,
                parentTaskId: null,
                chunkOrder: null,
                title: cleanTitle,
                normalizedKey: normKey,
                priority: safeNextItemPrio,
                category: resolveSafeTaskCategory(item.category, safeNextItemPrio, urgencyContextText, cleanTitle),
                status: isFirst ? 'active' : 'hidden_queue',
                estimatedMinutes: Math.max(1, Math.round(item.estimated_minutes || 15)),
                actualDeepWorkMinutes: 0,
                startedAt: null,
                shownOnScreenAt: isFirst ? now : null,
                completedAt: null,
                isSuspectFakeSwipe: false,
                isExtrovertTask: Boolean(item.is_extrovert_task),
                copyablePayload: item.copyable_payload ?? null,
                projectId: item.project_id ?? null,
                deferralUntil: null,
                createdAt: now + idx + 1,
              });
            });
          }

          const normalizedDialogue = stripInternalMemoryTags(
            stripEmojis(
              typeof parsed.system_dialogue === 'string' && parsed.system_dialogue.trim()
                ? parsed.system_dialogue
                : typeof parsed.proactive_question === 'string'
                  ? parsed.proactive_question
                  : ''
            )
          );

          if (created.length > 0 && canCreateTasks) {
            const llmNextPrimaryTitle = parsed.primary_task?.title
              ? stripInternalMemoryTags(stripEmojis(parsed.primary_task.title))
              : null;
            const orderedCreated = sortTasksByEisenhowerBattery(created, battery).map((t, i) => ({
              ...t,
              status: (i === 0 ? 'active' : 'hidden_queue') as TaskItem['status'],
              shownOnScreenAt: i === 0 ? now : null,
            }));
            created.splice(0, created.length, ...orderedCreated);
            const syncedNextDialogue = reconcileDialogueWithActiveCard({
              dialogue: normalizedDialogue,
              llmPrimaryTitle: llmNextPrimaryTitle,
              actualActiveTitle: created[0]?.title ?? null,
              keptExistingActive: false,
              fallbackMessage: translate(lang, 'nextTask.sortedActiveCard', {
                title: created[0]?.title ?? '',
              }),
            });
            if (!nextSession && sessionId) {
              const createdSession: DailySession = {
                id: sessionId,
                startedAt: now,
                endedAt: null,
                batteryStart: battery,
                batteryRecalibratedPostLeisure: null,
                brainDumpRaw: '',
                wasZeroDay: false,
                wasEmergencyFrozen: false,
                emergencyFreezeReason: null,
                wasClosedCleanly: false,
                pauseMode: null,
                urgesCaughtCount: 0,
                urgesExitedEarlyCount: 0,
                endedIntoHibernationAt: null,
              };
              nextSession = createdSession;
              await db.dailySessions.put(createdSession);
            }
            await db.tasks.bulkPut(created);
            set({
              isAiBusy: false,
              catEyeState: 'ready',
              lastAiErrorKind: null,
              lastAiErrorMessage: null,
              activeSessionId: sessionId,
              currentSession: nextSession,
              tasks: [...get().tasks, ...created],
              pomodoroCycleBaselineMs: 0,
              lastDialogue: syncedNextDialogue,
              lastDialogueTaskId: created[0]?.id ?? null,
              recentNextTaskSuggestions: [
                ...(get().recentNextTaskSuggestions ?? []),
                created[0].title,
              ].slice(-8),
              pendingMutations: [],
              pendingDeferralOffer: null,
              pendingEscapeCheck: null,
              catPopupOpen: false,
              currentStation: 'zen_tunnel',
              lastActiveInteractionAt: now,
            });
            broadcastChange('next_task');
            return true;
          }

          // No concrete remaining tasks -> NEVER fabricate an unsolicited task and NEVER show stale old chat messages!
          // Open a CLEAN, fresh CatPopup prompt with ONLY Void's new question so the user can immediately reply
          // (or ask "suggest something yourself" / "پیشنهاد خودت بده") without getting stuck on QueueClearView.
          const honestReply = extractSafeAiDialogue(
            parsed as unknown as Record<string, unknown>,
            translate(lang, 'queueClear.proactivePromptFallback')
          );
          const freshPromptMsg: VoidChatMessage = {
            id: createId(),
            role: 'void',
            text: honestReply,
            timestamp: Date.now(),
            animate: true,
            source: 'next_task',
          };
          set({
            isAiBusy: false,
            catEyeState: 'ready',
            lastAiErrorKind: null,
            lastAiErrorMessage: null,
            lastDialogue: honestReply,
            lastDialogueTaskId: null,
            recentNextTaskSuggestions: [
              ...(get().recentNextTaskSuggestions ?? []),
              honestReply.slice(0, 120),
            ].slice(-8),
            chatMessages: capChatMessages(
              [
                ...get().chatMessages.map((m) => (m.animate ? { ...m, animate: false } : m)),
                freshPromptMsg,
              ],
              80
            ),
            pendingMutations: [],
            pendingDeferralOffer: null,
            pendingEscapeCheck: null,
            catPopupInitialTool: null,
            catPopupOpen: true,
            currentStation: 'queue_clear',
            lastActiveInteractionAt: now,
          });
          broadcastChange('next_task');
          return false;
        } finally {
          releaseCrossTabAiLock(TAB_ID);
          if (myGen === activeAiCallGen && get().isAiBusy) {
            set({ isAiBusy: false });
          }
        }
      },

      initiateShutdown: async () => {
        const state = get();
        const now = Date.now();
        const session = state.currentSession;
        const sessionTasks = state.tasks.filter((t) => session && t.sessionId === session.id);
        const sessionTimers = state.timerSessions.filter((t) => session && t.sessionId === session.id);

        const emptyWake = isAbortedEmptyWake({
          sessionTasksCount: sessionTasks.length,
          sessionTimersCount: sessionTimers.length,
          urgesCaughtCount: session?.urgesCaughtCount ?? 0,
        });

        set({
          catPopupOpen: false,
          shutdownReturnStation:
            state.currentStation === 'shutdown_validation'
              ? state.shutdownReturnStation
              : state.currentStation,
          shutdownIsEmptyWake: emptyWake,
          currentStation: 'shutdown_validation',
          lastActiveInteractionAt: now,
        });
      },

      cancelShutdown: () => {
        const state = get();
        const fallback: AppStation = state.getActiveTask() ? 'zen_tunnel' : 'queue_clear';
        const target =
          state.shutdownReturnStation && state.shutdownReturnStation !== 'shutdown_validation'
            ? state.shutdownReturnStation
            : fallback;
        set({
          currentStation: target,
          shutdownReturnStation: null,
          shutdownIsEmptyWake: false,
          lastActiveInteractionAt: Date.now(),
        });
      },

      cancelAutopsy: () => {
        const state = get();
        if (lastParkedCriticalBeforeAutopsy.length > 0) {
          const restored = lastParkedCriticalBeforeAutopsy.map((t) => ({ ...t }));
          lastParkedCriticalBeforeAutopsy = [];
          const restoredMap = new Map(restored.map((t) => [t.id, t]));
          void db.tasks.bulkPut(restored).catch(() => undefined);
          set({ tasks: get().tasks.map((t) => restoredMap.get(t.id) ?? t) });
        }
        const liveState = get();
        if (liveState.autopsyState?.mode === 'catch_up') {
          set({
            currentStation: 'return_gate',
            isAiBusy: false,
            lastActiveInteractionAt: Date.now(),
          });
          return;
        }
        const fallback: AppStation = liveState.getActiveTask() ? 'zen_tunnel' : 'queue_clear';
        const target =
          liveState.shutdownReturnStation &&
          liveState.shutdownReturnStation !== 'shutdown_validation' &&
          liveState.shutdownReturnStation !== 'socratic_autopsy'
            ? liveState.shutdownReturnStation
            : fallback;
        set({
          currentStation: target,
          autopsyState: null,
          shutdownReturnStation: null,
          isAiBusy: false,
          lastActiveInteractionAt: Date.now(),
        });
      },

      confirmEmptyWakeSleep: async () => {
        const state = get();
        const now = Date.now();
        const { updatedTimers: nextTimers, changedTimers } = settleSessionTimersOnExit(
          state.timerSessions,
          state.activeTimerId,
          now
        );
        if (changedTimers.length > 0) {
          await db.timerSessions.bulkPut(changedTimers);
        }
        platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
        platformBridge.cancelTimedNotification?.('voidcat-break-end');

        if (state.currentSession) {
          const aborted: DailySession = {
            ...state.currentSession,
            endedAt: now,
            wasClosedCleanly: true,
            pauseMode: 'aborted_empty_wake',
            endedIntoHibernationAt: now,
          };
          await db.dailySessions.put(aborted);
          set({ lastClosedSession: aborted, currentSession: null, activeSessionId: null });
        }

        set({
          timerSessions: nextTimers,
          activeTimerId: null,
          activeRestTimerId: null,
          pendingTimerCheck: null,
          pendingRestOffer: null,
          urgeStartedAt: null,
          shutdownReturnStation: null,
          shutdownIsEmptyWake: false,
          currentStation: 'hibernation',
          catEyeState: 'hibernation',
          lastActiveInteractionAt: now,
        });
        await platformBridge.syncWidgetState('hibernation');
        void stopForegroundTimer();
        if (state.settings.silentStandbyPingEnabled) {
          const { hours, minutes, delayMs } = calcStandbyDelayMs(state.settings);
          await platformBridge.scheduleStandbyPing(
            now + delayMs,
            buildDynamicNotificationBody({
              kind: 'standby_ping',
              lang: state.settings.uiLanguage,
              taskTitle: state.getActiveTask()?.title,
              hours,
              minutes,
              remainingCount: state.tasks.filter(
                (t) =>
                  t.status === 'active' ||
                  t.status === 'hidden_queue' ||
                  t.status === 'parked_for_tomorrow'
              ).length,
            })
          );
        }
        broadcastChange('empty_wake_sleep');
      },

      chooseTemporaryNap: async () => {
        const state = get();
        const now = Date.now();
        const { updatedTimers: nextTimers, changedTimers } = settleSessionTimersOnExit(
          state.timerSessions,
          state.activeTimerId,
          now
        );
        if (changedTimers.length > 0) {
          await db.timerSessions.bulkPut(changedTimers);
        }
        platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
        platformBridge.cancelTimedNotification?.('voidcat-break-end');

        const baseSession: DailySession = state.currentSession ?? {
          id: state.activeSessionId ?? createId(),
          startedAt: now,
          endedAt: null,
          batteryStart: state.batteryDraft ?? 50,
          batteryRecalibratedPostLeisure: null,
          brainDumpRaw: '',
          wasZeroDay: false,
          wasEmergencyFrozen: false,
          emergencyFreezeReason: null,
          wasClosedCleanly: false,
          pauseMode: null,
          urgesCaughtCount: 0,
          urgesExitedEarlyCount: 0,
          endedIntoHibernationAt: null,
        };
        const napped: DailySession = {
          ...baseSession,
          wasClosedCleanly: true,
          pauseMode: 'temporary_nap',
          endedIntoHibernationAt: now,
        };
        await db.dailySessions.put(napped);

        set({
          lastClosedSession: napped,
          currentSession: null,
          activeSessionId: napped.id,
          catchUpToFreshBoot: false,
          timerSessions: nextTimers,
          activeTimerId: null,
          activeRestTimerId: null,
          pendingTimerCheck: null,
          pendingRestOffer: null,
          urgeStartedAt: null,
          shutdownReturnStation: null,
          shutdownIsEmptyWake: false,
          currentStation: 'hibernation',
          catEyeState: 'hibernation',
          lastActiveInteractionAt: now,
        });
        await platformBridge.syncWidgetState('hibernation');
        void stopForegroundTimer();
        if (state.settings.silentStandbyPingEnabled) {
          const { hours, minutes, delayMs } = calcStandbyDelayMs(state.settings);
          await platformBridge.scheduleStandbyPing(
            now + delayMs,
            buildDynamicNotificationBody({
              kind: 'standby_ping',
              lang: state.settings.uiLanguage,
              taskTitle: state.getActiveTask()?.title,
              hours,
              minutes,
              remainingCount: state.tasks.filter(
                (t) =>
                  t.status === 'active' ||
                  t.status === 'hidden_queue' ||
                  t.status === 'parked_for_tomorrow'
              ).length,
            })
          );
        }
        broadcastChange('temporary_nap');
      },

      chooseFullEndDay: async (parkCriticalConfirmed = false) => {
        const state = get();
        if (state.isAiBusy) return;
        const now = Date.now();
        const lang = state.settings.uiLanguage;
        const session = state.currentSession;
        const sessionTasks = state.tasks.filter((t) => !session || t.sessionId === session.id);
        const { parked } = computeParkableCriticalTasks(sessionTasks);

        if (parked.length > 0 && !parkCriticalConfirmed) {
          return;
        }

        const { updatedTimers: nextTimers, changedTimers } = settleSessionTimersOnExit(
          state.timerSessions,
          state.activeTimerId,
          now
        );
        if (changedTimers.length > 0) {
          await db.timerSessions.bulkPut(changedTimers);
        }
        platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
        platformBridge.cancelTimedNotification?.('voidcat-break-end');

        set({
          timerSessions: nextTimers,
          activeTimerId: null,
          activeRestTimerId: null,
          pendingTimerCheck: null,
          pendingRestOffer: null,
          urgeStartedAt: null,
          shutdownReturnStation: null,
          shutdownIsEmptyWake: false,
        });

        if (parked.length > 0) {
          await db.tasks.bulkPut(parked);
          const parkedMap = new Map(parked.map((p) => [p.id, p]));
          set({ tasks: state.tasks.map((t) => parkedMap.get(t.id) ?? t) });
        }

        const activeSessionTasks = get().tasks.filter((t) => !session || t.sessionId === session.id);
        const telemetry = getActiveDailyTelemetry(session, activeSessionTasks, nextTimers);
        const autopsyChatSignal = computeSessionChatLoopSignal({
          chatMessages: get().chatMessages,
          sessionStartedAt: session?.startedAt ?? null,
          verifiedDeepWorkMinutes: telemetry.deepWorkMinutes,
          rootDoneCount: telemetry.rootDoneCount,
          hasActiveWorkTimer: false,
        });
        const existingLogs = await db.dailyAutopsyLogs.orderBy('timestamp').toArray();
        const isWeeklyDay7 = shouldRunWeeklyAutopsy({
          recentLogsCount: existingLogs.length,
          recentLogTimestamps: existingLogs.map((l) => l.timestamp),
          constellationCount: state.constellationPoints.length,
          lastCompactedAt: state.memory.lastCompactedAt,
          nowMs: now,
        });
        const autopsyMode: 'nightly' | 'weekly' = isWeeklyDay7 ? 'weekly' : 'nightly';
        const aiMode: VoidCatAIMode = isWeeklyDay7 ? 'weekly_autopsy' : 'autopsy_init';

        if (state.isOfflineDumbMode) {
          await queueGhostSyncEvent({ type: 'offline_autopsy', sessionId: session?.id, telemetry });
          set({
            currentStation: 'socratic_autopsy',
            autopsyState: {
              mode: autopsyMode,
              stage: 'offline_ready',
              turnCount: 0,
              effortRecognition:
                telemetry.rootDoneCount > 0 || telemetry.deepWorkMinutes > 0
                  ? translate(lang, 'store.offlineAutopsyEffort', {
                      count: telemetry.rootDoneCount,
                      min: telemetry.deepWorkMinutes,
                    })
                  : null,
              dialogue: translate(
                lang,
                isWeeklyDay7 ? 'autopsy.weeklyOfflineSummary' : 'store.offlineAutopsyDialogue'
              ),
              question: null,
              environmentalTweak: null,
              skyEchoLine:
                telemetry.rootDoneCount > 0
                  ? translate(lang, 'store.offlineAutopsyEcho', { count: telemetry.rootDoneCount })
                  : translate(lang, 'store.offlineAutopsyEmptyEcho'),
            },
          });
          return;
        }

        const prevStationBeforeAutopsy = state.currentStation;
        if (!tryAcquireCrossTabAiLock(TAB_ID)) {
          set({
            currentStation: 'socratic_autopsy',
            autopsyState: {
              mode: autopsyMode,
              stage: 'offline_ready',
              turnCount: 0,
              effortRecognition:
                telemetry.rootDoneCount > 0 || telemetry.deepWorkMinutes > 0
                  ? translate(lang, 'store.offlineAutopsyEffort', {
                      count: telemetry.rootDoneCount,
                      min: telemetry.deepWorkMinutes,
                    })
                  : null,
              dialogue: translate(
                lang,
                isWeeklyDay7 ? 'autopsy.weeklyOfflineSummary' : 'store.offlineAutopsyDialogue'
              ),
              question: null,
              environmentalTweak: null,
              skyEchoLine:
                telemetry.rootDoneCount > 0
                  ? translate(lang, 'store.offlineAutopsyEcho', { count: telemetry.rootDoneCount })
                  : translate(lang, 'store.offlineAutopsyEmptyEcho'),
            },
          });
          return;
        }
        const myGen = ++activeAiCallGen;
        const myCancelEpoch = getAiCancelEpoch();
        set({ isAiBusy: true, catEyeState: 'thinking', currentStation: 'socratic_autopsy' });
        try {
          const { systemPrompt, ghostIds } = await buildCurrentPromptContext(
            get(),
            session?.batteryStart ?? 50,
            aiMode
          );
          if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch()) return;
          const res = await invokeVoidCatAI<AutopsyResponse>({
            settings: state.settings,
            systemInstruction: systemPrompt,
            userPrompt: JSON.stringify({
              mode: aiMode,
              live_local_clock: buildCompactLiveClockContext(Date.now(), lang),
              battery_percent: session?.batteryStart ?? 50,
              turn: 1,
              telemetry: toPromptSafeTelemetry(telemetry),
              ...(autopsyChatSignal.userTurnsThisSession > 0
                ? { session_chat_turns: autopsyChatSignal.userTurnsThisSession }
                : {}),
              ...(isWeeklyDay7
                ? {
                    past_7_days_logs: existingLogs.slice(-7).map((l) => ({
                      summary: l.summaryText,
                      done: l.doneTitles ?? [],
                      unfinished: l.unfinishedTitles ?? [],
                      echo: l.echoLine ?? null,
                    })),
                  }
                : {}),
            }),
            validate: (obj) => typeof obj.system_dialogue === 'string',
          });
          if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch() || res.errorKind === 'cancelled') {
            if (!get().autopsyState && get().currentStation === 'socratic_autopsy') {
              set({ currentStation: prevStationBeforeAutopsy });
            }
            return;
          }

          if (res.ok && res.data) {
            await acknowledgeGhostSyncEvents(ghostIds);
            if (res.data.core_memory_update) {
              const nextCore = applyAndPruneCoreMemory(
                get().memory.coreMemoryText,
                res.data.core_memory_update,
                get().memory.manualMemoryLines,
                get().settings.uiLanguage
              );
              if (nextCore !== (get().memory.coreMemoryText ?? '')) {
                const nextMem = { ...get().memory, coreMemoryText: nextCore };
                await db.compactedMemory.put(nextMem);
                set({ memory: nextMem });
              }
            }
            set({
              isAiBusy: false,
              catEyeState: 'ready',
              lastAiErrorKind: null,
              lastAiErrorMessage: null,
              autopsyState: {
                mode: autopsyMode,
                stage:
                  res.data.ready_to_wipe || !res.data.socratic_single_question ? 'tweak' : 'question',
                turnCount: 1,
                effortRecognition: res.data.effort_recognition
                  ? sanitizeLeakedVoidTerms(
                      stripInternalMemoryTags(stripEmojis(res.data.effort_recognition)),
                      lang
                    )
                  : null,
                dialogue: sanitizeLeakedVoidTerms(
                  stripInternalMemoryTags(stripEmojis(res.data.system_dialogue)),
                  lang
                ),
                question: res.data.socratic_single_question
                  ? sanitizeLeakedVoidTerms(
                      stripInternalMemoryTags(stripEmojis(res.data.socratic_single_question)),
                      lang
                    )
                  : null,
                environmentalTweak: null,
                skyEchoLine: res.data.sky_echo_line
                  ? sanitizeLeakedVoidTerms(
                      stripInternalMemoryTags(stripEmojis(res.data.sky_echo_line)),
                      lang
                    )
                  : null,
              },
            });
          } else {
            await queueGhostSyncEvent({ type: 'offline_autopsy', sessionId: session?.id, telemetry });
            const errKind = res.errorKind ?? 'network_timeout';
            scheduleAiErrorAutoClear(() => set({ lastAiErrorMessage: null }));
            set({
              isAiBusy: false,
              ...(errKind === 'offline' ? { isOfflineDumbMode: true } : {}),
              catEyeState: errKind === 'offline' ? 'offline' : 'ready',
              lastAiErrorKind: errKind,
              lastAiErrorMessage: getLocalizedErrorMessage(lang, errKind),
              autopsyState: {
                mode: autopsyMode,
                stage: 'offline_ready',
                turnCount: 0,
                effortRecognition:
                  telemetry.rootDoneCount > 0 || telemetry.deepWorkMinutes > 0
                    ? translate(lang, 'store.offlineAutopsyEffort', {
                        count: telemetry.rootDoneCount,
                        min: telemetry.deepWorkMinutes,
                      })
                    : null,
                dialogue: translate(
                  lang,
                  isWeeklyDay7 ? 'autopsy.weeklyOfflineSummary' : 'store.offlineAutopsyDialogue'
                ),
                question: null,
                environmentalTweak: null,
                skyEchoLine:
                  telemetry.rootDoneCount > 0
                    ? translate(lang, 'store.offlineAutopsyEcho', { count: telemetry.rootDoneCount })
                    : translate(lang, 'store.offlineAutopsyEmptyEcho'),
              },
            });
          }
        } finally {
          releaseCrossTabAiLock(TAB_ID);
          if (myGen === activeAiCallGen && get().isAiBusy) {
            set({ isAiBusy: false });
          }
        }
      },

      submitAutopsyReply: async (replyText) => {
        const clean = replyText.trim();
        const state = get();
        if (state.isAiBusy) return;
        const lang = state.settings.uiLanguage;
        const current = state.autopsyState;
        if (!current) return;

        if (!clean) {
          set({
            autopsyState: {
              ...current,
              stage: 'tweak',
              environmentalTweak: null,
            },
          });
          return;
        }

        const nextTurn = current.turnCount + 1;
        const session = state.currentSession;
        const sessionTasks = state.tasks.filter((t) => !session || t.sessionId === session.id);
        const telemetry = getActiveDailyTelemetry(session, sessionTasks, state.timerSessions);

        if (!tryAcquireCrossTabAiLock(TAB_ID)) {
          return;
        }
        const myGen = ++activeAiCallGen;
        const myCancelEpoch = getAiCancelEpoch();
        set({ isAiBusy: true, catEyeState: 'thinking' });
        try {
          const replyMode: VoidCatAIMode =
            current.mode === 'weekly' ? 'weekly_autopsy' : 'autopsy_reply';
          const { systemPrompt, ghostIds } = await buildCurrentPromptContext(
            get(),
            session?.batteryStart ?? 50,
            replyMode,
            clean
          );
          if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch()) return;
          const res = await invokeVoidCatAI<AutopsyResponse>({
            settings: state.settings,
            systemInstruction: systemPrompt,
            userPrompt: JSON.stringify({
              mode: replyMode,
              live_local_clock: buildCompactLiveClockContext(Date.now(), lang, clean),
              battery_percent: session?.batteryStart ?? 50,
              turn: nextTurn,
              previous_question: current.question,
              user_reply: clean,
              reply_language_rule: buildReplyLanguageDirective(clean, lang),
              telemetry: toPromptSafeTelemetry(telemetry),
            }),
          });
          if (myGen !== activeAiCallGen || myCancelEpoch !== getAiCancelEpoch() || res.errorKind === 'cancelled') {
            return;
          }

          if (res.ok && res.data) {
            await acknowledgeGhostSyncEvents(ghostIds);
            if (res.data.coaching_focus_update || res.data.core_memory_update) {
              let nextMem = get().memory;
              if (res.data.coaching_focus_update) {
                const cleanFocus = stripEmojis(res.data.coaching_focus_update);
                nextMem = applyMemoryUpdatesToMemory(
                  {
                    ...nextMem,
                    optedInCoachingFocus: Array.from(
                      new Set([...nextMem.optedInCoachingFocus, cleanFocus])
                    ).slice(-5),
                  },
                  [{ op: 'add', tag: 'habit_seed', title: cleanFocus, permanent: true }]
                );
              }
              if (res.data.core_memory_update) {
                nextMem = {
                  ...nextMem,
                  coreMemoryText: applyAndPruneCoreMemory(
                    nextMem.coreMemoryText,
                    res.data.core_memory_update,
                    nextMem.manualMemoryLines,
                    get().settings.uiLanguage
                  ),
                };
              }
              await db.compactedMemory.put(nextMem);
              set({ memory: nextMem });
            }

            const hasFollowUp =
              nextTurn < 3 &&
              !res.data.ready_to_wipe &&
              Boolean(res.data.socratic_single_question?.trim());

            set({
              isAiBusy: false,
              isOfflineDumbMode: false,
              catEyeState: 'ready',
              lastAiErrorKind: null,
              autopsyState: {
                ...current,
                turnCount: nextTurn,
                stage: hasFollowUp ? 'question' : 'tweak',
                dialogue: sanitizeLeakedVoidTerms(
                  stripInternalMemoryTags(stripEmojis(res.data.system_dialogue || current.dialogue)),
                  lang
                ),
                question: hasFollowUp
                  ? sanitizeLeakedVoidTerms(
                      stripInternalMemoryTags(stripEmojis(res.data.socratic_single_question || '')),
                      lang
                    )
                  : null,
                environmentalTweak: null,
                skyEchoLine: res.data.sky_echo_line
                  ? sanitizeLeakedVoidTerms(
                      stripInternalMemoryTags(stripEmojis(res.data.sky_echo_line)),
                      lang
                    )
                  : current.skyEchoLine,
              },
            });
          } else {
            await queueGhostSyncEvent({ type: 'autopsy_reply_offline', reply: clean });
            const errKind = res.errorKind ?? 'network_timeout';
            scheduleAiErrorAutoClear(() => set({ lastAiErrorMessage: null }));
            set({
              isAiBusy: false,
              ...(errKind === 'offline' ? { isOfflineDumbMode: true } : {}),
              catEyeState: errKind === 'offline' ? 'offline' : 'ready',
              lastAiErrorKind: errKind,
              lastAiErrorMessage: getLocalizedErrorMessage(lang, errKind),
              autopsyState: { ...current, turnCount: nextTurn, stage: 'tweak' },
            });
          }
        } finally {
          releaseCrossTabAiLock(TAB_ID);
          if (myGen === activeAiCallGen && get().isAiBusy) {
            set({ isAiBusy: false });
          }
        }
      },

      completeNightlyWipeAndPlotStar: async (mode) => {
        if (isCompletingNightlyWipe) return;
        isCompletingNightlyWipe = true;
        try {
        const state = get();
        const lang = state.settings.uiLanguage;
        const now = Date.now();
        const session = state.currentSession;
        const autopsy = state.autopsyState;
        lastParkedCriticalBeforeAutopsy = [];

        const sessionTasks = state.tasks.filter((t) => !session || t.sessionId === session.id);
        const telemetry = getActiveDailyTelemetry(session, sessionTasks, state.timerSessions);

        const summaryText =
          autopsy?.skyEchoLine ||
          autopsy?.environmentalTweak ||
          autopsy?.effortRecognition ||
          translate(lang, 'store.offlineAutopsyEmptyEcho');

        await db.dailyAutopsyLogs.put({
          id: createId(),
          sessionId: session?.id ?? 'unknown',
          timestamp: now,
          summaryText,
          doneTitles: telemetry.rootDoneTitles,
          unfinishedTitles: telemetry.unfinishedRootTitles,
          voidedTitles: telemetry.voidedTitles,
          echoLine: summaryText,
        });

        // Never wipe all sessions when session is null
        if (session?.id) {
          await clearDailyTasksPreservingVault(session.id);
        }
        const remainingTasks = await db.tasks.toArray();

        const livePoints = get().constellationPoints;
        const sortedPoints = [...livePoints].sort(
          (a, b) => a.timestamp - b.timestamp
        );
        const latestPoint = sortedPoints.length > 0 ? sortedPoints[sortedPoints.length - 1] : null;
        const sameDayOr24h = latestPoint
          ? isSameLocalCalendarDayOrWithin24h(latestPoint.timestamp, now)
          : false;
        const shouldUpdateExisting = mode === 'update_today' && Boolean(latestPoint) && sameDayOr24h;

        const verifiedRootDoneCount = sessionTasks.filter(
          (t) => t.parentTaskId === null && t.status === 'done' && !t.isSuspectFakeSwipe
        ).length;
        const hasRealWork = verifiedRootDoneCount > 0 || telemetry.deepWorkMinutes > 0;

        let nextConstellationPoints: ConstellationPoint[] = livePoints;
        const intensity: 'light' | 'deep' =
          verifiedRootDoneCount >= 2 || telemetry.deepWorkMinutes >= 25 ? 'deep' : 'light';

        if (hasRealWork) {
          if (shouldUpdateExisting && latestPoint) {
            const updatedStar: ConstellationPoint = {
              ...latestPoint,
              echoLine: mergeConstellationEchoLines(latestPoint.echoLine, summaryText),
              intensity: latestPoint.intensity === 'deep' ? 'deep' : intensity,
              timestamp: now,
            };
            await db.constellationPoints.put(updatedStar);
            nextConstellationPoints = livePoints.map((p) =>
              p.id === updatedStar.id ? updatedStar : p
            );
          } else {
            const coords = generateConstellationCoords(livePoints, now);
            const maxDay = livePoints.reduce(
              (acc, p, idx) => Math.max(acc, p.dayNumber ?? idx + 1),
              0
            );
            const newPoint: ConstellationPoint = {
              id: createId(),
              sessionId: session?.id ?? createId(),
              x: coords.x,
              y: coords.y,
              dayNumber: maxDay + 1,
              echoLine: summaryText,
              intensity,
              timestamp: now,
            };
            await db.constellationPoints.put(newPoint);
            nextConstellationPoints = [...livePoints, newPoint];
          }
        }

        let closedSession: DailySession | null = state.lastClosedSession;
        if (session) {
          closedSession = {
            ...session,
            endedAt: now,
            wasClosedCleanly: true,
            pauseMode: hasRealWork ? 'clean_end_day' : 'aborted_empty_wake',
            endedIntoHibernationAt: now,
          };
          await db.dailySessions.put(closedSession);
        }

        // Refresh rolling 7-day summary preview immediately while keeping full 7-day buffer logs
        const allLogsAfterPut = await db.dailyAutopsyLogs.orderBy('timestamp').toArray();
        const cutoff7d = now - SEVEN_DAYS_MS;
        const recent7dLogs = allLogsAfterPut.filter((l) => l.timestamp >= cutoff7d).slice(-7);
        let nextMem: CompactedStateMemory = {
          ...state.memory,
          consecutiveEmergencyFreezes: 0,
          weeklySummaryText:
            buildWeeklySummaryFromLogs(recent7dLogs) || (state.memory.weeklySummaryText ?? ''),
        };
        await db.compactedMemory.put(nextMem);

        // Online-gated 7-day compaction: NEVER clear dailyAutopsyLogs if offline!
        const isBrowserOnline =
          typeof navigator === 'undefined' || navigator.onLine !== false;
        const shouldCompactNow =
          autopsy?.mode === 'weekly' || now - nextMem.lastCompactedAt >= SEVEN_DAYS_MS;
        if (shouldCompactNow && !state.isOfflineDumbMode && isBrowserOnline) {
          const rawLogs = allLogsAfterPut;
          if (rawLogs.length > 0) {
            const { systemPrompt, ghostIds } = await buildCurrentPromptContext(
              get(),
              50,
              'weekly_compaction'
            );
            const compRes = await invokeVoidCatAI<WeeklyCompactionResponse>({
              settings: state.settings,
              systemInstruction: systemPrompt,
              userPrompt: JSON.stringify({
                mode: 'weekly_compaction',
                live_local_clock: buildCompactLiveClockContext(now, lang),
                existing_memory: nextMem,
                daily_logs: rawLogs.map((l) => l.summaryText),
              }),
            });
            if (compRes.ok && compRes.data?.merged_memory) {
              await acknowledgeGhostSyncEvents(ghostIds);
              nextMem = rollingMergeCompactedMemory(
                nextMem,
                rawLogs,
                compRes.data.merged_memory,
                now
              );
              await db.compactedMemory.put(nextMem);
              // Keep strictly past 7 days (always retaining newest day log), pruning older logs
              const { toDeleteIds } = pruneOldDailyAutopsyLogs(rawLogs, now);
              if (toDeleteIds.length > 0) {
                await db.dailyAutopsyLogs.bulkDelete(toDeleteIds);
              }
            }
          }
        }

        const wasCatchUp = autopsy?.mode === 'catch_up';
        await pruneLongTermDatabaseRecords(null, now);

        set({
          tasks: remainingTasks,
          constellationPoints: nextConstellationPoints,
          currentSession: null,
          activeSessionId: null,
          lastClosedSession: closedSession,
          memory: nextMem,
          autopsyState: null,
          chatMessages: [],
          silentSystemEvents: [],
          undoStack: [],
          consecutiveQuickSwipesNoTimer: 0,
          recentNextTaskSuggestions: [],
          consecutiveTasksSinceBreak: 0,
          pomodoroCompletedCycles: 0,
          pomodoroExtraMinutes: 0,
          lastDialogue: null,
          lastDialogueTaskId: null,
          redlineBlockedBanner: false,
          redlineBlockedTaskId: null,
          pendingTimerCheck: null,
          pendingRestOffer: null,
          pendingMutations: [],
          pendingDeferralOffer: null,
          pendingEscapeCheck: null,
          dumbModeDrafts: [],
          urgeStartedAt: null,
          urgeTimerRunning: false,
          urgeTitle: null,
          urgeReplacement: null,
          urgeDialogue: null,
          catchUpToFreshBoot: wasCatchUp,
          catPopupOpen: false,
          activeTimerId: null,
          activeRestTimerId: null,
          currentStation: 'survival_sky',
          catEyeState: 'ready',
          lastActiveInteractionAt: now,
        });
        broadcastChange('nightly_wipe');
        void stopForegroundTimer();
        } finally {
          isCompletingNightlyWipe = false;
        }
      },

      updateConstellationEcho: async (pointId, echoLine) => {
        const clean = stripEmojis(echoLine).trim();
        const existing = get().constellationPoints.find((p) => p.id === pointId);
        if (!existing || !clean) return;
        const updated: ConstellationPoint = { ...existing, echoLine: clean };
        await db.constellationPoints.put(updated);
        set({
          constellationPoints: get().constellationPoints.map((p) =>
            p.id === pointId ? updated : p
          ),
        });
        broadcastChange('sky_edit');
      },

      enterHibernationFromSky: async () => {
        const now = Date.now();
        const state = get();
        set({
          currentStation: 'hibernation',
          catEyeState: 'hibernation',
          skyOverlayOpen: false,
          catchUpToFreshBoot: false,
          lastActiveInteractionAt: now,
        });
        await platformBridge.syncWidgetState('hibernation');
        void stopForegroundTimer();
        if (state.settings.silentStandbyPingEnabled) {
          const { hours, minutes, delayMs } = calcStandbyDelayMs(state.settings);
          await platformBridge.scheduleStandbyPing(
            now + delayMs,
            buildDynamicNotificationBody({
              kind: 'standby_ping',
              lang: state.settings.uiLanguage,
              taskTitle: state.getActiveTask()?.title,
              hours,
              minutes,
              remainingCount: state.tasks.filter(
                (t) =>
                  t.status === 'active' ||
                  t.status === 'hidden_queue' ||
                  t.status === 'parked_for_tomorrow'
              ).length,
            })
          );
        }
      },

      addMemoryEntry: async (entry) => {
        const cleanTitle = stripEmojis(entry.title).trim();
        if (!cleanTitle) return;
        const now = Date.now();
        const item: MemoryEntry = {
          id: createId(),
          tag: entry.tag,
          title: cleanTitle,
          detail: entry.detail ? stripEmojis(entry.detail).trim() : undefined,
          microDose: entry.microDose ? stripEmojis(entry.microDose).trim() : undefined,
          cadence: entry.cadence ? stripEmojis(entry.cadence).trim() : undefined,
          priority: entry.priority,
          permanent:
            entry.permanent ??
            (entry.tag === 'core_anchor' ||
              entry.tag === 'context' ||
              entry.tag === 'habit_seed' ||
              entry.tag === 'recurring'),
          createdAt: now,
          updatedAt: now,
        };
        const currentMem = get().memory;
        const nextEntries = [...(currentMem.entries ?? []), item];
        const nextMem: CompactedStateMemory = { ...currentMem, entries: nextEntries };
        await db.compactedMemory.put(nextMem);
        set({ memory: nextMem });

        // Keep legacy coreGoals / activeProjects in sync for seamless compatibility
        if (entry.tag === 'core_anchor' && get().coreGoals.length < 3) {
          await get().addCoreGoal(cleanTitle);
        } else if (entry.tag === 'project') {
          await get().addActiveProject(cleanTitle, entry.detail);
        }
      },

      updateMemoryEntry: async (id, patch) => {
        const currentMem = get().memory;
        const entries = (currentMem.entries ?? []).map((e) =>
          e.id === id
            ? {
                ...e,
                ...patch,
                title: patch.title ? stripEmojis(patch.title).trim() : e.title,
                updatedAt: Date.now(),
              }
            : e
        );
        const nextMem: CompactedStateMemory = { ...currentMem, entries };
        await db.compactedMemory.put(nextMem);
        set({ memory: nextMem });
      },

      deleteMemoryEntry: async (id) => {
        const currentMem = get().memory;
        const target = (currentMem.entries ?? []).find((e) => e.id === id);
        const entries = (currentMem.entries ?? []).filter((e) => e.id !== id);
        const nextMem: CompactedStateMemory = {
          ...currentMem,
          entries,
          optedInCoachingFocus: target
            ? currentMem.optedInCoachingFocus.filter(
                (f) => normalizeTaskKey(f) !== normalizeTaskKey(target.title)
              )
            : currentMem.optedInCoachingFocus,
          persistentPatterns: target
            ? currentMem.persistentPatterns.filter(
                (f) => normalizeTaskKey(f) !== normalizeTaskKey(target.title)
              )
            : currentMem.persistentPatterns,
        };
        await db.compactedMemory.put(nextMem);
        set({ memory: nextMem });
        if (target?.tag === 'core_anchor') {
          const matchingGoal = get().coreGoals.find(
            (g) => normalizeTaskKey(g.title) === normalizeTaskKey(target.title)
          );
          if (matchingGoal) await get().deleteCoreGoal(matchingGoal.id);
        }
        if (target?.tag === 'project') {
          const matchingProj = get().activeProjects.find(
            (p) => normalizeTaskKey(p.title) === normalizeTaskKey(target.title)
          );
          if (matchingProj) await get().deleteActiveProject(matchingProj.id);
        }
      },

      addCoreGoal: async (title) => {
        const clean = title.trim();
        if (!clean || get().coreGoals.length >= 3) return;
        const goal: CoreGoal = { id: createId(), title: clean, createdAt: Date.now() };
        await db.coreGoals.put(goal);
        set({ coreGoals: [...get().coreGoals, goal] });
      },

      deleteCoreGoal: async (id) => {
        await db.coreGoals.delete(id);
        set({ coreGoals: get().coreGoals.filter((g) => g.id !== id) });
      },

      addActiveProject: async (title, deadlineHint, coreGoalId = null) => {
        const clean = title.trim();
        if (!clean) return;
        const proj: ActiveProject = {
          id: createId(),
          coreGoalId: coreGoalId || null,
          title: clean,
          lastProgressNote: '',
          deadlineHint: deadlineHint?.trim() || null,
          microStepsQueue: [],
          completedMicroSteps: 0,
          lastInteractedAt: Date.now(),
        };
        await db.activeProjects.put(proj);
        set({ activeProjects: [...get().activeProjects, proj] });
      },

      deleteActiveProject: async (id) => {
        await db.activeProjects.delete(id);
        set({ activeProjects: get().activeProjects.filter((p) => p.id !== id) });
      },

      addBacklogItem: async (title, category = 'growth_skill') => {
        const clean = title.trim();
        if (!clean) return;
        const item: ArchiveBacklogItem = {
          id: createId(),
          title: clean,
          category,
          createdAt: Date.now(),
        };
        await db.archiveBacklog.put(item);
        set({ archiveBacklog: [...get().archiveBacklog, item] });
      },

      deleteBacklogItem: async (id) => {
        await db.archiveBacklog.delete(id);
        set({ archiveBacklog: get().archiveBacklog.filter((b) => b.id !== id) });
      },

      updateCoreMemoryText: async (text) => {
        const clean = stripEmojis(text).trim();
        const prev = get().memory;
        const now = Date.now();
        const reconciled = reconcileMemoryAfterManualEdit(prev, clean, now);
        await db.compactedMemory.put(reconciled);
        syncMemoryRemindersToPlatform(reconciled.coreMemoryText, now);
        if (!clean) {
          await Promise.all([db.coreGoals.clear(), db.dailyAutopsyLogs.clear()]);
          set({
            memory: reconciled,
            coreGoals: [],
            chatMessages: [],
            lastDialogue: null,
            lastDialogueTaskId: null,
          });
          broadcastChange('memory_cleared');
          return;
        }
        set({ memory: reconciled });
        broadcastChange('memory_updated');
      },

      clearSevenDayMemoryBuffer: async () => {
        await db.dailyAutopsyLogs.clear();
        const nextMem: CompactedStateMemory = {
          ...get().memory,
          weeklySummaryText: '',
        };
        await db.compactedMemory.put(nextMem);
        set({ memory: nextMem });
      },

      removeCoachingFocus: async (item) => {
        const nextMem: CompactedStateMemory = {
          ...get().memory,
          optedInCoachingFocus: get().memory.optedInCoachingFocus.filter((x) => x !== item),
        };
        await db.compactedMemory.put(nextMem);
        set({ memory: nextMem });
      },

      performFactoryReset: async () => {
        // Cancel all in-flight AI calls, timers, and notifications so wiped data can never resurrect
        activeAiCallGen += 1;
        cancelActiveAiRequests();
        releaseCrossTabAiLock(TAB_ID);
        platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
        platformBridge.cancelTimedNotification?.('voidcat-break-end');
        void stopForegroundTimer();
        lastParkedCriticalBeforeAutopsy = [];
        if (undoToastTimeout) {
          clearTimeout(undoToastTimeout);
          undoToastTimeout = null;
        }
        if (aiErrorToastTimeout) {
          clearTimeout(aiErrorToastTimeout);
          aiErrorToastTimeout = null;
        }
        // Preserve downloaded offline voice model settings across factory reset (separate delete button inside Voice settings)
        const prevSettings = get().settings;
        let preservedSttPack = prevSettings.localSttModelPack;
        let preservedSttDownloaded = prevSettings.localSttDownloaded;
        try {
          const st = await getTinyAsrCacheStatus();
          if (st.supported && st.runtimeReady && st.installedModels.length > 0) {
            preservedSttPack =
              preservedSttPack && st.installedModels.includes(preservedSttPack)
                ? preservedSttPack
                : st.installedModels[0];
            preservedSttDownloaded = true;
          }
        } catch {
          // keep prior metadata if cache probe throws
        }
        resetTypewriterRegistry();
        await platformBridge.cancelStandbyPing();
        await factoryResetAllData();
        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.removeItem('voidcat-runtime-v1');
          }
        } catch {
          // Ignore storage restrictions
        }
        const defaults: AppSettings = {
          ...createDefaultSettings(),
          sttEngine: prevSettings.sttEngine,
          localSttModelPack: preservedSttPack,
          localSttDownloaded: preservedSttDownloaded,
        };
        await db.settings.put(defaults);
        const mem = createDefaultCompactedMemory();
        set({
          currentStation: 'screen_zero',
          tourActive: false,
          activeSessionId: null,
          tutorialReturnStation: null,
          bootDumpReturnStation: null,
          effectiveDayCutoffHour: 4,
          lastAutoRolloverNotice: null,
          tutorialMode: 'ai',
          isAiBusy: false,
          activeTimerId: null,
          activeRestTimerId: null,
          pendingTimerCheck: null,
          pendingRestOffer: null,
          pendingMutations: [],
          pendingStyleProposal: null,
          pendingDeferralOffer: null,
          pendingEscapeCheck: null,
          autopsyState: null,
          redlineBlockedBanner: false,
          redlineBlockedTaskId: null,
          freezeWakeCheckBanner: false,
          stagnantProjectReview: null,
          midDayDumpCount: 0,
          consecutiveTasksSinceBreak: 0,
          consecutiveQuickSwipesNoTimer: 0,
          skippedLongBreakAt: null,
          undoToastVisible: false,
          undoToastMessage: '',
          shutdownReturnStation: null,
          shutdownIsEmptyWake: false,
          privacyModalOpen: false,
          catPopupInitialTool: null,
          urgeStartedAt: null,
          urgeTimerRunning: false,
          urgeDurationMs: URGE_WAVE_MS,
          urgeTitle: null,
          urgeReplacement: null,
          urgeDialogue: null,
          undoStack: [],
          bootDumpDraft: '',
          batteryDraft: 50,
          pomodoroCompletedCycles: 0,
          pomodoroExtraMinutes: 0,
          pomodoroCycleBaselineMs: 0,
          chatMessages: [],
          silentSystemEvents: [],
          settings: defaults,
          memory: mem,
          coreGoals: [],
          activeProjects: [],
          archiveBacklog: [],
          tasks: [],
          timerSessions: [],
          constellationPoints: [],
          currentSession: null,
          lastClosedSession: null,
          settingsOpen: false,
          catPopupOpen: false,
          skyOverlayOpen: false,
          catchUpToFreshBoot: false,
          isOfflineDumbMode: false,
          lastAiErrorKind: null,
          lastAiErrorMessage: null,
          lastDialogue: null,
          lastDialogueTaskId: null,
          recentNextTaskSuggestions: [],
          dumbModeDrafts: [],
          catEyeState: 'ready',
          lastActiveInteractionAt: Date.now(),
        });
        broadcastChange('factory_reset');
      },

      syncFromOtherTab: async () => {
        const [
          settings,
          memory,
          sessions,
          tasks,
          timerSessions,
          coreGoals,
          activeProjects,
          archiveBacklog,
          points,
        ] = await Promise.all([
          db.settings.get('singleton'),
          db.compactedMemory.get('singleton'),
          db.dailySessions.orderBy('startedAt').toArray(),
          db.tasks.toArray(),
          db.timerSessions.toArray(),
          db.coreGoals.toArray(),
          db.activeProjects.toArray(),
          db.archiveBacklog.toArray(),
          db.constellationPoints.orderBy('timestamp').toArray(),
        ]);
        const openSession = [...sessions].reverse().find((s) => !s.wasClosedCleanly) ?? null;
        const closedSession = [...sessions].reverse().find((s) => s.wasClosedCleanly) ?? null;
        const current = get();
        // NEVER let cross-tab broadcasts bypass privacy_lock, ScreenZero, or an active tutorial!
        if (
          current.currentStation === 'privacy_lock' ||
          current.currentStation === 'screen_zero' ||
          current.tourActive
        ) {
          return;
        }
        const activeTaskIds = new Set(
          tasks.filter((t) => t.status === 'active').map((t) => t.id)
        );
        const runningTimer = openSession
          ? timerSessions.find(
              (t) =>
                t.sessionId === openSession.id &&
                t.workStartedAt &&
                !t.workStoppedAt &&
                activeTaskIds.has(t.taskId)
            )
          : undefined;
        const runningRest = openSession
          ? timerSessions.find(
              (t) =>
                t.sessionId === openSession.id &&
                t.restStartedAt &&
                !t.restEndedAt &&
                t.restAgreedMinutes !== null
            )
          : undefined;

        let nextStation = current.currentStation;
        if (!openSession && closedSession && current.currentStation !== 'survival_sky') {
          nextStation = 'hibernation';
        } else if (runningRest) {
          const { isOvertime } = calcRestRemainingAndOvertime(
            runningRest.restStartedAt,
            runningRest.restAgreedMinutes
          );
          nextStation = isOvertime ? 'rest_overtime' : 'rest_active';
        } else if (openSession) {
          const hasActive = tasks.some(
            (t) => t.sessionId === openSession.id && t.status === 'active'
          );
          if (
            hasActive &&
            (current.currentStation === 'queue_clear' ||
              current.currentStation === 'hibernation' ||
              current.currentStation === 'rest_active' ||
              current.currentStation === 'rest_overtime')
          ) {
            nextStation = 'zen_tunnel';
          } else if (
            !hasActive &&
            (current.currentStation === 'zen_tunnel' ||
              current.currentStation === 'rest_active' ||
              current.currentStation === 'rest_overtime')
          ) {
            nextStation = 'queue_clear';
          }
        }

        set({
          settings: settings ?? current.settings,
          memory: memory ?? current.memory,
          currentSession: openSession,
          lastClosedSession: closedSession,
          activeSessionId: openSession?.id ?? null,
          tasks,
          timerSessions,
          coreGoals,
          activeProjects,
          archiveBacklog,
          constellationPoints: points,
          activeTimerId: runningTimer?.id ?? null,
          activeRestTimerId: runningRest?.id ?? null,
          currentStation: nextStation,
        });
      },

      /* ============================================================
       * QA TIME-TRAVEL SIMULATOR (strictly gated behind ?qa=1)
       * ============================================================ */
      qaFastForwardInteraction: async (hours) => {
        const shiftMs = Math.max(0.5, hours) * 60 * 60 * 1000;
        const pastTs = Date.now() - shiftMs;
        let state = get();
        if (state.currentStation === 'hibernation' && state.lastClosedSession) {
          const shifted = { ...state.lastClosedSession, endedIntoHibernationAt: pastTs };
          await db.dailySessions.put(shifted);
          set({ lastClosedSession: shifted, lastActiveInteractionAt: pastTs });
          return;
        }
        if (!state.currentSession || state.currentSession.wasClosedCleanly) {
          await get().qaSeedSampleTasks();
          state = get();
        }
        if (state.activeTimerId) {
          set({ activeTimerId: null });
        }
        set({ lastActiveInteractionAt: pastTs });
        const dest = resolveReturnGateDestination({
          lastActiveInteractionAt: pastTs,
          hasRunningTimer: false,
        });
        if (dest !== 'zen_tunnel') {
          set({ currentStation: 'return_gate' });
        }
      },

      qaSimulateZombieTimer: async () => {
        let state = get();
        let activeTask = state.getActiveTask();
        if (!activeTask) {
          await get().qaSeedSampleTasks();
          state = get();
          activeTask = state.getActiveTask();
          if (!activeTask) return;
        }
        const fourHoursAgo = Date.now() - 240 * 60 * 1000;
        const zombieTimer: TimerSession = {
          id: createId(),
          taskId: activeTask.id,
          sessionId: activeTask.sessionId,
          workStartedAt: fourHoursAgo,
          workStoppedAt: null,
          pausedAt: null,
          accumulatedPausedMs: 0,
          verifiedDeepWorkMinutes: 0,
          userActivityReport: null,
          restAgreedMinutes: null,
          restStartedAt: null,
          restEndedAt: null,
          restOvertimeMinutes: 0,
          restOvertimeReason: null,
          hoardingAlertTriggeredAt: null,
        };
        await db.timerSessions.put(zombieTimer);
        set({
          timerSessions: [...state.timerSessions, zombieTimer],
          activeTimerId: zombieTimer.id,
          currentStation: 'zen_tunnel',
        });
      },

      qaSeedAutopsyLogsForCompaction: async () => {
        const now = Date.now();
        const eightDaysAgo = now - 8 * 24 * 60 * 60 * 1000;
        const logs = Array.from({ length: 7 }, (_, idx) => ({
          id: createId(),
          sessionId: `qa_sess_${idx + 1}`,
          timestamp: eightDaysAgo + idx * 24 * 60 * 60 * 1000,
          summaryText: `QA Day ${idx + 1}: Completed focused block without late drift.`,
          doneTitles: [`QA Core Block ${idx + 1}`],
          unfinishedTitles: [],
          voidedTitles: [],
          echoLine: `QA Day ${idx + 1} quiet continuity.`,
        }));
        await db.dailyAutopsyLogs.bulkPut(logs);
        const nextMem: CompactedStateMemory = {
          ...get().memory,
          lastCompactedAt: eightDaysAgo,
          weeklySummaryText: buildWeeklySummaryFromLogs(logs),
        };
        await db.compactedMemory.put(nextMem);
        set({ memory: nextMem });
      },

      qaRunWeeklyCompactionNow: async () => {
        const now = Date.now();
        const rawLogs = await db.dailyAutopsyLogs.orderBy('timestamp').toArray();
        let nextMem = get().memory;
        const nextSummary = buildWeeklySummaryFromLogs(rawLogs);
        nextMem = rollingMergeCompactedMemory(
          nextMem,
          rawLogs,
          {
            weekly_summary_text: nextSummary,
            core_memory_text: rawLogs.length > 0 ? rawLogs[rawLogs.length - 1].summaryText : undefined,
          },
          now
        );
        await db.compactedMemory.put(nextMem);
        const cutoff = now - SEVEN_DAYS_MS;
        const toPrune = rawLogs.filter((l, i) => l.timestamp < cutoff && i < Math.max(0, rawLogs.length - 3));
        if (toPrune.length > 0) {
          await db.dailyAutopsyLogs.bulkDelete(toPrune.map((l) => l.id));
        }
        set({ memory: nextMem });
      },

      qaSeedStars: async (count) => {
        const safeCount = Math.min(5000, Math.max(1, Math.round(count)));
        const existing = [...get().constellationPoints];
        const baseDay = existing.reduce((acc, p, idx) => Math.max(acc, p.dayNumber ?? idx + 1), 0);
        const dayMs = 24 * 60 * 60 * 1000;
        const maxExistingTs = existing.reduce(
          (acc, p) => (Number.isFinite(p.timestamp) && p.timestamp > acc ? p.timestamp : acc),
          0
        );
        const startTs =
          existing.length > 0 ? maxExistingTs + dayMs : Date.now() - safeCount * dayMs;
        const created: ConstellationPoint[] = [];
        for (let i = 0; i < safeCount; i++) {
          const dayNumber = baseDay + i + 1;
          created.push({
            id: createId(),
            sessionId: `qa_sky_${dayNumber}`,
            x: Number((((i * 37) % 84) / 100 + 0.08).toFixed(4)),
            y: Number((((i * 53) % 72) / 100 + 0.14).toFixed(4)),
            dayNumber,
            echoLine: `Day ${dayNumber} quiet continuity.`,
            intensity: i % 3 === 0 ? 'deep' : 'light',
            timestamp: startTs + i * dayMs,
          });
        }
        await db.constellationPoints.bulkPut(created);
        set({ constellationPoints: [...existing, ...created] });
      },

      qaClearStars: async () => {
        await db.constellationPoints.clear();
        set({ constellationPoints: [] });
      },

      qaSeedSampleTasks: async () => {
        const state = get();
        const lang = state.settings.uiLanguage;
        const now = Date.now();
        const sessionId = state.activeSessionId ?? createId();
        if (!state.currentSession) {
          const sess: DailySession = {
            id: sessionId,
            startedAt: now,
            endedAt: null,
            batteryStart: 70,
            batteryRecalibratedPostLeisure: null,
            brainDumpRaw: '',
            wasZeroDay: false,
            wasEmergencyFrozen: false,
            emergencyFreezeReason: null,
            wasClosedCleanly: false,
            pauseMode: null,
            urgesCaughtCount: 0,
            urgesExitedEarlyCount: 0,
            endedIntoHibernationAt: null,
          };
          await db.dailySessions.put(sess);
          set({ currentSession: sess, activeSessionId: sessionId });
        }
        const seed1Title = translate(lang, 'store.seedTaskTitle');
        const seed2Title = translate(lang, 'store.bridgeTaskTitle');
        const t1: TaskItem = {
          id: createId(),
          sessionId,
          parentTaskId: null,
          chunkOrder: null,
          title: seed1Title,
          normalizedKey: normalizeTaskKey(seed1Title),
          priority: 'NORMAL',
          category: 'growth_skill',
          status: 'active',
          estimatedMinutes: 15,
          actualDeepWorkMinutes: 0,
          startedAt: null,
          shownOnScreenAt: now,
          completedAt: null,
          isSuspectFakeSwipe: false,
          isExtrovertTask: false,
          copyablePayload: null,
          projectId: null,
          deferralUntil: null,
          createdAt: now,
        };
        const t2: TaskItem = {
          id: createId(),
          sessionId,
          parentTaskId: null,
          chunkOrder: null,
          title: seed2Title,
          normalizedKey: normalizeTaskKey(seed2Title),
          priority: 'NORMAL',
          category: 'mechanical_body',
          status: 'hidden_queue',
          estimatedMinutes: 10,
          actualDeepWorkMinutes: 0,
          startedAt: null,
          shownOnScreenAt: null,
          completedAt: null,
          isSuspectFakeSwipe: false,
          isExtrovertTask: false,
          copyablePayload: null,
          projectId: null,
          deferralUntil: null,
          createdAt: now + 1,
        };
        const restExisting = state.tasks.filter((t) => t.sessionId !== sessionId);
        const demoted = state.tasks
          .filter((t) => t.sessionId === sessionId)
          .map((t) => (t.status === 'active' ? { ...t, status: 'hidden_queue' as const } : t));
        await db.tasks.bulkPut([...demoted, t1, t2]);
        set({
          tasks: [...restExisting, ...demoted, t1, t2],
          currentStation: 'zen_tunnel',
          catEyeState: 'ready',
          lastActiveInteractionAt: now,
        });
      },

      qaJumpToStation: async (target) => {
        const now = Date.now();
        const ensureTaskAndSession = async () => {
          if (!get().currentSession || !get().getActiveTask()) {
            await get().qaSeedSampleTasks();
          }
        };

        const { updatedTimers: cleanedTimers, closedTimers } = closeAllOpenRestTimers(
          get().timerSessions,
          now
        );
        if (closedTimers.length > 0) {
          await db.timerSessions.bulkPut(closedTimers);
        }

        set({
          timerSessions: cleanedTimers,
          activeRestTimerId: null,
          settingsOpen: false,
          privacyModalOpen: false,
          catPopupOpen: false,
          skyOverlayOpen: false,
          pendingTimerCheck: null,
          pendingRestOffer: null,
          tutorialReturnStation: null,
        });

        switch (target) {
          case 'screen_zero':
          case 'interactive_tutorial':
          case 'boot_dump':
          case 'boot_battery':
          case 'hibernation':
          case 'privacy_lock':
          case 'queue_clear':
          case 'dumb_mode':
            set({ currentStation: target as AppStation, lastActiveInteractionAt: now });
            return;
          case 'survival_sky':
            set({ currentStation: 'survival_sky', lastActiveInteractionAt: now });
            return;
          case 'zen_tunnel':
            await ensureTaskAndSession();
            set({ currentStation: 'zen_tunnel', lastActiveInteractionAt: now });
            return;
          case 'timer_check': {
            await ensureTaskAndSession();
            const task = get().getActiveTask();
            const timerId = createId();
            if (task) {
              const t: TimerSession = {
                id: timerId,
                taskId: task.id,
                sessionId: task.sessionId,
                workStartedAt: now - 20 * 60_000,
                workStoppedAt: now,
                pausedAt: null,
                accumulatedPausedMs: 0,
                verifiedDeepWorkMinutes: 0,
                userActivityReport: null,
                restAgreedMinutes: null,
                restStartedAt: null,
                restEndedAt: null,
                restOvertimeMinutes: 0,
                restOvertimeReason: null,
                hoardingAlertTriggeredAt: null,
              };
              await db.timerSessions.put(t);
              set({ timerSessions: [...get().timerSessions, t] });
            }
            set({
              currentStation: 'zen_tunnel',
              pendingTimerCheck: { timerSessionId: timerId, elapsedMinutes: 20, isZombie: false },
            });
            return;
          }
          case 'rest_prompt':
            await ensureTaskAndSession();
            set({
              currentStation: 'rest_prompt',
              pendingRestOffer: {
                suggestedMinutes: 5,
                effortRecognition: null,
                dialogue: translate(get().settings.uiLanguage, 'store.loggedWork', { min: 20 }),
                isLongBreakAdvice: false,
                isShiftEnd: false,
                biologicalNote: null,
              },
            });
            return;
          case 'rest_active':
          case 'rest_overtime': {
            await ensureTaskAndSession();
            const task = get().getActiveTask();
            const restId = createId();
            const startOffsetMs = target === 'rest_overtime' ? 10 * 60_000 : 10_000;
            const rt: TimerSession = {
              id: restId,
              taskId: task?.id ?? 'qa_task',
              sessionId: task?.sessionId ?? get().activeSessionId ?? 'qa_sess',
              workStartedAt: now - 30 * 60_000,
              workStoppedAt: now - startOffsetMs,
              verifiedDeepWorkMinutes: 20,
              userActivityReport: 'QA focus block',
              restAgreedMinutes: 5,
              restStartedAt: now - startOffsetMs,
              restEndedAt: null,
              restOvertimeMinutes: 0,
              restOvertimeReason: null,
              hoardingAlertTriggeredAt: null,
            };
            await db.timerSessions.put(rt);
            set({
              timerSessions: [...get().timerSessions, rt],
              activeRestTimerId: restId,
              currentStation: target as AppStation,
            });
            return;
          }
          case 'urge_surfing':
            await ensureTaskAndSession();
            set({
              urgeStartedAt: now,
              urgeTimerRunning: true,
              urgeDurationMs: URGE_WAVE_MS,
              urgeTitle: null,
              urgeReplacement: null,
              urgeDialogue: null,
              currentStation: 'urge_surfing',
            });
            return;
          case 'return_gate':
            await ensureTaskAndSession();
            set({
              lastActiveInteractionAt: now - 4 * 3_600_000,
              currentStation: 'return_gate',
            });
            return;
          case 're_entry_recalibration':
            await ensureTaskAndSession();
            set({ currentStation: 're_entry_recalibration' });
            return;
          case 'shutdown_validation':
            await ensureTaskAndSession();
            set({ currentStation: 'shutdown_validation', shutdownIsEmptyWake: false });
            return;
          case 'socratic_autopsy':
          case 'catch_up_autopsy':
          case 'weekly_autopsy': {
            const lang = get().settings.uiLanguage;
            const isWeekly = target === 'weekly_autopsy';
            set({
              currentStation: target === 'catch_up_autopsy' ? 'catch_up_autopsy' : 'socratic_autopsy',
              autopsyState: {
                mode: isWeekly ? 'weekly' : target === 'catch_up_autopsy' ? 'catch_up' : 'nightly',
                stage: 'question',
                turnCount: 1,
                effortRecognition: isWeekly
                  ? translate(lang, 'autopsy.weeklySampleEffort')
                  : null,
                dialogue: translate(
                  lang,
                  isWeekly ? 'autopsy.weeklySampleDialogue' : 'autopsy.sampleDialogue'
                ),
                question: translate(
                  lang,
                  isWeekly ? 'autopsy.weeklySampleQuestion' : 'autopsy.sampleQuestion'
                ),
                environmentalTweak: null,
                skyEchoLine: translate(
                  lang,
                  isWeekly ? 'autopsy.weeklySampleEcho' : 'autopsy.sampleEcho'
                ),
              },
            });
            return;
          }
        }
      },

      qaSetSimulatedFailure: (kind) => {
        setQaSimulatedFailure(kind);
        const lang = get().settings.uiLanguage;
        if (kind) {
          scheduleAiErrorAutoClear(() => set({ lastAiErrorMessage: null }));
        } else if (aiErrorToastTimeout) {
          clearTimeout(aiErrorToastTimeout);
          aiErrorToastTimeout = null;
        }
        set({
          lastAiErrorKind: kind,
          lastAiErrorMessage: kind ? getLocalizedErrorMessage(lang, kind) : null,
          ...(kind === null ? { isOfflineDumbMode: false, catEyeState: 'ready' } : {}),
        });
      },
    }),
    {
      name: 'voidcat-runtime-v1',
      partialize: (state) => ({
        currentStation: state.currentStation,
        activeSessionId: state.activeSessionId,
        tutorialReturnStation: state.tutorialReturnStation,
        tutorialMode: state.tutorialMode,
        lastActiveInteractionAt: state.lastActiveInteractionAt,
        urgeStartedAt: state.urgeStartedAt,
        urgeTimerRunning: state.urgeTimerRunning,
        urgeDurationMs: state.urgeDurationMs,
        urgeTitle: state.urgeTitle,
        urgeReplacement: state.urgeReplacement,
        urgeDialogue: state.urgeDialogue,
        undoStack: state.undoStack.slice(-MAX_UNDO_STACK),
        bootDumpDraft: state.bootDumpDraft,
        dumbModeDrafts: state.dumbModeDrafts,
        batteryDraft: state.batteryDraft,
        pomodoroCompletedCycles: state.pomodoroCompletedCycles,
        pomodoroExtraMinutes: state.pomodoroExtraMinutes,
        pomodoroCycleBaselineMs: state.pomodoroCycleBaselineMs,
        consecutiveTasksSinceBreak: state.consecutiveTasksSinceBreak,
        isOfflineDumbMode: state.isOfflineDumbMode,
        silentSystemEvents: (state.silentSystemEvents ?? []).slice(-30),
        chatMessages: capChatMessages(state.chatMessages ?? [], 80).map((m) => ({
          ...m,
          animate: false,
        })),
        autopsyState: state.autopsyState,
      }),
    }
  )
);

configureVoiceStt(() => {
  const st = useVoidCatStore.getState();
  const s = st.settings;
  return {
    engine: 'decoupled_tinyasr_silero_vad',
    modelPack: s.localSttModelPack,
    downloaded: s.localSttDownloaded,
    settings: s,
    onMissingPack: () => {
      useVoidCatStore.getState().openSettingsAt('timer', 'stt');
    },
    onRecoveredPack: (modelPack) => {
      void useVoidCatStore.getState().updateSettings({
        localSttModelPack: modelPack,
        localSttDownloaded: true,
        sttEngine: 'decoupled_tinyasr_silero_vad',
      });
    },
  };
});

if (bc) {
  bc.onmessage = (event) => {
    if (event.data?.sender && event.data.sender !== TAB_ID) {
      useVoidCatStore.getState().syncFromOtherTab();
    }
  };
}
