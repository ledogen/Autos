---
id: FEAT-377
type: feature
status: closed
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 — "I definitely want the 40% tire warning"
relates: FEAT-216, DEC-327, src/main.js
---
lane: unplaced

# FEAT-377: A worn tire says so at 40 %

## Next steps
Queued in the main.js lane after FEAT-372.

## Summary
A tire alerts only when flat or failed at 0 %. On the owner's run both rears sat at 45 % with no word. At 40 % a tire says
"the rear-left tire is worn" (words [DEFAULT]), in the alerts area like the springs and shocks.

## Description
main.js `_MACHINE_WORD`: the tire rows are [null, flat, failed], keyed to flat/failed. Add a worn level at 40 % of condition
that is not critical (re-reports at each further 10 % lost, DEC-327), and stays below flat/failed in priority.

## Tracker
- [x] "the <corner> tire is worn" at 40 %, re-reported per 10 % lost; flat and failed unchanged
- [x] Smoke or gate check

## Files
`src/main.js`

## Log
- 2026-12-09: minted from chat (the owner's day-9 run: rears at 45 %, no alert).
- 2026-12-09: built on land/feat-377-tire-worn: slots 19-22 (worn, non-critical, level tireWornLevel in alerts.js); flat/failed untouched.
- 2026-12-09: LANDED on main (8002 rebuilt at eb0752f4). Main-check: gates green, pad-e2e ALL OK, smoke all steps but skipMenus after menuWin (BUG-319, separate).
