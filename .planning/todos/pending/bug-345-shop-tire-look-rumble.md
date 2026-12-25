---
id: BUG-345
type: bug
status: open
severity: major
opened: 2026-12-24
source: owner, 2026-12-24 — "I drove the jalopy to the auto shop and when I went to fit an all-terrain tire there was a persistent rumble"
relates: FEAT-247, FEAT-330, FEAT-137, BUG-206, DEC-420, src/service-screen.js, src/service.js, src/pad-rumble.js
---
lane: SH

# BUG-345: The shop's all-terrain tire shakes the parked truck and the controller

## Next steps
Orchestrator: land. The owner's hands on a real pad are the last check.

## Summary
With the all-terrain tire's row highlighted, the shop fitted it for a look on one corner, then another, then back, 60 times a second.
That tire is taller, so the struts moved without pause and the controller buzzed at full strength. The look now stays on one corner,
and a parked truck no longer sends the strut jolt to the controller.

## Description
### Cause 1: the look jumped between two corners every frame
A highlighted shelf item is fitted on the truck for a look, on the worst corner. "Worst" was read off the truck WITH the look on it:
the corner just fitted read 100 %, so the next worst corner was picked, the first went back to its worn tire, and so on each frame.
Any part with more than one socket could do it (springs and shocks too); only the all-terrain tire has another radius
(0.394 m against 0.368), so only it moved the struts: ±0.24 m/s at 30 Hz on two corners. `condNow` now reads the truck without the look.

### Cause 2: each look was one full-strength pulse
The jolt source is a change of ground slope under a wheel. Fitting a taller tire on a parked truck read as one, so every step along
FL FR RL RR pulsed both motors at 1.00. Parked, the jolt is 0 now; hits, landings and bump stops still get through.

### Measured (headless Chrome, story seed 6, fake pad counting its vibration calls)
| Where | Before | After |
|---|---|---|
| Tire row highlighted, 5 s | 304 refits, 79 effects, strong 1.00 | 0 refits, 0 effects |
| One step along the corners | 2 to 3 effects, strong 1.00 | 0 |
| "Into the inventory" highlighted | 12 effects in 0.6 s, strong 1.00 | 0 |

### Ruled out
No looping sound started with the shop open: the only sound started there was the shop's own ambience, before and after.
In the cart, after checkout and with the shop closed the pad was silent in both builds. The engine was off throughout.

## Tracker
- [x] Reproduced on the real page, with the vibration calls counted
- [x] The look holds one corner (gate `service`)
- [x] A parked truck sends no strut jolt (gate `pad-rumble`)
- [ ] The owner's pad on the PC

## Files
`src/service.js` · `src/service-screen.js` · `src/pad-rumble.js` · `test/service.mjs` · `test/pad-rumble.mjs`

## Log
- 2026-12-24: fixed and measured as above; a real controller was not tried.
