---
id: PERF-60
type: perf
status: open
severity: major
opened: 2026-12-24
source: owner, 2026-12-24 — "we should run the game on Windows at full resolution on normal. And just look for the 1% lows and try to fix them."
relates: FEAT-400, PERF-40, PERF-56, BUG-341, DEC-098, test/autoplay.mjs, src/perf.js
---
lane: HX

# PERF-60: Windows at full resolution on Normal: find the 1 % lows and fix them

## Next steps
Lane HX: a `test/autoplay.mjs` mode that plays the first hour in a real window at the monitor's resolution and records
every frame period. The PC runs it overnight; each package names the worst cause; one fix per round.

## Summary
The owner, playing story mode on the Windows PC (RTX 4070 SUPER, 2560 x 1440 at 59 Hz, quality Normal, a production
build), gets "a pretty consistent big hang every couple minutes. It'll freeze for about 2 or 3 seconds. The first time
it happens is after I come back from the gas station in the tutorial. Right as I exit the tunnel on the way back to
pass the burger shop." The bot's filmed hours never showed it: they run headless at 1440 x 900 with no display sync,
and two of their worst frames read exactly 250 ms, which may be a cap in the recorder.

## Description
- Not the GPU (36 % use), not saving (0.04 ms a write), not memory (flat near 250 MB in the bot's hour), not the map
  (its whole-sheet build runs behind the loading screen).
- The general lag before this was the dev server across a relayed network link; a production build cured it.
- Suspects, none measured: shader programs compiling for a new light state at the tunnel mouth (slower on Direct3D
  than on Metal); the town's models first entering the scene; the day clock stepping lights or shadows into a new
  state every couple of minutes.
- Measure by DEC-098: per-second spikes and the slowest frames, never a phase average. 1 % low = the mean frame rate
  of the slowest 1 % of frames.

## Tracker
- [ ] The harness plays an hour in a real window at full resolution on Normal and records every frame, uncapped
- [ ] A PC package lists every frame over 100 ms with its cause split (our code against the frame period)
- [ ] The tunnel-exit freeze reproduced and named
- [ ] The every-couple-of-minutes freeze named
- [ ] 1 % low on the PC, before and after each fix, in the Log
- [ ] The owner plays an hour without a freeze

## Log
- 2026-12-24: opened from the owner's play session; lane HX started on the Mac.
