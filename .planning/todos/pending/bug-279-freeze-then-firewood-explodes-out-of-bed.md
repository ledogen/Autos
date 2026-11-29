---
id: BUG-279
type: bug
status: open
severity: major
opened: 2026-11-28
source: owner, tracker inbox 2026-11-28
relates: src/physics.js, src/physics-engine.js, cargo bodies, the fixed-timestep accumulator in src/main.js
---
lane: unplaced

# BUG-279: A frame freeze, then the firewood explodes out of the bed

## Next steps
Reproduce headless: stall the frame loop for N ms with firewood loaded and watch the cargo. Suspect: after a long frame the accumulator (the loop that runs several physics steps to catch up) steps the truck and the cargo out of sync, or clamps one and not the other.

## Summary
Owner: "I was playing a game and I had a glitch where it looked like the car momentarily froze but the firewood in the bed kept moving then when the game caught up the firewood was outside of the truck and it exploded all over the place which cost me the mission. This sort of instability is unacceptable."

## Tracker
- [ ] Reproduced headless with a stalled frame
- [ ] Root cause named
- [ ] Cargo stays in the bed through a 0.25 s, 1 s and 3 s stall (gate)

## Log
- 2026-11-28 — minted from the inbox note.
