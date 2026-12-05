---
id: FEAT-365
type: feature
status: open
severity: major
opened: 2026-12-04
source: owner, 2026-12-04 — DEC-635 "switch things to a paper UI style"
relates: DEC-635, DEC-634, DEC-546, DEC-547, DEC-548, DEC-063, DEC-415, FEAT-342, FEAT-41, BUG-306, src/stage.js, index.html
---
lane: unplaced

# FEAT-365: The main menu becomes the story game's paper front door

## Next steps
Orchestrator runs `node test/feat365-shots.mjs` from the worktree (branch `land/feat-365-paper-menu`); the owner looks at the three
candidate places in `wip/feat-365/` and picks one (or names his own seed + spot), and names the game (card `brand-story-game-name`).

## Summary
DEC-635: the dark green "AUTOS" title card goes. Every menu screen takes the Roamer paper style, the truck sits in a daylit outdoor
place the owner picks by hand, and "AUTOS" leaves everything a player sees. The layout of the menu stays exactly as it is.

## Description
### The ruling (DEC-635, verbatim)
"Free build = alpha"

"Agreed on the front door. I think the easiest thing to do is just transfer all of the autos' content to the Roamer style. The layout of the menu scene is perfect already. We just need to drop the truck onto a bespoke hand selected outdoor scene. We can absolutely keep the one corner lift and the rocks dropping into the bed if it's the theming perfectly. We just need to get rid of the dark backgrounds, probably get rid of the dark vignette, switch things to a paper UI style, etc. Those is not a product we're planning on selling, therefore we can drop its branding entirely from the project and just switch over to the newer, better paper UI."

### What was there
`src/stage.js` (FEAT-41 MenuStage) is a second, private world: its own scene, camera, physics and truck, so it keeps animating while
the real world is reseeded behind a load. It drew a black void: a black plane, a dark fog, a cool key light, one part-buried rock under
the front-left wheel, twenty rocks dropped into the bed. The menu's HTML sat over it with a dark left scrim.

### Slice 1 (this branch)
- **Paper menu screens.** The boot splash, main menu (with its new-game and settings pages), story seed prompt, load caption and pause
  card join the `body.roamer` token block's selector, so they are paper in free roam too. The dark left scrim and the load caption's
  dark fade became the same gradients in paper (`color-mix` of `--r-paper`); the splash ground is paper; the pause card and the seed
  prompt are paper cards (2 px ink border, the olive band title). Retired CSS deleted: the white-tint hovers of the pause and seed
  prompt, the green glow on the selector arrows, a raw `#2f6da4`.
- **Daylit place.** The stage builds a 600 m patch of the pinned seed's terrain from the world's own `height()` (terrain-height.js),
  coloured by the world's biome rule (dirt, grass by `vegBlendOf`, granite steep or above the treeline), pressed flat inside 5.5 m
  (blending back by 16 m) so the wheels' flat analytic plane is honest. A flat sky dome in the fog colour; the key light is
  `sunAt(hour)` from sky.js, golden when low. The one-corner lift and the rocks into the bed are unchanged. Only bare land is built:
  no roads, water, trees or POIs (the stage must not touch the world being rebuilt).
- **Pinned place as data.** `data/menu-places.js` `MENU_PLACES`: seed, x, z, heading (compass deg the nose points), hour. Row 0 is
  shown; `?menuplace=<row>` shows another. Three candidates from a pure-node terrain scan (flat spot, then the land along the camera's
  bearing, heading + 152 deg): row 0 `pull-out` (2200, −1040) heading 30, 19:00, a high granite bench with the land dropping ~180 m
  across the backdrop; row 1 `owens valley` (600, 1240) heading 150, 12:30, a basin floor with every side ≥ 44 m higher at 200 m;
  row 2 `bishop` (200, −440) heading 60, 08:00, valley floor under a ~250 m rise.
- **The name.** "The Roamer" is a working title the owner does not love (DEC-634). It is typed ONCE, in `index.html`'s `<title>`;
  main.js `GAME_TITLE` reads it into the menu title. The boot splash says "loading" (it paints before any JS).

### "AUTOS" strings
Removed (player-facing): the page `<title>`, the boot splash title, the main menu title. The tab icon (`assets/favicon.svg`, no
text but the System green on black) took the paper palette too.
Left alone (not player-facing, or a rename loses data): `package.json` name `autos`; storage keys `autos-run/1`, `autos-trucks/1`,
`autos-truck/1`, `autos-settings/1`, `autos-runlog/1` + IndexedDB `autos-runlog`, `autos-scenario-times/1:`, `autos-best/<seed>`;
download names `autos-run-<seed>-<start>.jsonl` (tools/run-log-summary.mjs, the smoke and the save tool read it),
`autos-capture-*.json` / `autos-log-*.json`; the capture format field `autosCapture`; code comments and file headers; repo docs;
the Ranger model credit "built for AUTOS" in `data/vehicle-models.js`; the temp folder prefix in `test/lib/cdp.mjs`.

## Tracker
- [x] Menu screens paper (boot splash, main menu, new game, settings, seed prompt, load caption, pause); layout unchanged; BUG-306 scroll area and hint row kept
- [x] Dark scrim, dark load fade, black void and dark fog gone; daylit terrain, sun from the place's hour
- [x] Menu place pinned as data (`data/menu-places.js`), three candidates, `?menuplace=<row>`
- [x] "AUTOS" off the player's screen; "The Roamer" in one place (`<title>`)
- [x] UI-STYLE.md (System row, section 8) and LAYOUT.md updated
- [x] Picture + computed-colour script written: `test/feat365-shots.mjs`
- [ ] Pictures taken (browser job) and the colour scan passes
- [ ] Owner picks the place (or gives his own seed + spot); his row goes first
- [ ] Owner names the game (card `brand-story-game-name`)

## Decisions
- 2026-12-04, owner (DEC-635): the quoted ruling above. Amends DEC-547, DEC-063, DEC-415.

## Open questions
- Which place (one of the three, or his own). If he wants a road, water, trees or a POI in the shot, the stage has to build them too
  (bare land only today).
- DEC-548 point 1 ("Pause, settings ... inside a Roamer run wear the AUTOS style") is not listed as amended by DEC-635, but DEC-635
  governs pause and settings and says "transfer all of the autos' content to the Roamer style". Built to DEC-635; DEC-548 wants an
  owner flip to superseded (or a new record).
- The paper wash behind the menu type (was the dark vignette): keep it, or plain ink type straight on the land?

## Links
DEC-635, DEC-634. BUG-306 (the branch this builds on). Pictures: `wip/feat-365/` (main checkout).

## Files
`src/stage.js` · `data/menu-places.js` · `index.html` · `src/main.js` · `assets/favicon.svg` · `test/feat365-shots.mjs` · `.planning/research/UI-STYLE.md` · `.planning/research/LAYOUT.md`

## Log
- 2026-12-04: slice 1 on `land/feat-365-paper-menu` (off `land/bug-306-menu-hint-overlap`). Stage ground build checked pure-node
  (30 ms, pad exactly flat, camera bearing = heading + 152 deg). `vite build` OK. Gates: `RUN-ALL: all 12 gates green ✓` (affected,
  --serial; cdp-smoke and pad-e2e held back, DEC-630). Unverified: every picture; exposure 1.0, sky and light colours are first
  guesses marked [DEFAULT].
