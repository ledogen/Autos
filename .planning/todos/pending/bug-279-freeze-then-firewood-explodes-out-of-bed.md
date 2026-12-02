---
id: BUG-279
type: bug
status: open
severity: major
opened: 2026-11-28
source: owner, tracker inbox 2026-11-28
relates: src/physics.js, src/physics-engine.js, cargo bodies, the fixed-timestep accumulator in src/main.js
---
lane: unplaced

# BUG-279: A frame freeze, then the firewood explodes out of the bed

## Next steps
On main since 2026-11-28 (a0ea5338). Left: the owner drive: haul a load over rough ground (crests, ditch lips) and expect the load to stay in the bed with no freeze and spill. The headless strike is one plausible match for the report, not a replay of it.

## Summary
Owner: "I was playing a game and I had a glitch where it looked like the car momentarily froze but the firewood in the bed kept moving then when the game caught up the firewood was outside of the truck and it exploded all over the place which cost me the mission. This sort of instability is unacceptable."

## Description
**Not a frame stall.** main.js runs every catch-up step as the same fixed step for the truck and the load (one
`engine.step` inside `stepPhysics`), and a long frame is clamped to 0.25 s, so a stall cannot part them: a 0.25 / 1 / 3 s
frame ends bit-identical to the same number of unstalled steps (gate check 3).

**Root cause: the engine's swept-collision park.** The chassis is a Box3D bullet. When a fast body's sweep hits something
inside a step, the engine parks it at the impact, keeps its velocity, and drops the rest of the step; every other body
travels the whole step. A static strike (belly on a crest, bumper on a ditch lip) parks the chassis step after step while
the loose load, touching nothing static, flies on at road speed out over the cab, and the truck then drives into it.
Measured headless: 12 bundles at 27 m/s over a 0.5 m belly strike, the truck parked 19 steps running (~0.3 s standing
still on screen), 0/12 left in the bed, bundles kicked to 31 m/s. Proof the park is the mechanism: the engine's body move
event reports the SOLVED pose and GetTransform the parked one (0.416 m vs 0.125 m of advance on a parked step).
BUG-161 met the same park for welded loads (fixed with weld projection); cargo-bed (2026-09-29) met it for the chassis
sweep against unflagged cargo (fixed with the bullet flag). Neither covered a loose load and a static strike.

**Fix.** `physics-engine.js` `_carryRiders`: a body set to ride a carrier (`ride(handle, carrier)`) is moved by the
carrier's park (solved pose → parked pose) at the end of the step, so the load ends where it sits in the bed after the
solved step. debris.js beforeStep sets every body in the bed well to ride the chassis, alongside the bullet flag.
APPROXIMATION: riders lose the same slice of time the engine's park takes from the chassis (gravity over that slice and
their own rotation relative to the bed over it go with it). Velocities untouched. An unparked step is untouched.

## Tracker
- [x] Reproduced headless with a stalled frame (no desync: a stall is the same fixed steps) and with a belly strike (the bug)
- [x] Root cause named: the bullet chassis' swept-collision park drops the rest of its step; the loose load does not
- [x] Cargo stays in the bed through a 0.25 s, 1 s and 3 s stall, and through the strike (gate `test/cargo-park.mjs`)
- [ ] Owner drive with a haul load over rough ground

## Decisions
None governing (checked DEC-074/076/077 seams, DEC-168 felt g, DEC-185 frame cap). Adapter-only, plus debris.js's handle call.

## Open questions
- The chassis itself still loses the parked time (the engine's model). With the load carried it shows as a 1–2 step hitch on a hard strike, not a spill.

## Links
BUG-161 (weld projection, same park), cargo-bed gate (chassis sweep vs cargo, 2026-09-29).

## Files
src/physics-engine.js, src/debris.js, test/cargo-park.mjs, test/gates.mjs

## Log
- 2026-11-28 — minted from the inbox note.
- 2026-11-28 — lane s: fix on land/bug-279-cargo-freeze (8114ce84, e6a83f63). cargo-park on main: 0/12 aboard, 19 parked
  steps, 31.4 m/s bundles → branch: 12/12, 2 parked, 27.3 m/s. 30 bundles: 0/27 → 20/27 (the truck goes airborne).
- 2026-11-28 — gates: run-all --serial on the changed paths 49/49 green (cdp-smoke/pad-e2e held back); fingerprint-physics
  vs main ALL IDENTICAL (no riders there, and an unparked step never moves one). Unverified: the owner's incident itself.
- 2026-12-01 — reconciled against main: a0ea5338 merged land/bug-279-cargo-freeze on 2026-11-28.
