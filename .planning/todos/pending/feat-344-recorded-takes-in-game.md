---
id: FEAT-344
type: feature
status: open
severity: minor
opened: 2026-11-29
source: owner, 2026-11-29 — the first field session (Zoom H1n, 40 clips) with per-clip notes on where each sound plays.
relates: FEAT-120, FEAT-50, FEAT-96, FEAT-97, FEAT-33, src/pump-audio.js, src/contact-audio.js, src/engine-audio.js, src/main.js
---
lane: unplaced

# FEAT-344: Recorded takes in game (2026-11-29 field session)

## Next steps
Owner: review the candidates on the dashboard's Sounds tab (FEAT-120 cards) and say which hits to keep.
Then a lane builds the wiring below. The pump, strap, glug and shop rows need no further pick and can start now.

## Summary
The game's sounds are all synthesized today, except the engine bakes and a library starter. The owner
recorded a session and said where each sound plays. This ticket adds sample playback for one-shots and
loops, and wires each take to its trigger. The takes live on the FEAT-120 cards in `wip/audio/<card>/`.
They are promoted to `assets/audio/<card>/` when wired, and the vite copy plugin must ship them
(see project_pages_only_asset_bugs).

## Description
### Shared piece
One small sample player: fetch and `decodeAudioData` once (the pattern is already in `engine-audio.js`),
then play a buffer through the camera-aware mix with ±5–10 % pitch and ±3 dB gain. When a sound has
several takes, pick a different one from last time (FEAT-120 § How to source). Ship as FLAC or OGG.

### Triggers (owner, 2026-11-29)
- **Pump motor:** entering the pump interface plays `1-spin-up`, which hands straight to `2-loop`. The loop
  runs while the interface is open. Leaving plays `3-shutoff-wind-down`, crossfaded about 30 ms off the loop.
  It sits UNDER the existing nozzle and `setPumpFlow` sounds, which stay as they are. The hook is
  `fuelStop.open` in main.js and its close/reset.
- **Ratchet strap click:** plays on accepting a freight or fragile job. The owner suggests the tote slide,
  then the ratchet (`tote-slide-then-tighten`).
- **Ratchet strap release:** the strap breaking, on freight or fragile delivery (take A or B, owner's pick).
- **Fuel can glug:** the jerry can and emergency-gas pour. Today `_pourStop` in main.js plays
  `setPumpFlow` as a stand-in.
- **Service shop ambience:** random takes from `wip/audio/_layers/shop/` at 1.5–6 s gaps. Only while the
  service shop menu is open, and only during daytime hours on the day clock.
- **Collision:** the owner's picks from `truck-body-impact-metal`, played as a random one per hit, sized
  small / med / big by `maxContactImpulse()`. Big hits can add a `layer-debris-falling` mix.
- **Bump stop:** the owner's picks from `bump-stop-clunk` (`rec-*`), replacing or layering under
  `playBumpStop`, sized by the existing peak force (2–30 kN).
- **Handbrake:** `lc-pull-0097` and `lc-release-0097` on the handbrake input. Note the pump register
  already fires on handbrake-down.
- **Starter:** the Tacoma cold-start takes for the crank and the catch. The current library starter
  (`STARTER_FILE`, engine-audio.js) is the slot. Split crank from catch, and play the crank at
  `rpm / recordedRpm` as FEAT-120's Starter card describes.

### Arc trial
Freight and fragile acceptance and delivery are mission hooks. If the arc trial (FEAT-325) has changed
them on `proto/arc-trial`, wire to whatever the job flow on main is, and leave the trial branch alone.

## Tracker
- [ ] Sample player (one-shot + loop, random take, pitch/gain jitter, camera-aware mix)
- [ ] Pump motor bed on the pump interface
- [ ] Strap tighten on freight/fragile accept; strap break on delivery
- [ ] Glug on the jerry-can / emergency-gas pour
- [ ] Shop ambience in the service shop menu, daytime only
- [ ] Collision hits by size (after the owner's pick)
- [ ] Bump-stop takes (after the owner's pick)
- [ ] Handbrake pull / release
- [ ] Recorded starter crank and catch
- [ ] Takes promoted to `assets/audio/`, shipped by the vite copy plugin, FEAT-120 cards set to shipped

## Open questions
- Which collision and bump-stop candidates stay (the owner, on the Sounds tab).
- Strap break: take A (first bang only) or B (through the second bang)?
- Key-off and stall: the Tacoma key-off has an evap screech. Two cuts that avoid it are on the Engine
  shutoff card, and a stall needs a recording.

## Log
- 2026-11-29: minted from the owner's field-session notes. Takes cut and on the FEAT-120 cards.
