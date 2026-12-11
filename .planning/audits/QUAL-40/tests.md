# QUAL-40 audit — slice `tests`

Scope: `test/` (370 entries), `test/lib/` (20), `tools/`, `vite.config.js`, `package.json`, `index.html`.
Read-only audit, 2026-12-10, main at dd6f0865. No gate, Vite or Chrome was run. Gate seconds below are the last
recorded run times in `test/.gate-times.json` (a per-machine file, git-ignored), not new measurements.

**Shape.** `test/` holds 219 registered gate files and 150 other files. 14 of those others are gate members loaded by
the two battery gates (`road-battery-gates.mjs`, `story-region-gates.mjs`); about 122 are stand-alone scripts that no
gate imports. The gates themselves are lean: each pins its own bug-specific seeds, so two gates rarely measure the same
thing, and I found **no gate I can recommend deleting** on the evidence available. The bloat is elsewhere. The three
biggest wins: **(1)** 35 one-off scripts (3,449 lines) whose tickets are closed and that nothing references any more
(TEST-01); **(2)** 25 files re-type the same four-line "build the story region's roads" block that
`test/lib/story-region.mjs` already exports as `buildRoadRegion` (TEST-02); **(3)** the browser scripts each re-type the
same "start Vite, wait for it, screenshot, poll" helpers, 13 to 19 copies apiece, that belong in `test/lib/cdp.mjs` once
(TEST-03). `tools/`, `package.json` and `vite.config.js` are lean. `index.html` has three dead CSS rules out of 224
classes, which is clean for a 2,244-line file.

How "referenced" was checked for every script below: its file name was grepped in `src data test tools index.html
vite.config.js package.json CLAUDE.md .github`, in `.planning/research/`, and in `.planning/todos/pending/`. The
dashboard's `tools/dashboard/tickets.json` was ignored as a hit because it is a git-ignored cache generated from the
ticket files. The import graph (which file loads which) was computed from the 219 gate files outward.

---

### TEST-01: 35 one-off scripts whose tickets are closed and that nothing references
- kind: delete
- where: `test/` — the 35 files listed under "what"
- what: Each of these is a repro, census, measurement or screenshot driver written for one ticket. Its ticket is in
  `.planning/todos/completed/` (or it never had one), no gate imports it, no other live script imports it, no `src/`
  comment cites it, it is not named in CLAUDE.md or `.planning/research/*.md`, and no pending ticket mentions it.
  Delete them; git history and the completed ticket keep the story. The files, with the ticket each served:
  - Screenshot drivers ("picture jobs", DEC-630): `ab-shots` (FEAT-84/85 portfolio), `bug306-shots`, `bug309-shots`,
    `bug312-shots`, `feat-356-shots`, `feat365-menu-load`, `feat365-style-diff`, `feat365-wash-shots`, `feat367-shots`,
    `feat381-shots`, `feat384-shots`, `feat385-shots`.
  - Repros and probes: `bug176-sidewall-rock`, `bug321-nearest-repro`, `bug76-browser-probe`, `chunk-audit` (BUG-73),
    `prop-park` (BUG-317).
  - Censuses and measurements: `calibrate-overload-puncture` (FEAT-112), `chained-forks` (BUG-179),
    `deg2-apex-decomp` (BUG-90/40), `deg2-launch-metric` (BUG-40), `feat302-pad-census`, `junction-dirt-census`
    (BUG-158), `ladder-pieces` (BUG-85), `lab-wear-drive` (SM-3 wear fit), `measure-route-demand` (PERF-31),
    `measure-start-stop-levels` and `measure-starter-timing` (BUG-294), `perf25-pad-jitter` (PERF-25),
    `poi-draw-census` (BUG-164), `scratch-bore-clearance`, `scratch-bore-prevalence`, `smoke-region-plan`,
    `story-entry-time` (PERF-31), `vertex-step-census` (BUG-292).
  - Follow-ons that become dead with the list: `test/part-selector-story.mjs` (71 lines; cited only from a comment in
    `feat381-shots.mjs`) and `test/lib/bug76-route.mjs` loses one of its three importers (the other two are gates, so the
    lib stays).
- saves: ~3,450 lines in 35 files (+71 with `part-selector-story.mjs`). It also removes 8 of the 13 private copies of
  the Vite-boot block counted in TEST-03.
- risk: low. None is a gate, a gate member, or imported by one. The one real loss is convenience: if one of these bugs
  comes back, the repro is a `git show` away instead of on disk. BUG-164 and PERF-25 are closed but their subject
  (POIs through fog, pad jitter) is still named as open perf-lane work in memory, so `poi-draw-census` and
  `perf25-pad-jitter` are the two I would ask about before deleting.
- gameplay/feel: no
- decisions: DEC-112 (diagnostics live in `test/`, not `src/`) — no conflict, it says where diagnostics run, not that
  they are kept forever. DEC-630 (lanes write the picture script, the orchestrator runs it) — no conflict; it is the
  reason these scripts accumulate, and it says nothing about keeping them after the ticket closes. DEC-097, DEC-564,
  DEC-565 checked, not relevant.
- evidence: the reference sweep described at the top (per-file results reproduced by
  `grep -rl -F "<name>.mjs" src data test tools index.html vite.config.js package.json CLAUDE.md .github .planning/research .planning/todos/pending`);
  ticket location by `ls .planning/todos/{pending,completed} | grep -E "^<id>-"`; `git ls-files` confirms all 35 are
  tracked. `feat359-shots.mjs` was left OFF the list because FEAT-359 is still pending.

### TEST-02: 25 files re-type the story-region road build that `buildRoadRegion` already does
- kind: dedupe
- where: `test/lib/story-region.mjs:36-48` (the helper); the copies are in `bore-floor-clear`, `camp-sides`,
  `casserole-plans`, `demolition-site`, `expedition-camp`, `gps-job-reroute`, `multi-drop-tour`, `paper-guide-keep`,
  `paper-scenario`, `porch-throw`, `region-pieces`, `route-houses`, `seed-reroll`, `self-crossing:57-58`,
  `story-start-clear`, `tunnel-x-junction`, `tutorial-seed`, `urquhart-restore`, `world-determinism`,
  `x-junction:99-105` (20 gates) and `bug258-crease-census`, `camp-area-census`, `camp-edge-census`,
  `gps-multistop-census`, `pad-wall-census` (5 scripts)
- what: Each file writes the same sequence by hand: `parseWorldSeed(s)` → `spawnDecision(seed, P)` →
  `new RoadSystem(seed, P)` → `wirePondNoGo(road, seed, P)` → `road.setRadius(REGION_WARM_RADIUS_M)` →
  `road.update(spawn point)`. `buildRoadRegion(s)` in `test/lib/story-region.mjs` is exactly that sequence and returns
  `{ seed, C, road, rep }`. Replace each copy with one call. (`rep` is the `validateArea` report; a caller that does not
  want that work needs a flag to skip it, one line in the helper.) Three files use a non-default radius or centre and
  would pass it as an option.
  A related sharp edge, seen in passing: 62 test files call `new RoadSystem(` without `wirePondNoGo`, 30 of them gates.
  `pond-no-go.mjs`'s own header (BUG-111) says a network built without it is NOT the game's network near a pond. Most
  of those are deliberate (seed-6 battery windows on `COARSE_HEIGHT`), but a single boot helper is what stops the next
  gate from forgetting it.
- saves: ~3 lines × 25 files ≈ 75 lines, and about 5 imports per file (`RoadSystem`, `parseWorldSeed`, `spawnDecision`,
  `wirePondNoGo`, `THREE` where it is used for nothing else) ≈ 100 more.
- risk: low, but it touches 20 gates. Each must print the same numbers before and after; `node test/fingerprint-world.mjs`
  is not needed because no `src/` file changes.
- gameplay/feel: no
- decisions: DEC-059 (no standard seed set) — no conflict, seeds stay per gate. DEC-564 — not relevant.
- evidence: `for f in test/*.mjs; do grep -q spawnDecision $f && grep -q "new RoadSystem" $f && grep -q wirePondNoGo $f && echo $f; done`
  → the 25 files; `grep -c "new RoadSystem(" test/*.mjs` → 106 files; read `test/lib/story-region.mjs:36-48`,
  `test/x-junction.mjs:99-105`, `test/self-crossing.mjs:57-58`.

### TEST-03: Vite boot, `until`, `shot` and `js` are re-typed in every browser script
- kind: dedupe
- where: `test/lib/cdp.mjs` (176 lines, 44 importers) is where they belong. Copies: the Vite spawn + "wait until it
  serves" block in 13 files (`bug306-shots:22-24`, `bug315-shots`, `cdp-smoke:40`, `feat241-sheet:20`,
  `feat365-shots:36`, `feat365-menu-load`, `feat365-style-diff`, `feat365-wash-shots`, `feat381-shots:25-28`,
  `measure-starter-timing`, `pad-e2e:29`, `playtest-bench:142`, `run-soak:68`); a polling helper named `until` or
  `waitFor` in 19 files; a screenshot-to-file helper `shot` in 11; an evaluate-and-throw helper `js` in at least 6.
- what: `cdp.mjs` already owns Chrome launch, the socket and `evalJS`. Add four small exports there: `startVite(root)`
  (spawns Vite on a free port, kills it on exit, resolves when the page answers), `until(fn, ms, every)`,
  `shot(client, path)` and `js(client, expr)` (evalJS that throws on a page error). Each script's 5 to 8 lines of
  preamble become one import. `lab-wear-drive`, `perf-prop-shadows` and `gpu-reset` go further and open their own
  WebSocket (the raw browser connection) instead of using `connect()`; the first is in TEST-01's delete list.
- saves: after TEST-01 removes 8 of the 13 Vite copies, about 6 lines × 5 remaining live scripts plus the `until`/`shot`
  copies ≈ 60 to 80 lines. The larger effect is that the next picture job starts at 10 lines instead of 30.
- risk: low. `cdp-smoke.mjs` and `pad-e2e.mjs` are the browser gates; change those two last and run them once.
- gameplay/feel: no
- decisions: DEC-630 — no conflict (it governs who runs Chrome, not how the script is written).
- evidence: `grep -lE "node_modules/vite/bin/vite.js" test/*.mjs` → 13; `grep -hE "^\s*(const|async function) (waitFor|until)\w*" test/*.mjs | wc -l` → 19;
  `grep -l "Page.captureScreenshot" test/*.mjs test/lib/*.mjs` → 23 files; `grep -n "^export" test/lib/cdp.mjs`
  shows none of the four exist there.

### TEST-04: the `page-scripts` gate guards a page family that was deleted
- kind: simplify
- where: `test/page-scripts.mjs:1-22`, `test/gates.mjs:470`
- what: The gate parses every inline `<script>` in `.planning/pages/*.html`. It was written after a missing comma
  shipped the Alpha Lanes tracker page dead (2026-11-01). That page and the rest of the artifact pages were removed on
  2026-11-13 (INFRA-11: "the artifact page and the one-time import are gone"). One file is left in the folder,
  `mission-feel-review.html`, untouched since that date and named in no pending ticket or handoff. The hand-edited
  inline JavaScript that is live today is `tools/dashboard/app.html` (1,699 lines) and the 64 pages in `.planning/dives/`,
  and this gate reads neither. Two honest options: (a) point `DIR` at those two places, a 2-line change that makes the
  gate guard what it was written to guard; (b) delete the gate and the leftover page. I recommend (a): the failure it
  catches (a page that will not parse) is the one the owner hit, and the gate costs 0.1 s.
- saves: (a) 0 lines, a live guard instead of a stale one; (b) 22 lines + 1 registry entry + the page.
- risk: none for (a) beyond a first run turning up a page that already fails to parse. Low for (b).
- gameplay/feel: no
- decisions: no record governs `.planning/pages` (`grep -l "\.planning/pages" .planning/decisions/*.md` → none).
- evidence: `ls .planning/pages` → `mission-feel-review.html` only; `git log -2 -- .planning/pages`;
  `grep -n "dives" test/page-scripts.mjs` → nothing.

### TEST-05: three CSS rules in `index.html` style classes nothing creates
- kind: delete
- where: `index.html:442-448` (`#mm-settings-panel .mm-note`), `:841` (`#recovery-card .rc-end`), `:1073`
  (`#mission-panel .mp-traits`)
- what: A CSS rule is dead when no element ever carries its class. I extracted all 224 class names from the one
  `<style>` block and looked for each in the page's markup and in every file under `src/` and `data/`. Eight had no
  literal hit. Five of those are built at run time from a prefix and are alive: `lh-count/go/foul/dim` come from
  `lh-${h.cls}` in `src/lab.js:803`, and `mp-overload` comes from `mp-${card.verdict.level}` in `src/main.js:8297`
  (levels `warning` / `overload`, `src/load-verdict.js:15`). The other three have no markup, no string and no prefix
  builder. Delete the three rules.
- saves: ~9 lines
- risk: none. The only prefix builders for these families are the two named above
  (`grep -rnE "(mp|rc|mm)-\$\{" src data` → `mp-${card.verdict.level}` and `mm-${page}-panel`, neither can spell
  `mm-note`, `rc-end` or `mp-traits`).
- gameplay/feel: no
- decisions: DEC-635 / DEC-637 ("everything is paper, get rid of the autos style") checked. No leftover AUTOS-only
  class family turned up; the sweep found only these three.
- evidence: the extraction script's output: `classes 224 dead 8` → after the dynamic-prefix check, 3;
  `grep -rn -e mm-note -e rc-end -e mp-traits src data` → 0 hits.

### TEST-06: the pond no-go wiring is typed out three times in `test/lib/`
- kind: dedupe
- where: `test/lib/pond-no-go.mjs:8-16` (the helper), `test/lib/world-rig.mjs:40-44`, `test/lib/physics-replay.mjs:74-80`
- what: `wirePondNoGo(road, seed, params)` builds the WaterSystem, hands the road its two pond callbacks and returns
  the water. `world-rig.mjs` and `physics-replay.mjs` each build the same WaterSystem and write the same two callbacks
  inline. Both can call `const water = wirePondNoGo(road, seed, P)` instead. This matters more than its size: these
  callbacks are the thing `network-worker-parity` exists to keep from drifting, and three hand copies are three places
  to drift.
- saves: ~10 lines
- risk: low. `physics-replay.mjs` feeds `replay.mjs` and the fingerprints; run `node test/fingerprint-physics.mjs` and
  `replay-selftest` after.
- gameplay/feel: no
- decisions: none govern it.
- evidence: `grep -n "setWaterNoGo" test/lib/*.mjs` → the three sites.

### TEST-07: the `three/addons/` alias in `vite.config.js` repeats what three's own package already declares
- kind: stdlib/native
- where: `vite.config.js:81-86`
- what: An alias is a bundler rule that rewrites one import path to another. This one maps `three/addons/…` to
  `three/examples/jsm/…`. three 0.184's `package.json` already declares that mapping in its `exports` field (the table a
  package publishes to say which import paths it answers): `"./addons/*": "./examples/jsm/*"`. Vite and node both read
  that table. Proof that it works with no alias: `test/camp-gear.mjs` and `test/model-variant.mjs` import
  `three/addons/…` under plain node, where the Vite alias does not exist. Delete the `resolve.alias` block and its
  comment. The same sentence in CLAUDE.md § Technology Stack ("aliased to … in vite.config.js") then goes too.
- saves: 7 lines
- risk: low. Unverified until `npm run build` and one `npm run dev` page load are run; I did not run them (read-only).
- gameplay/feel: no
- decisions: DEC-077 (stack and do-not-use), DEC-080 (asset URL copy) — no conflict.
- evidence: `node -e "console.log(require('./node_modules/three/package.json').exports)"` shows the `./addons/*` entry;
  `grep -rln "three/addons" src test/*.mjs`.

### TEST-08: 46 gates carry the same 4-line `check` reporter, and ~80 more a one-line variant
- kind: dedupe
- where: e.g. `test/bolt-ons.mjs:24-27`; `grep -l "const check = (label, ok, detail = '') => {$" test/*.mjs` → 46 files
- what: Every gate opens with its own pass/fail printer and a `fails` counter, in about eight spellings (`check(label,
  ok, detail)` ×46, `ok(c, m)` ×23, `ok(cond, msg)` ×19, `check(ok, msg)` ×17, …). One `test/lib/check.mjs` exporting
  `check` and `done()` would replace them. I rank it low on purpose: it saves lines but touches ~130 gate files for no
  change in what is tested, and the output format differs between spellings, so it is only worth doing to a gate when
  that gate is being edited anyway. New gates should import instead of copy.
- saves: ~3 lines × 46 = ~140 lines for the 4-line form; little for the one-liners.
- risk: low per file, but wide. Do not do it as one sweep.
- gameplay/feel: no
- decisions: DEC-564 (gate descriptions are one line, for agents) — no conflict.
- evidence: `grep -hE "const (ok|check) = \(" test/*.mjs | sort | uniq -c | sort -rn`.

### TEST-09: `cost` labels in `gates.mjs` disagree with the recorded times
- kind: simplify
- where: `test/gates.mjs:416` (`shop-stock`, labelled `fast`, 37.8 s), `:313` (`bug281-rubble-pop-lab`, `fast`, 16.3 s),
  `:253` (`tire-contact`, `fast`, 9.3 s); in the other direction `ribbon-carve` (`heavy`, 1.2 s), `water-invariance`
  (`heavy`, 1.6 s), `replay-selftest` (`heavy`, 2.4 s)
- what: `cost` is a hand-typed label that `run-all.mjs` uses only to print a mountain glyph and a "N heavy" count
  (`run-all.mjs:125,145`). The same runner already records each gate's real seconds and orders the run by them
  (`run-all.mjs:176-189`). The smallest fix is to correct the three `fast` labels above, since those are the ones that
  make "this change runs only fast gates" untrue by a minute. The larger simplification, deriving the glyph from the
  recorded seconds and dropping the field from 219 entries, is not worth the churn: the times file is per-machine and
  absent on a fresh checkout.
- saves: 0 lines; the affected-gates preview stops under-reporting ~60 s.
- risk: none
- gameplay/feel: no
- decisions: DEC-097 (no heavy gates for trivial changes) — supports it: that rule is applied by reading this label.
- evidence: `test/.gate-times.json` joined to `GATES` (table printed during the audit); `grep -n "cost" test/run-all.mjs`.

---

## Gate overlap — what I looked for and did not find

The brief asked which gates overlap so heavily that one could go. Recorded serial total: ~5,000 s over 225 timed
entries, of which the two browser gates are 869 s and the manual `play-area` 433 s. I compared descriptions, seeds and
builders for every gate over 20 s. Result: **no removal recommended.**

- `drive-ai-manual` (199 s) and `drive-ai-manual-2` (256 s) are the same assertion on two pinned seeds, split in two
  files on purpose so they run in parallel (INFRA-19). Dropping the second would save 256 s of CPU, but I have no
  evidence that seed 1385724447 has never caught anything the first seed missed, so it stays.
- `road-minradius` (5.3 s) and `centerline-curvature` (14.4 s) both bound centre-line radius, one on the realised
  network and one per construction primitive. Different layers, 20 s together. Keep.
- `x-junction` (88.9 s) and `tunnel-x-junction` (53.7 s) share one seed out of eleven; `multi-drop-tour`,
  `urquhart-restore`, `route-houses` and `paper-reroute` each route seed 3200351065. A shared-region battery in the
  style of `story-region-gates.mjs` would save roughly one region route (~22 to 35 s of CPU) per extra gate on that
  seed. With the runner's pool of 8 processes the wall-clock gain is near zero, so it is not worth a new battery file.
- The stale entries in `.gate-times.json` for `poi-headroom`, `camp-reach`, `poi-driveway` and the eleven road-battery
  members are leftovers from before INFRA-19 folded them into the two battery gates; they are not double-run
  (`grep -n "poi-headroom\|camp-reach" test/gates.mjs` → only inside the battery's description).

## Conflicts

None. No finding above contradicts a standing record. Records read: DEC-059, DEC-077, DEC-080, DEC-084, DEC-097,
DEC-112, DEC-564, DEC-565, DEC-630, DEC-635, DEC-637.

## Not worth it

- `test/assert-m4-*.mjs` + `test/lib-log.mjs` (5 scripts, 340 lines, last touched 2026-06): named in CLAUDE.md as the
  rainy-day physics scripts; `src/logger.js` still writes the columnar log they read and `scenarios/` still holds all
  five inputs. Alive.
- Scripts for closed tickets that a `src/` comment or dev handle still cites (`feat241-sheet`, `feat363-shots`,
  `feat365-shots`, `teleport-fill`, `map-shot`, `spawn-identity`, `ride-probe`, `rim-angle-lab`, `junction-ride`,
  `bench-barrels`, `bug315-setback-census` + `bug315-shots`, `capture-classify`, `overlap-census`): the comment names
  the script as the proof behind a number. Deleting them means editing `src/` comments, which is another slice's call.
  The matching dev handles in `src/main.js` (`window.__bodyColor` :3042, `window.__scenario` :10533) exist only for
  these scripts; flagged for the `src` slice.
- Scripts named in `.planning/research/LAYOUT.md` or a pending ticket (`bank-reversal-census`, `bug261-step-census`,
  `bug73-gpu-probe`, `gpu-reset`, `impostor-ab`, `map-icon-sheet`, `crash-lab`, `fallback-scan/probe`, the rockslide
  studies, `boss-slide-proof`, `run-soak`, `drive-soak`, `feat359-shots`, the `bench-*`/`perf-*` set): in use or on the map.
- `test/runs-add.mjs`, `runs-report.mjs`, `calibrate-par.mjs` and the two `npm run runs:*` scripts: `src/par.js:57-111`
  still directs the next par fit through them.
- `tools/audio-proto/` (three prototype files, 522 lines): FEAT-120 and FEAT-345 are pending and name voices in each
  file as "waiting for the owner's ear".
- `tools/dashboard/*.check.mjs`, `tools/items-import.mjs`, `job-census.mjs`, `spelling-sweep.mjs`, `chrome-slot.sh`,
  `lanes.sh`: every one is named in LAYOUT.md, CLAUDE.md or a pending ticket.
- The ~45 one-line `--key=value` argument readers across scripts: node's built-in `util.parseArgs` would replace them,
  but each is already one line, so the swap saves nothing.
- `test/lib/road-headless.mjs`, `road-battery.mjs`, `story-region.mjs`, `world-rig.mjs`: four world builders that look
  alike but build four different things (seed-6 coarse-height network, the 9 battery windows, a story region, a full
  physics world). Not duplicates.
- `vite.config.js`'s copy plugin and `DIAGNOSTIC_ASSETS`: load-bearing (DEC-080; the `dist-assets` gate; INFRA-03 and
  FEAT-125 ship those test pages on purpose).
- `index.html` custom properties `--r-brown`, `--haul`, `--camp`, `--camp-text` (defined, never read by `var()`): they
  are entries in UI-STYLE.md's fixed token palette, and `--haul`'s value is mirrored by hand in `data/map-icons.js:189`.
  Three markup ids nothing reads (`jb-giver`, `pp-title`, `cp-actions`): three attributes, not worth a diff.
- `package.json`: two runtime dependencies and Vite. The `preview` script is unused in any doc, one line.

## Seen in passing (not over-engineering)

- `test/part-selector-story.mjs:2` has the owner's full Tailscale host name (`m4air.tail…ts.net`) as its default URL,
  in a public repo. `git grep -l tail74c75d` finds it in that file only. It disappears if the file goes with TEST-01.
- No performance waste was found in this slice; nothing here runs in the game's frame loop.

net: about -3,900 lines possible (TEST-01 3,520 · TEST-02 ~175 · TEST-03 ~70 · TEST-08 ~140 · rest ~30), 0 dependencies.
