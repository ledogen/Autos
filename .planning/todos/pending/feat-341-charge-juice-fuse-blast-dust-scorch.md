---
id: FEAT-341
type: feature
status: open
severity: minor
opened: 2026-11-28
source: owner, chat 2026-11-28 evening (boss prototype drive)
relates: FEAT-326, FEAT-120 (sounds), ART-STYLE.md, src/boss-slide.js
---
lane: unplaced

# FEAT-341: Charges: fuse sound, explosion, dust, a scorch mark

## Next steps
Built on proto/feat-326-boss (prototype, never merged): the owner's look and ear on :3889 (throw a charge at a boss slide). Then his call on the scorch mark (not built: no stamp mechanism exists, see Open questions).

## Summary
Owner: "we should start spicing up the charges. i want a fuse sound that dissapates with distance to the charge so it fades as it flies away from you. i want an explosion sound. lets get dust particle effects. maybe we leave a texture stamp on the road where the blast happened. i want cute cartoony explosion. fun playful video game vibes."

## Tracker
- [x] Fuse sound, fading with distance to the charge
- [x] Explosion sound
- [x] Dust particles
- [x] A cartoony blast
- [ ] A scorch mark on the road ("maybe"): not built, the owner's call
- [ ] Cost measured (estimated only: see Log)
- [ ] Owner look and ear

## Open questions
- Scorch mark: the game has no decal or stamp system. The cheap version is a new small draped mesh per blast (a dark faceted
  star of ~13 vertices, each set to the ground height, pushed toward the camera by a depth bias), capped at ~20 and cleared
  with the slide: about 40 lines in boss-slide.js. Owner's call whether he wants it.

## Files
src/charge-audio.js (new: fuse + blast synth), src/boss-slide.js (CartoonBlast, flight positions, onBlast), src/dust.js (burst), src/main.js (wiring)

## Log
- 2026-11-28 — minted by the orchestrator from the owner's boss drive notes.
- 2026-11-28 — lane a built it on proto/feat-326-boss @ 95196bca: fuse (looped hiss + crackle, gain ref/d with ref 2.5 m, lowpass closes
  with distance) and a cartoony blast (pop, pomf, puff, rubble patter) in src/charge-audio.js; CartoonBlast in boss-slide.js (unlit
  faceted fireballs + lit dust balls that pop up and shrink away, 2 instanced draw calls); DustSystem.burst. Affected gates 17/17 green.
  Cost estimated, not measured: 2 draw calls and ~48 instance matrices for ~1.3 s per blast, 4 audio nodes per charge in the air.
  UNVERIFIED: nobody has heard or seen it. Scorch mark not built (Open questions).
