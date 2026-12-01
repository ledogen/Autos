---
id: QUAL-37
type: quality
status: open
severity: minor
opened: 2026-11-30
source: main-code audit 2026-11-30 (wip/audit/src-audit.md), owner rulings in chat 2026-11-30
relates: DEC-561, DEC-562, DEC-563, src/ambient-audio.js, src/physics-engine.js, src/corridor-router.js, data/offers.js, data/ranger.js, test/lib/road-headless.mjs
---
lane: engine & world

# QUAL-37: Clean-ups from the 11-30 code audit

## Next steps
Branch `land/qual-37-clean-ups` (worktree `CarGame-qual37`) holds every item below that is ticked: land it. Left open: the road parameter fallbacks + `TEST_PARAMS` (waits on the owner's card), the map `_paramSig` counter (skipped, see Log), and the FEAT-342 items.

## Summary
The owner approved the audit's safe clean-ups on 11-30. Evidence per item: `wip/audit/src-audit.md`, `road-terrain.md`, `physics-props.md` in the main checkout.

## Tracker
- [x] Dead code out: the unwired wet-ground sound, the three unused joint methods in the adapter, three unused imports in main.js
- [x] One router price list (`V2_COSTS` vs `roadV2`): `data/road-v2.js` is the one copy (RANGER_PARAMS.roadV2 is that object); fingerprint-world identical
- [x] `furniture` flag removed from offers (DEC-562)
- [x] Pad-fill ear-clip fallback: count how often it fires over the gate's seeds; cut it if never (owner: "if pad fill never fires we can cut it"): 0 of 897 pads over 33 seeds, cut; road-pad-fill now FAILS on a tripped guard
- [ ] Road parameter fallbacks that disagree with the data: build the headless `TEST_PARAMS` from the game's parameters, REPORT which gates move, before deleting any fallback (not explicitly ruled by the owner; report first)
- [x] Small safe one: debug.js `window.__*` globals through the callbacks object (`__syncChassisMass` stays: main.js's parts onChange calls it before the chassis exists)
- [ ] Small safe one: map `_paramSig` revision counter — SKIPPED: road/tunnel params change through several paths (road sliders, surface sliders, world presets), no single place to bump a counter
- [x] From audit part 2 (`wip/audit/src-audit-2.md`), safe (all but `MenuStage.isReady()`: test/bug60-rock-contact.mjs calls `window.__stage.isReady()`, so it stays): `BUILT_FAMILIES` always-true filter; five orphaned docblocks and five untrue comments; lookups that never succeed (`poiCubeSize`, `campRoadEdgeM`); dead `traitNames`; `MenuStage.isReady()`
- [x] From part 2, needs a gate run: camp.js `_P()` stops copying all 336 parameters on every cache miss (camp-reach passes an override through it); small duplicates in day.js / economy.js
- [ ] From part 2, waits for FEAT-342: presentation helpers out of simulation modules (`accuracyTier` colours, `campFastLine` HTML, the format* helpers), offer-board duplicates
- [x] Part 2 pick 1: retired pay-model derivations deleted from economy.js and paper-route.js (branch `land/econ-1130`)
- [x] Part 2 pick 2: the four rarity colours are tokens in UI-STYLE.md; `RARITY_COLOR` moved to `src/ui-colors.js` (branch `land/econ-1130`)
- [ ] NOT in this ticket: the instruments (DEC-561 keeps them), dev tooling (DEC-563), the main.js split (waits for FEAT-342 to land), speed fixes (PERF-57 benches first)

## Log
- 2026-11-30 — minted by the orchestrator from the audit and the owner's rulings.
- 2026-11-30 — audit part 2 in; its safe items added. Its two import cuts (offer-board.js→day.js, →demolition.js) went to INFRA-19. Owner calls carded: `audit2-picks`.
- 2026-11-30 — q37 lane, branch `land/qual-37-clean-ups` (610be1de..dd9cafb3, 12 commits): src+data+test 287 in / 616 out. Fingerprints world + physics identical to main. Pad fill: 0 earClip trips in 897 pads (gate seeds 3/6/7, three seed-6 windows, 30 random seeds), cut. Furniture: only test/fragile-cargo pinned it (removed); tracker Items data has no furniture key; `tools/dashboard/items-questions.js:190` still says "furniture-tagged items" (stale prose, owner's text, left). `npm run test:all`: 205/206, the one red is road-battery-gates → road-clearance only (known, BUG-274).
- 2026-11-30 — owner picks: road fallbacks = report first (point the gates at the game's values, show which gates move, delete nothing yet); audit part 2 = delete the retired pay-model derivations, add the rarity colours to the palette as they are.
- 2026-11-30 — econ lane, branch `land/econ-1130`: audit part 2 picks done. S-6 comment derivations gone (economy.js's went with the FEAT-343 tip rewrite, paper-route.js's header and PAPER_PARAMS block cut to one copy, 24 lines); rarity colours added to UI-STYLE.md §3 as `--rarity-*` (values unchanged), table moved from data/parts.js to src/ui-colors.js, imports in inventory-screen, service-screen, test/parts.mjs.
