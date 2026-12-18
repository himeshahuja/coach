// Seals everything again under a new passphrase. The sealed token is dropped:
// paste it again after unlocking, and every device asks for the new passphrase.
//
//   COACH_PASSPHRASE=old COACH_NEW_PASSPHRASE=new npm run rekey
import fs from 'node:fs';
import { files, passphrase, vaultKey } from './vault.ts';

const old = await vaultKey();
const bundle = await old.bundle();
if (!bundle) throw new Error('There is no public/vault/problems.json yet.');
const history = await old.history();
fs.rmSync(files.problems);
fs.rmSync(files.token, { force: true });
const next = await vaultKey(passphrase('COACH_NEW_PASSPHRASE'));
await next.write(files.problems, bundle);
await next.write(files.history, history);
console.log('Sealed problems.json and history.json with the new passphrase. Paste the GitHub token again after unlocking.');
