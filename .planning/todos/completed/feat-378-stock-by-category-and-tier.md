---
id: FEAT-378
type: feature
status: closed
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 chat (DEC-665)
relates: FEAT-371, FEAT-137, FEAT-326, FEAT-373, DEC-665, DEC-663, DEC-653, DEC-503, DEC-511, DEC-530
---
lane: unplaced

# FEAT-378: Every vendor stocks by category and role; upgrades come up on a 2 / 3 / 5-day tier

## Next steps
Built on `land/feat-378-stock-tiers`. Orchestrator: run `node test/cdp-smoke.mjs` (main.js touched: sliders, take, map card),
then the owner's look on a preview port. Owner calls open below (old tire / I4 in the pool; gas station count).

## Summary
Replace the per-item stipulations (ALWAYS rows, STOREFRONT always/weights, the camp's own table, FEAT-371's ROTATION) with
one table: each item has a CATEGORY (which vendors carry it) and a ROLE (how often). Upgrades are guaranteed to come up
somewhere in the region once per tier window; the camp runs the same tiers three times as fast.

## Description

### Categories (which vendor types carry it)
| Category | Vendors |
|---|---|
| Truck parts | auto shop, camp |
| Mods & kit | auto shop, camp |
| Camp gear | general store, camp |
| Food | each food item where it is sold today |
| Supplies | each where it is sold today |

### Roles
| Role | Rule |
|---|---|
| staple | always on the shelf of every vendor of its category that lists it, new, never emptied |
| pool | rolls in the random slots (today's weights, data/stock-weights.js), no guarantee |
| T1 | some vendor of each kind (auto shops / general store / camp) has it at least once every 2 days |
| T2 | every 3 days |
| T3 | every 5 days |
| camp | the camp's tier windows are a third as long (T1 16 h, T2 24 h, T3 40 h) |

A guaranteed upgrade stays a quarter of its window (auto shop: T1 12 h, T2 18 h, T3 30 h; the camp's the same fraction of its
own windows, tuned to the census targets below). Every one of these is a slider (debug panel, Economy).

### Placement
- **Staple.** The stock tire, the steel wheel, stock brakes F/R, the air filter, the plug kit, the V6 (DEC-663); every supply
  and food item always stocked today, except where noted below. General store: the bedding ladder (blanket, air mattress,
  sleeping pad, sleeping bag), the cooler, ice, the rucksack (DEC-503). Camp: the all-terrain tire, the lift kit, beans, coffee,
  potato, emergency gas (DEC-511/530). Food vendor: coffee, **burger and dinner** (owner).
- **Pool** (auto shop random slots). The old tire, the standard tire's extra rolls, the spare, OEM springs and shocks, stock
  ARB, the stock axles (3.45, 3.55, 3.73) and **the 4.10** (owner), the open diff, the radiator, headlights, the I4, plus the
  supplies and food the auto shop rolls today. Repairable parts stay pool, never staple (owner: "suspension can be repaired so
  it is exempt, though it should still be in the loot pool").
- **T1, every 2 days.** Sport tire, LT tire, sport brakes F/R, sport springs and shocks, HD springs and shocks, tire iron, quick
  jack, compressor, rubber bed mat, bedliner; camp gear: deluxe pad, **the tent** (owner: T1, so no longer always at the general
  store), shade tarp, awning, quilt, cooking kit, daypack, duffel. Food vendor: **chili dog, fried chicken every other day**
  (owner: "others every other day").
- **T2, every 3 days.** All-terrain tire, off-road springs and shocks, lift kit, hi-lift, intake, exhaust, headers, flywheel, cams,
  chip, clutch LSD, welded diff, roof rack, bull bar, light bar, frame pack.
- **T3, every 5 days.** Race brakes F/R, full LSD, race exhaust, race chip, sport anti-roll bars F/R, Ice King, jerry can.
  The turbo and the supercharger never on a shelf (DEC-653).

### Tuned targets (owner: "build at tuned numbers"); census over many seeds × 10 days
| Vendor | Today | Target |
|---|---|---|
| Auto shop (each of 2) | ~12.5 items, ~2 upgrades | ~13.5, ~4.4 upgrades (random slots 6 → 3) |
| Camp | ~10.5 | ~15: 6 staples + ~9 upgrades |
| General store | 23 | ~24 |
| Food vendor | 5 | ~4 |
| Gas station | 11 | 11 |

## Tracker
- [x] One data table: every sellable id → category + role (data/shop-stock.js); the old ALWAYS / STOREFRONT / ROTATION /
      camp table derived from it or deleted; vendor rule = one small table of (vendor, category, period factor)
- [x] src/shop-stock.js: one tier scheduler generalising FEAT-371's rotate() (seeded, region-wide, per vendor kind)
- [x] Guardrail census: nothing always stocked today becomes occasional, except the owner's named moves (tent; chili dog
      and fried chicken; the camp's packs and kit were never staples)
- [x] Census: items per vendor at any hour and upgrades per shop meet the targets; each tier's window is never missed
- [x] Mission rewards unchanged (still STOCK_WEIGHT)
- [x] test/shop-stock.mjs check 9 generalised to every tier; FEAT-371's census numbers re-run
- [x] Sliders: stay fraction, random slots, camp period factor (+ the camp's own stay fraction)
- [ ] Owner's look on a preview port

## Decisions
DEC-665 (this ruling), DEC-663 (V6 staple), DEC-653 (no turbo/supercharger), DEC-503 (rucksack always), DEC-511/530 (camp
staples). Supersedes DEC-655. DEC-666 (storefront food: staples + pool).

## Open questions
- The old tire and the I4 are named in the pool, but today the old tire is reward-only (DEC-408 reading, arc trial) and the
  I4 weighs 0: left OFF the shelf (no change). Recommend: keep off.
- Gas station measures 9.5 items, not 11: DEC-666's "about half its pool lines out" gives 7 staples + ~2.3 pool + the jerry
  can. Recommend: accept (11 needs 5 pool slots, i.e. nearly every line always out).
- DEC-594 / DEC-617 (tent always at the general store) and DEC-408's "4.5 rotating items" are overtaken by DEC-665 but not
  listed in its `supersedes`: record hygiene for the orchestrator.

## Links
FEAT-371 (rotation, superseded by T2), FEAT-137 (the shelf), FEAT-326 (the camp).

## Files
`data/shop-stock.js` · `data/stock-weights.js` · `src/shop-stock.js` · `test/shop-stock.mjs` · `src/debug.js`

## Log
- 2026-12-09: minted from chat; owner picked the tiers, the regional guarantee, "same tiers, camp faster", food/4.10/tent
  placements and the tuned numbers.
- 2026-12-09: storefront food settled (DEC-666): potato, apple, beans, bread, groceries staple at the general store; peanuts and candy bar at the gas station; the rest of their food in a pool.
- 2026-12-09: built (land/feat-378-stock-tiers). data/shop-stock.js STOCK (id → cat, role, at) + VENDOR + derived SOLD;
  src/shop-stock.js one schedule() (stay anchored at the seeded due hour, so counts don't depend on looks); REWARD_ONLY,
  ALWAYS, STOREFRONT, ROTATION deleted. Camp stay 0.2 (tuned to ~15). Census wip/feat-378/census.mjs (200 seeds × 10 d):
  auto 13.7 / 4.47 upgrades, camp 15.0, GS 22.7, FV 3.5, gas 9.5; 142800/142800 tier windows hit; guardrail: only named moves.
- 2026-12-09: LANDED on main (8002 rebuilt at eb0752f4). Main-check: gates green, pad-e2e ALL OK, smoke all steps but skipMenus after menuWin (BUG-319, separate).
