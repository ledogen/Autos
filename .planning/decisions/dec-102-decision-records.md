---
id: DEC-102
status: standing
decided: 2026-11-13
area: process
governs: INFRA-10, .planning/decisions/, tools/dashboard/decisions.check.mjs
supersedes:
---

# DEC-102: Decision records: a record beats DESIGN.md, a ticket and memory, and is amended in place

**Ruling.** Every standing ruling is one record, and a record beats DESIGN.md, a ticket and memory. Read the governing records before planning a ticket and list every conflict first.
Amended 2026-12-24, owner: "if this ruling is just correcting a previous ruling, can we amend the original ruling instead? We got 930 decisions, which seems like a lot for agents to have to keep reading through, so if we can condense them by combining them, that would be smart." So: when the owner rules again on a subject that already has a record, that record's Ruling is rewritten to say what holds now, with a dated "Amended" line carrying his words; no new record. A new record is for a new subject only. Records on one subject may be combined into one, which lists the ids it took in under `absorbs:` so an old id still finds it; the files it took in are deleted. Git history keeps every earlier wording.

**Why.** Rulings scattered over docs, tickets and memory drift; one frozen record per ruling doesn't.

**Replaces.** Its own first wording (2026-11-13): "a standing record is frozen except its status line, a change of mind is a new record that supersedes it".

**Source.** CLAUDE.md § Decision records (owner, 2026-11-13); INFRA-10 § Decisions. Owner's words.
