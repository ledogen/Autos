---
id: FEAT-391
type: feature
status: closed
severity: minor
opened: 2026-12-10
source: owner, 2026-12-10 — "it might pay dividends to make a replay system even if it cheats a little (since our physics are non deterministic i assume it must)"
relates: FEAT-390, FEAT-242, src/autopilot.js, test/fingerprint-physics.mjs
---
lane: r391

# FEAT-391: replay system — re-watch a drive from any camera, for videos

## Next steps
v1 BUILT on land/feat-391-replay (lane r391, 2026-12-19): pose-recording take, placed cameras, "Shoot every camera", take
JSON download/load, headless re-film `node test/film-take-cdp.mjs`. Orchestrator: run it + cdp-smoke; then the owner tries
it (debug panel -> Filming -> Replay). Next build: particles / debris tracks, auto-cut between cameras, offline frame render.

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

### v1 as built (design 1, 2026-12-19)
- A take = flat numbers, 22 per drawn frame: sim time, body position + quaternion, velocity (lamps), wheel phase x4,
  front steer x2, strut compression x4, brake. ~14 KB per second of JSON at 60 fps (gate-pinned). Recorded from the
  DRAWN (interpolated) pose each render frame; a held sim draws no new frame, so holds drop out of the take.
- Playback holds the sim (`_heldPause`), poses `_renderPos/_renderQuat` from the take and swaps the wheel/lamp fields into
  vehicleState for `syncMeshesToState`, then swaps them back (`film.swapOut`). Physics never steps; engine sound is muted
  by the hold. Speed = the film Time scale slider, Pause = the film Pause box, Scrub slider, Restart, Loop.
- Placed cameras = tripods (position + FOV) saved WITH the take. "Shoot every camera" plays the take once per camera
  and records each to a WebM (existing MediaRecorder path, 1080p60); files are named `autos-film-cam<N>-*.webm`.
- NOT in a take (v1): dust / smoke / spray (off during playback), debris, knocked props, rockslides, engine sound,
  headlight mode (the live one shows). A take re-films in its own seed only (the panel warns); a story-run take
  re-filmed headless in free roam is unverified (story world may differ from free roam on the same seed).
- Design 2 (input recording) not attempted: design 1 always works and was what the owner's workflow needs (DEC-786).

## Tracker
- [x] Decide design 1 or 2: design 1 (pose recording), DEC-786's workflow needs nothing more.
- [x] Record and play back a drive, filmed from any rig (browser run pending)
- [x] Placed cameras along a route; shoot the take from each (browser run pending)
- [x] Export: take JSON download / load; headless re-film per camera, `test/film-take-cdp.mjs` (browser run pending)
- [ ] Owner try: drive a line in chase, re-film it from placed cameras
- [ ] Particles / debris tracks; auto-cut between cameras; offline frame-by-frame render (FEAT-399 step 4)

## Decisions
- 2026-12-19, owner (DEC-786): "set a bunch of cameras up along a route and then just drive the route in chase cam and
  then render the camera angles from all four positions after the fact ... easier for me to just hand off to the robot".

## Open questions
- Answered: when is it wanted (now, DEC-786).

## Files
- `src/film-rigs.js` (take maths: `takeFrame`, `sampleTake`, gated by `test/film-rigs.mjs`), `src/film-cam.js` (record,
  play, cameras, shoot, JSON), `src/main.js` (hold, pose swap, particles off, `film.update(..., drawnT)`), `src/debug.js`
  (Filming -> Replay folder), `test/film-take-cdp.mjs` (headless re-film).

## Log
- 2026-12-19 (lane r391): v1 built on land/feat-391-replay. Gate film-rigs green. Unverified: any browser run.
- 2026-12-21 — closed under ship mode (DEC-810): replay v1 merged (land/feat-391-replay); particles, auto-cut and offline render are post-alpha.
