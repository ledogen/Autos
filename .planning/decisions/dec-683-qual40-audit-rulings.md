---
id: DEC-683
status: standing
decided: 2026-12-10
area: repo
governs: QUAL-40, .planning/audits/QUAL-40/, vendor/box3d/dist, engine audio synth drone, box-primitive truck, regionMult
supersedes:
---

# DEC-683: The QUAL-40 audit rulings

**Ruling.** The owner's answers on the QUAL-40 deep dive (.planning/dives/QUAL-40-ponytail-audit.html), submitted
2026-12-11 05:25 UTC: every "do it (recommended)" item is built (road-02/03/04/06/07/08/09, main-03/05/07-09/08/11,
world-04/08/09, game-01/04/05, phys-01..11, test-02/03/05/06/07/09), plus the three the auditor marked as touching feel, all
"do it": PHYS-12 (delete the synth engine drone: the engine is silent until its loops load), PHYS-13 (delete the box-primitive
fallback truck), GAME-07 (delete the inert six-region pay table; its targets live in git). Perf items: "build and measure
them". test-01: "delete 33, keep those two" (poi-draw-census and perf25-pad-jitter stay). test-04: repoint the gate. test-08:
new gates import it, old ones convert when touched. Box3D: "delete the unused builds". road-03 note: "Ngl I don't even use
the toggle anymore". GAME-06: "ask me" (open).

**Why.** QUAL-40 asked for simplifications and deletions; these are the owner's picks.

**Replaces.** Nothing.

**Source.** ledorepo dives/QUAL-40-ponytail-audit.answers.json.
