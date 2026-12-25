---
id: DEC-970
status: standing
decided: 2026-12-24
area: economy
governs: FEAT-431, FEAT-122, FEAT-212, src/service.js, src/service-screen.js, src/inventory.js, shop cart, checkout, inventory, no room, swap prompt
supersedes:
---

# DEC-970: A shop checks out only what the player has room to carry

**Ruling.** The owner, 2026-12-24: "Not sure i love how the no room for blank item menu worked when i bought when i swapped tires for new ones at the auto shop it left a button in my inventory that said no room for old tire do you want to swap it or drop it but like i was able to just leave anyway and that effectively gave me an extra inventory slot i think when you're making a purchase the game should just prevent you from buying so many things such that you can't carry them it should only let you check out if there's enough room for items otherwise it should say no room in inventory or something like that"

**Why.** The part a swap took off waited at the inventory's "no room" prompt for as long as the player liked: a slot the truck does not have.

**Replaces.** At a shop's counter, the swap prompt of FEAT-122 (built 2026-10-16, no record). Everywhere else that prompt stands. DEC-165's "blocks checkout, never adding" now covers room as well as money.

**Source.** Owner's words above. The rest is the agent's reading:
- Bought items and the old parts that come off both count. A roof rack in the cart counts with its slots.
- Adding is never refused; check out is off while anything is over, and the cart names it. `[DEFAULT]` words: "No room in inventory: Old tire. Sell a part or take something out of the cart." A storefront buys nothing, so there the second sentence is "Take something out of the cart."
- The way through is what the cart already had: a sell button on the line whose old part has no slot, My items' sell, and a line's ×.
- Work that hands nothing over (a patch, an oil change, a repair) always checks out.
