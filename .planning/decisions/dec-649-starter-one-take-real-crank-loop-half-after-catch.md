---
id: DEC-649
status: standing
decided: 2026-12-06
area: assets
governs: BUG-294, src/engine-audio.js, src/sample-audio.js, assets/audio/engine/starter-take.flac, starter sound
supersedes:
---

# DEC-649: The starter is one take, its real crank looped, half volume once the engine catches

**Ruling.** The owner, chat, 2026-12-06, timing the start by ear on the BUG-294 branch. First: "something seriously aint right
with the starter sounds. start from bare bones and just bring in one sound. i can help time it". Then: "the looped portion is
so early in the recording that it isnt even cranking. the only cranking i hear is after the engine catches because it plays the
rest of the sample". Then: "it sounds fine as is. the starter is loud when you hold it after catch. make it cut in volume like
50% after catch", and "then put it on main".

**Why.** The old cut looped the faint lead-in (45-125 ms of the take). The take's real cranking is from ~0.52 s (chugs ~110 ms
apart). The owner's ear is the judge of the result.

**Replaces.** Amends DEC-633, "retrim the starter sample". The start plays ONE take, `starter-take` (the whole Tacoma take). Its
crank loops 0.585-0.805 s from the key press. The held starter drops to 0.5x when the engine catches. The other layers are off:
the catch recording, the engine-sim crank tick, the release click, and the chugs following crank rpm. Each one stays a debug
switch. "As is" is the orchestrator's reading: the shipped defaults when the owner listened. The owner's own slider moves, if
any, were not visible.

**Source.** Chat, 2026-12-06.
