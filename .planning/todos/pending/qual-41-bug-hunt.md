---
id: QUAL-41
type: quality
status: open
severity: minor
opened: 2026-12-10
source: owner chat 2026-12-10 (yes to a whole-repo correctness bug hunt)
relates: QUAL-40
---

# QUAL-41: whole-repo bug hunt — correctness bugs with evidence

## Next steps
- Six Opus hunters write `.planning/audits/QUAL-41/<slice>.md` (brief: BRIEF.md there); the orchestrator triages proven
  bugs into BUG tickets and lanes.

## Summary
QUAL-40 found bloat; this hunts wrong behaviour. Every finding carries a repro or an exact trace.

## Description
Slices: road · main+debug · world · game+UI · physics/vehicle/audio + data · save/load/run lifecycle across modules.

## Tracker
- [ ] six slice reports
- [ ] triage into BUG tickets

## Decisions

## Open questions

## Links
- QUAL-40

## Files
- .planning/audits/QUAL-41/

## Log
- 2026-12-10: minted; hunters started.
- 2026-12-10 night: all six in. Proven: road 0; main 5 (MAIN-01 rock slides never cleared, -02 menu seat leaks via lab, -03 lab spawn survives reseed, -04 debug seed field stale, -05 latent); world 1 (WORLD-01 pad under a stream keeps the old ribbon: regression from f2b66c70); game 3 (GAME-01 doze vignette, -02 pickup overfills, -03 card pay a cent low); physics 3 (PHYS-01 debris under two wheels double-counts its movement: FEEL, owner card qual41-phys01; -02 autopilot delay buffer not reset; -03 driver seed = route's stream); lifecycle 7 (LIFE-01 tutorial hop loses wallet/bag, -02 boss win twice after reload, -03 boss world outlives its run, -04 run-log prune can drop the saved series, -05 tutorial hop splits the log, -06 crash-beat exit skips the log, -07 latent park time). Routing: batch 1 lane (land/qual-41-fixes-1) = WORLD-01, MAIN-01..04, GAME-01, GAME-03; BUG-324 lane takes PHYS-02/03; batch 2 after batch 1 lands = LIFE-01..06 + GAME-02.
- 2026-12-11 batch 2 (land/qual-41-fixes-2): GAME-02 752b9d38, LIFE-04 cbce962e, LIFE-01 c7fc3dc2, -02 6d41f0a7, -03 e54e56b3,
  -05 3c60972b, -06 957c359b; LIFE-07 skipped (latent). Checks: world-items 3c, run-log §6, new gate run-lifecycle (main.js source,
  each check seen failing first). main.js changes need the smoke + a manual look (orchestrator).
