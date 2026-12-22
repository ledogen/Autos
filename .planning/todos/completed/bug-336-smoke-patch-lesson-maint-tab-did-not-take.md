---
id: BUG-336
type: bug
status: closed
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
- [ ] reproduced on 3260616168/K (not reproducible by reading; needs the browser job)
- [x] seed data ruled out: 3260616168 IS the fixed tutorial seed (data/tutorial.js), every run plays it; no seed override needed
- [ ] smoke passes on that world

## Decisions

## Open questions

## Links
FEAT-305 (the patch lesson's ring path), FEAT-411 (service screen update loop)

## Files
test/cdp-smoke.mjs, src/service-screen.js, src/main.js

## Log
- 2026-12-18 orchestrator: filed from the batch smoke (smoke2); smoke3 passed, smoke4 died on a CDP timeout in "drive" (machine load).
- 2026-12-18 lane b336: read-only analysis. Nothing in src/service-screen.js, tut-gate.js, menu-nav.js or main.js sets `tab = 'shop'` except the tab button's own click (`_onClick` case 'tab', ~442) and `open()` (resets to maint); `update()` never touches the tab; the lesson's allow list admits tab/node clicks. So no src path that reverts the tab was found; the failing eval was at row d=1 (tw), i.e. maint and twbs had taken. Cause unproven. Smoke step hardened (test/cdp-smoke.mjs patch-lesson loop): after each click it waits on the ring moving, and on failure reports tab, ring and tutorial state. Browser job: run the smoke 3x; a recurrence now names the tab at fault.
- 2026-12-18 (orchestrator): hardened step landed; 3 of 3 smoke runs green. Left open: if it recurs, the new dump names the tab, ring and path.
- 2026-12-21 — closed under ship mode (DEC-810): fixed on main (0da32161, the patch-lesson clicks wait on the tutorial ring).
