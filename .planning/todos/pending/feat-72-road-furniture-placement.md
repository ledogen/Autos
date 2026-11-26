---
id: FEAT-72
type: feature
status: open
severity: minor
opened: 2026-08-24
updated: 2026-11-26
relates: ASSET-22, ASSET-31, FEAT-59, FEAT-39, BUG-55, QUAL-23
---
lane: Engine & world

# FEAT-72: Road-furniture placement, derived from the routed centerline

## Next steps
Owner: the look card `feat72-signs-look` (Tier 1 signs, built to DEC-501, on `land/feat-72-road-signs`). On "land it" the orchestrator merges the branch. The mailbox half moved to FEAT-280 / FEAT-275; Tier 2 sign faces get their own ticket.

## Summary
Road furniture is placed from the road's own geometry, never scattered. Tier 1 warning signs (DEC-501) are built: `src/road-signs.js` reads the bends, grades, junctions and slide cuts of the built story region and stands a sign only where its claim is true; `test/road-signs.mjs` fails on any false sign.

## Description

### The gap

`assets/models/sign-{grade,curves,rockslide,tee,cross,stop,icy}.glb` are built, registered as
`signGrade`…`signIcy`, and **nothing places them**. They carry no pool tag on purpose (see below).

**ASSET-22 shipped 2026-09-30, extended to ELEVEN flavours 2026-10-01, and is now the other half
of the backlog here**: `mailboxClassic`, `mailboxTube`, `mailboxLeaning`, `mailboxCluster`,
`mailboxPillar`, `mailboxBucket`, `mailboxPlanter`, `mailboxBarn`, `mailboxLimb`, `mailboxChicken`,
`mailboxFancy` — all built, registered, untagged, and unplaced, for the same reason. So this ticket
now gates **eighteen** finished models instead of seven.

With eleven flavours the placement question has changed shape: it is no longer "put a mailbox
there", it is **which flavour belongs on this driveway**. They carry implied wealth and implied
care, and that is a real signal to spend — `mailboxFancy` and `mailboxPillar` say money,
`mailboxPlanter` says someone tends the place, `mailboxBucket` and `mailboxLimb` say make-do,
`mailboxLeaning` says abandoned. A pool that draws uniformly throws that away. Weight the draw by
whatever the POI already knows about its household rather than by a flat hash.

Road furniture is the one asset class whose placement is *not* a scatter. It repeats along the
network, it is never a destination, and it is positioned from the road's own geometry.

### The rule this ticket exists to enforce

**A SIGN THAT LIES IS WORSE THAN NO SIGN.** A curve warning on a straight, or a left-curve sign on
a right bend, teaches the player that their instruments are untrustworthy — and this project's
instruments (the GPS overlay, the par oracle, the grade readout) depend on that trust. So a
`roadSign` tag pool would be actively harmful: it would make the wrong thing easy.

The road system already knows the truth. The router prices curvature as κ², and the centerline
carries a real min-radius and honest 1-D EMA grade. Every sign must read that truth:

| Sign | Reads |
|---|---|
| `signCurves` | `minR` on the run ahead — place only where the run genuinely bends, and place it far enough back to be useful |
| `signGrade` | the grade profile ahead. **Mind the two elevation series** — `seg.gradeAt` (par) vs `runProfile().gradeY` (carved). The carved one is what the truck actually drives |
| `signTee` | a degree-3 node ahead |
| `signCross` | a degree-4 node ahead |
| `signStop` | a junction the player must actually stop at — a stronger claim than "a junction exists" |
| `signRockslide` / `signIcy` | **nothing yet.** These are terrain and weather claims with no geometric truth behind them. Leave them unplaced until something can vouch for them |
| `mailbox*` (ASSET-22, shipped) | a house POI's driveway, not the road at large. It can be a paper-route drop point (`newsCustomer`, missions.md §2); untagged ones are also FEAT-71 lawn furniture |

### Scope

- Placement runs off the routed centerline, in the same pass that already walks a run, and is
  **deterministic in the seed** — the same region re-streamed must produce the same signage.
  Derive from `hash32(...)`, never `Math.random()`.
- Sign faces the oncoming lane: forward is −Z on every model, and the yaw comes from the
  centerline tangent at the placement station, not from a random draw.
- Set back from the carriageway edge, on the shoulder, and seated on the carved surface — the same
  `_resolveRoadSurface` the props already use, so a sign never floats or buries.
- **Cant and wear belong here, not in the model.** ASSET-31 deliberately ships upright and clean: a
  baked lean makes every sign on the map lean the same way. A small random roll/yaw at placement is
  what sells "faded, shot at, canted".
  - **The mailboxes follow that rule with one deliberate exception.** Four of the five ship upright
    and clean and want the same placement-time cant. `mailboxLeaning` does NOT — its lean, dents
    and hanging door are baked, because they are a *character* (a derelict), not wear, and it is
    one flavour among five rather than every instance on the map. Give it placement cant on top if
    you like, but do not "fix" the baked lean, and do not apply a derelict's cant to the other four.
  - **Paint variety is already solved and is free: use it.** Three curated pools, all five entries
    long: `MAILBOX_PAINT` on `MailBox` for the nine flavours using the standard box, `BARN_PAINT`
    for `mailboxBarn`, `FANCY_PAINT` for `mailboxFancy` (all in `data/prop-models.js`). Pass
    `spawnModel(key, { variant: hash32(...) })` — any integer, taken modulo the pool length, and
    the equal lengths mean one index behaves consistently whichever flavour was drawn. Placing a
    road of mailboxes without a variant index means placing a road of identical galvanised boxes,
    which is the clone problem this kit was shaped to avoid.
  - **`mailboxChicken` recolours the whole bird** — its neck and tail are `MailBox`. Variant 1
    (cream) is the white chicken of the reference and is the one to reach for.
- Collision is the post only (`SIGN_POST_BOX`, 89 mm square, knockable) — clipping a sign should
  cost a mirror, not stop a truck.
- Density and spacing are a budget, not a per-sign decision. Signs are the most-repeated authored
  object in the game after props; a cap belongs in this ticket.
- **Mailboxes are the harder half of that budget, and they may need FEAT-59's deferred
  `InstancedMesh` path first.** Each one clones at 3–5 draw calls, and a populated road wants far
  more of them than it wants signs. ASSET-22 flagged this from the start: a handful placed by hand
  proves the asset; a paper route planned around a dense roadside does not. Measure before
  committing to a density.
- **`mailboxPlanter` is the one flavour whose footprint is wider than its box** (0.554 m square,
  the wash tub). Its collider is the tub, so it needs more shoulder than the others — do not place
  it where only a post fits.
- **`mailboxCluster` is one anchor serving several households**, not three POIs. It is the model
  behind ASSET-22's 2026-09-30 multi-customer drop-point note, so its placement rule is a shared
  driveway or a group of nearby houses, not "three times the mailbox density".

### Signs are not navigation UI and must never become it

The GPS overlay (FEAT-39) already owns chevrons and junction arrow boards, and **neither GPS may
ever render an ETA** (`items.md`; par is never a countdown, SM-INV-3). A physical sign is set
dressing plus honest road information. No distance-to-mission, no destination names tied to the
active job, no timing.

### What Tier 1 built (2026-11-25/26, lane s)
`src/road-signs.js` `placeRoadSigns()`, called once per story region at go-live (behind the loading screen), streamed through FEAT-278's clutter queue, knocked as a 13 kg ornament (DEC-473's path). Free roam places none. Its header carries the placement and clearance rules. Per km per direction over 6 seeds / 285 km: winding road 0.195 (census 0.19), steep grade 0.184 (census 0.36 per km of road = 0.18 a direction), STOP 0.388, T 0.345, crossroad 0.061, rock slide 1.757 (merged < 250 m). Exempt (no clear spot): stop 1/193, T 7/182 (mouths in bores), crossroad 1/36, series 6/117, grade 3/108.

## Tracker
- [x] Driving a run with real curvature or grade produces a sign that is correct about that run, verified in a headless gate against the centerline (`test/road-signs.mjs`, 37/37 on 6 seeds).
- [x] No sign is ever placed where its claim is false; the gate asserts it.
- [x] Re-streaming the same region reproduces identical signage (pure function of road + seed; the gate re-places and compares).
- [x] `signRockslide` stands at the cuts the slide finder accepts (DEC-501); `signIcy` stays unplaced.
- [x] Tier 1 per DEC-501: series, grade, T + STOP on every stem, crossroad + STOP on the minor legs, slide areas merged.
- [ ] The owner's look (card `feat72-signs-look`): readability at 25 m and back-lit signs.
- [ ] Landed on main.

## Decisions
- 2026-11-20, owner: DEC-501 (derived only, a gate fails on any false sign; Tier 1 then Tier 2's bends and plaques; ≥ 15 % for ≥ 150 m; T and STOP on every stem; signs at every slide area, merged when near; knocked flying, stands again when its patch re-streams). DEC-430: demolition signs are their own pool.

## Open questions
- The setback, the thresholds and the density questions are answered by DEC-501. Per-region sign density (QUAL-23) is not asked yet.
- Readability: signs are true-size (~23 px tall at 25 m, 720p, 60° fov) and a sign with the sun behind it reads as a black silhouette. On the card.

## Links
Deep dive `.planning/dives/FEAT-279-signs.html` · FEAT-279 · FEAT-278 · FEAT-280 · ASSET-31 · ASSET-22 · look sheet `wip/feat-72/sheet.jpg` + `fix.jpg` in the worktree (git-invisible).

## Files
`src/road-signs.js` · `src/main.js` (go-live placement, clutter, knock) · `src/road.js` (exports `throughPair`) · `data/prop-models.js` (signs knockable) · `test/road-signs.mjs` · `test/gates.mjs`

## Log
- 2026-11-17: owner (inbox 20261118013441-v9hd) asks for a proposal for a functional sign system and random mailboxes; see FEAT-278, FEAT-279, FEAT-280, FEAT-275.
- 2026-11-25 lane s: Tier 1 built on `land/feat-72-road-signs` (a6efb6b9..664397c3), gate registered; stopped by a reboot.
- 2026-11-26 lane s: merged main (arc trial, BUG-259 slice 3, BUG-262 tunnel junctions, BUG-239); road-signs 37/37, counts unchanged by the merge. Look sheet + readability fix demo made; affected gates and fingerprint: see the next entry.
- 2026-11-26 lane s: run-all --serial on the changed paths 133/133 green (cdp-smoke, pad-e2e held back); fingerprint-world vs main 53c238fd ALL IDENTICAL (props too: signs stand at go-live in main.js, outside world-gen). Draw calls +3..+24 a frame (median +9); no per-frame code. Owner card drafted (wip/feat-72/card.json). Unverified: no cdp-smoke on the branch.
