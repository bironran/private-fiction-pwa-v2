# 01 · Edit across attempts

Historical design. For current behavior see the [accepted specification](../../SPEC.md).

[Revise → Edit](../../SPEC.md#revise-the-latest-turn) already sends the current reply as its candidate. Extend repeated Edits to carry earlier attempts within the same revision sequence. The writer keeps typing ordinary corrections in the existing composer. No toggle, count, hint, notification, draft browser, extra button or variant selector.

## User experience

The first reply brings a detective into the room. The author asks for the conversation to stay private. The replacement removes the detective but has the characters reconcile. The author then asks to keep the disagreement unresolved. The second Edit sees both the original mistake and the later correction. The writer need not restate the first correction. The model still decides how to write the passage.

## Request construction

Use the existing Edit request and its retained prefix, original contribution, viewpoint and writing agreement. Include all prior attempts in chronological order, the current reply exactly once and the new correction. The ordinary prefix must not duplicate candidate prose.

| Request | Earlier candidate and actual feedback | Current candidate | Current correction |
| --- | --- | --- | --- |
| Edit 1 | None | A | Keep the conversation private. |
| Edit 2 | A with correction 1 | B | Leave the disagreement unresolved. |
| Edit 3 | A with correction 1, B with correction 2 | C | Keep the last line from the first version. |

Treat prior prose as noncanonical alternatives and earlier feedback as revision context. The latest explicit request can reverse an earlier preference. Preserve actual author wording. Blank feedback carries no invented motive or explanation. Never ask another model to classify why an attempt failed. Use structured fields or clear delimiters appropriate to the existing prompt. This example describes meaning, not required prompt text.

The request includes every available earlier attempt. Do not silently sample, summarize, cap the chain at an arbitrary count or discard old feedback. If a request cannot fit after normal context budgeting, use ordinary request-size failure handling, preserve the current reply and allow Retry. Do not reveal a draft-management feature in error text.

## Volatile lifetime

- Bind memory-only state to the unlocked session, story, logical turn and exact compatible replacement lineage. On successful local Edit replacement append the outgoing reply paired with the submitted correction. Extend the chain once per admitted operation. Never append a failed, cancelled, stale or partially streamed candidate. An unchanged failed Edit leaves the existing chain usable.
- Clear before dispatching **Retry** or a new forward **Write, Instruct or Continue** request. Sending N+1 ends N's history even if generation later fails or is cancelled. Local validation without dispatch and ordinary Coauthor discussion do not end it. Clear on confirmed deletion, Remove, rollback, incompatible direct edit, replacement from elsewhere, story disposal, lock or reload. A restored turn does not restore this chain. Never copy it to a fork. A late response cannot repopulate an invalidated chain.
- Retry must receive neither the earlier attempts nor the current candidate. Ordinary narrative, Post, discussion, Memory, Brainstorm and sync see only their normal retained inputs. Existing handling of superseded discussions, author decisions and independent typed drafts remains in force.
- Keep the chain out of durable request snapshots, retry captures, encrypted draft recovery, logs, diagnostic persistence, exports, backups, analytics and storage streams. Build the extra context at send time. Preserve existing recovery of a submitted single operation without serializing the enriched request. After reload, any explicit resubmission is based on the retained version and permitted recovered input alone. Respect existing idempotency when the request changes. Normal historical source records remain governed by their existing retention rules.

## Check when selected

Inspect mock provider requests for A → B → C with contradictory and blank feedback. Verify no duplicate A or B on transient retries. Exercise cancellation before and after forward dispatch, Remove and restore, lock, sync replacement and the same story open elsewhere. Inspect persisted payloads with synthetic markers unique to the volatile chain. Separately verify on representative writing that previous corrections help without overriding a later change of mind. No new UI surface.
