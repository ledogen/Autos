---
id: FEAT-381
type: feature
status: open
severity: minor
opened: 2026-12-09
source: owner, 2026-12-09 chat — "Make a new scenario from the capture. Start the run at the top of the hill. It should be a long downhill left-hand corner. Take it as long as it seems like you could maintain 40 mph. I'm guessing total length should be around 1 to 2 miles."
relates: FEAT-62, FEAT-347, DEC-645, data/scenarios.js, test/scenario-route.mjs
---
lane: unplaced

# FEAT-381: Scenario: the long downhill left-hander (seed 2549792254)

## Next steps
The road is the FINAL MISSION's boss road (FEAT-326), which free roam never builds. A trial needs a way to build it:
design below (Decisions), it touches src/main.js, so it waits for main.js to be free. Then extract the poses, and the
owner names it (DEC-645).

## Summary
A trial from the owner's capture on the final mission: start at the top of the hill, down a long left-hand corner, and on as
long as the road would hold 40 mph (17.9 m/s); 1 to 2 miles (1.6–3.2 km).

## Description
Capture `wip/feat-381/aaed4123-autos-capture-1796805208089.json` (copied into main's wip/): seed 2549792254, story mode, mark
(-3345.6, 4551.7), truck heading south (+z) at 29.9 m/s, road run `g:-2172223,4201217,-2:-3149372,4970498,-2`, arcS 1725, minR 249 m.
The streamCenterHistory shows the approach from the east (-2099, 4187) through (-3350, 4371) to the mark. The run log beside it
(`23a7ff80-…jsonl`) is the same drive.

## Tracker
- [ ] The road the scenario needs exists for seed 2549792254 in free roam (trials run there) at the same place as the story world
- [ ] Start at the crest; the descent is a long left-hander; end where the road stops holding 40 mph (curvature: lateral accel at
      17.9 m/s; grade; a junction), 1.6–3.2 km
- [ ] Poses (spawn, start, gates, finish) extracted from the routed road; test/scenario-route.mjs green
- [ ] Name and blurb: owner's (DEC-645); a placeholder id until then
- [ ] Screenshots of the start, the corner and the finish for the owner

## Decisions
- Design (lane, 2026-12-09, not built: src/main.js is held by another lane). The scenario field is `storyRoads: true`. On it,
  `_startScenario` (main.js) does this after `applyWorldSeed`:
  1. Warm the seed's story region network at the story centre (the same spawn decision story mode uses): `pumpRegionWarm`.
  2. Call `buildBossWorld({ road, pois: null, center, R: REGION_RADIUS_M, rawH, heightAt, isWet })`. This builds the roads only:
     no camp, no camp-leg slides, no barricade, no signs, no boss slides.
  3. Freeze routing for the run, as story mode does, and on `_exitScenario` rebuild the free-roam network.
  Checked headless: the boss road is a pure function of the seed, the region network, terrain and water. Passing
  `pois: null` builds the same road (same run key and arcS at the mark). The other files it touches:
  - `test/scenario-route.mjs` builds such a scenario's world with buildRoadRegion + buildBossWorld.
  - `data/scenarios.js` gets the field and the entry.
  Cost: the story loading screen's region build, plus about 5 s for buildBossWorld headless, on the main thread.

## Files
`data/scenarios.js`

## Log
- 2026-12-09: minted from chat.
- 2026-12-09 (lane): BLOCKED at the first box. The captured run `g:-2172223,4201217,-2:-3149372,4970498,-2` joins two BUG-105 bend
  nodes (k = -2). Headless free roam at the mark (built as test/scenario-route.mjs) gives `g:-6,7,0:-3329611,4490605,-1` instead,
  mark 8.1 m off its centerline; the drive trace sits a median 109 m, max 356 m from the free-roam road (it is another road).
  Headless story (buildRoadRegion, then streamed along the trace) and a 320 m window streamed along the trace give the same
  free-roam road. src is identical to the :8002 play build (06aafe83). Probes: main's `wip/feat-381/{explore,story-check,window-check}.mjs`.
- 2026-12-09 (lane, orchestrator's lead): it is the boss road. Story region + buildBossWorld headless (`wip/feat-381/boss-check.mjs`)
  matches the capture exactly (run key, arcS 1725.4, gradeY 72.72). The trace is all on it. The camp is at (-2172, 4201), and the road is 10.3 km to its end.
  Profile from the camp: crest at S 472 (y 186). Tight left at S ~1490 (R ~45-48 m; the owner slowed to 14 m/s there). Valley at S ~2250
  (y 30), crest to valley 1.78 km and 156 m of drop. Then R 42 m right at 2050, R 64 m left at 2150, and 20-25 % up out of the valley.
