---
id: INFRA-19
type: infra
status: open
severity: minor
opened: 2026-11-30
source: gate-suite audit 2026-11-30 (wip/audit/gates-audit.md), owner rulings in chat 2026-11-30
relates: test/run-all.mjs, test/gates.mjs, DEC-564, DEC-565, src/day.js, src/economy.js, src/offer-board.js, src/poi.js
---
lane: engine & world

# INFRA-19: Gate suite savings from the 11-30 audit

## Next steps
Build on a branch in the order of the Tracker. Proof for the src-touching parts: full suite, result unchanged.

## Summary
The audit measured the suite at about 7,190 gate-s / 1,113 s wall (the 11-29 log's 32,154 / 4,233 was a sleeping Mac).
The owner approved every proposal on 11-30; details and measurements are in `wip/audit/gates-audit.md` (main checkout).

## Tracker
- [ ] Longest gates first (runner records each gate's seconds, sorts the queue)
- [ ] `src/main.js` out of the `extraDeps` of the seven gates that never read it
- [ ] camp-sides 32 seeds to 10; mailbox-census rebuilds only the POIs; junction-bank-cliff pre-fix scan only near the owner's site; the duplicate registration removed; redundant `extraDeps` removed
- [ ] drive-ai-manual split per seed; its "assist on" drive dropped ONLY if another gate tests the assists (owner: "is the only thing that tests assists the driving AI? if so keep")
- [ ] UI colour tables (`STAGE_COLOR`, `HUNGER_COLOR`, `RANK_COLOR`) out of the simulation modules; the four import links cut (poi.js→offer-board.js, paper-route.js→economy.js, damage.js→day.js, mission.js→day.js)
- [ ] The 9 road-battery windows built once and shared, results unchanged; then a proposal for a shared seed set across similar gates
- [ ] Every `desc` one line (DEC-564)
- [ ] shop-stock smaller samples: NOT ruled by the owner, leave

## Decisions
- Owner 2026-11-30: "move the color tables out and cut import links"; "implement all safe savings"; "build the same 9 windows once and keep them as long as the result is unchanged. be prepared to drop if we end up switching seeds for those tests (likely for one or two but not for all) if we can further condense to a shared set of seeds for other tests with similar quality results that could be a good idea too."; assists: keep both drives if the driving AI gate is the only test of the assists; DEC-564 (descriptions); DEC-565 (8 processes).

## Log
- 2026-11-30 — minted by the orchestrator from the audit and the owner's rulings.
