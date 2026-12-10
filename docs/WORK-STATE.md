# Engineering status

- Writing and Brainstorm share Coauthor and one model setting. The Guide works offline. Setup and Settings share the optional, explicitly triggered AI connection test. Story POV settings use the same examples as the Guide.
- Stories and generators support ordered original Background material and an explicitly reviewed Brief. The browser journey covers exact imported text, passage anchors, a rejected invalid anchor, accepted corrections, story creation and offline reopen. Writing can begin before a Brief or automatic Memory exists.
- Encrypted backups and plain JSON exports carry saved source and compatible Memory into independent copies. Older source-only exports remain importable. The original experimental archive importer retains its preview and review step.
- Simulated Drive journeys cover two-profile sync and conflicts, retries, removal and recovery. Local writing stays available during Drive work. Sync Diagnostics uses session-only metadata. See [the specification](SPEC.md) for storage and authority boundaries.

## Verification

Run `npm ci`, `npm test` and `npm run build`. Build again and run `npm run test:browser` with `VITE_GOOGLE_DRIVE_CLIENT_ID=synthetic-client.invalid` for the intercepted Drive paths. The browser suite also covers offline archive handling, fixed pane geometry and a simulated keyboard viewport. [Test setup](../README.md#verify)

These checks use synthetic content. They leave production provider quality, signed-in Drive behavior and physical-device keyboard and installed-PWA behavior open. [Historical model settings and evidence](V1-QUALITY.md) · [Deferred proposals](review/improvements/README.md)
