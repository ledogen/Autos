---
id: BUG-331
type: bug
status: closed
severity: minor
opened: 2026-12-12
source: BUG-326 lane — portal-clear red on the re-solved 4076238903 (BUG-221's mouth check)
relates: BUG-326, BUG-147, BUG-138, BUG-221, src/road.js
---
lane: unplaced

# BUG-331: A bore opening just out from an acute T stands its lining over the open sibling's lane

## Next steps
Fixed on `land/bug-326-router-apron` (lands with BUG-326). Close when that branch lands.

## Summary
A leg that dives into a bore a few metres out from a ≥ 3-way node, at a sharp angle to a sibling leg that stays in the
open, stood its tube and portal collar over the sibling's lane. The mouth now moves out along its own leg until the
collar clears every open sibling's lane.

## Description
Seed 4076238903, T (1743.6, −1410.6) after BUG-326's re-solve moved it: the side road g:1,-3,0 leaves 43° off the trunk
leg to 2,-2,1 and bores from 9.9 m out ([666.1, 807.2] of 817.1 m). At 12 m from the node the legs' centrelines are
~8 m apart, so the 8 m tube (and the 10.6 m collar) stood over the trunk's lane: lining and ring 1.96 m above the trunk's
deck at (1745.7, −1398.9) — a stone block at cab height, drawn and collider. Not caught by BUG-147's pass, which handles
legs bored AT the node only. Not a BUG-326 cause: any acute T beside a near-node mouth makes it; the re-solve made one.

Fix (`_boreOpenLegsAtUndergroundNodes`, first loop): at a ≥ 3-way node, a leg whose nearest bore opens within 40 m
moves that mouth into the bore, 1 m at a time, while its centreline is under R + 2.6 + halfWidth (13.6 m) from a
sibling leg that is not in its own bore there; under MIN_BORE_M left, the span is dropped. Spans only; deck untouched.

## Tracker
- [x] Reproduced (test/portal-clear.mjs, BUG-221 check)
- [x] Fixed: the mouth moves 807.2 → 798.2 (19 m from the node); portal-clear green
- [ ] Lands with BUG-326

## Files
`src/road.js` (`_boreOpenLegsAtUndergroundNodes`) · `test/portal-clear.mjs`

## Log
- 2026-12-12: minted and fixed on land/bug-326-router-apron; portal-clear green (worst −0.09 m, was 1.956 m).
- 2026-12-21 — closed under ship mode (DEC-810): fixed on main (3eb7b27e), landed with BUG-326 (b2de31cb).
