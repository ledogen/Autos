---
id: FEAT-332
type: feature
status: closed
severity: minor
opened: 2026-11-27
source: owner, 2026-11-27 (tracker intake) — "Everything in the game should read in miles per hour, not kph. The speedo is fine. I'm pretty sure the distance indicators still read kph."
---
lane: unplaced

# FEAT-332: Every distance reads in miles

## Next steps
Built on land/feat-332-miles. Owner: confirm the short-distance default (feet below 0.1 mi) and look at the map scale bar.

## Summary
The speedometer is already mph. Distances shown to the player still read in kilometres or metres. All of them switch to miles (feet or tenths of a mile for short ones is the agent's proposal, the owner's call).

## Tracker
- [x] Built and gated
- [ ] Owner looks

## Log
- 2026-11-27 — minted from the owner's intake note.
- 2026-11-27 — built: src/units.js formatDistance (feet below 0.1 mi [DEFAULT], else tenths of a mile). Converted: mission/GPS HUD readouts and paper-route (main.js km()), throw 'missed by', tow lines, seed-reject card, offer-board terms, map nearby-list, region boundary, scale bar, contour interval (ft), scenario blurbs. Left metric: run log, saves, debug panel, lab, the cluster's inner km/h ring, console warnings. Gate pins updated (offer-board.mjs).

## Resolution
2026-11-27 — landed on main with land/batch-1127 (gates 103/103 on the combined tree, smoke 43 steps green, pad-e2e green). Not pushed.
