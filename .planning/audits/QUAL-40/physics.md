# QUAL-40 audit: physics / vehicle / camera / audio / data

Audited at main `58065451`, read-only. Nothing was run except grep and three small node key-scan scripts.

**Overall shape.** This slice is lean. Every export in the 35 source files and 25 data files has a reader
(a whole-repo scan found none dead), every `RANGER_PARAMS` key but one is read, and the long files are long
because of BUG-/DEC-tagged lore that the project keeps on purpose. Two earlier passes already took the big
cuts: QUAL-37 deleted the 47 physics fallbacks that disagreed with the data, and PERF-57 measured the
allocation and audio-write suspects. What is left is small. The three biggest wins that do NOT touch feel:
(1) the 11-30 audit's leftovers that were approved in kind but never landed (two forwarding accessors, dead
wheel-core fields, comments about a rebuild that no longer exists: PHYS-01, PHYS-05), about 40 lines;
(2) the wheel-spin solve's eight `last*` alias variables in `physics.js` (PHYS-02), about 18 lines of the
hardest function in the repo; (3) the ~80 inline fallback constants that repeat `data/ranger.js`
(PHYS-03), which is a second copy of the tune waiting to go stale. The two largest cuts by line count
(the synth engine drone, the box-truck fallback: PHYS-12, PHYS-13) change what a player hears or sees in
an edge case, so they are listed last and marked YES.

**Coverage, stated plainly.** Read line by line: `physics.js`, `physics-engine.js`, `suspension.js`,
`drivetrain.js`, `tire.js`, `tire-contact.js`, `vehicle.js`, `abs.js`, `traction.js`, `clutch-assist.js`,
`park-brake.js`, `vehicle-state.js`, `auto-drive.js`, `dyno.js`, `camera-boom.js` (comments stripped for the
last twelve). Scanned by export-use, duplicate-name, declaration-list and marker greps, not line by line:
`camera.js`, `camera-orbit.js`, `autopilot.js`, `vehicle-model.js`, the fourteen `*-audio.js`,
`pad-rumble.js`, `exhaust-ir.js`. `data/` was scanned by a key-reader script, not read as prose: it is
content, and content is the owner's.

"Fingerprint" below means `node test/fingerprint-physics.mjs --out=a.json` on main, then
`--compare=a.json` on the branch, PASS required.

---

### PHYS-01: two forwarding accessors with an unused parameter
- kind: delete
- where: src/suspension.js:19-27 (`computeNormalForce`), src/physics.js:64-78 (`getDriveTorque`), callers src/physics.js:1206, 1348, 1567
- what: `computeNormalForce(corner, vehicleState, params)` returns `params._tireFz[corner]` behind a typeof
  guard; `vehicleState` is unused; its one caller already read `params._tireFz[i] || 0` for the same wheel
  99 lines earlier (physics.js:1107). `getDriveTorque(wheelIndex, vehicleState, params)` returns
  `params._driveTorque[wheelIndex] || 0`; `vehicleState` is unused ("kept for signature stability with
  getBrakeTorque", whose signature has since changed); it is exported but imported nowhere. Replace both with
  the array read at the three call sites and delete the functions, their docblocks, and the header line
  that lists `getDriveTorque` as an export.
- saves: ~30 lines (mostly docblock)
- risk: low. The typeof guard and `|| 0` differ only for NaN, which BUG-224's finite check keeps out. Needs the fingerprint (expected identical).
- gameplay/feel: no
- decisions: DEC-075, DEC-076 (import seams: unchanged, fewer names cross them), DEC-089. No conflict.
- evidence: `grep -rn "computeNormalForce" src test` → definition + physics.js:44, 1204, 1206 only.
  `grep -rnE "\bgetDriveTorque\b" src test tools` → physics.js definition and two calls, plus comments.
  Also found by the 11-30 audit (`wip/audit/physics-props.md` §5); not in QUAL-37's tracker, never landed.

### PHYS-02: the wheel-spin solve carries eight alias variables it does not need
- kind: simplify
- where: src/physics.js:1169-1178 (declarations), 1283-1291 (assignments), used through 1343-1432
- what: `lastFn`, `lastSLongPrev`, `lastSLatNew`, `lastLongVelCur`, `lastRelaxDen`, `lastCarcassK`,
  `lastLatVelCur`, `lastFlatDamp` are declared at 0, assigned once from `FnRoad`, `sLongPrev`, `sLatNew`,
  `longVelCur`, `relaxDen`, `tf.dFmagDs`, `latVelCur`, `flatDamp`, and read by the Newton block below. They
  date from when an airborne wheel could reach that block. It cannot any more: both airborne paths
  `continue` (physics.js:1157-1160 and 1323-1330). Move the Newton block inside the grounded `if`
  (or hoist the eight `const`s to wheel scope) and read the originals. Fix the misindented
  `for (let pass …)` body at 1366-1394 in the same edit.
- saves: ~18 lines, and eight names a reader no longer has to map back
- risk: low. Same values, same order of arithmetic. Needs the fingerprint (expected identical).
- gameplay/feel: no
- decisions: DEC-075, DEC-089, DEC-208, DEC-232. No conflict.
- evidence: read of physics.js:1091-1438. `grep -n "last\(Fn\|SLongPrev\|SLatNew\|LongVelCur\|RelaxDen\|CarcassK\|LatVelCur\|FlatDamp\)" src/physics.js`
  shows one assignment each, all inside the grounded branch.

### PHYS-03: ~80 tuned constants are written twice (data/ranger.js and an inline fallback)
- kind: dedupe
- where (distinct keys per file): src/drivetrain.js (42, e.g. `params.finalDrive || 3.73`, `params.clutchMaxTorque ?? 450`),
  src/abs.js (10), src/traction.js (9), src/clutch-assist.js (6), src/suspension.js (7: `|| 0.368`,
  `|| 0.1905`, `|| 0.0166`, `|| 20000`, `|| 0.05`, `|| 1.22`), src/tire.js (7), src/physics.js (2),
  src/vehicle.js (1)
- what: each `params.X ?? N` / `|| N` repeats the number `data/ranger.js` already publishes. Every preset
  spreads `RANGER_PARAMS` and parts only `Object.assign` over it, so the fallback never runs in the game.
  QUAL-37 (2026-12-01) deleted the 47 that DISAGREED with the data and left the ones that agree. They agree
  today; the next retune of `ranger.js` turns each one into a silent second truck for any caller with partial
  params. Three in `tire.js` already disagree and were "left for a decision" in QUAL-37: `frictionCoeff ?? 1.0`
  (data 0.8), `tireSlipVelRef ?? 1.0` / `|| 1.0` (data 0.3333), `tireLoadSensitivity ?? 0` (data 0.12).
  Replace with the bare read. Keep the guards on runtime keys no data file defines (`_brakeScale*`,
  `_springScale*`, `_drivenInertia`, `stowedKg`, `fittedKg`, …) and `gripLoad`'s "absent = feature off"
  defaults if the owner reads them that way.
- saves: 0 lines; removes ~80 duplicated numbers (and the 3 that are already wrong)
- risk: low in the game (bit-identical: full params always). Medium in `test/`: a gate that hand-builds
  params now gets NaN where it got a stock value. QUAL-37's probe found no gate reaching the disagreeing
  ones; the agreeing ones were not probed. Run `test/fallback-probe.mjs` as QUAL-37 did, then `npm run test:all` and the fingerprint.
- gameplay/feel: no
- decisions: DEC-577 (the owner's road-fallback ruling: "delete the fallbacks" after gates run on game
  values), DEC-089. No conflict; this finishes what QUAL-37 started.
- evidence: scratch script over the nine files: every `(params|p).key (||/??) literal` against the value in
  `data/ranger.js` / `engines.js` / `transmissions.js`. Output: 84 distinct (file, key) pairs on keys the data defines; 81 equal, 3 differ
  (the tire.js three). Cross-check: `node test/fallback-scan.mjs src/drivetrain.js src/tire.js …`.

### PHYS-04: the adapter reads engine vectors two ways; one way is dead
- kind: simplify
- where: src/physics-engine.js:367-368, 1106, 1142-1143, 1159, 1161, 1203
- what: eight lines read a Box3D vector as `nv[0] ?? nv.x`, `a[0] ?? a.x`, `q[3] ?? q.w`, `c[0] ?? c.x`.
  The vendored binding types every vector as a tuple (an array of three numbers), and the same file reads
  the same types unhedged everywhere else (`ev.position[0]` at :268, `manifold.normal[0]` at :996,
  `r.point[0]` at :862). The `?? .x` half can never run. Read the index only; `massProperties`' `col()`
  helper (1159) then disappears.
- saves: ~3 lines, ~20 dead sub-expressions on the contact-read path
- risk: none for behaviour (index 0 of a number array is never null/undefined). Fingerprint to confirm.
- gameplay/feel: no
- decisions: DEC-074 (Box3D behind the seam: this is inside the seam). No conflict.
- evidence: `grep -n "b3Vec3\b" vendor/box3d/dist/box3d.d.ts` → `export type b3Vec3 = [ number, number, number ];`
  and `anchorA: b3Vec3`, `b3Body_GetRotation(out: b3Quat, …): b3Quat`. `grep -c "?? [a-zA-Z]\+\.[xyzw]\b" src/physics-engine.js` → 8.

### PHYS-05: leftovers of the retired per-step wheel-core rebuild
- kind: delete
- where: src/physics.js:501, 508; src/physics-engine.js:555-560, 877-887; src/physics-engine.js:534, 1232
- what: (a) `rims.push({ core, x, z, mountY, front, R, m })`: only `core`, `R`, `m` are read; `x`, `z`,
  `mountY`, `front` and the `mountLocal` destructure that feeds them are from when the cores were hulls on
  the chassis. (b) The `_shapeKey` and `contactSphere` docblocks still say `updateWheelRims` rebuilds a core
  hull "whenever its strut has moved ≥ 4 mm (RIM_REBUILD_M; ~55/s per wheel)". Neither name exists in
  `src/`; since BUG-99 a core is its own body and `replaceHullLocal` runs only on a tire swap; line 930 of
  the same file already says "nothing rebuilds shapes per step now". Keep the BUG-60/61 tags and the lesson,
  state the mechanism in the past tense. (c) `isDynamic(handle)` is a public method whose only caller is
  `debugBodies` in the same class: inline `rec.isDynamic`.
- saves: ~10 lines, and two comments that currently misdescribe the running game
- risk: none (dead fields, comments, one inlined read)
- gameplay/feel: no
- decisions: DEC-074. CLAUDE.md "strip the tag only when the code it described is gone": the code is gone, the tags stay. No conflict.
- evidence: `grep -rn "updateWheelRims\|RIM_REBUILD_M" src test` → two comment hits in physics-engine.js and
  test/collider-seam-churn.mjs only. `grep -n "rims\[i\]\.\|\.mountY\|\.front\b" src/physics.js` → only
  `.core`. `grep -rnE "\.isDynamic\b *\(" src test tools` → physics-engine.js:1232 only.
  Also in the 11-30 audit (§3, §6d); never landed.

### PHYS-06: `_specSizeR` repeats two cases of `_specReach`
- kind: dedupe
- where: src/physics-engine.js:40-57 (and :59-76)
- what: both functions carry the same hull loop (max point distance from the origin) and the same cylinder
  formula. `_specSizeR` differs only for a sphere (its radius, ignoring the offset) and in returning
  `undefined` for shapes with no pair test. Replace its body with: sphere → `spec.radius`; cylinder or
  hull → `_specReach(spec)`; else `undefined`.
- saves: ~9 lines
- risk: none: same arithmetic on the same inputs, computed once at shape registration. Fingerprint to confirm.
- gameplay/feel: no (the VALUES are a feel parameter, as the comment warns; they do not change)
- decisions: DEC-074. No conflict.
- evidence: read of both functions; called only from `_register` (:574) and `replaceHullLocal` (:653).

### PHYS-07: suspension.js asks "is there a rotation helper?" six times, and zeroes arrays by hand
- kind: simplify
- where: src/suspension.js:74-76, 89-91, 422-427, 451, 462 (rotation); 359-367, 413-416 (resets)
- what: `typeof params._rotateVector === 'function' ? params._rotateVector(v) : v` is written out five
  times, and `stepSuspensionSubsteps` then builds `const rot = …` (line 451) that is the same test. Take
  `rot` once at the top of each function and use it for `body_down` / `body_up` too. The five
  `if (vehicleState.X) { X[0] = 0; X[1] = 0; X[2] = 0; X[3] = 0 }` lines become `vehicleState.X?.fill(0)`,
  and the four `_hubNormalXZ[n].x = .y = .z = 0` lines become a loop.
- saves: ~12 lines
- risk: none. Same calls in the same order (the helper allocates a fresh vector either way). Fingerprint to confirm.
- gameplay/feel: no
- decisions: DEC-076 (suspension.js stays pure maths, no Three.js: unchanged). No conflict.
- evidence: `grep -n "_rotateVector" src/suspension.js` → 6 code sites. The identity fallback must stay:
  `test/lawn-knock.mjs` calls `getWheelPosition` on params that never stepped (noted in the 11-30 audit).

### PHYS-08: a stability warning about an integrator the tire damper no longer uses
- kind: delete
- where: src/suspension.js:393-400 (and :380)
- what: the once-per-params check warns "tireDamping too high for explicit Euler" above
  `1.5·wheelMass/sdt` (6480 N·s/m). The tire damper has been integrated IMPLICITLY since 2026-10-03
  (`cTire` in the denominator at :660-661), and BUG-140 deliberately raises it to ~5.8 kN·s/m on the bump
  stop. The debug slider tops out at 4000, so the warning cannot fire, and if it did its advice would be
  wrong. Delete that third check. Also `N_check = 4` is a hard-coded copy of `SUSPENSION_SUBSTEPS`: use the
  constant so the two surviving warnings stay true if the substep count moves.
- saves: ~8 lines
- risk: none (console text only)
- gameplay/feel: no
- decisions: DEC-089. No conflict.
- evidence: suspension.js:658-661 (the implicit form); `grep -n "'tireDamping'" src/debug.js` →
  `.add(params, 'tireDamping', 200, 4000, 100)`. `N_check` also flagged by the 11-30 audit (§6a), not landed.

### PHYS-09: the steered-wheel angle and the driven-wheel inertia are each spelled out three times
- kind: dedupe
- where: src/physics.js:889, 943, 1135-1139 (steer); 903, 1347, 1566 (inertia)
- what: `(i < 2 ? (vs.wheelSteerAngles ? vs.wheelSteerAngles[i] : vs.steerAngle) : 0) + toeOffset(i, params)`
  appears in `rockGrip`, Step 1 and Step 3. `wheelInertiaOf(i, params) + (i >= 2 ? (params._drivenInertia ?? 0) : 0)`
  appears in `rockGrip`, the grounded solve and `stepAirborneWheel`, each with a "as the ω solve" comment
  asking the next editor to keep them matched. Two one-line module functions (`wheelSteer(i, vs, params)`,
  `spinInertia(i, params)`) make the match structural.
- saves: ~4 lines; the real gain is that the three sites cannot drift apart
- risk: low. Needs the fingerprint (expected identical).
- gameplay/feel: no
- decisions: DEC-075, DEC-537, DEC-596 (assists read the same steer angle; unchanged). No conflict.
- evidence: `grep -n "wheelSteerAngles ?" src/physics.js`; `grep -n "_drivenInertia ?? 0" src/physics.js` → 3 each.

### PHYS-10: four small audio helpers copied between modules
- kind: dedupe
- where: `live()` at src/contact-audio.js:48, phone-audio.js:32, result-audio.js:32, sample-audio.js:51,
  pump-audio.js:38 (`_live`); `jit` at contact-audio.js:47, result-audio.js:31, sample-audio.js:52;
  the lazy white-noise buffer (`_noise` + `_noiseBuf`) at gearbox-audio.js:26-27, glass-audio.js:28-31,
  heartbeat-audio.js:35-38, pump-audio.js:36-37
- what: "the audio context, if it exists and is running" is one line written five times; the ±% jitter is
  one line written three times; four modules each keep their own cached 0.5–1.0 s white-noise buffer.
  Every one of these files already imports from `engine-audio.js`, which owns the context and
  `whiteNoiseBuffer`. Export `liveContext()` and `jit` there, and one shared `noiseBuffer(ctx)` (1 s; the
  users slice it), and delete the copies. The per-module `enabled &&` stays at the call site.
- saves: ~15 lines; three fewer ~100–190 KB audio buffers
- risk: low, audio only. The dashboard's Sounds tab imports these files raw (no bundler), but it already
  follows their `engine-audio.js` import. The heartbeat's buffer is `CLICK_S` long: check it only reads a
  slice before sharing. Check by ear plus `node test/cdp-smoke.mjs`.
- gameplay/feel: no (same samples of the same noise distribution; each buffer is random at creation today)
- decisions: DEC-571, DEC-609. No conflict.
- evidence: the duplicate-name scan over `src/*-audio.js` (names defined in 2+ files) and the bodies it printed.

### PHYS-11: two inert data fields
- kind: delete
- where: data/ranger.js:52 (`bodyHeight: 1.60`); data/prop-models.js:521 (`mass_kg: 0.35, restitution: 0.75` on the beach ball) and its comment at :513-514
- what: `bodyHeight` is read nowhere (`bodyLength` and `bodyWidth` are). The beach ball's `mass_kg` /
  `restitution` are, by their own comment, "inert until dynamic prop physics exists — carried now so
  nothing is re-plumbed later": config for a system that was then built differently (debris.js takes mass
  from its own tables; DEC-405 gives knockables random weights).
- saves: ~4 lines
- risk: none
- gameplay/feel: no
- decisions: DEC-394, DEC-405, DEC-410 (prop rigid bodies: none reads these keys). No conflict.
- evidence: key-reader script over src/, data/, test/, tools/, index.html: `bodyHeight src=0 test/tools=0`
  (of 399 RANGER_PARAMS keys, the only one); `mass_kg own=3 otherSrcData=0 testTools=0`.
  `data/vehicles.js` restates `bodyHeight: 1.28` for the 240sx; it goes with it.

### PHYS-12: the FEAT-23 synth engine drone still runs under the sampled engine
- kind: delete
- where: src/engine-audio.js:23-24, 30-40 (`lp`, `oscs`, `RPM_MIN`, `F_MIN`, `RECIPE`), 219-240 (graph), 265-281 (per-frame synth branch), header 6-12
- what: both engines in `data/engines.js` (`vulcan30`, `duratec23`) have baked loop sets
  (`assets/audio/engine/manifest-*.json`). The four-oscillator drone is heard only (a) for the moment
  between the first frame and the loops finishing their decode, and (b) if that fetch fails. Its four
  oscillators and filter are started once and never stopped, so the audio thread renders them at gain 0 for
  the whole session. Delete the drone; `master` stays as the mute gate.
- saves: ~55 lines; 4 oscillators + 1 filter off the audio render thread (cost unmeasured, expected small)
- risk: low
- gameplay/feel: **YES** — at first start (and on a failed loop fetch) the engine is silent until the
  loops land, where today the synth drone covers the gap.
- decisions: DEC-571 (owner, 2026-11-30: "engine drone is still based on the old synth sound. drop the row
  since we have the simulated engine below" — said of the Sounds-tab row, and in line with this). DEC-609. No conflict; listed apart because it is audible.
- evidence: `node -e "import('…/data/engines.js').then(m => console.log(Object.keys(m.ENGINES)))"` →
  `['vulcan30', 'duratec23']`; `ls assets/audio/engine/manifest-*` → both. `updateEngineAudio`:
  `if (!enabled || bake) { setT(master.gain, 0, …); return }` (engine-audio.js:263).

### PHYS-13: the box-primitive truck kept as a fallback for a failed model load
- kind: delete
- where: src/vehicle-model.js:47-55, ~291-366 (the box body, glass, bumpers, lamp panels), 910 (`modelActive ? … :`), 941-956 (primitive lamp branch), 1151, 1179
- what: `createVehicleModel` first builds a truck out of ~25 boxes with its own palette and emissive lamp
  panels, then loads `ranger.glb` and hides the boxes. The boxes show for the frames before the model
  arrives and stay if the load fails. The model is a same-origin file shipped in the same deploy as the
  code; if it is missing, every POI model is missing too. Delete the box shell and the `modelActive`
  branches; keep the procedural wheels (they ARE the wheels).
- saves: ~100 lines
- risk: medium. `src/stage.js` (the menu stage) builds a second truck through the same function, and the
  light code has two branches to collapse. Needs `node test/cdp-smoke.mjs` and a look at the menu and a cold load.
- gameplay/feel: **YES** — visual: on a cold load you would see four wheels and no body until the model
  arrives (today: a blue box truck), and on a failed load no body at all.
- decisions: DEC-115 (generators), DEC-373 (bolt-ons on the model). No conflict; the owner's call because it is visible.
- evidence: `grep -n "modelActive\|primitive\|_box(" src/vehicle-model.js`; the header comment at :47-48
  ("The primitives stay as an automatic fallback if the load fails").

---

## Conflicts (dropped for a standing decision or a brief rule)

- **The `240sx` preset in `data/vehicles.js` and the debug panel's "Vehicle (WIP)" dropdown** (~75 lines).
  Its only consumers are `src/debug.js:173` and `test/fallback-scan.mjs`. DEC-043 ships the Ranger only, but
  DEC-563 rules "dev tooling can continue to ship but we can cut it before beta release". Dropped: DEC-563.
- **`PhysicsEngine.addSphere`, `addCylinder`, `counters`** are called only from `test/` (seven gates), and
  with them the sphere branch of `contactSphere` and the sphere/cylinder cases of `_specSpan`. The 11-30
  audit listed them as known; DEC-561 ("keep the test only instruments … there is no dev build right now")
  is the precedent. Dropped: DEC-561.
- **`src/autopilot.js`, `src/auto-drive.js`** (618 lines, the debug panel's Driving AI and the bench
  driver): DEC-563 keeps dev tooling until beta, and CLAUDE.md names the autopilot as meant to grow into
  in-game AI cars. Not audited for cuts.
- **`vendor/box3d/dist/box3d.inline.mjs`, `box3d.mt.mjs`, `box3d.mt.inline.mjs`, `box3d.mt.wasm`** (2.9 MB
  of the 3.9 MB folder) are referenced by nothing in `src`, `test`, `tools`, `vite.config.js`, `index.html`
  or `package.json` (`grep -rln "box3d\.mt\|box3d\.inline"` → no hit); only `box3d.mjs` is imported. The
  brief says never touch vendor/, so this is a note for the owner, not a finding.

## Not worth it (looks bloated, earns its keep)

- **250–350 short-lived objects per physics step** (`qcPlus` lists, `getWheelPosition`, Step 3 `Vector3`s, `computeTireForces`' result object): PERF-57 built the scratch version; fingerprint identical, heap −5 %, **µs/step unchanged** (63–64 µs, GC ≈ 0.05 ms/s for all physics garbage). Its verdict is "not worth it"; DEC-232 is the precedent for dropping exact-but-payoff-free code.
- **Repeated AudioParam writes**: fixed. `setT` (engine-audio.js:52) is on main and used by the engine, tire, wind and ambient updates.
- **`addTerrainMesh` / `addRoadMesh`** (wrappers that only set a group): they keep `GROUP_*` out of `terrain-physics.js`, which by DEC-076 imports nothing from the stack.
- **`_rimsByEngine` WeakMap of Maps** for one chassis: two engines exist at once (the world and FEAT-41's menu stage) and both hand out body handle 1.
- **`contactSphere` walking its own body list, the rock proxies (`proxyFor` / `proxyGround` / `proxyYield`), the split-pass step, rider carry, weld projection**: each is a measured fix with its bug number and gate (BUG-60, BUG-99, FEAT-158, BUG-317, BUG-279, BUG-161). Complex because the physics is.
- **The Newton fallback and the two-pass carcass-damper solve** in the wheel-spin integrator: BUG-167 and capture 1786777538787; removing either changes feel.
- **The first two suspension stability warnings**: no slider can trip them today, but a preset or part edit can; they are 15 lines and re-armed by debug.js:178.
- **`RUNOUT_HARMONIC` and the general-n derivation** in suspension.js for a value that is always 2: the mesh and the physics must share one formula; `test/wheel-runout-mesh.mjs` checks it.
- **`export` on names only tests import** (`dynoCurve`, `dynoScale`, `rumbleMix`, `bentLevel`, `reverseMeshHz`, `lowBeam`, `frontAxleTravel`, …): that is how the pure-node gates reach them. The six with no importer anywhere (`TIRE_DAMP_ENGAGE`, `carcassStiffness`, `engineDragNm`, `GROUP_ALL`, `STINGER_LEVEL`, `BOOM_WALL_MARGIN`, `exhaustKernel`, `SHOP_TOOLS`) cost nothing; drop the keyword only when passing by.
- **`gripLoad`'s `?? 0` / `?? Infinity` defaults** in tire.js: they read as "this optional effect is off", not as a stale copy of a number.
- **`vehicle.js`'s seven module-level setters** (`setLaunchHold`, `setParkLock`, `setThrottleCut`, …): each has a caller in main.js and a DEC (255, 272, 435, 660) behind it.
- **`readWheelCores` and `readRimStrikes` each fetching the four cores' contacts**: 8 WASM calls a step that return n = 0 without a rock; merging them is a fingerprint risk for microseconds.
- **`camera.js`, `camera-orbit.js`, `camera-boom.js`, `vehicle-model.js`'s `syncMeshesToState`**: module scratch throughout, no duplicate helpers found; the 11-30 audit read them line by line and found them clean.
- **`data/` catalogs** (parts, items, offers, prop-models, dialogue, shop-stock): ids that look unread are looked up by string; these are content, not code.

net: about −115 lines with no feel change (PHYS-01, 02, 04–11), plus ~80 duplicated constants removed (PHYS-03); a further −155 lines if the owner accepts the two audible/visible ones (PHYS-12, 13). 0 dependencies.
