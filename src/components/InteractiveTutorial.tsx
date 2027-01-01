import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useVoidCatStore } from '../store/useVoidCatStore';
import { getDirectionForLanguage, translate } from '../locales';
import { getGuideCopy, loadGuideLocale } from '../data/guideCopy';
import { isEitaaMode } from '../services/eitaaBridge';
import { VoidCatAvatar } from './VoidCatAvatar';
import { TypewriterText } from './TypewriterText';
import type { AppStation, SettingsTab, TaskPriority } from '../types/voidcat';

interface LiveTourStep {
  id: string;
  selector: string;
  view: {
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
  };
}

const AI_TOUR_STEPS: LiveTourStep[] = [
  { id: 'g_dump_input', selector: '[data-testid="boot-dump-textarea"]', view: { currentStation: 'boot_dump', settingsOpen: false, catPopupOpen: false, isOfflineDumbMode: false } },
  { id: 'g_dump_mic', selector: '[data-testid="boot-mic-btn"]', view: { currentStation: 'boot_dump', settingsOpen: false, catPopupOpen: false } },
  { id: 'g_sky', selector: '[data-testid="boot-sky-btn"]', view: { currentStation: 'boot_dump', settingsOpen: false, catPopupOpen: false } },
  { id: 'g_dump_next', selector: '[data-testid="boot-dump-proceed-btn"]', view: { currentStation: 'boot_dump', settingsOpen: false, catPopupOpen: false } },
  { id: 'g_bat_bar', selector: '[data-testid="battery-bar"]', view: { currentStation: 'boot_battery', settingsOpen: false, catPopupOpen: false } },
  { id: 'g_bat_start', selector: '[data-testid="boot-battery-confirm-btn"]', view: { currentStation: 'boot_battery', settingsOpen: false, catPopupOpen: false } },
  { id: 'g_hud_settings', selector: '[data-testid="hud-settings-btn"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: false } },
  { id: 'g_hud_sleep', selector: '[data-testid="hud-shutdown-btn"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: false } },
  { id: 'g_timer', selector: '[data-testid="work-timer-display"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: false } },
  { id: 'g_card_edit', selector: '[data-testid="card-inline-edit-btn"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: false } },
  { id: 'g_btn_done', selector: '[data-testid="card-done-btn"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: false } },
  { id: 'g_btn_shred', selector: '[data-testid="card-shred-btn"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: false } },
  { id: 'g_btn_void', selector: '[data-testid="card-void-btn"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: false, taskPriority: 'NORMAL' } },
  { id: 'g_crit_shield', selector: '[data-testid="redline-blocked-banner"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: false, taskPriority: 'CRITICAL', redlineBlockedBanner: true } },
  { id: 'g_void_btn', selector: '[data-testid="zen-cat-btn"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: false } },
  { id: 'g_chat_input', selector: '[data-testid="void-chat-input"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: true, isOfflineDumbMode: false } },
  { id: 'g_chat_mic', selector: '[data-testid="void-chat-mic"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: true, isOfflineDumbMode: false } },
  { id: 'g_chat_send', selector: '[data-testid="void-chat-send"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: true, isOfflineDumbMode: false } },
  { id: 'g_tc_pure', selector: '[data-testid="timer-check-class-pure_work"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: false, showTimerCheck: true } },
  { id: 'g_tc_mixed', selector: '[data-testid="timer-check-class-mixed"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: false, showTimerCheck: true } },
  { id: 'g_tc_distract', selector: '[data-testid="timer-check-class-pure_distraction"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: false, showTimerCheck: true } },
  { id: 'g_tc_submit', selector: '[data-testid="timer-check-submit-btn"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: false, showTimerCheck: true } },
  { id: 'g_rest_timer', selector: '[data-testid="rest-timer-display"]', view: { currentStation: 'rest_active', settingsOpen: false, catPopupOpen: false, showRestActive: true } },
  { id: 'g_urge_timer', selector: '[data-testid="urge-timer-display"]', view: { currentStation: 'urge_surfing', settingsOpen: false, catPopupOpen: false, showUrgeActive: true } },
  { id: 'g_shut_nap', selector: '[data-testid="shutdown-temp-nap-btn"]', view: { currentStation: 'shutdown_validation', settingsOpen: false, catPopupOpen: false } },
  { id: 'g_shut_end', selector: '[data-testid="shutdown-full-end-btn"]', view: { currentStation: 'shutdown_validation', settingsOpen: false, catPopupOpen: false } },
  { id: 'g_set_provider', selector: '[data-testid="provider-dropdown-trigger"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'ai', catPopupOpen: false } },
  { id: 'g_set_baseurl', selector: '[data-testid="settings-baseurl-input"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'ai', catPopupOpen: false } },
  { id: 'g_set_model', selector: '[data-testid="settings-model-input"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'ai', catPopupOpen: false } },
  { id: 'g_set_ping', selector: '[data-testid="settings-ping-btn"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'ai', catPopupOpen: false } },
  { id: 'g_set_offline', selector: '[data-testid="settings-offline-toggle-btn"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'ai', catPopupOpen: false } },
  { id: 'g_set_pomo', selector: '[data-testid="timer-mode-pomodoro"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'timer', catPopupOpen: false } },
  { id: 'g_set_stealth', selector: '[data-testid="settings-stealth-toggle"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'timer', catPopupOpen: false } },
  { id: 'g_set_notif', selector: '[data-testid="settings-standby-toggle"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'timer', catPopupOpen: false } },
  { id: 'g_set_break_nudge', selector: '[data-testid="settings-break-nudge-toggle"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'timer', catPopupOpen: false } },
  { id: 'g_set_sound', selector: '[data-testid="settings-sound-toggle"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'timer', catPopupOpen: false } },
  { id: 'g_set_voice_pack', selector: '[data-testid="settings-tinyasr-section"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'timer', catPopupOpen: false } },
  { id: 'g_set_reminders', selector: '[data-testid="settings-reminders-form"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'reminders', catPopupOpen: false } },
  { id: 'g_set_memory', selector: '[data-testid="living-memory-edit-btn"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'memory', catPopupOpen: false } },
  { id: 'g_set_lang', selector: '[data-testid="settings-language-trigger"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'appearance', catPopupOpen: false } },
  { id: 'g_set_theme', selector: '[data-testid="settings-theme-auto"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'appearance', catPopupOpen: false } },
  { id: 'g_set_uiscale', selector: '[data-testid="settings-uiscale-group"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'appearance', catPopupOpen: false } },
  { id: 'g_set_lock', selector: '[data-testid="settings-lock-section"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'appearance', catPopupOpen: false } },
  { id: 'g_set_privacy', selector: '[data-testid="settings-privacy-btn"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'appearance', catPopupOpen: false } },
  { id: 'g_set_coffee', selector: '[data-testid="settings-coffee-link"]', view: { currentStation: 'zen_tunnel', settingsOpen: true, settingsInitialTab: 'appearance', catPopupOpen: false } },
];

const OFF_TOUR_STEPS: LiveTourStep[] = [
  { id: 'off_energy', selector: '[data-testid="dumb-mode-energy-toggle"]', view: { currentStation: 'dumb_mode', settingsOpen: false, catPopupOpen: false, isOfflineDumbMode: true } },
  { id: 'off_settings', selector: '[data-testid="dumb-mode-settings-btn"]', view: { currentStation: 'dumb_mode', settingsOpen: false, catPopupOpen: false, isOfflineDumbMode: true } },
  { id: 'off_reconnect', selector: '[data-testid="dumb-mode-reconnect-btn"]', view: { currentStation: 'dumb_mode', settingsOpen: false, catPopupOpen: false, isOfflineDumbMode: true } },
  { id: 'off_enter', selector: '[data-testid="dumb-mode-enter-btn"]', view: { currentStation: 'dumb_mode', settingsOpen: false, catPopupOpen: false, isOfflineDumbMode: true } },
  { id: 'off_card_edit', selector: '[data-testid="card-inline-edit-btn"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: false, isOfflineDumbMode: true } },
  { id: 'off_card_done', selector: '[data-testid="card-done-btn"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: false, isOfflineDumbMode: true } },
  { id: 'off_card_void', selector: '[data-testid="card-void-btn"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: false, isOfflineDumbMode: true, taskPriority: 'NORMAL' } },
  { id: 'off_crit_shield', selector: '[data-testid="redline-blocked-banner"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: false, isOfflineDumbMode: true, taskPriority: 'CRITICAL', redlineBlockedBanner: true } },
  { id: 'off_void_btn', selector: '[data-testid="zen-cat-btn"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: false, isOfflineDumbMode: true } },
  { id: 'off_tool_shred', selector: '[data-testid="cat-tool-manual-shred"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: true, isOfflineDumbMode: true } },
  { id: 'off_tool_add', selector: '[data-testid="cat-tool-capture"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: true, isOfflineDumbMode: true } },
  { id: 'off_tool_defer', selector: '[data-testid="cat-tool-critical-defer"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: true, isOfflineDumbMode: true } },
  { id: 'off_tool_reminder', selector: '[data-testid="cat-tool-reminder"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: true, isOfflineDumbMode: true } },
  { id: 'off_tool_urge', selector: '[data-testid="cat-tool-urge"]', view: { currentStation: 'zen_tunnel', settingsOpen: false, catPopupOpen: true, isOfflineDumbMode: true } },
];

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

/**
 * Live Fullscreen Multi-Language DOM Spotlight Tour:
 * - ZERO static screenshots (0 KB bloat).
 * - Runs natively fullscreen across Mobile, Tablet, and Desktop.
 * - Automatically displays in ALL 13 languages & RTL/LTR directions using the REAL VoidCat UI.
 * - Highlights strictly ONE real button/control per step while dimming everything else.
 */
export const InteractiveTutorial: React.FC = () => {
  const settings = useVoidCatStore((s) => s.settings);
  const tourActive = useVoidCatStore((s) => s.tourActive);
  const tutorialMode = useVoidCatStore((s) => s.tutorialMode);
  const tutorialReturnStation = useVoidCatStore((s) => s.tutorialReturnStation);
  const setTourView = useVoidCatStore((s) => s.setTourView);
  const finishTutorial = useVoidCatStore((s) => s.finishTutorial);

  const lang = settings.uiLanguage;
  const dir = getDirectionForLanguage(lang);
  const isRtl = dir === 'rtl';

  const [activeMode, setActiveMode] = useState<'ai' | 'offline'>(tutorialMode);
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<RectBox | null>(null);
  const [boxVisible, setBoxVisible] = useState(false);
  const [shouldGlide, setShouldGlide] = useState(false);
  const prevViewKeyRef = useRef<string>('');
  const wasActiveRef = useRef<boolean>(false);
  const [vp, setVp] = useState({ w: 1024, h: 768 });
  const [, setLocaleRev] = useState(0);
  const [coachTalking, setCoachTalking] = useState(false);
  const [tourRunId, setTourRunId] = useState(0);

  useEffect(() => {
    let alive = true;
    void loadGuideLocale(lang).then(() => {
      if (alive) setLocaleRev((r) => r + 1);
    });
    return () => {
      alive = false;
    };
  }, [lang]);

  const eitaaMode = isEitaaMode();
  const steps = (activeMode === 'ai' ? AI_TOUR_STEPS : OFF_TOUR_STEPS).filter(
    (item) => !(eitaaMode && item.id === 'g_set_coffee')
  );
  const total = steps.length;
  const clampedIdx = Math.max(0, Math.min(total - 1, stepIdx));
  const step = steps[clampedIdx];
  const rawCopy = step ? getGuideCopy(lang, step.id) : { title: '', body: '' };
  const copy =
    eitaaMode && step?.id === 'g_set_privacy'
      ? {
          title: 'حریم خصوصی و قوانین',
          body: 'اینجا جزئیات ذخیره محلی روی دستگاه، حدود هوش مصنوعی و شماره‌های رسمی کمک‌رسانی را می‌بینی.',
        }
      : eitaaMode && step?.id === 'g_set_lock'
        ? {
            title: 'قفل حریم خصوصی',
            body: 'برای قفل کردن برنامه رمز را دو بار وارد کن تا اشتباهی ذخیره نشه. به‌دلیل محدودیت محیط برنامک، قفل اثر انگشت/چهره اینجا غیرفعال است. چون رمز محلی و بدون سروره، دکمه فراموشی نداره؛ همیشه بکاپ JSON نگه دار.',
          }
        : rawCopy;

  useEffect(() => {
    const justOpened = tourActive && !wasActiveRef.current;
    wasActiveRef.current = tourActive;

    if (!tourActive) {
      prevViewKeyRef.current = '';
      setBoxVisible(false);
      setRect(null);
      setStepIdx(0);
      return;
    }

    if (justOpened) {
      prevViewKeyRef.current = '';
      setBoxVisible(false);
      setRect(null);
      setTourRunId((n) => n + 1);
      if (stepIdx !== 0 || activeMode !== tutorialMode) {
        setActiveMode(tutorialMode);
        setStepIdx(0);
        return;
      }
    }

    if (!step) return;
    const viewKey = `${step.view.currentStation}:${Boolean(step.view.settingsOpen)}:${step.view.settingsInitialTab ?? ''}:${Boolean(step.view.catPopupOpen)}:${Boolean(step.view.isOfflineDumbMode)}`;
    const sameView = prevViewKeyRef.current === viewKey;
    prevViewKeyRef.current = viewKey;
    // Never glide a ring across unrelated stations or from top-left (0,0) on first mount.
    // On station switches, fade out cleanly, measure silently, then fade in right on target.
    setShouldGlide(sameView);
    if (!sameView) {
      setBoxVisible(false);
      setRect(null);
    }
    setTourView(step.view);

    let raf = 0;
    let alive = true;
    let retries = 0;

    const measure = (scrollOnce: boolean) => {
      if (!alive) return;
      // Wait for an exiting SettingsModal backdrop to unmount before measuring background station targets
      if (step.view.settingsOpen === false && document.querySelector('[data-testid="settings-modal"]')) {
        if (retries < 24) {
          retries += 1;
          raf = requestAnimationFrame(() => window.setTimeout(() => measure(true), 45));
        }
        return;
      }
      const w = window.innerWidth;
      const h = window.innerHeight;
      setVp({ w, h });
      const el = document.querySelector(step.selector) as HTMLElement | null;
      if (el) {
        if (scrollOnce) {
          el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        }
        const b = el.getBoundingClientRect();
        if (b.width > 0 && b.height > 0) {
          const pad = 6;
          setRect({
            top: Math.max(4, b.top - pad),
            left: Math.max(4, b.left - pad),
            width: Math.min(w - 8, b.width + pad * 2),
            height: Math.min(h - 8, b.height + pad * 2),
          });
          // Reveal only after target sits at its measured coordinates
          requestAnimationFrame(() => {
            if (alive) setBoxVisible(true);
          });
          return;
        }
      }
      if (retries < 24) {
        retries += 1;
        raf = requestAnimationFrame(() => window.setTimeout(() => measure(true), 45));
      } else {
        setBoxVisible(false);
        setRect(null);
      }
    };

    const startId = window.setTimeout(() => measure(true), sameView ? 40 : 120);
    const settleId = window.setTimeout(() => measure(true), 300);
    const postAnimSettleId = window.setTimeout(() => measure(true), 540);
    const lateSettleId = window.setTimeout(() => measure(false), 780);
    const onReflow = () => measure(false);
    window.addEventListener('resize', onReflow);
    window.addEventListener('scroll', onReflow, true);
    return () => {
      alive = false;
      window.clearTimeout(startId);
      window.clearTimeout(settleId);
      window.clearTimeout(postAnimSettleId);
      window.clearTimeout(lateSettleId);
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onReflow);
      window.removeEventListener('scroll', onReflow, true);
    };
  }, [tourActive, tutorialMode, activeMode, stepIdx, step, setTourView]);

  const handleFinish = () => {
    void finishTutorial();
  };

  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!tourActive) {
      if (previousFocusRef.current) {
        previousFocusRef.current.focus();
        previousFocusRef.current = null;
      }
      return;
    }
    if (!previousFocusRef.current && document.activeElement instanceof HTMLElement) {
      previousFocusRef.current = document.activeElement;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleFinish();
      } else if (e.key === 'ArrowRight') {
        if (isRtl) setStepIdx((i) => Math.max(0, i - 1));
        else setStepIdx((i) => Math.min(total - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        if (isRtl) setStepIdx((i) => Math.min(total - 1, i + 1));
        else setStepIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tourActive, isRtl, total]);

  if (!tourActive || !step) return null;

  const isFirst = clampedIdx === 0;
  const isLast = clampedIdx === total - 1;
  const cardWidth = Math.min(392, vp.w - 24);
  const gap = 14;
  const spaceAbove = rect ? Math.max(0, rect.top - gap - 12) : 0;
  const spaceBelow = rect ? Math.max(0, vp.h - (rect.top + rect.height) - gap - 12) : 0;
  const placeAbove = rect ? spaceAbove >= spaceBelow : false;
  const maxCardHeight = rect
    ? Math.max(150, placeAbove ? spaceAbove : spaceBelow)
    : Math.max(200, vp.h - 48);

  const cardStyle: React.CSSProperties = rect
    ? {
        width: `${cardWidth}px`,
        maxHeight: `${maxCardHeight}px`,
        overflowY: 'auto',
        left: `${Math.max(12, Math.min(vp.w - cardWidth - 12, rect.left + rect.width / 2 - cardWidth / 2))}px`,
        ...(placeAbove
          ? { bottom: `${Math.max(12, vp.h - rect.top + gap)}px` }
          : { top: `${Math.max(12, Math.min(vp.h - 160, rect.top + rect.height + gap))}px` }),
      }
    : {
        width: `${cardWidth}px`,
        maxHeight: `${maxCardHeight}px`,
        overflowY: 'auto',
        left: `${(vp.w - cardWidth) / 2}px`,
        bottom: '24px',
      };

  return (
    <div
      dir={dir}
      data-testid="spotlight-guide"
      className="fixed inset-0 z-[100] overflow-hidden"
      role="dialog"
      aria-modal="true"
    >
      {/* Interactive blocker with calm cutout ring positioned before fading in (zero jump from top-left) */}
      <div
        aria-hidden="true"
        className={`fixed inset-0 bg-black/72 pointer-events-none transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          rect && boxVisible ? 'opacity-0' : 'opacity-100'
        }`}
      />
      {rect && (
        <div
          aria-hidden="true"
          className={`fixed rounded-2xl border-2 border-[var(--vc-amber)] pointer-events-none ${
            shouldGlide
              ? 'transition-[top,left,width,height,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'
              : 'transition-opacity duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]'
          }`}
          style={{
            opacity: boxVisible ? 1 : 0,
            top: `${rect.top}px`,
            left: `${rect.left}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
            boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.72), 0 0 24px color-mix(in srgb, var(--vc-amber) 40%, transparent)',
          }}
        />
      )}
      {/* Invisible click shield so clicking dimmed backdrop doesn't mutate real UI mid-tour */}
      <div className="fixed inset-0" aria-hidden="true" />

      {/* Smart-positioned focused single-control tooltip card with silky zero-jump transition */}
      <AnimatePresence mode="wait">
      <motion.section
        key={`${activeMode}-${step.id}`}
        data-testid={`guide-step-${step.id}`}
        style={cardStyle}
        initial={{ opacity: 0, y: 8, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -4, scale: 0.99 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="fixed z-[101] rounded-2xl border border-[var(--vc-border)] bg-[var(--vc-surface)] p-4 shadow-2xl space-y-3 text-[var(--vc-text)]"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-timer text-[var(--vc-amber)] font-medium shrink-0">
              {translate(lang, 'tutorial.stepCount', { current: clampedIdx + 1, total })}
            </span>
            <button
              type="button"
              data-testid="guide-switch-mode-btn"
              onClick={() => {
                setActiveMode((m) => (m === 'ai' ? 'offline' : 'ai'));
                setStepIdx(0);
              }}
              className="min-h-[26px] px-2 rounded-md border border-[var(--vc-border)] bg-[var(--vc-bg)] text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] truncate"
            >
              {translate(lang, activeMode === 'ai' ? 'tutorial.switchToOffline' : 'tutorial.switchToAi')}
            </button>
          </div>
          <button
            type="button"
            data-testid="guide-skip-btn"
            onClick={handleFinish}
            aria-label={translate(lang, 'hud.skip')}
            className="min-h-[28px] px-2 rounded-lg text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] flex items-center gap-1 shrink-0"
          >
            <span>{translate(lang, 'hud.skip')}</span>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-start gap-3">
          <VoidCatAvatar state="coach" talking={coachTalking} size={46} className="mt-0.5" />
          <div className="space-y-1 min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-[var(--vc-text)] leading-snug">
              {copy.title}
            </h2>
            <p className="text-xs text-[var(--vc-text-muted)] leading-5">
              <TypewriterText
                key={`${lang}-${activeMode}-${step.id}-${tourRunId}`}
                text={copy.body}
                onceKey={`guide:${lang}:${activeMode}:${step.id}:${tourRunId}`}
                speedMs={18}
                onTypingChange={setCoachTalking}
              />
            </p>
          </div>
        </div>

        {isLast && activeMode === 'offline' && !eitaaMode && (
          <p
            data-testid="guide-coffee-note"
            className="text-xs leading-5 text-[var(--vc-text-faint)] pt-2 border-t border-[var(--vc-border)]/60"
          >
            {translate(lang, 'tutorial.optionalCoffeeNote')}
          </p>
        )}

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            data-testid="guide-prev-btn"
            disabled={isFirst}
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            className="vc-btn min-h-[38px] px-3.5 rounded-xl text-xs flex items-center gap-1 disabled:opacity-35"
          >
            {isRtl ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
            <span>{translate(lang, 'hud.prev')}</span>
          </button>

          {isLast ? (
            <button
              type="button"
              data-testid="guide-finish-btn"
              onClick={handleFinish}
              className="vc-btn vc-btn-primary min-h-[38px] px-4 rounded-xl text-xs font-medium"
            >
              {translate(lang, tutorialReturnStation ? 'tutorial.returnToWork' : 'tutorial.finish')}
            </button>
          ) : (
            <button
              type="button"
              data-testid="guide-next-btn"
              onClick={() => setStepIdx((i) => Math.min(total - 1, i + 1))}
              className="vc-btn vc-btn-primary min-h-[38px] px-4 rounded-xl text-xs font-medium flex items-center gap-1"
            >
              <span>{translate(lang, 'hud.next')}</span>
              {isRtl ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </motion.section>
      </AnimatePresence>
    </div>
  );
};
