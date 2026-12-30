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
  const data = new TextEncoder().encode(`${dateKey}|${salt}|${ip || 'unknown'}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
