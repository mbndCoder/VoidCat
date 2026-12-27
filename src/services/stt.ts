import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import {
  computeVoiceLevelFromRms,
  decideSttReconnect,
  decideSttStartupWatchdog,
  sanitizeSttTranscriptChunk,
  type VoiceGateState,
} from '../core/logic';
import type { STTEngine } from '../types/voidcat';
import { tinyAsrProvider, tinyAsrRuntime } from './tinyAsr';

export interface SttSessionOptions {
  lang: string;
  initialText?: string;
  onChunk: (fullText: string) => void;
  onError: (message: string) => void;
  onStateChange: (listening: boolean) => void;
  /** Emits smoothed live microphone amplitude in 0..1 for real waveform visualization (0 = true silence). */
  onLevel?: (level: number) => void;
}

export interface SttProvider {
  isSupported: () => boolean;
  start: (opts: SttSessionOptions) => void;
  stop: () => void;
  /** Stop immediately and discard any buffered/pending transcript chunks (prevents text reappearing after Send). */
  cancel?: () => void;
}

const LANG_BCP47_MAP: Record<string, string> = {
  fa: 'fa-IR',
  en: 'en-US',
  ar: 'ar-SA',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
  tr: 'tr-TR',
  ru: 'ru-RU',
  zh: 'zh-CN',
  ja: 'ja-JP',
  ko: 'ko-KR',
  pt: 'pt-BR',
  hi: 'hi-IN',
};

interface BrowserSpeechRecognitionEvent extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: { transcript: string };
    };
  };
}

interface BrowserSpeechRecognitionErrorEvent extends Event {
  error: string;
}

interface BrowserSpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  lang: string;
  onstart?: (() => void) | null;
  onresult: ((e: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((e: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function isMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

function getMobileResumeHint(lang: string): string {
  const norm = (lang || 'en').toLowerCase().split('-')[0];
  if (norm === 'fa') {
    return 'ضبط متوقف شد. دوباره روی میکروفون بزن یا بسته صوتی آفلاین (tinyasr) رو از تنظیمات صدا دانلود کن.';
  }
  if (norm === 'ar') {
    return 'توقف التسجيل. اضغط على الميكروفون للمتابعة أو نزّل حزمة الصوت دون اتصال (tinyasr) من إعدادات الصوت.';
  }
  return 'Voice paused. Tap the mic to resume, or download the offline voice pack (tinyasr) in Voice Settings.';
}

/**
 * Continuous, user-controlled Web Speech provider with mobile/Android hardening:
 * - Hooks rec.onstart + strict 2500ms startup watchdog so silent mobile WebView rejections
 *   never leave the mic UI stuck in a false-listening state.
 * - Adds an idle no-result watchdog and document visibilitychange listener so backgrounding
 *   or OS audio-focus preemption cleanly resets the mic UI.
 * - Seamlessly re-arms on normal engine silence limits until the user taps Stop.
 */
class PatchedWebSpeechProvider implements SttProvider {
  private recognition: BrowserSpeechRecognition | null = null;
  private isUserStopped = true;
  private isListening = false;
  private basePrefix = '';
  private committedSegments: string[] = [];
  private activeOpts: SttSessionOptions | null = null;
  private lastTranscriptLen = 0;
  private instanceStartedAt = 0;
  private lastActivityAt = 0;
  private hasStartedForInstance = false;
  private hasAnyResultSinceStart = false;
  private consecutiveRapidFails = 0;
  private lastErrorCode: string | null = null;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private startupWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private idleWatchdogTimer: ReturnType<typeof setInterval> | null = null;
  private errorEndGuardTimer: ReturnType<typeof setTimeout> | null = null;
  private visibilityListenerAttached = false;

  // Real microphone amplitude meter (desktop only; never competes with Android SpeechRecognizer audio focus)
  private audioStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private levelRafId: number | null = null;
  private speechDecayTimer: ReturnType<typeof setTimeout> | null = null;
  private gateState: VoiceGateState = { level: 0, noiseFloor: 0.012 };
  private hasLiveAudioMeter = false;
  private audioMeterDisabled = false;
  private audioMeterStartedAt = 0;

  private readonly handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden' && this.isListening) {
      this.stop();
    }
  };

  isSupported(): boolean {
    return getSpeechCtor() !== null;
  }

  private emitText(interim: string): void {
    const parts = [this.basePrefix, ...this.committedSegments, interim.trim()].filter(
      (p) => p.length > 0
    );
    this.activeOpts?.onChunk(parts.join(' ').replace(/\s+/g, ' ').trim());
  }

  private clearRestartTimer(): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  private clearStartupWatchdog(): void {
    if (this.startupWatchdogTimer) {
      clearTimeout(this.startupWatchdogTimer);
      this.startupWatchdogTimer = null;
    }
  }

  private clearIdleWatchdog(): void {
    if (this.idleWatchdogTimer) {
      clearInterval(this.idleWatchdogTimer);
      this.idleWatchdogTimer = null;
    }
  }

  private clearErrorEndGuard(): void {
    if (this.errorEndGuardTimer) {
      clearTimeout(this.errorEndGuardTimer);
      this.errorEndGuardTimer = null;
    }
  }

  private attachVisibilityListener(): void {
    if (this.visibilityListenerAttached || typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.visibilityListenerAttached = true;
  }

  private detachVisibilityListener(): void {
    if (!this.visibilityListenerAttached || typeof document === 'undefined') return;
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.visibilityListenerAttached = false;
  }

  private clearSpeechDecayTimer(): void {
    if (this.speechDecayTimer) {
      clearTimeout(this.speechDecayTimer);
      this.speechDecayTimer = null;
    }
  }

  private pulseFromSpeechDelta(deltaChars: number): void {
    if (this.hasLiveAudioMeter || !this.isListening) return;
    if (deltaChars <= 0) return;

    this.clearSpeechDecayTimer();
    const intensity = Math.min(0.92, 0.32 + Math.min(deltaChars, 14) * 0.042);
    this.activeOpts?.onLevel?.(intensity);

    this.speechDecayTimer = setTimeout(() => {
      if (!this.isListening) return;
      this.activeOpts?.onLevel?.(0);
    }, 240);
  }

  private stopAudioMeter(): void {
    this.hasLiveAudioMeter = false;
    this.clearSpeechDecayTimer();
    if (this.levelRafId !== null) {
      cancelAnimationFrame(this.levelRafId);
      this.levelRafId = null;
    }
    if (this.audioStream) {
      this.audioStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      this.audioStream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
    this.analyser = null;
    this.gateState = { level: 0, noiseFloor: 0.012 };
    this.activeOpts?.onLevel?.(0);
  }

  private async startDesktopAudioMeter(): Promise<void> {
    if (isMobileBrowser() || this.audioMeterDisabled) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
        },
        video: false,
      });
      if (this.isUserStopped || !this.isListening) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => undefined);
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.5;
      source.connect(analyser);

      this.audioStream = stream;
      this.audioCtx = ctx;
      this.analyser = analyser;
      this.hasLiveAudioMeter = true;
      this.audioMeterStartedAt = Date.now();
      this.gateState = { level: 0, noiseFloor: 0.014 };

      const buf = new Uint8Array(analyser.fftSize);
      const tick = () => {
        if (!this.analyser || this.isUserStopped || !this.isListening) return;
        this.analyser.getByteTimeDomainData(buf);
        let sumSq = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = (buf[i] - 128) / 128;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / buf.length);
        this.gateState = computeVoiceLevelFromRms(rms, this.gateState);
        this.activeOpts?.onLevel?.(this.gateState.level);
        this.levelRafId = requestAnimationFrame(tick);
      };
      this.levelRafId = requestAnimationFrame(tick);
    } catch {
      this.hasLiveAudioMeter = false;
    }
  }

  private abortForWatchdog(reason: 'startup' | 'idle'): void {
    const opts = this.activeOpts;
    this.isUserStopped = true;
    this.isListening = false;
    this.clearRestartTimer();
    this.clearStartupWatchdog();
    this.clearIdleWatchdog();
    this.clearErrorEndGuard();
    this.clearSpeechDecayTimer();
    this.detachVisibilityListener();

    const rec = this.recognition;
    this.recognition = null;
    if (rec) {
      try {
        rec.onstart = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.onspeechstart = null;
        rec.onspeechend = null;
        rec.abort();
      } catch {
        // ignore
      }
    }
    this.stopAudioMeter();
    opts?.onLevel?.(0);
    opts?.onStateChange(false);
    if (opts && (reason === 'startup' || isMobileBrowser())) {
      opts.onError(getMobileResumeHint(opts.lang));
    }
  }

  private armIdleWatchdog(): void {
    this.clearIdleWatchdog();
    this.idleWatchdogTimer = setInterval(() => {
      if (this.isUserStopped || !this.isListening) {
        this.clearIdleWatchdog();
        return;
      }
      const now = Date.now();
      const action = decideSttStartupWatchdog({
        isUserStopped: this.isUserStopped,
        isMobile: isMobileBrowser(),
        hasStartedForInstance: this.hasStartedForInstance,
        elapsedSinceStartCallMs: now - this.instanceStartedAt,
        hasAnyResultSinceStart: this.hasAnyResultSinceStart,
        elapsedSinceLastActivityMs: now - this.lastActivityAt,
      });
      if (action === 'abort_idle_no_result') {
        this.abortForWatchdog('idle');
      }
    }, 5000);
  }

  private launchInstance(isReconnect: boolean = false): void {
    const Ctor = getSpeechCtor();
    if (!Ctor || !this.activeOpts || this.isUserStopped) return;

    this.clearRestartTimer();
    this.clearStartupWatchdog();
    const opts = this.activeOpts;
    const rec = new Ctor();
    rec.lang = LANG_BCP47_MAP[opts.lang] ?? opts.lang ?? 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    this.instanceStartedAt = Date.now();
    this.lastActivityAt = this.instanceStartedAt;
    this.hasStartedForInstance = false;
    this.hasAnyResultSinceStart = false;
    this.lastErrorCode = null;
    this.lastTranscriptLen = 0;

    const instanceCommitted: string[] = [];
    let latestInterim = '';

    rec.onstart = () => {
      if (this.recognition !== rec || this.isUserStopped) return;
      this.hasStartedForInstance = true;
      this.lastActivityAt = Date.now();
      this.clearStartupWatchdog();
      this.clearErrorEndGuard();
      // Start desktop waveform analyser only AFTER SpeechRecognition acquires the mic cleanly
      // and permanently stand down if the OS/browser audio server rejects concurrent capture.
      if (!isMobileBrowser() && !this.audioMeterDisabled && !this.hasLiveAudioMeter && !this.audioStream) {
        void this.startDesktopAudioMeter();
      }
    };

    rec.onspeechstart = () => {
      if (this.recognition !== rec || this.isUserStopped) return;
      this.hasStartedForInstance = true;
      this.lastActivityAt = Date.now();
      this.clearStartupWatchdog();
    };

    rec.onresult = (event: BrowserSpeechRecognitionEvent) => {
      if (this.recognition !== rec || this.isUserStopped) return;
      this.hasStartedForInstance = true;
      this.hasAnyResultSinceStart = true;
      this.lastActivityAt = Date.now();
      this.clearStartupWatchdog();
      this.consecutiveRapidFails = 0;
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const raw = sanitizeSttTranscriptChunk(res?.[0]?.transcript ?? '');
        if (!raw) continue;
        if (res.isFinal) {
          const prevCommitted = instanceCommitted[instanceCommitted.length - 1] ?? '';
          if (raw !== prevCommitted) {
            instanceCommitted.push(raw);
          }
        } else {
          interim = interim ? `${interim} ${raw}` : raw;
        }
      }
      latestInterim = interim.trim();

      const fullInstanceText = [...instanceCommitted, latestInterim]
        .filter((s) => s.length > 0)
        .join(' ')
        .trim();

      const delta = Math.abs(fullInstanceText.length - this.lastTranscriptLen);
      this.lastTranscriptLen = fullInstanceText.length;
      if (delta > 0) {
        this.pulseFromSpeechDelta(delta);
      }

      const combinedParts = [this.basePrefix, ...this.committedSegments, fullInstanceText].filter(
        (p) => p.length > 0
      );
      opts.onChunk(combinedParts.join(' ').replace(/\s+/g, ' ').trim());
    };

    rec.onspeechend = () => {
      if (!this.hasLiveAudioMeter) {
        this.clearSpeechDecayTimer();
        opts.onLevel?.(0);
      }
    };

    rec.onerror = (ev: BrowserSpeechRecognitionErrorEvent) => {
      if (this.recognition !== rec || this.isUserStopped) return;
      const err = ev.error || 'unknown';
      const isFa = (opts.lang || '').toLowerCase().startsWith('fa');
      this.lastErrorCode = err;
      this.clearStartupWatchdog();

      // 'no-speech' and 'aborted' are benign pauses, BUT some browsers drop onend afterward;
      // disable desktop concurrent getUserMedia if it caused an immediate abort, and re-arm cleanly
      // via decideSttReconnect instead of hard-killing the user's active recording.
      if (err === 'aborted' || err === 'no-speech') {
        if (
          err === 'aborted' &&
          this.hasLiveAudioMeter &&
          Date.now() - this.audioMeterStartedAt < 3000
        ) {
          this.audioMeterDisabled = true;
          this.stopAudioMeter();
        }
        this.clearErrorEndGuard();
        this.errorEndGuardTimer = setTimeout(() => {
          this.errorEndGuardTimer = null;
          if (this.recognition !== rec || this.isUserStopped) return;
          const decision = decideSttReconnect({
            isUserStopped: this.isUserStopped,
            instanceDurationMs: Date.now() - this.instanceStartedAt,
            consecutiveRapidFails: this.consecutiveRapidFails,
            lastError: err,
            isMobile: isMobileBrowser(),
            hadResultInInstance: this.hasAnyResultSinceStart,
          });
          this.consecutiveRapidFails = decision.nextRapidFails;
          if (decision.shouldRestart) {
            this.recognition = null;
            try {
              rec.onstart = null;
              rec.onresult = null;
              rec.onerror = null;
              rec.onend = null;
              rec.onspeechstart = null;
              rec.onspeechend = null;
              rec.abort();
            } catch {
              // ignore
            }
            this.launchInstance(true);
            return;
          }
          this.abortForWatchdog('idle');
        }, 1800);
        return;
      }

      this.isUserStopped = true;
      this.isListening = false;
      this.clearRestartTimer();
      this.clearIdleWatchdog();
      this.clearErrorEndGuard();
      this.detachVisibilityListener();
      this.recognition = null;
      try {
        rec.onstart = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.onspeechstart = null;
        rec.onspeechend = null;
        rec.abort();
      } catch {
        // ignore
      }
      this.stopAudioMeter();
      opts.onStateChange(false);

      if (err === 'not-allowed' || err === 'service-not-allowed') {
        opts.onError(
          isFa
            ? 'دسترسی میکروفون داده نشد. از تنظیمات گوشی/مرورگر اجازه میکروفون را برای VoidCat فعال کن.'
            : 'Microphone permission was denied. Enable mic access for VoidCat in device/browser settings.'
        );
        return;
      }
      if (err === 'audio-capture') {
        opts.onError(
          isFa
            ? 'میکروفونی روی دستگاه پیدا نشد یا در حال استفاده توسط برنامه دیگری است.'
            : 'No microphone was found or it is busy in another app.'
        );
        return;
      }
      if (err === 'network') {
        opts.onError(
          isFa
            ? 'سرویس تبدیل گفتار مرورگر پاسخ نمی‌دهد. می‌تونی بسته صوتی آفلاین (tinyasr) رو از تنظیمات صدا دانلود کنی.'
            : 'Browser voice recognition is unavailable. You can download the offline voice pack (tinyasr) in Voice Settings.'
        );
        return;
      }

      opts.onError(
        isFa
          ? `خطا در ضبط صدا (${err}).`
          : `Voice input error (${err}).`
      );
    };

    rec.onend = () => {
      if (this.recognition !== rec) return;
      this.recognition = null;
      this.clearStartupWatchdog();
      this.clearErrorEndGuard();

      // Commit finalized words (and any trailing interim if engine timed out mid-sentence) without duplicating
      const toCommit =
        instanceCommitted.length > 0
          ? instanceCommitted.join(' ').trim()
          : latestInterim.trim();
      if (toCommit) {
        const lastSeg = this.committedSegments[this.committedSegments.length - 1] ?? '';
        if (toCommit !== lastSeg) {
          this.committedSegments.push(toCommit);
        }
        this.emitText('');
      }

      const elapsedMs = Date.now() - this.instanceStartedAt;
      const hadResultInInstance =
        instanceCommitted.length > 0 || latestInterim.trim().length > 0;
      const decision = decideSttReconnect({
        isUserStopped: this.isUserStopped,
        instanceDurationMs: elapsedMs,
        consecutiveRapidFails: this.consecutiveRapidFails,
        lastError: this.lastErrorCode,
        isMobile: isMobileBrowser(),
        hadResultInInstance,
      });
      this.consecutiveRapidFails = decision.nextRapidFails;

      if (decision.shouldRestart) {
        // Stay seamlessly in listening mode until the user taps Stop
        this.restartTimer = setTimeout(() => {
          this.restartTimer = null;
          if (!this.isUserStopped && this.isListening) {
            this.launchInstance(true);
          }
        }, decision.delayMs);
        return;
      }

      this.isUserStopped = true;
      this.isListening = false;
      this.clearIdleWatchdog();
      this.detachVisibilityListener();
      this.stopAudioMeter();
      opts.onStateChange(false);
    };

    this.recognition = rec;

    // Give mobile/VPN connections realistic headroom before treating silence as a dead WebView start
    const startupWatchdogMs = isReconnect || isMobileBrowser() ? 5000 : 6500;
    this.startupWatchdogTimer = setTimeout(() => {
      this.startupWatchdogTimer = null;
      if (this.recognition !== rec || this.isUserStopped) return;
      const action = decideSttStartupWatchdog({
        isUserStopped: this.isUserStopped,
        isMobile: isMobileBrowser(),
        hasStartedForInstance: this.hasStartedForInstance,
        elapsedSinceStartCallMs: Date.now() - this.instanceStartedAt,
        hasAnyResultSinceStart: this.hasAnyResultSinceStart,
        elapsedSinceLastActivityMs: Date.now() - this.lastActivityAt,
      });
      if (action === 'abort_startup_timeout') {
        this.abortForWatchdog('startup');
      }
    }, startupWatchdogMs);

    try {
      rec.start();
    } catch {
      this.clearStartupWatchdog();
      this.recognition = null;
      this.isUserStopped = true;
      this.isListening = false;
      this.clearRestartTimer();
      this.clearIdleWatchdog();
      this.detachVisibilityListener();
      this.stopAudioMeter();
      opts.onStateChange(false);
      opts.onError(
        isReconnect
          ? getMobileResumeHint(opts.lang)
          : (opts.lang || '').toLowerCase().startsWith('fa')
            ? 'شروع ضبط صدا ناموفق بود. دوباره امتحان کنید.'
            : 'Could not start voice input. Please try again.'
      );
    }
  }

  start(opts: SttSessionOptions): void {
    this.stop();

    const isNativeAndroid = (() => {
      try {
        return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
      } catch {
        return false;
      }
    })();

    if (!this.isSupported() || (isNativeAndroid && !getSpeechCtor())) {
      opts.onError(
        (opts.lang || '').toLowerCase().startsWith('fa')
          ? 'سرویس تبدیل گفتار مرورگر روی این گوشی فعال نیست. بسته صوتی آفلاین (tinyasr) رو از تنظیمات صدا دانلود کن تا آفلاین و بدون قطع‌شدن کار کنه.'
          : 'Browser voice dictation is unavailable on this device. Download the offline voice pack (tinyasr) in Voice Settings for reliable hands-free capture.'
      );
      opts.onStateChange(false);
      return;
    }

    this.activeOpts = opts;
    this.isUserStopped = false;
    this.isListening = true;
    this.basePrefix = (opts.initialText ?? '').trim();
    this.committedSegments = [];
    this.lastTranscriptLen = 0;
    this.hasStartedForInstance = false;
    this.hasAnyResultSinceStart = false;
    this.lastActivityAt = Date.now();
    this.consecutiveRapidFails = 0;
    this.lastErrorCode = null;

    this.attachVisibilityListener();
    opts.onStateChange(true);
    opts.onLevel?.(0);
    this.launchInstance(false);
    this.armIdleWatchdog();
  }

  stop(): void {
    this.isUserStopped = true;
    this.isListening = false;
    this.clearRestartTimer();
    this.clearStartupWatchdog();
    this.clearIdleWatchdog();
    this.clearErrorEndGuard();
    this.clearSpeechDecayTimer();
    this.detachVisibilityListener();
    const rec = this.recognition;
    this.recognition = null;
    if (rec) {
      try {
        rec.onstart = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.onspeechstart = null;
        rec.onspeechend = null;
        rec.stop();
      } catch {
        try {
          rec.abort();
        } catch {
          // ignore
        }
      }
    }
    this.stopAudioMeter();
    this.activeOpts?.onStateChange(false);
  }

  cancel(): void {
    const prevOpts = this.activeOpts;
    this.activeOpts = null;
    this.basePrefix = '';
    this.committedSegments = [];
    this.lastTranscriptLen = 0;
    this.isUserStopped = true;
    this.isListening = false;
    this.clearRestartTimer();
    this.clearStartupWatchdog();
    this.clearIdleWatchdog();
    this.clearErrorEndGuard();
    this.clearSpeechDecayTimer();
    this.detachVisibilityListener();
    const rec = this.recognition;
    this.recognition = null;
    if (rec) {
      try {
        rec.onstart = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.onspeechstart = null;
        rec.onspeechend = null;
        rec.abort();
      } catch {
        // ignore
      }
    }
    this.stopAudioMeter();
    prevOpts?.onLevel?.(0);
    prevOpts?.onStateChange(false);
  }
}

export const webSpeechProvider: SttProvider = new PatchedWebSpeechProvider();

/**
 * Native Android speech-recognition provider backed by @capacitor-community/speech-recognition
 * (Android SpeechRecognizer API). Avoids broken/stubbed WebView webkitSpeechRecognition.
 */
class NativeAndroidSpeechProvider implements SttProvider {
  private isListening = false;
  private isUserStopped = true;
  private basePrefix = '';
  private committedSegments: string[] = [];
  private activeOpts: SttSessionOptions | null = null;
  private partialListener: PluginListenerHandle | null = null;
  private stateListener: PluginListenerHandle | null = null;
  private latestPartial = '';

  isSupported(): boolean {
    try {
      return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
    } catch {
      return false;
    }
  }

  private emit(partial: string): void {
    const parts = [this.basePrefix, ...this.committedSegments, partial.trim()].filter(
      (p) => p.length > 0
    );
    this.activeOpts?.onChunk(parts.join(' ').replace(/\s+/g, ' ').trim());
  }

  private async cleanupListeners(): Promise<void> {
    const p = this.partialListener;
    const s = this.stateListener;
    this.partialListener = null;
    this.stateListener = null;
    await Promise.all([
      p?.remove().catch(() => undefined),
      s?.remove().catch(() => undefined),
    ]);
  }

  start(opts: SttSessionOptions): void {
    this.cancel();
    this.activeOpts = opts;
    this.isUserStopped = false;
    this.isListening = true;
    this.basePrefix = (opts.initialText ?? '').trim();
    this.committedSegments = [];
    this.latestPartial = '';
    opts.onStateChange(true);
    opts.onLevel?.(0);

    const isFa = (opts.lang || '').toLowerCase().startsWith('fa');
    void (async () => {
      try {
        const avail = await SpeechRecognition.available();
        if (!avail.available) {
          throw new Error('SPEECH_UNAVAILABLE');
        }
        const perm = await SpeechRecognition.checkPermissions();
        if (perm.speechRecognition !== 'granted') {
          const req = await SpeechRecognition.requestPermissions();
          if (req.speechRecognition !== 'granted') {
            throw new Error('PERMISSION_DENIED');
          }
        }
        if (this.isUserStopped) return;

        this.partialListener = await SpeechRecognition.addListener('partialResults', (data) => {
          if (this.isUserStopped || !this.isListening) return;
          const match = sanitizeSttTranscriptChunk(data.matches?.[0] ?? '');
          if (match) {
            this.latestPartial = match;
            this.emit(match);
            this.activeOpts?.onLevel?.(0.55);
          }
        });

        this.stateListener = await SpeechRecognition.addListener('listeningState', (ev) => {
          if (this.isUserStopped) return;
          if (ev.status === 'stopped') {
            if (this.latestPartial.trim()) {
              this.committedSegments.push(this.latestPartial.trim());
              this.latestPartial = '';
              this.emit('');
            }
            this.isListening = false;
            this.isUserStopped = true;
            const curOpts = this.activeOpts;
            this.activeOpts = null;
            void this.cleanupListeners();
            curOpts?.onLevel?.(0);
            curOpts?.onStateChange(false);
          }
        });

        const res = await SpeechRecognition.start({
          language: LANG_BCP47_MAP[opts.lang] ?? opts.lang ?? 'en-US',
          maxResults: 1,
          partialResults: true,
          popup: false,
        });
        if (!this.isUserStopped && res?.matches?.[0]) {
          const finalText = sanitizeSttTranscriptChunk(res.matches[0]);
          if (finalText) {
            this.latestPartial = '';
            this.committedSegments.push(finalText);
            this.emit('');
          }
        }
      } catch (err) {
        if (this.isUserStopped) return;
        this.isListening = false;
        this.isUserStopped = true;
        const curOpts = this.activeOpts;
        this.activeOpts = null;
        void this.cleanupListeners();
        curOpts?.onLevel?.(0);
        curOpts?.onStateChange(false);
        const msg = err instanceof Error ? err.message : String(err);
        if (msg === 'PERMISSION_DENIED') {
          curOpts?.onError(
            isFa
              ? 'دسترسی میکروفون داده نشد. از تنظیمات گوشی اجازه میکروفون را برای VoidCat فعال کن.'
              : 'Microphone permission was denied. Enable mic access for VoidCat in Android Settings.'
          );
        } else if (msg === 'SPEECH_UNAVAILABLE') {
          curOpts?.onError(
            isFa
              ? 'سرویس گفتار گوگل روی این گوشی در دسترس نیست. بسته صوتی آفلاین (tinyasr) را از تنظیمات صدا دانلود کن.'
              : 'Device speech recognition service is unavailable. Download the offline voice pack (tinyasr) in Voice Settings.'
          );
        } else {
          curOpts?.onError(
            isFa
              ? `ضبط صوتی سیستم متوقف شد (${msg}). می‌تونی از بسته صوتی آفلاین (tinyasr) استفاده کنی.`
              : `Voice input stopped (${msg}). You can switch to the offline voice pack (tinyasr) in Voice Settings.`
          );
        }
      }
    })();
  }

  stop(): void {
    const curOpts = this.activeOpts;
    this.isUserStopped = true;
    this.isListening = false;
    this.activeOpts = null;
    void SpeechRecognition.stop().catch(() => undefined);
    void this.cleanupListeners();
    curOpts?.onLevel?.(0);
    curOpts?.onStateChange(false);
  }

  cancel(): void {
    const curOpts = this.activeOpts;
    this.isUserStopped = true;
    this.isListening = false;
    this.activeOpts = null;
    this.basePrefix = '';
    this.committedSegments = [];
    this.latestPartial = '';
    void SpeechRecognition.stop().catch(() => undefined);
    void this.cleanupListeners();
    curOpts?.onLevel?.(0);
    curOpts?.onStateChange(false);
  }
}

export const nativeAndroidSpeechProvider: SttProvider = new NativeAndroidSpeechProvider();

export interface VoiceSttConfig {
  engine: STTEngine;
  modelPack: string | null;
  downloaded: boolean;
}

let voiceConfigGetter: () => VoiceSttConfig = () => ({
  engine: 'web_speech_patched',
  modelPack: null,
  downloaded: false,
});

export function configureVoiceStt(getter: () => VoiceSttConfig): void {
  voiceConfigGetter = getter;
}

function selectActiveProvider(): SttProvider {
  const cfg = voiceConfigGetter();
  if (
    cfg.engine === 'decoupled_tinyasr_silero_vad' &&
    cfg.downloaded &&
    cfg.modelPack &&
    tinyAsrProvider.isSupported()
  ) {
    tinyAsrRuntime.setConfiguredModelFile(cfg.modelPack);
    return tinyAsrProvider;
  }
  if (nativeAndroidSpeechProvider.isSupported()) {
    return nativeAndroidSpeechProvider;
  }
  return webSpeechProvider;
}

let activeDelegatedProvider: SttProvider | null = null;

/**
 * Unified STT router across Web Speech, native Android SpeechRecognizer, and optional downloaded offline tinyasr WASM plugin.
 * Calling stop() always stops whichever engine was started so no mic stays stuck open.
 */
export const voiceStt: SttProvider = {
  isSupported: () =>
    selectActiveProvider().isSupported() ||
    nativeAndroidSpeechProvider.isSupported() ||
    webSpeechProvider.isSupported(),
  start: (opts) => {
    activeDelegatedProvider?.cancel?.();
    const chosen = selectActiveProvider();
    activeDelegatedProvider = chosen;
    chosen.start(opts);
  },
  stop: () => {
    if (activeDelegatedProvider) {
      activeDelegatedProvider.stop();
      activeDelegatedProvider = null;
    } else {
      nativeAndroidSpeechProvider.stop();
      webSpeechProvider.stop();
      tinyAsrProvider.stop();
    }
  },
  cancel: () => {
    if (activeDelegatedProvider) {
      activeDelegatedProvider.cancel?.();
      activeDelegatedProvider = null;
    } else {
      nativeAndroidSpeechProvider.cancel?.();
      webSpeechProvider.cancel?.();
      tinyAsrProvider.cancel?.();
    }
  },
};
