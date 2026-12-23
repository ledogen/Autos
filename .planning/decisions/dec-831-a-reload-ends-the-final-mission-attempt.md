---
id: DEC-831
status: standing
decided: 2026-12-22
area: story
governs: FEAT-326, src/main.js, src/boss-slide.js, src/save.js, the final mission, save
supersedes:
---

# DEC-831: A reload during the final mission ends the attempt, aloud

**Ruling.** The orchestrator offered two fixes for a reload (a closed tab, a refresh or a crash, then Continue) during the final mission: a small one, where the attempt ends as a failed one does and the player is told, and a full one, where the attempt is restored at the last slide. Owner, chat 2026-12-22: "small fix for reload", then, after the full fix was explained: "keep the simple fix for the slides it prevents save scumming. i think it fits".

So an attempt is never restored. On Continue it ends as a failed attempt ends: the player is told and the truck is at the camp.

**Why.** A restored attempt lets a player close the game to retry a slide. DEC-056 gives the same reason for one save slot.

**Replaces.** Nothing. Before this the attempt was dropped with no message (audit A3, finding F5).

**Source.** Owner chat, 2026-12-22.
