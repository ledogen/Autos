---
id: DEC-004
status: superseded
decided: 2026-10-15
area: economy
governs: SM-INV-4, FEAT-53, FEAT-113, src/economy.js, payout, base pay, tip
supersedes:
---

# DEC-004: Completion pays half the max; speed earns the other half

**Ruling.** "You get 50% of the possible max value for a mission from completion alone; going quickly and getting S rank gives you the other 50%, C rank 25%" — continuous and linear in the par ratio, floored at zero, and no pay term ever reads the letter. A job still in hand past its deadline expires and pays nothing.

**Why.** Safe driving isn't punished, it just doesn't pay; the tip keeps its value through the run ("we want to keep some pressure on to drive fast").

**Replaces.** The 2026-08-01 anchors (+20 % over par pays ~nothing) and the 2026-08-16 "break-even at B/C, par loses money" table; "bare completion pays ~nothing" struck 2026-09-30.

**Source.** DESIGN.md § Invariants, SM-INV-4 (owner ruling 2026-09-29/30; deadline amendment 2026-10-15, FEAT-113); memory project_payout_recut_base_tip. Owner's words.
