---
id: BUG-343
type: bug
status: open
severity: major
opened: 2026-12-24
source: owner, 2026-12-24 — "right as I exit the tunnel on the way back to pass the burger shop", then "a pretty consistent big hang every couple minutes" (story mode, Windows PC; free roam smooth)
relates: BUG-98, BUG-175, BUG-186, FEAT-75, FEAT-227, FEAT-400, src/vehicle-model.js, src/main.js
---
lane: HX

# BUG-343: Windows: a 2 to 4 s freeze leaving a tunnel by day with the headlights on

## Next steps
Orchestrator: land the branch and bundle it for the PC. The PC runs `node test/autoplay.mjs --lows` and compares the frames over 100 ms.

## Summary
Leaving a tunnel by day with the headlights on put the scene into a light state no load had compiled, so every material in view got
a new shader program in one frame. Fixed: that state is on the list now, and a load compiles the whole list behind its screen.

## Description
### The trigger
three.js keys each lit material's program on the number of lights of each kind in the scene. `LAMP_STATES` (vehicle-model.js) lists the
lamp combinations that are compiled ahead. Since a07e9639e (2026-12-22, FEAT-75) the red pool behind the truck is `× nightFactor`,
so by day the tail spots reach intensity 0 and leave the scene. With the headlights on that leaves two headlights alone, which was not in
the list. In a tunnel `nightFactor` is above 0, the tails are back (a warmed state), and the freeze came at the exit. One trigger, both freezes: the first on the way to the gas station (its light in the
scene: 1 point), the second on the way back (0 points), the one the owner named. The tunnel has no lights of its own.

The PC pre-flight (f26a6535, RTX 4070 SUPER, Direct3D 11) caught it twice, once per station-light count:
| Where | Lights | New programs | Frame |
|---|---|---|---|
| (1721, −44), day:pump | 2 spots, 1 point | 28 | 3790 ms |
| (1577, 149), day:mom | 2 spots, 0 points | 27 | 3509 ms |

`bore 1` in that log means open daylight, not inside the tunnel (`boreShadeAt`: 1 = no shade). `newPrograms []` was a recorder fault: a
long frame's work was booked to the frame before it. `prog 28` is right: programs that did not exist before.

Two smaller holes of the same kind:
- Each headlight left the scene on its own, so one dead or flickering lamp was also a count nobody compiled. The pairs now go together.
- The shadow pass's own programs are keyed on the light counts too, and no sweep ever drew them. The load's does now, off-screen objects
  included.
- Materials that arrive after boot were compiled for the 15 states in the first seconds of PLAY. A light that switched before that was
  done waited for the rest. A load now does it behind the loading screen, up to its existing 15 s limit.

### Why the counts are not fixed instead
One fixed count (lights parked at intensity 0) would need the station light in the scene everywhere. That costs 3.1 to 4.1 % GPU per point light
(FEAT-227, Mac) and DEC-300 rules it out. Keeping only the tails in, dark, by day was built and measured: about 5 % of a world draw
(0.05 of 0.9 ms, Mac, `readPixels` after every 8 draws, one busy machine). So the sixth state is compiled instead: no cost in play, 18 states
to compile at a load, not 15. Not measured on the PC.

### The 1.9 s first frame of the intro
1497 ms of `preStream` is `map2d.preload()` in `_exitStageLoad` (PERF-52: the map's first-open work), timed at 1618 ms on the Mac. It runs on
purpose in the loading screen's last frame: the player sees the loading screen stand still, not the world. `--lows` counts it because the
HUD is up when the frame ends.

## Tracker
- [x] Trigger named
- [x] Every state a drive reaches is warmed; gate `light-states`
- [ ] Before / after counts in the game (headless, Mac)
- [ ] The PC's `--lows` shows no frame over 1 s at a tunnel exit

## Decisions
- 2026-12-24, agent: DEC-895 (draft).

## Files
`src/vehicle-model.js` · `src/main.js` · `src/story.js` · `test/light-states.mjs` · `test/lib/lows.mjs`

## Log
- 2026-12-24: fixed in 89c86ffd6.
