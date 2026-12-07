---
id: BUG-307
type: bug
status: closed
severity: minor
opened: 2026-12-07
source: owner, chat 2026-12-07 — "the jobs button on a farm was covered by the wallet ui element"
relates: FEAT-356, FEAT-300, BUG-297, src/service-screen.js, src/main.js
---
lane: unplaced

# BUG-307: A storefront's shop card starts under the old dock height, so the status block covers its head

## Next steps
Fixed on branch land/bug-307-shop-under-dock. Orchestrator: BROWSER JOB `SMOKE_STEPS=boot,farm node test/cdp-smoke.mjs` (writes wip/groceries/farm-shop-jobs.png), look, land.

## Summary
At a farm (a storefront: the dock stays up, DEC-573) the shop card started at a fixed `max(10%, 108px)`, sized for a 100 px dock.
FEAT-356 made the status block four lines (deeds + wallet, date, energy, hunger), its bottom near 157 px, so it covered the card's
head: the title's right side, the card's wallet and the jobs button.

## Description
Seen in the main smoke's own picture `wip/groceries/farm-shop-jobs.png` (2026-12-07, 1400x813): dock 16-157 px, card from 108 px.
Fix: `--svc-top: max(10%, var(--dock-b, 108px))`. `--dock-b` is the dock's measured bottom + 8 px, kept by main.js `setDockB`
(ResizeObserver + UI size), already used by the toasts (BUG-297).

## Tracker
- [x] The card starts under the measured dock
- [ ] Picture: farm shop with the jobs button clear (browser job)

## Files
`src/service-screen.js`

## Log
- 2026-12-07: minted from the owner's chat note; fixed by the orchestrator on land/bug-307-shop-under-dock.
- 2026-12-07: same branch, the owner's second note: "put the accepted stamp on the left so it goes on the job card instead of on the dash cluster". `src/job-card.js` `_stampAccepted` now inks the stamp on `#job-block` (top left) two frames after the accept; where the block stays hidden (a shop still open) it falls back to where the offer card stood. DEC-650.
- 2026-12-07: landed a73962ba (with DEC-650, the stamp on the job card); main-check green (gates, smoke on rerun: rockslide one-off flake, pad). Closed.
