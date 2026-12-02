---
id: DEC-581
status: standing
decided: 2026-12-01
area: ui
governs: FEAT-351, src/hud-menu.js, side menu, B menu, hold-B menu
supersedes:
---

# DEC-581: The side menu's cursor stops on greyed rows

**Ruling.** The orchestrator proposed, with DEC-579's two-direction list: "the cursor will stop on greyed rows, and releasing there does nothing but show the park hint", so that a row is always the same number of presses away. The owner, in chat, 2026-12-01: "cursor stopping on greyed rows is brilliant".

**Why.** DEC-579 makes press counts the point (two up is the truck screen). Skipping greyed rows while moving would change the count.

**Replaces.** The skip of parked-only rows in `src/hud-menu.js`.

**Source.** Chat, 2026-12-01.
