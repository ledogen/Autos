---
id: QUAL-38
type: quality
status: closed
severity: minor
opened: 2026-12-01
source: QUAL-37 (the split it deferred until FEAT-342 landed); planned by a read-only agent 2026-12-01
relates: QUAL-37, src/main.js, src/world-contacts.js, src/lab.js, test/cdp-smoke.mjs, .planning/research/LAYOUT.md
---
lane: unplaced

# QUAL-38: Split main.js in small behaviour-identical moves

## Next steps
Closed 2026-12-02: the owner chose steps 1 to 7, then stop and look (DEC-601). Steps 1 to 7 are on main. Step 8 and the story-run split are not done, on purpose.

## Summary
`src/main.js` is 12,575 lines and only the browser smoke covers it. Eight ordered extractions take out about 1,050
lines (8 %) with no behaviour change and add three headless gates. The remaining mass is the story-run code, which
shares about 40 run flags; splitting that is a separate, riskier call.

## Description
Measured at main 8fd4a0b0: 135 imports, 0 exports, 378 top-level functions (7,064 lines), about 5,500 lines of
load-time wiring, `loop()` 956 lines, 181 module `let`s, 67 `window.__*` handles (the smoke's surface). Coupling is per
function, not per cluster: 124 functions (1,300 lines) touch no module `let`; no range over 300 lines is free.

Shared state is passed the way `src/` already does it (`initDebug(params, callbacks)`, `initTutGate(_tutStep)`).
Anything rebuilt on reseed (roadSystem, terrainSystem, propSystem, missionSystem, offerBoard) is handed as a getter
(`() => roadSystem`), never the object: the variable is re-pointed on every rebuild. No new abstraction layers.

### Steps (line numbers at 8fd4a0b0; they shift about +10 after BUG-291)
1. Triangle contact `_triContacts`, `closestPointOnTriangle` (2380-2466) → exports in `src/world-contacts.js`. −85.
   Smoke `lab`. Gate `test/tri-contact.mjs` (face, edge, vertex, miss). Lowest risk.
2. Card HTML builders (`_familyDiamond`, `_jobBand`, `_expand`, `_jobCardHtml`, `_lineRows`, `_payRows`,
   `_expiredCard`, `_abandonedCard`, `_stampAccepted`, `_revealResult`, `_runEndWhy`, `_upgradeRows`) →
   `src/job-card.js`. −210. Smoke `story`, `demolition`, `offer`, `papers`, `campCard`, `expedition`, `endings`.
   Gate `test/job-card.mjs` (row order for a fixed card and payout).
3. Dialogue DOM (`_dlgSlide`, `_hideWords`, `_dlgShow`, `_dlgFill`, `_renderDialogue`, 4494-4593) →
   `src/dialogue-view.js`, `initDialogueView({…, setCardHold})`. −100. Smoke `opening`, `skipMenus`, `story`.
4. Freeze guard (PERF-33, 411-497) → `src/gen-hold.js`, a pure decision like `src/frame-cap.js`:
   `step(nowS, guardOn, readyAheadS) → {hold, warn}`. −60. Smoke `boot`, `drive`, `teleport`. Gate `test/gen-hold.mjs`
   (enter under 2 s, release at 3 s, give up at 8 s, 5 s cooldown; untested today). Medium risk: read in `loop()`.
5. HUD meters (8993-9224) → `src/run-hud.js`, nine private `let`s move with it. −230. Smoke `freshBar`, `cook`,
   `uibatch`, `uiscale`, `story`, `papers`. Medium risk: called per frame.
6. Scenario view → `src/scenario-view.js`. −120. Smoke `paperScenario`, `menuRace`.
7. Lab floor mesh (9575-9647) + `_renderLabUI` → the existing `src/lab.js`. −115. Smoke `lab`.
8. Optional: `?prof=1` / `?hitch` handles (2727-2856) → `src/dev-handles.js`. −130. NOT covered by the smoke; verify
   with one bench boot. Worth it only near the beta cut of dev tooling (DEC-563).

### Must not move
`loop()` and its order; `simTime`, `accumulator`, `currentTime`, `_simHeld`; the two top-level `await`s (2996, 9552)
and the statement order around them (BUG-231, smoke `menuRace`); every engine-seam line (`createPhysicsEngine`, all
`GROUP_*` uses: freight, lab colliders, barrel cube, kick ramp); `makeQueryContacts` wiring; construction of the
terrain / road / prop / water systems and `_rebuildFullNow`; `new MenuStage`; `window.__setGameMode` (DEC-044) and the
names and timing of the `window.__*` handles.

### Not in this ticket
The story-run code (4969-9554, about 4,500 lines, about 40 shared run flags). Splitting it needs one shared run-state
object first, a new pattern across code only the smoke covers. Revisit after step 7.

## Tracker
- [x] Step 1: triangle contact + gate
- [x] Step 2: card HTML + gate
- [x] Step 3: dialogue DOM
- [x] Step 4: freeze guard + gate
- [x] Step 5: HUD meters
- [x] Step 6: scenario view
- [x] Step 7: lab floor
- [x] Step 8 (optional): dev handles (not done: the owner stopped at step 7, DEC-601)
- [x] LAYOUT.md updated in every step's commit

## Decisions
- DEC-563: debug panel, lab, logger, profiler, autopilot keep shipping: move, never delete.
- DEC-044: `__setGameMode` stays the one mode seam. DEC-112: a split adds no probes. No record forbids the split.
- 2026-12-02, owner (card qual38-split-depth, DEC-601): "Steps 1 to 7, then stop and look (Recommended)".

## Open questions
- (answered, DEC-601) Steps 1 to 7 only.

## Log
- 2026-12-01 — orchestrator: minted from a read-only plan (no code changed).
- 2026-12-01 — step 1 (branch qual/38-step-1-tri-contact): `_triContacts` + `closestPointOnTriangle` moved verbatim to
  `src/world-contacts.js` exports (main.js −79 net); no main.js state needed passing. Gate `test/tri-contact.mjs` added.
- 2026-12-01 step 2 (branch qual/38-step-2-job-card): 10 of the 12 builders + `_esc` (the one-line escape `_expand` needs; exported and imported back) moved to `src/job-card.js`, -138 lines in main.js. `_payRows` (reads `economySystem`) and `_runEndWhy` (reads `damageModel`, `_recoveryState`, `runEconomy`) stayed. So `test/job-card.mjs` pins the card, abandoned, expired and line rows, not Base pay / Tip / deeds / Bonus. Browser smoke not run.
- 2026-12-01 step 3 (branch qual/38-step-3-dialogue-view): all five functions + `_dlg`, DLG_* constants, `_DLG_PAD_KEYS` moved verbatim to `src/dialogue-view.js` (main.js -121 net with imports); `initDialogueView({ dialogueSystem, damageScreen, inventoryScreen, setCardHold })` called right after `dialogueSystem` is built. Only `_renderDialogue` and `_dlgFill` are exported. Browser smoke not run.
- 2026-12-01 step 4 (branch qual/38-step-4-gen-hold): the hold/warn decision + its 5 timing constants moved to pure `src/gen-hold.js` (`createGenHold()` → `step(nowS, guardOn, readyAheadS)`, `readyAheadS` a lazy `lookS => s` so the world is queried on the same branches as before); main.js keeps `_groundReadyAt`, `_readyAheadS`, `_genHold`, `perfEvent`, the triangle, and the call site in `loop()`. Old vs new compared on 4,000,000 random steps: identical. Gate `test/gen-hold.mjs`. Browser smoke not run.
- 2026-12-01 step 5 (branch qual/38-step-5-run-hud): scrollers, energy/hunger, rank ticker, promise lines, `_jobBeat`, job-due text and their state moved verbatim to `src/run-hud.js` (`initRunHud`; getters for `missionSystem`/`_haul`); `_dueSuffix` stays (reads `_roamerHome`); `test/rank-timer.mjs` re-pointed to run-hud.js.
- 2026-12-01 step 6 (branch qual/38-steps-6-7): `_clearScenarioColumns`/`_buildScenarioColumns`/`_seatScenarioColumns`/`_syncScenarioColumns`, `_renderScenarioUI`, `_renderPaperScenarioCard` + the column state moved verbatim to `src/scenario-view.js` (main.js -125 net); `initScenarioView` called right after `_scnColMat` (which stays: it uses `_ringMat`, load-order sensitive); getters for `roadSystem`, `_paperScenario`, `_paperSizeIdx`; reads only. No gate re-pointed. Browser smoke not run.
- 2026-12-01 step 7 (branch qual/38-steps-6-7): lab floor (constants, shader material, `_gridGroundPlane`) and `_renderLabUI` moved verbatim to `src/lab.js` (main.js -122 net; `initLabUi({ getLabSystem })` right after `labSystem` is built; main.js still does `scene.add(_gridGroundPlane)` at the old spot). `enterLab`/`exitLab`, `_setWorldgenVisible`, the lab colliders stay (shared `let`s, engine seam); lab.js gains no `physics-engine.js` import. No gate re-pointed. Browser smoke not run.
- 2026-12-01 — orchestrator: steps 3 (3496b2fa), 4 (b5961fdd) and 5-7 landed; each stack smoked (cdp-smoke 44 steps, pad-e2e ALL OK) before its merge.
- 2026-12-02: RESOLVED. Steps 1 to 7 on main; the owner chose to stop there (DEC-601). Step 8 and the story-run split are not wanted now. Moved to completed/.
