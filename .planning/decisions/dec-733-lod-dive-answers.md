---
id: DEC-733
status: standing
decided: 2026-12-16
area: perf
governs: PERF-59, BUG-333, src/props/prop-impostor.js, src/terrain-far.js, far forest, canopy shell, billboards, impostors, quality tiers, view distance
supersedes:
---

# DEC-733: LOD dive answers: far billboards then a canopy shell, Low shell-only, Normal's cost sits nearer Low, no multiview yet

**Ruling.** Owner, deep dive PERF-59-lod-strategy, submitted 2026-12-16 (23:17 local):
1. Multiview impostors: "skip for now, revisit after the far forest".
2. Far trees: "far billboards to the table's distances, canopy shell beyond".
3. Low: "Low gets the canopy shell only (Low stays cheaper than today)". (Low keeps its 3D trees and near billboards; the shell
   covers only the far ring: owner chat, same night.)
4. Air budget: "High must stay within +5 % on the Air; shorten High's far forest until it does", with the note: "we can profile and
   globally optimize everything to regain up to 10% lets try to keep normal evenly distributed among all the presets id rather it be
   closer to low than high. this is a browser game anybody should be able to play"
5. Misses: "probably not. extra info: i like the way the 3d trees look and the 2d billboards are almost right i feel like they dont get
   lit quite the same way as the 3d trees so look into that. its particularly noticeable at pop in" (filed as BUG-333).

**Why.** The far forest sells the far ring at a cost anyone's machine can carry; Normal is the everyone tier.

**Replaces.** Nothing. The dive's `order` answer is held apart: it conflicts with DEC-732 (far forest next) and is the owner's call.
`fog-shape` and `reach` were left unanswered.

**Source.** Dive PERF-59-lod-strategy answers (owner, 2026-12-16). Owner's choices and notes verbatim; the bracketed gloss in 3 is the orchestrator's.
