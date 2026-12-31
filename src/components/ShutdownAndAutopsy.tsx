import React, { useEffect, useState } from 'react';
import { Mic, PauseCircle, Power } from 'lucide-react';
import { useVoidCatStore } from '../store/useVoidCatStore';
import { translate } from '../locales';
import { getActiveDailyTelemetry, isSameLocalCalendarDayOrWithin24h, computeParkableCriticalTasks } from '../core/logic';
import { voiceStt } from '../services/stt';
import { VoidCatAvatar } from './VoidCatAvatar';
import { VoiceWaveIcon } from './VoiceWaveIcon';
import { ErrorActionBanner } from './ErrorActionBanner';

export const ShutdownValidationView: React.FC = () => {
  const settings = useVoidCatStore((s) => s.settings);
  const tasks = useVoidCatStore((s) => s.tasks);
  const activeSessionId = useVoidCatStore((s) => s.activeSessionId);
  const activeTimerId = useVoidCatStore((s) => s.activeTimerId);
  const activeRestTimerId = useVoidCatStore((s) => s.activeRestTimerId);
  const shutdownIsEmptyWake = useVoidCatStore((s) => s.shutdownIsEmptyWake);
  const confirmEmptyWakeSleep = useVoidCatStore((s) => s.confirmEmptyWakeSleep);
  const chooseTemporaryNap = useVoidCatStore((s) => s.chooseTemporaryNap);
  const chooseFullEndDay = useVoidCatStore((s) => s.chooseFullEndDay);
  const cancelShutdown = useVoidCatStore((s) => s.cancelShutdown);

  const lang = settings.uiLanguage;
  const [mindParkingStep, setMindParkingStep] = useState(false);
  const settingsOpen = useVoidCatStore((s) => s.settingsOpen);
  const catPopupOpen = useVoidCatStore((s) => s.catPopupOpen);
  const skyOverlayOpen = useVoidCatStore((s) => s.skyOverlayOpen);

  useEffect(() => {
    if (settingsOpen || catPopupOpen || skyOverlayOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        cancelShutdown();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cancelShutdown, settingsOpen, catPopupOpen, skyOverlayOpen]);

  const sessionTasks = tasks.filter((t) => !activeSessionId || t.sessionId === activeSessionId);
  const { parked: openCritical } = computeParkableCriticalTasks(sessionTasks);
  const hasRunningTimer = Boolean(activeTimerId || activeRestTimerId);

  const handleFullEndClick = () => {
    if (openCritical.length > 0 && !mindParkingStep) {
      setMindParkingStep(true);
      return;
    }
    void chooseFullEndDay(true);
  };

  return (
    <main className="vc-station-scroll overflow-x-clip">
      <div className="my-auto w-full max-w-xl flex flex-col items-center text-center">
        <VoidCatAvatar state="stargazer" size={124} className="mb-4 vc-landscape-compact-avatar" />

        {shutdownIsEmptyWake ? (
          <div className="w-full max-w-md flex flex-col items-center">
            <h1 className="text-xl font-semibold text-[var(--vc-text)] mb-2 text-balance">
              {translate(lang, 'shutdown.emptyTitle')}
            </h1>
            <p className="text-sm text-[var(--vc-text-muted)] leading-6 mb-6">
              {translate(lang, 'shutdown.emptyBody')}
            </p>
            <div className="w-full flex flex-col gap-2.5">
              <button
                type="button"
                data-testid="shutdown-empty-confirm-btn"
                onClick={() => void confirmEmptyWakeSleep()}
                className="vc-btn vc-btn-primary w-full min-h-[48px] px-5 rounded-xl text-sm font-medium flex items-center justify-center gap-2"
              >
                <Power className="w-4 h-4 shrink-0" />
                <span>{translate(lang, 'shutdown.emptyConfirmBtn')}</span>
              </button>
              <button
                type="button"
                data-testid="shutdown-cancel-btn"
                onClick={cancelShutdown}
                className="w-full min-h-[44px] text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] transition-colors"
              >
                {translate(lang, 'hud.cancel')}
              </button>
            </div>
          </div>
        ) : !mindParkingStep ? (
          <>
            <h1 className="text-lg sm:text-xl font-semibold text-[var(--vc-text)] mb-1.5 text-balance">
              {translate(lang, 'shutdown.title')}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--vc-text-muted)] leading-6 mb-5 max-w-md">
              {translate(lang, 'shutdown.subtitle')}
            </p>

            {hasRunningTimer && (
              <p className="text-xs text-[var(--vc-amber)] mb-4 max-w-md leading-5">
                {translate(lang, 'shutdown.activeTimerNotice')}
              </p>
            )}

            {/* Compact equal-height no-scroll cards (zero numbering) */}
            <div className="w-full grid sm:grid-cols-2 gap-3 text-start mb-4 items-stretch">
              <section
                data-testid="shutdown-nap-card"
                className="rounded-2xl border border-[var(--vc-border)] bg-[var(--vc-surface)] p-4 flex flex-col justify-between gap-3.5"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-[var(--vc-text)]">
                    <PauseCircle className="w-4 h-4 text-[var(--vc-text-muted)] shrink-0" strokeWidth={1.75} />
                    <h2 className="text-sm font-semibold">
                      {translate(lang, 'shutdown.napTitle')}
                    </h2>
                  </div>
                  <p className="text-xs text-[var(--vc-text-muted)] leading-5">
                    {translate(lang, 'shutdown.napDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="shutdown-temp-nap-btn"
                  onClick={() => void chooseTemporaryNap()}
                  className="vc-btn w-full min-h-[44px] px-4 rounded-xl text-xs font-medium"
                >
                  {translate(lang, 'shutdown.tempNapBtn')}
                </button>
              </section>

              <section
                data-testid="shutdown-full-card"
                className="rounded-2xl border border-[var(--vc-amber)]/45 bg-[var(--vc-surface)] p-4 flex flex-col justify-between gap-3.5"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-[var(--vc-text)]">
                    <Power className="w-4 h-4 text-[var(--vc-amber)] shrink-0" strokeWidth={1.75} />
                    <h2 className="text-sm font-semibold">
                      {translate(lang, 'shutdown.fullEndTitle')}
                    </h2>
                  </div>
                  <p className="text-xs text-[var(--vc-text-muted)] leading-5">
                    {translate(lang, 'shutdown.fullEndDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="shutdown-full-end-btn"
                  onClick={handleFullEndClick}
                  className="vc-btn vc-btn-primary w-full min-h-[44px] px-4 rounded-xl text-xs font-medium"
                >
                  {translate(lang, 'shutdown.fullEndBtn')}
                </button>
              </section>
            </div>

            <button
              type="button"
              data-testid="shutdown-cancel-btn"
              onClick={cancelShutdown}
              className="min-h-[44px] px-6 text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] transition-colors"
            >
              {translate(lang, 'hud.cancel')}
            </button>
          </>
        ) : (
          <div className="w-full max-w-md flex flex-col items-center">
            <h1 className="text-lg font-semibold text-[var(--vc-text)] mb-2">
              {translate(lang, 'shutdown.mindParkingTitle')}
            </h1>
            <p className="text-xs text-[var(--vc-text-muted)] leading-6 mb-4">
              {translate(lang, 'shutdown.mindParkingBody')}
            </p>
            <ul className="w-full text-start space-y-2 mb-5">
              {openCritical.map((item) => {
                const children = sessionTasks.filter((t) => t.parentTaskId === item.id);
                const doneChildren = children.filter((t) => t.status === 'done').length;
                return (
                  <li
                    key={item.id}
                    className="rounded-xl border border-[var(--vc-redline)]/40 bg-[var(--vc-surface)] px-4 py-3 text-sm text-[var(--vc-text)] flex items-center justify-between gap-3"
                  >
                    <span className="min-w-0 break-words [overflow-wrap:anywhere]">{item.title}</span>
                    {children.length > 0 && (
                      <span className="font-timer text-xs text-[var(--vc-text-muted)] shrink-0">
                        {doneChildren}/{children.length}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="w-full flex flex-col gap-2.5">
              <button
                type="button"
                data-testid="shutdown-park-continue-btn"
                onClick={() => void chooseFullEndDay(true)}
                className="vc-btn vc-btn-primary w-full min-h-[48px] px-5 rounded-xl text-sm font-medium"
              >
                {translate(lang, 'shutdown.parkAndContinue')}
              </button>
              <button
                type="button"
                onClick={cancelShutdown}
                className="vc-btn w-full min-h-[44px] px-5 rounded-xl text-xs text-[var(--vc-text-muted)]"
              >
                {translate(lang, 'hud.returnToTunnel')}
              </button>
              <button
                type="button"
                onClick={() => setMindParkingStep(false)}
                className="w-full min-h-[44px] text-xs text-[var(--vc-text-faint)] hover:text-[var(--vc-text)]"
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

export const SocraticAutopsyView: React.FC = () => {
  const settings = useVoidCatStore((s) => s.settings);
  const autopsyState = useVoidCatStore((s) => s.autopsyState);
  const currentSession = useVoidCatStore((s) => s.currentSession);
  const tasks = useVoidCatStore((s) => s.tasks);
  const timerSessions = useVoidCatStore((s) => s.timerSessions);
  const constellationPoints = useVoidCatStore((s) => s.constellationPoints);
  const isAiBusy = useVoidCatStore((s) => s.isAiBusy);
  const isOfflineDumbMode = useVoidCatStore((s) => s.isOfflineDumbMode);
  const submitAutopsyReply = useVoidCatStore((s) => s.submitAutopsyReply);
  const completeNightlyWipeAndPlotStar = useVoidCatStore((s) => s.completeNightlyWipeAndPlotStar);
  const cancelAutopsy = useVoidCatStore((s) => s.cancelAutopsy);
  const settingsOpen = useVoidCatStore((s) => s.settingsOpen);
  const catPopupOpen = useVoidCatStore((s) => s.catPopupOpen);
  const skyOverlayOpen = useVoidCatStore((s) => s.skyOverlayOpen);

  const lang = settings.uiLanguage;
  const [reply, setReply] = useState('');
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

  useEffect(() => {
    if (settingsOpen || catPopupOpen || skyOverlayOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isAiBusy) {
        voiceStt.stop();
        setListening(false);
        cancelAutopsy();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cancelAutopsy, isAiBusy, settingsOpen, catPopupOpen, skyOverlayOpen]);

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
      initialText: reply,
      onChunk: (text) => setReply(text),
      onError: (err) => setSttError(err),
      onStateChange: (active) => {
        setListening(active);
        if (!active) setVoiceLevel(0);
      },
      onLevel: (lvl) => setVoiceLevel(lvl),
    });
  };

  const latestStar =
    constellationPoints.length > 0
      ? [...constellationPoints].sort((a, b) => b.timestamp - a.timestamp)[0]
      : null;
  const hasRecentStarWithin24h = Boolean(
    latestStar && isSameLocalCalendarDayOrWithin24h(latestStar.timestamp)
  );
  const sessionTasks = tasks.filter((t) => !currentSession || t.sessionId === currentSession.id);
  const telemetry = getActiveDailyTelemetry(currentSession, sessionTasks, timerSessions);
  const verifiedRootDoneCount = sessionTasks.filter(
    (t) => t.parentTaskId === null && t.status === 'done' && !t.isSuspectFakeSwipe
  ).length;
  const suspectRootDoneCount = sessionTasks.filter(
    (t) => t.parentTaskId === null && t.status === 'done' && t.isSuspectFakeSwipe
  ).length;
  const hasRealWorkForStar = verifiedRootDoneCount > 0 || telemetry.deepWorkMinutes > 0;

  const handleSendReply = async () => {
    if (isAiBusy) return;
    const trimmed = reply.trim();
    if (!trimmed) return;
    voiceStt.cancel?.();
    setListening(false);
    setVoiceLevel(0);
    setReply('');
    await submitAutopsyReply(trimmed);
  };

  return (
    <main className="vc-station-scroll overflow-x-clip">
      <div className="my-auto w-full max-w-lg flex flex-col items-center pb-6">
        <VoidCatAvatar
          state={isAiBusy ? 'thinking' : isOfflineDumbMode ? 'offline' : 'stargazer'}
          size={136}
          className="mb-5 vc-landscape-compact-avatar"
        />
        {autopsyState?.mode === 'weekly' && (
          <p
            data-testid="weekly-autopsy-badge"
            className="text-xs font-medium text-[var(--vc-amber)] mb-1.5"
          >
            {translate(lang, 'autopsy.weeklySubtitle')}
          </p>
        )}
        <h1 className="text-lg font-semibold text-[var(--vc-text)] mb-5">
          {translate(
            lang,
            autopsyState?.mode === 'weekly'
              ? 'autopsy.weeklyTitle'
              : autopsyState?.mode === 'catch_up'
                ? 'autopsy.catchUpTitle'
                : 'autopsy.title'
          )}
        </h1>

        <div className="w-full rounded-2xl border border-[var(--vc-border)] bg-[var(--vc-surface)] p-5 sm:p-6 space-y-4">
          {autopsyState?.effortRecognition && (
            <p className="text-sm font-medium text-[var(--vc-text)] leading-7 break-words [overflow-wrap:anywhere]">
              {autopsyState.effortRecognition}
            </p>
          )}

          <p className="text-sm text-[var(--vc-text-muted)] leading-7 whitespace-pre-line break-words [overflow-wrap:anywhere]">
            {autopsyState?.dialogue || translate(lang, 'autopsy.offlineSummary')}
          </p>

          {autopsyState?.stage === 'question' && autopsyState.question && (
            <div className="pt-3 border-t border-[var(--vc-border)] space-y-3">
              <p className="text-sm text-[var(--vc-text)] leading-7 break-words [overflow-wrap:anywhere]">
                {autopsyState.question}
              </p>
              <div className="space-y-2.5">
                <textarea
                  rows={3}
                  value={reply}
                  aria-label={translate(lang, 'autopsy.replyPlaceholder')}
                  onChange={(e) => {
                    setReply(e.target.value);
                    e.target.style.height = 'auto';
                    e.target.style.height = `${Math.min(200, Math.max(88, e.target.scrollHeight))}px`;
                  }}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendReply();
                    }
                  }}
                  placeholder={translate(lang, 'autopsy.replyPlaceholder')}
                  className="w-full min-h-[88px] max-h-52 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] px-4 py-3 text-sm leading-6 text-[var(--vc-text)] placeholder:text-[var(--vc-text-faint)] focus:outline-none focus:border-[var(--vc-amber)] resize-none overflow-y-auto"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={toggleVoice}
                    aria-label={translate(lang, listening ? 'bootDump.micStop' : 'bootDump.micStart')}
                    className={`vc-btn min-h-[46px] min-w-[46px] rounded-xl flex items-center justify-center shrink-0 ${
                      listening ? 'border-[var(--vc-amber)] bg-[var(--vc-amber-subtle)] text-[var(--vc-amber)]' : ''
                    }`}
                  >
                    {listening ? <VoiceWaveIcon level={voiceLevel} className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    disabled={isAiBusy || !reply.trim()}
                    onClick={() => void handleSendReply()}
                    className="vc-btn vc-btn-primary flex-1 min-h-[46px] rounded-xl text-sm font-medium disabled:opacity-50"
                  >
                    {translate(lang, 'autopsy.sendReply')}
                  </button>
                </div>
              </div>
              {sttError && (
                <ErrorActionBanner
                  message={sttError}
                  errorKind="stt"
                  compact
                  onRetry={toggleVoice}
                  onDismiss={() => setSttError(null)}
                  testId="autopsy-stt-error"
                />
              )}
            </div>
          )}
        </div>

        {/* Always-accessible close & plot star actions (honest star eligibility + 24h protection) */}
        <div className="w-full mt-5 space-y-2.5">
          {!hasRealWorkForStar ? (
            <div className="w-full space-y-2">
              <p
                data-testid="autopsy-no-star-notice"
                className="text-xs text-[var(--vc-text-faint)] text-center leading-5"
              >
                {translate(
                  lang,
                  suspectRootDoneCount > 0
                    ? 'returnGate.starUnverifiedOnly'
                    : 'returnGate.starNoneYet'
                )}
              </p>
              <button
                type="button"
                data-testid="autopsy-finish-wipe-btn"
                disabled={isAiBusy}
                onClick={() => void completeNightlyWipeAndPlotStar('new')}
                className={`vc-btn w-full min-h-[48px] rounded-xl text-sm font-medium disabled:opacity-50 ${
                  autopsyState?.stage === 'question' ? '' : 'vc-btn-primary'
                }`}
              >
                {translate(lang, 'shutdown.emptyConfirmBtn')}
              </button>
            </div>
          ) : hasRecentStarWithin24h ? (
            <div className="w-full space-y-2">
              <p className="text-xs text-[var(--vc-text-faint)] text-center leading-5">
                {translate(lang, 'autopsy.recentStarNotice')}
              </p>
              <div className="grid sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  data-testid="autopsy-update-today-star-btn"
                  disabled={isAiBusy}
                  onClick={() => void completeNightlyWipeAndPlotStar('update_today')}
                  className="vc-btn vc-btn-primary min-h-[48px] px-4 rounded-xl text-xs font-medium disabled:opacity-50"
                >
                  {translate(lang, 'autopsy.updateTodayStar')}
                </button>
                <button
                  type="button"
                  data-testid="autopsy-finish-wipe-btn"
                  disabled={isAiBusy}
                  onClick={() => void completeNightlyWipeAndPlotStar('new')}
                  className="vc-btn min-h-[48px] px-4 rounded-xl text-xs text-[var(--vc-text-muted)] disabled:opacity-50"
                >
                  {translate(lang, 'autopsy.plotNewStar')}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              data-testid="autopsy-finish-wipe-btn"
              disabled={isAiBusy}
              onClick={() => void completeNightlyWipeAndPlotStar('new')}
              className={`vc-btn w-full min-h-[48px] rounded-xl text-sm font-medium disabled:opacity-50 ${
                autopsyState?.stage === 'question' ? '' : 'vc-btn-primary'
              }`}
            >
              {translate(
                lang,
                autopsyState?.stage === 'question' ? 'autopsy.quickSkip' : 'autopsy.finishWipe'
              )}
            </button>
          )}
          <div className="flex items-center justify-center pt-0.5">
            <button
              type="button"
              data-testid="autopsy-back-btn"
              disabled={isAiBusy}
              onClick={() => {
                voiceStt.stop();
                setListening(false);
                cancelAutopsy();
              }}
              className="min-h-[44px] px-5 text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] disabled:opacity-40 transition-colors"
            >
              {translate(lang, 'hud.back')}
            </button>
          </div>
        </div>
      </div>
    </main>
  );
};
