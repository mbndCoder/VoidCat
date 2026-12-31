export interface DemoQuotaCheckInput {
  globalCount: number;
  userCount: number;
  globalLimit: number;
  userLimit: number;
  nowMs?: number;
}

export interface DemoQuotaCheckResult {
  allowed: boolean;
  scope?: 'global' | 'user';
  globalRemaining: number;
  userRemaining: number;
  resetsAtUtc: string;
  retryAfterSeconds: number;
}

export function getUtcDateKey(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function getNextUtcMidnightIso(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
  return new Date(next).toISOString();
}

export function getSecondsUntilNextUtcMidnight(nowMs: number = Date.now()): number {
  const nextMs = Date.parse(getNextUtcMidnightIso(nowMs));
  return Math.max(60, Math.ceil((nextMs - nowMs) / 1000));
}

export function parsePositiveLimit(raw: string | undefined, fallback: number): number {
  const n = Number.parseInt((raw ?? '').trim(), 10);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(100_000, n);
}

export function evaluateDemoQuota(input: DemoQuotaCheckInput): DemoQuotaCheckResult {
  const nowMs = input.nowMs ?? Date.now();
  const resetsAtUtc = getNextUtcMidnightIso(nowMs);
  const retryAfterSeconds = getSecondsUntilNextUtcMidnight(nowMs);
  const globalRemaining = Math.max(0, input.globalLimit - input.globalCount);
  const userRemaining = Math.max(0, input.userLimit - input.userCount);

  if (input.globalCount >= input.globalLimit) {
    return {
      allowed: false,
      scope: 'global',
      globalRemaining: 0,
      userRemaining,
      resetsAtUtc,
      retryAfterSeconds,
    };
  }
  if (input.userCount >= input.userLimit) {
    return {
      allowed: false,
      scope: 'user',
      globalRemaining,
      userRemaining: 0,
      resetsAtUtc,
      retryAfterSeconds,
    };
  }
  return {
    allowed: true,
    globalRemaining,
    userRemaining,
    resetsAtUtc,
    retryAfterSeconds,
  };
}

export async function hashClientIpForQuota(
  ip: string,
  salt: string,
  dateKey: string
): Promise<string> {
  return hashQuotaIdentifier('ip', ip || 'unknown', salt, dateKey);
}

export async function hashQuotaIdentifier(
  prefix: 'ip' | 'ck',
  rawId: string,
  salt: string,
  dateKey: string
): Promise<string> {
  const data = new TextEncoder().encode(`${dateKey}|${prefix}|${salt}|${rawId || 'unknown'}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return `${prefix}_${Array.from(new Uint8Array(digest))
    .slice(0, 14)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')}`;
}

async function hmacHex(payload: string, salt: string): Promise<string> {
  const keyData = new TextEncoder().encode(`vc-cookie-hmac-v1|${salt}`);
  const key = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(sig))
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export const DEMO_COOKIE_NAME = 'vc_did';

export async function createSignedDemoCookieToken(salt: string): Promise<{ id: string; token: string }> {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const id = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const sig = await hmacHex(id, salt);
  return { id, token: `${id}.${sig}` };
}

export function extractCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    if (k === name) return part.slice(eq + 1).trim() || null;
  }
  return null;
}

export async function verifySignedDemoCookieToken(
  token: string | null,
  salt: string
): Promise<string | null> {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1) return null;
  const id = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^[a-f0-9]{16,48}$/i.test(id) || !/^[a-f0-9]{32}$/i.test(sig)) return null;
  const expected = await hmacHex(id, salt);
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  }
  return diff === 0 ? id : null;
}
