---
id: FEAT-419
type: feature
status: closed
severity: minor
opened: 2026-12-17
source: owner, 2026-12-17 — "largely keep it dark ... small nightlights to POIs (houses, though, not fruit stands or the firewood vendor) ... Is something lighting them?"
relates: FEAT-402, FEAT-400, DEC-748, ART-STYLE.md
---
lane: Opus (lighting)

# FEAT-419: Night look: why night clouds glow, small night lights on POI houses, keep it dark (direction E)

## Next steps
Mom's porch light (DEC-844) is built, see the Log's 2026-12-23 entry; porch lights on any other house still wait for FEAT-402's light pool (DEC-760).
Built on `land/feat-419-night` (lane f419): owner look via `node test/feat419-shots.mjs` (before/after), then land. `cloudNight` (0.8) and the porch lamp's place and clock are agent defaults awaiting that look.

## Summary
Keep the night dark and country-dark; add small lights on houses only; stop the clouds being brighter than the sky.

## Description
Sources: the art-pass artifact [link removed] and owed card artpass-5k (25, 27, 28, E); .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets) [night-dark].

27 night clouds: "agree theyre just way brighter than the sky esp right over the player. Is something lighting them?" Find the cause (cloud material lit by the sun/moon light, or fog colour) and tie to the sky night value.
E: "We could potentially add small nightlights to POIs (houses, though, not fruit stands or the firewood vendor) but the point is for it to be dark and you're out in the country. largely keep it dark."
25 taillight pool: "keep this i like it and that's what it actually looks like when its dark af outside." No change.
28 tunnels: the brightness swing is the auto exposure, a feature the owner likes. No change (DEC-748).
[night-dark] "Night looks black and no headlight beam shows; no key for lights is named" (10 runs): partly the capture; owner look in the real game needed, and name the lights key if there is one.

## Tracker
- [x] Night clouds no brighter than the sky (cause found): they were lit on the land's eye, the night sky is drawn far lower
- [x] Small night lights on house POIs only: a porch lamp on every trailer home, dusk to dawn
- [ ] Owner look at the before/after pictures (test/feat419-shots.mjs)
- [x] Mom's porch light: one real light, at night, when she expects the player (DEC-844)
- [ ] Headlight/lights key check at night in the real game (owner look)

## Decisions
- 2026-12-17, owner: Keep the night dark; keep the taillight pool; auto exposure stays (DEC-748).
- 2026-12-23, owner: Mom's house gets a real porch light, on when she knows the player will be around (DEC-844).

## Links
the art-pass artifact [link removed] and owed card artpass-5k

## Files
src/sky*.js · src/clouds*.js · src/poi*.js · src/lighting*.js

## Log
- 2026-12-17 (lane f419): CAUSE: the clouds' Lambert material takes the scene's sun/moon + hemisphere lights, which carry the LAND's eye (it levels off after dark); the night sky is drawn at its own far lower level, so an overhead cloud read ~75× the zenith (new moon) to ~200× (full), unfaded overhead. FIX: SkySystem.cloudLight scales the cloud albedo (a uniform, no recompile) from sunset to DARK_EL so the underside displays at `cloudNight` 0.8 × the zenith; day untouched (probe test/feat419-cloud-night.mjs). Porch lamp: shared emissive box on trailerHomeA (`porchLamp` in data/prop-models.js), on the shops' dusk-to-dawn clock; RVs, farms, stalls none. No new lights or programs.
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-17 owner (DEC-760): dark clouds approved; the porch-lamp box did not read and is reverted (3d5e11d7); real point-source porch lights wait for FEAT-402's light pool. Bright interiors stay.
- 2026-12-21 — closed under ship mode (DEC-810): dark night clouds merged (7282d4df, DEC-760); cloudNight 0.8 and the porch lamp stand as final (rule 2).
- 2026-12-23 (lane PL, DEC-844): Mom's porch light. It is the pooled POI point light (`_poiLight`, FEAT-227), which now also goes to her porch: 14 cd, 8 m, `NIGHT_PARAMS.warm`, on a 0.7 m arm right of the door (`PORCH`, src/poi-night.js), with a three-box lamp in her trailer's own metal and curtain glass; no collider, no shadows. The scene has no more lights than before. On at night (19:00 to 07:00) on the firing day, for a job that ends, stops or is on offer there, or with the truck within 150 m (off past 156 m); the light itself is drawn within 200 m, and at the nearest lit place only. Rule: `porchOn`, gate poi-night. Pictures: `test/dec836-shots.mjs --only=porch`.
