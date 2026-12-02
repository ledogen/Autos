# Repository Layout & File Conventions

**What this is:** the live map of the repo and the conventions for where new files go. CLAUDE.md
holds the *rules* (import seams, prohibitions, workflow); this holds the *map*. When you add, move,
or delete a file, update the relevant line here in the same commit — it's one line, keep it honest.

*Last full audit: 2026-10-15, review-2 (82 files in `src/`, 8 in `src/props/`).*

## Top level

| Path | What lives there |
|---|---|
| `index.html` | The single entry point (Vite root). |
| `src/` | The product — shippable game engine, ES6 modules. No diagnostics, no dead code (see CLAUDE.md "src/ is the product"). |
| `data/` | Content-as-data: vehicle specs (`ranger.js`, `vehicles.js`), the v2 road router's price list (`road-v2.js`, FEAT-68 — RANGER_PARAMS.roadV2 is this object; its own module so road.js defaults to it without the vehicle file, QUAL-37), engines (`engines.js`, FEAT-50 — torque curve + fuel-model inputs per engine; a vehicle spreads one in), gearboxes (`transmissions.js` — ratios per box, swapped the same way), model registry (`vehicle-models.js`, `prop-models.js`), dialogue, flora, biomes, map icons, mission-board word lists + content tables (`offer-names.js`, `offers.js`, FEAT-67), freight loads (`freight.js`, FEAT-96 — model key + mass per strapped load; read by the debug "Load Cargo" menu), the item catalog (`items.js`, FEAT-122 — name, kind, mass, described-not-scored line, effect hook per ownable item; REWARDS grants by its ids; vehicle parts are spread in from `parts.js`), the parts catalog (`parts.js`, SM-3 — sockets with their one damage track and swap labour (a part is one tire, any corner, or one axle's pair), one stock part per kind equal to `ranger.js`, families/rarity/durability, the params patch and load ratings each part brings, the service center's per-class repair prices, the repair cap/step and the flat patch), the shop shelf's numbers (`shop-stock.js`, FEAT-137 — slots, fill chance per hour, shelf life, new/used split, non-part item prices), the per-item stock table (`stock-weights.js` — one flat hand-edited weight per item: what fills a shelf slot, and the weighted pick among a mission's bonus rewards; separate from rarity, which is only the tint), authored scenarios (`scenarios.js`, FEAT-62 — seed + world-coordinate poses, re-checked against the road by `test/scenario-route.mjs`), the component info texts (`component-info.js`, FEAT-213 — the owner's eleven (i) texts, read by the shop and the diagnostics tip), the tutorial seed (`tutorial.js`, FEAT-184 — the one pinned world: the first playthrough ever and the menu's tutorial, DEC-149), the difficulty rows (`difficulty.js`, FEAT-296 — rows × levels → multipliers/flags, the presets; applied by `src/difficulty.js`). (The bundled route caches were deleted 2026-08-19 with the bake subsystem.) |
| `assets/fonts/` | The one UI font (JetBrains Mono, OFL) + its licence, referenced by `@font-face` in `index.html` (bundled by Vite, hashed). Style: `UI-STYLE.md`. |
| `assets/favicon.svg` | FEAT-129: the tab icon, linked from `index.html` (bundled by Vite, hashed — no copy-plugin entry). A faceted pickup in `--accent-system` on the card black (UI-STYLE.md). |
| `assets/models/` | Hand-authored `.glb` assets + `CREDITS.md`. Convention: `.planning/research/ASSETS.md`; style: `ART-STYLE.md`. |
| `assets/models/mod-*.glb` | FEAT-204 visual mods for the hero Ranger (ASSET-85..89): `mod-roof-rack`, `mod-bull-bar`, `mod-bed-toolbox`, `mod-light-bar-rack` (pods on the rack's front rail; used when the rack is fitted too), `mod-light-bar-solo` (own bridge bar). Authored in `ranger.glb`'s frame: add each as a child of the loaded ranger body, identity transform, after the ranger loads. Wired by data (FEAT-204): a part's `model` / `modelWith` in `data/parts.js`, picked by `src/parts.js` `modModels`, shown by `src/vehicle-model.js` `setMods`; `mod-bed-toolbox` is not wired yet (held on the freight call). One generator per part in `assets/models/src/mod-<part>.py`, sharing `mod_partlib.py` (the ranger roof measurements + mesh kit; underscore so Python can import it). |
| `assets/items/` | FEAT-122 inventory thumbnails, `<item id>.png` (256 px, transparent), one per `data/items.js` ITEMS key — or per `thumb` stem: vehicle parts share one per kind (`data/parts.js` partIcon — front and rear halves share it), tinted by rarity in the UI. Rendered in Blender by `assets/models/src/items.py` (models + one fixed rig); fetched by URL, copied to `dist/` by the vite.config.js plugin, gated by `test/dist-assets.mjs`. |
| `vendor/box3d/` | Vendored Box3D WASM bindings. Imported ONLY by `src/physics-engine.js` (FEAT-48 seam). |
| `test/` | Headless gates (`gates.mjs` + `run-all.mjs`), shared libs (`lib/*.mjs`), replay harness (`replay.mjs`), rainy-day scripts, refactor fingerprints (`fingerprint-world.mjs` / `fingerprint-physics.mjs`: `--out` + `--compare` hash tables, review-2 S-80). `fallback-scan.mjs` + `fallback-probe.mjs` (QUAL-37 rainy-day tools, not gates): the first lists every `obj.key ?? literal` and compares the literal with the vehicle data, the second is a node preload that logs which of those fallback sites the gates actually reach. Two working visual tools, run by hand: `impostor-ab.mjs` (CDP A/B of billboard impostors vs their 3D originals — PNG pairs + changed-pixel metrics) and `map-icon-sheet.mjs` (standalone SVG contact sheet of every `data/map-icons.js` glyph at map size). One standalone browser page, `pad-test.html` (FEAT-125 — live view of every connected gamepad's standard-layout and raw axes/buttons; shipped to Pages via vite.config.js). `measure-haul-brim.mjs` (FEAT-138 rainy-day measurement, not a gate) finds the brimming stock-bed firewood count that sets haul S in `economy.js` RANK_TABLE; it and the `haul-load.mjs` gate share the truck/drop/count rig in `lib/haul-rig.mjs`. `bug73-gpu-probe.mjs` (BUG-73 rainy-day script, not a gate) wraps WebGL draws in the real app and checks the terrain program's `aSurf` binding per draw while churning the chunk pool. `gpu-reset.mjs` (BUG-182 rainy-day script, not a gate) forces a GPU reset in the real app on a running dev server (`--mode=crash` kills Chrome's GPU process, `webgl` loses only the WebGL context, `none` is the control) and fails if the terrain bake, fog, cluster, map or impostor atlas stays blank. `pad-e2e.mjs` (FEAT-125 rainy-day script, not a gate) drives the real app on a running dev server with a scripted fake gamepad and checks the pad → vehicle/camera contract. `drive-soak.mjs` (the drive soak, not a gate) drives a headless autopilot over the real world (`lib/world-rig.mjs`: roads, carved terrain, every mirrored collider, the game's contact query from `src/world-contacts.js`) on random seeds and flags physics/world faults with replayable captures (its header: how to read a flag, the false-positive classes); `soak-site.mjs` reads a capture's site (the road, a bore, steps in the carved ground). `camp-area-census.mjs` (FEAT-299 rainy-day measurement, not a gate) routes random story regions into a cache in `wip/feat-299/` once, then reports the camping areas' pieces and road length, before (the disc code, passed with `--camp`) and now, and draws the before/after sheet. `crash-lab.mjs` (BUG-168 rainy-day script, not a gate) drives the real truck into a wall, a building, a tree and a terrain cliff at set speeds and armor through the game's contact → damage step, printing the equivalent speed each hit was priced at and whether it was fatal; the `crash-fatal.mjs` gate reuses its `crash()`. `playtest-bench.mjs` (PERF-40, run by hand, not a gate) plays the real app in Chrome on its own Vite (one per build for an A/B) and measures each phase's frame time, main-thread ms, per-process CPU and watts; `lib/ioreport.py` is its sudo-less power sampler (IOReport energy counters + GPU P-state residency, `--check` self-test), `lib/threadcounts.py` its sudo-less work sampler (one thread's retired instructions, cycles and CPU time by P / E core, xnu's per-thread counters, `--check` self-test), and `src/autopilot.js` its driver (FEAT-293: the same driver as the debug panel's Driving AI; `node src/autopilot.js` self-checks). `bank-reversal-census.mjs` (BUG-277 rainy-day measurement, not a gate) measures the wheel-track bumps the bank's slew corners leave on plain road over random alpha regions, checks them against the closed form, and prices candidate bank-profile cures patched inside the script (`--site` for the ticket's site). `bug261-step-census.mjs` (BUG-261 rainy-day measurement, not a gate) takes the BUG-258 crease census's steps (`bug258-crease-census.mjs`), finds each jump and classes it by cause (the designed portal mound face, a bore funnel, a hairpin's flat-distance centre, a bend's centre of curvature, the union, a junction pad...). Pure node — never touches Vite — except `cdp-smoke.mjs` (INFRA-07), the one `browser: true` gate: it starts its own Vite on a free port and drives the real app in Chrome; `run-all.mjs` runs it only with `--browser` / `CDP_SMOKE=1`. |
| `tools/dashboard/` | `npm run dash` — the owner's tracker (:8010). Home tab **Lanes** (intake, owed cards, lane board; INFRA-11) reads and writes the PRIVATE data folder `~/CodeShit/ledorepo/projects/cargame/` through `/data` (contract: the comment above `DATA` in `index.mjs`; check: `data-api.check.mjs`). `dive.js` is the form script every deep dive loads (INFRA-12). The Items tab also asks the item questions (INFRA-16): `items-questions.js` holds the questions, rulings and shelf / reward tables (check: `items-questions.check.mjs`), answers land in the private `items/<docId>.json`; `GET /file?p=` serves a path written on a card (INFRA-17: under `~/CodeShit` only, no dotfiles, read-only types; refusals in `data-api.check.mjs`). `tools/items-import.mjs` is the one-shot that moved the old setup artifact's answers in. Read-only over `.planning/todos/`; the Sounds tab's upload writes takes into `wip/audio/<slug>/`. |
| `.planning/decisions/` | Decision records (INFRA-10): `dec-NNN-<slug>.md`, one standing ruling each, frozen once standing (check: `tools/dashboard/decisions.check.mjs`). Shown on the dashboard's Decisions tab and on each governed ticket. Format: CLAUDE.md § Workflow. |
| `.planning/dives/` | Deep dives (INFRA-12): `<TICKET-ID>-<slug>.html`, an explainer whose `<dive-q>` tags are the owner's answer form; served at `/dives/`, linked from an owed card and its ticket. `TEMPLATE.html` is the pattern to copy. Answers live in the private data folder, never here. |
| `tools/lanes.sh` | `bash tools/lanes.sh` — one table of every worktree: branch, commits ahead/behind main, uncommitted files, dev server up/down (+ the dashboard). The first thing the orchestrator runs after a crash or relaunch; its port map mirrors the orchestrator handoff's lanes table. |
| `tools/run-log-summary.mjs` | `node tools/run-log-summary.mjs <run.jsonl>…` (several files of one run are stitched) — FEAT-242/FEAT-324: a run summary (coverage + warning, START/END truck, days, km, jobs by type with time/pay/deeds, money per day, wear by cause, damage events with the top ones and every puncture against its threshold, purchases, money by category, grants with sources, tires per wheel, alerts vs low condition, hunger) from the run logger's downloaded files. Gate: `test/run-log.mjs`. |
| `tools/save-from-log.mjs` | `node tools/save-from-log.mjs <run.jsonl> --base=<save.json> --out=<file> [--paste=<file>]` — rebuilds the story-run save (`autos-run/1`) for the END of a run log: a BASE save the game wrote for a fresh run on the same seed + gearbox, overwritten with what the log knows (day, wallet, deeds, fuel, hunger, part conditions and fits, inventory, pose); prints every field as EXACT / DERIVED / BASE; `--paste` writes a one-statement DevTools-console installer. Not a gate. |
| `tools/chrome-slot.sh` | `tools/chrome-slot.sh node test/cdp-smoke.mjs` — runs a headless-Chrome job (cdp-smoke, pad-e2e, run-soak, CDP screenshots) in one of `$CHROME_SLOTS` (default 2) machine-wide slots, waiting for a free one, so parallel lanes never stack browsers past what the box can judge. `lockf(1)` locks in `/tmp`, released on exit. |
| `tools/audio-proto/` | FEAT-120 sound PROTOTYPES (synthesized voices awaiting or past the owner's ear) and `offline.mjs`, which renders one to a WAV + spectrogram in headless Chrome. Not shipped: an approved voice is lifted into `src/*-audio.js`. Renders go to the git-invisible `wip/audio-render/out/`. |
| `.planning/pages/` | Source of the owner's published artifact pages (mission-feel review; the Alpha Lanes page retired into the dashboard's Lanes tab, INFRA-11). The `page-scripts` gate parses every inline script. |
| `wip/audio/<slug>/`, `assets/audio/<slug>/` | Sound takes, one folder per FEAT-120 sound (slug = its `###` heading). `wip/` is git-invisible (recordings in progress, dashboard uploads); promote to `assets/audio/` when the game plays it. |
| `.planning/` | Planning record. **Live:** `todos/` (tracker), `story-mode/DESIGN.md` + `MILESTONES.md` (roadmap), `research/` (standing references). **Historical:** `phases/`, `milestones/`, handoffs, `STATE.md`. |
| `.github/workflows/` | `deploy.yml` — Pages build. Runtime-fetched assets are copied to `dist/` by the inline plugin in `vite.config.js`. |

## File conventions

- **Naming:** kebab-case, one subsystem per file (`tire-audio.js`, `road-carve.js`).
- **Header comment:** every non-trivial module opens with a `src/<name>.js — <purpose>` block
  carrying its ticket tag (FEAT-NN / QUAL-NN / …). That header is the file's one-line contract —
  keep it true when the file's job changes.
- **Directories are earned:** a subsystem gets a subdirectory only once it splits into several
  files. `src/props/` is the only precedent (8 files). Don't pre-create directories.
- **No worker mirrors:** every Worker is an ES module that imports the code the main thread runs
  (the no-mirror fence — FEAT-68 for the road workers, extended to the terrain worker 2026-10).
  There is no `WORKER_SOURCE` string and no `SYNC RULE`; shared code lives in a leaf module
  (`terrain-height.js`, `seed.js`, `corridor-router.js`) that both sides import.
- **New gates** register in `test/gates.mjs` with `subsystem`/`cost`/`desc`/`extraDeps`.

## src/ map

Grouped by subsystem. The **physics stack import direction** (the load-bearing contract) is in
CLAUDE.md; everything else here is inventory.

**Physics stack** — `physics-engine.js` (THE Box3D adapter seam) · `physics.js` (vehicle step,
chassis factory, debris translation) · `tire.js` (Pacejka, pure math) · `suspension.js`
(spring-damper struts, out-of-round tire radius) · `alignment.js` (static toe/camber signs,
pure math — read by `physics.js` and `vehicle-model.js`) · `terrain-physics.js` (streamed heightfield colliders, MESH == PHYSICS) ·
`drivetrain.js` (engine/converter/gearbox, FEAT-23) · `abs.js` (FEAT-135 4-channel anti-lock
controller — wheel + decel sensors → per-wheel line pressure; pure, stepped by `physics.js`) · `tire-contact.js` (FEAT-70 — the wheel's ground contact solved for the tire
cylinder: three lines across the tread, closest surface point to the axle, radial normal at edges; pure, called by
`world-contacts.js`) · `world-contacts.js` (the contact query `stepPhysics` is handed — ground per sample, props, POI
cubes, bore walls — ONE definition built from the world's systems: main.js the game's, `test/drive-soak.mjs` a headless
one; also the sphere-vs-triangle contact `_triContacts` / `closestPointOnTriangle` the lab ramp and kick ramp use,
gate `test/tri-contact.mjs`) · `job-card.js` (QUAL-38 the job offer / result card HTML builders as strings — band, body, expired, abandoned, reveal; imports only; `_payRows` and `_runEndWhy` stay in main.js; gate `test/job-card.mjs`) · `scenario-view.js` (QUAL-38 step 6: the scenario's light columns, its HUD readout and the two result cards — `_renderScenarioUI`, `_renderPaperScenarioCard`; `initScenarioView` is handed the scenario/leaderboard/paper systems, `scene`, the column materials main.js builds with `_ringMat`, and getters for `roadSystem`, `_paperScenario`, `_paperSizeIdx`; reads only, writes no main.js state; no gate, DOM/scene only) · `run-hud.js` (QUAL-38 step 5: the run HUD's scrollers — energy, hunger, rank-timer ticker — the promise lines, `_jobBeat` and the job-due text; `initRunHud` is handed the systems, the haul/boss/mission helpers and getters for `missionSystem` and `_haul`; main.js keeps `_dueSuffix`; no gate of its own, `test/rank-timer.mjs` reads it) · `dialogue-view.js` (QUAL-38 step 3: the dialogue card's DOM — paint, word stream, speaker slide; `initDialogueView` is handed the DialogueSystem, the two screens a card shuts and `setCardHold`; main.js keeps `_cardHold`; no gate, DOM only) · `traction.js` (FEAT-159 throttle
assist + traction control — wheel + yaw sensors → a pedal cap the drivetrain reads and TC brake pressure on the rears; pure,
stepped by `physics.js`) · `fuel.js` (FEAT-50 engine fuel map — rpm × pedal
table off `data/engines.js` by the Willans line — and the tank's per-step drain; pure) · `ignition.js` (key/starter state machine,
FEAT-33 — pure, no DOM) · `vehicle.js` (Ackermann, input) · `park-brake.js` (FEAT-194 parking-brake latch rules — what sets and releases it, the parked-menu lock; pure, fed by `vehicle.js`) · `vehicle-state.js` (THE canonical
vehicleState shape — one factory, so the world truck and the FEAT-41 menu-stage truck cannot drift) ·
`debris.js` (FEAT-36 dynamic props) · `rockslide.js` (FEAT-26 rock slides: candidacy, batch, director; rocks via debris.js) · `boss-slide.js` (FEAT-326 PROTOTYPE: one 150-rock boss slide + thrown charges, debug button; proof `test/boss-slide-proof.mjs`) · `physics-debug.js` (collider wireframes) · `damage.js` (SM-3
component condition model — reads vehicleState signals, writes `params._*Scale` multipliers; the
physics stack never imports it) · `fragile.js` (FEAT-97 fragile cargo condition — pure; main.js feeds
it the strap's felt g each step).

**World generation** — `seed.js` (djb2 / mulberry32 / FNV-1a hash32 / seedFor + the shared hash2 / clamp01 / smooth01, pure) · `world-presets.js` (FEAT-41 world knobs — terrain relief, POI spacing, road climbs — and the Casual / Classic presets over them; writes absolute values into RANGER_PARAMS / POI_PARAMS from defaults captured at load; the world code `6/K` · `6/C` · `6/T80P120R290`) · `terrain.js` (chunk ring, carve table, analytic
height) · `terrain-height.js` (THE height function + seeded noise + chunk grid constants and the Worker's
height-param list — imported by main thread, worker, road.js, data/flora.js and the headless gates) · `terrain-worker.js` (chunk heightmap Worker, module entry) · `terrain-detail.js` (shared surface-detail GLSL) · `biome.js` (forest/meadow/
rock classification) · `map-cover.js` (map-resolution forest cover) · `water.js` (ponds/streams
generation) · `water-render.js` · `stone-texture.js` (procedural riverbed texture) ·
`terrain-texture.js` (FEAT-84: procedural grass/dirt/rock surface maps, DataTexture, headless-safe) · `terrain-bake.js` (PERF-48 lever 6, on by default except the Low tier, `?terrainBake=0` = off: the terrain material baked into a toroidal atlas, used for ground ≥ 70 m from the truck, DEC-207/DEC-234).
`stream-priority.js` (PERF-33 near-then-ahead queue order + stream-centre motion/jump detection,
zero-dep) · `stream-budget.js` (PERF-33 the one shared per-frame streaming budget, zero-dep) · `gen-hold.js` (PERF-33 / QUAL-38 step 4: the freeze guard's
decision, pure — enter/release/give-up/cooldown/warning-linger timing; main.js keeps what "ready ground" means and every side effect; gate `test/gen-hold.mjs`).

**Road network** — `road.js` (RoadSystem: streaming, resolve, surface queries) · `road-graph.js`
(blue-noise anchors + Urquhart topology) · `road-carve.js` (pure carve helpers: crown, potholes,
curvature, ear-clip, the BUG-82 Delaunay pad fill) · `corridor-router.js` (v2 corridor router, FEAT-68) · `road-mesh.js` (ribbon build) ·
`road-worker.js` (route Worker POOL, QUAL-08/FEAT-68 — since QUAL-27 its only consumer is the
network Worker's nested pool) · `road-route-worker.js` (route Worker module entry) ·
`road-network-worker.js` (PERF-30 network Worker module entry — the whole build off-thread) ·
`road-network-client.js` (PERF-30 main-thread client: dispatch + atomic adopt) ·
`road-quality.js` (per-stretch quality) · `road-signs.js` (FEAT-72 / DEC-501 + DEC-512 warning signs derived from the built road: winding series, hairpins, advisory MPH double signs (par's approach speed), downgrades, T/crossroad + STOP; pure, main.js places a region's at go-live; gate `test/road-signs.mjs`) · `centerline.js` (curvature-bounded centerline model) ·
`world-validate.js` (BUG-56 "is this world playable": one routine behind story entry's seed check and
the `play-area` gate; since BUG-85 also the region's connected PIECES — `regionPieces` — whose main
piece's nodes filter the planners and POI siting).
(The bundled route cache / `route-store.js` was deleted 2026-08-19 — owner call; the in-session
cache in main.js is what remains.)

**Props** — `props/`: `prop-system.js` (orchestrator) · `prop-palette.js` (variant bake + the
FEAT-85 cover material: wind sway + distance fade) · `prop-geometry.js` (blobs/tubes/cones + the
FEAT-85 grass/brush clumps) · `prop-scatter.js` (+ the FEAT-85 cover pass) · `prop-collider.js` ·
`prop-impostor.js` · `prop-shadow-bake.js` · `prop-debug.js`.

**Rendering & atmosphere** — `sky.js` (time-of-day, ACES) · `moon.js` · `clouds.js` (FEAT-335 instanced low-poly cumulus to 9 km, hash-placed per grid cell) · `shadow-fade.js` ·
`camera.js` (chase/cockpit/fly) · `vehicle-model.js` (procedural truck + cast lights) ·
`model-service.js` (FEAT-59 .glb import service) · `campfire.js` (FEAT-66 lit campfire: ASSET-24 + flames/embers/point light; FEAT-264 swaps in ASSET-90 `campfire-dead.glb` when it burns out) · `smoke.js` · `dust.js` (also owns the shared billboard sheet `makeBillboardMesh` + `rotateByQuat`, used by smoke/dirt-spray) · `dirt-spray.js` ·
`map2d.js` (M-key dev map).

**Audio** — `engine-audio.js` · `exhaust-ir.js` (FEAT-189 an exhaust part's impulse response, built in code from its pipe; `test/exhaust-ir.mjs` measures its level through the real loops) · `gearbox-audio.js` (FEAT-126 missed-shift grind; FEAT-345 the manual's reverse whine, a sustained sawtooth voice) · `knock-audio.js` (FEAT-162 rod knock + seize bang) · `tire-audio.js` (tonal stick-slip) · `wind-audio.js` · `glass-audio.js` (FEAT-87 rank tile shatter; FEAT-97 fragile cargo hits) · `pump-audio.js` (FEAT-50 gas pump: nozzle, flow, gallon bell, shutoff, register) · `sample-audio.js` (FEAT-344 the shared player for the recorded takes in `assets/audio/<dir>/*.flac`: one-shot with pitch/gain jitter and no repeat, loops; strap, handbrake and shop-ambience events) · `phone-audio.js` (FEAT-288 P7 phone ring and flip-shut, played from the dialogue frame cards).

**Story mode & gameplay** — `story.js` (FEAT-43 gamemode sandbox) · `day.js` (day clock, FEAT-47) · `day-params.js` (DAY_PARAMS, the clock's tunables; day.js re-exports it, INFRA-19) ·
`economy.js` (payout/wallet/points spine, FEAT-53) · `difficulty.js` (FEAT-296 a run's rules: the difficulty rows of `data/difficulty.js` — damage / hunger / cost scaling / endless, and the Zen / Casual / Classic presets — written into DAMAGE_PARAMS / DAY_PARAMS / ECONOMY_PARAMS from defaults captured at load, the world-presets pattern; run state, never in the world code) · `inventory.js` (FEAT-122 per-run inventory —
slots, stacking, swap-prompt pending, quick-slot binding, stowed mass; pure) · `inventory-screen.js`
(FEAT-122 Tab screen — slot grid with thumbnails, pack popup, parked-only via the HUD park zone, extra confirm choices per item from main.js (plugging a tire) — + quick keys 1–4) · `offer-board.js` (FEAT-67 mission board —
slots, expiry timers, seeded offers, names, card view-model; pure) · `requisition.js` (FEAT-292 the requisition's loaded total + the board's seeded streams, shared with poi.js's camp choice, INFRA-19) · `demolition-count.js` (FEAT-256 the target count a demolition card names, INFRA-19) · `demolition.js` (FEAT-65 — where a
demolition job's targets stand on the shoulder of the route's last km, seeded; TARGET_TYPES; pure) · `load-verdict.js` (FEAT-112 fits / warning / overload
for the truck as configured + the overloaded-tire cap; pure, no imports) · `mission.js` (mission generator
+ run state machine) · `par.js` (FEAT-29 par oracle) · `poi.js` (lay-by POIs, FEAT-46) · `fuel-stop.js` (FEAT-50 the pump
visit state machine — hold F, handbrake to pay — + the tow price + `drumPositions`, the drum carry; pure, the DOM is in main.js) · `pump-face.js` (FEAT-233 the pump in use shows the sale on its own 3D face in rolling drums; a canvas of the model's own gauge artwork on a quad per plate, driven by `pumpFace` in data/prop-models.js) · `parts.js` (SM-3 fitted
parts — fit lays a part's patch over params (a tire's grip per wheel as `_tireGrip`), sets its track's condition + family
durability, returns the outgoing part with its wear and puncture; snapshot / restore for the shop's preview; load ratings for truckConfig; pure) · `service.js` (SM-3 service center rules — repair targets to the cap in steps,
replace-only classes, the flat patch, the same for inventory parts, exchange from inventory, buy & fit / buy to carry off the shelf, the live preview, sell / keep the benched part, sell an owned part; pure) · `service-screen.js` (its My Vehicle / Parts Shop
screen, opened by the brake at an auto shop) · `shop-stock.js` (FEAT-137 each auto shop's rotating four-slot shelf — hourly seeded rolls, lazy catch-up, run-layer state; pure) · `hilift.js` (FEAT-138 the hi-lift jack — roll basins, the heave torque into `vehicleState.jackTorque`, the cooldown; pure) · `recovery.js` (SM-3 Recovery card — stuck test, the tows that fit;
fitSpare and plugTire, the roadside tire work the inventory screen offers; pure, the DOM is in main.js) · `units.js` (FEAT-332 the one display formatter: metres → miles / feet, pure) · `jalopy.js` (SM-3 the run's starting truck — a seeded roll of wear, tires, front bar and the under-bed spare over stock parts; pure) · `camp.js` (dispersed
camping, FEAT-45) · `dialogue.js` (character channel) · `paper-route.js` + `throw.js` (FEAT-61; FEAT-277: the thrown paper is a debris.js body, `PaperThrows` settles it at rest) ·
`gps.js` (FEAT-39 nav overlay) · `alerts.js` (DEC-287 HUD alert cycle) · `cluster.js` (FEAT-49 gauge cluster — instrument panel, not
clustering) · `rank-timer.js` (FEAT-87 live rank timer — band line-up, beats, `tapeX` for the three scrollers; pure, the
DOM ticker is in run-hud.js) · `damage-screen.js` (FEAT-90 player damage pictogram + left-edge alert
icon, V, parked only) · `park-badge.js` (FEAT-90 orange P-in-a-circle "park first" badge + keycap
markup) · `lab.js` (FEAT-31 testing lab world; QUAL-38 step 7 also holds the lab floor mesh + grid shader `_gridGroundPlane` and the lab panel/HUD painter `_renderLabUI` via `initLabUi({ getLabSystem })`; `enterLab`/`exitLab` and the lab colliders stay in main.js — shared `let`s and the engine seam; no gate) · `scenario.js` (FEAT-62 scenario run rules — countdown,
fixed-step clock, gate/finish line crossings; pure, the columns + HUD + finish card are in main.js) ·
`leaderboard.js` (FEAT-62 best times per scenario behind a `{load, save}` store hook — session memory
until the FEAT-42 save file; the hook is documented in its header).

**The driving AI (FEAT-293, DEC-428)** — `autopilot.js` (pure, one instance per car: vehicle state + the live road network in, driver controls out — route with a random turn per junction, grade-aware speed plan, pure pursuit on its lane, recovery; also PERF-40's bench driver, read by `test/playtest-bench.mjs`; self-check `node src/autopilot.js`) · `auto-drive.js` (the debug panel's *Driving AI* folder: puts `autopilot.js` in the player's seat through `vehicle.js` `setAutoDriver`, hands back on any driving input). Measured by `test/drive-ai-soak.mjs` (rainy-day, km between interventions by grade band); gate `test/drive-ai.mjs`.

**Also in `src/` (added to the map 2026-11-16)** — `ambient-audio.js` (FEAT-120 night crickets and the grass swish, always-running generators) · `contact-audio.js` (FEAT-120 bump-stop clunk, landing thud and the other contact one-shots) · `pad-rumble.js` (FEAT-247 controller vibration: one mixer sums every source into the pad's two motors; per-source gains in one table) · `result-audio.js` (FEAT-120 / FEAT-131 coin and grade stingers on the result card; UI bus) · `camp-gear.js` (FEAT-66 what is in the equipped pack stands on the camp pad, slots in the pad frame) · `clutch-assist.js` (FEAT-126 the layer between the driver's controls and the manual-gearbox sim) · `exposure.js` (FEAT-221 live exposure compensation, DEC-262; `?ae=0` turns it off) · `frame-cap.js` (PERF-48 / DEC-185 / BUG-169 the render frame cap's decision, pure) · `poi-night.js` (FEAT-214 places light up at night through emissive materials, not lights) · `save.js` (FEAT-42 the story run's one rolling save slot) · `world-items.js` (FEAT-143 items lying in the world, the player's drops; rides the save) · `landing.js` (BUG-286 every put-down — spawn, tow, reset, teleport, resume — slides to the nearest spot clear of props; pure plan-view footprints, gated by `test/landing-clear.mjs`). `data/biomes.js` — the ground-cover biome thresholds (what grows on a patch of ground; flora.js picks the species).

**Dev & harness bridge** — `debug.js` (lil-gui panel, HUD) · `damage-hud.js` (SM-3 diagnostic damage readout, opened from
the debug panel's Damage folder) · `capture.js` (game↔harness capture
schema) · `logger.js` (frame logger + IC loader) · `run-log.js` (FEAT-242 / DEC-481 run logger (on by default from a story run's go-live): events +
a 1 s route sample as JSON Lines parts in IndexedDB, ONE file downloaded in the click of save & exit or the run-end card; read by `tools/run-log-summary.mjs`) · `perf.js` (bucketed profiler) · `version.js`
(build marker).

**Menus & shell** — `stage.js` (FEAT-41 MenuStage: the live 3D scene behind the main menu AND
every mode-entry load — its OWN scene, camera, physics world and truck, so it keeps animating while
the real world is being reseeded and routed. Only `main.js` constructs it; the pure-node gates never
touch it, same rule as `debris.js`) · `settings.js` (FEAT-41 the player's saved choices — world
preset, gearbox, assists — under one localStorage key, defaults on any storage failure; main.js applies
them) · `menu-nav.js` (FEAT-41 ↑/↓/←/→/Enter over whichever menu owns the screen — one path for keyboard
and pad, the pad reaching it through gamepad.js's menu key map; a `.nav-focus` class, never DOM focus) ·
`ui-colors.js` (INFRA-19 the HUD colour tables STAGE_COLOR / HUNGER_COLOR / RANK_COLOR / RARITY_COLOR; presentation only, no simulation module imports it) ·
`hud-menu.js` (the pad's B-hold icon menu over the HUD column: D-pad ↑/↓ walks the usable icons,
release clicks the pick; gamepad.js drives it through `pad.hudMenu`) · `tut-gate.js` (FEAT-288 P2 the
tutorial's lock and highlight in one place: main.js hands it the step — the lesson card up, `allow` / `hi` from
data/dialogue.js — and it refuses every other locked action at four hooks: keys and clicks here, `items()` in
hud-menu.js, `live()` in menu-nav.js; `.tut-hi` / `.tut-locked` marks on a 10 Hz poll; null step = nothing locked).

**Entry** — `main.js` (scene setup, fixed-step accumulator loop, wires everything). Its always-on `window.__*` dev handles are the CDP surface; `__cam` (the render camera) was added for `test/cdp-smoke.mjs` (INFRA-07), and `__story` / `__tp` / `__road` / `__world` exist only under `?prof=1`.
