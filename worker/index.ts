import {
  DEMO_COOKIE_NAME,
  createSignedDemoCookieToken,
  evaluateDemoQuota,
  extractCookieValue,
  getUtcDateKey,
  hashQuotaIdentifier,
  parsePositiveLimit,
  verifySignedDemoCookieToken,
} from './quota';
import {
  buildEitaaWelcomeMessage,
  sendEitaaWelcomeMessage,
  verifyEitaaInitData,
} from './eitaa';

interface KVLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

interface AssetsLike {
  fetch(request: Request): Promise<Response>;
}

interface WorkersAiLike {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

interface SqlCursorLike {
  toArray(): Array<Record<string, unknown>>;
}

interface SqlStorageLike {
  exec(query: string, ...bindings: unknown[]): SqlCursorLike;
}

interface DurableObjectStorageLike {
  sql: SqlStorageLike;
  transactionSync?<T>(closure: () => T): T;
}

interface DurableObjectStateLike {
  storage: DurableObjectStorageLike;
}

interface DurableObjectStubLike {
  fetch(request: Request): Promise<Response>;
}

interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStubLike;
}

export type DemoProviderKind = 'cloudflare_ai' | 'gemini' | 'openai_compatible' | 'anthropic';

export interface WorkerEnv {
  ASSETS: AssetsLike;
  AI?: WorkersAiLike;
  /** Primary strongly-consistent SQLite Durable Object limiter (auto-provisioned via wrangler.jsonc). */
  DEMO_QUOTA_DO?: DurableObjectNamespaceLike;
  /** Optional fallback KV binding for forks without Durable Objects. */
  DEMO_QUOTA_KV?: KVLike;
  /** Optional explicit override: cloudflare_ai | gemini | openai_compatible | anthropic */
  DEMO_PROVIDER?: string;
  /** Generic API key for any provider (falls back to GEMINI_API_KEY). */
  DEMO_API_KEY?: string;
  GEMINI_API_KEY?: string;
  /** Custom API base URL for OpenAI-compatible gateways (Groq, OpenRouter, DeepSeek, Cerebras, etc.) or Gemini proxies. */
  DEMO_BASE_URL?: string;
  DEMO_MODEL?: string;
  DEMO_DAILY_GLOBAL_LIMIT?: string;
  DEMO_DAILY_PER_USER_LIMIT?: string;
  DEMO_IP_SALT?: string;
  /** Optional Eitaa Mini-App bot token (set via Cloudflare Secret for /api/eitaa/auth). */
  EITAA_BOT_TOKEN?: string;
}

const DEFAULT_CF_MODEL = '@cf/google/gemma-4-26b-a4b-it';
const DEFAULT_GEMINI_MODEL = 'gemini-flash-lite-latest';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
const DEFAULT_ANTHROPIC_MODEL = 'claude-3-5-haiku-latest';
const DEFAULT_GLOBAL_LIMIT = 200;
const DEFAULT_PER_USER_LIMIT = 10;
const MAX_BODY_BYTES = 128 * 1024;
const DEMO_TIMEOUT_MS = 120_000;
const KV_TTL_SECONDS = 60 * 60 * 48;

interface DailyQuotaBucket {
  g: number;
  u: Record<string, number>;
}

// Isolate-local fallback ONLY when neither DEMO_QUOTA_DO nor DEMO_QUOTA_KV is bound.
const memoryBuckets = new Map<string, DailyQuotaBucket>();

interface QuotaCounts {
  g: number;
  ipCount: number;
  cookieCount: number;
}

interface QuotaReserveResult extends QuotaCounts {
  allowed: boolean;
  scope?: 'global' | 'user';
}

const DO_SINGLETON_NAME = 'global';
const DO_GLOBAL_KEY = '__global__';

/**
 * Strongly-consistent, single-threaded SQLite Durable Object for demo daily quotas.
 * Eliminates isolate-memory resets (8/8 refills), KV eventual-consistency lag, and lost-update races.
 */
export class DemoQuotaDurableObject {
  private readonly state: DurableObjectStateLike;
  private initialized = false;

  constructor(state: DurableObjectStateLike) {
    this.state = state;
  }

  private ensureSchema(): void {
    if (this.initialized) return;
    this.state.storage.sql.exec(
      `CREATE TABLE IF NOT EXISTS quota_counts (
        day TEXT NOT NULL,
        bucket_key TEXT NOT NULL,
        count INTEGER NOT NULL,
        PRIMARY KEY (day, bucket_key)
      )`
    );
    this.state.storage.sql.exec(
      `CREATE TABLE IF NOT EXISTS eitaa_welcomed (
        user_id TEXT PRIMARY KEY,
        welcomed_at INTEGER NOT NULL
      )`
    );
    this.initialized = true;
  }

  private readCount(day: string, key: string): number {
    const rows = this.state.storage.sql
      .exec(`SELECT count FROM quota_counts WHERE day = ? AND bucket_key = ?`, day, key)
      .toArray();
    const val = Number(rows[0]?.count ?? 0);
    return Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
  }

  private setCount(day: string, key: string, count: number): void {
    const safe = Math.max(0, Math.floor(count));
    if (safe === 0) {
      this.state.storage.sql.exec(
        `DELETE FROM quota_counts WHERE day = ? AND bucket_key = ?`,
        day,
        key
      );
      return;
    }
    this.state.storage.sql.exec(
      `INSERT INTO quota_counts (day, bucket_key, count)
       VALUES (?, ?, ?)
       ON CONFLICT(day, bucket_key) DO UPDATE SET count = excluded.count`,
      day,
      key,
      safe
    );
  }

  private runAtomic<T>(fn: () => T): T {
    if (typeof this.state.storage.transactionSync === 'function') {
      return this.state.storage.transactionSync(fn);
    }
    return fn();
  }

  async fetch(request: Request): Promise<Response> {
    this.ensureSchema();
    const url = new URL(request.url);

    if (url.pathname === '/status' && request.method === 'GET') {
      const day = url.searchParams.get('day') || '';
      const ip = url.searchParams.get('ip') || '';
      const ck = url.searchParams.get('ck') || '';
      const g = this.readCount(day, DO_GLOBAL_KEY);
      const ipCount = ip ? this.readCount(day, ip) : 0;
      const cookieCount = ck ? this.readCount(day, ck) : 0;
      return Response.json({ g, ipCount, cookieCount });
    }

    if (url.pathname === '/reserve' && request.method === 'POST') {
      const body = (await request.json()) as {
        day: string;
        ip: string;
        ck: string;
        globalLimit: number;
        userLimit: number;
      };
      const result: QuotaReserveResult = this.runAtomic(() => {
        // Keep storage tiny by dropping expired UTC day buckets automatically.
        this.state.storage.sql.exec(`DELETE FROM quota_counts WHERE day != ?`, body.day);
        const g = this.readCount(body.day, DO_GLOBAL_KEY);
        const ipCount = this.readCount(body.day, body.ip);
        const cookieCount = this.readCount(body.day, body.ck);
        const userCount = Math.max(ipCount, cookieCount);

        if (g >= body.globalLimit) {
          return { allowed: false, scope: 'global' as const, g, ipCount, cookieCount };
        }
        if (userCount >= body.userLimit) {
          return { allowed: false, scope: 'user' as const, g, ipCount, cookieCount };
        }
        const nextG = g + 1;
        const nextIp = ipCount + 1;
        const nextCk = cookieCount + 1;
        this.setCount(body.day, DO_GLOBAL_KEY, nextG);
        this.setCount(body.day, body.ip, nextIp);
        if (body.ck !== body.ip) {
          this.setCount(body.day, body.ck, nextCk);
        }
        return { allowed: true, g: nextG, ipCount: nextIp, cookieCount: nextCk };
      });
      return Response.json(result);
    }

    if (url.pathname === '/release' && request.method === 'POST') {
      const body = (await request.json()) as { day: string; ip: string; ck: string };
      const counts: QuotaCounts = this.runAtomic(() => {
        const g = Math.max(0, this.readCount(body.day, DO_GLOBAL_KEY) - 1);
        const ipCount = Math.max(0, this.readCount(body.day, body.ip) - 1);
        const cookieCount = Math.max(0, this.readCount(body.day, body.ck) - 1);
        this.setCount(body.day, DO_GLOBAL_KEY, g);
        this.setCount(body.day, body.ip, ipCount);
        if (body.ck !== body.ip) {
          this.setCount(body.day, body.ck, cookieCount);
        }
        return { g, ipCount, cookieCount };
      });
      return Response.json(counts);
    }

    if (url.pathname === '/eitaa/claim-welcome' && request.method === 'POST') {
      const body = (await request.json()) as { userId: string; nowMs?: number };
      const uid = String(body.userId || '').trim();
      if (!uid) return Response.json({ shouldSend: false });
      const shouldSend = this.runAtomic(() => {
        const existing = this.state.storage.sql
          .exec(`SELECT user_id FROM eitaa_welcomed WHERE user_id = ?`, uid)
          .toArray();
        if (existing.length > 0) return false;
        this.state.storage.sql.exec(
          `INSERT INTO eitaa_welcomed (user_id, welcomed_at) VALUES (?, ?)`,
          uid,
          Math.floor(Number(body.nowMs) || Date.now())
        );
        return true;
      });
      return Response.json({ shouldSend });
    }

    return new Response('Not found', { status: 404 });
  }
}

function getQuotaStorageBackend(env: WorkerEnv): 'durable_object' | 'kv' | 'memory' {
  if (env.DEMO_QUOTA_DO) return 'durable_object';
  if (env.DEMO_QUOTA_KV) return 'kv';
  return 'memory';
}

function getDemoQuotaStub(env: WorkerEnv): DurableObjectStubLike | null {
  if (!env.DEMO_QUOTA_DO) return null;
  return env.DEMO_QUOTA_DO.get(env.DEMO_QUOTA_DO.idFromName(DO_SINGLETON_NAME));
}

async function readQuotaCountsFromDO(
  env: WorkerEnv,
  dayKey: string,
  ipHash: string,
  cookieHash: string
): Promise<QuotaCounts> {
  const stub = getDemoQuotaStub(env)!;
  const url = `https://demo-quota.internal/status?day=${encodeURIComponent(dayKey)}&ip=${encodeURIComponent(ipHash)}&ck=${encodeURIComponent(cookieHash)}`;
  const res = await stub.fetch(new Request(url, { method: 'GET' }));
  return (await res.json()) as QuotaCounts;
}

async function reserveQuotaSlotInDO(
  env: WorkerEnv,
  params: { dayKey: string; ipHash: string; cookieHash: string; globalLimit: number; userLimit: number }
): Promise<QuotaReserveResult> {
  const stub = getDemoQuotaStub(env)!;
  const res = await stub.fetch(
    new Request('https://demo-quota.internal/reserve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        day: params.dayKey,
        ip: params.ipHash,
        ck: params.cookieHash,
        globalLimit: params.globalLimit,
        userLimit: params.userLimit,
      }),
    })
  );
  return (await res.json()) as QuotaReserveResult;
}

async function releaseQuotaSlotInDO(
  env: WorkerEnv,
  dayKey: string,
  ipHash: string,
  cookieHash: string
): Promise<void> {
  const stub = getDemoQuotaStub(env)!;
  await stub.fetch(
    new Request('https://demo-quota.internal/release', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ day: dayKey, ip: ipHash, ck: cookieHash }),
    })
  );
}

// Isolate-local inflight reservation counters used only in the non-DO KV/memory fallback.
const inflightGlobal = new Map<string, number>();
const inflightPerKey = new Map<string, number>();

function getInflight(map: Map<string, number>, key: string): number {
  return map.get(key) ?? 0;
}

function addInflight(map: Map<string, number>, key: string, delta: number): void {
  const next = (map.get(key) ?? 0) + delta;
  if (next <= 0) {
    map.delete(key);
  } else {
    map.set(key, next);
  }
}

const ALLOWED_CORS_ORIGINS = new Set([
  'https://voidcat.mbnd.ir',
  'https://voidcat.mbnd-coder.workers.dev',
  'https://web.eitaa.com',
  'https://eitaa.com',
  'capacitor://localhost',
  'https://localhost',
  'http://localhost',
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
]);

function buildCorsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin') || '';
  if (!origin) return {};
  const isLocalDev = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
  if (!ALLOWED_CORS_ORIGINS.has(origin) && !isLocalDev) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function apiJson(body: unknown, status: number = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      ...(extraHeaders ?? {}),
    },
  });
}

function redactSecret(msg: string, secret: string): string {
  const safe = secret ? msg.replaceAll(secret, '[REDACTED]') : msg;
  return safe.slice(0, 300);
}

export interface ResolvedDemoConfig {
  enabled: boolean;
  provider: DemoProviderKind;
  model: string;
  baseUrl: string;
  apiKey: string;
  globalLimit: number;
  userLimit: number;
}

function resolveDemoConfig(env: WorkerEnv): ResolvedDemoConfig {
  const globalLimit = parsePositiveLimit(env.DEMO_DAILY_GLOBAL_LIMIT, DEFAULT_GLOBAL_LIMIT);
  const userLimit = parsePositiveLimit(env.DEMO_DAILY_PER_USER_LIMIT, DEFAULT_PER_USER_LIMIT);
  const explicitProvider = (env.DEMO_PROVIDER || '').trim().toLowerCase();
  const baseUrl = (env.DEMO_BASE_URL || '').trim().replace(/\/+$/, '');
  const apiKey = (env.DEMO_API_KEY || env.GEMINI_API_KEY || '').trim();
  const rawModel = (env.DEMO_MODEL || '').trim();

  let provider: DemoProviderKind;
  if (
    explicitProvider === 'cloudflare_ai' ||
    explicitProvider === 'gemini' ||
    explicitProvider === 'openai_compatible' ||
    explicitProvider === 'anthropic'
  ) {
    provider = explicitProvider;
  } else if (baseUrl) {
    provider = /googleapis\.com/i.test(baseUrl) ? 'gemini' : 'openai_compatible';
  } else if (apiKey) {
    provider = 'gemini';
  } else if (env.AI) {
    provider = 'cloudflare_ai';
  } else {
    provider = 'cloudflare_ai';
  }

  const defaultModel =
    provider === 'cloudflare_ai'
      ? DEFAULT_CF_MODEL
      : provider === 'openai_compatible'
        ? DEFAULT_OPENAI_MODEL
        : provider === 'anthropic'
          ? DEFAULT_ANTHROPIC_MODEL
          : DEFAULT_GEMINI_MODEL;

  const enabled =
    provider === 'cloudflare_ai'
      ? Boolean(env.AI)
      : provider === 'openai_compatible'
        ? Boolean(baseUrl && apiKey)
        : Boolean(apiKey);

  return {
    enabled,
    provider,
    model: rawModel || defaultModel,
    baseUrl,
    apiKey,
    globalLimit,
    userLimit,
  };
}

async function readDailyBucket(env: WorkerEnv, dayKey: string): Promise<DailyQuotaBucket> {
  if (env.DEMO_QUOTA_KV) {
    const raw = await env.DEMO_QUOTA_KV.get(dayKey);
    if (!raw) return { g: 0, u: {} };
    try {
      const parsed = JSON.parse(raw) as Partial<DailyQuotaBucket>;
      const g = typeof parsed.g === 'number' && Number.isFinite(parsed.g) && parsed.g > 0 ? Math.floor(parsed.g) : 0;
      const u = parsed.u && typeof parsed.u === 'object' && !Array.isArray(parsed.u) ? (parsed.u as Record<string, number>) : {};
      return { g, u };
    } catch {
      return { g: 0, u: {} };
    }
  }
  return memoryBuckets.get(dayKey) ?? { g: 0, u: {} };
}

async function writeDailyBucket(env: WorkerEnv, dayKey: string, bucket: DailyQuotaBucket): Promise<void> {
  // Cap map size to keep KV payload compact; retain highest counts first so active heavy users
  // can never be evicted back to 0 quota under bot sprays.
  const entries = Object.entries(bucket.u);
  if (entries.length > 500) {
    entries.sort((a, b) => (Number(b[1]) || 0) - (Number(a[1]) || 0));
    bucket = { g: bucket.g, u: Object.fromEntries(entries.slice(0, 500)) };
  }
  if (env.DEMO_QUOTA_KV) {
    await env.DEMO_QUOTA_KV.put(dayKey, JSON.stringify(bucket), { expirationTtl: KV_TTL_SECONDS });
    return;
  }
  memoryBuckets.set(dayKey, bucket);
}

function buildDemoSetCookieHeader(request: Request, token: string): string {
  const isHttps = (() => {
    try {
      return new URL(request.url).protocol === 'https:';
    } catch {
      return true;
    }
  })();
  return `${DEMO_COOKIE_NAME}=${token}; Path=/; Max-Age=${KV_TTL_SECONDS}; HttpOnly; SameSite=${
    isHttps ? 'None; Secure' : 'Lax'
  }`;
}

async function resolveQuotaKeys(request: Request, env: WorkerEnv, nowMs: number) {
  const dateKey = getUtcDateKey(nowMs);
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const salt = env.DEMO_IP_SALT || 'voidcat-demo-v1';
  const ipHash = await hashQuotaIdentifier('ip', ip, salt, dateKey);

  // Dual-bucket anti-abuse: signed HttpOnly cookie survives IP/VPN switches,
  // while hashed IP survives clearing localStorage / IndexedDB / app resets.
  const rawToken = extractCookieValue(request.headers.get('Cookie'), DEMO_COOKIE_NAME);
  let cookieId = await verifySignedDemoCookieToken(rawToken, salt);
  let setCookieHeader: string | null = null;
  if (!cookieId) {
    const minted = await createSignedDemoCookieToken(salt);
    cookieId = minted.id;
    setCookieHeader = buildDemoSetCookieHeader(request, minted.token);
  }
  const cookieHash = await hashQuotaIdentifier('ck', cookieId, salt, dateKey);
  return {
    dateKey,
    dayKey: `demo:day:${dateKey}`,
    ipHash,
    cookieHash,
    setCookieHeader,
  };
}

async function handleDemoStatus(request: Request, env: WorkerEnv): Promise<Response> {
  const nowMs = Date.now();
  const cfg = resolveDemoConfig(env);
  const storageBackend = getQuotaStorageBackend(env);
  const kvBound = storageBackend !== 'memory';

  const cors = buildCorsHeaders(request);
  if (!cfg.enabled) {
    return apiJson(
      {
        enabled: false,
        kvBound,
        storageBackend,
        provider: cfg.provider,
        model: cfg.model,
        globalLimit: cfg.globalLimit,
        globalRemaining: 0,
        userLimit: cfg.userLimit,
        userRemaining: 0,
        resetsAtUtc: evaluateDemoQuota({
          globalCount: 0,
          userCount: 0,
          globalLimit: cfg.globalLimit,
          userLimit: cfg.userLimit,
          nowMs,
        }).resetsAtUtc,
      },
      200,
      cors
    );
  }

  const { dayKey, ipHash, cookieHash, setCookieHeader } = await resolveQuotaKeys(request, env, nowMs);
  let globalCount: number;
  let userCount: number;
  if (storageBackend === 'durable_object') {
    const counts = await readQuotaCountsFromDO(env, dayKey, ipHash, cookieHash);
    globalCount = counts.g;
    userCount = Math.max(counts.ipCount, counts.cookieCount);
  } else {
    const bucket = await readDailyBucket(env, dayKey);
    globalCount = bucket.g;
    userCount = Math.max(Number(bucket.u[ipHash] ?? 0) || 0, Number(bucket.u[cookieHash] ?? 0) || 0);
  }
  const quota = evaluateDemoQuota({
    globalCount,
    userCount,
    globalLimit: cfg.globalLimit,
    userLimit: cfg.userLimit,
    nowMs,
  });

  return apiJson(
    {
      enabled: true,
      kvBound,
      storageBackend,
      kvWriteWarning: storageBackend === 'kv' && cfg.globalLimit > 900,
      provider: cfg.provider,
      model: cfg.model,
      globalLimit: cfg.globalLimit,
      globalRemaining: quota.globalRemaining,
      userLimit: cfg.userLimit,
      userRemaining: quota.userRemaining,
      resetsAtUtc: quota.resetsAtUtc,
    },
    200,
    setCookieHeader ? { ...cors, 'Set-Cookie': setCookieHeader } : cors
  );
}

async function callCloudflareWorkersAi(params: {
  ai: WorkersAiLike;
  model: string;
  systemInstruction: string;
  userPrompt: string;
}): Promise<{ ok: true; text: string } | { ok: false; status: number; message: string }> {
  const messages: Array<{ role: string; content: string }> = [];
  if (params.systemInstruction.trim()) {
    messages.push({ role: 'system', content: params.systemInstruction });
  }
  messages.push({ role: 'user', content: params.userPrompt });

  const extractText = (raw: unknown): string => {
    const stripThink = (s: string) => s.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    if (typeof raw === 'string') return stripThink(raw);
    const obj = raw as Record<string, any> | null;
    if (!obj) return '';
    if (typeof obj.response === 'string') {
      const s = stripThink(obj.response);
      if (s) return s;
    }
    if (typeof obj.result?.response === 'string') {
      const s = stripThink(obj.result.response);
      if (s) return s;
    }
    if (obj.response && typeof obj.response === 'object') return JSON.stringify(obj.response);
    const choice = obj.choices?.[0]?.message?.content;
    if (typeof choice === 'string') return stripThink(choice);
    if (Array.isArray(choice)) {
      const joined = choice
        .map((c: { type?: string; text?: string }) => (c?.type === 'thinking' ? '' : c?.text ?? ''))
        .join('');
      return stripThink(joined);
    }
    return '';
  };

  try {
    let output: unknown;
    try {
      output = await params.ai.run(params.model, {
        messages,
        max_tokens: 4096,
        response_format: { type: 'json_object' },
      });
    } catch {
      // Fallback for Workers AI models that do not accept response_format json_object
      output = await params.ai.run(params.model, {
        messages,
        max_tokens: 4096,
      });
    }
    const text = extractText(output);
    return { ok: true, text };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Workers AI inference error';
    const isQuota = /neuron|quota|limit|429/i.test(msg);
    return { ok: false, status: isQuota ? 429 : 502, message: isQuota ? 'DEMO_QUOTA_EXCEEDED' : msg.slice(0, 300) };
  }
}

async function callGeminiDemo(params: {
  apiKey: string;
  baseUrl: string;
  model: string;
  systemInstruction: string;
  userPrompt: string;
}): Promise<{ ok: true; text: string } | { ok: false; status: number; message: string }> {
  const cleanModel = params.model.replace(/^models\//i, '');
  const root = (params.baseUrl || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
  const endpoint = /\/v1(?:beta)?$/i.test(root)
    ? `${root}/models/${encodeURIComponent(cleanModel)}:generateContent`
    : `${root}/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent`;

  const sendOnce = async (useJsonMime: boolean) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DEMO_TIMEOUT_MS);
    try {
      const payload: Record<string, unknown> = {
        contents: [{ role: 'user', parts: [{ text: params.userPrompt }] }],
        generationConfig: {
          maxOutputTokens: 16384,
          ...(useJsonMime ? { responseMimeType: 'application/json' } : {}),
        },
      };
      if (params.systemInstruction.trim()) {
        payload.systemInstruction = { parts: [{ text: params.systemInstruction }] };
      }
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': params.apiKey,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => ({}))) as Record<string, any>;
      return { res, body };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    const isGemma = /gemma/i.test(cleanModel);
    let attempt = await sendOnce(!isGemma);
    if (attempt.res.status === 400 && !isGemma) {
      attempt = await sendOnce(false);
    }
    if (!attempt.res.ok) {
      const rawMsg =
        attempt.body?.error?.message ||
        (typeof attempt.body?.error === 'string' ? attempt.body.error : '') ||
        `HTTP ${attempt.res.status}`;
      return { ok: false, status: attempt.res.status, message: redactSecret(String(rawMsg), params.apiKey) };
    }
    const parts = attempt.body?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return { ok: true, text: '' };
    const nonThought = parts.filter((p: { thought?: boolean }) => !p?.thought);
    const source = nonThought.length > 0 ? nonThought : parts;
    const text = source.map((p: { text?: string }) => p?.text ?? '').join('').trim();
    return { ok: true, text };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      message: isAbort ? 'Demo AI request timed out' : 'Demo AI upstream unreachable',
    };
  }
}

function buildOpenAIChatEndpoint(baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(clean)) return clean;
  if (/\/v\d+$/i.test(clean)) return `${clean}/chat/completions`;
  return `${clean}/v1/chat/completions`;
}

async function callOpenAICompatibleDemo(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemInstruction: string;
  userPrompt: string;
}): Promise<{ ok: true; text: string } | { ok: false; status: number; message: string }> {
  const endpoint = buildOpenAIChatEndpoint(params.baseUrl);
  const sendOnce = async (useJsonFormat: boolean) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DEMO_TIMEOUT_MS);
    try {
      const messages: Array<{ role: string; content: string }> = [];
      if (params.systemInstruction.trim()) {
        messages.push({ role: 'system', content: params.systemInstruction });
      }
      messages.push({ role: 'user', content: params.userPrompt });
      const payload: Record<string, unknown> = {
        model: params.model,
        messages,
        max_tokens: 4096,
        ...(useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
      };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => ({}))) as Record<string, any>;
      return { res, body };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    let attempt = await sendOnce(true);
    if (attempt.res.status === 400) {
      attempt = await sendOnce(false);
    }
    if (!attempt.res.ok) {
      const rawMsg =
        attempt.body?.error?.message ||
        (typeof attempt.body?.error === 'string' ? attempt.body.error : '') ||
        `HTTP ${attempt.res.status}`;
      return { ok: false, status: attempt.res.status, message: redactSecret(String(rawMsg), params.apiKey) };
    }
    const text = String(attempt.body?.choices?.[0]?.message?.content ?? '').trim();
    return { ok: true, text };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      message: isAbort ? 'Demo AI request timed out' : 'Demo AI upstream unreachable',
    };
  }
}

async function callAnthropicDemo(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemInstruction: string;
  userPrompt: string;
}): Promise<{ ok: true; text: string } | { ok: false; status: number; message: string }> {
  const root = (params.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '');
  const endpoint = /\/v1\/messages$/i.test(root)
    ? root
    : /\/v1$/i.test(root)
      ? `${root}/messages`
      : `${root}/v1/messages`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEMO_TIMEOUT_MS);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': params.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: params.model,
        max_tokens: 4096,
        ...(params.systemInstruction.trim() ? { system: params.systemInstruction } : {}),
        messages: [{ role: 'user', content: params.userPrompt }],
      }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, any>;
    if (!res.ok) {
      const rawMsg =
        body?.error?.message ||
        (typeof body?.error === 'string' ? body.error : '') ||
        `HTTP ${res.status}`;
      return { ok: false, status: res.status, message: redactSecret(String(rawMsg), params.apiKey) };
    }
    const text = Array.isArray(body?.content)
      ? body.content.map((c: { text?: string }) => c?.text ?? '').join('\n').trim()
      : '';
    return { ok: true, text };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      message: isAbort ? 'Demo AI request timed out' : 'Demo AI upstream unreachable',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function handleDemoDispatch(request: Request, env: WorkerEnv): Promise<Response> {
  const cors = buildCorsHeaders(request);
  const cfg = resolveDemoConfig(env);
  if (!cfg.enabled) {
    return apiJson(
      {
        error: 'DEMO_DISABLED',
        message: 'Demo AI is not configured on this deployment. Add your own API key in Settings.',
      },
      503,
      cors
    );
  }

  const contentLen = Number.parseInt(request.headers.get('content-length') || '0', 10);
  if (contentLen > MAX_BODY_BYTES) {
    return apiJson({ error: 'PAYLOAD_TOO_LARGE', message: 'Request body exceeds demo limit.' }, 413);
  }

  const rawText = await request.text();
  if (rawText.length > MAX_BODY_BYTES) {
    return apiJson({ error: 'PAYLOAD_TOO_LARGE', message: 'Request body exceeds demo limit.' }, 413);
  }

  let parsed: { systemInstruction?: unknown; userPrompt?: unknown };
  try {
    parsed = JSON.parse(rawText) as { systemInstruction?: unknown; userPrompt?: unknown };
  } catch {
    return apiJson({ error: 'INVALID_JSON', message: 'Invalid JSON request body.' }, 400);
  }

  const userPrompt = typeof parsed.userPrompt === 'string' ? parsed.userPrompt.trim() : '';
  const systemInstruction =
    typeof parsed.systemInstruction === 'string' ? parsed.systemInstruction : '';
  if (!userPrompt) {
    return apiJson({ error: 'MISSING_PROMPT', message: 'userPrompt is required.' }, 400);
  }

  const nowMs = Date.now();
  const { dayKey, ipHash, cookieHash, setCookieHeader } = await resolveQuotaKeys(request, env, nowMs);
  const storageBackend = getQuotaStorageBackend(env);
  const respHeaders: Record<string, string> = {
    ...cors,
    ...(setCookieHeader ? { 'Set-Cookie': setCookieHeader } : {}),
  };

  const resetMeta = evaluateDemoQuota({
    globalCount: 0,
    userCount: 0,
    globalLimit: cfg.globalLimit,
    userLimit: cfg.userLimit,
    nowMs,
  });

  const ipInflightKey = `${dayKey}|${ipHash}`;
  const cookieInflightKey = `${dayKey}|${cookieHash}`;
  let reservedInDO = false;
  let finalGlobalCount = 0;
  let finalUserCount = 0;

  if (storageBackend === 'durable_object') {
    let reservation: QuotaReserveResult;
    try {
      reservation = await reserveQuotaSlotInDO(env, {
        dayKey,
        ipHash,
        cookieHash,
        globalLimit: cfg.globalLimit,
        userLimit: cfg.userLimit,
      });
    } catch {
      return apiJson(
        {
          error: 'DEMO_QUOTA_UNAVAILABLE',
          message: 'Demo quota service is temporarily unavailable. Please try again in a moment.',
        },
        503,
        respHeaders
      );
    }
    if (!reservation.allowed) {
      return apiJson(
        {
          error: 'DEMO_QUOTA_EXCEEDED',
          scope: reservation.scope,
          message:
            reservation.scope === 'global'
              ? 'Demo daily quota exceeded globally. Add your own free API key in Settings to continue.'
              : 'Demo daily quota exceeded for your device today. Add your own free API key in Settings to continue.',
          resetsAtUtc: resetMeta.resetsAtUtc,
          globalLimit: cfg.globalLimit,
          userLimit: cfg.userLimit,
        },
        429,
        { ...respHeaders, 'Retry-After': String(resetMeta.retryAfterSeconds) }
      );
    }
    reservedInDO = true;
    finalGlobalCount = reservation.g;
    finalUserCount = Math.max(reservation.ipCount, reservation.cookieCount);
  } else {
    const bucket = await readDailyBucket(env, dayKey);
    const globalCount = bucket.g + getInflight(inflightGlobal, dayKey);
    const ipCount = (Number(bucket.u[ipHash] ?? 0) || 0) + getInflight(inflightPerKey, ipInflightKey);
    const cookieCount = (Number(bucket.u[cookieHash] ?? 0) || 0) + getInflight(inflightPerKey, cookieInflightKey);
    const userCount = Math.max(ipCount, cookieCount);
    const quota = evaluateDemoQuota({
      globalCount,
      userCount,
      globalLimit: cfg.globalLimit,
      userLimit: cfg.userLimit,
      nowMs,
    });

    if (!quota.allowed) {
      return apiJson(
        {
          error: 'DEMO_QUOTA_EXCEEDED',
          scope: quota.scope,
          message:
            quota.scope === 'global'
              ? 'Demo daily quota exceeded globally. Add your own free API key in Settings to continue.'
              : 'Demo daily quota exceeded for your device today. Add your own free API key in Settings to continue.',
          resetsAtUtc: quota.resetsAtUtc,
          globalLimit: cfg.globalLimit,
          userLimit: cfg.userLimit,
        },
        429,
        { ...respHeaders, 'Retry-After': String(quota.retryAfterSeconds) }
      );
    }
    addInflight(inflightGlobal, dayKey, 1);
    addInflight(inflightPerKey, ipInflightKey, 1);
    addInflight(inflightPerKey, cookieInflightKey, 1);
  }

  let result: { ok: true; text: string } | { ok: false; status: number; message: string };
  let releasedDO = false;
  const releaseIfNeeded = async () => {
    if (reservedInDO && !releasedDO) {
      releasedDO = true;
      await releaseQuotaSlotInDO(env, dayKey, ipHash, cookieHash).catch(() => {});
    }
  };

  try {
    if (cfg.provider === 'cloudflare_ai' && env.AI) {
      result = await callCloudflareWorkersAi({
        ai: env.AI,
        model: cfg.model,
        systemInstruction,
        userPrompt,
      });
    } else if (cfg.provider === 'openai_compatible') {
      result = await callOpenAICompatibleDemo({
        baseUrl: cfg.baseUrl,
        apiKey: cfg.apiKey,
        model: cfg.model,
        systemInstruction,
        userPrompt,
      });
    } else if (cfg.provider === 'anthropic') {
      result = await callAnthropicDemo({
        baseUrl: cfg.baseUrl,
        apiKey: cfg.apiKey,
        model: cfg.model,
        systemInstruction,
        userPrompt,
      });
    } else {
      result = await callGeminiDemo({
        apiKey: cfg.apiKey,
        baseUrl: cfg.baseUrl,
        model: cfg.model,
        systemInstruction,
        userPrompt,
      });
    }
  } catch (err) {
    await releaseIfNeeded();
    throw err;
  } finally {
    if (!reservedInDO) {
      addInflight(inflightGlobal, dayKey, -1);
      addInflight(inflightPerKey, ipInflightKey, -1);
      addInflight(inflightPerKey, cookieInflightKey, -1);
    }
  }

  if (result.ok && !result.text.trim()) {
    await releaseIfNeeded();
    return apiJson(
      {
        error: 'DEMO_EMPTY_RESPONSE',
        message: 'Demo AI returned an empty reply. Your daily quota was refunded; please try again.',
      },
      502,
      respHeaders
    );
  }

  if (!result.ok) {
    if (result.status >= 500 || result.status === 410 || result.status === 404) {
      await releaseIfNeeded();
    }
    if (result.message === 'DEMO_QUOTA_EXCEEDED' || result.status === 429) {
      return apiJson(
        {
          error: 'DEMO_QUOTA_EXCEEDED',
          scope: 'global',
          message: 'Demo daily quota exceeded. Add your own free API key in Settings to continue.',
          resetsAtUtc: resetMeta.resetsAtUtc,
        },
        429,
        { ...respHeaders, 'Retry-After': String(resetMeta.retryAfterSeconds) }
      );
    }
    return apiJson(
      {
        error: 'DEMO_UPSTREAM_ERROR',
        message: result.message,
      },
      result.status,
      respHeaders
    );
  }

  if (!reservedInDO) {
    // Re-read fresh bucket right before persisting in the non-DO KV/memory fallback.
    const latestBucket = await readDailyBucket(env, dayKey);
    const nextGlobalCount = latestBucket.g + 1;
    const nextIpCount = (Number(latestBucket.u[ipHash] ?? 0) || 0) + 1;
    const nextCookieCount = (Number(latestBucket.u[cookieHash] ?? 0) || 0) + 1;
    await writeDailyBucket(env, dayKey, {
      g: nextGlobalCount,
      u: {
        ...latestBucket.u,
        [ipHash]: nextIpCount,
        [cookieHash]: nextCookieCount,
      },
    });
    finalGlobalCount = nextGlobalCount;
    finalUserCount = Math.max(nextIpCount, nextCookieCount);
  }

  return apiJson(
    {
      text: result.text,
      demo: {
        kvBound: storageBackend !== 'memory',
        storageBackend,
        provider: cfg.provider,
        model: cfg.model,
        globalLimit: cfg.globalLimit,
        globalRemaining: Math.max(0, cfg.globalLimit - finalGlobalCount),
        userLimit: cfg.userLimit,
        userRemaining: Math.max(0, cfg.userLimit - finalUserCount),
        resetsAtUtc: resetMeta.resetsAtUtc,
      },
    },
    200,
    respHeaders
  );
}

const memoryEitaaWelcomed = new Set<string>();

async function handleEitaaAuth(request: Request, env: WorkerEnv): Promise<Response> {
  const cors = buildCorsHeaders(request);
  const botToken = (env.EITAA_BOT_TOKEN || '').trim();
  if (!botToken) {
    return apiJson(
      { ok: false, configured: false, message: 'EITAA_BOT_TOKEN is not configured yet.' },
      200,
      cors
    );
  }
  const raw = await request.text();
  if (raw.length > 16 * 1024) {
    return apiJson({ ok: false, error: 'PAYLOAD_TOO_LARGE' }, 413, cors);
  }
  let parsed: { initData?: unknown };
  try {
    parsed = JSON.parse(raw) as { initData?: unknown };
  } catch {
    return apiJson({ ok: false, error: 'INVALID_JSON' }, 400, cors);
  }
  const initData = typeof parsed.initData === 'string' ? parsed.initData : '';
  const verified = await verifyEitaaInitData(initData, botToken);
  if (!verified.ok) {
    return apiJson({ ok: false, error: verified.reason }, 401, cors);
  }

  let welcomeSent = false;
  if (verified.user.allowsWriteToPm) {
    const uid = String(verified.user.id);
    let shouldSend = false;
    const stub = getDemoQuotaStub(env);
    if (stub) {
      const claimRes = await stub
        .fetch(
          new Request('https://demo-quota.internal/eitaa/claim-welcome', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: uid, nowMs: Date.now() }),
          })
        )
        .catch(() => null);
      if (claimRes?.ok) {
        const claimBody = (await claimRes.json().catch(() => ({}))) as { shouldSend?: boolean };
        shouldSend = Boolean(claimBody.shouldSend);
      }
    } else if (!memoryEitaaWelcomed.has(uid)) {
      memoryEitaaWelcomed.add(uid);
      shouldSend = true;
    }
    if (shouldSend) {
      const sendRes = await sendEitaaWelcomeMessage(
        botToken,
        verified.user.id,
        buildEitaaWelcomeMessage(verified.user.firstName)
      );
      welcomeSent = sendRes.ok;
    }
  }

  return apiJson(
    {
      ok: true,
      user: {
        id: verified.user.id,
        firstName: verified.user.firstName,
      },
      welcomeSent,
    },
    200,
    cors
  );
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (
      (url.pathname === '/api/demo/status' ||
        url.pathname === '/api/demo/dispatch' ||
        url.pathname === '/api/eitaa/auth') &&
      request.method === 'OPTIONS'
    ) {
      return new Response(null, { status: 204, headers: buildCorsHeaders(request) });
    }
    if (url.pathname === '/api/demo/status' && request.method === 'GET') {
      return handleDemoStatus(request, env);
    }
    if (url.pathname === '/api/demo/dispatch' && request.method === 'POST') {
      return handleDemoDispatch(request, env);
    }
    if (url.pathname === '/api/eitaa/auth' && request.method === 'POST') {
      return handleEitaaAuth(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
