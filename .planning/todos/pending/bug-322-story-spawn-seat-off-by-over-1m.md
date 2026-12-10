---
id: BUG-322
type: bug
status: open
severity: minor
opened: 2026-12-10
source: main smoke, pad step (BUG-321's main-check), seed 2196035950
relates: src/story.js, src/main.js
---

# BUG-322: a new story run on seed 2196035950 starts more than 1 m from its spawn

## Next steps
- Reproduce: `SMOKE_STEPS=boot,pad SMOKE_PAD_SEED=2196035950 tools/chrome-slot.sh node test/cdp-smoke.mjs` (fails every time).
- Read the `{ truck, spawn }` object story.js logs (the smoke prints only "Object"), then find which seat put the truck
  elsewhere: resolveSpawn's memo, a menu seat override, or the seat lift on a steep road.

## Summary
`story._beginWarm` (src/story.js:209) logs "[story] the truck is not at the seed's spawn" when the seated truck is more than
1 m from the spawn, so a new run would start away from its spawn. It is seed-dependent. It is NOT BUG-321's: it reproduces
on main at e96a4864, before that merge.

## Description
Found by the smoke's pad step, which starts a new run from the menu with the seed blank (Random). Its world was
2196035950/K. Every other step and seed passes.

## Tracker
- [ ] cause found
- [ ] the seed above starts at its spawn; the smoke pad step passes on it

## Decisions

## Open questions

## Links
- BUG-152 (the region center is the seed's spawn)

## Files
- src/story.js, src/main.js (resolveSpawn, the seat)

## Log
- 2026-12-10: minted from BUG-321's main-check; pre-merge repro on e96a4864 fails the same way.
