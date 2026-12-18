// Messages between the page and its two workers.
export type CompilerRequest =
  | { type: 'warm' }
  | { type: 'compile'; id: string; filename: string; code: string; harness: string };

export type CompilerReply =
  | { type: 'progress'; done: number; total: number }
  | { type: 'ready' }
  | { type: 'compiled'; id: string; ok: boolean; wasm: Uint8Array | null; diagnostics: string; ms: number }
  | { type: 'fatal'; message: string };

export type RunnerRequest = { wasm: Uint8Array; name: string };
export type RunnerReply = { type: 'out'; text: string } | { type: 'exit'; code: number; ms: number };
