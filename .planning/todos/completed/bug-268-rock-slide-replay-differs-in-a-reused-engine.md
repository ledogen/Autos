---
id: BUG-268
type: bug
status: closed
severity: minor
opened: 2026-11-26
source: lane a, 2026-11-26 — found while preparing BUG-258 (ridgeRoundM 4); not caused by it
relates: BUG-258, FEAT-26, test/rockslide-physics.mjs, src/rockslide.js, src/physics-engine.js
---
lane: engine & world

# BUG-268: A rock slide replayed in an engine that has already run slides lands its rocks elsewhere

## Next steps
Gate amended on `land/bug-268-slide-replay` (lane c): the replay runs in a FRESH engine. Waiting on the orchestrator: land it, and say whether the narrowed claim needs a DEC. Then close.

## Summary
`rockslide-physics` releases the same slide twice with the same rng seed. Run first in an engine that has already stepped other slides, the second run ends with different rock positions. The gate line "the same slide replays to the same rock positions" fails. The comment in the gate says the engine is deterministic, so replay is not deterministic across engine reuse.

## Description
Seen on the BUG-258 terrain branch (land/bug-258b-ridge-round, rounded ridges), gate `rockslide-physics`, seed 1828043085. That branch changes the heightfield under the slides, so it exposed the difference; it did not cause it. The gate steps cut 0 (`slide(c, 100)`), destroys its rocks, then steps the same cut again with the same rng seed in the same engine, and compares the end positions. The second run is the first run's replay in an engine that has already run that slide.

Not yet reproduced on main. Suspects: Box3D keeps warm-start or contact caches, or hands out body ids and orders islands by creation history, so a destroyed-and-recreated body set is not the same simulation. A fresh-engine replay (build a new world for the second run) would show whether the difference lives in the engine or in the gate.

A replayed run log must still mean one thing, so if the engine cannot guarantee this the fix is either to reset the engine's caches between slides (adapter `physics-engine.js`) or to say in the gate that only a fresh engine replays.

## Tracker
- [x] Reproduce on main (same slide, used engine vs fresh engine, report the position difference): fresh 0; the gate's case (prior = S) 0 on main; prior other batch 8.2 cm; BUG-258b world 3.64 m
- [x] Cause named: Box3D history, not our code (body-id recycling order + stepped history); `batchBodies` is pure in its rng
- [ ] Fix, or the gate's claim narrowed with a DEC if the engine cannot give it (gate narrowed to a fresh engine; DEC: orchestrator's call)
- [x] `rockslide-physics` green (main 21 s, was 15 s; BUG-258b world green too)

## Links
BUG-258 (the terrain change that exposed it, ticket Log 2026-11-26) · gate `test/rockslide-physics.mjs` (line "the same slide replays to the same rock positions")

## Files
`test/rockslide-physics.mjs` (`slide`) · `src/rockslide.js` (`batchBodies`) · `src/physics-engine.js` (`createBody` / `destroyBody`)

## Log
- 2026-11-26: minted from lane a's findings on land/bug-258b-ridge-round (gate run 151/162). Not reproduced on main.
- 2026-11-26 (lane c): scratch `wip/bug-268/replay.mjs`. Cut 0 seed 100 (7 rocks): fresh engine 0 m; after S itself 0 (gate green on main). Main world: prior seed 200 with 0 steps 0, with 720 steps 8.2 cm (same ids: stepped history). BUG-258b world: every prior that permutes the rocks' ids 3.64 m, even 0 steps; destroying S in reverse (ids back in order) 0. Divergence is a 3 mm jump at step 90 (first contacts), then chaos.
- Game does not depend on it: director rng is Math.random, slides in flight are not saved, nothing replays physics. Fix is test-only: replay in a fresh `world()`. src/ untouched, so fingerprint-physics identical by construction.

**Resolution (2026-11-26):** not a game defect. Box3D keeps history after `destroyBody` (freed body ids are reused last-in-first-out, and stepping leaves solver state), so only a fresh engine replays a slide exactly. Nothing in the game replays slide physics. The gate now replays in a fresh world (merged from land/bug-268-slide-replay).
