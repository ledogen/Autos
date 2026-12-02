---
id: FEAT-345
type: feature
status: open
severity: minor
opened: 2026-11-30
source: owner, 2026-11-30 — the full listen of the dashboard's Sounds tab (FEAT-120), every card answered. This ticket is the src/ half of it; the takes were cut the same day.
relates: FEAT-120, FEAT-344, FEAT-341, FEAT-162, FEAT-131, FEAT-288, FEAT-50, src/knock-audio.js, src/contact-audio.js, src/ambient-audio.js, src/phone-audio.js, src/result-audio.js, src/pump-audio.js, src/glass-audio.js, src/main.js
---
lane: unplaced

# FEAT-345: Sound pass round two (the code changes)

## Next steps
On main since 2026-12-01 (0e5e4b38); rank missed (de7c1509), the renders box (8b88df1e) and the reverse whine (`src/gearbox-audio.js`, landed 2026-12-01) are all in. The whine is matched to the reference numerically and has never been heard: take `wip/audio/reverse-gear-and-diff-whine/synth-reverse-saw-matched.wav`. Nothing is left to build. For the owner's ear: the reverse whine (level `REV_LEVEL` 0.1 is a guess; the reference's 1.26 kHz bump is the next lever), the rank-missed level (0.8, a guess) and that it shares its take with fragile-cargo hits; all bed levels; strap-break on cancel; pump register and coin overlap.

## Summary
On 2026-11-30 the owner listened to every card on the Sounds tab. The takes were recut the same day (FEAT-120 log). This ticket covers the parts that need code: synth tweaks, a silent rod knock, removals, gating and level changes. Sample playback for the recorded takes is FEAT-344, not this ticket.

## Description
### Synth tweaks (owner's words in quotes)
- **Charge blast** (`charge-audio.js`, on `proto/feat-326-boss`, FEAT-341): "could use a little more white noise it sounds like a tom drum".
  - The sine pomf (170 → 42 Hz) dominates.
  - Raise the noise puff and lengthen its decay so the blast is broadband.
  - Change it on the boss branch only. It is not on main.
- **Engine seize bang** (`knock-audio.js playSeizeBang`): "should be sharper crack".
  - The hit today is noise lowpassed at 4 kHz with a 250 ms decay.
  - Sharpen it: open the lowpass or switch it to a highpass, and add a ~5 ms broadband crack at the front with a shorter decay.
- **Landing thud** (`contact-audio.js playLanding`): "fast decaying white noise on the hit. like rubber slapping the road".
  - Add a broadband noise burst of about 30–60 ms, with a fast exponential decay, at touchdown.
  - Scale it with `s`, like the rest of the hit.
- **Reverse whine** (FEAT-120 card): "needs more square or sawtooth".
  - The owner's reference is on the card: `reference-honda-prelude-reverse-whine-never-ships.mp3`. Use it for ear and spectrum only; it never ships.
  - Its spectrum is a full harmonic series up to about 4.8 kHz. A **sawtooth** fits, because it carries every harmonic. A square carries only the odd ones.
  - Rebuild the prototype on a sawtooth at the mesh rate. Lowpass it to taste and match it against the reference.
  - It is still a prototype (`tools/audio-proto/proto-b2.js`). The voice is not in `src/` yet.

### Bug: the rod knock is silent
`knock-audio.js` builds the impulse train as a PeriodicWave (the browser's wavetable oscillator) with 2048 equal harmonics.
- The browser **normalises** a PeriodicWave to a peak of 1 by default, so each harmonic ends up at about 1/2048.
- The 1.8 kHz bandpass (Q 6) passes only a few of them.
- Measured offline (10 % engine, full throttle, 800 → 4000 rpm), the knock peaks at **−53 dBFS**. That is effectively silent, in game and on the Sounds tab. It is why the owner hears nothing on ▶.
- **Fix:** build the wave with `{ disableNormalization: true }` and scale the harmonics so the train peaks near 1 at the bandpass output. Or keep the normalisation and add the missing ~45 dB to `KNOCK_LEVEL`.
- Re-render it. A copy of today's render, 30 dB louder, is on the card.

### Removals
- **Result tick train:** "get rid of result tick train completely. the money sounds from sonniss can serve this purpose".
  - Delete `playTickTrain` from `result-audio.js`, and its call at main.js ~7869.
- **Miss thud:** "get rid of miss thud".
  - Delete `playThud` from `result-audio.js`, and its call at main.js ~7854.
- **Pump nozzle:** "get rid of pump nozzle. ill try to get a flowing gas sound for this".
  - Delete `playNozzle` from `pump-audio.js`, and its calls at main.js ~4015, ~6273 and ~6756.
  - The `_pourStop` stand-in at 4015 becomes FEAT-344's glug.

### Money (coins from the library)
The owner wants these:
- `Coins_Drop_Carpet_06` **when you get paid**;
- `Coin_Wood_Table_Singles…` **when you pay for something**.

They take over the tick train's job. The takes are on the "Payout coin and grade stingers" card. They play through FEAT-344's sample player, so this row lands with it or after it.
- The paid hook is the result card's dollar rows (main.js ~7849 `playCoin`). The synth coin GOES (owner, 2026-11-30: "coins: old sounds go"): delete `playCoin`, and the carpet drop plays there instead.
- The paying hook is every `economySystem.spend` the player causes: pump sale, shop buys and service.

### Rank missed (was "Glass break (rank tile)")
- The owner offers `mug-tile-break-1s` (the first second of MUG_Tile_Floor_Drop_and_Break) as the replacement for `glass-audio.js playGlassBreak`.
- It plays through the sample player (FEAT-344), on the same hook.

### Gating and levels
- **Bush crash** (new FEAT-120 row): "we should add a row for crashing through a bush. similar white noise base is fine. speed dependent".
  - A white-noise base like the grass hits, plus a burst when the truck enters a bush. Level and brightness rise with speed.
  - Trigger: the bush soft drag in main.js (~11418, `propSystem.bushDragForce` returns non-zero while the chassis overlaps a bush).
  - The grass swish itself is unchanged (owner: "nevermind what i said its good on all grass").
- **Night crickets:** "reduce in game volume by 20%". Set `CRICKET_LEVEL` 0.03 → 0.024 in `ambient-audio.js`.
- **Phone ring:** "phone should only ring once in game (ring-ring)". Set `CYCLES` 6 → 1 in `phone-audio.js`: one double burst, then it stops.

### New ambience (library takes on the FEAT-120 cards; they play through FEAT-344's sample player)
- **Day birds:** two MAFX001 loops, quiet, daytime only, faded by the day clock.
- **Campfire:** `campfire-firewood-small-03-loop` while the fire is lit. It fades out when you go to sleep.
- **Camp sleep zip:** `camp-sleep-coat-zipper` when you go to sleep at camp.
- **Stream ambience:** both layers quiet.
  - Far layer: *Rapid small river flow 02*, when near a stream.
  - Near layer: *Calm small river flow 01*, on the bank or in the water.
  - Distance comes from the water system's stream geometry.
- **Job site:** *Hammer on Wood*, a quiet ambience when near the job-site POI (owner: "construction site = job site. quiet ambiance when near the poi").

## Tracker
- [x] Charge blast: more noise (on main: `src/charge-audio.js` puff 5 kHz → 400 Hz, gain 1.1, 1.0 s)
- [x] Engine seize: sharper crack (`src/knock-audio.js:69-81` highpass 1.5 kHz, 12 ms crack)
- [x] Landing thud: fast noise slap on the hit (`src/contact-audio.js:101`)
- [ ] Reverse whine: sawtooth voice in `src/gearbox-audio.js` (`updateReverseWhine`, wired in main.js beside the knock), spectrum fitted to the reference (worst third-octave error 5.5 dB below 4.8 kHz); gate `test/reverse-whine.mjs`; NOT judged by ear: the owner's listen is the tick
- [x] Rod knock audible (`src/knock-audio.js:37` `disableNormalization`, level 0.25); its ▶ back (`tools/dashboard/app.html:1096` `knock-sweep`) on the FEAT-120 card (the `knock-sweep` driver was deleted from `tools/dashboard/app.html` in 089fe6de: re-add it from git)
- [x] Tick train, miss thud, pump nozzle and synth coin removed (no `playTickTrain`/`playThud`/`playNozzle`/`playCoin` left in `src/`)
- [x] Coins on paid and on paying (with FEAT-344) (`src/main.js:7712`, `:8276` paid; `_pay` at `:6574` paying)
- [x] Rank missed: the mug-break take (with FEAT-344) (`src/main.js` `_updateRankTimer`, once each time the band under the arrow gets worse; gain 0.8 is a guess; by ear only)
- [x] Bush crash: a new voice on the bush overlap, speed dependent (`src/ambient-audio.js:124` `playBushCrash`, called at `src/main.js:11747`)
- [x] Crickets −20 % (`src/ambient-audio.js:33` 0.024)
- [x] Phone: one ring (`src/phone-audio.js:52` `CYCLES = 1`)
- [x] Day birds, campfire, camp zip, stream and job-site ambience (with FEAT-344) (`src/main.js:6602-6613` beds, `:7822` zip)
- [x] An offline render of each changed voice on its FEAT-120 card: the seize, landing, phone and knock cards play the changed src code on ▶ (no take, one ▶ per row, DEC-571); the bush crash has no ▶ hook, so its take is the render (2026-12-01)

## Links
- FEAT-120: the cards, with each "Owner's ear, 2026-11-30" bullet.
- Offline renders: `node tools/audio-proto/drive.mjs tools/audio-proto/scenarios/<name>.js <out.wav>` for sustained voices (an OfflineAudioContext stepped at 60 Hz; needs a Vite on PORT, default 3990). Scenarios used for the 2026-11-30 takes: tyre rolling, rim grind, dirt tear, screech, knock, paper, tunnel reverb, engine key-off. `tools/audio-proto/offline.mjs` covers one-shots.

## Log
- 2026-11-30: minted from the owner's listen. Takes cut the same day; this is the code half.
- 2026-11-30: owner answered the coin and the job-site questions (DEC-571).
- 2026-11-30: owner withdrew the grass gate ("its good on all grass") and asked for a bush-crash row instead.
- 2026-12-01 — orchestrator: landed on main 0e5e4b38; follow-up lane started for the bed's POI choice and the stream poll cost.
- 2026-12-01: BUG fixed: the job-site bed took `poiSystem.nearest()` of ANY type and then checked `type === 'workSite'`, so a nearer shop/house silenced it. `PoiSystem.nearest` now takes a `type` filter (poi.js), main.js `_stepAmbienceBeds` asks for 'workSite'. Gate `test/poi-nearest-type.mjs`.
- 2026-12-01: MEASURED the 4 Hz stream poll headless (3 random seeds, 600 polls each at 24 m/s through fresh cells). Cold, nothing prebuilt: median 0.04 ms, p99 2.6-3.6 ms, worst 4-8 ms on a new cell, 45-51 ms on the very first poll (first water-cell build + JIT). Warm: worst 0.14-0.22 ms. The cold cost is the water-cell build (streamMaxLength 1400 m margin = 9x9 cells), which terrain chunk carving (terrain.js:1365 `streamsNear`) already pays ahead of the car; with an 800 m terrain-like query run first the poll is worst 0.17-0.25 ms. So the poll itself is not the hitch. No change. Unverified in-browser (no Chrome allowed): whether a hitch exists comes from the shared cell build, not this poll.
- 2026-12-01: Tracker re-ticked against main's code. Not built: rank missed (no hook plays the take), reverse whine in src/ (prototype only). Offline renders unchecked.
- 2026-12-01: rank missed wired in main.js `_updateRankTimer`: `money/rank-missed` (gain 0.8, a guess) plays once each time the band under the arrow gets worse. That is the old `_rtBreakLetter` event (FEAT-87 4273b443; hook deleted with the letter tile in FEAT-342/DEC-560). By ear only: no gate observes played samples.
- 2026-12-01: renders box closed. The ▶ cards already play the new code; bush crash take rendered (`tools/audio-proto/scenarios/bush-crash.js`).
- 2026-12-01: reverse whine built on `land/feat-345-reverse-whine` (not landed). Reference decoded and analysed headless (whine passage 106-114 s, f0 490-830 Hz): harmonics fall as 1/k to ~1.1 kHz, then roughly -4 dB at 1.6 kHz, -9 at 3.2, -16 at 4.5. Voice = sawtooth at 17 x rpm/60 Hz, 2nd-order lowpass 2.3 kHz Q 0.7, 12 % wobble at mesh/25, louder under throttle. Shaft speed read off the wheels x final drive x reverse ratio (3.40 for the M5OD-R1), silent for an automatic or out of reverse. Worst third-octave error 5.5 dB (the reference has a bump at 1.26 kHz and a dip at 1.6-2 kHz the synth lacks). Not heard by anyone; a spectral match did not make the starter sound right either.
- 2026-12-01 — orchestrator: reverse whine landed on main (cdp-smoke 44 steps and pad-e2e green on the branch tip).
