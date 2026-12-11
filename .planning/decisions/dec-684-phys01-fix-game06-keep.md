---
id: DEC-684
status: standing
decided: 2026-12-11
area: physics
governs: QUAL-41, PHYS-01, src/physics.js, debris proxy, QUAL-40, GAME-06
supersedes:
---

# DEC-684: Fix the debris-proxy double count (QUAL-41 PHYS-01); GAME-06's test-only names stay

**Ruling.** The owner, chat 2026-12-11, on "PHYS-01 … Fix it, or leave it?": "fix". On GAME-06 (move three test-only names
into the tests, or keep them): "idc" — the orchestrator keeps them where they are (no work; DEC-561's preference).

**Why.** PHYS-01 is a wrong integral (the in-step debris displacement advances once per tire push, not once per substep,
when two wheels touch one body); the correction changes feel on straddled debris and the owner accepted that.

**Replaces.** Nothing.

**Source.** Owner chat 2026-12-11.
