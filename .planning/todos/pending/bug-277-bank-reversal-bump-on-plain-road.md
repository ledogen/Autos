---
id: BUG-277
type: bug
status: open
severity: minor
opened: 2026-11-29
source: owner, 2026-11-28 (card bug258-three-limits item 4) — "all else approved": "point the test at a different junction of the same kind, and open a ticket for bank reversals on plain road"
relates: BUG-275, BUG-258, DEC-461, test/connector-bend-bumps.mjs, src/road.js
---
lane: engine & world

# BUG-277: A road's bank reversing through an S-bend leaves a bump on plain road

## Next steps
Unassigned (engine & world lane). First: a census of bank-reversal bumps on plain road (no connector) over random seeds, on main's terrain and the rounded one.

## Summary
Where a leg is an S-bend, its bank swings from one side to the other at the camber slew limit (roadCamberRate 1.5 °/m).
That swing alone reads as a bump under the wheels: 16.8 cm at 8 m and 7.7 cm at 24 m from the node at BUG-275's old
pinned site, on the leg's own deck with no connector. Split out of BUG-275, whose two-bank node fault is fixed.

## Description
Found 2026-11-28 by lane c (BUG-275 Description). Site: node 3872516096 (915.0, 157.7) on the rounded-ridge terrain
(BUG-258), leg g:904243,…: bank −15° → +13° between 40 m and 8 m from the node, through the connector mouth. The field
crease there (2.0 cm) is where the slewing bank meets the connector core's linear bank (C0 = the slopes do not match);
a C1 (slope-matched) core bank was tried (field 0.4 cm, bump 10.4 → 9.1 cm) and reverted, because DEC-461 says the core
bank "runs evenly" from mouth to mouth. connector-bend-bumps no longer watches this node (its class-1 row moved to
792126976, DEC-541). Probe: `wip/bug-258/d/cbb-where.mjs` in the BUG-258 worktree.

## Tracker
- [ ] Census: bank-reversal bumps on plain road over random seeds, both terrains (how many, how tall)
- [ ] Root fix proposed (a reversal rate or a bank that eases through zero), MESH == PHYSICS holds
- [ ] A gate that pins one reversal site

## Open questions
- A C1 core bank at connectors needs DEC-461's "runs evenly" re-ruled: owner's.

## Files
`src/road.js` · `test/connector-bend-bumps.mjs`

## Log
- 2026-11-29: opened from BUG-275 per the owner's 2026-11-28 approval (DEC-541).
