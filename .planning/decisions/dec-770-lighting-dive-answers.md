---
id: DEC-770
status: superseded
decided: 2026-12-18
area: world
governs: FEAT-402, BUG-333, src/sky.js, src/props/prop-impostor.js, src/clouds.js, light probe, sky fill, sky reflections, metalness, light pool, contact shadow, post effects, WebGPURenderer, DEC-516, DEC-736, DEC-760
supersedes: 
---

# DEC-770: Lighting dive answers: sky probe, sky reflections, metal, own light pool, contact shadow; no post, no WebGPU

**Ruling.** Owner, deep dive FEAT-402-lighting, submitted 2026-12-18:
1. Fill: "build the sky fill as a light probe, with BUG-333 in the same change (recommended)".
2. Reflections: "sky reflections on the Standard materials, every tier (recommended: water and glass matter on Low too)".
3. Metal: "allow metal for chrome and bare steel now".
4. Lights: "build our own pool with a live count and a range test, after the sky bricks (recommended)".
5. AO: "keep DEC-516 for screen-space AO; add a contact shadow under the truck (recommended)", with the note: "no ssao,
   show me with/without contact shadow frames. skip sky valley occlusion for now".
6. Post: "no post effects now; revisit as an Ultra-only pack after the sky reflections land (recommended)", with the note:
   "no post effects for now. nno need to pursue for ultra for now".
7. WebGPU: "stay on WebGLRenderer; revisit when the triggers above are met (recommended)".
8. Order: "1 → 2 → 3, then 4 when a feature needs more lights (recommended)".

**Why.** The dive priced each brick on the Air: the probe and the contact shadow are near free, the sky reflections a few
percent, a light pool's cost scales with its slots, and the WebGPU move is a large migration with no look gain on its own.

**Replaces.** Nothing standing. DEC-516 (no screen-space AO) stands. DEC-760's porch point lights wait on brick 4, the pool.

**Source.** `.planning/dives/FEAT-402-lighting.html`, the owner's submitted answers (tracker `dives/FEAT-402-lighting.answers.json`).
