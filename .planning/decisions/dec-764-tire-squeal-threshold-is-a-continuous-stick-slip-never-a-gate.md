---
id: DEC-764
status: standing
decided: 2026-12-18
area: assets
governs: FEAT-398, src/tire-audio.js, the tyre screech, tools/audio-proto/squeal-r4-render.mjs, test/tire-squeal-continuous.mjs
supersedes: 
---

# DEC-764: Tire squeal: the threshold is a continuous stick-slip waveform, never a cut; keep 4b's threshold and r3's held slide

**Ruling.** Owner, card feat398-squeal-listen-4, 2026-12-18, "Not yet": "i kinda like the direction but its not better yet. the skipping is too much like noise (specifically it sounds like static) at the edges but i like the attempt at the thresholding. i think the soundform has to be continuous. we need to replicate the tire carcass breaking free and hooking up at high frequency. nowhere there is it discontinous though. r3 is decent for the steady state big slide and 4b is a good attempt at the threshold of slip/slow speed. just fix the static"

**Why.** Round 4's random on/off gate (and its over-modulated noise tremolo) cut the note to silence and flipped its sign many times a second, which reads as static. A tire carcass winding up and letting go is a continuous oscillation, so the sound must be too.

**Replaces.** DEC-752's "threshold skipping" (the random two-state gate). DEC-752's stock sustained synth and tearing timbre stand.

**Source.** Card feat398-squeal-listen-4 (owner, 2026-12-18). Owner's words, verbatim.
