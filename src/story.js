// ── Story Mode (FEAT-43) — sandboxed gamemode environment ─────────────────────────────────
//
// Story mode FORKS free roam (DESIGN.md "Game modes", SM-INV-12/13). This module owns the whole
// story-mode lifecycle so future divergences — POIs (next slice), trail-closed barriers (FEAT-28),
// baked per-region parameter states — land HERE and never reach into free roam's frame loop.
//
// What this v1 does:
//   • enter(seed): switch to story mode, (re)seed the world if the seed changed and re-seat the
//     truck at the canonical seed spawn (the region CENTER), lock out debug tooling, surface the
//     Quick Job button. Same deterministic world CONTENT as free roam (SM-INV-12).
//   • Behind a loading screen, PRE-ROUTE the whole region once, then FREEZE THE ROUTER: the play
//     RoadSystem is widened to the region, every connection in it is warmed on the road Worker, the
//     network is registered once at that wide radius, and from then on the frame loop makes no
//     roadSystem.update() calls at all. That is the FEAT-43 perf + correctness win.
//   • Bound the region with a hard circular wall at REGION_RADIUS_M around the spawn.
//
// WHY ROUTING ONLY (owner decision, 2026-07-25 — "Option A"): routing and terrain have inverted
// cost profiles. Routing is expensive to COMPUTE (~20 s cold at a 2.2 km radius, O(R²)) and almost
// free to HOLD (~50 cached centerlines). Terrain is cheap to compute (~5.5 ms/chunk) and ruinous to
// hold — 65×65-vert meshes at ~230 KB each, so a frozen 5×5 km region would pin ~6,200 chunks ≈
// 1.4 GB. So we freeze the expensive-and-window-fragile half and let terrain/props/water/ribbons
// keep streaming around the player exactly as in free roam. They build against the frozen network,
// so the roads are identical everywhere the player drives, and memory stays bounded.
//
// Determinism (SM-INV-12): post-BUG-25 the crossing cull is a pure function of (seed, params,
// region) computed on a static wide graph with a 3072 m margin — proven by the HARD-passing
// graph-cull-radius-invariance + restream-invariance gates. Registering the network once at the
// WIDE radius is therefore a safe superset of what the 320 m play window would ever show: boundary
// edges can only ever keep a real redundant road, never invent or delete one. The one hard
// requirement is that warmBandComplete() reach true BEFORE the freeze, or edges the player drives
// to would have no routed centerline.
//
// Isolation discipline: this module holds NO worldgen and imports nothing. It coordinates the
// existing systems through the `deps` adapter main.js passes in, and carries only story-layer state
// (region geometry + boundary + freeze flag). REGION_RADIUS_M is a story-layer value and is NOT
// a road* param — changing it never re-routes the world.

// The play area. Single tunable: the hard wall sits here, and the router is warmed to
// REGION_RADIUS_M + WARM_MARGIN_M so the network is complete right up to (and just past) the wall.
export const REGION_RADIUS_M = 2500   // m — a 5 km-wide bounded region
const WARM_MARGIN_M = 300             // m — route past the wall so the boundary roads are whole
// THE radius the entry warm routes to. (The bundled route cache that once had to cover it was
// deleted 2026-08-19 — v2 routes the region live behind the loading screen.)
export const REGION_WARM_RADIUS_M = REGION_RADIUS_M + WARM_MARGIN_M

// Story mode locks the debug GUI out (DESIGN.md "Game modes", FEAT-43): a shipped story run has no
// sliders. Held OFF while the mode was a sandbox under construction (owner decision 2026-07-26);
// closed for the alpha (FEAT-407, DEC-810), with its sibling switch, main.js's isTeleportEnabled()
// (free roam only now). Free roam keeps the full panel. Harnesses never go through either gate:
// they seat with window.__teleport and press the panel's buttons through the DOM. ?debug=1 (main.js,
// DEC-045's debug mode) lifts both for a tester's story run.
const DEBUG_LOCKOUT = true

// The reseat/reseed is async: deps.reseat()/applySeed() return promises we await, and this is the
// belt-and-braces ceiling around them. PERF-27 (2026-11-07) removed the 400 ms floor that sat after
// the settle: the center is captured in _beginWarm before the floor ran, and the floor only let the
// post-reseat frame paint before the main-thread region build froze it — off-thread since PERF-30.
const SETTLE_MAX_MS = 20000    // a settle slower than this starts the warm anyway, on the seed's spawn (update)
const WARM_PUMP_MS  = 250      // warmBandComplete() rebuilds a band graph — pump it, don't spin it (the Worker path pumps on its build's promise: pumpWarmNow)
const WARM_MAX_MS   = 180000   // cold uncached seed at this radius can be minutes; still bounded
const HANDOFF_IDLE_MS = 15000   // go-live waits for the terrain ring and the shaders while they get anywhere (loadProgress); this long without, or
const HANDOFF_MAX_MS = 120000   // this long in all, hands over anyway, so a stuck one cannot strand the player [DEFAULT]

export class StorySystem {
  /**
   * @param {object} deps - adapter into main.js (keeps this module free of engine imports):
   *   setGameMode(mode)          — flip window.__setGameMode
   *   isWorldLoaded(seedStr)     — is this seed, under the active world preset, the world standing?
   *   applySeed(seedStr)         — reseed + regenerate the world; resolves when the rebuild settles
   *   clearSpawnOverride()       — drop any free-roam teleport spawn point, so the SEED decides
   *                                where the truck seats and therefore where the region centers
   *   reseat()                   — re-seat the truck at the canonical seed spawn; resolves when seated
   *   setDebugLockout(locked)    — hide + disable the debug GUI while true
   *   hidePauseMenu()            — close the pause menu
   *   setQuickJobVisible(v)      — show/hide the in-mode Quick Job button
   *   setLoading(visible, text)  — the mode-entry loading overlay
   *   isGroundReady()            — true once the visible terrain ring is built + carved and the shaders are compiled (go-live
   *                                holds the loading screen until then; optional ⇒ no hold)
   *   spawnCentre()              — BUG-152: promise of {x,z}, the SEED's spawn point (main.js
   *                                resolveSpawn, memoized) — the region-center source
   *   getVehiclePosition()       — {x,z} of the truck (only checked against the center, post-reseat)
   *   isMissionActive()          — true while a Quick Job is accepted/counting/running
   *   pumpRegionWarm(c, r)       — widen the play RoadSystem to r around c and pump one warm step;
   *                                returns true once every connection is routed AND the network has
   *                                been registered once at that radius (i.e. safe to freeze)
   *   releaseRegion()            — restore the play RoadSystem's normal streaming radius
   *   onRegionLive(c, r)         — FEAT-46: the region is routed and about to be handed over. Place
   *                                POIs here (optional; free roam has none)
   *   onRegionExit()             — FEAT-46: drop the POIs and their pads on the way out (optional)
   *   validateRegion(c, r)       — world-validate report for the warmed region ({playable, …});
   *                                optional ⇒ every seed is accepted (see _checkSeed)
   *   onSeedRejected(seed, rep)  — show the unplayable-seed disclaimer (optional; rep is null when
   *                                the world itself failed to settle — BUG-152)
   */
  constructor (deps) {
    this._d = deps
    this._R = REGION_RADIUS_M
    this._active = false
    // 'idle' | 'settling' | 'warming' | 'rejected' | 'live'. `rejected` is a TERMINAL entry state:
    // the region is built and frozen behind the disclaimer, so "start anyway" costs nothing to
    // honor and typing a new seed just re-enters (the token invalidates this attempt).
    this._handoff = false     // go-live done, loading screen held until the terrain ring settles
    this._phase = 'idle'
    this._seed = null
    this._report = null
    this._nodes = null        // BUG-85: the main piece's node keys — null ⇒ no piece filter
    this._center = null       // {x,z} — region center; captured post-reseat
    this._frozen = false      // true ⇒ the frame loop makes NO road stream/route calls
    this._armed = false       // the wall only clamps once the player has been inside the region
    this._elapsed = 0         // ms in the current phase
    this._pumpAcc = 0         // ms since the last warm pump
    this._token = 0           // invalidates in-flight enter() async work on a re-enter/exit
  }

  isActive () { return this._active }
  /**
   * THE freeze gate the frame loop reads. True ⇒ skip roadSystem.update() entirely.
   * False during entry (the region is still warming) and in free roam.
   */
  isRoutingFrozen () { return this._frozen }
  /**
   * THE gate the frame loop's two road-stream calls read. True in BOTH of the states where the loop
   * must keep its hands off the play RoadSystem:
   *   • 'warming' — pumpRegionWarm has already widened the radius to the region and marked the proto
   *     dirty. A loop update() here would synchronously stream that whole enlarged band on the main
   *     thread, every frame, which is a hard hang (the same trap _spawnWarmActive exists to avoid).
   *   • frozen — the region is registered and must stay registered; an update() would narrow the
   *     network back to a 320 m window around the player and silently undo the freeze.
   */
  isRoadStreamSuspended () { return this._frozen || this._phase === 'warming' || this._phase === 'rejected' }
  /**
   * True while the mode is loading (reseat/reseed settling, or the region routing warm running).
   * The park triggers and prompts gate on it: until the region is live there are no POIs, no
   * network to plan on, and nothing the player can interact with.
   */
  isEntering () { return this._active && (this._phase !== 'live' || this._handoff) }
  /**
   * A deliberate teleport happened (map double-click, free-cam button, Shift+R). Disarm the wall
   * the same way an active Quick Job does: the player ASKED to be somewhere, so don't clamp them
   * back on the next tick. It re-arms the instant they are inside the region again, so this
   * loosens the fence for the jump only — it never turns it off.
   */
  notifyTeleport () { this._armed = false }

  /** Region center + radius — for the 2D map boundary overlay and future POIs / FEAT-28 barriers. */
  region () { return this._center ? { x: this._center.x, z: this._center.z, r: this._R, nodes: this._nodes } : null }

  /**
   * Enter story mode with the given seed. A seed other than the loaded one triggers a full
   * deterministic rebuild; every entry pays a one-time routing warm of the region behind the
   * loading screen. Either way the truck is re-seated at the canonical seed spawn so the region
   * centers there predictably.
   */
  enter (seedStr) {
    const seed = String(seedStr).trim()   // never blank: main.js rolls a random one for it (_resolveSeed) — there is no default seed
    const token = ++this._token
    this._d.setGameMode('story')
    this._d.hidePauseMenu()
    this._d.setDebugLockout(DEBUG_LOCKOUT)

    this._active = true
    this._frozen = false
    this._center = null
    this._nodes = null
    this._elapsed = 0
    this._pumpAcc = 0
    this._armed = false
    this._handoff = false
    this._phase = 'settling'
    this._settleLate = false   // the SETTLE_MAX_MS fallback has fired (update)
    // THE SEED DECIDES WHERE THE WORLD IS BUILT, AND NOTHING ELSE (owner, 2026-08-11).
    //
    // A free-roam teleport leaves a spawn override behind, and main.js's reseat honors it ahead of
    // the seed's own resolveSpawn. The region center is then captured from wherever the truck landed
    // (`_beginWarm` below), so the whole region — every POI, every newspaper customer, the wall —
    // follows the PLAYER rather than the seed. Reproduced: teleport to Larry's, exit to free roam,
    // re-enter the same seed, and Larry's house is gone because the region re-centered on the spot he
    // used to occupy. Dropping the override here is what makes a seed an absolute determinism
    // machine in the live path, which test/world-determinism.mjs asserts headlessly.
    this._d.clearSpawnOverride?.()
    this._d.setLoading(true, 'entering the region…')
    // Quick Job stays hidden until the region is live — it plans on the region network, so before
    // the warm finishes there is quite literally nothing to drive to.
    this._d.setQuickJobVisible(false)

    this._seed = seed          // the disclaimer names the seed that was refused
    const reseed = this._d.applySeed && !this._d.isWorldLoaded(seed)
    // BUG-152: a settle that FAILED used to fall through to the warm with the truck still at the menu
    // world's spawn, and the region was centered there: the right seed's roads with every POI re-sited,
    // so a resumed run's board events (keyed on POI ids) no longer applied and mom's casserole came
    // back. Now applySeed resolves false on a failed rebuild, a failure is retried once and then
    // refused (_settleFailed), and the center is the SEED's spawn, never the truck's pose.
    const settle = () => Promise.resolve(reseed ? this._d.applySeed(seed) : this._d.reseat())
      .then(ok => { if (ok === false) throw new Error('the world rebuild failed'); return this._d.spawnCentre() })
    const current = () => this._token === token && this._phase === 'settling'   // false once superseded
    settle()
      .catch(e => { console.error('[story] world settle failed — retrying once', e); return current() ? settle() : null })
      // (FEAT-68 removed the baked story-region route cache that used to be imported here — the
      // region warm now routes for real on the worker pool, ~2.8 s at 4x throttle.)
      .then(c => { if (current()) this._beginWarm(c) },
            e => { if (current()) this._settleFailed(e) })
  }

  /**
   * Settle done: the truck is seated at the seed's spawn `c`, and `c` IS the region center (the
   * 2026-08-11 ruling at its source — BUG-152). The truck is only checked against it: the seat lifts
   * the body along the road's normal, 0.6 m × sin(grade) — 6 cm at 10 %, 14 cm at the 24 % cap.
   * Further off than 1 m is a seat that did not happen, and a new run would start away from its spawn.
   */
  _beginWarm (c) {
    const p = this._d.getVehiclePosition()
    if (Math.hypot(p.x - c.x, p.z - c.z) > 1)
      console.error('[story] the truck is not at the seed\'s spawn', { truck: p, spawn: c })
    this._center = { x: c.x, z: c.z }
    this._phase = 'warming'
    this._elapsed = 0
    this._pumpAcc = WARM_PUMP_MS   // pump immediately on the next frame
    this._d.setLoading(true, 'building the region…')
  }

  /** PERF-27: the off-thread region build settled — pump on the next frame, not the next WARM_PUMP_MS tick. */
  pumpWarmNow () { this._pumpAcc = WARM_PUMP_MS }

  /**
   * Warm done: is this seed actually playable on the CURRENT router and terrain parameters?
   *
   * Owner ruling 2026-08-27, replacing the earlier deterministic-reseed plan: fail safe and say so —
   * a disclaimer and a prompt for a different seed, and no nine-tile play area. BUG-100 (owner,
   * 2026-11-01): onSeedRejected (main.js) first re-rolls a fresh random seed, up to three times,
   * typed seeds included; the disclaimer is what a fourth refusal gets.
   *
   * The check is HARD FAILURES ONLY (owner): the region has no road at all, or an edge exists that
   * nothing could give a profile to even after workstream C's grade-hard re-route. A SEVERED graph
   * is NOT one any more (BUG-85, owner ruling 2026-10-15): the wall can cut the network into pieces,
   * the spawn's piece is the region's network, and the report's `mainNodes` reaches the planners
   * through region().nodes — the other pieces are stranded, never refused. A steep but
   * solved seed is a playable seed. Node-pin violations do NOT count — those are a bug in our
   * geometry rather than a property of the seed, and blaming the player for our defect would be
   * wrong (see src/world-validate.js, `playable` vs `ok`).
   *
   * It necessarily runs HERE, after the warm, and not when the seed is typed: you have to route the
   * region to know whether it routes. That is the cost of the check being honest.
   */
  _checkSeed () {
    let report = null
    try {
      report = this._d.validateRegion?.(this._center, REGION_RADIUS_M) ?? null
    } catch (e) {
      // A throwing validator must not strand the player on a loading screen. Enter, and say so.
      console.warn('[story] seed validation threw — entering anyway', e)
      this._goLive(); return
    }
    this._nodes = report?.mainNodes ?? null
    if (report?.stranded?.length)
      console.info('[story] stranded pieces (no POIs / missions):',
                   report.stranded.map(q => `${q.km.toFixed(1)} km at ${q.nearest.toFixed(0)} m`).join(', '))
    if (!report || report.playable) { this._goLive(); return }
    this._phase = 'rejected'
    this._report = report
    this._d.setLoading(false)
    this._d.onSeedRejected?.(this._seed, report)
  }

  /**
   * The player chose "start anyway" at the disclaimer. Story mode is a sandbox while it is being
   * built, and going to LOOK at what broke is a legitimate thing to want; the warning has already
   * been shown, so this is an informed choice rather than a silent one.
   */
  acceptRejectedSeed () {
    if (this._phase !== 'rejected' || !this._center) return   // a failed settle has no region to enter
    console.warn('[story] entering a seed the region check rejected —', this._report?.components,
                 'components,', this._report?.condemned?.length ?? 0, 'condemned')
    this._goLive()
  }

  /**
   * BUG-152: the world reported a failed settle twice, so the truck may not be at this
   * seed's spawn and there is no region to center. Refuse the entry the way an unplayable seed is
   * refused: a fresh run re-rolls, a resume gets the seed card (main.js onSeedRejected), and no
   * "start anyway" (that button needs a report).
   */
  _settleFailed (e) {
    console.error('[story] world settle failed — entry refused', e)
    this._phase = 'rejected'
    this._report = null
    this._d.setLoading(false)
    this._d.onSeedRejected?.(this._seed, null)
  }

  /** True while the entry disclaimer is up: entered, warmed, and refused. */
  isSeedRejected () { return this._phase === 'rejected' }

  /**
   * Warm done (or timed out): freeze the router and hand the region to the player.
   * @param {boolean} frozen — false on the degraded paths (settle threw / warm timed out), where the
   *   mode enters with streaming still live so missing roads fill in as the player drives.
   */
  _goLive (frozen = true) {
    this._phase = 'live'
    this._frozen = frozen
    // FEAT-46: POIs are placed HERE — after routing is complete and (normally) frozen. That ordering
    // is what makes the ratified "POIs never influence routing determinism" rule structural rather
    // than merely intended: placement can only ever READ a finished network, never feed it. Still
    // behind the loading screen, because it re-bakes the carve tables of the chunks already built
    // around the spawn so the new pads are actually flattened in them.
    // FEAT-326 PROTOTYPE (slice 10): onRegionLive answers false when the seed, built, has no boss road; the entry is then
    // refused like an unplayable seed (a fresh run re-rolls: main.js onSeedRejected), before any handover.
    if (this._d.onRegionLive?.(this._center, this._R) === false) {
      this._phase = 'rejected'; this._frozen = false; this._report = null
      this._d.setLoading(false)
      this._d.onSeedRejected?.(this._seed, null)
      return
    }
    // Hold the loading screen until the ground under the player is finished. onRegionLive just
    // re-carved the ring for the pads; lifting the screen here handed the player a world with the
    // terrain still streaming in (measured 2026-09-22: 0 chunks and 0 ground colliders for 0.8 s at
    // 1×, 4 s at 4×). The hold also keeps the sim held, so physics catch-up does not compete with
    // the build. update() finishes the handover.
    this._handoff = true
    this._handoffMs = this._handoffIdleMs = 0
    this._handoffAt = null
    this._pumpHandoff(0)
  }

  /** Finish _goLive once the ground is ready — or after HANDOFF_IDLE_MS without progress, so nothing can strand the player. */
  _pumpHandoff (dtMs) {
    this._handoffMs += dtMs
    const ready = !this._d.isGroundReady || this._d.isGroundReady()
    const at = this._d.loadProgress?.()
    this._handoffIdleMs = at === this._handoffAt ? this._handoffIdleMs + dtMs : 0
    this._handoffAt = at
    if (!ready && this._handoffIdleMs < HANDOFF_IDLE_MS && this._handoffMs < HANDOFF_MAX_MS) return
    if (!ready) console.warn('[story] ground or shaders not ready after', Math.round(this._handoffMs), 'ms — handing over anyway')
    this._handoff = false
    this._d.setLoading(false)
    this._d.setQuickJobVisible(true)
  }

  /** Leave story mode: unfreeze + restore streaming, restore debug, free-roam mode, reseat. */
  exit () {
    if (!this._active) return
    this._token++            // abandon any in-flight entry work
    this._active = false
    this._phase = 'idle'
    this._handoff = false
    this._frozen = false
    this._center = null
    this._report = null
    this._nodes = null
    this._d.setLoading(false)
    this._d.setQuickJobVisible(false)
    this._d.onRegionExit?.()  // FEAT-46: drop the POIs + their pads BEFORE the carve re-bakes below
    this._d.releaseRegion()   // back to the 320 m play window BEFORE the loop resumes streaming
    this._d.setDebugLockout(false)
    this._d.setGameMode('freeroam')
    void this._d.reseat()
  }

  /**
   * Per-frame tick (render rate). Drives the entry state machine, then keeps the player inside the
   * boundary — except while a Quick Job is live (the wall is suspended so the job's teleport-to-start
   * and drive aren't clamped) and until the player is actually back inside the region afterwards.
   * @param {number} dtSeconds - wall-clock frame time
   * @param {object} vehicleState - mutated in place at the boundary (position + velocity)
   */
  update (dtSeconds, vehicleState) {
    if (!this._active) return
    const dtMs = dtSeconds * 1000
    this._elapsed += dtMs

    if (this._phase === 'settling') {
      // The promise above is the real signal; this only stops a slow settle holding the warm back (a
      // slow laptop at cpu ×4 takes ~23 s cold to driving). It used to enter on the truck's position,
      // BUG-152's leak again, since the seat may not have run. Now it enters on the seed's spawn:
      // spawnCentre waits out the in-flight seat, so it never races it. Slow is not failed, so this
      // never refuses (orchestrator, 2026-11-08): a re-roll would be just as slow, and it would loop.
      if (this._elapsed > SETTLE_MAX_MS && !this._settleLate) {
        this._settleLate = true
        console.warn('[story] world settle slow — starting the warm on the seed\'s spawn')
        const token = this._token
        const current = () => this._token === token && this._phase === 'settling'
        this._d.spawnCentre().then(c => { if (current()) this._beginWarm(c) },
                                   e => { if (current()) this._settleFailed(e) })
      }
      return
    }

    if (this._phase === 'warming') {
      this._pumpAcc += dtMs
      if (this._pumpAcc < WARM_PUMP_MS) return
      this._pumpAcc = 0
      let done = false
      try {
        done = this._d.pumpRegionWarm(this._center, REGION_WARM_RADIUS_M)
      } catch (e) {
        console.warn('[story] region warm failed — entering unfrozen', e)
        this._goLive(false)
        return
      }
      if (done) { this._checkSeed(); return }
      if (this._elapsed > WARM_MAX_MS) {
        // Don't strand the player on a loading screen. Enter UNFROZEN so the loop keeps streaming
        // and the missing roads fill in as they drive — degraded, but playable and honest.
        console.warn('[story] region warm timed out — entering with streaming still live')
        this._goLive(false)
      }
      return
    }

    if (this._handoff) { this._pumpHandoff(dtMs); return }

    // ── live: the boundary ──────────────────────────────────────────────────────────────────
    // A Quick Job can teleport the truck to a start pin near the wall and expects a free drive —
    // don't fence it. The wall re-arms only after the player is back inside the region.
    if (this._d.isMissionActive && this._d.isMissionActive()) { this._armed = false; return }

    const dx = vehicleState.position.x - this._center.x
    const dz = vehicleState.position.z - this._center.z
    const d = Math.hypot(dx, dz)
    if (d <= this._R) { this._armed = true; return }
    if (!this._armed) return   // outside but not yet armed (returning from a mission) — let them in
    // FEAT-326 PROTOTYPE: past the wall on the boss world's roads (or far out past it, where only they lead) the wall
    // stands aside; main.js's edge fade brings a truck that leaves them back.
    if (d > this._R + 100 || this._d.onStoryRoad?.(vehicleState.position.x, vehicleState.position.z)) return
    // Hard wall: clamp back onto the circle and kill the outward velocity component.
    const nx = dx / d, nz = dz / d
    vehicleState.position.x = this._center.x + nx * this._R
    vehicleState.position.z = this._center.z + nz * this._R
    const vOut = vehicleState.velocity.x * nx + vehicleState.velocity.z * nz
    if (vOut > 0) { vehicleState.velocity.x -= vOut * nx; vehicleState.velocity.z -= vOut * nz }
  }
}
