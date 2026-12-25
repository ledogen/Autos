---
id: BUG-355
type: bug
status: closed
severity: minor
opened: 2026-12-24
source: owner, 2026-12-24 — typed while playing on a gamepad (Decisions)
relates: FEAT-212, FEAT-384, BUG-312, src/service-screen.js, src/menu-nav.js
---
lane: SY

# BUG-355: The auto shop's header scrolled away with the list and never came back

## Next steps
None: built, closed under ship mode (DEC-810). Lands with `loop/playtest-fixes`.

## Summary
The shop's name, the wallet, the clock and the tabs were the first rows of the scrolling list. They now sit above it and stay put.

## Description
The pad's highlight scrolls the list (`menu-nav.js` scrollToItem) to the row it is on plus one row, and to the list's very
top only on the scroller's FIRST button. With the tabs inside the scroller, that first button was a tab, and up / down skip the tabs (LB / RB
step them). So the first row never counted as the first, and the header above it stayed cut off. Out of the scroller, the
first row is the first button again and the list goes to its top. No change to `menu-nav.js`.

## Tracker
- [x] Header stays in view on Maintenance, Shop and a storefront's Shop (one layout)
- [x] The list's first row comes back by pad, wheel and keys
- [x] Checked at 2560x1440, 1920x1080 and 1000x700, at 100 % and 140 % UI size

## Decisions
- 2026-12-24, owner: "When you're scrolling the auto shop maintenance list, the header should always stay visible. It's too easy to lose track of your wallet. Additionally, you can't even scroll all the way back up to see the wallet once it's scrolled down anyway." (DEC-165, amended)

## Files
`src/service-screen.js` · `test/cdp-smoke.mjs` (service step)

## Log
- 2026-12-24, lane SY: built. Pad walk to the end and back at the three sizes and both UI sizes: wallet and tabs in view throughout, list back at 0 (it stopped at 24 to 67 px before); wheel and keys at 1000x700. Gates service, menu-nav, parts, shop-stock, privacy-scrub; smoke boot, story, service, store, vendor; pad-e2e: green. Not run: the full suite and smoke (DEC-930).
- Seen, not changed: at 1000x700 and 140 % the card is wider than the window and its left side is cut off, as before.
