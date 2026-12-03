---
id: BUG-290
type: bug
status: closed
closed: 2026-12-03
resolution: "Owner 2026-12-03 (DEC-606): value stays 15; label and docs corrected on main (6baf6e5b)."
severity: minor
opened: 2026-12-01
source: QUAL-37 lane (q37), 2026-12-01 — the road gates' worst radius sat at exactly 12.000 m under both roadMinTurnRadius 45 and 15
relates: QUAL-37, FEAT-68, src/corridor-router.js, data/ranger.js, src/debug.js
---
lane: engine & world

# BUG-290: The road router's tightest turn is a hard-coded 12 m, not roadMinTurnRadius (15 m)

## Next steps
Closed. Value stays 15, label and docs are corrected (DEC-606).

## Summary
`corridorCenterline` (src/corridor-router.js) fits every road centreline with `const rMin = 12`, a literal. It never reads
`roadMinTurnRadius`, so the shipped 15 m (the owner's "15–20 m" feel pick, 2026-06-16) does not reach the road shape.
About 8 % of the game's arc fillets are tighter than 15 m, nearly all of them exactly 12.000 m.

## Description
### Mechanism
`lineArcFit(path, rMin, rMax)` picks each corner's fillet radius as
`R = min(tAvail / tan(φ/2), rMax, max(rMin, lossR))`, where `lossR = LOSS_MAX / (2·tan(φ/2) − φ)` is the radius at which the
fillet cuts 18 m of length off the planned polygon. At a sharp apex (a switchback) `lossR` falls below `rMin`, so R clamps to
`rMin` exactly. `corridorCenterline` passes `rMin = 12` from a literal and escalates Chaikin passes until every fillet clears
that 12. No params object reaches the function (its only caller is `routeEdgeV2`'s `attempt`, corridor-router.js ~1192).

`roadMinTurnRadius` is still read in road.js, but only as a carve-footprint cap (`min(halfWidth + carveExtraWidth,
roadMinTurnRadius)`), in junction and band heuristics, and in the debug dump. The debug slider was renamed "Carve Footprint
Cap (m)" in FEAT-68 (bb96f735, 2026-08-19) with the comment "v2's own fold floor is the fillet minimum radius in
corridorCenterline". So the split was partly deliberate, but data/ranger.js still documents the key as "minimum turn radius
(m) for road centerlines" with the owner's 15 m pick, and names a `_filletMinRadius` / `filletMinRadius` that no longer exists.

### Evidence (headless, the game's params, synthetic terrain, 1200 m window)
| Seed | Edges | Arc fillets | Under 15 m | Exactly 12.000 m | Tightest |
|---|---|---|---|---|---|
| 6 | 43 | 142 | 14 | 14 | 12.000 m |
| 1234 | 39 | 119 | 11 | 10 | 12.000 m |
| 98765 | 42 | 127 | 9 | 9 | 12.000 m |

Rerun with `roadMinTurnRadius: 45`: every number identical. The centreline geometry does not depend on the parameter at all.
The two radius gates (road-minradius, centerline-curvature) report exactly 12.000 m for the same reason. Their bar is the
fold floor (halfWidth + clearance = 5.15 m), so they pass either way.

### The fix, either way (not done: it changes the world)
- Keep 12 m: rewrite the `roadMinTurnRadius` doc in data/ranger.js (it is a carve-footprint cap) and name the 12 in
  corridor-router.js as the hairpin radius. No world change.
- Use the parameter: pass `rMin` through `routeEdgeV2` → `corridorCenterline` from `params.roadMinTurnRadius` (the route
  workers already get the full params snapshot). Every switchback apex widens 12 → 15 m (arms ~24 → ~30 m apart), and a
  few tight fits will need more Chaikin passes. Needs fingerprint-world to move, the road gates, and a look.

## Tracker
- [x] Owner picks 12 m (DEC-591)
- [x] Value stays 15 (owner, DEC-606); doc and label corrected; road gates green; fingerprint-world identical

## Decisions
- 2026-12-02, owner (card bug290-router-ignores-min-radius, DEC-591): "Keep 12 m hairpins as built; correct the docs and the setting's label". Note: "fix the setting too and make it read 12m. I'm hesitant to reduce this because I think it will make connectivity go down". The four road gates taking 1.7 to 2.6 times as long was accepted (the owner gave no objection).
- [x] Owner picks 12 m (docs only) or 15 m from the parameter
- [ ] Change made; road gates green; fingerprint-world moves only in road geometry (15 m case)

## Open questions
- (answered, DEC-591) Switchback apexes stay 12 m.

## Files
`src/corridor-router.js` (corridorCenterline, lineArcFit) · `data/ranger.js` (roadMinTurnRadius doc) · `src/debug.js` (slider label)

## Log
- 2026-12-01: found by the q37 lane (QUAL-37 part 2). Probe: `wip/q37b/radii.mjs` in the CarGame-q37b worktree (git-invisible). Nothing changed in src/.
- 2026-12-02: owner ruled on the owed card (DEC-591). Not built.
- 2026-12-02: owner: keep 12 m hairpins as built; docs and label fixed. data/ranger.js comment and the param's note now say the 12 m is the router's fixed `rMin` and roadMinTurnRadius is the carve-footprint cap; corridor-router.js names the 12. Setting VALUE left at 15: setting it to 12 FAILS fingerprint-world (network/profiles/junctions/... all differ on seeds 6 and 11) because road.js uses it for the carve cap and band/junction radii. With the value at 15 and the comment edits, fingerprint-world is ALL IDENTICAL. Slider label stays "Carve Footprint Cap (m)" (already truthful).
- 2026-12-02: on main: docs, label and router constant landed on main (6baf6e5b); value left at 15 (see the earlier line).
- 2026-12-03 — owner ruled: leave the value at 15, keep the corrected label and docs (DEC-606). Closed.
