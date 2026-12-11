---
id: DEC-681
status: standing
decided: 2026-12-10
area: physics
governs: FEAT-388, FEAT-386, src/autopilot.js, driving AI, driver profiles
supersedes: DEC-678
---

# DEC-681: AI drivers are two sliders, skill × pace; four named presets

**Ruling.** The owner, chat 2026-12-10: "id like a fast/slow ai driver knob … id like to be able to capture an unskilled slow
driver (grandma mode). a bold but sloppy driver (drunk mode - current normal+reckless is pretty close ngl very entertaining
to watch). a skilled, fast, precise driver (touge opponent mode), and a regular old attentive and moderate driver
(law-abiding mode)." Agreed: two axes, disposition reframed as pace. Then: "lane discipline doesnt need to be separate.
drunk, touge and grandma should violate lanes in approximately that order. touge should countersteer, i havent really seen
that yet, but let it fall out of pace optimization dont specifically write it in unless it fits. additionally it should try
to stick to the proper lane in straights. consider: good/careful isnt fast enough to competitively race me AND bad/careful
accelerates too fast and brakes too hard to be a grandma"

**Why.** Skill (precise ↔ sloppy) × pace (slow ↔ fast) is a 2×2 that holds all four archetypes; lane-cutting follows pace and
skill, so it needs no axis of its own.

**Replaces.** FEAT-386's three-step disposition (careful / normal / reckless) becomes the continuous pace slider; skill becomes
continuous. DEC-678's default stays what it is (the bench driver's numbers with the lane fixes), now a point on the sliders.

**Source.** Owner chat 2026-12-10, two messages.
