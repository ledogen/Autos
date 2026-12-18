---
id: DEC-767
status: standing
decided: 2026-12-18
area: ui
governs: FEAT-410, src/feedback-lines.js, tow bill, morning line, time skip, food rot warning
supersedes:
---

# DEC-767: Camp, sleep and crash feedback is plain System lines with numbers

**Ruling.** Owner, 2026-12-18 (card feat410-feedback-words): "Plain System lines with numbers (the lane writes them, I check)." The lane's exact lines, on the HUD alert strip, awaiting the owner's check:
- Tow: `Towed 1.2 mi · $13.20 · 40 min` (`free` for a free tow)
- Morning: `Slept 8h 00m · woke 6:30 am · rested` (the energy stage: rested / sleepy / tired / exhausted)
- Time skip of 2 h or more: `You spent the afternoon · 4h 39m passed` (morning / afternoon / evening / night, by the middle of the span)
- Food within 2 h of spoiling, once as it crosses: `<item name> spoils in 1h 30m`

**Why.** The tow, the night and the afternoon changed the wallet, the clock and the food in silence.

**Replaces.** Nothing.

**Source.** Owner card answer, 2026-12-18; the wording is an agent's (status draft until the owner approves it). Built by lane us1218 in src/feedback-lines.js.

**Approved.** Owner, chat 2026-12-18: "All good, land them".
