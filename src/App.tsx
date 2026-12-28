import { Component, Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useVoidCatStore } from './store/useVoidCatStore';
import { getDirectionForLanguage, translate } from './locales';
import {
  calcRestRemainingAndOvertime,
  calcTaskAccumulatedWorkMs,
  formatTimerMMSS,
} from './core/logic';
import { isTauriDesktop, setImmersiveFullscreen } from './services/platformBridge';
import { preloadVoidCatAvatars } from './components/VoidCatAvatar';
import { FixedHud } from './components/FixedHud';
import { ScreenZero } from './components/ScreenZero';
import {
  HibernationView,
  PrivacyLockView,
  ReEntryRecalibrationView,
  ReturnGateView,
} from './components/HibernationAndReturn';
import { BootBatteryView, BootDumpView, DumbModeView } from './components/BootUpViews';
import {
  QueueClearView,
  RestActiveAndOvertimeView,
  UrgeSurfingView,
  ZenTunnelView,
} from './components/ZenTunnelView';
import { ShutdownValidationView, SocraticAutopsyView } from './components/ShutdownAndAutopsy';
import { CatPopup } from './components/CatPopup';

const PrivacyModal = lazy(() =>
  import('./components/PrivacyModal').then((m) => ({ default: m.PrivacyModal }))
);
const InteractiveTutorial = lazy(() =>
  import('./components/InteractiveTutorial').then((m) => ({ default: m.InteractiveTutorial }))
);
const SurvivalSky = lazy(() =>
  import('./components/SurvivalSky').then((m) => ({ default: m.SurvivalSky }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const QaTimeTravelDrawer = lazy(() =>
  import('./components/QaTimeTravelDrawer').then((m) => ({ default: m.QaTimeTravelDrawer }))
);

/**
 * Tauri-desktop-only compact focus pill. Never rendered on Web/PWA.
 */
function CompactFocusBar() {
  const settings = useVoidCatStore((s) => s.settings);
  const currentStation = useVoidCatStore((s) => s.currentStation);
  const activeTimerId = useVoidCatStore((s) => s.activeTimerId);
  const activeRestTimerId = useVoidCatStore((s) => s.activeRestTimerId);
  const timerSessions = useVoidCatStore((s) => s.timerSessions);
  const getActiveTask = useVoidCatStore((s) => s.getActiveTask);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const visible =
    isTauriDesktop() &&
    settings.desktopMiniPillEnabled &&
    (currentStation === 'zen_tunnel' ||
      currentStation === 'rest_active' ||
      currentStation === 'rest_overtime');

  useEffect(() => {
    if (!visible) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(id);
  }, [visible, activeTimerId, activeRestTimerId]);

  if (!visible) return null;

  const activeTask = getActiveTask();
  const workTimer = activeTimerId
    ? timerSessions.find((t) => t.id === activeTimerId) ?? null
    : null;
  const restTimer = activeRestTimerId
    ? timerSessions.find((t) => t.id === activeRestTimerId) ?? null
    : null;

  let timerText = '00:00';
  let labelText = activeTask?.title ?? '';
  let isOvertime = false;

  if (currentStation === 'rest_active' || currentStation === 'rest_overtime') {
    const rest = calcRestRemainingAndOvertime(
      restTimer?.restStartedAt ?? null,
      restTimer?.restAgreedMinutes ?? null,
      nowMs
    );
    isOvertime = rest.isOvertime;
    timerText = rest.isOvertime
      ? `+${formatTimerMMSS(rest.overtimeMs)}`
      : formatTimerMMSS(rest.remainingMs);
    labelText = translate(
      settings.uiLanguage,
      rest.isOvertime ? 'restOvertime.title' : 'restActive.title'
    );
  } else if (activeTask) {
    timerText = formatTimerMMSS(
      calcTaskAccumulatedWorkMs({
        taskId: activeTask.id,
        sessionId: activeTask.sessionId,
        timerSessions,
        activeTimerId,
        nowMs,
      })
    );
  }

  return (
    <div
      data-testid="compact-focus-bar"
      className="fixed top-2.5 left-1/2 -translate-x-1/2 z-20 hidden sm:flex items-center gap-3 max-w-[55vw] px-3.5 py-1.5 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-surface)]/95 text-xs pointer-events-none"
    >
      <span
        className={`font-timer font-medium shrink-0 ${
          isOvertime
            ? 'text-[var(--vc-redline)]'
            : workTimer
            ? 'text-[var(--vc-amber)]'
            : 'text-[var(--vc-text-muted)]'
        }`}
      >
        {timerText}
      </span>
      {labelText && (
        <span className="truncate text-[var(--vc-text-muted)]">{labelText}</span>
      )}
    </div>
  );
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(): void {
    // Keep error local; never phone home or leak local tasks.
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="min-h-[100dvh] w-full flex flex-col items-center justify-center gap-4 px-6 text-center bg-[var(--vc-bg)] text-[var(--vc-text)]">
          <h1 className="text-lg font-semibold">VoidCat</h1>
          <p className="max-w-sm text-sm text-[var(--vc-text-muted)]">
            Something interrupted this view. Your saved data remains on this device.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="vc-btn vc-btn-primary min-h-[44px] px-5 rounded-xl text-sm font-medium"
          >
            Reload
          </button>
        </main>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const hydrated = useVoidCatStore((s) => s.hydrated);
  const currentStation = useVoidCatStore((s) => s.currentStation);
  const settings = useVoidCatStore((s) => s.settings);
  const skyOverlayOpen = useVoidCatStore((s) => s.skyOverlayOpen);
  const settingsOpen = useVoidCatStore((s) => s.settingsOpen);
  const privacyModalOpen = useVoidCatStore((s) => s.privacyModalOpen);
  const tourActive = useVoidCatStore((s) => s.tourActive);
  const hydrate = useVoidCatStore((s) => s.hydrate);
  const checkDueScheduledTasks = useVoidCatStore((s) => s.checkDueScheduledTasks);

  const isQaMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('qa') === '1';

  // Latch lazy modals mounted once opened so AnimatePresence exit transitions play smoothly
  const [settingsMounted, setSettingsMounted] = useState(false);
  const [privacyMounted, setPrivacyMounted] = useState(false);
  useEffect(() => {
    if (settingsOpen) setSettingsMounted(true);
  }, [settingsOpen]);
  useEffect(() => {
    if (privacyModalOpen) setPrivacyMounted(true);
  }, [privacyModalOpen]);

  // Global Stealth / Calm Focus Mode fullscreen: keeps the ENTIRE app immersive (including modals & popups)
  useEffect(() => {
    if (!hydrated) return;
    const enabled = Boolean(settings.stealthModeEnabled);
    void setImmersiveFullscreen(enabled);
    const reapply = () => {
      if (enabled && document.visibilityState === 'visible') {
        void setImmersiveFullscreen(true);
      }
    };
    document.addEventListener('visibilitychange', reapply);
    window.addEventListener('focus', reapply);
    return () => {
      document.removeEventListener('visibilitychange', reapply);
      window.removeEventListener('focus', reapply);
    };
  }, [hydrated, settings.stealthModeEnabled]);

  // Hydrate Local-First Dexie DB + preload Void avatar assets on mount
  useEffect(() => {
    void hydrate();
    preloadVoidCatAvatars();
  }, [hydrate]);

  // Apply Void / Clay / Auto theme, text scale & RTL/LTR direction on <html>
  useEffect(() => {
    const root = document.documentElement;
    const dir = getDirectionForLanguage(settings.uiLanguage);
    root.lang = settings.uiLanguage;
    root.dir = dir;
    root.dataset.uiScale = settings.uiScale ?? 'normal';

    const applyTheme = () => {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const isDark =
        settings.theme === 'void' || (settings.theme === 'auto' && prefersDark);
      root.classList.toggle('dark', isDark);
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) {
        metaTheme.setAttribute('content', isDark ? '#0D0C0B' : '#DFD5C0');
      }
    };

    applyTheme();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [settings.theme, settings.uiLanguage, settings.uiScale]);

  // Dismiss native splash cleanly once local DB hydration completes
  useEffect(() => {
    if (!hydrated) return;
    try {
      if (Capacitor.isNativePlatform()) {
        void SplashScreen.hide().catch(() => undefined);
      }
    } catch {
      // ignore on web
    }
  }, [hydrated]);

  // Sync visual viewport height & top offset so mobile virtual keyboards never clip modals or input bars
  useEffect(() => {
    const root = document.documentElement;
    const syncViewport = () => {
      const vv = window.visualViewport;
      if (vv && vv.height > 0) {
        root.style.setProperty('--vc-vvh', `${Math.round(vv.height)}px`);
        root.style.setProperty('--vc-vvt', `${Math.max(0, Math.round(vv.offsetTop))}px`);
      } else {
        root.style.setProperty('--vc-vvh', `${window.innerHeight}px`);
        root.style.setProperty('--vc-vvt', '0px');
      }
    };
    syncViewport();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncViewport);
    vv?.addEventListener('scroll', syncViewport);
    window.addEventListener('resize', syncViewport);
    return () => {
      vv?.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('scroll', syncViewport);
      window.removeEventListener('resize', syncViewport);
    };
  }, []);

  // Tab-Title Nudge after 15 minutes of awake idle + due scheduled/deferred task wake check
  useEffect(() => {
    const checkDue = () => {
      if (hydrated) {
        void checkDueScheduledTasks();
      }
    };
    const id = setInterval(() => {
      checkDue();
      const isAwake =
        currentStation === 'zen_tunnel' ||
        currentStation === 'boot_dump' ||
        currentStation === 'boot_battery';
      const lastActive = useVoidCatStore.getState().lastActiveInteractionAt;
      if (isAwake && Date.now() - lastActive >= 15 * 60 * 1000) {
        document.title = translate(settings.uiLanguage, 'tab.idleNudge');
      } else {
        document.title = 'VoidCat';
      }
    }, 30_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') checkDue();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', checkDue);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', checkDue);
    };
  }, [hydrated, checkDueScheduledTasks, currentStation, settings.uiLanguage]);

  if (!hydrated) {
    return (
      <div className="min-h-[100dvh] w-full flex flex-col items-center justify-center gap-3 bg-[var(--vc-bg)] text-[var(--vc-text-muted)]">
        <img
          src="/cat/voidcat_icon_192.png"
          alt="VoidCat"
          className="w-16 h-16 rounded-2xl vc-breathe select-none"
        />
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <AppErrorBoundary>
        <div
          data-station={currentStation}
          className="vc-app-fade-in min-h-[100dvh] w-full bg-[var(--vc-bg)] text-[var(--vc-text)] transition-colors duration-200"
        >
          <FixedHud />
          {isTauriDesktop() && <CompactFocusBar />}

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={currentStation}
              initial={{ opacity: 0, scale: 0.994 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.996 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="w-full min-h-[100dvh] overflow-x-clip"
            >
              {currentStation === 'privacy_lock' && <PrivacyLockView />}
              {currentStation === 'screen_zero' && <ScreenZero />}
              {currentStation === 'hibernation' && <HibernationView />}
              {currentStation === 'return_gate' && <ReturnGateView />}
              {currentStation === 're_entry_recalibration' && <ReEntryRecalibrationView />}
              {currentStation === 'boot_dump' && <BootDumpView />}
              {currentStation === 'boot_battery' && <BootBatteryView />}
              {currentStation === 'dumb_mode' && <DumbModeView />}
              {(currentStation === 'zen_tunnel' || currentStation === 'rest_prompt') && <ZenTunnelView />}
              {currentStation === 'queue_clear' && <QueueClearView />}
              {currentStation === 'urge_surfing' && <UrgeSurfingView />}
              {(currentStation === 'rest_active' || currentStation === 'rest_overtime') && (
                <RestActiveAndOvertimeView />
              )}
              {currentStation === 'shutdown_validation' && <ShutdownValidationView />}
              {(currentStation === 'socratic_autopsy' || currentStation === 'catch_up_autopsy') && (
                <SocraticAutopsyView />
              )}
            </motion.div>
          </AnimatePresence>

          <CatPopup />
          <Suspense fallback={null}>
            {currentStation === 'survival_sky' && <SurvivalSky mode="station" />}
            {skyOverlayOpen && currentStation !== 'survival_sky' && <SurvivalSky mode="overlay" />}
            {settingsMounted && <SettingsModal />}
            {privacyMounted && <PrivacyModal />}
            {tourActive && <InteractiveTutorial />}
            {isQaMode && <QaTimeTravelDrawer />}
          </Suspense>
        </div>
      </AppErrorBoundary>
    </MotionConfig>
  );
}
