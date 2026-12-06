---
id: FEAT-366
type: feature
status: open
severity: minor
opened: 2026-12-06
source: owner, 2026-12-06 (tracker inbox) — "When you click on a mission in the scenarios page, it should take you to a mission option screen where you set the gearbox. There may be other settings, I can't think of any right now."
relates: FEAT-62, FEAT-156, FEAT-365, src/main.js, index.html
---
lane: Spare

# FEAT-366: Scenario options screen (gearbox)

## Next steps
Spare agent builds it on `land/feat-366-scenario-options` (cut from `land/feat-365-paper-menu`, so it lands right after FEAT-365). Owner: card `feat366-leaderboard-by-gearbox`.

## Summary
Clicking a scenario on the new-game page starts it at once, and the player cannot pick a gearbox there: the gearbox row
lives in `#su-run`, which scenarios mode hides. Timed scenarios (`_startScenario`) never fit a box at all (they drive
whatever is fitted); the paper scenario uses the saved `_settings.gearbox`. A click should open an options screen for
that scenario: its name and blurb, a gearbox row, start, back.

## Description
### Today (main 6aa0b889)
- `src/main.js` `_renderScenarioList`: each button calls `_startScenario(def)` or `_startPaperScenario(def)` on click.
- `SELECTORS.gearbox` is a plain `_settings` row (saved). `_fitGearbox(gearbox)` fits the box; `_startStory` takes a
  `gearbox` argument (the paper scenario passes `_settings.gearbox`); `_startScenario` never calls `_fitGearbox`.
- index.html: `#su-run` holds the world + truck rows (gearbox included) and is hidden off story/free roam.

### Build
- A scenario click opens an options view on the same setup page (a sub-state of scenarios mode, the way settings
  swaps pages): title = scenario name, its blurb and best time, a `gearbox` selector row (reuse `SELECTORS.gearbox`
  and the existing `.mm-sel` rendering, no new selector type), `start`, `back` (back returns to the list).
- `start` runs the scenario with the chosen box: `_startScenario` fits it (`_fitGearbox`) before seating; the paper
  scenario already passes `_settings.gearbox`.
- Pad and keyboard: menu-nav must reach every row (start first, so "just press start" holds, owner 2026-10-21).
- The scenario restart (pause menu / result card) keeps the box it started with.
- Style: `.planning/research/UI-STYLE.md` and FEAT-365's paper menu (this branch sits on it).
- Smoke: `test/cdp-smoke.mjs` steps that start a scenario now pass through the options view; update them.
- The barrel cube (testing lab entry in the same list) is not a scenario: leave it starting directly.

## Tracker
- [ ] Clicking a scenario opens its options view (name, blurb, best, gearbox, start, back)
- [ ] Start fits the chosen gearbox for timed scenarios and the paper scenario
- [ ] Back returns to the scenario list; pad/keyboard reach every row
- [ ] Restart keeps the box
- [ ] Gates green; smoke steps updated (browser job run by the orchestrator)
- [ ] Owner look

## Open questions
- Leaderboard: one board per scenario with each time tagged by its gearbox (default, cheapest), or a separate board per
  gearbox? Card `feat366-leaderboard-by-gearbox`.
- Other settings on the screen: the owner could not think of any yet (2026-12-06). Add rows as they come.

## Files
`src/main.js` · `index.html` · `src/menu-nav.js` · `test/cdp-smoke.mjs`

## Log
- 2026-12-06: ticket from the owner's inbox note; built on top of FEAT-365 to avoid re-doing its menu CSS fold.
