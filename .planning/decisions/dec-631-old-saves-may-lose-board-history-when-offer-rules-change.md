---
id: DEC-631
status: standing
decided: 2026-12-04
area: economy
governs: FEAT-358, src/save.js, data/offers.js, offer board, saves
supersedes:
---

# DEC-631: An old save may lose job-board history when the offer rules change

**Ruling.** The owner, card `feat358-old-saves-under-new-shop-rows`, 2026-12-04, picked: "Land it: an old save may lose some job-board history, that is fine".

**Why.** The board is rebuilt from the rules on load and the save's recorded actions are replayed onto it. A change to offer counts, locks or lives moves jobs between givers, so some old actions no longer match a job and are dropped (measured: 4 to 12 of 44 to 50 on six test saves). The game still loads and plays.

**Replaces.** Nothing. It sets the habit for later changes to `data/offers.js` rows: they land without a save migration. The load still logs the dropped count.

**Source.** Card `feat358-old-saves-under-new-shop-rows`, answered 2026-12-04.
