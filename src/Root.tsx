// Vault -> passphrase -> GitHub -> the IDE.
import { useEffect, useState } from 'react';
import App, { type Connection } from './App';
import Unlock from './components/Unlock';
import { startCompiler } from './coach/engine';
import { client, GitHubError } from './coach/github';
import { codec, forget, loadDemo, loadPasskeys, loadToken, loadVault, unlockWithRaw, siteHistory, unlock, unlockRemembered, WrongPassphrase, type Unlocked } from './vault/session';
import type { Sealed } from './vault/crypto';
import type { Bundle } from './coach/types';
import { deviceLabel, register, supported, unwrap, type PasskeysFile } from './vault/passkey';

type Stage =
  | { kind: 'loading'; text: string }
  | { kind: 'guest'; vault: Sealed; demo: Bundle }
  | { kind: 'locked'; vault: Sealed; demo: Bundle | null; error: string; busy: boolean }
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
      return { github, history: await github.history(codec(u)), link: { state: 'connected' } };
    } catch (e) {
      return { github: null, history: await siteHistory(u), link: { state: 'broken', why: why(e) } };
    }
  }
  return { github: null, history: await siteHistory(u), link: { state: 'none' } };
}

// ~100 MB the first time; started once, by the demo or by unlocking.
let compilerStarted = false;
const ensureCompiler = () => { if (!compilerStarted) { compilerStarted = true; startCompiler(); } };

export default function Root() {
  const [stage, setStage] = useState<Stage>({ kind: 'loading', text: 'Opening the vault…' });
  const [passkeys, setPasskeys] = useState<PasskeysFile>({ v: 1, passkeys: [] });

  async function opened(u: Unlocked) {
    ensureCompiler();
    setStage({ kind: 'loading', text: 'Loading your code from GitHub…' });
    setStage({ kind: 'open', u, connection: await connectWith(u, await loadToken(u)) });
  }

  useEffect(() => {
    (async () => {
      const [vault, demo, keys] = await Promise.all([loadVault(), loadDemo(), loadPasskeys()]);
      setPasskeys(keys);
      const u = await unlockRemembered(vault);
      if (u) await opened(u);
      else if (demo?.problems.length) { ensureCompiler(); setStage({ kind: 'guest', vault, demo }); }
      else setStage({ kind: 'locked', vault, demo: null, error: '', busy: false });
    })().catch((e) => setStage({ kind: 'failed', text: String(e?.message || e) }));
  }, []);

  useEffect(() => {
    if (stage.kind !== 'open') document.documentElement.classList.remove('loading');
  }, [stage.kind]);

  if (stage.kind === 'loading' || stage.kind === 'failed') {
    return <main className="door"><p className={stage.kind === 'failed' ? 'door-error' : 'door-wait'}>{stage.text}</p></main>;
  }
  if (stage.kind === 'guest') {
    const { vault, demo } = stage;
    return (
      <App
        key="guest"
        bundle={demo}
        codec={null}
        connection={{ github: null, history: { v: 1, problems: {} }, link: { state: 'guest' } }}
        onLock={() => {}}
        onUnlock={() => setStage({ kind: 'locked', vault, demo, error: '', busy: false })}
      />
    );
  }
  if (stage.kind === 'locked') {
    const { vault, demo } = stage;
    return (
      <Unlock
        busy={stage.busy}
        error={stage.error}
        onBack={demo ? () => setStage({ kind: 'guest', vault, demo }) : undefined}
        onPasskey={passkeys.passkeys.length && supported() ? (keep) => {
          setStage({ kind: 'locked', vault, demo, error: '', busy: true });
          unwrap(passkeys).then((raw) => unlockWithRaw(vault, raw, keep)).then(opened).catch((e) => setStage({
            kind: 'locked', vault, demo, busy: false,
            // Closing the passkey prompt is not an error worth showing.
            error: e?.name === 'NotAllowedError' ? '' : String(e?.message || e),
          }));
        } : undefined}
        onUnlock={(passphrase, keep) => {
          setStage({ kind: 'locked', vault, demo, error: '', busy: true });
          unlock(vault, passphrase, keep).then(opened).catch((e) => setStage({
            kind: 'locked', vault, demo, busy: false,
            error: e instanceof WrongPassphrase ? e.message : String(e?.message || e),
          }));
        }}
      />
    );
  }

  const { u } = stage;
  return (
    <App
      key="owner"
      bundle={u.bundle}
      codec={codec(u)}
      connection={stage.connection}
      onLock={() => { forget().then(() => location.reload()); }}
      passkeys={{
        list: passkeys.passkeys.map((p) => `${p.label}, added ${p.created}`),
        // Needs the key's bytes (a passphrase or passkey unlock in this page) and a token to commit.
        add: u.raw && stage.connection.github && supported() ? async () => {
          const entry = await register(u.raw!, deviceLabel());
          setPasskeys(await stage.connection.github!.addPasskey(entry));
        } : undefined,
      }}
    />
  );
}
