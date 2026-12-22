---
id: BUG-339
type: bug
status: closed
severity: major
opened: 2026-12-22
source: owner, 2026-12-22 — "new bug pad dpad doesnt move between shop and jobs buttons on pois"
relates: FEAT-394, FEAT-384, src/service-screen.js
---
lane: orchestrator

# BUG-339: The D-pad does not move between Shop and Jobs on a place's chooser

## Next steps
Closed. Fixed on main 2026-12-22.

## Summary
On the Shop / Jobs chooser (FEAT-394) the arrows and the D-pad did nothing. The screen's own step function
(`navStep`, FEAT-384's two-column walk) looked up `.sv-main` and `.sv-side`, which the chooser does not have, so every
press threw and the highlight never moved.

## Tracker
- [x] The chooser walks its buttons in order (Shop, Jobs, Back); the ends hold.
- [x] `cdp-smoke` step `uiscale` presses ↓ three times on the chooser and checks the highlight visits Shop and Jobs.

## Files
`src/service-screen.js`, `test/cdp-smoke.mjs`
