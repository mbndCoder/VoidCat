import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Loader2, Mic, Pencil, Plus, RefreshCw, Settings, Sparkles, Trash2, X } from 'lucide-react';
import { useVoidCatStore } from '../store/useVoidCatStore';
import { getDirectionForLanguage, translate } from '../locales';
import { VoidCatAvatar } from './VoidCatAvatar';
import { VoiceWaveIcon } from './VoiceWaveIcon';
import { BatteryGauge } from './BatteryGauge';
import { ErrorActionBanner } from './ErrorActionBanner';
import { voiceStt } from '../services/stt';
import { shouldUseDemoMode } from '../services/aiAdapter';
import { NumericStepper } from './NumericStepper';
import { shouldSuggestZeroBasedReview } from '../core/logic';
import {
  dismissBackupReminder,
  readBackupReminderTimestamps,
  shouldSuggestBackupReminder,
} from '../core/backupReminder';
import type { TaskPriority } from '../types/voidcat';

export const BootDumpView: React.FC = () => {
  const settings = useVoidCatStore((s) => s.settings);
  const bootDumpDraft = useVoidCatStore((s) => s.bootDumpDraft);
  const setBootDumpDraft = useVoidCatStore((s) => s.setBootDumpDraft);
  const proceedFromBrainDump = useVoidCatStore((s) => s.proceedFromBrainDump);
  const bootDumpReturnStation = useVoidCatStore((s) => s.bootDumpReturnStation);
  const isAiBusy = useVoidCatStore((s) => s.isAiBusy);
  const isOfflineDumbMode = useVoidCatStore((s) => s.isOfflineDumbMode);
  const cancelBootDumpToReturnStation = useVoidCatStore((s) => s.cancelBootDumpToReturnStation);
  const freezeWakeCheckBanner = useVoidCatStore((s) => s.freezeWakeCheckBanner);
  const stagnantProjectReview = useVoidCatStore((s) => s.stagnantProjectReview);
  const resolveStagnantProject = useVoidCatStore((s) => s.resolveStagnantProject);
  const archiveBacklog = useVoidCatStore((s) => s.archiveBacklog);
  const tasks = useVoidCatStore((s) => s.tasks);
  const batteryDraft = useVoidCatStore((s) => s.batteryDraft);
  const memory = useVoidCatStore((s) => s.memory);
  const dismissZeroBasedReview = useVoidCatStore((s) => s.dismissZeroBasedReview);
  const dropStaleBacklogAndParked = useVoidCatStore((s) => s.dropStaleBacklogAndParked);
  const setSkyOverlayOpen = useVoidCatStore((s) => s.setSkyOverlayOpen);
  const openSettingsAt = useVoidCatStore((s) => s.openSettingsAt);
  const constellation = useVoidCatStore((s) => s.constellationPoints);
  const currentSession = useVoidCatStore((s) => s.currentSession);
  const getActiveTask = useVoidCatStore((s) => s.getActiveTask);

  const lang = settings.uiLanguage;
  const dir = getDirectionForLanguage(lang);
  const canReturnFromBootDump = Boolean(bootDumpReturnStation || (currentSession && getActiveTask()));
  const nowMs = Date.now();
  const staleThresholdMs = 7 * 24 * 60 * 60 * 1000;
  const staleParkedCount =
    archiveBacklog.filter((b) => nowMs - b.createdAt >= staleThresholdMs).length +
    tasks.filter((t) => t.status === 'parked_for_tomorrow' && nowMs - t.createdAt >= staleThresholdMs).length;
  const showZeroBasedReview = shouldSuggestZeroBasedReview({
    staleParkedCount,
    batteryPercent: batteryDraft,
    lastZeroBasedReviewAt: memory.lastZeroBasedReviewAt,
    nowMs,
  });
  const [backupDismissedLocal, setBackupDismissedLocal] = useState(false);
  const [demoExampleUsed, setDemoExampleUsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('voidcat_demo_example_used') === '1';
    } catch {
      return false;
    }
  });
  const markDemoExampleUsed = () => {
    setDemoExampleUsed(true);
    try {
      window.localStorage.setItem('voidcat_demo_example_used', '1');
    } catch {
      // ignore storage errors
    }
  };
  const showFirstTimeDemoExample =
    shouldUseDemoMode(settings) &&
    !isOfflineDumbMode &&
    !demoExampleUsed &&
    !bootDumpDraft.trim() &&
    tasks.length === 0 &&
    constellation.length === 0 &&
    !currentSession;
  const backupMeta = readBackupReminderTimestamps();
  const showBackupReminder =
    !backupDismissedLocal &&
    shouldSuggestBackupReminder({
      starsCount: constellation.length,
      lastBackupExportAt: backupMeta.lastBackupExportAt,
      lastBackupPromptDismissedAt: backupMeta.lastBackupPromptDismissedAt,
      nowMs,
    });
  const [listening, setListening] = useState(false);
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [sttError, setSttError] = useState<string | null>(null);

  useEffect(() => {
    if (settings.localSttDownloaded) {
      setSttError(null);
    }
  }, [settings.localSttDownloaded]);

  useEffect(() => {
    return () => {
      voiceStt.stop();
    };
  }, []);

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
      initialText: bootDumpDraft,
      onChunk: (fullText) => setBootDumpDraft(fullText),
      onError: (msg) => setSttError(msg),
      onStateChange: (active) => {
        setListening(active);
        if (!active) setVoiceLevel(0);
      },
      onLevel: (lvl) => setVoiceLevel(lvl),
    });
  };

  return (
    <main className="vc-station-scroll overflow-x-clip">
      <div className="my-auto w-full max-w-xl flex flex-col">
        <div className="flex items-center justify-between mb-6 gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <VoidCatAvatar state="capture" size={92} />
            <h1 className="text-xl font-semibold text-[var(--vc-text)] truncate">
              {translate(lang, 'bootDump.title')}
            </h1>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {isOfflineDumbMode && (
              <span
                data-testid="boot-offline-badge"
                className="px-2 py-1 rounded-lg border border-[var(--vc-amber)]/50 bg-[var(--vc-amber)]/10 text-xs font-medium text-[var(--vc-amber)] shrink-0"
              >
                {translate(lang, 'dumbMode.intentionalTitle')}
              </span>
            )}
            <button
              type="button"
              data-testid="boot-sky-btn"
              onClick={() => setSkyOverlayOpen(true)}
              className="min-h-[44px] px-2.5 text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] flex items-center gap-1.5 shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden min-[380px]:inline">{translate(lang, 'sky.title')}</span>
            </button>
          </div>
        </div>

        {freezeWakeCheckBanner && (
          <div className="mb-4 rounded-xl border border-[var(--vc-amber)]/40 bg-[var(--vc-surface)] p-4 text-xs leading-6 text-[var(--vc-text)]">
            {translate(lang, 'bootDump.freezeWakeBanner')}
          </div>
        )}

        {showBackupReminder && (
          <div
            data-testid="backup-reminder-banner"
            className="mb-4 rounded-xl border border-[var(--vc-border-strong)] bg-[var(--vc-surface)] p-4 space-y-3 text-xs"
          >
            <p className="text-[var(--vc-text)] leading-6">
              {translate(lang, 'bootDump.backupReminder', { stars: constellation.length })}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="backup-reminder-open-btn"
                onClick={() => openSettingsAt('memory')}
                className="vc-btn px-3 py-2 rounded-lg min-h-[40px] text-[var(--vc-amber)]"
              >
                {translate(lang, 'bootDump.backupExportNow')}
              </button>
              <button
                type="button"
                data-testid="backup-reminder-later-btn"
                onClick={() => {
                  dismissBackupReminder();
                  setBackupDismissedLocal(true);
                }}
                className="vc-btn px-3 py-2 rounded-lg min-h-[40px]"
              >
                {translate(lang, 'bootDump.backupLater')}
              </button>
            </div>
          </div>
        )}

        {showZeroBasedReview && (
          <div
            data-testid="zero-based-review-banner"
            className="mb-4 rounded-xl border border-[var(--vc-border-strong)] bg-[var(--vc-surface)] p-4 space-y-3 text-xs"
          >
            <p className="text-[var(--vc-text)] leading-6">
              {translate(lang, 'bootDump.zeroBasedReview', { count: staleParkedCount })}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="zero-based-keep-btn"
                onClick={() => void dismissZeroBasedReview()}
                className="vc-btn px-3 py-2 rounded-lg min-h-[40px]"
              >
                {translate(lang, 'bootDump.zeroBasedKeep')}
              </button>
              <button
                type="button"
                data-testid="zero-based-drop-btn"
                onClick={() => void dropStaleBacklogAndParked()}
                className="vc-btn px-3 py-2 rounded-lg min-h-[40px] text-[var(--vc-amber)]"
              >
                {translate(lang, 'bootDump.zeroBasedDrop')}
              </button>
            </div>
          </div>
        )}

        {stagnantProjectReview && (
          <div className="mb-4 rounded-xl border border-[var(--vc-border-strong)] bg-[var(--vc-surface)] p-4 space-y-3 text-xs">
            <p className="text-[var(--vc-text)] leading-6">
              {translate(lang, 'bootDump.stagnantBanner', { title: stagnantProjectReview.title })}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void resolveStagnantProject(stagnantProjectReview.id, 'keep')}
                className="vc-btn px-3 py-2 rounded-lg min-h-[40px]"
              >
                {translate(lang, 'bootDump.stagnantKeep')}
              </button>
              <button
                type="button"
                onClick={() => void resolveStagnantProject(stagnantProjectReview.id, 'archive')}
                className="vc-btn px-3 py-2 rounded-lg min-h-[40px]"
              >
                {translate(lang, 'bootDump.stagnantArchive')}
              </button>
              <button
                type="button"
                onClick={() => void resolveStagnantProject(stagnantProjectReview.id, 'delete')}
                className="vc-btn px-3 py-2 rounded-lg min-h-[40px] text-[var(--vc-redline)]"
              >
                {translate(lang, 'bootDump.stagnantDelete')}
              </button>
            </div>
          </div>
        )}

        <textarea
          rows={6}
          data-testid="boot-dump-textarea"
          value={bootDumpDraft}
          onChange={(e) => setBootDumpDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              markDemoExampleUsed();
              voiceStt.cancel?.();
              setListening(false);
              setVoiceLevel(0);
              proceedFromBrainDump();
            }
          }}
          placeholder={translate(lang, 'bootDump.placeholder')}
          aria-label={translate(lang, 'bootDump.title')}
          className="w-full rounded-2xl border border-[var(--vc-border)] bg-[var(--vc-surface)] p-4 text-sm sm:text-base leading-7 text-[var(--vc-text)] placeholder:text-[var(--vc-text-faint)] focus:outline-none focus:border-[var(--vc-amber)] resize-y"
        />

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[var(--vc-text-faint)] leading-5">
            {translate(lang, 'bootDump.preAppHint')}
          </p>
          {showFirstTimeDemoExample && (
            <button
              type="button"
              data-testid="boot-fill-example-btn"
              onClick={() => {
                markDemoExampleUsed();
                setBootDumpDraft(translate(lang, 'bootDump.exampleText'));
              }}
              className="text-xs text-[var(--vc-amber)] hover:underline shrink-0 min-h-[32px] px-1"
            >
              {translate(lang, 'bootDump.fillExample')}
            </button>
          )}
        </div>

        {sttError && (
          <ErrorActionBanner
            message={sttError}
            errorKind="stt"
            onRetry={toggleVoice}
            onDismiss={() => setSttError(null)}
            compact
            className="mt-2.5"
            testId="boot-stt-error"
          />
        )}

        <div className="mt-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="boot-mic-btn"
              onClick={toggleVoice}
              aria-label={translate(lang, listening ? 'bootDump.micStop' : 'bootDump.micStart')}
              title={translate(lang, listening ? 'bootDump.micStop' : 'bootDump.micStart')}
              className={`vc-btn min-h-[52px] min-w-[52px] rounded-xl flex items-center justify-center ${
                listening ? 'border-[var(--vc-amber)] bg-[var(--vc-amber-subtle)] text-[var(--vc-amber)]' : ''
              }`}
            >
              {listening ? <VoiceWaveIcon level={voiceLevel} className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
            {canReturnFromBootDump && (
              <button
                type="button"
                data-testid="boot-dump-cancel-btn"
                onClick={() => {
                  voiceStt.cancel?.();
                  setListening(false);
                  setVoiceLevel(0);
                  cancelBootDumpToReturnStation();
                }}
                className="min-h-[48px] px-3.5 text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] transition-colors"
              >
                {translate(lang, bootDumpReturnStation ? 'hud.cancel' : 'hud.back')}
              </button>
            )}
          </div>

          <button
            type="button"
            data-testid="boot-dump-proceed-btn"
            onClick={() => {
              markDemoExampleUsed();
              voiceStt.cancel?.();
              setListening(false);
              setVoiceLevel(0);
              proceedFromBrainDump();
            }}
            aria-label={translate(lang, 'bootDump.proceed')}
            title={translate(lang, 'bootDump.proceed')}
            className="vc-btn vc-btn-primary min-h-[52px] min-w-[60px] rounded-xl flex items-center justify-center"
          >
            {dir === 'rtl' ? (
              <ArrowLeft className="w-5 h-5" />
            ) : (
              <ArrowRight className="w-5 h-5" />
            )}
          </button>
        </div>
      </div>
    </main>
  );
};

export const BootBatteryView: React.FC = () => {
  const settings = useVoidCatStore((s) => s.settings);
  const batteryDraft = useVoidCatStore((s) => s.batteryDraft);
  const setBatteryDraft = useVoidCatStore((s) => s.setBatteryDraft);
  const goBackToBrainDump = useVoidCatStore((s) => s.goBackToBrainDump);
  const confirmBatteryAndEnterTunnel = useVoidCatStore((s) => s.confirmBatteryAndEnterTunnel);
  const isAiBusy = useVoidCatStore((s) => s.isAiBusy);
  const isOfflineDumbMode = useVoidCatStore((s) => s.isOfflineDumbMode);
  const lang = settings.uiLanguage;

  return (
    <main className="vc-station-scroll overflow-x-clip">
      <div className="my-auto w-full max-w-md flex flex-col items-center text-center">
        <VoidCatAvatar state={isAiBusy ? 'thinking' : isOfflineDumbMode ? 'offline' : 'battery_check'} size={136} className="mb-6 vc-landscape-compact-avatar" />
        <h1 className="text-xl font-semibold text-[var(--vc-text)] mb-6">
          {translate(lang, 'bootBattery.title')}
        </h1>
        {isOfflineDumbMode && (
          <span
            data-testid="battery-offline-badge"
            className="mb-4 px-2.5 py-1 rounded-lg border border-[var(--vc-amber)]/50 bg-[var(--vc-amber)]/10 text-xs font-medium text-[var(--vc-amber)]"
          >
            {translate(lang, 'dumbMode.intentionalTitle')}
          </span>
        )}

        <div className="w-full rounded-2xl border border-[var(--vc-border)] bg-[var(--vc-surface)] p-6 mb-5">
          <BatteryGauge
            value={batteryDraft}
            onChange={setBatteryDraft}
            ariaLabel={translate(lang, 'bootBattery.title')}
            testIdPrefix="battery"
          />
        </div>

        <div className="w-full flex flex-col gap-3">
          <button
            type="button"
            data-testid="boot-battery-confirm-btn"
            disabled={isAiBusy}
            onClick={() => void confirmBatteryAndEnterTunnel()}
            className="vc-btn vc-btn-primary w-full min-h-[50px] rounded-xl text-sm font-medium disabled:opacity-50"
          >
            {isAiBusy
              ? translate(lang, 'bootBattery.processing')
              : translate(lang, 'bootBattery.enterTunnel')}
          </button>
          <div className="flex items-center justify-start gap-2 pt-1">
            <button
              type="button"
              data-testid="boot-battery-back-btn"
              disabled={isAiBusy}
              onClick={goBackToBrainDump}
              className="min-h-[44px] px-3 text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] disabled:opacity-40 transition-colors"
            >
              {translate(lang, 'hud.back')}
            </button>
          </div>
        </div>
      </div>
    </main>
  );
};

export const DumbModeView: React.FC = () => {
  const settings = useVoidCatStore((s) => s.settings);
  const lastAiErrorKind = useVoidCatStore((s) => s.lastAiErrorKind);
  const lastAiErrorMessage = useVoidCatStore((s) => s.lastAiErrorMessage);
  const dumbModeDrafts = useVoidCatStore((s) => s.dumbModeDrafts);
  const bootDumpDraft = useVoidCatStore((s) => s.bootDumpDraft);
  const setBootDumpDraft = useVoidCatStore((s) => s.setBootDumpDraft);
  const batteryDraft = useVoidCatStore((s) => s.batteryDraft);
  const bootDumpReturnStation = useVoidCatStore((s) => s.bootDumpReturnStation);
  const isAiBusy = useVoidCatStore((s) => s.isAiBusy);
  const setBatteryDraft = useVoidCatStore((s) => s.setBatteryDraft);
  const addDumbModeDraft = useVoidCatStore((s) => s.addDumbModeDraft);
  const removeDumbModeDraft = useVoidCatStore((s) => s.removeDumbModeDraft);
  const updateDumbModeDraft = useVoidCatStore((s) => s.updateDumbModeDraft);
  const enterTunnelFromDumbMode = useVoidCatStore((s) => s.enterTunnelFromDumbMode);
  const reconnectAI = useVoidCatStore((s) => s.reconnectAI);
  const cancelActiveAiOperation = useVoidCatStore((s) => s.cancelActiveAiOperation);
  const confirmBatteryAndEnterTunnel = useVoidCatStore((s) => s.confirmBatteryAndEnterTunnel);
  const goBackFromDumbMode = useVoidCatStore((s) => s.goBackFromDumbMode);
  const openSettingsAt = useVoidCatStore((s) => s.openSettingsAt);

  const lang = settings.uiLanguage;
  const isErrorFallback = Boolean(lastAiErrorKind || lastAiErrorMessage);
  const [newTitle, setNewTitle] = useState('');
  const [newPriority, setNewPriority] = useState<TaskPriority>('NORMAL');
  const [newMinutes, setNewMinutes] = useState(15);
  const [showEnergyPicker, setShowEnergyPicker] = useState(false);
  const [duplicateNotice, setDuplicateNotice] = useState(false);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editMinutes, setEditMinutes] = useState(15);
  const [editPriority, setEditPriority] = useState<TaskPriority>('NORMAL');

  const startEditDraft = (item: { id: string; title: string; estimatedMinutes: number; priority: TaskPriority }) => {
    setEditingDraftId(item.id);
    setEditTitle(item.title);
    setEditMinutes(item.estimatedMinutes);
    setEditPriority(item.priority);
  };

  const commitEditDraft = () => {
    if (!editingDraftId) return;
    const trimmed = editTitle.trim();
    if (!trimmed) return;
    updateDumbModeDraft(editingDraftId, {
      title: trimmed,
      estimatedMinutes: editMinutes,
      priority: editPriority,
    });
    setEditingDraftId(null);
  };

  useEffect(() => {
    if (!duplicateNotice) return;
    const t = setTimeout(() => setDuplicateNotice(false), 3000);
    return () => clearTimeout(t);
  }, [duplicateNotice]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const added = addDumbModeDraft(newTitle, newPriority, newMinutes);
    if (!added) {
      setDuplicateNotice(true);
      return;
    }
    setDuplicateNotice(false);
    setNewTitle('');
    setNewPriority('NORMAL');
    setNewMinutes(15);
  };

  const handleEnterTunnel = async () => {
    if (newTitle.trim()) {
      const added = addDumbModeDraft(newTitle, newPriority, newMinutes);
      if (added) {
        setDuplicateNotice(false);
        setNewTitle('');
        setNewPriority('NORMAL');
        setNewMinutes(15);
      }
    }
    await enterTunnelFromDumbMode();
  };

  return (
    <main className="vc-station-scroll overflow-x-clip">
      <div className="my-auto w-full max-w-xl space-y-5 min-w-0">
        <div className="flex items-center gap-4 min-w-0">
          <VoidCatAvatar state="offline" size={108} />
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold text-[var(--vc-text)] break-words">
              {translate(lang, isErrorFallback ? 'dumbMode.title' : 'dumbMode.intentionalTitle')}
            </h1>
            {!lastAiErrorMessage && (
              <p className="text-xs text-[var(--vc-text-muted)] leading-5 mt-1 break-words [overflow-wrap:anywhere]">
                {translate(
                  lang,
                  !isErrorFallback
                    ? 'dumbMode.intentionalSubtitle'
                    : lastAiErrorKind === 'auth_or_quota'
                      ? 'dumbMode.authError'
                      : 'dumbMode.networkError'
                )}
              </p>
            )}
          </div>
        </div>

        {lastAiErrorMessage && (
          <ErrorActionBanner
            message={lastAiErrorMessage}
            errorKind={lastAiErrorKind}
            testId="dumb-mode-error-detail"
          />
        )}

        {/* Recovery & optional Energy bar row */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="dumb-mode-reconnect-btn"
            disabled={isAiBusy}
            onClick={async () => {
              const ok = await reconnectAI();
              if (ok && useVoidCatStore.getState().bootDumpDraft.trim()) {
                await confirmBatteryAndEnterTunnel();
              }
            }}
            className="vc-btn min-h-[40px] px-3.5 rounded-xl text-xs flex items-center gap-1.5 disabled:opacity-50"
          >
            {isAiBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--vc-amber)]" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>{translate(lang, isAiBusy ? 'hud.aiConnecting' : 'hud.reconnectAi')}</span>
          </button>
          {isAiBusy && (
            <button
              type="button"
              data-testid="dumb-mode-cancel-btn"
              onClick={cancelActiveAiOperation}
              className="vc-btn min-h-[40px] px-3 rounded-xl text-xs text-[var(--vc-text-muted)] flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              <span>{translate(lang, 'hud.cancel')}</span>
            </button>
          )}
          {!lastAiErrorMessage && !isAiBusy && (
            <button
              type="button"
              data-testid="dumb-mode-settings-btn"
              onClick={() => openSettingsAt('ai')}
              className="vc-btn min-h-[40px] px-3.5 rounded-xl text-xs text-[var(--vc-text-muted)] flex items-center gap-1.5"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>{translate(lang, 'hud.settings')}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="dumb-mode-energy-toggle"
            onClick={() => setShowEnergyPicker((v) => !v)}
            className={`vc-btn min-h-[40px] px-3.5 rounded-xl text-xs ms-auto ${
              showEnergyPicker
                ? 'border-[var(--vc-amber)] text-[var(--vc-text)]'
                : 'text-[var(--vc-text-muted)]'
            }`}
          >
            {translate(lang, 'dumbMode.energyLabel', { percent: batteryDraft })}
          </button>
        </div>

        {showEnergyPicker && (
          <div className="rounded-2xl border border-[var(--vc-border)] bg-[var(--vc-surface)] p-4">
            <BatteryGauge
              compact
              value={batteryDraft}
              onChange={setBatteryDraft}
              ariaLabel={translate(lang, 'bootBattery.title')}
              testIdPrefix="dumb-battery"
            />
          </div>
        )}

        {/* Show preserved raw text ONLY if the user landed here from an AI fallback with unparsed text */}
        {bootDumpDraft.trim() && (
          <div
            data-testid="dumb-mode-source-dump"
            className="rounded-2xl border border-[var(--vc-border)] bg-[var(--vc-surface)] p-3.5 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--vc-text-muted)]">
                {translate(lang, 'bootDump.title')}
              </span>
              <button
                type="button"
                data-testid="dumb-mode-clear-source-btn"
                onClick={() => setBootDumpDraft('')}
                aria-label={translate(lang, 'hud.close')}
                className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded-lg text-[var(--vc-text-faint)] hover:text-[var(--vc-text)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p
              dir="auto"
              className="text-xs leading-6 text-[var(--vc-text)] whitespace-pre-wrap break-words max-h-28 overflow-y-auto"
            >
              {bootDumpDraft}
            </p>
          </div>
        )}

        {/* Manual draft task form */}
        <form
          onSubmit={handleAdd}
          className="rounded-2xl border border-[var(--vc-border)] bg-[var(--vc-surface)] p-4 space-y-3"
        >
          <input
            type="text"
            data-testid="dumb-mode-add-input"
            value={newTitle}
            onChange={(e) => {
              setNewTitle(e.target.value);
              if (duplicateNotice) setDuplicateNotice(false);
            }}
            placeholder={translate(lang, 'dumbMode.addPlaceholder')}
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] text-sm text-[var(--vc-text)] focus:outline-none focus:border-[var(--vc-amber)]"
          />
          {duplicateNotice && (
            <p
              data-testid="dumb-mode-duplicate-notice"
              role="status"
              className="text-xs text-[var(--vc-amber)]"
            >
              {translate(lang, 'dumbMode.duplicateToast')}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-xs">
              <label className="flex items-center gap-2 cursor-pointer text-[var(--vc-text-muted)]">
                <input
                  type="checkbox"
                  className="vc-check"
                  checked={newPriority === 'CRITICAL'}
                  onChange={(e) => setNewPriority(e.target.checked ? 'CRITICAL' : 'NORMAL')}
                />
                <span>{translate(lang, 'dumbMode.criticalToggle')}</span>
              </label>
              <NumericStepper
                value={newMinutes}
                onChange={setNewMinutes}
                min={1}
                max={180}
                maxDigits={3}
                unit={translate(lang, 'restPrompt.minutesLabel')}
                ariaLabel={translate(lang, 'restPrompt.minutesLabel')}
                testId="dumb-new-minutes"
                compact
              />
            </div>
            <button
              type="submit"
              data-testid="dumb-mode-add-btn"
              className="vc-btn min-h-[42px] px-4 rounded-xl text-xs flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>{translate(lang, 'dumbMode.addTask')}</span>
            </button>
          </div>
        </form>

        {dumbModeDrafts.length > 0 && (
          <div className="space-y-2.5">
            {dumbModeDrafts.map((item) => {
              const isEditing = editingDraftId === item.id;
              return (
                <div
                  key={item.id}
                  data-testid="dumb-draft-row"
                  className="rounded-xl border border-[var(--vc-border)] bg-[var(--vc-surface)] p-3.5 space-y-2.5 min-w-0"
                >
                  {isEditing ? (
                    <div className="space-y-2.5">
                      <textarea
                        rows={2}
                        data-testid="dumb-draft-edit-textarea"
                        value={editTitle}
                        aria-label={translate(lang, 'dumbMode.addPlaceholder')}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setEditingDraftId(null);
                          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                            e.preventDefault();
                            commitEditDraft();
                          }
                        }}
                        className="w-full rounded-xl border border-[var(--vc-amber)] bg-[var(--vc-bg)] px-3 py-2 text-sm leading-6 text-[var(--vc-text)] focus:outline-none resize-y"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <NumericStepper
                            value={editMinutes}
                            onChange={setEditMinutes}
                            min={1}
                            max={180}
                            maxDigits={3}
                            unit={translate(lang, 'restPrompt.minutesLabel')}
                            ariaLabel={translate(lang, 'restPrompt.minutesLabel')}
                            compact
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setEditPriority((p) => (p === 'CRITICAL' ? 'NORMAL' : 'CRITICAL'))
                            }
                            className={`px-2.5 py-1.5 text-xs rounded-lg border shrink-0 ${
                              editPriority === 'CRITICAL'
                                ? 'border-[var(--vc-redline)] text-[var(--vc-redline)]'
                                : 'border-[var(--vc-border)] text-[var(--vc-text-muted)]'
                            }`}
                          >
                            {translate(
                              lang,
                              editPriority === 'CRITICAL' ? 'badges.critical' : 'badges.normal'
                            )}
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            data-testid="dumb-draft-save-btn"
                            onClick={commitEditDraft}
                            aria-label={translate(lang, 'hud.save')}
                            className="vc-btn vc-btn-primary min-h-[38px] px-3 rounded-lg text-xs inline-flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{translate(lang, 'hud.save')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingDraftId(null)}
                            aria-label={translate(lang, 'hud.cancel')}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-[var(--vc-border)] text-[var(--vc-text-muted)] hover:text-[var(--vc-text)]"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p
                        dir="auto"
                        className="text-sm leading-6 text-[var(--vc-text)] whitespace-pre-wrap break-words [overflow-wrap:anywhere]"
                      >
                        {item.title}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--vc-border)]/60">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-timer text-[var(--vc-text-muted)]">
                            {item.estimatedMinutes} {translate(lang, 'restPrompt.minutesLabel')}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateDumbModeDraft(item.id, {
                                priority: item.priority === 'CRITICAL' ? 'NORMAL' : 'CRITICAL',
                              })
                            }
                            className={`min-h-[34px] px-3 py-1 text-xs rounded-lg border shrink-0 transition-colors ${
                              item.priority === 'CRITICAL'
                                ? 'border-[var(--vc-redline)] text-[var(--vc-redline)]'
                                : 'border-[var(--vc-border)] text-[var(--vc-text-muted)]'
                            }`}
                          >
                            {translate(
                              lang,
                              item.priority === 'CRITICAL' ? 'badges.critical' : 'badges.normal'
                            )}
                          </button>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            data-testid="dumb-draft-edit-btn"
                            onClick={() => startEditDraft(item)}
                            aria-label={translate(lang, 'sky.editNote')}
                            title={translate(lang, 'sky.editNote')}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[var(--vc-text-muted)] hover:text-[var(--vc-amber)] hover:bg-[var(--vc-bg)]/60 transition-colors"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            data-testid="dumb-draft-delete-btn"
                            onClick={() => removeDumbModeDraft(item.id)}
                            aria-label={translate(lang, 'hud.delete')}
                            title={translate(lang, 'hud.delete')}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[var(--vc-text-muted)] hover:text-[var(--vc-redline)] hover:bg-[var(--vc-bg)]/60 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-col gap-2">
          <button
            type="button"
            data-testid="dumb-mode-enter-btn"
            onClick={() => void handleEnterTunnel()}
            className="vc-btn vc-btn-primary w-full min-h-[50px] rounded-xl text-sm font-medium"
          >
            {translate(lang, 'dumbMode.enterTunnel')}
          </button>
          <div className="flex items-center justify-start pt-0.5">
            <button
              type="button"
              data-testid="dumb-mode-back-btn"
              onClick={goBackFromDumbMode}
              className="min-h-[44px] px-3 text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] transition-colors"
            >
              {translate(lang, bootDumpReturnStation ? 'hud.cancel' : 'hud.back')}
            </button>
          </div>
        </div>
      </div>
    </main>
  );
};
