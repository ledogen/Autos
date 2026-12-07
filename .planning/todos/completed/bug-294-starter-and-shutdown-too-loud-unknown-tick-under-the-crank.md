---
id: BUG-294
type: bug
status: closed
severity: minor
opened: 2026-12-02
source: owner, tracker inbox 2026-12-02 — "On the new sounds: the starter motor is too loud. The shutdown is way too loud. While cranking there's another ticking sound that I can still hear behind the Tacoma crank audio. I don't know what that is."
relates: FEAT-345, FEAT-344, FEAT-346, FEAT-120, src/engine-audio.js
---
lane: unplaced

# BUG-294: Starter and shutdown sounds too loud, and an unknown tick under the crank

## Next steps
Closed 2026-12-07: landed on main (merge c3d0308b, DEC-649); main-check green (gates 61/61, cdp-smoke 48, pad-e2e ALL OK). The owner tuned it by ear: "it sounds fine as is".

## Summary
After the sound pass the starter motor and the shutdown are too loud. During cranking a second ticking sound plays behind the Tacoma crank take, and the owner does not know what it is.

## Description
The owner's words are in the source line. Three separate items: starter level, shutdown level (the owner says "way too loud"), and an unidentified tick during the crank. The tick may be an old synthesised voice still playing under the recorded take. FEAT-346 (engine sim driven start and stop) is post alpha and separate.

## Tracker
- [x] The tick identified and removed or explained (engine-sim crank rows, `test/crank-sounds.mjs`)
- [x] Starter level lowered (-10 dB)
- [x] Shutdown level lowered (-19.5 dB)
- [ ] Owner listen

## Files
`src/engine-audio.js` · `test/crank-sounds.mjs` (gate) · `test/measure-start-stop-levels.mjs` + `test/lib/audio-level.mjs` (rainy-day level table, needs ffmpeg) · `test/gates.mjs`

## Log
- 2026-12-02: minted by the intake scribe from the owner's inbox note. No code touched.
- 2026-12-02: levels at the world bus (volume 0.5), dBFS rms: idle -47.4, 3000 rpm light -16.9; chugs -34.4 -> -44.4, head -44.7 -> -54.8, catch -26.1 -> -36.1, key-off -27.7 -> -47.2 (peak -11.0 -> -30.5). The tick: the engine-sim unfired crank rows (`vulcan30_crank_dry` 200 rpm, `crank500_dry`) played under the Tacoma take (`updateEngineAudio`, was `crankOn || keyOff`); 3 pulses/rev = 10-13 Hz at 200-250 rpm, same rate as the 80 ms chug loop. No synthesized starter is left. Now key-off only. Gate fails on old code with exactly those two rows. Unverified: the ear.
- 2026-12-02: on main: landed on main (80756a1d).
- 2026-12-03: owner listen (card `bug294-start-stop-levels-listen`), verbatim: "Sound is firing much too late. The moment I hear the first chug of the starter sound is when the engine actually catches in game. I think I still hear the ticking sound, so restore the engine sound you removed. I think it's fine if the starter plays over that ticking sound. It'll sound fine."
- 2026-12-04 (branch land/bug-294-starter-timing, 37fb5d94): RESTORED the engine-sim crank rows under the starter (`updateEngineAudio` back to `crankOn || keyOff`; reverses that part of 92a7a9b3; gate rewritten to the restored contract). Head now starts at its buffer offset 13 ms, past its 13.7 ms of digital silence (`HEAD_LEAD_S`, `playSample` `from`). No other timing or level changed.
  DEC-571 tension: its Ruling holds "i hear the key turning before the start. start the sample later". That asks for the sample to begin later; this note says it fires too late. Only the silence trim satisfies both; any change of the start time is the owner's call.
  Timing: sim, wall clock, headless run (`test/measure-starter-timing.mjs`, 4 runs): keydown to `cranking` 18-31 ms (a frame or two), catch take started 251-266 ms after keydown, `running` 267-282 ms: the crank is 233 ms, as in the sim. The head and chug `start()` calls were NEVER logged: headless Chrome's audio clock is frozen (ctx.currentTime 0.006), `audioClockLive()` is false, so the starter does not play there; the output tap read -120 dBFS. So the run proves the sim side only; the starter's onset at the output is NOT measured (no headless Chrome per DEC-630). Code: scheduled offset 0 ms, head played at press, chugs at head end (~32 ms after the trim, was 45 ms), no attack ramp.
  Level (offline, world bus, volume 0.5): head -53.2 dBFS; chugs -44.4; crank rows ~-59 (`vulcan30_crank_dry`, 15 dB under the chugs); catch first 20 ms -45.9, first 100 ms -40.6, 100-300 ms -31.8. So the chugs sit 3 dB above idle (-47.4) and only 3.8 dB under the catch's opening, but 12.6 dB under its body; the catch swells within 100 ms of the 250 ms crank's end. Hypothesis held in part: the catch is the first loud thing.
  Unverified: the ear, the browser output onset, a cold first start (`ensureSamples` runs at the first gesture; `startCrankAudio` returns silently until the takes decode, `src/engine-audio.js` ~655), not measured.
- 2026-12-04: owner (DEC-633), verbatim: "Reframe my last request as “retrim the starter sample.” To my ear the sound of it starting to crank is after the beginning of the clip." No level change. So the 13.7 ms silence trim above is not what he meant.
  Real onset, offline (ffmpeg; original take `wip/audio/starter-crank-and-catch/tacoma-start-1-healthy-0.25s-crank.wav`; head = 0-45 ms, chugs = 45-125 ms looped, catch from 125 ms, all sample-exact cuts): 5 ms rms envelope: 0-10 ms silence (-120), 15-60 ms a -42 dB spin-up hum (the head, no click, no gap), first chug at 58 ms (rms -30 dB, 12 dB up), 1 ms rms steady at chug level from 12 ms into the chug loop. At the bus the head is -53 dBFS, chugs -44. So the first audible chug came ~58 ms after the clip start (plus 45 ms before the loop, since playback was head then loop), the rest was a faint hum.
  Retrim (`CHUG_LEAD_S` = 12 ms in `src/engine-audio.js`; `loopSample` takes `from`): the chug loop starts on the press at its 12 ms point; the head is no longer played (removed from `NAMES`; `assets/audio/engine/starter-1-crank-head.flac` is still on disk, unused), and the HEAD_LEAD_S trim and `playSample` `from` are gone. Loop = the whole 80 ms buffer, join jump 3e-5 (ch0) / 1e-3 (ch1) against an rms sample step of 8e-3 / 1e-2: 0.00 / 0.10 of a step, seamless. First chug now lands at ~3 ms after the press (was ~58 ms into the clip, 45 + 13 ms after the press: ~58 ms of rate-1 time). Chugs before the catch over the 233 ms crank at rate 1 (two per 80 ms, onsets 15 and 50 ms in the take): before 5 (60, 95, 140, 175, 220 ms), now 6 (3, 38, 83, 118, 163, 198 ms; a 7th at 243 just misses). The playback rate follows crank rpm (floor 0.75), so a slow crank gets fewer.
  Gate `test/crank-sounds.mjs`: the loop starts on the press at offset 0.012, the head is not played. Unverified: the ear.
- 2026-12-06: owner (card `bug294-starter-retrim-listen`, picked "Changes"), verbatim: "You need to advance the clip much further. It still seems like I hear this first starter chug when the engine actually turns over, i.e. the RPM needle jumps from 400 to 900. Advance the audio clip by however the starting delay is on a 100% truck in free roam." (DEC-633 follow-up.)
  Measured (1 ms rms, `starter-3-catch.flac`): the catch take is not silence-then-fire: 0-99 ms is the starter's last chugs (-30 dB), the fire jumps -33 -> -14 dB at 100 ms. `playCatchAudio` runs on the sim's catch (the 400 -> 900 jump), so the chug was heard at the catch and the fire 100 ms after it. Fix: `playSample` gained `from`; `CATCH_LEAD_S` = 100 ms in `src/engine-audio.js`; the fire now lands on the catch (was +100 ms, now ~0).
  Not 250 ms: the 100 % truck's crank (`ignitionCatchTime` 0.25 s) is already spent before the take starts (the chug loop covers it from the press), and the take was cut at 125 ms of the original so only its own 100 ms lead needed skipping. Skipping 250 would eat 150 ms of the fire. Crank time varies with health (0.25 -> 2.0 s) but the take starts at the catch either way, so the trim is constant and follows nothing. Unverified: the ear. Gate green (affected 6).
- 2026-12-06 (owner, live by ear on :3928): "start from bare bones and just bring in one sound". Every layer became a debug switch (`STARTER_LAYERS`), bare bones = the crank recording alone at its own speed. Owner: "the looped portion is so early in the recording that it isnt even cranking". Measured the whole take (5 ms rms): faint lead-in to 230 ms, the starter bites at 235 ms (-13 dB), periodic chugs ~110 ms apart from ~520 ms (peaks 590/700/810), steady from ~880 ms (the catch). The old three cuts took their loop from the lead-in. Now ONE asset, `starter-take.flac` (the whole 1.75 s take), with `loopSample` loop points: crank from 0.585, loop 0.585-0.805, catch from 0.880; all points and the delay/advance shifts are sliders (Vehicle > Drivetrain & Brakes > Ignition & Starter). Owner: "it sounds fine as is. the starter is loud when you hold it after catch. make it cut in volume like 50% after catch" -> `afterCatchGain` 0.5 on the catch edge. The three old cuts are deleted. DEC-649.
- 2026-12-07: landed (c3d0308b), main-check green. Closed.
