---
id: DEC-769
status: standing
decided: 2026-12-18
area: world
governs: FEAT-418, src/terrain.js, src/terrain-texture.js, ground look, surface maps, terrainGroundLook, test/feat418-shots.mjs
supersedes:
---

# DEC-769: The ground gets the sharp (512 px) maps if they are truly free, else sharper maps only near the camera

**Ruling.** Owner, 2026-12-18 (owed card feat418-ground-look, pick "A combination", note): "i prefer sharp maps if theyre truly free. we could make them higher res in a 5m radius if not. i dont know what grass verdict you want from me. i wasnt able to evaluate bands because you gave me three pictures of the same hill. I want to see a meadow, an open field, and a mountain shooting up into the sky to evaluate if the colors look good."

**Why.** The close-up pixelation is the 256 px dirt and rock maps magnified next to the truck. Look 3 fixes it at the source, but "free" had only been argued (same taps), not measured at frame time.

**Replaces.** Nothing. Bands and the grass nudge stay open until the owner has seen the meadow, open-field and mountain sheet.

**Source.** Owner, owed card feat418-ground-look, 2026-12-18. Acted on by lane gl1218: test/feat418-cost.mjs measures "free", test/feat418-shots.mjs shoots the three views.
