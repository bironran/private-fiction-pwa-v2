# Contributing to Private Fiction

Issues and pull requests are welcome. Private Fiction is independently maintained; the maintainer decides what enters the official repository, its roadmap, releases and production deployment.

## Issues

For bugs, include the app version or build identifier, browser/device, steps to reproduce, and expected versus actual behavior. Use a synthetic story or disposable vault. Do not include API keys, OAuth tokens, vault passphrases, personal writing, raw AI request/response logs, backups, or unreviewed diagnostics. Report security or privacy vulnerabilities privately (see [SECURITY.md](SECURITY.md)).

For larger changes, open an issue first to discuss the product direction. Small fixes and focused improvements are welcome without advance approval.

## Pull requests

Fork the repository, create a branch, make a focused change, and open a pull request against `main`. Explain the user-visible effect, relevant design choices and tests run. Keep tests deterministic and synthetic. Do not run real provider calls or use production Drive or Firebase credentials in contribution tests.

```sh
npm ci
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

For simulated Drive coverage, use `VITE_GOOGLE_DRIVE_CLIENT_ID=synthetic-client.invalid` for both build and browser tests. See [README.md](README.md) for local setup.

Preserve the local-first privacy model, author control, and the application's existing data and authority boundaries. The current application is self-contained; the earlier private experimental version is not required to build or contribute.

By submitting a contribution for inclusion, you agree to license your contribution under this repository's MIT license and confirm you have the right to do so. Third-party material must retain any applicable license notices.
