// Shared by the scripts: the vault's files, and the passphrase key.
// The passphrase comes from COACH_PASSPHRASE and is never written anywhere.
import fs from 'node:fs';
import path from 'node:path';
import { deriveKey, ITERATIONS, newSalt, open, saltOf, sealWithKey, type Sealed } from '../src/vault/crypto.ts';
import type { Bundle, History } from '../src/coach/types.ts';

export const ROOT = path.join(import.meta.dirname, '..');
export const PRIVATE = path.join(ROOT, 'private'); // plaintext problems while you edit them (gitignored)
const VAULT = path.join(ROOT, 'public', 'vault');
export const files = {
  problems: path.join(VAULT, 'problems.json'),
  history: path.join(VAULT, 'history.json'),
  token: path.join(VAULT, 'token.json'),
  demo: path.join(VAULT, 'demo.json'), // not sealed: the problems anyone can try
};

const readBox = (file: string): Sealed | null => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);

export function passphrase(name = 'COACH_PASSPHRASE'): string {
  const p = process.env[name];
  if (!p) throw new Error(`Set ${name}.`);
  return p;
}

// The key every sealed file shares, fixed by problems.json's salt. A new vault gets a new salt.
export async function vaultKey(pass = passphrase()) {
  const box = readBox(files.problems);
  const salt = box ? saltOf(box) : newSalt();
  const iterations = box?.kdf.iterations ?? ITERATIONS;
  const key = await deriveKey(pass, salt, iterations);
  if (box) {
    try { await open(key, box); } catch { throw new Error('That passphrase does not open public/vault/problems.json. To change it, use npm run rekey.'); }
  }
  const seal = (value: unknown) => sealWithKey(key, salt, iterations, value);
  const write = async (file: string, value: unknown) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(await seal(value)) + '\n');
  };
  return {
    write,
    bundle: async () => { const b = readBox(files.problems); return b ? open<Bundle>(key, b) : null; },
    history: async (): Promise<History> => { const b = readBox(files.history); return b ? open<History>(key, b) : { v: 1, problems: {} }; },
    token: async () => { const b = readBox(files.token); return b ? open<string>(key, b) : null; },
  };
}
