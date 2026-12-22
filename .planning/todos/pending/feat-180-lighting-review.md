---
id: FEAT-180
type: feature
status: open
severity: minor
opened: 2026-11-06
source: owner, 2026-11-06 playtest (via the orchestrator)
relates: BUG-112 (bore lighting), the sky / day clock (SM-1), POI halos
---
lane: Spare

# FEAT-180: a lighting review and interview, then a sun that lasts until about 8 pm

## Next steps
Orchestrator: land feature/perf's fog cube (07123700, DEC-286; `src/sky.js` only, smoke on main). The fog was ~3.5 of the
rebuild's +9 % GPU; the rest is elsewhere in the rebuild (next suspect, unmeasured: the sky's 5-octave texture noise
per sky pixel, SKY_PARAMS.texture). Owner: the far-side fog look (card `feat180-r5-look`).

Owner, verbatim: "I think we could do a bit better on the lighting system And Skybox. Go ahead and create an artifact
with screenshots of the car on a road with a landscape in the background at different times of day. And then design
some questions For me to help understand what it is about the lighting system that isn't doing it for me. My initial
thoughts are at dawn. The world appears dark, the sun is bright, and the fog is orange and also quite bright. Certain
things like the POI halos are distractingly bright at nighttime and low light dawn and dusk. During daylight everything
works pretty well but the lack of clouds and definition in the sky is definitely a limitation. The way we handle being
in the shadow of a mountain is also tricky. Sometimes it feels like you drive into a shaded area spontaneously and it's
extremely dark. Sometimes it kind of pops in when the mountain loads into draw distance. I don't exactly know what I
don't love about the current lighting, but let's get the questions and screenshots and hopefully you can interview me to
figure out what it is I think is lacking. Maybe go over the systems we have in place and how the current lighting system
works so I have a basic understanding and can speak the language."

And: "The sun sets a little bit too early. I'd like for a player to be able to comfortably drive until about 8pm before
The low light starts really being limiting"

## The deliverable first (orchestrator, 2026-11-06): ONE artifact

- Shots of the truck on a road with landscape behind, at several times of day, on random seeds (never seed 6 alone).
- A plain-language explainer of how the lighting works today: sun, sky, fog, shadows, the far-terrain shade, POI halos.
  GPU terms get a one-line gloss each.
- The interview questions.
- A sun-until-8-pm proposal with before/after shots.

**Change nothing in `src/` until the owner answers.**

## Acceptance

- [x] The artifact, in front of the owner.
- [x] The owner's answers → a scoped build list (below).
- [ ] Pieces 1–7 landed, each proved; the combined shot sheet in front of the owner (the dusk interview).
- [x] Round 5: the far-side twilight fog desaturated (`duskAway`); the rebuild made landable (main merged, ladder re-pinned).
- [ ] Landed on main (orchestrator).

## The review page (Spare, 2026-11-07)

[link removed]. Built by `wip/feat-180/` (`shoot.mjs`, `gen-page.mjs`, `curve.mjs`, `page/`).
`src/` is untouched: the 8 pm frames swap `SKY_CYCLE.keyframes` in-page.

- **Shots:** the truck on a road at 05, 06, 07, 09, 12, 16, 18, 19, 20 and 22:00 on random seeds 3583777560,
  1172941705 and 701336435. Normal preset (the default), fog on, low-beam frames at 05, 20 and 22:00. Each spot is
  a road facing the evening sun with open ground falling away ahead.
- **The explainer:** looks and keyframes, the Preetham sky and its cubemap, the key / fill / moon lights, exposure
  and ACES tone mapping, FogExp2 by preset, the two shadow maps, and what ignores the light (the rings).
- **Findings from the code and the shots:**
  - Dawn is a 3 h blend with linear fog over a sky that jumps.
  - The key light slides between the moon and the sun at dawn and dusk.
  - The sky-sun swings 205° below the horizon.
  - The rings never dim.
  - Mountain shade ends about 200 m out and pops in as terrain streams.
  - Shade at low sun loses about two-thirds of the light on a sun-facing slope.
  - **The world's edge is a flat fog-coloured band with a hard line at the horizon**, the brightest thing at dawn.
  - There are no clouds.
- **Nine questions:** the owner answers in tracker item `feat180-lighting`.
- **The 8 pm proposal:** evening 18:00 → 19:30 and night 20:00 → 21:00. The sun sets about 20:12 instead of 18:56.
  It shifts the opening's light (18:00 becomes 17° afternoon sun, question 9).
- **Ring frames dropped.** A skipped opening leaves the casserole job running, and rings hide while you're on a job.
  Question 3 relies on the owner's own experience of the rings.

## The owner's answers (feat180-lighting, 2026-11-07 17:52Z, verbatim)

"General: clearly visible in the first couple screenshots on the first seed the sky color does not match the color of
the void below the horizon when there's no terrain blocking the skybox the sky clearly cuts off on a sharp line and
it's super jarring we should extend the skybox so that it wraps at least 45 degrees below the horizon something like
that seems like the simplest illusion to me but maybe there's a better one that you know of. You said headlights are
off when the Sun is up. I don't know if that's entirely true because they're definitely present Maybe the brightness
is adjusted though 1. ground should be darker if sky is still black. Or bring sky up a little bit. Fog looks like it's
adding light to the scene i.e. distant objects are brighter than near ones 2. We already have moon phases so it should
be reflective of that. I would describe current state as super dark i.e. what new moon should be. you can only really
see the road lines near the player not in the distance. Full moon should be bright enough to see without headlights
but barely 3. A 4. E then A 5. Honestly it works well but sometimes terrain pop in means the shadow under you changes
abruptly. I don't see a great fix except maybe fading it in? 6. All of those things are good. The sky isn't amazing.
But shadows, shading, colors and contrast are good imo. Not a huge fan of the fog but it's a necessary evil. I would
probably prefer to desaturate the fog slightly at all times of day 7. not exactly. I love the art style of Zelda botw
but my game is supposed to take place in the high sierras of California so its going to be a little browner and
grayer and Zelda's Swiss alps in springtime look. But the lighting and relatively low poly look is similar to my goal
8. Night should add challenge esp on new moon. Headlights should make it doable. I think the current look and
headlight performance captures "new moon but your headlights work" quite well 9. Approve. Keep dusk opening. But we
need to make dusk look nice"

## The build list (orchestrator, 2026-11-07): build now, in this order

Each piece lands on its own when green (smoke solo through the slot). No owner look per piece: ONE combined shot sheet
(random seeds; dawn, noon, dusk, new-moon and full-moon night) after 1–5 land, which is also the dusk interview
("we need to make dusk look nice").

1. **The horizon** (General + 4e). Lose the flat band and the hard line where the sky meets the world's edge.
2. **Fog** (1 + 6). Fog is never brighter than the land it covers (dawn and dusk especially), and slightly
   desaturated at every hour. Dawn: land and sky agree (darker ground while the sky is black, or the sky up a little).
3. **POI rings dim with the light** (3a).
4. **Night by moon phase** (2 + 8). New moon = today's night exactly (protect "new moon but your headlights work");
   full moon = the road just drivable without headlights.
5. **The 8 pm sun** as proposed (evening 18:00 → 19:30, night 20:00 → 21:00). The opening keeps dusk light: move
   OPENING_START (hour 18) to the new dusk and fix any text that names 6 pm.
6. **Mountain shade fades in** instead of popping as terrain streams (5).
7. **Clouds:** faceted, flat-shaded cumulus (4a), after the horizon.

- **Protect** (6): daylight shadows, shading, colours and contrast. Prove noon unchanged with before/after shots.
- **Reference** (7): BotW's light and low-poly look in a browner, greyer High Sierra palette. A direction, no frame pulls.
- **Headlights by day (checked, General):** the review page was wrong. Nothing switches them off by sun height: the
  player's L key sets off / low / high at any hour. By day the CAST beams run at 10 % of their night strength
  (`LIGHT_ENV.dayScale` 0.1 in `src/vehicle-model.js`, ramped to 100 % by the sky's night factor between a sky-sun
  4° up and 6° down), and the lens glow on the truck's face is full strength at every hour.

## Pieces 1 + 2 built (Spare, 2026-11-07): the horizon and the fog — `src/sky.js` only

They land together. Piece 1 alone makes dawn worse: the too-bright dawn fog would bleed up into the black sky.

- **The horizon (1).** The fog-coloured ground disc in the sky bake is gone. Its top edge against the raw sky WAS the
  line. Instead the sky shader itself (three's Sky, patched in `SkySystem`'s constructor) paints every direction
  below the horizon in the fog's radiance and converges the sky on that colour over the lowest `HAZE_DEG` (8°).
  Fogged land, the world's edge and the sky now meet with no line, in baked and live mode alike.
  - **Why not the owner's "wrap the sky 45° below":** the fogged terrain at the draw edge must match what is behind
    it below the horizon. With the sky wrapped down, every distant ridge would show as a fog-coloured shape against
    sky-coloured void: the line moves onto every silhouette. Converging the sky onto the fog keeps one colour from
    the fogged land through the void to the horizon, then blends it into the sky.
- **Land and sky agree at dawn and dusk (2).** Between night and a lit look, the light on the land (key, fill,
  exposure, fog) now follows the sky's own brightness (the Sky shader's vSunE^1.5 at the sky-sun's height,
  `skyBrightness`), not the clock. The sky stays black until the sun is 2.3° under the horizon, then brightens
  steeply. A light that blended linearly in time lit the land while the sky was black: at 05:00 it was 33 %
  morning. It is now 1.2 %. The sky's own fields still blend by time, so the sky is unchanged. Morning → day →
  evening blends are unchanged (both looks lit).
- **Fog never brighter than the land (2).** `fogRadiance()`:
  - The fog is first desaturated 20 % at every hour (`FOG_DESAT`, the owner's "slightly").
  - Then it is capped so fog ÷ land is never above the day look's own ratio. The day look sits exactly on the cap,
    so noon keeps its brightness.
  - "Land" is ground of every slope under the look's key and fill: the key's share is (1 + sin el) / 2.
  - The morning look was 2.8× over the day ratio (its fog is now ×0.36) and the evening 4.2× over (×0.24).
  - Night is under the ratio and untouched, beyond the desaturation.
- **Proof (wip/feat-180/look.mjs on the review's spots, before = main):**
  - **Noon:** in the lower half of the frame, 0.2 % of pixels move > 4 levels (the truck's settle, grass edges).
    The changes are the far band (desaturation) and the old line.
  - **Dawn:** the cream band under a black sky at 05:00 and 06:00 is gone; the land is dark until the sky comes up.
  - **New-moon night:** the same as today's, but for the softer horizon.
- **Open for the dusk interview:** facing a low sun, the capped haze reads as a darker band under the glow. The rule
  as written makes it so. The alternative is fog that keeps its authored brightness only toward the sun (lit from
  behind, as real haze is), which bends "never brighter than the land" there.

## Piece 3 built (Spare, 2026-11-07): the rings dim with the light — `src/main.js`, `src/sky.js`

Owner 3a: "dimmed with the light, like everything else".

- **What dims.** Every curtain `_ringMat` makes: the POI rings, the pump zones, the start and target rings, and the
  scenario light columns. Each keeps its authored colour in `userData.base`.
- **How.** Each frame the colour is re-set from the dust and smoke's own light multiplier (`particleLight`), divided
  by the day look's value. So noon is exactly the authored colour; without that division it would carry the
  dust's 5 % blue cast.
- **Measured** in a story run on seed 3583777560 (`wip/feat-180/ring-read.mjs`, display sRGB of the orange ring):

  | Hour | Orange ring | Note |
  |---|---|---|
  | 12:00 | 255, 122, 24 | 0xff7a18, untouched |
  | 17:00 | 227, 79, 9 | |
  | 18:00 | 220, 68, 6 | warmer and redder in the evening light |
  | 19:00 | 95, 42, 5 | |
  | 20:00+ | 78, 38, 5 | about 30 % of noon, with the night's blue cast |

  The blue pump zone goes 79, 200, 255 → 18, 67, 110.

## Piece 5 built (Spare, 2026-11-07): the 8 pm sun and the 19:30 opening — `src/sky.js`, `src/main.js`, `src/day.js`

Owner 9: "Approve. Keep dusk opening."

- **The sun.** The evening keyframe moves 18:00 → 19:30 and full night 20:00 → 21:00, as proposed.
- **The opening.** It starts at 19:30 (`OPENING_START`), the evening look's own keyframe, which is the light 18:00 had
  before the move. The smoke's firing checks read 19:30 and the HUD's "Day 0, 7:30 pm" (BUG-136's check).
- **What the land's light does now.** With pieces 1+2 the land follows the sky's brightness, so it is two-thirds of
  the way to night at 20:00, while the sun is still 2° up. That is earlier than the review's table, which assumed a
  blend linear in time.

| Hour | Sun | Headlight beams (night factor) | Land's light, share of night |
|---|---|---|---|
| 17:00 | 23° | 0 % | 0 |
| 18:00 | 16.6° | 0 % | 0 |
| 19:00 | 10.2° | 0 % | 0 |
| 19:30 | 7° (the evening look) | 0 % | 0 |
| 20:00 | 2° | 20 % | 0.67 |
| 20:15 | −0.5° (sunset ~20:12) | 45 % | 0.91 |
| 20:30 | −3° | 70 % | 1 |
| 21:00 | −8° | 100 % | 1 |

So the light is full until 19:30 and limiting from about 20:00: the owner's "comfortably drive until about 8 pm".
Whether the 19:30–20:15 dusk looks nice is the combined sheet's dusk interview.

## Piece 4 built (Spare, 2026-11-07): night by moon phase — `src/sky.js`, `src/main.js`

Owner 2 and 8: today's night is the new moon, and the full moon is "bright enough to see without headlights but barely".

- **The light.** `SKY_PRESETS.night` is the new moon, unchanged. `SkySystem.setMoonLit(lit)` scales the night's key
  light, fill and fog radiance by 1 + (FULL_MOON_GAIN − 1) × lit, with FULL_MOON_GAIN = 3. A gain of 4 lit the road
  well; the owner's full moon is "barely".
- **The sky.** It lifts with the moon by the same extra light as the haze it fades into: full at the horizon, 35 %
  at the zenith, and zero at new moon. Without it, the full moon's brighter haze stood as a lit band under a black
  sky; the review page round 2 shows the fixed frames.
- **The phase.** It comes from the run's day: a 29.53-day synodic month (one full cycle of moon phases) from a seeded
  start (`seedFor(seed, 'moon')`), one step per run day.
  - The disc shows that phase (`MOON_PARAMS.phase`), and the light follows its lit fraction (1 − cos(phase·π)) / 2.
  - Free roam has no run clock and keeps the slider's disc over the new-moon light.
- **Read in a story run** on seed 3583777560 (`wip/feat-180/moon-read.mjs`, the night key at 22:00):

  | Run day | Phase | Key intensity |
  |---|---|---|
  | 1 | 0.38 | 1.14 |
  | 3 | 0.24 | 0.89 |
  | 6 | 0.04 | 0.71 |
  | 7 | 0.03 | 0.70 (the new moon: the night look's own key) |
  | 10 | 0.23 | 0.88 |

- **Owner questions** (review round 2, 5 and 6): is the full-moon brightness right, and should the cycle be the real
  month or 12 days, so that every run sees both a full and a new moon?

## Round 3 review: both builds (owner, 2026-11-08 ~21:30 local, verbatim)

Two builds are now under review side by side: Spare's tweaks to the current lighting (`land/feat180-next`
0be79cae, :3887) and the Opus ground-up rebuild (`proto/lighting-redesign` 44d284d2, :3890, handoff
`.planning/handoffs/HANDOFF-2026-11-08-lighting-redesign.md`). Owner: "im gonna give notes for both and see which
converges first." Both lanes get their notes after the owner clears them.

**Legacy (Spare, :3887):** "fog at noon is way too white and bright. it should have some blue to match the sky. the
sky is also way too white esp near horizon and around the sun. this should be a summer day blues skies. love the
sun sprite but its a little pixellated due to the bake. sunrise is pretty great. fog is a little smoggy brownish and
it does a bad job of hdiding the world edge when terrain is backlit. sunset pretty samey to sunrise. i feel like we
dont capture the blue of mornings and orange of nights well. i love the brightness of full moon and new moon. i like
how challenging the  visibility at nighttime is."

**Rebuild (:3890):** "impressive first pass i dont hate it at all. fog looks like it appears far away but very
suddenly it hides the edge of the world much better. i might prefer if it fades in a little closer to the player.
the color is nice. it could maybe be a teensy bit bluer but not bothered by it. the colors of terrain and esp the
truck look a little washed out compared to before. the shadows are also a lot brighter. overall there is less
contrast. i would say as far as subjects the rebuild looks like a raw photo and the legacy looks like you put the
same pic through lightroom. i prefer the stylized more contrasty image of the legacy see if we can push the rebuild
in that direction. crush the shadows and pump the saturation a little i suspect it has to do with the "eye
adaptation" sunrise and sunset skybox colors are epic. the desaturated subject look remains. nighttime: the stars
are epic. there is practically no difference between new moon and full moon apparent brightness probably from the
eye autoexposure. gotta fix that. also the headlights are way overpowered now probably from the same autoexposure.
i can see like an entire mountain if the lights are shining. gotta fix that too."

Cross-reference the legacy build when tuning the rebuild: the owner's night (moon brightness, how hard it is to see at
night) and its contrast are the legacy's. The rebuild's sunrise and sunset sky, its stars and its fog colour are the
keepers.

## Round 5 / rebuild round 3 notes (owner, 2026-11-08 late, verbatim)

Spare's round 4 (`land/feat180-next` ac736514, :3887) against the rebuild's round 2 (`proto/lighting-redesign`
9fc6900d, :3890):

"i want to like the new system because it feels more flexible. its still inferior in a few ways
first of all i think the night darkness fix may have killed a little detail in the stars. i can still see them but
it feels like i can only see the bright ones.
the new system has murkier fog at noon which makes look a little duller. try to match the color of the legacy
current state.
i much prefer the blues and greens in the sky during sunrise and sunset in the legacy sky. i can also see the sun and
the horizon more clearly. the rebuild really blows out the sky with fogginess and scatter at dawn and dusk. if we
cant get that i might just want to improve legacy night sky with the improved scatter and stars and then the
orbital motions.
rebuild fog hides the terrain edge much much better. it sacrifices some clarity to do so but i like that its honest
about how far we actually draw.
keep trying to converge both towards excellence. legacy - hide terrain edge better, build stars and nighttime
scatter and the orbital motions
rebuild - work on less fog glare at dawn and dusk. slightly lighter fog at noon. better sky colors. bring back the
stars dynamic range"

The owner's fallback if the rebuild can't match the legacy's twilight: the legacy plus the rebuild's night scatter,
stars and orbital motions.

## Frame cost: main vs round 5 vs the rebuild (Spare, 2026-11-09 01:05–02:01, quiet machine)

So the pick between round 5 and the rebuild can be made on the look alone.

- **At 60 Hz, nothing drops a frame.** Every build, hour and seed holds a 16.6–16.7 ms median frame and a
  17.4–17.7 ms p95 (the time 95 % of frames beat) at Normal on the M4 Air. That is vsync: the display's 60 Hz
  refresh, where a frame that finishes early waits for the next refresh. So the median sits at 16.7 ms whatever the
  frame costs.
- **Uncapped, the GPU's real time per frame:** both branches cost +0.5–0.6 ms (+11 % and +13 %) over main at noon,
  on every seed. At dusk and night all three are within ±0.2 ms of main, the retest's own spread.
- **Draw calls** (one batch of triangles the CPU hands the GPU) are 119–121 in all three. The rebuild draws 2 % more
  triangles.
- **The one CPU difference is the rebuild's clock push.** Each push integrates the atmosphere on the CPU: 4.0–4.2 ms
  by day and 2.5 ms at night, against 0.2–0.3 ms. Story pushes once per 0.1 game hour, about every 6 s at a 24-minute
  day. That is one 4 ms spike every 6 s on top of ~1.5 ms of CPU per frame, inside the 16.7 ms budget. It was not
  measured in a story run.

| Build | Hour | 60 Hz frame median / p95 (ms) | Uncapped frame median [seed range] / p95 (ms) | Δ uncapped median vs main | Draw calls | Triangles | CPU per frame at 60 Hz (ms) | Clock push (ms) |
|---|---|---|---|---|---|---|---|---|
| main | 12:00 | 16.7 / 17.5 | 4.63 [4.4–4.9] / 5.97 | — | 119 | 605k | 1.57 | 0.3 |
| main | 18:45 (main's own dusk) | 16.6 / 17.6 | 4.90 [4.6–5.2] / 6.20 | — | 119 | 605k | 1.51 | 0.2 |
| main | 20:00 (night on main) | 16.7 / 17.4 | 5.53 [5.4–5.7] / 6.53 | — | 120 | 605k | 1.56 | 0.3 |
| main | 23:00, low beams | 16.7 / 17.5 | 7.03 [6.8–7.2] / 8.33 | — | 120 | 605k | 1.54 | 0.3 |
| round 5 | 12:00 | 16.7 / 17.5 | 5.13 [4.8–5.4] / 6.33 | +0.50 | 119 | 606k | 1.56 | 0.3 |
| round 5 | 20:00 (dusk) | 16.7 / 17.7 | 5.40 [5.2–5.6] / 6.40 | −0.13 | 121 | 606k | 1.52 | 0.3 |
| round 5 | 23:00, low beams | 16.6 / 17.6 | 6.90 [6.6–7.3] / 8.07 | −0.13 | 121 | 606k | 1.55 | 0.2 |
| rebuild | 12:00 | 16.7 / 17.6 | 5.23 [5.0–5.4] / 6.60 | +0.60 | 120 | 619k | 1.48 | 4.0 |
| rebuild | 20:00 (dusk) | 16.6 / 17.7 | 5.43 [5.3–5.6] / 6.50 | −0.10 | 120 | 619k | 1.42 | 4.2 |
| rebuild | 23:00, low beams | 16.6 / 17.7 | 7.23 [6.9–7.7] / 8.50 | +0.20 | 120 | 619k | 1.44 | 2.5 |

Each value is the mean over the three seeds. Per seed, the noon delta is +0.4 / +0.6 / +0.5 ms for round 5 and
+0.6 / +0.7 / +0.5 ms for the rebuild.

**Method**

- **Builds:** main ed0a93bb (the scratch checkout `CarGame-spare-base`); round 5 = `land/feat180-next` 31ccec77
  (:3887); the rebuild = `proto/lighting-redesign` 5bfea3f5 (:3890). Both branches lack some of main's later
  non-lighting `src/` (road junction geometry, prop impostors, the BUG-140 physics), so a delta includes that too.
- **Harness:** PERF-08's idle method (`test/profile.mjs`: the `?prof=1` handles, wait for the full terrain ring and
  for the route warm to drain, then settle), plus the clock pinned with `sky.setTimeOfDay`.
  - The truck sits on each review spot (`wip/feat180-next/s<seed>-spot.json`). The camera is 14 m behind and 4.5 m up
    along the spot's heading, the same for every build and hour.
  - Normal preset: terrain ring 2, shadows on.
- **Render size:** headless Chrome on Metal at a device pixel ratio of 2. Normal's 1200-line cap brings that to a
  2066 × 1200 canvas, which is what the owner's Air draws at Normal.
- **Seeds:** 3583777560, 1172941705 and 701336435, the review's random seeds.
- **Hours:**
  - Noon is 12:00.
  - Dusk is 20:00, with the sun about 2° up in both branches. Main's own dusk is 18:45 and its 20:00 is already
    night, so main has both rows.
  - Night is 23:00 with low beams on, as driven. Free roam, so it is the new moon's light.
- **Two passes:**
  - **60 Hz:** vsync on, a 20 s window per hour.
  - **Uncapped:** Chrome's `--disable-gpu-vsync --disable-frame-rate-limit`, so rAF (the browser's per-frame
    callback) runs as fast as the GPU allows and frame time is the GPU's real time per frame. A 10 s window per hour.
- **Thermal drift.** The Air is fanless and throttles under sustained uncapped load. A first uncapped pass drifted
  up to +1.7 ms within 8 minutes and was discarded. The kept pass rotates the build order per seed (each build once
  in each slot) and idles 75 s between boots. It also repeats its first boot at the end, and the repeat came within
  0.2 ms: 4.4 → 4.5, 4.6 → 4.8, 5.4 → 5.4 and 7.2 → 7.0 ms.
- **Compare builds within an hour, not one hour against another.** The hours always ran in the same order inside a
  boot (12 → 20 → 23), so part of the rise from noon to night is the chip warming up.
- **Load:** 2.3–6.8 throughout (the 1-minute average). That is this run's own headless Chrome plus four idle Vite
  servers, and Steam briefly at 01:15. No other lane ran heavy work, and the load never went above 8.
- **Scripts and raw runs:** `wip/feat-180/cost/` in main's checkout (git-invisible): `cost.mjs` (60 Hz),
  `cost2.mjs` (uncapped), `batch.sh` / `batch3.sh`, `table*.mjs`, and `runs/`. No build's code was changed.

## Rebuild round 4 (Spare, 2026-11-14): the owner's 11-14 notes — `src/sky.js`, `test/sky-ephemeris.mjs`

Owner's pick (card `feat180-pick`, 11-14, now DEC-196): the rebuild is carried forward. Built on
`proto/lighting-redesign` (main merged in, 754aa802), one item per line of the note:
- `aod` 0.02 → **0.005**; `duskSat` ("twilight: + saturation") 0.3 → **0.5**; `dusk` ("twilight: teal") 1.3 → **0.3**;
  `skySat` was already 1.0.
- "land beyond ÷ flat" split in two: **`beyondRise` 2.2**, **`beyondSet` 1.5** (morning / evening by solar noon).
- **Sky texture** (`texture` 0.8, "sky texture"): the legacy's texture is three's Sky cloud layer left on at its defaults
  (value-noise fbm on a plane overhead). Ported as a zero-mean brightness ripple of the sky (sky only, not the fog).
- **Twilight evenness** (`even` 0.5, "twilight: sky evenness", Atmosphere folder): while the sun is under the horizon
  (fading out by 15° up) the sun's sky is pulled toward its own mean brightness in log, the mean kept. At 20:30 the
  sun-side : anti-sun ratio 4° up goes 16 → 4 (0.5) → 1 (1.0); at 04:36 5.3 → 2.1. Colour is kept; the land is untouched.
- **The 20:16 brightening, root cause:** the eye counted half of a sun-facing wall's light, the flat land only sin 3°
  of it (the key is held 3° up), and both lose the sun in the ~3 min its disc takes to set, so the eye opened faster
  than the land darkened: +5–10 % from 20:12 to 20:19. Fix: the wall's share of the eye hands over to the ground's
  over the sun's last 15° (`EYE_WALL_EL`). The land at 20:00 reads +85 %. `sky-ephemeris` now pins it (2-min steps
  18:00–21:00; fails ×1.048 at 20:16 before, passes after). The evenness fade went to 15° for the same reason (over 6°
  it lifted the zenith 22 % from 19:46 to 20:07).
- **Found, not fixed (owner call):** on a moonlit night the land brightens ~3× from 21:10 to 21:20 (and dims ~23 % at
  04:37 at full moon). Cause: the eye adapts to only `moonAdapt` (0.15) of the moon, so when the sun's twilight leaves
  its input the eye opens onto the moonlit land. Gone at `moonAdapt` 1, which also loses the full/new-moon difference.

Log: 972b1ab4 (+ the sheet commit). sky-ephemeris: the new check passes; its 4 brightness-ladder FAILs are the
round-3 ones (single eye curve, re-pin before landing). Smoke boot,drive: see the card.

## Round 5 (Spare, 2026-11-14): the far-side fog, and landable — `src/sky.js`, `test/sky-ephemeris.mjs`

Owner (card `feat180-r2-look`, verbatim): "1. keep / 3. without contrast it would be boring so no. / time: 5.71hrs. the
yellow green fog is sweet when looking into the sun but jarring when looking away (looks like toxic gas). any way we
could desaturate fog on the far side of the sun around twilight? the same change would go well for sunset. / 4. i
honestly cant perceive this so keep / put this on main. its way better than what we have". Items 1, 3, 4 → DEC-197..199.

- **Why the far side went yellow-green.** The horizon band (under 3°) is deliberately left out of the teal split tone,
  so all round it carries the scatter of the reddened low sun. Opposite the sun at 05:43 that is a dim khaki as
  simulated (sRGB 90,69,41 in the LUT). The twilight saturation (skySat 1 + duskSat 0.5 = ×1.5) drives its blue to 0:
  98,67,0, a dark yellow, which reads olive / yellow-green. Toward the sun the same band is bright (157,89,0), so the
  same boost reads orange. The fog is that band (the land below the horizon fogs to the 2° row), so it shows most there.
- **Fix: `duskAway` 0.7** ("twilight: desaturate away from sun", Atmosphere). In the LUT bake, the twilight saturation
  is multiplied by 1 − duskAway·(1 − cos γ)/2·tw, γ the angle from the sun, tw the existing twilight window (in from 14°
  up, out at the end of twilight). It fades out above the band as the teal comes in (3° → 15°). The LUT is what both the
  sky and the fog read, so fog == sky still holds, and it costs no GPU work (the bake is CPU, once per clock push).
  Anti-sun horizon at 05:43: 98,67,0 → 81,71,60 (0.5: 86,70,51; 0.85: 77,72,67); sunset mirror 20:08 likewise; noon
  unchanged. Picked from `wip/feat-180/r5/` (seeds 1172941705, 3583777560; `a0` = before, `a0.7` = after).
- **Legacy deletion:** nothing left to delete. This branch already replaced main's sky (the Preetham Sky + SKY_PRESETS
  looks, the separate MoonSystem in main.js, the ring-light divide) outright in rounds 1–3; there is no legacy path,
  switch or dead slider in `src/` (every SKY_PARAMS / MOON_PARAMS key is read; `multiScatter` has no slider but is read).
- **sky-ephemeris re-pinned** (failing since round 3: the land got its own eye and landGain in round 2):
  noon white surface ~1 ±0.25 → **~1.7 ±0.25** (landGain 2.0 into ACES at exposure 0.5); sunset 25–70 % → **8–20 %**
  of noon (12.4 %, the steep golden hour); moonless night < 1 % → **1.5–5 %** (3.0 %, the eye levels out so the moon
  shows); full moon 1–5 % → **6–16 %** and > 2× new (10.9 %, 3.6×). New check: at 05:43 and 20:08 the anti-sun horizon's
  chroma is < 0.5 (1.00 → 0.44) and the sun side within 2 % of duskAway 0.
- **FEAT-214 night lights** under this exposure: unchanged mechanism (emissive × ACES at the land's 0.36 night
  exposure, the same value main used). Shots `wip/feat-180/r5/poi/` (seed 17): shop sign and home curtains read
  clearly at 21:30; at 19:15 the shop's lamps are on with the sun still ~7° up (sunset is 20:18 here) — FEAT-214's open
  dusk-vs-clock question, not changed.

## Log
- 2026-11-14 (Perf lane): GPU cost of the merged rebuild, A = 60131770 (main before 0a515b0a) vs B = main 6bc60be3.
  B costs **+9.0 % GPU active cycles (median of 9 cells, range +7.2 to +15.1 %), +28 to +50 Mcyc/s**, the same at
  every hour; both hold 60 fps; main-thread retired instructions are flat (B −1 to −2 %). Method: one headless Chrome,
  two tabs (A :3892, B :3891), only one drawing at a time, alternated every 2 s ABBA × 12 cycles, ioreport busy × MHz,
  median paired ratio. Freecam 3 m over the parked truck, chase heading; shadow pass every frame; DPR 2, 1045×700.
  Load 6–7.5 (3–4 lanes busy); within-cell IQR ±1–2 %, widest 9917 dusk (1.061–1.115). Harness `wip/feat-180/ab.mjs`
  (perf worktree, git-invisible), raw `wip/feat-180/out/`. B also carries non-lighting src since A (frame cap, gps, camera).

  | Seed | Hour | A Mcyc/s | B Mcyc/s | B/A |
  |---|---|---|---|---|
  | 4127 | 12:00 | 476 | 518 | 1.095 |
  | 4127 | 19:30 | 481 | 521 | 1.084 |
  | 4127 | 23:00 | 467 | 512 | 1.098 |
  | 58301 | 12:00 | 339 | 369 | 1.090 |
  | 58301 | 19:30 | 345 | 373 | 1.072 |
  | 58301 | 23:00 | 342 | 376 | 1.105 |
  | 9917 | 12:00 | 348 | 379 | 1.075 |
  | 9917 | 19:30 | 476 | 526 | 1.088 |
  | 9917 | 23:00 | 353 | 402 | 1.151 |
- 2026-11-15 (Perf lane, DEC-286): fog cost. Confirm, flat fog (A) vs shipped sky fog (B), same server, 3 seeds × 12:00 /
  19:30, 12 ABBA cycles: B/A median **1.035** (cells 0.997–1.046, pooled window IQR 0.974–1.075): the fog is ~3.5 % of
  the +9 %, not all of it. Fix 07123700: the fog colour (skyGrade of skyHaze, direction only) is baked into a 128² half-float
  cube when `_apply` runs or live exposure moves 0.1 %; each fogged fragment does one textureCube. Cube vs per-pixel
  **0.972** (0.917–1.039); cube vs flat **0.995** (0.985–1.014): the fog's cost is gone. Same frame drawn both ways, 18 views
  (2 seeds × 06/12/19:30 × drive, vista to/away from sun): max diff ≤ 3 levels/channel, mean ≤ 0.14, pixels > 2 levels
  ≤ 0.0001 %; pictures wip/feat-180/look/ (perf worktree). Re-bakes: ~17–51 after a clock push, 0 steady. sky-ephemeris
  green, build ok; no smoke on the branch. Harness wip/feat-180/fog-ab.mjs, fog-look.mjs, summ.mjs.
- 2026-11-16, owner (card feat180-r5-look): "looks right, keep 0.7" (the far-side twilight fog desaturation).
- 2026-12-22 (polish lane P1, decided under DEC-810): dusk was mud and golden hour was not golden. The land's light fell to 1/5
  between 20:15 and 20:45 (gray ground 40,32,34 → 11,6,9 on screen) and the fill went brown, because single scattering in three
  wavelengths leaves the twilight dome reddish. `lowSun()` in `src/sky.js` adds five values, all exactly 0 with the sun over
  28° and from 21:18 to 04:33 (DEC-748 holds; pinned in `sky-ephemeris`): `goldFill` 0.35, `duskFill` 0.4, `duskSky` 0.7
  (decades), `goldSat` 0.9, `duskBlue` 0.65. Gray ground now reads 84,80,81 at 19:15, 43,50,72 at 20:45. The sunset pin moved
  from 8–20 % to 20–40 % of noon. `duskSat`, `even` and `moonAdapt` are untouched (DEC-197, DEC-198, DEC-199). Dawn mirrors it.
