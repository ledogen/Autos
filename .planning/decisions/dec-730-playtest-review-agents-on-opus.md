---
id: DEC-730
status: standing
decided: 2026-12-15
area: process
governs: FEAT-400, .claude/skills/playtest-review, the playtest review, the autoplay loop, subagent model choice
supersedes:
---

# DEC-730: Playtest review agents run on Opus, not Fable

**Ruling.** Owner, chat 2026-12-15: "it caught me by surprise that it used like 30% of my weekly limit over the course of a day
or so, day and a half, so definitely switch them down to Opus agents if we do this sort of thing in the future."

**Why.** The FEAT-400 loop ran 4 Fable readers + 1 Fable synthesis per run over 13 runs in about 36 hours, unprompted.

**Replaces.** The playtest-review skill's `model: fable` for the readers and the synthesis. DEC-728's gate (review only after a
full tutorial) stands.

**Source.** Owner chat, 2026-12-15. Owner's words.
