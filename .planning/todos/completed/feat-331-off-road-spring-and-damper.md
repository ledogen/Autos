---
id: FEAT-331
type: feature
status: closed
severity: minor
opened: 2026-11-27
source: owner, 2026-11-27 (tracker intake) — "there should be an off road spring and off road damper separate from the lift kit. the damper should have longer travel and the spring should be mildly softer. set the rates and travel such that it works best as a package with the lift kit"
relates: DEC-518, DEC-476, data/parts.js, src/parts.js, src/suspension.js
---
lane: unplaced

# FEAT-331: Off-road spring and off-road damper parts

## Next steps
Built on `land/feat-331-offroad-suspension` (gates in the Log). The owner drives stock, the off-road pair, and the pair plus the lift, then tunes the [DEFAULT]s. The orchestrator smokes it at landing.

## Summary
Two new parts in the off-road family, separate from the lift kit: a 15 % softer spring at factory height and a shock with 50 mm more droop. Alone, each part has a catch. Together, the wheels keep the ground, and the lift adds the bump travel the softer rate uses. The camp shelf (DEC-511) will want them.

## Description
### Model
- The strut runs along the body axis (motion ratio 1). The spring is in series with the 100 kN/m tire.
- Sprung corner mass: 374 kg front, 306 kg rear, 453 kg rear with 300 kg in the bed. The damper is linear.
- Strut compression is counted from full extension.
- New: the spring pushes from its own free point (`suspensionSpringFree*`). 0 is the factory spring, whose free length falls exactly at full droop.
  - A longer spring is therefore preloaded at full droop.
  - A longer shock can let the axle hang past a spring that has gone slack.
- `src/parts.js _rideHeight` lays the shocks' `droop` and the springs' `freeLength`, the same way it lays the sport springs' `drop`.
- The stock truck is bit-identical.

### Numbers ([DEFAULT] all)
- Ride frequency is quoted with the tire in series. On the spring alone it is 1.50 / 1.65 Hz stock and 1.38 / 1.52 Hz off-road.
- ζ = c / 2√(k·m), on the spring.
- Bump and droop are the travel from rest to the bump stop and to the droop stop.

| | k F/R N/m | ride Hz F / R / R laden | ζ F / R | bump F / R mm | droop F / R mm | spring loaded down to F / R mm | ride height |
|---|---|---|---|---|---|---|---|
| stock | 33000 | 1.30 / 1.43 / 1.18 | 0.50 / 0.63 | 139 / 159 (115 laden) | 111 / 91 | 111 / 91 (the stop) | — |
| off-road springs | 28000 | 1.22 / 1.35 / 1.11 | 0.54 / 0.68 | 139 / 159 (107 laden) | 111 / 91 | the stop, 560 / 450 N preload | same; laden rear 8 mm lower |
| off-road shocks | 33000 | as stock | as stock | as stock | 161 / 141 | 111 / 91, then 50 mm slack | same |
| pair | 28000 | 1.22 / 1.35 / 1.11 | 0.54 / 0.68 | 139 / 159 (107 laden) | 161 / 141 | 131 / 107, then 30 / 34 mm slack | same |
| lift kit | 33000 | as stock | as stock | 189 / 209 | 111 / 91 | the stop | +50 mm |
| pair + lift | 28000 | 1.22 / 1.35 / 1.11 | 0.54 / 0.68 | 189 / 209 (157 laden) | 161 / 141 | 131 / 107 | +50 mm |

The shocks keep the stock valving, 3500 / 4000 N·s/m. Two other valvings were tried:
- 3200 / 3700 (the stock ζ on the softer spring) raised the peak jolt on stock springs.
- 3800 / 4400 cut bottoming but raised the tire-load variation.

### Measured (`node test/offroad-suspension.mjs`)
- The course is the bumpy ground of `fingerprint-physics.mjs`, driven straight.
- Four scenes: A=1 at 14 m/s, A=1.6 at 10 m/s, a crawl over A=2.2 at 5 m/s, and a 0.6 m drop at 10 m/s.
- Peaks are the maximum over the four scenes; counts are summed.

| | peak g | rms g | bottom | top | Fz cv | unloaded | laden: peak g · bottom · top · Fz cv |
|---|---|---|---|---|---|---|---|
| stock | 3.07 | 0.317 | 20 | 10 | 0.872 | 19.8 % | 3.90 · 29 · 10 · 0.802 |
| off-road springs | 2.73 | 0.287 | 21 | 26 | 0.841 | 18.3 % | 3.60 · 28 · 27 · 0.771 |
| off-road shocks | 3.07 | 0.315 | 19 | 0 | 0.874 | 19.7 % | 3.90 · 29 · 0 · 0.802 |
| pair | 2.67 | 0.285 | 21 | 0 | 0.840 | 18.3 % | 3.57 · 28 · 0 · 0.770 |
| lift kit | 2.62 | 0.288 | 3 | 9 | 0.859 | 19.6 % | 2.62 · 9 · 6 · 0.767 |
| pair + lift | 2.49 | 0.259 | 3 | 0 | 0.832 | 18.1 % | 2.34 · 12 · 0 · 0.729 |

Approximations:
- The bed load is mass and CG shift only. The inertia and the CG height stay the empty truck's.
- The damper is linear and symmetric: there is no separate bump and rebound valving.
- A slack spring simply stops pushing. There is no coil rattle and no limiting strap.

## Tracker
- [x] Built and gated
- [ ] Owner looks

## Decisions
- 2026-11-27, owner (DEC-518): "there should be an off road spring and off road damper separate from the lift kit. the damper should have longer travel and the spring should be mildly softer. set the rates and travel such that it works best as a package with the lift kit".

## Open questions
- Every one of these is a [DEFAULT]: the rates and travel, the prices ($15 each), the shelf weight (Rarely), and the reward gates (B–A, from the springs-and-shocks givers).

## Files
`data/parts.js` · `data/ranger.js` · `src/parts.js` · `src/suspension.js` · `data/stock-weights.js` · `data/offers.js` · `test/parts.mjs` · `test/offroad-suspension.mjs`

## Log
- 2026-11-27 — minted from the owner's intake note.
- 2026-11-28 — built on `land/feat-331-offroad-suspension`: the spring's free point (`suspensionSpringFree*`), the shocks' `droop`, the two parts, shelf and reward rows, checks in `test/parts.mjs`, and the `test/offroad-suspension.mjs` bench. `fingerprint-physics` is IDENTICAL to main.

## Resolution
2026-11-28 — landed on main (gates 156/156, smoke 43 steps green, pad-e2e green). Not pushed. Every number is a [DEFAULT] for the owner to tune by driving: rate −15 %, droop +50 mm, stock valving, $15 each.
