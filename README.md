# Private Fiction v2

**Write the story. Talk about the story.**

**Two conversations. One creative partner.**

Write the narrative in Story and talk it through with Coauthor. Explore possibilities, disagree and decide together what happens next. The creative conversation can shape the fiction while staying outside it.

Private Fiction is free and open source. It stores writing in a local encrypted vault and supports writing offline. AI assistance is optional. The provider you select may charge for inference and has its own privacy and content policies.

[Open the official app](https://private-fiction.top/) · **[Try the interactive demos in beta](https://private-fiction.top/beta/demo/)** · [Visit the official YouTube channel](https://www.youtube.com/channel/UCykh7lxqaqxYbytBXPHyNIw/)

[About Private Fiction](https://private-fiction.top/about) · **Articles in beta:** [How story memory works](https://private-fiction.top/beta/about/story-memory/), [Keeping control of your character](https://private-fiction.top/beta/about/character-agency/), [How much does AI writing cost?](https://private-fiction.top/beta/about/cost/).

**Story Builder** lets you turn a question into a reusable story generator. In **Story tools**, choose **Sketch** beside **Main characters**. Ask about a habit, a relationship or a private ambition. Use **Sensory details** to explore a voice, place or object, or choose **Sketch…** in an existing story’s Brainstorm. With **Save to Background**, you can keep the details you like even if you started without a file. Review Foundation and Opening separately. The in-app Guide walks through the workflow.

## Try Private Fiction

Try three guided demos with prepared responses. No account or API key is required.

- [Write together](https://private-fiction.top/demo/#writing) · Discuss a scene with Coauthor, challenge its suggestions, and see how your direction changes the narrative.
- [Start with one line (beta)](https://private-fiction.top/beta/demo/#story-builder-premise) · Sketch a lighthouse keeper and give her a history with her missing sister. Watch their childhood ritual return in the first scene. Choose **Jump to character sketch** to go straight there.
- [Start with background](https://private-fiction.top/demo/#story-builder) · Bring in notes for a sequel, find the narrator’s voice and carry a reviewed plan into Writing.

In the application, you write freely with your chosen AI provider.

## One decision, two views

The writer wants the Martian envoy to miss the tension between two humans. In Coauthor, they push back on an idea. In Story, the envoy stays oblivious.

| Discuss the scene with Coauthor | Read the next passage in Story |
| --- | --- |
| [![The writer asks Coauthor to delay the envoy’s reaction.](https://github.com/user-attachments/assets/1c1afdc9-f7c1-4c21-97b6-72eb28f055cf)](https://github.com/user-attachments/assets/1c1afdc9-f7c1-4c21-97b6-72eb28f055cf) | [![The envoy seems unmoved by the tension between the humans.](https://github.com/user-attachments/assets/9bd9099a-d6e9-413c-af5c-a53d8dafc1d1)](https://github.com/user-attachments/assets/9bd9099a-d6e9-413c-af5c-a53d8dafc1d1) |

## Save an idea for the right moment

Ada is at a funeral. You want her to find a parcel under her childhood bed. The next scene might be the drive home. Which moment should bring the idea back?

- Choose **When the situation changes** for the very next scene.
- Choose **Upcoming situation… → Describe when** for a specific moment, such as “When Ada returns to her childhood bedroom.” The idea can come back even if the scene continues.

In an open story, choose **Brainstorm → Ideas → + Add → Add idea**. Write the discovery in **Idea**, choose its timing and duration, then decide whether to review the match or allow automatic activation. A ready idea can guide a future reply. What happens is still open. See **Guide → Ideas and situations** for the full example.

## See Private Fiction in action

| Video | What you’ll see |
| --- | --- |
| <a href="https://www.youtube.com/watch?v=a-Ooq5RODeE"><img src="public/showcase/writing.webp" width="200" alt="Watch Meet your AI coauthor on YouTube"></a> | **Meet your AI coauthor** · Writing · 1:12<br>Pause the scene to talk with Coauthor, then see how one creative decision shapes the next passage. |
| <a href="https://www.youtube.com/watch?v=RZmfxCyYjOs"><img src="public/showcase/situations.webp" width="200" alt="Watch Save it for the right moment on YouTube"></a> | **Save it for the right moment** · Ideas and situations · 1:29<br>Save a clue for Ada’s return to her childhood bedroom. Watch it come back without a reminder. |
| <a href="https://www.youtube.com/watch?v=hWnG1Aa7j6k"><img src="public/showcase/brainstorm.webp" width="200" alt="Watch Explore possibilities together on YouTube"></a> | **Explore possibilities together** · Brainstorm · 1:06<br>Follow a hunch with Coauthor and save a possibility for later. |
| <a href="https://www.youtube.com/watch?v=UpbN0PZcRMo"><img src="public/showcase/story-builder.webp" width="200" alt="Watch Story Builder workflow (v2.3) on YouTube"></a> | **Story Builder workflow (v2.3)** · Story Builder · 1:35<br>A disconnected phone rings. Watch a secret knock go from a suggestion in chat to the opening lines of a lighthouse mystery. |
| <a href="https://www.youtube.com/watch?v=LAmrR6IonA0"><img src="public/showcase/story-builder-background.webp" width="200" alt="Watch Return to a world you love on YouTube"></a> | **Return to a world you love** · Story Builder + Background · 1:18<br>Bring an established world into the conversation and decide where its story goes next. |

## How Private Fiction works

![The narrative engine writes the next story turn. Coauthor discusses it outside the fiction, Memory updates remembered facts one turn later, and Brainstorm explores future ideas in a separate thread.](docs/how-private-fiction-works.png)

![A reusable story generator develops a foundation and ideas with Coauthor. The same starting material can lead to several independent stories.](docs/story-generator-workflow.png)

![Have something ready? You don't have to start from zero. Use Private Fiction's background import to analyze your text for background, characters, voice and world rules. You can import story text, discussions, description and even "role play ads".](docs/background-import-workflow.png)


## Run locally

Use Node 22.12 or later and install this repository’s dependencies.

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite. Create a vault and save a passage to write offline. To use Coauthor, choose an AI provider and enter its API key in Settings. Using AI sends the selected provider relevant unencrypted writing context and may incur charges. Localhost and a secure web origin both support the browser cryptography used by the vault. Each origin and browser profile has its own local vault. Draft recovery and reopening the last item are enabled by default. You can change either under **Settings → This device**. Drafts are encrypted and stored only on this device.

For the installable app and offline shell, run the production build and preview.

```sh
npm run build
npm run preview
```

Keep the vault passphrase and a separate backup. In **Settings → Drive & data**, use **Export encrypted backup…** to save the library or the open story with a separate passphrase. **Library → Import** opens the encrypted backup, previews its contents and creates independent local copies. The backup contains saved author material and excludes provider keys, device drafts and diagnostics. Plaintext v2 exports and format-2 plaintext ZIP import from v1 (a previous experimental version, private) remain available. The current application builds and runs independently of v1.

## AI providers

You can write locally without a key or try the three guided demos from discovery. For AI replies, connect a provider using your own key. Usage may cost money. If you try to send before connecting, **Connect AI** takes you to the connection form. Save it and explicitly send or retry when ready.

The empty Library offers **Play a character** to choose character ownership and a viewpoint, **Develop an idea** to open Story Builder with a title, and **Continue my writing** to save your own opening passage before requesting a reply. **Import PF archive** opens supported Private Fiction backups and exports.

Venice with Gemma 4 31B IT is the initial selection. Venice, OpenRouter, Hugging Face, NanoGPT and Hypercove each have a **recommended models** menu in onboarding and Settings. Choose a recommendation or open the model ID controls to type an exact **Model ID**. Custom (OpenAI-compatible) uses manual entry. The same saved model handles Narrative, Coauthor, situation checks, automatic Memory and Background analysis.

Hypercove recommendations show the categories reported by its catalog on December 26, 2026. Flash 3.5, Pro 3.5 and Mistral 5 Flash are listed as **Verifiably Private**, and Kimi K3.2 Flash is listed as **Incognito**. [Hypercove model catalog](https://deepshi.ai/api-integration/models)

After an eligible generated reply is saved, a separate request runs alongside Coauthor. It checks for a significant situation change and independently considers up to three waiting ideas at a time. Delayed Memory can also find an earlier change. Review or adjust dividers in Coauthor.

For Custom, use the provider’s HTTPS base URL (for example, `https://api.example.com/v1`), exact model ID and API key. The key is bound to the full Chat Completions endpoint, including its path and port. The app shows the destination and asks you to authorize it separately on each device. Drive can sync the encrypted connection settings and key. Approval stays in the browser and can be revoked in Settings. Your endpoint needs a trusted TLS certificate and browser CORS support for POST requests with `Authorization` and `Content-Type`. Check the browser Network and Console tabs and the provider’s CORS policy if the request fails.

The optional advanced JSON editor accepts generation controls supported by the selected route. The recommended Kimi K3.2 Flash and Mistral 5 Flash routes, including the Hugging Face Mistral preview, require reasoning and use Low by default. Use a supported explicit effort to override it. Hypercove Flash 3.5 and Pro 3.5 default to reasoning off. Pro uses its highest effort whenever reasoning is enabled. Results vary by model and provider.

**Test** sends a synthetic prompt with a 128-token allowance and checks for a complete JSON reply. Reasoning can use that allowance before any answer appears. The Test reports this separately from rejected credentials. Streaming and narrative quality require separate checks.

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

The browser tests use installed Chrome or Playwright Chromium. Completions and Drive traffic are intercepted. The suite uses three workers by default. Use `npm run test:browser -- --workers=1` to debug serially. To include the Drive journeys, build and test with a synthetic public client ID.

```sh
export VITE_GOOGLE_DRIVE_CLIENT_ID=synthetic-client.invalid
npm run build
npm run test:browser
```

See [current engineering status](docs/WORK-STATE.md) for coverage and validation limits.

### Live model checks

Run live model checks manually and only on explicit request. The ordinary unit and browser suites run without provider access. For a requested check, use a local ignored key file such as `venice.env`, `hypercove.env` or `nanogpt.env`, with the matching provider key on one line. Keep the key out of commits, request captures and terminal output. Use Venice `google-gemma-4-31b-it` with reasoning Off unless the request specifies another configuration.

Use synthetic story material and the existing app request path. For a prompt comparison, hold the story, settings and provider configuration constant. Review complete replies and ideas in context, then verify what the app admitted. Record the request count and token usage against the authorized budget.

## Project information

- [Product specification](docs/SPEC.md), [implementation guide](docs/IMPLEMENTATION.md) and [deferred roadmap](docs/review/improvements/README.md).
- [Self-hosting guide](docs/deploy/README.md) for running an independent site with your own infrastructure.
- [Contributing](CONTRIBUTING.md) and [private vulnerability reporting](SECURITY.md).
- [MIT license](LICENSE) for project source and [third-party notices](public/third-party-notices.txt) for bundled dependencies. The official hosted service has its own [terms](https://private-fiction.top/terms) and [privacy policy](https://private-fiction.top/privacy).
