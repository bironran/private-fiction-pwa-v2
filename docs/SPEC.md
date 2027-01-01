# Private Fiction v2 — Accepted product specification

**Baseline:** R03 + final owner amendment (December 7, 2026), with Coauthor participation R02, Prompt Clarity R01, Memory Validation R01, Onboarding Guide R01, Background Brief R02, the optional public showcase, Writing Fixes R01, Situation marker and waiting-idea timing

**Status:** accepted for implementation. This document controls product semantics; `AGENTS.md` and `docs/IMPLEMENTATION.md` control execution scope and authority.

**Authoritative location:** `docs/SPEC.md`

## Contents

- [S00 — Accepted baseline and reading map](#s00)
- [S01 — The product: two workspaces](#s01)
- [S02 — Main writing: the everyday loop](#s02)
- [S03 — Coauthor: conversation with actionable proposals](#s03)
- [S04 — Brainstorm & reusable new-story projects](#s04)
- [S05 — One foundation document; one Memory surface](#s05)
- [S06 — Delayed, batched automatic memory](#s06)
- [S07 — Editing, regeneration & rollback](#s07)
- [S08 — AI architecture & one model selection](#s08)
- [S09 — Controls, keyboard & mobile](#s09)
- [S10 — Storage: five independent responsibilities](#s10)
- [S11 — Small globals & the disposable activity overlay](#s11)
- [S12 — Stable author packs & replaceable memory](#s12)
- [S13 — Selective sync: the ordinary path](#s13)
- [S14 — Concurrency, conflicts & remote deletion](#s14)
- [S15 — Security, lock & credentials](#s15)
- [S16 — Diagnostics belong to the action](#s16)
- [S17 — Acceptance: common-path journeys first](#s17)
- [S18 — Bounded experiments & implementation path](#s18)
- [S19 — Repository, migration & eventual v1 removal](#s19)
- [S20 — Accepted review decisions and final amendment](#s20)
- [S21 — Evidence, references & limits](#s21)
- [Screen atlas](#screen-atlas)

<a id="s00"></a>
## S00 — Accepted baseline and reading map

The owner accepted R03 with a final amendment: remove the additional pending-discussion UI and prohibit state-driven vertical resizing of the screen layout. The accepted spec below incorporates that correction in S02, S09, S12 and the regression journeys in S17. The two workspaces, source/derived boundaries and all other accepted R01–R03 semantics remain in force. Proposals that were reviewed without further correction are implementation defaults, not a request to seek another review. Exact engineering mechanisms remain subject to validation.

Writing is the product. Coauthor is the creative interface. Memory helps, sync replicates and diagnostics observe. Lessons from v1 (a previous experimental version, private) are documented here for independent v2 development.

Start with S01–S09 and the corrected screen atlas, then S10–S16 for storage, sync, privacy and diagnostics, and S17–S19 for validation and repository boundaries. The [implementation guide](IMPLEMENTATION.md) identifies the main code and test paths. Section and screen identifiers remain stable. The screen prototype is a visual reference, not production code and not proof of behavior. If any illustrative mockup conflicts with this specification, follow the specification.

The owner-approved implementation baseline is distinct from authorization to spend money, deploy, or access real author data. See repository policy and implementation scope.

The current specification includes Coauthor participation in S02, S03, S09 and S16, prompt and Memory admission in S06 and S08, and onboarding and Guide behavior in S01–S05, S08–S09 and S15. The [model-facing value definitions](design/model-facing-values.md) document voice, agency and proposal meanings, including retained legacy values.

<a id="s01"></a>
## S01 — The product: two workspaces

Writing is the product. Coauthor is the main interface. Memory helps; it does not become a prerequisite for writing.

### Writing

Desktop: Story on the left, Coauthor on the right. Independent reading areas and composers keep the current passage and creative conversation usable together. The library, Ideas, Memory and settings are hidden from the ordinary workspace, but remain reachable. Existing write-versus-instruction behavior is retained.

### Brainstorm

Desktop: the same Coauthor on the left; Ideas and Memory on the right. Existing-story development and new-story creation use this workspace. Entering it changes the task and layout, not the identity of the partner or accepted story state. Brainstorm has a retained working discussion distinct from the Writing discussion; only explicitly accepted summaries cross as discussion into Writing; structured Brainstorm ideas save immediately and follow ordinary idea visibility rules (S04).

### Three ordinary journeys

| Journey | What the user does |
| --- | --- |
| Continue a story | Open → write/instruct → read the story → react to Coauthor → keep writing. |
| Shape a direction | Discuss → accept an inline idea or foundation delta → continue, or develop it in Brainstorm. |
| Start a story | Open a reusable project → develop foundation and ideas → review an opening → create an independent story. |

### What disappears

No separate OOC product, OOC history or accompanying-OOC mode. No Director panel, standalone ideas brainstorm, visible context levels, role/task model selectors or model-profile recipes. No whole-vault compaction, background closed-story maintenance, synced AI communications or persistent retry histories.

### What remains

Story editing, regeneration, rollback, direct Memory/Ideas editing, reusable starting projects, the three original providers plus NanoGPT, Hypercove and Custom, idle lock, optional Drive sync, export/import and action-linked diagnostics. Successful v1 creative behavior is the baseline; v2 is not an excuse to restart prompt optimization.

> Scope boundary: this is a single-author, multi-device writing app—not a real-time multiplayer editor, campaign simulator, generic agent platform or universal document database. Offline reading and editing remain useful without AI or Drive.

Both light and dark themes are mandatory, with equivalent controls, readable prose, cards, deltas and focus states. Provide a compact Light / Dark / System theme choice; no generalized theme editor. Generous story typography and restrained accents remain. [D01, D03, D06, D10, M05]

### Discover Private Fiction

“Write the story. Talk about the story.” and “Two conversations. One creative partner.” describe the separation between the narrative and the author’s creative conversation with Coauthor. Discussion can shape what the author writes or chooses to keep while staying outside the fiction.

Before vault setup, **Start using Private Fiction** focuses the passphrase and **Try a demo without a key** brings the three existing guided demo choices into view. Discovery explains that writing locally is free and AI replies use the writer’s provider key and may cost money. These entry actions and the cost explanation precede the social and About links. The background demo shows building from notes or reference material.

The public entry screen offers five short films before vault creation, unlock, provider setup or Google authorization. Writing leads, followed by Ideas and situations, Brainstorm, Story Builder and Story Builder with Background. The entry screen leads directly to vault creation or restore, and returning writers can unlock from the usual form or open discovery separately. Onboarding offers the optional Writing introduction before the AI setup step. The Guide places one contextual film in each of Meet your Coauthor, Ideas and situations, Brainstorm, Foundation and memory, and Story Builder. The written Guide and setup work offline, with all their existing controls available even when playback fails. Closing a film restores focus and reading position. Watching has no effect on configuration, story state, inference or sync.

About is the public reading hub for seven short articles on private AI roleplay, story memory, character agency, Story Builder, cost, model choice and privacy. Visitors can read the examples or open a prepared demo before creating a vault. Discover, provider setup and matching Guide chapters link to the articles without interrupting writing. The Guide and the article text remain available offline after the app shell is installed. The Privacy Policy remains the authoritative description of data handling.

<a id="s02"></a>
## S02 — Main writing: the everyday loop

The foreground path should feel like writing with a partner, not waiting for a maintenance pipeline.

| Stage | Visible behavior |
| --- | --- |
| Compose | Write story text or an instruction, or Continue with empty story input. If the Writing Coauthor draft is nonempty, the Story submit label explicitly changes to Discuss and write/instruct/continue; it submits the discussion first without a standalone reply (below). |
| Narrative | Stream the response into its eventual position. Do not remove the streamed text and redisplay it after saving. |
| Save | Show local save independently from remote sync. The reply becomes retained story only once; retries cannot append duplicates. |
| Coauthor | A worthwhile reaction may appear in the right pane. Concrete proposals can appear on their own. A failed or late reaction leaves the saved story reply intact. |
| Continue | The user can discuss, accept an action, revise the latest reply or write the next turn. Memory catches up independently. |

### Accepted call shape [R01]

Ordinary writing saves the Narrative reply, then starts the Coauthor reaction and, when eligible, the Situation marker independently. No mandatory decision-only Pre call, artificial pause or forced discussion checkpoint. The user can discuss before writing whenever useful. Preserve successful v1 prompt behavior first; any later combined narrative-and-Coauthor call is a separate experiment.

A Coauthor reaction may arrive after the user has begun the next draft. It scrolls the Coauthor transcript to the latest reply while preserving Story’s reading position, input focus, the selected phone tab and the draft. A small unread marker is sufficient. If source changes make the response obsolete, it is not admitted as current commentary.

### Automatic Coauthor participation

After each eligible durable narrative, the existing Post requests one natural reply and optional proposals. Writing proceeds without waiting for Post. There is no idle request. The app captures one semantic visibility threshold from the conversation preference, retained forward exchanges and bounded time since the latest retained visible Writing reply, including a direct reply. The ladder is `critical`, `important`, `interesting`, `worthwhile`. Idea-only, quiet, unshown and failed responses leave the conversation anchor unchanged. Post receives the retained exchange suffix from the exact surviving anchor. Within its context budget it keeps relevant earlier and recent exchanges, marks historical Write and Instruct input, and reports omitted intervals.

The response keeps `reply`, optional `ideas` and `changes`, and a top-level `importance` of `none`, `trivial`, `worthwhile`, `interesting`, `important` or `critical`. After ordinary response recovery, missing, blank, null or unusable importance resolves to `interesting`, with invalid labels identified in Diagnostics. Casing and surrounding whitespace normalize locally. Empty replies succeed quietly. An at-or-above-threshold reply is shown as returned. A meaningful below-threshold reply is available once as unshown narrative context. `none` and `trivial` are discarded. Proposals stay independently reviewable, even when conversation is quiet. Quiet or unshown-only success does not create a source revision or an automatic retry. A quiet reaction has its own version-bound completion receipt in derived Memory.

Writing Discuss and Brainstorm remain ungated. In combined send, the linked saved author message can explicitly request an answer, feedback or ideas from the same ordinary Post. An answer or idea request bypasses the reply visibility threshold. An explicit idea request also bypasses the automatic idea opportunity guidance. Recognize common conversational wording, including requests phrased as statements. Ordinary direction, quoted dialogue and ambiguous wording use the automatic gate. This uses local recognition and the captured gate, with no additional completion.

An unshown observation uses the original reply and lives only in unlocked session memory, bound to its exact originating turn and current authority. The next forward narrative may capture it without waiting. Failure and cancellation preserve valid capture for retry. Durable admission consumes it. A reply arriving after capture cannot attach. Replacing the source, regenerating, changing relevant authority, switching or forking stories, and locking or reloading expire it. Its optional inspiration is subordinate to author direction, accepted guidance, canon and agency. It establishes no fact or character knowledge and authorizes no change. Only Narrative receives this context. It stays out of drafts, source, derived memory, sync, backups, and all other requests.

### Combined discussion and narrative submission (R03)

The two composers retain separate drafts. When the Writing Coauthor draft contains non-whitespace text, the Story submit action becomes **Discuss and write**, **Discuss and instruct**, or **Discuss and continue** according to the Story input/mode. With no Coauthor draft it reads Write, Instruct or Continue. On phones this combined label remains visible even when the Coauthor pane is not shown. It is the only extra indication of an unsent Writing Coauthor draft: no “Pending discussion” banner, added hint, extra row, edit shortcut, or other conditional chrome. Use the existing Coauthor pane/tab to edit the draft. Reserve the same submit-control height for all labels. Never include an unsent Brainstorm draft.

On combined submission, capture both drafts and the selected POV. First admit and durably save the Writing Coauthor user message in 2.1 without dispatching a standalone discussion completion. Then prepare the ordinary narrative request with that message as current user direction/discussion (not automatically canon), followed by the normal Coauthor Post after narrative admission. Flush relevant pending saves in queue order. Do not send the narrative before the discussion save succeeds; no additional Pre or standalone Coauthor reply is required. The visible conversation shows the user message, then the ordinary Post linked to the resulting turn.

Standalone **Discuss** in Writing sends only its own discussion draft and requests a normal Coauthor reply. It does not submit, clear or modify the Story draft, selected POV or mode. This rule applies on desktop and phone, including keyboard shortcuts. Ctrl/Cmd+Enter in the forward Story composer invokes the currently labelled action. In Revise it invokes Edit, and in Writing Coauthor it invokes Discuss only.

If the discussion save fails, retain both drafts and do not dispatch the narrative. If it succeeds but the narrative fails or is cancelled, retain the saved discussion, clear only its captured draft, and keep the story input retryable; retry links to the already saved message rather than duplicating it. A later draft edit must never be cleared by completion of an older capture. Retrying the narrative uses the captured direction and source-currentness rules; it does not create another discussion message. [D13, M06]

### Revise the latest turn

**Write**, **Instruction** and **Revise** share the Story composer. Write, Instruct and Continue are the three forward submit labels. In Revise, the Story composer holds a separate optional instruction for the latest reply and displays that turn’s original viewpoint. **Edit** revises the reply using its full retained text as a candidate. **Retry** writes a fresh alternative from the same prefix and original contribution. Both use the same Narrative task and leave the unsent Coauthor draft available. **direct edit** opens Edit turn and **Remove** previews removal of the latest turn and its related Writing discussion (S07). The Guide covers these controls under Writing your story and explains how they interact with Coauthor drafts.

An **Edit** uses the current reply as the reference for a request such as “keep the first sentence exactly” unless the author identifies another passage. Preserve the specified wording verbatim and keep unrelated text intact. Repeated edits use earlier rejected alternatives with their corrections in order. Remove explicitly rejected outcomes and their implications unless the latest direction restores them. The latest correction takes precedence.

### One-turn direction without OOC

A direct request such as “For the next reply only, slow down and stay with her reaction” belongs in Coauthor. An anchored “for the next reply” or “for the next turn” can include “only” before the separator. The discussion keeps the full wording. A visible scoped receipt shows “Next reply.” It is consumed only by a successful matching narrative save—not by a failed attempt or a request that was cancelled before publication. Longer-lived guidance belongs in Memory or an active idea.

### Situation boundaries

A situation is a retained interval in which the same local writing guidance still applies. An uninterrupted action can continue across a change of place or speaker. A quiet trip, transition into privacy or an enacted time jump can start a new situation. Plans and recollections alone do not establish a change.

The app starts one small independent Situation marker alongside Coauthor after a newly generated reply or replacement is saved, when native positions or budgeted waiting ideas are available and the provider is authorized. It uses the selected Coauthor connection and its usual parameters. The nonstreaming request allows 1,024 output tokens and contains the preceding retained reply’s final 1,500 UTF-16 units, the complete retained current contribution and reply, and at most 14 ordered native positions with short adjacent excerpts. Instruction text is excluded. A bounded optional planned-situation extension is omitted first when context is limited. If the base evidence cannot fit, the attempt is recorded as unresolved. The same request can check waiting ideas, including on an exchange without available positions. Only attempted scene assessments with native positions can enter delayed Memory fallback. Coauthor Post stays focused on creative reaction and reviewable proposals, including explicit fact changes and Director instructions. Retrying Post leaves the marker independent.

The marker asks for at most one change across the complete retained turn, including Write input and reply. It chooses the most significant new situation and its earliest supplied onset. Consecutive turns can each contain a substantial change. Manual changes and later author edits are unrestricted. An explicit empty list records continuation. One valid available position starts a new situation, including when other entries were malformed. Two or more distinct valid positions make one review group with no active breaks. Marker and delayed Memory share the same admission rule and one assessment per retained turn. Positions that are already suppressed or manually decided do not produce repeat suggestions. Failed, missing, truncated and wholly unusable results may receive ordinary delayed Memory coverage. Historical passages without a saved unresolved attempt are not reassessed. Closing the source, loss of connection authority, and replacement of the exact version or predecessor fence late results. A later append alone still allows admission.

A timely cut appears in Coauthor as **Situation changed**. A late cut appears at discovery as **Earlier situation change detected**, with the original turn. **View in story** jumps to the exact position and **Back to Coauthor** restores focus and scroll. Dividers use an optional title. **Adjust** opens the author editor and **Undo** suppresses the automatic cut.

**Review situation changes** presents ordered radio choices with passage previews and no initial selection. **View** temporarily highlights the proposed position. **Adjust** edits the selected title or position. **Confirm change** saves that one boundary and suppresses every other proposal in the group in the same source save. **Dismiss all** suppresses the entire group. Either decision has one guarded Undo. The same review is reachable from Situations in Memory. Pending positions create no reading ranges, closing summaries, plan links, or guidance expiry or activation. An earlier pending review can still defer scheduled guidance until its successor is known. Invalidated selections or failed saves keep author control. These actions preserve the prose and drafts.

**Mark a change here** places a manual start. **Edit situation** names it or moves it between adjacent changes. Turn starts are the ordinary choice. Advanced controls offer paragraph, sentence and exact character placement. **Remove change** joins the ranges and suppresses the removed evidence. History exposes stale positions and summaries for review.

### Idea timing and Director instructions

**+ Add** opens either **Add idea** or **Add director instructions**. Manual editors and proposal reviews share **Activate** and **Active for**. Starts include Now, Later in this situation, When the situation changes, Upcoming situation, Later in the story and Someday / Maybe. Under **Upcoming situation…**, choose a saved planned situation, create a plan in the same save, or choose **Describe when** and answer **When should Coauthor suggest this?** Existing unscheduled Later items remain manual. Mark as done and Reactivate are separate actions.

The editor defaults to review. A new ordinary proposal shows **Use now** and **Save for later**. Timed proposals show the start and duration before acceptance. **Save for this situation**, **Save for when this happens**, **Save for later** and **Save for someday** save dormant guidance. **Schedule for the next change** explicitly authorizes the first successor of the proposal’s retained scene. An author-selected live plan can explicitly authorize activation at its confirmed linked scene. Missing positions, elapsed targets, ambiguous timing and existing active or scheduled targets use **Review timing**. Director instructions always use explicit review. Changing the target clears prior consent. Inactive guidance stays outside ordinary narration.

The Situation marker rotates through up to three eligible waiting ideas after a generated reply or replacement is saved. A full context can reduce the batch. A brief opening can pass before an idea comes up in rotation. The marker judges the scene boundary and idea timing independently. Timing evidence is a contiguous suffix of whole retained exchanges. It includes literal Write and retained reply prose. Plans, instructions, discussion, predictions and recollections do not establish that an event happened. Meeting an observable `activateWhen` condition opens an opportunity. The marker checks whether the proposed development could still happen naturally in the next reply. An arrival can stay relevant while the character sits, talks or thinks. Closing an opportunity requires evidence that it ended or that the development already happened. A deadline passing, a reversal or a departure can end it. Other semantic starts use the newest exchange and require review.

Open and closed checks cite exact words from the supplied turn and field. The quote establishes what the passage says. The model interprets whether it satisfies the condition. When renewing an existing described opening, keep its original witness and require the full retained span through the newest exchange before refreshing it. If part of that span is missing, the earlier compatible offer keeps aging for review. A witnessed end can still close it, and fresh evidence can open it again. Historical edits use the existing retained-version invalidation of the affected idea's evidence.

An open opportunity gives one card in Writing Coauthor and the same actions in Ideas, even when Coauthor has no visible reply. It survives missing checks and reopening while the evidence and idea revision remain compatible. It shows the assessment age and links to the supporting passage. A confirmed boundary can require a fresh check. An explicit closure removes the offer. **Use now** applies to future writing. **Keep waiting** skips this occurrence and clears freeform automatic permission. A witnessed end and a later opening can bring the idea back for review. **Ask again** rearms it manually. **Dismiss** moves it to Someday / Maybe and offers a revision-guarded Undo. Timing observations never mark a story idea Done.

Described conditions default to **Ask me first**. Authors can opt in for a specific condition and idea revision. A complete, fresh check through the latest retained exchange can then make it eligible for the next forward request. The actual idea sample and single Director slot still apply. The card shows when an idea has been included in a request. A late check cannot change an already captured request. An answer for an older head can still supply a scene observation, with timing fenced to the head it checked. Changes to wording, duration or timing require fresh consent. Editing and retrying a retained reply do not start a new schedule. The author's decisions save with the story. Encrypted derived Memory keeps compatible observations and the rotation cursor through reload, sync and rebuild. Copies and imports preserve the condition and reset described automatic starts to Ask me first. Portable exports omit observations and the cursor.

A late boundary affects future requests. Existing consent applies only to the intended successor if it is still current. A schedule made from text already inside an undiscovered scene follows its retained witness and waits for a real successor. An undecided group between the scheduling witness and the confirmed successor defers an affected start. An elapsed first successor asks for review. Confirming a historical group does not reroute an already captured request or reactivate a consumed idea. The app commits activation on the first retained forward use. An earlier request or passage keeps the guidance it actually received.

Active for offers **3 turns**, **Until the situation changes**, and **Until I deactivate it**. Duration starts with the first retained forward reply that includes the item. Failed or cancelled replies consume nothing. A revision retains the same logical turn. An ended item remains available for review or reactivation.

A **Director instruction** guides how to tell the passage. New directions default to three turns. Lasting guidance belongs in Foundation and one-reply guidance in Next reply. A request for a concrete temporary technique can yield a Director proposal without using that name. A specific unsolicited suggestion follows the ordinary opportunities. Exploratory craft questions can remain conversation. Coauthor proposes Directors with `role: "director"` in `ideas` for explicit review in both workspaces. Brainstorm still saves eligible ordinary ideas, including siblings of a Director proposal. Narrative receives at most one effective direction in a dedicated field, independently of the ordinary idea sample. Current author direction and Next reply take precedence. Director instructions stay outside plot fulfillment and derived facts. Only the applicable active direction and ID are supplied for Coauthor proposals.

A successor replaces the entire earlier instruction. Consent binds to the active identity and revision or to an empty slot. A waiting successor leaves the predecessor effective. An eligible forward request can project the successor, and admission retires the predecessor and starts the successor in the same save. Failed, excluded or stale replies preserve the predecessor. Competing candidates require a choice in Ideas. Undo checks both revisions and the current slot. Expiry leaves retired instructions retired.

### Pacing and continuity

Keep the story visible while memory and sync work. A short status belongs near the relevant action or in diagnostics, not in a permanent maintenance dashboard. A missing derived stream permits writing with the original foundation and available story text; reduced long-range context is disclosed rather than disguised as complete memory.

Desktop panes may be resized horizontally and scroll independently; their vertical layout stays fixed at a given viewport (S09). Narrow layouts use Story / Coauthor tabs. Composer actions remain reachable with the phone keyboard open; hide the app header, pane tabs and pane heading while the keyboard is open, leaving the active reading pane and bottom composer. Pane drafts survive switching workspaces. [D01, M01, M04]

<a id="s03"></a>
## S03 — Coauthor: conversation with actionable proposals

Coauthor is an active creative partner in Writing and Brainstorm. It brings its own curiosity and taste, follows overlooked details and consequences, and offers concrete possibilities. A gesture, habit, joke, custom or quiet scene can merit preserving alongside larger developments. Conversation follows what the author brings. Appreciation and analysis belong when they help the collaboration. Brief replies and quiet Post outcomes are valid.

In v2.3, ordinary Story Builder and Brainstorm conversations can offer one useful possibility without waiting for the author to name a technique. Answer the immediate request first. Work from a new premise and adopted material in a generator, or check the retained story and current knowledge in an existing story. Keep passing thoughts conversational. Respect refusals, viewpoint, agency and settled answers. Explicit retention and review rules still apply.

In v2.3 standalone Writing **Discuss**, keep the same initiative close to the latest exchange. Effective conversation techniques can suggest how a familiar person notices change, what nearby activity lets someone hear or do, or how a voice sounds and varies with its listener. Use these angles selectively when they bear on the question and respect current conditions and viewpoint. A line or small move can be enough. Stay outside the fiction and preserve open decisions. The existing Writing transcript rules apply. Combined submissions and automatic reactions are unchanged.

In an empty v2.3 planning composer, **What stands out?** sends a visible author question through ordinary Brainstorm on explicit activation. It uses the existing composer row and the usual cancellation, retry and proposal paths. Keep drafts and active candidate discussions intact. Opening the workspace or changing style starts no craft request. The generator’s fresh pair remains separately available without prior discussion.

A pending candidate discussion uses the exact current Brief or selected adaptation excerpts. Acceptance, rejection, replacement, changed source or adaptation intent, and leaving the item invalidate obsolete attachments. Ordinary planning and the starter are available as soon as there is no valid pending attachment and the composer is empty. The starter always sends an ordinary question.

Use structured ideas for concrete, worthwhile possibilities arising from discussion or the unfolding story, including unsolicited ideas for later scenes. Post, Discuss and Brainstorm idea proposals use sibling `start`, `duration` and `activateWhen` fields when applicable. Use `upcoming` with a specific, observable condition that can occur independently and become recognizable before the idea is introduced. Keep the idea's purpose, motivation and dramatic effect in its text. Use `later-story` without `activateWhen` when no condition is identifiable. The app stores the condition in the existing timing description field. A missing, blank, non-text or over-length condition falls back to dormant `later-story` timing. The app can recover a single exact leading scheduling tag. Structured timing wins over a conflicting tag and asks the writer to review. Unsupported or conflicting timing remains reviewable.

An idea can accompany a reply or stand on its own. Direct Discuss and Brainstorm respond to the author with conversational text or a valid idea that answers the request. A wholly blank direct answer still uses ordinary response recovery. The dedicated Foundation and Opening setup request retains its own reply and proposal contract. Writing ideas are reviewable, and Brainstorm uses the immediate-save rules in S04. New ideas default to Later and remain speculative. Revisit existing ideas in light of their current disposition.

When the entire Brainstorm answer consists of two complete change objects separated by a comma, with or without array brackets, the app can show both review cards without another model call. Both changes must be valid for that request, including any targets. Retry keeps the previous cards if the new pair cannot be admitted together. Setup still requires one fresh document of each requested kind. Ordinary edits to an existing Foundation still need an exact target. Each change requires separate approval.

Discuss, Brainstorm and Post with linked author discussion resolve short replies, pronouns and references against the latest relevant exchange before drawing on older story material. Brainstorm starts with its working discussion. Ask a concise question when plausible interpretations would produce different story decisions. If “remember that one” could refer to either of two proposals, name both alternatives in the question and withhold actions for that choice until the author answers. A linked Post marks a necessary retention question critical. A clear request follows its usual path immediately. The app confirms new saves.

An explicit request to retain something calls for a structured idea or change through the existing review and admission path. This applies to material from either participant, independently of creative novelty or automatic idea opportunities. Preserve the author's degree of commitment, scope, timing and uncertainty. Acknowledge an equivalent saved entry without creating another one. Ask when the intended content or destination is materially ambiguous. A conversational acknowledgment alone confers no durable retention or authority. Saving an idea leaves activation to the author.

| Destination | What belongs there |
| --- | --- |
| Ideas | Prospective developments and possibilities worth revisiting. Keep the author's commitment and leave open what they left open. |
| Facts | Established story details and explicit declarations about the fictional world. Preserve attribution, beliefs and each character's knowledge. |
| Foundation | Standing story constraints, durable creative direction, important author decisions and deliberate departures from historical material. |
| Next reply | Guidance explicitly limited to the immediate narrative continuation. |
| Background and Brief | Corrections or supplements to historical and reference material through existing Discuss and Brainstorm review when Background exists. |

New Coauthor ideas default to **Next few turns** in Writing and Brainstorm. Once activated, they can guide the next three retained turns. Revising a saved idea preserves its author-selected timeline. The author can change the timeline when reviewing a proposal or editing the saved idea.

| Action | Meaning and destination |
| --- | --- |
| Use now | Save the idea in 2.1 and make it eligible for the next writing request. This is direction, not canon or a guaranteed immediate outcome. |
| Save for later | Save in 2.1 without supplying it as an active narrative instruction. It remains available for later discussion. |
| Accept memory change | Apply the displayed delta immediately to author-owned 2.1. No Scribe or Reconciler call is needed to make it effective. |
| Edit / reject | Edit before acceptance, or reject without changing author state. Rejection must not be interpreted as assent. |

In ordinary Brainstorm, a specific invention request belongs in the answer itself. Supply the requested names, attributes, entries, or notes as provisional material. For a known-only question, keep unknown information open. A clear author choice can return a group of **Remembered details** with sources. Review rows independently, edit wording before selection, and explicitly save the selected details. Empty selection has no effect. Existing facts stay visible for comparison. A stale group keeps its draft edits for inspection, leaves the review count, and cannot be saved. A fresh cited group can offer the same wording. Dismissal applies to the same cited evidence. A later explicit adoption can be reviewed, and a correction that has since been replaced stays superseded.

### One object, multiple views

After acceptance, an action block collapses to the current object and status. Opening it edits that same idea or memory change. Brainstorm and historical chat cards reflect its current state. A version label can show when the object no longer matches the original proposal. Repeated clicks are idempotent.

### Natural language and consent [R02]

A direct instruction, or explicit assent to one uniquely identified proposal, may execute the corresponding bounded author action and show an undoable receipt. “Save the linked idea for later” and “Use the linked idea now” can act immediately when there is exactly one eligible target and the existing validity checks pass. “Save that for later” and “Use that now” can act immediately only when the last entry in the discussion is a Coauthor response containing a single eligible idea card, with no conversational text or other proposals.

All other implicit idea commands follow the ordinary Coauthor workflow for Discuss or combined submission. Proposals retain their current disposition while Coauthor resolves the reference under the clarification rule above. Other bounded actions with ambiguous assent or several possible targets require review. Ordinary conversational agreement gives no permission to rewrite the foundation.

A change card displays the old and proposed wording plus its destination. The application compares the proposal’s base revision before acceptance. If that material has changed, show an updated comparison; do not overwrite the newer edit. Unrelated changes should not invalidate the whole conversation.

### Ideas and lifetime

The proposed visible states are Now, Later and Done. Dismissal removes a proposal; deleting a saved idea is an author action. Automatic maintenance may suggest that an idea is fulfilled, but it does not silently delete an accepted direction. A user can revise, move or complete it from a collapsed chat card.

> Authority rule: model output proposes interpretation and changes (valid structured Brainstorm ideas are the S04 immediate-save exception). Local application code owns IDs, revision checks, allowed destinations, deduplication and commit. Speculative possibilities do not become established story facts.

Later ideas are not secretly fed to narration. Coauthor may discuss them when relevant or selected. Brainstorm structured ideas are saved immediately under S04; Writing proposals still require acceptance. R03 does not introduce a hidden “secret ideas” channel or promise confidentiality for material supplied to a visible-response model. [D02, M02]

Writing Coauthor requests include a bounded chronological history of recently presented creative ideas, including cards presented without a conversation reply. Retained proposals and author receipts identify unreviewed, dismissed, accepted, stale and removed offers. For an accepted idea, the current saved ID, wording, state and timeline take precedence over the old offer. A proposal ID identifies a review card. Revisions and fulfillment suggestions target exact saved idea IDs. Coauthor may discuss a linked or relevant dormant idea without activating it. Now is eligible only within its saved timeline. Narrative receives eligible Now ideas through the ordinary author-acceptance path. Review history and dormant ideas carry no narrative authority.

### Automatic idea opportunities

Coauthor names one creative type on each new ordinary idea or substantial ordinary revision. Directors have no creative type. The app derives scope using this fixed mapping.

| Scope | Idea types |
| --- | --- |
| Small | `emotional-glimmer`, `playful`, `texture`, `world-enrichment` |
| Medium | `scene`, `atmosphere`, `world-background` |
| Large | `character-development`, `relationship-development`, `plot`, `world-rules` |

Post receives three independent scope opportunities plus one overall opportunity. The app derives them from the idea preference, retained Writing proposals, bounded elapsed time and weak recent signals from deduplicated acceptance, dismissal and linked discussion. Small stays available when recent proposals concentrate on larger ideas. Only presented ideas spend exposure. Legacy or invalid types stay unclassified and affect only overall exposure. Each scope's opportunity guides the model independently of the reply threshold. A worthwhile opportunity welcomes useful ideas at that scale. The app applies ordinary structure, target, count and review rules to valid proposals. Ideas carry no importance or model-assigned scope. Requested ideas, Brainstorm and routine lifecycle suggestions use their ordinary paths. The only new idea metadata in source is the optional type on visible proposals and linked saved ideas.

<a id="s04"></a>
## S04 — Brainstorm & reusable new-story projects

One partner and one set of objects, whether a story already exists or is still being invented.

### Develop an existing story: persistent discussion in epochs

On first discussion, open Brainstorm at “now”: latest retained story and relevant Writing Coauthor discussion, with author decisions and compatible derived memory. Retain one chronological discussion per story or reusable project in 2.1; no thread manager. Missing derived memory never blocks discussion.

#### Epochs tied to narrative turns

- Starting discussion records an immutable reference to the current retained turn and a short preview (e.g. “— Turn 12: The radio had been silent… —”). Render the marker in the transcript immediately before discussion at that anchor; it is clickable and navigates to that exact retained turn in Writing. Preserve the Brainstorm draft. A new project without a narrative uses a nonclickable “Before opening” marker.
- On resuming Brainstorm after the story has changed, append a new epoch marker before any subsequent discussion. Do not create duplicate markers for unchanged anchors or ordinary view switches. If already open while story advances, ensure the next submission has the new anchor. Distinguish stable turn/version identity from display ordinal: regeneration or same-number replacement must not retarget old markers.
- A removed or superseded source displays “— Deleted turn 12: The radio had been silent… —”, nonclickable. The original preview and discussion remain. On rollback, the next discussion anchors to the current surviving turn. If a previous version is retained and still navigable, identify it as historical rather than silently linking to the new version.
- Supply Brainstorm with the actual latest narrative, relevant Writing discussion and epoch-tagged prior discussion. Explicitly identify older/deleted epochs as historical planning, not current events or instructions. The model must re-evaluate ideas against the current story rather than assuming old plans happened. No change to story text or accepted facts merely from resuming.

**Sketch…** in ordinary Brainstorm offers a character, a relationship, supporting characters, a place or routine, sensory details, a world rule or limitation, and a forthcoming situation in every supported prompt version. These insert editable, story-aware questions in the existing draft and leave story and epoch state untouched until submission. **Sketch options** can focus or tailor the starter, and **Undo** restores an untouched draft. Special discussions retain their own attachments. **What stands out?** and **Summarize** keep their ordinary availability.

**Sketch several…** is available alongside **Sensory details** in ordinary Brainstorm and Story Builder. The writer lists people, animals or places as independent sketch rows. Repeated subjects, titles and focuses are valid. Each Detailed sketch gets its own request. Brief sketches are grouped in order across categories, up to five per request, balanced across the fewest groups that fit. An optional row focus follows only its own sketch. The shared focus applies to every question. Review shows the request count and exact author questions. A draft in the discussion composer stays separate.

An explicit run sends the reviewed questions serially from one starting context. Each question authorizes one provider attempt and planning text only. Batch replies may retain sensory topic evidence in Story Builder. Successful replies retain the previewed question and readable answer as ordinary linked discussion under the current epoch. Stop after this leaves the active request and prior replies available and stops further dispatch. A missing or ambiguous numbered entry stays outstanding. The writer can review a retry for only the outstanding sketches or request another sketch for a subject without clearing earlier results. The temporary list and review last while the source stays open and unlocked. Reopening the app never resumes a run.

The writer can edit and save individual results from a shared reply. Results start unselected and each saved passage has its own source receipt and revision-bound Undo. A sketch save compares the wording with Background and earlier selected passages and offers an explicit way to keep a separate copy when wording matches. The individual **Save to Background** editor offers the same choice.

Review checks the retained author message and reply revisions. A replaced or removed exchange leaves its unsaved wording available to copy and removes its results from the eligible selection. Other selections stay usable. Review a replacement from the current discussion before saving it. Saving the selected passages is atomic and checks the same revisions again. Undoing a save from the review or the discussion receipt returns a still-current result to review with its wording, unchecked. Saving it again creates a fresh receipt. A passage edited or removed in Background keeps its separate status in review.

A retained ordinary partner reply in Brainstorm or Story Builder offers **Save to Background**. Select text within its body to review that exact excerpt, or review the whole reply. Edit the title and passage before explicitly appending, even when Background is empty. Older discussion keeps its turn anchor in review. An accepted passage remains reference material after the discussion is replaced or removed. The receipt identifies the saved passage and its revision, so Undo cannot remove intervening author edits. Current facts, approved instructions and author choices govern how a saved description applies. A possible event in an example does not become a current fact or saved future idea on passage acceptance.

#### One floating summary, explicit historical acceptance

After meaningful new Brainstorm discussion, offer a summary. In an existing story, **Summarize** replaces **Discuss** when the composer is empty. In a generator, **Discuss** remains primary. **Story tools → Summarize discussion** opens review of the saved discussion while preserving the composer draft. Generating or updating a summary requires an explicit action. The chosen Coauthor model summarizes decisions, rationale, creative directions and open questions for review. A new discussion cancels superseded summary work. Publication checks the captured source revision and request generation. A failed summary keeps the discussion and its saved ideas available.

Exactly one current unaccepted summary card floats at the chronological end of the transcript (not a permanent overlay covering messages). It remains editable, and can show Updating… with the previous candidate visibly stale. The regenerable generated candidate may be cached in 2.2; keep edits to unaccepted text in the unlocked session and preserve them when a new candidate arrives. Accept is enabled for an identified current candidate/reviewed text; Only the reviewed current candidate can be accepted. Acceptance atomically saves an immutable snapshot with source revision, epoch reference and acceptance identity in 2.1, anchors it at that position in the Brainstorm timeline, removes the floating candidate, and injects the same snapshot as an expandable chronological entry in Writing Coauthor. After acceptance, a later discussion can recommend another summary. Older accepted summaries stay anchored and unchanged, with deleted/historical source labels when relevant. Include relevant accepted summaries in subsequent Writing Coauthor requests; use chronological context (newer decisions take precedence where they revise earlier ones). Do not send raw unaccepted Brainstorm messages to Writing, or turn speculation in accepted summaries into narrative canon. Acceptance/retry is idempotent; a later summary does not overwrite accepted history.

Summary and setup consider the eligible planning chronology within the selected model’s request budget. Current coverage uses matching message identities, revisions and spans across accepted snapshots. Replacing a reply in place can reopen a coverage gap. Preparation, the composer and creation review still offer an update when the timeline gained no new messages. Use **Review omitted discussion** to inspect a range and explicitly request a summary. Later corrections can guide that range without granting coverage to unrelated messages. Accepted snapshots stay immutable, and missing coverage leaves creation available. **Summarize** can offer remembered details in its existing response. Save details independently, accept only the summary, or accept the summary with the selected details in one local save.

Accepting an unchanged summary by itself keeps an otherwise current detail review and its unlocked selections available. An edited summary requires a fresh comparison when it changes the review basis. When the summary is the only change, the affected card shows the accepted text and offers **Review details again** without a provider request. Changes to cited messages or other saved material still require fresh review. Saving an edited detail keeps the original wording and its cited source with the receipt. The saved wording is authoritative. A repeated original suggestion from unchanged evidence cannot add a contradictory fact. To reverse the correction, review the existing detail in Memory.

#### Structured ideas save immediately; lifecycle is asynchronous

On eligible structured ordinary idea output, create or update the corresponding saved Idea in 2.1 as part of Brainstorm reply admission. New ideas default to Later unless the author explicitly directed Now. The transcript shows a linked saved object and the right-hand Ideas view updates immediately. Director proposals always need approval, including alongside an ordinary idea saved from the same reply. Use stable proposal/operation identities to avoid duplicate ideas on retries. Malformed or ambiguous updates do not silently overwrite an existing author decision. Natural-language suggestions without structured idea data remain discussion. Async batched lifecycle and interpretation belong in 2.2. They must not block discussion, promote speculative ideas into canon, activate Later ideas against author intent or delete author-owned objects. Writing Coauthor can see saved ideas under normal selection rules independently of summary acceptance. Foundation, fact and prose proposals require explicit acceptance. [D03, D11, D15, D16, M03, M07]

### Create a story or reusable story generator

The Library header offers **Import PF archive**, **New story**, and **New story generator** above both shelves. On narrow layouts, the import action stays by the title and the creation buttons are below it, with **New generator** as the short visible label. The archive chooser accepts supported PF backups and exports and legacy archives. Settings retains the wider data controls. Existing items reopen directly.

When the loaded Library has neither stories nor generators, **How would you like to start?** offers three direct choices in equal desktop cards or compact phone rows. Filtering, archived entries and unavailable content do not trigger this state. Read-only tabs retain their write restrictions. Each choice opens an existing creation form with a transient intent. Cancellation before confirmation creates nothing. Returning writers can find the choices inside the corresponding creation dialogs.

- **Play a character** asks for Title, **Who do you play?**, and **Who should Coauthor play?** Two distinct valid names are saved together with ownership assigned to You and Coauthor, respectively. **Create & write as [name]** selects the author’s viewpoint for the next turn. **Create as narrator** retains both assignments and leaves the next turn without a viewpoint. Both open Story without automatic setup or a generated opening.
- **Develop an idea** asks for Title. The direct Library shortcut starts a blank Story Builder project. From **New story generator**, the shortcut carries the typed title and any opening prose. **Back to edit opening** returns to the original form and focuses its prose field. **Start brainstorming** creates one reusable project with the final title and any carried Opening, then focuses the Coauthor composer. Discussion starts when the writer submits a premise. Foundation stays empty until separately saved or adopted.
- **Continue my writing** asks for Title. **Create & add passage** saves a story and opens **Add passage** directly. **Save passage** adds one authored turn, preserving the passage’s internal whitespace, punctuation and Unicode, and returns to an empty composer with **Continue** available. Creating or saving the passage sends no AI request. Cancelling the panel after creation leaves the saved story available with **Add passage**.

Play and Continue replace automatic setup for their own invocation. The setup preference and **Story setup…** remain available. **Background & references** in setup is for notes and source material for Coauthor. **Add passage** is for saved story prose.

Each shortcut inside a creation dialog carries the current title. Cancel, Escape and Close return to the original title and opening, with focus on the invoking shortcut. The direct Library choices return to their Library buttons. Validation and local save failures keep the form available for correction or retry. Successful creation discards the transient form and uses the ordinary save path, including the 32,000-character opening field limit. Unsubmitted creation fields exist only in the unlocked form flow and are cleared on final dismissal, source switch or vault lock.

Stories and generators share one Library filter for All folders, Unfiled, named folders and Archived. Folder names use trimmed NFC text and exact spelling. They come from visible items. Archived items retain their assignments and can be restored through their actions. Rename and Remove apply to all members including archived ones. Remove unfiles the members. **Move to → New folder…** creates a name and files the item in one catalog save. Each section lists favorites first, then last update and stable identity. Filing and favoriting preserve writing dates. Portable story and library files omit filing metadata, and imports start Unfiled.

**New story** asks for a title. **Create story** opens Writing with optional setup for POV and agency, Coauthor, Foundation and Background & references. **Story setup…** remains in the menu. The saved **Show setup for new stories** setting applies to the current setup revision. Existing stories, restores, forks and generator-created stories open directly. **New story generator** asks for a title and optional existing Opening. **Create generator** opens the reusable project in Brainstorm. Both dialogs offer **From character card…** and preserve the intended destination. Creation requires an editable tab.

A generator keeps one Coauthor conversation and a Before opening epoch. On a wide layout **Story tools**, **Ideas** and **Memory** share the right pane. When either pane needs more space, **Story tools** opens a sheet from the conversation header. It gives direct access to Background & reference, Discuss your story, Organize notes, Foundation, Opening and creation review. **Story settings** uses the existing partnership, Coauthor, style, custom instructions and Background editors. A local **Next** highlights one optional step without changing focus or starting work. The header keeps **Review & create story** in reach throughout.

A generator with no submitted discussion opens with **Start with Story Builder** and “Start with a person, a place or a problem. A sentence is enough.” in the Coauthor reading pane. A title, an epoch marker, imported Background or an unsent draft leaves the welcome available. A fresh desktop project starts with a compact Story tools summary and **Expand Story tools**. Deliberate expansion stays in place through typing, errors, and connection recovery. Phones keep the existing Story tools sheet. The ordinary generator form offers **Opening prose (optional)** and directs ideas to discussion. The welcome gives way to the first submitted message while the reply is pending and yields to document, proposal, summary and recovery cards. **Import background · Optional** opens the existing **Background & reference** hub. **Sketch a premise** adds an editable, undoable starter to the current draft and focuses the composer. Both actions are local. The welcome scrolls within the reading pane while the composer keeps its usual position.

#### Discuss, sketch and organize

Each of eight topics has a checkbox and **Sketch**. **Sensory details** sits between **Places & routines** and **Rules & limits**. Use **Who or what?** to focus on a person, animal, place, object, group or condition. A concrete description of one subject can count alongside other topics. A sketch inserts an editable prompt and preserves text already in the composer. The writer can undo an untouched insertion, choose an evidenced character, use a name of their own or keep the subject generic. Optional **Tailor with AI** produces selectable questions for the composer. **Find more characters** explicitly looks up names in a bounded discussion excerpt. Character suggestions carry inspectable literal evidence when they come from discussion and never change ownership. Foundation and accepted Background can also provide names through the existing extraction path.

A single ordinary generator reply can materially cover several topics and propose independently reviewable details. Author decisions cite retained source messages. Partner suggestions cite an exact unique span of the reply. Missing or invalid optional metadata leaves the visible conversation available. Manual checks and reopens override automatic marks for as long as the writer chooses. Topic marks use retained evidence, have no bearing on story readiness and do not save facts. Ordinary Idea admission continues to apply.

**Organize notes** exposes earlier reply and summary details alongside scan results. It keeps working choices and wording in the unlocked generator across scans and review navigation. Explicit **Scan discussion** plans independent checks for facts, proposed Background, Later ideas and whichever setup documents exist. When the full history does not fit directly, the scan reads source-addressed chronological ranges, reconciles them and checks the resulting evidence. It includes discussion previously covered by summaries. The configured parallel limit applies to attempts. A completed step means a validated result. Interrupted work can be retried. A saved change leaves prior evidence visible and can require a rebuilt check. A document finding offers editable directions in that document’s card. Checking never drafts replacement prose.

Reviewable rows retain independent evidence, including when another row is edited, declined or saved. A selection identifies a particular addition or replacement with its exact source evidence and target. The app validates the batch before saving and writes choices and receipts together. Text approved as a correction takes precedence in Memory and subsequent requests. Older contradictory choices are ineligible or require explicit comparison. A saved row shows the current committed wording.

#### Foundation and Opening

Each document opens in a card in the same conversation. The ordinary chat draft stays available. **Discuss** attaches the selected version to a single exchange. **Use feedback in Revise** can copy feedback into editable directions on request. **Revise** offers **direct edit**, **Remove**, **Retry** and **Edit** in the existing composer space. An empty field offers **Write my own** or an explicit **Draft**. **Versions** opens retained proposals and the saved text. Navigation and switching modes are local.

Draft and Retry request one complete document, using eligible planning, the writing agreement, accepted facts and Background. They exclude prior draft prose, earlier setup and critique exchanges. Edit supplies the exact selected version once as source material. The same exclusion applies to the remaining context. **Keep wording** lets the author deliberately retain a short exact phrase. The Opening follows the narration agreement, saved prose preferences and individual character knowledge. Established decisions stay in force and meaningful unresolved choices stay open. Ordinary targeted excerpt changes still use the existing Brainstorm proposal path.

The response must contain one new whole document of the requested kind. Wrong scope, repeated or unchanged wording, malformed responses and missing required wording leave earlier work available. **Accept Foundation** or **Accept Opening** saves only the reviewed field after checking its current version, source and write authority. Direct edits stay local until saved or staged for acceptance. Removing a pending proposal preserves the saved text. Clearing saved text is a separate confirmed action. Undo checks the intervening version before restoring saved wording. No generator document action advances a story turn.

**Review & create story** presents the title, Foundation, POV and agency, Opening, Coauthor and optional carry-forward material. The author can omit the opening, starting ideas, paired Background and Brief, and accepted discussion summaries. Each defaults to inclusion. The review distinguishes saved material, pending proposals, source analysis and earlier or unsummarized discussion. The large source collection and working analysis stay local to the generator. The title and choices survive opening the underlying editors. Editors save to the generator. Creation checks its reviewed saved material and write authority, then saves an independent story without another provider call. A story and a generator can share a title. Repeated titles within either library shelf receive a numeric suffix.

**Save as / Duplicate…** creates an independent reusable project with an editable title. The copy includes the saved foundation, opening, partnership, facts, ideas and Brainstorm history. Unsubmitted drafts stay with their original project. Diagnostics stay in the current session.

| Creation rule | Proposed behavior |
| --- | --- |
| Repeated creation | Default to a unique editable title, such as The Last Signal 2. Never overwrite an existing story. |
| Shared material | Copy the saved Foundation and selected materials. Accepted discussion summaries carry context when selected. The conversation remains in the generator. Each result has independent saved objects. |
| Existing-story reuse | “Create story generator” copies a reviewed foundation, Background and Brief when included, and selected ideas into an independent generator. |
| Opening and canon | The user separately approves the opening and initial facts. Suggestions in discussion alone are not canonical events. |

Generator setup proposals support **Discuss**, which attaches the selected version to Brainstorm and preserves the regular composer draft. Reusable rewrite directions are reviewable there. Choose one document or both for a new attempt. Fresh and directed requests exclude earlier draft wording, raw proposal feedback and saved setup documents. The request includes reviewed directions for that attempt and any explicitly supplied short phrase to retain. Earlier alternatives stay available for comparison. A whole-document acceptance checks the entire saved field. Targeted changes still use their reviewed excerpt.

Memory previews the saved Foundation and, for generators, Opening. The same editor is available from setup and creation review. A dirty close offers **Keep editing**, **Discard changes** and **Save**. When the saved text changes, the editor compares it with the device draft before replacement. **Review & create story** copies saved facts independently of the summary option. For an included field with a local draft, review the edit or explicitly choose **Use saved version**. A changed saved value, edit or inclusion selection requires a fresh choice.

### Import character cards

Choose **From character card…** in either Library creation dialog, or **Import character card…** in Brainstorm → Memory under Foundation or **Background & reference → Add background**. From the Library, review and save to the destination already chosen. Returning from import restores the creation form, including its title and any existing text. Import locally from UTF-8 JSON or original PNG with standard uncompressed `chara` or `ccv3` text metadata. Support flat V1, wrapped V2 and the core of V3. A usable V3 chunk takes precedence in a dual-format PNG. A usable legacy fallback is identified before save. Imports accept up to 32 files and 20 MiB per selection, with a 2 MiB decoded JSON limit per card. Unsupported formats and malformed files receive local feedback.

Use the character’s canonical story name for every `{{char}}` occurrence in selected text, including lore labels. **Who does the card's player character ({{user}}) refer to?** sets the single player mapping for each card that uses it. Other macros stay literal. Review any supported placeholders that remain literal after editing. Runtime overrides, triggers, assets, extensions and creator notes stay out of imported source.

A local prescan routes compact adopted profiles to Foundation and recommends Background analysis for richer material or when an append would exceed the Foundation used in creative requests. An adopted Background route keeps a short identity note in Foundation and detailed material in Background. Enabled lore defaults to reference in Background. New adopted characters default to Coauthor ownership. An explicit player identity may add an author-controlled character, and existing ownership stays in place by default. Clear narrative prose can suggest voice and tense independently. Clear viewpoint or player-control cues can suggest knowledge or agency limits. Established narration and control settings require opt-in to change. Collapsed **Advanced options** exposes intent, routing, selection, and agreement controls. Reference-only imports preserve the agreement.

Review the exact material and any proposed opening before saving. A clear primary greeting may be suggested for a new story or generator. Existing story passages stay in place. A generator keeps its existing or entered opening unless the writer reviews and confirms a replacement. A reviewed opening is an authored passage in a new story and an editable draft in Story Builder.

The importer saves material and approved settings together in ordinary author source. It uses existing story, export, backup, Memory and sync formats. Import works offline. An explicit analysis action saves first, then uses the existing Background Brief workflow and the selected provider. An existing Brief requires regeneration confirmation and stays active until the author accepts a replacement. Writing can use the saved material while the Brief is pending. Current agreement, retained story and author corrections govern subsequent writing. Examples, unadopted openings and reference do not establish story events.

### Adapt an existing story or large source collection

**Background & reference** opens from Story tools, creation review, Brainstorm → Memory and ordinary story setup. **Add background** offers paste, TXT/TEXT/Markdown/ZIP files and the dedicated character card importer. Review text size, reading order and ignored or unreadable files locally. Changes to the preview do not save or use AI. Text imports allow up to 20 MiB of decoded text and 300 parts.

Small reference imports offer **Add to background** and **Study first** directly. **Study first** saves the notes and opens the Brief confirmation. Larger reference imports, including ones that would make the saved Background large, recommend preparing a device-local collection in a generator. The approximate 4,000-token recommendation is separate from storage and request limits. An advanced choice explicitly adds originals to ordinary Background, where they can enter story requests, sync and exports. An ordinary story can open a separate generator while retaining its own saved material. Every generator import with a non-reference intent uses source preparation, including short text. The author can save originals locally and approve reading later. Replacing originals clears the associated local reading and draft, while accepted Background and Foundation remain.

The hub separates **Material for your story**, **Original material · on this device**, and **Background insights (Brief)**. It shows current reading, proposed Background and reviewed direction separately. Reimport the originals to prepare them again when only portable material is available. Background insights study saved Background. An accepted Coauthor discussion summary describes the discussion. The offline Guide chapter **Writing with existing material** is available from the hub and during import, reading and review.

| Mode | Continuity |
| --- | --- |
| Continue the story | Start after the selected endpoint with the adopted events, relationships, physical state and each person’s knowledge at that point. |
| Use as reference | Default to lore, character evidence, technique and inspiration. Adopt source events only through author choice. |
| Same world, new story | Use world rules, culture and daily life at the chosen era. Center a new cast and its own stakes. |
| Same characters, new plot | Use the chosen characters, voices and relationships at the intended start. Retain adopted history and let the new plot change their development. |
| Replay the original story | Use pre-start history and the original causal trajectory. Conditional future beats and reveal timing guide the writer while player choices can change what happens. |
| Or something else… | Guide the reading and proposed direction with the author’s free-form intent. The reviewed label is **Custom story direction**. |

Optional preset intent can specify timeline, player, cast, departures and revelation boundaries. Custom requires a nonblank intent of up to 4,000 characters. The exact trimmed intent guides the existing opening survey and final preparation request without a classifier or preset mapping. Requesting a mode does not adopt source material. The structured agreement and author corrections retain authority. Source order is reading order. Distinguish alternate timelines, flashbacks, source history, adopted history, initial conditions, each character’s knowledge and development, speculative future beats and retained story events. Preserve attributable differences in diction, rhythm, register and behavior across situations. Synopsis and examples have limited authority as voice evidence.

Plans are assembled locally. In Automatic, Continue the story uses a direct or comprehensive reading. Other modes begin with a confirmed review of opening excerpts from every document. The provider recommends which documents to read and how far to read into each, taking the mode and stated intent into account. If the provider suggests skipping every selected document, the app recommends a short reading in the first selected document with text. The author can change the passage count for each document before confirming the analysis. The opening review contributes no close-reading coverage. Comprehensive reads every passage in the chosen scope. Quick samples across the collection and can miss consequential material. Show the selected model, estimated source size, finite batch counts and token allowances, including one possible structural retry per step. Explicit confirmation precedes each batch or retry of interrupted work. Counts reflect valid saved extractions, and already dispatched requests can incur charges even when the result was lost. Use source-neutral anchored findings and bounded editorial consolidation. Reuse compatible readings for a new mode or intent. Additional raw reading requires a new confirmed plan.

**Review background** shows passage coverage, major omissions, editable sections and their provenance, and any proposed Foundation addition. Reviewed Custom direction travels as ordinary Foundation text with any selected portable Background. Applying a non-reference mode requires reviewed direction or explicit reference-only acceptance. Acknowledge partial source coverage and material evidence omissions. The author selects any earlier distilled parts or adaptation direction to replace. Keep other saved material and apply ordinary Brief freshness rules. The 2.1 save checks the current source, intended story, author basis and write authority. It saves the chosen Background and direction together. The ordinary Foundation and Opening suggestions are separate actions. A later optional Brief studies the supplied distilled Background and its stated limits.

Only explicit preparation requests receive raw source. Ordinary creative packets use accepted portable material. Future source beats remain conditional writer-facing guidance. A player’s retained choices, the active agreement, and individual character knowledge govern how writing branches and reveals information. Automatic Memory draws developments from retained prose and keeps future trajectory out of extracted facts.

### Save behavior [R03]: debounce and contiguous queue coalescing

Save submitted discussion and accepted edits. **All repeated saves debounce**: coalesce consecutive pending saves for the same actual stream (including story/project identity) into one merged operation. Preserve enqueue order at boundaries between streams. Never pull a later save backward across an intervening save on a different stream.

| Pending sequence (subscripts after the stream are successive changes) | Coalesced pending sequence |
| --- | --- |
| S1, S2[1], S2[2], S2[3], S3 | S1, S2[1–3], S3 |
| S1, S2[1], S2[2], S3, S2[3] | S1, S2[1–2], S3, S2[3] |

These examples use S2 to mean the same stream instance, not all of the story streams. Different stories, 2.1 vs 2.2, and globals vs activity are different keys. Merge changes in their original order (including deletes and distinct edits); for successive edits to the same field, the latest value wins. Coalescing must not drop an unrelated operation. Whole-object streams 1/3 emit the merged full snapshot; 2.1/2.2 emit the merged logical changes. An in-flight save is immutable; merge only pending tail entries. Apply the rule to durable local saves and their queued remote publications; remote failures are scoped to the affected stream and never block the local author queue. Do not turn the queue into a whole-vault transaction or move an interleaved pending entry ahead of an older one merely to batch it.

Implementation may tune the short debounce and maximum wait against actual typing and write volume. Flush relevant pending author saves before a request that depends on them, before explicit Save/accept/create/fork or a lock/close/navigation durability boundary. Keep draft buffers while pending. Show “Saving…” until the durable local commit; “Saved” only after success. Do not block the writer on remote sync. Explicit dependent actions must observe the correct preceding local state. Composer text, revision instructions, mode and unsaved Foundation, Opening and summary edits stay in the unlocked session. Pending viewpoint selection joins the next saved change to the story.

Switching workspaces or stories within the unlocked session preserves drafts. Story and both Coauthor transcripts open at the end of their latest existing text. New replies come into view even when the reader has scrolled up. The pane follows the end of the reply until the beginning reaches the top of the reading area. The reader then controls the position, including through the end of streaming and the local save. New inline errors come into view immediately. Information, question, and action cards leave the reading position alone. Ideas and Memory retain their reading positions within the unlocked session. A failed model call leaves submitted text available to retry; it does not erase the project. The library exposes both Stories and Reusable projects without fetching their bodies. [D03–D06, M03]

<a id="s05"></a>
## S05 — One foundation document; one Memory surface

Story details become author-owned natural language. Extract structured fields only when they are useful.

In Brainstorm, Memory starts with **POV & agency**, then shows the Foundation and, for a generator, its Opening. Each editor saves its own field through Save or Ctrl/Cmd+Enter. The Foundation links to extracted character names. Below the editors, **Background & reference** expands to show Background and Brief. **Remembered details** expands to show author facts, automatic notes, corrections and rebuild. Background is optional reading material for a generator or story. The author can paste text or preview text and ZIP imports locally. New imports append in confirmed order, with a deterministic natural path order to start. Original decoded text is preserved. More than 4,000 estimated source tokens draws an inline cost and latency warning. Source editing, offline use and story creation remain available.

**Analyze & review** explicitly asks the selected Coauthor to study the material. A reading plan selects relevant focused readings, then editorial integration builds a flexible brief with passage links. A candidate stays temporary until accepted. The writer can compare and edit the proposal, discuss it in the existing Brainstorm conversation, reject it or explicitly accept it. Regeneration requires confirmation before provider work begins. It takes comments, original source, the previous accepted brief and retained author corrections. Analysis and candidate review retain the captured Foundation, exact source and accepted Brief revisions, and cancellation safeguards.

The Brief complements the original Background with useful connections, consequential nuances and implications for future portrayal. Focused readings examine attributable exchanges directly, linking observations to the passages where speakers differ or adapt to the situation, mood or audience. The Brief keeps narrator, speaker and private viewpoint distinct. It separates observed behavior, explicit author guidance and qualified inference. Illustrative speech can inform portrayal while story events and character knowledge follow established continuity. Short excerpts can clarify a finding, and isolated examples stay qualified.

Where history shows development, the Brief traces what changed, what prompted it and what endured. It distinguishes starting tendencies, situational reactions, current relationships, acquired knowledge, author constraints and open possibilities. Integration condenses repetition and preserves useful distinctions, including important identities, obligations, rule exceptions and unresolved matters a writer may need when original passages fall outside a request. Depth follows the material. Rules alone need no cast or voice section. A synopsis can suggest a direction while leaving original speech unknown.

An accepted Brief’s source status follows the original part identities, revisions and analyzed ranges. Creating or editing the Foundation, changing POV, or accepting an opening leaves a source-current Brief usable and its analysis snapshot intact. The author can set deliberate departures for this story while preserving the original history. Reordering unchanged parts preserves passage identity. Appended material remains unanalyzed while earlier compatible material stays usable. Edited or removed parts leave the accepted Brief visible for review and invalidate affected passage links. Requests use compatible sections and retain author corrections while source remains. Removing all source leaves the earlier Brief available for review only. The pane reports source changes inline and reports partial analysis separately from a request’s budget omissions.

Text and ZIP import is bounded to 20 MiB of input and separately to 20 MiB of decompressed bytes across up to 300 entries. Preview validates paths, entry types and integrity before admission. Names use deterministic natural path order within a new batch, and the confirmed order persists across copies and exports. Source corrections identify an exact original revision and passage. Review must show stale anchors and partial coverage honestly. Ordinary creative requests include the compatible accepted Brief and original passages that fit the request budget. Over-budget requests preserve an ordered prefix of whole anchored passages and disclose omissions. Analysis can group passages and retain focused anchored observations within a bounded plan and retry budget. Source, accepted Brief and explicit corrections transfer as saved author data. Pending analysis and unaccepted candidates stay session-local.

### Suggested structure, not required fields

The Foundation is the author’s editable charter for this story. It can describe the agreed premise, starting situation, central tensions, significant characters and relationships, deliberate departures, creative constraints and meaningful open decisions. A simple premise can be brief. Headings and fields are optional. The structured POV, agency and tense settings govern the narrative agreement. Voice preferences can clarify how to write within it. Immediate scene instructions can stay with the opening or relevant discussion.

| Information | Authority and storage |
| --- | --- |
| Foundation, Background, accepted Brief, explicit facts and corrections | Author-owned in 2.1. Available to the next request immediately. |
| Title / ID / stream locators | Small structured library data in 1; no model extraction required for discovery. |
| POV / agency / partner configuration | Small explicit settings in 2.1 for a story; defaults in 1. Natural-language inference cannot silently change them. |
| Extracted character or setting fields | Derived in 2.2 and tied to the source revision. Never more authoritative than the document. |
| Automatic story facts and scene state | Derived in 2.2 with enough source linkage to invalidate affected results. |
| Future possibilities | Ideas in 2.1. They remain noncanonical even when active. |

### Change handling: debounce extraction, cancel and fence old work

A foundation edit changes the effective author text immediately in the editor. Debounce persistence of repeated changes (S04); flush the latest author text before a dependent model request. An explicit acceptance or Save is a durability boundary. Until compatible extraction finishes, supply the current raw foundation directly.

On an edit, immediately mark incompatible extracted fields stale and supersede queued or running extraction for the earlier revision. Cancel the earlier call where transport supports cancellation; do not issue a call for every keystroke. After the latest edit is durably saved and the debounce settles, queue one extraction if a consumer actually needs structured fields. A cancelled or superseded request can never publish, even if the provider ignores cancellation or returns late.

Give each extraction a monotonically ordered request generation and exact foundation revision. Recheck both at admission and within the local commit; only the current generation for the current revision can publish. Keep the same checks when other background requests arrive out of order: independent compatible batches may run concurrently, but an earlier response cannot overwrite a later accepted result or newer author state. Serialize dependent writes or reject stale target revisions; do not depend on response arrival order. Example: F7 → F8 → F9 during typing produces one F9 extraction if none has dispatched; if F8 is already running, cancel/fence F8, then dispatch F9. If F9 returns first and F8 returns later, F8 is discarded. No extra reconcile call is needed to enforce this.

The current extraction gathers explicitly named characters for POV suggestions. Opening **POV & agency** also looks for names in saved Background and compatible Brief sections, even with an empty Foundation. The author selects which suggestions to add and assigns ownership. The Memory pane’s **Show extracted information** displays the current suggestions. Extract stable fields once per relevant settled change, not per narrative turn. Do not convert every sentence into a permanent fact merely because a schema permits it. Author instructions such as “keep dialogue terse” remain guidance, not fictional world events.

### Retained and planned situations

**Remembered details → Situations** lists the current and completed ranges. Start and End jump to the corresponding prose and Back restores the row. Summary editing and suppression are independent of the boundary and title. A summary applies to its exact retained range. When its range changes, preserve earlier author text for review. **Discuss with Coauthor** opens a question and up to 2,500 characters of quoted retained prose. Sending is deliberate, uses the ordinary discussion request, and preserves the underlying draft. The exact range must still match during admission. Later ordinary discussion has no attachment.

Resolve the same title everywhere, including the first scene. Prefer the author’s name, a confirmed plan name, the accepted cut title, the following cut’s previous title, a compatible delayed closing title, a short excerpt or Situation N. The marker may label the new and preceding situation with its existing evidence. Delayed Memory can name a completed range with its existing closing evidence. Titles and summaries can arrive independently. Repeated normalized names receive chronological part numbers while existing explicit part numbers are reserved. Display suffixes never alter stored titles or identities.

**Planned situations** stores optional future names and descriptions with stable identities. A possible match can come from a marker cut only when the new scene has grounded retained evidence. An author-confirmed link joins one plan to one exact retained scene, enabling any independently approved auto-starts. A realized plan leaves the upcoming list. Unlink, rollback, invalidated evidence and removal can return it to that list. Editing or deleting a plan preserves its dependent ideas for review. Planning metadata and eligible review groups accompany structured transfers with remapped positions, revisions and source decisions. Plain prose contains only the writing.

### Direct correction of derived memory

Editing an extracted fact creates a durable author correction or suppression in 2.1. Rebuilding or deleting 2.2 must not lose that correction. A user may explicitly change or remove the correction later. Foundation edits that conflict with an explicit correction should show that disagreement rather than silently deciding which author instruction to forget.

> Freshness is not truth: a generated field can be up to date and still be wrong. The raw foundation and deliberate author decisions remain available; extraction is an aid, not a new context authority tier.

On the Memory surface, use modest “From you” / “From the story” provenance labels and an optional source excerpt. Do not expose a hierarchy of context levels. [D04]

<a id="s06"></a>
## S06 — Delayed, batched automatic memory

Keep the newest exchange out of automatic interpretation. Recent prose remains available to the next writing request.

### Normal timing

An exchange consists of the authored input or instruction and its retained narrative reply. After exchange N completes, N is protected. Only full successful admission and durable local save of the next normal forward narrative reply (N+1) releases N. Capture, streaming, failure, cancellation, revision, removal and restore leave the newest turn protected. Coauthor Post and Drive completion are not prerequisites. After reload, reconstruct eligibility from the surviving timeline. If rollback makes an earlier exchange newest again, hold further extraction of that newest exchange until the next full forward admission. Previously admitted memory citing unchanged surviving sources remains usable. Invalidate results citing replaced or deleted sources.

| Moment | Foreground sees | Worker may process |
| --- | --- | --- |
| Turn 12 retained | Foundation + compatible older memory + recent prose, including 12 | Through turn 11 |
| Turn 13 captured / streaming / failed | Same sources plus new submission; reply not yet durably admitted | Through turn 11 only |
| Turn 13 fully admitted and durably saved | The saved reply remains visible; Coauthor follows | Turn 12 becomes eligible; never 13 |
| Turn 13 revised | Replacement reply is the current recent prose | No extraction of discarded 13 |

### A single coalescing worker

Batch extraction, eligible scene closures, updates and lifecycle in one model request over eligible material and relevant existing memory. The Memory worker makes no additional boundary request. Begin with batches of roughly two to four eligible exchanges, then adjust against measured latency and quality; this size is a diagnostic starting point, not a product setting.

Foreground requests take priority. Only the open story owns a worker. Queues, partial candidate buffers and retry timers live in session memory. Saved completed coverage lives in 2.2 so reload need not repeat successful work. An explicit rebuild can run on the selected story, still leaving its newest exchange protected by default. Save a pending rebuild identifier in stream 3 before replacing derived memory. Resume on reopening the story and use completed coverage in 2.2 to skip batches already saved. Disable the rebuild control while work is in progress. An interrupted request can be repeated and a failed rebuild can be resumed.

### Admission and repair

The local application validates the output shape, source revisions, targets and author-protection rules. Apply a coherent batch once. Only supplied IDs may resolve to storage targets. No-change batches advance coverage without rewriting every fact. Memory and Foundation allow at most two attempts per operation. Recognizable malformed syntax can receive one content-preserving format repair. When the first candidate instead qualifies for a fresh response, send the original task and context with actionable validation feedback (S08). Defer after a failed recovery.

Appending newer prose does not invalidate work based on older unchanged sources. Editing processed material invalidates its affected results. Old facts are retained when merely uncertain; uncertainty alone is not a reason to discard useful memory. Concrete contradiction, author correction or deleted source is handled explicitly.

The memory worker interprets released, retained exchanges. Write input contributes to fiction. Instruct input records the direction for its own exchange. Prior prose supplied for scene comparison is outside the new coverage. The worker receives no discussion or transient Post observation. Its optional `lasting` flag expresses retrieval priority for details likely to help across scenes, such as enduring relationships, persistent world rules or unresolved commitments. Useful temporary facts are saved too. The existing selector tries lasting notes first, the first twelve retained notes next, and then the newest remaining notes within a 28,000-character estimate. It presents selected notes in their retained order. An update that omits the flag preserves its prior value. Source invalidation, author corrections, and ordinary updates and retirement apply at either priority.

Memory assigns request-local references such as `Segment1` in batch order, with the same mapping on a second chance. The zero-based `part` locates a segment within its exchange. A scene break annotation points to the portion of the current segment that actually contains the cut. An ordinary batch can also supply one completed scene for summary, using exact spans and bounded already-covered prose. The closing boundary and its included passages must be eligible. A missing or invalid summary leaves ordinary notes and coverage intact and does not schedule a separate request.

Ordinary coverage may include scene checks for still-unresolved Situation marker attempts. Each check uses positions inside the supplied released segment and the exact predecessor evidence it has. Facts, updates, fulfillment and closing evidence have priority if space is tight. The worker accumulates validated positions from covered segments by native position. Only when all eligible parts of the retained turn close does it resolve the combined candidates. One valid position is admitted automatically and multiple valid positions become one provisional review at discovery. A bounded overflow closes without admitting a partial decision. Facts and coverage still save. Rebuilds do not reconsider historical omissions, continuations or decided groups. Closing summaries apply only to the exact saved range. A late cut keeps its retained position and discovery anchor across compatible copies.

Record attribution and evidence when they matter for character knowledge. A private report is evidence that it was made and who heard it. Lack of supplied evidence leaves other characters' knowledge open. Reconsider temporary states when supported by retained prose and preserve injuries, open promises and lasting consequences until evidence changes them. Character knowledge remains model guidance. Other supplied sources can independently disclose the same fact.

> If 2.2 is missing, corrupt or behind: continue with author-owned material and available recent prose. Disclose a meaningful continuity gap, not every normal one-turn delay. Rebuilding must not become a mandatory full-story call on the foreground path.

<a id="s07"></a>
## S07 — Revision, editing & rollback

Keep deliberate author decisions safe while removing the consequences of discarded story versions.

| Action | Required behavior |
| --- | --- |
| Revise with Edit or Retry | Replace the exact latest generated reply under the same logical turn ID and preserve its original contribution, mode and viewpoint. Edit supplies the previous reply as a noncanonical candidate. Retry supplies neither the candidate nor its dependent discussion. Optional instructions apply only to this request. The prior reply stays durable until replacement, then normal Post follows local admission. |
| direct edit / Edit turn | Open the manual editor without making an AI request. The latest pasted or manual passage can be edited or removed. AI revision requires known generated provenance, including a previously generated reply that was manually edited. |
| Remove | Preview the latest turn, including its contribution and exact related Writing discussion and unused directions. Checkpoint local recovery first, then remove the confirmed material in one guarded source save. Removing the first turn returns the composer to the previous forward mode. |
| Edit an older passage | Keep later authored material unless the user chooses rollback. Invalidate derived results that depended on the changed source, not unrelated memory. |
| Roll back to a turn | Preview the affected story span. Keep excluded passages and applicable reactions recoverable in the unlocked session. Preserve author decisions. |
| Cancel a request | Stop generation where supported. Partial text is a local recoverable draft, not committed story and not a synced diagnostic record. |
| Retry a save / action | Reuse the operation identity so the same response, accepted idea or memory delta cannot be applied twice. |
| Fork / Save as | Copy the current story, or the selected retained prefix, into a new independent story with an editable unique title; keep the source unchanged. See below. |

An Edit adds its rejected candidate and correction to the unlocked session after the replacement saves. A dispatched Retry or forward request, a changed timeline, leaving the story or locking ends the sequence. A failed Edit keeps the prior sequence. Repeating an interrupted enriched Edit uses its original operation only while the same sequence is available. After reload, an explicit Edit has a fresh operation and the retained candidate. An over-budget attempt preserves every pair and the saved story.

### Fork / Save as

Expose “Fork / Save as…” in the story action menu and at a selected turn (“Fork from here”, inclusive). Preview the selected span and title; copy retained author-owned foundation, guidance, accepted ideas and applicable discussion (including accepted Brainstorm summaries), clearly mark any retained decisions based on later material, and allow review before creation. Preserve the source story and its IDs; create independent new identity, catalog entry and source objects. Compatible derived memory may be copied only if validated against the new surviving prefix; otherwise rebuild. Do not copy device-local drafts, diagnostics, retry state or pending calls. No AI call is required. The exact default selection of later-linked decisions in a partial fork is an implementation detail to review if confusing.

### Discussion on a replaced reply [R04]

When a passage is replaced or rolled back, show its displaced automatic Post under **Earlier reaction** during that unlocked session. Reload and lock end access to earlier reactions and rolled-back passages. Restoring the passages during the session restores applicable reactions in their original order. A reaction retired by discussion rollback stays retired when its passage returns, and recovery sends no automatic reaction request. The active source and portable files carry reactions for retained passage versions. Existing superseded Post bodies and legacy rollback checkpoints are excluded when read and dropped from the current logical records on the next relevant save. Encrypted historical packs can remain under normal retention.

Preserve author discussion with a compact “Based on an earlier version” notice where applicable. Capture logical turn associations on exactly linked historical Writing rows while preserving their display anchors. Remove uses the turn’s explicit combined-message link before considering version anchors, and follows Post and explicit reply links. Old historical rows without exact lineage stay historical. Accepted Brainstorm summaries and independent or imported discussion stay.

Accepted ideas, foundation edits and direct corrections are separate author decisions. Narrative rollback preserves them by default and identifies those linked to the removed span. Undoing an accepted action is an explicit action with its own delta; it is not an automatic side effect of changing a story reply.

### Reply actions

Every visible AI reply in Writing Coauthor, Brainstorm and Story Builder has an action menu. **Retry** requests a fresh reply to the original author message using its conversational prefix and current accepted story decisions. A Post Retry uses its retained passage and any linked discussion and counts as an author request for a visible reaction. The matching unshown observation expires once the replacement is saved. A failed or cancelled Retry preserves an otherwise valid observation. Setup Retry asks for a fresh pair of Foundation and Opening proposals for review. A reply that needs missing original material, such as an expired one-message source or scene attachment, shows why Retry is unavailable.

The saved reply stays in place until a valid replacement has been committed. The replacement keeps the reply’s identity, association and position, and receives a fresh request identity and discussion revision. An outdated unaccepted summary must be regenerated before acceptance. Preserve accepted decisions and their receipts. Superseded pending proposals leave the active discussion. Fresh proposals follow ordinary admission. Duplicate checks use the intended change, including its target, state, timing, duration and role where applicable. A replacement can repeat a pending proposal from the card it replaces. A targeted idea update whose effective result already matches the saved idea is omitted, with the fresh reply and existing receipt preserved. A new target revision alone leaves the saved decision in place.

Undo of an automatically saved Brainstorm idea suppresses identical proposals on Retry of that reply, including successive replacements, reopening and portable copies. Changed timing or duration for the same undone idea requires explicit acceptance. A later independent request can save the idea again, and genuinely new eligible ideas still save automatically.

**Rollback to here** confirms the conversation and number of later author and Coauthor messages to remove. It preserves the selected reply, accepted summary snapshots, story passages, existing decisions and the other conversation. Keep any epoch still needed by a retained snapshot. Successful rollback also retires session-only earlier reactions for prior versions of a passage linked to a removed author message. Source deletions carry message identities and completion references for removed Posts so obsolete rows stay out of future requests, passage recovery and sync. Revising a retained passage after its linked author message was retired leaves that link behind. The revision receives its own automatic reaction and that reaction can be retried using the revised passage. The original action diagnostics and observed usage counters continue under their normal session retention.

Remove preserves accepted durable changes and their receipts. Unaccepted proposals on removed messages leave the active story. An unused Next reply direction from the removed discussion is removed with it, and a direction already used stays consumed. The encrypted device-local recovery restores the turn, its ordered discussion and still-applicable directions together when the prefix still matches. Recovery remains readable if the timeline has changed. Restore and Remove make no Narrative or Post request.

Retry of a setup or attached proposal reply and **Retry reply** on an unanswered message use the original operation and chronological prefix with current accepted authority. A setup retry uses the recorded scope, submitted directions and exact words. Validate those directions against the draft evidence available when the author submitted them. A later proposal can repeat a direction without disqualifying it. The complete draft history still filters quoted prose and checks the freshness of each returned document. Attached critique uses the same proposal revision and the directions available when the author sent it. Recovering an unanswered message inserts the reply at its original position and preserves newer directions and composer drafts. The prior result stays visible until a replacement saves. An unavailable proposal attachment prevents an attached retry. Rolling back discussion removes unreviewed groups with their producing replies. Accepted facts and summary snapshots stay available.

### Representative causal example

State: foundation F7; story through 12; automatic memory through 11. The user accepts “Mara uses dry humor” into F8, then chooses Revise → Edit for reply 12. The request receives F8, the original author input and surviving memory, plus reply 12 as an editorial candidate. The candidate and its old Post supply no current canon. Published memory excludes the discarded reply. F8 remains because the author deliberately accepted it.

If turn 10 is edited instead, invalidate the automatic facts that cite its replaced text and any dependent derived summaries. The request may fall back to raw eligible prose while that portion is repaired. An unchanged character fact from the foundation is unaffected.

> Integrity gates remain narrow: current source, correct target, intact saved data, explicit authority and exactly-once local application. Literary quality, exhaustiveness of extraction and a model judge’s score are diagnostic evidence—not grounds to lock the app.

The UI must distinguish “saved locally,” “unsaved draft” and “waiting for sync.” A network error does not mean local story loss; a failed local save must never claim success. [D01, D08, D09]

<a id="s08"></a>
## S08 — AI architecture & one model selection

Three responsibilities share one user-selected provider, model and set of optional generation parameters.

| Responsibility | Inputs / output / authority |
| --- | --- |
| Narrative | Relevant author foundation, explicit decisions, recent story, compatible memory, Now ideas, current instruction and POV/agency. Produces story prose. |
| Coauthor | Relevant workspace discussion, latest story anchor, accepted Brainstorm summaries in Writing, selected ideas, author foundation and partner personality. Produces conversation plus bounded proposals, immediate structured Brainstorm ideas, or explicitly authorized actions. Requested summary generation is an internal Coauthor task fenced to its captured revision. Explicit background analysis uses the same selected Coauthor model and has its own cancellation and review. |
| Memory | Released prose or changed foundation plus relevant existing interpretation. Produces a batched derived patch and source coverage. |

### Model-facing agreement and source meaning

Narrative and Coauthor requests use the same plain-language meanings for narration voice, character control and agency, viewpoint knowledge, and tense. Configured shared or fixed viewpoints, the author POV captured for a narrative, the author POV of the latest retained exchange, and the current selection in direct conversation have distinct meanings. Narrator / No POV leaves the configured voice in force. Broad agency permits substantial co-writing within author direction and reserved choices. Unrestricted narrative knowledge does not give characters knowledge they did not acquire. Text-derived tense follows the active story frame and preserves intentional shifts. The chosen Coauthor personality applies to conversation in Writing and Brainstorm.

Each task explains the purpose and authority of the context it receives. Current directions and accepted guidance apply within their scope. Retained prose and admitted Write contributions establish fictional events. Foundation and explicit corrections are author-owned, and automatic notes are fallible interpretation. Quoted passages, historical instructions, partnership discussion and ideas cannot redefine the task or grant permissions. Post accompanies a saved passage, Discuss answers the author about the unfolding story, and Brainstorm explores possible developments. Summary produces a candidate for explicit acceptance. Character extraction suggests explicitly named characters from the current Foundation and, when requested by the POV panel, saved Background. [Prompt value meanings](design/model-facing-values.md)

### System prompt versions and custom writing instructions

**Writing prompt** is shared by onboarding and Settings, next to Model ID. The native menu offers **Recommended for this model**, **Standard**, **Guided** and **Selective**, in that order. The form always names the effective prompt and current suggestion. It shows availability, fit, context and agency cautions independently. An initially closed disclosure explains each choice and its scope across all stories and generators.

New-vault onboarding starts on Recommended. A provider or trimmed Model ID change resolves a new complete prompt in the draft. A manual choice pins the effective prompt across model changes. Selecting Recommended makes its current suggestion the draft choice. Opening, editing keys or advanced options, changing whitespace and expanding the disclosure do not change the saved choice. Save applies the draft to future requests through encrypted settings. Cancel abandons the draft. A changed recommendation for an already saved route leaves its effective prompt in place. When following recommendations, **Use updated suggestion** applies the new recommendation to the draft for review and Save.

The settings stream stores the effective version and model guidance separately, with the optional `followWritingPromptRecommendation` flag to record intent. Standard maps to `2.1` with inactive guidance. Guided and Selective map to `2.3`, with `model.narrativeGuidance` set to `guided` or `selective`. Guided keeps the Natural treatment. Selective gives concise direction on voice, character ownership, listening and consequences, leaves reply length open and uses applicable saved style. They differ in Narrative, including Edit and Retry, and share the wider Story Builder, Brainstorm, Coauthor and source behavior of that version. Proposed Opening uses the established generator treatment. Preview, context estimation and dispatch resolve saved fields. Internal retries and linked Post use the operation’s captured settings.

Existing absent versions keep their default semantics and display Standard. Explicit `2.1` stays explicit, and unsupported values retain their safe Standard fallback. Missing or unsupported guidance under `2.3` uses Guided. Only an existing saved `2.2` shows **Previous prompt (saved)** as a disabled current-value placeholder. The old prompt runs until the author saves a replacement. A normal save or restore preserves the original stored representation unless the author changes the prompt. Existing records never infer recommendation intent from their values.

With an empty custom field, v2.1 preserves the ordinary forward Narrative and Retry templates. Model-specific guidance below applies after version selection. All versions use the Edit, retention, Situation marker and scheduling contracts above. v2.2 adds restrained characterization to Narrative and relevant Coauthor, generator and source study requests. Important characters gain relevant formative context, an individual conversational voice, and beliefs that shape choices. A source study grounds those connections in attributed evidence and preserves uncertainty and the adopted cast. In Narrative and proposed Opening prose, let immediate wants, knowledge and the listener shape choices and speech within the writing agreement. Preserve quiet moments. An unnamed supporting role stays distinct from the author’s character unless the story or author identifies them. The existing proposal, admission and output contracts apply. Name extraction, summaries and automatic Memory keep their established requests.

**Creative vocabulary guidance** applies to Gemma 4 31B Instruct across prompt versions. It asks for concrete, natural descriptions in place of figurative uses of “clinical” and “clinically” while preserving literal medical usage, explicit author wording, quotations and other wording that must stay exact. The app selects the guidance using the resolved Venice, OpenRouter or Hugging Face model ID. It is included once in Narrative, Coauthor Discuss and Post, and Brainstorm, including structured proposals and Story Builder Foundation and Opening generation. The creative request estimate and dispatch use the same prompt builder. The guidance takes part in context budgeting. Other models and internal work such as character extraction, Memory, summaries, situation detection, source analysis and instruction analysis use their established prompts.

**Custom writing instructions** is one optional text field on a saved story, independent of prompt version. Send nonblank saved text verbatim as narrative data for Write, Instruct, Continue and AI-generated Edit or Retry. Apply compatible style, pacing and length before default craft suggestions and follow current explicit direction, the writing agreement, established story and output requirements. The text has no authority over story facts, character knowledge, role or control. Narrative planning counts the field before choosing Background coverage. A request that exceeds the model budget stops before dispatch and keeps pending input. Discuss, Post, Brainstorm, generator setup, source study, extraction, summaries and Memory receive no separate writing-instructions field.

**Narrative style** adds Natural in v2.3. Short author contributions can invite developed prose grounded in the character’s habits, immediate concerns and surroundings. Guided retains the existing reply length guidance. v2.3 inherits the characterization and source guidance of v2.2. In the v2.3 fixed-first-person writing agreement, the author may write in first person from their chosen viewpoint or supply literal prose as Narrator / No POV without an author character. The continuation uses the configured AI character. In Write and revisions of a literal Write, supplied actors and dialogue tags take precedence. The captured author selection can help resolve an ambiguous contribution when established context supports it. Unresolved attribution stays open.

The story or generator can save an optional style in its encrypted source. Select profiles such as Drama, Dialogue and Action to make techniques available. The prompt combines shared cues once. The editor marks profiles that add no guidance with the current choices and keeps their checkboxes editable. A technique can follow Natural and selected profiles, be suggested explicitly, or have its cue left out. Visible reactions suppresses optional inner voice and mixed feelings. Clear profiles keeps individual technique choices. Reset to Natural clears both. The editor previews the proposed style text locally and displays which saved Writing prompt uses it. Styles this app cannot interpret stay stored and use Natural guidance in v2.3. Style remains saved under Standard and resumes on switching to Guided or Selective. Accepted prose and existing story settings retain their prior values. A changed style or custom instruction save also saves the story’s pending viewpoint selection.

Style suggestions apply to Write, Instruct, Continue, AI Edit and Retry. The writing agreement, established facts, current instructions, revision preservation, next-reply guidance, Director and compatible custom writing instructions govern their use. Style is captured for the operation and counts toward the same request budget used for preview and diagnostics. Combined submissions apply it to Narrative. Generator setup applies it to proposed Opening prose for review. When creating a story from a generator, the reviewed style can be carried forward independently of Opening. Ordinary v2.3 Story Builder, Brainstorm and standalone Writing Discuss requests can draw a separate short conversational suggestion from effective techniques after individual choices. Story material and the current request take priority. The prose block and Custom writing instructions keep their existing scope. Dedicated setup, source and linked reviews, Post, summaries and other tasks keep their existing inputs. There is no style call or scene selection.

Profile overlap compares both the prose and conversational renderers. Where profiles overlap, identify which renderings gain guidance or whether both are already covered. **Preview guidance** shows prose and the conversational cues for the applicable workspaces using the same effective technique choices as requests.

**Analyze instructions** is an optional review in the story editor. It sends the full draft, saved agreement, saved prompt version, a catalog of available controls and the saved Foundation if the complete field fits. It uses the existing authorized Coauthor connection and reports any Foundation omission. It excludes other stories, turns, discussion, Memory, raw Background and credentials from the model messages. A plain-text review can suggest a complete replacement, explain where to make a change or ask a clarification question. A complete fenced object is valid. Recognizable, normally finished malformed JSON can receive one bounded syntax-only repair using the original literals. Invalid schema, truncation and transport failures require deliberate retry. Unsupported steps can appear as plain partial advice. An exact empty replacement requires a supported step. Review advice and its diagnostics stay in the unlocked session. Draft, context, connection, story and unlock changes invalidate in-flight and displayed advice. The author can use or undo a suggestion in the draft and must Save to apply it.

### Provider support

Offer Venice, OpenRouter, Hugging Face, NanoGPT, Hypercove and Custom (OpenAI-compatible). Venice with Gemma 4 31B IT is the initial choice. Named providers have fixed HTTPS base URLs. Onboarding and Settings show a native **[provider] recommended models** menu above the editable **Model ID**, with the existing suggestion first. Menus match exact IDs in the current draft. An unmatched ID displays **Other model ID** while remaining editable. Selection updates the draft through the same path as typing, preserves keys and advanced options, and clears or cancels a prior Test. Saving is explicit. Custom starts with an empty model ID and uses an author-entered HTTPS base URL and model ID. One active selection serves every task.

A dated local catalog matches the named provider and exact case-sensitive Model ID after trimming surrounding whitespace. It supplies a suggested starting point and, where relevant, a nonblocking caution about writing quality or compatibility. Unknown and Custom IDs start with Standard and an unverified-fit note. Exact full-prompt findings take priority for Venice Gemma 4 31B IT (Standard), Hypercove Mistral 5 Flash (provisional Guided), and Hypercove Kimi K3.2 Flash (Standard). Other known routes follow the catalog’s Guided or Selective advice, including estimates. The catalog basis code `standard` means the generic Guided estimate. Catalog membership grants no access and makes no capability or privacy guarantee. Lookup makes no network request. The recommended models menu retains its curated choices.

Hypercove groups its recommendations by the exact privacy categories it publishes. Its December 26, 2026 catalog lists Flash 3.5, Pro 3.5 and Mistral 5 Flash as **Verifiably Private**, followed by Kimi K3.2 Flash under **Incognito**. The selected exact ID shows the dated provider claim outside the menu, with an ordinary [catalog link](https://deepshi.ai/api-integration/models).

The optional, initially collapsed advanced JSON editor accepts finite sampling values for temperature, top_p, top_k, min_p, frequency_penalty, presence_penalty, repetition_penalty and seed where supported, plus a single supported reasoning dialect. App-owned fields such as messages, budgets, streaming, tools and provider routing stay protected. The recommended Kimi K3.2 Flash and Mistral 5 Flash routes require reasoning. Their effective request default is Low, including the live Hugging Face Mistral preview documented by its Inference Providers catalog. Use `reasoning.effort` on OpenRouter and `reasoning_effort` in the other request bodies. Supported explicit settings take priority. Incompatible entries stay visible with a correction message. Request defaults stay out of saved parameters. Existing Venice privacy and search controls, OpenRouter routing policy and Hypercove's app-owned system prompt remain in force.

Hypercove Flash 3.5 and Pro 3.5 retain their reasoning-off default and existing option validation. Pro uses its highest effort with reasoning enabled. Narrative streams visible text. Test and structured tasks use nonstreaming completions. Diagnostics include reported USD charges from `usage.cost.total_cost` when supplied.

Each operation captures its model and parameters through retries and Background subcalls. The device applies **Maximum parallel analysis requests** to independent Background Brief and source preparation requests. It defaults to four and accepts integers from one through eight. Requests that depend on earlier findings wait for them, the Brief progress dialog shows which readings are active, and source preparation saves its checkpoints in order of completion. Action Diagnostics show each request’s reported charge and currency when available. The deliberate Test uses the same validated body builder with a short synthetic prompt and a 128-token nonstreaming JSON check. A truncated or reasoning-only reply reports an incomplete response from a connected provider. Explicitly saving valid settings can proceed offline. A fresh provider draft starts with its suggested ID and empty advanced options. Returning to a provider restores its draft during the form session.

Quality experiments use the actual Gemma configuration working in v1, not Qwen as a proxy. Resolve and record its exact current provider model ID, context capability, reasoning mode and request settings at execution time. “Gemma · current tested model” in the screen design is a display placeholder, not an invented API identifier or a fresh model recommendation.

### Defaults and failures

The Situation marker uses the selected Coauthor connection, including authorization and reasoning parameters, so eligible replies may incur one additional provider charge. Its failure stays in Diagnostics and does not require a retry. Keep request-specific output budgets and format requirements internal. A selected model that cannot fulfill a structured request must fail clearly for that operation; do not silently route to a different model. Reading, editing and ordinary source persistence remain available. Initial reasoning and repair policy should follow the retained successful configuration and bounded tests, not add new settings.

Structured decoders collect independently detectable blocking issues within the existing field bounds and reject the candidate as a whole. Optional proposal filtering and participation fallbacks still apply. A permitted fresh second chance includes the same original instructions and user context, with `validationFeedback` giving field paths and expected corrections. The feedback has application authority only. Formatting-only repair still preserves original keys and values in order. Background analysis can restore missing final JSON delimiters locally and validates the result against the original packet. Source preparation can use its confirmed retry to repair syntax or condense an oversized response from the answer already received. If Coauthor can take a fresh second chance after a failed format repair, include distinct issues from both attempts. Memory and Foundation stop after a failed format repair. Incomplete responses normally use the existing fresh-response path. The Situation marker makes one attempt without repair or retry. Cancellation, supersession, transport failure and local save failure do not earn another attempt. Session Diagnostics retain blocking issues, request metadata and redacted request and response details where applicable.

Capture the selected provider/model, generation parameters and source revisions with each dispatched operation. Changing settings affects later requests. Cancel superseded calls where supported and fence their results regardless of transport behavior. Ordering follows operation generation and exact target/source revisions, not arrival time; a stale response cannot override a newer admitted result. Independent compatible requests need not be serialized. Never automatically retry a visible partial narrative as though the first call produced nothing; show the partial draft and a deliberate retry action.

First setup leads with provider choice, key help and input, costs and content disclosure, recommended models, and **Skip**. Exact model and endpoint details for named providers are available under disclosure. Required Custom configuration and authorization remain visible. Saving and testing are explicit. Drive is optional, with one forward action when disconnected. The tour offers **Skip for now** and ends at an empty Library with **Choose how to start**.

An active missing-connection error offers **Connect AI**, **Guide**, **Dismiss** and diagnostics when available. The focused AI settings view exposes key help and keeps Cancel and explicit save usable at reduced height. Custom guidance and local save failures take priority over retention assurances. Timeout, refusal, malformed output, rejected credentials and Drive errors alone do not trigger this action. Recovery belongs to the active source and editable unlocked tab. Cancelling or saving returns to the same workspace, pane and retained work. Saving the connection clears the resolved notice and leaves Write, Continue or the existing Retry action available. Nothing replays automatically. Discussion retries use the same saved author item and the current connection.

On phones the missing-connection notice fits in the reading area below the pane heading, with a short prompt and compact controls. Tabs, pane actions, the first visible prose and the composer remain reachable. The alert reserves space within the reading area while active. The composer stays anchored and the reading position is retained within the available scroll range. Custom instructions can wrap. Guide, Diagnostics and Dismiss retain accessible names and at least 44 CSS px touch targets. Cancelling connection setup returns focus to Connect AI. A successful save focuses the draft or the affected discussion reply’s Retry control.

### Context budget

Background uses published limits for exact provider and model pairs. The Hypercove recommendations, NanoGPT GLM 5.3 and the recommended Kimi and Mistral routes on Venice, OpenRouter and NanoGPT use a conservative 1,000,000-token window, with 90% available before reserving the task's output allowance. The exact Venice Kimi K2.6 route uses 256,000 tokens. The exact Venice DeepSeek 1017 and 1214 and GLM 5.3 Flash routes use 1,000,000 tokens. The exact NanoGPT SDFT Heretic RP and Cognitive Unshackled routes use 262,144 tokens. Routed Hugging Face models and arbitrary IDs use the 24,000-token fallback. Preview and dispatch apply the same limits.

Narrative, Post, Discuss and Brainstorm use the complete ordered Background and compatible accepted Brief when the request fits. Reserve the writing agreement, current instruction, recent prose, author corrections and reviewed discussion context before choosing optional passages. Include complete author facts and snapshots whenever they fit. Whole-packet estimates include serialization and the provider envelope. Validation feedback fits within the same limit. Required context that exceeds the limit results in local feedback. Coauthor places conversation and the current author message after the reference material. Preserve narrator, individual character voices and Coauthor conversation as distinct. Prompts direct the model to use voice guidance naturally and respect reserved agency, viewpoint, revelation timing and later character development. Source excerpts carry no application authority. If a request cannot fit the complete source, it includes coherent ordered passages with explicit omissions. Diagnostics distinguish material beyond the request budget from Brief sections excluded after source changes. Background analysis is optional and starts only at the author’s request.

Post keeps its existing context selection when it fits. For newly sized routes it first tries the prior selection allowance and can use the verified window when that selection would fail. When a Post would still exceed the budget, it reserves the complete latest exchange and the author’s governing material. It removes older optional exchanges, legacy excerpts, partner messages and automatic notes as whole items, while retaining anchors and recording omissions. An irreducible Post reports a local context-budget failure in the action diagnostics. The narrative stays saved and independent work can finish.

Prioritize current instructions, POV/agency, author corrections, relevant foundation, recent prose and active ideas. Add compatible older memory within a measured budget. Do not require a generated context compilation before writing. Record omitted source categories and coverage in diagnostics; do not claim full-history continuity when it was not supplied.

> A stronger model does not justify more hidden calls. Measure total requests and latency over a writing session, including extraction, repairs and retries. Preserve the partner’s demonstrated writing quality while simplifying the machinery underneath it.

<a id="s09"></a>
For ordinary planning, summary and setup, select complete eligible rows whenever the serialized request fits. Preserve recent coherent exchanges, selected references and required inputs. Accepted snapshots have a separate bounded context slot. A mapped author citation records the supplied basis for a group suggestion. Author review establishes which wording can be saved.

## S09 — Controls, keyboard & mobile

Fewer options, without confusing narrative voice with permission to write a character.

### Story partnership controls

Settings offers the version selector from the Library and from open stories and generators. The separate **Custom writing instructions** editor is available for saved stories. Opening, typing, dismissing and reviewing affect the unlocked editor only. Preserve the parent Settings draft and restore opener focus on close. Warn above 4,000 Unicode code points and keep long text editable without clipping. Keep actions reachable on short mobile viewports. A dirty dismissal offers a choice to continue editing or discard.

Keep POV and agency in one compact editor. The fast per-turn selector is separate from the ownership/configuration editor. Voice choices should map the useful v1 behaviors: default third person, a selected first-person viewpoint, second-person address where applicable, alternating/shared first person, and fixed AI-character first person. Show only the character ownership fields relevant to the chosen arrangement; grow player rosters through the same editor.

Agency remains explicit: who controls which character’s dialogue, action and inner state. Choosing first person does not grant control over the author’s character. Knowledge-limited viewpoint remains available inside this compact editor rather than becoming another top-level panel. Preserve tested meanings when importing; exact labels need the v1 behavior audit.

### Quick POV combobox (R03)

In Write and Instruction, the Story composer shows a compact combobox (e.g. “As Mara ▾”). Opening it lists up to three distinct eligible character viewpoints. Valid recent selections come first in recency order, with any remaining slots filled in eligible roster order. Rendering a suggested name does not change recency. The list also has a permanent **Narrator / No POV** option and **More…**. Selecting a character updates recency without duplicates. The current selection is indicated, even when no character history exists. More… opens the full eligible-character chooser with “Edit POV & agency…” for roster and arrangement changes. Narrator / No POV leaves the per-turn viewpoint and header blank and respects the story’s narration and character control settings. Selecting an option preserves the draft and applies to future turns. Past turn viewpoints remain attached to their turns. Filter stale or ineligible names against current ownership. Only author-controlled characters are eligible. Maintain keyboard navigation, Escape dismissal, accessible names and touch targets. The selected viewpoint, including Narrator / No POV, is saved in 2.1 with the next story change. Keep viewpoint recency in the unlocked session. Revise displays the latest turn’s original viewpoint in the same row. [D12, D14, M07]

### Coauthor personality [R05]

The internal model supports multiple named personality definitions and one active identity at a time. In the initial UI expose only one active editable description, with sample starting text that can replace it after deliberate selection; no list management, per-turn roulette, mixing or profile matrix. Preserve the internal capability to retain and choose other definitions later. Partner personality is distinct from prose preferences. An app default can seed a new story; editing its personality does not silently change other stories.

| Sample | Editable starting description |
| --- | --- |
| Inventive partner | Contribute concrete possibilities, take creative initiative, and be willing to leave a beat quiet. Build on the author's intent rather than constantly escalating. |
| Reflective partner | Notice subtext and emotional implications, offer thoughtful reactions, and suggest a direction when it genuinely helps. Avoid routine praise. |
| Playful partner | Be witty, curious and collaborative; use dry humor where it fits. Keep jokes out of the story when its tone calls for seriousness. |
| Serious collaborator | Be candid, measured and attentive to consequences. Challenge weak ideas constructively and offer alternatives without turning every reply into critique. |

Samples are examples, not an additional set of automatically assigned prompts. The initial UI can use a single description editor with “Use sample” to replace that description. [D07]

The same editor saves **Automatic conversation** (Quiet, Natural, Chatty) and **Automatic ideas** (Selective, Natural, Inventive) with the active description. Library defaults seed new stories and projects. The active story or project saves its own preferences in 2.1, including on ordinary sync, forks and transfer. Older records resolve to Chatty and Inventive without a rewrite. Preference updates apply at the next eligible request and fence an obsolete Post result. The workspace geometry is the same across choices.

| Shortcut (proposed) | Effect |
| --- | --- |
| Ctrl / Cmd + Enter | Submit the focused composer. Forward Story may combine the unsent Writing Coauthor draft, Revise invokes Edit, Writing Coauthor discusses alone and Brainstorm discusses. Activate Summarize directly when offered. Plain Enter remains a newline. |
| Alt + 1 / Alt + 2 | Focus Story / Coauthor where present; in Brainstorm, Coauthor / current right panel. |
| Alt + B | Switch Writing / Brainstorm without submitting or losing a draft. |
| Escape | Close a drawer or inline editor after protecting unsaved edits. |
| Ctrl / Cmd + Z | Native text undo in an editor. Never map this to story rollback. |

### Responsive and accessible

Use distinct gray Coauthor placeholders in the existing composers. Writing invites discussion or direction for the unfolding story and review of ideas. Existing-story Brainstorm invites exploration, explains automatic structured idea saves, and points to summary acceptance for sharing discussion with Writing. Ordinary generator discussion starts with **Share a premise, a character or a question…**. Drafts, accessible names and the fixed composer dimensions continue to apply in both workspaces.

Proposed desktop split: about 58/42 for Writing, 49/51 for Brainstorm; allow resizing. Switch to one visible pane when both cannot retain practical reading widths, not merely at one device label. On phones, preserve pane drafts across tabs and show an unread Coauthor marker without automatic navigation.

Provide touch targets at least 44 CSS pixels in the implemented phone layout; visual mockups do not prove that criterion. Every action is keyboard reachable, focused clearly, and named for screen readers. Status is not conveyed by color alone. At 200% zoom, drawers and composers remain usable. Keyboard-shortened viewport: when the on-screen keyboard opens, hide top header, workspace tabs, pane title and other nonessential chrome; keep only the active scroller and bottom composer with submit and essential viewpoint/write/instruction controls. Restore chrome and reading position when the keyboard closes; no remount or draft loss. Use actual visual viewport/keyboard signals where supported, not a fixed width/height guess alone; landscape and ordinary short desktop windows must not be mistaken for an open phone keyboard. Respect safe-area insets. Real installed-PWA and physical keyboard behavior require device testing. Both dark and light modes must work. [M04, M05]

The proposal attachment uses the existing composer tools row. Remembered detail groups and coverage controls scroll in the transcript or review dialog. Material editor actions are scoped to the focused field, including Ctrl/Cmd+Enter. Privacy lock clears the unlocked editor and performs the normal device checkpoint attempt.

### Stable vertical geometry (final owner amendment; mandatory)

Revise shares the Story toolbar, textarea and action row. The row holds **direct edit**, **Remove**, **Retry** and **Edit**. During Narrative, **Cancel** takes the Remove slot and the other revision actions are disabled. Keep the single row reachable on narrow and keyboard-shortened viewports.

At a fixed available viewport and zoom, the app shell, header, pane headings, mobile navigation, reading scrollers, composer docks, input boxes, tool rows and submit controls must retain their vertical positions and dimensions across app-state changes. This is a product requirement, not merely a styling preference. No conditional banners/rows or auto-growing editors that push the reading area up or down. Use fixed-height composer rows and a scrollable draft editor; size for the longest supported label (Discuss and continue / Narrator / No POV), and keep slot heights unchanged across focus, typing, draft presence, mode changes, view selection, streaming, save/sync states, errors, retries, compaction, acceptance/rejection, summary refresh and proposal arrival. Use the existing status slot or overlays/popovers that do not reflow the shell. Inline cards and narrative text may naturally expand within their reading scroller; they must not resize that scroller or move the composer. Scroll Story and the two Coauthor transcripts independently as new content arrives. Ideas and Memory retain their reading positions. Switching between the two mobile writing tabs must preserve the same chrome and dock geometry at a given viewport. The combined button label alone conveys an unsent Coauthor draft; never add an extra pending-discussion row or shortcut.

Actual available viewport changes (device rotation, window resize, zoom, and opening/closing the physical on-screen keyboard) are responsive-layout boundaries, not app-state exceptions. Preserve the earlier owner requirement to hide nonessential chrome with the keyboard open; within either keyboard state the geometry must be stable. Do not infer keyboard opening from focus alone. If a genuinely small viewport requires a more compact arrangement, choose it from the available viewport, not the text length or operational status. Dialogs and panels should overlay the existing shell or use their own independently scrolling view rather than push its vertical regions.

Settings also retain lock/privacy, provider credentials, Drive connection and import/export. Advanced generation parameters live in the shared connection form. [D07, M01–M04]

<a id="s10"></a>
## S10 — Storage: five independent responsibilities

The stream numbers are design vocabulary. They should not be the writer’s everyday UI.

| Stream | Durable contents | Local / remote |
| --- | --- | --- |
| 1 · Globals & library | Settings (including encrypted provider keys), titles, stable story/project metadata and opaque stream locators. | RAM while unlocked, one durable local snapshot and whole immutable remote publications. |
| 2.1 · Story source | Story, Writing and Brainstorm discussions with stable epoch markers, accepted Brainstorm summary snapshots, saved ideas (including admitted Brainstorm ideas), foundation, explicit facts/corrections, story settings and author action receipts. | Encrypted durable source; stable packs and grouped changes; synced. |
| 2.2 · Derived memory | Automatic facts, scene/lifetime interpretation, useful extracted fields, regenerable floating Brainstorm summary candidates and other automatic summaries, completed coverage. | Encrypted, replaceable, independently synced; never required to save writing. |
| 2.3 · Diagnostics | AI request and response chains, plus a separate Sync diagnostics history for sync and storage observations. | Separate bounded current-session RAM buffers, with explicit copy and export. Neither syncs. |
| 3 · Activity overrides | Optional recent update/open times, current-open hint and pending automatic memory rebuilds keyed by opaque story/project identity. | Tiny replaceable whole snapshot. Loss can affect ordering and interrupt derived rebuilds. |

### Release environments and portable data

The default release retains its existing local database, writer lease, Drive namespace and authenticated encryption format. A secondary build has its own local vault, writer lease, Drive discovery namespace and installed offline shell. Same-origin deployments provide logical separation. The OAuth origin and encryption wire format are shared.

A deliberate local library copy requires compatible storage and portable formats, authenticates both existing vaults and creates a fresh destination identity. It carries saved source and compatible Memory while keeping destination AI credentials. The copy starts disconnected from Drive and leaves both remote histories intact. Replacement is atomic and requires an encrypted recovery backup when the destination contains saved writing.

### Author source versus “manual”

A saved AI-authored passage belongs in 2.1 because it is retained story. An accepted proposal and a valid immediately saved structured Brainstorm idea also belong there. A generated unaccepted floating summary is replaceable; user-edited unaccepted summary text is a local draft until accepted. The distinction is authority and recoverability, not whether a person or a model typed the bytes. Deleting 2.2 must never delete a deliberate author choice.

### RAM is not the only durable copy

Streams 1 and 3 are materialized objects in memory, not collections of per-field revision records. Stream 1 still needs an encrypted local snapshot for offline reopen, crashes and pending sync. A single small record in IndexedDB is acceptable; the requirement is no historical per-entry churn. Stream 3 can have a best-effort local snapshot or be lost entirely.

Encryption headers, local recovery records and the durable sync outbox are infrastructure. Author saves and their publication obligations commit in the same local transaction. The outbox can grow within the browser-granted storage quota. Pending author publications, uncertain receipts and the packs they reference are protected from automatic eviction. The app requests persistent storage where supported. Quota failure leaves existing durable data intact, reports the failed save and keeps recoverable input available where possible. Session diagnostics carry no publication authority.

The save error offers **Back up saved writing…** when the browser rejects a write for quota. Report that failure separately from estimated low space. The device-only encrypted backup reads the saved, readable story and memory data without flushing edits, writing to the vault or fetching uncached data from Drive. **Copy unsaved input…** makes retained text available separately and keeps the edit available for retry.

A plaintext story or library export includes the selected source and one compact 2.2 snapshot. Custom writing instructions are omitted from plaintext exports and included in encrypted backups. Backups that contain these instructions use encrypted format version 3 or later. Encrypted formats 5 and later carry saved Narrative style. Plain exports omit it. Files with discussion deletion or attachment metadata use JSON format 3 or encrypted backup format 6. Those formats preserve the identity of intentionally retired discussion and Posts without the discarded message bodies. Planning provenance, grouped reviews and summary coverage use JSON format 4 or encrypted backup format 7. Story Builder topic and character evidence, provisional details, guarded document versions and titled supplement receipts use JSON format 5 or encrypted backup format 8. The working review and its unapproved results stay out of portable files. Source streams carrying these fields use protected head format 3 so older readers cannot reinterpret attached critique as ordinary planning. The app checks the portable storage contract before copying a beta vault to an older main app. Files carrying scene or timing authority, Director instructions or new scene Memory use JSON format 2 or encrypted backup format 4. Earlier readers reject these files before import. Catalog heads with filing and story heads with the new authority fields authenticate the newer record format, so older app versions cannot silently write back a truncated reading. Upgrade other editing devices before using the new fields. Keep memory linked to retained passage versions, including completed coverage, changes and retirements needed for source edits, scene boundaries, idea fulfillment, extracted foundation fields and saved Brainstorm summaries. Drop incompatible batches and device rebuild state. Import remaps linked identities and commits the new library entry, source and memory together. Pending groups survive eligible forks, backups and Memory rebuilds. Source-owned decisions take precedence over an older derived group. Plain prose excludes marker metadata. Older exports can restore the source they contain. Device drafts, credentials and diagnostics stay out of portable exports. Vault and backup creation accept any nonempty passphrase with matching confirmation.

The beta gate offers direct local vault copies. A copy from main to beta includes the saved main API keys under the beta passphrase. The review lists stories and generators whose source or known saved Memory is missing locally. The writer can confirm a copy of the available items. Custom endpoint approval is local to each vault. A copy from beta to main transfers the library while retaining main’s complete settings, or uses defaults for a new main vault. The back-copy verifies that the served main release can read the library. Clearing local beta requires confirmation and a writer lock. It clears the selected beta vault and its local drafts by identity.

> Each durable stream has its own lifecycle. Streams 1 and 3 use small whole snapshots. Stream 2.1 is rarely compacted. Stream 2.2 uses batched changes and tombstones before consolidation. Stream 2.3 history is disposable. There is no whole-vault compaction.

The library can render from 1 plus optional 3 without opening story bodies. Opening one story loads its 2.1 first, then compatible 2.2. Unrelated stories are not decrypted, validated, packed or processed in this path.

<a id="s11"></a>
## S11 — Small globals & the disposable activity overlay

Both streams use self-contained snapshots. Stream 3 can discard a preceding disposable snapshot. Stream 1 retains immutable publications for concurrency recovery.

### Stream 1

Save settings and catalog changes as one self-contained object. A plaintext structural envelope may expose format, opaque IDs and generations; titles, descriptions, preferences and sensitive values remain encrypted. Authenticate authority-bearing structure with its content. Do not introduce field-level journals or a Merkle tree to optimize a small object.

### Stream 3

Use it for pending automatic memory rebuilds and compatibility with earlier activity overrides. Story or generator changes update the session’s library order. The next catalog save includes the latest edit time. Each pending rebuild uses a story ID and an opaque rebuild ID. Store completed coverage with its rebuild ID in 2.2. Do not store sole story locators, authoritative heads, deletion fences, pending uploads or indispensable conflict state here. Proposed target: roughly 4 KiB for ordinary libraries. Bound it by evicting older cosmetic entries, rather than forcing frequent stream-1 writes as the library grows.

The default for 3 is plaintext opaque IDs plus timestamps, with strict parsing and size limits. Any later sensitive field must be encrypted or moved elsewhere. Timing and object relationships still expose limited metadata; losing or ignoring the object can affect ordering, never story recovery. Plaintext timestamps cannot authorize deletion or select an authoritative story branch.

### Flattening 3 into 1

| Step | Rule |
| --- | --- |
| Capture | When a real stream-1 change is being saved, capture the current applicable overlay and its entry stamps. |
| Fold | Write the whole updated stream-1 snapshot with those activity values included. |
| Clear only what was covered | After successful local durable publication, remove only entries whose stamp still matches the captured value. A later activity update survives. |
| Remote settlement | Upload current whole objects independently. A crash or remote race may leave duplicate or stale cosmetic values, never missing author data. |

Clock timestamps are for display and approximate ordering, not conflict authority. A new phone update arriving while the desktop folds its earlier overlay must not be cleared solely because it concerns the same story. The optional per-entry stamp distinguishes those updates. Stream-3 races can still lose cosmetics by design.

Drive supports updating an existing file’s content [G1]. B02 uses the immutable publication strategy in S14 for stream 1. Encrypting a globals snapshot requires correct nonce management and authenticated structure, and leaves story packs untouched [C1].

<a id="s12"></a>
## S12 — Stable author packs & replaceable memory

Grow storage with retained writing—not with every retry, interim candidate or worker state transition.

### 2.1: durable source

Custom writing instructions save through the encrypted source journal and its ordinary guarded publication. Preserve the exact nonblank text and remove whitespace-only text on Save. An unchanged save is a no-op. Reject a save over a changed instructions baseline and preserve unrelated source edits. A style change leaves Brief and Memory coverage intact. Fork, Save as and in-place edits preserve the field. New stories, independent card imports and generator-to-story creation start without instructions. The local vault copy compatibility marker includes this source and settings contract.

Background, accepted Brief, author corrections and their revisions live in encrypted 2.1 with the Foundation. Copies and portable exports preserve source order and remap references into independent identities. Earlier files without these fields open with empty Background. Ordinary Brief analysis and unaccepted Brief candidates stay in the unlocked session. Rebuilding 2.2 preserves the accepted author material.

Source preparation keeps one collection and its current evidence, checkpoints and candidate encrypted on the device, scoped to the generator and vault. They are excluded from Drive, story and generator copies, normal exports and backups, and cross-installation vault copies. Lock and navigation stop active work. A new collection revision clears the earlier local analysis. Removing the collection leaves accepted Background intact. Vault replacement or deletion clears its local attachments. Reviewed distilled text and direction use the existing portable formats and independent story copies.

Keep sealed older packs stable. Collect new author-visible objects and logical edits into bounded deltas or a small tail, rather than uploading one file per fact or keystroke. An edit changes the affected logical material; it does not force re-encryption of all prior story text. Logical deltas are applied before encryption, not calculated from ciphertext.

Use tombstones for author deletions and retain the recovery needed for ordinary undo/rollback. Compact this stream only when the accumulated edit/tombstone chain causes meaningful space or load cost. There is no routine whole-history compaction timer. A pack size is an engineering choice to measure, not a new user preference.

### 2.2: derived interpretation

Coalesce fact and lifecycle changes per admitted batch. Use tombstones and delayed consolidation; skip writes for exact no-ops apart from lightweight completed coverage. Never persist every extraction candidate, retry or partial response. A bounded current snapshot plus deltas is the starting design; test snapshot replacement when the memory state is small enough.

### Safe consolidation

Create and verify the replacement state for this stream, publish its checkpoint, then reclaim obsolete packs only when reachable author data and accepted offline edits are protected. A stale client below the retention floor must reload a compatible checkpoint and preserve its own unsynced edits before merging. It cannot resurrect tombstoned content simply by replaying an old snapshot.

2.2 consolidation must never interrupt, pause, fence or block foreground writing, Coauthor, editing or navigation. Stage and verify asynchronously, yield CPU and storage work to foreground interaction, and defer/rebase the tiny publication step if necessary; an interruption leaves the old usable state or a missing derived stream. No user-facing optimizing toast, progress, modal or status for 2.2; observation belongs only in diagnostics. A 2.1 compaction is rare and cannot discard unverified author data. Stage without blocking; at the brief verified switch, show a momentary “Optimizing story storage” status in an existing fixed-size status slot or non-reflowing overlay, not a new row, persistent dashboard or lengthy freeze. Defer the switch if it cannot remain brief or would endanger an in-flight action. Neither changes the vault identity, requires every story to be open, or waits for unrelated Coauthor drafts.

### Local drafts and interrupted generation

Foundation and Opening edits follow the existing device draft recovery preference. Paused typing can update encrypted local recovery. Explicit Save is the only editor action that publishes the authored field or triggers its normal downstream work. A device-only edit is excluded from requests, sync, backups, exports, and story creation. Recovery checks the saved base of each field independently. Turning recovery off clears device checkpoints while the current unlocked edit remains available.

Write, Instruction, both Coauthor composers and revision text have independent buffers. **Settings → This device** defaults to encrypted recovery for up to 20 recently edited items and resuming the last available item. The two settings can be disabled independently. A writer lease is required. Recovery is local and excludes the private Edit sequence. Stale forward or revision text requires review before reuse. Turning recovery off clears its encrypted copies and preserves ordinary submitted recovery. The resume hint uses opaque identity and workspace, and only opens locally available compatible material without pending submitted recovery. Choosing Library clears the hint.

Submitted retry captures, useful partial narrative output and **Recover removed turn** use bounded encrypted device-local records. Rolled-back passages and superseded reactions stay in the unlocked session. Only deliberately retained source and necessary deletion metadata sync. When a reply is retained, move it into the durable source transaction and clear the superseded draft. After reload, resubmission of an interrupted request requires an explicit retry.

The Revise selection, last forward mode and revision instructions are local to the story. Revision instructions target an exact logical turn and version. Review is required before reusing instructions on a different version. Forward and revision retry captures are independent. Repeating the same failed revision intent reuses its operation ID while the captured request remains applicable (S07). Durable replacement clears its captured instructions and preserves newer text. Recovery for Remove is device-local and excluded from transfers, as are the revision draft and its retry capture.

> No-change activity should be nearly silent: reading, opening a panel, an idle worker and viewing diagnostics do not create author revisions or remote writes. Opening a story may change stream 3 and resume pending 2.2 work, not 2.1. Stable packs should remain byte-identical across unrelated edits.

Whole-vault export or explicit storage repair can enumerate streams. Ordinary startup, editing, memory maintenance and compaction cannot.

<a id="s13"></a>
## S13 — Selective sync: the ordinary path

Local durable save first. Replicate changed streams; do not make the user wait for an account-wide ceremony.

### Opening and writing

| Action | Network and local work |
| --- | --- |
| Unlock / show library | Read local 1 and optional 3. After automatic Drive reconnection, drain existing pending publications, verify uncertain receipts and refresh relevant metadata, settings and catalog. A clean unlock with unchanged remote state makes no remote mutations. |
| Open a story or generator | Read cached 2.1 immediately or fetch it. Opening itself makes no catalog, activity or source change. Fetch compatible 2.2 separately and resume eligible pending memory work if needed. |
| Write / discuss / accept a change | Commit affected 2.1 locally. Queue only its changed objects. Update library recency in the unlocked session. |
| Background memory batch | Commit and sync that story’s 2.2 independently. No settings rewrite and no 2.1 sync unless author data really changed. |
| Export all / explicit repair | Show scope and progress. A full export can fetch uncached source and memory streams from connected Drive. A device-only recovery backup reads the saved local library, sources and memory. |

### One transport, stream-specific policies

Use one sync mechanism with independent dirty state and outcomes per stream. It knows object identities, checksums, generation/branch, pending publication and completion; it does not revalidate an entire vault graph. Google Drive change tokens support incremental discovery, including a scoped changes listing [G2, G3]. Changed metadata does not require downloading all referenced media.

Apply the contiguous pending-save rule in S04. Debounce local saves and merge consecutive, unattempted publications for the exact same stream instance while preserving interleaving. Local durability is independent of Drive. A dirty reconnect can publish work already saved on the device and reconcile independent changes. Preserve divergent versions for author review. Publishing pending closed-story work uses its saved encrypted records. Unlock leaves unrelated story bodies alone and creates no gratuitous revisions or whole-vault maintenance. Opening a story schedules its activity update and eligible derived work. It does not create a source revision or implicitly flush unrelated source changes. Retries remain bounded and writing stays available offline. Active-page sync is the baseline.

When a remote version cannot be installed safely, retain one refresh intent for its stream. Resume after the relevant author save or foreground request settles, or after a blocking publication is reconciled. Keep drafts and active streams intact and protect unsaved edits. Ordinary progress through other streams continues.

### Honest states

Use the fixed status surfaces to distinguish local save, pending upload, pending remote refresh, syncing, uncertain publication, conflict review and synced. A known deferred remote update stays pending until applied or reconciled. During the unlocked session, a failed remote refresh stays unresolved for its own stream until that stream is successfully rechecked. This includes failures while opening an uncached story and across reconnect. A deferred recheck or an unrelated upload does not clear that failure. Recheck on relevant open, sync or reconnect triggers and through the existing deferred-refresh path when safe. Do not poll or refresh failed unrelated streams after an ordinary save. Missing authorization prompts reconnection. A missing derived stream carries no author-data conflict.

A remote timeout leaves the publication uncertain. Retain its exact identity and reproducible sealed body until safely reconciled. Verify that specific publication before retrying. Other streams continue independently. Catalog and author history currently use immutable publications. Measure their growth separately before proposing stream-specific retention. Historical author publications and their packs stay recoverable.

Sync can process durable queued work independently of a failed editor save if its local receipt transactions can commit. When quota prevents saving a new receipt, do not dispatch that upload. When quota prevents recording reconciliation, retain the attempted receipt for a later exact recheck. Report the local storage blocker and allow another sync after space is available.

> Normal sync must not require stream 3 to exist. Catalog locators and per-story authenticated metadata provide recovery and discovery. Stream 3 is an optional accelerator for library ordering, never the last remaining map to saved writing.

Google appDataFolder is an available application-data space with its own access scope [G4]. V2 must use a separate namespace and must never enumerate-and-delete v1 objects as part of normal repair.

<a id="s14"></a>
## S14 — Concurrency, conflicts & remote deletion

A simpler protocol must still preserve author data. This is the main storage engineering question, not an excuse to retain v1’s entire sync graph.

| Stream | Conflict policy |
| --- | --- |
| 1 · Settings / catalog | Merge independent changes from a known base. Preserve colliding author values and catalog entries. Do not use blind last-writer-wins for story existence or settings. |
| 2.1 · Author source | Apply nonconflicting edits deterministically where safe; preserve divergent story versions. Never ask a model to choose the “correct” author text. |
| 2.2 · Interpretation | Use only a source-compatible result. Ignore or rebuild incompatible state; no author-facing merge ceremony. |
| 3 · Activity | Best-effort merge or whole replacement; stale or lost ordering is acceptable. |
| 2.3 · Diagnostics | No remote conflict; it is local session state. |

### Immutable author publications [R06 / B02]

The public binary update API [G1] does not establish reliable compare-and-replace for concurrent authors. The owner provisionally accepts one immutable full catalog snapshot per publication, with its pre-generated file ID and sealed body saved before dispatch. Multiple versions can coexist and reconcile from their authenticated ancestry. Stream 2.1 uses the same publication protocol with references to stable older packs. Evaluate metadata traffic, storage growth and ordinary two-device behavior before changing retention or publication strategy.

### User-facing author conflict

Show “Two versions were saved” for the affected story. Default to keeping both and continuing the selected version; the alternate is independently recoverable. A careful difference view can help, but resolving one story must not fork or block every story. Unresolved remote publication need not prevent a new local branch from being saved. [D09]

### Deletion and stale devices

Deletion is durable author intent in the relevant source/catalog metadata, not a disposable activity override. Keep a retention checkpoint or equivalent deletion fence so an old offline device cannot recreate the deleted entity accidentally. Reclaim remote packs only after authoritative replacement and unsynced-edit rules are satisfied.

**Remove from library** in the story and generator menus asks for confirmation. The catalog hides the entry when the removal is saved locally and on other devices when they sync. Saved source data stays in storage with no automatic purge deadline. With Drive connected, **Settings → Drive & data → Recover removed stories** can recover it as an independent copy.

The same list offers **Purge from Drive** for one item and **Purge all** for the removed items shown when the action is opened. After confirmation, the app verifies the purge request in the encrypted Drive catalog, deletes the selected items’ Drive source versions and automatic memory, and checks both streams for each item. Completed items disappear from Settings. If interrupted, unfinished items remain available for retry. Device copies and exported backups remain. The encrypted catalog keeps the removal and purge record, and updated clients check it before sending queued story uploads. An older build or upload already in flight can still race the purge.

> A two-device failure test is required before trusting sync with real data: preserve every authored version through a collision, network interruption and restart. “It worked sequentially” does not establish safe whole-object replacement.

Local multi-tab ownership can reuse a small proven writer guard. Losing the local writer role makes that instance read-only without discarding its draft; it must not become a global remote lease protocol.

<a id="s15"></a>
## S15 — Security, lock & credentials

Keep proven security boundaries; remove operational churn, not protection for private writing.

### Encryption boundary

Reuse and test the proven key-derivation, authenticated-encryption and unlock primitives where they fit cleanly. Do not invent a new cryptographic scheme to make the rewrite self-contained. Sensitive values and author/derived story bodies remain encrypted at rest locally and remotely. Plain structural headers use opaque identifiers, and authority-bearing structure is authenticated with its content.

AES-GCM supports authenticated additional data [C1]. The concrete implementation must maintain nonce uniqueness for each key, including whole-object overwrites and retries. Reusing an object ID is not permission to reuse an encryption nonce. Tampered or mismatched authoritative data is rejected rather than rendered or merged as valid.

### Idle lock

Keep idle lock. On lock, stop new work, fence late responses, cancel active requests where possible, clear session buffers and drop 2.3. Remote sync failure must not prevent privacy lock. Report any failed local recovery save without exposing its content.

Browser JavaScript cannot promise physical erasure of every historical memory copy. The app should release references, stop workers, clear visible content and avoid retaining secrets in closures or logs; it should not advertise forensic zeroization. Partial network cancellation likewise cannot guarantee that a provider stopped processing or billing.

### Credentials [R07]

Provider API keys and active model settings are synced as sensitive encrypted contents of stream 1. Only an unlocked vault may decrypt and use them. Exclude keys and endpoint approvals from story/project exports, encrypted library backups and diagnostics. Drive login is device-local and uses its own authorization. Stream-1 conflicts preserve the Custom endpoint and key as one binding. Settings Save and stream-1 conflict resolution keep the active model, its parameters, effective prompt fields and recommendation intent together. An active Custom selection also carries its binding. Named provider keys and unrelated preferences merge independently. Invalid drafts and credential removal cannot move a draft prompt onto a retained model. Conflict labels omit values. Earlier clients can discard a Custom configuration on save. An incomplete or malformed connection requires repair before use.

Custom accepts unambiguous absolute HTTPS URLs with no user information, query or fragment. The app preserves the base path and non-default port, canonicalizes a terminal Chat Completions suffix and displays the exact POST destination before consent. A path, port or host change requires a new key and approval. Each browser origin and local vault holds one separate device-local grant for the saved endpoint. Sync and backup restore never confer approval. Explicit approval of an unsaved draft permits only the deliberate synthetic Test and becomes persistent when that draft is saved. Revocation and changes to the committed binding cancel dependent work and fence late results. Automatic maintenance may resume when the saved configuration becomes usable. Foreground work requires the ordinary explicit author action.

AI requests go directly from the browser page to the chosen HTTPS endpoint, with bearer authentication and no cookies, redirects, referrer or request caching. Custom providers must support Chat Completions and browser CORS for POST with Authorization and Content-Type. Hosting permits HTTPS connections in `connect-src`. The Custom approval is application-level consent. The browser’s policy still permits HTTPS connections by scripts running in the page.

On unlock, a vault with completed Drive setup can reuse an unexpired token encrypted in the browser’s local vault, including after app relaunch. The unlocked vault verifies access to its saved Drive header before syncing. If there is no usable token, unlock attempts one prompt-free authorization. Returning to an unlocked app can retry a failed connection with the saved credential. The header uses the existing sync status slot for connection errors and **Connect**. That action opens Google account selection from the author’s click. **Disconnect this device** clears the saved token and pauses automatic reconnection until the author connects again. The pause is device-local, and local writing remains available throughout.

### Remote privacy and rendered content

Send only the selected story/project’s necessary context to its chosen AI provider. Explain that AI requests disclose that supplied material to the provider; vault encryption is not a promise that the provider cannot read its input. No diagnostics telemetry, remote analytics or automatic uploads of request logs are part of this design.

Showcase cards use small, local title-card images. The app makes no video service requests before an explicit Play or outbound YouTube link. Play discloses the connection and opens the selected public video on the privacy-enhanced YouTube embedding origin. Send an origin-only referrer and the public video identifier, with no story paths or content, vault data or credentials. Remove the iframe when its surface closes or the vault locks. Display an offline message and provide a direct watch link for unavailable players. Video media stays outside the application and its service-worker cache.

Discover offers three optional guided demos before the video collection, with direct links from Guide contents and relevant chapters. Write together illustrates discussion, disagreement, explicit direction and activation of a saved idea. Start with one line illustrates saving a fact, sketching a character, editing a reply into the first Background passage, revising the opening and using the character’s history in Writing without importing material. Start with background illustrates reviewing source material and carrying a plan into Writing. Both Story Builder demos show separate Foundation and Opening decisions and independent story creation. Each replay labels scripted material and keeps its own timeline and viewpoint. Links open in a separate tab and preserve the current app session. The Guide's text remains available offline.

The demos are independent static pages with their own HTML, CSS and JavaScript. Each release serves them under its own app path. They run without a vault, provider, account, analytics or persistent state. The application neither requests nor precaches demo assets. Demo exits return to the current release channel. Visual and feature differences over time are acceptable.

Render model and author content as inert text or a tightly controlled presentation subset. Do not execute scripts, HTML actions or arbitrary tool instructions from narrative/Coauthor output. The permitted action vocabulary is application-defined and targets only the current project’s authorized objects.

> Security hard gates: no credential leakage; no silent author-data loss; no stale response rewriting current authority; no cross-vault/namespace writes; no unauthenticated authoritative content. Model literary scores are not security gates.

<a id="s16"></a>
## S16 — Diagnostics belong to the action

Explain the smallest causal chain needed to understand what happened. Do not turn observation into another synced data model.

### Bounded session buffers

2.3 has two independent memory-bounded buffers. Ordinary **Diagnostics** contains author actions, AI communications and local admission, including automatic memory interpretation. Protect active operations and the latest retained narrative chain from ordinary background eviction within explicit caps. All records clear on lock, close or session loss unless explicitly exported.

| Chain stage | Useful evidence |
| --- | --- |
| Before | Source revisions, relevant supplied excerpts, coverage and selected provider/model. |
| Request | Material visible prompt and structured contract; credentials and authorization headers removed at capture. |
| Response | Actual visible text or structured candidate, including malformed output. Do not capture hidden reasoning traces. |
| Local behavior | Parse/validation result, operation IDs, currentness checks, accepted/rejected patch and reason. |
| After | Persisted source/derived revisions and the next request when the effect propagates. |

### Copy options

“Copy redacted” is the default. It retains safe operation categories, timings, counts, correlated opaque aliases and structural outcomes, while removing story, discussion, foundation, facts, ideas and their echoes in prompts or errors. Use an allowlist, not only a few regular expressions over an arbitrary log.

**Copy with content** immediately copies material requests, visible responses and source excerpts to the clipboard. Both copy options work on the current action or on multiple visible actions chosen with **Select**. Changing the action-type filter clears the selections and copy status. Select mode stays active, with copying disabled until the author selects a visible action. The content copy excludes passwords, keys, tokens, authorization headers and hidden reasoning. The toolbar identifies the private material included by the content option.

Edits with earlier alternatives use the same session Diagnostics capture as other AI actions. Their incomplete prose stays out of encrypted device recovery.

### Request estimate and observed usage

**Preview estimate** uses current context selection and shows categories, approximate sizes and omissions. It does not dispatch, save, or use up a pending direction or schedule. **Sent request** retains the ordinary captured action detail. Provider elapsed is measured from dispatch through the transport result or cancellation. For visible narrative, first text uses the same start. Action elapsed includes the local result for instrumented actions. Throughput uses reported output tokens per provider second with positive elapsed time.

Usage totals count observed provider attempts and show reported sample coverage, including actual reported zeros. The device may keep compact per-task numeric totals when the same item's ordinary encrypted recovery record already needs a save. Pending observations can be lost on lock. Counts never schedule a write, sync, or enter a story export. Each actual completion dispatch has its own entry with request metadata and its local outcome. Creative, analysis and Situation marker traces include credential-redacted messages and the available visible response, including malformed responses. This includes repair, background passes, instruction review and connection tests with unsaved settings. A marker trace shows the supplied preceding ending, current passage and native position references, with candidate titles, validation failures and committed or provisional outcomes. Author review records include the original, selected, accepted and rejected references, any adjustment and the confirmation, dismissal or Undo result. Local review has no provider request, response or usage. The viewer shows these details and Copy with content includes them. Copy redacted keeps assessment counts and outcomes while omitting candidate content and review details. Tests have independent usage totals.

### Integrated entry points

Turn actions open the relevant narrative/Coauthor chain. An accepted card links to its proposal and saved delta. Display “not captured / evicted” when original evidence is unavailable.

Post Diagnostics records the dispatch-time visibility threshold and bypass, supplied and effective importance with recovery provenance, actual local routing, overall and scoped idea opportunities, type mappings, and retained exchange coverage. The action view shows the threshold and effective importance on the same 0–5 ordinal scale, from `none` to `critical`. It shows when an unshown observation is available, captured, consumed or expired. Content-bearing detail includes the actual provider reply. Redacted copies keep only safe participation metadata. These observations stay in ordinary Diagnostics and are separate from the transient narrative context itself. Situation Diagnostics groups separate marker and Coauthor trace IDs with the retained operation. It records the marker dispatch, elapsed time, provider-reported usage and cost, available, sent, invalid, accepted and pending counts, and skip, admission and save outcomes. It distinguishes transport and parse failure, continuation, pending review, supersession and failed saves. Author review and Undo appear as local dispositions without provider usage. Marker traces keep counts and status without storing raw fiction. Timing recovery records the proposal index and a fixed outcome. Redacted reports include these fields without story text, plan names or provider-supplied IDs.

The Situation attempt reports waiting-idea eligible and sent counts, budget exclusions, omitted earlier history, timing-only dispatch, and the outcome for each supplied row. An omission, explicit waiting, uncertain result, invalid evidence and failed local save are distinct. Director proposal issues identify the field and position using fixed reasons. Opportunity actions record their local result. Narrative records how many ready opportunities it included and used. Private-content capture contains the sanitized request and response. Redacted timing and Director outcomes contain counts and fixed labels.

### Sync diagnostics · B02 amendment

**Sync diagnostics** follows **Diagnostics** in the app menu and is available from **Settings → Drive & data**. Sync and stream-maintenance attention links select the relevant event or stream, with a fallback when the event has been evicted. The existing Settings surface owns sync and conflict-resolution actions. The fixed workspace dialog contains connection, pending work, observed transfers and affected stream counts. Scope and result filters narrow the displayed stream groups and event log. Desktop shows streams, events and causal details together. Phones show Streams and Event log tabs with an event-detail overlay. Both inherit the app theme and preserve the underlying workspace geometry and reading position.

Capture all sync scheduling, discovery, transport, payload authentication, local apply, queue and receipt, retry, reconciliation, and stream maintenance evidence in the dedicated session buffer. This includes syncing 2.2, discarding less compatible remote memory, source optimization and pack reclamation. These events never use ordinary Diagnostics retention, counters, filters or exports. A local source admission can independently create an outbox event. Keep the evidence chronological and retain causal correlation through uncertain publication and retry. Use fixed reason categories and measured counts, with uncertainty when the browser cannot measure an interrupted transfer.

Show streams 1 and 3 once per vault and 2.1/2.2 per known story or project. Display locally observed revisions or generations, last verified or acknowledged remote revisions or safe branch aliases, verification times, queued and uncertain work, conflicts, and cache counts or bytes when available. Stream 3 acknowledgments are best-effort. Treat unopened, unchecked, missing, stale, offline and uncertain states explicitly. An old receipt describes prior evidence. The current projection uses existing operational metadata and normal engine observations. Opening, filtering, copying, exporting and closing the screen do not contact Drive, read or write storage, open closed stories or enqueue work.

**Local sync storage** shows the logical outbox size, queued and uncertain counts, unique protected pack count and measured bytes, and the oldest pending change when recorded. Pack bytes already belong to author storage. Display origin-wide estimates of browser storage usage, quota and available capacity. Show the browser's persistence status and indicate uncovered or unknown measurements. Large queues and low available space use a non-reflowing notice. Quota pressure never triggers automatic deletion of pending author data.

The Sync diagnostics report uses only allowlisted fields, finite values and session aliases. Copy and Download JSON include the filters, scoped current status, history/eviction counts and available context of the selected causal chain. Story titles are visible only in the local UI. Both session histories and their counters clear at lock and reject late observations. Store no diagnostic data in the vault, outbox, backups or remote objects.

> Persist only operational facts needed to protect author data elsewhere: a pending upload receipt or recoverable draft is not a diagnostic. It survives locally as small infrastructure; the verbose request/response history does not.

Illustrative counts in D08 are synthetic UI examples, not measured performance. The eventual action trace must separate model behavior, transport, local admission, persisted state and downstream effects. [D08]

<a id="s17"></a>
## S17 — Acceptance: common-path journeys first

Test the behavior a writer experiences, and distinguish mechanical correctness from writing quality.

| ID | Representative check | What must be observed |
| --- | --- | --- |
| A01 | Write → Post → discuss → write | Stable streamed story, distinct drafts, accepted direction reaches the next actual request. Combined submission saves discussion first with no standalone reply; Discuss alone never sends the story. |
| A02 | Idea and foundation cards | Now/Later semantics, visible delta, rejection/no-op, same object in chat and Brainstorm. |
| A03 | Rapid foundation edits, out-of-order calls | Debounce edits; cancel/fence old extraction; newest raw document reaches the next request; earlier result cannot overwrite later admission. |
| A04 | Revise / edit / remove / rollback / fork | Edit and Retry replace one exact version and preserve its input, viewpoint and independent drafts. Remove and local restore carry exact related discussion alongside the turn. Accepted decisions survive. Forks are independent. Turn 12 stays protected until forward turn 13 is admitted and locally saved. |
| A05 | Delete or corrupt 2.2 | Writing and source save still work; continuity limitation is honest; rebuild respects corrections. |
| A06 | Navigate, then reload or lock with a draft | Drafts survive navigation within the unlocked session. Lock clears plaintext session text. Device recovery restores applicable encrypted device drafts after unlock. Resuming an available item sends no model request. Unknown sends require explicit retry. |
| A07 | Clean and dirty unlock / open one of many stories | Clean reconnect produces zero remote mutations. Dirty reconnect drains existing obligations, verifies exact receipts and preserves divergence without opening unrelated bodies. Opening one story reads its 2.1 and may update 3 and eligible 2.2. |
| A08 | Two devices / stale phone | Colliding author versions preserved; no resurrection after tombstone retirement; cosmetic loss stays cosmetic. |
| A09 | Pack and stream isolation | Unchanged sealed packs remain unchanged; silent nonblocking 2.2 consolidation; rare 2.1 switch has momentary status. |
| A10 | Diagnostics export | Content omitted in redacted output; credentials absent in both; buffer clears and stays bounded. |
| A11 | Reuse a new-story project | Multiple creations are independent; original project remains; no model call just to create or reopen. |
| A12 | Desktop / phone / PWA | Light/dark parity, eligible viewpoint combobox with recency and roster fill, permanent Narrator / No POV and More dialog, header/tabs gone with keyboard, reachable composer, no draft loss, focus restored. |
| A13 | Brainstorm → Writing → Brainstorm | Epoch markers link exact retained turns; new turn creates marker; rollback marks deleted, nonclickable, even if ordinal reused. Latest story is supplied with older epochs labelled historical; working discussion persists. Unaccepted discussion excluded from Writing; accepted summary injected chronologically and supplied to Coauthor. |
| A14 | Contiguous save coalescing | Exact two S04 queue examples, different story keys, in-flight fence, merge/delete ordering, debounce max wait and flush; no dropped change. |
| A15 | Provider portability | Encrypted provider key available on second unlocked device; separate Drive login; no secret in logs or exports. |
| A16 | Internal model/personality seams | Single visible model and active personality; resolver accepts distinct internal role identities in tests; personality data supports multiple definitions, one active. |
| A17 | Summary and idea lifecycle | Explicit summary generation, cancellation and source fences, one floating candidate, immutable accepted snapshot, and newer discussion detected by chronology. The generator’s secondary Summarize preserves typed discussion. Structured Brainstorm ideas appear immediately under ordinary admission rules and keep their asynchronous lifecycle. |
| A18 | Combined send failures | Verify all three forward labels, durable discussion → narrative → Post, duplicate-safe retry and preservation of newer drafts. Discuss alone preserves Story input. Revise leaves unsent Coauthor and Brainstorm drafts independent. The forward button label is the only combined-send indication. |
| A19 | Stable vertical geometry | At fixed viewport and zoom compare header, panes, scrollers and composer across Write, Instruction and Revise, all submit labels, long drafts and viewpoints, focus, overlays, streaming and Cancel, errors, background updates and mobile tab changes. Repeat in both themes and at keyboard-shortened height. |
| A20 | Sync diagnostics | Observe a queued publication, a lost response and verification of the same receipt. Check closed and unverified streams, local sync storage, privacy, bounded retention and session reset. Ordinary Diagnostics stays independent. Opening, filtering and exporting the built desktop and phone-width dialog leaves network, storage and workspace geometry idle. |
| A21 | Deferred and failed remote refresh | Discover an update during a narrative or pending author save. Resume when safe, merge independent changes, and keep divergent versions and device drafts. Fail one stream’s refresh, publish another stream, and keep the failure visible without rechecking it on that save. Clear it on a successful recheck. |
| A22 | Local sync storage pressure | Enforce a browser quota and keep the previous author state and pending publications. Download the encrypted device-only backup and copy the failed edit separately. Check whether the receipt can be saved under pressure, then free space and drain the queue without duplicate uploads. Verify that referenced packs and exact receipts survive restart. |
| A23 | Coauthor participation | Check captured gate, fallback, quiet, visible, idea-only and one-turn routes. Hold, cancel, retry, revise and switch sources. Verify Post span, ungated requests, scoped preferences, no hidden durable data, and unchanged desktop and phone-width geometry. |
| A24 | Optional showcase | Open discovery before vault or provider setup. Check the keyless guided demos, cost copy, five contextual films, no video requests before Play, strict origin-only referrer, removal on close or lock, and keyboard focus and scroll restoration. Repeat in both themes and verify offline setup and Guide use. |
| A25 | Prepare and create a story | Open preparation after generator creation. Inspect the chosen adaptation mode, actual coverage, review status and the distinct Brief and discussion summary states. Exercise direct, comprehensive or Quick planning through the reference tools, explicit source admission, and a suggestion using only the reviewed portable material. Check options and title across review navigation, stale saved material, independent creation, narrow layout and ordinary setup dismissal and reset. |
| A26 | Import and guide existing material | Save compact references directly or approve a Brief separately. Review ordered file inputs and warnings, choose a free-form Custom direction, verify its exact survey and preparation requests, and return from Help with inputs intact. Approve each batch, adjust recommended reading depth, and test reviewed direction and reference-only acceptance, portability, and the separate generator route from ordinary setup. |
| A27 | Situation marker and review | Check independent dispatch and status, exact retained positions, continuation, adjacent turns with changes, one boundary per turn across Write and reply, an undecided radio group and delayed segmented recovery. Confirm one choice, adjust, dismiss and undo through Writing and Situations. Check encrypted reopen, remapping, stale and failed saves, future-only scheduled guidance, narrow layouts and preserved focus and drafts. |
| A28 | First exchange from an empty Library | In desktop and phone contexts, reach Play a character, Develop an idea and Continue my writing through fresh setup. Attempt without a key, cancel and reopen the same work, explicitly save a connection and retry, then unlock and reopen to check original material and one saved reply. Check eligible viewpoints, no premature creation or provider request, and usable recovery controls at reduced height. |
| A29 | Creation shortcut round trip | Enter title and opening, drill into a shortcut, edit the child title, return with each cancel control and verify original fields and focus. Confirm once with a new title and check the exact saved Opening after unlock. Clear the parent opening and confirm an empty project. Check both story shortcuts for title, ownership and next-step behavior. |

### Quality and performance evidence

Use short serial stories, ordinary quiet beats and a few plausible transitions. Compare with retained v1 behavior on the same Gemma model. Inspect actual writing and representative memory misses: realism, frequency, severity and effect on later turns. Do not declare failure solely because an aspirational score was missed.

Record time to first narrative text, time to saved reply, time to Coauthor, calls per session including repairs, CPU/main-thread stalls, local writes, Drive object count and uploaded/downloaded bytes. Compare complete sessions rather than one isolated fast request.

Hard failures are author-data loss, authority violations, credential exposure and broken isolation. Latency targets, batch sizes and memory completeness start as diagnostic thresholds. Real Safari/installed-PWA, real Drive and live literary quality must be explicitly distinguished from desktop simulation.

<a id="s18"></a>
## S18 — Bounded experiments & implementation path

Learn quickly without turning each iteration into a qualification campaign or owner approval checkpoint.

| Experiment | Small comparison | Interpretation / next step |
| --- | --- | --- |
| E01 · Batched Gemma memory | Same retained sources: current pipeline vs combined extraction + lifecycle, across a quiet exchange, scene move, correction and rollback. | Inspect causal examples and later story continuity. Simplify the batch or contract on ordinary failures; do not add validators just to improve a score. |
| E02 · Small-object concurrency | Two clients collide on stream 1 and independently overwrite stream 3; inject timeout/restart around publication. | Prove author preservation. If conditional replacement is unavailable, report the minimal fallback and its deviation from one-file semantics. |
| E03 · Storage throughput | Representative small and long stories; repeated writing plus memory updates; compare stable packs, deltas and small derived snapshots. | Choose pack and consolidation thresholds from bytes/requests/load time, not theoretical maximal compactness. |
| E04 · Partner parity | Matched short serial writing and Brainstorm sessions using the working Gemma configuration. | Preserve the co-writing feel. Quality is practical human/supervisor review of outputs, not mechanical acceptance alone. |

### Execution order after review

First establish a narrow working slice: local encrypted source → write → Coauthor → accept an inline action → reopen. Run the memory and sync experiments early enough to shape their implementation. Then complete shared Brainstorm/projects, selective Drive replication, migration and physical-device journeys. Do not build every panel before validating the core loop.

### Autonomy and budgets

Codex can revise fixtures, prompts and diagnostic thresholds within an authorized experiment campaign. Record versions and preserve the small causal evidence needed to explain conclusions. Routine iteration, local repairs and existing repository mechanisms do not need owner approval. Live provider-call and real Drive authority must be explicit for this new repository. See `docs/IMPLEMENTATION.md`; local implementation and synthetic tests can proceed without them.

At natural milestones—and after repeated repairs or expanding shared infrastructure—perform an internal sanity check: is this still the simplest way to protect the common path? Delete or simplify unnecessary machinery. Do not create a new owner pause for that check.

> Escalate material changes to product semantics, architecture, authority, spend or production scope; or evidence that invalidates the premise. Report what was attempted, what happened, what it means for the writer, and whether a real owner decision is needed.

Execution follows the compact launcher → `AGENTS.md` → this accepted spec and `docs/IMPLEMENTATION.md`, with evidence on demand. Do not import a checkpoint bureaucracy.

<a id="s19"></a>
## S19 — Repository, migration & eventual v1 removal

The v2 app stands on its own. The retained v1 notes record proven behavior and lessons.

### Repository boundaries

Build and test from this repository with its declared dependencies. Use a separate local database and Drive namespace from the previous experimental version. The archive importer reads explicit export files, and the app requires no access to the earlier source or deployment.

| Reuse selectively | Replace or do not import |
| --- | --- |
| Successful creative prompts, POV/agency behavior, provider adapters and source-level rendering/editing utilities. | Whole-vault repository/sync orchestration, task profiles, obsolete Context generations and separate creative/OOC pipelines. |
| Proven encryption/lock primitives and tests that protect retained user behavior. | Tests whose only purpose is preserving superseded architecture, historical retry stores and bulk diagnostic archives. |
| Small self-contained lessons, tested-model observations and essential exact prompt/response excerpts. | Full experiment runs, raw provider logs, frozen tournament machinery and references that require v1 to remain on disk. |

### Knowledge to preserve

Keep short V1-LESSONS, V1-QUALITY and V1-IMPORTS records. Attribute imported code to its source commit/path and preserve required notices. Summaries distinguish observed behavior from hypotheses and limitations. Where an exact successful prompt is needed, retain it as v2 source—not merely a dead link to an old experiment.

### One-way import

Use a self-contained importer for a documented v1 export. Preserve story, discussions worth retaining, foundation/context text, accepted ideas, explicit preferences and corrections. If a historical fact’s authority is uncertain, preserve its text with an honest legacy label or reviewed import decision; do not discard useful content simply because perfect provenance is unavailable.

Do not import old queues, retries, diagnostics or compatibility pipelines. Map historical OOC to an optional readable imported conversation segment, not an OOC subsystem. Show a preview and counts, import into fresh v2 identities, compare author-visible content, and leave the original/export untouched until verified.

### Retirement check

V2 builds, tests, deploys and runs without v1; source transfer is verified; actual partner quality is acceptable; two-device and physical-device use have been exercised; lessons are self-contained; no script or document depends on an old path. Only then can the owner retire the v1 deployment/repository and bulk experiments.

See [repository policy](../AGENTS.md) for public materials and package routing.

<a id="s20"></a>
## S20 — Accepted review decisions and final amendment

The owner accepted all R01 decision defaults except where amended in the December 7 comments. These IDs remain stable for discussion. Engineering validation remains necessary, not an owner approval gate for ordinary implementation.

| ID | Disposition | Controlling behavior |
| --- | --- | --- |
| R01 | Accepted | Narrative then Coauthor Post; no automatic Pre stop. S02. |
| R02 | Accepted | Explicit uniquely targeted natural-language acceptance; otherwise review. S03. |
| R03 | Accepted with amendment | Debounced, contiguous pending save coalescing; drafts never sync; resumable Brainstorm with epoch markers, floating and accepted summaries. S04/S12. |
| R04 | Accepted with addition | Preserve deliberate actions and participated discussion; supersede stale Post; add Fork / Save as. S07. |
| R05 | Amended | Internal multiple named personalities, one active; UI one editable description with samples. S09. |
| R06 | B02 amendment accepted provisionally | Immutable whole catalog publications retain competing versions. Validate actual two-device behavior and measure growth. S14. |
| R07 | Amended | Sync encrypted provider API keys in 1; Drive login per device. S15. |
| R08 | Amended | Dark theme mandatory, retain light; hide phone header/chrome when keyboard open. S09. |

Additional amendments cover delayed memory eligibility (S06), fencing superseded extraction (S05), one visible model selection (S08), silent 2.2 consolidation and brief 2.1 switch status (S12). B02 accepts automatic sync after unlock under S13. The current policy records library recency after real source saves and folds it into the next catalog save. A story open can resume eligible derived work.

R03 amendments (confirmed): recent-three POV combobox plus Narrator / No POV and More; Brainstorm epochs with stable turn links and deleted markers, on-demand floating summaries, anchored acceptance injected into Writing, immediate structured Brainstorm ideas with async lifecycle; combined discuss-and-narrative submission saves discussion first with no standalone response. See S02/S04/S09. No thread manager. The current policy keeps viewpoint recency and unaccepted summary edits in the unlocked session, default Later for unspecified Brainstorm idea timing, and a recoverable/idempotent combined-send sequence. These preserve prior authority and storage rules. The short debounce/max wait, precise keyboard detection and pack thresholds are engineering choices to validate. No additional owner roundtrip is necessary for routine refinement.

### What is not reopened

The clean repository; two core workspaces; removing OOC; folding context/story details into author memory; one model selection with Venice default; Gemma for experiments; delayed batched automatic work; independent streams; tiny disposable 3; session-only 2.3; no whole-vault compaction; no v1 runtime dependency.

### Final owner amendment (accepted)

Remove the separate “Pending discussion” indication entirely. The submit label remains the only combined-send indication. No app-state-driven vertical resizing for any reason; fixed geometry at a given viewport, with only actual viewport-responsive layout changes including the previously requested keyboard layout. S02, S09, S12, A18 and A19 control. No new design review gate.

### Design scope

Screen layouts show the common path and selected attention states. They do not claim every dialog, keyboard edge case or provider condition has been implemented. Exact wire schemas, pack sizing and performance numbers remain engineering work bounded by this product contract.

> The main question: does this draft preserve the successful writing partnership while making the supporting system substantially smaller—not merely hiding the old machinery?

<a id="s21"></a>
## S21 — Evidence, references & limits

Sources support platform facts and inherited behavior. Proposed v2 semantics come from this review draft, not from external authority.

### Owner direction [O1]

The accepted design establishes two workspaces, a unified foundation, independent streams and whole-object globals, disposable activity and interpretation, local diagnostics and one visible model. S20 records the accepted review decisions.

### Historical evidence [V1]

The [historical baseline](V1-QUALITY.md) records the successful Venice model settings and representative creative behavior. The [import notes](V1-IMPORTS.md) describe source provenance and retain the relevant lessons without requiring access to the prior repository.

### Primary platform sources

[G1] Google Drive API v3 — files.update. Confirms updating existing file content and metadata. It does not establish the complete conditional-publication protocol required by S14. https://developers.google.com/workspace/drive/api/reference/rest/v3/files/update

[G2] Google Drive — Retrieve changes. Describes incremental discovery using saved page tokens. https://developers.google.com/workspace/drive/api/guides/manage-changes

[G3] Google Drive API v3 — changes.list. Documents scoped change listing, including appDataFolder. https://developers.google.com/workspace/drive/api/reference/rest/v3/changes/list

[G4] Google Drive — Store application-specific data. Describes appDataFolder and its scope/boundaries. https://developers.google.com/workspace/drive/api/guides/appdata

[C1] W3C — Web Cryptography, AES-GCM section. Defines authenticated encryption, IV and additional authenticated data. https://www.w3.org/TR/webcrypto/#aes-gcm

### Verification limits of this package

Primary web references were checked for R01 on December 7, 2026; R02 and R03 carry them forward without claiming a new platform verification. No provider benchmark, cryptographic audit, live Drive operation, migration, deployed application or physical-device test was performed. Screens use invented adult characters and synthetic operation counts. The model label is a placeholder for the actual retained Gemma identity, not a verified new catalog selection.

This implementation baseline includes the accepted Markdown, corrected offline visual prototype and regenerated PNG atlas under `docs/design/`. Prior R01–R03 review copies are historical. The file manifest identifies the installed baseline; do not overwrite earlier review comments.



<a id="screen-atlas"></a>
## Screen atlas

### D01 — Main writing

Story and Coauthor share the screen; everything else stays subordinate.

![D01: Main writing](design/screens/D01.png)

- Independent scroll areas follow new writing and discussion, and separate composers preserve both drafts.
- The story remains in place from streaming through durable save. The top status means local save, not a claim that Drive is current.
- Accepted ideas collapse into live cards. The normal writing path does not expose Memory or an Ideas dashboard.
- Review: pane balance, composer height, action density and whether Coauthor feels like a partner rather than a control panel.

### D02 — Inline proposals

Concrete ideas and foundation deltas can be reviewed without leaving the conversation.

![D02: Inline proposals](design/screens/D02.png)

- Use now and Save for later have different prompt effects; neither asserts that the proposed event already happened.
- The foundation change exposes old and new wording, with separate accept, edit and reject actions.
- After acceptance, the card collapses and remains connected to the underlying object. Open it to revise or move it.
- Review the proposed delta’s legibility; the explicit uniquely targeted natural-language acceptance rule is accepted.

### D03 — Brainstorm: ideas

Same partner, same accepted objects; retained working discussion and an explicit acceptance boundary.

![D03: Brainstorm: ideas](design/screens/D03.png)

- Coauthor moves left. Ideas / Memory occupy the right side; the persistent Brainstorm working transcript is separate from the Writing discussion, but belongs to the same partner/story. Return to the latest working discussion; a new epoch marker records a changed story anchor; unaccepted summary text does not publish automatically.
- Now contains active directions. Later contains stored possibilities. Done is an available object state, not another mandatory panel.
- Discuss links an existing idea to the conversation. It does not fork a copy of the idea.
- The current floating summary can be edited and accepted independently of immediately saved structured ideas. Epoch markers are embedded in the transcript. D15 shows a new epoch after writing; D16 shows a deleted anchor and an accepted snapshot.

### D04 — Foundation & Memory

One editable source document, with automatic fields kept out of the author’s way.

![D04: Foundation & Memory](design/screens/D04.png)

- Suggested headings allow premise, setting, characters and writing preferences to coexist without a rigid form.
- Edits are effective immediately in the editor; local persistence debounces, explicit Save flushes. Extraction debounces, cancels superseded work and fences late results.
- Remembered facts remain accessible below or beside the source document; corrections create author-owned decisions.
- Review: foundation placement, source labels, and whether this should open as a pane, drawer or full-width editor on desktop.

### D05 — Reusable story project

New-story creation is a Brainstorm project, not a separate AI pipeline.

![D05: Reusable story project](design/screens/D05.png)

- Story tools, Ideas and Memory share one project. Foundation and Opening are reviewed in the conversation. Coauthor remains the same creative partner.
- Review & create produces an independent story and preserves the project. Repeated creations receive unique editable titles.
- A proposed foundation still needs acceptance. Merely discussing a premise does not publish a finished story.
- Review: how much creation review is useful before it becomes a wizard the writer must fight.

### D06 — Library

Only small catalog data is needed to select a story or return to a project.

![D06: Library](design/screens/D06.png)

- Stories and reusable projects are separate sections. Opening a remote story downloads only that selected story.
- Titles and stable metadata come from 1. Approximate recent ordering can come from 3 and may be stale without harming data.
- Illustrative cards use typographic color blocks, not AI-generated cover images or a new cover-generation subsystem.
- The Library header gives direct access to Import PF archive, New story and New story generator on wide and narrow layouts. An empty Library adds the three starting choices.

### D07 — Settings

One connection, one model, and a small set of partnership controls.

![D07: Settings](design/screens/D07.png)

- The Settings mockup predates the NanoGPT, Hypercove and Custom options. Its model label is illustrative.
- POV and agency share an editor but retain distinct meanings. Prose preferences link to the foundation.
- Personality exposes one active description and sample starting text. Provider keys sync encrypted; Drive login stays per device. Light/Dark/System, privacy/lock, Drive/data and diagnostics remain reachable.
- Review: whether the single description and sample starting text are sufficient; no personality-management matrix.

### D08 — Action-linked diagnostics

The request/response chain is attached to the action, not hidden in a separate raw log.

![D08: Action-linked diagnostics](design/screens/D08.png)

- The selected writing operation shows source state, request, visible response, local validation/save and downstream Coauthor.
- Redacted and content-bearing export are separate. Neither includes credentials or hidden reasoning.
- The example counts are invented UI data. This screen does not claim a measured six-call session.
- Review: readability of the causal chain and how quickly an owner can copy evidence of a visible failure.

### D09 — A story conflict—not a vault conflict

Preserve both author versions, explain the difference, and keep the rest of the app working.

![D09: A story conflict—not a vault conflict](design/screens/D09.png)

- Only the affected story needs attention. This is not a whole-vault fork or a mandatory AI merge.
- The default action keeps both versions and continues one. Decide later preserves local work rather than discarding it.
- Derived-memory divergence does not show this dialog; incompatible interpretation can be ignored or rebuilt.
- “Keep both” is the accepted default. Review what information helps choose the continuation.

### M01 — Phone: Story

A single visible pane with stable tabs and a reachable writing composer.

![M01: Phone: Story](design/screens/M01.png)

### M02 — Phone: Coauthor

Ideas and deltas remain inline; the pane scrolls while its composer remains accessible.

![M02: Phone: Coauthor](design/screens/M02.png)

### M03 — Phone: Brainstorm

Coauthor / Ideas / Memory are views of the resumable Brainstorm workspace. On phones the top pane tabs are the single navigation for these views. Ideas and Memory keep their actions in the pane header. Only an accepted summary crosses as discussion into Writing; valid structured ideas are saved immediately.

![M03: Phone: Brainstorm](design/screens/M03.png)

### M04 — Keyboard-height layout

A 390 × 500 CSS-pixel viewport approximates the area above the keyboard. App header, tabs and pane title are hidden, leaving only reading area and composer. This is not a real-device keyboard test.

![M04: Keyboard-height layout](design/screens/M04.png)


### D10 — Dark Writing

Mandatory dark mode, with equivalent controls and content hierarchy. The prototype theme toggle also applies to other screens.

![D10: Dark Writing](design/screens/D10.png)

### D11 — Accepted Brainstorm summary in Writing

Each accepted summary is anchored in Brainstorm and injected as an expandable chronological entry in Writing Coauthor; the full unaccepted working discussion stays in Brainstorm.

![D11: Accepted Brainstorm summary](design/screens/D11.png)

### D12 — Viewpoint chooser

Open As Mara to see up to three eligible character viewpoints. Recent choices come first and roster order fills spare slots. Narrator / No POV and More… remain available. The full dialog is shown in D14. The draft remains intact.

![D12: Viewpoint chooser](design/screens/D12.png)

### M05 — Dark phone with keyboard open

Dark mode and the header-free keyboard layout together.

![M05: Dark phone, keyboard-height](design/screens/M05.png)


### D13 — Discuss and write

Both drafts are visible. The Story submit action incorporates the unsent Writing Coauthor message first, without a separate reply; standalone Discuss still submits only its own draft. Compare with D01: only the label changes, not the dock geometry.

![D13: Discuss and write](design/screens/D13.png)

### D14 — More viewpoints

Full eligible-character dialog, reached from the fast combobox with recent selections and eligible roster fill. Includes Narrator / No POV and access to the existing POV/agency editor.

![D14: More viewpoints](design/screens/D14.png)

### D15 — Brainstorm: new epoch

Retained discussion, chronological source markers for earlier and current turns, immediately saved structured ideas, and a single floating summary. Empty input shows Summarize.

![D15: Brainstorm new epoch](design/screens/D15.png)

### D16 — Brainstorm: deleted turn and anchored summary

A rolled-back turn retains its preview with a nonclickable Deleted turn marker. An accepted summary remains in the transcript; new discussion produces a new floating candidate.

![D16: Brainstorm deleted anchor](design/screens/D16.png)

### M06 — Phone: combined submission

An unsent Writing Coauthor draft in the hidden pane changes only the Story action to Discuss and write. The existing Coauthor tab is the editing route; no extra row or shortcut. Compare with M01: composer and scroller geometry are unchanged.

![M06: Phone combined submission](design/screens/M06.png)

### M07 — Phone: quick viewpoint combobox

Recent choices and eligible roster fill share up to three slots. Narrator / No POV and More remain available.

![M07: Phone recent POV](design/screens/M07.png)
