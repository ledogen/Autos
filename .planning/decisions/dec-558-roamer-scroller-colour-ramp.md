---
id: DEC-558
status: standing
decided: 2026-11-29
area: ui
governs: FEAT-342, .planning/research/UI-STYLE.md, index.html, src/day.js, HUD, energy, hunger, scroller, palette, Roamer, UI style
supersedes:
---
# DEC-558: Roamer's energy and hunger scrollers colour each state word's background, olive to red

**Ruling.** The owner, in chat, 2026-11-29, after a first version that coloured the labels and the worst state's text:

"revert the color on scroller change. color the status entry (rested sleepy full content etc.) backgroudn color not text put the color behind the text"

Shown the result, a ramp of olive `#556B1C` (rested; stuffed, full), mustard `#A8862A` (sleepy; content), orange `#B5622A` (tired; peckish) and road red `#C4302A` (exhausted; hungry) with white text, the rank scroller left plain ink on paper:

"a little more vertical separation but generally the scrollers are good now"

**Why.** The colour sliding in under the arrow is part of the warning that a state is about to change.

**Replaces.** Nothing built. Mustard and orange join DEC-550's palette for these scrollers; they were the orchestrator's pick, accepted with the line above.

**Source.** Owner, in chat, 2026-11-29.
