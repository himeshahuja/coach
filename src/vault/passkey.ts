// Unlocking with a passkey instead of the passphrase.
//
// A passkey (in Google Password Manager, iCloud Keychain, a security key...)
// can answer WebAuthn's PRF extension: given a salt, it returns 32 secret bytes,
// only after the fingerprint, face or PIN check, and always the same bytes for
// the same passkey and salt. Those bytes, through HKDF, wrap the vault key.
//
// public/vault/passkeys.json lists each passkey's id, its salt and the wrapped
// vault key. That's safe to publish: without the passkey itself, the wrapped key
// is ciphertext. The passphrase keeps working as the backup.

export interface PasskeyEntry {
  id: string;      // credential id, base64url
  salt: string;    // PRF input, base64
  iv: string;      // AES-GCM, base64
  wrapped: string; // the vault key's 32 bytes, encrypted; base64
  label: string;
  created: string;
}
export interface PasskeysFile { v: 1; passkeys: PasskeyEntry[] }
export const emptyPasskeys = (): PasskeysFile => ({ v: 1, passkeys: [] });

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64url = (bytes: Uint8Array) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s: string) => unb64(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

export class PasskeyError extends Error {}

export const supported = () => typeof PublicKeyCredential !== 'undefined' && !!navigator.credentials;

async function wrappingKey(prf: ArrayBuffer): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', prf, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode('coach vault key v1') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

type PrfResults = { prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } } };
const prfOf = (cred: PublicKeyCredential) => (cred.getClientExtensionResults() as PrfResults).prf;

// Ask a passkey for its PRF bytes; `ids` limits which passkeys may answer.
async function evaluate(entries: { id: string; salt: string }[]) {
  const evalByCredential = Object.fromEntries(entries.map((e) => [e.id, { first: unb64(e.salt) }]));
  const cred = await navigator.credentials.get({
    publicKey: {
      challenge: random(32), // nothing verifies it: the secret is the PRF output, not a signature
      rpId: location.hostname,
      allowCredentials: entries.map((e) => ({ type: 'public-key' as const, id: unb64url(e.id) })),
      userVerification: 'required',
      extensions: { prf: { evalByCredential } } as AuthenticationExtensionsClientInputs,
    },
  }) as PublicKeyCredential | null;
  if (!cred) throw new PasskeyError('No passkey was used.');
  const first = prfOf(cred)?.results?.first;
  if (!first) throw new PasskeyError('This passkey can’t unlock Coach: its password manager doesn’t support PRF.');
  return { id: b64url(new Uint8Array(cred.rawId)), prf: first };
}

// Creates a passkey for this site and wraps the vault key with it.
export async function register(raw: Uint8Array<ArrayBuffer>, label: string): Promise<PasskeyEntry> {
  const salt = random(32);
  const cred = await navigator.credentials.create({
    publicKey: {
      rp: { name: 'Coach', id: location.hostname },
      user: { id: random(16), name: 'Coach', displayName: 'Coach' },
      challenge: random(32),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs,
    },
  }) as PublicKeyCredential | null;
  if (!cred) throw new PasskeyError('No passkey was created.');
  const id = b64url(new Uint8Array(cred.rawId));
  const prf = prfOf(cred);
  if (prf && prf.enabled === false) throw new PasskeyError('This password manager doesn’t support PRF, so its passkeys can’t unlock Coach.');
  // Some authenticators only give PRF output when the passkey is used, not when it is made.
  const first = prf?.results?.first ?? (await evaluate([{ id, salt: b64(salt) }])).prf;
  const iv = random(12);
  const wrapped = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await wrappingKey(first), raw));
  return { id, salt: b64(salt), iv: b64(iv), wrapped: b64(wrapped), label, created: new Date().toISOString().slice(0, 10) };
}

// Asks for one of the listed passkeys and returns the vault key's bytes.
export async function unwrap(file: PasskeysFile): Promise<Uint8Array<ArrayBuffer>> {
  if (!file.passkeys.length) throw new PasskeyError('No passkeys are set up yet.');
  const { id, prf } = await evaluate(file.passkeys);
  const entry = file.passkeys.find((e) => e.id === id);
  if (!entry) throw new PasskeyError('That passkey isn’t one of Coach’s.');
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(entry.iv) }, await wrappingKey(prf), unb64(entry.wrapped));
    return new Uint8Array(plain);
  } catch {
    throw new PasskeyError('That passkey no longer opens the vault (was the passphrase changed?).');
  }
}

// A label for the passkey list: browser and platform, as far as the page can tell.
export function deviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'browser';
  return `${browser} on ${os}`;
}
