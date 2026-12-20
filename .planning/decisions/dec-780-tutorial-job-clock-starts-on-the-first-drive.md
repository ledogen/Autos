---
id: DEC-780
status: standing
decided: 2026-12-19
area: story
governs: FEAT-403, FEAT-404, FEAT-395, the tutorial job, tut-abandon, tut-details, src/mission.js startZone, src/main.js
supersedes:
---

# DEC-780: The tutorial job's clock starts when the player drives, not at accept

**Ruling.** Owner, dive question job-clock: "start it on the first metre driven" — "The first option offers an exploit. The player could drive to the destination without clearing the cards. Therefore we have to start it when the player drives. Won't we also have a mission start circle? Can't we just rely on that for the trigger? After all, it should teach the player everything they need to know."

**Why.** The rank was spent before it was taught. As built (src/mission.js), a POI job already stages inside its 25 m start circle (START_ZONE_R) and its clock starts only when the truck leaves it; Mom's job is a POI job, so the circle is the trigger. The fix is that her lessons (rank, abandon, details) play inside the circle, before the clock starts.

**Replaces.** Nothing standing: DEC-720 (the job's timer runs while parked) is untouched, since nothing is held.

**Source.** Owner's answers to the deep dive FEAT-403-tutorial-rework (submitted 2026-12-19); recorded by lane t403.
