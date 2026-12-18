// Compiles one problem file to a WASI program with clang running in WebAssembly.
// Lives for the whole session so the ~100 MB toolchain is fetched and compiled once.
import * as yowasp from '@yowasp/clang';
import type { Command, Tree } from '@yowasp/clang';
import type { CompilerReply, CompilerRequest } from './protocol';

// runClang is exported by the package but missing from its type declarations.
const { runClang } = yowasp as unknown as { runClang: Command };
const post = (m: CompilerReply, transfer: Transferable[] = []) => self.postMessage(m, { transfer });

const base = import.meta.env.BASE_URL;
let runtime: Record<string, Uint8Array> | null = null;

async function loadRuntime() {
  if (runtime) return runtime;
  const get = async (name: string) => {
    const r = await fetch(`${base}runtime/${name}`);
    if (!r.ok) throw new Error(`missing runtime/${name}`);
    return new Uint8Array(await r.arrayBuffer());
  };
  const [abi, unwind] = await Promise.all([get('libc++abi.a'), get('libunwind.a')]);
  runtime = { 'libc++abi.a': abi, 'libunwind.a': unwind };
  return runtime;
}

// Same warnings as run.sh. No sanitizers in wasm; exceptions use the standard
// wasm EH instructions against prebuilt libc++abi/libunwind (public/runtime).
const FLAGS = [
  '-std=c++17', '-Icommon', '-O1', '-Wall', '-Wextra', '-Wno-unused-parameter', '-Wno-unused-private-field',
  '-mcpu=lime1', '-fwasm-exceptions', '-mllvm', '-wasm-use-legacy-eh=false',
  '-fno-color-diagnostics',
];
const LINK = ['-L/eh', '-lunwind', '-Wl,-z,stack-size=8388608'];

async function warm() {
  let last = 0;
  await runClang(undefined, {}, {
    fetchProgress: ({ totalLength, doneLength }) => {
      const now = performance.now();
      if (now - last < 100 && doneLength < totalLength) return;
      last = now;
      post({ type: 'progress', done: doneLength, total: totalLength });
    },
  });
  await loadRuntime();
  post({ type: 'ready' });
}

async function compile({ id, filename, code, harness }: Extract<CompilerRequest, { type: 'compile' }>) {
  const t0 = performance.now();
  // Files include "harness.h" via -Icommon, like run.sh. Old snapshots say
  // "../common/harness.h", which the virtual filesystem can't resolve (no ".."),
  // so that is rewritten on the same line: error line numbers still match.
  const source = code.replace(/#include\s+"\.\.\/common\/harness\.h"/, '#include "harness.h"');
  const files: Tree = { [filename]: source, common: { 'harness.h': harness }, eh: await loadRuntime() };
  const chunks: string[] = [];
  const stderr = (bytes: Uint8Array | null) => { if (bytes) chunks.push(new TextDecoder().decode(bytes)); };
  let wasm: Uint8Array | null = null;
  try {
    const out = await runClang(['clang++', ...FLAGS, filename, ...LINK, '-o', 'a.wasm'], files, {
      stdout: stderr, stderr, decodeASCII: false,
    });
    wasm = (out?.['a.wasm'] as Uint8Array).slice(); // own buffer, so it can be transferred
  } catch (e) {
    if (typeof (e as { code?: unknown })?.code !== 'number') chunks.push(String((e as Error)?.stack || e));
  }
  post(
    { type: 'compiled', id, ok: !!wasm, wasm, diagnostics: chunks.join(''), ms: Math.round(performance.now() - t0) },
    wasm ? [wasm.buffer as ArrayBuffer] : [],
  );
}

self.onmessage = ({ data }: MessageEvent<CompilerRequest>) => {
  const job = data.type === 'warm' ? warm() : compile(data);
  job.catch((e) => post({ type: 'fatal', message: String(e?.stack || e) }));
};
