---
id: FEAT-302
type: feature
status: closed
severity: major
opened: 2026-11-19
source: owner, 2026-11-19 (inbox) — "I think we could rework pads in general to move the pad back a little bit, increase its size a little bit, and then actually build a driveway. I'm only talking pushing the pad back maybe two, three meters. I think when you get away from the road a little bit, you can take a lot more freedom with the pad making Without doing too much earthwork and then connecting it with a driveway or something It would also be a little more fun to drive on occasion. Some POIs have parking lots, so you have to think of how the driveway should logically attach to the parking lot so that you can access all the spaces."
relates: DEC-440, BUG-243, BUG-214, FEAT-71, FEAT-294, src/poi.js, src/terrain-physics.js, src/road-carve.js
---
lane: engine & world (world-gen; Opus)

# FEAT-302: Rework POI pads: set back 2-3 m, a little bigger, a real driveway; parking lots get a logical driveway

## Next steps
**Landing prep (DEC-517), branch `land/feat-302-driveway` in `CarGame-feat302`.** Main merged, `?drive=inherit` removed (gravel is the one behaviour). Gate `test/poi-driveway.mjs` (reachability, grade, cross slope, stalls, water) green on 35 random seeds; a set-back pad's driveway never crosses water (the site falls back instead); `tutorial-seed` re-pinned (the joint moved 28 m on its own edge, every leg unchanged). Then: the orchestrator smokes and lands it; the owner's open calls below stay open.

Earlier: rework 1 (terrain gravel paint) and rework 2 (flat grey skin, sheet-2) were rejected; see Decisions and DEC-498.

## Summary
Owner's words:
> I think we could rework pads in general to move the pad back a little bit, increase its size a little bit, and then actually build a driveway. I'm only talking pushing the pad back maybe two, three meters. I think when you get away from the road a little bit, you can take a lot more freedom with the pad making Without doing too much earthwork and then connecting it with a driveway or something It would also be a little more fun to drive on occasion. Some POIs have parking lots, so you have to think of how the driveway should logically attach to the parking lot so that you can access all the spaces.

### The scribe's reading
- Move every POI pad back from the road by about 2 to 3 m ("I'm only talking pushing the pad back maybe two, three meters").
- Make the pad "a little bit" bigger.
- Connect the pad to the road with a real driveway (a short paved or dirt strip, with a gradient the truck can climb), not a pad butted to the shoulder. Reason given: away from the road the terrain tolerates more freedom with little earthwork, and it is "a little more fun to drive on occasion".
- Parking-lot POIs: the driveway must attach so that every space is reachable (a lot with one entry drives a loop or a spine, not a dead-end past one row).

BUG-243 (the service station's pad) is the first case of the same thing.

## Description
### Design note (prototype, 2026-11-22, branch `proto/feat-302-pad-driveway`)
- **Set-back.** A lay-by pad's near side sits `poiPadGap` 0.6 m plus `poiPadSetback` past the road's shoulder edge. Today the pad is 3.1 m from the asphalt; set B makes it 6.1 m.
- **Size.** Every pad kind grows by `poiPadGrowLen` along the road and `poiPadGrowWid` across it (set B: 14 x 8 becomes 16 x 9, the farm pad 22 x 11.2 becomes 24 x 12.2).
- **Height.** A set-back pad no longer has to sit at the road's height. It stands at the middle of the ground's range under it (that halves its worst cut or fill), held within 15 % x the set-back of the road's top at the pad's middle and both its ends (set B: within 0.45 m).
- **No site lost.** Where a set-back pad fails the 3 m earthwork cap on both sides of the road, that site keeps today's lay-by (today's size, at the road's height, no driveway). So the pool never shrinks and every seed still places all 27 POIs. The cost: only about a third of POIs set back (table below).
- **The driveway, rework 2026-11-24** (`road-carve.js driveAt`, carved by `road.js _poiPadCarve`; the owner's rejection in Decisions). It runs from the ribbon's (asphalt) edge to the pad's near side: 2.5 m of shoulder, the 0.6 m gap and the 3 m set-back, 6.1 m in all. 4 m wide (`poiDriveW`), centred on the pad, unless the POI's model has parking spots or pumps: then it spans all of them along the road. Its mouth flares 2 m each side at the road (`poiDriveFlare`), narrowing as (1 - t)^2 like a junction's fillet.
  - **Surface.** At the road end it is the road's own plane: the asphalt top at the ribbon edge plus the road's cross slope there (crown + camber), sampled every metre across the mouth, so the road's grade and a bend are followed. It blends to the pad's flat top by smoothstep(t), t = 0 at the ribbon edge, 1 at the pad. Smoothstep's ends have zero slope, so the surface is tangent to the road's plane at the edge and to the pad at the pad: no step, no crease. The idea is the junction mouth's (the pad on the leg's own deck, easing away); the code is new and small, because the junction pad machinery is built round graph nodes and ruled multi-leg blends, which a driveway is not (no network change).
  - **Flush with the asphalt.** The ground is the drivable surface on a driveway, so its dirt sits AT the asphalt's top at the edge (no 0.15 m drop onto the shoulder) and eases to the pad's 0.15 m clearance by the pad. To do that the driveway owns the shoulder in front of its pad; the ribbon and its camber never change. That is the one place story mode's ground differs from free roam's inside the shoulder band (`_poiPadCarve` note).
  - **Marking.** One flat grey piece (`driveSkin`, a grid mesh drawn in `main.js`), from 5 cm off the asphalt edge to the pad, every vertex on `analyticHeight` + 2 cm with a depth bias. It decides nothing: the wheels and the physics ride the carve under it. The terrain gravel paint of the first prototype is gone.
- **Mesh == physics.** The driveway is part of the same terrain carve as the pad, which the terrain mesh and the physics heightfield both read (`_poiPadCarve` through `_withPoiPad`, both call sites), and the wheels read it analytically, so they match by construction. The skin is drawn on that same field.
- **Parking lots.** The general store's five nose-in stalls face the road along the pad's front edge. Its driveway spans the whole lot frontage (13.5 m), so every stall is entered straight off it, just as stalls are entered straight off the road today. The gas station's driveway spans both pump lanes and the two store bays (12.6 m). The alternative is a 6 m driveway into an aisle at least 6.5 m deep along the stalls. That needs the farm pad 6.5 m deeper, and depth is what costs sites: 1 m more depth (set B to set C) cut the share that sets back from 36 % to 29 %.
- **Rework 3 (DEC-498, 2026-11-26).** A driveway is a list of parts (`road-carve.js driveAt`): MOUTHS (road plane at the asphalt edge, smoothstep to the pad, centre `u + shear·t`, flared) and a RUN (a level strip). Residences (trailer home, RV): a 3 m run (`poiDriveRunW`) straddling the pad's front edge (half on the pad, half on the PAD_RIM_HOLD band), and two ramps from its ends to the road at 45° (shear = the 6.1 m set-back), then 27°, then straight; past `poiRampGrade` 15 % on the carved dirt, or a mouth on a junction / another road, the middle mouth. A model's `lot` (data): bare (general store stalls) is covered by the driveway; `paved` (gas station slab) is met at its road-side edge. On the shoulder a mouth has full authority over its footprint + PAD_RIM_HOLD, fading over one shoulder width (`road.js _poiPadCarve`), so the shoulder changes within 4.1 m of a mouth only; story-poi exempts exactly those shoulder probes. Look: GRAVEL (DEC-517, the one behaviour since landing prep), `driveRibbon` in the terrain's own cut gravel (terrain material, cut colour, aSurf rock + engineered), its arrays also a collider (`RoadPhysics` instance `drivePhysics`). Gate: `test/poi-driveway.mjs`.
- Nothing else moves: the camp pad and the route houses (FEAT-295) keep today's shape. The mailbox stays on the shoulder (DEC-429). The parking spot stays FEAT-318's shoulder strip (DEC-474). Yard pieces keep off the driveway.

### Census: 400 random seeds (`test/feat302-pad-census.mjs`, `wip/feat-302/summary.txt`)
Figures are median / p90 / worst. "Corners vs raw" is the pad's height against the RAW terrain at its four corners. Today that includes the road's own fill and cut, because the corners sit next to the road. "Cut" is the siting test's figure: the worst point under the pad against the road-carved ground, capped at 3.0 m. "Approach grade" is the steepest 0.5 m step from the shoulder onto the pad, across the driveway.

| set | pad (std / farm) | pad edge to asphalt | POIs set back | corners vs raw (m) | cut (m) | approach grade |
|---|---|---|---|---|---|---|
| today | 14x8 / 22x11.2 | 3.1 m | - | 4.41 / 9.91 / 16.18 | 2.43 / 2.90 / 3.00 | 10 % / 19 % / 50 % |
| A: 2 m, +1 / +1 | 15x9 / 23x12.2 | 5.1 m | 44 % | 3.02 / 4.81 / 9.41 | 2.37 / 2.89 / 3.00 | 12 % / 24 % / 95 % |
| **B: 3 m, +2 / +1** | 16x9 / 24x12.2 | 6.1 m | 36 % | 2.82 / 4.40 / 9.09 | 2.37 / 2.89 / 3.00 | 10 % / 18 % / 69 % |
| C: 4 m, +2 / +2 | 16x10 / 24x13.2 | 7.1 m | 29 % | 2.71 / 4.09 / 9.08 | 2.38 / 2.88 / 3.00 | 9 % / 17 % / 52 % |
| B, cap 4 m | 16x9 / 24x12.2 | 6.1 m | 65 % | 3.63 / 5.63 / 25.29 | 3.05 / 3.83 / 4.00 | 10 % / 19 % / 88 % |

The earthwork columns cover the set-back pads only; the rest are today's lay-bys, unchanged. By POI type, set B: houses 33 % set back, auto shops 31 %, gas stations 52 %, general stores 54 %. Their approach grade p90 is 15 %, 25 %, 34 % and 35 %. The wide driveways are the steep ones: a flat 13 m lot beside a road climbing 10 to 13 % has to climb more than 15 % at its uphill end. Every set places all 27 POIs on every seed. Pads touching water: 7 of 10 400 today, 14 in set B (the driveway is not yet tested for water). Pads touching another road's shoulder: 16 today, 12 in B. Pads overlapping a pad: 2 in both.

## Tracker
- [x] Design note: setback, size increase, driveway shape (width, grade limit), lot connectivity rule
- [x] Screenshot sheet before / after over random seeds for the owner
- [x] Owner picks a number set (set B, DEC-517: "gravel, as built")
- [x] Pads sit 2-3 m further from the road; a little bigger (set B: 3 m, +2 / +1 m)
- [x] Every pad has a driveway; the earthwork stays low (rework 3: every set-back pad, 51/51 on 6 random seeds)
- [x] Parking-lot POIs: every space reachable from the driveway (gate `poi-driveway`: 271 park boxes / pump zones / lots on 35 random seeds, all open onto a mouth)
- [x] Water: no driveway over a stream channel or pond (DEC-069): the band and a residence's ramps are tested at siting; 1 of 334 driveways was wet before, 0 after
- [ ] BUG-243 closes with it, or separately
- [x] MESH == PHYSICS; fingerprint-world shows only the pads (rework 2026-11-24: poi/surface/carve in story windows only)
- [x] Owner has looked (sheet-3, card-3, rework 3): DEC-517

## Decisions
- 2026-11-24, owner (card feat302-pad-sizes-pick): "I'm not a huge fan of how this turned out. I'm okay with option B in theory. All I see from these photos is an ugly texture square printed on the road next to POIs and some of them are set back. By definition, setting back a POI means it's easier to drive to it and the transition is more natural. If we're going to build driveways, they need to connect to the road With what is effectively a junction, meaning they need to carry the roads at normal, and then blend it to the pads normal. The entire Portion from the edge of the road ribbon to the POI pad needs to be marked so it's clear where the \"driveable\" area is."
  Orchestrator's reading, not the owner's words: at the road end the driveway surface takes the road's own surface normal (its camber and grade) and blends to the pad's normal along its length, like a junction mouth; and the surface from the ribbon edge to the pad is visibly marked as drivable.

- 2026-11-24 evening, owner (DEC-498): "the grey looks bad. lets try having it inherit the ground texture it covers up, otherwise maybe gravel is the solution. the driveway ribbon should be a physics surface. allow driveways through the check. we also need the driveway to meet up with the poi parking lot if it has one. for a lone trailer home it should just be a parallel driveway thats level with the home but the ends should slope to meet the road. make it make sense!"

## Open questions
- The number set (owed card `feat302-pad-sizes-pick`). Recommendation: B, the owner's 3 m.
- Only about a third of POIs can set back under today's 3 m earthwork cap; the rest stay at the road. Raise the cap for set-back pads to 4 m (65 % set back, a deeper scar), or keep 3 m?
- Lots: a driveway the width of the lot (built), or a narrow driveway into an aisle (the pad 6.5 m deeper, fewer sites)?
- The driveway's marking (rework): a flat cool grey. Gravel tan, or the road's asphalt instead?
- CONFLICT (rework, owner call): story-poi's ratified rule "a pad never moves the road: the road surface, crown to shoulder edge, is bit-identical with and without POI pads". A flush, junction-like driveway must own the shoulder in front of its pad (raises it up to 0.15 m, the asphalt-to-shoulder drop). Recommendation: amend the rule to the ribbon (asphalt) and the shoulder outside driveway mouths. The alternative keeps the shoulder and its 0.15 m drop at the asphalt edge, so the driveway is not flush.
- DEC-474: should a set-back POI's parking spot move from the shoulder strip onto its driveway or pad?
- CONFLICT to check, BUG-214 (pads and camp pads make spiky walls on the perimeter) and FEAT-71 (POI satellite placement: lawn furniture and yard clutter placed around a POI). Moving the pad changes the zone those solvers fill; the owner or builder confirms they are reworked with it.
- DEC-068 (junction pads weld to ribbons) is about ROAD junction pads, a different object; it does not govern POI pads. Not a conflict.
- Which POI types get a driveway: all, or only the ones with a pad (houses, gas, auto shop, shops, lots)? And the dirt-road case (feat-dirt-roads).
- Numbers: setback is "two, three meters" (the owner), size "a little" (unspecified: +10 %? +20 %?), driveway width and grade (unspecified).

## Links
BUG-243, BUG-214, FEAT-71. Needs a sweep and a screenshot sheet (feedback_screenshots_for_worldgen_calls).

## Files
`src/poi.js` (`_padsOnEdge` tiers, `_evaluate` height, `_driveway`) · `src/road-carve.js` (`driveAt`, `driveSkin`) · `src/main.js` (the gravel ribbon + its collider) · `test/poi-driveway.mjs` (the gate) · `src/road.js` (`_poiPadCarve`, `poiPadBlocked`) · `test/feat302-pad-census.mjs` · `wip/feat-302/` (census, summary, shots, sheet; git-invisible)

## Log
- 2026-11-19: minted by the intake scribe from the owner's inbox note. No code touched.
- 2026-11-22: prototype on `proto/feat-302-pad-driveway` (base `land/wave2-1120`, FEAT-318), set B by default. Set 0/0/0 reproduces today exactly (POI hash identical on a probe seed). Census 400 random seeds (`test/feat302-pad-census.mjs`, table above). Sheet `wip/feat-302/sheet.jpg`: 6 random seeds, before | after. Owed card `feat302-pad-sizes-pick`.
  Unverified: no drive in the real game; the driveway's water test; wide driveways on steep roads (p90 35 %). Some eye-view tiles face a cut bank (camera placement, not the pads). Gates: see the next entry.
- 2026-11-22: affected gates (101, serial, capped): 100 green, 1 red: `tutorial-seed`. The burger joint on the pinned tutorial seed 1872706826 moves 28 m, to (-151, 421) from (-170, 401); green on the base. Setting pads back changes which roadside spots pass, so the pinned seed moves: re-pick it or re-census it at landing (the gate says never loosen). `drive-ai-manual` logs "[poi] region supplied only 17 viable pads" on its small region (not compared with the base).
- 2026-11-24 (lane c): REWORK per the owner's rejection. Merged main (4614c8f2). Driveway from the ribbon edge on the road's plane, smoothstep to the pad, flush with the asphalt, mouth flared 2 m; drawn as one grey skin (`driveSkin`); the terrain gravel paint removed. `test/feat302-drive-mouth.mjs` on 3 seeds: edge step < 1 cm, cross slope within 2 %, pad seam 0. Sheet `wip/feat-302/sheet-2.jpg` (6 random seeds, 2 driveways each, 3/4 + along-the-edge, before | after).
  Gates (106 affected, serial): 104 green, 2 red. `tutorial-seed`: the known set-back move (above). `story-poi`: its RATIFIED check "the road surface is bit-identical with and without POI pads" fails, 6/24770 probes, worst 0.155 m: the driveway owns the shoulder in front of its pad (flush with the asphalt). An owner call (Open questions); the gate is untouched.
  fingerprint-world vs main: network, profiles, junctions, tiles, water, props identical in all 6 windows; poi, surface and carve differ in the 2 story windows only (the pads and driveways). Unverified: a drive in the real game; steep wide driveways (up to 26 % on a graded road).
- 2026-11-24 evening: the owner answered card feat302-driveway-rework-pick with "Change": see DEC-498 and Next steps (rework 3).
- 2026-11-26 (lane p): REWORK 3 per DEC-498, code at 5079780f (merged main 6c450c68). Gravel ribbon (terrain cut gravel, drawn + same-array collider) default, `?drive=inherit`; parallel trailer/RV driveway; lot meet; shoulder only in a mouth; story-poi amended (9 mouth probes exempt; the rework-2 carve put back fails it). Census 6 random seeds: 51/51 set-back pads have a driveway; parallel 8/13 residences (ramps 13.5 % median, 14.2 % worst), 5 fall back (steep road); steps road edge 2.9 cm worst, pad/lot 0. Sheet `wip/feat-302/sheet-3.jpg`, card `card-3`.
  Gates 132 affected, serial: 131 green; `tutorial-seed` red, the known set-back move of the burger joint (pinned to the old pads). fingerprint-world: only poi/surface/carve in the 2 story windows. Unverified: a drive in the real game; water under driveways.
- 2026-11-27 (lane p): LANDING PREP per DEC-517 on `land/feat-302-driveway` (main eb746cc3 merged clean). `?drive=inherit` removed. Gate `poi-driveway` (35 random seeds, 334 driveways of 945 POIs): grade median 8.2 / p90 13.8 / max 22.8 %; cross slope 7.1 / 13.0 / 27.9 %, never more than 2.2 points over the road's own grade at the mouth (17 beside a road over 15 %, 5 over 20 %); steps pad / lot 0, asphalt edge ≤ 3.4 cm (mesh-cell seam); 271 stalls / pump zones / lots all open onto a mouth. Water: 1 of 334 wet before (a gas station lot), 0 after (`_evaluate` keeps the set-back band dry, `_driveway` the ramps; +~50 ms per region build).
  `tutorial-seed`: only "joint where the census put it" failed (27.6 m); every leg and wheel time passed; re-pinned (-170, 401) → (-151, 421), same edge, set back, middle driveway. fingerprint-world vs main: poi / surface / carve differ in the 2 story windows; seed11 story `water` differs in its record half only (a cached `_bb` on stream records the new water probes touch; stream meshes identical). Affected gates serial: 134/134 green (wip/feat-302/run-all-landing.log).

## Resolution
2026-11-28 — landed on main (gates 134/134, smoke 43 steps green, pad-e2e green). Not pushed. Two [DEFAULT]s open with the owner: the set-back stays beside roads over 15 %; a set-back place keeps its parking strip on the shoulder.
