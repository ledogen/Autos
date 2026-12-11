---
id: QUAL-40
type: quality
status: open
severity: minor
opened: 2026-12-10
source: owner chat 2026-12-10 ("use the ponytail skill to systematically scan the entire codebase and look for optimizations, simplifications and deletions … have the recommendations ready for me tonight")
relates: src/, data/, test/, tools/
---

# QUAL-40: whole-repo ponytail audit — what to delete, simplify or replace

## Next steps
- Six Fable auditors, one per slice, write `.planning/audits/QUAL-40/<slice>.md`; an assembler turns them into the deep dive
  `.planning/dives/QUAL-40-ponytail-audit.html` with one ruling per recommendation; owed card `qual40-audit`.
- Build only what the owner rules "do it".

## Summary
The owner rules on anything that does not touch gameplay or game feel. Findings that would touch either are listed apart
and are NOT recommended for a quick ruling.

## Description
Slices: road · main+debug · world (terrain/water/props/sky/poi/fx) · game+UI · physics/vehicle/audio + data · test+tools.

## Tracker
- [ ] six slice reports
- [ ] the dive, owed card
- [ ] the owner's rulings built

## Decisions

## Open questions

## Links

## Files
- .planning/audits/QUAL-40/

## Log
- 2026-12-10: minted from the owner's chat ask; auditors started.
- 2026-12-10 tests slice + vendor note (branch land/qual-40-tests, CarGame-q40): TEST-01 2e83e75f (33 scripts + part-selector-story, -3,288 lines; poi-draw-census, perf25-pad-jitter kept) · TEST-02 a95b98ad (22 files on buildRoadRegion, -189 net) · TEST-03 d8f9f64c (11 browser scripts on cdp.mjs helpers; NOT run, DEC-630) · TEST-04 74f8a9a6 · TEST-05 98e63ff9 · TEST-06 (world-rig, physics-replay) · TEST-07 c1cf1f57 · TEST-08 f8b2c1d8 (test/lib/check.mjs, no sweep) · TEST-09 76fe381b · box3d 1a2cc12c (-3.0 MB; npm run build green, dist has box3d.mjs + box3d.wasm).
- Unverified at handback: TEST-02 before/after output diff of the 20 gates, TEST-06's 7 affected gates + replay-selftest, the full serial suite, and the browser pair (cdp-smoke, pad-e2e).
