---
id: FEAT-398
type: feature
status: open
severity: minor
opened: 2026-12-13
source: owner, 2026-12-13 — "We need to find a smarter approach to tire squeal. It doesn't sound very good. Either we pick some sounds from a free library, which Sonus might have some examples, or we do better synthesis or look up some papers on how to generate that sound."
relates: FEAT-120, src/tire-audio.js, DEC-209
---

# FEAT-398: a better tire squeal (library takes, better synthesis, or the literature)

## Next steps
- A lane compares three routes and brings takes for the owner's ear: (1) Sonniss library takes
  (`python3 -I wip/sonniss/sort.py find squeal` / `tire` / `skid`, DEC-209), driven by the slip the tires already report;
  (2) better synthesis from the literature on stick-slip tire noise; (3) the current `src/tire-audio.js` screech, as the control.

## Summary
The asphalt screech in `src/tire-audio.js` (stick-slip oscillation built from f0 + 2·f0 + 3·f0 with a wandering pitch) does
not sound good to the owner.

## Tracker
- [ ] takes for each route in wip/audio/tyre-screech/ (the Sounds tab row "Tyre screech"), playable on the dashboard Sounds tab
- [ ] the owner's pick
- [ ] the pick in game, driven by slip ratio and slip angle, at a level matched to the mix

## Decisions
- DEC-209 (the Sonniss library)

## Links
- FEAT-120 (the sound effects pass)

## Files
- src/tire-audio.js

## Log
- 2026-12-13: minted from the owner's inbox note.
- 2026-12-13 (lane f398, takes for the owner's ear, no game change). All in `wip/audio/tire-squeal/` (git-ignored; dashboard Sounds tab), one 7 s sweep:
  combined slip speed 0 -> 12 m/s over t=1..2.5 s, hold, back to 0 by t=6 s (the same drive as `tools/audio-proto/scenarios/screech-current.js`; today's gate is SLIP_FLOOR 4 / SLIP_MAX 12).
  Synth takes are level-matched to the control's RMS over 3-5 s. Not auditioned by the agent (no speakers): spectrograms only.
  - `control-current-tire-audio.wav`: today's `src/tire-audio.js` screech (triangle f0 750-1050 Hz + 2f0 + 3f0, vibrato, 28 Hz judder, brown scrub bed). The 11-30 render, same sweep.
  - `synth-a-stickslip-formants.wav`: stick-slip relaxation oscillator (asymmetric saw: slow stick ramp, fast slip snap) at f0 780-1110 Hz with 1/f-ish pitch jitter and a chirp-up onset, through FIXED parallel resonances at 1.25/2.1/3.2 kHz (tread/belt modes: the excitation pitch slides, the formant peaks do not), a scrub band (2.3 kHz) that follows the tone's own envelope, and a low rubber rumble that follows slip speed.
  - `synth-b-modal-lines.wav`: three non-harmonic sine lines (1180/1530/2330 Hz, +10 % at full slip), each with its own slow level wander (lines fade in and out, as real spectrograms show) and FM jitter; AM by wheel rev (5 Hz) and tread passing (110 Hz) for the sandpaper texture; same scrub + rumble. Generator: `tools/audio-proto/squeal-synth.mjs <outDir> [control.wav]` (pure node, no Chrome).
  - Sources for the synthesis: friction-induced stick-slip / Helmholtz motion (the bowed-string analogy, Rossing & Fletcher), tread-block / belt resonances at 1-3 kHz in tyre-noise literature, and Farnell's *Designing Sound* skid recipe (resonant bandpass bank on a pulse source plus scrub noise). Written from memory, not re-checked online; treat the citations as pointers.
  - **Library route: NOTHING ON DISK** (`find squeal/tire/skid/screech`: 0 on disk; only `change tyre 2.wav` and `handbrake_4.WAV`, not squeals). Needs a zip re-download (owner's hands; bundles are tens of GB). Best candidates, all Sonniss GDC bundles (DEC-209: commercial use allowed, no NC/ND, credit line in `assets/audio/CREDITS.md`): (1) GDC 2018 Part 5of8, *Pole Position - Skids & Screeches Tarmac*: `t3 ... skidding_wet_tires_CSS5_handheld`, `t4 ... skidding_in_circles_MKH8060_stand` (the best fit; t5 is a flat tyre, not a squeal); (2) GDC 2016 Part 1of6, Chupapsound: `corvette turn and drift ext`, Megane `pass by mrs drift`; (3) GDC 2017 Part 3of9, Eiravaein BigBlock Corvette `burnout forward squeal`; (4) GDC 2020 Part 3of14, FLYSOUND BMW 520i `...Skid` takes (mixed with engine, weakest).
  - How a library take would be driven: cut 1-2 s steady segments (loop with a 150 ms equal-power crossfade), 2-3 layers by slip (light squeal / full squeal / scrub-roar), gain = gate(slip) per layer with overlapping smoothsteps, pitch = playbackRate 0.85 + 0.3 * slip share (slip angle pushes pitch up; slip ratio pushes the scrub layer up), per wheel, load-weighted as today.
  - **Pick (agent, unheard):** the library route is the one that usually wins for realism, but it is blocked on the re-download, so for now B (modal lines) over A: lines that hop and beat are the thing a stacked-harmonic saw lacks, and A's even harmonic comb reads as a synth. If neither beats the control to the owner's ear, get the Pole Position zip.
- 2026-12-13: owner's ear on round 1 (DEC-712): synth-a and synth-b rejected; today's is 'an opera lead voice'. Wanted: tearing, chirp-catch-chirp at low-speed breakaway, a broadband slide, not a pure mid tone; research how games synthesize it.
