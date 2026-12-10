---
id: DEC-673
status: standing
decided: 2026-12-09
area: world
governs: BUG-315, FEAT-302, src/poi.js, poiPadSetback, poiDriveGrade, poiSetbackMaxCutFill, set-back, driveway, pad yaw, lay-by, tutorial seed
supersedes: DEC-672
---

# DEC-673: Set-backs are a siting option everywhere; POIs may re-pick; pads may be angled

**Ruling.** The owner, in chat 2026-12-09: "Repicking is absolutely allowed in the pursuit of making the generation better … if
we're considering setbacks everywhere that increase the amount of valid POI locations, or at least the option of using setbacks
everywhere, that is absolutely a fundamental generator win that is 100% worth throwing away the tutorial seed for. We can always
find another tutorial seed. We're still pre-alpha. This is absolutely the best time for us to change our fundamental generation."
On angles: "I'd also like to add if you weren't considering it angling the actual POI pad. This is rural America, so something
like that isn't terribly uncommon." On long driveways: "I don't think I want to commit to long winding driveways yet."
Standing from earlier the same day: lay-bys are fine for the store and the gas station when the road is flat and level;
driveways are the more elegant solution long term.

**Why.** DEC-672 read "driveways should expand the number of location options" as "convert lay-bys in place, move no POI",
which kept the pool exactly as small as before. The owner's intent is the pool itself: a site where only a set-back fits is a
valid POI site, and the region re-picks from the larger pool.

**Replaces.** DEC-672 (the pinned SITE_SETBACK pool and upgrade-in-place). DEC-440 / DEC-517 (the set-back itself), DEC-602
(the lay-by auto shop) stand. The tutorial seed (DEC-526's pick) is re-chosen by the owner from new candidates.

**Source.** Chat 2026-12-09.
