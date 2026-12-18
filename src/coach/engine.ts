// The compiler and runner workers, outside React. Components read the
// compiler's status through useCompiler().
import { useSyncExternalStore } from 'react';
import type { CompilerReply, RunnerReply } from './protocol';
import type { Diagnostic, Problem } from './types';

export const RUN_TIMEOUT_MS = 10000;

export interface CompilerStatus { state: 'loading' | 'ready' | 'error'; pct: number; message: string }
export interface Compiled { ok: boolean; wasm?: Uint8Array | null; diagnostics: string; ms: number }
export interface RunResult { code: number | null; ms: number; stopped?: 'timeout' | 'user' | 'broken'; error?: string }

let status: CompilerStatus = { state: 'loading', pct: 0, message: '' };
const listeners = new Set<() => void>();
const setStatus = (patch: Partial<CompilerStatus>) => {
  status = { ...status, ...patch };
  listeners.forEach((f) => f());
};
export const useCompiler = () => useSyncExternalStore(
  (f) => { listeners.add(f); return () => { listeners.delete(f); }; },
  () => status,
);

let worker: Worker | null = null;
let compileWaiter: ((c: Compiled) => void) | null = null;
let readyWaiters: (() => void)[] = [];
const wakeReady = () => { readyWaiters.forEach((f) => f()); readyWaiters = []; };

export function startCompiler() {
  worker?.terminate();
  setStatus({ state: 'loading', pct: 0, message: '' });
  worker = new Worker(new URL('./compiler.worker.ts', import.meta.url), { type: 'module' });
  // A worker whose script fails to load only fires 'error'.
  worker.onerror = (e) => { e.preventDefault?.(); failed(e.message || 'The compiler worker failed to start.'); };
  worker.onmessage = ({ data }: MessageEvent<CompilerReply>) => {
    if (data.type === 'progress') setStatus({ pct: Math.round((100 * data.done) / data.total) });
    else if (data.type === 'ready') { setStatus({ state: 'ready' }); wakeReady(); }
    else if (data.type === 'compiled') compileWaiter?.(data);
    else if (data.type === 'fatal') failed(data.message);
  };
  worker.postMessage({ type: 'warm' });
}

function failed(message: string) {
  console.error(message);
  setStatus({ state: 'error', message });
  compileWaiter?.({ ok: false, diagnostics: `The compiler failed to load:\n${message}\n\nPress Retry next to Run, or reload the page.`, ms: 0 });
  wakeReady();
}

// Running after a failed load tries loading the compiler again.
export function compilerReady(): Promise<void> {
  if (status.state === 'ready') return Promise.resolve();
  if (status.state === 'error') startCompiler();
  return new Promise((resolve) => readyWaiters.push(resolve));
}

export function compile(problem: Problem, code: string, harness: string): Promise<Compiled> {
  if (status.state !== 'ready' || !worker) {
    return Promise.resolve({ ok: false, diagnostics: 'The compiler failed to load. Press Retry next to Run, or reload the page.', ms: 0 });
  }
  const w = worker;
  return new Promise((resolve) => {
    compileWaiter = (r) => { compileWaiter = null; resolve(r); };
    w.postMessage({ type: 'compile', id: problem.id, filename: problem.filename, code, harness });
  });
}

let stopCurrent: (() => void) | null = null;
export function execute(wasm: Uint8Array, name: string, onOut: (text: string) => void): Promise<RunResult> {
  return new Promise((resolve) => {
    const runner = new Worker(new URL('./runner.worker.ts', import.meta.url), { type: 'module' });
    const finish = (r: RunResult) => { clearTimeout(timer); runner.terminate(); stopCurrent = null; resolve(r); };
    const timer = setTimeout(() => finish({ code: null, stopped: 'timeout', ms: RUN_TIMEOUT_MS }), RUN_TIMEOUT_MS);
    stopCurrent = () => finish({ code: null, stopped: 'user', ms: 0 });
    runner.onmessage = ({ data }: MessageEvent<RunnerReply>) => {
      if (data.type === 'out') onOut(data.text);
      else if (data.type === 'exit') finish({ code: data.code, ms: data.ms });
    };
    // The worker's own script failed to load. Nothing ran, so this is not a crash in your code.
    runner.onerror = (e) => { e.preventDefault?.(); finish({ code: null, stopped: 'broken', error: e.message, ms: 0 }); };
    runner.postMessage({ wasm, name }, [wasm.buffer as ArrayBuffer]);
  });
}

export function stopRun(): boolean {
  if (!stopCurrent) return false;
  stopCurrent();
  return true;
}

export function parseDiagnostics(text: string, filename: string): Diagnostic[] {
  const list: Diagnostic[] = [];
  const re = /^([^\s:][^:\n]*):(\d+):(\d+): (error|warning|fatal error): (.*)$/gm;
  for (const m of (text || '').matchAll(re)) {
    if (m[1] !== filename) continue;
    list.push({ line: +m[2], col: +m[3], severity: m[4] === 'warning' ? 'warning' : 'error', message: m[5] });
  }
  return list;
}
