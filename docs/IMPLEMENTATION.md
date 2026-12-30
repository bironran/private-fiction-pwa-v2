# Implementation guide

[The product specification](SPEC.md) governs accepted behavior. [Repository policy](../AGENTS.md) covers authority and contribution boundaries. Start with the [README](../README.md) for setup and [engineering status](WORK-STATE.md) for current verification.

## Where to work

- **Writing, Brainstorm and Library.** [App.tsx](../src/App.tsx) and the workspace components present one Coauthor, independent drafts, reviewed author actions and optional Background. Keep the fixed geometry, light and dark themes, narrow viewport behavior and local draft recovery.
- **Requests and interpretation.** [prompts.ts](../src/prompts.ts) and [provider.ts](../src/provider.ts) build requests for the selected model. [session.ts](../src/session.ts) handles admission and validation. Inspect constructed requests and admitted output in synthetic integration tests. The [model-facing values](design/model-facing-values.md) describe accepted voice, agency and proposal meanings.
- **Saved data and replication.** [session.ts](../src/session.ts), [repository.ts](../src/repository.ts) and [driveSync.ts](../src/driveSync.ts) coordinate local commits, encrypted records and independent stream replication. Preserve source authority, ordered save coalescing, conflict recovery and stale-result fences.
- **Transfer and hosting.** [transfer.ts](../src/transfer.ts) keeps archive and backup handling separate from writing. [Self-hosting](deploy/README.md) uses the static build with optional Drive configured for the contributor's own origin.

Use focused unit tests for deterministic invariants and built-browser journeys for behavior across navigation, offline reload, multi-profile sync and the phone viewport. Fixtures live with the tests. Intercept model and Drive traffic, use disposable data and distinguish simulations from live-service and physical-device evidence. The [roadmap](review/improvements/README.md) records deferred proposals.

## Public information pages

The About hub and legal pages live under `public/info/`. Article sources are in `public/info/articles/`. Vite renders channel-scoped internal URLs, emits a static directory index and HTML alias for each article, and applies optional stable canonical links. The service worker precaches the text and shared CSS, using the same route map for clean URLs and aliases. Showcase images and the guided demos stay outside the install cache. See the [self-hosting guide](deploy/README.md) for the file and route layout.
