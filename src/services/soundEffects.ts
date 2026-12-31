/**
 * Clean, warm matte Web Audio cues (zero external MP3 assets, works completely offline).
 * Properly unlocks and awaits AudioContext resume before scheduling harmonic notes
 * so cues are reliably audible across desktop, mobile web, and PWA wrappers.
 */

export type VoidSoundCue =
  | 'done'
  | 'void'
  | 'shred'
  | 'redline'
  | 'timer_start'
  | 'timer_pause'
  | 'timer_stop'
  | 'break_end'
  | 'gentle_ping'
  | 'preview';

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    try {
      sharedCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedCtx;
}

function scheduleTone(
  ctx: AudioContext,
  opts: {
    startOffsetSec: number;
    freqStart: number;
    freqEnd: number;
    durationSec: number;
    gainPeak: number;
    type: OscillatorType;
    filterHz?: number;
  }
): void {
  const now = ctx.currentTime + opts.startOffsetSec;
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc.type = opts.type;
  osc.frequency.setValueAtTime(opts.freqStart, now);
  osc.frequency.exponentialRampToValueAtTime(
    Math.max(40, opts.freqEnd),
    now + opts.durationSec
  );

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(opts.filterHz ?? 2400, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(opts.gainPeak, now + 0.014);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + opts.durationSec);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  osc.onended = () => {
    try {
      osc.disconnect();
      filter.disconnect();
      gain.disconnect();
    } catch {
      // ignore disconnect errors
    }
  };

  osc.start(now);
  osc.stop(now + opts.durationSec + 0.03);
}

function dispatchCue(ctx: AudioContext, cue: VoidSoundCue): void {
  switch (cue) {
    case 'preview':
      scheduleTone(ctx, {
        startOffsetSec: 0,
        freqStart: 440,
        freqEnd: 440,
        durationSec: 0.14,
        gainPeak: 0.2,
        type: 'sine',
      });
      scheduleTone(ctx, {
        startOffsetSec: 0.09,
        freqStart: 659.25,
        freqEnd: 659.25,
        durationSec: 0.22,
        gainPeak: 0.18,
        type: 'sine',
      });
      break;
    case 'done':
      // Calm ascending fifth chime
      scheduleTone(ctx, {
        startOffsetSec: 0,
        freqStart: 392,
        freqEnd: 440,
        durationSec: 0.14,
        gainPeak: 0.22,
        type: 'sine',
      });
      scheduleTone(ctx, {
        startOffsetSec: 0.08,
        freqStart: 587.33,
        freqEnd: 659.25,
        durationSec: 0.24,
        gainPeak: 0.2,
        type: 'sine',
      });
      break;
    case 'void':
      // Smooth low matte drop into the black hole
      scheduleTone(ctx, {
        startOffsetSec: 0,
        freqStart: 220,
        freqEnd: 88,
        durationSec: 0.26,
        gainPeak: 0.24,
        type: 'triangle',
        filterHz: 1100,
      });
      break;
    case 'shred':
      // Three crisp soft paper ticks
      scheduleTone(ctx, {
        startOffsetSec: 0,
        freqStart: 560,
        freqEnd: 340,
        durationSec: 0.06,
        gainPeak: 0.18,
        type: 'triangle',
      });
      scheduleTone(ctx, {
        startOffsetSec: 0.065,
        freqStart: 490,
        freqEnd: 290,
        durationSec: 0.06,
        gainPeak: 0.17,
        type: 'triangle',
      });
      scheduleTone(ctx, {
        startOffsetSec: 0.13,
        freqStart: 420,
        freqEnd: 240,
        durationSec: 0.075,
        gainPeak: 0.16,
        type: 'triangle',
      });
      break;
    case 'redline':
      // Firm matte double recoil knock
      scheduleTone(ctx, {
        startOffsetSec: 0,
        freqStart: 195,
        freqEnd: 130,
        durationSec: 0.12,
        gainPeak: 0.24,
        type: 'triangle',
        filterHz: 1200,
      });
      scheduleTone(ctx, {
        startOffsetSec: 0.11,
        freqStart: 155,
        freqEnd: 105,
        durationSec: 0.16,
        gainPeak: 0.22,
        type: 'triangle',
        filterHz: 1000,
      });
      break;
    case 'timer_start':
      scheduleTone(ctx, {
        startOffsetSec: 0,
        freqStart: 440,
        freqEnd: 523.25,
        durationSec: 0.13,
        gainPeak: 0.18,
        type: 'sine',
      });
      break;
    case 'timer_pause':
    case 'timer_stop':
      scheduleTone(ctx, {
        startOffsetSec: 0,
        freqStart: 466.16,
        freqEnd: 349.23,
        durationSec: 0.14,
        gainPeak: 0.17,
        type: 'sine',
      });
      break;
    case 'break_end':
      // Warm gentle three-note bell (never jarring)
      scheduleTone(ctx, {
        startOffsetSec: 0,
        freqStart: 523.25,
        freqEnd: 523.25,
        durationSec: 0.22,
        gainPeak: 0.22,
        type: 'sine',
      });
      scheduleTone(ctx, {
        startOffsetSec: 0.16,
        freqStart: 659.25,
        freqEnd: 659.25,
        durationSec: 0.26,
        gainPeak: 0.2,
        type: 'sine',
      });
      scheduleTone(ctx, {
        startOffsetSec: 0.34,
        freqStart: 783.99,
        freqEnd: 783.99,
        durationSec: 0.36,
        gainPeak: 0.18,
        type: 'sine',
      });
      break;
    case 'gentle_ping':
      // Ultra-soft, warm, non-stressful two-note bell whisper (low gain, gentle attack & decay)
      scheduleTone(ctx, {
        startOffsetSec: 0,
        freqStart: 523.25,
        freqEnd: 523.25,
        durationSec: 0.24,
        gainPeak: 0.08,
        type: 'sine',
        filterHz: 1400,
      });
      scheduleTone(ctx, {
        startOffsetSec: 0.14,
        freqStart: 659.25,
        freqEnd: 659.25,
        durationSec: 0.34,
        gainPeak: 0.07,
        type: 'sine',
        filterHz: 1300,
      });
      break;
  }
}

export function playVoidSoundCue(enabled: boolean | undefined, cue: VoidSoundCue): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const state = ctx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      const requestedAt = Date.now();
      void ctx
        .resume()
        .then(() => {
          if (Date.now() - requestedAt > 1500) return;
          dispatchCue(ctx, cue);
        })
        .catch(() => {
          // Audio playback blocked by browser autoplay policy before user gesture
        });
      return;
    }
    dispatchCue(ctx, cue);
  } catch {
    // Silent fallback when audio output is unavailable
  }
}
