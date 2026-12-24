---
id: DEC-880
status: standing
decided: 2026-12-24
area: physics
governs: FEAT-423, data/road-surface.js, src/damage.js, src/tire.js, src/par.js, gravel, dirt, tire wear, grip
supersedes:
---

# DEC-880: Gravel grips like dirt, and a worn tire loses less on a loose road

**Ruling.** Owner, note of 2026-12-24, after a story drive:

"Maybe we want to raise the friction on gravel roads a little bit. They shouldn't feel more slippery than dirt. It feels almost like ice out there, especially if you have really worn out old tires."

As built (the agent's numbers): gravel's grip is dirt's, 0.85 of new asphalt (it was 0.75). On a gravel or dirt road a bald tire keeps 0.65 of its grip, not pavement's 0.55.

**Why.** Wear was charged on gravel exactly as on pavement, on top of a lower grip: a bald Old tire peaked at μ 0.30. On loose ground the stones shear against each other under the tire, so tread counts for less. 0.65 × 0.85 = 0.55: a bald tire has the same μ on gravel as on new asphalt (Old: 0.40), and never more at any wear.

**Replaces.** MILESTONES.md SM-3, "The friction loss is larger on dirt than on pavement" (written, never wired), for gravel and dirt roads. Off the road nothing changed.

**Source.** Owner's note 9ltp, 2026-12-24.
