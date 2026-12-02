---
id: BUG-261
type: bug
status: open
severity: minor
opened: 2026-11-24
source: orchestrator, 2026-11-24, from the BUG-258 crease census (200 random worlds, branch proto/bug-258-jagged-edges @ 39952246)
relates: BUG-258, BUG-130, src/road.js
---
lane: engine & world

# BUG-261: The ground jumps at carve handovers and switchback arm flips

## Next steps
Re-measured on main eb9d0b68 (2026-12-01, branch `land/bug-261-carve-handover`, no src change). Stopped before building: each real cause has more than one reasonable fix, and each fix changes the ground over portals or inside hairpins. **Owner/orchestrator pick:** which option to prototype first (see Decisions-to-make in Description). Recommended: N1 (a bored pass's funnel joins the rival union), then the hairpin-centre study (H). Tool: `node test/bug261-step-census.mjs census <seeds>` then `summary`.

## Summary
The BUG-258 census found places where the ground itself jumps (a step: more than 0.5 m within 0.1 m), about 76 per world, that none of BUG-258's three fixes touch.

## Description
Measured on 200 random worlds, the 2500 m story region of each:
- "Other" steps are 2.2 % of sharp crease length near roads, about 76 per world, 100° typical and 125° worst, 28 m typical length.
- Two causes named so far: a switchback's arm flipping which side's carve wins (the BUG-130 family), and the handover from a leg's carve to a junction's carve.
- Worst example: seed 465737683 at (689, 186), a 7.5 m step at a leg / junction carve handover.
- Not in scope: the junction bank cut off at the 36 m reach. That is fix (A) of BUG-258.

### Re-measured on main eb9d0b68 (2026-12-01, after BUG-258 (A) and (B))
`test/bug261-step-census.mjs`, the first 24 seeds of BUG-258's random list (`wip/bug-258/seeds.txt`), 40 earthwork chunks
sampled per world, scaled to the region as the BUG-258 census does. 36 sampled steps. **78 steps per world** (BUG-258 said 76).
Jump within 0.1 m: median 6.0 m, p90 8.5 m, worst 9.1 m. By cause:

| cause | per world | sampled | jump med / p90 / worst | true jump? |
|---|---|---|---|---|
| portal mound face (designed, BUG-81 item 5) | 43 | 20 | 7.4 / 8.5 / 9.1 m | yes, behind the collar |
| bore funnel (`_boreNotchCS`) | 11 | 5 | 2.3 / 2.9 / 8.2 m | 4 of 5 |
| hairpin centre, ramp ("union") | 10.5 | 5 | 1.8 / 1.8 / 2.9 m | 1 of 5 |
| hairpin centre, arm flip | 6.5 | 3 | 4.8 / 4.8 / 7.3 m | 3 of 3 |
| bend's centre of curvature ("sweep") | 4.3 | 2 | 0.7 / 2.0 m | no (steep ramps) |
| stream channel (no road) | 2.2 | 1 | 3.0 m | yes, out of scope |
| leg-carve → junction-carve handover | **0** | 0 | — | — |

Without the designed portal face and the stream: **32 per world**, median 1.8 m, p90 4.8 m, worst 8.2 m; 13 of 24 worlds had
none in the sample (small sample: 15 steps).

**The ticket's worst site is not a junction handover.** Seed 465737683 (689, 186) is the inside of a bend (radius 22.6 m)
over a tunnel portal (bore from arc 490.4). On the unrounded world (`ridgeRoundM` 0, the world BUG-258 measured) it is a true
8.0 m jump: lateral 22.9 m > radius, so the nearest-point foot jumps across the bend from arc 505 (12.4 m into the bore, funnel
floor lifted 15 m) to arc 469 (outside). Today the lateral is 21.8 m < 22.6 m: no jump, but a 9 m ramp over 0.8 m (1.4 m per 0.1 m).

### Mechanisms
1. **Portal mound face (designed).** `_boreNotchCS` holds the skin over the tube at least `R + BORE_MOUND_M` (9.5 m) above the
   deck from the portal line on; outside the span the ordinary cut. Step = √(9.5² − lat²) at the portal line (9.1 m at lat 1.5).
   The BUG-81 comment says it hides behind the portal collar (R + 2.6). Not a defect; the census now names it apart.
2. **Bore funnel, two ways.** (i) In `_sampleCarve` a winner inside a bore span returns its funnel ALONE: no rivals, connector,
   POI or junction pad. In `_carveCrossSectionBlended` a rival inside a bore span contributes RAW. So where ownership flips
   between a bored pass and another pass, or at a portal line where a rival's bank reaches, the two sides compose different
   things. Seed 308883464 (−6.7, −833.2): portal line at lat 30 m, 2.2 m; with rivals off, 0.07 m. Seed 170475908
   (1342.9, 1891.1): flip from a bored run (35.8 m in) to an open one, 8.2 m. (ii) The funnel's rise is
   `BORE_NOTCH_SLOPE` (1.2) × arc into the bore, and the arc is the projected foot's: inside a bend its rate is R/(R − lat)
   per metre walked (×28 at the ticket's site, measured 26–28), and past the centre of curvature it jumps.
3. **Hairpin centre (union ramp + arm flip).** A self-pass rival's weight (BUG-130) is
   `s((footHW − d)/3) × max(s(prom/2), s(1 − (d − dW)/2.5) × s(prom/TIE_PROM_M))`, `TIE_PROM_M` = 0.1 m. Near the centre of a
   hairpin the distance to the run is almost flat over the whole turn, so the bump between the two passes (prominence) falls to
   0 and the loser's weight goes 1 → 0 within 0.1 m of prominence. The ground moves by (difference of the two banks) × Δweight:
   seed 438589918 (−1262.8, 1569.5), passes at arc 379 and 408 both 12.2 m away, banks −6.1 vs −2.0 m, weight 0.94 → 0.06 in
   0.15 m, ground +3.7 m. At a flip whose loser already has ~0 prominence the weight is 0 on one side: a true jump (seed
   170475908 (1308.1, 1873.7), 7.3 m, rivals 0 | 1). The four ramps all sit at lat 11.7–12.0 m. BUG-130 left this ("the
   hairpin apex's flat-distance case, not chased").
4. **Bend's centre of curvature ("sweep").** Lat ≈ R (14.4 / 14.4 m and 20.5 / 20.7 m): the foot sweeps at R/(R − lat), so the
   grade and camber the section reads change steeply. Continuous; ≤ 2 m per 0.1 m.

### Options (each changes the ground; none built)
- **N1, bore rivals:** a bored pass contributes its funnel to the union instead of raw, and a bored winner's funnel unions with
  its rivals outside the mound radius (the mound itself stays unblended). Removes 2(i). Look: the funnel continues past the
  ownership line into the neighbour's bank, out to its own toe. Two functions in `src/road.js`.
- **N2, portal-plane funnel:** measure the funnel's rise from the portal plane (straight distance along the portal's tangent),
  not along the projected arc. Removes 2(ii) (the ticket's site). Look: on the inside of a bend the funnel floor rises with
  straight distance from the portal. One function.
- **H, hairpin centre:** the tie term must not switch on prominence at the flat-distance point, but BUG-130 found that dropping
  the prominence gate pops passes in at their birth. Needs a prototype sweep (a wider `TIE_PROM_M`, or a gate on the arc
  separation of the two passes); not a one-line fix.
- Sweep: lowest priority (continuous, 4 per world).

## Tracker
- [x] Each cause measured apart (count per world, worst height) — 2026-12-01, 24 random worlds
- [ ] The 7.5 m step at seed 465737683 (689, 186) gone
- [ ] Steps per world down, road deck unmoved (0.000 m), MESH == PHYSICS held
- [ ] Before/after sheet on random seeds

## Decisions
None yet. Waiting: which option (N1 / N2 / H) to prototype first.

## Open questions
- Is the portal mound face (43 per world, 7–9 m, at the portal line behind the collar) accepted as designed (BUG-81 item 5)? The
  census counts it apart and does not call it a defect.

## Links
BUG-258 (the census and its sheet) · BUG-130

## Files
`src/road.js` (`_sampleCarve` bore loop, `_boreNotchCS`, `_carveCrossSectionBlended` rival loop, `_resolveRoadSurface` rival
weights) · `test/bug261-step-census.mjs` (rainy-day census by cause)

## Log
- 2026-11-24: minted from the BUG-258 study's report.
- 2026-12-01: re-measured on main eb9d0b68 (24 random worlds): 78 steps/world, 43 of them the designed portal mound face; no
  junction handover found; the ticket's site is a bore funnel inside a bend. Stopped before building (several designs, each
  changes the look). Census tool 48ca3692. Unverified: no pictures; sample is 15 non-portal steps.
