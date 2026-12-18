// A passphrase-sealed box: PBKDF2-SHA256 stretches the passphrase into an
// AES-256-GCM key, and GCM's tag means a wrong passphrase fails loudly instead
// of decrypting to garbage. The same code seals in Node (scripts/seal.ts) and
// opens in the browser, since both have WebCrypto.

export interface Sealed {
  v: 1;
  kdf: { name: 'PBKDF2-SHA256'; salt: string; iterations: number };
  iv: string;
  data: string;
}

export const ITERATIONS = 600_000;

const b64 = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

// The vault key's 32 raw bytes. Only held in memory while a passkey may be
// added; a passkey wraps exactly these bytes.
export async function deriveRaw(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array<ArrayBuffer>> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, 256));
}

// Non-extractable: the key can be kept in IndexedDB but never read back out.
export const importRaw = (raw: Uint8Array<ArrayBuffer>) =>
  crypto.subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

// Same key as importRaw(await deriveRaw(...)), without the raw bytes ever existing.
export async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export const saltOf = (box: Sealed) => unb64(box.kdf.salt);
export const newSalt = () => random(16);

export async function sealWithKey(key: CryptoKey, salt: Uint8Array, iterations: number, value: unknown): Promise<Sealed> {
  const iv = random(12);
  const plain = new TextEncoder().encode(JSON.stringify(value));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  return { v: 1, kdf: { name: 'PBKDF2-SHA256', salt: b64(salt), iterations }, iv: b64(iv), data: b64(data) };
}

export async function seal(passphrase: string, value: unknown, iterations = ITERATIONS): Promise<Sealed> {
  const salt = newSalt();
  return sealWithKey(await deriveKey(passphrase, salt, iterations), salt, iterations, value);
}

// Throws on a wrong key (the GCM tag doesn't verify).
export async function open<T>(key: CryptoKey, box: Sealed): Promise<T> {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.data));
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}
