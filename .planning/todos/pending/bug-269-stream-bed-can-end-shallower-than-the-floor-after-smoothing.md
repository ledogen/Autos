---
id: BUG-269
type: bug
status: open
severity: minor
opened: 2026-11-26
source: lane a, 2026-11-26 — found while preparing BUG-258 (ridgeRoundM 4); not caused by it
relates: BUG-258, FEAT-24, src/water.js, test/stream-carve.mjs
---
lane: engine & world

# BUG-269: The stream's sideways smoothing keeps the old height, so a bed can end shallower than the floor

## Next steps
Fixed on `land/bug-269-stream-bed` (abc20e80): awaiting landing. Then BUG-258's branch picks it up on its next `git merge main`.

## Summary
After a stream is traced, its points get two light sideways smoothing passes (x and z only). Each point keeps the height it had BEFORE it moved. Where the ground is steep across the stream, the moved point sits on different terrain, so the bed can be shallower than the 1.5 m floor the `stream-carve` gate requires.

## Description
Gate `stream-carve` (seed 6) on the BUG-258 branch: 1 of 368 road-free probes read a bed 1.08 m below raw terrain, against the gate's floor of 1.5 m (`streamDepth` is 2.5 m, the gate allows 1 m of slack). The rounded ridges changed the slopes beside the streams, so a point that moved sideways by smoothing landed on higher ground; its y was not updated.

Where: `src/water.js`, the "FEAT-24: light XZ smoothing" block after `traceFlow` (two 3-point passes, endpoints pinned). The comment there says arc `s` is left as built; y is left as built too, and the running-min pass after it only makes y monotone, it does not re-read the ground. Two ways out: re-sample y from the field at the moved (x, z) before the monotone pass, or limit the pass to points where the sideways move is under a few centimetres. The first costs one height read per point at stream build.

On main this probe passes only by luck of the terrain; any slope change near a stream can expose it.

## Tracker
- [x] A probe on main that finds beds under the floor (move-distance vs depth deficit): 240 of 39 117 points (0.61 %) on 20 random seeds
- [x] Fix in `src/water.js`
- [x] `stream-carve` new BED-FLOOR check (4 random seeds, every point): 833 under before, 0 after
- [ ] `stream-carve` green on the BUG-258 branch (368 probes, none under 1.5 m): after that branch merges main

## Links
BUG-258 (ticket Log 2026-11-26) · gate `test/stream-carve.mjs` (CHANNEL-CUT)

## Files
`src/water.js` (stream build: XZ smoothing, then the monotone running-min) · `test/stream-carve.mjs`

## Log
- 2026-11-26: minted from lane a's findings on land/bug-258b-ridge-round (1 of 368 probes, 1.08 m). Not reproduced on main.
