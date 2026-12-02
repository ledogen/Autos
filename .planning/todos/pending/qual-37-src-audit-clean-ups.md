---
id: QUAL-37
type: quality
status: open
severity: minor
opened: 2026-11-30
source: main-code audit 2026-11-30 (wip/audit/src-audit.md), owner rulings in chat 2026-11-30
relates: DEC-561, DEC-562, DEC-563, src/ambient-audio.js, src/physics-engine.js, src/corridor-router.js, data/offers.js, data/ranger.js, test/lib/road-headless.mjs
---
lane: engine & world

# QUAL-37: Clean-ups from the 11-30 code audit

## Next steps
Road fallbacks are on main since 2026-12-01 (09d01a7a): 29 disagreeing fallbacks deleted, fingerprint identical. Owner: BUG-290 (owed card). Physics/audio fallbacks done on branch `qual/37-fallbacks-3` (47 deleted, none reached by any gate; see "Physics and audio fallbacks" below), awaiting landing. Still open: the boxes below. The main.js split no longer waits for FEAT-342.

## Summary
The owner approved the audit's safe clean-ups on 11-30. Evidence per item: `wip/audit/src-audit.md`, `road-terrain.md`, `physics-props.md` in the main checkout.

## Tracker
- [x] Dead code out: the unwired wet-ground sound, the three unused joint methods in the adapter, three unused imports in main.js
- [x] One router price list (`V2_COSTS` vs `roadV2`): `data/road-v2.js` is the one copy (RANGER_PARAMS.roadV2 is that object); fingerprint-world identical
- [x] `furniture` flag removed from offers (DEC-562)
- [x] Pad-fill ear-clip fallback: count how often it fires over the gate's seeds; cut it if never (owner: "if pad fill never fires we can cut it"): 0 of 897 pads over 33 seeds, cut; road-pad-fill now FAILS on a tripped guard
- [x] Road parameter fallbacks that disagree with the data: build the headless `TEST_PARAMS` from the game's parameters, REPORT which gates move — done on branch `qual/37-road-fallbacks`, see "Road fallbacks report" below
- [x] Road fallbacks (owner 12-01, DEC-577: "Keep the gates on the game's values, win the coverage back, then delete the fallbacks"): gates on game values; coverage won back with pinned seeds 6/777/42 and wider windows (table in the Log); all 29 disagreeing (key, fallback) pairs deleted in road/terrain/world code (78 sites, plus `roadV2 ?? {}`), phantom knobs `camberArcWindow` 20 and `wClear` 12 now data keys; fingerprint-world identical. The 12.000 m worst radius is BUG-290
- [x] Physics and audio fallbacks that disagree with the data: 47 deleted (branch `qual/37-fallbacks-3`), 0 reached by any gate (probe), 6 tire.js held; fingerprint-physics identical. Details below
- [x] Small safe one: debug.js `window.__*` globals through the callbacks object (`__syncChassisMass` stays: main.js's parts onChange calls it before the chassis exists)
- [ ] Small safe one: map `_paramSig` revision counter — SKIPPED: road/tunnel params change through several paths (road sliders, surface sliders, world presets), no single place to bump a counter
- [x] From audit part 2 (`wip/audit/src-audit-2.md`), safe (all but `MenuStage.isReady()`: test/bug60-rock-contact.mjs calls `window.__stage.isReady()`, so it stays): `BUILT_FAMILIES` always-true filter; five orphaned docblocks and five untrue comments; lookups that never succeed (`poiCubeSize`, `campRoadEdgeM`); dead `traitNames`; `MenuStage.isReady()`
- [x] From part 2, needs a gate run: camp.js `_P()` stops copying all 336 parameters on every cache miss (camp-reach passes an override through it); small duplicates in day.js / economy.js
- [ ] From part 2, waits for FEAT-342: presentation helpers out of simulation modules (`accuracyTier` colours, `campFastLine` HTML, the format* helpers), offer-board duplicates
- [x] Part 2 pick 1: retired pay-model derivations deleted from economy.js and paper-route.js (branch `land/econ-1130`)
- [x] Part 2 pick 2: the four rarity colours are tokens in UI-STYLE.md; `RARITY_COLOR` moved to `src/ui-colors.js` (branch `land/econ-1130`)
- [ ] NOT in this ticket: the instruments (DEC-561 keeps them), dev tooling (DEC-563), the main.js split (waits for FEAT-342 to land), speed fixes (PERF-57 benches first)

## Road fallbacks report (2026-11-30)

**What changed on the branch.** One test file: `test/lib/road-headless.mjs` now sets
`TEST_PARAMS = snapshotRoadParams(RANGER_PARAMS)`, the exact copy the game's network worker builds from (a
deep copy, so a gate cannot mutate the live params). It was a 7-key subset. Nothing in `src/` changed.
The "game value" is `RANGER_PARAMS` as shipped: main.js and the worker pass it whole, and the Classic world
preset writes the same values back (`src/world-presets.js`).

**Who reaches a fallback at all.** Only the 8 gates on `road-headless.mjs` (road-minradius,
centerline-curvature, centerline-nearest-parity, invariance, road-band-coverage, restream-invariance,
ribbon-carve, replay-selftest). Every other road/terrain/world gate passes `RANGER_PARAMS` (or a spread of
it), so its fallbacks never fire. Measured, not read: a recording proxy (a wrapper object that logs every
key read) around the old `TEST_PARAMS` listed the missing keys each of the 8 actually reads.
(`bore-collider` builds a stub with one key; not probed.)

**Count.** A scan of `src/` finds 485 `p.X ?? N` fallbacks on keys the data defines; 392 agree, 93 sites
disagree. In road/terrain/world code that is **29 distinct (key, fallback) pairs** (28 literals, plus
`roadJunctionCarveRadius ?? halfWidth × 2.5`, which the literal scan cannot see); the rest are physics,
fuel and damage keys (outside this report). Plus 2 phantom knobs with no data key: `camberArcWindow ?? 20`
(read by all 8 gates) and `C.wClear ?? 12`.

Disagreeing fallbacks the gates REACHED (old `TEST_PARAMS`):

| Parameter | Fallback | Game | Sites | Gates that reached it |
|---|---|---|---|---|
| roadSiteSpacing | 256 (`PROTO_ANCHOR_SPACING`) | 640 | road.js:2834, 2909, 2965, 3007 | all 8 |
| roadSiteMinDist | 90 | 420 | road.js:2907, road-network-worker.js:76 | all 8 |
| roadSiteCandidates | 2 | 3 | road.js:2835 | all 8 |
| roadSiteValleySnap | true | false | road.js:2836 | all 8 |
| roadGraphMaxDegree | 0 (no cap) | 3 | road.js:3141 | all 8 |
| roadV2 (missing) → vSmoothM | 0 | 15 | road.js:5723 | all 8 read `roadV2` |
| roadV2 (missing) → crestHold / sagLoad | 0 / 0 | 0.5 / 1 | road.js:13175 (`roadV2 ?? {}`) | all 8 read `roadV2` |
| roadJunctionKinkDeg | 0 | 9 | road.js:9892, 12596, 13513 | invariance, restream-invariance, road-band-coverage |
| roadJunctionPadTerrainBias | 3.0 | 0 | road.js:12962 | invariance, restream-invariance, road-band-coverage, replay-selftest |
| roadJunctionCarveRadius | halfWidth × 2.5 = 12.5 | 7 | road.js:9806, 12662 | invariance, restream-invariance, road-band-coverage |

Not fallbacks, but the old `TEST_PARAMS` also overrode two keys away from the game: `roadMinTurnRadius` 45
(game 15) and `roadClearanceMargin` 0.5 (game 0.15). Their fallbacks (`?? 12`, `?? 0.25`) were therefore NOT
reached. The router price list was not affected: a missing `roadV2` falls back to `data/road-v2.js`, the
same object, so `cTurn ?? 0`, `cCut2 ?? 0` and `portalCover ?? 2` in corridor-router.js never fire anywhere.

Disagreeing fallbacks NO gate reaches (every caller passes complete params):

| Parameter | Fallback | Game | Sites |
|---|---|---|---|
| roadMinTurnRadius | 12 (one site 0) | 15 | road.js ×15 (3381 … 12254; `?? 0` at 8099) |
| roadClearanceMargin | 0.25 | 0.15 | road.js ×9, road-mesh.js:492, 1105, poi.js:1009, 1336, 1599 |
| roadV2.cTurn / cCut2 / portalCover | 0 / 0 / 2 | 45 / 0.12 / 6 | corridor-router.js:355, 360, 529, 816, 818 |
| roadV2.crestHold / sagLoad | 0 / 0 | 0.5 / 1 | corridor-router.js:1003-1004, road.js:5684, 13198, 13218 |
| terrainNoiseScale | 0.15 | 0.3 | road-mesh.js:130 |
| terrainTreelineHi | 105 | 200 | terrain.js:156, 1815, 1993 |
| terrainRockSparsity | 2.0 | 6 | terrain.js:223, 1944 |
| roadFillRockBury | 0.6 | 2.5 | terrain.js:1782 |
| terrainTexTileGrass | 1.6 | 2 | terrain.js:190 |
| terrain colours (dirt, grass ×2, meadow, rock, rock-gap green) | various hex | various hex | terrain.js:1806-1943 |
| water.widthFlatScale | 1 | 2.6 | main.js:290 |
| roadSiteSpacing | 256 | 640 | main.js:630-631, road-network-worker.js:74 |

**Gates before (main 522e782e) → after (branch).** `node test/run-all.mjs --all`, pool 8, both 205/206; the
one red both times is road-battery-gates → road-clearance (BUG-274, same 2 violating pairs). **No gate
changed pass/fail.** All 8 `road-headless` gates moved their numbers; every other gate's output is
identical apart from timings and its random seeds.

| Gate | Before (old subset) | After (game values) |
|---|---|---|
| road-minradius | worst radius 12.00 m, fold floor 5.5 m | worst 12.00 m, fold floor 5.15 m |
| centerline-curvature | worst 12.000 m over 1348 edges; 0/1554 primitives under floor; 306 shared edges, 0 mismatched | worst 12.000 m over 183 edges; 0/315; 38 shared edges, 0 mismatched |
| centerline-nearest-parity | 164 centerlines, 65 509 samples, 492 000 queries, 0 mismatched | 24 centerlines, 9 586 samples, 72 000 queries, 0 mismatched |
| invariance | 656 network pts, 2680 on-road, 78 slices, 0 mismatches | 295 pts, 1277 on-road, 37 slices, 0 mismatches |
| road-band-coverage | 4523 on-road pts, 0 dropouts | 1973 on-road pts, 0 dropouts |
| restream-invariance | 6356 on-road pts, 57 runs cached, 0 Δ | 2954 on-road pts, 13 runs cached, 0 Δ |
| ribbon-carve | 12-slice run, worst seam step 0.131 m (< 0.35) | 20-slice run, worst seam step 0.049 m |
| replay-selftest | runKey match, Δ 0 | other runKey, match, Δ 0 |

The fold floor in the two radius gates is `roadHalfWidth + roadClearanceMargin`: 5 + 0.5 → 5 + 0.15.

**fingerprint-world** before vs after: ALL IDENTICAL, every window (expected: it already used `RANGER_PARAMS`,
and `src/` did not change, so the game's world is the same).

**Reading it (judgement).** Nothing went red, so neither a threshold nor the game's road is shown to be off.
The real cost is **coverage**: at the game's site spacing (640 m vs 256 m) and minimum distance (420 m vs
90 m) the same sample regions hold 2–7× less road (1348 → 183 edges, 164 → 24 centerlines). The gates now
judge the road players drive, but less of it per run. Two side notes, both unverified: the worst centreline
radius is exactly 12.000 m under BOTH sets, though the minimum-turn parameter went 45 → 15, which hints at a
hard 12 m floor somewhere that does not read the parameter; and with the junction knobs (kink 9°, pad terrain
bias 0, carve radius 7 m) now at game values, the invariance gates finally exercise the shipped junction code.

**Recommendation.** Keep the gates on game values. Win the coverage back by widening the sampled regions or
adding a seed in the 8 gates (sized to ≈ the old edge count), not by going back to the subset. Then delete
the disagreeing fallbacks: once every gate passes complete params, no caller reaches them, and each one is a
second, wrong copy of a number.

## Physics and audio fallbacks (2026-12-01)

**Method.** `test/fallback-scan.mjs` lists every `obj.key ?? literal` / `|| literal` and compares the literal
with `RANGER_PARAMS` and every `VEHICLES` preset (all presets spread `RANGER_PARAMS`, parts only `Object.assign`
over it, so every vehicle publishes every key). `test/fallback-probe.mjs`, a node preload, then logged which
disagreeing sites the 72 affected gates actually REACH (a key read on an object that lacks it): **none of the
53**. The `||` sites were also checked against the debug sliders' minimums and the parts' patches: none can
set those keys to 0, so no `||` literal fires through a falsy value either.

**Counts** (physics: physics, tire, suspension, drivetrain, damage, abs, fuel, alignment, world-contacts,
clutch-assist, vehicle, physics-engine, terrain-physics, main.js's physics reads):
- (a) agrees with the data: ~110, left (as the road pass did). Includes `|| 0` on keys whose data is 0.
- (b) disagrees: 53. **47 deleted**: physics.js 16 (brake torque ×2, wheelWidth ×5, frictionCoeff ×2,
  tireSlipVelRef, tireRelaxationLength ×2, camberThrustCoeff, rollingResistanceCoeff, aeroDragArea, carcass
  damp ×2), drivetrain.js 12 (reverseRatio ×2, idleColdRPM ×2, ignitionCrankRPM ×2, engineTorqueCurve,
  shiftUpRPM, shiftUpLightRPM, kickdownRPM, shiftHysteresisLight, engineOffRpmLag), suspension.js 6,
  alignment.js 3, damage.js 3, abs.js / fuel.js / world-contacts.js 1 each, main.js 1 (cgHeight). **6 held**
  in tire.js (`gripLoad`'s four `?? 0 / ?? Infinity`, `computeTireForces`' tireSlipVelRef and frictionCoeff):
  unreached by any gate too, but `gripLoad`'s literals switch load sensitivity off when absent, so they read
  as an optional-feature default rather than a lie; left for a decision.
- (c) guards, not fallbacks: 69 on keys no data file defines (runtime `_scale` keys from damage.js,
  `_drivenInertia`, `stowedKg`/`fittedKg` written by main.js, vehicle state, opts), plus per-wheel array and
  division guards.
- (d) phantom knobs: none.

**Audio** (`src/*-audio.js`, `sample-audio.js`, the volume calls in main.js): 1 disagreeing, deleted at both
ends: `tireScreechVolume ?? 0.5` (data 0.7) in main.js and `screech ?? 0.5` in `setTireAudioVolumes` (its only
caller passes the live `RANGER_PARAMS`). The other volume fallbacks agree. Guards left: the `??=` lazy noise
buffers, `BLIP_HZ[speaker] ?? 587`, `ENGINE_TRIM_DB[engine] ?? 0`, `|| 0` on live signals. Not a fallback but
the same kind of stale copy: `tire-audio.js` `let screechVol = 0.5` (data 0.7); main.js sets the volume before
every update, so 0.5 is never heard.

**Out of scope, listed only** (FX / debug / render, same class): dirt-spray.js:496 `wheelWidth || 0.25`,
dust.js:340/381 `dustColor ?? 0`, smoke.js:182 `smokeColor ?? 0`, debug.js:1507 `tireSlipVelRef || 1.0`,
vehicle-model.js:870 `suspensionBodyOffsetRear || 0`.

## Log
- 2026-11-30 — minted by the orchestrator from the audit and the owner's rulings.
- 2026-11-30 — audit part 2 in; its safe items added. Its two import cuts (offer-board.js→day.js, →demolition.js) went to INFRA-19. Owner calls carded: `audit2-picks`.
- 2026-11-30 — q37 lane, branch `land/qual-37-clean-ups` (610be1de..dd9cafb3, 12 commits): src+data+test 287 in / 616 out. Fingerprints world + physics identical to main. Pad fill: 0 earClip trips in 897 pads (gate seeds 3/6/7, three seed-6 windows, 30 random seeds), cut. Furniture: only test/fragile-cargo pinned it (removed); tracker Items data has no furniture key; `tools/dashboard/items-questions.js:190` still says "furniture-tagged items" (stale prose, owner's text, left). `npm run test:all`: 205/206, the one red is road-battery-gates → road-clearance only (known, BUG-274).
- 2026-11-30 — owner picks: road fallbacks = report first (point the gates at the game's values, show which gates move, delete nothing yet); audit part 2 = delete the retired pay-model derivations, add the rarity colours to the palette as they are.
- 2026-11-30 — econ lane, branch `land/econ-1130`: audit part 2 picks done. S-6 comment derivations gone (economy.js's went with the FEAT-343 tip rewrite, paper-route.js's header and PAPER_PARAMS block cut to one copy, 24 lines); rarity colours added to UI-STYLE.md §3 as `--rarity-*` (values unchanged), table moved from data/parts.js to src/ui-colors.js, imports in inventory-screen, service-screen, test/parts.mjs.
- 2026-11-30 — roadfb lane, branch `qual/37-road-fallbacks` (8fde927a): `TEST_PARAMS` = the game's params. test:all before/after both 205/206 (road-clearance, BUG-274); 8 road-headless gates move numbers, none flips; fingerprint-world identical. Report above. Unverified: the 12.000 m radius floor's source; bore-collider's stub not probed.
- 2026-12-01 — orchestrator: road fallbacks landed on main 09d01a7a.
- 2026-12-01 — q37c lane, branch `qual/37-fallbacks-3` (590faaa0, 3c8189ad, this commit): physics/audio pass, section above. Counts: (a) ~110 left, (b) 53 = 47 deleted + 6 tire.js held, (c) 69 + index/division guards, (d) 0. Probe over the 72 affected gates on the unedited base: 0 of 53 sites reached. fingerprint-physics main vs branch ALL IDENTICAL; `run-all --changed` (12 paths, pool 8): `RUN-ALL: all 81 gates green ✓`. Unverified: main.js's two edits (cgHeight, screech volume) have no headless gate; cdp-smoke not run on the branch.
