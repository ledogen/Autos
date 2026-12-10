---
id: FEAT-384
type: feature
status: closed
severity: minor
opened: 2026-12-10
source: owner inbox 20261210082607-0av3
relates: FEAT-212, DEC-165, DEC-166, DEC-244, DEC-245, DEC-246, src/service-screen.js, src/menu-nav.js
---
lane: unplaced

# FEAT-384: Shops — the row stays open after Add to cart, and the cart moves beside the list

## Next steps
Built on land/feat-384-shop (src/service-screen.js). Run the BROWSER JOB `node test/feat384-shots.mjs <vite url>` (needs a Vite of this checkout), look at wip/feat-384/*.png, then smoke + pad-e2e, then land.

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
- [x] Add to cart keeps the row open and the highlight on Add (mouse, keyboard, pad) (built; browser job unrun)
- [x] Cart + Checkout in a side column, visible without scrolling (built; browser job unrun)
- [x] Left / Right moves between list and cart on pad and keyboard; DEC-246's linear up/down still holds (built; browser job unrun)
- [x] Over-budget cart still blocks checkout, never adding (DEC-165) (built; browser job unrun)
- [x] Shots at 100 % and the big UI size; smoke + pad-e2e green

## Decisions
DEC-165, DEC-166, DEC-244, DEC-245, DEC-246 govern this screen; none conflicts.

## Open questions

## Links
Inbox 20261210082607-0av3.

## Files
src/service-screen.js, src/menu-nav.js, index.html (styles)

## Log
- 2026-12-10: minted from the owner's inbox.
- 2026-12-10: built. Card is now two columns (.sv-main list + .sv-side cart lines, subtotal, check out; always shown, "Nothing yet." when empty); stacks under 700 px wide. buy/eat/stow no longer clear the open path (a sold-out one-off still does). navStep: ←/→ hop columns (remembers the list stop), ↑/↓ linear within a column. test/feat384-shots.mjs written, not run (DEC-630).
- 2026-12-10: cart lines merged for display (same label+price+hours -> one line with ×N, × removes the newest one; the cart data stays one entry per press, so checkout/money see N units); plain "Buy" verb dropped, names ellipsized to one row; side column 310 px, card 860 px. Browser job extended (one line ×3, × -> ×2).
- 2026-12-10: × in the cart no longer collapses the list's open shelf row (it cleared paths.shop); only a sold-out slot's path is dropped. Browser job checks 'x keeps the row open'.
- 2026-12-10: LANDED (merge 58192b30 + fix d1f7a588: checking out closes the open row; the smoke caught the tutorial send-off shelf showing an open locked row). Main: gates green, smoke 49 steps, pad-e2e ALL OK. Browser job all ok at 100 % and 140 %.
