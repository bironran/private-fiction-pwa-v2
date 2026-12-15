# Interactive demos

The standalone player in `public/demo/` replays two independent Last Star sessions. **Write together** follows Lorenzo in third person during an established story. **Build a story** develops a separate opening in shared first person. Prepared text and the editorial timeline live beside the player. Captions and numbered evidence explain the scenes without requiring the full prose.

Vite copies the directory as static assets into each build. It stays outside the app module graph and service-worker precache. When self-hosting, serve its directory index under the app base path at `demo/`. The demo assets and app exit use relative links. The same app build serves Discover and Guide links for its configured base.

For a standalone preview, run `python3 -m http.server 8080 --bind 127.0.0.1 --directory public` and open `/demo/#writing` or `/demo/#story-builder`. The main app can be built and previewed normally. `?demo=writing&video=1` starts an unattended replay. `?demo=writing&capture=1` exposes its deterministic clock through `window.replay`. Use `story-builder` for the other timeline.

Run `npm run build` followed by `npm run test:browser -- --grep "standalone demo"` to exercise these pages and their app links in Chromium. The tests use prepared content and do not need provider credentials.

The closing cards credit `google-gemma-4-31b-it` for the original sessions. Playback is free. The estimates illustrate comparable API generation using assumed aggregate input/output of 56,000/7,000 tokens for Build a story and 170,000/12,000 for Write together. At the Venice API catalogue rates of $0.12 input and $0.36 output per million tokens, these workloads yield roughly $0.009 and $0.025 respectively. The rounded card ranges allow for variation in workload and rates. Actual totals depend on context length, provider, settings and auxiliary calls. [Venice API model catalogue](https://api.venice.ai/api/v1/models)
