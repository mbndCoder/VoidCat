import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  Bell,
  Calendar,
  Check,
  ChevronDown,
  Clock,
  Coffee,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Fingerprint,
  Loader2,
  Monitor,
  Moon,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Shield,
  ShieldCheck,
  Sun,
  Trash2,
  Type,
  Upload,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useVoidCatStore } from '../store/useVoidCatStore';
import { useModalLayer } from '../hooks/useModalLayer';
import { AVAILABLE_LANGUAGES, translate } from '../locales';
import type { AIErrorKind } from '../services/aiAdapter';
import {
  cancelActiveAiRequests,
  classifyAiHttpError,
  fetchDemoStatus,
  formatDemoResetLocalTime,
  getLastDemoQuotaResetIso,
  getLastDemoQuotaScope,
  isNativeOrEmbeddedClient,
  pingAIProvider,
  shouldUseDemoMode,
  type DemoStatusPayload,
} from '../services/aiAdapter';
import { recordBackupExported } from '../core/backupReminder';
import { buildSafeDebugReport } from '../utils/debugReport';
import { isTinyAsrSupported } from '../services/tinyAsr';
import {
  VOIDCAT_COFFEE_URL,
  VOIDCAT_GITHUB_URL,
  formatLocalDateForDisplay,
  formatMemoryLineForDisplay,
  resolveAiErrorTranslationKey,
  resolveDumbModeRecoveryStation,
  resolveErrorSettingsTarget,
  validateBackupPayload,
} from '../core/logic';
import { exportFullBackup, importFullBackup } from '../db/dexieDb';
import {
  getCurrentNotificationPermission,
  getEffectiveNotificationPermission,
  getScheduledRemindersCount,
  hashPasscode,
  isCapacitorNative,
  isTauriDesktop,
  openExternalUrlIfNative,
  requestNotificationPermissionSafe,
  sendTestNotificationDetailed,
  type VoidNotificationPermissionState,
} from '../services/platformBridge';
import {
  checkBiometricAvailability,
  enrollWebAuthnPasskey,
  verifyNativeBiometric,
  type BiometricAvailability,
} from '../services/biometricService';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { NumericStepper } from './NumericStepper';
import { ReminderDateTimePicker } from './ReminderDateTimePicker';
import { formatDateWithPreferences } from '../core/calendar';
import { ErrorActionBanner } from './ErrorActionBanner';
import { TinyAsrSettingsCard } from './TinyAsrSettingsCard';
import { playVoidSoundCue } from '../services/soundEffects';
import type {
  AIAdapterProtocol,
  SettingsFocusTarget,
  SettingsTab,
  ThemeMode,
  TimerMode,
} from '../types/voidcat';

const GEMINI_OFFICIAL_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

const PROVIDER_MODES: Array<{
  adapter: AIAdapterProtocol;
  labelKey: string;
  defaultBaseUrl: string;
  defaultModel: string;
}> = [
  {
    adapter: 'custom_http',
    labelKey: 'settings.providerCustom',
    defaultBaseUrl: '',
    defaultModel: '',
  },
  {
    adapter: 'gemini_rest',
    labelKey: 'settings.providerGemini',
    defaultBaseUrl: GEMINI_OFFICIAL_BASE_URL,
    defaultModel: '',
  },
  {
    adapter: 'openai_compatible',
    labelKey: 'settings.providerOpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
  },
  {
    adapter: 'anthropic_messages',
    labelKey: 'settings.providerAnthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-5-haiku-latest',
  },
  {
    adapter: 'local_llm',
    labelKey: 'settings.providerLocal',
    defaultBaseUrl: 'http://localhost:11434/v1',
    defaultModel: 'llama3.2',
  },
];

const GEMINI_MODEL_CHIPS = [
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
  'gemini-helium',
];

const SUPPORT_LINK = (import.meta.env.VITE_SUPPORT_LINK as string | undefined)?.trim() || '';
const SUPPORT_USDT_TRC20 =
  (import.meta.env.VITE_SUPPORT_USDT_TRC20 as string | undefined)?.trim() || '';
const SUPPORT_TON = (import.meta.env.VITE_SUPPORT_TON as string | undefined)?.trim() || '';

export const SettingsModal: React.FC = () => {
  const open = useVoidCatStore((s) => s.settingsOpen);
  const setOpen = useVoidCatStore((s) => s.setSettingsOpen);
  const settingsInitialTab = useVoidCatStore((s) => s.settingsInitialTab);
  const settingsFocusTarget = useVoidCatStore((s) => s.settingsFocusTarget);
  const clearSettingsFocusTarget = useVoidCatStore((s) => s.clearSettingsFocusTarget);
  const setPrivacyModalOpen = useVoidCatStore((s) => s.setPrivacyModalOpen);
  const settings = useVoidCatStore((s) => s.settings);
  const memory = useVoidCatStore((s) => s.memory);
  const reminders = useVoidCatStore((s) => s.reminders);
  const addReminder = useVoidCatStore((s) => s.addReminder);
  const deleteReminder = useVoidCatStore((s) => s.deleteReminder);
  const isOfflineDumbMode = useVoidCatStore((s) => s.isOfflineDumbMode);
  const isAiBusy = useVoidCatStore((s) => s.isAiBusy);
  const switchToOfflineMode = useVoidCatStore((s) => s.switchToOfflineMode);
  const switchToOnlineMode = useVoidCatStore((s) => s.switchToOnlineMode);
  const reconnectAI = useVoidCatStore((s) => s.reconnectAI);
  const updateSettings = useVoidCatStore((s) => s.updateSettings);
  const updateCoreMemoryText = useVoidCatStore((s) => s.updateCoreMemoryText);
  const performFactoryReset = useVoidCatStore((s) => s.performFactoryReset);
  const openTutorialFromSettings = useVoidCatStore((s) => s.openTutorialFromSettings);
  const resetRuntimeBeforeImport = useVoidCatStore((s) => s.resetRuntimeBeforeImport);
  const hydrate = useVoidCatStore((s) => s.hydrate);

  const { isInstallable, isInstalled, install } = usePWAInstall();
  const lang = settings.uiLanguage;

  const [tab, setTab] = useState<SettingsTab>('ai');
  const [highlightedTarget, setHighlightedTarget] = useState<SettingsFocusTarget>(null);
  const [providerMenuOpen, setProviderMenuOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [pingResult, setPingResult] = useState<{
    ok: boolean;
    detail: string;
    errorKind?: AIErrorKind;
    latencyMs?: number;
  } | null>(null);
  const [pinging, setPinging] = useState(false);
  const [pingElapsedSec, setPingElapsedSec] = useState(0);
  const [showApiKey, setShowApiKey] = useState(false);
  const [togglingConnection, setTogglingConnection] = useState(false);
  const togglingConnectionRef = useRef(false);
  const toggleReqIdRef = useRef(0);
  const [modeFeedback, setModeFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [demoStatus, setDemoStatus] = useState<DemoStatusPayload | null>(null);
  const pingAbortRef = useRef<AbortController | null>(null);
  const pingReqIdRef = useRef(0);

  const isNonStandaloneSafari =
    typeof navigator !== 'undefined' &&
    typeof window !== 'undefined' &&
    /^((?!chrome|android|crios|fxios|edgios|opr).)*safari/i.test(navigator.userAgent) &&
    !window.matchMedia?.('(display-mode: standalone)').matches &&
    !(navigator as { standalone?: boolean }).standalone;

  useEffect(() => {
    if (!open || tab !== 'ai') return;
    const controller = new AbortController();
    void fetchDemoStatus(controller.signal).then((st) => {
      if (!controller.signal.aborted) setDemoStatus(st);
    });
    return () => controller.abort();
  }, [open, tab]);

  // Permanent Living Void Memory (read-only by default, pencil edit + 2-step delete)
  const [editingCoreMemory, setEditingCoreMemory] = useState(false);
  const [coreMemoryDraft, setCoreMemoryDraft] = useState(memory.coreMemoryText ?? '');
  const [memorySavedFeedback, setMemorySavedFeedback] = useState(false);
  const [memoryDeleteConfirmOpen, setMemoryDeleteConfirmOpen] = useState(false);

  // Backup & Reset states
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [exportStatus, setExportStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [debugCopied, setDebugCopied] = useState(false);
  const [cutoffPickerOpen, setCutoffPickerOpen] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  // Appearance, Notifications & Privacy Lock states
  const [passInput, setPassInput] = useState('');
  const [passConfirmInput, setPassConfirmInput] = useState('');
  const [passError, setPassError] = useState<string | null>(null);
  const [passSavedFeedback, setPassSavedFeedback] = useState(false);
  const [bioAvail, setBioAvail] = useState<BiometricAvailability | null>(null);
  const [biometricStatus, setBiometricStatus] = useState<string | null>(null);
  const [notifStatus, setNotifStatus] = useState<string | null>(null);
  const [notifErrorDetail, setNotifErrorDetail] = useState<string | null>(null);
  const [notifPermState, setNotifPermState] = useState<VoidNotificationPermissionState | null>(null);
  const [scheduledRemindersCount, setScheduledRemindersCount] = useState<number>(0);
  const [remTextDraft, setRemTextDraft] = useState('');
  const [remTriggerMs, setRemTriggerMs] = useState<number>(() => {
    const d = new Date(Date.now() + 60 * 60_000);
    d.setSeconds(0, 0);
    return d.getTime();
  });
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!editingCoreMemory) {
      setCoreMemoryDraft(memory.coreMemoryText ?? '');
    }
  }, [memory.coreMemoryText, editingCoreMemory]);

  const focusSettingsField = (target: SettingsFocusTarget) => {
    if (!target) return;
    setHighlightedTarget(target);
    const idMap: Record<Exclude<SettingsFocusTarget, null>, string> = {
      apiKey: 'vc-ai-apikey',
      baseUrl: 'vc-ai-baseurl',
      model: 'vc-ai-model',
      notifications: 'vc-notif-section',
      stt: 'vc-tinyasr-section',
    };
    const elId = idMap[target];
    window.setTimeout(() => {
      const el = document.getElementById(elId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
          el.focus();
        }
      }
    }, 60);
    window.setTimeout(() => {
      setHighlightedTarget((curr) => (curr === target ? null : curr));
    }, 2400);
  };

  const cancelActivePing = () => {
    pingReqIdRef.current += 1;
    if (pingAbortRef.current) {
      try {
        pingAbortRef.current.abort();
      } catch {
        // ignore abort error
      }
      pingAbortRef.current = null;
    }
    setPinging(false);
    setPingElapsedSec(0);
  };

  useEffect(() => {
    if (!pinging) return;
    setPingElapsedSec(0);
    const id = window.setInterval(() => {
      setPingElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [pinging]);

  const previousFocusRef = useRef<HTMLElement | null>(null);
  const modalSheetRef = useRef<HTMLDivElement | null>(null);

  useModalLayer(open, modalSheetRef, () => {
    if (providerMenuOpen) {
      setProviderMenuOpen(false);
      return;
    }
    if (langMenuOpen) {
      setLangMenuOpen(false);
      return;
    }
    setOpen(false);
  });

  // Initialize tab & focus target only when opening modal or explicit navigation changes
  useEffect(() => {
    if (!open) {
      if (previousFocusRef.current) {
        previousFocusRef.current.focus();
        previousFocusRef.current = null;
      }
      cancelActivePing();
      if (togglingConnectionRef.current) {
        toggleReqIdRef.current += 1;
        togglingConnectionRef.current = false;
        setTogglingConnection(false);
        cancelActiveAiRequests();
      }
      setProviderMenuOpen(false);
      setLangMenuOpen(false);
      setCutoffPickerOpen(false);
      setExportStatus(null);
      setEditingCoreMemory(false);
      setMemoryDeleteConfirmOpen(false);
      setResetConfirmOpen(false);
      setPingResult(null);
      setModeFeedback(null);
      setImportStatus(null);
      setNotifStatus(null);
      setNotifPermState(null);
      setShowApiKey(false);
      setHighlightedTarget(null);
      setPassInput('');
      setPassConfirmInput('');
      setPassError(null);
      setPassSavedFeedback(false);
      return;
    }

    if (!previousFocusRef.current && document.activeElement instanceof HTMLElement) {
      previousFocusRef.current = document.activeElement;
    }
    setTab(settingsInitialTab);
    void checkBiometricAvailability().then(setBioAvail).catch(() => setBioAvail({ available: false, backend: 'none' }));
    if (settingsFocusTarget) {
      focusSettingsField(settingsFocusTarget);
      clearSettingsFocusTarget();
    }
  }, [open, settingsInitialTab, settingsFocusTarget, clearSettingsFocusTarget]);

  const activeProviderMode =
    PROVIDER_MODES.find((p) => p.adapter === settings.aiAdapter) ?? PROVIDER_MODES[0];

  const handleSelectProvider = (adapter: AIAdapterProtocol) => {
    const mode = PROVIDER_MODES.find((p) => p.adapter === adapter) ?? PROVIDER_MODES[0];
    cancelActivePing();
    setProviderMenuOpen(false);
    setPingResult(null);
    void updateSettings({
      aiAdapter: adapter,
      baseUrl: mode.defaultBaseUrl,
      customModelId: mode.defaultModel,
      useDemoMode: false,
    });
  };

  const handlePing = async () => {
    cancelActivePing();
    const reqId = pingReqIdRef.current + 1;
    pingReqIdRef.current = reqId;
    const controller = new AbortController();
    pingAbortRef.current = controller;
    setPinging(true);
    setPingResult(null);
    setModeFeedback(null);
    try {
      const res = await pingAIProvider(settings, { signal: controller.signal });
      if (pingReqIdRef.current !== reqId || controller.signal.aborted) return;
      if (res.ok) {
        const store = useVoidCatStore.getState();
        const currentStation = store.currentStation;
        const hasActiveTask = store.tasks.some(
          (t) =>
            t.status === 'active' &&
            (!store.activeSessionId || t.sessionId === store.activeSessionId)
        );
        const recoveredStation = resolveDumbModeRecoveryStation({
          currentStation,
          hasActiveTask,
          bootDumpDraft: store.bootDumpDraft,
          viaSettingsPing: true,
        });
        useVoidCatStore.setState({
          isOfflineDumbMode: false,
          lastAiErrorKind: null,
          lastAiErrorMessage: null,
          currentStation: recoveredStation,
          catEyeState: recoveredStation === 'hibernation' ? 'hibernation' : 'ready',
        });
      }
      setPingResult(res);
    } catch (err) {
      if (pingReqIdRef.current !== reqId || controller.signal.aborted) return;
      const msg = err instanceof Error ? err.message : 'Network error';
      setPingResult({ ok: false, detail: msg, errorKind: 'network_timeout' });
    } finally {
      if (pingReqIdRef.current === reqId) {
        pingAbortRef.current = null;
        setPinging(false);
      }
    }
  };

  const handleSaveCoreMemory = async () => {
    await updateCoreMemoryText(coreMemoryDraft);
    setEditingCoreMemory(false);
    setMemorySavedFeedback(true);
    setTimeout(() => setMemorySavedFeedback(false), 1800);
  };

  const handleConfirmDeleteCoreMemory = async () => {
    setCoreMemoryDraft('');
    setEditingCoreMemory(false);
    setMemoryDeleteConfirmOpen(false);
    await updateCoreMemoryText('');
  };

  const updatePomodoroField = (
    field: 'workMinutes' | 'shortBreakMinutes' | 'longBreakMinutes' | 'cyclesBeforeLongBreak',
    val: number
  ) => {
    const nextCfg = {
      workMinutes: settings.pomodoroConfig?.workMinutes ?? 25,
      shortBreakMinutes: settings.pomodoroConfig?.shortBreakMinutes ?? 5,
      longBreakMinutes: settings.pomodoroConfig?.longBreakMinutes ?? 15,
      cyclesBeforeLongBreak: settings.pomodoroConfig?.cyclesBeforeLongBreak ?? 4,
      [field]: val,
    };
    void updateSettings({ pomodoroConfig: nextCfg });
  };

  const handleExport = async (mode: 'save' | 'share' = 'save') => {
    setExportStatus(null);
    const payload = await exportFullBackup(includeSecrets);
    const json = JSON.stringify(payload, null, 2);
    const fileName = `voidcat_backup_${new Date().toISOString().slice(0, 10)}.json`;

    // 1. On Android native, open the real OS File Manager Save-As picker (ACTION_CREATE_DOCUMENT)
    if (mode === 'save' && Capacitor.isNativePlatform()) {
      const nativeSave = (
        window as unknown as {
          VoidCatFileSave?: { saveJson?: (name: string, content: string) => void };
          __voidcatSaveJsonCallback?: (status: string) => void;
        }
      ).VoidCatFileSave;
      if (nativeSave?.saveJson) {
        const result = await new Promise<'saved' | 'cancelled' | 'error'>((resolve) => {
          const w = window as unknown as {
            __voidcatSaveJsonCallback?: (status: string) => void;
          };
          const timer = setTimeout(() => {
            w.__voidcatSaveJsonCallback = undefined;
            resolve('cancelled');
          }, 90_000);
          w.__voidcatSaveJsonCallback = (status: string) => {
            clearTimeout(timer);
            w.__voidcatSaveJsonCallback = undefined;
            resolve(status === 'saved' ? 'saved' : status === 'error' ? 'error' : 'cancelled');
          };
          try {
            nativeSave.saveJson?.(fileName, json);
          } catch {
            clearTimeout(timer);
            w.__voidcatSaveJsonCallback = undefined;
            resolve('error');
          }
        });
        if (result === 'saved') {
          recordBackupExported();
          setExportStatus({ ok: true, msg: translate(lang, 'settings.exportSaved') });
        } else if (result === 'error') {
          setExportStatus({ ok: false, msg: translate(lang, 'settings.exportFailed') });
        }
        return;
      }
    }

    // 2. Native Share sheet (explicit Share button, or iOS Files app / older Android fallback)
    if (Capacitor.isNativePlatform()) {
      try {
        await Filesystem.writeFile({
          path: fileName,
          data: json,
          directory: Directory.Cache,
          encoding: Encoding.UTF8,
        });
        const { uri } = await Filesystem.getUri({
          path: fileName,
          directory: Directory.Cache,
        });
        await Share.share({
          title: 'VoidCat Backup',
          url: uri,
        });
        recordBackupExported();
        return;
      } catch {
        setExportStatus({ ok: false, msg: translate(lang, 'settings.exportFailed') });
        return;
      }
    }

    // 3. Web / Desktop browser download
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    recordBackupExported();
    setExportStatus({ ok: true, msg: translate(lang, 'settings.exportSaved') });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!validateBackupPayload(parsed)) {
        setImportStatus(translate(lang, 'settings.importInvalid'));
        e.target.value = '';
        return;
      }
      resetRuntimeBeforeImport();
      const res = await importFullBackup(parsed);
      if (res.ok) {
        await hydrate();
        setImportStatus(translate(lang, 'settings.importSuccess'));
      } else {
        await hydrate();
        setImportStatus(res.error ?? translate(lang, 'settings.importInvalid'));
      }
    } catch {
      setImportStatus(translate(lang, 'settings.importInvalid'));
    }
    e.target.value = '';
  };

  const handleSetPasscode = async () => {
    const clean = passInput.trim();
    const confirm = passConfirmInput.trim();
    setPassError(null);
    setPassSavedFeedback(false);
    if (clean.length < 4) {
      setPassError(translate(lang, 'settings.passMinLen'));
      return;
    }
    if (clean !== confirm) {
      setPassError(translate(lang, 'settings.passMismatch'));
      return;
    }
    const hashed = await hashPasscode(clean);
    await updateSettings({ privacyLockEnabled: true, passcodeHash: hashed });
    setPassInput('');
    setPassConfirmInput('');
    setPassSavedFeedback(true);
    setTimeout(() => setPassSavedFeedback(false), 2600);
  };

  const handleSetupBiometrics = async () => {
    setBiometricStatus(null);
    const avail = bioAvail ?? (await checkBiometricAvailability());
    setBioAvail(avail);
    if (!avail.available || avail.backend === 'none') {
      setBiometricStatus(translate(lang, 'lock.biometricUnavailable'));
      return;
    }
    if (avail.backend === 'native') {
      const ok = await verifyNativeBiometric(
        'VoidCat',
        translate(lang, 'lock.biometric'),
        translate(lang, 'hud.cancel')
      );
      if (ok) {
        await updateSettings({ nativeBiometricEnabled: true });
        setBiometricStatus(translate(lang, 'settings.biometricReady'));
      } else {
        setBiometricStatus(translate(lang, 'lock.biometricFailed'));
      }
      return;
    }
    const credId = await enrollWebAuthnPasskey();
    if (credId) {
      await updateSettings({ webAuthnCredentialId: credId });
      setBiometricStatus(translate(lang, 'settings.biometricReady'));
    } else {
      setBiometricStatus(translate(lang, 'lock.biometricFailed'));
    }
  };

  const applyNotifPermFeedback = (perm: VoidNotificationPermissionState) => {
    setNotifPermState(perm);
    if (perm === 'denied') {
      setNotifStatus(translate(lang, 'settings.notifDenied'));
    } else if (perm === 'unsupported') {
      setNotifStatus(translate(lang, 'settings.notifUnsupported'));
    } else if (perm === 'iframe_blocked') {
      setNotifStatus(translate(lang, 'settings.notifIframeBlocked'));
    } else {
      setNotifStatus(translate(lang, 'settings.notifWebNote'));
    }
  };

  const handleNotificationToggle = async (
    field: 'silentStandbyPingEnabled' | 'breakEndNudgeEnabled',
    enabled: boolean
  ) => {
    setNotifStatus(null);
    setNotifPermState(null);
    // CRITICAL: Request OS/browser notification permission FIRST while transient user activation is live!
    const permPromise = enabled ? requestNotificationPermissionSafe() : null;
    await updateSettings({ [field]: enabled });
    if (permPromise) {
      const perm = await permPromise;
      applyNotifPermFeedback(perm);
    }
  };

  const handleRetryNotificationPermission = async () => {
    const perm = await requestNotificationPermissionSafe();
    applyNotifPermFeedback(perm);
  };

  useEffect(() => {
    if (!open || (tab !== 'timer' && tab !== 'reminders')) return;
    let alive = true;
    setScheduledRemindersCount(getScheduledRemindersCount());
    void getEffectiveNotificationPermission().then((p) => {
      if (alive) setNotifPermState(p);
    });
    return () => {
      alive = false;
    };
  }, [open, tab, settings.silentStandbyPingEnabled, settings.breakEndNudgeEnabled, reminders.length]);

  const handleAddManualReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = remTextDraft.trim();
    if (!clean) return;
    // Preserve synchronous user gesture on Web when asking for notification permission!
    if (!isTauriDesktop() && !isCapacitorNative() && getCurrentNotificationPermission() === 'default') {
      void requestNotificationPermissionSafe().then(applyNotifPermFeedback);
    }
    if (!Number.isFinite(remTriggerMs) || remTriggerMs <= Date.now()) return;
    const saved = await addReminder({ text: clean, triggerAtMs: remTriggerMs });
    if (saved) {
      setRemTextDraft('');
      setScheduledRemindersCount(getScheduledRemindersCount());
    }
  };

  const handleSendTestNotification = async () => {
    setNotifErrorDetail(null);
    // CRITICAL: Preserve synchronous user activation on Web!
    // Never `await` an async permission check before calling Notification.requestPermission().
    let perm: VoidNotificationPermissionState;
    if (!isTauriDesktop() && !isCapacitorNative()) {
      const syncPerm = getCurrentNotificationPermission();
      perm =
        syncPerm === 'default'
          ? await requestNotificationPermissionSafe()
          : syncPerm;
    } else {
      const current = await getEffectiveNotificationPermission();
      perm = current === 'granted' ? 'granted' : await requestNotificationPermissionSafe();
    }
    applyNotifPermFeedback(perm);
    const result = await sendTestNotificationDetailed(
      'VoidCat',
      translate(lang, 'notifications.standbyPing')
    );
    setScheduledRemindersCount(getScheduledRemindersCount());
    if (result.delivered) {
      setNotifStatus(translate(lang, 'settings.notifTestSent'));
      setNotifErrorDetail(null);
    } else if (perm === 'denied') {
      setNotifStatus(translate(lang, 'settings.notifDenied'));
      setNotifErrorDetail(result.error ?? null);
    } else if (perm === 'unsupported') {
      setNotifStatus(translate(lang, 'settings.notifUnsupported'));
      setNotifErrorDetail(result.error ?? null);
    } else if (perm === 'iframe_blocked') {
      setNotifStatus(translate(lang, 'settings.notifIframeBlocked'));
      setNotifErrorDetail(result.error ?? null);
    } else {
      setNotifStatus(translate(lang, 'settings.notifWebNote'));
      setNotifErrorDetail(result.error ?? null);
    }
  };

  const copyText = async (label: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedAddr(label);
      setTimeout(() => setCopiedAddr(null), 1600);
    } catch {
      // ignore
    }
  };

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'ai', label: translate(lang, 'settings.tab.ai') },
    { id: 'timer', label: translate(lang, 'settings.tab.timer') },
    { id: 'reminders', label: translate(lang, 'settings.tab.reminders') },
    { id: 'memory', label: translate(lang, 'settings.tab.data') },
    { id: 'appearance', label: translate(lang, 'settings.tab.appearance') },
  ];

  const visibleBaseUrl =
    settings.baseUrl === '/api/ai/dispatch'
      ? settings.aiAdapter === 'gemini_rest'
        ? GEMINI_OFFICIAL_BASE_URL
        : ''
      : settings.aiAdapter === 'gemini_rest' && !settings.baseUrl.trim()
        ? GEMINI_OFFICIAL_BASE_URL
        : settings.baseUrl;
  const visibleModelId = settings.customModelId;
  const savedCoreMemory = (memory.coreMemoryText ?? '').trim();

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="settings-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-modal-title"
          data-testid="settings-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="vc-modal-viewport fixed inset-x-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[4px] p-2 sm:p-6"
          onClick={() => setOpen(false)}
        >
          <motion.div
            ref={modalSheetRef}
            key="settings-sheet"
            initial={{ opacity: 0, y: 18, scale: 0.975 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.98 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-2xl h-[min(86dvh,680px)] max-h-full flex flex-col rounded-2xl border border-[var(--vc-border-strong)] bg-[var(--vc-surface)] text-[var(--vc-text)] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 [@media(max-height:500px)]:py-2 border-b border-[var(--vc-border)] shrink-0">
          <h2 id="settings-modal-title" className="text-base font-semibold">
            {translate(lang, 'settings.title')}
          </h2>
          <button
            type="button"
            data-testid="settings-close-btn"
            onClick={() => setOpen(false)}
            aria-label={translate(lang, 'hud.close')}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[var(--vc-text-muted)] hover:text-[var(--vc-text)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Clean 5-Tab Bar (zero truncation on narrow phones) */}
        <div
          role="tablist"
          className="flex flex-wrap justify-center sm:grid sm:grid-cols-5 gap-1.5 px-3 sm:px-4 py-2.5 [@media(max-height:500px)]:py-1.5 border-b border-[var(--vc-border)] shrink-0"
        >
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              data-testid={`settings-tab-${item.id}`}
              onClick={() => setTab(item.id)}
              className={`min-h-[40px] sm:min-h-[44px] [@media(max-height:500px)]:min-h-[38px] px-2.5 rounded-lg text-xs text-center whitespace-nowrap sm:truncate transition-all duration-150 ${
                tab === item.id
                  ? 'bg-[var(--vc-amber)]/14 text-[var(--vc-text)] font-medium border border-[var(--vc-amber)]'
                  : 'text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] hover:bg-[var(--vc-bg)]/50 border border-transparent'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 text-sm min-w-0">
          <div key={tab} className="vc-tab-enter space-y-6">
          {/* TAB 1: AI Provider & Connection (BYOK + Auto-Demo below keys) */}
          {tab === 'ai' && (
            <section className="space-y-4">
              {/* Concise 4-Mode Provider Dropdown */}
              <div className="relative">
                <span className="block text-xs text-[var(--vc-text-muted)] mb-1.5">
                  {translate(lang, 'settings.adapter')}
                </span>
                <button
                  type="button"
                  data-testid="provider-dropdown-trigger"
                  aria-haspopup="listbox"
                  aria-expanded={providerMenuOpen}
                  onClick={() => setProviderMenuOpen((v) => !v)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] text-sm text-[var(--vc-text)] flex items-center justify-between gap-2 hover:border-[var(--vc-border-strong)]"
                >
                  <span className="truncate">{translate(lang, activeProviderMode.labelKey)}</span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 text-[var(--vc-text-muted)] transition-transform ${
                      providerMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {providerMenuOpen && (
                  <div
                    role="listbox"
                    data-testid="provider-dropdown-menu"
                    className="vc-menu-enter mt-1.5 w-full rounded-xl border border-[var(--vc-border-strong)] bg-[var(--vc-bg)] p-1 space-y-1 z-20"
                  >
                    {PROVIDER_MODES.map((mode) => {
                      const selected = settings.aiAdapter === mode.adapter;
                      return (
                        <button
                          key={mode.adapter}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          data-testid={`provider-option-${mode.adapter}`}
                          onClick={() => handleSelectProvider(mode.adapter)}
                          className={`w-full min-h-[40px] px-3 rounded-lg text-start text-xs flex items-center justify-between gap-2 transition-colors ${
                            selected
                              ? 'bg-[var(--vc-amber)]/12 text-[var(--vc-text)] font-medium'
                              : 'text-[var(--vc-text-muted)] hover:bg-[var(--vc-surface)] hover:text-[var(--vc-text)]'
                          }`}
                        >
                          <span>{translate(lang, mode.labelKey)}</span>
                          {selected && <Check className="w-3.5 h-3.5 text-[var(--vc-amber)]" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Compact Inline Gemini Model Pills */}
              {settings.aiAdapter === 'gemini_rest' && (
                <div className="space-y-1.5">
                  <span className="block text-xs text-[var(--vc-text-muted)]">
                    {translate(lang, 'settings.geminiModelsLabel')}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {GEMINI_MODEL_CHIPS.map((modelId) => {
                      const active = visibleModelId === modelId;
                      return (
                        <button
                          key={modelId}
                          type="button"
                          data-testid={`gemini-model-card-${modelId}`}
                          onClick={() => {
                            cancelActivePing();
                            setPingResult(null);
                            void updateSettings({ customModelId: modelId });
                          }}
                          className={`min-h-[34px] rounded-lg border px-2.5 py-1 inline-flex items-center gap-1.5 transition-colors ${
                            active
                              ? 'border-[var(--vc-amber)] bg-[var(--vc-amber)]/12 text-[var(--vc-text)] font-medium'
                              : 'border-[var(--vc-border)] bg-[var(--vc-bg)] text-[var(--vc-text-muted)] hover:border-[var(--vc-border-strong)] hover:text-[var(--vc-text)]'
                          }`}
                        >
                          <span dir="ltr" className="font-timer text-xs">
                            {modelId}
                          </span>
                          {active && <Check className="w-3 h-3 text-[var(--vc-amber)] shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Base URL */}
              <div>
                <label htmlFor="vc-ai-baseurl" className="block text-xs text-[var(--vc-text-muted)] mb-1.5">
                  {translate(lang, 'settings.baseUrl')}
                </label>
                <input
                  id="vc-ai-baseurl"
                  type="url"
                  dir="ltr"
                  data-testid="settings-baseurl-input"
                  value={visibleBaseUrl}
                  onChange={(e) => {
                    if (pinging) cancelActivePing();
                    setPingResult(null);
                    void updateSettings({ baseUrl: e.target.value });
                  }}
                  placeholder={
                    settings.aiAdapter === 'gemini_rest'
                      ? GEMINI_OFFICIAL_BASE_URL
                      : settings.aiAdapter === 'openai_compatible'
                        ? 'https://api.openai.com/v1'
                        : settings.aiAdapter === 'anthropic_messages'
                          ? 'https://api.anthropic.com/v1'
                          : settings.aiAdapter === 'local_llm'
                            ? 'http://localhost:11434/v1'
                            : 'https://endpoint.example.com/v1'
                  }
                  className={`w-full min-h-[44px] px-3 rounded-xl border bg-[var(--vc-bg)] font-timer text-xs text-[var(--vc-text)] placeholder:text-[var(--vc-text-faint)] focus:outline-none focus:border-[var(--vc-amber)] transition-shadow ${
                    highlightedTarget === 'baseUrl'
                      ? 'border-[var(--vc-amber)] ring-2 ring-[var(--vc-amber)]/40'
                      : 'border-[var(--vc-border)]'
                  }`}
                />
              </div>

              {/* API Key */}
              <div>
                <label htmlFor="vc-ai-apikey" className="block text-xs text-[var(--vc-text-muted)] mb-1.5">
                  {translate(lang, 'settings.apiKey')}
                </label>
                <div
                  className={`flex items-center rounded-xl border bg-[var(--vc-bg)] focus-within:border-[var(--vc-amber)] transition-all ${
                    highlightedTarget === 'apiKey'
                      ? 'border-[var(--vc-amber)] ring-2 ring-[var(--vc-amber)]/40'
                      : 'border-[var(--vc-border)]'
                  }`}
                >
                  <input
                    id="vc-ai-apikey"
                    type={showApiKey ? 'text' : 'password'}
                    dir="ltr"
                    value={settings.apiKey}
                    onChange={(e) => {
                      if (pinging) cancelActivePing();
                      setPingResult(null);
                      const nextKey = e.target.value;
                      void updateSettings({
                        apiKey: nextKey,
                        ...(nextKey.trim() ? { useDemoMode: false } : {}),
                      });
                    }}
                    placeholder={
                      settings.aiAdapter === 'gemini_rest'
                        ? 'AIza...'
                        : settings.aiAdapter === 'anthropic_messages'
                          ? 'sk-ant-...'
                          : 'sk-...'
                    }
                    className="flex-1 min-w-0 min-h-[44px] px-3 bg-transparent font-timer text-xs text-[var(--vc-text)] placeholder:text-[var(--vc-text-faint)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey((v) => !v)}
                    aria-label={translate(lang, showApiKey ? 'settings.hideApiKey' : 'settings.showApiKey')}
                    className="shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center text-[var(--vc-text-faint)] hover:text-[var(--vc-text)]"
                  >
                    {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <a
                  href={`${VOIDCAT_GITHUB_URL}/blob/main/${
                    lang.toLowerCase().startsWith('fa') ? 'GUIDE.fa.md' : 'GUIDE.md'
                  }#free-api-key`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    const url = `${VOIDCAT_GITHUB_URL}/blob/main/${
                      lang.toLowerCase().startsWith('fa') ? 'GUIDE.fa.md' : 'GUIDE.md'
                    }#free-api-key`;
                    if (openExternalUrlIfNative(url)) e.preventDefault();
                  }}
                  data-testid="settings-free-apikey-link"
                  className="inline-flex items-center gap-1 mt-1.5 text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-amber)] transition-colors underline underline-offset-4 decoration-[var(--vc-border)] hover:decoration-[var(--vc-amber)]"
                >
                  <span>{translate(lang, 'settings.freeApiKeyHelp')}</span>
                </a>
              </div>

              {/* Model ID */}
              <div>
                <label htmlFor="vc-ai-model" className="block text-xs text-[var(--vc-text-muted)] mb-1.5">
                  {translate(lang, 'settings.modelId')}
                </label>
                <input
                  id="vc-ai-model"
                  type="text"
                  dir="ltr"
                  data-testid="settings-model-input"
                  value={visibleModelId}
                  onChange={(e) => {
                    if (pinging) cancelActivePing();
                    setPingResult(null);
                    void updateSettings({ customModelId: e.target.value });
                  }}
                  placeholder={activeProviderMode.defaultModel || (settings.aiAdapter === 'gemini_rest' ? 'gemini-flash-latest' : 'model-id')}
                  className={`w-full min-h-[44px] px-3 rounded-xl border bg-[var(--vc-bg)] font-timer text-xs text-[var(--vc-text)] placeholder:text-[var(--vc-text-faint)] focus:outline-none focus:border-[var(--vc-amber)] transition-shadow ${
                    highlightedTarget === 'model'
                      ? 'border-[var(--vc-amber)] ring-2 ring-[var(--vc-amber)]/40'
                      : 'border-[var(--vc-border)]'
                  }`}
                />
              </div>

              {/* Ping + Reset */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    data-testid="settings-ping-btn"
                    aria-busy={pinging}
                    onClick={() => void handlePing()}
                    className="vc-btn min-h-[44px] px-5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <span>
                      {pinging
                        ? pingElapsedSec > 0
                          ? `... ${pingElapsedSec}s`
                          : '...'
                        : translate(lang, 'settings.ping')}
                    </span>
                  </button>
                  {pinging && (
                    <button
                      type="button"
                      data-testid="settings-ping-cancel-btn"
                      onClick={cancelActivePing}
                      className="min-h-[44px] px-3.5 rounded-xl border border-[var(--vc-border)] text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] inline-flex items-center gap-1.5"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>{translate(lang, 'hud.cancel')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      cancelActivePing();
                      setPingResult(null);
                      void updateSettings({
                        aiAdapter: 'custom_http',
                        baseUrl: '',
                        apiKey: '',
                        customModelId: '',
                        useDemoMode: false,
                      });
                    }}
                    className="min-h-[44px] px-3.5 rounded-xl border border-[var(--vc-border)] text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{translate(lang, 'settings.resetDefault')}</span>
                  </button>
                  {pingResult && pingResult.ok && (
                    <span
                      data-testid="settings-ping-result"
                      className="text-xs break-words [overflow-wrap:anywhere] text-[var(--vc-done)]"
                    >
                      {`${translate(lang, 'settings.pingOk')} (${pingResult.detail})`}
                    </span>
                  )}
                </div>

                {pingResult && !pingResult.ok && (() => {
                  const errKind = pingResult.errorKind ?? classifyAiHttpError(undefined, pingResult.detail);
                  const target = resolveErrorSettingsTarget(errKind);
                  return (
                    <div
                      data-testid="settings-ping-result"
                      role="alert"
                      className="rounded-xl border border-[var(--vc-redline)]/45 bg-[var(--vc-bg)] px-3.5 py-2.5 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 min-w-0"
                    >
                      <p className="w-full sm:w-auto sm:flex-1 min-w-0 text-[var(--vc-redline)] break-words leading-5">
                        {errKind === 'model' && !visibleModelId.trim()
                          ? `${translate(lang, 'settings.pingFail')} ${translate(lang, 'settings.modelRequired')}`
                          : errKind === 'model'
                            ? `${translate(lang, 'settings.pingFail')} ${translate(lang, 'errors.modelNotFound')}`
                            : errKind === 'demo_quota_exceeded'
                              ? (() => {
                                  const t = formatDemoResetLocalTime(
                                    demoStatus?.resetsAtUtc ?? getLastDemoQuotaResetIso(),
                                    lang
                                  );
                                  const key =
                                    getLastDemoQuotaScope() === 'global'
                                      ? 'errors.demoQuotaGlobal'
                                      : 'errors.demoQuotaExceeded';
                                  const base = translate(lang, key);
                                  return t
                                    ? `${base} ${translate(lang, 'errors.demoResetTime', { time: t })}`
                                    : base;
                                })()
                              : `${translate(lang, 'settings.pingFail')} ${pingResult.detail}`}
                      </p>
                      <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                        <button
                          type="button"
                          data-testid="settings-ping-fix-btn"
                          onClick={() => focusSettingsField(target.focusTarget)}
                          className="min-h-[36px] rounded-lg bg-[var(--vc-amber)] text-[var(--vc-on-amber)] px-3 py-1.5 text-xs font-medium hover:opacity-90"
                        >
                          {translate(lang, target.labelKey)}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePing()}
                          className="vc-btn min-h-[36px] rounded-lg px-3 py-1.5 text-xs"
                        >
                          {translate(lang, 'errors.retry')}
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Compact Automatic Demo Status Card (placed below API key fields; shows remaining / limit + reset time) */}
              {shouldUseDemoMode(settings) && (
                <div
                  data-testid="settings-auto-demo-card"
                  className="rounded-xl border border-[var(--vc-amber)]/35 bg-[var(--vc-bg)] px-3.5 py-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[var(--vc-text)]">
                      {translate(lang, 'settings.demoTitle')}
                    </span>
                    <span dir="ltr" className="font-timer text-[var(--vc-amber)]">
                      {demoStatus
                        ? `${demoStatus.userRemaining} / ${demoStatus.userLimit}`
                        : isNativeOrEmbeddedClient()
                          ? 'Cloud'
                          : '—'}
                    </span>
                  </div>
                  {demoStatus && demoStatus.userLimit > 0 && (
                    <div className="h-1.5 w-full rounded-full bg-[var(--vc-surface-elevated)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--vc-amber)] transition-all duration-300"
                        style={{
                          width: `${Math.min(100, Math.round((demoStatus.userRemaining / demoStatus.userLimit) * 100))}%`,
                        }}
                      />
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--vc-text-faint)]">
                    <p data-testid="settings-demo-quality-note" className="leading-5">
                      {translate(lang, 'settings.demoQualityNote')}
                    </p>
                    {(() => {
                      const resetTime = formatDemoResetLocalTime(
                        demoStatus?.resetsAtUtc ?? getLastDemoQuotaResetIso(),
                        lang
                      );
                      return resetTime ? (
                        <span data-testid="settings-demo-reset-time" className="font-timer text-[var(--vc-text-muted)] shrink-0">
                          {translate(lang, 'errors.demoResetTime', { time: resetTime })}
                        </span>
                      ) : null;
                    })()}
                  </div>
                </div>
              )}

              {/* Explicit Offline <-> Online Mode Switch */}
              <div className="pt-3 border-t border-[var(--vc-border)] space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 text-xs font-medium text-[var(--vc-text)]">
                      {isOfflineDumbMode ? (
                        <WifiOff className="w-4 h-4 text-[var(--vc-amber)] shrink-0" />
                      ) : (
                        <Wifi className="w-4 h-4 text-[var(--vc-done)] shrink-0" />
                      )}
                      <span>{translate(lang, 'settings.offlineModeTitle')}</span>
                    </div>
                    <p className="text-xs text-[var(--vc-text-muted)] leading-5">
                      {translate(
                        lang,
                        isOfflineDumbMode
                          ? 'settings.offlineModeDescOffline'
                          : 'settings.offlineModeDescOnline'
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {togglingConnection && (
                      <button
                        type="button"
                        data-testid="settings-offline-cancel-btn"
                        onClick={() => {
                          toggleReqIdRef.current += 1;
                          togglingConnectionRef.current = false;
                          cancelActiveAiRequests();
                          setTogglingConnection(false);
                          setModeFeedback(null);
                        }}
                        className="min-h-[42px] px-3 rounded-xl border border-[var(--vc-border)] text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] inline-flex items-center gap-1"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>{translate(lang, 'hud.cancel')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="settings-offline-toggle-btn"
                      aria-busy={togglingConnection}
                      disabled={togglingConnection}
                      onClick={async () => {
                        setModeFeedback(null);
                        cancelActivePing();
                        setPingResult(null);
                        if (isOfflineDumbMode) {
                          // Switch back to Online INSTANTLY without blocking on pingAIProvider
                          // (so Demo users without an API key are never trapped offline!).
                          toggleReqIdRef.current += 1;
                          togglingConnectionRef.current = false;
                          setTogglingConnection(false);
                          switchToOnlineMode();
                          setOpen(false);
                        } else {
                          toggleReqIdRef.current += 1;
                          togglingConnectionRef.current = false;
                          setTogglingConnection(false);
                          if (useVoidCatStore.getState().isAiBusy) {
                            cancelActiveAiRequests();
                          }
                          switchToOfflineMode();
                          setOpen(false);
                        }
                      }}
                      className="vc-btn min-h-[42px] px-4 rounded-xl text-xs font-medium shrink-0 inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      {togglingConnection ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--vc-amber)]" />
                          <span>{translate(lang, 'hud.aiConnecting')}</span>
                        </>
                      ) : isOfflineDumbMode ? (
                        <>
                          <Wifi className="w-3.5 h-3.5" />
                          <span>{translate(lang, 'settings.switchToOnlineBtn')}</span>
                        </>
                      ) : (
                        <>
                          <WifiOff className="w-3.5 h-3.5" />
                          <span>{translate(lang, 'settings.switchToOfflineBtn')}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
                {modeFeedback && (
                  <p
                    data-testid="settings-offline-feedback"
                    role="status"
                    className={`text-xs leading-5 break-words ${
                      modeFeedback.ok ? 'text-[var(--vc-done)]' : 'text-[var(--vc-redline)]'
                    }`}
                  >
                    {modeFeedback.msg}
                  </p>
                )}
              </div>
            </section>
          )}

          {/* TAB 2: Timer, Focus Behavior & Reminders */}
          {tab === 'timer' && (
            <>
              <section className="space-y-4">
                <div>
                  <span className="block text-xs text-[var(--vc-text-muted)] mb-2">
                    {translate(lang, 'settings.timerModeLabel')}
                  </span>
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {(['ascending', 'pomodoro'] as TimerMode[]).map((mode) => {
                      const active = (settings.timerMode ?? 'ascending') === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          data-testid={`timer-mode-${mode}`}
                          onClick={() => void updateSettings({ timerMode: mode })}
                          className={`rounded-xl border p-3.5 text-start transition-colors ${
                            active
                              ? 'border-[var(--vc-amber)] bg-[var(--vc-amber)]/12'
                              : 'border-[var(--vc-border)] bg-[var(--vc-bg)] hover:border-[var(--vc-border-strong)]'
                          }`}
                        >
                          <div className="text-xs font-medium text-[var(--vc-text)]">
                            {translate(
                              lang,
                              mode === 'ascending'
                                ? 'settings.timerModeAscending'
                                : 'settings.timerModePomodoro'
                            )}
                          </div>
                          <p className="text-xs text-[var(--vc-text-faint)] mt-1 leading-5">
                            {translate(
                              lang,
                              mode === 'ascending'
                                ? 'settings.timerModeAscendingDesc'
                                : 'settings.timerModePomodoroDesc'
                            )}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {settings.timerMode === 'pomodoro' && (
                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] p-3.5 text-xs">
                    <div className="space-y-1.5">
                      <span className="block text-xs text-[var(--vc-text-faint)]">
                        {translate(lang, 'settings.pomoWork')}
                      </span>
                      <NumericStepper
                        value={settings.pomodoroConfig?.workMinutes ?? 25}
                        onChange={(v) => updatePomodoroField('workMinutes', v)}
                        min={5}
                        max={120}
                        maxDigits={3}
                        unit={translate(lang, 'restPrompt.minutesLabel')}
                        ariaLabel={translate(lang, 'settings.pomoWork')}
                        testId="pomo-work-stepper"
                        compact
                        className="w-full justify-between"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <span className="block text-xs text-[var(--vc-text-faint)]">
                        {translate(lang, 'settings.pomoShortBreak')}
                      </span>
                      <NumericStepper
                        value={settings.pomodoroConfig?.shortBreakMinutes ?? 5}
                        onChange={(v) => updatePomodoroField('shortBreakMinutes', v)}
                        min={1}
                        max={30}
                        maxDigits={2}
                        unit={translate(lang, 'restPrompt.minutesLabel')}
                        ariaLabel={translate(lang, 'settings.pomoShortBreak')}
                        testId="pomo-short-stepper"
                        compact
                        className="w-full justify-between"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <span className="block text-xs text-[var(--vc-text-faint)]">
                        {translate(lang, 'settings.pomoLongBreak')}
                      </span>
                      <NumericStepper
                        value={settings.pomodoroConfig?.longBreakMinutes ?? 15}
                        onChange={(v) => updatePomodoroField('longBreakMinutes', v)}
                        min={5}
                        max={60}
                        maxDigits={2}
                        unit={translate(lang, 'restPrompt.minutesLabel')}
                        ariaLabel={translate(lang, 'settings.pomoLongBreak')}
                        testId="pomo-long-stepper"
                        compact
                        className="w-full justify-between"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <span className="block text-xs text-[var(--vc-text-faint)]">
                        {translate(lang, 'settings.pomoCycles')}
                      </span>
                      <NumericStepper
                        value={settings.pomodoroConfig?.cyclesBeforeLongBreak ?? 4}
                        onChange={(v) => updatePomodoroField('cyclesBeforeLongBreak', v)}
                        min={2}
                        max={8}
                        maxDigits={1}
                        unit={translate(lang, 'settings.pomoCyclesUnit')}
                        ariaLabel={translate(lang, 'settings.pomoCycles')}
                        testId="pomo-cycles-stepper"
                        compact
                        className="w-full justify-between"
                      />
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-[var(--vc-border)] space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <span className="block font-medium text-[var(--vc-text)]">
                        {translate(lang, 'settings.dayCutoffLabel')}
                      </span>
                      <p className="text-xs text-[var(--vc-text-faint)] leading-5">
                        {translate(lang, 'settings.dayCutoffDesc')}
                      </p>
                    </div>
                    <button
                      type="button"
                      data-testid="day-cutoff-trigger"
                      aria-expanded={cutoffPickerOpen}
                      onClick={() => setCutoffPickerOpen((v) => !v)}
                      className="shrink-0 min-h-[40px] px-3.5 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] text-xs text-[var(--vc-text)] inline-flex items-center gap-2 hover:border-[var(--vc-amber)] transition-colors"
                    >
                      <span className="font-timer">
                        {typeof settings.dayCutoffHour === 'number' && Number.isFinite(settings.dayCutoffHour)
                          ? `${String(settings.dayCutoffHour).padStart(2, '0')}:00`
                          : translate(lang, 'settings.dayCutoffAuto')}
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-[var(--vc-text-faint)] transition-transform ${
                          cutoffPickerOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>

                  {cutoffPickerOpen && (
                    <div
                      data-testid="day-cutoff-grid"
                      className="rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] p-3 space-y-2.5"
                    >
                      <button
                        type="button"
                        data-testid="day-cutoff-auto-btn"
                        onClick={() => {
                          void updateSettings({ dayCutoffHour: null });
                          setCutoffPickerOpen(false);
                        }}
                        className={`w-full min-h-[38px] px-3 rounded-lg border text-xs flex items-center justify-between transition-colors ${
                          settings.dayCutoffHour === null || settings.dayCutoffHour === undefined
                            ? 'border-[var(--vc-amber)] bg-[var(--vc-amber)]/14 text-[var(--vc-text)] font-medium'
                            : 'border-[var(--vc-border)] text-[var(--vc-text-muted)] hover:border-[var(--vc-border-strong)] hover:text-[var(--vc-text)]'
                        }`}
                      >
                        <span>{translate(lang, 'settings.dayCutoffAuto')}</span>
                        {(settings.dayCutoffHour === null || settings.dayCutoffHour === undefined) && (
                          <Check className="w-3.5 h-3.5 text-[var(--vc-amber)]" />
                        )}
                      </button>

                      <div dir="ltr" className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
                        {Array.from({ length: 24 }, (_, hr) => {
                          const active = settings.dayCutoffHour === hr;
                          return (
                            <button
                              key={hr}
                              type="button"
                              data-testid={`day-cutoff-hour-${hr}`}
                              aria-label={`${String(hr).padStart(2, '0')}:00`}
                              onClick={() => {
                                void updateSettings({ dayCutoffHour: hr });
                                setCutoffPickerOpen(false);
                              }}
                              className={`min-h-[36px] rounded-lg border font-timer text-xs transition-colors ${
                                active
                                  ? 'border-[var(--vc-amber)] bg-[var(--vc-amber)]/16 text-[var(--vc-text)] font-semibold'
                                  : 'border-[var(--vc-border)]/80 bg-[var(--vc-surface)] text-[var(--vc-text-muted)] hover:border-[var(--vc-border-strong)] hover:text-[var(--vc-text)]'
                              }`}
                            >
                              {String(hr).padStart(2, '0')}:00
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </section>

              {/* Focus Behavior & Quiet Reminders */}
              <section
                id="vc-notif-section"
                className={`space-y-4 pt-4 border-t border-[var(--vc-border)] text-xs transition-shadow ${
                  highlightedTarget === 'notifications'
                    ? 'rounded-xl ring-2 ring-[var(--vc-amber)]/45 p-3 bg-[var(--vc-bg)]/40'
                    : ''
                }`}
              >
                <label className="flex items-start justify-between gap-3 py-1 cursor-pointer">
                  <div className="space-y-0.5">
                    <span className="block text-[var(--vc-text)] font-medium">
                      {translate(lang, 'settings.stealthMode')}
                    </span>
                    <span className="block text-xs text-[var(--vc-text-faint)] leading-5">
                      {translate(lang, 'settings.stealthModeDesc')}
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    data-testid="settings-stealth-toggle"
                    className="vc-check mt-0.5"
                    checked={settings.stealthModeEnabled}
                    onChange={(e) => void updateSettings({ stealthModeEnabled: e.target.checked })}
                  />
                </label>

                <div className="space-y-2.5 pt-2 border-t border-[var(--vc-border)]/60">
                  <label className="flex items-start justify-between gap-3 py-1 cursor-pointer">
                    <div className="space-y-0.5">
                      <span className="block text-[var(--vc-text)] font-medium">
                        {translate(lang, 'settings.standbyPing')}
                      </span>
                      <span className="block text-xs text-[var(--vc-text-faint)] leading-5">
                        {translate(lang, 'settings.standbyPingDesc')}
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      data-testid="settings-standby-toggle"
                      className="vc-check mt-0.5"
                      checked={settings.silentStandbyPingEnabled}
                      onChange={(e) =>
                        void handleNotificationToggle('silentStandbyPingEnabled', e.target.checked)
                      }
                    />
                  </label>

                  {settings.silentStandbyPingEnabled && (
                    <div className="flex flex-wrap items-center gap-2.5 ps-1">
                      <label htmlFor="vc-standby-hours" className="text-xs text-[var(--vc-text-muted)]">
                        {translate(lang, 'settings.standbyDelayLabel')}
                      </label>
                      <NumericStepper
                        id="vc-standby-hours"
                        testId="standby-hours-input"
                        value={settings.standbyPingHours ?? 12}
                        onChange={(v) => {
                          const curMin = settings.standbyPingMinutes ?? 0;
                          void updateSettings({
                            standbyPingHours: v,
                            ...(v === 0 && curMin === 0 ? { standbyPingMinutes: 15 } : {}),
                          });
                        }}
                        min={0}
                        max={72}
                        maxDigits={2}
                        unit={translate(lang, 'catPopup.deferHoursUnit')}
                        ariaLabel={translate(lang, 'settings.standbyDelayLabel')}
                        compact
                      />
                      <NumericStepper
                        id="vc-standby-minutes"
                        testId="standby-minutes-input"
                        value={settings.standbyPingMinutes ?? 0}
                        onChange={(v) => {
                          const curHr = settings.standbyPingHours ?? 12;
                          void updateSettings({
                            standbyPingMinutes: curHr === 0 && v === 0 ? 1 : v,
                          });
                        }}
                        min={0}
                        max={59}
                        maxDigits={2}
                        unit={translate(lang, 'settings.standbyMinUnit')}
                        ariaLabel={translate(lang, 'settings.standbyMinUnit')}
                        compact
                      />
                    </div>
                  )}
                </div>

                <label className="flex items-start justify-between gap-3 py-1 pt-2 border-t border-[var(--vc-border)]/60 cursor-pointer">
                  <div className="space-y-0.5">
                    <span className="block text-[var(--vc-text)] font-medium">
                      {translate(lang, 'settings.breakEndNudge')}
                    </span>
                    <span className="block text-xs text-[var(--vc-text-faint)] leading-5">
                      {translate(lang, 'settings.breakEndNudgeDesc')}
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    data-testid="settings-break-nudge-toggle"
                    className="vc-check mt-0.5"
                    checked={Boolean(settings.breakEndNudgeEnabled)}
                    onChange={(e) =>
                      void handleNotificationToggle('breakEndNudgeEnabled', e.target.checked)
                    }
                  />
                </label>

                <label className="flex items-start justify-between gap-3 py-1 pt-2 border-t border-[var(--vc-border)]/60 cursor-pointer">
                  <div className="space-y-0.5">
                    <span className="block text-[var(--vc-text)] font-medium">
                      {translate(lang, 'settings.soundEffects')}
                    </span>
                    <span className="block text-xs text-[var(--vc-text-faint)] leading-5">
                      {translate(lang, 'settings.soundEffectsDesc')}
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    data-testid="settings-sound-toggle"
                    className="vc-check mt-0.5"
                    checked={Boolean(settings.soundEffectsEnabled)}
                    onChange={(e) => {
                      const nextEnabled = e.target.checked;
                      void updateSettings({ soundEffectsEnabled: nextEnabled });
                      if (nextEnabled) {
                        playVoidSoundCue(true, 'preview');
                      }
                    }}
                  />
                </label>

                <TinyAsrSettingsCard highlighted={highlightedTarget === 'stt'} />

                <div
                  data-testid="settings-notif-status"
                  className="rounded-xl border border-[var(--vc-border-strong)] bg-[var(--vc-bg)] px-3.5 py-2.5 text-xs text-[var(--vc-text-muted)] leading-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 min-w-0"
                >
                  <div className="w-full sm:w-auto sm:flex-1 min-w-0 space-y-1">
                    <p className="break-words">
                      {notifStatus ||
                        ((notifPermState ?? getCurrentNotificationPermission()) === 'denied'
                          ? translate(lang, 'settings.notifDenied')
                          : (notifPermState ?? getCurrentNotificationPermission()) === 'unsupported'
                            ? translate(lang, 'settings.notifUnsupported')
                            : translate(lang, 'settings.notifWebNote'))}
                    </p>
                    {scheduledRemindersCount > 0 && (
                      <p
                        dir="ltr"
                        data-testid="settings-scheduled-reminders-count"
                        className="text-xs font-timer text-[var(--vc-text-faint)] inline-flex items-center gap-1"
                      >
                        <Bell className="w-3 h-3 shrink-0" />
                        <span>{scheduledRemindersCount}</span>
                      </p>
                    )}
                    {notifErrorDetail && (
                      <p
                        dir="ltr"
                        data-testid="settings-notif-error-detail"
                        className="text-xs font-mono text-[var(--vc-redline)] break-all"
                      >
                        {notifErrorDetail}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {notifPermState !== 'denied' &&
                      (notifPermState === 'default' ||
                        notifPermState === 'iframe_blocked' ||
                        (!notifPermState && getCurrentNotificationPermission() === 'default')) && (
                      <button
                        type="button"
                        data-testid="settings-notif-retry-btn"
                        onClick={() => void handleRetryNotificationPermission()}
                        className="vc-btn min-h-[34px] px-3 rounded-lg text-xs shrink-0"
                      >
                        {translate(lang, 'settings.notifRetryBtn')}
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="settings-notif-test-btn"
                      onClick={() => void handleSendTestNotification()}
                      className="vc-btn min-h-[34px] px-3 rounded-lg text-xs shrink-0"
                    >
                      {translate(lang, 'settings.notifTestBtn')}
                    </button>
                  </div>
                </div>
              </section>
            </>
          )}

          {/* TAB 3: Dedicated Scheduled Reminders (Completely Separate from Void Memory) */}
          {tab === 'reminders' && (
            <section className="space-y-4 text-xs" data-testid="settings-reminders-section">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-medium text-[var(--vc-text)] inline-flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[var(--vc-amber)]" />
                  <span>{translate(lang, 'reminders.title')}</span>
                </h3>
                {reminders.length > 0 && (
                  <span dir="ltr" className="font-timer text-xs text-[var(--vc-text-faint)]">
                    {reminders.length}
                  </span>
                )}
              </div>

              {/* Compact Calendar & Clock Format Toggles (Gregorian default / Jalali / Hijri + 24h / 12h AM-PM) */}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] px-3 py-2.5">
                <div className="space-y-1.5 sm:space-y-0 sm:flex sm:items-center sm:gap-1.5">
                  <span className="block text-xs text-[var(--vc-text-faint)] sm:me-1">
                    {translate(lang, 'settings.calendarSystem')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {(['gregorian', 'jalali', 'hijri'] as const).map((cal) => {
                      const active = (settings.calendarSystem ?? 'gregorian') === cal;
                      const labelKey =
                        cal === 'jalali'
                          ? 'settings.calendarJalali'
                          : cal === 'hijri'
                            ? 'settings.calendarHijri'
                            : 'settings.calendarGregorian';
                      return (
                        <button
                          key={cal}
                          type="button"
                          data-testid={`settings-calendar-${cal}`}
                          onClick={() => void updateSettings({ calendarSystem: cal })}
                          className={`min-h-[30px] px-2.5 rounded-lg text-xs border whitespace-nowrap transition-colors ${
                            active
                              ? 'border-[var(--vc-amber)] bg-[var(--vc-amber)]/14 text-[var(--vc-text)] font-medium'
                              : 'border-[var(--vc-border)] text-[var(--vc-text-muted)] hover:text-[var(--vc-text)]'
                          }`}
                        >
                          {translate(lang, labelKey)}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-[var(--vc-text-faint)] me-1">
                    {translate(lang, 'settings.clockFormat')}
                  </span>
                  {(['24h', '12h'] as const).map((fmt) => {
                    const active = (settings.clockFormat ?? '24h') === fmt;
                    return (
                      <button
                        key={fmt}
                        type="button"
                        data-testid={`settings-clock-${fmt}`}
                        onClick={() => void updateSettings({ clockFormat: fmt })}
                        className={`min-h-[30px] px-2.5 rounded-lg text-xs font-timer border whitespace-nowrap transition-colors ${
                          active
                            ? 'border-[var(--vc-amber)] bg-[var(--vc-amber)]/14 text-[var(--vc-text)] font-medium'
                            : 'border-[var(--vc-border)] text-[var(--vc-text-muted)] hover:text-[var(--vc-text)]'
                        }`}
                      >
                        {fmt === '24h' ? '24h' : 'AM/PM'}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Inline Add Reminder Card with Reusable Gregorian/Jalali/Hijri & 12h/24h Picker */}
              <form
                onSubmit={(e) => void handleAddManualReminder(e)}
                className="rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] p-3 space-y-2.5"
              >
                <input
                  type="text"
                  data-testid="reminder-text-input"
                  value={remTextDraft}
                  onChange={(e) => setRemTextDraft(e.target.value)}
                  placeholder={translate(lang, 'reminders.addPlaceholder')}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-[var(--vc-border)] bg-[var(--vc-surface)] text-xs text-[var(--vc-text)] placeholder:text-[var(--vc-text-faint)] focus:outline-none focus:border-[var(--vc-amber)]"
                />
                <ReminderDateTimePicker
                  valueMs={remTriggerMs}
                  onChangeMs={setRemTriggerMs}
                  calendarSystem={settings.calendarSystem ?? 'gregorian'}
                  clockFormat={settings.clockFormat ?? '24h'}
                  uiLanguage={lang}
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    data-testid="reminder-add-btn"
                    disabled={!remTextDraft.trim()}
                    className="vc-btn vc-btn-primary min-h-[38px] px-4 rounded-lg text-xs inline-flex items-center gap-1 disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{translate(lang, 'reminders.addBtn')}</span>
                  </button>
                </div>
              </form>

              {/* Clean Localized Reminder Cards (Honors user's Calendar & Clock Preference) */}
              {reminders.length === 0 ? (
                <p
                  data-testid="reminders-empty-state"
                  className="text-xs text-[var(--vc-text-faint)] py-4 text-center"
                >
                  {translate(lang, 'reminders.empty')}
                </p>
              ) : (
                <ul className="space-y-2" data-testid="reminders-list">
                  {reminders.map((rem) => (
                    <li
                      key={rem.id}
                      data-testid="reminder-card"
                      className="rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] px-3.5 py-2.5 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--vc-amber)]">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {formatDateWithPreferences(rem.isoDate, lang, {
                              calendarSystem: settings.calendarSystem ?? 'gregorian',
                              clockFormat: settings.clockFormat ?? '24h',
                              time24h: rem.time24h,
                            })}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--vc-text)] leading-5 break-words [overflow-wrap:anywhere]">
                          {rem.text}
                        </p>
                      </div>
                      <button
                        type="button"
                        data-testid={`reminder-delete-${rem.id}`}
                        onClick={() => void deleteReminder(rem.id)}
                        aria-label={translate(lang, 'hud.close')}
                        className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-[var(--vc-text-muted)] hover:text-[var(--vc-redline)] shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {/* Quick OS Notification Status Strip */}
              <div className="pt-3 border-t border-[var(--vc-border)]/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                <p className="text-xs text-[var(--vc-text-muted)] leading-5 min-w-0 flex-1 break-words">
                  {notifStatus ||
                    ((notifPermState ?? getCurrentNotificationPermission()) === 'denied'
                      ? translate(lang, 'settings.notifDenied')
                      : (notifPermState ?? getCurrentNotificationPermission()) === 'unsupported'
                        ? translate(lang, 'settings.notifUnsupported')
                        : translate(lang, 'settings.notifWebNote'))}
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  {notifPermState !== 'denied' &&
                    (notifPermState === 'default' ||
                      notifPermState === 'iframe_blocked' ||
                      (!notifPermState && getCurrentNotificationPermission() === 'default')) && (
                      <button
                        type="button"
                        onClick={() => void handleRetryNotificationPermission()}
                        className="vc-btn min-h-[34px] px-3 rounded-lg text-xs"
                      >
                        {translate(lang, 'settings.notifRetryBtn')}
                      </button>
                    )}
                  <button
                    type="button"
                    data-testid="settings-reminders-notif-test-btn"
                    onClick={() => void handleSendTestNotification()}
                    className="vc-btn min-h-[34px] px-3 rounded-lg text-xs"
                  >
                    {translate(lang, 'settings.notifTestBtn')}
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* TAB 4: Living Void Memory (Read-Only + Pencil Edit + 2-Step Delete) & Backup */}
          {tab === 'memory' && (
            <>
              {/* Permanent Living Core Memory ONLY (7-day buffer stays internal in backend) */}
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-medium text-[var(--vc-text)]">
                    {translate(lang, 'settings.livingMemoryTitle')}
                  </h3>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {memorySavedFeedback && (
                      <span className="text-xs text-[var(--vc-done)] flex items-center gap-1 me-1">
                        <Check className="w-3 h-3" />
                        <span>{translate(lang, 'hud.save')}</span>
                      </span>
                    )}
                    {!editingCoreMemory && (
                      <button
                        type="button"
                        data-testid="living-memory-edit-btn"
                        onClick={() => {
                          setCoreMemoryDraft(memory.coreMemoryText ?? '');
                          setMemoryDeleteConfirmOpen(false);
                          setEditingCoreMemory(true);
                        }}
                        aria-label={translate(lang, 'settings.livingMemoryEdit')}
                        title={translate(lang, 'settings.livingMemoryEdit')}
                        className="vc-btn min-h-[38px] px-3 rounded-xl text-xs flex items-center gap-1.5"
                      >
                        <Pencil className="w-3.5 h-3.5 text-[var(--vc-amber)]" />
                        <span>{translate(lang, 'settings.livingMemoryEdit')}</span>
                      </button>
                    )}
                  </div>
                </div>

                {editingCoreMemory ? (
                  <div className="space-y-2.5">
                    <textarea
                      rows={6}
                      data-testid="living-memory-textarea"
                      value={coreMemoryDraft}
                      onChange={(e) => setCoreMemoryDraft(e.target.value)}
                      placeholder={translate(lang, 'settings.livingMemoryPlaceholder')}
                      className="w-full rounded-xl border border-[var(--vc-amber)] bg-[var(--vc-bg)] p-3.5 text-xs leading-6 text-[var(--vc-text)] placeholder:text-[var(--vc-text-faint)] focus:outline-none resize-y"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="living-memory-save-btn"
                        onClick={() => void handleSaveCoreMemory()}
                        className="vc-btn vc-btn-primary min-h-[40px] px-4 rounded-xl text-xs font-medium"
                      >
                        {translate(lang, 'hud.save')}
                      </button>
                      <button
                        type="button"
                        data-testid="living-memory-cancel-btn"
                        onClick={() => {
                          setCoreMemoryDraft(memory.coreMemoryText ?? '');
                          setEditingCoreMemory(false);
                        }}
                        className="min-h-[40px] px-3.5 rounded-xl border border-[var(--vc-border)] text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)]"
                      >
                        {translate(lang, 'hud.cancel')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div
                      data-testid="living-memory-readonly"
                      className="w-full min-w-0 min-h-[108px] max-h-64 overflow-y-auto overflow-x-hidden rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] p-3.5 text-xs leading-6 text-[var(--vc-text)] break-words [overflow-wrap:anywhere]"
                    >
                      {savedCoreMemory ? (
                        <ul className="space-y-2 min-w-0">
                          {savedCoreMemory
                            .split('\n')
                            .map((raw) => raw.trim())
                            .filter(Boolean)
                            .map((rawLine, idx) => {
                              const formatted = formatMemoryLineForDisplay(rawLine, lang);
                              return (
                                <li
                                  key={idx}
                                  className="min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 leading-6"
                                >
                                  {formatted.isReminder && formatted.formattedDate && (
                                    <span className="inline-flex items-center rounded-md border border-[var(--vc-amber)]/35 bg-[var(--vc-amber)]/10 px-1.5 py-0.5 text-xs font-medium text-[var(--vc-amber)] shrink-0 max-w-full truncate">
                                      {formatted.formattedDate}
                                    </span>
                                  )}
                                  <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                                    {formatted.text}
                                  </span>
                                </li>
                              );
                            })}
                        </ul>
                      ) : (
                        <span className="text-[var(--vc-text-faint)]">
                          {translate(lang, 'settings.livingMemoryEmpty')}
                        </span>
                      )}
                    </div>

                    {savedCoreMemory && !memoryDeleteConfirmOpen && (
                      <button
                        type="button"
                        data-testid="living-memory-clear-btn"
                        onClick={() => setMemoryDeleteConfirmOpen(true)}
                        className="min-h-[38px] px-3 rounded-xl border border-[var(--vc-border)] text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-redline)] hover:border-[var(--vc-redline)]/50 inline-flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{translate(lang, 'settings.clearLivingMemory')}</span>
                      </button>
                    )}

                    {memoryDeleteConfirmOpen && (
                      <div
                        data-testid="living-memory-delete-confirm-box"
                        className="rounded-xl border border-[var(--vc-redline)]/70 bg-[var(--vc-bg)] p-3.5 space-y-2.5 text-xs"
                      >
                        <p className="text-[var(--vc-text)] leading-5">
                          {translate(lang, 'settings.clearLivingMemoryConfirm')}
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            data-testid="living-memory-clear-confirm"
                            onClick={() => void handleConfirmDeleteCoreMemory()}
                            className="min-h-[38px] px-4 rounded-lg bg-[var(--vc-redline)] text-[var(--vc-on-amber)] text-xs font-medium"
                          >
                            {translate(lang, 'hud.confirm')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setMemoryDeleteConfirmOpen(false)}
                            className="vc-btn min-h-[38px] px-4 rounded-lg text-xs"
                          >
                            {translate(lang, 'hud.cancel')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Safe JSON Export / Import + Factory Reset */}
              <section className="pt-4 border-t border-[var(--vc-border)] space-y-3">
                {!isInstalled && isNonStandaloneSafari && (
                  <p
                    data-testid="settings-safari-eviction-note"
                    className="rounded-xl border border-[var(--vc-amber)]/35 bg-[var(--vc-bg)] px-3.5 py-2.5 text-xs text-[var(--vc-text-muted)] leading-5"
                  >
                    {translate(lang, 'settings.safariEvictionNote')}
                  </p>
                )}
                <label className="flex items-center gap-2.5 text-xs text-[var(--vc-text-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    className="vc-check"
                    checked={includeSecrets}
                    onChange={(e) => setIncludeSecrets(e.target.checked)}
                  />
                  <span>{translate(lang, 'settings.includeSecrets')}</span>
                </label>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="export-json-btn"
                    onClick={() => void handleExport('save')}
                    className="vc-btn min-h-[44px] px-4 rounded-xl text-xs flex items-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    <span>{translate(lang, 'settings.exportJson')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="vc-btn min-h-[44px] px-4 rounded-xl text-xs flex items-center gap-2"
                  >
                    <Upload className="w-4 h-4" />
                    <span>{translate(lang, 'settings.importJson')}</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json"
                    onChange={(e) => void handleImportFile(e)}
                    className="hidden"
                  />
                </div>
                {exportStatus && (
                  <p
                    role="status"
                    data-testid="export-status"
                    className={`text-xs ${
                      exportStatus.ok ? 'text-[var(--vc-done)]' : 'text-[var(--vc-redline)]'
                    }`}
                  >
                    {exportStatus.msg}
                  </p>
                )}
                {importStatus &&
                  (importStatus === translate(lang, 'settings.importSuccess') ? (
                    <p className="text-xs text-[var(--vc-done)] break-words [overflow-wrap:anywhere]">
                      {importStatus}
                    </p>
                  ) : (
                    <ErrorActionBanner
                      message={importStatus}
                      hideSettingsButton
                      compact
                      onRetry={() => fileInputRef.current?.click()}
                      onDismiss={() => setImportStatus(null)}
                      testId="settings-import-error"
                    />
                  ))}

                <div className="pt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="settings-copy-debug-btn"
                    onClick={async () => {
                      const st = useVoidCatStore.getState();
                      const report = buildSafeDebugReport({
                        settings: st.settings,
                        isOfflineDumbMode: st.isOfflineDumbMode,
                        lastAiErrorKind: st.lastAiErrorKind,
                        lastDemoResetIso: demoStatus?.resetsAtUtc ?? getLastDemoQuotaResetIso(),
                        tasksCount: st.tasks.length,
                        starsCount: st.constellationPoints.length,
                        tinyAsrSupported: isTinyAsrSupported(),
                        notificationPermission: notifPermState ?? getCurrentNotificationPermission(),
                      });
                      try {
                        await navigator.clipboard.writeText(report);
                        setDebugCopied(true);
                        setTimeout(() => setDebugCopied(false), 2600);
                      } catch {
                        // ignore clipboard block
                      }
                    }}
                    className="vc-btn min-h-[42px] px-4 rounded-xl text-xs inline-flex items-center gap-2"
                  >
                    {debugCopied ? <Check className="w-3.5 h-3.5 text-[var(--vc-done)]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>
                      {translate(
                        lang,
                        debugCopied ? 'settings.debugReportCopied' : 'settings.copyDebugReport'
                      )}
                    </span>
                  </button>
                </div>

                <div className="pt-2">
                  {!resetConfirmOpen ? (
                    <button
                      type="button"
                      onClick={() => setResetConfirmOpen(true)}
                      className="min-h-[44px] px-4 rounded-xl border border-[var(--vc-redline)]/50 text-xs text-[var(--vc-redline)] hover:bg-[var(--vc-redline)]/10"
                    >
                      {translate(lang, 'settings.factoryReset')}
                    </button>
                  ) : (
                    <div className="rounded-xl border border-[var(--vc-redline)] bg-[var(--vc-bg)] p-4 space-y-3 text-xs">
                      <p className="text-[var(--vc-text)]">
                        {translate(lang, 'settings.factoryResetConfirm')}
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          data-testid="settings-factory-reset-confirm-btn"
                          onClick={() => {
                            setResetConfirmOpen(false);
                            setTab('ai');
                            void performFactoryReset();
                          }}
                          className="min-h-[40px] px-4 rounded-lg bg-[var(--vc-redline)] text-[var(--vc-on-amber)] font-medium"
                        >
                          {translate(lang, 'hud.confirm')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setResetConfirmOpen(false)}
                          className="vc-btn min-h-[40px] px-4 rounded-lg"
                        >
                          {translate(lang, 'hud.cancel')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            </>
          )}

          {/* TAB 4: Appearance, Privacy Lock, App Usage Guide & Support */}
          {tab === 'appearance' && (
            <>
              <section className="space-y-4">
                {/* Theme Selector Cards with Icons */}
                <div>
                  <span className="block text-xs text-[var(--vc-text-muted)] mb-2">
                    {translate(lang, 'settings.theme')}
                  </span>
                  <div
                    role="radiogroup"
                    aria-label={translate(lang, 'settings.theme')}
                    className="grid grid-cols-3 gap-2"
                  >
                    {(
                      [
                        { id: 'auto' as ThemeMode, key: 'settings.themeAuto', Icon: Monitor },
                        { id: 'void' as ThemeMode, key: 'settings.themeVoid', Icon: Moon },
                        { id: 'clay' as ThemeMode, key: 'settings.themeClay', Icon: Sun },
                      ]
                    ).map(({ id, key, Icon }) => {
                      const active = settings.theme === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          data-testid={`settings-theme-${id}`}
                          onClick={() => void updateSettings({ theme: id })}
                          className={`min-h-[48px] px-3 py-2.5 rounded-xl border text-xs flex flex-col sm:flex-row items-center justify-center gap-2 transition-colors ${
                            active
                              ? 'border-[var(--vc-amber)] bg-[var(--vc-amber)]/12 text-[var(--vc-text)] font-medium'
                              : 'border-[var(--vc-border)] bg-[var(--vc-bg)] text-[var(--vc-text-muted)] hover:border-[var(--vc-border-strong)] hover:text-[var(--vc-text)]'
                          }`}
                        >
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              active ? 'text-[var(--vc-amber)]' : 'text-[var(--vc-text-faint)]'
                            }`}
                          />
                          <span className="truncate">{translate(lang, key)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Text Size Scale (Normal / Large / XL) */}
                <div>
                  <span className="flex items-center gap-1.5 text-xs text-[var(--vc-text-muted)] mb-2">
                    <Type className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{translate(lang, 'settings.uiScaleLabel')}</span>
                  </span>
                  <div
                    role="radiogroup"
                    data-testid="settings-uiscale-group"
                    aria-label={translate(lang, 'settings.uiScaleLabel')}
                    className="grid grid-cols-3 gap-2"
                  >
                    {(
                      [
                        { id: 'normal' as const, key: 'settings.uiScaleNormal', sample: 'text-xs' },
                        { id: 'large' as const, key: 'settings.uiScaleLarge', sample: 'text-sm' },
                        { id: 'xlarge' as const, key: 'settings.uiScaleXLarge', sample: 'text-base' },
                      ]
                    ).map(({ id, key, sample }) => {
                      const active = (settings.uiScale ?? 'normal') === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          data-testid={`settings-uiscale-${id}`}
                          onClick={() => void updateSettings({ uiScale: id })}
                          className={`min-h-[46px] px-3 py-2 rounded-xl border flex items-center justify-center gap-1.5 transition-colors ${sample} ${
                            active
                              ? 'border-[var(--vc-amber)] bg-[var(--vc-amber)]/14 text-[var(--vc-text)] font-medium'
                              : 'border-[var(--vc-border)] bg-[var(--vc-bg)] text-[var(--vc-text-muted)] hover:border-[var(--vc-border-strong)] hover:text-[var(--vc-text)]'
                          }`}
                        >
                          <span>{translate(lang, key)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Custom Matte Language Dropdown with Country Flags */}
                <div className="relative">
                  <span className="block text-xs text-[var(--vc-text-muted)] mb-1.5">
                    {translate(lang, 'settings.language')}
                  </span>
                  {(() => {
                    const activeLang =
                      AVAILABLE_LANGUAGES.find((l) => l.code === settings.uiLanguage) ??
                      AVAILABLE_LANGUAGES[0];
                    return (
                      <>
                        <button
                          type="button"
                          data-testid="settings-language-trigger"
                          aria-haspopup="listbox"
                          aria-expanded={langMenuOpen}
                          onClick={() => setLangMenuOpen((v) => !v)}
                          className="w-full min-h-[46px] px-3.5 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] text-sm text-[var(--vc-text)] flex items-center justify-between gap-2 hover:border-[var(--vc-border-strong)] transition-colors"
                        >
                          <span className="flex items-center gap-2.5 truncate">
                            <span className="text-base leading-none shrink-0" aria-hidden="true">
                              {activeLang.flag}
                            </span>
                            <span className="truncate">{activeLang.label}</span>
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 shrink-0 text-[var(--vc-text-muted)] transition-transform ${
                              langMenuOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>

                        {langMenuOpen && (
                          <div
                            role="listbox"
                            data-testid="settings-language-menu"
                            className="vc-menu-enter mt-1.5 w-full max-h-60 overflow-y-auto rounded-xl border border-[var(--vc-border-strong)] bg-[var(--vc-bg)] p-1.5 grid grid-cols-1 sm:grid-cols-2 gap-1 z-20"
                          >
                            {AVAILABLE_LANGUAGES.map((l) => {
                              const selected = settings.uiLanguage === l.code;
                              return (
                                <button
                                  key={l.code}
                                  type="button"
                                  role="option"
                                  aria-selected={selected}
                                  data-testid={`settings-language-option-${l.code}`}
                                  onClick={() => {
                                    setLangMenuOpen(false);
                                    void updateSettings({ uiLanguage: l.code });
                                  }}
                                  className={`w-full min-h-[40px] px-3 rounded-lg text-start text-xs flex items-center justify-between gap-2 transition-colors ${
                                    selected
                                      ? 'bg-[var(--vc-amber)]/12 text-[var(--vc-text)] font-medium'
                                      : 'text-[var(--vc-text-muted)] hover:bg-[var(--vc-surface)] hover:text-[var(--vc-text)]'
                                  }`}
                                >
                                  <span className="flex items-center gap-2 min-w-0">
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
                      </>
                    );
                  })()}
                </div>
              </section>

              {/* Privacy Lock */}
              <section
                data-testid="settings-lock-section"
                className="space-y-3 pt-4 border-t border-[var(--vc-border)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-medium text-[var(--vc-text-muted)]">
                    {translate(lang, 'settings.privacyLock')}
                  </h3>
                  {settings.privacyLockEnabled && (
                    <span
                      data-testid="settings-lock-active-badge"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[var(--vc-done)]/45 bg-[var(--vc-done)]/10 text-xs font-medium text-[var(--vc-done)]"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{translate(lang, 'settings.lockActiveBadge')}</span>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="password"
                    inputMode="text"
                    autoComplete="new-password"
                    value={passInput}
                    data-testid="settings-pass-input"
                    aria-label={translate(lang, 'settings.setPassPlaceholder')}
                    onChange={(e) => {
                      setPassInput(e.target.value);
                      if (passError) setPassError(null);
                    }}
                    placeholder={translate(lang, 'settings.setPassPlaceholder')}
                    className="w-full min-h-[46px] px-3.5 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] text-sm text-[var(--vc-text)] focus:outline-none focus:border-[var(--vc-amber)]"
                  />
                  <input
                    type="password"
                    inputMode="text"
                    autoComplete="new-password"
                    value={passConfirmInput}
                    data-testid="settings-pass-confirm-input"
                    aria-label={translate(lang, 'settings.confirmPassPlaceholder')}
                    onChange={(e) => {
                      setPassConfirmInput(e.target.value);
                      if (passError) setPassError(null);
                    }}
                    placeholder={translate(lang, 'settings.confirmPassPlaceholder')}
                    className="w-full min-h-[46px] px-3.5 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] text-sm text-[var(--vc-text)] focus:outline-none focus:border-[var(--vc-amber)]"
                  />
                </div>

                {passError && (
                  <ErrorActionBanner
                    message={passError}
                    hideSettingsButton
                    compact
                    onDismiss={() => setPassError(null)}
                    testId="settings-pass-error"
                  />
                )}

                {passSavedFeedback && (
                  <p
                    data-testid="settings-pass-saved"
                    className="text-xs text-[var(--vc-done)] flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>{translate(lang, 'settings.lockActiveBadge')}</span>
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="settings-save-pass-btn"
                    onClick={() => void handleSetPasscode()}
                    className="vc-btn vc-btn-primary min-h-[46px] px-4 rounded-xl text-xs font-medium"
                  >
                    {settings.privacyLockEnabled
                      ? translate(lang, 'settings.changeLockBtn')
                      : translate(lang, 'settings.enableLock')}
                  </button>
                  {settings.privacyLockEnabled && (
                    <button
                      type="button"
                      data-testid="settings-disable-lock-btn"
                      onClick={() => {
                        setBiometricStatus(null);
                        setPassError(null);
                        setPassSavedFeedback(false);
                        setPassInput('');
                        setPassConfirmInput('');
                        void updateSettings({
                          privacyLockEnabled: false,
                          passcodeHash: null,
                          webAuthnCredentialId: null,
                          nativeBiometricEnabled: false,
                        });
                      }}
                      className="min-h-[46px] px-3.5 rounded-xl text-xs text-[var(--vc-redline)] hover:bg-[var(--vc-redline)]/10 transition-colors"
                    >
                      {translate(lang, 'settings.disableLock')}
                    </button>
                  )}
                </div>

                {settings.privacyLockEnabled && bioAvail && (
                  <div className="space-y-2 pt-1">
                    {bioAvail.available ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          data-testid="settings-biometric-btn"
                          onClick={() => void handleSetupBiometrics()}
                          className="vc-btn min-h-[44px] px-3.5 rounded-xl text-xs text-[var(--vc-text)] flex items-center gap-2"
                        >
                          <Fingerprint className="w-4 h-4 text-[var(--vc-amber)] shrink-0" />
                          <span>
                            {(bioAvail.backend === 'native' && settings.nativeBiometricEnabled) ||
                            (bioAvail.backend === 'webauthn' && settings.webAuthnCredentialId)
                              ? translate(lang, 'settings.biometricActiveBadge')
                              : translate(lang, 'settings.biometricSetup')}
                          </span>
                        </button>
                        {((bioAvail.backend === 'native' && settings.nativeBiometricEnabled) ||
                          (bioAvail.backend === 'webauthn' && settings.webAuthnCredentialId)) && (
                          <button
                            type="button"
                            onClick={() => {
                              setBiometricStatus(null);
                              void updateSettings({
                                nativeBiometricEnabled: false,
                                webAuthnCredentialId: null,
                              });
                            }}
                            className="min-h-[44px] px-3 text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-redline)]"
                          >
                            {translate(lang, 'hud.delete')}
                          </button>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--vc-text-faint)] leading-5">
                        {translate(lang, 'lock.biometricUnavailable')}
                      </p>
                    )}

                    {biometricStatus &&
                      (biometricStatus === translate(lang, 'settings.biometricReady') ? (
                        <p className="text-xs text-[var(--vc-done)] leading-5">
                          {biometricStatus}
                        </p>
                      ) : (
                        <ErrorActionBanner
                          message={biometricStatus}
                          hideSettingsButton
                          compact
                          onRetry={() => void handleSetupBiometrics()}
                          onDismiss={() => setBiometricStatus(null)}
                          testId="settings-biometric-error"
                        />
                      ))}
                  </div>
                )}
              </section>

              {/* App Usage Guide, Privacy, GitHub, Coffee & PWA Install */}
              <section className="pt-4 border-t border-[var(--vc-border)] grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  data-testid="settings-replay-tutorial-btn"
                  onClick={openTutorialFromSettings}
                  className="vc-btn vc-btn-primary min-h-[46px] px-5 rounded-xl text-xs font-medium flex items-center justify-center gap-2"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{translate(lang, 'settings.replayTutorialBtn')}</span>
                </button>

                <button
                  type="button"
                  data-testid="settings-privacy-btn"
                  onClick={() => {
                    setPrivacyModalOpen(true);
                  }}
                  className="vc-btn min-h-[46px] px-5 rounded-xl text-xs flex items-center justify-center gap-2"
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>{translate(lang, 'screenZero.privacyLink')}</span>
                </button>

                <a
                  href={VOIDCAT_GITHUB_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    if (openExternalUrlIfNative(VOIDCAT_GITHUB_URL)) e.preventDefault();
                  }}
                  data-testid="settings-github-link"
                  className="vc-btn min-h-[46px] px-5 rounded-xl text-xs flex items-center justify-center gap-2"
                >
                  <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0 fill-current text-[var(--vc-text)]" aria-hidden="true">
                    <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.11.78-.25.78-.55v-2.13c-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.59.23 2.76.11 3.05.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.13v3.16c0 .31.21.67.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
                  </svg>
                  <span>{translate(lang, 'privacy.githubBtn')}</span>
                </a>

                <a
                  href={VOIDCAT_COFFEE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    if (openExternalUrlIfNative(VOIDCAT_COFFEE_URL)) e.preventDefault();
                  }}
                  data-testid="settings-coffee-link"
                  className="vc-btn min-h-[46px] px-5 rounded-xl text-xs flex items-center justify-center gap-2"
                >
                  <Coffee className="w-3.5 h-3.5 shrink-0 text-[var(--vc-amber)]" aria-hidden="true" />
                  <span>{translate(lang, 'settings.coffeeBtn')}</span>
                </a>

                {!isInstalled && isInstallable && (
                  <button
                    type="button"
                    onClick={() => void install()}
                    className="vc-btn sm:col-span-2 min-h-[46px] px-5 rounded-xl text-xs flex items-center justify-center gap-2"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{translate(lang, 'screenZero.installPwa')}</span>
                  </button>
                )}
              </section>

              {(SUPPORT_LINK || SUPPORT_USDT_TRC20 || SUPPORT_TON) && (
                <section className="pt-4 border-t border-[var(--vc-border)] space-y-3 text-xs">
                  <h3 className="font-medium text-[var(--vc-text)]">
                    {translate(lang, 'settings.supportTitle')}
                  </h3>
                  {SUPPORT_LINK && (
                    <a
                      href={SUPPORT_LINK}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => {
                        if (openExternalUrlIfNative(SUPPORT_LINK)) e.preventDefault();
                      }}
                      className="vc-btn inline-flex items-center min-h-[42px] px-4 rounded-xl text-xs font-medium"
                    >
                      {translate(lang, 'settings.supportLinkBtn')}
                    </a>
                  )}
                  <div className="grid sm:grid-cols-2 gap-3">
                    {[
                      { label: 'USDT (TRC20)', addr: SUPPORT_USDT_TRC20 },
                      { label: 'TON', addr: SUPPORT_TON },
                    ]
                      .filter((c) => Boolean(c.addr))
                      .map((c) => (
                        <div
                          key={c.label}
                          className="rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] p-3.5 flex flex-col items-center gap-2.5"
                        >
                          <span className="font-medium text-[var(--vc-text)]">{c.label}</span>
                          <div className="bg-white p-2 rounded-lg">
                            <QRCodeSVG value={c.addr} size={112} />
                          </div>
                          <button
                            type="button"
                            onClick={() => void copyText(c.label, c.addr)}
                            className="vc-btn min-h-[36px] px-3 rounded-lg text-xs flex items-center gap-1.5"
                          >
                            {copiedAddr === c.label ? (
                              <Check className="w-3.5 h-3.5 text-[var(--vc-done)]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{translate(lang, copiedAddr === c.label ? 'hud.copied' : 'hud.copy')}</span>
                          </button>
                        </div>
                      ))}
                  </div>
                </section>
              )}
            </>
          )}
          </div>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
