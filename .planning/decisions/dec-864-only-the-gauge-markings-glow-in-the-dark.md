---
id: DEC-864
status: standing
decided: 2026-12-24
area: ui
governs: FEAT-425, FEAT-434, src/cluster.js, src/vehicle-model.js, instrument cluster, dashboard, cockpit view, night, glow, warning light, headlight switch
supersedes:
---

# DEC-864: The dash's markings and needles glow with the headlights on; a lit warning light always glows

**Ruling.** On the cockpit's dash the white and red markings and the needles glow while the headlight switch is on, day or night,
and take only the scene's light while it is off. A warning light that is on glows whatever the switch does, and is in the
driver's sight. Nothing else on the dash glows.
Owner, tracker inbox note 0w7n, 2026-12-24: "The dashboard glows too much in the dark. I think only essentially
the white and red parts of the gauges as well as the needles should glow in the dark. And of course the warning lights."

The agent's reading (DEC-810): the gear and the odometer's digits are white parts of the gauges and glow too. The faces, the
housing and the key switch take the scene's light only, by day as well. This is the cluster on the cockpit view's dash; the
flat cluster on the screen in the other views is unchanged.

Amended 2026-12-24, owner: "The warning lights should also appear on the cockpit dashboard at night.  We can also tie all the
dashboard lights to the headlight state". Before this the markings glowed at all hours whatever the headlights did.

**Why.** The owner's words. The whole cluster was drawn at full brightness whatever the light, its plastic included.

**Replaces.** Nothing recorded: the cluster records so far are about its layout.

**Source.** Owner, inbox note 0w7n on FEAT-425; owner's note of 2026-12-24 on FEAT-434.
