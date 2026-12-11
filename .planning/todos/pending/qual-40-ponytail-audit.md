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
- 2026-12-10 physics slice (land/qual-40-phys): PHYS-01 23608d90 · 02 4207a082 · 04 18e47bf4 · 05 85693b0a · 06 16e82f41 ·
  07 3677901e · 08 4def8956 · 09 0176051d · 10 3e28e8e3 · 11 0cff89de · 03 8009b7c7 (100 fallbacks; probe over 66 gates: 0 hits;
  gripLoad defaults + `|| 0` guards kept) — physics fingerprint PASS after each. PHYS-12 e96aadec (drone gone; updateEngineAudio
  lost its cylinders arg, one-line main.js edit) · PHYS-13 1fd47642 (box truck gone). Unverified: engine sound at first start,
  the menu truck, a cold story load (browser).
