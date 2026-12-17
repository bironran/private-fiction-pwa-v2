# 10 · Dialogue coloring feasibility study

Deferred, low priority. The question is whether a reader can follow speakers more easily without distracting errors. Coloring names alone does not satisfy this goal. Study the existing Post opportunity before proposing a production feature.

## Smallest experiment

1. Prepare a synthetic set with ordinary two-person exchanges, three or more speakers, unnamed speakers, aliases, first-person narration, action beats, interrupted speech, quotations inside speech, letters, thoughts and passages whose speaker really is ambiguous. Mark acceptable spans and deliberate abstentions.
2. Establish a baseline from the same unmodified passages. Try supplying stable local span references and obtaining optional speaker associations in the ordinary Post result. Preserve the narrative request, visible prose, quiet settings and idea opportunities. Use no additional routine call. Evaluate effects on Post latency, size, conversation, ideas and boundary detection. Distinguish simulated validation from actual model evidence. A live comparison needs separate authorization and the retained configuration.
3. Validate every reference against its exact retained version. Discard stale, overlapping, malformed, invented, ambiguous or unsupported spans. Exact text matching validates the span, not the speaker. Prefer uncolored prose when uncertain. A missing or invalid field must leave the rest of Post usable.
4. Render styling locally. Keep dialogue punctuation, selection, copy, scrolling, accessibility and source bytes intact. Avoid generated HTML, embedded markup, a new cast database or model-selected colors. Check stable distinguishable colors in light and dark themes. Make any eventual styling optional and readable without color. Treat annotations as disposable.
5. Inspect confusing cases directly. Distinguish wrong speaker, wrong range, missed speech, inconsistent identity and noticeable recoloring while reading. A confident but wrong attribution is worse than abstention. Compare ordinary reading with and without color, including while the visible reply is still streaming.

## Decision

Proceed to a separate feature proposal only if ordinary examples show clear reading value at tolerable cost and low misattribution. If results require extra routine inference, fragile heuristics or substantial machinery, leave prose unchanged. Do not use a name-highlighting fallback or an arbitrary aggregate score to declare success.
