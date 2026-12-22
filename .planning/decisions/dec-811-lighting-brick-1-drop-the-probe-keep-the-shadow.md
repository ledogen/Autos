---
id: DEC-811
status: standing
decided: 2026-12-21
area: world
governs: FEAT-402, BUG-333, src/contact-shadow.js, src/vehicle-model.js, src/sky.js, light probe, sky fill, contact shadow, DEC-770, DEC-808
supersedes: DEC-770
---

# DEC-811: Lighting brick 1: drop the sky-fill probe, keep the contact shadow

**Ruling.** Owed card feat402-brick1-keep, 2026-12-21, "Drop the probe, keep the shadow (recommended)", taken as an agent
call under ship mode (DEC-810) after the A/B DEC-808 asked for: the probe's per-pixel change sat at or under the noise floor
of wind-swayed grass on 3 random seeds at noon, 17:00 and 19:00. DEC-770 stands as written except its item 1: the sky fill
stays the HemisphereLight, and BUG-333 does not read a probe. Items 2-8 of DEC-770 are unchanged (sky reflections, metal,
own light pool, contact shadow with no SSAO, no post, WebGLRenderer, the order), and under DEC-810 rule 5 bricks 2-4 are
post-alpha unless a run needs them.

**Why.** A feature that does not change the picture does not earn its cost (DEC-808); the contact shadow does.

**Replaces.** DEC-770 item 1 (build the sky fill as a light probe, with BUG-333 in the same change).

**Source.** Owed card feat402-brick1-keep (answered 2026-12-21 under DEC-810); land/feat-402-drop-probe 1d4a1196.
