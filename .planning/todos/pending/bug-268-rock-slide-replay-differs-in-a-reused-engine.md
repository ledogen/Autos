---
id: BUG-268
type: bug
status: open
severity: minor
opened: 2026-11-26
source: lane a, 2026-11-26 — found while preparing BUG-258 (ridgeRoundM 4); not caused by it
relates: BUG-258, FEAT-26, test/rockslide-physics.mjs, src/rockslide.js, src/physics-engine.js
---
lane: engine & world

# BUG-268: A rock slide replayed in an engine that has already run slides lands its rocks elsewhere

## Next steps
Unassigned. First find what state a used engine keeps that a fresh one does not (body ids, solver warm-start cache, contact cache, island order).

## Summary
`rockslide-physics` releases the same slide twice with the same rng seed. Run first in an engine that has already stepped other slides, the second run ends with different rock positions. The gate line "the same slide replays to the same rock positions" fails. The comment in the gate says the engine is deterministic, so replay is not deterministic across engine reuse.

## Description
Seen on the BUG-258 terrain branch (land/bug-258b-ridge-round, rounded ridges), gate `rockslide-physics`, seed 1828043085. That branch changes the heightfield under the slides, so it exposed the difference; it did not cause it. The gate steps cut 0 (`slide(c, 100)`), destroys its rocks, then steps the same cut again with the same rng seed in the same engine, and compares the end positions. The second run is the first run's replay in an engine that has already run that slide.

Not yet reproduced on main. Suspects: Box3D keeps warm-start or contact caches, or hands out body ids and orders islands by creation history, so a destroyed-and-recreated body set is not the same simulation. A fresh-engine replay (build a new world for the second run) would show whether the difference lives in the engine or in the gate.

A replayed run log must still mean one thing, so if the engine cannot guarantee this the fix is either to reset the engine's caches between slides (adapter `physics-engine.js`) or to say in the gate that only a fresh engine replays.

## Tracker
- [ ] Reproduce on main (same slide, used engine vs fresh engine, report the position difference)
- [ ] Cause named (engine state, or an rng/order dependency in `batchBodies`)
- [ ] Fix, or the gate's claim narrowed with a DEC if the engine cannot give it
- [ ] `rockslide-physics` green

## Links
BUG-258 (the terrain change that exposed it, ticket Log 2026-11-26) · gate `test/rockslide-physics.mjs` (line "the same slide replays to the same rock positions")

## Files
`test/rockslide-physics.mjs` (`slide`) · `src/rockslide.js` (`batchBodies`) · `src/physics-engine.js` (`createBody` / `destroyBody`)

## Log
- 2026-11-26: minted from lane a's findings on land/bug-258b-ridge-round (gate run 151/162). Not reproduced on main.
