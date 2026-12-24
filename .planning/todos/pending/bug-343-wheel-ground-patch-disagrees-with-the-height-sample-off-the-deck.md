---
id: BUG-343
type: bug
status: open
severity: major
opened: 2026-12-24
source: lane RV, found while fixing BUG-341 (gate hint-reuse went red when its sample points moved)
relates: BUG-341, PERF-43, DEC-069, src/suspension.js, src/road.js, test/hint-reuse.mjs
---
lane: unplaced

# BUG-343: the wheel's ground patch disagrees with a fresh height sample on the shoulder and bank of a tight bend

## Next steps
A fresh physics lane, from lane RV's final report: find which side is wrong against the drawn mesh, fix it at the root,
then turn the gate's bank ceiling and the named points into strict assertions.

## Summary
The fast patch of ground height kept under each wheel (PERF-43) and a fresh height sample at the same point do not
agree off the deck on the inside of a tight bend. On the deck they agree. The fault predates BUG-341's fix: the
pre-fix code gives identical numbers. The gate had been passing by luck of where it sampled.

## Description
Dense scan along one bend, seed 1768572700, run `g:0,1,0:1,2,1`, pre-fix code:

| Where | Points | Over 2.5 mm | Worst |
|---|---|---|---|
| Deck, 0 to 5 m from centre | 24332 | 0 | 0.79 mm |
| Shoulder, 5 to 7.5 m | 12066 | 99 | 11.6 mm at (521.38, 1301.67) |
| Bank, over 7.5 m | | | 1788 mm at (512.63, 1297.17), 12 m off centre |

Other points seen: 130 mm at (513.46, 1296.87) on the same bend; 26.7 mm at (-459.34, -3.82), seed 759313244,
run `g:-1,-1,1:-395700,7154,-1`, 11.8 m off centre.

What a wheel does with 1.8 m of wrong ground is the open risk: a truck that runs wide on the inside of a tight bend
may be thrown or dropped. Not yet tied to any report from play.

## Tracker
- [ ] Which side is wrong against the drawn road mesh at the worst point (DEC-069: the mesh is the truth)
- [ ] Root cause, with the reason it appears only inside tight bends
- [ ] Fixed; deck, shoulder and bank all within the deck tolerance on the dense scan, 5 seeds
- [ ] `hint-reuse`: the bank ceiling drops to the deck tolerance and the named points become assertions
- [ ] Physics fingerprint: say whether it moves and why

## Log
- 2026-12-24: minted from lane RV's finding. The gate now samples per road, is strict on deck and shoulder, and holds
  the bank to a 150 mm ceiling on its own sampled points with the worst printed every run.
