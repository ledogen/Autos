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
On main since 2026-12-01 (night train, then the seed-set savings 5549ae63): the suite is 204 gates, full verdict 203/204 with `road-clearance` the one expected red. `story-poi` stays on seed 6 (reason in the Log and atop the gate); the boxes below.

## Summary
The audit measured the suite at about 7,190 gate-s / 1,113 s wall (the 11-29 log's 32,154 / 4,233 was a sleeping Mac).
The owner approved every proposal on 11-30; details and measurements are in `wip/audit/gates-audit.md` (main checkout).

## Description
**Assists finding (drive-ai-manual).** The "assist" in BUG-240's drive is the clutch assistant (`src/clutch-assist.js`). Another
gate tests it ON: `manual-gearbox.mjs` section 10 (full physics: launch from idle, no-pedal upshifts to 5th, brake to a stop
still running, pedal overrides the assist), and pad-e2e toggles it in the browser. So the "manual, assist on" drive was dropped
(it read 50.6 / 50.6 km/h against assist off, again in the 11-30 baseline).

**Not cut: `paper-route.js → economy.js`.** That link is not a helper: `PaperRouteSystem` scores a round with the payout line
itself (`payoutFor`, `splitPayout`, `ECONOMY_PARAMS.k`). Cutting it means moving `ECONOMY_PARAMS` and the payout curve out of
economy.js (about 200 lines spread over the file, plus the module-header essay that documents them) or moving
`PaperRouteSystem` (760 lines) out of paper-route.js. Neither is the small mechanical move this ticket asked for. Cost of
leaving it: an economy.js edit still selects 58 gates (a colour edit no longer does: `ui-colors.js` selects 1).

**Proposal (not built): one shared seed set for the story-region gates.** The road battery's trick (one process, each world
built once, every gate reads it) works for any gates that build the SAME world. Candidates, today's seeds, in-suite seconds
(11-30 baseline, loaded machine):
- Seeds drawn at random, asserting a property any region must have: `poi-headroom` (2468999461, 2669965563; 96 s),
  `poi-driveway` (52458866, 1363945382, 3776948182; 90 s), `story-poi` (2987375593; 154 s), `camp-reach` (4194356868; 76 s).
  One set of 3 random seeds built once (story region as main.js builds it) would serve all four: 7 region builds → 3, about
  100 gate-s. Lost: 4 of today's 7 distinct worlds, i.e. less world variety per suite run, no lost reproducer.
- `route-houses` and `mailbox-census` (12 seeds each, 9 shared) build differently (spawn-centred vs origin r 2500); sharing
  needs one of them to change its build, which changes what it measures. Owner call; about 200 gate-s.
- Battery subsets: `vertical-curvature`, `road-pad-fill`, `connector-deck` build 5 / 3 / 3 battery windows; joining the
  shared runner saves those 11 builds (about 60 gate-s). Cheapest next step, no seed change at all.
- Keep their own seeds (each seed is a traced reproducer or holds a property the gate needs): `x-junction`, `tunnel-x-junction`,
  `self-crossing`, `bore-floor-clear`, `junction-bank-cliff`, `expedition-camp` (a kept and a moved camp), `region-pieces`
  (seeds that split), `seed-reroll` (refused seeds). Merging these loses the reproducer.

## Tracker
- [x] Longest gates first (runner records each gate's seconds, sorts the queue)
- [x] `src/main.js` out of the `extraDeps` of the seven gates that never read it
- [x] camp-sides 32 seeds to 10; mailbox-census rebuilds only the POIs; junction-bank-cliff pre-fix scan only near the owner's site; the duplicate registration removed; redundant `extraDeps` removed
- [x] drive-ai-manual split per seed; its "assist on" drive dropped ONLY if another gate tests the assists (owner: "is the only thing that tests assists the driving AI? if so keep") — manual-gearbox.mjs §10 does; dropped
- [ ] UI colour tables (`STAGE_COLOR`, `HUNGER_COLOR`, `RANK_COLOR`) out of the simulation modules; the four import links cut (poi.js→offer-board.js, paper-route.js→economy.js, damage.js→day.js, mission.js→day.js) — all but paper-route.js→economy.js (Description); also offer-board→day.js and offer-board→demolition.js (orchestrator, audit part 2)
- [x] The 9 road-battery windows built once and shared, results unchanged; then a proposal for a shared seed set across similar gates
- [x] Every `desc` one line (DEC-564)
- [x] Seed-set A (owner 11-30 yes): camp-reach + poi-headroom + poi-driveway in `test/story-region-gates.mjs` on `STORY_SEEDS` (3 pinned, `test/lib/story-region.mjs`); story-poi NOT joined (Log 12-01)
- [x] Seed-set B (owner 11-30 yes): vertical-curvature, road-pad-fill, connector-deck joined `road-battery-gates.mjs`
- [ ] shop-stock smaller samples: NOT ruled by the owner, leave

## Decisions
- Owner 2026-11-30: "move the color tables out and cut import links"; "implement all safe savings"; "build the same 9 windows once and keep them as long as the result is unchanged. be prepared to drop if we end up switching seeds for those tests (likely for one or two but not for all) if we can further condense to a shared set of seeds for other tests with similar quality results that could be a good idea too."; assists: keep both drives if the driving AI gate is the only test of the assists; DEC-564 (descriptions); DEC-565 (8 processes).

## Log
- 2026-11-30 — minted by the orchestrator from the audit and the owner's rulings.
- 2026-11-30 — built on land/infra-19-gate-savings (ebfa106a..). Full suite, both runs awake (pmset: no sleep), machine shared with
  another lane: before 9 625 gate-s / 1 544 s wall, after 8 513 / 1 136 (205/206, only red = road-clearance inside
  road-battery-gates, output identical to before: BUG-274). Fingerprints world + physics identical across the src moves.
  Unverified: cdp-smoke / pad-e2e (main after the merge). paper-route.js → economy.js not cut (Description).
- 2026-11-30 — owner: seed-set proposal A and B yes, C no, D leave.
- 2026-12-01 — parts A and B built on infra/19-seed-set. B as written. A differs from the proposal: (1) story-poi is NOT a random-seed
  gate: it builds ONE world, seed 6 (`SEED = 6`, r 2200, no validateArea), and 2987375593 is only a comment; left alone. (2) poi-headroom's
  two seeds are the census's thinnest margins and its header demands fixed seeds (orchestrator 11-07), DEC-059 forbids a standing set
  but gates here are pinned, so the shared set is PINNED not re-drawn: 2468999461, 2669965563 (thin) + 4194356868 (camp-reach's);
  lost: driveway's 3 drawn seeds, camp-reach's seeds 1 and 6.
- 2026-12-01 — orchestrator: seed-set savings landed on main 5549ae63; suite 204 gates.
- 2026-12-01: story-poi re-checked and kept on seed 6, on purpose: it builds one world its own way (RoadSystem + terrain + water at r 2200, no validateArea), not through `test/lib/story-region.mjs`, and runs five checks off that one build; moving it means a rewrite onto the shared builder and 3x its 154 s. Reason added as a comment atop `test/story-poi.mjs`.
