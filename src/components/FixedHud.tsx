import React, { useEffect, useState } from 'react';
import { AlertCircle, Bell, Loader2, Power, RotateCcw, Settings, Wrench, X } from 'lucide-react';
import { useVoidCatStore } from '../store/useVoidCatStore';
import { getDirectionForLanguage, translate } from '../locales';
import { resolveErrorSettingsTarget } from '../core/logic';
import { formatDateWithPreferences, pad2 } from '../core/calendar';
import {
  subscribeInAppNotifications,
  type InAppNotificationPayload,
} from '../services/platformBridge';
import { formatElapsedCompact, useElapsedSeconds } from '../hooks/useElapsedSeconds';

/**
 * Permanent physical HUD corners + Global Top-Center Toast Slot (below notch/status bar):
 * - Physical Top-Left: Settings
 * - Top-Center (ephemeral, safe-area aware, visible across ALL stations/tabs):
 *     1) Global Undo Banner (survives station changes)
 *     2) Auto-dismissing Localized AI Error Banner (10s) with direct Fix jump button
 *     3) Calm AI Busy Indicator with live elapsed counter
 *     4) Quiet In-App Notification Cue (Break-End / Standby Ping fallback)
 * - Physical Top-Right: Shutdown / Power
 */
export const FixedHud: React.FC = () => {
  const currentStation = useVoidCatStore((s) => s.currentStation);
  const settings = useVoidCatStore((s) => s.settings);
  const isAiBusy = useVoidCatStore((s) => s.isAiBusy);
  const lastAiErrorKind = useVoidCatStore((s) => s.lastAiErrorKind);
  const settingsOpen = useVoidCatStore((s) => s.settingsOpen);
  const lastAiErrorMessage = useVoidCatStore((s) => s.lastAiErrorMessage);
  const clearLastAiError = useVoidCatStore((s) => s.clearLastAiError);
  const undoToastVisible = useVoidCatStore((s) => s.undoToastVisible);
  const undoLastAction = useVoidCatStore((s) => s.undoLastAction);
  const setSettingsOpen = useVoidCatStore((s) => s.setSettingsOpen);
  const openSettingsAt = useVoidCatStore((s) => s.openSettingsAt);
  const initiateShutdown = useVoidCatStore((s) => s.initiateShutdown);

  const [inAppNotice, setInAppNotice] = useState<InAppNotificationPayload | null>(null);
  const busyElapsedSec = useElapsedSeconds(isAiBusy);

  useEffect(() => {
    let dismissTimer: ReturnType<typeof setTimeout> | null = null;
    const unsub = subscribeInAppNotifications((payload) => {
      setInAppNotice(payload);
      if (dismissTimer) clearTimeout(dismissTimer);
      dismissTimer = setTimeout(() => {
        setInAppNotice(null);
      }, 6000);
    });
    return () => {
      unsub();
      if (dismissTimer) clearTimeout(dismissTimer);
    };
  }, []);

  const lang = settings.uiLanguage;
  const dir = getDirectionForLanguage(lang);
  const hideCorners =
    currentStation === 'privacy_lock' ||
    currentStation === 'screen_zero' ||
    currentStation === 'interactive_tutorial' ||
    currentStation === 'survival_sky';

  const showShutdown =
    !hideCorners &&
    currentStation !== 'hibernation' &&
    currentStation !== 'shutdown_validation' &&
    currentStation !== 'socratic_autopsy' &&
    currentStation !== 'catch_up_autopsy';

  const stealthDim =
    settings.stealthModeEnabled &&
    (currentStation === 'zen_tunnel' || currentStation === 'rest_active');

  const showAiErrorBanner =
    Boolean(lastAiErrorMessage) && currentStation !== 'dumb_mode' && !settingsOpen;
  const hasCenterToast = undoToastVisible || showAiErrorBanner || isAiBusy;

  if (hideCorners && !hasCenterToast && !inAppNotice) return null;

  return (
    <>
      {(!hideCorners || hasCenterToast) && (
    <div
      dir="ltr"
      data-testid="fixed-hud"
      className="fixed top-0 left-0 right-0 z-40 flex items-start justify-between gap-2 px-4 pt-safe pb-4 bg-gradient-to-b from-[var(--vc-bg)] from-55% via-[var(--vc-bg)]/85 to-transparent pointer-events-none"
    >
      {/* Physical Top-Left: Settings */}
      {!hideCorners ? (
        <button
          type="button"
          data-testid="hud-settings-btn"
          onClick={() => setSettingsOpen(true)}
          aria-label={translate(lang, 'hud.settings')}
          title={translate(lang, 'hud.settings')}
          className={`pointer-events-auto min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-transparent hover:border-[var(--vc-border)] hover:bg-[var(--vc-surface)] active:scale-[0.97] text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] transition-all duration-150 shrink-0 ${
            stealthDim ? 'opacity-15 hover:opacity-100' : 'opacity-75 hover:opacity-100'
          }`}
        >
          <Settings className="w-[18px] h-[18px]" strokeWidth={1.65} />
        </button>
      ) : (
        <div className="min-h-[44px] min-w-[44px] shrink-0" aria-hidden="true" />
      )}

      {/* Top-Center Slot (Above Timer, Below Notch/Safe-Area, Across All Stations) */}
      <div className="flex-1 flex flex-col items-center gap-1.5 min-w-0 px-1 pt-1">
        {undoToastVisible && !isAiBusy && !lastAiErrorMessage && (
          <div
            data-testid="undo-toast"
            role="status"
            aria-live="polite"
            aria-atomic="true"
            dir={dir}
            className="pointer-events-auto vc-card-enter inline-flex items-center gap-3 px-3.5 py-1.5 rounded-xl border border-[var(--vc-border-strong)] bg-[var(--vc-surface)]/95 text-xs text-[var(--vc-text-muted)] shadow-sm max-w-full"
          >
            <span className="truncate">{translate(lang, 'tunnel.undoToast')}</span>
            <button
              type="button"
              data-testid="undo-toast-btn"
              onClick={() => void undoLastAction()}
              className="text-[var(--vc-amber)] font-medium hover:underline flex items-center gap-1 min-h-[34px] px-1.5 shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{translate(lang, 'hud.undo')}</span>
            </button>
          </div>
        )}

        {showAiErrorBanner ? (
          (() => {
            const target = resolveErrorSettingsTarget(lastAiErrorKind);
            return (
              <div
                data-testid="hud-ai-error"
                role="alert"
                dir={dir}
                className="pointer-events-auto vc-card-enter flex flex-col sm:flex-row sm:items-center gap-2 px-3 py-2 rounded-xl border border-[var(--vc-redline)]/60 bg-[var(--vc-surface)] text-xs text-[var(--vc-redline)] w-full max-w-[min(calc(100vw-6.5rem),28rem)] shadow-md"
              >
                <div className="flex items-start gap-1.5 w-full sm:flex-1 min-w-0">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span className="leading-5 line-clamp-3 min-w-0 flex-1 break-words">
                    {lastAiErrorMessage}
                  </span>
                </div>
                <div className="flex items-center justify-end gap-1.5 shrink-0">
                  <button
                    type="button"
                    data-testid="hud-ai-error-fix-btn"
                    onClick={() => {
                      clearLastAiError();
                      openSettingsAt(target.tab, target.focusTarget);
                    }}
                    className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-[var(--vc-amber)] hover:opacity-90 text-[var(--vc-on-amber)] px-2.5 py-1 text-xs font-medium shrink-0 cursor-pointer"
                  >
                    <Wrench className="w-3 h-3 shrink-0" />
                    <span>{translate(lang, target.labelKey)}</span>
                  </button>
                  <button
                    type="button"
                    onClick={clearLastAiError}
                    aria-label={translate(lang, 'hud.close')}
                    className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded-md text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })()
        ) : isAiBusy && !hideCorners ? (
          <div
            data-testid="hud-ai-busy"
            role="status"
            aria-live="polite"
            dir={dir}
            className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-surface)]/95 text-xs text-[var(--vc-text-muted)] max-w-xs truncate"
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--vc-amber)] shrink-0" />
            <span className="truncate">{translate(lang, 'hud.aiConnecting')}</span>
            {busyElapsedSec >= 2 && (
              <span
                dir="ltr"
                data-testid="hud-ai-elapsed"
                className="font-timer text-[var(--vc-text-faint)] shrink-0"
              >
                {formatElapsedCompact(busyElapsedSec)}
              </span>
            )}
            <button
              type="button"
              data-testid="hud-ai-cancel-btn"
              onClick={() => {
                useVoidCatStore.getState().cancelActiveAiOperation();
              }}
              aria-label={translate(lang, 'hud.cancel')}
              className="min-h-[20px] min-w-[20px] flex items-center justify-center rounded-md text-[var(--vc-text-faint)] hover:text-[var(--vc-text)] shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        ) : null}
      </div>

      {/* Physical Top-Right: Power / Shutdown */}
      {showShutdown ? (
        <button
          type="button"
          data-testid="hud-shutdown-btn"
          disabled={isAiBusy}
          onClick={() => void initiateShutdown()}
          aria-label={translate(lang, 'hud.shutdown')}
          title={translate(lang, 'hud.shutdown')}
          className={`pointer-events-auto min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-transparent hover:border-[var(--vc-border)] hover:bg-[var(--vc-surface)] active:scale-[0.97] text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] transition-all duration-150 shrink-0 disabled:opacity-30 ${
            stealthDim ? 'opacity-15 hover:opacity-100' : 'opacity-75 hover:opacity-100'
          }`}
        >
          <Power className="w-[18px] h-[18px] shrink-0" strokeWidth={1.7} />
        </button>
      ) : (
        <div className="min-h-[44px] min-w-[44px] shrink-0" aria-hidden="true" />
      )}
    </div>
      )}

      {/* High-priority card-style notification / reminder toast rendered above modals (Settings z-50, CatPopup, etc.) */}
      {inAppNotice && (
        <div
          dir={dir}
          className="fixed top-0 left-0 right-0 z-[80] flex justify-center px-4 pt-safe pointer-events-none"
        >
          <div
            data-testid="hud-inapp-notice"
            role="status"
            aria-live="polite"
            className={`pointer-events-auto mt-2 vc-card-enter w-full max-w-sm rounded-2xl border bg-[var(--vc-surface)] px-4 py-3 text-xs text-[var(--vc-text)] shadow-xl flex items-start gap-3 ${
              inAppNotice.isReminder
                ? 'border-[var(--vc-amber)]/75'
                : 'border-[var(--vc-border-strong)]'
            }`}
          >
            <div className="min-h-[30px] min-w-[30px] rounded-xl bg-[var(--vc-amber)]/14 flex items-center justify-center shrink-0 mt-0.5">
              <Bell className="w-4 h-4 text-[var(--vc-amber)] shrink-0" />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              {inAppNotice.isReminder && inAppNotice.triggerAtMs && (
                <p className="text-xs font-medium text-[var(--vc-amber)]">
                  {(() => {
                    const d = new Date(inAppNotice.triggerAtMs);
                    return formatDateWithPreferences(
                      `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
                      lang,
                      {
                        calendarSystem: settings.calendarSystem ?? 'gregorian',
                        clockFormat: settings.clockFormat ?? '24h',
                        time24h: `${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
                      }
                    );
                  })()}
                </p>
              )}
              <p className="leading-5 break-words [overflow-wrap:anywhere]">{inAppNotice.body}</p>
            </div>
            <button
              type="button"
              onClick={() => setInAppNotice(null)}
              aria-label={translate(lang, 'hud.close')}
              className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded-lg text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </>
  );
};
