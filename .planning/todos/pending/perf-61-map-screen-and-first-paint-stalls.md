---
id: PERF-61
type: perf
status: open
severity: minor
opened: 2026-12-24
source: orchestrator, 2026-12-24, from the owner's Windows runs 4, 5 and 6 (`--lows`), after BUG-344
relates: PERF-32, PERF-46, PERF-52, BUG-344, DEC-822, index.html, src/map2d.js
---
lane: MP

# PERF-61: Slow frames on Windows: the map screen, and a stall at 95 km/h

## Next steps
Orchestrator: one more Windows `--lows` run. The minute-19 frame should be gone. If the map-screen storm comes back, take a Chrome
trace of it, since the frame recorder cannot name it.

## Summary
Three kinds of slow frame were left on the owner's Windows machine. The 167-186 ms frame at 95 km/h is the browser compiling GPU
programs for two paints on the rank bar; those paints are now flat fills. The parked map-screen storm of run 5 was not reproduced.
The 1.5 s frame is the map's preload, on the loading screen's last frame.

## Description
### B: the frame at 95 km/h, minute 19 (runs 4, 5, 6: 185, 186, 167 ms)
- Same clock in every run (10.37-10.38) while the place moves 23 m, so it follows the job's clock and not the road.
- The game's own work in it is 3-9 ms, with no WebGL program linked. The GPU process held the frame.
- The job is the 3,541 m takeout delivery (par 244.7 s). Its rank bar's half-deed pip and gate mark slide into view at 182 s of the
  job (`pipLayout`), which is that clock.
- On the Mac, a GPU trace with the job's clock stepped every 4 s shows two new GPU programs in the step at 184 s: a blur
  (`box-shadow: 0 0 1px` on the gate mark) and a gradient on a round shape (the half-filled pip).
- They cost 2.2 + 6.8 ms on the Mac (Metal). The Windows cost is inferred: Direct3D compiles are far slower, and a game
  shader waited 156-158 ms in the same runs.
- Fix: a flat outline on the mark, and a flat half disc for the pip.

| Mac, new blur / gradient programs while the bar runs 100-260 s | before | after |
|---|---|---|
| at 184 s | 2 (9.0 ms) | 0 |
| at 248 s | 2 (2.9 ms) | 0 |

Tried and dropped: drawing a copy of the bar behind the loading screen. The program also depends on what shares the bar's layer, so
the copy missed the gradient one.

### A: the map screen, run 5 minute 26 (122-189 ms, parked at the paper-route giver)
- About 1.3 s of blocks of ~55 ms each. They land in physics, the map, the road ribbon, a timer and a GPU wait alike.
- Not physics catch-up: the loop stops after 16.7 ms of wall time (PERF-32), so 53-60 ms there is one stall inside one step.
- Run 5 only: runs 4 and 6 have no such cluster.
- Mac, same giver, map and offers open: worst frame 50 ms at full speed. At 4x CPU throttle the opening frame was 161 ms (94 ms of
  game work) and the rest 50-68 ms, with no 55 ms block.
- Ruled out as the cause on the Mac: offer planning (0-2 ms a giver), garbage collection (10 ms at most), the network copy on the
  first open (15 ms).
- Cause unknown. The pattern fits the whole main thread being held from outside the game's code; that is a reading, not a finding.

### The first map open (all three runs: 114-123 ms, once)
The game's work is 21 ms of it and the rest is a GPU wait. On the Mac the first open compiles two programs (the fog's radial gradient,
a stroke). Likely the same mechanism as B; not proven, not changed.

### D: opening an offer in free play (runs 4 and 8: 122 and 137 ms, a 91 to 96 ms timer)
- The timer is the game's: `Map2D._startStream` (`src/map2d.js`, `setTimeout(() => this._pump(), 0)`). A player feels it.
- An offer whose route runs past the region asks the map for a wider ring. In story the map only copies the play network, and that copy is the
  whole region already, so it copied the same network again. The second copy compares old with new, which builds every junction's ring
  twice: 52 of 57 ms on the Mac.
- Fix: play's network is copied once per revision of it. Mac, same offer: a 60.9 ms timer before, none over 3 ms after. Not yet run on the PC.
- It happened when an offer's route asked for a wider ring than any before it, so once or twice a run, not on every open.
- The tutorial's open (run 8, 121 ms) has no timer in it: the main thread is idle for about 95 ms. That is the GPU wait below.
- The 22 to 27 ms of game work: `frame.postStream` 14 ms is the map's sheet being redrawn (ground, forest cover, contours, water), cut to
  10 ms a frame by design (`BG_SLICE_MS`, PERF-46). Render is 3 to 5 ms and physics 1 to 4. Not changed: a smaller slice makes the
  sheet arrive later.
- Booking: `--lows` gave these frames to the harness because it had seated the truck under 10 s before. A frame with the map up is now
  the player's.

### C: run 6's 1553 ms and 167 ms frames
- 1553 ms: `map2d.preload()` in `_exitStageLoad` (PERF-52), run in the loading screen's last frame by design. It is in every run
  (1546, 1519, 1553 ms); timed directly on the Mac it was 1.5-3.4 s. The player sees the loading screen hold still.
- 167 ms: the same frame as B.

## Tracker
- [x] B: cause named, the two paints replaced, `rank-timer` gate holds them flat
- [ ] B: gone on the Windows machine
- [ ] A: cause found
- [x] C: both frames named
- [x] D: the timer named and removed, gate `map-bg-slice`
- [ ] D: gone on the Windows machine

## Files
`index.html` (`#rank-timer .rt-gate`, `#rt-half`) · `test/rank-timer.mjs` · `src/map2d.js` (`_pump`) · `test/map-bg-slice.mjs` · `test/lib/lows.mjs`

## Log
- 2026-12-24: investigated and B's paints changed (lane MP). Mac only; no Windows run yet.
- 2026-12-24: D found and fixed (lane FR). Mac only.
- 2026-12-24: run 9 (no fix in it): minute 33's open (164 ms, an unnamed 102 ms timer) is D's timer by its shape; minute 5's (134 ms, timer `o`, 108 ms) is the light meter waiting on the GPU process, so the first-open wait above, and D's fix does not touch it.
