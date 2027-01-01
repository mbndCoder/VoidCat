import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, Clock, Loader2, Mic, PauseCircle, Plus, Scissors, Send, X } from 'lucide-react';
import { useVoidCatStore } from '../store/useVoidCatStore';
import { useElapsedSeconds, formatElapsedCompact } from '../hooks/useElapsedSeconds';
import { translate } from '../locales';
import { VoidCatAvatar } from './VoidCatAvatar';
import { VoiceWaveIcon } from './VoiceWaveIcon';
import { TypewriterText } from './TypewriterText';
import { NumericStepper } from './NumericStepper';
import { ReminderDateTimePicker } from './ReminderDateTimePicker';
import { ErrorActionBanner } from './ErrorActionBanner';
import { isCriticalDescendant, resolveErrorSettingsTarget } from '../core/logic';
import {
  getCurrentNotificationPermission,
  isCapacitorNative,
  isTauriDesktop,
  requestNotificationPermissionSafe,
} from '../services/platformBridge';
import { isEitaaMode } from '../services/eitaaBridge';
import { voiceStt } from '../services/stt';
import { useModalLayer } from '../hooks/useModalLayer';
import type { SuggestedVoidAction, TaskPriority } from '../types/voidcat';

type FallbackTool = null | 'shred' | 'add' | 'defer' | 'urge' | 'reminder';

export const CatPopup: React.FC = () => {
  const open = useVoidCatStore((s) => s.catPopupOpen);
  const catPopupInitialTool = useVoidCatStore((s) => s.catPopupInitialTool);
  const setOpen = useVoidCatStore((s) => s.setCatPopupOpen);
  const settings = useVoidCatStore((s) => s.settings);
  const currentStation = useVoidCatStore((s) => s.currentStation);
  const activeSessionId = useVoidCatStore((s) => s.activeSessionId);
  const isAiBusy = useVoidCatStore((s) => s.isAiBusy);
  const busyElapsedSec = useElapsedSeconds(isAiBusy);
  const isOfflineDumbMode = useVoidCatStore((s) => s.isOfflineDumbMode);
  const lastAiErrorKind = useVoidCatStore((s) => s.lastAiErrorKind);
  const lastAiErrorMessage = useVoidCatStore((s) => s.lastAiErrorMessage);
  const lastDialogue = useVoidCatStore((s) => s.lastDialogue);
  const lastDialogueTaskId = useVoidCatStore((s) => s.lastDialogueTaskId);
  const chatMessages = useVoidCatStore((s) => s.chatMessages);
  const tasks = useVoidCatStore((s) => s.tasks);
  const pendingMutations = useVoidCatStore((s) => s.pendingMutations);
  const pendingStyleProposal = useVoidCatStore((s) => s.pendingStyleProposal);
  const pendingDeferralOffer = useVoidCatStore((s) => s.pendingDeferralOffer);
  const pendingEscapeCheck = useVoidCatStore((s) => s.pendingEscapeCheck);
  const getActiveTask = useVoidCatStore((s) => s.getActiveTask);
  const sendCatMessage = useVoidCatStore((s) => s.sendCatMessage);
  const executeSuggestedVoidAction = useVoidCatStore((s) => s.executeSuggestedVoidAction);
  const confirmPendingMutations = useVoidCatStore((s) => s.confirmPendingMutations);
  const rejectPendingMutations = useVoidCatStore((s) => s.rejectPendingMutations);
  const acceptStyleOverride = useVoidCatStore((s) => s.acceptStyleOverride);
  const rejectStyleOverride = useVoidCatStore((s) => s.rejectStyleOverride);
  const clearPendingDeferralOffer = useVoidCatStore((s) => s.clearPendingDeferralOffer);
  const confirmPendingEscapeQueue = useVoidCatStore((s) => s.confirmPendingEscapeQueue);
  const rejectPendingEscapeQueue = useVoidCatStore((s) => s.rejectPendingEscapeQueue);
  const applyManualShred = useVoidCatStore((s) => s.applyManualShred);
  const addMidDayThought = useVoidCatStore((s) => s.addMidDayThought);
  const addReminder = useVoidCatStore((s) => s.addReminder);
  const deferCriticalTask = useVoidCatStore((s) => s.deferCriticalTask);
  const startUrgeSurfing = useVoidCatStore((s) => s.startUrgeSurfing);
  const reconnectAI = useVoidCatStore((s) => s.reconnectAI);
  const openSettingsAt = useVoidCatStore((s) => s.openSettingsAt);
  const clearLastAiError = useVoidCatStore((s) => s.clearLastAiError);

  const lang = settings.uiLanguage;
  const activeTask = getActiveTask();
  const canDeferActive = Boolean(activeTask && isCriticalDescendant(activeTask, tasks));
  const isInRest = currentStation === 'rest_active' || currentStation === 'rest_overtime';
  const isAiGlitch = isOfflineDumbMode && Boolean(lastAiErrorKind && lastAiErrorKind !== 'offline');

  const [message, setMessage] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [sttError, setSttError] = useState<string | null>(null);
  const [fallbackTool, setFallbackTool] = useState<FallbackTool>(null);
  const [reconnectFeedback, setReconnectFeedback] = useState<string | null>(null);
  const [isVoidTyping, setIsVoidTyping] = useState(false);

  // Compact offline/direct sub-panel states
  const [shred1, setShred1] = useState('');
  const [shred2, setShred2] = useState('');
  const [shred3, setShred3] = useState('');
  const [captureTitle, setCaptureTitle] = useState('');
  const [capturePriority, setCapturePriority] = useState<TaskPriority>('NORMAL');
  const [captureMins, setCaptureMins] = useState(15);
  const [captureActivateNow, setCaptureActivateNow] = useState(false);
  const [deferReason, setDeferReason] = useState('');
  const [deferHours, setDeferHours] = useState(2);
  const [deferMins, setDeferMins] = useState(0);
  const [urgeMinsDraft, setUrgeMinsDraft] = useState(10);
  const [urgeReplacementDraft, setUrgeReplacementDraft] = useState('');
  const [remDraftText, setRemDraftText] = useState('');
  const [remDraftError, setRemDraftError] = useState<string | null>(null);
  const chipBusyRef = useRef(false);
  const [chipBusy, setChipBusy] = useState(false);
  const [remDraftMs, setRemDraftMs] = useState<number>(() => {
    const d = new Date(Date.now() + 60 * 60_000);
    d.setSeconds(0, 0);
    return d.getTime();
  });

  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const fallbackPanelRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const wasOpenRef = useRef(false);

  useModalLayer(open, dialogRef, () => setOpen(false));
  const baseMessages = chatMessages.filter(
    (m) => typeof m.text === 'string' && m.text.trim().length > 0
  );
  const cleanCardDialogue =
    !isOfflineDumbMode &&
    typeof lastDialogue === 'string' &&
    lastDialogue.trim().length > 0 &&
    lastDialogue !== lastAiErrorMessage &&
    (!activeTask || !lastDialogueTaskId || lastDialogueTaskId === activeTask.id) &&
    !baseMessages.some((m) => m.role === 'void' && m.text.trim() === lastDialogue.trim())
      ? lastDialogue.trim()
      : null;
  const visibleMessages = cleanCardDialogue
    ? [
        ...baseMessages,
        {
          id: `card-context-${lastDialogueTaskId ?? activeSessionId ?? 'session'}`,
          role: 'void' as const,
          text: cleanCardDialogue,
          timestamp: baseMessages[baseMessages.length - 1]?.timestamp ?? 0,
          animate: false,
        },
      ]
    : baseMessages;
  const lastMsgId = visibleMessages[visibleMessages.length - 1]?.id ?? '';

  useEffect(() => {
    if (settings.localSttDownloaded) {
      setSttError(null);
    }
  }, [settings.localSttDownloaded]);

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open) {
      if (wasOpen) {
        voiceStt.stop();
        setListening(false);
        setVoiceLevel(0);
        setSttError(null);
        setIsVoidTyping(false);
        setFallbackTool(null);
        setReconnectFeedback(null);
      }
      if (prevFocusRef.current && prevFocusRef.current.isConnected) {
        prevFocusRef.current.focus();
      }
      prevFocusRef.current = null;
      return;
    }

    if (document.activeElement instanceof HTMLElement) {
      prevFocusRef.current = document.activeElement;
    }

    let focusTimer: ReturnType<typeof setTimeout> | null = null;
    if (catPopupInitialTool === 'shred' || catPopupInitialTool === 'defer') {
      setFallbackTool(catPopupInitialTool);
    } else if (!isOfflineDumbMode) {
      focusTimer = setTimeout(() => {
        inputRef.current?.focus();
      }, 120);
    }

    return () => {
      if (focusTimer) clearTimeout(focusTimer);
    };
  }, [open, catPopupInitialTool, isOfflineDumbMode]);

  useEffect(() => {
    if (!open) return;
    if (fallbackTool) {
      const id = setTimeout(() => {
        fallbackPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
      return () => clearTimeout(id);
    }
    if (visibleMessages.length > 0 || isAiBusy) {
      transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [open, fallbackTool, catPopupInitialTool, visibleMessages.length, lastMsgId, isAiBusy]);

  const toggleVoice = () => {
    setSttError(null);
    if (listening) {
      voiceStt.stop();
      setListening(false);
      setVoiceLevel(0);
      return;
    }
    voiceStt.start({
      lang,
      initialText: message,
      onChunk: (text) => setMessage(text),
      onError: (err) => setSttError(err),
      onStateChange: (active) => {
        setListening(active);
        if (!active) setVoiceLevel(0);
      },
      onLevel: (lvl) => setVoiceLevel(lvl),
    });
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!message.trim() || isAiBusy) return;
    voiceStt.cancel?.();
    setListening(false);
    setVoiceLevel(0);
    const text = message;
    setMessage('');
    if (inputRef.current) {
      inputRef.current.style.height = '44px';
    }
    setReconnectFeedback(null);
    await sendCatMessage(text);
  };

  const computeCustomDeferMinutes = (): number => {
    const total = Math.max(0, deferHours) * 60 + Math.max(0, deferMins);
    return Math.min(525_600, Math.max(10, total));
  };

  const formatDeferDurationLabel = (mins: number): string => {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    const hUnit = translate(lang, 'catPopup.deferHoursUnit');
    const mUnit = translate(lang, 'catPopup.deferMinsUnit');
    if (h > 0 && m > 0) return `${h} ${hUnit} ${m} ${mUnit}`;
    if (h > 0) return `${h} ${hUnit}`;
    return `${m} ${mUnit}`;
  };

  const handleReconnect = async () => {
    setReconnectFeedback(null);
    const ok = await reconnectAI();
    if (ok) {
      setReconnectFeedback(translate(lang, 'settings.reconnectSuccess'));
    }
  };

  const handleSuggestedActionClick = async (action: SuggestedVoidAction) => {
    if (isAiBusy || chipBusyRef.current) return;
    if (action.kind === 'defer_critical') {
      setFallbackTool('defer');
      return;
    }
    chipBusyRef.current = true;
    setChipBusy(true);
    try {
      await executeSuggestedVoidAction(action);
    } finally {
      chipBusyRef.current = false;
      setChipBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="void-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="void-sheet-title"
          data-testid="void-sheet-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="vc-modal-viewport fixed inset-x-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
          onClick={() => setOpen(false)}
        >
          <motion.div
            ref={dialogRef}
            key="void-sheet-dialog"
            data-testid="void-sheet-dialog"
            initial={{ opacity: 0, y: 32 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 28 }}
            transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
            className="w-full min-w-0 max-w-full sm:max-w-lg max-h-full h-[min(86dvh,820px)] sm:h-[min(82dvh,760px)] flex flex-col rounded-t-3xl sm:rounded-3xl border border-[var(--vc-border-strong)] bg-[var(--vc-surface)]/97 backdrop-blur-[6px] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Clean Minimal Header (zero clutter, no undo button) */}
            <div className="flex items-center justify-between gap-2 sm:gap-3 px-3 sm:px-5 py-3 sm:py-3.5 border-b border-[var(--vc-border)] shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <VoidCatAvatar
                  state={
                    isAiBusy
                      ? 'thinking'
                      : isVoidTyping
                        ? 'coach'
                        : isAiGlitch || Boolean(lastAiErrorKind) || isOfflineDumbMode
                          ? 'offline'
                          : 'ready'
                  }
                  talking={isVoidTyping}
                  size={48}
                />
            <div className="min-w-0">
              <h2 id="void-sheet-title" className="text-base font-semibold text-[var(--vc-text)] leading-tight">
                {translate(lang, 'catPopup.title')}
              </h2>
              <p className="text-xs text-[var(--vc-text-faint)] truncate mt-0.5">
                {isAiBusy
                  ? translate(lang, 'bootBattery.processing')
                  : isOfflineDumbMode
                    ? translate(lang, 'tunnel.offlineBadge')
                    : activeTask
                      ? activeTask.title
                      : translate(lang, 'catPopup.readySubtitle')}
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="void-sheet-close"
            onClick={() => setOpen(false)}
            aria-label={translate(lang, 'hud.close')}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] hover:bg-[var(--vc-bg)] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Open, Airy Scrollable Conversation Surface (no double-boxed inner frame) */}
        <div
          data-testid="void-transcript"
          className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-3 sm:px-5 py-3.5 sm:py-4 space-y-4 bg-[var(--vc-bg)]/45"
        >
          {/* Offline Reconnect Strip + Actionable Error Banner */}
          {isOfflineDumbMode && (
            <div className="rounded-2xl border border-[var(--vc-amber)]/35 bg-[var(--vc-surface)] px-4 py-3 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[var(--vc-text-muted)] leading-5 break-words [overflow-wrap:anywhere]">
                  {translate(lang, 'catPopup.offlineHint')}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="cat-reconnect-btn"
                    disabled={isAiBusy}
                    onClick={() => void handleReconnect()}
                    className="vc-btn min-h-[36px] px-3 rounded-lg text-xs border-[var(--vc-amber)]/50 disabled:opacity-40 flex items-center gap-1.5"
                  >
                    {isAiBusy && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--vc-amber)]" />}
                    <span>{translate(lang, 'hud.reconnectAi')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = resolveErrorSettingsTarget(lastAiErrorKind);
                      setOpen(false);
                      openSettingsAt(target.tab, target.focusTarget);
                    }}
                    className="min-h-[36px] px-2 text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)]"
                  >
                    {translate(lang, 'hud.settings')}
                  </button>
                </div>
              </div>
              {lastAiErrorMessage && (
                <ErrorActionBanner
                  message={lastAiErrorMessage}
                  errorKind={lastAiErrorKind}
                  compact
                  onRetry={() => void handleReconnect()}
                  onDismiss={clearLastAiError}
                  testId="cat-popup-ai-error"
                />
              )}
            </div>
          )}

          {!isOfflineDumbMode && lastAiErrorMessage && (
            <ErrorActionBanner
              message={lastAiErrorMessage}
              errorKind={lastAiErrorKind}
              compact
              onRetry={() => void handleReconnect()}
              onDismiss={clearLastAiError}
              testId="cat-popup-ai-error"
            />
          )}

          {reconnectFeedback && !isOfflineDumbMode && (
            <div className="rounded-xl border border-[var(--vc-done)]/40 bg-[var(--vc-done-subtle)] px-3.5 py-2 text-xs text-[var(--vc-done)]">
              {reconnectFeedback}
            </div>
          )}

          {/* Conversation Messages */}
          {visibleMessages.length === 0 ? (
            !isOfflineDumbMode && (
              <div className="py-10 px-3 flex flex-col items-center text-center gap-3">
                <p className="text-xs text-[var(--vc-text-muted)] leading-6 max-w-sm">
                  {translate(lang, 'catPopup.emptyTranscript')}
                </p>
              </div>
            )
          ) : (
            <div className="space-y-3">
              {visibleMessages.map((msg) => (
                <div
                  key={msg.id}
                  data-testid={`chat-msg-${msg.role}`}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] min-w-0 rounded-2xl px-4 py-2.5 text-sm leading-6 break-words [overflow-wrap:anywhere] whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-[var(--vc-surface-elevated)] border border-[var(--vc-border-strong)] text-[var(--vc-text)]'
                        : 'bg-[var(--vc-surface)] border border-[var(--vc-border)] text-[var(--vc-text)]'
                    }`}
                  >
                    {msg.role === 'void' && msg.animate ? (
                      <TypewriterText
                        text={msg.text}
                        onceKey={`chat:${msg.id}`}
                        onTypingChange={(typing) => setIsVoidTyping(typing)}
                        onComplete={() =>
                          transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
                        }
                      />
                    ) : (
                      <span>{msg.text}</span>
                    )}
                  </div>
                  {msg.role === 'void' && isEitaaMode() && (
                    <span className="mt-1 px-1 text-xs text-[var(--vc-text-faint)] select-none">
                      پاسخ هوش مصنوعی
                    </span>
                  )}

                  {/* Dynamic AI-offered action buttons strictly for Void replies (max 2 non-empty concise chips) */}
                  {msg.role === 'void' && msg.suggestedActions && msg.suggestedActions.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5 max-w-full">
                      {msg.suggestedActions
                        .filter((act) => Boolean(act && typeof act.label === 'string' && act.label.trim()))
                        .slice(0, 2)
                        .map((act, idx) => (
                          <button
                            key={`${msg.id}-act-${idx}`}
                            type="button"
                            disabled={isAiBusy || chipBusy}
                            onClick={() => void handleSuggestedActionClick(act)}
                            className="vc-btn min-h-[38px] max-w-full px-3.5 rounded-xl text-xs text-start break-words [overflow-wrap:anywhere] border-[var(--vc-amber)]/45 disabled:opacity-50"
                          >
                            {act.label}
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              ))}

              {isAiBusy && (
                <div className="flex items-start">
                  <div className="rounded-2xl px-4 py-2.5 bg-[var(--vc-surface)] border border-[var(--vc-border)] text-xs text-[var(--vc-text-muted)] flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--vc-amber)] shrink-0" />
                    <span>{translate(lang, 'hud.aiConnecting')}</span>
                    {busyElapsedSec >= 2 && (
                      <span dir="ltr" className="font-timer text-[var(--vc-text-faint)] shrink-0">
                        {formatElapsedCompact(busyElapsedSec)}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* AI-Accepted CRITICAL Deferral Window Choice (Dynamic Suggested Duration + Custom Input + Next Wake) */}
          {pendingDeferralOffer && (
            <div className="rounded-2xl border border-[var(--vc-redline)]/45 bg-[var(--vc-surface)] p-4 space-y-3 text-xs">
              <p className="font-medium text-[var(--vc-text)]">
                {translate(lang, 'catPopup.aiDeferAccepted')}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                {typeof pendingDeferralOffer.suggestedMinutes === 'number' &&
                  pendingDeferralOffer.suggestedMinutes >= 10 && (
                    <button
                      type="button"
                      onClick={() =>
                        void deferCriticalTask(
                          pendingDeferralOffer.reason,
                          pendingDeferralOffer.suggestedMinutes!
                        )
                      }
                      className="vc-btn vc-btn-primary min-h-[38px] px-3.5 rounded-xl text-xs"
                    >
                      {translate(lang, 'catPopup.deferSuggested', {
                        label: formatDeferDurationLabel(pendingDeferralOffer.suggestedMinutes),
                      })}
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => void deferCriticalTask(pendingDeferralOffer.reason, 'next_wake_up')}
                  className="vc-btn min-h-[38px] px-3.5 rounded-xl text-xs"
                >
                  {translate(lang, 'catPopup.deferNextWake')}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--vc-border)]">
                <span className="text-xs text-[var(--vc-text-muted)]">
                  {translate(lang, 'catPopup.deferCustomLabel')}
                </span>
                <NumericStepper
                  value={deferHours}
                  onChange={setDeferHours}
                  min={0}
                  max={720}
                  maxDigits={3}
                  unit={translate(lang, 'catPopup.deferHoursUnit')}
                  ariaLabel={translate(lang, 'catPopup.deferHoursUnit')}
                  compact
                />
                <NumericStepper
                  value={deferMins}
                  onChange={setDeferMins}
                  min={0}
                  max={59}
                  step={5}
                  maxDigits={2}
                  unit={translate(lang, 'catPopup.deferMinsUnit')}
                  ariaLabel={translate(lang, 'catPopup.deferMinsUnit')}
                  compact
                />
                <button
                  type="button"
                  onClick={() =>
                    void deferCriticalTask(
                      pendingDeferralOffer.reason,
                      computeCustomDeferMinutes()
                    )
                  }
                  className="vc-btn min-h-[36px] px-3 rounded-lg text-xs border-[var(--vc-amber)]/60"
                >
                  {translate(lang, 'catPopup.deferApplyCustom')}
                </button>
                <button
                  type="button"
                  onClick={clearPendingDeferralOffer}
                  className="min-h-[36px] px-2 text-xs text-[var(--vc-text-muted)]"
                >
                  {translate(lang, 'hud.cancel')}
                </button>
              </div>
            </div>
          )}

          {/* Productive Escape Check Confirmation */}
          {pendingEscapeCheck && (
            <div className="rounded-2xl border border-[var(--vc-amber)]/45 bg-[var(--vc-surface)] p-4 space-y-3 text-xs">
              <p className="text-[var(--vc-text)] leading-6">{pendingEscapeCheck.question}</p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void confirmPendingEscapeQueue()}
                  className="vc-btn vc-btn-primary min-h-[40px] px-4 rounded-xl text-xs"
                >
                  {translate(lang, 'catPopup.escapeCheckConfirm')}
                </button>
                <button
                  type="button"
                  onClick={rejectPendingEscapeQueue}
                  className="min-h-[40px] px-3 text-xs text-[var(--vc-text-muted)]"
                >
                  {translate(lang, 'hud.cancel')}
                </button>
              </div>
            </div>
          )}

          {/* Consent-Bound AI Proposal Card with TRANSLATED operation names */}
          {pendingMutations.length > 0 && (
            <div className="rounded-2xl border border-[var(--vc-amber)]/50 bg-[var(--vc-surface)] p-4 space-y-3">
              <p className="text-xs font-medium text-[var(--vc-amber)]">
                {translate(lang, 'catPopup.pendingConfirmTitle')}
              </p>
              <ul className="space-y-1.5 text-xs text-[var(--vc-text)]">
                {pendingMutations.map((m, idx) => (
                  <li key={idx} className="leading-5 break-words [overflow-wrap:anywhere]">
                    <span className="text-[var(--vc-text-muted)]">
                      {translate(lang, `mutations.${m.op}`)}
                    </span>
                    {m.title
                      ? `: ${m.title}`
                      : m.deferUntilIso
                        ? `: ${(() => {
                            const dt = new Date(m.deferUntilIso);
                            if (Number.isNaN(dt.getTime())) {
                              return m.deferUntilIso.replace('T', ' ');
                            }
                            try {
                              return new Intl.DateTimeFormat(lang, {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              }).format(dt);
                            } catch {
                              return m.deferUntilIso.replace('T', ' ');
                            }
                          })()}`
                        : m.estimatedMinutes
                          ? `: ${m.estimatedMinutes}m`
                          : ''}
                  </li>
                ))}
              </ul>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void confirmPendingMutations()}
                  className="vc-btn vc-btn-primary min-h-[40px] px-4 rounded-xl text-xs font-medium"
                >
                  {translate(lang, 'catPopup.applyProposal')}
                </button>
                <button
                  type="button"
                  onClick={rejectPendingMutations}
                  className="vc-btn min-h-[40px] px-4 rounded-xl text-xs text-[var(--vc-text-muted)]"
                >
                  {translate(lang, 'catPopup.rejectProposal')}
                </button>
              </div>
            </div>
          )}

          {/* One-time Custom Style Override Disclaimer */}
          {pendingStyleProposal && (
            <div className="rounded-2xl border border-[var(--vc-border-strong)] bg-[var(--vc-surface)] p-4 space-y-2.5 text-xs">
              <p className="font-semibold text-[var(--vc-text)]">
                {translate(lang, 'catPopup.styleDisclaimerTitle')}
              </p>
              <p className="text-[var(--vc-text-muted)] leading-6">
                {translate(lang, 'catPopup.styleDisclaimerBody')}
              </p>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void acceptStyleOverride()}
                  className="vc-btn min-h-[40px] px-4 rounded-xl text-xs"
                >
                  {translate(lang, 'catPopup.styleAccept')}
                </button>
                <button
                  type="button"
                  onClick={rejectStyleOverride}
                  className="min-h-[40px] px-3 text-xs text-[var(--vc-text-muted)]"
                >
                  {translate(lang, 'hud.cancel')}
                </button>
              </div>
            </div>
          )}

          {/* Offline Direct Tools ONLY (Offline: concise action cards without redundant card-edit; Online: explicit defer/shred sub-panel only) */}
          {(isOfflineDumbMode || fallbackTool !== null) && (
            <div
              data-testid="cat-offline-tools-strip"
              className="space-y-3 pt-1"
            >
              {isOfflineDumbMode && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[var(--vc-text-faint)]">
                    {translate(lang, 'catPopup.offlineToolsTitle')}
                  </p>
                  <div className="grid grid-cols-1 gap-2 text-start">
                    {activeTask && !isInRest && (
                      <button
                        type="button"
                        data-testid="cat-tool-manual-shred"
                        onClick={() => setFallbackTool(fallbackTool === 'shred' ? null : 'shred')}
                        className={`w-full text-start rounded-xl border p-3 flex items-start gap-3 transition-colors ${
                          fallbackTool === 'shred'
                            ? 'border-[var(--vc-amber)] bg-[var(--vc-amber)]/10'
                            : 'border-[var(--vc-border)] bg-[var(--vc-surface)] hover:border-[var(--vc-border-strong)]'
                        }`}
                      >
                        <span className="w-8 h-8 rounded-lg bg-[var(--vc-bg)] border border-[var(--vc-border)] flex items-center justify-center shrink-0 mt-0.5">
                          <Scissors className="w-4 h-4 text-[var(--vc-amber)]" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-medium text-[var(--vc-text)]">
                            {translate(lang, 'catPopup.manualShred')}
                          </span>
                          <span className="block text-xs text-[var(--vc-text-muted)] leading-5 mt-0.5">
                            {translate(lang, 'catPopup.offlineShredDesc')}
                          </span>
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid="cat-tool-capture"
                      onClick={() => {
                        if (fallbackTool === 'add') {
                          setFallbackTool(null);
                        } else {
                          setCaptureTitle('');
                          setCapturePriority('NORMAL');
                          setCaptureMins(15);
                          setCaptureActivateNow(false);
                          setFallbackTool('add');
                        }
                      }}
                      className={`w-full text-start rounded-xl border p-3 flex items-start gap-3 transition-colors ${
                        fallbackTool === 'add'
                          ? 'border-[var(--vc-amber)] bg-[var(--vc-amber)]/10'
                          : 'border-[var(--vc-border)] bg-[var(--vc-surface)] hover:border-[var(--vc-border-strong)]'
                      }`}
                    >
                      <span className="w-8 h-8 rounded-lg bg-[var(--vc-bg)] border border-[var(--vc-border)] flex items-center justify-center shrink-0 mt-0.5">
                        <Plus className="w-4 h-4 text-[var(--vc-amber)]" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-medium text-[var(--vc-text)]">
                          {translate(lang, 'catPopup.offlineCaptureTool')}
                        </span>
                        <span className="block text-xs text-[var(--vc-text-muted)] leading-5 mt-0.5">
                          {translate(lang, 'catPopup.offlineCaptureDesc')}
                        </span>
                      </span>
                    </button>

                    {activeTask && !isInRest && (
                      <button
                        type="button"
                        data-testid="cat-tool-critical-defer"
                        onClick={() => setFallbackTool(fallbackTool === 'defer' ? null : 'defer')}
                        className={`w-full text-start rounded-xl border p-3 flex items-start gap-3 transition-colors ${
                          fallbackTool === 'defer'
                            ? canDeferActive
                              ? 'border-[var(--vc-redline)] bg-[var(--vc-redline)]/10'
                              : 'border-[var(--vc-amber)] bg-[var(--vc-amber)]/10'
                            : canDeferActive
                              ? 'border-[var(--vc-border)] bg-[var(--vc-surface)] hover:border-[var(--vc-redline)]/50'
                              : 'border-[var(--vc-border)] bg-[var(--vc-surface)] hover:border-[var(--vc-border-strong)]'
                        }`}
                      >
                        <span className="w-8 h-8 rounded-lg bg-[var(--vc-bg)] border border-[var(--vc-border)] flex items-center justify-center shrink-0 mt-0.5">
                          <Clock
                            className={`w-4 h-4 ${
                              canDeferActive ? 'text-[var(--vc-redline)]' : 'text-[var(--vc-text-muted)]'
                            }`}
                          />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span
                            className={`block text-xs font-medium ${
                              canDeferActive ? 'text-[var(--vc-redline)]' : 'text-[var(--vc-text)]'
                            }`}
                          >
                            {translate(
                              lang,
                              canDeferActive ? 'catPopup.criticalDefer' : 'catPopup.offlineNormalDeferTitle'
                            )}
                          </span>
                          <span className="block text-xs text-[var(--vc-text-muted)] leading-5 mt-0.5">
                            {translate(
                              lang,
                              canDeferActive ? 'catPopup.offlineDeferDesc' : 'catPopup.offlineNormalDeferDesc'
                            )}
                          </span>
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid="cat-tool-reminder"
                      onClick={() => {
                        if (fallbackTool === 'reminder') {
                          setFallbackTool(null);
                        } else {
                          const d = new Date(Date.now() + 60 * 60_000);
                          d.setSeconds(0, 0);
                          setRemDraftMs(d.getTime());
                          setRemDraftText('');
                          setFallbackTool('reminder');
                        }
                      }}
                      className={`w-full text-start rounded-xl border p-3 flex items-start gap-3 transition-colors ${
                        fallbackTool === 'reminder'
                          ? 'border-[var(--vc-amber)] bg-[var(--vc-amber)]/10'
                          : 'border-[var(--vc-border)] bg-[var(--vc-surface)] hover:border-[var(--vc-border-strong)]'
                      }`}
                    >
                      <span className="w-8 h-8 rounded-lg bg-[var(--vc-bg)] border border-[var(--vc-border)] flex items-center justify-center shrink-0 mt-0.5">
                        <Bell className="w-4 h-4 text-[var(--vc-amber)]" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-medium text-[var(--vc-text)]">
                          {translate(lang, 'catPopup.offlineReminderTool')}
                        </span>
                        <span className="block text-xs text-[var(--vc-text-muted)] leading-5 mt-0.5">
                          {translate(lang, 'catPopup.offlineReminderDesc')}
                        </span>
                      </span>
                    </button>

                    {!isInRest && (
                      <button
                        type="button"
                        data-testid="cat-tool-urge"
                        onClick={() => setFallbackTool(fallbackTool === 'urge' ? null : 'urge')}
                        className={`w-full text-start rounded-xl border p-3 flex items-start gap-3 transition-colors ${
                          fallbackTool === 'urge'
                            ? 'border-[var(--vc-amber)] bg-[var(--vc-amber)]/10'
                            : 'border-[var(--vc-border)] bg-[var(--vc-surface)] hover:border-[var(--vc-border-strong)]'
                        }`}
                      >
                        <span className="w-8 h-8 rounded-lg bg-[var(--vc-bg)] border border-[var(--vc-border)] flex items-center justify-center shrink-0 mt-0.5">
                          <PauseCircle className="w-4 h-4 text-[var(--vc-text-muted)]" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-medium text-[var(--vc-text)]">
                            {translate(lang, 'catPopup.offlineUrgeTool')}
                          </span>
                          <span className="block text-xs text-[var(--vc-text-muted)] leading-5 mt-0.5">
                            {translate(lang, 'catPopup.offlineUrgeDesc')}
                          </span>
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Sub-panel: Offline Capture / Add Task to Queue or Active Card */}
              {fallbackTool === 'add' && (
                <div
                  ref={fallbackPanelRef}
                  className="rounded-xl border border-[var(--vc-amber)]/45 bg-[var(--vc-surface)] p-3.5 space-y-3 text-xs"
                >
                  <input
                    type="text"
                    data-testid="cat-offline-capture-input"
                    value={captureTitle}
                    onChange={(e) => setCaptureTitle(e.target.value)}
                    placeholder={translate(lang, 'catPopup.capturePlaceholder')}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-[var(--vc-border)] bg-[var(--vc-bg)] text-xs text-[var(--vc-text)] focus:outline-none focus:border-[var(--vc-amber)]"
                  />
                  <div className="flex flex-wrap items-center gap-2.5">
                    <NumericStepper
                      value={captureMins}
                      onChange={setCaptureMins}
                      min={1}
                      max={180}
                      maxDigits={3}
                      unit={translate(lang, 'restPrompt.minutesLabel')}
                      ariaLabel={translate(lang, 'restPrompt.minutesLabel')}
                      compact
                    />
                    <label className="flex items-center gap-1.5 cursor-pointer text-[var(--vc-text-muted)]">
                      <input
                        type="checkbox"
                        className="vc-check"
                        checked={capturePriority === 'CRITICAL'}
                        onChange={(e) => setCapturePriority(e.target.checked ? 'CRITICAL' : 'NORMAL')}
                      />
                      <span>{translate(lang, 'dumbMode.criticalToggle')}</span>
                    </label>
                    {activeTask && !isInRest && (
                      <label className="flex items-center gap-1.5 cursor-pointer text-[var(--vc-text-muted)]">
                        <input
                          type="checkbox"
                          className="vc-check"
                          checked={captureActivateNow}
                          onChange={(e) => setCaptureActivateNow(e.target.checked)}
                        />
                        <span>{translate(lang, 'catPopup.captureActivateNow')}</span>
                      </label>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="cat-offline-capture-submit"
                      disabled={!captureTitle.trim()}
                      onClick={async () => {
                        await addMidDayThought(
                          captureTitle,
                          capturePriority,
                          captureMins,
                          captureActivateNow
                        );
                        setCaptureTitle('');
                        setFallbackTool(null);
                        setOpen(false);
                      }}
                      className="vc-btn vc-btn-primary flex-1 min-h-[40px] px-4 rounded-xl text-xs font-medium disabled:opacity-40"
                    >
                      {translate(lang, 'dumbMode.addTask')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFallbackTool(null)}
                      className="min-h-[40px] px-3 text-xs text-[var(--vc-text-muted)]"
                    >
                      {translate(lang, 'hud.cancel')}
                    </button>
                  </div>
                </div>
              )}

              {/* Sub-panel: Manual 1-3 Step Shredder */}
              {fallbackTool === 'shred' && activeTask && (
                <div
                  ref={fallbackPanelRef}
                  className="rounded-xl border border-[var(--vc-border)] bg-[var(--vc-surface)] p-3.5 space-y-2"
                >
                  {[
                    { val: shred1, set: setShred1, idx: 1 },
                    { val: shred2, set: setShred2, idx: 2 },
                    { val: shred3, set: setShred3, idx: 3 },
                  ].map((s) => (
                    <input
                      key={s.idx}
                      type="text"
                      value={s.val}
                      aria-label={translate(lang, 'tunnel.shreddedChildLabel', { order: s.idx })}
                      onChange={(e) => s.set(e.target.value)}
                      placeholder={`${translate(lang, 'tunnel.shreddedChildLabel', { order: s.idx })}...`}
                      className="w-full min-h-[40px] px-3 rounded-lg border border-[var(--vc-border)] bg-[var(--vc-bg)] text-xs text-[var(--vc-text)]"
                    />
                  ))}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="cat-manual-shred-confirm"
                      disabled={![shred1, shred2, shred3].some((s) => s.trim().length > 0)}
                      onClick={() => {
                        void applyManualShred([shred1, shred2, shred3]);
                        setShred1('');
                        setShred2('');
                        setShred3('');
                        setFallbackTool(null);
                      }}
                      className="vc-btn vc-btn-primary flex-1 min-h-[40px] rounded-xl text-xs font-medium disabled:opacity-40"
                    >
                      {translate(lang, 'hud.confirm')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFallbackTool(null)}
                      className="min-h-[40px] px-3 text-xs text-[var(--vc-text-muted)]"
                    >
                      {translate(lang, 'hud.cancel')}
                    </button>
                  </div>
                </div>
              )}

              {/* Sub-panel: Managed Deferral (Critical requires reason; Normal optional) */}
              {fallbackTool === 'defer' && activeTask && (
                <div
                  ref={fallbackPanelRef}
                  className={`rounded-xl border bg-[var(--vc-surface)] p-3.5 space-y-3 text-xs ${
                    canDeferActive ? 'border-[var(--vc-redline)]/40' : 'border-[var(--vc-border)]'
                  }`}
                >
                  <input
                    type="text"
                    value={deferReason}
                    aria-label={translate(
                      lang,
                      canDeferActive
                        ? 'catPopup.deferReasonPlaceholder'
                        : 'catPopup.deferOptionalReasonPlaceholder'
                    )}
                    onChange={(e) => setDeferReason(e.target.value)}
                    placeholder={translate(
                      lang,
                      canDeferActive
                        ? 'catPopup.deferReasonPlaceholder'
                        : 'catPopup.deferOptionalReasonPlaceholder'
                    )}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-[var(--vc-border)] bg-[var(--vc-bg)] text-xs text-[var(--vc-text)]"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-[var(--vc-text-muted)]">
                      {translate(lang, 'catPopup.deferCustomLabel')}
                    </span>
                    <NumericStepper
                      value={deferHours}
                      onChange={setDeferHours}
                      min={0}
                      max={720}
                      maxDigits={3}
                      unit={translate(lang, 'catPopup.deferHoursUnit')}
                      ariaLabel={translate(lang, 'catPopup.deferHoursUnit')}
                      compact
                    />
                    <NumericStepper
                      value={deferMins}
                      onChange={setDeferMins}
                      min={0}
                      max={59}
                      step={5}
                      maxDigits={2}
                      unit={translate(lang, 'catPopup.deferMinsUnit')}
                      ariaLabel={translate(lang, 'catPopup.deferMinsUnit')}
                      compact
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={canDeferActive && !deferReason.trim()}
                      onClick={() => {
                        void deferCriticalTask(deferReason, computeCustomDeferMinutes());
                        setDeferReason('');
                        setFallbackTool(null);
                      }}
                      className="vc-btn vc-btn-primary flex-1 min-h-[40px] px-3 rounded-xl text-xs disabled:opacity-40"
                    >
                      {translate(lang, 'catPopup.deferApplyCustom')}
                    </button>
                    <button
                      type="button"
                      disabled={canDeferActive && !deferReason.trim()}
                      onClick={() => {
                        void deferCriticalTask(deferReason, 'next_wake_up');
                        setDeferReason('');
                        setFallbackTool(null);
                      }}
                      className="vc-btn flex-1 min-h-[40px] px-3 rounded-xl text-xs disabled:opacity-40"
                    >
                      {translate(lang, 'catPopup.deferNextWake')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFallbackTool(null)}
                      className="min-h-[40px] px-2 text-xs text-[var(--vc-text-muted)]"
                    >
                      {translate(lang, 'hud.cancel')}
                    </button>
                  </div>
                </div>
              )}

              {/* Sub-panel: Offline Reminder Scheduler (card appears ONLY when time arrives) */}
              {fallbackTool === 'reminder' && (
                <div
                  ref={fallbackPanelRef}
                  data-testid="cat-offline-reminder-panel"
                  className="rounded-xl border border-[var(--vc-amber)]/45 bg-[var(--vc-surface)] p-3.5 space-y-3 text-xs"
                >
                  <input
                    type="text"
                    data-testid="cat-offline-reminder-text"
                    value={remDraftText}
                    onChange={(e) => setRemDraftText(e.target.value)}
                    placeholder={translate(lang, 'reminders.addPlaceholder')}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-[var(--vc-border)] bg-[var(--vc-bg)] text-xs text-[var(--vc-text)] focus:outline-none focus:border-[var(--vc-amber)]"
                  />
                  <ReminderDateTimePicker
                    valueMs={remDraftMs}
                    onChangeMs={(ms) => {
                      setRemDraftMs(ms);
                      setRemDraftError(null);
                    }}
                    calendarSystem={settings.calendarSystem ?? 'gregorian'}
                    clockFormat={settings.clockFormat ?? '24h'}
                    uiLanguage={lang}
                    compact
                  />
                  {remDraftError && (
                    <p className="text-xs text-[var(--vc-redline)] leading-5">{remDraftError}</p>
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="cat-offline-reminder-save"
                      disabled={!remDraftText.trim()}
                      onClick={async () => {
                        if (remDraftMs <= Date.now()) {
                          setRemDraftError(
                            lang.toLowerCase().startsWith('fa')
                              ? 'زمان انتخاب‌شده گذشته است؛ یک ساعت آینده انتخاب کن.'
                              : 'Selected time is in the past. Pick a future time.'
                          );
                          return;
                        }
                        if (
                          !isTauriDesktop() &&
                          !isCapacitorNative() &&
                          getCurrentNotificationPermission() === 'default'
                        ) {
                          void requestNotificationPermissionSafe();
                        }
                        const saved = await addReminder({
                          text: remDraftText.trim(),
                          triggerAtMs: remDraftMs,
                        });
                        if (saved) {
                          setRemDraftText('');
                          setRemDraftError(null);
                          setFallbackTool(null);
                        }
                      }}
                      className="vc-btn vc-btn-primary flex-1 min-h-[40px] px-3 rounded-xl text-xs font-medium disabled:opacity-40"
                    >
                      {translate(lang, 'reminders.addBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFallbackTool(null)}
                      className="min-h-[40px] px-3 text-xs text-[var(--vc-text-muted)]"
                    >
                      {translate(lang, 'hud.cancel')}
                    </button>
                  </div>
                </div>
              )}

              {/* Sub-panel: Offline Urge Surfing Pause (1-30m) */}
              {fallbackTool === 'urge' && !isInRest && (
                <div
                  ref={fallbackPanelRef}
                  className="rounded-xl border border-[var(--vc-amber)]/45 bg-[var(--vc-surface)] p-3.5 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <NumericStepper
                      value={urgeMinsDraft}
                      onChange={setUrgeMinsDraft}
                      min={1}
                      max={30}
                      maxDigits={2}
                      unit={translate(lang, 'restPrompt.minutesLabel')}
                      ariaLabel={translate(lang, 'restPrompt.minutesLabel')}
                      testId="cat-offline-urge-mins"
                      compact
                    />
                  </div>
                  <input
                    type="text"
                    data-testid="cat-offline-urge-replacement"
                    value={urgeReplacementDraft}
                    onChange={(e) => setUrgeReplacementDraft(e.target.value)}
                    placeholder={translate(lang, 'catPopup.urgeReplacementPlaceholder')}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-[var(--vc-border)] bg-[var(--vc-bg)] text-xs text-[var(--vc-text)] focus:outline-none focus:border-[var(--vc-amber)]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="cat-offline-urge-start"
                      onClick={async () => {
                        await startUrgeSurfing(
                          urgeReplacementDraft.trim() || undefined,
                          urgeMinsDraft
                        );
                        setUrgeReplacementDraft('');
                        setFallbackTool(null);
                        setOpen(false);
                      }}
                      className="vc-btn vc-btn-primary flex-1 min-h-[40px] px-3 rounded-xl text-xs font-medium"
                    >
                      {translate(lang, 'catPopup.urgeStartBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFallbackTool(null)}
                      className="min-h-[40px] px-3 text-xs text-[var(--vc-text-muted)]"
                    >
                      {translate(lang, 'hud.cancel')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div ref={transcriptEndRef} />
        </div>

        {/* Sticky Conversational Input Footer (Hidden when Offline Mode is active so direct tools take zero-scroll center stage) */}
        {!isOfflineDumbMode && (
          <form
            onSubmit={(e) => void handleSend(e)}
            className="px-3 sm:px-4 py-2.5 sm:py-3 border-t border-[var(--vc-border)] bg-[var(--vc-surface)] space-y-1.5 shrink-0 pb-safe"
          >
            <div className="flex items-end gap-1.5 sm:gap-2">
              <textarea
                ref={inputRef}
                rows={1}
                data-testid="void-chat-input"
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  e.target.style.height = 'auto';
                  e.target.style.height = `${Math.min(160, Math.max(44, e.target.scrollHeight))}px`;
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder={translate(lang, 'catPopup.inputPlaceholder')}
                className="flex-1 min-w-0 min-h-[44px] h-[44px] max-h-40 rounded-2xl border border-[var(--vc-border)] bg-[var(--vc-bg)] px-3.5 py-2.5 text-sm leading-6 text-[var(--vc-text)] placeholder:text-[var(--vc-text-faint)] focus:outline-none focus:border-[var(--vc-amber)] resize-none overflow-y-auto transition-[height] duration-75"
              />
              <button
                type="button"
                data-testid="void-chat-mic"
                onClick={toggleVoice}
                aria-label={translate(lang, listening ? 'bootDump.micStop' : 'bootDump.micStart')}
                title={translate(lang, listening ? 'bootDump.micStop' : 'bootDump.micStart')}
                className={`vc-btn min-h-[44px] min-w-[44px] sm:min-h-[48px] sm:min-w-[48px] rounded-xl flex items-center justify-center shrink-0 ${
                  listening ? 'border-[var(--vc-amber)] text-[var(--vc-amber)]' : ''
                }`}
              >
                {listening ? <VoiceWaveIcon level={voiceLevel} /> : <Mic className="w-5 h-5" />}
              </button>
              <button
                type="submit"
                data-testid="void-chat-send"
                disabled={isAiBusy || !message.trim()}
                aria-label={translate(lang, 'catPopup.send')}
                className="vc-btn vc-btn-primary min-h-[44px] min-w-[44px] sm:min-h-[48px] sm:min-w-[48px] rounded-xl flex items-center justify-center shrink-0 disabled:opacity-40"
              >
                <Send className="w-5 h-5" />
              </button>
            </div>
            {sttError && (
              <ErrorActionBanner
                message={sttError}
                errorKind="stt"
                compact
                onRetry={toggleVoice}
                onDismiss={() => setSttError(null)}
                testId="cat-popup-stt-error"
              />
            )}
          </form>
        )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
