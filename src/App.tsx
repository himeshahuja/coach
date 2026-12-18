import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createEditor, type Editor } from './coach/editor';
import { markdown } from './coach/md';
import { initialCode, saveDraft, settleDraft, getSelected, setSelected } from './coach/drafts';
import { stamp, type Client, type Codec } from './coach/github';
import type { Bundle, History, Saved } from './coach/types';
import {
  useCompiler, startCompiler, compilerReady, compile, execute, stopRun, parseDiagnostics, RUN_TIMEOUT_MS,
} from './coach/engine';
import Sash, { useLayoutSizes } from './components/Sash';
import Connect, { type Link } from './components/Connect';
import {
  ProblemRow, Result, Output, Solutions, Toast, esc,
  type Busy, type Live, type ToastData, type Verdict,
} from './components/Panels';

const TABS = [['output', 'Output'], ['solutions', 'Solutions'], ['problem', 'Problem']] as const;
type Tab = (typeof TABS)[number][0];

function useMedia(query: string) {
  const mq = useMemo(() => matchMedia(query), [query]);
  return useSyncExternalStore(
    (f) => { mq.addEventListener('change', f); return () => mq.removeEventListener('change', f); },
    () => mq.matches,
  );
}

const box = (app: HTMLElement, sel: string) => app.querySelector(sel)!.getBoundingClientRect();

export interface Connection { github: Client | null; history: History; link: Link }

const latestCode = (h: History, id: string) => h.problems[id]?.at(-1)?.code ?? null;

interface Props {
  bundle: Bundle;
  codec: Codec | null; // null in the open demo
  onUnlock?: () => void;
  connection: Connection;
  onToken: (token: string) => Promise<Connection>;
  onLock: () => void;
}

export default function App({ bundle, codec, connection, onToken, onLock, onUnlock }: Props) {
  const { problems, harness } = bundle;
  const byId = useMemo(() => Object.fromEntries(problems.map((p) => [p.id, p])), [problems]);
  const stored = getSelected();
  const firstId = stored && byId[stored] ? stored : problems[0].id;

  const [conn, setConn] = useState(connection);
  const connRef = useRef(conn);
  connRef.current = conn;
  // id -> the latest solution in the repo (what a draft is measured against), and the code in this browser.
  const repoCode = useRef(Object.fromEntries(problems.map((p) => [p.id, latestCode(connection.history, p.id)])));
  const saved = useRef(Object.fromEntries(problems.map((p) => [p.id, initialCode(p, repoCode.current[p.id])])));
  const [id, setId] = useState(firstId);
  const [code, setCode] = useState(saved.current[firstId]);
  const [solutions, setSolutions] = useState<Record<string, Saved[]>>(connection.history.problems);
  const [busy, setBusy] = useState<Busy>(null);
  const [live, setLive] = useState<Record<string, Live>>({});
  const [tab, setTab] = useState<Tab>(() => {
    const t = localStorage.getItem('coach.tab');
    return TABS.some(([k]) => k === t) ? t as Tab : 'output';
  });
  const [listOpen, setListOpen] = useState(false);
  const [toast, setToast] = useState<ToastData | null>(null);
  const folded = useMedia('(max-width: 1180px)');
  const compiler = useCompiler();

  // Async work reads these, so it never sees a stale render.
  const idRef = useRef(firstId);
  const busyRef = useRef<Busy>(null);
  const liveRef = useRef<Record<string, Live>>({});
  const editor = useRef<Editor>(null);
  const editorHost = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const appRef = useRef<HTMLDivElement>(null);
  useLayoutSizes(appRef);
  const problemViewRef = useRef<HTMLElement>(null);
  const outputRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);

  const problem = byId[id];
  const currentLive = live[id];
  const list = solutions[id] || [];
  const busyHere = busy?.id === id;
  const shownTab = tab === 'problem' && !folded ? 'output' : tab; // the sheet is already on screen

  const updateBusy = (b: Busy) => { busyRef.current = b; setBusy(b); };
  const updateLive = (pid: string, fn: (l: Live) => Live) => {
    liveRef.current = { ...liveRef.current, [pid]: fn(liveRef.current[pid]) };
    setLive(liveRef.current);
  };

  // Drafts save to this browser on every change; only passing code goes to GitHub.
  function keep(pid: string, text: string) {
    saved.current[pid] = text;
    saveDraft(pid, text, repoCode.current[pid]);
  }

  function select(next: string) {
    if (!byId[next] || next === idRef.current) return;
    const ed = editor.current!;
    ed.remember(idRef.current);
    idRef.current = next;
    setSelected(next);
    ed.open(next, saved.current[next]);
    const l = liveRef.current[next];
    ed.setDiagnostics(l ? parseDiagnostics(l.diagnostics, byId[next].filename) : []);
    setId(next);
    setCode(ed.text());
    ed.focus();
  }

  function setCodeFor(pid: string, text: string) {
    keep(pid, text);
    if (idRef.current === pid) {
      editor.current!.replace(text);
      editor.current!.setDiagnostics([]);
      setCode(text);
    }
  }

  // to = 'blank' or a solution number. Undo puts back the code you had.
  async function resetTo(to: 'blank' | number) {
    const pid = idRef.current;
    if (busyRef.current?.id === pid) return;
    const before = editor.current!.text();
    const text = to === 'blank' ? byId[pid].template : solutions[pid]?.find((s) => s.n === to)?.code;
    if (text == null) return;
    setCodeFor(pid, text);
    if (before === text) { setToast({ text: to === 'blank' ? 'Already blank.' : `Already solution #${to}.` }); return; }
    setToast({
      text: to === 'blank' ? 'Back to the blank template.' : `Restored solution #${to}.`,
      action: { label: 'Undo', run: () => setCodeFor(pid, before) },
    });
  }

  // ------------------------------------------------------------------- run --
  async function run() {
    const pid = idRef.current;
    const p = byId[pid];
    const ed = editor.current!;
    if (busyRef.current) return;
    const text = ed.text();
    updateBusy({ id: pid, phase: 'compile' });
    setTab((t) => (t === 'problem' || t === 'solutions' ? 'output' : t));
    updateLive(pid, () => ({ code: text, out: '', diagnostics: '', result: { kind: 'running' } }));

    await compilerReady();
    const c = await compile(p, text, harness);
    updateLive(pid, (l) => ({ ...l, compileMs: c.ms, diagnostics: c.diagnostics }));
    if (idRef.current === pid) ed.setDiagnostics(parseDiagnostics(c.diagnostics, p.filename));

    let out = '';
    let result: Verdict;
    let runMs: number | undefined;
    if (!c.ok || !c.wasm) {
      result = { kind: 'compile' };
      out = c.diagnostics;
    } else {
      updateBusy({ id: pid, phase: 'run' });
      let frame: number | null = null;
      const r = await execute(c.wasm, p.filename.replace(/\.cpp$/, ''), (t) => {
        out += t;
        frame ??= requestAnimationFrame(() => { frame = null; updateLive(pid, (l) => ({ ...l, out })); });
      });
      if (frame) cancelAnimationFrame(frame);
      runMs = r.ms;
      const m = [...out.matchAll(/(\d+) checks passed, (\d+) failed/g)].pop();
      if (r.stopped === 'broken') {
        out += `The test runner didn't start${r.error ? ` (${r.error})` : ''}. Your code compiled but never ran.\nReload the page and run again.\n`;
        result = { kind: 'broken' };
      } else if (r.stopped) {
        out += r.stopped === 'timeout' ? `\nStopped after ${RUN_TIMEOUT_MS / 1000} s. An infinite loop?\n` : '\nStopped.\n';
        result = { kind: 'stopped' };
      } else if (!m) {
        result = { kind: 'crash' };
      } else {
        result = r.code === 0 && +m[2] === 0 ? { kind: 'pass', passed: +m[1], failed: 0 } : { kind: 'fail', passed: +m[1], failed: +m[2] };
      }
    }
    const pass = result.kind === 'pass';
    updateLive(pid, (l) => ({
      ...l, out, result, runMs,
      push: !pass ? undefined : !codec ? { state: 'guest' } : connRef.current.github ? { state: 'pushing' } : { state: 'offline' },
    }));
    updateBusy(null);
    if (result.kind === 'pass' && codec && connRef.current.github) push(pid, text, `${result.passed} checks passed`);
  }

  // Only code that passes every test is kept, as a new numbered solution.
  // The whole history comes back, so solutions pushed from elsewhere show up too.
  async function push(pid: string, text: string, checks: string) {
    const github = connRef.current.github!;
    try {
      const r = await github.pushSolution(codec!, byId[pid], text, checks, stamp());
      adopt(r.history);
      if (r.saved && saved.current[pid] === text) settleDraft(pid, text);
      updateLive(pid, (l) => ({ ...l, push: r.saved ? { state: 'saved', n: r.saved } : { state: 'same' } }));
    } catch (e) {
      updateLive(pid, (l) => ({ ...l, push: { state: 'failed', why: e instanceof Error ? e.message : String(e) } }));
    }
  }

  function adopt(history: History) {
    for (const p of problems) {
      const latest = latestCode(history, p.id);
      // A problem never touched in this browser takes the repo's latest solution.
      if (latest != null && saved.current[p.id] === (repoCode.current[p.id] ?? p.template)) setCodeFor(p.id, latest);
      repoCode.current[p.id] = latest;
    }
    setSolutions(history.problems);
  }

  async function connect(token: string) {
    const next = await onToken(token);
    setConn(next);
    adopt(next.history);
    setToast({ text: 'Connected. Passing code will be pushed to GitHub.' });
  }

  // ----------------------------------------------------------------- setup --
  useLayoutEffect(() => {
    const ed = createEditor(editorHost.current!, {
      onChange: (text) => { setCode(text); keep(idRef.current, text); },
    });
    ed.open(idRef.current, saved.current[idRef.current]);
    ed.focus();
    editor.current = ed;
    document.documentElement.classList.remove('loading');
    return () => ed.destroy();
  }, []);

  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && listOpen) { setListOpen(false); editor.current?.focus(); }
      if ((e.metaKey || e.ctrlKey) && e.key === 's') e.preventDefault(); // it saves as you type
    };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [listOpen]);

  useEffect(() => {
    if (!listOpen) return undefined;
    const el = listRef.current!;
    (el.querySelector<HTMLElement>('[aria-current="true"]') || el.querySelector<HTMLElement>('button'))?.focus();
    const outside = (e: PointerEvent) => { if (!(e.target as Element).closest('#list, #toggle-list')) setListOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [listOpen]);

  useEffect(() => { localStorage.setItem('coach.tab', tab); }, [tab]);

  useEffect(() => {
    document.title = `${problem.name} · Coach`;
    if (sheetRef.current) sheetRef.current.scrollTop = 0;
    if (problemViewRef.current) problemViewRef.current.scrollTop = 0;
    listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [id, problem.name]);

  useEffect(() => {
    if (busyHere && outputRef.current) outputRef.current.scrollTop = outputRef.current.scrollHeight;
  }, [currentLive?.out, busyHere]);

  const statement = useMemo(
    () => (problem.statement ? markdown(problem.statement) : `<p>No problem.md for ${esc(id)}.</p>`),
    [id, problem.statement],
  );

  // ---------------------------------------------------------------- render --
  const title = <h1 id="title">{problem.heading}</h1>;
  const solvedCount = problems.filter((p) => solutions[p.id]?.length).length;
  const runLabel = busyHere
    ? (busy.phase === 'run' ? 'Stop' : compiler.state === 'ready' ? 'Compiling…' : 'Waiting for compiler…')
    : 'Run tests';
  const where = code === problem.template ? 'Blank template'
    : code === repoCode.current[id] ? 'Latest solution' : 'Saved in this browser';

  return (
    <div className={`app${listOpen ? ' list-open' : ''}`} id="app" ref={appRef}>
      <nav className="rail" aria-label="App">
        <div className="mark" title="Coach">
          <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M12 8c-3 0-3 2-3 4s0 4-2 4c2 0 2 2 2 4s0 4 3 4M20 8c3 0 3 2 3 4s0 4 2 4c-2 0-2 2-2 4s0 4-3 4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><circle cx="16" cy="16" r="2" fill="var(--accent)" /></svg>
        </div>
        <button className="rail-btn" id="toggle-list" aria-label="Show or hide the problem list" aria-pressed={listOpen} title="Problems" onClick={() => setListOpen((o) => !o)}>
          <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M3 4.5h12M3 9h12M3 13.5h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
        </button>
        <div
          className={`rail-foot${compiler.state === 'loading' ? '' : ` ${compiler.state}`}`}
          title={{ loading: 'Compiler loading', ready: 'Compiler ready (clang 22, WebAssembly)', error: `Compiler failed to load: ${compiler.message}` }[compiler.state]}
        ><span /></div>
      </nav>

      <aside className="sheet" ref={sheetRef} aria-label="Problem statement">
        <header className="sheet-head">{!folded && title}</header>
        <article className="statement" dangerouslySetInnerHTML={{ __html: statement }} />
      </aside>

      <nav className="list" id="list" aria-label="Problems">
        <header className="list-head">
          <h2>Problems</h2>
          <p className="list-count">{bundle.locked ? 'Open demo' : `${solvedCount}/${problems.length} solved`}</p>
        </header>
        <ol className="problems" ref={listRef}>
          {problems.map((p) => <ProblemRow key={p.id} p={p} current={p.id === id} live={live[p.id]?.result} solved={solutions[p.id]?.at(-1)} onPick={() => { setListOpen(false); select(p.id); }} />)}
        </ol>
        {!!bundle.locked && onUnlock && (
          <p className="locked">
            {bundle.locked} more problems are locked. <button className="link-btn" onClick={onUnlock}>Unlock</button>
          </p>
        )}
        <Sash name="--list" axis="x" className="sash-list" label="Resize the problem list"
          measure={(e, app) => e.clientX - box(app, '.list').left} limits={() => [220, 640]} />
      </nav>

      <main className="work">
        <header className="title-row">
          <div className="title-text">
            {folded && title}
            <p className="file">{problem.id}/{problem.filename}</p>
            <p className="sub">{where}</p>
          </div>
          <div className="actions">
            <span className="compiler">
              {compiler.state === 'loading' && `Loading compiler${compiler.pct ? ` ${compiler.pct}%` : ''}`}
              {compiler.state === 'error' && <>Compiler failed to load. <button className="btn btn-small" onClick={startCompiler}>Retry</button></>}
            </span>
            {onUnlock && <button className="btn" onClick={onUnlock} title="Open every problem with the passphrase">Unlock all</button>}
            <button className="btn" disabled={busyHere} onClick={() => resetTo('blank')} title="Back to the blank template (you can undo)">Reset</button>
            <button
              className={`btn btn-primary${busyHere && busy.phase === 'run' ? ' stop' : ''}`}
              disabled={!!busy && !busyHere}
              onClick={() => (busyHere && busy.phase === 'run' ? stopRun() : run())}
            >{runLabel}</button>
          </div>
          {compiler.state === 'loading' && compiler.pct > 0 && <div className="progress"><span style={{ width: `${compiler.pct}%` }} /></div>}
        </header>
        <div className="editor" ref={editorHost} />
      </main>

      <section
        className="panel"
        aria-label="Results"
        onClick={(e) => {
          const line = (e.target as Element).closest<HTMLElement>('[data-line]');
          if (line) editor.current?.goto(Number(line.dataset.line));
        }}
      >
        <Result problem={problem} live={currentLive} busy={busy} list={list} code={code} />
        <Sash name="--result-w" axis="x" className="sash-result" label="Resize the results column"
          measure={(e, app) => e.clientX - box(app, '.panel').left} limits={(app) => [180, box(app, '.panel').width - 260]} />
        <div className="tabs" role="tablist">
          {TABS.map(([k, label]) => (
            <button key={k} role="tab" className={`tab${k === 'problem' ? ' tab-problem' : ''}`} id={`tab-${k}`} aria-controls={`${k}-view`} aria-selected={shownTab === k} onClick={() => setTab(k)}>
              {label}{k === 'solutions' && <> <span className="count">{list.length || ''}</span></>}
            </button>
          ))}
        </div>
        <article className="tab-body statement statement-dark" id="problem-view" role="tabpanel" ref={problemViewRef} hidden={shownTab !== 'problem'} dangerouslySetInnerHTML={{ __html: statement }} />
        <div className="tab-body" id="output-view" role="tabpanel" ref={outputRef} hidden={shownTab !== 'output'}>
          {currentLive ? <Output live={currentLive} filename={problem.filename} /> : <p className="out-empty">Nothing has run yet. The test output streams in here while the program runs.</p>}
        </div>
        <div className="tab-body" id="solutions-view" role="tabpanel" hidden={shownTab !== 'solutions'}>
          <Solutions list={list} code={code} onRestore={resetTo} guest={!codec}>
            <Connect link={conn.link} onToken={connect} onLock={onLock} />
          </Solutions>
        </div>
      </section>

      <Sash name="--sheet" axis="x" className="sash-sheet" label="Resize the problem statement"
        measure={(e, app) => e.clientX - box(app, '.sheet').left} limits={(app) => [260, app.clientWidth - 480]} />
      <Sash name="--console" axis="y" className="sash-console" label="Resize the results panel"
        measure={(e, app) => app.getBoundingClientRect().bottom - e.clientY} limits={(app) => [120, app.clientHeight - 160]} />
      <Sash name="--results" axis="x" className="sash-results" label="Resize the results panel"
        measure={(e, app) => app.getBoundingClientRect().right - e.clientX} limits={(app) => [300, app.clientWidth * 0.6]} />

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
