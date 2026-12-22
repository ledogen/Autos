---
id: BUG-243
type: bug
status: closed
severity: minor
opened: 2026-11-19
source: owner, 2026-11-19 (inbox) — "Could we scoot the service station over or align its pad height to the road so that it's easier to drive into?"
relates: FEAT-302, BUG-214, FEAT-71, ASSET-82, FEAT-178, src/poi.js, src/terrain-physics.js
---
lane: engine & world (world-gen; Opus)

# BUG-243: The service station is hard to drive into: scoot it or match its pad height to the road

## Next steps
Merged to main 2026-12-03 (4ec49e35, DEC-602: lay-by auto shop pads are exempt from the 3 m earthwork limit; the global limit is unchanged). Left: the owner drives into a lay-by bay (seed 2633181234, the shop at -821, 354) and says whether it is right.

## Summary
Owner's words:
> Could we scoot the service station over or align its pad height to the road so that it's easier to drive into?

Which POI: the scribe reads "service station" as the AUTO SHOP (the two-car service bay with a lift, ASSET-82 "The service station", `src/poi.js` autoShop), not the gas station (pumps). The owner says "drive into", which is what you do on the bay's lift. FLAGGED: confirm. A gas station would be the pump pad.

## Description
### Measurement, 2026-12-01 (`test/bug243-bay-entry.mjs`, rainy-day, 24 random seeds, 48 auto shops)
The truck's straight line in, from 2 m inside the asphalt edge to the end of bay A's park box (the lift), every 0.1 m, on the surface the wheels ride. Figures are median / p90 / worst.

| | lay-by (27, 56 %) | set back + driveway (21, 44 %) |
|---|---|---|
| lip: largest change over 0.3 m | 0.156 / 0.157 / 0.171 m | 0.027 / 0.038 / 0.052 m |
| steepest 0.5 m grade | 32 / 39 / 52 % | 9 / 13 / 17 % |
| steepest grade over one wheelbase (2.85 m) | 10 / 20 / 24 % | 9 / 12 / 16 % |
| pad height vs the road, level with the bay | 0.23 / 0.54 / 0.67 m | (driveway carries it) |
| belly above the axle chord (clearance 0.368 m) | 0.11 / 0.24 / 0.34 m | 0.04 / 0.06 / 0.07 m |

**The limits, from the truck.** Undercarriage clearance 0.368 m (`src/physics.js` `undY = wheelRadius - cgHeight`, `data/ranger.js` 0.368 / 0.55); breakover over the 2.85 m wheelbase; approach angle 37 ° = 75 % (`src/physics.js`, the approach-angle comment). No bay breaks those: the truck never gets stuck (belly worst 0.34 m, sag worst 28 %). What the owner feels is the lip and the ramp: a lip over 0.05 m (`test/poi-driveway.mjs` STEP_ROAD_MAX; 0.15 m is 40 % of the 0.368 m tire radius) and a 0.5 m grade over 25 % (that gate's GRADE_MAX; the drivetrain-climb gate climbs 30 % from a stop). Lay-by: **27 / 27 over the lip limit, 23 / 27 over the grade limit.** Set back: 0 / 21 and 0 / 21.

**Two causes, both on the lay-by only.**
1. The asphalt edge's 0.15 m drop onto the shoulder dirt (`roadClearanceMargin`), the ordinary edge of every road. A FEAT-302 driveway is flush with the asphalt; a lay-by has none. It is the whole lip on a flat road (road grade 0.4 %: lip 0.156 m, 32 % over 0.5 m).
2. How the pad's height is chosen: `src/poi.js` `_evaluate` step 3 sets the flat pad at the road's top at the shoulder edge at the pad's MIDDLE. Bay A stands 3.45 m along from the middle (model `park` x -3.95, `seatAlong` 0.5), so the pad misses the road there by road grade x 3.45 m: 0.5 m on a 14.6 % road. It is ramped over the 2 m feather (`road.js` POI_ROAD_FEATHER): up to 52 % over 0.5 m.

Moving the building does not help: it is 12.6 m long on a 14 m pad, so bay A cannot reach the pad's middle.

### The options, prototyped on the same 27 lay-by bays (`--opt=`, monkeypatched in the script; src/ untouched)
| option | lip (med / worst) | 0.5 m grade (med / worst) | over the limits | look |
|---|---|---|---|---|
| today | 0.156 / 0.171 m | 32 / 52 % | lip 27, grade 23 | unchanged |
| B, re-pin: the pad's height = the road's top level with the BAY | 0.155 / 0.171 m | 32 / 37 % | lip 27, grade 17 | unchanged (the pad sits up to 0.67 m higher or lower) |
| driveway alone (no re-pin) | 0.143 / 0.513 m | 29 / 95 % | lip 19, grade 15 | worse: rejected |
| **C, re-pin + the FEAT-302 gravel driveway across the bay** | 0.030 / 0.049 m | 10 / 16 % | **0, 0** | a gravel strip across the shoulder in front of the bay, as on the set-back shops |

## Tracker
- [x] Measured: pad-to-road height step and the approach slope at auto shops (24 random seeds, 48 shops; 200 not needed, the lay-by step is the same on every one)
- [x] Owner picks A / B / C: C (DEC-589)
- [x] The pad's height matches the road at the entry, or the building moves, so the truck rolls in without a lip (2026-12-02: lay-by lip 0.154 → 0.030 m median, grade 32 → 10 %)
- [x] MESH == PHYSICS holds (terrain-physics mirror): one carve (`road.js _poiPadCarve`) for mesh and collider, the gravel ribbon on it (`poi-driveway` gate)
- [ ] Owner has looked

## Decisions
- Governing records: DEC-440 (pads set back, a driveway), DEC-498 (a driveway is a physics surface, may change the shoulder inside its mouth), DEC-517 (gravel, as built). No conflict: option C extends the DEC-517 driveway to lay-by auto shops, which FEAT-302 left without one; that extension is the owner's.
- 2026-12-02, owner (card bug243-auto-shop-bay-entry, DEC-589): "C: level the pad with the road at the bay, and add the gravel driveway across the bay (recommended)". Extends DEC-440 and DEC-517 to lay-by auto shops.

## Open questions
- Which POI is "the service station": the owner picked on the auto-shop card (the card text and option C name the auto shop); the gas station reading was offered and not chosen.
- Overlap with FEAT-302 (the pad rework): the driveway ships here for lay-by shops.
- Related, no conflict: BUG-214 and DEC-228 / DEC-296 are separate.

## Links
FEAT-302 (pad rework); BUG-214; FEAT-71 (POI satellite placement).

## Files
`src/poi.js` (`layByBay`, `_levelBay`, `_driveway`) · `src/road.js` (`_poiPadCarve`: a lay-by pad with a driveway takes its mouth's authority) · `test/poi-driveway.mjs` (now holds every auto shop) · `test/bug243-bay-entry.mjs` (rainy-day measurement + option prototypes)

## Log
- 2026-11-19: minted by the intake scribe from the owner's inbox note. No code touched.
- 2026-12-01: measured, `test/bug243-bay-entry.mjs` on 24 random seeds (`wip/bug-243/seeds.txt`), 48 auto shops. Lay-by bays (56 %): lip 0.156 m and 32 % over 0.5 m (median), 27/27 and 23/27 over the limits; set-back bays 0/21. Options B and C prototyped (table). No src/ change; stopped for the owner's pick. Unverified: C's extra earthwork against the 3 m cap (the re-pin moves a pad up to 0.67 m), and the look.
- 2026-12-02: owner picked C on the owed card (DEC-589). Not built yet.
- 2026-12-02: built C on `land/bug-243-bay-entry`. `_levelBay` re-pins a lay-by auto shop's pad to the road's top level with its bay (not clamped to the 3 m siting cap: clamped, 5/38 kept the lip; unclamped the bench runs to 3.41 m), then the FEAT-302 gravel driveway across the bay; `_poiPadCarve` gives that lay-by pad its mouth's authority (a 0.1-0.2 m step at the pad edge otherwise). 30 seeds, 38 lay-by shops: lip 0.154 → 0.030 m median (worst 0.192 → 0.079), 0.5 m grade 32 → 10 % (worst 52 → 26, one shop on a banked road); set-back shops unchanged. World fingerprint: poi/surface/carve in the story windows only; physics identical.
  Gates (affected, two --only --serial halves): `RUN-ALL: all 52 gates green ✓` and `RUN-ALL: 51/52 gates green — FAILED: road-battery-gates.mjs` (road-clearance only, BUG-274, red on main). Pictures: wip/bug-243/{before,after}-{driver,above}.png (seed 2633181234, shop -821,354; the tutorial card covers the centre). Unverified: a real drive into a bay.
- 2026-12-03 — owner ruled on the earthwork limit (DEC-602): lay-by auto shop pads exceed the 3 m limit, global limit unchanged. Merged to main (4ec49e35). Owner look still open.
- 2026-12-21 — closed under ship mode (DEC-810): fixed on main (4ec49e35, DEC-602); the owner's drive becomes post-alpha feedback.
