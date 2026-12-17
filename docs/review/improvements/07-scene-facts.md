# 07 · Scene-aware lifetimes and limited knowledge

Historical design. For current behavior see the [accepted specification](../../SPEC.md).

[Memory already distinguishes established events from beliefs and claims](../../SPEC.md#s06) and prioritizes lasting notes for retrieval. Use resolved [scene ranges](03-scene-boundaries.md) and refine fact wording where knowledge or scope matters. Keep existing authority for Coauthor fact changes.

## Prefer accurate sentences

Preserve speaker, certainty, evidence and limits in normal fact text when they matter. Examples —

| Evidence | Suitable fact |
| --- | --- |
| A witness accuses Tomas without proof. | The witness accused Tomas. Mira has heard the allegation and doubts it. |
| Mira saw the envelope but never opened it. | Mira knows a letter arrived. She has not read its contents. |
| Only Jo was told of a resignation. | Jo was told privately about the resignation. Other characters have not been shown learning it. |
| A later scene proves the rumor false. | Retire or correct the allegation as current truth while preserving a character's mistaken belief if still supported. |

Lack of evidence that someone knows is different from evidence that they do not know. Avoid manufacturing either certainty or ignorance. Do not upgrade a character's suspicion to world truth. Apply the same distinctions during fact updates. Keep automatic interpretation within existing authority. Discussion alone cannot establish fictional events or silently overwrite author corrections.

## Timing

The glass in a hand and a person's current position may be local. A broken wrist can span multiple scenes. A family relationship may persist for the story. Use a boundary as evidence to reconsider transient facts. Never expire every fact on transition. Events within one reply can belong to different ranges. Historical truth and current applicability are distinct.

Retain existing delayed collection, ordinary evidence links, corrections and suppressions. Avoid a new schema for per-character permissions, a knowledge matrix, entity database, separate model pass, manual recall or pinning. Labeled facts guide narration but cannot guarantee secrecy from a model that receives other revealing text.

## Check when selected

Compare matched synthetic examples under the retained configuration. Include a private confession, inference from partial evidence, later disclosure, a false report, a scene change without a time jump, and a persistent injury. Trace source → emitted fact → accepted wording and lifetime → next relevant request → visible effect. Check actual misses and unnecessary retirements. Keep only changes that improve ordinary use without substantially expanding prompt volume.
