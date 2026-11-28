---
id: BUG-272
type: bug
status: closed
severity: minor
opened: 2026-11-28
source: owner, 2026-11-28 — "small slides were great, sometimes triggered slightly too late (when the player was traveling fast)"
relates: FEAT-26, FEAT-326, DEC-524, src/rockslide.js
---
lane: unplaced

# BUG-272: Live rock slides release late (or early) for a fast truck round a bend

## Next steps
The orchestrator smokes and lands `land/bug-272-slide-lateral` (the fix found in FEAT-326 slice 8, carried to main).

## Summary
To time a release the slide director read how far across the road the truck was against a line square to the road AT
THE SLOPE, not at the truck. A fast truck is 25–90 m back when the release is decided; round a bend that misreads its
lane by d²κ/2 (about 10 m at 25 m/s on a 200 m radius), up to ±2 s of arrival time. The director now measures across
the road at the truck's own position. Free roam on main has the same director, so the fix is carried there.

Measured on the prototype, first rock ahead of the truck, p10 / p90: 15 m/s 0.27 / 11.9 s → 0.87 / 1.87 s;
25 m/s 0.73 / 5.1 s → 0.70 / 2.06 s.

## Tracker
- [x] Fix carried to a branch off main (cherry-pick of fbf73fc7, src/rockslide.js only)
- [x] Affected gates green (3/3; the two browser gates at landing)
- [ ] Smoked and landed

## Log
- 2026-11-28 — found by the FEAT-326 slice 8 agent; minted and carried to main by the orchestrator.

## Resolution
2026-11-28 — landed on main (affected gates green, smoke 43 steps green, pad-e2e green). Not pushed.
