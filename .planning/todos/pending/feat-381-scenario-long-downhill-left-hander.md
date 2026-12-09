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
BLOCKED (2026-12-09): the captured road is not in the headless world for this seed, free roam or story (Log). Either find
why the owner's game built a different road here (a determinism / window bug in road.js, its own ticket), or the owner
picks a road the free-roam world does build. No scenario entry added.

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

## Files
`data/scenarios.js`

## Log
- 2026-12-09: minted from chat.
- 2026-12-09 (lane): BLOCKED at the first box. The captured run `g:-2172223,4201217,-2:-3149372,4970498,-2` joins two BUG-105 bend
  nodes (k = -2). Headless free roam at the mark (built as test/scenario-route.mjs) gives `g:-6,7,0:-3329611,4490605,-1` instead,
  mark 8.1 m off its centerline; the drive trace sits a median 109 m, max 356 m from the free-roam road (it is another road).
  Headless story (buildRoadRegion, then streamed along the trace) and a 320 m window streamed along the trace give the same
  free-roam road. src is identical to the :8002 play build (06aafe83). Probes: main's `wip/feat-381/{explore,story-check,window-check}.mjs`.
