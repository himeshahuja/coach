// Encrypts the problems in private/ into public/vault/problems.json.
//
//   private/harness.h            the test harness every problem includes
//   private/NN_name/problem.md   the statement
//   private/NN_name/template.cpp the skeleton (its first line is the heading)
//   private/NN_name/name.txt     the short name in the problem list
//
//   COACH_PASSPHRASE=... npm run seal
//
// It also writes public/vault/demo.json, unencrypted: the problems in OPEN,
// which anyone can try without the passphrase.
import fs from 'node:fs';
import path from 'node:path';
import { files, PRIVATE, vaultKey } from './vault.ts';
import type { Bundle, Problem } from '../src/coach/types.ts';

if (!fs.existsSync(PRIVATE)) throw new Error('No private/ folder: run npm run unseal first.');
const read = (...p: string[]) => fs.readFileSync(path.join(PRIVATE, ...p), 'utf8');
const optional = (...p: string[]) => (fs.existsSync(path.join(PRIVATE, ...p)) ? read(...p) : '');

const problems: Problem[] = fs.readdirSync(PRIVATE)
  .filter((d) => /^\d\d_/.test(d) && fs.statSync(path.join(PRIVATE, d)).isDirectory())
  .sort()
  .map((id) => {
    const template = read(id, 'template.cpp');
    const heading = template.split('\n')[0]?.replace(/^\/\/\s*\d\d\s*—\s*/, '').trim() || id;
    return {
      id,
      num: id.slice(0, 2),
      filename: `${id.slice(3)}.cpp`,
      name: optional(id, 'name.txt').trim() || heading,
      heading,
      template,
      statement: optional(id, 'problem.md'),
    };
  });

const OPEN = ['24_lru_cache'];

const bundle: Bundle = { problems, harness: read('harness.h'), sealedAt: new Date().toISOString() };
await (await vaultKey()).write(files.problems, bundle);
const open = problems.filter((p) => OPEN.includes(p.id));
const demo: Bundle = { ...bundle, problems: open, locked: problems.length - open.length };
fs.writeFileSync(files.demo, JSON.stringify(demo) + '\n');
console.log(`Sealed ${problems.length} problems into public/vault/problems.json; ${open.length} open in demo.json.`);
