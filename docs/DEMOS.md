# Interactive demos

The standalone player in `public/demo/` offers three independent guided replays. Numbered captions reveal the relevant excerpts. Choose a starting point or open a link directly.

- **Write together** (`#writing`) follows Lorenzo in third person during an established Last Star scene.
- **Start with one line** (`#story-builder-premise`) follows The Cut Line. The writer saves a secret knock as a fact, sketches Mara in Story tools, chooses two questions and edits the reply into a Background passage. Choose **Jump to character sketch** on the introduction to start at Main characters. The writer revises the opening and includes the passage in the new story. Mara answers Nell with a signal from childhood in the first Writing turn. The example uses original scripted material, with no imported background or model attribution.
- **Start with background** (`#story-builder`) keeps the existing Last Star link. It adapts the original excerpts to show reviewed background, shared first person, an optional summary and the first turn in Writing. The simulated reading sequence condenses the reading plan and approvals.

Both Story Builder paths demonstrate independent approval of Foundation and Opening. These are examples of choices a writer can make. The app does not require every step.

Vite copies the directory as static assets into each build. It stays outside the app module graph and service-worker precache. When self-hosting, serve its directory index under the app base path at `demo/`. The demo assets and app exit use relative links. The same app build serves Discover and Guide links for its configured base.

For a standalone preview, run `python3 -m http.server 8080 --bind 127.0.0.1 --directory public` and open `/demo/#writing`, `/demo/#story-builder-premise` or `/demo/#story-builder`. The main app can be built and previewed normally. `?demo=writing&video=1` starts an unattended replay. `?demo=writing&capture=1` exposes its deterministic clock through `window.replay`. Replace the demo name with either Builder ID above to play or capture that timeline.

Run `npm run build` followed by `npm run test:browser -- --grep "standalone demo"` to exercise these pages and their app links in Chromium. The tests use prepared content and do not need provider credentials.

The two Last Star closing cards credit `google-gemma-4-31b-it` for the original sessions. Playback is free. The estimates illustrate comparable API generation using assumed aggregate input/output of 56,000/7,000 tokens for the original background example and 170,000/12,000 for Write together. At the Venice API catalogue rates of $0.12 input and $0.36 output per million tokens, these workloads yield roughly $0.009 and $0.025 respectively. The rounded card ranges allow for variation in workload and rates. Actual totals depend on context length, provider, settings and auxiliary calls. [Venice API model catalogue](https://api.venice.ai/api/v1/models)
