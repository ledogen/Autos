---
id: DEC-576
status: standing
decided: 2026-12-01
area: roads
governs: BUG-274, src/road.js, src/corridor-router.js, road-clearance, road-battery-gates
supersedes:
---
# DEC-576: Roads hugging each other get the narrow fix; the seed 6 pair stays a known red

**Ruling.** The owner, on card `bug274-hugging-roads-reach`, picked "The narrow fix; the seed 6 pair stays a known red", with the note "check the perf impact and report". The narrow fix checks only the final line and re-routes just a leg that still breaks the keep-apart rule; a re-route is refused if it costs more than 1.25 times the original, has a tighter minimum radius, cannot hold its grade profile, or crosses a neighbour.

**Why.** Measured on 17 worlds and 1042 roads: 15 roads move (1.4 %), pairs too close go 8 to 6, junctions and connected pieces unchanged, no place loses a road. The broad fix moved 88 roads and cost one place its road.

**Replaces.** Nothing. The road-clearance red on seed 6 stays known (DEC-544).

**Source.** Owner, owed card, 2026-12-01. It lands only after its cost on the road-building thread is measured and reported, and its full gates pass.
