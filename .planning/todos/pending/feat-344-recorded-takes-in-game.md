---
id: FEAT-344
type: feature
status: open
severity: minor
opened: 2026-11-29
source: owner, 2026-11-29 — the first field session (Zoom H1n, 40 clips) with per-clip notes on where each sound plays.
relates: FEAT-120, FEAT-345, FEAT-50, FEAT-96, FEAT-97, FEAT-33, src/pump-audio.js, src/contact-audio.js, src/engine-audio.js, src/main.js
---
lane: unplaced

# FEAT-344: Recorded takes in game (2026-11-29 field session)

## Next steps
On main since 2026-12-01 (9018f263, plus bb147801 removing a leftover `ensureStarter()` call). Awaiting the owner's ear. `STARTER_REF_RPM = 200` is a guess. Open: stall take (checked 2026-12-01: still no take and no stall voice; `src/engine-audio.js:656` says so).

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
- **Ratchet strap click:** plays on accepting a freight or fragile job: `tote-slide-then-tighten` (the 1 s tote
  slide, then the ratchet; owner confirmed 2026-11-30).
- **Ratchet strap release:** the strap breaking, on freight or fragile delivery: `strap-break-compressed`.
- **Fuel can glug:** `glug-0124-2s`, the jerry can and emergency-gas pour. Today `_pourStop` in main.js plays
  `setPumpFlow` as a stand-in.
- **Service shop ambience:** takes from `wip/audio/_layers/shop/` (the field takes plus `lib-*`: miter saw, tyre
  change, socket wrench, air blow gun) at 1.5–5 s gaps. Pick a TOOL first, never the same one twice running, then a take. Only while the
  service shop menu is open, and only during daytime hours on the day clock.
- **Collision:** all six `truck-body-impact-metal` hits (owner, 2026-11-30: "really good"), a random one of the
  two per size, sized small / med / big by `maxContactImpulse()`. Big hits can add a `layer-debris-falling` take.
- **Bump stop:** `1-low` / `2-med` / `3-high` from `bump-stop-clunk`, sized by the existing peak force
  (2–30 kN). Each take already holds the synth thump with the recording 9 dB under it, so it REPLACES
  `playBumpStop`'s sine (owner: the synth does the lifting, the recording stays quiet).
- **Handbrake:** `lc-pull-0097` and `lc-release-0097` on the handbrake input (owner approved 2026-11-30). Note the pump register
  already fires on handbrake-down.
- **Engine key-off:** `tacoma-keyoff-1-cut-before-screech` when the key is turned off (owner's pick 2026-11-30).
  Never on a stall: that needs its own recording.
- **Starter:** the Tacoma parts in `wip/audio/_layers/starter/`: `1-crank-head`, then `2-crank-loop-2-chugs` looped
  for the crank time (`ignitionCatchTime` 0.25 s → `ignitionCatchTimeWorn` 2.0 s by engine health), then `3-catch-and-flare`
  at the catch (owner, 2026-11-30: loop the chugs to match the in-game crank time). The current library starter
  (`STARTER_FILE`, engine-audio.js) is the slot. Split crank from catch, and play the crank at
  `rpm / recordedRpm` as FEAT-120's Starter card describes.

### Arc trial
Freight and fragile acceptance and delivery are mission hooks. If the arc trial (FEAT-325) has changed
them on `proto/arc-trial`, wire to whatever the job flow on main is, and leave the trial branch alone.

## Tracker
- [x] Sample player (one-shot + loop, random take, pitch/gain jitter, camera-aware mix)
- [x] Pump motor bed on the pump interface
- [x] Strap tighten on freight/fragile accept; strap break on delivery
- [x] Glug on the jerry-can / emergency-gas pour
- [x] Shop ambience in the service shop menu, daytime only
- [x] Collision hits by size (after the owner's pick)
- [x] Bump-stop takes (after the owner's pick)
- [x] Handbrake pull / release
- [x] Recorded starter crank and catch; key-off take
- [x] Takes promoted to `assets/audio/`, shipped by the vite copy plugin, FEAT-120 cards set to shipped

## Open questions
- A stall has no take yet. It needs a recording (a manual stalled in gear).

## Log
- 2026-11-29: minted from the owner's field-session notes. Takes cut and on the FEAT-120 cards.
- 2026-11-30: the owner's picks after the full listen: all six collision hits, three bump-stop sizes over the synth, the compressed strap break, the trimmed starter and the key-off. Takes recut on the FEAT-120 cards.
- 2026-12-01: lane C built it all on land/feat-344-recorded-takes (src/sample-audio.js; takes in assets/audio/<dir>/, FLAC). Collision sized by the landed impact's Δv, not raw impulse. Unheard.
- 2026-12-01 — orchestrator: landed on main 9018f263; bb147801 fixed audio-clock-guard (leftover ensureStarter call).
