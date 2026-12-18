// Vault -> passphrase -> GitHub -> the IDE.
import { useEffect, useState } from 'react';
import App, { type Connection } from './App';
import Unlock from './components/Unlock';
import { startCompiler } from './coach/engine';
import { client, GitHubError } from './coach/github';
import { codec, forget, loadToken, loadVault, sealToken, siteHistory, unlock, unlockRemembered, WrongPassphrase, type Unlocked } from './vault/session';
import type { Sealed } from './vault/crypto';

type Stage =
  | { kind: 'loading'; text: string }
  | { kind: 'locked'; vault: Sealed; error: string; busy: boolean }
  | { kind: 'open'; u: Unlocked; connection: Connection }
  | { kind: 'failed'; text: string };

const why = (e: unknown) => (e instanceof GitHubError && e.status === 401 ? 'the token is invalid or expired'
  : e instanceof GitHubError && e.status === 404 ? 'the token cannot see the Coach repo'
    : e instanceof Error ? e.message : String(e));

// With a token, history comes fresh from GitHub; without one, the site's copy.
async function connectWith(u: Unlocked, token: string | null): Promise<Connection> {
  if (token) {
    const github = client(token);
    try {
      return { github, history: await github.history(codec(u)), link: { state: 'connected', stored: 'repo' } };
    } catch (e) {
      return { github: null, history: await siteHistory(u), link: { state: 'broken', why: why(e) } };
    }
  }
  return { github: null, history: await siteHistory(u), link: { state: 'none' } };
}

export default function Root() {
  const [stage, setStage] = useState<Stage>({ kind: 'loading', text: 'Opening the vault…' });

  async function opened(u: Unlocked) {
    startCompiler(); // ~100 MB the first time, so only once unlocked
    setStage({ kind: 'loading', text: 'Loading your code from GitHub…' });
    setStage({ kind: 'open', u, connection: await connectWith(u, await loadToken(u)) });
  }

  useEffect(() => {
    (async () => {
      const vault = await loadVault();
      const u = await unlockRemembered(vault);
      if (u) await opened(u);
      else setStage({ kind: 'locked', vault, error: '', busy: false });
    })().catch((e) => setStage({ kind: 'failed', text: String(e?.message || e) }));
  }, []);

  useEffect(() => {
    if (stage.kind !== 'open') document.documentElement.classList.remove('loading');
  }, [stage.kind]);

  if (stage.kind === 'loading' || stage.kind === 'failed') {
    return <main className="door"><p className={stage.kind === 'failed' ? 'door-error' : 'door-wait'}>{stage.text}</p></main>;
  }
  if (stage.kind === 'locked') {
    const { vault } = stage;
    return (
      <Unlock
        busy={stage.busy}
        error={stage.error}
        onUnlock={(passphrase, keep) => {
          setStage({ kind: 'locked', vault, error: '', busy: true });
          unlock(vault, passphrase, keep).then(opened).catch((e) => setStage({
            kind: 'locked', vault, busy: false,
            error: e instanceof WrongPassphrase ? e.message : String(e?.message || e),
          }));
        }}
      />
    );
  }

  const { u } = stage;
  return (
    <App
      bundle={u.bundle}
      codec={codec(u)}
      connection={stage.connection}
      onToken={async (token) => {
        const github = client(token);
        try { await github.check(); } catch (e) { throw new Error(`GitHub refused it: ${why(e)}.`); }
        const sealed = await sealToken(u, token);
        let stored: 'repo' | 'browser' = 'repo';
        try { await github.storeToken(sealed); } catch { stored = 'browser'; }
        return { github, history: await github.history(codec(u)), link: { state: 'connected', stored } };
      }}
      onLock={() => { forget().then(() => location.reload()); }}
    />
  );
}
