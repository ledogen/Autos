---
id: DEC-765
status: standing
decided: 2026-12-18
area: ui
governs: BUG-334, result card, docked pay
supersedes:
---

# DEC-765: The result card names the docked amount

**Ruling.** Owner, 2026-12-18 (card bug334-docked-amount): "Show the amount: "docked $x.xx for damage"". Built as dockedLine in src/feedback-lines.js, fed by the economy's settle().

**Why.** The card said only "docked for damage", so the base looked wrong without a number.

**Replaces.** The bare "docked for damage" wording.

**Source.** Owner card answer, 2026-12-18; lane us1218.
