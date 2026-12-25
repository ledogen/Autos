---
id: FEAT-431
type: feature
status: closed
severity: minor
opened: 2026-12-24
source: owner, 2026-12-24 — typed while playing (Decisions)
relates: FEAT-122, FEAT-212, FEAT-400, src/service.js, src/service-screen.js, src/inventory.js
---
lane: SX

# FEAT-431: A shop checks out only what you have room to carry

## Next steps
None: built, closed under ship mode (DEC-810). Lands with `loop/playtest-fixes`.

## Summary
Swapping a tire with a full inventory left the old one waiting at the inventory's "no room" prompt for good: an extra slot.
At a shop, check out now stays off until everything the cart leaves you holding has a slot, and the cart says what does not.

## Description
While the cart runs a job, whatever it grants goes into the inventory past the limit (`InventorySystem.overfill`), so the old
part is a normal row that its cart line and My items can sell. `ServiceCenter.noRoom` holds the rows past the limit;
`checkout()` refuses while there are any. Discard and leaving put the inventory back as before, and the run cannot be saved
with a cart open.

### Every other way to the prompt
The waiting item is held outside the slots: it cannot be used and weighs nothing, but it keeps (saves included) until taken.
| Where | Can it wait while you drive? |
|---|---|
| Expedition list supplies (`job:supply`) | Yes. The one normal-play case left. The prompt is FEAT-122's design, left alone |
| Tutorial lunches and the evening's spare | Only with 8 slots full in the tutorial, which has about 4 in use |
| Job reward on the result card | No: its button is off until there is room |
| Picking up off the ground | No: refused, it stays on the ground |
| Roadside spare, roadside air filter | No: the old part takes the slot the new one left |
| A save made before this with a part already waiting | Yes, until the player takes or leaves it |

## Tracker
- [x] Check out waits for room, for bought items and for parts coming off
- [x] The cart names what does not fit, and the old part sells from its own line
- [x] Work that hands nothing over still checks out with a full inventory
- [x] The other ways to the prompt listed

## Decisions
- 2026-12-24, owner: "Not sure i love how the no room for blank item menu worked when i bought when i swapped tires for new ones at the auto shop it left a button in my inventory that said no room for old tire do you want to swap it or drop it but like i was able to just leave anyway and that effectively gave me an extra inventory slot i think when you're making a purchase the game should just prevent you from buying so many things such that you can't carry them it should only let you check out if there's enough room for items otherwise it should say no room in inventory or something like that" (DEC-970)

## Files
`src/service.js` · `src/service-screen.js` · `src/inventory.js` · `test/service.mjs` · `test/cdp-smoke.mjs` (runlog step) · `test/autoplay.mjs`

## Log
- 2026-12-24, lane SX: built. 17 quick gates green; smoke steps green: runlog (the full-inventory check), service, store, vendor, opening. Not run: pad-e2e, the full suite (DEC-930).
- 2026-12-25, lane FX (review): "Split into tire and wheel" is no longer refused with a full inventory; the cart takes it and checkout names the half with no slot, as for any other line. Checks in service.
