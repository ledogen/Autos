---
id: FEAT-75
type: feature
status: open
severity: minor
opened: 2026-08-25
updated: 2026-12-22
source: owner, 2026-12-22 — "id like to get an interior camera and have the steering wheel animated to complete that perspective. i like driving in first person. the interior is detailed enough just make the wheel spin. leave the dashboard alone or if its simple enough print our current cluster on the dash surface in the car."
relates: ASSET-34, FEAT-49, FEAT-33, FEAT-420, src/camera.js, src/vehicle-model.js
---
lane: cockpit lane (branch worktree-agent-a0b495fb5e1e5dc0e)

# FEAT-75: Cockpit camera

## Next steps
Built; under DEC-810 the owner drive is feedback, not a gate. Close once the P5 branch lands.

## Summary
A third view on the view key, chase → hood → cockpit, at the driver's eye. The `SteeringWheel` node turns with
the front-wheel steer angle. The live gauge cluster is drawn on the dash binnacle, and the 2D overlay steps aside
while the cockpit view is on.

## Description
### Eye (body space: x right, y up, −z forward; ranger.py → body is x = x, y = Z − 0.651, z = −Y)
- **(−0.355, 0.749, 0.32)**, that is ranger.py (−0.355, −0.32, 1.40), on the driver's centreline (SEAT_X), 0.545 m above
  the cushion and 0.58 m behind the wheel hub (SW_AT Y 0.261). (First pass: 0.819, 0.24; the visors cut the road.)
- The resting gaze is pitched **4.6° down** (−0.08 rad): the 60° frame runs to 34.6° down, the cluster's bottom edge is at 33°.
- ranger.py: the wheel hub moved 30 mm down and 30 mm back, smaller, so the dials read through the rim's upper opening;
  the rim has 16 segments; the A-pillars' inner faces are dark trim.
- **FOV 60° vertical** (the game camera's, unchanged). **Near plane 0.05 m only in the cockpit view** (0.1 in every
  other view). At 0.1, the top of the near plane cuts the headliner once the look pitches up past ~0.3 rad. At 0.05,
  the near plane's farthest corner is 58 mm from the eye, short of the headliner's 86 mm.
- Look: the hood view's drag and right-stick look (±2.5 rad yaw, ±1.0 rad pitch, the same re-centre).
- No persistence: no view persists (each boot starts in the chase).
- Audio: the cockpit counts as the cab, the same as the hood (FEAT-120 `setCabView`, the engine's chase brightness off).
### Steering wheel
- Rotation is the node's rest quaternion × a rotation about node-local Y by `steerAngle × steeringRatio`. That costs
  one quaternion per frame in every view. Positive steer (left) turns it counter-clockwise as the driver sees it,
  verified numerically: the rim's right side rises.
- **steeringRatio 17 [DEFAULT]**. data/ranger.js has no ratio, and physics never needs one, so it lives in
  data/vehicle-models.js (visual data). 17:1 is a typical early-2000s power rack. The 0.52 rad lock comes out at
  8.8 rad, or 1.4 turns.
- Models without the node, or without `steeringRatio` in their spec, skip it.
### Dash cluster
- The modelled "cluster face" box (ranger.py, Y 0.383) sits INSIDE the binnacle solid (rear face Y 0.341–0.361), so
  it never shows. The live #cluster canvas goes on the binnacle's driver-facing face instead. Its spec is
  `cluster: { x0 −0.552, x1 −0.158, y0 0.975, y1 1.142, z −0.335 }` (glTF frame). The quad is 0.322 × 0.167 m,
  sized to keep the canvas's aspect.
- It is a CanvasTexture on an unlit, non-tone-mapped quad. It re-uploads only when the cluster repaints
  (`GaugeCluster.paints`), and it is hidden outside the cockpit view. The 2D overlay goes `visibility: hidden` in
  the cockpit view. visibility, not setVisible: setVisible would stop the drawing.

## Tracker
- [x] A camera mode that puts the eye inside the cab, with the dash, wheel and A-pillars in frame
- [x] Body-locked (it rides pitch and roll)
- [x] Near plane close enough that the dash does not clip
- [x] No mode-switch snap (CAM-03): leaving it glides through the chase hand-off like the hood
- [x] Steering wheel turns with the steer angle
- [x] Live cluster on the dash in cockpit view
- [ ] Owner drive: seat feel (eye, pitch, FOV)

## Decisions
- 2026-12-22, owner: a third stop in the view cycle; animate the wheel; "leave the dashboard alone or if its simple
  enough print our current cluster on the dash surface in the car" (done: simple).

- 2026-12-22, lane P5 (DEC-810 rule 3): the cabin is lifted to dark gray in the cockpit view only (`cabin` in data/vehicle-models.js);
  the .glb keeps its near-black, tuned for looking in through the glass.

## Open questions
None. (A parked drag holds in the hood and cockpit views since FEAT-420, 44a1871d.)

## Files
`src/camera.js` · `src/vehicle-model.js` · `src/cluster.js` · `src/main.js` · `data/vehicle-models.js` · `test/camera-follow-clock.mjs`

## Log
- 2026-08-25: opened with the eye estimate (−0.355, 0.79, −0.05) car-local.
- 2026-12-22: built (see Description). In-browser check (seed 4242): the SteeringWheel node sits at body
  (−0.355, 0.397, −0.291), exactly ranger.py's SW_AT through the mapping. The dash quad is at (−0.355, 0.408,
  −0.335). Shots: wip/cockpit/. The gate camera-follow-clock now presses the view key: chase → hood → cockpit →
  chase, and checks the near plane goes 0.05 → 0.1.
- 2026-12-22, lane P5: the cab reads in daylight (`cabin` colors, eye, wheel, A-pillar trim; the sun leak along the windshield's
  foot is gone but for a thin line). In the browser: a parked drag held 0.80 rad for 3 s and re-centred on throttle. Same lane,
  truck lights: the red tail pool now scales with darkness from zero, so none at noon; the night pool (DEC-748) is unchanged.
