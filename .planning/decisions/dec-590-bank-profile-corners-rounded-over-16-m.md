---
id: DEC-590
status: standing
decided: 2026-12-02
area: roads
governs: BUG-277, src/road.js, _computeCamberArrays, road bank, camber
supersedes:
---

# DEC-590: Round the corners of the road's bank profile over 16 m

**Ruling.** The owner, on card `bug277-bank-slew-rounding`, 2026-12-02, chose option C: "C: round the corners of the bank profile over 16 m (recommended)". No note.

**Why.** The bank is slewed at a fixed 1.5 degrees per metre, so its slope jumps where a swing starts and stops, which is a kink in the wheel track (2.4 per km). In-lane bump median / p90 / worst: today 7.8 / 13.9 / 25.3 cm, rounding over 16 m 3.0 / 4.1 / 7.4 cm.

**Replaces.** Nothing standing. DEC-541 opened BUG-277 for this; DEC-461's "runs evenly" for connectors is untouched here.

**Source.** Owed card `bug277-bank-slew-rounding`, answered 2026-12-02.
