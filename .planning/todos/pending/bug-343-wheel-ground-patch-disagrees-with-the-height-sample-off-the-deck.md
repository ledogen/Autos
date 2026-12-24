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

# BUG-343: the road carve leaves a near-vertical wall on the inside bank of a tight bend, where physics is metres below the drawn ground

## Next steps
A fresh physics lane, from lane RV's final report: find which side is wrong against the drawn mesh, fix it at the root,
then turn the gate's bank ceiling and the named points into strict assertions.

## Summary
One probe (lane RV) changed the reading. There are two faults, and the bigger one is not the wheel patch.

1. **A wall in the carve.** On the inside bank of a 12 m bend the analytic ground height falls from 168.05 m to
   162.30 m within 15 cm of ground: a wall of about 6 m, where the weights of the bend's two arms swap. The drawn
   terrain mesh (1 m cells) spans it at 166.08 to 166.56 m. So physics is 3.4 to 3.9 m BELOW the drawn ground there:
   MESH == PHYSICS (DEC-069) fails at that spot.
2. **The wheel patch's reuse.** The patch (PERF-43) reuses the hub's frame from 5 cm away, so on that wall it reads
   164.46 against a fresh 162.68: the 1.79 m. On any ordinary slope the 5 cm reuse is harmless; it shows only where
   the surface is that steep. The shoulder's 11.6 mm is the same effect on a milder slope.

Both predate BUG-341's fix. The deck is clean.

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
- [x] Which side is wrong against the drawn mesh: both sit below it; the fresh sample by 3.4 to 3.9 m, the patch by 1.6 to 2.1 m (lane RV's probe)
- [ ] The carve's blend on the inside of a tight bend has no wall: the two arms' weights cross smoothly, and physics matches the drawn ground within the terrain cell's own error
- [ ] How many such walls a world holds: a census over 5 random seeds (bends under about 20 m radius), with the worst drop per metre
- [ ] Root cause, with the reason it appears only inside tight bends
- [ ] Fixed; deck, shoulder and bank all within the deck tolerance on the dense scan, 5 seeds
- [ ] `hint-reuse`: the bank ceiling drops to the deck tolerance and the named points become assertions
- [ ] Physics fingerprint: say whether it moves and why

## Log
- 2026-12-24: minted from lane RV's finding. The gate now samples per road, is strict on deck and shoulder, and holds
  the bank to a 150 mm ceiling on its own sampled points with the worst printed every run.
- 2026-12-24: lane RV's probe at (512.63, 1297.17): see Summary. Dense scan: `node test/bug343-patch-scan.mjs 1768572700 g:0,1,0:1,2,1 --from=157 --to=207` (on the BUG-341 branch).
