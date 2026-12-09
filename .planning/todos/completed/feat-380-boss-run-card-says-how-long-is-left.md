---
id: FEAT-380
type: feature
status: closed
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 chat — "I had no idea how much time I had left at the end of that mission. I never saw a timer or anything. I think we should just put some sort of reminder in the mission card."
relates: FEAT-326, DEC-511, BUG-316, src/job-card.js, src/main.js
---
lane: unplaced

# FEAT-380: The final mission's card says how long is left

## Next steps
Queued in the main.js lane. First find what limits the blasting run (a deadline hour, a start window, a par?) and where the
mission card is drawn while it runs.

## Summary
On the final mission (the blasting run, FEAT-326) the owner never saw how much time was left. Put a reminder on the mission
card: the time it is due (and/or time left), in the same words other jobs use for due (`formatDue`), shown while the run is on.

## Tracker
- [x] The limit found and named (deadline 21:18, DEC-527; the only readout was the 90 s countdown, DEC-528)
- [x] The running mission card shows it: a "Due" row, "Day N, 9:18 pm" (formatDue), until the 90 s Clock row replaces it [DEFAULT words]
- [ ] Smoke/pad check that the line is visible on the boss run

## Files
`src/job-card.js` · `src/main.js`

## Log
- 2026-12-09: minted from chat (the owner's final-mission run, seed 2549792254: difficulty "felt pretty good").
- 2026-12-09: built (land/feat-380-boss-time-left): _bossRows() in main.js adds `Due` = formatDue(deadlineH) while left > 90 s. Smoke box not run (DEC-630); orchestrator to eyeball on a boss run.
- 2026-12-09: LANDED on main (8002 rebuilt at eb0752f4). Main-check: gates green, pad-e2e ALL OK, smoke all steps but skipMenus after menuWin (BUG-319, separate).
