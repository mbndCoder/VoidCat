import React, { useRef, useState } from 'react';
import { parseLocalizedInt, sanitizeLocalizedNumericInput } from '../core/logic';

export interface BatteryGaugeProps {
  value: number;
  onChange: (nextValue: number) => void;
  ariaLabel: string;
  compact?: boolean;
  testIdPrefix?: string;
}

const SEGMENT_COUNT = 20;

const STOPS: Array<{ t: number; r: number; g: number; b: number }> = [
  { t: 0.0, r: 220, g: 38, b: 38 },   // matte red (#DC2626)
  { t: 0.42, r: 217, g: 119, b: 6 }, // matte amber (#D97706)
  { t: 0.68, r: 146, g: 170, b: 40 }, // olive-gold (#92AA28)
  { t: 0.85, r: 34, g: 197, b: 94 }, // matte green (#22C55E)
  { t: 1.0, r: 34, g: 197, b: 94 },
];

export function getBatterySpectrumColor(percent: number): string {
  const t = Math.min(1, Math.max(0, percent / 100));
  for (let i = 0; i < STOPS.length - 1; i++) {
    const a = STOPS[i];
    const b = STOPS[i + 1];
    if (t >= a.t && t <= b.t) {
      const local = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t);
      const r = Math.round(a.r + (b.r - a.r) * local);
      const g = Math.round(a.g + (b.g - a.g) * local);
      const bl = Math.round(a.b + (b.b - a.b) * local);
      return `rgb(${r}, ${g}, ${bl})`;
    }
  }
  return '#22C55E';
}

function clampBattery(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/**
 * Shared 20-segment interactive Battery Gauge.
 * - Top readout is directly tappable for exact numeric entry (0-100).
 * - Bar supports direct pointer tap & smooth drag mapped 1:1 to segments + keyboard arrows.
 * - Color spectrum transitions continuously from matte red (0-25%) -> amber -> olive -> green (80-100%).
 * - Zero bottom tick numbers, zero hint captions, zero separate range slider.
 */
export const BatteryGauge: React.FC<BatteryGaugeProps> = ({
  value,
  onChange,
  ariaLabel,
  compact = false,
  testIdPrefix = 'battery',
}) => {
  const clamped = clampBattery(value);
  const barRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const [isEditingNumber, setIsEditingNumber] = useState(false);
  const [draftText, setDraftText] = useState(String(clamped));

  const computeValueFromPointer = (clientX: number): number => {
    const el = barRef.current;
    if (!el) return clamped;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return clamped;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return clampBattery(Math.round(ratio * SEGMENT_COUNT) * 5);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    draggingRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointerId
    }
    const next = computeValueFromPointer(e.clientX);
    onChange(next);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const next = computeValueFromPointer(e.clientX);
    if (next !== clamped) {
      onChange(next);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointerId
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onChange(clampBattery(clamped + 5));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onChange(clampBattery(clamped - 5));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(100);
    }
  };

  const commitDraft = () => {
    const parsed = parseLocalizedInt(draftText);
    if (parsed !== null) {
      onChange(clampBattery(parsed));
    }
    setIsEditingNumber(false);
  };

  const activeSpectrumColor = getBatterySpectrumColor(clamped);

  return (
    <div className="w-full space-y-4">
      <div className="flex items-center justify-center">
        {isEditingNumber ? (
          <div className="inline-flex items-baseline justify-center gap-1">
            <input
              type="text"
              inputMode="numeric"
              autoFocus
              data-testid={`${testIdPrefix}-manual-input`}
              value={draftText}
              onChange={(e) => setDraftText(sanitizeLocalizedNumericInput(e.target.value, 3))}
              onBlur={commitDraft}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitDraft();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setIsEditingNumber(false);
                }
              }}
              className={`font-timer font-semibold text-center bg-transparent border-b-2 border-[var(--vc-amber)] focus:outline-none text-[var(--vc-text)] w-24 ${
                compact ? 'text-2xl' : 'text-4xl'
              }`}
            />
            <span
              className={`font-timer font-semibold ${compact ? 'text-xl' : 'text-3xl'}`}
              style={{ color: activeSpectrumColor }}
            >
              %
            </span>
          </div>
        ) : (
          <button
            type="button"
            data-testid={`${testIdPrefix}-percent`}
            onClick={() => {
              setDraftText(String(clamped));
              setIsEditingNumber(true);
            }}
            aria-label={ariaLabel}
            className="min-h-[44px] px-3 rounded-xl hover:bg-[var(--vc-surface-elevated)] transition-colors flex items-center justify-center"
          >
            <span
              dir="ltr"
              className={`font-timer font-semibold tracking-tight ${
                compact ? 'text-2xl' : 'text-4xl'
              }`}
              style={{ color: activeSpectrumColor }}
            >
              {clamped}%
            </span>
          </button>
        )}
      </div>

      <div
        ref={barRef}
        dir="ltr"
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped}
        data-testid={`${testIdPrefix}-bar`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
        className={`w-full rounded-2xl border border-[var(--vc-border)] bg-[var(--vc-surface)] flex items-stretch gap-1 select-none touch-none cursor-ew-resize focus-visible:outline-2 focus-visible:outline-[var(--vc-amber)] ${
          compact ? 'p-1.5 h-11' : 'p-2 h-14'
        }`}
      >
        {Array.from({ length: SEGMENT_COUNT }).map((_, idx) => {
          const segStart = idx * 5;
          const segEnd = segStart + 5;
          const fillFraction =
            clamped >= segEnd ? 1 : clamped <= segStart ? 0 : (clamped - segStart) / 5;
          const segColor = getBatterySpectrumColor((idx + 0.5) * 5);

          return (
            <div
              key={idx}
              className="flex-1 rounded-[5px] bg-[var(--vc-bg)] overflow-hidden pointer-events-none"
            >
              {fillFraction > 0 && (
                <div
                  className="h-full transition-[width,background-color] duration-100"
                  style={{
                    width: `${fillFraction * 100}%`,
                    backgroundColor: segColor,
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
