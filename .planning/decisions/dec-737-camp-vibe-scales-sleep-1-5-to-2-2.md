---
id: DEC-737
status: superseded
decided: 2026-12-17
area: economy
governs: src/day-params.js, src/day.js, sleepRateWorstH, sleepRateBestH, camp vibe, sleep recovery, test/day-clock.mjs
supersedes:
---

# DEC-737: Camp vibe scales the sleep rate from 1.5 to 2.2 h/h

**Ruling.** Owner, inbox 2026-12-17: "camp quality (vibe) should scale rest from 1.5-2.2 instead of 1.8"

So: sleepRateWorstH 1.5, sleepRateBestH 2.2 (was 4/3 and 8/3, the 2026-07-30 arithmetic). Gear `rest` still multiplies on top,
×(1 + rest). With no gear an average site (vibe 0.5) gives 1.85 h/h, so 8 h buys 14.8 h of the 16 h tank (was exactly full); full
from empty takes 7.3 h at the best site, 10.7 h at the worst.

**Why.** The owner's tuning call on how much the camp's quality matters to a night's rest.

**Replaces.** The 07-30 sleep arithmetic (no record of its own; it lived in src/day-params.js's comment): best = 2× worst, average = full in 8 h.

**Source.** Owner inbox note 20261217085703-uran. The "So" paragraph is the orchestrator's arithmetic; the note's "1.8" matches no
value in the code and is read as what a typical site gives today.
