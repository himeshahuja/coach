import { afterEach, describe, expect, it, vi } from 'vitest';
import { client, HISTORY_PATH, type Codec } from '../src/coach/github';
import { deriveKey, open, sealWithKey, newSalt, type Sealed } from '../src/vault/crypto';
import type { History, Problem } from '../src/coach/types';

const problem: Problem = {
  id: '24_example', num: '24', filename: 'example.cpp', name: 'Example',
  heading: 'Example', template: '// blank', statement: '',
};

async function makeCodec(): Promise<Codec> {
  const salt = newSalt();
  const key = await deriveKey('pw', salt, 1000);
  return { open: (box) => open<History>(key, box), seal: (h) => sealWithKey(key, salt, 1000, h) };
}

// A tiny in-memory GitHub: one branch, each commit a snapshot of path -> text.
function fakeGitHub(files: Record<string, string>) {
  let n = 0;
  const id = (p: string) => `${p}${++n}`;
  const trees = new Map<string, Record<string, string>>([['t0', files]]);
  const commits = new Map<string, { tree: string; message?: string }>([['c0', { tree: 't0' }]]);
  let head = 'c0';
  let racer: (() => void) | null = null; // pushes in between our read and our ref update, once
  const calls: string[] = [];

  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const path = url.replace('https://api.github.com/repos/himeshahuja/Coach', '');
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push(`${method} ${path}`);
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    if (path === '/git/ref/heads/main') return json({ object: { sha: head } });
    let m = path.match(/^\/contents\/(.+)\?ref=(\w+)$/);
    if (m) {
      const text = trees.get(commits.get(m[2])!.tree)![m[1]];
      return text == null ? json({ message: 'Not Found' }, 404) : new Response(text);
    }
    m = path.match(/^\/git\/commits\/(\w+)$/);
    if (m) return json({ sha: m[1], tree: { sha: commits.get(m[1])!.tree } });
    if (path === '/git/trees') {
      const t = id('t');
      const next = { ...trees.get(body.base_tree)! };
      for (const e of body.tree) next[e.path] = e.content;
      trees.set(t, next);
      return json({ sha: t });
    }
    if (path === '/git/commits') {
      const c = id('c');
      commits.set(c, { tree: body.tree, message: body.message });
      return json({ sha: c });
    }
    if (path === '/git/refs/heads/main') {
      if (racer) { const r = racer; racer = null; r(); }
      if (body.sha && commits.get(body.sha) && !isChildOfHead(body.sha)) return json({ message: 'not a fast forward' }, 422);
      head = body.sha;
      return json({});
    }
    return json({ message: 'Not Found' }, 404);
  }));
  // Our fake commits record no parents, so track them by the head they were built on.
  const builtOn = new Map<string, string>();
  const isChildOfHead = (sha: string) => builtOn.get(sha) === head;
  const origSet = commits.set.bind(commits);
  commits.set = (k, v) => { builtOn.set(k, head); return origSet(k, v); };

  return {
    files: () => trees.get(commits.get(head)!.tree)!,
    message: () => commits.get(head)!.message,
    calls,
    // Simulate another device committing new files before our push lands.
    raceWith(extra: Record<string, string>) {
      racer = () => {
        const t = id('t');
        trees.set(t, { ...trees.get(commits.get(head)!.tree)!, ...extra });
        const c = id('c');
        origSet(c, { tree: t });
        head = c;
      };
    },
  };
}

const sealed = async (codec: Codec, h: History) => JSON.stringify(await codec.seal(h));
const read = (codec: Codec, text: string) => codec.open(JSON.parse(text) as Sealed);

afterEach(() => vi.unstubAllGlobals());

describe('history.json on GitHub', () => {
  it('reads an empty history when there is no file yet', async () => {
    fakeGitHub({});
    expect(await client('t').history(await makeCodec())).toEqual({ v: 1, problems: {} });
  });

  it('pushes a passing solution as one commit, numbered after the last, still sealed', async () => {
    const codec = await makeCodec();
    const gh = fakeGitHub({
      [HISTORY_PATH]: await sealed(codec, { v: 1, problems: { '24_example': [{ n: 1, at: '2026-12-01 10:00', checks: '9 checks passed', code: 'v1' }] } }),
    });
    const r = await client('t').pushSolution(codec, problem, 'v2 ✓', '9 checks passed', '2026-12-18 09:05');
    expect(r.saved).toBe(2);
    const text = gh.files()[HISTORY_PATH];
    expect(text).not.toContain('v2');
    const h = await read(codec, text);
    expect(h.problems['24_example'].map((s) => [s.n, s.code])).toEqual([[1, 'v1'], [2, 'v2 ✓']]);
    expect(gh.message()).toBe('Solution for problem 24');
    expect(gh.calls.filter((c) => c.startsWith('PATCH'))).toHaveLength(1);
  });

  it('pushes nothing when the code matches the latest solution', async () => {
    const codec = await makeCodec();
    const gh = fakeGitHub({
      [HISTORY_PATH]: await sealed(codec, { v: 1, problems: { '24_example': [{ n: 1, at: 'x', checks: 'c', code: 'same' }] } }),
    });
    const r = await client('t').pushSolution(codec, problem, 'same', '9 checks passed', '2026-12-18 09:05');
    expect(r.saved).toBeNull();
    expect(gh.calls.some((c) => !c.startsWith('GET'))).toBe(false);
  });

  it('keeps a solution pushed from another device in between', async () => {
    const codec = await makeCodec();
    const gh = fakeGitHub({});
    gh.raceWith({
      [HISTORY_PATH]: await sealed(codec, { v: 1, problems: { '24_example': [{ n: 1, at: 'x', checks: 'c', code: 'other device' }] } }),
    });
    const r = await client('t').pushSolution(codec, problem, 'mine', '3 checks passed', '2026-12-18 09:05');
    expect(r.saved).toBe(2);
    const h = await read(codec, gh.files()[HISTORY_PATH]);
    expect(h.problems['24_example'].map((s) => s.code)).toEqual(['other device', 'mine']);
  });
});
