---
id: BUG-285
type: bug
status: open
severity: major
opened: 2026-11-28
source: PERF-56 bench (lane agent), 2026-11-28
relates: PERF-56, _lampSweepStep in src/main.js, test/playtest-bench.mjs (freeze probe)
---
lane: unplaced

# BUG-285: A night drive can stall the page (120 s once, 4–5 s of 14–21 fps parked)

## Next steps
Reproduce with the bench's freeze probe to get the stuck JS stack:
`node test/playtest-bench.mjs --hour=21 --fake-audio` on seed 759313244 (quiet machine, ~7 min a session; it was 2 of 3
sessions). Then fix from the stack. Suspect to check first: the lamp sweep (`_lampSweepStep`).

## Summary
Seen only on main, only at night, in the PERF-56 benchmark. Seed 759313244 at 21:00: in 2 of 3 full sessions the page
stopped answering for 120 s mid-drive (the bench's connection to Chrome timed out). Seed 1768572700 at 21:00: 4–5 s at
14–21 fps while parked, with low main-thread time and samples of 1 draw call (the lamp sweep's 1-pixel warm-up draws).
The reference build 1b4cfd7c ran the first seed at night once, clean. A third run on main did not reproduce it.

## Tracker
- [ ] Stall reproduced with the freeze probe; stack recorded here
- [ ] Root cause fixed
- [ ] Three night sessions on seed 759313244 run clean

## Links
PERF-56 (evidence in `wip/perf-56/`, night1 and night-a3* runs).

## Log
- 2026-11-28 — minted by the orchestrator from PERF-56's open question.
