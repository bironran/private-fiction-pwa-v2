# Self-hosting Private Fiction

The official app is available at https://private-fiction.top/. A local or independently hosted installation does not require access to the official service's infrastructure or private development history.

Use Node.js 22.12 or later. Follow the repository README to configure your own optional Google Drive web OAuth client and exact allowed origins. The browser uses a public OAuth client ID (`VITE_GOOGLE_DRIVE_CLIENT_ID`); never put provider keys, service account credentials, OAuth client secrets, access tokens or vault passwords in any `VITE_*` variable or build asset. Provider keys are entered in the unlocked app. Deploy over HTTPS for browser cryptography and service workers (localhost is suitable for development).

```sh
npm ci
npm test
npm run build
npm run preview
```

The `dist/` directory is a static site. The checked-in `firebase.json` includes the app shell fallback, cache headers, and content security policy. If hosting elsewhere, preserve the equivalent security and routing behavior and verify OAuth, service worker updates, offline behavior and privacy-information links. For optional showcase playback the policy allows `https://www.youtube-nocookie.com` in `frame-src`. The player uses an origin-only referrer. The parent app needs no additional video origins for scripts, images or fetches. For direct provider connections the policy uses `connect-src 'self' https:` and retains the other directives. The Custom approval is enforced in the app. The browser policy permits HTTPS requests from page scripts. A Custom provider still needs to allow the app origin and its request headers through CORS.

Serve static directory indexes before the SPA fallback. `/about/` serves `about/index.html`. Each of `ai-roleplay`, `story-memory`, `character-agency`, `story-builder`, `cost`, `models` and `privacy` has a directory index at `/about/<slug>/`. Normalize a request without the last slash to the directory URL. Keep `/info/about.html` and `/info/articles/<slug>.html` accessible as aliases. Rewrite `/privacy` and `/terms`, including their trailing-slash variants, to `/info/privacy.html` and `/info/terms.html` before the SPA fallback. Keep `/info/info.css` directly accessible. The included Firebase configuration and Vite dev and preview follow this layout. A secondary beta build uses the same paths under `/beta/`.

For an independent public site, set the optional build environment variable to your site's origin, for example `PF_SITE_ORIGIN=https://fiction.example npm run build`. The root build then embeds absolute canonical URLs for the homepage, hub, articles and legal pages. Supply only the scheme, host and optional port. Builds with the variable unset and beta builds omit canonical links. Serve the resulting build at the configured origin.

Update the absolute URLs in `public/sitemap.xml` and `public/robots.txt` to use your own domain before building for public hosting. Serve both files at the site root and verify that every sitemap URL resolves. The beta sitemap contains no entries.

If adapting to your own Firebase Hosting project, set up your own CLI authentication and site:

```sh
npx firebase-tools target:apply hosting v2-live YOUR_SITE_ID --project YOUR_PROJECT_ID
npx firebase-tools deploy --only hosting:v2-live --project YOUR_PROJECT_ID
```

These are examples for an independent site, not commands to deploy the official service. Review the configuration and public contact/verification metadata for your own deployment; do not claim ownership of the official domain. Do not reuse official credentials, domain verification, or a previous private project's environment. For the official maintainer, production configuration and operational runbooks are kept outside public Git. Contributors do not need them.

The build binds its URL base and vault environment together. Use the default root build for a single installation. A secondary build uses its own base for its manifest, assets, information pages and worker scope. Serve each build at its configured base and route requests for that base to its own files.
If you host a beta build, serve `X-Robots-Tag: noindex` for `/beta` and its descendants.
