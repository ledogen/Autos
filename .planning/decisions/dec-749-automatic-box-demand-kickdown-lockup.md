---
id: DEC-749
status: standing
decided: 2026-12-17
area: physics
governs: FEAT-388, src/drivetrain.js, data/ranger.js, automatic, 4R44E, shift schedule, kickdown, torque converter, lock-up
supersedes:
---

# DEC-749: The automatic shifts on throttle demand, kicks down to 1st at full throttle, and locks its converter

**Ruling.** Owner, card feat388-auto-box, 2026-12-17, chose "Look at the box: shift points from throttle demand not delivered
pedal, a kickdown that allows 1st at full throttle, and converter lock-up". Note: "to some extent auto should be a little slower
but i agree its a dog. its miles better than it used to be though. Try not to explode the complexity of the shift logic, but you
can pull it slightly towards sporty, and I think that would be welcome."

Read as: the 4R44E model gets the three real behaviours with a small shift-logic diff. The schedule reads the pedal the driver
asks for, not the pedal left after a traction trim. A held floor may drop into 1st when 1st lands in its band. The converter
locks up from 2nd once past its multiplication phase. The automatic may stay a little slower than the manual.

**Why.** Measured on the touge soak (f388j, 2026-12-14): the AI's rear-grip trim held the pedal near 0.75 off a launch, so the
box shifted 1→2 at ~4060 rpm instead of 5400; the 2→1 kickdown was refused by the 4 s projection (29 % of full-throttle time
in 2nd with 1st in band); the converter never locked (speed ratio 0.86, 14 % of the power lost in slip).

**Replaces.** Nothing standing (DEC-608, the shift point follows the redline, stands).

**Source.** Owed card feat388-auto-box, answered 2026-12-17.
