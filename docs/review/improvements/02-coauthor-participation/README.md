# 02 — Semantic Coauthor participation

**Historical proposal.** The [current specification](../../../SPEC.md#s03) governs the shipped participation controls. Follow-up experiments remain deferred.

## Agreed direction to preserve
- Keep ordinary Post calls after each durably admitted narrative; no app-only call gate that could miss important consecutive exchanges. Give the model the current semantic visibility threshold so it can produce a short result when nothing merits attention.
- Conversation setting: Quiet / Natural / Chatty (owner's wording). Ideas setting: Selective / Natural / Inventive is proposed; simple user controls, richer internal thresholds. Turn count and elapsed time since last visible contribution influence the ladder; no timer-triggered unsolicited requests. Critical contributions can pass immediately. Direct Discuss/explicit requested ideas and Brainstorm are outside automatic gating.
- Distinguish importance from scale. Emotional glimmers, playful texture, scene/atmosphere, character/relationship/plot and world opportunities should have varied opportunities; large developments must not consume the entire creative budget. Use conservative receptiveness signals from explicit author actions, not silence as negative evidence. No sliders or profile-learning subsystem.
- Coauthor considers retained exchanges since its last visible contribution, with reasonable context budgeting. Hidden observations do not reset the visible interval.
- A nonvisible creative contribution may influence the immediately following Narrative as optional inspiration (not canon, accepted guidance or authorization). The following Post sees retained narrative and visible history, not a private accumulated Coauthor conversation. Invalidate by source/version, do not consume on failed narrative, do not carry a late observation to unrelated turns. Keep temporary contribution inspectable in ordinary Diagnostics; initial session-local retention is a proposal, no new synced stream. No new notification/banner.

## Schema/experiment boundaries
Earlier examples with `carryForward` are exploratory, not a frozen contract. The current specification governs reply importance, visibility threshold, missing-value recovery, idea types and diagnostics. Compare current baseline vs visibility gating vs temporary narrative influence in small representative serial stories; inspect prose and naturalness. Maintain local author consent for proposals. Retain current behavior as a useful comparison. No additional AI role or foreground decision call.
