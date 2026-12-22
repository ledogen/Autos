---
id: BUG-326
type: bug
status: closed
severity: major
opened: 2026-12-11
source: FEAT-390 autoplay baseline-1 (REPORT.md §2.1, W1) — the truck stuck 43.5 min on a 39 % deck where the router solved 37.5 %
relates: BUG-200, DEC-409, DEC-047, DEC-065, FEAT-82, FEAT-390, src/road.js
---
lane: unplaced

# BUG-326: A level junction apron at the foot of a road solved at its cap forces the recovery steeper than solved

## Next steps
Orchestrator: screenshot the new menu (row 0, 18:00), run cdp-smoke + pad-e2e, then land. Owner look owed on the menu light
and on the re-seated circuit (1.9 km on seed 831439433, no longer "short"; the 338 m loop has no like on 80 random seeds).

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
- [x] Owner's pick: option 2, the router sees the apron (DEC-688)
- [x] Built: `_v2ApronEnds` / `_v2ApronGrade` + the pinned ladder in `_v2GradePts` (src/road.js)
- [x] Census rerun, same 22 seeds: 63 stretches → 24, over 38 % 11 → 6 (site ends 47 → 10, promoted-T ends 16 → 14)
- [x] Both autoplay sites rebuilt: 278856595's stuck foot 39.0 % → 33.6 % (tight); 87080993 27.5 % → own 24 % (tight)
- [x] Menu place: row 12 is row 0 at 18:00, sun on the driver side (DEC-711); candidate rows 4..13 gone
- [x] hillside-short-circuit re-seated (seed 831439433); scenario-route + paper-scenario green
- [ ] Browser: menu screenshot, cdp-smoke, pad-e2e (orchestrator)

## Decisions
- DEC-688 (option 2). As built: a ≥ 3-way end (PLANNED band-graph degree, the only degree routing can see) holds its first
  station (7.5–12.5 m) on one plane per node, the node's terrain slope clamped to roadJunctionPadMaxGrade (7 %); every leg
  leaves on that plane, so the pad plane's least-squares fit returns it and the deck and the solve agree. (A promoted T's
  side road holding P on the trunk's grade was built and dropped: 2 of 3 departures could not hold it, +13 % build time,
  no over-38 % case removed.) No legal profile with the apron → the edge climbs the
  HARD_GRADE re-route rungs (accepting only a line that holds it), then ships its old unpinned solve. Never a condemnation.

## Open questions
- The owner's hillside short circuit (FEAT-363, DEC-645, seed 3536081374) is gone on the re-solved network: the loop's
  two 3-way Ts at (1316, −543) and (1345, −529) are not built, the road runs 1,−1,1 → 3,−1,1 past it. Agent's
  recommendation: keep DEC-688 and have the owner pick a new circuit (a census of loops on random seeds), since any
  router change can take a hand-picked loop; the alternative is to hold BUG-326.
- Residual (24 stretches, 6 over 38 %, worst 42.3 % on 3010149944): 14 at promoted-T ends (5 of the 6 over 38 %; the side
  road leaves P on the trunk's surface, and holding that at route time failed 2 departures in 3), 9 at site ends with a
  hold of 16–36 m (legs sharing pavement past the 12.5 m apron) or a degree-2 node (278856595's 38.3 % start, a crest).
  Agent's recommendation: leave them (1 over-38 % per ~4 seeds), or option 4's clamp at 38 % for the rest.
- About 1 apron node in 4 ends BUILT as degree 2 (a leg went to a T or a delete after routing), so its two legs keep a
  ≤ 7 % landing 12.5 m each side of the node. Agent's recommendation: keep (it is consistent through the node, and the
  built degree does not exist yet when an edge is routed); an owner drive would show whether it reads as a bench.
- Former options (answered by DEC-688):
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
- 2026-12-12: built (DEC-688), branch land/bug-326-router-apron. Census 22 seeds: 63 → 24 stretches, 3.60 → 1.15 km, over
  38 % 11 → 6. Sites: 278856595's stuck foot 39.0 → 33.6 % (tight), 87080993 27.5 % → none. 5 random seeds: 95 % of runs
  re-profiled, 43 of 135 POIs re-picked, 0 condemned; network build +10 % (A-B-A-B, 10.1 → 11.1 s). Gates moved with the
  worlds: hairpin line 25 → 26 (that run now solves at 25.0 %), recovery CEIL 12/27 → 6/11, tunnel-x fixture 663486240 →
  3684244297, bore-floor's 515997046 join fixture dropped. RED: portal-clear (4076238903: a side road's bore ends 10 m
  from a moved T, its mouth 1.96 m over the trunk lane; own ticket), road-overlap-join (the BUG-105 pair is gone).
  Full affected run (wip/bug-326/b326/gates-final.log, 74a2cd2c): 99/105; also red scenario-route (the owner's circuit is
  gone, descent 2's finish 11 m off), demolition-site (a target's route u 350 vs 417 m), stream-bed-drape (OFF-THE-DECK 6).
  connector-bend-bumps re-pinned after (7.2 cm, bar 8). Tutorial seed 3260616168 green. Unverified: the 5 reds' causes.
- 2026-12-12: owner card bug326-circuit: keep DEC-688's fix (option 1); the menu hillside and FEAT-363's circuit are re-picked, "something else with water up against a hill like that" (DEC-693). Dive FEAT-393-cycle1-world: the 25–46 % roads are this ticket's remaining work, fix next (DEC-696). Still owed: bug326-residual, bug326-bench.
- 2026-12-12: owner card bug326-residual: leave the residual 24 (DEC-697).
- 2026-12-12 late (lane b326): merged main (1ab3984c). portal-clear → BUG-331 (3eb7b27e). demolition-site: a 21° Y's gore on seed 8,
  siteTargets now needs its own centerline point nearest (a78f27b2). stream-bed-drape: the strip breaks where a road core lies
  between two rows (d68cddaf). scenario-route: descent 2's T moved 39 m; new finish {x:-1625.49,z:34.71,heading:1.4469} (11.6 m
  short of it, as before) NOT applied (scenarios.js is the orchestrator's). road-overlap-join: the pair is gone (the side road
  now Ts straight onto the trunk); re-seat scan running (wip/bug-326/b326b/scan2/3-branch.jsonl). Full run + fingerprint not run.
- 2026-12-13 (lane b326): road-overlap-join re-seated on seed 2048291350 (80875a28; fails 4/6 with the join off). Menu rows 4..9
  from a menu-camera ray scan (7dc95e65; water 1-8.5 % of the frame's right 2/3: streams sit 1.9 m below their banks). Full
  affected run 106/107 green, scenario-route red only on the circuit. Fingerprint vs main: network/profiles/junctions differ in
  all 6 windows, carve/surface/tiles in 5, water in 4, props in 3, poi in both story windows.
- 2026-12-13 (lane b326, DEC-710): menu world show has no lift rock (77f55b4f, main.js _menuShow; the paper stage keeps its own).
  Rows 10..13 (09833e00): row 9's seed on the far road g:3,0,1:4,1,2, 6.3 m off the centreline. Pond side (SE) keeps 1-3 % water
  but the camera stands on the road (road 30-32 % of the right 2/3; row 9: 42 %); the NW side shows 3 % road and 0.9 % water.
  Scan: wip/b326/far-shoulder.mjs (copy + results in main's wip/bug-326/b326c/). Unverified: screenshots.
- 2026-12-12: owner card bug326-bench: keep the landing at two-leg sites (DEC-702).
- 2026-12-12: owner card bug326-t-end: T ends stay residual, land without them (DEC-703).
- 2026-12-13: owner card bug326-menu-pick: none of rows 4..9; truck on the shoulder, parallel to the road (DEC-706). Shoulder scan: wip/bug-326/b326b/shoulder-scan.mjs.
- 2026-12-13 (lane b326, DEC-711): merged main (c3f55af0). 7bea2c56: row 12 → row 0, hour 18.0 (sunAt: az 281.6, el 24.6; left
  flank faces 307, 34.8 deg off its normal); rows 4..13 and the old row 0 gone. 17d025ce + next: the circuit re-seated on seed
  831439433 (wip/b326/loop-census.mjs: shortest loop in 80 seeds, 1899 m, 105 m climb), line on the loop's centre-most straight
  so every GPS leg plans inside the 640 m band. Affected gates 2/2 green (wip/b326/gates-dec711.log). Unverified: browser.
- 2026-12-21 — closed under ship mode (DEC-810): fixed on main (b2de31cb, land/bug-326-router-apron); the owner's look becomes post-alpha feedback.
