---
id: FEAT-381
type: feature
status: closed
severity: minor
opened: 2026-12-09
source: owner, 2026-12-09 chat — "Make a new scenario from the capture. Start the run at the top of the hill. It should be a long downhill left-hand corner. Take it as long as it seems like you could maintain 40 mph. I'm guessing total length should be around 1 to 2 miles."
relates: FEAT-62, FEAT-347, DEC-645, data/scenarios.js, test/scenario-route.mjs
---
lane: unplaced

# FEAT-381: Scenario: the long downhill left-hander (seed 2549792254)

## Next steps
Built on land/feat-381-scenario (worktree CarGame-feat365): `storyRoads` + the trial `crest-to-valley`.
1. Browser job: `node test/feat381-shots.mjs --out=/Users/ledogen/CodeShit/CarGame/wip/feat-381/shots` (own Vite): load, seat
   on the boss road, GPS, three pictures (start, tight left, finish), the window handed back on exit.
2. BUG (owner's run 12-10): no countdown, no timer HUD. Cause not found statically; the browser job now checks both on a
   control (the descent) and this trial and dumps the HUD's DOM state. Fix, then land.

## Summary
A trial from the owner's capture on the final mission: start at the top of the hill, down a long left-hand corner, and on as
long as the road would hold 40 mph (17.9 m/s); 1 to 2 miles (1.6–3.2 km).

## Description
Capture `wip/feat-381/aaed4123-autos-capture-1796805208089.json` (copied into main's wip/): seed 2549792254, story mode, mark
(-3345.6, 4551.7), truck heading south (+z) at 29.9 m/s, road run `g:-2172223,4201217,-2:-3149372,4970498,-2`, arcS 1725, minR 249 m.
The streamCenterHistory shows the approach from the east (-2099, 4187) through (-3350, 4371) to the mark. The run log beside it
(`23a7ff80-…jsonl`) is the same drive.

## Tracker
- [x] The road the scenario needs exists in the trial: `storyRoads: true` builds the story region + the boss road from the seed
      (main.js _holdStoryRoads, roads only), the stream held until exit
- [x] Start at the crest; end at the valley (DEC-670): 1760 m, 155 m of drop, the tight left (R 42 m) at 1050 m, six gates
- [x] Poses (spawn, start, gates, finish) extracted from the boss road; test/scenario-route.mjs green (every pose on the boss run)
- [ ] Browser: the trial loads, seats on the boss road, and exit hands the window back (test/feat381-shots.mjs)
- [x] Name and blurb: owner's (DEC-645): "crest to valley", id `crest-to-valley`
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

- DEC-670 (owner, 2026-12-10): end at the valley; a slower load is fine.
- Name (owner, 2026-12-10, card feat381-name, DEC-645's rule): "crest to valley", id `crest-to-valley`.

## Files
`data/scenarios.js` · `src/main.js` (_holdStoryRoads, _bossRoads, _scnRoadsHeld) · `test/scenario-route.mjs` · `test/feat381-shots.mjs`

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
- 2026-12-10 (lane): built d6d98ac6. `storyRoads` → _startScenario builds the region at resolveSpawn (worker buildNow at the warm
  radius) + buildBossWorld(pois null); `_scnRoadsHeld` gates the frame-loop stream, the spawn warm and _groundReadyAt; _exitScenario
  sets 320 m back. Gate: storyRoads poses checked on buildRoadRegion + buildBossWorld (+~17 s). Browser unverified (DEC-630).
- 2026-12-10 (lane): browser job: load to GO 19.5 s, seated on the boss road, exit hands the window back; GPS had no route.
  Cause: free roam's planner wall is the streamed band (mission.js _planRegion: centre 129,8, r 2800 − margin); the boss road
  is ~5 km out. Fix 77b4ff43: while held, missionSystem's getRegion is { centre, r: Infinity } (the held network is the
  whole world). Gate: every leg start → gates → finish plans along the boss road. Re-run the browser job.
- 2026-12-10 (lane): named crest to valley (74f42b95). Owner: no 3-2-1, no timer. Static read: _renderScenarioUI is the only
  writer that shows #mission-hud and nothing storyRoads-specific hides it; the 12-10 start.png shows the "hold B" row, which only
  shows with body.story-run or a pad, and story-run moves #mission-hud into #job-block (FEAT-342). Unconfirmed: a3a9318e's job reports it.
- 2026-12-10 (lane): orchestrator's diagnostic run (a3a9318e) passed: countdown + ticking timer on the descent and crest to valley.
  Every leave-story path goes through storySystem.exit → onRegionExit, which removes story-run and unmounts first. The one code
  difference between the failing run (no HUD, fresh page, 12-10 00:xx) and the passing one is the GPS fix 77b4ff43 (+ unrelated
  poi/physics from main). Owner's build likely predates it. 4a803285 replays his path (story → menu → both trials) to settle it.
- 2026-12-10: LANDED (merge bb179fa7): "crest to valley". Main check: 14 gates green, smoke 49 steps, pad-e2e ALL OK. HUD report (inbox 20261210074931-5kxd): the countdown and timer pass in the browser job both fresh and after story → menu; the owner's 8002 build predated the GPS fix 77b4ff43. 8002 rebuilt.
