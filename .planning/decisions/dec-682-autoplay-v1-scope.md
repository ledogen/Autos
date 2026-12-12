---
id: DEC-682
status: superseded
decided: 2026-12-10
area: process
governs: FEAT-390, autoplay, test/autoplay.mjs, src/autopilot.js, run log
supersedes:
---

# DEC-682: Autoplay v1 — one baseline driver driving story worlds for hours, collecting data

**Ruling.** The owner, chat 2026-12-10: "we should build an autoplay system so you can evaluate the game yourself.
Potentially we even have enough processing overhead to run multiple game sessions at the same time. We should put in
recorders for performance, frame times, we should look out for when the truck takes damage, especially if it doesn't leave
the road. We should look out for screwed up intersections and other undrivable areas. The idea would be I can leave the
game running itself for hours or days at a time and it can just collect data about the game experience. We should keep it
simple at first so we don't have to worry about letting the autoplay buy items or manage part condition or anything like
that. We just put it on a map and let it drive around and we collect data about the world and weigh it against the type of
driver that we're using. Maybe we should just start with a standard driver for now. Maybe higher than average precision but
average pace which should be about 20 to 30 percent faster than it is today. We should start with just one driver and
establish a baseline. … we should just give the AIs unlimited hunger and energy to keep it simple for now as well. … Focus
on story for now." Then, on the orchestrator's proposal (recorders: perf, damage by where, undrivable places with captures,
unfair surprises, grade exposure, driver workload, an incident art board; damage applies and a disabled truck takes the
tow; a new seed every ~2 h): "mint and start autoplay".

**Why.** The owner wants the game evaluated by driving it, unattended, at scale.

**Replaces.** Nothing.

**Source.** Owner chat 2026-12-10.
