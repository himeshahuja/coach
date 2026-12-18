// Seals everything again under a new passphrase. Then update the
// COACH_PASSPHRASE secret and deploy again; every device asks for the new one.
//
//   COACH_PASSPHRASE=old COACH_NEW_PASSPHRASE=new npm run rekey
import fs from 'node:fs';
import { files, passphrase, vaultKey } from './vault.ts';

const old = await vaultKey();
const bundle = await old.bundle();
if (!bundle) throw new Error('There is no public/vault/problems.json yet.');
const history = await old.history();
fs.rmSync(files.problems);
// Passkeys wrap the old key, so they can't open the new vault.
fs.writeFileSync(files.passkeys, JSON.stringify({ v: 1, passkeys: [] }, null, 2) + '\n');
const next = await vaultKey(passphrase('COACH_NEW_PASSPHRASE'));
await next.write(files.problems, bundle);
await next.write(files.history, history);
console.log('Sealed problems.json and history.json with the new passphrase. Update the COACH_PASSPHRASE secret, then deploy, and add your passkeys again.');
