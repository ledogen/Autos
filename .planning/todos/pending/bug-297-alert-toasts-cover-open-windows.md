---
id: BUG-297
type: bug
status: open
severity: minor
opened: 2026-12-02
source: orchestrator, from capture pictures, 2026-12-02
relates: FEAT-342, BUG-204, DEC-327, DEC-287, index.html, src/main.js, test/cdp-smoke.mjs
---
lane: unplaced

# BUG-297: Alert toasts draw over open windows and HUD blocks

## Next steps
Owner: look at a toast fired with the diagnostics / map open (it should be gone or ghosted), and at Big UI 1280x720 with a job. Orchestrator: land `land/bug-297-toasts-over-windows`.

## Summary
The strip toasts (spawn point set, ignition hint, machine words, "Wrong way") sat at z-index 96, above every window, and covered the energy / hunger block at Big UI widths. Now they sit under every window (z 89) and below the top-right dock (`--dock-b`).

## Description
Rule: toasts are under all windows (map 90, panels and screens 95, pause 100) and over the HUD blocks (88), and start below the dock's bottom edge. A persistent critical alert (DEC-327) is still up when the window closes; a one-shot toast fired while a window is open is not shown. The translucent diagnostics / inventory backdrop lets a toast ghost through.
Seen but NOT fixed: "park RB to shop" prompt overlapping the job card at Big UI 1280x720 (wip/feat-351/after-job-delivery-details-open-list-pad-B-held-1280big.png); not re-confirmed live.

## Tracker
- [x] toasts never topmost over an open window (smoke step `toasts`)
- [ ] dock overlap measured with a story run's full dock (free roam dock is empty: dock=false before and after)
- [ ] owner look

## Files
`index.html` (toast block) · `src/main.js` (--dock-b) · `test/cdp-smoke.mjs` (step toasts)

## Log
- 2026-12-02: before 20 of 30 samples over a window; after 0 of 30. Pictures wip/bug-297/{a,b}/.
