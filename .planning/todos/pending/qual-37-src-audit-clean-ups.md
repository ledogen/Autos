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
After INFRA-19 lands (same files in places, and a faster suite to prove against). One branch, full-suite proof.

## Summary
The owner approved the audit's safe clean-ups on 11-30. Evidence per item: `wip/audit/src-audit.md`, `road-terrain.md`, `physics-props.md` in the main checkout.

## Tracker
- [ ] Dead code out: the unwired wet-ground sound, the three unused joint methods in the adapter, three unused imports in main.js
- [ ] One router price list (`V2_COSTS` vs `roadV2`)
- [ ] `furniture` flag removed from offers (DEC-562)
- [ ] Pad-fill ear-clip fallback: count how often it fires over the gate's seeds; cut it if never (owner: "if pad fill never fires we can cut it")
- [ ] Road parameter fallbacks that disagree with the data: build the headless `TEST_PARAMS` from the game's parameters, REPORT which gates move, before deleting any fallback (not explicitly ruled by the owner; report first)
- [ ] Small safe ones: map `_paramSig` revision counter, debug.js `window.__*` globals through the callbacks object
- [ ] From audit part 2 (`wip/audit/src-audit-2.md`), safe: `BUILT_FAMILIES` always-true filter; five orphaned docblocks and five untrue comments; lookups that never succeed (`poiCubeSize`, `campRoadEdgeM`); dead `traitNames`; `MenuStage.isReady()`
- [ ] From part 2, needs a gate run: camp.js `_P()` stops copying all 336 parameters on every cache miss (camp-reach passes an override through it); small duplicates in day.js / economy.js
- [ ] From part 2, waits for FEAT-342: presentation helpers out of simulation modules (`accuracyTier` colours, `campFastLine` HTML, the format* helpers), offer-board duplicates
- [ ] NOT in this ticket: the instruments (DEC-561 keeps them), dev tooling (DEC-563), the main.js split (waits for FEAT-342 to land), speed fixes (PERF-57 benches first)

## Log
- 2026-11-30 — minted by the orchestrator from the audit and the owner's rulings.
- 2026-11-30 — audit part 2 in; its safe items added. Its two import cuts (offer-board.js→day.js, →demolition.js) went to INFRA-19. Owner calls carded: `audit2-picks`.
