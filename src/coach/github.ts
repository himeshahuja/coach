// This repo is the database: public/vault/history.json, sealed, holds every
// version that passed all its tests, and the page commits to it as you solve.
//
// Reads and writes go through the GitHub API with a fine-grained token that can
// write to this repo only. It lives in the repo's Actions secrets; the deploy
// seals it into the site as vault/token.json, so the page holds it only once the
// passphrase has opened it, and a visitor without the passphrase can't push.
import type { Sealed } from '../vault/crypto';
import type { History, Problem, Saved } from './types';
import type { PasskeyEntry, PasskeysFile } from '../vault/passkey';

export const OWNER = 'himeshahuja';
export const REPO = 'Coach';
export const BRANCH = 'main';
export const HISTORY_PATH = 'public/vault/history.json';
export const PASSKEYS_PATH = 'public/vault/passkeys.json';

export class GitHubError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

// Opening and sealing history.json, done with the passphrase key by the caller.
export interface Codec {
  open(box: Sealed): Promise<History>;
  seal(history: History): Promise<Sealed>;
}


export function client(token: string) {
  async function request(method: string, path: string, body?: unknown, accept = 'application/vnd.github+json') {
    const res = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}${path}`, {
      method,
      headers: {
        accept,
        authorization: `Bearer ${token}`,
        'x-github-api-version': '2022-11-28',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({})) as { message?: string };
      throw new GitHubError(`${method} ${path.split('?')[0]}: ${data.message || res.status}`, res.status);
    }
    return res;
  }
  const api = <T>(method: string, path: string, body?: unknown) => request(method, path, body).then((r) => r.json() as Promise<T>);

  const head = () => api<{ object: { sha: string } }>('GET', `/git/ref/heads/${BRANCH}`).then((r) => r.object.sha);
  // A file's text at a commit, or null if it isn't there. Raw, so no 1 MB limit.
  const read = async (path: string, ref: string) => {
    try {
      return await (await request('GET', `/contents/${path}?ref=${ref}`, undefined, 'application/vnd.github.raw+json')).text();
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404) return null;
      throw e;
    }
  };
  const readHistory = async (codec: Codec, ref: string): Promise<History> => {
    const text = await read(HISTORY_PATH, ref);
    return text ? codec.open(JSON.parse(text) as Sealed) : { v: 1, problems: {} };
  };

  // One commit on top of the branch head; retried if someone pushed in between.
  async function commit(message: string, change: (ref: string) => Promise<{ path: string; content: string } | null>) {
    for (let attempt = 0; ; attempt++) {
      const parent = await head();
      const file = await change(parent);
      if (!file) return false;
      const base = await api<{ tree: { sha: string } }>('GET', `/git/commits/${parent}`);
      const tree = await api<{ sha: string }>('POST', '/git/trees', {
        base_tree: base.tree.sha,
        tree: [{ path: file.path, mode: '100644', type: 'blob', content: file.content }],
      });
      const next = await api<{ sha: string }>('POST', '/git/commits', { message, tree: tree.sha, parents: [parent] });
      try {
        await api('PATCH', `/git/refs/heads/${BRANCH}`, { sha: next.sha });
        return true;
      } catch (e) {
        if (e instanceof GitHubError && e.status === 422 && attempt < 2) continue;
        throw e;
      }
    }
  }

  return {
    // Fails with 401 for a bad token and 404 for one that can't see the repo.
    check: () => api<{ permissions?: { push?: boolean } }>('GET', ''),

    history: async (codec: Codec) => readHistory(codec, await head()),

    // Adds a passing version unless it's the same code as the latest one.
    // The history is read at the branch head, so a solution pushed from
    // another device since this page loaded keeps its number.
    async pushSolution(codec: Codec, p: Problem, code: string, checks: string, at: string) {
      let history: History = { v: 1, problems: {} };
      let saved: number | null = null;
      // The message names only the number: problem names are private.
      await commit(`Solution for problem ${p.num}`, async (ref) => {
        history = await readHistory(codec, ref);
        const list = history.problems[p.id] ?? [];
        if (list.at(-1)?.code === code) { saved = null; return null; }
        const n = Math.max(0, ...list.map((s) => s.n)) + 1;
        const entry: Saved = { n, at, checks, code };
        history = { ...history, problems: { ...history.problems, [p.id]: [...list, entry] } };
        saved = n;
        return { path: HISTORY_PATH, content: JSON.stringify(await codec.seal(history)) + '\n' };
      });
      return { history, saved: saved as number | null };
    },

    // Adds a passkey to passkeys.json (plain JSON: each entry is already ciphertext).
    async addPasskey(entry: PasskeyEntry): Promise<PasskeysFile> {
      let file: PasskeysFile = { v: 1, passkeys: [] };
      await commit('Add a passkey', async (ref) => {
        const text = await read(PASSKEYS_PATH, ref);
        const current = text ? JSON.parse(text) as PasskeysFile : { v: 1 as const, passkeys: [] };
        file = { v: 1, passkeys: [...current.passkeys.filter((p) => p.id !== entry.id), entry] };
        return { path: PASSKEYS_PATH, content: JSON.stringify(file, null, 2) + '\n' };
      });
      return file;
    },

  };
}

export type Client = ReturnType<typeof client>;

// "2026-12-18 09:05" in local time.
export function stamp(d = new Date()): string {
  const two = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

