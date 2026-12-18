// Under Solutions: whether passing code is pushed to GitHub, the passkeys that
// can unlock Coach, and locking this device. The GitHub token comes from the
// repo's Actions secrets, sealed into the deployed site by the workflow.
import { useState } from 'react';
import { OWNER, REPO } from '../coach/github';

export type Link =
  | { state: 'guest' }
  | { state: 'none' }
  | { state: 'connected' }
  | { state: 'broken'; why: string };

export interface Passkeys {
  list: string[];
  add?: () => Promise<void>; // absent when this page can't add one (see Root)
}

export default function Connect({ link, onLock, passkeys }: { link: Link; onLock: () => void; passkeys?: Passkeys }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  if (link.state === 'guest') return null;

  async function add() {
    setBusy(true);
    setNote('');
    try {
      await passkeys!.add!();
      setNote('Passkey added. Other devices can use it once the site redeploys, in a minute or two.');
    } catch (e) {
      const err = e as Error;
      setNote(err?.name === 'NotAllowedError' ? '' : `Not added: ${err?.message || err}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="connect">
      <p>
        {link.state === 'connected' && <>Passing code is sealed into <span className="mono">history.json</span> and pushed to <span className="mono">{OWNER}/{REPO}</span>.</>}
        {link.state === 'none' && <>Solutions can't be pushed: this deploy has no GitHub token. Add the <span className="mono">COACH_GITHUB_TOKEN</span> secret and run the deploy again.</>}
        {link.state === 'broken' && <>Solutions can't be pushed: GitHub refused the token ({link.why}). Update the <span className="mono">COACH_GITHUB_TOKEN</span> secret and run the deploy again.</>}
      </p>
      {passkeys && (
        <div className="passkeys">
          <p>
            {passkeys.list.length
              ? <>Passkeys that unlock Coach: {passkeys.list.join('; ')}.</>
              : <>No passkeys yet. A passkey unlocks Coach with your fingerprint or face instead of the passphrase, on every device your password manager syncs to.</>}
          </p>
          {passkeys.add
            ? <button className="btn btn-small" disabled={busy} onClick={add}>{busy ? 'Waiting for the passkey…' : 'Add a passkey'}</button>
            : <p className="passkeys-why">To add one, lock this device and unlock again: a remembered device can't share the key.</p>}
          {note && <p className="passkeys-note">{note}</p>}
        </div>
      )}
      <p className="connect-lock">
        <button className="link-btn" onClick={onLock}>Lock and forget this device</button>
      </p>
    </section>
  );
}
