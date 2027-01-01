import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Mic,
  Pause,
  Pencil,
  Play,
  Plus,
  Scissors,
  ShieldAlert,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { useVoidCatStore } from '../store/useVoidCatStore';
import { translate } from '../locales';
import { formatTimeByClockFormat } from '../core/calendar';
import {
  buildDynamicNotificationBody,
  calcElapsedMs,
  calcPausedTimerIdleMinutes,
  calcRestRemainingAndOvertime,
  calcTaskAccumulatedWorkMs,
  calcTaskOverrunThresholdMinutes,
  classifyCardSwipeGesture,
  formatTimerMMSS,
  getAncestorTitles,
  isCriticalDescendant,
  resolveSafePomodoroBaselineMs,
} from '../core/logic';
import { platformBridge } from '../services/platformBridge';
import { playVoidSoundCue } from '../services/soundEffects';
import { voiceStt } from '../services/stt';
import { VoidCatAvatar } from './VoidCatAvatar';
import { VoiceWaveIcon } from './VoiceWaveIcon';
import { NumericStepper } from './NumericStepper';
import { ErrorActionBanner } from './ErrorActionBanner';
import type { TaskPriority } from '../types/voidcat';

type CardExitAnim = 'done' | 'void' | 'shred' | null;

export const ZenTunnelView: React.FC = () => {
  const settings = useVoidCatStore((s) => s.settings);
  const currentStation = useVoidCatStore((s) => s.currentStation);
  const tasks = useVoidCatStore((s) => s.tasks);
  const reminders = useVoidCatStore((s) => s.reminders);
  const activeSessionId = useVoidCatStore((s) => s.activeSessionId);
  const activeTimerId = useVoidCatStore((s) => s.activeTimerId);
  const activeRestTimerId = useVoidCatStore((s) => s.activeRestTimerId);
  const lastActiveInteractionAt = useVoidCatStore((s) => s.lastActiveInteractionAt);
  const timerSessions = useVoidCatStore((s) => s.timerSessions);
  const pomodoroCompletedCycles = useVoidCatStore((s) => s.pomodoroCompletedCycles);
  const pomodoroExtraMinutes = useVoidCatStore((s) => s.pomodoroExtraMinutes);
  const pomodoroCycleBaselineMs = useVoidCatStore((s) => s.pomodoroCycleBaselineMs);
  const isAiBusy = useVoidCatStore((s) => s.isAiBusy);
  const isOfflineDumbMode = useVoidCatStore((s) => s.isOfflineDumbMode);
  const lastDialogue = useVoidCatStore((s) => s.lastDialogue);
  const lastAiErrorMessage = useVoidCatStore((s) => s.lastAiErrorMessage);
  const lastDialogueTaskId = useVoidCatStore((s) => s.lastDialogueTaskId);
  const redlineBlockedBanner = useVoidCatStore((s) => s.redlineBlockedBanner);
  const redlineBlockedTaskId = useVoidCatStore((s) => s.redlineBlockedTaskId);
  const dismissRedlineBanner = useVoidCatStore((s) => s.dismissRedlineBanner);
  const pendingTimerCheck = useVoidCatStore((s) => s.pendingTimerCheck);
  const pendingRestOffer = useVoidCatStore((s) => s.pendingRestOffer);
  const toggleWorkTimer = useVoidCatStore((s) => s.toggleWorkTimer);
  const pauseWorkTimer = useVoidCatStore((s) => s.pauseWorkTimer);
  const resumeWorkTimer = useVoidCatStore((s) => s.resumeWorkTimer);
  const extendPomodoroMinutes = useVoidCatStore((s) => s.extendPomodoroMinutes);
  const stepPomodoroPhase = useVoidCatStore((s) => s.stepPomodoroPhase);
  const stopAndLogWorkTimer = useVoidCatStore((s) => s.stopAndLogWorkTimer);
  const submitTimerReport = useVoidCatStore((s) => s.submitTimerReport);
  const dismissTimerCheck = useVoidCatStore((s) => s.dismissTimerCheck);
  const resumeCancelledTimerCheck = useVoidCatStore((s) => s.resumeCancelledTimerCheck);
  const updatePendingRestMinutes = useVoidCatStore((s) => s.updatePendingRestMinutes);
  const startRestKeepingActiveTask = useVoidCatStore((s) => s.startRestKeepingActiveTask);
  const finishTaskAndStartRest = useVoidCatStore((s) => s.finishTaskAndStartRest);
  const skipRestOffer = useVoidCatStore((s) => s.skipRestOffer);
  const swipeRightDone = useVoidCatStore((s) => s.swipeRightDone);
  const swipeLeftVoid = useVoidCatStore((s) => s.swipeLeftVoid);
  const forceRemoveCriticalTask = useVoidCatStore((s) => s.forceRemoveCriticalTask);
  const swipeDownShred = useVoidCatStore((s) => s.swipeDownShred);
  const quickEditActiveTask = useVoidCatStore((s) => s.quickEditActiveTask);
  const setCatPopupOpen = useVoidCatStore((s) => s.setCatPopupOpen);
  const openCatPopupTo = useVoidCatStore((s) => s.openCatPopupTo);
  const catPopupOpen = useVoidCatStore((s) => s.catPopupOpen);
  const settingsOpen = useVoidCatStore((s) => s.settingsOpen);
  const privacyModalOpen = useVoidCatStore((s) => s.privacyModalOpen);
  const skyOverlayOpen = useVoidCatStore((s) => s.skyOverlayOpen);
  const tourActive = useVoidCatStore((s) => s.tourActive);

  const lang = settings.uiLanguage;
  const stealth = settings.stealthModeEnabled;
  const activeTask =
    tasks.find(
      (t) => t.status === 'active' && (!activeSessionId || t.sessionId === activeSessionId)
    ) ?? null;
  const activeTimer = activeTimerId
    ? timerSessions.find((t) => t.id === activeTimerId) ?? null
    : null;
  const isTimerPaused = Boolean(activeTimer && activeTimer.pausedAt !== null);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [dragIntentState, setDragIntentState] = useState<'done' | 'void' | 'redline' | 'shred' | null>(null);
  const [redlineSpitback, setRedlineSpitback] = useState(false);
  const [exitAnim, setExitAnim] = useState<CardExitAnim>(null);
  const [awaitingAiTransition, setAwaitingAiTransition] = useState(false);
  const [copied, setCopied] = useState(false);

  // Inline Task Card Edit state
  const [editingCard, setEditingCard] = useState(false);
  const [editTitleDraft, setEditTitleDraft] = useState('');
  const [editMinValue, setEditMinValue] = useState(15);
  const [editPriorityDraft, setEditPriorityDraft] = useState<TaskPriority>('NORMAL');
  const [editNoteDraft, setEditNoteDraft] = useState('');

  // Consequence-confirmed manual Critical removal modal
  const [criticalRemoveOpen, setCriticalRemoveOpen] = useState(false);
  const [criticalRemoveReason, setCriticalRemoveReason] = useState('');

  // Timer End Block report form state
  const [reportClass, setReportClass] = useState<'pure_work' | 'mixed' | 'pure_distraction'>('pure_work');
  const [reportText, setReportText] = useState('');
  const [zombieMinValue, setZombieMinValue] = useState(45);
  const [reportListening, setReportListening] = useState(false);
  const [reportVoiceLevel, setReportVoiceLevel] = useState(0);
  const [reportSttError, setReportSttError] = useState<string | null>(null);

  const pointerStart = useRef<{ x: number; y: number; time: number; pointerId: number | 'touch' } | null>(null);
  const lastCoordsRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const axisLockRef = useRef<'h' | 'v' | null>(null);
  const movedRef = useRef(false);
  const dragRafRef = useRef<number | null>(null);
  const cardElRef = useRef<HTMLDivElement | null>(null);
  const dragIntentRef = useRef<'done' | 'void' | 'redline' | 'shred' | null>(null);
  const animBusyRef = useRef(false);
  const animBusySinceRef = useRef(0);
  const animTokenRef = useRef(0);
  const activeTaskIdRef = useRef<string | null>(activeTask?.id ?? null);
  activeTaskIdRef.current = activeTask?.id ?? null;
  const lastTouchGestureAtRef = useRef(0);
  const isCurrentCriticalRef = useRef(false);
  const activeTaskRef = useRef(activeTask);
  const editingCardRef = useRef(editingCard);
  const pomodoroAutoTriggeredRef = useRef<string | null>(null);
  const overrunNotifiedTaskRef = useRef<string | null>(null);
  const [overrunSnoozeExtraMin, setOverrunSnoozeExtraMin] = useState(0);

  const isCurrentCritical = activeTask ? isCriticalDescendant(activeTask, tasks) : false;
  isCurrentCriticalRef.current = isCurrentCritical;
  activeTaskRef.current = activeTask;
  editingCardRef.current = editingCard;
  const showRedlineBanner = Boolean(
    redlineBlockedBanner && activeTask && redlineBlockedTaskId === activeTask.id
  );
  const showScopedDialogue = Boolean(
    lastDialogue &&
      !stealth &&
      !showRedlineBanner &&
      (!lastDialogueTaskId || lastDialogueTaskId === activeTask?.id)
  );

  const applyDirectCardTransform = useCallback((x: number, y: number, immediate: boolean) => {
    const el = cardElRef.current;
    if (!el) return;
    el.style.willChange = immediate ? 'transform' : 'auto';
    el.style.transition = immediate
      ? 'none'
      : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), border-color 160ms ease, background-color 160ms ease';
    el.style.transform = `translate3d(${x * 0.94}px, ${y * 0.8}px, 0) rotate(${x * 0.024}deg)`;
  }, []);

  const resetPointerDrag = useCallback(() => {
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    pointerStart.current = null;
    axisLockRef.current = null;
    movedRef.current = false;
    dragIntentRef.current = null;
    setDragIntentState(null);
    applyDirectCardTransform(0, 0, false);
  }, [applyDirectCardTransform]);

  useEffect(() => {
    setEditingCard(false);
    setCriticalRemoveOpen(false);
    setCriticalRemoveReason('');
    setExitAnim(null);
    setRedlineSpitback(false);
    setAwaitingAiTransition(false);
    setOverrunSnoozeExtraMin(0);
    overrunNotifiedTaskRef.current = null;
    animTokenRef.current += 1;
    animBusyRef.current = false;
    resetPointerDrag();
  }, [activeTask?.id, resetPointerDrag]);

  useEffect(() => {
    return () => {
      animTokenRef.current += 1;
    };
  }, []);

  // Safety net: clear stuck touch drag whenever Android steals focus, blurs window, or backgrounds app
  useEffect(() => {
    const clearStuck = () => resetPointerDrag();
    window.addEventListener('blur', clearStuck);
    document.addEventListener('visibilitychange', clearStuck);
    return () => {
      window.removeEventListener('blur', clearStuck);
      document.removeEventListener('visibilitychange', clearStuck);
    };
  }, [resetPointerDrag]);

  // Stealth Mode fullscreen is now enforced globally in App.tsx across the ENTIRE app.

  const isGestureLocked = useCallback(() => {
    if (!animBusyRef.current) return false;
    // Watchdog auto-release prevents a permanently frozen swipe lock on slow/interrupted Android animations
    if (Date.now() - animBusySinceRef.current > 1800) {
      animBusyRef.current = false;
      return false;
    }
    return true;
  }, []);

  const triggerAnimatedDone = useCallback(async () => {
    if (!activeTask || isGestureLocked()) return;
    const targetId = activeTask.id;
    const token = ++animTokenRef.current;
    resetPointerDrag();
    animBusyRef.current = true;
    animBusySinceRef.current = Date.now();
    try {
      setExitAnim('done');
      await new Promise((r) => setTimeout(r, 420));
      if (token !== animTokenRef.current || activeTaskIdRef.current !== targetId) return;
      setExitAnim(null);
      setAwaitingAiTransition(true);
      await swipeRightDone();
    } finally {
      if (token === animTokenRef.current) {
        setAwaitingAiTransition(false);
        setExitAnim(null);
        resetPointerDrag();
        animBusyRef.current = false;
      }
    }
  }, [activeTask, isGestureLocked, swipeRightDone, resetPointerDrag]);

  const triggerAnimatedVoid = useCallback(async () => {
    if (!activeTask || isGestureLocked()) return;
    const targetId = activeTask.id;
    const token = ++animTokenRef.current;
    resetPointerDrag();
    if (isCriticalDescendant(activeTask, tasks)) {
      animBusyRef.current = true;
      animBusySinceRef.current = Date.now();
      try {
        const res = await swipeLeftVoid();
        if (res === 'redline_blocked') {
          setRedlineSpitback(true);
          await new Promise((r) => setTimeout(r, 820));
          if (token === animTokenRef.current) setRedlineSpitback(false);
        }
      } finally {
        if (token === animTokenRef.current) {
          resetPointerDrag();
          animBusyRef.current = false;
        }
      }
      return;
    }
    animBusyRef.current = true;
    animBusySinceRef.current = Date.now();
    try {
      setExitAnim('void');
      await new Promise((r) => setTimeout(r, 450));
      if (token !== animTokenRef.current || activeTaskIdRef.current !== targetId) return;
      await swipeLeftVoid();
    } finally {
      if (token === animTokenRef.current) {
        setExitAnim(null);
        resetPointerDrag();
        animBusyRef.current = false;
      }
    }
  }, [activeTask, tasks, isGestureLocked, swipeLeftVoid, resetPointerDrag]);

  const triggerAnimatedShred = useCallback(async () => {
    if (!activeTask || isGestureLocked()) return;
    const targetId = activeTask.id;
    const token = ++animTokenRef.current;
    resetPointerDrag();
    animBusyRef.current = true;
    animBusySinceRef.current = Date.now();
    try {
      setExitAnim('shred');
      await new Promise((r) => setTimeout(r, 520));
      if (token !== animTokenRef.current || activeTaskIdRef.current !== targetId) return;
      if (!isOfflineDumbMode) {
        setAwaitingAiTransition(true);
      }
      await swipeDownShred();
    } finally {
      if (token === animTokenRef.current) {
        setAwaitingAiTransition(false);
        setExitAnim(null);
        resetPointerDrag();
        animBusyRef.current = false;
      }
    }
  }, [activeTask, isOfflineDumbMode, isGestureLocked, swipeDownShred, resetPointerDrag]);

  // Escape & cleanup for Timer Stop modal
  useEffect(() => {
    if (!pendingTimerCheck) {
      voiceStt.stop();
      setReportListening(false);
      return;
    }
    setZombieMinValue(Math.min(45, pendingTimerCheck.elapsedMinutes));
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dismissTimerCheck();
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [pendingTimerCheck, dismissTimerCheck]);

  // Timestamp-backed live tick (sleep-safe, runs 1s when ticking, 30s only when reminders exist, 0 when idle)
  useEffect(() => {
    const syncNow = () => setNowMs(Date.now());
    syncNow();
    const isRunning = Boolean(activeTimer && !isTimerPaused);
    const hasReminders = reminders.length > 0;
    const id = isRunning
      ? setInterval(syncNow, 1000)
      : hasReminders
        ? setInterval(syncNow, 30_000)
        : null;
    window.addEventListener('focus', syncNow);
    document.addEventListener('visibilitychange', syncNow);
    return () => {
      if (id) clearInterval(id);
      window.removeEventListener('focus', syncNow);
      document.removeEventListener('visibilitychange', syncNow);
    };
  }, [activeTimer?.id, isTimerPaused, reminders.length]);

  const nextSoonReminder = (() => {
    let soonest: (typeof reminders)[number] | null = null;
    for (const r of reminders) {
      const diff = r.triggerAtMs - nowMs;
      if (diff > 0 && diff <= 2 * 60 * 60_000) {
        if (!soonest || r.triggerAtMs < soonest.triggerAtMs) soonest = r;
      }
    }
    return soonest;
  })();

  const shredDepth = activeTask ? getAncestorTitles(activeTask, tasks).length : 0;

  const totalTaskElapsedMs = calcTaskAccumulatedWorkMs({
    taskId: activeTask?.id ?? null,
    sessionId: activeTask?.sessionId ?? activeSessionId,
    timerSessions,
    activeTimerId,
    nowMs,
  });
  const baseOverrunMin = activeTask
    ? calcTaskOverrunThresholdMinutes(activeTask.estimatedMinutes)
    : Infinity;
  const overrunThresholdMin = baseOverrunMin + overrunSnoozeExtraMin;
  const elapsedMinutesFloor = Math.floor(totalTaskElapsedMs / 60_000);
  const showSoftOverrunNudge = Boolean(
    activeTask &&
      activeTimer &&
      !isTimerPaused &&
      !pendingTimerCheck &&
      totalTaskElapsedMs >= overrunThresholdMin * 60_000
  );

  // Send ONE silent OS notification per task when backgrounded past its soft overrun threshold
  useEffect(() => {
    if (!activeTask || !showSoftOverrunNudge) return;
    if (overrunNotifiedTaskRef.current === activeTask.id) return;
    if (typeof document === 'undefined' || document.visibilityState === 'visible') return;
    if (!settings.breakEndNudgeEnabled && !settings.silentStandbyPingEnabled) return;
    overrunNotifiedTaskRef.current = activeTask.id;
    void platformBridge.notifyTaskOverrun?.(
      'VoidCat',
      translate(lang, 'tunnel.overrunNotifBody', {
        title: activeTask.title,
        elapsed: elapsedMinutesFloor,
        est: activeTask.estimatedMinutes,
      })
    );
  }, [
    activeTask,
    showSoftOverrunNudge,
    elapsedMinutesFloor,
    settings.breakEndNudgeEnabled,
    settings.silentStandbyPingEnabled,
    lang,
  ]);
  const isPomodoro = settings.timerMode === 'pomodoro';
  const pomodoroTargetMs =
    ((settings.pomodoroConfig?.workMinutes ?? 25) + pomodoroExtraMinutes) * 60_000;
  const safePomodoroBaselineMs = resolveSafePomodoroBaselineMs(
    totalTaskElapsedMs,
    pomodoroCycleBaselineMs
  );
  const pomodoroCycleElapsedMs = Math.max(0, totalTaskElapsedMs - safePomodoroBaselineMs);
  const pomodoroRemainingMs = Math.max(0, pomodoroTargetMs - pomodoroCycleElapsedMs);

  // Auto-open block check when a running Classic Pomodoro work block hits 00:00
  useEffect(() => {
    if (!activeTimer || pomodoroRemainingMs > 0) {
      if (pomodoroAutoTriggeredRef.current && (!activeTimer || pomodoroAutoTriggeredRef.current === activeTimer.id)) {
        pomodoroAutoTriggeredRef.current = null;
      }
      return;
    }
    if (
      isPomodoro &&
      activeTimer &&
      !isTimerPaused &&
      pomodoroRemainingMs === 0 &&
      !pendingTimerCheck &&
      pomodoroAutoTriggeredRef.current !== activeTimer.id
    ) {
      pomodoroAutoTriggeredRef.current = activeTimer.id;
      platformBridge.cancelTimedNotification?.('voidcat-pomodoro-end');
      playVoidSoundCue(settings.soundEffectsEnabled, 'break_end');
      if (settings.breakEndNudgeEnabled) {
        const notifyPomo = platformBridge.notifyPomodoroEnded ?? platformBridge.notifyBreakEnded;
        void notifyPomo.call(
          platformBridge,
          'VoidCat',
          buildDynamicNotificationBody({
            kind: 'work_block_ended',
            lang,
            taskTitle: activeTask?.title,
            minutes: (settings.pomodoroConfig?.workMinutes ?? 25) + pomodoroExtraMinutes,
          }),
          { skipInAppChime: settings.soundEffectsEnabled }
        );
      }
      void stopAndLogWorkTimer();
    }
  }, [
    isPomodoro,
    activeTimer,
    isTimerPaused,
    pomodoroRemainingMs,
    pendingTimerCheck,
    settings.breakEndNudgeEnabled,
    settings.soundEffectsEnabled,
    settings.pomodoroConfig?.workMinutes,
    pomodoroExtraMinutes,
    activeTask?.title,
    lang,
    stopAndLogWorkTimer,
  ]);

  // Desktop keyboard shortcuts (Space, ArrowRight, ArrowLeft, ArrowDown)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (
        pendingTimerCheck ||
        criticalRemoveOpen ||
        editingCard ||
        catPopupOpen ||
        settingsOpen ||
        privacyModalOpen ||
        skyOverlayOpen ||
        tourActive
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        void toggleWorkTimer();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        void triggerAnimatedDone();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        void triggerAnimatedVoid();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        void triggerAnimatedShred();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    catPopupOpen,
    criticalRemoveOpen,
    editingCard,
    pendingTimerCheck,
    privacyModalOpen,
    settingsOpen,
    skyOverlayOpen,
    tourActive,
    triggerAnimatedDone,
    triggerAnimatedShred,
    triggerAnimatedVoid,
    toggleWorkTimer,
  ]);

  // Neutral factual paused-timer notice: >=5 continuous idle minutes after stopped timer (never after break/re-entry)
  const pausedSinceStoppedMin = calcPausedTimerIdleMinutes({
    activeTaskId: activeTask?.id,
    activeTaskShownAt: activeTask?.shownOnScreenAt ?? null,
    activeSessionId,
    hasActiveWorkTimer: Boolean(activeTimer),
    hasActiveRestTimer: Boolean(activeRestTimerId),
    timerSessions,
    lastActiveInteractionAt,
    nowMs,
  });
  const showHoardingNudge = pausedSinceStoppedMin >= 5;

  const beginDragGesture = useCallback(
    (x: number, y: number, id: number | 'touch', target: EventTarget | null) => {
      if (isGestureLocked() || editingCardRef.current || !activeTaskRef.current) return;
      if ((target as HTMLElement | null)?.closest?.('button, input, textarea, select')) return;
      // Auto-heal stale gestures (>2.5s) or interrupted pointer IDs instead of locking forever!
      pointerStart.current = { x, y, time: Date.now(), pointerId: id };
      lastCoordsRef.current = { x, y };
      axisLockRef.current = null;
      movedRef.current = false;
      dragIntentRef.current = null;
      setDragIntentState(null);
    },
    [isGestureLocked]
  );

  const updateDragGesture = useCallback(
    (x: number, y: number, id: number | 'touch'): boolean => {
      const start = pointerStart.current;
      if (!start || start.pointerId !== id || isGestureLocked()) return false;
      lastCoordsRef.current = { x, y };
      const rawDx = x - start.x;
      const rawDy = y - start.y;
      const absX = Math.abs(rawDx);
      const absY = Math.abs(rawDy);

      if (!axisLockRef.current && Math.hypot(rawDx, rawDy) > 8) {
        movedRef.current = true;
        axisLockRef.current = absX >= absY * 0.9 ? 'h' : rawDy > 0 ? 'v' : 'h';
      } else if (Math.hypot(rawDx, rawDy) > 8) {
        movedRef.current = true;
      }

      const dx = axisLockRef.current === 'v' ? 0 : Math.max(-200, Math.min(200, rawDx));
      const dy = axisLockRef.current === 'h' ? 0 : Math.max(0, Math.min(165, rawDy));

      if (dragRafRef.current !== null) cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = requestAnimationFrame(() => {
        dragRafRef.current = null;
        applyDirectCardTransform(dx, dy, true);
      });

      const nextIntent: 'done' | 'void' | 'redline' | 'shred' | null =
        axisLockRef.current === 'h'
          ? dx > 34
            ? 'done'
            : dx < -34
              ? isCurrentCriticalRef.current
                ? 'redline'
                : 'void'
              : null
          : axisLockRef.current === 'v' && dy > 36
            ? 'shred'
            : null;
      if (nextIntent !== dragIntentRef.current) {
        dragIntentRef.current = nextIntent;
        setDragIntentState(nextIntent);
      }
      return movedRef.current;
    },
    [applyDirectCardTransform, isGestureLocked]
  );

  const commitSwipeGesture = useCallback(
    async (endX: number, endY: number) => {
      const start = pointerStart.current;
      if (!start) return;
      const dx = endX - start.x;
      const dy = endY - start.y;
      const dt = Math.max(16, Date.now() - start.time);
      const lock = axisLockRef.current;
      const didMove = movedRef.current;
      resetPointerDrag();

      const action = classifyCardSwipeGesture({ dx, dy, dtMs: dt, axisLock: lock });
      if (action === 'done') {
        await triggerAnimatedDone();
        return;
      }
      if (action === 'void') {
        await triggerAnimatedVoid();
        return;
      }
      if (action === 'shred') {
        await triggerAnimatedShred();
        return;
      }
      if (!didMove) {
        await toggleWorkTimer();
      }
    },
    [resetPointerDrag, triggerAnimatedDone, triggerAnimatedVoid, triggerAnimatedShred, toggleWorkTimer]
  );

  // Window-scoped pointer + non-passive touch listeners so drags never drop off-card or freeze on Android WebView
  useEffect(() => {
    const onWinPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' && Date.now() - lastTouchGestureAtRef.current < 500) return;
      updateDragGesture(e.clientX, e.clientY, e.pointerId);
    };
    const onWinPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch' && Date.now() - lastTouchGestureAtRef.current < 500) return;
      const start = pointerStart.current;
      if (!start || start.pointerId !== e.pointerId) return;
      void commitSwipeGesture(e.clientX, e.clientY);
    };
    const onWinPointerCancel = (e: PointerEvent) => {
      const start = pointerStart.current;
      if (!start || start.pointerId !== e.pointerId) return;
      // Always cancel interrupted OS gestures (back swipe, notification shade, incoming call)
      resetPointerDrag();
    };
    const onWinTouchMove = (e: TouchEvent) => {
      const start = pointerStart.current;
      if (!start || start.pointerId !== 'touch') return;
      const t = e.touches[0];
      if (!t) return;
      lastTouchGestureAtRef.current = Date.now();
      const draggingNow = updateDragGesture(t.clientX, t.clientY, 'touch');
      if (draggingNow && e.cancelable) {
        e.preventDefault();
      }
    };
    const onWinTouchEnd = (e: TouchEvent) => {
      const start = pointerStart.current;
      if (!start || start.pointerId !== 'touch') return;
      if (e.touches.length > 0) return;
      lastTouchGestureAtRef.current = Date.now();
      const t = e.changedTouches[0];
      void commitSwipeGesture(t ? t.clientX : lastCoordsRef.current.x, t ? t.clientY : lastCoordsRef.current.y);
    };
    const onWinTouchCancel = () => {
      const start = pointerStart.current;
      if (!start || start.pointerId !== 'touch') return;
      lastTouchGestureAtRef.current = Date.now();
      resetPointerDrag();
    };

    window.addEventListener('pointermove', onWinPointerMove);
    window.addEventListener('pointerup', onWinPointerUp);
    window.addEventListener('pointercancel', onWinPointerCancel);
    window.addEventListener('touchmove', onWinTouchMove, { passive: false });
    window.addEventListener('touchend', onWinTouchEnd);
    window.addEventListener('touchcancel', onWinTouchCancel);
    return () => {
      window.removeEventListener('pointermove', onWinPointerMove);
      window.removeEventListener('pointerup', onWinPointerUp);
      window.removeEventListener('pointercancel', onWinPointerCancel);
      window.removeEventListener('touchmove', onWinTouchMove);
      window.removeEventListener('touchend', onWinTouchEnd);
      window.removeEventListener('touchcancel', onWinTouchCancel);
    };
  }, [updateDragGesture, commitSwipeGesture, resetPointerDrag]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    if (e.button !== 0) return;
    beginDragGesture(e.clientX, e.clientY, e.pointerId, e.target);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    lastTouchGestureAtRef.current = Date.now();
    const t = e.touches[0];
    beginDragGesture(t.clientX, t.clientY, 'touch', e.target);
  };

  const dragIntent = dragIntentState;

  const copyPayload = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const toggleReportVoice = () => {
    setReportSttError(null);
    if (reportListening) {
      voiceStt.stop();
      setReportListening(false);
      setReportVoiceLevel(0);
      return;
    }
    voiceStt.start({
      lang,
      initialText: reportText,
      onChunk: (txt) => setReportText(txt),
      onError: (err) => setReportSttError(err),
      onStateChange: (active) => {
        setReportListening(active);
        if (!active) setReportVoiceLevel(0);
      },
      onLevel: (lvl) => setReportVoiceLevel(lvl),
    });
  };

  const handleSaveInlineEdit = async () => {
    if (!activeTask) return;
    const clampedMin = Math.min(240, Math.max(1, Math.round(editMinValue || activeTask.estimatedMinutes)));
    await quickEditActiveTask(editTitleDraft.trim() || activeTask.title, clampedMin, {
      priority: editPriorityDraft,
      microNote: editNoteDraft,
    });
    setEditingCard(false);
  };

  const displayedTimerText = isPomodoro
    ? formatTimerMMSS(pomodoroRemainingMs)
    : formatTimerMMSS(totalTaskElapsedMs);
  const canStepPomodoroBack =
    isPomodoro &&
    (Boolean(activeTimer) || pomodoroCycleElapsedMs > 0 || pomodoroCompletedCycles > 0);

  return (
    <main className="min-h-[100dvh] w-full overflow-x-clip flex flex-col items-center justify-between px-3 sm:px-5 pt-16 pb-8 [@media(max-height:500px)]:pt-14 [@media(max-height:500px)]:pb-4">
      {/* Top Zone: Clickable Timestamp / Pomodoro Timer (+ Classic Pomodoro Phase Step Arrows) */}
      <div className="w-full max-w-xl flex flex-col items-center pt-4">
        <div dir="ltr" className="flex items-center justify-center gap-2 sm:gap-3">
          {isPomodoro && !stealth && (
            <button
              type="button"
              data-testid="pomodoro-prev-btn"
              disabled={!canStepPomodoroBack}
              onClick={() => void stepPomodoroPhase('prev')}
              aria-label={translate(lang, 'tunnel.pomodoroPrevPhase')}
              title={translate(lang, 'tunnel.pomodoroPrevPhase')}
              className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[var(--vc-text-faint)] hover:text-[var(--vc-text)] hover:bg-[var(--vc-surface)] disabled:opacity-25 transition-colors"
            >
              <ChevronLeft className="w-5 h-5" strokeWidth={1.8} />
            </button>
          )}

          <button
            type="button"
            dir="ltr"
            data-testid="work-timer-display"
            onClick={() => {
              void toggleWorkTimer();
            }}
            aria-label={translate(
              lang,
              activeTimer
                ? isTimerPaused
                  ? 'tunnel.resumeTimer'
                  : 'tunnel.pauseTimer'
                : 'tunnel.tapToStart'
            )}
            className={`font-timer text-4xl sm:text-5xl font-medium tracking-tight transition-colors rounded-2xl px-4 py-1 hover:bg-[var(--vc-surface)]/70 ${
              activeTimer
                ? isTimerPaused
                  ? 'text-[var(--vc-text-muted)]'
                  : 'text-[var(--vc-amber)]'
                : 'text-[var(--vc-text-muted)]'
            }`}
          >
            {displayedTimerText}
          </button>

          {isPomodoro && !stealth && (
            <button
              type="button"
              data-testid="pomodoro-next-btn"
              onClick={() => void stepPomodoroPhase('next')}
              aria-label={translate(lang, 'tunnel.pomodoroNextPhase')}
              title={translate(lang, 'tunnel.pomodoroNextPhase')}
              className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[var(--vc-text-faint)] hover:text-[var(--vc-text)] hover:bg-[var(--vc-surface)] transition-colors"
            >
              <ChevronRight className="w-5 h-5" strokeWidth={1.8} />
            </button>
          )}
        </div>

        {activeTimer ? (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              data-testid="timer-pause-resume-btn"
              onClick={() => void (isTimerPaused ? resumeWorkTimer() : pauseWorkTimer())}
              className="vc-btn min-h-[38px] px-3.5 rounded-xl text-xs flex items-center gap-1.5"
            >
              {isTimerPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              <span>
                {translate(lang, isTimerPaused ? 'tunnel.resumeTimer' : 'tunnel.pauseTimer')}
              </span>
            </button>
            {isPomodoro && pomodoroRemainingMs === 0 && (
              <button
                type="button"
                data-testid="pomodoro-extend-btn"
                onClick={() => extendPomodoroMinutes(5)}
                className="vc-btn min-h-[38px] px-3 rounded-xl text-xs text-[var(--vc-amber)] flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{translate(lang, 'tunnel.extendPomodoro')}</span>
              </button>
            )}
            <button
              type="button"
              data-testid="timer-end-block-btn"
              onClick={() => void stopAndLogWorkTimer()}
              className="vc-btn min-h-[38px] px-3.5 rounded-xl text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] flex items-center gap-1.5"
            >
              <Square className="w-3 h-3" />
              <span>{translate(lang, 'tunnel.endBlockLog')}</span>
            </button>
          </div>
        ) : (
          !stealth && (
            <p className="mt-2 text-xs text-[var(--vc-text-faint)]">
              {isPomodoro
                ? translate(lang, 'tunnel.pomodoroReady', {
                    cycle: pomodoroCompletedCycles + 1,
                  })
                : translate(lang, 'tunnel.tapToStart')}
            </p>
          )
        )}

        {showSoftOverrunNudge && activeTask && !stealth && (
          <div
            data-testid="timer-overrun-nudge"
            className="mt-2 inline-flex items-center gap-1.5 text-xs text-[var(--vc-amber)]/90"
          >
            <span>
              {translate(lang, 'tunnel.overrunHint', {
                elapsed: elapsedMinutesFloor,
                est: activeTask.estimatedMinutes,
              })}
            </span>
            <button
              type="button"
              data-testid="timer-overrun-dismiss-btn"
              onClick={() => setOverrunSnoozeExtraMin((v) => v + 15)}
              aria-label={translate(lang, 'hud.close')}
              title={translate(lang, 'hud.close')}
              className="min-h-[24px] min-w-[24px] inline-flex items-center justify-center rounded-md text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {isOfflineDumbMode && !stealth && (
          <p className="mt-2 text-xs text-[var(--vc-amber)]">
            {translate(lang, 'tunnel.offlineBadge')}
          </p>
        )}

        {nextSoonReminder && !stealth && (
          <p
            data-testid="tunnel-upcoming-reminder"
            className="mt-2 inline-flex items-center gap-1.5 max-w-xs overflow-hidden text-xs text-[var(--vc-text-faint)]"
          >
            <span dir="ltr" className="font-timer shrink-0">
              {formatTimeByClockFormat(
                new Date(nextSoonReminder.triggerAtMs).getHours(),
                new Date(nextSoonReminder.triggerAtMs).getMinutes(),
                settings.clockFormat ?? '24h',
                lang
              )}
            </span>
            <span aria-hidden="true" className="shrink-0">·</span>
            <span dir="auto" className="min-w-0 truncate">{nextSoonReminder.text}</span>
          </p>
        )}
      </div>

      {/* Center Zone: Strictly ONE Task Card (+ Optional Non-Destructive RestPrompt Banner) */}
      <div className="w-full max-w-xl flex flex-col items-center my-6">
        {currentStation === 'rest_prompt' && pendingRestOffer && (
          <div
            data-testid="rest-prompt-banner"
            className="w-full mb-4 rounded-2xl border border-[var(--vc-amber)]/45 bg-[var(--vc-surface)] p-4 space-y-3 text-sm"
          >
            {pendingRestOffer.effortRecognition && (
              <p className="text-[var(--vc-text)] font-medium break-words [overflow-wrap:anywhere]">
                {pendingRestOffer.effortRecognition}
              </p>
            )}
            <p className="text-xs text-[var(--vc-text-muted)] leading-6 break-words [overflow-wrap:anywhere]">
              {pendingRestOffer.biologicalNote ?? translate(lang, 'restPrompt.swipeInstruction')}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <div className="flex items-center gap-2 text-xs text-[var(--vc-text-muted)]">
                <NumericStepper
                  value={pendingRestOffer.suggestedMinutes}
                  onChange={(nextMin) => updatePendingRestMinutes(nextMin)}
                  min={1}
                  max={90}
                  maxDigits={2}
                  unit={translate(lang, 'restPrompt.minutesLabel')}
                  ariaLabel={translate(lang, 'restPrompt.minutesLabel')}
                  testId="rest-prompt-min-input"
                  compact
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="rest-prompt-start-keep-btn"
                  onClick={() => void startRestKeepingActiveTask()}
                  className="vc-btn vc-btn-primary min-h-[40px] px-3.5 rounded-xl text-xs font-medium"
                >
                  {translate(
                    lang,
                    activeTask ? 'restPrompt.startKeepTask' : 'restPrompt.startOnly'
                  )}
                </button>
                {activeTask && (
                  <button
                    type="button"
                    data-testid="rest-prompt-finish-and-rest-btn"
                    onClick={() => void finishTaskAndStartRest()}
                    className="vc-btn min-h-[40px] px-3.5 rounded-xl text-xs border-[var(--vc-done)]/55 text-[var(--vc-done)]"
                  >
                    {translate(lang, 'restPrompt.finishAndRest')}
                  </button>
                )}
                <button
                  type="button"
                  data-testid="rest-prompt-skip-btn"
                  onClick={skipRestOffer}
                  className="text-xs text-[var(--vc-text-faint)] hover:text-[var(--vc-text)] min-h-[40px] px-2"
                >
                  {translate(lang, 'restPrompt.skipRest')}
                </button>
              </div>
            </div>
          </div>
        )}

        {(awaitingAiTransition || (!activeTask && isAiBusy)) && (
          <div
            data-testid="tunnel-ai-transition-card"
            className="w-full rounded-3xl border border-[var(--vc-border)] bg-[var(--vc-surface)] py-10 px-6 flex flex-col items-center justify-center gap-3 text-center vc-card-enter"
          >
            <VoidCatAvatar state="thinking" size={112} />
            <p className="text-xs text-[var(--vc-text-muted)]">
              {translate(lang, 'hud.aiConnecting')}
            </p>
          </div>
        )}

        {activeTask && !awaitingAiTransition && (
          <div className="relative w-full">
            {/* Multi-Ring Obsidian Black Hole Portal on left edge during drag-left, Void suck, or CRITICAL Spit-Back */}
            {(exitAnim === 'void' || redlineSpitback || dragIntent === 'void' || dragIntent === 'redline') && (
              <div
                aria-hidden="true"
                data-testid={redlineSpitback ? 'blackhole-spitback-vortex' : 'blackhole-vortex'}
                className={`pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 -ml-7 z-20 w-32 h-32 flex items-center justify-center ${
                  redlineSpitback ? 'vc-vortex-spit-pulse' : 'vc-vortex-appear'
                }`}
              >
                {/* Outer accretion ring */}
                <div
                  className={`vc-vortex-spin absolute inset-0 rounded-full border-2 border-dashed ${
                    redlineSpitback || dragIntent === 'redline'
                      ? 'border-[var(--vc-redline)]'
                      : 'border-[var(--vc-border-strong)]'
                  }`}
                />
                {/* Mid gravitational ring */}
                <div
                  className={`absolute inset-3 rounded-full border ${
                    redlineSpitback || dragIntent === 'redline'
                      ? 'border-[var(--vc-redline)]/70'
                      : 'border-[var(--vc-border-strong)]/60'
                  }`}
                  style={{
                    background:
                      redlineSpitback || dragIntent === 'redline'
                        ? 'radial-gradient(circle at center, var(--vc-vortex-core) 44%, color-mix(in srgb, var(--vc-redline) 28%, transparent) 72%, transparent 100%)'
                        : 'radial-gradient(circle at center, var(--vc-vortex-core) 48%, rgba(0,0,0,0.52) 74%, transparent 100%)',
                  }}
                />
                {/* Obsidian event horizon core */}
                <div
                  className="relative w-14 h-14 rounded-full border border-black/80 flex items-center justify-center"
                  style={{
                    background: 'radial-gradient(circle at center, #000000 66%, var(--vc-vortex-core) 100%)',
                  }}
                >
                  {(redlineSpitback || dragIntent === 'redline') && (
                    <ShieldAlert className="w-5 h-5 text-[var(--vc-redline)]" />
                  )}
                </div>
              </div>
            )}

            {/* Calm Emerald Completion Seal Crest with SVG stroke-draw checkmark */}
            {exitAnim === 'done' && (
              <div
                aria-hidden="true"
                data-testid="done-check-crest"
                className="vc-done-check-pop pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
              >
                <div className="w-16 h-16 rounded-full border-2 border-[var(--vc-done)] bg-[var(--vc-surface)] flex items-center justify-center shadow-lg">
                  <motion.svg
                    viewBox="0 0 28 28"
                    className="w-8 h-8 text-[var(--vc-done)]"
                    fill="none"
                  >
                    <motion.path
                      d="M6.5 14.5L11.8 19.5L21.5 9"
                      stroke="currentColor"
                      strokeWidth="2.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      initial={{ pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                    />
                  </motion.svg>
                </div>
              </div>
            )}

            {/* 3-Slice Real-Content Fracture Shredder Overlay (matches AI's 3 sequential micro-steps) */}
            {exitAnim === 'shred' ? (
              <div
                data-testid="shred-3slice-overlay"
                className="relative w-full min-h-[196px]"
                aria-hidden="true"
              >
                {[
                  {
                    clip: 'inset(0 66.66% 0 0 round 24px 0 0 24px)',
                    delay: '0ms',
                    splitX: '-7px',
                    rot: '-3.2deg',
                    x: '-18px',
                  },
                  {
                    clip: 'inset(0 33.33% 0 33.33%)',
                    delay: '55ms',
                    splitX: '0px',
                    rot: '1.1deg',
                    x: '2px',
                  },
                  {
                    clip: 'inset(0 0 0 66.66% round 0 24px 24px 0)',
                    delay: '110ms',
                    splitX: '7px',
                    rot: '3.4deg',
                    x: '20px',
                  },
                ].map((slice, i) => (
                  <div
                    key={i}
                    style={
                      {
                        clipPath: slice.clip,
                        '--strip-delay': slice.delay,
                        '--strip-split-x': slice.splitX,
                        '--strip-rot': slice.rot,
                        '--strip-x': slice.x,
                      } as React.CSSProperties
                    }
                    className="vc-shred-strip absolute inset-0 rounded-3xl border border-[var(--vc-amber)]/65 bg-[var(--vc-surface)] p-6 sm:p-9 flex flex-col justify-between overflow-hidden"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-[var(--vc-text-faint)]">
                      <span className="truncate">
                        {translate(lang, 'tunnel.estMinutes', { min: activeTask.estimatedMinutes })}
                      </span>
                      <Scissors className="w-3.5 h-3.5 text-[var(--vc-amber)] shrink-0" />
                    </div>
                    <h1 className="text-xl sm:text-2xl font-semibold text-[var(--vc-text)] leading-relaxed break-words [overflow-wrap:anywhere] line-clamp-3">
                      {activeTask.title}
                    </h1>
                    {activeTask.microNote ? (
                      <p className="text-xs text-[var(--vc-text-muted)] line-clamp-1">
                        {activeTask.microNote}
                      </p>
                    ) : (
                      <div className="h-3 border-t border-[var(--vc-border)]/70" />
                    )}
                  </div>
                ))}
                {/* Brief amber cut-seam hairlines at 1/3 and 2/3 */}
                <div
                  className="vc-shred-cut-line pointer-events-none absolute top-0 bottom-0 left-1/3 w-px bg-[var(--vc-amber)]"
                />
                <div
                  className="vc-shred-cut-line pointer-events-none absolute top-0 bottom-0 left-2/3 w-px bg-[var(--vc-amber)]"
                  style={{ animationDelay: '45ms' }}
                />
              </div>
            ) : (
              <motion.div
                key={activeTask.id}
                initial={{ opacity: 0, y: 14, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ type: 'spring', stiffness: 400, damping: 32, mass: 0.85 }}
                className="w-full"
              >
              <div
                ref={cardElRef}
                data-testid="active-task-card"
                onPointerDown={handlePointerDown}
                onTouchStart={handleTouchStart}
                style={{
                  touchAction: editingCard ? 'auto' : 'none',
                  transition:
                    'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), border-color 160ms ease, background-color 160ms ease',
                }}
                className={`relative w-full select-none cursor-pointer rounded-3xl border p-6 sm:p-9 bg-[var(--vc-surface)] ${
                  redlineSpitback ? 'vc-card-spitback border-[var(--vc-redline)]' : ''
                } ${
                  exitAnim === 'done'
                    ? 'vc-card-done-seal border-[var(--vc-done)] bg-[var(--vc-done-subtle)]'
                    : exitAnim === 'void'
                    ? 'vc-card-void-suck border-[var(--vc-border-strong)]'
                    : dragIntent === 'done'
                    ? 'border-[var(--vc-done)] bg-[var(--vc-done-subtle)]'
                    : dragIntent === 'void' || dragIntent === 'redline'
                    ? 'border-[var(--vc-redline)] bg-[var(--vc-redline-subtle)]'
                    : dragIntent === 'shred'
                    ? 'border-[var(--vc-amber)] bg-[var(--vc-amber-subtle)]'
                    : 'border-[var(--vc-border-strong)]'
                }`}
              >
                {/* Live directional drag cue strip */}
                {dragIntent && !exitAnim && (
                  <div className="mb-3 flex items-center justify-between text-xs font-medium">
                    {dragIntent === 'done' && (
                      <span className="text-[var(--vc-done)] flex items-center gap-1.5">
                        <Check className="w-3.5 h-3.5" />
                        <span>{translate(lang, 'tunnel.dragDone')}</span>
                      </span>
                    )}
                    {dragIntent === 'void' && (
                      <span className="text-[var(--vc-redline)] flex items-center gap-1.5">
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>{translate(lang, 'tunnel.dragVoid')}</span>
                      </span>
                    )}
                    {dragIntent === 'redline' && (
                      <span className="text-[var(--vc-redline)] flex items-center gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>{translate(lang, 'tunnel.dragRedline')}</span>
                      </span>
                    )}
                    {dragIntent === 'shred' && (
                      <span className="text-[var(--vc-amber)] flex items-center gap-1.5">
                        <Scissors className="w-3.5 h-3.5" />
                        <span>{translate(lang, 'tunnel.dragShred')}</span>
                      </span>
                    )}
                  </div>
                )}

                {/* Unboxed typographic metadata + subtle inline Edit corner trigger (hidden in Stealth Mode) */}
                {!stealth && (
                  <div className="flex items-center justify-between gap-3 text-xs text-[var(--vc-text-faint)] mb-5">
                    <div className="flex items-center gap-2 flex-wrap">
                      {activeTask.priority === 'CRITICAL' && (
                        <>
                          <span className="text-[var(--vc-redline)] font-medium">
                            {translate(lang, 'badges.critical')}
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span>
                        {translate(lang, 'tunnel.estMinutes', { min: activeTask.estimatedMinutes })}
                      </span>
                      {activeTask.chunkOrder !== null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {translate(lang, 'tunnel.shreddedChildLabel', {
                              order: activeTask.chunkOrder,
                            })}
                          </span>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      data-testid="card-inline-edit-btn"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!editingCard) {
                          setEditTitleDraft(activeTask.title);
                          setEditMinValue(activeTask.estimatedMinutes);
                          setEditPriorityDraft(activeTask.priority);
                          setEditNoteDraft(activeTask.microNote ?? '');
                        }
                        setEditingCard((v) => !v);
                      }}
                      aria-label={translate(lang, editingCard ? 'hud.close' : 'catPopup.quickEdit')}
                      title={translate(lang, editingCard ? 'hud.close' : 'catPopup.quickEdit')}
                      className="min-h-[44px] min-w-[44px] -m-2 flex items-center justify-center rounded-xl text-[var(--vc-text-faint)] hover:text-[var(--vc-text)] hover:bg-[var(--vc-bg)] transition-colors"
                    >
                      {editingCard ? <X className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                )}

                {editingCard && !stealth ? (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="space-y-3"
                  >
                    <input
                      type="text"
                      data-testid="card-edit-title-input"
                      aria-label={translate(lang, 'catPopup.quickEdit')}
                      value={editTitleDraft}
                      onChange={(e) => setEditTitleDraft(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] text-base text-[var(--vc-text)] focus:outline-none focus:border-[var(--vc-amber)]"
                    />
                    <input
                      type="text"
                      data-testid="card-edit-micronote-input"
                      maxLength={140}
                      value={editNoteDraft}
                      onChange={(e) => setEditNoteDraft(e.target.value)}
                      placeholder={translate(lang, 'tunnel.microNotePlaceholder')}
                      aria-label={translate(lang, 'tunnel.microNoteLabel')}
                      className="w-full min-h-[40px] px-3.5 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] text-xs text-[var(--vc-text-muted)] placeholder:text-[var(--vc-text-faint)] focus:outline-none focus:border-[var(--vc-amber)]"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2">
                        <NumericStepper
                          value={editMinValue}
                          onChange={(nextMin) => setEditMinValue(nextMin)}
                          min={1}
                          max={240}
                          maxDigits={3}
                          unit={translate(lang, 'restPrompt.minutesLabel')}
                          ariaLabel={translate(lang, 'restPrompt.minutesLabel')}
                          testId="card-edit-min-input"
                          compact
                        />
                        <button
                          type="button"
                          data-testid="card-edit-priority-toggle"
                          onClick={() =>
                            setEditPriorityDraft((p) => (p === 'CRITICAL' ? 'NORMAL' : 'CRITICAL'))
                          }
                          className={`min-h-[36px] px-2.5 rounded-xl border text-xs transition-colors ${
                            editPriorityDraft === 'CRITICAL'
                              ? 'border-[var(--vc-redline)] text-[var(--vc-redline)] bg-[var(--vc-redline)]/10'
                              : 'border-[var(--vc-border)] text-[var(--vc-text-muted)]'
                          }`}
                        >
                          {translate(
                            lang,
                            editPriorityDraft === 'CRITICAL' ? 'badges.critical' : 'badges.normal'
                          )}
                        </button>
                      </div>
                      <button
                        type="button"
                        data-testid="card-edit-save-btn"
                        onClick={() => void handleSaveInlineEdit()}
                        className="vc-btn vc-btn-primary min-h-[40px] px-4 rounded-xl text-xs font-medium"
                      >
                        {translate(lang, 'hud.save')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="min-w-0">
                    <h1
                      style={{ touchAction: 'none' }}
                      className="text-[1.35rem] sm:text-2xl font-semibold text-[var(--vc-text)] leading-relaxed text-balance break-words [overflow-wrap:anywhere]"
                    >
                      {activeTask.title}
                    </h1>
                    {activeTask.microNote && activeTask.microNote.trim().length > 0 && (
                      <p
                        data-testid="card-micronote-display"
                        className="mt-2 text-xs text-[var(--vc-text-muted)] leading-5 line-clamp-2 break-words [overflow-wrap:anywhere]"
                      >
                        {activeTask.microNote}
                      </p>
                    )}
                  </div>
                )}

                {activeTask.copyablePayload && !editingCard && (
                  <div className="mt-5 pt-4 border-t border-[var(--vc-border)] flex items-start justify-between gap-3 min-w-0">
                    <p className="min-w-0 flex-1 text-xs text-[var(--vc-text-muted)] leading-6 whitespace-pre-wrap break-words [overflow-wrap:anywhere] max-h-40 overflow-y-auto">
                      {activeTask.copyablePayload}
                    </p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void copyPayload(activeTask.copyablePayload!);
                      }}
                      className="vc-btn shrink-0 min-h-[40px] px-3 rounded-lg text-xs flex items-center gap-1.5"
                    >
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{translate(lang, copied ? 'hud.copied' : 'hud.copy')}</span>
                    </button>
                  </div>
                )}

                {/* Gentle calm nudge when shredded 3+ layers deep (never blocks recursive shredding) */}
                {!stealth && !editingCard && shredDepth >= 3 && (
                  <p
                    data-testid="card-shred-depth-nudge"
                    className="mt-4 text-xs text-[var(--vc-text-muted)] leading-5"
                  >
                    {translate(lang, 'tunnel.shredDepthNudge', { depth: shredDepth })}
                  </p>
                )}

                {/* Physical-direction matte action triggers (Left = Black Hole, Center = Shred, Right = Done across both LTR & RTL) */}
                {!stealth && !editingCard && (
                  <div
                    dir="ltr"
                    data-testid="card-action-row"
                    className="mt-7 pt-4 border-t border-[var(--vc-border)] flex flex-nowrap items-center justify-between gap-1 sm:gap-2"
                  >
                    <button
                      type="button"
                      data-testid="card-void-btn"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        void triggerAnimatedVoid();
                      }}
                      aria-label={translate(lang, 'hud.void')}
                      className="min-h-[46px] min-w-0 px-2 sm:px-3 rounded-xl text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-redline)] hover:bg-[var(--vc-bg)] flex items-center gap-1 sm:gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                      <span dir="auto" className="truncate">{translate(lang, 'hud.void')}</span>
                    </button>

                    <button
                      type="button"
                      data-testid="card-shred-btn"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        void triggerAnimatedShred();
                      }}
                      aria-label={translate(lang, 'hud.shred')}
                      className="min-h-[46px] min-w-0 px-2 sm:px-3 rounded-xl text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-amber)] hover:bg-[var(--vc-bg)] flex items-center gap-1 sm:gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <ArrowDown className="w-3.5 h-3.5 shrink-0" />
                      <span dir="auto" className="truncate">{translate(lang, 'hud.shred')}</span>
                    </button>

                    <button
                      type="button"
                      data-testid="card-done-btn"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        void triggerAnimatedDone();
                      }}
                      aria-label={translate(lang, 'hud.done')}
                      className="min-h-[46px] min-w-0 px-2 sm:px-3 rounded-xl text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-done)] hover:bg-[var(--vc-bg)] flex items-center gap-1 sm:gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <span dir="auto" className="truncate">{translate(lang, 'hud.done')}</span>
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  </div>
                )}
              </div>
              </motion.div>
            )}
          </div>
        )}

        {/* Critical Spit-Back Banner: Strictly scoped to the exact CRITICAL task dragged left */}
        {showRedlineBanner && (
          <div
            data-testid="redline-blocked-banner"
            className="mt-4 px-2 flex flex-col items-center gap-2.5 text-center max-w-md w-full min-w-0"
          >
            <p className="text-xs text-[var(--vc-redline)] leading-6 break-words [overflow-wrap:anywhere] max-w-full">
              {translate(lang, 'tunnel.criticalBlocked')}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                data-testid="redline-defer-btn"
                onClick={() => openCatPopupTo('defer')}
                className="vc-btn min-h-[38px] px-3.5 rounded-xl text-xs text-[var(--vc-text)] border-[var(--vc-amber)]/45"
              >
                {translate(lang, 'catPopup.criticalDefer')}
              </button>
              <button
                type="button"
                data-testid="redline-force-remove-btn"
                onClick={() => {
                  dismissRedlineBanner();
                  setCriticalRemoveOpen(true);
                }}
                className="vc-btn vc-btn-danger min-h-[38px] px-3.5 rounded-xl text-xs"
              >
                {translate(lang, 'tunnel.removeCriticalBtn')}
              </button>
              <button
                type="button"
                data-testid="redline-dismiss-btn"
                onClick={dismissRedlineBanner}
                aria-label={translate(lang, 'hud.close')}
                className="min-h-[38px] px-2.5 rounded-xl text-xs text-[var(--vc-text-faint)] hover:text-[var(--vc-text)]"
              >
                {translate(lang, 'hud.cancel')}
              </button>
            </div>
          </div>
        )}

        {showHoardingNudge && !stealth && (
          <p
            data-testid="paused-timer-notice"
            className="mt-3 text-xs text-[var(--vc-text-muted)] text-center max-w-md leading-6 break-words [overflow-wrap:anywhere]"
          >
            {translate(lang, 'tunnel.hoardingNudge', { min: pausedSinceStoppedMin })}
          </p>
        )}

        {showScopedDialogue && lastDialogue !== lastAiErrorMessage && (
          <p
            data-testid="under-card-dialogue"
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className="mt-4 text-xs text-[var(--vc-text-muted)] text-center max-w-md leading-6 break-words [overflow-wrap:anywhere]"
          >
            {lastDialogue}
          </p>
        )}
      </div>

      {/* Bottom Zone: Icon-Only Void Pencil Button (Global Undo lives top-center in FixedHud across all stations) */}
      <div className="w-full max-w-xl flex flex-col items-center gap-3">

        <button
          type="button"
          data-testid="zen-cat-btn"
          onClick={() => setCatPopupOpen(true)}
          aria-label={translate(lang, 'tunnel.catButton')}
          title={translate(lang, 'tunnel.catButton')}
          className={`vc-btn relative min-h-[68px] min-w-[76px] px-3 py-1.5 rounded-2xl flex items-center justify-center ${
            stealth ? 'opacity-30 hover:opacity-100' : ''
          }`}
        >
          <VoidCatAvatar variant="full" state="pencil_btn" size={60} />
          {(isAiBusy || isOfflineDumbMode) && (
            <span
              aria-hidden="true"
              className={`absolute top-2 right-2 w-2 h-2 rounded-full ${
                isAiBusy ? 'bg-[var(--vc-amber)] animate-pulse' : 'bg-[var(--vc-text-faint)]'
              }`}
            />
          )}
        </button>
      </div>

      {/* 1-Step Consequence Confirmation Modal for Manual Critical Removal */}
      {criticalRemoveOpen && activeTask && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setCriticalRemoveOpen(false)}
          className="vc-modal-viewport fixed inset-x-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-[3px] p-3 sm:p-4 vc-backdrop-enter"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-full overflow-y-auto rounded-2xl border border-[var(--vc-redline)]/50 bg-[var(--vc-surface)] p-5 sm:p-6 space-y-4 shadow-2xl vc-sheet-enter"
          >
            <h2 className="text-base font-semibold text-[var(--vc-text)]">
              {translate(lang, 'tunnel.removeCriticalTitle')}
            </h2>
            <p className="text-xs text-[var(--vc-text-muted)] leading-6 break-words [overflow-wrap:anywhere]">
              {translate(lang, 'tunnel.removeCriticalBody', { title: activeTask.title })}
            </p>
            <input
              type="text"
              value={criticalRemoveReason}
              aria-label={translate(lang, 'tunnel.removeCriticalReasonPlaceholder')}
              onChange={(e) => setCriticalRemoveReason(e.target.value)}
              placeholder={translate(lang, 'tunnel.removeCriticalReasonPlaceholder')}
              className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] text-xs text-[var(--vc-text)] focus:outline-none focus:border-[var(--vc-amber)]"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCriticalRemoveOpen(false)}
                className="min-h-[42px] px-4 text-xs text-[var(--vc-text-muted)]"
              >
                {translate(lang, 'hud.cancel')}
              </button>
              <button
                type="button"
                data-testid="confirm-force-remove-critical-btn"
                onClick={() => {
                  const r = criticalRemoveReason;
                  setCriticalRemoveOpen(false);
                  setCriticalRemoveReason('');
                  void forceRemoveCriticalTask(r);
                }}
                className="vc-btn vc-btn-danger min-h-[42px] px-4 rounded-xl text-xs font-medium"
              >
                {translate(lang, 'tunnel.removeCriticalConfirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Timer End Block & Log Modal (includes Zombie >180m Sanity Check) */}
      {pendingTimerCheck && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={dismissTimerCheck}
          className="vc-modal-viewport fixed inset-x-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-[3px] p-3 sm:p-4 vc-backdrop-enter"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-full overflow-y-auto rounded-2xl border border-[var(--vc-border)] bg-[var(--vc-surface)] p-5 sm:p-6 space-y-4 shadow-2xl vc-sheet-enter"
          >
            <h2 className="text-base font-semibold text-[var(--vc-text)]">
              {pendingTimerCheck.isZombie
                ? translate(lang, 'timerCheck.zombieTitle', { min: pendingTimerCheck.elapsedMinutes })
                : translate(lang, 'timerCheck.title', { min: pendingTimerCheck.elapsedMinutes })}
            </h2>

            {pendingTimerCheck.isZombie && (
              <div className="space-y-2">
                <p className="text-xs text-[var(--vc-text-muted)]">
                  {translate(lang, 'timerCheck.zombieQuestion')}
                </p>
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--vc-text-muted)]">
                  <span>{translate(lang, 'timerCheck.realMinutesLabel')}</span>
                  <NumericStepper
                    value={zombieMinValue}
                    onChange={(v) => setZombieMinValue(v)}
                    min={0}
                    max={pendingTimerCheck.elapsedMinutes}
                    step={5}
                    maxDigits={3}
                    unit={translate(lang, 'restPrompt.minutesLabel')}
                    ariaLabel={translate(lang, 'timerCheck.realMinutesLabel')}
                    testId="zombie-min-input"
                  />
                </div>
              </div>
            )}

            <div className="space-y-2">
              <p className="text-xs text-[var(--vc-text-muted)] leading-5">
                {translate(lang, 'timerCheck.classQuestion')}
              </p>
              <div className="grid grid-cols-1 min-[340px]:grid-cols-3 gap-2">
                {(['pure_work', 'mixed', 'pure_distraction'] as const).map((cls) => (
                  <button
                    key={cls}
                    type="button"
                    data-testid={`timer-check-class-${cls}`}
                    onClick={() => setReportClass(cls)}
                    className={`min-h-[54px] px-2 py-2 rounded-xl border text-center transition-colors flex flex-col items-center justify-center gap-0.5 ${
                      reportClass === cls
                        ? 'border-[var(--vc-amber)] bg-[var(--vc-amber)]/12 text-[var(--vc-text)] font-medium'
                        : 'border-[var(--vc-border)] bg-[var(--vc-bg)] text-[var(--vc-text-muted)] hover:border-[var(--vc-border-strong)]'
                    }`}
                  >
                    <span className="text-xs leading-4">
                      {translate(
                        lang,
                        cls === 'pure_work'
                          ? 'timerCheck.pureWork'
                          : cls === 'mixed'
                          ? 'timerCheck.mixed'
                          : 'timerCheck.distraction'
                      )}
                    </span>
                    <span className="text-xs text-[var(--vc-text-faint)] leading-3.5 font-normal">
                      {translate(
                        lang,
                        cls === 'pure_work'
                          ? 'timerCheck.pureWorkHint'
                          : cls === 'mixed'
                          ? 'timerCheck.mixedHint'
                          : 'timerCheck.distractionHint'
                      )}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="vc-timer-report-textarea" className="block text-xs text-[var(--vc-text-muted)] leading-5">
                {translate(lang, 'timerCheck.reportHelper')}
              </label>
              <div className="flex items-end gap-2">
                <textarea
                  id="vc-timer-report-textarea"
                  rows={2}
                  value={reportText}
                  onChange={(e) => setReportText(e.target.value)}
                  placeholder={translate(lang, 'timerCheck.reportPlaceholder')}
                  className="flex-1 min-w-0 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] p-3 text-sm text-[var(--vc-text)] focus:outline-none focus:border-[var(--vc-amber)]"
                />
                <button
                  type="button"
                  onClick={toggleReportVoice}
                  aria-label={translate(lang, reportListening ? 'bootDump.micStop' : 'bootDump.micStart')}
                  className={`vc-btn min-h-[46px] min-w-[46px] rounded-xl flex items-center justify-center ${
                    reportListening ? 'border-[var(--vc-amber)] text-[var(--vc-amber)]' : ''
                  }`}
                >
                  {reportListening ? (
                    <VoiceWaveIcon level={reportVoiceLevel} />
                  ) : (
                    <Mic className="w-4 h-4" />
                  )}
                </button>
              </div>
              {reportSttError && (
                <ErrorActionBanner
                  message={reportSttError}
                  errorKind="stt"
                  compact
                  onRetry={toggleReportVoice}
                  onDismiss={() => setReportSttError(null)}
                  testId="timer-report-stt-error"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                data-testid="timer-check-resume-btn"
                onClick={() => {
                  voiceStt.stop();
                  setReportListening(false);
                  void resumeCancelledTimerCheck();
                }}
                className="vc-btn min-h-[42px] px-3.5 rounded-xl text-xs text-[var(--vc-amber)] flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{translate(lang, 'timerCheck.resumeTimer')}</span>
              </button>

              <div className="flex items-center gap-2 ms-auto">
                {isPomodoro && !pendingTimerCheck.isZombie && (
                  <button
                    type="button"
                    data-testid="pomodoro-modal-extend-btn"
                    onClick={() => {
                      extendPomodoroMinutes(5);
                      void resumeCancelledTimerCheck();
                    }}
                    className="vc-btn min-h-[42px] px-3 rounded-xl text-xs text-[var(--vc-amber)] flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{translate(lang, 'tunnel.extendPomodoro')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={dismissTimerCheck}
                  className="min-h-[42px] px-3 text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)]"
                >
                  {translate(lang, 'hud.cancel')}
                </button>
                <button
                  type="button"
                  data-testid="timer-check-submit-btn"
                  onClick={() => {
                    voiceStt.cancel?.();
                    setReportListening(false);
                    setReportVoiceLevel(0);
                    const safeZombie = Math.max(
                      0,
                      Math.min(pendingTimerCheck.elapsedMinutes, Math.round(zombieMinValue || 0))
                    );
                    void submitTimerReport({
                      classification: reportClass,
                      reportText,
                      overrideMinutes: pendingTimerCheck.isZombie ? safeZombie : undefined,
                    });
                    setReportText('');
                    setReportClass('pure_work');
                  }}
                  className="vc-btn vc-btn-primary min-h-[42px] px-5 rounded-xl text-xs font-medium"
                >
                  {translate(lang, 'timerCheck.submit')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
};

export const QueueClearView: React.FC = () => {
  const settings = useVoidCatStore((s) => s.settings);
  const archiveBacklog = useVoidCatStore((s) => s.archiveBacklog);
  const isOfflineDumbMode = useVoidCatStore((s) => s.isOfflineDumbMode);
  const isAiBusy = useVoidCatStore((s) => s.isAiBusy);
  const lastDialogue = useVoidCatStore((s) => s.lastDialogue);
  const lastDialogueTaskId = useVoidCatStore((s) => s.lastDialogueTaskId);
  const lastAiErrorMessage = useVoidCatStore((s) => s.lastAiErrorMessage);
  const lastAiErrorKind = useVoidCatStore((s) => s.lastAiErrorKind);
  const clearLastAiError = useVoidCatStore((s) => s.clearLastAiError);
  const reconnectAI = useVoidCatStore((s) => s.reconnectAI);
  const initiateShutdown = useVoidCatStore((s) => s.initiateShutdown);
  const startFreshDumpFromQueueClear = useVoidCatStore((s) => s.startFreshDumpFromQueueClear);
  const pullBacklogToTunnel = useVoidCatStore((s) => s.pullBacklogToTunnel);
  const requestNextTaskFromAI = useVoidCatStore((s) => s.requestNextTaskFromAI);
  const setSkyOverlayOpen = useVoidCatStore((s) => s.setSkyOverlayOpen);
  const lang = settings.uiLanguage;
  const visibleQueueMessage =
    lastDialogue && lastDialogueTaskId === null
      ? lastDialogue
      : translate(lang, isOfflineDumbMode ? 'queueClear.offlineSubtitle' : 'queueClear.subtitle');

  return (
    <main className="vc-station-scroll overflow-x-clip">
      <div className="my-auto w-full max-w-md flex flex-col items-center text-center min-w-0">
        <VoidCatAvatar state={isAiBusy ? 'thinking' : 'empty_box'} size={156} className="mb-6 vc-landscape-compact-avatar" />
        <h1 className="text-xl font-semibold text-[var(--vc-text)] mb-2 break-words [overflow-wrap:anywhere]">
          {translate(lang, 'queueClear.title')}
        </h1>
        <p
          data-testid="queue-clear-message"
          role="status"
          aria-live="polite"
          className="text-sm text-[var(--vc-text-muted)] leading-7 mb-6 break-words [overflow-wrap:anywhere] max-w-full"
        >
          {visibleQueueMessage}
        </p>

        {lastAiErrorMessage && (
          <ErrorActionBanner
            message={lastAiErrorMessage}
            errorKind={lastAiErrorKind}
            onRetry={() => void (isOfflineDumbMode ? reconnectAI() : requestNextTaskFromAI())}
            onDismiss={clearLastAiError}
            testId="queue-clear-ai-error"
            className="w-full mb-4 text-start"
          />
        )}

        <div className="w-full flex flex-col gap-3">
          {!isOfflineDumbMode && (
            <button
              type="button"
              data-testid="queue-ask-cat-btn"
              disabled={isAiBusy}
              onClick={() => void requestNextTaskFromAI()}
              className="vc-btn vc-btn-primary w-full min-h-[48px] rounded-xl text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4 text-[var(--vc-amber)]" />
              <span>
                {isAiBusy
                  ? translate(lang, 'bootBattery.processing')
                  : translate(lang, 'queueClear.askCatNextBtn')}
              </span>
            </button>
          )}
          <button
            type="button"
            disabled={isAiBusy}
            onClick={() => void initiateShutdown()}
            className="vc-btn w-full min-h-[48px] rounded-xl text-sm font-medium border-[var(--vc-amber)]/60 disabled:opacity-50"
          >
            {translate(lang, 'queueClear.shutdownBtn')}
          </button>
          <button
            type="button"
            onClick={startFreshDumpFromQueueClear}
            className="vc-btn w-full min-h-[48px] rounded-xl text-sm"
          >
            {translate(lang, 'queueClear.newDumpBtn')}
          </button>
          {archiveBacklog.length > 0 && (
            <button
              type="button"
              onClick={() => void pullBacklogToTunnel()}
              className="vc-btn w-full min-h-[48px] rounded-xl text-sm text-[var(--vc-text-muted)]"
            >
              {translate(lang, 'queueClear.pullBacklogBtn')}
            </button>
          )}
          <button
            type="button"
            onClick={() => setSkyOverlayOpen(true)}
            className="mt-2 min-h-[44px] text-xs text-[var(--vc-text-faint)] hover:text-[var(--vc-text-muted)] flex items-center justify-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{translate(lang, 'sky.title')}</span>
          </button>
        </div>
      </div>
    </main>
  );
};

export const UrgeSurfingView: React.FC = () => {
  const settings = useVoidCatStore((s) => s.settings);
  const urgeStartedAt = useVoidCatStore((s) => s.urgeStartedAt);
  const urgeDurationMs = useVoidCatStore((s) => s.urgeDurationMs);
  const urgeTitle = useVoidCatStore((s) => s.urgeTitle);
  const urgeReplacement = useVoidCatStore((s) => s.urgeReplacement);
  const urgeDialogue = useVoidCatStore((s) => s.urgeDialogue);
  const exitUrgeSurfing = useVoidCatStore((s) => s.exitUrgeSurfing);
  const setCatPopupOpen = useVoidCatStore((s) => s.setCatPopupOpen);
  const lang = settings.uiLanguage;

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    let id: ReturnType<typeof setInterval> | undefined;
    const sync = () => {
      const now = Date.now();
      setNowMs(now);
      if (id && urgeStartedAt && now - urgeStartedAt >= urgeDurationMs) {
        clearInterval(id);
        id = undefined;
      }
    };
    const isActive = Boolean(urgeStartedAt && Date.now() - urgeStartedAt < urgeDurationMs);
    setNowMs(Date.now());
    id = isActive ? setInterval(sync, 1000) : undefined;
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      if (id) clearInterval(id);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [urgeStartedAt, urgeDurationMs]);

  const elapsed = urgeStartedAt ? calcElapsedMs(urgeStartedAt, nowMs) : 0;
  const remaining = Math.max(0, urgeDurationMs - elapsed);
  const finished = remaining === 0;

  return (
    <main className="vc-station-scroll overflow-x-clip">
      <div className="my-auto w-full max-w-md flex flex-col items-center text-center min-w-0">
        <VoidCatAvatar state="urge" size={144} className="mb-5 vc-landscape-compact-avatar" />

        <h1 className="text-lg font-semibold text-[var(--vc-text)] mb-2 break-words [overflow-wrap:anywhere] max-w-full">
          {urgeTitle || translate(lang, 'urgeSurfing.title')}
        </h1>
        {urgeDialogue && (
          <p className="text-xs text-[var(--vc-text-muted)] leading-6 mb-5 break-words [overflow-wrap:anywhere] max-w-full">
            {urgeDialogue}
          </p>
        )}

        <div
          dir="ltr"
          data-testid="urge-timer-display"
          className={`font-timer text-5xl font-medium rounded-2xl px-4 py-1.5 mb-6 ${
            finished ? 'text-[var(--vc-done)]' : 'text-[var(--vc-amber)]'
          }`}
        >
          {formatTimerMMSS(remaining)}
        </div>

        {urgeReplacement && urgeReplacement.trim().length > 0 && (
          <div className="w-full rounded-2xl border border-[var(--vc-border)] bg-[var(--vc-surface)] p-5 mb-7 text-start min-w-0">
            <p className="text-xs text-[var(--vc-text-faint)] mb-1.5">
              {translate(lang, 'urgeSurfing.replacementLabel')}
            </p>
            <p className="text-sm leading-7 text-[var(--vc-text)] break-words [overflow-wrap:anywhere]">
              {urgeReplacement}
            </p>
          </div>
        )}

        <div className="w-full flex flex-col gap-3">
          <button
            type="button"
            onClick={() => void exitUrgeSurfing(false)}
            className={`vc-btn w-full min-h-[48px] rounded-xl text-sm font-medium ${
              finished ? 'border-[var(--vc-done)]' : 'border-[var(--vc-amber)]/60'
            }`}
          >
            {translate(lang, 'urgeSurfing.wavePassed')}
          </button>

          <button
            type="button"
            onClick={() => setCatPopupOpen(true)}
            className="vc-btn w-full min-h-[46px] rounded-xl text-xs"
          >
            {translate(lang, 'urgeSurfing.talkCat')}
          </button>

          <button
            type="button"
            onClick={() => void exitUrgeSurfing(true)}
            className="w-full min-h-[44px] text-xs text-[var(--vc-text-faint)] hover:text-[var(--vc-text-muted)] transition-colors"
          >
            {translate(lang, 'urgeSurfing.consciousExit')}
          </button>
        </div>
      </div>
    </main>
  );
};

export const RestActiveAndOvertimeView: React.FC = () => {
  const settings = useVoidCatStore((s) => s.settings);
  const currentStation = useVoidCatStore((s) => s.currentStation);
  const timerSessions = useVoidCatStore((s) => s.timerSessions);
  const activeRestTimerId = useVoidCatStore((s) => s.activeRestTimerId);
  const stopRestEarly = useVoidCatStore((s) => s.stopRestEarly);
  const editRestMinutesLive = useVoidCatStore((s) => s.editRestMinutesLive);
  const enterRestOvertime = useVoidCatStore((s) => s.enterRestOvertime);
  const stepPomodoroPhase = useVoidCatStore((s) => s.stepPomodoroPhase);
  const submitRestOvertimeFeedback = useVoidCatStore((s) => s.submitRestOvertimeFeedback);
  const setCatPopupOpen = useVoidCatStore((s) => s.setCatPopupOpen);

  const lang = settings.uiLanguage;
  const isPomodoro = settings.timerMode === 'pomodoro';
  const rt = activeRestTimerId
    ? timerSessions.find((t) => t.id === activeRestTimerId) ?? null
    : null;

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [editing, setEditing] = useState(false);
  const [editMinValue, setEditMinValue] = useState(rt?.restAgreedMinutes ?? 10);
  const [overtimePromptOpen, setOvertimePromptOpen] = useState(false);
  const [overtimeReason, setOvertimeReason] = useState('');
  const notifiedRestIdRef = useRef<string | null>(null);

  useEffect(() => {
    // Safety net: if rest timer record is missing or already closed, immediately exit rest screen
    if (!rt || rt.restEndedAt !== null) {
      void stopRestEarly();
      return;
    }
    const sync = () => setNowMs(Date.now());
    sync();
    const id = setInterval(sync, 1000);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [rt, stopRestEarly]);

  const { remainingMs, overtimeMs, isOvertime, inGracePeriod } = calcRestRemainingAndOvertime(
    rt?.restStartedAt ?? null,
    rt?.restAgreedMinutes ?? null,
    nowMs
  );

  // Play gentle cue & notification right when agreed rest reaches 00:00 (including 2-min grace window)
  useEffect(() => {
    if ((inGracePeriod || isOvertime) && rt?.id && notifiedRestIdRef.current !== rt.id) {
      notifiedRestIdRef.current = rt.id;
      platformBridge.cancelTimedNotification?.('voidcat-break-end');
      playVoidSoundCue(settings.soundEffectsEnabled, 'break_end');
      if (settings.breakEndNudgeEnabled) {
        void platformBridge.notifyBreakEnded(
          'VoidCat',
          buildDynamicNotificationBody({
            kind: 'break_ended',
            lang,
            taskTitle: useVoidCatStore.getState().getActiveTask()?.title,
            minutes: rt?.restAgreedMinutes ?? 0,
          }),
          { skipInAppChime: settings.soundEffectsEnabled }
        );
      }
    }
  }, [
    inGracePeriod,
    isOvertime,
    rt?.id,
    rt?.restAgreedMinutes,
    settings.soundEffectsEnabled,
    settings.breakEndNudgeEnabled,
    lang,
  ]);

  // Only transition to red overtime after the 2-minute natural grace window passes
  useEffect(() => {
    if (isOvertime && currentStation === 'rest_active') {
      enterRestOvertime();
    }
  }, [isOvertime, currentStation, enterRestOvertime]);

  const overtimeMinutes = Math.max(2, Math.round(overtimeMs / 60_000));

  return (
    <main className="vc-station-scroll overflow-x-clip">
      <div className="my-auto w-full max-w-md flex flex-col items-center text-center">
        <VoidCatAvatar state={isOvertime ? 'overtime' : 'resting'} size={148} className="mb-6 vc-landscape-compact-avatar" />

        <h1 className="text-lg font-medium text-[var(--vc-text)] mb-1">
          {translate(lang, isOvertime ? 'restOvertime.title' : 'restActive.title')}
        </h1>
        {isOvertime ? (
          <p className="text-xs text-[var(--vc-text-muted)] mb-4">
            {translate(lang, 'restOvertime.subtitle')}
          </p>
        ) : inGracePeriod ? (
          <p className="text-xs text-[var(--vc-amber)] mb-4">
            {translate(lang, 'restActive.graceHint')}
          </p>
        ) : null}

        <div dir="ltr" className="flex items-center justify-center gap-3 my-6">
          {isPomodoro && (
            <button
              type="button"
              data-testid="pomodoro-rest-prev-btn"
              onClick={() => void stepPomodoroPhase('prev')}
              aria-label={translate(lang, 'tunnel.pomodoroPrevPhase')}
              title={translate(lang, 'tunnel.pomodoroPrevPhase')}
              className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center text-[var(--vc-text-faint)] hover:text-[var(--vc-text)] hover:bg-[var(--vc-surface)] transition-colors"
            >
              <ChevronLeft className="w-5 h-5" strokeWidth={1.8} />
            </button>
          )}

          <div
            data-testid="rest-timer-display"
            className={`font-timer text-6xl font-medium ${
              isOvertime
                ? 'text-[var(--vc-redline)]'
                : inGracePeriod
                  ? 'text-[var(--vc-amber)]'
                  : 'text-[var(--vc-text)]'
            }`}
          >
            {isOvertime ? `+${formatTimerMMSS(overtimeMs)}` : formatTimerMMSS(remainingMs)}
          </div>

          {isPomodoro && (
            <button
              type="button"
              data-testid="pomodoro-rest-next-btn"
              onClick={() => void stepPomodoroPhase('next')}
              aria-label={translate(lang, 'tunnel.pomodoroNextPhase')}
              title={translate(lang, 'tunnel.pomodoroNextPhase')}
              className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center text-[var(--vc-text-faint)] hover:text-[var(--vc-text)] hover:bg-[var(--vc-surface)] transition-colors"
            >
              <ChevronRight className="w-5 h-5" strokeWidth={1.8} />
            </button>
          )}
        </div>

        {!isOvertime && (
          <div className="w-full space-y-3 mt-4">
            <button
              type="button"
              onClick={() => void stopRestEarly()}
              className="vc-btn vc-btn-primary w-full min-h-[48px] rounded-xl text-sm font-medium"
            >
              {translate(lang, inGracePeriod ? 'restOvertime.stopBtn' : 'restActive.earlyStop')}
            </button>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setEditMinValue(rt?.restAgreedMinutes ?? 10);
                  setEditing((v) => !v);
                }}
                className="vc-btn min-h-[46px] rounded-xl text-xs flex items-center justify-center gap-1.5"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>{translate(lang, 'restActive.editTime')}</span>
              </button>
              <button
                type="button"
                onClick={() => setCatPopupOpen(true)}
                className="vc-btn min-h-[46px] rounded-xl text-xs"
              >
                {translate(lang, 'restActive.catControl')}
              </button>
            </div>

            {editing && (
              <div className="vc-menu-enter rounded-xl border border-[var(--vc-border)] bg-[var(--vc-surface)] p-4 flex items-center justify-between gap-3">
                <NumericStepper
                  value={editMinValue}
                  onChange={(v) => setEditMinValue(v)}
                  min={1}
                  max={90}
                  maxDigits={2}
                  unit={translate(lang, 'restPrompt.minutesLabel')}
                  ariaLabel={translate(lang, 'restPrompt.minutesLabel')}
                  testId="rest-live-edit-min-input"
                />
                <button
                  type="button"
                  onClick={() => {
                    const safe = Math.min(90, Math.max(1, Math.round(editMinValue || 10)));
                    void editRestMinutesLive(safe);
                    setEditing(false);
                  }}
                  className="vc-btn vc-btn-primary min-h-[40px] px-4 rounded-lg text-xs"
                >
                  {translate(lang, 'hud.save')}
                </button>
              </div>
            )}
          </div>
        )}

        {isOvertime && !overtimePromptOpen && (
          <button
            type="button"
            onClick={() => setOvertimePromptOpen(true)}
            className="vc-btn w-full min-h-[48px] rounded-xl text-sm font-medium mt-4 border-[var(--vc-redline)]/60"
          >
            {translate(lang, 'restOvertime.stopBtn')}
          </button>
        )}

        {isOvertime && overtimePromptOpen && (
          <div className="w-full mt-4 rounded-2xl border border-[var(--vc-border)] bg-[var(--vc-surface)] p-5 space-y-3.5 text-start">
            <p className="text-sm text-[var(--vc-text)] leading-7 break-words [overflow-wrap:anywhere]">
              {translate(lang, 'restOvertime.neutralQuestion', { min: overtimeMinutes })}
            </p>
            <input
              type="text"
              value={overtimeReason}
              aria-label={translate(lang, 'restOvertime.neutralQuestion', { min: overtimeMinutes })}
              onChange={(e) => setOvertimeReason(e.target.value)}
              placeholder={translate(lang, 'restOvertime.placeholder')}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] text-sm text-[var(--vc-text)] focus:outline-none focus:border-[var(--vc-amber)]"
            />
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => {
                  void submitRestOvertimeFeedback(overtimeReason.trim());
                }}
                className="vc-btn vc-btn-primary w-full min-h-[46px] rounded-xl text-sm font-medium"
              >
                {translate(lang, 'hud.continue')}
              </button>
              <button
                type="button"
                data-testid="rest-overtime-back-btn"
                onClick={() => setOvertimePromptOpen(false)}
                className="w-full min-h-[40px] text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] transition-colors"
              >
                {translate(lang, 'hud.back')}
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
};
