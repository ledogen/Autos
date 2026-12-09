---
id: FEAT-374
type: feature
status: closed
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 — "it should roll out of the throttle over like half a second instead of just cutting off instantly"
relates: DEC-660, FEAT-47, src/main.js
---
lane: unplaced

# FEAT-374: Dozing off rolls the throttle off over half a second

## Next steps
Built on land/feat-374-doze-throttle; awaiting landing.

## Summary
At a doze the throttle cuts at once. It ramps to zero over 0.5 s instead (DEC-660).

## Description
Find the doze's throttle cut (FEAT-47, the eyelids). Ramp the applied throttle from the driver's value to 0 linearly over
0.5 s [DEFAULT, a slider], then hold 0 for the doze as now.

## Tracker
- [x] 0.5 s ramp, a slider
- [x] A pure-node check of the ramp if the doze logic is headless

## Files
`src/vehicle.js`, `src/day-params.js`, `src/day.js`, `test/day-clock.mjs`

## Log
- 2026-12-09: minted.
- 2026-12-09: built. Not in main.js: the doze acts on the controls in vehicle.js (setControlAttenuation), so `dozeRollStep` (day-params.js) slews a throttle-only factor there. Slider `DAY_PARAMS.dozeRollS` 0.5 s in the day debug folder. Gate: day-clock section 5b.
- 2026-12-09: LANDED on main (8002 rebuilt at eb0752f4). Main-check: gates green, pad-e2e ALL OK, smoke all steps but skipMenus after menuWin (BUG-319, separate).
