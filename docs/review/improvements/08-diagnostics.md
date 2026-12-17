# 08 · Diagnostics and partial usage statistics

Historical design. For current behavior see the [accepted specification](../../SPEC.md).

Keep all new controls and measurements in Diagnostics. Ordinary writing remains clean.

## Session detail

Build a read-only preview with the same context selection code as the real request where feasible. Distinguish an estimate from the actual captured request. Show categories, approximate sizes, included and omitted material and reasons when known. Avoid a provider call, forced save, background analysis, hydration of unrelated stories or consumption of a one-shot direction. A preview never changes the next request.

[Action Diagnostics](../../SPEC.md#s16) already shows task, elapsed request time, outcome, omission details and any reported token counts and USD charges. The session export already includes time to first visible text when captured. Surface that timing in the action view and assess end-to-end action duration and throughput where meaningful. Preserve redaction, lock cleanup and the separate Sync Diagnostics buffer. No persistent prompts, conversations, responses, detailed events, timestamps per operation, draft chains or secret-bearing endpoints. Do not reconstruct or expose prior Edit attempts as a browsing feature.

## What may survive

Only compact aggregate counters may persist. Useful candidates are operation counts by task and outcome, known input and output tokens, reported costs with currency, elapsed totals and sample counts. Include story-level totals only where compatible with existing ownership and saves. Prefer an explicitly scoped device total to incorrectly merged global totals.

- Accumulate in memory. Fold a pending delta into an otherwise needed compatible save. Never dirty a record, schedule a write, create a sync job or flush on lock solely for statistics. A missing ordinary save can lose the delta. This is acceptable.
- Apply a pending delta once per successful save. A transaction retry must not multiply it. Distinguish a new billed provider attempt from replaying a local completion. Avoid permanent per-request ledgers. Do not merge overlapping snapshots by blind addition.
- Count unknown charges as unavailable, never as free. Show coverage, e.g. “$0.42 reported across 8 of 11 requests.” Never combine incompatible units or currencies. Keep estimates clearly separate. Avoid claims about billing totals.
- Start with observations actually made. No historical reconstruction, backfill, import scan, repair action or invitation to reconstruct statistics. Do not infer usage from saved prose.

No new model presets, routing controls, spending policy or main-window meter.

## Check when selected

Inspect write and sync counts with Diagnostics open and closed. Exercise missing usage, provider failures, streaming cancellation, a transaction retry, session closure before the next save and an older story with no counters. Verify no added writes, request side effects, secret persistence or invented coverage.
