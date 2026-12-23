---
id: DEC-834
status: standing
decided: 2026-12-22
area: process
governs: FEAT-400, the autoplay loop, the playtest loop, loop/playtest-fixes, the Windows PC
supersedes:
---

# DEC-834: The playtest loop's fixes iterate on a branch, and the owner sees the diff

**Ruling.** The orchestrator proposed a loop: the PC plays an hour, four blind readers review it, findings go on one ledger, lanes fix the top ones, a new build goes to the PC, and the next review checks the fixes. Owner, chat 2026-12-22: "how about split it off as a branch and do a bunch of 4. fixes iteratively and then show me the diff".

So the loop's fixes land on the branch `loop/playtest-fixes`, not on main. The PC plays that branch's builds. When a batch is done the owner is shown what changed, and main takes it after that.

**Why.** Many small changes to words, cards and pacing are easier to judge together than one at a time.

**Replaces.** For this loop only, DEC-810's "parallel lanes land on main when green". DEC-810 stands for everything else.

**Source.** Owner chat, 2026-12-22.
