// Unlocking: the passphrase opens public/vault/problems.json, and the same key
// opens history.json (your solutions) and token.json (the GitHub token, sealed
// by this page the first time you paste it). "Remember this device" keeps the derived key, not the
// passphrase, in IndexedDB as a non-extractable CryptoKey.
import { deriveKey, open, saltOf, sealWithKey, type Sealed } from './crypto';
import type { Bundle, History } from '../coach/types';
import type { Codec } from '../coach/github';

const BASE = import.meta.env.BASE_URL;
const TOKEN_CACHE = 'coach.token';

export interface Unlocked {
  key: CryptoKey;
  vault: Sealed;
  bundle: Bundle;
}

async function fetchSealed(name: string): Promise<Sealed | null> {
  const res = await fetch(`${BASE}vault/${name}`, { cache: 'no-cache' });
  if (!res.ok) return null;
  return res.json().catch(() => null) as Promise<Sealed | null>;
}

// The open problems, for visitors without the passphrase.
export async function loadDemo(): Promise<Bundle | null> {
  const res = await fetch(`${BASE}vault/demo.json`, { cache: 'no-cache' });
  return res.ok ? res.json().catch(() => null) as Promise<Bundle | null> : null;
}

export async function loadVault(): Promise<Sealed> {
  const v = await fetchSealed('problems.json');
  if (!v) throw new Error('The sealed problems (vault/problems.json) are missing from this site.');
  return v;
}

// ---------------------------------------------------------- remembered key --
const DB = 'coach';
const STORE = 'keys';
function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = fn(d.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
}
const remember = (key: CryptoKey) => idb('readwrite', (s) => s.put(key, 'vault'));
export const forget = async () => {
  localStorage.removeItem(TOKEN_CACHE);
  await idb('readwrite', (s) => s.delete('vault')).catch(() => {});
};

export async function unlockRemembered(vault: Sealed): Promise<Unlocked | null> {
  const key = await idb<CryptoKey | undefined>('readonly', (s) => s.get('vault')).catch(() => undefined);
  if (!key) return null;
  try {
    return { key, vault, bundle: await open<Bundle>(key, vault) };
  } catch {
    await forget(); // the vault was sealed again with another passphrase
    return null;
  }
}

// Throws WrongPassphrase when the GCM tag doesn't verify.
export class WrongPassphrase extends Error {}
export async function unlock(vault: Sealed, passphrase: string, keep: boolean): Promise<Unlocked> {
  const key = await deriveKey(passphrase, saltOf(vault), vault.kdf.iterations);
  let bundle: Bundle;
  try {
    bundle = await open<Bundle>(key, vault);
  } catch {
    throw new WrongPassphrase('That passphrase does not open the vault.');
  }
  if (keep) await remember(key).catch(() => {});
  return { key, vault, bundle };
}

// ------------------------------------------------------------------ token --
// This browser's copy first (it's there the moment you paste), then the site's.
export async function loadToken(u: Unlocked): Promise<string | null> {
  const cached = localStorage.getItem(TOKEN_CACHE);
  for (const box of [cached ? JSON.parse(cached) as Sealed : null, await fetchSealed('token.json')]) {
    if (!box) continue;
    try { return await open<string>(u.key, box); } catch { /* sealed with an older key */ }
  }
  return null;
}

export async function sealToken(u: Unlocked, token: string): Promise<string> {
  const box = await sealWithKey(u.key, saltOf(u.vault), u.vault.kdf.iterations, token);
  const text = JSON.stringify(box);
  localStorage.setItem(TOKEN_CACHE, text);
  return text;
}

// ---------------------------------------------------------------- history --
export function codec(u: Unlocked): Codec {
  return {
    open: (box) => open<History>(u.key, box),
    seal: (history) => sealWithKey(u.key, saltOf(u.vault), u.vault.kdf.iterations, history),
  };
}

// The copy this site was built with: read-only, and a deploy behind GitHub.
export async function siteHistory(u: Unlocked): Promise<History> {
  const box = await fetchSealed('history.json');
  return box ? codec(u).open(box) : { v: 1, problems: {} };
}
