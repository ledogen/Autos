---
id: DEC-798
status: standing
decided: 2026-12-20
area: ui
governs: FEAT-411, FEAT-189, DEC-758, src/dyno.js, src/service-screen.js, dyno curve, shop
supersedes:
---

# DEC-798: The dyno chart gets thinner strokes and a plain key: before, after, power [max], torque [max]

**Ruling.** Owner, 2026-12-20, answering card feat411-truck-preview-look ("Good"): "Love the dino chart, but we need to reduce the line stroke a little bit and simplify the legend. It should just say before, after, power[max], and torque [max]. No need to mention the RPMs in the legend. Maybe all that data would be better represented by a chart or something, but I do want to see the curves there and the dotted versus dashed is perfect with two different colors for before and after. Just figure out the most professional way to display all that information in a chart.then reproduce it here."

Read as: curve strokes thinner (2.5 → 1.5 px); the key is a small dyno-sheet table, before / after columns (the two colours) by power / torque rows (the two line styles), each cell the peak figure in the game's units; no rpm in it. Dotted-versus-dashed and the two colours stay.

**Why.** The old legend was five lines of prose with peak rpm and redline text.

**Replaces.** The DEC-758 wording "now" / "with this part" for the legend labels (colours and plot unchanged).

**Source.** Owner, owed card feat411-truck-preview-look, 2026-12-20; built by lane f411d. The table layout is an agent's reading.
