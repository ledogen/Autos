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
- 2026-12-24 (morning): FIXED AT THE BENDS on `loop/playtest-fixes` (lane CW, merged at 5b67b66f0, DEC-900). Cause: at an arc's center every point of the arc is equally near, so the "nearest road" flips from one arm to the other; at (512.63, 1297.17) the two arms' design heights are 7.0 m apart. Change (`src/road.js`, about 110 lines): inside 0.65 R the bank is one evenly graded cut slope between the arms, easing in over the 3 m past the shoulder; `_hintHolds` no longer reuses an off-deck frame at another point, or a solo frame inside a bend circle. Census, 5 random seeds, bends of R 20 m or less with a step over 0.3 m in 0.1 m, before to after: story 242 to 30 of 284, free roam 58 to 9 of 63, hairpins 154 to 15 of 175. No step on a deck; bend steps start 7.5 m or more out. Patch against fresh on the named bend's bank: 1330 points over 2.5 mm (worst 1787 mm) to 0 (worst 0.3 mm). Deck and shoulder moved 0.000 mm on all 5 seeds; bank moved up to 8.8 m. Gates: 20 road and carve gates green in the lane, 6 after the merge; `hint-reuse` now holds the bank to 2.5 mm; `bank-steps` has a bend-center check. World fingerprint differs in `surface` and `carve` only; physics fingerprint identical. Cost: bank samples 8 to 25 % slower per wheel in 3 noisy pairs (deck and shoulder unchanged): wants a quiet re-measure.
- LEFT OPEN (leads, not fixed): (a) the junction grade blend starts abruptly where a leg loops back near its node: 9 m step, seed 1768572700 free roam (-1219.55, -693.56); junction arms with a step 91 to 74 of 408 (story), worst unchanged at 57.3 m/m; 7 story + 1 free-roam junction steps reach a shoulder, as before. (b) a 3.5 m step at seed 2148063619 story (-1629.83, 1279.26), cause not found. (c) bends with a bore under the circle get no fill: 1.5 m step, seed 623798013 (-958.33, 3168.71). (d) seed 2726108900 keeps 4 deck + 4 shoulder points over tolerance between patch and fresh (149 / 170 mm; the base had 8), on the ribbon edge's 0.16 m drop at lat 5.00 m.
- 2026-12-24 (10:40): the full suite on c2dc61c5a was 244 of 245: `road-carve-walls` (inside `road-battery-gates`, not on the
  lane's checklist: orchestrator's miss) FAILED on seed 11 at (238,-283): 47° on 21° raw ground. Bisected to the DEC-900 merge.
  Not two roads: both points sit inside ONE 12 m bend, between its own arms. Cause: the fill read its edge heights on the
  deck (7.8 m from the bend's center) while the low arm's shoulder is 4.5 m from it, so the face arrived 1.5 m high and
  dropped the rest in its ease-in. Fix (lane CW, 68a260f68, merged at 4219f55cc; **DEC-902 supersedes DEC-900**): a road inside
  the circle starts the face at its shoulder's edge, at that height; ease-in 3 m to 1 m. `road-battery-gates` all 11 PASS.
  Steepest metre on gentle raw ground over 120 battery bends (seeds 6, 11, 20): median 5.43 no fill, 1.26 DEC-900, 0.93 now;
  bends over 1.0: 112, 95, 53. Per-wheel sample cost re-measured quieter: no change beyond noise (bank 53–60 to 57–60 µs).
- LEAD (e): the 6 circles over 2.5 m/m (worst 18.22) all have a tunnel bore under them and get no fill.
