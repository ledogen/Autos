---
id: FEAT-384
type: feature
status: open
severity: minor
opened: 2026-12-10
source: owner inbox 20261210082607-0av3
relates: FEAT-212, DEC-165, DEC-166, DEC-244, DEC-245, DEC-246, src/service-screen.js, src/menu-nav.js
---
lane: unplaced

# FEAT-384: Shops — the row stays open after Add to cart, and the cart moves beside the list

## Next steps
Build both changes on a lane branch; shots for the owner before landing.

## Summary
Owner, 2026-12-10: buying several of one thing takes "click Apple, click Add to Cart, click Apple, click Add to Cart". And
the cart and Checkout sit at the bottom of a long list, "covered up by other stuff", so you scroll all the way down to find them.

## Description
1. **Quick add.** After Add to cart, the item's row stays expanded with the highlight on Add to cart, so repeated presses
   (click, Enter or A) add one each.
2. **Side cart.** The cart and its Checkout move to a column beside the shop list (left or right, whichever fits the
   screen), always in view. On pad and keyboard, Left / Right moves between the list and the cart.
Applies to every storefront that uses the cart (DEC-244), not only the auto shop.

## Tracker
- [ ] Add to cart keeps the row open and the highlight on Add (mouse, keyboard, pad)
- [ ] Cart + Checkout in a side column, visible without scrolling
- [ ] Left / Right moves between list and cart on pad and keyboard; DEC-246's linear up/down still holds
- [ ] Over-budget cart still blocks checkout, never adding (DEC-165)
- [ ] Shots at 100 % and the big UI size; smoke + pad-e2e green

## Decisions
DEC-165, DEC-166, DEC-244, DEC-245, DEC-246 govern this screen; none conflicts.

## Open questions

## Links
Inbox 20261210082607-0av3.

## Files
src/service-screen.js, src/menu-nav.js, index.html (styles)

## Log
- 2026-12-10: minted from the owner's inbox.
