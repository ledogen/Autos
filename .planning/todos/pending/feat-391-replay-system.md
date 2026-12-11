---
id: FEAT-391
type: feature
status: open
severity: minor
opened: 2026-12-10
source: owner, 2026-12-10 — "it might pay dividends to make a replay system even if it cheats a little (since our physics are non deterministic i assume it must)"
relates: FEAT-390, FEAT-242, src/autopilot.js, test/fingerprint-physics.mjs
---
lane: unplaced

# FEAT-391: replay system — re-watch a drive from any camera, for videos

## Next steps
Nobody yet. Owner: say when it is wanted (it serves the marketing videos, not the alpha). Then a lane answers the
determinism question below before choosing a design.

## Summary
Record a drive, play it back, and film it from free cameras: the material for dev-y videos (a stunt jump, hauling ass
and barely holding it, a perfect-seed speedrun). The owner accepts a replay that "cheats a little".

## Description
### Two designs, cheapest first
1. **Pose recording (cheats, always works).** Store the truck's position, rotation, wheel spin and steer angle every
   frame (or every few, interpolated). Playback skips the physics and just places the meshes. About 60 B per frame for
   the truck, so ~13 MB for an hour at 60 fps before compression. Debris, props knocked flying and dust need their own
   tracks or they go missing.
2. **Input recording (exact, if the sim is deterministic).** Store the seed and the controls per physics step; replay
   re-runs the simulation. Tiny files, and everything (props, debris) comes back for free. Only works if every run of
   the same inputs gives the same state.

### Is the physics actually non-deterministic?
Possibly not. The step is a fixed timestep, `src/physics.js` and the adapter read no clock and no `Math.random`, and
`test/fingerprint-physics.mjs` already gets an identical full-state hash across 900 steps on the same machine. The
likely sources of drift are around the step, not in it: terrain chunks and prop colliders arrive from Workers at
wall-clock-dependent times, so the truck may meet a collider a frame earlier or later on a replay. Snapshotting the
truck's state every few seconds and re-syncing to it would cover that ("cheats a little").

## Tracker
- [ ] Decide design 1 or 2 (measure determinism in the real app first: record inputs, replay twice, compare poses).
- [ ] Record and play back a drive with a free camera.
- [ ] Export: at least a way to screen-record the playback cleanly (no HUD).

## Open questions
- Owner: when is this wanted — before the first videos, or later?
