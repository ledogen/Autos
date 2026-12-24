---
id: DEC-863
status: standing
decided: 2026-12-24
area: physics
governs: FEAT-425, FEAT-159, src/traction.js, data/ranger.js, taSlip, throttle assist, wheelspin
supersedes:
---

# DEC-863: The throttle assist allows a little more slip

**Ruling.** Owner, tracker inbox note 14w6, 2026-12-24: "I think the throttle assist is a little too proactive. We should
allow a little bit more slip."

The agent's number (DEC-810): the assist holds the faster rear at 0.42 slip (was 0.35). Its gain, its speed ceiling, the cases
where it steps aside, and traction control are unchanged.

**Why.** On asphalt the tire's pull peaks at 0.44 slip, so 0.42 lets it work almost to the peak and not past it. On gravel the
tire keeps gaining to 0.67, so the old target held a launch well short of what the ground gives; the new one gives some of it back.

**Replaces.** FEAT-159's `taSlip` 0.35, accepted by the owner in that ticket; it had no record.

**Source.** Owner, inbox note 14w6 on FEAT-425.
