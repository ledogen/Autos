---
id: PERF-57
type: perf
status: open
severity: minor
opened: 2026-11-30
source: main-code audit 2026-11-30, owner: "bench the suspected wasted work"
relates: DEC-232, src/engine-audio.js, src/tire-audio.js, src/physics.js, src/main.js, src/rank-timer.js, test/playtest-bench.mjs
---
lane: engine & world

# PERF-57: Bench the audit's suspected wasted work

## Next steps
Needs a quiet machine: run after INFRA-19 and QUAL-37's gate runs, never beside them. Measure first, on main, each suspect in isolation (a trial patch on a branch, A-B-A-B with `test/playtest-bench.mjs --b`, `--fake-audio`). Report retired instructions and per-second spikes, not averages. No fix lands from this ticket without its number.

## Summary
Three suspects, all from reading only: (1) about 100 audio parameter writes per frame, mostly repeats; (2) 250 to 350 throwaway objects per physics step; (3) HUD work redone every frame (rank timer styles, job-promise rows, the offer card rebuilt 10 times a second while parked; note FEAT-342's branch rewrites the rank timer).

## Tracker
- [ ] A number for each suspect, or "not measurable"
- [ ] A recommendation per suspect for the owner

## Log
- 2026-11-30 — minted by the orchestrator.
