# 06 · Director instructions as Ideas

Historical design. For current behavior see the [accepted specification](../../SPEC.md).

Reuse [idea timing](05-idea-timing.md), existing Coauthor conversation and the Ideas editor. The feature gives direction about how to tell a scene without asserting that an event happened.

## Examples

| Story possibility | Director instruction |
| --- | --- |
| Mira spots the missing ticket. | Let the reader notice small discrepancies before explaining them. |
| The siblings argue about their father. | Stay with restrained dialogue and leave the disagreement unresolved for this scene. |
| A neighbor interrupts. | Hold the focus on one character's reaction for the next few turns. |

Distinguish a single next-reply request, an ongoing temporary direction and durable custom prose instructions. Keep existing one-turn receipts for one-shot requests. Do not convert every conversational preference into an idea. A Director instruction can expire without any fictional event fulfilling it.

## Create and accept

- Add a Director kind in Ideas with a compact label. The writer can create, edit, schedule, disable or finish it using existing affordances. A deliberate direct save defaults to active immediately unless explicitly scheduled.
- Coauthor can propose a direction from ordinary discussion or a scene planning conversation. Show wording, duration and any proposed replacement in the current review pattern. Acceptance normally activates immediately. A scheduled instruction waits.
- In Brainstorm, distinguish automatic saving of ordinary structured ideas from permission to direct narration. A saved model suggestion stays inactive until accepted. Preserve ordinary idea behavior. Acceptance can be part of a clear existing author action. A vague discussion alone is insufficient.
- Express accepted active instructions distinctly from optional story possibilities in the existing request. Apply within the governing agreement, POV, reserved agency and current explicit request. Avoid duplicating the same instruction across competing fields. Never store it as a fact. Do not silently change settings, system prompt version or permanent custom instructions.

## Replacement

“Slow down and stay with the silence” may conflict with “skip ahead to the result.” Coauthor should propose an update or replacement targeting the exact saved instruction. “Keep the dialogue formal” can remain in force alongside either pacing choice.

Prefer revision of the same idea for an obvious change of wording. For explicit replacement, show the affected direction in review. Retire a conflicting instruction only when its successor takes effect. A delayed successor must not prematurely end the old one. Apply the change together, validate IDs and revisions, and preserve both on uncertain or stale matches pending review. Rejection leaves the original intact. Do not revive a retired instruction automatically when its successor expires.

Possible internal cues include pacing, focus, dialogue, restraint and behavior. No compulsory taxonomy, palette, planning form or parallel scheduling engine. Do not equate a shared category with conflict. Use natural conversation for clarification.

## Check when selected

Exercise direct creation, Writing and Brainstorm suggestions, accepted vs dismissed changes, two compatible directions, scheduled replacement, concurrent edits, an expired target, and an instruction that conflicts with player agency. Inspect prompt placement and persisted lifecycle separately from prose compliance. Confirm that a quiet request for reflection can stay a conversation without generating a card.
