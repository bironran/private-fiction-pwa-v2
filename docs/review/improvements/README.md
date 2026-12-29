# Writing improvements

The [accepted specification](../../SPEC.md) describes the implementation of steps 01–08. The table retains the original design order. Story Parts stays deferred after a synthetic navigation comparison, and dialogue coloring remains a study. The two storage folders retain historical identifiers.

Keep writing and Coauthor conversation central. Prefer a small action on existing content over permanent controls. Preserve independent local saving, author authority, stable mobile geometry, encrypted storage and the existing request schedule. A failed optional interpretation must leave writing usable.

## Design order and status

| Step | Proposal | Status | Why here |
| --- | --- | --- | --- |
| 01 | [Edit across attempts](01-edit-attempts.md) | Implemented | Independent improvement to iterative revision. No new UI or persistent history. |
| 02 | [Library and continuity](02-library-and-continuity.md) | Implemented | Independent conveniences. Deliver small slices alongside scene design. |
| 03 | [Scene boundaries](03-scene-boundaries.md) | Implemented | Establish stable, editable positions, prompt timing and delayed summary inputs. |
| 04 | [Scenes in Memory](04-scenes-in-memory.md) | Implemented | Make collected structure useful beside Facts and open planning in conversation. |
| 05 | [When ideas become active](05-idea-timing.md) | Implemented | Requires trustworthy scene transitions. Separate waiting from duration. |
| 06 | [Director instructions](06-director-instructions.md) | Implemented | Reuse idea timing, acceptance and replacement. |
| 07 | [Scene-aware facts](07-scene-facts.md) | Implemented | Use settled scene ranges and preserve uncertainty in ordinary fact text. |
| 08 | [Diagnostics and statistics](08-diagnostics.md) | Implemented | Measures observed usage inside Diagnostics. |
| 09 | [Story parts](09-story-parts.md) | Deferred | Reassess after using scenes on long stories. Deliver organization only if useful. |
| 10 | [Dialogue coloring study](10-dialogue-coloring.md) | Study complete | Verify attribution before shipping presentation changes. |

**Priority 9, writing interface quality**, applies throughout. See [the interface checklist](02-library-and-continuity.md#writing-interface). It has no separate release. The scene, idea timing and Director slices share source positions and the existing forward admission path.

## Deferred without a scheduled step

- [Derived memory consolidation](03-derived-memory-consolidation/README.md) and [remote author history](07-remote-author-history/README.md) remain separate questions. Revisit after measured growth, transfer overhead or visible sync delays.
- Reusable characters, prepared worlds and writing preferences may eventually save repeated setup. First establish where existing generators and per-story instructions fall short. Prefer explicitly reviewed copies that each story can edit independently. Keep writing preferences author-controlled and avoid automatic cross-story profiling. No new template hierarchy or model preset system is proposed.
- **Author-reviewed recovery of mistakenly closed ideas**. A marker can mistakenly close an opportunity that remains available in the story. A future check could reconsider it independently of the earlier label while retaining the saved closure internally. Require sufficient continuous evidence that the original opportunity remains usable and has not been fulfilled, superseded or otherwise ended. Offer a correction at most once per occurrence, including across quiet continuations, and require explicit author review even with prior automatic activation consent. Preserve author decisions, deferred occurrences, Director boundaries and historical evidence integrity. Genuinely new occurrences follow ordinary timing and consent rules. Prefer existing assessment calls and review UI. Revisit if mistaken closures recur in ordinary writing despite improved timing instructions. [Idea timing and Director instructions](../../SPEC.md#idea-timing-and-director-instructions)

## Scope

[Writing prompt and custom writing instructions](../../SPEC.md#system-prompt-versions-and-custom-writing-instructions) are available. Writers can choose a model-specific recommendation, Standard, Guided or Selective for their stories and generators. Saved stories can carry their own prose instructions for narrative requests. The [Coauthor participation controls](../../SPEC.md#automatic-coauthor-participation) and [independent story forks](../../SPEC.md#s07) follow their existing contracts.

The roadmap keeps one visible model selection and active-page sync. No general timeline editor, separate planning workspace, manual recall workflow, entity retrieval subsystem, reading mode, expanded export suite or new onboarding project is planned here. Scene jumps serve navigation within a story. Revisit broader navigation when a recurring task remains difficult.

Use synthetic stories in checks. Distinguish app behavior that can be tested deterministically from model judgments that need representative examples. No proposal requires a new AI role, extra routine call or hidden spend.
