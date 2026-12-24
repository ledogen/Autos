---
id: BUG-341
type: bug
status: open
severity: critical
opened: 2026-12-24
source: owner, 2026-12-24 — "drove here from the default spawn and the road totally switched underneath me and was no longer there i was just driving in the forest. likely a road network edge flip thing"
relates: BUG-76, BUG-63, QUAL-33, PERF-30, src/road-network-client.js, src/road.js
---
lane: unplaced

# BUG-341: free roam, the road vanishes from under the truck

## Next steps
A lane reproduces the loss headless from the capture's stream history, then fixes the adopt path at its root.

## Summary
In free roam on seed 2251607914 the owner followed a road east from the spawn junction and it was gone at the mark:
no mesh, no carve, the truck on raw ground about 1 m below the road's grade. A cold rebuild of the same window has
the road there. So the live, streamed network lost an edge that a from-scratch network keeps.

## Description
- Build: `loop/playtest-fixes` 0bf3a7515, served from the play checkout to a browser on the Windows PC. Nothing on
  that branch touches the network's adopt path, so main is expected to have it too (not checked).
- Captures: `.planning/bug-captures/bug-341-seed2251607914-road-gone-place.json` (kind place) and
  `…-road-gone-event.json` (kind event). Seed 2251607914, free roam, mark (728.1, 324.7).
- `node test/replay.mjs` on the place capture (run on the PC at e7e1edb4): MISMATCH. The game saw hit 0, runKey "",
  gradeY 0. The headless rebuild sees hit 1, runKey `g:358059,103555,-1:864082,88028,-1`, arcS 475.2, gradeY 176.16.
  Window-invariance over [628,828] x [225,425] passes; the fold metric is fine.
- Live state at the capture: 11 road runs, networkRev 23, lastAdoptDirty 269, road center (699.61, 341.23), radius
  320, the network client idle, the terrain ring settled, 75 road tiles built and 0 pending.
- The truck: y 176.02, wheel ground 174.88 to 175.33, terrain 175.09, against a road grade of 176.16.
- Stream history: a jump from (2410, 236) to spawn (114, 106) at t 499; a first drive south near (355, 91); a reset
  to spawn at t 677.6; a second drive taking the east branch at the junction near (349 to 365, 111 to 114), the start
  node of the missing edge (358, 103), and following it to the mark. The road was lost after x 650 to 700.
- Reading (the PC session's, unproven): a history-dependent fault in the adopt path, not in the surface.

## Tracker
- [ ] Reproduced headless by replaying the capture's stream centers through the real adopt path
- [ ] Root cause named, with the adopt step that drops the edge
- [ ] Fixed at the root; a gate walks a moving window and checks the live network against a cold build
- [ ] `node test/replay.mjs` on the place capture passes

## Links
BUG-76 was the last fault of this family (a positional adopt re-shaping road under carved chunks).
