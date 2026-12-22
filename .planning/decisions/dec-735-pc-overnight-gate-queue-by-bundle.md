---
id: DEC-735
status: standing
decided: 2026-12-17
area: process
governs: INFRA-01, tools/pc-test.sh, tools/pc-test-runner.mjs, test/AUTOPLAY.md, the Windows PC, run-all, gates
supersedes:
---

# DEC-735: Unit tests go to the Windows PC after 02:00, by file-transfer bundle, never beside a perf run, no test branch

**Ruling.** Owner, chat 2026-12-17: "Could we start outsourcing unit tests to the Windows machine now? If so, I would like to schedule
that to run as appropriate with the after 2am schedule. Obviously, if performance testing is being done, it needs to be done by
itself. Don't combine unit tests with that. But just add it to the work pool that runs after 2am." Asked how code reaches the PC, the
owner picked "file-transfer bundles" (nothing pushed; a scheduled task on the PC runs the queue and sends logs back) over a GitHub Actions
runner with test pushes, and added: "should we set up a private test branch? i dont really want to i like how simple this still is".

**Why.** Full gate runs keep the shared Mac busy; the PC is idle 02:00–18:00 (DEC-731). Bundles keep DEC-092 (push only at the
owner's command) and need no new branch or service.

**Replaces.** INFRA-01's 10-15 mechanism (a self-hosted GitHub Actions runner fed by pushes).

**Source.** Owner chat, 2026-12-17. Owner's words; the question's options were the orchestrator's wording.
