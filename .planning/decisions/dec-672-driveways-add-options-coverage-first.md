---
id: DEC-672
status: superseded
decided: 2026-12-09
area: world
governs: BUG-315, FEAT-302, src/poi.js, poiPadSetback, poiDriveGrade, poiSetbackMaxCutFill, SITE_SETBACK, _upgradeSetback
supersedes:
---

# DEC-672: Driveways add location options; POIs stay at their coverage picks

**Ruling.** The owner, in chat 2026-12-09: "If anything driveways should expand the number of location options". On card
`bug315-coverage-pois`, 2026-12-09, chose "No, coverage first", with the note: "I think this indicative that set backs are too
prohibitively costly and sparse. We should look into enabling set backs to be accepted at more locations broadly and set backs at
optimal locations will fall out".

Read as: POI sites are picked as before (coverage / hash), and a picked site is set back with a driveway wherever its checks
pass; loosening the set-back's limits converts more lay-bys in place and never moves a POI. Built so: the pool is sited with
the set-back pinned at FEAT-302's as-built values (`SITE_SETBACK` in src/poi.js), and the live knobs re-site only the picked pads
(`PoiSystem._upgradeSetback`). Which limit (earthwork cap, driveway grade, set-back distance) is the owner's pick, open.

**Why.** Raising the earthwork cap with the pool sited live moved 50 of 312 POIs at 3.5 m (12 seeds): new pads joined the pool
and pad ids, numbered by order on their edge, renumbered, so the roster's picks redrew. A "set-back pads first" ranking moved
the tutorial seed's joint 4.1 km.

**Replaces.** Nothing standing. DEC-440 / DEC-517 (the set-back itself) and DEC-602 (the lay-by auto shop's exemption) stand.

**Source.** Chat 2026-12-09 and owed card `bug315-coverage-pois`, answered 2026-12-09.
