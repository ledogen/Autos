---
id: FEAT-419
type: feature
status: open
severity: minor
opened: 2026-12-17
source: owner, 2026-12-17 — "largely keep it dark ... small nightlights to POIs (houses, though, not fruit stands or the firewood vendor) ... Is something lighting them?"
relates: FEAT-402, FEAT-400, DEC-748, ART-STYLE.md
---
lane: Opus (lighting)

# FEAT-419: Night look: why night clouds glow, small night lights on POI houses, keep it dark (direction E)

## Next steps
Opus lane: find what lights the night clouds (small fix), then add the house night lights. Look through FEAT-402 for lighting cost.

## Summary
Keep the night dark and country-dark; add small lights on houses only; stop the clouds being brighter than the sky.

## Description
Sources: the art-pass artifact https://claude.ai/artifact/RDEuAjPiZ9g4byjTN8XRRV and owed card artpass-5k (25, 27, 28, E); .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets) [night-dark].

27 night clouds: "agree theyre just way brighter than the sky esp right over the player. Is something lighting them?" Find the cause (cloud material lit by the sun/moon light, or fog colour) and tie to the sky night value.
E: "We could potentially add small nightlights to POIs (houses, though, not fruit stands or the firewood vendor) but the point is for it to be dark and you're out in the country. largely keep it dark."
25 taillight pool: "keep this i like it and that's what it actually looks like when its dark af outside." No change.
28 tunnels: the brightness swing is the auto exposure, a feature the owner likes. No change (DEC-748).
[night-dark] "Night looks black and no headlight beam shows; no key for lights is named" (10 runs): partly the capture; owner look in the real game needed, and name the lights key if there is one.

## Tracker
- [ ] Night clouds no brighter than the sky (cause found)
- [ ] Small night lights on house POIs only
- [ ] Headlight/lights key check at night in the real game (owner look)

## Decisions
- 2026-12-17, owner: Keep the night dark; keep the taillight pool; auto exposure stays (DEC-748).

## Links
the art-pass artifact https://claude.ai/artifact/RDEuAjPiZ9g4byjTN8XRRV and owed card artpass-5k

## Files
src/sky*.js · src/clouds*.js · src/poi*.js · src/lighting*.js

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
