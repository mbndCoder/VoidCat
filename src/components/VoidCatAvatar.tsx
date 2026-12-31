import React, { useEffect, useState } from 'react';
import type { CatEyeState } from '../types/voidcat';

const ASSET_VER = '?v=9';
const COACH_TALK_ASSET = `/cat/voidcat_coach_talk.png${ASSET_VER}`;

const FULL_ASSETS: Record<CatEyeState, string> = {
  ready: `/cat/voidcat_idle.png${ASSET_VER}`,
  thinking: `/cat/voidcat_thinking.png${ASSET_VER}`,
  offline: `/cat/voidcat_offline.png${ASSET_VER}`,
  hibernation: `/cat/voidcat_hibernation.png${ASSET_VER}`,
  empty_box: `/cat/voidcat_empty_box.png${ASSET_VER}`,
  resting: `/cat/voidcat_resting.png${ASSET_VER}`,
  overtime: `/cat/voidcat_overtime.png${ASSET_VER}`,
  urge: `/cat/voidcat_urge.png${ASSET_VER}`,
  shredder: `/cat/voidcat_shredder.png${ASSET_VER}`,
  stargazer: `/cat/voidcat_stargazer.png${ASSET_VER}`,
  coach: `/cat/voidcat_coach.png${ASSET_VER}`,
  privacy_lock: `/cat/voidcat_privacy_lock.png${ASSET_VER}`,
  pencil_btn: `/cat/voidcat_pencil_btn.png${ASSET_VER}`,
  capture: `/cat/voidcat_capture.png${ASSET_VER}`,
  battery_check: `/cat/voidcat_battery_check.png${ASSET_VER}`,
};

const ICON_ASSETS: Record<CatEyeState, string> = {
  ready: `/cat/voidcat_icon_transparent.png${ASSET_VER}`,
  thinking: `/cat/voidcat_thinking.png${ASSET_VER}`,
  offline: `/cat/voidcat_offline.png${ASSET_VER}`,
  hibernation: `/cat/voidcat_hibernation.png${ASSET_VER}`,
  empty_box: `/cat/voidcat_empty_box.png${ASSET_VER}`,
  resting: `/cat/voidcat_resting.png${ASSET_VER}`,
  overtime: `/cat/voidcat_overtime.png${ASSET_VER}`,
  urge: `/cat/voidcat_urge.png${ASSET_VER}`,
  shredder: `/cat/voidcat_shredder.png${ASSET_VER}`,
  stargazer: `/cat/voidcat_stargazer.png${ASSET_VER}`,
  coach: `/cat/voidcat_coach.png${ASSET_VER}`,
  privacy_lock: `/cat/voidcat_privacy_lock.png${ASSET_VER}`,
  pencil_btn: `/cat/voidcat_pencil_btn.png${ASSET_VER}`,
  capture: `/cat/voidcat_capture.png${ASSET_VER}`,
  battery_check: `/cat/voidcat_battery_check.png${ASSET_VER}`,
};

export const ALL_CAT_AVATAR_STATES: Array<{ state: CatEyeState; label: string }> = [
  { state: 'ready', label: 'Idle / Ready' },
  { state: 'thinking', label: 'Thinking' },
  { state: 'offline', label: 'Offline (Yarn Ball)' },
  { state: 'hibernation', label: 'Hibernation' },
  { state: 'empty_box', label: 'Empty Box' },
  { state: 'resting', label: 'Resting' },
  { state: 'overtime', label: 'Rest Overtime' },
  { state: 'urge', label: 'Urge Wave' },
  { state: 'shredder', label: 'Shredder' },
  { state: 'stargazer', label: 'Stargazer' },
  { state: 'coach', label: 'Coach' },
  { state: 'privacy_lock', label: 'Privacy Lock' },
  { state: 'pencil_btn', label: 'Pencil Button' },
  { state: 'capture', label: 'Brain Dump' },
  { state: 'battery_check', label: 'Battery Check' },
];

/**
 * Persistent in-memory Blob URL + decoded Image cache so cat PNGs fetch ONCE
 * and render instantaneously across every panel and modal without reloading.
 */
const AVATAR_BLOB_URLS = new Map<string, string>();
const AVATAR_IN_FLIGHT = new Map<string, Promise<void>>();
const AVATAR_DECODED_REFS = new Map<string, HTMLImageElement>();
const AVATAR_LISTENERS = new Set<() => void>();
let preloadStarted = false;

function notifyAvatarCacheUpdated(): void {
  AVATAR_LISTENERS.forEach((fn) => fn());
}

function cacheOneAvatar(src: string): Promise<void> {
  if (AVATAR_BLOB_URLS.has(src)) return Promise.resolve();
  const existing = AVATAR_IN_FLIGHT.get(src);
  if (existing) return existing;

  const task = (async () => {
    try {
      const res = await fetch(src);
      if (!res.ok) return;
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const img = new Image();
      img.decoding = 'async';
      img.src = objectUrl;
      if (typeof img.decode === 'function') {
        await img.decode().catch(() => undefined);
      }
      AVATAR_DECODED_REFS.set(src, img);
      AVATAR_BLOB_URLS.set(src, objectUrl);
      notifyAvatarCacheUpdated();
    } catch {
      const img = new Image();
      img.src = src;
      AVATAR_DECODED_REFS.set(src, img);
    } finally {
      AVATAR_IN_FLIGHT.delete(src);
    }
  })();

  AVATAR_IN_FLIGHT.set(src, task);
  return task;
}

export function preloadVoidCatAvatars(): void {
  if (typeof window === 'undefined' || preloadStarted) return;
  preloadStarted = true;
  // Load primary visible avatars first, then warm remaining states when idle so first paint
  // and initial API requests aren't starved on slower connections or low-RAM phones.
  const prioritySrcs = [FULL_ASSETS.ready, ICON_ASSETS.ready, FULL_ASSETS.thinking];
  const prioritySet = new Set(prioritySrcs);
  prioritySrcs.forEach((src) => {
    void cacheOneAvatar(src);
  });

  const warmRest = () => {
    const restSrcs = new Set([
      ...Object.values(FULL_ASSETS),
      ...Object.values(ICON_ASSETS),
      COACH_TALK_ASSET,
    ]);
    restSrcs.forEach((src) => {
      if (!prioritySet.has(src)) {
        void cacheOneAvatar(src);
      }
    });
  };

  const w = window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof w.requestIdleCallback === 'function') {
    w.requestIdleCallback(warmRest, { timeout: 1500 });
  } else {
    window.setTimeout(warmRest, 600);
  }
}

interface VoidCatAvatarProps {
  state: CatEyeState;
  size?: number;
  variant?: 'full' | 'icon';
  /** When true, displays the yarn ball + cat pawprints offline illustration */
  offlineCalm?: boolean;
  /** When true on the coach avatar, animates mouth open/closed in sync with speech typing. */
  talking?: boolean;
  className?: string;
}

export const VoidCatAvatar: React.FC<VoidCatAvatarProps> = ({
  state,
  size = 128,
  variant = 'full',
  offlineCalm = false,
  talking = false,
  className = '',
}) => {
  const [failedSrcs, setFailedSrcs] = useState<Set<string>>(() => new Set());
  const [, setCacheTick] = useState(0);
  const [mouthOpen, setMouthOpen] = useState(false);

  const effectiveState: CatEyeState = offlineCalm ? 'offline' : state;
  const canTalk = talking && effectiveState === 'coach';

  useEffect(() => {
    if (!canTalk) {
      setMouthOpen(false);
      return;
    }
    setMouthOpen(true);
    const id = window.setInterval(() => {
      setMouthOpen((prev) => !prev);
    }, 175);
    return () => {
      window.clearInterval(id);
      setMouthOpen(false);
    };
  }, [canTalk]);

  const map = variant === 'icon' ? ICON_ASSETS : FULL_ASSETS;
  const rawSrc = map[effectiveState] ?? FULL_ASSETS.ready;
  const src = canTalk && mouthOpen ? COACH_TALK_ASSET : rawSrc;
  const fallbackSrc = FULL_ASSETS.ready;
  const baseSrc = failedSrcs.has(src) ? fallbackSrc : src;
  const cachedUrl = AVATAR_BLOB_URLS.get(baseSrc);
  const resolvedSrc = cachedUrl ?? baseSrc;
  const isThinking = effectiveState === 'thinking';

  useEffect(() => {
    if (AVATAR_BLOB_URLS.has(baseSrc)) return;
    const onUpdate = () => {
      if (AVATAR_BLOB_URLS.has(baseSrc)) {
        setCacheTick((t) => t + 1);
      }
    };
    AVATAR_LISTENERS.add(onUpdate);
    void cacheOneAvatar(baseSrc);
    return () => {
      AVATAR_LISTENERS.delete(onUpdate);
    };
  }, [baseSrc]);

  return (
    <div
      data-avatar-state={effectiveState}
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${
        isThinking ? 'vc-breathe' : ''
      } ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <img
        src={resolvedSrc}
        alt=""
        width={size}
        height={size}
        loading="eager"
        decoding="async"
        draggable={false}
        onError={() => {
          if (baseSrc !== fallbackSrc) {
            setFailedSrcs((prev) => {
              if (prev.has(src)) return prev;
              const next = new Set(prev);
              next.add(src);
              return next;
            });
          }
        }}
        className="w-full h-full object-contain pointer-events-none select-none"
      />
    </div>
  );
};
