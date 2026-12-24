---
id: DEC-883
status: standing
decided: 2026-12-24
area: economy
governs: FEAT-423, FEAT-97, src/par.js, src/road-quality.js, src/main.js, par, fragile, asphalt, waviness, potholes, SM-INV-2, DEC-002, DEC-838, DEC-846
supersedes:
---

# DEC-883: A fragile job's par slows on old asphalt

**Ruling.** Owner, note of 2026-12-24:

"We should probably take into account the bumpiness of old asphalt roads for par times for fragile missions especially if you have no springs the bumpiness of an old asphalt road the waviness could definitely start damaging your cargo if you're traveling quickly enough i think we should soften fragile delivery times accordingly"

As built (the agent's rule): on every meter of a fragile job's route the par driver goes no faster than the speed at which the road starts to hurt that load, or his own speed if that is lower. That speed is where the hardest jolt in a kilometer reaches the load's shock floor, in a fixed truck: a stock Ranger with springs and dampers at 70 %, holding its lane and dodging nothing. On old asphalt it is 43 km/h for a very fragile load, 44 for a fragile one, 48 for a sturdy one. It fades out over middling asphalt. New asphalt, gravel and dirt set no limit: they have no potholes, and waviness alone stays under 1 g to 97 km/h. Every other kind of job is timed and priced as before.

[DEFAULT] (the orchestrator's call, 2026-12-24; the owner asked for softer times only): the softening moves TIME and nothing else. The rank clock, the rank thresholds, the deadline and the time limit on the card use the softened par. The pay range, the speed tip's size, the point where the tip starts and the price of a bonus item use the plain par the job had before. So the same drive pays the same to the cent, and can earn a better letter than its tip shows.

**Why.** Measured: very fragile cargo loses 10 to 20 % per kilometer on old asphalt at 65 to 80 km/h, nearly all of it to the potholes (DEC-846), and nothing at 40. The old par asked for the fast drive.

**Replaces.** Nothing. There is still one par, from the road and a fixed truck, never the player's (DEC-002); it now also reads the asphalt's condition and the load's own tolerance.

**Source.** Owner's note 9hfp, 2026-12-24.
