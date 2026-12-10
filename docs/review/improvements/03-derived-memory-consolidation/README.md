# 03 — Silent automatic 2.2 consolidation

**Deferred.** Stronger candidate than remote author-history reclamation. Measure before tuning implementation.

## Why
V2 `Derived.batches` retains additions, updates, retirements, scene starts, source versions, predecessor and changed-fact dependencies, passage coverage and idea-fulfillment observations. `automaticNotes()` replays compatible batches. Current 2.2 publication is a whole encrypted snapshot; prior disposable remote file is removed best-effort. That reclaims remote versions but does not bound the internal operation history. Repeated whole snapshots of a linearly growing history can yield quadratic cumulative writes/uploads. Current compatibility comparison partly counts batches, which would be misleading after consolidation. See v2 baseline `src/domain.ts`, `src/session.ts`, `src/driveSync.ts` and S12.

Illustration only: at 2 KiB per added batch, 130 batches make a 260 KiB current body and about 16.63 MiB cumulative body writes (2 KiB × 130 × 131 / 2). Actual sizes, traffic and latency must be measured; encryption/base64 overhead excluded.

## Design
Use deterministic consolidation within 2.2: materialized checkpoint plus bounded later changes, retaining useful active/historical facts, stable IDs and suppression linkage, scene starts/fulfilled observations as needed, passage-part coverage and material source dependencies. Avoid replaying redundant retired updates. A retired value may become relevant after rollback; either retain compact source-linked restoration evidence or invalidate affected checkpoint coverage and rebuild asynchronously from 2.1. Do not pretend discarded history is still covered. Preserve author corrections, accepted ideas and accepted summaries in 2.1. Candidate summaries and current foundation extraction remain independently source-fenced.

Compare semantic compatible coverage/currentness, not raw batch counts. Capture/verify candidate with revision fences before publication; skip/defer if newer 2.2 or source edits supersede it. Never block/fence foreground writing on this maintenance, never interrupt or reflow UI, no new role/AI call. Inspect only via Sync Diagnostics for storage operations; ordinary Diagnostics for actual model extraction. Keep no global checkpoint and no dependency on other stories. Preserve outbox identities, receipts and references. Existing disposable snapshot reclamation remains best-effort; discard incompatible remote interpretation instead of merge ceremonies.

## Evidence to justify execution
Measure active/retired facts, batch counts, record bytes, cumulative write/upload bytes, replay and reopen time, coverage and local outbox behavior for ordinary long stories. Test edit of older source, rollback, correction/suppression, late results, missing derived data, interrupted consolidation and remote compatibility. An intentionally discarded region may need rebuild; show meaningful continuity gap. Prefer current snapshot plus short tail first; only consider independently synced derived packs if traffic measurements justify it. No arbitrary data-loss cap on author material.
