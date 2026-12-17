---
id: DEC-727
status: superseded
decided: 2026-12-14
area: process
governs: FEAT-400, FEAT-393, test/autoplay.mjs, the autoplay loop, the playtest review
supersedes:
---

# DEC-727: Every autoplay session closes with a review

**Ruling.** Owner, chat 2026-12-14: "It sounds like these reviewers are teaching the harness something that it doesn't do well. I
think we should always close an autoplay session with a review to close that loop autonomously."

**Why.** The FEAT-400 reviewers found harness faults (sleeping with a job in hand, odd waits) as well as game faults; a review at
the end of every session feeds both back without waiting for the owner.

**Replaces.** Nothing (DEC-691's loop gains a review step).

**Source.** Owner chat, 2026-12-14, after the first FEAT-400 persona reviews. Owner's words.
