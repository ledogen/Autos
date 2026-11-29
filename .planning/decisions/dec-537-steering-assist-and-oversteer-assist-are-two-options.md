---
id: DEC-537
status: standing
decided: 2026-11-29
area: physics
governs: FEAT-338, src/gamepad.js, src/physics.js, src/debug.js, steering assist, oversteer assist, slip angle, analog stick
supersedes:
---
# DEC-537: Steering assist and oversteer assist are two separate options

**Ruling.** On the FEAT-338 proposal card the owner picked option 1, "Cap turn-in at the best slip angle, open to full lock in a slide", and wrote: "Steering assist is 1. And oversteer assist is 2. Build both as separate options".

So the game gets two settings, each with its own switch. "Steering assist" is the proposal's option 1: on turn-in the front slip angle is capped just short of the tire's best angle, and the cap opens to full lock when the rear slides. "Oversteer assist" is the proposal's option 2: the stick commands the front slip angle.

**Why.** For novice players on an analog stick (the owner's FEAT-338 request). The reference is BeamNG.drive.

**Replaces.** Nothing.

**Source.** Owner, owed card `feat338-steering-assist-plan`, 2026-11-29 00:38.
