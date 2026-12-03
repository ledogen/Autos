---
id: FEAT-340
type: feature
status: open
severity: minor
opened: 2026-11-28
source: owner, chat 2026-11-28 evening (boss prototype drive)
relates: DEC-531, BUG-281, data/parts.js, src/damage.js
---
lane: unplaced

# FEAT-340: Tire strength by family (DEC-531)

## Next steps
On main since 2026-12-02 (6baf6e5b). Left: an owner drive over rocks on old and all-terrain tires (the `hd` row is built and gated); the rubble rim pinch pick is still open.

## Summary
Rock impacts: old 0.7 x today, standard and sport as today, all-terrain 1.5 x. Shock loading: old as today, standard and sport 1.2 x, all-terrain 1.5 x. Note: the starting jalopy runs old tires, so it gets weaker against rocks.

## Description
### What the two words map to (damage.js's four tire-pop thresholds)
- **Rock impacts** (`rock`): the hazard pops (core force 100 kN, pinch work 2000 J), and a rim pinch (80 kN) in a step where a hazard rock is squashing the carcass onto the rim. That last one is how the BUG-281 rubble pops arrived.
- **Shock loading** (`shock`): the bump-stop puncture curve (worn tires, below 50 %) and a rim pinch (80 kN) on the ground: a landing or a kerb.
- The factor multiplies the threshold in its own unit (N or J). On the pinch work, 1.5 × the energy is about 1.22 × the impact speed.
- Data: `TIRE_STRENGTH` in data/parts.js. src/parts.js `_corner` publishes the fitted tire's row per corner on `params._tireStrength`, and damage.js reads it (1 when unset).
- Approximation, flagged: a road-path rim pinch counts as a rock impact if ANY hazard contact was past the soft band in that step (`rimHazardSoft > 0`). A ground pinch with a rock touching at the same moment reads as a rock impact.

### Measured (headless, stock 0.368 m tire geometry on every family, so only the factor differs)
Rock: `census-rock-strike --big --family=…` (270 hits per speed, one resting rock, front-left), pops per speed, 5 → 55 mph in 5s:
- old 0.7: 0 0 6 23 40 51 24 29 31 31 50 (2.2 % at 15 mph, 19 % at 30, 19 % at 55)
- standard/sport 1.0 (today): 0 0 1 2 4 15 9 11 8 13 32
- all-terrain 1.5: 0 0 0 0 1 0 0 2 0 1 13
Rubble (`bug281-rubble-pop-lab --seeds=40`, 80 boss rocks per heap): 5 m/s 0 / 0 / 0 pops for old / standard / all-terrain; 10 m/s 5 / 4 / 1.
Shock: flat drops, peak front bump-stop force → drop that pops a worn tire, today → ×1.2 → ×1.5: 50 % tire 84 kN 3.3 m → 101 kN 3.8 m → 126 kN 4.4 m; 25 % 72 kN 2.9 m → 86 kN 3.4 m → 108 kN 4.1 m; 10 % 30 kN 1.6 m → 36 kN 1.8 m → 45 kN 2.1 m. The rim pinch (any condition) is 80 → 96 → 120 kN, but the rim residual climbs about 40 kN per 10 cm of drop near 7 m, so the pop drop moves only 7.0 → about 7.1 m. Kerbs read the same force (45 mph straight 79 kN, 45° 215 kN, per damage.js).

## Tracker
- [x] Factors in data, read by the damage model
- [x] Load-range E row rock x1 / shock x1.5 built and gated
- [x] Gate (`damage-hazard-puncture` §3: every family's rock and shock edge, and the fitted tire publishing its row)
- [x] Owner picks (the load-range E tire: DEC-597; the rim pinch stays as built)
- [ ] Owner picks (the load-range E tire: DONE, option (b) 2026-12-02; the rubble rim pinch as rock: open)
- [ ] Owner feel

## Decisions
- DEC-531 — the table, as ruled. Owner 2026-11-30 (card feat340-tire-strength-after-fix): "Keep the table as ruled."
- 2026-12-02, owner (card feat340-hd-tire-strength, DEC-597): "Rock x1, shock x1.5 for the load-range E tire (Recommended)". The rim pinch built as a rock impact on rocks and shock on plain ground got no objection.

## Open questions
- (answered, DEC-597) Load-range E: rock x1, shock x1.5. The rim pinch rule stands as built.

## Links
DEC-531 · BUG-281 · test/damage-hazard-puncture.mjs · test/census-rock-strike.mjs · test/bug281-rubble-pop-lab.mjs

## Files
data/parts.js (TIRE_STRENGTH), src/parts.js (_corner), src/damage.js (strength, the three pop sites), src/damage-hud.js (note), test/damage-hazard-puncture.mjs, test/census-rock-strike.mjs, test/bug281-rubble-pop-lab.mjs (--family)

## Log
- 2026-11-28 — minted by the orchestrator from the owner's boss drive notes.
- 2026-11-30 — owner (card feat340-tire-strength-after-fix): 'Keep the table as ruled'. The ruling stands after the BUG-281 fix; tune its numbers against the fixed physics.
- 2026-12-01 — lane agent, `land/feat-340-tire-tables`: DEC-531 table built in data and read by the damage model; gate §3 green; `fingerprint-physics` identical (the damage model is not in it, and no physics changed). Numbers above. Unverified: owner feel.
- 2026-12-01 — orchestrator: landed on main e2930851; affected gates 55/55, smoke and pad test green.
- 2026-12-02: owner picked the load-range E row on the owed card (DEC-597). Not built.
- 2026-12-02: owner: load-range E tire rock x1, shock x1.5 (option (b)). `TIRE_STRENGTH.hd` added in data/parts.js; `damage-hazard-puncture` §3 iterates the table so it covers hd with no edit. The tire's desc states no numbers. Rubble-pinch pick still open.
- 2026-12-02: on main: hd row landed on main (6baf6e5b).
