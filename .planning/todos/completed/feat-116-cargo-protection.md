---
id: FEAT-116
type: feature
status: closed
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

Built to DEC-514 (2026-11-27). Owner's open points, each a [DEFAULT] in code: (1) does the furniture pad still help ONLY furniture loads
(default yes: on another job it stays applied and unspent); (2) what the inventory shows for "applied" (default: an "applied" tag on the item
and a button that flips between "Apply to next fragile job" and "Take it off"); (3) can an applied pad be taken off before the job is taken
(default yes, nothing spent). Not built: the run-log line for pads on a job, the map's hover card warning (only the mission panel shows it).

## Open

- The multipliers.
- When the item is applied (at accept, or at the loading pad) and whether a use is spent on a
  cancelled job.

## Acceptance

- [x] (pure part, 2026-11-26) Each item scales FEAT-97's numbers for the job it is used on; test/fragile-cargo.mjs section 5 gates every figure; applying it to a job waits on the card.
- [x] (2026-11-27, DEC-514) Apply from the inventory; only different pad types stack; a use is spent as the job is taken, never refunded; the card warns; one reward pool; furniture pad $10. Gated in test/inventory.mjs, fragile-cargo.mjs, offer-board.mjs.
- [x] The furniture pad does nothing on an untagged load and is not spent there [DEFAULT].
- [x] Uses count down per job and the item leaves the inventory at zero.

## Log

- 2026-11-26 land/feat-116-cargo-protection: items, prices ($4 [DEFAULT] / $10 / not sold), shelves, REWARDS rows and giver categories,
  `protectRow` + `makeFragile(row, red)`, gates (fragile-cargo, shop-stock, offer-board). Figures: bubble wrap x2; furniture pad x1.3 and 25%; heavy-duty 50%
  (owner, 2026-10-22). NOT built: applying a pad to a job, spending uses, run-log event, job-card row (card owed).
- 2026-11-25: DEC-504: alpha. Owner: "build it".
- 2026-11-27 land/feat-116-cargo-protection: DEC-514 built: inventory `applyPad`/`unapplyPad`/`takePads`, `_padJob` at accept (saved as `pads`), `padWarning` on the mission panel, rewards one `protPad` pool (work site, general store, residence). Unverified in the browser (smoke owed at landing).

## Resolution
2026-11-27 — landed on main with land/batch-1127 (gates 103/103 on the combined tree, smoke 43 steps green, pad-e2e green). Not pushed.
