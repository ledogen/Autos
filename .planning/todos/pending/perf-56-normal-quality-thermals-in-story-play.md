---
id: PERF-56
type: perf
status: open
severity: major
opened: 2026-11-28
source: owner, tracker inbox 2026-11-28
relates: test/playtest-bench.mjs, .planning/perf/history.jsonl, PERF-41 (1b4cfd7c)
---
lane: unplaced

# PERF-56: Perf regression on main: Normal quality thermals in story play

## Next steps
A/B bench main against the PERF-41 build (1b4cfd7c, 11-13, the owner was satisfied) with `--b`, Normal quality, `--fake-audio`. Compare GPU active cycles and main-thread retired instructions, and per-second spikes. Then bisect the landings between the two.

## Summary
Owner: "there's currently a performance regression on main. on normal quality it is thermalling during story play. compare to an old build particularly after we did some performance work and i was satisfied with the improvements if possible"

## Tracker
- [ ] A/B numbers main vs 1b4cfd7c on Normal
- [ ] The commit(s) that cost the most named
- [ ] Fix or an owner card with the trade

## Log
- 2026-11-28 — minted from the inbox note.
