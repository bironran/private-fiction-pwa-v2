# Private Fiction v2

Private Fiction is a local-first fiction workspace with an encrypted writing vault. Write beside Coauthor, develop ideas and a foundation in Brainstorm, and reuse starting projects.

Use the [official app](https://private-fiction.top/) or host an independent instance.

## Run locally

Use Node 22.12 or later and install this repository’s dependencies.

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite. Create a vault and save a passage to write offline. To use Coauthor, select a model and enter its API key in Settings. Using a configured provider sends selected writing context and can incur charges. localhost and a secure web origin both support the browser cryptography used by the vault. Each origin and browser profile has its own local vault.

For the installable app and offline shell, run the production build and preview.

```sh
npm run build
npm run preview
```

Keep the vault passphrase and a separate backup. In **Settings → Drive & data**, use **Export encrypted backup…** to save the library or the open story with a separate passphrase. **Library → Import** opens the encrypted backup, previews its contents and creates independent local copies. The backup contains saved author material and excludes provider keys, device drafts and diagnostics. Plaintext v2 exports and format-2 plaintext ZIP import from v1 (a previous experimental version, private) remain available. The current application builds and runs independently of v1.

## Optional Google Drive

1. In a dedicated v2 Google Cloud project, enable the Google Drive API and configure OAuth consent for `https://www.googleapis.com/auth/drive.appdata`. If the app uses an External audience in Testing, add your test Google account under **Audience → Test users**. [Drive API in Google Cloud](https://console.cloud.google.com/apis/library/drive.googleapis.com) · [OAuth consent setup](https://developers.google.com/workspace/guides/configure-oauth-consent)
2. In **Google Auth Platform → Clients**, create a **Web application** OAuth client. Under **Authorized JavaScript origins**, add `http://localhost` and `http://localhost:5173` for the local dev server. If you use preview, also add its exact origin, such as `http://127.0.0.1:4197`. The browser uses the public client ID and the Google consent popup. [Google’s web client setup](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid)
3. Add this line to `.env.local` in the repository root and restart `npm run dev`. For preview, rebuild after adding the client ID.

   ```dotenv
   VITE_GOOGLE_DRIVE_CLIENT_ID=your-client-id.apps.googleusercontent.com
   ```

4. Use a fresh browser profile and create a disposable test vault with one sample passage. In **Settings → Drive & data**, choose **Connect Google Drive** and authorize the test account. Wait for **Synced**. In a second fresh profile at the same URL, choose **Open an existing Google Drive vault…** before creating a vault, use the same Google account and test vault passphrase, then open the story and check its passage. Drive stores the encrypted data in a hidden application data folder. [Google Drive app data](https://developers.google.com/workspace/drive/api/guides/appdata)

Unlocking a vault with a saved Drive connection reuses the short-lived token encrypted in this browser’s local vault, including after the app relaunches. When a token needs renewing, the app tries to reuse the browser’s Google session. If Google needs an account choice or consent, select **Connect** in the header. Local writing remains available while Drive is disconnected. **Disconnect this device** clears the saved token and pauses automatic reconnection until you connect again.

Open **App menu → Sync diagnostics** or **Settings → Drive & data → Sync diagnostics** to inspect current stream status and the unlocked session’s replication history. **Copy report** and **Download JSON** export safe metadata for the selected scope and include the selected event’s retained chain. Inspection and export do not start sync.

## Verify

```sh
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

The browser tests use installed Chrome or Playwright Chromium. Completions and Drive traffic are intercepted. To include the two-profile Drive and backup test, build and test with a synthetic public client ID.

```sh
export VITE_GOOGLE_DRIVE_CLIENT_ID=synthetic-client.invalid
npm run build
npm run test:browser
```

See [current engineering status](docs/WORK-STATE.md) for coverage and validation limits.

### Live model checks

Run live model checks manually and only on explicit request. The ordinary unit and browser suites run without provider access. For a requested check, use an ignored root `venice.env` containing the Venice API key on one line. Keep the key out of commits, request captures and terminal output. Use Venice `google-gemma-4-31b-it` with reasoning Off unless the request specifies another configuration.

Use synthetic story material and the existing app request path. For a prompt comparison, hold the story, settings and provider configuration constant. Review complete replies and ideas in context, then verify what the app admitted. Record the request count and token usage against the authorized budget.

## Project information

- [Product specification](docs/SPEC.md), [implementation guide](docs/IMPLEMENTATION.md) and [deferred roadmap](docs/review/improvements/README.md).
- [Self-hosting guide](docs/deploy/README.md) for running an independent site with your own infrastructure.
- [Contributing](CONTRIBUTING.md) and [private vulnerability reporting](SECURITY.md).
- [MIT license](LICENSE) for project source and [third-party notices](public/third-party-notices.txt) for bundled dependencies. The official hosted service has its own [terms](https://private-fiction.top/terms) and [privacy policy](https://private-fiction.top/privacy).
