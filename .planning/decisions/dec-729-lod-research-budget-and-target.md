---
id: DEC-729
status: standing
decided: 2026-12-15
area: perf
governs: PERF-59, FEAT-188, FEAT-180, src/terrain.js, src/terrain-bake.js, sky.js, fog, billboards, impostors, view distance, quality tiers
supersedes:
---

# DEC-729: The LOD investigation: a small cost for a big gain, the Air holds High, paper first, fog in scope

**Ruling.** Owner, chat 2026-12-15, answering the orchestrator's four questions on the PERF-59 LOD research brief:
1. Budget: "Small cost ok for big gain. Goal is to keep it where it is. Ideally impostors look so good we can use them closer to
   the player and regain some performance."
2. Target machine: "Ideally the air should hold 'high' graphics. It mostly does right now."
3. "Paper first" (a research deep dive with estimates before any prototype; prototype only the options the owner shortlists).
4. Fog in scope: "yes" (replacing the flat teal fog wall with sky-tinted, height-thinning distance haze is part of the study).

**Why.** The owner wants a strategic LOD system that maximises view distance (priority: Normal and Low) and visual fidelity
without raising frame cost; impostors that hold up closer in could pay for the extra distance.

**Replaces.** Nothing. DEC-726's A → C → B → D order stands; this study may propose changing it, which is the owner's call.

**Source.** Owner chat, 2026-12-15. Owner's words; the glosses in brackets are the agent's.
