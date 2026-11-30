---
id: DEC-564
status: standing
decided: 2026-11-30
area: process
governs: test/gates.mjs, gate descriptions, desc
supersedes:
---
# DEC-564: A gate's description is capped at one line and written for agents

**Ruling.** The owner, on the gate registry's descriptions (105 KB of a 133 KB file): "cap the gate descriptions. i dont even read them, this just needs to be agent readable".

**Why.** Nobody but agents reads them, and the file costs about 33k tokens to read.

**Replaces.** Nothing written; the habit of multi-paragraph `desc` fields.

**Source.** Owner, chat, 2026-11-30.
