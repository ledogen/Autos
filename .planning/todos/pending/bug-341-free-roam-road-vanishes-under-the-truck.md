---
id: BUG-341
type: bug
status: open
severity: critical
opened: 2026-12-24
source: owner, 2026-12-24 — "drove here from the default spawn and the road totally switched underneath me and was no longer there i was just driving in the forest. likely a road network edge flip thing"
relates: BUG-76, BUG-63, QUAL-33, PERF-30, src/road-network-client.js, src/road.js
---
lane: RV (done)

# BUG-341: free roam, the road vanishes from under the truck

## Next steps
FIXED on branch `loop/playtest-fixes` (merged there at 6b301cb90, 2026-12-24; in the owner's play copy since 09:20 that day). Nothing to do until the branch lands on main (DEC-834); then move this ticket to completed. If the owner sees a road vanish again on a build after 6b301cb90, that is a NEW capture: reopen with it.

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
- [x] Reproduced headless by replaying the capture's stream centers through the real adopt path
- [x] Root cause named, with the adopt step that drops the edge
- [x] Fixed at the root; a gate walks a moving window and checks the live network against a cold build
- [x] `node test/replay.mjs` on the place capture passes

## Links
BUG-76 was the last fault of this family (a positional adopt re-shaping road under carved chunks).
- 2026-12-24: FIXED on `loop/playtest-fixes` (lane RV, merged at 6b301cb90). Cause: a moving window registered a road only if one of its two end sites lay in the streamed box, but routes stray up to 562 m from their chord; this road's sites were at z -101 and -275 while it ran at z ~349, so the move to (639, 322) dropped it. A cold build at the same radius loses it too; `test/replay.mjs` missed it because it builds at R 640. Fix (`src/road.js`): a window up to R 1024 keeps every road that enters it and the trunk its Ts end on. Gate `road-window-keep` (130 dropped points on the owner's seed before, 0 after on 5 seeds). The owner's captured drive: road kept at all 22 adopts. Headless browser drive: 163/163 samples on road. Adopt pause median 8.3 -> 10.5 ms, worst 33.5 -> 33.6 ms. Free-roam road lists change in 3 of 4 R 320 test windows (accepted: the generator corrected); story windows identical. Affected gates 116/117 before the merge (the red one was the old `hint-reuse`, rewritten: BUG-343). Leads: `padReachNodes` is 7.4-9.0 ms of each adopt (PERF-60); QUAL-33 may be closable (`road-flip-distance` shows no flips out to 300 m). Closes when the branch lands on main.
