export type ThemeMode = 'void' | 'clay' | 'auto';
export type CalendarSystem = 'gregorian' | 'jalali' | 'hijri';
export type ClockFormat = '24h' | '12h';
export type TaskPriority = 'CRITICAL' | 'NORMAL';
export type TaskCategory = 'urgent_survival' | 'growth_skill' | 'mechanical_body';
export type TimerMode = 'ascending' | 'pomodoro';

export interface PomodoroConfig {
  workMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  cyclesBeforeLongBreak: number;
}

export type AIAdapterProtocol =
  | 'openai_compatible'
  | 'gemini_rest'
  | 'anthropic_messages'
  | 'local_llm'
  | 'custom_http';

export type STTEngine =
  | 'os_keyboard_dictation'
  | 'web_speech_patched'
  | 'decoupled_tinyasr_silero_vad';

export type TaskStatus =
  | 'active'
  | 'hidden_queue'
  | 'done'
  | 'voided'
  | 'deferred'
  | 'parked_for_tomorrow';

export type AppStation =
  | 'privacy_lock'
  | 'screen_zero'
  | 'interactive_tutorial'
  | 'hibernation'
  | 'return_gate'
  | 'catch_up_autopsy'
  | 'boot_dump'
  | 'boot_battery'
  | 'zen_tunnel'
  | 'queue_clear'
  | 'urge_surfing'
  | 'rest_prompt'
  | 'rest_active'
  | 'rest_overtime'
  | 're_entry_recalibration'
  | 'dumb_mode'
  | 'shutdown_validation'
  | 'socratic_autopsy'
  | 'survival_sky';

export type SettingsTab = 'ai' | 'timer' | 'reminders' | 'memory' | 'appearance';
export type SettingsFocusTarget = 'apiKey' | 'baseUrl' | 'model' | 'stt' | 'notifications' | null;

export type CatEyeState =
  | 'ready'
  | 'thinking'
  | 'offline'
  | 'hibernation'
  | 'empty_box'
  | 'resting'
  | 'overtime'
  | 'urge'
  | 'shredder'
  | 'stargazer'
  | 'coach'
  | 'privacy_lock'
  | 'pencil_btn'
  | 'capture'
  | 'battery_check';

export type PauseMode =
  | 'clean_end_day'
  | 'temporary_nap'
  | 'aborted_empty_wake'
  | 'emergency_freeze'
  | null;

export type MemoryTag =
  | 'core_anchor'
  | 'project'
  | 'habit_seed'
  | 'recurring'
  | 'pattern'
  | 'context';

export interface MemoryEntry {
  id: string;
  tag: MemoryTag;
  title: string;
  detail?: string;
  microDose?: string;
  cadence?: string;
  priority?: TaskPriority;
  permanent?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface AppSettings {
  id: 'singleton';
  aiAdapter: AIAdapterProtocol;
  baseUrl: string;
  apiKey: string;
  customModelId: string;
  useDemoMode?: boolean;
  sttEngine: STTEngine;
  localSttModelPack: string | null;
  localSttDownloaded: boolean;
  theme: ThemeMode;
  uiLanguage: string;
  hapticEnabled: boolean;
  soundEffectsEnabled: boolean;
  silentStandbyPingEnabled: boolean;
  standbyPingHours?: number;
  standbyPingMinutes?: number;
  breakEndNudgeEnabled: boolean;
  stealthModeEnabled: boolean;
  desktopMiniPillEnabled: boolean;
  timerMode: TimerMode;
  pomodoroConfig: PomodoroConfig;
  dayCutoffHour?: number | null;
  calendarSystem?: CalendarSystem;
  clockFormat?: ClockFormat;
  customStyleOverride: string | null;
  customStyleDisclaimerAccepted: boolean;
  privacyLockEnabled: boolean;
  passcodeHash: string | null;
  webAuthnCredentialId: string | null;
  nativeBiometricEnabled?: boolean;
  uiScale?: 'normal' | 'large' | 'xlarge';
  storagePersisted: boolean;
  onboardingCompleted: boolean;
  lastStagnationCheckAt: number;
  firstInstallAt: number;
}

export interface CoreGoal {
  id: string;
  title: string;
  createdAt: number;
}

export interface ActiveProject {
  id: string;
  coreGoalId: string | null;
  title: string;
  lastProgressNote: string;
  deadlineHint: string | null;
  microStepsQueue: string[];
  completedMicroSteps: number;
  lastInteractedAt: number;
}

export interface ArchiveBacklogItem {
  id: string;
  title: string;
  category: TaskCategory;
  createdAt: number;
}

export interface TaskItem {
  id: string;
  sessionId: string;
  parentTaskId: string | null;
  chunkOrder: number | null;
  title: string;
  normalizedKey: string;
  priority: TaskPriority;
  category: TaskCategory;
  status: TaskStatus;
  estimatedMinutes: number;
  actualDeepWorkMinutes: number;
  startedAt: number | null;
  shownOnScreenAt?: number | null;
  completedAt: number | null;
  isSuspectFakeSwipe: boolean;
  isExtrovertTask: boolean;
  copyablePayload: string | null;
  microNote?: string | null;
  projectId: string | null;
  deferralUntil: number | 'next_wake_up' | null;
  createdAt: number;
}

export type AITaskMutationOp =
  | 'edit_active'
  | 'replace_active'
  | 'clear_non_critical_queue'
  | 'add_to_queue'
  | 'add_and_activate'
  | 'delete_queued'
  | 'void_active'
  | 'swap_active_with_next'
  | 'move_to_backlog'
  | 'edit_rest_minutes'
  | 'defer_active'
  | 'schedule_task';

export interface AITaskMutation {
  op: AITaskMutationOp;
  targetTaskId: string | null;
  title: string | null;
  estimatedMinutes: number | null;
  priority: TaskPriority | null;
  category: TaskCategory | null;
  requiresUserConfirm: boolean;
  deferUntilIso?: string | null;
  deferMinutes?: number | null;
  deferUntilWake?: boolean;
  reason?: string | null;
}

export interface TimerSession {
  id: string;
  taskId: string;
  sessionId: string;
  workStartedAt: number | null;
  workStoppedAt: number | null;
  pausedAt?: number | null;
  accumulatedPausedMs?: number;
  verifiedDeepWorkMinutes: number;
  userActivityReport: string | null;
  restAgreedMinutes: number | null;
  restStartedAt: number | null;
  restEndedAt: number | null;
  restOvertimeMinutes: number;
  restOvertimeReason: string | null;
  hoardingAlertTriggeredAt: number | null;
}

export interface StrikeCounter {
  normalizedKey: string;
  priority: TaskPriority;
  consecutiveDrops: number;
  lastUpdatedAt: number;
  day3PromptShown: boolean;
}

export interface NegotiateTracker {
  projectOrTaskKey: string;
  consecutiveOpenOnlyDays: number;
  lastUpdatedAt: number;
}

export interface ActionSnapshot {
  id: string;
  timestamp: number;
  actionType:
    | 'swipe_done'
    | 'swipe_void'
    | 'swipe_shred'
    | 'timer_stop'
    | 'rest_start'
    | 'rest_edit'
    | 'task_edit'
    | 'ai_batch_mutation'
    | 'deferral'
    | 'critical_removal';
  restoredStation: AppStation;
  previousActiveTask: TaskItem | null;
  previousHiddenQueueSnapshot: TaskItem[] | null;
  previousBacklogSnapshot: ArchiveBacklogItem[] | null;
  previousTreeChildrenIds: string[];
  previousTimerState: Partial<TimerSession> | null;
  previousRestAgreedMinutes: number | null;
  previousProjectState: ActiveProject | null;
  previousStrikeState: StrikeCounter | null;
  previousDeferralUntil: number | 'next_wake_up' | null;
  createdProjectFollowUpId?: string | null;
  createdStrikeKey?: string | null;
  createdRestTimerId?: string | null;
  previousParentStates?: TaskItem[] | null;
  previousPomodoroCycleBaselineMs?: number;
  previousRestOffer?: {
    suggestedMinutes: number;
    effortRecognition: string | null;
    dialogue: string;
    isLongBreakAdvice: boolean;
    isShiftEnd: boolean;
    biologicalNote: string | null;
  } | null;
}

export interface PlatformBridge {
  syncWidgetState(
    state: 'hibernation' | 'idle_pending' | 'active_timer',
    payload?: { timerStartedAt?: number | null }
  ): Promise<void>;
  scheduleStandbyPing(triggerAtMs: number, message?: string): Promise<void>;
  cancelStandbyPing(): void;
  scheduleTimedNotification?(
    tag: 'voidcat-break-end' | 'voidcat-pomodoro-end',
    triggerAtMs: number,
    title: string,
    body: string
  ): Promise<void>;
  cancelTimedNotification?(tag: 'voidcat-break-end' | 'voidcat-pomodoro-end'): void;
  scheduleTaskReminder?(
    taskId: string,
    triggerAtMs: number,
    title: string,
    body: string
  ): Promise<void>;
  cancelTaskReminder?(taskId: string): void;
  syncMemoryReminders?(
    reminders: Array<{ id: string; triggerAtMs: number; title: string; body: string }>
  ): Promise<void>;
  notifyBreakEnded(title: string, body: string, opts?: { skipInAppChime?: boolean }): Promise<void>;
  notifyPomodoroEnded?(title: string, body: string, opts?: { skipInAppChime?: boolean }): Promise<void>;
  notifyTaskOverrun?(title: string, body: string): Promise<void>;
  invokeDecoupledStt(audioPcm: Float32Array, pack: string): Promise<string>;
}

export interface ZustandRuntimeState {
  currentStation: AppStation;
  activeSessionId: string | null;
  tutorialReturnStation: AppStation | null;
  lastActiveInteractionAt: number;
  urgeStartedAt: number | null;
  undoStack: ActionSnapshot[];
  activeTabLockId: string;
}

export interface ExportBackupOptions {
  includeSecrets: boolean;
}

export interface DailySession {
  id: string;
  startedAt: number;
  endedAt: number | null;
  batteryStart: number;
  batteryRecalibratedPostLeisure: number | null;
  brainDumpRaw: string;
  wasZeroDay: boolean;
  wasEmergencyFrozen: boolean;
  emergencyFreezeReason: string | null;
  wasClosedCleanly: boolean;
  pauseMode: PauseMode;
  urgesCaughtCount: number;
  urgesExitedEarlyCount: number;
  endedIntoHibernationAt: number | null;
  skippedLongBreakCrash?: boolean;
  postLeisureIntent?: boolean;
}

export interface CompactedStateMemory {
  id: 'singleton';
  coreMemoryText?: string;
  manualMemoryLines?: string[];
  weeklySummaryText?: string;
  persistentPatterns: string[];
  frictionWindows: string[];
  effectiveAdjustments: string[];
  optedInCoachingFocus: string[];
  inferredContextSummary: string;
  entries?: MemoryEntry[];
  urgeSurfingExplained?: boolean;
  lastZeroBasedReviewAt?: number;
  memoryEpochAt?: number;
  lastCompactedAt: number;
  zeroDayStreak: number;
  consecutiveEmergencyFreezes: number;
  lastEmergencyFreezeAt: null | number;
}

export interface DailyAutopsyLog {
  id: string;
  sessionId: string;
  timestamp: number;
  summaryText: string;
  doneTitles?: string[];
  unfinishedTitles?: string[];
  voidedTitles?: string[];
  echoLine?: string | null;
}

export interface GhostSyncEvent {
  id: string;
  timestamp: number;
  payloadJson: string;
  synced: boolean;
}

export interface ConstellationPoint {
  id: string;
  sessionId: string;
  x: number;
  y: number;
  dayNumber?: number;
  echoLine: string | null;
  intensity?: 'light' | 'deep';
  timestamp: number;
}

/* Conversational Void Sheet Types */
export type SuggestedVoidActionKind =
  | 'urge_pause'
  | 'harm_reduction_break'
  | 'start_rest'
  | 'add_task'
  | 'replace_active'
  | 'edit_active'
  | 'start_timer'
  | 'undo'
  | 'defer_critical'
  | 'remove_critical'
  | 'emergency_freeze'
  | 'shred_active'
  | 'enable_notifications'
  | 'start_nap'
  | 'end_day';

export interface SuggestedVoidAction {
  id?: string;
  kind: SuggestedVoidActionKind;
  label: string;
  duration_minutes?: number | null;
  replacement_action?: string | null;
  reason?: string | null;
  task_title?: string | null;
  urge_title?: string | null;
  priority?: TaskPriority | null;
}

export interface MemoryUpdateOp {
  op: 'add' | 'update' | 'remove';
  tag: MemoryTag;
  title: string;
  detail?: string | null;
  micro_dose?: string | null;
  cadence?: string | null;
  priority?: TaskPriority | null;
  permanent?: boolean;
}

export interface VoidChatMessage {
  id: string;
  role: 'user' | 'void';
  text: string;
  timestamp: number;
  animate?: boolean;
  source?: 'user' | 'chat' | 'next_task' | 'system';
  suggestedActions?: SuggestedVoidAction[];
}

/* AI Strict JSON Contract Types */
export interface BootUpTaskPayload {
  id?: string;
  title: string;
  priority: TaskPriority;
  category: TaskCategory;
  estimated_minutes: number;
  is_extrovert_task: boolean;
  project_id: string | null;
  copyable_payload: string | null;
  defer_until_iso?: string | null;
}

export interface BootUpScheduledReminderPayload {
  title: string;
  defer_until_iso: string;
  priority?: TaskPriority | null;
}

export interface BootUpParseResponse {
  system_dialogue: string;
  flags: {
    bullshit_detected?: boolean;
    sparring_challenge_issued?: boolean;
    nihilism_lock: boolean;
    freeze_wake_check_issued: boolean;
    day3_stagnation_mirror: boolean;
    stagnant_project_review_id: string | null;
    escalation_level: 0 | 1 | 2 | 3;
  };
  primary_task: BootUpTaskPayload | null;
  hidden_queue: BootUpTaskPayload[];
  scheduled_reminders?: BootUpScheduledReminderPayload[];
  archived_backlog: Array<{
    title: string;
    category: 'growth_skill' | 'mechanical_body';
  }>;
  new_or_updated_projects: Array<{
    title: string;
    deadline_hint: string | null;
    micro_steps_queue: string[];
  }>;
  core_memory_update?: CoreMemoryUpdateOp | null;
  needs_clarification?: boolean;
  clarification_question?: string | null;
}

export interface GrinderResponse {
  system_dialogue: string;
  parent_task_id: string;
  chunked_steps: Array<{
    chunk_order: number;
    title: string;
    estimated_minutes: number;
  }>;
}

export type CatDispatchIntent =
  | 'negotiate'
  | 'minimalist_trap_warning'
  | 'critical_deferral'
  | 'critical_removal'
  | 'mid_day_dump'
  | 'undo_last_action'
  | 'urge_surfing'
  | 'rest_request'
  | 'post_leisure_intent'
  | 'emergency_freeze'
  | 'coaching_opt_in'
  | 'custom_style_request'
  | 'playful_or_chat';

export interface RawAITaskMutation {
  op: string;
  target_task_id?: string | null;
  title?: string | null;
  estimated_minutes?: number | null;
  priority?: TaskPriority | null;
  category?: TaskCategory | null;
  requires_user_confirm?: boolean;
  defer_until_iso?: string | null;
  defer_minutes?: number | null;
  defer_until_wake?: boolean;
  reason?: string | null;
}

export interface CoreMemoryUpdateOp {
  append?: string[];
  update?: Array<{ old_fact: string; new_fact: string }>;
  remove?: string[];
  replace_full?: string | null;
}

export interface AIAppAction {
  kind:
    | 'set_battery'
    | 'set_theme'
    | 'set_language'
    | 'set_font_scale'
    | 'set_timer_mode'
    | 'set_day_cutoff_hour'
    | 'set_sound_enabled'
    | 'set_stealth_mode'
    | 'set_offline_mode'
    | 'set_standby_ping'
    | 'timer_control'
    | 'open_view';
  value?: string | number | boolean | null;
  hours?: number | null;
  minutes?: number | null;
  work_minutes?: number | null;
  short_break_minutes?: number | null;
  long_break_minutes?: number | null;
  blocks_before_long_break?: number | null;
}

export interface CatDispatchResponse {
  intent: CatDispatchIntent;
  system_dialogue: string;
  task_mutations: RawAITaskMutation[];
  app_actions?: AIAppAction[];
  suggested_actions?: SuggestedVoidAction[];
  memory_updates?: MemoryUpdateOp[];
  core_memory_update?: CoreMemoryUpdateOp | null;
  critical_removal?: {
    allowed: boolean;
    reason?: string | null;
  };
  deferral: {
    accepted: boolean;
    defer_until_iso?: string | null;
    suggested_defer_minutes?: number | null;
    execute_immediately?: boolean;
    needs_time_picker?: boolean;
    remind_options?: Array<'+4_hours' | 'next_wake_up' | string>;
  };
  mid_day_queue: {
    require_escape_check: boolean;
    escape_check_question: string | null;
    queued_tasks: Array<{
      title: string;
      priority: TaskPriority;
      category: TaskCategory;
    }>;
  };
  trigger_undo_snapshot: boolean;
  urge_surfing: {
    activate_10m_wave_timer: boolean;
    suggested_minutes?: number | null;
    urge_title?: string | null;
    replacement_action_suggestion: string | null;
  };
  rest_negotiation: {
    require_swipe_right_first: boolean;
    zeigarnik_rejected_half_unit: boolean;
    approved_rest_minutes: number | null;
    consecutive_break_check: boolean;
    post_leisure_recalibration_needed: boolean;
  };
  emergency_freeze: {
    triggered: boolean;
    short_factual_reason: string | null;
    repeat_pattern_gentle_check: string | null;
  };
  coaching_focus_update: string | null;
  style_override_proposal: {
    requires_one_time_disclaimer: boolean;
    linguistic_tone_only: string | null;
  };
}

export interface TimerStopEvalResponse {
  step: 'ask_report' | 'ask_zombie_timer_real_minutes' | 'evaluate_report';
  question_to_user: string | null;
  classification: 'pure_work' | 'pure_distraction' | 'mixed' | null;
  verified_deep_work_minutes: number;
  effort_recognition: string | null;
  system_dialogue: string;
  action_recommendation: {
    type:
      | 'ask_user_desired_break'
      | 'zero_rest_2m_micro_step'
      | 'mixed_5m_reset'
      | 'long_30m_non_coercive_advice'
      | 'shift_end_macro_rest';
    suggested_20pct_minutes: number;
    micro_step_if_distracted: string | null;
    require_swipe_right_before_rest: boolean;
    biological_tradeoff_note: string | null;
  };
  core_memory_update?: CoreMemoryUpdateOp | null;
}

export interface PostTaskRestEvalResponse {
  offer_rest: boolean;
  suggested_minutes: number;
  is_long_break: boolean;
  effort_recognition: string | null;
  system_dialogue: string;
  biological_note?: string | null;
}

export interface QuickSwipeEvalResponse {
  system_dialogue: string;
}

export interface RestOvertimeEvalResponse {
  step: 'ask_overtime_reason' | 'log_overtime_reason';
  question_to_user: string | null;
  system_dialogue: string;
  log_note: string | null;
  core_memory_update?: CoreMemoryUpdateOp | null;
}

export interface ReEntryRecalibrationResponse {
  recalibrated_battery_percent: number;
  system_dialogue: string;
  bridge_micro_task: {
    title: string;
    priority: TaskPriority;
    category: TaskCategory;
  };
}

export interface CatchUpAutopsyResponse {
  opening_mirror: string;
  single_question: string;
  friction_scale_down: number;
  sky_echo_line: string | null;
  ready_to_clear_and_restart: boolean;
}

export interface AutopsyResponse {
  stage: 'socratic_question' | 'final_tweak';
  effort_recognition: string | null;
  sky_echo_line: string | null;
  system_dialogue: string;
  socratic_single_question: string | null;
  next_session_environmental_tweak: string | null;
  habit_slip_trigger: string | null;
  coaching_focus_update: string | null;
  core_memory_update?: CoreMemoryUpdateOp | null;
  ready_to_wipe: boolean;
}

export interface WeeklyCompactionResponse {
  merged_memory: {
    persistent_patterns: string[];
    friction_windows: string[];
    effective_adjustments: string[];
    opted_in_coaching_focus: string[];
    inferred_context_summary?: string;
    core_memory_text?: string | null;
    weekly_summary_text?: string | null;
  };
}

export interface NextTaskResponse {
  system_dialogue: string;
  needs_user_input?: boolean;
  proactive_question?: string | null;
  primary_task: {
    title: string;
    priority: TaskPriority;
    category: TaskCategory;
    estimated_minutes: number;
    is_extrovert_task?: boolean;
    copyable_payload?: string | null;
    project_id?: string | null;
  } | null;
  hidden_queue: Array<{
    title: string;
    priority: TaskPriority;
    category: TaskCategory;
    estimated_minutes: number;
    is_extrovert_task?: boolean;
    copyable_payload?: string | null;
    project_id?: string | null;
  }>;
}

export interface ScheduledReminder {
  id: string;
  text: string;
  triggerAtMs: number;
  isoDate: string;
  time24h: string | null;
  createdAt: number;
}

export interface VoidCatBackupPayload {
  version: number;
  exportedAt: number;
  includesSecrets: boolean;
  settings: Partial<AppSettings>;
  coreGoals: CoreGoal[];
  activeProjects: ActiveProject[];
  archiveBacklog: ArchiveBacklogItem[];
  tasks: TaskItem[];
  timerSessions: TimerSession[];
  strikeCounters: StrikeCounter[];
  negotiateTrackers: NegotiateTracker[];
  dailySessions: DailySession[];
  compactedMemory: CompactedStateMemory | null;
  reminders?: ScheduledReminder[];
  dailyAutopsyLogs: DailyAutopsyLog[];
  ghostSyncEvents: GhostSyncEvent[];
  constellationPoints: ConstellationPoint[];
}
