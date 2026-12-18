// The results panel's parts: the verdict, the output, the saved solutions,
// the problem list rows and the toast.
import { useEffect, useRef, type ReactNode } from 'react';
import { parseDiagnostics, RUN_TIMEOUT_MS } from '../coach/engine';
import type { Problem, Saved, Solution } from '../coach/types';

export type Busy = { id: string; phase: 'compile' | 'run' } | null;
export type Verdict =
  | { kind: 'running' }
  | { kind: 'pass'; passed: number; failed: number }
  | { kind: 'fail'; passed: number; failed: number }
  | { kind: 'compile' } | { kind: 'crash' } | { kind: 'stopped' } | { kind: 'broken' };
// Where a passing run went: pushing, pushed as #n, unchanged, or not pushed (why).
export type Push = { state: 'pushing' } | { state: 'saved'; n: number } | { state: 'same' } | { state: 'failed'; why: string } | { state: 'offline' } | { state: 'guest' };
export interface Live {
  code: string;
  out: string;
  diagnostics: string;
  result: Verdict;
  compileMs?: number;
  runMs?: number;
  push?: Push;
}
export interface ToastData { text: string; action?: { label: string; run: () => void } }

export { RUN_TIMEOUT_MS };
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const checksOf = (s?: Solution) => Number(s?.checks.match(/\d+/)?.[0] ?? 0);

// "2026-12-14 00:35" -> "Today 00:35", "Yesterday 18:02", "12 Dec 18:02"
export function friendlyDate(at: string): string {
  const [d, time] = at.split(' ');
  const day = new Date(`${d}T00:00`);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - day.getTime()) / 864e5);
  if (diff === 0) return `Today ${time}`;
  if (diff === 1) return `Yesterday ${time}`;
  return `${day.getDate()} ${day.toLocaleString('en', { month: 'short' })}${day.getFullYear() !== today.getFullYear() ? ` ${day.getFullYear()}` : ''} ${time}`;
}

// Test output as HTML: coloured by line, with file:line references linked into the editor.
function colorize(text: string, filename: string): string {
  const ref = new RegExp(`(${filename.replace('.', '\\.')}):(\\d+)(:\\d+)?`);
  const link = (s: string) => s.replace(ref, (m, _f, l) => `<a data-line="${l}">${m}</a>`);
  return text.split('\n').map((line) => {
    const html = esc(line);
    if (/^\[ (RUN  ) \]/.test(line)) return `<span class="muted">${html}</span>`;
    if (/^\[  OK  \]/.test(line)) return `<span class="ok">${html}</span>`;
    if (/^\[ FAIL \]/.test(line)) return `<span class="bad">${html}</span>`;
    if (/^\s+FAIL /.test(line)) return `<span class="bad">${link(html)}</span>`;
    if (/^\s+TODO: /.test(line)) return `<span class="warn">${html}</span>`;
    if (/: (fatal )?error: /.test(line) || /^wasm-ld: error/.test(line)) return `<span class="bad">${link(html)}</span>`;
    if (/: warning: /.test(line)) return `<span class="warn">${link(html)}</span>`;
    if (/^\d+ checks passed, \d+ failed$/.test(line)) return `<span class="sum">${html}</span>`;
    if (/^Runtime error|^Stopped/.test(line)) return `<span class="bad">${html}</span>`;
    return link(html);
  }).join('\n');
}

const LineLink = ({ n }: { n: number | string }) => <a data-line={n}>line {n}</a>;

export function ProblemRow({ p, current, live, solved, onPick }: {
  p: Problem; current: boolean; live?: Verdict; solved?: Solution; onPick: () => void;
}) {
  let score = '';
  let kind = '';
  if (live && live.kind !== 'running') {
    kind = live.kind;
    score = live.kind === 'pass' || live.kind === 'fail'
      ? `${live.passed}/${live.passed + live.failed}`
      : { compile: 'CE', crash: 'crash', stopped: 'stop', broken: '' }[live.kind];
  } else if (solved) {
    kind = 'pass';
    score = `${checksOf(solved)}/${checksOf(solved)}`;
  }
  return (
    <li>
      <button className="problem" aria-current={current} title={p.heading} onClick={onPick}>
        <span className="num">{Number(p.num)}</span>
        <span className="name">{p.name}</span>
        <span className={`score ${kind}`}>{score}</span>
      </button>
    </li>
  );
}

function pushNote(push?: Push): string {
  switch (push?.state) {
    case 'pushing': return 'Pushing it to GitHub…';
    case 'saved': return `Pushed to GitHub as solution #${push.n}.`;
    case 'same': return 'Same code as the latest solution, so nothing new was pushed.';
    case 'failed': return `Not pushed: ${push.why}`;
    case 'offline': return 'Not pushed: this deploy has no GitHub token (see Solutions).';
    case 'guest': return 'This is the open demo, so nothing is saved beyond this browser.';
    default: return '';
  }
}

function Finding({ problem, live, busy }: { problem: Problem; live: Live; busy: Busy }): ReactNode {
  const r = live.result;
  if (r.kind === 'running') return busy?.phase === 'run' ? 'Running the tests…' : 'Compiling…';
  if (r.kind === 'pass') return `All ${r.passed} checks pass. ${pushNote(live.push)}`;
  const { out } = live;
  if (r.kind === 'compile') {
    const errs = parseDiagnostics(out, problem.filename).filter((d) => d.severity === 'error');
    if (!errs.length) return 'The build failed: see the output.';
    const first = errs[0];
    return <>{errs.length} error{errs.length > 1 ? 's' : ''}. First, <LineLink n={first.line} />: {first.message}</>;
  }
  if (r.kind === 'stopped') return 'Stopped before the tests finished: likely an infinite loop.';
  if (r.kind === 'broken') return 'The test runner failed to start, so your code never ran. Reload the page and run again.';
  if (r.kind === 'crash') return 'The program crashed before printing a summary. The output shows where it stopped.';
  const failedTest = out.match(/^\[ FAIL \] (.*)$/m)?.[1];
  const todo = out.match(/^\s+TODO: (.*)$/m)?.[1];
  const line = out.match(/^\s+FAIL [^:\n]+:(\d+)$/m)?.[1];
  if (todo && !line) return <>{r.failed} failing. Still a stub: <span className="mono">{todo}</span>.</>;
  return <>{r.failed} failing{failedTest ? `, starting with ${failedTest}` : ''}.{line && <> First failing check at <LineLink n={line} />.</>}</>;
}

export function Result({ problem, live, busy, list, code }: {
  problem: Problem; live?: Live; busy: Busy; list: Solution[]; code: string;
}) {
  const latest = list.at(-1);
  let head: ReactNode;
  let line: ReactNode;
  let meta: ReactNode = null;
  if (live) {
    const r = live.result;
    if (r.kind === 'running') {
      head = <span className="status">{busy?.phase === 'run' ? 'Running' : 'Compiling'}<span className="dots" /></span>;
    } else if (r.kind === 'pass' || r.kind === 'fail') {
      head = <><span className={`big${r.kind === 'pass' ? ' pass' : ''}`}>{r.passed}/{r.passed + r.failed}</span><span className="unit">checks pass</span></>;
    } else {
      head = <span className="big bad">{{ compile: 'Compile error', crash: 'Crashed', stopped: 'Stopped', broken: 'Not run' }[r.kind]}</span>;
    }
    line = <Finding problem={problem} live={live} busy={busy} />;
    const parts: string[] = [];
    if (live.compileMs != null) parts.push(`Compiled in ${(live.compileMs / 1000).toFixed(1)} s`);
    if (live.runMs != null) parts.push(`ran in ${live.runMs < 1000 ? `${live.runMs} ms` : `${(live.runMs / 1000).toFixed(1)} s`}`);
    const stale = r.kind !== 'running' && live.code !== code;
    if (parts.length || stale) {
      meta = <p className="meta">{parts.join(', ')}{parts.length ? '.' : ''}{stale && <> <span className="stale">The code has changed since.</span></>}</p>;
    }
  } else if (latest) {
    const n = checksOf(latest);
    head = <><span className="big pass">{n}/{n}</span><span className="unit">solved {list.length === 1 ? 'once' : `${list.length} times`}</span></>;
    line = `Last solved ${friendlyDate(latest.at).replace(/^[TY]/, (c) => c.toLowerCase())}. Run the tests to check the code in the editor.`;
  } else {
    head = <span className="status">Not run yet</span>;
    line = 'Run the tests when you are ready. Each version that passes them all is pushed to GitHub and listed under Solutions.';
  }
  return (
    <div className="result">
      <div className="verdict">{head}</div>
      <p className="finding">{line}</p>
      {meta}
    </div>
  );
}

export function Output({ live, filename }: { live: Live; filename: string }) {
  const warnings = live.diagnostics && live.result.kind !== 'compile' ? live.diagnostics : '';
  const text = warnings + (warnings && live.out ? '\n' : '') + live.out;
  return <pre className="out" dangerouslySetInnerHTML={{ __html: colorize(text, filename) }} />;
}

export function Solutions({ list, code, onRestore, guest, children }: {
  list: Saved[]; code: string; guest?: boolean;
  onRestore: (n: number) => void; children?: ReactNode;
}) {
  return (
    <>
      {list.length ? (
        <ol className="solutions" reversed>
          {list.slice().reverse().map((s) => {
            const here = s.code === code;
            return (
              <li key={s.n} className={here ? 'current' : ''}>
                <span className="n">#{s.n}</span>
                <span>
                  <span className="when">{friendlyDate(s.at)}{here && <span className="here">in the editor</span>}</span>
                  <span className="checks">{s.checks}</span>
                </span>
                <button className="btn btn-small" onClick={() => onRestore(s.n)}>Restore</button>
              </li>
            );
          })}
        </ol>
      ) : guest ? (
        <p className="out-empty">
          This is the open demo. Your code is kept in this browser as you type; passing versions are saved
          only once Coach is unlocked.
        </p>
      ) : (
        <p className="out-empty">
          No solutions yet. Each time every test passes, that version of your code is sealed into
          the repo's history, so you can come back to it here from any device.
        </p>
      )}
      {children}
    </>
  );
}

export function Toast({ toast, onClose }: { toast: ToastData | null; onClose: () => void }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const arm = () => { clearTimeout(timer.current); timer.current = setTimeout(onClose, 12000); };
  useEffect(() => {
    if (toast) arm();
    return () => clearTimeout(timer.current);
  }, [toast]);
  return (
    <div className="toast" role="status" hidden={!toast} onMouseEnter={() => clearTimeout(timer.current)} onMouseLeave={arm}>
      {toast && <span>{toast.text}</span>}
      {toast?.action && <button onClick={() => { onClose(); toast.action!.run(); }}>{toast.action.label}</button>}
    </div>
  );
}
