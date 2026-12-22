---
id: FEAT-408
type: feature
status: closed
severity: major
opened: 2026-12-17
source: owner, 2026-12-17 — "There should just be a menu setting for imperial versus metric"
relates: FEAT-400, FEAT-248, src/settings.js, DEC-743
---
lane: Spare, Sonnet

# FEAT-408: Settings: imperial vs metric, one switch for every number

## Next steps
Sonnet lane: add the setting, route every displayed distance/speed/mass/fuel/tank number through one formatter.

## Summary
Today: speedo in mph with a small km/h ring, distances in miles and feet, loads in kg, fuel in gallons, a "20 lb" tank. One options-menu choice, imperial or metric, applies to all of them.

## Description
Source: .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets) [mixed-units]. Seen in 5 runs. Owner: "There should just be a menu setting for imperial versus metric." Physics stays SI internally; display only. Pick the default (the game is set in the US: imperial is the likely default; owner to confirm).

## Tracker
- [x] Setting in options, saved (settings.units, default imperial; options page row 'units')
- [x] Every number goes through one unit formatter (src/units.js: distance, speed, mass, volume, power/torque; speedo face + odometer, map scale bar, cards, boss-prep, crash text, dyno). Left alone on purpose: in-world signs/pump face (real objects), item/product names ('20 lb propane', '55-gal drum'), debug panel, run log
- [~] Unit check added to test/offer-board.mjs (formatters flip); grep proof not done. Gate or grep proves no raw mph/kg/gal string remains in src/

## Decisions
- 2026-12-17, owner: A menu setting for imperial versus metric (DEC-743).

## Open questions
- Default value for a new player: imperial (US setting)?

## Links
.planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets)

## Files
src/settings.js · src/hud.js · src/units.js (new)

## Log
- 2026-12-17: lane uc1217 built it on land/ui-cards-units: default imperial; the cluster lost its inner km/h ring (no mixing), odometer shows the chosen unit. Browser look owed (BROWSER JOB).
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-21 — closed under ship mode (DEC-810): units setting merged (src/units.js, default imperial); the browser look becomes post-alpha feedback.
