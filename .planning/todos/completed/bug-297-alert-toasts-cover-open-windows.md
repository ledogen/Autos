---
id: BUG-297
type: bug
status: closed
severity: minor
opened: 2026-12-02
source: orchestrator, from capture pictures, 2026-12-02
relates: FEAT-342, BUG-204, DEC-327, DEC-287, index.html, src/main.js, test/cdp-smoke.mjs
---
lane: unplaced

# BUG-297: Alert toasts draw over open windows and HUD blocks

## Next steps
Owner: look at wip/bug-297/queued-2/ (queued-under-* = window open, toast fired: nothing shows; queued-after-* = just after close; none-1280.png = Big UI dock with a toast clear of it). Orchestrator: land `land/bug-297-toasts-over-windows`.

## Summary
The strip toasts (spawn point set, ignition hint, machine words, "Wrong way") sat at z-index 96, above every window, and covered the energy / hunger block at Big UI widths. Now they sit under every window (z 89) and below the top-right dock (`--dock-b`).

## Description
Rule: toasts are under all windows (map 90, panels and screens 95, pause 100) and over the HUD blocks (88), and start below the dock's bottom edge. A persistent critical alert (DEC-327) is still up when the window closes; a one-shot toast fired while a window is open is not shown. The translucent diagnostics / inventory backdrop lets a toast ghost through.
Seen but NOT fixed: "park RB to shop" prompt overlapping the job card at Big UI 1280x720 (wip/feat-351/after-job-delivery-details-open-list-pad-B-held-1280big.png); not re-confirmed live.

## Tracker
- [x] toasts never topmost over an open window (smoke step `toasts`)
- [x] dock overlap in a STORY run, forced toasts: 28 px (1600x900) / 46 px (Big 1280x720) before (`TOAST_NODOCK=1`) -> 0 / 0 after
- [ ] owner look

## Files
`index.html` (toast block) · `src/main.js` (--dock-b) · `test/cdp-smoke.mjs` (step toasts; TOAST_NODOCK=1 = the before, TOAST_SHOTS=<dir> = pictures)

## Log
- 2026-12-02: before 20 of 30 samples over a window; after 0 of 30. Pictures wip/bug-297/{a,b}/.
- 2026-12-03: queue (DEC-607) proven in smoke step `toasts`: fired under diag/map = hidden + queued [spawn, ignition], shown in order on close. Flaky close was the TEST (main.js Esc handler returns while the pointer is locked): closeWin retries up to 3x, flush check polls 2.5 s. Dock overlap 28/46 px -> 0/0. Pictures wip/bug-297/queued-2/. Unverified: owner look; the stale (30 s) drop path.
- 2026-12-21 — closed under ship mode (DEC-810): fixed on main (6910f03e, DEC-607).
