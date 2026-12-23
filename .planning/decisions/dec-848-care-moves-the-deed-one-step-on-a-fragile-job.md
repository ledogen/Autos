---
id: DEC-848
status: standing
decided: 2026-12-23
area: economy
governs: FEAT-400, src/economy.js, fragile, deed, good deeds, care bonus, DEC-822, DEC-841, DEC-843
supersedes:
---

# DEC-848: Care moves the deed one step on a fragile job

**Ruling.** The orchestrator's wording, made under DEC-810 rule 3 and inside what the owner allowed in DEC-843 ("I'm okay
with cargo condition counting towards the deed count … if you delivered something completely smashed, just above the
threshold where you failed a mission, I'd be okay with that giving you half a good deed"). Built on the branch
`loop/playtest-fixes`, where the owner sees it before main takes it (DEC-834).

The deed still starts from the time letter: D earns none, C earns half, B or better earns one. On a fragile job only,
the cargo's condition then moves it one step on the ladder none, half, one:

- Up one step, capped at one, when the cargo arrives at or above its tier's top condition line. This is the same line,
  eased per km the same way, that pays DEC-841's care bonus.
- Down to at most half when the cargo arrives below its tier's lowest dock line, the worst band that still counts as
  delivered.
- Between those lines the letter's deed stands.

The letter, the tip, the dock and the care bonus are unchanged. A job that is not fragile is unchanged.

**Why.** DEC-843 said the money bonus is tried first, and that condition may touch the deed if the blind reviews still
say only speed earns one. The review of the first hour with the bonus (PC playtest 7, build a8f99d3d, 2026-12-23) still
did: "stopwatch-graded deliveries with no calm way to earn a good deed" (casual player), "speed-only errands" (sim fan).
The two reviews before it had the same finding first.

**Replaces.** DEC-822's "the deed follows the letter with no condition test", for fragile jobs only. The rest of
DEC-822 stands: the letter is the time rank, and condition never changes the letter.

**Source.** Owner, chat 2026-12-23 (DEC-843); the reviews named above; orchestrator's wording.
