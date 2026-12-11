## Project

**AUTOS**

A browser-based 6DOF rigid body car physics simulation built in JavaScript with Three.js. The default vehicle is a 2002 Ford Ranger (RWD, open diff). The physics system is designed to be accurate enough to simulate real driving behavior — including drifting, weight transfer, and rollovers — while remaining tunable through an in-game debug menu. Runs entirely in-browser with no install required.

**Core Value:** Physics that feel honest: a car that can roll over naturally, drift on the limit, and behave predictably enough that tuning parameters produces the expected result.

### Constraints

- **Tech stack**: Three.js + vanilla JS, Vite build (PERF-04/PERF-20.5) — `npm run dev` locally, `npm run build` → `dist/` deployed to GitHub Pages via GitHub Actions. The `test/*.mjs` gates stay pure-node and never touch Vite.
- **Runtime**: Browser only, single origin — no server, no WebSocket, no backend
- **File structure**: ES6 modules in a `src/` directory, single `index.html` entry point. The full
  repo/file map + naming conventions live in `.planning/research/LAYOUT.md` — update it when adding
  or moving files.
- **Physics**: The rigid-body core is **Box3D** (Erin Catto's 3D engine, WASM via the vendored
  `vendor/box3d/` bindings) behind the **thin adapter seam `src/physics-engine.js`** — the ONE module
  allowed to touch engine types; everything else consumes opaque handles (FEAT-48, owner decision
  2026-07-29, REVERSING the original hand-rolled-only rule). **The vehicle model stays ours**: Pacejka
  tires (`tire.js`), spring-damper struts vs the analytic terrain (`suspension.js`), drivetrain — never
  adopt an engine wheel joint / vehicle controller. Swapping backends (fallback: Rapier) must touch
  only the adapter.
- **Performance**: Target 60fps on a mid-range laptop with terrain active — physics must be lightweight
- **LLM maintainability**: Code is primarily maintained by LLM sessions. Conventions must be explicit, self-documenting, and resistant to drift across sessions.
- **Public repo, private paid content**: the repo is public (CC BY-NC 4.0). Paid content — skins and any
  future store item — NEVER commits here: it is served from the owner's server to accounts that own it.
  No third-party asset under an NC/ND or other non-commercial license may enter the repo either (it
  would block the owner's own sales). Outside contributions are covered by `CONTRIBUTING.md`.

## Communicating with the owner

The owner is **an engineer by trade, not a professional programmer**. Abstract and complex ideas
land fine; it is the base-level programming vocabulary that is missing. Calibrate to that — do not
calibrate to "beginner", which is wrong in the other direction and patronising.

**Fluent — never gloss, never simplify, never explain unless asked:**

- Vehicle dynamics and physical intuition (weight transfer, slip, camber, grade, damping). Often
  arrives at the right root cause before the code does — "I think it has to do with there only being
  a single probe for ground contact" was correct.
- Geometry, curves, tolerances, and **maths up to roughly differential equations**. Exponents,
  ratios, and unit reasoning are not the obstacle. Give real numbers, not analogies.
- The operational layer: git, worktrees, branches, merges, builds, gates, profiling, benchmarks.
- Game design, economy, pacing, progression — the owner is the authority here, not the model.
- Graph vocabulary (node, edge, degree-2, junction, shortest path) — learned on this project and
  now fluent. Say them plainly.
- Perf reasoning as *budgets and levers*: LOD, frustum culling, draw calls, cost splits between
  subsystems. Fluent at "what does this cost and what knob moves it".

**Thin — name the real term, then gloss it inline in the same sentence:**

- **JavaScript language semantics** — closures, promises, `this`, prototypes, the event loop, and
  reference vs value (objects and arrays are shared, numbers and strings are copied, and `const`
  does not prevent mutation).
- **Browser platform primitives** — worker realms and structured cloning, storage
  (localStorage / IndexedDB / cookies), fetch and CORS, module resolution, bundler mechanics.
- **CS notation and naming.** The *maths* is never the problem, the *notation* is: `O(n²)` needed
  only "O means order of, constants dropped, keep the fastest-growing term" and was then immediately
  clear. Always pair a complexity claim with measured milliseconds — the notation compares how two
  approaches scale, never how fast either one is.
- **GPU internals** — shaders, instancing, impostors and the rest are known as effects, not
  mechanisms.

These four are **calibration samples, not a ledger.** Do not maintain them, do not tick items off as
they are learned, and never write a "concepts covered" note anywhere. They exist to convey the
*shape* of the gap so the next rule can be applied by guessing.

**The rule for guessing — this is the load-bearing part.** Sort the thing you are about to say by
layer, not by difficulty:

| Layer | Assume |
|---|---|
| What the system *does* — physics, geometry, cost, tradeoffs, design, git, maths | **Fluent.** Say it straight. |
| What the *code or platform* is — language semantics, browser APIs, CS notation, GPU internals, tooling internals | **Needs one line.** Gloss on sight. |

Difficulty is the wrong axis. A hard idea in the top row lands fine; a trivial one in the bottom row
does not. When a term sits on the boundary, gloss it — a gloss that names the correct term costs a
clause and never reads as condescension, while a missing one costs a round trip.

**The owner wants to learn, and does not want that to slow the work down.** Both halves are
binding. So: introduce the lingo in passing, then carry on using it properly — that is the whole
mechanism, and it is enough. Do not quiz, do not check comprehension, do not ask whether a term is
familiar before using it, do not offer to explain further, and never expand a gloss into a lesson.
If something genuinely warrants more than a line, say so in one sentence and offer it *after* the
work is delivered, never in the middle of it.

**How to gloss — the owner's stated preference:**

> Inline one-line gloss, keep going.

Name the correct term, define it in a clause right there, continue at full speed. Do not stop the
flow, do not add a teaching section, do not footnote it to the bottom, and do not ask permission
first. One line is genuinely enough — "after reading the answers it makes perfect sense" is the
normal outcome.

**The real failure mode is density, not difficulty.** Every recorded "I don't understand" was
triggered by compressed, jargon-stacked prose, never by a hard idea:

> "reiterate in simpler terms i dont understand"
> "i dont understand this spell it out for me"

Both followed paragraphs that chained several unglossed nouns into one sentence. So: one idea per
sentence, expand the acronym the first time, and prefer a plain sentence over a dense one. Length is
not the enemy — unexplained compression is. If a summary has to choose, choose clear over terse.

## Technology Stack

Three.js r184 (ESM from npm, bundled by Vite) · vanilla JS · lil-gui + stats.js (from `three/addons`,
which three's own package `exports` maps to `examples/jsm/`). Physics: Box3D WASM rigid-body core behind the
`src/physics-engine.js` adapter (FEAT-48) + our own Pacejka tires and spring-damper suspension
(Three.js math primitives). Local dev: `npm run dev` (Vite on :8000).
Deploy: `npm run build` → `dist/` shipped to GitHub Pages by `.github/workflows/deploy.yml` (Pages
Source must be set to "GitHub Actions"). Runtime assets fetched by URL — `assets/models/*.glb` —
are copied into `dist/` by an inline plugin at their existing paths (NOT ES imports; do not convert
to `?url`, that breaks the pure-node gates that read them).

**Do NOT use:** any physics engine OUTSIDE the `physics-engine.js` adapter seam (no direct `b3*`/
engine imports elsewhere — grep-enforceable; FEAT-48 reversed the old blanket physics-lib ban but the
seam is the new hard rule), engine vehicle/wheel-joint abstractions (our Pacejka + struts ARE the
project), dat.GUI, global `<script>` Three.js, Web Workers for physics, OffscreenCanvas, or Euler
angles for body rotation. Fixed-timestep accumulator loop.
(Full rationale + version-verification + sources: `.planning/research/STACK.md`.)

### Import seams (the load-bearing contract)

This is an import-direction contract for the physics stack, not a file inventory — the full map of
all `src/` modules is `.planning/research/LAYOUT.md`.

| Seam | Rule |
|------|------|
| `src/physics-engine.js` | THE adapter — the ONLY module importing the Box3D engine (`vendor/box3d/`). Imports nothing else. Exports the `PhysicsEngine` class, `createPhysicsEngine()` and the `GROUP_*` collision-group constants — plain handles, vectors and bigints, never an engine type. |
| `src/tire.js`, `src/suspension.js` | Pure math, no engine types, no Three.js. Neither imports the other nor `physics-engine.js`. |
| `src/physics.js` | The only consumer that combines tire/suspension forces with engine bodies (`tire.js` + `suspension.js` + `physics-engine.js`). |
| `src/terrain-physics.js` | Heightfield + road-trimesh + prop colliders through an engine instance it is HANDED (constructor argument) — MESH == PHYSICS mirror. Imports nothing from the stack. |
| World owners (`src/main.js`, `src/stage.js`) | May import `createPhysicsEngine` / `GROUP_*` from the adapter to create a world and build its colliders; `src/debris.js` imports `GROUP_DEBRIS` for its bodies' filter. That is the whole allowed surface: names, never engine types. |
| Everything else | Consumes opaque handles / vehicle state; never imports engine types or reaches around `physics.js` into the stack. |

## Conventions

### src/ is the product

`src/` is a shippable, bare-minimum game engine. Keep it that way:

- **No diagnostic plumbing in the frame loop.** Per-frame probes, ground-vs-grade comparisons, and
  one-off bug instrumentation do not belong in `src/`. Diagnostics run *externally* against the
  headless harness in `test/` (replay + rainy-day scripts), not inside the running game.
- **No dead code.** A retired approach gets deleted, not parked behind a "kept for reference" comment.
  Git history and `.planning/` hold the story.
- **Comments keep the story.** BUG-XX / D-NN / CR-NN tags and invariant explainers stay inline —
  they're shipped with `src/` and prevent regressions. Strip the tag only when the code it described
  is gone.

### 3D assets (hand-authored models)

Externally modelled assets (Blender et al.) are saved as **glTF 2.0 Binary** at
`assets/models/<name>.glb`, textures embedded, **no Draco / no KTX2** — the loader is a bare
`GLTFLoader` with no decoder attached. That path is load-bearing: `data/vehicle-models.js` fetches
it as a relative URL and `vite.config.js` copies it to `dist/` at the same path (not an ES import).
Adding a vehicle is data-only — drop the `.glb`, add a `VEHICLE_MODELS` entry. Model forward = −Z,
wheels as separate objects (the loader strips them so the procedural wheels show through), material
names are matched by substring so they must be stable. Third-party models get a line in
`assets/models/CREDITS.md`. Full convention + Blender export settings:
`.planning/research/ASSETS.md`.

**Art style is `.planning/research/ART-STYLE.md` — read it before modelling anything.** Flat colours,
**no textures**, faceted (never smooth-shaded), detail carried as geometry rather than maps,
desaturated nature against saturated man-made objects. `trailer-home-a.glb` is the reference piece.

### UI (the 2D layer)

**UI style is `.planning/research/UI-STYLE.md` — read it before adding or restyling any menu, HUD,
card or prompt.** Two families (System = green, the game as software; Story = blue-titled cards,
the world talking), real-world objects copy the object (the pump face is the reference piece), one
pinned monospace font at a 12 px floor, and a fixed token palette. Never type a hex value that is
not in it.

### Seeds — there is no default seed

A player hits **Random** or types a seed (owner, 2026-11-05). Seed 6 is a **test seed**. It is fine for
reproducing and measuring, but a player will almost never see it. Never describe a seed-6 result as "the
world" or what players get. World-gen calls for the owner sample random seeds. Every world the player did
not pick is random too (owner, 2026-11-06): free roam, the world built behind the menu, `?nomenu=1`. Only
`?seed=` pins one, and the harnesses in `test/` pass `?seed=6` when they want the test seed.

### Diagnostic tools (all live in test/, triggered externally)

- **The main.js smoke (INFRA-07):** `node test/cdp-smoke.mjs [--headed]`, or `npm run test:all -- --browser`
  — boots the real app in Chrome (its own Vite, this checkout), drives every mode transition, and fails on
  any console error. The only gate that covers `main.js`; held back unless `--browser` / `CDP_SMOKE=1`; `test/pad-e2e.mjs` (the FEAT-125 pad contract, own Vite) rides the same flag.
  A failed step (INFRA-21) leaves `wip/smoke/fail-<step>-<time>/` (screenshot.png + state.json: mode, mission, visible HUD text, last 30
  console lines); `SMOKE_FORCE_FAIL=<step>` forces a failure to test it.
- **Road resolution / fold debugging:** `node test/replay.mjs <place-capture.json>` — reports
  gradeY / hit / runKey / arcS / minR at the marked location and checks surface window-invariance.
  (Captures are produced in-game; press the capture key. `RoadSystem.debugSampleAt()` is the read-only
  method behind it.)
- **Physics behaviors** (load transfer, wheel independence, wheel lift, damping, ramp slide):
  `test/assert-m4-*.mjs` — rainy-day manual scripts; each needs a recorded scenario log. Not in
  `npm test`.
- **Refactor identity proof:** `node test/fingerprint-world.mjs --out=a.json [--compare=b.json]` — hashes the network, profiles, junctions, POIs, surface, carve, road tiles, water and props for six windows; run on main and the branch, require PASS.
- **Playtest power bench (PERF-40):** `node test/playtest-bench.mjs [--b=<other checkout>] [--reps=2] [--record]` — plays
  the real game unattended (story mode: a ~5 min road drive with one off-road leg, the map open 30 s, parked 30 s) in
  headless Chrome at the owner's canvas, on three pinned random seeds. It reports per phase: fps, main-thread ms/s by
  bucket, CPU % per Chrome process, and CPU / GPU / DRAM watts with GPU active cycles from `test/lib/ioreport.py` (no
  sudo). Compare GPU load by active cycles (busy % × MHz), never by GPU ms or raw watts; compare main-thread cost by its
  retired instructions (`mainMi`, physics `physMi*`, from `test/lib/threadcounts.py`, no sudo), never by ms/s alone, which
  on this Mac follows the core clock macOS picks (2–5× on the same work). A drive that did not stream
  (≥ 2.5 km at the default 300 s, new chunks) is INVALID, never a number. `--b` alternates A-B-A-B to cancel heat drift; `--record` appends to
  `.planning/perf/history.jsonl` (the health check). About 7 min a session; wants a quiet machine. Not in `npm test`.
  The driver is `src/autopilot.js` (FEAT-293, also the debug panel's Driving AI): pure, state in → controls out, meant to grow into in-game AI cars.
- **Run logger (FEAT-242, DEC-481, DEC-659 — the one diagnostic that ships in `src/`, ON by default):** a story run logs from its go-live
  (tutorial included) with nothing to tick; the debug panel (backtick) → *Run logging (FEAT-242)* → *Run logging* switches it off.
  `src/run-log.js` records the run's events (the start state as rolled, missions with their terms and rank, every damage event with its
  measured force/speed and the threshold it was read against, wear by cause, purchases, every item grant with its SOURCE, fuel, eating,
  sleep, camp, tows, resets, alerts, the exit/run-end state) plus a 1 s route sample, and keeps the log as JSON Lines parts in IndexedDB.
  **The log stays with the save (FEAT-376):** save & exit stores the held lines and downloads NOTHING; the save slot carries the series key
  (`runLog`, `<start>|<seed>`) and a resume appends to that series. ONE file, `autos-run-<seed>-<start>.jsonl`, downloads at the run's END
  (the run-end card's buttons, inside the click: BUG-199) and clears that series. The debug panel's *Save log now* downloads the current
  series on demand and keeps it, so the end file stays whole. A run abandoned without a save or an end (crash, closed tab) stays stored
  under its own key (three newest series kept). Read it with
  `node tools/run-log-summary.mjs <file…>` (several files of one run are stitched by first timestamp; a log that does not start at the
  run's start gets a WARNING); for one event, `grep`/`jq` it.
- **Save from a run log:** `node tools/save-from-log.mjs <log.jsonl> --base=<save.json> --out=<file>` rebuilds the one save slot at the log's end (EXACT/DERIVED/BASE table on stdout); header explains the base.
- **Physics identity proof:** `node test/fingerprint-physics.mjs --out=a.json [--compare=b.json]` — running full-state hash over 900 steps on bumpy ground, round and out-of-round tires.
- **Regression gates (registered in `test/gates.mjs`):** `npm test` runs **only the AFFECTED gates** — those
  whose transitive import closure (computed live by `run-all.mjs`, + each gate's `extraDeps`) intersects
  your `git diff`. So a physics edit runs the physics gates, a prop-slider tweak the prop gates, a
  skybox edit nothing. Keeps the nominal loop fast; heavy road/terrain/water gates run only when you
  touch that code. `npm run test:all` runs the full suite (do this pre-commit / on the desktop —
  see INFRA-01). Preview what a change hits: `node test/run-all.mjs --list [--changed=<paths>]`.
  Add a gate in `test/gates.mjs` (with `subsystem`/`cost`/`desc`/`extraDeps`); `test/` also holds libs
  (`lib/*.mjs`) and rainy-day scripts, which are not gates. Wall-clock assertions are report-only
  (flaky) — real timing budgets live in the PERF-08 profiling harness, not the gates.

### Workers — the no-mirror fence

Every Worker is a real ES module that **imports** the code the main thread runs. Nothing is pasted
into a source string and there is no `SYNC RULE` to keep: worker/main parity is by construction.

- **Terrain:** `src/terrain-worker.js` (a small pool, spun from `src/terrain.js`) builds chunk
  heightmaps with the same `height()` from `src/terrain-height.js` that the main thread's
  `analyticHeight`, `road.js` and the headless gates import. It returns RAW heights — the road and
  stream carves are main-thread blends and never enter the Worker.

**Routing does NOT live in the terrain Worker, and there is no route mirror.** The road workers are real ES modules that **import** the
same `routeEdgeV2` the synchronous path calls, so worker/sync parity is by construction — the
**no-mirror fence**. Two of them, both spun from `src/`:

- `src/road-network-worker.js` (PERF-30) runs the WHOLE build — corridor routing, the BUG-56 plan
  layer, assembly — inside its own private `RoadSystem`; the main thread adopts finished networks
  atomically between frames via `src/road-network-client.js`. It spins its own **nested** pool of
  `src/road-route-worker.js` workers (the `RoadRouteWorker` pool in `src/road-worker.js`) to fan a
  build's route demand across cores (PERF-31 W2.2). The main thread has no route pool of its own.

Gates: `road-worker-parity`
and `network-worker-parity` pin the seams that could still drift (height-field rebuild, params
snapshot, pond-disc reconstruction). Without a Worker at all — headless gates — routing is fully
synchronous, which is the same code path.

## Story Mode

Story mode (roguelike runs, day/sleep clock, par-based mission economy, region unlocking) is **in
active implementation** — the day clock, camping, economy spine (payout/wallet/points), POIs,
dialogue, and the first missions are on main. **Intent and invariants live in
`.planning/story-mode/DESIGN.md`** (cite invariants as `SM-INV-N`). **The roadmap is
`.planning/story-mode/MILESTONES.md`** — prerequisite-ordered milestones with a "Where we are"
build-state section; its rule: don't open a milestone whose `Requires:` aren't met, free-lane work
is always fair game, and tickets are minted into the tracker at milestone entry, not up front.
Read DESIGN.md before any gameplay/mission/progression/sleep/economy work — if an implementation satisfies its ticket but violates an invariant there,
the invariant wins; stop and flag it. Each invariant is also a decision record (§ Decision records below); where
DESIGN.md's prose and a standing record disagree, **the record wins** (owner, 2026-11-13) and DESIGN.md is the stale one. Open design questions listed there are the user's to
answer, not yours. Companion notes **downstream of DESIGN.md** (where they disagree, DESIGN.md wins):
`missions.md` (mission taxonomy + XP/payout scoring + the log-drag main mission), `run-shape.md`
(run/day length, saving), `opening.md` (the firing, the uncle), `items.md` (items catalog —
consumables/tools/parts/cargo/catch, the asset burn-down surface), `cargo.md` (master cargo list —
every carried thing by delivery type, tiered early→late), `pois.md` (planned POI types + roadside
spots with tags; live types are read from `src/poi.js`/`data/offers.js`), `spirits-and-pacts.md` (the spirit
cast — deferred, and carrying flagged conflicts with later rulings), `IDEAS.md` (scratchpad), and
the `design-amendments-*.md` records (provenance only; DESIGN.md carries every decision and wins).

## Workflow

The engine is in **maintenance / polish**; new gameplay lands via the **story-mode roadmap**
(`.planning/story-mode/MILESTONES.md`). Either way, work the lightweight loop — direct edits are
the norm.

- **Capture** bugs/features/ideas as tickets in `.planning/todos/pending/` (frontmatter: `id`, `type`,
  `status`, `severity`). Every ticket uses the sections of `.planning/todos/TEMPLATE.md` in its order —
  Next steps, Summary, Description, Tracker (the acceptance checkboxes), Decisions, Open questions, Links, Files,
  Log (INFRA-09); older tickets are converted when next touched. This tracker is the live source of truth for
  outstanding work. Close a ticket by moving it to `.planning/todos/completed/` with a resolution note.
  **Browse it with `npm run dash`** (`tools/dashboard/`, serves :8010) — filterable list, rendered
  ticket bodies with cross-refs auto-linked, an "open in editor" jump, and a repo-stats page. Its home
  tab is **Lanes** (INFRA-11): the owner's intake box, the owed cards and the lane board. That tab's state is
  one small JSON file per item in the owner's PRIVATE repo (`~/CodeShit/ledorepo/projects/cargame/`: `inbox/`,
  `owed/`, `lanes/`, `answered/`; the file-by-file contract is the comment above `DATA` in
  `tools/dashboard/index.mjs`), which agents read and write with plain file tools. A complex owner call is a
  **deep dive** (INFRA-12): an explainer page in `.planning/dives/<TICKET-ID>-<slug>.html` whose `<dive-q>` tags
  are the answer form (copy `TEMPLATE.html` there; `tools/dashboard/dive.js` does the form), linked from an
  owed card and from its ticket. For tickets it is a
  read-only viewer: it normalises the tracker's drifted `type`/`status` vocabulary for filtering and
  reports the offenders, but never edits a ticket. The frontmatter files stay the source of truth.
  It also **synthesises the story milestones as pseudo-tickets** (`SM-1`…`SM-5`, type `milestone`)
  by parsing the `## SM-N — …` sections of `.planning/story-mode/MILESTONES.md`, so a milestone
  cross-links with the tickets that cite it and its `Requires:` gate is shown up front. They have no
  severity, and their status is derived (shipped / active / planned), not declared.
  Its **Sounds** tab reads FEAT-120's body the same way: every sound effect grouped by source
  (synthesize / record / library / engine bake). ▶ plays the game's own `src/*-audio.js` code. Takes
  in `wip/audio/<slug>/` play inline, and dropping a file onto a card uploads it there.
  A ticket's **lane** (free lane / SM-N / SM-3's halves / engine & world) is likewise read from the ticket tables
  in MILESTONES.md; open features no table lists show under the **unplaced** chip. **MILESTONES.md
  stays the only place they are edited** — nothing is ever written back.
  Classes: `feature` (FEAT-NN) · `bug` (BUG-NN) · `perf` (PERF-NN) · `quality` (QUAL-NN) ·
  `infra` (INFRA-NN) · **`asset` (ASSET-NN, files `asset-*.md`)** — one hand-modelled `.glb` per
  ticket, authored per `.planning/research/ASSETS.md`; each carries a tri/texture budget, real-world
  size, origin + forward convention, and collision metadata, loaded via `src/model-service.js` (FEAT-59).
  Assets come in five roles, stated in the ticket under its title: **POI models** (ASSET-09..21)
  anchor a zone; **lawn furniture** (ASSET-01..08) is scattered *with* a POI so it inherits that
  POI's provenance (on bare ground it reads as litter, not habitation); **camp gear** (ASSET-23..26)
  renders at the player's campsite under items.md's visible-kit rule, sharing one anchor convention
  and fitting the 6 m camp pad; **cargo** (ASSET-27..30) is visible load, real mass, never a scoring
  axis; **road furniture** (ASSET-22, ASSET-31) repeats along the network, placed from road geometry.
  **An asset ticket closes when the `.glb` ships** (owner, 2026-08-24). Getting it into the world is
  a separate, consolidated ticket *per role* — FEAT-71 POI-satellite placement (lawn furniture AND
  yard clutter: one zone solver, different pools) · FEAT-66 camp gear slots · FEAT-72 road furniture
  · FEAT-74 POI pools — so the tracker shows the one system that is actually missing rather than a
  row of finished models held open behind it.
  Do not re-open an asset ticket because nothing places its model, and do not re-tag an asset into
  an existing pool to make it appear.
  Most of `.planning/story-mode/items.md` is **2D art, not models** — only camp gear, bed/dragged
  cargo, and the beacon (a shader) have a world presence.
- **Decision records** (INFRA-10): every standing ruling is one short file, `.planning/decisions/dec-NNN-<slug>.md`
  (`DEC-NNN`). Frontmatter `id`, `status` (`draft` = not yet the owner's: its sources conflict, or its wording is an agent's and awaits approval ·
  `standing` · `superseded`), `decided`, `area`, `governs` (ticket ids, file paths, subsystem words), `supersedes`;
  body **Ruling** · **Why** · **Replaces** · **Source**. The Ruling is the owner's words, or an agent's wording the
  owner approved. **A standing record is frozen**: only its `status:` line ever changes. A change of mind is a NEW
  record with `supersedes:`, and the old one flips to `superseded` (`node tools/dashboard/decisions.check.mjs`
  holds both rules). A record beats DESIGN.md, a ticket and memory when they disagree.
  **Before planning any ticket, read the records that govern what you will touch** —
  `grep -l -e <ticket id> -e <file> -e <subsystem word> .planning/decisions/*.md` — and list every conflict with
  the request BEFORE starting work; a conflict is the owner's call, never yours. A new owner ruling (in chat, on an
  owed card, in a submitted deep dive) becomes a record in the same change that acts on it. The dashboard's
  **Decisions** tab lists the standing ones by area, and a ticket's page lists the records that govern it.
- **Plan** non-trivial / multi-file changes via plan mode (get sign-off before implementing). Skip the
  ceremony for small fixes.
- **Implement directly** with focused edits. The headless harness is the real quality gate: `npm test`
  (the registered gates) + `node test/replay.mjs <capture>` for captured bugs. Prove fixes there rather
  than through heavyweight verify phases.
- **Commit** with conventional messages (`feat(NN)` / `fix(NN)` / `perf(NN)` / `docs`). **On a lane /
  feature branch, commit work in progress at every working step** (`wip(NN): …` is fine) — an uncommitted
  tree is lost work after a crash (owner, 2026-11-02). On resume, uncommitted changes in your worktree are
  yours: commit them, never discard them. Agents are free to commit whenever, on any branch; **a push happens
  only at the owner's command** (owner, 2026-11-13; DEC-092).
- **Parallel lanes** (lanes, ports and the tracker page are in the orchestrator handoff,
  `.planning/handoffs/HANDOFF-2026-10-25-orchestrator.md`): since 2026-11-09 every lane runs as a background
  **subagent of the orchestrator, one task per agent** — a lane agent follows
  `.planning/handoffs/LANE-AGENT-BRIEF.md` (stop when the task is done or blocked; rewrite its
  page handoff; report in ≤ 15 lines), and the orchestrator starts a fresh agent for the next task. The size
  of the owner's owed pile never decides what a lane builds (DEC-194); instead every owed card carries `order`
  (1 = its answer opens the most work) and, when its answer opens follow-on work, `blocks` naming that work.

For a large structured effort, lean on plan mode and stage the work in `.planning/`. The `.planning/`
phase artifacts (`phases/`, `milestones/`, handoffs) are historical record; `.planning/todos/` is the
live tracker.
