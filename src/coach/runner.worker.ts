// Runs one compiled test binary. A fresh worker per run, so Stop (or a
// timeout) can terminate an infinite loop without touching the compiler.
import { WASI, File, OpenFile, ConsoleStdout } from '@bjorn3/browser_wasi_shim';
import type { RunnerReply, RunnerRequest } from './protocol';

const post = (m: RunnerReply) => self.postMessage(m);

self.onmessage = async ({ data: { wasm, name } }: MessageEvent<RunnerRequest>) => {
  const t0 = performance.now();
  const write = (text: string) => post({ type: 'out', text });
  const fds = [
    new OpenFile(new File([])),
    ConsoleStdout.lineBuffered((line) => write(line + '\n')),
    ConsoleStdout.lineBuffered((line) => write(line + '\n')),
  ];
  const wasi = new WASI([name], [], fds);
  let code: number;
  try {
    const module = await WebAssembly.compile(wasm as Uint8Array<ArrayBuffer>);
    const instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: wasi.wasiImport });
    code = wasi.start(instance as { exports: { memory: WebAssembly.Memory; _start: () => unknown } });
  } catch (e) {
    // Traps: abort(), uncaught exceptions after std::terminate, out-of-bounds memory, stack overflow.
    const msg = String((e as Error)?.message || e);
    const why = /unreachable/.test(msg) ? 'the program aborted: abort(), a failed assert, or std::terminate'
      : /out of bounds/.test(msg) ? 'bad memory access: a null or dangling pointer, or an index past the end'
        : /call stack|stack overflow|too much recursion/i.test(msg) ? 'stack overflow: probably endless recursion'
          : /divide by zero/.test(msg) ? 'integer division by zero'
            : '';
    write(`\nRuntime error: ${msg}${why ? `\n  ${why}` : ''}\n  ./run.sh in a terminal shows where (with a stack trace).\n`);
    code = 134;
  }
  post({ type: 'exit', code, ms: Math.round(performance.now() - t0) });
};
