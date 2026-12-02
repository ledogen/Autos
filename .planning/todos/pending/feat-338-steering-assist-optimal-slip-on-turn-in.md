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
Owner approved both on 2026-12-02 (DEC-596): the oversteer assist at half strength and the stick-to-turning-force map. Land `land/feat-338-steering-assist` (branch, not on main yet); then the ticket can close.

## Summary
Owner: "We should revise the steering assist so that on turn in it chooses the optimal angle before understeer starts occurring. However, when you're catching a slide it needs to allow you to go to full walk. The intention would be that this is for more novice driving game players who are not used to an analog stick unlocking the full range of motion of the steering. Team Engie has a good version of this that seems relatively advanced, so do some research on that."

## Tracker
- [ ] Research note on the reference implementation
- [ ] Proposal card answered by the owner
- [ ] Build + owner feel

## Decisions
- 2026-12-02, owner (cards feat338-oversteer-half and feat338-stick-force-map, DEC-596): "Good at half strength: keep it" and "Good: land it".

## Log
- 2026-11-28 — minted from the inbox note.
- 2026-11-28 — owner named the reference: "BeamNG. Drive".
- 2026-12-02: owner drove the branch and approved both (DEC-596). Not on main yet, so the ticket stays open until it lands.
