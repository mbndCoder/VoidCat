import en from './en.json';
import fa from './fa.json';
import ar from './ar.json';
import es from './es.json';
import fr from './fr.json';
import de from './de.json';
import tr from './tr.json';
import ru from './ru.json';
import zh from './zh.json';
import ja from './ja.json';
import ko from './ko.json';
import pt from './pt.json';
import hi from './hi.json';

export type LocaleCode =
  | 'en'
  | 'fa'
  | 'ar'
  | 'es'
  | 'fr'
  | 'de'
  | 'tr'
  | 'ru'
  | 'zh'
  | 'ja'
  | 'ko'
  | 'pt'
  | 'hi';

export type TranslationKey = keyof typeof en;

const DICTIONARIES: Record<string, Record<string, string>> = {
  en,
  fa,
  ar,
  es,
  fr,
  de,
  tr,
  ru,
  zh,
  ja,
  ko,
  pt,
  hi,
};

const RTL_LANGS = new Set(['fa', 'ar', 'he', 'ur', 'ps', 'ku']);

export function getDirectionForLanguage(lang: string): 'rtl' | 'ltr' {
  const base = lang.toLowerCase().split('-')[0];
  return RTL_LANGS.has(base) ? 'rtl' : 'ltr';
}

export function translate(
  lang: string,
  key: TranslationKey | (string & {}),
  vars?: Record<string, string | number>
): string {
  const base = lang.toLowerCase().split('-')[0];
  const dict = DICTIONARIES[base] ?? DICTIONARIES.en;
  let text = dict[key] ?? DICTIONARIES.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replace(new RegExp(`\\{\\{${k}\\}\\}`, 'g'), String(v));
    }
  }
  return text;
}

export const AVAILABLE_LANGUAGES: Array<{ code: LocaleCode; label: string; flag: string }> = [
  { code: 'en', label: 'English', flag: '🇺🇸' },
  { code: 'fa', label: 'فارسی', flag: '🇮🇷' },
  { code: 'ar', label: 'العربية', flag: '🇸🇦' },
  { code: 'es', label: 'Español', flag: '🇪🇸' },
  { code: 'fr', label: 'Français', flag: '🇫🇷' },
  { code: 'de', label: 'Deutsch', flag: '🇩🇪' },
  { code: 'tr', label: 'Türkçe', flag: '🇹🇷' },
  { code: 'ru', label: 'Русский', flag: '🇷🇺' },
  { code: 'zh', label: '简体中文', flag: '🇨🇳' },
  { code: 'ja', label: '日本語', flag: '🇯🇵' },
  { code: 'ko', label: '한국어', flag: '🇰🇷' },
  { code: 'pt', label: 'Português', flag: '🇧🇷' },
  { code: 'hi', label: 'हिन्दी', flag: '🇮🇳' },
];
