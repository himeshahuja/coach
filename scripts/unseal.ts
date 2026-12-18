// Decrypts public/vault/problems.json into private/ (gitignored) to edit the
// problems; npm run seal puts them back.
//
//   COACH_PASSPHRASE=... npm run unseal
import fs from 'node:fs';
import path from 'node:path';
import { PRIVATE, vaultKey } from './vault.ts';

const bundle = await (await vaultKey()).bundle();
if (!bundle) throw new Error('There is no public/vault/problems.json yet.');
fs.mkdirSync(PRIVATE, { recursive: true });
fs.writeFileSync(path.join(PRIVATE, 'harness.h'), bundle.harness);
for (const p of bundle.problems) {
  const dir = path.join(PRIVATE, p.id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'template.cpp'), p.template);
  fs.writeFileSync(path.join(dir, 'problem.md'), p.statement);
  fs.writeFileSync(path.join(dir, 'name.txt'), `${p.name}\n`);
}
console.log(`Wrote ${bundle.problems.length} problems to private/. Edit them, then npm run seal.`);
