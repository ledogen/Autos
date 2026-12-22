---
id: DEC-816
status: standing
decided: 2026-12-22
area: physics
governs: src/gamepad.js, src/tire-audio.js, src/road-mesh.js, src/props/prop-impostor.js, steering rate, steerSlewRate, tire screech, squeal, draw distance, billboards, impostors, FEAT-398, FEAT-421, FEAT-422, DEC-764, DEC-797
supersedes:
---

# DEC-816: Slower steering, a later screech, the road drawn to the fog, billboards for rocks and bushes

**Ruling.** Owner, chat 2026-12-22, after driving the build:
1. Steering: "can you reduce the steering angle velocity? The steering rate, rather. It's too inhumanly fast, which makes
   the game a little bit too easy. I still want it to be quite fast and responsive, but maybe cut it in half or one third of
   the current speed. Just to add some challenge and make it feel a little more lazy. This will reward more precise driving."
2. Screech: "The tire screech needs to come in at higher slip velocities. It's way too eager and is basically constantly
   screeching."
3. Road: "the road doesn't draw out as far as the terrain. I can see it dithering in up ahead. It needs to go all the way
   to the fog."
4. Billboards: "we have billboards for trees. Can you look into getting them for rocks and bushes as well? Doesn't
   necessarily have to be to the border. Just something."

The orchestrator's numbers for 1 and 2 (DEC-810, final unless the owner says otherwise): the pad's road-wheel rate
4.8 → 2.0 rad/s (0.42 of before; centre to lock in 0.26 s; the autopilot steers through the same limit); the keyboard's
0.96 rad/s is already slower and stays. The screech floor 1.0 → 2.5 m/s of slip and its full level 6 → 8 m/s.

**Why.** The owner's words above. For the numbers: 1.0 m/s of slip is a 3° slip angle at 20 m/s, plain brisk cornering;
2.5 m/s is about 7°, where the tire's grip peaks.

**Replaces.** Nothing. The squeal's sound (DEC-764, DEC-797) is unchanged; only where it starts moves.

**Source.** Owner, chat 2026-12-22.
