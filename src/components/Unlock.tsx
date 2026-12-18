// The door: the problems are ciphertext until the passphrase opens them.
import { useState, type FormEvent } from 'react';

export default function Unlock({ onUnlock, onBack, error, busy }: {
  onUnlock: (passphrase: string, keep: boolean) => void;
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
        <svg className="door-mark" viewBox="0 0 32 32" aria-hidden="true"><path d="M12 8c-3 0-3 2-3 4s0 4-2 4c2 0 2 2 2 4s0 4 3 4M20 8c3 0 3 2 3 4s0 4 2 4c-2 0-2 2-2 4s0 4-3 4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><circle cx="16" cy="16" r="2" fill="var(--accent)" /></svg>
        <h1>Coach</h1>
        <p>A private practice room for C++ class-design problems. One problem is open to everyone; the rest are encrypted, and the passphrase opens them in this browser.</p>
        <input
          type="password" autoFocus autoComplete="current-password" placeholder="Passphrase"
          value={passphrase} onChange={(e) => setPassphrase(e.target.value)} aria-label="Passphrase"
        />
        <label className="door-keep">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Remember this device
        </label>
        <button className="btn btn-primary" disabled={busy || !passphrase}>{busy ? 'Unlocking…' : 'Unlock'}</button>
        <p className="door-error" role="alert">{error}</p>
        {onBack && <button type="button" className="link-btn door-back" onClick={onBack}>Back to the open problem</button>}
      </form>
    </main>
  );
}
