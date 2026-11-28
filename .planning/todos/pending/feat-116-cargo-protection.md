---
id: FEAT-116
type: feature
status: open
severity: minor
opened: 2026-10-14
source: owner, 2026-10-12 / 2026-10-14 — "For fragile maybe we can replace the straps with
  shock-absorbing pads or a furniture blanket." 2026-10-14: "All damage threshold increases should
  be proportional to the item's standard damage threshold, not just additive. Bubble wrap: single
  use, high damage threshold increase. Furniture pad: three uses, limited to furniture, low damage
  threshold and low damage reduction. Heavy-duty pad: 3× uses, medium damage reduction, all items."
relates: FEAT-97 (fragile — `shockFloorG`, `breakG`, the per-hit health cost), FEAT-104 (shop),
  cargo.md § Fragile (the `furniture` tag)
requires: FEAT-97, FEAT-104
invariants: SM-INV-10 (described, never scored)
design: design-amendments-2026-10-14.md §10
---

# FEAT-116: Cargo protection — bubble wrap, furniture pad, heavy-duty pad

| Item | Uses | Works on | Effect |
|---|---|---|---|
| **Bubble wrap** | 1 | any fragile item | high threshold increase |
| **Furniture pad** | 3 | items tagged `furniture` | low threshold increase and low damage reduction |
| **Heavy-duty pad** | 3 | any fragile item | medium damage reduction |

**Every effect is proportional.** A threshold increase multiplies the item's own `shockFloorG` (and
`breakG` with it): small knocks are absorbed, a big hit still breaks it. Damage reduction multiplies
each hit's health cost. Nothing adds a flat amount.

The `furniture` tag goes on the dining chairs, the dining table, the full-length mirror, the
wardrobe and the piano.

## Next steps

Owner answers the card `wip/feat-116/card.json` (how a pad is applied, stacking, refund, reward places). Then: at accept, wrap
`mission.fragile` with `protectRow` (src/fragile.js), pass `red` to the `makeFragile` calls (main.js `_loadFreight`, `_reloadCargo`),
persist the wrap in the job save, spend the uses (inventory `uses`), log it in src/run-log.js, show it on the job card.

## Open

- The multipliers.
- When the item is applied (at accept, or at the loading pad) and whether a use is spent on a
  cancelled job.

## Acceptance

- [x] (pure part, 2026-11-26) Each item scales FEAT-97's numbers for the job it is used on; test/fragile-cargo.mjs section 5 gates every figure; applying it to a job waits on the card.
- [ ] The furniture pad refuses an untagged item.
- [ ] Uses count down per job and the item leaves the inventory at zero.

## Log

- 2026-11-26 land/feat-116-cargo-protection: items, prices ($4 [DEFAULT] / $10 / not sold), shelves, REWARDS rows and giver categories,
  `protectRow` + `makeFragile(row, red)`, gates (fragile-cargo, shop-stock, offer-board). Figures: bubble wrap x2; furniture pad x1.3 and 25%; heavy-duty 50%
  (owner, 2026-10-22). NOT built: applying a pad to a job, spending uses, run-log event, job-card row (card owed).
- 2026-11-25: DEC-504: alpha. Owner: "build it".
