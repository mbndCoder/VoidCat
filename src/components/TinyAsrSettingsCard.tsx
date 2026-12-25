import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Download, Mic, Trash2, X } from 'lucide-react';
import { useVoidCatStore } from '../store/useVoidCatStore';
import { translate } from '../locales';
import {
  TINYASR_MODELS,
  TINYASR_RUNTIME_OVERHEAD_MB,
  getDefaultTinyAsrModelForLanguage,
  getTinyAsrModelByFile,
} from '../services/tinyAsrModels';
import {
  deleteTinyAsrPack,
  downloadTinyAsrPack,
  getTinyAsrCacheStatus,
  isTinyAsrSupported,
  type TinyAsrCacheStatus,
  type TinyAsrProgress,
} from '../services/tinyAsr';

interface TinyAsrSettingsCardProps {
  highlighted?: boolean;
}

export const TinyAsrSettingsCard: React.FC<TinyAsrSettingsCardProps> = ({
  highlighted = false,
}) => {
  const settings = useVoidCatStore((s) => s.settings);
  const updateSettings = useVoidCatStore((s) => s.updateSettings);
  const lang = settings.uiLanguage;

  const recommended = getDefaultTinyAsrModelForLanguage(lang);
  const [selectedPack, setSelectedPack] = useState<string>(
    settings.localSttModelPack ?? recommended.file
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [cacheStatus, setCacheStatus] = useState<TinyAsrCacheStatus>({
    supported: isTinyAsrSupported(),
    runtimeReady: false,
    installedModels: [],
    totalBytes: 0,
  });
  const [progress, setProgress] = useState<TinyAsrProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const refreshStatus = async () => {
    const st = await getTinyAsrCacheStatus();
    setCacheStatus(st);
    const hasActive = Boolean(
      settings.localSttModelPack && st.installedModels.includes(settings.localSttModelPack)
    );
    if (settings.localSttDownloaded !== hasActive && st.supported) {
      void updateSettings({
        localSttDownloaded: hasActive,
        ...(hasActive
          ? {}
          : {
              sttEngine:
                settings.sttEngine === 'decoupled_tinyasr_silero_vad'
                  ? 'web_speech_patched'
                  : settings.sttEngine,
            }),
      });
    }
  };

  useEffect(() => {
    void refreshStatus();
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (settings.localSttModelPack) {
      setSelectedPack(settings.localSttModelPack);
    } else {
      setSelectedPack(recommended.file);
    }
  }, [settings.localSttModelPack, recommended.file]);

  const activeSpec = getTinyAsrModelByFile(selectedPack) ?? recommended;
  const isSelectedInstalled =
    cacheStatus.runtimeReady && cacheStatus.installedModels.includes(activeSpec.file);
  const isTinyAsrActive =
    settings.sttEngine === 'decoupled_tinyasr_silero_vad' && isSelectedInstalled;
  const downloadMb = cacheStatus.runtimeReady
    ? activeSpec.mb
    : Number((activeSpec.mb + TINYASR_RUNTIME_OVERHEAD_MB).toFixed(1));

  const handleDownload = async () => {
    setMenuOpen(false);
    setErrorMsg(null);
    setBusy(true);
    setProgress({ loadedBytes: 0, totalBytes: 1, percent: 0, stage: 'runtime' });
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await downloadTinyAsrPack(activeSpec.file, activeSpec.mb, setProgress, controller.signal);
      await refreshStatus();
      await updateSettings({
        sttEngine: 'decoupled_tinyasr_silero_vad',
        localSttModelPack: activeSpec.file,
        localSttDownloaded: true,
      });
    } catch (err) {
      if (!controller.signal.aborted) {
        const raw = err instanceof Error ? err.message : String(err);
        setErrorMsg(translate(lang, 'settings.tinyasrError', { reason: raw.slice(0, 120) }));
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
      setProgress(null);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleDelete = async (file: string) => {
    setMenuOpen(false);
    setErrorMsg(null);
    setBusy(true);
    try {
      await deleteTinyAsrPack(file);
      const nextStatus = await getTinyAsrCacheStatus();
      setCacheStatus(nextStatus);
      if (settings.localSttModelPack === file) {
        const nextModel = nextStatus.installedModels[0] ?? null;
        await updateSettings({
          localSttModelPack: nextModel,
          localSttDownloaded: Boolean(nextModel),
          sttEngine: nextModel ? settings.sttEngine : 'web_speech_patched',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSelectEngine = (useOffline: boolean) => {
    setErrorMsg(null);
    if (!useOffline) {
      void updateSettings({ sttEngine: 'web_speech_patched' });
      return;
    }
    if (isSelectedInstalled) {
      void updateSettings({
        sttEngine: 'decoupled_tinyasr_silero_vad',
        localSttModelPack: activeSpec.file,
        localSttDownloaded: true,
      });
    }
  };

  return (
    <div
      id="vc-tinyasr-section"
      data-testid="settings-tinyasr-section"
      className={`space-y-3 pt-3 border-t border-[var(--vc-border)]/60 rounded-xl transition-shadow ${
        highlighted ? 'ring-2 ring-[var(--vc-amber)]/50 p-3 bg-[var(--vc-bg)]/40' : ''
      }`}
    >
      <div className="space-y-0.5 min-w-0">
        <span className="flex items-center gap-1.5 text-xs text-[var(--vc-text)] font-medium">
          <Mic className="w-3.5 h-3.5 text-[var(--vc-amber)] shrink-0" aria-hidden="true" />
          <span>{translate(lang, 'settings.tinyasrTitle')}</span>
        </span>
        <p className="text-[11px] text-[var(--vc-text-faint)] leading-5">
          {translate(lang, 'settings.tinyasrDesc')}
        </p>
      </div>

      {/* Equal-height matte engine segmented control matching VoidCat Timer Mode cards */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          data-testid="stt-engine-web"
          onClick={() => handleSelectEngine(false)}
          className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs flex items-center justify-center transition-colors ${
            !isTinyAsrActive
              ? 'border-[var(--vc-amber)] bg-[var(--vc-amber)]/12 text-[var(--vc-text)] font-medium'
              : 'border-[var(--vc-border)] bg-[var(--vc-bg)] text-[var(--vc-text-muted)] hover:border-[var(--vc-border-strong)] hover:text-[var(--vc-text)]'
          }`}
        >
          {translate(lang, 'settings.sttWeb')}
        </button>
        <button
          type="button"
          data-testid="stt-engine-tinyasr"
          disabled={!isSelectedInstalled}
          onClick={() => handleSelectEngine(true)}
          className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs flex items-center justify-center transition-colors disabled:opacity-45 ${
            isTinyAsrActive
              ? 'border-[var(--vc-amber)] bg-[var(--vc-amber)]/12 text-[var(--vc-text)] font-medium'
              : 'border-[var(--vc-border)] bg-[var(--vc-bg)] text-[var(--vc-text-muted)] hover:border-[var(--vc-border-strong)] hover:text-[var(--vc-text)]'
          }`}
        >
          {translate(lang, 'settings.tinyasrOfflineMode')}
        </button>
      </div>

      {!cacheStatus.supported ? (
        <p className="rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] px-3.5 py-2.5 text-[11px] text-[var(--vc-text-muted)] leading-5">
          {translate(lang, 'settings.tinyasrUnsupported')}
        </p>
      ) : (
        <div className="rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] p-3 space-y-3">
          {/* Custom VoidCat-native language pack dropdown (matches Provider & Language dropdowns) */}
          <div ref={menuRef} className="space-y-1.5">
            <span className="block text-[11px] text-[var(--vc-text-muted)]">
              {translate(lang, 'settings.tinyasrPackLabel')}
            </span>
            <button
              type="button"
              data-testid="tinyasr-model-select"
              data-pack-value={activeSpec.file}
              aria-haspopup="listbox"
              aria-expanded={menuOpen}
              aria-label={translate(lang, 'settings.tinyasrPackLabel')}
              disabled={busy}
              onClick={() => setMenuOpen((v) => !v)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-surface)] text-xs text-[var(--vc-text)] flex items-center justify-between gap-2.5 hover:border-[var(--vc-border-strong)] transition-colors disabled:opacity-50"
            >
              <span className="flex items-center gap-2 min-w-0 truncate">
                <span className="truncate font-medium">{activeSpec.name}</span>
                {isSelectedInstalled && (
                  <Check className="w-3.5 h-3.5 text-[var(--vc-done)] shrink-0" aria-hidden="true" />
                )}
              </span>
              <span className="flex items-center gap-2 shrink-0">
                <span dir="ltr" className="font-timer text-[11px] text-[var(--vc-text-faint)]">
                  {activeSpec.mb} MiB
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-[var(--vc-text-muted)] transition-transform shrink-0 ${
                    menuOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </span>
            </button>

            {menuOpen && (
              <div
                role="listbox"
                data-testid="tinyasr-model-menu"
                className="w-full max-h-56 overflow-y-auto rounded-xl border border-[var(--vc-border-strong)] bg-[var(--vc-surface)] p-1.5 space-y-1"
              >
                {TINYASR_MODELS.map((m) => {
                  const selected = m.file === activeSpec.file;
                  const installed = cacheStatus.installedModels.includes(m.file);
                  return (
                    <button
                      key={m.file}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      data-testid={`tinyasr-model-option-${m.file}`}
                      onClick={() => {
                        setMenuOpen(false);
                        setSelectedPack(m.file);
                        setErrorMsg(null);
                        if (cacheStatus.runtimeReady && installed) {
                          void updateSettings({
                            localSttModelPack: m.file,
                            localSttDownloaded: true,
                          });
                        }
                      }}
                      className={`w-full min-h-[40px] px-3 rounded-lg text-start text-xs flex items-center justify-between gap-2 transition-colors ${
                        selected
                          ? 'bg-[var(--vc-amber)]/12 text-[var(--vc-text)] font-medium'
                          : 'text-[var(--vc-text-muted)] hover:bg-[var(--vc-bg)] hover:text-[var(--vc-text)]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0 truncate">
                        <span className="truncate">{m.name}</span>
                        {installed && (
                          <Check className="w-3.5 h-3.5 text-[var(--vc-done)] shrink-0" aria-hidden="true" />
                        )}
                      </span>
                      <span dir="ltr" className="font-timer text-[11px] text-[var(--vc-text-faint)] shrink-0">
                        {m.mb} MiB
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Aligned full-width action row — zero uneven wrapping */}
          {isSelectedInstalled ? (
            <div className="flex items-center justify-between gap-2.5 pt-0.5">
              <span className="text-xs text-[var(--vc-done)] flex items-center gap-1.5 font-medium">
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{translate(lang, 'settings.sttPackReady')}</span>
              </span>
              <button
                type="button"
                data-testid="tinyasr-delete-btn"
                disabled={busy}
                onClick={() => void handleDelete(activeSpec.file)}
                className="vc-btn vc-btn-danger min-h-[40px] px-3.5 rounded-xl text-xs flex items-center gap-1.5 shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{translate(lang, 'hud.delete')}</span>
              </button>
            </div>
          ) : busy ? (
            <div className="space-y-2">
              {progress && (
                <div data-testid="tinyasr-progress" className="space-y-1.5">
                  <div className="h-2 w-full rounded-full bg-[var(--vc-surface)] border border-[var(--vc-border)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--vc-amber)] transition-all duration-150"
                      style={{ width: `${progress.percent}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <p dir="ltr" className="text-[11px] font-timer text-[var(--vc-text-muted)]">
                      {progress.percent}% · {(progress.loadedBytes / (1024 * 1024)).toFixed(1)} /{' '}
                      {(progress.totalBytes / (1024 * 1024)).toFixed(1)} MiB
                    </p>
                    <button
                      type="button"
                      data-testid="tinyasr-cancel-btn"
                      onClick={handleCancel}
                      className="vc-btn min-h-[34px] px-3 rounded-lg text-[11px] flex items-center gap-1 shrink-0"
                    >
                      <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{translate(lang, 'hud.cancel')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              data-testid="tinyasr-download-btn"
              onClick={() => void handleDownload()}
              className="vc-btn vc-btn-primary w-full min-h-[44px] px-4 rounded-xl text-xs font-medium flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{translate(lang, 'settings.tinyasrDownload', { mb: downloadMb })}</span>
            </button>
          )}

          {errorMsg && (
            <p className="text-[11px] text-[var(--vc-redline)] leading-5 break-words">{errorMsg}</p>
          )}

          <p className="text-[11px] text-[var(--vc-text-faint)] leading-5">
            {translate(lang, 'settings.tinyasrLicenseNote')}
          </p>
        </div>
      )}
    </div>
  );
};
