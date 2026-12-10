# QUAL-40 audit — slice `road`

Scope: `src/road.js` (14 227 lines), `road-mesh.js`, `road-carve.js`, `road-graph.js`, `road-quality.js`, `road-signs.js`,
`road-network-client.js`, `road-network-worker.js`, `road-route-worker.js`, `road-worker.js`, `corridor-router.js`,
`centerline.js`, `alignment.js`, `stream-budget.js`, `stream-priority.js`, `gen-hold.js`, `world-validate.js`, `seed.js`
(20 199 lines in all).

**Shape.** This slice is lean for its size. A mechanical sweep of all 275 `RoadSystem` methods and all 85 exports found
exactly one method with no caller in `src/` that is not a sanctioned diagnostic, no unused dependency, and no
single-implementation interface. The small files (`stream-budget`, `stream-priority`, `gen-hold`, `road-worker`,
`road-route-worker`, `road-graph`, `centerline`) have nothing to cut. What remains is (a) one real main-thread cost that
computes a result that is empty by construction, (b) gate-only and debug-only code that ships inside `src/`, and (c) a few
copies of the same small thing. The three biggest wins: **ROAD-01** (stop re-running the mid-span crossing scan on the main
thread at every network adopt: roughly 4 ms at the play radius and 42 ms at the story radius per adopt, by the code's own
recorded numbers), **ROAD-02** (move the play-area gate's square grid, per-tile km and grade histogram out of
`world-validate.js`, about 60 lines the game never reads), and **ROAD-03** (take the centerline debug viz out of
`RoadSystem`, about 95 lines and the class's only reason to hold a Three.js scene).

Method note: road.js was worked by section banner plus repo-wide symbol counts, not read line by line. The plan layer
(`_v2*`, lines 3080–7860, about 4 800 lines) was checked for dead methods, dead flags and dead branches only; its logic is
owner-ruled world generation and was not judged for "could be simpler".

---

### ROAD-01: the crossing scan re-runs on the main thread at every adopt, for a set that is empty by construction
- kind: perf
- where: src/road.js:2715-2718 (`adoptNetwork` → `_detectJunctions()`), 8129-8226 (the scan), 2544-2607 (`exportNetwork`)
- what: `_detectJunctions` buckets every run segment into 64 m tiles and tests segment pairs to find mid-span crossings,
  then registers a grade flatten per crossing in `_crossingsByRun`. The network Worker already runs it during its build
  (`_streamNetwork`, line 7980), but `exportNetwork` does not ship the result, so `adoptNetwork` runs the whole scan again on
  the main thread, once per adopted network. Since BUG-57 and the BUG-234 X-junction backstop the answer is an empty set
  on shipped worlds (the gate's own header: "compares two empty sets"). Replace: add `crossings: [...this._crossingsByRun]`
  (plain `{arc, nodeY, slope}` records, normally `[]`) to `exportNetwork`, and in `adoptNetwork` set `_crossingsByRun` from
  it and stamp `_junctionsRev = _networkRev` instead of calling `_detectJunctions()`. `crossingList()` (test-only) can keep
  computing lazily for an instance that never built.
- saves: ~0 lines; removes one main-thread scan per adopt. The comment at road.js:8132-8141 records the scan at ~4 ms per
  call in the browser at the 320 m play radius and ~42 ms at story mode's 2800 m region (22 / 91 ms in node). Those are
  the code's FEAT-43 numbers, not re-measured for this audit. It is a spike on the adopt frame, not an average.
- risk: low. Same data, computed by the same function in the Worker; `network-worker-parity` compares the resolved deck
  of an adopted instance against a sync build and would catch a missed field. The sync (no-Worker) path is untouched.
- gameplay/feel: no (one fewer hitch on the frame a new road window lands; nothing else changes)
- decisions: DEC-471 (crossings become X junctions), DEC-495, DEC-068 — no conflict; the flatten stays as the backstop.
- evidence: `grep -n "_detectJunctions()" src/road.js` → 2718 (adopt), 2963, 7980, 8334; `grep -n "crossings\|_crossingsByRun" `
  over lines 2544-2607 → no hit (not exported); test/crossing-classifier.mjs:10-12 and test/graph-topology.mjs:114
  ("zero mid-span crossings is structural now").

### ROAD-02: `world-validate.js` carries the gate's square grid, per-tile km and grade histogram into the game
- kind: delete (move to the gate)
- where: src/world-validate.js:62-63, 104-110 (grid constants and helpers), 233-258 (grade histogram), 260-275 (per-tile
  km), plus the `isDisc ? … : …` square branches at 174-187 and 197-201
- what: `validateArea` supports two area shapes. The game only ever passes a disc (`discArea`, 24 call sites). The square
  3×3 grid (`gridArea`, `STORY_TILE_M`, `STORY_GRID`, `playAreaHalfExtent`, `playAreaStreamRadius`, the `tiles` output) is
  read by one file, `test/play-area.mjs`, and the file's own header calls it "a square the game never builds". The grade
  histogram (a sample every 4 m over every run in the region, two binary searches each) and the rung tallies are
  "REPORT ONLY" and are also printed only by that gate; the game reads `playable`, `components`, `condemned`, `stranded`,
  `mainNodes`, `runs` and `km`. Replace: the gate passes `discArea(playAreaStreamRadius)` or keeps its own square predicate
  and computes its histogram and tile km itself from `road._network`; `validateArea` keeps the checks (pieces, condemned,
  node pin) that must not drift between gate and game.
- saves: ~60 lines out of `src/`, and the histogram pass at every story entry (on the order of 25 000 samples for a
  100 km region; a few ms behind the loading screen, unmeasured).
- risk: low. The gating checks are untouched. The gate's printed report moves, its PASS/FAIL does not.
- gameplay/feel: no
- decisions: DEC-054 (split never refuses, condemned does) — no conflict; that ruling is about the checks that stay.
- evidence: `grep -rn "gridArea\|playAreaStreamRadius\|STORY_TILE_M\|STORY_GRID" src test tools` → only world-validate.js and
  test/play-area.mjs; `grep -rn "\.grade\.over\|\.tiles\b" test/*.mjs test/lib/*.mjs` → only play-area.mjs;
  `grep -n "report\." src/story.js src/main.js` → `stranded`, `runs`, `km`, `components`, `condemned` only (story.js:255,
  main.js:10042-10046).

### ROAD-03: the centerline debug viz lives inside `RoadSystem`
- kind: simplify
- where: src/road.js:1224, 1232-1233, 1240-1247 (`init(scene)`), 1773-1777 (the per-`update` check), 1793-1873
  (`disposeDebugLines`, `buildDebugLines`, `setDebugVisible`), 14221-14227 (`_buildDebugLine2`)
- what: the debug panel's "Show Road Splines" toggle is implemented as three methods, three fields and a scene reference
  on the road system itself, and `update()` tests the flag every frame. It is the only reason `RoadSystem` (which also
  runs headless and inside a Worker) holds a `THREE.Scene` or creates a `THREE.Line`. Everything it reads is already
  public (`_tiles` slices, `_networkCenter`, `_proto.radius`). Replace with one ~30-line function beside the toggle
  (debug.js or main.js) that rebuilds the lines when `routeEpoch()` / the network centre changes while the toggle is on.
  `init(scene)` and its two call sites in main.js go with it.
- saves: ~95 lines out of road.js (about 60 net), one branch per frame, and the scene dependency.
- risk: low. Debug overlay only; no gate reads it.
- gameplay/feel: no (debug toggle looks the same)
- decisions: none govern it (`grep -l "roadViz\|Show Road Splines\|setDebugVisible" .planning/decisions/*.md` → no hit). In line
  with CLAUDE.md "no diagnostic plumbing in the frame loop".
- evidence: `grep -rn "setDebugVisible\|buildDebugLines\|roadSystem\.init(" src test tools` → main.js:901, 909, 3004, 3549 and the
  debug.js toggle; no test hit. map2d.js:15 already documents that its instance is "never init(scene)'d".

### ROAD-04: `debugDumpNearestRun` is a test tool shipped in `src/`
- kind: delete (move to the gate)
- where: src/road.js:8398-8436
- what: a 38-line "BUG-12 fix-dev tool" that dumps a run's points and densely sampled slices. No `src/` code calls it; one
  gate does (`test/ribbon-carve.mjs:112`). It reads only `queryNearest`, `_network` and `_tiles`, so it can be a local
  function in that gate. (`debugSampleAt` is different: capture.js and 16 tests use it and CLAUDE.md names it; keep.)
- saves: ~38 lines
- risk: none. Pure read, one consumer.
- gameplay/feel: no
- decisions: none govern it
- evidence: `grep -rn "debugDumpNearestRun" src test tools` → road.js definition, test/ribbon-carve.mjs (call), a comment in
  test/road-minradius.mjs.

### ROAD-05: `adoptNetwork` copies typed arrays that are already copies
- kind: perf
- where: src/road.js:2660 (`polyCum: Float64Array.from(r.polyCum), clArc: Float64Array.from(r.clArc)`)
- what: `exportNetwork` already hands out fresh copies (road.js:2556-2557, "Typed arrays are COPIES"), and across the
  Worker boundary their buffers are transferred, so the receiver owns them outright. `adoptNetwork` copies both again for
  every run. Replace with `polyCum: r.polyCum, clArc: r.clArc`.
- saves: 2 Float64Array allocations and copies per run per adopt (a few hundred runs; well under a millisecond, unmeasured,
  but it is garbage created on the adopt frame).
- risk: low. Only unsafe if a caller adopts the same export object into two instances and one mutates the arrays; no
  caller does (`grep -rn "adoptNetwork(" src test` → network client, and tests that adopt a fresh export each time).
- gameplay/feel: no
- decisions: none govern it
- evidence: read of road.js:2544-2560 and 2648-2662; road-network-worker.js transfer list (`r.pts.buffer, r.polyCum.buffer,
  r.clArc.buffer`).

### ROAD-06: `roadJunctionFootprints` is a flag nobody can turn off
- kind: delete
- where: src/road-mesh.js:1023 (the `if`), data/ranger.js:602-608 (the key and its comment)
- what: a boolean param gating the whole junction-pad mesh block. It is `true` in data, has no debug slider, and no test
  overrides it. Remove the `if` and the key.
- saves: ~9 lines and one config key
- risk: none
- gameplay/feel: no
- decisions: DEC-068 (pads weld to ribbons) — no conflict; pads are always built today.
- evidence: `grep -rn "roadJunctionFootprints" src data test tools` → road-mesh.js:1023 and data/ranger.js:602, 608 only.

### ROAD-07: the "find the bracket in a monotone arc table" loop is written about 14 times
- kind: dedupe
- where: src/road.js:323-334 (`_polyAtArc`), 484-496 (`_polyAtCum`), 588-593 (`_nearestVertexAtCum`), 755-… (`_interpolateCamber`),
  1142-1183 (`_pointSampler`, `_gradeSampler`), 1201-1211 (`spansOnPolyCum`), plus 9 inline copies inside the class;
  src/world-validate.js:241-248; src/centerline.js:98-104
- what: each site re-types `let lo = 0, hi = n - 1; while (lo + 1 < hi) { const m = (lo + hi) >> 1; if (a[m] <= s) lo = m; else hi = m }`
  and then interpolates. One module-level `_bracket(arr, s)` returning `lo` replaces the loop at every site that uses the
  `lo + 1 < hi` / `<=` form; the interpolation lines stay where they are. `_hintOn`/`_interpArcTable` (the hinted variant)
  is separate and stays.
- saves: ~25 lines; mainly removes the chance of one copy drifting to a different tie rule.
- risk: low. The helper must keep the exact `<=` tie rule so results stay bit-identical; `fingerprint-world` proves it.
- gameplay/feel: no
- decisions: none govern it
- evidence: `grep -cE "while \((lo|a) (\+ 1 )?< (hi|b)( - 1)?\)" src/road.js` → 9 inline, plus the named helpers read at the
  lines above.

### ROAD-08: 115 `?? <default>` fallbacks repeat values that data/ranger.js already defines
- kind: dedupe
- where: src/road.js throughout, e.g. `roadHalfWidth ?? 5` ×30, `tunnelBoreRadius ?? 8` ×13, `roadShoulderWidth ?? 2.5` ×10,
  `roadMaxEmbankmentToe ?? 10` ×10, `roadCarveExtraWidth ?? 3.0` ×8, `roadMergeBand ?? 24` ×7, `roadJunctionBlendLength ?? 30` ×7
- what: every read of a road param carries its own literal default (the `??` operator means "use the right side when the
  left is null or undefined"). All 22 keys checked are defined in data/ranger.js with the same value, so the fallbacks
  never fire in the game; they are a second copy of the defaults that a retune of ranger.js would silently not reach if a
  key were ever missing. Replace with plain reads (`p.roadHalfWidth`). Gates that build a `RoadSystem` spread
  `RANGER_PARAMS`, so they have the keys too.
- saves: 0 lines, ~115 literals; removes a drift surface.
- risk: low to medium. A gate that passes a hand-built partial params object would get `undefined` → NaN. Check with
  `npm run test:all` before landing; keep the fallback wherever a gate turns out to rely on it. One fallback is NOT a
  copy and must stay: `camberRoundM ?? 0` (data value 16; `0` is the documented pre-BUG-277 behaviour that
  test/bank-reversal-census.mjs `--round=0` reads).
- gameplay/feel: no
- decisions: none govern it
- evidence: `grep -oE "(params|_params|\bP|p)\??\.[A-Za-z0-9_]+ \?\? [0-9.]+" src/road.js | wc -l` → 115; each key's data value read
  from data/ranger.js (lines 599-874), all equal except `camberRoundM`.

### ROAD-09: `_storyPinDropped` is a counter nothing reads
- kind: delete
- where: src/road.js:2908
- what: `this._storyPinDropped = (this._storyPinDropped || 0) + 1` inside `addStoryRun`. Written once, read nowhere.
- saves: 1 statement
- risk: none
- gameplay/feel: no
- decisions: DEC-508, DEC-509 (FEAT-326 prototype) — no conflict
- evidence: `grep -rn "_storyPinDropped" src test tools` → the one line.

---

## Conflicts

None dropped for a standing record. One option was considered and NOT recommended:

- **Deleting the mid-span crossing machinery outright** (`_detectJunctions`, `_recordCrossing`, `_addCrossingPair`,
  `_applyMidspanJunctionBlend`, `_clipTunnelSpansAtCrossings`, about 330 lines). On shipped worlds it processes an empty set,
  but DEC-471 describes the X junction as "an assembly backstop where a crossing would otherwise ship", and the flatten is
  what stops a deck step if one ever does slip through. Whether to keep a backstop behind the backstop is the owner's
  call. ROAD-01 takes the cost without touching the behaviour.

## Not worth it

- `export` on symbols only their own file uses (`chaikin`, `profileFeasible`, `ROAD_QUALITY_STRETCH/BLEND`, `ADVISORY_MPH`,
  `runReadings`, `postedMph`, `junctionLegs`, `COMPONENT_REACH_MARGIN_M`): all are called internally; dropping the keyword saves nothing.
- `legacy` flag through `_v2NodeMerges` / `_v2NodeBase`: a live fallback rung ("kept the 18 m one"), counted by the census; removing it changes worlds.
- The 36 per-cache `…Rev !== this._networkRev` guards in road.js: repetitive, but lazy and correct; one eager `_bumpRev()` would touch 5 bump sites and ~30 caches for ~30 lines.
- 26 inline smoothsteps (`t*t*(3-2*t)`) in road.js beside `smooth01` in seed.js: hot-path arithmetic; a shared call risks changing float order for nothing.
- `Heap` in corridor-router.js and `delaunay` in road-graph.js: JavaScript has no built-in heap or triangulation, and a new dependency is worse.
- `djb2` vs `hash32` in seed.js: two string hashes on purpose; each seeds layouts that must stay byte-stable.
- `primitivePose` (centerline.js:134), a one-line wrapper around `primPose`: one line.
- `CenterlineCurve` vs the `CatmullRomCurve3` fallback in `_assignSlice`: both live (the fallback serves off-curve spans, BUG-53).
- `RoadRouteWorker`'s client registry with "one consumer": the network Worker registers one client per main-side instance ('play', 'map'), so the registry is used.
- `perfAdd` buckets in road-mesh.js / road.js / the network client: read by the PERF-34/PERF-40 tooling; no-ops otherwise.
- `debugSampleAt` (road.js:8351): capture.js plus 16 tests, named in CLAUDE.md.
- `roadHalfWidth` stored beside `roadWidth` ("keep in sync"): one slider handler maintains it; folding it is a data-slice question.
- FEAT-326 PROTOTYPE block (road.js:2728-3080): live arc-trial code under DEC-507..509.
- `alignment.js` `toeOffset` / `camberLean` near-twins: 6 lines each, different keys and sign story; merging hides the convention the header explains.
- `stream-budget.js`, `stream-priority.js`, `gen-hold.js`, `road-worker.js`, `road-route-worker.js`, `road-network-client.js`: read in full, nothing to cut.

net: about -230 lines out of `src/` (ROAD-02 ~60, ROAD-03 ~60 net, ROAD-04 ~38, ROAD-06 ~9, ROAD-07 ~25, the rest small), 0 deps, plus one main-thread scan per network adopt (ROAD-01).
