---
id: FEAT-376
type: feature
status: closed
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 — "save the story logs with the save file … just one download at the end of a playthrough. I can always hit the save log button manually"
relates: DEC-659, DEC-481, DEC-392, src/run-log.js, src/main.js
---
lane: unplaced

# FEAT-376: The run log stays with the save; one download at the end of the run

## Next steps
Built; waits on the owner-run smoke (`node test/cdp-smoke.mjs`, step runlog).

## Summary
Save-and-exit no longer downloads; the log is kept with the run and the run's end downloads one whole file (DEC-659).

## Description
Today (DEC-481) save-and-exit downloads the log so far and clears the store, so a run arrives in pieces. Keep the parts in
IndexedDB keyed to the run across save-and-exit and resume; the run's end (every ending) downloads one file of the whole run;
"Save log now" still downloads on demand (and does NOT clear the store, so the end file stays whole). A new run with a
leftover store from an abandoned run: decide and say (download it first, or keep it under its own key).

## Tracker
- [x] Save-and-exit keeps the log; resume appends
- [x] One download at the run's end, whole run
- [x] Save log now never truncates the end file
- [x] Smoke updated (the endings step counts downloads)

## Files
`src/run-log.js` · `src/main.js` · `test/cdp-smoke.mjs`

## Log
- 2026-12-09: built on land/feat-376-run-log-with-save: save & exit downloads nothing; the save slot carries `runLog` (series key); resume appends; run-end buttons call saveNow(true) (whole run, clears the series); Save log now keeps it; an abandoned series stays under its own key (3 newest kept). Gate test/run-log.mjs + smoke step `runlog` extended (smoke not run: DEC-630).
- 2026-12-09: minted.
- 2026-12-09 (orchestrator): "keep playing" after an ending downloads the run so far and KEEPS the series (DEC-659: keep playing continues the playthrough; a player who then quits still has a file). Re-menu / re-end download and clear.
- 2026-12-09: LANDED on main (8002 rebuilt at eb0752f4). Main-check: gates green, pad-e2e ALL OK, smoke all steps but skipMenus after menuWin (BUG-319, separate).
