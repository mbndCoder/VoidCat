/// <reference lib="webworker" />

// Single-threaded WebAssembly worker for dkaraush/tinyasr (zero COOP/COEP headers required).
interface TinyAsrExports {
  memory: WebAssembly.Memory;
  tinyasr_alloc: (n: number) => number;
  tinyasr_dealloc: (ptr: number, n: number) => void;
  tinyasr_clock: () => number;
  tinyasr_load: (
    asrPtr: number,
    asrLen: number,
    vadPtr: number,
    vadLen: number,
    errPtr: number,
    errLen: number
  ) => number;
  tinyasr_set_para: (
    m: number,
    paraPtr: number,
    paraLen: number,
    errPtr: number,
    errLen: number
  ) => number;
  tinyasr_version?: () => number;
  tinyasr_session_new: (
    m: number,
    langPtr: number,
    clockPtr: number,
    beam: number,
    lowCpu: number,
    errPtr: number,
    errLen: number
  ) => number;
  tinyasr_session_push: (s: number, pcmPtr: number, n: number) => number;
  tinyasr_session_finish: (s: number) => number;
  tinyasr_session_free: (s: number) => void;
  tinyasr_free: (m: number) => void;
}

type WorkerInMsg =
  | { type: 'init'; wasm: ArrayBuffer; vad: ArrayBuffer; para: ArrayBuffer | null }
  | { type: 'model'; file: string; buf: ArrayBuffer }
  | { type: 'start'; file: string; lang?: string; langs?: string; startLang?: string; gen?: number }
  | { type: 'audio'; pcm: Float32Array; gen?: number }
  | { type: 'stop'; gen?: number }
  | { type: 'evict'; file: string }
  | { type: 'dispose' };

const BEAM = 1; // Fast greedy second-pass (matches upstream tinyasr web demo)
let exportsRef: TinyAsrExports | null = null;
let vadBytes: Uint8Array | null = null;
let paraBytes: Uint8Array | null = null;
let activeSession = 0;
let activeSessionGen = 0;
const loadedModels = new Map<string, number>();

const decoder = new TextDecoder();
const encoder = new TextEncoder();

function memBytes(): Uint8Array {
  return new Uint8Array(exportsRef!.memory.buffer);
}

function readCString(ptr: number): string {
  if (!ptr || !exportsRef) return '';
  const m = memBytes();
  let end = ptr;
  while (end < m.length && m[end] !== 0) end++;
  return decoder.decode(m.subarray(ptr, end));
}

function putBytes(bytes: Uint8Array): [number, number] {
  const x = exportsRef!;
  const ptr = x.tinyasr_alloc(bytes.length);
  if (!ptr) {
    throw new Error('tinyasr WASM allocation failed');
  }
  memBytes().set(bytes, ptr);
  return [ptr, bytes.length];
}

function putCString(text: string): [number, number] {
  return putBytes(encoder.encode(`${text}\0`));
}

function freeBuf([ptr, len]: [number, number]): void {
  if (ptr) exportsRef?.tinyasr_dealloc(ptr, len);
}

function withPcm(samples: Float32Array, fn: (ptr: number) => number): number {
  const x = exportsRef!;
  const byteLen = samples.length * 4;
  const ptr = x.tinyasr_alloc(byteLen);
  if (!ptr) {
    throw new Error('tinyasr PCM allocation failed');
  }
  new Float32Array(x.memory.buffer, ptr, samples.length).set(samples);
  try {
    return fn(ptr);
  } finally {
    x.tinyasr_dealloc(ptr, byteLen);
  }
}

function finishActiveSession(emitEvents: boolean = true): void {
  if (!activeSession || !exportsRef) return;
  const finishedGen = activeSessionGen;
  const json = readCString(exportsRef.tinyasr_session_finish(activeSession));
  exportsRef.tinyasr_session_free(activeSession);
  activeSession = 0;
  if (emitEvents && json) {
    try {
      self.postMessage({ type: 'events', gen: finishedGen, ev: JSON.parse(json) });
    } catch {
      // ignore malformed finish payload
    }
  }
}

function loadModelBuffer(file: string, raw: ArrayBuffer): void {
  if (loadedModels.has(file)) return;
  const x = exportsRef!;
  if (!vadBytes) throw new Error('Silero VAD is not initialized');
  const asrBuf = putBytes(new Uint8Array(raw));
  const vadBuf = putBytes(vadBytes);
  const errPtr = x.tinyasr_alloc(256);
  if (!errPtr) {
    freeBuf(asrBuf);
    freeBuf(vadBuf);
    throw new Error('tinyasr error buffer allocation failed');
  }
  memBytes()[errPtr] = 0;
  const modelPtr = x.tinyasr_load(asrBuf[0], asrBuf[1], vadBuf[0], vadBuf[1], errPtr, 256);
  freeBuf(asrBuf);
  freeBuf(vadBuf);
  const errMsg = readCString(errPtr);
  x.tinyasr_dealloc(errPtr, 256);
  if (!modelPtr) {
    throw new Error(errMsg || `Failed to load ${file}`);
  }
  if (paraBytes && paraBytes.length > 0) {
    const pBuf = putBytes(paraBytes);
    const pErr = x.tinyasr_alloc(256);
    if (pErr) {
      memBytes()[pErr] = 0;
      x.tinyasr_set_para(modelPtr, pBuf[0], pBuf[1], pErr, 256);
      x.tinyasr_dealloc(pErr, 256);
    }
    freeBuf(pBuf);
  }
  loadedModels.set(file, modelPtr);
}

self.onmessage = async (ev: MessageEvent<WorkerInMsg>) => {
  const m = ev.data;
  try {
    if (m.type === 'init') {
      vadBytes = new Uint8Array(m.vad);
      paraBytes = m.para ? new Uint8Array(m.para) : null;
      const compiled = await WebAssembly.compile(m.wasm);
      const instance = await WebAssembly.instantiate(compiled, {
        env: { now: () => performance.now() / 1000 },
      });
      exportsRef = instance.exports as unknown as TinyAsrExports;
      self.postMessage({ type: 'ready' });
      return;
    }

    if (!exportsRef) {
      throw new Error('tinyasr WASM engine is not ready');
    }

    if (m.type === 'model') {
      loadModelBuffer(m.file, m.buf);
      self.postMessage({ type: 'loaded', file: m.file });
      return;
    }

    if (m.type === 'start') {
      finishActiveSession(false);
      activeSessionGen = m.gen ?? activeSessionGen + 1;
      const modelPtr = loadedModels.get(m.file);
      if (!modelPtr) {
        throw new Error(`Model not loaded: ${m.file}`);
      }
      // API v10 takes exactly ONE language code + clock ptr + beam + lowCpu + err buffer.
      const singleLang = (m.lang || m.startLang || (m.langs ?? '').split(',')[0] || '').trim();
      const lBuf = putCString(singleLang);
      const errPtr = exportsRef.tinyasr_alloc(512);
      if (!errPtr) {
        freeBuf(lBuf);
        throw new Error('tinyasr session error buffer allocation failed');
      }
      memBytes()[errPtr] = 0;
      activeSession = exportsRef.tinyasr_session_new(
        modelPtr,
        lBuf[0],
        exportsRef.tinyasr_clock(),
        BEAM,
        0,
        errPtr,
        512
      );
      const errMsg = readCString(errPtr);
      freeBuf(lBuf);
      exportsRef.tinyasr_dealloc(errPtr, 512);
      if (!activeSession) {
        throw new Error(errMsg || `Could not start recognition for "${singleLang}"`);
      }
      self.postMessage({ type: 'started', file: m.file, gen: activeSessionGen });
      return;
    }

    if (m.type === 'audio') {
      if (!activeSession) return;
      if (m.gen !== undefined && m.gen !== activeSessionGen) return;
      const ptr = withPcm(m.pcm, (pcmPtr) =>
        exportsRef!.tinyasr_session_push(activeSession, pcmPtr, m.pcm.length)
      );
      const json = readCString(ptr);
      if (json) {
        try {
          self.postMessage({ type: 'events', gen: activeSessionGen, ev: JSON.parse(json) });
        } catch {
          // ignore malformed streaming payload
        }
      }
      return;
    }

    if (m.type === 'evict') {
      const ptr = loadedModels.get(m.file);
      if (ptr) {
        if (activeSession) {
          finishActiveSession(false);
        }
        exportsRef.tinyasr_free(ptr);
        loadedModels.delete(m.file);
      }
      return;
    }

    if (m.type === 'stop') {
      if (m.gen !== undefined && activeSessionGen !== 0 && m.gen !== activeSessionGen) {
        return;
      }
      const stoppedGen = m.gen ?? activeSessionGen;
      finishActiveSession(true);
      self.postMessage({ type: 'stopped', gen: stoppedGen });
      return;
    }

    if (m.type === 'dispose') {
      finishActiveSession(false);
      loadedModels.forEach((ptr) => {
        exportsRef?.tinyasr_free(ptr);
      });
      loadedModels.clear();
      self.postMessage({ type: 'disposed' });
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      text: err instanceof Error ? err.message : String(err),
    });
  }
};
