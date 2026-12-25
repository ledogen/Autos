---
id: FEAT-433
type: feature
status: closed
severity: minor
opened: 2026-12-24
source: owner, 2026-12-24 — typed while playing (Decisions)
relates: FEAT-231, DEC-134, DEC-432, data/parts.js, data/shop-stock.js
---
lane: SX

# FEAT-433: The shop's patch and the two bed floors cost less

## Next steps
None: built, closed under ship mode (DEC-810). Lands with `loop/playtest-fixes`.

## Summary
The shop patches a flat for $4.50, a little under the $5 plug kit. The rubber bed mat and the bedliner are 30 % cheaper.

## Description
| | Was | Now | Day 1 at the counter |
|---|---|---|---|
| Patch a flat (shop) | $5 | $4.50 | $4.05 (the kit: $4.50) |
| Rubber bed mat | $8 | $5.60 | $5.04 |
| Bedliner | $20 | $14 | $12.60 |

## Tracker
- [x] Patch under the kit's price on every day
- [x] Mat and bedliner x 0.7

## Decisions
- 2026-12-24, owner: "Patching a flat should be slightly cheaper when you have the shop do it than if you were to buy the item" (DEC-971)
- 2026-12-24, owner: "The rubber bed mat costs too much. I bet the heavy duty mat probably also does too. No one's gonna spend seven bucks for an item they don't really need. Reduce by 30 percent." (DEC-972)

## Files
`data/parts.js` · `data/shop-stock.js` · `test/service.mjs`

## Log
- 2026-12-24, lane SX: built. 17 quick gates green; smoke steps green: runlog (the full-inventory check), service, store, vendor, opening. Not run: pad-e2e, the full suite (DEC-930).
