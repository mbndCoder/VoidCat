import { computeVoiceLevelFromRms, type VoiceGateState } from '../core/logic';
import type { SttProvider, SttSessionOptions } from './stt';
import {
  TINYASR_GH_MODELS_BASE,
  TINYASR_GH_WEB_BASE,
  TINYASR_HF_MODELS_BASE,
  TINYASR_PARA_FILE,
  TINYASR_VAD_FILE,
  TINYASR_WASM_PLAIN,
  TINYASR_WASM_RELAXED,
  getDefaultTinyAsrModelForLanguage,
  resolveTinyAsrLangParam,
} from './tinyAsrModels';

const CACHE_NAME = 'voidcat-tinyasr-v1';
const IDB_DB_NAME = 'voidcat-tinyasr-store-v1';
const IDB_STORE_NAME = 'assets';

export interface TinyAsrProgress {
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  stage: 'runtime' | 'model' | 'done';
}

export interface TinyAsrCacheStatus {
  supported: boolean;
  runtimeReady: boolean;
  installedModels: string[];
  totalBytes: number;
  /** True when CacheStorage or IndexedDB threw during inspection; callers must NOT wipe saved flags. */
  hadReadError?: boolean;
}

interface TinyAsrWord {
  text: string;
  join?: boolean;
}

type TinyAsrEvent =
  | { type: 'commit'; words: TinyAsrWord[] }
  | { type: 'replace'; words: TinyAsrWord[] }
  | { type: 'partial'; open: TinyAsrWord[]; tail: TinyAsrWord[] };

interface StoredAssetRecord {
  key: string;
  bytes: ArrayBuffer;
  contentType: string;
  byteLength: number;
}

function hasCacheStorage(): boolean {
  return typeof caches !== 'undefined';
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

interface TauriChannelLike<T = unknown> {
  onmessage: (message: T) => void;
  cleanupCallback?: () => void;
}

interface TauriGlobal {
  core?: {
    invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    Channel?: new <T = unknown>(onmessage?: (message: T) => void) => TauriChannelLike<T>;
  };
  event?: {
    listen?: <T = unknown>(
      event: string,
      handler: (ev: { payload: T }) => void
    ) => Promise<() => void>;
  };
}

function getTauriGlobal(): TauriGlobal | null {
  if (typeof window === 'undefined') return null;
  const t = (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__;
  if (t?.core?.invoke && t?.event?.listen) return t;
  return null;
}

export function isTinyAsrSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof WebAssembly !== 'undefined' &&
    typeof Worker !== 'undefined' &&
    (hasCacheStorage() || hasIndexedDb()) &&
    typeof DecompressionStream !== 'undefined' &&
    (Boolean(getTauriGlobal()) ||
      (typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)))
  );
}

function keyFor(assetName: string): string {
  return `https://voidcat-local-cache.invalid/tinyasr/${assetName}`;
}

function openTinyAsrIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
        db.createObjectStore(IDB_STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IDB_OPEN_FAILED'));
  });
}

async function idbPutAsset(assetName: string, copy: ArrayBuffer, contentType: string): Promise<void> {
  const db = await openTinyAsrIdb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      tx.objectStore(IDB_STORE_NAME).put({
        key: assetName,
        bytes: copy,
        contentType,
        byteLength: copy.byteLength,
      } satisfies StoredAssetRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IDB_PUT_FAILED'));
    });
  } finally {
    db.close();
  }
}

async function idbGetAsset(assetName: string): Promise<ArrayBuffer | null> {
  const db = await openTinyAsrIdb();
  try {
    return await new Promise<ArrayBuffer | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const req = tx.objectStore(IDB_STORE_NAME).get(assetName);
      req.onsuccess = () => {
        const rec = req.result as StoredAssetRecord | undefined;
        resolve(rec?.bytes ?? null);
      };
      req.onerror = () => reject(req.error ?? new Error('IDB_GET_FAILED'));
    });
  } finally {
    db.close();
  }
}

async function idbDeleteAsset(assetName: string): Promise<void> {
  const db = await openTinyAsrIdb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      tx.objectStore(IDB_STORE_NAME).delete(assetName);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IDB_DEL_FAILED'));
    });
  } finally {
    db.close();
  }
}

async function idbClearAllAssets(): Promise<void> {
  const db = await openTinyAsrIdb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      tx.objectStore(IDB_STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IDB_CLEAR_FAILED'));
    });
  } finally {
    db.close();
  }
}

async function idbListAssetMeta(): Promise<Array<{ name: string; byteLength: number }>> {
  const db = await openTinyAsrIdb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const req = tx.objectStore(IDB_STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = (req.result as StoredAssetRecord[] | undefined) ?? [];
        resolve(rows.map((r) => ({ name: r.key, byteLength: r.byteLength ?? r.bytes?.byteLength ?? 0 })));
      };
      req.onerror = () => reject(req.error ?? new Error('IDB_LIST_FAILED'));
    });
  } finally {
    db.close();
  }
}

async function gunzipIfNeeded(buf: ArrayBuffer): Promise<ArrayBuffer> {
  if (buf.byteLength < 2) return buf;
  const head = new Uint8Array(buf, 0, 2);
  if (head[0] !== 0x1f || head[1] !== 0x8b) return buf;
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

async function fetchAssetWithProgress(
  urls: string[],
  onDelta: (bytes: number) => void,
  signal?: AbortSignal
): Promise<{ bytes: Uint8Array; contentType: string }> {
  let lastErr: Error | null = null;
  for (const url of urls) {
    try {
      const res = await fetch(url, { signal, mode: 'cors' });
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status} (${url})`);
        continue;
      }
      const contentType = res.headers.get('content-type') || 'application/octet-stream';
      if (!res.body) {
        const arr = new Uint8Array(await res.arrayBuffer());
        onDelta(arr.byteLength);
        return { bytes: arr, contentType };
      }
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          total += value.byteLength;
          onDelta(value.byteLength);
        }
      }
      const merged = new Uint8Array(total);
      let offset = 0;
      for (const ch of chunks) {
        merged.set(ch, offset);
        offset += ch.byteLength;
      }
      return { bytes: merged, contentType };
    } catch (err) {
      if (signal?.aborted) throw err;
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastErr ?? new Error('Download failed');
}

async function writeAssetBytes(
  assetName: string,
  bytes: Uint8Array,
  contentType: string
): Promise<void> {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  if (hasCacheStorage()) {
    try {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(
        keyFor(assetName),
        new Response(copy.slice(0), {
          headers: {
            'Content-Type': contentType,
            'Content-Length': String(bytes.byteLength),
          },
        })
      );
      return;
    } catch {
      // Fall through to IndexedDB on restricted schemes (tauri://, capacitor://, private mode)
    }
  }
  if (hasIndexedDb()) {
    await idbPutAsset(assetName, copy, contentType);
    return;
  }
  throw new Error('TINYASR_STORAGE_UNAVAILABLE');
}

async function deleteAssetBytes(assetName: string): Promise<void> {
  if (hasCacheStorage()) {
    try {
      const cache = await caches.open(CACHE_NAME);
      await cache.delete(keyFor(assetName));
    } catch {
      // ignore
    }
  }
  if (hasIndexedDb()) {
    try {
      await idbDeleteAsset(assetName);
    } catch {
      // ignore
    }
  }
}

async function getCachedBuffer(assetName: string): Promise<ArrayBuffer | null> {
  if (hasCacheStorage()) {
    try {
      const cache = await caches.open(CACHE_NAME);
      const hit = await cache.match(keyFor(assetName));
      if (hit) return await hit.arrayBuffer();
    } catch {
      // Fall through to IndexedDB
    }
  }
  if (hasIndexedDb()) {
    try {
      return await idbGetAsset(assetName);
    } catch {
      return null;
    }
  }
  return null;
}

export async function getTinyAsrCacheStatus(): Promise<TinyAsrCacheStatus> {
  const supported = isTinyAsrSupported();
  if (!supported) {
    return { supported: false, runtimeReady: false, installedModels: [], totalBytes: 0 };
  }
  let hasWasm = false;
  let hasVad = false;
  let totalBytes = 0;
  let hadReadError = false;
  const installedModels: string[] = [];
  const seenNames = new Set<string>();

  const ingest = (name: string, len: number) => {
    if (!name || seenNames.has(name)) return;
    seenNames.add(name);
    if (name === TINYASR_WASM_PLAIN || name === TINYASR_WASM_RELAXED) hasWasm = true;
    if (name === TINYASR_VAD_FILE) hasVad = true;
    if (name.endsWith('.tzf.gz')) {
      installedModels.push(name.replace(/\.gz$/, ''));
    }
    if (Number.isFinite(len) && len > 0) totalBytes += len;
  };

  if (hasCacheStorage()) {
    try {
      const cache = await caches.open(CACHE_NAME);
      const keys = await cache.keys();
      for (const req of keys) {
        const name = req.url.split('/').pop() ?? '';
        const res = await cache.match(req);
        const len = Number(res?.headers.get('content-length') ?? 0);
        ingest(name, len);
      }
    } catch {
      hadReadError = true;
    }
  }
  if (hasIndexedDb()) {
    try {
      const rows = await idbListAssetMeta();
      for (const row of rows) {
        ingest(row.name, row.byteLength);
      }
    } catch {
      hadReadError = true;
    }
  }

  return {
    supported: true,
    runtimeReady: hasWasm && hasVad,
    installedModels: Array.from(new Set(installedModels)),
    totalBytes,
    ...(hadReadError ? { hadReadError: true } : {}),
  };
}

let activeDownloadCount = 0;

function hasGzipMagic(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

export async function downloadTinyAsrPack(
  modelFile: string,
  expectedModelMb: number,
  onProgress: (p: TinyAsrProgress) => void,
  signal?: AbortSignal
): Promise<void> {
  if (!isTinyAsrSupported()) {
    throw new Error('TINYASR_UNSUPPORTED');
  }

  activeDownloadCount += 1;
  try {
    const status = await getTinyAsrCacheStatus();
    const estRuntimeBytes = status.runtimeReady ? 0 : Math.round(3.55 * 1024 * 1024);
    const estModelBytes = Math.round(expectedModelMb * 1024 * 1024);
    const totalBytes = Math.max(1, estRuntimeBytes + estModelBytes);
    let loadedBytes = 0;

    const report = (stage: TinyAsrProgress['stage'], delta = 0) => {
      loadedBytes += delta;
      const pct =
        stage === 'done' ? 100 : Math.min(99, Math.round((loadedBytes / totalBytes) * 100));
      onProgress({ loadedBytes, totalBytes, percent: pct, stage });
    };

    if (!status.runtimeReady) {
      report('runtime');
      const cachedPlain = await getCachedBuffer(TINYASR_WASM_PLAIN);
      const cachedRelaxed = await getCachedBuffer(TINYASR_WASM_RELAXED);
      if (!cachedPlain && !cachedRelaxed) {
        let saved = false;
        try {
          const relaxed = await fetchAssetWithProgress(
            [`${TINYASR_GH_WEB_BASE}${TINYASR_WASM_RELAXED}`],
            (d) => report('runtime', d),
            signal
          );
          const copy = new ArrayBuffer(relaxed.bytes.byteLength);
          new Uint8Array(copy).set(relaxed.bytes);
          if (WebAssembly.validate(copy)) {
            await writeAssetBytes(TINYASR_WASM_RELAXED, relaxed.bytes, 'application/wasm');
            saved = true;
          }
        } catch (err) {
          if (signal?.aborted) throw err;
        }
        if (!saved) {
          const plain = await fetchAssetWithProgress(
            [`${TINYASR_GH_WEB_BASE}${TINYASR_WASM_PLAIN}`],
            (d) => report('runtime', d),
            signal
          );
          const plainCopy = new ArrayBuffer(plain.bytes.byteLength);
          new Uint8Array(plainCopy).set(plain.bytes);
          if (!WebAssembly.validate(plainCopy)) {
            throw new Error('TINYASR_WASM_INVALID');
          }
          await writeAssetBytes(TINYASR_WASM_PLAIN, plain.bytes, 'application/wasm');
        }
      }

      if (!(await getCachedBuffer(TINYASR_VAD_FILE))) {
        const vad = await fetchAssetWithProgress(
          [
            `${TINYASR_GH_MODELS_BASE}${TINYASR_VAD_FILE}`,
            `${TINYASR_HF_MODELS_BASE}${TINYASR_VAD_FILE}`,
          ],
          (d) => report('runtime', d),
          signal
        );
        if (!hasGzipMagic(vad.bytes)) {
          throw new Error('TINYASR_VAD_CORRUPT');
        }
        await writeAssetBytes(TINYASR_VAD_FILE, vad.bytes, 'application/gzip');
      }

      if (!(await getCachedBuffer(TINYASR_PARA_FILE))) {
        try {
          const para = await fetchAssetWithProgress(
            [
              `${TINYASR_GH_MODELS_BASE}${TINYASR_PARA_FILE}`,
              `${TINYASR_HF_MODELS_BASE}${TINYASR_PARA_FILE}`,
            ],
            (d) => report('runtime', d),
            signal
          );
          if (hasGzipMagic(para.bytes)) {
            await writeAssetBytes(TINYASR_PARA_FILE, para.bytes, 'application/gzip');
          }
        } catch (err) {
          if (signal?.aborted) throw err;
          // tinypar is optional (paragraph breaks)
        }
      }
    }

    const gzName = modelFile.endsWith('.gz') ? modelFile : `${modelFile}.gz`;
    report('model');
    const model = await fetchAssetWithProgress(
      [`${TINYASR_GH_MODELS_BASE}${gzName}`, `${TINYASR_HF_MODELS_BASE}${gzName}`],
      (d) => report('model', d),
      signal
    );
    if (!hasGzipMagic(model.bytes)) {
      throw new Error('TINYASR_MODEL_CORRUPT');
    }
    await writeAssetBytes(gzName, model.bytes, 'application/gzip');

    // Request persistent storage so mobile browsers & WebViews retain the downloaded model
    try {
      await navigator.storage?.persist?.();
    } catch {
      // non-fatal
    }

    report('done');
  } finally {
    activeDownloadCount = Math.max(0, activeDownloadCount - 1);
  }
}

export async function deleteTinyAsrPack(modelFile: string): Promise<void> {
  const gzName = modelFile.endsWith('.gz') ? modelFile : `${modelFile}.gz`;
  await deleteAssetBytes(gzName);
  tinyAsrRuntime.evictModel(modelFile);
  if (activeDownloadCount > 0) return;
  const after = await getTinyAsrCacheStatus();
  if (after.installedModels.length === 0 && activeDownloadCount === 0) {
    if (hasCacheStorage()) {
      try {
        await caches.delete(CACHE_NAME);
      } catch {
        // ignore
      }
    }
    if (hasIndexedDb()) {
      try {
        await idbClearAllAssets();
      } catch {
        // ignore
      }
    }
    tinyAsrRuntime.dispose();
  }
}

function formatWords(words: TinyAsrWord[]): string {
  let out = '';
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!w || typeof w.text !== 'string') continue;
    if (w.text === '\n' || w.text === '\n\n') {
      out += w.text;
      continue;
    }
    if (out.length > 0 && !out.endsWith('\n') && !w.join) {
      out += ' ';
    }
    out += w.text;
  }
  return out;
}

const WORKLET_CODE = `class VoidCatResampler extends AudioWorkletProcessor {
  constructor() {
    super();
    this.r = sampleRate / 16000;
    this.t = 0;
    this.p = 0;
    this.q = 0;
    this.o = [];
  }
  process(inputs) {
    const c = inputs[0] && inputs[0][0];
    if (!c || c.length === 0) return true;
    const r = this.r;
    const n = c.length;
    const x = new Float32Array(n);
    for (let j = 0; j < n; j++) {
      const a = j > 0 ? c[j - 1] : this.p;
      const b = c[j];
      const d = j + 1 < n ? c[j + 1] : c[j];
      x[j] = r >= 2 ? (a + b + d) / 3 : b;
    }
    let t = this.t;
    while (t < n - 1) {
      const k = Math.floor(t);
      const f = t - k;
      const a = k < 0 ? this.q : x[k];
      this.o.push(a + (x[k + 1] - a) * f);
      t += r;
    }
    this.t = t - n;
    this.p = c[n - 1];
    this.q = x[n - 1];
    if (this.o.length >= 640) {
      const out = Float32Array.from(this.o);
      this.o = [];
      this.port.postMessage(out, [out.buffer]);
    }
    return true;
  }
}
registerProcessor('voidcat-resampler', VoidCatResampler);`;

class TinyAsrRuntime implements SttProvider {
  private worker: Worker | null = null;
  private workerReady = false;
  private loadedModels = new Set<string>();
  private pendingInit: Promise<void> | null = null;
  private pendingModelLoads = new Map<string, Promise<void>>();
  private waitReady: { resolve: () => void; reject: (err: Error) => void } | null = null;
  private waitModel = new Map<string, { resolve: () => void; reject: (err: Error) => void }>();

  private activeOpts: SttSessionOptions | null = null;
  private sessionGen = 0;
  private basePrefix = '';
  private committedWords: TinyAsrWord[] = [];
  private openWords: TinyAsrWord[] = [];
  private tailWords: TinyAsrWord[] = [];
  private isListening = false;
  private isStopping = false;
  private gateState: VoiceGateState = { level: 0, noiseFloor: 0.012 };

  private audioStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private workletBlobUrl: string | null = null;
  private nativeMicActive = false;
  private nativeMicChannel: TauriChannelLike<ArrayBuffer | Uint8Array | number[]> | null = null;
  private nativeUnlistenPcm: (() => void) | null = null;
  private nativeUnlistenErr: (() => void) | null = null;
  private lastLevelEmitAt = 0;
  private visListenerAttached = false;
  private configuredModelFile: string | null = null;

  setConfiguredModelFile(file: string | null): void {
    this.configuredModelFile = file;
  }

  private readonly handleVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden' && this.isListening) {
      this.stop();
    }
  };

  isSupported(): boolean {
    return isTinyAsrSupported();
  }

  evictModel(file: string): void {
    this.loadedModels.delete(file);
    if (this.worker && this.workerReady) {
      this.worker.postMessage({ type: 'evict', file });
    }
  }

  dispose(): void {
    this.stop();
    const disposedErr = new Error('TINYASR_DISPOSED');
    if (this.waitReady) {
      this.waitReady.reject(disposedErr);
      this.waitReady = null;
    }
    this.waitModel.forEach((w) => w.reject(disposedErr));
    this.waitModel.clear();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.workerReady = false;
    this.loadedModels.clear();
    this.pendingInit = null;
    this.pendingModelLoads.clear();
  }

  private emitTranscript(): void {
    const body = formatWords([...this.committedWords, ...this.openWords, ...this.tailWords]).trim();
    const combined = [this.basePrefix, body].filter((p) => p.length > 0).join(' ').replace(/[ \t]+/g, ' ').trim();
    this.activeOpts?.onChunk(combined);
  }

  private handleWorkerMessage(msg: {
    type: string;
    file?: string;
    gen?: number;
    ev?: TinyAsrEvent[];
    text?: string;
  }): void {
    if (msg.type === 'ready') {
      this.workerReady = true;
      this.waitReady?.resolve();
      this.waitReady = null;
      return;
    }
    if (msg.type === 'loaded' && msg.file) {
      this.loadedModels.add(msg.file);
      this.waitModel.get(msg.file)?.resolve();
      this.waitModel.delete(msg.file);
      return;
    }
    if (msg.type === 'events' && Array.isArray(msg.ev)) {
      if (!this.activeOpts) return;
      if (msg.gen !== undefined && msg.gen !== this.sessionGen) return;
      for (const e of msg.ev) {
        if (e.type === 'commit') {
          this.committedWords.push(...e.words);
          this.openWords = [];
          this.tailWords = [];
        } else if (e.type === 'replace') {
          this.committedWords = [...e.words];
          this.openWords = [];
          this.tailWords = [];
        } else if (e.type === 'partial') {
          this.openWords = e.open ?? [];
          this.tailWords = e.tail ?? [];
        }
      }
      this.emitTranscript();
      return;
    }
    if (msg.type === 'stopped') {
      // Ignore stale stopped notifications from an earlier canceled session so restarts never auto-shutoff
      if (!this.isStopping || (msg.gen !== undefined && msg.gen !== this.sessionGen)) {
        return;
      }
      this.isStopping = false;
      const opts = this.activeOpts;
      this.activeOpts = null;
      opts?.onLevel?.(0);
      opts?.onStateChange(false);
      return;
    }
    if (msg.type === 'error') {
      const err = new Error(msg.text || 'tinyasr error');
      if (this.waitReady) {
        this.waitReady.reject(err);
        this.waitReady = null;
      }
      this.waitModel.forEach((w) => w.reject(err));
      this.waitModel.clear();
      this.isListening = false;
      this.isStopping = false;
      this.teardownAudio();
      const opts = this.activeOpts;
      this.activeOpts = null;
      opts?.onLevel?.(0);
      opts?.onStateChange(false);
      opts?.onError(err.message);
    }
  }

  private async ensureWorker(): Promise<void> {
    if (this.worker && this.workerReady) return;
    if (this.pendingInit) return this.pendingInit;

    this.pendingInit = (async () => {
      const wasmRelaxed = await getCachedBuffer(TINYASR_WASM_RELAXED);
      const wasmPlain = await getCachedBuffer(TINYASR_WASM_PLAIN);
      const wasm = wasmRelaxed ?? wasmPlain;
      const vadGz = await getCachedBuffer(TINYASR_VAD_FILE);
      if (!wasm || !vadGz) {
        throw new Error('TINYASR_NOT_DOWNLOADED');
      }
      const vad = await gunzipIfNeeded(vadGz);
      const paraGz = await getCachedBuffer(TINYASR_PARA_FILE);
      const para = paraGz ? await gunzipIfNeeded(paraGz) : null;

      const bootWorker = async (wasmBuf: ArrayBuffer, vadBuf: ArrayBuffer, paraBuf: ArrayBuffer | null) => {
        if (this.worker) {
          try {
            this.worker.terminate();
          } catch {
            // ignore
          }
          this.worker = null;
        }
        const worker = new Worker(new URL('./tinyAsrWorker.ts', import.meta.url), {
          type: 'module',
        });
        this.worker = worker;
        worker.onmessage = (ev) => this.handleWorkerMessage(ev.data);
        worker.onerror = (ev) => {
          const err = new Error(ev.message || 'tinyasr worker crashed');
          if (this.waitReady) {
            this.waitReady.reject(err);
            this.waitReady = null;
          }
          this.waitModel.forEach((w) => w.reject(err));
          this.waitModel.clear();
        };

        await new Promise<void>((resolve, reject) => {
          const timeoutId = setTimeout(() => {
            if (this.waitReady) {
              this.waitReady = null;
              reject(new Error('TINYASR_INIT_TIMEOUT'));
            }
          }, 15_000);
          this.waitReady = {
            resolve: () => {
              clearTimeout(timeoutId);
              resolve();
            },
            reject: (e) => {
              clearTimeout(timeoutId);
              reject(e);
            },
          };
          const transfer: Transferable[] = [wasmBuf, vadBuf];
          if (paraBuf) transfer.push(paraBuf);
          worker.postMessage({ type: 'init', wasm: wasmBuf, vad: vadBuf, para: paraBuf }, transfer);
        });
      };

      try {
        await bootWorker(wasm.slice(0), vad.slice(0), para ? para.slice(0) : null);
      } catch (firstErr) {
        // If relaxed-SIMD WASM passed validate() but crashed at runtime on mobile WebView, retry plain WASM
        if (wasmRelaxed) {
          let fallbackPlain = wasmPlain;
          if (!fallbackPlain) {
            const fetched = await fetchAssetWithProgress(
              [`${TINYASR_GH_WEB_BASE}${TINYASR_WASM_PLAIN}`],
              () => undefined
            );
            await writeAssetBytes(TINYASR_WASM_PLAIN, fetched.bytes, 'application/wasm');
            await deleteAssetBytes(TINYASR_WASM_RELAXED);
            const plainCopy = new ArrayBuffer(fetched.bytes.byteLength);
            new Uint8Array(plainCopy).set(fetched.bytes);
            fallbackPlain = plainCopy;
          }
          await bootWorker(fallbackPlain.slice(0), vad.slice(0), para ? para.slice(0) : null);
        } else {
          throw firstErr;
        }
      }
    })();

    try {
      await this.pendingInit;
    } catch (err) {
      this.pendingInit = null;
      throw err;
    }
  }

  private async ensureModelLoaded(modelFile: string): Promise<void> {
    if (this.loadedModels.has(modelFile)) return;
    const inflight = this.pendingModelLoads.get(modelFile);
    if (inflight) return inflight;

    const promise = (async () => {
      await this.ensureWorker();
      const gzName = modelFile.endsWith('.gz') ? modelFile : `${modelFile}.gz`;
      const gzBuf = await getCachedBuffer(gzName);
      if (!gzBuf) throw new Error('TINYASR_MODEL_MISSING');
      const rawBuf = await gunzipIfNeeded(gzBuf);
      await new Promise<void>((resolve, reject) => {
        this.waitModel.set(modelFile, { resolve, reject });
        this.worker!.postMessage({ type: 'model', file: modelFile, buf: rawBuf }, [rawBuf]);
      });
    })();

    this.pendingModelLoads.set(modelFile, promise);
    try {
      await promise;
    } finally {
      this.pendingModelLoads.delete(modelFile);
    }
  }

  private pushAudioChunk(chunk: Float32Array): void {
    if (!this.isListening || !this.worker) return;
    let sumSq = 0;
    for (let i = 0; i < chunk.length; i++) {
      sumSq += chunk[i] * chunk[i];
    }
    const rms = Math.sqrt(sumSq / Math.max(1, chunk.length));
    this.gateState = computeVoiceLevelFromRms(rms, this.gateState);
    const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowPerf - this.lastLevelEmitAt >= 80) {
      this.lastLevelEmitAt = nowPerf;
      this.activeOpts?.onLevel?.(this.gateState.level);
    }

    const copy = new Float32Array(chunk.length);
    copy.set(chunk);
    this.worker.postMessage({ type: 'audio', gen: this.sessionGen, pcm: copy }, [copy.buffer]);
  }

  private attachScriptProcessorFallback(ctx: AudioContext, src: MediaStreamAudioSourceNode): void {
    const node = ctx.createScriptProcessor(2048, 1, 1);
    const ratio = ctx.sampleRate / 16000;
    let accum: number[] = [];
    node.onaudioprocess = (ev) => {
      if (!this.isListening) return;
      const input = ev.inputBuffer.getChannelData(0);
      for (let t = 0; t < input.length - 1; t += ratio) {
        const k = Math.floor(t);
        const f = t - k;
        accum.push(input[k] + (input[k + 1] - input[k]) * f);
      }
      if (accum.length >= 640) {
        this.pushAudioChunk(Float32Array.from(accum));
        accum = [];
      }
    };
    src.connect(node);
    node.connect(ctx.destination);
    this.scriptNode = node;
  }

  private lastNativeMicError: string | null = null;

  private async openNativeTauriMic(): Promise<boolean> {
    this.lastNativeMicError = null;
    const tauri = getTauriGlobal();
    if (!tauri?.core?.invoke || !tauri?.core?.Channel || !tauri?.event?.listen) return false;

    const myGen = this.sessionGen;
    // Consume raw binary Int16 LE PCM straight from Rust cpal via Tauri Channel
    // (eliminates JSON float serialization overhead & GC pressure on WebKitGTK).
    const onAudio = new tauri.core.Channel<ArrayBuffer | Uint8Array | number[]>((payload) => {
      if (!this.isListening || this.sessionGen !== myGen) return;
      let bytes: Uint8Array | null = null;
      if (payload instanceof ArrayBuffer) {
        bytes = new Uint8Array(payload);
      } else if (payload instanceof Uint8Array) {
        bytes = payload;
      } else if (Array.isArray(payload) && payload.length >= 2) {
        bytes = Uint8Array.from(payload);
      }
      if (!bytes || bytes.byteLength < 2) return;
      const sampleCount = bytes.byteLength >> 1;
      const aligned =
        bytes.byteOffset % 2 === 0
          ? new Int16Array(bytes.buffer, bytes.byteOffset, sampleCount)
          : new Int16Array(bytes.slice().buffer);
      const floats = new Float32Array(sampleCount);
      for (let i = 0; i < sampleCount; i++) {
        floats[i] = aligned[i] / 32768;
      }
      this.pushAudioChunk(floats);
    });
    const unlistenErr = await tauri.event.listen<string>('voidcat-native-mic-error', (ev) => {
      if (!this.isListening || this.sessionGen !== myGen) return;
      const msg = String(ev.payload || 'AUDIO_OPEN_FAILED');
      this.isListening = false;
      this.teardownAudio();
      const opts = this.activeOpts;
      this.activeOpts = null;
      opts?.onLevel?.(0);
      opts?.onStateChange(false);
      opts?.onError(msg);
    });
    if (!this.isListening || this.sessionGen !== myGen) {
      unlistenErr();
      return true;
    }
    this.nativeMicChannel = onAudio;
    this.nativeUnlistenPcm = null;
    this.nativeUnlistenErr = unlistenErr;

    try {
      await tauri.core.invoke('start_native_mic', { onAudio });
      if (!this.isListening || this.sessionGen !== myGen) {
        void tauri.core.invoke('stop_native_mic').catch(() => undefined);
        this.teardownAudio();
        return true;
      }
      this.nativeMicActive = true;
      return true;
    } catch (err) {
      try {
        this.nativeMicChannel?.cleanupCallback?.();
      } catch {
        // ignore
      }
      this.nativeMicChannel = null;
      this.nativeUnlistenErr?.();
      this.nativeUnlistenErr = null;
      this.lastNativeMicError = err instanceof Error ? err.message : String(err);
      return false;
    }
  }

  private async openAudioPipeline(myGen: number): Promise<void> {
    this.lastNativeMicError = null;
    // On desktop Tauri (Linux AppImage/deb/rpm, Windows exe/msi, macOS dmg), prefer native cpal
    // 16 kHz PCM capture so broken AppImage GStreamer plugins and WebView quirks never break voice.
    if (getTauriGlobal()) {
      const startedNative = await this.openNativeTauriMic();
      if (startedNative) return;
      if (!this.isListening || this.sessionGen !== myGen) return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      if (this.lastNativeMicError) {
        throw new Error(this.lastNativeMicError);
      }
      if (typeof window !== 'undefined' && window.isSecureContext === false) {
        throw new Error('INSECURE_CONTEXT');
      }
      throw new Error('NO_MICROPHONE_FOUND');
    }

    const isPermissionError = (err: unknown): boolean => {
      const name = err instanceof Error ? err.name : '';
      return name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError';
    };
    const isBusyError = (err: unknown): boolean => {
      const name = err instanceof Error ? err.name : '';
      return name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError';
    };

    const tryAcquire = async (constraints: MediaStreamConstraints): Promise<MediaStream> => {
      return navigator.mediaDevices.getUserMedia(constraints);
    };

    // Progressive constraint ladder avoids OverconstrainedError ("Invalid constraint") on
    // Linux WebKitGTK/PipeWire, Firefox, and desktop audio drivers without affecting mobile.
    let stream: MediaStream | null = null;
    let lastErr: unknown = null;
    const candidateConstraints: MediaStreamConstraints[] = [
      { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } },
      { audio: true },
    ];

    for (const c of candidateConstraints) {
      try {
        stream = await tryAcquire(c);
        break;
      } catch (err) {
        if (isPermissionError(err)) throw new Error('MIC_PERMISSION_DENIED');
        lastErr = err;
      }
    }

    if (!stream && typeof navigator.mediaDevices.enumerateDevices === 'function') {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const mics = devices.filter((d) => d.kind === 'audioinput');
        if (mics.length === 0) {
          // Do NOT mask NotReadableError / AbortError / busy mic or native cpal error behind a fake NO_MICROPHONE_FOUND
          if (isBusyError(lastErr)) throw new Error('MIC_BUSY_OR_UNREADABLE');
          if (isPermissionError(lastErr)) throw new Error('MIC_PERMISSION_DENIED');
          if (this.lastNativeMicError) throw new Error(this.lastNativeMicError);
          throw new Error('NO_MICROPHONE_FOUND');
        }
        for (const mic of mics) {
          if (!mic.deviceId) continue;
          try {
            stream = await tryAcquire({ audio: { deviceId: { ideal: mic.deviceId } } });
            break;
          } catch (err) {
            if (isPermissionError(err)) throw new Error('MIC_PERMISSION_DENIED');
            lastErr = err;
          }
        }
      } catch (enumErr) {
        if (
          enumErr instanceof Error &&
          (enumErr.message === 'NO_MICROPHONE_FOUND' ||
            enumErr.message === 'MIC_BUSY_OR_UNREADABLE' ||
            enumErr.message === 'MIC_PERMISSION_DENIED' ||
            (this.lastNativeMicError !== null && enumErr.message === this.lastNativeMicError))
        ) {
          throw enumErr;
        }
        if (isPermissionError(enumErr)) throw new Error('MIC_PERMISSION_DENIED');
        lastErr = lastErr ?? enumErr;
      }
    }

    if (!stream) {
      const name = lastErr instanceof Error ? lastErr.name : '';
      const rawMsg = lastErr instanceof Error ? lastErr.message : String(lastErr ?? '');
      if (isBusyError(lastErr)) {
        throw new Error('MIC_BUSY_OR_UNREADABLE');
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        if (this.lastNativeMicError) throw new Error(this.lastNativeMicError);
        throw new Error('NO_MICROPHONE_FOUND');
      }
      if (
        name === 'OverconstrainedError' ||
        name === 'ConstraintNotSatisfiedError' ||
        /invalid constraint/i.test(rawMsg)
      ) {
        throw new Error('AUDIO_CONSTRAINT_UNSUPPORTED');
      }
      throw lastErr instanceof Error ? lastErr : new Error(rawMsg || 'AUDIO_OPEN_FAILED');
    }

    if (!this.isListening || this.sessionGen !== myGen) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('AudioContext unavailable');
    }
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await Promise.race([
        ctx.resume().catch(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, 1500)),
      ]);
    }
    if (!this.isListening || this.sessionGen !== myGen) {
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close().catch(() => undefined);
      return;
    }
    let src: MediaStreamAudioSourceNode;
    try {
      src = ctx.createMediaStreamSource(stream);
    } catch (srcErr) {
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close().catch(() => undefined);
      throw srcErr;
    }
    this.audioStream = stream;
    this.audioCtx = ctx;

    if (ctx.audioWorklet) {
      try {
        this.workletBlobUrl = URL.createObjectURL(
          new Blob([WORKLET_CODE], { type: 'text/javascript' })
        );
        await ctx.audioWorklet.addModule(this.workletBlobUrl);
        if (!this.isListening || this.sessionGen !== myGen) {
          this.teardownAudio();
          return;
        }
        const node = new AudioWorkletNode(ctx, 'voidcat-resampler');
        node.port.onmessage = (ev) => {
          if (ev.data instanceof Float32Array) {
            this.pushAudioChunk(ev.data);
          }
        };
        src.connect(node);
        this.workletNode = node;
        return;
      } catch {
        if (this.workletBlobUrl) {
          URL.revokeObjectURL(this.workletBlobUrl);
          this.workletBlobUrl = null;
        }
      }
    }
    this.attachScriptProcessorFallback(ctx, src);
  }

  private teardownAudio(): void {
    if (this.nativeMicActive) {
      this.nativeMicActive = false;
      const tauri = getTauriGlobal();
      void tauri?.core?.invoke?.('stop_native_mic').catch(() => undefined);
    }
    if (this.nativeMicChannel) {
      try {
        this.nativeMicChannel.cleanupCallback?.();
      } catch {
        // ignore
      }
      this.nativeMicChannel = null;
    }
    if (this.nativeUnlistenPcm) {
      try {
        this.nativeUnlistenPcm();
      } catch {
        // ignore
      }
      this.nativeUnlistenPcm = null;
    }
    if (this.nativeUnlistenErr) {
      try {
        this.nativeUnlistenErr();
      } catch {
        // ignore
      }
      this.nativeUnlistenErr = null;
    }
    if (this.workletNode) {
      try {
        this.workletNode.disconnect();
      } catch {
        // ignore
      }
      this.workletNode = null;
    }
    if (this.scriptNode) {
      try {
        this.scriptNode.disconnect();
      } catch {
        // ignore
      }
      this.scriptNode = null;
    }
    if (this.workletBlobUrl) {
      URL.revokeObjectURL(this.workletBlobUrl);
      this.workletBlobUrl = null;
    }
    if (this.audioStream) {
      this.audioStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      this.audioStream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
    if (this.visListenerAttached && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibility);
      this.visListenerAttached = false;
    }
  }

  start(opts: SttSessionOptions): void {
    this.cancel();
    if (!this.isSupported()) {
      opts.onStateChange(false);
      opts.onError(
        (opts.lang || '').toLowerCase().startsWith('fa')
          ? 'مرورگر فعلی از افزونه صوتی آفلاین (WASM) پشتیبانی نمی‌کند.'
          : 'This browser does not support the offline WASM voice plugin.'
      );
      return;
    }

    const myGen = ++this.sessionGen;
    this.activeOpts = opts;
    this.basePrefix = (opts.initialText ?? '').trim();
    this.committedWords = [];
    this.openWords = [];
    this.tailWords = [];
    this.gateState = { level: 0, noiseFloor: 0.012 };
    this.isListening = true;
    this.isStopping = false;

    if (typeof document !== 'undefined' && !this.visListenerAttached) {
      document.addEventListener('visibilitychange', this.handleVisibility);
      this.visListenerAttached = true;
    }
    opts.onStateChange(true);
    opts.onLevel?.(0);

    const modelFile =
      this.configuredModelFile ?? getDefaultTinyAsrModelForLanguage(opts.lang).file;
    const { langs, startLang } = resolveTinyAsrLangParam(modelFile, opts.lang);

    void (async () => {
      try {
        await this.ensureModelLoaded(modelFile);
        if (!this.isListening || this.sessionGen !== myGen) return;
        const singleLang = (startLang || langs.split(',')[0] || '').trim();
        this.worker?.postMessage({ type: 'start', file: modelFile, lang: singleLang, gen: myGen });
        await this.openAudioPipeline(myGen);
      } catch (err) {
        if (!this.isListening || this.sessionGen !== myGen) return;
        this.isListening = false;
        this.teardownAudio();
        if (this.worker && this.workerReady) {
          this.worker.postMessage({ type: 'stop', gen: myGen });
        }
        opts.onLevel?.(0);
        opts.onStateChange(false);
        this.activeOpts = null;
        const isFa = (opts.lang || '').toLowerCase().startsWith('fa');
        const msg = err instanceof Error ? err.message : String(err);
        if (msg === 'TINYASR_NOT_DOWNLOADED' || msg === 'TINYASR_MODEL_MISSING') {
          opts.onError(
            isFa
              ? 'بسته صوتی آفلاین هنوز دانلود نشده است. از تنظیمات دانلودش کنید.'
              : 'Offline voice pack is not downloaded yet. Download it in Settings.'
          );
        } else if (msg === 'MIC_PERMISSION_DENIED') {
          opts.onError(
            isFa
              ? 'دسترسی میکروفون داده نشده. از تنظیمات دستگاه اجازه میکروفون را برای VoidCat روشن کن.'
              : 'Microphone permission denied. Enable microphone access for VoidCat in device settings.'
          );
        } else if (msg === 'INSECURE_CONTEXT') {
          opts.onError(
            isFa
              ? 'دسترسی به میکروفون فقط روی HTTPS یا localhost یا نسخهٔ نصب‌شده فعال است.'
              : 'Microphone access requires HTTPS, localhost, or the installed desktop/mobile app.'
          );
        } else if (msg === 'MIC_BUSY_OR_UNREADABLE') {
          opts.onError(
            isFa
              ? 'میکروفون توسط برنامهٔ دیگری درگیر است یا قابل خواندن نبود. برنامهٔ دیگر را ببند و دوباره بزن.'
              : 'The microphone is busy or unreadable (possibly used by another app). Close it and try again.'
          );
        } else if (msg === 'NO_MICROPHONE_FOUND') {
          opts.onError(
            isFa
              ? 'میکروفون فعالی روی این دستگاه پیدا نشد. اتصال میکروفون را بررسی کن.'
              : 'No active microphone was found on this device. Check your audio input device.'
          );
        } else if (msg === 'AUDIO_CONSTRAINT_UNSUPPORTED') {
          opts.onError(
            isFa
              ? 'درایور صوتی این دستگاه اجازه ضبط با تنظیمات فعلی را نداد. میکروفون پیش‌فرض سیستم را بررسی کن یا تایپ کن.'
              : 'This device audio driver rejected the microphone capture request. Check your default input device or type instead.'
          );
        } else if (msg === 'TINYASR_INIT_TIMEOUT') {
          opts.onError(
            isFa
              ? 'راه‌اندازی موتور صوتی آفلاین زمان برد و متوقف شد. دوباره بزن یا بسته را از تنظیمات حذف و مجدد دانلود کن.'
              : 'Offline voice engine timed out starting. Try again or re-download the pack in Settings.'
          );
        } else {
          opts.onError(isFa ? `خطای افزونه صوتی آفلاین: ${msg}` : `Offline voice error: ${msg}`);
        }
      }
    })();
  }

  /** Stop recording AND discard any queued transcript chunks (use on form submit / clear / unmount). */
  cancel(): void {
    const cancelledGen = this.sessionGen;
    this.sessionGen += 1;
    const prevOpts = this.activeOpts;
    this.activeOpts = null;
    this.basePrefix = '';
    this.committedWords = [];
    this.openWords = [];
    this.tailWords = [];
    this.isListening = false;
    this.isStopping = false;
    this.teardownAudio();
    if (this.worker && this.workerReady) {
      this.worker.postMessage({ type: 'stop', gen: cancelledGen });
    }
    prevOpts?.onLevel?.(0);
    prevOpts?.onStateChange(false);
  }

  stop(): void {
    if (!this.isListening && !this.isStopping) {
      this.teardownAudio();
      return;
    }
    this.isListening = false;
    this.teardownAudio();
    if (this.worker && this.workerReady) {
      this.isStopping = true;
      const myGen = this.sessionGen;
      this.worker.postMessage({ type: 'stop', gen: myGen });
      // Safety fallback in case worker takes unusually long to finalize
      setTimeout(() => {
        if (this.isStopping && this.sessionGen === myGen) {
          this.isStopping = false;
          this.activeOpts?.onLevel?.(0);
          this.activeOpts?.onStateChange(false);
          this.activeOpts = null;
        }
      }, 4000);
    } else {
      this.activeOpts?.onLevel?.(0);
      this.activeOpts?.onStateChange(false);
      this.activeOpts = null;
    }
  }
}

export const tinyAsrRuntime = new TinyAsrRuntime();
export const tinyAsrProvider: SttProvider = tinyAsrRuntime;
