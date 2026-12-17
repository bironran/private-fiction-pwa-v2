# 04 · Scenes beside Facts and conversational planning

Historical design. For current behavior see the [accepted specification](../../SPEC.md).

Requires [editable boundaries](03-scene-boundaries.md). Scenes describe collected story history. Keep them beside Facts in the **Remembered details** area of the existing [Memory surface](../../SPEC.md#s05). Do not add a third Brainstorm tab, new workspace, separate future board or required setup form.

## Revisit the story

Use a compact chronological list or disclosure in Memory. Each entry shows its short title or fallback number, current or completed state, source range, and a concise summary when available. Jump directly to the actual start or end, including the right paragraph inside a turn. Preserve drafts and provide a straightforward way back. Show related ideas when present. Reuse boundary editing for corrections and merging. Use stable IDs internally and presentation numbers only for display.

An unfinished scene has no final summary. A completed scene can be visible before summary processing. A quiet pending label is enough. Failure to summarize should never hide a scene or block jumping. The author can correct a title or summary without changing the underlying narrative. Removing a bad summary and rejecting a scene boundary are separate actions.

## Generate summaries with Memory

At the next normal Memory collection after the transition becomes eligible, include a short closing summary of the completed scene in the existing result. Preserve ordinary batch coverage. If the cut is in N, wait for the successful forward save of N+1. A previously eligible manual boundary can be picked up on the next normal pass. Do not run a new foreground job or force analysis of the protected newest exchange. A story left at N can have a visible boundary indefinitely without a summary.

Use compatible, bounded scene evidence available to Memory. For long scenes use existing coverage, facts and retained material. Avoid pretending to have read omitted passages. Prefer leaving a gap over inventing an outcome. Summarize the situation, what changed, decisions made, unresolved consequences and who learned what when supported. Exclude unused ideas, Coauthor speculation, discarded replies and future plans.

For the kitchen/ferry example, the closing summary can mention the untouched cup. The ferry belongs to the next range even though both paragraphs share a reply. Use partial ranges consistently for evidence, links and scope. Validate ranges locally. Keep valid facts even when a summary field fails. Reuse successful work across retries. Preserve edited summaries independently of derived replacements. When a boundary moves, identify stale author text for review instead of silently replacing it.

## Plan naturally

**Let's plan** on the notice opens or focuses Writing Coauthor with the affected scene identified. Keep existing typed text. Offer a conversational opening without silently sending or spending. A writer can ignore it and continue immediately.

Example — the writer asks to keep the reunion awkward and save the apology for the train home. Coauthor can discuss the tension, propose an active Director instruction and suggest a waiting story idea. Apply ordinary acceptance rules. Planning is noncanonical and need not yield any saved object. A future description is enough for an idea. Do not create a factual scene before it happens.

## Check when selected

Verify source jumps in both themes and phone layout, stale or edited summaries, multi-batch scenes, an invalid summary with valid facts, a merged range, a pending scene at lock, and a planning conversation with an existing draft. Confirm no additional planning dialog, search subsystem or silent idea completion.
