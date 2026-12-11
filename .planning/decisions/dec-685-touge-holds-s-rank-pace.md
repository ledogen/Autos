---
id: DEC-685
status: standing
decided: 2026-12-11
area: physics
governs: FEAT-388, src/autopilot.js, touge preset, AI drivers
supersedes:
---

# DEC-685: The touge AI preset's goal is S-rank pace

**Ruling.** The owner, chat 2026-12-11: "Touge should be able to keep an S rank pace that can be the goal for now".

**Why.** Touge is the "skilled, fast, precise opponent" preset (DEC-681); S rank is the game's own yardstick for a fast
drive. S = time ≤ 0.652 × par (src/par.js RANK_THRESHOLDS_DEFAULT; par carries PAR_SLACK 1.495, so S ≈ 0.975 of par's
reference profile time).

**Replaces.** Nothing (DEC-681's four presets stand; this sets touge's target).

**Source.** Owner chat 2026-12-11.
