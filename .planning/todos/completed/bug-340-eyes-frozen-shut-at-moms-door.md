---
id: BUG-340
type: bug
status: closed
severity: major
opened: 2026-12-22
source: autoplay playtests 2026-12-20 and 2026-12-22 (black frames at Mom's)
relates: BUG-278, FEAT-403, src/main.js, src/day.js
---
lane: unplaced

# BUG-340: The screen stays black under Mom's cards on the first night

## Next steps
Closed. The next full cdp-smoke runs the new check in the `opening` step (not run by the lane).

## Summary
On arriving at Mom's at night the eyelids could freeze shut, over the HUD, until the last card was reached. A real
player saw it: it was not a capture artifact.

## Description
Parking there runs the clock from 21:17 to 21:30 (`_stampRun`, DEC-778), which takes energy below 2.0 h (tired) and starts
the 800 ms tired blink. Her press-any-key card holds the sim, so no physics step ran, and only a step advances the lids
(`update()` or BUG-278's `finishBlink()`). The lids stayed where the clock run's last frame left them. That depends on frame
timing: over 20 000 simulated arrivals at 60 fps, 38 % end fully shut and 30 % part shut.

## Tracker
- [x] The lids open under a card that holds the sim

## Files
`src/main.js` (loop, the held branch) · `test/cdp-smoke.mjs` (opening step)

## Log
- 2026-12-22: reproduced in headless Chrome (lids at 0-312 and 288-600 px of 600 for 5 s, camp-fade 0, WebGL alive), fixed: the held branch calls `finishBlink(frameTime)`.
