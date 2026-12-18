// Under Solutions: whether passing code is pushed to GitHub, and the one-time
// form that hands this page a token.
import { useState, type FormEvent } from 'react';
import { OWNER, REPO } from '../coach/github';

export type Link =
  | { state: 'guest' }
  | { state: 'none' }
  | { state: 'connected'; stored: 'repo' | 'browser' }
  | { state: 'broken'; why: string };

export default function Connect({ link, onToken, onLock }: {
  link: Link;
  onToken: (token: string) => Promise<void>;
  onLock: () => void;
}) {
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onToken(token.trim());
      setToken('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (link.state === 'guest') return null;
  return (
    <section className="connect">
      {link.state === 'connected' ? (
        <p>
          Passing code is sealed into <span className="mono">history.json</span> and pushed to <span className="mono">{OWNER}/{REPO}</span>.
          {link.stored === 'browser' && ' The token is kept in this browser only: it could not be saved to the repo, so other devices will ask for it.'}
        </p>
      ) : (
        <form onSubmit={submit}>
          <p>
            {link.state === 'broken' ? `GitHub refused the saved token (${link.why}). Paste a new one.` : 'To keep solutions, connect GitHub once.'}{' '}
            Create a <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">fine-grained token</a> with
            access to only the <span className="mono">{REPO}</span> repo, and Contents set to read and write.
            It is sealed with your passphrase before it leaves this page.
          </p>
          <div className="connect-row">
            <input type="password" placeholder="github_pat_…" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false} />
            <button className="btn btn-small" disabled={busy || !token.trim()}>{busy ? 'Checking…' : 'Connect'}</button>
          </div>
          {error && <p className="connect-error">{error}</p>}
        </form>
      )}
      <p className="connect-lock">
        <button className="link-btn" onClick={onLock}>Lock and forget this device</button>
      </p>
    </section>
  );
}
