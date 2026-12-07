---
id: BUG-278
type: bug
status: closed
severity: minor
opened: 2026-11-28
source: owner, tracker inbox 2026-11-28
relates: src/main.js (sleepiness eyelids), handbrake input
---
lane: unplaced

# BUG-278: Eyes stay closed when the handbrake is pulled while sleepy

## Next steps
Closed 2026-12-07: the owner drove the fix on main (card bug-drives-1201, "done", none listed as failing).

## Summary
Owner: "When you pull the handbrake up, when your eyes are closed due to being sleepy, it keeps your eyes closed."

## Tracker
- [x] The eyelids open again as normal with the handbrake up (code + test/day-clock.mjs §9; owner look pending)

## Log
- 2026-11-28 — minted from the inbox note.
- 2026-11-28 — lane u: cause = the handbrake latch holds the day clock, main.js skipped DaySystem.update(), the only thing that advanced a blink envelope, so a lid caught mid-blink froze. Fix: DaySystem.finishBlink(dt), called on every held step. Gate day-clock green; other gates NOT RUN (bench).
- 2026-12-01 — reconciled against main: 4544f9e9 is on main.
- 2026-12-07: owner drive on card bug-drives-1201: "done", nothing listed as still failing. Closed.
