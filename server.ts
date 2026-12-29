import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import express from 'express';
import path from 'path';
import dns from 'dns/promises';
import net from 'net';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

export function normalizeHttpsInputUrl(rawUrl: string): string {
  const clean = (rawUrl || '').trim();
  if (!clean || clean.startsWith('/')) return clean;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(clean)) return clean;
  return `https://${clean}`;
}

const MAX_PROXY_RESPONSE_BYTES = 4 * 1024 * 1024;
const SERVER_PROXY_TIMEOUT_MS = 35_000;

export function isPrivateOrReservedIp(
  rawIp: string,
  opts?: { allowTunnelFakeIp?: boolean }
): boolean {
  const ip = (rawIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!ip) return true;
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split('.').map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
    // Allow 198.18.0.0/15 only on DNS-resolved public hostnames so TUN/fake-IP VPNs keep working
    if (a === 198 && (b === 18 || b === 19) && !opts?.allowTunnelFakeIp) return true;
    if (a >= 224) return true;
    return false;
  }
  if (family === 6) {
    if (ip === '::' || ip === '::1' || ip === '0:0:0:0:0:0:0:1') return true;
    if (
      ip.startsWith('fe80:') ||
      ip.startsWith('fe9') ||
      ip.startsWith('fea') ||
      ip.startsWith('feb') ||
      ip.startsWith('fc') ||
      ip.startsWith('fd') ||
      ip.startsWith('ff') ||
      ip.startsWith('::ffff:') ||
      ip.startsWith('64:ff9b:') ||
      ip.startsWith('2002:') ||
      ip.startsWith('100::')
    ) {
      return true;
    }
    return false;
  }
  return true;
}

export function isAllowedPublicHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(normalizeHttpsInputUrl(rawUrl));
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
    if (!host) return false;
    // Block non-dotted decimal/hex/octal single-integer IPv4 bypasses (e.g. 2130706433, 0x7f000001)
    if (/^(?:\d+|0x[0-9a-f]+)$/i.test(host)) return false;
    if (net.isIP(host)) {
      return !isPrivateOrReservedIp(host);
    }
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.lan') ||
      host.endsWith('.nip.io') ||
      host.endsWith('.sslip.io') ||
      host.endsWith('.xip.io') ||
      host === 'metadata.google.internal' ||
      host === 'metadata'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function assertPublicHttpsDestination(rawUrl: string): Promise<void> {
  if (!isAllowedPublicHttpsUrl(rawUrl)) {
    throw Object.assign(new Error('Invalid or disallowed upstream HTTPS URL.'), { status: 400 });
  }
  const parsed = new URL(normalizeHttpsInputUrl(rawUrl));
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw Object.assign(new Error('Invalid or disallowed upstream HTTPS URL.'), { status: 400 });
    }
    return;
  }
  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    // Allow DNS failures to surface naturally as 502 downstream rather than false SSRF blocks
    return;
  }
  if (records.some((r) => isPrivateOrReservedIp(r.address, { allowTunnelFakeIp: true }))) {
    throw Object.assign(new Error('Disallowed private or reserved upstream address.'), { status: 400 });
  }
}

function redactSecretsFromText(text: string): string {
  return (text || '')
    .replace(/([?&](?:key|api_key|token)=)[^&\s"'<>]+/gi, '$1[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{12,}\b/g, '[REDACTED_KEY]')
    .replace(/\bsk-[0-9A-Za-z_-]{12,}\b/g, '[REDACTED_KEY]');
}

async function readResponseTextWithCap(res: Response, maxBytes: number = MAX_PROXY_RESPONSE_BYTES): Promise<string> {
  if (!res.body) {
    const t = await res.text();
    if (t.length > maxBytes) {
      throw Object.assign(new Error('Upstream response exceeded size limit'), { status: 502 });
    }
    return t;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let out = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw Object.assign(new Error('Upstream response exceeded size limit'), { status: 502 });
      }
      out += decoder.decode(value, { stream: true });
    }
  }
  out += decoder.decode();
  return out;
}

function extractBearerToken(authHeader?: string): string {
  if (!authHeader || typeof authHeader !== 'string') return '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function getServerGeminiKey(): string {
  const raw = process.env.GEMINI_API_KEY || '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'MY_GEMINI_API_KEY') return '';
  return trimmed;
}

function normalizeModelId(raw: string): string {
  return (raw || '').trim().replace(/^models\//i, '');
}

function supportsThinkingLevel(model: string): boolean {
  const clean = normalizeModelId(model);
  return (
    clean === 'gemini-helium' ||
    clean === 'gemini-4-hydrogen' ||
    clean === 'gemini-4-neon' ||
    clean === 'gemini-4-carbon' ||
    clean === 'gemini-4-argon'
  );
}

export function extractUpstreamErrorInfo(
  err: unknown,
  fallbackStatus: number = 502
): { status: number; message: string; code?: string } {
  const rawStatus =
    typeof (err as { status?: unknown })?.status === 'number'
      ? (err as { status: number }).status
      : typeof (err as { statusCode?: unknown })?.statusCode === 'number'
      ? (err as { statusCode: number }).statusCode
      : undefined;

  let code =
    typeof (err as { code?: unknown })?.code === 'string'
      ? (err as { code: string }).code
      : undefined;

  const rawMessage = err instanceof Error ? err.message : String(err || 'Upstream AI error');
  let cleanMessage = rawMessage.trim() || 'Upstream AI error';
  let parsedStatus = rawStatus;

  if (cleanMessage.startsWith('{') || cleanMessage.includes('"error"')) {
    const startIdx = cleanMessage.indexOf('{');
    if (startIdx >= 0) {
      try {
        const parsed = JSON.parse(cleanMessage.slice(startIdx)) as {
          error?: {
            code?: number;
            message?: string;
            status?: string;
            details?: Array<{ reason?: string }>;
          };
          message?: string;
        };
        if (parsed?.error) {
          if (!parsedStatus && typeof parsed.error.code === 'number') {
            parsedStatus = parsed.error.code;
          }
          const detailReason = parsed.error.details?.find((d) => typeof d?.reason === 'string')?.reason;
          code = detailReason || parsed.error.status || code;
          if (typeof parsed.error.message === 'string' && parsed.error.message.trim()) {
            cleanMessage = detailReason
              ? `${parsed.error.message.trim()} (${detailReason})`
              : parsed.error.message.trim();
          }
        } else if (typeof parsed?.message === 'string' && parsed.message.trim()) {
          cleanMessage = parsed.message.trim();
        }
      } catch {
        // Keep rawMessage when not JSON
      }
    }
  }

  const resolvedStatus =
    typeof parsedStatus === 'number' && parsedStatus >= 400 && parsedStatus < 600
      ? parsedStatus
      : fallbackStatus;

  return {
    status: resolvedStatus,
    message: redactSecretsFromText(cleanMessage),
    ...(code ? { code } : {}),
  };
}

export function buildServerGeminiRestUrl(rawBaseUrl: string, model: string): string {
  const cleanBase = normalizeHttpsInputUrl(rawBaseUrl).replace(/\/+$/, '');
  const cleanModel = encodeURIComponent(normalizeModelId(model) || 'gemini-flash-latest');
  if (cleanBase.includes(':generateContent')) return cleanBase;
  if (cleanBase.includes(':streamGenerateContent')) {
    return cleanBase.replace(':streamGenerateContent', ':generateContent');
  }
  if (/\/models\/[^/]+$/i.test(cleanBase)) {
    return `${cleanBase}:generateContent`;
  }
  if (/\/models$/i.test(cleanBase)) {
    return `${cleanBase}/${cleanModel}:generateContent`;
  }
  if (/\/v1(?:beta|alpha)?$/i.test(cleanBase)) {
    return `${cleanBase}/models/${cleanModel}:generateContent`;
  }
  return `${cleanBase}/v1beta/models/${cleanModel}:generateContent`;
}

export function createServerGeminiClient(apiKey: string, apiVersion?: 'v1' | 'v1beta'): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'VoidCat/1.0',
      },
    },
  });
}

async function invokeCustomGeminiProxy(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemInstruction?: string;
  userPrompt: string;
}): Promise<string> {
  const sendRest = async (
    modelName: string,
    opts: { useJsonMime: boolean; useMaxTokens?: boolean; foldSystemIntoPrompt?: boolean; attachQueryKey?: boolean }
  ) => {
    let endpoint = buildServerGeminiRestUrl(params.baseUrl, modelName);
    await assertPublicHttpsDestination(endpoint);
    if (opts.attachQueryKey && params.apiKey && !/[?&]key=/.test(endpoint)) {
      endpoint += `${endpoint.includes('?') ? '&' : '?'}key=${encodeURIComponent(params.apiKey)}`;
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'User-Agent': 'VoidCat/1.0',
    };
    if (params.apiKey) {
      headers['x-goog-api-key'] = params.apiKey;
    }

    const sysText = typeof params.systemInstruction === 'string' ? params.systemInstruction.trim() : '';
    const promptText =
      opts.foldSystemIntoPrompt && sysText
        ? `${sysText}\n\n${params.userPrompt}`
        : params.userPrompt;

    const payload: Record<string, unknown> = {
      contents: [
        {
          role: 'user',
          parts: [{ text: promptText }],
        },
      ],
    };
    if (!opts.foldSystemIntoPrompt && sysText) {
      payload.systemInstruction = {
        parts: [{ text: sysText }],
      };
    }
    if (opts.useJsonMime || opts.useMaxTokens !== false) {
      payload.generationConfig = {
        ...(opts.useJsonMime ? { responseMimeType: 'application/json' } : {}),
        ...(opts.useMaxTokens !== false ? { maxOutputTokens: 8192 } : {}),
      };
    }

    for (let retry = 0; retry < 2; retry++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), SERVER_PROXY_TIMEOUT_MS);
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          redirect: 'manual',
          signal: controller.signal,
        });
        if (res.status >= 300 && res.status < 400) {
          throw Object.assign(new Error('Upstream redirect rejected for security.'), { status: 400 });
        }
        const rawText = await readResponseTextWithCap(res);
        let body: Record<string, any> = {};
        if (rawText.trim()) {
          try {
            body = JSON.parse(rawText) as Record<string, any>;
          } catch {
            body = { rawText: rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) };
          }
        }
        if ((res.status === 502 || res.status === 503 || res.status === 504) && retry === 0) {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        return { res, body };
      } catch (err) {
        const errStatus = (err as { status?: unknown })?.status;
        const errMsg = err instanceof Error ? err.message : '';
        const nonRetryable =
          (typeof errStatus === 'number' && errStatus >= 400 && errStatus < 500) ||
          errMsg.includes('size limit') ||
          errMsg.includes('redirect rejected');
        if (retry === 0 && !nonRetryable) {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        throw err;
      } finally {
        clearTimeout(timer);
      }
    }
    throw new Error('Upstream Gemini proxy request failed after retry');
  };

  const initialModel = normalizeModelId(params.model) || 'gemini-flash-latest';
  const isGemmaModel = /^gemma-/i.test(initialModel);
  let { res, body } = await sendRest(initialModel, {
    useJsonMime: !isGemmaModel,
    foldSystemIntoPrompt: isGemmaModel,
  });

  if ((res.status === 401 || res.status === 403) && params.apiKey) {
    ({ res, body } = await sendRest(initialModel, {
      useJsonMime: !isGemmaModel,
      foldSystemIntoPrompt: isGemmaModel,
      attachQueryKey: true,
    }));
  }
  if (res.status === 400) {
    ({ res, body } = await sendRest(initialModel, { useJsonMime: false, useMaxTokens: false }));
    if (res.status === 400 && params.systemInstruction?.trim()) {
      ({ res, body } = await sendRest(initialModel, {
        useJsonMime: false,
        useMaxTokens: false,
        foldSystemIntoPrompt: true,
      }));
    }
  }
  if (res.status === 404) {
    const fallbacks = [
      'gemini-flash-latest',
      'gemini-flash-lite-latest',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-helium',
    ].filter((m) => m !== initialModel);
    for (const fb of fallbacks) {
      ({ res, body } = await sendRest(fb, { useJsonMime: true }));
      if (res.status === 400) {
        ({ res, body } = await sendRest(fb, { useJsonMime: false }));
      }
      if (res.ok || res.status !== 404) break;
    }
  }

  if (!res.ok) {
    const msg =
      body?.error?.message ||
      (typeof body?.error === 'string' ? body.error : undefined) ||
      body?.message ||
      body?.rawText ||
      `HTTP ${res.status}`;
    throw Object.assign(new Error(msg), { status: res.status });
  }

  const parts = body?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  const nonThought = parts.filter((p: { thought?: boolean }) => !p?.thought);
  const sourceParts = nonThought.length > 0 ? nonThought : parts;
  return sourceParts.map((p: { text?: string }) => p?.text ?? '').join('\n');
}

export async function dispatchGeminiRequest(params: {
  systemInstruction?: string;
  userPrompt: string;
  model?: string;
  customApiKey?: string;
  customBaseUrl?: string;
  bearerToken?: string;
}): Promise<string> {
  const overrideKey = (params.customApiKey || params.bearerToken || '').trim();
  const envKey = getServerGeminiKey();
  const effectiveKey = overrideKey || envKey;
  const rawBase = typeof params.customBaseUrl === 'string' ? params.customBaseUrl.trim() : '';
  const normalizedBase = rawBase === '/api/ai/dispatch' ? '' : normalizeHttpsInputUrl(rawBase);
  const isOfficialGoogleGeminiUrl =
    /^https:\/\/generativelanguage\.googleapis\.com(?:\/v1(?:beta|alpha)?)?\/?$/i.test(
      normalizedBase
    );
  const cleanBase = isOfficialGoogleGeminiUrl ? '' : normalizedBase;

  if (cleanBase) {
    if (!isAllowedPublicHttpsUrl(cleanBase)) {
      throw Object.assign(new Error('Invalid or disallowed upstream HTTPS URL.'), { status: 400 });
    }
    return invokeCustomGeminiProxy({
      baseUrl: cleanBase,
      apiKey: effectiveKey,
      model: params.model || 'gemini-flash-latest',
      systemInstruction: params.systemInstruction,
      userPrompt: params.userPrompt,
    });
  }

  if (!effectiveKey) {
    throw Object.assign(
      new Error('No AI key configured. Add an API key in app Settings.'),
      { status: 503, code: 'NO_SERVER_KEY' }
    );
  }

  const isCustomKey = Boolean(overrideKey);
  const requestedModel = normalizeModelId(params.model || '');
  const targetModel = requestedModel || (isCustomKey ? 'gemini-flash-latest' : 'gemini-helium');

  const callSdk = async (
    modelName: string,
    useJsonMime: boolean,
    apiVersion?: 'v1' | 'v1beta',
    foldSystemIntoPrompt: boolean = false,
    useMaxTokens: boolean = true
  ) => {
    const ai = createServerGeminiClient(effectiveKey, apiVersion);
    const sysText = typeof params.systemInstruction === 'string' ? params.systemInstruction.trim() : '';
    const promptText = foldSystemIntoPrompt && sysText ? `${sysText}\n\n${params.userPrompt}` : params.userPrompt;
    const config: {
      systemInstruction?: string;
      responseMimeType?: string;
      maxOutputTokens?: number;
      thinkingConfig?: { thinkingLevel: ThinkingLevel };
    } = {};
    if (!foldSystemIntoPrompt && sysText) {
      config.systemInstruction = sysText;
    }
    if (useJsonMime) {
      config.responseMimeType = 'application/json';
    }
    if (useMaxTokens) {
      config.maxOutputTokens = 8192;
    }
    if (supportsThinkingLevel(modelName)) {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
    }
    for (let retry = 0; retry < 2; retry++) {
      try {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const callPromise = ai.models.generateContent({
          model: modelName,
          contents: promptText,
          config,
        });
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(Object.assign(new Error('Upstream AI request timed out'), { status: 504, code: 'UPSTREAM_TIMEOUT' }));
          }, 28_000);
        });
        try {
          return await Promise.race([callPromise, timeoutPromise]);
        } finally {
          if (timer) clearTimeout(timer);
        }
      } catch (err: unknown) {
        const info = extractUpstreamErrorInfo(err);
        const isTransient = info.status === 408 || info.status === 502 || info.status === 503 || info.status === 504;
        if (isTransient && retry === 0 && info.code !== 'UPSTREAM_TIMEOUT') {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        throw err;
      }
    }
    throw new Error('Upstream Gemini SDK call failed');
  };

  // Public alias models like *-latest, gemma-*, and BYOK keys work best on v1beta
  const isGemmaTarget = /^gemma-/i.test(targetModel);
  const preferBeta =
    isCustomKey ||
    targetModel.endsWith('-latest') ||
    isGemmaTarget;
  const primaryVersion: 'v1' | 'v1beta' | undefined = preferBeta ? 'v1beta' : undefined;

  let response;
  try {
    response = await callSdk(targetModel, !isGemmaTarget, primaryVersion, isGemmaTarget);
  } catch (firstErr: unknown) {
    const firstInfo = extractUpstreamErrorInfo(firstErr);
    if (firstInfo.status === 400) {
      try {
        response = await callSdk(targetModel, false, primaryVersion, false, false);
      } catch (secondErr: unknown) {
        const secondInfo = extractUpstreamErrorInfo(secondErr);
        if (secondInfo.status === 400 && params.systemInstruction?.trim()) {
          try {
            response = await callSdk(targetModel, false, primaryVersion, true, false);
          } catch (foldedErr: unknown) {
            if (primaryVersion !== 'v1beta') {
              response = await callSdk(targetModel, false, 'v1beta', true, false);
            } else {
              throw foldedErr;
            }
          }
        } else if (primaryVersion !== 'v1beta') {
          response = await callSdk(targetModel, true, 'v1beta', false, false);
        } else {
          throw secondErr;
        }
      }
    } else if (firstInfo.status === 404) {
      // Retry same model on alternate API version first, then try fallback chain
      let resolvedAfter404 = false;
      const altVer: 'v1' | 'v1beta' = primaryVersion === 'v1beta' ? 'v1' : 'v1beta';
      try {
        response = await callSdk(targetModel, true, altVer);
        resolvedAfter404 = true;
      } catch {
        resolvedAfter404 = false;
      }

      if (!resolvedAfter404) {
        const fallbackChain = (
          isCustomKey
            ? ['gemini-flash-latest', 'gemini-3.5-flash-lite']
            : ['gemini-helium', 'gemini-3.5-flash-lite']
        ).filter((m) => m !== targetModel);
        let lastErr: unknown = firstErr;
        let attempts = 0;
        for (const fallbackModel of fallbackChain) {
          if (attempts >= 3) break;
          for (const ver of [primaryVersion, 'v1beta'] as Array<'v1' | 'v1beta' | undefined>) {
            if (attempts >= 3) break;
            attempts++;
            try {
              response = await callSdk(fallbackModel, true, ver);
              lastErr = null;
              break;
            } catch (e: unknown) {
              const info = extractUpstreamErrorInfo(e);
              if (info.status === 400) {
                try {
                  response = await callSdk(fallbackModel, false, ver);
                  lastErr = null;
                  break;
                } catch (e2) {
                  lastErr = e2;
                }
              } else {
                lastErr = e;
              }
            }
          }
          if (!lastErr) break;
        }
        if (lastErr) throw lastErr;
      }
    } else {
      throw firstErr;
    }
  }

  if (!response) {
    throw new Error('Upstream AI error');
  }

  return response.text ?? '';
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'microphone=(self)');
    next();
  });
  app.use('/api', (_req, res, next) => {
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  const aiRateBuckets = new Map<string, { count: number; resetAt: number }>();
  const AI_RATE_WINDOW_MS = 60_000;
  const AI_RATE_MAX = 60;
  app.use('/api/ai', (req, res, next) => {
    if (req.method === 'GET') {
      next();
      return;
    }
    const now = Date.now();
    const ip = req.ip || req.socket.remoteAddress || 'local';
    if (aiRateBuckets.size > 500) {
      for (const [k, v] of aiRateBuckets) {
        if (v.resetAt <= now) aiRateBuckets.delete(k);
      }
    }
    const entry = aiRateBuckets.get(ip);
    if (!entry || entry.resetAt <= now) {
      aiRateBuckets.set(ip, { count: 1, resetAt: now + AI_RATE_WINDOW_MS });
      next();
      return;
    }
    entry.count += 1;
    if (entry.count > AI_RATE_MAX) {
      res.status(429).json({ error: 'Too many AI requests. Wait a moment and retry.' });
      return;
    }
    next();
  });

  app.get('/api/ai/ping', (_req, res) => {
    const key = getServerGeminiKey();
    if (!key) {
      res.status(503).json({
        ok: false,
        code: 'NO_SERVER_KEY',
        message: 'No server API key configured. Add your API key in app Settings.',
      });
      return;
    }
    res.json({ ok: true, model: 'gemini-helium' });
  });

  app.post('/api/ai/dispatch', async (req, res) => {
    try {
      const { systemInstruction, userPrompt, model, customApiKey, customBaseUrl } = req.body ?? {};
      if (typeof userPrompt !== 'string' || !userPrompt.trim()) {
        res.status(400).json({ error: 'userPrompt is required.' });
        return;
      }

      const text = await dispatchGeminiRequest({
        systemInstruction: typeof systemInstruction === 'string' ? systemInstruction : undefined,
        userPrompt,
        model: typeof model === 'string' ? model : undefined,
        customApiKey: typeof customApiKey === 'string' ? customApiKey : undefined,
        customBaseUrl: typeof customBaseUrl === 'string' ? customBaseUrl : undefined,
        bearerToken: extractBearerToken(req.headers.authorization),
      });

      res.json({ text });
    } catch (err: unknown) {
      const parsed = extractUpstreamErrorInfo(err);
      res.status(parsed.status).json({
        error: parsed.message,
        ...(parsed.code ? { code: parsed.code } : {}),
      });
    }
  });

  /**
   * CORS-safe HTTPS relay for user-configured external AI endpoints (BYOK OpenAI/Anthropic/Custom).
   * Strictly rejects non-HTTPS, localhost, and private/metadata network ranges (SSRF guard).
   */
  app.post('/api/ai/proxy', async (req, res) => {
    try {
      const { endpoint, headers, body } = req.body ?? {};
      const normalizedEndpoint = typeof endpoint === 'string' ? normalizeHttpsInputUrl(endpoint) : '';
      if (!normalizedEndpoint || !isAllowedPublicHttpsUrl(normalizedEndpoint)) {
        res.status(400).json({ error: 'Invalid or disallowed upstream HTTPS URL.' });
        return;
      }
      await assertPublicHttpsDestination(normalizedEndpoint);

      const allowedHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (headers && typeof headers === 'object') {
        const safeKeys = [
          'authorization',
          'x-api-key',
          'anthropic-version',
          'http-referer',
          'x-title',
        ];
        for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
          if (
            safeKeys.includes(k.toLowerCase()) &&
            typeof v === 'string' &&
            !/[\r\n]/.test(v)
          ) {
            allowedHeaders[k] = v;
          }
        }
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), SERVER_PROXY_TIMEOUT_MS);
      try {
        const upstream = await fetch(normalizedEndpoint, {
          method: 'POST',
          headers: allowedHeaders,
          body: JSON.stringify(body ?? {}),
          redirect: 'manual',
          signal: controller.signal,
        });
        if (upstream.status >= 300 && upstream.status < 400) {
          res.status(400).json({ error: 'Upstream redirect rejected for security.' });
          return;
        }
        const text = await readResponseTextWithCap(upstream);
        const rawCt = (upstream.headers.get('content-type') || '').toLowerCase();
        const safeCt = rawCt.includes('application/json')
          ? 'application/json; charset=utf-8'
          : rawCt.includes('text/plain')
            ? 'text/plain; charset=utf-8'
            : 'application/json; charset=utf-8';
        res.status(upstream.status);
        res.setHeader('Content-Type', safeCt);
        res.send(text);
      } finally {
        clearTimeout(timer);
      }
    } catch (err: unknown) {
      const status =
        typeof (err as { status?: unknown })?.status === 'number' &&
        (err as { status: number }).status >= 400 &&
        (err as { status: number }).status < 600
          ? (err as { status: number }).status
          : 502;
      const message = redactSecretsFromText(
        err instanceof Error ? err.message : 'Proxy request failed'
      );
      res.status(status).json({ error: message });
    }
  });

  return app;
}

async function startServer() {
  const app = createApp();

  // Serve cat avatar PNGs with moderate ETag-validated caching so artwork updates apply immediately
  app.use(
    '/cat',
    express.static(path.resolve(__dirname, 'public/cat'), {
      maxAge: '1h',
      immutable: false,
      etag: true,
    })
  );

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VoidCat server running on http://0.0.0.0:${PORT}`);
  });
}

if (process.env.VOIDCAT_TEST_NO_LISTEN !== '1') {
  startServer().catch((err) => {
    console.error('Failed to start VoidCat server:', err);
    process.exit(1);
  });
}
