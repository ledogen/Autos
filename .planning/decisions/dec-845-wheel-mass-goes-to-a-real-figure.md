---
id: DEC-845
status: standing
decided: 2026-12-23
area: physics
governs: FEAT-423, FEAT-106, data/ranger.js, data/vehicles.js, wheelMass, unsprung mass, suspension, DEC-838
supersedes:
---

# DEC-845: Wheel mass goes to a real figure

**Ruling.** Owner, chat 2026-12-23, told that `wheelMass` is 18 kg a corner where a real light truck's unsprung mass is 35 to 60 kg, so a wheel never hops on a rough road: "You're absolutely good to increase the wheel mass."

So: the unsprung mass per corner is set from the real truck's parts (wheel, tire, hub, brake, and for the live rear axle its share of the axle), as its own change, before the road gets bumps.

**Why.** DEC-838 asks for bumpiness the player can feel; at 18 kg the wheel's hop is overdamped and potholes never reach the rim or the bump stop (`wip/audit/rs0-road-surfaces.md`).

**Replaces.** The 18 kg default (D-02).

**Source.** Owner, chat 2026-12-23.
