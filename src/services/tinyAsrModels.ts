export interface TinyAsrModelSpec {
  file: string;
  name: string;
  langs: string[];
  mb: number;
}

export const TINYASR_GH_WEB_BASE = 'https://dkaraush.github.io/tinyasr/web/';
export const TINYASR_GH_MODELS_BASE = 'https://dkaraush.github.io/tinyasr/models/';
export const TINYASR_HF_MODELS_BASE =
  'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/';

export const TINYASR_WASM_PLAIN = 'tinyasr.wasm';
export const TINYASR_WASM_RELAXED = 'tinyasr-relaxed.wasm';
export const TINYASR_VAD_FILE = 'silero_vad.onnx.gz';
export const TINYASR_PARA_FILE = 'tinypar.tpar.gz';
export const TINYASR_RUNTIME_OVERHEAD_MB = 3.5;

/**
 * Verified upstream tinyasr INT4 Zipformer models (GPL-3.0-or-later, ~30-38 MiB gzipped each).
 * Downloaded lazily on user opt-in and persisted in CacheStorage for permanent offline use.
 */
export const TINYASR_MODELS: TinyAsrModelSpec[] = [
  { file: 'fa.tzf', name: 'فارسی (Persian)', langs: ['fa'], mb: 34.2 },
  { file: 'en-ru-uk.tzf', name: 'English, Русский, Українська', langs: ['en', 'ru', 'uk'], mb: 31.9 },
  { file: 'ar.tzf', name: 'العربية (MSA + dialects)', langs: ['ar', 'ar-EG', 'ar-Levantine', 'ar-Gulf', 'ar-IQ', 'ar-MA', 'ar-DZ', 'ar-TN', 'ar-LY', 'ar-SD', 'ar-YE', 'ar-MR'], mb: 29.8 },
  { file: 'en-es-it-pt.tzf', name: 'English, Español, Italiano, Português', langs: ['en', 'es', 'it', 'pt'], mb: 30.7 },
  { file: 'fr-de.tzf', name: 'Français, Deutsch', langs: ['fr', 'de'], mb: 30.8 },
  { file: 'tr-az.tzf', name: 'Türkçe, Azərbaycan', langs: ['tr', 'az'], mb: 29.9 },
  { file: 'hi-mr-ur.tzf', name: 'हिन्दी, मराठी, اردو', langs: ['hi', 'hi-Deva', 'mr', 'mr-Deva', 'ur'], mb: 30.4 },
  { file: 'zh.tzf', name: '中文 (Simplified / Traditional)', langs: ['zh-Hans', 'zh-Hant'], mb: 35.5 },
  { file: 'ja.tzf', name: '日本語 (Japanese)', langs: ['ja', 'ja-Hira', 'ja-Kana'], mb: 37.0 },
  { file: 'ko.tzf', name: '한국어 (Korean)', langs: ['ko'], mb: 36.0 },
  { file: 'ku.tzf', name: 'Kurdî (Kurmanji, Sorani)', langs: ['ku-Kurmanji', 'ku-Sorani'], mb: 35.1 },
  { file: 'uz.tzf', name: 'Oʻzbekcha (Uzbek)', langs: ['uz-Latn', 'uz-Latin-Russian', 'uz-Cyrl'], mb: 32.6 },
  { file: 'tg.tzf', name: 'Тоҷикӣ (Tajik)', langs: ['tg'], mb: 35.0 },
  { file: 'tk.tzf', name: 'Türkmençe (Turkmen)', langs: ['tk'], mb: 35.0 },
  { file: 'kk-ky.tzf', name: 'Қазақша, Кыргызча', langs: ['kk', 'ky'], mb: 36.0 },
  { file: 'tt-ba.tzf', name: 'Татарча, Башҡортса', langs: ['tt', 'ba'], mb: 36.0 },
  { file: 'pl-cs-sk.tzf', name: 'Polski, Čeština, Slovenčina', langs: ['pl', 'cs', 'sk'], mb: 30.3 },
  { file: 'nl-sv-no-da-is-af.tzf', name: 'NL, SV, NO, DA, IS, AF', langs: ['nl', 'sv', 'no-Bokmål', 'no-Nynorsk', 'da', 'is', 'af'], mb: 36.5 },
  { file: 'bg-sr-hr-bs-sl-mk.tzf', name: 'BG, SR, HR, BS, SL, MK', langs: ['bg', 'sr', 'hr', 'bs', 'sl', 'mk'], mb: 35.1 },
  { file: 'ro-sq.tzf', name: 'Română, Shqip', langs: ['ro', 'sq'], mb: 35.1 },
  { file: 'hu-fi-et.tzf', name: 'Magyar, Suomi, Eesti', langs: ['hu', 'fi', 'et'], mb: 36.2 },
  { file: 'el.tzf', name: 'Ελληνικά (Greek)', langs: ['el'], mb: 34.2 },
  { file: 'he.tzf', name: 'עברית (Hebrew)', langs: ['he'], mb: 36.0 },
  { file: 'ka-hy.tzf', name: 'ქართული, Հայերեն', langs: ['ka', 'hy'], mb: 35.1 },
  { file: 'be.tzf', name: 'Беларуская (Belarusian)', langs: ['be'], mb: 35.1 },
  { file: 'lt-lv.tzf', name: 'Lietuvių, Latviešu', langs: ['lt', 'lv'], mb: 35.1 },
  { file: 'id-ms.tzf', name: 'Bahasa Indonesia, Melayu', langs: ['id', 'ms'], mb: 29.9 },
  { file: 'vi.tzf', name: 'Tiếng Việt (Vietnamese)', langs: ['vi'], mb: 35.1 },
  { file: 'th-lo.tzf', name: 'ไทย, ລາວ (Thai, Lao)', langs: ['th', 'lo'], mb: 35.1 },
  { file: 'my.tzf', name: 'မြန်မာ (Burmese)', langs: ['my'], mb: 34.2 },
  { file: 'yue.tzf', name: '廣東話 (Cantonese)', langs: ['yue'], mb: 37.9 },
  { file: 'bn.tzf', name: 'বাংলা (Bengali)', langs: ['bn'], mb: 34.2 },
  { file: 'gu-bn-pa-si-or-as.tzf', name: 'GU, BN, PA, SI, OR, AS', langs: ['gu', 'bn', 'pa', 'si', 'or', 'as'], mb: 36.5 },
  { file: 'ta-te-kn-ml.tzf', name: 'TA, TE, KN, ML', langs: ['ta', 'te', 'kn', 'ml'], mb: 37.0 },
  { file: 'en-km.tzf', name: 'English, ខ្មែរ (Khmer)', langs: ['en', 'km'], mb: 28.7 },
  { file: 'mn.tzf', name: 'Монгол (Mongolian)', langs: ['mn'], mb: 35.0 },
  { file: 'am.tzf', name: 'አማርኛ (Amharic)', langs: ['am'], mb: 35.0 },
];

const UI_LANG_TO_MODEL: Record<string, string> = {
  fa: 'fa.tzf',
  en: 'en-ru-uk.tzf',
  ru: 'en-ru-uk.tzf',
  ar: 'ar.tzf',
  es: 'en-es-it-pt.tzf',
  pt: 'en-es-it-pt.tzf',
  fr: 'fr-de.tzf',
  de: 'fr-de.tzf',
  tr: 'tr-az.tzf',
  hi: 'hi-mr-ur.tzf',
  zh: 'zh.tzf',
  ja: 'ja.tzf',
  ko: 'ko.tzf',
};

export function getDefaultTinyAsrModelForLanguage(uiLang: string): TinyAsrModelSpec {
  const base = (uiLang || 'en').toLowerCase().split('-')[0];
  const file = UI_LANG_TO_MODEL[base] ?? 'en-ru-uk.tzf';
  return TINYASR_MODELS.find((m) => m.file === file) ?? TINYASR_MODELS[0];
}

export function getTinyAsrModelByFile(file: string | null | undefined): TinyAsrModelSpec | null {
  if (!file) return null;
  return TINYASR_MODELS.find((m) => m.file === file) ?? null;
}

export function resolveTinyAsrLangParam(modelFile: string, uiLang: string): { langs: string; startLang: string } {
  const spec = getTinyAsrModelByFile(modelFile);
  if (!spec || spec.langs.length === 0) {
    return { langs: '', startLang: '' };
  }
  const base = (uiLang || 'en').toLowerCase().split('-')[0];
  if (modelFile === 'zh.tzf') {
    return { langs: 'zh-Hans', startLang: 'zh-Hans' };
  }
  if (modelFile === 'ar.tzf') {
    return { langs: 'ar', startLang: 'ar' };
  }
  const exact = spec.langs.find((l) => l.toLowerCase() === base || l.toLowerCase().startsWith(`${base}-`));
  if (exact) {
    return { langs: exact, startLang: exact };
  }
  return { langs: spec.langs[0], startLang: spec.langs[0] };
}
