---
id: FEAT-370
type: feature
status: closed
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 — "Let's add a third recover option that's cheaper than the other two that just fills your tank with gas"
relates: FEAT-50, FEAT-162, DEC-031, DEC-450, DEC-654, src/recovery.js, src/main.js, src/economy.js
---
lane: unplaced

# FEAT-370: Fuel delivery, a third Recovery option

## Next steps
Landed 83a3401f; on 8002. The owner tunes deliveryFlat / deliveryMarkup on the debug sliders if wanted.

## Summary
Out of fuel, the Recovery card offers a fuel delivery next to the two tows. A truck comes out, fills the tank where you
stand, and leaves. It costs less than either tow and moves the truck nowhere (DEC-654).

## Description
Today the card has the tow to the nearest gas station (`towFuel`) and the tow to the nearest service center (`towShop`),
both priced by `towPrice` (src/fuel-stop.js: (towFlat + towPerKm × km) × dayTier).

The delivery [DEFAULTS, the owner tunes them with sliders]:
- **Offered** exactly when `towFuel` is: the tank is dry and a fuel seller is known. It cures `dry` only (not a roll, a
  seizure or a wheel), so `recoveryCard`'s cheapest-cure search picks it up on its own.
- **Fills the tank to full.** The truck does not move.
- **Price** = (call-out + the fuel at the nearest seller's pump price × a delivery markup) × dayTier, clamped strictly
  below the cheaper of the two tows' prices for the same spot. A new `ECONOMY_PARAMS` block: `deliveryFlat`,
  `deliveryMarkup`, with debug sliders beside the tow ones.
- **Hours**: the wait for the truck to reach you, the same `towHours(km)` as the fuel tow (it drives the same distance),
  no haul back.
- **Confirmation**: asked for twice like the tows (DEC-450).
- **Run log**: an event like the tows' (FEAT-242).

## Tracker
- [x] `recoveryCard` lists `fuelDelivery` when dry, curing `dry` only; the cure search prefers it when it is the cheapest
- [x] Price is below both tows at every distance and day tier (one pure-node check)
- [x] Accepting it fills the tank, spends the money and the hours, and leaves the truck where it was
- [x] Two-step confirm (DEC-450), run-log event, debug sliders
- [x] Pictures: the card with three options; the tank full after

## Decisions
- 2026-12-09, owner: "Let's add a third recover option that's cheaper than the other two that just fills your tank with gas" (DEC-654).

## Files
`src/recovery.js` · `src/main.js` · `src/economy.js` · `src/fuel-stop.js`

## Log
- 2026-12-09: minted from the tracker inbox (20261209064002-s2mb).
- 2026-12-09: built on land/feat-370-fuel-delivery (dd39815d): fuelDeliveryQuote (fuel-stop.js), deliveryFlat $2 / deliveryMarkup 1.25 (economy.js + sliders), card option + two-step confirm + `delivery` run-log event (main.js), gate cases in test/recovery.mjs. Pictures owed to the orchestrator.
- 2026-12-09: smoke check added (ad92da03): offered dry, $12.74 vs tows $17.06 / $17.99, asked twice, paid, tank 16.5 gal, moved 0.00 m; the broke-down ending now names the delivery. Branch: affected gates 67/67 green, full smoke PASS 48 steps. Merged 83a3401f (tree identical to the branch), pad-e2e ALL OK, 8002 rebuilt. Pictures wip/feat-370/ (card-dry, confirm, card-after). Not wired: the tutorial drive's allow-list still offers only the shop tow. Closed.
