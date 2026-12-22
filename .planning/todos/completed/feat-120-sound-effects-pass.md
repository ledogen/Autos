---
id: FEAT-120
type: feature
status: closed
severity: minor
opened: 2026-10-15
source: owner, 2026-10-15 — sound-effects gap review. Owner's list (handbrake, impacts, material
  contacts, object collisions, rock slide, engine-sim bake) plus suggestions the owner kept. Cut by the
  owner: cab controls, chassis creak, parts breaking off, per-part hit sounds (only the body is hit
  today), damaged-engine sounds (no good source), road furniture. Wading water → wet ground for now.
relates: FEAT-23 (engine drone), FEAT-33 (ignition audio), FEAT-36 (wear model / contact readout),
  FEAT-64 (paper-throw audio), FEAT-87 (glass/heartbeat synthesis style), FEAT-88/96/97 (bed cargo),
  FEAT-26/27 (rockslides)
---

# FEAT-120: Sound-effects pass — every sound, by where it comes from

**This ticket is the sound tracker's data.** `npm run dash` → **Sounds** reads it live: each `##`
below is a source, each `###` is one sound, and the line under the heading is
`status: todo|wip|shipped|cut · group: … · play: …`. Keep that shape when editing. Takes (recordings,
library pulls, bakes) go in `wip/audio/<sound-slug>/` (git-invisible; drag-and-drop onto a card puts
them there) and are promoted to `assets/audio/<sound-slug>/` when the game uses them.

`play:` is either `<module>.js <export>` (a one-shot: the tab imports the real `src/` module and calls
it, after the module's `ensure*` export if it has one) or the name of a preview driver in
`tools/dashboard/app.html` (`engine-sweep`, `wind-sweep`, `crank`) for voices that need driving.

## How to source

**Variety is made at playback, not in the field.** Every one-shot plays with random pitch ±5–10%,
gain ±3 dB, and a different take than last time. 4–6 takes per sound is enough. Impacts are stored as
three layers (**transient** = the initial crack, **body** = the thud of the struck object, **tail** =
debris/rattle), and one random take of each is mixed per hit: 5 takes per layer gives 125 distinct
hits from 15 files.

**Recording kit.** A phone is fine for close one-shots; a handheld recorder (Zoom H1n, ~$100) is
cleaner and has less automatic gain control (the phone turning loud sounds down, which flattens
impacts). A **piezo contact mic** (~$15–20) clipped to metal records vibration *through* the panel,
not the air: huge, clean metal sounds with no background noise. Record close and dry (outdoors away
from walls, or in a closet full of clothes). 10–20 takes per sound, varied force, a second of
silence between takes.

**Editing.** Audacity (free): trim, high-pass at ~60 Hz to kill rumble, normalise, one file per take.

**Licences.** Sonniss GDC bundles (free yearly drops, royalty-free for games, no credit needed) are
the best single library source. Freesound.org filtered to **CC0** (public domain). CC-BY is fine but
each file needs a line in `assets/audio/CREDITS.md`. Avoid **NC** (non-commercial), including the BBC
Sound Effects archive. AI generators (ElevenLabs SFX, Stable Audio Open) are a fallback for the
impossible-to-stage ones — check each tool's terms.

**Suggested order.** (1) All the Synthesize items first — they need nothing from the owner.
(2) One contact-mic session on metal: it unlocks the whole impact system. (3) Pull the ambiences from
Sonniss. (4) The engine bake whenever there's a Windows afternoon.

**The impact seam.** `PhysicsEngine.maxContactImpulse()` (FEAT-36 wear model) already gives the
step's peak normal impulse and the body-local point, so loudness is free. **Open:** it does not say
*what* was hit. Material needs either the other shape's handle out of the adapter (handles only, no
engine types) or a lookup from contact point → terrain / road / prop class.

## Synthesize

### Starter crank and catch
status: shipped · group: truck
FEAT-33, `src/engine-audio.js`. Preview holds the starter ~1.4 s, then fires the catch.
- **2026-10-19 (`feature/starter-sounds`):** the crank RPM is now real dynamics (`drivetrain.js`
  `stepStart`: starter torque line, compression ripple, manifold-fed catch flare, cold fast idle), and
  the FEAT-33 chug beats at the live compression rate (rpm/60 × cylinders/2), so it lands on the
  tach's ripple. Solenoid click + pinion clunk on engage and a clack on release were added.
- **Tried and reverted by the owner, don't re-propose as-is:** an RPM-keyed gear-mesh whine (read as a
  slide whistle), a noise mesh band (fuzz), a motor growl, and a commutator-buzz synth spectrally
  fitted to a real 2000 Ranger cold start (matched to 0.2 dB per third-octave above 300 Hz, same
  143 Hz periodicity and 8 Hz pulse — still "sounds bad"). Synthesis has hit its ceiling here: the
  next step is a **recording** of a real starter (fuel-pump relay pulled, ~10 s cranks), played at
  `playbackRate = rpm / recordedRpm` over the engine-sim crank take. The offline render harness that
  measured the fits is `wip/audio-render/render.html` (git-invisible).
- **Owner field session 2026-11-29 (Zoom H1n, auto-level on; raw MP3s in `wip/audio/_field/2026-11-29/`):** a 2nd-gen Tacoma cold start, two takes (ZOOM0128): `tacoma-cold-start-1` (crank 5.3 s → catch 8.6 s) and `-2-long-crank` (crank 22.4 → catch 27.5). One shared gain, so the crank-to-catch level is the recording's (auto-level was on). Owner: use for the cranking and catch. In game: FEAT-344.
- **Owner's ear, 2026-11-30:** keep only the second Tacoma take, trimmed to the starter: `tacoma-start-key-crank-catch` (ZOOM0128 26.55–29.0 s: the key click, a ~0.6 s crank, the catch and the flare; the door and getting in are cut). The other four takes (the 2000 Ranger reference, the fitted synth A/B, Tacoma take 1) moved to `wip/audio/_removed/`.
- **Owner, 2026-11-30 (second note):** one ▶ per row, the old one goes: the `crank` preview is removed from this row (the recorded take replaces the synth and library starter).
- "i hear the key turning before the start. start the sample later": now `tacoma-start-crank-catch`, from 27.00 s (the key turn is at 26.70–26.90, and the starter engages at ~27.03).
- **Owner, 2026-11-30 (fourth note):** "push it even later about .25s. you can loop the starter chugs as necessary to get it to match the start time in game (an older engine takes longer to catch)". The take now starts at 27.25 s. It is cut into three parts in `wip/audio/_layers/starter/`: `1-crank-head` (45 ms), `2-crank-loop-2-chugs` (80 ms, seamless, the chugs ~40 ms apart) and `3-catch-and-flare` (the last chug, the catch at 27.48, the flare). In game: head, then the loop repeated for the crank time (`ignitionCatchTime` 0.25 s healthy → `ignitionCatchTimeWorn` 2.0 s worn, linear in engine health), then the catch. Previews: `tacoma-start-1-healthy-0.25s-crank`, `-2-half-worn-1.1s-crank`, `-3-worn-2.0s-crank`.

### Engine shutoff
status: shipped · group: truck
FEAT-120 (2026-10-19): the engine coasting down unfired after the key is cut — the engine-sim motoring
rows (crank/motor loads) tracking the falling rpm in `src/engine-audio.js` `updateBake`. The FEAT-33
synth key-off thump is deleted. No preview: it needs a live rpm to follow.
- **Owner, 2026-11-29:** the in-game shutdown "is not great". The Tacoma take (ZOOM0128) ends in the evap pump screeching (tonal lines 1–3 kHz from ~0.7 s after key-off), which the owner fears would come through, and it would not fit a stall. Candidates: `tacoma-keyoff-1/2-cut-before-screech` (0.85 s, faded before the tones) and `-1-longer-lowpassed` (2.1 s, lowpassed 700 Hz). **Gap:** a stall (the engine lugged to death in gear) has no source; it needs a recording.
- **Owner's ear, 2026-11-30:** PICK `tacoma-keyoff-1-cut-before-screech`. The lowpassed and take-2 cuts moved to `_removed/`. The stall still needs a recording.

### Tyre screech
status: wip · group: truck
`src/tire-audio.js` slip voice on pavement. Split from the dirt tear (owner, 2026-11-30).
- **Owner's ear, 2026-11-30:** "screech needs work i think we should look in the sample library for tire screeches to base it on". On disk: none. Re-download **Sonniss GDC 2018 Part 5of8**, pack *Pole Position – Skids & Screeches Tarmac* (3 files: skidding on wet tyres, skidding in circles, rolling on a flat tyre — the last also feeds Flat tyre). Take `in-game-current-synth-rear-slip`: today's voice, rendered offline (rear wheels slipping up to 12 m/s at 10 m/s road speed), for the A/B.

### Dirt tear
status: shipped · group: truck
`src/tire-audio.js` slip voice on loose ground (the low sweep plus the thrown grit).
- **Owner's ear, 2026-11-30:** "dirt tear is good". Take `in-game-rear-wheels-slipping-on-dirt`, rendered offline from the game's voice.

### Tyre rolling noise
status: shipped · group: truck
`src/tire-audio.js` blacktop and dirt rolling engines. No preview, same reason.
- **Owner's ear, 2026-11-30:** "i like the tire rolling noise". Takes rendered offline from the game's voice (`wip`-only tool: an OfflineAudioContext stepped every 1/60 s): blacktop and dirt, 0 → 25 → 0 m/s over 10 s.

### Rim grind
status: shipped · group: truck
`src/tire-audio.js` grind voice (FEAT-94, owner 2026-10-27): once a flat tire is run down to 0 the rim
is on the road. Bandpassed noise, centre rising with road speed, pulsed once per wheel turn (a rim run
flat is out of round); duller and quieter on dirt. Reads `vehicleState.rimOnRoad` from the damage
step. No preview: it needs a live wheel to follow. A recorded steel-on-concrete take could replace it.
- **Owner's ear, 2026-11-30:** "i like … the rim grind". Take: one wheel on its rim, 0 → 15 → 0 m/s on asphalt, rendered offline from the game's voice.

### Tyre blowout
status: shipped · group: truck · play: tire-audio.js playTireBlowout
SM-3 damage model puncture burst.

### Charge blast (boss run)
status: wip · group: story · play: charge-blast
FEAT-341, on the boss prototype (`proto/feat-326-boss`), not on main. Cartoony: a square-wave pop, a sine "pomf"
170 → 42 Hz, a noise puff, then about 11 rubble ticks over the next second. Preview: a blast 8 m away.
- **Owner's ear, 2026-11-30:** "could use a little more white noise it sounds like a tom drum". The sine pomf dominates; raise the noise puff (broadband, longer decay). Code on `proto/feat-326-boss` (FEAT-341): FEAT-345.

### Charge fuse (boss run)
status: wip · group: story · play: charge-fuse
FEAT-341, same prototype. A looped sizzle (highpassed hiss, about 70 crackle clicks a second) riding on the thrown
charge; level falls as 2.5 m / distance and the top end closes with distance. Preview: the charge flies from 1 m to
40 m over 3 s, then its blast is heard from 40 m.
- **Owner's ear, 2026-11-30:** "fuse is good".

### Wind
status: shipped · group: world · play: wind-sweep
`src/wind-audio.js`, airspeed-driven. Preview sweeps 0 → 45 m/s and back.
- **Owner's ear, 2026-11-30:** "wind is good".

### Heartbeat
status: shipped · group: ui · play: heartbeat-audio.js playHeartbeat
FEAT-87 rank-timer lub-dub on a synthesized kick.
- **Owner's ear, 2026-11-30:** "heartbeat is good".

### Rank missed
status: shipped · group: ui
FEAT-87 tempered side-window pop.
- **Owner's ear, 2026-11-30:** renamed from "Glass break (rank tile)". The library take `mug-tile-break-1s` (MUG_Tile_Floor_Drop_and_Break, its first second) could replace the synth; ▶ still plays the synth. Swap: FEAT-345.
- **Owner, 2026-11-30 (second note):** one ▶ per row, the old one goes: the `glass-audio.js playGlassBreak` preview is removed from this row (the mug-break take replaces the synth).

### Gear grind (missed shift)
status: shipped · group: truck · play: gearbox-audio.js playGearGrind
FEAT-126 shift forced with the clutch in: a clash, then bandpassed noise chopped at the tooth-passing
rate (engine rpm/60 × 8, sagging 20 %) over the pulse train itself. ~0.4 s.
- **Owner's ear, 2026-11-30:** "i like the gear grind".

### Rod knock (a dying engine)
status: shipped · group: truck · play: knock-sweep
FEAT-162 P3: below 20 % the engine knocks — a wavetable impulse train at crank rate (rpm/60) ringing a
1.8 kHz bandpass (Q 6), louder toward 0 % and with throttle. Preview: 10 % engine, full throttle, 800 →
4000 rpm. `src/knock-audio.js`.
- **Owner's ear, 2026-11-30:** "rod knock doesnt play in the sounds menu". **Root cause (2026-11-30):** it does play, at about −53 dBFS. The impulse train is a PeriodicWave with 2048 equal harmonics, and the browser normalises a PeriodicWave to a peak of 1, so each harmonic is ~1/2048 and the 1.8 kHz bandpass passes almost nothing. The game is just as quiet. Take: the in-game sweep +30 dB so it can be judged. Fix: FEAT-345.
- **Owner, 2026-11-30 (second note):** one ▶ per row, the old one goes: the `knock-sweep` preview is removed from this row (it is near silent until FEAT-345 fixes it; the +30 dB render stays. Put the ▶ back with the fix).

### Engine seize bang
status: shipped · group: truck · play: knock-audio.js playSeizeBang
FEAT-162 P3: the running engine seizes at 0 % — a lowpassed noise hit (250 ms) over an 80 → 35 Hz thump,
then the existing shutoff silence.
- **Owner's ear, 2026-11-30:** "should be sharper crack". FEAT-345.

### Paper throw whoosh and impact
status: wip · group: story
Tracked in FEAT-64. Whoosh = bandpassed noise with a fast pitch sweep; impact = short thump + paper
slap (noise burst, highpassed).
- **Offline check 2026-11-16 (Lane B, no human has listened):** `result-audio.js` `playPaperThrow` (bandpassed noise 2.2 kHz → 700 Hz over 0.3 s) and `playPaperSlap` (140 → 80 Hz thump + highpassed slap), world bus. Hooked in main.js at the paper throw (whoosh now, slap at the solver's landing time). Offline: whoosh 0.2 s audible, peak −22.6 dBFS, rms −45.5, top band 1.1–1.9 kHz; slap 0.04 s, peak −15.8, rms −37.6, top 100–140 Hz. Owner's ear owed.
- **Owner's ear, 2026-11-30:** "paper throw woosh is good the impact doesnt play in sounds but im pretty sure i like it in game". ▶ calls `playPaperThrow` only; the slap is `playPaperSlap`, fired at the landing. Take `in-game-throw-then-slap` has both.
- **Owner, 2026-11-30 (second note):** one ▶ per row, the old one goes: the `result-audio.js playPaperThrow` preview is removed from this row (it played the throw only; the take has the throw and the impact).

### Bump-stop clunk
status: shipped · group: contacts
A strut reaching full compression (`suspension.js` travel limit; the event is raised in `physics.js`).
Low sine thump (~90 → 50 Hz in 40 ms) + a short metallic click (bandpassed noise ~2 kHz, 10 ms).
Level ∝ closing speed at the stop.
- **Prototype 2026-10-31, waiting for the owner's ear:** synthesized in `tools/audio-proto/proto.js`, rendered as a take in `wip/audio/bump-stop-clunk/`. Not in `src/` or wired yet; trigger: the per-corner peak bump-stop force damage.js already tracks (`_bumpPeak`), so physics.js needs no new event.
- **Owner's ear, 2026-11-02:** KEEP — "cheap but acceptable for now". Wire it.
- **In game 2026-11-02 (Spare):** `src/contact-audio.js` `playBumpStop`, on the fixed step: ONE clunk per bump-stop contact, played the step its force stops rising, sized by that peak (silent under 2 kN, full at 30 kN). Sliders: Contact Sounds, Bump / Landing Volume.
- **Owner field session 2026-11-29 (Zoom H1n, auto-level on; raw MP3s in `wip/audio/_field/2026-11-29/`):** six recorded candidates (`rec-*`, small / med / big) from the drawer slams (ZOOM0115 :09, :13) and the ZOOM0111 :12 hit, for the owner to compare with the shipped synth. In game: FEAT-344.
- **Owner's ear, 2026-11-30:** keep `rec-small-1-drawer09`, `rec-med-1-drawer09-0111`, `rec-big-2-drawer13-can-0111` as low / med / high, the recording QUIET over the synth thump (the synth does the lifting: these lack low end). Built: `1-low-…`, `2-med-…`, `3-high-…-over-synth`: each the game's `playBumpStop` sine (no jitter, at s = 0.25 / 0.6 / 1.0) with the recording 9 dB under it. The other takes moved to `_removed/`. In game: FEAT-344.
- **Owner, 2026-11-30 (second note):** one ▶ per row, the old one goes: the `contact-audio.js playBumpStop` preview is removed from this row (the three takes hold the synth thump and replace it).

### Landing thud
status: shipped · group: contacts · play: contact-audio.js playLanding
After air. Reuse the heartbeat kick body (`heartbeat-audio.js`) pitched down, level ∝ vertical speed at
touchdown, plus a suspension-rattle tail. Fires once per landing, not per wheel.
- **Prototype 2026-10-31, waiting for the owner's ear:** synthesized in `tools/audio-proto/proto.js`, rendered as a take in `wip/audio/landing-thud/`. Not in `src/` or wired yet; trigger: all four wheels back in contact after air, level from the vertical speed.
- **Owner's ear, 2026-11-02:** KEEP — "cheap but acceptable for now". Wire it.
- **In game 2026-11-02 (Spare):** `contact-audio.js` `playLanding`: the first wheel back down after ≥ 0.25 s with all four off, level from the vertical speed (silent under 1 m/s, full at 8 m/s).
- **Owner's ear, 2026-11-30:** "could have fast decaying white noise on the hit. like rubber slapping the road". FEAT-345.
- **Owner, 2026-11-30 (second note):** one ▶ per row: the 10-31 prototype take is removed, and ▶ plays the game's code.

### Underbody and bumper scrape
status: todo · group: contacts
**No sound currently.** It needs a recording, and its trigger needs working out (hull sliding contact: speed and force out of the adapter).
- **Owner's ear, 2026-11-30:** "get rid of underbody bumper scrape the sound is terrible and we disabled it ingame … leave as something we need to record and figure out the trigger on". The 11-02 synth take moved to `_removed/` (history: git). Record: the forklift forks dragged on concrete (2026-11-29 list), or a contact-mic take of steel on rock.

### Gravel ping
status: todo · group: world
**No sound currently.** Stones flicking the wheel wells on dirt and gravel.
- **Owner's ear, 2026-11-30:** "gravel ping is bad delete and leave the row open". Both synth takes moved to `_removed/` (history: git). Waits on a recording or a library take.

### Reverse gear and diff whine
status: wip · group: truck
Sine at shaft speed × tooth count, so it's physically exact for free. Reverse (straight-cut): loud,
~25 teeth on the reverse idler. Diff: quiet, ring-gear teeth (~41) × driveshaft speed, mostly on
overrun (coasting off-throttle with the engine braking).
- **Prototype 2026-11-02, waiting for the owner's ear:** synthesized in `tools/audio-proto/proto-b2.js`, rendered as a take in `wip/audio/reverse-gear-and-diff-whine/`. Not in `src/` or wired yet. Two takes. Reverse: ~17 mesh events per engine rev (countershaft ≈ 0.68 × input × 25 teeth), so 800 rpm ≈ 230 Hz and 2800 rpm ≈ 790 Hz; louder under throttle, with a once-per-countershaft-rev wobble. Manual box only: an automatic's reverse is a helical planetary and barely whines. Diff: the Ranger's 3.73 final drive is 41:11, so the mesh rate is 41 × AXLE speed (= 11 × driveshaft speed; the line above had it as 41 × driveshaft, which is 3.7× too high). 30 m/s ≈ 530 Hz; the take coasts 30 → 9 m/s on overrun, then back on the throttle, where it drops to a quarter.
- **Owner's ear, 2026-11-02:** REDO the reverse whine to the reference: https://www.youtube.com/watch?v=-bBiqmdEjbM at 1:50–1:53 (ear and spectrum only, never shipped). The diff whine was not judged separately.
- **Not redone yet (2026-11-02):** the redo is defined by the reference clip, and its download was refused (HTTP 403). Owed: the clip (1:50–1:53) dropped on this card, then the whine is matched to its spectrum.
- **Skipped 2026-11-16 (Lane B):** the owner's note says this waits on a recording or reference clip; no synthesized redo was attempted.
- **Owner's ear, 2026-11-30:** "reverse whine needs more square or sawtooth". Reference dropped on this card: `reference-honda-prelude-reverse-whine-never-ships.mp3` (ear and spectrum only). Its spectrum is a full harmonic series: evenly spaced lines that rise and fall together up to ~4.8 kHz. A sawtooth has every harmonic, so it matches. A square has only the odd ones. Redo: FEAT-345.
- **Built 2026-12-01 (FEAT-345, branch `land/feat-345-reverse-whine`, not landed, no human has listened):** `src/gearbox-audio.js` `updateReverseWhine`: a sawtooth at 17 mesh events per input-shaft rev (25 teeth x 0.68), 2nd-order lowpass 2.3 kHz Q 0.7 fitted to the reference's harmonic levels (worst third-octave error 5.5 dB under 4.8 kHz), a 12 % wobble at mesh/25, louder under throttle with the clutch in. The shaft speed is read off the wheels (x final drive 3.73 x reverse ratio 3.40), so it is silent parked or in an automatic. Take: `wip/audio/reverse-gear-and-diff-whine/synth-reverse-saw-matched.wav` (creep at idle, rev to 2800, back).

### Brake squeal
status: cut · group: truck
Only at low speed (< 15 km/h) under moderate brake pressure, with a random chance per stop so it isn't
every time. Sine 2–4 kHz with slight vibrato, fast attack, fades as the truck stops.
- **Prototype 2026-10-31, waiting for the owner's ear:** synthesized in `tools/audio-proto/proto.js`, rendered as a take in `wip/audio/brake-squeal/`. Not in `src/` or wired yet; trigger: a stop from under 15 km/h with moderate pedal, random chance per stop.
- **Owner's ear, 2026-11-02:** KEEP, but make it QUIET.
- **In game 2026-11-02 (Spare):** `contact-audio.js` `playBrakeSqueal`, QUIET (10 dB under the take, its own slider, Brake Squeal Volume): a 35 % roll per stop [DEFAULT] as the truck slows through 15 km/h on a 0.15–0.7 pedal; re-armed above 6 m/s. Take: `wip/audio/brake-squeal/in-game-quiet-2026-11-02.wav`.
- **Owner's ear, 2026-11-07 (feat120-listen):** REMOVED. "brake squeal seems to trigger at random times and is way too loud. remove it for now." Deleted from `contact-audio.js`: `playBrakeSqueal`, the per-stop roll, the Brake Squeal Volume slider and the `brakeSquealVolume` param. The take is still in `tools/audio-proto/proto.js` and in git if it comes back.
- **Owner's ear, 2026-11-30:** "both brake squeals are bad and when we triggered them was bad. just get rid of it for now". Already out of `src/` (11-07). Both takes moved to `_removed/`.

### Wet ground
status: wip · group: world
Stands in for wading for now. Spatter layer on wet surfaces: noise bursts (lowpassed ~1.5 kHz) at a
rate ∝ wheel speed, plus a soft squelch on wheel load spikes.
- **Prototype 2026-11-02, waiting for the owner's ear:** synthesized in `tools/audio-proto/proto-b2.js`, rendered as a take in `wip/audio/wet-ground/`. Not in `src/` or wired yet. The take ramps 0.5 → 12 m/s and back with four squelches. Spatter: 2.5 bursts/s per m/s, fusing at speed into a continuous spray hiss whose level goes as speed^1.5. Squelch: a noise band sliding 450 → 140 Hz over 0.16 s.
- **Offline check 2026-11-16 (Lane B, no human has listened):** ported into `ambient-audio.js`: `updateAmbientAudio(..., wet)` (default 0, so silent) and `playSquelch(k)`; setAmbientAudio gained an optional wet volume. NOT wired: nothing in the game reports a wet surface or load spike yet. Offline demo (0.5 → 12 → 2 m/s, four squelches): 6.6 s, peak −22.9 dBFS, rms −41.3, top bands 240 / 1360 / 280 Hz. Owner's ear owed.
- **Cut from src/ 2026-11-30 (QUAL-37):** unwired, so the port above was removed from `ambient-audio.js`; the synth stays in `tools/audio-proto/proto-b2.js`. Re-port it with the ticket that reports a wet surface.
- **Owner's ear, 2026-11-30:** "wet ground spatter was bad but spray hiss was good". Keep only the fused spray hiss when this is re-ported.

### Grass and brush swish
status: shipped · group: world
Off-road over vegetation. Bandpassed noise (~3 kHz, broad) with slow random gain swells, level ∝ speed.
Needs a flora-density read at the bumper.
- **Prototype 2026-11-02, waiting for the owner's ear:** synthesized in `tools/audio-proto/proto-b2.js`, rendered as a take in `wip/audio/grass-and-brush-swish/`. Not in `src/` or wired yet. The take ramps 0 → 11 m/s and back. Blades: ~3 kHz broad band, brighter with speed. Stems on the bumper: a ~900 Hz band. Both swell at random every 0.25–0.75 s (clumps).
- **Owner's ear, 2026-11-02:** KEEP, but it "needs attack and release": each brush hit gets a sharp onset and a tail, instead of symmetric swells. Confirm the read on the next listen.
- **In game 2026-11-02 (Spare), with attack and release:** `src/ambient-audio.js`. Discrete brush hits (a ~10 ms attack, a 0.12–0.3 s tail) over a quiet bed, at 0.6 hits/s per m/s through full cover. The cover read is the terrain's own green share (`groundAt().green`, the rule that paints it), off the road only. Take: `wip/audio/grass-and-brush-swish/in-game-attack-release-2026-11-02.wav` — the owner's confirming listen is owed.
- **Owner's ear, 2026-11-07 (feat120-listen):** "not sure if im hearing the gravel or grass but there is a high freq hiss thats super loud offroad that i dont like. i owe a good gravel sound".
  - **The hiss was this voice's blades band.** It is white noise through a broad bandpass at 2.4–3.8 kHz (Q 0.6), about 4× the stems band's level, in the band where the ear is most sensitive. At 10 m/s on full cover it measures ~0.017 RMS (root-mean-square level) against the stems' ~0.0045.
  - Nothing else off-road hisses. The rolling dirt voice is brown noise lowpassed below 1.1 kHz. The dirt "spray" plays only while a tyre slips, at gain 0.05. Gravel ping is not wired.
  - **Cut:** the blades band is deleted from `src/ambient-audio.js`. The grass is now the ~900 Hz stems' brush hits alone, keeping their attack and release. A recorded take replaces it once the owner supplies one (see Gravel ping).
- **Owner's ear, 2026-11-30:** "i dont hate the first bush swish sound" (`in-game-attack-release-2026-11-02`). It "should only play when you're in the bush and only above 5mph". The prototype take moved to `_removed/`. Gate: FEAT-345.
- **Owner, 2026-11-30 (third note):** "nevermind what i said its good on all grass". The grass stays as it is: on all green ground, no 5 mph gate. Crashing through a bush is its own row below.

### Bush crash
status: shipped · group: world
Driving through a bush (owner, 2026-11-30: "we should add a row for crashing through a bush. similar white noise base is fine. speed dependent"). A white-noise base like the grass hits, louder and brighter with speed, with a burst on entry. Trigger: main.js's bush soft drag (FEAT-06b, `propSystem.bushDragForce` is non-zero while the chassis overlaps a bush); speed from the body velocity. Code: FEAT-345.
- **In game 2026-12-01 (FEAT-345, 0e5e4b38):** `ambient-audio.js playBushCrash(speed)`, once per bush entry: bandpassed white noise, 600 → 3200 Hz centre, 0.2 → 0.5 s and louder as speed rises to 15 m/s (silent under 1.5 m/s). Take: `in-game-7-18-34-mph-2026-12-01` (rendered offline; entries at 3, 8 and 15 m/s). Waiting for the owner's ear.

### Tunnel reverb
status: cut · group: world
A ConvolverNode (adds a space's echo to a signal) faded in on the master bus while in a bore. The
impulse response (the space's echo fingerprint) is generated, not recorded: ~1.5 s of stereo noise
under an exponential decay, a little brighter early. Crossfade over ~0.3 s at the portals.
- **Prototype 2026-11-02, waiting for the owner's ear:** synthesized in `tools/audio-proto/proto-b2.js`, rendered as a take in `wip/audio/tunnel-reverb/`. Not in `src/` or wired yet. The take is the engine drone plus a bump-stop clunk: outside, into a bore at 2 s (with a throttle blip inside), out at 6 s. The generated echo: RT60 (time to fall 60 dB) 1.5 s, darkening as it decays, plus the tunnel's own flutter echo between the walls, every 53 ms (9 m bore). Wiring needs a master bus: every module connects straight to `ctx.destination` today, so it becomes a `getMasterBus()` export in engine-audio.js that they all connect to.
- **Owner's ear, 2026-11-02:** MOVED to its own ticket, FEAT-163: "it should be a literal reverb effect on the actual audio track. it can't be a layered sound."
- **Owner's ear, 2026-11-07 (feat120-listen):** "tunnel reverb ... is good". This is FEAT-163's reverb on the world bus, heard in game, and it closes FEAT-163's last box.
- **Owner's ear, 2026-11-30:** "reverb is good. could use a rerecord with the current engine sounds". Re-rendered offline: `in-game-current-engine-out-in-out-2026-11-30` (the engine bake at 1800 rpm with throttle blips; outside, into a bore at 2 s, out at 6 s; a bump-stop clunk in each). The 11-02 takes moved to `_removed/`.

### Night crickets
status: shipped · group: world
Pulsed sine 4–5 kHz chirps in groups of 3–5, several voices at slightly different rates; fade in at
dusk from the day clock.
- **Prototype 2026-11-02, waiting for the owner's ear:** synthesized in `tools/audio-proto/proto-b2.js`, rendered as a take in `wip/audio/night-crickets/`. Not in `src/` or wired yet. The take is 4 voices fading in over 2 s. Carrier 4.2–5 kHz, chirps of 3–5 pulses at ~30 pulses/s, each voice at its own 1.6–2.6 chirps/s; one close voice, the rest quieter and darker. Always-running oscillators, gains scheduled a frame ahead: no nodes per chirp.
- **Owner's ear, 2026-11-02:** KEEP. Play ONLY under 5 mph, and fade in slowly (~10 s [DEFAULT]). Above 5 mph they fade out.
- **In game 2026-11-02 (Spare):** `ambient-audio.js`, on the sky's own night (`sky.js nightWeight`, the keyframes setTimeOfDay blends). Only under 5 mph: a 10 s swell in [DEFAULT] (linear, squared — an exponential sounded full in ~4 s), 1.5 s out. Take: `wip/audio/night-crickets/in-game-10s-fade-2026-11-02.wav`.
- **Owner's ear, 2026-11-07 (feat120-listen):** "crickets are good".
- **Owner's ear, 2026-11-30:** "crickets are good. reduce in game volume by 20%". FEAT-345.
- **Owner, 2026-11-30 (second note):** one take per row: the 11-02 prototype is removed; `in-game-10s-fade` is what plays.

### Dialogue text blips
status: wip · group: story · play: result-audio.js playBlip
One short square/triangle blip per few characters, pitch per speaker.
- **Owner, 2026-11-06 (feat120-blip): "one per card"**, with the note *"for dialogue can we do word by word text
  stream in where a keypress skips to the whole card filled. blip at the end."*
- **In game 2026-11-06 (Lane A, feature/run-shape 2917fe6e):** `src/result-audio.js playBlip(speaker)`. It is
  a 70 ms triangle at the speaker's pitch, with a faint square an octave up, on the master bus dry (UI).
  Pitches [DEFAULT]: Mom 740 Hz, Uncle Larry 494, the manager 392, anyone else 587 (what ▶ plays). It plays
  once, when a card has filled. The card streams in a word every 80 ms [DEFAULT] (main.js `_renderDialogue`);
  the first press fills it, the next turns it. Not owner-heard yet.
- **Offline check 2026-11-16 (Lane B, no human has listened):** `playBlip('Mom')`: 0.04 s audible, peak −21.5 dBFS, rms −45.4, top band ~680–800 Hz (the 740 Hz tone). No clip, not silent.
- **Owner's ear, 2026-11-30:** "dialogue … good".

### Phone ring
status: wip · group: story · play: phone-audio.js playRing
FEAT-288 P7 (owner, 2026-11-18). `src/phone-audio.js playRing()`: an early-2000s handset, two 0.4 s bursts per ring (0.2 s apart) then 1.8 s quiet, square wave warbling 1.3 / 1.6 kHz at 16 Hz, lowpass 3.2 kHz; 6 cycles (~18 s) then it stops itself, so ▶ cannot leave it running. In game: the "Ring ring ring" card of every phone call; stops when the card advances. Not owner-heard yet (synthesized, nobody has listened).
- **Owner's ear, 2026-11-30:** "good. phone should only ring once in game (ring-ring)": one double burst, not six cycles. FEAT-345.

### Phone flip-shut
status: wip · group: story · play: phone-audio.js playPhoneShut
FEAT-288 P7. `playPhoneShut()`: hinge tick (highpassed noise, 12 ms) and a duller latch tick 35 ms later, over a 200 → 90 Hz knock; ~90 ms. In game: the "&lt;click&gt;" card that ends a call. Not owner-heard yet.
- **Owner's ear, 2026-11-30:** "phone flip is good".

### Payout coin and grade stingers
status: shipped · group: story
Coin: two quick high sine pings (~2.6 / 3.9 kHz) on payout and wallet changes. Stingers: short
musical hits on the D / par / S card reveal, rising in pitch and length with the grade.
- **Prototype 2026-10-31, waiting for the owner's ear:** synthesized in `tools/audio-proto/proto.js`, rendered as a take in `wip/audio/payout-coin-and-grade-stingers/`. Not in `src/` or wired yet; trigger: the coin on payout and wallet changes, the stinger on main.js `_revealResult`; stingers are five figures, D one low note up to S a run into a held chord.
- **Owner's ear, 2026-11-02:** KEEP ("i like coin and stingers"). FEAT-131 P1 builds result-audio.js FROM this take.
- **In game 2026-11-02 (Spare) — FEAT-131 phase 1, coin + stinger only:** `src/result-audio.js`. A coin as each paid dollar row lands; the grade's stinger a beat after the last row (heard, never printed). UI path, straight out — not the world bus. P1's tick train, clack and thud: built 2026-11-05, their own entries below.
- **Owner's ear, 2026-11-07 (feat120-listen):** the stinger is "good not amazing". It stays.
- **Owner's ear, 2026-11-30:** the Sonniss coins: `when-paid-coins-drop-carpet` (Coins_Drop_Carpet_06) when you get paid, `when-paying-coins-wood-table` (Coin_Wood_Table_Singles…) when you pay for something. They also take over the tick train's job. Wiring: FEAT-345.
- **Owner, 2026-11-30 (second note):** one ▶ per row, the old one goes: the `result-audio.js playCoin` preview is removed from this row (the coins replace the synth coin).
- "coins: old sounds go": the synth coin is removed; the Sonniss coins replace it in game (FEAT-345). The stingers stay. Take `synth-coin-4-takes` removed.

### Result tick train
status: cut · group: story · play: result-audio.js playTickTrain
FEAT-131 P1, `src/result-audio.js`. The speed tip counting up on the result card: a counter wheel's tick
(6 ms of noise bandpassed at ~3.2 kHz) at ~12 a second for the count-up's 0.7 s, loud to soft as the
ease-out settles.
- **In game 2026-11-05 (Spare), synthesized, not owner-heard:** starts as the tip row lands, under its coin.
- **Offline check 2026-11-16 (Lane B, no human has listened):** `playTickTrain(0.7)`: 0.67 s, peak −27.2 dBFS, rms −61.3, top band 2.3 kHz (3.2 kHz bandpass, 6 ms ticks). Quiet: soft against the coin (−20s). No clip.
- **Owner's ear, 2026-11-30:** "get rid of result tick train completely. the money sounds from sonniss can serve this purpose". Removal: FEAT-345.

### Deed tally clack
status: wip · group: story · play: result-audio.js playClack
FEAT-131 P1, `src/result-audio.js`. The deed tally flipping old → new: a wood block — sines at ~980 Hz
(60 ms) and ~2.65 kHz (30 ms) on a 4 ms click. Silent when the tally does not move ("no deed").
- **In game 2026-11-05 (Spare), synthesized, not owner-heard.**
- **Offline check 2026-11-16 (Lane B, no human has listened):** `playClack`: 0.03 s, peak −20.4 dBFS, rms −43.3, top 0.8–1.1 kHz. No clip.
- **Owner's ear, 2026-11-30:** "deed sound is ok".

### Rank timer music bed
status: cut · group: ui
Dropped (DEC-192, 2026-11-14): `src/rank-music.js` deleted; the owner heard it and said "drop it".

### Miss thud
status: cut · group: story · play: result-audio.js playThud
FEAT-131 P1, `src/result-audio.js`. A miss landing on the result card ("no deed", an item missed, a load
that never arrived — never a cost like stock bought): a dull knock, sine 110 → 50 Hz over 0.22 s, under
50 ms of noise lowpassed at 320 Hz.
- **In game 2026-11-05 (Spare), synthesized, not owner-heard.**
- **Offline check 2026-11-16 (Lane B, no human has listened):** `playThud`: 0.13 s, peak −16.5 dBFS, rms −35.0, top 100–140 Hz. No clip.
- **Owner's ear, 2026-11-30:** "get rid of miss thud". Removal: FEAT-345.

### Pump nozzle
status: cut · group: story · play: pump-audio.js playNozzle
FEAT-50, `src/pump-audio.js`. The nozzle seating as the pump opens: sine thunk 170 → 55 Hz in 70 ms
under a short lowpassed noise scuff. Also the nozzle out when a visit settles with nothing pumped.
- **Owner's ear, 2026-11-02:** "bad but fine. i can load other sounds for it" — stays; the owner may drop a take on its dashboard card.
- **Owner's ear, 2026-11-07 (feat120-listen):** "pump handle is good". Read as this entry: the nozzle seating as the pump opens and going back on its hook.
- **Owner's ear, 2026-11-30:** "get rid of pump nozzle. ill try to get a flowing gas sound for this". Removal: FEAT-345.

### Pump flow (motor hum + gas)
status: shipped · group: story
FEAT-50, `setPumpFlow(on)`. Held while F pumps: a 62 Hz sawtooth motor with a 5 Hz wobble, lowpassed
to a hum, a 62 Hz sine reinforcing its fundamental, under resonant bandpassed noise around 900 Hz for the gas going in
(2026-10-20: was 118 Hz / no sub / 1.4 kHz and louder; owner wanted more bass, less level). Built once, gain-ramped
so it spools up and down. Needs driving (on/off), so no one-shot preview.
- **Owner's ear, 2026-11-02:** good, stays.
- **Owner's ear, 2026-11-30:** the motor hum becomes the recorded Pump motor (ZOOM0134, its own card; FEAT-344). The gas going in waits on the owner's recording of a flowing pump.

### Pump gallon click
status: shipped · group: story · play: pump-audio.js playGallonClick
FEAT-50. One tick per whole gallon, the mechanical counter's detent: a 12 ms highpassed noise tick
over a tiny low knock. (Was a three-partial struck-bell ding until 2026-10-20 — owner: "the dinging
should be reduced to a click".)
- **Owner's ear, 2026-11-02:** good, stays.
- **Owner's ear, 2026-11-30:** "good".

### Pump auto-shutoff
status: shipped · group: story · play: pump-audio.js playShutoff
FEAT-50. Tank full or wallet reached: a hard double clack, two highpassed noise bursts 45 ms apart.
- **Owner's ear, 2026-11-02:** good, stays.
- **Owner's ear, 2026-11-30:** "good".

### Pump register (sale final)
status: wip · group: story · play: pump-audio.js playRegister
FEAT-50. Handbrake down: a mechanical ka-chunk (low thunk + two noise bursts) then a bright till ding.
**Redo (owner, 2026-10-26): it should be a cash-register cha-ching** — the drawer-bell ring (two
struck partials, ~2.4 and ~3.2 kHz, 0.4 s) with the drawer sliding open and hitting its stop
underneath, not the current single ding. Synthesize or library (CC0); keep the `playRegister` entry
point and the handbrake-down trigger.
- **Built 2026-10-31, waiting for the owner's ear:** the cha-ching is in `src/pump-audio.js` (three key-lever
  clacks; the bell at 2.4 + 3.2 kHz, each a detuned pair so it shimmers, 0.4 / 0.3 s; the drawer rolling
  open under it and hitting its stop at +0.24 s). Same entry point and trigger. Render:
  `wip/audio/pump-register-sale-final/synth-cha-ching.wav`.
- **Owner's ear, 2026-11-02:** REDO — the 10-31 build is not cha-ching enough: "aim for more of a cha-ching". Reference: https://www.youtube.com/watch?v=4kVTqUxJYBA (ear and spectrum only, never shipped). Do not land 6b67588d's register as is.
- **Redone 2026-11-02 (Spare) to the reference, read off its spectrum:** ~0.2 s of key/gear clatter (cha); a bell on the reference's inharmonic partials 2.1 / 4.8 / 7.4 / 7.75 / 10.9 kHz, the 2.1 kHz ringing ~1 s (ching); the drawer released, rolled and slammed, coins settling. Replaces 6b67588d's take. Take: `wip/audio/pump-register-sale-final/redo-2026-11-02.wav` — owner's ear owed.
- **Offline check 2026-11-16 (Lane B, no human has listened):** `playRegister` (the 2026-11-02 redo, in src): 1.4 s audible, peak −8.6 dBFS (loudest of the set, no clip), rms −32.8, energy mostly 100–140 Hz drawer/thunk under the bell.
- **Owner's ear, 2026-11-30:** keep `redo-2026-11-02`, or a Sonniss register: none is on disk; candidates to re-download are GDC 2017 Part 8of9 (*The Soundcatcher – Electric Cash Register*) and GDC 2019 Part 5of8 (*SoundBits – Antiques*, Antique-Cash-Register). The 10-31 synth take moved to `_removed/`.
- **Owner, 2026-11-30 (second note):** one ▶ per row: the `redo-2026-11-02` take is the same code as ▶, so the take is removed.

### Low-fuel sputter
status: shipped · group: truck · play: engine-audio.js playSputterPop
FEAT-50 follow-up, built 2026-10-17 — the mechanic (`src/fuel.js` stepSputter, a real torque dip read
by drivetrain.js) and the sound together: the drone drops out for the stumble's length (firing=false)
and `playSputterPop(depth)` marks each one. The spec it was built to: Starts when the tank holds about **2 real minutes** of fuel at the running-average burn
(src/fuel.js has the rate). Sputters average one every **10 s**, more often as the tank empties, and each
is a matching momentary **torque loss** in the drivetrain — the engine actually stumbles, the sound only
reports it. Sound: the engine drone cutting for a few firing events (gain dips on the oscillator stack in
engine-audio.js) with a low pop or two (short lowpassed noise bursts), timed to the torque dip.
- **Owner's ear, 2026-11-02:** REDO — "sounds like nothing to me". It should be a gaseous exhaust event: a pop, bang or misfire, ideally tied to engine speed (each pop on a firing event at the current rpm).
- **Redone 2026-11-02 (Spare):** the stumble now POPS in the exhaust 2–5 times on the firing grid at the live rpm (rpm/60 × cylinders/2), more and louder the deeper it goes, and the re-light is a bang; each pop a crack (lowpassed noise), a thump (130 → 55 Hz) and the pipe ringing (~250 Hz). Take: `wip/audio/low-fuel-sputter/redo-2026-11-02.wav` (deep, 2000 rpm) — owner's ear owed.
- **Owner's ear, 2026-11-07 (feat120-listen):** "low fuel sputter is sufficient not amazing". The redo stays.
- **Owner's ear, 2026-11-30:** "good".
- **Owner, 2026-11-30 (second note):** one ▶ per row: the `redo-2026-11-02` take is the same code as ▶, so the take is removed.

### Camera-aware mix
status: shipped · group: mix
Not a sound, a bus: in cab view, lowpass the outside world (~2 kHz) as if heard through glass; in
chase view the engine leads the mix instead of the tyres.
- **Prototype 2026-11-02, waiting for the owner's ear:** synthesized in `tools/audio-proto/proto-b2.js`, rendered as a take in `wip/audio/camera-aware-mix/`. Not in `src/` or wired yet. The take is the engine at 3000 rpm plus wind at 25 m/s: chase view, then hood view (camera.js `hood`: there is no separate cab view) from 2.5 to 5 s through a 2 kHz lowpass, then chase again. Needs the same master bus as the tunnel reverb.
- **Owner's ear, 2026-11-02:** KEEP ("has always sounded pretty good"). Wire it with the master bus.
- **In game 2026-11-02 (Spare):** the WORLD bus, `engine-audio.js getWorldBus()` — engine, tires, wind, gearbox, pump, contacts, ambience and bed-cargo hits all route through it; UI sounds (heartbeat, rank glass, result card) do not. `setCabView` lowpasses it to 2 kHz in hood view. FEAT-163's reverb goes on the same bus.
- **Owner's ear, 2026-11-30:** "good".

## Record

### Truck body impact (metal)
status: wip · group: contacts
The shared body layer for every hit. Contact mic taped inside a door panel or bumper (junkyard panel,
or your own truck). Hit it with: open palm, fist in a glove, a rubber mallet, a rock, a 2×4. 15 takes
each, light to hard. This one session unlocks the whole impact system.
- **Owner field session 2026-11-29 (Zoom H1n, auto-level on; raw MP3s in `wip/audio/_field/2026-11-29/`):** six prebuilt layered hits for review — small / med / big, two each — plus two `layer-debris-falling` mixes. Layers: the drawer-of-screws slams (ZOOM0115 :06 trimmed before the rattle, :09, :13), the ZOOM0111 :12 hit, the Land Cruiser hatch slams (ZOOM0102, high-passed 120 Hz for wind and handling), trash-can kicks (ZOOM0107 :09 long, :12 short) and the screws settling after the :13 slam as cab debris. Owner's plan: pick the ones that all sound good, the game plays a random one per hit, sized small / med / big by impulse. Single layers: `wip/audio/_layers/hits/`. In game: FEAT-344.
- **Owner's ear, 2026-11-30:** "really good", with fixes, all made: louder all round (peaks small −6 / med −3 / big −0.5 dBFS, pushed 4 dB into a soft ceiling); one hit each (the screws layer was the slam PLUS a second loud settle 1.5 s later, and the trash-can kick bounced twice; now the settle alone, tight, and the kick without its bounces); the 0111 hit's 0.35 s screw-like rattle trimmed. New layers from the owner's library picks: *Hit Impact Hard Metal Scrap Debris_UC 01* (metal), *PM_RI_Source_53 Rocks Impact Hit Single Stone* and *thick ice hits impacts debris bright 03* (the bass hits). Takes: `small-1/2`, `med-1/2`, `big-1/2`, `layer-debris-falling-1/2`; layers in `wip/audio/_layers/hits/`. The 11-29 takes moved to `_removed/`.

### Material transients (rock, wood, dirt, post)
status: todo · group: contacts
The transient layer per material. Air mic, close. Rock: drop/strike rocks onto rock. Wood: 2×4 on a
log / stump. Dirt: rock or boot into packed earth. Metal post: steel fence post hit with a bar.
10 takes each. Prop-on-prop and debris knocks reuse these.

### Handbrake
status: wip · group: truck
Any car with a lever handbrake. Phone ~10 cm from the lever. 15 slow pulls (ratchet clicks), 15 fast,
15 releases (button + drop clack). Cut each into its own file.
- **Owner field session 2026-11-29 (Zoom H1n, auto-level on; raw MP3s in `wip/audio/_field/2026-11-29/`):** the Land Cruiser lever: `lc-pull-0097` and `lc-release-0097` (ZOOM0097 :17). Not a foot brake, but the owner prefers it to the Tacoma foot-brake take (ZOOM0105). Library pick `handbrake_4` also in `wip/sonniss/_keep/`.
- **Owner's ear, 2026-11-30:** "handbrake sounds approved".

### Damage rattles
status: todo · group: truck
Loose panels rattle louder with damage × road roughness. Contact mic on a loosely bolted panel (or a
sheet-metal offcut on a bolt), shake it at different intensities: 30 s of each. Loop it, gain-driven by
suspension activity.

### Flat tyre flap and panel bang
status: todo · group: truck
Driving on a flat, two stages that follow FEAT-94's damage (owner, 2026-10-27). While the flat tire
still has condition left: the carcass FLAPPING. Once it hits 0 (the tire has come apart): the loose
tread BANGING on that side's body panel, the moment the panel starts taking damage (under the
synthesized Rim grind above, which starts at the same moment). Both are one hit
per wheel turn, so the rate is keyed on that wheel's rpm (`wheelOmega`), and gain rises with speed.
Flap: slap a deflated inner tube / tyre on asphalt rhythmically. Bang: swing a strip of tread or
rubber flap against a sheet-metal panel (contact mic on the panel). One-shot takes, light to hard,
retriggered per wheel turn rather than a fixed loop. Follows on from `playTireBlowout`.

### Stream and pond splash
status: cut · group: world
Throw a rock or bucket of water into a puddle / bucket / stream, varied sizes. Close mic, keep it out
of the spray. 10 takes.
- **Owner's ear, 2026-11-30:** "kill splash for now since we dont drive thru water intentionally".

### Bed cargo slide and thump
status: wip · group: story
Loose haul cargo (FEAT-88). Slide boxes, firewood bundles, a toolbox across a truck bed or plywood
floor; drop them from 10–30 cm. Contact mic on the bed floor gets the boom.
- **Owner field session 2026-11-29 (Zoom H1n, auto-level on; raw MP3s in `wip/audio/_field/2026-11-29/`):** `tote-slide-0109`: a plastic tote sliding on plastic (ZOOM0109 :10.5 to the end).
- **Owner's ear, 2026-11-30:** cut at 1 s (wind after it): `tote-slide-0109-1s`.

### Strap creak
status: todo · group: story
Strapped freight (FEAT-96/97). A ratchet strap tensioned over a box, flexed by hand: creaks and
groans, plus the ratchet itself. 20 takes.

### Ratchet strap click
status: wip · group: story
Accepting a freight or fragile job (FEAT-96/97): the strap going on — a ratchet strap clicking tight,
6–10 clicks slowing to the last hard one. The owner records this one (2026-10-25). Plays once at
accept, from the bed (camera-aware mix).
- **Owner field session 2026-11-29 (Zoom H1n, auto-level on; raw MP3s in `wip/audio/_field/2026-11-29/`):** `tighten-0121` (ZOOM0121 :31.6–:34; it starts at 31.6 to keep the first click at 31.7). Plays on accepting a freight or fragile job. Owner's idea: the tote slide (ZOOM0109) then the ratchet — `tote-slide-then-tighten`.
- **Owner's ear, 2026-11-30:** "i like the slide and then tighten for mission accept". `tote-slide-then-tighten` rebuilt with the 1 s slide.
- **Owner, 2026-11-30 (second note):** `tighten-0121` alone is removed; `tote-slide-then-tighten` is the accept sound.

### Ratchet strap release
status: wip · group: story
The same strap let off at the job's end — the pawl flipped, the strap whipping slack, the hook dropped
on the bed floor. The owner records it with the click. Plays once on the result card.
- **Owner field session 2026-11-29 (Zoom H1n, auto-level on; raw MP3s in `wip/audio/_field/2026-11-29/`):** the strap BREAKING, on freight/fragile delivery (ZOOM0121, from exactly :25 to keep the fiddle before the bang). `A` stops after the first bang (25.50); `B` runs through the second (25.95). Both stop before the hit at 26.35, which rings.
- **Owner's ear, 2026-11-30:** "strap-break-B … was better but still cut a little too short. maybe compress it … i think the 'first bang' you hear is just me releasing the pawl before the actual bang". One take now, `strap-break-compressed`: 25.00–26.32 s, the pawl (25.50), the bang (25.94) and its whole decay up to the third, ringing hit. Compressed 8:1 from −30 dBFS, so the fiddling sits ~26 dB under the bang instead of ~40.

### Log drag
status: cut · group: story
The log-drag mission. Drag a log or heavy branch across dirt and gravel with a rope, steady and in
bursts. 30 s per surface, loopable.
- **Owner's ear, 2026-11-30:** "kill log drag forever".
- **Owner, 2026-11-30 (second note):** confirmed: the sound only, not the mission.

### Tent zip
status: todo · group: story
Camp. Open and close a tent zip, slow and fast. 10 takes each.
- **Owner's ear, 2026-11-30:** the zip when you go to sleep at camp: `camp-sleep-coat-zipper` (MAFX002 Wool Coat metal zipper, fast zips).

### Axe (splitting yard)
status: todo · group: story
Split firewood: the strike, the split, the pieces falling. 20 takes; the yard ambience loop is built
from these at random intervals.

### Fuel can pour (glug)
status: wip · group: story
Owner, 2026-10-22: a "glug glug glug" for pouring the jerry can and the emergency gas into the tank
(items.md §1; both are a 10 min parked pour). Tip a can or a big bottle of water into a funnel: the
glug is air bubbling back up the spout. Slow and fast tilts, 10 takes, plus a 10 s loopable run.
- **Owner field session 2026-11-29 (Zoom H1n, auto-level on; raw MP3s in `wip/audio/_field/2026-11-29/`):** `glug-0124` (ZOOM0124 :04–:07.6). Replaces the pump-flow stand-in `_pourStop` plays today (main.js).
- **Owner's ear, 2026-11-30:** fades out by 2 s: `glug-0124-2s`.

### Pump motor (interface ambience)
status: wip · group: story
Owner, 2026-11-29: a quiet motor-whir bed under the pump face, separate from the nozzle and flow sounds
(Pump flow and the nozzle stay and sit on top). Entering the pump interface plays `1-spin-up`, which
runs straight into `2-loop` (seamless, crossfaded) for as long as the interface is open; leaving it plays
`3-shutoff-wind-down` (the shut-off click and the run-down). Source: ZOOM0134 :26.9 to the end. All three
share one gain (loop RMS −26 dBFS). `preview-enter-hold-exit` plays the whole sequence. In game: FEAT-344.
- **Owner's ear, 2026-11-30:** "pump motor is great all round".

### Service shop ambience
status: wip · group: story
Owner, 2026-11-29: shop tools sprinkled at random as ambience, **inside the service shop menu only, during
daytime hours**. 28 single takes in `wip/audio/_layers/shop/`: impact driver driving screws (ZOOM0117, 12),
an air ratchet free-running (ZOOM0114, 8), impact-wrench rattle (ZOOM0113, 8). `preview-40s-random-sprinkle`
is 40 s of random takes at random gaps (1.5–6 s) and levels (−8–0 dB). In game: FEAT-344.
- **Owner's ear, 2026-11-30:** the sound at :12 of the preview was `impact-driver-12`: moved to `_removed/`. The preview only ever drew the impact driver, so it now picks a TOOL first (never the same twice running), then a take. Added from the library: the miter chop saw (:00–:05), *change tyre 2*, the socket wrench (:00–:02), and *Compressed Air 06* as the air tool. Preview: `preview-45s-tools-mixed`.

## Library

### Rock slide
status: wip · group: world
FEAT-26/27. Impossible to stage. Sonniss / CC0 Freesound "rockfall", "landslide", layered with the
material transients above. AI generator as a fallback.
- **FEAT-379 (agent cut):** the regular roadside slide, `src/rockslide-audio.js`: a rumble bed (Soundrangers *rockslide_02*) under four per-rock impacts (Soundrangers boulder/brick, Antisample *Garbage 09*). Cuts: `wip/audio/rock-slide/cut.sh`; takes rendered by `wip/audio/rock-slide/render.mjs`.
- **Owner's ear, 2026-12-18 (DEC-763):** "workable", but heard from where the slide is, and a heavy low-pass ("the little pebbles"). Done: the bed is the moving mass × 1/d past 12 m, panned to the slide; all of it through a 500 Hz low-pass. Takes `r2-regular-30m` / `r2-regular-120m` (the same slide at two distances).

### Rock slide boss
status: wip · group: world
FEAT-379, `src/rockslide-audio.js`. The boss run's blasting slides: the regular bed's fall with a lowpassed thunder tail under it (heavier, louder), the same per-rock impacts pitched down 18 % for the bigger rocks, and a recorded blast crack (Soundrangers Thunder *big_crack_02*) under charge-audio.js's cartoon blast. Same 1/d (past 20 m) and 500 Hz low-pass as the regular slide (DEC-763). Takes: `r1-boss` (before DEC-763), `r2-boss`.

### Day birds
status: wip · group: world
Day ambience and the camp morning. CC0 / Sonniss forest dawn chorus; pick dry recordings with no
traffic. Faded by the day clock.
- **Owner's ear, 2026-11-30:** daytime nature ambience, kept QUIET: `dew-drops-wind-birds-woodpecker-loop` and `soft-wind-chaffinch-wren-bees-loop` (MAFX001, 44 s loops at −38 dBFS RMS).

### Wind in trees
status: todo · group: world
Ambient loop, level by wind and tree density. Sonniss forest wind beds.

### Fire crackle
status: wip · group: story
Campfire loop. Plenty of clean CC0 ones; 30 s+ so the loop period hides.
- **Owner's ear, 2026-11-30:** the campfire while it is lit, fading out when you go to sleep: `campfire-firewood-small-03-loop` (sm-fire-firewood-small-03, a 17 s loop at −30 dBFS RMS).

### Stream ambience
status: wip · group: world
Near streams, by distance. Two quiet layers (owner, 2026-11-30): far = *Rapid small river flow 02* while near a stream, near = *Calm small river flow 01* on the bank or in the water. Takes: 29 s loops at −36 / −32 dBFS RMS. In game: FEAT-345.

### Construction site ambience
status: wip · group: story
The job-site POI: a quiet ambience when near it (owner, 2026-11-30: "construction site = job site. quiet ambiance when near the poi"). Take `hammer-on-wood` (Sonniss *Hammer on Wood*). In game: FEAT-345.

### Sawmill
status: todo · group: story
Yard ambience (R2): saw whine, log handling, a diesel loader. Positional, distance-faded.

### Quarry crusher
status: todo · group: story
Yard ambience (R3): crusher rumble, conveyor, rocks dropping. Positional, distance-faded.
- **Owner field session 2026-11-29 (Zoom H1n, auto-level on; raw MP3s in `wip/audio/_field/2026-11-29/`):** `rollup-door-loop-worksite-standin`: the roll-up door rolling (ZOOM0103), the 8 s stretch at constant level (auto-level), looped. Owner: at low volume it stands in for work-site machinery.

## Engine bake

### Engine
status: wip · group: truck
AngeTheGreat's open-source engine simulator, recorded on the Windows desktop (its releases are
Windows-only). Job sheet: `.planning/handoffs/HANDOFF-2026-10-17-engine-sim-bake.md`. Branch
`feature/engine-audio` carries the takes between machines.
- **Model:** the game's 3.0 Vulcan V6 (`data/engines.js` `vulcan30`), not the 4.0 Cologne.
- **Dry, muffler-less.** engine-sim renders the manifolds + Y-pipe. The muffler and tailpipe are the
  game's, applied after the pitch-shift, so a muffler is a swappable part and its resonances stay
  fixed in Hz instead of sliding with the playback rate. engine-sim's own muffler impulse response
  (the recorded echo fingerprint it convolves the exhaust pulse with) is replaced by a unit impulse,
  which passes the signal through unchanged.
- **Grid:** 8 rpm points spaced geometrically (750 → 5500, ratio ≈ 1.33, so no loop is shifted more
  than ±15 %) × 3 loads (off / part ~30 % / full) + free idle = 25 loops of ≈ 2 s.
- **Loop length:** each loop must be a **whole number of engine cycles** (one 4-stroke cycle = 2 revs
  = 0.1 s at 1200 rpm). Any other length makes the firing rhythm stumble at the seam.
- **Files:** loops + `manifest.json` in `assets/audio/engine/` (FLAC; ships). Raw takes, the `.mr`
  script, the cutter and notes in `assets/audio/src/engine/` (committed, never ships).
- **Runtime:** play the nearest recordings, `playbackRate = rpm / rpmMeasured` covers the gaps,
  crossfade between neighbours by RPM and load, then the muffler. First sample assets: add
  `assets/audio/engine/` to the `vite.config.js` copy plugin (fetched by URL, not ES-imported, same as
  the `.glb` files).

### Engine muffler reference
status: wip · group: truck
Three takes through engine-sim's **stock** muffler impulse response: free idle, 2340 part, 4140 full.
The grid has dry loops at the same three points, so this card and the Engine card A/B straight away.
Target for tuning the in-game muffler: dry loop + our muffler should land near these. Lives in
`assets/audio/src/engine-muffler-reference/` (committed, never ships).

### Engine-sim crank and start takes
status: todo · group: truck
The starter layer above sits on the engine-sim piston/valve sound underneath it. Requested from the
Windows bake 2026-10-18: `vulcan30_crank_dry` (ignition OFF, S held ~5 s, settled crank rpm logged,
cut on whole 720° cycles so it loops), `vulcan30_start_1..3_dry` (crank → catch → 4 s of flare and
settle, uncut, to check the game's flare shape against), one `vulcan30_crank_stock` for the A/B.
Keep engine-sim's starter at 70 lb·ft / 500 rpm; the game's starter (150 N·m / 280 rpm after the
owner's cadence pass) cranks slower, which `playbackRate = rpm / recordedRpm` absorbs.

## Acceptance

- Every sound above is `shipped` or `cut` (with a reason).
- Each new voice has an enable/volume control beside the existing audio sliders.
- No per-frame node creation for sustained voices: always-running generators with modulated gains, as
  `tire-audio.js` does. One-shots may create nodes per event.
- Sample assets load and play on the GitHub Pages build, not just `npm run dev`.

## Log

- 2026-11-16 (Lane B, `land/feat-120-synth`): the synthesize rows that were wip/todo, finished as far as a numeric check goes. Built paper throw + wet ground (e1d71387); the five in-game wip voices and the register were measured offline (numbers on each row). Offline renders: `node tools/audio-proto/offline.mjs` through a `getAudioContext()` wrapper (the tool alone is silent: `live()` is null until a context exists). Underbody scrape, gravel ping, reverse/diff whine skipped: they wait on the owner's recording or reference clip. No human has listened to any of them.
2026-11-16 (bookkeeping sweep): owner listen / recording cards: `feat120-synth-listen`, `feat120-clips`, `feat120-straps`. Synth rows landed 0123278b (land/feat-120-synth); no human has listened yet.
- 2026-11-29 (sound session): the owner's first field session (Zoom H1n, 40 clips, raw in `wip/audio/_field/2026-11-29/`) cut to takes on the cards above per the owner's notes; layered collision and bump-stop candidates built for review; two new cards (Pump motor, Service shop ambience). Spare, unassigned: Land Cruiser tailgate slams (ZOOM0101) and door slams (ZOOM0099), kept raw. Wiring: FEAT-344.
- 2026-11-30 (sound session): the owner's full listen of the Sounds tab, every card answered (the "Owner's ear, 2026-11-30" bullets). Takes recut and rebuilt; removed takes went to `wip/audio/_removed/<card>/` (never deleted). In-game voices with no preview rendered offline as takes. Code changes: FEAT-345. Recorded takes into the game: FEAT-344.
- 2026-11-30 (sound session, second note): one ▶ per row (the old previews and the duplicate takes removed), the Engine drone row dropped (the engine bake below replaces it), the starter take restarted after the key turn, the coins and job-site rulings (DEC-571).
- 2026-12-21 — closed under ship mode (DEC-810): the shipped sound set is the alpha's; the 13 todo rows move to Later.
