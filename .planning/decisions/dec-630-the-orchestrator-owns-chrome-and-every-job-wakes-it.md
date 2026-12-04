---
id: DEC-630
status: standing
decided: 2026-12-04
area: process
governs: tools/chrome-slot.sh, LANE-AGENT-BRIEF.md, HANDOFF-2026-10-25-orchestrator.md, lanes, cdp-smoke, pad-e2e, screenshots, orchestrator
supersedes:
---

# DEC-630: The orchestrator owns Chrome, and every job wakes it

**Ruling.** The owner, chat 2026-12-04, asked: "How do we permanently solve the issue that I tell the orchestrator to intake and catch up and inevitably a bunch of lanes stall out?" The orchestrator proposed three fixes and he answered: "Do all 3 and write it into the orchestrator brief and as a Dec record". The three, in the orchestrator's wording that he approved:

1. Every check the orchestrator starts (branch smoke chain, main check, picture job) runs as a background task of the orchestrator, never detached, so its exit re-invokes the orchestrator and the result is acted on at once.
2. Lanes never start headless Chrome. A lane proves what it can pure-node, writes the script for any picture or browser run, and hands back finished. The orchestrator runs every browser job and resumes the lane only if the result needs a fix.
3. Chrome runs two machine-wide slots, first come first served, and a branch is smoked once (the landing chain), not also by its lane.

An hourly watcher is a backstop only; it is session-only and must be re-created after a context break.

**Why.** On 2026-12-04 thirteen jobs queued on one Chrome slot. Lanes waiting on it were stopped by the harness and did not resume; finished checks wrote to a file that woke nobody; five green branches sat five hours and four lanes stalled.

**Replaces.** It tightens the lane brief's "Chrome only via tools/chrome-slot.sh" to "never". The orchestrator's own habit of `CHROME_SLOTS=1` in its smoke scripts is dropped; the tool's default of two slots (handoff, since 2026-11) stands.

**Source.** Chat, 2026-12-04.
