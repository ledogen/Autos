---
id: FEAT-438
type: feature
status: closed
severity: minor
opened: 2026-12-24
source: owner, 2026-12-24 — typed while playing (Decisions)
relates: FEAT-212, FEAT-431, BUG-197, src/service.js
---
lane: SY

# FEAT-438: Swapping a part back in the shop's cart cancels the first swap

## Next steps
None: built, closed under ship mode (DEC-810). Lands with `loop/playtest-fixes`.

## Summary
Swap in your spare springs, then swap the originals back, and the cart is empty again: no charge, no hours. Swap twice to a
third part and the cart holds one swap, one fitting charge.

## Description
After a job that touches a socket is queued, `ServiceCenter._net` looks for the last earlier line on the same socket and replays the
cart without it: first with neither line, then with the new one in the old one's place. It keeps the first replay that
leaves the truck and the inventory exactly as the stacked lines do. If neither does, both lines did something and both stay.
The replay is the one a line's × uses, so the room check (DEC-970), Mom's free labour and a free repair recount themselves.

## Tracker
- [x] Swap and swap back: an empty cart
- [x] A to B to C: one line, the original out, one fitting charge
- [x] Springs, shocks, a loose tire, a mounted tire, a corner swap pressed twice
- [x] A part bought and fitted, then taken off: the purchase stays, its fitting goes
- [x] Room at checkout and Mom's free labour recount

## Decisions
- 2026-12-24, owner: "If I'm swapping in springs from my inventory at an auto shop, it's really easy to just press swap, then your original springs go to your inventory, then you can press swap again, and then you just get double charged to do nothing. We should just intelligently remove the first swap if the player clicks to swap it back instead of stacking them." (DEC-996)

## Files
`src/service.js` · `test/service.mjs`

## Log
- 2026-12-24, lane SY: built. The first page run still stacked, though the gate was green: the parked truck wears by a hair between two presses, so two readings are the same within half a percent (`same`). In the real page: springs back, springs A to B to C, a tire back on a corner. Gate: 21 checks in `test/service.mjs`. Not run: the full suite and smoke (DEC-930).
