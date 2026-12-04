---
id: BUG-294
type: bug
status: open
severity: minor
opened: 2026-12-02
source: owner, tracker inbox 2026-12-02 — "On the new sounds: the starter motor is too loud. The shutdown is way too loud. While cranking there's another ticking sound that I can still hear behind the Tacoma crank audio. I don't know what that is."
relates: FEAT-345, FEAT-344, FEAT-346, FEAT-120, src/engine-audio.js
---
lane: unplaced

# BUG-294: Starter and shutdown sounds too loud, and an unknown tick under the crank

## Next steps
On main since 2026-12-02 (80756a1d). Left: an owner listen to the starter (-10 dB), shutdown (-19.5 dB) and the crank without the tick. Dials `STARTER_GAIN_DB`, `KEYOFF_GAIN_DB` in `src/engine-audio.js`.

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
