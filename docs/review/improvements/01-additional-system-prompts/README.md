# 01 — Additional system instructions

**Deferred.** First proposed enhancement; no runtime changes authorized by this document.

## Intent
Give the author direct creative control without editing source prompts or reviving the experimental construction selector from v1 (a previous experimental version, private). Current `src/prompts.ts` builds a system message and a user/context packet. Foundation and personality are data, not additional system text. V1 had typed block ordering and closed-list system contracts, not arbitrary system prose.

## Proposed UX
Settings → Advanced → Additional system instructions, two optional multiline editors:
- Narrative: general prose/style/creative guidance, e.g. “Favor subtext, silence and concrete gestures; avoid explaining every emotional beat.”
- Coauthor: automatic Post, Discuss, Brainstorm, including generator discussion; e.g. “Be an engaged, playful partner rather than a routine critic.”

Blank = identical built-in behavior. Save explicitly; reset to empty. No new per-role model settings or advanced control matrix. Preserve fixed geometry; long text scrolls inside dialog. Start globally only (encrypted stream 1). Foundation remains story-specific; personality remains the story partner description. Consider actual story-level system override only on demonstrated need. Summary/extraction/format repair are internal structured tasks, not targets for creative prompt injection initially.

## Prompt/authority contract
Append a clearly delimited author system-instruction section to the existing creative system message. Explicitly retain the output format, author authority, agency/POV and current author direction. The instructions have meaningful creative weight; they are not permitted to rewrite the app's response schema or bypass local validation, currentness, action consent or durable admission. Freeze effective text with a dispatched request; changes apply to later work, not retroactively. Never inject content from story/AI as system instructions. No hidden model reasoning capture. The exact effective system prompt is visible in ordinary Diagnostics (content export only; redacted export omits text/echoes). Sync Diagnostics never contains prompt text.

## Evidence and acceptance when selected
Compare blank to current bytes; verify Narrative vs Coauthor routing, task exemptions, saved/reopened/synced encrypted configuration and no leakage in redacted reports. Use a few real creative examples when authorized; judge actual behavior, not a prompt judge score. No separate model call. If global creative preferences later use these same fields, reuse rather than duplicate them.
