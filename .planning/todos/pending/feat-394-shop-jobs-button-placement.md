---
id: FEAT-394
type: feature
status: open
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
- [ ] owner picks the placement
- [ ] built, in the store and service variants
- [ ] cdp-smoke's store/vendor steps still pass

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
