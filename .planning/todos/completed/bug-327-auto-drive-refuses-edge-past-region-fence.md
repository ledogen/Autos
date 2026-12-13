---
id: BUG-327
type: bug
status: closed
severity: major
opened: 2026-12-11
source: FEAT-390 autoplay baseline-2, seed 1237291175 (wip/feat-390/baseline-2/1237291175, capture 133-trouble)
relates: src/autopilot.js, src/auto-drive.js, FEAT-390, FEAT-388
---

# BUG-327: the Driving AI will not start on a road that runs out past the region fence

## Next steps
- Fixed on land/bug-327-fence-edge; land it, then close. Unverified in the browser (a watch at the shop on seed 1237291175
  is the owner's look, optional: the gate drives the route, not the physics).

## Summary
A road edge counts for the in-game auto drive only if EVERY point on it lies inside the region minus 150 m. A shop whose
only road is a long edge that runs out toward the region wall is therefore invisible to it: the Driving AI says "no road
within 40 m" while the truck sits on the deck.

## Description
Seed 1237291175, today's 9 h autoplay: a flat tire at km 12 towed the truck to the shop at (−247, 1801). The one edge
there passes 1.7 m from the truck, has 202 points and reaches 2374 m from the region centre (26, −72); the fence
`keep` in `auto-drive.js` is 2500 − 150 = 2350 m, and `makeRoute`'s `ok` drops an edge with any point outside it. So
`_start` found no route point within 40 m and turned off. Every retry escalated to a tow, which "never moved" (the truck
was already at that shop). It sat there 75 min: 241 tows, 242 reseats, 20 km of a 9 h run. A player at that shop
gets the same refusal.

## Tracker
- [x] the start edge is driven even when it crosses the fence; the crossing is a dead end
- [x] a headless check on seed 1237291175 at (−247, 1801): the route starts and stays inside the region (gate bug327-fence-edge)
- [x] autoplay harness: a world stuck in place moves on (A1 watchdog: progressWatch + FROZEN break, land/feat-390-autoplay 504587f6; baseline-2 ran on the harness before it)

## Decisions

## Open questions

## Links
- FEAT-390 (autoplay), wip/feat-390/baseline-1/REPORT.md (A1 progress watchdog)

## Files
- src/autopilot.js (makeRoute `ok`), src/auto-drive.js (`keep`)

## Log
- 2026-12-11: minted from baseline-2; headless proof: the edge's farthest point 2374 m > the 2350 m fence.
- 2026-12-12: fixed in makeRoute (4543b876): the start is the nearest point inside the fence on ANY edge, the route takes
  that edge's stretch inside (lo..hi), extend() at a clipped end is a dead end, turnAround() drives the same stretch back.
  Other edges still need every point inside. Gate bug327-fence-edge (ca2e7d01, ~15 s): FAILS 4 checks on 91711d6b, passes
  now; facing +z it turns round at the fence, both ways 35 km on with every point inside.
- 2026-12-12 20:xx: LANDED on main (merge 117d991b): gates 5/5, cdp-smoke PASS 49 steps, pad-e2e ALL OK; 8002 rebuilt. Closed.
