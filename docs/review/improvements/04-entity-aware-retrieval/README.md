# 04 — Entity-aware automatic memory retrieval

**Deferred.** Implement only when ordinary long-story use shows irrelevant selection or missed relevant older information.

## V1 mapping and current v2
In v1 (a previous experimental version, private), L1 = author context; L2-E = evidence ledger; Scene and Lifetime/Reconciler = currentness and coverage; L2-V = separate character-current, perspective, relationship and world-state views; L2/L3 selection = entity/link/semantic enrichment and ranked context. V2 foundation + corrections, source-linked batches, scene transitions and one delayed worker already supply most of the useful function. V2 `memoryForPrompt` selects lasting facts, first 12 active notes, then recent notes within 28,000 characters; recent 8 turns are separately included. This is cheap but not specifically relevant to a returning character or old object. V1 selection code used resolved scene participants, locations, action references and optional ranked semantic candidates.

## Proposed progression
Start with local keyword/character matching on already selected/open story data; use current author input, recent prose, POV, known participants. If needed add optional `subjects` and `topics` to existing extraction response, e.g. `{"text":"Marcus promised Elena he would keep her letter.","lasting":true,"subjects":["Marcus","Elena"],"topics":["letter","promise","trust"]}`. These tags are selection hints, never canon, ownership or authority. Preserve author corrections, relevant current state, durable facts and recency in the budget. Source identity/currentness and suppressions apply first. Diagnostics record what was selected/omitted and why, with safe redacted metadata. Use a small in-memory index per open story if helpful; no new persistent subsystem, network call, graph of mandatory entities or embedding provider needed.

Optional later: local ranking/semantic vectors, only after matching proves inadequate; evaluate incremental embedding cost, privacy, source compatibility and selection quality. Avoid per-request LLM selection or generated L2-V views by default. V1 overlapping observation was useful in principle: an overlooked event may appear in a later, slightly overlapping memory batch; test bounded overlap in existing worker if extraction misses are observed, not a separate Reconciler or repeated retry-until-pass. Coverage is processing evidence, not proof of perfect recall.

## Evidence
Use returned character/relationship, changed location, hidden object, promise, similar names, ordinary quiet scene and stale-source tests. Compare to current behavior and judge the actual next narrative; do not force exhaustive recall or increase context merely to win metrics. No author decision may be overridden by a tag.
