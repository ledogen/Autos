---
id: FEAT-364
type: feature
status: open
severity: minor
opened: 2026-12-04
source: owner inbox note 2026-12-03
---
lane: unplaced

# FEAT-364: Cluster warning lights still work with the key off

## Next steps
Owner looks at the three pictures (key off + parking brake, key off + fault, key on) on branch `land/feat-364-cluster-lights-key-off`; then land.

## Summary
Owner, 2026-12-04: "Let's have the cluster lights still work when the key is off. its just more clear that way"

## Description
`src/cluster.js` blanked every lamp with `_keyPos === 'off'`. Now LOW FUEL, TIRE, BRAKE (parking brake), CHECK ENGINE and OVERHEAT show their real state in every key position. BRAKE and CHECK ENGINE keep their momentary bulb check at START only, so a lit lamp with the key off is always a real fault. The cluster draws no oil or battery lamp. Needles (speed, rpm, fuel, temp) were never gated by the key; unchanged. The gear readout stays dark with the key off (a readout, not a lamp).

## Tracker
- [x] Lamps read the real state with the key off (`_lowLit`, `_flatLit`, `_brakeLit`, `_checkEngineLit`, `_overheatLit`)
- [x] Pure-node proof: `test/ignition-starter.mjs` section 9, all three key positions
- [ ] Owner looks

## Decisions
No standing record governs lamp behaviour by key position (DEC-267/268/284/285/331/350/391 are layout only).

## Open questions
Gear readout with the key off: keep dark (chosen) or show it?

## Links
None yet.

## Files
`src/cluster.js`, `test/ignition-starter.mjs`, `test/gates.mjs` (extraDeps).

## Log
- 2026-12-04 — built on `land/feat-364-cluster-lights-key-off`; gate ignition-starter green. Pictures in `wip/feat-364/` (main checkout).
