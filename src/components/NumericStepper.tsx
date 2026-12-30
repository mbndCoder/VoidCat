import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { parseLocalizedInt, sanitizeLocalizedNumericInput } from '../core/logic';

interface NumericStepperProps {
  value: number;
  onChange: (nextValue: number) => void;
  min: number;
  max: number;
  step?: number;
  maxDigits?: number;
  unit?: string;
  ariaLabel?: string;
  id?: string;
  testId?: string;
  compact?: boolean;
  className?: string;
}

/**
 * Matte, theme-matched numeric stepper supporting Persian (۰-۹), Arabic (٠-٩),
 * and English (0-9) digits with compact tactile up/down arrows and an explicit unit label.
 */
export const NumericStepper: React.FC<NumericStepperProps> = ({
  value,
  onChange,
  min,
  max,
  step = 1,
  maxDigits = 3,
  unit,
  ariaLabel,
  id,
  testId,
  compact = false,
  className = '',
}) => {
  const [draft, setDraft] = useState(() => String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n)));

  const commitDraft = (raw: string) => {
    const parsed = parseLocalizedInt(raw);
    const safe = parsed !== null ? clamp(parsed) : clamp(value);
    setDraft(String(safe));
    if (safe !== value) {
      onChange(safe);
    }
  };

  const adjust = (delta: number) => {
    const base = parseLocalizedInt(draft) ?? value;
    const next = clamp(base + delta);
    setDraft(String(next));
    if (next !== value) {
      onChange(next);
    }
  };

  return (
    <div
      dir="ltr"
      data-testid={testId ? `${testId}-wrap` : undefined}
      className={`inline-flex max-w-full min-w-0 items-center rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] focus-within:border-[var(--vc-amber)] transition-colors overflow-hidden ${
        compact ? 'min-h-[36px]' : 'min-h-[40px]'
      } ${className}`}
    >
      <div className="flex items-center justify-center flex-1 min-w-0 px-1.5 gap-1 overflow-hidden">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          data-testid={testId}
          aria-label={ariaLabel}
          value={draft}
          onChange={(e) => {
            const clean = sanitizeLocalizedNumericInput(e.target.value, maxDigits);
            setDraft(clean);
            const parsed = parseLocalizedInt(clean);
            if (parsed !== null && parsed >= min && parsed <= max) {
              onChange(parsed);
            }
          }}
          onBlur={() => commitDraft(draft)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              adjust(step);
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              adjust(-step);
            } else if (e.key === 'Enter') {
              commitDraft(draft);
            }
          }}
          className={`${
            compact ? 'w-10 text-xs' : 'w-11 text-xs sm:text-sm'
          } min-w-0 shrink bg-transparent text-center font-timer text-[var(--vc-text)] focus:outline-none`}
        />

        {unit && (
          <span
            dir="auto"
            className="text-[11px] text-[var(--vc-text-faint)] select-none min-w-0 truncate"
          >
            {unit}
          </span>
        )}
      </div>

      <div className="flex flex-col border-s border-[var(--vc-border)] bg-[var(--vc-surface)]/70 shrink-0">
        <button
          type="button"
          tabIndex={-1}
          data-testid={testId ? `${testId}-inc` : undefined}
          aria-label={ariaLabel ? `${ariaLabel} +` : 'Increase'}
          disabled={value >= max}
          onClick={(e) => {
            e.stopPropagation();
            adjust(step);
          }}
          className={`${
            compact ? 'h-[22px] w-8' : 'h-[24px] w-9'
          } flex items-center justify-center text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] hover:bg-[var(--vc-surface-elevated)] disabled:opacity-30 transition-colors border-b border-[var(--vc-border)]/70`}
        >
          <ChevronUp className="w-3.5 h-3.5" strokeWidth={2.2} />
        </button>
        <button
          type="button"
          tabIndex={-1}
          data-testid={testId ? `${testId}-dec` : undefined}
          aria-label={ariaLabel ? `${ariaLabel} -` : 'Decrease'}
          disabled={value <= min}
          onClick={(e) => {
            e.stopPropagation();
            adjust(-step);
          }}
          className={`${
            compact ? 'h-[22px] w-8' : 'h-[24px] w-9'
          } flex items-center justify-center text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] hover:bg-[var(--vc-surface-elevated)] disabled:opacity-30 transition-colors`}
        >
          <ChevronDown className="w-3.5 h-3.5" strokeWidth={2.2} />
        </button>
      </div>
    </div>
  );
};
