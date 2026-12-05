---
id: QUAL-39
type: quality
status: open
severity: minor
opened: 2026-12-02
source: owner, tracker inbox 2026-12-02 — "Standardized on American English spellings of things. Off the top of my head I know color and center are using the British spellings."
relates: src/, data/, index.html, .planning/research/UI-STYLE.md
---
lane: free lane

# QUAL-39: Standardize on American English spellings

## Next steps
Words stay: 'handbrake' and 'gearbox' are kept (DEC-618). The comment sweep (about 2,100 lines) is ordered (DEC-619), file by file, each right after its colliding branch lands, so it runs after the open branches land. Identifiers are not renamed.

## Summary
The owner wants American English throughout. He names colour and centre as British. The ticket system itself is also British in places (tyre, colour); player-visible text comes first.

## Description
Scope in order: (1) every string the player can read (menus, HUD, dialogue, item names, tutorial); (2) data files and comments; (3) code identifiers, only where a rename is mechanical and the gates pass. A grep list with counts comes first. The in-game word "tire" is already used; check "tyre", "grey", "kerb", "metre", "litre", "harbour" and the rest of the usual set.

## Tracker
- [x] Grep list of British spellings with counts, by layer
- [x] Player-visible text changed
- [x] Data and comments changed, except the skipped files (branch land/qual-39-comments: 303 files, 1893 lines). Later pass: `node tools/spelling-sweep.mjs --apply --no-skip` after the open branches land (it only touches files still holding a British spelling)
- [x] Leftover pass on land/qual-39-leftover-sweep: 6 JS files (169 lines) by the tool with --no-skip, index.html (37 comment lines) by hand. Built JS bundles identical before and after; built html differs only in comments. "judgement" left (the tool's list omits it; accepted US variant)
- [ ] Identifiers renamed where mechanical, gates green

## Log
- 2026-12-02: minted by the intake scribe from the owner's inbox note. Nothing changed.

## Step 1 — the list (lane agent, 2026-12-02; nothing changed)
Method: a script split every line of `index.html`, `src/**`, `data/**` into code, string literals and comments, then matched a British-spelling word list (colour, centre, grey, tyre, metre, litre, kerb, licence, -ise/-isation, labour, neighbour, behaviour, flavour, favour, honour, judgement, travelled, towards, tonne, armour, defence, artefact, aluminium and the rest of the usual set). `index.html` has no player-visible British spelling: all 351 hits there are CSS/HTML comments.

### Group 1 — player-visible strings (13 live lines; plus 14 debug-panel lines)
Player-visible (HUD, settings, offer text):

| file:line | current | proposed |
|---|---|---|
| data/freight.js:25 | `label: 'Tyres, eight'` | `'Tires, eight'` |
| data/offers.js:248 | `phrase: 'eight tyres'` | `'eight tires'` (the `id: 'tyres'` on the same line is group 2) |
| src/main.js:1691 | `name: 'orbit re-centre time'` (pad settings) | `'orbit re-center time'` |
| src/main.js:1693 | `name: 'orbit re-centre speed'` (pad settings) | `'orbit re-center speed'` |

Debug panel only (backtick menu, dev tool; same fix, lower priority; the owner may skip them):

| file:line | current | proposed |
|---|---|---|
| src/debug.js:191 | `'Orbit re-centre time (s, 6 = never)'` | `re-center` |
| src/debug.js:192 | `'Orbit re-centre speed (deg/s)'` | `re-center` |
| src/debug.js:713-716 | `'Fertile colour'`, `'Meadow colour'`, `'Dirt colour'`, `'Rock colour'` | `color` |
| src/debug.js:1018 | `'Metres of fill that bury …'` | `'Meters of fill …'` |
| src/debug.js:1019 | `… centred where the road grade …` | `centered` |
| src/debug.js:1027 | `'Colour of the dirt shoulder apron.'` | `'Color …'` |
| src/debug.js:1089 | `… thrown off the tyres …` | `tires` |
| src/debug.js:1092 | `'Grey friction smoke … a tyre that is BOTH …'` | `Gray`, `tire` |
| src/vehicle-model.js:976 | `.name('colour (halogen ≈3300 K)')` | `color` |
| src/props/prop-debug.js:90 | `addFolder('Colours')` | `'Colors'` |

Not player-visible but printed or looked up (listed so nobody trips): src/autopilot.js:511 console.log "centreline" (bench output, change to centerline); src/sample-audio.js:22 `'shop/change-tyre'` is a sample FILE PATH under the audio library (renaming means renaming the sound file and every reader; leave unless the owner wants it, group 2).

Counts of player-visible hits by word: tyre 2 (freight, offer phrase), centre 2 (pad settings). Debug panel adds colour 6, centre 2, metre 1, centred 1, grey 1, tyre 2 (one line each, some two words). Zero hits for kerb, litre, licence, -ise, towards, travelled, programme, cheque, petrol in strings. "dialogue" and "queue" are accepted American spellings; ignored.

Not caught by a word list, so unchecked: dynamic text built from data files not in `src/data/index.html` (none known), and `.glb` text. Dialogue lines in `data/dialogue.js` and item text in `data/items.js`, `data/parts.js` were scanned and clean.

### Vocabulary (owner's call, not spelling)
Player-visible British-leaning words found:
- `handbrake` (data/dialogue.js:258 Mom line; src/main.js:6481-6482 "release the handbrake … to pay"; src/gamepad.js:140 action label `handbrake / park (tap)`). US: parking brake / emergency brake.
- `gearbox` (src/main.js:1676 settings label `gearbox`; debug "Manual gearbox"). US: transmission.
- `pavement` (data/parts.js:165, 199, 252 part descriptions; debug.js:1092). US: pavement is the road surface in US usage too, so likely keep.
- `lay-by` (comments only, src/poi.js). Not shown.
- None found: bonnet, boot, windscreen, petrol, lorry (one comment mentions each at most).

### Group 2 — identifiers, CSS classes, param names, file paths (counts of lines; rename is risky)
Counts per word over `src/` + `data/` (all hits, includes comments, so an upper bound): centre ~671, colour ~385 (of which the real identifiers are few: most hits are in comments), grey 126, tyre 70, metre 293, kerb 36, labour 41, licence 4. Real identifiers, not counting comments:
- centre: `spawnCentre` (main.js:9458, story.js:193/377, a dep callback name), `validateRegion(centre, …)`, `validateArea(road, centre, …)` (world-validate.js, 10 lines), `_centre()` (map2d.js:1001/1050), local `centre` in vehicle.js:134-148, 294-309 (steer window) and offer-board.js:451-458, `win.centre` returned by an exported steer-window helper.
- grey: `terrainDirtPebbleGrey` (data/ranger.js:1003, debug.js:744, terrain.js:231/1946; a PARAM name and a shader uniform `uDirtPebbleGrey`), `acesGrey`/`openGrey` (sky.js, exposure.js), `greyed()` (hud-menu.js). 
- colour: local names `colours`/`colour` (model-service.js, prop-geometry.js, run-hud.js).
- labour: `fitLabour` (service.js:534, main.js:6738, service-screen.js:531), `_momOwes.labour` and string key `'labour'` passed to `_mom/_usedMom` (service.js, main.js:4937/5448).
- tyre: offer id `'tyres'` (data/offers.js:248); audio sample path `'shop/change-tyre'` (sample-audio.js:22 plus the file on disk).
- other: `fuelLowLightGal`/`setFuelLevel` are fine (US spelling), `fuelled` local in fuel.js:59 (fuelled is British: fueled), `_adoptDirtyRegions` is fine.
- CSS classes in index.html: none found with British spelling.

Persisted? Checked `localStorage` writers (run-log pref, best-score key) and the save/run-log code paths: no British-spelled key is written to localStorage or the save JSON. NOT confirmed either way (a grep of `src/run-log.js` found none, but offer ids are logged by the offer-board events): the offer id `'tyres'` is probably written into run logs and the in-run offer state, so renaming it breaks old logs and any save holding an open offer for it; the pad settings keys `orbitHold`/`orbitReturnSpeed` are fine (only their LABELS are British). Param names such as `terrainDirtPebbleGrey` reach no storage today (debug-panel only), but the headless gates and `test/` read them; rename costs one sweep over `src test tools`. Recommendation: leave group 2 as is except `terrainDirtPebbleGrey`/`fitLabour`/`centre` locals if the owner wants it done, and never rename `'tyres'` (change the `phrase` only).

### Group 3 — comments (count only)
About 2,100 comment lines hit. Top words by occurrences: centre 620, colour 324, metre(s) 292, neighbour 118, grey 103, tyre 58, kerb 34, behaviour 23, modell(ed/ing) 20, labour 19, flavour 19, cancell(ed) 13, labell(ed) 11, honour 11, favour 7, travell(ed) 7, judgement 5, fuell(ed) 5, tonne 5, licence 4, quantisation 4, galvanised 3, aluminium 3, artefact 3, armour 2, defence 2, towards 2, plus a dozen single -ise words. 351 of the hits are in `index.html` CSS comments. Mechanical (a word-bounded sed), so one pass.

### Collisions with unlanded branches
(`git diff --name-only main...<branch>`, src/data/index.html only)

| file with a Group 1/2 edit | also edited by |
|---|---|
| src/main.js (settings labels, `fitLabour`, `spawnCentre`, `_momOwes`, many comments) | land/feat-189-power-mods-2, land/feat-351-side-menu, land/bug-261-carve-handover, land/bug-297-toasts-over-windows |
| index.html (351 comment lines) | land/feat-351-side-menu, land/bug-297-toasts-over-windows |
| src/road.js, src/terrain.js, data/ranger.js (comments + `terrainDirtPebbleGrey`) | land/bug-261-carve-handover (road.js also land/bug-243-bay-entry) |
| data/offers.js (`phrase`, `tyres` id) | land/feat-189-power-mods-2 |
| src/service-screen.js (`fitLabour` caller, comments) | land/feat-189-power-mods-2 |
| src/poi.js (comments) | land/bug-243-bay-entry |
| src/hud-menu.js (`greyed`), src/inventory-screen.js | land/feat-351-side-menu |
| data/parts.js, engines.js, src/drivetrain.js, dyno.js, engine-audio.js, exhaust-ir.js, parts.js, units.js | land/feat-189-power-mods-2 |
| every other file (debug.js, data/freight.js, sky.js, vehicle.js, world-validate.js, offer-board.js, service.js, map2d.js …) | none |
land/bug-293-tow-card-overlap exists but has no src/data/index.html diff yet.

### Proposed order (fewest collisions)
1. Now, no collision: data/freight.js, src/debug.js, src/vehicle-model.js, src/props/prop-debug.js, src/autopilot.js (the four player-visible-or-debug string fixes outside main.js/offers.js), then the comment-only sweeps over every file in the "none" row (and the other clean files). Each is its own small commit.
2. After the landed order settles: data/offers.js `phrase` (one word) once land/feat-189-power-mods-2 lands; src/main.js lines 1691/1693 (two labels) after feat-189, feat-351, bug-297 and bug-261 have landed, since main.js is hit by all four.
3. Last: the big comment sweeps of src/main.js, index.html, road.js, terrain.js, poi.js, service-screen.js, hud-menu.js, inventory-screen.js and the feat-189 files, one file per commit, each right after its colliding branch lands (a word-bounded sed merges badly with a branch that touches nearby lines).
4. Group 2 only on the owner's say: nothing persisted needs renaming; `fitLabour`, `centre` locals and `terrainDirtPebbleGrey` are optional.

## Log (append)
- 2026-12-02: step 1 done by a lane agent: the list is above. No game text and no code changed.
- 2026-12-02: on main: player-visible and debug text landed on main (11ba10b3).
- 2026-12-03 — owner: keep handbrake and gearbox (DEC-618); also sweep the comments (DEC-619), after the open branches land.
- 2026-12-03: comment sweep done on land/qual-39-comments with tools/spelling-sweep.mjs (comment tokens only; comment-stripped text and esbuild-minified output byte-identical for all changed files; world + physics fingerprints ALL IDENTICAL). Skipped for open branches: index.html, src/damage-screen.js, data/prop-models.js, test/lawn-knock.mjs, test/gates.mjs, test/pad-e2e.mjs, test/cdp-smoke.mjs. Words that read as code (quoted, after a dot, before `(` `:` `=`) or that are a camelCase/hyphen/path identifier stay as written.
