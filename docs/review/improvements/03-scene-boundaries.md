# 03 · Seamless scene boundaries

Historical design. For current behavior see the [accepted specification](../../SPEC.md).

Agree on anchor identity and timing with [Scenes in Memory](04-scenes-in-memory.md), [Ideas](05-idea-timing.md) and [Director instructions](06-director-instructions.md) before choosing storage changes.

## See a transition while writing

After an eligible narrative reply is retained, use the existing asynchronous Post request to propose a meaningful change of dramatic situation. An ordinary paragraph, pause or change of speaker is insufficient. Accept no boundary as an ordinary result. Detection should work when conversational prose or idea suggestions are quiet. Never require a separate call or hold up the next turn. Where Post does not run, manual marking remains available.

Render a thin separator at the actual position, optionally with a short title. Keep actions in a compact Coauthor notice. Example —

> **New scene · Morning at the station**\
> Edit · Remove scene boundary · Let's plan

A valid detection takes effect provisionally without a confirmation step. The notice is an observation, never an author instruction or a fictional event. Do not wait for a summary or invent one in the notice. Do not duplicate a conversational reply merely to show the action. Add **Mark scene** to the Coauthor overflow menu for missed transitions. Use the same location editor for manual creation and correction. Let the author adjust the title or position. Removing a start joins adjacent ranges and leaves prose unchanged.

## A boundary may lie inside a reply

Example of one retained reply —

> He put the untouched cup in the sink. The kitchen went dark.
>
> At dawn, the ferry sounded its horn. Mira opened her eyes.

The first sentence of the second paragraph begins the new scene. The prior scene includes the kitchen paragraph. Retain one logical exchange, one contribution, one reply and the existing edit, retry and rollback behavior.

Represent the cut as a validated position in retained source. Suggested references are an exact turn version, its narrative part and a source position. Give the model request-local paragraph or sentence references, or validate an unambiguous short quote against the exact text. Resolve to a stable source anchor locally. Avoid model-counted offsets, rendered DOM indices and display scene numbers. Handle repeated phrases, Unicode, whitespace and cuts inside paragraphs. Permit manual sentence-level placement. Order valid distinct cuts, reject empty ranges and discard ambiguous or out-of-range proposals without losing the rest of Post.

Use stable identity for idea links even when boundaries are inserted or renumbered. Ranges run from one start up to the next, excluding the next start. Initial prose belongs to the first scene without an empty predecessor. Include retained authored prose where applicable. Never split control instructions into story text.

## Timing and ownership

| Moment | Expected behavior |
| --- | --- |
| N saved | Start ordinary Post. N remains protected from automatic Memory analysis. |
| Valid boundary in N | Show separator and notice. Update scene eligibility for future requests. |
| N+1 sent | Capture only decisions and boundaries available at dispatch. Never rewrite a request in flight. |
| N+1 durably saved | N becomes eligible for ordinary Memory processing. Summarize the completed range once the boundary and source are usable. |
| Detection arrives late | Apply only to a still-compatible source. Reconcile missed coverage on an ordinary eligible pass. Never regenerate N+1 automatically. |

Today [delayed Memory](../../SPEC.md#s06) can mark retained exchange starts. A compatible later marker can end eligibility for a **This scene** idea without marking it Done. The proposed Post path would supply earlier, editable boundaries once selected. Replace competing detection for covered ranges with consumption of the resolved boundaries. Preserve compatible historical markers. If a fallback remains for older or uncovered material, deduplicate by source and honor author suppressions. A missed Post is preferable to two independent authorities. No second mandatory detector. Neither a failed forward request nor a Coauthor message releases protected prose.

Keep generated interpretations replaceable in 2.2. Durable author marks, corrections, suppressions, title edits and accepted decisions belong with story authority in 2.1. Ensure stable links survive rebuilding derived data, for example by retaining a source anchor with an author-owned reference. A rejected break stays suppressed on unchanged evidence. Never let a late result overwrite an author correction. Avoid additional catalog writes for boundary changes.

## Repairs and evidence

Moving, removing or inserting a boundary invalidates affected summaries and derived scope calculations only. Revalidate exact source after revision. Never silently move a manual break to unrelated text. Mark an unresolved author anchor for repair. Preserve author text and decisions, even when their source no longer exists. Fork and rollback retain applicable prefixes and exclude unreachable derived ranges. Keep recovery and synchronization idempotent.

Check middle-of-reply transitions, a transition at the first word, repeated anchors, a single-scene exchange, quiet Post, no Post, delayed Post, revised N, failed N+1, two devices, manual correction before detection, deletion and rebuilding Memory. Confirm no duplicated prose, changed turn count, extra provider call or blocked forward action.
