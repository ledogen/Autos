---
id: DEC-813
status: standing
decided: 2026-12-22
area: process
governs: process, orchestrator, lanes, subagents, models, DEC-193, DEC-730, DEC-810
supersedes:
---

# DEC-813: The orchestrator runs on Fable; its lanes run on Opus 5.6

**Ruling.** Owner, chat 2026-12-22: "i switched you to fable 5.2 but make sure we use opus 5.6 subagents instead of 5.5.
5.6 is the new hotness", and later the same night: "i want orchestrator to be fable". The orchestrator session is Fable.
Every lane and subagent runs on Opus 5.6 (`claude-opus-5-6`): spawn with the `lane` agent type, never with the model
left unset (an unset model inherits the orchestrator's, which is Fable).

**Why.** The owner's call on where the tokens go. DEC-730's point stands: repeated subagent work stays off Fable.

**Replaces.** Nothing. It narrows DEC-810 rule 6 ("on Opus") to Opus 5.6 and names the orchestrator's model; DEC-730 and
DEC-193 (suspended by DEC-810) are unchanged.

**Source.** Owner, chat 2026-12-22.
