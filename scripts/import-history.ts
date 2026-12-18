// Adds the solutions in an old Coach checkout's .history/ folder to history.json:
//
//   .history/NN_name/001.cpp, ...   every version that passed
//   .history/NN_name/log.tsv        <n> <tab> YYYY-MM-DD HH:MM <tab> N checks passed
//
//   COACH_PASSPHRASE=... npm run import-history -- ~/Desktop/CS/Coach/.history
//
// Versions already in history.json (same code) are skipped; new ones are
// numbered after the existing ones, oldest first.
import fs from 'node:fs';
import path from 'node:path';
import { files, vaultKey } from './vault.ts';
import type { Saved } from '../src/coach/types.ts';

const dir = process.argv[2];
if (!dir || !fs.existsSync(dir)) throw new Error('Give the path to a .history folder.');
const vault = await vaultKey();
const history = await vault.history();
let added = 0;
for (const id of fs.readdirSync(dir).filter((d) => /^\d\d_/.test(d)).sort()) {
  const log = path.join(dir, id, 'log.tsv');
  if (!fs.existsSync(log)) continue;
  const list: Saved[] = history.problems[id] ?? [];
  for (const line of fs.readFileSync(log, 'utf8').split('\n').filter(Boolean)) {
    const [n, at = '', checks = ''] = line.split('\t');
    const copy = path.join(dir, id, `${String(n).padStart(3, '0')}.cpp`);
    if (!fs.existsSync(copy)) continue;
    const code = fs.readFileSync(copy, 'utf8');
    if (list.some((s) => s.code === code)) continue;
    list.push({ n: Math.max(0, ...list.map((s) => s.n)) + 1, at, checks, code });
    added++;
  }
  history.problems[id] = list;
}
await vault.write(files.history, history);
console.log(`Added ${added} solutions to public/vault/history.json.`);
