---
id: DEC-678
status: superseded
decided: 2026-12-10
area: process
governs: FEAT-386, BUG-323, src/autopilot.js, test/playtest-bench.mjs, drive-ai, autopilot
supersedes:
---

# DEC-678: The default driver gets the lane fixes too

**Ruling.** The owner, in chat 2026-12-10, asked whether the no-profile autopilot (the bench's and the gates' driver) should also get FEAT-386's fixes (keeps its lane in bores and bends, brakes on the plan's deceleration, crosses junction pads on the widest arc): "Yes def update the default driver. For future runs. It probably doesn't shift the benches that much either."

**Why.** The bench should drive like a driver. Its history is compared across the change once, and the drive-ai gates re-baseline.

**Replaces.** FEAT-386's rule that the default stays bit for bit.

**Source.** Chat, 2026-12-10.
