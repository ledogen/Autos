---
id: FEAT-397
type: feature
status: closed
severity: minor
opened: 2026-12-12
source: owner inbox 2026-12-12 (20261213061939-e1tk)
relates: FEAT-189, FEAT-120, src/engine-audio.js, src/exhaust-ir.js, DEC-609
---

# FEAT-397: open headers should sound rougher, not louder

## Next steps
- **Owner's ear on round 5, the ladder** (DEC-762): in game on :3899 (fit each exhaust in the shop), or the takes `r5-<stock|sport|race|open>-<idle|cruise|wot>.wav` on the Sounds tab row "Engine muffler reference". Then land land/feat-397-distortion.

## Summary
Owner, verbatim: "The open headers don't sound obnoxious enough. Can we do the opposite of what the muffler does and boost
certain frequencies instead? Either that or we could try adding distortion, but I'm not sure if that would actually sound
good. I don't want it to be way louder than the rest of the sounds in the game. I just want it to be more distorted, but
the level can be kept limited to 25% higher than the stock engine."

## Description
Today a fitted mod exhaust swaps the muffler's impulse response (`setExhaustIr`, src/exhaust-ir.js; engine-audio.js
`muffler`). Two routes, both on the headers' chain only:
1. **Boost bands:** an EQ after the convolver (BiquadFilter peaking: WebAudio's built-in filter node) lifting the rasp
   band (roughly 1–4 kHz) and the firing-order bark (low mids), the inverse of the muffler's cut.
2. **Distortion:** a WaveShaper (WebAudio's curve-based clipper) with a soft-clip curve, driven harder with load/rpm.
Level ceiling: the headers' loudness ≤ 1.25 × the stock engine's (measure RMS at matched rpm/load, the way
MUFFLER_GAIN_DB was measured), so it is rougher, not louder.

## Tracker
- [~] both routes ON together on the headers (raspHz 2500 / raspGain 0.5, drive 2 in the part ir); no per-route A/B clips: engine not on the Sounds tab, fit the headers in game
- [x] measured level ≤ 1.25 × stock: worst of 6 loops +1.9 dB (cap +1.94), test/exhaust-ir.mjs; louderDb 3 -> 0.8
- [x] owner picks: both routes, round 4 kept (DEC-762)
- [x] volume ladder stock < sport < race < open, equal WOT steps, measured at the output after compressor + clip (test/exhaust-ir.mjs)
- [ ] owner hears the ladder in game

## Decisions
- DEC-609 (the exhaust ladder: open headers loudest and "a lil sketchy")
- DEC-709, DEC-722, DEC-751 (louder, more distortion, then both)
- DEC-762 (round 4 + 10 %, the equal-step volume ladder, sport bassier, race a milder clip)

## Open questions

## Links
- FEAT-189 (power mods), FEAT-120 (sound pass)

## Files
- src/engine-audio.js, src/exhaust-ir.js

## Log
- 2026-12-12: minted from the owner's inbox note.
- 2026-12-13: built and landed on main (merge of land/feat-397-headers 57608ec2): rasp bump 2.5 kHz + tanh soft clip on the headers only; loudness ≤ +1.9 dB vs the 1.25× = +1.94 dB cap (headers louderDb 3 → 0.8, which had reached +3.0 dB); 1–4 kHz +5.1 dB. 104 gates, smoke, pad-e2e green. Open: the owner listens and picks rasp, drive or both.
- 2026-12-13: round 2 (DEC-709, owner: too subtle). CHOICE: headers louder, not stock quieter (stock is already peak-trimmed to about -2 dBFS per engine, so quieting it only moves the whole mix). louderDb 0.8 → 3.5, raspGain 0.5 → 1.2 (raspGain 2.5 was worse: 1–4 kHz fell to +6.2). Vs stock: mean +0.2 → +3.2 dB, worst loop +1.9 → +4.3 dB; 1–4 kHz band +5.1 → +6.9 dB. Race rung mean -1.3, sport -0.2: headers still loudest (DEC-609). Drive unchanged (2). test/exhaust-ir.mjs now asserts worst ≤ +4.5 dB and headers loudest by mean. Stock bit-identical. Open: owner re-listens.
- 2026-12-17 owner, card feat397-listen-3: "Round 3, but louder at full throttle to match round 2" — note: "more distortion and more volume"
- 2026-12-17 (lane au1217, round 4, DEC-751): headers clip k 3.5 up / 6 down + `driveDb` 6 dB makeup after the WaveShaper (new, exhaust-ir.js `driveCurve`). Model (test/exhaust-ir.mjs): full-throttle distortion 9.3 % → 13.9 %, full +0.5 dB vs r2 (+3.5 vs r3), cruise +5.2, idle +6 dB vs r3 (the makeup is post-compressor, so it lifts every throttle). Stock/sport/race untouched. Takes r4-headers-*.wav. Unverified: in game (the model has no compressor).
- 2026-12-18 (lane au1218, round 5, DEC-762): "10% louder" = +1.4 dB (perceived): headers driveDb 6 → 7.4. Ladder at the limiter input (V6, chase, volume 0.5, WOT rms): stock −19.3 / sport −17.8 / race −16.4 / open −15.0 dBFS; WOT peaks ≤ −9.8, so the −3 dBFS limiter never acts. Sport louderDb 3.6 + low shelf +9 dB / 250 Hz (bass tilt +1.8 dB vs stock); race louderDb 3.5 + symmetric clip k 2.5 + 4 dB (1.7 % vs open 9 %). The I4 swap holds the order only at idle (its WOT ladder squeezes to ~2.5 dB). Model is static (rms-detected compressor). Takes r5-*.wav.
- 2026-12-21 — closed under ship mode (DEC-810): the exhaust ladder landed on main today, e43ddf58 (DEC-762).
