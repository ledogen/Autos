---
id: DEC-872
status: standing
decided: 2026-12-24
area: ui
governs: FEAT-424, FEAT-435, DEC-821, FEAT-403, src/offer-board.js, src/job-card.js, src/map2d.js, src/main.js, offer card, map card, job box, pay range, fragile, haul
supersedes:
---

# DEC-872: The pay line reads the range alone, then "− damage" on a fragile job

**Ruling.** The range stands alone: "$6.45 – $12.90". It already holds the speed tip, so nothing beside it says so. A fragile job's range keeps
"− damage" on its right ("Fragile should say ... minus damage in line with the cost"). The same on the offer card, the map card, the job box and
its sheet, and the haul picker. The result card still breaks the pay into its parts: that is an account of what was earned. A demolition keeps one line under its range for its own rule: "+ base per target, clock starts at first hit". On the map card the money has its own line, the load above it.

**Why.** The two lines under the range did not read, and "+ speed tip" beside it read as money on top of the range.

**Replaces.** In part, DEC-821: "+ + speed" and "− − damage" underneath the range. The range itself stands (DEC-119).

**Source.** The owner's note, tracker inbox, 2026-12-24 (FEAT-424); the "As built" words are lane N1's, under DEC-810.

**Amended 2026-12-24** (FEAT-435), owner: "A pay range followed by plus speed tip implies that you get the base pay plus a speed tip but the range already covers the speed tip. Maybe we should get rid of the speed tip part, maybe we can put the guidance that driving quickly gets you more money elsewhere maybe just in the tutorial or something I don't know I don't like the way it looks and reads". It replaces his wording of earlier that day: "I think the pay range and then to the
right it says plus speed tip would be better." That speed pays is said in the tutorial, at mom's job card and in her call
(`data/dialogue.js` `tut-joboffer`, `tut-callrank`). [DEFAULT]: "− damage" stays, since his note names only the speed tip.
