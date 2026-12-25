---
id: BUG-356
type: bug
status: open
severity: minor
opened: 2026-12-25
source: owner, 2026-12-25 (note 20261225175054-peuj) — "Have an agent watch the antenna motion. I feel like it randomly picks up a big oscillation even if you're driving kind of at steady state."
relates: BUG-190, FEAT-236, FEAT-439, src/vehicle-model.js, src/main.js, src/stage.js
---
lane: AN

# BUG-356: The antenna picks up a big oscillation at a steady speed

## Next steps
Fixed on the lane branch, waiting to land.

## Summary
At a steady speed the whip antenna started swinging by tens of centimeters for no visible reason.
The antenna timed the truck's motion with a different clock from the one that moved the truck.
Both now use the same clock, and the swing is gone at every frame rate tried.

## Description
The antenna is a spring driven by the acceleration of its mount. It gets that by comparing the mount's position from
frame to frame and dividing by the time between frames.

The position came from the simulation's clock. The time came from the wall clock, read late in the frame, after the
physics and the streaming had run. That work takes a different time each frame, so the two clocks disagree by a little.

At 100 km/h and 60 fps, a 1 ms disagreement is a 6% speed error. Differenced again it reads as about 100 m/s² (10 g).
The spring is lightly damped, so these false kicks add up at its own 1.8 Hz.

Measured headless: the real physics at a steady 100 km/h on a gentle road, the tip's largest swing off its mean lean, 28 s:

| case | before | after |
|---|---|---|
| clocks agree exactly, 30 to 165 fps | 1.3 to 1.5 cm | 1.3 cm |
| up to 1 ms disagreement, 60 fps | 48.7 cm | 1.3 cm |
| up to 2 ms, 60 fps | 86.0 cm | 1.3 cm |
| up to 1 ms, 165 fps | 40.2 cm | 1.3 cm |
| one 100 ms frame every 5 s | 76.9 cm | 1.3 cm |

How big the disagreement really is: recorded in the running game (headless Chrome, 66 s of the Driving AI on the test
seed, 60 fps) it is 0.1 ms at the median, 0.6 ms at the 99th percentile, with one jump of 33 ms. Those recorded clocks,
played over the steady 100 km/h drive, give the old antenna a typical swing of 1.8 cm with bursts to 18.7 cm. That is the
"randomly picks up" of the report. The new one stays within 1.3 cm on the same clocks.

The long frame was the same fault: the antenna cut its own time step at 50 ms while the truck moved the full distance.

What was ruled out: frame rate by itself (first row), and the world re-centre, because this game has no floating origin.
A teleport was already handled by BUG-190. It is now caught by speed (over 100 m/s) instead of a 4 m jump, because a slow
frame at speed covers more than 4 m.

## Tracker
- [x] Root cause shown with numbers
- [x] Fixed at the cause; damping unchanged
- [x] A gate fails on the old code (38 to 100 cm) and passes on the new

## Files
`src/vehicle-model.js` · `src/main.js` · `src/stage.js` · `test/antenna-teleport.mjs`

## Log
- 2026-12-25: fixed in 1e757e2cd. The game booted and drove 66 s on the fix with no console error; the tip's own motion was not
  logged in the browser, nor were the menu truck and a replay take watched. While the sim is held (a card, the pause) the antenna now holds still with the truck.
