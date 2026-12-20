---
id: DEC-759
status: standing
decided: 2026-12-17
area: perf
governs: PERF-59, src/sky.js, src/main.js, fog, fog curve, fogDensity, fogNear, far ring, canopy shell, far billboards
supersedes:
---

# DEC-759: Fog thin near the player, ramping up fast from where the far ring starts

**Ruling.** Owner, card perf59-far-forest-look, 2026-12-17: "maybe we experiment with lowering the fog and allowing the edge to be
seen. Maybe just distributing the fog more densely near the edges and more sparsely near the player would give me what I want.
I do think fog helps sell the canopy shell in the far ring, and I think it hides the transition from canopy shell to billboard
quite well. I just think it adds an ugly tint and desaturation to everything that should be eye candy ... thin near the player out
until about where the far ring starts, and then it ramps up in fogginess out there a little bit more quickly."

So: the near haze thins (per tier, `fogNear` in main.js's QUALITY_PRESETS), and the edge term ramps from the far ring's inner edge
to full where the far trees end, so the canopy shell and the billboard → shell hand-off stay fogged about as before. The far ring's
reach (where the fog closes) does not change.

**Why.** The haze tinted and desaturated the near world that should read as eye candy; the fog earns its keep only out at the far
ring, where it sells the canopy shell and hides the hand-off.

**Replaces.** Nothing standing (the edge ramp's 0.4 r start was a round-2 tuning, not a record).

**Source.** Card perf59-far-forest-look, 2026-12-17, owner's note. The ruling quotes the owner; the "So:" paragraph is the lane's
reading of it.
