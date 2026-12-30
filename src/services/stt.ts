import { translate } from '../locales';
import type { AppSettings, STTEngine } from '../types/voidcat';
import { tinyAsrProvider, tinyAsrRuntime } from './tinyAsr';

export interface SttSessionOptions {
  lang: string;
  initialText?: string;
  onChunk: (fullText: string) => void;
  onError: (message: string) => void;
  onStateChange: (listening: boolean) => void;
  /** Emits smoothed live microphone amplitude in 0..1 for waveform visualization (0 = silence). */
  onLevel?: (level: number) => void;
}

export interface SttProvider {
  isSupported: () => boolean;
  start: (opts: SttSessionOptions) => void;
  stop: () => void;
  /** Stop immediately and discard buffered chunks so text never reappears after Send. */
  cancel?: () => void;
}

export interface VoiceSttConfig {
  engine: STTEngine;
  modelPack: string | null;
  downloaded: boolean;
  settings?: AppSettings;
  /** Called when the user taps the mic before downloading an offline tinyasr pack. */
  onMissingPack?: () => void;
}

let voiceConfigGetter: () => VoiceSttConfig = () => ({
  engine: 'decoupled_tinyasr_silero_vad',
  modelPack: null,
  downloaded: false,
});

export function configureVoiceStt(getter: () => VoiceSttConfig): void {
  voiceConfigGetter = getter;
}

/**
 * Offline-only unified voice engine backed strictly by tinyasr WASM across
 * Web, Linux, Windows, macOS, Android, and iOS. Online dictation stays cleanly
 * delegated to the user's own OS or mobile keyboard.
 */
export const voiceStt: SttProvider = {
  isSupported: () => tinyAsrProvider.isSupported(),
  start: (opts) => {
    const cfg = voiceConfigGetter();
    const hasPack = Boolean(cfg.downloaded && cfg.modelPack);
    if (!tinyAsrProvider.isSupported()) {
      opts.onStateChange(false);
      opts.onError(translate(opts.lang, 'settings.tinyasrUnsupported'));
      cfg.onMissingPack?.();
      return;
    }
    if (!hasPack) {
      opts.onStateChange(false);
      if (cfg.onMissingPack) {
        cfg.onMissingPack();
      } else {
        opts.onError(translate(opts.lang, 'stt.packMissing'));
      }
      return;
    }
    tinyAsrRuntime.setConfiguredModelFile(cfg.modelPack);
    tinyAsrProvider.start(opts);
  },
  stop: () => {
    tinyAsrProvider.stop();
  },
  cancel: () => {
    tinyAsrProvider.cancel?.();
  },
};
