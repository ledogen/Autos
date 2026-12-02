---
id: DEC-540
status: standing
decided: 2026-11-28
area: story
governs: BUG-258, BUG-128, FEAT-154, test/expedition-camp.mjs, src/poi.js, edge fade, region wall, poiEdgeReturnM
supersedes: 
---
# DEC-540: The edge fade puts the truck back 10 m inside the wall on its own road

**Ruling.** "3. sure but with a buffer maybe '10m inside the wall'", answering the card's item 3: "The rule says the truck is put back within 100 m along the road. On a road that meets the wall at about 3 degrees, it lands 135 to 268 m along. Recommended: change the rule to 'the first spot inside the wall on that road'."

So on the row's own road the return is its first spot 10 m inside the wall (poiEdgeReturnM, what the code already does), however far along the road that is; the 100 m cap goes. Elsewhere the 40 m rule stands.

**Why.** A road meeting the wall at a shallow angle only gets 10 m deep far along it (about 190 m at 3°). The boss prototype replaces this edge behaviour anyway.

**Replaces.** The 100 m along-the-road cap of BUG-128 (2026-11-07), which had no record.

**Source.** Owner, card `bug258-three-limits` (answered 2026-11-28 22:55): picked "Something different", note: "3. sure but with a buffer maybe '10m inside the wall' / all else approved".
