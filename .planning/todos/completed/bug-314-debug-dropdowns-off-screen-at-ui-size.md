---
id: BUG-314
type: bug
status: closed
severity: minor
opened: 2026-12-09
source: owner, 2026-12-09 — "The part selector isn't working in story mode on 8002." … "on windows" … "it does not open at all"
relates: FEAT-355, FEAT-222, src/debug.js, index.html
---
lane: unplaced

# BUG-314: The debug panel's dropdowns open off-screen at a UI size above 100 %

## Next steps
Land with the orchestrator's main-check.

## Summary
The debug panel draws its own list for a dropdown (debug.js, the stuck-key fix) and appends it to `<body>`. The UI size
zooms every `<body>` child (index.html:57, FEAT-355), so the list's left/top, taken from the select's screen rect, were
multiplied by the zoom: at 140 % the Part selector's list opened at x = 1961 px on a 1600 px screen. The panel's tooltips had
the same fault. Story mode was where the owner tried it; the fault follows the UI size, not the mode.

## Tracker
- [x] The list and the tooltip are placed in screen px and written divided by the zoom (`_uiZoom`)
- [x] Verified with a real mouse press (test/part-selector-story.mjs): 140 % list at x 1401 on screen (was 1961), 80 % at 1486

## Files
`src/debug.js` · `test/part-selector-story.mjs`

## Log
- 2026-12-09: found and fixed by the orchestrator; repro test/part-selector-story.mjs (story run, backtick, real press on Front springs, --ui=<pct>).
- 2026-12-09: LANDED 06aafe83 (3ede75b0): the option list and the tips are placed through the UI size zoom. Main-check green (gate, smoke 48 steps, pad-e2e); 8002 rebuilt.
