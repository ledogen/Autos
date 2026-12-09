---
id: FEAT-374
type: feature
status: open
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 — "it should roll out of the throttle over like half a second instead of just cutting off instantly"
relates: DEC-660, FEAT-47, src/main.js
---
lane: unplaced

# FEAT-374: Dozing off rolls the throttle off over half a second

## Next steps
Queued behind FEAT-372 (main.js).

## Summary
At a doze the throttle cuts at once. It ramps to zero over 0.5 s instead (DEC-660).

## Description
Find the doze's throttle cut (FEAT-47, the eyelids). Ramp the applied throttle from the driver's value to 0 linearly over
0.5 s [DEFAULT, a slider], then hold 0 for the doze as now.

## Tracker
- [ ] 0.5 s ramp, a slider
- [ ] A pure-node check of the ramp if the doze logic is headless

## Files
`src/main.js`

## Log
- 2026-12-09: minted.
