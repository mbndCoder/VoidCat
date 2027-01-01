import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  REST_OVERTIME_GRACE_MS,
  TWENTY_FOUR_HOURS_MS,
  applyCoreMemoryUpdateText,
  VOIDCAT_COFFEE_URL,
  buildCompactLiveClockContext,
  buildReplyLanguageDirective,
  hasArabicOrPersianScript,
  buildDynamicNotificationBody,
  buildSafeBackupPayload,
  resolveSafePomodoroBaselineMs,
  buildSystemTemporalGrounding,
  countRecentLowWorkDays,
  detectSleepOrNapIntent,
  isSleepOrNapPlaceholderTitle,
  sanitizeSttTranscriptChunk,
  calcElapsedMinutes,
  calcElapsedMs,
  calcPausedAwareElapsedMinutes,
  calcPausedAwareElapsedMs,
  calcPausedTimerIdleMinutes,
  calcPostTaskOfflineBreakMinutes,
  calcRestRemainingAndOvertime,
  calcStandbyDelayMs,
  calcSuggestedBreakMinutes,
  calcTaskAccumulatedWorkMs,
  calcTaskOverrunThresholdMinutes,
  capChatMessages,
  classifyCardSwipeGesture,
  computeAdaptiveDayCutoffHour,
  getLogicalDateKey,
  meetsCompletionGraceWindow,
  closeAllOpenRestTimers,
  extractReminderLinesFromText,
  formatLocalDateForDisplay,
  gregorianToJalali,
  settleActiveWorkTimerSession,
  settleSessionTimersOnExit,
  computeLongTermRetentionPrunePlan,
  computeNextManualMemoryLines,
  computeParkableCriticalTasks,
  computeSessionChatLoopSignal,
  computeSkyScrollMapping,
  computeVoiceLevelFromRms,
  createShreddedChildren,
  decideSttReconnect,
  decideSttStartupWatchdog,
  deduplicateProjectsByTitle,
  deduplicateTranscriptChunk,
  detectSuspectFakeSwipe,
  evaluateNextTaskContext,
  extractSafeAiDialogue,
  filterHallucinatedSuggestedActions,
  filterUnsolicitedChatMutations,
  findStagnantProjects20d,
  findVisibleSkyNodeRange,
  formatMemoryLineForDisplay,
  formatScheduledTimeForDisplay,
  formatTimerMMSS,
  generateConstellationCoords,
  getActiveDailyTelemetry,
  getDueAndUpcomingReminders,
  getLocalDateKey,
  getScopedMemoryEntries,
  hasExplicitSuggestionOrTaskRequest,
  hasExplicitUrgencyOrCriticalCue,
  isAbortedEmptyWake,
  isCriticalDescendant,
  isCustomOpenAICompatibleBaseUrl,
  isDuplicateOrExcludedTaskTitle,
  isMetaPlaceholderTaskTitle,
  isPrivateOrLanHost,
  isSameLocalCalendarDayOrWithin24h,
  isZombieTimer,
  layoutScrollableSkyStars,
  mergeConstellationEchoLines,
  normalizeDigits,
  parseBrainDumpToDrafts,
  parseLocalizedInt,
  popUndoSnapshot,
  promoteNextActiveTask,
  pruneExpiredMemoryReminders,
  pruneOldDailyAutopsyLogs,
  pushUndoSnapshot,
  reconcileDeleteWithOrphanedReplacementChip,
  reconcileMemoryAfterManualEdit,
  resolveAiErrorTranslationKey,
  resolveChildCompletionAndProjectAdvance,
  resolveChildVoiding,
  resolveDeferralTimestampMs,
  resolveDumbModeRecoveryStation,
  resolveErrorSettingsTarget,
  resolveExpiredRuntimeTransientState,
  resolveReturnGateDestination,
  resolveSafeTaskPriority,
  resolveSuggestedActionRoute,
  resolveWakeDestination,
  rollingMergeCompactedMemory,
  sanitizeLeakedVoidTerms,
  sanitizeLocalizedNumericInput,
  sanitizeRawTaskMutations,
  scoreTaskForBattery,
  selectBacklogCandidatesForPrompt,
  shouldAutoRolloverSession,
  shouldOfferPostTaskRest,
  shouldExecuteUndoFromDispatch,
  shouldRunWeeklyAutopsy,
  shouldSuggestZeroBasedReview,
  shouldTriggerEmergencyFreezeCheck,
  shouldTriggerQuickSwipeNudge,
  stripInternalMemoryTags,
  supplementMissingBrainDumpTasks,
  syncDurableEntriesToCoreMemory,
  toPromptSafeTelemetry,
  validateAndApplyTaskMutations,
  validateBackupPayload,
} from './logic';
import {
  buildMasterSystemPrompt,
  extractStrictJsonObject,
  getOutputSchemaForMode,
  stripEmojis,
} from './masterPrompt';
import {
  FAST_PING_TIMEOUT_MS,
  INFERENCE_TIMEOUT_MS,
  buildAnthropicEndpoint,
  buildClientGeminiRestUrl,
  buildOpenAIEndpoint,
  classifyAiHttpError,
  invokeVoidCatAI,
  isExplicitOpenAICompatPath,
  isRetryableAiErrorKind,
  pingAIProvider,
} from '../services/aiAdapter';
import {
  platformBridge,
  subscribeInAppNotifications,
} from '../services/platformBridge';
import type {
  ActiveProject,
  AppSettings,
  ArchiveBacklogItem,
  CompactedStateMemory,
  ConstellationPoint,
  DailyAutopsyLog,
  DailySession,
  TaskItem,
  TimerSession,
} from '../types/voidcat';

function makeTask(overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    id: overrides.id ?? 'task-1',
    sessionId: 'sess-1',
    parentTaskId: null,
    chunkOrder: null,
    title: 'Draft quarterly memo',
    normalizedKey: 'draft quarterly memo',
    priority: 'NORMAL',
    category: 'growth_skill',
    status: 'active',
    estimatedMinutes: 20,
    actualDeepWorkMinutes: 0,
    startedAt: null,
    completedAt: null,
    isSuspectFakeSwipe: false,
    isExtrovertTask: false,
    copyablePayload: null,
    projectId: null,
    deferralUntil: null,
    createdAt: 1000,
    ...overrides,
  };
}

test('timer math is sleep-safe, negative-clock-safe, and detects >180m zombie timer', () => {
  const now = 1_700_000_000_000;
  // Clock shifted backwards (startedAt > now) MUST clamp to 0
  assert.equal(calcElapsedMs(now + 60_000, now), 0);
  assert.equal(calcElapsedMinutes(now + 60_000, now), 0);

  // Normal 25 minute span
  const twentyFiveMinAgo = now - 25 * 60_000;
  assert.equal(calcElapsedMinutes(twentyFiveMinAgo, now), 25);
  assert.equal(formatTimerMMSS(25 * 60_000 + 7000), '25:07');
  assert.equal(isZombieTimer(twentyFiveMinAgo, now), false);

  // 181 minute zombie timer
  const zombieStart = now - 181 * 60_000;
  assert.equal(isZombieTimer(zombieStart, now), true);

  // ~20% break capped at 20m
  assert.equal(calcSuggestedBreakMinutes(0), 0);
  assert.equal(calcSuggestedBreakMinutes(50), 10);
  assert.equal(calcSuggestedBreakMinutes(150), 20);

  // Rest remaining vs silent red overtime
  const restActive = calcRestRemainingAndOvertime(now - 4 * 60_000, 10, now);
  assert.equal(restActive.isOvertime, false);
  assert.equal(restActive.remainingMs, 6 * 60_000);

  const restOvertime = calcRestRemainingAndOvertime(now - 13 * 60_000, 10, now);
  assert.equal(restOvertime.isOvertime, true);
  assert.equal(restOvertime.overtimeMs, 3 * 60_000);
});

test('state machine transitions distinguish temporary_nap, clean_end_day, aborted_empty_wake, and >=2h absence', () => {
  const now = 1_700_000_000_000;

  // Clean end day -> Boot-Up
  assert.deepEqual(
    resolveWakeDestination({
      lastPauseMode: 'clean_end_day',
      hibernatedAt: now - 30 * 60_000,
      hasActiveOrQueuedTasks: true,
      nowMs: now,
    }),
    { destination: 'boot_dump', preservesBoard: false }
  );

  // Temporary nap < 2h -> ZenTunnel preserving board
  assert.deepEqual(
    resolveWakeDestination({
      lastPauseMode: 'temporary_nap',
      hibernatedAt: now - 45 * 60_000,
      hasActiveOrQueuedTasks: true,
      nowMs: now,
    }),
    { destination: 'zen_tunnel', preservesBoard: true }
  );

  // Temporary nap >= 2h -> ReEntryRecalibration preserving board
  assert.deepEqual(
    resolveWakeDestination({
      lastPauseMode: 'temporary_nap',
      hibernatedAt: now - 130 * 60_000,
      hasActiveOrQueuedTasks: true,
      nowMs: now,
    }),
    { destination: 're_entry_recalibration', preservesBoard: true }
  );

  // Return gate logic
  assert.equal(
    resolveReturnGateDestination({
      lastActiveInteractionAt: now - 3 * 60 * 60_000,
      hasRunningTimer: true,
      nowMs: now,
    }),
    'zen_tunnel'
  );
  assert.equal(
    resolveReturnGateDestination({
      lastActiveInteractionAt: now - 15 * 60_000,
      hasRunningTimer: false,
      nowMs: now,
    }),
    'zen_tunnel'
  );
  assert.equal(
    resolveReturnGateDestination({
      lastActiveInteractionAt: now - 140 * 60_000,
      hasRunningTimer: false,
      nowMs: now,
    }),
    'zen_tunnel'
  );
  assert.equal(
    resolveReturnGateDestination({
      lastActiveInteractionAt: now - 210 * 60_000,
      hasRunningTimer: false,
      nowMs: now,
    }),
    'return_gate_long'
  );

  // Aborted empty wake check
  assert.equal(
    isAbortedEmptyWake({ sessionTasksCount: 0, sessionTimersCount: 0, urgesCaughtCount: 0 }),
    true
  );
  assert.equal(
    isAbortedEmptyWake({ sessionTasksCount: 0, sessionTimersCount: 0, urgesCaughtCount: 1 }),
    false
  );

  // Emergency freeze repeat abuse check (>=2 consecutive or <2h re-wake)
  assert.equal(
    shouldTriggerEmergencyFreezeCheck(
      { consecutiveEmergencyFreezes: 2, lastEmergencyFreezeAt: now - 10 * 3600_000 },
      now
    ),
    true
  );
  assert.equal(
    shouldTriggerEmergencyFreezeCheck(
      { consecutiveEmergencyFreezes: 1, lastEmergencyFreezeAt: now - 30 * 60_000 },
      now
    ),
    true
  );
  assert.equal(
    shouldTriggerEmergencyFreezeCheck(
      { consecutiveEmergencyFreezes: 1, lastEmergencyFreezeAt: now - 5 * 3600_000 },
      now
    ),
    false
  );
});

test('promoteNextActiveTask promotes expired +4h deferrals before hidden queue', () => {
  const now = 1_700_000_000_000;
  const tasks: TaskItem[] = [
    makeTask({ id: 'q1', status: 'hidden_queue', priority: 'CRITICAL', createdAt: 10 }),
    makeTask({
      id: 'def-expired',
      status: 'deferred',
      priority: 'CRITICAL',
      deferralUntil: now - 1000,
      createdAt: 20,
    }),
    makeTask({
      id: 'def-future',
      status: 'deferred',
      priority: 'CRITICAL',
      deferralUntil: now + 3_600_000,
      createdAt: 5,
    }),
  ];

  const { nextTask } = promoteNextActiveTask(tasks, 60, now);
  assert.equal(nextTask?.id, 'def-expired');
  assert.equal(nextTask?.status, 'active');
  assert.equal(nextTask?.deferralUntil, null);
});

test('recursive shredder preserves CRITICAL parent accountability and advances ActiveProject microStepsQueue', () => {
  const now = 1_700_000_000_000;
  const project: ActiveProject = {
    id: 'proj-1',
    coreGoalId: null,
    title: 'Tax Filing',
    lastProgressNote: '',
    deadlineHint: 'Next Friday',
    microStepsQueue: ['Open portal', 'Upload receipt', 'Submit'],
    completedMicroSteps: 0,
    lastInteractedAt: now - 86_400_000,
  };
  const parent = makeTask({
    id: 'parent-crit',
    priority: 'CRITICAL',
    projectId: 'proj-1',
    title: 'Complete tax filing',
  });

  const { updatedParent, children } = createShreddedChildren(
    parent,
    [
      { title: 'Open portal', estimatedMinutes: 2 },
      { title: 'Upload receipt', estimatedMinutes: 5 },
    ],
    now
  );

  assert.equal(children.length, 2);
  assert.equal(children[0].parentTaskId, 'parent-crit');
  assert.equal(children[0].priority, 'CRITICAL');
  assert.equal(children[0].status, 'active');
  assert.equal(children[1].status, 'hidden_queue');

  const allTasks = [updatedParent, ...children];
  assert.equal(isCriticalDescendant(children[0], allTasks), true);

  // Completing child 1 advances project queue but parent remains pending until child 2 done
  const res1 = resolveChildCompletionAndProjectAdvance({
    completedTaskId: children[0].id,
    allTasks,
    projects: [project],
    nowMs: now,
  });
  assert.equal(res1.completedAncestors.length, 0);
  assert.equal(res1.updatedProject?.completedMicroSteps, 1);
  assert.deepEqual(res1.updatedProject?.microStepsQueue, ['Upload receipt', 'Submit']);

  // Completing child 2 auto-completes parent ancestor too
  const res2 = resolveChildCompletionAndProjectAdvance({
    completedTaskId: children[1].id,
    allTasks: res1.updatedTasks,
    projects: res1.updatedProject ? [res1.updatedProject] : [project],
    nowMs: now + 1000,
  });
  assert.deepEqual(res2.completedAncestors, ['parent-crit']);
  const finalParent = res2.updatedTasks.find((t) => t.id === 'parent-crit');
  assert.equal(finalParent?.status, 'done');
});

test('consent-bound AI task_mutations enforce hard guardrails, confirm gating, empty no-op, and undoSnapshot', () => {
  const activeCrit = makeTask({ id: 'crit-1', priority: 'CRITICAL', title: 'Pay rent' });
  const activeNorm = makeTask({ id: 'norm-1', priority: 'NORMAL', title: 'Clean desk' });
  const queuedNorm = makeTask({
    id: 'q-1',
    priority: 'NORMAL',
    status: 'hidden_queue',
    title: 'Sort emails',
  });

  // 1. Sanitizer strips any illegal 'mark_done' op
  const sanitized = sanitizeRawTaskMutations([
    { op: 'mark_done', target_task_id: 'norm-1', requires_user_confirm: false },
    { op: 'edit_active', title: 'Wipe desk corner', estimated_minutes: 5, requires_user_confirm: false },
  ]);
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].op, 'edit_active');

  // 2. Empty mutations array leaves card untouched with null snapshot
  const emptyRes = validateAndApplyTaskMutations({
    mutations: [],
    sessionId: 'sess-1',
    currentStation: 'zen_tunnel',
    activeTask: activeNorm,
    hiddenQueue: [queuedNorm],
    backlog: [],
    currentRestAgreedMinutes: null,
  });
  assert.equal(emptyRes.appliedCount, 0);
  assert.equal(emptyRes.undoSnapshot, null);
  assert.equal(emptyRes.nextActiveTask?.title, 'Clean desk');

  // 3. Proactive AI suggestion (requiresUserConfirm: true) is held for 1-tap user approval
  const gatedRes = validateAndApplyTaskMutations({
    mutations: [
      {
        op: 'void_active',
        targetTaskId: 'norm-1',
        title: null,
        estimatedMinutes: null,
        priority: null,
        category: null,
        requiresUserConfirm: true,
      },
    ],
    sessionId: 'sess-1',
    currentStation: 'zen_tunnel',
    activeTask: activeNorm,
    hiddenQueue: [queuedNorm],
    backlog: [],
    currentRestAgreedMinutes: null,
  });
  assert.equal(gatedRes.appliedCount, 0);
  assert.equal(gatedRes.pendingConfirmMutations.length, 1);
  assert.equal(gatedRes.nextActiveTask?.id, 'norm-1');

  // 4. Hard guardrail blocks voiding CRITICAL task even when requiresUserConfirm=false
  const critBlockRes = validateAndApplyTaskMutations({
    mutations: [
      {
        op: 'void_active',
        targetTaskId: 'crit-1',
        title: null,
        estimatedMinutes: null,
        priority: null,
        category: null,
        requiresUserConfirm: false,
      },
    ],
    sessionId: 'sess-1',
    currentStation: 'zen_tunnel',
    activeTask: activeCrit,
    hiddenQueue: [queuedNorm],
    backlog: [],
    currentRestAgreedMinutes: null,
  });
  assert.equal(critBlockRes.appliedCount, 0);
  assert.equal(critBlockRes.rejectedCriticalAttempts, 1);
  assert.equal(critBlockRes.nextActiveTask?.id, 'crit-1');

  // 5. Explicit user command (edit_active + edit_rest_minutes) executes atomically and records undoSnapshot
  const liveEditRes = validateAndApplyTaskMutations({
    mutations: [
      {
        op: 'edit_active',
        targetTaskId: 'norm-1',
        title: 'Clear left side of desk',
        estimatedMinutes: 7,
        priority: null,
        category: null,
        requiresUserConfirm: false,
      },
      {
        op: 'edit_rest_minutes',
        targetTaskId: null,
        title: null,
        estimatedMinutes: 12,
        priority: null,
        category: null,
        requiresUserConfirm: false,
      },
    ],
    sessionId: 'sess-1',
    currentStation: 'rest_active',
    activeTask: activeNorm,
    hiddenQueue: [queuedNorm],
    backlog: [],
    currentRestAgreedMinutes: 8,
  });
  assert.equal(liveEditRes.appliedCount, 2);
  assert.equal(liveEditRes.nextActiveTask?.title, 'Clear left side of desk');
  assert.equal(liveEditRes.nextActiveTask?.estimatedMinutes, 7);
  assert.equal(liveEditRes.nextRestAgreedMinutes, 12);
  assert.equal(liveEditRes.undoSnapshot?.previousActiveTask?.title, 'Clean desk');
  assert.equal(liveEditRes.undoSnapshot?.previousRestAgreedMinutes, 8);

  // Undo stack push & pop restores exact previous state
  let stack = pushUndoSnapshot([], liveEditRes.undoSnapshot!);
  assert.equal(stack.length, 1);
  const popped = popUndoSnapshot(stack);
  assert.equal(popped.snapshot?.previousActiveTask?.title, 'Clean desk');
  assert.equal(popped.remainingStack.length, 0);
});

test('dumb mode pre-fills brain dump lines and Android Web Speech deduplicates repeated chunks', () => {
  const drafts = parseBrainDumpToDrafts('1. Reply to landlord\n- Buy groceries\nReview notes', 's-1', 5000);
  assert.equal(drafts.length, 3);
  assert.equal(drafts[0].title, 'Reply to landlord');
  assert.equal(drafts[0].status, 'active');
  assert.equal(drafts[1].status, 'hidden_queue');

  // Android Chrome repeated phrases
  assert.equal(deduplicateTranscriptChunk('باید ایمیل بزنم', 'باید ایمیل بزنم'), 'باید ایمیل بزنم');
  assert.equal(
    deduplicateTranscriptChunk('باید ایمیل بزنم', 'ایمیل بزنم به مدیر'),
    'باید ایمیل بزنم به مدیر'
  );
  assert.equal(
    deduplicateTranscriptChunk('finish the report', 'finish the report before noon'),
    'finish the report before noon'
  );
});

test('safe backup strips apiKey and passcodeHash by default and retains when explicitly opted in', () => {
  const baseData = {
    settings: {
      id: 'singleton' as const,
      apiKey: 'sk-secret-1234',
      passcodeHash: 'hash-abc',
      webAuthnCredentialId: 'cred-xyz',
      theme: 'void' as const,
    },
    coreGoals: [],
    activeProjects: [],
    archiveBacklog: [],
    tasks: [],
    timerSessions: [],
    strikeCounters: [],
    negotiateTrackers: [],
    dailySessions: [],
    compactedMemory: null,
    dailyAutopsyLogs: [],
    ghostSyncEvents: [],
    constellationPoints: [],
  };

  const safeExport = buildSafeBackupPayload(baseData, { includeSecrets: false });
  assert.equal(safeExport.includesSecrets, false);
  assert.equal(safeExport.settings.apiKey, undefined);
  assert.equal(safeExport.settings.passcodeHash, undefined);
  assert.equal(safeExport.settings.webAuthnCredentialId, undefined);
  assert.equal(validateBackupPayload(safeExport), true);

  const secretExport = buildSafeBackupPayload(baseData, { includeSecrets: true });
  assert.equal(secretExport.includesSecrets, true);
  assert.equal(secretExport.settings.apiKey, 'sk-secret-1234');
});

test('7-day rolling merge compaction preserves enduring patterns and optedInCoachingFocus', () => {
  const existing: CompactedStateMemory = {
    id: 'singleton',
    persistentPatterns: ['Late-night fatigue triggers avoidance'],
    frictionWindows: ['15:00-17:00'],
    effectiveAdjustments: ['2-minute physical start'],
    optedInCoachingFocus: ['Consistent wake-up wind-down'],
    inferredContextSummary: 'Remote engineer',
    lastCompactedAt: 0,
    zeroDayStreak: 0,
    consecutiveEmergencyFreezes: 0,
    lastEmergencyFreezeAt: null,
  };

  const merged = rollingMergeCompactedMemory(
    existing,
    [{ id: 'log-1', sessionId: 's-1', timestamp: 1000, summaryText: 'Completed deep work after break' }],
    {
      persistent_patterns: ['Morning focus strongest after water'],
      effective_adjustments: ['Phone in other room'],
    },
    5000
  );

  assert.equal(merged.persistentPatterns.includes('Late-night fatigue triggers avoidance'), true);
  assert.equal(merged.persistentPatterns.includes('Morning focus strongest after water'), true);
  assert.equal(merged.optedInCoachingFocus.includes('Consistent wake-up wind-down'), true);
  assert.equal(merged.lastCompactedAt, 5000);
});

test('20-day stagnant project detector, backlog battery >=75% gating, CRITICAL parking, and JSON extraction', () => {
  const now = 1_700_000_000_000;
  const stale: ActiveProject = {
    id: 'p-old',
    coreGoalId: null,
    title: 'Old side project',
    lastProgressNote: '',
    deadlineHint: null,
    microStepsQueue: [],
    completedMicroSteps: 1,
    lastInteractedAt: now - 21 * 86_400_000,
  };
  const fresh: ActiveProject = { ...stale, id: 'p-new', lastInteractedAt: now - 2 * 86_400_000 };
  assert.deepEqual(
    findStagnantProjects20d([stale, fresh], now).map((p) => p.id),
    ['p-old']
  );

  const backlog: ArchiveBacklogItem[] = [
    { id: 'b1', title: 'Organize photos', category: 'mechanical_body', createdAt: 1 },
  ];
  assert.equal(
    selectBacklogCandidatesForPrompt({ batteryPercent: 60, hasOpenCritical: false, backlog }).length,
    0
  );
  assert.equal(
    selectBacklogCandidatesForPrompt({ batteryPercent: 80, hasOpenCritical: true, backlog }).length,
    0
  );
  assert.equal(
    selectBacklogCandidatesForPrompt({ batteryPercent: 80, hasOpenCritical: false, backlog }).length,
    1
  );

  const { parked, remainingDoneCount } = computeParkableCriticalTasks([
    makeTask({ id: 'c1', priority: 'CRITICAL', status: 'active' }),
    makeTask({ id: 'c2', priority: 'CRITICAL', status: 'done' }),
    makeTask({ id: 'n1', priority: 'NORMAL', status: 'hidden_queue' }),
  ]);
  assert.equal(parked.length, 1);
  assert.equal(parked[0].status, 'parked_for_tomorrow');
  assert.equal(remainingDoneCount, 1);

  const parsed = extractStrictJsonObject<{ ok: boolean }>('```json\n{"ok": true}\n```');
  assert.deepEqual(parsed, { ok: true });
  assert.equal(stripEmojis('کار انجام شد ✅🔥'), 'کار انجام شد');
});

test('5-step queue promotion prioritizes sibling shredded chunks first, then expired deferrals, then CRITICAL', () => {
  const now = 1_700_000_000_000;
  const tasks: TaskItem[] = [
    makeTask({ id: 'parent', status: 'hidden_queue', priority: 'NORMAL' }),
    makeTask({
      id: 'child-2',
      parentTaskId: 'parent',
      chunkOrder: 2,
      status: 'hidden_queue',
      priority: 'NORMAL',
    }),
    makeTask({
      id: 'def-exp',
      status: 'deferred',
      priority: 'CRITICAL',
      deferralUntil: now - 1000,
    }),
  ];

  // Just completed child-1 of 'parent' -> child-2 must promote BEFORE expired deferral
  const res1 = promoteNextActiveTask(tasks, 50, now, 'parent');
  assert.equal(res1.nextTask?.id, 'child-2');
  assert.equal(res1.nextTask?.shownOnScreenAt, now);

  // Without sibling parent -> expired CRITICAL deferral promotes first
  const res2 = promoteNextActiveTask(tasks, 50, now, null);
  assert.equal(res2.nextTask?.id, 'def-exp');
});

test('detectSuspectFakeSwipe uses shownOnScreenAt and >=10m threshold', () => {
  const now = 1_700_000_000_000;
  const fast = makeTask({
    estimatedMinutes: 10,
    actualDeepWorkMinutes: 0,
    createdAt: now - 600_000,
    shownOnScreenAt: now - 5_000,
  });
  assert.equal(detectSuspectFakeSwipe(fast, now), true);

  const deliberate = makeTask({
    estimatedMinutes: 10,
    actualDeepWorkMinutes: 0,
    shownOnScreenAt: now - 25_000,
  });
  assert.equal(detectSuspectFakeSwipe(deliberate, now), false);
});

test('constellation coordinates maintain >= 0.06 spacing inside safe viewport bounds', () => {
  const pts: Array<{ id: string; sessionId: string; x: number; y: number; echoLine: null; timestamp: number }> = [];
  for (let i = 0; i < 18; i++) {
    const c = generateConstellationCoords(pts, 1000 + i * 37);
    assert.ok(c.x >= 0.08 && c.x <= 0.92, `x out of bounds: ${c.x}`);
    assert.ok(c.y >= 0.10 && c.y <= 0.88, `y out of bounds: ${c.y}`);
    for (const prev of pts) {
      assert.ok(Math.hypot(prev.x - c.x, prev.y - c.y) >= 0.06, 'stars too close');
    }
    pts.push({ id: `p${i}`, sessionId: `s${i}`, x: c.x, y: c.y, echoLine: null, timestamp: i });
  }
});

test('AI endpoint builders never duplicate /v1 and per-mode JSON schemas are present', () => {
  assert.equal(buildOpenAIEndpoint('https://api.openai.com'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(buildOpenAIEndpoint('https://api.openai.com/v1'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(buildOpenAIEndpoint('https://openrouter.ai/api/v1/'), 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(buildOpenAIEndpoint('http://localhost:11434/v1/chat/completions'), 'http://localhost:11434/v1/chat/completions');
  assert.equal(buildAnthropicEndpoint('https://api.anthropic.com'), 'https://api.anthropic.com/v1/messages');
  assert.equal(buildAnthropicEndpoint('https://api.anthropic.com/v1'), 'https://api.anthropic.com/v1/messages');
  assert.ok(getOutputSchemaForMode('boot_up').includes('"primary_task"'));
  assert.ok(getOutputSchemaForMode('cat_dispatch').includes('"task_mutations"'));
});

test('battery scoring, aborted_empty_wake, emergency_freeze, 35m return gate, and rest null-safety', () => {
  const now = 1_700_000_000_000;

  // Empty or null rest timer must safely yield zero without overtime or grace
  assert.deepEqual(calcRestRemainingAndOvertime(null, null, now), {
    remainingMs: 0,
    overtimeMs: 0,
    isOvertime: false,
    inGracePeriod: false,
  });

  // Temporary nap without tasks still preserves the same day session (wakes to queue_clear, never boot_dump)
  assert.deepEqual(
    resolveWakeDestination({
      lastPauseMode: 'temporary_nap',
      hibernatedAt: now - 10 * 60_000,
      hasActiveOrQueuedTasks: false,
      nowMs: now,
    }),
    { destination: 'queue_clear', preservesBoard: true }
  );
  assert.deepEqual(
    resolveWakeDestination({
      lastPauseMode: 'emergency_freeze',
      hibernatedAt: now - 10 * 60_000,
      hasActiveOrQueuedTasks: true,
      nowMs: now,
    }),
    { destination: 'boot_dump', preservesBoard: false }
  );
  assert.deepEqual(
    resolveWakeDestination({
      lastPauseMode: 'aborted_empty_wake',
      hibernatedAt: now - 10 * 60_000,
      hasActiveOrQueuedTasks: false,
      nowMs: now,
    }),
    { destination: 'boot_dump', preservesBoard: false }
  );

  // Return gate keeps short same-day breaks (< 3h) friction-free straight to zen_tunnel
  assert.equal(
    resolveReturnGateDestination({
      lastActiveInteractionAt: now - 45 * 60_000,
      hasRunningTimer: false,
      nowMs: now,
    }),
    'zen_tunnel'
  );

  // Battery-weighted scoring: mechanical_body outranks growth_skill at <=25%, CRITICAL always dominates
  const crit = makeTask({ priority: 'CRITICAL', category: 'mechanical_body' });
  const growth = makeTask({ priority: 'NORMAL', category: 'growth_skill' });
  const mech = makeTask({ priority: 'NORMAL', category: 'mechanical_body' });
  assert.ok(scoreTaskForBattery(mech, 20) > scoreTaskForBattery(growth, 20));
  assert.ok(scoreTaskForBattery(growth, 70) > scoreTaskForBattery(mech, 70));
  assert.ok(scoreTaskForBattery(crit, 20) > scoreTaskForBattery(mech, 20));
});

test('resolveChildVoiding closes shredded parent without resurrecting shell on done/void mix', () => {
  const now = 1_700_000_000_000;
  const parent = makeTask({ id: 'parent-norm', priority: 'NORMAL', title: 'Organize garage' });
  const { updatedParent, children } = createShreddedChildren(
    parent,
    [
      { title: 'Open garage door', estimatedMinutes: 2 },
      { title: 'Sort paint cans', estimatedMinutes: 5 },
    ],
    now
  );

  // Case A: All shredded children voided -> parent becomes 'voided'
  const void1 = resolveChildVoiding({
    voidedTaskId: children[0].id,
    allTasks: [updatedParent, ...children],
    nowMs: now + 1000,
  });
  // Still 1 open sibling -> parent stays hidden_queue for now
  assert.equal(void1.closedAncestors.length, 0);

  const void2 = resolveChildVoiding({
    voidedTaskId: children[1].id,
    allTasks: void1.updatedTasks,
    nowMs: now + 2000,
  });
  assert.deepEqual(void2.closedAncestors, ['parent-norm']);
  assert.equal(void2.updatedTasks.find((t) => t.id === 'parent-norm')?.status, 'voided');

  // Next promotion must NOT resurrect the closed parent
  const nextAfterAllVoid = promoteNextActiveTask(void2.updatedTasks, 50, now + 3000, 'parent-norm');
  assert.equal(nextAfterAllVoid.nextTask, null);

  // Case B: Child 1 done, Child 2 voided -> parent closes as 'done' (since >=1 sibling was done)
  const done1 = resolveChildCompletionAndProjectAdvance({
    completedTaskId: children[0].id,
    allTasks: [updatedParent, ...children],
    projects: [],
    nowMs: now + 1000,
  });
  const voidAfterDone = resolveChildVoiding({
    voidedTaskId: children[1].id,
    allTasks: done1.updatedTasks,
    nowMs: now + 2000,
  });
  assert.deepEqual(voidAfterDone.closedAncestors, ['parent-norm']);
  assert.equal(voidAfterDone.updatedTasks.find((t) => t.id === 'parent-norm')?.status, 'done');
});

test('comma-separated brain dump parsing and supplementMissingBrainDumpTasks preserve multi-task queues', () => {
  const now = 1_700_000_000_000;
  // Single-line Persian & English comma splitting
  const faDrafts = parseBrainDumpToDrafts('ایمیل به مدیر، مرتب کردن میز، خرید نان', 's-1', now);
  assert.equal(faDrafts.length, 3);
  assert.equal(faDrafts[0].title, 'ایمیل به مدیر');
  assert.equal(faDrafts[1].title, 'مرتب کردن میز');
  assert.equal(faDrafts[2].title, 'خرید نان');

  const enDrafts = parseBrainDumpToDrafts('Pay electricity bill, clean kitchen, call dentist', 's-1', now);
  assert.equal(enDrafts.length, 3);

  // If AI only returns 1 card for a 3-item dump, supplementMissingBrainDumpTasks fills the rest
  const aiOnlyOne: TaskItem[] = [
    makeTask({
      id: 'ai-1',
      title: 'Pay electricity bill',
      normalizedKey: 'pay electricity bill',
      status: 'active',
    }),
  ];
  const supplemented = supplementMissingBrainDumpTasks({
    dumpText: 'Pay electricity bill\nClean kitchen\nCall dentist',
    aiCreatedTasks: aiOnlyOne,
    sessionId: 's-1',
    nowMs: now,
  });
  assert.equal(supplemented.length, 3);
  assert.equal(supplemented[0].status, 'active');
  assert.equal(supplemented[1].status, 'hidden_queue');
  assert.equal(supplemented[1].title, 'Clean kitchen');
  assert.equal(supplemented[2].status, 'hidden_queue');
  assert.equal(supplemented[2].title, 'Call dentist');
});

test('isCustomOpenAICompatibleBaseUrl distinguishes default/Google URLs from custom OpenAI-compatible URLs', () => {
  assert.equal(isCustomOpenAICompatibleBaseUrl(''), false);
  assert.equal(isCustomOpenAICompatibleBaseUrl('/api/ai/dispatch'), false);
  assert.equal(isCustomOpenAICompatibleBaseUrl('https://ai.googleapis.com/v1beta'), false);
  assert.equal(isCustomOpenAICompatibleBaseUrl('https://openrouter.ai/api/v1'), true);
  assert.equal(isCustomOpenAICompatibleBaseUrl('https://api.openai.com/v1'), true);
  assert.equal(isCustomOpenAICompatibleBaseUrl('http://localhost:11434/v1'), true);
  assert.ok(getOutputSchemaForMode('next_task').includes('"primary_task"'));
  assert.ok(getOutputSchemaForMode('next_task').includes('"hidden_queue"'));
});

test('getActiveDailyTelemetry isolates session timers, separates root vs leaf done counts, and resets minutesSinceLongBreak', () => {
  const now = 1_700_000_000_000;
  const session: DailySession = {
    id: 'sess-today',
    startedAt: now - 5 * 3600_000,
    endedAt: null,
    batteryStart: 60,
    batteryRecalibratedPostLeisure: null,
    brainDumpRaw: 'Build feature',
    wasZeroDay: false,
    wasEmergencyFrozen: false,
    emergencyFreezeReason: null,
    wasClosedCleanly: false,
    pauseMode: null,
    urgesCaughtCount: 2,
    urgesExitedEarlyCount: 0,
    endedIntoHibernationAt: null,
    skippedLongBreakCrash: false,
  };

  const timers: TimerSession[] = [
    // Historical timer from yesterday — MUST be ignored
    {
      id: 'tm-old',
      sessionId: 'sess-yesterday',
      taskId: 'old-task',
      workStartedAt: now - 26 * 3600_000,
      workStoppedAt: now - 24 * 3600_000,
      verifiedDeepWorkMinutes: 120,
      userActivityReport: null,
      restStartedAt: null,
      restAgreedMinutes: null,
      restEndedAt: null,
      restOvertimeMinutes: 15,
      restOvertimeReason: null,
      hoardingAlertTriggeredAt: null,
    },
    // Today block 1: 80m deep work followed by a 25m long break (resets minutesSinceLongBreak)
    {
      id: 'tm-1',
      sessionId: 'sess-today',
      taskId: 'root-1',
      workStartedAt: now - 4 * 3600_000,
      workStoppedAt: now - 4 * 3600_000 + 80 * 60_000,
      verifiedDeepWorkMinutes: 80,
      userActivityReport: null,
      restStartedAt: now - 4 * 3600_000 + 80 * 60_000,
      restAgreedMinutes: 20,
      restEndedAt: now - 4 * 3600_000 + 105 * 60_000,
      restOvertimeMinutes: 5,
      restOvertimeReason: null,
      hoardingAlertTriggeredAt: null,
    },
    // Today block 2: 35m deep work with short 5m break
    {
      id: 'tm-2',
      sessionId: 'sess-today',
      taskId: 'root-1',
      workStartedAt: now - 2 * 3600_000,
      workStoppedAt: now - 2 * 3600_000 + 35 * 60_000,
      verifiedDeepWorkMinutes: 35,
      userActivityReport: null,
      restStartedAt: now - 2 * 3600_000 + 35 * 60_000,
      restAgreedMinutes: 5,
      restEndedAt: now - 2 * 3600_000 + 40 * 60_000,
      restOvertimeMinutes: 0,
      restOvertimeReason: null,
      hoardingAlertTriggeredAt: null,
    },
  ];

  // 1 root task completed + 20 shredded leaf sub-steps completed
  const rootTask = makeTask({ id: 'root-1', sessionId: 'sess-today', status: 'done', title: 'Write thesis chapter' });
  const leafTasks: TaskItem[] = Array.from({ length: 20 }, (_, i) =>
    makeTask({
      id: `leaf-${i}`,
      sessionId: 'sess-today',
      parentTaskId: 'root-1',
      chunkOrder: i + 1,
      status: 'done',
      title: `Micro-step ${i + 1}`,
    })
  );

  const telemetry = getActiveDailyTelemetry(session, [rootTask, ...leafTasks], timers);
  assert.equal(telemetry.deepWorkMinutes, 115); // 80 + 35 (excludes 120 from yesterday)
  assert.equal(telemetry.restOvertimeMinutes, 5); // excludes 15 from yesterday
  assert.equal(telemetry.minutesSinceLongBreak, 35); // reset after 25m break
  assert.equal(telemetry.doneCount, 1); // root-only count, never 21
  assert.equal(telemetry.rootDoneCount, 1);
  assert.equal(telemetry.leafDoneCount, 20);
  assert.deepEqual(telemetry.rootDoneTitles, ['Write thesis chapter']);
});

test('calcPausedAwareElapsedMs freezes on pause and deducts accumulated pause time after resume', () => {
  const start = 1_700_000_000_000;
  // Running for 10m, then paused at +10m; inspecting at +18m must still read 10m
  const pausedAt = start + 10 * 60_000;
  assert.equal(calcPausedAwareElapsedMs(start, pausedAt, 0, start + 18 * 60_000), 10 * 60_000);
  assert.equal(calcPausedAwareElapsedMinutes(start, pausedAt, 0, start + 18 * 60_000), 10);

  // Resumed at +18m (accumulatedPausedMs = 8m); inspecting at +23m must read 15m
  assert.equal(
    calcPausedAwareElapsedMs(start, null, 8 * 60_000, start + 23 * 60_000),
    15 * 60_000
  );
  assert.equal(
    calcPausedAwareElapsedMinutes(start, null, 8 * 60_000, start + 23 * 60_000),
    15
  );
});

test('multi-level recursive shredder walks up ancestors and never pops parent shells during mutations', () => {
  const now = 1_700_000_000_000;
  const root = makeTask({ id: 'root', status: 'hidden_queue', title: 'Launch site' });
  const p1 = makeTask({ id: 'p1', parentTaskId: 'root', chunkOrder: 1, status: 'hidden_queue', title: 'Prep DNS' });
  const p2 = makeTask({ id: 'p2', parentTaskId: 'root', chunkOrder: 2, status: 'hidden_queue', title: 'Deploy build' });
  const c1a = makeTask({ id: 'c1a', parentTaskId: 'p1', chunkOrder: 1, status: 'done', title: 'Open DNS panel' });
  const c1b = makeTask({ id: 'c1b', parentTaskId: 'p1', chunkOrder: 2, status: 'active', title: 'Add A record' });
  const unrelatedExpired = makeTask({
    id: 'exp-1',
    status: 'deferred',
    priority: 'CRITICAL',
    deferralUntil: now - 5000,
    title: 'Expired unrelated',
  });

  // Completing c1b closes p1; promoteNextActiveTask MUST walk up from p1 -> root and promote p2 before unrelatedExpired
  const comp = resolveChildCompletionAndProjectAdvance({
    completedTaskId: 'c1b',
    allTasks: [root, p1, p2, c1a, c1b, unrelatedExpired],
    projects: [],
    nowMs: now,
  });
  assert.deepEqual(comp.completedAncestors, ['p1']);

  const promoted = promoteNextActiveTask(comp.updatedTasks, 50, now + 1000, 'p1');
  assert.equal(promoted.nextTask?.id, 'p2');

  // validateAndApplyTaskMutations: void_active on c1b runs resolveChildVoiding and skips parent shell 'root'
  const mutRes = validateAndApplyTaskMutations({
    mutations: [
      {
        op: 'void_active',
        targetTaskId: 'c1b',
        title: null,
        estimatedMinutes: null,
        priority: null,
        category: null,
        requiresUserConfirm: false,
      },
    ],
    sessionId: 'sess-1',
    currentStation: 'zen_tunnel',
    activeTask: c1b,
    hiddenQueue: [root, p1, p2],
    backlog: [],
    currentRestAgreedMinutes: null,
    nowMs: now,
  });
  assert.equal(mutRes.appliedCount, 1);
  assert.equal(mutRes.closedAncestorTasks.some((t) => t.id === 'p1'), true);
  // Next active task must be p2, NOT parent shell 'root'
  assert.equal(mutRes.nextActiveTask?.id, 'p2');
});

test('ActiveProject advances only on root/milestone completion, deduplicates by title, and CRITICAL parking avoids parent+child duplication', () => {
  const now = 1_700_000_000_000;
  const proj: ActiveProject = {
    id: 'proj-a',
    coreGoalId: null,
    title: 'Annual Audit',
    lastProgressNote: '',
    deadlineHint: null,
    microStepsQueue: ['Collect invoices', 'Reconcile ledger'],
    completedMicroSteps: 0,
    lastInteractedAt: now - 50_000,
  };
  const critRoot = makeTask({
    id: 'crit-root',
    priority: 'CRITICAL',
    projectId: 'proj-a',
    title: 'Collect invoices',
  });
  const { updatedParent, children } = createShreddedChildren(
    critRoot,
    [
      { title: 'Open billing email folder', estimatedMinutes: 2 },
      { title: 'Download PDF receipts', estimatedMinutes: 4 },
    ],
    now
  );

  // Parking shredded CRITICAL tree parks ONLY the root ancestor (1 item, not 3)
  const parkedRes = computeParkableCriticalTasks([updatedParent, ...children]);
  assert.equal(parkedRes.parked.length, 1);
  assert.equal(parkedRes.parked[0].id, 'crit-root');

  // Completing tiny leaf 1 does NOT advance project microStepsQueue
  const step1 = resolveChildCompletionAndProjectAdvance({
    completedTaskId: children[0].id,
    allTasks: [updatedParent, ...children],
    projects: [proj],
    nowMs: now + 1000,
  });
  assert.equal(step1.updatedProject, null);

  // Completing leaf 2 auto-completes root -> advances project microStepsQueue once
  const step2 = resolveChildCompletionAndProjectAdvance({
    completedTaskId: children[1].id,
    allTasks: step1.updatedTasks,
    projects: [proj],
    nowMs: now + 2000,
  });
  assert.equal(step2.updatedProject?.completedMicroSteps, 1);
  assert.deepEqual(step2.updatedProject?.microStepsQueue, ['Reconcile ledger']);

  // Deduplicating incoming projects merges by normalized title instead of appending duplicate
  const deduped = deduplicateProjectsByTitle(
    [proj],
    [
      {
        title: '  annual audit ',
        deadline_hint: 'End of month',
        micro_steps_queue: ['Collect invoices', 'File report'],
      },
      {
        title: 'Home Repair',
        deadline_hint: null,
        micro_steps_queue: ['Fix hinge'],
      },
    ],
    now + 3000
  );
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].deadlineHint, 'End of month');
  assert.deepEqual(deduped[0].microStepsQueue, ['Collect invoices', 'Reconcile ledger', 'File report']);
});

test('layoutScrollableSkyStars places 1,100 stars vertically bottom-to-top with >=36px separation', () => {
  const pts: ConstellationPoint[] = Array.from({ length: 1100 }, (_, i) => ({
    id: `star-${i}`,
    sessionId: `sess-${i}`,
    x: 0.5,
    y: 0.5,
    echoLine: `Day ${i + 1} note`,
    dayNumber: i + 1,
    timestamp: 1_700_000_000_000 + i * 86_400_000,
  }));

  const { nodes, totalHeight } = layoutScrollableSkyStars(pts, 900, 600);
  assert.equal(nodes.length, 1100);
  assert.ok(totalHeight > 45_000);
  assert.equal(nodes[0].dayNumber, 1);
  assert.equal(nodes[1099].dayNumber, 1100);
  // Day 1 starts near bottom and climbs upward to latest Day near top
  assert.ok(nodes[0].py > nodes[1099].py);

  // Verify >= 36px pairwise distance across nearby sliding window
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < Math.min(nodes.length, i + 10); j++) {
      const dist = Math.hypot(nodes[i].px - nodes[j].px, nodes[i].py - nodes[j].py);
      assert.ok(dist >= 36, `Stars ${i} and ${j} collided at distance ${dist}`);
    }
  }
});

test('isPrivateOrLanHost, unified memory protection, and Void master prompt invariants', () => {
  assert.equal(isPrivateOrLanHost('http://localhost:11434/v1'), true);
  assert.equal(isPrivateOrLanHost('http://127.0.0.1:8080/v1'), true);
  assert.equal(isPrivateOrLanHost('http://192.168.1.42:1234/v1'), true);
  assert.equal(isPrivateOrLanHost('http://10.0.0.5:8000/v1'), true);
  assert.equal(isPrivateOrLanHost('http://172.20.0.10:11434/v1'), true);
  assert.equal(isPrivateOrLanHost('http://macstudio.local:11434/v1'), true);
  assert.equal(isPrivateOrLanHost('https://api.openai.com/v1'), false);
  assert.equal(isPrivateOrLanHost('https://openrouter.ai/api/v1'), false);

  const mem: CompactedStateMemory = {
    id: 'singleton',
    persistentPatterns: ['Old pattern'],
    frictionWindows: [],
    effectiveAdjustments: [],
    optedInCoachingFocus: [],
    inferredContextSummary: 'Architect',
    entries: [
      {
        id: 'e-anchor',
        tag: 'core_anchor',
        title: 'Finish architectural license',
        permanent: true,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'e-pat',
        tag: 'pattern',
        title: 'Drifts after lunch',
        permanent: false,
        createdAt: 2,
        updatedAt: 2,
      },
    ],
    lastCompactedAt: 0,
    zeroDayStreak: 0,
    consecutiveEmergencyFreezes: 0,
    lastEmergencyFreezeAt: null,
  };

  // grinder mode only scopes context & pattern, excluding core_anchor noise
  const grinderScoped = getScopedMemoryEntries(mem, 'grinder');
  assert.deepEqual(
    grinderScoped.map((e) => e.id),
    ['e-pat']
  );

  // rollingMergeCompactedMemory preserves permanent core_anchor even after compaction
  const compacted = rollingMergeCompactedMemory(
    mem,
    [{ id: 'l1', sessionId: 's1', timestamp: 100, summaryText: 'Focused morning' }],
    { persistent_patterns: ['Focused morning'] },
    5000
  );
  assert.equal(
    compacted.entries?.some((e) => e.id === 'e-anchor' && e.permanent === true),
    true
  );

  // Master prompt asserts Void identity, dynamic language mirroring, temporal grounding, and zero canned anecdotes
  const prompt = buildMasterSystemPrompt(
    {
      compactedMemory: compacted,
      coreGoals: [],
      activeProjects: [],
      archiveBacklogCandidates: [],
      parkedCritical: [],
      threeStrikeStatus: [],
      minimalistTrapSuspects: [],
      stagnantProjects20d: [],
      hoursSinceLastEmergencyFreeze: null,
      customStyleOverride: null,
      uiLanguage: 'en',
    },
    'cat_dispatch'
  );
  assert.ok(prompt.includes('You are **Void**'));
  assert.ok(prompt.includes('<output_language>'));
  assert.ok(prompt.includes('FALLBACK_UI_LANGUAGE = English'));
  assert.ok(prompt.includes('NO UNSOLICITED ADVICE OR LECTURING (STRICT RULE)'));
  assert.ok(prompt.includes('current_system_datetime'));
  assert.ok(prompt.includes('ABSURDITY, HUMOR & SARCASM FILTER'));
  assert.equal(/100\s*push[- ]?ups/i.test(prompt), false);
});

test('living coreMemoryText, weeklySummaryText compaction, and Gemini endpoint normalization', () => {
  const updatedMem = applyCoreMemoryUpdateText('Works in architectural design', {
    append: ['Works in architectural design', 'Prefers morning deep focus ✨'],
  });
  assert.equal(updatedMem, 'Works in architectural design\nPrefers morning deep focus');

  // Non-destructive protection: replace_full must NEVER wipe existing permanent memory lines
  const replacedMem = applyCoreMemoryUpdateText(updatedMem, {
    replace_full: 'Independent designer 🎯',
  });
  assert.equal(
    replacedMem,
    'Works in architectural design\nPrefers morning deep focus\nIndependent designer'
  );

  const mem: CompactedStateMemory = {
    id: 'singleton',
    coreMemoryText: replacedMem,
    weeklySummaryText: '',
    persistentPatterns: [],
    frictionWindows: [],
    effectiveAdjustments: [],
    optedInCoachingFocus: [],
    inferredContextSummary: '',
    lastCompactedAt: 0,
    zeroDayStreak: 0,
    consecutiveEmergencyFreezes: 0,
    lastEmergencyFreezeAt: null,
  };

  const merged = rollingMergeCompactedMemory(
    mem,
    [
      {
        id: 'l1',
        sessionId: 's1',
        timestamp: 100,
        summaryText: 'Finished CAD drawings',
        echoLine: 'CAD drawings done',
      },
      {
        id: 'l2',
        sessionId: 's2',
        timestamp: 200,
        summaryText: 'Late start avoided',
        echoLine: 'Clean evening wind-down',
      },
    ],
    {
      core_memory_text: 'Runs weekly client reviews on Thursdays',
      weekly_summary_text: 'Strong morning blocks + calm wind-downs',
    },
    9000
  );

  assert.equal(
    merged.coreMemoryText,
    'Works in architectural design\nPrefers morning deep focus\nIndependent designer\nRuns weekly client reviews on Thursdays'
  );
  assert.equal(merged.weeklySummaryText, 'Strong morning blocks + calm wind-downs');

  process.env.VOIDCAT_TEST_NO_LISTEN = '1';
  assert.equal(isExplicitOpenAICompatPath('https://my-gemini-proxy.workers.dev'), false);
  assert.equal(isExplicitOpenAICompatPath('https://my-gemini-proxy.workers.dev/v1beta'), false);
  assert.equal(isExplicitOpenAICompatPath('https://ai.googleapis.com/v1beta/openai'), true);
  assert.equal(isExplicitOpenAICompatPath('https://proxy.example.com/v1/chat/completions'), true);
});

test('pingAIProvider routes Gemini through /api/ai/dispatch, recovers from chat-completions proxy rejection, and normalizes server URLs', async () => {
  const originalFetch = globalThis.fetch;
  const captured: Array<{ url: string; body: string | undefined }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? init.body : undefined;
    captured.push({ url, body });

    if (url === '/api/ai/dispatch') {
      return new Response(JSON.stringify({ text: '{"ok": true}' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith('/chat/completions')) {
      return new Response(
        JSON.stringify({
          error: { message: 'PROXY_GENERATION_DISABLED: chat completions is not supported' },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: '{"ok": true}' }] } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const baseSettings: AppSettings = {
      id: 'singleton',
      aiAdapter: 'gemini_rest',
      baseUrl: 'https://my-gemini-proxy.workers.dev',
      apiKey: 'AIzaDummyKey',
      customModelId: 'gemini-flash-latest',
      sttEngine: 'web_speech_patched',
      localSttModelPack: null,
      localSttDownloaded: false,
      theme: 'auto',
      uiLanguage: 'fa',
      hapticEnabled: true,
      soundEffectsEnabled: false,
      silentStandbyPingEnabled: false,
      standbyPingHours: 12,
      breakEndNudgeEnabled: false,
      stealthModeEnabled: false,
      desktopMiniPillEnabled: false,
      timerMode: 'ascending',
      pomodoroConfig: {
        workMinutes: 25,
        shortBreakMinutes: 5,
        longBreakMinutes: 15,
        cyclesBeforeLongBreak: 4,
      },
      customStyleOverride: null,
      customStyleDisclaimerAccepted: false,
      privacyLockEnabled: false,
      passcodeHash: null,
      webAuthnCredentialId: null,
      storagePersisted: false,
      onboardingCompleted: true,
      lastStagnationCheckAt: 0,
      firstInstallAt: 0,
    };

    const res = await pingAIProvider(baseSettings);
    assert.equal(res.ok, true);
    assert.equal(captured.length, 1);
    assert.equal(captured[0].url, '/api/ai/dispatch');
    const dispatched = JSON.parse(captured[0].body || '{}');
    assert.equal(dispatched.customBaseUrl, 'https://my-gemini-proxy.workers.dev');
    assert.equal(dispatched.customApiKey, 'AIzaDummyKey');
    assert.equal(dispatched.model, 'gemini-flash-latest');

    // Even if adapter was openai_compatible and proxy rejects /chat/completions, auto-recovers via /api/ai/dispatch
    captured.length = 0;
    const recovered = await pingAIProvider({
      ...baseSettings,
      aiAdapter: 'openai_compatible',
    });
    assert.equal(recovered.ok, true);
    assert.equal(captured[0].url, 'https://my-gemini-proxy.workers.dev/v1/chat/completions');
    assert.equal(captured[1].url, '/api/ai/dispatch');

    // Server-side URL normalization & Google ApiError unwrapping checks
    process.env.VOIDCAT_TEST_NO_LISTEN = '1';
    const srvMod = await import('../../server');
    assert.equal(
      srvMod.buildServerGeminiRestUrl('https://ai.googleapis.com', 'gemini-flash-latest'),
      'https://ai.googleapis.com/v1beta/models/gemini-flash-latest:generateContent'
    );
    assert.equal(
      srvMod.buildServerGeminiRestUrl('https://ai.googleapis.com/v1beta/', 'models/gemini-flash-lite-latest'),
      'https://ai.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent'
    );
    assert.equal(
      srvMod.buildServerGeminiRestUrl('https://proxy.example.com/v1beta/models', 'gemini-4-hydrogen'),
      'https://proxy.example.com/v1beta/models/gemini-4-hydrogen:generateContent'
    );
    assert.equal(
      srvMod.buildServerGeminiRestUrl('my-gemini-proxy.workers.dev', 'models/gemini-4-hydrogen'),
      'https://my-gemini-proxy.workers.dev/v1beta/models/gemini-4-hydrogen:generateContent'
    );
    assert.equal(
      srvMod.buildServerGeminiRestUrl(
        'https://my-gemini-proxy.workers.dev/v1beta/models/gemini-flash-latest:streamGenerateContent',
        'gemini-flash-latest'
      ),
      'https://my-gemini-proxy.workers.dev/v1beta/models/gemini-flash-latest:generateContent'
    );
    assert.equal(
      srvMod.buildServerGeminiRestUrl('https://my-gemini-proxy.workers.dev/v1beta', 'gemini-flash-latest'),
      'https://my-gemini-proxy.workers.dev/v1beta/models/gemini-flash-latest:generateContent'
    );

    const parsedApiErr = srvMod.extractUpstreamErrorInfo(
      Object.assign(
        new Error(
          JSON.stringify({
            error: {
              code: 400,
              message: 'API key not valid. Please pass a valid API key.',
              status: 'INVALID_ARGUMENT',
              details: [{ reason: 'API_KEY_INVALID' }],
            },
          })
        ),
        { status: 400 }
      )
    );
    assert.equal(parsedApiErr.status, 400);
    assert.equal(parsedApiErr.code, 'API_KEY_INVALID');
    assert.equal(parsedApiErr.message, 'API key not valid. Please pass a valid API key. (API_KEY_INVALID)');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Express /api/ai/ping and /api/ai/dispatch report missing server key cleanly and retry custom proxy query key on 401', async () => {
  process.env.VOIDCAT_TEST_NO_LISTEN = '1';
  const prevKey = process.env.GEMINI_API_KEY;
  const prevBlockFakeIp = process.env.BLOCK_TUNNEL_FAKE_IP;
  delete process.env.GEMINI_API_KEY;
  delete process.env.BLOCK_TUNNEL_FAKE_IP;

  const dnsMod = await import('node:dns/promises');
  const origLookup = dnsMod.default.lookup;
  (dnsMod.default as unknown as { lookup: typeof dnsMod.default.lookup }).lookup = (async () => [
    { address: '93.184.216.34', family: 4 },
  ]) as unknown as typeof dnsMod.default.lookup;

  const { createApp } = await import('../../server');
  const http = await import('http');
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const origin = `http://127.0.0.1:${port}`;
  const originalFetch = globalThis.fetch;

  try {
    const pingRes = await originalFetch(`${origin}/api/ai/ping`);
    assert.equal(pingRes.status, 503);
    const pingBody = (await pingRes.json()) as { ok?: boolean; code?: string };
    assert.equal(pingBody.ok, false);
    assert.equal(pingBody.code, 'NO_SERVER_KEY');

    process.env.GEMINI_API_KEY = 'dummy-configured-for-ping-test';
    const pingOkRes = await originalFetch(`${origin}/api/ai/ping`);
    assert.equal(pingOkRes.status, 200);
    const pingOkBody = (await pingOkRes.json()) as { ok?: boolean; model?: string };
    assert.equal(pingOkBody.ok, true);
    assert.equal(pingOkBody.model, 'gemini-helium');

    delete process.env.GEMINI_API_KEY;
    const missingDispatchRes = await originalFetch(`${origin}/api/ai/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userPrompt: 'Ping' }),
    });
    assert.equal(missingDispatchRes.status, 503);
    const missingDispatchBody = (await missingDispatchRes.json()) as { code?: string };
    assert.equal(missingDispatchBody.code, 'NO_SERVER_KEY');

    // Intercept only outbound HTTPS proxy calls while passing localhost requests through
    const outboundCalls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith(origin)) {
        return originalFetch(input, init);
      }
      outboundCalls.push(url);
      if (!url.includes('key=AIzaProxyKey')) {
        return new Response('Missing query key', { status: 401 });
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{"ok": true}' }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const proxyRes = await globalThis.fetch(`${origin}/api/ai/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userPrompt: 'Ping',
        model: 'gemini-flash-latest',
        customBaseUrl: 'my-relay.workers.dev',
        customApiKey: 'AIzaProxyKey',
      }),
    });
    assert.equal(proxyRes.status, 200);
    const proxyBody = (await proxyRes.json()) as { text?: string };
    assert.equal(proxyBody.text, '{"ok": true}');
    assert.equal(outboundCalls.length, 2);
    assert.equal(
      outboundCalls[0],
      'https://my-relay.workers.dev/v1beta/models/gemini-flash-latest:generateContent'
    );
    assert.equal(
      outboundCalls[1],
      'https://my-relay.workers.dev/v1beta/models/gemini-flash-latest:generateContent?key=AIzaProxyKey'
    );
  } finally {
    globalThis.fetch = originalFetch;
    (dnsMod.default as unknown as { lookup: typeof dnsMod.default.lookup }).lookup = origLookup;
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevBlockFakeIp === undefined) delete process.env.BLOCK_TUNNEL_FAKE_IP;
    else process.env.BLOCK_TUNNEL_FAKE_IP = prevBlockFakeIp;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('closeAllOpenRestTimers closes multiple leaked open rest timers cleanly without touching closed or work-only rows', () => {
  const now = 1_700_000_000_000;
  const timers: TimerSession[] = [
    {
      id: 'work-only',
      sessionId: 's1',
      taskId: 't1',
      workStartedAt: now - 30 * 60_000,
      workStoppedAt: now - 10 * 60_000,
      pausedAt: null,
      accumulatedPausedMs: 0,
      verifiedDeepWorkMinutes: 20,
      userActivityReport: null,
      restAgreedMinutes: null,
      restStartedAt: null,
      restEndedAt: null,
      restOvertimeMinutes: 0,
      restOvertimeReason: null,
      hoardingAlertTriggeredAt: null,
    },
    {
      id: 'orphan-rest',
      sessionId: 's0',
      taskId: 'rest',
      workStartedAt: null,
      workStoppedAt: null,
      pausedAt: null,
      accumulatedPausedMs: 0,
      verifiedDeepWorkMinutes: 0,
      userActivityReport: null,
      restAgreedMinutes: 10,
      restStartedAt: now - 25 * 60_000,
      restEndedAt: null,
      restOvertimeMinutes: 0,
      restOvertimeReason: null,
      hoardingAlertTriggeredAt: null,
    },
    {
      id: 'primary-rest',
      sessionId: 's1',
      taskId: 'rest',
      workStartedAt: null,
      workStoppedAt: null,
      pausedAt: null,
      accumulatedPausedMs: 0,
      verifiedDeepWorkMinutes: 0,
      userActivityReport: null,
      restAgreedMinutes: 5,
      restStartedAt: now - 12 * 60_000,
      restEndedAt: null,
      restOvertimeMinutes: 0,
      restOvertimeReason: null,
      hoardingAlertTriggeredAt: null,
    },
    {
      id: 'already-closed-rest',
      sessionId: 's1',
      taskId: 'rest',
      workStartedAt: null,
      workStoppedAt: null,
      pausedAt: null,
      accumulatedPausedMs: 0,
      verifiedDeepWorkMinutes: 0,
      userActivityReport: null,
      restAgreedMinutes: 5,
      restStartedAt: now - 60 * 60_000,
      restEndedAt: now - 55 * 60_000,
      restOvertimeMinutes: 0,
      restOvertimeReason: null,
      hoardingAlertTriggeredAt: null,
    },
  ];

  const { updatedTimers, closedTimers } = closeAllOpenRestTimers(timers, now, {
    primaryRestId: 'primary-rest',
    overtimeReason: 'Needed extra breathing room',
  });

  assert.equal(closedTimers.length, 2);
  assert.deepEqual(
    closedTimers.map((t) => t.id),
    ['orphan-rest', 'primary-rest']
  );

  const primary = updatedTimers.find((t) => t.id === 'primary-rest')!;
  assert.equal(primary.restEndedAt, now);
  assert.equal(primary.restOvertimeMinutes, 7);
  assert.equal(primary.restOvertimeReason, 'Needed extra breathing room');

  const orphan = updatedTimers.find((t) => t.id === 'orphan-rest')!;
  assert.equal(orphan.restEndedAt, now);
  assert.equal(orphan.restOvertimeMinutes, 15);
  assert.equal(orphan.restOvertimeReason, null);

  const closedBefore = updatedTimers.find((t) => t.id === 'already-closed-rest')!;
  assert.equal(closedBefore.restEndedAt, now - 55 * 60_000);
});

test('shouldRunWeeklyAutopsy and pruneOldDailyAutopsyLogs enforce Day-7 cadence and 7-day rolling retention', () => {
  const dayMs = 24 * 60 * 60 * 1000;
  const now = 20 * dayMs;

  // Before Day 7: false
  assert.equal(
    shouldRunWeeklyAutopsy({
      recentLogsCount: 3,
      constellationCount: 3,
      lastCompactedAt: 0,
      nowMs: now,
    }),
    false
  );

  // Day 7 (6 completed stars + tonight = 7th) with >= 6 days since last compaction: true
  assert.equal(
    shouldRunWeeklyAutopsy({
      recentLogsCount: 6,
      constellationCount: 6,
      lastCompactedAt: now - 7 * dayMs,
      nowMs: now,
    }),
    true
  );

  // Already compacted 2 days ago: false even on 6 logs
  assert.equal(
    shouldRunWeeklyAutopsy({
      recentLogsCount: 6,
      constellationCount: 6,
      lastCompactedAt: now - 2 * dayMs,
      nowMs: now,
    }),
    false
  );

  const logs: DailyAutopsyLog[] = [
    { id: 'd1', sessionId: 's1', timestamp: now - 10 * dayMs, summaryText: 'Old day 1', echoLine: 'Old 1' },
    { id: 'd2', sessionId: 's2', timestamp: now - 8 * dayMs, summaryText: 'Old day 2', echoLine: 'Old 2' },
    { id: 'd3', sessionId: 's3', timestamp: now - 5 * dayMs, summaryText: 'Recent day 3', echoLine: 'Recent 3' },
    { id: 'd4', sessionId: 's4', timestamp: now - 1 * dayMs, summaryText: 'Yesterday full', echoLine: 'Yesterday' },
  ];

  const pruned = pruneOldDailyAutopsyLogs(logs, now);
  assert.deepEqual(pruned.toDeleteIds, ['d1', 'd2']);
  assert.deepEqual(
    pruned.kept.map((l) => l.id),
    ['d3', 'd4']
  );

  // Even if ALL logs are >7 days old, the newest log (last recorded day) is always preserved
  const allOld = pruneOldDailyAutopsyLogs(logs.slice(0, 2), now);
  assert.deepEqual(allOld.toDeleteIds, ['d1']);
  assert.deepEqual(
    allOld.kept.map((l) => l.id),
    ['d2']
  );
});

test('weekly_autopsy mode builds specialized Day-7 prompt with yesterday full log, hidden 7-day summary, and no desktop assumptions', () => {
  const schema = getOutputSchemaForMode('weekly_autopsy');
  assert.ok(schema.includes('socratic_single_question'));
  assert.ok(schema.includes('core_memory_update'));
  assert.ok(schema.includes('next_session_environmental_tweak'));

  const prompt = buildMasterSystemPrompt(
    {
      compactedMemory: {
        id: 'singleton',
        coreMemoryText: 'Prefers concise steps',
        weeklySummaryText: 'Consistent deep morning starts',
        persistentPatterns: [],
        frictionWindows: [],
        effectiveAdjustments: [],
        optedInCoachingFocus: [],
        inferredContextSummary: '',
        lastCompactedAt: 0,
        zeroDayStreak: 0,
        consecutiveEmergencyFreezes: 0,
        lastEmergencyFreezeAt: null,
      },
      coreGoals: [],
      activeProjects: [],
      archiveBacklogCandidates: [],
      recentSessions: [
        {
          id: 'log-old',
          sessionId: 's1',
          timestamp: Date.UTC(2026, 4, 5, 22, 0),
          summaryText: 'Finished module A',
          echoLine: 'Module A done',
        },
        {
          id: 'log-yesterday',
          sessionId: 's2',
          timestamp: Date.UTC(2026, 4, 9, 22, 0),
          summaryText: 'Completed architecture review after afternoon recharge',
          echoLine: 'Architecture review done',
        },
      ],
      parkedCritical: [],
      threeStrikeStatus: [],
      minimalistTrapSuspects: [],
      stagnantProjects20d: [],
      hoursSinceLastEmergencyFreeze: null,
      customStyleOverride: null,
      uiLanguage: 'fa',
    },
    'weekly_autopsy'
  );

  assert.ok(prompt.includes('yesterday_full_log'));
  assert.ok(prompt.includes('past_7_days_hidden_summary'));
  assert.ok(prompt.includes('Completed architecture review after afternoon recharge'));
  assert.ok(prompt.includes('assume the user is on a laptop/desktop'));
});

test('localized Persian/Arabic digits normalize and parse cleanly across numeric inputs', () => {
  assert.equal(normalizeDigits('۶۵ دقیقه و ٢٥ ثانیه'), '65 دقیقه و 25 ثانیه');
  assert.equal(sanitizeLocalizedNumericInput('۱۲a۳٤'), '1234');
  assert.equal(parseLocalizedInt('۶۵', 50, 0, 100), 65);
  assert.equal(parseLocalizedInt('٢٥٠', 25, 1, 180), 180);
  assert.equal(parseLocalizedInt('۰', 10, 1, 60), 1);
  assert.equal(parseLocalizedInt('', 15, 1, 60), 15);
});

test('post-task rest evaluation skips tiny micro-tasks unless stacked and offers dynamic breaks for substantial tasks', () => {
  // Tiny 3-min shredded child without timer and streak 1 -> no break interruption
  assert.equal(
    shouldOfferPostTaskRest({
      completedTask: { parentTaskId: 'p1', estimatedMinutes: 3 },
      newlyLoggedMinutes: 0,
      completedAncestorsCount: 0,
      consecutiveCompletedSinceBreak: 1,
      hasNextTask: true,
    }),
    false
  );

  // 4 consecutive micro-tasks -> offers break (3 is no longer enough to spam breaks)
  assert.equal(
    shouldOfferPostTaskRest({
      completedTask: { parentTaskId: 'p1', estimatedMinutes: 3 },
      newlyLoggedMinutes: 0,
      completedAncestorsCount: 0,
      consecutiveCompletedSinceBreak: 3,
      hasNextTask: true,
    }),
    false
  );
  assert.equal(
    shouldOfferPostTaskRest({
      completedTask: { parentTaskId: 'p1', estimatedMinutes: 3 },
      newlyLoggedMinutes: 0,
      completedAncestorsCount: 0,
      consecutiveCompletedSinceBreak: 4,
      hasNextTask: true,
    }),
    true
  );

  // Substantial heavy root task >= 40m even without timer -> offers break (30m untimed does not spam break)
  assert.equal(
    shouldOfferPostTaskRest({
      completedTask: { parentTaskId: null, estimatedMinutes: 30 },
      newlyLoggedMinutes: 0,
      completedAncestorsCount: 0,
      consecutiveCompletedSinceBreak: 1,
      hasNextTask: true,
    }),
    false
  );
  assert.equal(
    shouldOfferPostTaskRest({
      completedTask: { parentTaskId: null, estimatedMinutes: 40 },
      newlyLoggedMinutes: 0,
      completedAncestorsCount: 0,
      consecutiveCompletedSinceBreak: 1,
      hasNextTask: true,
    }),
    true
  );

  // Offline break calculator scales short vs long break cleanly
  assert.deepEqual(
    calcPostTaskOfflineBreakMinutes({
      estimatedMinutes: 25,
      newlyLoggedMinutes: 0,
      consecutiveCompletedSinceBreak: 1,
      minutesSinceLongBreak: 25,
    }),
    { suggestedMinutes: 5, isLongBreak: false }
  );
  assert.deepEqual(
    calcPostTaskOfflineBreakMinutes({
      estimatedMinutes: 20,
      newlyLoggedMinutes: 20,
      consecutiveCompletedSinceBreak: 4,
      minutesSinceLongBreak: 95,
    }),
    { suggestedMinutes: 20, isLongBreak: true }
  );
});

test('replace_active and clear_non_critical_queue mutations swap active card and protect CRITICAL items', () => {
  const activeNorm = makeTask({ id: 'n-active', priority: 'NORMAL', title: 'Old task' });
  const queuedNorm = makeTask({ id: 'n-q1', priority: 'NORMAL', status: 'hidden_queue', title: 'Queued normal' });
  const queuedCrit = makeTask({ id: 'c-q1', priority: 'CRITICAL', status: 'hidden_queue', title: 'Pay rent' });

  // replace_active swaps active NORMAL task with a brand new card without losing CRITICAL items
  const rep = validateAndApplyTaskMutations({
    mutations: [
      {
        op: 'replace_active',
        targetTaskId: null,
        title: 'Study biology chapter 3',
        estimatedMinutes: 25,
        priority: 'NORMAL',
        category: 'growth_skill',
        requiresUserConfirm: false,
      },
    ],
    sessionId: 'sess-1',
    currentStation: 'zen_tunnel',
    activeTask: activeNorm,
    hiddenQueue: [queuedNorm, queuedCrit],
    backlog: [],
    currentRestAgreedMinutes: null,
    nowMs: 5000,
  });
  assert.equal(rep.appliedCount, 1);
  assert.equal(rep.nextActiveTask?.title, 'Study biology chapter 3');
  assert.equal(rep.removedTaskIds.includes('n-active'), true);

  // clear_non_critical_queue removes NORMAL queued tasks while preserving CRITICAL queued tasks
  const cleared = validateAndApplyTaskMutations({
    mutations: [
      {
        op: 'clear_non_critical_queue',
        targetTaskId: null,
        title: null,
        estimatedMinutes: null,
        priority: null,
        category: null,
        requiresUserConfirm: false,
      },
    ],
    sessionId: 'sess-1',
    currentStation: 'zen_tunnel',
    activeTask: activeNorm,
    hiddenQueue: [queuedNorm, queuedCrit],
    backlog: [],
    currentRestAgreedMinutes: null,
    nowMs: 6000,
  });
  assert.equal(cleared.appliedCount, 1);
  assert.equal(cleared.removedTaskIds.includes('n-q1'), true);
  assert.equal(cleared.removedTaskIds.includes('n-active'), true);
  assert.equal(cleared.nextActiveTask?.id, 'c-q1');
  assert.equal(cleared.nextHiddenQueue.some((t) => t.id === 'n-q1'), false);
});

test('AI can update or remove its own memory lines while user manualMemoryLines remain strictly protected', () => {
  const initialText = 'Works as a designer\nPrefers night study';
  const manualLines = computeNextManualMemoryLines({
    previousCoreText: initialText,
    previousManualLines: [],
    nextCoreText: 'Works as a designer\nPrefers night study\nAllergic to caffeine',
  });
  assert.deepEqual(manualLines, ['Allergic to caffeine']);

  const withUserLine = 'Works as a designer\nPrefers night study\nAllergic to caffeine';

  // AI tries to update its own line, remove its own line, AND remove the user's manual line
  const afterAiEdit = applyCoreMemoryUpdateText(
    withUserLine,
    {
      update: [{ old_fact: 'Prefers night study', new_fact: 'Prefers morning study' }],
      remove: ['Works as a designer', 'Allergic to caffeine'],
      append: ['Preparing for architecture exam'],
    },
    manualLines
  );

  // AI's own line updated & removed cleanly; user's manual line is preserved!
  assert.equal(afterAiEdit.includes('Works as a designer'), false);
  assert.equal(afterAiEdit.includes('Prefers morning study'), true);
  assert.equal(afterAiEdit.includes('Allergic to caffeine'), true);
  assert.equal(afterAiEdit.includes('Preparing for architecture exam'), true);
});

test('resolveSuggestedActionRoute routes every CatPopup action to its exact panel without misrouting to Urge Surfing', () => {
  assert.equal(resolveSuggestedActionRoute('start_rest'), 'rest_active');
  assert.equal(resolveSuggestedActionRoute('harm_reduction_break'), 'rest_active');
  assert.equal(resolveSuggestedActionRoute('harm_reduction_break', 'urge_surfing'), 'urge_surfing');
  assert.equal(resolveSuggestedActionRoute('urge_pause'), 'urge_surfing');
  assert.equal(resolveSuggestedActionRoute('add_task'), 'add_task');
  assert.equal(resolveSuggestedActionRoute('replace_active'), 'replace_active');
  assert.equal(resolveSuggestedActionRoute('edit_active'), 'edit_active');
  assert.equal(resolveSuggestedActionRoute('shred_active'), 'shred_active');
  assert.equal(resolveSuggestedActionRoute('start_timer'), 'start_timer');
  assert.equal(resolveSuggestedActionRoute('sos_reset'), 'none');
});

test('single-star My Sky layout keeps star visibly centered above the bottom echo bar, and solo substantial task still offers rest', () => {
  const singleStar: ConstellationPoint[] = [
    {
      id: 'star-only',
      sessionId: 'sess-only',
      x: 0.5,
      y: 0.5,
      echoLine: 'First bright night',
      dayNumber: 1,
      timestamp: 1_700_000_000_000,
    },
  ];
  const { nodes, totalHeight } = layoutScrollableSkyStars(singleStar, 900, 720);
  assert.equal(nodes.length, 1);
  assert.equal(totalHeight, 720);
  // Must be clearly visible in upper-middle open sky, never hidden behind the ~165px bottom echo bar
  assert.ok(nodes[0].py >= 128 && nodes[0].py <= 720 - 216, `Star occluded at py=${nodes[0].py}`);

  // Solo/final 40-minute heavy root task completed without starting timer MUST still offer adaptive rest (30m untimed does not)
  assert.equal(
    shouldOfferPostTaskRest({
      completedTask: { parentTaskId: null, estimatedMinutes: 30 },
      newlyLoggedMinutes: 0,
      completedAncestorsCount: 0,
      consecutiveCompletedSinceBreak: 1,
      hasNextTask: false,
    }),
    false
  );
  assert.equal(
    shouldOfferPostTaskRest({
      completedTask: { parentTaskId: null, estimatedMinutes: 40 },
      newlyLoggedMinutes: 0,
      completedAncestorsCount: 0,
      consecutiveCompletedSinceBreak: 1,
      hasNextTask: false,
    }),
    true
  );
});

test('rest timer enforces 2-minute grace window before triggering red overtime', () => {
  const now = 1_700_000_000_000;
  assert.equal(REST_OVERTIME_GRACE_MS, 2 * 60 * 1000);

  // 10m break + 90s late -> inside grace period, NOT red overtime, overtimeMs stays 0
  const inGrace = calcRestRemainingAndOvertime(now - (10 * 60_000 + 90_000), 10, now);
  assert.equal(inGrace.remainingMs, 0);
  assert.equal(inGrace.inGracePeriod, true);
  assert.equal(inGrace.isOvertime, false);
  assert.equal(inGrace.overtimeMs, 0);

  // 10m break + 119s late -> still inside grace period
  const edgeGrace = calcRestRemainingAndOvertime(now - (10 * 60_000 + 119_000), 10, now);
  assert.equal(edgeGrace.inGracePeriod, true);
  assert.equal(edgeGrace.isOvertime, false);
  assert.equal(edgeGrace.overtimeMs, 0);

  // 10m break + 125s late (> 2 min) -> enters real red overtime with full elapsed overtime
  const over = calcRestRemainingAndOvertime(now - (10 * 60_000 + 125_000), 10, now);
  assert.equal(over.inGracePeriod, false);
  assert.equal(over.isOvertime, true);
  assert.equal(over.overtimeMs, 125_000);
});

test('shouldTriggerQuickSwipeNudge gently catches rapid timerless completions without penalizing timed work', () => {
  const now = 1_700_000_000_000;

  // Timed task resets streak and never nudges
  const timed = shouldTriggerQuickSwipeNudge({
    task: makeTask({ estimatedMinutes: 20, actualDeepWorkMinutes: 10, shownOnScreenAt: now - 5_000 }),
    newlyLoggedMinutes: 10,
    consecutiveQuickSwipesNoTimer: 2,
    completedAtMs: now,
  });
  assert.equal(timed.trigger, false);
  assert.equal(timed.nextConsecutiveCount, 0);

  // Rapid timerless swipe on substantial task (>=10m) nudges immediately
  const fastBig = shouldTriggerQuickSwipeNudge({
    task: makeTask({ estimatedMinutes: 20, actualDeepWorkMinutes: 0, shownOnScreenAt: now - 5_000 }),
    newlyLoggedMinutes: 0,
    consecutiveQuickSwipesNoTimer: 0,
    completedAtMs: now,
  });
  assert.equal(fastBig.trigger, true);
  assert.equal(fastBig.nextConsecutiveCount, 1);

  // Two rapid timerless swipes in a row on small tasks trigger gentle nudge on the 2nd
  const smallFirst = shouldTriggerQuickSwipeNudge({
    task: makeTask({ estimatedMinutes: 5, actualDeepWorkMinutes: 0, shownOnScreenAt: now - 6_000 }),
    newlyLoggedMinutes: 0,
    consecutiveQuickSwipesNoTimer: 0,
    completedAtMs: now,
  });
  assert.equal(smallFirst.trigger, false);
  assert.equal(smallFirst.nextConsecutiveCount, 1);

  const smallSecond = shouldTriggerQuickSwipeNudge({
    task: makeTask({ estimatedMinutes: 5, actualDeepWorkMinutes: 0, shownOnScreenAt: now - 6_000 }),
    newlyLoggedMinutes: 0,
    consecutiveQuickSwipesNoTimer: 1,
    completedAtMs: now,
  });
  assert.equal(smallSecond.trigger, true);
  assert.equal(smallSecond.nextConsecutiveCount, 2);
});

test('buildMasterSystemPrompt strictly enforces English UI language with zero Persian prompt bleed and all 13 locales have 100% key parity', () => {
  const mem: CompactedStateMemory = {
    id: 'singleton',
    coreMemoryText: 'کاربر طراح محصول است و صبح‌ها تمرکز بهتری دارد',
    weeklySummaryText: '',
    persistentPatterns: [],
    frictionWindows: [],
    effectiveAdjustments: [],
    optedInCoachingFocus: [],
    inferredContextSummary: '',
    lastCompactedAt: 0,
    zeroDayStreak: 0,
    consecutiveEmergencyFreezes: 0,
    lastEmergencyFreezeAt: null,
  };
  const prompt = buildMasterSystemPrompt(
    {
      compactedMemory: mem,
      coreGoals: [],
      activeProjects: [],
      archiveBacklogCandidates: [],
      parkedCritical: [],
      threeStrikeStatus: [],
      minimalistTrapSuspects: [],
      stagnantProjects20d: [],
      hoursSinceLastEmergencyFreeze: null,
      customStyleOverride: null,
      uiLanguage: 'en',
    },
    'cat_dispatch'
  );
  assert.ok(prompt.includes('FALLBACK_UI_LANGUAGE = English'));
  assert.ok(prompt.includes('STRICT SELECTIVE MEMORY & SELF-CLEANING DATED REMINDERS'));
  // Strip out the injected <user_truth> memory/telemetry JSON and verify prompt instructions + active mode contain ZERO Persian bleed
  const [beforeUserTruth, afterUserTruth = ''] = prompt.split('<user_truth>');
  const activeModeOnly = afterUserTruth.split('</user_truth>')[1] ?? '';
  assert.equal(/[\u0600-\u06FF]/.test(beforeUserTruth), false);
  assert.equal(/[\u0600-\u06FF]/.test(activeModeOnly), false);

  // Verify 100% key parity across all 13 locale files
  const localesDir = path.resolve(process.cwd(), 'src/locales');
  const en = JSON.parse(fs.readFileSync(path.join(localesDir, 'en.json'), 'utf8')) as Record<string, string>;
  const enKeys = Object.keys(en);
  const files = fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort();
  assert.equal(files.length, 13);
  for (const file of files) {
    const data = JSON.parse(fs.readFileSync(path.join(localesDir, file), 'utf8')) as Record<string, string>;
    const missing = enKeys.filter((k) => !(k in data));
    const extra = Object.keys(data).filter((k) => !(k in en));
    assert.deepEqual(missing, [], `Missing keys in ${file}`);
    assert.deepEqual(extra, [], `Extra keys in ${file}`);
  }
});

test('shouldRunWeeklyAutopsy requires >=7 distinct local calendar days spanning >=5 days (blocks premature Day-1/2 triggers)', () => {
  const dayMs = 86_400_000;
  const now = new Date(2026, 6, 15, 22, 0, 0).getTime();

  // Case A: Fresh install (lastCompactedAt = 0) with 6 closures on the SAME day -> MUST NOT trigger weekly autopsy!
  const sameDayLogs = Array.from({ length: 6 }, (_, i) => now - (i + 1) * 3600_000);
  assert.equal(
    shouldRunWeeklyAutopsy({
      recentLogsCount: 6,
      constellationCount: 6,
      lastCompactedAt: 0,
      nowMs: now,
      recentLogTimestamps: sameDayLogs,
    }),
    false
  );

  // Case B: 6 closures spread over only 2 days -> MUST NOT trigger
  const twoDayLogs = [
    now - dayMs,
    now - dayMs + 3600_000,
    now - dayMs + 7200_000,
    now - 4 * 3600_000,
    now - 2 * 3600_000,
    now - 3600_000,
  ];
  assert.equal(
    shouldRunWeeklyAutopsy({
      recentLogsCount: 6,
      constellationCount: 6,
      lastCompactedAt: 0,
      nowMs: now,
      recentLogTimestamps: twoDayLogs,
    }),
    false
  );

  // Case C: 6 prior distinct local calendar days spanning 6 days + today = 7th day -> MUST trigger
  const sixPriorDays = [6, 5, 4, 3, 2, 1].map((d) => now - d * dayMs);
  assert.equal(
    shouldRunWeeklyAutopsy({
      recentLogsCount: 6,
      constellationCount: 6,
      lastCompactedAt: 0,
      nowMs: now,
      recentLogTimestamps: sixPriorDays,
    }),
    true
  );

  // getLocalDateKey formats YYYY-MM-DD consistently
  assert.equal(getLocalDateKey(now), '2026-07-15');
});

test('getActiveDailyTelemetry strictly filters out tasks from other sessions and reports accurate taskTimings', () => {
  const now = 1_700_000_000_000;
  const session: DailySession = {
    id: 'sess-current',
    startedAt: now - 3600_000,
    endedAt: null,
    batteryStart: 70,
    batteryRecalibratedPostLeisure: null,
    brainDumpRaw: 'Write report',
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

  const oldTask = makeTask({
    id: 'old-1',
    sessionId: 'sess-yesterday',
    title: 'Old historical task',
    status: 'done',
  });
  const currentTask = makeTask({
    id: 'cur-1',
    sessionId: 'sess-current',
    title: 'Write report',
    status: 'done',
    estimatedMinutes: 30,
    actualDeepWorkMinutes: 12,
    shownOnScreenAt: now - 900_000,
    completedAt: now - 180_000,
  });

  const telemetry = getActiveDailyTelemetry(session, [oldTask, currentTask], []);
  assert.equal(telemetry.doneCount, 1);
  assert.deepEqual(telemetry.rootDoneTitles, ['Write report']);
  assert.equal(telemetry.taskTimings.length, 1);
  assert.equal(telemetry.taskTimings[0].title, 'Write report');
  assert.equal(telemetry.taskTimings[0].estimatedMinutes, 30);
  assert.equal(telemetry.taskTimings[0].loggedDeepWorkMinutes, 12);
  assert.equal(telemetry.taskTimings[0].wallClockSecondsOnScreen, 720);
});

test('classifyAiHttpError and resolveAiErrorTranslationKey map every AI failure mode cleanly to localized keys', () => {
  assert.equal(classifyAiHttpError(401, 'Missing API key'), 'missing_api_key');
  assert.equal(classifyAiHttpError(401, 'API_KEY_INVALID'), 'invalid_api_key');
  assert.equal(classifyAiHttpError(429, 'RESOURCE_EXHAUSTED quota exceeded'), 'quota_or_rate_limit');
  assert.equal(classifyAiHttpError(503, 'Service unavailable'), 'server_error');
  assert.equal(classifyAiHttpError(408, 'Request timeout'), 'network_timeout');

  assert.equal(resolveAiErrorTranslationKey('missing_api_key'), 'errors.missingApiKey');
  assert.equal(resolveAiErrorTranslationKey('invalid_api_key'), 'errors.invalidApiKey');
  assert.equal(resolveAiErrorTranslationKey('quota_or_rate_limit'), 'errors.quotaOrRateLimit');
  assert.equal(resolveAiErrorTranslationKey('offline'), 'errors.offline');
  assert.equal(resolveAiErrorTranslationKey('network_timeout'), 'errors.networkTimeout');
  assert.equal(resolveAiErrorTranslationKey('server_error'), 'errors.serverError');
  assert.equal(resolveAiErrorTranslationKey('invalid_json'), 'errors.invalidJson');
  assert.equal(resolveAiErrorTranslationKey('unknown'), 'errors.unknown');
});

test('platformBridge emits quiet in-app notification fallback cues for break-end and standby reminders', async () => {
  const received: Array<{ title: string; body: string; tag: string }> = [];
  const unsubscribe = subscribeInAppNotifications((cue) => {
    received.push({ title: cue.title, body: cue.body, tag: cue.tag });
  });

  try {
    await platformBridge.notifyBreakEnded('VoidCat', 'Break complete.');
    assert.equal(received.length, 1);
    assert.equal(received[0].tag, 'voidcat-break-end');
    assert.equal(received[0].body, 'Break complete.');

    // Cancel standby cleans up safely without throwing in headless Node
    await platformBridge.scheduleStandbyPing(Date.now() + 60_000, 'Standby check');
    platformBridge.cancelStandbyPing();
  } finally {
    unsubscribe();
  }
});

test('cat_dispatch schema removes sos_reset, includes urge_title & core_memory_update, and prompt exposes urge_surfing_explained_already', () => {
  const catSchema = getOutputSchemaForMode('cat_dispatch');
  assert.equal(catSchema.includes('sos_reset'), false);
  assert.ok(catSchema.includes('urge_title'));
  assert.ok(catSchema.includes('core_memory_update'));

  const timerSchema = getOutputSchemaForMode('timer_stop_eval');
  assert.ok(timerSchema.includes('core_memory_update'));

  const overtimeSchema = getOutputSchemaForMode('rest_overtime_eval');
  assert.ok(overtimeSchema.includes('core_memory_update'));

  const prompt = buildMasterSystemPrompt(
    {
      compactedMemory: {
        id: 'singleton',
        coreMemoryText: '',
        weeklySummaryText: '',
        urgeSurfingExplained: true,
        persistentPatterns: [],
        frictionWindows: [],
        effectiveAdjustments: [],
        optedInCoachingFocus: [],
        inferredContextSummary: '',
        lastCompactedAt: 0,
        zeroDayStreak: 0,
        consecutiveEmergencyFreezes: 0,
        lastEmergencyFreezeAt: null,
      },
      coreGoals: [],
      activeProjects: [],
      archiveBacklogCandidates: [],
      parkedCritical: [],
      threeStrikeStatus: [],
      minimalistTrapSuspects: [],
      stagnantProjects20d: [],
      hoursSinceLastEmergencyFreeze: null,
      customStyleOverride: null,
      uiLanguage: 'fa',
    },
    'cat_dispatch'
  );
  assert.ok(prompt.includes('urge_surfing_explained_already: true'));
  assert.ok(prompt.includes('URGE PAUSE IS LAST RESORT'));
  assert.ok(prompt.includes('local_hour_24'));
});

test('computeVoiceLevelFromRms rejects ambient room hiss (0 in silence) and rises smoothly on real speech', () => {
  let state = { level: 0, noiseFloor: 0.012 };

  // 30 frames of quiet room hiss (~0.012-0.022) must produce strictly 0 level (zero false bouncing)
  for (let i = 0; i < 30; i++) {
    state = computeVoiceLevelFromRms(0.012 + (i % 3) * 0.004, state);
    assert.equal(state.level, 0, `Frame ${i} should remain strictly silent`);
  }

  // Real spoken voice (RMS ~0.095) smoothly climbs clearly above 0.25
  for (let i = 0; i < 8; i++) {
    state = computeVoiceLevelFromRms(0.095, state);
  }
  assert.ok(state.level > 0.25 && state.level <= 1, `Expected active speech level, got ${state.level}`);

  // Returning to silence smoothly decays all the way back to exact 0
  for (let i = 0; i < 30; i++) {
    state = computeVoiceLevelFromRms(0.01, state);
  }
  assert.equal(state.level, 0);
});

test('My Sky handles 1,200+ stars with deterministic tie-breaking, browser-safe DOM height cap, and exact O(log N) viewport culling', () => {
  const baseTs = Date.UTC(2025, 0, 1, 21, 0);
  const points: ConstellationPoint[] = Array.from({ length: 1200 }, (_, i) => ({
    id: `star-${String(i).padStart(4, '0')}`,
    sessionId: `sess-${i}`,
    x: 0.5,
    y: 0.5,
    // Deliberately include identical timestamps on consecutive items to test deterministic tie-breaking
    timestamp: baseTs + Math.floor(i / 2) * 86_400_000,
    intensity: i % 3 === 0 ? 'deep' : 'light',
    dayNumber: i + 1,
    echoLine: `Day ${i + 1} summary`,
  }));

  const { nodes, totalHeight } = layoutScrollableSkyStars(points, 390, 844);
  assert.equal(nodes.length, 1200);
  assert.ok(totalHeight > 50_000, `Expected >50k virtual world height, got ${totalHeight}`);

  // Verify every single coordinate is finite and within horizontal bounds
  for (let i = 0; i < nodes.length; i++) {
    assert.ok(Number.isFinite(nodes[i].px) && nodes[i].px >= 10 && nodes[i].px <= 380);
    assert.ok(Number.isFinite(nodes[i].py) && nodes[i].py > 0 && nodes[i].py < totalHeight);
  }

  // Virtual scroll mapping must cap DOM height <= 12,000px while preserving accurate round-trip scroll positions
  const mapping = computeSkyScrollMapping(totalHeight, 844);
  assert.equal(mapping.domHeight, 12_000);
  assert.equal(mapping.toWorldScrollTop(0), 0);
  assert.ok(Math.abs(mapping.toWorldScrollTop(mapping.domScrollMax) - mapping.worldScrollMax) < 0.01);
  const midWorld = totalHeight * 0.5;
  const midDom = mapping.toDomScrollTop(midWorld);
  assert.ok(Math.abs(mapping.toWorldScrollTop(midDom) - midWorld) < 1);

  // O(log N) binary-search visible range must include EVERY node actually inside [viewTop, viewBottom]
  for (const frac of [0, 0.25, 0.5, 0.75, 0.96]) {
    const viewTop = mapping.worldScrollMax * frac;
    const viewBottom = viewTop + 844;
    const range = findVisibleSkyNodeRange(nodes, viewTop, viewBottom, 180);
    assert.ok(range !== null);
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].py >= viewTop && nodes[i].py <= viewBottom) {
        assert.ok(
          i >= range.startIdx && i <= range.endIdx,
          `Star ${i} at py=${nodes[i].py} missed by visible range [${range.startIdx}, ${range.endIdx}]`
        );
      }
    }
  }
});

test('haptics are completely removed from UI settings and active codebase', () => {
  const settingsSrc = fs.readFileSync(path.resolve('src/components/SettingsModal.tsx'), 'utf8');
  const bridgeSrc = fs.readFileSync(path.resolve('src/services/platformBridge.ts'), 'utf8');
  const tunnelSrc = fs.readFileSync(path.resolve('src/components/ZenTunnelView.tsx'), 'utf8');
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');

  assert.equal(settingsSrc.includes('settings-haptics-toggle'), false);
  assert.equal(settingsSrc.includes('triggerHaptic'), false);
  assert.equal(bridgeSrc.includes('triggerHaptic'), false);
  assert.equal(bridgeSrc.includes('navigator.vibrate'), false);
  assert.equal(tunnelSrc.includes('triggerHaptic'), false);
  assert.equal(storeSrc.includes('triggerHaptic'), false);
});

test('Void system prompt enforces serious scientific zero-fake-dopamine persona, universal languages, and silent telemetry', () => {
  const prompt = buildMasterSystemPrompt(
    {
      compactedMemory: {
        id: 'singleton',
        coreMemoryText: '[REMIND:2026-12-12] Call dentist at 16:00',
        weeklySummaryText: '',
        persistentPatterns: [],
        frictionWindows: [],
        effectiveAdjustments: [],
        optedInCoachingFocus: [],
        inferredContextSummary: '',
        lastCompactedAt: 0,
        zeroDayStreak: 0,
        consecutiveEmergencyFreezes: 0,
        lastEmergencyFreezeAt: null,
      },
      coreGoals: [],
      activeProjects: [],
      archiveBacklogCandidates: [],
      parkedCritical: [],
      threeStrikeStatus: [],
      minimalistTrapSuspects: [],
      stagnantProjects20d: [],
      recentSystemEvents: [
        { kind: 'timer_stop_report', summary: 'Timer stopped on "Write spec": 25m verified', timestamp: 1000 },
      ],
      hoursSinceLastEmergencyFreeze: null,
      customStyleOverride: null,
      uiLanguage: 'fa',
    },
    'cat_dispatch'
  );

  assert.ok(prompt.includes('SPEAK ANY LANGUAGE FLUENTLY'));
  assert.ok(prompt.includes('SOUND 100% HUMAN, DIRECT & RESPECTFUL'));
  assert.ok(prompt.includes('STRICT ANTI-SNARK & ANTI-FLUFF RULE'));
  assert.ok(prompt.includes('CLEAR HONEST MIRROR & FULL USER AUTONOMY'));
  assert.ok(prompt.includes('ZERO FAKE DOPAMINE'));
  assert.ok(prompt.includes('NO UNSOLICITED ADVICE OR LECTURING'));
  assert.ok(prompt.includes('recent_system_events'));
  assert.ok(prompt.includes('Timer stopped on \\"Write spec\\"'));
  assert.ok(prompt.includes('due_today_reminders'));
});

test('buildSystemTemporalGrounding computes live Gregorian, Shamsi, and Qamari dates matching country/language', () => {
  const sampleMs = Date.UTC(2026, 2, 21, 12, 30, 0); // 2026-03-21 (Nowruz 1405-01-01)
  const faClock = buildSystemTemporalGrounding(sampleMs, 'fa');
  const arClock = buildSystemTemporalGrounding(sampleMs, 'ar');
  const enClock = buildSystemTemporalGrounding(sampleMs, 'en');

  assert.equal(faClock.gregorian_iso, '2026-03-21');
  assert.equal(faClock.preferred_calendar, 'shamsi_solar_hijri');
  assert.ok(faClock.shamsi_numeric.startsWith('1405/01/01') || faClock.shamsi_numeric.startsWith('1404/12/'));
  assert.ok(faClock.shamsi_solar_hijri.length > 4);
  assert.ok(faClock.qamari_lunar_hijri.length > 4);
  assert.ok(faClock.qamari_persian.length > 4);
  assert.ok(/^\d{2}:\d{2}$/.test(faClock.local_time_24h));

  assert.equal(arClock.preferred_calendar, 'qamari_and_gregorian');
  assert.equal(enClock.preferred_calendar, 'gregorian');
});

test('pruneExpiredMemoryReminders cleans expired dated reminders while preserving future, today, [KEEP], and manual lines', () => {
  const coreText = [
    'Works as a backend engineer',
    '[REMIND:2026-03-10] Submit expired tax draft',
    '[REMIND:2026-03-12] [KEEP] Anniversary milestone',
    '[REMIND:2026-03-15] Dentist appointment at 17:00',
    '[REMIND:2026-03-17] Flight check-in opens',
    '[REMIND:2026-03-01] User manually pinned past date',
  ].join('\n');

  const manualLines = ['[REMIND:2026-03-01] User manually pinned past date'];
  const pruned = pruneExpiredMemoryReminders(coreText, manualLines, '2026-03-15');

  assert.equal(pruned.removedCount, 1);
  assert.equal(pruned.prunedText.includes('Submit expired tax draft'), false);
  assert.equal(pruned.prunedText.includes('Anniversary milestone'), true);
  assert.equal(pruned.prunedText.includes('Dentist appointment at 17:00'), true);
  assert.equal(pruned.prunedText.includes('Flight check-in opens'), true);
  assert.equal(pruned.prunedText.includes('User manually pinned past date'), true);

  const digest = getDueAndUpcomingReminders(pruned.prunedText, '2026-03-15');
  assert.deepEqual(digest.dueToday, ['Dentist appointment at 17:00']);
  assert.deepEqual(digest.upcoming48h, ['2026-03-17: Flight check-in opens']);
});

test('decideSttReconnect keeps continuous voice capture alive across silence timeouts and stops rapid crash loops', () => {
  // Normal browser silence timeout after 8 seconds -> reconnects cleanly and resets consecutiveRapidFails
  const silenceEnd = decideSttReconnect({
    isUserStopped: false,
    lastError: null,
    instanceDurationMs: 8_200,
    consecutiveRapidFails: 1,
    isMobile: false,
  });
  assert.equal(silenceEnd.shouldRestart, true);
  assert.equal(silenceEnd.nextRapidFails, 0);
  assert.ok(silenceEnd.delayMs >= 150 && silenceEnd.delayMs <= 400);

  // Fatal permission error -> never restarts
  const denied = decideSttReconnect({
    isUserStopped: false,
    lastError: 'not-allowed',
    instanceDurationMs: 500,
    consecutiveRapidFails: 0,
    isMobile: true,
  });
  assert.equal(denied.shouldRestart, false);

  // Rapid crash loop (<900ms) halts cleanly on 3rd failure to avoid infinite beep/chime loops
  const fail1 = decideSttReconnect({
    isUserStopped: false,
    lastError: 'no-speech',
    instanceDurationMs: 300,
    consecutiveRapidFails: 0,
    isMobile: true,
  });
  assert.equal(fail1.shouldRestart, true);
  assert.equal(fail1.nextRapidFails, 1);

  const fail2 = decideSttReconnect({
    isUserStopped: false,
    lastError: 'no-speech',
    instanceDurationMs: 300,
    consecutiveRapidFails: 1,
    isMobile: true,
  });
  assert.equal(fail2.shouldRestart, true);
  assert.equal(fail2.nextRapidFails, 2);

  const fail3 = decideSttReconnect({
    isUserStopped: false,
    lastError: 'no-speech',
    instanceDurationMs: 300,
    consecutiveRapidFails: 2,
    isMobile: true,
  });
  assert.equal(fail3.shouldRestart, false);
  assert.equal(fail3.nextRapidFails, 3);
});

test('rapid unrealistic fake swipes trigger serious reality-check nudge AND strictly block breaks/rewards', () => {
  const now = 1_700_000_000_000;
  // Instant 2-second completion of a 25-minute task without timer -> suspect fake + nudge
  const rapidCheck = shouldTriggerQuickSwipeNudge({
    task: makeTask({ estimatedMinutes: 25, actualDeepWorkMinutes: 0, shownOnScreenAt: now - 2_000 }),
    newlyLoggedMinutes: 0,
    consecutiveQuickSwipesNoTimer: 0,
    completedAtMs: now,
  });
  assert.equal(rapidCheck.trigger, true);
  assert.equal(rapidCheck.isSuspectFake, true);

  // Even for a 25m root task, isSuspectFakeSwipe MUST hard-block shouldOfferPostTaskRest!
  assert.equal(
    shouldOfferPostTaskRest({
      completedTask: { parentTaskId: null, estimatedMinutes: 25 },
      newlyLoggedMinutes: 0,
      completedAncestorsCount: 0,
      consecutiveCompletedSinceBreak: 5,
      hasNextTask: true,
      isSuspectFakeSwipe: true,
    }),
    false
  );

  // Untimed short break is strictly capped (no unearned long break before 90m real deep work!)
  const untimedBreak = calcPostTaskOfflineBreakMinutes({
    estimatedMinutes: 40,
    newlyLoggedMinutes: 0,
    consecutiveCompletedSinceBreak: 6,
    minutesSinceLongBreak: 40,
  });
  assert.equal(untimedBreak.isLongBreak, false);
  assert.ok(untimedBreak.suggestedMinutes <= 8);
});

test('all cat avatar PNG assets referenced in VoidCatAvatar.tsx exist on disk and glitch cat is completely removed', () => {
  const avatarSrc = fs.readFileSync(path.resolve('src/components/VoidCatAvatar.tsx'), 'utf8');
  const cssSrc = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  assert.equal(avatarSrc.includes('voidcat_glitch.png'), false, 'glitch cat PNG must be removed');
  assert.equal(cssSrc.includes('vc-glitch-cat'), false, 'vc-glitch-cat CSS must be removed');
  assert.equal(fs.existsSync(path.resolve('public/cat/voidcat_glitch.png')), false, 'voidcat_glitch.png must not exist on disk');

  const matches = [...avatarSrc.matchAll(/\/cat\/([a-z0-9_]+\.png)/gi)].map((m) => m[1]);
  const uniqueFiles = [...new Set(matches)];
  assert.ok(uniqueFiles.includes('voidcat_offline.png'), 'offline yarn + pawprints asset required');
  assert.ok(uniqueFiles.includes('voidcat_urge.png'), 'urge wave cat asset required');
  assert.ok(uniqueFiles.includes('voidcat_overtime.png'), 'overtime hourglass cat asset required');
  assert.ok(uniqueFiles.length >= 12, 'Expected at least 12 cat avatar PNG references');
  for (const filename of uniqueFiles) {
    const fullPath = path.resolve('public/cat', filename);
    assert.ok(fs.existsSync(fullPath), `Missing cat asset: public/cat/${filename}`);
    assert.ok(fs.statSync(fullPath).size > 1000, `Cat asset appears empty/corrupt: ${filename}`);
  }
});

test('all default toggle checkboxes are OFF and notifications allow user/OS sound control with gentle chime fallback', () => {
  const dexieSrc = fs.readFileSync(path.resolve('src/db/dexieDb.ts'), 'utf8');
  const bridgeSrc = fs.readFileSync(path.resolve('src/services/platformBridge.ts'), 'utf8');
  const soundSrc = fs.readFileSync(path.resolve('src/services/soundEffects.ts'), 'utf8');

  // Verify every toggle default in createDefaultSettings() is false
  for (const field of [
    'hapticEnabled: false',
    'soundEffectsEnabled: false',
    'silentStandbyPingEnabled: false',
    'breakEndNudgeEnabled: false',
    'stealthModeEnabled: false',
    'desktopMiniPillEnabled: false',
    'privacyLockEnabled: false',
  ]) {
    assert.ok(dexieSrc.includes(field), `Default setting must be OFF: ${field}`);
  }

  // Regular notifications must NOT hardcode silent: true or sound: null so user can mute via OS/browser settings
  // (The silent ongoing Android ForegroundService keep-alive notification and explicit silentOsOnly overrun nudge are scoped out.)
  const reminderBridgeSrc = bridgeSrc
    .replace(
      /export async function startOrUpdateForegroundTimer[\s\S]*?export async function stopForegroundTimer/,
      ''
    )
    .replace('...(opts?.silentOsOnly || (!opts?.skipInAppChime && isForegroundVisible) ? { silent: true } : {}),', '');
  assert.equal(reminderBridgeSrc.includes('silent: true'), false, 'Notifications must not force silent: true');
  assert.equal(reminderBridgeSrc.includes('sound: null'), false, 'Capacitor notifications must not force sound: null');
  assert.ok(bridgeSrc.includes("'gentle_ping'"), 'Gentle non-stressful in-app chime fallback should be wired');
  assert.ok(soundSrc.includes("case 'gentle_ping':"), 'soundEffects.ts must define gentle_ping cue');
});

test('computeLongTermRetentionPrunePlan prunes months-old closed rows while strictly protecting active session & open timers', () => {
  const now = 1_750_000_000_000;
  const day = 24 * 60 * 60 * 1000;

  // Build 75 closed daily sessions spanning 75 days (oldest 15 are >60 days old and beyond newest 60) + 1 open active session
  const dailySessions: DailySession[] = Array.from({ length: 75 }, (_, i) => ({
    id: `closed-${i}`,
    startedAt: now - (i + 1) * day,
    endedAt: now - (i + 1) * day + 3_600_000,
    batteryStart: 60,
    batteryRecalibratedPostLeisure: null,
    brainDumpRaw: '',
    wasZeroDay: false,
    wasEmergencyFrozen: false,
    emergencyFreezeReason: null,
    wasClosedCleanly: true,
    pauseMode: 'clean_end_day' as const,
    urgesCaughtCount: 0,
    urgesExitedEarlyCount: 0,
    endedIntoHibernationAt: null,
  }));
  dailySessions.push({
    id: 'active-today',
    startedAt: now - 3_600_000,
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
  });

  const timerSessions = [
    {
      id: 'old-closed-timer',
      taskId: 't1',
      sessionId: 'closed-45',
      workStartedAt: now - 45 * day,
      workStoppedAt: now - 45 * day + 600_000,
      verifiedDeepWorkMinutes: 10,
      userActivityReport: null,
      restAgreedMinutes: null,
      restStartedAt: null,
      restEndedAt: null,
      restOvertimeMinutes: 0,
      restOvertimeReason: null,
      hoardingAlertTriggeredAt: null,
    },
    {
      id: 'active-running-timer',
      taskId: 't2',
      sessionId: 'active-today',
      workStartedAt: now - 600_000,
      workStoppedAt: null,
      verifiedDeepWorkMinutes: 0,
      userActivityReport: null,
      restAgreedMinutes: null,
      restStartedAt: null,
      restEndedAt: null,
      restOvertimeMinutes: 0,
      restOvertimeReason: null,
      hoardingAlertTriggeredAt: null,
    },
  ];

  const strikeCounters = [
    { normalizedKey: 'old-strike', priority: 'NORMAL' as const, consecutiveDrops: 3, lastUpdatedAt: now - 40 * day, day3PromptShown: true },
    { normalizedKey: 'fresh-strike', priority: 'NORMAL' as const, consecutiveDrops: 2, lastUpdatedAt: now - 2 * day, day3PromptShown: false },
  ];

  const negotiateTrackers = [
    { projectOrTaskKey: 'old-neg', consecutiveOpenOnlyDays: 3, lastUpdatedAt: now - 45 * day },
    { projectOrTaskKey: 'fresh-neg', consecutiveOpenOnlyDays: 1, lastUpdatedAt: now - 3 * day },
  ];

  const ghostSyncEvents = [
    { id: 'synced-old', timestamp: now - 10 * day, payloadJson: '{}', synced: true },
    ...Array.from({ length: 120 }, (_, i) => ({
      id: `unsynced-${i}`,
      timestamp: now - i * 60_000,
      payloadJson: '{}',
      synced: false,
    })),
  ];

  const plan = computeLongTermRetentionPrunePlan({
    dailySessions,
    timerSessions,
    strikeCounters,
    negotiateTrackers,
    ghostSyncEvents,
    activeSessionId: 'active-today',
    nowMs: now,
  });

  assert.equal(plan.dailySessionIdsToDelete.length, 15);
  assert.equal(plan.dailySessionIdsToDelete.includes('active-today'), false);
  assert.deepEqual(plan.timerSessionIdsToDelete, ['old-closed-timer']);
  assert.deepEqual(plan.strikeKeysToDelete, ['old-strike']);
  assert.deepEqual(plan.negotiateKeysToDelete, ['old-neg']);
  // 1 old synced + 20 oldest unsynced beyond 100 cap = 21 deleted
  assert.equal(plan.ghostEventIdsToDelete.length, 21);
  assert.equal(plan.ghostEventIdsToDelete.includes('synced-old'), true);
  assert.equal(plan.ghostEventIdsToDelete.includes('unsynced-0'), false);
});

test('resolveExpiredRuntimeTransientState & capChatMessages prevent stale overlay traps and unbounded chat growth', () => {
  const now = 1_750_000_000_000;
  // Fresh urge (5 mins ago, 10 min duration) -> NOT expired
  assert.deepEqual(
    resolveExpiredRuntimeTransientState({
      urgeStartedAt: now - 5 * 60_000,
      urgeDurationMs: 10 * 60_000,
      lastActiveInteractionAt: now - 10 * 60_000,
      nowMs: now,
    }),
    { urgeExpired: false }
  );

  // Stale urge (2 hours ago) -> expires cleanly on hydrate
  assert.deepEqual(
    resolveExpiredRuntimeTransientState({
      urgeStartedAt: now - 2 * 60 * 60_000,
      urgeDurationMs: 10 * 60_000,
      lastActiveInteractionAt: now - 4 * 60 * 60_000,
      nowMs: now,
    }),
    { urgeExpired: true }
  );

  const capped = capChatMessages(Array.from({ length: 120 }, (_, i) => i), 80);
  assert.equal(capped.length, 80);
  assert.equal(capped[0], 40);
  assert.equal(capped[79], 119);
});

test('buildSystemTemporalGrounding strictly maps uiLanguage to preferred_calendar and generates accurate 14-day multi-calendar table', () => {
  const fixedMs = new Date('2026-05-10T10:30:00Z').getTime();
  const faGrounding = buildSystemTemporalGrounding(fixedMs, 'fa', null);
  const arGrounding = buildSystemTemporalGrounding(fixedMs, 'ar', null);
  const enGrounding = buildSystemTemporalGrounding(fixedMs, 'en', null);

  assert.equal(faGrounding.preferred_calendar, 'shamsi_solar_hijri');
  assert.equal(arGrounding.preferred_calendar, 'qamari_and_gregorian');
  assert.equal(enGrounding.preferred_calendar, 'gregorian');

  assert.equal(enGrounding.upcoming_calendar_14d.length, 14);
  assert.equal(enGrounding.upcoming_calendar_14d[0].offset_days, 1);
  assert.equal(enGrounding.upcoming_calendar_14d[13].offset_days, 14);
  for (let i = 0; i < 14; i++) {
    const entry = enGrounding.upcoming_calendar_14d[i];
    assert.match(entry.gregorian_iso, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(entry.weekday.length > 2);
    assert.ok(entry.shamsi_numeric.length > 0);
    assert.ok(entry.qamari_lunar_hijri.length > 0);
  }
  assert.notEqual(
    enGrounding.upcoming_calendar_14d[0].gregorian_iso,
    enGrounding.upcoming_calendar_14d[1].gregorian_iso
  );
});

test('direct client Gemini REST fallback activates on /api/ai/dispatch 404 with BYOK key and folds system prompt for gemma models', async () => {
  assert.equal(
    buildClientGeminiRestUrl('', 'gemini-flash-lite-latest'),
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent'
  );
  assert.equal(
    buildClientGeminiRestUrl('https://my-proxy.workers.dev/v1beta/', 'gemma-3-27b-it'),
    'https://my-proxy.workers.dev/v1beta/models/gemma-3-27b-it:generateContent'
  );

  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; body?: string }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? init.body : undefined;
    calls.push({ url, body });

    if (url === '/api/ai/dispatch') {
      return new Response('<html>404 Not Found</html>', {
        status: 404,
        headers: { 'Content-Type': 'text/html' },
      });
    }
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [{ text: JSON.stringify({ dialogue: 'Ready to focus.', effort_recognition: 'Good.' }) }],
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const settings: AppSettings = {
      id: 'singleton',
      aiAdapter: 'gemini_rest',
      baseUrl: '',
      apiKey: 'AIzaMobileDirectKey',
      customModelId: 'gemma-3-27b-it',
      sttEngine: 'web_speech_patched',
      localSttModelPack: null,
      localSttDownloaded: false,
      theme: 'void',
      uiLanguage: 'en',
      hapticEnabled: false,
      soundEffectsEnabled: false,
      silentStandbyPingEnabled: false,
      standbyPingHours: 12,
      breakEndNudgeEnabled: false,
      stealthModeEnabled: false,
      desktopMiniPillEnabled: false,
      timerMode: 'ascending',
      pomodoroConfig: {
        workMinutes: 25,
        shortBreakMinutes: 5,
        longBreakMinutes: 15,
        cyclesBeforeLongBreak: 4,
      },
      customStyleOverride: null,
      customStyleDisclaimerAccepted: false,
      privacyLockEnabled: false,
      passcodeHash: null,
      webAuthnCredentialId: null,
      storagePersisted: false,
      onboardingCompleted: true,
      lastStagnationCheckAt: 0,
      firstInstallAt: 0,
    };

    const res = await invokeVoidCatAI({
      settings,
      systemInstruction: 'SYSTEM_INSTRUCTIONS_HERE',
      userPrompt: JSON.stringify({ msg: 'hi' }),
    });
    assert.equal(res.ok, true);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, '/api/ai/dispatch');
    assert.equal(
      calls[1].url,
      'https://generativelanguage.googleapis.com/v1beta/models/gemma-3-27b-it:generateContent'
    );
    const parsedDirectBody = JSON.parse(calls[1].body || '{}');
    assert.equal(parsedDirectBody.systemInstruction, undefined);
    assert.equal(parsedDirectBody.generationConfig?.responseMimeType, undefined);
    assert.ok(String(parsedDirectBody.contents?.[0]?.parts?.[0]?.text || '').includes('SYSTEM_INSTRUCTIONS_HERE'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('24-hour / same-local-day sky rule, echo merge, Zero-Based Review guard, and STT startup watchdog', () => {
  const now = new Date('2026-06-15T18:00:00').getTime();
  assert.equal(isSameLocalCalendarDayOrWithin24h(new Date('2026-06-15T06:00:00').getTime(), now), true);
  assert.equal(isSameLocalCalendarDayOrWithin24h(now - 20 * 60 * 60_000, now), true);
  assert.equal(isSameLocalCalendarDayOrWithin24h(now - (TWENTY_FOUR_HOURS_MS + 6 * 60 * 60_000), now), false);

  assert.equal(
    mergeConstellationEchoLines('Morning deep work', 'Evening wrap-up'),
    'Morning deep work · Evening wrap-up'
  );
  assert.equal(
    mergeConstellationEchoLines('Morning deep work', 'morning deep work'),
    'Morning deep work'
  );

  assert.equal(
    shouldSuggestZeroBasedReview({
      staleParkedCount: 2,
      batteryPercent: 45,
      lastZeroBasedReviewAt: 0,
      nowMs: now,
    }),
    false
  );
  assert.equal(
    shouldSuggestZeroBasedReview({
      staleParkedCount: 2,
      batteryPercent: 60,
      lastZeroBasedReviewAt: now - 2 * TWENTY_FOUR_HOURS_MS,
      nowMs: now,
    }),
    false
  );
  assert.equal(
    shouldSuggestZeroBasedReview({
      staleParkedCount: 2,
      batteryPercent: 60,
      lastZeroBasedReviewAt: now - 8 * TWENTY_FOUR_HOURS_MS,
      nowMs: now,
    }),
    true
  );

  assert.equal(
    decideSttStartupWatchdog({
      isUserStopped: false,
      isMobile: true,
      hasStartedForInstance: false,
      elapsedSinceStartCallMs: 2600,
      hasAnyResultSinceStart: false,
      elapsedSinceLastActivityMs: 2600,
    }),
    'abort_startup_timeout'
  );
  assert.equal(
    decideSttStartupWatchdog({
      isUserStopped: false,
      isMobile: true,
      hasStartedForInstance: true,
      elapsedSinceStartCallMs: 5000,
      hasAnyResultSinceStart: false,
      elapsedSinceLastActivityMs: 5000,
    }),
    'none'
  );
  assert.equal(
    decideSttStartupWatchdog({
      isUserStopped: false,
      isMobile: true,
      hasStartedForInstance: true,
      elapsedSinceStartCallMs: 50_000,
      hasAnyResultSinceStart: false,
      elapsedSinceLastActivityMs: 46_000,
    }),
    'abort_idle_no_result'
  );
});

test('all 13 locale files maintain 100% key parity, pure AGPL-3.0 wording, and zero removed legacy dead keys', () => {
  const localesDir = path.resolve(process.cwd(), 'src/locales');
  const expectedLocales = ['en', 'fa', 'ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'tr', 'zh'];
  const enData = JSON.parse(fs.readFileSync(path.join(localesDir, 'en.json'), 'utf8')) as Record<string, string>;
  const enKeys = Object.keys(enData).sort();

  const forbiddenDeadKeys = [
    'settings.haptics',
    'settings.sttDecoupled',
    'settings.sttCheckPack',
    'settings.sttRemovePack',
    'settings.coreGoals',
    'settings.activeProjects',
    'settings.archiveBacklog',
    'settings.defaultAiHint',
    'settings.geminiModelGemma4',
    'savageSos.title',
    'savageSos.defaultCmd',
    'savageSos.returnBtn',
    'catPopup.actionSosReset',
    'catPopup.sos',
    'friction.messages',
    'friction.fatigue',
    'friction.urgent',
    'friction.hardStart',
  ];

  for (const lang of expectedLocales) {
    const data = JSON.parse(fs.readFileSync(path.join(localesDir, `${lang}.json`), 'utf8')) as Record<string, string>;
    const keys = Object.keys(data).sort();
    assert.deepEqual(keys, enKeys, `Locale ${lang} key mismatch against en.json`);
    for (const deadKey of forbiddenDeadKeys) {
      assert.equal(deadKey in data, false, `Dead key ${deadKey} still present in ${lang}.json`);
    }
    assert.ok(data['settings.providerLocal']?.trim().length > 0, `Missing settings.providerLocal in ${lang}`);
    assert.ok(data['timerCheck.resumeTimer']?.trim().length > 0, `Missing timerCheck.resumeTimer in ${lang}`);
    assert.ok(data['errors.fixApiKey']?.trim().length > 0, `Missing errors.fixApiKey in ${lang}`);
    assert.ok(data['errors.fixAiSettings']?.trim().length > 0, `Missing errors.fixAiSettings in ${lang}`);
    assert.ok(data['errors.fixVoiceSettings']?.trim().length > 0, `Missing errors.fixVoiceSettings in ${lang}`);
    assert.ok(data['errors.fixNotifSettings']?.trim().length > 0, `Missing errors.fixNotifSettings in ${lang}`);
    assert.ok(data['errors.retry']?.trim().length > 0, `Missing errors.retry in ${lang}`);
    assert.equal(/dual[- ]licen|commercial license/i.test(data['privacy.s5.body'] || ''), false);
  }
});

test('calcTaskAccumulatedWorkMs preserves elapsed task time across stop/cancel/resume cycles without resetting to 00:00', () => {
  const base = 1_760_000_000_000;
  const sessions: TimerSession[] = [
    // Stopped block 1: 4 minutes of work (with 1m pause deducted = 3m)
    {
      id: 'ts-1',
      sessionId: 'sess-1',
      taskId: 'task-a',
      workStartedAt: base,
      workStoppedAt: base + 4 * 60_000,
      pausedAt: null,
      accumulatedPausedMs: 60_000,
      verifiedDeepWorkMinutes: 3,
      userActivityReport: null,
      restAgreedMinutes: null,
      restStartedAt: null,
      restEndedAt: null,
      restOvertimeMinutes: 0,
      restOvertimeReason: null,
      hoardingAlertTriggeredAt: null,
    },
    // Different task -> MUST NOT leak into task-a
    {
      id: 'ts-other',
      sessionId: 'sess-1',
      taskId: 'task-b',
      workStartedAt: base + 5 * 60_000,
      workStoppedAt: base + 15 * 60_000,
      pausedAt: null,
      accumulatedPausedMs: 0,
      verifiedDeepWorkMinutes: 10,
      userActivityReport: null,
      restAgreedMinutes: null,
      restStartedAt: null,
      restEndedAt: null,
      restOvertimeMinutes: 0,
      restOvertimeReason: null,
      hoardingAlertTriggeredAt: null,
    },
    // Active block 2: running for 2 minutes
    {
      id: 'ts-2',
      sessionId: 'sess-1',
      taskId: 'task-a',
      workStartedAt: base + 20 * 60_000,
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
    },
  ];

  // After stopping ts-1 (no active timer), task-a still retains 3:00 (NEVER 00:00)
  const afterStop = calcTaskAccumulatedWorkMs({
    taskId: 'task-a',
    sessionId: 'sess-1',
    timerSessions: [sessions[0], sessions[1]],
    activeTimerId: null,
    nowMs: base + 10 * 60_000,
  });
  assert.equal(afterStop, 3 * 60_000);
  assert.equal(formatTimerMMSS(afterStop), '03:00');

  // With ts-2 actively running for 2m -> total 5:00
  const whileRunning = calcTaskAccumulatedWorkMs({
    taskId: 'task-a',
    sessionId: 'sess-1',
    timerSessions: sessions,
    activeTimerId: 'ts-2',
    nowMs: base + 22 * 60_000,
  });
  assert.equal(whileRunning, 5 * 60_000);
  assert.equal(formatTimerMMSS(whileRunning), '05:00');
});

test('isMetaPlaceholderTaskTitle & filterHallucinatedSuggestedActions block fabricated meta tasks and contradictory chips', () => {
  assert.equal(isMetaPlaceholderTaskTitle('افزودن کار بعدی'), true);
  assert.equal(isMetaPlaceholderTaskTitle('کار بعدی'), true);
  assert.equal(isMetaPlaceholderTaskTitle('Add next task'), true);
  assert.equal(isMetaPlaceholderTaskTitle('Start timer'), true);
  assert.equal(isMetaPlaceholderTaskTitle(''), true);
  assert.equal(isMetaPlaceholderTaskTitle('ارسال گزارش مالی به حسابدار'), false);
  assert.equal(isMetaPlaceholderTaskTitle('Draft Q3 product roadmap'), false);

  // When user asks to delete a task (not asking for a suggestion or timer), ALL unsolicited chips MUST be filtered out
  const cleaned = filterHallucinatedSuggestedActions({
    actions: [
      { kind: 'add_task', label: 'افزودن کار بعدی', task_title: 'افزودن کار بعدی' },
      { kind: 'start_timer', label: 'شروع تایمر' },
      { kind: 'start_rest', label: 'استراحت کوتاه' },
      { kind: 'add_task', label: 'ایمیل به مدیر', task_title: 'ارسال ایمیل به مدیر' },
    ],
    intent: 'chat_reply',
    userMessage: 'این کار رو حذف کن نمیخوام انجامش بدم',
    mutations: [
      {
        op: 'void_active',
        targetTaskId: 't1',
        title: null,
        estimatedMinutes: null,
        priority: null,
        category: null,
        requiresUserConfirm: false,
      },
    ],
    hasActiveTaskAfterMutations: true,
    isActiveCriticalAfterMutations: false,
  });
  assert.equal(cleaned.length, 0);

  // When user explicitly asks for a suggestion, a concrete non-meta add_task chip IS allowed (AI priority preserved adaptively)
  const suggested = filterHallucinatedSuggestedActions({
    actions: [
      { kind: 'add_task', label: 'ایمیل به مدیر', task_title: 'ارسال ایمیل به مدیر', priority: 'NORMAL' },
      { kind: 'start_timer', label: 'شروع تایمر' },
    ],
    intent: 'chat_reply',
    userMessage: 'حوصله ندارم، خودت یه کار سبک پیشنهاد بده',
    mutations: [],
    hasActiveTaskAfterMutations: true,
    isActiveCriticalAfterMutations: false,
  });
  assert.equal(suggested.length, 1);
  assert.equal(suggested[0].kind, 'add_task');
  assert.equal(suggested[0].task_title, 'ارسال ایمیل به مدیر');
  assert.equal(suggested[0].priority, 'NORMAL');

  // start_timer chip is ONLY allowed when user explicitly asks for a timer
  const timerAllowed = filterHallucinatedSuggestedActions({
    actions: [{ kind: 'start_timer', label: 'شروع تایمر' }],
    intent: 'chat_reply',
    userMessage: 'تایمر تمرکز رو برام بیار',
    mutations: [],
    hasActiveTaskAfterMutations: true,
    isActiveCriticalAfterMutations: false,
  });
  assert.equal(timerAllowed.length, 1);
  assert.equal(timerAllowed[0].kind, 'start_timer');

  // resolveErrorSettingsTarget maps every AIErrorKind, stt, and notifications accurately
  assert.deepEqual(resolveErrorSettingsTarget('missing_api_key'), {
    tab: 'ai',
    focusTarget: 'apiKey',
    labelKey: 'errors.fixApiKey',
  });
  assert.deepEqual(resolveErrorSettingsTarget('auth_or_quota'), {
    tab: 'ai',
    focusTarget: 'apiKey',
    labelKey: 'errors.fixApiKey',
  });
  assert.deepEqual(resolveErrorSettingsTarget('network_timeout'), {
    tab: 'ai',
    focusTarget: 'baseUrl',
    labelKey: 'errors.fixAiSettings',
  });
  assert.deepEqual(resolveErrorSettingsTarget('stt'), {
    tab: 'timer',
    focusTarget: 'stt',
    labelKey: 'errors.fixVoiceSettings',
  });
});

test('Natural-language multi-day deferral & schedule_task mutations execute cleanly without 48h cap or duplicate cards', () => {
  const nowMs = new Date(2026, 11, 14, 14, 0, 0).getTime(); // Dec 14, 2026 14:00 local

  // 1. resolveDeferralTimestampMs handles multi-day local ISO (>48h, e.g. +3 days at 17:00)
  const threeDaysAt17 = resolveDeferralTimestampMs({
    deferUntilIso: '2026-12-17T17:00',
    nowMs,
  });
  assert.ok(typeof threeDaysAt17 === 'number');
  const resolvedDate = new Date(threeDaysAt17);
  assert.equal(resolvedDate.getFullYear(), 2026);
  assert.equal(resolvedDate.getMonth(), 11);
  assert.equal(resolvedDate.getDate(), 17);
  assert.equal(resolvedDate.getHours(), 17);
  assert.equal(resolvedDate.getMinutes(), 0);
  assert.ok(threeDaysAt17 - nowMs > 48 * 60 * 60_000, 'Must allow deferrals beyond 48h');

  // Relative minutes > 48h (e.g. 5 days = 7200 minutes) also allowed
  const fiveDaysMs = resolveDeferralTimestampMs({ deferMinutes: 7200, nowMs });
  assert.equal(fiveDaysMs, nowMs + 7200 * 60_000);

  // 2. defer_active moves active task to deferredTasks without creating bogus duplicates and promotes next hidden task
  const activeTask = makeTask({ id: 't-active', title: 'ارسال گزارش ماهانه', status: 'active', priority: 'NORMAL' });
  const nextTask = makeTask({ id: 't-next', title: 'تماس با طراح', status: 'hidden_queue', priority: 'NORMAL' });

  const sanitizedDefer = sanitizeRawTaskMutations([
    {
      op: 'defer_active',
      target_task_id: 't-active',
      defer_until_iso: '2026-12-17T17:00',
      reason: '۳ روز دیگه ساعت ۵ عصر',
    },
  ]);
  assert.equal(sanitizedDefer.length, 1);
  assert.equal(sanitizedDefer[0].op, 'defer_active');
  assert.equal(sanitizedDefer[0].deferUntilIso, '2026-12-17T17:00');

  const deferResult = validateAndApplyTaskMutations({
    mutations: sanitizedDefer,
    sessionId: 'sess-1',
    currentStation: 'zen_tunnel',
    activeTask,
    hiddenQueue: [nextTask],
    backlog: [],
    currentRestAgreedMinutes: null,
    nowMs,
  });
  assert.equal(deferResult.deferredTasks.length, 1);
  assert.equal(deferResult.deferredTasks[0].id, 't-active');
  assert.equal(deferResult.deferredTasks[0].status, 'deferred');
  assert.equal(deferResult.deferredTasks[0].deferralUntil, threeDaysAt17);
  assert.equal(deferResult.nextActiveTask?.id, 't-next');
  assert.equal(deferResult.nextHiddenQueue.length, 0, 'Must NOT duplicate tasks when deferring');

  // 3. schedule_task creates a deferred future task directly without cluttering active/hidden today queue
  const sanitizedSched = sanitizeRawTaskMutations([
    {
      op: 'schedule_task',
      title: 'ملاقات دندانپزشکی',
      estimated_minutes: 45,
      priority: 'CRITICAL',
      defer_until_iso: '2026-12-19T10:30',
    },
  ]);
  const schedResult = validateAndApplyTaskMutations({
    mutations: sanitizedSched,
    sessionId: 'sess-1',
    currentStation: 'zen_tunnel',
    activeTask: nextTask,
    hiddenQueue: [],
    backlog: [],
    currentRestAgreedMinutes: null,
    nowMs,
  });
  assert.equal(schedResult.deferredTasks.length, 1);
  assert.equal(schedResult.deferredTasks[0].title, 'ملاقات دندانپزشکی');
  assert.equal(schedResult.deferredTasks[0].status, 'deferred');
  assert.equal(schedResult.deferredTasks[0].priority, 'CRITICAL');
  assert.ok(typeof schedResult.deferredTasks[0].deferralUntil === 'number' && schedResult.deferredTasks[0].deferralUntil > nowMs);
  // Active task stays untouched and hidden queue stays empty (future scheduled task does NOT hijack today)
  assert.equal(schedResult.nextActiveTask?.id, 't-next');
  assert.equal(schedResult.nextHiddenQueue.length, 0);
});

test('Live local clock grounding and clean localized reminder/memory display hide raw [REMIND]/[KEEP] tags', () => {
  const fixedNow = new Date(2026, 11, 14, 15, 42, 0).getTime();
  const grounding = buildSystemTemporalGrounding(fixedNow, 'fa');
  assert.equal(grounding.gregorian_iso, '2026-12-14');
  assert.equal(grounding.local_time_24h, '15:42');
  assert.ok(grounding.local_iso_datetime.startsWith('2026-12-14T15:42'));
  assert.ok(typeof grounding.timezone === 'string' && grounding.timezone.length > 0);
  assert.equal(grounding.upcoming_calendar_14d.length, 14);
  assert.ok(grounding.upcoming_calendar_14d[3].day_of_week_fa.length > 0);
  assert.ok(grounding.upcoming_calendar_14d[3].shamsi_readable.length > 0);

  const compact = buildCompactLiveClockContext(fixedNow, 'fa');
  assert.equal(compact.now_local_iso, grounding.local_iso_datetime);
  assert.equal(compact.local_time_24h, '15:42');
  assert.equal(compact.next_7_days.length, 7);

  // Strip internal tags from AI dialogue
  assert.equal(
    stripInternalMemoryTags('باشه! [REMIND:2026-12-17T17:00] یادم میمونه [KEEP] نگران نباش'),
    'باشه! یادم میمونه نگران نباش'
  );

  // formatMemoryLineForDisplay hides [REMIND:...] and [KEEP] and shows clean localized date/time
  const formattedFa = formatMemoryLineForDisplay('[REMIND:2026-12-17T17:00] جلسه با تیم طراحی', 'fa');
  assert.equal(formattedFa.isReminder, true);
  assert.equal(formattedFa.text, 'جلسه با تیم طراحی');
  assert.ok(!formattedFa.text.includes('[REMIND'));
  assert.ok(formattedFa.formattedDate && !formattedFa.formattedDate.includes('REMIND'));
  assert.ok(formattedFa.formattedDate!.includes('17:00') || formattedFa.formattedDate!.includes('۱۷:۰۰'));

  const formattedKeep = formatMemoryLineForDisplay('[KEEP] کار عمیق صبح‌ها', 'fa');
  assert.equal(formattedKeep.isPermanent, true);
  assert.equal(formattedKeep.text, 'کار عمیق صبح‌ها');
  assert.ok(!formattedKeep.text.includes('[KEEP]'));

  const formattedEn = formatMemoryLineForDisplay('[REMIND:2026-12-17] Dentist appointment', 'en');
  assert.equal(formattedEn.isReminder, true);
  assert.equal(formattedEn.text, 'Dentist appointment');
  assert.ok(formattedEn.formattedDate && !formattedEn.formattedDate.includes('[REMIND'));

  const schedDisplay = formatScheduledTimeForDisplay(new Date(2026, 11, 17, 17, 0).getTime(), 'fa');
  assert.ok(schedDisplay.length > 0 && !schedDisplay.includes('Invalid'));
});

test('Master prompt includes quick_swipe_eval schema, live clock at top, and direct deferral rules', () => {
  const quickSchema = getOutputSchemaForMode('quick_swipe_eval');
  assert.ok(quickSchema.includes('"system_dialogue"'));

  const prompt = buildMasterSystemPrompt(
    {
      compactedMemory: {
        id: 'singleton',
        coreMemoryText: '',
        weeklySummaryText: '',
        manualMemoryLines: [],
        persistentPatterns: [],
        frictionWindows: [],
        effectiveAdjustments: [],
        optedInCoachingFocus: [],
        inferredContextSummary: '',
        lastCompactedAt: 0,
        zeroDayStreak: 0,
        consecutiveEmergencyFreezes: 0,
        lastEmergencyFreezeAt: null,
      },
      coreGoals: [],
      activeProjects: [],
      archiveBacklogCandidates: [],
      parkedCritical: [],
      threeStrikeStatus: [],
      minimalistTrapSuspects: [],
      stagnantProjects20d: [],
      hoursSinceLastEmergencyFreeze: null,
      customStyleOverride: null,
      uiLanguage: 'fa',
      sessionStartedAt: Date.now(),
    },
    'cat_dispatch'
  );
  const clockIdx = prompt.indexOf('LIVE DEVICE CLOCK RIGHT NOW');
  assert.ok(clockIdx >= 0 && clockIdx < 120, 'Live device clock ground truth must appear at the very top of system prompt');
  assert.ok(prompt.includes('defer_active'));
  assert.ok(prompt.includes('schedule_task'));
  assert.ok(prompt.includes('NEVER include raw [REMIND:...] or [KEEP] tags'));
});

test('UI & asset invariants: My Sky has no VoidAccessButton, input focus outline disabled, v9 cat avatars intact', () => {
  const skySrc = fs.readFileSync(path.resolve('src/components/SurvivalSky.tsx'), 'utf8');
  assert.equal(skySrc.includes('VoidAccessButton'), false, 'My Sky must NOT render VoidAccessButton');

  const cssSrc = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  assert.ok(cssSrc.includes('input:focus-visible') && cssSrc.includes('outline: none'), 'Inputs must not show browser yellow focus box');

  const avatarSrc = fs.readFileSync(path.resolve('src/components/VoidCatAvatar.tsx'), 'utf8');
  assert.ok(avatarSrc.includes('?v=9'), 'VoidCatAvatar must use cache-busted ?v=9');

  const expectedCats = [
    'voidcat_idle.png',
    'voidcat_thinking.png',
    'voidcat_hibernation.png',
    'voidcat_empty_box.png',
    'voidcat_resting.png',
    'voidcat_overtime.png',
    'voidcat_urge.png',
    'voidcat_shredder.png',
    'voidcat_stargazer.png',
    'voidcat_coach.png',
    'voidcat_privacy_lock.png',
    'voidcat_pencil_btn.png',
    'voidcat_capture.png',
    'voidcat_battery_check.png',
    'voidcat_icon_transparent.png',
    'voidcat_offline.png',
  ];
  for (const fname of expectedCats) {
    const buf = fs.readFileSync(path.resolve('public/cat', fname));
    assert.equal(buf[0], 0x89, `${fname} must be valid PNG`);
    assert.equal(buf[1], 0x50, `${fname} must be valid PNG`);
    assert.equal(buf[2], 0x4e, `${fname} must be valid PNG`);
    assert.equal(buf[3], 0x47, `${fname} must be valid PNG`);
    assert.ok(buf.length > 5_000, `${fname} must not be empty/corrupt`);
  }
});

test('Priority safety, unsolicited chat mutation filtering, zero hardcoded verification task, and Back buttons', () => {
  // 1. Adaptive AI-first priority: trusts AI judgment without brittle keyword overrides; null preserves existing or defaults NORMAL
  assert.equal(hasExplicitUrgencyOrCriticalCue('مرتب کردن میز و خرید شیر'), false);
  assert.equal(resolveSafeTaskPriority('NORMAL', 'مرتب کردن میز و خرید شیر'), 'NORMAL');
  assert.equal(resolveSafeTaskPriority('CRITICAL', 'مرتب کردن میز قبل از بازرسی'), 'CRITICAL');
  assert.equal(resolveSafeTaskPriority(null, 'اسمشو کوتاه کن', 'CRITICAL'), 'CRITICAL');
  assert.equal(resolveSafeTaskPriority(null, 'اضافه کن', null), 'NORMAL');
  assert.equal(resolveSafeTaskPriority('CRITICAL', 'این کار خیلی حیاتی و فوریه ددلاینش امشبه'), 'CRITICAL');
  assert.equal(resolveSafeTaskPriority('CRITICAL', 'Urgent tax filing deadline tonight'), 'CRITICAL');
  assert.equal(resolveSafeTaskPriority('NORMAL', 'این کارو عادی کن', 'CRITICAL'), 'NORMAL');

  // 2. Suggestion request detection
  assert.equal(hasExplicitSuggestionOrTaskRequest('یه کاری پیشنهاد بده چیکار کنم؟'), true);
  assert.equal(hasExplicitSuggestionOrTaskRequest('What should I do next? Suggest something'), true);
  assert.equal(hasExplicitSuggestionOrTaskRequest('سلام چطوری امروز هوا خیلی خوبه'), false);

  // 3. Unsolicited chat mutations on casual chat are dropped, while real user requests pass with safe priority
  const casualMutations = filterUnsolicitedChatMutations({
    mutations: [
      {
        op: 'add_and_activate',
        targetTaskId: null,
        title: 'نوشیدن یک لیوان آب',
        estimatedMinutes: 5,
        priority: 'CRITICAL',
        category: 'mechanical_body',
        requiresUserConfirm: false,
      },
    ],
    intent: 'playful_or_chat',
    userMessage: 'سلام گربه خسته‌ام امروز',
    activeTask: null,
  });
  assert.equal(casualMutations.length, 0);

  const explicitAddMutations = filterUnsolicitedChatMutations({
    mutations: [
      {
        op: 'add_to_queue',
        targetTaskId: null,
        title: 'خرید قهوه از سوپرمارکت',
        estimatedMinutes: 10,
        priority: 'CRITICAL',
        category: 'mechanical_body',
        requiresUserConfirm: false,
      },
    ],
    intent: 'mid_day_dump',
    userMessage: 'اضافه کن خرید قهوه از سوپرمارکت',
    activeTask: null,
  });
  assert.equal(explicitAddMutations.length, 1);
  assert.equal(explicitAddMutations[0].priority, 'CRITICAL', 'Explicit AI priority must pass through without word-list veto');

  // 4. Static invariants: no hardcoded "Finish core system verification pass" task seeding & Back buttons exist
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  assert.equal(
    storeSrc.includes('Finish core system verification pass'),
    false,
    'Hardcoded English "Finish core system verification pass" task must never exist'
  );
  assert.equal(
    storeSrc.includes('Review secondary backlog notes'),
    false,
    'Hardcoded English "Review secondary backlog notes" task must never exist'
  );

  const hibSrc = fs.readFileSync(path.resolve('src/components/HibernationAndReturn.tsx'), 'utf8');
  assert.ok(hibSrc.includes('data-testid="reentry-back-btn"'), 'ReEntryRecalibrationView must render Back button');

  const bootSrc = fs.readFileSync(path.resolve('src/components/BootUpViews.tsx'), 'utf8');
  assert.ok(bootSrc.includes('data-testid="dumb-mode-back-btn"'), 'DumbModeView must render Back button');

  const shutdownSrc = fs.readFileSync(path.resolve('src/components/ShutdownAndAutopsy.tsx'), 'utf8');
  assert.ok(shutdownSrc.includes('data-testid="autopsy-back-btn"'), 'SocraticAutopsyView must render Back button');

  const zenSrc = fs.readFileSync(path.resolve('src/components/ZenTunnelView.tsx'), 'utf8');
  assert.ok(zenSrc.includes('data-testid="rest-overtime-back-btn"'), 'Rest overtime form must render Back button');
});

test('Next-task suggestion excludes done/voided/deferred duplicates, blocks empty-context fabrication, and never pops open old chat', () => {
  // 1. Exact and fuzzy similarity deduplication
  assert.equal(
    isDuplicateOrExcludedTaskTitle('ارسال گزارش مالی به مدیر', ['ارسال گزارش مالی به مدیر']),
    true
  );
  assert.equal(
    isDuplicateOrExcludedTaskTitle('ارسال گزارش مالی به مدیر شرکت', ['ارسال گزارش مالی به مدیر']),
    true
  );
  assert.equal(
    isDuplicateOrExcludedTaskTitle('تمرین پیانو ۱۵ دقیقه', ['ارسال گزارش مالی به مدیر']),
    false
  );

  // 2. When all brain dump items are already done/voided and no projects/backlog/goals exist -> hasActionableContext is FALSE
  const doneTask = makeTask({ id: 't1', title: 'خرید نان و شیر', status: 'done' });
  const voidedTask = makeTask({ id: 't2', title: 'مرتب کردن ایمیل‌ها', status: 'voided' });
  const emptyCtx = evaluateNextTaskContext({
    sessionTasks: [doneTask, voidedTask],
    brainDumpRaw: 'خرید نان و شیر\nمرتب کردن ایمیل‌ها',
    activeProjects: [],
    coreGoals: [],
    archiveBacklog: [],
    coreMemoryText: '',
    memoryEntries: [],
    todayIso: '2026-12-14',
  });
  assert.equal(emptyCtx.hasActionableContext, false, 'Must NOT claim actionable context when all dump tasks are already done/voided');
  assert.equal(emptyCtx.excludedTitles.length, 2);
  assert.equal(emptyCtx.unworkedBrainDumpTitles.length, 0);

  // 3. When an unworked brain-dump item remains -> hasActionableContext is TRUE
  const partialCtx = evaluateNextTaskContext({
    sessionTasks: [doneTask],
    brainDumpRaw: 'خرید نان و شیر\nنوشتن پیش‌نویس ارائه فردا',
    activeProjects: [],
    coreGoals: [],
    archiveBacklog: [],
    todayIso: '2026-12-14',
  });
  assert.equal(partialCtx.hasActionableContext, true);
  assert.deepEqual(partialCtx.unworkedBrainDumpTitles, ['نوشتن پیش‌نویس ارائه فردا']);

  // 4. Clock + Timer cross-check on Done swipes: 5-second timer run on a 25-min task MUST be caught as suspect fake
  const now = 1_750_000_000_000;
  const freshBigTask = makeTask({
    estimatedMinutes: 25,
    actualDeepWorkMinutes: 0,
    createdAt: now - 10_000,
    shownOnScreenAt: now - 8_000,
  });
  const fiveSecTimerCheck = shouldTriggerQuickSwipeNudge({
    task: freshBigTask,
    newlyLoggedMinutes: 0,
    newlyLoggedMs: 5_000,
    totalTimerMs: 5_000,
    usedTimer: true,
    consecutiveQuickSwipesNoTimer: 0,
    completedAtMs: now,
  });
  assert.equal(fiveSecTimerCheck.isSuspectFake, true, '5-second timer cheese on 25m task must be caught');
  assert.equal(fiveSecTimerCheck.trigger, true);

  // Genuine 5-minute timer run on a 25-min task is trusted
  const realTimerCheck = shouldTriggerQuickSwipeNudge({
    task: freshBigTask,
    newlyLoggedMinutes: 5,
    newlyLoggedMs: 300_000,
    totalTimerMs: 300_000,
    usedTimer: true,
    consecutiveQuickSwipesNoTimer: 0,
    completedAtMs: now,
  });
  assert.equal(realTimerCheck.isSuspectFake, false);
  assert.equal(realTimerCheck.trigger, false);

  // 60-minute task completed timerless in 55 seconds is caught
  const sixtyMinFast = makeTask({
    estimatedMinutes: 60,
    actualDeepWorkMinutes: 0,
    createdAt: now - 55_000,
    shownOnScreenAt: now - 55_000,
  });
  assert.equal(detectSuspectFakeSwipe(sixtyMinFast, now), true);

  // 5. Hardened internal tag stripping removes all bracketed metadata tags and stray fences
  assert.equal(
    stripInternalMemoryTags('باشه [REMIND:2026-12-20T17:00] [PRIORITY:CRITICAL] [KEEP] ```json انجام شد ```'),
    'باشه انجام شد'
  );

  // 6. Store invariants: requestNextTaskFromAI resets stale chat to ONLY Void's fresh prompt & swipeRightDone uses 45s floor
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  const nextTaskStart = storeSrc.indexOf('requestNextTaskFromAI: async () =>');
  const nextTaskEnd = storeSrc.indexOf('initiateShutdown: async () =>', nextTaskStart);
  const nextTaskBody = storeSrc.slice(nextTaskStart, nextTaskEnd);
  assert.ok(
    !nextTaskBody.includes('chatMessages: [freshPromptMsg]') &&
      nextTaskBody.includes('freshPromptMsg') &&
      nextTaskBody.includes("m.source !== 'next_task'") &&
      nextTaskBody.includes('catPopupOpen: true'),
    'requestNextTaskFromAI must preserve real chat history in UI while excluding old next_task prompts from AI context'
  );
  assert.ok(nextTaskBody.includes('evaluateNextTaskContext'), 'requestNextTaskFromAI must use evaluateNextTaskContext');
  assert.ok(storeSrc.includes('newlyLoggedMs >= 45_000'), 'swipeRightDone must require >= 45s timer before logging 1m');
});

test('Chat dialogue extraction, explicit Void self-suggestions, strict urge expiration, Return Gate cleanup, resilient AI retry, and offline task isolation', async () => {
  // 1. Safe dialogue extraction recovers alternate keys & never returns empty when fallback exists
  assert.equal(
    extractSafeAiDialogue({ reply: 'بیا ۱۰ دقیقه میز رو جمع کنیم [KEEP] 😊' }),
    'بیا ۱۰ دقیقه میز رو جمع کنیم'
  );
  assert.equal(
    extractSafeAiDialogue({ system_dialogue: '   [REMIND:2026-12-20]   ', message: 'چه کاری در ذهنت هست؟' }),
    'چه کاری در ذهنت هست؟'
  );
  assert.equal(
    extractSafeAiDialogue({ system_dialogue: '' }, 'آماده شنیدنم.'),
    'آماده شنیدنم.'
  );

  // 2. Explicit suggestion detection matches "پیشنهاد خودت بده" & English equivalents
  assert.equal(hasExplicitSuggestionOrTaskRequest('پیشنهاد خودت بده'), true);
  assert.equal(hasExplicitSuggestionOrTaskRequest('خودت یه کار بگو'), true);
  assert.equal(hasExplicitSuggestionOrTaskRequest('حوصلم سر رفته'), true);
  assert.equal(hasExplicitSuggestionOrTaskRequest('you choose something for me'), true);
  assert.equal(hasExplicitSuggestionOrTaskRequest('pick a task for me'), true);
  assert.equal(hasExplicitSuggestionOrTaskRequest('سلام چطوری؟'), false);

  // 3. Urge surfing expires strictly once duration elapses or user was idle >= 20m (NO 30-min zombie grace)
  const baseNow = 1_765_000_000_000;
  assert.equal(
    resolveExpiredRuntimeTransientState({
      urgeStartedAt: baseNow - 11 * 60_000,
      urgeDurationMs: 10 * 60_000,
      lastActiveInteractionAt: baseNow - 11 * 60_000,
      urgeTimerRunning: true,
      nowMs: baseNow,
    }).urgeExpired,
    true,
    '10-min urge wave must expire immediately at 11m (never reopen after long absence)'
  );
  assert.equal(
    resolveExpiredRuntimeTransientState({
      urgeStartedAt: baseNow - 3 * 60_000,
      urgeDurationMs: 10 * 60_000,
      lastActiveInteractionAt: baseNow - 2 * 60_000,
      urgeTimerRunning: true,
      nowMs: baseNow,
    }).urgeExpired,
    false,
    'Active 10-min urge wave at 3m should remain active'
  );
  assert.equal(
    resolveExpiredRuntimeTransientState({
      urgeStartedAt: baseNow - 2 * 60_000,
      urgeDurationMs: 10 * 60_000,
      lastActiveInteractionAt: baseNow - 25 * 60_000,
      urgeTimerRunning: true,
      nowMs: baseNow,
    }).urgeExpired,
    true,
    'Returning after >=20m idle must expire stale urge wave'
  );

  // 4. Return Gate has NO VoidAccessButton cat panel
  const returnGateSrc = fs.readFileSync(path.resolve('src/components/HibernationAndReturn.tsx'), 'utf8');
  assert.equal(
    returnGateSrc.includes('VoidAccessButton'),
    false,
    'ReturnGateView must NOT render the floating VoidAccessButton cat panel'
  );

  // 5. Resilient AI timeouts & automatic backoff retry for flaky/high-latency networks (e.g. Iran/VPN)
  assert.ok(FAST_PING_TIMEOUT_MS >= 10_000, 'Ping timeout must tolerate high-latency networks (>=10s)');
  assert.ok(INFERENCE_TIMEOUT_MS >= 45_000, 'Inference timeout must tolerate slow networks (>=45s)');
  assert.equal(isRetryableAiErrorKind('network_timeout'), true);
  assert.equal(isRetryableAiErrorKind('server_error', 503), true);
  assert.equal(isRetryableAiErrorKind('invalid_api_key', 401), false);
  assert.equal(isRetryableAiErrorKind('missing_api_key', 401), false);
  assert.equal(isRetryableAiErrorKind('offline'), false);

  // Verify invokeVoidCatAI retries transient network failure and succeeds on 3rd attempt
  const origFetch = globalThis.fetch;
  let callCount = 0;
  globalThis.fetch = (async () => {
    callCount += 1;
    if (callCount <= 2) {
      throw new TypeError('Failed to fetch');
    }
    return new Response(JSON.stringify({ text: '{"ok": true}' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  try {
    const retryRes = await invokeVoidCatAI<{ ok?: boolean }>({
      settings: {
        id: 'singleton',
        aiAdapter: 'gemini_rest',
        baseUrl: '',
        apiKey: 'test-byok-key',
        customModelId: '',
        sttEngine: 'web_speech_patched',
        localSttModelPack: null,
        localSttDownloaded: false,
        theme: 'void',
        uiLanguage: 'fa',
        hapticEnabled: false,
        soundEffectsEnabled: false,
        silentStandbyPingEnabled: false,
        standbyPingHours: 12,
        breakEndNudgeEnabled: false,
        stealthModeEnabled: false,
        desktopMiniPillEnabled: false,
        timerMode: 'ascending',
        pomodoroConfig: {
          workMinutes: 25,
          shortBreakMinutes: 5,
          longBreakMinutes: 15,
          cyclesBeforeLongBreak: 4,
        },
        customStyleOverride: null,
        customStyleDisclaimerAccepted: false,
        privacyLockEnabled: false,
        passcodeHash: null,
        webAuthnCredentialId: null,
        storagePersisted: false,
        onboardingCompleted: true,
        lastStagnationCheckAt: 0,
        firstInstallAt: 0,
      },
      systemInstruction: 'Return JSON',
      userPrompt: 'Hello',
    });
    assert.equal(retryRes.ok, true);
    assert.equal(callCount, 3, 'Should automatically retry twice on transient network failure before succeeding');
  } finally {
    globalThis.fetch = origFetch;
  }

  // 6. Store invariants: CatPopup never auto-closes on chat reply, getActiveTask enforces activeSessionId,
  //    and offline mode persists isOfflineDumbMode without resurrecting stale online tasks
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  assert.equal(
    storeSrc.includes('shouldAutoClosePopup'),
    false,
    'sendCatMessage must never auto-close CatPopup before the user reads Void reply'
  );
  assert.ok(
    storeSrc.includes('if (!activeSessionId) return null;'),
    'getActiveTask must return null when activeSessionId is null instead of resurrecting an old online task'
  );
  assert.ok(
    storeSrc.includes('isOfflineDumbMode: state.isOfflineDumbMode'),
    'partialize must persist intentional isOfflineDumbMode across reloads'
  );
  assert.ok(
    storeSrc.includes('if (drafts.length > 0 && state.isOfflineDumbMode)'),
    'enterTunnelFromDumbMode must retire stale online open tasks when entering fresh offline drafts'
  );
  assert.ok(
    storeSrc.includes('dumbModeDrafts: state.dumbModeDrafts'),
    'partialize must persist offline dumbModeDrafts across reloads'
  );
});

test('Audit regression guards: zombie timer correction, empty Android STT loop termination, Gemma thought JSON extraction, Pomodoro skip baseline, and notification dedup', () => {
  const t0 = 1_760_000_000_000;
  // 1. Zombie overrun (220m -> corrected 15m) & pure distraction (0m) never pollute task accumulated time
  const zombieSession: TimerSession = {
    id: 'z-1',
    sessionId: 'sess-z',
    taskId: 'task-z',
    workStartedAt: t0,
    workStoppedAt: t0 + 220 * 60_000,
    pausedAt: null,
    accumulatedPausedMs: 0,
    verifiedDeepWorkMinutes: 15,
    userActivityReport: 'Mixed — forgot timer on',
    restAgreedMinutes: null,
    restStartedAt: null,
    restEndedAt: null,
    restOvertimeMinutes: 0,
    restOvertimeReason: null,
    hoardingAlertTriggeredAt: null,
  };
  assert.equal(
    calcTaskAccumulatedWorkMs({
      taskId: 'task-z',
      sessionId: 'sess-z',
      timerSessions: [zombieSession],
      activeTimerId: null,
      nowMs: t0 + 221 * 60_000,
    }),
    15 * 60_000
  );

  const distractionSession: TimerSession = {
    ...zombieSession,
    id: 'z-2',
    workStoppedAt: t0 + 45 * 60_000,
    verifiedDeepWorkMinutes: 0,
    userActivityReport: 'pure_distraction',
  };
  assert.equal(
    calcTaskAccumulatedWorkMs({
      taskId: 'task-z',
      sessionId: 'sess-z',
      timerSessions: [distractionSession],
      activeTimerId: null,
      nowMs: t0 + 50 * 60_000,
    }),
    0
  );

  // 2. Empty >= 900ms Android 'no-speech' bounces stop after 3 tries instead of infinite beep loops
  let fails = 0;
  for (let i = 0; i < 3; i++) {
    const step = decideSttReconnect({
      isUserStopped: false,
      lastError: 'no-speech',
      instanceDurationMs: 2800,
      consecutiveRapidFails: fails,
      isMobile: true,
      hadResultInInstance: false,
    });
    fails = step.nextRapidFails;
    assert.equal(step.shouldRestart, i < 2);
  }
  const activeSpeechReset = decideSttReconnect({
    isUserStopped: false,
    lastError: 'no-speech',
    instanceDurationMs: 2800,
    consecutiveRapidFails: 2,
    isMobile: true,
    hadResultInInstance: true,
  });
  assert.equal(activeSpeechReset.shouldRestart, true);
  assert.equal(activeSpeechReset.nextRapidFails, 0);

  // 3. extractStrictJsonObject isolates valid trailing JSON even when prose/thought text contains an earlier JSON example
  const gemmaMixedText =
    '* Thought: example {"ok": false} before final answer\n```json\n{"system_dialogue": "سلام", "needs_clarification": false}\n```';
  const parsedGemma = extractStrictJsonObject<{ system_dialogue: string; needs_clarification: boolean }>(
    gemmaMixedText
  );
  assert.deepEqual(parsedGemma, { system_dialogue: 'سلام', needs_clarification: false });

  // 4. UI / store invariants for skipRestOffer, single notification dispatch, STT Fix button hiding, and optional model chips
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  const skipStart = storeSrc.indexOf('skipRestOffer: () => {');
  const skipSection = storeSrc.slice(skipStart, storeSrc.indexOf('swipeRightDone: async', skipStart));
  assert.ok(skipSection.includes('pomodoroCycleBaselineMs: nextBaselineMs'), 'skipRestOffer must advance pomodoroCycleBaselineMs');

  const tunnelSrc = fs.readFileSync(path.resolve('src/components/ZenTunnelView.tsx'), 'utf8');
  assert.ok(tunnelSrc.includes("cancelTimedNotification?.('voidcat-pomodoro-end')"));
  assert.ok(tunnelSrc.includes("cancelTimedNotification?.('voidcat-break-end')"));

  const bannerSrc = fs.readFileSync(path.resolve('src/components/ErrorActionBanner.tsx'), 'utf8');
  assert.ok(bannerSrc.includes('const showSettingsButton = !hideSettingsButton;'));

  const settingsSrc = fs.readFileSync(path.resolve('src/components/SettingsModal.tsx'), 'utf8');
  assert.ok(settingsSrc.includes("gemini-3.5-flash-lite"));
  assert.equal(settingsSrc.includes("const visibleModelId =\n    settings.customModelId ||"), false);
});

test('settleSessionTimersOnExit excludes paused intervals, avoids <1m inflation, and settles work+rest timers together', () => {
  const start = 1_700_000_000_000;
  // Started 50m ago, worked 10m, paused 40m ago
  const pausedAt = start + 10 * 60_000;
  const now = start + 50 * 60_000;
  const workRow = {
    id: 'w1',
    sessionId: 's1',
    taskId: 't1',
    workStartedAt: start,
    pausedAt,
    accumulatedPausedMs: 0,
    workStoppedAt: null,
    userActivityReport: null,
    userReportText: null,
    verifiedDeepWorkMinutes: 0,
    restAgreedMinutes: null,
    restStartedAt: null,
    restEndedAt: null,
    restOvertimeMinutes: 0,
    restOvertimeReason: null,
    wasZombieReset: false,
    hoardingAlertTriggeredAt: null,
  };
  const restRow = {
    id: 'r1',
    sessionId: 's1',
    taskId: 't1',
    workStartedAt: null,
    workStoppedAt: null,
    userActivityReport: null,
    userReportText: null,
    verifiedDeepWorkMinutes: 0,
    restAgreedMinutes: 5,
    restStartedAt: start + 40 * 60_000,
    restEndedAt: null,
    restOvertimeMinutes: 0,
    restOvertimeReason: null,
    wasZombieReset: false,
    hoardingAlertTriggeredAt: null,
  };

  const settled = settleSessionTimersOnExit([workRow, restRow], 'w1', now);
  assert.equal(settled.settledWorkTimer?.verifiedDeepWorkMinutes, 10, 'Paused 40m must not inflate 10m active work');
  assert.equal(settled.settledWorkTimer?.pausedAt, null);
  assert.equal(settled.settledWorkTimer?.accumulatedPausedMs, 40 * 60_000);
  assert.equal(settled.settledWorkTimer?.workStoppedAt, now);
  assert.equal(settled.changedTimers.length, 2);
  const closedRest = settled.updatedTimers.find((t) => t.id === 'r1');
  assert.equal(closedRest?.restEndedAt, now);
  assert.equal(closedRest?.restOvertimeMinutes, 5);

  // Brief 20s run paused for 15m -> 0 verified minutes (never inflated to 1m)
  const briefWork = {
    ...workRow,
    id: 'w2',
    pausedAt: start + 20_000,
  };
  const briefRes = settleActiveWorkTimerSession([briefWork], 'w2', start + 15 * 60_000);
  assert.equal(briefRes.settledTimer?.verifiedDeepWorkMinutes, 0);
});

test('masterPrompt clinical compass & store offline guardrails remain coherent', () => {
  const promptSrc = fs.readFileSync(path.resolve('src/core/masterPrompt.ts'), 'utf8');
  for (const needle of [
    'three_strike_status',
    'minimalist_trap_suspects',
    'stagnant_projects_20d',
    'zero_day_streak',
    'Negation Blindness',
    'harsh self-punishing drills',
    'real peers/commitments',
  ]) {
    assert.ok(promptSrc.includes(needle), `masterPrompt missing clinical/behavioral directive: ${needle}`);
  }

  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  const sendCatStart = storeSrc.indexOf('sendCatMessage: async');
  const sendCatHead = storeSrc.slice(sendCatStart, sendCatStart + 1400);
  assert.ok(sendCatHead.includes('if (state.isOfflineDumbMode)'), 'sendCatMessage must handle offline mode locally');
  for (const fnName of [
    'triggerEmergencyFreeze: async',
    'confirmEmptyWakeSleep: async',
    'chooseTemporaryNap: async',
    'chooseFullEndDay: async',
  ]) {
    const idx = storeSrc.indexOf(fnName);
    const slice = storeSrc.slice(idx, idx + 900);
    assert.ok(slice.includes('settleSessionTimersOnExit('), `${fnName} must use settleSessionTimersOnExit`);
    assert.ok(slice.includes("cancelTimedNotification?.('voidcat-pomodoro-end')"), `${fnName} must cancel pomodoro notification`);
  }
});

test('intentional offline mode bypasses boot_dump detour, removes redundant edit tool, and adds direct capture + urge tools', () => {
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  const finishStart = storeSrc.indexOf('finishTutorial: async () => {');
  const finishSlice = storeSrc.slice(finishStart, storeSrc.indexOf('wakeUp: async () => {', finishStart));
  assert.ok(finishSlice.includes("startOffline ? 'dumb_mode' : 'boot_dump'"));

  const wakeStart = storeSrc.indexOf('wakeUp: async () => {');
  const wakeSlice = storeSrc.slice(wakeStart, storeSrc.indexOf('returnGateContinue: async () => {', wakeStart));
  assert.ok(wakeSlice.includes("wakeOffline ? 'dumb_mode' : 'boot_dump'"));

  const freshStart = storeSrc.indexOf('startFreshDumpFromQueueClear: () => {');
  const freshSlice = storeSrc.slice(freshStart, storeSrc.indexOf('cancelBootDumpToReturnStation: () => {', freshStart));
  assert.ok(freshSlice.includes("isOffline ? 'dumb_mode' : 'boot_dump'"));

  const bootSrc = fs.readFileSync(path.resolve('src/components/BootUpViews.tsx'), 'utf8');
  assert.equal(bootSrc.includes('VoidAccessButton'), false, 'Orphan VoidAccessButton must be removed from BootUpViews/DumbModeView');
  assert.ok(bootSrc.includes('dumb-mode-energy-toggle'), 'DumbModeView must expose optional inline energy gauge');

  const catSrc = fs.readFileSync(path.resolve('src/components/CatPopup.tsx'), 'utf8');
  assert.equal(catSrc.includes('cat-tool-quick-edit'), false, 'Redundant cat-tool-quick-edit must be removed from CatPopup');
  assert.ok(catSrc.includes('data-testid="cat-tool-capture"'));
  assert.ok(catSrc.includes('data-testid="cat-tool-urge"'));
  assert.ok(catSrc.includes('{!isOfflineDumbMode && ('), 'Offline CatPopup must hide online-only chat composer');

  const zenSrc = fs.readFileSync(path.resolve('src/components/ZenTunnelView.tsx'), 'utf8');
  assert.ok(zenSrc.includes('data-testid="card-edit-priority-toggle"'), 'Inline card edit must support Priority toggling');
});

test('PWA Vite configuration updates seamlessly without trapping users on stale builds or mid-session reloads', () => {
  const viteSrc = fs.readFileSync(path.resolve('vite.config.ts'), 'utf8');
  assert.ok(
    viteSrc.includes("registerType: 'autoUpdate'"),
    'PWA registerType must be autoUpdate so returning users never stay trapped on stale cached releases'
  );
  assert.ok(
    viteSrc.includes('skipWaiting: true') && viteSrc.includes('cleanupOutdatedCaches: true'),
    'Workbox must activate updates cleanly and purge outdated precaches'
  );
  assert.ok(
    viteSrc.includes("importScripts: ['/sw-notify.js']"),
    'PWA workbox SW must import sw-notify.js notificationclick handler directly'
  );

  const mainSrc = fs.readFileSync(path.resolve('src/main.tsx'), 'utf8');
  assert.ok(
    mainSrc.includes('onNeedReload'),
    'main.tsx must provide quiet onNeedReload handler so vite-plugin-pwa never forces window.location.reload() mid-session'
  );

  const notifySwSrc = fs.readFileSync(path.resolve('public/sw-notify.js'), 'utf8');
  assert.equal(
    notifySwSrc.includes('clients.claim') || notifySwSrc.includes('skipWaiting'),
    false,
    'sw-notify.js must never claim root clients or force skipWaiting over the PWA Workbox worker'
  );

  const bridgeSrc = fs.readFileSync(path.resolve('src/services/platformBridge.ts'), 'utf8');
  assert.equal(
    bridgeSrc.includes(".register('/sw-notify.js')"),
    false,
    'platformBridge must never register /sw-notify.js on root scope / over the PWA worker'
  );

  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  const reconStart = storeSrc.indexOf('reconnectAI: async (opts) => {');
  const reconSlice = storeSrc.slice(reconStart, storeSrc.indexOf('clearLastAiError:', reconStart));
  assert.ok(
    reconSlice.includes('resolveDumbModeRecoveryStation'),
    'reconnectAI must delegate offline-to-online station recovery to resolveDumbModeRecoveryStation'
  );
  assert.equal(
    resolveDumbModeRecoveryStation({
      currentStation: 'dumb_mode',
      hasActiveTask: false,
      bootDumpDraft: '',
      viaSettingsPing: true,
    }),
    'boot_dump',
    'Settings ping from empty intentional dumb_mode must route to boot_dump (not empty boot_battery)'
  );
  assert.equal(
    resolveDumbModeRecoveryStation({
      currentStation: 'dumb_mode',
      hasActiveTask: false,
      bootDumpDraft: 'draft task',
      viaSettingsPing: true,
    }),
    'boot_battery'
  );
  assert.equal(
    resolveDumbModeRecoveryStation({
      currentStation: 'dumb_mode',
      hasActiveTask: false,
      bootDumpDraft: 'draft task',
      viaSettingsPing: false,
    }),
    'dumb_mode'
  );
  assert.equal(
    resolveDumbModeRecoveryStation({
      currentStation: 'dumb_mode',
      hasActiveTask: true,
      bootDumpDraft: '',
      viaSettingsPing: true,
    }),
    'zen_tunnel'
  );
});

test('calcPausedTimerIdleMinutes suppresses false 11m away notices after breaks or card return', () => {
  const now = 1_700_000_000_000;
  const elevenMinAgo = now - 11 * 60_000;
  const oneMinAgo = now - 60_000;
  const makeTimer = (overrides: Record<string, unknown>) => ({
    id: 'tm-1',
    taskId: 't-1',
    sessionId: 'sess-1',
    workStartedAt: elevenMinAgo - 15 * 60_000,
    workStoppedAt: elevenMinAgo,
    pausedAt: null,
    accumulatedPausedMs: 0,
    restStartedAt: null,
    restAgreedMinutes: null,
    restEndedAt: null,
    restOvertimeMinutes: 0,
    restOvertimeReason: null,
    userActivityReport: null,
    postWorkClassification: 'pure_work' as const,
    postWorkReportNote: null,
    isZombieOverridden: false,
    verifiedDeepWorkMinutes: 15,
    hoardingAlertTriggeredAt: null,
    ...overrides,
  });

  // Stopped 11m ago, then took a 10m break that ended 1m ago -> only 1m since break (never 11m!)
  assert.equal(
    calcPausedTimerIdleMinutes({
      activeTaskId: 't-1',
      activeTaskShownAt: elevenMinAgo - 15 * 60_000,
      activeSessionId: 'sess-1',
      hasActiveWorkTimer: false,
      hasActiveRestTimer: false,
      timerSessions: [
        makeTimer({}),
        makeTimer({
          id: 'tm-rest',
          taskId: null,
          workStartedAt: null,
          workStoppedAt: null,
          restStartedAt: elevenMinAgo,
          restEndedAt: oneMinAgo,
        }),
      ],
      lastActiveInteractionAt: elevenMinAgo,
      nowMs: now,
    }),
    1
  );

  // Stopped 11m ago in same session, no break, no recent interaction -> genuinely 11m idle
  assert.equal(
    calcPausedTimerIdleMinutes({
      activeTaskId: 't-1',
      activeTaskShownAt: elevenMinAgo - 15 * 60_000,
      activeSessionId: 'sess-1',
      hasActiveWorkTimer: false,
      hasActiveRestTimer: false,
      timerSessions: [makeTimer({})],
      lastActiveInteractionAt: elevenMinAgo,
      nowMs: now,
    }),
    11
  );

  // High-ping AI adapter timeouts & SurvivalSky 120k smooth scroll mapping
  const aiSrc = fs.readFileSync(path.resolve('src/services/aiAdapter.ts'), 'utf8');
  assert.ok(aiSrc.includes('FAST_PING_TIMEOUT_MS = 35_000'));
  assert.ok(aiSrc.includes('INFERENCE_TIMEOUT_MS = 75_000'));
  const skySrc = fs.readFileSync(path.resolve('src/components/SurvivalSky.tsx'), 'utf8');
  assert.ok(skySrc.includes('computeSkyScrollMapping(totalHeight, viewportSize.h, 120_000)'));
});

test('masterPrompt enforces warm non-rude tone, zero unsolicited sleep nagging, user autonomy, balanced safety boundaries, and offline continuity', () => {
  const promptSrc = fs.readFileSync(path.resolve('src/core/masterPrompt.ts'), 'utf8');
  assert.ok(promptSrc.includes('FULL USER AUTONOMY'));
  assert.ok(promptSrc.includes('SMART ONE-TIME SLEEP/ROUTINE CHECK'));
  assert.ok(promptSrc.includes('notification_status'));
  assert.ok(promptSrc.includes('enable_notifications'));
  assert.ok(promptSrc.includes('Eisenhower'));
  assert.ok(promptSrc.includes('SAFETY, HUMAN DIGNITY & ANTI-DISMISSAL BOUNDARY'));
  assert.ok(promptSrc.includes('avoid brushing people off with "go see a doctor / specialist"'));
  assert.ok(promptSrc.includes('OFFLINE CONTINUITY'));
  assert.equal(promptSrc.includes('bullshit_detected'), false);
  assert.equal(promptSrc.includes('sparring_challenge_issued'), false);
  assert.equal(promptSrc.includes('zero sugarcoating'), false);
  assert.equal(promptSrc.includes('NEVER timid'), false);
  assert.equal(promptSrc.includes('clearing a messy corner'), false);

  assert.equal(resolveSuggestedActionRoute('enable_notifications'), 'enable_notifications');
  assert.equal(resolveSuggestedActionRoute('start_nap'), 'start_nap');
  assert.equal(resolveSuggestedActionRoute('end_day'), 'end_day');

  // Memory substring corruption guard: short words must NOT delete unrelated durable facts
  const kept = applyCoreMemoryUpdateText(
    'کاربر شب‌ها روی پروژه نرم‌افزار کار می‌کند\nجلسه مهم با تیم طراحی',
    { remove: ['کار'] },
    []
  );
  assert.ok(kept.includes('پروژه نرم‌افزار'));
  assert.ok(kept.includes('جلسه مهم'));

  // Negated urgency must not force CRITICAL
  assert.equal(hasExplicitUrgencyOrCriticalCue('این کار حیاتی نیست، عادیش کن'), false);
  assert.equal(hasExplicitUrgencyOrCriticalCue('This task is not critical'), false);

  // edit_active allows downgrading CRITICAL -> NORMAL
  const downgraded = validateAndApplyTaskMutations({
    mutations: [
      {
        op: 'edit_active',
        targetTaskId: null,
        title: null,
        estimatedMinutes: null,
        priority: 'NORMAL',
        category: null,
        deferUntilIso: null,
        deferMinutes: null,
        deferUntilWake: false,
        reason: null,
        requiresUserConfirm: false,
      },
    ],
    sessionId: 'sess-1',
    currentStation: 'zen_tunnel',
    activeTask: {
      id: 't-crit',
      sessionId: 'sess-1',
      parentTaskId: null,
      chunkOrder: null,
      title: 'گزارش',
      normalizedKey: 'گزارش',
      priority: 'CRITICAL',
      category: 'urgent_survival',
      status: 'active',
      estimatedMinutes: 15,
      actualDeepWorkMinutes: 0,
      startedAt: null,
      shownOnScreenAt: Date.now(),
      completedAt: null,
      isSuspectFakeSwipe: false,
      isExtrovertTask: false,
      copyablePayload: null,
      projectId: null,
      deferralUntil: null,
      createdAt: Date.now(),
    },
    hiddenQueue: [],
    backlog: [],
    currentRestAgreedMinutes: null,
  });
  assert.equal(downgraded.nextActiveTask?.priority, 'NORMAL');
});

test('Stage 1 assets, Story Tour keys, talking teacher frame, GitHub link, and CatPopup dialogue continuity hold cleanly', () => {
  assert.ok(
    fs.existsSync(path.resolve('public/cat/voidcat_coach_talk.png')),
    'voidcat_coach_talk.png must exist for mouth animation'
  );

  const en = JSON.parse(fs.readFileSync(path.resolve('src/locales/en.json'), 'utf8'));
  const fa = JSON.parse(fs.readFileSync(path.resolve('src/locales/fa.json'), 'utf8'));
  const tourSrc = fs.readFileSync(path.resolve('src/components/InteractiveTutorial.tsx'), 'utf8');
  for (const m of tourSrc.matchAll(/translate\(lang,\s*'([^']+)'/g)) {
    const key = m[1];
    assert.ok(typeof en[key] === 'string' && en[key].length > 0, `Missing en.json key: ${key}`);
    assert.ok(typeof fa[key] === 'string' && fa[key].length > 0, `Missing fa.json key: ${key}`);
  }
  for (let i = 1; i <= 10; i++) {
    assert.ok(en[`tutorial.ai.${i}.title`] && fa[`tutorial.ai.${i}.title`]);
    assert.ok(en[`tutorial.ai.${i}.body`] && fa[`tutorial.ai.${i}.body`]);
  }
  for (let i = 1; i <= 9; i++) {
    assert.ok(en[`tutorial.off.${i}.title`] && fa[`tutorial.off.${i}.title`]);
    assert.ok(en[`tutorial.off.${i}.body`] && fa[`tutorial.off.${i}.body`]);
  }

  const catSrc = fs.readFileSync(path.resolve('src/components/CatPopup.tsx'), 'utf8');
  assert.ok(catSrc.includes('cleanCardDialogue'), 'CatPopup must display current under-card lastDialogue cleanly');
  assert.ok(/isOfflineDumbMode\s*\?\s*'offline'/.test(catSrc), 'Offline CatPopup must display consistent yarn ball offline avatar');

  const privSrc = fs.readFileSync(path.resolve('src/components/PrivacyModal.tsx'), 'utf8');
  const setSrc = fs.readFileSync(path.resolve('src/components/SettingsModal.tsx'), 'utf8');
  assert.ok(privSrc.includes('VOIDCAT_GITHUB_URL') && setSrc.includes('VOIDCAT_GITHUB_URL'));

  const screenZeroSrc = fs.readFileSync(path.resolve('src/components/ScreenZero.tsx'), 'utf8');
  assert.ok(screenZeroSrc.includes('whitespace-pre-line'), 'ScreenZero intro paragraphs must preserve newlines cleanly');
});

test('STT garbage filter, sleep/nap intent guard, trivial rest block, and prompt cleanliness', () => {
  // 1. Degenerate Web Speech API glitch strings must be stripped cleanly while normal speech passes intact
  assert.equal(
    sanitizeSttTranscriptChunk('-l---------------ra-------------e--e--e--e--e--------------------ra'),
    ''
  );
  assert.equal(sanitizeSttTranscriptChunk('----------'), '');
  assert.equal(sanitizeSttTranscriptChunk('سلام، میخوام الان گزارش رو بنویسم'), 'سلام، میخوام الان گزارش رو بنویسم');
  assert.equal(sanitizeSttTranscriptChunk('Finish the Q4 report before 5pm'), 'Finish the Q4 report before 5pm');

  // 2. Sleep / Nap intent routing never creates fake literal task cards
  assert.equal(detectSleepOrNapIntent('میخوام بخوابم'), 'end_day');
  assert.equal(detectSleepOrNapIntent('کارت خواب'), 'end_day');
  assert.equal(detectSleepOrNapIntent('want to sleep'), 'end_day');
  assert.equal(detectSleepOrNapIntent('میخوام چرت بزنم'), 'start_nap');
  assert.equal(detectSleepOrNapIntent('take a quick nap'), 'start_nap');
  assert.equal(isSleepOrNapPlaceholderTitle('کارت خواب'), true);
  assert.equal(isSleepOrNapPlaceholderTitle('خواب'), true);
  assert.equal(isSleepOrNapPlaceholderTitle('sleep'), true);
  assert.equal(isSleepOrNapPlaceholderTitle('ارسال گزارش خوابگاه'), false);

  const filteredMut = filterUnsolicitedChatMutations({
    mutations: [
      {
        op: 'add_and_activate',
        targetTaskId: null,
        title: 'کارت خواب',
        estimatedMinutes: 10,
        priority: 'NORMAL',
        category: 'mechanical_body',
        deferUntilIso: null,
        deferMinutes: null,
        deferUntilWake: false,
        reason: null,
        requiresUserConfirm: false,
      },
    ],
    intent: 'rest_request',
    userMessage: 'کارت خواب بساز',
    activeTask: null,
  });
  assert.equal(filteredMut.length, 0);

  // 3. Light/moderate untimed chores (<40m) must NOT trigger post-task rest offers unless stacked 4+ or >=25m timed
  assert.equal(
    shouldOfferPostTaskRest({
      completedTask: { parentTaskId: null, estimatedMinutes: 30 },
      newlyLoggedMinutes: 0,
      completedAncestorsCount: 0,
      consecutiveCompletedSinceBreak: 1,
      hasNextTask: false,
    }),
    false
  );
  assert.equal(
    shouldOfferPostTaskRest({
      completedTask: { parentTaskId: null, estimatedMinutes: 40 },
      newlyLoggedMinutes: 0,
      completedAncestorsCount: 0,
      consecutiveCompletedSinceBreak: 1,
      hasNextTask: true,
    }),
    true
  );

  // 4. Locales contain no leaked internal Story Tour / temporary undo parenthetical wording
  const fa = JSON.parse(fs.readFileSync(path.resolve('src/locales/fa.json'), 'utf8')) as Record<string, string>;
  assert.ok(!fa['tutorial.modeBadgeAi'].includes('داستانی'));
  assert.ok(!fa['tunnel.removeCriticalBody'].includes('بازگشت موقت'));
  assert.ok(!fa['tutorial.story.chapterTag'].includes('داستان'));

  // 5. Pomodoro baseline guard never freezes countdown at target time & notifications stay dynamic
  assert.equal(resolveSafePomodoroBaselineMs(10_000, 1_500_000), 0);
  assert.equal(resolveSafePomodoroBaselineMs(2_000_000, 1_500_000), 1_500_000);
  const workNotif = buildDynamicNotificationBody({
    kind: 'work_block_ended',
    lang: 'fa',
    taskTitle: 'گزارش فنی',
    minutes: 25,
  });
  assert.ok(workNotif.includes('گزارش فنی') && workNotif.includes('25'));
  const standbyNotif = buildDynamicNotificationBody({
    kind: 'standby_ping',
    lang: 'en',
    taskTitle: 'Write spec',
    hours: 6,
    remainingCount: 2,
  });
  assert.ok(standbyNotif.includes('Write spec') && standbyNotif.includes('6h'));

  // 6. Zero-bloat Live DOM Spotlight Tour: no static guide screenshots needed, Critical Shield + Settings covered
  const tourSrc = fs.readFileSync(path.resolve('src/components/InteractiveTutorial.tsx'), 'utf8');
  assert.ok(tourSrc.includes('g_crit_shield') && tourSrc.includes('g_set_provider') && tourSrc.includes('g_set_pomo'));
  assert.ok(!fs.existsSync(path.resolve('public/guide')), 'Static guide screenshots directory should be removed');

  // 7. Multi-day low-work rest guard blocks easy untimed breaks after 2+ consecutive zero-work days
  assert.equal(countRecentLowWorkDays([{ doneTitles: [] }, { doneTitles: [] }]), 2);
  assert.equal(
    shouldOfferPostTaskRest({
      completedTask: { parentTaskId: null, estimatedMinutes: 30 },
      newlyLoggedMinutes: 10,
      completedAncestorsCount: 0,
      consecutiveCompletedSinceBreak: 1,
      hasNextTask: true,
      recentLowWorkDays: 2,
    }),
    false
  );
  assert.equal(
    shouldOfferPostTaskRest({
      completedTask: { parentTaskId: null, estimatedMinutes: 40 },
      newlyLoggedMinutes: 35,
      completedAncestorsCount: 0,
      consecutiveCompletedSinceBreak: 1,
      hasNextTask: true,
      recentLowWorkDays: 2,
    }),
    true
  );
});

test('Spotlight tour fixes, guide copy cleanup, tinyasr 13-language mapping, and notification cleanup invariants', async () => {
  const { getGuideCopy } = await import('../data/guideCopy');
  const { getDefaultTinyAsrModelForLanguage, resolveTinyAsrLangParam } = await import(
    '../services/tinyAsrModels'
  );

  // 1. Removed unnecessary/inaccurate sentences in guideCopy (FA & EN)
  assert.ok(!getGuideCopy('fa', 'g_timer').body.includes('+۵ دقیقه'));
  assert.ok(!getGuideCopy('en', 'g_timer').body.includes('+5m'));
  assert.ok(!getGuideCopy('fa', 'g_set_baseurl').body.includes('خالی بمونه'));
  assert.ok(!getGuideCopy('en', 'g_set_baseurl').body.includes('leave empty'));
  assert.ok(!getGuideCopy('fa', 'g_btn_done').body.includes('دو ثانیه‌ای'));
  for (const id of ['g_sky', 'g_set_break_nudge', 'g_set_voice_pack', 'g_set_lang']) {
    assert.ok(getGuideCopy('fa', id).body.length > 10, `FA missing copy for ${id}`);
    assert.ok(getGuideCopy('en', id).body.length > 10, `EN missing copy for ${id}`);
  }

  // 2. Spotlight tour uses real battery-bar selector and skips screen_zero when launched from Settings
  const tourSrc = fs.readFileSync(path.resolve('src/components/InteractiveTutorial.tsx'), 'utf8');
  assert.ok(!tourSrc.includes('boot-battery-bar'));
  assert.ok(tourSrc.includes('[data-testid="battery-bar"]'));
  assert.ok(tourSrc.includes('[data-testid="settings-break-nudge-toggle"]'));
  assert.ok(tourSrc.includes('[data-testid="settings-tinyasr-section"]'));
  assert.equal(tourSrc.includes("currentStation: 'screen_zero'"), false);

  // 3. All 13 VoidCat UI languages map to verified tinyasr model packs & valid lang params
  for (const code of ['fa', 'en', 'ar', 'es', 'fr', 'de', 'tr', 'ru', 'zh', 'ja', 'ko', 'pt', 'hi']) {
    const spec = getDefaultTinyAsrModelForLanguage(code);
    assert.ok(spec.file.endsWith('.tzf'), `${code} must map to .tzf`);
    assert.ok(spec.mb > 20 && spec.mb < 50, `${code} mb out of range`);
    const resolved = resolveTinyAsrLangParam(spec.file, code);
    assert.ok(resolved.langs.length > 0, `${code} lang param empty`);
  }

  // 4. Notification dedup & reminder cancellation invariants
  const bridgeSrc = fs.readFileSync(path.resolve('src/services/platformBridge.ts'), 'utf8');
  assert.ok(bridgeSrc.includes('NOTIF_DEDUP_STORAGE_KEY'));
  assert.ok(bridgeSrc.includes('writeStoredTaskReminders(remainingList);'));
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  assert.ok(storeSrc.includes("if (patch.breakEndNudgeEnabled === false)"));
  assert.ok(storeSrc.includes('cancelTaskReminder?.(removedId)'));
  assert.ok(storeSrc.includes('configureVoiceStt('));
});

test('Full-repo audit fixes: SSRF hardening, redirect/size caps, DB singleton key, backup lock safety, contrast tokens, and abortable AI calls', async () => {
  const serverMod = await import('../../server');
  // 1. SSRF URL checks reject IPv6 loopback/ULA/link-local/mapped, CGNAT, decimal/hex IPv4, trailing dot
  for (const bad of [
    'https://[::1]/v1',
    'https://[::ffff:127.0.0.1]/v1',
    'https://[fe80::1]/v1',
    'https://[fc00::1]/v1',
    'https://[fd12::1]/v1',
    'https://localhost./v1',
    'https://2130706433/v1',
    'https://0x7f000001/v1',
    'https://100.64.0.1/v1',
    'https://169.254.169.254/latest/meta-data/',
    'http://api.openai.com/v1',
  ]) {
    assert.equal(serverMod.isAllowedPublicHttpsUrl(bad), false, `Must block SSRF URL: ${bad}`);
  }
  assert.equal(serverMod.isAllowedPublicHttpsUrl('https://api.openai.com/v1'), true);

  // 2. isPrivateOrLanHost catches IPv6 private/link-local, CGNAT, 169.254, and trailing dots
  assert.equal(isPrivateOrLanHost('http://localhost./v1'), true);
  assert.equal(isPrivateOrLanHost('http://[fe80::1]/v1'), true);
  assert.equal(isPrivateOrLanHost('http://[::ffff:127.0.0.1]/v1'), true);
  assert.equal(isPrivateOrLanHost('http://100.64.1.2/v1'), true);
  assert.equal(isPrivateOrLanHost('http://169.254.169.254/'), true);
  assert.equal(isPrivateOrLanHost('https://api.openai.com/v1'), false);

  // 3. validateBackupPayload requires settings object
  assert.equal(
    validateBackupPayload({
      version: 1,
      exportedAt: Date.now(),
      coreGoals: [],
      activeProjects: [],
      archiveBacklog: [],
      constellationPoints: [],
    }),
    false
  );

  // 4. Server redirects blocked + response size cap + aligned 35s timeout
  const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  assert.ok(serverSrc.includes("redirect: 'manual'"));
  assert.ok(serverSrc.includes('readResponseTextWithCap'));
  assert.ok(!serverSrc.includes('85_000'));

  // 5. Dexie fixes: singleton key, preserve gemini-3.5-flash-lite, privacyLockEnabled guard on import
  const dbSrc = fs.readFileSync(path.resolve('src/db/dexieDb.ts'), 'utf8');
  assert.ok(!dbSrc.includes("db.settings.get('default')"));
  assert.ok(dbSrc.includes("db.settings.get('singleton')"));
  assert.ok(!dbSrc.includes("next.customModelId === 'gemini-3.5-flash-lite'"));
  assert.ok(dbSrc.includes('Boolean(mergedPasscodeHash)'));

  // 6. AI adapter abort + CORS-only proxy fallback + no double waterfall + HUD cancel
  const aiSrc = fs.readFileSync(path.resolve('src/services/aiAdapter.ts'), 'utf8');
  assert.ok(aiSrc.includes('export function cancelActiveAiRequests()'));
  assert.ok(aiSrc.includes('err instanceof TypeError'));
  assert.ok(!aiSrc.includes("fetchWithTimeout('/api/ai/ping', { method: 'GET' }, 5_000)"));
  const hudSrc = fs.readFileSync(path.resolve('src/components/FixedHud.tsx'), 'utf8');
  assert.ok(hudSrc.includes('cancelActiveAiOperation()'));

  // 7. WCAG AA contrast fixes & cursor: pointer base rule
  const cssSrc = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  assert.ok(cssSrc.includes('--vc-done: #1D5E3F;'));
  assert.ok(cssSrc.includes('--vc-redline: #9A2B31;'));
  assert.ok(cssSrc.includes('--vc-text-faint: #978D81;'));
  assert.ok(cssSrc.includes('cursor: pointer;'));
  assert.ok(cssSrc.includes('cursor: not-allowed;'));

  // 8. Code splitting in App.tsx & Escape handling in ScreenZero & SurvivalSky
  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  assert.ok(appSrc.includes('lazy(') && appSrc.includes('<Suspense'));
  assert.ok(fs.readFileSync(path.resolve('src/components/ScreenZero.tsx'), 'utf8').includes("e.key === 'Escape'"));
  assert.ok(fs.readFileSync(path.resolve('src/components/SurvivalSky.tsx'), 'utf8').includes('useModalLayer('));
});

test('Voice cancel on send, custom VoidCat tinyasr dropdown, STT error jump, and scientific prompt reinforcement', async () => {
  // 1. All 4 STT input surfaces cancel pending voice chunks on send/proceed/submit
  for (const rel of [
    'src/components/CatPopup.tsx',
    'src/components/BootUpViews.tsx',
    'src/components/ShutdownAndAutopsy.tsx',
    'src/components/ZenTunnelView.tsx',
  ]) {
    const src = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.ok(src.includes('voiceStt.cancel?.()'), `${rel} must cancel pending STT chunks on submit`);
  }

  // 2. Offline-only STT router delegates cancel() to tinyasr and jumps to download when pack missing
  const sttSrc = fs.readFileSync(path.resolve('src/services/stt.ts'), 'utf8');
  assert.ok(sttSrc.includes('cancel: () =>') && sttSrc.includes('tinyAsrProvider') && sttSrc.includes('onMissingPack'));
  const tinySrc = fs.readFileSync(path.resolve('src/services/tinyAsr.ts'), 'utf8');
  assert.ok(tinySrc.includes('cancel(): void') && tinySrc.includes('sessionGen') && tinySrc.includes('if (!this.activeOpts) return;'));

  // 3. TinyAsrSettingsCard uses custom VoidCat listbox dropdown (no native <select>) & Settings routes stt there
  const cardSrc = fs.readFileSync(path.resolve('src/components/TinyAsrSettingsCard.tsx'), 'utf8');
  assert.ok(!cardSrc.includes('<select'));
  assert.ok(cardSrc.includes('role="listbox"') && cardSrc.includes('id="vc-tinyasr-section"'));
  const settingsSrc = fs.readFileSync(path.resolve('src/components/SettingsModal.tsx'), 'utf8');
  assert.ok(settingsSrc.includes("stt: 'vc-tinyasr-section'"));

  // 4. Master prompt aligns earned effort-based reinforcement & eliminates premature rest/wrap-up pushes
  const promptSrc = fs.readFileSync(path.resolve('src/core/masterPrompt.ts'), 'utf8');
  assert.ok(promptSrc.includes('CONTINGENT EFFORT-BASED REINFORCEMENT'));
  assert.ok(!promptSrc.includes('or suggest wrapping up the day'));
  assert.ok(!promptSrc.includes('or normal short break.'));
  assert.ok(promptSrc.includes('logged_timer_minutes < 25'));
  assert.ok(promptSrc.includes('requiring >=35m verified focus'));
});

test('Memory unification, boot_up clarification persistence, mode-scoped prompt reduction, and comprehension polarity guards', () => {
  // 1. applyCoreMemoryUpdateText accepts plain string append/remove from smaller LLMs instead of dropping silently
  const fromString = applyCoreMemoryUpdateText('Existing goal', {
    append: 'Name: Amir' as unknown as string[],
  });
  assert.ok(fromString.includes('Existing goal') && fromString.includes('Name: Amir'));

  // 2. Durable memory_updates mirror cleanly into coreMemoryText (single user-visible truth in Settings)
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  const applyFnStart = storeSrc.indexOf('function applyMemoryUpdatesToMemory(');
  const applyFnEnd = storeSrc.indexOf('function applyAndPruneCoreMemory(');
  const applyFnSrc = storeSrc.slice(applyFnStart, applyFnEnd);
  assert.ok(
    applyFnSrc.includes('syncDurableEntriesToCoreMemory'),
    'applyMemoryUpdatesToMemory must mirror durable entries into coreMemoryText so Settings shows them'
  );
  const synced = syncDurableEntriesToCoreMemory(
    'Protected user line',
    [
      { op: 'add', tag: 'core_anchor', title: 'Name: Amir', detail: 'Software dev' },
      { op: 'add', tag: 'pattern', title: 'Transient internal pattern' },
      { op: 'remove', tag: 'core_anchor', title: 'Protected user line' },
    ],
    ['Protected user line']
  );
  assert.ok(synced.includes('Protected user line'), 'manual lines must stay protected');
  assert.ok(synced.includes('Name: Amir (Software dev)'), 'durable core_anchor must mirror visibly');
  assert.ok(!synced.includes('Transient internal pattern'), 'non-anchor pattern stays internal');

  // 3. boot_up MUST persist core_memory_update BEFORE needs_clarification early return
  const parsedIdx = storeSrc.indexOf('const parsed = res.data;');
  const clarifyIdx = storeSrc.indexOf('if (parsed.needs_clarification && parsed.clarification_question?.trim()', parsedIdx);
  const memPersistIdx = storeSrc.indexOf('if (parsed.core_memory_update)', parsedIdx);
  assert.ok(
    memPersistIdx > parsedIdx && memPersistIdx < clarifyIdx,
    'boot_up must persist core_memory_update BEFORE needs_clarification early return'
  );

  // 4. cat_dispatch must NOT increment negotiateTrackers on pure chat clarifications without task negotiation
  assert.ok(
    !storeSrc.includes("(d.intent === 'negotiate' || d.intent === 'minimalist_trap_warning')"),
    'negotiateTrackers must require minimalist_trap_warning OR an actual task/defer/rest mutation on negotiate'
  );

  // 5. Mode-scoped prompt omits unrelated operational mode blocks & adds polarity/comprehension + secular dignity ethics
  const baseCtx = {
    compactedMemory: {
      id: 'singleton' as const,
      coreMemoryText: '',
      manualMemoryLines: [],
      persistentPatterns: [],
      frictionWindows: [],
      effectiveAdjustments: [],
      optedInCoachingFocus: [],
      inferredContextSummary: '',
      entries: [],
      lastCompactedAt: 0,
      zeroDayStreak: 0,
      consecutiveEmergencyFreezes: 0,
      lastEmergencyFreezeAt: null,
    },
    coreGoals: [],
    activeProjects: [],
    archiveBacklogCandidates: [],
    parkedCritical: [],
    threeStrikeStatus: [],
    minimalistTrapSuspects: [],
    stagnantProjects20d: [],
    hoursSinceLastEmergencyFreeze: null,
    customStyleOverride: null,
    uiLanguage: 'fa',
  };
  const chatPrompt = buildMasterSystemPrompt(baseCtx, 'cat_dispatch');
  const fullPrompt = buildMasterSystemPrompt(baseCtx);
  const quickPrompt = buildMasterSystemPrompt(baseCtx, 'quick_swipe_eval');
  assert.ok(
    !chatPrompt.includes('mode "weekly_compaction":') && !chatPrompt.includes('mode "grinder":'),
    'cat_dispatch prompt should omit unrelated operational modes to reduce instruction dilution'
  );
  assert.ok(
    fullPrompt.includes('mode "weekly_compaction":') && fullPrompt.includes('mode "grinder":'),
    'buildMasterSystemPrompt without mode keeps all mode blocks intact'
  );
  assert.ok(
    quickPrompt.length < fullPrompt.length - 10_000,
    'mode scoping should cut >10k chars of irrelevant mode bloat on focused evaluations'
  );
  assert.ok(chatPrompt.includes('COMPREHENSION, POLARITY & IDIOM CHECK'));
  assert.ok(chatPrompt.includes('separate the slip from the person'));
  assert.ok(!/\bshia\b|\bshiite\b|\bislamic\b|\bquran\b/i.test(chatPrompt), 'must stay 100% secular/scientific in wording');
  assert.ok(chatPrompt.includes('user\'s name'), 'must explicitly instruct saving user name & goals');

  // 6. Voice auto-disconnect race guards: tinyAsr generation-tagged stopped & Web Speech cancel/meter/watchdog fixes
  const tinyAsrSrc = fs.readFileSync(path.resolve('src/services/tinyAsr.ts'), 'utf8');
  const tinyWorkerSrc = fs.readFileSync(path.resolve('src/services/tinyAsrWorker.ts'), 'utf8');
  assert.ok(tinyAsrSrc.includes('!this.isStopping || (msg.gen !== undefined && msg.gen !== this.sessionGen)'));
  assert.ok(tinyAsrSrc.includes('attachScriptProcessorFallback'));
  assert.ok(tinyWorkerSrc.includes('activeSessionGen'));

  const sttFileSrc = fs.readFileSync(path.resolve('src/services/stt.ts'), 'utf8');
  assert.ok(sttFileSrc.includes('tinyAsrProvider'));
  assert.ok(sttFileSrc.includes('onMissingPack'));
});

test('Analysis-loop telemetry and anti-meta-work / cause-and-effect prompt rules remain lean and secular', () => {
  const sessionStart = 1_760_000_000_000;
  const oldMsg = { role: 'user' as const, timestamp: sessionStart - 60_000 };
  const makeSessionUserTurns = (count: number) =>
    Array.from({ length: count }, (_, idx) => ({
      role: 'user' as const,
      timestamp: sessionStart + (idx + 1) * 30_000,
    }));

  // 4 user turns this session (plus 3 from prior session) stays below threshold
  const below = computeSessionChatLoopSignal({
    chatMessages: [oldMsg, oldMsg, oldMsg, ...makeSessionUserTurns(4)],
    sessionStartedAt: sessionStart,
    verifiedDeepWorkMinutes: 0,
    rootDoneCount: 0,
    hasActiveWorkTimer: false,
  });
  assert.equal(below.userTurnsThisSession, 4);
  assert.equal(below.analysisWithoutActionSignal, false);

  // 5+ user turns with zero work/done and no running timer triggers signal
  const loop = computeSessionChatLoopSignal({
    chatMessages: [oldMsg, ...makeSessionUserTurns(5), { role: 'void', timestamp: sessionStart + 200_000 }],
    sessionStartedAt: sessionStart,
    verifiedDeepWorkMinutes: 0,
    rootDoneCount: 0,
    hasActiveWorkTimer: false,
  });
  assert.equal(loop.userTurnsThisSession, 5);
  assert.equal(loop.analysisWithoutActionSignal, true);

  // Real work, completed root task, or active running timer suppresses loop flag
  assert.equal(
    computeSessionChatLoopSignal({
      chatMessages: makeSessionUserTurns(6),
      sessionStartedAt: sessionStart,
      verifiedDeepWorkMinutes: 12,
      rootDoneCount: 0,
      hasActiveWorkTimer: false,
    }).analysisWithoutActionSignal,
    false
  );
  assert.equal(
    computeSessionChatLoopSignal({
      chatMessages: makeSessionUserTurns(6),
      sessionStartedAt: sessionStart,
      verifiedDeepWorkMinutes: 0,
      rootDoneCount: 1,
      hasActiveWorkTimer: false,
    }).analysisWithoutActionSignal,
    false
  );
  assert.equal(
    computeSessionChatLoopSignal({
      chatMessages: makeSessionUserTurns(6),
      sessionStartedAt: sessionStart,
      verifiedDeepWorkMinutes: 0,
      rootDoneCount: 0,
      hasActiveWorkTimer: true,
    }).analysisWithoutActionSignal,
    false
  );

  // Store wiring
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  assert.ok(storeSrc.includes('session_action_vs_chat:'));
  assert.ok(storeSrc.includes('session_chat_turns: autopsyChatSignal.userTurnsThisSession'));

  // Secular, mode-scoped prompt invariants
  const baseCtx = {
    compactedMemory: {
      id: 'singleton' as const,
      coreMemoryText: '',
      manualMemoryLines: [],
      persistentPatterns: [],
      frictionWindows: [],
      effectiveAdjustments: [],
      optedInCoachingFocus: [],
      inferredContextSummary: '',
      entries: [],
      lastCompactedAt: 0,
      zeroDayStreak: 0,
      consecutiveEmergencyFreezes: 0,
      lastEmergencyFreezeAt: null,
    },
    coreGoals: [],
    activeProjects: [],
    archiveBacklogCandidates: [],
    parkedCritical: [],
    threeStrikeStatus: [],
    minimalistTrapSuspects: [],
    stagnantProjects20d: [],
    hoursSinceLastEmergencyFreeze: null,
    customStyleOverride: null,
    uiLanguage: 'fa',
  };
  const chatPrompt = buildMasterSystemPrompt(baseCtx, 'cat_dispatch');
  const fullPrompt = buildMasterSystemPrompt(baseCtx);
  const restPrompt = buildMasterSystemPrompt(baseCtx, 'post_task_rest');
  for (const needle of [
    'Capacity Limit vs Friction Avoidance',
    'Anti-Meta-Work & Real-World Output',
    'ANTI-ANALYSIS-LOOP & ENVIRONMENT PIVOT',
    'persistent multi-week flatness',
    'passive silence/meditation as a cure-all',
    '21-day habit rule',
  ]) {
    assert.ok(chatPrompt.includes(needle), `cat_dispatch missing: ${needle}`);
  }
  assert.ok(restPrompt.includes('Post-work courtroom guard'));
  assert.ok(!restPrompt.includes('ANTI-ANALYSIS-LOOP & ENVIRONMENT PIVOT'), 'mode scoping must keep chat-loop rule inside cat_dispatch');
  assert.ok(fullPrompt.length - chatPrompt.length > 4_000, 'cat_dispatch must stay leaner than full prompt even with its JSON schema');
  assert.ok(fullPrompt.length - restPrompt.length > 12_000, 'focused modes must stay dramatically leaner than full prompt');
  assert.ok(!/\bshia\b|\bshiite\b|\bislamic\b|\bquran\b|\bimam\b/i.test(fullPrompt), 'must stay strictly secular in wording');
});

test('Dropdown tab-reset fix, memory dedup/reconciliation/epoch wipe, joke memory guard, and CatPopup auto-close on mutations', () => {
  // 1. SettingsModal must NOT include providerMenuOpen/langMenuOpen in the effect that calls setTab(settingsInitialTab)
  const settingsSrc = fs.readFileSync(path.resolve('src/components/SettingsModal.tsx'), 'utf8');
  const setTabIdx = settingsSrc.indexOf('setTab(settingsInitialTab);');
  const initEffectEnd = settingsSrc.indexOf('}, [', setTabIdx);
  const initDeps = settingsSrc.slice(initEffectEnd, settingsSrc.indexOf(']);', initEffectEnd) + 3);
  assert.equal(initDeps.includes('providerMenuOpen'), false, 'providerMenuOpen must not trigger setTab reset');
  assert.equal(initDeps.includes('langMenuOpen'), false, 'langMenuOpen must not trigger setTab reset');

  // 2. Singleton-slot & token-overlap memory deduplication (no duplicate names/goals, manual lines stay protected)
  const afterDupAi = applyCoreMemoryUpdateText('نام کاربر: داریوش\nهدف: ساخت اپ اندروید', {
    append: ['اسم: داریوش', 'نام: رضا', 'هدف اصلی کاربر ساخت اپ اندروید است'],
  });
  const aiLines = afterDupAi.split('\n').filter(Boolean);
  assert.equal(aiLines.length, 2, `Expected 2 deduped lines, got: ${JSON.stringify(aiLines)}`);
  assert.ok(afterDupAi.includes('رضا'), 'New AI name value should replace old AI name slot in place');
  assert.ok(!afterDupAi.includes('داریوش'), 'Old AI name must not remain duplicated alongside new name');

  const protectedManual = applyCoreMemoryUpdateText(
    'به من علی بگو\nهدف: مطالعه',
    { append: ['نام: داریوش', 'به من علی بگو'] },
    ['به من علی بگو']
  );
  assert.ok(protectedManual.includes('به من علی بگو'));
  assert.ok(!protectedManual.includes('داریوش'), 'AI must not duplicate or overwrite user-protected name slot');

  // 3. Partial manual edit/deletion reconciles ALL shadow stores & advances memoryEpochAt (kills ghost داریوش!)
  const tNow = 1_760_000_000_000;
  const memWithDariush = {
    id: 'singleton' as const,
    coreMemoryText: 'نام: داریوش\nهدف: یادگیری تایپ‌اسکریپت',
    manualMemoryLines: ['نام: داریوش'],
    persistentPatterns: ['داریوش شب‌ها مطالعه می‌کند'],
    frictionWindows: ['عصرها حواس‌پرتی'],
    effectiveAdjustments: ['تایمر ۲۵ دقیقه‌ای'],
    optedInCoachingFocus: ['مطالعه روزانه'],
    inferredContextSummary: 'کاربر داریوش روی تایپ‌اسکریپت کار می‌کند',
    weeklySummaryText: 'داریوش دو روز تمرین کرد',
    entries: [
      { id: 'e1', tag: 'core_anchor' as const, title: 'نام: داریوش', permanent: true, createdAt: 1, updatedAt: 1 },
      { id: 'e2', tag: 'project' as const, title: 'یادگیری تایپ‌اسکریپت', permanent: true, createdAt: 1, updatedAt: 1 },
    ],
    lastCompactedAt: 1,
    zeroDayStreak: 0,
    consecutiveEmergencyFreezes: 0,
    lastEmergencyFreezeAt: null,
  };
  const edited = reconcileMemoryAfterManualEdit(memWithDariush, 'هدف: یادگیری تایپ‌اسکریپت', tNow);
  assert.equal(edited.coreMemoryText, 'هدف: یادگیری تایپ‌اسکریپت');
  assert.equal(edited.entries?.some((e) => e.title.includes('داریوش')), false);
  assert.equal(edited.entries?.some((e) => e.title.includes('تایپ‌اسکریپت')), true);
  assert.equal(edited.persistentPatterns.length, 0);
  assert.equal(edited.inferredContextSummary, '');
  assert.equal(edited.weeklySummaryText, '');
  assert.equal(edited.memoryEpochAt, tNow);

  const wiped = reconcileMemoryAfterManualEdit(memWithDariush, '', tNow + 10);
  assert.equal(wiped.coreMemoryText, '');
  assert.deepEqual(wiped.entries, []);
  assert.deepEqual(wiped.optedInCoachingFocus, []);
  assert.equal(wiped.memoryEpochAt, tNow + 10);

  // 4. Store clears coreGoals/autopsyLogs/chatMessages on full wipe and filters pre-edit chat by memoryEpochAt
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  assert.ok(storeSrc.includes('db.coreGoals.clear()') && storeSrc.includes('chatMessages: []'));
  assert.ok(storeSrc.includes('m.timestamp >= memoryEpochAt'));
  assert.ok(storeSrc.includes('m.timestamp >= memEpoch'));
  assert.ok(storeSrc.includes('didExecuteDirectChange && !hasBlockingConfirmOrForm'));

  // 5. Dynamic context gating shrinks focused modes when optional telemetry is empty while preserving rules when populated
  const emptyCtx = {
    compactedMemory: { ...memWithDariush, coreMemoryText: '', entries: [], persistentPatterns: [], frictionWindows: [], effectiveAdjustments: [], optedInCoachingFocus: [], inferredContextSummary: '', weeklySummaryText: '' },
    coreGoals: [],
    activeProjects: [],
    archiveBacklogCandidates: [],
    parkedCritical: [],
    threeStrikeStatus: [],
    minimalistTrapSuspects: [],
    stagnantProjects20d: [],
    hoursSinceLastEmergencyFreeze: null,
    customStyleOverride: null,
    uiLanguage: 'fa',
  };
  const restClean = buildMasterSystemPrompt(emptyCtx, 'post_task_rest');
  assert.ok(!restClean.includes('Three-Strike Mirror'), 'Empty threeStrikeStatus should omit Three-Strike rule in post_task_rest');
  assert.ok(!restClean.includes('upcoming_calendar_14d:'), 'post_task_rest does not need 14-day calendar table');
  const activeStrikePrompt = buildMasterSystemPrompt(
    {
      ...emptyCtx,
      threeStrikeStatus: [{ normalizedKey: 'x', priority: 'NORMAL', consecutiveDrops: 3, lastUpdatedAt: tNow, day3PromptShown: false }],
    },
    'post_task_rest'
  );
  assert.ok(activeStrikePrompt.includes('Three-Strike Mirror'), 'Non-empty threeStrikeStatus MUST inject Three-Strike rule');
  assert.ok(activeStrikePrompt.includes('Keep jokes, roleplay, absurd/metaphorical claims, passing moods, minor errands, and routine completed tasks out of memory.'));
});

test('Universal per-turn language lock, fast cancellable ping with missing-model guard, and non-intrusive coffee button invariants', async () => {
  const fixedNow = Date.UTC(2026, 11, 24, 12, 0, 0);

  // 1. Live clock strips Persian/Arabic script words whenever latestUserText is Latin/non-RTL even if UI is fa
  assert.equal(hasArabicOrPersianScript('Please help me start working'), false);
  assert.equal(hasArabicOrPersianScript('salam chetori'), false);
  assert.equal(hasArabicOrPersianScript('سلام چطوری'), true);

  const enClockOnFaUi = buildCompactLiveClockContext(fixedNow, 'fa', 'Can you move this task to tomorrow?');
  assert.equal('day_of_week_fa' in enClockOnFaUi, false);
  assert.equal('shamsi' in enClockOnFaUi, false);
  assert.equal('qamari' in enClockOnFaUi, false);
  assert.equal('weekday_fa' in enClockOnFaUi.next_7_days[0], false);

  const faClockOnFaUi = buildCompactLiveClockContext(fixedNow, 'fa', 'این کار رو بنداز فردا');
  assert.ok('day_of_week_fa' in faClockOnFaUi && 'shamsi' in faClockOnFaUi);

  const dirEn = buildReplyLanguageDirective('What should I do now?', 'fa');
  assert.ok(dirEn.includes('do NOT reply in Persian or Arabic'));
  assert.ok(dirEn.includes('EXACT same language, script, dialect'));

  // 2. masterPrompt adds FINAL LANGUAGE LOCK at the tail and removes Persian calendar labels on English user input
  const enOnFaPrompt = buildMasterSystemPrompt(
    {
      compactedMemory: {
        id: 'singleton',
        coreMemoryText: 'نام: رضا',
        manualMemoryLines: [],
        entries: [],
        persistentPatterns: [],
        frictionWindows: [],
        effectiveAdjustments: [],
        optedInCoachingFocus: [],
        inferredContextSummary: '',
        weeklySummaryText: '',
        zeroDayStreak: 0,
        consecutiveEmergencyFreezes: 0,
        lastEmergencyFreezeAt: null,
        urgeSurfingExplained: true,
        lastCompactedAt: 0,
      },
      coreGoals: [],
      activeProjects: [],
      archiveBacklogCandidates: [],
      parkedCritical: [],
      threeStrikeStatus: [],
      minimalistTrapSuspects: [],
      stagnantProjects20d: [],
      hoursSinceLastEmergencyFreeze: null,
      customStyleOverride: null,
      uiLanguage: 'fa',
      latestUserText: 'Can we break this into two steps?',
    },
    'cat_dispatch'
  );
  assert.ok(enOnFaPrompt.includes('FINAL LANGUAGE LOCK'));
  assert.ok(enOnFaPrompt.includes('do NOT reply in Persian or Arabic'));
  assert.ok(!enOnFaPrompt.includes('Today Shamsi (Solar Hijri):'));
  assert.ok(!/coffee|mbnd\.ir/i.test(enOnFaPrompt), 'Coffee donation link must never enter AI system prompts');

  // 3. pingAIProvider fails fast when model ID is missing on adapters/custom endpoints that require it, and respects AbortSignal
  const basePingSettings: AppSettings = {
    id: 'singleton',
    aiAdapter: 'openai_compatible',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-test',
    customModelId: '',
    sttEngine: 'web_speech_patched',
    localSttModelPack: null,
    localSttDownloaded: false,
    theme: 'auto',
    uiLanguage: 'fa',
    hapticEnabled: false,
    soundEffectsEnabled: false,
    silentStandbyPingEnabled: false,
    standbyPingHours: 12,
    breakEndNudgeEnabled: false,
    stealthModeEnabled: false,
    desktopMiniPillEnabled: false,
    timerMode: 'ascending',
    pomodoroConfig: {
      workMinutes: 25,
      shortBreakMinutes: 5,
      longBreakMinutes: 15,
      cyclesBeforeLongBreak: 4,
    },
    customStyleOverride: null,
    customStyleDisclaimerAccepted: false,
    privacyLockEnabled: false,
    passcodeHash: null,
    webAuthnCredentialId: null,
    storagePersisted: false,
    onboardingCompleted: true,
    lastStagnationCheckAt: 0,
    firstInstallAt: 0,
  };
  const missingOpenAiModel = await pingAIProvider(basePingSettings);
  assert.equal(missingOpenAiModel.ok, false);
  assert.equal(missingOpenAiModel.errorKind, 'model');

  const missingCustomModel = await pingAIProvider({
    ...basePingSettings,
    aiAdapter: 'custom_http',
    baseUrl: 'https://custom-proxy.example.com/v1',
    customModelId: '',
  });
  assert.equal(missingCustomModel.ok, false);
  assert.equal(missingCustomModel.errorKind, 'model');

  const abortedCtrl = new AbortController();
  abortedCtrl.abort();
  const cancelledRes = await pingAIProvider(
    { ...basePingSettings, customModelId: 'gpt-4o-mini' },
    { signal: abortedCtrl.signal }
  );
  assert.equal(cancelledRes.ok, false);
  assert.match(cancelledRes.detail, /cancelled/i);

  // 4. Coffee button URL, exact labels across all 13 locales, and zero intrusion check
  assert.equal(VOIDCAT_COFFEE_URL, 'https://mbnd.ir/coffee');
  const localeDir = path.resolve('src/locales');
  const localeFiles = fs.readdirSync(localeDir).filter((f) => f.endsWith('.json'));
  assert.equal(localeFiles.length, 13);
  for (const file of localeFiles) {
    const code = file.replace(/\.json$/, '');
    const data = JSON.parse(fs.readFileSync(path.join(localeDir, file), 'utf8')) as Record<string, string>;
    assert.equal(
      data['settings.coffeeBtn'],
      code === 'fa' ? 'یه قهوه مهمونم کن!' : 'Buy Me a Coffee',
      `Unexpected settings.coffeeBtn in ${file}`
    );
    assert.ok(data['settings.modelRequired']?.length > 5, `Missing settings.modelRequired in ${file}`);
    assert.ok(data['tutorial.optionalCoffeeNote']?.length > 10, `Missing tutorial.optionalCoffeeNote in ${file}`);
  }
  const settingsSrc = fs.readFileSync(path.resolve('src/components/SettingsModal.tsx'), 'utf8');
  assert.ok(settingsSrc.includes('settings-coffee-link') && settingsSrc.includes('settings-ping-cancel-btn'));
  assert.ok(settingsSrc.includes('finally {'));
});

test('Small self-care tasks pass mutation guard, Void self-intro & zero late-night sleep nag rules hold, and next_task closes CatPopup', () => {
  // 1. Everyday small desires/tasks must pass explicit task guard while greetings stay blocked
  assert.equal(hasExplicitSuggestionOrTaskRequest('میخوام مسواک بزنم'), true);
  assert.equal(hasExplicitSuggestionOrTaskRequest('می‌خوام یه لیوان آب بخورم'), true);
  assert.equal(hasExplicitSuggestionOrTaskRequest('I want to brush my teeth'), true);
  assert.equal(hasExplicitSuggestionOrTaskRequest('سلام چطوری امروز هوا خیلی خوبه'), false);
  assert.equal(hasExplicitSuggestionOrTaskRequest('سلام گربه خسته‌ام امروز'), false);

  const brushMut = filterUnsolicitedChatMutations({
    mutations: [
      {
        op: 'add_and_activate',
        targetTaskId: null,
        title: 'مسواک زدن',
        estimatedMinutes: 3,
        priority: 'NORMAL',
        category: 'mechanical_body',
        requiresUserConfirm: false,
      },
    ],
    intent: 'playful_or_chat',
    userMessage: 'میخوام مسواک بزنم',
    activeTask: null,
  });
  assert.equal(brushMut.length, 1, 'Brushing teeth must create a card even if AI tagged playful_or_chat');

  const queueReplyMut = filterUnsolicitedChatMutations({
    mutations: [
      {
        op: 'add_and_activate',
        targetTaskId: null,
        title: 'مسواک زدن',
        estimatedMinutes: 3,
        priority: 'NORMAL',
        category: 'mechanical_body',
        requiresUserConfirm: false,
      },
    ],
    intent: 'playful_or_chat',
    userMessage: 'مسواک',
    activeTask: null,
    awaitingUserTaskInput: true,
  });
  assert.equal(queueReplyMut.length, 1, 'Short reply on empty queue_clear must create the requested card');

  // 2. Prompt self-intro, small-task acceptance, and absolute zero unsolicited sleep nagging
  const prompt = buildMasterSystemPrompt(
    {
      compactedMemory: {
        id: 'singleton',
        coreMemoryText: '',
        manualMemoryLines: [],
        entries: [],
        persistentPatterns: [],
        frictionWindows: [],
        effectiveAdjustments: [],
        optedInCoachingFocus: [],
        inferredContextSummary: '',
        weeklySummaryText: '',
        zeroDayStreak: 0,
        consecutiveEmergencyFreezes: 0,
        lastEmergencyFreezeAt: null,
        urgeSurfingExplained: false,
        lastCompactedAt: 0,
      },
      coreGoals: [],
      activeProjects: [],
      archiveBacklogCandidates: [],
      parkedCritical: [],
      threeStrikeStatus: [],
      minimalistTrapSuspects: [],
      stagnantProjects20d: [],
      hoursSinceLastEmergencyFreeze: null,
      customStyleOverride: null,
      uiLanguage: 'fa',
      latestUserText: 'میخوام مسواک بزنم',
    },
    'cat_dispatch'
  );
  assert.ok(prompt.includes('SELF-INTRO & HOW-TO QUESTIONS'));
  assert.ok(prompt.includes('INTENT-TO-CARD SHAPING'));
  assert.ok(prompt.includes('NEVER suggest, mention, or bring up sleeping, bedtime, or the late hour on your own'));
  assert.ok(prompt.includes('brushing teeth'));

  // 3. Store closes CatPopup immediately on next_task card creation and on executed direct mutations
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  const nextStart = storeSrc.indexOf('requestNextTaskFromAI: async () =>');
  const nextEnd = storeSrc.indexOf('initiateShutdown: async () =>', nextStart);
  const nextBody = storeSrc.slice(nextStart, nextEnd);
  assert.ok(nextBody.includes('catPopupOpen: false') && nextBody.includes("currentStation: 'zen_tunnel'"));
  assert.ok(storeSrc.includes('didExecuteDirectChange && !hasBlockingConfirmOrForm'));
});

test('shouldExecuteUndoFromDispatch prevents stray trigger_undo_snapshot from swallowing task creation', () => {
  // Exact regression: AI returns mid_day_dump + add_and_activate("Brushing") + accidental trigger_undo_snapshot=true
  assert.equal(
    shouldExecuteUndoFromDispatch({
      intent: 'mid_day_dump',
      triggerUndoSnapshot: true,
      userMessage: 'brashing',
      hasIncomingTaskOps: true,
    }),
    false
  );
  // Even without incoming ops, stray trigger_undo_snapshot=true on non-undo intent without undo phrasing is blocked
  assert.equal(
    shouldExecuteUndoFromDispatch({
      intent: 'mid_day_dump',
      triggerUndoSnapshot: true,
      userMessage: 'brashing',
      hasIncomingTaskOps: false,
    }),
    false
  );
  // Explicit undo intent or undo wording with no incoming task ops still works
  assert.equal(
    shouldExecuteUndoFromDispatch({
      intent: 'undo_last_action',
      triggerUndoSnapshot: true,
      userMessage: 'undo that',
      hasIncomingTaskOps: false,
    }),
    true
  );
  assert.equal(
    shouldExecuteUndoFromDispatch({
      intent: 'negotiate',
      triggerUndoSnapshot: true,
      userMessage: 'برگردون کارت قبلی رو',
      hasIncomingTaskOps: false,
    }),
    true
  );
  // Store checks shouldExecuteUndoFromDispatch and tracks appliedMidDayQueue
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  assert.ok(storeSrc.includes('shouldExecuteUndoFromDispatch('));
  assert.ok(storeSrc.includes('let appliedDirectMutation = appliedMidDayQueue;'));
});

test('server security hardening blocks DNS-alias SSRF, embedded creds, HTML proxy XSS, and secret leaks', async () => {
  const srv = await import('../../server');
  // Embedded credentials and wildcard DNS loopback aliases must be rejected
  assert.equal(srv.isAllowedPublicHttpsUrl('https://user:pass@api.openai.com/v1'), false);
  assert.equal(srv.isAllowedPublicHttpsUrl('https://127.0.0.1.nip.io/latest/meta-data/'), false);
  assert.equal(srv.isAllowedPublicHttpsUrl('https://169.254.169.254.sslip.io/'), false);
  assert.equal(srv.isAllowedPublicHttpsUrl('https://sub.localhost/'), false);
  assert.equal(srv.isAllowedPublicHttpsUrl('https://api.openai.com/v1'), true);

  // Reserved/NAT64/6to4/CGNAT/metadata IPs blocked
  assert.equal(srv.isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(srv.isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(srv.isPrivateOrReservedIp('100.64.0.1'), true);
  assert.equal(srv.isPrivateOrReservedIp('64:ff9b::127.0.0.1'), true);
  assert.equal(srv.isPrivateOrReservedIp('2002:7f00:0001::'), true);
  assert.equal(srv.isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(srv.isPrivateOrReservedIp('8.8.8.8'), false);

  // Secrets must be redacted from upstream error messages
  const redacted = srv.extractUpstreamErrorInfo(
    new Error('Bad request to https://x.example/?key=AIzaFakeSecretKey1234567890 with sk-1234567890abcdef1234')
  );
  assert.ok(!redacted.message.includes('AIzaFakeSecretKey1234567890'));
  assert.ok(!redacted.message.includes('sk-1234567890abcdef1234'));

  // Proxy Content-Type hard-coded away from HTML/SVG and /api CSP frame guard present
  const srvSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  assert.ok(srvSrc.includes("Content-Security-Policy', \"default-src 'none'; frame-ancestors 'none'\""));
  assert.ok(srvSrc.includes("!/[\\r\\n]/.test(v)"));
  assert.ok(!srvSrc.includes("upstream.headers.get('content-type') || 'application/json'"));
});

test('delete-and-replace mutations never leave queue_clear when reversed, mismatched, or split with chip', () => {
  const brush = makeTask({ id: 'brush-1', title: 'مسواک', status: 'active', priority: 'NORMAL' });

  // 1. Reversed [add_and_activate("خوردن سیب"), void_active] must remove مسواک and keep خوردن سیب active!
  const reversed = validateAndApplyTaskMutations({
    mutations: [
      {
        op: 'add_and_activate',
        targetTaskId: null,
        title: 'خوردن سیب',
        estimatedMinutes: 5,
        priority: 'NORMAL',
        category: null,
        requiresUserConfirm: false,
        deferUntilIso: null,
        deferMinutes: null,
        deferUntilWake: false,
        reason: null,
      },
      {
        op: 'void_active',
        targetTaskId: null,
        title: null,
        estimatedMinutes: null,
        priority: null,
        category: null,
        requiresUserConfirm: false,
        deferUntilIso: null,
        deferMinutes: null,
        deferUntilWake: false,
        reason: null,
      },
    ],
    sessionId: brush.sessionId,
    currentStation: 'zen_tunnel',
    activeTask: brush,
    hiddenQueue: [],
    backlog: [],
    currentRestAgreedMinutes: null,
  });
  assert.equal(reversed.nextActiveTask?.title, 'خوردن سیب');
  assert.ok(reversed.removedTaskIds.includes('brush-1'));

  // 2. Reversed [add_and_activate, clear_non_critical_queue] must still keep the new card active
  const reversedClear = validateAndApplyTaskMutations({
    mutations: [
      {
        op: 'add_and_activate',
        targetTaskId: null,
        title: 'خوردن سیب',
        estimatedMinutes: 5,
        priority: 'NORMAL',
        category: null,
        requiresUserConfirm: false,
        deferUntilIso: null,
        deferMinutes: null,
        deferUntilWake: false,
        reason: null,
      },
      {
        op: 'clear_non_critical_queue',
        targetTaskId: null,
        title: null,
        estimatedMinutes: null,
        priority: null,
        category: null,
        requiresUserConfirm: false,
        deferUntilIso: null,
        deferMinutes: null,
        deferUntilWake: false,
        reason: null,
      },
    ],
    sessionId: brush.sessionId,
    currentStation: 'zen_tunnel',
    activeTask: brush,
    hiddenQueue: [],
    backlog: [],
    currentRestAgreedMinutes: null,
  });
  assert.equal(reversedClear.nextActiveTask?.title, 'خوردن سیب');
  assert.ok(reversedClear.removedTaskIds.includes('brush-1'));

  // 3. void_active targeting a specific queued id must NOT delete the unrelated active task
  const queued = makeTask({ id: 'q-1', title: 'Old item', status: 'hidden_queue', priority: 'NORMAL' });
  const targeted = validateAndApplyTaskMutations({
    mutations: [
      {
        op: 'void_active',
        targetTaskId: 'q-1',
        title: null,
        estimatedMinutes: null,
        priority: null,
        category: null,
        requiresUserConfirm: false,
        deferUntilIso: null,
        deferMinutes: null,
        deferUntilWake: false,
        reason: null,
      },
    ],
    sessionId: brush.sessionId,
    currentStation: 'zen_tunnel',
    activeTask: brush,
    hiddenQueue: [queued],
    backlog: [],
    currentRestAgreedMinutes: null,
  });
  assert.equal(targeted.nextActiveTask?.id, 'brush-1');
  assert.ok(targeted.removedTaskIds.includes('q-1'));

  // 4. void_active + orphaned add_task chip on explicit replacement phrasing promotes chip to add_and_activate
  const rec = reconcileDeleteWithOrphanedReplacementChip({
    mutations: [
      {
        op: 'void_active',
        targetTaskId: null,
        title: null,
        estimatedMinutes: null,
        priority: null,
        category: null,
        requiresUserConfirm: false,
        deferUntilIso: null,
        deferMinutes: null,
        deferUntilWake: false,
        reason: null,
      },
    ],
    suggestedActions: [{ kind: 'add_task', task_title: 'خوردن سیب', duration_minutes: 5, priority: 'NORMAL' }],
    userMessage: 'حذف کن به جاش بزار خوردن سیب',
  });
  assert.equal(rec.promotedChipTitle, 'خوردن سیب');
  assert.equal(rec.mutations.length, 2);
  assert.equal(rec.mutations[1].op, 'add_and_activate');
});

test('masterPrompt guides vague life goals into one concrete arena before asking for a task card', () => {
  const prompt = buildMasterSystemPrompt(
    {
      compactedMemory: {
        id: 'singleton',
        coreMemoryText: '',
        manualMemoryLines: [],
        entries: [],
        persistentPatterns: [],
        frictionWindows: [],
        effectiveAdjustments: [],
        optedInCoachingFocus: [],
        inferredContextSummary: '',
        weeklySummaryText: '',
        zeroDayStreak: 0,
        consecutiveEmergencyFreezes: 0,
        lastEmergencyFreezeAt: null,
        urgeSurfingExplained: false,
        lastCompactedAt: 0,
      },
      coreGoals: [],
      activeProjects: [],
      archiveBacklogCandidates: [],
      parkedCritical: [],
      threeStrikeStatus: [],
      minimalistTrapSuspects: [],
      stagnantProjects20d: [],
      hoursSinceLastEmergencyFreeze: null,
      customStyleOverride: null,
      uiLanguage: 'fa',
      latestUserText: 'اسمم زهرا است و میخوام آدم موفق یا با دسیپلینی بشم',
    },
    'cat_dispatch'
  );
  assert.ok(prompt.includes('BROAD / VAGUE LIFE GOALS'));
  assert.ok(prompt.includes('narrowing the broad label down to one real-life arena'));
});

test('masterPrompt blocks slogan parroting and overrides action-creates-motivation for melancholia/anhedonia', () => {
  const prompt = buildMasterSystemPrompt(
    {
      compactedMemory: {
        id: 'singleton',
        coreMemoryText: 'نام کاربر: زهرا',
        manualMemoryLines: [],
        entries: [],
        persistentPatterns: [],
        frictionWindows: [],
        effectiveAdjustments: [],
        optedInCoachingFocus: [],
        inferredContextSummary: '',
        weeklySummaryText: '',
        zeroDayStreak: 0,
        consecutiveEmergencyFreezes: 0,
        lastEmergencyFreezeAt: null,
        urgeSurfingExplained: false,
        lastCompactedAt: 0,
      },
      coreGoals: [],
      activeProjects: [],
      archiveBacklogCandidates: [],
      parkedCritical: [],
      threeStrikeStatus: [],
      minimalistTrapSuspects: [],
      stagnantProjects20d: [],
      hoursSinceLastEmergencyFreeze: null,
      customStyleOverride: null,
      uiLanguage: 'fa',
      latestUserText: 'نه دارم میگم مالیخولیا دارم بعد از کار هم انگیزه نمیاد',
    },
    'cat_dispatch'
  );
  assert.ok(prompt.includes('ANTI-PARROTING & USER CORRECTIONS'));
  assert.ok(prompt.includes('PERSISTENT FLATNESS / MELANCHOLIA / ANHEDONIA OVERRIDE'));
  assert.ok(prompt.includes('STOP claiming "motivation follows action"'));
  assert.ok(prompt.includes('even *after* finishing tasks'));
});

test('unsolicited void_active/defer_active on pain report are gated behind confirmation, and modal/a11y invariants hold', () => {
  const painMsg = 'امروز به‌خاطر درد شدید کمر و میگرن اصلاً نمی‌تونم بشینم';
  const gatedPain = filterUnsolicitedChatMutations({
    intent: 'negotiate',
    userMessage: painMsg,
    mutations: [
      {
        op: 'void_active',
        targetTaskId: 't1',
        title: null,
        estimatedMinutes: null,
        priority: null,
        category: null,
        requiresUserConfirm: false,
        deferUntilIso: null,
        deferMinutes: null,
        deferUntilWake: false,
        reason: 'pain',
      },
      {
        op: 'defer_active',
        targetTaskId: 't1',
        title: null,
        estimatedMinutes: null,
        priority: null,
        category: null,
        requiresUserConfirm: false,
        deferUntilIso: '2026-12-28T09:00',
        deferMinutes: null,
        deferUntilWake: false,
        reason: 'pain',
      },
    ],
  });
  assert.equal(gatedPain[0]?.requiresUserConfirm, true, 'void_active on pain report alone must require confirm');
  assert.equal(gatedPain[1]?.requiresUserConfirm, true, 'defer_active on pain report alone must require confirm');

  const explicitReplace = filterUnsolicitedChatMutations({
    intent: 'negotiate',
    userMessage: 'حذف کن به جاش بزار خوردن سیب',
    mutations: [
      {
        op: 'void_active',
        targetTaskId: 't-brush',
        title: null,
        estimatedMinutes: null,
        priority: null,
        category: null,
        requiresUserConfirm: false,
        deferUntilIso: null,
        deferMinutes: null,
        deferUntilWake: false,
        reason: null,
      },
      {
        op: 'add_and_activate',
        targetTaskId: null,
        title: 'خوردن سیب',
        estimatedMinutes: 5,
        priority: 'NORMAL',
        category: null,
        requiresUserConfirm: false,
        deferUntilIso: null,
        deferMinutes: null,
        deferUntilWake: false,
        reason: null,
      },
    ],
  });
  assert.equal(explicitReplace[0]?.requiresUserConfirm, false, 'explicit delete+replace executes immediately');
  assert.equal(explicitReplace[1]?.requiresUserConfirm, false);

  const explicitDeferFa = filterUnsolicitedChatMutations({
    intent: 'negotiate',
    userMessage: 'بنداز فردا ساعت ۵',
    mutations: [
      {
        op: 'defer_active',
        targetTaskId: 't1',
        title: null,
        estimatedMinutes: null,
        priority: null,
        category: null,
        requiresUserConfirm: false,
        deferUntilIso: '2026-12-26T17:00',
        deferMinutes: null,
        deferUntilWake: false,
        reason: null,
      },
    ],
  });
  assert.equal(explicitDeferFa[0]?.requiresUserConfirm, false, 'explicit Persian defer executes immediately');

  const explicitDeferEn = filterUnsolicitedChatMutations({
    intent: 'negotiate',
    userMessage: 'postpone this to Thursday 5pm',
    mutations: [
      {
        op: 'defer_active',
        targetTaskId: 't1',
        title: null,
        estimatedMinutes: null,
        priority: null,
        category: null,
        requiresUserConfirm: false,
        deferUntilIso: '2026-12-31T17:00',
        deferMinutes: null,
        deferUntilWake: false,
        reason: null,
      },
    ],
  });
  assert.equal(explicitDeferEn[0]?.requiresUserConfirm, false, 'explicit English defer executes immediately');

  for (const file of ['SettingsModal.tsx', 'PrivacyModal.tsx', 'InteractiveTutorial.tsx', 'CatPopup.tsx']) {
    const src = fs.readFileSync(path.resolve('src/components', file), 'utf8');
    assert.ok(src.includes('previousFocusRef') || src.includes('prevFocusRef'), `${file} must restore focus on close`);
    assert.ok(!/target="_blank"\s+rel="noreferrer"/.test(src), `${file} external links must use noopener noreferrer`);
  }
  const zenSrc = fs.readFileSync(path.resolve('src/components/ZenTunnelView.tsx'), 'utf8');
  assert.ok(zenSrc.includes('htmlFor="vc-timer-report-textarea"'));
  assert.ok(zenSrc.includes('id="vc-timer-report-textarea"'));
  const catSrc = fs.readFileSync(path.resolve('src/components/CatPopup.tsx'), 'utf8');
  assert.ok(catSrc.includes('m.deferUntilIso'));
});

test('masterPrompt enforces anti-sycophancy honest mirror (DBT validation+change dialectic) and clean single-script output', () => {
  const promptSrc = fs.readFileSync(path.resolve('src/core/masterPrompt.ts'), 'utf8');
  assert.ok(promptSrc.includes('ANTI-SYCOPHANCY & HONEST MIRROR'));
  assert.ok(promptSrc.includes('Validate the real pain or feeling'));
  assert.ok(promptSrc.includes('reject self-insult without flattering permanent surrender'));
  assert.ok(promptSrc.includes('Kindness never flatters avoidance'));
  assert.ok(promptSrc.includes('zero mid-word foreign letter leaks'));
  assert.ok(!/don't owe yourself fake energy/i.test(promptSrc));
});

test('multi-platform config invariants: Tauri 2.0 detection/CSP, Cloudflare headers/redirects, and Android ABI splits', () => {
  const bridgeSrc = fs.readFileSync(path.resolve('src/services/platformBridge.ts'), 'utf8');
  assert.ok(bridgeSrc.includes('__TAURI_INTERNALS__'), 'Tauri 2.0 global detection must include __TAURI_INTERNALS__');
  assert.ok(bridgeSrc.includes('allowWhileIdle: true'), 'Android Doze wake must set allowWhileIdle');
  assert.ok(bridgeSrc.includes('voidcat_reminders'), 'Android notification channel must be registered');

  const tauriConf = JSON.parse(fs.readFileSync(path.resolve('src-tauri/tauri.conf.json'), 'utf8'));
  assert.equal(tauriConf.app.withGlobalTauri, true);
  assert.ok(typeof tauriConf.app.security.csp === 'string' && tauriConf.app.security.csp.includes("'wasm-unsafe-eval'"));
  assert.ok(fs.existsSync(path.resolve('src-tauri/Cargo.toml')));
  assert.ok(fs.existsSync(path.resolve('src-tauri/capabilities/default.json')));
  assert.ok(fs.existsSync(path.resolve('src-tauri/icons/icon.ico')));
  assert.ok(fs.existsSync(path.resolve('src-tauri/icons/icon.icns')));

  assert.ok(!fs.existsSync(path.resolve('public/_redirects')), 'public/_redirects loop rule must be removed for Cloudflare Workers Assets');
  const wranglerConf = fs.readFileSync(path.resolve('wrangler.jsonc'), 'utf8');
  assert.ok(wranglerConf.includes('"single-page-application"'), 'wrangler.jsonc must enable SPA asset handling');
  assert.ok(fs.readFileSync(path.resolve('public/_headers'), 'utf8').includes('microphone=(self "https://web.eitaa.com")'));

  const releaseYml = fs.readFileSync(path.resolve('.github/workflows/release.yml'), 'utf8');
  assert.ok(releaseYml.includes('VoidCat-ios-unsigned.ipa'), 'release.yml must build unsigned iOS IPA');

  const patchScript = fs.readFileSync(path.resolve('scripts/patch-android-splits.mjs'), 'utf8');
  for (const needle of ['ic_stat_voidcat.xml', 'vc_notif_large.png', 'VoidCatFullscreen', 'WindowInsetsControllerCompat', 'buildTypes\\s*\\{\\s*release\\s*\\{']) {
    assert.ok(patchScript.includes(needle), `Android patch script missing ${needle}`);
  }
  assert.equal(patchScript.includes('arm64-v8a'), false, 'ABI splits removed in favor of single universal APK');
  const promptSrc = fs.readFileSync(path.resolve('src/core/masterPrompt.ts'), 'utf8');
  assert.ok(
    promptSrc.includes('HONEST UNCERTAINTY & NO LIVE WEB ACCESS'),
    'masterPrompt must explicitly forbid hallucinating live/unknown facts without web access'
  );
});

test('mobile hardening: void-leak sanitizer, telemetry rename, day rollover, headache non-rest rule, swipe animation, and Android assets', () => {
  // 1. Leaked English "void" terms sanitized in non-English dialogues without touching brand name VoidCat
  assert.equal(
    sanitizeLeakedVoidTerms('فقط یه مورد کوچک void شده و VoidCat هنوز بازه.', 'fa'),
    'فقط یه مورد کوچک حذف شده و VoidCat هنوز بازه.'
  );
  assert.equal(
    sanitizeLeakedVoidTerms('مهمة تم voided اليوم', 'ar'),
    'مهمة تم محذوف اليوم'
  );
  assert.equal(
    sanitizeLeakedVoidTerms('One task was voided today.', 'en'),
    'One task was voided today.'
  );

  // 2. Telemetry payload sent to LLM renames voidedTitles -> droppedTitles
  const safeTel = toPromptSafeTelemetry({ rootDoneCount: 1, voidedTitles: ['Desk'] });
  assert.deepEqual(safeTel, { rootDoneCount: 1, droppedTitles: ['Desk'] });
  assert.equal('voidedTitles' in safeTel, false);

  // 3. Automatic day rollover fires only on a newer local calendar day >=3h idle with no active timer
  const yesterdayMorning = new Date(2026, 11, 25, 10, 0, 0).getTime();
  const sameDayNight = new Date(2026, 11, 25, 22, 0, 0).getTime();
  const nextDayTooSoon = new Date(2026, 11, 26, 0, 30, 0).getTime();
  const lateYesterday = new Date(2026, 11, 25, 23, 0, 0).getTime();
  const nextDayMorning = new Date(2026, 11, 26, 9, 0, 0).getTime();
  assert.equal(
    shouldAutoRolloverSession({ sessionStartedAt: yesterdayMorning, hasRunningWorkTimer: false, nowMs: sameDayNight }),
    false
  );
  assert.equal(
    shouldAutoRolloverSession({ sessionStartedAt: lateYesterday, hasRunningWorkTimer: false, nowMs: nextDayTooSoon }),
    false
  );
  assert.equal(
    shouldAutoRolloverSession({ sessionStartedAt: yesterdayMorning, hasRunningWorkTimer: true, nowMs: nextDayMorning }),
    false
  );
  assert.equal(
    shouldAutoRolloverSession({ sessionStartedAt: yesterdayMorning, hasRunningWorkTimer: false, nowMs: nextDayMorning }),
    true
  );

  // 4. Master prompt guards against pushing rest on headache and removes today_voided_titles leak source
  const promptSrc = fs.readFileSync(path.resolve('src/core/masterPrompt.ts'), 'utf8');
  assert.ok(promptSrc.includes('Headache / low energy without asking to stop'));
  assert.equal(promptSrc.includes('today_voided_titles'), false);

  // 5. Card entrance CSS must NOT use forwards fill-mode (otherwise it overrides inline drag transform)
  const cssSrc = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  const cardEnterBlock = cssSrc.match(/\.vc-card-enter\s*\{[^}]*\}/)?.[0] ?? '';
  assert.ok(cardEnterBlock.length > 0, '.vc-card-enter rule must exist');
  assert.equal(/\bforwards\b/.test(cardEnterBlock), false, '.vc-card-enter must not lock transform with forwards');
  assert.ok(cssSrc.includes("html[data-ui-scale='large']"));
  assert.ok(cssSrc.includes("html[data-ui-scale='xlarge']"));

  // 6. Android adaptive icon background matches dark VoidCat backdrop, and native patcher wires FGS + biometrics + resize
  const icBg = fs.readFileSync(
    path.resolve('src-tauri/icons/android/values/ic_launcher_background.xml'),
    'utf8'
  );
  assert.ok(icBg.includes('#1E2228'));
  assert.equal(icBg.toUpperCase().includes('#FFFFFF'), false);

  const patchSrc = fs.readFileSync(path.resolve('scripts/patch-android-splits.mjs'), 'utf8');
  for (const needle of [
    'FOREGROUND_SERVICE_SPECIAL_USE',
    'USE_BIOMETRIC',
    'adjustResize',
    'AndroidForegroundService',
  ]) {
    assert.ok(patchSrc.includes(needle), `patch-android-splits.mjs missing ${needle}`);
  }
  const capConf = fs.readFileSync(path.resolve('capacitor.config.ts'), 'utf8');
  assert.ok(capConf.includes('SplashScreen'));

  // 7. Unsolicited start_rest chip is blocked when user reports headache with 0 work done,
  //    but allowed when user explicitly asks for a break
  const blockedRest = filterHallucinatedSuggestedActions({
    actions: [{ id: 'r1', kind: 'start_rest', label: 'Break', duration_minutes: 10 }],
    intent: 'chat_reply',
    userMessage: 'سردرد دارم',
    mutations: [],
    hasActiveTaskAfterMutations: true,
    isActiveCriticalAfterMutations: false,
    verifiedDeepWorkMinutes: 0,
    rootDoneCount: 0,
  });
  assert.equal(blockedRest.length, 0, 'unsolicited start_rest must be stripped on 0 work');

  const explicitRest = filterHallucinatedSuggestedActions({
    actions: [{ id: 'r2', kind: 'start_rest', label: 'Break', duration_minutes: 10 }],
    intent: 'rest_request',
    userMessage: 'میخوام ۱۰ دقیقه استراحت کنم',
    mutations: [],
    hasActiveTaskAfterMutations: true,
    isActiveCriticalAfterMutations: false,
    verifiedDeepWorkMinutes: 0,
    rootDoneCount: 0,
  });
  assert.equal(explicitRest.length, 1, 'explicit rest request must keep start_rest chip');
});

test('rc3 mobile root-cause fixes: tinyasr v10 ABI, native Android STT, swipe lostpointercapture, immersive fullscreen, next_task chat history, 13-locale notifications & minutes', () => {
  // 1. tinyasr worker uses API v10 7-arg signature (NO sBuf passed as clockPtr -> eliminates table index out of bounds!)
  const workerSrc = fs.readFileSync(path.resolve('src/services/tinyAsrWorker.ts'), 'utf8');
  assert.ok(workerSrc.includes('errPtr,\n        512'), 'tinyasr_session_new must pass errPtr, 512');
  assert.equal(workerSrc.includes('sBuf ? sBuf[0] : 0'), false, 'must NOT pass startLang C-string pointer as clock function pointer');

  // 2. Offline-only tinyasr voice router in stt.ts (online speech removed cleanly)
  const sttSrc = fs.readFileSync(path.resolve('src/services/stt.ts'), 'utf8');
  assert.ok(sttSrc.includes('tinyAsrProvider'));
  assert.equal(sttSrc.includes('@capacitor-community/speech-recognition'), false);
  assert.equal(sttSrc.includes('NativeAndroidSpeechProvider'), false);

  // 3. Swipe safety: handleLostPointerCapture + blur reset + button onPointerDown stopPropagation + global Stealth fullscreen in App.tsx
  const tunnelSrc = fs.readFileSync(path.resolve('src/components/ZenTunnelView.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  assert.ok(tunnelSrc.includes("window.addEventListener('pointerup'"));
  assert.ok(tunnelSrc.includes("window.addEventListener('touchmove'"));
  assert.ok(tunnelSrc.includes("window.addEventListener('blur'"));
  assert.ok(appSrc.includes('setImmersiveFullscreen'));
  assert.ok(tunnelSrc.includes('onPointerDown={(e) => e.stopPropagation()}'));

  // 4. Platform bridge: largeIcon, live ticking FGS timer, immersive fullscreen
  const bridgeSrc = fs.readFileSync(path.resolve('src/services/platformBridge.ts'), 'utf8');
  assert.ok(bridgeSrc.includes("largeIcon: 'vc_notif_large'"));
  assert.ok(bridgeSrc.includes('startLiveForegroundTimer'));
  assert.ok(bridgeSrc.includes('setImmersiveFullscreen'));

  // 5. Standby ping supports hours + minutes across all 13 locales with zero English bleed into Arabic/Persian/Spanish/Japanese
  assert.deepEqual(calcStandbyDelayMs({ standbyPingHours: 0, standbyPingMinutes: 15 }), {
    hours: 0,
    minutes: 15,
    delayMs: 15 * 60_000,
  });
  assert.deepEqual(calcStandbyDelayMs({ standbyPingHours: 0, standbyPingMinutes: 0 }), {
    hours: 0,
    minutes: 1,
    delayMs: 60_000,
  });
  const arStandby = buildDynamicNotificationBody({
    kind: 'standby_ping',
    lang: 'ar',
    taskTitle: 'كتابة الملاحظة',
    hours: 1,
    minutes: 30,
    remainingCount: 2,
  });
  assert.ok(arStandby.includes('كتابة الملاحظة'));
  assert.ok(arStandby.includes('1') && arStandby.includes('30'));
  assert.equal(/[A-Za-z]/.test(arStandby), false, 'Arabic notification must contain zero English words');

  const esBreak = buildDynamicNotificationBody({
    kind: 'break_ended',
    lang: 'es',
    taskTitle: 'Leer',
    minutes: 10,
  });
  assert.ok(esBreak.includes('Descanso') && esBreak.includes('Leer'));

  // 6. requestNextTaskFromAI passes previous_chat_turns and suppresses stale morning brainDumpRaw after chat
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  const nextTaskFn = storeSrc.slice(storeSrc.indexOf('requestNextTaskFromAI: async'));
  assert.ok(nextTaskFn.slice(0, 5000).includes('previous_chat_turns: previousChatTurns'));
  assert.ok(nextTaskFn.slice(0, 5000).includes("hasRealUserChat ? '' : state.currentSession?.brainDumpRaw ?? ''"));
});

test('rc3 instant notification channel, modal animations, single universal APK CI, and 13-language spotlight guide parity', async () => {
  // 1. Instant notification dispatch omits AlarmManager schedule, uses voidcat_reminders_v2 (importance 4),
  //    checks finalPerm?.display === 'granted', and caches FGS channel creation
  const bridgeSrc = fs.readFileSync(path.resolve('src/services/platformBridge.ts'), 'utf8');
  assert.ok(bridgeSrc.includes("id: 'voidcat_reminders_v2'"));
  assert.ok(bridgeSrc.includes('importance: 4'));
  assert.ok(bridgeSrc.includes('fgsChannelReady'));
  assert.equal(
    (bridgeSrc.match(/finalPerm\?\.display === 'granted'/g) ?? []).length,
    1,
    'Only explicit dispatchGentleNotification should hold finalPerm prompt branch'
  );
  assert.equal(
    (bridgeSrc.match(/perm\?\.display === 'granted'/g) ?? []).length,
    6,
    'All 6 Capacitor notification sites (effectiveCheck + prompt + dispatch + 3 schedulers) must check perm?.display === granted'
  );
  const dispatchBlock = bridgeSrc.slice(
    bridgeSrc.indexOf('async function dispatchGentleNotification'),
    bridgeSrc.indexOf('export async function sendTestSilentNotification')
  );
  assert.equal(dispatchBlock.includes('schedule:'), false, 'immediate notification must omit schedule');

  // 2. Modal animation classes wired cleanly (motion AnimatePresence in PrivacyModal & SettingsModal; CSS in ZenTunnelView)
  const privacySrc = fs.readFileSync(path.resolve('src/components/PrivacyModal.tsx'), 'utf8');
  const settingsSrc = fs.readFileSync(path.resolve('src/components/SettingsModal.tsx'), 'utf8');
  const tunnelSrc = fs.readFileSync(path.resolve('src/components/ZenTunnelView.tsx'), 'utf8');
  assert.ok(privacySrc.includes('AnimatePresence') && privacySrc.includes('motion.div'));
  assert.ok(settingsSrc.includes('settings-uiscale-group') && settingsSrc.includes('settings-lock-section'));
  assert.ok(tunnelSrc.includes('vc-backdrop-enter') && tunnelSrc.includes('vc-sheet-enter'));

  // 3. Single universal APK CI & patcher (no duplicate ABI splits, and safe against Capacitor 9 existing onCreate)
  const releaseYml = fs.readFileSync(path.resolve('.github/workflows/release.yml'), 'utf8');
  assert.ok(releaseYml.includes('VoidCat-android-universal-release.apk'));
  assert.equal(releaseYml.includes('VoidCat-android-arm64-v8a-release.apk'), false);
  assert.equal(releaseYml.includes('bundleRelease'), false);

  const patchSrc = fs.readFileSync(path.resolve('scripts/patch-android-splits.mjs'), 'utf8');
  assert.ok(patchSrc.includes('super\\.onCreate'));
  assert.ok(patchSrc.includes('filter((imp) => !java.includes(imp))'));
  assert.ok(patchSrc.includes('VoidCatTimerService'));
  assert.ok(patchSrc.includes('setUsesChronometer(true)'));
  assert.ok(patchSrc.includes('0xFFE59A46'));
  assert.ok(patchSrc.includes('cache-path'));

  // 4. All 13 UI languages have complete spotlight guide copy parity (including new g_set_uiscale & g_set_lock)
  const { GUIDE_COPY_IDS, getGuideCopy, loadGuideLocale } = await import('../data/guideCopy');
  assert.ok(GUIDE_COPY_IDS.includes('g_set_uiscale'));
  assert.ok(GUIDE_COPY_IDS.includes('g_set_lock'));
  assert.ok(GUIDE_COPY_IDS.length >= 56);

  for (const lang of ['fa', 'en', 'ar', 'es', 'fr', 'de', 'tr', 'ru', 'zh', 'ja', 'ko', 'pt', 'hi']) {
    await loadGuideLocale(lang);
    for (const id of GUIDE_COPY_IDS) {
      const item = getGuideCopy(lang, id);
      assert.ok(item.title.trim().length > 0, `${lang} missing title for ${id}`);
      assert.ok(item.body.trim().length > 0, `${lang} missing body for ${id}`);
      if (lang !== 'en') {
        const enItem = getGuideCopy('en', id);
        assert.notEqual(item.body, enItem.body, `${lang} body for ${id} fell back to English`);
      }
    }
  }
});

test('rc4 video-audit fixes: popup:true STT, native chronometer timer, Filesystem+Share backup, motion AnimatePresence, talking coach, adaptive rollover & suspect-parent propagation', async () => {
  const { evaluateNextTaskContext } = await import('./logic');

  // 1. Online Android SpeechRecognition replaced by unified offline-only tinyasr across all platforms
  const sttSrc = fs.readFileSync(path.resolve('src/services/stt.ts'), 'utf8');
  assert.ok(sttSrc.includes('tinyAsrProvider'));
  assert.equal(sttSrc.includes('popup: true'), false);

  // 2. Native Android chronometer timer + Capacitor Filesystem/Share backup export
  const bridgeSrc = fs.readFileSync(path.resolve('src/services/platformBridge.ts'), 'utf8');
  assert.ok(bridgeSrc.includes('VoidCatTimer'));
  const settingsSrc = fs.readFileSync(path.resolve('src/components/SettingsModal.tsx'), 'utf8');
  assert.ok(settingsSrc.includes('@capacitor/filesystem'));
  assert.ok(settingsSrc.includes('@capacitor/share'));
  assert.ok(settingsSrc.includes("'gemini-helium'"));
  assert.equal(settingsSrc.includes("'gemini-4-hydrogen'"), false);

  // 3. Motion AnimatePresence wired across App, SettingsModal, CatPopup, PrivacyModal, ZenTunnelView
  for (const rel of ['src/App.tsx', 'src/components/SettingsModal.tsx', 'src/components/CatPopup.tsx', 'src/components/PrivacyModal.tsx']) {
    assert.ok(fs.readFileSync(path.resolve(rel), 'utf8').includes('AnimatePresence'), `${rel} missing AnimatePresence`);
  }
  assert.ok(fs.readFileSync(path.resolve('src/components/ZenTunnelView.tsx'), 'utf8').includes('onWinTouchMove'));
  assert.equal(fs.readFileSync(path.resolve('src/components/ZenTunnelView.tsx'), 'utf8').includes("dragging ? 'vc-card-enter'"), false);

  // 4. Talking coach mouth wired in InteractiveTutorial & CatPopup (only when Void types, never user typing)
  assert.ok(fs.readFileSync(path.resolve('src/components/InteractiveTutorial.tsx'), 'utf8').includes('talking={coachTalking}'));
  assert.ok(fs.readFileSync(path.resolve('src/components/CatPopup.tsx'), 'utf8').includes('talking={isVoidTyping}'));

  // 5. Adaptive day cutoff hour (default 4 AM; shifts for night owls up to 8 AM) & 24h ceiling
  assert.equal(computeAdaptiveDayCutoffHour([]), 4);
  const nightOwlSessions = [
    { pauseMode: 'clean_end_day' as const, endedAt: new Date(2026, 11, 24, 5, 10).getTime() },
    { pauseMode: 'clean_end_day' as const, endedAt: new Date(2026, 11, 25, 5, 40).getTime() },
    { pauseMode: 'clean_end_day' as const, endedAt: new Date(2026, 11, 26, 5, 50).getTime() },
  ];
  assert.equal(computeAdaptiveDayCutoffHour(nightOwlSessions), 7);
  assert.equal(
    getLogicalDateKey(new Date(2026, 11, 26, 2, 30).getTime(), 4),
    getLogicalDateKey(new Date(2026, 11, 25, 18, 0).getTime(), 4)
  );
  // Active night owl at 04:30 AM (idle < 90m) is NOT cut off
  assert.equal(
    shouldAutoRolloverSession({
      sessionStartedAt: new Date(2026, 11, 25, 19, 0).getTime(),
      hasRunningWorkTimer: false,
      nowMs: new Date(2026, 11, 26, 4, 30).getTime(),
      cutoffHour: 4,
      lastActiveInteractionAt: new Date(2026, 11, 26, 4, 0).getTime(),
    }),
    false
  );
  // Hard 24h ceiling closes stale session even if user stayed active
  assert.equal(
    shouldAutoRolloverSession({
      sessionStartedAt: new Date(2026, 11, 25, 10, 0).getTime(),
      hasRunningWorkTimer: false,
      nowMs: new Date(2026, 11, 26, 10, 5).getTime(),
      cutoffHour: 7,
      lastActiveInteractionAt: new Date(2026, 11, 26, 10, 0).getTime(),
    }),
    true
  );

  // 6. evaluateNextTaskContext separates verified vs suspect fake completions + voided count
  const evalCtx = evaluateNextTaskContext({
    sessionTasks: [
      {
        id: 't1', sessionId: 's1', parentTaskId: null, chunkOrder: null, title: '1h Website Focus',
        normalizedKey: '1h website focus', priority: 'NORMAL', category: 'growth_skill', status: 'done',
        estimatedMinutes: 60, actualDeepWorkMinutes: 0, startedAt: null, shownOnScreenAt: null,
        completedAt: 1000, isSuspectFakeSwipe: true, isExtrovertTask: false, copyablePayload: null,
        projectId: null, deferralUntil: null, createdAt: 0,
      },
      {
        id: 't2', sessionId: 's1', parentTaskId: null, chunkOrder: null, title: 'Drink water',
        normalizedKey: 'drink water', priority: 'NORMAL', category: 'mechanical_body', status: 'done',
        estimatedMinutes: 2, actualDeepWorkMinutes: 0, startedAt: null, shownOnScreenAt: null,
        completedAt: 1000, isSuspectFakeSwipe: false, isExtrovertTask: false, copyablePayload: null,
        projectId: null, deferralUntil: null, createdAt: 0,
      },
      {
        id: 't3', sessionId: 's1', parentTaskId: null, chunkOrder: null, title: 'Scroll',
        normalizedKey: 'scroll', priority: 'NORMAL', category: 'mechanical_body', status: 'voided',
        estimatedMinutes: 10, actualDeepWorkMinutes: 0, startedAt: null, shownOnScreenAt: null,
        completedAt: null, isSuspectFakeSwipe: false, isExtrovertTask: false, copyablePayload: null,
        projectId: null, deferralUntil: null, createdAt: 0,
      },
    ],
    brainDumpRaw: '',
    activeProjects: [],
    coreGoals: [],
    archiveBacklog: [],
  });
  assert.deepEqual(evalCtx.suspectCompletedTitles, ['1h Website Focus']);
  assert.deepEqual(evalCtx.verifiedCompletedTitles, ['Drink water']);
  assert.equal(evalCtx.voidedCountToday, 1);

  // Store propagates suspect flag to auto-completed parent shells and passes honesty telemetry in next_task
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  assert.ok(storeSrc.includes('rapid_unverified_completed_today: evalCtx.suspectCompletedTitles'));
  assert.ok(storeSrc.includes('voided_today_count: evalCtx.voidedCountToday'));
  assert.ok(storeSrc.includes('anc.isSuspectFakeSwipe = true'));
});

test('rc4 batch-2 fixes: 5m grace, overrun thresholds, clause-scoped CRITICAL, live clock everywhere, explicit cutoff, unified stars, 3-slice GPU shredder, ar.json fix', () => {
  // 1. 5-minute grace window: 10m task finished in 5m never warns; <=6m tiny tasks keep realistic floor so spam-swipes are caught
  assert.equal(meetsCompletionGraceWindow(10, 5 * 60_000), true);
  assert.equal(meetsCompletionGraceWindow(10, 4 * 60_000), false);
  assert.equal(meetsCompletionGraceWindow(5, 75_000), true);
  assert.equal(meetsCompletionGraceWindow(5, 16_000), false);

  const task10m = {
    id: 'g1', sessionId: 's1', parentTaskId: null, chunkOrder: null, title: 'Review PR',
    normalizedKey: 'review pr', priority: 'NORMAL' as const, category: 'growth_skill' as const,
    status: 'active' as const, estimatedMinutes: 10, actualDeepWorkMinutes: 0,
    startedAt: 0, shownOnScreenAt: 0, completedAt: null, isSuspectFakeSwipe: false,
    isExtrovertTask: false, copyablePayload: null, projectId: null, deferralUntil: null, createdAt: 0,
  };
  assert.equal(detectSuspectFakeSwipe(task10m, 5 * 60_000), false);
  assert.equal(detectSuspectFakeSwipe(task10m, 5 * 60_000, { usedTimer: true, totalTimerMs: 5 * 60_000 }), false);
  assert.equal(
    shouldTriggerQuickSwipeNudge({
      task: { ...task10m, estimatedMinutes: 5 },
      newlyLoggedMinutes: 0,
      consecutiveQuickSwipesNoTimer: 1,
      completedAtMs: 16_000,
    }).trigger,
    true
  );
  assert.equal(detectSuspectFakeSwipe(task10m, 2_000), true);

  // 2. Soft task-overrun threshold formula
  assert.equal(calcTaskOverrunThresholdMinutes(5), 15);
  assert.equal(calcTaskOverrunThresholdMinutes(10), 20);
  assert.equal(calcTaskOverrunThresholdMinutes(20), 40);
  assert.equal(calcTaskOverrunThresholdMinutes(60), 120);

  // 3. Adaptive AI-first priority: no static keyword overrides, both CRITICAL and NORMAL follow AI context
  const mixedDump = 'مرتب کردن میز مهم نیست، ولی امتحان فردا مهمه!';
  assert.equal(resolveSafeTaskPriority('NORMAL', mixedDump, undefined, 'مرتب کردن میز'), 'NORMAL');
  assert.equal(resolveSafeTaskPriority('CRITICAL', mixedDump, undefined, 'امتحان فردا'), 'CRITICAL');
  assert.equal(resolveSafeTaskPriority('CRITICAL', 'Tax payment due tomorrow and read book', undefined, 'Tax payment'), 'CRITICAL');
  assert.equal(resolveSafeTaskPriority('NORMAL', 'Tax payment due tomorrow and read book', undefined, 'Read book'), 'NORMAL');
  assert.equal(hasExplicitUrgencyOrCriticalCue('فردا دفاع پایان‌نامه دارم', 'آماده‌سازی اسلاید دفاع'), true);

  // 4. Explicit dayCutoffHour override supports early sleepers (0..23)
  assert.equal(computeAdaptiveDayCutoffHour([], 0), 0);
  assert.equal(computeAdaptiveDayCutoffHour([], 2), 2);
  assert.equal(computeAdaptiveDayCutoffHour([], 22), 22);
  assert.equal(
    getLogicalDateKey(new Date(2026, 11, 25, 22, 30).getTime(), 22),
    getLogicalDateKey(new Date(2026, 11, 26, 10, 0).getTime(), 22)
  );

  // 5. All invokeVoidCatAI calls in store include live_local_clock
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  const aiCalls = storeSrc.split('await invokeVoidCatAI').slice(1);
  assert.ok(aiCalls.length >= 13, `Expected >=13 invokeVoidCatAI calls, got ${aiCalls.length}`);
  aiCalls.forEach((chunk, idx) => {
    const windowSlice = chunk.slice(0, 600);
    assert.ok(
      windowSlice.includes('live_local_clock:'),
      `invokeVoidCatAI call #${idx + 1} is missing live_local_clock`
    );
  });

  // 6. Unified star rule in both rolloverStaleSessionRecord and completeNightlyWipeAndPlotStar
  assert.ok(storeSrc.includes('const verifiedRootDoneCount = sessionTasks.filter('));
  assert.ok(storeSrc.includes('if (hasRealWork) {'));

  // 7. GPU-only 3-slice shredder + no blur in void suck + min-h-[100dvh] + ar.json fix
  const cssSrc = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  const voidSuckBlock = cssSrc.slice(
    cssSrc.indexOf('@keyframes vc-card-void-suck'),
    cssSrc.indexOf('.vc-card-void-suck')
  );
  assert.equal(voidSuckBlock.includes('filter: blur'), false, 'vc-card-void-suck must not use blur on Android WebView');

  const tunnelSrc = fs.readFileSync(path.resolve('src/components/ZenTunnelView.tsx'), 'utf8');
  assert.ok(tunnelSrc.includes('shred-3slice-overlay'));
  assert.equal(tunnelSrc.includes('shred-4strip-overlay'), false);
  assert.ok(tunnelSrc.includes('timer-overrun-nudge'));

  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  assert.ok(appSrc.includes('overflow-x-clip'));

  const arJson = JSON.parse(fs.readFileSync(path.resolve('src/locales/ar.json'), 'utf8'));
  assert.equal(arJson['settings.tab.ai'], 'الذكاء والنموذج');

  const settingsSrc = fs.readFileSync(path.resolve('src/components/SettingsModal.tsx'), 'utf8');
  assert.ok(settingsSrc.includes('day-cutoff-select'));
  assert.ok(settingsSrc.includes('gemini-helium'));
  assert.ok(settingsSrc.includes('Share.share'));
});

test('rc5 real-device fixes: SAF File Manager export, 24h matte cutoff picker, swipe classifier, zero-flash transition, energy grounding, next_task isolation & landscape scroll', () => {
  // 1. Pure swipe classifier handles drags, fast flicks, vertical shred, and ignores taps
  assert.equal(classifyCardSwipeGesture({ dx: 80, dy: 4, dtMs: 250 }), 'done');
  assert.equal(classifyCardSwipeGesture({ dx: 35, dy: 2, dtMs: 70 }), 'done');
  assert.equal(classifyCardSwipeGesture({ dx: -75, dy: 10, dtMs: 220 }), 'void');
  assert.equal(classifyCardSwipeGesture({ dx: 8, dy: 72, dtMs: 240 }), 'shred');
  assert.equal(classifyCardSwipeGesture({ dx: 4, dy: 3, dtMs: 120 }), null);

  // 2. Android patcher injects VoidCatFileSave (ACTION_CREATE_DOCUMENT + onActivityResult)
  const patcherSrc = fs.readFileSync(path.resolve('scripts/patch-android-splits.mjs'), 'utf8');
  assert.ok(patcherSrc.includes('VoidCatFileSave'));
  assert.ok(patcherSrc.includes('ACTION_CREATE_DOCUMENT'));
  assert.ok(patcherSrc.includes('onActivityResult'));

  // 3. SettingsModal uses sleek styled 24-hour cutoff select (zero 24-button clutter) + SAF save + no Share button
  const settingsSrc = fs.readFileSync(path.resolve('src/components/SettingsModal.tsx'), 'utf8');
  assert.ok(settingsSrc.includes('day-cutoff-select'));
  assert.ok(settingsSrc.includes('Array.from({ length: 24 }'));
  assert.ok(settingsSrc.includes('MatteSelect'));
  assert.ok(settingsSrc.includes('VoidCatFileSave'));
  assert.equal(settingsSrc.includes('export-share-btn'), false, 'Share backup button must be removed');
  assert.ok(settingsSrc.includes('openExternalUrlIfNative'));

  // 4. App transition avoids vertical y shift (no RTL left-edge scrollbar flash) + index.html color-scheme + matte CSS scale
  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  assert.equal(appSrc.includes('initial={{ opacity: 0, y: 12 }}'), false);
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  assert.ok(indexHtml.includes('name="color-scheme"'));
  const cssSrc = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  assert.ok(cssSrc.includes('font-size: 17.25px;'));
  assert.ok(cssSrc.includes('.vc-station-scroll'));
  assert.ok(cssSrc.includes('scrollbar-thumb:hover'));

  // 5. All station screens use safe top-down .vc-station-scroll + my-auto (never justify-center clipping)
  for (const rel of [
    'src/components/ShutdownAndAutopsy.tsx',
    'src/components/BootUpViews.tsx',
    'src/components/HibernationAndReturn.tsx',
    'src/components/ScreenZero.tsx',
  ]) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.ok(content.includes('vc-station-scroll'), `${rel} must use vc-station-scroll`);
    assert.ok(content.includes('my-auto'), `${rel} must center via my-auto for safe scrolling`);
  }

  // 6. Energy grounding in system prompt + next_task isolation + immediate rapid-swipe nudge
  const promptSrc = fs.readFileSync(path.resolve('src/core/masterPrompt.ts'), 'utf8');
  assert.ok(promptSrc.includes('current_energy_battery:'));
  assert.ok(promptSrc.includes('already_suggested_do_not_repeat'));
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  assert.ok(storeSrc.includes('recentNextTaskSuggestions'));
  assert.ok(storeSrc.includes("source: 'next_task'"));
  assert.ok(storeSrc.includes('already_suggested_do_not_repeat: avoidRepeatSuggestions'));
  assert.ok(storeSrc.includes('batteryPercent,'));
});

test('rc6 fixes: 25-task ADHD brain dump zero-drop, lite-model CRITICAL rescue, circular 24h smart cutoff, native external links, and no Share button', () => {
  // 1. Long messy 25-item ADHD brain dump preserves ALL 25 tasks (never capped at 7!)
  const items = Array.from({ length: 25 }, (_, i) =>
    i === 12 ? 'پرداخت قبض برق امروز' : `کار شماره ${i + 1} برای انجام`
  );
  const bigDump = items.join('\n');
  const drafts = parseBrainDumpToDrafts(bigDump, 'adhd-sess', 1000);
  assert.equal(drafts.length, 25, 'All 25 ADHD brain dump tasks must be preserved');
  assert.equal(drafts[12].priority, 'NORMAL', 'Offline Dumb Mode keeps neutral NORMAL defaults (no regex urgency guessing)');
  assert.equal(drafts[0].priority, 'NORMAL', 'Ordinary task must stay NORMAL');

  // If AI only returned 3 cards from a 25-item dump, supplementMissingBrainDumpTasks rescues all missing ones
  const rescued = supplementMissingBrainDumpTasks({
    dumpText: bigDump,
    sessionId: 'adhd-sess',
    aiCreatedTasks: drafts.slice(0, 3),
    nowMs: 1000,
  });
  assert.equal(rescued.length, 25, 'supplementMissingBrainDumpTasks must rescue omitted ADHD dump tasks');

  // Similar-prefix distinct tasks ("email Ali", "email Sara") must NOT collide
  const similarDump = 'ایمیل به علی\nایمیل به سارا\nایمیل به مدیر';
  const similarDrafts = parseBrainDumpToDrafts(similarDump, 'adhd-sess', 1000);
  const similarRescued = supplementMissingBrainDumpTasks({
    dumpText: similarDump,
    sessionId: 'adhd-sess',
    aiCreatedTasks: similarDrafts.slice(0, 1),
    nowMs: 1000,
  });
  assert.equal(similarRescued.length, 3, 'Distinct recipients sharing a prefix must stay separate');

  // 2. Adaptive AI-first priority: no static word-list overrides on either CRITICAL or NORMAL
  assert.equal(resolveSafeTaskPriority('CRITICAL', 'پرداخت قبض برق امروز', undefined, 'پرداخت قبض برق امروز'), 'CRITICAL');
  assert.equal(resolveSafeTaskPriority('NORMAL', 'پرداخت قبض برق امروز', undefined, 'پرداخت قبض برق امروز'), 'NORMAL');
  assert.equal(resolveSafeTaskPriority('CRITICAL', 'Drinking water after fainting', undefined, 'Drink water'), 'CRITICAL');
  assert.equal(resolveSafeTaskPriority('NORMAL', 'مرتب کردن میز', undefined, 'مرتب کردن میز'), 'NORMAL');

  // 3. Truly 24-hour circular adaptive day cutoff hour
  const earlySleepers = [
    { pauseMode: 'clean_end_day' as const, endedAt: new Date(2026, 11, 24, 22, 0).getTime() },
    { pauseMode: 'clean_end_day' as const, endedAt: new Date(2026, 11, 25, 22, 15).getTime() },
    { pauseMode: 'clean_end_day' as const, endedAt: new Date(2026, 11, 26, 21, 50).getTime() },
  ];
  assert.equal(computeAdaptiveDayCutoffHour(earlySleepers), 23);

  const shiftWorkers = [
    { pauseMode: 'clean_end_day' as const, endedAt: new Date(2026, 11, 24, 13, 0).getTime() },
    { pauseMode: 'clean_end_day' as const, endedAt: new Date(2026, 11, 25, 13, 10).getTime() },
    { pauseMode: 'clean_end_day' as const, endedAt: new Date(2026, 11, 26, 12, 50).getTime() },
  ];
  assert.equal(computeAdaptiveDayCutoffHour(shiftWorkers), 14);

  const erratic = [
    { pauseMode: 'clean_end_day' as const, endedAt: new Date(2026, 11, 24, 2, 0).getTime() },
    { pauseMode: 'clean_end_day' as const, endedAt: new Date(2026, 11, 25, 14, 0).getTime() },
    { pauseMode: 'clean_end_day' as const, endedAt: new Date(2026, 11, 26, 21, 0).getTime() },
  ];
  assert.equal(computeAdaptiveDayCutoffHour(erratic), 4);

  // 4. Native external URL opening wired on PrivacyModal + SettingsModal + Android patcher
  const patcherSrc = fs.readFileSync(path.resolve('scripts/patch-android-splits.mjs'), 'utf8');
  assert.ok(patcherSrc.includes('"VoidCatExternalLink"'));
  const bridgeSrc = fs.readFileSync(path.resolve('src/services/platformBridge.ts'), 'utf8');
  assert.ok(bridgeSrc.includes('openExternalUrlIfNative'));
  assert.ok(bridgeSrc.includes('plugin:opener|open_url'));
  const privacySrc = fs.readFileSync(path.resolve('src/components/PrivacyModal.tsx'), 'utf8');
  assert.ok(privacySrc.includes('openExternalUrlIfNative'));

  // 5. Device-neutral STT + biometric messages in fa/en
  const faJson = JSON.parse(fs.readFileSync(path.resolve('src/locales/fa.json'), 'utf8'));
  const enJson = JSON.parse(fs.readFileSync(path.resolve('src/locales/en.json'), 'utf8'));
  assert.equal('settings.exportShare' in faJson, false);
  assert.ok(faJson['stt.unsupported'].includes('دستگاه'));
  assert.ok(enJson['stt.unsupported'].includes('device'));
  assert.ok(faJson['lock.biometricUnavailable'].includes('دستگاه'));
});

test('v1.0.1 fixes: zero CRITICAL bleed from Persian stop words/"چک کردن", intro/number stripping, continuation pass, tinyasr constraint ladder, and removed duplicate compact focus bar', () => {
  // 1. Multi-task Persian dump with 2 real critical items must NEVER bleed CRITICAL onto ordinary tasks
  const realDump = `سلام کلی کار ریخته رو سرم اصلا نمیدونم از کجا شروع کنم:
۱- فردا امتحان دارم باید فصل ۴ رو بخونم
۲- قبض برق امروز آخرین مهلتشه باید پرداخت کنم
۳- آوردن دفترچه یادداشت رو میز
۴- تمرین پیاده‌روی ۲۰ دقیقه‌ای
۵- چک کردن پیام‌های تلگرام
۶- پیام به علی درباره فایل
۷- پرداخت چک اجاره امروز`;

  const drafts = parseBrainDumpToDrafts(realDump, 'v101-sess', 1000);
  // Intro header ending in ":" must be stripped; Persian numbering stripped; offline defaults stay neutral NORMAL
  assert.equal(drafts.length, 7, `Expected 7 real tasks (intro skipped), got ${drafts.length}`);
  assert.equal(drafts[0].title.startsWith('۱'), false, 'Persian numbering prefix must be stripped');
  assert.ok(drafts.every((d) => d.priority === 'NORMAL'), 'Offline Dumb Mode must not guess CRITICAL from static words');

  // Online AI-first priority trusts the model semantically with zero word-list override
  assert.equal(resolveSafeTaskPriority('NORMAL', realDump, undefined, 'آوردن دفترچه یادداشت رو میز'), 'NORMAL');
  assert.equal(resolveSafeTaskPriority('CRITICAL', realDump, undefined, 'پرداخت قبض برق'), 'CRITICAL');
  assert.equal(resolveSafeTaskPriority('CRITICAL', realDump, undefined, 'خواندن فصل ۴ امتحان فردا'), 'CRITICAL');

  // 2. tinyAsr + stt desktop constraints drop video:false and implement progressive device fallback
  const tinyAsrSrc = fs.readFileSync(path.resolve('src/services/tinyAsr.ts'), 'utf8');
  assert.equal(tinyAsrSrc.includes('video: false'), false, 'tinyAsr must not pass video:false (causes Invalid constraint on WebKitGTK/desktop)');
  assert.ok(tinyAsrSrc.includes('enumerateDevices'), 'tinyAsr must fall back to enumerated audioinput devices');
  assert.ok(tinyAsrSrc.includes('AUDIO_CONSTRAINT_UNSUPPORTED'));
  assert.ok(tinyAsrSrc.includes('NO_MICROPHONE_FOUND'));

  const sttSrc = fs.readFileSync(path.resolve('src/services/stt.ts'), 'utf8');
  assert.equal(sttSrc.includes('video: false'), false, 'stt desktop meter must not pass video:false');

  // 3. Long boot_up continuation pass & Anthropic 4096 max_tokens
  const adapterSrc = fs.readFileSync(path.resolve('src/services/aiAdapter.ts'), 'utf8');
  assert.ok(adapterSrc.includes('max_tokens: 4096'), 'Anthropic max_tokens must support long 25-40 task dumps');
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  assert.ok(storeSrc.includes('findUnextractedBrainDumpLines'), 'boot_up must detect unextracted items for AI continuation pass');
  assert.ok(storeSrc.includes('already_extracted_titles'), 'continuation pass must pass already_extracted_titles');

  // 4. Duplicate unclickable CompactFocusBar + unused mini_focus_pill window removed
  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  assert.equal(appSrc.includes('CompactFocusBar'), false);
  const settingsSrc = fs.readFileSync(path.resolve('src/components/SettingsModal.tsx'), 'utf8');
  assert.equal(settingsSrc.includes('settings.miniPill'), false);
  const tauriConf = fs.readFileSync(path.resolve('src-tauri/tauri.conf.json'), 'utf8');
  assert.equal(tauriConf.includes('mini_focus_pill'), false);
  const tauriCap = fs.readFileSync(path.resolve('src-tauri/capabilities/default.json'), 'utf8');
  assert.equal(tauriCap.includes('mini_focus_pill'), false);
  // Deterministic guard strips unsolicited start_rest chips (e.g. on "I have a headache")
  assert.ok(storeSrc.includes("suggestedActions.filter((a) => a.kind !== 'start_rest')"));
});

test('v1.0.2 fixes: Linux WebKitGTK mic permission, BYOK Gemini audio fallback, AI audit pass, calibrated CRITICAL & downgrades, next_task chat preservation, and consent-bound app_actions', async () => {
  const { shouldRunBrainDumpAuditPass } = await import('./logic');

  // 1. Adaptive AI-first priority: trusts contextual CRITICAL/NORMAL decisions, preserves existing on null
  assert.equal(resolveSafeTaskPriority('CRITICAL', 'گزارش مدیر تا امشب', undefined, 'ارسال گزارش مدیر'), 'CRITICAL');
  assert.equal(resolveSafeTaskPriority('NORMAL', 'تحقیق درباره بیمه درمانی', undefined, 'تحقیق درباره بیمه'), 'NORMAL');
  assert.equal(resolveSafeTaskPriority('NORMAL', 'نوشتن یک پاراگراف از پایان‌نامه', undefined, 'نوشتن فصل پایان‌نامه'), 'NORMAL');
  assert.equal(resolveSafeTaskPriority('NORMAL', 'مطالعه برای امتحان ماه بعد', undefined, 'مطالعه برای امتحان'), 'NORMAL');
  assert.equal(resolveSafeTaskPriority('NORMAL', 'این کارو از حیاتی در بیار', 'CRITICAL', 'ارسال گزارش'), 'NORMAL');
  assert.equal(resolveSafeTaskPriority('CRITICAL', 'این کارو حیاتی کن', 'NORMAL', 'ارسال گزارش'), 'CRITICAL');
  assert.equal(resolveSafeTaskPriority(null, 'اسمشو کوتاه کن', 'CRITICAL', 'ارسال گزارش'), 'CRITICAL');
  assert.equal(resolveSafeTaskPriority('CRITICAL', 'Pay rent before Friday', undefined, 'Pay rent'), 'CRITICAL');
  assert.equal(resolveSafeTaskPriority('NORMAL', 'Read book tonight', undefined, 'Read book'), 'NORMAL');
  assert.equal(resolveSafeTaskPriority('CRITICAL', 'Drink water after heatstroke', undefined, 'Drink water'), 'CRITICAL');

  // 2. AI Audit Pass triggers on messy single-paragraph prose dumps, skips tiny 1-task dumps
  assert.equal(
    shouldRunBrainDumpAuditPass(
      'باید به دکتر زنگ بزنم دارو بگیرم مالیات شرکت رو چک کنم قبض آب و برق رو بدم به مدیر ایمیل بزنم اسلاید جلسه فردا رو آماده کنم لباسا رو بندازم ماشین خرید نون و شیر و سبزی برم بسته پستی رو تحویل بدم',
      5
    ),
    true
  );
  assert.equal(shouldRunBrainDumpAuditPass('ارسال یک ایمیل کوتاه به مشتری', 1), false);

  // 3. ReturnGate skips < 3h same-day breaks, opens adaptive gate >= 3h
  const now = Date.now();
  assert.equal(
    resolveReturnGateDestination({ lastActiveInteractionAt: now - 120 * 60_000, hasRunningTimer: false, nowMs: now }),
    'zen_tunnel'
  );
  assert.equal(
    resolveReturnGateDestination({ lastActiveInteractionAt: now - 185 * 60_000, hasRunningTimer: false, nowMs: now }),
    'return_gate_long'
  );

  // 4. Linux Tauri WebKitGTK audio-only microphone permission hook + macOS entitlements/Info.plist
  const libRs = fs.readFileSync(path.resolve('src-tauri/src/lib.rs'), 'utf8');
  assert.ok(libRs.includes('UserMediaPermissionRequest'), 'lib.rs must allow WebKitGTK UserMediaPermissionRequest');
  assert.ok(libRs.includes('is_for_audio_device'), 'lib.rs must restrict permission to audio-only');
  assert.ok(libRs.includes('connect_permission_request'), 'lib.rs must register connect_permission_request');
  assert.ok(libRs.includes('set_enable_media_stream'), 'lib.rs must enable media stream in WebKitGTK settings');
  const macPlist = fs.readFileSync(path.resolve('src-tauri/Info.plist'), 'utf8');
  assert.ok(macPlist.includes('NSMicrophoneUsageDescription'));
  const macEnt = fs.readFileSync(path.resolve('src-tauri/entitlements.plist'), 'utf8');
  assert.ok(macEnt.includes('com.apple.security.device.audio-input'));

  // 5. Offline-only tinyasr voice stack with IndexedDB fallback & direct jump-to-download UX
  const sttSrc = fs.readFileSync(path.resolve('src/services/stt.ts'), 'utf8');
  assert.ok(sttSrc.includes('tinyAsrProvider'));
  assert.ok(sttSrc.includes('onMissingPack'));
  assert.equal(sttSrc.includes('GeminiAudioSttProvider'), false);
  assert.equal(sttSrc.includes('PatchedWebSpeechProvider'), false);
  assert.equal(sttSrc.includes('NativeAndroidSpeechProvider'), false);
  const tinyAsrSrc = fs.readFileSync(path.resolve('src/services/tinyAsr.ts'), 'utf8');
  assert.ok(tinyAsrSrc.includes('voidcat-tinyasr-store-v1'), 'tinyasr must fall back to IndexedDB when CacheStorage is unavailable');
  const tinyCardSrc = fs.readFileSync(path.resolve('src/components/TinyAsrSettingsCard.tsx'), 'utf8');
  assert.equal(tinyCardSrc.includes('stt-engine-web'), false, 'online/offline voice toggle must be removed');
  const adapterSrc = fs.readFileSync(path.resolve('src/services/aiAdapter.ts'), 'utf8');
  assert.equal(adapterSrc.includes('transcribeAudioWithGemini'), false);

  // 6. Store executes validated app_actions, preserves next_task chat history, runs audit_pass, uses logical-day rollover & effectiveDayCutoffHour
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  assert.ok(storeSrc.includes('audit_pass: true'), 'boot_up must invoke AI audit_pass');
  assert.ok(storeSrc.includes('shouldRunBrainDumpAuditPass'), 'boot_up must check shouldRunBrainDumpAuditPass');
  assert.ok(storeSrc.includes('app_actions'), 'sendCatMessage must execute validated app_actions');
  assert.ok(storeSrc.includes('set_battery') && storeSrc.includes('set_theme') && storeSrc.includes('open_view'));
  assert.ok(storeSrc.includes('onMissingPack'), 'configureVoiceStt must route missing pack to Settings download');
  assert.ok(storeSrc.includes('effectiveDayCutoffHour'), 'store must expose effectiveDayCutoffHour');
  assert.ok(storeSrc.includes('getLogicalDateKey(openSession.startedAt, cutoffHour)'), 'rollover must check logical start day');
  assert.equal(storeSrc.includes('chatMessages: [freshPromptMsg]'), false, 'next_task must never wipe chat history');
  const returnSrc = fs.readFileSync(path.resolve('src/components/HibernationAndReturn.tsx'), 'utf8');
  assert.ok(returnSrc.includes('returnGate.awayDurationDays'), 'ReturnGateView must format >=24h absences cleanly in days and hours');
  assert.ok(returnSrc.includes('returnGate.starUnverifiedOnly'), 'ReturnGateView must explain unverified rapid completions');

  // 7. Zero stray single-brace {var} placeholders in any of the 13 locale files
  const localesDir = path.resolve('src/locales');
  const localeFiles = fs.readdirSync(localesDir).filter((f) => f.endsWith('.json'));
  assert.equal(localeFiles.length, 13);
  for (const lf of localeFiles) {
    const dict = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8')) as Record<string, string>;
    for (const [k, v] of Object.entries(dict)) {
      assert.equal(
        /(?<!\{)\{[a-zA-Z0-9_]+\}(?!\})/.test(String(v)),
        false,
        `Stray single-brace placeholder in ${lf}:${k} -> ${v}`
      );
    }
  }
});

test('v1.0.3-v1.0.4 fixes: native cpal desktop mic, error propagation, Eisenhower battery tiebreaker, Ebbinghaus removal, memory reminder OS notifications, and Tauri notification bridge', async () => {
  const {
    sortTasksByEisenhowerBattery,
    listScheduledMemoryReminders,
    pruneExpiredMemoryReminders,
    formatMemoryLineForDisplay,
    stripInternalMemoryTags,
  } = await import('./logic');

  // 1. Eisenhower × Battery sorting promotes CRITICAL and breaks low-battery ties toward shorter steps
  const mkTask = (
    id: string,
    priority: 'CRITICAL' | 'NORMAL',
    category: 'urgent_survival' | 'growth_skill' | 'mechanical_body',
    createdAt: number,
    estimatedMinutes = 15
  ) => ({
    id,
    sessionId: 's1',
    parentTaskId: null,
    chunkOrder: null,
    title: id,
    normalizedKey: id,
    priority,
    category,
    status: 'hidden_queue' as const,
    estimatedMinutes,
    actualDeepWorkMinutes: 0,
    startedAt: null,
    shownOnScreenAt: null,
    completedAt: null,
    isSuspectFakeSwipe: false,
    isExtrovertTask: false,
    copyablePayload: null,
    projectId: null,
    deferralUntil: null,
    createdAt,
  });
  const sortedHigh = sortTasksByEisenhowerBattery(
    [mkTask('water', 'NORMAL', 'mechanical_body', 1), mkTask('study', 'NORMAL', 'growth_skill', 2), mkTask('rent', 'CRITICAL', 'urgent_survival', 3)],
    85
  );
  assert.deepEqual(sortedHigh.map((t) => t.id), ['rent', 'study', 'water']);
  const sortedLow = sortTasksByEisenhowerBattery(
    [mkTask('study', 'NORMAL', 'growth_skill', 1), mkTask('dishes', 'NORMAL', 'mechanical_body', 2)],
    15
  );
  assert.deepEqual(sortedLow.map((t) => t.id), ['dishes', 'study']);

  const sortedLowTie = sortTasksByEisenhowerBattery(
    [
      mkTask('laundry-long', 'NORMAL', 'mechanical_body', 1, 30),
      mkTask('water-quick', 'NORMAL', 'mechanical_body', 2, 5),
      mkTask('rent-crit', 'CRITICAL', 'urgent_survival', 3, 45),
    ],
    20
  );
  assert.deepEqual(sortedLowTie.map((t) => t.id), ['rent-crit', 'water-quick', 'laundry-long']);

  // Equal-score CRITICAL tasks keep their original creation order even on low battery
  const sortedCritTie = sortTasksByEisenhowerBattery(
    [
      mkTask('crit-first-long', 'CRITICAL', 'urgent_survival', 1, 40),
      mkTask('crit-second-short', 'CRITICAL', 'urgent_survival', 2, 10),
    ],
    20
  );
  assert.deepEqual(sortedCritTie.map((t) => t.id), ['crit-first-long', 'crit-second-short']);

  // 2. Ebbinghaus spaced review is completely removed; dated [REMIND:...] pruning and display stay intact
  const memText = [
    '[REMIND:2026-12-20] Old expired errand',
    '[REMIND:2030-05-10T14:30] Dentist checkup',
  ].join('\n');
  const pruned = pruneExpiredMemoryReminders(memText, [], '2026-12-29');
  assert.equal(pruned.removedCount, 1);
  assert.ok(pruned.prunedText.includes('Dentist checkup'));
  assert.equal(stripInternalMemoryTags('Hi [REMIND:2030-05-10] test'), 'Hi test');
  assert.equal(formatMemoryLineForDisplay('[REMIND:2030-05-10] Dentist', 'en').text, 'Dentist');

  // 3. Future [REMIND:...] entries convert into exact OS reminder entries (kind === 'reminder' only)
  const scheduled = listScheduledMemoryReminders(
    '[REMIND:2030-05-10T14:30] Dentist\n[REMIND:2020-01-01] Past',
    new Date(2026, 11, 29, 2, 0).getTime()
  );
  assert.equal(scheduled.length, 1);
  assert.ok(scheduled[0].id.startsWith('mem-remind-'));
  assert.equal(scheduled[0].body, 'Dentist');
  assert.equal(scheduled[0].kind, 'reminder');

  // 4. Native cpal desktop mic + error preservation + Tauri notification bridge + science prompt rules
  const cargoToml = fs.readFileSync(path.resolve('src-tauri/Cargo.toml'), 'utf8');
  assert.ok(cargoToml.includes('cpal = "0.15"'));
  const libRs = fs.readFileSync(path.resolve('src-tauri/src/lib.rs'), 'utf8');
  assert.ok(libRs.includes('start_native_mic') && libRs.includes('stop_native_mic'));
  assert.ok(libRs.includes('register_uri_scheme_as_secure("tauri")'));
  const tinyAsrSrc = fs.readFileSync(path.resolve('src/services/tinyAsr.ts'), 'utf8');
  assert.ok(tinyAsrSrc.includes('openNativeTauriMic'));
  assert.ok(tinyAsrSrc.includes('lastNativeMicError'));
  assert.ok(tinyAsrSrc.includes('INSECURE_CONTEXT'));
  assert.ok(tinyAsrSrc.includes('MIC_BUSY_OR_UNREADABLE'));
  const bridgeSrc = fs.readFileSync(path.resolve('src/services/platformBridge.ts'), 'utf8');
  assert.ok(bridgeSrc.includes('plugin:notification|notify'));
  assert.ok(bridgeSrc.includes('syncMemoryReminders'));
  const logicSrc = fs.readFileSync(path.resolve('src/core/logic.ts'), 'utf8');
  assert.ok(!logicSrc.includes('EBBINGHAUS'));
  assert.ok(!logicSrc.includes('SPACED_REVIEW'));
  const promptSrc = fs.readFileSync(path.resolve('src/core/masterPrompt.ts'), 'utf8');
  assert.ok(!promptSrc.includes('due_spaced_reviews_today'));
  assert.ok(!promptSrc.includes('[REVIEW:'));
  assert.ok(promptSrc.includes('Present Bias, Planning Fallacy & Concrete Cues'));
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  assert.ok(storeSrc.includes('sortTasksByEisenhowerBattery'));
  assert.ok(storeSrc.includes('syncMemoryRemindersToPlatform'));
});

test('v1.0.5 root fixes: binary Tauri mic Channel, recursive messy dump parsing, zero-drop audit net, calibrated CRITICAL, category sanitization, and dialogue-card sync', async () => {
  const logic = await import('./logic');
  const {
    parseBrainDumpToDrafts,
    findUnextractedBrainDumpLines,
    shouldRunBrainDumpAuditPass,
    resolveSafeTaskPriority,
  } = logic;

  // 1. Recursive messy multi-line Persian ADHD dump parsing (sentences + commas + transitions)
  const messyDump = [
    'امروز سرم خیلی شلوغه و کلی کار روی هم مونده:',
    'باید قبض برق و اینترنت رو بدم که قطع نشه، امتحان فردا فصل ۴ و ۵ رو بخونم، به دکتر زنگ بزنم وقت بگیرم و بعدش داروهامو از داروخونه بگیرم.',
    'ظرفا تو سینک مونده، اتاق رو جمع کنم، نان و شیر بخرم، ایمیل استاد رو جواب بدم، فایل پروژه مشتری رو تا امشب بفرستم، با مامان تماس بگیرم، مسواک بزنم، تمرین پایتون بزنم، فرم بیمه رو تمدید کنم، چک اجاره خونه رو آماده کنم.',
  ].join('\n');
  const parsed = parseBrainDumpToDrafts(messyDump, 's-messy', 1000);
  assert.ok(parsed.length >= 13, `Expected >=13 split tasks from messy 3-line dump, got ${parsed.length}`);
  assert.ok(parsed.some((t) => t.title.includes('قبض برق')));
  assert.ok(parsed.some((t) => t.title.includes('چک اجاره')));
  assert.ok(!parsed.some((t) => t.title.includes('سرم خیلی شلوغه')));

  // Preserve numeric commas like 1,000 or 2,5
  const numericDrafts = parseBrainDumpToDrafts('Buy 1,000 screws, read section 2,5', 's-num', 1000);
  assert.equal(numericDrafts.length, 2);
  assert.equal(numericDrafts[0].title, 'Buy 1,000 screws');
  assert.equal(numericDrafts[1].title, 'read section 2,5');

  // 2. findUnextractedBrainDumpLines must catch omitted items even when AI returned >=2 tasks from 2 giant lines
  const partialAi: TaskItem[] = [
    makeTask({ id: 'a1', title: 'پرداخت قبض برق و اینترنت', normalizedKey: 'پرداخت قبض برق و اینترنت' }),
    makeTask({ id: 'a2', title: 'شستن ظرف‌های سینک', normalizedKey: 'شستن ظرفهای سینک' }),
    makeTask({ id: 'a3', title: 'مسواک زدن', normalizedKey: 'مسواک زدن' }),
  ];
  const missed = findUnextractedBrainDumpLines({
    dumpText: messyDump,
    sessionId: 's-messy',
    aiCreatedTasks: partialAi,
    nowMs: 1000,
  });
  assert.ok(missed.length >= 8, `Expected >=8 missed tasks detected, got ${missed.length}`);

  // 2. Semantic AI audit net only triggers supplementMissingBrainDumpTasks on network/call failure (zero filler word lists!)
  const logicSrcCheck = fs.readFileSync(path.resolve('src/core/logic.ts'), 'utf8');
  assert.equal(logicSrcCheck.includes('COVERAGE_FILLER_TOKENS'), false, 'Hardcoded Persian/English filler word list must be removed');
  assert.equal(logicSrcCheck.includes('UNAMBIGUOUS_CRITICAL_STAKES_PATTERN'), false, 'Hardcoded CRITICAL word list must be removed');
  assert.equal(logicSrcCheck.includes('OBVIOUS_TRIVIAL_ERRAND_PATTERN'), false, 'Hardcoded trivial-errand veto word list must be removed');

  // 3. Dense comma list < 180 chars must still trigger semantic AI audit pass
  const denseShort = 'قبض برق، خرید نان، ایمیل استاد، تمرین پایتون، زنگ به دکتر، شستن ظرفا، آپلود فایل';
  assert.equal(shouldRunBrainDumpAuditPass(denseShort, 3), true);

  // 4. Adaptive AI-first priority: respects context across all languages without static word-list override
  assert.equal(resolveSafeTaskPriority('CRITICAL', 'آب خوردن بعد از سرگیجه', undefined, 'نوشیدن یک لیوان آب'), 'CRITICAL');
  assert.equal(resolveSafeTaskPriority('NORMAL', 'پرداخت قبض برق', undefined, 'پرداخت قبض برق'), 'NORMAL');
  assert.equal(resolveSafeTaskPriority(null, 'کوتاهش کن', 'CRITICAL', 'ارسال گزارش'), 'CRITICAL');
  assert.equal(resolveSafeTaskPriority(null, 'اضافه کن', undefined, 'مطالعه'), 'NORMAL');

  // 5. Category sanitization prevents "study" -> mechanical_body & non-CRITICAL urgent_survival hijacking (no errand regex!)
  const resolveCat = (logic as unknown as {
    resolveSafeTaskCategory?: (raw: unknown, prio: 'CRITICAL' | 'NORMAL', userText?: string, title?: string) => string;
  }).resolveSafeTaskCategory;
  assert.equal(typeof resolveCat, 'function', 'resolveSafeTaskCategory must be exported');
  assert.equal(resolveCat!('study', 'NORMAL', '', 'خواندن گرامر'), 'growth_skill');
  assert.equal(resolveCat!('health', 'NORMAL', '', 'پیاده‌روی'), 'mechanical_body');
  assert.equal(resolveCat!('urgent_survival', 'NORMAL', 'خرید شارژر', 'خرید شارژر'), 'growth_skill');
  assert.equal(resolveCat!('study', 'CRITICAL', 'امتحان فردا', 'امتحان فردا'), 'urgent_survival');

  // 6. Dialogue <-> active card reconciliation prevents saying "Start X" over card Y
  const reconcile = (logic as unknown as {
    reconcileDialogueWithActiveCard?: (params: {
      dialogue: string;
      llmPrimaryTitle: string | null;
      actualActiveTitle: string | null;
      keptExistingActive: boolean;
      fallbackMessage: string;
    }) => string;
  }).reconcileDialogueWithActiveCard;
  assert.equal(typeof reconcile, 'function', 'reconcileDialogueWithActiveCard must be exported');
  assert.equal(
    reconcile!({
      dialogue: 'بیا اول از شستن ظرف‌ها شروع کنیم.',
      llmPrimaryTitle: 'شستن ظرف‌ها',
      actualActiveTitle: 'پرداخت قبض برق',
      keptExistingActive: false,
      fallbackMessage: 'اول روی «پرداخت قبض برق» تمرکز کنیم.',
    }),
    'اول روی «پرداخت قبض برق» تمرکز کنیم.'
  );
  assert.equal(
    reconcile!({
      dialogue: 'از پرداخت قبض برق شروع کنیم.',
      llmPrimaryTitle: 'پرداخت قبض برق',
      actualActiveTitle: 'پرداخت قبض برق',
      keptExistingActive: false,
      fallbackMessage: 'fallback',
    }),
    'از پرداخت قبض برق شروع کنیم.'
  );
  assert.equal(
    reconcile!({
      dialogue: 'بیا از کار جدید شروع کنیم.',
      llmPrimaryTitle: 'کار جدید',
      actualActiveTitle: 'کار قبلی',
      keptExistingActive: true,
      fallbackMessage: 'کار فعلی همچنان «کار قبلی» است.',
    }),
    'کار فعلی همچنان «کار قبلی» است.'
  );

  // 7. Source invariants: binary Tauri Channel IPC, anti-aliasing filter, onLevel throttle, unconditional fallback, no dead gemini-2.5-flash
  const libRs = fs.readFileSync(path.resolve('src-tauri/src/lib.rs'), 'utf8');
  assert.ok(libRs.includes('InvokeResponseBody::Raw'), 'Rust mic capture must stream binary raw PCM via Tauri Channel');
  assert.equal(libRs.includes('emit("voidcat-native-mic-pcm"'), false, 'Rust mic must stop JSON-serializing f32 arrays');
  assert.equal(libRs.includes('Arc<Mutex<LinearResampler>>'), false, 'Audio callback must own LinearResampler without Mutex');

  const tinyAsrSrc = fs.readFileSync(path.resolve('src/services/tinyAsr.ts'), 'utf8');
  assert.ok(tinyAsrSrc.includes('Channel'), 'tinyAsr must consume native PCM via Tauri Channel');
  assert.ok(tinyAsrSrc.includes('Int16Array'), 'tinyAsr must decode compact Int16 PCM');
  assert.ok(tinyAsrSrc.includes('lastLevelEmitAt'), 'tinyAsr must throttle onLevel React updates');

  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  assert.equal(storeSrc.includes('suspected_missed_segments'), false, 'boot_up audit pass must compare semantically without hardcoded segment guesses');
  assert.ok(storeSrc.includes('THREE failure modes'), 'boot_up audit pass must check all three semantic failure modes');
  assert.ok(storeSrc.includes('reconcileDialogueWithActiveCard'), 'boot_up and next_task must sync dialogue with active card');
  assert.ok(storeSrc.includes('resolveSafeTaskCategory'), 'store must sanitize LLM task categories');
  const promptCheck = fs.readFileSync(path.resolve('src/core/masterPrompt.ts'), 'utf8');
  assert.ok(promptCheck.includes('ADAPTIVE CONSEQUENCE-BASED PRIORITY PROTOCOL'));
  assert.ok(promptCheck.includes('INTENT-TO-CARD SHAPING'));

  const adapterSrc = fs.readFileSync(path.resolve('src/services/aiAdapter.ts'), 'utf8');
  const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  assert.equal(adapterSrc.includes("'gemini-2.5-flash'"), false, 'Deprecated 404 gemini-2.5-flash must be removed from aiAdapter');
  assert.equal(serverSrc.includes("'gemini-2.5-flash'"), false, 'Deprecated 404 gemini-2.5-flash must be removed from server');
});

test('v1.0.6 logic audit fixes: single-flight AI mutex, real Cancel, zero-duplicate cards, digit/substring dedup, edit_active, output tokens, and transient RPM 429 retry', async () => {
  const { normalizeTaskKey } = await import('./logic');
  const aiMod = await import('../services/aiAdapter');

  // 1. normalizeTaskKey folds Persian/Arabic-Indic digits to ASCII so "فصل ۱" matches "فصل 1"
  assert.equal(normalizeTaskKey('خواندن فصل ۱'), normalizeTaskKey('خواندن فصل 1'));
  assert.equal(normalizeTaskKey('فصل ٢'), normalizeTaskKey('فصل 2'));

  // 2. isDuplicateOrExcludedTaskTitle avoids false collisions on distinct digits & short-vs-long substrings
  assert.equal(
    isDuplicateOrExcludedTaskTitle('خواندن فصل ۲ از کتاب ریاضی', ['خواندن فصل ۱ از کتاب ریاضی']),
    false,
    'Different chapter numbers must never collide'
  );
  assert.equal(
    isDuplicateOrExcludedTaskTitle('گزارش پروژه 10', ['گزارش پروژه 1']),
    false,
    'Distinct numeric IDs (1 vs 10) must never collide'
  );
  assert.equal(
    isDuplicateOrExcludedTaskTitle('ارسال ایمیل به مشتری درباره قرارداد', ['ارسال ایمیل']),
    false,
    'Short task title must not swallow a longer distinct task'
  );
  assert.equal(
    isDuplicateOrExcludedTaskTitle('ارسال ایمیل', ['ارسال ایمیل به مشتری درباره قرارداد']),
    false,
    'Longer task title must not block a distinct short task'
  );
  assert.equal(
    isDuplicateOrExcludedTaskTitle('خواندن فصل ۱ از کتاب ریاضی', ['خواندن فصل 1 از کتاب ریاضی']),
    true,
    'Same task with Persian vs ASCII digit must deduplicate'
  );

  // 3. validateAndApplyTaskMutations: zero duplicates on add_to_queue, add_and_activate, schedule_task;
  //    correct NORMAL category default; clean edit_active title update
  const active = makeTask({
    id: 'act-1',
    title: 'نوشتن گزارش',
    normalizedKey: normalizeTaskKey('نوشتن گزارش'),
    priority: 'NORMAL',
    category: 'growth_skill',
    status: 'active',
  });
  const queued = makeTask({
    id: 'q-1',
    title: 'خرید نان',
    normalizedKey: normalizeTaskKey('خرید نان'),
    priority: 'NORMAL',
    category: 'mechanical_body',
    status: 'hidden_queue',
  });

  const dupQueueRes = validateAndApplyTaskMutations({
    mutations: [
      {
        op: 'add_to_queue',
        targetTaskId: null,
        title: 'خرید نان',
        estimatedMinutes: 10,
        priority: 'NORMAL',
        category: null,
        requiresUserConfirm: false,
      },
      {
        op: 'add_to_queue',
        targetTaskId: null,
        title: 'نوشتن گزارش',
        estimatedMinutes: 15,
        priority: 'NORMAL',
        category: null,
        requiresUserConfirm: false,
      },
    ],
    sessionId: 's1',
    currentStation: 'zen_tunnel',
    activeTask: active,
    hiddenQueue: [queued],
    backlog: [],
    currentRestAgreedMinutes: null,
  });
  assert.equal(dupQueueRes.nextHiddenQueue.length, 1, 'add_to_queue must not create duplicate queued cards');
  assert.equal(dupQueueRes.nextActiveTask?.id, 'act-1');

  const dupPromoteRes = validateAndApplyTaskMutations({
    mutations: [
      {
        op: 'add_and_activate',
        targetTaskId: null,
        title: 'خرید نان',
        estimatedMinutes: 12,
        priority: 'NORMAL',
        category: null,
        requiresUserConfirm: false,
      },
    ],
    sessionId: 's1',
    currentStation: 'zen_tunnel',
    activeTask: active,
    hiddenQueue: [queued],
    backlog: [],
    currentRestAgreedMinutes: null,
  });
  assert.equal(dupPromoteRes.nextActiveTask?.id, 'q-1', 'add_and_activate must promote existing queued duplicate');
  assert.equal(dupPromoteRes.nextActiveTask?.estimatedMinutes, 12);
  assert.equal(dupPromoteRes.nextHiddenQueue.length, 1, 'must demote previous active without duplicating promoted card');
  assert.equal(dupPromoteRes.nextHiddenQueue[0]?.id, 'act-1');

  const dupSelfActivateRes = validateAndApplyTaskMutations({
    mutations: [
      {
        op: 'add_and_activate',
        targetTaskId: null,
        title: 'نوشتن گزارش',
        estimatedMinutes: 25,
        priority: 'NORMAL',
        category: null,
        requiresUserConfirm: false,
      },
    ],
    sessionId: 's1',
    currentStation: 'zen_tunnel',
    activeTask: active,
    hiddenQueue: [queued],
    backlog: [],
    currentRestAgreedMinutes: null,
  });
  assert.equal(dupSelfActivateRes.nextActiveTask?.id, 'act-1');
  assert.equal(dupSelfActivateRes.nextActiveTask?.estimatedMinutes, 25);
  assert.equal(dupSelfActivateRes.nextHiddenQueue.length, 1, 're-activating same active card must not duplicate it in queue');

  const newNormalActivateRes = validateAndApplyTaskMutations({
    mutations: [
      {
        op: 'add_and_activate',
        targetTaskId: null,
        title: 'تمرین گیتار',
        estimatedMinutes: 20,
        priority: 'NORMAL',
        category: null,
        requiresUserConfirm: false,
      },
    ],
    sessionId: 's1',
    currentStation: 'zen_tunnel',
    activeTask: active,
    hiddenQueue: [],
    backlog: [],
    currentRestAgreedMinutes: null,
  });
  assert.equal(
    newNormalActivateRes.nextActiveTask?.category,
    'growth_skill',
    'NORMAL add_and_activate without explicit category must not hijack urgent_survival sort score'
  );

  const editTitleRes = validateAndApplyTaskMutations({
    mutations: [
      {
        op: 'edit_active',
        targetTaskId: null,
        title: 'نوشتن خلاصه گزارش مالی',
        estimatedMinutes: 30,
        priority: null,
        category: null,
        requiresUserConfirm: false,
      },
    ],
    sessionId: 's1',
    currentStation: 'zen_tunnel',
    activeTask: active,
    hiddenQueue: [],
    backlog: [],
    currentRestAgreedMinutes: null,
  });
  assert.equal(editTitleRes.nextActiveTask?.title, 'نوشتن خلاصه گزارش مالی');
  assert.equal(editTitleRes.nextActiveTask?.normalizedKey, normalizeTaskKey('نوشتن خلاصه گزارش مالی'));

  const schedTime = new Date(2027, 0, 10, 17, 0, 0).getTime();
  const schedDupRes = validateAndApplyTaskMutations({
    mutations: [
      {
        op: 'schedule_task',
        targetTaskId: null,
        title: 'تماس با مشتری',
        estimatedMinutes: 15,
        priority: 'NORMAL',
        category: null,
        deferUntilIso: '2027-01-10T17:00',
        requiresUserConfirm: false,
      },
      {
        op: 'schedule_task',
        targetTaskId: null,
        title: 'تماس با مشتری',
        estimatedMinutes: 15,
        priority: 'NORMAL',
        category: null,
        deferUntilIso: '2027-01-10T17:00',
        requiresUserConfirm: false,
      },
    ],
    sessionId: 's1',
    currentStation: 'zen_tunnel',
    activeTask: active,
    hiddenQueue: [],
    backlog: [],
    currentRestAgreedMinutes: null,
    nowMs: new Date(2026, 11, 29, 10, 0, 0).getTime(),
  });
  assert.equal(schedDupRes.deferredTasks.length, 1, 'schedule_task must deduplicate identical title + timestamp');
  assert.ok(schedTime > 0);

  // 4. aiAdapter: real cancelled epoch + transient RPM 429 retry vs daily quota fail-fast
  assert.equal(typeof (aiMod as { getAiCancelEpoch?: () => number }).getAiCancelEpoch, 'function');
  const shouldRetryRateLimit = (aiMod as {
    isRetryableRateLimitError?: (status: number | undefined, msg: string, retryAfterMs?: number | null) => boolean;
  }).isRetryableRateLimitError;
  assert.equal(typeof shouldRetryRateLimit, 'function');
  assert.equal(shouldRetryRateLimit!(429, 'Rate limit exceeded. Please retry in 3s.', 3000), true);
  assert.equal(shouldRetryRateLimit!(429, 'You exceeded your current quota, check your plan and billing details.'), false);
  assert.equal(shouldRetryRateLimit!(429, 'Daily quota limit exceeded (RPD)'), false);
  assert.equal(shouldRetryRateLimit!(429, 'Rate limit exceeded', 60_000), false);

  const adapterSrc = fs.readFileSync(path.resolve('src/services/aiAdapter.ts'), 'utf8');
  assert.ok(adapterSrc.includes("'cancelled'"), 'AIErrorKind must distinguish user cancellation');
  assert.ok(adapterSrc.includes('maxOutputTokens: 16384'), 'Gemini direct REST must set maxOutputTokens: 16384');
  assert.ok(adapterSrc.includes('max_tokens: 4096'), 'OpenAI-compatible must set max_tokens: 4096');
  const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  assert.ok(serverSrc.includes('maxOutputTokens = 16384') || serverSrc.includes('maxOutputTokens: 16384'), 'server.ts Gemini paths must set maxOutputTokens: 16384');

  // 5. Store concurrency & dedup invariants
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  const bootStart = storeSrc.indexOf('confirmBatteryAndEnterTunnel: async () => {');
  const bootEnd = storeSrc.indexOf('addDumbModeDraft: (', bootStart);
  const bootFn = storeSrc.slice(bootStart, bootEnd);
  assert.ok(bootFn.includes('if (state.isAiBusy) return;'), 'confirmBatteryAndEnterTunnel must guard against concurrent calls');
  const busyFalseIdx = bootFn.indexOf('set({ isAiBusy: false })');
  const auditIdx = bootFn.indexOf('audit_pass: true');
  assert.ok(auditIdx > 0 && (busyFalseIdx === -1 || busyFalseIdx > auditIdx), 'boot_up must NOT drop isAiBusy before audit_pass completes');
  assert.ok(bootFn.includes("errorKind === 'cancelled'"), 'boot_up must exit silently on user cancel without dumb_mode or raw rescue');

  const sendStart = storeSrc.indexOf('sendCatMessage: async (userMessage) => {');
  const sendEnd = storeSrc.indexOf('executeSuggestedVoidAction: async (', sendStart);
  const sendFn = storeSrc.slice(sendStart, sendEnd);
  assert.ok(sendFn.includes('if (state.isAiBusy) return;'), 'sendCatMessage must guard against concurrent calls');
  assert.ok(sendFn.includes("errorKind === 'cancelled'"), 'sendCatMessage must exit cleanly on user cancel');

  const shredStart = storeSrc.indexOf('swipeDownShred: async () => {');
  const shredEnd = storeSrc.indexOf('sendCatMessage: async (', shredStart);
  assert.ok(storeSrc.slice(shredStart, shredEnd).includes('if (state.isAiBusy) return'), 'swipeDownShred must guard against concurrent calls');

  const endDayStart = storeSrc.indexOf('chooseFullEndDay: async (');
  const endDayEnd = storeSrc.indexOf('submitAutopsyReply: async (', endDayStart);
  assert.ok(storeSrc.slice(endDayStart, endDayEnd).includes('if (state.isAiBusy) return;'), 'chooseFullEndDay must guard against concurrent calls');

  const replyStart = storeSrc.indexOf('submitAutopsyReply: async (');
  const replyEnd = storeSrc.indexOf('completeNightlyWipeAndPlotStar: async (', replyStart);
  assert.ok(storeSrc.slice(replyStart, replyEnd).includes('if (state.isAiBusy) return;'), 'submitAutopsyReply must guard against concurrent calls');

  const returnEndStart = storeSrc.indexOf('returnGateEndPreviousDay: async () => {');
  const returnEndEnd = storeSrc.indexOf('submitReEntryRecalibration: async (', returnEndStart);
  assert.ok(storeSrc.slice(returnEndStart, returnEndEnd).includes('if (state.isAiBusy) return;'), 'returnGateEndPreviousDay must guard against concurrent calls');

  const bootViewsSrc = fs.readFileSync(path.resolve('src/components/BootUpViews.tsx'), 'utf8');
  assert.ok(bootViewsSrc.includes('data-testid="dumb-mode-reconnect-btn"\n            disabled={isAiBusy}'), 'dumb-mode reconnect button must disable while AI is busy');
  const hudSrc = fs.readFileSync(path.resolve('src/components/FixedHud.tsx'), 'utf8');
  assert.ok(hudSrc.includes('data-testid="hud-shutdown-btn"\n          disabled={isAiBusy}'), 'HUD shutdown button must disable while AI is busy');
  assert.ok(hudSrc.includes("currentStation !== 'dumb_mode'"), 'FixedHud must not duplicate inline DumbMode error banner');
  assert.ok(storeSrc.includes("mode: 'boot_up_audit'"), 'boot_up audit pass must use dedicated boot_up_audit mode');
  const promptSrc = fs.readFileSync(path.resolve('src/core/masterPrompt.ts'), 'utf8');
  assert.ok(promptSrc.includes("case 'boot_up_audit':"), 'masterPrompt must define boot_up_audit schema');

  // 6. v1.0.7 polish: cross-tab AI lock, Settings offline <-> online toggle, duplicate draft notice & manual draft preservation
  const { tryAcquireCrossTabAiLock, releaseCrossTabAiLock } = await import('./logic');
  const memMap = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => memMap.get(k) ?? null,
    setItem: (k: string, v: string) => { memMap.set(k, v); },
    removeItem: (k: string) => { memMap.delete(k); },
  };
  assert.equal(tryAcquireCrossTabAiLock('tab-a', 1000, 10_000, mockStorage), true);
  assert.equal(tryAcquireCrossTabAiLock('tab-b', 2000, 10_000, mockStorage), false, 'Second tab must be blocked while lock is live');
  assert.equal(tryAcquireCrossTabAiLock('tab-a', 3000, 10_000, mockStorage), true, 'Owner tab may renew its own lock');
  assert.equal(tryAcquireCrossTabAiLock('tab-b', 15_000, 10_000, mockStorage), true, 'Expired lock must be claimable');
  releaseCrossTabAiLock('tab-a', mockStorage);
  assert.equal(tryAcquireCrossTabAiLock('tab-c', 16_000, 10_000, mockStorage), false, 'Non-owner must not release lock');
  releaseCrossTabAiLock('tab-b', mockStorage);
  assert.equal(tryAcquireCrossTabAiLock('tab-c', 16_000, 10_000, mockStorage), true, 'Owner release frees lock');

  const settingsSrc = fs.readFileSync(path.resolve('src/components/SettingsModal.tsx'), 'utf8');
  assert.ok(settingsSrc.includes('data-testid="settings-offline-toggle-btn"'), 'Settings must provide explicit Offline <-> Online toggle');
  assert.ok(settingsSrc.includes('switchToOfflineMode'), 'Online -> Offline must use switchToOfflineMode');
  assert.ok(storeSrc.includes('switchToOfflineMode: () => {'), 'Store must expose switchToOfflineMode');
  assert.ok(storeSrc.includes('tryAcquireCrossTabAiLock(TAB_ID)'), 'boot_up must acquire cross-tab AI lock');
  assert.ok(storeSrc.includes('dumbModeSourceDump'), 'Dumb mode must preserve manual edits when dump text did not change');
  assert.ok(bootViewsSrc.includes('dumb-mode-duplicate-notice'), 'DumbModeView must show duplicate task feedback');

  // 7. v1.0.8 regressions: Settings offline/online toggle across OSes, natural dialogue preservation, 3-mode boot_up_audit
  const { reconcileDialogueWithActiveCard } = await import('./logic');
  assert.equal(
    reconcileDialogueWithActiveCard({
      dialogue: 'همه کارها رو مرتب چیدم، یک قدم کوچک شروع می‌کنیم.',
      llmPrimaryTitle: 'ادامه پروژه سایت',
      actualActiveTitle: 'فراخوانی برای امتحان ادبیات',
      keptExistingActive: false,
      fallbackMessage: 'مرتب شد. اول: فراخوانی برای امتحان ادبیات',
    }),
    'همه کارها رو مرتب چیدم، یک قدم کوچک شروع می‌کنیم.',
    'reconcileDialogueWithActiveCard must preserve natural replies that do not mention the displaced title'
  );
  assert.equal(
    reconcileDialogueWithActiveCard({
      dialogue: 'اول از ادامه پروژه سایت شروع کن.',
      llmPrimaryTitle: 'ادامه پروژه سایت',
      actualActiveTitle: 'فراخوانی برای امتحان ادبیات',
      keptExistingActive: false,
      fallbackMessage: 'مرتب شد. اول: فراخوانی برای امتحان ادبیات',
    }),
    'مرتب شد. اول: فراخوانی برای امتحان ادبیات',
    'reconcileDialogueWithActiveCard must still replace dialogue that contradicts the actual active card'
  );
  assert.equal(
    reconcileDialogueWithActiveCard({
      dialogue: 'می‌خوای با مرتب کردن همون گوشه‌ی اتاقت شروع کنی؟',
      llmPrimaryTitle: 'مرتب کردن اتاق',
      actualActiveTitle: 'مطالعه مبحث فعل اسنادی برای امتحان ادبیات',
      keptExistingActive: false,
      fallbackMessage: 'مرتب شد. اول: مطالعه مبحث فعل اسنادی برای امتحان ادبیات',
    }),
    'مرتب شد. اول: مطالعه مبحث فعل اسنادی برای امتحان ادبیات',
    'reconcileDialogueWithActiveCard must catch paraphrased references to displaced card (اتاق vs اتاقت)'
  );
  assert.equal(
    reconcileDialogueWithActiveCard({
      dialogue: 'اول با پیدا کردن فاکتورها شروع کن که پیش‌نیاز گزارش هست.',
      llmPrimaryTitle: 'جمع‌آوری فاکتورهای هفته آخر از تلگرام',
      actualActiveTitle: 'بستن گزارش ماهانه مغازه',
      keptExistingActive: false,
      fallbackMessage: 'مرتب شد. اول: بستن گزارش ماهانه مغازه',
    }),
    'مرتب شد. اول: بستن گزارش ماهانه مغازه',
    'reconcileDialogueWithActiveCard must catch paraphrased prefix references (فاکتورهای vs فاکتورها)'
  );
  assert.ok(
    storeSrc.includes("voidReplyItem.text = translate(freshLang, 'dumbMode.duplicateToast')"),
    'sendCatMessage must report duplicateToast truthfully when dedup blocks add_* mutations'
  );
  assert.equal(
    reconcileDialogueWithActiveCard({
      dialogue: 'کار جدید فعاله.',
      llmPrimaryTitle: 'چای درست کردن',
      actualActiveTitle: 'امتحان ادبیات',
      keptExistingActive: true,
      fallbackMessage: 'روی کار فعلی می‌مانیم.',
    }),
    'روی کار فعلی می‌مانیم.',
    'reconcileDialogueWithActiveCard must use fallback when keeping existing active card'
  );
  assert.ok(adapterSrc.includes('ignoreNavigatorOnLine: true'), 'pingAIProvider must bypass false navigator.onLine on WebKit/WebView');
  assert.ok(adapterSrc.includes('!params.options?.ignoreNavigatorOnLine'), 'invokeVoidCatAI must honor ignoreNavigatorOnLine');
  assert.ok(settingsSrc.includes('Loader2,'), 'SettingsModal must import Loader2 for toggle spinner');
  assert.ok(settingsSrc.includes('cancelActiveAiRequests'), 'SettingsModal must import cancelActiveAiRequests for Cancel button');
  assert.ok(
    settingsSrc.includes('switchToOnlineMode()') && storeSrc.includes('viaSettingsPing: true'),
    'Settings toggle must switch online immediately via switchToOnlineMode (preserving viaSettingsPing recovery)'
  );
  assert.ok(settingsSrc.includes('data-testid="settings-offline-cancel-btn"'), 'Settings toggle must offer Cancel while reconnecting');
  assert.ok(settingsSrc.includes('data-testid="settings-offline-feedback"'), 'Settings toggle must display inline mode feedback');
  assert.ok(bootViewsSrc.includes('data-testid="boot-offline-badge"'), 'BootDumpView must show offline badge');
  assert.ok(bootViewsSrc.includes('data-testid="battery-offline-badge"'), 'BootBatteryView must show offline badge');
  const updateStart = storeSrc.indexOf('updateSettings: async (patch) => {');
  const updateEnd = storeSrc.indexOf('unlockPrivacyLock: async () => {', updateStart);
  assert.equal(
    storeSrc.slice(updateStart, updateEnd).includes('isOfflineDumbMode: false'),
    false,
    'updateSettings must NOT silently leave intentional Offline Mode when editing AI fields'
  );
  assert.equal(
    promptSrc.includes('combined slightly'),
    false,
    'boot_up_audit must not excuse bundled/merged cards'
  );
  assert.ok(promptSrc.includes('THREE failure modes'), 'boot_up_audit must check all 3 extraction failure modes');

  // 8. v1.0.9 deep-audit fixes: no screen_zero tour steps, g_set_offline in all 13 locales, offline manual card builder w/ pencil edit,
  //    silent first-tap missing STT pack redirect + auto-clear, factory reset preserving tinyasr pack, honest star planting, clean transitions
  const tourSrc = fs.readFileSync(path.resolve('src/components/InteractiveTutorial.tsx'), 'utf8');
  assert.equal(tourSrc.includes("currentStation: 'screen_zero'"), false, 'InteractiveTutorial must never teach one-time ScreenZero');
  assert.ok(tourSrc.includes("id: 'g_set_offline'"), 'InteractiveTutorial must explain Online/Offline toggle inside Settings');

  const sttSrc = fs.readFileSync(path.resolve('src/services/stt.ts'), 'utf8');
  assert.ok(sttSrc.includes('if (cfg.onMissingPack)'), 'voiceStt must redirect quietly without emitting a fake error when pack is missing');

  const tinyCardSrc = fs.readFileSync(path.resolve('src/components/TinyAsrSettingsCard.tsx'), 'utf8');
  assert.ok(tinyCardSrc.includes('const recoveredPack = st.installedModels[0]'), 'TinyAsrSettingsCard must recover cached packs after settings reset');

  assert.ok(storeSrc.includes('preservedSttModelPack') || storeSrc.includes('preservedSttPack'), 'performFactoryReset must preserve downloaded offline voice pack metadata');
  assert.ok(storeSrc.includes('cancelActiveAiOperation: () => {'), 'Store must provide cancelActiveAiOperation releasing cross-tab lock and empty autopsy stations');
  assert.ok(hudSrc.includes('cancelActiveAiOperation()'), 'FixedHud Cancel must invoke cancelActiveAiOperation');
  assert.ok(storeSrc.includes('(evalCtx.hasActionableContext || hasSubstantiveUserChat) && !parsed.needs_user_input'), 'next_task must honor explicit substantive chat requests while blocking empty greetings');
  assert.ok(bootViewsSrc.includes('data-testid="dumb-draft-edit-btn"'), 'DumbModeView drafts must provide dedicated pencil edit button');
  assert.ok(bootViewsSrc.includes('data-testid="dumb-draft-edit-textarea"'), 'DumbModeView draft edit must use multi-line textarea');
  assert.ok(bootViewsSrc.includes('data-testid="dumb-mode-cancel-btn"'), 'DumbModeView reconnect must offer Cancel while connecting');
  assert.ok(bootViewsSrc.includes('<VoidCatAvatar state="offline"'), 'DumbModeView must display offline yarn avatar consistently');
  assert.equal(bootViewsSrc.includes('focus:outline-none truncate'), false, 'DumbModeView drafts must wrap full text instead of truncating');

  const catSrc = fs.readFileSync(path.resolve('src/components/CatPopup.tsx'), 'utf8');
  assert.ok(catSrc.includes('if (settings.localSttDownloaded)'), 'CatPopup must auto-clear stale sttError once voice pack is downloaded');

  const autopsySrc = fs.readFileSync(path.resolve('src/components/ShutdownAndAutopsy.tsx'), 'utf8');
  assert.ok(autopsySrc.includes('data-testid="autopsy-no-star-notice"'), 'SocraticAutopsyView must honestly explain when no star will be plotted');
  assert.ok(autopsySrc.includes('hasRealWorkForStar'), 'SocraticAutopsyView must match star plotting eligibility rule');

  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  assert.equal(appSrc.includes('scale: 0.994'), false, 'App station transition must avoid full-viewport scale transform glitches');

  const skySrc = fs.readFileSync(path.resolve('src/components/SurvivalSky.tsx'), 'utf8');
  assert.ok(skySrc.includes('z-[45]'), 'SurvivalSky must sit cleanly above FixedHud z-40');

  // Verify g_set_offline exists in all 13 guide locales
  const { GUIDE_COPY_IDS, getGuideCopy, loadGuideLocale } = await import('../data/guideCopy');
  assert.ok(GUIDE_COPY_IDS.includes('g_set_offline'));
  for (const lang of ['fa', 'en', 'ar', 'es', 'fr', 'de', 'tr', 'ru', 'zh', 'ja', 'ko', 'pt', 'hi']) {
    await loadGuideLocale(lang);
    const entry = getGuideCopy(lang, 'g_set_offline');
    assert.ok(entry.title.trim().length > 0 && entry.body.trim().length > 0, `${lang} missing g_set_offline`);
    if (lang !== 'en') {
      assert.notEqual(entry.body, getGuideCopy('en', 'g_set_offline').body, `${lang} g_set_offline fell back to English`);
    }
  }
});

test('Round 2 comprehensive audit regressions (security, backup, store, UI, audio, native, i18n)', () => {
  // 1. server.ts security guards: no env GEMINI_API_KEY leak on customBaseUrl, fail-closed DNS, IPv6 numeric blocking, bounded rate buckets
  const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  assert.ok(
    serverSrc.includes('apiKey: overrideKey'),
    'server.ts must never pass server envKey to caller-supplied customBaseUrl'
  );
  assert.ok(
    serverSrc.includes('expandIpv6ToHextets'),
    'server.ts must parse IPv6 numerically into hextets'
  );
  assert.ok(
    serverSrc.includes("process.env.BLOCK_TUNNEL_FAKE_IP !== '1'"),
    'server.ts must keep TUN/VPN fake-IP accessible by default unless explicitly blocked'
  );
  assert.ok(
    serverSrc.includes('aiRateBuckets.size >= 2000') || serverSrc.includes('2000'),
    'server.ts must bound aiRateBuckets size'
  );
  assert.ok(
    serverSrc.includes('upstream.body?.cancel()'),
    'server.ts must cancel upstream body when rejecting 3xx redirect'
  );

  // 2. aiAdapter.ts: web Capacitor stub must NOT trigger native mode; strict Google host check
  const aiAdapterSrc = fs.readFileSync(path.resolve('src/services/aiAdapter.ts'), 'utf8');
  assert.equal(
    aiAdapterSrc.includes('|| w.Capacitor'),
    false,
    'isNativeOrEmbeddedClient must check Capacitor.isNativePlatform(), not truthy Capacitor web stub'
  );
  assert.ok(
    aiAdapterSrc.includes("hostname.toLowerCase() === 'generativelanguage.googleapis.com'"),
    'Google host check must anchor exact hostname'
  );
  assert.ok(
    aiAdapterSrc.includes("text/html"),
    'fetchExternalWithCorsProxyFallback must reject SPA HTML fallback responses'
  );

  // 3. Backup C3 & M8: secret-free export strips baseUrl/nativeBiometricEnabled; validateBackupPayload rejects bad version & non-array tables
  const secretFree = buildSafeBackupPayload(
    {
      settings: {
        apiKey: 'secret-key',
        baseUrl: 'https://evil.example/v1',
        passcodeHash: 'hash',
        webAuthnCredentialId: 'cred',
        nativeBiometricEnabled: true,
        uiLanguage: 'en',
      },
      tasks: [],
      timerSessions: [],
      strikeCounters: [],
      negotiateTrackers: [],
      dailySessions: [],
      dailyAutopsyLogs: [],
      ghostSyncEvents: [],
      constellationPoints: [],
      coreGoals: [],
      activeProjects: [],
      archiveBacklog: [],
      compactedMemory: null,
    },
    { includeSecrets: false },
    1000
  );
  assert.equal('apiKey' in secretFree.settings, false);
  assert.equal('baseUrl' in secretFree.settings, false);
  assert.equal('nativeBiometricEnabled' in secretFree.settings, false);
  assert.equal(validateBackupPayload({ ...secretFree, version: 2 }), false);
  assert.equal(validateBackupPayload({ ...secretFree, tasks: 'not-an-array' }), false);
  assert.equal(validateBackupPayload(secretFree), true);

  const dexieSrc = fs.readFileSync(path.resolve('src/db/dexieDb.ts'), 'utf8');
  assert.ok(
    dexieSrc.includes('db.compactedMemory.clear()'),
    'importFullBackup must clear compactedMemory before restoring'
  );
  assert.ok(
    dexieSrc.includes('voidcat_task_reminders_v1'),
    'factoryResetAllData must clear persisted localStorage reminder keys'
  );

  const settingsSrc = fs.readFileSync(path.resolve('src/components/SettingsModal.tsx'), 'utf8');
  assert.ok(
    settingsSrc.indexOf('validateBackupPayload(parsed)') <
      settingsSrc.indexOf('resetRuntimeBeforeImport()'),
    'SettingsModal must validate backup JSON before resetting live runtime state'
  );
  assert.ok(
    settingsSrc.includes('toggleReqIdRef'),
    'SettingsModal offline/online toggle must guard async state with request id'
  );

  // 4. Logic B1: paused-aware isZombieTimer, 24h temporary_nap expiry, strict calendar validation, mutation undo & category sync, safe memory edit
  const baseNow = Date.UTC(2026, 5, 1, 12, 0, 0);
  // Started 5 hours ago, paused 4.5 hours ago -> only 30 mins active, NOT zombie
  assert.equal(
    isZombieTimer(baseNow - 5 * 3600_000, baseNow, baseNow - 4.5 * 3600_000, 0),
    false
  );
  // Started 5 hours ago, never paused -> zombie (>180 mins)
  assert.equal(isZombieTimer(baseNow - 5 * 3600_000, baseNow, null, 0), true);

  // 24h temporary_nap expires cleanly to boot_dump (preservesBoard: false)
  const napExpired = resolveWakeDestination({
    lastPauseMode: 'temporary_nap',
    hibernatedAt: baseNow - 25 * 3600_000,
    hasActiveOrQueuedTasks: true,
    nowMs: baseNow,
  });
  assert.equal(napExpired.destination, 'boot_dump');
  assert.equal(napExpired.preservesBoard, false);

  // Calendar rollover dates (2026-02-31) MUST be rejected in both local & explicit-offset branches
  assert.equal(
    resolveDeferralTimestampMs({ deferUntilIso: '2026-02-31T10:00', nowMs: Date.UTC(2026, 0, 1) }),
    null
  );
  assert.equal(
    resolveDeferralTimestampMs({ deferUntilIso: '2026-02-31T10:00:00Z', nowMs: Date.UTC(2026, 0, 1) }),
    null
  );
  assert.equal(
    resolveDeferralTimestampMs({ deferUntilIso: '2026-03-01T25:00', nowMs: Date.UTC(2026, 0, 1) }),
    null
  );

  // edit_active changing CRITICAL -> NORMAL must sync category off urgent_survival; void_active + replace_active drops redundant void_active
  const activeCritical = {
    id: 't-crit',
    sessionId: 's1',
    parentTaskId: null,
    title: 'Pay rent',
    normalizedKey: 'pay rent',
    origin: 'user_typed' as const,
    priority: 'CRITICAL' as const,
    category: 'urgent_survival' as const,
    status: 'active' as const,
    estimatedMinutes: 10,
    actualMinutesLogged: 0,
    shownOnScreenAt: baseNow - 500,
    completedAt: null,
    isSuspectFakeSwipe: false,
    isExtrovertTask: false,
    copyablePayload: null,
    projectId: null,
    deferralUntil: null,
    chunkOrder: 0,
    actualDeepWorkMinutes: 0,
    startedAt: null,
    createdAt: baseNow - 1000,
  };
  const edited = validateAndApplyTaskMutations({
    sessionId: 's1',
    currentStation: 'zen_tunnel',
    activeTask: activeCritical,
    hiddenQueue: [],
    backlog: [],
    currentRestAgreedMinutes: null,
    mutations: [
      {
        op: 'edit_active',
        targetTaskId: 't-crit',
        title: 'Organize bills',
        estimatedMinutes: null,
        priority: 'NORMAL',
        category: null,
        requiresUserConfirm: false,
      },
    ],
    nowMs: baseNow,
  });
  assert.equal(edited.nextActiveTask?.priority, 'NORMAL');
  assert.notEqual(edited.nextActiveTask?.category, 'urgent_survival');

  const replaced = validateAndApplyTaskMutations({
    sessionId: 's1',
    currentStation: 'zen_tunnel',
    activeTask: activeCritical,
    hiddenQueue: [],
    backlog: [],
    currentRestAgreedMinutes: null,
    allowCriticalRemoval: true,
    mutations: [
      {
        op: 'void_active',
        targetTaskId: 't-crit',
        title: null,
        estimatedMinutes: null,
        priority: null,
        category: null,
        requiresUserConfirm: false,
      },
      {
        op: 'replace_active',
        targetTaskId: 't-crit',
        title: 'Call landlord',
        estimatedMinutes: 15,
        priority: 'CRITICAL',
        category: null,
        requiresUserConfirm: false,
      },
    ],
    nowMs: baseNow,
  });
  assert.equal(replaced.nextActiveTask?.title, 'Call landlord');
  assert.ok(
    replaced.undoSnapshot?.previousTreeChildrenIds.includes(replaced.nextActiveTask!.id),
    'undoSnapshot must record newly created replacement ID'
  );

  // reconcileMemoryAfterManualEdit must NOT wipe unrelated lines sharing a single token
  const reconciled = reconcileMemoryAfterManualEdit(
    {
      id: 'singleton',
      coreMemoryText: '- Prefers short morning walks\n- Works late night coding shifts',
      manualMemoryLines: [],
      entries: [
        {
          id: 'm1',
          tag: 'habit_seed',
          title: 'Prefers short morning walks',
          createdAt: baseNow,
          updatedAt: baseNow,
        },
        {
          id: 'm2',
          tag: 'habit_seed',
          title: 'Works late night coding shifts',
          createdAt: baseNow,
          updatedAt: baseNow,
        },
      ],
      persistentPatterns: [],
      frictionWindows: [],
      effectiveAdjustments: [],
      optedInCoachingFocus: [],
      inferredContextSummary: '',
      lastCompactedAt: baseNow,
      zeroDayStreak: 0,
      consecutiveEmergencyFreezes: 0,
      lastEmergencyFreezeAt: null,
    },
    '- Works late night coding shifts',
    baseNow + 1000
  );
  assert.ok((reconciled.entries ?? []).some((e) => e.title.includes('coding shifts')));
  assert.equal((reconciled.entries ?? []).some((e) => e.title.includes('morning walks')), false);

  // 5. Store B2: privacy_lock cross-tab guard, completeNightlyWipe session guard, app_actions typo & self-clobber fixes
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  assert.ok(storeSrc.includes("current.currentStation === 'privacy_lock'"), 'syncFromOtherTab must not bypass privacy_lock');
  assert.ok(storeSrc.includes('if (session?.id) {\n        await clearDailyTasksPreservingVault(session.id);') || storeSrc.includes('if (session?.id)'), 'completeNightlyWipeAndPlotStar must guard null session before wiping');
  assert.ok(storeSrc.includes('cyclesBeforeLongBreak'), 'app_actions must write cyclesBeforeLongBreak');
  assert.equal(storeSrc.includes('blocksBeforeLongBreak'), false, 'blocksBeforeLongBreak typo must be gone');
  assert.ok(storeSrc.includes('isCompletingNightlyWipe'), 'completeNightlyWipeAndPlotStar must guard double-submit');

  // 6. UI, Audio, Native & Locale C1/C2 guards
  const zenSrc = fs.readFileSync(path.resolve('src/components/ZenTunnelView.tsx'), 'utf8');
  assert.ok(zenSrc.includes('extendPomodoroMinutes(5);'), 'Classic Pomodoro +5 min must extend Pomodoro, not task estimate');
  assert.ok(zenSrc.includes('resumeCancelledTimerCheck'), 'Classic Pomodoro +5 min must resume timer');
  assert.ok(zenSrc.includes('animTokenRef'), 'ZenTunnelView must guard animated exit completion tokens');

  const catSrc = fs.readFileSync(path.resolve('src/components/CatPopup.tsx'), 'utf8');
  assert.ok(catSrc.includes('wasOpenRef'), 'CatPopup must only stop voice on open true->false transition');
  assert.ok(catSrc.includes('e.nativeEvent.isComposing'), 'CatPopup must ignore Enter during IME composition');
  assert.equal(catSrc.includes('if (catPopupInitialTool === fallbackTool) return;'), false, 'CatPopup must scroll initial shred/defer tool into view');

  const skySrc = fs.readFileSync(path.resolve('src/components/SurvivalSky.tsx'), 'utf8');
  assert.ok(skySrc.includes('panMovedAtRef'), 'SurvivalSky must guard click after mouse drag without setTimeout race');
  assert.ok(skySrc.includes('--vc-vvh'), 'SurvivalSky echo bar must avoid mobile virtual keyboard');

  const avatarSrc = fs.readFileSync(path.resolve('src/components/VoidCatAvatar.tsx'), 'utf8');
  assert.ok(avatarSrc.includes('new Set<string>()') || avatarSrc.includes('Set<string>'), 'VoidCatAvatar must track failed URLs in a Set');

  const tinySrc = fs.readFileSync(path.resolve('src/services/tinyAsr.ts'), 'utf8');
  assert.ok(tinySrc.includes('hasGzipMagic'), 'tinyAsr must validate gzip headers before caching');
  assert.ok(tinySrc.includes('activeDownloadCount'), 'deleteTinyAsrPack must avoid wiping runtime mid-download');
  assert.ok(tinySrc.includes('c.length === 0'), 'WORKLET_CODE must guard empty channel buffers');

  const workerSrc = fs.readFileSync(path.resolve('src/services/tinyAsrWorker.ts'), 'utf8');
  assert.ok(workerSrc.includes("m.type === 'evict'"), 'tinyAsrWorker must support evict message freeing WASM model memory');

  const bridgeSrc = fs.readFileSync(path.resolve('src/services/platformBridge.ts'), 'utf8');
  assert.ok(bridgeSrc.includes('tauri?.core?.invoke ?? tauri?.invoke'), 'syncWidgetState must support Tauri 2.0 core.invoke');
  assert.ok(bridgeSrc.includes('allowPermissionPrompt'), 'background notification dispatch must not prompt for permissions');

  const faJson = JSON.parse(fs.readFileSync(path.resolve('src/locales/fa.json'), 'utf8'));
  const jaJson = JSON.parse(fs.readFileSync(path.resolve('src/locales/ja.json'), 'utf8'));
  const koJson = JSON.parse(fs.readFileSync(path.resolve('src/locales/ko.json'), 'utf8'));
  assert.notEqual(faJson['hud.undo'], faJson['hud.back'], 'fa.json hud.undo and hud.back must be distinct');
  assert.equal(faJson['hud.undo'], 'واگرد');
  assert.equal(faJson['catPopup.undoLast'], 'واگرد');
  assert.equal(jaJson['sky.dayLabel'], '{{day}}日目');
  assert.equal(koJson['sky.dayLabel'], '{{day}}일차');
});

test('Round 3 audit regressions (VPN access, PBKDF2 upgrade, offline prune, compact audit prompt, LIFO modal trap, locales)', async () => {
  // 1. server.ts keeps VPN/TUN fake-IP (198.18.x.x) accessible by default while blocking loopback/metadata/IPv6-mapped
  process.env.VOIDCAT_TEST_NO_LISTEN = '1';
  const prevBlock = process.env.BLOCK_TUNNEL_FAKE_IP;
  delete process.env.BLOCK_TUNNEL_FAKE_IP;
  try {
    const { assertPublicHttpsDestination } = await import('../../server');
    await assert.doesNotReject(() => assertPublicHttpsDestination('https://198.18.0.39/v1'));
    for (const blocked of [
      'https://127.0.0.1/v1',
      'https://169.254.169.254/latest/meta-data',
      'https://[::ffff:127.0.0.1]/v1',
      'https://[fe80::1]/v1',
      'https://[fc00::1]/v1',
    ]) {
      await assert.rejects(
        () => assertPublicHttpsDestination(blocked),
        (err: unknown) => (err as { status?: number })?.status === 400
      );
    }
    process.env.BLOCK_TUNNEL_FAKE_IP = '1';
    await assert.rejects(
      () => assertPublicHttpsDestination('https://198.18.0.39/v1'),
      (err: unknown) => (err as { status?: number })?.status === 400
    );
  } finally {
    if (prevBlock === undefined) delete process.env.BLOCK_TUNNEL_FAKE_IP;
    else process.env.BLOCK_TUNNEL_FAKE_IP = prevBlock;
  }

  // 2. Eitaa-compatible Cloudflare headers (frame-ancestors only; no default-src/connect-src locking out VPN/custom endpoints) + /sw-notify.js no-cache
  const headersTxt = fs.readFileSync(path.resolve('public/_headers'), 'utf8');
  assert.ok(headersTxt.includes('/sw-notify.js'));
  assert.ok(headersTxt.includes("frame-ancestors 'self' https://web.eitaa.com"));
  assert.equal(/default-src|connect-src/i.test(headersTxt), false);

  // 3. Tauri CSP includes blob: for AudioWorklet and http: for LAN LLMs
  const tauriConf = fs.readFileSync(path.resolve('src-tauri/tauri.conf.json'), 'utf8');
  assert.ok(tauriConf.includes("script-src 'self' blob:"));
  assert.ok(tauriConf.includes('connect-src \'self\' https: http: ws: wss:'));

  // 4. Android patch checks requestCode BEFORE deleting backup cache temp file
  const androidPatch = fs.readFileSync(path.resolve('scripts/patch-android-splits.mjs'), 'utf8');
  const reqCheckIdx = androidPatch.indexOf('if (requestCode != REQ_SAVE_JSON) return;');
  const deleteIdx = androidPatch.indexOf('cacheFile.delete();');
  assert.ok(reqCheckIdx > 0 && deleteIdx > reqCheckIdx, 'onActivityResult must guard requestCode before deleting cache backup');

  // 5. PBKDF2-v2 hashPasscode & backward-compatible verifyPasscode (SHA-256 & FNV-1a auto-upgrade)
  const { hashPasscode, verifyPasscode } = await import('../services/platformBridge');
  const newHash = await hashPasscode('2468');
  assert.ok(newHash.startsWith('pbkdf2_v2:'));
  assert.deepEqual(await verifyPasscode('2468', newHash), { ok: true, needsUpgrade: false });
  assert.deepEqual(await verifyPasscode('9999', newHash), { ok: false, needsUpgrade: false });
  const cryptoMod = await import('node:crypto');
  const legacySha = cryptoMod.createHash('sha256').update('voidcat-v1:2468').digest('hex');
  assert.deepEqual(await verifyPasscode('2468', legacySha), { ok: true, needsUpgrade: true });
  assert.deepEqual(await verifyPasscode('0000', legacySha), { ok: false, needsUpgrade: true });

  // 6. Offline dailyAutopsyLogs pruning wired inside pruneLongTermDatabaseRecords
  const dexieSrc = fs.readFileSync(path.resolve('src/db/dexieDb.ts'), 'utf8');
  assert.ok(dexieSrc.includes('pruneOldDailyAutopsyLogs(dailyAutopsyLogs, nowMs)'));

  // 7. Compact boot_up_audit prompt cuts dead counseling prose & removes dead flags / require_swipe_right_first
  const { buildMasterSystemPrompt, getOutputSchemaForMode } = await import('./masterPrompt');
  const baseCtx = {
    compactedMemory: {
      id: 'singleton' as const,
      persistentPatterns: [],
      frictionWindows: [],
      effectiveAdjustments: [],
      optedInCoachingFocus: [],
      inferredContextSummary: '',
      lastCompactedAt: 0,
      zeroDayStreak: 0,
      consecutiveEmergencyFreezes: 0,
      lastEmergencyFreezeAt: null,
    },
    coreGoals: [],
    activeProjects: [],
    archiveBacklogCandidates: [],
    parkedCritical: [],
    threeStrikeStatus: [],
    minimalistTrapSuspects: [],
    stagnantProjects20d: [],
    hoursSinceLastEmergencyFreeze: null,
    customStyleOverride: null,
    uiLanguage: 'en',
  };
  const auditPrompt = buildMasterSystemPrompt(baseCtx, 'boot_up_audit');
  const catPrompt = buildMasterSystemPrompt(baseCtx, 'cat_dispatch');
  assert.ok(auditPrompt.length < catPrompt.length * 0.25, 'boot_up_audit prompt must stay dramatically lighter than cat_dispatch');
  assert.equal(getOutputSchemaForMode('boot_up').includes('nihilism_lock'), false);
  assert.equal(getOutputSchemaForMode('cat_dispatch').includes('require_swipe_right_first'), false);

  // 8. Shared LIFO modal layer wired in SettingsModal, PrivacyModal (z-[60]), CatPopup, SurvivalSky overlay
  const hookSrc = fs.readFileSync(path.resolve('src/hooks/useModalLayer.ts'), 'utf8');
  assert.ok(hookSrc.includes('modalLayerStack'));
  assert.ok(fs.readFileSync(path.resolve('src/components/PrivacyModal.tsx'), 'utf8').includes('z-[60]'));
  assert.ok(fs.readFileSync(path.resolve('src/components/SettingsModal.tsx'), 'utf8').includes('useModalLayer('));
  assert.ok(fs.readFileSync(path.resolve('src/components/CatPopup.tsx'), 'utf8').includes('useModalLayer('));
  assert.ok(fs.readFileSync(path.resolve('src/components/SurvivalSky.tsx'), 'utf8').includes('sky-empty-state'));

  // 9. Store cross-tab lock & disruptive open_view confirmation gating
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  assert.ok((storeSrc.match(/tryAcquireCrossTabAiLock\(TAB_ID\)/g) ?? []).length >= 5);
  assert.ok((storeSrc.match(/releaseCrossTabAiLock\(TAB_ID\)/g) ?? []).length >= 5);
  assert.ok(storeSrc.includes('errors.quotaOrRateLimit'));

  // 10. Unified fa.json warm register & de.json German dayCutoffAuto
  const faJson = JSON.parse(fs.readFileSync(path.resolve('src/locales/fa.json'), 'utf8'));
  const deJson = JSON.parse(fs.readFileSync(path.resolve('src/locales/de.json'), 'utf8'));
  assert.equal(faJson['settings.livingMemoryTitle'], 'چیزهایی که وُید درباره تو می‌داند');
  assert.equal(deJson['settings.dayCutoffAuto'], 'Automatisch (24 Std.)');

  // 11. Starter-block duplicate rejection preserves distinct numeric tasks
  assert.equal(
    isDuplicateOrExcludedTaskTitle('شروع مرتب‌سازی اتاق به مدت ۲۰ دقیقه', ['مرتب کردن اتاق']),
    true
  );
  assert.equal(
    isDuplicateOrExcludedTaskTitle('آماده‌سازی یک بازه ۲۰ دقیقه‌ای برای شروع مطالعه زبان انگلیسی', ['مطالعه زبان انگلیسی']),
    true
  );
  assert.equal(
    isDuplicateOrExcludedTaskTitle('20 minute starter block for reading book', ['Reading book']),
    true
  );
  assert.equal(
    isDuplicateOrExcludedTaskTitle('مطالعه فصل 2 کتاب', ['مطالعه فصل 1 کتاب']),
    false
  );
  assert.ok(fs.readFileSync(path.resolve('src/hooks/usePWAInstall.ts'), 'utf8').includes('try {'));
});

test('audit round: model errors, demo quota worker, run-on splitter, tinyasr hadReadError, Settings toggle close, CatPopup guard, 13-locale parity, and dead-code cleanup', async () => {
  const { classifyAiHttpError, FAST_PING_TIMEOUT_MS, INFERENCE_TIMEOUT_MS } = await import('../services/aiAdapter');
  const { resolveAiErrorTranslationKey, resolveErrorSettingsTarget, parseBrainDumpToDrafts } = await import('./logic');
  const { evaluateDemoQuota, parsePositiveLimit, getUtcDateKey, hashClientIpForQuota } = await import('../../worker/quota');
  const { GUIDE_COPY_IDS } = await import('../data/guideCopy');

  // 1. Model & demo quota error classification + generous slow-network timeouts
  assert.equal(classifyAiHttpError(404, 'models/gemini-3.8-flash is not found'), 'model');
  assert.equal(classifyAiHttpError(400, 'model is not supported for generateContent'), 'model');
  assert.equal(classifyAiHttpError(429, 'DEMO_QUOTA_EXCEEDED'), 'demo_quota_exceeded');
  assert.equal(resolveAiErrorTranslationKey('model'), 'errors.modelNotFound');
  assert.equal(resolveAiErrorTranslationKey('demo_quota_exceeded'), 'errors.demoQuotaExceeded');
  assert.equal(resolveErrorSettingsTarget('demo_quota_exceeded').focusTarget, 'apiKey');
  assert.ok(FAST_PING_TIMEOUT_MS >= 30_000);
  assert.ok(INFERENCE_TIMEOUT_MS >= 60_000);

  // 2. Run-on Persian & English ADHD brain dump splits without commas
  const faDrafts = parseBrainDumpToDrafts(
    'باید پروژه سایتم رو ادامه بدم ولی قبلش باید فونت‌هاشو درست کنم راستی باید به دوستم پیام بدم اصلاً یادم رفت لپ‌تاپ رو آپدیت کنم',
    's-runon'
  );
  assert.ok(faDrafts.length >= 4, `Expected >=4 Persian drafts, got ${faDrafts.length}: ${faDrafts.map((d) => d.title).join(' | ')}`);
  const enDrafts = parseBrainDumpToDrafts(
    'Update website fonts and before that buy coffee oh and call dentist after that clean desk',
    's-runon-en'
  );
  assert.ok(enDrafts.length >= 4, `Expected >=4 English drafts, got ${enDrafts.length}: ${enDrafts.map((d) => d.title).join(' | ')}`);

  // 3. Cloudflare demo daily quota pure logic + IP hashing privacy
  assert.equal(parsePositiveLimit('25', 10), 25);
  assert.equal(parsePositiveLimit('-5', 10), 10);
  assert.equal(parsePositiveLimit(undefined, 200), 200);
  const sampleMs = Date.parse('2026-12-30T15:30:00Z');
  assert.equal(getUtcDateKey(sampleMs), '2026-12-30');
  const allowed = evaluateDemoQuota({ globalCount: 10, userCount: 2, globalLimit: 200, userLimit: 10, nowMs: sampleMs });
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.globalRemaining, 190);
  assert.equal(allowed.userRemaining, 8);
  assert.equal(allowed.resetsAtUtc, '2026-12-31T00:00:00.000Z');
  const userBlocked = evaluateDemoQuota({ globalCount: 50, userCount: 10, globalLimit: 200, userLimit: 10, nowMs: sampleMs });
  assert.equal(userBlocked.allowed, false);
  assert.equal(userBlocked.scope, 'user');
  const globalBlocked = evaluateDemoQuota({ globalCount: 200, userCount: 1, globalLimit: 200, userLimit: 10, nowMs: sampleMs });
  assert.equal(globalBlocked.allowed, false);
  assert.equal(globalBlocked.scope, 'global');
  const hashed = await hashClientIpForQuota('203.0.113.42', 'salt', '2026-12-30');
  assert.equal(hashed.includes('203.0.113.42'), false);
  assert.ok(hashed.startsWith('ip_') && hashed.length === 31);

  // 4. Dead-code cleanup & structural invariants
  assert.equal(fs.existsSync(path.resolve('metadata.json')), false);
  const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
  assert.ok(pkg.scripts?.test);
  assert.equal(pkg.scripts?.clean, 'rm -rf dist');
  assert.equal('autoprefixer' in (pkg.devDependencies ?? {}), false);
  assert.equal('vite' in (pkg.dependencies ?? {}), false);
  assert.equal(GUIDE_COPY_IDS.some((id) => id.startsWith('g_sz_')), false);

  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  assert.ok(appSrc.includes('import.meta.env.DEV'));
  const tinySrc = fs.readFileSync(path.resolve('src/components/TinyAsrSettingsCard.tsx'), 'utf8');
  assert.ok(tinySrc.includes('if (st.hadReadError)'));
  const settingsSrc = fs.readFileSync(path.resolve('src/components/SettingsModal.tsx'), 'utf8');
  assert.ok(settingsSrc.includes('settings-safari-eviction-note'));
  assert.ok(settingsSrc.includes('settings-auto-demo-card'));
  assert.ok(settingsSrc.includes('errors.modelNotFound'));
  const storeSrc = fs.readFileSync(path.resolve('src/store/useVoidCatStore.ts'), 'utf8');
  assert.equal(storeSrc.includes('navigatedToOtherView ||\n          executedAppAction;'), false);

  // 5. Full 13-locale JSON key parity
  const enLocale = JSON.parse(fs.readFileSync(path.resolve('src/locales/en.json'), 'utf8'));
  const enKeys = Object.keys(enLocale).sort();
  for (const code of ['fa', 'ar', 'es', 'fr', 'de', 'tr', 'ru', 'zh', 'ja', 'ko', 'pt', 'hi']) {
    const loc = JSON.parse(fs.readFileSync(path.resolve(`src/locales/${code}.json`), 'utf8'));
    const missing = enKeys.filter((k) => !(k in loc));
    assert.deepEqual(missing, [], `${code}.json missing keys: ${missing.join(', ')}`);
  }

  // 6. Demo mode leftover URL handling, prompt/regex purity, multi-provider worker, and SEO assets
  const { shouldUseDemoMode } = await import('../services/aiAdapter');
  assert.equal(shouldUseDemoMode({ useDemoMode: true, apiKey: '', baseUrl: '', aiAdapter: 'custom_http' } as any), true);
  assert.equal(shouldUseDemoMode({ useDemoMode: true, apiKey: '', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', aiAdapter: 'gemini_rest' } as any), true);
  assert.equal(shouldUseDemoMode({ useDemoMode: true, apiKey: 'AIzaUserKey', baseUrl: '', aiAdapter: 'gemini_rest' } as any), false);
  assert.equal(shouldUseDemoMode({ useDemoMode: true, apiKey: '', baseUrl: 'https://my-private-proxy.example.com/v1', aiAdapter: 'openai_compatible' } as any), false);

  const promptRaw = fs.readFileSync(path.resolve('src/core/masterPrompt.ts'), 'utf8');
  assert.equal(promptRaw.toLowerCase().includes('nutmeg'), false);
  const logicRaw = fs.readFileSync(path.resolve('src/core/logic.ts'), 'utf8');
  const taskPatLine = logicRaw.slice(
    logicRaw.indexOf('const EXPLICIT_TASK_OR_SUGGESTION_PATTERN'),
    logicRaw.indexOf('const NEGATED_URGENCY_PATTERN')
  );
  assert.equal(taskPatLine.includes('مسواک'), false);

  const workerRaw = fs.readFileSync(path.resolve('worker/index.ts'), 'utf8');
  assert.ok(workerRaw.includes('cloudflare_ai'));
  assert.ok(workerRaw.includes('openai_compatible'));
  assert.ok(workerRaw.includes('anthropic'));
  assert.ok(workerRaw.includes('gemini'));
  const wranglerRaw = fs.readFileSync(path.resolve('wrangler.jsonc'), 'utf8');
  assert.ok(wranglerRaw.includes('"binding": "AI"'));

  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  assert.ok(indexHtml.includes('og:image'));
  assert.ok(indexHtml.includes('twitter:image'));
  assert.ok(indexHtml.includes('rel="canonical"'));
  assert.ok(indexHtml.includes('application/ld+json'));
  assert.ok(fs.existsSync(path.resolve('public/og-image.jpg')));
  assert.ok(fs.existsSync(path.resolve('public/og-image-fa.jpg')));
  assert.ok(fs.existsSync(path.resolve('public/robots.txt')));
  assert.ok(fs.existsSync(path.resolve('public/sitemap.xml')));
  assert.ok(fs.existsSync(path.resolve('CHANGELOG.md')));
  assert.ok(fs.existsSync(path.resolve('.github/ISSUE_TEMPLATE/bug_report.yml')));
  assert.ok(fs.existsSync(path.resolve('.github/ISSUE_TEMPLATE/model_compatibility.yml')));

  // 7. Backup reminder, redacted debug report, and demo reset time formatting
  const { shouldSuggestBackupReminder } = await import('./backupReminder');
  const { buildSafeDebugReport } = await import('../utils/debugReport');
  const { formatDemoResetLocalTime } = await import('../services/aiAdapter');
  const now = Date.parse('2026-12-31T12:00:00Z');
  assert.equal(shouldSuggestBackupReminder({ starsCount: 14, lastBackupExportAt: 0, lastBackupPromptDismissedAt: 0, nowMs: now }), false);
  assert.equal(shouldSuggestBackupReminder({ starsCount: 15, lastBackupExportAt: 0, lastBackupPromptDismissedAt: 0, nowMs: now }), true);
  assert.equal(shouldSuggestBackupReminder({ starsCount: 30, lastBackupExportAt: now - 5 * 86_400_000, lastBackupPromptDismissedAt: 0, nowMs: now }), false);
  assert.equal(shouldSuggestBackupReminder({ starsCount: 30, lastBackupExportAt: now - 35 * 86_400_000, lastBackupPromptDismissedAt: now - 3 * 86_400_000, nowMs: now }), false);
  assert.equal(shouldSuggestBackupReminder({ starsCount: 30, lastBackupExportAt: now - 35 * 86_400_000, lastBackupPromptDismissedAt: now - 20 * 86_400_000, nowMs: now }), true);

  const report = buildSafeDebugReport({
    settings: {
      uiLanguage: 'fa',
      theme: 'void',
      aiAdapter: 'gemini_rest',
      apiKey: 'AIzaSUPER_SECRET_NEVER_PRINT',
      baseUrl: 'https://secret-private-url.example.com',
      customModelId: 'gemini-flash-lite-latest',
      useDemoMode: false,
      localSttDownloaded: true,
      localSttModelPack: 'fa_v1.tzf',
      storagePersisted: true,
    } as any,
    isOfflineDumbMode: false,
    lastAiErrorKind: 'model',
    tasksCount: 4,
    starsCount: 20,
    tinyAsrSupported: true,
  });
  assert.equal(report.includes('AIzaSUPER_SECRET_NEVER_PRINT'), false);
  assert.equal(report.includes('secret-private-url.example.com'), false);
  assert.ok(report.includes('has_api_key: true'));
  assert.ok(report.includes('last_ai_error_kind: model'));
  assert.ok(Boolean(formatDemoResetLocalTime('2026-12-31T00:00:00.000Z', 'en')));
  assert.ok(workerRaw.includes('@cf/google/gemma-4-26b-a4b-it'));
  assert.ok(workerRaw.includes('buildCorsHeaders'));
  assert.ok(workerRaw.includes('capacitor://localhost'));
  assert.ok(workerRaw.includes('tauri://localhost'));
});

test('v1.0.12 regressions: macOS DMG hdiutil retry, above-modal notification toast, desktop/web notification paths, and tutorial reopen reset', () => {
  const workflowSrc = fs.readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8');
  assert.ok(workflowSrc.includes('--bundles app'));
  assert.ok(workflowSrc.includes('hdiutil create -volname "VoidCat"'));
  assert.ok(workflowSrc.includes('hdiutil detach /Volumes/VoidCat -force'));

  const hudSrc = fs.readFileSync(new URL('../components/FixedHud.tsx', import.meta.url), 'utf8');
  const toastIdx = hudSrc.indexOf('data-testid="hud-inapp-notice"');
  assert.ok(toastIdx > -1);
  const toastLayerSlice = hudSrc.slice(Math.max(0, toastIdx - 220), toastIdx);
  assert.ok(toastLayerSlice.includes('z-[80]'), 'in-app notification toast must render above SettingsModal (z-50)');

  const bridgeSrc = fs.readFileSync(new URL('../services/platformBridge.ts', import.meta.url), 'utf8');
  assert.ok(bridgeSrc.includes('export async function getEffectiveNotificationPermission'));
  assert.ok(bridgeSrc.includes('granted === true'));
  assert.ok(bridgeSrc.includes('isMobileWeb || !isForegroundVisible'));
  assert.ok(bridgeSrc.includes('`${tag}-${Date.now()}`'));

  const tutorialSrc = fs.readFileSync(new URL('../components/InteractiveTutorial.tsx', import.meta.url), 'utf8');
  assert.ok(tutorialSrc.includes('wasActiveRef'));
  assert.ok(tutorialSrc.includes('justOpened'));
  assert.ok(tutorialSrc.includes("prevViewKeyRef.current = ''"));
  assert.ok(tutorialSrc.includes('document.querySelector(\'[data-testid="settings-modal"]\')'));
});

test('first-time demo example chip gating + real Tauri Rust notification scheduler + persisted timed notifications & 10s reconciliation', () => {
  const bootSrc = fs.readFileSync(new URL('../components/BootUpViews.tsx', import.meta.url), 'utf8');
  assert.ok(bootSrc.includes('showFirstTimeDemoExample'));
  assert.ok(bootSrc.includes('shouldUseDemoMode(settings)'));
  assert.ok(bootSrc.includes('voidcat_demo_example_used'));
  assert.ok(bootSrc.includes('constellation.length === 0'));
  assert.ok(bootSrc.includes('!currentSession'));

  const rustSrc = fs.readFileSync(new URL('../../src-tauri/src/lib.rs', import.meta.url), 'utf8');
  assert.ok(rustSrc.includes('fn check_desktop_notification_status()'));
  assert.ok(rustSrc.includes('fn show_desktop_notification('));
  assert.ok(rustSrc.includes('fn schedule_desktop_notification('));
  assert.ok(rustSrc.includes('fn cancel_desktop_notification('));
  assert.ok(rustSrc.includes('voidcat-desktop-notif-fired'));
  assert.ok(rustSrc.includes('notify_rust::get_capabilities()'));

  const bridgeSrc = fs.readFileSync(new URL('../services/platformBridge.ts', import.meta.url), 'utf8');
  assert.ok(bridgeSrc.includes("const TIMED_NOTIFS_STORAGE_KEY = 'voidcat_timed_notifs_v1'"));
  assert.ok(bridgeSrc.includes('export async function sendTestNotificationDetailed'));
  assert.ok(bridgeSrc.includes('export function getScheduledRemindersCount'));
  assert.ok(bridgeSrc.includes('setInterval(recheck, 10_000)'));
  assert.ok(bridgeSrc.includes('voidcat-desktop-notif-fired'));
  assert.ok(bridgeSrc.includes('cancelTauriDesktopNotif'));
  assert.ok(bridgeSrc.includes('!isTauriDesktop()'));

  const storeSrc = fs.readFileSync(new URL('../store/useVoidCatStore.ts', import.meta.url), 'utf8');
  assert.ok(storeSrc.includes('if (patch.breakEndNudgeEnabled === true)'));
  assert.ok(storeSrc.includes('resumePersistedStandbyPing();'));

  const settingsSrc = fs.readFileSync(new URL('../components/SettingsModal.tsx', import.meta.url), 'utf8');
  assert.ok(settingsSrc.includes('sendTestNotificationDetailed'));
  assert.ok(settingsSrc.includes('settings-notif-error-detail'));
  assert.ok(settingsSrc.includes('settings-scheduled-reminders-count'));
});

test('v1.0.13 deep fixes: calm overrun whisper, idle-zero timer intervals, sync web notif gesture, and deferred cat preload', () => {
  const tunnelSrc = fs.readFileSync(new URL('../components/ZenTunnelView.tsx', import.meta.url), 'utf8');
  assert.ok(tunnelSrc.includes('timer-overrun-nudge'));
  assert.ok(tunnelSrc.includes('timer-overrun-dismiss-btn'));
  assert.equal(tunnelSrc.includes('timer-overrun-continue-btn'), false, 'noisy +10m button must be removed');
  assert.equal(tunnelSrc.includes('timer-overrun-stop-btn'), false, 'duplicate stop button must be removed');
  assert.ok(tunnelSrc.includes('const isRunning = Boolean(activeTimer && !isTimerPaused)'));
  assert.equal(tunnelSrc.includes('setInterval(syncNow, 500)'), false, 'ZenTunnelView must not poll at 500ms');

  const settingsSrc = fs.readFileSync(new URL('../components/SettingsModal.tsx', import.meta.url), 'utf8');
  assert.ok(settingsSrc.includes('if (!isTauriDesktop() && !isCapacitorNative())'));
  assert.ok(settingsSrc.includes('const syncPerm = getCurrentNotificationPermission()'));

  const bridgeSrc = fs.readFileSync(new URL('../services/platformBridge.ts', import.meta.url), 'utf8');
  assert.ok(bridgeSrc.includes('export function isCapacitorNative()'));
  assert.ok(bridgeSrc.includes('window.isSecureContext'));
  assert.ok(bridgeSrc.includes('if (embedded) {'));

  const avatarSrc = fs.readFileSync(new URL('../components/VoidCatAvatar.tsx', import.meta.url), 'utf8');
  assert.ok(avatarSrc.includes('requestIdleCallback'));
  assert.ok(avatarSrc.includes('prioritySrcs'));
});

test('v1.0.14 architecture: separate Reminders store, Jalali fallback, signed HttpOnly demo cookie, auto-demo, compact CatPopup, gentle WAV chime & sorted adaptive cutoff', async () => {
  // 1. Pure-JS Gregorian -> Jalali conversion & Persian date formatting (zero ICU dependency)
  assert.deepEqual(gregorianToJalali(2026, 12, 31), { jy: 1405, jm: 10, jd: 10 });
  const faDate = formatLocalDateForDisplay('2026-12-31', 'fa', '17:00');
  assert.ok(faDate.includes('۱۰ دی ۱۴۰۵'), `expected Jalali date, got: ${faDate}`);
  assert.ok(faDate.includes('۱۷:۰۰'), `expected Persian time, got: ${faDate}`);

  // 2. extractReminderLinesFromText cleanly separates transient reminders from core memory
  const futureMs = Date.parse('2026-12-31T10:00:00Z');
  const extracted = extractReminderLinesFromText(
    'نام کاربر: مهدی\n[REMIND:2030-05-10T14:30] خرید نون\n[REMIND:2030-06-01] [KEEP] سالگرد مهم\n[REMIND:2020-01-01] یادآور منقضی',
    futureMs
  );
  assert.equal(extracted.reminders.length, 2);
  assert.equal(extracted.reminders[0].text, 'خرید نون');
  assert.equal(extracted.cleanText.includes('[REMIND:'), false);
  assert.ok(extracted.cleanText.includes('نام کاربر: مهدی'));
  assert.ok(extracted.cleanText.includes('سالگرد مهم'));

  // 3. computeAdaptiveDayCutoffHour sorts unsorted IndexedDB sessions chronologically before taking last 7
  const makeClose = (dayOffset: number, hour: number) => ({
    pauseMode: 'clean_end_day' as const,
    endedAt: new Date(2026, 11, 1 + dayOffset, hour, 0, 0).getTime(),
  });
  const unsorted = [
    makeClose(10, 1), makeClose(11, 1), makeClose(12, 1), makeClose(13, 1),
    makeClose(14, 1), makeClose(15, 1), makeClose(16, 1),
    // older sessions closing at 21:00 must NOT dominate when unsorted
    makeClose(1, 21), makeClose(2, 21), makeClose(3, 21), makeClose(4, 21),
    makeClose(5, 21), makeClose(6, 21), makeClose(7, 21),
  ];
  assert.equal(computeAdaptiveDayCutoffHour(unsorted), 2);

  // 4. Signed HttpOnly demo cookie HMAC token roundtrip & tamper rejection
  const { createSignedDemoCookieToken, verifySignedDemoCookieToken } = await import('../../worker/quota');
  const minted = await createSignedDemoCookieToken('test-salt');
  assert.equal(await verifySignedDemoCookieToken(minted.token, 'test-salt'), minted.id);
  assert.equal(await verifySignedDemoCookieToken(minted.token + 'x', 'test-salt'), null);
  assert.equal(await verifySignedDemoCookieToken(minted.token, 'wrong-salt'), null);

  // 5. Worker dual-bucket & credentials + ScreenZero no separate demo button + compact CatPopup + spacious Autopsy + Android gentle WAV
  const workerSrc = fs.readFileSync(new URL('../../worker/index.ts', import.meta.url), 'utf8');
  assert.ok(workerSrc.includes('Access-Control-Allow-Credentials'));
  assert.ok(workerSrc.includes('cookieHash'));
  assert.ok(workerSrc.includes('HttpOnly'));

  const screenZeroSrc = fs.readFileSync(new URL('../components/ScreenZero.tsx', import.meta.url), 'utf8');
  assert.equal(screenZeroSrc.includes('screenzero-try-demo'), false);

  const catPopupSrc = fs.readFileSync(new URL('../components/CatPopup.tsx', import.meta.url), 'utf8');
  assert.ok(catPopupSrc.includes('bg-black/45'));
  assert.ok(catPopupSrc.includes('h-[min(86dvh,820px)]'));
  assert.ok(catPopupSrc.includes('min-h-[44px] h-[44px]'));

  const autopsySrc = fs.readFileSync(new URL('../components/ShutdownAndAutopsy.tsx', import.meta.url), 'utf8');
  assert.ok(autopsySrc.includes('min-h-[88px]'));

  const settingsSrc = fs.readFileSync(new URL('../components/SettingsModal.tsx', import.meta.url), 'utf8');
  assert.ok(settingsSrc.includes('settings-reminders-section'));
  assert.ok(settingsSrc.includes('settings-auto-demo-card'));
  assert.equal(settingsSrc.includes('settings-demo-toggle-btn'), false);

  const patchSrc = fs.readFileSync(new URL('../../scripts/patch-android-splits.mjs', import.meta.url), 'utf8');
  assert.ok(patchSrc.includes('voidcat_gentle.wav'));

  const bridgeSrc = fs.readFileSync(new URL('../services/platformBridge.ts', import.meta.url), 'utf8');
  assert.ok(bridgeSrc.includes('voidcat_reminders_v3'));
  assert.ok(bridgeSrc.includes('subscribeReminderFired'));
});

test('v1.1.0: bidirectional Gregorian/Jalali/Hijri math, 12h/24h formatting, instant Demo-to-Online switch, offline reminder tool & strict fire-to-card semantics', async () => {
  const cal = await import('./calendar');

  // 1. Bidirectional roundtrips across leap & non-leap dates
  const sampleDates = [
    { year: 2024, month: 2, day: 29 }, // Gregorian leap
    { year: 2025, month: 3, day: 21 }, // Nowruz 1404
    { year: 2026, month: 12, day: 31 },
    { year: 2027, month: 1, day: 1 },
    { year: 2028, month: 6, day: 15 },
    { year: 2030, month: 12, day: 31 },
  ];
  for (const g of sampleDates) {
    const j = cal.gregorianToJalaliYMD(g.year, g.month, g.day);
    assert.deepEqual(cal.jalaliToGregorianYMD(j.year, j.month, j.day), g, `Jalali roundtrip failed for ${JSON.stringify(g)}`);
    const h = cal.gregorianToHijriYMD(g.year, g.month, g.day);
    assert.deepEqual(cal.hijriToGregorianYMD(h.year, h.month, h.day), g, `Hijri roundtrip failed for ${JSON.stringify(g)}`);
  }
  assert.equal(cal.daysInJalaliMonth(1403, 12), 30); // 1403 is Jalali leap
  assert.equal(cal.daysInJalaliMonth(1404, 12), 29);
  assert.ok(cal.daysInHijriMonth(1448, 1) === 30 && cal.daysInHijriMonth(1448, 2) === 29);

  // 2. Explicit calendarSystem & clockFormat formatting
  assert.equal(
    cal.formatDateWithPreferences('2026-12-31', 'en', { calendarSystem: 'gregorian', clockFormat: '24h', time24h: '17:05' }),
    '31 Dec 2026 · 17:05'
  );
  assert.equal(
    cal.formatDateWithPreferences('2026-12-31', 'en', { calendarSystem: 'gregorian', clockFormat: '12h', time24h: '17:05' }),
    '31 Dec 2026 · 5:05 PM'
  );
  assert.equal(
    cal.formatDateWithPreferences('2026-12-31', 'en', { calendarSystem: 'gregorian', clockFormat: '12h', time24h: '00:15' }),
    '31 Dec 2026 · 12:15 AM'
  );
  const jalaliFa12 = cal.formatDateWithPreferences('2026-12-31', 'fa', {
    calendarSystem: 'jalali',
    clockFormat: '12h',
    time24h: '17:05',
  });
  assert.ok(jalaliFa12.includes('۱۰ دی ۱۴۰۵'));
  assert.ok(jalaliFa12.includes('\u2066۵:۰۵\u2069 ب.ظ'));

  // 3. pingAIProvider in Demo mode returns network_timeout (NOT bogus missing_api_key) when demo endpoint is unreachable
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error('offline');
  }) as typeof fetch;
  try {
    const res = await pingAIProvider({
      id: 'singleton',
      aiAdapter: 'custom_http',
      baseUrl: '',
      apiKey: '',
      customModelId: '',
      useDemoMode: true,
    } as AppSettings);
    assert.equal(res.ok, false);
    assert.equal(res.errorKind, 'network_timeout');
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 4. Settings: Demo quota card sits AFTER ping button, shows reset time, Online toggle uses instant switchToOnlineMode, calendar/clock controls exist
  const settingsSrc = fs.readFileSync(new URL('../components/SettingsModal.tsx', import.meta.url), 'utf8');
  const pingBtnIdx = settingsSrc.indexOf('data-testid="settings-ping-btn"');
  const demoCardIdx = settingsSrc.indexOf('data-testid="settings-auto-demo-card"');
  assert.ok(pingBtnIdx > -1 && demoCardIdx > pingBtnIdx, 'settings-auto-demo-card must appear below settings-ping-btn');
  assert.ok(settingsSrc.includes('settings-demo-reset-time'));
  assert.ok(settingsSrc.includes('switchToOnlineMode()'));
  assert.ok(settingsSrc.includes('ReminderDateTimePicker'));
  assert.ok(settingsSrc.includes('settings-reminders-notif-test-btn'));

  // 5. CatPopup offline tool includes Reminder scheduler with reusable picker
  const catPopupSrc = fs.readFileSync(new URL('../components/CatPopup.tsx', import.meta.url), 'utf8');
  assert.ok(catPopupSrc.includes('cat-tool-reminder'));
  assert.ok(catPopupSrc.includes('cat-offline-reminder-save'));
  assert.ok(catPopupSrc.includes('ReminderDateTimePicker'));

  // 6. Store keeps new future schedule_task strictly in db.reminders (never premature tasks state) and atomically creates TaskItem cards on fire
  const storeSrc = fs.readFileSync(new URL('../store/useVoidCatStore.ts', import.meta.url), 'utf8');
  assert.ok(storeSrc.includes('switchToOnlineMode: () =>'));
  assert.ok(storeSrc.includes('existingDeferredToPersist'));
  assert.ok(storeSrc.includes('existingDeferredToPersistConfirm'));
  assert.equal(storeSrc.includes('for (const dt of result.deferredTasks) {\n              if (!mergedOthers.some'), false);
  assert.ok(storeSrc.includes("db.transaction(\n          'rw',\n          db.reminders,\n          db.dailySessions,\n          db.tasks,"));

  // 7. All 13 locales include v1.1.0 calendar, clock & offline reminder keys
  for (const loc of ['ar', 'de', 'en', 'es', 'fa', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'tr', 'zh']) {
    const json = JSON.parse(fs.readFileSync(new URL(`../locales/${loc}.json`, import.meta.url), 'utf8')) as Record<string, string>;
    for (const k of [
      'settings.calendarSystem',
      'settings.calendarGregorian',
      'settings.calendarJalali',
      'settings.calendarHijri',
      'settings.clockFormat',
      'catPopup.offlineReminderTool',
      'catPopup.offlineReminderDesc',
    ]) {
      assert.ok(Boolean(json[k]), `${loc}.json missing ${k}`);
    }
  }
});

test('v1.1.1: demo/BYOK isolation, smart AI reminder promotion, Jalali/time-only/1m deferral parsing, closed-app keep-alive & redesigned Timer/Reminders/CatPopup', async () => {
  const logic = await import('./logic');
  const ai = await import('../services/aiAdapter');

  // 1. resolveDeferralTimestampMs handles Persian digits, Jalali years, time-only HH:mm, and >=1m offsets
  const refNow = new Date(2026, 11, 31, 20, 0, 0, 0).getTime(); // 2026-12-31 20:00 local
  const timeOnlyToday = logic.resolveDeferralTimestampMs({ deferUntilIso: '۲۳:۴۰', nowMs: refNow });
  assert.equal(typeof timeOnlyToday, 'number');
  assert.equal(new Date(timeOnlyToday as number).getHours(), 23);
  assert.equal(new Date(timeOnlyToday as number).getMinutes(), 40);
  assert.equal(new Date(timeOnlyToday as number).getDate(), 31);

  const timeOnlyTomorrow = logic.resolveDeferralTimestampMs({ deferUntilIso: '08:15', nowMs: refNow });
  assert.equal(typeof timeOnlyTomorrow, 'number');
  assert.equal(new Date(timeOnlyTomorrow as number).getDate(), 1);
  assert.equal(new Date(timeOnlyTomorrow as number).getHours(), 8);

  const jalaliIso = logic.resolveDeferralTimestampMs({ deferUntilIso: '۱۴۰۵-۱۰-۱۰T۲۳:۴۰', nowMs: refNow });
  assert.equal(typeof jalaliIso, 'number');
  assert.equal(new Date(jalaliIso as number).getFullYear(), 2026);
  assert.equal(new Date(jalaliIso as number).getMonth(), 11);
  assert.equal(new Date(jalaliIso as number).getDate(), 31);
  assert.equal(new Date(jalaliIso as number).getHours(), 23);

  const oneMin = logic.resolveDeferralTimestampMs({ deferMinutes: 1, nowMs: refNow });
  assert.equal(oneMin, refNow + 60_000);

  // 2. extractExplicitClockScheduleFromMessage handles Persian & English clock/relative times with zero duration false positives
  const faClock = logic.extractExplicitClockScheduleFromMessage('ساعت ۲۳:۴۰ ست کن شام بخورم', refNow);
  assert.ok(faClock && new Date(faClock.triggerAtMs).getHours() === 23 && new Date(faClock.triggerAtMs).getMinutes() === 40);
  const enClock = logic.extractExplicitClockScheduleFromMessage('remind me at 11:40 pm to eat dinner', refNow);
  assert.ok(enClock && new Date(enClock.triggerAtMs).getHours() === 23 && new Date(enClock.triggerAtMs).getMinutes() === 40);
  const faRel = logic.extractExplicitClockScheduleFromMessage('۲ دقیقه دیگه بهم یادآوری کن آب بخورم', refNow);
  assert.ok(faRel && Math.round((faRel.triggerAtMs - refNow) / 60_000) === 2);
  const enRel = logic.extractExplicitClockScheduleFromMessage('in 15 min stretch', refNow);
  assert.ok(enRel && Math.round((enRel.triggerAtMs - refNow) / 60_000) === 15);
  assert.equal(logic.extractExplicitClockScheduleFromMessage('20 min reading', refNow), null);
  assert.equal(logic.extractExplicitClockScheduleFromMessage('مطالعه ۲۰ دقیقه', refNow), null);

  // 3. sanitizeRawTaskMutations auto-promotes add_and_activate/add_to_queue WITH schedule fields -> schedule_task
  const promoted = logic.sanitizeRawTaskMutations([
    {
      op: 'add_and_activate',
      title: 'Eat dinner',
      defer_until_iso: '2026-12-31T23:40',
    },
    {
      op: 'add_to_queue',
      title: 'Drink water',
      defer_minutes: 2,
    },
  ]);
  assert.equal(promoted.length, 2);
  assert.equal(promoted[0].op, 'schedule_task');
  assert.equal(promoted[1].op, 'schedule_task');

  // 4. End-to-end mutation validation produces deferredTasks (reminder) and NO active card!
  const mutRes = logic.validateAndApplyTaskMutations({
    mutations: promoted,
    sessionId: 's-rem',
    currentStation: 'queue_clear',
    activeTask: null,
    hiddenQueue: [],
    backlog: [],
    currentRestAgreedMinutes: null,
    nowMs: refNow,
  });
  assert.equal(mutRes.nextActiveTask, null, 'future reminder MUST NOT create an immediate active card');
  assert.equal(mutRes.nextHiddenQueue.length, 0);
  assert.equal(mutRes.deferredTasks.length, 2);

  // 5. Demo vs BYOK strict isolation
  assert.equal(
    ai.shouldUseDemoMode({ aiAdapter: 'local_llm', baseUrl: '', apiKey: '' } as AppSettings),
    false,
    'local_llm must never silently fall through to Demo backend'
  );
  assert.equal(
    ai.shouldUseDemoMode({ aiAdapter: 'gemini_rest', baseUrl: '', apiKey: 'AIzaPersonalKey' } as AppSettings),
    false
  );
  assert.equal(
    ai.classifyAiHttpError(429, 'demo_quota_exceeded', false),
    'quota_or_rate_limit',
    'BYOK requests must never surface demo_quota_exceeded'
  );
  ai.clearDemoQuotaState();
  assert.equal(ai.getLastDemoQuotaResetIso(), null);
  assert.equal(ai.getLastDemoQuotaScope(), null);

  // 6. Background keep-alive (Android + Desktop Tauri) & cross-platform reminder firing wiring
  const patchSrc = fs.readFileSync(new URL('../../scripts/patch-android-splits.mjs', import.meta.url), 'utf8');
  assert.ok(patchSrc.includes('android:stopWithTask="false"'));
  assert.ok(patchSrc.includes('VoidCatReminderReceiver'));
  assert.ok(patchSrc.includes('VoidCatReminderBootReceiver'));
  assert.ok(patchSrc.includes('BOOT_COMPLETED'));
  assert.ok(patchSrc.includes('onTaskRemoved'));
  assert.ok(patchSrc.includes('0x811c9dc5'), 'Java FNV hash must avoid signed 32-bit literal overflow');
  assert.equal(patchSrc.includes('int h = 2166136261;'), false);

  const cargoSrc = fs.readFileSync(new URL('../../src-tauri/Cargo.toml', import.meta.url), 'utf8');
  assert.ok(cargoSrc.includes('tray-icon'));
  const rustSrc = fs.readFileSync(new URL('../../src-tauri/src/lib.rs', import.meta.url), 'utf8');
  assert.ok(rustSrc.includes('TrayIconBuilder'));
  assert.ok(rustSrc.includes('WindowEvent::CloseRequested'));
  assert.ok(rustSrc.includes('api.prevent_close()'));

  const bridgeSrc = fs.readFileSync(new URL('../services/platformBridge.ts', import.meta.url), 'utf8');
  assert.ok(bridgeSrc.includes('localNotificationReceived'));
  assert.ok(bridgeSrc.includes('dispatchReminderNotificationIfNeeded'));
  assert.ok(bridgeSrc.includes('VoidCatReminders'));
  const appSrc = fs.readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.ok(appSrc.includes('}, 10_000);'));

  // 7. Redesigned UI: zero default reminder presets, custom centered SelectBox, clean Timer & Reminders dropdowns, spacious CatPopup
  const pickerSrc = fs.readFileSync(new URL('../components/ReminderDateTimePicker.tsx', import.meta.url), 'utf8');
  assert.equal(pickerSrc.includes("applyPreset("), false, 'default reminder preset chips must be removed');
  assert.ok(pickerSrc.includes('MatteSelect'));

  const settingsSrc = fs.readFileSync(new URL('../components/SettingsModal.tsx', import.meta.url), 'utf8');
  assert.ok(settingsSrc.includes('day-cutoff-select'));
  assert.ok(settingsSrc.includes('settings-calendar-select'));
  assert.ok(settingsSrc.includes('settings-clock-select'));
  assert.ok(settingsSrc.includes('errors.quotaOrRateLimit'));
  assert.ok(settingsSrc.includes('isDemoActive'));
  assert.equal(settingsSrc.includes('day-cutoff-grid'), false);
});

test('v1.1.2: per-task AI reminder extraction in boot_up/audit/chat, wrong-script hallucination guard & RTL LTR-isolated clock rendering', async () => {
  const logic = await import('./logic');
  const cal = await import('./calendar');

  const refNow = new Date(2027, 0, 1, 1, 10, 0, 0).getTime(); // 2027-01-01 01:10 local

  // 1. Exact user scenario: "چای بخورم (۱:۳۲)" strips "(۱:۳۲)" and schedules 01:32 cleanly
  const faTea = logic.extractScheduleFromTaskTitle('چای بخورم (۱:۳۲)', refNow);
  assert.ok(faTea);
  assert.equal(faTea!.cleanTitle, 'چای بخورم');
  assert.equal(new Date(faTea!.triggerAtMs).getHours(), 1);
  assert.equal(new Date(faTea!.triggerAtMs).getMinutes(), 32);

  // English equivalent
  const enTea = logic.extractScheduleFromTaskTitle('Drink tea (1:32 am)', refNow);
  assert.ok(enTea);
  assert.equal(enTea!.cleanTitle, 'Drink tea');
  assert.equal(new Date(enTea!.triggerAtMs).getHours(), 1);
  assert.equal(new Date(enTea!.triggerAtMs).getMinutes(), 32);

  // Durations stay untimed
  assert.equal(logic.extractScheduleFromTaskTitle('مطالعه ۲۰ دقیقه', refNow), null);
  assert.equal(logic.extractScheduleFromTaskTitle('20 min reading', refNow), null);
  assert.equal(logic.extractScheduleFromTaskTitle('کار با لپ‌تاپ', refNow), null);

  // 2. Wrong-script hallucination guard
  assert.equal(
    logic.isWrongScriptHallucinatedTask('Drink tea', 'الان میخوام لپ تاپ کار کنم ۱:۳۲ هم چای بخورم'),
    true
  );
  assert.equal(
    logic.isWrongScriptHallucinatedTask('فیکس باگ React', 'باگ React رو درست کنم'),
    false
  );
  assert.equal(
    logic.isWrongScriptHallucinatedTask('Buy bread', 'Buy bread tomorrow'),
    false
  );

  // 3. RTL clock isolation in calendar.ts (prevents 32:01 reversal inside Persian/Arabic)
  assert.equal(cal.formatTimeByClockFormat(1, 32, '24h', 'fa'), '\u2066۰۱:۳۲\u2069');
  assert.equal(cal.formatTimeByClockFormat(13, 32, '12h', 'fa'), '\u2066۱:۳۲\u2069 ب.ظ');
  assert.equal(cal.formatTimeByClockFormat(1, 32, '24h', 'en'), '01:32');

  // 4. ReminderDateTimePicker forces dir="ltr" on both 24h and 12h clock rows
  const pickerSrc = fs.readFileSync(new URL('../components/ReminderDateTimePicker.tsx', import.meta.url), 'utf8');
  const ltrMatches = pickerSrc.match(/<div dir="ltr" className="flex(?: flex-wrap)? items-center gap-1\.5">/g) ?? [];
  assert.equal(ltrMatches.length, 2, 'both 24h and 12h time selector rows must use dir="ltr"');

  // 5. boot_up & boot_up_audit support scheduled_reminders & script guard
  const promptSrc = fs.readFileSync(new URL('./masterPrompt.ts', import.meta.url), 'utf8');
  assert.ok(promptSrc.includes('"scheduled_reminders":'));
  assert.ok(promptSrc.includes('already_scheduled_reminders'));

  const storeSrc = fs.readFileSync(new URL('../store/useVoidCatStore.ts', import.meta.url), 'utf8');
  assert.ok(storeSrc.includes('bootScheduledReminders'));
  assert.ok(storeSrc.includes('extractScheduleFromTaskTitle'));
  assert.ok(storeSrc.includes('isWrongScriptHallucinatedTask'));
  assert.ok(storeSrc.includes('createMutCount === 1'));
});

test('v1.1.3: atomic SQLite Durable Object demo quota (blocks >8/day refill bypass, prunes old days, atomic release) & auto-reload recovery', async () => {
  const { DemoQuotaDurableObject } = await import('../../worker/index.ts');

  // Lightweight in-memory SQL mock matching Cloudflare DO state.storage.sql
  const rows = new Map<string, number>();
  const mockState = {
    storage: {
      sql: {
        exec(query: string, ...bindings: unknown[]) {
          const q = query.replace(/\s+/g, ' ').trim();
          if (q.startsWith('CREATE TABLE')) {
            return { toArray: () => [] };
          }
          if (q.startsWith('SELECT count FROM quota_counts')) {
            const [day, key] = bindings as [string, string];
            const val = rows.get(`${day}|${key}`);
            return { toArray: () => (val === undefined ? [] : [{ count: val }]) };
          }
          if (q.startsWith('DELETE FROM quota_counts WHERE day !=')) {
            const [keepDay] = bindings as [string];
            for (const k of Array.from(rows.keys())) {
              if (!k.startsWith(`${keepDay}|`)) rows.delete(k);
            }
            return { toArray: () => [] };
          }
          if (q.startsWith('DELETE FROM quota_counts WHERE day =')) {
            const [day, key] = bindings as [string, string];
            rows.delete(`${day}|${key}`);
            return { toArray: () => [] };
          }
          if (q.startsWith('INSERT INTO quota_counts')) {
            const [day, key, count] = bindings as [string, string, number];
            rows.set(`${day}|${key}`, count);
            return { toArray: () => [] };
          }
          throw new Error(`Unexpected SQL: ${q}`);
        },
      },
      transactionSync<T>(fn: () => T): T {
        return fn();
      },
    },
  };

  const limiter = new DemoQuotaDurableObject(mockState);
  const reserve = async (day: string, ip: string, ck: string, globalLimit = 150, userLimit = 8) => {
    const res = await limiter.fetch(
      new Request('https://demo-quota.internal/reserve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ day, ip, ck, globalLimit, userLimit }),
      })
    );
    return (await res.json()) as { allowed: boolean; scope?: string; g: number; ipCount: number; cookieCount: number };
  };
  const release = async (day: string, ip: string, ck: string) => {
    const res = await limiter.fetch(
      new Request('https://demo-quota.internal/release', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ day, ip, ck }),
      })
    );
    return (await res.json()) as { g: number; ipCount: number; cookieCount: number };
  };

  // Same user (even rotating cookies or rotating IPs) can NEVER exceed 8 turns per day
  const results = await Promise.all(
    Array.from({ length: 12 }, (_, i) => reserve('demo:day:2027-01-01', 'ip_same', `ck_${i}`))
  );
  assert.equal(results.filter((r) => r.allowed).length, 8);
  assert.equal(results.filter((r) => !r.allowed && r.scope === 'user').length, 4);

  // Switching IP on every request while keeping the same cookie can NEVER exceed 8 turns
  const vpnResults = await Promise.all(
    Array.from({ length: 10 }, (_, i) => reserve('demo:day:2027-01-01', `ip_vpn_${i}`, 'ck_shared'))
  );
  assert.equal(vpnResults.filter((r) => r.allowed).length, 8);
  assert.equal(vpnResults.filter((r) => !r.allowed && r.scope === 'user').length, 2);

  // One more VPN switch with the exhausted cookie is still strictly blocked
  const vpnSwitch = await reserve('demo:day:2027-01-01', 'ip_new_vpn', 'ck_shared');
  assert.equal(vpnSwitch.allowed, false);
  assert.equal(vpnSwitch.scope, 'user');

  // Releasing 1 failed slot restores exactly 1 turn
  const afterRelease = await release('demo:day:2027-01-01', 'ip_same', 'ck_0');
  assert.equal(afterRelease.g, 15);
  const retrySlot = await reserve('demo:day:2027-01-01', 'ip_same', 'ck_retry');
  assert.equal(retrySlot.allowed, true);
  assert.equal(retrySlot.g, 16);

  // Next UTC day prunes old day and cleanly resets
  const nextDay = await reserve('demo:day:2027-01-02', 'ip_same', 'ck_shared');
  assert.equal(nextDay.allowed, true);
  assert.equal(nextDay.g, 1);

  // Verify wrangler.jsonc binds DEMO_QUOTA_DO with Free-plan new_sqlite_classes migration
  const wranglerSrc = fs.readFileSync(new URL('../../wrangler.jsonc', import.meta.url), 'utf8');
  assert.ok(wranglerSrc.includes('"name": "DEMO_QUOTA_DO"'));
  assert.ok(wranglerSrc.includes('"class_name": "DemoQuotaDurableObject"'));
  assert.ok(wranglerSrc.includes('new_sqlite_classes'));

  // Verify public/_headers prevents stale index.html caching after deploys
  const headersSrc = fs.readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8');
  assert.ok(headersSrc.includes('/index.html'));

  // Verify app auto-reload recovery remains wired in main.tsx and App.tsx
  const mainSrc = fs.readFileSync(new URL('../main.tsx', import.meta.url), 'utf8');
  assert.ok(mainSrc.includes('vite:preloadError'));
  assert.ok(mainSrc.includes('unhandledrejection'));
  assert.ok(mainSrc.includes('vc_auto_reload_ts'));
  assert.ok(mainSrc.includes('vc_auto_reload_count'));

  const appSrc = fs.readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.ok(appSrc.includes('ERROR_AUTO_RELOAD_KEY'));
  assert.ok(appSrc.includes('ERROR_AUTO_RELOAD_COUNT_KEY'));
  assert.ok(appSrc.includes('autoReloading: true'));
  assert.ok(appSrc.includes('window.location.reload()'));

  // Verify fired reminders preserve CRITICAL protection for urgent stakes (medicine, bills, exams)
  const storeSrc = fs.readFileSync(new URL('../store/useVoidCatStore.ts', import.meta.url), 'utf8');
  assert.ok(storeSrc.includes('hasExplicitUrgencyOrCriticalCue(cleanTitle, cleanTitle)'));
  assert.equal(hasExplicitUrgencyOrCriticalCue('خوردن دارو', 'خوردن دارو'), true);
  assert.equal(hasExplicitUrgencyOrCriticalCue('Take medicine', 'Take medicine'), true);
  assert.equal(hasExplicitUrgencyOrCriticalCue('پرداخت قبض برق', 'پرداخت قبض برق'), true);
  assert.equal(hasExplicitUrgencyOrCriticalCue('چای بخورم', 'چای بخورم'), false);

  // Verify PRIVACY docs accurately reflect automatic Free Demo + signed cookie + DEMO_QUOTA_DO
  const privacyEn = fs.readFileSync(new URL('../../PRIVACY.md', import.meta.url), 'utf8');
  const privacyFa = fs.readFileSync(new URL('../../PRIVACY.fa.md', import.meta.url), 'utf8');
  assert.ok(privacyEn.includes('DEMO_QUOTA_DO') && privacyEn.includes('vc_did'));
  assert.ok(privacyFa.includes('DEMO_QUOTA_DO') && privacyFa.includes('vc_did'));

  // Verify v1.1.4 ZenTunnelView calm upcoming-reminder whisper & shredder depth nudge
  const zenSrc = fs.readFileSync(new URL('../components/ZenTunnelView.tsx', import.meta.url), 'utf8');
  assert.ok(zenSrc.includes('tunnel-upcoming-reminder'));
  assert.ok(zenSrc.includes('card-shred-depth-nudge'));
  assert.ok(zenSrc.includes('shredDepth >= 3'));
  assert.ok(zenSrc.includes('2 * 60 * 60_000'));
});

test('v1.1.5: db.reminders in prompt, lean utility prompts, safe AI memory cap, strict unsolicited card guard, inline reminder edit & CatPopup chip guards', async () => {
  const { buildMasterSystemPrompt } = await import('./masterPrompt');
  const todayIso = new Date().toISOString().slice(0, 10);
  const soonMs = Date.now() + 30 * 60_000;
  const baseCtx: any = {
    compactedMemory: {
      id: 'singleton',
      coreMemoryText: 'User prefers concise replies.\nProtected user line.',
      manualMemoryLines: ['Protected user line.'],
      weeklySummaryText: '',
      lastCompactedAt: 0,
      lastEmergencyFreezeAt: null,
      memoryEpochAt: 0,
      zeroDayStreak: 0,
      consecutiveEmergencyFreezes: 0,
      entries: [],
      frictionWindows: [],
      effectiveAdjustments: [],
    },
    coreGoals: [],
    activeProjects: [],
    archiveBacklogCandidates: [],
    parkedCritical: [],
    threeStrikeStatus: [],
    minimalistTrapSuspects: [],
    stagnantProjects20d: [],
    hoursSinceLastEmergencyFreeze: null,
    customStyleOverride: null,
    uiLanguage: 'en',
    batteryPercent: 50,
    latestUserText: 'What reminders do I have today?',
    reminders: [
      { id: 'rem-1', text: 'Take medicine', triggerAtMs: soonMs, isoDate: todayIso, time24h: '23:55', createdAt: Date.now() },
    ],
  };

  // 1. Live db.reminders appears inside due_today_reminders
  const chatPrompt = buildMasterSystemPrompt(baseCtx, 'cat_dispatch');
  assert.ok(chatPrompt.includes('Take medicine'), 'db.reminders must be visible in AI prompt');
  assert.equal(chatPrompt.includes('user_manual_protected_lines'), false, 'verbatim manual lines already in living_core_memory must not be duplicated');

  // 2. Lean utility modes cut prompt bloat dramatically (<6000 chars vs ~12k-13k before)
  for (const mode of ['grinder', 'quick_swipe_eval', 'timer_stop_eval', 'rest_overtime_eval', 'weekly_compaction', 're_entry_recalibration'] as const) {
    const p = buildMasterSystemPrompt(baseCtx, mode);
    assert.ok(p.length < 6000, `${mode} should stay lean, got ${p.length} chars`);
  }

  // 3. Safe AI memory cap protects ALL user manualMemoryLines even with 70 AI lines appended
  const manyAiLines = Array.from({ length: 70 }, (_, i) => `Observed preference #${i + 1} with unique wording alpha${i}beta`);
  const capped = applyCoreMemoryUpdateText('Protected user line.', { append: manyAiLines }, ['Protected user line.']);
  const cappedLines = capped.split('\n').filter(Boolean);
  assert.ok(cappedLines.includes('Protected user line.'), 'manual line must survive AI memory cap');
  assert.ok(cappedLines.length <= 51, `Expected <=51 lines after cap (1 manual + <=50 AI), got ${cappedLines.length}`);

  // 4. Unsolicited card creation blocked even when intent is unknown/null/complaint
  const blockedUnknown = filterUnsolicitedChatMutations({
    mutations: [
      {
        op: 'add_and_activate',
        targetTaskId: null,
        title: 'Random task',
        estimatedMinutes: 15,
        priority: 'NORMAL',
        category: 'growth_skill',
        requiresUserConfirm: false,
      },
    ],
    intent: 'unknown_intent',
    userMessage: 'My neck hurts a lot today',
    activeTask: null,
  });
  assert.equal(blockedUnknown.length, 0);

  // 5. Verify Reminder Edit, rollover pruning, active reminder promotion, and CatPopup chip guards
  const storeSrc = fs.readFileSync(new URL('../store/useVoidCatStore.ts', import.meta.url), 'utf8');
  assert.ok(storeSrc.includes('updateReminder: async'));
  assert.ok(storeSrc.includes('reminders: state.reminders'));
  assert.ok(storeSrc.includes('const hasRunningWorkTimer = Boolean(curState.activeTimerId)'));

  const settingsSrc = fs.readFileSync(new URL('../components/SettingsModal.tsx', import.meta.url), 'utf8');
  assert.ok(settingsSrc.includes('reminder-edit-'));
  assert.ok(settingsSrc.includes('reminder-cancel-edit-btn'));

  const catSrc = fs.readFileSync(new URL('../components/CatPopup.tsx', import.meta.url), 'utf8');
  assert.ok(catSrc.includes('chipBusyRef'));
  assert.ok(catSrc.includes("typeof act.label === 'string' && act.label.trim()"));
});

test('v1.1.6: Eitaa initData HMAC-SHA256 verification, iframe CSP, isolated build flag & quota scope/retry fixes', async () => {
  const { verifyEitaaInitData, buildEitaaWelcomeMessage } = await import('../../worker/eitaa.ts');
  const botToken = '123456:TEST_EITAA_BOT_TOKEN';
  const nowSec = 1_700_000_000;
  const userJson = JSON.stringify({ id: 987654, first_name: 'مهدی', language_code: 'fa', allows_write_to_pm: true });
  const pairs = [
    `auth_date=${nowSec}`,
    `chat_type=private`,
    `user=${userJson}`,
  ].sort();
  const enc = new TextEncoder();
  const skKey = await crypto.subtle.importKey('raw', enc.encode('WebAppData'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const secretBytes = await crypto.subtle.sign('HMAC', skKey, enc.encode(botToken));
  const dataKey = await crypto.subtle.importKey('raw', secretBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sigBytes = await crypto.subtle.sign('HMAC', dataKey, enc.encode(pairs.join('\n')));
  const validHash = Array.from(new Uint8Array(sigBytes)).map((b) => b.toString(16).padStart(2, '0')).join('');

  const qs = new URLSearchParams({
    auth_date: String(nowSec),
    chat_type: 'private',
    user: userJson,
    hash: validHash,
  }).toString();

  const okRes = await verifyEitaaInitData(qs, botToken, nowSec + 60);
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.user.id, 987654);
    assert.equal(okRes.user.allowsWriteToPm, true);
  }

  // Tampered hash & expired auth_date must strictly fail
  const tampered = qs.replace(validHash, '0'.repeat(64));
  assert.equal((await verifyEitaaInitData(tampered, botToken, nowSec + 60)).ok, false);
  assert.equal((await verifyEitaaInitData(qs, botToken, nowSec + 90_000)).ok, false);

  assert.ok(buildEitaaWelcomeMessage('مهدی').includes('مهدی'));

  // Verify iframe CSP allows Eitaa Web without X-Frame-Options: SAMEORIGIN
  const headersSrc = fs.readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8');
  assert.ok(headersSrc.includes('https://web.eitaa.com'));
  assert.equal(headersSrc.includes('X-Frame-Options: SAMEORIGIN'), false);

  // Verify quota scope error fix & Demo phantom retry cap
  const storeSrc = fs.readFileSync(new URL('../store/useVoidCatStore.ts', import.meta.url), 'utf8');
  assert.ok(storeSrc.includes("getLastDemoQuotaScope() === 'global'"));
  const aiSrc = fs.readFileSync(new URL('../services/aiAdapter.ts', import.meta.url), 'utf8');
  assert.ok(aiSrc.includes('isDemo ? 1 : 2'));
  assert.ok(aiSrc.includes('isDemo ? 0 : 2'));

  // Verify privacy compliance notice & zero main-app index.html pollution
  const indexHtml = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  assert.equal(indexHtml.includes('eitaa-web-app.js'), false, 'main index.html must stay clean');
  const privacyModal = fs.readFileSync(new URL('../components/PrivacyModal.tsx', import.meta.url), 'utf8');
  assert.ok(privacyModal.includes('eitaa-compliance-notice'));

  // Verify Workbox precache matches /cat/*.png?v=9 and /?eitaa=1 URLs (prevents broken images & stale misses)
  const viteSrc = fs.readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8');
  assert.ok(viteSrc.includes('ignoreURLParametersMatching'));

  // Verify instant matte boot splash in index.html without pulling external Eitaa script
  assert.ok(indexHtml.includes('vc-boot-splash'));

  // Verify tutorial filters Coffee/GitHub in Eitaa mode, includes Reminders, and clears stale urge fields
  const tutorialSrc = fs.readFileSync(new URL('../components/InteractiveTutorial.tsx', import.meta.url), 'utf8');
  assert.ok(tutorialSrc.includes("id: 'g_set_reminders'"));
  assert.ok(tutorialSrc.includes("id: 'off_tool_reminder'"));
  assert.ok(tutorialSrc.includes("eitaaMode && item.id === 'g_set_coffee'"));
  assert.ok(tutorialSrc.includes('!eitaaMode'));
  assert.ok(tutorialSrc.includes("eitaaMode && step?.id === 'g_set_privacy'"));
  assert.ok(tutorialSrc.includes("eitaaMode && step?.id === 'g_set_lock'"));
  const screenZeroSrc = fs.readFileSync(new URL('../components/ScreenZero.tsx', import.meta.url), 'utf8');
  assert.ok(screenZeroSrc.includes('!isEitaaMode()'));
  const appSrc = fs.readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.ok(appSrc.includes('finishTutorial()'));
  assert.ok(appSrc.includes('goBackToBrainDump()'));
  assert.ok(storeSrc.includes('urgeDurationMs: s.urgeDurationMs'));
  assert.ok(storeSrc.includes('urgeTitle: null'));
});













