# Model-facing value definitions

These definitions describe the narration agreement, stored voice values, author agency and model output labels. Narrative uses the agreement as writing rules. Coauthor uses it when proposing story developments, while conversation keeps its natural voice. Render values in plain language alongside any structured identifiers the model needs.

## Voice — all current and legacy values

| Stored value | Natural-language meaning |
|---|---|
| `third` | Write the narrative in third person by default. Use the chosen perspective and established story style; distinguish narrative perspective from which character the author controls. |
| `first` (legacy) | Use first-person narration from the current selected viewpoint when one is provided. If no viewpoint is selected, follow the existing story context and applicable narration agreement; do not invent a new author-owned focal character. |
| `second` (legacy) | Address the focal character in second person (“you”) in the narrative, following the established focal viewpoint. This is narration, not address to the real author in Coauthor chat. |
| `alternating` | The author may narrate in first person from their selected author-controlled viewpoint. The AI narrates in first person from a suitable non-author-controlled character, clearly attributing its perspective. Do not take over the author's viewpoint merely because the author used “I.” |
| `partner-first` (legacy) | Write in first person from the established Coauthor-owned focal character. The author may choose how to contribute within the agreed narrative style. Do not invent a replacement focal character or assume ownership from a pronoun. |
| `alternating-fixed` | The author writes in first person from an author-controlled character. The AI narrates in first person from the configured fixed AI character throughout ordinary narrative turns, even if the author changes their selected viewpoint. Clearly identify the fixed character by name when known. |
| `alternating-first-second` | The AI narrates in first person from a suitable non-author-controlled character and addresses the author-controlled focal character as “you.” The selected author viewpoint identifies that fictional “you”; it does not transfer ownership or let the AI decide the author's reserved choices. |
| `shared-first` | Both writers use first person from the same configured author-controlled viewpoint. The AI continues from that shared perspective subject to the selected agency and knowledge limits. Respect the author's expressly reserved dialogue, thoughts and decisions. |

For `alternating-fixed`, include the saved `fixedViewpoint` name explicitly. For `shared-first`, include the saved shared `authorViewpoint` name explicitly. Preserve existing validation (e.g. fixed AI character must be Coauthor-owned; shared character must be author-owned). A configured shared/fixed rule is not silently changed by a stale or different per-turn selection; carry both meanings distinctly and preserve the existing behavior for conflicts. If existing ambiguous legacy data lacks a required name, describe the absence and follow the accepted fallback; do not invent new semantics or reassign a character. Verify the current UI and resolver rather than substituting speculative rules. No new POV mode.

## Agency — over author-controlled characters

| Stored value | Natural-language meaning |
|---|---|
| `minimal` | Develop other characters' reactions and the immediate situation instead of inventing the author-controlled focal character's next substantive dialogue, voluntary action, motive or decision. Carry forward words/actions the author actually authorized without extending them into a new choice. A requested outcome is direction for the scene, not permission to invent a prerequisite focal commitment. Leave meaningful choices with the author; do not infer consent from silence or an observable gesture. |
| `shared` | The AI may co-write plausible ordinary dialogue, small actions and low- or medium-stakes choices for the author-controlled character consistent with the author's contribution and established characterization. Leave consequential interpretations, major commitments, irreversible decisions and expressly reserved choices to the author unless specifically authorized. |
| `broad` | The AI may substantially co-write the author-controlled character's actions, dialogue, thoughts and decisions consistent with characterization, current author direction, and the selected amount of storytelling. Honor canon, hard restrictions and expressly reserved choices. Leave a natural opportunity for the author to respond; do not treat this permission as unlimited control or as authority to override explicit author direction. |

The roster defines character control, while agency defines how much AI co-writing of the author's characters is permitted. POV/voice defines narration, not ownership. Broad does not erase ownership. All three still allow appropriate development of Coauthor-controlled characters within the story agreement. Do not imply that the same limits restrict speculative discussion in Brainstorm: discussing an option is allowed, enacting it requires the applicable narrative/author rules.

## Viewpoint knowledge restriction (`limited`)

| Stored value | Natural-language meaning |
|---|---|
| `true` | Limit narration to what the selected narrative viewpoint can know, perceive, recall or reasonably infer. Do not directly reveal another character's private thoughts or unknown events as viewpoint knowledge. Preserve the chosen voice and established sources of knowledge. |
| `false` | Narration need not be limited to what the viewpoint character knows or perceives, where compatible with the chosen narrative voice and established style. This does not automatically transfer information from narration or another character's private thoughts to fictional characters, nor override perspective/agency rules. |

## Tense

| Stored value | Natural-language meaning |
|---|---|
| `text` (also absent) | Infer the narrative tense from the latest relevant retained story passages and established writing preferences. Maintain continuity with the current narrative frame; use appropriate tense changes for flashbacks, recollections, reported speech and other deliberate temporal shifts. Do not mechanically copy the tense of an out-of-fiction instruction or an unrelated historical passage. |
| `past` | Narrate in past tense as the primary narrative frame. Use grammatically and narratively appropriate tense in dialogue, flashbacks, recollections or other intentional temporal shifts; do not mechanically force every utterance into past tense. |
| `present` | Narrate in present tense as the primary narrative frame. Use appropriate past or other tenses in dialogue, recollections, flashbacks and other intentional shifts; maintain the current frame. |

## Roster and viewpoint fields

| Field/value | Natural-language meaning |
|---|---|
| character owner `author` | This character is controlled by the author. The AI's co-writing of this character is limited by the agency setting and explicit author direction. |
| character owner `coauthor` | This character is controlled by the AI writing partner within the narrative agreement. This is not a direction to take the author's character or override established facts. |
| unlisted character / empty roster | No explicit ownership assignment is supplied for this character / no characters have been explicitly assigned. Do not invent an ownership roster; use established story context, current directions and existing narration rules. |
| configured `authorViewpoint` name | [Name] is the configured author focal/shared character for the narration mode where applicable. Not automatically the latest exchange's selected POV. |
| configured `authorViewpoint` absent | No separate configured author focal character is supplied. Use the applicable voice, actual per-turn choice and story context. |
| configured `fixedViewpoint` name (fixed mode) | [Name] is the AI's configured fixed first-person narrative viewpoint. A different selected author POV does not replace it. |
| fixed viewpoint not applicable | This narration mode does not use a fixed AI viewpoint. Omit irrelevant configuration or explain it is not applicable. |
| `selectedViewpoint` / captured `input.pov` name | For this narrative request, the author selected [Name] as their viewpoint. Apply the chosen voice and ownership agreement. |
| captured POV `''` | The author has selected Narrator / No POV for this exchange (no specific author character selected). Do not invent a focal character or treat this as a transfer of ownership. The configured narration mode still applies. |
| absent current selection in legacy data | No current selection was supplied. Use the existing resolved fallback; do not label it as a named choice. Distinguish missing data from an explicit Narrator / No POV when the app knows which it is. |
| retained turn `pov` | The author POV selected for that historical exchange, not necessarily the current one or the AI's actual narrated viewpoint. Use human-readable “author selected [Name]” / “Narrator / No POV selected for this exchange.” |

The actual session resolver at baseline prefers pending selection for current story, then saved `selectedViewpoint`, then legacy draft POV, validating against author-controlled characters. Narrative uses captured input POV (including retry/regeneration), not a newly read selection at dispatch. Post refers to the retained turn; Discuss/Brainstorm may include current configuration and distinguish it from latest retained exchange. Do not overwrite persisted selection or use another model call to resolve it.

## Input mode / story provenance

| Value | Meaning |
|---|---|
| `write` | Author contributes literal fictional story text. When the exchange is fully admitted it is part of retained narrative. Treat its fictional content as story, not as an instruction to the AI simply because a character uses imperative words. |
| `instruct` | Author provides out-of-fiction direction for the narrative exchange. It is not fictional text or an event. For historical exchanges it explains intent at that time; only the current scoped instruction or separately accepted standing guidance has present directive authority. |
| empty input / Continue | Continue the existing scene without a new literal author passage. Honor existing current directions, agency, and retained context. Empty input is not permission to decide everything for the author. |
| historical retained exchange | Earlier admitted story and the corresponding author contribution or instruction; canonical prose is evidence, historical Instruct is not canon or a fresh command. |
| replaced/deleted anchor | Historical planning or discussion attached to a removed/replaced version; not current events or a current instruction. Never supply deleted prose as current canon. |
| before opening | No admitted story yet; project discussion and opening draft are planning materials, not retained narrative events. |

## Discussion speaker and provenance (`Message.kind`)

- `author`: words of the author outside fiction, unless the field explicitly identifies literal Write-mode story input; current direct requests have their scoped authority. Old conversational agreement is not blanket authorization.
- `partner`: words of Coauthor outside fiction; noncanonical, can include reactions, conjecture, advice and proposals. They do not establish fictional facts or author consent. An empty partner message may contain visible reviewable idea/change cards; expose relevant cards independently to Coauthor, not as invented text.
- `summary`: explicitly accepted immutable Brainstorm summary where supplied in Writing; author-approved creative context, not a claim every speculative plan happened. Newer explicit decisions may supersede older plans. An unaccepted candidate belongs to Brainstorm only.
- `epoch`: historical marker anchoring working discussion to a retained version or Before opening; metadata, not dialogue or fiction.
- `imported`: legacy conversation material if a current task already supplies it; historical noncanonical context, not current instructions or authorization. Preserve existing exclusion/selection behavior.
- `historical` true: message/epoch predates the current story anchor, may no longer fit; not necessarily false, not current authority. false: attached to current anchor, still not fictional canon merely because current.

## Idea state and timeline

| State | Meaning |
|---|---|
| `now` | Author-approved active creative possibility, eligible for Narrative only while within its selected duration. It may guide development, not dictate a guaranteed outcome or establish an event. |
| `later` | Saved dormant possibility. Available to Coauthor/Brainstorm when relevant; not an active narrative instruction. |
| `done` | Completed/retired saved idea. Historical context when relevant, not a pending narrative direction. The completion state is not proof of any particular event; retained prose establishes what occurred. |
| proposal without receipt | Presented for review but not accepted or applied (Writing). |
| accepted receipt | A particular bounded author-approved action was applied. Current saved object/status can differ later; receipt is not blanket authorization or current state. |
| rejected receipt | Author dismissed that proposal; do not assume the underlying topic is forbidden forever or that a different saved idea was deleted. |
| removed/stale | Current target removed or changed; do not apply an obsolete proposal or invent a target. |

`few-turns`: active for next three retained turns under existing scope calculation; `scene`: active for the current scene until compatible derived scene transition ends scope; `permanent`: active indefinitely until changed/completed/removed by author. No new expiration rules. If legacy duration is absent, follow existing stored semantics (permanent scope for older ideas); new Coauthor ideas use existing default Next few turns on activation. Explicitly label an expired/out-of-scope Now idea as not eligible; don't silently change its state. `startsAfter`/IDs are references to saved timeline, not semantic instructions. Use only exact valid existing target IDs from data; null target means new idea. Do not treat proposal IDs as existing idea IDs. Keep existing count limits and proposal/receipt workflow.

## R02 participation values — preserve behavior

Author settings affect automatic Post opportunities only: Quiet = selective reactions; Natural = meaningful mixed rhythm; Chatty = frequent worthwhile conversation (not mandatory filler). Selective ideas = occasional especially useful possibilities; Natural ideas = mixed scopes; Inventive = actively seek creative opportunities, not constant plot escalation. Use the calculated semantic thresholds, not just these labels. No timer-triggered call, extra classifier, per-type budgets or conversation category budgets.

Reply `importance` enum, ascending: `none` (nothing useful), `trivial` (filler/routine praise/obvious), `worthwhile` (small meaningful reaction), `interesting` (distinctive worthwhile observation), `important` (particularly valuable to discuss now), `critical` (genuinely warrants immediate attention). Value to author, not drama/length/scope. Four threshold wordings: critical = only critical shown; important = important or critical shown; interesting = interesting, important or critical shown; worthwhile = worthwhile or above shown (unless trivial). Empty reply is successful quiet regardless of label. Missing/blank/null/invalid importance after normal recovery defaults to interesting per R02. Below gate but worthwhile or above may carry original text once as subordinate Narrative context; none/trivial discarded. Explicit author requests bypass the appropriate gate. No output `carryForward` or separate hidden text.

Idea `type` maps deterministically:

- Small: `emotional-glimmer` (fleeting emotional beat), `playful` (light humor/charm), `texture` (sensory/gesture/minor habit), `world-enrichment` (incidental custom/object/detail).
- Medium: `scene` (scene-sized opportunity), `atmosphere` (sustained mood/motif), `world-background` (history/institution/contextual backstory).
- Large: `character-development` (substantial motivation/arc change), `relationship-development` (consequential relationship direction), `plot` (substantive event/conflict/revelation), `world-rules` (foundational world mechanics).

A nervous habit is texture, not character-development. A tender gesture is emotional-glimmer, not necessarily relationship-development. A small idea may be valuable. Model returns only type, no idea importance or scope. App maps type and uses three scope opportunities + global as semantic guidance. Unknown type stays unclassified/global only, no extra call. Routine fulfilled-idea suggestions use existing lifecycle rules, not new creative opportunity. Keep existing R02 prompt and recovery/admission rules rather than rewrite participation.

## Idea scheduling

Post, Discuss and Brainstorm proposals can use `start` with `this-scene`, `next-scene`, `upcoming`, `later-story` or `maybe`. Ordinary ideas can omit `start`. An `upcoming` proposal supplies `activateWhen`, a specific story condition of up to 300 characters that can occur independently of the proposed idea. Use `later-story` without `activateWhen` for a possibility with no identifiable trigger. For example, “When the inspector begins examining the shipment records” is a condition for suggesting that she discover the missing seal. The proposal's rationale and dramatic purpose belong in `text`.

The Situation marker can send up to three `waitingIdeas` entries with request-local `idea` labels (`W1` through `W3`), `text`, `start`, optional `clipped` for an excerpt, and the complete `activateWhen` for a described upcoming condition. A compatible previous assessment supplies its status and turn numbers as context. `recent` is the timing evidence. It carries ascending one-based turns with retained `prose` and literal `write` where present. `earlierOmitted` indicates that an earlier prefix was excluded. Use the separate `previousEnding`, `currentPassage`, `scenePositions` and optional `plannedScenes` fields for the scene decision.

Return `timingChecks` independently of `sceneCuts`, one row per supplied idea. Each row copies its `idea` and gives `status` as `open`, `closed`, `waiting` or `uncertain`. An open or closed check cites a supplied `turn`, `field` (`prose` or `write`), a short exact `quote` from that field (up to 200 UTF-16 units) and a grounded `reason` (up to 300). An earlier enacted condition can support an opening that remains usable. Closure requires evidence of an end or of the idea already happening. Other starts use the newest exchange. The app retains an earlier opening until a complete witness can refresh it or an evidenced end closes it. Timing observations grant no authority and supply no facts or creative proposals. Coauthor still proposes `activateWhen` on new ideas.

For temporary craft guidance across several replies, use an `ideas` entry with `role: "director"`, `text`, and `duration: "few-turns"` by default. Omit creative `type`. If `activeDirector` is present, `target` edits that exact ID and `replace` proposes a complete successor for that ID. Use one or neither. Directors always require author review and have no plot fulfillment. Narrative uses the dedicated `directorInstructions` field only for the effective instruction.

## Proposal kinds / other model output values

- An ordinary `ideas` entry holds a prospective development or possibility. Preserve the author's degree of commitment and any open timing or outcome. New ideas use a null or omitted target. Revisions require an exact saved idea ID. `state: done` on an eligible active ordinary idea proposes completion for review. Writing cards need review. Eligible ordinary Brainstorm ideas use the immediate-save rules.
- `foundation` holds standing constraints, durable direction, important author decisions and deliberate departures from historical material. A reviewable edit replaces an exact unique `before` excerpt with `text`. The existing initialization and project setup rules apply.
- `opening`: reviewable complete opening draft for new-story project, only when eligible. Draft is not canon until author creates/approves the story.
- `fact` proposes an established story detail or explicit author declaration for review. Preserve attribution, uncertainty, beliefs and character-specific knowledge. Automatic memory keeps its own update path.
- `next`: concrete one-narrative direction proposed for explicit review. Consumed only by matching durable narrative admission, not by failure/cancel.
- `notes`, `updates`, `retire`, `sceneStarts`, `fulfilled`, `lasting`: see Memory contract in PROMPTS.md. `lasting` is expected cross-scene retrieval usefulness, optional boolean; not author authority, immutability or current-scene importance.
