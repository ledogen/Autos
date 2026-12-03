---
id: DEC-605
status: standing
decided: 2026-12-03
area: roads
governs: BUG-274, refitRadiusFloorM, src/corridor-router.js
supersedes:
---

# DEC-605: A re-route may tighten its curve down to a 15 m floor

**Ruling.** The owner, on card `bug274-allow-tighter-reroute`, 2026-12-03, chose "Turn it on at 15 m: a re-route may tighten its curve down to the 15 m floor". No note.

Read as: refitRadiusFloorM is on at 15 m: a re-route may tighten its tightest curve down to 15 m instead of being refused.

**Why.** It cures the last road-clearance pair on test seed 6 and all 153 gates go green; junction counts and connectivity are unchanged.

**Replaces.** Amends DEC-576's radius bar (a re-route no longer has to keep the old line's tightest curve, only stay at or above 15 m). It does not supersede DEC-576.

**Source.** Owed card `bug274-allow-tighter-reroute`, answered 2026-12-03.
