---
id: FEAT-366
type: feature
status: closed
severity: minor
opened: 2026-12-06
source: owner, 2026-12-06 (tracker inbox) — "When you click on a mission in the scenarios page, it should take you to a mission option screen where you set the gearbox. There may be other settings, I can't think of any right now."
relates: FEAT-62, FEAT-156, FEAT-365, src/main.js, index.html
---
lane: Spare

# FEAT-366: Scenario options screen (gearbox)

## Next steps
Closed 2026-12-06: landed on main (merge 8ef4cc2a; main-check green at 305b3020). The owner's look: "Good: land it after the paper menu" (card feat366-customers-row-look).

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
- [x] Clicking a scenario opens its options view (name, blurb, best, gearbox, start, back)
- [x] Start fits the chosen gearbox for timed scenarios and the paper scenario
- [x] Back returns to the scenario list; pad/keyboard reach every row
- [ ] Restart keeps the box
- [x] The page shows the kept board (top 5: rank, time, auto/manual, date; paper: best per tier; empty says "no times yet")
- [x] Paper scenario: a `customers` row on the options page picks the tier; Larry's card shows no size picker; restart keeps it
- [ ] Gates green; smoke steps updated (browser job run by the orchestrator)
- [ ] Owner look

## Decisions
- Owner, 2026-12-06 (tracker inbox 08:29): "We can also add your high scores or best times to the scenario confirmation page, i.e. after you click on a scenario it takes you to a page where you can set settings and shows your high score. Eventually we can maybe add pictures or something else mission specific on this page." Built: the page shows the scenario's top 5 with gearbox tags (paper: best per tier) and date. Pictures not built.
- Owner, 2026-12-06 (card `feat366-options-page-look`, picked "notes"): "Looks good we should add Larry's customer account to the scenario option page". The orchestrator read "account" as speech-to-text for "count": the paper scenario's size (PAPER_PARAMS.tiers). Built as a `customers` selector row on the paper options page; Larry's card hides the size picker in a scenario (the smaller change; his briefing is untouched).
- DEC-644 (built default): one board per scenario, each time marked by its gearbox.

## Open questions
- Leaderboard: one board per scenario with each time tagged by its gearbox (default, cheapest), or a separate board per
  gearbox? Card `feat366-leaderboard-by-gearbox`.
- Pictures (or other mission-specific content) on this page: LATER, nothing built (owner, 2026-12-06).
- Other settings on the screen: the owner could not think of any yet (2026-12-06). Add rows as they come.

## Files
`src/main.js` · `index.html` · `src/menu-nav.js` · `test/cdp-smoke.mjs`

## Log
- 2026-12-06: ticket from the owner's inbox note; built on top of FEAT-365 to avoid re-doing its menu CSS fold.
- 2026-12-06 (s3): slice 2: options page lists the whole board (top 5 with gearbox and date; paper best per tier). bug306/feat365 shots read the list only before a click (data-opt is cleared on mode change), so unaffected. Next: browser job (cdp-smoke + shots), restart-keeps-box check, owner look.
- 2026-12-06 (s3): merged main (DEC-644). `customers` row (SELECTORS.customers, `_scnSize`) on the paper options page; `_startStory` seeds `_paperSizeIdx` from it, restart already reads the run's rung; `#pp-sizes` hidden under `_paperScenario`. cdp-smoke paperScenario now clicks the row once (7 customers, rung 1) and wants no picker. Browser job pending.
- 2026-12-06: landed with FEAT-365 and FEAT-363 (merges 664e94b7, 8ef4cc2a, 305b3020). FEAT-363's laps and layout rows moved from the scenario list onto this options page (circuits only, `show`), and the board follows them (`boardKey`). Main-check: gates 61/61, cdp-smoke 48 steps (the opening step flaked once, green alone), pad-e2e ALL OK.
