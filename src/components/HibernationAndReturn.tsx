import React, { useEffect, useState } from 'react';
import { Fingerprint, Lock, Sparkles } from 'lucide-react';
import { useVoidCatStore } from '../store/useVoidCatStore';
import { translate } from '../locales';
import { hashPasscode } from '../services/platformBridge';
import {
  isNativeMobilePlatform,
  verifyNativeBiometric,
  verifyWebAuthnPasskey,
} from '../services/biometricService';
import { resolveReturnGateDestination } from '../core/logic';
import { VoidCatAvatar } from './VoidCatAvatar';
import { BatteryGauge } from './BatteryGauge';
import { ErrorActionBanner } from './ErrorActionBanner';

export const PrivacyLockView: React.FC = () => {
  const settings = useVoidCatStore((s) => s.settings);
  const unlockPrivacyLock = useVoidCatStore((s) => s.unlockPrivacyLock);
  const lang = settings.uiLanguage;

  const [input, setInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [biometricBusy, setBiometricBusy] = useState(false);

  const canUseNativeBio = Boolean(settings.nativeBiometricEnabled) && isNativeMobilePlatform();
  const canUseWebAuthn =
    !canUseNativeBio &&
    Boolean(settings.webAuthnCredentialId) &&
    typeof window !== 'undefined' &&
    Boolean(navigator.credentials?.get);
  const canUseBiometrics = canUseNativeBio || canUseWebAuthn;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const hashed = await hashPasscode(input);
    if (hashed === settings.passcodeHash) {
      setErrorMsg(null);
      await unlockPrivacyLock();
    } else {
      setErrorMsg(translate(lang, 'lock.wrongPass'));
    }
  };

  const handleBiometricUnlock = async () => {
    if (biometricBusy) return;
    setBiometricBusy(true);
    setErrorMsg(null);
    try {
      if (canUseNativeBio) {
        const ok = await verifyNativeBiometric(
          translate(lang, 'lock.title'),
          translate(lang, 'lock.biometric'),
          translate(lang, 'hud.cancel')
        );
        if (ok) {
          await unlockPrivacyLock();
          return;
        }
        setErrorMsg(translate(lang, 'lock.biometricFailed'));
        return;
      }
      if (canUseWebAuthn && settings.webAuthnCredentialId) {
        const ok = await verifyWebAuthnPasskey(settings.webAuthnCredentialId);
        if (ok) {
          await unlockPrivacyLock();
          return;
        }
        setErrorMsg(translate(lang, 'lock.biometricFailed'));
        return;
      }
      setErrorMsg(translate(lang, 'lock.biometricUnavailable'));
    } finally {
      setBiometricBusy(false);
    }
  };

  // Gently auto-trigger native biometric prompt once when opening the lock screen on mobile
  useEffect(() => {
    if (canUseNativeBio) {
      void handleBiometricUnlock();
    }
  }, []);

  return (
    <main className="min-h-[100dvh] w-full flex flex-col items-center justify-center px-6 py-10">
      <div className="w-full max-w-sm flex flex-col items-center text-center">
        <VoidCatAvatar state="privacy_lock" size={140} className="mb-6" />
        <div className="flex items-center gap-2 text-base font-medium text-[var(--vc-text-muted)] mb-5">
          <Lock className="w-4 h-4" />
          <h1>{translate(lang, 'lock.title')}</h1>
        </div>
        <form onSubmit={(e) => void handleSubmit(e)} className="w-full space-y-3">
          <input
            type="password"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setErrorMsg(null);
            }}
            placeholder={translate(lang, 'lock.placeholder')}
            aria-label={translate(lang, 'lock.title')}
            className="w-full min-h-[50px] px-4 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-surface)] text-[var(--vc-text)] text-base focus:outline-none focus:border-[var(--vc-amber)]"
          />
          {errorMsg && (
            <ErrorActionBanner
              message={errorMsg}
              hideSettingsButton
              onRetry={() => {
                setInput('');
                setErrorMsg(null);
              }}
              compact
              testId="privacy-lock-error"
            />
          )}
          <button
            type="submit"
            className="vc-btn vc-btn-primary w-full min-h-[50px] rounded-xl text-sm font-medium"
          >
            {translate(lang, 'lock.unlock')}
          </button>
          {canUseBiometrics && (
            <button
              type="button"
              disabled={biometricBusy}
              onClick={() => void handleBiometricUnlock()}
              className="vc-btn w-full min-h-[48px] rounded-xl text-sm text-[var(--vc-text)] flex items-center justify-center gap-2"
            >
              <Fingerprint className="w-4 h-4 text-[var(--vc-amber)]" />
              <span>{translate(lang, 'lock.biometric')}</span>
            </button>
          )}
        </form>
      </div>
    </main>
  );
};

export const HibernationView: React.FC = () => {
  const settings = useVoidCatStore((s) => s.settings);
  const lastClosedSession = useVoidCatStore((s) => s.lastClosedSession);
  const lastAutoRolloverNotice = useVoidCatStore((s) => s.lastAutoRolloverNotice);
  const wakeUp = useVoidCatStore((s) => s.wakeUp);
  const setSkyOverlayOpen = useVoidCatStore((s) => s.setSkyOverlayOpen);

  const lang = settings.uiLanguage;
  const isNap = lastClosedSession?.pauseMode === 'temporary_nap';

  return (
    <main className="min-h-[100dvh] w-full flex flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-md flex flex-col items-center text-center">
        <VoidCatAvatar state="hibernation" size={190} className="mb-8" />
        <h1 className="text-lg font-medium text-[var(--vc-text)] mb-2">
          {translate(lang, 'hibernation.title')}
        </h1>
        <p className="text-sm text-[var(--vc-text-muted)] mb-6 max-w-xs leading-6">
          {translate(lang, isNap ? 'hibernation.subtitleNap' : 'hibernation.subtitleClean')}
        </p>
        {lastAutoRolloverNotice && (
          <p
            data-testid="hibernation-rollover-notice"
            className="text-xs text-[var(--vc-text-faint)] mb-6 max-w-sm leading-5 rounded-xl border border-[var(--vc-border)] bg-[var(--vc-surface)] px-3.5 py-2.5"
          >
            {lastAutoRolloverNotice}
          </p>
        )}

        <button
          type="button"
          data-testid="hibernation-wake-btn"
          onClick={() => void wakeUp()}
          className="vc-btn min-w-[200px] min-h-[52px] px-8 py-3.5 rounded-2xl text-base font-medium border-[var(--vc-amber)]/50"
        >
          {translate(lang, 'hibernation.wakeBtn')}
        </button>

        <div className="mt-8 flex items-center justify-center gap-4">
          <button
            type="button"
            data-testid="hibernation-sky-btn"
            onClick={() => setSkyOverlayOpen(true)}
            className="min-h-[44px] px-4 text-xs text-[var(--vc-text-faint)] hover:text-[var(--vc-text-muted)] flex items-center gap-1.5 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{translate(lang, 'sky.title')}</span>
          </button>
        </div>
      </div>
    </main>
  );
};

export const ReturnGateView: React.FC = () => {
  const settings = useVoidCatStore((s) => s.settings);
  const lastActiveInteractionAt = useVoidCatStore((s) => s.lastActiveInteractionAt);
  const activeTimerId = useVoidCatStore((s) => s.activeTimerId);
  const returnGateContinue = useVoidCatStore((s) => s.returnGateContinue);
  const returnGateEndPreviousDay = useVoidCatStore((s) => s.returnGateEndPreviousDay);

  const lang = settings.uiLanguage;
  const kind = resolveReturnGateDestination({
    lastActiveInteractionAt,
    hasRunningTimer: Boolean(activeTimerId),
  });

  return (
    <main className="min-h-[100dvh] w-full flex flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-md flex flex-col items-center text-center">
        <VoidCatAvatar state="coach" size={144} className="mb-6" />
        <h1 className="text-xl font-semibold text-[var(--vc-text)] mb-3">
          {translate(lang, 'returnGate.title')}
        </h1>
        <p className="text-sm text-[var(--vc-text-muted)] leading-7 mb-8">
          {translate(lang, kind === 'return_gate_long' ? 'returnGate.longDesc' : 'returnGate.shortDesc')}
        </p>
        <div className="w-full flex flex-col gap-3">
          <button
            type="button"
            onClick={() => void returnGateContinue()}
            className="vc-btn w-full min-h-[48px] px-5 py-3 rounded-xl text-sm font-medium border-[var(--vc-amber)]/60"
          >
            {translate(lang, 'returnGate.continueSession')}
          </button>
          <button
            type="button"
            onClick={() => void returnGateEndPreviousDay()}
            className="vc-btn w-full min-h-[48px] px-5 py-3 rounded-xl text-sm text-[var(--vc-text-muted)] hover:text-[var(--vc-text)]"
          >
            {translate(lang, 'returnGate.endPreviousDay')}
          </button>
        </div>
      </div>
    </main>
  );
};

export const ReEntryRecalibrationView: React.FC = () => {
  const settings = useVoidCatStore((s) => s.settings);
  const isAiBusy = useVoidCatStore((s) => s.isAiBusy);
  const submitReEntryRecalibration = useVoidCatStore((s) => s.submitReEntryRecalibration);
  const cancelReEntryRecalibration = useVoidCatStore((s) => s.cancelReEntryRecalibration);
  const settingsOpen = useVoidCatStore((s) => s.settingsOpen);
  const catPopupOpen = useVoidCatStore((s) => s.catPopupOpen);
  const skyOverlayOpen = useVoidCatStore((s) => s.skyOverlayOpen);

  const lang = settings.uiLanguage;
  const [battery, setBattery] = useState(50);

  useEffect(() => {
    if (settingsOpen || catPopupOpen || skyOverlayOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isAiBusy) {
        cancelReEntryRecalibration();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cancelReEntryRecalibration, isAiBusy, settingsOpen, catPopupOpen, skyOverlayOpen]);

  return (
    <main className="min-h-[100dvh] w-full flex flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-md flex flex-col items-center text-center">
        <VoidCatAvatar state={isAiBusy ? 'thinking' : 'coach'} size={140} className="mb-6" />
        <h1 className="text-xl font-semibold text-[var(--vc-text)] mb-2">
          {translate(lang, 'reEntry.title')}
        </h1>
        <p className="text-sm text-[var(--vc-text-muted)] leading-7 mb-8">
          {translate(lang, 'reEntry.subtitle')}
        </p>

        <div className="w-full border border-[var(--vc-border)] bg-[var(--vc-surface)] rounded-2xl p-6 mb-6">
          <BatteryGauge
            value={battery}
            onChange={setBattery}
            ariaLabel={translate(lang, 'bootBattery.title')}
            testIdPrefix="reentry-battery"
          />
        </div>

        <div className="w-full flex flex-col gap-2">
          <button
            type="button"
            data-testid="reentry-confirm-btn"
            disabled={isAiBusy}
            onClick={() => void submitReEntryRecalibration(battery)}
            className="vc-btn vc-btn-primary w-full min-h-[48px] rounded-xl text-sm font-medium disabled:opacity-50"
          >
            {isAiBusy ? translate(lang, 'bootBattery.processing') : translate(lang, 'reEntry.confirm')}
          </button>
          <div className="flex items-center justify-start pt-0.5">
            <button
              type="button"
              data-testid="reentry-back-btn"
              disabled={isAiBusy}
              onClick={cancelReEntryRecalibration}
              className="min-h-[44px] px-3 text-xs text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] disabled:opacity-40 transition-colors"
            >
              {translate(lang, 'hud.back')}
            </button>
          </div>
        </div>
      </div>
    </main>
  );
};
