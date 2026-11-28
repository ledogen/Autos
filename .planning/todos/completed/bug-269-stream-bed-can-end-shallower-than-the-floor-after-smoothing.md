---
id: BUG-269
type: bug
status: closed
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
- 2026-11-26 (lane a): REPRODUCED on main. 20 random seeds (±1.6 km): 240 of 39 117 points (0.61 %) under 1.5 m, worst −1.07 m (bed above ground). All 240 had moved ≥ 1 m onto ground ≥ 0.5 m LOWER (the opposite of what the Summary says). Fix abc20e80: y = min(ground at the smoothed point, previous y). Afterwards: 0 under, worst 2.500 m. On 3 random seeds stream length and pond count are unchanged; 83–91 % of points moved, median |Δy| 6–8 cm, worst 3.65 m lower / 1.34 m higher.
  fingerprint-world: only `water` differs (6/6 windows); network/profiles/junctions/poi/surface/carve/tiles/props identical. tutorial-seed: output identical to main. 58/58 affected gates green (wip/bug-269/gates.log).

**Resolution (2026-11-26):** landed on main 3b794784. The bed height is read from the ground at each point's final smoothed position (`src/water.js` `_streamForSaddle`), the running minimum on top; the new BED-FLOOR check in `stream-carve` covers every point on 4 random seeds. Smoke 43 steps green.
