---
id: BUG-281
type: bug
status: open
severity: major
opened: 2026-11-28
source: owner, chat 2026-11-28 evening (boss prototype drive)
relates: FEAT-326, FEAT-340, src/suspension.js, src/physics.js, src/damage.js, DEC-531
---
lane: unplaced

# BUG-281: Tires pop on blast rubble at walking speed (strut closing at 17 m/s on a truck doing 2.3 m/s)

## Next steps
On main since 2026-11-28 (cc64dba2, the physics.js fix and its gate). Left: the owner drive: crawl the boss rubble at walking speed and expect no tire pop. The branch `proto/bug-281-tire-pop` still shows 5 commits not on main, but they are the lab and docs, and the fix reached main under cc64dba2.

## Summary
Owner: "I popped a second AT tire and I felt like I wasn't moving very quickly or it was a weird collision so look into that one if you have the physics resolution." Log `~/Downloads/autos-run-563656175-2026-11-29T02-23-10-702Z.jsonl`: corner 1, 3.0 m/s, rim strike (road) 124 kN vs 80 kN, strut 7.9 m/s, load 20 kN; corner 0, 2.3 m/s, 245 kN vs 80 kN, strut 17.2 m/s, load -415 N. Both all-terrain tires at 98-99 %. The other log (seed 1872706826) has an old tire at 37 % popping at 0.6 m/s on 5.4 kJ of pinch energy vs 2 kJ.

## Description
### Cause (proven headless, `test/bug281-rubble-pop-lab.mjs --seeds=40 --trace`)
The suspect was the single ground probe. That is not the cause. Rock contacts are already exact sphere-vs-hull overlaps, cut to the tire's width. The cause is a filter in `physics.js` (bdc5dabe, FEAT-48): every rock contact whose normal pointed down (n.y < −0.1) was skipped, on the grounds that "a rock overhead is the chassis' contact". A boss rock leaning OVER the tread has exactly such a face: ahead of the tire, above the hub, normal pointing back and 6-30° down. The tire drove into it with zero force. Heap 15, 2 m/s: the overlap grew 0 → 25 cm over 20 steps (0.33 s) with n.y between −0.30 and −0.13, all of it skipped. The rock then turned, n.y crossed −0.1 (to −0.09), and the whole 25 cm overlap switched on in one substep: spring force 200 kN, damper about 0. The soft-path rim residual was 150 kN against the 80 kN pinch threshold, so the tire popped. The log's "source: road" is that soft path, which carries rock contacts too. The 17 m/s strut speed is a consequence of the force (200 kN on an 18 kg hub), not its cause.
### Before → after (40 heaps of 80 boss rocks on flat ground, truck held at the speed into them)
- 2 m/s: 3 pops → 0. Strut peak 14.1 → 2.2 m/s. Soft-path rim peak 150 → 0 kN.
- 5 m/s: 6 pops → 0. Strut peak 18.1 → 9.5 m/s. Soft-path rim peak 170 → 27 kN.
- 10 m/s: 6 pops → 4. Rim peak 196 → 101 kN. These are honest face hits at about 16 mph, where the overlap builds 2.5 cm per substep.
- Trucks through the heap: about the same (2/40 → 1/40 at 5 m/s, 15/40 → 15/40 at 10 m/s).
- `fingerprint-physics`: identical. Ordinary ground is untouched, and the change costs nothing measurable per step.

## Tracker
- [x] Reproduced headless
- [x] Where the strut speed comes from, named
- [x] Fix or options for the owner
- [ ] Owner drive on the boss rubble with the fix

## Open questions
- DEC-531 (FEAT-340 tire strength by family) cites these two pops as its Why. Does the ruling stand now that they were a contact bug? Recommendation: keep it as a design pick, and rebench FEAT-340 after this fix.

## Files
src/physics.js (qcPlus), test/bug281-rubble-pop-lab.mjs (gate + lab), test/gates.mjs

## Log
- 2026-11-28: minted by the orchestrator from the owner's boss drive notes.
- 2026-11-28, lane b: 538edcab drops the n.y < −0.1 skip; 216ab205 registers the gate (it fails on the old code with 9 ✗, and passes on the fix). `fingerprint-physics` identical; affected gates 40/40 green (run-all --serial). Unverified: the owner's two exact pops, because the rubble layout is not in the log (the signature matches: soft path, inflated, at a slide); and the 37 % tire's 5.4 kJ pinch in the 1872706826 log.
- 2026-12-01 — reconciled against main: cc64dba2 on main is the cherry-pick of 538edcab. proto/bug-281-tire-pop is 5 commits ahead of main (lab and docs; 216ab205 is already on main by patch).
