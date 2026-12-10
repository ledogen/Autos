---
id: DEC-671
status: standing
decided: 2026-12-09
area: physics
governs: BUG-317, BUG-108, test/strike-hitch.mjs, src/physics-engine.js, CHASSIS_PROFILE.bumperLowY
supersedes:
---

# DEC-671: A crate pinned under the blade at the wheel line is honest physics; BUG-317 lands without lowering the blade

**Ruling.** The owner, chat, 2026-12-09, on BUG-317's last red gate (strike-hitch, the 18 kg crate at the wheel line, 40 mph,
0.59 m/s lost in one step): "why do we care about a 1 m/s slowdown? Is that physically accurate to how this collision occurs?
… I don't necessarily believe there is a real problem here." Then, on the orchestrator's reading (the free-crate bound does not
apply to a crate the nose presses into the road; land as is, the gate's wheel-line cases get a pinned-crate bound): "Land it."

**Why.** The 0.45 m crate passes under the 0.49 m blade, as under the drawn bumper, and the face behind it pins it to the road
(3551 N·s from the ground in that step, the crate at 0.4 m/s against the truck's 17.9). Road friction on a pinned crate is
momentum taken from the truck, so the free-target bound 2·m·v/M is not its ceiling; μ·J_ground/M is added (up to 1.9 m/s that
step). Main loses 0.92 m/s over the strike; the split step 0.96 m/s, in one step instead of spread by the freeze BUG-317 removes.
The collider is not lowered below the drawn bumper (card bug317-blade-height not taken; MESH == PHYSICS stands).

**Replaces.** The owner's answer on card bug317-nose-corner (extend the blade to the corners): built, changed nothing (the
blade already ran full width, the drawn corners sit at 0.455 m), reverted 450ece09.

**Source.** Chat, 2026-12-09.
