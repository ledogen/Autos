---
id: BUG-322
type: bug
status: closed
severity: minor
opened: 2026-12-10
source: main smoke, pad step (BUG-321's main-check), seed 2196035950
relates: src/story.js, src/main.js
---

# BUG-322: a new story run on seed 2196035950 starts more than 1 m from its spawn

## Next steps
- Orchestrator: verify in the browser on `land/bug-322-spawn-seat` (fix cfcbdcab):
  `SMOKE_STEPS=boot,pad SMOKE_PAD_SEED=2196035950 tools/chrome-slot.sh node test/cdp-smoke.mjs`. Green → land and close.

## Summary
`story._beginWarm` (src/story.js:209) logs "[story] the truck is not at the seed's spawn" when the seated truck is more than
1 m from the spawn, so a new run would start away from its spawn. It is seed-dependent. It is NOT BUG-321's: it reproduces
on main at e96a4864, before that merge.

## Description
Found by the smoke's pad step, which starts a new run from the menu with the seed blank (Random). Its world was
2196035950/K. Every other step and seed passes.

## Tracker
- [x] cause found (stale on-road rocks from the reseed's scatter; Log 2026-12-10)
- [ ] the seed above starts at its spawn; the smoke pad step passes on it (browser, orchestrator)

## Decisions

## Open questions

## Links
- BUG-152 (the region center is the seed's spawn)

## Files
- src/story.js, src/main.js (resolveSpawn, the seat)

## Log
- 2026-12-10: minted from BUG-321's main-check; pre-merge repro on e96a4864 fails the same way.
- 2026-12-10 cause: the reseed's fresh PropSystem scatters round the old truck (seed 6, chunk (0,2) is in its ring) before
  the new network exists, so two rocks (r 2.72, 2.36 m) stand on the spawn's road; clearLanding (BUG-286) slid the seat
  3.48 m forward off them (headless: (-3.479, -0.387) vs measured (-3.449, -0.383), the rest is the lift), then the owed
  BUG-71 sweep dropped them. Fix cfcbdcab: _clearLanding first runs that sweep over the chunks it reads
  (invalidateRoadIntrusions `near`, ≤ 9 chunks). props.mjs 8c pins it. Browser smoke unverified.
- 2026-12-10: LANDED on main 795890a7. Seed 2196035950 pad step passes on the branch; main-check: 21 affected gates green, smoke 49 steps zero console errors, pad-e2e ALL OK.
