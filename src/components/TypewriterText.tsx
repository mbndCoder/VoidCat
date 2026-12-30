import React, { useEffect, useRef, useState } from 'react';

interface TypewriterTextProps {
  text: string;
  /** Stable key ensuring this message types out strictly ONCE per session (never replays on reopen/rerender). */
  onceKey?: string;
  speedMs?: number;
  className?: string;
  onComplete?: () => void;
  onTypingChange?: (typing: boolean) => void;
}

const MAX_COMPLETED_KEYS = 400;
const completedTypewriterKeys = new Set<string>();

export function hasTypewriterCompleted(key: string): boolean {
  return completedTypewriterKeys.has(key);
}

export function markTypewriterCompleted(key: string): void {
  if (!key) return;
  if (!completedTypewriterKeys.has(key) && completedTypewriterKeys.size >= MAX_COMPLETED_KEYS) {
    const oldest = completedTypewriterKeys.values().next().value;
    if (oldest !== undefined) {
      completedTypewriterKeys.delete(oldest);
    }
  }
  completedTypewriterKeys.add(key);
}

export function resetTypewriterRegistry(): void {
  completedTypewriterKeys.clear();
}

export const TypewriterText: React.FC<TypewriterTextProps> = ({
  text,
  onceKey,
  speedMs = 15,
  className = '',
  onComplete,
  onTypingChange,
}) => {
  const effectiveKey = onceKey ?? text;
  const alreadyTyped = hasTypewriterCompleted(effectiveKey);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const onTypingChangeRef = useRef(onTypingChange);
  onTypingChangeRef.current = onTypingChange;

  const [shown, setShown] = useState(() => (alreadyTyped ? text : text.slice(0, 1)));
  const [done, setDone] = useState(() => alreadyTyped || text.length <= 1);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const key = onceKey ?? text;
    if (!text) {
      setShown('');
      setDone(true);
      onTypingChangeRef.current?.(false);
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    if (hasTypewriterCompleted(key) || text.length <= 1 || reducedMotion) {
      markTypewriterCompleted(key);
      setShown(text);
      setDone(true);
      onTypingChangeRef.current?.(false);
      return;
    }

    let idx = 1;
    let started = false;
    setShown(text.slice(0, 1));
    setDone(false);
    onTypingChangeRef.current?.(true);

    const stepSize = text.length > 180 ? 3 : text.length > 90 ? 2 : 1;
    const id = setInterval(() => {
      started = true;
      idx += stepSize;
      if (idx >= text.length) {
        setShown(text);
        setDone(true);
        markTypewriterCompleted(key);
        clearInterval(id);
        intervalRef.current = null;
        onTypingChangeRef.current?.(false);
        onCompleteRef.current?.();
      } else {
        setShown(text.slice(0, idx));
      }
    }, speedMs);
    intervalRef.current = id;

    return () => {
      clearInterval(id);
      if (intervalRef.current === id) intervalRef.current = null;
      onTypingChangeRef.current?.(false);
      // If the user already saw this text start typing and closed/switched panels,
      // mark it complete so reopening never replays the typing animation from scratch.
      if (started) {
        markTypewriterCompleted(key);
      }
    };
  }, [text, onceKey, speedMs]);

  return (
    <span
      data-testid="typewriter-text"
      data-typed-done={done ? 'true' : 'false'}
      className={className}
      onClick={() => {
        if (!done) {
          if (intervalRef.current) {
            clearInterval(intervalRef.current);
            intervalRef.current = null;
          }
          markTypewriterCompleted(onceKey ?? text);
          setShown(text);
          setDone(true);
          onTypingChangeRef.current?.(false);
          onCompleteRef.current?.();
        }
      }}
    >
      {shown || text}
      {!done && (
        <span
          aria-hidden="true"
          className="inline-block w-[2px] h-[1em] bg-[var(--vc-amber)] align-middle ms-0.5 animate-pulse"
        />
      )}
    </span>
  );
};
