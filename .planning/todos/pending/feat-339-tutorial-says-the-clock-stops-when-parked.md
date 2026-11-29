---
id: FEAT-339
type: feature
status: open
severity: minor
opened: 2026-11-28
source: owner, note on card tutorial-test-drives, 2026-11-17 (found unactioned 2026-11-28)
relates: FEAT-184, FEAT-229, DEC-289, data/dialogue.js, src/tut-gate.js
---
lane: unplaced

# FEAT-339: The tutorial says the clock stops when you are parked with the handbrake up

## Next steps
SHIPPED (placeholder): a line in mom's `tut-moms` cards (data/dialogue.js), shown when her sleep card opens, parked at her house. Owner: write the words. Original: one card in the tutorial, at a point where the player is parked with the handbrake up (mom's house or the ranch are candidates). DEC-289 fixes the fact: the world clock stops, a job's own time does not. The line is the owner's to write; the agent ships a placeholder.

## Summary
Owner, 2026-11-17: "weshould definitely mention somewhere in the tutorial that when you're parked with your handbrake pulled, time doesn't pass." The note sat on an answered card for eleven days with no ticket.

## Tracker
- [x] A tutorial card says it, shown while parked with the handbrake up (mom's house, 148d07bc)
- [ ] Owner: the line's words

## Log
- 2026-11-28 — minted late by the orchestrator while refreshing the tutorial card.
- 2026-11-29 — lane c: 148d07bc added the second `tut-moms` line, placeholder words; tut-gate gate green (1/1). Unverified in game.
