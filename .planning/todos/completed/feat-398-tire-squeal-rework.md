---
id: FEAT-398
type: feature
status: closed
severity: minor
opened: 2026-12-13
source: owner, 2026-12-13 — "We need to find a smarter approach to tire squeal. It doesn't sound very good. Either we pick some sounds from a free library, which Sonus might have some examples, or we do better synthesis or look up some papers on how to generate that sound."
relates: FEAT-120, src/tire-audio.js, DEC-209
---

# FEAT-398: a better tire squeal (library takes, better synthesis, or the literature)

## Next steps
- **Owner's ear on round 5** (DEC-764): `r5-` and `r5b-{breakaway,slide,donut}.wav` (Sounds tab row "Tyre screech", beside r4/r4b/r3). The threshold is now a continuous carcass stick-slip cycle, no gate. r5b = 4b's timbre (more jitter, louder tear band). Code IN `src/tire-audio.js` on land/feat-398-squeal (not landed); unheard in game.
- Open from DEC-764: "r3 is decent for the steady state big slide". Round 5 still holds the slide on the synth; bringing r3's recorded slide back as the layer above SKIP_END (6 m/s) is the next build if the owner confirms that reading.
- After the pick: land (drop the r3 sample assets + CREDITS lines if retired), then drive it: SCREECH_FLOOR 1 m/s starts the squeal much earlier than stock's 4 m/s.

## Summary
The asphalt screech in `src/tire-audio.js` (stick-slip oscillation built from f0 + 2·f0 + 3·f0 with a wandering pitch) does
not sound good to the owner.

## Description
Round 2 (DEC-712) treats slip noise as tearing + sliding, not a tone. What a game drives, per wheel, and what each take does with it
(`tools/audio-proto/squeal-r2.mjs`, header comments carry the detail):

| input | grain | brush (physical) | hybrid |
|---|---|---|---|
| slip speed v = \|(vLong, vLat)\| | tear rate λ = 60/s per m/s (Poisson); tear length 3 + 30/(1 + v/0.5) ms (24 ms at 0.2 m/s, 4 ms at 12); slide bed fades in as tears overlap; bed centre 1100 + 120·v Hz, Q 0.7 | belt slides at v over 10 tread blocks; each charges at v, snaps at μs·Ni, re-sticks on a new asperity: rate and grain EMERGE from v | brush snap times, each fires a noise tear (amp ∝ sqrt(released spring energy)) |
| load Fz | λ ∝ Fz (patch length), level ∝ sqrt(v·Fz) (frictional power, FoleyAutomatic) | patch length ∝ Fz, Ni = parabolic pressure: more load = bigger, rarer snaps | as brush |
| wheel surface speed Vw | — | blocks cross the patch at Vw, variable tread pitch | as brush |
| surface row | bed roughness slope β | μs, μc, Stribeck speed vs, asperity spread (asphalt rendered; concrete/wet rows proposed in the file) | as brush |

## Tracker
- [x] round 2 takes (tearing / sliding, DEC-712): grain, brush, hybrid × breakaway + slide
- [ ] takes for each route in wip/audio/tyre-screech/ (the Sounds tab row "Tyre screech"), playable on the dashboard Sounds tab
- [ ] the owner's pick
- [x] round 3 (DEC-723): three Sonniss loops (assets/audio/tire/), per-wheel slip crossfade, SLIP floor 0.3 m/s, synth deleted
- [x] round 4 (DEC-752): stock synth + threshold skipping + noise FM / noise AM / tear band; renders from the real module in node (tools/audio-proto/squeal-r4-render.mjs)
- [x] round 5 (DEC-764): the threshold is a continuous stick-slip cycle (AM + FM from one smooth wave, rate = slip / (2·μFn/k)), shimmer ≤ 0.3 rms; gate tire-squeal-continuous (offline render: no cuts, no sign flips)
- [ ] the pick in game, driven by slip ratio and slip angle, at a level matched to the mix

## Decisions
- DEC-209 (the Sonniss library)
- DEC-712 (tearing, not a sung tone), DEC-723 (samples; paused), DEC-752 (stock synth + skipping + tearing), DEC-764 (the threshold is continuous: stick-slip, never a cut)

## Links
- FEAT-120 (the sound effects pass)
- Sources read for round 2 (2026-12-13; nothing found from a racing studio on HOW they synthesize: every studio writeup found is sample-based):
  - Sega, US8078300B2, squeal generation in a driving game — https://patents.google.com/patent/US8078300 — the shipped-game recipe is SAMPLES: 3 waveforms (quiet / loud / aggressive) cross-faded by slip angle; load sets pitch AND volume (more load = louder, lower); per-tire channel; engine ducked under squeal.
  - van den Doel, Kry, Pai, *FoleyAutomatic* (SIGGRAPH 2001) §4.2 — https://www.cs.mcgill.ca/~kry/pubs/foleyautomatic/foleyautomatic.pdf — scrape = fractal noise (power ∝ f^-β, β = roughness) through a reson whose centre moves with contact speed; a WIDE reson reads as random, a narrow one as pitched; level ∝ sqrt(v·Fn). The slide bed is this.
  - Rath, Avanzini et al., *An introductory catalog of computer-synthesized contact sounds, in real-time* (CIM 2003) §3.2 — https://avanzini.di.unimi.it/downloads/publications/rath_cim03_finalsub.pdf — the Sound Object friction model: mean bristle displacement driving modal resonators; bristle stiffness/dissipation/viscous terms set "the ease in establishing stick-slip"; Coulomb and stiction forces = μ·Fn. The brush take is the per-block version of this.
  - Farnell, *Designing Sound*, creaking door, as ported in *Designing Sound in SuperCollider* — https://en.wikibooks.org/wiki/Designing_Sound_in_SuperCollider/Creaking_door — stick-slip as a force threshold; slip rate rises with force; event amp/decay from the force built up before the slip; a REGULAR (jittered) impulse train sounds pitched, random (Dust) timing does not. Why the grain take uses Poisson timing.
  - garjan (Rust), `friction.rs` — https://docs.rs/crate/garjan/1.0.0/source/src/friction.rs — game-oriented friction synth: phase accumulator advances at velocity·rate (±10 % jitter), each threshold crossing excites a ≤6-mode bank, plus stick-phase micro-noise and continuous noise ∝ velocity·pressure. Events/s ∝ velocity is the rule the grain take uses.
  - Transport Scotland, tyre/road noise overview — https://www.transport.gov.scot/publication/ts2010-noise-reduction-performance-review-initial-assessment/1-noise-generation-overview — stick/slip of the tread on the road micro-texture is a named source; block impacts/snap-back < 1 kHz; air pumping 1-2 kHz.
  - Also read, thin: Godot squeal gist (https://gist.github.com/jes/53bf05cb82207087ee1f2b7964ac06b5: one sample, volume = 10·log(load·slip·speed), pitch down with it); The Race on F1 24 (Codemasters records real squeals; the game "knows the wheel-slip ratio"); BeamNG forum posts (one skid trigger, sample-based). Not read (PDF would not open): Avanzini/Serafin/Rocchesso IEEE TSAP 2005, Agarwal et al. scraping/rolling (DAFx 2021).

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
- 2026-12-13 (lane f398b, round 2, no game change): `tools/audio-proto/squeal-r2.mjs` → `wip/audio/tyre-screech/r2-{grain,brush,hybrid}-{breakaway,slide}.wav`; spectrograms in `wip/feat-398/r2-spectrograms/`. One gain per technique (slide 3-5 s RMS = control's); breakaway uses the same gain. **Not heard by the agent** (no speakers).
  Measured, slide 3-5 s: spectral flatness 300 Hz-8 kHz 0.51-0.64 (control 0.000), strongest line above its neighbours 2 dB (control 27.7 dB at 2.05 kHz), centroid 2.6-3.1 kHz (control 0.87). Breakaway 0.4-3.2 s (13 slip humps): grain 13 bursts of 10-40 ms, gaps 280 → 110 ms; brush 20 bursts of 50-120 ms, ~140 tear peaks/s inside; hybrid 15 bursts that smear (140-200 ms, gaps down to 10 ms). Chirp level vs full slide: grain -22 dB, brush -14, hybrid -19.
  Pick (unheard): **brush** — its chirps are as long as the slip humps and crackle inside, and load/surface/patch speed shape them without hand mapping. Grain second (cleanest catch, but each chirp is only 1-3 tears). Cost: brush ≈ 4.6 % of a core per slipping wheel in node; grain ≈ 3 %.

- 2026-12-14 (lane f398c, round 3): layers breakaway (t3 wet-tyre bursts), slide (t4 20.5-27 s), squeal (t4 108-114 s); 1.26 MB FLAC; tools/audio-proto/squeal-r3-{cut,render}.mjs; takes r3-*.wav. Unverified: in-browser sound, smoke.
- 2026-12-17 owner, card feat398-squeal-listen-3: "Not yet: other (note box)" — note: "There's too much tire noise in R3 Slip and R3 Donut. The only one that actually is clean is R3 Breakaway, but I just don't like how chittery and skipping it sounds. I would describe it as the sound of cold tires in a cold parking lot. It kind of goes into and out of screeching like it's skipping. It's just the nature of that tire sound. I still prefer our stock, sustained screeching. It sounds a lot more like warm tires on a warm road, but obviously it still sounds like singing a little too much. Continue pursuing a solution. I think the main thing that our sound is missing is that chaotic skipping at the thresholds and the actual timbre is too pure harmonic and should be more of a tearing and sliding. I think we've tried to build that in the past and failed though."
- 2026-12-17 (lane au1217, round 4, DEC-752): back to the stock synth (sample player out of src). Skipping: a two-state stick/slip process (exponential dwells, 60 ms sounding / 50 ms caught at the floor) whose strength fades from 1 at SCREECH_FLOOR 1 m/s to 0 at SKIP_END 6 m/s. Timbre: noise FM on the partials (3.5 % rms of f), noise AM in place of the 28 Hz sine judder, breath band → tear band (2.2 f, Q 0.9). Differs from rounds 1-3: they replaced the tone; this keeps it and roughens it. Donut hold -31.8 dBFS vs stock -32.1 (no render gain), strongest line 61.6 → 35.7 dB over the spectrum median, flatness 0.000 → 0.021 (r4b 0.048). Renders: the real module on a node Web Audio stand-in (stock donut within 0.5 dB / 18 Hz centroid of the Chrome control). Gate tire-squeal-skip. Unverified: in game.
- 2026-12-18 owner, card feat398-squeal-listen-4, "Not yet" (DEC-764): the skipping "sounds like static"; the soundform must be continuous, the carcass breaking free and hooking up at high frequency; r3 decent for the held slide, 4b a good attempt at the threshold.
- 2026-12-18 (lane sq1218, round 5, 406c35a9): skipStep gate deleted. One smooth wave (sin φ + 0.35 sin 2φ) AMs the screech bus (depth 0.7·n, never to 0) and FMs the partials (±5 %·n, in phase: breaks free = louder + higher); rate stickSlipHz = slip / (2·μ·Fn/k), 18.7 Hz at 1 m/s, 56 at 3 (static load; k = the radial carcass rate standing in for the lateral one), rate wander 30 % rms; noise shimmer 0.4 → 0.3 rms and × (1 − n). Static detector on the screech gain (cut ≥ 20 dB below both sides / sign flips): r4b breakaway 9.4 % / 23.2 per s, r4 6.0 % / 13.6, r5 and r5b 0.00 % / 0.0 (held slide 0.07 % / 0.3, stock 0 / 0). Audio band 600 Hz-4 kHz dips > 15 dB: r4b 20 / 54 / 32 (breakaway / slide / donut), r5b 0 / 1 / 1. Unverified: in game, the owner's ear.
- 2026-12-21 — closed under ship mode (DEC-810): squeal merged (17d9fbbe, DEC-797); the round-5 pick and the r3 layer are post-alpha (Later).
- 2026-12-22 (DEC-816): owner, "way too eager and is basically constantly screeching": the screech floor 1.0 → 2.5 m/s, full level and the stick-slip's end 6 → 8 m/s. The sound itself is unchanged.
