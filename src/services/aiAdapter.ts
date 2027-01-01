import type { AppSettings } from '../types/voidcat';
import { isPrivateOrLanHost } from '../core/logic';
import { extractStrictJsonObject } from '../core/masterPrompt';

export type AIErrorKind =
  | 'missing_api_key'
  | 'invalid_api_key'
  | 'model'
  | 'demo_quota_exceeded'
  | 'quota_or_rate_limit'
  | 'server_error'
  | 'network_timeout'
  | 'auth_or_quota'
  | 'invalid_json'
  | 'offline'
  | 'cancelled'
  | 'unknown';

export interface AIInvokeResult<T> {
  ok: boolean;
  data?: T;
  errorKind?: AIErrorKind;
  errorMessage?: string;
}

export function classifyAiHttpError(
  status: number | undefined,
  rawMessage: string,
  isDemo?: boolean
): AIErrorKind {
  const msg = (rawMessage || '').toLowerCase();
  if (
    isDemo !== false &&
    (msg.includes('demo_quota_exceeded') || msg.includes('demo daily quota'))
  ) {
    return 'demo_quota_exceeded';
  }
  if (
    msg.includes('no_server_key') ||
    msg.includes('api key required') ||
    msg.includes('missing api key') ||
    msg.includes('no api key') ||
    msg.includes('no ai key')
  ) {
    return 'missing_api_key';
  }
  if (
    status === 404 ||
    msg.includes('model not found') ||
    msg.includes('model is not found') ||
    msg.includes('unknown model') ||
    msg.includes('invalid model') ||
    msg.includes('model does not exist') ||
    msg.includes('is not supported for generatecontent') ||
    msg.includes('model is not available')
  ) {
    return 'model';
  }
  if (
    status === 429 ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('resource_exhausted') ||
    msg.includes('too many requests') ||
    msg.includes('billing')
  ) {
    return 'quota_or_rate_limit';
  }
  if (
    status === 401 ||
    status === 403 ||
    msg.includes('api_key_invalid') ||
    msg.includes('invalid api key') ||
    msg.includes('incorrect api key') ||
    msg.includes('unauthorized') ||
    msg.includes('permission') ||
    msg.includes('location is not supported')
  ) {
    return 'invalid_api_key';
  }
  if (typeof status === 'number' && status >= 500) {
    return 'server_error';
  }
  if (
    msg.includes('timeout') ||
    msg.includes('abort') ||
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('unreachable')
  ) {
    return 'network_timeout';
  }
  return status ? 'server_error' : 'network_timeout';
}

export const FAST_PING_TIMEOUT_MS = 35_000;
export const INFERENCE_TIMEOUT_MS = 75_000;
export const DEMO_REQUEST_TIMEOUT_MS = 130_000;

interface AIRequestOptions {
  timeoutMs?: number;
  maxNetworkRetries?: number;
  maxJsonRepairs?: number;
  singleModelOnly?: boolean;
  ignoreNavigatorOnLine?: boolean;
  signal?: AbortSignal;
}

const DAILY_OR_BILLING_QUOTA_PATTERN =
  /(daily|per[\s_-]*day|\brpd\b|billing|insufficient_quota|exceeded your current quota|plan and billing|quota exceeded for quota metric)/i;

export function parseRetryAfterMs(
  retryAfterHeader: string | null | undefined,
  rawMessage?: string | null
): number | null {
  const header = (retryAfterHeader || '').trim();
  if (header) {
    if (/^\d+(?:\.\d+)?$/.test(header)) {
      const sec = Number.parseFloat(header);
      if (Number.isFinite(sec) && sec >= 0) return Math.round(sec * 1000);
    }
    const parsedDate = Date.parse(header);
    if (Number.isFinite(parsedDate)) {
      return Math.max(0, parsedDate - Date.now());
    }
  }
  const msg = rawMessage || '';
  const match = msg.match(/(?:retry|try again)\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|sec|seconds?|m|min|minutes?|h|hr|hours?)/i);
  if (match) {
    const val = Number.parseFloat(match[1]);
    const unit = match[2].toLowerCase();
    if (Number.isFinite(val) && val >= 0) {
      if (unit.startsWith('ms')) return Math.round(val);
      if (unit.startsWith('h')) return Math.round(val * 3_600_000);
      if (unit.startsWith('m')) return Math.round(val * 60_000);
      return Math.round(val * 1000);
    }
  }
  return null;
}

export function isRetryableRateLimitError(
  status: number | undefined,
  rawMessage: string,
  retryAfterMs?: number | null
): boolean {
  if (status !== 429 && !/rate\s*limit|too many requests|resource_exhausted/i.test(rawMessage || '')) {
    return false;
  }
  if (DAILY_OR_BILLING_QUOTA_PATTERN.test(rawMessage || '')) {
    return false;
  }
  if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs > 18_000) {
    return false;
  }
  return true;
}

export function isRetryableAiErrorKind(kind: AIErrorKind, status?: number): boolean {
  if (
    kind === 'missing_api_key' ||
    kind === 'invalid_api_key' ||
    kind === 'offline' ||
    kind === 'cancelled'
  ) {
    return false;
  }
  if (typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429) {
    return false;
  }
  return kind === 'network_timeout' || kind === 'server_error' || status === 408 || status === 502 || status === 503 || status === 504;
}

function sleepCancellable(
  delayMs: number,
  expectedEpoch: number,
  externalSignal?: AbortSignal
): Promise<void> {
  const safeMs = Math.max(0, Math.round(delayMs));
  return new Promise((resolve, reject) => {
    if (expectedEpoch !== aiCancelEpoch || externalSignal?.aborted) {
      reject(Object.assign(new Error('Request cancelled by user'), { name: 'UserCancelledError', status: 499 }));
      return;
    }
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      cancelWaiters.delete(onCancel);
      if (externalSignal) externalSignal.removeEventListener('abort', onCancel);
    };
    const onCancel = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(Object.assign(new Error('Request cancelled by user'), { name: 'UserCancelledError', status: 499 }));
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    }, safeMs);
    cancelWaiters.add(onCancel);
    if (externalSignal) {
      externalSignal.addEventListener('abort', onCancel, { once: true });
    }
  });
}

function sleepBackoff(attemptIndex: number, expectedEpoch: number, externalSignal?: AbortSignal): Promise<void> {
  const isBrowser = typeof window !== 'undefined';
  const delayMs = isBrowser ? (attemptIndex === 0 ? 700 : 1200) : 25;
  return sleepCancellable(delayMs, expectedEpoch, externalSignal);
}

let qaSimulatedFailure: AIErrorKind | null = null;

export function setQaSimulatedFailure(kind: AIErrorKind | null): void {
  qaSimulatedFailure = kind;
}

export function getQaSimulatedFailure(): AIErrorKind | null {
  return qaSimulatedFailure;
}

export function normalizeCustomBaseUrl(rawBaseUrl: string): string {
  const clean = (rawBaseUrl || '').trim();
  if (!clean || clean === '/api/ai/dispatch') return '';
  if (clean.startsWith('/')) return clean;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(clean)) return clean;
  if (/^(localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[0-1])\.|\[::1\]|0\.0\.0\.0)/i.test(clean)) {
    return `http://${clean}`;
  }
  return `https://${clean}`;
}

export function buildOpenAIEndpoint(rawBaseUrl: string): string {
  const clean = (normalizeCustomBaseUrl(rawBaseUrl) || 'https://api.openai.com').replace(/\/+$/, '');
  if (clean.endsWith('/chat/completions')) return clean;
  if (/\/v\d+$/.test(clean) || clean.endsWith('/api/v1') || clean.endsWith('/openai')) {
    return `${clean}/chat/completions`;
  }
  return `${clean}/v1/chat/completions`;
}

export function buildAnthropicEndpoint(rawBaseUrl: string): string {
  const clean = (normalizeCustomBaseUrl(rawBaseUrl) || 'https://api.anthropic.com').replace(/\/+$/, '');
  if (clean.endsWith('/messages')) return clean;
  if (/\/v\d+$/.test(clean)) {
    return `${clean}/messages`;
  }
  return `${clean}/v1/messages`;
}

export function isExplicitOpenAICompatPath(rawBaseUrl: string): boolean {
  const clean = (rawBaseUrl || '').trim().replace(/\/+$/, '');
  if (!clean) return false;
  return /\/chat\/completions$/i.test(clean) || /\/openai(?:\/v\d+)?$/i.test(clean);
}

const activeAiControllers = new Set<AbortController>();
const userCancelledControllers = new WeakSet<AbortController>();
const cancelWaiters = new Set<() => void>();
let aiCancelEpoch = 0;

export function getAiCancelEpoch(): number {
  return aiCancelEpoch;
}

export function cancelActiveAiRequests(): void {
  aiCancelEpoch += 1;
  activeAiControllers.forEach((ctrl) => {
    userCancelledControllers.add(ctrl);
    try {
      ctrl.abort();
    } catch {
      // ignore
    }
  });
  activeAiControllers.clear();
  cancelWaiters.forEach((wake) => wake());
  cancelWaiters.clear();
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number = INFERENCE_TIMEOUT_MS,
  externalSignal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  activeAiControllers.add(controller);
  const onExternalAbort = () => {
    userCancelledControllers.add(controller);
    try {
      controller.abort(externalSignal?.reason);
    } catch {
      // ignore
    }
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      activeAiControllers.delete(controller);
      throw Object.assign(new Error('Request cancelled by user'), {
        name: 'UserCancelledError',
        status: 499,
      });
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => {
    controller.abort(new DOMException('timeout', 'AbortError'));
  }, timeoutMs);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (userCancelledControllers.has(controller) || externalSignal?.aborted) {
      throw Object.assign(new Error('Request cancelled by user'), {
        name: 'UserCancelledError',
        status: 499,
      });
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
    activeAiControllers.delete(controller);
  }
}

export function isNativeOrEmbeddedClient(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
    __TAURI__?: unknown;
    __TAURI_INTERNALS__?: unknown;
  };
  if (w.Capacitor?.isNativePlatform?.()) return true;
  if (w.__TAURI__ || w.__TAURI_INTERNALS__) return true;
  const proto = window.location?.protocol ?? '';
  return proto === 'capacitor:' || proto === 'file:' || proto === 'tauri:' || proto === 'app:';
}

export function buildClientGeminiRestUrl(rawBaseUrl: string, model: string): string {
  const cleanModel = (model || 'gemini-flash-latest').trim().replace(/^models\//i, '');
  let base = normalizeCustomBaseUrl(rawBaseUrl) || 'https://generativelanguage.googleapis.com';
  base = base.replace(/\/+$/, '');
  if (/\/models\/[^/]+:generateContent$/i.test(base)) {
    return base;
  }
  if (/\/v1beta$/i.test(base) || /\/v1$/i.test(base)) {
    return `${base}/models/${encodeURIComponent(cleanModel)}:generateContent`;
  }
  return `${base}/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent`;
}

export async function invokeGeminiClientDirectRest(
  params: {
    baseUrl: string;
    model: string;
    apiKey: string;
    systemInstruction: string;
    userPrompt: string;
  },
  options?: AIRequestOptions
): Promise<{ status: number; text: string }> {
  const apiKey = (params.apiKey || '').trim();
  const baseUrl = normalizeCustomBaseUrl(params.baseUrl || '');
  const isLan = baseUrl ? isPrivateOrLanHost(baseUrl) : false;
  if (!apiKey && !isLan && (!baseUrl || /googleapis\.com/i.test(baseUrl))) {
    throw Object.assign(new Error('API key required'), { status: 401 });
  }

  const requestedModel = (params.model || '').trim() || 'gemini-flash-latest';
  const candidateModels = options?.singleModelOnly
    ? [requestedModel]
    : Array.from(
        new Set([requestedModel, 'gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-3.5-flash-lite'])
      );

  const sendAttempt = async (
    targetModel: string,
    opts: { useJsonMime: boolean; useMaxTokens: boolean; foldSystemIntoPrompt: boolean; authViaQuery: boolean }
  ) => {
    let endpoint = buildClientGeminiRestUrl(baseUrl, targetModel);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) {
      if (opts.authViaQuery) {
        const sep = endpoint.includes('?') ? '&' : '?';
        endpoint = `${endpoint}${sep}key=${encodeURIComponent(apiKey)}`;
      } else {
        headers['x-goog-api-key'] = apiKey;
      }
    }

    const payload: Record<string, unknown> = opts.foldSystemIntoPrompt
      ? {
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `${params.systemInstruction}\n\n---\nUSER INPUT:\n${params.userPrompt}`,
                },
              ],
            },
          ],
        }
      : {
          systemInstruction: { parts: [{ text: params.systemInstruction }] },
          contents: [{ role: 'user', parts: [{ text: params.userPrompt }] }],
        };

    if (opts.useJsonMime || opts.useMaxTokens) {
      payload.generationConfig = {
        ...(opts.useJsonMime ? { responseMimeType: 'application/json' } : {}),
        ...(opts.useMaxTokens ? { maxOutputTokens: 16384 } : {}),
      };
    }

    const res = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      },
      options?.timeoutMs ?? INFERENCE_TIMEOUT_MS,
      options?.signal
    );
    const rawText = await res.text().catch(() => '');
    let body: Record<string, unknown> = {};
    try {
      body = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      body = {};
    }
    return { res, body, rawText };
  };

  let lastStatus = 500;
  let lastErrorMsg = 'Gemini direct REST request failed';
  let lastRetryAfterMs: number | null = null;

  for (let i = 0; i < candidateModels.length; i++) {
    const targetModel = candidateModels[i];
    const isGemmaTarget = /gemma/i.test(targetModel);
    let usedQueryAuth = false;
    let attempt = await sendAttempt(targetModel, {
      useJsonMime: !isGemmaTarget,
      useMaxTokens: true,
      foldSystemIntoPrompt: isGemmaTarget,
      authViaQuery: false,
    });

    if ((attempt.res.status === 401 || attempt.res.status === 403) && apiKey) {
      usedQueryAuth = true;
      attempt = await sendAttempt(targetModel, {
        useJsonMime: !isGemmaTarget,
        useMaxTokens: true,
        foldSystemIntoPrompt: isGemmaTarget,
        authViaQuery: true,
      });
    }

    if (attempt.res.status === 400) {
      attempt = await sendAttempt(targetModel, {
        useJsonMime: false,
        useMaxTokens: false,
        foldSystemIntoPrompt: true,
        authViaQuery: usedQueryAuth,
      });
    }

    if (attempt.res.ok) {
      const candidates = attempt.body.candidates as
        | Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>
        | undefined;
      const parts = candidates?.[0]?.content?.parts ?? [];
      const nonThoughtParts = parts.filter((p) => !p?.thought);
      const sourceParts = nonThoughtParts.length > 0 ? nonThoughtParts : parts;
      const text = sourceParts
        .map((p) => p?.text ?? '')
        .join('')
        .trim();
      return { status: attempt.res.status, text };
    }

    lastStatus = attempt.res.status;
    const errObj = attempt.body.error as { message?: string } | string | undefined;
    lastErrorMsg =
      (typeof errObj === 'object' ? errObj?.message : errObj) ||
      (attempt.body.message as string | undefined) ||
      `HTTP ${attempt.res.status}`;
    lastRetryAfterMs = parseRetryAfterMs(attempt.res.headers.get('retry-after'), lastErrorMsg);

    if (attempt.res.status === 404 && i < candidateModels.length - 1) {
      continue;
    }
    break;
  }

  throw Object.assign(new Error(lastErrorMsg), {
    status: lastStatus,
    ...(lastRetryAfterMs !== null ? { retryAfterMs: lastRetryAfterMs } : {}),
  });
}

async function fetchExternalWithCorsProxyFallback(
  endpoint: string,
  headers: Record<string, string>,
  payload: unknown,
  options?: AIRequestOptions
): Promise<Response> {
  try {
    return await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      },
      options?.timeoutMs ?? INFERENCE_TIMEOUT_MS,
      options?.signal
    );
  } catch (err) {
    // Fall back to server HTTPS proxy ONLY on CORS/network TypeError — never stack a second proxy hang after a full timeout or user cancel
    const isHttps = endpoint.startsWith('https://');
    if (
      !isNativeOrEmbeddedClient() &&
      isHttps &&
      !isPrivateOrLanHost(endpoint) &&
      err instanceof TypeError
    ) {
      const proxyRes = await fetchWithTimeout(
        '/api/ai/proxy',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint, headers, body: payload }),
        },
        options?.timeoutMs ?? INFERENCE_TIMEOUT_MS,
        options?.signal
      );
      const proxyCt = (proxyRes.headers.get('content-type') || '').toLowerCase();
      if (proxyCt.includes('text/html') || proxyRes.status === 404 || proxyRes.status === 405) {
        throw new TypeError('CORS proxy endpoint unavailable on this host.');
      }
      return proxyRes;
    }
    throw err;
  }
}

async function dispatchGeminiThroughServer(
  params: {
    baseUrl: string;
    model: string;
    apiKey: string;
    systemInstruction: string;
    userPrompt: string;
  },
  options?: AIRequestOptions
): Promise<{ status: number; text: string }> {
  const hasDirectCredentials = Boolean(params.apiKey.trim() || params.baseUrl.trim());

  // In Capacitor (Android/iOS), Tauri desktop, or file/app embedded shells there is no /api/ai/dispatch Express route.
  if (isNativeOrEmbeddedClient()) {
    if (hasDirectCredentials) {
      return invokeGeminiClientDirectRest(params, options);
    }
    throw Object.assign(new Error('API key required'), { status: 401 });
  }

  let res: Response | null = null;
  let networkError: unknown = null;

  try {
    res = await fetchWithTimeout(
      '/api/ai/dispatch',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: params.systemInstruction,
          userPrompt: params.userPrompt,
          model: params.model || undefined,
          customApiKey: params.apiKey || undefined,
          customBaseUrl: params.baseUrl || undefined,
        }),
      },
      options?.timeoutMs ?? INFERENCE_TIMEOUT_MS,
      options?.signal
    );
  } catch (err) {
    if (err instanceof Error && err.name === 'UserCancelledError') {
      throw err;
    }
    networkError = err;
  }

  if (!res) {
    if (hasDirectCredentials && !options?.signal?.aborted) {
      return invokeGeminiClientDirectRest(params, options);
    }
    throw networkError instanceof Error
      ? networkError
      : new Error('Unable to reach AI server endpoint');
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isHtmlSpaFallback = contentType.includes('text/html');
  const isMissingRoute = res.status === 404 || res.status === 405 || isHtmlSpaFallback;

  if (isMissingRoute) {
    if (hasDirectCredentials) {
      return invokeGeminiClientDirectRest(params, options);
    }
    throw Object.assign(new Error('API key required'), { status: 401 });
  }

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Also recover via direct client REST if user supplied their own key and proxy returned 502/503/504
    if (
      !options?.singleModelOnly &&
      hasDirectCredentials &&
      (res.status === 502 || res.status === 503 || res.status === 504)
    ) {
      try {
        return await invokeGeminiClientDirectRest(params, options);
      } catch {
        // fall through to original error
      }
    }
    const errMsg = String(body?.error?.message || body?.error || body?.message || `HTTP ${res.status}`);
    const retryAfterMs = parseRetryAfterMs(res.headers.get('retry-after'), errMsg);
    throw Object.assign(new Error(errMsg), {
      status: res.status,
      ...(retryAfterMs !== null ? { retryAfterMs } : {}),
    });
  }
  return { status: res.status, text: body?.text ?? '' };
}

async function invokeOpenAICompatible(
  params: {
    baseUrl: string;
    model: string;
    apiKey: string;
    systemInstruction: string;
    userPrompt: string;
    isLocalOnly: boolean;
  },
  options?: AIRequestOptions
): Promise<{ status: number; text: string }> {
  const endpoint = buildOpenAIEndpoint(params.baseUrl);
  const isLan = isPrivateOrLanHost(endpoint);
  if (!params.isLocalOnly && !params.apiKey && !isLan) {
    throw Object.assign(new Error('API key required'), { status: 401 });
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (params.apiKey) headers.Authorization = `Bearer ${params.apiKey}`;

  const sendOnce = async (useJsonFormat: boolean, useMaxTokens: boolean) => {
    const requestBody: Record<string, unknown> = {
      model: params.model || (params.isLocalOnly || isLan ? 'llama3.2' : 'gpt-4o-mini'),
      messages: [
        { role: 'system', content: params.systemInstruction },
        { role: 'user', content: params.userPrompt },
      ],
    };
    if (useMaxTokens) {
      requestBody.max_tokens = 4096;
    }
    if (useJsonFormat) {
      requestBody.response_format = { type: 'json_object' };
    }

    const res =
      params.isLocalOnly || isLan
        ? await fetchWithTimeout(
            endpoint,
            {
              method: 'POST',
              headers,
              body: JSON.stringify(requestBody),
            },
            options?.timeoutMs ?? INFERENCE_TIMEOUT_MS,
            options?.signal
          )
        : await fetchExternalWithCorsProxyFallback(endpoint, headers, requestBody, options);

    const body = await res.json().catch(() => ({}));
    return { res, body };
  };

  let { res, body } = await sendOnce(true, true);
  if (res.status === 400) {
    ({ res, body } = await sendOnce(false, false));
  }

  if (!res.ok) {
    const errText = String(body?.error?.message || body?.error || body?.message || `HTTP ${res.status}`);
    const retryAfterMs = parseRetryAfterMs(res.headers.get('retry-after'), errText);
    // Automatic recovery if user pasted a Gemini-native proxy URL while adapter was OpenAI-compatible
    if (/chat completions is not supported|PROXY_GENERATION_DISABLED/i.test(errText)) {
      const cleanProxyBase = params.baseUrl
        .replace(/\/chat\/completions$/i, '')
        .replace(/\/openai(?:\/v\d+)?$/i, '');
      return dispatchGeminiThroughServer(
        {
          baseUrl: cleanProxyBase,
          model: params.model || 'gemini-flash-latest',
          apiKey: params.apiKey,
          systemInstruction: params.systemInstruction,
          userPrompt: params.userPrompt,
        },
        options
      );
    }
    throw Object.assign(new Error(errText), {
      status: res.status,
      ...(retryAfterMs !== null ? { retryAfterMs } : {}),
    });
  }
  const content = body?.choices?.[0]?.message?.content ?? '';
  return { status: res.status, text: content };
}

export interface DemoStatusPayload {
  enabled: boolean;
  kvBound: boolean;
  provider?: 'cloudflare_ai' | 'gemini' | 'openai_compatible' | 'anthropic';
  model: string;
  globalLimit: number;
  globalRemaining: number;
  userLimit: number;
  userRemaining: number;
  resetsAtUtc: string;
}

const DEFAULT_DEMO_ORIGINS = [
  'https://voidcat.mbnd-coder.workers.dev',
  'https://voidcat.mbnd.ir',
];

export function getDemoApiBaseCandidates(): string[] {
  if (!isNativeOrEmbeddedClient()) {
    return [''];
  }
  const envOverride = (
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_DEMO_API_BASE as string | undefined)
      : undefined
  )?.trim().replace(/\/+$/, '');
  return Array.from(new Set([...(envOverride ? [envOverride] : []), ...DEFAULT_DEMO_ORIGINS]));
}

export function shouldUseDemoMode(settings: AppSettings): boolean {
  // Auto-demo: whenever the user has NO personal API key and NO custom third-party/local URL,
  // automatically use the built-in daily-quota Demo backend (no separate button needed).
  if ((settings.apiKey || '').trim()) return false;
  if (settings.aiAdapter === 'local_llm') return false;
  const cleanBase = (settings.baseUrl || '').trim().toLowerCase();
  if (!cleanBase || cleanBase === '/api/ai/dispatch') return true;
  return (
    /^https:\/\/generativelanguage\.googleapis\.com(?:\/|$)/.test(cleanBase) ||
    /^https:\/\/api\.openai\.com(?:\/|$)/.test(cleanBase) ||
    /^https:\/\/api\.anthropic\.com(?:\/|$)/.test(cleanBase)
  );
}

let lastDemoQuotaResetIso: string | null = null;
let lastDemoQuotaScope: 'global' | 'user' | null = null;

export function clearDemoQuotaState(): void {
  lastDemoQuotaResetIso = null;
  lastDemoQuotaScope = null;
}

export function getLastDemoQuotaResetIso(): string | null {
  return lastDemoQuotaResetIso;
}

export function getLastDemoQuotaScope(): 'global' | 'user' | null {
  return lastDemoQuotaScope;
}

export function formatDemoResetLocalTime(iso: string | null | undefined, lang: string): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  try {
    return new Intl.DateTimeFormat(lang || 'en', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return iso.slice(11, 16) + ' UTC';
  }
}

export async function fetchDemoStatus(signal?: AbortSignal): Promise<DemoStatusPayload | null> {
  const bases = getDemoApiBaseCandidates();
  for (const base of bases) {
    try {
      const res = await fetchWithTimeout(
        `${base}/api/demo/status`,
        { method: 'GET', credentials: 'include' },
        8_000,
        signal
      );
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !ct.includes('application/json')) continue;
      const data = (await res.json().catch(() => null)) as DemoStatusPayload | null;
      if (!data || typeof data.enabled !== 'boolean') continue;
      if (data.resetsAtUtc) lastDemoQuotaResetIso = data.resetsAtUtc;
      return data;
    } catch (err) {
      if (err instanceof Error && err.name === 'UserCancelledError') return null;
      // Fail over to the next candidate origin (e.g. workers.dev -> voidcat.mbnd.ir)
    }
  }
  return null;
}

async function dispatchDemoRequest(
  params: { systemInstruction: string; userPrompt: string },
  options?: AIRequestOptions
): Promise<{ status: number; text: string }> {
  const bases = getDemoApiBaseCandidates();
  let lastErr: unknown = null;

  for (let i = 0; i < bases.length; i++) {
    const base = bases[i];
    const hasFallback = i < bases.length - 1;
    let res: Response;
    try {
      res = await fetchWithTimeout(
        `${base}/api/demo/dispatch`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: params.systemInstruction,
            userPrompt: params.userPrompt,
          }),
        },
        options?.timeoutMs ?? DEMO_REQUEST_TIMEOUT_MS,
        options?.signal
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'UserCancelledError') throw err;
      lastErr = err;
      if (hasFallback) continue;
      throw err;
    }

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 404 || res.status === 405 || ct.includes('text/html')) {
      if (hasFallback) continue;
      throw Object.assign(new Error('API key required'), { status: 401 });
    }
    if (res.status >= 500 && hasFallback) {
      lastErr = Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
      continue;
    }

    const body = (await res.json().catch(() => ({}))) as Record<string, any>;
    if (typeof body?.resetsAtUtc === 'string' && body.resetsAtUtc) {
      lastDemoQuotaResetIso = body.resetsAtUtc;
    } else if (typeof body?.demo?.resetsAtUtc === 'string' && body.demo.resetsAtUtc) {
      lastDemoQuotaResetIso = body.demo.resetsAtUtc;
    }
    if (body?.scope === 'global' || body?.scope === 'user') {
      lastDemoQuotaScope = body.scope;
    } else if (res.ok) {
      lastDemoQuotaScope = null;
    }
    if (!res.ok) {
      const isQuota = body?.error === 'DEMO_QUOTA_EXCEEDED' || res.status === 429;
      const msg = isQuota
        ? 'DEMO_QUOTA_EXCEEDED'
        : String(body?.message || body?.error || `HTTP ${res.status}`);
      const retryAfterMs = parseRetryAfterMs(res.headers.get('retry-after'), msg);
      throw Object.assign(new Error(msg), {
        status: res.status,
        ...(retryAfterMs !== null ? { retryAfterMs } : {}),
      });
    }
    return { status: res.status, text: String(body?.text ?? '') };
  }
  throw lastErr instanceof Error ? lastErr : new Error('Demo AI unreachable');
}

async function rawProviderCall(
  settings: AppSettings,
  systemInstruction: string,
  userPrompt: string,
  options?: AIRequestOptions
): Promise<{ status: number; text: string }> {
  const baseUrl = normalizeCustomBaseUrl(settings.baseUrl || '');
  const model = (settings.customModelId || '').trim();
  const apiKey = (settings.apiKey || '').trim();

  if (shouldUseDemoMode(settings)) {
    return dispatchDemoRequest({ systemInstruction, userPrompt }, options);
  }
  clearDemoQuotaState();

  if (settings.aiAdapter === 'custom_http') {
    if (!baseUrl) {
      return dispatchGeminiThroughServer(
        {
          baseUrl: '',
          model,
          apiKey,
          systemInstruction,
          userPrompt,
        },
        options
      );
    }

    let isOfficialGoogleHost = false;
    try {
      isOfficialGoogleHost =
        new URL(baseUrl).hostname.toLowerCase() === 'generativelanguage.googleapis.com';
    } catch {
      isOfficialGoogleHost = false;
    }
    if (isOfficialGoogleHost && !isExplicitOpenAICompatPath(baseUrl)) {
      return dispatchGeminiThroughServer(
        {
          baseUrl,
          model: model || 'gemini-flash-latest',
          apiKey,
          systemInstruction,
          userPrompt,
        },
        options
      );
    }

    if (/\/chat\/completions\/?$|\/v\d+\/?$|\/api\/v1\/?$/i.test(baseUrl)) {
      return invokeOpenAICompatible(
        {
          baseUrl,
          model: model || 'gpt-4o-mini',
          apiKey,
          systemInstruction,
          userPrompt,
          isLocalOnly: isPrivateOrLanHost(baseUrl),
        },
        options
      );
    }

    const isLan = isPrivateOrLanHost(baseUrl);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const res = isLan
      ? await fetchWithTimeout(
          baseUrl,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              systemInstruction,
              userPrompt,
              model: model || undefined,
            }),
          },
          options?.timeoutMs ?? INFERENCE_TIMEOUT_MS,
          options?.signal
        )
      : await fetchExternalWithCorsProxyFallback(
          baseUrl,
          headers,
          {
            systemInstruction,
            userPrompt,
            model: model || undefined,
          },
          options
        );
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html')) {
      throw Object.assign(new Error('Endpoint returned HTML instead of JSON'), { status: 502 });
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw Object.assign(new Error(body?.error || `HTTP ${res.status}`), { status: res.status });
    }
    return {
      status: res.status,
      text: body?.text ?? body?.choices?.[0]?.message?.content ?? JSON.stringify(body),
    };
  }

  if (settings.aiAdapter === 'openai_compatible' || settings.aiAdapter === 'local_llm') {
    const resolvedBase =
      baseUrl ||
      (settings.aiAdapter === 'local_llm' ? 'http://localhost:11434' : 'https://api.openai.com');
    return invokeOpenAICompatible(
      {
        baseUrl: resolvedBase,
        model,
        apiKey,
        systemInstruction,
        userPrompt,
        isLocalOnly: settings.aiAdapter === 'local_llm',
      },
      options
    );
  }

  if (settings.aiAdapter === 'anthropic_messages') {
    const endpoint = buildAnthropicEndpoint(baseUrl || 'https://api.anthropic.com');
    if (!apiKey && !isPrivateOrLanHost(endpoint)) {
      throw Object.assign(new Error('API key required'), { status: 401 });
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(apiKey ? { 'x-api-key': apiKey } : {}),
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    };
    const payload = {
      model: model || 'claude-3-5-haiku-latest',
      max_tokens: 4096,
      system: systemInstruction,
      messages: [{ role: 'user', content: userPrompt }],
    };

    const res = isPrivateOrLanHost(endpoint)
      ? await fetchWithTimeout(
          endpoint,
          {
            method: 'POST',
            headers,
            body: JSON.stringify(payload),
          },
          options?.timeoutMs ?? INFERENCE_TIMEOUT_MS,
          options?.signal
        )
      : await fetchExternalWithCorsProxyFallback(endpoint, headers, payload, options);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errText = String(body?.error?.message || body?.error || `HTTP ${res.status}`);
      const retryAfterMs = parseRetryAfterMs(res.headers.get('retry-after'), errText);
      throw Object.assign(new Error(errText), {
        status: res.status,
        ...(retryAfterMs !== null ? { retryAfterMs } : {}),
      });
    }
    const text = Array.isArray(body?.content)
      ? body.content.map((c: { text?: string }) => c.text ?? '').join('\n')
      : '';
    return { status: res.status, text };
  }

  // Default (gemini_rest):
  // Explicit OpenAI-compatible path only (/openai or /chat/completions)
  if (isExplicitOpenAICompatPath(baseUrl)) {
    return invokeOpenAICompatible(
      {
        baseUrl,
        model: model || 'gemini-flash-latest',
        apiKey,
        systemInstruction,
        userPrompt,
        isLocalOnly: isPrivateOrLanHost(baseUrl),
      },
      options
    );
  }

  // All standard Gemini requests (built-in key, BYOK Gemini key, or custom Gemini reverse proxy)
  // route cleanly through server-side /api/ai/dispatch (@google/genai SDK / server proxy).
  return dispatchGeminiThroughServer(
    {
      baseUrl,
      model,
      apiKey,
      systemInstruction,
      userPrompt,
    },
    options
  );
}

/**
 * Invokes configured AI provider with generous inference timeout and up to 2 hidden JSON self-repair retries.
 */
export async function invokeVoidCatAI<T>(params: {
  settings: AppSettings;
  systemInstruction: string;
  userPrompt: string;
  validate?: (obj: T) => boolean;
  options?: AIRequestOptions;
}): Promise<AIInvokeResult<T>> {
  if (qaSimulatedFailure) {
    return {
      ok: false,
      errorKind: qaSimulatedFailure,
      errorMessage: `QA simulated failure: ${qaSimulatedFailure}`,
    };
  }

  const isLocalHostTarget =
    params.settings.aiAdapter === 'local_llm' || isPrivateOrLanHost(params.settings.baseUrl);
  if (
    !params.options?.ignoreNavigatorOnLine &&
    typeof navigator !== 'undefined' &&
    navigator.onLine === false &&
    !isLocalHostTarget
  ) {
    return { ok: false, errorKind: 'offline', errorMessage: 'Browser offline' };
  }

  let currentPrompt = params.userPrompt;
  let jsonRepairAttempts = 0;
  let networkRetries = 0;
  let rateLimitRetries = 0;
  const requestStartedAt = Date.now();
  const isDemo = shouldUseDemoMode(params.settings);
  if (!isDemo) {
    clearDemoQuotaState();
  }
  // In Demo mode, keep 1 JSON self-repair for reliability while disabling phantom network/429 retries
  // that could silently double-charge the 8/day quota after a client timeout or dropped response.
  const MAX_JSON_REPAIRS = params.options?.maxJsonRepairs ?? (isDemo ? 1 : 2);
  const MAX_NETWORK_RETRIES = params.options?.maxNetworkRetries ?? (isDemo ? 0 : 2);
  const MAX_RATE_LIMIT_RETRIES =
    params.options?.maxNetworkRetries === 0 || isDemo ? 0 : 1;
  const MAX_TOTAL_WALL_MS = params.options?.timeoutMs ?? (isDemo ? DEMO_REQUEST_TIMEOUT_MS : 110_000);
  const myCancelEpoch = aiCancelEpoch;

  while (true) {
    if (myCancelEpoch !== aiCancelEpoch || params.options?.signal?.aborted) {
      return {
        ok: false,
        errorKind: 'cancelled',
        errorMessage: 'Request cancelled by user',
      };
    }
    try {
      const { text } = await rawProviderCall(
        params.settings,
        params.systemInstruction,
        currentPrompt,
        params.options
      );
      if (myCancelEpoch !== aiCancelEpoch || params.options?.signal?.aborted) {
        return {
          ok: false,
          errorKind: 'cancelled',
          errorMessage: 'Request cancelled by user',
        };
      }
      const parsed = extractStrictJsonObject<T>(text);
      if (parsed && (!params.validate || params.validate(parsed))) {
        return { ok: true, data: parsed };
      }

      if (jsonRepairAttempts < MAX_JSON_REPAIRS) {
        jsonRepairAttempts += 1;
        currentPrompt = `${params.userPrompt}\n\nREPAIR NOTICE: Previous output was not valid JSON matching the required schema. Return ONLY ONE raw valid JSON object with no markdown fences and 0 emojis. Keep all user-facing strings in the exact same language, script, and dialect as the latest user message.`;
        continue;
      }

      return {
        ok: false,
        errorKind: 'invalid_json',
        errorMessage: 'Malformed JSON after 2 hidden repair retries.',
      };
    } catch (err: unknown) {
      if (
        (err instanceof Error && err.name === 'UserCancelledError') ||
        (err as { status?: number })?.status === 499 ||
        myCancelEpoch !== aiCancelEpoch ||
        params.options?.signal?.aborted
      ) {
        return {
          ok: false,
          errorKind: 'cancelled',
          errorMessage: 'Request cancelled by user',
        };
      }
      const status = (err as { status?: number })?.status;
      const retryAfterMs = (err as { retryAfterMs?: number })?.retryAfterMs ?? null;
      const errMsg = err instanceof Error ? err.message : 'Connection timed out or unreachable';
      const kind = classifyAiHttpError(status, errMsg, isDemo);
      const elapsedMs = Date.now() - requestStartedAt;

      if (
        kind === 'quota_or_rate_limit' &&
        rateLimitRetries < MAX_RATE_LIMIT_RETRIES &&
        isRetryableRateLimitError(status, errMsg, retryAfterMs)
      ) {
        const isBrowser = typeof window !== 'undefined';
        const waitMs =
          typeof retryAfterMs === 'number'
            ? Math.max(isBrowser ? 1000 : 25, retryAfterMs)
            : isBrowser
              ? 2500
              : 25;
        if (elapsedMs + waitMs < MAX_TOTAL_WALL_MS - 10_000) {
          try {
            await sleepCancellable(waitMs, myCancelEpoch, params.options?.signal);
          } catch {
            return {
              ok: false,
              errorKind: 'cancelled',
              errorMessage: 'Request cancelled by user',
            };
          }
          rateLimitRetries += 1;
          continue;
        }
      }

      // Resilient automatic retry for quick transient drops, while refusing to stack multiple full 45s hangs (>65s total)
      if (
        isRetryableAiErrorKind(kind, status) &&
        networkRetries < MAX_NETWORK_RETRIES &&
        elapsedMs < MAX_TOTAL_WALL_MS - 10_000
      ) {
        try {
          await sleepBackoff(networkRetries, myCancelEpoch, params.options?.signal);
        } catch {
          return {
            ok: false,
            errorKind: 'cancelled',
            errorMessage: 'Request cancelled by user',
          };
        }
        networkRetries += 1;
        continue;
      }

      return {
        ok: false,
        errorKind: kind,
        errorMessage: errMsg,
      };
    }
  }
}

export async function pingAIProvider(
  settings: AppSettings,
  options?: { signal?: AbortSignal }
): Promise<{ ok: boolean; detail: string; errorKind?: AIErrorKind; latencyMs?: number }> {
  const startedAt = Date.now();
  const cleanBase = (settings.baseUrl || '').trim();
  const cleanModel = (settings.customModelId || '').trim();
  const hasCustomBase = Boolean(cleanBase && cleanBase !== '/api/ai/dispatch');
  const hasCustomKey = Boolean((settings.apiKey || '').trim());

  const usesDemoMode = shouldUseDemoMode(settings) && !qaSimulatedFailure;
  if (!usesDemoMode) {
    clearDemoQuotaState();
  }

  if (usesDemoMode) {
    const status = await fetchDemoStatus(options?.signal);
    const latencyMs = Date.now() - startedAt;
    if (!status) {
      return {
        ok: false,
        detail: 'Demo server unreachable',
        errorKind: 'network_timeout',
        latencyMs,
      };
    }
    if (!status.enabled) {
      return {
        ok: false,
        detail: 'Demo disabled on server: add your own API key',
        errorKind: 'missing_api_key',
        latencyMs,
      };
    }
    if (status.globalRemaining <= 0 || status.userRemaining <= 0) {
      return {
        ok: false,
        detail: 'DEMO_QUOTA_EXCEEDED',
        errorKind: 'demo_quota_exceeded',
        latencyMs,
      };
    }
    const providerLabel = status.provider === 'cloudflare_ai' ? 'Cloudflare AI' : (status.provider || 'Demo');
    return {
      ok: true,
      detail: `${providerLabel} · ${status.userRemaining}/${status.userLimit} · ${latencyMs}ms`,
      latencyMs,
    };
  }

  const usesBuiltInServerKey =
    !hasCustomKey &&
    !hasCustomBase &&
    (settings.aiAdapter === 'gemini_rest' || settings.aiAdapter === 'custom_http');

  // Fail fast when user left Model ID blank on adapters/endpoints that require an explicit model
  const requiresExplicitModel =
    settings.aiAdapter === 'openai_compatible' ||
    settings.aiAdapter === 'anthropic_messages' ||
    settings.aiAdapter === 'local_llm' ||
    (settings.aiAdapter === 'custom_http' &&
      hasCustomBase &&
      !/googleapis\.com/i.test(cleanBase));

  if (requiresExplicitModel && !cleanModel && !qaSimulatedFailure) {
    return {
      ok: false,
      detail: 'Model ID is required.',
      errorKind: 'model',
      latencyMs: 0,
    };
  }

  if (usesBuiltInServerKey && !qaSimulatedFailure) {
    if (isNativeOrEmbeddedClient()) {
      return {
        ok: false,
        detail: 'API key required',
        errorKind: 'missing_api_key',
      };
    }
    try {
      const res = await fetchWithTimeout(
        '/api/ai/ping',
        { method: 'GET' },
        FAST_PING_TIMEOUT_MS,
        options?.signal
      );
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (res.status === 404 || res.status === 405 || contentType.includes('text/html')) {
        return {
          ok: false,
          detail: 'API key required',
          errorKind: 'missing_api_key',
        };
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        const msg = data?.message || `HTTP ${res.status}`;
        return {
          ok: false,
          detail: msg,
          errorKind: classifyAiHttpError(res.status, msg),
        };
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'UserCancelledError') {
        return { ok: false, detail: 'Request cancelled by user', errorKind: 'cancelled' };
      }
      const msg = err instanceof Error ? err.message : 'Network error';
      return { ok: false, detail: msg, errorKind: 'network_timeout' };
    }
  }

  // Always run a fast single-shot JSON round-trip (25s max, no retry/fallback loops) so ping stays tolerant of high-ping VPNs without hanging
  const probe = await invokeVoidCatAI<{ ok?: boolean }>({
    settings,
    systemInstruction: 'Return ONLY valid JSON: {"ok": true}',
    userPrompt: 'Ping',
    options: {
      timeoutMs: FAST_PING_TIMEOUT_MS,
      maxNetworkRetries: 0,
      maxJsonRepairs: 0,
      singleModelOnly: true,
      ignoreNavigatorOnLine: true,
      signal: options?.signal,
    },
  });
  const latencyMs = Date.now() - startedAt;
  if (probe.ok) {
    const label =
      cleanModel ||
      (hasCustomKey ? 'gemini-flash-latest' : 'gemini-helium');
    const slowTag = latencyMs >= 4000 ? ' (High Ping)' : '';
    return { ok: true, detail: `${label} · ${latencyMs}ms${slowTag}`, latencyMs };
  }
  return {
    ok: false,
    detail: probe.errorMessage || probe.errorKind || 'Failed',
    errorKind: probe.errorKind ?? 'network_timeout',
    latencyMs,
  };
}
