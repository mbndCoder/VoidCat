export interface EitaaVerifiedUser {
  id: number;
  firstName: string;
  lastName?: string;
  languageCode?: string;
  allowsWriteToPm: boolean;
}

export type EitaaVerifyResult =
  | { ok: true; user: EitaaVerifiedUser; authDate: number }
  | { ok: false; reason: string };

const MAX_INIT_DATA_AGE_SECONDS = 60 * 60 * 24; // 24 hours
const EITAA_SEND_MESSAGE_ENDPOINT = 'https://eitaayar.ir/api/app/sendMessage';

function hexFromBytes(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hmacSha256(keyBytes: BufferSource, data: string): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(data));
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Verifies Eitaa Mini-App `initData` server-side using Eitaa's documented HMAC-SHA256 formula:
 * 1) Sort all query pairs except `hash` alphabetically and join with `\n`.
 * 2) secretKey = HMAC-SHA256(key="WebAppData", data=botToken).
 * 3) computedHash = hex(HMAC-SHA256(key=secretKey, data=dataCheckString)).
 * 4) Constant-time compare with `hash`, plus `auth_date` freshness check.
 */
export async function verifyEitaaInitData(
  initDataRaw: string,
  botToken: string,
  nowSec: number = Math.floor(Date.now() / 1000)
): Promise<EitaaVerifyResult> {
  const cleanRaw = String(initDataRaw || '').trim();
  const cleanToken = String(botToken || '').trim();
  if (!cleanRaw || !cleanToken) {
    return { ok: false, reason: 'MISSING_INIT_DATA_OR_TOKEN' };
  }

  const params = new URLSearchParams(cleanRaw);
  const receivedHash = (params.get('hash') || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(receivedHash)) {
    return { ok: false, reason: 'INVALID_HASH_FORMAT' };
  }

  const pairs: string[] = [];
  params.forEach((value, key) => {
    if (key === 'hash') return;
    pairs.push(`${key}=${value}`);
  });
  pairs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const dataCheckString = pairs.join('\n');

  const encoder = new TextEncoder();
  const secretKey = await hmacSha256(encoder.encode('WebAppData'), cleanToken);
  const computedSig = await hmacSha256(secretKey, dataCheckString);
  const computedHex = hexFromBytes(computedSig);

  if (!constantTimeEqualHex(receivedHash, computedHex)) {
    return { ok: false, reason: 'HASH_MISMATCH' };
  }

  const authDateRaw = Number.parseInt(params.get('auth_date') || '0', 10);
  if (!Number.isFinite(authDateRaw) || authDateRaw <= 0) {
    return { ok: false, reason: 'MISSING_AUTH_DATE' };
  }
  if (nowSec - authDateRaw > MAX_INIT_DATA_AGE_SECONDS || authDateRaw - nowSec > 300) {
    return { ok: false, reason: 'EXPIRED_AUTH_DATE' };
  }

  const userJson = params.get('user') || '';
  if (!userJson) {
    return { ok: false, reason: 'MISSING_USER' };
  }
  try {
    const parsed = JSON.parse(userJson) as Record<string, unknown>;
    const id = Number(parsed.id);
    if (!Number.isFinite(id) || id <= 0) {
      return { ok: false, reason: 'INVALID_USER_ID' };
    }
    return {
      ok: true,
      authDate: authDateRaw,
      user: {
        id: Math.floor(id),
        firstName: typeof parsed.first_name === 'string' ? parsed.first_name.slice(0, 80) : '',
        lastName: typeof parsed.last_name === 'string' ? parsed.last_name.slice(0, 80) : undefined,
        languageCode: typeof parsed.language_code === 'string' ? parsed.language_code : undefined,
        allowsWriteToPm: parsed.allows_write_to_pm !== false,
      },
    };
  } catch {
    return { ok: false, reason: 'INVALID_USER_JSON' };
  }
}

export function buildEitaaWelcomeMessage(firstName?: string): string {
  const greeting = firstName?.trim() ? `سلام ${firstName.trim()} عزیز،` : 'سلام،';
  return [
    `${greeting} به **وُیدکت (VoidCat)** خوش آمدی.`,
    '',
    'اینجا خبری از لیست‌های شلوغ، امتیاز و عذاب‌وجدان نیست:',
    '- هر بار فقط **یک کارت واقعی** روی صفحه',
    '- تخلیه ذهنی + خردکن برای شروع کارهای سخت',
    '- یادآور بدون شلوغ کردن صف امروز',
    '- کارکرد مستقیم با **حالت آفلاین** یا **دمو رایگان روزانه (۸ نوبت/روز)**',
    '',
    'برای شروع کافی است دوباره روی دکمهٔ برنامه بزنید.',
  ].join('\n');
}

export async function sendEitaaWelcomeMessage(
  botToken: string,
  chatId: number,
  text: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    try {
      const res = await fetch(EITAA_SEND_MESSAGE_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: botToken,
          chat_id: chatId,
          text,
        }),
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (res.ok && body.ok === true) {
        return { ok: true };
      }
      return { ok: false, error: `HTTP_${res.status}` };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return { ok: false, error: 'NETWORK_ERROR' };
  }
}
