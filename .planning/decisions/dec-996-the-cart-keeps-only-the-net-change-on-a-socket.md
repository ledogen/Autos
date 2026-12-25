---
id: DEC-996
status: standing
decided: 2026-12-24
area: economy
governs: FEAT-438, FEAT-212, src/service.js, src/service-screen.js, shop cart, swap with inventory, swap with corner, fitting labour
supersedes:
---

# DEC-996: Swapping a part back in the cart cancels the first swap

**Ruling.** The owner, 2026-12-24: "If I'm swapping in springs from my inventory at an auto shop, it's really easy to just press swap, then your original springs go to your inventory, then you can press swap again, and then you just get double charged to do nothing. We should just intelligently remove the first swap if the player clicks to swap it back instead of stacking them."

**Why.** Two fitting charges and two waits for a truck that ends as it began.

**Replaces.** Nothing. The cart of FEAT-212 had every press as its own line.

**Source.** Owner's words above. The rest is the agent's reading:
- A second swap on a socket cancels or replaces the first one whenever the truck and the inventory end up exactly the same without it. Swap back: both lines go. A to B to C: one line, one fitting charge.
- Every kind of socket, a mounted tire on a corner and "swap with corner" pressed twice too.
- A part bought and fitted from the shelf, then swapped off again before checkout, stays in the cart as bought to carry; only its fitting goes. The × takes the purchase out.
- Work done on the part in between (it was repaired while it was on the truck) keeps both lines: the first swap did something.
