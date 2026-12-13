---
id: BUG-326
type: bug
status: open
severity: major
opened: 2026-12-11
source: FEAT-390 autoplay baseline-1 (REPORT.md §2.1, W1) — the truck stuck 43.5 min on a 39 % deck where the router solved 37.5 %
relates: BUG-200, DEC-409, DEC-047, DEC-065, FEAT-82, FEAT-390, src/road.js
---
lane: unplaced

# BUG-326: A level junction apron at the foot of a road solved at its cap forces the recovery steeper than solved

## Next steps
- Opus lane on land/bug-326-router-apron (CarGame-b326): clear the 5 red gates; re-pick the main menu's hillside place and
  FEAT-363's short circuit (DEC-693: water up against a hill); check cycle 1's steep stretches (DEC-696). Cards bug326-residual / -bench still owed.

## Summary
The junction deck holds the first 8–20 m of a leg near the pad plane. The height lost there must be regained above the
road's own grade. Where the road was solved at 24 % (or at the 37.5 % ceiling rung) all the way out of the node, DEC-409's
tight rung (cap = max(24 %, own grade)) cannot fit by construction: a line capped at the own grade never catches a
parallel line above it. So the ruled fallback runs: the bisected "partial" rung, or the old 38 % ceiling pass, which
cannot fit either and ships its best try, up to 42 %.

## Description
### The two autoplay sites (headless, main 101e3f78, `wip/bug-326/site.mjs <capture>`)
- **87080993 (136, 1299)**, run `g:0,2,0:604337,1477243,-1`: own 24.0 % from the node for 120 m; hold 12 m at ~5 %; deficit
  ~2.3 m. Recovery result **partial**: tight (24 %) fails, bisection 31 ok → 27.5 ok → 25.75 fails, ships **27.5 % for
  70 m**. The ruled fallback, as designed (true gentlest fit lies in 25.75–27.5 %).
- **278856595 (1874, −1032)**, run `g:2,-3,0:2,-2,1`: own 37.6 % for the bottom 70 m (the ladder's ceiling rung); foot
  apron 11.9 m near level; deficit ~3.9 m. Tight and partial fail; **ceiling pass** cannot fit either (room under 38 % is
  0.4 pt) and ships its unconverged solve: **38.4–39.0 % for 100 m**, over DEC-047's hard cap. The other end of the same
  run (hold 7.9 m) is also a ceiling pass, 38.3 %.
- Not a regression: `test/junction-recovery-grade.mjs` on main gives 9 at the ceiling / 18 over 30 % (built at 12 / 27).

### Census, 22 seeds (the two above + 20 random, `seeds.txt`), R 2200 m, 1361 runs, 821 km (`wip/bug-326/census-*.jsonl`)
Stretch = shipped 10 m grade over max(24 %, own solved) by > 1 pt for ≥ 30 m.
- 63 stretches on 61 runs (4.5 % of runs), 3.6 km (0.44 % of road). Length median 55 m, max 105 m. Excess median 3.6 pt,
  p90 13.5, max 14.6.
- **Every one is a fallback**: 40 partial (shipped median 27.5 %, max 36.3 %), 23 ceiling (median 38.0 %, max 42.3 %).
  None from a tight recovery, none from a mid-span crossing blend.
- **All next to an apron**: 62 of 63 start ≤ 60 m from the junction end, the other at 85 m (still the partial recovery).
- 58 of 63 have the own solved grade ≥ 23.5 % in the stretch (the mechanism above); the other 5 have a pad plane tilted
  against the road (93631306: pad +8 % vs road −26 %), a deficit 24 % cannot regain.
- **Over the 38 % hard cap: 11 stretches on 10 runs in 9 of 22 seeds**, all ceiling passes: 38.1–39.0 %, and 42.3 % on a
  132 m run (3010149944, (441, −1690)).

## Tracker
- [x] Both sites reproduced headlessly; the stage named (DEC-409 fallback ladder, `_recoverFromHold`)
- [x] Census over 20 random seeds
- [ ] Owner's pick
- [ ] Build, if any

## Open questions
- Which fix, if any (agent's recommendation: 2 — the cause is made at route time, where the apron is invisible):
  1. Leave it: DEC-409's ladder works as ruled; accept ~1 over-38 % stretch per 2 seeds.
  2. The router sees the apron: the profile solver holds an edge's first ~hold m (a nominal 8–12 m at a ≥ 3-way end) at
     a pad grade, so the ladder picks a gentler line, the next rung, or re-routes / condemns the edge (its own rule past
     the ceiling). Removes the cause; re-solves every edge with a junction end (network + profile fingerprint, all
     windows); route cost unmeasured.
  3. Tilt the pad plane toward a steep leg: less deficit, but more cross-slope on the pad and the other legs move.
  4. Hard-clamp the ceiling pass at 38 % (DEC-047): legal grade, but a crest/sag kink at the apron edge where it cannot
     fit. A symptom patch; the stuck site would ride 38 % instead of 39 %.

## Links
`wip/feat-390/baseline-1/REPORT.md` §2.1 · captures `87080993/captures/043-climb.json`, `278856595/captures/050-climb.json`

## Files
`src/road.js` (`_applyJunctionBlend`, `_recoverFromHold`) · `wip/bug-326/` (site.mjs, census.mjs, summ.py, results)

## Log
- 2026-12-11: minted from W1. Verdict: 87080993 = ruled fallback (partial rung); 278856595 = case DEC-409 never covered
  (no legal recovery exists; the ceiling pass ships 39 %). Not a regression. No code change.
- 2026-12-12: owner card bug326-circuit: keep DEC-688's fix (option 1); the menu hillside and FEAT-363's circuit are re-picked, "something else with water up against a hill like that" (DEC-693). Dive FEAT-393-cycle1-world: the 25–46 % roads are this ticket's remaining work, fix next (DEC-696). Still owed: bug326-residual, bug326-bench.
- 2026-12-12: owner card bug326-residual: leave the residual 24 (DEC-697).
- 2026-12-12: owner card bug326-bench: keep the landing at two-leg sites (DEC-702).
- 2026-12-12: owner card bug326-t-end: T ends stay residual, land without them (DEC-703).
- 2026-12-13: owner card bug326-menu-pick: none of rows 4..9; truck on the shoulder, parallel to the road (DEC-706). Shoulder scan: wip/bug-326/b326b/shoulder-scan.mjs.
