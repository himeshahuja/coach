// Unlocking: the passphrase opens public/vault/problems.json, and the same key
// opens history.json (your solutions) and token.json (the GitHub token, from the
// repo's Actions secrets, sealed into the deployed site by the workflow). "Remember this device" keeps the derived key, not the
// passphrase, in IndexedDB as a non-extractable CryptoKey.
import { deriveRaw, importRaw, open, saltOf, sealWithKey, type Sealed } from './crypto';
import type { Bundle, History } from '../coach/types';
import type { Codec } from '../coach/github';
import { emptyPasskeys, type PasskeysFile } from './passkey';

const BASE = import.meta.env.BASE_URL;

export interface Unlocked {
  // The key's bytes, present only after a passphrase or passkey unlock in this
  // page (never after a remembered-device one): what a new passkey wraps.
  raw?: Uint8Array<ArrayBuffer>;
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

// The passkeys that can unlock this site (public/vault/passkeys.json).
export async function loadPasskeys(): Promise<PasskeysFile> {
  const res = await fetch(`${BASE}vault/passkeys.json`, { cache: 'no-cache' }).catch(() => null);
  return (res?.ok ? await res.json().catch(() => null) as PasskeysFile | null : null) ?? emptyPasskeys();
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
export function unlock(vault: Sealed, passphrase: string, keep: boolean): Promise<Unlocked> {
  return deriveRaw(passphrase, saltOf(vault), vault.kdf.iterations)
    .then((raw) => unlockWithRaw(vault, raw, keep))
    .catch((e) => { throw e instanceof WrongKey ? new WrongPassphrase('That passphrase does not open the vault.') : e; });
}

// The vault key's bytes, from the passphrase or a passkey.
export class WrongKey extends Error {}
export async function unlockWithRaw(vault: Sealed, raw: Uint8Array<ArrayBuffer>, keep: boolean): Promise<Unlocked> {
  const key = await importRaw(raw);
  let bundle: Bundle;
  try {
    bundle = await open<Bundle>(key, vault);
  } catch {
    throw new WrongKey('That key does not open the vault.');
  }
  if (keep) await remember(key).catch(() => {});
  return { key, raw, vault, bundle };
}

// ------------------------------------------------------------------ token --
// Only in the deployed site: the workflow seals it from the secrets at build time.
export async function loadToken(u: Unlocked): Promise<string | null> {
  const box = await fetchSealed('token.json');
  if (!box) return null;
  try { return await open<string>(u.key, box); } catch { return null; }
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
