---
id: DEC-736
status: standing
decided: 2026-12-17
area: world
governs: FEAT-402, FEAT-180, src/main.js, src/sky.js, src/vehicle-model.js, src/campfire.js, lighting, point lights, reflections, ambient occlusion, IBL, WebGPU, renderer, post-processing
supersedes:
---

# DEC-736: Investigate the lighting system's missing features (paper first), alongside the LOD work

**Ruling.** Owner, chat 2026-12-17: "i feel like the visual style is limited by our current lighting system i think the game has a
beautiful simple aesthetic but being limited in the number of point sources we can have, as well as presumably things like dynamic
reflections, reflections in general even if driven by a image field, lack of inbuilt ambient occlusion, missing modern features in
general. Is it worth trying to build each of these features brick by brick? Or is there an easy/elegant solution?" Then, after the
orchestrator's first answer (brick by brick: IBL from the sky cube, baked AO, a fixed light pool, screen-space effects on High/Ultra
later; WebGPURenderer as the big switch): "yep fire up a lighting improvement investigation alongside the draw distance and lod one".

**Why.** The owner reads the lighting, not the art style, as what limits the look.

**Replaces.** Nothing. DEC-729 (a small cost for a big gain) and DEC-733 (Normal's cost nearer Low than High; "anybody should be able
to play") bound it. FEAT-180 (the time-of-day / sky look) stays its own ticket.

**Source.** Owner chat, 2026-12-17. Owner's words; the parenthesis summarises the orchestrator's answer.
