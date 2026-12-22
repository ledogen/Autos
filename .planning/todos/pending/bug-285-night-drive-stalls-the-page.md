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
Not reproduced (12 night sessions, 0 stalls, see the Log). The worktrees `CarGame-bug285` and `CarGame-bug285-old` and `wip/bug-285/` (q.log, short.sh) no longer exist (checked 2026-12-01), so the 8-session log cannot be read now. To try again, rebuild 960ea49d in a new worktree and write a new short-session script.
Lead: night-a3's timing (born 19:41:32, failed 19:44:01, boot ~28 s + the 120 s timeout) puts the hang in the first
~2 s of the drive, right after the bench's hour push (lamps on, ~10 new programs: 445 -> 455 in o2). Main's world for this
seed changed with BUG-258 (ridge rounding): reproduce on 960ea49d, which drives the same route as the failures.

## Summary
Seen only on main, only at night, in the PERF-56 benchmark. Seed 759313244 at 21:00: in 2 of 3 full sessions the page
stopped answering for 120 s mid-drive (the bench's connection to Chrome timed out). Seed 1768572700 at 21:00: 4–5 s at
14–21 fps while parked, with low main-thread time and samples of 1 draw call (the lamp sweep's 1-pixel warm-up draws).
The reference build 1b4cfd7c ran the first seed at night once, clean. A third run on main did not reproduce it.

## Tracker
- [ ] Stall reproduced with the freeze probe; stack recorded here (0 of 4 full sessions so far)
- [ ] Root cause fixed
- [ ] Three night sessions on seed 759313244 run clean

## Links
PERF-56 (evidence in `wip/perf-56/`, night1 and night-a3* runs).

## Log
- 2026-11-28 — minted by the orchestrator from PERF-56's open question.
- 2026-11-29 — lane p: 4 full night sessions, no stall, no parked dip: main 0e40c7d6 seed 759313244 x2, old build 960ea49d
  seed 759313244 x1 and seed 1768572700 x1 (--profile). The "1 draw call" samples are the exposure meter / map-open renders
  (bench reads renderer.info after the LAST render), not the lamp sweep. Bench samples now carry `progs` (program count).
  Short-session loop on 960ea49d still running at handback: wip/bug-285/q.log. No src change.
- 2026-11-29 — orchestrator: the 8 short night sessions on 960ea49d (seed 759313244) also ran clean, so 12 sessions with no stall. The original stalls came during PERF-56's back-to-back soak on a hot machine (thermal level 2); untested as a condition. Left open, not reproduced; rerun with `wip/bug-285/short.sh` (CarGame-bug285) if it is seen again.
- 2026-12-01 — reconciled against main: the worktrees and wip/bug-285/ are gone from disk; no src fix exists for this ticket on main or on any branch.
- 2026-12-21 — cut to Later under ship mode (DEC-810 rule 5): night stall not reproduced in 12 sessions; reopen if autoplay hits it.
