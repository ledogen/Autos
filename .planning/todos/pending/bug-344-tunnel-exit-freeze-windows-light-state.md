---
id: BUG-344
type: bug
status: open
severity: major
opened: 2026-12-24
source: owner, 2026-12-24 — "right as I exit the tunnel on the way back to pass the burger shop", then "a pretty consistent big hang every couple minutes" (story mode, Windows PC; free roam smooth)
relates: BUG-98, BUG-175, BUG-186, FEAT-75, FEAT-227, FEAT-400, src/vehicle-model.js, src/main.js
---
lane: HX

# BUG-344: Windows: a 2 to 4 s freeze leaving a tunnel by day with the headlights on

## Next steps
Orchestrator: land round 2 and bundle it for the PC. The PC runs its pad test (70 failed on the first fix) and `node test/autoplay.mjs --lows`.

## Summary
Leaving a tunnel by day with the headlights on put the scene into a light state no load had compiled, so every material in view got
a new shader program in one frame. Fixed: the lamps and the point lights now come and go together, so there are two light states, and a load
compiles both behind its screen (DEC-895).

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

### Two states instead of 18 (lane LX, the shipped design)
Everything below on 15 and 18 states is how it was before this. `src/light-set.js`: none of the eight lights in the scene, or all of them as soon as one is lit; the shader
steps over a dark one. Numbers in DEC-895. The stand-ins stay: they are for materials that first appear in play, not for light states.
Without them the load built 149 and play built the last one: the road signs' painted face (`SignFace`, its own patched shader) in the lit state. Fixing that one would still leave the first stream, bore, driveway and cargo.

Two switches still change every program, and were left alone. Quality to or from Low (the sun's two shadow maps): 116 programs the first time, 64 of them in the first second, 15 waited for; 0 going back and
0 from then on. The debug panel's headlight shadows: 59 or more, and the ground's shader then needs more than the 16 textures the Mac allows. The patch adds no texture, so the old design should fail the same way (not run).

### The PC's first full run, by family (build f26a6535, before the fix; frames over 100 ms, 52)
| Family | Frames | Time lost | Worst |
|---|---|---|---|
| Tunnel exit: 27 or 28 programs in one frame | 2 | 7.3 s | 3832 ms |
| Making camp: 50 programs a frame for five frames, and the frames between them | 13 | 2.6 s | 402 ms |
| One or two late programs in a frame at speed | 17 | 3.2 s | 307 ms |
| The intro's first two frames (the map's preload, 1514 ms of it) | 2 | 2.1 s | 1927 ms |
| A timer callback outside the frame loop, always with no job running; probably the test driver's own campsite search | 14 | 1.8 s | 210 ms |
| Nothing recorded in the frame | 4 | 0.6 s | 196 ms |

**Making camp.** The camp fire's light hangs in a hidden group, so the states with two point lights had never really been compiled: the light was
switched on inside a group that was off. The first camp showed the group, the next new material started the sweep, and the sweep built 5 lamp
states × 50 materials, one state a frame. The sweep now uses stand-in lights that are always in the scene.

**Late single programs.** The frames that look like streaming (a shadow bake, a terrain tile and a road tile in one frame) are this family: each built
one program, 130 to 250 ms of `frame.render`, and the streaming in them took 4 to 7 ms. The materials that arrive during a drive (signs with a painted face,
mailboxes, the stream bed, the cockpit's cluster) each asked for a program the first time they were drawn. The load's sweep now draws a stand-in for each, and
asks for each caster's own shadow program in every light state (three.js shares one depth material, so which program existed hung on the draw order).

### Before and after (Mac, headless, fd9fd377c; programs built / waited for / most waited for in one frame)
The Mac cannot show the Direct3D time, so the proof is the count.
| Check | Before | After |
|---|---|---|
| The real drive, 6 min of tutorial + 2 min of free roam | 268 / 85 / 28 | 1 / 0 / 0 (the one is issued at the hand-over, not waited for) |
| Tunnel in, through, out × day, night × 3 headlight modes × coasting, braking, reversing; a fire by the station | 301 / 56 / 24 | 0 / 0 / 0 |
| Camp: fire and all the gear, day and night | 302 / 38 / 25 (55 issued in one frame) | 0 / 0 / 0 |
| 41 places by day and by night: every POI type and the 17 places the PC built late programs | not run | 0 / 0 / 0 |
| The hood and cockpit views, first look | 10 waited for, 1 a frame | 0 / 0 / 0 |

The camp row set the fire and the gear directly, not through the camp card. The "before" drive is the 6 minutes only.

### The lost button press (round 2)
The first fix made the PC's pad test fail: a press on the menu half a second after it came up was never seen. The boot's own prewarm was the
cause, not the load's sweep. It runs while the menu is already up, and the first fix gave it real work for the states it used to skip: 18 states
of ~50 programs, each state issued in one frame and then drawn. "Issued" is not free: the next frame waits behind the translation.

There is one sweep now (`_lampSweepStep`), and it is paced by what the driver still has to do:
- At most 16 programs are out at the driver at once behind a loading screen, 1 on the menu and in play. A frame looks materials up for at most 16 ms or 2 ms.
- The boot prewarm is gone. The menu is up at once; the sweep has a head start under it and is finished behind the load.
- Nothing is drawn while a program is unready, so three's reads of the program log and link status never wait. Two things broke that before: the shadow
  pass's own programs were first asked for in the draw (their key has no fog in it), and an unlit material was left on the program just issued.
- The menu's world shows once its own lamp states are ready; the menu's truck stage stands until then.

**A machine that needs longer than 15 s.** The 15 s were wall time, and at a sixth of the speed they ran out: the states not reached by then were left to
play, where each could still freeze it. Now the 15 s only count while nothing moves (no chunk, no model, no program ready), with 120 s in all. If a load does
give up, the stand-ins stay in the scene and the sweep goes on in play, one program at a time; a light state it has not reached can still freeze play once.

The Mac's CPU throttle does not slow the GPU process, and the unfixed base passes the pad test at 6x on it: the PC's own pad test is the proof.

| Mac, headless | Before (b57a8d8df) | After |
|---|---|---|
| Menu, first 3 s, 6x throttle: programs in one frame, gaps over 120 ms | 53, 10 | 4, 3 |
| Menu, first 3 s, unthrottled: programs in one frame, waited for | 57, 26 | 4, 5 |
| Load, unthrottled, two runs each: programs, waited for, start to live | 476 to 478, 92, 30.4 to 30.5 s | 289, 2, 30.5 to 30.9 s |

### What the PC's runs 3 and 4 still built in play
| What | Why the load missed it | Now |
|---|---|---|
| `Strap` on the tomato pallet, 126 ms | a job's cargo loads when the job is taken, and no loaded model had that kind of material (two-sided, vertex colors) | one stand-in per kind of material the .glbs hold (`MODEL_KINDS`, 10 kinds; gate `light-states` reads the .glbs) |
| `bed-parcels`, 124 to 158 ms, at every small job again | each job made its own material and threw it away, its programs with it | one material, kept; the bed mat and the liner wear its program |
| a `ShaderMaterial` in the second frame, 130 ms | the exposure meter's own scene | asked for at boot |
| a `MeshPhongMaterial` in the scene, up to 233 ms | a terrain chunk wears one of three materials by its distance from the truck, so which are on the ground hangs on where the truck stands; the bore floor and the driveways have a fourth | all of them have a stand-in |

All 188 models and every parcel, by day and by night, spawned in a live game: 161 programs built and 18 waited for without this, 0 and 0 with it. The drive
(6 min of tutorial, 2 of free roam): 0 and 0. Free roam in a world whose nearest tunnel is 699 m from the spawn (seed 511), set down at that tunnel: 4 and 1 (the `MeshPhongMaterial`) before, 0 and 0 now.

### The slow frames with 2 ms of main thread
Not the game, and not the GPU: a timer task of 70 to 213 ms holds the main thread between two frames. It is the test driver's search for a flat campsite, 20 samples
a turn (autoplay.mjs `chSleepIn`). Every cluster in runs 3, 4 and 5 ends in the driver's own teleport, 0 to 7 s after its last slow frame. No job was running in any of them.
`--lows` books that time to the harness now, so those frames no longer count as the player's. Two spots more are the taillights: they cast no shadow, so
they redraw no shadow map. Checked on the Mac at 6x: 41 of 41 long frames of such a search marked, 0 of 41 unbooked.

Left over, one place in five runs (run 5, minute 26): parked with the map and the offers open, four frames of 122 to 189 ms of real work, `frame.postStream` 61 to 67 ms and
`frame.physics` 53 to 60 ms (one: `frame.ribbon.sync` 55 ms), 10 s after a teleport, no program built. Not looked into; a performance ticket if it comes back.

### Why the counts were not fixed instead (superseded: a dark light is skipped now, so it no longer costs its shading)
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
- [x] Before / after counts in the game (headless, Mac)
- [ ] The PC's `--lows` shows no frame over 1 s at a tunnel exit

## Decisions
- 2026-12-24, agent: DEC-895 (draft), rewritten for the two-state design.

## Files
`src/light-set.js` · `src/vehicle-model.js` · `src/main.js` · `src/story.js` · `test/light-states.mjs` · `test/lib/lows.mjs`

## Log
- 2026-12-24: fixed in 89c86ffd6; the stand-ins and the depth programs in 7bc403b63, f0e99af8a and fd9fd377c.
- 2026-12-24: round 2, the paced sweep, the cargo's and the terrain's stand-ins, and the campsite search booked to the harness.
- 2026-12-24: round 3 (lane LX), two light states. Mac, headless: 150 programs at the load, 0 built in play over 55 steps (lamps, brake, reverse, fire, station, tunnel exit, day and night); the
  fallback setting 286 and 0. Same frozen frame against the old shader and light counts, six views: at most 1/255 by day; at night at most 14/255, over 4/255 on 8 of 9.8 M channel values a view.
