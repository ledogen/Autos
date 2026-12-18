---
id: BUG-336
type: bug
status: pending
severity: minor
---

# BUG-336: smoke "opening" — the patch lesson's Maintenance tab click did not take (seed 3260616168)

## Next steps
- Reproduce on world 3260616168/K: run the smoke's patch-lesson path (test/cdp-smoke.mjs ~3565) against that seed (the smoke picks random worlds; add a seed override or drive it by hand).

## Summary
One smoke run on main (2026-12-18, after tonight's batch) failed in step "opening": after clicking `[data-tab=maint]` and the `twbs` row, `.sv-line[data-d="1"][data-id=tw]` was missing. The failure screenshot shows the Shop tab still open with Maintenance ringed. Two later smoke runs on other worlds passed this step.

## Description
Either the Maintenance click was lost (re-render back to Shop: the new FEAT-411 dyno `update()` measures every frame, the hints slice touched the load), or that world's shelf/tree differs. Dump: ~/CodeShit/CarGame/wip/bug-336/ (screenshot.png, state.json; git-ignored).

## Tracker
- [ ] reproduced on 3260616168/K
- [ ] root cause fixed, or shown to be seed data
- [ ] smoke passes on that world

## Decisions

## Open questions

## Links
FEAT-305 (the patch lesson's ring path), FEAT-411 (service screen update loop)

## Files
test/cdp-smoke.mjs, src/service-screen.js, src/main.js

## Log
- 2026-12-18 orchestrator: filed from the batch smoke (smoke2); smoke3 passed, smoke4 died on a CDP timeout in "drive" (machine load).
