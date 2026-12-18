// The door: the problems are ciphertext until the passphrase opens them.
import { useState, type FormEvent } from 'react';

export default function Unlock({ onUnlock, onPasskey, onBack, error, busy }: {
  onUnlock: (passphrase: string, keep: boolean) => void;
  onPasskey?: (keep: boolean) => void; // when this site has passkeys and the browser can use them
  onBack?: () => void;
  error: string;
  busy: boolean;
}) {
  const [passphrase, setPassphrase] = useState('');
  const [keep, setKeep] = useState(true);
  const submit = (e: FormEvent) => { e.preventDefault(); if (passphrase) onUnlock(passphrase, keep); };
  return (
    <main className="door">
      <form className="door-card" onSubmit={submit}>
        <svg className="door-mark" viewBox="0 0 32 32" aria-hidden="true"><path d="M12 7c-3 0-3 2-3 4.5s0 4.5-2.5 4.5c2.5 0 2.5 2 2.5 4.5s0 4.5 3 4.5M20 7c3 0 3 2 3 4.5s0 4.5 2.5 4.5c-2.5 0-2.5 2-2.5 4.5s0 4.5-3 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" strokeLinejoin="round" /><rect x="14" y="14" width="4" height="4" fill="var(--accent)" /></svg>
        <h1>Coach</h1>
        <p>A private practice room for C++ class-design problems. One problem is open to everyone; the rest are encrypted, and your passkey or the passphrase opens them in this browser.</p>
        {onPasskey && (
          <>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onPasskey(keep)}>Unlock with passkey</button>
            <p className="door-or">or with the passphrase</p>
          </>
        )}
        <input
          type="password" autoFocus={!onPasskey} autoComplete="current-password" placeholder="Passphrase"
          value={passphrase} onChange={(e) => setPassphrase(e.target.value)} aria-label="Passphrase"
        />
        <label className="door-keep">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Remember this device
        </label>
        <button className={`btn${onPasskey ? '' : ' btn-primary'}`} disabled={busy || !passphrase}>{busy ? 'Unlocking…' : 'Unlock'}</button>
        <p className="door-error" role="alert">{error}</p>
        {onBack && <button type="button" className="link-btn door-back" onClick={onBack}>Back to the open problem</button>}
      </form>
    </main>
  );
}
