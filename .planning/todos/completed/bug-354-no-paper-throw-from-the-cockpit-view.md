---
id: BUG-354
type: bug
status: completed
severity: major
opened: 2026-12-24
source: owner, 2026-12-24 — "I don't think you can throw papers from cockpit view"
relates: FEAT-61, FEAT-133, FEAT-425, FEAT-75, DEC-616, DEC-621, DEC-828, src/main.js, src/camera.js
---
lane: TP

# BUG-354: Papers cannot be thrown from the cockpit view

## Next steps
None. The owner sees it in his next play copy.

## Summary
On the paper round, the throw did nothing in the cockpit view (and the hood view): no aim ring, no paper, on the pad and on the
keyboard alike. A throw now works from every driving view. From the cockpit the paper leaves by the side window you aim through.

## Description
### Cause
Two checks in `src/main.js` allowed a throw in the chase view only: `pad.canThrow` (the pad's ring and its RB tap) and the F key's
handler. They date from when the hood view had no use for a throw. The cockpit view came later and fell under the same check.
With the throw refused, the pad's RB tap kept its driving job and worked the handbrake instead.

### What a throw does now
- Both checks refuse only the free-fly developer camera. No new button: the same stick, RB tap (A in "do not be late") and F.
- The aim ring is the same one, in the same place on the screen.
- From the cockpit the paper starts 1.3 m from the truck's centerline, on the aimed side, at the driver's eye height, where his
  sight line through the ring crosses the side window (kept within the window's front and back ends). 1.3 m is the truck's
  half width (0.85) plus half a paper's length (0.42), so the paper starts clear of the truck, and the aim always carries it away.
- The hood view launches from above the cab, as the chase view does.
- The view never changes. While F is held, and until the paper comes to rest, the cockpit look holds where it was aimed, as the
  chase does; then it eases back to the road (parked, it stays: FEAT-420).

### Also changed by the same check
The boss's charges and the debug barrel throw from the cockpit and hood views too, from the same launch point.

## Tracker
- [x] Reproduced in the real page: the input was ignored
- [x] A pad throw works from the cockpit, left and right
- [x] A keyboard throw works from the cockpit
- [x] The paper does not touch the truck on the way out
- [x] The view stays the cockpit

## Decisions
No ruling changed. Read: DEC-616, DEC-621, DEC-828, DEC-496, DEC-499, DEC-861, DEC-414, DEC-416, DEC-398. None limits a throw to
the chase view, and none gives the throw a camera of its own.

## Files
`src/main.js` · `src/camera.js` · `test/cdp-smoke.mjs` (step `papers`)

## Log
- 2026-12-25: before, headless, paper round, truck at a house: chase, stock 8 → 7, bullseye. Cockpit and hood, pad and F: ring
  hidden, stock unchanged, no paper body. The smoke's `papers` step now throws one from the cockpit as well.
