import React from 'react';
import { RefreshCw, Wrench, X } from 'lucide-react';
import { resolveErrorSettingsTarget } from '../core/logic';
import { translate } from '../locales';
import { useVoidCatStore } from '../store/useVoidCatStore';
import type { SettingsFocusTarget, SettingsTab } from '../types/voidcat';

interface ErrorActionBannerProps {
  message: string;
  /** Optional error kind (AI errorKind, 'stt', 'notifications', etc.) to auto-route to the exact Settings tab & field */
  errorKind?: string | null;
  /** Explicit override tab/focus target if not inferred from errorKind */
  settingsTab?: SettingsTab;
  focusTarget?: SettingsFocusTarget;
  /** Optional explicit button label override */
  actionLabel?: string;
  /** Hide Settings jump button if only retry/clear makes sense (e.g., wrong passcode) */
  hideSettingsButton?: boolean;
  /** Optional secondary callback (e.g., retry connection / retry permission) */
  onRetry?: () => void;
  retryLabel?: string;
  /** Optional dismiss handler */
  onDismiss?: () => void;
  compact?: boolean;
  className?: string;
  testId?: string;
}

export const ErrorActionBanner: React.FC<ErrorActionBannerProps> = ({
  message,
  errorKind,
  settingsTab,
  focusTarget,
  actionLabel,
  hideSettingsButton = false,
  onRetry,
  retryLabel,
  onDismiss,
  compact = false,
  className = '',
  testId,
}) => {
  const lang = useVoidCatStore((s) => s.settings.uiLanguage);
  const openSettingsAt = useVoidCatStore((s) => s.openSettingsAt);

  const resolved = resolveErrorSettingsTarget(errorKind);
  const targetTab = settingsTab ?? resolved.tab;
  const targetFocus = focusTarget !== undefined ? focusTarget : resolved.focusTarget;
  const resolvedLabel = actionLabel ?? translate(lang, resolved.labelKey);
  const showSettingsButton = !hideSettingsButton;

  return (
    <div
      data-testid={testId}
      role="alert"
      className={`rounded-xl border border-[var(--vc-redline)]/45 bg-[var(--vc-surface)] text-[var(--vc-text)] ${
        compact ? 'px-3 py-2.5 text-[11px]' : 'px-3.5 py-2.5 text-xs'
      } flex flex-col ${compact ? '' : 'sm:flex-row sm:items-center sm:justify-between'} gap-2.5 w-full min-w-0 ${className}`}
    >
      <p
        dir="auto"
        className="w-full min-w-0 sm:flex-1 leading-relaxed text-[var(--vc-redline)] break-words"
      >
        {message}
      </p>
      <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
        {showSettingsButton && (
          <button
            type="button"
            data-testid={testId ? `${testId}-fix-btn` : 'error-fix-btn'}
            onClick={() => openSettingsAt(targetTab, targetFocus)}
            className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-[var(--vc-amber)] hover:opacity-90 text-[var(--vc-on-amber)] px-3 py-1.5 text-[11px] font-medium transition-opacity shrink-0 cursor-pointer"
          >
            <Wrench className="w-3.5 h-3.5 shrink-0" />
            <span>{resolvedLabel}</span>
          </button>
        )}
        {onRetry && (
          <button
            type="button"
            data-testid={testId ? `${testId}-retry-btn` : 'error-retry-btn'}
            onClick={onRetry}
            className="vc-btn min-h-[36px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-medium shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            <span>{retryLabel ?? translate(lang, 'errors.retry')}</span>
          </button>
        )}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label={translate(lang, 'hud.close')}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] hover:bg-[var(--vc-bg)]/60 transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
