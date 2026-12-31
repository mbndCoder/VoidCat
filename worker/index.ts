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

export type DemoProviderKind = 'cloudflare_ai' | 'gemini' | 'openai_compatible' | 'anthropic';

export interface WorkerEnv {
  ASSETS: AssetsLike;
  AI?: WorkersAiLike;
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

// Isolate-local fallback when DEMO_QUOTA_KV is not yet bound in Cloudflare Dashboard.
const memoryBuckets = new Map<string, DailyQuotaBucket>();

const ALLOWED_CORS_ORIGINS = new Set([
  'https://voidcat.mbnd.ir',
  'https://voidcat.mbnd-coder.workers.dev',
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
  // Cap map size to keep KV payload compact even under bot sprays
  const entries = Object.entries(bucket.u);
  if (entries.length > 500) {
    bucket = { g: bucket.g, u: Object.fromEntries(entries.slice(-500)) };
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
  const kvBound = Boolean(env.DEMO_QUOTA_KV);

  const cors = buildCorsHeaders(request);
  if (!cfg.enabled) {
    return apiJson(
      {
        enabled: false,
        kvBound,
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
  const bucket = await readDailyBucket(env, dayKey);
  const globalCount = bucket.g;
  const userCount = Math.max(Number(bucket.u[ipHash] ?? 0) || 0, Number(bucket.u[cookieHash] ?? 0) || 0);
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
      kvWriteWarning: kvBound && cfg.globalLimit > 900,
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
    if (typeof obj.response === 'string') return stripThink(obj.response);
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
  const bucket = await readDailyBucket(env, dayKey);
  const globalCount = bucket.g;
  const ipCount = Number(bucket.u[ipHash] ?? 0) || 0;
  const cookieCount = Number(bucket.u[cookieHash] ?? 0) || 0;
  const userCount = Math.max(ipCount, cookieCount);
  const quota = evaluateDemoQuota({
    globalCount,
    userCount,
    globalLimit: cfg.globalLimit,
    userLimit: cfg.userLimit,
    nowMs,
  });

  const respHeaders: Record<string, string> = {
    ...cors,
    ...(setCookieHeader ? { 'Set-Cookie': setCookieHeader } : {}),
  };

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

  // Single KV write per dispatch halves free-tier KV write consumption (1,000 writes/day limit)
  const nextBucket: DailyQuotaBucket = {
    g: globalCount + 1,
    u: {
      ...bucket.u,
      [ipHash]: ipCount + 1,
      [cookieHash]: cookieCount + 1,
    },
  };
  await writeDailyBucket(env, dayKey, nextBucket);

  let result: { ok: true; text: string } | { ok: false; status: number; message: string };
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

  if (!result.ok) {
    // Refund quota on upstream provider failure (5xx, deprecated 410, missing model 404) so users never lose turns to server errors.
    if (result.status >= 500 || result.status === 410 || result.status === 404) {
      await writeDailyBucket(env, dayKey, bucket);
    }
    if (result.message === 'DEMO_QUOTA_EXCEEDED' || result.status === 429) {
      return apiJson(
        {
          error: 'DEMO_QUOTA_EXCEEDED',
          scope: 'global',
          message: 'Demo daily quota exceeded. Add your own free API key in Settings to continue.',
          resetsAtUtc: quota.resetsAtUtc,
        },
        429,
        { ...respHeaders, 'Retry-After': String(quota.retryAfterSeconds) }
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

  return apiJson(
    {
      text: result.text,
      demo: {
        kvBound: Boolean(env.DEMO_QUOTA_KV),
        provider: cfg.provider,
        model: cfg.model,
        globalLimit: cfg.globalLimit,
        globalRemaining: Math.max(0, cfg.globalLimit - (globalCount + 1)),
        userLimit: cfg.userLimit,
        userRemaining: Math.max(0, cfg.userLimit - (userCount + 1)),
        resetsAtUtc: quota.resetsAtUtc,
      },
    },
    200,
    respHeaders
  );
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if ((url.pathname === '/api/demo/status' || url.pathname === '/api/demo/dispatch') && request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: buildCorsHeaders(request) });
    }
    if (url.pathname === '/api/demo/status' && request.method === 'GET') {
      return handleDemoStatus(request, env);
    }
    if (url.pathname === '/api/demo/dispatch' && request.method === 'POST') {
      return handleDemoDispatch(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
