---
id: FEAT-365
type: feature
status: closed
severity: major
opened: 2026-12-04
source: owner, 2026-12-04 — DEC-635 "switch things to a paper UI style"; DEC-637 "Everything should be paper", the menu scene a pinned seed; DEC-638 a menu bake allowed
relates: DEC-635, DEC-637, DEC-638, DEC-057, DEC-058, DEC-483, DEC-634, DEC-546, DEC-547, DEC-548, DEC-063, DEC-415, FEAT-342, FEAT-41, BUG-306, src/stage.js, src/main.js, index.html
---
lane: unplaced

# FEAT-365: The main menu becomes the story game's paper front door

## Next steps
Closed 2026-12-07: landed on main (664e94b7; wash B + window-following lens 7bb11edc); main-check green at c3d0308b. Menu place = the owner's capture (DEC-646), wash B (DEC-647). Follow-up: a menu-world cache to cut the ~5 s cold load (DEC-638 allows it), not yet minted.

## Summary
DEC-635: the dark "AUTOS" title card goes, every menu screen is paper, "AUTOS" leaves everything a player sees, the layout stays.
DEC-637: everything is paper (free roam's HUD too, one family), and the menu scene is the REAL world at a pinned seed and place,
with a fixed camera. DEC-638: a baked menu scene is allowed (menu only), not built yet: LIVE and BAKED are compared below.

## Description
### The rulings (verbatim)
DEC-635: "Agreed on the front door. I think the easiest thing to do is just transfer all of the autos' content to the Roamer style. The layout of the menu scene is perfect already. We just need to drop the truck onto a bespoke hand selected outdoor scene. We can absolutely keep the one corner lift and the rocks dropping into the bed if it's the theming perfectly. We just need to get rid of the dark backgrounds, probably get rid of the dark vignette, switch things to a paper UI style, etc. Those is not a product we're planning on selling, therefore we can drop its branding entirely from the project and just switch over to the newer, better paper UI."

DEC-637: "Free Rome's driving HUD should drop the dark look and adopt paper. Everything should be paper. Just get rid of the autos style we were maintaining."

DEC-637: "When building the menu scene, it might be simpler to pre-bake a seed and just drop the truck in that seed in the specified place with a fixed camera. The benefit here is we get roads, ponds, streams, trees, and props for free, and the load time is minimized because the seed is cached. The other nice thing about this is, once a player loads the game and changes the quality level, that quality can be applied on all future menu screens for free and we don't have to maintain a different menu scene for each quality level"

DEC-638: "You don't play the menu world so it's fine... just do the menu for now." / "we could also bake just the title screen meshes and textures or something since it doesn't really need to be scrutinized or driven but that seems like a lot of building, too"

### How it worked before (read from main.js, 2026-12-04)
- **Boot to menu:** the boot splash until the stage's first painted frame, then the menu over the stage (the private second world,
  `src/stage.js`). Behind it the app builds a REAL world on a random seed (DEC-058) and seats the truck at that seed's spawn. The menu
  buttons work at once; a pick made before the world is ready waits on the load caption (`_worldReady`).
- **New game, Random (blank seed):** `_resolveSeed('')` rolls a NEW random seed, so it is never the world already built behind the
  menu: free roam pays a full rebuild (`applyWorldSeed`), story a full region build, behind the stage + load caption. (The comment
  over `_startFreeRoam` says picking the boot seed "costs nothing but a re-seat"; only a `?seed=` link does that, DEC-483.) The world
  built behind the menu at boot was therefore never played, except through a `?seed=` link.
- **New game, typed seed:** the same rebuild, the same wait.
- **Back to the menu from pause:** the menu over the stage; the player's world stays loaded behind it, no rebuild.

### Built
- **Everything paper (DEC-637).** `body.roamer` is on from page load (`<body class="stage-on roamer">`); main.js no longer toggles it
  (only the job block's LAYOUT, `_mountRoamerHud`, stays a story run's). The dark token values are deleted: one `:root` block, the
  role tokens point at the Roamer palette. Developer chrome: `#hud` keeps its green as `--dev`; lil-gui, stats, plots, `#dmg-hud`
  untouched. hud-menu.js's "Close menu row only under roamer" check went (always true); the job-stack anchor checks the mount.
- **LIVE menu world (DEC-637).** Without `?seed=` and `?nomenu`, the boot world is the menu place's seed (`MENU_PLACE`, `?menuplace=`),
  the truck seated at (x, z, heading) by an align:true override tagged `menu` (`_menuSeat`, also used by `_rebuildFullNow`). When the
  world is ready (`_worldInit`) the loop draws the WORLD under the menu with the fixed camera `_aimMenuCamera` (the stage's shot,
  `MENU_CAM` in data/menu-places.js, rigid to the truck body; the place's sky hour while it shows, the old hour back after). Back to
  the menu rebuilds the menu world (the stage shows meanwhile). Rebuilds are now serialized (`_rebuildChain`): a game started during
  the menu rebuild waits for it instead of interleaving.
- **The stage** keeps the loads and the boot until the menu world is ready: back to a plain plane, now paper (background and fog
  `--r-paper`, floor `--r-rule`, exposure 1.0). The bare-terrain patch, the sun and sky code and the sky.js helpers from slice 1 are
  deleted.
- **The truck show in the menu world** (main.js `_menuShow`, on stage.js's exported `buildLiftRock` / `dropBedRock` / `SHOW`): on
  the menu world's first frame the lift rock is set in the real ground under the front-left wheel, the truck is raised the stage's
  0.46 m (parked, engine off) and stepped ALONE (the world sim stays held), with the static rock added to its wheel contacts; the
  20 bed rocks drop on the stage's clock. The seat settles by that drop, the same steps every time. The camera is fixed once from
  the seat. The menu closing removes the rock, its body and the bed rocks; every game start reseats the truck.
- **Places clear of props**: the scan rejects a seat with a tree or collidable prop within 6 m of the truck or within 1.5 m of the
  camera's line to it. Row 0 had a tree 3.6 m from the truck (through the cab in the picture); it moved to (636, −468) heading 66.
- **Three real places, one seed** (`roamer`), from a pure-node scan over the real roads, ponds, POIs and tree scatter, with the
  menu camera's view tested (ground within 100 m below −0.5 deg in a ±28 deg cone, the 150-600 m skyline between −8 and +5 deg):
  row 0 (636, −468) heading 66, 18:00, 6-14 m off a road, the land falling ~5 deg away (long view);
  row 1 (−540, 480) heading 195, 09:30, a 50 m pond ~130 m off in the cone, the ground dropping ~8 deg toward it;
  row 2 (804, 372) heading 228, 13:00, 6-14 m off a road through a wood, 30 trees within 40 m, the ground falling ~5 deg away.
  ("Among trees near a POI" is impossible: free roam builds no POIs, `poiSystem.build` runs only in story's `onRegionLive`,
  main.js:9701. A first row 2 by a gas pump came from a scan world that had POIs; the menu world does not.)
- **The name.** "The Roamer" (working title, DEC-634) is typed ONCE, in `index.html`'s `<title>`; main.js `GAME_TITLE` reads it.

### LIVE vs BAKED (the owner's choice, DEC-638)
Measured pure-node, single thread (`test/lib/world-rig.mjs` buildWorld, seed `roamer` at row 0; no meshes, no GPU): roads + water +
POIs 4.1 s at the 320 m play radius, 6.7 s at the 672 m spawn radius; the 3x3 colliders + props round the truck 0.8 s. The browser
fans routing over its worker pool; the recorded browser cold loads are ~2.5 s of cold routing for a free-roam seat (main.js) and
5.9 s for a cold load (QUAL-14). Not measured in a browser here (DEC-630).

| | LIVE (built) | BAKED |
|---|---|---|
| What | the pinned seed built cold as the real world behind the menu | a one-off export of the place (terrain in view, roads, water, trees, props) to a static mesh file the stage loads; the random world keeps building behind the menu as today |
| Boot to menu | one world build, the same cost as today's random one; the stage shows until it is ready | the stage loads the file (~1.5-3 MB gzip) |
| Random / typed seed | unchanged: a full build, as today (Random never reused the boot world) | unchanged |
| Back to the menu | +1 menu-world build (seconds, faster the second time in a session: the route cache `_sessionRouteCache`); a start during it waits for it | free: the stage shows the file |
| Quality settings | all of them, for free (it IS the world) | resolution and shadows only; no prop ring, LOD, draw distance, cover density or terrain bake |
| Goes stale when | never | any change to terrain height, roads, water, POI siting, prop scatter, palettes or materials: re-export by hand |
| Code | ~70 lines in main.js + the data row | an export tool ~300-450 lines (world-rig build, chunk meshes, road tiles, water, prop instances, GLTFExporter in node) + a stage loader ~60-100 lines |
| Size | none | ~40 terrain chunks in view x 4225 vertices ≈ 3-6 MB raw, ~1.5-3 MB gzip |
| DEC-057 | untouched (cold build) | allowed for the menu only (DEC-638) |

**(3) SMALL LIVE** (owner: "We could use a free-roam world and lower the network planner radius as low as is stable to reduce load
time. It just needs to build the scene deterministically"). Measured pure-node at row 0, road planner radius vs build: 672 m 7.9-8.9 s,
320 m 4.2 s, 240 m 4.1 s, 160 m 4.4 s, 100 m 4.3 s (+0.9 s colliders/props each). It bottoms out at 320 m: the network is planned on a
256 m macro-grid band of `ceil(R / 256) + 1` cells each side (road.js:2083-2085, constants road.js:901, :1095), so every R up to 256 m
plans the same 5-cell band. The roads in view do NOT change with the radius: 0 of 787 view samples differ between 100 and 672 m (rows
0 and 2); the carved ground differs at 4 of 787 (row 0). LIVE already seats at the play radius (320 m, `netClient.buildNow('play', ...,
_proto.radius)`), so SMALL LIVE saves ~0 s over LIVE; going under the floor means shrinking the band itself (ROAD_BAND_MARGIN 1 → 0
plans 3 cells), which changes the network at the band's edge and is a road.js change, not a knob.

**Can a menu world live in the private stage WHILE the random world builds behind it?** The generators are classes and CAN be built
twice: `test/lib/world-rig.mjs:39-106` builds a whole second world (RoadSystem, WaterSystem, PoiSystem, terrain, PropSystem,
RoadMeshSystem, colliders) from the same modules. But main.js wires exactly ONE world as module bindings that everything closes
over: `roadSystem` (main.js:224, built :3453), `scene` (:2030), `terrainSystem` (:2984), `physicsEngine` (:2991), `poiSystem` (:3470),
`netClient` (:8911-8913), `propSystem` (:8981); the sky is shared module state (sky.js `SKY_CYCLE`). Two coexisting worlds = the stage
owning a world-rig-like build with meshes (~250-400 lines in stage.js: its own RoadSystem + route worker pool, terrain chunk meshes,
road tiles, water, props) and both builds splitting the same cores while they run, so the random world builds SLOWER than now.
**But Random does not need it:** Random never used the world behind the menu (above: a blank seed rolls a new seed and rebuilds), so
LIVE leaves Random exactly as fast as today. LIVE's only new wait is back-to-the-menu (one menu-world build, ~4-5 s pure-node at 320 m).

Nothing caches worlds today except the in-session route cache (`_sessionRouteCache`, memory only, QUAL-14). The IndexedDB route
store QUAL-14 measured (second visit 0.9 s) is no longer in `src/`.

### "AUTOS" strings
Removed (player-facing): the page `<title>`, the boot splash title, the main menu title; the favicon took the paper palette.
Left alone (not player-facing, or a rename loses data): `package.json` name `autos`; storage keys `autos-run/1`, `autos-trucks/1`,
`autos-truck/1`, `autos-settings/1`, `autos-runlog/1` + IndexedDB `autos-runlog`, `autos-scenario-times/1:`, `autos-best/<seed>`;
download names `autos-run-<seed>-<start>.jsonl`, `autos-capture-*.json` / `autos-log-*.json`; the capture field `autosCapture`; code
comments and file headers; repo docs; the Ranger model credit "built for AUTOS"; the temp folder prefix in `test/lib/cdp.mjs`.

## Tracker
- [x] Menu screens paper; layout unchanged; BUG-306 scroll area and hint row kept
- [x] Everything paper: `body.roamer` always on, one token set, the dark values deleted, dev chrome on `--dev` (DEC-637)
- [x] Menu place pinned as data, three REAL candidates on one seed, `?menuplace=<row>`; the shot `MENU_CAM` shared
- [x] LIVE menu world: pinned seed behind the menu, truck seated at the place, camera fixed (DEC-637)
- [x] "AUTOS" off the player's screen; "The Roamer" in one place (`<title>`)
- [x] UI-STYLE.md (one family) and LAYOUT.md updated
- [x] Picture + whole-page colour scan script: `test/feat365-shots.mjs`
- [x] Pictures taken (browser job), the scan passes (2026-12-04)
- [ ] Owner picks the place and LIVE vs BAKED
- [x] The corner lift + rocks in the bed in the menu world (built; browser job pending)
- [ ] Pictures of the show, free roam in daylight, the B menu, the lab; back to menu + new game (browser job)
- [ ] Owner names the game (card `brand-story-game-name`)
- [x] Camera: pivot slides to the bed on a big drag, mouse parallax ±5° (DEC-641; the stage's constants, shared)
- [x] Wash A = the light paper fade of 59a10296; wash B = the cut page, `?menuwash=a|b` (DEC-641)
- [ ] Wash pictures (`test/feat365-wash-shots.mjs`, browser job) and the owner's pick of A or B

## Decisions
- 2026-12-04, owner (DEC-635): the front door goes paper. Amends DEC-547, DEC-063, DEC-415.
- 2026-12-04, owner (DEC-637): everything paper; the menu scene is a pinned seed. Amends DEC-548 point 1, DEC-063, DEC-058 (menu only).
- 2026-12-04, owner (DEC-638): DEC-057 lifted for the menu scene only; a bake allowed, not built yet.
- 2026-12-06, owner (DEC-639, DEC-640), chat: "it takes a hot second to load these. that will be improved right? My favorite is 3930.
  Currently the camera can't be moved but you should be able to drag it with the mouse like you could previously. Let's try a dark
  gradient. The light one is kind of blinding." Row 0 is the pick; the camera drags; the main menu's wash is ink, type is paper-light
  (tokens re-pointed on `#main-menu, #load-caption` only; cards and pages stay paper). Load-time work waits for the timing numbers.
- 2026-12-06, owner (DEC-641), chat: "Not a fan of the dark gradient either, but I prefer the white one to the dark one. Leave that as
  option A and then build out something nice as another option for me to pick from. Feel free to spend a couple cycles and estimate
  it some design rules." / "I liked how the camera slid towards the truck bed on a big drag. Let's bring that back too." / "Let's
  also bring back the mouse parallax/rotate effect on regular mouse movement." The ink wash is gone (A is the light fade again).
- Wash B, "the cut page" (lane c's rules, pass 2 after the orchestrator's review of pass 1; the owner's to accept; also above
  B's CSS in index.html):
  1. One job: ink menu type legible over a live 3D scene. It is a page of the brochure laid over the photo.
  2. Hard edge, no fade, fully opaque (pass 1's 94 % let the tree ghost through as a grey smudge). Flat colour, no texture.
  3. Covers only the menu's column, sized by the widest type (THE ROAMER) + rule 5's clearance: sky and ground on the left, never
     the truck or the lift rock. px, so the UI size zoom widens it with the type.
  4. Contrast, measured: page = 70 % `--r-paper` + 30 % `--r-rule`; ink 11.2:1 (AAA), `--r-dim` hint 4.6:1 (AA), `--r-olive`
     48 px title 4.5:1 (AA-large). Opaque, so over any scene.
  5. The edge is a knife cut: four straight facets of irregular length, 45-68 px sideways each; innermost point 535 px, >= 40 px
     clear of the title's last letter (~488 px) and the settings rows (~422 px) at every size.
  6. Less glare: the page is toned (luminance 0.74 vs paper's 0.84, -12 %) and unlit; the low sun lights the truck. Narrower is
     blocked by rule 5 unless the title shrinks.
  7. A sheet on the scene: a flat 5 px `--r-dim` thickness band under the cut (`::before`, same polygon shifted right). No blur,
     no shadow filter.
  8. Tokens only: `--r-paper`, `--r-rule`, `--r-dim`, nothing new.

## Open questions
- Which place, and LIVE or BAKED (table above).
- Everything paper: unsure whether these count as "everything": the gauge cluster (left a real object, §2), the pump face (real
  object), the map canvas (reads tokens off the page, so it flipped), the camp vibe bar colours (`.vseg-*`, a domain palette).

## Links
DEC-635, DEC-637, DEC-638, DEC-634, DEC-057, DEC-058. BUG-306 (the branch this builds on). Pictures: `wip/feat-365/` (main checkout).

## Files
`index.html` · `src/main.js` · `src/stage.js` · `src/hud-menu.js` · `data/menu-places.js` · `assets/favicon.svg` · `test/feat365-shots.mjs` · `test/feat365-wash-shots.mjs` · `.planning/research/UI-STYLE.md` · `.planning/research/LAYOUT.md`

## Log
- 2026-12-04: slice 1 on `land/feat-365-paper-menu` (off `land/bug-306-menu-hint-overlap`): paper menu screens, a bare-terrain stage.
  Pictures passed the colour scan; the owner's coordinator found the scenes empty and badly lit.
- 2026-12-04: slice 2 (DEC-637/638): everything paper; the LIVE menu world; the stage back to a paper plane; three real places.
  `vite build` OK. Gates (affected, --serial): `RUN-ALL: all 12 gates green ✓` (cdp-smoke and pad-e2e held back, DEC-630).
  Unverified: every picture (the menu world, the free roam HUD in paper), the stage-to-world cut at boot, the back-to-menu rebuild
  and a start racing it, the place's hour on the sky and its restore.
- 2026-12-04: the browser job FAILED: the menu world never showed (all three places), and free roam showed story's run HUD (deeds,
  wallet, clock) and the camp / tow rows. Root cause 1: the menu boot seat is the first boot seat WITH an override, so
  `_reseatTruckAtSpawnInner` (main.js:1226) read `storySystem` before its declaration (main.js:9547): a `const` is unreachable, and
  throws, until the module body gets there. The top-level await rejected and main.js stopped. Fixed: that read is guarded by
  `_worldInit` (no story can be live before the world). Root cause 2: two `body.roamer` rules meant "a story run is live" (the run
  HUD's `display: grid !important`, the camp / tow rows' `display: flex !important`); they key on a new `body.story-run`, set and
  cleared where `roamer` used to be. The picture script now waits 90 s, prints the evidence on a timeout (dev handle
  `window.__menuWorld()`, body classes, the last 40 console lines), deletes its old pictures first, and asserts that free roam
  shows no run HUD, camp / tow row or energy meter.
  NEXT: the truck show (corner lift, rocks) in the menu world; the old dark look's leftovers in index.html: ~80 hard-coded literals
  in base rules (white tints, black shadows, `#1b2026`...), most overridden by a `body.roamer` rule, any that still shows is a HIT in
  the picture scan; then fold each `body.roamer X` rule into its `X` rule (a mechanical pass, no visible change); the boot cut from
  the stage to the menu world (a hard cut, no fade).
- 2026-12-04: the job passed. Built: the truck show in the menu world (about 60 lines in main.js, stage.js's rock and bed drop
  exported); places clear of props (row 0 moved off a tree); the picture script takes free roam on the open road by place 0 at
  midday (asserts the bore shade is 1, open air), the B menu held, the lab, and from a menu boot: free roam, pause, back to the main
  menu (the menu world within 90 s), a new free roam straight after (must reach driving with no show state and no pinned debris).
  CSS: deleted the 137 base declarations a same-selector `body.roamer` rule always overrides (index.html 156.2 → 151.2 kB). NOT
  done: folding `body.roamer S` into `S` (it lowers specificity by one class and one element, so another rule can start winning;
  needs a computed-style diff of every element before and after, in a browser). map2d.js still tests `body.roamer` (always true).
  Gates (affected, --serial): 12, 12 and 3 green. Unverified until the browser job: all of it.
- 2026-12-06 (lane c): merged main. Menu camera drag in main.js `_menuShow` (mouse, pad right stick, dblclick reset, reset on leaving the
  menu; not on buttons; no pivot slide to the bed, the stage's one extra). index.html wash paper to ink, text tokens flipped on the
  menu scene only. data/menu-places.js comment marks row 0 picked. Added test/feat365-menu-load.mjs (browser job, not run).
- 2026-12-06 (lane c, DEC-641): 71470e52 camera: the stage's pivot slide to BED_PIVOT and ±5° EMA parallax in `_menuShow`, the
  constants exported from stage.js (`MENU_ORBIT`), none rescaled (MENU_CAM's shot is the stage's ~6.8 m). e2cef803 A: 9624abd6's
  index.html hunks reverted (identical to 59a10296). 964d4f8a B + `?menuwash=` (`data-wash` on #main-menu; the load caption stays A).
  d0d2a5c2 test/feat365-wash-shots.mjs. Unverified: every picture, the feel of the slide and the parallax.
- 2026-12-06 (lane c, B pass 2): opaque page (70 % paper + 30 % rule), 4 facets 45-68 px, inner point 535 px (>= 40 px clear of
  type), 5 px `--r-dim` thickness via `::before`. Contrast computed (WCAG formula, sRGB mix): ink 11.2, dim 4.6, olive 4.5.
  Unverified: the pictures (BROWSER JOB), the title's right edge (~488 px, read off the pass-1 pictures by eye).
- 2026-12-07: wash B the only wash (DEC-647, A and ?menuwash retired); the lens shift follows the window (data/menu-places.js menuLensShiftMm) so the cut page clears the truck at 1280x720 (pictures wip/feat-365/wash-b-*). Menu place row 0 = the owner's capture by the hillside short circuit (DEC-646). Landed; main-check green at c3d0308b. Closed.
