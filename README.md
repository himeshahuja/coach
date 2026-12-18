# Coach

A practice room for C++ class-design interview problems: 24 problems, each with a written statement, a skeleton to fill in and the tests that grade it. It runs at **https://himeshahuja.github.io/coach/**, from any browser.

The editor is the one inside VS Code. **Run tests** compiles with clang 22, which runs as WebAssembly in the page (about 100 MB on the first load, cached after that), and runs the problem's tests. Every version that passes them all is kept, and **Solutions** puts any of them back.

## Public repo, private problems

The repo and the site are public. One problem, **LRU Cache**, is open to everyone: the site opens on it, and anyone can write code and run its tests. The other 23 problems and every solution are not public:

- **The open problem.** `public/vault/demo.json` is plain JSON with LRU Cache and the test harness. Visitors' code stays in their own browser, and nothing they run is pushed.
- **Sealed files.** `public/vault/problems.json` holds the statements, skeletons, tests and harness, and `public/vault/history.json` holds every passing solution. Both are encrypted with AES-256-GCM. The key comes from a passphrase via PBKDF2-SHA256 (600,000 rounds). The passphrase is never stored or committed: the page asks for it and decrypts in the browser.
- **Only the passphrase holder can push.** When a run passes, the page decrypts `history.json`, adds the new version, encrypts it again and commits it through the GitHub API. That needs a fine-grained token with Contents read and write on this repo only. The token is an Actions secret: the deploy encrypts it with the passphrase key into the built site as `vault/token.json`, and never commits it. Any device that knows the passphrase can push. Anyone else gets ciphertext.
- **Commit messages say only "Solution for problem NN".**
- **Passkeys.** After unlocking with the passphrase, **Add a passkey** (under Solutions) makes a passkey for this site in your password manager, such as Google Password Manager or iCloud Keychain. From then on, **Unlock with passkey** opens Coach with your fingerprint or face on every device it syncs to, and the passphrase stays the backup. The passkey's PRF secret (WebAuthn's pseudo-random function, given only after that check) wraps the vault key, and `public/vault/passkeys.json` keeps each wrapped copy. Without the passkey, those copies are ciphertext. Passkeys need no secrets in the repo.
- **Remember this device** keeps the derived key, never the passphrase, in IndexedDB. The key is non-extractable, so it can be used but never read back. **Lock and forget this device** (under Solutions) clears the key.

Code you are still working on is saved in the browser as you type. On a device where you haven't touched a problem, it opens at your latest solution.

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
