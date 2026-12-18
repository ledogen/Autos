---
id: DEC-761
status: standing
decided: 2026-12-17
area: process
governs: INFRA-01, tools/pc-test.sh, tools/pc-test-runner.mjs, the Windows PC, orchestrator, DEC-735, DEC-731
supersedes: DEC-755
---

# DEC-761: The orchestrator schedules the Windows PC as the Mac's test overflow

**Ruling.** Owner, chat 2026-12-17: "As the orchestrator, it's your job to schedule things for the Windows machine. Use it as an overflow valve to offload CPU intensive testing from the Mac and parallelize things as necessary so that we can unblock more agent work sooner." Hours: "2:00 to 18:00 unless i say its free. its free tonight (im not gaming)". The owner told the PC session itself that the orchestrator schedules its tasks ("yes ill have the orchestrator schedule tasks for you").

So: the orchestrator queues heavy gate runs (`tools/pc-test.sh <ref>`) and asks the PC session to start them; outside 02:00–18:00 only when the owner has said the PC is free (the PC writes `free-until` in its state folder). Perf runs still run alone (DEC-735).

**Why.** The Mac is shared by up to ten lane agents; full suites on the PC free it for agent work.

**Replaces.** DEC-755 (same ruling; that record carried an invalid area and is frozen). DEC-735's after-2am queue stands as the default window.

**Source.** Owner chat 2026-12-17, ~23:15 PST, and the owner's own answer in the PC session.
