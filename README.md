<p align="center">
  <img src="public/favicon.svg" alt="" width="72">
</p>

<h1 align="center">Coach</h1>

<p align="center">A practice room for C++ class-design interview problems, compiled and tested in the browser.</p>

<p align="center">
  <a href="https://himeshahuja.github.io/coach/"><img src="https://img.shields.io/badge/live_demo-open-CDEB3B?style=flat-square&labelColor=1F3D2B" alt="Live demo"></a>
  <img src="https://img.shields.io/badge/React-1F3D2B?style=flat-square" alt="React">
  <img src="https://img.shields.io/badge/TypeScript-1F3D2B?style=flat-square" alt="TypeScript">
  <img src="https://img.shields.io/badge/clang-WebAssembly-1F3D2B?style=flat-square" alt="clang in WebAssembly">
  <img src="https://img.shields.io/badge/tests-8_passing-3A6B4A?style=flat-square" alt="8 tests passing">
</p>

<p align="center">
  <img src="docs/demo.gif" alt="LRU Cache's skeleton is run and all 10 tests fail as stubs; a solution is written in, Run tests compiles it with clang in the page, and the verdict turns to 35 of 35 checks passing" width="100%">
</p>

24 problems, each with a written statement, a skeleton to fill in and the tests that grade it. One of them, **LRU Cache**, is open to everyone; the other 23 and every solution are sealed.

## Usage

- **The sheet** on the left is the problem statement. On narrow screens it folds into a **Problem** tab.
- **The editor** is Monaco, the editor inside VS Code, so typing, selection and undo work as they do there. Your code is saved in the browser as you type.
- **Run tests** compiles the file with clang 22 in the page and runs the problem's tests. The verdict shows how many checks pass and the first failure, and **Output** streams the test log; a compile error links to its line.
- **Solutions** lists every version that passed all the tests; any of them can be put back. **Reset** goes back to the skeleton.
- **Unlock all** asks for the passphrase (or a passkey) to open the other 23 problems and the solution history. Only the owner has it.

## Implementation

- **Compiler:** clang 22 from `@yowasp/clang`, running as WebAssembly in a worker that lives for the whole session, so the toolchain (about 100 MB, cached by the browser) is fetched and compiled once. It builds a WASI program with C++17, `-Wall -Wextra` and native WebAssembly exceptions against a prebuilt libc++abi and libunwind (`src/coach/compiler.worker.ts`, `public/runtime/`).
- **Runner:** each run gets a fresh worker with a WASI shim, so **Stop** or a timeout can end an infinite loop without touching the compiler. Traps such as `abort()` or out-of-bounds memory are explained in words (`src/coach/runner.worker.ts`).
- **Tests:** each problem's file includes a small harness (`harness.h`) with `CHECK_EQ` and named test cases; its output is parsed into the verdict and the log (`src/coach/engine.ts`).

### Vault

The repo and the site are public, but the problems and solutions are not.

- **The open problem.** `public/vault/demo.json` is plain JSON with LRU Cache and the test harness. Visitors' code stays in their own browser, and nothing they run is pushed.
- **Sealed files.** `public/vault/problems.json` holds the statements, skeletons, tests and harness, and `public/vault/history.json` holds every passing solution. Both are encrypted with AES-256-GCM. The key comes from a passphrase via PBKDF2-SHA256 (600,000 rounds). The passphrase is never stored or committed: the page asks for it and decrypts in the browser.
- **Only the passphrase holder can push.** When a run passes, the page decrypts `history.json`, adds the new version, encrypts it again and commits it through the GitHub API. That needs a fine-grained token with Contents read and write on this repo only. The token is an Actions secret: the deploy encrypts it with the passphrase key into the built site as `vault/token.json`, and never commits it. Any device that knows the passphrase can push. Anyone else gets ciphertext.
- **Commit messages say only "Solution for problem NN".**
- **Passkeys.** After unlocking with the passphrase, **Add a passkey** (under Solutions) makes a passkey for this site in your password manager, such as Google Password Manager or iCloud Keychain. From then on, **Unlock with passkey** opens Coach with your fingerprint or face on every device it syncs to, and the passphrase stays the backup. The passkey's PRF secret (WebAuthn's pseudo-random function, given only after that check) wraps the vault key, and `public/vault/passkeys.json` keeps each wrapped copy. Without the passkey, those copies are ciphertext. Passkeys need no secrets in the repo.
- **Remember this device** keeps the derived key, never the passphrase, in IndexedDB. The key is non-extractable, so it can be used but never read back. **Lock and forget this device** (under Solutions) clears the key.

## Development

```
npm install
npm run dev        # http://localhost:5173/coach/
npm test           # the vault and the history commits
npm run build
```

The scripts take the passphrase from `COACH_PASSPHRASE`:

```
npm run unseal                       # problems.json -> private/ (gitignored), to edit
npm run seal                         # private/ -> problems.json, and demo.json (OPEN in scripts/seal.ts)
npm run import-history -- <.history> # add solutions from an old checkout's .history/ folder
COACH_NEW_PASSPHRASE=… npm run rekey # change the passphrase (then update the secret; passkeys need adding again)
```

`private/` holds `harness.h` and a folder per problem with `problem.md`, `template.cpp` (its first line is the heading) and `name.txt`.

The deploy needs two repository secrets (Settings → Secrets and variables → Actions):

| Secret | Value |
| --- | --- |
| `COACH_PASSPHRASE` | The passphrase |
| `COACH_GITHUB_TOKEN` | A fine-grained token: this repo only, Contents read and write |

Without them the site still works, but can't push solutions. After changing either, run the deploy workflow again (Actions → Deploy to GitHub Pages → Run workflow).

Pushes to `main` deploy to GitHub Pages through `.github/workflows/deploy.yml`, except for commits that only add a solution: the page reads the history from GitHub, so they need no rebuild.
