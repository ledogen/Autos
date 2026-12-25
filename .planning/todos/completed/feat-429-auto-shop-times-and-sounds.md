---
id: FEAT-429
type: feature
status: closed
severity: minor
opened: 2026-12-24
source: owner, 2026-12-24 — two notes typed while playing (Decisions)
relates: BUG-302, FEAT-373, data/parts.js, src/sample-audio.js
---
lane: SV

# FEAT-429: Auto shop jobs take real shop times; its sounds come 10 to 15 s apart

## Next steps
None: built, closed under ship mode (DEC-810). Lands with `loop/playtest-fixes`.

## Summary
Fitting a loose tire at the shop took 50 game minutes; it takes 15. Every other shop job longer than a real shop's shrank
too, none grew, and no price moved. The shop's tool sounds are 10 to 15 s apart (were 2.25 to 7.5).

## Description
The table of every time changed and left is in DEC-950. The air filter by hand keeps its 15 min: it used to read the shop
socket's hours, and now has its own (`roadside` in `data/parts.js`). The tire and wheel sockets' own `hours` were read by
nothing (a corner is hub and bead jobs) and are gone. The mobile tire service times its work off the same hub, bead and
patch numbers, so its stop shortens with them; its wait does not.

## Tracker
- [x] A loose tire onto a corner is 15 min
- [x] Every other shop time checked against a real shop, shrunk only
- [x] Shop sounds 10 to 15 s apart
- [ ] Nobody has listened

## Decisions
- 2026-12-24, owner: "We could reduce some of the auto shop times fitting a tire should be 15 minutes instead of 50. Without growing anything shrink the times to what would be accurate if real jobs are faster than they are represented in game." (DEC-950)
- 2026-12-24, owner: "Reduce the frequency of sounds in the auto shop. It should be like 10 to 15 seconds between sounds" (DEC-951)

## Files
`data/parts.js` · `src/recovery.js` · `src/main.js` · `src/sample-audio.js` · `test/service.mjs` · `test/recovery.mjs` · `test/shop-stock.mjs`

## Log
- 2026-12-24, lane SV: built. Not run: browser, smoke, full suite (DEC-930).
