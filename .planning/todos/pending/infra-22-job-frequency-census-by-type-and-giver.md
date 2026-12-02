---
id: INFRA-22
type: infra
status: open
severity: minor
opened: 2026-12-02
source: owner, tracker inbox 2026-12-02 — "What kinds of missions come up all the time? I.e. propane pallet And what missions come up basically never? The combination of job type and certain places posting only certain jobs makes it unclear to me."
relates: src/poi.js, data/offers.js, src/offers.js, .planning/story-mode/missions.md
---
lane: unplaced

# INFRA-22: Census of how often each job type and each giver's jobs come up

## Next steps
A free lane writes a headless census script (rainy-day, in `test/`, not a gate) and reports a table to the owner. Nothing is built in `src/`.

## Summary
The owner cannot tell which jobs come up all the time and which almost never, because the job type and the giver's own offer list combine. This ticket measures it instead of answering from memory.

## Description
The owner's question, quoted above. Measure on random seeds (never seed 6 alone): for each job type (propane pallet and the rest), the share of all offers over a sample of worlds and the number of worlds where it never appears; the same per giver type, since some givers post only some jobs. Report the table with the combined type-by-giver view, name the types under a low share, and say what weights or giver lists produce it. Real numbers, no invented answer.

## Tracker
- [ ] Census script over at least 24 random seeds, offers by type, by giver, and type by giver
- [ ] Table reported to the owner, with the rarest and commonest types named
- [ ] Owner decides whether any weights change (a separate ticket, never decided here)

## Log
- 2026-12-02: minted by the intake scribe from the owner's inbox note. Nothing measured yet.
