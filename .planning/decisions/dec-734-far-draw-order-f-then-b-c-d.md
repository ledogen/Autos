---
id: DEC-734
status: standing
decided: 2026-12-16
area: perf
governs: PERF-59, FEAT-188, src/terrain-far.js, src/terrain.js, far forest, far terrain, view distance, fog
supersedes: DEC-732
---

# DEC-734: Far draw order: finish the far forest (F) now, then B → C → D

**Ruling.** Owner, chat 2026-12-16, asked to settle the LOD dive's order answer ("A′ → B → F → C → D") against DEC-732 (far forest
next): "finish f now. it looks great on 3774 currently"

So the order is A (built) → A′ → F (the far forest, being built) → B (nested rings + height fog) → C (ridge bands) → D (far roads), E optional.
DEC-732's substance stands: trees reach about as far as the terrain is drawn; POIs and roads still end at the built edge.

**Why.** F is under way and is what fixes the bare far ring; the rest of the dive's order is the owner's pick.

**Replaces.** DEC-732's order (C → B → D after F) with the dive's (B → C → D).

**Source.** Owner chat, 2026-12-16, and dive PERF-59-lod-strategy's `order` answer. The "So" paragraph is the orchestrator's reading.
