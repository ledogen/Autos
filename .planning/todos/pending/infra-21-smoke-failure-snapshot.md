---
id: INFRA-21
type: infra
status: open
severity: minor
opened: 2026-12-01
source: orchestrator, 2026-12-01 — diagnosing a smoke step failure took temporary probes and several 15-minute re-runs in one morning
relates: INFRA-07, test/cdp-smoke.mjs, test/lib/cdp.mjs
---
lane: unplaced

# INFRA-21: A failed smoke step leaves a screenshot and a state file

## Next steps
Orchestrator: merge infra/21-smoke-failure-snapshot after review.

## Summary
When a `test/cdp-smoke.mjs` step fails, the log was one line. Now the failure path saves `wip/smoke/fail-<step>-<time>/` (screenshot.png + state.json) before Chrome is torn down, so a failure is diagnosed from one run.

## Description
Hook: the one place failures funnel through, after the step loop and before `client.close()` (a thrown step and a console error both land there). Best effort with 4 s / 8 s CDP deadlines; never changes the failure message or exit code. `SMOKE_FORCE_FAIL=<step>` forces a step to throw after it ran, to test this. `test/pad-e2e.mjs` has its own runner and is not covered.

## Tracker
- [x] A failing step writes screenshot.png + state.json and prints the folder
- [ ] A dead page cannot hang or double-fail the snapshot (deadlines in code; not exercised)
- [x] A passing run is unchanged

## Files
test/cdp-smoke.mjs, CLAUDE.md
