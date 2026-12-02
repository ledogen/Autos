---
id: DEC-585
status: standing
decided: 2026-12-01
area: physics
governs: FEAT-338, src/vehicle.js, src/steer-assist.js, src/gamepad.js, steering assist, oversteer assist, centre softening, steer curve
supersedes:
---

# DEC-585: Assists, second round: oversteer assist halved, the stick scaled to maximum turning force, centre softening only with the steering assist off

**Ruling.** The owner, on card `feat338-assists-drive`, 2026-12-01, choice "Not right":

"Oversteer assist is a little bit too strong. It tends to result in a little bit of a tank slapper. It keeps it under control but it's definitely sporty on the correction. I think if you just turned it down 50% it would work pretty well. I feel like even with steering assist on we end up in oversteer situations pretty quickly but I guess it's not really designed to prevent that. Actually, what I would like to try is we scale the entire stick range between zero and maximum turning force. That gives us more headroom for oversteer, inherently. Keep center softening a steering assist off setting only"

**Why.** The oversteer assist over-corrects into a tank slapper. Mapping the whole stick onto zero to maximum turning force uses the stick's travel for force the tires can actually make, which leaves room before oversteer.

**Replaces.** Nothing standing: the two assists are on a branch (`land/feat-338-*`), not on main. It changes that build before it lands.

**Source.** Owed card `feat338-assists-drive`, answered 2026-12-01.
