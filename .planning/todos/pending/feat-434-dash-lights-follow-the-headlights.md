---
id: FEAT-434
type: feature
status: open
severity: minor
opened: 2026-12-24
source: owner, 2026-12-24 — "The warning lights should also appear on the cockpit dashboard at night.  We can also tie all the dashboard lights to the headlight state"
relates: DEC-864, DEC-895, FEAT-425, src/cluster.js, src/vehicle-model.js, data/vehicle-models.js
---
lane: DL

# FEAT-434: The dash's lights follow the headlights, and the warning lights are in sight

## Next steps
The orchestrator lands it on `loop/playtest-fixes`, then closes this ticket.

## Summary
In the cockpit view the gauge markings and needles glow while the headlight switch is on and are dark while it is off. A lit
warning light glows either way. The row of four warning lights was hidden behind the steering wheel's hub; it is now in sight.

## Description
The brake, tire, check engine and headlight lamps were drawn and already glowed, but from the driver's eye the hub's top edge cut
the cluster's face at y 1.030 m and the row stood at 1.019 to 1.033 m, by day as well. Low fuel and overheat, off to the left, were
always in sight. The whole face is moved up 16 mm; the cluster's own layout (DEC-284, DEC-391) is untouched.

The glow is one uniform (a number handed to the shader) on the cluster's existing material, set where the headlight mode is applied.
No light is added and no program is built by the toggle. The shader tells a lamp from a marking by its place on the face.

## Tracker
- [x] The four lamps of the row are in sight from the driver's eye, day and night
- [x] Markings and needles follow the headlight switch; a lit lamp does not
- [x] No shader program built by the headlight key with the cockpit view up
- [ ] Landed

## Decisions
- 2026-12-24, owner: DEC-864 as amended.

## Files
`src/cluster.js` · `src/vehicle-model.js` · `data/vehicle-models.js` · `test/ignition-starter.mjs` · `test/feat425-look.mjs`

## Log
- 2026-12-24: built. Pictures and the program count: `node test/feat425-look.mjs --only=lamps --out=<dir>`. Not looked at: the row
  with the wheel turned, when the hub's corner or a spoke can cross it for a moment.
