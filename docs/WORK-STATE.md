# Engineering status

- Writing and Brainstorm share Coauthor and one model setting. The Guide works offline. Setup and Settings share the optional, explicitly triggered AI connection test. Story POV settings use the same examples as the Guide.
- Stories and generators retain ordered original Background and a reviewed Brief. The Brief stays usable through Foundation, POV and Opening changes. Appended material remains unanalyzed, and changed or removed parts invalidate affected passage links. Generator setup asks for a complete Foundation and a separately reviewed first scene that follows the author's timing and character knowledge.
- Encrypted backups and plain JSON exports carry saved source and compatible Memory into independent copies. Older source-only exports remain importable. The original experimental archive importer retains its preview and review step.
- Simulated Drive journeys cover two-profile sync and conflicts, retries, removal and recovery. Local writing stays available during Drive work. Sync Diagnostics uses session-only metadata. See [the specification](SPEC.md) for storage and authority boundaries.

## Verification

Run `npm ci`, `npm test` and `npm run build`. Build again and run `npm run test:browser` with `VITE_GOOGLE_DRIVE_CLIENT_ID=synthetic-client.invalid` for the intercepted Drive paths. The browser suite also covers offline archive handling, fixed pane geometry and a simulated keyboard viewport. [Test setup](../README.md#verify)

Background Brief verification exercised full original text and accepted analysis in the intercepted setup, Brainstorm, Narrative and Post requests. It also checked partial readings, request budget omissions, earlier passage links, author corrections, independent story creation and offline reopen. Node 24.19.0 passed the build and 133 tests, with one opt-in benchmark skipped. All 33 Chromium journeys and the focused phone-width WPE WebKit journey passed. The public files alone also built and passed the focused tests.

The Background planner accepts passage ranges within a supplied source, including ranges that abbreviate the second endpoint. `npm test` checks that ranges stay within the current reading packet and that Brief links still require individual anchors. The Chromium regression reached Brief review with an intercepted fenced JSON reply that used abbreviated ranges, without a retry at the planning stage. `npm run build` passed, `npm test` passed 133 tests with one benchmark skipped, and `npm run test:browser` passed all 33 journeys across two runs, including the eight journeys enabled by the synthetic Drive client ID.

Autosaving text waits for one second of inactivity and checkpoints after five seconds of continuous changes. In Chromium, ten Brainstorm keystrokes spaced 300 ms apart went from ten device saves to one after the pause, with no Drive traffic in the fixed build. The same cadence in Foundation produced one local save and one simulated Drive publication. Opening the library immediately after a new draft edit preserved that edit on reopen. The build, 135 unit tests and all 34 Chromium journeys passed, with one opt-in benchmark skipped.

These checks use synthetic content. They leave production provider quality, signed-in Drive behavior and physical-device keyboard and installed-PWA behavior open. [Historical model settings and evidence](V1-QUALITY.md) · [Deferred proposals](review/improvements/README.md)
