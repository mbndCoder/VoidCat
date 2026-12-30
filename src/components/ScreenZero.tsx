import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Download,
  Monitor,
  Moon,
  Shield,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { useVoidCatStore } from '../store/useVoidCatStore';
import { AVAILABLE_LANGUAGES, translate } from '../locales';
import { VoidCatAvatar } from './VoidCatAvatar';
import { TypewriterText } from './TypewriterText';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  fetchDemoStatus,
  isNativeOrEmbeddedClient,
  type DemoStatusPayload,
} from '../services/aiAdapter';
import type { ThemeMode } from '../types/voidcat';

export const ScreenZero: React.FC = () => {
  const settings = useVoidCatStore((s) => s.settings);
  const completeScreenZero = useVoidCatStore((s) => s.completeScreenZero);
  const updateSettings = useVoidCatStore((s) => s.updateSettings);
  const setSettingsOpen = useVoidCatStore((s) => s.setSettingsOpen);
  const setPrivacyModalOpen = useVoidCatStore((s) => s.setPrivacyModalOpen);

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIosHint, setShowIosHint] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [demoStatus, setDemoStatus] = useState<DemoStatusPayload | null>(null);
  const langMenuRef = useRef<HTMLDivElement | null>(null);

  const isNative = isNativeOrEmbeddedClient();

  useEffect(() => {
    // On web, probe same-origin /api/demo/status quietly; on native apps avoid unsolicited launch pings.
    if (isNative) return;
    const controller = new AbortController();
    void fetchDemoStatus(controller.signal).then((st) => {
      if (!controller.signal.aborted && st) setDemoStatus(st);
    });
    return () => controller.abort();
  }, [isNative]);

  useEffect(() => {
    if (!langMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLangMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [langMenuOpen]);

  const lang = settings.uiLanguage;
  const activeLang =
    AVAILABLE_LANGUAGES.find((l) => l.code === lang) ?? AVAILABLE_LANGUAGES[0];
  const themes: Array<{ id: ThemeMode; key: string; Icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'auto', key: 'settings.themeAuto', Icon: Monitor },
    { id: 'void', key: 'settings.themeVoid', Icon: Moon },
    { id: 'clay', key: 'settings.themeClay', Icon: Sun },
  ];

  return (
    <main className="vc-station-scroll overflow-x-clip">
      <div className="my-auto w-full max-w-lg flex flex-col items-center text-center">
        {/* Language + Theme Selector Bar */}
        <div className="mb-5 [@media(max-height:700px)]:mb-3 w-full flex flex-wrap items-center justify-center gap-2 text-xs text-[var(--vc-text-muted)]">
          <div ref={langMenuRef} className="relative">
            <button
              type="button"
              aria-label={translate(lang, 'settings.language')}
              aria-haspopup="listbox"
              aria-expanded={langMenuOpen}
              data-testid="screenzero-language-select"
              onClick={() => setLangMenuOpen((v) => !v)}
              className="min-h-[38px] px-3 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-surface)] text-xs text-[var(--vc-text)] inline-flex items-center gap-2 hover:border-[var(--vc-border-strong)] focus:outline-none focus:border-[var(--vc-amber)] transition-colors"
            >
              <span className="text-sm leading-none" aria-hidden="true">
                {activeLang.flag}
              </span>
              <span>{activeLang.label}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[var(--vc-text-muted)] transition-transform ${
                  langMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {langMenuOpen && (
              <div
                role="listbox"
                data-testid="screenzero-language-menu"
                className="vc-menu-enter absolute start-0 mt-1.5 w-52 max-h-64 overflow-y-auto rounded-xl border border-[var(--vc-border-strong)] bg-[var(--vc-surface)] p-1.5 space-y-0.5 z-30 shadow-lg text-start"
              >
                {AVAILABLE_LANGUAGES.map((l) => {
                  const selected = l.code === lang;
                  return (
                    <button
                      key={l.code}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      data-testid={`screenzero-language-option-${l.code}`}
                      onClick={() => {
                        setLangMenuOpen(false);
                        void updateSettings({ uiLanguage: l.code });
                      }}
                      className={`w-full min-h-[38px] px-2.5 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors ${
                        selected
                          ? 'bg-[var(--vc-amber)]/12 text-[var(--vc-text)] font-medium'
                          : 'text-[var(--vc-text-muted)] hover:bg-[var(--vc-bg)] hover:text-[var(--vc-text)]'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span className="text-sm leading-none shrink-0" aria-hidden="true">
                          {l.flag}
                        </span>
                        <span className="truncate">{l.label}</span>
                      </span>
                      {selected && (
                        <Check className="w-3.5 h-3.5 text-[var(--vc-amber)] shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div
            role="radiogroup"
            aria-label={translate(lang, 'settings.theme')}
            data-testid="screenzero-theme-toggle"
            className="inline-flex items-center rounded-xl border border-[var(--vc-border)] bg-[var(--vc-surface)] p-0.5"
          >
            {themes.map(({ id, key, Icon }) => {
              const active = settings.theme === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-testid={`screenzero-theme-${id}`}
                  onClick={() => void updateSettings({ theme: id })}
                  className={`min-h-[34px] px-2.5 rounded-lg text-xs inline-flex items-center gap-1.5 transition-colors ${
                    active
                      ? 'bg-[var(--vc-surface-elevated)] text-[var(--vc-text)] font-medium border border-[var(--vc-amber)]/70'
                      : 'text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] border border-transparent'
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active ? 'text-[var(--vc-amber)]' : 'text-[var(--vc-text-faint)]'
                    }`}
                  />
                  <span>{translate(lang, key)}</span>
                </button>
              );
            })}
          </div>
        </div>

        <VoidCatAvatar state="ready" size={136} className="mb-3.5 [@media(max-height:700px)]:mb-2 [@media(max-height:700px)]:!w-[104px] [@media(max-height:700px)]:!h-[104px]" />

        <h1 className="text-2xl [@media(max-height:700px)]:text-xl font-semibold tracking-tight text-[var(--vc-text)] mb-3.5 [@media(max-height:700px)]:mb-2">
          VoidCat
        </h1>

        <div className="w-full text-start border border-[var(--vc-border)] bg-[var(--vc-surface)] rounded-2xl p-4 [@media(max-height:700px)]:p-3 mb-5 [@media(max-height:700px)]:mb-3 min-h-[76px] [@media(max-height:700px)]:min-h-[64px]">
          <TypewriterText
            text={translate(lang, 'screenZero.intro')}
            onceKey={`screenzero:intro:${lang}`}
            className="text-sm sm:text-[15px] leading-7 [@media(max-height:700px)]:leading-6 text-[var(--vc-text)] whitespace-pre-line"
          />
        </div>

        <div className="w-full flex flex-col gap-3 [@media(max-height:700px)]:gap-2">
          <button
            type="button"
            data-testid="screenzero-start-ai"
            onClick={() => void completeScreenZero('ai')}
            className="vc-btn vc-btn-primary w-full min-h-[48px] px-5 py-3 rounded-xl text-sm font-medium"
          >
            {translate(lang, 'screenZero.startAI')}
          </button>

          {(isNative ||
            (demoStatus?.enabled && demoStatus.userRemaining > 0 && demoStatus.globalRemaining > 0)) && (
            <div className="space-y-1">
              <button
                type="button"
                data-testid="screenzero-try-demo"
                onClick={async () => {
                  await updateSettings({
                    useDemoMode: true,
                    aiAdapter: 'custom_http',
                    baseUrl: '',
                    apiKey: '',
                    customModelId: '',
                  });
                  await completeScreenZero('ai');
                }}
                className="vc-btn w-full min-h-[46px] px-5 py-2.5 rounded-xl text-xs sm:text-sm text-[var(--vc-amber)] border-[var(--vc-amber)]/45 hover:bg-[var(--vc-amber)]/10"
              >
                {translate(lang, 'screenZero.tryDemo')}
              </button>
              <p
                data-testid="screenzero-demo-quality-note"
                className="text-xs text-[var(--vc-text-faint)] leading-5 px-2"
              >
                {translate(lang, 'settings.demoQualityNote')}
              </p>
            </div>
          )}

          <button
            type="button"
            data-testid="screenzero-start-offline"
            onClick={() => void completeScreenZero('offline')}
            className="vc-btn w-full min-h-[48px] px-5 py-3 rounded-xl text-sm text-[var(--vc-text-muted)] hover:text-[var(--vc-text)]"
          >
            {translate(lang, 'screenZero.startOffline')}
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="w-full min-h-[44px] px-4 py-2 text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] flex items-center justify-center gap-2 transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{translate(lang, 'screenZero.configureCustom')}</span>
          </button>
        </div>

        <div className="mt-5 pt-4 border-t border-[var(--vc-border)] w-full flex flex-col sm:flex-row items-center justify-center gap-3 text-xs text-[var(--vc-text-muted)]">
          {!isInstalled && (isInstallable || isIOS) && (
            <button
              type="button"
              onClick={() => {
                if (isInstallable) void install();
                else setShowIosHint((v) => !v);
              }}
              className="flex items-center gap-1.5 hover:text-[var(--vc-text)] transition-colors min-h-[40px] px-2"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{translate(lang, 'screenZero.installPwa')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setPrivacyModalOpen(true)}
            className="flex items-center gap-1.5 hover:text-[var(--vc-text)] transition-colors min-h-[40px] px-2"
          >
            <Shield className="w-3.5 h-3.5" />
            <span>{translate(lang, 'screenZero.privacyLink')}</span>
          </button>
        </div>

        {showIosHint && (
          <p className="mt-3 text-xs text-[var(--vc-text-muted)] border border-[var(--vc-border)] rounded-xl px-4 py-2.5">
            {translate(lang, 'screenZero.iosInstallHint')}
          </p>
        )}
      </div>
    </main>
  );
};
