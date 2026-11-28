---
id: BUG-275
type: bug
status: open
severity: minor
opened: 2026-11-28
source: BUG-258 red-gate triage, 2026-11-28 (class exists on main's terrain; rounded ridges moved an instance onto a pinned site)
relates: BUG-258, BUG-230, BUG-236, test/connector-bend-bumps.mjs
---
lane: engine & world

# BUG-275: A gentle connector bend keeps each leg's own bank (a 10 cm bump)

## Next steps
Owner call (below, Open questions): the pinned class-1 site's remaining bump is the leg's OWN bank reversal, not a two-bank node. Branch `land/bug-258b-ridge-round`; probe `wip/bug-258/d/cbb-where.mjs`.

## Summary
Where both legs end at a node the bank chain links neither, so each keeps its own bank (8.02° against 9.17°, bump 10.4 cm against a 6 cm bar). On main's terrain too: 792126976 (435.9, 109.4) 0° / 8.29°; 930855748 (−114, −569) 0° / 5.04°. Likely fix, untested: give gentle connector bends the bank mean bare joins already get (BUG-230).

## Tracker
- [x] Root fix of the two-bank node: a gentle connector bend takes BUG-230's bank mean (`_runEndpointJunctions`, `join` for connectors too)
- [x] Census, 20 random seeds × both terrains: nodes with |aA + aB| ≥ 0.5°: 1 → 0 (rr0) and 1 → 0 (rr4) (930855748 (−114, −569) 5.04° / 5.06°)
- [ ] The gate green on the branch: banks passes at 3872516096 (8.02 / 9.17° → 8.59 / 8.59°); bump 10.4 cm (bar 6) and field 2.0 cm (1.5) stay red: a different class, see Description

## Description
Measured 2026-11-28 (lane c). The bank mean makes the legs agree at the node, but it moves NO bump: the connector core
owns the deck between its mouths (12.5 m out), so the legs' own end banks are never driven. 3872516096 10.4 → 10.4 cm,
792126976 10.9 → 10.9 (rr0) / 10.3 → 10.3 (rr4). The pinned site's bump is leg g:904243,…'s OWN S-bend: its bank
reverses −15° → +13° between 40 m and 8 m from the node at the slew limit (roadCamberRate 1.5 °/m), through the mouth.
On the leg's own deck that reads 16.8 cm at 8 m and 7.7 cm at 24 m (plain leg, no connector). The field 2.0 cm is the
crease where that slewing bank meets the core's linear bank at the mouth (C0, not C1). Tested: a Hermite (C1) core bank
takes field 2.0 → 0.4 cm, bump 10.4 → 9.1 (still over), and two other sites +0.6–1.0 cm; reverted (DEC-461 says the core
bank "runs evenly" from mouth to mouth).

## Open questions
- The class-1 row now pins a camber-slew reversal, not a two-bank node. [DEFAULT] re-pin the row to a class-1 site
  that stands on the rounded terrain, and open a ticket for the bank reversal rate on plain road (worst seen 7.7 cm here).
- A C1 core bank (field 2.0 → 0.4 cm) needs DEC-461's "runs evenly" re-ruled: owner's.

## Log
- 2026-11-28 — minted by the orchestrator from the BUG-258 triage.
- 2026-11-28 (lane c): 58d9fb31 bank mean for gentle connectors; censuses wip/bug-258/d/cbb-fix-rr{0,4}.log (0 mismatches
  on 20 seeds × 2 terrains, was 1 + 1). Gate: banks green, bump/field red at 3872516096 (not this class). C1 core bank tried, reverted.
