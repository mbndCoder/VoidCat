import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface MatteSelectOption<T extends string | number> {
  value: T;
  label: string;
}

interface MatteSelectProps<T extends string | number> {
  value: T;
  options: Array<MatteSelectOption<T>>;
  onChange: (value: T) => void;
  ariaLabel: string;
  testId?: string;
  className?: string;
  buttonClassName?: string;
  compact?: boolean;
  menuAlign?: 'start' | 'end';
  dir?: 'ltr' | 'rtl';
}

/**
 * Bespoke VoidCat-native dropdown matching Provider / Language / TinyAsr selectors.
 * Eliminates native OS <select> alignment bugs and duplicate triangles across
 * Android WebViews, Linux WebKitGTK, Chromium, Firefox, and Safari.
 */
export function MatteSelect<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
  testId,
  className = '',
  buttonClassName = '',
  compact = false,
  menuAlign = 'start',
  dir,
}: MatteSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const selectedRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    selectedRef.current?.scrollIntoView({ block: 'nearest' });
    listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const active = options.find((o) => o.value === value);

  return (
    <div ref={rootRef} dir={dir} className={`relative ${className}`}>
      <button
        type="button"
        data-testid={testId}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`w-full h-10 ${
          compact ? 'px-2 gap-1' : 'px-3 gap-2'
        } rounded-xl border bg-[var(--vc-surface)] text-xs font-medium text-[var(--vc-text)] flex items-center justify-between transition-colors ${
          open
            ? 'border-[var(--vc-amber)]'
            : 'border-[var(--vc-border)] hover:border-[var(--vc-border-strong)]'
        } ${buttonClassName}`}
      >
        <span className="truncate leading-none">{active?.label ?? String(value)}</span>
        <ChevronDown
          className={`${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} text-[var(--vc-text-faint)] shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          ref={listRef}
          role="listbox"
          className={`absolute z-[70] mt-1.5 min-w-full w-max max-w-[220px] max-h-52 overflow-y-auto rounded-xl border border-[var(--vc-border-strong)] bg-[var(--vc-surface-elevated)] p-1 shadow-2xl space-y-0.5 ${
            menuAlign === 'end' ? 'end-0' : 'start-0'
          }`}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={String(opt.value)}
                ref={isSelected ? selectedRef : undefined}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full min-h-[36px] px-2.5 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors ${
                  isSelected
                    ? 'bg-[var(--vc-amber)]/14 text-[var(--vc-text)] font-semibold'
                    : 'text-[var(--vc-text-muted)] hover:bg-[var(--vc-bg)] hover:text-[var(--vc-text)]'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {isSelected && <Check className="w-3.5 h-3.5 text-[var(--vc-amber)] shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
