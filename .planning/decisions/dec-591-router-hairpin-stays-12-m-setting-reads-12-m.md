---
id: DEC-591
status: standing
decided: 2026-12-02
area: roads
governs: BUG-290, src/corridor-router.js, data/ranger.js, src/debug.js, roadMinTurnRadius, hairpin radius
supersedes:
---

# DEC-591: The road router keeps its 12 m hairpins; the setting is corrected to read 12 m

**Ruling.** The owner, on card `bug290-router-ignores-min-radius`, 2026-12-02, chose "Keep 12 m hairpins as built; correct the docs and the setting's label", with the note: "fix the setting too and make it read 12m. I'm hesitant to reduce this because I think it will make connectivity go down".

Read as: no world change. The `roadMinTurnRadius` value, its doc comment and its debug label are corrected so they say 12 m and match what the router does.

**Why.** Widening hairpins from 12 m to 15 m could cost road connectivity, which only goes up (feedback_connectivity_over_culling).

**Replaces.** The 15 m "feel pick" of 2026-06-16, as the value the setting shows. No standing record held it.

**Source.** Owed card `bug290-router-ignores-min-radius`, answered 2026-12-02.
