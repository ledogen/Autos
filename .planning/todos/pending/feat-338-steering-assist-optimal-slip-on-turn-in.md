---
id: FEAT-338
type: feature
status: open
severity: minor
opened: 2026-11-28
source: owner, tracker inbox 2026-11-28
relates: steering assist, src/tire.js (Pacejka peak), src/physics.js, input
---
lane: unplaced

# FEAT-338: Steering assist: cap turn-in at the peak-grip slip angle, full lock when catching a slide

## Next steps
Research first: the reference is **BeamNG.drive** (owner, card feat338-steering-assist-reference, 2026-11-28; the dictated note read "Team Engie"). Study its steering assists (understeer reduction / oversteer reduction, steering limiting by slip angle). Then a proposal card before building: on turn-in the assist limits the front slip angle to just short of the Pacejka peak; with the rear sliding (counter-steer) the full range unlocks. For novice players on an analog stick.

## Summary
Owner: "We should revise the steering assist so that on turn in it chooses the optimal angle before understeer starts occurring. However, when you're catching a slide it needs to allow you to go to full walk. The intention would be that this is for more novice driving game players who are not used to an analog stick unlocking the full range of motion of the steering. Team Engie has a good version of this that seems relatively advanced, so do some research on that."

## Tracker
- [ ] Research note on the reference implementation
- [ ] Proposal card answered by the owner
- [ ] Build + owner feel

## Log
- 2026-11-28 — minted from the inbox note.
- 2026-11-28 — owner named the reference: "BeamNG. Drive".
