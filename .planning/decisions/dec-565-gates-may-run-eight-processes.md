---
id: DEC-565
status: standing
decided: 2026-11-30
area: process
governs: test/run-all.mjs, CPU, gates, process cap
supersedes: DEC-096
---
# DEC-565: Gate runs may use eight processes; the owner asks for a hold when he needs the machine

**Ruling.** The owner, on the runner's default of 8 gates at once against the 2-process lane cap: "im ok with a higher process cap (8) i have learned im not playing while gates are running anyway. i can just ask the work to be held".

**Why.** He does not play while gates run, and can ask for the work to be held.

**Replaces.** DEC-096's cap of 2 processes for a lane's heavy jobs. The orchestrator's reading, not the owner's words: benchmarks still want a quiet machine, and headless Chrome still goes through `tools/chrome-slot.sh`.

**Source.** Owner, chat, 2026-11-30.
