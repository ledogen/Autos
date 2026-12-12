---
id: FEAT-392
type: feature
status: open
severity: minor
opened: 2026-12-12
source: owner card ap-w3-stub-turnaround 2026-12-11 (DEC-686)
relates: src/road.js, road furniture (roadblock signs), FEAT-390, DEC-396
---

# FEAT-392: a stub that ends steep gets a level turnaround and roadblock signs at its end

## Next steps
- Opus lane (world-gen): build per DEC-686; census + before/after sheets.

## Summary
DEC-686: when a stub (a dead-end spur) ends steeper than ~8 %, flatten its last 15 m into a level turnaround; the dead end
stays. The owner adds: "also place the roadblock signs at the end."

## Description
Autoplay baseline-1 found stubs ending on 24 % (1342018089 at (−2335, −43); 1505065682 at (−1442, −1028)) where neither the AI
nor a player can turn round. MESH == PHYSICS: the turnaround is road geometry, carved like the deck.

## Tracker
- [ ] steep stub ends (> ~8 % over the last 15 m) get a level turnaround wide enough for a three-point turn
- [ ] roadblock signs at every stub's end (the existing road-furniture roadblock model, placed from road geometry)
- [ ] census of ≥ 20 random seeds: stub ends by grade before/after; the two seeds above shown before/after
- [ ] world fingerprint changes only at stub ends (explain any other diff)

## Decisions
- DEC-686, DEC-396 (dead ends stay)

## Open questions

## Links
- FEAT-390 baseline-1 REPORT (W3)

## Files
- src/road.js

## Log
- 2026-12-12: minted from the owner's card answer.
