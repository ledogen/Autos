---
id: BUG-258
type: bug
status: closed
severity: major
opened: 2026-11-24
source: owner, 2026-11-24 — "Make a new ticket for smoothing out jagged edges and terrain and use these locations as an example of where there are jagged edges. another example is here: 3435846510 -2835 670. I've been noticing these for a while and it bothers me. It seems like they appear sometimes just at really sharp crests that generate naturally, but mostly from the intersection of two different earthworks"
relates: BUG-64, BUG-130, FEAT-77, src/terrain-height.js, src/road.js, src/water.js
---
lane: engine & world

# BUG-258: Jagged terrain edges where two earthworks meet

## Next steps
On main: part (A) since 2026-11-24 (0476fa73, land/bug-258-bank-cliff) and part (B) since 2026-11-29 (3bf02a31, land/bug-258b-ridge-round). The two unticked landing boxes are now true. Remaining red gates belong to BUG-273 and BUG-274. The branch `proto/bug-258-jagged-edges` (15 commits ahead of main) is the earlier exploration, not the landed code.

## Summary
A jagged edge is a CREASE (the slope jumps across a line) or a STEP (the ground jumps) that the 1 m terrain mesh
draws as a zigzag. Measured over 200 random worlds, most crease length is natural: the ridged noise makes true knife
ridges. Where two earthworks meet, the worst cases are a junction bank cut off standing (a cliff of up to ~3 m) and
a switchback's two fills meeting in a hard max. A road's own bank and the stream channels are tighter than the 1 m
mesh can draw, and none of the proposed fixes touches those.

## Description

### How it was measured (2026-11-24, main 012d3dcc)
`test/bug258-crease-census.mjs` (a rainy-day script, not a gate) samples the composed ground on the mesh's own grid:
integer metres, every cell split along (x, z+1)–(x+1, z) as `THREE.PlaneGeometry` does. A **crease** is a mesh edge
whose two triangles' normals differ by ≥ 12° (the dihedral angle). Connected crease edges form one segment (its
length = its extent). A **step** is a segment where the function itself jumps > 0.5 m within 0.1 m. Each crease edge
is classed by the source it disappears without: the raw ground already has it (natural); the POI bench, a junction pad,
the stream carve, or the road union's rivals switched off moves it by > 40 %; otherwise it belongs to one road's own
cross-section. The census covers 200 random seeds (`wip/bug-258/seeds.txt`; seed 6 excluded), the player's story
region (spawnDecision, region roads + POIs, streams carved). It samples 30 random 64 m chunks that a road's earthwork can
reach plus 10 of the rest, and scales each stratum to the 2500 m region.

### Census (200 random worlds, per world)
All creases are ≥ 12°. "All" counts segments ≥ 3 m long. "Sharp" counts segments ≥ 10 m long whose worst edge is ≥ 30°,
over the whole region; "near roads" restricts "sharp" to the chunks a road's earthwork reaches. km = metres of crease
per world. The region is 19.6 km².

| cause | all: km / share | sharp: km / share | sharp near roads: km / share | worst edge median / p90 | length median / p90 |
|---|---|---|---|---|---|
| natural knife ridge | 289 / 66 % | 208 / 82 % | 78 / 72 % | 43° / 66° | 29 / 68 m |
| stream channel | 59 / 13 % | 21 / 8 % | 7.1 / 7 % | 37° / 59° | 19 / 44 m |
| one road's own bank (beyond 10.5 m) | 38 / 9 % | 13 / 5 % | 13 / 12 % | 39° / 59° | 22 / 51 m |
| one road's core edge / cut foot (≤ 10.5 m) | 41 / 9 % | 3.2 / 1 % | 3.2 / 3 % | 38° / 63° | 20 / 57 m |
| **two earthworks**: road × road union | 7.5 / 2 % | 3.0 / 1 % | 3.0 / 3 % | 41° / 64° | 18 / 37 m |
| **two earthworks**: road × stream, road × POI bench, junction pad | 3.1 / 1 % | 1.0 / 0.4 % | 1.0 / 1 % | 45° / 67° | 24 / 45 m |
| **step**: junction bank cut off at the 36 m footprint | 0.76 / 0.2 % (27 per world) | 0.74 | 0.74 / 1 % | 68° / 90° | 26 / 53 m |
| **step**: other (switchback flips, carve-path handovers) | 2.2 / 0.5 % (76 per world) | 2.2 | 2.2 / 2 % | 100° / 125° | 28 / 52 m |

So two earthworks meeting (union + road × other + the footprint cliff) are 4–5 % of the sharp creases near roads.
They are among the sharpest, though, and the two steps are the only edges where the ground actually jumps.

### What makes each edge (numbers from the example sites)
1. **Natural knife ridges (the largest share).** `coarseHeight` takes `1 − |n|` per octave. That is a true crease where
   `n = 0`, at every scale: at 1 cm sampling the slope still jumps 22.8° | −23.5° (46°) at the owner's site (−2818, 696).
   This is not under-sampling. Octave 3 (250 m wavelength) is at n = 0.0005 there. Where one simplex kernel dominates,
   the zero line is STRAIGHT and often axis-aligned (x ≈ −2823 runs N–S for 120 m). That looks man-made: a knife ridge that
   reads like an earthwork edge. At the owner's site (±48 m): natural creases of 46–72°, 50–140 m long. Its road (at
   x ≈ −2790) contributes only 15–19° cut-foot creases. The other feature there is a pond basin. Ponds do not carve the ground.
2. **A junction bank cut off standing (a step).** Near a junction `_carveCrossSection` widens the core by `jc.widen`, which
   also pushes the toe cap (`carveHalfWidth + maxEmbankmentToe + DEEP_BANK_TOE_EXTRA`) past the resolver's footprint
   (`_resolveFootHW()` = 36 m). The resolver stops at 36 m while the bank still has weight 0.15. So the fill ends in a
   cliff: 3.03 m at seed 308883464 (−557, 163), 38 m long; 1.76 m at seed 81975313 (−2030, 418), where it meets a stream.
3. **Two earthworks meeting in a hard max/min.** `_carveCrossSectionBlended` unions fills by max and cuts by min. Where
   one bank takes over from the other, the slope jumps by the difference of their slopes. At the switchback, seed
   1946683182 (−1247, 1200), two passes of one run (fills 9.15 / 9.24 m) cross: the slope goes 0.04 → 1.53 (a 55° jump),
   33 m long.
4. **One road's own bank.** It is C1 in the maths: the smoothstep weight has zero slope at the core edge (8 m). But its
   curvature there is 6·depth/ramp², about 0.5 /m for a 5 m cut. That is a ~2 m fillet the 1 m mesh draws at 15–23°.
   The bank creases further out sit where the toe cap engages.
5. **Stream channels.** The bank weight is linear (C0 at the lip and at the top of the bank), and the channel is narrow
   for its depth. A smoothstep bank (prototype `streamBankSmooth`) did not help: 181 → 176 m at seed 81975313.
6. **Other steps** (switchback arm flips, the BUG-130 family; a leg-carve vs junction-carve handover, e.g. seed 465737683
   (689, 186), 7.5 m) are separate sources, and none of the fixes below touches them.

### Fixes prototyped (proto branch, each param-gated and off by default)
| | change (one place, MESH == PHYSICS by construction) | measured | moves | cost |
|---|---|---|---|---|
| (A) `carveToeInFoot` | `toeExt = min(toeExt, _resolveFootHW())` in `_carveCrossSection`: the bank's weight reaches 0 inside the resolver's footprint | seed 308883464: the 3 m cliff (48 m of step) → none | ground ≤ 4.2 m where the cliff stood; deck 0.000 m | one `min` per sample: 0 (estimated) |
| (B) `ridgeRoundM` | `\|n\|` → `sqrt(n² + ε²)` in `coarseHeight`, with ε = ridgeRoundM · freq · 3 per octave (the ridge is rounded over ~ridgeRoundM metres) | owner's site: natural creases 287 m → 7 m, worst 55° → 13° (4 m). Seed 292410072: 74° → 21° (4 m is short of a 74° jump: ~6 m) | ridge tops ≤ 2.8 m lower (4 m); ≤ 1 cm elsewhere; **routes and the water network re-derive** (a new stream at sites 1 and 4) | raw height 1.65–2.4 ms per 4225-sample chunk either way: not measurable (measured) |
| (C) `carveUnionBlendM` | the takeover in `_carveCrossSectionBlended` blends over k m of height (`_blendMax`: equal where the banks meet, exact max once they differ by k, k → 0 at the shoulder) | switchback: the 44° crease gone at k = 6, but the site's union creases total 132 → 147 m; k = 10 makes new ones | off-deck ≤ 1.7 m, deck 0.000 m | a few flops per rival per sample: < 1 % of the 2.9 µs carve sample (estimated) |

What none of them fixes: one road's own bank fillets, stream channels, the other steps, and any crease where two
sources merely coincide. A mesh-side fix (flip each cell's diagonal to follow the crease) would cover every source.
It is fenced: Box3D's heightfield has a fixed split, so MESH == PHYSICS (DEC-069) would break by up to ~0.3 m at a crease.

### Fences (decision records)
- DEC-260 (fix by construction, never averaged away): (A)–(C) change the defining functions, so the ground is C1 by
  construction. A smoothing or blur pass over the heightfield would violate it.
- DEC-069 (MESH == PHYSICS): holds. `height()` is the one function for the Worker, the main thread and the headless
  gates, and the carve functions are shared by `_sampleCarveWorld` and `_buildCarveTable`.
- DEC-065 (no longitudinal grade smoother): untouched. Nothing here touches a road's profile, and the deck moved 0.000 m in every A/B.
- `ridgeSharpness` 1.6 is the "P7-3 calibrated lock" terrain character. (B) changes the raw world, so routes and streams
  move. That is the owner's call.
- The POI pad / driveway carve (another lane, in flight) is not touched by any of the three.

## Tracker
- [x] Reproduce at the owner's site and the BUG-64 sites; name the cause of each edge (2026-11-24)
- [x] Census over random seeds: how often, how tall (200 worlds, 2026-11-24)
- [x] Fix proposed to the owner with screenshot sheets (MESH == PHYSICS holds) — card `bug258-jagged-pick`
- [x] (A) bank-cliff fix built as code, gate `junction-bank-cliff` (2026-11-24)
- [x] (A) affected gates green + fingerprint-world vs main, landed
- [x] (B) decided: 4 m, offset knob declined (DEC-502, 2026-11-25)
- [x] (B) built on `land/bug-258b-ridge-round`; ridgeRoundM 0 reproduces main's fingerprint bit for bit (2026-11-26)
- [x] (B) owner: work toward B2, re-pick the tutorial seed (DEC-513, 2026-11-27); branch at B2
- [x] (B) tutorial seed searched on B2 (334 random seeds), top 3 with sheets → owner card (2026-11-27)
- [x] (B) owner picks the seed (B 2557780911, 2026-11-28); pinned in data/tutorial.js + test/tutorial-seed.mjs (DEC-526)
- [x] (B) router-unrounded variant B1 built and measured against B2 (2026-11-26)
- [x] (B) B1's red gates classified (Log 2026-11-26 b); seed-reroll re-pinned
- [x] (B) B2's reds classified (Log 2026-11-27); 3 fixed/re-pinned (vertical-curvature open, scenario-route, camp-reach) + story-start-clear ruler
- [x] (B) owner rules the three limits and three defects (card bug258-three-limits, DEC-538..544, 2026-11-28); applied 2026-11-29
- [x] (B) landing run after main merge: 171/174, tutorial seed re-verified (2026-11-29)
- [x] (B) expedition-camp seed 2611481022 sibling-leg return: fixed, own road first per DEC-540 (0336d160)
- [x] (B) landed

## Decisions
- 2026-11-28, owner (card bug258-three-limits): "3. sure but with a buffer maybe '10m inside the wall' / all else approved" (DEC-538..544).
- 2026-11-24, owner (card bug258-jagged-pick): "2. Build (A) only: the bank-cliff fix, no change to the raw world" — "start with A since its a pure bug fix and put it on main."
- 2026-11-24, owner: BUG-64 closes; overlap walls stay in FEAT-77; this ticket covers the jagged edges, with BUG-64's sites as examples.

## Open questions
- expedition-camp seed 2611481022 (Next steps): land known-red, or returnPoint prefers the truck's own road first.

## Links
Sheet `wip/bug-258/sheet.jpg` (worktree `/Users/ledogen/CodeShit/CarGame-bug258`, git-invisible). Census logs
`wip/bug-258/census-{a,b}.jsonl`. Tools: `wip/bug-258/{ab,transect,shade,ridge,cost,shots,sheet}.mjs`. Census and
summary: `node test/bug258-crease-census.mjs census|site|summary`.

## Files
`src/road.js` (`_carveCrossSection` toe cap: (A)) · `test/junction-bank-cliff.mjs` (gate) · `src/terrain-height.js` (`coarseHeight`) · `src/road.js` (`_carveCrossSection`, `_carveCrossSectionBlended`,
`_resolveFootHW`) · `src/water.js` (`streamCarveSample`) · `test/bug258-crease-census.mjs`

## Log
- 2026-11-24: opened from the owner's answer on card bug64-walls-pick.
- 2026-11-24: measured (lane p, branch proto/bug-258-jagged-edges): census of 200 random worlds, 6 sites sheeted
  before/after. Prototypes are param-gated and off, so main's behaviour is unchanged. No gates run, nothing for landing.
- 2026-11-24: (A) built (lane p, `land/bug-258-bank-cliff`): `toeExt` capped at `_resolveFootHW()`, no param. Gate
  `junction-bank-cliff` (3 story regions, every junction leg): main 45 / 61 / 46 cliffs, worst 6.41 / 5.67 / 6.35 m
  (3.20 m at (−557, 163)) → 0; deck 0.000 m. Affected gates + fingerprint held at the orchestrator's word (owner playing).
- 2026-11-25: fix (A) looked at, "All good". (B) picked at 4 m (DEC-502): landing branch next.
- 2026-11-26 (lane a, `land/bug-258b-ridge-round` @ e74f6bf3, off main 82aba641): ridgeRoundM = 4 default, route workers
  get it at init, `truncatedHeightField` now calls coarseHeight (its hand copy would miss the knob). No coarseOctaveOffset.
  rr 0 = main bit for bit (fingerprint-world). 3 random seeds, rr 0 → 4: streams +0.3 / +2.1 / +8.2 % m, roads −1.7 / −0.7 /
  −1.8 % km, nodes 71→65 / 73→66 / 70→70. Gates 144/162: re-fixed x-junction (BUG-179 two-leg bends) + tunnel-x-junction
  (re-picked seeds); still red, all green on main: vertical-curvature (2.33 /m open-road crest, seed11), road-clearance,
  road-overlap-join, road-loop-trim, bank-steps (10 > 7), connector-bend-bumps, road-pad-fill, rockslide-physics,
  scenario-route, expedition-camp, story-start-clear, seed-reroll, tutorial-seed, demolition-site, paper-guide-keep,
  camp-reach. Log `wip/bug-258/gates-land.log`; sheet `wip/bug-258/land-sheet.jpg` (worktree, git-invisible).
- 2026-11-26 b (lane a, head 93d5bd1a): B1 = router corridor field unrounded (4f8604aa). Field gap rounded vs not: p50 0.2 m, p99 1.6 m,
  p99.9 2.5-3.0 m (≈1.44 m per octave crest, 5.7 m only at the noise origin). 3 seeds roads −2.6/+0.04/−0.5 %, nodes −2/0/0 (B2 −1.7/−0.7/−1.8 %,
  −6/−7/0); fingerprint sections differ in all 6 windows for both (surface moves by design). Gates 151/162 (B2 146): red connector-bend-bumps
  (capture node now a T; class-4 grade +0.2 %), rockslide replay, story-poi + multi-drop-tour + paper-reroute (seed 6/3200351065 planners),
  expedition-camp, demolition-site, camp-reach, stream-carve (1/368 probe 1.08 m), tutorial-seed. seed-reroll re-pinned 873064618 (82af9929).
- 2026-11-27 (lane a): branch → B2 (reverted B1 4f8604aa/93d5bd1a), main merged. Affected gates 148/162 → fixes: 9fb718ae
  vertical-curvature reads the deck probe within 5 cm of a span (seed 11's 2.33 /m "crest" was the hill's skin at a portal face
  on the sample grid; the wheel query uses the probe); 24899960 scenario-route 4 poses re-extracted (same runs, 1.6-11.9 m);
  dcfec117 growArea bisects ρ to 1 cm (a 3-front ball fell > 1 m short, seed 6 655/656 m); 0a70e41c story-start-clear ruler
  362666972 → 3752065126. Re-runs green (scenario-route, camp-reach, camp gates; vertical-curvature open). Still red, B2-caused,
  code unchanged: vertical-curvature bore 0.041 > 0.040 /m (seed 3 portal, main 0.036) · road-clearance 2 pairs, two legs of one
  node (24.0 / 26.6 m vs 28.5) · connector-bend-bumps 2 pinned sites gone + class-1 3872516096 banks/bump/field (field 2.0 cm) ·
  road-pad-fill aspect 41 > 40 (seed 7 pad) · expedition-camp 3 seeds, fade return on the row's road 135-238 m away (rule 100 m) ·
  demolition-site turn-back premise at reqSigns@54 · paper-guide-keep (seed 1's tie gone; FEAT-311 12 rises). Instance gone, re-pin
  by census: road-loop-trim (2 of 4 sites), road-overlap-join (its one pair). bank-steps 7 → 10 sites: rate main vs B2 pending.
  tutorial-seed red until the owner's pick. paper-reroute (BUG-267) green. Log wip/bug-258/gates-b2*.log.
- 2026-11-28 (lane c, merge 7f316ea4): main merged clean. Seed B re-walked on the merged tree: every card figure the same
  (7.04 km, longest 1.75 km, 1436 hard m, 24.5/24.5 %) except mom's-door sun now behind a tree (block 15.3° vs 13.9°;
  the joint's sun still clear). Pinned b1fb1172 (DEC-526). Re-pins: road-loop-trim 6f74835f (2 sites route loop-free,
  + 2859146312), overlap-join 714a0dae (promoted T moved 62 m), demolition-site 0807079d (turn-back premise), paper-guide-keep
  d77bb5ef (tie → seed 24) + fix 3d5e6c50 (distancesLeft matched a twice-driven road's first pass: 12 rises → 0).
- 2026-11-28 b (lane c): the four lane reds are PRE-EXISTING classes rounding moved onto pinned sites (rr0 = main's terrain;
  censuses in wip/bug-258/c/). poi-pad-spike: the 0.149 m vertex is a driveway mouth flush with the asphalt (DEC-498), 0.15 m
  over the no-pad shoulder; the gate's envelope omits driveway designs: 8/8 random seeds at rr0 read 0.148-0.150 m. vertical-curvature: 12 seeds bore
  sharpest 0.035 (rr0) vs 0.036 (rr4). road-clearance: gated shared-node pairs 2/10 seeds rr0, 0/10 rr4. connector-bend-bumps: class-1
  banks disagree at gentle connectors on main too (792126976 (435.9,109.4) 0/8.29°; 930855748 (-114,-569) 0/5.04°); 2 gone sites re-pinned 77d6a87c.
- 2026-11-28 c (lane c): poi-pad-spike green 152d8308: the band takes each bench's driveway design (road-carve.js driveAt, less
  the clearance eased by its s, as _withPoiPad grades it) + a check that ground + 0.2 m at the widest mouth vertex still reads as
  a spike. Census 10 random seeds × 2 terrains: pad-only band worst 0.126-0.151 m (18 of 20 windows) → 0.000 m with driveways.
  BUG-275 bank mean landed (58d9fb31); BUG-273 and BUG-274 stopped with diagnoses in their tickets.
- 2026-11-29 (lane b): merged main (53483c43, clean). 809e89c0 bank-steps 7 -> 10, pad-fill aspect 40 -> 45, expedition-camp own-road
  return = first spot within 10 m of the 10 m-inside line; DEC-538..544 0d0e3e17; BUG-277 opened, BUG-275 closed. tutorial-seed green
  post-merge (7.02 km). Landing run 171/174: bank-steps 10, pad aspect 41.1, connector-bend-bumps green; red vertical-curvature
  (BUG-273), road-clearance (BUG-274, 2 pairs), expedition-camp seed 2611481022 (sibling-leg return, pre-existing on the branch;
  main green on its 8 seeds). Probe wip/bug-258/ec-probe.mjs.
- 2026-11-29 (lane b): 0336d160 returnPoint returns on the row's own road (road of the nearest barricade within 60 m), falling
  back to the nearest spot of any road (DEC-540). expedition-camp green on all 8 seeds. Affected run (41 gates, --serial)
  started detached, log wip/bug-258/ec-gates.log; not finished at hand-off.
- 2026-12-01 — reconciled against main: both land branches are merged into main (ridgeRoundM and test/junction-bank-cliff.mjs are present). proto/bug-258-jagged-edges is 15 commits ahead of main and was not merged as such.
- 2026-12-01 — orchestrator: closed. (A) on main 0476fa73 (11-24), (B) on main 3bf02a31 (11-29). The two remaining red gates are BUG-273 and BUG-274 (DEC-544).
