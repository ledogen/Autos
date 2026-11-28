---
id: FEAT-332
type: feature
status: open
severity: minor
opened: 2026-11-27
source: owner, 2026-11-27 (tracker intake) — "Everything in the game should read in miles per hour, not kph. The speedo is fine. I'm pretty sure the distance indicators still read kph."
---
lane: unplaced

# FEAT-332: Every distance reads in miles

## Next steps
A lane agent lists every place a distance or speed is shown (GPS, map, mission cards, run-end card, signs, dialogue), converts each to miles / mph through one shared formatter, and reports the list. DEC-519.

## Summary
The speedometer is already mph. Distances shown to the player still read in kilometres or metres. All of them switch to miles (feet or tenths of a mile for short ones is the agent's proposal, the owner's call).

## Tracker
- [ ] Built and gated
- [ ] Owner looks

## Log
- 2026-11-27 — minted from the owner's intake note.
