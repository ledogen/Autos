---
id: DEC-797
status: standing
decided: 2026-12-20
area: assets
governs: FEAT-398, src/tire-audio.js, tyre squeal, scrub bed
supersedes:
---

# DEC-797: The squeal has no scrub noise bed; the rolling noise stays its own sound

**Ruling.** Owner, chat 2026-12-20, after the r6 takes: "r6 off breakaway and r6 off donut sound best." Then, on the slide with the
rolling layers off: "r6offroad slide is cleaner. we can leave tire noise in the game i just wasnt clear if that was part of
the slide sound or layered on top of it … i like the rolling noise just as its own thing in the game".
So the screech is the tonal stick-slip voice (with its tear band) and no brown-noise scrub bed; the rolling-tire layers stay
unchanged and separate.

**Why.** The scrub bed was brown noise through a resonant lowpass whose cutoff drifted on two slow sweeps (0.23 / 0.11 Hz): a wind
synth by construction. A 300 Hz high-pass removed its rumble (below 150 Hz −4 to −7 dB) but the owner still heard wind;
with the bed off it was gone. The remaining "wind" in the slide take was the rolling layers at the take's 15 m/s.

**Replaces.** The SCRUB layer of the 2026-10 screech rework (FEAT-398 header in src/tire-audio.js).

**Source.** Chat 2026-12-20; takes in wip/audio/tyre-screech/r6-*.wav (Sounds tab, "Tyre screech").
