# 02 · Library, continuity and writing comfort

Historical design. For current behavior see the [accepted specification](../../SPEC.md).

Ship independent slices. Preserve the existing separation of stories and generators. Library organization must work without opening or resaving a story body.

## Library first

- Add create, rename, move and remove folder actions in Library only. Start with one folder per item, one level and an unfiled view. Use stable folder IDs so renames preserve membership. Removing a folder leaves its contents unfiled. Never cascade to deleting stories or generators.
- Store folders and membership in encrypted stream 1 with catalog edits. Keep favorites and archive flags there too. Apply ordinary catalog conflict rules. Missing folder references degrade to unfiled. A stale rename or move cannot restore a deleted item. Read older catalogs without a bulk rewrite. Check transfer and compatibility implications before selecting a format.
- Favorites can be pinned to the top. Archive hides completed items from the default list. Provide an obvious archived view and restore action. Archiving preserves folder membership, writing and saved preferences.
- Build on the current recent-update order, which can include older activity data. Offer distinct last-written, last-opened, title and creation sorts with a stable fallback. Treat open times as convenience metadata. Show cheap available counts for words, turns and eventually scenes plus last-written date. Count retained prose once, excluding instructions, discussions and superseded versions. Let unknown values stay unavailable until ordinary edits supply them. Avoid hydrating all stories, creating a new sync stream or writing just because sorting changed.

## Resume and recovery

Unlock currently opens Library. Offer optional device-local resume using an opaque, nonauthoritative last-open hint. An explicit Library choice wins. If the target is missing, archived, uncached, incompatible or needs recovery, open Library without guessing or starting a remote fetch. Never redirect an active writer because another device opened something. Restore the appropriate workspace and keep Library reachable.

Unsent text currently lives in the unlocked session. [Submitted retries, partial output and removal recovery](../../SPEC.md#local-drafts-and-interrupted-generation) already have their own device-local path. Durable recovery for unsent text is a distinct proposed policy change. Keep optional recovery encrypted, bounded and device-local. Restore only after unlock, keyed by story, composer and applicable version. Keep Write, Instruction, Coauthor, Brainstorm and typed revision instructions separate. Offer stale typed instructions for review before reuse. Prevent an older recovery write from resurrecting submitted or deliberately discarded text. Handle multi-tab ownership, vault clearing and quota failures without blocking writing. Never sync recovered buffers or submit them automatically.

A typed correction is user input. The hidden chain of earlier Edit attempts and feedback is never recoverable. See [Edit across attempts](01-edit-attempts.md).

## Writing interface

Polish the main window in place. Check type size, line spacing, contrast, composer reach, message actions and quiet states in both themes. Keep narrative text primary. Preserve fixed pane and composer positions, the established new-reply scroll behavior and the reader's position during unrelated background updates. Check phone keyboards, focus restoration, zoom and long names. Add no permanent controls for these improvements.

Alt+1 and Alt+2 already focus the Story and Coauthor composers in Writing. Check draft and cursor preservation with those shortcuts. Respect browser, OS and assistive shortcuts. Keep current Enter behavior and desktop native undo. Explore native mobile undo only where practical without another button. No history palette, submission setting, separate reading mode or story-level folder editor.

## Check when selected

Move an item offline, rename or remove its folder elsewhere, then reconcile. Verify no story disappears and no story body changes solely for filing. Try archived resume, missing hints, interrupted typing, successful submission followed by reload, lock and two independent profiles. Compare phone and desktop geometry with the current UI.
