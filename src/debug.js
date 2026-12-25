/**
 * Debug panel for AUTOS.
 *
 * Phase 1: backtick (`) toggle, lateralDampingCoeff, tireStiffness, and tireDamping sliders
 *   (plus a slider that was removed in Phase 2 per D-09).
 * Phase 2 (M2-05, M2-06): Removes fixed-field slider per D-09. Relabels lateralDampingCoeff
 *   as '(unused)' (D-11). Adds 7 new D-08 sliders:
 *   mass, frictionCoeff, brake torque (front/rear), bodyContactStiffness,
 *   bodyContactDamping, corneringStiffness. Adds disabled Logger hint label (D-04).
 * Phase 3 (D-08, D-11, D-12, D-13, D-16): Removes corneringStiffness and lateralDampingCoeff
 *   sliders. Adds Lateral Tire (Pacejka) and Longitudinal Tire (Pacejka) folders with
 *   B/C/D/E sliders. Adds maxHandbrakeTorque slider. Adds Pacejka canvas overlay (300×200 px)
 *   with normalized curve and FL/FR operating-point dots. Extends backtick toggle to sync
 *   canvas visibility. Exports updatePacejkaCurve(vehicleState, params).
 * Phase 4.1 (D-13, D-14): Adds 5 new Suspension sliders (Front Travel, Rear Travel,
 *   Front Body Offset, Rear Body Offset, Bump Stop Stiffness). Adds 4-corner travel-bar
 *   canvas (110×220 px). Extends backtick toggle to sync travel bar. Exports
 *   updateTravelBars(vehicleState, params).
 * QUAL-09: Folds every vehicle-physics control into one top-level 'Vehicle' folder, sub-grouped
 *   into Mass & CG / Drivetrain & Brakes / Tires (Pacejka folded in) / Suspension. Panel root is
 *   now Build · (quality selector) · Vehicle · Terrain · Roads · Logger. Renamed the weightFront
 *   slider 'CG Fwd/Back (front fraction)' → 'CG (front fraction)'. Pure GUI nesting — no params /
 *   physics / main.js change.
 *
 * Uses lil-gui (bundled in three/addons — zero additional dependency).
 */

import { SLOTS, PARTS, partChoices, stockPart } from '../data/parts.js'   // FEAT-222: part selector
import { GUI } from 'three/addons/libs/lil-gui.module.min.js'
import { gripLoad } from './tire.js'
import { VEHICLES } from '../data/vehicles.js'
import { BUILD } from './version.js'
import { runLog } from './run-log.js'   // FEAT-242: the run-logging folder
import { autoDrive } from './auto-drive.js'   // FEAT-293: the driving-AI folder
import { PRESETS } from './autopilot.js'   // FEAT-388: the named drivers the folder offers
import { THROW_PARAMS } from './throw.js'                      // FEAT-61 Phase F: throw feel
import { STARTER_TRIM, STARTER_LAYERS } from './engine-audio.js'   // BUG-294: the starter takes' start trims, tuned by ear
import { BOSS } from './boss-slide.js'   // FEAT-326 PROTOTYPE: the charge's starting values, tuned live
import { PAPER_PARAMS, RR_PARAMS } from './paper-route.js'     // FEAT-61 Phase F: payout + re-plan
import { DAMAGE_PARAMS, TRACKS, TRACK_IDS } from './damage.js' // SM-3: component condition model
import { FREIGHT } from '../data/freight.js'                     // FEAT-96 scaffolding: Load Cargo
import { ENGINES } from '../data/engines.js'                     // engine swap selector
import { fitTransmission } from './drivetrain.js'                 // gearbox swap selector (FEAT-126)
import { HEAD_PARAMS } from './head-cam.js'                       // FEAT-425: the cockpit view's head
import { PAD_PARAMS } from './gamepad.js'                          // FEAT-125: controller feel

// Module-level bindings so updatePacejkaCurve and updateTravelBars (defined at module scope)
// can read them. Assigned inside initDebug(); null until then.
let plotCanvas = null
let plotCtx = null
let travelCanvas = null
let travelCtx = null
let slipCanvas = null
let slipCtx = null

// FEAT-43 / "Game modes" (ratified 2026-07-16): the debug GUI is LOCKED OUT in story mode. While
// locked, the backtick toggle is inert and the panel + its canvases are force-hidden. StorySystem
// flips this via setDebugLockout() on enter/exit. Assigned inside initDebug once the panel exists.
let _debugLockout = false
// BUG-314: the UI size's CSS zoom (FEAT-355), which every <body> child takes — the panel and the lists and tips it adds there.
const _uiZoom = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-zoom')) || 1
let _forceHideDebug = () => {}
export function setDebugLockout (locked) {
  _debugLockout = locked
  if (locked) _forceHideDebug()
}

// QUAL-41 MAIN-04: the World Seed field shows the LOADED world's seed. main.js's applyWorldSeed calls this on every reseed.
// lil-gui's setValue fires onChange, never onFinishChange (the field's reseed hook), so writing it cannot reseed again.
let _seedCtrl = null
export function setDebugSeed (seed) { _seedCtrl?.setValue(String(seed)) }

// PERF-48: lil-gui's .listen() gives each live controller its own requestAnimationFrame loop, and a slider read-out
// rewrites its fill's inline width whenever its value moves: every frame for the tank and the engine temperature.
// Hidden, those writes still dirtied the page's style, so the next style-dependent call in the frame (the cluster's
// ctx.font) paid a whole-document style recalculation for them, ~0.3 ms. So the live controllers listen only while
// the panel shows. They are collected on the first syncDebugLive(), which main.js makes once every folder exists
// (a .listen() added after that would stay live while hidden; none is); the toggles below keep them in step.
let _live = null
const _followPanel = gui => { if (_live) for (const c of _live) c.listen(gui.domElement.style.display !== 'none') }
export function syncDebugLive (gui) {
  _live ??= gui.controllersRecursive().filter(c => c._listening)   // lil-gui's own flag, set by .listen()
  _followPanel(gui)
}

/**
 * Initialize the debug panel. Creates a lil-gui instance, adds physics sliders,
 * registers the backtick toggle listener, and returns the GUI instance.
 *
 * @param {object} params — RANGER_PARAMS reference (NOT a copy). Slider mutations write
 *   directly to this object, which is the same object physics.js reads each step — changes
 *   take effect immediately (M2-06).
 * @returns {GUI} the lil-gui GUI instance
 */
export function initDebug (params, callbacks = {}, options = {}) {
  const gui = new GUI({ title: 'AUTOS Debug' })
  gui.domElement.style.display = 'none'  // hidden by default; backtick reveals it

  // QUAL-04: build marker — confirms which build the browser actually loaded (deploy lag + cache).
  // Read-only text controller at the top of the panel. The value is BUILD (src/version.js), the stamp
  // vite.config.js bakes into the bundle at build time — it reflects the bundle that is actually RUNNING
  // (no manual bump); 'dev' under `npm run dev`. The input is disabled (not editable), so to make the ID easy to SEND we attach
  // click-to-copy on the row: click copies the resolved id to the clipboard and flashes "(copied!)"
  // in the label. Falls back to selecting the text if the Clipboard API is unavailable.
  const buildState = { build: BUILD }
  const buildCtrl = gui.add(buildState, 'build').name('Build').disable()
  buildCtrl.domElement.style.cursor = 'pointer'
  buildCtrl.domElement.title = 'Click to copy build ID'
  buildCtrl.domElement.addEventListener('click', () => {
    const flash = () => { buildCtrl.name('Build (copied!)'); setTimeout(() => buildCtrl.name('Build'), 1200) }
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(buildState.build).then(flash).catch(() => {
        const inp = buildCtrl.domElement.querySelector('input')
        if (inp) { inp.disabled = false; inp.select(); inp.disabled = true }
      })
    } else {
      const inp = buildCtrl.domElement.querySelector('input')
      if (inp) { inp.disabled = false; inp.select(); inp.disabled = true }
    }
  })

  // ── Quality selector (PERF-06) ────────────────────────────────────────────────
  // Top-level master perf tier (supersedes the old Terrain-folder "Draw Distance" dropdown). Each tier
  // bundles terrain ring + road route radius + fog + detail shader PLUS dynamic shadows, prop render
  // radius, and internal render resolution (callbacks.applyQuality in main.js). Default 'Normal' == the
  // current shipped behavior, so this only changes anything when the user picks another tier. Low strips
  // every non-gameplay GPU cost (shadows off, props thinned, fbm off, 720p) for weak machines.
  const _qualityState = { quality: 'Normal' }
  gui.add(_qualityState, 'quality', ['Low', 'Normal', 'High', 'Ultra']).name('Quality').onChange(v => {
    callbacks.applyQuality?.(v)
    // The tier also sets params.terrainDetailScale (Low = 0 kill-switch), so refresh controllers to
    // reflect the new Detail-scale value wherever it is bound in the panel.
    gui.controllersRecursive().forEach(c => c.updateDisplay())
  })

  // ── Vehicle folder (QUAL-09) ──────────────────────────────────────────────────
  // All vehicle-physics controls live here, sub-grouped into Mass & CG / Drivetrain & Brakes /
  // Tires / Suspension, so the panel ROOT stays a short folder list (Vehicle / Terrain / Roads)
  // plus the meta Build marker + Logger hint. The vehicle PRESET selector sits at the folder root;
  // selecting a preset copies it into live params and refreshes every (now-nested) slider via
  // controllersRecursive (which walks subfolders).
  const vehicleFolder = gui.addFolder('Vehicle')
  const vehicleState = { vehicle: 'Ranger' }

  // ── Part selector (FEAT-222, DEC-206) ──────────────────────────────────────────
  // Fits a part exactly as the auto shop does (callbacks.parts.fit — the same PartsSystem path, new
  // condition), then refreshes every slider so the fitted part's values are the baseline to tune from.
  if (callbacks.parts) {
    const selector = vehicleFolder.addFolder('Part selector')
    const GROUPS = {
      'Final drive & differential': ['axle', 'diff'],
      'Engine & intake': ['engine', 'radiator', 'airFilter'],
      'Tires': ['tireFL', 'tireFR', 'tireRL', 'tireRR'],
      'Wheels': ['wheelFL', 'wheelFR', 'wheelRL', 'wheelRR'],
      'Springs & shocks': ['springsFront', 'springsRear', 'dampersFront', 'dampersRear', 'arbFront', 'arbRear', 'lift'],
      'Brakes': ['brakesFront', 'brakesRear'],
      'Lights': ['headlightL', 'headlightR'],
      // From SLOTS' own flags, so a new power mod or bolt-on socket shows here with no edit (owner 2026-12-07: "how would i put a
      // flywheel or cams on with the debug menu parts selector?")
      'Power mods': Object.keys(SLOTS).filter(k => SLOTS[k].mod),
      'Bolt-ons': Object.keys(SLOTS).filter(k => SLOTS[k].bolton),
    }
    for (const [group, sockets] of Object.entries(GROUPS)) {
      const f = selector.addFolder(group)
      for (const socket of sockets) {
        const opts = Object.fromEntries(partChoices(socket).map(id => [PARTS[id].name, id]))
        const state = { part: callbacks.parts.fitted(socket) ?? stockPart(socket) }
        f.add(state, 'part', opts).name(SLOTS[socket].name).onChange(id => {
          callbacks.parts.fit(id, 1, socket)
          gui.controllersRecursive().forEach(c => c.updateDisplay())
        })
      }
      f.close()
    }
    selector.add({ save: () => callbacks.saveTruck() }, 'save').name('Save as winning truck')   // FEAT-205 (owner, 2026-11-15): what a win writes, free roam fits it
    selector.close()
  }
  vehicleFolder.add(vehicleState, 'vehicle', Object.keys(VEHICLES)).name('Vehicle (WIP)').onChange(name => {
    const preset = VEHICLES[name]
    for (const key of Object.keys(preset)) {
      if (!key.startsWith('_')) params[key] = preset[key]
    }
    params._suspStabChecked = false  // re-run stability check with new params
    // Mass and inertia live on the engine body, so a preset has to be pushed there. (Chassis
    // GEOMETRY — hull profile, wheel-core positions — is still the one the body was built with.)
    callbacks.syncChassisMass?.()
    gui.controllersRecursive().forEach(c => c.updateDisplay())
  })

  // ── Controller (FEAT-125) ──────────────────────────────────────────────────────
  // Player-input feel, not vehicle physics — but it sits with the steering it shapes. Read live by
  // gamepad.js (deadzones, curve) and vehicle.js (assist, slew) every frame.
  const padFolder = vehicleFolder.addFolder('Controller (FEAT-125)')
  padFolder.add(PAD_PARAMS, 'steerAssist').name('Steering assist (slip cap, opens in a slide)')   // FEAT-338 (DEC-537)
  padFolder.add(PAD_PARAMS, 'oversteerAssist').name('Oversteer assist (stick = front slip)')
  padFolder.add(PAD_PARAMS, 'oversteerGain', 0, 1, 0.05).name('Oversteer assist strength (× front travel)')   // DEC-585
  padFolder.add(PAD_PARAMS, 'steerSlipFrac', 0.5, 1, 0.05).name('Assist slip at full stick (× best angle)')
  padFolder.add(PAD_PARAMS, 'stickDeadzone', 0, 0.2, 0.02).name('Stick deadzone')
  padFolder.add(PAD_PARAMS, 'triggerDeadzone', 0, 0.2, 0.01).name('Trigger deadzone')
  padFolder.add(PAD_PARAMS, 'steerShape', 0, 1.5, 0.05).name('Steer curve (|x|^(1+k): 0 linear, 1 parabola)')
  padFolder.add(PAD_PARAMS, 'steerSlewRate', 1, 20, 0.5).name('Steer slew (rad/s)')
  padFolder.add(PAD_PARAMS, 'orbitRate', 0.5, 6, 0.1).name('Right-stick orbit rate (rad/s)')
  padFolder.add(PAD_PARAMS, 'orbitHold', 0, 6, 0.25).name('Orbit re-center time (s, 6 = never)')
  padFolder.add(PAD_PARAMS, 'orbitReturnSpeed', 30, 600, 30).name('Orbit re-center speed (deg/s)')
  padFolder.add(PAD_PARAMS, 'scrollRate', 200, 1500, 50).name('Menu scroll speed (px/s)')
  padFolder.add(PAD_PARAMS, 'mapPanRate', 200, 1500, 50).name('Map pan speed (px/s)')
  padFolder.add(PAD_PARAMS, 'mapZoomRate', 0.5, 5, 0.1).name('Map stick zoom rate (e-folds/s)')
  padFolder.add(PAD_PARAMS, 'throwTapMs', 80, 400, 10).name('RB throw tap, max (ms)')
  padFolder.close()

  // ── Cockpit head (FEAT-425) ────────────────────────────────────────────────────
  const headFolder = vehicleFolder.addFolder('Cockpit head (FEAT-425)')
  headFolder.add(HEAD_PARAMS, 'motion', 0, 2, 0.05).name('Head motion (x, 0 = bolted)')
  headFolder.add(HEAD_PARAMS, 'hz', 1.5, 6, 0.1).name('Neck stiffness (Hz, lower = leans more)')
  headFolder.add(HEAD_PARAMS, 'creep', 0, 0.06, 0.005).name('Drift in a long corner (m per g)')
  headFolder.add(HEAD_PARAMS, 'lagMs', 0, 200, 10).name('View behind pitch / roll (ms)')
  headFolder.add(HEAD_PARAMS, 'backYaw', 120, 175, 1).name('Reversing: head turn (deg)')
  headFolder.add(HEAD_PARAMS, 'backLean', 0, 0.3, 0.01).name('Reversing: lean to the middle (m)')
  headFolder.add(HEAD_PARAMS, 'turnHz', 0.5, 3, 0.1).name('Head turn speed (Hz)')
  headFolder.close()

  // ── Mass & CG ──────────────────────────────────────────────────────────────────
  const massCgFolder = vehicleFolder.addFolder('Mass & CG')
  massCgFolder.add(params, 'cgHeight', 0.20, 1.20, 0.01).name('CG Height (m)')
  massCgFolder.add(params, 'weightFront', 0.30, 0.70, 0.01).name('CG (front fraction)')
    .onChange(v => { params.weightRear = +(1 - v).toFixed(4) })
  // D-08: live mutation of RANGER_PARAMS
  massCgFolder.add(params, 'mass', 500, 3000, 10).name('Mass (kg)')
    .onChange(() => callbacks.syncChassisMass?.())   // the engine body keeps its own copy of the mass

  // ── Drivetrain & Brakes ─────────────────────────────────────────────────────────
  // D-08 / D-16: all write directly to RANGER_PARAMS (live mutation).
  const driveFolder = vehicleFolder.addFolder('Drivetrain & Brakes')
  // FEAT-23 engine → torque converter → automatic gearbox → final drive (src/drivetrain.js).
  // Engine swap: copies the whole data/engines.js entry over the flat params (curve, idle, redline,
  // cylinders, fuel-model inputs), the same spread data/ranger.js does at load. The fuel table
  // rebuilds itself on the next step (fuelMapFor keys on those inputs). Gearbox stays the truck's.
  driveFolder.add(params, 'engine', { '3.0 L Vulcan V6': 'vulcan30', '2.3 L Duratec I4': 'duratec23' }).name('Engine')
    .onChange(k => { Object.assign(params, ENGINES[k]); gui.controllersRecursive().forEach(c => c.updateDisplay()) })
  driveFolder.add(params, 'transmission', { '4R44E 4-speed auto': '4r44e', '5R55E 5-speed auto': '5r55e', 'M5OD-R1 5-speed manual': 'm5odr1' }).name('Transmission')
    .onChange(k => {
      fitTransmission(params, window.__vs, k)
      gui.controllersRecursive().forEach(c => c.updateDisplay())
    })
  driveFolder.add(params, 'engineTorqueScale', 0.3, 2.0, 0.05).name('Engine Torque ×')
  driveFolder.add(params, 'engineIdleRPM', 500, 1200, 25).name('Idle RPM')
  driveFolder.add(params, 'engineRedlineRPM', 4000, 7000, 100).name('Redline RPM')
  driveFolder.add(params, 'engineIdleThrottle', 0, 0.15, 0.005).name('Idle Creep')
  driveFolder.add(params, 'engineRpmLag', 0, 0.4, 0.01).name('Rev Lag (s)')
  driveFolder.add(params, 'converterStallTorqueRatio', 1.0, 3.0, 0.05).name('Converter Stall TR')
  driveFolder.add(params, 'converterStallRPM', 1200, 3500, 50).name('Converter Stall RPM')
  driveFolder.add(params, 'converterCouplingSR', 0.7, 0.98, 0.01).name('Converter Couple SR')
  driveFolder.add(params, 'finalDrive', 2.5, 5.5, 0.01).name('Final Drive')
  driveFolder.add(params, 'reverseRatio', 1.5, 4.0, 0.01).name('Reverse Ratio')
  driveFolder.add(params, 'shiftUpRPM', 2500, 6500, 50).name('Upshift RPM')
  // FEAT-126 manual gearbox — read only while the M5OD-R1 (transmissionType 'manual') is fitted.
  const manFolder = driveFolder.addFolder('Manual gearbox (FEAT-126)')
  manFolder.add(params, 'clutchAssist').name('Clutch assistant')
  manFolder.add(params, 'clutchMaxTorque', 150, 900, 10).name('Clutch capacity (N·m)')
  manFolder.add(params, 'engineInertia', 0.05, 0.5, 0.01).name('Engine inertia (kg·m²)')
  manFolder.add(params, 'stallRPM', 200, 800, 10).name('Stall RPM')
  manFolder.add(params, 'manualShiftTime', 0.05, 1.0, 0.01).name('Synchro time (s)')
  manFolder.add(params, 'clutchShiftMax', 0, 0.5, 0.01).name('Shift needs clutch below')
  manFolder.add(params, 'idleGovernorMax', 0, 1, 0.05).name('Idle governor max')
  manFolder.add(params, 'engineBrakeFade', 0.01, 0.5, 0.01).name('Engine-brake fade (pedal)')
  manFolder.add(params, 'assistLaunchRPM', 900, 3000, 50).name('Assist: full bite RPM')
  manFolder.add(params, 'assistLaunchThrottleRPM', 0, 3000, 50).name('Assist: + RPM at WOT')
  manFolder.add(params, 'assistReengageRate', 1, 20, 0.5).name('Assist: re-engage (1/s)')
  manFolder.close()
  // FEAT-124: the light-foot end of the throttle-averaged schedule (floored = the WOT values above/below).
  driveFolder.add(params, 'shiftUpLightRPM', 1500, 4000, 50).name('Upshift RPM (light foot)')
  driveFolder.add(params, 'shiftThrottleTau', 0.2, 5, 0.1).name('Shift throttle avg τ (s)')
  driveFolder.add(params, 'shiftThrottleCurve', 1, 4, 0.1).name('Shift throttle curve (1 = linear)')
  driveFolder.add(params, 'kickdownDelay', 0, 1.5, 0.05).name('Kickdown delay (s)')
  driveFolder.add(params, 'shiftDownRPM', 800, 3500, 50).name('Downshift RPM (cruise)')
  driveFolder.add(params, 'kickdownRPM', 1200, 4000, 50).name('Downshift RPM (WOT kickdown)')
  driveFolder.add(params, 'lockupRPM', 0, 3000, 50).name('Converter lock-up RPM (0 = off)')   // DEC-749
  driveFolder.add(params, 'shiftHysteresis', 200, 2000, 50).name('Shift Hysteresis (RPM)')
  driveFolder.add(params, 'shiftHysteresisLight', 0, 1500, 50).name('Shift Hysteresis, light foot (RPM)')
  driveFolder.add(params, 'shiftHoldTime', 0.1, 1.5, 0.05).name('Shift Hold (s)')
  driveFolder.add(params, 'autoShiftTime', 0, 1.0, 0.01).name('Shift time (s)')
  driveFolder.add(params, 'wheelspinShiftLock').name('Wheelspin Shift-Lock')
  driveFolder.add(params, 'wheelspinThreshold', 1, 20, 0.5).name('Wheelspin Lock (m/s)')

  // FEAT-33 ignition + starter (src/ignition.js). Engine Health is the only one that is NOT a
  // param: it lives on the live vehicleState as the seam for the SM-3 wear model, so the slider
  // pushes it through a callback. Drag it down and the truck takes measurably longer to catch —
  // that is the whole feature, previewable before any wear model exists.
  const ignFolder = driveFolder.addFolder('Ignition & Starter')
  const layerFolder = ignFolder.addFolder('Starter layers (BUG-294)')   // bare bones: the chug loop alone, the rest switched in by ear
  layerFolder.add(STARTER_LAYERS, 'chugs').name('Crank recording (chugs)')
  layerFolder.add(STARTER_LAYERS, 'chugRate').name('Chugs follow crank rpm')
  layerFolder.add(STARTER_LAYERS, 'crankRows').name('Engine-sim crank tick')
  layerFolder.add(STARTER_LAYERS, 'pinion').name('Release click')
  layerFolder.add(STARTER_LAYERS, 'catchTake').name('Catch recording')
  // BUG-294: points in the one starter take (seconds into the 1.75 s recording), then the delay/advance shifts
  ignFolder.add(STARTER_TRIM, 'crankFromS', 0, 1.7, 0.005).name('Take: crank plays from (s)')
  ignFolder.add(STARTER_TRIM, 'loopStartS', 0, 1.7, 0.005).name('Take: crank loop start (s)')
  ignFolder.add(STARTER_TRIM, 'loopEndS', 0.01, 1.75, 0.005).name('Take: crank loop end (s)')
  ignFolder.add(STARTER_TRIM, 'catchFromS', 0, 1.7, 0.005).name('Take: catch plays from (s)')
  ignFolder.add(STARTER_TRIM, 'afterCatchGain', 0, 1, 0.05).name('Starter level after catch (x)')
  ignFolder.add(STARTER_TRIM, 'chugShiftS', -0.06, 0.3, 0.005).name('Starter chug shift (s, + later)')    // BUG-294: delay/advance
  ignFolder.add(STARTER_TRIM, 'catchShiftS', -0.25, 0.3, 0.005).name('Starter catch shift (s, + later)')  // BUG-294: delay/advance
  ignFolder.add(params, 'ignitionCatchTime', 0.05, 2.0, 0.05).name('Catch Time — healthy (s)')
  ignFolder.add(params, 'ignitionCatchTimeWorn', 0.5, 10, 0.25).name('Catch Time — worn (s)')
  // FEAT-120: the start transient (drivetrain.js stepStart).
  ignFolder.add(params, 'ignitionCrankRPM', 100, 700, 10).name('Crank RPM')
  ignFolder.add(params, 'engineStartFlareRPM', 750, 2000, 25).name('Start Flare RPM')
  ignFolder.add(params, 'engineColdFlareRPM', 750, 2000, 25).name('Cold Flare RPM')
  ignFolder.add(params, 'idleColdRPM', 750, 1500, 25).name('Cold Fast Idle (rpm)')
  ignFolder.add(params, 'engineOffDrag', 0, 250, 5).name('Dead-Engine Drag (N·m/1000rpm)')
  ignFolder.add(params, 'engineOffCouplingRPM', 300, 2500, 50).name('Off-Coast Couple RPM')
  ignFolder.add(params, 'engineOffRpmLag', 0.05, 3, 0.05).name('Coast-Down Lag (s)')
  // SM-3 wiring (owner 2026-09-04): the damage model's engine track writes vehicleState.engineHealth
  // every step, so this slider drives THAT track (via the callback), not the field directly — a
  // direct write would be silently overwritten on the next physics step. With damage disabled the
  // track is locked at nominal and the slider is inert (use the Damage panel's enable toggle first).
  const ignState = { engineHealth: 1 }
  ignFolder.add(ignState, 'engineHealth', 0, 1, 0.05).name('Engine Health (1 = fresh)')
    .onChange(v => callbacks.setEngineHealth?.(v))

  // FEAT-50 fuel (src/fuel.js). Vehicle side first (tank, gameplay scale, price, pump rate), then the
  // ENGINE's fuel-model inputs (data/engines.js, spread into params) — moving one rebuilds the rpm ×
  // pedal table on the next step (fuelMapFor compares its inputs). The tank itself is vehicleState
  // run state, so the readout and the two buttons go through callbacks.
  const fuelFolder = driveFolder.addFolder('Fuel (FEAT-50)')
  // The tank level is LIVE and SETTABLE: it follows the burn, and dragging it sets the gallons (clamped
  // to the tank, and to free roam's floor outside story mode). 0 in story mode kills the engine.
  const fuelRead = { get gal () { return callbacks.fuelGal?.() ?? 0 }, set gal (g) { callbacks.setFuelGal?.(g) } }
  fuelFolder.add(fuelRead, 'gal', 0, 40, 0.1).name('Tank (gal)').listen()
  fuelFolder.add({ refill: () => callbacks.setFuelGal?.(Infinity) }, 'refill').name('Refill')
  fuelFolder.add({ drain: () => callbacks.setFuelGal?.(0) }, 'drain').name('Drain to empty')
  fuelFolder.add(params, 'fuelTankGal', 2, 40, 0.5).name('Tank Capacity (gal)')
  fuelFolder.add(params, 'fuelBurnScale', 0, 20, 0.5).name('Burn Scale × (gameplay)')
  fuelFolder.add(params, 'fuelPricePerGal', 0, 3, 0.05).name('Day-1 price ($/gal)')
  fuelFolder.add(params, 'fuelFillGalPerS', 0.2, 5, 0.05).name('Pump Rate (gal/s)')
  fuelFolder.add(params, 'fuelStartFrac', 0, 1, 0.01).name('Story Start Fill')
  fuelFolder.add(params, 'fuelFreeRoamFloorFrac', 0, 0.5, 0.01).name('Free-Roam Floor')
  fuelFolder.add(params, 'fuelLowLightGal', 0, 8, 0.25).name('Low-Fuel Lamp (gal)')
  const mapFolder = fuelFolder.addFolder('Engine Fuel Map')
  mapFolder.add(params, 'etaIndicated', 0.25, 0.45, 0.005).name('Indicated Efficiency η')
  mapFolder.add(params, 'displacementL', 1, 7, 0.01).name('Displacement (L)')
  mapFolder.add(params, 'fmepA', 40, 200, 1).name('Friction MEP a (kPa)')
  mapFolder.add(params, 'fmepB', 0, 40, 0.5).name('Friction MEP b (kPa/krpm)')
  mapFolder.add(params, 'fmepC', 0, 15, 0.25).name('Friction MEP c (kPa/krpm²)')
  mapFolder.add(params, 'accessoryNm', 0, 30, 0.5).name('Accessory Drag (N·m)')
  mapFolder.add(params, 'pumpingK', 0, 1, 0.01).name('Pumping Loss k')
  mapFolder.add(params, 'mapFloor', 0.1, 0.5, 0.01).name('Manifold Floor')
  mapFolder.add(params, 'enrichFrom', 0.5, 1, 0.01).name('Enrichment From (pedal)')
  mapFolder.add(params, 'enrichMax', 0, 0.4, 0.01).name('Enrichment Max')
  mapFolder.add(params, 'dfcoRPM', 800, 2500, 50).name('Decel Fuel Cut RPM')
  mapFolder.close(); fuelFolder.close()
  driveFolder.add(params, 'maxBrakeTorqueFront', 200, 4000, 50).name('Brake Torque Front (N·m)')
  driveFolder.add(params, 'maxBrakeTorqueRear', 200, 4000, 50).name('Brake Torque Rear (N·m)')
  driveFolder.add(params, 'maxHandbrakeTorque', 500, 5000, 100).name('Handbrake Torque (Nm)')
  const absFolder = driveFolder.addFolder('ABS')
  absFolder.add(params, 'abs').name('Anti-lock brakes')
  absFolder.add(params, 'absSlipDump', 0.05, 0.5, 0.01).name('Dump slip (–)')
  absFolder.add(params, 'absDecelHold', 5, 40, 0.5).name('Hold wheel decel (m/s²)')
  absFolder.add(params, 'absAccelHold', 2, 40, 0.5).name('Hold wheel re-accel (m/s²)')
  absFolder.add(params, 'absRefDecel', 5, 20, 0.1).name('Reference decel cap (m/s²)')
  absFolder.add(params, 'absRefMargin', 0, 5, 0.1).name('Reference margin (m/s²)')
  absFolder.add(params, 'absDumpRate', 2, 40, 1).name('Dump rate (1/s)')
  absFolder.add(params, 'absBuildRate', 2, 40, 1).name('Fast re-apply rate (1/s)')
  absFolder.add(params, 'absReapplyFrac', 0, 1, 0.05).name('Fast re-apply to (× lock p)')
  absFolder.add(params, 'absReapplyRate', 0.5, 15, 0.5).name('Stepped re-apply rate (1/s)')
  absFolder.add(params, 'absMinSpeed', 0, 6, 0.1).name('Cut-out speed (m/s)')
  absFolder.close()
  // FEAT-159 traction assists (src/traction.js) — the settings page owns the two toggles too.
  const tracFolder = driveFolder.addFolder('Traction assists')
  tracFolder.add(params, 'throttleAssist').name('Throttle assist')
  tracFolder.add(params, 'tractionControl').name('Traction control')
  tracFolder.add(params, 'taSlip', 0.1, 0.5, 0.01).name('Assist slip target (–)')
  tracFolder.add(params, 'taMaxSpeed', 5, 40, 1).name('Assist ceiling (m/s)')
  tracFolder.add(params, 'tcSlip', 0.05, 0.6, 0.01).name('TC torque-cut slip (–)')
  tracFolder.add(params, 'tcSlipHi', 0.2, 1, 0.01).name('TC one-wheel cut slip (–)')
  tracFolder.add(params, 'tcSplit', 0.2, 5, 0.1).name('TC brake split (m/s)')
  tracFolder.add(params, 'tracYawMargin', 0, 0.5, 0.01).name('Oversteer margin (rad/s)')
  tracFolder.add(params, 'tracGain', 1, 40, 1).name('Cap gain (1/s)')
  tracFolder.close()
  // Body-slam rebound (0 = fully-plastic thud). FEAT-48: lives on the chassis shape's engine
  // material now, so the slider pushes the new value into the engine on change.
  driveFolder.add(params, 'bodyRestitution', 0, 0.6, 0.01).name('Body Bounce (restitution)')
    .onChange(v => { callbacks.setBodyBounce?.(v) })   // hood/cab/bed hulls only — slab and wheel cores stay pinned at 0
  // FEAT-193: the body's side grip (the flank hulls), by surface. Engine materials, so the change is pushed in.
  driveFolder.add(params, 'bodyGripOffroad', 0, 1.5, 0.05).name('Body Grip off-road (μ)').onChange(() => callbacks.setBodyGrip?.())
  driveFolder.add(params, 'bodyGripRoad', 0, 1.5, 0.05).name('Body Grip road (μ)').onChange(() => callbacks.setBodyGrip?.())

  // FEAT-36/FEAT-48: what the throw key (F) launches. 'paper' is the scoring newspaper; 'barrel'
  // and 'rock' spawn dynamic engine debris to drive over (src/debris.js) — the physics test rig.
  const debrisFolder = vehicleFolder.addFolder('Physics Props (FEAT-36)')
  debrisFolder.add(params, 'throwProjectile', ['paper', 'barrel', 'rock']).name('Throw Projectile (F)')
  // FEAT-36 gap 3: a 3-2-1 barrel pyramid on the ground 8 m ahead — the object↔object test rig.
  // Deterministic by construction (no Math.random in the stack path), so the pile it settles
  // into is the same one test/debris-stack.mjs asserts headlessly.
  debrisFolder.add({ stack: () => callbacks.spawnDebrisStack?.() }, 'stack').name('Spawn Barrel Stack')
  debrisFolder.add({ rock: () => callbacks.dropRockInBed?.() }, 'rock').name('Drop Rock in Bed')
  // FEAT-96 scaffolding: strap a freight load into the bed, replacing the one there. Picking a load
  // loads it at its own mass; the slider then re-straps the SAME load at any mass, so "a ton in the
  // bed" is any load + 1000. '— empty —' clears the bed.
  const cargo = { load: '', massKg: 100 }
  const cargoOpts = { '— empty —': '', ...Object.fromEntries(Object.entries(FREIGHT).map(([k, r]) => [r.label, k])) }
  debrisFolder.add(cargo, 'load', cargoOpts).name('Load Cargo').onChange(k => {
    if (k) { cargo.massKg = FREIGHT[k].massKg; massCtl.updateDisplay() }
    callbacks.loadFreight?.(k, cargo.massKg)
  })
  const massCtl = debrisFolder.add(cargo, 'massKg', 5, 1500, 5).name('Cargo Mass (kg)')
    .onFinishChange(v => { if (cargo.load) callbacks.loadFreight?.(cargo.load, v) })
  debrisFolder.add({ clear: () => { window.__bossSlide?.clear(); window.__debris?.clear() } }, 'clear').name('Clear Debris')
  // FEAT-26: a rock slide at the next candidate cut ahead (the rate draw skipped); parked, at the nearest one in 80 m.
  debrisFolder.add({ slide: () => callbacks.rockslideNow?.() }, 'slide').name('Rock Slide Now (FEAT-26)')
  // FEAT-326 PROTOTYPE: 150 oblong rocks closing the road 40 m ahead, 12 charges; F (hold to aim) throws one.
  debrisFolder.add({ boss: () => callbacks.bossSlideNow?.() }, 'boss').name('Boss slide (FEAT-326 proto)')
  debrisFolder.add(BOSS, 'blastK', 500, 20000, 250).name('Charge push K (N·s/m²)')
  debrisFolder.add(BOSS, 'blastR', 1, 10, 0.25).name('Charge reach (m)')
  debrisFolder.add(BOSS, 'directR', 0, 4, 0.1).name('Charge direct hit (m)')
  debrisFolder.add(BOSS, 'cooldownS', 0, 6, 0.5).name('Throw delay (s, DEC-496)')
  debrisFolder.add(BOSS, 'depthM', 1, 4, 0.25).name('Boss slide fill height (m)')
  // Collider wireframes (physics-debug.js) — same toggle the backtick key drives. The checkbox
  // won't visually follow a key toggle (one-way onChange), which is fine for a debug control.
  debrisFolder.add({ wireframes: false }, 'wireframes').name('Collider Wireframes (`)')
    .onChange(v => window.__physWireframes?.setEnabled(v))
  // Rolling resistance + aero drag — coast/top-speed feel
  driveFolder.add(params, 'rollingResistanceCoeff', 0, 0.05, 0.001).name('Rolling Resistance Cr')
  driveFolder.add(params, 'aeroDragArea', 0, 3.0, 0.05).name('Aero Drag Cd·A (m²)')
  driveFolder.add(params, 'engineAudioEnabled').name('Engine Audio')
  driveFolder.add(params, 'engineAudioVolume', 0, 1, 0.05).name('Engine Volume')
  driveFolder.add(params, 'engineAudioDynamics', 0, 1, 0.05).name('Engine Idle Lift')
  driveFolder.add(params, 'engineChaseBrightDb', 0, 30, 1).name('Chase Engine Bright (dB)')
  driveFolder.add(params, 'engineChaseBoomDb', -18, 6, 1).name('Chase Engine Boom (dB)')
  driveFolder.add(params, 'starterAudioLevel', 0, 1, 0.05).name('Starter Volume')
  driveFolder.add(params, 'engineAudioCompRatio', 1, 8, 0.5).name('Engine Compression (ratio)')
  // Tire-slip audio (src/tire-audio.js) — read live every frame, no rebuild needed.
  driveFolder.add(params, 'tireAudioEnabled').name('Tire Audio')
  driveFolder.add(params, 'tireScreechVolume', 0, 1, 0.05).name('Screech Volume')
  driveFolder.add(params, 'tireDirtVolume', 0, 1, 0.05).name('Dirt Volume')
  driveFolder.add(params, 'tireRoadVolume', 0, 1, 0.05).name('Road Noise Volume')
  // Wind audio (src/wind-audio.js) — airspeed only, same live-read treatment.
  driveFolder.add(params, 'windAudioEnabled').name('Wind Audio')
  driveFolder.add(params, 'windVolume', 0, 1, 0.05).name('Wind Volume')
  // FEAT-120 contact one-shots (src/contact-audio.js) — read live every frame.
  driveFolder.add(params, 'contactAudioEnabled').name('Contact Sounds')
  driveFolder.add(params, 'contactVolume', 0, 1, 0.05).name('Bump / Landing Volume')
  // FEAT-120 ambience (src/ambient-audio.js) — read live every frame.
  driveFolder.add(params, 'ambientAudioEnabled').name('Ambient Sounds')
  driveFolder.add(params, 'cricketVolume', 0, 1, 0.05).name('Cricket Volume')
  driveFolder.add(params, 'grassVolume', 0, 1, 0.05).name('Grass Volume')
  driveFolder.add(params, 'resultAudioEnabled').name('Result Card Sounds')
  driveFolder.add(params, 'resultAudioVolume', 0, 1, 0.05).name('Coin / Stinger Volume')
  driveFolder.add(params, 'tunnelReverbEnabled').name('Tunnel Reverb')
  driveFolder.add(params, 'tunnelReverbLevel', 0, 1, 0.05).name('Tunnel Reverb Level')

  // ── Differentials (FEAT-23) ───────────────────────────────────────────────────────
  // Rear diff mode: open / limited-slip / locked (src/drivetrain.js couples the rear wheels).
  // Front differential + a per-axle final-drive slider will join this folder in a later phase.
  const diffFolder = vehicleFolder.addFolder('Differentials')
  diffFolder.add(params, 'rearDiffMode', { Open: 'open', 'Clutch LSD': 'clutch', 'Helical LSD': 'lsd', Locked: 'locked' }).name('Rear Differential')

  // ── Tires ───────────────────────────────────────────────────────────────────────
  // Vertical tire spring (stiffness/damping) + ground friction + the Pacejka force-curve model
  // (D-12, combined-slip in slip-velocity space). Pacejka B/C/D/E define the force curve shape;
  // slip-velocity model params control dynamic response (relaxation length, peak slip velocity,
  // anisotropy). (Phase 1 tireStiffness/Damping kept — lateralDampingCoeff/corneringStiffness
  // removed in Phase 3 per D-08, D-16.)
  const tiresFolder = vehicleFolder.addFolder('Tires')
  tiresFolder.add(params, 'tireStiffness', 100000, 300000, 5000).name('Tire Air Rate (N/m)')
  tiresFolder.add(params, 'tireCarcassStiffness', 50000, 300000, 5000).name('Carcass / Rim Rate (N/m)')
  tiresFolder.add(params, 'tireDamping', 200, 4000, 100).name('Tire Damping (N·s/m)')
  tiresFolder.add(params, 'tireDampingDebris', 50, 4000, 50).name('Rock Damping (N·s/m)')   // BUG-99: tire vs debris only
  tiresFolder.add(params, 'tireStopDampingRatio', 0, 1.5, 0.05).name('On-Stop Tire Damping (ζ)')   // BUG-140: while a strut is on its bump stop
  // Out-of-round tire; 0 = perfectly round. No callback: vehicle-model.js refreshWheelRunout
  // re-bakes the tire MESH on the next frame, so the visible egg matches the contact radius the
  // physics is using.
  tiresFolder.add(params, 'wheelRunout', 0, 0.05, 0.001).name('Runout p-p (m)')

  // ── Alignment ───────────────────────────────────────────────────────────────────
  // Static toe and camber, in DEGREES, mirrored per side by src/alignment.js.
  // toe > 0 = toe-in (leading edges converge); camber < 0 = tops leaning inboard.
  // Live-editable: physics reads params every step and the wheel meshes tilt with them.
  const alignFolder = vehicleFolder.addFolder('Alignment')
  alignFolder.add(params, 'toeFront', -1.0, 1.0, 0.01).name('Toe Front (deg, + = in)')
  alignFolder.add(params, 'toeRear', -1.0, 1.0, 0.01).name('Toe Rear (deg, + = in)')
  alignFolder.add(params, 'camberFront', -5.0, 2.0, 0.05).name('Camber Front (deg, − = neg)')
  alignFolder.add(params, 'camberRear', -5.0, 2.0, 0.05).name('Camber Rear (deg, − = neg)')
  alignFolder.add(params, 'camberThrustCoeff', 0, 2.0, 0.05).name('Camber Thrust (×Fn/rad)')
  tiresFolder.add(params, 'frictionCoeff', 0.1, 1.5, 0.05).name('Friction Coeff')
  tiresFolder.add(params, 'pacejkaB', 5, 20, 0.5).name('B - Stiffness')
  tiresFolder.add(params, 'pacejkaC', 1.0, 1.99, 0.01).name('C - Shape [1.0-1.99]')
  tiresFolder.add(params, 'pacejkaD', 0.5, 2.0, 0.05).name('D - Peak Factor')
  tiresFolder.add(params, 'pacejkaE', -1.0, 1.0, 0.05).name('E - Curvature')
  // FEAT-80 load sensitivity — see tire.js gripLoad(). The readout below the sliders prints the
  // grip-carrying load at static / full-transfer / rated / landing loads so a slider drag is legible.
  const loadFolder = tiresFolder.addFolder('Load Sensitivity (FEAT-80)')
  loadFolder.close()
  const loadRead = { curve: '' }
  const _loadReadout = () => {
    const pts = [params.tireNominalLoad, 2 * params.tireNominalLoad, params.tireRatedLoad, 18000]
    loadRead.curve = pts.map(f => `${(f / 1000).toFixed(1)}→${(gripLoad(f, params) / 1000).toFixed(2)}`).join('  ')
  }
  _loadReadout()
  loadFolder.add(params, 'tireNominalLoad', 1000, 8000, 100).name('Nominal Load (N)').onChange(_loadReadout)
  loadFolder.add(params, 'tireLoadSensitivity', 0, 0.4, 0.01).name('Falloff / nominal').onChange(_loadReadout)
  loadFolder.add(params, 'tireRatedLoad', 4000, 20000, 250).name('Rated Load (N)').onChange(_loadReadout)
  loadFolder.add(params, 'tireOverloadDrop', 0, 1.5, 0.05).name('Overload Drop').onChange(_loadReadout)
  loadFolder.add(loadRead, 'curve').name('Fn→Fg kN').listen().disable()
  // BUG-20: carcass length (L) and slip-vel ref (vRef) are tuned as a COUPLED pair, never
  // independently — moving one alone silently rescales grip. The grip curve depends only on the ratio
  // L/vRef; the stored carcass displacement (slide-to-stop slosh energy) scales with L. So:
  //   • "Carcass Length / Slosh" drives L and moves vRef with it (ratio held) → grip unchanged, only
  //     sloshiness changes (lower = shorter carcass, less slosh, snappier build).
  //   • "Relax:VRef Ratio (grip)" changes L/vRef at fixed L → the grip-character knob.
  const carcass = {
    slosh: params.tireRelaxationLength,                          // = L
    ratio: params.tireRelaxationLength / params.tireSlipVelRef,  // = L/vRef (grip-curve shape)
  }
  const applyCarcass = () => {
    params.tireRelaxationLength = carcass.slosh
    params.tireSlipVelRef       = carcass.slosh / carcass.ratio
  }
  tiresFolder.add(carcass, 'slosh', 0.03, 0.4, 0.005).name('Carcass Length / Slosh').onChange(applyCarcass)
  tiresFolder.add(carcass, 'ratio', 0.15, 0.6, 0.01).name('Relax:VRef Ratio (grip)').onChange(applyCarcass)
  tiresFolder.add(params, 'tireStiffnessLong', 0.3, 2.0, 0.05).name('Stiffness Long ×')
  tiresFolder.add(params, 'tireStiffnessLat', 0.3, 2.0, 0.05).name('Stiffness Lat ×')
  tiresFolder.add(params, 'tireBreakawaySlip', 0.05, 0.5, 0.01).name('Break-away (curve x)')

  // Phase 4 (D-11): Suspension folder — 8 sliders for spring/damper/rest-length/ARB per axle.
  // Ranges per PATTERNS §lil-gui slider range/step convention (2× default within range, D-10 stability).
  // Pass-through to live params is automatic — params is the mutable RANGER_PARAMS reference.
  // wheelMass is intentionally NOT exposed (fixed, CONTEXT.md).
  const suspFolder = vehicleFolder.addFolder('Suspension')
  suspFolder.add(params, 'suspensionStiffnessFront', 10000, 100000, 1000).name('Front Stiffness (N/m)')
  suspFolder.add(params, 'suspensionStiffnessRear',  10000, 100000, 1000).name('Rear Stiffness (N/m)')
  suspFolder.add(params, 'suspensionDampingFront',     500,   8000,  100).name('Front Damping (N·s/m)')
  suspFolder.add(params, 'suspensionDampingRear',      500,   8000,  100).name('Rear Damping (N·s/m)')
  suspFolder.add(params, 'suspensionRestLengthFront',  0.10,  0.40, 0.01).name('Front Rest Length (m)')
  suspFolder.add(params, 'suspensionRestLengthRear',   0.10,  0.40, 0.01).name('Rear Rest Length (m)')
  suspFolder.add(params, 'arbStiffnessFront',             0, 40000,  500).name('Front ARB (N/m)')
  suspFolder.add(params, 'arbStiffnessRear',              0, 40000,  500).name('Rear ARB (N/m)')

  // D-14: Phase 4.1 suspension travel + stop sliders.
  // DROOP_STOP_STIFFNESS is deliberately NOT exposed per CONTEXT.md (fixed constant, no slider).
  suspFolder.add(params, 'suspensionTravelFront',     0.05,  0.40,   0.01).name('Front Travel (m)')
  suspFolder.add(params, 'suspensionTravelRear',      0.05,  0.40,   0.01).name('Rear Travel (m)')
  suspFolder.add(params, 'suspensionBodyOffsetFront', -0.10, 0.10,   0.005).name('Front Body Offset (m)')
  suspFolder.add(params, 'suspensionBodyOffsetRear',  -0.10, 0.10,   0.005).name('Rear Body Offset (m)')
  suspFolder.add(params, 'bumpStopStiffness',         10000, 500000, 5000).name('Bump Stop Stiffness (N/m)')
  suspFolder.add(params, 'bumpStopProgressiveM',      0.01, 0.30, 0.005).name('Bump Stop Pack Dist (m)')   // rate ×(1+(x/x0)²), capped 8×
  suspFolder.add(params, 'bumpStopDamping',           0, 30000, 500).name('Bump Stop Damping (N·s/m)')
  suspFolder.add(params, 'wheelFootprint').name('Tire contact (cylinder)')

  // ── SM-3 damage panel ──────────────────────────────────────────────────────────────────────────
  // Two jobs, both authoring conveniences, neither shipped to the player (the player-facing surface
  // is the diagnostic screen, FEAT-34):
  //   1. Disable damage — does NOT freeze components where they are. It restores/degrades every
  //      track to the nominal used-vehicle condition and locks it there (owner, 2026-08-19), so a
  //      debug session always starts from the same known truck.
  //   2. Poke one component by ±5 / ±25 percentage points, so any condition is reachable in seconds
  //      instead of having to drive to it.
  const dmgFolder = vehicleFolder.addFolder('Damage (SM-3)')
  const _damage = () => (typeof window !== 'undefined' ? window.__damage : null)

  dmgFolder.add(DAMAGE_PARAMS, 'enabled').name('Damage Enabled')
  dmgFolder.add(DAMAGE_PARAMS, 'nominalCondition', 0, 1, 0.05).name('Nominal (disabled) %')
  // The diagnostic text readout (condition + wear rate, raw wear signals, impact log). It used to
  // own the V key; FEAT-90 gave V to the player's damage screen and parked this here.
  const _readoutToggle = { on: false }
  dmgFolder.add(_readoutToggle, 'on').name('Diagnostic Readout').onChange((v) => {
    callbacks.damageHUD?.toggle(v)
  })

  const _pick = { track: TRACK_IDS[0], condition: 1 }
  const _trackOptions = {}
  for (const id of TRACK_IDS) _trackOptions[TRACKS[id].label] = id

  const _readout = dmgFolder.add(_pick, 'condition', 0, 1).name('Condition').listen().disable()
  const _sync = () => { const d = _damage(); if (d) _pick.condition = d.get(_pick.track) }
  dmgFolder.add(_pick, 'track', _trackOptions).name('Component').onChange(_sync)

  const _poke = (delta) => () => {
    const d = _damage(); if (!d) return
    d.adjust(_pick.track, delta)
    d.publish(params)     // effects apply immediately — no need to wait for the next wear step
    _sync()
  }
  dmgFolder.add({ f: _poke(-0.25) }, 'f').name('−25%')
  dmgFolder.add({ f: _poke(-0.05) }, 'f').name('−5%')
  dmgFolder.add({ f: _poke(+0.05) }, 'f').name('+5%')
  dmgFolder.add({ f: _poke(+0.25) }, 'f').name('+25%')
  dmgFolder.add({ f: () => { const d = _damage(); if (d) { d.setAll(1); d.publish(params); _sync() } } }, 'f').name('Restore All')
  // A puncture is state, not condition, so "Restore All" alone would leave a flat tire flat.
  dmgFolder.add({ f: () => { const d = _damage(); if (!d) return
    for (let i = 0; i < 4; i++) d.replaceTire(i); d.publish(params); _sync() } }, 'f').name('Fit 4 New Tires')
  // SM-3 play-testing the spare and the plug kit: pop the first tire still holding air, as a real
  // puncture does (the bang and the alert come off `popped`).
  dmgFolder.add({ f: () => { const d = _damage(); const i = d ? d.flat.indexOf(false) : -1; if (i < 0) return
    d.flat[i] = true; d.popped.push(i); d.publish(params); _sync() } }, 'f').name('Puncture a Tire')
  // BUG-160: the order a corner fails in — a road rim strike pinch-flats the inflated tire, and the wheel
  // under air yields only this many times past its flat-tire yield.
  dmgFolder.add(DAMAGE_PARAMS, 'rimPinchRoadMult', 4, 60, 1).name('Rim pinch pops tire (x wheel load)')
  dmgFolder.add(DAMAGE_PARAMS, 'rimInflatedMult', 1, 4, 0.1).name('Wheel yield under air (x)')
  dmgFolder.add(DAMAGE_PARAMS, 'wheelBumpEnergyMult', 1, 4, 0.1).name('Wheel bends at x spring energy')   // BUG-160
  void _readout

  // ── Engine temperature (FEAT-51) ──────────────────────────────────────────────────────────────
  // Live readout + the knobs. Poke the Radiator component above to move the cooling capacity.
  const tempFolder = dmgFolder.addFolder('Engine Temp (FEAT-51)')
  const _temp = { get c () { return _damage()?.engineTempC ?? 0 }, set c (_) {} }
  tempFolder.add(_temp, 'c', 20, 130).name('Engine °C').listen().disable()
  tempFolder.add(params, 'engineWarmMass', 40000, 300000, 1000).name('Warm-up mass (J/°C, game clock)')
  tempFolder.add(params, 'engineThermalMass', 100000, 1500000, 10000).name('Hot mass (J/°C, real time)')
  tempFolder.add(params, 'radiatorRatedW', 40000, 250000, 1000).name('Radiator rated (W @ 50%)')
  tempFolder.add(params, 'radiatorDeadFrac', 0, 0.3, 0.005).name('Dead radiator (x rated)')
  tempFolder.add(params, 'engineIdlePowerW', 0, 20000, 250).name('Idle fuel power (W)')
  tempFolder.add(DAMAGE_PARAMS, 'overheatDerate', 0, 0.1, 0.005).name('Power loss / °C over')
  tempFolder.add(DAMAGE_PARAMS, 'durOverheat', 100, 10000, 50).name('Overheat wear (°C·s to dead)')

  // ── Wear speed, per class ────────────────────────────────────────────────────────────────────
  // 1 = the calibrated rate in DAMAGE_PARAMS. Live, because every one of these rates has in
  // practice been set by driving and judging, and a code edit + reload per guess is the slow way
  // to do that. Watch the %/min column in the Diagnostic Readout while dialing. Anything that settles
  // should be folded back into the dur* constant it scales (see the note in damage.js).
  // `wheel` has no continuous wear source — wheels are damaged by impacts only — so that one
  // scales how hard impacts hit the wheels rather than a rate.
  const wearFolder = dmgFolder.addFolder('Wear Speed (x calibrated)')
  for (const k of ['tire', 'brake', 'spring', 'damper', 'wheel', 'engine', 'filter', 'oil']) {
    wearFolder.add(DAMAGE_PARAMS.wearScale, k, 0, 10, 0.1).name(k)
  }

  // ── Front springs, the two curves that are per-axle ──────────────────────────────────────────
  // wearScale.spring above moves BOTH axles together, so it cannot express the asymmetry these
  // four numbers exist for (owner, 2026-09-14: "reduce front spring damage from both collisions
  // and over travel"). Live for the same reason the wear rates are: the reduction is a feel call,
  // and a reload per guess is the slow way to make it. See DAMAGE_PARAMS for what each one means.
  const frontSpringFolder = dmgFolder.addFolder('Front Springs (per-axle curves)')
  frontSpringFolder.add(DAMAGE_PARAMS, 'springForceFloorFront', 0, 60000, 500).name('bump: no-harm floor (N)')
  frontSpringFolder.add(DAMAGE_PARAMS, 'springBumpRefNFront', 15000, 150000, 500).name('bump: 3% hit (N)')
  frontSpringFolder.add(DAMAGE_PARAMS.impactSpringFront, 'd10', 0, 0.2, 0.005).name('crash: dmg at 10 mph')
  frontSpringFolder.add(DAMAGE_PARAMS.impactSpringFront, 'd60', 0, 1, 0.01).name('crash: dmg at 60 mph')

  // The rear has the same four knobs, and the same reason to be live: the owner tuned it by feel
  // too (2026-09-21, "rear springs should suffer 20% less damage").
  const rearSpringFolder = dmgFolder.addFolder('Rear Springs (per-axle curves)')
  rearSpringFolder.add(DAMAGE_PARAMS, 'springForceFloorRear', 0, 60000, 500).name('bump: no-harm floor (N)')
  rearSpringFolder.add(DAMAGE_PARAMS, 'springBumpRefNRear', 8000, 150000, 500).name('bump: 3% hit (N)')
  rearSpringFolder.add(DAMAGE_PARAMS.impactSpringRear, 'd10', 0, 0.2, 0.005).name('crash: dmg at 10 mph')
  rearSpringFolder.add(DAMAGE_PARAMS.impactSpringRear, 'd60', 0, 1, 0.01).name('crash: dmg at 60 mph')
  wearFolder.close()

  // Phase 6 (TERR-06): Terrain folder — amplitude tuning + ramp visibility toggle.
  // rampEnabled toggle calls the setRampVisible callback (passed via initDebug second arg)
  // to keep rampMesh.visible in sync; also guards RAMP_TRIS loops in queryContacts.
  //
  // Phase 7 (TERR-06 / SEED-04): World Seed text field + Coarse/Fine/Regional sub-folders.
  //
  // BUG-31 FULL FIX — "Terrain Amplitude" is now a WORLD-SCALE MACRO over the coarse + fine LAYER
  // amplitudes, not the visual-only Y-rescale it used to drive (that param is deleted).
  //   Why this is byte-equivalent to the old Y-scale AND honest to the router:
  //   terrain height = coarseHeight + fineHeight·regionalModulator (terrain.js:192-231). coarseHeight
  //   and fineHeight are EXACTLY LINEAR in coarseAmplitude / fineAmplitude (the ridge+pow shaping acts
  //   on the raw noise BEFORE the amplitude multiply; the modulator depends on neither). So scaling
  //   BOTH layer amplitudes by k scales the final height by k — the same geometry the old Y-scale
  //   produced — but through params the road router ALREADY prices (coarseAmplitude feeds coarseHeight),
  //   and the routing worker ALREADY ships (init). Result: taller mountains RE-ROUTE (switchbacks,
  //   grade caps respected) with ZERO router or worker changes. The router
  //   only prices the coarse layer, so scaling fineAmplitude alters visual detail but never routes.
  //
  //   STALE-BASE contract: the macro is INCREMENTAL. It stores the last-applied k (_worldScale.lastK)
  //   and on each change multiplies the CURRENT coarse/fine amplitudes by k/lastK. So if the user nudges
  //   the raw Coarse/Fine Amplitude sliders in between, the macro simply scales from whatever those
  //   values are now — no stale captured baseline, always internally consistent. The raw sliders'
  //   displays are refreshed after each macro step (updateDisplay).
  //
  //   Fires callbacks.rebuildTerrainFull → debouncedRebuildFull (main.js: reinitWorker + new RoadSystem
  //   + _importSessionRoutes + rebuildAllChunksFromWorker + truck re-seat) — the same
  //   full-rebuild path the coarse/fine/regional shape sliders use.
  const terrainFolder = gui.addFolder('Terrain')
  let _coarseAmpCtrl = null, _fineAmpCtrl = null   // assigned when the sub-folder sliders are built below
  const _worldScale = { k: 1, lastK: 1 }
  terrainFolder.add(_worldScale, 'k', 0, 3.0, 0.05).name('Terrain Amplitude (world scale)').onChange(v => {
    const k = v <= 0 ? 1e-3 : v            // avoid collapsing amplitudes to 0 (unrecoverable ratio)
    const r = k / _worldScale.lastK
    params.coarseAmplitude *= r
    params.fineAmplitude   *= r
    _worldScale.lastK = k
    if (_coarseAmpCtrl) _coarseAmpCtrl.updateDisplay()
    if (_fineAmpCtrl) _fineAmpCtrl.updateDisplay()
    callbacks.rebuildTerrainFull?.()
  })
  terrainFolder.add(params, 'rampEnabled').name('Ramp Visible').onChange(v => {
    callbacks.setRampVisible?.(v)
  })

  // World Seed text field (D-13 / SEED-04) — lil-gui renders a plain <input type="text">
  // automatically when the property value is a string. Initialized from the ACTIVE seed
  // (options.initialSeed, the seed main.js booted on: ?seed= or a random one) so the field never misreports the
  // loaded world (CR-01). Uses onFinishChange (not onChange) so the terrain only regenerates
  // once the user commits the seed by pressing Return (or blurring), not on every keystroke.
  // QUAL-41 MAIN-04: every reseed (a story run, a re-roll, free roam, the menu world, a scenario) rewrites it through
  // setDebugSeed, so it keeps naming the loaded world after boot too.
  const _seedState = { seed: options.initialSeed ?? '' }
  _seedCtrl = terrainFolder.add(_seedState, 'seed').name('World Seed').onFinishChange(v => {
    callbacks.changeSeed?.(v)
  })

  // ── Coarse Layer sub-folder (ridged-multifractal — TERR-01, D-08 ranges) ────────────────
  // All sliders fire rebuildTerrainFull (Path B) — shape changes require Worker re-init.
  const coarseFolder = terrainFolder.addFolder('Coarse Layer')
  _coarseAmpCtrl = coarseFolder.add(params, 'coarseAmplitude', 50, 500, 10).name('Amplitude (m)').onChange(() => {
    callbacks.rebuildTerrainFull?.()
  })
  // Coarse frequency exposed in cycles per kilometer (friendlier than the raw 1/m param).
  // Display value = coarseFreq * 1000; converted back to the 1/m value the height math uses.
  // Default 0.5 /km == 0.0005 /m == 2 km wavelength. Higher = rougher (more, tighter features).
  const _coarseFreqKm = { freq: params.coarseFreq * 1000 }
  coarseFolder.add(_coarseFreqKm, 'freq', 0.1, 1.0, 0.05).name('Frequency (1/km)').onChange(v => {
    params.coarseFreq = v / 1000
    callbacks.rebuildTerrainFull?.()
  })
  coarseFolder.add(params, 'coarseOctaves', 1, 6, 1).name('Octaves').onChange(() => {
    callbacks.rebuildTerrainFull?.()
  })
  coarseFolder.add(params, 'ridgeSharpness', 1.0, 4.0, 0.1).name('Ridge Sharpness').onChange(() => {
    callbacks.rebuildTerrainFull?.()
  })

  // ── Fine Layer sub-folder (FBM suspension texture — TERR-02, D-10) ────────────────────
  const fineFolder = terrainFolder.addFolder('Fine Layer')
  _fineAmpCtrl = fineFolder.add(params, 'fineAmplitude', 0, 10, 0.1).name('Amplitude (m)').onChange(() => {
    callbacks.rebuildTerrainFull?.()
  })
  fineFolder.add(params, 'fineFreq', 0.01, 0.2, 0.005).name('Frequency (1/m)').onChange(() => {
    callbacks.rebuildTerrainFull?.()
  })

  // ── Regional Modulator sub-folder (valley/hillside roughness — TERR-03) ──────────────
  const regionalFolder = terrainFolder.addFolder('Regional Modulator')
  regionalFolder.add(params, 'regionalStrength', 0, 2, 0.05).name('Strength (0=uniform, 1=full)').onChange(() => {
    callbacks.rebuildTerrainFull?.()
  })
  regionalFolder.add(params, 'regionalScale', 250, 2500, 50).name('Scale (m)').onChange(() => {
    callbacks.rebuildTerrainFull?.()
  })

  // ── Terrain Look (FEAT-05) — alpine biome palette + procedural fbm detail ──────
  // Two kinds of control:
  //  • Palette + biome thresholds are written per-vertex (CPU) → recolor live via
  //    callbacks.rebuildTerrain() (Path A — re-runs _writeChunkVertexColors on existing chunks).
  //  • Detail (mottle/bump/scale) are shader uniforms → callbacks.setTerrainUniform(name, value)
  //    updates the shared terrain + road materials live, no rebuild.
  // terrainDetailScale=0 is the PERF-05 GPU kill-switch (disables all per-pixel fbm).
  const lookFolder = terrainFolder.addFolder('Terrain Look (alpine)')
  const _recolor = () => { callbacks.rebuildTerrain?.() }
  const _setU = (n, v) => { callbacks.setTerrainUniform?.(n, v) }
  lookFolder.addColor(params, 'terrainGrassColor').name('Fertile color').onChange(_recolor)
  lookFolder.addColor(params, 'terrainMeadowColor').name('Meadow color').onChange(_recolor)
  lookFolder.addColor(params, 'terrainDirtColor').name('Dirt color').onChange(_recolor)
  lookFolder.addColor(params, 'terrainRockColor').name('Rock color').onChange(_recolor)
  lookFolder.add(params, 'terrainGrassSlopeMax', 0.05, 0.40, 0.01).name('Grass slope max').onChange(_recolor)
  // Meadow (relative elevation): basins below the local mean greenify; radius sets the valley scale.
  lookFolder.add(params, 'terrainRelRadius', 10, 120, 5).name('Meadow radius (m)').onChange(_recolor)
  lookFolder.add(params, 'terrainMeadowRelLo', -30, 0, 1).name('Meadow full at (m)').onChange(_recolor)
  lookFolder.add(params, 'terrainMeadowRelHi', -15, 2, 0.5).name('Meadow start at (m)').onChange(_recolor)
  lookFolder.add(params, 'terrainKnollRelLo', 0, 15, 0.5).name('Knoll rock from (m)').onChange(_recolor)
  lookFolder.add(params, 'terrainKnollRelHi', 0, 30, 0.5).name('Knoll rock full at (m)').onChange(_recolor)
  lookFolder.add(params, 'terrainKnollRock', 0, 1, 0.05).name('Knoll rock share').onChange(_recolor)
  lookFolder.add(params, 'terrainTreelineLo', 0, 200, 5).name('Treeline low (m)').onChange(v => { _setU('uTreeLo', v); _recolor() })
  lookFolder.add(params, 'terrainTreelineHi', 0, 300, 5).name('Treeline high (m)').onChange(v => { _setU('uTreeHi', v); _recolor() })
  lookFolder.add(params, 'terrainDetailScale', 0, 1, 0.05).name('Detail scale (0=off)').onChange(v => _setU('uDetailScale', v))
  lookFolder.add(params, 'terrainNoiseScale', 0.02, 0.50, 0.01).name('Noise scale (1/m)').onChange(v => _setU('uNoiseScale', v))
  lookFolder.add(params, 'terrainMottleStrength', 0, 0.6, 0.02).name('Mottle strength').onChange(v => _setU('uMottle', v))
  lookFolder.add(params, 'terrainBumpStrength', 0, 2.0, 0.05).name('Rock bump strength').onChange(v => _setU('uBump', v))
  lookFolder.add(params, 'roadShoulderBump', 0, 2.0, 0.05).name('Shoulder bump').onChange(v => _setU('uShoulderBump', v))
  // FEAT-84: surface texture blend — live uniforms, no rebuild. Tile sizes are meters/repeat and
  // land in the uSurfScale vec3 (repeats/m) through the same callback (name → component).
  // QUAL-32: sun shine on the ground — 0 = matte (default), 1 = three's old default sheen.
  const _shine = { v: 0 }
  lookFolder.add(_shine, 'v', 0, 1, 0.05).name('Sun shine (terrain)').onChange(v => { const t = window.__terrain && window.__terrain(); if (t && t._material) { t._material.specular.setScalar(v * 0.067); t._material.shininess = 4 + v * 26 } })
  lookFolder.add(params, 'terrainTexEnabled').name('Surface textures (A/B)').onChange(v => _setU('uSurfOn', v ? 1 : 0))
  lookFolder.add(params, 'terrainTexNormal', 0, 2.0, 0.05).name('Surface relief').onChange(v => _setU('uSurfNormal', v))
  lookFolder.add(params, 'terrainTexAlbedoGrass', 0, 1.0, 0.05).name('Albedo: grass').onChange(v => _setU('uSurfAlbW.x', v))
  lookFolder.add(params, 'terrainTexAlbedoDirt', 0, 1.0, 0.05).name('Albedo: dirt').onChange(v => _setU('uSurfAlbW.y', v))
  lookFolder.add(params, 'terrainTexAlbedoRock', 0, 1.0, 0.05).name('Albedo: rock + cut faces').onChange(v => _setU('uSurfAlbW.z', v))
  lookFolder.add(params, 'terrainRockSparsity', 0.5, 10, 0.1).name('Rock sparsity (γ)').onChange(v => _setU('uRockSparsity', v))
  lookFolder.add(params, 'terrainDirtRockFloor', 0, 0.3, 0.01).name('Dirt rock floor').onChange(v => _setU('uDirtRockFloor', v))
  lookFolder.add(params, 'terrainDirtPebbleGrey', 0, 1, 0.05).name('Dirt pebbles gray').onChange(v => _setU('uDirtPebbleGrey', v))
  lookFolder.addColor(params, 'terrainRockGapGreen').name('Under-rock green (key)').onChange(_recolor)
  lookFolder.add(params, 'terrainUnderRockGreen', 0, 1, 0.05).name('Under-rock green amount').onChange(v => _setU('uUnderRockGreen', v))
  lookFolder.add(params, 'terrainBiomeDither', 0, 1, 0.05).name('Biome dither').onChange(v => _setU('uBiomeDither.x', v))
  lookFolder.add(params, 'terrainBiomeDitherFreq', 0.02, 0.5, 0.01).name('Biome dither freq (1/m)').onChange(v => _setU('uBiomeDither.y', v))
  // FEAT-383: the driveway's edge dither lives on its own material (terrain.js driveMaterial), not the shared uniforms.
  const _driveEdge = () => window.__terrain?.()?.driveEdge?.value
  lookFolder.add(params, 'driveEdgeBand', 0, 1.5, 0.05).name('Driveway edge dither (m)').onChange(v => { const e = _driveEdge(); if (e) e.x = v })
  lookFolder.add(params, 'driveEdgeCell', 0, 0.3, 0.01).name('Driveway dither cell (m, 0=px)').onChange(v => { const e = _driveEdge(); if (e) e.y = v })
  lookFolder.add(params, 'terrainRockGreenSlopeLo', 0, 1, 0.01).name('Rock green: bare from slope').onChange(v => _setU('uRockGreenSlope.x', v))
  lookFolder.add(params, 'terrainRockGreenSlopeHi', 0, 1, 0.01).name('Rock green: bare by slope').onChange(v => _setU('uRockGreenSlope.y', v))
  lookFolder.add(params, 'terrainTexBlendDepth', 0.02, 1.0, 0.02).name('Surface blend depth').onChange(v => _setU('uSurfDepth', v))
  lookFolder.add(params, 'terrainTexTileGrass', 0.5, 6, 0.1).name('Grass tile (m)').onChange(v => _setU('uSurfScale.x', 1 / v))
  lookFolder.add(params, 'terrainTexTileDirt', 0.5, 8, 0.1).name('Dirt tile (m)').onChange(v => _setU('uSurfScale.y', 1 / v))
  lookFolder.add(params, 'terrainTexTileRock', 1, 16, 0.25).name('Rock tile (m)').onChange(v => _setU('uSurfScale.z', 1 / v))
  // FEAT-418: the ground-look options (terrain.js GROUND_LOOKS) — uniforms + a map re-bake, never a recompile.
  lookFolder.add(params, 'terrainGroundLook', { Current: 0, Bands: 1, 'Fade near': 2, 'Sharp maps': 3, 'Fade near + gravel': 4, 'Bands finer': 5, 'Bands coarser': 6 })
    .name('Ground look (FEAT-418)').onChange(v => callbacks.setGroundLook?.(Number(v)))
  lookFolder.add(params, 'terrainNearFadeLo', 0, 20, 0.5).name('Near fade: flat inside (m)').onChange(v => _setU('uGroundNear.y', v))
  lookFolder.add(params, 'terrainNearFadeHi', 1, 40, 0.5).name('Near fade: full from (m)').onChange(v => _setU('uGroundNear.z', v))

  // ── Water folder (FEAT-24 meadow meander streams; FEAT-17/18 rarity dials) ────────────
  // Every dial reshapes the deterministic water records + the terrain stream carve, so all
  // fire the FULL Path-B rebuild (Worker re-init + water + chunks) — same contract as the
  // Coarse Layer sliders. onFinishChange (not onChange): a full rebuild per keystroke hurts.
  const waterFolder = gui.addFolder('Water')
  const _waterRebuild = () => { callbacks.rebuildTerrainFull?.() }
  waterFolder.add(params.water, 'streamKeepFraction', 0, 1, 0.05).name('Stream keep fraction').onFinishChange(_waterRebuild)
  waterFolder.add(params.water, 'saddleMinDrop', 5, 60, 1).name('Stream min drop (m)').onFinishChange(_waterRebuild)
  waterFolder.add(params.water, 'meanderStrength', 0, 2, 0.05).name('Meander strength').onFinishChange(_waterRebuild)
  waterFolder.add(params.water, 'meanderWavelength', 30, 200, 5).name('Meander wavelength (m)').onFinishChange(_waterRebuild)
  waterFolder.add(params.water, 'meanderAmplitude', 0, 1.5, 0.05).name('Meander amplitude (rad)').onFinishChange(_waterRebuild)
  waterFolder.add(params.water, 'meanderSlopeRef', 0.02, 0.5, 0.005).name('Meadow slope threshold').onFinishChange(_waterRebuild)
  waterFolder.add(params.water, 'streamWidth', 1, 6, 0.25).name('Channel half-width (m)').onFinishChange(_waterRebuild)
  waterFolder.add(params.water, 'widthFlatScale', 1, 4, 0.1).name('Width × on flats').onFinishChange(_waterRebuild)
  waterFolder.add(params.water, 'streamDepth', 0.5, 5, 0.1).name('Bed depth (m)').onFinishChange(_waterRebuild)

  // ── Roads folder (Phase 8 / D-03 / D-05 / D-04 / D-07 / D-09) ─────────────────
  // Max-grade slider + cost-weight sliders + surface tuning sliders.
  // Placed AFTER the Terrain folder — do not reorder existing sliders.
  //
  // Callback contract (callbacks = {} default — never throws if not provided):
  //   callbacks.onRoadParamChange()           — debounced re-route (invalidateCache + rebuild)
  //   callbacks.onRoadSurfaceChange()         — debounced re-bake carve + road mesh + terrain
  //                                            (roadWidth/crown/camber/carve geometry changes)
  //
  // D-03: road routing sliders → onRoadParamChange → debouncedRoadRebuild() in main.js (same 150ms
  //   pattern as terrainFolder sliders). debug.js fires callbacks unconditionally on onChange;
  //   debounce lives in main.js (consistent with D-09 / rebuildTerrainFull convention).
  // D-04/D-07: surface geometry sliders fire onRoadSurfaceChange → main.js debounced rebuild
  //   (re-bake carve tables + rebuildAllChunksFromWorker + re-sweep road mesh tiles).
  const roadFolder = gui.addFolder('Roads')
  // Every road slider binds directly to the live `params` object and fires onRoadParamChange, so
  // main.js invalidates + re-streams the network against the edited value (D-03 deterministic
  // re-route). There is ONE road system. (The Show Road Splines toggle was deleted, QUAL-40 ROAD-03.)
  const fireRoadParam = () => { callbacks.onRoadParamChange?.() }
  // ── Topology (which nodes exist, which pairs connect) — SURVIVES router v2 ────────────────
  // Blue-noise sites + Urquhart + the degree cap. FEAT-68 deleted the crossing/clearance culls
  // (they removed 11-21 good edges per seed while preventing zero real crossings), so what is
  // left here is genuinely the whole topology layer.
  roadFolder.add(params, 'roadSiteCandidates', 1, 4, 1).name('Site Candidates').onChange(fireRoadParam)
  roadFolder.add(params, 'roadSiteSpacing', 256, 900, 32).name('Density (cell m)').onChange(fireRoadParam)
  roadFolder.add(params, 'roadSiteMinDist', 120, 600, 20).name('Node Min-Gap (m)').onChange(fireRoadParam)
  roadFolder.add(params, 'roadSiteValleySnap').name('Valley Snap').onChange(fireRoadParam)
  roadFolder.add(params, 'roadGraphMargin', 1, 6, 1).name('Margin (cells)').onChange(fireRoadParam)
  roadFolder.add(params, 'roadGraphMaxDegree', 0, 6, 1).name('Max Junction Degree').onChange(fireRoadParam)
  roadFolder.add(params, 'roadGraphDegreeDetourHops', 2, 8, 1).name('Degree Cull Strictness').onChange(fireRoadParam)
  // "same node" tolerance for skipping a degenerate (collapsed) graph edge.
  roadFolder.add(params, 'roadMergeBand', 4, 60, 2).name('Merge Band (m)').onChange(fireRoadParam)

  // ── Router v2 price list (FEAT-68) ────────────────────────────────────────────────────────
  // The corridor router buys elevation with MONEY, never with length, so every knob here is a
  // price in "meters of flat road" (cRoadM = 1 is the numeraire). These are the tuning dividend:
  // ~5 physically-meaningful prices replacing v1's ~15 interacting abstract weights.
  //
  // They live on params.roadV2 (data/ranger.js) — the same object every other road slider binds,
  // which is what keeps a live edit from being aliased away by a hot-module reload — and RoadSystem
  // hands that object to each route job, so Worker-routed edges price identically.
  const v2Folder = roadFolder.addFolder('Router v2 (prices)')
  //   Turn Cost: money per RADIAN of direction change — THE hairpin dial. The corridor search is
  //   heading-free, so without a turn price a ladder of twenty micro-zigzags costs the same as two
  //   long traverses. Lower = switchbacks stack tighter and more often; higher = long sweeping
  //   traverses, fewer reversals. Measured on the eval trio: 15 -> 20/38/32 hairpins,
  //   30 -> 17/21/24, 60 -> 17/15/11, with grade compliance identical at all three.
  v2Folder.add(params.roadV2, 'cTurn', 0, 120, 5).name('Turn Cost (per rad)').onChange(fireRoadParam)
  //   Grade Discomfort: cost/m multiplier is 1 + wGrade·g². Climbing H m at grade g costs about
  //   H·(1/g + wGrade·g), minimized at g* = 1/sqrt(wGrade) — so this sets the grade the router
  //   WANTS to climb at. 120 puts g* near 9% (forest-road grade); 40 put it at 16% and the solver
  //   just took steep straights. QUAL-28: upper bound raised 300 -> 600 — the par-reanchor character
  //   sweep found the closest match to v1 sits near 320 (g* = 5.6%), off the top of the old slider.
  v2Folder.add(params.roadV2, 'wGrade', 10, 600, 5).name('Grade Discomfort').onChange(fireRoadParam)
  //   Earthworks: cut is priced per m of length per m of depth, plus a QUADRATIC depth term (real
  //   cuttings go superlinear past ~8 m: rock walls, stabilization). The quadratic term is what
  //   makes a portal emerge at bench depth instead of the solver trenching to the class boundary.
  v2Folder.add(params.roadV2, 'cCutM', 0, 1, 0.01).name('Cut (per m·m)').onChange(fireRoadParam)
  v2Folder.add(params.roadV2, 'cCut2', 0, 0.5, 0.01).name('Cut² (per m·m²)').onChange(fireRoadParam)
  v2Folder.add(params.roadV2, 'cFillM', 0, 1, 0.01).name('Fill (per m·m)').onChange(fireRoadParam)
  //   Bores: per-meter rate + a fixed charge per PORTAL. Raise either to make tunnels rarer —
  //   they must read as earned. Structures minimize grade cost, so they must never be the default.
  v2Folder.add(params.roadV2, 'cBoreM', 2, 40, 0.5).name('Bore (per m)').onChange(fireRoadParam)
  v2Folder.add(params.roadV2, 'cPortal', 0, 800, 25).name('Portal (each)').onChange(fireRoadParam)
  //   Vocabulary caps — HARD limits the search may not exceed (the sustained-24 m ceiling is 40%).
  //   Bores are gentler by construction (FEAT-40 lineage).
  //   Corner Rounding: the solved profile is defined at ~10 m stations, so grade changes
  //   instantaneously at each one — a corner every 10 m that reads as a periodic tick through the
  //   suspension. This rounds them into short vertical curves. NOT monotone: measured jolt p99 at
  //   20 m/s runs 0 m → 0.51 g, 15 m → 0.24 g, 30 m → 0.48 g, because past ~2 stations the
  //   displacement bound clips and clipping puts corners back. 15 is the floor; 25 is the cap.
  v2Folder.add(params.roadV2, 'vSmoothM', 0, 25, 2.5).name('Corner Rounding (m)').onChange(fireRoadParam)
  // FEAT-81: crest/sag rate at the local par speed (fraction of g kept over a crest / added in a sag).
  v2Folder.add(params.roadV2, 'crestHold', 0, 1, 0.05).name('Crest Hold (g at par)').onChange(fireRoadParam)
  v2Folder.add(params.roadV2, 'sagLoad', 0, 2, 0.1).name('Sag Load (g at par)').onChange(fireRoadParam)
  v2Folder.add(params.roadV2, 'gMaxRoad', 0.15, 0.40, 0.01).name('Max Road Grade').onChange(fireRoadParam)
  v2Folder.add(params.roadV2, 'gMaxBore', 0.05, 0.30, 0.01).name('Max Bore Grade').onChange(fireRoadParam)
  //   Merge Distance (BUG-53): two roads leaving the same junction count as ONE road while their
  //   centers are this close, and the loser gives up its own line over that stretch — one pavement
  //   out of the junction, then a tapered fork where they finally part. 18 m is where their
  //   earthworks touch (5 m carriageway + 2.5 m shoulder each side + 3 m carve margin), so below
  //   it the two roads are carving the same dirt. Raise it to merge pairs that merely LOOK
  //   doubled; lower it to merge only hard overlaps; 0 disables merging entirely (an A/B, not a
  //   shipping value — it restores the doubled roads).
  v2Folder.add(params.roadV2, 'mergeProxM', 0, 40, 1).name('Merge Distance (m)').onChange(fireRoadParam)
  v2Folder.add(params.roadV2, 'sibConeDeg', 0, 60, 1).name('Sibling Cone (deg)').onChange(fireRoadParam)
  v2Folder.add(params.roadV2, 'wSibDepart', 0, 20, 0.5).name('Sibling Depart Cost').onChange(fireRoadParam)
  //   Delete Detour Cap (BUG-55 phase 5): an unmergeable tear-grade pair loses its LONGER member
  //   iff its endpoints reconnect within this many hops (0 = never delete). Higher clears more
  //   doubled roads at the cost of longer real drives where a leg is removed.
  //   Class boundaries: deeper than cutMax below ground becomes a BORE; fillMax is the fill
  //   CEILING — above it nothing is buildable and the price is Infinity (bridges were de-scoped by
  //   the owner 2026-08-18 and QUAL-27 deleted their machinery). A 12-20 m trench is an open rock
  //   cutting, not a tunnel.
  v2Folder.add(params.roadV2, 'cutMax', 6, 40, 1).name('Cut→Bore Depth (m)').onChange(fireRoadParam)
  // Portal placement: an existing bore's portals slide out to where the deck is Bore Radius + this
  // below ground (and boring is still cheaper than cutting). Lower = shallower portals, shorter
  // approach trenches. Never creates a bore — Cut→Bore Depth still decides that.
  v2Folder.add(params.roadV2, 'portalCover', 0, 20, 0.5).name('Portal Rock Cover (m)').onChange(fireRoadParam)
  v2Folder.add(params.roadV2, 'fillMax', 2, 20, 0.5).name('Max Fill (m)').onChange(fireRoadParam)

  // Bore GEOMETRY (rendering + collider + the containment test), as opposed to bore PRICING above.
  // Spans now come from the profile solver, so FEAT-40's tunnel-detection pass and its knobs
  // (tunnelsEnabled / MinDepth / MinLen / MaxLen / PortalDepth) are gone with it — a tunnel is no
  // longer something detected after the fact, it is a state the router priced.
  roadFolder.add(params, 'tunnelBoreRadius', 4, 12, 0.25).name('Bore Radius (m)').onChange(fireRoadParam)

  // Carve footprint cap (NOT a routing knob): the road's end half-width is clamped to this so
  // adjacent switchback arms' carve troughs cannot overlap. v2's own fold floor is the fillet
  // minimum radius in corridorCenterline, which is enforced during curve generation.
  roadFolder.add(params, 'roadMinTurnRadius', 6, 300, 5).name('Carve Footprint Cap (m)').onChange(fireRoadParam)

  // ── Road Surface sub-folder (D-04/D-07 — Plan 09-05 surface sliders) ────────────
  // These sliders change ROAD GEOMETRY (width, crown, camber, carve slopes, shoulder, etc.)
  // and fire onRoadSurfaceChange which triggers a full debounced road-mesh + carve rebuild.
  // Debounce lives in main.js (consistent with D-09 pattern). Sliders bound directly to `params`.
  //
  // Ranges use Claude's-discretion realistic defaults with 2× headroom above default (D-09):
  //   roadWidth:           6–14 m (default 10 m, 0.5 step — D-04)
  //   crownHeight:         0–0.2 m (default 0.05 m, 0.005 step — D-04)
  //   camberMaxAngleDeg:   0–30° (default 20, step 1) — asymptotic max bank on tight hairpins
  //   camberKneeRadiusM:   20–200 m (default 60, step 5) — radius that gets HALF of max bank; raise
  //                        to push strong banking out to gentler curves (saturating model, road.js)
  //   roadCutSlope:        0.5–2 H:V (default 1.0, step 0.05 — D-08)
  //   roadFillSlope:       1.5–5 H:V (default 3.0, step 0.1 — D-08)
  //   roadShoulderWidth:   1–6 m (default 2.5, step 0.5 — D-05)
  //   roadCliffSlopeLo/Hi: slope thresholds for cliff shading (D-11)
  const fireSurface = () => { callbacks.onRoadSurfaceChange?.() }
  const surfaceFolder = roadFolder.addFolder('Road Surface')
  surfaceFolder.add(params, 'roadWidth',          6,   14,    0.5).name('Road Width (m)').onChange(() => {
    // Keep roadHalfWidth derived field in sync (hot path avoids division)
    params.roadHalfWidth = params.roadWidth / 2
    fireSurface()
  })
  surfaceFolder.add(params, 'crownHeight',         0,    0.2,  0.005).name('Crown Height (m)').onChange(fireSurface)
  surfaceFolder.add(params, 'camberMaxAngleDeg',   0,    30,   1    ).name('Camber Max (°)').onChange(fireSurface)
  surfaceFolder.add(params, 'camberKneeRadiusM',   20,   200,  5    ).name('Camber Knee (m)').onChange(fireSurface)
  surfaceFolder.add(params, 'roadCutSlope',         0.5,  2,    0.05).name('Cut Slope (H:V)').onChange(fireSurface)
  surfaceFolder.add(params, 'roadFillSlope',        1.5,  5,    0.1 ).name('Fill Slope (H:V)').onChange(fireSurface)
  // FEAT-10: caps how far the fill/cut embankment apron extends past the carve core. Lower = tighter
  // banks + fewer fan-shaped shards at tight turns; higher = gentler banks but more cross-arm overlap.
  surfaceFolder.add(params, 'roadMaxEmbankmentToe', 3,   20,    0.5 ).name('Max Embankment Toe (m)').onChange(fireSurface)
  surfaceFolder.add(params, 'roadShoulderWidth',    1,    6,    0.5 ).name('Shoulder Width (m)').onChange(fireSurface)
  surfaceFolder.add(params, 'roadCliffSlopeLo',     0,    0.5,  0.02).name('Cliff Slope Lo').onChange(fireSurface)
  surfaceFolder.add(params, 'roadCliffSlopeHi',     0.3,  0.9,  0.02).name('Cliff Slope Hi').onChange(fireSurface)
  // BUG-74: the cut's rock fades in/out over this much cut/fill depth either side of the crossover.
  surfaceFolder.add(params, 'roadCutRockFade',      0.25, 6,    0.25).name('Cut Rock Fade (m)').onChange(fireSurface)
  surfaceFolder.add(params, 'roadFillRockBury',     0.1, 3,     0.05).name('Fill Rock Bury (m)').onChange(fireSurface)

  // Plan 09-10 — Decal ribbon depth-bias + edge skirts.
  // roadSkirtDepth is geometry → fires fireSurface (full road rebuild).
  // roadPolygonOffsetFactor/Units are material state → update live material via
  // callbacks.onRoadMaterialChange THEN fireSurface for the rebuild path.
  const fireMaterial = (factor, units) => {
    if (typeof callbacks.onRoadMaterialChange === 'function') {
      callbacks.onRoadMaterialChange(factor, units)
    }
  }
  surfaceFolder.add(params, 'roadSkirtDepth',           0,   1.5, 0.05).name('Skirt Depth (m)').onChange(fireSurface)
  surfaceFolder.add(params, 'roadPolygonOffsetFactor',  -4,  0,   0.5 ).name('PolyOffset Factor').onChange(() => {
    fireMaterial(params.roadPolygonOffsetFactor, params.roadPolygonOffsetUnits)
    fireSurface()
  })
  surfaceFolder.add(params, 'roadPolygonOffsetUnits',   -8,  0,   0.5 ).name('PolyOffset Units').onChange(() => {
    fireMaterial(params.roadPolygonOffsetFactor, params.roadPolygonOffsetUnits)
    fireSurface()
  })

  // QUAL-10/11 — junction pad look. Pad GEOMETRY params → full road rebuild via fireSurface so the
  // AT_GRADE pads re-tessellate. Fillet Radius rounds the welded pad corners (QUAL-11); Apron Lift is
  // a hair of Y over the ribbon (0 relies on the pad's stronger polygonOffset to win the depth test —
  // raise a touch only if you see z-fight flicker at a pad).
  const junctionFolder = roadFolder.addFolder('Junctions')
  junctionFolder.add(params, 'roadJunctionCutback',     0,   25,  1   ).name('Ribbon Cutback (m)').onChange(fireSurface)
  junctionFolder.add(params, 'roadFilletRadius',        0.5, 10,  0.5 ).name('Pad Fillet Radius (m)').onChange(fireSurface)
  junctionFolder.add(params, 'roadJunctionCarveRadius', 0,  25,  1   ).name('Terrain Carve Radius (m)').onChange(fireSurface)
  junctionFolder.add(params, 'roadJunctionApronLift',   0,   0.05, 0.001).name('Apron Lift (m)').onChange(fireSurface)
  // QUAL-16 — deg-2 kink pads. Changes WHICH nodes are junctions (_detectNodeJunctions is
  // _networkRev-guarded) → needs fireRoadParam's rev bump, same as the QUAL-13 sliders below.
  junctionFolder.add(params, 'roadJunctionKinkDeg',        0, 45,   1    ).name('Deg-2 Kink Pad (°)').onChange(fireRoadParam)
  // QUAL-13 — sloped pad planes. These reshape the run GRADE profiles (rev-guarded caches), so they
  // need the full re-route path (fireRoadParam bumps _networkRev), not just a surface rebuild.
  junctionFolder.add(params, 'roadJunctionPadMaxGrade',    0, 0.15, 0.005).name('Pad Max Grade').onChange(fireRoadParam)
  junctionFolder.add(params, 'roadJunctionPadTerrainBias', 0, 10,   0.5  ).name('Pad Terrain Bias (m)').onChange(fireRoadParam)
  junctionFolder.add(params, 'roadJunctionBlendMaxGrade',  0, 0.30, 0.01 ).name('Blend Max Grade').onChange(fireRoadParam)

  // Plan 09-11 — Cheap below-margin carve params.
  // Both are geometry params → full road rebuild via fireSurface.
  // D3 (plan 09-22) COUPLING NOTE: carveExtraWidth sets the blendW=1 trough width, but the
  // effective carveHalfWidth is ALSO capped at roadMinTurnRadius (footprint bound ≤ ½ min inter-arm
  // separation). Widening carveExtraWidth beyond roadMinTurnRadius has no effect on the trough width;
  // to widen the trough further you must also widen roadMinTurnRadius (re-route slider, Road folder).
  // roadClearanceMargin is now uniform on banked turns (carve trough tilts WITH the ribbon — D3).
  surfaceFolder.add(params, 'roadClearanceMargin', 0,   1.5, 0.05).name('Clearance Margin (m)').onChange(fireSurface)
  surfaceFolder.add(params, 'roadCarveExtraWidth', 0,   8,   0.5 ).name('Carve Extra Width (m)').onChange(fireSurface)

  // D5 (plan 09-20) ring hysteresis: keep-radius = build-radius + roadTileKeepMargin.
  // Does not require a full road rebuild — tile lifecycle adjusts on the next syncToChunkRing.
  // Fires onRoadSurfaceChange so syncToChunkRing picks up the new margin promptly.
  surfaceFolder.add(params, 'roadTileKeepMargin', 0, 3, 1).name('Keep Margin (tiles)').onChange(fireSurface)

  // D2 (plan 09-21) camber slew-rate: camberProfile(arcS) limits |dCamber/ds| ≤ roadCamberRate
  // along the CONTINUOUS canonical run, easing banking across seams + zero-crossings (bug #4).
  // Keep ≤ 2.0 °/m to satisfy the harness gate (MAX_DCAMBER_DEG_PER_M). Full rebuild needed
  // because camberProfile is cached per run and the cached profile must be rebuilt.
  surfaceFolder.add(params, 'roadCamberRate', 0.1, 4.0, 0.1).name('Camber Rate (°/m)').onChange(fireSurface)

  // Plan 09-24 — Dirt shoulder color picker (SURF-05 / D-01 / D-08).
  // addColor accepts a hex int on `params`; changing it fires fireSurface so the ribbon
  // rebuilds and the new skirt vertex colors take effect immediately.
  // No asset files — color is applied as vertex color on the skirt apron verts only.
  surfaceFolder.addColor(params, 'roadDirtColor').name('Dirt Shoulder Color').onChange(fireSurface)

  // Road-knob hover hints. The labels above are kept SHORT so the slider control stays usable, so a
  // one-line "what does this do" lives behind a hover instead. addInfo prepends a dimmed "ⓘ" to a
  // controller's label (at the START, where lil-gui's right-side ellipsis can't clip it) carrying a
  // native title tooltip. Keyed by the bound property so the blurbs survive label renames. Applied to
  // the three Road folders below (their subfolders' controllers are listed on each folder separately).
  const ROAD_INFO = {
    roadSiteCandidates:    'How many node placements the graph tries per cell before picking one. Higher = denser, more varied junctions.',
    roadSiteSpacing:       'Target spacing between graph nodes (cell size, m). Larger = sparser network with fewer intersections.',
    roadSiteMinDist:       'Minimum distance allowed between two graph nodes — stops junctions from clustering too tightly.',
    roadSiteValleySnap:    'Nudges graph nodes toward nearby valley floors so roads settle into low ground.',
    roadGraphMargin:       'Extra cells beyond the streamed area the graph is built into, so edges near the border still connect.',
    roadGraphMaxDegree:    'Cap junction connectivity: nodes above this degree lose their longest redundant edge (detour-safe). 0 = off; 3 = thin 4-ways.',
    roadGraphDegreeDetourHops: 'How redundant an edge must be before the degree cap may drop it. 3 = thin about half the 4-ways (measured); 8 = drop any edge with a detour (kills all 4-ways).',
    roadMergeBand:         'Tolerance (m) for treating an edge\'s two endpoints as the "same" node (skips a collapsed edge).',
    // Road Surface
    roadWidth:             'Total drivable width of the road surface (m).',
    crownHeight:           'Height of the centerline crown (m) — the slight peak that sheds water to the edges.',
    camberMaxAngleDeg:     'Steepest bank the tightest hairpins approach (degrees). Raises lean on all corners.',
    camberKneeRadiusM:     'Corner radius that gets half the max bank. Raise to bank gentle sweepers/long curves harder; lower to concentrate banking on tight corners.',
    roadCutSlope:          'Steepness of cut banks where the road slices into a hill, as H:V (lower = steeper).',
    roadFillSlope:         'Steepness of fill banks where the road is built up, as H:V (lower = steeper).',
    roadMaxEmbankmentToe:  'Caps how far (m) the embankment apron spreads past the road. Lower = tighter banks, fewer shards at tight turns.',
    roadShoulderWidth:     'Width (m) of the dirt shoulder flanking each side of the paved surface.',
    roadCliffSlopeLo:      'Lower slope threshold where terrain starts shading as cliff rock.',
    roadCliffSlopeHi:      'Upper slope threshold where terrain is fully cliff rock.',
    roadFillRockBury:      'Meters of fill that bury the natural rock under a road embankment. Thinner fill shows the tallest fragments first, so rock surfaces through the toe of the fill.',
    roadCutRockFade:       'Half-width (m of cut/fill depth) of the fade between the cut\'s broken rock and shoulder dirt, centered where the road grade meets the hill.',
    roadSkirtDepth:        'How far (m) the road-edge skirt drops below the ribbon to hide seams against terrain.',
    roadPolygonOffsetFactor:'Depth-bias factor pushing the road decal above terrain to prevent z-fighting.',
    roadPolygonOffsetUnits: 'Depth-bias units for the road decal (pairs with PolyOffset Factor).',
    roadClearanceMargin:   'Extra headroom (m) carved below the road so it never pokes through terrain on banked turns.',
    roadCarveExtraWidth:   'Widens the carved trough (m) beyond the road. Effective width is capped at Min Turn Radius.',
    roadTileKeepMargin:    'Hysteresis (in tiles) before a streamed road tile is dropped — reduces churn at the ring edge.',
    roadCamberRate:        'Max rate the camber may change along the road (°/m). Lower = smoother banking across seams.',
    roadDirtColor:         'Color of the dirt shoulder apron.',
    // Junctions
    roadJunctionCutback:     'How far (m) the ribbon legs pull back from a junction to make room for the pad.',
    roadFilletRadius:        'Corner rounding (m) of the junction pad — the tangent arc joining adjacent legs\' road edges. Auto-shrinks at tight corners.',
    roadJunctionCarveRadius: 'Radius (m) of terrain flattening around a junction pad.',
    roadJunctionApronLift:   'Tiny Y lift (m) of the junction pad over the ribbon to avoid z-fight flicker.',
    roadJunctionKinkDeg:     'Heading kink (°) at a degree-2 node above which the corner gets a mini-junction pad. 0 = off.',
    roadJunctionPadMaxGrade:    'Max slope of a junction pad plane (rise/run). 0 = flat pads. Pads tilt with the hillside up to this, shrinking uphill cut walls.',
    roadJunctionPadTerrainBias: 'How far (m) a pad may shift up/down toward the local terrain to reduce cut/fill. 0 = pad stays at the mean approach height.',
    roadJunctionBlendMaxGrade:  'Steepest artificial grade a junction approach blend may add. Bigger corrections stretch the blend further up the road instead of spiking.',
  }
  // Native `title=` proved unreliable here (it needs the pointer dead-still and lil-gui's repaints
  // reset the browser's hover timer), so we render our OWN tooltip: one reused fixed-position div on
  // <body> (escaping the panel's overflow clip), shown instantly on the icon's mouseenter and placed
  // to the LEFT of the cursor since the panel hugs the right screen edge.
  let _tip = null
  const _showTip = (e, text) => {
    if (!_tip) {
      _tip = document.createElement('div')
      _tip.style.cssText = 'position:fixed;z-index:100000;max-width:280px;padding:6px 9px;' +
        'background:rgba(20,20,24,0.96);color:#e8e8e8;font:12px/1.35 sans-serif;border:1px solid #555;' +
        'border-radius:4px;pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,0.5)'
      document.body.appendChild(_tip)
    }
    _tip.textContent = text
    _tip.style.display = 'block'
    const z = _uiZoom(), w = _tip.offsetWidth * z, h = _tip.offsetHeight * z   // BUG-314: placed in screen px, written in its own (zoomed) px
    let x = e.clientX - w - 14; if (x < 8) x = e.clientX + 14
    let y = e.clientY + 6;      if (y + h > window.innerHeight - 8) y = window.innerHeight - h - 8
    _tip.style.left = x / z + 'px'
    _tip.style.top  = y / z + 'px'
  }
  const _hideTip = () => { if (_tip) _tip.style.display = 'none' }
  const addInfo = (ctrl, text) => {
    if (!ctrl || !ctrl.$name || !text || ctrl.$name.querySelector('.info-i')) return
    const icon = document.createElement('span')
    icon.className = 'info-i'
    icon.textContent = 'ⓘ'
    icon.style.cssText = 'margin-right:5px;opacity:0.5;cursor:help'
    icon.addEventListener('mouseenter', e => _showTip(e, text))
    icon.addEventListener('mousemove',  e => _showTip(e, text))
    icon.addEventListener('mouseleave', _hideTip)
    ctrl.$name.insertBefore(icon, ctrl.$name.firstChild)
  }
  for (const folder of [roadFolder, surfaceFolder, junctionFolder]) {
    for (const ctrl of folder.controllers) addInfo(ctrl, ROAD_INFO[ctrl.property])
  }

  // ── Particle FX folder ────────────────────────────────────────────────────────
  // Live-read params (dust.js / smoke.js / dirt-spray.js all read RANGER_PARAMS every frame),
  // so no onChange plumbing is needed — the next emitted particle picks the new value up.
  const fxFolder = gui.addFolder('Particle FX')
  fxFolder.add(params, 'dirtSprayEnabled').name('Dirt Spray')
  fxFolder.add(params, 'dirtSprayAmount', 0, 2, 0.05).name('Dirt Spray Amount')
  fxFolder.addColor(params, 'dirtSprayColor').name('Dirt Spray Color')
  fxFolder.add(params, 'smokeEnabled').name('Tire Smoke')
  fxFolder.add(params, 'smokeAmount', 0, 2, 0.05).name('Smoke Amount')
  fxFolder.add(params, 'smokeOffRoadFloor', 0, 1, 0.05).name('Smoke Off-Road')
  fxFolder.add(params, 'dustEnabled').name('Wheel Dust')
  fxFolder.add(params, 'dustAmount', 0, 2, 0.05).name('Dust Amount')
  fxFolder.close()
  const FX_INFO = {
    dirtSprayEnabled: 'Slip-driven dirt thrown off the tires on loose surfaces: a stream of dark clods fired backwards out of the contact patch, plus the slow floating dust motes that shed off them. Off on asphalt, where tire smoke takes over instead.',
    dirtSprayAmount:  'Density multiplier for the dirt clod stream (floaters scale with it). 0 = off, 1 = default.',
    dirtSprayColor:   'Base tint of thrown earth — clods render darker than this, the floating motes lighter.',
    smokeEnabled:     'Gray friction smoke off the rubber. Needs a tire that is BOTH slipping and loaded. Strongest on pavement; off the road it drops to the Smoke Off-Road floor and dirt spray takes the surface.',
    smokeAmount:      'Density multiplier for tire smoke. 0 = off, 1 = default.',
    smokeOffRoadFloor: 'How much tire smoke survives off the paved ribbon, as a fraction of the on-road amount. 1 = smokes the same everywhere (the pre-BUG-38 behaviour), 0 = pavement only. Default 0.15 — a dirt burnout still hazes, thinly.',
    dustEnabled:      'Ambient dust haze kicked up by rolling/slipping wheels, faded down on the paved ribbon.',
    dustAmount:       'Density multiplier for wheel dust. 0 = off, 1 = default.',
  }
  for (const ctrl of fxFolder.controllers) addInfo(ctrl, FX_INFO[ctrl.property])

  // ── Paper Route (FEAT-61 Phase F) ─────────────────────────────────────────────────
  // The feel-tuned constants of the round, dialed. All live-read at their use sites — a throw
  // reads THROW_PARAMS when it leaves the truck, scoreRoute reads PAPER_PARAMS at settlement, the
  // re-plan poll reads RR_PARAMS four times a second — so no onChange plumbing. Deliberately
  // absent: the tier tables (arrays, and an owner-ratified ladder shape) and poiHouse* (placement
  // is baked at story-mode entry, so a live dial would silently do nothing until the next run).
  // ALSO absent, and no longer dialable at all: paperW / bonusMax / expediteFull. The 2026-08-17
  // reshape deleted them — the round's clock money IS economy.js's margin line now, so the only
  // paper-specific money dial left is the tip pool.
  const paperFolder = gui.addFolder('Paper Route (FEAT-61)')
  paperFolder.add(THROW_PARAMS, 'throwSpeed', 8, 30, 0.5).name('Throw Speed (m/s)')
  paperFolder.add(THROW_PARAMS, 'dragK', 0, 0.1, 0.001).name('Throw Drag K (1/m)')
  // FEAT-277: the paper body's contact, read by the next paper thrown (debris.js getters).
  paperFolder.add(THROW_PARAMS, 'friction', 0.5, 5, 0.1).name('Paper Friction μ')
  paperFolder.add(THROW_PARAMS, 'restitution', 0, 0.5, 0.01).name('Paper Restitution')
  paperFolder.add(THROW_PARAMS, 'rollingResistance', 0, 3, 0.05).name('Paper Rolling Resistance')
  paperFolder.add(PAPER_PARAMS, 'paperTip', 0.0, 1.0, 0.05).name('Accuracy Pool (× unit)')
  paperFolder.add(RR_PARAMS, 'offM', 20, 120, 1).name('Re-plan Off-line (m)')
  paperFolder.add(RR_PARAMS, 'offS', 0.5, 5, 0.1).name('Re-plan Off-line (s)')
  paperFolder.add(RR_PARAMS, 'staleM', 20, 150, 5).name('Re-plan Stale (m)')
  paperFolder.close()
  const PAPER_INFO = {
    throwSpeed:   'Launch speed of the rolled paper along the aim, before the truck\'s own velocity is added.',
    dragK:        'Lumped quadratic air-drag coefficient on the flying roll. 0.033 ≈ terminal 17 m/s; 0 = gravity-only sail.',
    paperTip:     'The accuracy-bonus pool (what the customers pay per paper), as a fraction of the round\'s max fare, split per customer and scaled by throw accuracy. Rides ON TOP of the ordinary margin-line fare (base pay + time tip), so it is also the one dial weighting accuracy against speed — the fare rewards pace without a ceiling, so raise this to make throwing matter more.',
    offM:         'Lateral distance off the guide line before the off-route re-plan trigger starts counting. Never felt in anger — tune on a drive.',
    offS:         'How long you must stay off the line before a re-plan fires. A wrong turn, not a wobble.',
    staleM:       'Drift from the re-plan\'s origin that invalidates a finished re-plan job. Should essentially never fire.',
  }
  for (const ctrl of paperFolder.controllers) addInfo(ctrl, PAPER_INFO[ctrl.property])

  // D-04: Read-only Logger hint — shows the \ key without being interactive
  const _loggerHint = { hint: '\\ to record' }
  gui.add(_loggerHint, 'hint').name('Logger').disable()

  // FEAT-242 (DEC-358): the opt-in run logger (src/run-log.js). On by default (DEC-481); the choice is remembered in this
  // browser. On, the run's events and a 1 s route sample download by themselves as JSON Lines parts at each new
  // game day and at the run's end — no prompt. Chrome asks ONCE to "allow multiple downloads" from the site.
  // FEAT-293 (DEC-428): the driving AI takes the truck until any driving input (src/auto-drive.js).
  const aiFolder = gui.addFolder('Driving AI (FEAT-293)')
  const _ai = { get on () { return autoDrive.on }, set on (v) { autoDrive.setOn(v) },
    get reset () { return autoDrive.resetWhenStuck }, set reset (v) { autoDrive.resetWhenStuck = v }, get status () { return autoDrive.status },
    // FEAT-388 (DEC-681): skill × pace; a new driver takes the wheel at once (the drive restarts from where the truck is)
    get skill () { return autoDrive.skill }, set skill (v) { autoDrive.skill = v }, get pace () { return autoDrive.pace }, set pace (v) { autoDrive.pace = v } }
  const _aiRestart = () => { if (autoDrive.on) autoDrive._start() }
  aiFolder.add(_ai, 'on').name('AI drives (any input: yours)').listen()
  aiFolder.add(_ai, 'skill', 0, 1, 0.05).name('Skill: sloppy → precise').listen().onFinishChange(_aiRestart)
  aiFolder.add(_ai, 'pace', 0, 1, 0.05).name('Pace: slow → fast').listen().onFinishChange(_aiRestart)
  for (const [k, label] of [['grandma', 'Grandma'], ['drunk', 'Drunk'], ['touge', 'Touge opponent'], ['lawful', 'Law-abiding']])
    aiFolder.add({ [k]: () => { Object.assign(autoDrive, PRESETS[k]); _aiRestart() } }, k).name(label)
  aiFolder.add(_ai, 'reset').name('Reset when stuck')
  aiFolder.add(_ai, 'status').name('Status').disable().listen()
  aiFolder.close()

  // FEAT-399 (DEC-724): the filming rigs. Pad while on: sticks fly + look (fly rig), A records, B exits.
  const film = callbacks.film
  if (film) {
    const fc = gui.addFolder('Filming (FEAT-399)')
    fc.add(film, 'on').name('Filming mode (HUD off)').listen().onChange(v => film.setOn(v))
    fc.add(film, 'rig', ['chase', 'tripod', 'orbit', 'fly']).name('Rig').listen().onChange(r => film.setRig(r))
    fc.add(film, 'fov', 15, 110, 1).name('FOV').listen()
    fc.add(film, 'weight', 0, 1, 0.01).name('Camera weight (s, 0 = raw)')
    fc.add(film, 'scale', 0.05, 1, 0.01).name('Time scale')
    fc.add(film, 'paused').name('Pause (camera still flies)')
    const cf = fc.addFolder('Chase offsets'); cf.add(film.chase, 'dist', 2, 30, 0.1).name('Behind (m)'); cf.add(film.chase, 'height', 0, 15, 0.1).name('Up (m)'); cf.add(film.chase, 'side', -10, 10, 0.1).name('Right (m)')
    const of = fc.addFolder('Orbit'); of.add(film.orbit, 'radius', 3, 40, 0.1).name('Radius (m)'); of.add(film.orbit, 'height', 0, 20, 0.1).name('Height (m)'); of.add(film.orbit, 'degPerS', -90, 90, 1).name('Deg / s')
    fc.add(film, 'flySpeed', 2, 100, 1).name('Fly speed (m/s)')
    fc.add({ place: () => film.placeTripod() }, 'place').name('Tripod: place at camera')
    fc.add({ rec: () => film.toggleRecord() }, 'rec').name('Record / stop (1080p60)')
    fc.add(film, 'status').name('Recorder').disable().listen()
    // FEAT-391: replay. Record a take while driving, place cameras along the route, then re-film the take from each.
    const rf = fc.addFolder('Replay (FEAT-391)')
    rf.add({ t: () => film.toggleTake() }, 't').name('Record take / stop')
    rf.add(film, 'replayOn').name('Play take (sim held)').listen().onChange(v => film.setReplay(v))
    rf.add({ r: () => film.restart() }, 'r').name('Restart')
    rf.add(film, 'scrub', 0, 1, 0.001).name('Scrub').listen()
    rf.add(film, 'loop').name('Loop')
    rf.add({ a: () => film.addCam() }, 'a').name('Add camera here')
    rf.add({ n: () => film.nextCam() }, 'n').name('Next camera')
    rf.add({ d: () => film.deleteCam() }, 'd').name('Delete this camera')
    rf.add({ s: () => film.shootAll() }, 's').name('Shoot every camera')
    rf.add({ dl: () => film.downloadTake() }, 'dl').name('Download take (.json)')
    rf.add({ ul: () => film.uploadTake() }, 'ul').name('Load take (.json)')
    rf.add(film, 'takeStatus').name('Take').disable().listen()
    fc.close()
  }

  const runLogFolder = gui.addFolder('Run logging (FEAT-242)')
  const _rl = { get on () { return runLog.enabled }, set on (v) { runLog.setOn(v) }, now: () => runLog.saveNow(),
    get events () { return String(runLog.count) }, get stored () { return runLog.stored } }
  runLogFolder.add(_rl, 'on').name('Run logging')
  runLogFolder.add(_rl, 'now').name('Save log now')
  runLogFolder.add(_rl, 'events').name('Events recorded').disable().listen()
  runLogFolder.add(_rl, 'stored').name('Stored (saved by the button)').disable().listen()
  runLogFolder.close()

  // D-11: Pacejka canvas overlay — 300×200 px, positioned to left of the lil-gui panel.
  // Pitfall 8: right:320px avoids overlap with lil-gui which is right:0.
  // All three plots stack on the left side under the HUD (top:150px leaves room for 6 HUD lines).
  // travel + slip sit side by side below the Pacejka plot.
  const BG = 'rgba(0,0,0,0.5)'
  const BORDER = 'border:1px solid #444'
  const LEFT = 20   // px from left edge (aligns with HUD)

  plotCanvas = document.createElement('canvas')
  plotCanvas.width = 300
  plotCanvas.height = 200
  plotCanvas.style.cssText = `position:fixed;top:150px;left:${LEFT}px;background:${BG};${BORDER};display:none`
  document.body.appendChild(plotCanvas)
  plotCtx = plotCanvas.getContext('2d')

  travelCanvas = document.createElement('canvas')
  travelCanvas.width = 110
  travelCanvas.height = 220
  travelCanvas.style.cssText = `position:fixed;top:358px;left:${LEFT}px;background:${BG};${BORDER};display:none`
  document.body.appendChild(travelCanvas)
  travelCtx = travelCanvas.getContext('2d')

  slipCanvas = document.createElement('canvas')
  slipCanvas.width = 220
  slipCanvas.height = 220
  slipCanvas.style.cssText = `position:fixed;top:358px;left:${LEFT + 114}px;background:${BG};${BORDER};display:none`
  document.body.appendChild(slipCanvas)
  slipCtx = slipCanvas.getContext('2d')

  // FEAT-43: force-hide hook the story-mode lockout calls. Hides the panel + all three canvases.
  _forceHideDebug = () => {
    gui.domElement.style.display = 'none'
    plotCanvas.style.display = 'none'
    travelCanvas.style.display = 'none'
    slipCanvas.style.display = 'none'
    _followPanel(gui)
  }

  // Backtick toggle listener — toggles gui panel, plotCanvas, travelCanvas, AND slipCanvas in lockstep,
  // and flips the collider wireframes (R-13: one gate for both — they used to follow story mode while
  // the panel followed the lockout). Only ONE backtick listener in this file. Inert while the debug
  // lockout is held (FEAT-43: story mode and scenarios hold it).
  document.addEventListener('keydown', e => {
    if (e.key === '`' && !_debugLockout) {
      const hidden = gui.domElement.style.display === 'none'
      gui.domElement.style.display = hidden ? '' : 'none'
      plotCanvas.style.display = hidden ? '' : 'none'
      travelCanvas.style.display = hidden ? '' : 'none'
      slipCanvas.style.display = hidden ? '' : 'none'
      _followPanel(gui)
      const wf = window.__physWireframes
      if (wf) wf.setEnabled(!wf.enabled)
    }
  })

  // Mouse wheel scrolls the panel, never edits a value. lil-gui binds 'wheel' on every number
  // controller (the slider track, and the text box while focused) and nudges the value by one
  // step, so scrolling down the list with the pointer over a slider silently retuned it. A
  // capture-phase listener on the root runs before those target handlers; stopPropagation keeps
  // the event from reaching them, and since nothing calls preventDefault the browser's native
  // scroll of the panel still happens. Values change only by click-and-drag or typing.
  gui.domElement.addEventListener('wheel', (e) => {
    if (e.target.closest?.('.controller.number')) e.stopPropagation()
  }, { capture: true })

  // The debug panel is MOUSE-ONLY; the keyboard always belongs to the GAME (owner ruling
  // 2026-09-25 — keyboard menu navigation is for the Esc menus, never the backtick panel).
  // lil-gui's root calls stopPropagation on EVERY keydown/keyup once focus is inside it, so any
  // focused control (checkbox, folder header, a Tab-focused anything) froze driving, respawn (R)
  // and pause (Esc). So nothing in the panel may hold focus except genuine text entry (the World
  // Seed field, typing a number) — every other focus is dropped back to the page the instant it
  // lands. focusin covers click AND Tab focus in one place.
  gui.domElement.addEventListener('focusin', (e) => {
    const t = e.target
    const isTextEntry = t instanceof HTMLInputElement && (t.type === 'text' || t.type === 'number')
    if (!isTextEntry) t.blur()
  })

  // Dropdowns (Quality, Vehicle preset, …) never open the NATIVE <select> popup. On macOS that
  // popup is an OS menu that swallows every key event while open — no page listener, capture
  // phase or not, ever sees them — so a steer key released with the popup open never delivered
  // its keyup and stayed STUCK ON until pressed again. Instead the native open is canceled
  // (preventDefault on mousedown also keeps focus off the select) and a plain-div list is shown;
  // picking an entry sets selectedIndex and fires 'change', which is exactly what lil-gui's
  // OptionController listens to, so onChange/onFinishChange run as before.
  let optionMenu = null
  const closeOptionMenu = () => { optionMenu?.remove(); optionMenu = null }
  gui.domElement.addEventListener('mousedown', (e) => {
    const sel = e.target
    if (!(sel instanceof HTMLSelectElement)) return
    e.preventDefault()
    e.stopPropagation()             // keep the document-level outside-click closer below from firing
    const reopening = optionMenu?._select === sel
    closeOptionMenu()
    if (reopening || sel.disabled) return
    // BUG-314: the list is a <body> child, so the UI size zooms it (index.html, FEAT-355) — its left/top are multiplied by the zoom.
    // The select's rect is screen px: divide, or at 140 % the list opened off the right edge.
    const r = sel.getBoundingClientRect(), z = _uiZoom()
    const menu = document.createElement('div')
    menu._select = sel
    Object.assign(menu.style, {
      position: 'fixed', left: `${r.left / z}px`, top: `${r.bottom / z}px`, minWidth: `${r.width / z}px`,
      maxHeight: `${Math.max(120, (window.innerHeight - r.bottom - 8) / z)}px`, overflowY: 'auto',
      zIndex: 10000, background: '#1f1f1f', border: '1px solid #555', borderRadius: '2px',
      font: '11px -apple-system, system-ui, sans-serif', color: '#ebebeb', userSelect: 'none',
    })
    const idleBg = (i) => (i === sel.selectedIndex ? '#2cc9ff33' : '')
    Array.from(sel.options).forEach((opt, i) => {
      const item = document.createElement('div')
      item.textContent = opt.textContent
      Object.assign(item.style, { padding: '3px 8px', cursor: 'pointer', whiteSpace: 'nowrap', background: idleBg(i) })
      item.addEventListener('mouseenter', () => { item.style.background = '#444' })
      item.addEventListener('mouseleave', () => { item.style.background = idleBg(i) })
      item.addEventListener('mousedown', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        closeOptionMenu()
        if (i === sel.selectedIndex) return
        sel.selectedIndex = i
        sel.dispatchEvent(new Event('change'))
      })
      menu.appendChild(item)
    })
    menu.addEventListener('mousedown', (ev) => ev.stopPropagation())   // scrollbar drag must not close it
    document.body.appendChild(menu)
    optionMenu = menu
  }, { capture: true })
  // A click anywhere else, scrolling the panel (the list is fixed-position and would detach from
  // its row — capture phase, since the slider wheel guard above stops propagation before bubble),
  // or hiding the panel with backtick closes the list without choosing.
  document.addEventListener('mousedown', closeOptionMenu)
  gui.domElement.addEventListener('wheel', closeOptionMenu, { capture: true })
  document.addEventListener('keydown', (e) => { if (e.key === '`') closeOptionMenu() })

  return gui
}

/**
 * Draw 4-corner suspension travel bars.
 * Called once per render frame from src/main.js (outside the fixed-timestep accumulator).
 * Early-returns when the canvas is hidden for performance (T-04.1-07).
 *
 * Bar fill formula per D-13 (droop stop at strutComp <= 0, so droopRange = 0):
 *   fill[i] = clamp(strutComp[i] / travel[i], 0, 1.05)
 * Color:
 *   green  — fill < 0.70 (normal travel)
 *   yellow — fill 0.70..0.95 (approaching bump stop)
 *   red    — fill >= 1.00 (bump stop engaged)
 *
 * @param {object} vehicleState — read vehicleState.strutComp[0..3]
 * @param {object} params       — read suspensionTravelFront, suspensionTravelRear
 */
export function updateTravelBars (vehicleState, params) {
  // Early return when hidden (T-04.1-07: 110×220 redraw < 0.1 ms but still worth skipping)
  if (!travelCanvas || !travelCtx || travelCanvas.style.display === 'none') return

  const W = travelCanvas.width
  const H = travelCanvas.height
  travelCtx.clearRect(0, 0, W, H)

  const labels    = ['FL', 'FR', 'RL', 'RR']
  const barW      = 32    // px — width of each bar
  const barH      = 75    // px — maximum bar height
  const colSpan   = W / 2 // px — 2 columns
  const rowSpan   = 35    // px — gap between bottom of bar and top of next row's bar (label + spacing)
  const barY0     = 20    // px — top of row-0 bars (FL, FR)
  const barY1     = barY0 + barH + rowSpan  // top of row-1 bars (RL, RR)

  const strutComp = vehicleState.strutComp || [0, 0, 0, 0]

  for (let i = 0; i < 4; i++) {
    const col     = i % 2
    const row     = Math.floor(i / 2)
    const isFront = i < 2
    const travel  = isFront ? (params.suspensionTravelFront || 0.25) : (params.suspensionTravelRear || 0.25)
    const comp    = strutComp[i] ?? 0
    const fill    = Math.max(0, Math.min(1.05, comp / Math.max(travel, 0.001)))

    const cx      = colSpan * col + colSpan / 2
    const bx      = cx - barW / 2
    const barY    = row === 0 ? barY0 : barY1
    const labelY  = barY + barH + 13
    const fillPx  = Math.round(fill * barH)

    // Background (empty) bar
    travelCtx.fillStyle = '#333'
    travelCtx.fillRect(bx, barY, barW, barH)

    // Filled portion — color by fill fraction
    let color
    if (fill >= 1.0) {
      color = '#ff2222'
    } else if (fill >= 0.70) {
      color = '#ffaa00'
    } else {
      color = '#00cc66'
    }
    travelCtx.fillStyle = color
    travelCtx.fillRect(bx, barY + barH - fillPx, barW, fillPx)

    // Corner label
    travelCtx.fillStyle = '#cccccc'
    travelCtx.font = '11px monospace'
    travelCtx.textAlign = 'center'
    travelCtx.fillText(labels[i], cx, labelY)

    // Percentage text inside bar (top edge of fill)
    const pct = Math.round(fill * 100)
    travelCtx.fillStyle = '#ffffff'
    travelCtx.font = '10px monospace'
    travelCtx.fillText(pct + '%', cx, barY + barH - fillPx - 2)
  }

  // Title
  travelCtx.fillStyle = '#888888'
  travelCtx.font = '10px monospace'
  travelCtx.textAlign = 'left'
  travelCtx.fillText('Travel', 4, 12)
}

/**
 * Draw 2x2 slip-vector diagram.
 * Each quadrant corresponds to a wheel corner (FL top-left, FR top-right, RL bottom-left, RR bottom-right),
 * matching physical wheel positions when viewed from above.
 * The vector shows contact-patch velocity in wheel frame: X = lateral (right = positive),
 * Y = longitudinal (forward = up on screen). Color encodes slip magnitude.
 *
 * @param {object} vehicleState — read vehicleState.wheelDebug[0..3].vLong / .vLat
 */
export function updateSlipVectors (vehicleState) {
  if (!slipCanvas || !slipCtx || slipCanvas.style.display === 'none') return

  const W = slipCanvas.width
  const H = slipCanvas.height
  slipCtx.clearRect(0, 0, W, H)

  const halfW = W / 2
  const halfH = H / 2
  const SCALE = 2       // px per m/s (halved for readability)
  const MAX_VEL = 20    // m/s — clamp for arrow length
  const ARROW = 5       // arrowhead size px

  // Quadrant centers: [FL, FR, RL, RR]
  const cx = [halfW / 2, halfW + halfW / 2, halfW / 2, halfW + halfW / 2]
  const cy = [halfH / 2, halfH / 2, halfH + halfH / 2, halfH + halfH / 2]
  const labels = ['FL', 'FR', 'RL', 'RR']

  // Divider lines
  slipCtx.strokeStyle = '#333'
  slipCtx.lineWidth = 1
  slipCtx.beginPath()
  slipCtx.moveTo(halfW, 0); slipCtx.lineTo(halfW, H)
  slipCtx.moveTo(0, halfH); slipCtx.lineTo(W, halfH)
  slipCtx.stroke()

  // Title
  slipCtx.fillStyle = '#888'
  slipCtx.font = '10px monospace'
  slipCtx.textAlign = 'left'
  slipCtx.fillText('Slip Vel', 4, 12)

  const debug = vehicleState.wheelDebug || []

  for (let i = 0; i < 4; i++) {
    const wd    = debug[i] || {}
    const vLong = wd.vLong || 0   // m/s forward
    const vLat  = wd.vLat  || 0   // m/s rightward
    const mag   = Math.hypot(vLong, vLat)

    // Axes — faint crosshair in each quadrant
    slipCtx.strokeStyle = '#2a2a2a'
    slipCtx.lineWidth = 1
    slipCtx.beginPath()
    slipCtx.moveTo(cx[i] - 28, cy[i]); slipCtx.lineTo(cx[i] + 28, cy[i])
    slipCtx.moveTo(cx[i], cy[i] - 28); slipCtx.lineTo(cx[i], cy[i] + 28)
    slipCtx.stroke()

    // Color by magnitude
    let color
    if (mag > 5)      color = '#ff2222'
    else if (mag > 2) color = '#ffaa00'
    else              color = '#00cc66'

    // Vector: vLat → screen X, vLong → screen -Y (forward = up)
    const clamped = Math.min(mag, MAX_VEL)
    const scale   = mag > 0 ? (clamped / mag) * SCALE : 0
    const dx =  vLat  * scale
    const dy = -vLong * scale

    const ex = cx[i] + dx
    const ey = cy[i] + dy

    // Arrow shaft
    slipCtx.strokeStyle = color
    slipCtx.lineWidth = 2
    slipCtx.beginPath()
    slipCtx.moveTo(cx[i], cy[i])
    slipCtx.lineTo(ex, ey)
    slipCtx.stroke()

    // Arrowhead
    if (mag > 0.1) {
      const angle = Math.atan2(dy, dx)
      slipCtx.fillStyle = color
      slipCtx.beginPath()
      slipCtx.moveTo(ex, ey)
      slipCtx.lineTo(ex - ARROW * Math.cos(angle - 0.4), ey - ARROW * Math.sin(angle - 0.4))
      slipCtx.lineTo(ex - ARROW * Math.cos(angle + 0.4), ey - ARROW * Math.sin(angle + 0.4))
      slipCtx.closePath()
      slipCtx.fill()
    }

    // Corner label + slip magnitude + Fz readout
    slipCtx.fillStyle = '#666'
    slipCtx.font = '10px monospace'
    slipCtx.textAlign = 'center'
    slipCtx.fillText(labels[i], cx[i], cy[i] - 32)
    slipCtx.fillStyle = color
    slipCtx.fillText(mag.toFixed(1) + ' m/s', cx[i], cy[i] + 38)
    const fz = wd.fz ?? wd.fn ?? 0
    slipCtx.fillStyle = '#aaa'
    slipCtx.fillText(Math.round(fz) + ' N', cx[i], cy[i] + 50)
  }
}

/**
 * Update the Pacejka force curve plot and FL/FR operating-point dots.
 * Called once per render frame from src/main.js (OUTSIDE the fixed-timestep accumulator —
 * constraint #10). Early-returns when the canvas is hidden for performance (T-03-09).
 *
 * Curve: normalized (no Fz multiplication) — y = sin(C * atan(Bx - E*(Bx - atan(Bx)))), Bx = B·s/v_ref,
 * over slip-VELOCITY magnitude s ∈ [0, 1.5·v_ref] m/s at 200 samples.
 *
 * Operating-point dots: FL (index 0) and FR (index 1). Colored by |fNorm|:
 *   < 0.5  → green  (#00ff88)
 *   < 0.8  → orange (#ffaa00)
 *   >= 0.8 → red    (#ff2222)
 *
 * @param {object} vehicleState — read vehicleState.wheelDebug[0].sa, wheelDebug[1].sa (slip velocity, m/s)
 * @param {object} params       — read pacejkaB, pacejkaC (clamped), pacejkaE, tireSlipVelRef
 */
export function updatePacejkaCurve (vehicleState, params) {
  // T-03-09: early return when hidden — no canvas work per hidden frame
  // null-guard: protects against calls before initDebug has run
  if (!plotCanvas || !plotCtx || plotCanvas.style.display === 'none') return

  const W = plotCanvas.width
  const H = plotCanvas.height

  plotCtx.clearRect(0, 0, W, H)

  // Read params — C hard-clamped to [1.0, 1.99] (T-03-07 / constraint #3)
  const B    = params.pacejkaB
  const C    = Math.max(1.0, Math.min(1.99, params.pacejkaC))
  const E    = params.pacejkaE
  const vRef = params.tireSlipVelRef || 1.0

  // Plot-area margins reserve space for axis labels so they never overlap the curve.
  const ML = 4, MR = 6, MT = 10, MB = 16
  const plotW = W - ML - MR
  const plotH = H - MT - MB

  // Draw normalized Pacejka force-magnitude curve over slip-velocity magnitude [0, 1.5·v_ref] m/s.
  // Range is 1.5·v_ref (was 3·v_ref) → 2× horizontal zoom so the low-slip peak region reads clearly.
  // (Plotting |F|/(μ·Fn·D) vs |s| — slip-velocity formulation. wheelDebug[i].sa stores
  // slip-velocity magnitude in m/s since the tire model rewrite.)
  const SAMPLES = 200
  const SV_MIN = 0
  const SV_MAX = 1.5 * vRef
  const SV_RANGE = SV_MAX - SV_MIN

  // Coordinate transforms into the margined plot area.
  const xToPx = (sv) => ML + (sv - SV_MIN) / SV_RANGE * plotW
  const fToPy = (f)  => MT + plotH * (1 - f)  // f=0 → bottom, f=1 → top

  // Normalized Pacejka force magnitude at a given slip velocity.
  const fNormOf = (sv) => {
    const Bx = B * (sv / vRef)
    return Math.sin(C * Math.atan(Bx - E * (Bx - Math.atan(Bx))))
  }

  // Trace the curve and track the peak-friction slip point in the same pass.
  let peakSv = 0, peakF = -Infinity
  plotCtx.beginPath()
  plotCtx.strokeStyle = '#44ff88'
  plotCtx.lineWidth = 1.5
  for (let i = 0; i < SAMPLES; i++) {
    const sv = SV_MIN + (i / (SAMPLES - 1)) * SV_RANGE
    const fNorm = fNormOf(sv)
    if (fNorm > peakF) { peakF = fNorm; peakSv = sv }
    const px = xToPx(sv)
    const py = fToPy(fNorm)
    if (i === 0) plotCtx.moveTo(px, py)
    else plotCtx.lineTo(px, py)
  }
  plotCtx.stroke()

  // Peak-friction marker: dashed vertical line + numeric slip-velocity label.
  const peakPx = xToPx(peakSv)
  plotCtx.save()
  plotCtx.strokeStyle = '#ffcc00'
  plotCtx.lineWidth = 1
  plotCtx.setLineDash([4, 3])
  plotCtx.beginPath()
  plotCtx.moveTo(peakPx, MT)
  plotCtx.lineTo(peakPx, MT + plotH)
  plotCtx.stroke()
  plotCtx.restore()

  plotCtx.fillStyle = '#ffcc00'
  plotCtx.font = '9px monospace'
  plotCtx.textBaseline = 'top'
  plotCtx.textAlign = 'left'
  const peakLabel = `peak ${peakSv.toFixed(2)} m/s`
  const labelW = plotCtx.measureText(peakLabel).width
  // Flip label to the left of the line if it would run off the right edge.
  plotCtx.fillText(peakLabel, (peakPx + 3 + labelW > W) ? peakPx - 3 - labelW : peakPx + 3, MT)

  // Draw operating-point dots for FL (index 0) and FR (index 1)
  for (const i of [0, 1]) {
    const sv = vehicleState.wheelDebug?.[i]?.sa || 0   // |slip velocity| in m/s
    const fNorm = fNormOf(sv)
    const px = Math.max(ML, Math.min(W - MR, xToPx(sv)))
    const py = fToPy(fNorm)

    const pct = Math.abs(fNorm)
    const color = pct < 0.5 ? '#00ff88' : pct < 0.8 ? '#ffaa00' : '#ff2222'

    plotCtx.beginPath()
    plotCtx.arc(px, py, 4, 0, Math.PI * 2)
    plotCtx.fillStyle = color
    plotCtx.fill()
  }

  // Axis labels
  plotCtx.fillStyle = '#88aa99'
  plotCtx.font = '9px monospace'
  plotCtx.textBaseline = 'top'
  plotCtx.textAlign = 'left'
  plotCtx.fillText('norm |F|', ML, 0)                          // y-axis: normalized force
  plotCtx.textAlign = 'center'
  plotCtx.fillText('slip vel (m/s)', ML + plotW / 2, H - 9)    // x-axis title
  plotCtx.textAlign = 'right'
  plotCtx.fillText(SV_MAX.toFixed(1), W - MR, H - 9)           // x-axis max tick
}
