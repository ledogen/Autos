---
id: BUG-261
type: bug
status: closed
severity: minor
opened: 2026-11-24
source: orchestrator, 2026-11-24, from the BUG-258 crease census (200 random worlds, branch proto/bug-258-jagged-edges @ 39952246)
relates: BUG-258, BUG-130, src/road.js
---
lane: engine & world

# BUG-261: The ground jumps at carve handovers and switchback arm flips

## Next steps
**Owner drive:** take a tunnel mouth that sits beside another road (seed 484467394, the portal near (325, −1953) is one)
and say whether the ground beside the mouth now reads as one earthwork. N1 is the built behaviour (DEC-603); the census no
longer counts a portal's mound face (DEC-604). After the drive: option H (hairpin centre), and the residual below.
Residual found 2026-12-03 (not N1's, before = after): at seed 170475908 (−920, −1954) a 7.7 m step on the portal line,
16 m off the road, where the approach rides FILL: inside the span the funnel returns raw because its floor is above the hill.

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

### Prototype N1 / N2 (2026-12-01, branch `land/bug-261-carve-handover`)
N1: `_boreSkinCS` (shared by physics `_sampleCarve` and the mesh carve table) unions a bored winner's funnel with its rivals
outside the mound radius (rivals fade in from the mound's edge, 9.5 m), and keeps the rivals past the funnel's own toe; in
`_carveCrossSectionBlended` a bored rival contributes its funnel instead of raw. N2: `_boreNotchCS` lifts by the probe's
straight distance in from the nearer of the two portal planes. With both off: `fingerprint-world` ALL IDENTICAL to main.

Census, same 24 seeds and sampled chunks (per world, jump median / p90 / worst):

| cause | main | N1 | N2 | N1 + N2 |
|---|---|---|---|---|
| all steps | 78 | 67 | 78 | 69 |
| portal mound face (designed) | 43.1 · 7.4/8.5/9.1 | 43.1 · same | 43.1 · 7.4/8.5/9.1 | 43.1 · 7.4/8.5/9.1 |
| bore funnel | 11.0 · 2.3/2.9/8.2 | **2.2** · 0.5 | 11.0 · same | **4.3** · 0.9/0.9/1.5 |
| hairpin union ramp | 10.5 · 1.8/1.8/2.9 | 8.3 · 1.3/1.8/2.9 | 10.5 | 8.3 |
| hairpin arm flip | 6.5 · 4.8/4.8/7.3 | 6.5 | 6.5 | 6.5 |
| sweep / stream | 4.3 / 2.2 | same | same | same |

The five named sites: 170475908 (1343, 1891) 8.2 m → gone with N1 (N2 alone: unchanged). 308883464 (−7, −833) 2.2 m → gone
with N1 (N2: unchanged). 465737683 (687, 186): today a 1.4 m-per-0.1 m ramp, not a jump; N1 unchanged; N2 alone moves it to a
NEW 1.2 m true step at (692, 186) (the foot flips across the bend's centre between a bored and an open arc); N1 + N2 leaves
ramps only (1.3 m per 0.1 m). The hairpins 170475908 (1308, 1874) 7.3 m and 438589918 (−1263, 1570) 2.9 m: unchanged by
either (option H).

Costs, earthwork within 60 m of every portal (685 portals, 24 worlds): N1 cut +0.12 % (+40 m³ per portal), area cut deeper
than 0.5 m +0.04 %; N2 cut +3.7 % (+1194 m³ per portal, worst world +11.8 %), deep area +0.6 %; N1 + N2 +3.8 %. Worse
anywhere: N1 none in the census (8cceef0a: past the funnel's own toe the rivals still count — a self-pass rival dropped out there,
a 2.5 m step at 484467394 (325, −1953) — and a run end at an underground junction counts as bored, which kept tunnel-x-junction
green). Known N1 residual: where a funnel RETIRES into the hill it still falls through as today, so a self-pass rival can
still step there; N1 + N2 shows one such, 1.3 m at 484467394 (323, −1948) (N2 keeps funnels alive further). N2: two designed portal mound faces get smaller and move (8.4 → 4.4 m, 7.0 → 3.4 m); the new 1.2 m step
above; and visibly, on s1, the spur over a 27 m bent bore is cut down to a notch behind the portal. No DEC-538..544 limit is
an earthwork-volume limit; their gates ran green in every config below.

Gates (`--serial`, options on through a NODE_OPTIONS preload, `wip/bug-261/preload.mjs`): off, 158 affected —
`RUN-ALL: 155/156 gates green — FAILED: road-battery-gates.mjs` (road-clearance only, BUG-274; vertical-curvature PASS).
N1, 104 road/terrain gates — `RUN-ALL: 101/102 gates green — FAILED: road-battery-gates.mjs` (road-clearance only).
N2 — road-battery-gates (road-clearance only) and **tunnel-x-junction**: seed 663486240 (−2121, 1996) skin 0.27 m under the
gate's funnel floor 15 m from an underground junction 36 m in (the gate models today's arc-measured funnel; N2 rises slower on
a bend, so it reaches lower over the chamber — DEC-494 territory); the rest green (run split in three after an outside kill).

## Tracker
- [x] Each cause measured apart (count per world, worst height) — 2026-12-01, 24 random worlds
- [ ] The 7.5 m step at seed 465737683 (689, 186) gone — 2026-12-03: worst jump within 3 m 8.05 → 4.44 m; a 1.43 m
  bend-sweep funnel step stays there (the N2 case, not built)
- [x] Funnel steps per world down, road deck unmoved, MESH == PHYSICS held — 2026-12-03, 32 worlds: 9.9 → 5.0 bore-funnel
  steps per world, no new step anywhere; mesh vs height query ≤ 1.4e-5 m at every handover; window delta 0
- [x] Before/after sheet on random seeds — 2026-12-01, `wip/bug-261-sheets/` (main checkout)
- [x] Owner pick — N1 alone (DEC-603); N2 deleted
- [x] Census stops counting the portal mound face (DEC-604)
- [ ] Owner drive past a tunnel mouth beside another road

## Decisions
Orchestrator, 2026-12-01: prototype both N1 and N2 behind params (off = today), sheets for the owner. The pick is the owner's.
DEC-603 (owner, 2026-12-03): N1 alone ships. DEC-604 (owner, 2026-12-03): a portal's mound face is designed, not a step.

## Open questions
- The fill-at-portal step (seed 170475908 (−920, −1954), 7.7 m): a new cause, not yet a design question.

## Links
BUG-258 (the census and its sheet) · BUG-130

## Files
`src/road.js` (`_boreNotchCS`, `_boreSkinCS`, `_carveCrossSectionBlended` rival loop) · `src/terrain.js` (carve table calls
`_boreSkinCS`) · `test/bug261-step-census.mjs` (rainy-day census by cause; the summary leaves portalMound out, DEC-604)

## Log
- 2026-11-24: minted from the BUG-258 study's report.
- 2026-12-01: re-measured on main eb9d0b68 (24 random worlds): 78 steps/world, 43 of them the designed portal mound face; no
  junction handover found; the ticket's site is a bore funnel inside a bend. Stopped before building (several designs, each
  changes the look). Census tool 48ca3692. Unverified: no pictures; sample is 15 non-portal steps.
- 2026-12-01: prototypes N1 + N2 behind params (7ffc70ee..8cceef0a); off = fingerprint-world ALL IDENTICAL. Census/costs above;
  sheets `wip/bug-261-sheets/` (main checkout; data + scripts in its `data/`). Gates: see the report. Unverified: no drive; N1
  retired-funnel residual; the census samples 40 chunks per world (31 non-portal steps).
- 2026-12-03: N1 built in, N2 + both switches deleted, census excludes portal mound faces (b2b82166). 32 worlds (24 + 8 random):
  funnel steps 9.9 → 5.0/world (24 old seeds 8.8 → 4.4; the census samples moved with main's network), all steps 42 → 36.
  fingerprint-world: surface + carve differ on 3 windows, rest identical; physics identical. Cut near portals +0.09 % (8 new
  seeds). `run-all --changed` 103/103 green (tunnel-x-junction included). Pictures `wip/bug-261/n1/s484467394-{before,after}.png`
  (main checkout): the toothed wall left of the portal is a smooth slope. Unverified: no drive.
- 2026-12-21 — closed under ship mode (DEC-810): fixed on main (DEC-603/604, N1 is the built behaviour); the owner's drive and option H are post-alpha.
