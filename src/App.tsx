import { Component, Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useVoidCatStore } from './store/useVoidCatStore';
import { getDirectionForLanguage, translate } from './locales';
import { setImmersiveFullscreen } from './services/platformBridge';
import { preloadVoidCatAvatars } from './components/VoidCatAvatar';
import {
  authenticateEitaaAndWelcome,
  initEitaaWebApp,
  isEitaaMode,
  syncEitaaBackButton,
  syncEitaaTheme,
} from './services/eitaaBridge';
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
const QaTimeTravelDrawer = import.meta.env.DEV
  ? lazy(() =>
      import('./components/QaTimeTravelDrawer').then((m) => ({ default: m.QaTimeTravelDrawer }))
    )
  : null;

const ERROR_AUTO_RELOAD_KEY = 'vc_auto_reload_ts';
const ERROR_AUTO_RELOAD_COUNT_KEY = 'vc_auto_reload_count';
const ERROR_AUTO_RELOAD_WINDOW_MS = 60_000;
const ERROR_AUTO_RELOAD_MAX_ATTEMPTS = 2;

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; autoReloading: boolean }
> {
  state = { hasError: false, autoReloading: false };

  static getDerivedStateFromError(): { hasError: boolean; autoReloading: boolean } {
    return { hasError: true, autoReloading: false };
  }

  componentDidCatch(): void {
    // Keep error local; never phone home or leak local tasks.
    // Automatically reload up to 2 times per 60s (handles stale lazy chunks or transient view crashes seamlessly).
    if (typeof window === 'undefined') return;
    try {
      const now = Date.now();
      const last = Number(window.sessionStorage.getItem(ERROR_AUTO_RELOAD_KEY) || '0');
      const prevCount = Number(window.sessionStorage.getItem(ERROR_AUTO_RELOAD_COUNT_KEY) || '0');
      const withinWindow = Number.isFinite(last) && now - last < ERROR_AUTO_RELOAD_WINDOW_MS;
      const count = withinWindow && Number.isFinite(prevCount) ? prevCount : 0;
      if (count < ERROR_AUTO_RELOAD_MAX_ATTEMPTS) {
        window.sessionStorage.setItem(ERROR_AUTO_RELOAD_KEY, String(now));
        window.sessionStorage.setItem(ERROR_AUTO_RELOAD_COUNT_KEY, String(count + 1));
        this.setState({ autoReloading: true });
        window.location.reload();
      }
    } catch {
      // Fall back to the quiet retry screen only if sessionStorage is unavailable
    }
  }

  render() {
    if (this.state.hasError) {
      if (this.state.autoReloading) {
        return (
          <main className="min-h-[100dvh] w-full flex flex-col items-center justify-center gap-3 px-6 bg-[var(--vc-bg)] text-[var(--vc-text-muted)]">
            <img
              src="/cat/voidcat_icon_192.png"
              alt="VoidCat"
              className="w-16 h-16 rounded-2xl vc-breathe select-none"
            />
          </main>
        );
      }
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
  const catPopupOpen = useVoidCatStore((s) => s.catPopupOpen);
  const tourActive = useVoidCatStore((s) => s.tourActive);
  const setSettingsOpen = useVoidCatStore((s) => s.setSettingsOpen);
  const setPrivacyModalOpen = useVoidCatStore((s) => s.setPrivacyModalOpen);
  const setCatPopupOpen = useVoidCatStore((s) => s.setCatPopupOpen);
  const setSkyOverlayOpen = useVoidCatStore((s) => s.setSkyOverlayOpen);
  const finishTutorial = useVoidCatStore((s) => s.finishTutorial);
  const goBackToBrainDump = useVoidCatStore((s) => s.goBackToBrainDump);
  const goBackFromDumbMode = useVoidCatStore((s) => s.goBackFromDumbMode);
  const cancelShutdown = useVoidCatStore((s) => s.cancelShutdown);
  const enterHibernationFromSky = useVoidCatStore((s) => s.enterHibernationFromSky);
  const wakeUp = useVoidCatStore((s) => s.wakeUp);
  const catchUpToFreshBoot = useVoidCatStore((s) => s.catchUpToFreshBoot);
  const hydrate = useVoidCatStore((s) => s.hydrate);
  const checkDueScheduledTasks = useVoidCatStore((s) => s.checkDueScheduledTasks);

  const isQaMode =
    import.meta.env.DEV &&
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

  // Hydrate Local-First Dexie DB + preload Void avatar assets + optional Eitaa Mini-App init
  useEffect(() => {
    void hydrate();
    preloadVoidCatAvatars();
    if (isEitaaMode()) {
      void initEitaaWebApp().then(() => authenticateEitaaAndWelcome());
    }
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
      syncEitaaTheme(isDark);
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

  // Sync Eitaa native BackButton (hidden on root/home screen; steps back cleanly on modals, tour, and sub-stations)
  useEffect(() => {
    if (!isEitaaMode()) return;
    const isSubStation =
      currentStation === 'survival_sky' ||
      currentStation === 'boot_battery' ||
      currentStation === 'dumb_mode' ||
      currentStation === 'shutdown_validation';
    const canGoBack =
      tourActive ||
      privacyModalOpen ||
      settingsOpen ||
      catPopupOpen ||
      skyOverlayOpen ||
      isSubStation;
    syncEitaaBackButton(canGoBack, () => {
      if (tourActive) {
        void finishTutorial();
      } else if (privacyModalOpen) {
        setPrivacyModalOpen(false);
      } else if (settingsOpen) {
        setSettingsOpen(false);
      } else if (catPopupOpen) {
        setCatPopupOpen(false);
      } else if (skyOverlayOpen) {
        setSkyOverlayOpen(false);
      } else if (currentStation === 'survival_sky') {
        if (catchUpToFreshBoot) void wakeUp();
        else void enterHibernationFromSky();
      } else if (currentStation === 'boot_battery') {
        goBackToBrainDump();
      } else if (currentStation === 'dumb_mode') {
        goBackFromDumbMode();
      } else if (currentStation === 'shutdown_validation') {
        cancelShutdown();
      }
    });
  }, [
    currentStation,
    tourActive,
    privacyModalOpen,
    settingsOpen,
    catPopupOpen,
    skyOverlayOpen,
    catchUpToFreshBoot,
    finishTutorial,
    setPrivacyModalOpen,
    setSettingsOpen,
    setCatPopupOpen,
    setSkyOverlayOpen,
    enterHibernationFromSky,
    wakeUp,
    goBackToBrainDump,
    goBackFromDumbMode,
    cancelShutdown,
  ]);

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
    }, 10_000);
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
          className="vc-app-fade-in min-h-[100dvh] w-full bg-[var(--vc-bg)] text-[var(--vc-text)] transition-colors duration-300"
        >
          <FixedHud />

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={currentStation}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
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
            {isQaMode && QaTimeTravelDrawer && <QaTimeTravelDrawer />}
          </Suspense>
        </div>
      </AppErrorBoundary>
    </MotionConfig>
  );
}
