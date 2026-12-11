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
