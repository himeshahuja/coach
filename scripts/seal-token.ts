// Seals the GitHub token from the repo's Actions secrets into the built site,
// so it is deployed but never committed:
//
//   COACH_PASSPHRASE=... COACH_GITHUB_TOKEN=... npm run seal-token -- dist/vault/token.json
//
// The token is a fine-grained one with Contents read and write on this repo only.
// Fails if the passphrase doesn't open problems.json, so a wrong secret breaks the deploy.
import fs from 'node:fs';
import path from 'node:path';
import { passphrase, vaultKey } from './vault.ts';

const out = process.argv[2];
if (!out) throw new Error('Give the output path, e.g. dist/vault/token.json.');
const token = passphrase('COACH_GITHUB_TOKEN').trim();
const vault = await vaultKey();
fs.mkdirSync(path.dirname(out), { recursive: true });
await vault.write(out, token);
console.log(`Sealed the GitHub token into ${out}.`);
