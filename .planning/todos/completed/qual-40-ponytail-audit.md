---
id: QUAL-40
type: quality
status: closed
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
- [x] six slice reports
- [x] the dive, owed card
- [x] the owner's rulings built

## Decisions

## Open questions

## Links

## Files
- .planning/audits/QUAL-40/

## Log
- 2026-12-10: minted from the owner's chat ask; auditors started.
- 2026-12-10 physics slice (land/qual-40-phys): PHYS-01 23608d90 · 02 4207a082 · 04 18e47bf4 · 05 85693b0a · 06 16e82f41 ·
  07 3677901e · 08 4def8956 · 09 0176051d · 10 3e28e8e3 · 11 0cff89de · 03 8009b7c7 (100 fallbacks; probe over 66 gates: 0 hits;
  gripLoad defaults + `|| 0` guards kept) — physics fingerprint PASS after each. PHYS-12 e96aadec (drone gone; updateEngineAudio
  lost its cylinders arg, one-line main.js edit) · PHYS-13 1fd47642 (box truck gone). Unverified: engine sound at first start,
  the menu truck, a cold story load (browser).
- 2026-12-10 (world slice, land/qual-40-world): WORLD-04 36115a73 (−66 lines; old-vs-new particle buffers bit-identical,
  seeded), WORLD-08 bde0ce74 (−8), WORLD-09 d49cbfeb (−1); fingerprint-world + fingerprint-physics ALL IDENTICAL.
  Perf items already on main: WORLD-01 f2b66c70, 02 1a115f9d (PERF-50); 03 c76bf9a7, 05 169fad42, 06 e468273c,
  07 f5f712be (PERF-56). Unverified in a browser: dust/smoke/spray look (only cdp-smoke covers those files).
- 2026-12-10 tests slice + vendor note (branch land/qual-40-tests, CarGame-q40): TEST-01 2e83e75f (33 scripts + part-selector-story, -3,288 lines; poi-draw-census, perf25-pad-jitter kept) · TEST-02 a95b98ad (22 files on buildRoadRegion, -189 net) · TEST-03 d8f9f64c (11 browser scripts on cdp.mjs helpers; NOT run, DEC-630) · TEST-04 74f8a9a6 · TEST-05 98e63ff9 · TEST-06 (world-rig, physics-replay) · TEST-07 c1cf1f57 · TEST-08 f8b2c1d8 (test/lib/check.mjs, no sweep) · TEST-09 76fe381b · box3d 1a2cc12c (-3.0 MB; npm run build green, dist has box3d.mjs + box3d.wasm).
- Unverified at handback: TEST-02 before/after output diff of the 20 gates, TEST-06's 7 affected gates + replay-selftest, the full serial suite, and the browser pair (cdp-smoke, pad-e2e).
- 2026-12-11 CLOSED. All six slices landed on main: physics 25414f06 · world 101e3f78 · road fc9b730e (world fingerprint
  identical) · game ea437e2b · main 103efaf0 · tests 8d015389. Main-check of the tests slice: 34/35 affected gates green, smoke
  PASS (49 steps), pad ALL OK; the red one (junction-bank-cliff) was TEST-02 dropping bug258-crease-census's buildRoadRegion
  import, fixed on main. Two source-pattern follow-ups: c0dcdddd (tut-gate reads usable()) and f2af99de (the smoke reads
  _orbit). Known rot, not from this audit: poi-draw-census "menu never came up" fails the same on the pre-merge main.
  8002 rebuilt.
