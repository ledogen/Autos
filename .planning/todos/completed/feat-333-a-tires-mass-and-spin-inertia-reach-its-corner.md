---
id: FEAT-333
type: feature
status: closed
severity: minor
opened: 2026-11-27
source: owner, 2026-11-27 — card `feat330-at-tire-size`: "Good, and make the heavier tire weigh on its corner too (follow-up)"
relates: FEAT-330, DEC-521, DEC-506, data/parts.js, src/physics.js
---
lane: unplaced

# FEAT-333: A tire's mass and spin inertia reach its corner

## Next steps
Built on `land/feat-333-tire-mass`: the orchestrator lands it (smoke at landing), then the owner drives it.

## Summary
FEAT-330 made the radius per corner. The unsprung mass (`wheelMass`, 18 kg) and the wheel's spin inertia
(`wheelInertia`, 1.22) are still one number fixed at load, so a 14.4 kg all-terrain weighs only in the inventory.
Each corner's mass and inertia follow the tire (and wheel) fitted there. For the all-terrain the inertia rises
about 14.6 % from the radius alone; the +2.4 kg is the smaller effect.

## Description
- Mass: m = wheelMass + (m_tire − m_tire,stock) + (m_wheel − m_wheel,stock). Stock stays 18 kg; all-terrain 20.4 kg (+13.3 %).
- Inertia: I = κ²·m_tire·r² + I_wheel,stock·m_wheel/m_wheel,stock, κ = 0.8 (tire radius of gyration / rolling radius,
  [DEFAULT]); the stock wheel's share is what 1.22 leaves after the stock tire's 1.04: 0.18 kg·m². All-terrain:
  1.611 kg·m² (+32.0 %: +12.5 % from the radius, +19.5 % from the mass). Sport 1.177 (−3.6 %), load-range E 1.480 (+21.3 %).
- Approximations: the extra mass rides the hub (tire load, unsprung dynamics, spin), NOT the chassis' translating mass
  (adding it there would weigh it twice, as the stock 18 kg already is); the debris-only wheel core keeps a disk tensor.

## Tracker
- [x] Per-corner unsprung mass and spin inertia from the fitted tire and wheel
- [x] Physics fingerprint identical for a stock truck
- [x] A gate with the expected numbers
- [ ] Owner drives it

## Files
src/parts.js (cornerMassInertia, _corner) · src/suspension.js (wheelMassOf, wheelInertiaOf) · src/physics.js · src/drivetrain.js ·
data/parts.js · test/tire-size.mjs

## Log
- 2026-11-27 — minted from the owner's card answer (DEC-521).
- 2026-11-27 — built (lane agent). params._wheelMass / _wheelInertia per corner from src/parts.js (null = stock), read by
  the hub ODE, static equilibrium, wheel-core mass, the ω solves (grounded, airborne, debris grip) and the drivetrain's
  inertia sums. Fingerprint-physics IDENTICAL; tire-size: +94.2 N tire load (want 94.2), hoist brake ratio 1.3202 = I ratio.

## Resolution
2026-11-28 — landed on main (gates 96/96, smoke 43 steps green, pad-e2e green on a rerun; the first browser pass failed under machine load). Not pushed. Open with the owner: the tire gyration ratio 0.8 is a typical figure, a [DEFAULT].
