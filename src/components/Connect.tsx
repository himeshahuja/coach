// Under Solutions: whether passing code is pushed to GitHub. The token comes
// from the repo's Actions secrets, sealed into the deployed site by the workflow.
import { OWNER, REPO } from '../coach/github';

export type Link =
  | { state: 'guest' }
  | { state: 'none' }
  | { state: 'connected' }
  | { state: 'broken'; why: string };

export default function Connect({ link, onLock }: { link: Link; onLock: () => void }) {
  if (link.state === 'guest') return null;
  return (
    <section className="connect">
      <p>
        {link.state === 'connected' && <>Passing code is sealed into <span className="mono">history.json</span> and pushed to <span className="mono">{OWNER}/{REPO}</span>.</>}
        {link.state === 'none' && <>Solutions can't be pushed: this deploy has no GitHub token. Add the <span className="mono">COACH_GITHUB_TOKEN</span> secret and run the deploy again.</>}
        {link.state === 'broken' && <>Solutions can't be pushed: GitHub refused the token ({link.why}). Update the <span className="mono">COACH_GITHUB_TOKEN</span> secret and run the deploy again.</>}
      </p>
      <p className="connect-lock">
        <button className="link-btn" onClick={onLock}>Lock and forget this device</button>
      </p>
    </section>
  );
}
