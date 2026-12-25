---
id: PERF-64
type: perf
status: open
severity: major
opened: 2026-12-25
source: orchestrator, 2026-12-25, from the owner's Windows run (`--lows --windowed`, build 4b48a948)
relates: PERF-62, PERF-63, BUG-344, test/lib/lows.mjs, test/autoplay.mjs
---
lane: PF

# PERF-64: A 4 s stall in story play, while the display changed its refresh rate

## Next steps
Orchestrator: have the PC do the display test in Description (two minutes, one person at the desk). If it makes the same stall, close this and PERF-62
together as not the game's. No game change until then.

## Summary
Minute 54 of a 76-minute run had eight frames of 135 to 802 ms in 4 s. The game's own thread was idle in them. The display's refresh went from 143 Hz
to 165 Hz inside the stall and stayed there. It is the same event as PERF-62's run 9, now seen in story play.

## Description
### Minute 54
11:21:15 to :20 Pacific, 25 December (19:21 UTC). No job, no card, no menu. The bot had seated the truck 9 s before and was pulling away on a road at
(-394, -1830), 33 to 43 km/h, clock 11:50 in the morning of a later day. Every frame from second 11:21:10 to the first long one was 7.0 to 8.0 ms.

| ms after the first long frame began | frame | game work | main thread blocked | sent to the GPU |
|---|---|---|---|---|
| 0 | 554 ms | 4.2 ms | 0 | 9 KB |
| 576 | 545 | 8.0 | 0 | 0 |
| 1121 | 802 | 15.9 | 0 | 71 KB |
| 1923 | 232 | 25.4 | 0 | 0 |
| 2205 | 150 | 5.4 | 133 ms timer, all of it one wait on the GPU process | 0 |
| 2355 | 135 | 12.7 | 0 | 76 KB |
| 2490 | 560 | 26.7 | 25 ms timer, the same wait | 361 KB |
| 3202 | 643 | 10.5 | 631 ms timer, the same wait | 0 |
| to about 5000 | multiples of 6.06 ms: 12, 18, 30, 42, 55 | small | | |

The ninth frame of the cluster, 437 ms, is 10 s later and separate: the bot had just moved the truck to the shop, and 396 ms of it is the same wait on the GPU.

- **The display.** The shortest common frame period is one refresh. It is 7.0 ms for the 54 minutes before, and 6.0 to 6.1 ms from inside the stall to the
  end of the run, 22 minutes later. The game never sets a display rate.
- **The whole PC's CPU** goes from 11 % to 30 % in that minute, then holds at 22 to 24 %, in free roam too. Frames per minute rose by a fifth, not double.
- **PERF-62's run 9 has the same four marks**: 7.0 to 6.0 ms inside the stall, 12 to 24 % CPU, frames of 266 to 1,189 ms over 4 s, the same timer waiting on the
  GPU. Its place, clock, job and build are different, so no place or event in the game links the two.

### Where the unmeasured time went, ranked
1. **Outside the page: Chrome's GPU process or Windows, held by a display change.** The only two lasting rate steps in ten long story runs each sit inside a stall. INFERRED: what
   changed the display is not in the data. PERF-63 records three outputs on this PC (165 Hz, 60 Hz portrait, a TV mirroring the main one); one waking or
   dropping out would do it.
2. **The light meter's read-back (`src/exposure.js`, three.js `probe` timer)**: held by the stall, not its cause. It waits on the GPU process and shows in
   three frames; the first four long frames have no such wait.
3. **Copying a Worker's result, timers, IndexedDB, promise work, garbage collection: ruled out for the six blocked-0 frames.** All run on the main thread, and
   the browser's long-frame record would count them as blocking time. The heap falls by at most 18 MB between frames.
4. **The game's streaming: ruled out.** One slice of a carve table (3.1 ms), one shadow bake, six prop swaps, one water strip, all after the stall had begun.
5. **Shaders: ruled out.** None built, none drawn for the first time.

### Minutes 26 and 48: the bot
All 14 frames are one unnamed timer of 88 to 133 ms with the height sampler running inside it, at 17:52 and 17:16 on the game clock with no job. That is the bot's search for
a flat campsite (`chSleepIn`, `test/autoplay.mjs`). The recorder already leaves them out of the player's figures. Minute 54 has no such timer.

### What it does to the figures (one run)
Story play for a player: 1 % low 55.6, 0.1 % low 26.2, worst 802 ms. Without those 5.8 s: 58.2, 32.8 and 61 ms, and no frame over 100 ms.

### Older packages
| run (UTC start) | build | the stall | the display |
|---|---|---|---|
| 24 Dec 11:27, 12:43, 14:14, 15:30, 16:46, 19:33 (partial) and 25 Dec 00:41 | four builds | none | 7.0 ms throughout |
| 25 Dec 03:15 (PERF-62 run 8) | c15f212c | 106 to 594 ms, free roam | 7.0, then 8.0 for 2 s, then 7.0 |
| 25 Dec 05:34 (PERF-62 run 9) | 2965ce9a | 266 to 1,189 ms, tutorial | 7.0 to 6.0 for good |
| 25 Dec 18:26 (this one) | 4b48a948 | 135 to 802 ms, story play | 7.0 to 6.0 for good |

Seven of the nine older runs in the table also have one lone frame of 165 to 171 ms (185 in one) with the main thread idle, while driving in minutes 19 to 31. This run has
none. Not explained, not looked into.

The short runs of 25 Dec 06:50 to 17:27 flip between 12.1 and 6.1 ms with no such cluster. That is Chrome drawing every second refresh (PERF-63), not the
display changing.

### The measurement that settles it
On the PC: `node test/autoplay.mjs --lows --windowed --roam-only --roam=5 --trace`. After two minutes switch the main display off and on once; a minute later the TV. If a
switch gives a run of 100 to 800 ms frames with blocking 0 and a step in the refresh, the cause is the display. The trace then names the holder
(`CrGpuMain`, the GPU process's main thread). If neither does, the next step is a one-a-second log of each display's rate beside the run.

### Reproduction on the Mac: no
The same stretch (story seed, same road and height, 42 km/h past the spot), four passes of 45 s at 2560 x 1440, headless, production build, no frame cap: worst frame 50 ms, none
over 100, worst 17 ms outside the 10 s after each seat. It was free roam, not the story save, on a fixed 60 Hz display, so it clears the place and not the display.

## Tracker
- [x] Minute 54 lined up frame by frame; the main thread cleared
- [x] Older packages compared
- [ ] The display test on the PC
- [ ] The holder named, and fixed if it is ours

## Open questions
- For the PC: did somebody sit down, move the mouse, or switch a screen or the TV on at 11:21:15 Pacific on 25 December? The same for 21:37:50 on the 24th.

## Files
`test/autoplay.mjs` · `test/lib/lows.mjs` · `src/exposure.js`

## Log
- 2026-12-25: all packages read; ticket written; no code changed. Lane PF.
