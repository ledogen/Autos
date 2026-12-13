---
id: FEAT-394
type: feature
status: closed
severity: minor
opened: 2026-12-12
source: owner chat 2026-12-12
relates: src/service-screen.js, FEAT-252, FEAT-212, FEAT-184
---

# FEAT-394: the jobs button on a farm or store card is not where a player looks

## Next steps
- Owner: where should it go? Options to put on a card when this is picked up (header today; a row in the shop list; a
  button beside Back; its own tab again, which FEAT-252 replaced).

## Summary
Owner, 2026-12-12: "the jobs button on a farm or store arent in an intuitive place".

## Description
Today the button sits in the card's header, after the shop name and the wallet/clock (`src/service-screen.js` render,
`btn('jobs', 'jobs')`, shown only while the place has live offers). FEAT-252 (owner 2026-11-17) made it a button rather than
a tab; it opens the offers on the map. The tutorial never opens it (tutorial coverage sweep, 12-12), so a new player meets
it cold.

## Tracker
- [x] owner picks the placement
- [x] built, in the store and service variants
- [x] cdp-smoke's store/vendor steps still pass

## Decisions

## Open questions
- Where should it go?

## Links
- FEAT-252 (jobs became a button), FEAT-184 (tutorial)

## Files
- src/service-screen.js

## Log
- 2026-12-12: minted from the owner's chat.
- 2026-12-12: owner ruled the Shop / Jobs chooser (DEC-700); skip it when there are no offers. Build queued (Sonnet).


- 2026-12-12 f394: built in src/service-screen.js (choosing state, render chooser, back() to chooser); header jobs button removed; cdp-smoke steps updated (SHOP_IN + chooser checks). Smoke / pad-e2e not yet run (BROWSER JOB).
- 2026-12-13: CLOSED: landed on main 898760f3. Chooser per DEC-700; the tutorial's shop lessons allow and ring the chooser's Shop button (the FEAT-288 gate refused it: a new player could not reach the peanuts); after buying, Back twice (shelf → chooser → out). 3 gates, smoke 50 steps, pad-e2e green; 8002 rebuilt.
