---
id: DEC-539
status: standing
decided: 2026-11-28
area: roads
governs: BUG-258, BUG-82, test/road-pad-fill.mjs, junction pad fill, triangle aspect
supersedes: 
---
# DEC-539: A junction pad's fill triangles may reach aspect 45

**Ruling.** "all else approved", on the card's item 2: "Pad fill slivers. A gate caps how thin a triangle in a junction pad's fill may be at 40 (longest edge squared over area). One triangle is now 41.1. Recommended: raise the cap to 45."

**Why.** The thinnest triangles are ring-forced stubs beside mouth corners, tiny and area-weighted in the normals; the rounded ridges put one at 41.1.

**Replaces.** The max of 40 in road-pad-fill (no record). The p95 limit of 6 stands.

**Source.** Owner, card `bug258-three-limits` (answered 2026-11-28 22:55): picked "Something different", note: "3. sure but with a buffer maybe '10m inside the wall' / all else approved".
