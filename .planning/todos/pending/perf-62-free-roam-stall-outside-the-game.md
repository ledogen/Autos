---
id: PERF-62
type: perf
status: open
severity: major
opened: 2026-12-24
source: orchestrator, 2026-12-24, from the owner's Windows run 8 (`--lows`, build c15f212c)
relates: PERF-61, PERF-50, PERF-33, BUG-344, test/lib/lows.mjs, test/autoplay.mjs
---
lane: FR

# PERF-62: A 3 s stall in free roam at 90 km/h, with the game's own thread idle

## Next steps
Orchestrator: send the PC the capture under "The PC capture", and the two questions under Open questions. No game change until its trace
names the holder.

## Summary
Once in run 8's 15 minutes of free roam, 3 s of driving ran at about 29 fps with six frames of 106 to 594 ms. The main thread (the one the
game runs on) was idle through all of it. Uploads, the road adopt and the garbage collector are ruled out by the data. What is left is the
browser's GPU process, the driver, or another program on the PC; the recorder cannot tell those apart, so there is a new capture switch.

## Description
### The stall, frame by frame (404.7 to 407.5 s into free roam; first long frame 04:22:57 UTC, 25 December)
| s | what the frames did | game work | sent to the GPU | event |
|---|---|---|---|---|
| to 404.7 | steady 7.0 ms | | | none known: only slow frames keep their events |
| 404.78 | 106 ms, then 47 | 2 ms | 0 KB | none |
| 405.07 | 164 ms | 2.5 ms | 9 KB | none |
| 405.10 to 405.31 | seven frames of 34 to 35 ms | under 80 ms, not kept | | |
| 405.61 | 297 ms | 5.5 ms | 46 KB | `road.adopt` 6.4 ms: a worker's network landed |
| 405.64 to 406.06 | thirteen frames of 34 to 35 ms | not kept | | |
| 406.24, 406.38 | 184, 138 ms | 6.5, 10 ms | 9, 96 KB | none; physics catching up |
| 406.42 to 406.9 | one of 35 ms, then 8 ms, some 16 | | | |
| 407.52 | 594 ms | 8.7 ms | 100 KB | a slice of one terrain chunk's carve (3.1 ms), a litter build, a shadow bake |
| to about 409.5 | 8 and 16 ms, then 8, then 7.0 again | | | |

- 35 ms is five refreshes of the 143 Hz display, held to within 1 ms for 21 frames. Frames that are long because of game work scatter
  (28 to 58 ms in the same runs). So the frames were waiting to be shown, not being built.
- The browser's long-frame record of all six says blocking time 0 and no script over 19 ms. The main thread was waiting.

### Causes, ranked
1. **Another program on the PC, or the driver (clocks, a mode change).** The whole machine's CPU sits at 6 to 9 % in every free-roam minute of
   runs 4, 5 and 7. In run 8 it is 12 % in minutes 64, 67, 69 and 74, and the stall is in minute 67. Three of the four are 5 minutes apart.
   Suggestive, not proof: the other three minutes had no stall, and run 8 is another world.
2. **The browser's GPU process** (a Direct3D shader variant or a driver pipeline built at a draw, or a browser paint program as in PERF-61 B).
   No program was linked or drawn for the first time in these frames, and one build does not explain 21 evenly paced frames. Not excluded.
3. **GPU uploads: ruled out as the cause.** The first two long frames sent 0 and 9 KB. On the Mac, free roam sends up to 1,194 KB in a frame
   (median 0, p99 370 KB, 1.5 MB/s) and the frames after the biggest twelve were all 16.6 to 16.8 ms.
4. **The adopt, and copying the worker's result: ruled out.** They run on the main thread. With the Mac's CPU slowed 8 times, an adopt that does
   stall shows as `Worker.onmessage 58 to 105 ms` with blocking time 47 to 133. Run 8's shows neither, and starts 0.8 s after the stall did.
5. **Garbage collection, disposal: ruled out.** The same reason (blocking 0), and the heap falls by 17 MB at most between frames.

### Runs 4 and 5
Their free-roam frames of 233 to 241 ms are a different thing: a MeshPhongMaterial program the main thread waited 229 to 236 ms for (BUG-344,
compiled at load since). Runs 7 and 8 have none.

### Is the terrain queue bounded in bytes?
In count and in time: one chunk a frame, carved in slices to a 3 ms budget. One chunk is a fixed size, so the count bounds the bytes. The road
ribbon is one tile a frame. No budget was added: nothing in the data says the bytes matter.

### Reproduction on the Mac: no
Four minutes of free roam at 2560 x 1440 (seed 956298809, mean 67 km/h): worst frame 33 ms, none over 100. The same drive at 8 times slower CPU
has 26 frames over 100 ms, all of them named game work. Neither looks like run 8.

### The PC capture
`node test/autoplay.mjs --lows --roam-only --roam=10 --trace`

- `--roam-only` skips the story. `--seed=N` pins the world; the seed is printed and now kept in `lows.json` (`roamSeed`).
- `--trace` keeps Chrome's trace of the last seconds in an 80 MB ring (about 20 s at 140 fps) and saves it 3 s after a free-roam frame over 100 ms:
  `lows/stall-1.json.gz` to `stall-3.json.gz`, about 30 MB each. With no stall it saves `clean.json.gz`, to compare with.
- On Windows it also writes `lows/machine.csv`: CPU by process and GPU by process, once a second (`typeperf`, no admin). Not run on Windows yet.
- Categories: the browser's GPU process and its shader compiles, the frames handed to the display, the garbage collector, the main thread
  (`STALL_CATEGORIES`, `test/lib/cdp.mjs`).
- To read it: a long slice on `CrGpuMain` names a compile or a present. An idle `CrGpuMain` means the wait is outside Chrome, and
  `machine.csv` says who was busy.
- `frames.jsonl` now carries the KB sent to the GPU in every frame.

## Tracker
- [x] The stall's timeline, the main thread cleared
- [x] A switch that captures the next one
- [ ] The PC's trace of a stall
- [ ] The holder named, and fixed if it is ours

## Open questions
- For the PC: what ran at 20:22:57 Pacific on 24 December (04:22:57 UTC)? Event Viewer (System, Application), Task Scheduler, Defender, the
  display driver, or somebody at the desk. Anything on a 5-minute timer (20:19, 20:24, 20:29) counts.
- For the PC: run 8's console line `free roam: seed N`. With it, `--seed=N` drives the same world.

## Files
`test/autoplay.mjs` · `test/lib/lows.mjs` · `test/lib/cdp.mjs`

## Log
- 2026-12-24: runs 4, 5, 7 and 8 read; the Mac drives above; the switch built and tried on the Mac, both ways (a clean drive, three stalls). Lane FR.
