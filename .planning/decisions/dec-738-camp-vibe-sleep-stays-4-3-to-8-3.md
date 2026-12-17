---
id: DEC-738
status: standing
decided: 2026-12-17
area: economy
governs: src/day-params.js, src/day.js, sleepRateWorstH, sleepRateBestH, camp vibe, sleep recovery, test/day-clock.mjs
supersedes: DEC-737
---

# DEC-738: Camp vibe scales the sleep rate from 1.33 to 2.67 h/h (the 07-30 arithmetic stands)

**Ruling.** Owner, chat 2026-12-17, after DEC-737 was built: "revert to vibe sleep rate from 1.33 to 2.67. thats the right range."

So: sleepRateWorstH 4/3, sleepRateBestH 8/3, as ratified 2026-07-30: best = 2× worst, an average site fills the tank from empty in 8 h.

**Why.** The owner's call: that is the right range.

**Replaces.** DEC-737 (1.5 to 2.2).

**Source.** Owner chat, 2026-12-17. Owner's words; the "So" line restates the code's own comment.
