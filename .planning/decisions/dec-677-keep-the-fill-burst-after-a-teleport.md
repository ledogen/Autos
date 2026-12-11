---
id: DEC-677
status: standing
decided: 2026-12-10
area: perf
governs: PERF-50, PERF-33, src/stream-budget.js, fill burst, teleport, reset
supersedes:
---

# DEC-677: A reset or teleport keeps its fill burst

**Ruling.** The owner, in chat 2026-12-10, asked whether a mid-drive reset or teleport should keep the fill burst (up to 30 ms a frame for about 0.5 s, ~30 fps while parked) or fill more slowly and smoothly: "Keep".

**Why.** The burst fills the world around a parked truck fastest; the frames it costs are frames nobody is driving through.

**Replaces.** Nothing; it confirms PERF-33's fill mode.

**Source.** Chat, 2026-12-10.
