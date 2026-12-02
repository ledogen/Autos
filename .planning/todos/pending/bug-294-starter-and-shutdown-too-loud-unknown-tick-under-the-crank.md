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
Owner listens (branch `land/bug-294-start-stop-levels`). Starter -10 dB, shutdown -19.5 dB, engine-sim crank rows muted while cranking. Dials: `STARTER_GAIN_DB`, `KEYOFF_GAIN_DB` in `src/engine-audio.js`. Open call: the idle itself is only -47 dBFS rms at volume 0.5, so these targets are quiet in absolute terms; if the new starter is too soft, raise the constants, not the ratio.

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
