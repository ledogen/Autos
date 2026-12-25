---
id: FEAT-423
type: feature
status: open
severity: major
opened: 2026-12-23
source: owner, 2026-12-23 — "add visual cracks, cracks that are hot asphalt filled, the potholes with geometry, gravel roads and dirt roads. Gravel and dirt should be full stretches from node to node. ~20% of total network if they exist. Can't be too steep"
relates: FEAT-106, FEAT-38, src/road-surface.js, src/road-mesh.js, src/road-quality.js, src/tire.js, src/physics.js, src/par.js, src/autopilot.js
---
lane: RS1

# FEAT-423: Road surfaces: asphalt that shows its age, gravel and dirt roads

## Next steps
Lane: what is left of slice 4, one roughness per surface. Potholes are built. Slice 5 comes after the alpha.

## Summary
Asphalt shows its age, about a fifth of the story region's roads are gravel or dirt, and those roads grip less, roll heavier and
are priced into par. DEC-838.

## Description
The build plan is the scoping report's (RS0, 2026-12-23): six slices, ordered by value per risk.

1. Asphalt you can read: tone, cracks, tar lines, patches. Look only.
2. Gravel and dirt roads exist: whole roads, node to node, picked from the seed.
3. They grip less and roll heavier; par, the speed signs and the bots know.
4. The basic bumps: one roughness per surface; rows every 1 m on loose roads.
5. Washboard and ruts.
6. Potholes with geometry (FEAT-106).

### Unsprung mass (DEC-845, before slice 4)
A corner's unsprung mass went from 18 kg to **45 kg front, 65 kg rear**, from a parts estimate (table at `wheelMass` in
`data/ranger.js`; range 40–55 and 55–80). Total mass (1432 kg on the tires) and axle loads did not move: the added part
(`carrierMassFront/Rear`) was always inside `mass`, and `src/suspension.js` now lets it move with the hub instead of the body.

| | before | now | a real light truck |
|---|---|---|---|
| Wheel hop, front / rear | 13.7 / 13.7 Hz | 8.7 / 7.2 Hz | 8–12 Hz |
| Hop damping ratio | 1.62 / 1.78 | 1.02 / 0.94 | 0.2–0.4 |
| Ride, front / rear | 1.30 / 1.43 Hz | 1.35 / 1.56 Hz | 1.2–1.8 Hz |
| 10 cm × 1 m hole, peak load at 30/60/90 km/h | 10.5 / 10.6 / 11.4 kN | 12.6 / 12.2 / 13.4 kN | |
| 20 cm × 2 m hole, rim contact | none | at 30 and 60 km/h (37 kN) | |
| Load swing, D road at 90 km/h, front / rear | 26 / 28 % | 29 / 35 % | |
| Rollover, slow steer ramp at 72 km/h | 1.139 g | 1.134 g | |
| Stop from 72 km/h, flat / D road | 27.2 / 27.2 m | 27.2 / 27.2 m | |
| Damper wear, D road at 60 km/h, front / rear | 21.8 / 17.1 %/h | 22.8 / 17.5 %/h | |
| Rock strikes that pop a tire (`census-rock-strike --big`) | 119 of 2970 | 204 of 2970 | |

**The wheel still does not ring**, because the dampers are firm: the struts give 3500 / 4000 N·s/m and the tire 1500. A real truck
is near 1800 at the wheel, and rubber is nearer 100–300. At 1800 the hop damping is 0.67 / 0.56, and 0.43 / 0.36 with a 300 tire.
The cost is the body's own damping, 0.34 / 0.45 down to 0.17 / 0.20. The strut dampers were tuned for body pitch, not for the
18 kg wheel, so they were left alone. Softening them is a ride retune that wants a drive.

**Follow-on, wants the owner's drive: the damper retune.** Nothing was changed for it.

**Tire pops rose; `rimPinchRoadMult` 24 → 36 holds them (DEC-847, draft, awaiting the owner).** The heavier wheel squeezes the tire onto the rim harder.
Nearly all the extra pops come through `rimPinchRoadMult` (24 × the static wheel load), not the rock's pinch energy. DEC-169 quotes the
owner on it: "24 and 4 are fine", approved on the 18 kg wheel. Set to 36 on the branch by the orchestrator; one number to put back.
Same samples:

| Tire pops, fresh tires | 18 kg | 45 / 65 kg | with 36 |
|---|---|---|---|
| Rock strikes (2970) | 119 | 204 | 126 |
| 10–20 cm kerbs at an angle (90) | 89 | 135 | 95 |
| 10–25 cm steps head on (96) | 144 | 204 | 156 |
| 15–30 cm holes (96) | 96 | 102 | 95 |
| Landings from 0.5–10 m (72) | 48 | 36 | 36 |
| Rubble heaps rammed at 10 m/s (40) | 4 | not run | 1 |

### Potholes (slice 6 brought forward, DEC-846)
Two kinds, asphalt only, from the seed (`src/road-potholes.js`; numbers in `data/road-surface.js`):

| | across | deep | share |
|---|---|---|---|
| chipped: the top coat came off | 0.8 to 1.5 m | 3 to 5 cm | 70 % |
| sunk: a soft spot went down | 0.45 to 0.7 m | 7 to 11 cm | 30 % |

11 cm, not 12: the carved dirt lies 15 cm under the deck, and the floor keeps 2.5 cm over it after the road's own waviness.

The worst of each under the left wheels, 8 passes each, sound truck (`node test/potholes.mjs`):

| | peak wheel load at 30 / 60 / 90 km/h | strut travel | tire unloaded | bump stop, rim |
|---|---|---|---|---|
| chipped | 12.4 / 17.7 / 28.2 kN | 3.1 / 2.9 / 5.5 cm | 33 / 33 / 83 ms | never |
| sunk | 10.5 / 19.3 / 35.4 kN | 2.7 / 2.7 / 8.3 cm | 33 / 17 / 100 ms | never |

A hole costs damper wear (0.006 % at 60 km/h, 0.018 % at 90) and pops nothing, at 120 km/h or on a truck at 60 % either.

## Tracker
- [x] Slice 1: asphalt you can read.
- [x] Slice 2: gravel and dirt roads exist.
- [x] Slice 3: loose roads grip less, and par knows.
- [x] Real unsprung mass (DEC-845).
- [ ] Slice 4: the basic bumps.
- [ ] Slice 5: washboard and ruts.
- [x] Slice 6: potholes with geometry (FEAT-106, DEC-846).

## Decisions
- 2026-12-23, owner (DEC-838): "~20% of total network if they exist. Can't be too steep some roads are already hard enough to get
  up"; "Par will also be affected"; "I'll leave it up to you how much to build".

- 2026-12-23, agent `[DEFAULT]`: 60 % of the loose roads are gravel, 40 % dirt; a loose road is a dashed line on the map; a junction
  pad is paved unless every road on it is loose; par prices gravel and dirt but not the asphalt's age (new or old asphalt is the
  same par).
- DEC-880, DEC-881, DEC-882, DEC-883 (2026-12-24): gravel's grip, its edge, its look, and fragile par on old asphalt.

## Open questions
None for the owner. Known approximations, for whoever touches this next:
- Off the road (raw ground) keeps asphalt's grip, curve and rolling; only the tire's own loose-ground share applies there.
- The loose tire curve keeps the published C and E, but its B is set for the let-go point (1.5 × asphalt's slip), not the published
  1.53. The stored slip stops at the curve's peak on every surface, so no surface shows the fall past the peak; gravel's published
  curve has almost none.
- One surface per tire, read at its hub: a tire half on the shoulder is on one or the other.
- Older than this ticket: where the story's trim cuts a road at the region wall (20 of 107 roads on one seed) the cut end gets a new
  id but the road keeps its key, so `edgeParData` asked by the graph's ids misses it and routes a fresh line, with no surface.
  Harmless today (nothing drives through a stub, and a place on one keeps the old ids); a new caller should go by the key.

## Links
DEC-838 · FEAT-106 (potholes, slice 6) · FEAT-38 (dirt grip, which slice 3 answers) · `.planning/story-mode/items.md` § 3g (the tire table)

## Files
`src/road-surface.js` (which roads) · `data/road-surface.js` (the numbers: grade limit, share, grip, rolling, curve) ·
`src/road-mesh.js` (the look) · `src/road.js` `surfaceAt` · `src/tire.js` `tireOn`, `surfaceGrip` · `src/physics.js` ·
`src/par.js` · `src/autopilot.js` · gates `test/road-surface.mjs`, `test/surface-grip.mjs`, `test/tutorial-seed.mjs`

## Log
- 2026-12-23: slice 1 built.
- 2026-12-23: slices 2 and 3 built. On six seeds 20.1 to 20.7 % of the length is loose, no road over 20 % on its steepest 20 m, the
  must-reach places all joined by pavement, 2 to 11 of the 22 other places on or past a loose road
  (`node test/road-surface.mjs --seeds=…` prints the table).
- 2026-12-23: the rule changed from the scoping report's. "Mark a road only if its two ends stay joined by pavement" gave 20 % on
  the untrimmed network, but the story trims the roads that leave the region, and there it stops at 7 to 14 %. A second pass now
  fills the share with roads that only leave the must-reach places joined.
- 2026-12-23: the bot wove on gravel (45 km/h where the paved road gave 74, 20° of body slip): the softer tire answers later. It now
  aims ahead by the ratio of the let-go angles (1.4×): 65 km/h and 8° on Standard, 70 km/h on All-terrain.
- 2026-12-23: DEC-845 built (lane WM), gate `unsprung-mass`. Nobody has driven it.
- 2026-12-23: potholes built (lane PH), gate `potholes`. No hole on the tutorial's drives, story roads, pads, bores, stream
  crossings, gravel or dirt. Nobody has driven them.
- 2026-12-23: a hole's floor is its darkest part, its wall lighter, its rim more ragged; paint, tar lines and patches stop at the rim.
- 2026-12-24: gravel grips like dirt and a worn tire loses less on a loose road (DEC-880). A loose road's edge rolls off into the
  verge, mesh and tires alike (DEC-881, gate `road-surface`). Gravel wears the driveways' rock maps, ruts kept (DEC-882); pictures:
  `tools/chrome-slot.sh node test/gravel-shots.mjs --out=<dir>`. A fragile job's par slows on old asphalt (DEC-883, gates
  `par-oracle` and `fragile-cargo`). Lane GV. Nobody has driven any of it.
