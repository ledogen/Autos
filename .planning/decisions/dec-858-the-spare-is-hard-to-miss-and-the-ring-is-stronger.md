---
id: DEC-858
status: standing
decided: 2026-12-24
area: ui
governs: FEAT-424, DEC-781, DEC-443, src/damage-screen.js, src/tut-gate.js, index.html, data/dialogue.js, tut-damage, tut-shopfix, tutorial, tut-hi, spare, patch
supersedes:
---

# DEC-858: The spare is hard to miss, Mom says where it is, and the lesson's ring is stronger

**Ruling.** Owner: "Mom's tutorial card about checking on your truck never mentions the inventory screen, even though she tells you to fit the spare, which has to be done through the inventory screen." "The fit the spare button in vehicle condition is too easy to miss. Hence my earlier comment about mom's card." "The tutorial needs to guide you to what buttons to select when you're patching the tire at the service center."

As built: with a flat on the truck "Fit the spare" is the green button over the parts list and the cursor starts on it. Mom's card names it and the inventory, and both work. Her patch card names each row in order. The ring on what to press next is 2 px instead of 1 px and scrolls into view.

**Why.** The rings were already there, in order, and he did not see them: a 1 px dashed line fading to 30 % on cream.

**Replaces.** In part, DEC-443: "tone down the quest UI element a little"; it is still dashed and quieter than the solid cursor. In part, DEC-781: the condition screen is no longer the only way. The rest of both stands.

**Source.** The owner's note while playing the tutorial, 2026-12-24 (FEAT-424); the "As built" words are lane N1's, under DEC-810.
