---
id: DEC-841
status: standing
decided: 2026-12-23
area: economy
governs: FEAT-400, src/economy.js, src/feedback-lines.js, fragile, result card, payout, DEC-822, DEC-823, DEC-004, DEC-572
supersedes:
---

# DEC-841: Care pays on a fragile job

**Ruling.** The orchestrator's wording, made under DEC-810 rule 3. The owner was asked on 2026-12-23 whether care should earn something on a fragile job, with this recommended; no answer had come, and it went ahead on the branch `loop/playtest-fixes`, where the owner sees it before main takes it (DEC-834). If the owner answers otherwise, a new record replaces this one.

A fragile job whose cargo arrives at or above its tier's top condition line (the line above which DEC-823 docks nothing, eased per km as the dock's lines are) earns a care bonus of one dock step: +10 % of base + tip, the same `dockPct` the dock uses. The result card prints it on one row: "Handled with care · +$0.60", or "Delivered without a scratch · +$0.60" at 100 %. The letter, the deed, the tip and the dock are unchanged, so DEC-822 stands whole: the letter is the time rank, the deed follows the letter with no condition test, and condition is a pure money modifier, now in both directions. Nothing is added to the offer card's words or to the rank bar. Jobs with no condition lines are untouched.

Worked example (fragile tier, at par, top line 90 %): base $3.85 + tip $2.19. At 99 % or 100 %: +$0.60, $6.64. At 89.9 %: −$0.60, $5.44.

Two consequences, accepted: the offer card's top pay figure on a fragile job rises by the bonus, because that figure is what an unhurt S drive is paid; and a fragile job can now pay above the tip's "S = the maximum" ceiling of DEC-004 and DEC-572 by that 10 %.

**Why.** Blind playtest reviews `playtest-run-1223a` and `playtest-run-1223b`: on both, the top finding was that speed is the only thing that earns anything; a windshield delivered at 99 % got a C and a card that said nothing about the 99 %. Three of four readers wrote their verdict around it.

**Replaces.** Nothing in DEC-822 or DEC-823. For fragile jobs only, the "maximum" of DEC-004 and DEC-572 becomes the maximum before the care bonus.

**Source.** Orchestrator, 2026-12-23, under DEC-810; built by lane CB (merge b94d2de7 on the branch). The row's words are `[DEFAULT]`.
