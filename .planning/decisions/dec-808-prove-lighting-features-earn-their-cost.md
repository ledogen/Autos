---
id: DEC-808
status: standing
decided: 2026-12-20
area: world
governs: FEAT-402, BUG-333, src/contact-shadow.js, src/vehicle-model.js, src/sky.js, src/props/prop-impostor.js, sky fill, light probe, contact shadow, DEC-770
supersedes:
---

# DEC-808: Brick 1 look: the contact shadow is not showing; prove the sky fill does something before it stays

**Ruling.** Owner, owed card feat402-brick1-look ("Fill needs work"), 2026-12-20: "The contact shadow might just be clipping
through the ground. I didn't see it at all when toggling, but when I maxed all the sliders out I could kinda see it poking out of
the ground 30-40 cm away from the truck. I don't really know how to A/B test the sky fill, but I don't think it's doing a whole
lot. Especially if it's just affecting the truck. Usually these features are a bust and you have to prove that they're actually
doing something before you can justify the complexity or performance hit of them."

So: a lighting feature stays only once a measurement shows it visibly changes the frame (houses, rock, trees, not only the truck)
for its cost; otherwise it is dropped.

**Why.** The owner toggled both on the branch and saw nothing; a feature nobody can see is complexity and frame time for free.

**Replaces.** Nothing. DEC-770's item 1 (build the sky fill as a light probe) stands until the A/B says otherwise; dropping it is
the owner's call and a new record.

**Source.** Owner, owed card `feat402-brick1-look`, 2026-12-20 (tracker `owed/`). Owner's words; the "So" line is the orchestrator's
brief to lane l402b.
