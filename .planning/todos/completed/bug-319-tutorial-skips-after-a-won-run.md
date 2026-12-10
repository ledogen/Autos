---
id: BUG-319
type: bug
status: closed
severity: major
opened: 2026-12-09
source: orchestrator, 2026-12-09 — found by the smoke (step skipMenus after the new menuWin step)
relates: BUG-318, FEAT-184, DEC-354, FEAT-326, FEAT-376, src/main.js
---
lane: unplaced

# BUG-319: After a won run, a new tutorial skips straight to free play

## Next steps
Fix on `land/bug-319-tutorial-after-win`; the orchestrator runs `SMOKE_STEPS=boot,menuWin,skipMenus node test/cdp-smoke.mjs`, then the full smoke.

## Summary
After a won run (the boss complete), back at the menu, a new game on the tutorial seed (2557780911) goes live with the
tutorial in phase 'free' at 07:00 on day 0: no firing, no mom's call (DEC-354). `__tutorial().phase` is 'free' when the firing
flag is unset, or 'skipped'/'morning' is set, or offerBoard is null (main.js `_firingDay`, ~5152). So a dialogue flag or a run
system from the won run leaks into the next, or one is not rebuilt.

## Description
Repro (browser, orchestrator runs it): `SMOKE_STEPS=boot,menuWin,skipMenus node test/cdp-smoke.mjs` fails at skipMenus case
'pump': "play" did not open on mom's call. `SMOKE_STEPS=boot,skipMenus` passes (every case). The full smoke fails the same
way. menuWin: a story run on seed 6, `__bossLoad`, `__bossComplete`, end the run to the menu world, check the kit, start the
next game. Not known whether it predates tonight's merges (the menuWin step is new): candidates BUG-318 take 2 (the menu
seat), FEAT-376 (re-menu/re-end handlers), FEAT-326's win path.

## Tracker
- [x] Cause found: no run state survives the win. menuWin leaves the page on the pinned menu (plain URL); boot's `?nomenu=1&seed=6` is not pinned
- [x] Fixed at the root (`_isWorldLoaded`, main.js), not in the test
- [ ] `SMOKE_STEPS=boot,menuWin,skipMenus` and the full smoke green

## Files
`src/main.js` · `src/story.js` · `src/dialogue.js`

## Log
- 2026-12-09: minted; reproduced 3 times (full smoke ×2, boot+menuWin+skipMenus ×2). Failure snapshot wip/smoke/fail-skipMenus-*.
- 2026-12-09 (lane): cause. Pinned menu: `_showMainMenu` reseeds to the menu seed (worldSeed/_seedString move at once, the
  rebuild is debounced). skipMenus starts the SAME tutorial seed at once; `_isWorldLoaded` read only `_builtWorldKey` (still the
  tutorial's) → no reseed → the run went live on the menu world under the menu seed, and "play" took DEC-157's other-seed path
  (exit + load the tutorial seed: offerBoard null → phase 'free'). The 'clean' case passed (different seed before it). Fix:
  loaded also requires `parseWorldSeed(s) === worldSeed`. Browser repro not yet re-run.
- 2026-12-09: LANDED cd28252b (fix 6981936f): `_isWorldLoaded` also requires the seed asked for to be the live worldSeed; the pinned menu reseeds at once but rebuilds 150 ms later, so a same-seed restart in that window went live on the menu world. Main-check: 12 gates green, smoke PASS 49 steps, pad-e2e ALL OK. 8002 rebuilt.
