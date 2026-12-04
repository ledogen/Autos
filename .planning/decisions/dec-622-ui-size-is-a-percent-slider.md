---
id: DEC-622
status: standing
decided: 2026-12-03
area: ui
governs: FEAT-355, FEAT-248, src/settings.js, index.html, UI size
supersedes: DEC-383
---

# DEC-622: UI size is a percent slider; 100 % is small, 140 % is big, down to 50 %

**Ruling.** The owner, inbox note 2026-12-03: "Let's just make the UI scale another slider. It should just read in percent." Asked what the percent means, in chat the same day: "100 and 140%. we should allow down to like 50% as well for 4k".

**Why.** A 4K screen needs sizes below today's small. 100 % is the size the interface was drawn at, the usual convention.

**Replaces.** DEC-383 (UI size is two values, small and big). DEC-464 stands as the meaning of 140 %. The upper end (160 %) and the 10 % step are the orchestrator's defaults, not the owner's words.

**Source.** Inbox note 20261204054735-pd9q and the owner's chat reply, 2026-12-03. Ticket FEAT-355.
