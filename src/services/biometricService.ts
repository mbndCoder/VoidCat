import { Capacitor } from '@capacitor/core';
import { NativeBiometric } from '@capgo/capacitor-native-biometric';
import { isEitaaMode } from './eitaaBridge';

export type BiometricBackend = 'native' | 'webauthn' | 'none';

export interface BiometricAvailability {
  available: boolean;
  backend: BiometricBackend;
  reason?: string;
}

export function isNativeMobilePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export async function checkBiometricAvailability(): Promise<BiometricAvailability> {
  if (isNativeMobilePlatform()) {
    try {
      const res = await NativeBiometric.isAvailable({ useFallback: false });
      if (res.isAvailable) {
        return { available: true, backend: 'native' };
      }
      return { available: false, backend: 'none', reason: 'not_enrolled' };
    } catch {
      return { available: false, backend: 'none', reason: 'plugin_error' };
    }
  }

  // Cross-origin iframes (like Eitaa Web) block WebAuthn credentials API unless explicitly delegated.
  if (typeof window !== 'undefined') {
    let inCrossOriginFrame = false;
    try {
      inCrossOriginFrame = window.self !== window.top;
    } catch {
      inCrossOriginFrame = true;
    }
    if (inCrossOriginFrame || isEitaaMode()) {
      return { available: false, backend: 'none', reason: 'iframe_blocked' };
    }
  }

  if (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    Boolean(navigator.credentials?.create) &&
    Boolean(navigator.credentials?.get)
  ) {
    try {
      const hasPlatform = await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      if (hasPlatform) {
        return { available: true, backend: 'webauthn' };
      }
    } catch {
      // fall through
    }
    return { available: false, backend: 'none', reason: 'no_platform_auth' };
  }

  return { available: false, backend: 'none', reason: 'unsupported' };
}

export async function verifyNativeBiometric(title: string, reason: string, cancelLabel: string): Promise<boolean> {
  if (!isNativeMobilePlatform()) return false;
  try {
    await NativeBiometric.verifyIdentity({
      title,
      reason,
      negativeButtonText: cancelLabel,
    });
    return true;
  } catch {
    return false;
  }
}

export async function enrollWebAuthnPasskey(): Promise<string | null> {
  if (typeof window === 'undefined' || !navigator.credentials?.create) return null;
  try {
    const challenge = new Uint8Array(32);
    const userId = new Uint8Array(16);
    crypto.getRandomValues(challenge);
    crypto.getRandomValues(userId);
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: 'VoidCat' },
        user: { id: userId, name: 'voidcat-local', displayName: 'VoidCat' },
        pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'preferred',
        },
        timeout: 45_000,
      },
    })) as PublicKeyCredential | null;
    if (!cred?.rawId) return null;
    const bytes = new Uint8Array(cred.rawId);
    let binary = '';
    bytes.forEach((b) => {
      binary += String.fromCharCode(b);
    });
    return btoa(binary);
  } catch {
    return null;
  }
}

export async function verifyWebAuthnPasskey(credentialIdBase64: string): Promise<boolean> {
  if (typeof window === 'undefined' || !navigator.credentials?.get) return false;
  try {
    const rawId = Uint8Array.from(atob(credentialIdBase64), (c) => c.charCodeAt(0));
    const challenge = new Uint8Array(32);
    crypto.getRandomValues(challenge);
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [{ id: rawId, type: 'public-key' }],
        userVerification: 'preferred',
        timeout: 45_000,
      },
    });
    return Boolean(assertion);
  } catch {
    return false;
  }
}
