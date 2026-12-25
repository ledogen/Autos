/**
 * src/main.js — AUTOS entry point: the glue.
 *
 * Owns boot order and wiring, not behavior — each subsystem lives in its own module:
 *  - renderer / scene / lights / shadow cascades, and the menu stage that fronts every load
 *  - constructing and cross-wiring the world systems (terrain, roads, water, props, physics engine)
 *  - world rebuilds: seed change, road/terrain parameter changes, spawn resolve and truck re-seat
 *  - queryContacts — the analytic wheel-contact query stepPhysics is given
 *  - story-mode UI: POI/camp/mission/paper-route panels, wallet, energy meter, rank timer
 *  - the fixed-timestep accumulator loop (physics at PHYSICS_DT, render interpolated)
 *
 * No gate EXECUTES this file (a few source-scan it via extraDeps) — verify behavior in the browser.
 *
 * Conventions: see docs/GLOSSARY.md
 * Forbidden patterns: Euler angles for body rotation (quaternion only); importing the physics
 *                     engine from anywhere but src/physics-engine.js.
 */

import * as THREE from 'three'
import { bearingWord, formatDistance, formatMph, pricePerVolume, setUnits } from './units.js'   // FEAT-332 (DEC-519): every distance the player reads is miles / feet
import { LiveExposure } from './exposure.js'
import { RANGER_PARAMS } from '../data/ranger.js'
import { stepPhysics, createVehicleChassis, classifyImpactRegion, readRimStrikes, setBodyRestitution, setBodyGrip, setBedGrip, syncChassisMass, rollBalance, resetStepCarry, CHASSIS_PROFILE } from './physics.js'
import { HiLift, basin, rollDeg } from './hilift.js'
import { DEFAULT_VEHICLE_MODEL } from '../data/vehicle-models.js'   // the hero truck's open-bed collider
import { createPhysicsEngine, GROUP_STATIC, GROUP_ROAD, GROUP_TERRAIN } from './physics-engine.js'
import { TerrainPhysics, RoadPhysics, PropPhysics, PoiPhysics } from './terrain-physics.js'
import { RockslideDirector, storySlideLines, storySlideGate } from './rockslide.js'   // FEAT-26: rock slides (DEC-400, DEC-425)
import { BossSlide, buildBossWorld, heapLenM, sparedOnWay, campOffer, LegSlides, legSignSpots, bossClock, takeSkipH, failSkipH, BypassGuard, failRun } from './boss-slide.js'   // FEAT-326 PROTOTYPE: the blasting-run boss (slice 4: its roads; slice 5: the camp, the leg's slides)
import { DebrisSystem, bedDropPoints, inBedWell, strapPose, cubeLayout, STACK_RADIUS, BARREL_CUBE_SIDE, BARREL_CUBE_LAYERS } from './debris.js'
import { PhysicsWireframes } from './physics-debug.js'
import { getWheelPosition, computeStaticEquilibrium } from './suspension.js'
import { makeQueryContacts, _triContacts } from './world-contacts.js'   // the wheels' and body's contact query (FEAT-70 tire cylinder inside)
import { makeFuelState } from './fuel.js'
import { makeVehicleState } from './vehicle-state.js'   // FEAT-41: the canonical vehicleState shape, shared with the menu stage
import { MenuStage, buildLiftRock, dropBedRock, SHOW, createMenuOrbit, showSteps } from './stage.js'                  // FEAT-41: the live 3D scene behind the menu AND every load
import { DamageModel, DAMAGE_PARAMS, WHEEL_IDS, TIRE_IDS, TRACK_IDS, fatalMph } from './damage.js'    // SM-3: component condition model
import { truckConfig, loadVerdict, tireCondCap, massLimits } from './load-verdict.js'   // FEAT-112: fits / warning / overload
import { DamageHUD } from './damage-hud.js'                 // SM-3: the diagnostic condition readout (debug panel)
import { DamageScreen, bandColor } from './damage-screen.js'   // FEAT-90: the player's damage pictogram (V, park-gated)
import { parkPrompt, leavePrompt, endJobPrompt, keycap, hintPark } from './park-badge.js'        // FEAT-90 / FEAT-322: the "park [Space] …" prompt
import { updateVehicle, setLaunchHold, setParkLock, setThrottleCut, setControlAttenuation, setSteerRateScale } from './vehicle.js'
import { PARK_SPEED, atRest } from './park-brake.js'
import { makeIgnitionState, keyPosition, seized, catchTime, OFF as IGN_OFF, RUNNING as IGN_RUNNING, CRANKING as IGN_CRANKING } from './ignition.js'
import { updateCamera, stepCockpitHead, getCameraMode, getFreecamPosition, getFreecamYaw, exitFreecam, placeFreecam, setCameraFocus, setCameraViews, setCameraBoomProbe, setAimMode, isAiming, isPadLooking, snapCamera, getOrbitAngles, getDrawnView } from './camera.js'
// Dev handle (mirrors window.terrain / window.sky): jump the freecam to a spot for visual troubleshooting.
// window.__view(x, y, z, yaw, pitch) — used by test/screenshot.mjs (headless CDP) and the browser console.
window.__view = placeFreecam
window.__chase = exitFreecam   // FEAT-414: test/feat414-shots.mjs hands the camera back to the chase cam between framed shots
// PERF-07 measurement handles (lazy getters — survive seed rebuilds): the headless CDP perf
// harness toggles prop shadow casting and reads renderer.info through these.
window.__props = () => propSystem
window.__renderer = () => renderer
import { makeBoomProbe } from './camera-boom.js'
window.__cam = () => camera   // INFRA-07: test/cdp-smoke.mjs reads the chase heading after a freecam exit (R-11)
import { createFilmCam } from './film-cam.js'   // FEAT-399: the filming rigs (dev tool, debug panel -> Filming)
import { initDebug, updatePacejkaCurve, updateTravelBars, updateSlipVectors, setDebugLockout, setDebugSeed, syncDebugLive } from './debug.js'
import { captureFrame, toggleRecording, openInitialCondition, isRecording, setCaptureContext, downloadJSON } from './logger.js'
import { buildPlaceCapture } from './capture.js'
import { ensureEngineAudio, updateEngineAudio, setEngineAudioEnabled, setEngineAudioVolume, setEngineAudioTuning, setAudioPageActive, getAudioContext, startCrankAudio, stopCrankAudio, playCatchAudio, STARTER_TRIM, playKeyOffAudio, playSputterPop, setCabView, setInTunnel, setTunnelReverb, setExhaustIr } from './engine-audio.js'
import { ensureTireAudio, updateTireAudio, setTireAudioEnabled, setTireAudioVolumes, playTireBlowout } from './tire-audio.js'
import { ensureWindAudio, updateWindAudio, setWindAudioEnabled, setWindAudioVolume } from './wind-audio.js'
import { TerrainSystem, GROUND_LOOKS } from './terrain.js'
import { FAR_HAZE_K, farLook } from './terrain-far.js'   // PERF-59: where the far ring's fog closes; the ground reading its rocks stand by
import { RoadSystem, CHUNK_SIZE, ROAD_ROUTER_VERSION, BORE_SHADE_DEEP } from './road.js'
import { perfAdd, perfMark, perfDump, perfReset, perfSnapshot, perfEnableUserTiming, perfFrameDt,
         perfEnableHitchLog, perfFrameBegin, perfFrameEnd, perfHitchReport, perfHitchDump, perfHitchReset, perfEvent } from './perf.js'  // ?prof / ?hitch profiler (D-arc / PERF-08 / PERF-26)
let _perfFrame = 0  // frame counter for the ?hitch/?prof auto-dump at load
let _firstFrameMarked = false  // first animate frame: perf mark (init vs loop time) + one-time hand-offs
import { RoadMeshSystem, boreMaterials } from './road-mesh.js'
import { DustSystem, SUN_SHADE_UNIFORMS } from './dust.js'
import { TireSmokeSystem } from './smoke.js'
import { DirtSpraySystem } from './dirt-spray.js'
import { CloudSystem, CLOUD_PARAMS } from './clouds.js'   // FEAT-335: instanced low-poly cumulus to the horizon
import { SkySystem, SKY_CYCLE, nightWeight } from './sky.js'   // the sky, its sun/moon/stars, the daylight and the sky fog — one atmosphere
import { MENU_PLACES, MENU_CAM, menuCamLocal, menuLensShiftMm, uiZoom } from '../data/menu-places.js'   // FEAT-365: the menu world's place and shot
import { parseWorldSeed, seedFor, rerollSeed } from './seed.js'
import { applyWorld, activeWorld, worldTag, formatWorldCode, parseWorldCode, presetOf, WORLD_PRESETS, KNOBS } from './world-presets.js'   // FEAT-41: the world knobs — part of the world's identity
import { initHints, hintsNewRun, hintFire, hintUse, hintsSeen, hintsReset, hintLoadingHtml, placeHint } from './hints.js'   // FEAT-395: first-time hints + the how-to page
import { loadSettings, saveSettings, ORBIT_HOLD_NEVER } from './settings.js'   // FEAT-41: the player's saved choices
import { DIFFICULTY_ROWS, DIFFICULTY_PRESETS, CLASSIC_RULES } from '../data/difficulty.js'   // FEAT-296: the difficulty rows
import { applyRules, legalRules, rulesLine, addRulesGui } from './difficulty.js'   // FEAT-296: a run's rules — run state, never the world's
import { createFrameCap, createFpsMeter } from './frame-cap.js'   // PERF-48 / BUG-169: the render cap skip decision (pure, gated)
import { putRun, putTruck, loadTruck, loadTrucks, truckName, loadRun, hasRun, clearRun, claimRun, runTaken, logBoard } from './save.js'   // FEAT-42: the run's one rolling save
import { fitTransmission } from './drivetrain.js'          // FEAT-41: the gearbox run setting
import { pad, PAD_PARAMS, BINDINGS, cardButton, steerCurve, padOf, padRoleName, padBByMotion } from './gamepad.js'        // FEAT-41: steering assist + the binding chart
import { initMenuNav } from './menu-nav.js'               // FEAT-41: arrows/Enter (and the pad) drive the menus
import './hud-menu.js'                                     // the pad's B-hold icon menu (registers pad.hudMenu)
import { initTutGate, stepFor, allows, betweenFor, storeShut } from './tut-gate.js'   // FEAT-288 P2: the tutorial's lock and highlight
import { createVehicleModel } from './vehicle-model.js'
import { switchLights, lightStates, buildLightState, installLightSkip } from './light-set.js'   // BUG-344: which lamps and point lights are in the scene
import { Map2D } from './map2d.js'                       // FEAT-16: 2D top-down map dev/validation overlay
import { GaugeCluster } from './cluster.js'              // FEAT-49: 1992 Ranger gauge cluster overlay
import { MissionSystem, REGION_MARGIN, secPerGameH, routeLeftM, joinLegs } from './mission.js'  // story mode (beta)
import { LabSystem, initLabUi, _renderLabUI, _gridGroundPlane } from './lab.js'                     // FEAT-31: isolated flat testing lab + timing gates
import { StorySystem, REGION_RADIUS_M, REGION_WARM_RADIUS_M } from './story.js'   // FEAT-43: sandboxed Story Mode gamemode (seed entry + frozen region)
import { validateArea, discArea, unplayableReason } from './world-validate.js'   // BUG-56 C: is this seed playable at all?
import { PoiSystem, POI_PARAMS, poiTopY, dropZoneWorld, overDropZone, onPoiGround, satSolid, knockMass, towSeat, startSeat } from './poi.js'         // FEAT-46: story-mode POIs on lay-by pads
import { driveRibbon } from './road-carve.js'   // FEAT-302: a set-back pad's gravel driveway (drawn + collider)
import { _hexLin } from './terrain-texture.js'   // FEAT-302: the terrain's cut-bench color for the gravel driveway
import { HAUL_PAR_SLACK, HAUL_BUNDLE_KG, FREIGHT_PAR_SLACK_PER_KG, FREIGHT_TIP_MULT, BONUS_LEG_MIN_M, THINGS, LINE_SUPPLY } from '../data/offers.js'   // FEAT-88/96: a loaded job's par is longer
import { FREIGHT, smallLoad } from '../data/freight.js'          // FEAT-96 scaffolding: the debug "Load Cargo" list
import { PROP_MODELS, knockSpec, satPieces } from '../data/prop-models.js'   // …and each load's strap-free width
import { DaySystem, DAY_PARAMS, clockHeld } from './day.js'   // FEAT-47: story-mode day clock (drives the sky)
import { EconomySystem, ECONOMY_PARAMS, formatDeeds, deedLabel, formatMoney, payRange, runEconomy, rankTable, missionDockLines, dockAt, expeditionGrade, gradePoints, econDayOf, dayTier } from './economy.js'  // FEAT-53: payout, wallet, good deeds; FEAT-138 per-type rank thresholds; FEAT-139 fragile lines
import { STAGE_COLOR, RANK_COLOR } from './ui-colors.js'   // INFRA-19: the HUD color tables
import { InventorySystem, runInventory, entryKg, startingPack } from './inventory.js'   // FEAT-122: what the player owns this run
import { runWorldItems, place, rest, near, planGap, take as takeWorldItem, restoreWorldItems, REACH_M } from './world-items.js'   // FEAT-143: dropped on the ground
import { ITEMS, foodSatietyH } from '../data/items.js'
import { FAMILY_LABEL } from '../data/map-icons.js'   // FEAT-274: the offer card's job-type diamond
import { prepLines, onCrewList, PREP_TEXT, BOSS_LOAD } from './boss-prep.js'   // FEAT-326 slice 11: the preparation card's list
import { PartsSystem, runParts, modModels } from './parts.js'       // SM-3: what is bolted onto the truck this run
import { ServiceCenter } from './service.js'              // SM-3: repairs and part swaps at an auto shop
import { ServiceScreen, outlookLine } from './service-screen.js'
import { startShelves, shelf, shelfPrice, take as takeShelf, shelfName, nextStockH, runShelves, SHOP_TYPES } from './shop-stock.js'   // FEAT-137: each shop's rotating shelf; R-24 the new-stock clock; FEAT-104 the storefronts
import { PARTS } from '../data/parts.js'   // SM-3: which inventory entries are tires; roadside labor
import { TIER, VENDOR } from '../data/shop-stock.js'   // FEAT-378: the shelves' tier sliders (Economy folder)
import { recoveryCard, tireServiceQuote, tireService, fitSpare, spareFitHours, swapCorners, swapCornerHours, plugTire, plugMethods, PLUG_H, fitRoadside,
  FIELD_REPAIR, fieldRepair, fieldRepairable, fieldRepairTo, pourCan } from './recovery.js'   // SM-3: the Recovery card + roadside tire work
import { rollJalopy } from './jalopy.js'   // SM-3: the run's starting truck (SM-INV-7)
import { InventoryScreen, condLine } from './inventory-screen.js'   // FEAT-122: Tab screen + quick keys 1–4
import { OfferBoard, formatGameDuration, formatDue, gateText, gateLine, stockPrice, itemCost, itemPrice, deedRule, personLabel } from './offer-board.js'   // FEAT-67: the mission board; R-17 the promise lines
import { CampSystem, CAMP_PARAMS, VIBE_W, vibeAssist, vibeParts, campFastLine } from './camp.js'  // FEAT-45: story-mode dispersed-camping zones
import { CampfireFx } from './campfire.js'   // FEAT-66 fire slot: ASSET-24 + flames/light
import { whoAt, standPeople, figureKey } from './people.js'   // DEC-836: who stands at a POI
import { figureFor } from './portraits.js'
import { Puppet } from './people-rig.js'   // FEAT-427: the idle, the wave, the cards' poses
import { CampGear, slotXZ, guestView } from './camp-gear.js'   // FEAT-66: the packed camp gear on the pad
import { initRunHud, _previewEat, _previewJob, _updateEnergyMeter, _updateRankTimer, _updateJobDue, _updateJobPromise, _jobBeat, _jobDueText, _liveDueH } from './run-hud.js'   // QUAL-38 step 5: the scrollers, promise lines, job-due text
import { initScenarioView, _clearScenarioColumns, _buildScenarioColumns, _seatScenarioColumns, _syncScenarioColumns, _renderScenarioUI, _renderPaperScenarioCard } from './scenario-view.js'   // QUAL-38 step 6: the scenario's columns, HUD and result cards
import { initDialogueView, _renderDialogue, paintAdvance, _dlgFill } from './dialogue-view.js'   // QUAL-38 step 3: the dialogue card's DOM
import { BEAT, beatDue, shopBeat, doorLine, doorMood, rideLine } from './story-beats.js'   // FEAT-396: when a free-play story beat is due
import { DialogueSystem, liveS } from './dialogue.js'   // FEAT-61: sequential character cards; FEAT-288 P8: the speaker slide
import { PAPER_ROUTE_INTRO, RUN_INTRO, FIRING, MOM_CALL, LARRY_CALL, PAYCHECK, LARRY_PACK, MAP_AGAIN, SKIP_HOME, TUT, BEATS, CAMP_GATE, DLG, MIDNIGHT, PHONE } from '../data/dialogue.js'
import { rollPaint, paintHex } from '../data/factory-paints.js'   // FEAT-241
import { TUTORIAL, packToss, flatDue, FIRING_CAM, TUT_JOB, TUT_TOPUP, DRIVE_CALLS, callDue } from '../data/tutorial.js'   // FEAT-184: the tutorial seed (DEC-149); FEAT-288 P6: the firing's orbit
import { landingSpot, launchVelocity, PaperThrows, THROW_PARAMS } from './throw.js'   // FEAT-61/277: the thrown roll
// FEAT-61: the paper route — Larry's route, its one par, and the flat-rate settlement.
import { PaperRouteSystem, runPaper, resetPaperRun, stockForTier,
         planRoundJob, customersForTier, PAPER_PARAMS, roadOrigin, TourGuide, StrayGuide, routeEndDoor, accuracyTier } from './paper-route.js'
import { damageLine, knockLine, careLine, deedMoveLine, rankGapLine, rankAxisLine, ITEM_LOST, towLine, morningLine, skipLine, clockText, rotLines, closedRoadLine, heldNames } from './feedback-lines.js'   // FEAT-410, BUG-334 (DEC-765, DEC-767)
import { AlertCycle, pollWords, wearLevel, tireWornLevel, engineLevel } from './alerts.js'   // DEC-287: the HUD alerts area cycles its open alerts
import { GpsSystem, addGpsGui } from './gps.js' // FEAT-39: GPS assist (in-world route arrows)
import { WIND, patchCurtain } from './wind-trail.js' // FEAT-414/415: the wind look's switch + clock, and the zone curtains' wind patch
import { _esc, _jobBand, _jobCardHtml, _moves, _stampAccepted, _lineRows, _revealResult, _totalLine, _expiredCard, _abandonedCard, _upgradeRows, _rankChip, _doorRow } from './job-card.js'   // QUAL-38 step 2: the job / result card HTML
import { formatTime, amountGrade, gradeRun, rankBand, fragilePar, clockPar } from './par.js'   // FEAT-29 par time formatting; FEAT-87 rank bar fallback bands; FEAT-138 haul/freight letter
import { SCENARIOS } from '../data/scenarios.js'   // FEAT-62: authored scenarios
import { ScenarioSystem, CIRCUIT_LAPS, boardKey } from './scenario.js'   // FEAT-62: countdown / gates / finish rules; FEAT-363 circuits
import { Leaderboard, localStore } from './leaderboard.js'             // FEAT-62: best times (save-file hook in its header)
import { FuelStop, towPrice, towHours, fuelDeliveryQuote, stationPriceFactor, drumPositions } from './fuel-stop.js'   // FEAT-50: the pump visit + the tow; FEAT-209 each station's price
import { playGallonClick, playShutoff, playRegister, setPumpFlow, setPumpMotor, playGlug } from './pump-audio.js'
import { ensureSamples, playSample, setBed, playStrapTighten, playStrapBreak, playPianoHit, playHandbrake, stepShopAmbience, shopAmbienceAt } from './sample-audio.js'   // FEAT-344: the recorded takes
import { makeBirdsFade, stepBirdsFade } from './birds-fade.js'
import { playGearGrind, ensureReverseWhine, setReverseWhine, updateReverseWhine } from './gearbox-audio.js'   // FEAT-126: a missed shift grinds
import { ensureKnockAudio, setKnockAudio, updateKnockAudio, playSeizeBang, KNOCK_FROM } from './knock-audio.js'   // FEAT-162: the dying engine
import { setShakeOn, noteHit, stepHitFeedback } from './hit-feedback.js'   // FEAT-367 (DEC-651)
import { padHit, stepPadRumble, flushPadRumble, RUMBLE_PARAMS } from './pad-rumble.js'   // FEAT-247
import { stepContactAudio, setContactAudio, playImpact } from './contact-audio.js'   // FEAT-120: bump stop, landing
import { ensureAmbientAudio, updateAmbientAudio, setAmbientAudio, playBushCrash } from './ambient-audio.js'   // FEAT-120: crickets, grass
import { playPaperThrow, playPaperSlap, setResultAudio } from './result-audio.js'
import { setPhoneAudio } from './phone-audio.js'   // FEAT-288 P7: the phone's ring and flip-shut   // FEAT-120 / FEAT-131 P1: the result card's sound
import { stepRockSlideAudio, playRockBlast } from './rockslide-audio.js'   // FEAT-379: the slides' beds, impacts and the recorded blast
import { stepFuseAudio, playBlast } from './charge-audio.js'   // FEAT-341 PROTOTYPE: the charge's fuse and blast
import { playCargoHit } from './glass-audio.js'   // FEAT-97 cargo hits
import { makeFragile, makeKnock, makePianoRing, protectRow, padWarning, feltG, onePctG, tenPctG, meterPos } from './fragile.js'   // FEAT-97: a fragile load's condition
import { snapshotRoadParams } from './road-network-worker.js'   // spawn memo key: the params the router actually reads
import { RoadNetworkClient } from './road-network-client.js'  // PERF-30: whole-network build Worker (routing + plan layer off-thread)
import { loadMenuBake, decodeMenuBake, menuBakeFits } from './menu-bake.js'   // PERF-58: the menu seat's baked road network
import { PropSystem } from './props/prop-system.js'        // FEAT-06: procedural trees/rocks/bushes
import { StreamMotion } from './stream-priority.js'         // PERF-33: travel direction + jump detection for streaming order
import { StreamBudget } from './stream-budget.js'           // PERF-33: one shared per-frame streaming budget
import { createGenHold } from './gen-hold.js'              // PERF-33: the freeze guard's hold/warn timing (pure)
import { ClutterQueue } from './clutter.js'                // FEAT-278: world clutter streams in after the loading screen
import { markRoadSurfaces } from './road-surface.js'   // FEAT-423 (DEC-838): which roads are gravel or dirt
import { placeRoadSigns } from './road-signs.js'          // FEAT-72 (DEC-501): warning signs derived from the road
import { placeRoadside } from './roadside.js'             // DEC-837: a few cones, barriers and farm things on the shoulder
import { scatterTreePositions } from './props/prop-scatter.js'  // FEAT-45: read-only tree re-roll (camp shade score)
import { ShadowBakeSystem, ATLAS_N, TILE_PX, shearFromSun } from './props/prop-shadow-bake.js'  // PERF-07: baked prop-shadow atlas
import { TerrainBake } from './terrain-bake.js'   // PERF-48 lever 6: far terrain baked into an atlas (DEC-234)
import { installShadowEdgeFade, installNearShadowCoupling } from './shadow-fade.js'   // QUAL-18 edge fade · BUG-78 near/far coupling
import { addPropGui } from './props/prop-debug.js'         // FEAT-06: live tuning folder (self-contained)
import { lampsOn, homeLamps, shopLamps, setGlow, PORCH, porchOn, addPorchLamp } from './poi-night.js'   // FEAT-214: POI night lights; DEC-844: mom's porch
import { PumpFaces } from './pump-face.js'   // FEAT-233: the pump in use shows the sale on its own face
import { loadedModels, modelsPending, kindMaterials, spawnModel, getModel } from './model-service.js'            // FEAT-59: hand-modeled asset import service
import { clearLanding, solidRects, placedRects, placedRect, propRects, modelHalf, restoodInside, TRUCK_TOP_M } from './landing.js'   // BUG-286: put-downs land clear
import { siteTargets, siteStops, sitePar, DEMOLITION_PARAMS, TARGET_TYPES } from './demolition.js'   // FEAT-65: where a demolition job's targets stand
import { FLORA_PARAMS } from '../data/flora.js'
import { WaterSystem } from './water.js'                   // FEAT-22/17/18: ponds + streams detection (leaf, injected heightFn)
import { WaterRenderer } from './water-render.js'          // FEAT-17/18: pond discs + stream ribbons
import { autoDrive } from './auto-drive.js'                   // FEAT-293 (DEC-428): the debug panel's driving AI
import { runLog, scalars } from './run-log.js'             // FEAT-242 (DEC-358): the opt-in run log — every call below is behind runLog.on

// World seed — the URL's ?seed= when it names one, else a fresh random world. There is no default
// seed (owner, 2026-11-06): any world the player did not pick (the one built behind the menu, free roam
// after the lab, `?nomenu=1`) is a new one each boot. The seed shows in the pause menu's world code.
// Seed 6 is a test seed: the harnesses in test/ pass ?seed=6 when they want it.
// Plan 04: changed to `let` so debug panel seed field can mutate it (SEED-04).
// Refreshing the same ?seed= URL reproduces the same terrain (SEED-01/03).
const _urlParams = new URLSearchParams(window.location.search)
const _urlSeed = _urlParams.get('seed')
// PERF-08 harness flags: ?prof=1 exposes the window.__q/__ri/__perfData/__lever dev handles +
// mirrors perf buckets into performance.measure (trace user_timing). ?noaa=1 disables MSAA at
// renderer construction (AA can't toggle live — context creation flag). Zero cost when absent.
const _PROF = _urlParams.get('prof') === '1'
const _NOAA = _urlParams.get('noaa') === '1'
// PERF-48 lever 6 (DEC-234): the far-ground terrain bake is on by default; ?terrainBake=0 is the A/B off switch
// (never constructed → the live shader everywhere, the pre-bake look and cost).
const _terrainBakeOff = _urlParams.get('terrainBake') === '0'
// FEAT-418: ?groundLook=N boots on a ground-look option (terrain.js GROUND_LOOKS; the debug switch flips it live).
if (GROUND_LOOKS[Number(_urlParams.get('groundLook'))]) {
  RANGER_PARAMS.terrainGroundLook = Number(_urlParams.get('groundLook'))
  FLORA_PARAMS.scatter.zoneRocks.gravel = GROUND_LOOKS[RANGER_PARAMS.terrainGroundLook].gravel ?? 0
}
if (_PROF) perfEnableUserTiming()
// PERF-26: ?hitch=<ms> turns on per-frame hitch attribution at that frame-period threshold (?hitch=1
// takes the default 24 ms). Independent of ?prof so it can be left on during ordinary play — the only
// per-frame cost is two Map writes. ?prof=1 implies it. Read back with __hitchDump() / __hitches().
const _hitchArg = _urlParams.get('hitch')
const _HITCH = _hitchArg !== null || _PROF
if (_HITCH) perfEnableHitchLog(Number(_hitchArg) > 1 ? Number(_hitchArg) : 24)
// FEAT-365 (DEC-637, amending DEC-058 for the menu only): the world behind the main menu is the PINNED menu place's
// seed (data/menu-places.js; `?menuplace=<row>` picks a row), the truck seated there under a fixed camera. A link's
// ?seed= keeps its own world (DEC-483: the setup page reuses it), and ?nomenu=1 boots a random one as before.
const MENU_PLACE = MENU_PLACES[Number(_urlParams.get('menuplace')) || 0] ?? MENU_PLACES[0]
const _menuPinned = !_urlSeed && !_urlParams.has('nomenu')
// PERF-58 (DEC-638, DEC-711): the menu seat's road network is baked (data/menu-network.json, test/menu-bake.mjs). Fetched now,
// read at the seat (_reseatTruckAtSpawnInner); any other world builds cold (DEC-057).
const _menuBakeText = _menuPinned && MENU_PLACE === MENU_PLACES[0] ? loadMenuBake() : null
let _seedString = _resolveSeed(_urlSeed ?? (_menuPinned ? MENU_PLACE.seed : null))   // current seed STRING (reference for captures; numeric worldSeed drives repro)
let worldSeed = parseWorldSeed(_seedString)

// Capture stream-center ring (Phase 4/5): last N stream centers, for event/tear reproduction. Cheap —
// pushed only when the center moves a meaningful distance. Not required for PLACE repro (the road is
// window-invariant since Phase 2/3) but free insurance for the event class.
const _streamCenterRing = []
const _STREAM_RING_MAX = 240
function _trackStreamCenter (t, x, z) {
  const last = _streamCenterRing[_streamCenterRing.length - 1]
  if (last && Math.hypot(x - last.x, z - last.z) < 16) return  // only log meaningful moves
  _streamCenterRing.push({ t, x, z })
  if (_streamCenterRing.length > _STREAM_RING_MAX) _streamCenterRing.shift()
}

// TerrainSystem instance — declared at module scope so queryContacts
// can access it by reference. Initialized after scene exists (below initDebug).
let terrainSystem = null

// RoadSystem instance — declared at module scope so the lil-gui callbacks (onRoadParamChange)
// can access it. Initialized after TerrainSystem exists (requires scene).
let roadSystem = null

// RoadMeshSystem instance — declared at module scope so re-stream callbacks can clear it.
// Initialized after both terrainSystem and roadSystem exist.
// Provides the visual ribbon mesh (SURF-01) with crown + camber (SURF-03).
let roadMeshSystem = null

// FEAT-06: PropSystem — procedural trees/rocks/bushes. Decoupled from road/terrain; we inject the
// real samplers at construction. The factory reads the module-scope terrain/road systems at CALL
// time, so it stays correct across the seed-rebuild reassignment below. _propRing ≤ terrain ring.
let propSystem = null
// PERF-06: prop render radius in chunks — written by applyQuality (Low=1, Normal/High=2, Ultra=3),
// read by the frame loop's propSystem.update(). Mutable so the Quality selector can thin out props.
let _propRing = 2
// PERF-21: billboard-only outer prop ring (trees-as-impostors out to the built terrain edge).
let _bbRing = 3

// FEAT-22/17/18: WaterSystem (pond/stream detection over RAW carve-free height) + its renderer.
// Like props: decoupled leaves, samplers injected at construction, rebuilt on seed change.
let waterSystem = null
let waterRenderer = null
// BUG-32: water render bbox tracks the TERRAIN draw distance (ring × 64 m chunks + one chunk
// of margin) instead of a fixed 640 m — unclipped ribbons used to hang in the void past the
// loaded terrain. Reads the live ring so quality-preset changes (applyQuality → setRingRadius)
// take effect on the next sync.
const waterSyncRadius = () => ((terrainSystem?._ringRadius ?? 2) + 1) * 64
// Pond exclusion discs [x, z, r, …] for the road router — the play/map RoadSystems and the network
// Worker client all read this one builder. Reads module-scope waterSystem at CALL time.
// `seed` (the network client passes it): the world the discs are FOR — null when the water on hand
// is another world's, so a build request can never pair one seed with another's ponds (BUG-152).
function _pondDiscs (minX, minZ, maxX, maxZ, seed) {
  if (seed !== undefined && waterSystem?._seed !== seed >>> 0) return null
  if (!waterSystem) return []
  const discs = []
  for (const p of waterSystem.pondsNear(minX, minZ, maxX, maxZ)) discs.push(p.floorX, p.floorZ, p.radius + p.skirt)
  return discs
}
function rebuildWaterSystem () {
  if (waterRenderer) { scene.remove(waterRenderer.group); waterRenderer.dispose() }
  // rawHeightWorld (carve-free), NOT analyticHeight — detection was gated against raw height;
  // carve-baked height would drift pond levels off the rendered terrain surface.
  waterSystem   = new WaterSystem(worldSeed, RANGER_PARAMS, (x, z) => terrainSystem.rawHeightWorld(x, z))
  // BUG-33: the renderer suppresses ribbon spans whose water level would stand above the
  // COMPOSED driving surface (road decks/pads pulled through the channel) — inject the same
  // physics surface the wheels ride. A network can land AFTER a ribbon was built (PERF-30 adopts
  // are asynchronous), so the frame loop hands sync() the road revision and a change rebuilds them.
  // { h, blendW }: the composed surface and its road-carve blend, from ONE road resolve (S-36).
  waterRenderer = new WaterRenderer(waterSystem, {
    surfaceAt: (x, z) => { const s = { h: 0, blendW: 0 }; s.h = terrainSystem.analyticHeight(x, z, undefined, undefined, s); return s },
  })
  scene.add(waterRenderer.group)
  // FEAT-17: roads route AROUND ponds — inject the water no-go into the (current) RoadSystem as pure
  // queries/data; road.js never imports water.js. Called here so BOTH the initial wiring and every
  // seed rebuild re-inject into the fresh instances (the debounced rebuild recreates roadSystem
  // BEFORE this runs). Must precede the first roadSystem.update() so the network never streams
  // pond-crossing edges. Deterministic: both fns are pure in (seed, coords, params).
  // Closures read module-scope waterSystem at CALL time (same convention as makePropSamplers), so
  // they survive water rebuilds without re-injection.
  const waterNoGoFn = (x, z) => waterSystem.isRoadNoGo(x, z)
  if (roadSystem) roadSystem.setWaterNoGo(waterNoGoFn, _pondDiscs, (x, z) => !!waterSystem.streamChannelAt(x, z).stream)
  // The map's own read-only RoadSystem must route with the identical exclusion (it validates the
  // network the player drives).
  map2d.setWaterNoGo(waterNoGoFn, _pondDiscs)
  // The mission planner needs no injection of its own: it plans on the play instance, which was
  // handed the same exclusion two lines up. The board's memoized offer routes still hold
  // centerlines from the pre-change network, so they must go (FEAT-67).
  offerBoard?.clearRoutes()
  _dropLarryTour()
  // FEAT-18: stream channels carve the terrain (bed + banks) — inject the pure sampler into the
  // terrain height paths (see terrain.setWaterCarve for the composition + causeway rule).
  // sampleAt keeps a 1-entry windowed stream cache: physics contact queries are spatially coherent,
  // so the common case is a few bbox compares (window-invariance makes the cache safe — any window
  // covering the point yields identical streams; refetch triggers well before the pad could clip).
  const _wcWin = { x0: 0, z0: 0, x1: 0, z1: 0, streams: null }
  const WC_FETCH_R = 512, WC_EDGE = 64
  terrainSystem.setWaterCarve({
    streamsNear: (x0, z0, x1, z1) => waterSystem.streamsInBBox(x0, z0, x1, z1),
    // FEAT-24: widest possible channel half-width + bank — the stream-table fetch pad bound.
    maxReach: () => {
      const k = waterSystem.k
      return k.streamWidth * Math.max(k.widthFlatScale, 1) + k.streamBankWidth
    },
    sampleAt: (x, z, streams, raw) => {
      let list = streams
      if (!list) {
        if (!_wcWin.streams ||
            x < _wcWin.x0 + WC_EDGE || x > _wcWin.x1 - WC_EDGE ||
            z < _wcWin.z0 + WC_EDGE || z > _wcWin.z1 - WC_EDGE) {
          _wcWin.x0 = x - WC_FETCH_R; _wcWin.z0 = z - WC_FETCH_R
          _wcWin.x1 = x + WC_FETCH_R; _wcWin.z1 = z + WC_FETCH_R
          _wcWin.streams = waterSystem.streamsInBBox(_wcWin.x0, _wcWin.z0, _wcWin.x1, _wcWin.z1)
        }
        list = _wcWin.streams
      }
      return waterSystem.streamCarveSample(x, z, list, raw)
    },
  })
}
const _bushDragF = { x: 0, y: 0, z: 0 }   // FEAT-06b: reused bush soft-drag accumulator (no per-substep alloc)
// PERF-34: under ?hitch / ?prof every sampler is timed into a perf bucket (sampler.<name>) so the
// hitch report can say WHICH ground query a scatter spends its frame in (~2k calls per chunk). With
// profiling off the samplers are passed through bare — no clock reads, no bucket writes.
// FOUR arguments, not three: waterNear takes a bbox (x0, z0, x1, z1). The three-argument form of
// this wrapper (2026-09-29) dropped z1, so the live game told every chunk "no water here" and the
// scatter stopped keeping trees and rocks out of ponds and channels — invisible to the gates,
// which build their own samplers.
const _timed = !_HITCH ? (name, fn) => fn : (name, fn) => {
  const label = 'sampler.' + name
  return (a, b, c, d) => { const t = performance.now(); const r = fn(a, b, c, d); perfAdd(label, performance.now() - t); return r }
}
const makePropSamplers = () => Object.fromEntries(Object.entries({
  heightAt:    (x, z) => terrainSystem.analyticHeight(x, z),
  normalAt:    (x, z) => terrainSystem.analyticNormal(x, z),
  // FEAT-46: a POI lay-by pad counts as road here. It is graded ground with a marker on it, and a
  // tree in the middle of the pullout blocks the only thing a pullout is for.
  roadBlocked: (x, z) => !!roadSystem.queryNearest(x, z, FLORA_PARAMS.scatter.roadExclusion)
    || roadSystem.poiPadBlocked(x, z, FLORA_PARAMS.scatter.roadExclusion),
  // BUG-23: radius-aware road keep-out — true when NO road centerline is within `keepOut` m. Lets the
  // scatter inflate the mask by a prop's own bounding radius so big rocks/boulders can't overhang the
  // lane. queryNearest already sizes its tile-block search from the radius, so large keep-outs are safe.
  roadClear:   (x, z, keepOut) => !roadSystem.queryNearest(x, z, keepOut)
    && !roadSystem.poiPadBlocked(x, z, keepOut),
  // distance to the nearest road centerline (Infinity if none within 25 m) — small-rock road bands
  roadDist:    (x, z) => {
    const nr = roadSystem.queryNearest(x, z, 25)
    return nr ? Math.hypot(x - nr.point.x, z - nr.point.z) : Infinity
  },
  // FEAT-17: pond/skirt membership — the scatter rejects placements inWater (no underwater trees)
  // and keeps the skirt plantable. Reads module-scope waterSystem at call time like the rest.
  waterAt:     (x, z) => waterSystem ? waterSystem.pondSkirtAt(x, z) : null,
  // FEAT-25: stream channel membership ({inChannel,inBank,stream}) — the scatter keeps trees/rocks
  // out of the channel and BOOSTS decorative small-rock density inside it. Same call-time convention.
  streamAt:    (x, z) => waterSystem ? waterSystem.streamChannelAt(x, z) : null,
  // PERF-34: per-chunk early-out for both water samplers (see WaterSystem.waterNearBBox).
  waterNear:   (x0, z0, x1, z1) => waterSystem ? waterSystem.waterNearBBox(x0, z0, x1, z1) : { ponds: false, streams: false },
  // PERF-07: sun shear for the per-instance shadow ground-fit (shadowShearScale at prop commit).
  // Reads the live key-light direction at call time (same convention); absent headless (gates build
  // PropSystem without this key → the bake attribute stays at its flat-ground default).
  sunShear:    () => shearFromSun(skySystem.sunDirection, _sunShearScratch),
  // FEAT-85: roadside cover. roadWalk hands the scatter the road slices around a chunk (sampled
  // along the arc) so the wall stands beside the road without a nearest-road query per clump;
  // groundAt is the terrain's own green/rock/dirt reading; padBlocked keeps the cover off
  // junction aprons and lay-by pads (graded ground, not verge).
  roadWalk:    (cx, cz, stepM) => roadSystem.walkTileRoads(cx, cz, stepM),
  groundAt:    (x, z) => terrainSystem.groundAt(x, z),
  groundClassify: (slope, h) => terrainSystem.groundClassify(slope, h),   // PERF-34: the litter grid's own slope
  groundLook:  () => farLook(RANGER_PARAMS),   // the same reading, for the terrain Worker's far rocks (prop-system _syncFarForest)
  padBlocked:  (x, z, keepOut) => roadSystem.poiPadBlocked(x, z, keepOut) || roadSystem.junctionPadBlocked(x, z, keepOut),
  poiPads:     () => [...poiSystem.list(), ...poiSystem.routeHouses().map(r => r.pad)],   // the scatter dresses the ground round each (scatter.poiDress)
  // BUG-93: a tunnel mouth cuts the skin away (terrain.js tunnelCutAt — the shader's own capsule).
  // Its analytic height there is the mouth-funnel notch: rocks and grass stood on it hung in the bore.
  skinCut:     (x, z) => terrainSystem.tunnelCutAt(x, z),
  // BUG-132: a chunk scatters only once its ground is built (see PropSystem._groundReady); every later
  // change to that ground is a re-carve, and setRecarveHook (below) releases the chunk for it.
  groundReady: (cx, cz) => terrainSystem.isChunkDrivable(cx, cz),
}).map(([k, fn]) => [k, k === 'sunShear' ? fn : _timed(k, fn)]))
const _sunShearScratch = new THREE.Vector2()
const _shakePos = new THREE.Vector3(), _shakeV = new THREE.Vector3(), _shakeQuat = new THREE.Quaternion(), _shakeQ2 = new THREE.Quaternion(), _shakeAxisZ = new THREE.Vector3(0, 0, 1)   // FEAT-367

// ── BUG-71: prop road-intrusion sweeps — trigger and budget are two different problems ──────────
// PropSystem.invalidateRoadIntrusions() re-tests live placements whenever the ROADS change, because
// a scatter can only ask about runs registered in the window it ran against (see the method's
// header for why no "regenerate at time T" fix exists). It was wired to the network adopt with a
// 10-chunk round-robin budget, which is right for the driving frontier and wrong everywhere a
// WORLD arrives at once. Two measured failures (2026-09-21, seeds 11/14 at Normal→49 live chunks):
//   • Reseed, then stand still: 79–118 props inside the 9 m exclusion, worst 0.01 m off the
//     centerline. Four adopts fire while the network settles, then stop — a parked truck moves no
//     band — so the cursor covers 40 of 49 chunks and the last 9 keep their props FOREVER.
//   • Story mode: the region freeze means the frame loop makes no roadSystem.update() call at all,
//     so there is no adopt, so the sweep never runs once in a whole run. Measured 26 props in the
//     road, unchanged over 55 s of idling AND driving.
// PERF-33: so an adopt no longer SWEEPS, it OWES — every adopt (and every seat) owes one whole-ring
// pass, and the frame loop pays it off PROP_SWEEP_PER_FRAME chunks at a time. That closes both
// failures above without an unbounded pass on an adopt: the debt is paid whether or not another
// adopt ever comes (parked truck), and each settle adopt simply re-arms a full pass. The previous
// "whole ring on the next 6 adopts" arming ran a 25–46 ms (cpu×4) sweep inside the adopt message
// handler — and once duplicate adopts stopped burning the 6 during load, those landed while driving.
const PROP_SWEEP_PER_FRAME = 2   // ≈0.3 ms/chunk (measured, see invalidateRoadIntrusions) → 49-chunk ring in ~25 frames
let _propSweepOwed = 0           // chunks still to examine in the current owed pass
/** Owe one whole-ring intrusion pass — at least the full streamed ring, since a seat can arrive
 *  before the props have scattered (live count 0) and the pass must still cover them once they do. */
const owePropSweep = () => {
  const ring = (2 * Math.max(_propRing, _bbRing) + 1) ** 2
  _propSweepOwed = Math.max(_propSweepOwed, ring, propSystem ? propSystem.liveChunkCount() : 0)
}
// ── PERF-33: streaming motion ─────────────────────────────────────────────────────────────────
// _streamMotion is the stream center's smoothed velocity (truck, or camera in free-cam). Every
// streaming queue orders itself near-then-ahead by it (stream-priority.js), and a JUMP — a move no
// vehicle makes in a frame (teleport, spawn, free-cam placement) — re-arms the fill budgets.
// (A road window shifted AHEAD of travel was built and measured, 2026-09-25: it moved the network's
// coverage circle forward, so chunks behind the truck re-carved flat and road queries behind it
// forced 50 ms synchronous builds — and bought nothing, the network already leads the visible
// terrain by ~64 m+. Deleted; see PERF-33.)
const _streamMotion = new StreamMotion()
const STREAM_JUMP_M = 128          // m in one frame = a jump (two chunks; 60 mph is ~0.45 m/frame)
/** The center play streams the road network around — the one the frame loop uses, so the param and
 *  adopt re-slice paths can never compute a different band and re-dispatch. */
function roadStreamCenter () {
  return getCameraMode() === 'freecam' ? getFreecamPosition() : vehicleState.position
}

// ── PERF-33: shared streaming budget + the freeze guard ─────────────────────────────────────────
// Owner ruling 2026-09-24: smooth driving beats everything EXCEPT at the edge of generation — if the
// truck would reach ground that is not built (terrain chunk, ribbon tile, road network
// covering it) within HOLD_ENTER_S (gen-hold.js) at its current speed, it is OK to freeze until drivable road exists.
// Built, not current: a chunk or tile queued for an in-place rebuild is still drivable and never holds.
// The hold is a silent sim pause (last frame stays up, streaming gets the FILL budget) plus a small
// yellow warning triangle — the FPS-game "network issue" idiom — telling a slow machine to drop a
// graphics preset. Driving only: free-cam never holds (nothing to protect, and it outruns everything).
const _streamBudget = new StreamBudget()
let _streamSpentMs = 0
const _genHoldStep = createGenHold()   // the timing (enter/exit/give-up/cooldown/linger) lives in gen-hold.js
const HOLD_MIN_SPEED = 1.0     // m/s — below this there is no "ahead"
const HOLD_STEP_M = 16         // lookahead sample spacing (quarter chunk)
let _genHold = false
let _genWarnEl = null
// FEAT-381: a `storyRoads` trial holds the story region + boss road (_holdStoryRoads) the way story mode's freeze does:
// no road stream, no spawn warm, until _exitScenario hands play its window back. Null, or the planners' area while held:
// { region centre, r: Infinity }. The held network is the whole world (storyTrim cut it, nothing streams), so the GPS plans
// with no wall; free roam's wall, the streamed band (mission.js _planRegion), fenced out the boss road 5 km from its centre.
let _scnRoadsHeld = null
/** Is the ground at world (x, z) ready to drive on? */
function _groundReadyAt (x, z) {
  const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE)
  if (!terrainSystem.isChunkDrivable(cx, cz)) return false   // built, not necessarily current — see there
  if (roadMeshSystem && !roadMeshSystem.isTileBuilt(cx, cz)) return false
  // Story mode freezes the road stream on a pre-built region — coverage there is the region, not a window.
  if (roadSystem && !_scnRoadsHeld && !storySystem.isRoadStreamSuspended() && !roadSystem.networkCoversXZ(x, z)) return false
  return true
}
/** Seconds of travel before the truck reaches ground that is not ready, looking `lookS` ahead
 *  (Infinity when everything in that window is ready, or the truck is ~stopped). */
function _readyAheadS (lookS) {
  const v = vehicleState.velocity, p = vehicleState.position
  const sp = Math.hypot(v.x, v.z)
  if (sp < HOLD_MIN_SPEED) return Infinity
  const ux = v.x / sp, uz = v.z / sp, L = sp * lookS
  for (let d = 0; d <= L; d += HOLD_STEP_M) {
    if (!_groundReadyAt(p.x + ux * d, p.z + uz * d)) return d / sp
  }
  return Infinity
}
function _updateGenHold (nowS) {
  const guardOn = terrainSystem && !_labActive && !_simHeld && !_spawnWarmActive && getCameraMode() !== 'freecam'
  const { hold, warn } = _genHoldStep(nowS, guardOn, _readyAheadS)
  if (hold && !_genHold) perfEvent('stream.hold')
  _genHold = hold
  _setGenWarning(warn)
}
function _setGenWarning (on) {
  if (!on && !_genWarnEl) return
  if (!_genWarnEl) {
    const el = document.createElement('div')
    el.id = 'gen-warning'
    el.title = 'World generation is falling behind — try a lower graphics preset'
    el.innerHTML = '<svg viewBox="0 0 24 22" width="28" height="26" aria-hidden="true">'
      + '<path d="M12 1.5 L22.5 20.5 H1.5 Z" fill="#f5c518" stroke="#1a1a1a" stroke-width="1.5" stroke-linejoin="round"/>'
      + '<rect x="11" y="7.5" width="2" height="7" rx="1" fill="#1a1a1a"/><circle cx="12" cy="17.2" r="1.2" fill="#1a1a1a"/></svg>'
    Object.assign(el.style, {
      position: 'fixed', right: '14px', top: '14px', zIndex: '90', display: 'none',
      pointerEvents: 'none', filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.6))',
    })
    document.body.appendChild(el)
    _genWarnEl = el
  }
  const want = on ? 'block' : 'none'
  if (_genWarnEl.style.display === want) return
  if (on) {
    // Top-right corner, below the story run HUD when that is up (it owns the corner in a run).
    const run = document.getElementById('run-hud')
    const r = run && run.offsetParent !== null ? run.getBoundingClientRect() : null
    _genWarnEl.style.top = r ? `${Math.round(r.bottom + 8)}px` : '14px'
  }
  _genWarnEl.style.display = want
}

/**
 * Re-test live placements against the roads that exist NOW. `budget` is chunks to examine;
 * Infinity means the whole ring in one pass (~2–25 ms — only ever behind a loading screen; play
 * pays the owed pass per frame instead, see owePropSweep). `near` limits it to the chunks round a
 * seat (BUG-322, _clearLanding: ≤ 9 chunks, so a pass at every put-down).
 * The predicate is makePropSamplers()' own roadClear, so it can never drift from the scatter's.
 */
const _sweepRoadClear = makePropSamplers().roadClear   // reads the live systems at call time
function sweepPropIntrusions (budget, near = null) {
  if (!propSystem) return 0
  const dropped = propSystem.invalidateRoadIntrusions(
    _sweepRoadClear, FLORA_PARAMS.scatter.roadExclusion, budget, near)
  if (dropped) perfEvent('props.roadIntrusion')   // re-scatter lands via the normal ensure path
  return dropped
}

// FEAT-31 testing-lab mode flag. When true: the world is torn down (streaming stopped AND meshes
// hidden — see enterLab), the ground is the lab's own surface (flat, except the rumble lanes), the
// ramp rig is collidable, and carve/prop/water queries are skipped.
// This replaced grid world (D-18/D-19, retired 2026-07-20): grid world only ever hid the terrain
// CHUNKS, so the rest of worldgen hung overhead and kept streaming, and it had no instrumentation.
// enterLab() and exitLab() are the only write sites.
let _labActive = false
let _labFogDensity = null    // player's fog density, saved across a lab visit
let _labSavedSpawn = null    // player's spawn override, saved across a lab visit

/**
 * Loose-surface factor at a world XZ: ~dustPavedFactor on the paved ribbon, 1 off it, feathered
 * across a band into the shoulder so the edge isn't a hard line. carveHint is the memoized
 * nearest-road query the physics path already warmed at these wheel positions, so this is ~free.
 * Shared by the dust system (dust is reduced on asphalt), dirt spray (off below LOOSE_FLOOR), tire
 * audio (screech ↔ dirt blend), and — read inverted — tire smoke (BUG-38: full on the ribbon,
 * SMOKE_OFFROAD_FLOOR off it). This is the ONE place the surface class is decided; every FX
 * consumer reads it, so they can never disagree about what the tire is standing on.
 *
 * THREE SURFACES, and the lab is one of them (owner, 2026-09-21). The FEAT-31 testing lab is a
 * bare instrumented plate — not road, not terrain — so it gets its own branch and **shares the
 * pavement effect class for now**: a lab burnout should smoke and screech like tarmac, not throw
 * clods off a test plate. It used to fall through to 1 ("all dirt") purely because there is no
 * roadSystem to query there, which is an accident of plumbing rather than a decision, and it made
 * the lab the one place where dust, spray, audio and smoke all read the surface wrong at once.
 * The `!roadSystem` fallthrough below stays 1 on purpose — that is genuinely raw terrain with no
 * network streamed yet, not a third class.
 */
function _looseSurfaceFactorAt (x, z) {
  if (_labActive) return RANGER_PARAMS.dustPavedFactor ?? 0.1   // lab: own surface, paved FX for now
  if (!roadSystem) return 1
  const nr = roadSystem.carveHint(x, z)
  if (!nr || !nr.point) return 1                          // off-road → fully loose
  const lat = Math.hypot(x - nr.point.x, z - nr.point.z)
  const hw = RANGER_PARAMS.roadHalfWidth ?? 5
  const paved = RANGER_PARAMS.dustPavedFactor ?? 0.1
  const band = 1.5                                        // m — edge feather into the shoulder
  if (lat < hw && roadSystem._network.get(nr.runKey)?.surface) return 0.99   // FEAT-423: gravel and dirt fly like the ground; under 1, so no grass flies with them
  if (lat <= hw - band) return paved
  if (lat >= hw) return 1
  return paved + (1 - paved) * (lat - (hw - band)) / band
}

// Ground height under an effect emitter (dust / smoke / dirt spray): the lab's own surface in the
// lab, analytic terrain otherwise — the same split queryContacts makes. The truck's own Y is the
// FEAT-40 queryY, exactly as queryContacts passes the wheel's: without it a bore span answers with
// the hill OVERHEAD, so every wheel read as "in contact" and emitted dust/smoke/spray up on the
// hilltop — none of it ever showed inside a tunnel.
const _fxGroundYAt = (x, z) => _labActive ? (labSystem ? labSystem.groundHeight(x, z) : 0)
                                          : (terrainSystem ? terrainSystem.analyticHeight(x, z, undefined, vehicleState.position.y) : 0)

// S-64: dust, smoke and dirt spray each sample the SAME 4 wheel points every frame (and tire audio
// asks looseSurfaceFactor too) — 12 carve-aware height queries where 4 do. A 4-slot cache keyed on
// the exact (x, z), reset once per frame before the FX run: a hit returns the identical value, a
// differing point simply misses, so the output cannot change.
function _frameCache4 (fn) {
  const kx = [0, 0, 0, 0], kz = [0, 0, 0, 0], kv = [0, 0, 0, 0]
  let n = 0
  const cached = (x, z) => {
    for (let i = 0; i < n; i++) if (kx[i] === x && kz[i] === z) return kv[i]
    const v = fn(x, z)
    if (n < 4) { kx[n] = x; kz[n] = z; kv[n++] = v }
    return v
  }
  cached.reset = () => { n = 0 }
  return cached
}
const looseSurfaceFactor = _frameCache4(_looseSurfaceFactorAt)
const _fxGroundY = _frameCache4(_fxGroundYAt)


// ── Suspension substep transient scratch arrays (Phase 4 — D-02, PATTERNS §underscore convention) ──
// These are per-step outputs from stepSuspensionSubsteps; live on params (not vehicleState)
// because they are re-computed every outer step and are not integrated state.
// _tireFz[i]:         tire spring force per corner [N] — Fz fed into Pacejka (D-03)
// _suspForceAccum[i]: averaged suspension spring force per corner [N] — applied to body (D-07)
RANGER_PARAMS._tireFz         = [0, 0, 0, 0]
RANGER_PARAMS._suspForceAccum = [0, 0, 0, 0]
// _hubNormalXZ[i]: X/Z residual contact normal force per corner — plain {x,y,z} objects (not THREE.Vector3)
// to preserve the suspension.js pure-math contract (D-06a). Zeroed by stepSuspensionSubsteps each step.
RANGER_PARAMS._hubNormalXZ = [
  { x: 0, y: 0, z: 0 },
  { x: 0, y: 0, z: 0 },
  { x: 0, y: 0, z: 0 },
  { x: 0, y: 0, z: 0 }
]

// PERF-30: the network Worker builds the ENTIRE network (routing + BUG-56 plan layer + assembly)
// off-thread; play adopts finished networks atomically between frames (stale-until-replaced). It runs
// its OWN nested route-worker pool (PERF-31 W2.2), which is the QUAL-08 pool that used to live here —
// QUAL-27 deleted the main-thread copy, whose dispatcher had not been handed a job since PERF-30
// (every warm call site was already netClient-guarded). Flip false to fall back to fully-synchronous
// main-thread routing, which is exactly what the headless gates run.
const USE_NETWORK_WORKER = true

// ── resolveSpawn (D-14 / D-16) ───────────────────────────────────────────────────────────
// Phase 8 COMPLETE (D-07 / D-16): Body now probes the road graph first (nearest road node +
// tangent heading), with the Phase 7 terrain-only body preserved as a fallback.
// Signature is unchanged: (wseed, params) → { position: THREE.Vector3, heading: number }.
// Call site (_reseatTruckAtSpawn) is also unchanged — only the body was swapped.
//
// Algorithm:
//   1. Compute spawnSeed = seedFor(wseed, 'spawn') and base offset baseX/baseZ (±100 m).
//   2. If roadSystem exists: eagerly ensureTile the 3×3 spawn-region tiles so queryNearest
//      has data (RESEARCH Pitfall 5 — query on un-generated tiles returns null).
//   3. queryNearest(baseX, baseZ, R) in two tiers — a tight R first, widening to ~1.5× the site
//      spacing only when the tight probe misses (see _spawnTiers below).
//   4. On road hit: position.y = terrainSystem.analyticHeight(...) for visual surface match
//      (router uses raw coarseHeight for grade math; spawn PLACEMENT uses analyticHeight so
//      the truck rests on the rendered surface). heading = atan2(tangent.x, tangent.z) faces
//      down the road (D-07).
//   5. Null result or absent roadSystem → console.warn + Phase 7 terrain-only fallback
//      (bounded ≤50 tries, deterministic — T-07-04-SPAWN guarantee preserved).
// Spawn probe geometry for resolveSpawn (kept separate so test/lib/spawn-decision.mjs can mirror it).
function _spawnProbeBase (wseed, params) {
  const spawnSeed = seedFor(wseed, 'spawn')
  return {
    spawnSeed,
    baseX: ((spawnSeed & 0xFFFF) / 0xFFFF - 0.5) * 200,   // ±100 m initial offset
    baseZ: (((spawnSeed >>> 16) & 0xFFFF) / 0xFFFF - 0.5) * 200,
    tightR: Math.max(320, Math.round(params.roadSiteSpacing * 0.85)),
    spawnR: Math.max(200, Math.round(params.roadSiteSpacing * 1.5)),
  }
}

// ── QUAL-14 perf: in-session route cache ─────────────────────────────────────────────────
// Nothing persists on the player's machine (user decision 2026-07-06). A regen stashes the
// outgoing RoadSystem's routes in this Map, so toggling back to a seed already visited this
// session is instant. (FEAT-68 deleted the BUNDLED half — the baked static assets, their bake
// script, sig discipline and parity gate. v2 routes a whole region in ~2.8 s at 4x throttle and
// the bundle had shrunk to 130 KB, so it was buying a second on the one seed it covered while
// costing a subsystem; owner call 2026-08-19.)
// Keyed by WORLD (seed + preset), not seed: a Casual world routes over different terrain and prices,
// so its routes must never import into the Classic one.
const _sessionRouteCache = new Map()   // _worldKey() → exportRouteCache() payload
/** A world's identity: the seed and the world knobs the params carry (FEAT-41, SM-INV-12). */
const _worldKey = (seedStr) => `${parseWorldSeed(seedStr)}/${worldTag(activeWorld())}`
let _builtWorldKey = null   // the key the live RoadSystem was built under (the stash's key on a rebuild)
/** Is `seedStr` under the active preset the world already standing? Then entering it costs a re-seat.
 *  BUG-319: AND still the world asked for. A reseed (applyWorldSeed) moves worldSeed at once but _builtWorldKey only when its
 *  debounced rebuild runs, so a run left to the pinned menu (which reseeds to the menu seed) and its seed started again
 *  inside that window read "loaded", skipped the reseed and went live on the menu world under the menu's seed. */
const _isWorldLoaded = (seedStr) => _worldKey(seedStr) === _builtWorldKey && parseWorldSeed(seedStr) === worldSeed
function _importSessionRoutes () {
  if (!roadSystem) return
  const mem = _sessionRouteCache.get(_worldKey(worldSeed))
  if (mem) roadSystem.importRouteCache(mem)
}


let _spawnWarmActive = false   // frame loop skips the road stream while a spawn-band warm is pumping
// The seed spawn is a pure function of (seed, params) — test/world-determinism.mjs proves it is
// identical under every streaming history — so R does not need to re-run the search. It did: every
// press awaited two network-worker builds (the tight tier + the re-centre), queued behind whatever
// build the worker already had in flight — ~1.3 s per press measured on 2026-09-22, and much longer
// before the worker kept its warm instance. Keyed on the router's own param snapshot, so a slider
// change misses and re-resolves. In-session memory only; nothing is saved.
let _spawnMemo = null   // { key, point, tangent }
async function resolveSpawn (wseed, params) {
  const memoKey = wseed + '|' + JSON.stringify(snapshotRoadParams(params))
  // Use the memo only while the STREAMED network still holds the road there. Far away, the full
  // path below re-streams around the spawn first, so the truck is never seated beside a road that
  // has not arrived yet (BUG-11).
  if (_spawnMemo && _spawnMemo.key === memoKey && roadSystem?.networkCoversXZ(_spawnMemo.point.x, _spawnMemo.point.z)
      && roadSystem.queryNearest(_spawnMemo.point.x, _spawnMemo.point.z, 5)) {
    const { point, tangent } = _spawnMemo
    const surfaceY = terrainSystem ? terrainSystem.analyticHeight(point.x, point.z) : 0
    return { position: new THREE.Vector3(point.x, surfaceY, point.z), heading: Math.atan2(tangent.x, tangent.z) }
  }
  const { spawnSeed, baseX, baseZ, tightR, spawnR } = _spawnProbeBase(wseed, params)

  // ── Phase 8: road-graph probe (D-07) ─────────────────────────────────────────
  if (roadSystem) {
    // Eagerly warm the spawn tile before querying (RESEARCH Pitfall 5 — query on
    // un-generated tiles returns null). One ensureTile streams the whole 640 m-radius
    // network around the spawn tile, which fully covers the 200 m query radius below —
    // so a single warm call is sufficient. queryNearest then searches a radius-sized
    // block of this._tiles (CR-01) cheaply, with NO further streaming. Warming per-tile
    // (a 9×9 grid) re-centered _streamNetwork past its 96 m move-gate ~40 times,
    // rebuilding the network redundantly on every spawn/reload (PERF-01).
    const baseTX = Math.floor(baseX / CHUNK_SIZE)
    const baseTZ = Math.floor(baseZ / CHUNK_SIZE)
    // FEAT-13 graph spawn: the graph network is SPARSE (roadSiteSpacing ≈ 640 m), so the nearest road to
    // the seeded ±100 m spawn offset can be 500 m+ away (seed "witch" → 531 m). A fixed 200 m probe would
    // find nothing → off-road terrain fallback. Widen the search to ~1.5× the site spacing, AND widen the
    // streamed radius to match (ensureTile streams at _proto.radius, the play radius ~320 m — too small to
    // even contain a 531 m road), then restore the play radius so the first frame streams normally.
    const _spawnR = spawnR
    const _savedRadius = roadSystem._proto.radius
    // PERF (spawn pre-bake): the cold spawn stream cost scales with radius² (routing area). The network is
    // sparse, so a single wide stream (query _spawnR=1.5×spacing + 200 m pad ≈ 1160 m) routes ~13× the play
    // footprint synchronously — ~5–7 s of the load hitch. Probe a TIGHT radius first (~0.85× site spacing ≈
    // 544 m): it resolves the vast majority of seeds ~2× faster, and only widens to the full _spawnR horizon
    // when the tight probe misses a sparse blue-noise gap. The WIDE tier is byte-identical to the single-
    // stream behavior, so no seed that spawned on-road can now spawn off-road; the per-connection route
    // cache persists across the two streams, so the widen only routes the new annulus. Headless-verified
    // (0 off-road / 15 seeds; 14 spawn IDENTICAL, the 1 that differs lands on a CLOSER on-road point).
    const _tightR = tightR
    const _spawnTiers = [[_tightR, _tightR + 128], [_spawnR, _spawnR + 200]]   // tight ≈672/544 → wide ≈1160/960
    let nearest = null
    perfMark('resolveSpawn: before ensureTile (cold network stream)')  // D-arc
    for (const [_qR, _streamR] of _spawnTiers) {
      const _tierR = Math.max(_savedRadius, _streamR)
      roadSystem.setRadius(_tierR)
      // PERF-30: build the tier window on the network Worker — the whole plan layer runs
      // off-thread while the loading screen animates. buildNow's center matches ensureTile's
      // stream center exactly, so the ensureTile below finds the adopted band sig and never
      // rebuilds synchronously. A stale reply (seed/params changed mid-load) falls through to
      // ensureTile's synchronous build — correctness never depends on the worker.
      if (netClient) {
        // _spawnWarmActive parks the frame loop's update() for the await — otherwise a mid-session
        // reseat races a synchronous cold build.
        _spawnWarmActive = true
        try { await netClient.buildNow('play', (baseTX + 0.5) * CHUNK_SIZE, (baseTZ + 0.5) * CHUNK_SIZE, _tierR) }
        finally { _spawnWarmActive = false }
      }   // no client (USE_NETWORK_WORKER off / no Worker): ensureTile below builds synchronously
      roadSystem.ensureTile(baseTX, baseTZ)
      nearest = roadSystem.queryNearest(baseX, baseZ, _qR)
      if (nearest) break   // tight tier hit → skip the wide stream entirely (the common, fast path)
    }
    perfMark('resolveSpawn: cold network stream done')  // D-arc
    roadSystem.setRadius(_savedRadius)   // restore play radius (next update re-streams tight)
    if (nearest) {
      // BUG-11 spawn-off-road: the network the road is RENDERED from is whatever the per-frame
      // update() streams around the truck. The spawn point found above can be up to 200 m from
      // baseTile — across a 256 m anchor band — so the canonical run's X-extent (mx0..mx1, which
      // follows the stream center) differs between the baseTile stream and the first-frame stream
      // around the truck. The road then re-shapes out from under the just-seated truck.
      // Re-stream centered on the spawn point and re-seat on THAT network so placement matches
      // what the first frame renders. ensureTile is lazy-gated (96 m), so this only re-streams when
      // the spawn point is actually far enough from baseTile to matter.
      const spawnTX = Math.floor(nearest.point.x / CHUNK_SIZE)
      const spawnTZ = Math.floor(nearest.point.z / CHUNK_SIZE)
      // QUAL-14 perf: the spawn point can sit across an anchor band from baseTile, so this
      // re-center streams a SHIFTED band — warm the shifted band on the pool too (measured:
      // this ensureTile alone was 8.8 s of synchronous routing on a cold load).
      // AT THE FULL PLAY RADIUS — the network the first frame streams. PERF-19.3 trimmed this to a
      // 228 m window: the chosen spawn POINT is byte-identical either way (test/spawn-identity.mjs),
      // but the road's vertical profile is a function of the build window, and the truck is seated on
      // this network's road top. Seed 1536014377: road top 61.32 m in the 228 m window, 58.15 m in the
      // 320 m play band that adopted ~0.6 s after ready — a 3.2 m drop on that seed's cold load. Restoring
      // the full band measured +0.08 s to ready (10 seeds, within noise) and 0 drops.
      // PERF-30: same off-thread treatment (and the same frame-loop park) as the tier loop above.
      if (netClient) {
        _spawnWarmActive = true
        try { await netClient.buildNow('play', (spawnTX + 0.5) * CHUNK_SIZE, (spawnTZ + 0.5) * CHUNK_SIZE, _savedRadius) }
        finally { _spawnWarmActive = false }
      }
      roadSystem.ensureTile(spawnTX, spawnTZ)
      nearest = roadSystem.queryNearest(nearest.point.x, nearest.point.z, 100) || nearest
      // analyticHeight for placement so the truck rests on the rendered terrain surface.
      // (router used raw coarseHeight for grade; spawn PLACEMENT uses analyticHeight — visual match)
      const surfaceY = terrainSystem ? terrainSystem.analyticHeight(nearest.point.x, nearest.point.z) : 0
      _spawnMemo = { key: memoKey, point: { x: nearest.point.x, z: nearest.point.z },
                     tangent: { x: nearest.tangent.x, z: nearest.tangent.z } }
      return {
        position: new THREE.Vector3(nearest.point.x, surfaceY, nearest.point.z),
        heading:  Math.atan2(nearest.tangent.x, nearest.tangent.z)  // face down the road
      }
    }
    console.warn('[resolveSpawn] No road node within radius — falling back to terrain-only spawn')
  }

  // ── Phase 7 terrain-only fallback (preserved) ────────────────────────────────
  // T-07-04-SPAWN: bounded loop (≤50 tries), origin fallback, console.warn — no infinite loop.
  const MAX_TRIES = 50
  const GRADE_THRESHOLD = Math.cos(15 * Math.PI / 180)  // ≈ 0.966, grade < ~15%
  const STEP = 80

  let candX = baseX
  let candZ = baseZ
  let chosenX = 0
  let chosenZ = 0
  let found = false
  // Track the flattest candidate seen so the no-flat fallback uses it instead of an
  // already-rejected steep point (WR-06). bestNormalY starts at -1 so any real sample wins.
  let bestNormalY = -1
  let bestX = candX
  let bestZ = candZ

  if (terrainSystem) {
    // Bounded grid sweep: keep candidates within ±2 STEP (±160 m) of the seeded offset so
    // the spawn stays near where the seed nominally places it (WR-06 — the old sawtooth let
    // the Z term wander to ±720 m). Deterministic order preserves SEED-driven reproducibility.
    for (let i = 0; i < MAX_TRIES && !found; i++) {
      const nx = candX + ((i % 5) - 2) * STEP
      const nz = candZ + (Math.floor(i / 5) % 5 - 2) * STEP
      const normal = terrainSystem.analyticNormal(nx, nz)
      if (normal.y > bestNormalY) {
        bestNormalY = normal.y
        bestX = nx
        bestZ = nz
      }
      if (normal.y > GRADE_THRESHOLD) {
        chosenX = nx
        chosenZ = nz
        found = true
      }
    }
    if (!found) {
      console.warn('[resolveSpawn] No spawn under grade threshold in', MAX_TRIES,
        'tries — using flattest candidate (normal.y =', bestNormalY.toFixed(3) + ')')
      chosenX = bestX
      chosenZ = bestZ
    }
  }

  const surfaceY = terrainSystem ? terrainSystem.analyticHeight(chosenX, chosenZ) : 0
  const heading = ((spawnSeed & 0xFF) / 255) * Math.PI * 2

  return {
    position: new THREE.Vector3(chosenX, surfaceY, chosenZ),
    heading
  }
}

// ── Debounced Path-B rebuild (D-09) ──────────────────────────────────────────────────────
// Fires on coarse/fine/regional slider changes and seed field changes (~150 ms debounce).
// Path B: reinitWorker → rebuildAllChunksFromWorker → re-seat truck at spawn.
// Every terrain-shape slider (amplitude included, since BUG-31 → rebuildTerrainFull) lands here;
// Path A (rebuildAllChunks) is now only the palette recolor.
// Free-cam keeps flying through a regenerate — only the truck is re-seated (D-15).
// FEAT-43: the rebuild is AWAITABLE. Story-mode entry must not capture its region center (or start
// the routing warm) until the new seed's world exists and the truck has been re-seated at its spawn
// — otherwise the region would center on the OLD position. Callers that don't care ignore the
// returned promise. Coalesced: every call inside one debounce window gets the SAME promise. It
// RESOLVES true once the body finishes, or false when it throws — never rejects, which would strand
// the callers that ignore it. BUG-152: story entry reads the false; a failure used to be a bare warn,
// and the region then centered on a truck that was never re-seated.
let _rebuildDebounceTimer = null
let _reseedRequestedAt = null   // PERF-27: applyWorldSeed → rebuild-body start (debounce + scheduling)
let _rebuildPending = null   // { promise, resolve } for the currently-debounced rebuild
let _rebuildChain = Promise.resolve()   // the running rebuild's tail: the next one starts after it
function debouncedRebuildFull () {
  clearTimeout(_rebuildDebounceTimer)
  if (!_rebuildPending) {
    let resolve
    _rebuildPending = { promise: new Promise(r => { resolve = r }), resolve: (...a) => resolve(...a) }
  }
  const pending = _rebuildPending
  _rebuildDebounceTimer = setTimeout(() => {
    // FEAT-365: one rebuild at a time. The menu world rebuilds when the player returns to the menu, and a
    // game started during it must wait for it, not interleave with its awaits (two bodies on one world).
    const run = _rebuildChain.then(() => _rebuildFullNow())
    _rebuildChain = run.catch(() => {})
    void run
      .then(() => true, e => { console.error('[main] full rebuild failed', e); return false })
      .then(ok => { if (_rebuildPending === pending) _rebuildPending = null; pending.resolve(ok) })
  }, 150)
  return pending.promise
}

async function _rebuildFullNow () {
    if (!terrainSystem) return
    // PERF-27 item 3: WALL spans per step (not CPU) — the question this instrumentation answers is
    // "where do the ~25 s of a story-entry reseed go", and most of that time is spent awaiting
    // worker pools, which no CPU bucket would show. perf.js mirrors these onto the trace's
    // user_timing track under ?prof=1, so test/trace-report.mjs can put them beside per-thread busy.
    let _rt = performance.now()
    const _step = (label) => { const t = performance.now(); perfAdd(`reseed.${label}`, t - _rt); _rt = t }
    // The 150 ms debounce plus however long a starved main thread takes to actually run the timer.
    // Broken out so the step spans below account for the WHOLE reseed, with no silent remainder.
    if (_reseedRequestedAt != null) { perfAdd('reseed.debounceGap', _rt - _reseedRequestedAt); _reseedRequestedAt = null }
    terrainSystem.reinitWorker(worldSeed, RANGER_PARAMS)
    _step('terrainInit')
    // A new world: nothing measured against the old one may outlive it. (_spawnOverride is dropped
    // by applyWorldSeed for a seed change; a terrain-shape slider reaches here directly, and an
    // absolute-Y spawn point under regenerated ground is exactly the stale point its comment forbids.)
    // FEAT-365: the menu world's seat is not a stale point: it is the world's own pinned place.
    _spawnOverride = _menuSeat()
    _treeChunkCache.clear()
    _streamCenterRing.length = 0
    // (rebuildAllChunksFromWorker moved BELOW the reseat — see the ORDER MATTERS note there.)
    // Phase 8: re-init RoadSystem with new seed — roads are pure fns of (worldSeed, coords, params)
    // so a new seed produces a different deterministic road network.
    if (roadSystem && scene) {
      // QUAL-14 perf: stash the outgoing instance's routes so toggling back to this seed later
      // in the session is instant (in-session only — nothing persists to disk).
      if (roadSystem._proto?.cls?.size) {
        _sessionRouteCache.set(_builtWorldKey, roadSystem.exportRouteCache())
      }
      roadSystem = new RoadSystem(worldSeed, RANGER_PARAMS)
      _builtWorldKey = _worldKey(worldSeed)
      roadSystem.setRadius(320)   // PERF (Tier 1): match the terrain ring, not 640 m — see initial setup
      // PERF-30: re-register the new instance with the network-Worker client (opts persist from
      // the boot register). The worker notices the seed change on the next build request and
      // rebuilds its own RoadSystem from scratch; any in-flight reply is dropped by the seed guard.
      if (netClient) netClient.register('play', roadSystem)
      // Phase 9 (SURF-01): clear + re-create RoadMeshSystem with the new road system so
      // ribbon tiles rebuild from the new network. Road is a pure fn of (seed, coords, params).
      if (roadMeshSystem) roadMeshSystem.dispose()   // tiles AND the per-instance materials/textures
      roadMeshSystem = new RoadMeshSystem(
        scene, roadSystem,
        (x, z) => terrainSystem.rawHeightWorld(x, z),  // CR-04 / BUG-74: raw, like the boot-time construction below
        RANGER_PARAMS,
        worldSeed,  // D-03: roadQuality determinism
        terrainSystem.boreFloorMaterial,   // BUG-112: the bore floor wears the terrain's gravel
        terrainSystem.groundUniforms   // DEC-882: and so do the gravel roads
      )
      terrainSystem.farRoadMaterial = roadMeshSystem.material   // PERF-59: the road past the last tile
      if (!_labActive) roadMeshSystem.setPhysicsHook(roadPhysics)   // FEAT-48: re-attach after the seed-rebuild swap (exitLab does it in the lab, S-65)
      terrainSystem.setRoadSystem(roadSystem)
    }
    _step('roadInit')
    // FEAT-22/17/18: water is seed-deterministic — rebuild it on a new seed or it shows stale water.
    // BEFORE props: the scatter's waterAt sampler must read the NEW seed's ponds, and setWaterNoGo
    // (inside) must reshape the fresh roadSystem's network before anything streams it.
    if (waterSystem) rebuildWaterSystem()
    _step('water')
    // FEAT-39: the baked route belongs to the OLD seed's network — drop it rather than draw
    // arrows over roads that no longer exist.
    if (gpsSystem) gpsSystem.clearRoute()
    // FEAT-06: props are seed-deterministic, so a new seed must rebuild them or they show stale
    // scatter. The samplers read the (now-reassigned) module-scope systems, so makePropSamplers()
    // picks up the fresh terrain/road/water instances.
    if (propSystem) {
      propSystem.dispose()
      propSystem = new PropSystem({ scene, worldSeed, samplers: makePropSamplers() })
      if (!_labActive) propSystem.setPhysicsHook(propPhysics)   // FEAT-48: re-attach after the seed-rebuild swap (exitLab does it in the lab, S-65)
      // PERF-07: wipe the old seed's baked shadow tiles and re-arm baking for the fresh props.
      if (shadowBake) { shadowBake.clear(); propSystem.setShadowBake(shadowBake) }
      if (_syncImpostors) _syncImpostors()   // PERF-21: re-activate billboards on the fresh instance
    }
    _step('props')
    // S-65: the fresh instances above are built visible — in the lab's clean room they stay hidden.
    if (_labActive) _setWorldgenVisible(false)
    // QUAL-14 perf: same session-cache import + async reseat as the initial load — the new seed's spawn
    // bands route on the worker pool inside resolveSpawn (frames keep rendering) before each
    // synchronous stream. AFTER rebuildWaterSystem above: the warm must carry the new seed's
    // pond no-go discs.
    _importSessionRoutes()
    _step('routeImport')
    await _reseatTruckAtSpawn()
    _step('reseat')
    // ORDER MATTERS (same rule as debouncedRoadRebuild): terrain chunks rebuild AFTER the new
    // road network is streamed — _flushPendingQueue bakes carve tables at chunk-request time, so
    // chunks rebuilt against a not-yet-streamed network get NO road carve and the world looks
    // stale until something forces another rebuild (the "toggle the seed to fix it" symptom).
    // Until this line runs the OLD seed's chunks stay visible; the flip is the clean-start moment.
    terrainSystem.rebuildAllChunksFromWorker()
    _step('chunkRebuild')   // dispatch only — the chunks themselves land asynchronously
}

// Canonical "change the world seed" op: update the seed + reference string, drop the spawn override
// and any cached mission offers, and fire the debounced Path-B rebuild. Shared by the
// debug seed field (changeSeed) and Story Mode's seed prompt (StorySystem) so both reseed identically.
// Returns the rebuild promise (FEAT-43: story-mode entry awaits it before centering its region).
function applyWorldSeed (v) {
  _reseedRequestedAt = performance.now()   // PERF-27: start of the debounce+scheduling gap
  worldSeed = parseWorldSeed(v)
  cloudSystem.setSeed(worldSeed)   // FEAT-335: the sky is the world's too
  _seedString = String(v)
  setDebugSeed(_seedString)   // QUAL-41 MAIN-04: the panel's field names the world being built, not the boot seed
  _spawnOverride = null
  _labSavedSpawn = null   // QUAL-41 MAIN-03: a spawn point saved by the lab is the OLD world's; exitLab must not restore it
  _menuWorld = false   // FEAT-365: whatever the menu showed is going
  _menuBuilt = _menuSwept = false   // PERF-58: the next menu world waits for its own scene
  offerBoard?.clearRoutes()   // FEAT-67: memoized offer routes pin centerlines from the outgoing network
  _dropLarryTour()
  map2d.reset()   // a new seed is a new world — the map closes and rebuilds from nothing on next open
  rockslides.clear()   // QUAL-41 MAIN-01: a slide's rocks sit at the OLD world's coordinates; the director owns them alone
  return debouncedRebuildFull()
}

// ── Debounced road surface rebuild (D-04/D-07 — Plan 09-05) ─────────────────────────────────
// Fires on road surface geometry slider changes (roadWidth, crown, camber, carve slopes, etc.)
// Re-bakes carve tables + rebuilds all terrain chunks from Worker + re-sweeps road mesh tiles.
// This is Path B (full Worker round-trip) because carve tables depend on width/slope params
// that affect per-vertex blendW and gradeY — the Worker needs fresh carve tables.
// Pattern: mirrors debouncedRebuildFull — 150ms debounce, same timer convention (D-09).
let _roadSurfaceDebounceTimer = null
function debouncedRoadSurfaceRebuild () {
  clearTimeout(_roadSurfaceDebounceTimer)
  _roadSurfaceDebounceTimer = setTimeout(() => {
    if (!terrainSystem) return
    // Re-bake carve tables by doing a full Worker round-trip (Path B).
    // reinitWorker re-sends init (same seed/noise — no change) and
    // rebuildAllChunksFromWorker disposes all chunks + re-requests them, calling
    // _buildCarveTable again with the updated carve params (roadWidth, slopes, etc.).
    terrainSystem.reinitWorker(worldSeed, RANGER_PARAMS)
    terrainSystem.rebuildAllChunksFromWorker()
    if (roadSystem) {
      // Camber (camberMaxAngleDeg / camberKneeRadiusM / roadCamberRate) is baked into the
      // _networkRev-keyed run/camber
      // profile caches, which a surface-param change does NOT otherwise invalidate — bump the rev
      // so camber recomputes on demand instead of re-reading the stale pre-change value.
      roadSystem.invalidateProfileCaches()
    }
    // Re-sweep the road ribbon tiles with the updated geometry params.
    if (roadMeshSystem) {
      roadMeshSystem.clearAll()
    }
  }, 150)
}

// ── Debounced road re-route (D-03 / Phase 8) ──────────────────────────────────────────────
// Fires on max-grade / D-09 cost-weight slider changes (~150 ms debounce).
// Pattern: mirrors debouncedRebuildFull — same timer convention (D-09).
// Re-route = invalidateCache (clears this._network + this._tiles + viz lines and marks the network
// dirty) so the next roadSystem.update(streamCenter) re-streams with the new D-09 weights. Roads are
// pure fns of (worldSeed, coords, params) → same seed+params always produces the same route, so the
// re-route is deterministic (D-03). If the viz is currently visible, re-stream once around the active
// view center and rebuild the centerline lines immediately (so a static view updates without waiting
// for the truck/cam to move past the update() move-threshold).
let _roadRebuildDebounceTimer = null
function debouncedRoadRebuild () {
  clearTimeout(_roadRebuildDebounceTimer)
  _roadRebuildDebounceTimer = setTimeout(() => {
    if (!roadSystem) return
    roadSystem.invalidateCache()
    // PERF-30: with the network Worker wired and a warm network up, invalidateCache DEFERRED the
    // whole rebuild — the old world keeps serving until the swap. The ribbon clear + carve
    // re-bake below fire in the client's onAdopted('params') instead; running them now would
    // rebuild everything against the stale geometry and then again at adoption.
    if (netClient && roadSystem._networkDispatch && roadSystem._network.size > 0) return
    // Phase 9 (SURF-01): clear road ribbon tiles — they rebuild from the new network.
    if (roadMeshSystem) roadMeshSystem.clearAll()
    // ORDER MATTERS (in-sim fix): re-stream the NEW road BEFORE rebuilding the ribbon/carve so
    // both build against the new geometry. Previously the carve rebuilt here while _network was
    // still empty/dirty (invalidateCache cleared it but had not re-streamed), so _buildCarveTable
    // read a stale/empty road → the cuts + foundations lagged the new road position. Re-stream
    // first, unconditionally.
    roadSystem.update(roadStreamCenter())   // re-streams (dirty) + re-slices
    // D3 (plan 09-22): the carve footprint bound reads roadMinTurnRadius directly from
    // _roadSystem._params, so a re-route (min-radius change) must also re-bake the carve. Now that
    // the road is re-streamed above, _buildCarveTable reads the NEW road geometry.
    if (terrainSystem) {
      terrainSystem.reinitWorker(worldSeed, RANGER_PARAMS)
      terrainSystem.rebuildAllChunksFromWorker()
    }
  }, 150)
}

// ── _reseatTruckAtSpawn (D-15) ────────────────────────────────────────────────────────────
// Single canonical seat: resolveSpawn → computeStaticEquilibrium → position + heading + zero state.
// Used at: (1) initial load, (2) R-reset, (3) every debounced Path-B regenerate.
// Free-cam position is NOT affected — only vehicleState is modified.
// 3-PLACES NOTE: This plan adds NO new vehicleState fields; all fields below already exist.
// SERIALIZED: concurrent calls (e.g. R pressed while a seed-regen's spawn warm is still pumping)
// queue behind the in-flight seat instead of interleaving two async spawn probes' setRadius/warm
// state — the R lands right after the current one finishes, on the fully-loaded road.
// BUG-224: a seat may await a network build (a teleport, a lab exit) for a second or more, and the world can already
// have changed under the truck's OLD pose (leaving the lab swaps the lab slab for real ground ~200 m above it). Stepping
// that pose buried the truck and threw it out at 400 m/s. So the sim holds (_heldPause) while ANY seat is pending —
// counted here, the one door every caller goes through. buildNow never rejects (a failed or stale build resolves
// false and the seat lands on the analytic terrain), and the count drops in a finally, so a seat that throws still
// hands the sim back.
let _seatsPending = 0
let _reseatChain = Promise.resolve()
function _reseatTruckAtSpawn () {
  _seatsPending++
  _closeMenus()   // BUG-183: a seat leaves the place every open menu belongs to (the pump, the shop, the tow's owed answer)
  // BUG-71: a seat is ALWAYS a world arriving at once — cold load, R-reset, or a Path-B reseed —
  // and the band the props scattered against is still filling in behind it. Owe a whole-ring pass
  // here rather than at each of those three call sites, so no future spawn path can forget.
  owePropSweep()
  const run = () => _reseatTruckAtSpawnInner().finally(() => { _seatsPending-- })
  _reseatChain = _reseatChain.then(run, run)
  return _reseatChain
}

// ── Free-roam teleport / custom spawn point (feature/teleport) ────────────────────────────
// _spawnOverride, when non-null, is the BODY-CENTER pose the R-key respawn returns to instead of
// the seed-derived resolveSpawn placement: { x, y, z, heading }. Set by the map double-click
// teleport, the free-cam "teleport here" button, and Shift+R (set spawn to current pose). It is
// cleared on seed change / world regen (a stale point in a fresh world makes no sense).
//
// IT IS A FREE-ROAM CONVENIENCE AND STORY MODE MUST NOT INHERIT IT (owner, 2026-08-11). This
// override is checked BEFORE resolveSpawn in _reseatTruckAtSpawnInner, so while it is set the truck
// no longer seats at the seed's spawn — and story.js captures the region center from wherever the
// truck ends up (`_beginWarm`). Chained: teleport to Larry's → exit to free roam (you appear where
// Larry's was) → re-enter the same seed → the region re-centers THERE and every POI moves, which is
// exactly the bug the owner reproduced. `clearSpawnOverride` is called on story entry so the seed,
// and nothing else, decides where the world is built. See test/world-determinism.mjs.
let _spawnOverride = null

// FEAT-365 (DEC-637): the menu world. While the main menu is open on the pinned seed, every cold seat lands at the menu
// place (an align:true override tagged `menu`); once that seat is done the world IS the menu world (_menuWorld) and the
// loop draws it under the fixed menu camera instead of the stage. Any reseed clears it (applyWorldSeed).
let _menuOpen = !_urlParams.has('nomenu')   // the main menu is up (not a load caption, not the world)
let _menuWorld = false
let _show = null   // the menu world's show while it runs (_menuShow): { fov, hour, eye, target, rocks, t, acc, x0, z0 (where it found the truck) }
// PERF-58 (owner, 2026-12-21: "It's jank the way it loads into the void and then drops the truck again in a scene. It needs to
// load straight into nature"): the stage stays up until the scene around the seated truck is BUILT: the visible terrain ring
// carved against the adopted network, the far ring, the road tiles and the prop scatter all drained, and the truck settled
// on it behind the stage (_menuSettle). Latched, so a later re-carve (a quality change on the settings page) never drops the
// menu back to the stage; every seat and reseed clears it.
let _menuBuilt = false, _menuSwept = false   // _menuSwept: the shader sweep was asked for this scene (_menuWarm)
const _menuSceneBuilt = () => (!terrainSystem || (terrainSystem.isRingSettled() && (!terrainSystem._far.R || !!terrainSystem._far.mesh)))
  && !propSystem?.isFilling() && !roadMeshSystem?.isFilling()
const _menuWorldShown = () => _menuWorld && _menuOpen && _worldInit && _menuBuilt
const _heldEl = document.getElementById('menu-held')   // PERF-58: the menu world's last frame over a load (_holdMenuFrame)
let _held = false
function _menuSeat () {
  if (!_menuPinned || !_menuOpen || worldSeed !== parseWorldSeed(MENU_PLACE.seed)) return null
  // Compass heading → the seat's: _seatOnGroundPlane puts the nose at −(sin h, cos h), compass c at (sin c, −cos c).
  return { align: true, menu: true, x: MENU_PLACE.x, z: MENU_PLACE.z, heading: -MENU_PLACE.heading * Math.PI / 180, drop: 0 }
}
// Dev handle (like __stage), read-only: the menu world's state. test/feat365-shots.mjs waits on `.shown` and prints it all on a
// timeout. Set this early so it exists even if the boot dies further down (a read past that point throws, which is evidence too).
window.__menuWorld = () => ({ shown: _menuWorldShown(), menuWorld: _menuWorld, menuOpen: _menuOpen, worldInit: _worldInit,
  held: _held, pinned: _menuPinned, seed: _seedString, place: MENU_PLACE, menuSeatOverride: !!_spawnOverride?.menu, mode: _gameMode,
  show: _show ? { t: +_show.t.toFixed(2), rocks: _show.rocks.length, x0: _show.x0, z0: _show.z0 } : null })

// Extract the truck's current heading (Y-yaw, radians) from its quaternion, inverse of
// setFromAxisAngle(Y, h): body forward is (0,0,-1) → world (-sin h, 0, -cos h) ⇒ h = atan2(-fx, -fz).
const _headingProbe = new THREE.Vector3()
function _currentHeading () {
  _headingProbe.set(0, 0, -1).applyQuaternion(vehicleState.quaternion)
  return Math.atan2(-_headingProbe.x, -_headingProbe.z)
}

// A road tangent yields two opposite headings (h, h+π). Return whichever is closer to `ref`
// (the truck's current facing) so a map-teleport aligns to the road without a needless 180° flip.
function _pickRoadDir (h, ref) {
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))   // → (-π, π]
  return Math.abs(wrap(h - ref)) <= Math.abs(wrap(h + Math.PI - ref)) ? h : h + Math.PI
}

// Surface height the tires rest on at a world XZ: the road top when on a road (so a spawn/teleport
// follows road grade + camber), else the terrain. Road sampling falls back to terrain when the play
// network isn't streamed there yet (e.g. a far map-teleport) — analyticHeight is defined everywhere.
function _groundSampleY (x, z) {
  // In the lab the ground is the lab's own surface. Without this the seat probe would return the
  // REAL terrain/road height (~150 m over most of seed 6) and a lab teleport would drop the truck
  // out of the sky onto the plane.
  if (_labActive) return labSystem ? labSystem.groundHeight(x, z) : 0
  // The asphalt top only ON the road's footprint (lateral ≤ half + shoulder): past it the sampler extrapolates the road's
  // grade sideways, out to ~35 m (camp.js nearRoadInfo), so a seat on a pad beside the road — FEAT-178's lift, ~10 m
  // out — sat up to 1 m under the pad floor and the truck was launched out of it onto its roof.
  if (roadSystem && typeof roadSystem.sampleRoadTopY === 'function') {
    const half = (RANGER_PARAMS.roadHalfWidth ?? 5) + (RANGER_PARAMS.roadShoulderWidth ?? 2.5)
    const nr = roadSystem.queryNearest(x, z, half + 1)
    const ry = nr?.point && Math.hypot(nr.point.x - x, nr.point.z - z) <= half ? roadSystem.sampleRoadTopY(x, z) : null
    if (ry != null) return ry
  }
  return terrainSystem ? terrainSystem.analyticHeight(x, z) : 0
}

// Fit the truck to the LOCAL GROUND PLANE at (cx,cz) facing `heading`, so it rests on a slope
// instead of being placed dead-level and clipping the uphill corners into the ground. Samples the
// surface at the four tire contact XZ (yaw-projected), fits a plane, and returns the body-center Y
// + an orientation whose up = plane normal and forward = `heading` projected onto the plane.
// `drop` (m) lifts it that much above the surface so it settles cleanly (teleport uses 0.5).
const _seatFwd = new THREE.Vector3(), _seatRight = new THREE.Vector3(), _seatNormal = new THREE.Vector3()
const _seatX = new THREE.Vector3(), _seatZ = new THREE.Vector3(), _seatMat = new THREE.Matrix4()
function _seatOnGroundPlane (cx, cz, heading, eq, drop) {
  const p = RANGER_PARAMS
  const ch = Math.cos(heading), sh = Math.sin(heading)
  const frontZ = -(p.wheelbase * p.weightRear)    // body -Z = forward → front axle at negative Z
  const rearZ  =  (p.wheelbase * p.weightFront)
  const tf = p.trackFront / 2, tr = p.trackRear / 2
  // 0=FL 1=FR 2=RL 3=RR — body-space (lx, lz) rotated into world XZ by yaw only.
  const corners = [[-tf, frontZ], [tf, frontZ], [-tr, rearZ], [tr, rearZ]]
  const oy = [], ox = [], oz = []
  for (const [lx, lz] of corners) {
    const wx =  lx * ch + lz * sh   // rotate about +Y by heading
    const wz = -lx * sh + lz * ch
    ox.push(wx); oz.push(wz); oy.push(_groundSampleY(cx + wx, cz + wz))
  }
  // Plane basis from midpoint spans (front↔rear = forward, right↔left = right).
  _seatFwd.set((ox[0] + ox[1]) / 2 - (ox[2] + ox[3]) / 2,
               (oy[0] + oy[1]) / 2 - (oy[2] + oy[3]) / 2,
               (oz[0] + oz[1]) / 2 - (oz[2] + oz[3]) / 2).normalize()   // body -Z on the plane
  _seatRight.set((ox[1] + ox[3]) / 2 - (ox[0] + ox[2]) / 2,
                 (oy[1] + oy[3]) / 2 - (oy[0] + oy[2]) / 2,
                 (oz[1] + oz[3]) / 2 - (oz[0] + oz[2]) / 2).normalize()
  _seatNormal.crossVectors(_seatRight, _seatFwd).normalize()
  if (_seatNormal.y < 0) _seatNormal.negate()
  _seatX.crossVectors(_seatFwd, _seatNormal).normalize()   // body +X (orthonormalized)
  _seatZ.copy(_seatFwd).negate()                            // body +Z (backward)
  _seatMat.makeBasis(_seatX, _seatNormal, _seatZ)
  const quat = new THREE.Quaternion().setFromRotationMatrix(_seatMat)
  // Body center = the plane point under (cx,cz) lifted (bodyY + drop) along the plane NORMAL, so the
  // ride height is perpendicular to the slope (no belly-clip). Flat ⇒ normal=(0,1,0) ⇒ pure vertical.
  const meanGy = (oy[0] + oy[1] + oy[2] + oy[3]) / 4
  const lift = eq.bodyY + drop
  return { x: cx + _seatNormal.x * lift, y: meanGy + _seatNormal.y * lift, z: cz + _seatNormal.z * lift, quat }
}

// ── BUG-286: every put-down lands clear of the props (src/landing.js) ──────────────────────────────────────────────
// Owner, 2026-11-30: "clear the spawn area, all tow resets and any other teleports". Both seats below slide the
// landing to the nearest spot where the truck meets none of: the POI markers' and route houses' boxes (what
// _syncPoiPhysics builds), every yard satellite, mailbox, road sign and barricade where it stands (from the placement
// data, so a sign whose model has not streamed in yet still counts) or lies knocked (_ornaments), every live debris
// body but the truck's own load, and the trees and rocks streamed in round the seat. A far teleport lands before its
// trees stream; they are kept off roads and pads by the scatter, so only a free-cam drop in the woods can meet one.
const LANDING_SCAN_M = 40   // m round the seat the blockers are gathered from (clearLanding's reach plus the widest thing)
const _modelHalves = new Map()   // model key → its plan reach (landing.js modelHalf), measured once
const _modelLowHalves = new Map()   // …and the reach of what stands below the truck's roof
function _landingPlaced (x, z) {
  const near = (t) => Math.hypot(t.x - x, t.z - z) < LANDING_SCAN_M
  return [...poiSystem.list().flatMap(q => q.satellites ?? []), ...poiSystem.mailboxes(), ..._roadSigns].filter(near)
}
/** The knockables near (x, z) need their model's reach; the seat awaits it (a cold boot's models may still be loading). */
function _loadLandingModels (x, z) {
  const keys = new Set([..._landingPlaced(x, z), ..._ornaments.map(o => o.sat)].map(t => t.key)).add('roadBarrier')
  return Promise.all([...keys].filter(k => !_modelHalves.has(k)).map(k => getModel(k).then(r => { _modelHalves.set(k, modelHalf(r.template)); _modelLowHalves.set(k, modelHalf(r.template, TRUCK_TOP_M)) })))
}
/** A saved pose with something standing inside the truck again (landing.js restoodInside). */
const _restoodInside = (x, z, heading) => restoodInside({ x, z, heading }, [..._landingPlaced(x, z).filter(s => PROP_MODELS[s.key]?.knockable),
  ...poiSystem.barricades().map(b => ({ key: 'roadBarrier', x: b.x, z: b.z, yaw: b.yaw }))], k => _modelLowHalves.get(k), CHASSIS_PROFILE)
function _landingBlockers (x, z) {
  const halfOf = k => _modelHalves.get(k)
  const out = solidRects([...poiSystem.list().filter(q => !q.hidden), ...poiSystem.routeHouses()], POI_PARAMS.poiCubeSize)
  placedRects(_landingPlaced(x, z), halfOf, out)
  for (const o of _ornaments) {   // a knocked one lying where it came to rest (a model again past ORNAMENT_OFF_M)
    const h = o.body == null && halfOf(o.sat.key)
    if (h) out.push(placedRect({ x: o.mesh.position.x, z: o.mesh.position.z, yaw: o.sat.yaw }, h))
  }
  const bar = halfOf('roadBarrier')
  if (bar) for (const b of poiSystem.barricades()) if (Math.hypot(b.x - x, b.z - z) < LANDING_SCAN_M) out.push(placedRect(b, bar))
  debrisSystem.planRects(out)
  if (propSystem) propRects(propSystem.collidablesNear(x, z, LANDING_SCAN_M), FLORA_PARAMS.collision.trunkRadiusScale, out)
  return out
}
/** The seat at (x, z) facing `heading`, slid clear (landing.js clearLanding). Not in the lab: its slab is its own world.
 *  BUG-322: first drop the props that stand on the roads as they are NOW. A reseed's fresh PropSystem scatters round the
 *  old truck before the new seed's network arrives, so the chunk under the new spawn can hold rocks on its road (seed
 *  2196035950 from seed 6: two, r 2.7 and 2.4 m). The owed sweep (owePropSweep) drops them a few frames later — after the
 *  seat had already slid 3.5 m off them. A pass over the chunks the landing reads, ≤ 9 at LANDING_SCAN_M. */
const _clearLanding = (x, z, heading) => {
  if (_labActive) return { x, z, heading, moved: false }
  sweepPropIntrusions(Infinity, { x, z, r: LANDING_SCAN_M })
  return clearLanding({ x, z, heading }, _landingBlockers(x, z), CHASSIS_PROFILE)
}

async function _reseatTruckAtSpawnInner () {
  const eq = computeStaticEquilibrium(RANGER_PARAMS)
  const ov = _spawnOverride   // BUG-318: the override this seat lands on (a reseed swaps _spawnOverride across the awaits below)
  // A teleport (any _spawnOverride) lands somewhere the streamed network may not reach yet. The
  // cold spawn builds its roads BEFORE seating (resolveSpawn); the teleport used to seat at once and
  // let the per-frame dispatcher fetch the network a second or two later — so the truck fell onto
  // raw terrain and the road popped in under it, while the PERF-33 freeze guard saw chunks carved
  // "correctly" against the old window and let go. Build the play band at the destination first;
  // the chunks then stream against the right roads and the guard holds until they are carved
  // (owner, 2026-10-03). Same frame-loop park as the spawn path.
  // NOT in story mode: the play network there is the frozen whole-region build, already covering
  // any teleport destination. Building "the band at the destination" meant re-routing a ~2.6 km
  // radius network around the drop point — story entry's multi-second warm, on every map
  // teleport, with no feedback (owner, 2026-10-05) — and re-centering the frozen region on it.
  // storySystem is declared further down: at the boot seat it does not exist yet (touching it throws), and FEAT-365's
  // menu boot seat HAS an override. No story can be live before the world is (every start awaits _worldReady), so
  // _worldInit guards the read.
  // NOT in the lab either (S-62): the lab never streams roads, so the build is pure waste — and the
  // truck free-falls over the lab slab while it runs.
  if (_spawnOverride && !_labActive && netClient && roadSystem && !_scnRoadsHeld && !(_worldInit && storySystem.isRoadStreamSuspended())) {
    _spawnWarmActive = true
    try {
      // PERF-58: the menu seat adopts its baked network when the bake answers this very request (seat, radius, the params
      // the build reads); otherwise, and for every other override, the band builds on the Worker.
      const text = _spawnOverride.menu ? await _menuBakeText : null
      const bake = text ? decodeMenuBake(text) : null
      if (_spawnOverride === ov && menuBakeFits(bake, worldSeed, ov.x, ov.z, roadSystem._proto.radius, RANGER_PARAMS)) {
        netClient.adopt('play', bake.data)
        perfMark('reseat: menu bake adopted')
      } else {
        perfMark('reseat: override band build')   // PERF-58: the menu boot's network build (it skips resolveSpawn's marks)
        await netClient.buildNow('play', _spawnOverride.x, _spawnOverride.z, roadSystem._proto.radius)
        perfMark('reseat: override band built')
      }
    } finally { _spawnWarmActive = false }
  }
  const exact = _spawnOverride && _spawnOverride.align === false
  let land = null
  if (exact) {
    // BUG-286: an exact pose with a prop inside the truck (a resumed run parked where a knocked sign stood: it stands
    // again on the resume, DEC-473) becomes a ground seat at the nearest clear spot, same heading, a 0.3 m drop.
    _headingProbe.set(0, 0, -1).applyQuaternion(_spawnOverride.quat)
    await _loadLandingModels(_spawnOverride.x, _spawnOverride.z)
    const h = Math.atan2(-_headingProbe.x, -_headingProbe.z)
    land = _spawnOverride.saved && !_restoodInside(_spawnOverride.x, _spawnOverride.z, h) ? { moved: false } : _clearLanding(_spawnOverride.x, _spawnOverride.z, h)
  }
  if (exact && !land.moved) {
    // Exact pose (free-cam "teleport here", Shift+R, a resumed run) — floating/off-road allowed, applied verbatim.
    vehicleState.position.set(_spawnOverride.x, _spawnOverride.y, _spawnOverride.z)
    vehicleState.quaternion.copy(_spawnOverride.quat)
  } else {
    // Ground-aligned seat: normal seed spawn, or a map double-click drop. Fit to the local plane.
    let cx, cz, heading, drop
    if (exact) {
      cx = land.x; cz = land.z; heading = land.heading; drop = 0.3
    } else if (_spawnOverride) {   // align === true
      cx = _spawnOverride.x; cz = _spawnOverride.z; heading = _spawnOverride.heading; drop = _spawnOverride.drop || 0
    } else {
      const { position: spawnPos, heading: h } = await resolveSpawn(worldSeed, RANGER_PARAMS)
      cx = spawnPos.x; cz = spawnPos.z; heading = h; drop = 0
      // BUG-141: free roam seats on level road, away from a spur's dead end, facing the long way. Story keeps the
      // unrefined spawn: its region center is captured from it (BUG-121), and its run starts at the burger joint.
      const fr = _gameMode === 'freeroam' ? roadSystem?.freeRoamSeat(roadSystem.queryNearest(cx, cz, 5)) : null
      // The seat's tangent is the way the nose points; _seatOnGroundPlane's heading puts the nose at −(sin h, cos h).
      if (fr) { cx = fr.point.x; cz = fr.point.z; heading = Math.atan2(-fr.tangent.x, -fr.tangent.z) }
    }
    if (!exact) {   // BUG-286: slid clear of every prop
      await _loadLandingModels(cx, cz)
      ;({ x: cx, z: cz } = _clearLanding(cx, cz, heading))
    }
    const seat = _seatOnGroundPlane(cx, cz, heading, eq, drop)
    vehicleState.position.set(seat.x, seat.y, seat.z)
    vehicleState.quaternion.copy(seat.quat)
  }
  // Every other field back to a fresh truck, from the one canonical shape (vehicle-state.js) — parked,
  // strutComp at static equilibrium. The pose objects keep their identity (other modules hold
  // them), and engineHealth stays the damage model's to write.
  // FEAT-33 (owner, 2026-08-22): story mode re-seats you with a DEAD truck — starting the day by
  // starting the truck is the ritual SM-INV-6 wants. Free roam / lab / scenario hand you a running
  // one so a debug reset is never gated behind a keypress.
  const { position, quaternion, velocity, angularVelocity, engineHealth, fuel, ...fresh } =
    makeVehicleState(RANGER_PARAMS, _gameMode === 'story' && !_spawnOverride?.running ? IGN_OFF : IGN_RUNNING)   // DEC-362: the tutorial's reset leaves it running
  Object.assign(vehicleState, fresh)
  resetStepCarry(RANGER_PARAMS)   // BUG-224: and the step-to-step carry physics keeps on params
  // FEAT-50: a story tank survives every seat — a teleport, a tow — the way damage does; anywhere
  // else a seat is a fresh truck with a full tank.
  if (_gameMode !== 'story') vehicleState.fuel = fuel
  vehicleState.velocity.set(0, 0, 0)
  vehicleState.angularVelocity.set(0, 0, 0)
  // Every seat (R, teleport, reseed) lands the camera on the new pose outright — the chase spring
  // would otherwise sweep across the jump and smear the frame on the way.
  snapCamera()
  _restrapFreight()
  damageModel.resetTransients()   // S-30: no burst or held peak survives the jump, story or not
  // Damage persists only across a STORY run (owner, 2026-10-02). Every free-roam seat — cold load,
  // R, a teleport, a reseed — hands you a fresh truck; the condition the last drive left behind is
  // part of that drive, not of the world. publish() so the very next physics step reads stock
  // multipliers rather than last step's.
  // The alert goes too: it holds until the damage screen is opened, so a repaired truck kept the lit
  // icon and read as still broken (owner, 2026-10-14).
  if (_gameMode !== 'story') { damageModel.setAll(1); damageModel.publish(RANGER_PARAMS); damageScreen.clearAlert() }
  // FEAT-365: the truck now stands at the menu place. BUG-318: only if THIS seat was the menu seat. Back from a story run,
  // story.exit()'s seat (the seed's spawn, no override) is still awaiting its route when the menu rebuild sets the menu
  // override; read at its end, that flag started the show ~1 km from the menu place, and the menu seat then took the truck
  // out from under the show's fixed camera and handed it back fresh (engine running, handbrake off: the held show never
  // runs updateVehicle), so it crept off at ~1 m/s (smoke menuWin, seed 3536081374: 10.3 m in 10 s).
  _menuWorld = !!ov?.menu && ov === _spawnOverride
  _menuBuilt = _menuSwept = false   // PERF-58: shown only once the ground around THIS seat is built (_menuWorldShown)
}

// Story entry seats the truck on the spawn-band network (resolveSpawn), then routes the whole region
// behind the loading screen. The road stays where it was in plan, but its vertical profile is a
// function of the build window, so the region build can move the surface under the truck by meters
// (seed 1536014377 dropped 3.2 m here while resolveSpawn still seated on a 228 m window; the
// 2.6 km region can still disagree with the 320 m band it seats on now).
// Re-fit the truck to the region's ground in place — same XZ and heading, so the region center and
// the seed's determinism are untouched. Every other seat state from the spawn seat still stands.
function _reseatOnRegionGround () {
  const p = vehicleState.position, h = _currentHeading()
  const land = _clearLanding(p.x, p.z, h)   // BUG-286 (no POI or sign stands yet here: the region's are placed when it goes live)
  const seat = _seatOnGroundPlane(land.x, land.z, h, computeStaticEquilibrium(RANGER_PARAMS), 0)
  vehicleState.position.set(seat.x, seat.y, seat.z)
  vehicleState.quaternion.copy(seat.quat)
  vehicleState.velocity.set(0, 0, 0)
  vehicleState.angularVelocity.set(0, 0, 0)
  resetStepCarry(RANGER_PARAMS)   // BUG-224
  snapCamera()
  _restrapFreight()
  damageModel.resetTransients()
}

// ── Gameplay mode gate (feature/teleport) ─────────────────────────────────────────────────
// Teleport controls (map double-click, free-cam button, Shift+R) are ENABLED per mode here.
//
// FEAT-43: free roam only. Story mode had them while it was a sandbox under construction (owner
// decision 2026-07-26); closed for the alpha (FEAT-407, DEC-810) with story.js's DEBUG_LOCKOUT —
// teleporting past the region wall is exactly what the wall exists to prevent. Harnesses seat
// through window.__teleport, which never asks this gate. DEC-045: hidden, not deleted — ?debug=1 is
// the debug mode that gives a story run its teleport and debug panel back (_DEBUG_MODE).
let _gameMode = 'freeroam'   // 'freeroam' | 'story' | 'scenario' | 'lab'
// FEAT-62: the pause menu is up. Up here, not with the scenario block, because _hidePauseMenu writes
// it and is reachable long before the module body gets that far.
let _pauseOpen = false
let _resumeHold = false   // FEAT-42: a resumed run opens frozen under #resume-card until any key
let _runEndOpen = false   // FEAT-146: the run's summary card is up — nothing behind it is in play
let _tutCardOpen = false  // FEAT-184: the intro's card (play / skip) is up — it holds the sim like a menu
let _edgeArmed = false    // FEAT-154: the edge fade is live (a deliberate teleport disarms it, like the wall; read early)
let _cardS = 0            // BUG-342: a live card's clock. The pause menu does not stop it (DEC-477: the truck drives on behind it), or the card stands there until you leave the menu
let _playedS = 0          // FEAT-146: real seconds of a live, unpaused run (the summary's playtime; the save carries it)
// FEAT-147: a HOLDING card sequence was started (the firing, mom's call, a first-use card). It holds only
// while a card is actually up, and _renderDialogue clears it once none is — so a sequence that another
// play() replaced can never leave the sim frozen.
let _cardHold = false
// The sim's real pauses. FEAT-62: a scenario's pause menu — its clock must not run behind the menu.
// FEAT-42: the resume card — the run may have been saved at speed, mid-slide even. FEAT-146: the run's end.
// FEAT-62: the paper-route scenario's definition while one runs. It is story mode under a guard: the run is built
// fresh, never written to the player's save slot, never discards it, and leaves for the main menu (_startPaperScenario).
let _paperScenario = null
function _heldPause () { return _seatsPending > 0 || _resumeHold || _runEndOpen || _tutCardOpen || (_pauseOpen && scenarioSystem.isActive()) || (_cardHold && dialogueSystem.holding) || film.replayOn }   // FEAT-391: a playing take holds the sim
const _DEBUG_MODE = _urlParams.get('debug') === '1'
function isTeleportEnabled () { return _gameMode === 'freeroam' || (_DEBUG_MODE && _gameMode === 'story') }
window.__setGameMode = (m) => { _gameMode = m }

// BUG-183 (owner, 2026-11-16: a tutorial skip mid-pump landed at the burger joint with the pump still open): THE MENU LIST.
// Every menu that belongs to where the truck stands registers here, beside its own definition: its name, whether it is
// up, and its OWN close path. _closeMenus walks the list, and every transition calls it: a seat (_reseatTruckAtSpawn —
// the skip, a tow, R, the off-road reset, a resume), a region's exit and entry (_resetRunLocals), the run's end card.
// A menu added later is closed by every transition the day it is registered. The entering stage then opens what it needs.
const _menus = []
const _menu = (name, isOpen, close) => _menus.push({ name, isOpen, close })
function _closeMenus (except = null) {
  for (const m of _menus) if (m.name !== except && m.isOpen()) m.close()
  if (except) return   // BUG-187: the map opening shuts the cards but is no transition: a tow's owed answer stands
  _towOwed = _shopAfterCard = _shopAfterHand = false   // BUG-178's owed answer belongs to the seat it was owed at
}
/** THE MAP TOGGLE (all three entry points: the M tap, the M key, the cockpit button). BUG-237 (owner, 2026-11-19): opening
 *  the map shuts every menu through its own close, and the pump's close is the CHECKOUT: so the map does not open over an
 *  open pump. Closing an open map is always allowed. */
function _toggleMap (closeMenus = false) {
  if (!map2d.isOpen()) { if (fuelStop.isOpen) return; if (closeMenus) _closeMenus('map') }   // BUG-187: a card at the POI would sit on the map's own
  map2d.toggle()
  if (map2d.isOpen()) { hintFire('mapPan'); hintFire('mapStep') } else hintFire('camera')   // FEAT-395
}
// FEAT-395: the map's re-center (C) and its arrows retire their hints; C with the map shut is the camera view. The pad's presses arrive as
// these keys. On window, capture: the open map stops its own keys there, and this listener is the earlier one.
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase()
  if (map2d.isOpen()) { if (k === 'c') hintUse('mapPan'); else if (k.startsWith('arrow')) hintUse('mapStep') } else if (k === 'c' && !e.shiftKey) hintUse('camera')
}, true)
window.__openMenus = () => _menus.filter(m => m.isOpen()).map(m => m.name)   // dev handle — test/cdp-smoke.mjs skipMenus

// ── "spawn point set" toast (feature/teleport) ────────────────────────────────────────────
// Full-opacity immediately, then fades out starting 3 s later (CSS 1 s opacity transition).
// Shown on ANY spawn-point change (teleport or Shift+R).
// BUG-297 (DEC-607): a toast is never drawn while a window is open. ONE predicate for "a window is up": every registered menu
// (_menus: diagnostics, inventory, shop, pump, map, offer cards, camp, recovery) plus the pause menu, the run-end card, the
// intro and resume cards, and a dialogue card that holds the sim. The strip's rows are CSS-hidden meanwhile (body.win-open).
const _winOpen = () => _pauseOpen || _runEndOpen || _tutCardOpen || _resumeHold || dialogueSystem.holding || _menus.some(m => m.isOpen())
// One-shot toasts (spawn point, ignition hint) go through _flash. Fired with a window open, it is QUEUED (one entry per toast,
// the latest hold wins, so the queue is at most 2 long and never holds a duplicate); a toast already up when a window opens
// is pulled back into the queue with its REMAINING hold. On the last close the queue is drawn in order, each for its hold,
// unless it is older than TOAST_STALE_MS (wall clock) — a stale toast is dropped, not shown late.
const TOAST_STALE_MS = 30000
const _toastQ = []   // { el, holdMs, at }
function _flash (el, holdMs) {
  if (!el) return
  if (_winOpen()) {
    const q = _toastQ.find(e => e.el === el)
    if (q) { q.holdMs = holdMs; return }
    _toastQ.push({ el, holdMs, at: performance.now() }); return
  }
  clearTimeout(el._tmr)
  el.style.transition = 'none'     // snap back to full opacity even if a previous fade is mid-flight
  el.style.opacity = '1'
  void el.offsetWidth              // reflow so the opacity:1 lands before the transition is re-enabled (else no fade)
  el.style.transition = 'opacity 1s ease'
  el._end = performance.now() + holdMs
  el._tmr = setTimeout(() => { el.style.opacity = '0'; el._tmr = null }, holdMs)
}
/** Per frame (from _paintAlerts): hide + queue what is up when a window opens; draw the queue when the last one closes. */
function _pumpToasts () {
  const open = _winOpen(), now = performance.now()
  document.body.classList.toggle('win-open', open)
  if (open) {
    for (const id of ['spawn-toast', 'say-toast', 'ignition-hint', 'drive-hint']) {
      const el = document.getElementById(id)
      if (el?._tmr) { clearTimeout(el._tmr); el._tmr = null; el.style.transition = 'none'; el.style.opacity = '0'
        _toastQ.push({ el, holdMs: Math.max(0, el._end - now), at: now }) }
    }
    return
  }
  for (const e of _toastQ.splice(0)) if (now - e.at <= TOAST_STALE_MS) _flash(e.el, e.holdMs)
}
function showSpawnToast () { _flash(document.getElementById('spawn-toast'), 3000) }   // any spawn-point change (teleport, Shift+R)

// ── FEAT-162 P3: the dying truck, in words at the edge only (SM-INV-10: described, never scored) ──
// The engine and each wheel speak twice: on dropping below KNOCK_FROM (the knock starts — the wheel
// cracks) and at 0 (seized — gave out). Fixed back above the line, it can speak again. The first poll
// of a live drive only takes the levels in, so a loaded run doesn't announce what it already was.
const _CORNER_NAME = ['front-left', 'front-right', 'rear-left', 'rear-right']
const _MACHINE_WORD = [
  [null, 'the engine is knocking', 'the engine seized'],
  ...(_CORNER_NAME.map(c => [null, `the ${c} wheel is damaged`, `the ${c} wheel gave out`])),
  // FEAT-216 damage alerts (words are the owner's to approve): a wheel bent 10 % further (_bentWord, BUG-342), a tire flat / failed,
  // the air filter and the oil at their wear thresholds. Spring and body-panel damage stay sound-only.
  ...(_CORNER_NAME.map(() => [null, ''])),
  ...(_CORNER_NAME.map(c => [null, `the ${c} tire is flat`, `the ${c} tire failed`])),
  [null, 'the air filter is dirty', 'the air filter is very dirty'],
  [null, 'the oil is dirty', 'the oil is very dirty'],
  // Arc trial (owner, 2026-11-24: a warning when dampers or springs get low; a run ended on front shocks at 2 %
  // with no word said). Same thresholds as the filter and the oil (wearLevel: 50 % and 30 %). Words [DEFAULT].
  [null, 'the front springs are worn', 'the front springs are badly worn'],
  [null, 'the rear springs are worn', 'the rear springs are badly worn'],
  [null, 'the front shocks are worn', 'the front shocks are badly worn'],
  [null, 'the rear shocks are worn', 'the rear shocks are badly worn'],
  // FEAT-377 (owner, 2026-12-09): a tire at 40 % says so, a separate non-critical slot below flat/failed. Its words carry the
  // condition now and, under the puncture line, what it means: _tireWornWord, written per poll (_machineWords).
  ...(_CORNER_NAME.map(() => [null, ''])),
]
const _bentWord = (i, c) => `the ${_CORNER_NAME[i]} wheel is bent: ${Math.round(c * 100)}%`   // the number the damage page and the shop show for it
const _tireWornWord = (i, c) => `the ${_CORNER_NAME[i]} tire is worn: ${Math.round(c * 100)}%${c <= DAMAGE_PARAMS.punctureCond ? ', may puncture' : ''}`
// FEAT-216 / DEC-327: critical failures stay up while true (a failed wheel, a flat or failed tire); the other words
// re-report at each further 10 % lost. Slots: 0 engine · 1-4 wheel · 5-8 bent · 9-12 tire · 13 filter · 14 oil · 15-16 springs · 17-18 shocks · 19-22 tire worn (not critical).
const _isCrit = (i, l) => (i === 0 && l > 0) || (i >= 1 && i <= 4 && l === 2) || (i >= 9 && i <= 12 && l > 0)
// DEC-287: #machine-word is the general alerts area. Every alert opens into `_alerts`, which shows ONE at a time, 2 s
// each, round-robin. A machine word stays open ALERT_WORD_S (its old 4 s fade) or until its level falls back; "Wrong way.
// Turn around" is open while the GPS says the truck points against the route.
const _alerts = new AlertCycle()
const ALERT_WORD_S = 4
const _wordState = { levels: null, said: null }
const _wordExpiry = new Map()   // alert id -> performance.now() ms it closes
function _machineWords () {
  if (!DAMAGE_PARAMS.enabled || menuStage.isActive() || storySystem.isEntering()) {
    // a new run / the menu: no word of the last truck survives (BUG-184 resets the damage baselines the same way)
    for (let i = 0; i < _MACHINE_WORD.length; i++) { _alerts.close('w' + i); _wordExpiry.delete('w' + i) }
    _wordState.levels = null; return
  }
  const lv = (c) => c <= 0 ? 2 : c < KNOCK_FROM ? 1 : 0
  const cond = [damageModel.get('engine'), ...WHEEL_IDS.map(id => damageModel.get(id)), ...WHEEL_IDS.map(id => damageModel.get(id)),
    ...TIRE_IDS.map(id => damageModel.get(id)), damageModel.get('airFilter'), damageModel.get('oil'),
    damageModel.get('springFront'), damageModel.get('springRear'), damageModel.get('damperFront'), damageModel.get('damperRear'), ...TIRE_IDS.map(id => damageModel.get(id))]
  const now = [engineLevel(cond[0], KNOCK_FROM), ...WHEEL_IDS.map((id, i) => lv(cond[1 + i])),
    ...WHEEL_IDS.map(() => 1),   // BUG-342: bent has no line to cross, only the re-report: 10 % lost since it was last said (or since the run began)
    ...TIRE_IDS.map((id, i) => cond[9 + i] <= 0 ? 2 : damageModel.flat[i] ? 1 : 0),
    wearLevel(cond[13]), wearLevel(cond[14]), wearLevel(cond[15]), wearLevel(cond[16]), wearLevel(cond[17]), wearLevel(cond[18]),
    ...TIRE_IDS.map((id, i) => tireWornLevel(cond[19 + i]))]
  WHEEL_IDS.forEach((id, i) => { _MACHINE_WORD[5 + i][1] = _bentWord(i, cond[5 + i]) })
  TIRE_IDS.forEach((id, i) => { _MACHINE_WORD[19 + i][1] = _tireWornWord(i, cond[19 + i]) })
  pollWords(_alerts, _wordExpiry, _wordState, now, cond, _isCrit, _MACHINE_WORD, performance.now(), ALERT_WORD_S, serviceScreen.isOpen)
}
// FEAT-410 (DEC-767): plain System lines on the alert strip, each its own alert that closes after ALERT_WORD_S like a word.
let _rotAt = 0
const _rotWarned = new Set()
// FEAT-410: a passing message rides the HUD's transient toast (#say-toast: 4 s, a second line replaces the first, queued while a window is open) and NEVER the alert strip, which a critical alert owns.
function _say (text, html = false) { const el = document.getElementById('say-toast'); if (el) { el[html ? 'innerHTML' : 'textContent'] = text; _flash(el, ALERT_WORD_S * 1000) } }
/** Per frame: the morning line after a sleep, the afternoon line after a long skip, the rot warning (once a second). */
function _feedbackLines () {
  const k = daySystem.takeSkip()
  if (k) { const l = k.sleep ? morningLine(k.hours, daySystem.clockH(), daySystem.stage()) : skipLine(k.fromH, k.hours); if (l) _say(l) }
  const now = performance.now()
  if (now < _rotAt) return
  _rotAt = now + 1000
  if (menuStage.isActive() || storySystem.isEntering()) { _rotWarned.clear(); return }
  for (const l of rotLines(inventorySystem.list(), _rotWarned)) _say(l)
}
/** Per frame: expire old words, mirror the GPS wrong-way flag, and paint the alert the cycle shows. */
/** DEC-806: "turn on your headlights with [L]" when it is dark and the lamps are off. DARK = nightFactor >= 0.5 (sun 1 deg below the horizon,
 *  the middle of the sky's 4..-6 deg ramp; a bore's shade counts, as it lights the beams). Fires after 5 s of dark-and-off (no flicker at the
 *  dusk edge), then once per dusk: re-armed when daylight returns (nightFactor < 0.2), or, if the lamps were turned on, after they are
 *  turned off again and 60 s of dark-and-off pass. Never with a menu or card up (_menuUp). */
let _lhNight = 0, _lhT = 0, _lhNeed = 5
function _lightsToast (dt) {
  if (_lhNight < 0.2) _lhNeed = 5
  const wait = _lhNight >= 0.5 && getHeadlightMode() === 0
  if (getHeadlightMode() > 0 && _lhNight >= 0.5 && _lhNeed === Infinity) _lhNeed = 60
  if (!wait) { _lhT = 0; return }
  if (_menuUp()) return
  if ((_lhT += dt) >= _lhNeed) { _lhNeed = Infinity; _say(`turn on your headlights with ${keycap('L')}`, true) }
}
function _paintAlerts (dt) {
  _pumpToasts()
  _lightsToast(dt)
  _feedbackLines()
  // BUG-297 (DEC-607): a window open freezes the alerts: the cycle does not advance and a word's expiry is pushed out by the
  // time the window was up, so a word fired meanwhile starts its ALERT_WORD_S when the window closes. Critical alerts (DEC-327)
  // have no expiry and simply show again. #machine-word itself is CSS-hidden (body.win-open) so nothing draws over the window.
  if (document.body.classList.contains('win-open')) { for (const [id, at] of _wordExpiry) _wordExpiry.set(id, at + dt * 1000); return }
  const t = performance.now()
  for (const [id, at] of _wordExpiry) if (t >= at) { _alerts.close(id); _wordExpiry.delete(id) }
  const card = dialogueSystem.current()
  if (gpsSystem?.wrongWay && !map2d.isOpen() && !card?.phone && !card?.call) _alerts.open('wrongWay', 'Wrong way. Turn around')   // BUG-280: never over the map; FEAT-400: nor while a call is on
  else _alerts.close('wrongWay')
  const a = _alerts.tick(dt)
  const el = document.getElementById('machine-word')
  if (!el) return
  if (a && el.textContent !== a.text) { el.textContent = a.text; el.classList.toggle('bad', !!a.bad) }
  el.style.opacity = a ? '1' : '0'
}
// BUG-204: the alert strip's rows sit under the job stack whatever it holds (index.html --job-stack-b). Written on a
// size change only; an empty stack (no job) unsets it, so the rows keep their own % heights.
{
  const stack = document.getElementById('job-stack')
  if (stack) new ResizeObserver(() => {
    const h = stack.offsetHeight
    // FEAT-342: in the Roamer job block (bottom left) the stack is off the strip's way, so nothing is anchored under it.
    if (h > 0 && !stack.closest('#job-block')) document.body.style.setProperty('--job-stack-b', `${stack.offsetTop + h + 8}px`)
    else document.body.style.removeProperty('--job-stack-b')
  }).observe(stack)
}

// BUG-297: the strip's rows also sit under the top-right dock (energy / hunger / wallet), which they would otherwise cover at Big UI widths.
{
  const dock = document.getElementById('hud-dock')
  // FEAT-356: the dock is the status block alone (the side menu hangs under it, out of flow). The UI size (--ui-zoom, FEAT-355) zooms every toast (css px = viewport
  // px / zoom), so the offset is divided by it. The dock's own zoom is the UI size CAPPED so block + open list with a job (425 css px) stay above the gauge cluster
  // (290 px x its zoom: --ui-zoom, or --ui-zoom / 1.4 from 130 %): --dock-zoom. --win-pad clears the block for the 718 px inventory / diagnostics card. Refires on
  // resize and on a UI-size change (the dock's css box does not change under zoom).
  const setDockB = () => {
    const root = document.documentElement, z = parseFloat(getComputedStyle(root).getPropertyValue('--ui-zoom')) || 1
    const big = z >= 1.3, zc = big ? z / 1.4 : z
    const zd = Math.min(z, Math.max(0.4, (innerHeight - 290 * zc) / 425))
    if (root.style.getPropertyValue('--dock-zoom') !== String(zd)) root.style.setProperty('--dock-zoom', zd)   // unchanged = no style mutation, so the observer below cannot loop
    document.body.style.setProperty('--win-pad', innerWidth < (big ? 718 : 718 * z) + 2 * (331 * zd + 14) ? '330px' : '0px')
    document.body.style.setProperty('--dmg-zoom', Math.min(z, innerHeight / (big ? 536 : 668)))   // the diagnostics card is up to 520 css px tall at Big (a 1000 px wide window), 652 below, + 16: the UI size, capped so title and foot stay on screen
    document.body.style.setProperty('--dock-b', `${dock.getBoundingClientRect().bottom / z + 8}px`)
  }
  if (dock) {
    new ResizeObserver(setDockB).observe(dock)
    window.addEventListener('resize', setDockB)
    new MutationObserver(setDockB).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
  }
}

// ── FEAT-33 "hold I to start the truck" hint ──────────────────────────────────────────────
// Raised by vehicle.js whenever the driver asks for throttle with the key off. Re-raised every
// frame W is held, so the toast holds at full opacity while they keep trying and fades 1.5 s after
// they stop (or the moment the starter engages — the hint has done its job by then).
function showIgnitionHint () { _flash(document.getElementById('ignition-hint'), 1500) }
window.__toasts = { spawn: showSpawnToast, ignition: showIgnitionHint, queued: () => _toastQ.map(e => e.el.id) }   // dev handle — test/cdp-smoke.mjs step toasts

// ── Teleport / set-spawn primitives (feature/teleport) ────────────────────────────────────
// Two flavors of spawn override (see _reseatTruckAtSpawnInner):
//   align:true  — snap to the local ground plane at (x,z)+heading (map double-click, seed spawn).
//   align:false — exact body pose (free-cam "teleport here", Shift+R): floating/off-road preserved.
// teleport* both move the truck NOW and make R return here; setSpawnHere only records the pose.
// FEAT-43: a deliberate teleport DISARMS the story-mode region wall, exactly the way an active
// Quick Job does. Without this the wall clamps the truck straight back on the next tick and a
// teleport outside the region is a no-op. The wall re-arms the moment the player is inside again,
// so this loosens the fence for the jump only — it never disables it.
function teleportToGround (x, z, heading, drop, running = false) {
  _spawnOverride = { align: true, x, z, heading, drop, running }
  storySystem?.notifyTeleport()
  _edgeArmed = false   // FEAT-154: the edge fade obeys the same rule as the wall
  showSpawnToast()
  return _reseatTruckAtSpawn()   // the smoke awaits the seat (it waits on a network build) rather than guessing
}
function teleportToPose (x, y, z, quat) {
  _spawnOverride = { align: false, x, y, z, quat: quat.clone() }
  storySystem?.notifyTeleport()
  _edgeArmed = false
  void _reseatTruckAtSpawn()
  showSpawnToast()
}
function setSpawnHere () {
  const p = vehicleState.position
  _spawnOverride = { align: false, x: p.x, y: p.y, z: p.z, quat: vehicleState.quaternion.clone() }
  showSpawnToast()
}

// ── Fixed-timestep loop constants (RESEARCH §Pattern 2) ─────────────────────
// PHYSICS_DT: the physics step (D-09). Single source of truth — passed down as `dt` to
// everything that steps. NEVER use 1/60 or 0.0167 literals below.
const PHYSICS_DT = 1 / 60        // physics step: 16.667ms (D-09)
const MAX_FRAME_TIME = 0.25       // spiral-of-death clamp: 250ms (T-01-04 mitigation)

// FEAT-63: the spare-time pump's budget, at the very bottom of loop(). The margin is what keeps a
// pumped frame from being the one that misses vsync — the estimate of "time already spent" cannot
// see the driver's own work after we return. The floor guarantees forward progress on a machine
// that is permanently over budget: the re-plan gets slower, never stuck.
const FRAME_BUDGET_MS = 1000 / 60
const PUMP_MARGIN_MS  = 2
const PUMP_FLOOR_MS   = 0.5

let simTime = 0  // accumulated simulation time in seconds; incremented by PHYSICS_DT each physics step

let accumulator = 0
let _prevRenderT = 0    // BUG-102: the sim time of _prevRenderPos, so the drawn pose has a time (the chase's clock)
let _cameraDrawnT = 0   // BUG-102: that drawn time at the last camera update

// Subframe render interpolation: track the physics state from immediately before the last step.
// After the accumulator drains, lerp(prevRender, current, accumulator/PHYSICS_DT) eliminates the
// one-frame jitter that occurs when the render loop and physics loop drift in/out of sync.
const _prevRenderPos  = new THREE.Vector3()
const _prevRenderQuat = new THREE.Quaternion()
const _renderPos      = new THREE.Vector3()      // this frame's interpolated pose (scratch, reused)
const _renderQuat     = new THREE.Quaternion()
let currentTime = performance.now() / 1000

// ── Vehicle state ────────────────────────────────────────────────────────────
// The player's truck. Mutated each physics step by vehicle.js (input) and physics.js (dynamics);
// units, sign conventions and the wheel index (0=FL, 1=FR, 2=RL, 3=RR) are in GLOSSARY.md.
// The SHAPE and its static-equilibrium seeding live in src/vehicle-state.js — FEAT-41's menu stage
// runs a SECOND truck in its own physics world, and two copies of that literal would drift the
// first time a field was added to one and not the other.
const vehicleState = makeVehicleState(RANGER_PARAMS)

// ── SM-3 damage model ────────────────────────────────────────────────────────────────────────────
// One instance per run. Starts at 100% (a new truck); the jalopy generator will replace this with a
// seeded roll over starting wear later in SM-3. publish() runs immediately so the physics stack sees
// defined multipliers on the very first step rather than falling back to its `?? 1` defaults.
const damageModel = new DamageModel({ params: RANGER_PARAMS })
damageModel.publish(RANGER_PARAMS)
window.__damage = damageModel   // debug panel + the damage GUI read this
// SM-3: the fitted parts. Free roam drives whatever params hold; a story run starts on stock parts
// (onRegionLive). A fit changes the load ratings (TRUCK) and the damage conditions, so both re-read.
const partsSystem = new PartsSystem({ params: RANGER_PARAMS, damage: damageModel, onChange: () => {
  TRUCK = truckConfig(DEFAULT_VEHICLE_MODEL, partsSystem.loadUpgrades())
  damageModel.publish(RANGER_PARAMS)
  setMods(modModels(runParts.fitted))   // FEAT-204: the bolt-ons on the truck (setMods: createVehicleModel, below; never called before it)
  RANGER_PARAMS.fittedKg = partsSystem.boltOnKg()   // …and their mass on the chassis (DEC-373; the chassis is built later on first boot)
  window.__syncChassisMass?.()
  inventoryScreen.render()              // …and the slots a roof rack adds or takes away
} })
window.__parts = partsSystem   // dev handle — test/cdp-smoke.mjs fits the FEAT-204 bolt-ons
// The diagnostic readout, toggled from the debug panel's Damage folder. Hidden by default and free
// while hidden; it is how a drive's wear is evaluated, since wear rates and a tenth-of-a-second
// impact are otherwise invisible from behind the wheel.
const damageHUD = new DamageHUD(damageModel, vehicleState)
// FEAT-90: the player's damage screen (V or the left-edge icon, parked only). The suppress
// callback runs per frame, long after menuStage is initialized below.
const damageScreen = new DamageScreen(damageModel, vehicleState, () => menuStage.isActive())
damageScreen.partName = (track) => PARTS[partsSystem.fitted(track)]?.name   // FEAT-165: which tire is on
_menu('damage', () => damageScreen.isOpen, () => damageScreen.close())


// ── Renderer ─────────────────────────────────────────────────────────────────
const canvas = document.querySelector('canvas')
const renderer = new THREE.WebGLRenderer({ antialias: !_NOAA, canvas })  // ?noaa=1 → AA off (PERF-08 A/B)
renderer.setPixelRatio(window.devicePixelRatio)
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.shadowMap.enabled = true
// QUAL-18: patch THREE.ShaderChunk so the realtime shadow-map edge dissolves instead of drawing a
// hard line. MUST run before any material compiles (first render). Baked prop shadows (PERF-07) have
// their own distance fade in the terrain shader; this covers the truck's realtime map.
// fadeStart 0.82 (up from the 0.72 default): the frustum is tighter now that the presets trade
// extent for texel size, so the dissolve has to start later or it eats a visible chunk of the
// shadowed world. 0.82 of the ±40 m near frustum ⇒ full shadows to ~33 m, gone by 40 m.
installShadowEdgeFade({ fadeStart: 0.82 })
// BUG-78 + BUG-217: the two sun lights' shadows act as one. The near map's shadow also gates the far
// cascade, so the truck can be kept OUT of the far map (see the wrapped shadow pass by sunFar) without its
// shadow dropping to the near light's 40 % share; and ground the far map shades ignores the near map, so
// the near map's box and its clipped casters never show as a brightness edge (equations in shadow-fade.js).
installNearShadowCoupling()
// BUG-344: a lamp or point light that is off costs the shader one compare, so all eight can be in the scene together (light-set.js).
installLightSkip()
// BUG-228: dither at the output. The canvas holds 8 bits per channel, so a smooth, dark ramp (the menu floor, a
// dusk sky, distance fog) shows as visible steps, and the exposure meter slides them across the scene. A static
// screen-space noise of about one 8-bit level, added just before the 8-bit write (after tone mapping, the sRGB
// encode and fog), dissolves each step into a grain the eye averages. Triangular noise in ±1 level (the sum of two
// of three's `rand` hashes), not three's own uniform ±0.5: measured on the dusk sky, the uniform one leaves values
// near a level's center unrounded, so flat patches up to 25 px long survive and slide with the exposure just as the
// bands did; the triangular one keeps the grain even at every level. Channels shifted R+, G−, B+ as three does, so
// the grain is mostly color, not brightness. Installed here, unconditionally, instead of `material.dithering =
// true` at ~40 creation sites plus every GLB and clone: every built-in lit/basic material includes this chunk; the
// custom output shaders (sky, moon, dust, impostors, lab floor) include it by hand, last. Self-contained, so a
// ShaderMaterial without <common> can use it. The bake shaders return before it (terrain-bake.js); depth/shadow
// materials never include it.
THREE.ShaderChunk.dithering_fragment = /* glsl */`{
  highp vec2 ditherP = gl_FragCoord.xy;
  highp float ditherA = fract(sin(mod(dot(ditherP, vec2(12.9898, 78.233)), 3.141592653589793)) * 43758.5453);
  highp float ditherB = fract(sin(mod(dot(ditherP + vec2(0.5, 17.25), vec2(12.9898, 78.233)), 3.141592653589793)) * 43758.5453);
  gl_FragColor.rgb += (ditherA + ditherB - 1.0) * vec3(1.0, -1.0, 1.0) / 255.0;
}`
// PERF-16: stop re-rendering the sun's whole shadow pass every frame. Three defaults autoUpdate=true,
// so the 1536²/2048² shadow map is re-rendered each frame even parked under a static sun (measured
// ~9 pp renderer-main, ~3 pp GPU). We drive needsUpdate on-demand from the shadow-follow block in
// loop() instead — re-armed only when the shadow could actually change (camera crossed a texel, the
// sun moved, world geometry streamed, or the vehicle is in motion). First frame needs one render.
renderer.shadowMap.autoUpdate  = false
renderer.shadowMap.needsUpdate = true

// ── FEAT-41: the menu stage ──────────────────────────────────────────────────
// The live 3D scene behind the main menu, and the loading screen for every mode entry after that.
// Constructed HERE — right after the renderer, long before the world exists — because everything
// below is a run of top-level awaits, and the stage's own rAF loop animates through the gaps
// between them. That is what turns the cold-boot wait into the truck drop rather than a black
// screen with text. loop() takes the driving off it the moment it starts (stopStandalone).
//
// `?nomenu=1` BYPASSES the menu and boots straight into free roam, the way the game did before this
// feature. The headless harnesses that drive a real page — test/screenshot.mjs, profile.mjs,
// hitch-report.mjs, story-coldload.mjs — all pass it: they wait on window.__rsReady and then expect
// to be looking at the WORLD, and a menu in front of it would leave them screenshotting a truck on
// a dirt mound. The stage is still constructed (so the pause menu's way back to it works), just
// never raised.
const _noMenu = _urlParams.has('nomenu')
const _frameDue = createFrameCap()   // PERF-48: one cap for the stage's own loop and loop(), so the display rate is known by the handover
const menuStage = new MenuStage({
  active: !_noMenu,
  // The boot splash must not lift before there is something behind it: this fires after the
  // stage's first PAINTED frame, not merely when it is built.
  onFirstFrame: () => { const bl = document.getElementById('boot-loading'); if (bl) bl.style.display = 'none' },
  // The frames the stage draws itself, until loop() starts: capped like loop()'s, and counted (FEAT-432).
  onFrame: (t) => { const due = _frameDue(t, _settings.frameCap); if (due && _fpsTick) _countFrame(t); return due },
})
void menuStage.begin(renderer)   // deliberately not awaited — it must run DURING the init below
if (_noMenu) {
  document.body.classList.remove('stage-on')
  const mm = document.getElementById('main-menu'); if (mm) mm.style.display = 'none'
}
// While the stage owns the screen the world sim is HELD: nothing should be driving the truck behind
// a menu. The hold skips only the fixed-step block, so storySystem.update() — the region-entry pump,
// which lives after it — keeps running, and terrain/roads keep streaming. That is the whole trick
// behind "the load animates".
let _simHeld = !_noMenu
let _loadSweep = false   // BUG-344: a load's shader sweep is on (or done), until the loading screen goes (_shadersWarm)

// THE MENU IS WIRED HERE, not at the bottom of this module with every other listener. main.js's
// remaining body is a long run of top-level awaits, so a listener registered down there does not
// exist for the whole of worldgen — the buttons were visibly dead for the first ~10 s and a click
// did nothing at all (owner, 2026-09-06). Registered here they respond immediately; the two
// handlers that actually reach into the world await _worldReady first and sit on the load caption
// until it resolves, which is what "click, then hang on loading" means.
//
// Everything these listeners call before that await must be either a hoisted function or a binding
// declared ABOVE this line — a const further down is in its temporal dead zone (unreachable, and
// touching it throws) until the module body gets there.
let _worldInit = false
let _resolveWorldReady
const _worldReady = new Promise((res) => { _resolveWorldReady = res })

// FEAT-365 (DEC-635): the game's name is typed ONCE, in index.html's <title> (the tab has it before any JS runs);
// the main menu's title reads it from there. "The Roamer" is a working title (DEC-634: not settled).
const GAME_TITLE = document.title
document.getElementById('mm-title').textContent = GAME_TITLE

document.getElementById('ss-start')?.addEventListener('click', () => _startStory(_resolveSeed(document.getElementById('ss-seed')?.value)))

// ── FEAT-41: run setup + settings ────────────────────────────────────────────────────────────────
// Every choice lives in src/settings.js (localStorage). Two kinds, two pages (owner, 2026-10-20):
//   GENERATION (setup page, pre-game only): the world knobs and the gearbox — what was generated or
//     fitted, applied when a run starts (the debug panel remains for live tweaks).
//   PLAYER (settings page, main menu + pause menu): assists and controller feel — applied the moment
//     they change, never part of a world. Each is the same-named field of the object in _LIVE.
// Both pages draw their ◂ value ▸ rows from this one table, keyed by the settings key.
const _settings = loadSettings()
const _LIVE = { steerAssist: PAD_PARAMS, oversteerAssist: PAD_PARAMS, steerShape: PAD_PARAMS, clutchAssist: RANGER_PARAMS, abs: RANGER_PARAMS,
  throttleAssist: RANGER_PARAMS, tractionControl: RANGER_PARAMS, stickDeadzone: PAD_PARAMS, orbitHold: PAD_PARAMS, orbitReturnSpeed: PAD_PARAMS, reverseFlip: PAD_PARAMS, vibration: RUMBLE_PARAMS, padLayout: PAD_PARAMS }
for (const [k, o] of Object.entries(_LIVE)) o[k] = _settings[k]
setUnits(_settings.units)   // FEAT-408
setShakeOn(_settings.screenShake)   // FEAT-367: the one setting with no _LIVE object — applied here and on change
initHints(document.getElementById('hint-toast'), () => _settings.hints)
window.__hints = { fire: hintFire, seen: hintsSeen,
  // dev: show the anchor of 'due' with a fake job (the frame loop hides it again), then fire the hint; forgets what was seen
  demo (id) { hintsReset(); document.body.classList.add('story-run'); _mountRoamerHud(true); document.getElementById('job-block').classList.add('has-job'); document.getElementById('jb-due').textContent = '1h 20m'; document.getElementById('rank-timer').style.display = 'block'; hintFire(id) } }   // dev handle — test/cdp-smoke.mjs step hints
const _STOCK_BOX = RANGER_PARAMS.transmission   // 'auto' = the truck's own automatic
// `difficulty` is not stored: it names the preset the three knobs AND the four rule rows match ("custom" when none),
// and picking one sets them all (FEAT-296: a preset is a world and a set of rules).
/** The setup page's world, from the saved knobs. */
const _world = () => ({ t: _settings.worldTerrain, p: _settings.worldPoi, r: _settings.worldRoads })
const _setWorld = (w) => { _settings.worldTerrain = w.t; _settings.worldPoi = w.p; _settings.worldRoads = w.r }
/** FEAT-296: the setup page's rules, from the saved rows (settings keys rule<Row>). */
const _RULE_KEY = { damage: 'ruleDamage', hunger: 'ruleHunger', cost: 'ruleCost', fuel: 'ruleFuel', tows: 'ruleTows', death: 'ruleDeath' }
const _setupRules = () => legalRules(Object.fromEntries(Object.entries(_RULE_KEY).map(([row, k]) => [row, _settings[k]])))
for (const [row, lv] of Object.entries(_setupRules())) _settings[_RULE_KEY[row]] = lv   // DEC-475: a renamed or junk level reads as its legal one
const _difficultyOf = (w, r) => Object.keys(DIFFICULTY_PRESETS).find(id => {
  const p = DIFFICULTY_PRESETS[id]
  return presetOf(w) === p.world && Object.keys(_RULE_KEY).every(row => p[row] === r[row])
}) ?? null
const _ruleRow = (row, name) => ({ name, show: () => _setupMode === 'story', opts: Object.keys(DIFFICULTY_ROWS[row]).map(l => [l, l]) })
const FRAME_CAPS = [60, 30, 90, 120, 0]
const _sameCap = (cap) => (_frameDue.rate(0) && FRAME_CAPS.find(c => _frameDue.rate(c) === _frameDue.rate(cap))) || cap
const SELECTORS = {
  // FEAT-156: the new-game page's mode. Page state, never saved (owner, 2026-10-31): get/set, no key.
  gameMode:     { name: 'mode', opts: [['story', 'story'], ['scenarios', 'scenarios'], ['freeroam', 'free roam'], ['lab', 'testing lab']],
                  get: () => _setupMode, set: (m) => _setSetupMode(m) },
  worldPreset:  { name: 'difficulty',      opts: Object.keys(DIFFICULTY_PRESETS).map(id => [id, id]),
                  get: () => _difficultyOf(_world(), _setupRules()) ?? 'custom',
                  set: (id) => { const p = DIFFICULTY_PRESETS[id]; _setWorld(WORLD_PRESETS[p.world]); for (const row in _RULE_KEY) _settings[_RULE_KEY[row]] = p[row] } },
  worldTerrain: { name: 'hills', opts: KNOBS.t.map(v => [v, `${v} %`]) },
  worldRoads:   { name: 'road steepness',    opts: KNOBS.r },
  // FEAT-296 (DEC-433): the rule rows — story only (free roam has no economy to scale), shown under "rules".
  ruleDamage:   _ruleRow('damage', 'damage'),
  ruleHunger:   _ruleRow('hunger', 'hunger'),
  ruleCost:     _ruleRow('cost', 'cost scaling'),
  ruleFuel:     _ruleRow('fuel', 'fuel burn'),     // DEC-475
  ruleTows:     _ruleRow('tows', 'free tows'),
  ruleDeath:    _ruleRow('death', 'death'),
  // FEAT-205: free roam's truck — stock, or the one a won run saved. Page state, never saved; shown only with a winner to pick.
  // DEC-575: every win is kept: 'stock', then 0.. = the list index (save.js truckName: "Winning truck N").
  truck:        { name: 'truck', get opts () { return [['stock', 'stock'], ...loadTrucks().map((_, i) => [i, truckName(i).toLowerCase()])] }, show: () => _setupMode === 'freeroam' && loadTrucks().length > 0,
                  get: () => _setupTruck, set: (t) => { _setupTruck = t } },
  gearbox:      { name: 'gearbox',         opts: [['auto', 'automatic'], ['manual', 'manual']] },
  // FEAT-366: the paper scenario's route size, on its options page only (page state, never saved). Larry's card then shows no size picker.
  customers:    { name: 'customers', get opts () { return PAPER_PARAMS.tiers.map((n, i) => [i, `${n} papers`]) },
                  show: () => _scoDef()?.kind === 'paper',
                  get: () => _scnSize, set: (i) => { _scnSize = i } },
  steerAssist:  { name: 'steering assist', opts: [[true, 'on'], [false, 'off']] },
  oversteerAssist: { name: 'oversteer assist', opts: [[true, 'on'], [false, 'off']] },   // FEAT-338 (DEC-537)
  // A slider: 0 % linear … 100 % parabolic … 150 % (gamepad.js steerCurve), with a tiny plot of the map.
  // i / 10 so the saved value round-trips to exactly the same notch. Shown only with the assist off —
  // the only time it acts.
  steerShape:   { name: 'center softening', slider: true, plot: steerCurve, max: 1.5,
                  show: () => !_settings.steerAssist, opts: Array.from({ length: 16 }, (_, i) => [i / 10, `${i * 10} %`]) },
  clutchAssist: { name: 'clutch assist',   opts: [[true, 'on'], [false, 'off']] },
  abs:          { name: 'anti-lock brakes', opts: [[true, 'on'], [false, 'off']] },
  throttleAssist:  { name: 'throttle assist',  opts: [[true, 'on'], [false, 'off']] },   // FEAT-159 (src/traction.js)
  tractionControl: { name: 'traction control', opts: [[true, 'on'], [false, 'off']] },
  stickDeadzone: { name: 'stick deadzone', opts: Array.from({ length: 11 }, (_, i) => [i * 2 / 100, `${i * 2} %`]) },   // DEC-490: 0–20 % in 2 % steps
  // DEC-583: the chase re-centre — wait (0–5 s in 0.25 s notches, then never: settings.js ORBIT_HOLD_NEVER), then turn back
  // behind the truck at a speed (deg/s). i / 4 and i · 30 round-trip exactly. The reverse flip is a plain on/off.
  orbitHold:    { name: 'orbit re-center time', slider: true, max: ORBIT_HOLD_NEVER,
                  opts: [...Array.from({ length: 21 }, (_, i) => [i / 4, `${(i / 4).toFixed(2)} s`]), [ORBIT_HOLD_NEVER, 'never']] },
  orbitReturnSpeed: { name: 'orbit re-center speed', slider: true, max: 600, opts: Array.from({ length: 20 }, (_, i) => [(i + 1) * 30, `${(i + 1) * 30} °/s`]) },
  reverseFlip:  { name: 'camera flip when reversing', opts: [[true, 'on'], [false, 'off']] },
  units:        { name: 'units', opts: [['imperial', 'imperial'], ['metric', 'metric']] },   // FEAT-408 (DEC-743): src/units.js
  hints:        { name: 'first-time hints', opts: [[true, 'on'], [false, 'off']] },   // FEAT-395 (src/hints.js)
  screenShake:  { name: 'screen shake', opts: [[true, 'on'], [false, 'off']] },   // FEAT-367 (src/hit-feedback.js)
  vibration:    { name: 'controller vibration', opts: [[0, 'off'], [0.5, 'low'], [1, 'normal'], [1.5, 'high']] },   // FEAT-247 (src/pad-rumble.js)
  padLayout:    { name: 'pad layout', opts: [['Professor', 'Professor'], ['Ventura Highway', 'Ventura Highway'], ['do not be late', 'do not be late']] },   // DEC-431 (gamepad.js PAD_LAYOUTS)
  uiScale:      { name: 'UI size', slider: true, max: 160, opts: Array.from({ length: 12 }, (_, i) => [50 + i * 10, `${50 + i * 10} %`]) },   // FEAT-355 (DEC-622)
  quality:      { name: 'quality', opts: [['Low', 'low'], ['Normal', 'normal'], ['High', 'high'], ['Ultra', 'ultra']] },   // owner, 2026-12-24 (QUALITY_PRESETS)
  // PERF-48, DEC-185, PERF-63: each cap reads as the rate it gives on this screen (60 on 165 Hz: "55 fps"); caps that give the
  // same rate show once, as the first of them. The saved value stays the cap. Rate not known yet: the plain names.
  frameCap:     { name: 'frame rate',
                  get opts () { return FRAME_CAPS.filter(c => _sameCap(c) === c).map(c => [c, c ? `${Math.round(_frameDue.rate(c) || c)} fps` : 'display rate']) },
                  get: () => _sameCap(_settings.frameCap) },
  fpsCounter:   { name: 'fps counter', opts: [[false, 'off'], [true, 'on']] },   // FEAT-432 (DEC-980)
  // FEAT-363: a circuit scenario's laps and layout, on its options page (FEAT-366) only; the board shown follows them. Page
  // state, never saved. ponytail: one pair shared by every circuit; per-circuit state if a second circuit wants its own.
  scnLaps:      { name: 'laps', opts: CIRCUIT_LAPS.map(n => [n, `${n}`]), show: () => _scoDef()?.kind === 'circuit',
                  get: () => _circuitLaps, set: (n) => { _circuitLaps = n; _renderScoBoard() } },
  scnReverse:   { name: 'layout', opts: [[false, 'forward'], [true, 'reverse']], show: () => _scoDef()?.kind === 'circuit',
                  get: () => _circuitReverse, set: (r) => { _circuitReverse = r; _renderScoBoard() } },
}
/** FEAT-355: the UI size, percent. CSS zoom reads --ui-zoom; `data-ui-scale=big` (index.html) switches the re-flowed layouts on from 130 %. */
function _applyUiScale (pct) {
  document.documentElement.style.setProperty('--ui-zoom', pct / 100)
  if (pct >= 130) document.documentElement.dataset.uiScale = 'big'; else delete document.documentElement.dataset.uiScale
  placeHint()
}
_applyUiScale(_settings.uiScale)
// FEAT-432 (DEC-980): in src/ because it is a player's setting (to report lag), not a diagnostic. null = off.
let _fpsTick = null
const _fpsEl = document.getElementById('fps-counter')
function _applyFpsCounter (on) {
  _fpsTick = on ? createFpsMeter() : null
  _fpsEl.textContent = ''   // empty = hidden (index.html :empty) until the first half second is counted
}
function _countFrame (t) { const s = _fpsTick(t); if (s) _fpsEl.textContent = s }
_applyFpsCounter(_settings.fpsCounter)
window.__applyUiScale = _applyUiScale   // dev handle — test/cdp-smoke.mjs sizes the UI
window.__settings = _settings   // dev handle — test/cdp-smoke.mjs marks the browser as played before (FEAT-184 playedBefore)
let _setupTruck = 'stock'   // FEAT-205
let _scnSize = 0   // FEAT-366: the customers row's rung (an index into PAPER_PARAMS.tiers); _startStory hands it to _paperSizeIdx
let _circuitLaps = CIRCUIT_LAPS[0], _circuitReverse = false   // FEAT-363
let _setupMode = 'story'   // FEAT-156: the new-game page's mode — 'story' | 'scenarios' | 'freeroam' | 'lab'
function _fitGearbox (gearbox = _settings.gearbox) {
  fitTransmission(RANGER_PARAMS, vehicleState, gearbox === 'manual' ? 'm5odr1' : _STOCK_BOX)
}
/** Redraw every selector row (both pages) and the setup page's world-code line from _settings. */
function _renderSelectors () {
  for (const b of document.querySelectorAll('button.mm-sel')) {
    const sel = SELECTORS[b.dataset.key]
    const value = sel.get ? sel.get() : _settings[b.dataset.key]
    let label = sel.opts.find(([v]) => v === value)?.[1] ?? value
    if (sel.slider) label = `<span class="sel-bar"><b style="width:${value / (sel.max ?? 1) * 100}%"></b></span>${label}`
    // output vs input over [-1, 1]: faint axes, the curve. Its own line under the row, shown only
    // while the row is highlighted (index.html .sel-plot).
    let plot = ''
    if (sel.plot) {
      const pts = Array.from({ length: 41 }, (_, i) => { const x = i / 20 - 1; return `${x},${-sel.plot(x, value)}` }).join(' ')
      plot = `<svg class="sel-plot" viewBox="-1.1 -1.1 2.2 2.2" preserveAspectRatio="xMaxYMid meet">`
        + `<path d="M-1 0H1M0 -1V1"/><polyline points="${pts}"/>`
        + `<text x="1.05" y="0.25" text-anchor="end">axis</text><text transform="translate(-0.06 -0.06) rotate(-90)">steering</text></svg>`
    }
    b.style.display = sel.show && !sel.show() ? 'none' : ''
    b.innerHTML = `<span>${sel.name}</span><span class="sel-val"><i class="sel-prev">◂</i>`
      + `${label}<i class="sel-next">▸</i></span>${plot}`
  }
  const code = document.getElementById('su-code')
  // The code (seed/world knobs) means something only once a seed is typed: a random world has nothing to share yet.
  const seed = parseWorldCode(document.getElementById('su-seed')?.value ?? '').seed
  if (code) code.textContent = seed ? `share this world: ${formatWorldCode(seed, _world())}` : 'seed: random'
}
/** Step a selector by `dir` (±1), save, and apply what applies live. */
function _cycleSelector (b, dir) {
  const key = b.dataset.key
  const { opts, get, set } = SELECTORS[key]
  const i = opts.findIndex(([v]) => v === (get ? get() : _settings[key]))   // -1 (custom) steps onto either end
  // A slider stops at its ends; a selector wraps. `dir` may step more than one notch (a bar click).
  const next = SELECTORS[key].slider
    ? opts[Math.max(0, Math.min(opts.length - 1, i + dir))][0]
    : opts[(i + dir + opts.length) % opts.length][0]
  if (set) set(next); else _settings[key] = next
  saveSettings(_settings)
  if (_LIVE[key]) _LIVE[key][key] = _settings[key]
  if (key === 'uiScale') _applyUiScale(next)
  if (key === 'fpsCounter') _applyFpsCounter(next)
  if (key === 'quality') applyQuality(next)
  if (key === 'padLayout') _syncPadLayout()
  if (key === 'screenShake') setShakeOn(next)
  if (key === 'units') { setUnits(next); gaugeCluster.repaintUnits() }
  _renderSelectors()
}
/** Wire a selector row's clicks (◂ / ▸ / a slider's bar). Rows built later (the scenario list's) call it too. */
function _bindSelector (b) {
  b.addEventListener('click', (e) => {
    const bar = e.target.closest('.sel-bar')
    if (bar) {   // a slider's bar: jump to the notch under the pointer
      const { opts } = SELECTORS[b.dataset.key]
      const r = bar.getBoundingClientRect()
      const want = Math.round((e.clientX - r.left) / r.width * (opts.length - 1))
      _cycleSelector(b, want - opts.findIndex(([v]) => v === _settings[b.dataset.key]))
      return
    }
    _cycleSelector(b, e.target.closest('.sel-prev') ? -1 : 1)
  })
}
for (const b of document.querySelectorAll('button.mm-sel')) _bindSelector(b)
// A clicked button keeps focus, and a focused button turns Space — the brake — into another click.
// None of the menu buttons may take it (the #job-cancel trick).
for (const b of document.querySelectorAll('#main-menu button, #pause-menu button')) {
  b.addEventListener('mousedown', (e) => e.preventDefault())
}
/** FEAT-156: switch the new-game page's mode — index.html's CSS swaps the rows on data-mode. */
function _setSetupMode (mode) {
  _setupMode = mode
  _setupTruck = 'stock'
  const panel = document.getElementById('mm-setup-panel')
  delete panel?.dataset.opt
  if (panel) panel.dataset.mode = mode
  if (mode === 'scenarios') _renderScenarioList()
}
/** The new-game page, opened on story — the mode is never remembered (owner, 2026-10-31). */
function _openSetup () {
  _setSetupMode('story')
  // Blank (owner, 2026-09-06): pre-filling the standing seed would quietly make "just press
  // start" mean "replay the same world forever". A link's ?seed= is the one exception (DEC-483):
  // whoever opened it asked for that world.
  const inp = document.getElementById('su-seed')
  if (inp) inp.value = _urlSeed ?? ''
  _renderSelectors()
  document.getElementById('main-menu')?.classList.add('setup')
}
/** Start: save, resolve the code (6/C, 6/T80P120R290 set the knobs), apply the world and the gearbox, go.
 *  The lab has no world of its own and just enters; scenarios have no start (each entry starts its run). */
async function _startFromSetup () {
  if (_setupMode === 'lab') { await _enterLabFromMenu(); return }
  if (_setupMode === 'scenarios') return
  const inp = document.getElementById('su-seed')
  inp?.blur()
  const { seed, world } = parseWorldCode(inp?.value ?? '')
  if (world) _setWorld(world)
  saveSettings(_settings)
  // FEAT-184 (DEC-149): a blank seed on the first playthrough ever is the tutorial seed, not a random one.
  if (_setupMode === 'story') { await _startStory(_resolveSeed(seed?.trim() || (_settings.playedBefore ? '' : TUTORIAL.seed))); return }
  _enterStageLoad('building the world\u2026')
  await _worldReady
  applyWorld(_world())
  // FEAT-205: stock parts, or the winning truck (parts + its gearbox); the seat's damage wipe makes either new.
  const winner = _setupTruck === 'stock' ? null : loadTruck(_setupTruck)
  partsSystem.start()
  if (winner) partsSystem.restore(winner.parts)
  _fitGearbox(winner?.gearbox)
  await _startFreeRoam(_resolveSeed(seed))
}
// A saved run is resumed from its own button (#mm-continue, FEAT-42); starting a new story over it
// discards it, and the warning beside story's start button says so.
document.getElementById('mm-new')?.addEventListener('click', () => _openSetup())
/** The main menu's continue button stands only while a run is saved, and so does the warning beside the
 *  new-game page's start (story mode only). Wired here, ahead of the boot awaits (the free-roam seat is ~2.5 s of cold routing), like the
 *  buttons above: it shows with the menu, and an early click waits in _startStory's `await _worldReady`. */
function _syncContinue () {
  const cont = document.getElementById('mm-continue')
  if (cont) cont.style.display = hasRun() ? '' : 'none'
  const note = document.getElementById('mm-save-note')   // BUG-296: hidden, not removed — its line stays so the mode row never moves
  if (note) note.style.visibility = hasRun() ? '' : 'hidden'
}
_syncContinue()
document.getElementById('mm-continue')?.addEventListener('click', (e) => {
  e.currentTarget.textContent = 'continue'   // over the last failed load's line (onRegionLive)
  const s = loadRun()
  _syncContinue()
  if (s) { claimRun(); void _startStory(s.seed, s.world, s.gearbox, s) }   // null: corrupt or another version — the run is gone
})
document.getElementById('su-start')?.addEventListener('click', () => { void _startFromSetup() })
document.getElementById('su-back')?.addEventListener('click', () => document.getElementById('main-menu')?.classList.remove('setup'))
document.getElementById('su-seed')?.addEventListener('input', (e) => {
  const { world } = parseWorldCode(e.target.value)
  if (world) _setWorld(world)   // typing a world code sets the knobs
  _renderSelectors()
})
document.getElementById('su-seed')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); void _startFromSetup() }
  else if (e.key === 'Escape') { e.preventDefault(); e.target.blur(); document.getElementById('main-menu')?.classList.remove('setup') }
  e.stopPropagation()   // keep WASD/M/Esc out of the world while typing a seed (menu-nav.js sees arrows first: it listens in capture)
})
/** DEC-431: what names the pad layout's buttons outside a keycap — the binding chart, generated from gamepad.js's own
 *  table, the side menu's "hold B" line (index.html #hud-b-hint) and the pedals prompt's handbrake. Run at boot and when the layout changes. */
function _syncPadLayout () {
  const t = document.getElementById('cs-bindings')
  const keyName = (k) => k === ' ' ? 'Space' : k === 'Escape' ? 'Esc' : k.length === 1 ? k.toUpperCase() : k
  if (t) t.innerHTML = `<tr><td></td><td>keyboard</td><td>pad (${PAD_PARAMS.padLayout})</td></tr>`
    + BINDINGS.map(b => `<tr><td>${b.action}</td><td>${keyName(b.key)}</td><td>${padOf(b)}</td></tr>`).join('')
  const m = padRoleName('menu'), hint = document.querySelector('#hud-b-hint .kc-pad')   // FEAT-342: the glyph sits inside the Close menu row's button
  if (hint) { hint.textContent = m; hint.className = m.length > 1 ? 'kc-pad keycap' : 'kc-pad kc-round' }   // a bumper is a keycap, A–Y round
  const hb = document.getElementById('dh-brake')   // the pedals prompt's handbrake (index.html #drive-hint)
  if (hb) hb.textContent = padRoleName('brake')
}
_syncPadLayout()
/** Settings, from the main menu (a page) or the pause menu (reparented into its box). */
function _openSettings (fromPause) {
  const panel = document.getElementById('mm-settings-panel')
  const host = document.getElementById(fromPause ? 'pause-menu' : 'main-menu')
  if (!panel || !host) return
  host.appendChild(panel)
  host.classList.add('settings')
  panel.classList.remove('bindings')
  _renderSelectors()
}
/** Back out of settings: the bindings sub-page first, then the page. */
/** Esc on the main menu: out of the bindings sub-page, else back to the root list. */
function _menuPageBack () {
  const mm = document.getElementById('main-menu')
  if (mm?.classList.contains('settings')) { _closeSettings(); return }
  mm?.classList.remove('setup')
}
function _closeSettings () {
  const panel = document.getElementById('mm-settings-panel')
  if (panel?.classList.contains('bindings')) {
    panel.classList.remove('bindings')
    if (!panel.dataset.howto) return
    delete panel.dataset.howto   // opened from the pause list's how to: back goes there, not to settings
  }
  document.getElementById('main-menu')?.classList.remove('settings')
  document.getElementById('pause-menu')?.classList.remove('settings')
}
document.getElementById('pm-settings')?.addEventListener('click', () => _openSettings(true))
// FEAT-395: the pause menu's how-to page is the bindings sub-page (the controls chart) with the hints seen above it.
document.getElementById('pm-howto')?.addEventListener('click', () => {
  _openSettings(true)
  const panel = document.getElementById('mm-settings-panel')
  panel.classList.add('bindings')
  panel.dataset.howto = '1'
  document.getElementById('cs-hints').innerHTML = hintsSeen().map(h => `<div>${h}</div>`).join('')
})
document.getElementById('mm-hints-reset')?.addEventListener('click', hintsReset)
initMenuNav()
// Esc / pad B steps back out of a menu page from the first frame. The main Esc handler further down
// does this too, but it only exists once the world is built — until then the pages were one-way.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !_worldInit) _menuPageBack()
})

// The lab is a debug rig with no world of its own, so it just enters.
async function _enterLabFromMenu () {
  _hideMainMenu()
  _enterStageLoad('building the world\u2026')   // the lab still needs the world's systems built
  await _worldReady
  _exitStageLoad()
  if (!_labActive) enterLab()
}
// FEAT-62: scenarios. The list is data (data/scenarios.js), so its buttons are built here rather
// than written into index.html. The leaderboard lives up here too — it is pure and has no world
// dependencies, and the list shows each scenario's best time, so it must exist before the module
// body below has finished building the world. Best times persist in localStorage, outside the run
// slot (src/leaderboard.js header).
const scenarioLeaderboard = new Leaderboard({ store: localStore(), gearbox: () => _runGearbox })
// The lab's barrel cube (see _buildBarrelCube) — up here because the scenario list names its size.
const BARREL_CUBE_RUNUP = 400 * 0.3048        // m — truck CG to the cube's near face
const BARREL_CUBE_X = -150, BARREL_CUBE_Z = 40
let _barrelCube = null                         // { bodies, side, count } while a cube stands
let _kick = null                               // the cube's kick ramp: { body, mesh, tris }
function _renderScenarioList () {
  const list = document.getElementById('mm-scenario-list')
  if (!list) return
  list.textContent = ''
  for (const def of SCENARIOS) {
    const b = document.createElement('button')
    const best = def.kind === 'paper'
      ? PAPER_PARAMS.tiers.map(n => [n, scenarioLeaderboard.best(`${def.id}:${n}`)]).filter(([, t]) => t != null)
          .map(([n, t]) => `${n}: ${formatTime(t)}`).join(', ') || null
      : def.kind === 'circuit'   // FEAT-363: one board per (laps, layout)
        ? CIRCUIT_LAPS.flatMap(n => [false, true].map(rev => [`${n}${rev ? ' reverse' : ''}`, scenarioLeaderboard.best(boardKey(def, n, rev))]))
            .filter(([, t]) => t != null).map(([k, t]) => `${k}: ${formatTime(t)}`).join(', ') || null
      : (t => t != null ? formatTime(t) : null)(scenarioLeaderboard.best(def.id))
    b.innerHTML = `${def.name}<span class="mm-sub">${def.blurb}`
      + `${best != null ? ` &middot; best ${best}` : ''}</span>`
    b.addEventListener('click', () => _openScenarioOptions(def))
    list.appendChild(b)
  }
  // Not a timed run, so not in SCENARIOS (no seed, no gates, no board): the lab's barrel cube.
  const cube = document.createElement('button')
  cube.innerHTML = `barrel cube<span class="mm-sub">${BARREL_CUBE_SIDE}\u00d7${BARREL_CUBE_SIDE}\u00d7${BARREL_CUBE_LAYERS} = ${BARREL_CUBE_SIDE ** 2 * BARREL_CUBE_LAYERS} drums, 400 ft run-up, testing lab</span>`
  cube.addEventListener('click', () => { void _startBarrelCube() })
  list.appendChild(cube)
}
/** FEAT-366: a scenario click opens its options page (a sub-state of scenarios mode: data-opt on the setup panel). */
function _scoDef () { return SCENARIOS.find(d => d.id === document.getElementById('mm-setup-panel')?.dataset.opt) }
/** The options page's board: the whole kept board, not one time (owner, 2026-12-06): top 5 with their gearbox; the paper
 *  round's best per tier; a circuit's board for the laps and layout chosen (FEAT-363 boardKey). */
function _renderScoBoard (def = _scoDef()) {
  if (!def) return
  const rows = (def.kind === 'paper'
    ? PAPER_PARAMS.tiers.map(n => [`${n} papers`, scenarioLeaderboard.entries(`${def.id}:${n}`)[0]])
    : scenarioLeaderboard.entries(boardKey(def, _circuitLaps, _circuitReverse)).slice(0, 5).map((e, i) => [i + 1, e])).filter(([, e]) => e)
  document.getElementById('so-board').innerHTML = rows.length
    ? rows.map(([k, e]) => `<tr><td>${k}</td><td>${formatTime(e.elapsed)}</td><td class="mp-dim">${e.gearbox ?? ''}</td><td class="mp-dim">${new Date(e.at).toLocaleDateString()}</td></tr>`).join('')
    : '<tr><td class="mp-dim">no times yet</td></tr>'
}
function _openScenarioOptions (def) {
  document.getElementById('so-name').textContent = def.name
  document.getElementById('so-blurb').textContent = def.blurb
  _scnSize = 0
  document.getElementById('mm-setup-panel').dataset.opt = def.id
  _renderScoBoard(def)
  _renderSelectors()
}
function _closeScenarioOptions () { delete document.getElementById('mm-setup-panel').dataset.opt }
document.getElementById('so-back')?.addEventListener('click', _closeScenarioOptions)
document.getElementById('so-start')?.addEventListener('click', () => {
  const def = SCENARIOS.find(d => d.id === document.getElementById('mm-setup-panel').dataset.opt)
  if (!def) return
  if (def.kind === 'paper') _startPaperScenario(def); else void _startScenario(def, { laps: _circuitLaps, reverse: _circuitReverse })   // a trial ignores both
})
document.getElementById('mm-settings')?.addEventListener('click', () => _openSettings(false))
document.getElementById('mm-settings-back')?.addEventListener('click', _closeSettings)
document.getElementById('mm-bindings')?.addEventListener('click', () => document.getElementById('mm-settings-panel')?.classList.add('bindings'))
document.getElementById('mm-bindings-back')?.addEventListener('click', _closeSettings)
// "start anyway": the region behind the disclaimer is already built and frozen, so honoring this
// costs nothing but a call. Story mode is a sandbox while it is being designed and going to LOOK at
// what broke is a legitimate thing to want — the warning has been read, so this is informed.
document.getElementById('ss-anyway')?.addEventListener('click', () => {
  _hideSeedModal()
  storySystem.acceptRejectedSeed()
})
// Cancel out of a REFUSED entry leaves story mode entirely — the region is built but the player has
// declined it, and leaving them standing in a world the check refused would be the silent failure
// this whole feature exists to avoid.
document.getElementById('ss-cancel')?.addEventListener('click', () => _cancelSeedModal())
document.getElementById('ss-seed')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); _startStory(_resolveSeed(e.target.value)) }
  // The input is focused whenever the prompt is up, so THIS is the Esc the player actually presses —
  // it must do what cancel does. It used to only hide the prompt, which on a refused seed left
  // story mode active in its 'rejected' phase: no POIs, no wallet, and the region wall still on.
  else if (e.key === 'Escape') { e.preventDefault(); _cancelSeedModal() }
  e.stopPropagation()   // keep WASD/M/Esc out of the world while typing a seed
})


// ── Camera ───────────────────────────────────────────────────────────────────
// Spring-follow camera managed by src/camera.js (Plan 04). updateCamera() called each frame.
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000)

// ── Scene ────────────────────────────────────────────────────────────────────
const scene = new THREE.Scene()
// PERF-56: the map window (index.html #map-window, inset 5vh 5vw, opaque) hides the middle 90 % × 90 % of the canvas.
// While it is open this depth-only quad sits on the near plane there, drawn first, so every world fragment under the
// window fails the depth test and is never shaded. The frame around the window still renders live at full rate
// (FEAT-211; PERF-54, owner 11-24: "Keep full rate"). 0.895, not 0.9: a pixel of slack under the window's border.
const _mapOccluder = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
  vertexShader: 'void main () { gl_Position = vec4(position.xy * 0.895, -1.0, 1.0); }',
  fragmentShader: 'void main () { gl_FragColor = vec4(0.0); }',
  colorWrite: false, depthFunc: THREE.AlwaysDepth, toneMapped: false, fog: false,
}))
_mapOccluder.frustumCulled = false; _mapOccluder.renderOrder = -1e9; _mapOccluder.visible = false
scene.add(_mapOccluder)
// The background is SkySystem's sky box (constructed after the lights, below). Fog stays here: its DENSITY
// — the exp² haze, aerial perspective only — is owned by the quality presets (PERF-03/06); sky.js shades
// it as the sky itself (a fogged fragment fades to the sky in its own direction) and adds the world-edge
// term (_syncFogEdge). The color is only the fallback for materials without the sky uniforms.
scene.fog = new THREE.FogExp2(0x9bb8d4, 0.004)
// Fog kill-switch (owner request, 2026-08-18 — FEAT-68 checkpoint screenshots): `?nofog=1` boots
// with fog off, and the debug-panel checkbox flips it live. Quality presets write density THROUGH
// this state (applyQuality), so a preset change can never silently re-enable fog. FogExp2 with
// density 0 is a no-op, so toggling needs no scene surgery. Sky looks only recolor fog — unaffected.
const _fogState = {
  disabled: _urlParams.has('nofog'),
  presetDensity: 0.004,   // last preset's fogDensity: sets the haze reach (the far ring's, _syncFogEdge)
  nearDensity: 0.002,     // the density the scene's fog draws with (fogDensity × fogNear); restored when the toggle re-enables fog
}
if (_fogState.disabled) scene.fog.density = 0

// HemisphereLight (cool alpine sky above, warm granite-ground bounce below) reads far more alpine
// than a flat white ambient for almost no cost (FEAT-05).
const ambient = new THREE.HemisphereLight(0xaccadc, 0x5b5048, 0.65)
scene.add(ambient)

const sun = new THREE.DirectionalLight(0xfff2e0, 2.2)  // slightly warm alpine sun (FEAT-05)
sun.position.set(80, 45, 60)
sun.castShadow = true
sun.shadow.mapSize.width  = 2048
sun.shadow.mapSize.height = 2048
sun.shadow.camera.near = 0.5
sun.shadow.camera.far  = 500
// The frustum follows the TRUCK each frame (see the follow in loop()) and is sized to it, not to the
// world — the truck is very nearly the only caster in this map. Rationale + the caster audit are in
// the QUALITY_PRESETS comment. applyQuality() overwrites these at boot; they only set the pre-boot
// state, so keep them at the preset scale or the first frame renders a world-sized blur.
sun.shadow.camera.left = sun.shadow.camera.bottom = -40
sun.shadow.camera.right = sun.shadow.camera.top   =  40
scene.add(sun)
scene.add(sun.target)   // FEAT-06: target must be in-scene for the per-frame shadow-follow to apply

// ── Terrain shadow cascade (`sunFar`) ────────────────────────────────────────────────────────────
// A SECOND directional light sharing `sun`'s direction and color, differing only in shadow framing:
// `sun` keeps QUAL-18's tight ±40 m box (what makes the truck's shadow crisp), `sunFar` renders a
// ±SHADOW_FAR_EXTENT box so TERRAIN casts at mountain scale — hills shading valleys at low sun,
// which the truck-framed frustum structurally could not do.
//
// WHY TWO LIGHTS AND NOT ONE WIDE ONE: in three a shadow darkens by removing THAT light's
// contribution, so the only way to get shadows at two very different scales is two lights. The key
// intensity is SPLIT between them (SHADOW_FAR_SPLIT) rather than duplicated — together they sum to
// the look's authored sunIntensity, so adding the cascade does not change overall scene brightness.
//
// WHAT THIS COSTS, HONESTLY:
//  · One extra directional light in EVERY lit material's shader (NUM_DIR_LIGHTS 1→2). Both lights
//    exist from construction so the cost is paid once at boot, not as a mid-session recompile.
//  · One extra shadow pass. This is the part that had to be bought down: at 0.25 m/texel a
//    per-frame re-render of ~25 terrain chunks (8 k tris each) while driving would be real money.
//    So `sunFar` opts OUT of the global on-demand trigger via its own `shadow.autoUpdate = false`
//    (per-light gate, three r184 WebGLShadowMap:170) and is re-armed only when its COARSE-snapped
//    center moves, the sun direction changes, or geometry streams — see the follow in loop().
//    Driving in a straight line re-renders it roughly once per SHADOW_FAR_SNAP meters, not per frame.
//
// BUG-78 — THE TRUCK IS NOT IN THIS MAP. three has no per-light caster set (WebGLShadowMap tests
// object.layers against the VIEW camera, not the light), so at first the truck cast into both maps.
// With this one re-rendered only every SHADOW_FAR_SNAP meters, its copy of the truck's shadow stayed
// pinned where the last pass drew it while the truck drove on — a stale blob left on the road at
// speed (or displaced down a slope) until the next far pass wiped it. So the far pass is now run
// with the vehicle hidden (the wrapped shadow pass just below the light's setup), and the
// shader couples the two lights (installNearShadowCoupling) so the near map alone throws the
// truck's shadow at full strength. Anything else that MOVES and casts belongs in that hide list.
const SHADOW_FAR_EXTENT = 256   // half-width in m (the box is 512 m across)
const SHADOW_FAR_MAP    = 2048  // 512 m / 2048 = EXACTLY 0.25 m per texel — the round number matters,
                                // because SHADOW_FAR_SNAP below has to be an integer multiple of it
const SHADOW_FAR_SNAP   = 64    // follow-center quantization (m). MUST be an exact multiple of the
                                // far texel size (64 / 0.25 = 256 texels) or the snap stops being
                                // texel-aligned and the shadow shimmers — the BUG-29 failure mode.
                                // Coverage is still ≥ 224 m with the center a half-cell off.
const SHADOW_FAR_SPLIT  = 0.6   // fraction of the look's key intensity carried by the FAR light
const sunFar = new THREE.DirectionalLight(0xfff2e0, 0)   // color + intensity driven by SkySystem
sunFar.castShadow = true
sunFar.shadow.mapSize.set(SHADOW_FAR_MAP, SHADOW_FAR_MAP)
sunFar.shadow.camera.left = sunFar.shadow.camera.bottom = -SHADOW_FAR_EXTENT
sunFar.shadow.camera.right = sunFar.shadow.camera.top   =  SHADOW_FAR_EXTENT
sunFar.shadow.camera.near = 1
sunFar.shadow.camera.far  = 2600            // spans the standoff + the world's height range
// Terrain is a huge, gently-sloped, low-poly heightfield lit at grazing angles at exactly the hours
// this feature is for — the classic shadow-acne case. The depth bias handles it: −0.0005 of the
// 2600 m depth range is 1.3 m along the sun ray, so a surface never shadows itself, and at a crest
// the ray's depth below the hill grows by meters within centimeters of the true edge, so the edge
// does not move.
// BUG-229: NO normal bias. It used to be 0.5 m, which lifts every lookup 0.5 m off the ground; just past
// a crest the sun ray grazes the slope (~15°), so the lifted point stays above the hill's shadow for
// ~0.5 / tan 15° ≈ 1.9 m. Measured against analytic sun rays at the owner's crest (capture 2, hour 8):
// the coarse shadow's half-dark line sat 1.75 m inside the true shadow, while the near map's grass
// shadows sit at true geometry: the crest seam. At 0 it sits at 0.25 m (one far texel); no acne at
// 6.2 / 6.9 / 8 / 12.5 / 17.8 h. Map size does not move it (4096 and 8192 measured 1.5 m).
sunFar.shadow.normalBias = 0
sunFar.shadow.bias = -0.0005
// PERF: opt out of the global on-demand shadow trigger. Its needsUpdate is never armed directly —
// the far-follow in loop() raises _farShadowPending and the wrapped shadow pass below draws it.
sunFar.shadow.autoUpdate = false
let _farShadowPending = true   // first frame needs one render
scene.add(sunFar)
scene.add(sunFar.target)
// BUG-78: the far cascade is drawn with the VEHICLE HIDDEN, so nothing that moves is baked into a
// map that is only refreshed every SHADOW_FAR_SNAP meters. three's shadow pass is one call over
// every shadow-casting light, made from inside render() (it must be — per-draw setup reads the
// render state that only exists there, so it cannot be run from the frame loop). Wrap that call:
// the near light(s) go through untouched, honoring the global on-demand gate as before; then, if
// the far-follow asked for it, the far light is drawn on its own with carGroup hidden and shown
// again before the world pass. Geometry matrices are fresh here (render() walks the graph first),
// and the far map still lands in the same frame as the streaming step that requested it.
// `this` must be the WebGLShadowMap: the original reads its own `type` through it.
// FAR_SHADOW_HIDE is the list of moving casters; the vehicle root joins it once it exists (the
// sky's cube-map prewarm renders — and so runs this pass — before the vehicle is built).
const FAR_SHADOW_HIDE = []
{
  const shadowPass = renderer.shadowMap.render
  renderer.shadowMap.render = function (lights, sceneArg, camera) {
    // BUG-217: TERRAIN casts into the far map only. The near map's camera sits 200 m up-sun of the truck
    // and frames ±40 m, so it sees a hill only partly, and which part moves with the truck; its crisp,
    // truck-dependent copy of a hill's shadow showed as a second edge sliding along the far map's soft one.
    // Hill shadow now comes from the far map alone; the near map keeps the truck, props, POIs and grass.
    const chunks = this.needsUpdate && terrainSystem ? terrainSystem._chunkMap : null
    if (chunks) for (const c of chunks.values()) c.mesh.castShadow = false
    shadowPass.call(this, lights.filter(l => l !== sunFar), sceneArg, camera)
    if (chunks) for (const c of chunks.values()) c.mesh.castShadow = true
    // LOAD-BEARING: only the WORLD scene feeds the far map. The prop-impostor re-bake (several
    // small renders of its own scene, on every sky look change) runs BEFORE the world render in the
    // same frame; without this guard a far pass due on such a frame drew the cascade from the bake
    // scene AND consumed the global gate, so the world render then skipped the near map — the
    // truck's whole shadow sat still for a frame and caught up on the next (owner saw it, 2026-09-29).
    if (!_farShadowPending || !sunFar.castShadow || sceneArg !== scene) return
    _farShadowPending = false
    // Near grass/brush casts into the near map only: at 0.25 m/texel a clump's shadow is mush, and
    // its wind sway would freeze into a map refreshed every SHADOW_FAR_SNAP meters.
    const hide = propSystem ? FAR_SHADOW_HIDE.concat(propSystem.coverCasters) : FAR_SHADOW_HIDE
    const wasVisible = hide.map(o => o.visible)
    for (const o of hide) o.visible = false
    this.needsUpdate = true          // global gate (already consumed by the near pass above)
    sunFar.shadow.needsUpdate = true // per-light gate
    shadowPass.call(this, [sunFar], sceneArg, camera)
    hide.forEach((o, i) => { o.visible = wasVisible[i] })
  }
}
// Far-cascade follow state (mirrors the near light's, at the coarse snap).
let _lastFarSnapR = NaN, _lastFarSnapU = NaN, _lastFarGeomSig = NaN
const _lastFarSunDir = new THREE.Vector3(NaN, NaN, NaN)

// BUG-29: world-size of one shadow-map texel + scratch vectors for texel-snapping the shadow frustum
// center each frame (see the follow in loop()). frustumWidth / mapSize = 80 / 2048 ≈ 0.039 m/texel
// pre-boot; applyQuality sets the tier's.
// This snap is THE anti-shimmer mechanism: it must stay in step with the live extent/mapSize, which
// is why every writer goes through applyShadowResolution(). A stale SHADOW_TEXEL is what makes a
// texel-snapped shadow shimmer anyway — the symptom reads like "snapping doesn't work", but the
// snap grid is simply quantizing to the wrong pitch.
// PERF-12: `let` + recomputed by applyShadowQuality — presets now scale map size and extent.
let SHADOW_TEXEL  = (sun.shadow.camera.right - sun.shadow.camera.left) / sun.shadow.mapSize.width
const _shadowFwd    = new THREE.Vector3()
const _shadowRight  = new THREE.Vector3()
const _shadowUp     = new THREE.Vector3()
const _shadowCenter = new THREE.Vector3()
// PERF-16: last-applied shadow-render triggers, compared each frame to decide whether to re-arm the
// on-demand shadow pass (renderer.shadowMap.autoUpdate is false). NaN forces the first render.
let _lastShadowSnapR   = NaN            // texel-snapped frustum centre (light right axis)
let _lastShadowSnapU   = NaN            // texel-snapped frustum centre (light up axis)
const _lastSunDir      = new THREE.Vector3(NaN, NaN, NaN)   // key-light direction (day/night future-proof)
let _lastShadowGeomSig = NaN            // cheap poll-and-compare of streamed-geometry counts

/**
 * Set the sun shadow map's resolution and its world extent TOGETHER, because only their ratio is
 * visible: extent/mapSize is the world size of one shadow texel, and that alone governs how crisp
 * the truck's shadow edge is. (At the old 220 m / 2048 the texel was 0.215 m, so the truck's 1.8 m
 * width spanned ~8 texels — no amount of filtering makes that read as sharp.)
 *
 * One function for all three callers — quality tier, A/B lever, any future slider — because each
 * MUST do the same three things or it breaks something subtle: dispose the render target on a size
 * change (Three only reallocates when it is gone), recompute SHADOW_TEXEL (the per-frame texel-snap
 * follow shimmers if it goes stale — BUG-29), and re-arm the on-demand shadow pass (PERF-16).
 */
function applyShadowResolution (mapSize, extent) {
  if (mapSize && sun.shadow.mapSize.width !== mapSize) {
    sun.shadow.mapSize.set(mapSize, mapSize)
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null }
  }
  if (extent && sun.shadow.camera.right !== extent) {
    sun.shadow.camera.left = sun.shadow.camera.bottom = -extent
    sun.shadow.camera.right = sun.shadow.camera.top   =  extent
    sun.shadow.camera.updateProjectionMatrix()
  }
  SHADOW_TEXEL = (sun.shadow.camera.right - sun.shadow.camera.left) / sun.shadow.mapSize.width
  renderer.shadowMap.needsUpdate = true
}

// The sky, the sun and moon on their real paths, and every natural light (key, hemisphere fill, the sky fog's
// color) from one simulated atmosphere — see sky.js. It owns the moon disc and the background mesh.
const skySystem = new SkySystem({ scene, renderer, sun, sunFar, farSplit: SHADOW_FAR_SPLIT, ambient })
// FEAT-221 (DEC-262): live exposure, the camera metering its own frame (src/exposure.js). `?ae=0` = off (A/B).
const cloudSystem = new CloudSystem(scene, worldSeed)   // FEAT-335: lit by the sky's lights, faded to its fog cube
const liveExposure = _urlParams.get('ae') === '0' ? null : new LiveExposure(renderer, skySystem)
window.sky = skySystem   // debug handle (mirrors window.terrain) — drive presets/time-of-day from console
// NB `window.terrain` is the ground-height FUNCTION (returns meters), not the streaming system. This is the system
// itself — needed to reach _terrainUniforms (e.g. A/B-ing uShadowStrength from a CDP probe, or zeroing
// the FEAT-84 surface-texture uniforms to price them). A getter: a reseed swaps the instance.
window.__terrain = () => terrainSystem

// Scratch for the per-frame unlit-particle irradiance push (dust / smoke / dirt spray).
const _particleLight = new THREE.Color(1, 1, 1)

// Wheel dust trails (src/dust.js). Self-contained sprite-pool puffs tinted to the dirt
// we're driving on; driven each render frame from vehicleState (see loop). Construct here
// since it only needs the scene + params — no dependency on terrain/road systems.
const dustSystem = new DustSystem(scene, RANGER_PARAMS)

// Tire smoke (src/smoke.js) — same construction convention as dust: scene + params only.
const smokeSystem = new TireSmokeSystem(scene, RANGER_PARAMS)

// Dirt spray (src/dirt-spray.js) — slip-driven clod stream + shed floaters, loose surfaces only.
const dirtSpraySystem = new DirtSpraySystem(scene, RANGER_PARAMS)

// Vehicle visual model (body, wheels, lights) + per-frame mesh sync now live in
// src/vehicle-model.js. syncMeshesToState(state) is called once per render frame below.
const { carGroup, syncMeshesToState, syncDashCluster, setBodyColor, addLightGui, setNightFactor, setHeadlightMode, getHeadlightMode,
  setBoreShade, setBakedShade, headlightSpots, lamps, setMods, setBedLook, setBedParcels, parcelMat } = createVehicleModel(scene, RANGER_PARAMS)
FAR_SHADOW_HIDE.push(carGroup)   // BUG-78: the truck never casts into the far shadow cascade

// ── FEAT-16: 2D top-down map (dev/validation overlay, toggle M) ──────────────────
// Owns a SEPARATE read-only RoadSystem instance streamed around its own pan cursor — it never
// touches the live roadSystem/play network (see src/map2d.js). Accessors are injected so map2d
// stays decoupled from main's module state. Body forward is the -Z axis (vehicle.js); we pass
// the world-forward XZ so the marker's heading is convention-agnostic.
const _mapFwd = new THREE.Vector3()
// Story mode (beta) — constructed below, after roadSystem exists. Declared here so map2d can
// read its markers without the two modules knowing about each other.
let missionSystem = null
// FEAT-67: the mission board (src/offer-board.js) — every source POI's live offers, their timers and
// the completion/cancel log. Built when a story region goes live (onRegionLive), dropped on region
// exit. Null outside story mode. Declared up here because the water/seed paths above clear its
// memoized routes.
let offerBoard = null
// DEC-289: offer id → parked hours of deadline the board has not been told yet. The job and the round move their own
// deadlines every parked step; the board hears it once per stop (a logged mutator: per step would bloat the save).
const _parkSpend = new Map()
function _spendParked (dH) {
  if (missionSystem?.spendParked(dH) && missionSystem.mission.offerId) _addParkSpend(missionSystem.mission.offerId, dH)
  if (paperRouteSystem.spendParked(dH) && paperRouteSystem.offer?.id) _addParkSpend(paperRouteSystem.offer.id, dH)
}
const _addParkSpend = (id, dH) => _parkSpend.set(id, (_parkSpend.get(id) ?? 0) + dH)
function _flushParkSpend () { for (const [id, dH] of _parkSpend) offerBoard?.spend(id, dH); _parkSpend.clear() }

// FEAT-67: Larry's hover card needs his tour, which is the paper route's planner — Held-Karp, up to
// ~14 ms at fifteen stops. It runs as a RESUMABLE job pumped a couple of ms per frame while the map
// is open (planRoundJob, the same generator the route itself uses), never blocking a hover.
// { offerId, tier, it, done, route }. See _larryRoute / _pumpLarryTour.
let _larryTour = null
let _mapOpenClass = false   // mirrors body.map-open (see the frame loop)
// FEAT-31 testing lab — assigned below, after the scene exists. Declared here (not `const` at the
// construction site) because the contact queries above reference it: a const would sit in the
// temporal dead zone and throw if anything probed the ground during boot.
let labSystem = null
// FEAT-39 GPS assist — constructed with missionSystem below (it reads the mission's route).
let gpsSystem = null

/**
 * FEAT-61: the map's "set off THIS way" chevron — where it sits on a mission line, and which way it
 * points. Returns `{x, z, ang}` or null; map2d draws it (see _drawStartArrow).
 *
 * NOT AT THE HEAD: a route normally starts where the car is parked, and the two marks fought for
 * the same pixels (owner, 2026-08-15). It goes 50 m down the line instead — far enough to be its own
 * mark, near enough to still read as "this way from here".
 *
 * Takes anything carrying a map polyline (`{poly:[{x,z}…]}`) so the paper route and a POI mission
 * can share one definition; arc length is walked here rather than read off `polyCum`, since only one
 * of the two callers has that array and the walk is a few dozen hypots on a click.
 */
function _startArrow (line) {
  const poly = line?.poly
  if (!poly || poly.length < 2) return null
  const AT = 50, SPAN = 30      // m: anchor distance down the line, and the span the heading is read over
  let i = 0, s = 0
  while (i < poly.length - 2 && s < AT) {
    s += Math.hypot(poly[i + 1].x - poly[i].x, poly[i + 1].z - poly[i].z); i++
  }
  // Heading from a span, not from the neighboring vertex: at 25 m sampling one step is noisy on a
  // bend, and a start marker that points into the ditch is worse than none.
  let j = i, t = 0
  while (j < poly.length - 1 && t < SPAN) {
    t += Math.hypot(poly[j + 1].x - poly[j].x, poly[j + 1].z - poly[j].z); j++
  }
  if (j === i) return null
  return { x: poly[i].x, z: poly[i].z,
           ang: Math.atan2(poly[j].z - poly[i].z, poly[j].x - poly[i].x) }
}

const map2d = new Map2D({
  canvas:    document.getElementById('map2d'),
  getSeed:   () => worldSeed,
  getParams: () => RANGER_PARAMS,
  // The play WaterSystem, read-only: the sheet prints the rivers and ponds the truck actually
  // fords, and the tree-cover raster needs the same water rejects the scatter applies. Reads the
  // module-scope binding at CALL time so it survives rebuildWaterSystem without re-injection —
  // the same convention makePropSamplers uses.
  getWater:  () => waterSystem,
  getCar:    () => {
    _mapFwd.set(0, 0, -1).applyQuaternion(vehicleState.quaternion)
    return { x: vehicleState.position.x, z: vehicleState.position.z, fx: _mapFwd.x, fz: _mapFwd.z }
  },
  // Double-click teleport (free roam only — isTeleportEnabled). The map snaps to the nearest road and hands us the
  // road-top Y; we drop the truck 0.5 m above it (or on terrain when off-road) and set the spawn.
  canTeleport: isTeleportEnabled,
  // FEAT-61: the paper route draws as a mission route, because that is what it is — one line, in
  // the order it will be driven. It wins over the mission's when a route is out; the two can never
  // both be live.
  // BUG-212: a demolition job's map line is the GPS's tour from the truck (the paper round's rule, DEC-399), not the job's
  // planned route: after a missed cluster or a U-turn the two disagreed on the order.
  getMission: () => paperRouteSystem?.markers() ?? _siteLine() ?? missionSystem?.markers() ?? null,
  // FEAT-43: the story-mode region boundary, so the player can see where the wall is rather than
  // finding it by driving into it. Null outside story mode (and until the region center is captured).
  getRegion: () => storySystem?.region() ?? null,
  getBarriers: () => _barricadeRows,   // FEAT-326 (DEC-509): each closed road's bar where it meets the map's fog
  // FEAT-46: POI icons — how the player finds one to drive to. Empty outside story mode.
  getPois: () => poiSystem.list(),
  // FEAT-61: you cannot drive a route you cannot see. DEC-398: only the round's planned houses still owed — never the rest.
  getCustomers: () => paperRouteSystem.routeCustomers().filter(c => !paperRouteSystem.isDelivered(c.id)),
  // FEAT-61: what the customers MEAN right now, and which way to set off.
  //
  // `onRoute` is the PAPER ROUTE only — it decides whether the customer dots are jobs or scenery, and
  // a POI mission says nothing about newspapers. `arrow` is for EVERY drawn mission line (owner,
  // 2026-08-15): it was gated to the paper offer on the theory that only a self-crossing round is
  // ambiguous about which end to start from, but a line on a sheet has two ends whatever drew it,
  // and "which way" is a question the player asks of a POI job too. So it now follows the line the
  // map is actually drawing, whichever system owns it and whatever state that system is in.
  getRouteState: () => {
    const p = paperRouteSystem
    const paperOn = !!p?.isActive()
    // The same precedence _drawMission's source (`getMission`) uses, so the arrow can never end up
    // describing a different polyline from the one under it.
    const line = paperOn ? p.line() : missionSystem?.markers()
    return { onRoute: paperOn, arrow: _startArrow(line) }
  },
  // FEAT-45: dispersed-camping zones, drawn as a yellow casing on the roads inside them. Empty
  // outside story mode (build() only ever runs from the story deps).
  getCampZones: () => campSystem.zones(),
  // FEAT-67: the mission board as a view — hover cards, the drawn offer route, turnover timers,
  // diamond colors. map2d stays economy-free: the card is offer-board's view-model, and every
  // number on it is computed here from the live board, clock and terms.
  getBoard: () => (offerBoard && storySystem?.isActive() ? _boardView : null),
  // FEAT-211: the player's waypoint — { x, z, poly } with poly the line the GPS guides along (null while a job has the
  // guide: the waypoint is then only a pin), or null; and the drop / clear (null) from the map's input, true if it acted.
  getWaypoint: () => _waypoint ? { x: _waypoint.x, z: _waypoint.z, poly: _waypointOn() ? _tutLine(_waypoint.route)?.poly ?? null : null }
    : scenarioSystem.isActive() ? _scnMapLeg() : _tutMapLeg(),   // FEAT-363: a scenario's next gate; DEC-346 / FEAT-288 P4: the tutorial leg's own pin and line
  onWaypoint: (p) => !dialogueSystem.holding && allows('map: drop / clear the waypoint') && _setWaypoint(p),   // a dialogue over the map keeps its Enter
  // FEAT-400: Larry's lesson drops its waypoint on the place the day goes next, not on any shop: a place of its own on the map until she is there
  getNextStop: () => { const d = _tutRanchPin(); return d && { x: d.x, z: d.z, name: 'The old McGill ranch' } },
  // Q / E with no source under the cursor: step the parked offer panel the map is open behind.
  onCycle: (d) => { if (missionSystem?.state === 'offer') missionSystem.cycle(d) },
  // Parked at a giver = "I want one of the jobs HERE": the map shows no other POI's card meanwhile.
  hoverLocked: () => missionSystem?.state === 'offer' ? missionSystem.offers.length || 1 : +(paperRouteSystem?.state === 'offer'),
  // (FEAT-60 dropped getMomsHouse: mom's house is a POI now, so it arrives through getPois with
  // its own glyph — the map no longer needs a second, separate channel for the same place.)
  onTeleport: ({ x, z, heading }) => {
    // Snap to the road orientation, but a road tangent has TWO directions — pick the one closest
    // to the truck's current heading so the teleport doesn't spin it 180°. Off-road: keep heading.
    // teleportToGround fits the truck to the local ground plane (no clip) and drops it 0.5 m.
    const h = heading != null ? _pickRoadDir(heading, _currentHeading()) : _currentHeading()
    teleportToGround(x, z, h, 0.5)
    map2d.hide()   // close the map so the teleport is immediately visible
  }
})
_menu('map', () => map2d.isOpen(), () => map2d.hide())
// Dev handles for the FEAT-68 checkpoint tooling (CDP probes: map renders, drive-through tests).
// Same always-on precedent as window.__view.
window.__map2d = () => map2d
window.__mission = () => missionSystem   // CDP play-through: the live job (markers(), state) for drive scripts
window.__teleport = (x, z, heading, drop = 0.5) => teleportToGround(x, z, heading, drop)
window.__car = () => ({ x: vehicleState.position.x, y: vehicleState.position.y, z: vehicleState.position.z,
                        v: Math.hypot(vehicleState.velocity.x, vehicleState.velocity.z) })
window.__simT = () => simTime   // INFRA-08 test hook (a read-only getter — nothing per step): test/cdp-smoke.mjs times its holds in SIM seconds, since under load the sim runs slow

// FEAT-49: gauge cluster (bottom-right canvas overlay). The odometer seeds to a random jalopy
// mileage at boot and RE-seeds on every story-mode entry — "the next run's jalopy". The temp needle
// reads damageModel's engine temperature (FEAT-51); fuel is a placeholder until FEAT-50.
const _clusterCanvas = document.getElementById('cluster')
const gaugeCluster = new GaugeCluster(_clusterCanvas)
let _dashWas = false   // the cockpit's dash cluster was shown last frame (the 2D overlay hidden)
gaugeCluster.seedOdometer()

// ── Lab ramp ──────────────────────────────────────────────────────────────────
// Freestanding ramp: 10°, 5m rise + 5m underrun, 6m wide, no plateau.
// RAMP_UNDERRUN extends the slope downhill (toward spawn) so the toe is buried underground
// along the ramp direction — not straight down. Toe sits at y ≈ −0.88 m.
const RAMP_ANGLE    = Math.PI / 18   // 10 degrees
const RAMP_LENGTH   = 5              // m — rise section (from ground level to crest)
const RAMP_UNDERRUN = 5              // m — extra slope buried below terrain at the toe end
const RAMP_WIDTH    = 6              // m — collision bounds match mesh width
const RAMP_DEPTH    = 5              // m below toe the collision solid extends (sides + back)
const RAMP_MAX_H    = RAMP_LENGTH * Math.tan(RAMP_ANGLE)  // ≈ 0.88 m — crest height
const RAMP_END_Z    = -20            // m — crest z (top of ramp)
const RAMP_TOE_Z    = RAMP_END_Z + RAMP_LENGTH + RAMP_UNDERRUN  // -10 — toe z (near spawn)
const RAMP_TOE_Y    = -RAMP_UNDERRUN * Math.tan(RAMP_ANGLE)     // ≈ −0.88 m — toe depth

// ── Ramp triangle mesh ────────────────────────────────────────────────────────
// Eight triangles: top incline (2), back wall (2), left side (2), right side (2).
// Toe vertices sit at RAMP_TOE_Y (below terrain); deep vertices extend RAMP_DEPTH further.
const _hw  = RAMP_WIDTH / 2
const _TL  = [-_hw,  RAMP_TOE_Y,           RAMP_TOE_Z]  // toe left
const _TR  = [ _hw,  RAMP_TOE_Y,           RAMP_TOE_Z]  // toe right
const _CL  = [-_hw,  RAMP_MAX_H,           RAMP_END_Z ]  // crest left
const _CR  = [ _hw,  RAMP_MAX_H,           RAMP_END_Z ]  // crest right
const _DTL = [-_hw,  RAMP_TOE_Y - RAMP_DEPTH, RAMP_TOE_Z]  // deep toe left
const _DTR = [ _hw,  RAMP_TOE_Y - RAMP_DEPTH, RAMP_TOE_Z]  // deep toe right
const _DBL = [-_hw, -RAMP_DEPTH,           RAMP_END_Z ]  // deep back left
const _DBR = [ _hw, -RAMP_DEPTH,           RAMP_END_Z ]  // deep back right
const RAMP_TRIS = [
  [_TL,  _TR,  _CR ],  // top incline tri 1
  [_TL,  _CR,  _CL ],  // top incline tri 2
  [_CL,  _CR,  _DBR],  // back wall tri 1
  [_CL,  _DBR, _DBL],  // back wall tri 2
  [_DTL, _TL,  _CL ],  // left side tri 1
  [_DTL, _CL,  _DBL],  // left side tri 2
  [_TR,  _DTR, _DBR],  // right side tri 1
  [_TR,  _DBR, _CR ],  // right side tri 2
]

// Dev handle: ground height (m) at world (x, z). The harness tools float the freecam on it
// (`window.terrain(x, z) + 45`), so it MUST return a number. It used to be the Phase-1 ramp stub,
// which returned `{ height, normal }` — every freecam sweep in test/profile.mjs, hitch-report.mjs and
// teleport-fill.mjs was therefore placed at a non-numeric height (BUG-34's lesson, un-learned).
window.terrain = (x, z) => terrainSystem ? terrainSystem.analyticHeight(x, z) : 0

// (queryVertexContacts deleted 2026-08-15 — it fed the retired hand-rolled body-contact
// solver; the engine chassis collides via its own hull compound now. The lab ramp solid it
// described lives on as the engine ramp prism built in _buildLabColliders.)

/**
 * Collision query against all solid geometry: every surface the query at (cx,cy,cz), radius r,
 * overlaps. Each contact: normal points away from solid toward the wheel; depth is penetration depth.
 * Called by stepPhysics once per wheel each physics step (footprint = true, `axle` = that wheel's spin
 * axis), and by body probes as a plain sphere.
 */
// S-64: the per-sample road hint, at module scope so the 4-wheels-per-step physics path allocates no closure per call.
const _qcHintAt = (x, z) => (!_labActive && roadSystem) ? roadSystem.carveHint(x, z) : undefined
const _qcPatchAt = (x, z, y, out) => (!_labActive && roadSystem) ? roadSystem.surfacePatch(x, z, y, out) : undefined
const _QC_UP = { x: 0, y: 1, z: 0 }
// The contact query stepPhysics is handed (src/world-contacts.js — one definition, which the headless drive soak builds
// from the same systems): the lab's own surface in the testing lab, the analytic terrain otherwise, each sample's road
// run resolved at its own x, z and the query's own height (FEAT-40) choosing the level.
let _bossWheels = null   // FEAT-326 PROTOTYPE: the boss slide (built further down), whose static shoulder rocks the wheels hit
const queryContacts = makeQueryContacts({
  params: RANGER_PARAMS,
  groundH: (x, z, y, hint) => _labActive ? labSystem.groundHeight(x, z) : (terrainSystem ? terrainSystem.analyticHeight(x, z, hint !== undefined ? hint : _qcHintAt(x, z), y) : 0),
  groundN: (x, z, y, hint) => _labActive ? labSystem.groundNormal(x, z) : (terrainSystem ? terrainSystem.analyticNormal(x, z, hint !== undefined ? hint : _qcHintAt(x, z), y) : _QC_UP),
  patchAt: _qcPatchAt,
  props: () => _labActive ? null : propSystem,
  pois: () => _labActive ? null : poiSystem,
  tunnelWall: (cx, cy, cz, r) => (!_labActive && roadSystem) ? roadSystem.queryTunnelWallContact(cx, cy, cz, r, _qcHintAt(cx, cz)) : null,
  // Ramp triangles — lab only (_labActive is the gate; rampEnabled a debug toggle) — and the barrel cube's kick ramp.
  extra: (cx, cy, cz, r, hits) => {
    if (_labActive && RANGER_PARAMS.rampEnabled !== false) _triContacts(RAMP_TRIS, cx, cy, cz, r, hits)
    if (_kick) _triContacts(_kick.tris, cx, cy, cz, r, hits)
    _bossWheels?.wheelContacts(cx, cy, cz, r, hits)   // FEAT-326 PROTOTYPE (DEC-496): the static shoulder rocks
  },
})

// Ramp visual — inclined PlaneGeometry spanning the full slope (rise + underrun).
// Toe is buried underground (RAMP_TOE_Y < 0); terrain clips the lower section naturally.
const _rampTotalLen = RAMP_LENGTH + RAMP_UNDERRUN
const rampMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(RAMP_WIDTH, _rampTotalLen),
  new THREE.MeshPhongMaterial({ color: 0x8a5030, side: THREE.DoubleSide })
)
rampMesh.rotation.x = -Math.PI / 2 + RAMP_ANGLE
rampMesh.position.set(
  0,
  (RAMP_TOE_Y + RAMP_MAX_H) / 2,
  (RAMP_TOE_Z + RAMP_END_Z) / 2
)
rampMesh.receiveShadow = true
// D-19: the ramp is NOT part of the generated world — it exists only in the FEAT-31 testing lab.
// Authoritative gate is _labActive; debug toggle (RANGER_PARAMS.rampEnabled) is secondary.
rampMesh.visible = false
scene.add(rampMesh)

// FPS tracking — smoothed using an exponential moving average (alpha=0.1).
// Placed here (module scope) so it persists across frames without closure overhead.
let _fpsEma = 60       // initial estimate: 60 fps
let _fpsLastTime = 0   // will be set to currentTime on first frame
let _lastHudWrite = 0  // PERF-16: wall-clock (ms) of the last HUD DOM/canvas write — throttled to ~10 Hz
// S-64: the debug HUD's read-out spans, looked up once (WR-04: a missing id is skipped, never thrown
// on inside the frame loop), and written only when the string changes.
const _hudEl = Object.fromEntries(['hud', 'spinVal', 'flFzVal', 'frFzVal', 'rlFzVal', 'rrFzVal', 'slipVal', 'thrVal', 'brkVal', 'fpsVal', 'posVal']
  .map(id => [id, document.getElementById(id)]))
const _hudText = (el, s) => { if (el && el.textContent !== s) el.textContent = s }
// PERF-48: the same for markup, for the prompts the 10 Hz poll rewrites. An innerHTML write replaces the children even
// when the markup is the same, and the frame then pays a whole-document style recalculation for it (~0.8 ms). The
// element's serialization is kept beside the markup, so a write by anything else (a textContent) still counts as a change.
// FEAT-435: the menu cursor's own classes (menu-nav.js) are no reason to rewrite: they were, so the 10 Hz poll wiped the cursor off a
// job card's expandable fact a moment after it landed there, and its detail never opened on a controller.
const _hudHtml = (el, s) => { if (!el || (el._html === s && el.innerHTML.replace(/ nav-(focus|rest)/g, '') === el._htmlOut)) return; el.innerHTML = s; el._html = s; el._htmlOut = el.innerHTML }
/** A "park [Space] to …" line for a truck that IS parked: the first tap lets the brake go, the second parks afresh, which is what the place answers. */
const _brakeFirst = (s) => { const cap = keycap('Space'); return vehicleState.parked ? s.replace(`park ${cap}`, `tap ${cap} twice`) : s }
/** The POI prompt's text, plus the way off the pad while the truck sits parked there with no window up (park-badge.js
 *  leavePrompt): a lost player's brake only reopens the card. Driving, or under a card, the prompt is the place's alone.
 *  `done`: nothing is left to do here (the tutorial's shop after the fix): parked, only the way off. */
const _poiHtml = (el, s, done = false) => {
  if (!vehicleState.parked || _winOpen()) return _hudHtml(el, s)
  const leave = leavePrompt(vehicleState.ignition?.state === IGN_RUNNING)
  _hudHtml(el, done ? leave : `${_brakeFirst(s)}<span class="pp-leave">${leave}</span>`)
}

// ── Debug panel ──────────────────────────────────────────────────────────────
// D-10: passes mutable RANGER_PARAMS ref so sliders write directly to the object physics.js reads.
// Quality presets (PERF-06, supersedes the PERF-03 draw-distance dropdown): ONE master tier bundles the
// terrain ring + warm margin + fog density + detail-shader scale (the old draw-distance fields) PLUS
// dynamic shadows, prop render radius, an internal render-resolution cap, and (PERF-12) the shadow
// map size + ortho extent. Normal is the boot default (applied via applyQuality at bootstrap) and is
// the thermal-friendly laptop tier; LOW strips every non-gameplay GPU cost.
//   `warm` = rings GENERATED beyond the visible ring (pop-in lead). It grows with draw distance — a flat
//   1-ring margin left obvious pop-in at High/Ultra. The fog hides the build frontier by construction:
//   the sky fog's edge term is opaque at (ring + warm) chunks (_syncFogEdge).
// fogDensity: the exp² haze's REACH: the far ring runs to where it would be 98 % opaque (FAR_HAZE_K / fogDensity).
//   Lighter as the tier sees further.
// fogNear (PERF-59, DEC-759: thin near the player): the world fog is sky.js's CURVE (DEC-807, the Fog folder), scaled
//   on its optical depth by (fogNear / 0.5)² — the old exp² haze drew fogDensity × fogNear, so Normal's 0.5 is the
//   reference the curve is tuned at. Low keeps more (0.7 → ×1.96): its canopy shell starts at the far ring's first
//   metre, 120 m out. scene.fog.density = fogDensity × fogNear is the fallback flat fog and the on/off.
// detailScale (PERF-05 × FEAT-05): Low is the low-end / GPU-bound path (PERF-05 found the residual
//   stutter on weak iGPUs is render-bound), so it disables the per-pixel fbm shader entirely (0).
//   Normal+ keep FEAT-05's tuned look (1.0). The shader gates on uDetailScale > 0.0, so 0 is a kill-switch.
// shadows: drives sun.castShadow (toggled in applyQuality, NOT renderer.shadowMap.enabled — see there).
// propRing: chunk radius passed to propSystem.update() via _propRing.
// resHeight: internal render-resolution cap in px (see applyRenderResolution). null = device-native.
// roadRadius is NOT stored: it is DERIVED from the ring in applyQuality (see there).
// NB the "Normal == construction defaults" convention is GONE — applyQuality('Normal') runs once at
// boot (see the bootstrap, before the route-cache import), so the preset table is authoritative.
// PERF-11: resHeight caps Normal at 1200 lines (~1.5× ratio on the Air's Retina panel — native 2×
// shades ~4× the fragments of 1× for no perceptible gain at game viewing distance; user-approved
// thermal lever 2026-07-13). High caps at 1400 lines (DEC-485); Ultra stays native as the "I have GPU to burn" tier.
// PERF-12: shadowMap/shadowExtent scale with the tier. What matters is only their RATIO — the world
// size of one shadow texel (extent·2 / mapSize), which is what makes the truck's shadow crisp or
// mushy.
//
// THE EXTENT IS SIZED TO THE TRUCK, NOT TO THE WORLD, because the truck is very nearly the only
// thing that CASTS into this map. Terrain (terrain.js) and road (road-mesh.js) set receiveShadow and
// never castShadow; PERF-07 moved every prop to the baked shadow atlas (castShadow = false unless the
// propCastShadow lever flips it back). The whole realtime caster set is the truck, FEAT-46's POI
// cubes, and the near FEAT-85 grass/brush pools (too fine for the bake; see prop-system castsNearShadow). A world-sized frustum was therefore spending its entire texel budget framing geometry that
// contributes nothing to it — which is why the truck's shadow was blocky at any map size we could
// afford. Shrinking extent to ±20 m is what buys the sharpness; the map sizes below are LOWER than
// the world-framed ones they replace and still land 6-12× finer:
//   Normal 1536@±20 → 0.026 m/texel (was 0.156). Same map size as before ⇒ same fill, same VRAM,
//     same pass cost. 6× sharper for free — the truck's 1.8 m width spans ~69 texels, not ~11.
//   High 2048@±20 → 0.020 m/texel, Ultra 3072@±20 → 0.013 m/texel. Both are a map-size REDUCTION
//     (3072→2048, 4096→3072), so High/Ultra get sharper AND cheaper than the world-framed sizing.
//     The pass re-renders every frame the truck moves (PERF-16's `moving` trigger), so that fill is
//     paid continuously while driving — this hands a chunk of it back.
// ±20 → ±40 m (2026-10-19) once the near FEAT-85 grass started casting here: ±20 cut grass shadows
//   off at ~16 m. Normal/High doubled the map to HOLD their texel (2.6 / 1.95 cm); Ultra drops to
//   High's 1.95 cm (holding 1.3 cm needs 6144², ~300 MB). Paired A/B, near map forced every frame:
//   Normal +0.39 ms, High +0.49, Ultra +0.33. VRAM (color + depth, 8 B/texel): Normal 18 → 75 MB,
//   High 34 → 134, Ultra 75 → 134.
// What the tight extent costs: a caster further than ~33–40 m from the TRUCK gets no realtime shadow.
// Today that means only distant POI cubes (their shadow dissolves in via QUAL-18's fade as you drive
// up) and props in the non-default realtime-cast mode. The world at large is unaffected — its prop
// shadows come from the baked atlas in the terrain shader, which this frustum never fed.
// The frustum now follows the TRUCK (not the streaming/camera center) — see the shadow-follow block.
// Range cost is smaller than the extent numbers suggest: QUAL-18's edge fade already dissolved
// shadows over the outer band, so the old ±220 was only fully shadowed to ~158 m anyway.
// shadowTilePx: baked prop-shadow atlas resolution, texels per 64 m chunk (prop-shadow-bake.js).
// farTrees (PERF-59 F, DEC-732/733): m the far forest's billboards reach (capped at the far ring), the dive's table; past
//   it the far ring's canopy shell (_syncFogEdge). 0 = no far billboards: Low is shell-only (DEC-733). High's must hold
//   +5 % on the Air (DEC-733: shorten it until it does) — measured by test/perf59-view-cost.mjs's `High@<m>` configs.
//   Low = 0 → baked shadows OFF entirely (the tier already kills the realtime sun pass; the atlas is
//   freed, not just hidden). Normal 256 (0.25 m/texel, the shipped look); High 384 and Ultra 512 are
//   the 1.5×/2× density steps the GPU-to-burn tiers can afford (atlas VRAM 85 / 151 MB vs 37 MB —
//   it grows with the SQUARE of this). Applied like detailScale: the tier writes the param, then the
//   sync hook pushes it into the bake system + terrain sampler; the GUI slider overrides live.
// PERF-21 lodRing: chunks of full-3D props around the camera; beyond it (out to propRing) trees
//   render as billboard impostors (~2 tris vs ~150–200). propRing == terrain ring on every tier
//   (user call 2026-07-17: trees to full draw distance — bare distant mountainsides read wrong) —
//   never PAST it, or billboards float in the sky where terrain isn't drawn. The 3D reach: Normal
//   keeps its old all-3D radius as lodRing; High/Ultra keep 5×5 3D; Low billboards beyond the
//   camera chunk (billboards are what its hardware can afford).
// PERF-21 bbRing: billboard-only outer prop ring — trees stream as impostor quads out to the
//   BUILT terrain edge (ring + warm; built chunks are in the scene and drawn), so no drawn
//   mountainside is bare. Beyond propRing only trees commit (no rock/bush slots, no shadow tiles).
// FEAT-85 cover: the roadside grass/brush fade window (m) and whether new chunks scatter it at
//   all. Low fades everything to nothing (zero fragments) and stops scattering; the others widen
//   the window with the tier's reach. Written to FLORA_PARAMS.scatter.cover, pushed by the same
//   sync hook as the impostors (applyPropImpostors), GUI-overridable live.
// coverDensity: × on the backcountry cover attempts (owner 2026-09-23: grass scales with the
//   quality slider; rocks do NOT — they are what ties the props to the ground texture). The far
//   prop ring stands 3–4-tri stand-ins (COVER_FAR_CAT), so the vertex cost of the extra density
//   lands mostly inside lodRing.
// terrainBake (PERF-48 lever 6, DEC-234): far ground (≥ 70 m from the truck) drawn from a baked atlas. Off on Low:
//   its 1-chunk ring lies mostly inside the 55–70 m cross-fade (blend shader: live work + two atlas taps) and its
//   detail shader is already off (detailScale 0), so the bake would buy little there (not measured).
// clouds (FEAT-335): the instanced cumulus layer (src/clouds.js). Off on Low. cloudFade (m): where a cloud has sunk
//   fully into the horizon haze, nearer on the nearer-fogged tiers [DEFAULT, owner 11-29 "bring the fog in closer"; was 9000 on all].
const QUALITY_PRESETS = {
  Low:    { ring: 1, warm: 1, fogDensity: 0.008, fogNear: 0.7, detailScale: 0,   shadows: false, propRing: 1, lodRing: 0, bbRing: 2, resHeight: 720,  shadowMap: 1024, shadowExtent: 20, shadowTilePx: 0,   cover: false, coverFade: [0, 0],     coverDensity: 0,   terrainBake: false, clouds: false, cloudFade: 0, farTrees: 0 },
  Normal: { ring: 2, warm: 1, fogDensity: 0.004, fogNear: 0.5, detailScale: 1.0, shadows: true,  propRing: 2, lodRing: 1, bbRing: 3, resHeight: 1200, shadowMap: 3072, shadowExtent: 40, shadowTilePx: 256, cover: true,  coverFade: [50, 110],  coverDensity: 1.0, terrainBake: true, clouds: true, cloudFade: 6000, farTrees: 450 },
  High:   { ring: 3, warm: 3, fogDensity: 0.0027, fogNear: 0.5, detailScale: 1.0, shadows: true,  propRing: 3, lodRing: 2, bbRing: 6, resHeight: 1400, shadowMap: 4096, shadowExtent: 40, shadowTilePx: 384, cover: true,  coverFade: [80, 150],  coverDensity: 1.6, terrainBake: true, clouds: true, cloudFade: 7500, farTrees: 700 },
  Ultra:  { ring: 4, warm: 4, fogDensity: 0.002, fogNear: 0.5, detailScale: 1.0, shadows: true,  propRing: 4, lodRing: 2, bbRing: 8, resHeight: null, shadowMap: 4096, shadowExtent: 40, shadowTilePx: 512, cover: true,  coverFade: [100, 190], coverDensity: 2.2, terrainBake: true, clouds: true, cloudFade: 9000, farTrees: 1000 },
}

// PERF-07: set once the bake system exists (browser only — headless never constructs it), so
// applyQuality can push a tier's shadowTilePx without referencing the not-yet-initialized const.
let _syncBakedShadows = null
// PERF-48: the terrain bake (src/terrain-bake.js), built with the renderer below; null with ?terrainBake=0.
let terrainBake = null
// Wall-clock (s) of the last day/night shadow re-bake roll — see the sun-generation block in loop().
let _lastSunBakeSec = -1e9
// PERF-21: same pattern for the prop billboard impostors (activation + tier lodRing push).
let _syncImpostors = null

// PERF-06: internal render-resolution cap for the CURRENT tier (px height; null = device-native). Held
// at module scope so the resize handler can re-apply the clamp (which depends on innerHeight) without
// re-selecting a tier. A fractional pixelRatio < 1 pins the backing buffer to ~resHeight lines tall
// (aspect-correct) → the GPU shades far fewer fragments on a HiDPI/large panel; Math.min prevents
// upscaling past native on a small window or non-HiDPI display.
let _qualityResHeight = QUALITY_PRESETS.Normal.resHeight
function applyRenderResolution () {
  const ratio = _qualityResHeight == null
    ? window.devicePixelRatio
    : Math.min(window.devicePixelRatio, _qualityResHeight / window.innerHeight)
  renderer.setPixelRatio(ratio)
  renderer.setSize(window.innerWidth, window.innerHeight)  // re-stamp the backing buffer at the new ratio
}

// PERF-59 (DEC-726). The BUILT EDGE is the radius the built chunks always reach: the visible ring plus the warm
// ring, less the ≤ 8 m the stream center sits off the camera. Everything standing on the chunks (trees, POIs,
// road tiles, water) dissolves out over its last 64 m (sky.js setContentEdge), and so do the baked prop shadows
// (QUAL-18's fade, clamped to it). The LAND runs on: the far ring (terrain-far.js) reaches where the tier's
// exp² haze is 98 % opaque (FAR_HAZE_K / density: Low 247, Normal 494, High 733, Ultra 989 m; capped inside the
// far plane), and the fog's edge term (sky.js setWorldRadius) closes there, so the ring's own edge is never
// seen. Fully fogged land IS the sky. The lab is a clean room with no edge and no far ring.
function _builtEdge () {
  return _labActive || !terrainSystem ? Infinity : (terrainSystem._ringRadius + terrainSystem._warmMargin) * CHUNK_SIZE - 8
}
function _syncShadowFade () {
  const ce = _builtEdge(), fs = FLORA_PARAMS.shadows?.fadeStart ?? 240, fe = FLORA_PARAMS.shadows?.fadeEnd ?? 380
  terrainSystem?.setShadowFade(Math.min(fs, Math.max(ce * 0.5, ce - 64)), Math.min(fe, ce))
}
// PERF-59 F (DEC-733): the trees end at their own edge. With far billboards (farTrees past the built edge) they dissolve
// over the last 50 m of their reach while the far ring's canopy shell rises in over the same band. Without (Low: shell
// only) the near trees run on to the built square's edge (their billboard ring IS that square) and the shell takes over
// there, from the far ring's first metre: they dissolve no earlier than before. No far ring: the content band.
let _farTreeReach = 0
function _syncFogEdge () {
  const built = _builtEdge()
  const far = isFinite(built) ? Math.max(built, Math.min(camera.far * 0.99, FAR_HAZE_K / _fogState.presetDensity)) : Infinity
  terrainSystem?.setFarRadius(far > built ? far : 0)
  skySystem.setContentEdge(built)
  const ft = far > built && isFinite(far) ? Math.min(far, QUALITY_PRESETS[_qualityName].farTrees ?? 0) : 0
  _farTreeReach = ft > built ? ft : 0
  if (!isFinite(built)) skySystem.setTreeEdge(0, 0)
  else if (_farTreeReach) { skySystem.setTreeEdge(_farTreeReach - 50, _farTreeReach); terrainSystem?.setFarShell(_farTreeReach - 50, _farTreeReach) }
  else if (far > built) { skySystem.setTreeEdge(0, 0); terrainSystem?.setFarShell(0, 1) }
  else skySystem.setTreeEdge(Math.max(built * 0.5, built - 64), built)
  // DEC-807 (thins DEC-759's far ramp): the far ring reads through the CURVE to its reach, and the rim closes only its
  // last 10 % so the cut-off edge never shows. Curve and before → after numbers: the PERF-59 ticket Log.
  if (far > built && isFinite(far)) skySystem.setWorldRadius(far, far * 0.9)
  else skySystem.setWorldRadius(far)
  skySystem.setFogCurve(isFinite(far) ? far : FAR_HAZE_K / _fogState.presetDensity, (QUALITY_PRESETS[_qualityName].fogNear / 0.5) ** 2)
  _syncShadowFade()
}

let _qualityName = 'Normal'   // the tier last applied (captures record it)
// PERF-37: the story region's road radius while a region holds the play network (set by pumpRegionWarm, cleared by
// releaseRegion), else 0. A Quality change inside a region must not shrink play's radius to the ring's 320 m: the map
// adopts play's network only when play covers the region (Map2D._pump), so it would instead rebuild on the worker
// and repaint, forever, while it is open (_playOutgrewMap never settles) — 125–217 % of a core, measured.
let _regionRoadR = 0
function applyQuality (name) {
  const p = QUALITY_PRESETS[name] ?? QUALITY_PRESETS.Normal
  _qualityName = QUALITY_PRESETS[name] ? name : 'Normal'
  if (terrainSystem) terrainSystem.setRingRadius(p.ring, p.warm)
  _fogState.presetDensity = p.fogDensity   // before _syncFogEdge: the far ring's reach is read off it (PERF-59)
  _fogState.nearDensity = p.fogDensity * p.fogNear
  _syncFogEdge()
  // roadRadius DERIVED from the visible ring (PERF-06): (ring+0.5)·2·CHUNK_SIZE = 2× the terrain axis
  // half-width = the square ring's diagonal corner (×√2) with a ×√2 lead. The road network is a CIRCLE
  // that must enclose the SQUARE terrain ring's corner before it scrolls into view; it is a route/slice
  // radius (CPU), not a draw distance (the ribbon mesh is terrain-chunk-bound via syncToChunkRing). Low/
  // Normal land exactly on today's 192/320; High/Ultra trim 512→448 / 640→576 (the old constants were
  // routed past anything renderable). Tied to ring so it can never drift out of sync with the terrain.
  if (roadSystem && !_regionRoadR) roadSystem.setRadius((p.ring + 0.5) * 2 * CHUNK_SIZE)   // dirty → next update() re-streams
  if (scene.fog && !_fogState.disabled) scene.fog.density = _fogState.nearDensity
  // Drive the FEAT-05 detail master from the tier. Mirrors setTerrainUniform: write the param (source
  // of truth + what the debug slider binds to) and push the live uniform to both the terrain and the
  // road-shoulder materials. The debug onChange refreshes the slider display to match.
  if (p.detailScale !== undefined) {
    RANGER_PARAMS.terrainDetailScale = p.detailScale
    if (terrainSystem?._terrainUniforms?.uDetailScale) terrainSystem._terrainUniforms.uDetailScale.value = p.detailScale
    if (roadMeshSystem?._roadUniforms?.uDetailScale)   roadMeshSystem._roadUniforms.uDetailScale.value   = p.detailScale
  }
  // PERF-06 shadows: toggle the directional light's caster flag, NOT renderer.shadowMap.enabled. Flipping
  // shadowMap.enabled forces a full material/shader recompile on every object (a visible hitch); toggling
  // sun.castShadow just skips the shadow pass for that light. Receivers keep receiveShadow → they simply
  // receive no shadow when the caster is off. The frame loop also skips the shadow-frustum-follow then.
  sun.castShadow = p.shadows
  // The terrain cascade rides the same tier switch (Low kills both passes). Re-arm its private
  // needsUpdate on the way back on — it opted out of the global trigger, so nothing else would.
  sunFar.castShadow = p.shadows
  if (p.shadows) { _farShadowPending = true; renderer.shadowMap.needsUpdate = true }
  // PERF-12: per-tier shadow map size + ortho extent, applied as one texel-size decision.
  applyShadowResolution(p.shadowMap, p.shadowExtent)
  // PERF-06 prop radius: thin out the scattered-prop ring on Low (read by the loop's propSystem.update).
  _propRing = p.propRing
  _bbRing = p.bbRing ?? p.propRing   // PERF-21: billboard-only tree ring out to built terrain
  // PERF-21 billboard takeover ring: write the param (GUI slider binds to it), push via the hook.
  if (p.lodRing !== undefined && FLORA_PARAMS.lod) {
    FLORA_PARAMS.lod.ring3d = p.lodRing
    if (_syncImpostors) _syncImpostors()
  }
  // FEAT-85 roadside cover: same write-the-param-then-sync pattern (the impostor hook also
  // pushes the cover dials). `enabled` only affects chunks scattered from now on.
  if (p.coverFade && FLORA_PARAMS.scatter?.cover) {
    const C = FLORA_PARAMS.scatter.cover
    C.enabled = p.cover !== false
    C.density = p.coverDensity ?? 1
    C.fadeStart = p.coverFade[0]; C.fadeEnd = p.coverFade[1]
    if (_syncImpostors) _syncImpostors()
  }
  // PERF-07 baked prop shadows: the tier owns the atlas density (0 on Low = off). Write the param
  // (source of truth + what the GUI slider binds to), then let the sync hook reallocate + re-bake.
  if (p.shadowTilePx !== undefined && FLORA_PARAMS.shadows) {
    FLORA_PARAMS.shadows.tilePx = p.shadowTilePx
    if (_syncBakedShadows) _syncBakedShadows()
  }
  CLOUD_PARAMS.enabled = p.clouds   // FEAT-335: Low strips them with every other non-gameplay GPU cost
  if (p.clouds) CLOUD_PARAMS.fadeEnd = p.cloudFade
  if (terrainBake) terrainBake.setEnabled(p.terrainBake)   // PERF-48: on/off per tier, re-bake on every change
  // PERF-06 render resolution: stash the tier's cap, then apply (also re-applied on window resize).
  _qualityResHeight = p.resHeight
  applyRenderResolution()
}

// ── PERF-08 profiling dev handles (?prof=1 only) ──────────────────────────────────────────────
// External harness surface (test/profile.mjs over CDP). Same precedent as window.__view: init-time
// one-liners, no frame-loop plumbing. Closures read module-scope systems at CALL time, so they
// survive the seed-rebuild reassignment of terrainSystem/roadSystem/propSystem.
// PERF-26: hitch attribution read-back. __hitchDump() prints the table in the browser console (play
// normally with ?hitch=20, then dump); __hitches() is the structured form the CDP harness reads.
if (_HITCH) {
  window.__hitchDump = () => perfHitchDump()
  window.__hitches = () => perfHitchReport()
  window.__hitchReset = () => { perfHitchReset(); return true }
}
if (_PROF) {
  window.__q = (name) => applyQuality(name)
  // PERF-59 F: the far billboards' reach (m) on the live tier (0 = shell only), for test/perf59-view-cost.mjs's `<Tier>@<m>`
  window.__farTrees = (m) => { QUALITY_PRESETS[_qualityName].farTrees = m; _syncFogEdge(); _syncImpostors?.(); return _farTreeReach }
  window.__barrelCube = (side, count) => { if (!_labActive) enterLab(); _buildBarrelCube(side, count); return debrisSystem.count }   // test/bench-barrels.mjs
  // renderer.info snapshot — draw calls / triangles / programs / GPU memory handles.
  window.__ri = () => ({
    calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
    points: renderer.info.render.points, lines: renderer.info.render.lines,
    geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures,
    programs: renderer.info.programs?.length ?? 0,
  })
  window.__perfData = () => perfSnapshot()
  // FEAT-43: story-mode handle, so the external profiler can measure INSIDE the mode (enter it,
  // wait out the region warm, then drive) instead of only ever profiling free roam.
  window.__story = () => storySystem
  // Route-dispatch probe: wraps _routeDispatch on first call to count per-key dispatches —
  // diagnoses warm-loop re-dispatch churn (a key dispatched >2× means a warm scan is spinning).
  let _rdWrap = null
  window.__road = () => {
    const rs = roadSystem
    if (!rs) return null
    if (!_rdWrap && rs._routeDispatch) {
      const orig = rs._routeDispatch
      _rdWrap = { count: 0, keys: new Map() }
      rs._routeDispatch = (jobs, epoch) => {
        _rdWrap.count += jobs.length
        for (const j of jobs) _rdWrap.keys.set(j.key, (_rdWrap.keys.get(j.key) ?? 0) + 1)
        return orig(jobs, epoch)
      }
    }
    // Geometry fingerprint: cheap, order-independent hash of every registered run's sampled
    // points. Two builds with the same fingerprint ARE the same roads — this is what makes a
    // router-price A/B measurable instead of eyeballed.
    let fp = 0, pts = 0, km = 0
    for (const e of rs._network.values()) {
      km += (e.polyCum?.[e.polyCum.length - 1] ?? 0) / 1000
      for (const q of e.points) {
        fp = (fp + Math.round(q.x * 8) * 73856093 + Math.round(q.y * 8) * 19349663 + Math.round(q.z * 8) * 83492791) >>> 0
        pts++
      }
    }
    return {
      runs: rs._network.size, fp, pts, km: +km.toFixed(2),
      pending: rs._pendingRoutes.size,
      cls: rs._proto.cls?.size ?? 0,
      // PERF-27: the network is built off-thread (PERF-30), so "warm done" is the client idle — nothing in flight,
      // nothing queued. (Was `lastWarm: !!rs._lastWarmCenter`, which nothing has set since PERF-30: every harness
      // waiting on it hung.)
      netIdle: !netClient || (!netClient._active && !netClient._queue.length), epoch: rs._routeEpoch,
      dispatched: _rdWrap?.count ?? 0,
      hot: _rdWrap ? [..._rdWrap.keys.entries()].filter(([, n]) => n > 2).sort((a, b) => b[1] - a[1]).slice(0, 8) : [],
    }
  }
  // World-fill snapshot: harness polls this for time-to-ring-complete + drive telemetry.
  window.__world = () => ({
    chunks: terrainSystem ? terrainSystem._chunkMap.size : 0,
    ring:   terrainSystem ? terrainSystem._ringRadius : 0,
    warm:   terrainSystem ? terrainSystem._warmMargin : 0,
    seed:   worldSeed,   // PERF-27: which world is standing — the reseed harness reads this

    pos:    { x: vehicleState.position.x, y: vehicleState.position.y, z: vehicleState.position.z },
    speed:  Math.hypot(vehicleState.velocity.x, vehicleState.velocity.y, vehicleState.velocity.z),
    propChunks: propSystem ? propSystem.liveChunkCount() : 0,
    farTrees:   propSystem ? propSystem.farForestStats().trees : 0,   // PERF-59 F: far-forest billboards drawn
    farRing:    !!terrainSystem?._far.mesh,   // PERF-59: the far ring is up (test/perf59-freecam-pop.mjs counts its drop-outs)
    farHole:    terrainSystem?._far.mesh ? [terrainSystem._far.hx, terrainSystem._far.hz] : null,   // PERF-59: its hole's chunk (how far it lags)
    // PERF-33: chunk keys live around a world XZ (the teleport-fill harness polls these)
    hasProps:   (cx, cz) => !!propSystem && propSystem.hasChunk(cx, cz),
    hasGround:  (cx, cz) => !!terrainSystem && terrainSystem._chunkMap.has(cx + ',' + cz),
  })
  // FEAT-39 harness: drop the CAR at a spot (unlike __view, which only moves the freecam). Lets the
  // CDP probe frame the real chase-cam approach to a junction without hand-driving there.
  // `drop` is exposed because the SM-3 spring track is calibrated by DROPPING the truck onto its
  // bump stops from a known height, which is the only clean way to produce a repeatable bump-stop
  // force (owner, 2026-08-20). 0.5 m stays the default so existing harness calls are unchanged.
  window.__tp = (x, z, heading = 0, drop = 0.5) => teleportToGround(x, z, heading, drop)
  // Single-lever A/B toggles: isolate one cost axis at a time at a fixed preset. Each returns true
  // if applied. NOT persisted anywhere — page reload restores the preset's values.
  const _eachPropMesh = (fn) => { if (propSystem) for (const rec of propSystem._meshes.values()) fn(rec) }
  const LEVERS = {
    // PERF-16 re-arm. Both cascades move together — the lever means "realtime sun shadows on/off".
    sunShadow:        v => { sun.castShadow = sunFar.castShadow = !!v; _farShadowPending = true; renderer.shadowMap.needsUpdate = true },
    propCastShadow:   v => _eachPropMesh(r => { r.mesh.castShadow = !!v }),
    // Re-enabling culling needs real instance bounds (geometry bounds ≠ world spread). Hidden
    // zero-scale slots collapse to origin, inflating the sphere — acceptable for an A/B.
    propFrustumCulled: v => _eachPropMesh(r => { if (v) r.mesh.computeBoundingSphere(); r.mesh.frustumCulled = !!v }),
    // PERF-10 shipped native compaction (mesh.count tracks the occupied prefix `top`); this lever
    // now A/Bs the OLD full-capacity draw (v=0) against the compacted default (v=1).
    propCountCompact: v => _eachPropMesh(r => { r.mesh.count = v ? r.top : r.cap }),
    detailScale:      v => {
      RANGER_PARAMS.terrainDetailScale = v
      if (terrainSystem?._terrainUniforms?.uDetailScale) terrainSystem._terrainUniforms.uDetailScale.value = v
      if (roadMeshSystem?._roadUniforms?.uDetailScale)   roadMeshSystem._roadUniforms.uDetailScale.value   = v
    },
    pixelRatio:       v => { renderer.setPixelRatio(Math.min(window.devicePixelRatio, v)); renderer.setSize(window.innerWidth, window.innerHeight) },
    // Both shadow levers go through applyShadowResolution, so SHADOW_TEXEL tracks them. It used to be
    // left computed for the preset while these moved the real values — the snap granularity drifted
    // and the A/B measured a subtly shimmering shadow. Dial texel size live with these two:
    //   __lever('shadowExtent', 120)  ·  __lever('shadowMapSize', 4096)
    shadowMapSize:    v => applyShadowResolution(v, null),
    shadowExtent:     v => applyShadowResolution(null, v),
    fogDensity:       v => { if (scene.fog) scene.fog.density = v },
    ring:             v => { if (terrainSystem) terrainSystem.setRingRadius(v, 1); _syncFogEdge(); if (roadSystem) roadSystem.setRadius((v + 0.5) * 2 * CHUNK_SIZE) },
    // PERF-27 item 3: the world reseed, as a lever. It is the same applyWorldSeed() the debug seed
    // field and Story Mode's seed prompt call, so the harness measures the shipping path — and it
    // returns the awaitable Path-B rebuild promise (see __lever below).
    changeSeed:       v => applyWorldSeed(v),
  }
  // PERF-27 item 3: levers whose work is ASYNC (changeSeed → the awaitable Path-B rebuild) return
  // their promise so a CDP harness can await the real completion instead of guessing at an
  // observable edge. The chunk ring is NOT such an edge: rebuildAllChunksFromWorker is the LAST
  // line of _rebuildFullNow, so the ring only dips after the rebuild is already paid.
  window.__lever = (name, value) => {
    const fn = LEVERS[name]; if (!fn) return false
    const r = fn(value)
    return r instanceof Promise ? r.then(() => true) : true
  }
}

// Phase 6 (TERR-06): pass setRampVisible callback so the Ramp Visible toggle in debug.js
// can control rampMesh visibility without requiring debug.js to import rampMesh directly.
// Phase 7 (SEED-04 / D-09): rebuildTerrainFull = Path B debounced rebuild (Worker reinit + re-seat);
//   changeSeed = update worldSeed then fire Path B.
// FEAT-399: filming rigs. Recording renders the canvas at 1920x1080 (CSS size untouched) and puts it back after.
const film = createFilmCam({ camera, canvas: renderer.domElement, seed: () => _seedString, setRecordSize: on => {
  if (on) { renderer.setPixelRatio(1); renderer.setSize(1920, 1080, false); camera.aspect = 16 / 9 }
  else { applyRenderResolution(); camera.aspect = window.innerWidth / window.innerHeight }
  camera.updateProjectionMatrix()
} })
window.__film = film   // dev handle: test/film-record-cdp.mjs drives it
const _gui = initDebug(RANGER_PARAMS, {
  film,
  damageHUD,   // the Damage folder's "Diagnostic Readout" checkbox
  // The body sliders push into the engine (called on a slider change, long after the chassis exists).
  setBodyBounce: (e) => setBodyRestitution(physicsEngine, vehicleChassis, e),
  setBodyGrip: () => setBodyGrip(physicsEngine, vehicleChassis, RANGER_PARAMS),   // FEAT-193
  syncChassisMass: () => syncChassisMass(physicsEngine, vehicleChassis, RANGER_PARAMS),   // Mass slider + vehicle preset
  parts: partsSystem,   // FEAT-222: the debug part selector fits through the shop's own path
  saveTruck: () => putTruck({ parts: partsSystem.snapshot(), gearbox: _runGearbox }),   // FEAT-205: the debug "save as winning truck" button — the record a win writes
  // The ramp is a LAB rig: the mesh shows only there, and the chassis's engine prism follows the
  // toggle too (the wheels' RAMP_TRIS already did) — no invisible ramp, no ramp in free roam.
  setRampVisible:      (v) => {
    rampMesh.visible = v && _labActive
    if (_labActive) { _destroyLabColliders(); _buildLabColliders() }
  },
  // FEAT-33 × SM-3 (owner 2026-09-04): the damage model's engine track OWNS engineHealth now (it
  // writes vehicleState.engineHealth every step), so the slider pokes the track itself. Inert while
  // damage is disabled — the track is locked at nominal there, by design.
  setEngineHealth:     (v) => { damageModel.set('engine', v); damageModel.publish(RANGER_PARAMS) },
  fuelGal:             () => vehicleState.fuel.gal,
  setFuelGal:          (g) => {   // FEAT-50 debug Refill / Drain
    const f = vehicleState.fuel
    f.gal = Math.max(f.floorGal, Math.min(RANGER_PARAMS.fuelTankGal, g)); f.dry = f.gal <= 0
    if (f.gal <= 0 && vehicleState.ignition) { vehicleState.ignition.state = IGN_OFF; vehicleState.ignition.event = 'shutoff' }
  },
  // FEAT-36 gap 3: drop a settled barrel pyramid on the ground ahead of the truck. The one pile
  // the game has — everything else debris does is player-thrown, so this is the only way to watch
  // object↔object stacking. 8 m out along the truck's own forward (−Z in body space), seated on
  // the analytic terrain height so it settles rather than falling in from altitude.
  spawnDebrisStack: () => {
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(vehicleState.quaternion)
    fwd.y = 0
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1)
    fwd.normalize()
    const x = vehicleState.position.x + fwd.x * 8
    const z = vehicleState.position.z + fwd.z * 8
    const y = terrainSystem ? terrainSystem.analyticHeight(x, z) : 0
    debrisSystem.spawnStack('barrel', { x, y, z })
  },
  // Drop one ~50 kg rock into the truck's bed, to drive around with a load. A random spot inside
  // the wheelhouse walls, 0.8 m above the floor, in the truck's CURRENT pose and carrying its
  // velocity so it falls in even while moving. Inert on a model without an open bed.
  dropRockInBed: () => {
    const bed = DEFAULT_VEHICLE_MODEL.bed
    if (!bed) return
    const local = new THREE.Vector3(
      (Math.random() * 2 - 1) * (bed.wheelhouseHalfW - 0.25),
      bed.floorY + 0.8,
      bed.frontZ + 0.3 + Math.random() * (bed.tailZ - bed.frontZ - 0.6))
    const p = local.applyQuaternion(vehicleState.quaternion).add(vehicleState.position)
    const v = vehicleState.velocity
    debrisSystem.spawn('rock', { x: p.x, y: p.y, z: p.z }, { x: v.x, y: v.y, z: v.z })
  },
  loadFreight:         (key, massKg) => _loadFreight(key, massKg),   // FEAT-96 scaffolding: '' empties the bed
  rockslideNow:        () => rockslides.trigger(),   // FEAT-26: arm a slide at the next candidate ahead (parked: the nearest)
  bossSlideNow:        () => {   // FEAT-326 PROTOTYPE: the boss slide 40 m up the road ahead; F / RB throw its charges
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(vehicleState.quaternion)
    const r = bossSlide.build({ x: vehicleState.position.x, z: vehicleState.position.z, fx: f.x, fz: f.z }, (Math.random() * 1e9) | 0)
    if (!r) _showThrowReadout('boss slide: drive onto a road first')   // else _paintBossReadout takes the line
  },
  applyQuality:        (name) => applyQuality(name),   // PERF-06: master Quality tier (draw distance + shadows + props + res)
  rebuildTerrain:      ()  => { if (terrainSystem) terrainSystem.rebuildAllChunks() },
  rebuildTerrainFull:  ()  => debouncedRebuildFull(),
  changeSeed:          (v) => applyWorldSeed(v),
  // Phase 8 (D-03): D-09 cost-weight param-change debounce. (The road-spline viz toggle was
  // deleted, QUAL-40 ROAD-03.)
  onRoadParamChange:   ()  => debouncedRoadRebuild(),
  // Plan 09-05 (D-04/D-07): surface geometry sliders fire a debounced carve+mesh rebuild.
  onRoadSurfaceChange: ()  => debouncedRoadSurfaceRebuild(),
  // Plan 09-10: polygon-offset sliders update the live material without requiring a rebuild.
  // factor/units are written directly to the shared MeshPhongMaterial so the change is
  // visible immediately at the next render frame (needsUpdate = true not required for
  // polygonOffset changes — Three.js checks the values at draw time).
  onRoadMaterialChange: (factor, units) => {
    if (roadMeshSystem) {
      roadMeshSystem._material.polygonOffsetFactor = factor
      roadMeshSystem._material.polygonOffsetUnits  = units
    }
  },
  // FEAT-05: live-update a procedural-detail shader uniform on both the terrain and road-shoulder
  // materials (shared names like uDetailScale/uNoiseScale update both; material-specific names hit
  // only the one that has them). No rebuild — the change shows on the next frame.
  setGroundLook: (n) => setGroundLook(n),
  setTerrainUniform: (name, value) => {
    // FEAT-84: 'uSurfScale.x' addresses one component of a vector uniform.
    const dot = name.indexOf('.')
    if (dot > 0) {
      const u = terrainSystem?._terrainUniforms?.[name.slice(0, dot)]
      if (u) u.value[name.slice(dot + 1)] = value
      return
    }
    if (terrainSystem?._terrainUniforms?.[name]) terrainSystem._terrainUniforms[name].value = value
    if (roadMeshSystem?._roadUniforms?.[name])   roadMeshSystem._roadUniforms[name].value = value
  },
}, { initialSeed: _seedString })

// Fog kill-switch checkbox (see _fogState at the fog construction for the boot-param half).
_gui.add(_fogState, 'disabled').name('Disable fog').onChange((v) => {
  if (scene.fog) scene.fog.density = v ? 0 : _fogState.nearDensity
})

// Body paint color picker (visual-model) — recolors the imported truck's paint coat live.
const _bodyColor = { color: '#2f6da4' }
_gui.addColor(_bodyColor, 'color').name('Body color').onChange((v) => setBodyColor(v))
window.__bodyColor = setBodyColor   // dev handle — test/feat241-sheet.mjs paints the truck in each factory paint

// FEAT-59 acceptance proof: spawn the news-roll 3 m ahead of the vehicle, seated on the ground.
// The real consumer is the newspaper-delivery mission (throw arc lives there, not here).
_gui.add({
  spawnNewsRoll: () => {
    const p = vehicleState.position
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(vehicleState.quaternion)
    const x = p.x + fwd.x * 3, z = p.z + fwd.z * 3
    const y = terrainSystem ? terrainSystem.analyticHeight(x, z) : 0
    const roll = spawnModel('newsRoll')
    roll.position.set(x, y, z)
    roll.quaternion.copy(vehicleState.quaternion)
    scene.add(roll)
  },
}, 'spawnNewsRoll').name('Spawn news-roll (FEAT-59)')

// FEAT-61 Phase B proof: play Larry's briefing on demand. The real trigger is accepting a paper
// route (Phase E); this exists so the card can be verified — and re-verified — without one. It
// passes key `null`, so it always plays and never burns the once-per-run flag the mission uses.
_gui.add({
  playBriefing: () => { dialogueSystem.play(null, PAPER_ROUTE_INTRO); _renderDialogue() },
}, 'playBriefing').name('Play Larry briefing (FEAT-61)')

// ── TerrainSystem (Phase 6 / 7) ──────────────────────────────────────────────
// Instantiated after scene exists. Removes flat ground mesh to prevent Z-fighting.
// Phase 7: pass worldSeed so TerrainSystem initializes seeded noise closures and sends
// the Worker init message before any generate requests. analyticHeight/analyticNormal
// are immediately available after construction (no chunk load required).
perfMark('init: before TerrainSystem')  // D-arc — the ~8s load is one-time init, not the frame loop
terrainSystem = new TerrainSystem(scene, RANGER_PARAMS, worldSeed)

// ── FEAT-48: the physics engine world ────────────────────────────────────────
// One engine world for everything — chassis, streamed terrain colliders, debris.
// WASM init is ~15 ms (measured, Phase 0); top-level await here matches the
// existing boot style (route-cache import below also top-level awaits).
perfMark('init: before physics engine')
let _freight = null   // { body, joint, key, massKg, mission, health, sound, blink } — the strapped load (mission null = debug), or null; declared before the first await (BUG-318: the menu can reach it during the load)
const physicsEngine = await createPhysicsEngine()
const terrainPhysics = new TerrainPhysics(physicsEngine, () => roadSystem)   // road spans → bore slots in the collider
terrainSystem.setPhysicsHook(terrainPhysics)   // mirrors every chunk build/recarve/dispose
// BUG-132: a re-carve that changes a chunk's ground drops the props standing on it; they re-scatter on
// the new ground. Reads the module-scope propSystem at call time (a reseed swaps the instance).
terrainSystem.setRecarveHook((cx, cz) => propSystem?.releaseGround(cx, cz))
// The model's open-bed spec (if it has one) builds a real well instead of the solid deck, so
// cargo dropped in rides in it (owner, 2026-09-29: "add a couple and drive around").
const vehicleChassis = createVehicleChassis(physicsEngine, vehicleState, RANGER_PARAMS,
  { bed: DEFAULT_VEHICLE_MODEL.bed ?? null })
const engineCtx = { engine: physicsEngine, chassis: vehicleChassis }
// FEAT-246: the chase boom stops short of terrain (analytic height, no engine query) and of static solids and the road
// group's bore lining (ONE ray per frame; camera-boom.js says why the deck under the truck does not shorten it).
setCameraBoomProbe(makeBoomProbe(physicsEngine, (x, z, y) => terrainSystem.analyticHeight(x, z, undefined, y), GROUP_STATIC | GROUP_ROAD))
const debrisSystem = new DebrisSystem(physicsEngine, scene)   // FEAT-36: thrown barrels/rocks
// FEAT-26 (DEC-400): rock slides off the cut slopes. Its rocks are debris bodies outside the throw cap; it reads the
// road and the ground, never the save (a slide in flight is not saved: a reload drops it).
const rockslides = new RockslideDirector({ debris: debrisSystem, road: () => roadSystem,
  heightAt: (x, z) => terrainSystem ? terrainSystem.analyticHeight(x, z) : 0, hasGround: (x, z) => terrainPhysics.hasChunkAt(x, z),
  clockH: () => daySystem.clockH(), freeze: (bodies, on) => debrisSystem.setEnabled(bodies, !on) })
// PERF-50: materials whose first mesh enters the scene mid-play (a rock slide, the first tunnel) are warmed at boot, in
// every light state, by the shader sweep below (_lampSweepStep). Each rides in as one mesh scaled to zero: drawn,
// so compiled, but no pixel. Lazily, the slide's fade shader was one 267 ms
// frame at the spawn, and the bore lining + portal ring the 44–53 ms "prog 2" frames when the first tunnel streamed in.
const _bootWarm = new THREE.Group()
// BUG-344: and a job's cargo, which loads or is drawn when the job is taken: one of every kind of model material, and the parcels in the bed.
for (const [geo, mat] of [[rockslides._geos[0], rockslides.fadeMaterial()], ...[...boreMaterials(), ...kindMaterials(), parcelMat].map(m => [new THREE.PlaneGeometry(), m])]) {
  const m = new THREE.Mesh(geo, mat)
  m.castShadow = m.receiveShadow = true
  m.scale.setScalar(0); m.frustumCulled = false
  _bootWarm.add(m)
}
scene.add(_bootWarm)
window.__rockslide = rockslides   // dev handle — the debug panel's "Rock slide now" and test/cdp-smoke.mjs
// FEAT-326 PROTOTYPE: one boss slide on the road ahead (debug panel), broken with thrown charges (F while it stands).
// DEC-496: its static shoulder rocks are an engine body it builds through the handed engine, and the wheels' `extra` contacts.
const bossSlide = new BossSlide({ debris: debrisSystem, engine: physicsEngine, scene, road: () => roadSystem,
  heightAt: (x, z) => terrainSystem ? terrainSystem.analyticHeight(x, z) : 0 })
_bossWheels = bossSlide
window.__bossSlide = bossSlide   // dev handle — the debug panel's Clear Debris
/** FEAT-379: the camera as an ear for the slides' sound: position and right vector (rockslide-audio.js). */
const _slideEar = () => { const e = camera.matrixWorld.elements; return { x: camera.position.x, y: camera.position.y, z: camera.position.z, rx: e[0], rz: e[2] } }
bossSlide.onBlast = c => {   // FEAT-341: the blast heard from the camera, and its dust off the ground under it
  playBlast(Math.hypot(c.x - camera.position.x, c.y - camera.position.y, c.z - camera.position.z))
  playRockBlast(c, _slideEar())
  dustSystem.burst(c.x, _fxGroundYAt(c.x, c.z), c.z, bossSlide.P.blastR)
}
// FEAT-326 slice 4 PROTOTYPE (DEC-507..510): at story go-live the boss world is built from the seed (never saved): the
// trim, the open exit, the camp leg and the camp, the boss road and its five sites (boss-slide.js buildBossWorld). The
// run is the boss road: taken at the camp (6 good deeds, DEC-120), 18 charges then, each slide built when the truck is
// within the low-quality render distance and the ground collider is under it, all rubble gone at the end pad.
// Slice 5: the camp leg throws 3–5 live slides at every drive (DEC-507, boss-slide.js LegSlides), and a barricade row
// closes the boss road until the mission is taken (DEC-509).
let _boss = null   // { way, wayBoss, gate, sites: [{ e, s, built }], camp, end, taken, done, marker }
let _bossLost = false   // the resumed save had an attempt live: _bossTick fails it once the player has the truck
let _legSlides = null   // FEAT-326 slice 5 (DEC-507): the camp leg's live slides
const _legSigns = new THREE.Group(); scene.add(_legSigns)   // DEC-507/512: the ROCK SLIDE sign at each end of the leg
const BOSS_LOAD_M = (QUALITY_PRESETS.Low.ring + 0.5) * CHUNK_SIZE   // DEC-507: "the low quality render distance" (96 m)
const BOSS_END_M = 20   // [DEFAULT] the end pad's reach
/** The boss world's roads on the play network (boss-slide.js buildBossWorld); `pois` null = roads only (FEAT-381's trial); `nodes` the region's main piece. */
function _bossRoads (center, radius, pois, nodes) {
  const isWet = (x, z) => { const h = waterSystem?.streamChannelAt(x, z); return !!(h?.inChannel || h?.inBank) || !!waterSystem?.isRoadNoGo(x, z) }
  return buildBossWorld({ road: roadSystem, pois, center, R: radius, nodes, isWet,
    rawH: (x, z) => terrainSystem.rawHeightWorld(x, z), heightAt: (x, z) => terrainSystem.analyticHeight(x, z) })
}
/** QUAL-41 LIFE-03: the boss world is the run's — dropped at every build and every region exit (free roam has none). */
function _clearBossWorld () {
  if (_boss?.marker) { scene.remove(_boss.marker); _boss.marker.geometry.dispose() }
  _boss = null; _bossLost = false; _legSlides = null; _legSigns.clear(); bossSlide.clear()
}
function _buildBossWorld (center, radius) {
  _clearBossWorld()
  const heightAt = (x, z) => terrainSystem.analyticHeight(x, z)
  const bw = _bossRoads(center, radius, poiSystem, storySystem.region()?.nodes ?? null)
  window.__bossWorld = bw && Object.assign(bw, { region: { x: center.x, z: center.z, r: radius } })   // dev handle — the sheet, the owner's coordinates
  if (!bw?.leg) { console.warn('[FEAT-326] no boss world for this seed'); return false }
  _legSlides = new LegSlides({ road: roadSystem, leg: bw.leg })
  // ponytail: a bare model, no collider (FEAT-72's knockable sign path is not on this branch)
  for (const sp of legSignSpots(roadSystem, bw.leg)) {
    const m = spawnModel('signRockslide', { castShadow: true }); m.position.set(sp.x, heightAt(sp.x, sp.z), sp.z); m.rotation.y = sp.yaw; _legSigns.add(m)
  }
  if (!bw.boss) { _boss = { way: bw.way, bulge: bw.bulge, sites: [], done: true }; console.warn('[FEAT-326] the camp leg, but no boss road for this seed'); return false }
  const e = bw.boss.path, last = e.points.at(-1), first = e.points[0]   // the boss road starts at the camp's node
  // Slice 12: the cut-off party stands on its own pad beside the end (a POI, poi.js addCutOffParty). With no pad that fits, the
  // end keeps slice 4's placeholder: a 6 m orange disc on the road's end.
  let marker = null
  if (!bw.party) {
    marker = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 0.3, 24), new THREE.MeshLambertMaterial({ color: 0xff8c1a }))
    marker.position.set(last.x, last.y + 0.1, last.z); scene.add(marker)
  }
  _boss = { way: bw.way, wayBoss: bw.wayBoss, bulge: bw.bulge, gate: bw.gate, sites: bw.boss.sites.map(st => ({ e: st.e, s: st.s, built: false })),
    camp: { x: first.x, z: first.z }, end: { x: last.x, z: last.z }, taken: false, done: _endlessWon, marker, deadlineH: null,
    clock: bossClock(roadSystem, bw.boss), route: { poly: e.points, polyCum: e.polyCum } }   // DEC-527: starts at 21:18 − par − five slide allowances
  // QUAL-41 LIFE-02: done = the run is already won (a reload after "keep playing"), so the camp offers it no more, and the
  // gate stays open as it did after the win (_bossComplete's [DEFAULT]: shutting it would trap the truck on the far side).
  if (_boss.done) poiSystem.openBossGate(_boss.gate)   // onRegionLive's _placeBarricades lays the rows after this
  window.__bossRun = _boss   // dev handle — the in-game proof reads the attempt's state
  window.__edgeArmed = () => _edgeArmed   // dev handle — the smoke's barrier check (DEC-533)
  window.__bossComplete = _bossComplete   // dev handle — the smoke's win (the truck reaching the party)
  window.__bossLoad = () => _loadFreight(BOSS_LOAD, FREIGHT[BOSS_LOAD].massKg)   // dev handle — the load _bossTake straps (BUG-318 smoke)
  const ck = _boss.clock
  console.info(`[FEAT-326] boss world ${bw.ms.toFixed(0)} ms: camp (${_boss.camp.x.toFixed(0)}, ${_boss.camp.z.toFixed(0)}), boss road ${(e.polyCum.at(-1) / 1000).toFixed(1)} km, ` +
    `${bw.boss.sites.length} sites (${bw.holds.filter(h => h.ok).length} hold as built), end (${last.x.toFixed(0)}, ${last.z.toFixed(0)})` +
    (ck ? `; par ${ck.parS.toFixed(0)} s + slides ${(ck.totalS - ck.parS).toFixed(0)} s, starts ${_hm(ck.startH)}, ends ${_hm(ck.endH)}` : '; no par'))
  return true
}
/** An attempt is live: taken, not yet done or failed. */
const _bossLive = () => !!_boss?.taken && !_boss.done
const _bossGuard = new BypassGuard()
/** True on the way out (the road to the open exit, the exit, the camp leg; the boss road past its barrier once taken): the wall and the edge fade leave it alone. */
function _onBossRoads (x, z) {
  return !!_boss && sparedOnWay(_boss, _boss.taken, x, z, _bossLive())
}
/** DEC-527: the start hour, 21:18 − par − the slide allowances (24 with no par: never refused). */
const _bossStartH = () => _boss?.clock?.startH ?? 24
/** A clock hour (0..24) as "8:18 pm". */
const _hm = (h) => formatDue(h).split(', ')[1]
/** What src/boss-prep.js needs to know whose list it is: `seen` is set by the first visit to the camp and rides the save with the goals. */
const _crew = () => ({ seen: !!runEconomy.goals?.crew, offer: _campOffer(), fitted: runParts.fitted })
/** The tag of an item on the crew's list (the shop's rows, a job's optional item), else null. Null until the player has seen the list. */
const _wanted = (id) => onCrewList(id, _crew()) ? PREP_TEXT.tag : null
/** FEAT-326 slice 11: the crew's list — each recommended line, marked met or not from the live state (src/boss-prep.js). The camp card
 *  shows it on every visit until the run is taken (before six deeds with the deeds still to earn), the preparation card (`prep`) with the run's hours. */
function _prepHtml (prep) {
  const c = _boss.clock, T = PREP_TEXT
  const rows = prepLines({
    fitted: runParts.fitted, cond: damageModel.condition, fuelGal: vehicleState.fuel.gal, tankGal: RANGER_PARAMS.fuelTankGal,
    fedLeftH: daySystem.fedLeftH(), energyH: daySystem.energyH(), startH: _bossStartH(), endH: c?.endH ?? 24, charges: bossSlide.P.charges,
  })
  const mark = (m) => m === null ? '<span class="cp-dim">&middot;</span>' : m ? '<span class="cp-ok">&#10003;</span>' : '<span class="cp-no">&#10007;</span>'
  // DEC-529: shown at any hour; outside the window an explicit line says when the run can be taken.
  const shut = takeSkipH(daySystem.hour(), _bossStartH()) === null, left = 2 * ECONOMY_PARAMS.campDeeds - economySystem.snapshot().halfPoints
  const foot = left > 0 ? T.deeds.replace('{n}', formatDeeds(left)) : shut ? T.window.replace('{start}', _hm(_bossStartH())) : ''
  return (prep ? `<span class="cp-dim">${T.intro.replace('{start}', _hm(_bossStartH())).replace('{end}', c ? _hm(c.endH) : '—')}</span>` : '')
    + `<div class="cp-list"><b>${T.head}</b><br><span class="cp-dim">${T.advice}</span>`
    + rows.map(r => `<br>${mark(r.met)} ${r.text}` + (r.note ? ` <span class="cp-dim">&middot; ${r.note}</span>` : '')).join('') + '</div>'
    + (foot ? `<b>${foot}</b>` : '')   // under the list, never in it: neither is a failed check
}
/** DEC-120 / DEC-507: what the camp has for the driver ('deeds' | 'offer' | 'taken' | 'done'), or null with no boss road. */
function _campOffer () {
  return _boss?.end ? campOffer(economySystem.snapshot().halfPoints, _boss) : null
}
/**
 * THE TAKE POINT (FEAT-326): the camp card's "take the run" with six good deeds. DEC-511: taken before the start hour the
 * clock skips to it (the awake timeskip, advanceMinutes); after it, refused until the next morning (returns false). Then the
 * 18 charges are issued, the boss road's barricade row goes, and 21:18 is the deadline (DEC-527). FEAT-326's preparation card hooks in here.
 */
function _bossTake () {
  const b = _boss, skip = takeSkipH(daySystem.hour(), _bossStartH())
  if (skip === null) return false
  // DEC-529: "freeze the energy level where it's at instead of running it down by waiting".
  if (skip > 0) { const e = daySystem.energyH(); daySystem.advanceMinutes(skip * 60); daySystem.setEnergy(e) }
  b.taken = true; bossSlide.clear(); bossSlide.charges = bossSlide.P.charges; _bossGuard.offS = 0
  b.deadlineH = b.clock ? daySystem.clockH() + b.clock.endH - daySystem.hour() : null
  poiSystem.openBossGate(b.gate); _placeBarricades()
  // DEC-532: the crew's load, 300 kg, strapped (welded) in the bed like a freight job's; a retake re-straps it, a fail keeps it.
  // [DEFAULT] a freight job's load already aboard stays (one load at a time; replacing it would strand that job).
  if (!_freight?.mission) void _loadFreight(BOSS_LOAD, FREIGHT[BOSS_LOAD].massKg)
  _showThrowReadout(`the run is on: the crew calls it at ${b.clock ? _hm(b.clock.endH) : '—'}`)   // PLACEHOLDER words
  console.info(`[FEAT-326] boss mission taken at ${_hm(daySystem.hour())} (skipped ${(skip * 60).toFixed(0)} min): ${bossSlide.charges} charges, the barrier is open`)
  const ck = b.clock   // FEAT-242: the boss's own lines, so a drive can be read from the file (tools/run-log-summary.mjs BOSS)
  runLog.on && runLog.event('bossTake', { skipMin: Math.round(skip * 60), charges: bossSlide.charges, startH: ck?.startH, endH: ck?.endH,
    parS: ck && Math.round(ck.parS), allowS: ck?.allowS.map(x => +x.toFixed(1)), km: ck && +ck.km.toFixed(2) })
  return true
}
/**
 * THE COMPLETE POINT (FEAT-326): the truck reached the end pad. All rubble goes (owner: "all rubble is deleted on
 * completion").
 */
function _bossComplete () {
  runLog.on && runLog.event('bossWin', { leftS: Math.round(_bossLeftS() ?? 0), charges: bossSlide.charges })   // FEAT-242 (finish hour = the line's hr)
  _boss.done = true; bossSlide.clear()
  _showThrowReadout('<span style="color:var(--money)">Boss road complete: you reached the cut-off party</span>')
  console.info('[FEAT-326] boss complete')
  // DEC-507: the boss run is the final mission, so reaching the party is the win (the same card and DEC-536
  // "keep playing" the fifth requisition line used). [DEFAULT] after "keep playing": the boss gate stays OPEN
  // (shutting it would trap the truck on the far side), the rubble is gone, done=true stops the run; the camp offer reads 'done'.
  _endRun('win')
}
/**
 * THE FAIL POINT (DEC-511): nightfall, a reset (R, or a lost life), or the bypass guard. "it cant cost you anything but the
 * mission attempt": the truck keeps its damage, the money and the day stand. The rubble goes, the five slides build afresh
 * on the next attempt (18 charges with its take), the barrier stands again, the clock goes to 22:00 and the truck to the
 * camp's PARK spot, where the camp card has a bed.
 */
function _bossFail (why) {
  const b = _boss
  runLog.on && runLog.event('bossFail', { why, leftS: Math.round(_bossLeftS() ?? 0), charges: bossSlide.charges })   // FEAT-242
  if (b?.camp) { failRun(b); poiSystem.closeBossGate(b.gate); _placeBarricades() }   // none: a resume on a world with no boss road
  _bossLost = false; bossSlide.clear(); bossSlide.charges = 0; _bossGuard.offS = 0
  const skip = failSkipH(daySystem.hour())
  if (skip > 0) { daySystem.advanceMinutes(skip * 60); daySystem.takeSkip() }   // the fail has its own line, not the afternoon's
  const c = poiSystem.list().find(q => q.type === 'expeditionCamp'), at = c?.park ? dropZoneWorld(c, c.park) : b?.camp
  _edgeReturn(at && { x: at.x, z: at.z, heading: c ? Math.atan2(-(at.x - c.roadX), -(at.z - c.roadZ)) + Math.PI / 2 : _currentHeading() },
    `the run is off (${why}): back at the camp, ${_hm(daySystem.hour())}`)   // PLACEHOLDER words (the owner's)
  console.info(`[FEAT-326] boss attempt failed (${why}): camp at ${_hm(daySystem.hour())}, day ${daySystem.day()}`)
}
let _bossWarnN = 0
function _bossTick (dt) {
  const b = _boss, p = vehicleState.position
  // Owner, 2026-12-22: an attempt does not survive a reload ("it prevents save scumming"); it ends as any failed one, told to the player.
  if (_bossLost) { _bossFail('it was left partway'); return }   // PLACEHOLDER words
  if (!b || b.done || !b.taken) return
  if (b.deadlineH != null && daySystem.clockH() >= b.deadlineH) { _bossFail('out of time'); return }
  // The bypass guard (FEAT-326, 2026-11-23): past the region's line only (inside it the run just carries on), more than 25 m
  // from the road's edge for 5 s, after a warning. No teleport meanwhile (sparedOnWay's live reach).
  const reg = storySystem.region(), out = !!reg && Math.hypot(p.x - reg.x, p.z - reg.z) > reg.r - REGION_MARGIN + POI_PARAMS.poiEdgeFadeM
  const left = _bossGuard.step(dt, out && BypassGuard.off(b, p.x, p.z))
  if (left < 0) { _bossWarnN = 0; _bossFail('off the road'); return }
  const n = Math.ceil(left)
  if (n && n !== _bossWarnN) _showThrowReadout(`<span style="color:var(--bad)">back to the road: the run is off in ${n}</span>`)   // PLACEHOLDER words
  _bossWarnN = n
  for (const [k, st] of b.sites.entries()) {
    if (st.built) continue
    const q = st.e.points[Math.min(st.e.points.length - 1, Math.round(st.s / 4))]
    if (Math.hypot(p.x - q.x, p.z - q.z) > BOSS_LOAD_M || !terrainPhysics.hasChunkAt(q.x, q.z)) continue
    const len = bossSlide.buildOn(st.e, st.s - heapLenM() / 2, 1, (worldSeed ^ (0xb055 + k)) >>> 0, true)?.len
    st.built = true
    if (len) console.info(`[FEAT-326] slide ${k + 1} built (${bossSlide.rocks.size} rocks standing, ${bossSlide.charges} charges)`)
    runLog.on && runLog.event('bossSlide', { k: k + 1, built: !!len, rocks: bossSlide.rocks.size, charges: bossSlide.charges })   // FEAT-242
  }
  if (Math.hypot(p.x - b.end.x, p.z - b.end.z) < BOSS_END_M) _bossComplete()
}
/** DEC-425: the director's story gate — null in free roam (DEC-400's rate); in story, armed only on a flagged line.
 *  FEAT-326 (DEC-507, replaces DEC-425): with a boss world, only the camp leg's drives arm it (LegSlides). */
function _slideStory () {
  if (!storySystem.isActive()) return null
  if (_legSlides) { const p = vehicleState.position, v = vehicleState.velocity; return _legSlides.gate({ x: p.x, z: p.z, vx: v.x, vz: v.z }, rockslides) }
  const ms = missionSystem, m = ms?.state === 'running' ? ms.mission : null
  return storySlideGate(rockslides.lines, rockslides.fired, m?.line ?? null, m?.distance, () => ms.routeRemaining())
}

// ── FEAT-96: the strapped load — a freight job's, or the debug "Load Cargo" pick ─────────────
// One load at a time; loading another replaces it. The load is placed AT REST where strapPose
// (debris.js) says, and welded to the chassis at once — so its mass and inertia ride
// the truck through the joint, exactly as a loose body's would through contact. Pinned (outside
// DEBRIS_CAP) and noDamage, as FEAT-88's bundles are. The weld dies with its body (Box3D), so
// removing the body is the whole teardown — "Clear Debris" included.
// _freight is declared above the physics engine's await (BUG-318): the menu's buttons can call _hideMainMenu before then.
const _fP = new THREE.Vector3(), _fV = new THREE.Vector3()
// FEAT-97: a debug pick is health-tracked when only fragile things use that load (the large crate is
// freight too, so a debug crate stays freight).
const _DEBUG_FRAGILE = Object.fromEntries(THINGS
  .filter(t => t.family === 'fragile' && !THINGS.some(f => f.family === 'freight' && f.load === t.load))
  .map(t => [t.load, t]))
async function _loadFreight (key, massKg, mission = null, health = null) {
  const bed = DEFAULT_VEHICLE_MODEL.bed, row = FREIGHT[key]
  const kind = `freight:${key}`
  if (bed && row) await debrisSystem.load(kind, { model: row.model, massKg: row.massKg, friction: 0.6, restitution: 0.1, box: true })
  if (_freight) { debrisSystem.remove([_freight.body]); _freight = null }   // after the await: a second pick mid-load still leaves one load
  if (!bed || !row) return
  const e = debrisSystem.halfExtents(kind)
  // A `floorSeated` model (the angled plywood) already stands on the wheelhouses in its own geometry: width 0
  // keeps strapPose from lifting it onto them a second time.
  const pose = strapPose(bed, e, PROP_MODELS[row.model].floorSeated ? 0 : (PROP_MODELS[row.model].collision?.size?.[0] ?? 2 * e.x) / 2)
  const { v, q, w } = _bedPoint(pose)
  // FEAT-97: a fragile load carries its condition. A re-strap hands the same tracker back — a reseat
  // never repairs the cargo.
  const fragile = mission ? mission.fragile : _DEBUG_FRAGILE[key]
  const body = debrisSystem.spawn(kind, { x: _fP.x, y: _fP.y, z: _fP.z }, v,
    { spin: { x: w.x, y: w.y, z: w.z }, quaternion: { x: q.x, y: q.y, z: q.z, w: q.w }, pinned: true, noDamage: true, massKg,
      ownMaterials: !!fragile })
  const joint = physicsEngine.createWeldJoint(vehicleChassis, body, _fP)
  _freight = { body, joint, key, massKg, mission, blink: 0, sound: fragile?.sound ?? null,
               ring: fragile?.sound === 'piano' ? makePianoRing(fragile) : null,   // DEC-820
               knock: makeKnock(),
               health: fragile ? (health ?? makeFragile(fragile, mission?.fragileRed ?? 0)) : null }
}
/**
 * Body-local bed point `pose` → world, in _fP; returns the bed's own velocity there (v + ω × r) and
 * the truck's attitude and spin, for a body that must start AT REST relative to the bed.
 */
function _bedPoint (pose) {
  // vehicleState is the authoritative pose (physics.js Step 1.5); push it so a weld's frames are
  // taken against where the truck IS, not the last step's pose (matters straight after a reseat).
  physicsEngine.setTransform(vehicleChassis, vehicleState.position, vehicleState.quaternion)
  _fP.set(pose.x, pose.y, pose.z).applyQuaternion(vehicleState.quaternion).add(vehicleState.position)
  _fV.copy(_fP).sub(vehicleState.position)
  _fV.crossVectors(vehicleState.angularVelocity, _fV).add(vehicleState.velocity)
  return { v: { x: _fV.x, y: _fV.y, z: _fV.z }, q: vehicleState.quaternion, w: vehicleState.angularVelocity }
}

// ── The loose bed load — ONE unwelded body (data/offers.js `loose`: the stranded motorist's tire) ──
// Dropped at accept where strapPose puts a load (centered, against the front wall, between the
// wheelhouses), 1 cm above the ribs so it settles rather than starts in contact. Nothing holds it:
// it slides, bounces and can fall out. Pinned and noDamage like FEAT-88's bundles. Pay never reads it.
const LOOSE_SETTLE_GAP = 0.01   // m
const LOOSE_LOST_S = 1.0        // s out of the bed well before the load counts as OUT — a bump that lifts it is not
let _loose = null   // { body, kind, massKg, mission, outSince } — or null

/**
 * Out of the bed, the job cannot hand over until it is back (FEAT-144, owner 2026-11-03: "job cant finish
 * till you fetch" — reversing 10-22's fail). mission.js reads `cargoOut`; the deadline still runs.
 */
function _looseStep () {
  const L = _loose
  if (!L?.mission) return
  if (_inBed(L.body)) { L.outSince = null; L.mission.cargoOut = false; return }
  L.outSince ??= simTime
  L.mission.cargoOut = simTime - L.outSince >= LOOSE_LOST_S
}
function _loadLoose (kind, massKg, mission) {
  if (_loose) { debrisSystem.remove([_loose.body]); _loose = null }
  const bed = DEFAULT_VEHICLE_MODEL.bed, e = debrisSystem.halfExtents(kind)
  if (!bed || !e) return   // no open bed, or the model is still loading (it loads at boot)
  const pose = strapPose(bed, e)
  pose.y += LOOSE_SETTLE_GAP
  const { v, q, w } = _bedPoint(pose)
  const body = debrisSystem.spawn(kind, { x: _fP.x, y: _fP.y, z: _fP.z }, v,
    { spin: { x: w.x, y: w.y, z: w.z }, quaternion: { x: q.x, y: q.y, z: q.z, w: q.w }, pinned: true, noDamage: true, massKg })
  _loose = { body, kind, massKg, mission }
}

// A seat (R, teleport, reseed, region re-fit) moves the truck in one jump; a weld to the load left
// behind would yank them together across it. Re-strap the same load on the new pose instead — and
// put the loose load back in the bed, where a reset means it to be. Not one already out of it: that
// one is fetched (FEAT-144, 5 min), and a reset must not be the free way to fetch it. Haul bundles the same: each one in
// the bed keeps its place there, read first because _bedPoint moves the chassis to the new pose.
function _restrapFreight () {
  const aboard = _haul ? _haul.handles.filter(_inBed).map(h => ({ h, at: _bedLocalPose(h) })) : []
  if (_freight) void _loadFreight(_freight.key, _freight.massKg, _freight.mission, _freight.health)
  if (_loose && !_loose.mission?.cargoOut) _loadLoose(_loose.kind, _loose.massKg, _loose.mission)
  for (const { h, at } of aboard) {
    const { v, q, w } = _bedPoint({ x: at.p[0], y: at.p[1], z: at.p[2] })
    physicsEngine.setTransform(h, _fP, _haulQd.fromArray(at.q).premultiply(q))
    physicsEngine.setVelocity(h, v, w)
    physicsEngine.wake(h)
  }
}

// ── FEAT-144: loose bed cargo that fell out — fetched, not lost ─────────────────────────────────
// Owner, 2026-11-03: "5 mins per piece … need to be parked within a couple meters … job cant finish till
// you fetch … loose cargo only … f143: yes". One button for both this and FEAT-143's pick-up (D-pad ↓ / G),
// one reach (REACH_M from the truck's outline): a lost piece in reach goes first, lifted above the bed to
// drop back in, RELOAD_MIN on the clock (the job's too); else the nearest dropped item, into the inventory.
// Strapped freight is never here: it is welded, it cannot fall out.
const RELOAD_MIN = 5          // game minutes per piece (owner, 2026-11-03)
const RELOAD_DROP_M = 0.5     // m above the bed rail the piece is let go — "teleported above the bed and falls back in"
const LOST_ON_M = 60, LOST_OFF_M = 120   // a lost piece leaves the world past OFF, comes back within ON (the ornaments' numbers)
const _frozen = new Set()     // lost pieces out of the world while far: no ground streams under them

/** The live loose bed pieces — every haul bundle and the motorist's tire — in or out of the bed. */
const _loosePieces = () => [...(_haul?.handles ?? []), ...(_loose ? [_loose.body] : [])]

/** The truck's plan footprint for world-items' planGap: unit forward, nose and tail off the CG, half width. */
function _truckFootprint () {
  const bed = DEFAULT_VEHICLE_MODEL.bed, rear = bed?.gateZ ?? RANGER_PARAMS.bodyLength / 2
  _giF.set(0, 0, -1).applyQuaternion(vehicleState.quaternion).setY(0).normalize()
  return { fx: _giF.x, fz: _giF.z, front: RANGER_PARAMS.bodyLength - rear, rear, half: RANGER_PARAMS.bodyWidth / 2 }
}

/** The 10 Hz poll: a lost piece far off is taken out of the world, so streamed-out ground cannot drop it. */
function _freezeLostCargo () {
  const p = vehicleState.position, live = _loosePieces()
  for (const h of _frozen) if (!live.includes(h)) _frozen.delete(h)
  for (const h of live) {
    physicsEngine.getTransform(h, _giP, _giQ)
    const d = Math.hypot(_giP.x - p.x, _giP.z - p.z)
    if (!_frozen.has(h) && d > LOST_OFF_M) { physicsEngine.setEnabled(h, false); _frozen.add(h) }
    else if (_frozen.has(h) && d < LOST_ON_M) { physicsEngine.setEnabled(h, true); _frozen.delete(h) }
  }
}

/** D-pad ↓ / G, parked: put the nearest lost piece in reach back in the bed, else pick up the nearest item. */
function _pickUpNear () {
  if (menuStage.isActive() || damageScreen.blocked) return
  if (!vehicleState.parked) { hintPark(); return }
  const fp = _truckFootprint(), p = vehicleState.position
  let best = null, bestD = REACH_M
  for (const h of missionSystem?.state === 'loading' ? [] : _loosePieces()) {   // not a bundle still dropping in
    if (_inBed(h)) continue
    physicsEngine.getTransform(h, _giP, _giQ)
    const d = planGap(_giP, p.x, p.z, fp)
    if (d <= bestD) { best = h; bestD = d }
  }
  if (best == null) { const g = _groundNearby()[0]; if (g) _pickUpGround(g.it); return }
  const bed = DEFAULT_VEHICLE_MODEL.bed
  const { v, q, w } = _bedPoint({ x: 0, y: bed.railY + RELOAD_DROP_M, z: (bed.frontZ + bed.tailZ) / 2 })
  physicsEngine.setTransform(best, _fP, q)
  physicsEngine.setVelocity(best, v, w)
  physicsEngine.wake(best)
  daySystem.advanceMinutes(RELOAD_MIN)
}

// ── FEAT-97: the fragile load's shocks ───────────────────────────────────────────────────────
// Per fixed step: the load's own Δv across the step ÷ the step is the g it feels (src/fragile.js
// feltG, BUG-166). _fragilePre snapshots its velocity just before stepPhysics, so a teleport or
// re-strap between steps is never read as a shock. A banked hit plays the load's sound and blinks it red, both scaled by what the
// hit cost. The HUD shows the condition and the felt g (FEAT-139, reversing FEAT-97's no-number rule;
// SM-INV-10 is about parts). At zero the job has FAILED: it pays nothing and
// can no longer be delivered, and "clean up cargo" (+1 h) is the only way out of it.
const FRAGILE_BLINK_S = 0.3   // s for a full-strength blink to fade out
const _fv0 = { x: 0, y: 0, z: 0 }, _fv1 = { x: 0, y: 0, z: 0 }, _fw = { x: 0, y: 0, z: 0 }
function _fragilePre () {
  if (_freight?.health) physicsEngine.getVelocity(_freight.body, _fv0, _fw)
}
function _fragileStep () {
  const f = _freight
  if (!f?.health || f.health.health <= 0) return
  physicsEngine.getVelocity(f.body, _fv1, _fw)
  const g = feltG(_fv0, _fv1, PHYSICS_DT)
  f.gPeak = Math.max(f.gPeak ?? 0, g)   // FEAT-139: the g bar reads the peak since its last frame
  const note = f.ring?.step(g)
  if (note) playPianoHit(note)
  const ev = f.health.step(g)
  const k = f.knock.step(PHYSICS_DT, ev, f.health.health, vehicleState.velocity.length(), vehicleState.wheelDebug.every(w => !(w.fn > 0)))
  if (k && f.mission) {   // FEAT-400: the blow that cost it, said as it happens; the worst one is kept for the result card
    _say(knockLine(f.mission.phrase, k))
    const w = f.mission.worstKnock
    if (!w || k.from - k.to > w.from - w.to) f.mission.worstKnock = k
  }
  if (!ev) return
  if (!f.ring) playCargoHit(f.sound, ev.cost)
  f.blink = Math.max(f.blink, Math.min(1, 0.4 + 2 * ev.cost))
  if (f.health.health <= 0 && f.mission) { f.mission.failed = true; _disarmJobCancel() }
}
/**
 * FEAT-139: the fragile load's two bars, per frame (owner, 2026-10-23). DAMAGE is the felt g (logarithmic, FEAT-237): it
 * holds the step peak and falls back with JG_FALL_S, so a one-step landing spike stays readable. Its
 * scale runs to JG_TOP × the load's break g. The marks are where ONE hit costs 1 % of health and
 * 100 % (the break): fragile.js shockCost is ((g − floor)/(break − floor))², so 1 % sits a tenth of
 * the way from floor to break. The fill goes amber above the floor (any cost) and red at the break.
 * HEALTH is the condition, full green → empty red, with its percent under it — floored, so "83%" is
 * never shown for a load at 82.9 % that is under an 83 % line. DEC-823: under it, what the damage has docked so far and the
 * NEXT dock line, which is also the mark on the bar. Shown from accept to the end of a fragile
 * job. (The posted reward sits in the promise lines under it since R-17.)
 */
const JG_FALL_S = 0.4, JG_TOP = 1.2
// R-32 (owner, 2026-10-24): a hit past the 1 % line LATCHES the bar at its peak for JG_HOLD_S (1 s) before it
// falls — a shock is over in a frame or two, and a bar that only ever decayed never showed how hard it hit.
const JG_HOLD_S = 1   // owner, 2026-10-24: "latch for 1s instead"
let _jgEls = null, _jgShown = 0, _jgBand = '', _jgKey = null, _jgHoldUntil = 0, _jgFloor = 0, _jgLines = null, _jgDock = -1
function _updateFragileG (dt) {
  if (!_jgEls) {
    const root = document.getElementById('job-g')
    if (!root) return
    _jgEls = { root, fill: root.querySelector('.jg-fill'), floor: root.querySelector('.jg-floor'), ten: root.querySelector('.jg-ten'), brk: root.querySelector('.jg-break'),
               health: root.querySelector('.jg-health'), val: root.querySelector('.jg-val'), dock: root.querySelector('.jg-dock'), next: root.querySelector('.jg-next') }
  }
  const f = _freight, m = missionSystem
  // From ACCEPT, not the start ring (owner, 2026-10-23): the load is strapped in and counting shocks
  // the moment the job is taken (_loadFreight at accept, _fragileStep ungated), so the bars show it.
  const fr = f?.health && f.mission && f.mission === m.mission && m.isOnJob() && !m.mission.expired ? f.mission.fragile : null
  if (!fr) {
    if (_jgKey) { _jgEls.root.classList.remove('on'); _jgKey = null; _jgShown = 0 }
    return
  }
  const top = fr.breakG * JG_TOP
  if (_jgKey !== f.mission) {
    _jgKey = f.mission; _jgLines = missionDockLines(f.mission); _jgDock = -1
    _jgEls.root.classList.add('on')
    _jgFloor = onePctG(fr)   // the tier's 1 % mark (fragile.js)
    // FEAT-237: a logarithmic meter (fragile.js meterPos) — ticks at 1 % / 10 % / 100 % damage
    // DEC-568: the marks and fills are custom properties (index.html #job-g): the same nodes read as a tall bar in free roam and a flat track in Roamer
    _jgEls.floor.style.setProperty('--jg-pos', meterPos(_jgFloor, top))
    _jgEls.ten.style.setProperty('--jg-pos', meterPos(tenPctG(fr), top))
    _jgEls.brk.style.setProperty('--jg-pos', meterPos(fr.breakG, top))
    // The posted reward moved to the promise lines (R-17): it floated bare here and was unreadable
    // against the sky (owner, 2026-10-24).
  }
  const peak = f.gPeak ?? 0, now = performance.now() / 1000
  f.gPeak = 0
  if (peak >= _jgShown) { _jgShown = peak; if (peak > _jgFloor) _jgHoldUntil = now + JG_HOLD_S }
  else if (now >= _jgHoldUntil) _jgShown *= Math.exp(-dt / JG_FALL_S)
  _jgEls.fill.style.setProperty('--jg-v', meterPos(_jgShown, top))
  const band = _jgShown >= fr.breakG ? 'bad' : _jgShown > fr.shockFloorG ? 'warn' : ''
  if (band !== _jgBand) { _jgBand = band; _jgEls.fill.dataset.band = band }
  const h = f.health.health
  _jgEls.health.style.setProperty('--jg-v', h)
  _jgEls.health.style.setProperty('--jg-h', Math.round(h * 100))
  const pct = `${Math.floor(h * 100)}%`
  if (_jgEls.val.textContent !== pct) _jgEls.val.textContent = pct
  const d = dockAt(h, _jgLines)
  if (d.pct !== _jgDock) {   // DEC-823: a line crossed (or the job just taken): the words, the mark, and one pop
    _jgDock = d.pct
    _jgEls.next.classList.remove('jg-hit')
    if (d.pct) { void _jgEls.next.offsetWidth; _jgEls.next.classList.add('jg-hit') }   // restart the CSS animation
    _jgEls.next.textContent = [d.pct && `−${d.pct}% pay`, d.next && `${d.pct ? 'next cut' : 'pay drops'} below ${Math.round(d.next * 100)}%`].filter(Boolean).join(' · ')
    _jgEls.dock.style.display = d.next ? '' : 'none'
    _jgEls.dock.style.setProperty('--jg-pos', d.next ?? 0)
  }
}
function _fragileBlink (dt) {
  if (!(_freight?.blink > 0)) return
  _freight.blink = Math.max(0, _freight.blink - dt / FRAGILE_BLINK_S)
  debrisSystem.blink(_freight.body, _freight.blink)
}
// Road ribbon/pad/bore trimesh colliders — attached to roadMeshSystem at its creation sites
// below (boot + seed rebuild). The terrain heightfields mirror the CARVED mesh, which sits
// roadClearanceMargin BELOW the asphalt; without this mirror debris fell through the road.
const roadPhysics = new RoadPhysics(physicsEngine, CHUNK_SIZE)
// POI marker solids for the chassis — rebuilt with the markers (_rebuildPoiMarkers).
const poiPhysics = new PoiPhysics(physicsEngine)
const drivePhysics = new RoadPhysics(physicsEngine, CHUNK_SIZE)   // FEAT-302: the gravel driveways, rebuilt with the markers
// Prop hard colliders (tree trunks, logs, rocks, boulders) as engine statics — the chassis'
// rigid tree contact ("squishy trees" fix, 2026-08-15). Attached at every PropSystem creation.
const propPhysics = new PropPhysics(physicsEngine, FLORA_PARAMS)
window.__propPhysics = propPhysics             // dev handle — prop-debug radius sliders resyncAll()
// Collider wireframes (debug overlay) — replaces the retired orange probe spheres. Backtick
// toggles it; the debug panel mirrors it. Two-tone X-ray over the models, never hiding them.
const physicsWireframes = new PhysicsWireframes(physicsEngine, scene)
const _debrisPose = (h) => debrisSystem.meshOf(h)   // BUG-101: debris wireframes sit on their drawn (interpolated) mesh
window.__physWireframes = physicsWireframes    // dev handle — debug.js checkbox targets it
window.__physicsEngine = physicsEngine         // dev handle (counters in the HUD / console)
window.__syncChassisMass = () => syncChassisMass(physicsEngine, vehicleChassis, RANGER_PARAMS)   // the parts onChange (it can fire before the chassis exists)
window.__vs = vehicleState                    // dev handle — read live vehicle state from the console / CDP probes
window.__roadSys = () => roadSystem           // dev handle — the LIVE RoadSystem instance (getter: play swaps instances on seed regen); __road() below is the stats view
autoDrive.attach({   // FEAT-293: the driving AI drives the live network from where the truck is
  road: () => roadSystem, region: () => storySystem?.region() ?? null, params: RANGER_PARAMS, vs: vehicleState, seed: () => worldSeed,
  flat: () => damageModel.flat.some(Boolean), teleport: (x, z, h) => teleportToGround(x, z, h, 0.5, true),
})
window.__autoDrive = autoDrive   // dev handle — the smoke's toggle and hand-back step

// FEAT-33: is the starter motor actually turning? Not the same as state === 'cranking' — the key
// stays at START while it is held, so an over-crank against an already-running engine still has the
// starter engaged. Drives the crank audio level. (The cluster needs no equivalent: it draws the key
// at the START detent under exactly this condition, so the picture already says it.)
const _starterEngaged = (ign) => !!ign && (ign.state === 'cranking' || ign.startHeld)
window.__debris = debrisSystem                 // dev handle — debug.js projectile selector + clear button
perfMark('init: physics engine ready')

// Phase 8 (D-05 / D-07): RoadSystem — instantiated after scene exists.
// RoadSystem is pure-function-of-(worldSeed, coords, params) — the tile cache is memoization
// only; same seed always produces the same roads.
roadSystem = new RoadSystem(worldSeed, RANGER_PARAMS)
_builtWorldKey = _worldKey(worldSeed)
// Stream the road network at roughly the terrain view radius.
// PERF (Tier 1): road stream radius ~matches the terrain ring (5×5 chunks ≈ 160–226 m), not 640 m.
// Routing/slicing cost scales with this area; 640 m routed ~16× the terrain footprint. 320 m covers
// the visible terrain ring with margin while cutting cold-stream + per-crossing re-stream cost.
roadSystem.setRadius(320)

// ── FEAT-46: story-mode POIs — orange marker cubes on their own lay-by pads ─────────────────
// Story mode only. The pads are handed to the RoadSystem carve AFTER the region is routed and
// frozen (story.js's onRegionLive), which is what keeps the ratified rule — POIs never influence
// routing determinism — structural: free roam never calls build(), so it never sets a pad, and the
// same seed produces the same roads, the same surface and the same par in both modes.
//
// POI knobs live in POI_PARAMS, deliberately NOT in RANGER_PARAMS: a poi* key landing in that
// object would re-route the whole world every time a marker's size changed.
const poiSystem = new PoiSystem({
  getRoad:    () => roadSystem,
  getWater:   () => waterSystem,
  getTerrain: () => terrainSystem,
  getSeed:    () => worldSeed,
  getParams:  () => RANGER_PARAMS,
})

// FEAT-45: dispersed-camping zones. Same isolation + same params discipline as the POI layer above
// (CAMP_PARAMS is outside RANGER_PARAMS for the same re-route reason), and the same story-only
// lifecycle: built from the story deps when the region goes live, cleared on exit, so free roam
// never has a zone and pays nothing. Zones are pure f(seed, macro cell) — they read nothing from
// the world, so unlike POIs there is no carve or re-bake to trigger here.
const campSystem = new CampSystem({
  getRoad:    () => roadSystem,
  getSeed:    () => worldSeed,
  getParams:  () => RANGER_PARAMS,
  getTerrain: () => terrainSystem,
  getWater:   () => waterSystem,
  treesNear:  (x, z, r) => _treesNear(x, z, r),
  getReachM:  () => inventorySystem.reachM(),   // FEAT-182: the equipped pack sets the night's tether
})

// FEAT-45: the SHADE score's tree source. Deliberately NOT the live PropSystem — the streamer is a
// window artifact (chunks come and go with the camera), and a campsite score that changed with what
// happened to be resident would not be a property of the site. scatterTreePositions replays the
// chunk's own first scatter pass read-only, so the trees counted are exactly the trees standing
// there, from any window, forever.
//
// Memoized per chunk because that replay is ~40 sampler chains (a couple of ms): the grading poll
// runs at 10 Hz and a camp hunt walks the same two or three chunks for minutes. The cache is keyed
// by seed so a reseed cannot serve another world's forest.
const _treeChunkCache = new Map()   // `${seed}:${cx},${cz}` → [{x,z}, …]
function _chunkTrees (cx, cz) {
  const key = `${worldSeed}:${cx},${cz}`
  let list = _treeChunkCache.get(key)
  if (list) return list
  if (_treeChunkCache.size > 64) _treeChunkCache.clear()   // a camp hunt touches a handful
  list = scatterTreePositions(cx, cz, worldSeed, makePropSamplers(), FLORA_PARAMS)
  _treeChunkCache.set(key, list)
  return list
}
function _treesNear (x, z, r) {
  const S = FLORA_PARAMS.chunkSize
  const c0x = Math.floor((x - r) / S), c1x = Math.floor((x + r) / S)
  const c0z = Math.floor((z - r) / S), c1z = Math.floor((z + r) / S)
  const r2 = r * r
  let n = 0
  for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) {
    for (const t of _chunkTrees(cx, cz)) {
      const dx = t.x - x, dz = t.z - z
      if (dx * dx + dz * dz <= r2) n++
    }
  }
  return n
}

const _poiGroup = new THREE.Group()
_poiGroup.name = 'poi-markers'
scene.add(_poiGroup)
// Placeholder art (FEAT-43's word): an orange cube standing on the pad. Emissive so it reads at
// distance under the sky's ACES tone mapping without needing its own light.
const _poiCubeGeo = new THREE.BoxGeometry(POI_PARAMS.poiCubeSize, POI_PARAMS.poiCubeSize, POI_PARAMS.poiCubeSize)
const _poiCubeMat = new THREE.MeshStandardMaterial({ color: 0xff7a18, emissive: 0x3a1a00, roughness: 0.55 })

// The INTERACTION curtain (owner, 2026-08-02): a translucent orange curtain standing round the POI's parking spot,
// so the spot where parking actually opens the offer is something you can see and aim at rather than a radius you
// discover by trial. FEAT-318 (DEC-474): it is always a box now, never a circle: the model's PARK box, else the
// shoulder strip in front of the pad (poi.js _shoulderStrip). Drawn on every marker out to the drawn terrain
// (poiRingShowR); it is part of what a POI looks like, not a UI state.
//
// Deliberately dumb geometry: an open-ended unit cylinder (a box for the spots: _parkBoxGeo), scaled and sunk into the
// ground so undulating terrain can never open a gap under it. depthWrite off + DoubleSide so it
// reads as a light curtain from both approaches instead of a solid bucket. Lit like the world round it
// (see _ringMat), so the headlights pick it out at night.
const _POI_RING_H = 4.0        // m — curtain height
const _POI_RING_SINK = 1.5     // m — how far the base is buried (terrain slop, not decoration)
// How close you must be for a haul drop mark to light up (FEAT-60, owner 2026-08-05): past the pad and
// past braking distance at road speed. POI rings and pump zones no longer use it — they burn out to
// the drawn terrain (poiRingShowR, owner 2026-11-03).
const POI_RING_SHOW_R = 50     // m
// The drawn terrain's radius + one chunk, the same reach as the water sync: a ring is lit wherever the
// ground under it is drawn (owner, 2026-11-03: "POI rings should render at draw distance so they're
// always illuminated" — reverses FEAT-60's 50 m near-field).
const poiRingShowR = () => ((terrainSystem?._ringRadius ?? 2) + 1) * 64

/** Vertical alpha ramp: solid at the base, gone by the top. alphaMap reads the GREEN channel. */
function _ringAlphaTex () {
  const N = 64
  const data = new Uint8Array(N * 4)
  for (let i = 0; i < N; i++) {
    const v = i / (N - 1)                            // 0 at the base of the cylinder
    const a = v < 0.45 ? 1 : 1 - (v - 0.45) / 0.55   // hold, then fade out
    const b = Math.round(255 * Math.max(0, a))
    data[i * 4] = b; data[i * 4 + 1] = b; data[i * 4 + 2] = b; data[i * 4 + 3] = 255
  }
  const tex = new THREE.DataTexture(data, 1, N, THREE.RGBAFormat)
  tex.needsUpdate = true
  return tex
}
// Unit cylinder + one alpha ramp, shared by BOTH rings — the interaction ring and the start-zone
// ring are the same object in two colors at two radii, which is what makes the swap below read as
// one ring changing meaning rather than two unrelated overlays.
const _ringGeo = new THREE.CylinderGeometry(1, 1, 1, 48, 1, true)
const _ringAlpha = _ringAlphaTex()
// FEAT-180 (owner 11-07, 3a: "dimmed with the light, like everything else") and the lighting redesign (owner:
// "POI halos should be lit by the headlights, like the props behind them are"): a Lambert surface, so the sun,
// the sky and the headlight spots light it as they light the props. A thin curtain also glows with the daylight
// coming through it from the far side; that is its emissive, set each frame from the same daylight measure the
// unlit particles use (see the particle-light block), so it is the authored signal color at noon and gone at night.
const _ringMats = []
const RING_GLOW = 0.5   // the curtain's through-light at noon, × its color
const _ringMat = (color, opacity = 0.28) => {
  // FEAT-415: patchCurtain draws the wall as strands (wind-trail.js).
  const m = patchCurtain(new THREE.MeshLambertMaterial({
    color, emissive: color, transparent: true, opacity, side: THREE.DoubleSide,
    depthWrite: false, alphaMap: _ringAlpha,
  }))
  _ringMats.push(m)
  return m
}
const _poiRingMat = _ringMat(0xff7a18)     // orange — park here to be offered a job
const _pumpZoneMat = _ringMat(0x4fc8ff)    // FEAT-50: blue — pull alongside and park to use the pump
const _pumpZoneMarks = []                  // the pump zones' curtains (two per island), rebuilt with the markers
// ASSET-74: the same curtain round a PARK box instead of a circle — the ring with four sides (FEAT-318: every POI's). A unit
// square (side 1, open top and bottom): 4 radial segments started at 45°, at radius √½. Shares the
// ring's material and alpha ramp, so it reads as the same signal in a different shape.
const _parkBoxGeo = new THREE.CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1, true, Math.PI / 4)
const PARK_SLACK = 0.3         // m the park box grows by for the trigger — a truck half a wheel over the line still counts
// The STAGING ring (owner, 2026-08-02): taking the job swaps the marker's orange spot for the
// green start threshold. One ring at a time, and its color is the state — orange means "this is
// where you stop", green means "this is where the clock starts". Same material and style, a 25 m
// circle (START_ZONE_R), taller in proportion so it still reads as a wall rather than a puddle.
const _stageRingMat = _ringMat(0x3ddc6b)   // green — cross this and you're running
const _STAGE_RING_H = 8.0      // m
const _STAGE_RING_SINK = 3.0   // m
// FEAT-61 delivery target: the same ring at the customer's radius (POI_PARAMS.poiHouseTargetR, the SCORED
// circle: scoring reads continuous distance from the center POINT, owner 2026-08-05), plus a center mark.
//
// Low, but not a kerb: _POI_RING_H's 4 m curtain at a 10 m radius reads as a wall you park inside,
// and the same proportions at 3 m would be a chimney you cannot see your own throw land in. The
// first pass went the other way and made it a 1.2 m curb, which was too easy to blow straight past
// at speed — DOUBLED to 2.4 m (owner, 2026-08-15). At 3 m radius that is still something you look
// down into, just tall enough to break the horizon line from a moving truck.
// FEAT-276 (DEC-414, owner 2026-11-17): "change the paper halo to green. leave the center white", and the centre
// is a SPIKE marking the bullseye, "about .5m smaller dia but slightly taller" than the old 1 m × 0.5 m pip:
// 0.5 m across, 3 m tall (1 m until the owner's 2026-11-19 look: "the spike should be even taller"). The green is UI-STYLE's --money (#8ce99a, "a hit, good news"); the centre stays paper
// white, the one ink that never occurs in the landscape (owner, 2026-08-15).
const _targetRingMat = _ringMat(0x8ce99a, 0.52)
const _targetPipMat = _ringMat(0xffffff, 0.52)
const _TARGET_RING_H = 2.4      // m
const _TARGET_RING_SINK = 0.5   // m
const _TARGET_PIP_H = 3.0       // m — the spike, 2.5 m above ground: 0.6 m over the ring's top (owner, 2026-11-19: "even taller"; was 1.0)
const _TARGET_PIP_R = 0.25      // m — 0.5 m across
let _stageRing = null
// poi.id → its orange ring, so the accepted marker's ring can step aside for the green one while
// every OTHER marker in the region keeps its own.
const _poiRings = new Map()
// poi.id → its marker (model group or cube), so ONE marker can be hidden — the stranded motorist's
// car shows only while it has work (FEAT-102, see _updatePoiPresence).
const _poiMeshes = new Map()
// customer.id → [ring, pip]. FEAT-61: a delivery target is only lit when it is ON your route and
// still owed a paper — see _updateCustomerRings.
const _customerRings = new Map()
const _figures = []   // DEC-836: the people at the POIs (q.people), rebuilt with the markers; a row is _figure()'s
const _ornaments = []   // FEAT-149: [{ kind, mesh, lift, body }] — knockable yard ornaments, rebuilt with the markers
// FEAT-278: world clutter goes in after the loading screen, nearest the truck first, inside the PERF-33 streaming budget
// (src/clutter.js). Its own ceiling per frame: a yard piece is one clone, ~0.1–0.3 ms.
const _clutter = new ClutterQueue()
const CLUTTER_MS = 1
// FEAT-72 (DEC-501): the region's road signs, placed once at go-live (src/road-signs.js) and streamed in with the yards.
// Knocked like the lawn furniture (_ornaments): "it stands again when its patch re-streams" (DEC-473's path).
// DEC-837: and the roadside clusters (src/roadside.js; their rows carry `roadside`).
let _roadSigns = []
window.__roadSigns = () => _roadSigns   // dev handle — test/dec837-shots.mjs finds the clusters
// FEAT-72 (DEC-512, owner: "dont glow at night unless illuminated by the headlights … real signs have retroreflectors").
// A sign face is RETROREFLECTIVE sheeting, which sends light back toward its source. Two terms, both honest:
//  • by day the open sky lights the face whichever side the sun is on: an emissive of SIGN_SKY × its own paint, scaled
//    each frame by the same daylight measure as the rings' curtain, so it is gone at night (the back-lit fix, round 1);
//  • the spot lamps' light on the face (cone, distance, beam cookie and shadow already applied by three.js), weighted by
//    how nearly the camera looks along that lamp's beam (cos^8: half at ~24°), comes back as the face's own paint at up
//    to full brightness: paint × (1 − e^(−SIGN_RETRO × light)), so high beams make it bright, never white. The truck's
//    headlights sit just under the driver's eye, so they make the sign vivid; no other light does.
const SIGN_SKY = 0.35, SIGN_RETRO = 6   // [DEFAULT] SIGN_RETRO: tuned on the night shots (wip/feat-72)
const _signFaceMats = new Set()
const _RETRO_SPOT = (() => {   // three's lights chunk with one line before the SPOT loop's RE_Direct
  const ch = THREE.ShaderChunk.lights_fragment_begin, i = ch.indexOf('#if ( NUM_SPOT_LIGHTS > 0 )')
  return ch.slice(0, i) + ch.slice(i).replace('RE_Direct(', 'signRetro += directLight.color * saturate( dot( geometryNormal, directLight.direction ) )'
    + ' * pow( saturate( dot( geometryViewDir, directLight.direction ) ), 8.0 );\n\t\tRE_Direct(')
})()
function _retroSignFace (m) {
  if (m.userData.retro) return
  m.userData.retro = true
  m.emissiveMap = m.map; m.emissive.setRGB(1, 1, 1); m.emissiveIntensity = 0
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'void main() {\n\tvec3 signRetro = vec3( 0.0 );')
      .replace('#include <lights_fragment_begin>', _RETRO_SPOT)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n\treflectedLight.directDiffuse += diffuseColor.rgb * ( 1.0 - exp( -signRetro * ${SIGN_RETRO.toFixed(1)} ) );`)
  }
  m.needsUpdate = true
  _signFaceMats.add(m)
}
// BUG-164: one Group per POI holding its model (or cube) and its yard, culled as a unit past the drawn terrain
// (_updateMissionRings). Before this every building in the region drew at any range: past the terrain edge it hung
// in the sky as a fog-colored silhouette, and the far ones cost ~28 draw calls and ~15 ms/s of render() CPU.
const _poiYards = []
// FEAT-302 (DEC-498 "the driveway ribbon should be a physics surface"; DEC-517 gravel, as built): a ribbon 2 cm over the
// carved ground (road.js _poiPadCarve, road-carve.js driveRibbon) in the terrain's OWN gravel, what a fully cut bench and
// the road's shoulder wear (the terrain shader with the cut color and aSurf rock + engineered, as the bore floor,
// BUG-112), and the SAME vertices are its collider.
const _driveCut = _hexLin(RANGER_PARAMS.terrainCutoutColor ?? 0x757066)
const _driveGeos = []

/**
 * Rebuild the markers + interaction rings (cheap: a handful of each per region).
 *
 * FEAT-60: a POI whose roster slot names a model (or a model POOL — the five residences draw
 * from every 'residence'-tagged asset) gets the model; everything else keeps the orange cube.
 * The cube is not an unfinished job — it is the honest placeholder for a type nobody has modeled
 * yet, and the auto shops, the food vendor and the stores are all still cube.
 */
function _rebuildPoiMarkers () {
  for (const o of _ornaments) if (o.body != null) debrisSystem.remove([o.body])   // FEAT-149
  _ornaments.length = 0
  _poiYards.length = 0
  _poiGroup.clear()   // geometry + material are shared singletons — nothing per-cube to dispose
  for (const g of _driveGeos) g.dispose()   // FEAT-302: per-driveway geometry
  _driveGeos.length = 0
  drivePhysics.clear()
  _poiRings.clear()
  _poiMeshes.clear()
  _figures.length = 0
  _homeLamps.clear(); _shopLampMats.clear(); _shopLampsOn = null
  for (const { mesh } of _dropMarks.values()) mesh.geometry.dispose()   // per-mark geometry, not shared
  _dropMarks.clear()
  _customerRings.clear()
  _pumpZoneMarks.length = 0
  _clutter.reset()
  const clutterKeys = new Set()
  const half = POI_PARAMS.poiCubeSize * 0.5
  for (const q of poiSystem.list()) {
    const yard = new THREE.Group()
    yard.userData.x = q.x; yard.userData.z = q.z
    _poiGroup.add(yard)
    _poiYards.push(yard)
    if (q.modelKey) {
      // receiveShadow too: a building is big enough to catch its neighbors' shadows and its own,
      // unlike the small thrown mission items FEAT-59's cast-only default was written for.
      const m = spawnModel(q.modelKey, { castShadow: true, receiveShadow: true, variant: q.modelVariant,
        onReady: (inst) => { _wirePoiLamps(q, inst); pumpFaces.attach(q.modelKey, inst) } })   // lamps first: the face clones a lit material
      // pad records are base-seated, and so are the models. modelX/Z, not the pad centre: a model
      // may be `seat`ed toward the back of the pad to leave its yard on the road side (FEAT-71).
      m.position.set(q.modelX, q.baseY, q.modelZ)   // BUG-91: the carved ground, not the pad's design top
      // modelYaw = the pad's road-facing yaw plus the asset's own yawOffset (a Winnebago parks
      // broadside, a trailer stands square) — see the yawOffset note in data/prop-models.js.
      m.rotation.y = q.modelYaw ?? q.yaw
      // ASSET-32: Larry's van — a CHILD of the model, in its frame, so it stands, hides and is found
      // with it (the opening can frame it later). Its boxes are already on q.collision (poi.js).
      for (const v of q.parked ?? []) {
        const c = spawnModel(v.key, { castShadow: true, receiveShadow: true })
        c.position.set(v.x, 0, v.z)
        c.rotation.y = v.yaw
        m.add(c)
      }
      yard.add(m)
      _poiMeshes.set(q.id, m)
    } else {
      const cube = new THREE.Mesh(_poiCubeGeo, _poiCubeMat)
      cube.position.set(q.x, q.baseY + half, q.z)
      cube.castShadow = true
      yard.add(cube)
      _poiMeshes.set(q.id, cube)
    }
    // DEC-836: its people, in the marker's frame, so they stand, hide and retire with it (the wreck's driver). Solid: q.collision.
    for (const p of q.people ?? []) {
      const g = new THREE.Group()
      g.position.set(p.x, p.y - (q.modelKey ? 0 : half), p.z)
      g.rotation.y = p.yaw
      _poiMeshes.get(q.id).add(g)
      const f = _figure(p, q, spawnModel(figureKey(p, p.pose === 'wave' ? 'stand' : p.pose), { receiveShadow: true }), g)
      g.add(f.stand)
      _figures.push(f)
    }
    const rib = driveRibbon(q, (x, z) => terrainSystem.analyticHeight(x, z), 0.02)
    if (rib) {
      const g = new THREE.BufferGeometry(), n = rib.positions.length / 3
      const col = new Float32Array(n * 3), surf = new Float32Array(n * 4)
      for (let i = 0; i < n; i++) { col.set(_driveCut, i * 3); surf[i * 4 + 2] = 1; surf[i * 4 + 3] = 1 }   // (grass, dirt, rock, engineered)
      g.setAttribute('position', new THREE.BufferAttribute(rib.positions, 3))
      g.setAttribute('color', new THREE.BufferAttribute(col, 3))
      g.setAttribute('aSurf', new THREE.BufferAttribute(surf, 4))
      g.setAttribute('aEdge', new THREE.BufferAttribute(rib.edge, 1))   // FEAT-383: drawing only, the collider reads position + index
      g.setIndex(new THREE.BufferAttribute(rib.indices, 1))
      g.computeVertexNormals()
      g.userData.colliderSurfaceOnly = true
      const m = new THREE.Mesh(g, terrainSystem.driveMaterial)   // FEAT-383: the bore floor's gravel + the edge dither
      m.receiveShadow = true
      yard.add(m)
      _driveGeos.push(g)
      drivePhysics.syncTile(`drive:${q.id}`, [g])   // MESH == PHYSICS: the chassis meets the gravel it sees
    }
    // FEAT-71 the yard (_spawnSatellite). FEAT-278: queued, not spawned — the yard streams in after the loading screen (_clutter, drained in the frame loop).
    for (const sat of q.satellites ?? []) { _clutter.add(sat.x, sat.z, () => _spawnSatellite(sat, yard)); clutterKeys.add(sat.key) }

    // FEAT-50: a pump island's two zones — the store lot's box curtain, in fuel blue rather than
    // job orange, because the brake there opens the pump, never an offer.
    for (const zb of q.pumpZones ?? []) {
      const w = dropZoneWorld(q, zb)
      const m = new THREE.Mesh(_parkBoxGeo, _pumpZoneMat)
      m.scale.set(2 * w.halfX, _POI_RING_H, 2 * w.halfZ)
      m.position.set(w.x, q.y - _POI_RING_SINK + _POI_RING_H * 0.5, w.z)
      m.rotation.y = w.yaw
      m.renderOrder = 5
      _poiGroup.add(m)
      _pumpZoneMarks.push(m)
    }

    // The curtain means "park here and something happens", so it belongs only to markers where
    // something does: a job giver, and mom's house (FEAT-288, DEC-422: "Mom's house should have a marked parking spot
    // just like everyone else" — her door, camp.js atMoms, answers in it).
    if (!q.jobs && q.type !== 'momsHouse') continue
    // FEAT-88: a haul giver's "park here" is its drop zone.
    if (q.drop) { _addDropMark(q); continue }
    if (!q.park) continue   // none: poi.js gives every other such POI a spot (FEAT-318)
    // ASSET-74 / FEAT-318: a box curtain round the parking spot — the store's stalls, the lift, or the shoulder strip
    const box = dropZoneWorld(q, q.park)
    const ring = new THREE.Mesh(_parkBoxGeo, _poiRingMat)
    ring.scale.set(2 * box.halfX, _POI_RING_H, 2 * box.halfZ)
    ring.position.set(box.x, q.y - _POI_RING_SINK + _POI_RING_H * 0.5, box.z)
    ring.rotation.y = box.yaw
    ring.renderOrder = 5
    _poiGroup.add(ring)
    _poiRings.set(q.id, ring)
  }
  // MESH == PHYSICS: the body hits what you see — and a hidden marker has neither (FEAT-102).
  _updatePoiPresence(true)

  // FEAT-61 — the customers. No body: a house has no model yet and the orange cube would read as
  // "park here to be offered a job", which is the one thing a customer is not. Two rings and
  // nothing else, and NEVER an orange interaction ring — you cannot take a job from a porch.
  //
  // customers(), NOT houses(): mom is a roster POI that also carries the 'newsCustomer' tag, so
  // drawing only the house list left the one customer the player is guaranteed to find with no
  // target on it (owner-reported). Asking by tag is the whole point of having tags.
  const tr = POI_PARAMS.poiHouseTargetR
  for (const h of poiSystem.customers()) {
    const y = h.house?.floorY ?? h.y   // FEAT-295: at a route house the halo stands on its porch floor
    const ring = new THREE.Mesh(_ringGeo, _targetRingMat)
    ring.scale.set(tr, _TARGET_RING_H, tr)
    ring.position.set(h.x, y - _TARGET_RING_SINK + _TARGET_RING_H * 0.5, h.z)
    ring.renderOrder = 5
    ring.visible = false      // lit only by _updateCustomerRings, and only on a live round
    _poiGroup.add(ring)

    const pip = new THREE.Mesh(_ringGeo, _targetPipMat)
    pip.scale.set(_TARGET_PIP_R, _TARGET_PIP_H, _TARGET_PIP_R)
    pip.position.set(h.x, y - _TARGET_RING_SINK + _TARGET_PIP_H * 0.5, h.z)
    pip.renderOrder = 5
    pip.visible = false
    _poiGroup.add(pip)
    _customerRings.set(h.id, [ring, pip])
  }
  // FEAT-275 (DEC-429): each route house's mailbox, on the shoulder in front of its target (poi.js mailboxes()).
  // A yard of its own, so it hides with its terrain chunk like the markers' yards. FEAT-278: queued like the yards.
  for (const sat of poiSystem.mailboxes()) {
    const g = new THREE.Group()
    g.userData.x = sat.x; g.userData.z = sat.z
    _poiGroup.add(g)
    _poiYards.push(g)
    _clutter.add(sat.x, sat.z, () => _spawnSatellite(sat, g)); clutterKeys.add(sat.key)
  }
  // FEAT-295: each route stop's house (poi.js routeHouses()), queued like the yards; its colliders are already up
  // (_syncPoiPhysics), so a paper thrown before the model streams in still lands on the porch.
  for (const r of poiSystem.routeHouses()) {
    const g = new THREE.Group()
    g.userData.x = r.modelX; g.userData.z = r.modelZ
    _poiGroup.add(g)
    _poiYards.push(g)
    _clutter.add(r.modelX, r.modelZ, () => {
      const m = spawnModel(r.key, { castShadow: true, receiveShadow: true, variant: r.variant })
      m.position.set(r.modelX, r.baseY, r.modelZ)
      m.rotation.y = r.modelYaw
      g.add(m)
    })
    clutterKeys.add(r.key)
  }
  // FEAT-72: the road signs, one yard each so a sign hides with its terrain chunk; queued like the yards.
  for (const sat of _roadSigns) {
    const g = new THREE.Group()
    g.userData.x = sat.x; g.userData.z = sat.z
    _poiGroup.add(g)
    _poiYards.push(g)
    _clutter.add(sat.x, sat.z, () => _spawnSatellite(sat, g)); clutterKeys.add(sat.key)
  }
  void _clutter.openWhen(Promise.all([...clutterKeys].flatMap(key => satPieces({ key })).map(p => getModel(p.key))))   // FEAT-278: no clone waits on a fetch
}


/** A satellite's model at its solved pose (a knocked one stands here again). */
function _standSat (m, sat) {
  m.position.set(sat.x, sat.y, sat.z)
  m.rotation.set(0, sat.yaw, 0)
  if (sat.up) m.quaternion.premultiply(_ornQ.setFromUnitVectors(_ornUp.set(0, 1, 0), sat.up))   // DEC-837: square to a banked shoulder
}

/**
 * FEAT-71: one satellite — lawn furniture at a residence, clutter at a farm, a route house's mailbox (FEAT-275). Its
 * position is solved in poi.js (deterministic in the seed); this only dresses it. FEAT-149/251: a knockable one (every
 * lawn item but the fire pit; the farm's drums and crates, FEAT-268) becomes a body near the truck (_updateOrnaments);
 * the rest are solid in place (poi.js satSolid, synced with the markers, so a fire pit's collider stands before its
 * model streams in).
 */
function _spawnSatellite (sat, parent) {
  const onReady = sat.key.startsWith('sign') ? (inst) => inst.traverse(o => {   // FEAT-72: shared, so patched once
    if (o.isMesh && /SignFace/.test(o.material?.name)) _retroSignFace(o.material)
  }) : null
  for (const part of satPieces(sat)) {   // DEC-837: a stack (three tires, a can and its lid) is one body a piece
    const m = spawnModel(part.key, { castShadow: true, variant: part.variant, onReady })
    _standSat(m, part)
    if (part.mirror) m.scale.x = -1   // FEAT-72: a winding-road / hairpin sign turns the way its bend does
    parent.add(m)
    if (!PROP_MODELS[part.key]?.knockable) continue
    const kind = `ornament:${part.key}`
    void debrisSystem.load(kind, knockSpec(part.key))
    _ornaments.push({ kind, mesh: m, lift: part.lift ?? 0, body: null, sat: part })
  }
}

/**
 * FEAT-61: which delivery targets are lit.
 *
 * THIS IS WHY PAPERS "COULDN'T BE DELIVERED" (owner-reported 2026-08-09). A region holds 11
 * customers (16 then) and a rung-one route visits four of them — but every customer wore a green circle, so
 * twelve of the sixteen targets on screen were decoys. A paper landed dead center in one of those
 * scored nothing and, because the miss read-out is distance-gated, said nothing either. The circle
 * has to mean "this one, now", or it is not a target.
 *
 * So: on a route, only the route's UNDELIVERED customers light up — and a ring going out as the
 * paper lands is the delivery confirmation.
 *
 * OFF A ROUTE, NOTHING LIGHTS UP AT ALL (owner, 2026-08-15). The rings used to stay on as a
 * learn-the-neighborhood affordance, but a target you cannot score is a target that teaches you to
 * ignore targets — and it put white circles on the landscape at every moment of the game, including
 * ones that have nothing to do with papers. The ring now means exactly one thing: a paper is owed
 * here, right now.
 *
 * …and only when you are NEAR (owner, 2026-08-11), exactly as the orange interaction rings work.
 * A rung-four route reaches 2 km, and fifteen green circles burning across the valley flattens the
 * landscape into a game board — the same reason FEAT-60 pulled the orange ones in. The distance
 * test comes FIRST and short-circuits everything else, so a customer you are nowhere near costs
 * one hypot per poll. The radius is generous next to the orange rings' 50 m: a target is something
 * you have to spot and line a throw up at while moving, not something you park at.
 */
const TARGET_RING_SHOW_R = 150   // m
function _updateCustomerRings () {
  const onRound = paperRouteSystem.isCarrying()
  if (!onRound) {
    for (const pair of _customerRings.values()) { pair[0].visible = false; pair[1].visible = false }
    return
  }
  // S-64: the route's own array, tested only for rings inside the show radius — no Set per poll.
  const live = paperRouteSystem.routeCustomers()
  const vp = vehicleState.position
  for (const [id, pair] of _customerRings) {
    const p = pair[0].position
    let on = Math.hypot(p.x - vp.x, p.z - vp.z) <= TARGET_RING_SHOW_R
    if (on) on = live.some(c => c.id === id) && !paperRouteSystem.isDelivered(id)
    pair[0].visible = on
    pair[1].visible = on
  }
}

/**
 * The orange↔green swap, on the ~10 Hz HUD poll: while a POI job is STAGING, the marker you took it
 * from drops its interaction ring and the start-zone ring stands in its place. Everything here is
 * visibility + a transform — no allocation after the first staged job.
 */
/**
 * FEAT-102: a marker that exists only while it has work (roster `showWhileJob` — the stranded
 * motorist). Hidden unless a slot there is live or taken; hidden means no mesh, no ring, no park
 * trigger, no map marker and NO COLLIDER, so an idle motorist pad is an empty lay-by. Re-shown only
 * once the truck is clear of the pad, so a car never spawns into the chassis. Colliders re-sync
 * only when a flag flips (or on `force`, the marker rebuild). Deterministic: it reads the board.
 */
// FEAT-214 — night lights (src/poi-night.js). Shop lamp materials are SHARED across instances, so one
// flag drives them all; a residence owns its clone, driven by its own offer / delivery state.
const _SHOP_TYPES = new Set(['gasPump', 'gasStation', 'autoShop', 'foodVendor', 'generalStore', 'tackleShop'])
const _shopLampMats = new Set()
const pumpFaces = new PumpFaces()   // FEAT-233
const _homeLamps = new Map()   // poi id → { mats, on, porch, porchLit }: porch = mom's bulb material (DEC-844), null elsewhere
let _shopLampsOn = null
function _wirePoiLamps (q, inst) {
  if (_SHOP_TYPES.has(q.type)) { shopLamps(inst, _shopLampMats); _shopLampsOn = null }
  else if (q.type === 'residence' || q.tags?.includes('residence')) {
    const mats = homeLamps(inst)
    if (mats.length) _homeLamps.set(q.id, { mats, on: null, porch: q.type === 'momsHouse' ? addPorchLamp(inst, mats[0]) : null, porchLit: false })
  }
}
function _updatePoiNightLights () {
  const h = SKY_CYCLE.hour   // the sky's hour: the day clock pushes it in a run, free roam cycles it
  const on = lampsOn('shop', h)
  if (on !== _shopLampsOn) { _shopLampsOn = on; setGlow(_shopLampMats, on) }
  const now = daySystem.clockH(), m = missionSystem?.mission
  for (const [id, hl] of _homeLamps) {
    const keep = !!m && (m.endPoiId === id || m.stopIds?.includes(id)) ||
                 !!offerBoard && offerBoard.slotStates(id, now).some(s => s.state === 'live')
    const lit = lampsOn('home', h, keep)
    if (lit !== hl.on) { hl.on = lit; setGlow(hl.mats, lit) }
    if (!hl.porch) continue
    const q = _mom(), vp = vehicleState.position
    const porch = !!q && porchOn(h, _firingDay(), keep, Math.hypot(q.x - vp.x, q.z - vp.z), hl.porchLit)
    if (porch !== hl.porchLit) { hl.porchLit = porch; setGlow([hl.porch], porch) }
  }
  _placePoiLight()   // after the porch's switch, which it reads
}
// FEAT-427: a person moves (src/people-rig.js) this near the camera and in view; farther off they are one still mesh.
const FIGURE_NEAR_M = 60, FIGURE_WATCH_M = 25   // …and their head follows the truck driving by this near [DEFAULT]
const _figFrustum = new THREE.Frustum(), _figM = new THREE.Matrix4(), _figBall = new THREE.Sphere(new THREE.Vector3(), 1.4)
/** One person: `stand` = their model, moved by `pup` once it is in; `wave` = the arm-up model, what somebody hailing the truck
 *  looks like from far off. `g` places them. */
const _figure = (p, q, stand, g) => ({ p, q, g, stand, wave: null, pup: null, hail: false, met: false, speaks: false, at: null, yaw: 0, near: false })
let _guestFigure = null   // Katie by the fire (camp-gear.js `guest`)
let _hostSeen = null      // the host of the stop the truck is parked at: waves as it parks, and once more as it leaves
/** DEC-836: a giver with a job on offer hails the truck; anybody else keeps the pose data/people.js gives them. The offers come through
 *  _takeableOffers, as every reader's do (BUG-341): nobody waves for an offer that opens nothing. FEAT-427: whoever you have
 *  parked by knows you are here, and hails you no more till you have been away. */
function _updateFigures () {
  const quiet = _tutDrive(), now = daySystem.clockH()   // no giver has work while the tutorial drives (DEC-152)
  if (campGear.guest !== (_guestFigure?.g ?? null)) _guestFigure = campGear.guest && _figure({ name: 'Katie' }, null, campGear.guest, campGear.guest)
  const card = dialogueSystem.waiting ? null : dialogueSystem.current(), speaker = card && !card.phone ? card.speaker : null
  for (const f of _guestFigure ? [..._figures, _guestFigure] : _figures) {
    f.hail = !!f.q && !f.met && (f.p.pose === 'wave' || (!quiet && _takeableOffers(f.q.id, now).some(o => { const p = offerBoard.spec(o).person; return p && personLabel(p) === f.p.name })))
    if (f.hail && !f.wave) f.g.add(f.wave = spawnModel(figureKey(f.p, 'wave'), { receiveShadow: true }))
    f.speaks = !!speaker && figureFor(speaker) === figureFor(f.p.name)
    f.pup?.pose(f.speaks ? card.pose : null)
  }
  if (_hostSeen && !_figures.includes(_hostSeen)) _hostSeen = null   // the markers were rebuilt
  if (!vehicleState.parked) {
    if (_hostSeen && Math.hypot(vehicleState.velocity.x, vehicleState.velocity.z) > 1) { _greet(_hostSeen); _hostSeen = null }   // as it sets off, while the driver can still see it
  } else if (!_hostSeen || !_inPoiSpot(_hostSeen.q)) {
    _hostSeen = _figures.find(f => f.pup && f.p === f.q.people[0] && !f.q.hidden && _inPoiSpot(f.q)) ?? null
    if (_hostSeen) { _hostSeen.met = true; _greet(_hostSeen) }
  }
}
/** A wave to the truck, unless they have their back to it or no wish to (data/people.js `noWave`). */
const _greet = (f) => { if (f.at && !f.p.noWave && Math.abs(_figureYawTo(f)) < 1.6) f.pup.wave() }
/** Where the truck is off a figure's front, rad, + = their left. */
function _figureYawTo (f) {
  const a = Math.atan2(f.at.x - vehicleState.position.x, f.at.z - vehicleState.position.z) - f.yaw
  return Math.atan2(Math.sin(a), Math.cos(a))
}
/** FEAT-427: every frame, the people near the camera. A held sim holds nobody's breath: a card is up most of the time they are looked at. */
function _moveFigures (dt) {
  const t = performance.now() / 1000, v = vehicleState.velocity, moving = Math.hypot(v.x, v.z) > 1
  _figFrustum.setFromProjectionMatrix(_figM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
  for (let i = _guestFigure ? -1 : 0; i < _figures.length; i++) {
    const f = i < 0 ? _guestFigure : _figures[i]
    if (!f.at) {
      f.g.updateWorldMatrix(true, false)
      const e = f.g.matrixWorld.elements
      f.at = new THREE.Vector3(e[12], e[13] + 0.9, e[14]); f.yaw = Math.atan2(e[8], e[10])
    }
    if (!f.pup && f.stand.children[0]) f.pup = new Puppet(f.stand.children[0], f.p.name)
    const near = !!f.pup?.rig && f.at.distanceToSquared(camera.position) < FIGURE_NEAR_M ** 2
    if (near !== f.near) {
      f.near = near
      f.pup.show(near)
      if (near && f.hail) f.pup.armUp()
      if (!near && f !== _hostSeen) f.met = false
    }
    if (f.wave) { f.wave.visible = f.hail && !near; f.stand.visible = !f.wave.visible }
    if (!near || f.q?.hidden || (!f.pup.busy && !_figFrustum.intersectsSphere(_figBall.set(f.at, 1.4)))) continue   // a wave is finished out of view too
    f.pup.hailing = f.hail
    const watch = f.speaks || f.pup.waveT >= 0 || (moving && Math.hypot(f.at.x - vehicleState.position.x, f.at.z - vehicleState.position.z) < FIGURE_WATCH_M)
    f.pup.lookAt(watch ? _figureYawTo(f) : null)
    f.pup.update(t, dt)
  }
}
function _updatePoiPresence (force = false) {
  let changed = force
  const vp = vehicleState.position
  const now = daySystem.clockH()
  for (const q of poiSystem.list()) {
    if (!q.showWhileJob) continue
    const busy = !!offerBoard && offerBoard.slotStates(q.id, now).some(s => s.state === 'live' || s.state === 'taken')
    const hide = !busy || (!!q.hidden && Math.hypot(q.x - vp.x, q.z - vp.z) < POI_REAPPEAR_CLEAR_M)
    if (hide !== !!q.hidden) { q.hidden = hide; changed = true }
  }
  if (!changed) return
  for (const q of poiSystem.list()) {
    const m = _poiMeshes.get(q.id)
    if (m) m.visible = !q.hidden
    const ring = _poiRings.get(q.id)
    if (ring) ring.userData.hidden = !!q.hidden
  }
  _syncPoiPhysics()
}
/** MESH == PHYSICS for the markers AND their yards' solid things (FEAT-149: poi.js satSolid), and the route houses (FEAT-295). */
function _syncPoiPhysics () {
  const shown = poiSystem.list().filter(q => !q.hidden)
  poiPhysics.sync([...shown, ...shown.flatMap(q => (q.satellites ?? []).map(satSolid).filter(Boolean)), ...poiSystem.routeHouses()], POI_PARAMS.poiCubeSize)
}
const POI_REAPPEAR_CLEAR_M = 15   // m — truck-to-marker distance a hidden marker waits for before it returns

function _updateMissionRings () {
  // FEAT-61: the paper route stages out of Larry's place through the same threshold, so it hands
  // the same ring the same job. Only one of the two can ever be staging — you cannot take a job
  // while carrying a route — so this is a preference, not a merge.
  const paperZone = paperRouteSystem.startZone()
  // FEAT-103: no green zone while a line is on its way to its source — the source's own park spot is the mark.
  const zone = paperZone || (missionSystem?.state === 'staging' && !missionSystem.mission?.approach ? missionSystem.startZone() : null)
  const activeId = paperZone ? paperRouteSystem.giver?.id
                 : zone ? missionSystem.mission?.fromPoi : null
  // Rings burn out to the drawn terrain (poiRingShowR, owner 2026-11-03), reversing FEAT-60's 50 m
  // near-field (2026-08-05). Distance is to the marker, not the camera, so freecam does not light them up.
  //
  // FEAT-61 stacks one more condition on top: ONCE A JOB IS TAKEN, NO ORANGE AT ALL (owner,
  // 2026-08-05). You cannot accept a job while running one, so every orange curtain you drive past
  // mid-route is an invitation to do something the game will refuse — noise at exactly the moment
  // you are busy reading the road.
  //
  // TAKEN, not merely offered: 'generating' and 'offer' are the states where you are parked at a
  // marker BEING offered work, and blinking that marker's own ring out from under the panel would
  // be the opposite of the fix.
  // FEAT-61: a paper route counts as being on a job for exactly the same reason — every orange
  // curtain you pass mid-round is an invitation to do something the game will refuse.
  const onMission = ['loading', 'staging', 'running', 'done'].includes(missionSystem?.state)
                    || paperRouteSystem.isActive()
  _updateDropMarks(onMission)
  const vp = vehicleState.position
  // FEAT-102: a fetch's PICKUP wears its orange ring for the whole outbound leg — the one "park
  // here" on screen while you are on a job, marking the area you park in to acquire the item.
  // FEAT-291: a multi-drop's every owed stop (any order).
  const pickIds = missionSystem?.pickupPoiIds() ?? []
  const appr = _approachPoi()?.id   // FEAT-103: or a line's source
  if (!pickIds.length && appr) pickIds.push(appr)
  const showR = poiRingShowR()
  const shutStore = _firingDay() && storeShut(_dayStop()) ? _gasShop()?.id : null   // FEAT-424: the station's stall lights when the peanuts are the stop, never at the fill-up
  for (const [id, ring] of _poiRings) {
    const near = Math.hypot(ring.position.x - vp.x, ring.position.z - vp.z) <= showR
    // BUG-337: parked on the shop's lift you stand INSIDE its orange curtain; its strands streaked across the truck in the service view.
    ring.visible = !serviceScreen.isOpen && (pickIds.includes(id) || (near && id !== activeId && id !== shutStore && !onMission && !ring.userData.hidden))
  }
  // FEAT-50: pump zones show on a job too — running low mid-route is exactly when you need them —
  // and drop away while the pump is open (you are already in one).
  const pumpsShut = _pumpsShut()   // the tutorial's other stops
  for (const m of _pumpZoneMarks)
    m.visible = !fuelStop.isOpen && !pumpsShut && Math.hypot(m.position.x - vp.x, m.position.z - vp.z) <= showR
  // BUG-164: a building draws exactly when the terrain chunk under it is built (owner, 2026-11-13: "push the poi
  // pop in a bit further so it matches the terrain"; a 192 m circle fell short of the square ring and its warm margin).
  // Hidden = not drawn, not in the shadow pass. The colliders stay (poiPhysics): one that far away cannot be touched.
  for (const y of _poiYards) y.visible = !terrainSystem || terrainSystem.hasChunkAt(y.userData.x, y.userData.z)
  if (!zone) { if (_stageRing) _stageRing.visible = false; return }
  if (!_stageRing) {
    _stageRing = new THREE.Mesh(_ringGeo, _stageRingMat)
    _stageRing.renderOrder = 5
    _stageRing.frustumCulled = false
    scene.add(_stageRing)
  }
  _stageRing.scale.set(zone.r, _STAGE_RING_H, zone.r)
  _stageRing.position.set(zone.x, zone.y - _STAGE_RING_SINK + _STAGE_RING_H * 0.5, zone.z)
  _stageRing.visible = true
}

// ── FEAT-88: the haul load ─────────────────────────────────────────────────────────────────
// A haul giver has a DROP ZONE instead of an orange ring (owner, 2026-10-05): a bed-sized rectangle
// on the ground (poi.js `drop`). Park with your bed over it and the yard's offers open; accept and
// the job goes 'loading' (mission.js) and the load drops AT ONCE, one piece every HAUL_DROP_GAP,
// at FIXED points over the rectangle — not over wherever your truck happens to be. Parking is the
// skill: a bed half off the zone catches half a load, and a miss is lost pay. Each piece is a pinned
// debris body (outside DEBRIS_CAP, so a thrown rock cannot delete it) that never feeds the wear
// model. The pieces are counted at arrival (onSettle above) and removed; cancel or leaving the job
// removes them too (the 10 Hz poll).
const HAUL_DROP_Y   = 3.3   // m above the pad: ~2.6 m over a Ranger's bed floor — the title screen's rock drop
const HAUL_DROP_GAP = 0.3   // s between pieces, so the impacts never stack
const HAUL_SETTLE_S = 1.0   // s after the last piece before the job stages — let it land first
const DROP_SLACK    = 0.6   // m — how far the bed center may sit off the zone and still open the offers
let _haul = null            // { mission, drops, handles, t0, zone } — the live load, or null
const _haulV = new THREE.Vector3(), _haulQ = new THREE.Quaternion(), _haulQd = new THREE.Quaternion()
const _UP = new THREE.Vector3(0, 1, 0)

/** The loading POI of the job in hand, if it is loading. */
function _haulPoi () {
  if (missionSystem?.state !== 'loading') return null
  const id = missionSystem.mission?.fromPoi
  return poiSystem.list().find(q => q.id === id) ?? null
}

/** Is the truck's bed over POI `q`'s drop zone (within DROP_SLACK)? */
function _bedOverDrop (q) {
  const bed = DEFAULT_VEHICLE_MODEL.bed
  if (!bed || !q?.drop) return false
  _haulV.set(0, 0, (bed.frontZ + bed.tailZ) / 2).applyQuaternion(vehicleState.quaternion).add(vehicleState.position)
  return overDropZone(q, _haulV.x, _haulV.z, DROP_SLACK)
}

/**
 * Fixed step, after stepPhysics: release the load on the clock. The drop points are
 * bedDropPoints' bed-shaped layout laid on the ZONE: its bed-local z (along the truck) runs along
 * the zone's long axis, so one quaternion — the marker yaw plus a quarter turn — carries both the
 * points and each piece's attitude into the world.
 */
function _haulStep () {
  if (missionSystem?.state !== 'loading') return
  const bed = DEFAULT_VEHICLE_MODEL.bed
  if (!_haul) {
    const zone = dropZoneWorld(_haulPoi())
    if (!bed || !zone) return
    const mission = missionSystem.mission
    _haul = { mission, handles: [], t0: simTime, zone,
              q: new THREE.Quaternion().setFromAxisAngle(_UP, zone.yaw + Math.PI / 2),
              drops: bedDropPoints(mission.bundles, bed, `haul:${worldSeed}:${mission.offerId}`) }
  }
  const n = _haul.drops.length, mid = (bed.frontZ + bed.tailZ) / 2, z = _haul.zone
  while (_haul.handles.length < n && simTime >= _haul.t0 + _haul.handles.length * HAUL_DROP_GAP) {
    const d = _haul.drops[_haul.handles.length]
    _haulV.set(d.x, 0, d.z - mid).applyQuaternion(_haul.q)
    _haulQ.copy(_haul.q).multiply(_haulQd.set(d.quaternion.x, d.quaternion.y, d.quaternion.z, d.quaternion.w))
    const h = debrisSystem.spawn(d.kind, { x: z.x + _haulV.x, y: z.y + HAUL_DROP_Y, z: z.z + _haulV.z },
      { x: 0, y: -1.2, z: 0 },
      { spin: d.spin, quaternion: { x: _haulQ.x, y: _haulQ.y, z: _haulQ.z, w: _haulQ.w }, pinned: true, noDamage: true })
    if (!h) return          // the piece's model is still loading — try again next step
    _haul.handles.push(h)
  }
  if (_haul.handles.length === n && simTime >= _haul.t0 + (n - 1) * HAUL_DROP_GAP + HAUL_SETTLE_S) {
    missionSystem.loadingDone()
  }
}

/** Is debris body `h` inside the truck's bed well right now? */
const _ibP = new THREE.Vector3(), _ibQ = new THREE.Quaternion()
function _inBed (h) {
  const bed = DEFAULT_VEHICLE_MODEL.bed
  if (!bed) return false
  physicsEngine.getTransform(vehicleChassis, _haulV, _haulQ)
  physicsEngine.getTransform(h, _ibP, _ibQ)
  return inBedWell(_ibP.sub(_haulV).applyQuaternion(_haulQ.invert()), bed)
}

/** Pieces of the live load inside the bed well right now. */
function _haulAboard () {
  return _haul ? _haul.handles.filter(_inBed).length : 0
}

function _haulClear () {
  if (_haul) debrisSystem.remove(_haul.handles)
  _haul = null
}

// The drop zone, painted on the pad (owner, 2026-10-05): a box OUTLINE a little wider than the bed so
// it can be eyeballed while pulling up, BED written inside, and an arrow on the approach side
// pointing in — the direction you back in from. The yard is laid out for reversing in from the +X
// mouth (ASSET-36: the vendor's own pickup holds the far end), so the arrow sits on +X pointing
// −X and BED reads upright to a driver looking back over the tailgate. One white canvas texture,
// tinted by the material: orange, green while your bed is over the zone.
const DROP_MARK_PAD = 0.3     // m the outline stands off the bed-sized zone on every side
const DROP_ARROW_LEN = 1.7    // m of pad the arrow takes, beyond the outline
const _DROP_PX = 200          // canvas px per meter
function _dropMarkTexture (lx, lz) {          // lx, lz: outline size in meters (along X, along Z)
  const W = Math.round((lx + DROP_ARROW_LEN) * _DROP_PX), H = Math.round(lz * _DROP_PX)
  const bw = Math.round(lx * _DROP_PX), line = 0.12 * _DROP_PX
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H
  const g = cv.getContext('2d')
  g.strokeStyle = g.fillStyle = '#fff'
  // Canvas left = model −X (the box), right = +X (the arrow); canvas up = model −Z.
  g.lineWidth = line
  g.strokeRect(line / 2, line / 2, bw - line, H - line)
  g.save()
  g.translate(bw / 2, H / 2)
  g.rotate(-Math.PI / 2)                      // letters' top toward −X, the way you are backing
  g.font = `bold ${Math.round(0.55 * _DROP_PX)}px sans-serif`
  g.textAlign = 'center'; g.textBaseline = 'middle'
  g.fillText('BED', 0, 0)
  g.restore()
  const ax0 = bw + 0.15 * _DROP_PX, ax1 = W - 0.1 * _DROP_PX, cy = H / 2
  const head = 0.6 * _DROP_PX, half = 0.45 * _DROP_PX, shaft = 0.12 * _DROP_PX
  g.beginPath()                               // pointing LEFT, into the box
  g.moveTo(ax0, cy); g.lineTo(ax0 + head, cy - half); g.lineTo(ax0 + head, cy - shaft)
  g.lineTo(ax1, cy - shaft); g.lineTo(ax1, cy + shaft); g.lineTo(ax0 + head, cy + shaft)
  g.lineTo(ax0 + head, cy + half); g.closePath(); g.fill()
  const tex = new THREE.CanvasTexture(g.getImageData(0, 0, W, H))   // BUG-182: the pixels, not the canvas: a GPU reset blanks 2D canvases, and three re-uploads from texture.image
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}
const _dropMat = (c, map) => new THREE.MeshBasicMaterial({ color: c, map, transparent: true, opacity: 0.85,
  depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
let _dropMatIdle = null, _dropMatOver = null
const _dropMarks = new Map()   // poi id → { q, mesh }

function _addDropMark (q) {
  const z = dropZoneWorld(q)
  const lx = 2 * (z.halfX + DROP_MARK_PAD), lz = 2 * (z.halfZ + DROP_MARK_PAD)
  if (!_dropMatIdle) {   // every drop zone is the same size today: one texture, two tints
    const tex = _dropMarkTexture(lx, lz)
    _dropMatIdle = _dropMat(0xff7a18, tex); _dropMatOver = _dropMat(0x3ddc6b, tex)
  }
  // Plane in the marker frame: −lx/2 .. lx/2 + arrow along X, centered on the zone.
  const geo = new THREE.PlaneGeometry(lx + DROP_ARROW_LEN, lz).rotateX(-Math.PI / 2).translate(DROP_ARROW_LEN / 2, 0, 0)
  const mesh = new THREE.Mesh(geo, _dropMatIdle)
  mesh.position.set(z.x, z.y + 0.03, z.z)
  mesh.rotation.y = z.yaw
  mesh.renderOrder = 5
  _poiGroup.add(mesh)
  _dropMarks.set(q.id, { q, mesh })
}

/** Near-field (POI_RING_SHOW_R); hidden on any other job, kept lit while its own load is dropping. */
function _updateDropMarks (onMission) {
  const vp = vehicleState.position, loadingAt = _haulPoi()?.id ?? _approachPoi()?.id   // FEAT-103: or a line's source
  for (const [id, { q, mesh }] of _dropMarks) {
    const near = Math.hypot(mesh.position.x - vp.x, mesh.position.z - vp.z) <= POI_RING_SHOW_R
    mesh.visible = near && (!onMission || id === loadingAt)
    mesh.material = _bedOverDrop(q) ? _dropMatOver : _dropMatIdle
  }
}

// ── FEAT-47: the story-mode day clock ──────────────────────────────────────────────────────
// Story mode only: started when the region goes live, stopped on exit (see the story deps below),
// and a no-op every frame in between in free roam. Its one output today is the sky hour — pushed on
// a quantized ladder because each push re-runs the sky's atmosphere (~2 ms) and moves the key light,
// which re-renders both shadow cascades and re-rolls the baked prop shadows. DAY_PARAMS lives in day.js, out of RANGER_PARAMS, for the
// same reason POI_PARAMS does.
// FEAT-180 night by moon phase: a run's moon walks a 29.53-day synodic month from a seeded start, one day per run
// day, so runs differ by seed and a run's nights change as it goes. SkySystem.setMoonCycle places the moon for that
// phase (when it rises and sets), shows the phase on the disc, and lights the night by it. Free roam has no run
// clock and keeps the sky's own default moon.
const LUNAR_DAYS = 29.53
const _moonFree = skySystem._cycle
let _moonDay = null
function _syncMoon () {
  const d = daySystem._running ? econDay() : null
  if (d === _moonDay) return
  _moonDay = d
  const c = d == null ? null : ((d / LUNAR_DAYS + seedFor(worldSeed, 'moon') / 2 ** 32) % 1 + 1) % 1   // DEC-360: the tutorial's day 0 too
  skySystem.setMoonCycle(c == null ? _moonFree : c)
}
const daySystem = new DaySystem({
  setTimeOfDay: (h) => { _syncMoon(); skySystem.setTimeOfDay(h) },
})

// ── FEAT-53: the economy spine ─────────────────────────────────────────────────────────────
// Payout, wallet and mission points ("good deeds" on the HUD — owner theming, 2026-08-01).
// Story mode only: start() zeroes the run wallet when the region goes live (story deps below);
// in free roam nothing constructs terms and nothing settles, so it is inert. Run-layer state
// lives in economy.js's runEconomy — a SIBLING of day.js's runState, because the wallet moves at
// mission settlement, which is not a day/sleep boundary (SM-INV-12).
const econDay = () => econDayOf(daySystem.day())   // DEC-364 (economy.js econDayOf)
const economySystem = new EconomySystem({
  getDay: () => econDay(),
})

// FEAT-50: the Emergency gas can — 2 gal straight into the tank, any time there is room for it. A
// full tank refuses (returns false), so the can is kept rather than wasted. A dry engine is not
// restarted for you: the gas only makes the key work again (ignition.js catchTime).
let _sputtersHeard = 0   // fuel.sputters already voiced (a fresh tank resets the count, hence !== above)
// Poured parked only, a 10 min stop (owner, 2026-10-21); false keeps the can.
function _pourGasCan () {
  if (!vehicleState.parked) { hintPark(); return false }
  const f = vehicleState.fuel, space = RANGER_PARAMS.fuelTankGal - f.gal
  if (space < 0.05) return false
  f.gal += Math.min(RANGER_PARAMS.emergencyGasGal, space)
  f.dry = false
  _pourStop()
}
function _pourStop () { playGlug(); daySystem.advanceMinutes(10) }   // FEAT-344: the recorded glug (was setPumpFlow as a stand-in)

// The jerry can (items.md §1): poured the same way, but the can stays — as much as it holds or the
// tank takes, lighter by what went in. The pick is deferred like the spare's, so use() has put it back.
function _pourJerry (e) {
  if (!vehicleState.parked) { hintPark(); return }
  if (pourCan(vehicleState.fuel, RANGER_PARAMS.fuelTankGal, inventorySystem, inventorySystem.indexOf(e)) > 0) _pourStop()
}

// Stop-leak (items.md §7, owner 2026-10-16/21): +15% radiator, never past 50% — a 15 min stop,
// parked. False keeps the bottle: not parked, or the radiator is already at the cap.
const STOP_LEAK_GAIN = 0.15, STOP_LEAK_CAP = 0.5
function _pourStopLeak () {
  if (!vehicleState.parked) { hintPark(); return false }
  const c = damageModel.get('radiator')
  if (c >= STOP_LEAK_CAP) return false
  damageModel.set('radiator', Math.min(STOP_LEAK_CAP, c + STOP_LEAK_GAIN))
  daySystem.advanceMinutes(15)
}

// ── FEAT-122: the inventory ────────────────────────────────────────────────────────────────
// One grant path (rewards now; the shop and finds later). Stowed kit is real load: every change
// pushes its mass onto the chassis. start() empties it when the region goes live (story deps).
// FEAT-204 (DEC-373): what the springs and tires carry beyond the truck itself — stowed kit plus fitted bolt-ons.
const _carriedKg = () => inventorySystem.stowedKg() + (RANGER_PARAMS.fittedKg || 0)
const inventorySystem = new InventorySystem({
  slotCap: () => RANGER_PARAMS.inventorySlots + partsSystem.extraSlots(),   // FEAT-204: the roof rack's +4
  onMassChange: (kg) => { RANGER_PARAMS.stowedKg = kg; syncChassisMass(physicsEngine, vehicleChassis, RANGER_PARAMS) },
  onChange: () => { inventoryScreen.render(); campGear.refresh(inventorySystem.packed()); _syncItemChoice()
    setBedGrip(physicsEngine, vehicleChassis, inventorySystem.bedMu())
    setBedLook(inventorySystem.owns('rubberBedMat'), inventorySystem.owns('bedliner')) },   // FEAT-231: a mat / liner owned lies on the bed floor   // packing at camp re-dresses it; FEAT-199: room made
  onDrop: (e) => _dropToGround(e),   // FEAT-143: down behind the tailgate, not out of the game
  locked: () => serviceCenter.cart.length > 0,   // keys 1-4 too: a discard puts the item back, not the gas or the meal
  // The spare and the plug kit open the tire picker and stay put (false): the choice made there spends
  // them. The picker opens once use() has put the unit back, so the inventory's indices hold.
  effects: { coffee: () => daySystem.drinkCoffee(), eat: (e) => daySystem.eat(foodSatietyH(e.id, _kitAtCamp())), gas: _pourGasCan, energy: () => daySystem.drinkEnergy(), stopLeak: _pourStopLeak,
    ice: (e) => inventorySystem.iceCooler(e),   // FEAT-230 slice 2 (DEC-338): a bag into the cooler, what it had left; none aboard keeps it
    spare: (e) => { queueMicrotask(() => _pickSpare(e)); return false },
    fieldRepair: (e) => { queueMicrotask(() => _pickFieldRepair(e.id)); return false },
    jerry: (e) => { queueMicrotask(() => _pourJerry(e)); return false },
    plug: () => { queueMicrotask(() => _pickPlug()); return false } },
  notes: { eat: (e) => _mealNote(foodSatietyH(e.id, _kitAtCamp())) },   // BUG-211: a meal on a full stomach
})
/** BUG-211 (owner 11-17: "eating another didn't seem to increase my hunger any further"): the eat hint, by
 *  daySystem.mealWaste (eat()'s own rule), said before eating. A warning, never a refusal: a scripted beat eats on cue
 *  (the opening's peanuts at camp, DEC-347, on a stomach the safe drive kept fed). Words only, no hours on screen. */
const _MEAL_NOTE = { all: 'You are too full. Eating this now would waste it.',
  some: 'You are nearly full. Some of this would go to waste.' }
const _mealNote = (holdH) => _MEAL_NOTE[daySystem.mealWaste(holdH)] ?? null
// DEC-578: opens moving too; a POI that owns the brake here (or a cart) shuts it. Only eating works moving.
const inventoryScreen = new InventoryScreen(inventorySystem, vehicleState, {
  isSuppressed: () => menuStage.isActive(),
  isBlocked: () => damageScreen.blocked || serviceCenter.cart.length > 0,   // FEAT-212: nothing used or dropped behind a cart a discard puts back
  actions: _partActions,
  ground: { list: _groundNearby, pick: _pickUpGround },   // FEAT-143: "Nearby on the ground"
  eatPreview: _previewEat,
  onOpen: () => hintFire('quick'), onQuick: () => hintUse('quick'),   // FEAT-395
})
_menu('inventory', () => inventoryScreen.isOpen, () => inventoryScreen.close())
window.__inv = inventorySystem   // dev handle — test/cdp-smoke.mjs grants the spare and the plug kit
window.__econ = runEconomy      // dev handle — set the wallet for a play-test (`__econ.money = 200`)
window.__day = () => daySystem   // dev handle — test/cdp-smoke.mjs reads the run clock across a save
// The recovery chip joins the park zone last, under V and Tab (owner, 2026-10-22).
document.getElementById('park-zone')?.append(document.getElementById('recovery-row'))

// SM-3: every auto shop is a service center (owner, 2026-10-20). Selling a part is money made, so it
// goes through addSpot like every other mid-run credit; labor goes on the clock like the tow.
let _servicePoi = null
let _jobsShop = null   // FEAT-197: the shop whose "go to jobs" put the offers up — declining them goes back to it
const serviceCenter = new ServiceCenter({
  damage: damageModel, parts: partsSystem, inventory: inventorySystem,
  money: () => economySystem.money(), spend: _pay, earn: ($) => economySystem.addSpot($),
  tier: () => economySystem.tierNow(),
  advanceHours: (h) => daySystem.advanceMinutes(h * 60), eat: (h) => daySystem.eat(h),   // FEAT-232: the food vendor's dinner meal
  stock: () => shelf(_servicePoi.id, daySystem.clockH(), _servicePoi.type), unstock: (i) => takeShelf(_servicePoi.id, i, _servicePoi.type),
  nextStock: () => _shelfNext(_servicePoi.id, daySystem.clockH(), _servicePoi.type),   // R-24: "new stock in 3h 10m"
  freeRepairs: () => runEconomy.freeRepairs ?? 0, useFreeRepair: () => { runEconomy.freeRepairs-- },   // expedition-rewards
  // FEAT-184 (DEC-151): on the evening, one tire is on mom — a mounted one or a bare one (the shelf's old tire is always
  // there), the part once and its fitting once.
  locked: (e) => _snackLock(e),   // DEC-356: the tutorial's snack stop sells the peanuts alone
  mealNote: (h) => _mealNote(h), wanted: _wanted,
  goal: (k) => { if (!_tutDrive()) runEconomy.goals[k] = true },   // FEAT-403 (DEC-805): the tutorial's own buys (peanuts, mom's tire) tick nothing
  paid: (lines, spend) => { if (lines.some(l => l.m === 'patchOwned')) hintUse('spareFlat'); _shopBeat(shopBeat(lines.map(l => ({ m: l.m, goal: l.goal, tire: PARTS[l.id]?.slot === 'tire', family: PARTS[l.id]?.family })), spend, k => dialogueSystem.has(k))) },   // FEAT-396
  onMom: (id, k) => _firingDay() && _momOwes[k] && (k === 'patch' ? id === 'patch' : id === 'spareTire' || PARTS[id]?.slot === 'tire'), useMom: (id, k) => { _momOwes[k] = false },
  onChange: () => serviceScreen.render(),
})
// FEAT-219 (owner, 2026-11-14: "it's just dark in there"): the bay's walls and roof shut the sun and sky out. The ceiling strips
// are emissive already (the model's ShopLight); this ONE point light, no shadows, lights the bay. BUG-174 (owner, 2026-11-15:
// "service station and poi lights should always be on whether or not you're using the poi"): it is on day and night, used
// or not, and sits in the bay of the service station nearest the truck (_placePoiLight, on the POI poll). It leaves the scene's
// light loop only beyond POI_LIGHT_CUTOFF_M (the light cull below); a change in the point-light count is a shader variant
// (BUG-175), so the PERF-21 prewarm covers both counts.
// POI_LIGHT.serviceStation.intensity (cd) is the bay's one knob; `at` is the model frame.
// DEC-228 (owner, 2026-11-15: "its obvious by the cast on the ceiling that the only source is Directly above the truck"):
// the light stands in the middle of the bay block (between the two bays, over the center pier's line) at 2.0 m, not 1.1 m
// under the ceiling over lift A. There the ceiling straight above it was lit 25× brighter than 3 m away, a hot spot over
// the truck; 2 m down that ratio is about 6 and the glow centers on the room, so it reads as the whole shop lit. It also
// lights the truck's driver side (the service camera's view) and, with the shorter range, puts about a fifth of the old
// light on the ground outside the -X wall and less out of the doors. Still ONE point light, so no shader changes (a
// second light would add work to every lit pixel in the world) and the PERF-21 / BUG-175 prewarm is untouched. A
// downward spot at the strips was tried and rejected: the ceiling went black.
// FEAT-227 (DEC-229, owner 2026-11-15: "we should add a point source light or two to the gas station fueling area"): the
// SAME light also serves the fueling areas. It goes to whichever lit place is nearest the truck, the service bay, the
// gas station's island or a lone pump island, and takes that place's settings. A second light was built and measured
// (ec9d5d91): +3.4 % GPU active cycles everywhere in the world, day and night, for a light that matters at one place at a
// time; sharing costs nothing (same light count, same shaders). The catch: at a pump right beside a service station
// only the nearer of the two is lit, and the light hops when the truck crosses the halfway line.
// Fueling areas: under the canopy it hangs 1.2 m below the 4.6 m soffit, over the island (the DEC-228 lesson: a light
// just under a ceiling paints a hot spot on it); on a lone island it sits over the pumps just under the sign box (3.5 m).
// Warm white as the soffit lenses (StationLamp). Keyed by q.modelKey; `at` in the model frame.
const POI_LIGHT = {
  // DEC-296 (owner, 2026-11-15: "still pretty dark and dingy in the service center at night. So make the light 20%
  // brighter. It's okay that it spills out of the walls for now"): 40 → 48 cd, same place and range.
  serviceStation: { color: 0xfff0d8, intensity: 48, distance: 9, at: [-1.8, 2.0, 0] },
  gasStation: { color: 0xfffaee, intensity: 120, distance: 10, at: [0, 3.4, -3.0] },
  gasPump: { color: 0xfffaee, intensity: 120, distance: 10, at: [0.28, 3.3, 0] },
}
// FEAT-227 light cull (owner, 2026-11-16: "can we not just cut off the light beyond a certain distance? say 200m away"):
// the light is dark (intensity 0) while no lit place is within POI_LIGHT_CUTOFF_M of the truck: by day it is then out of the
// scene, at night the shader steps over it (light-set.js). Shaded all the same it was 3.1 to 4.1 % of the GPU's active cycles.
const POI_LIGHT_CUTOFF_M = 200
const _poiLight = new THREE.PointLight(0xffffff, 0, 1, 2)
_poiLight.name = 'station'
scene.add(_poiLight)
/** The light's settings at POI `q`, or undefined where it has none. DEC-844: mom's porch is one more place it goes, while her lamp is lit. */
const _poiLightAt = (q) => _homeLamps.get(q.id)?.porchLit ? PORCH : POI_LIGHT[q.modelKey]
function _placePoiLight () {
  const vp = vehicleState.position
  let best = null, bd = POI_LIGHT_CUTOFF_M ** 2
  for (const q of poiSystem.list()) if (_poiLightAt(q)) { const d = (q.x - vp.x) ** 2 + (q.z - vp.z) ** 2; if (d < bd) { bd = d; best = q } }
  if (!best) { _poiLight.intensity = 0; return }
  const L = _poiLightAt(best), w = dropZoneWorld(best, { x: L.at[0], z: L.at[2] })
  _poiLight.position.set(w.x, best.baseY + L.at[1], w.z)
  _poiLight.color.setHex(L.color); _poiLight.intensity = L.intensity; _poiLight.distance = L.distance
}
const serviceScreen = new ServiceScreen(serviceCenter, vehicleState, {
  // The shop still posts work (FEAT-167). FEAT-197 / FEAT-252: the top Jobs button,
  // "go to jobs", hands the brake to the offers — the offer card over the map, as parking does elsewhere —
  // and their decline comes back to this screen (_declineOffer).
  // BUG-291's rule here too: none while a job is in hand (the shop itself stays open, DEC-051).
  jobs: () => _servicePoi && !_jobHeld() ? _takeableOffers(_servicePoi.id, daySystem.clockH()) : [],
  openJobs: () => {
    const offers = serviceScreen.jobs()
    if (!offers.length) return
    missionSystem.enterFromPoi(_servicePoi, offers, _planOffer)
    _jobsShop = _servicePoi
  },
  say: (t) => _say(t),   // FEAT-400: what a fit changed, when the checkout closed the shop
  openDiagnostics: () => damageScreen.open(),   // FEAT-212: Maintenance's first item, the V-key screen over the shop's
  nowH: () => daySystem.clockH(),
  outlook: (h) => { const o = h > 0 ? daySystem.outlookAfter(h) : null; _previewJob(o); return o && outlookLine(o, inventorySystem.spoilingIn(h)) },   // FEAT-372
  eatPreview: _previewEat,   // FEAT-362: hovering / highlighting a food on the shelf draws the post-meal hunger, as the inventory's eat does
  // A front three-quarter view of the parked truck while the screen is open (owner, 2026-10-22): the
  // orbit's bearing is the nose turned 40° aside, far enough back to hold the whole truck. A drag still
  // orbits it; closing hands the view back to the chase cam. The truck stays put on its own: the
  // latched handbrake holds it through a preview's resettle (a lift on and off fifteen times moved it
  // 6 mm on a flat pad, headless).
  // FEAT-178 (owner, 2026-11-06: "the camera snaps to an inside corner of the service bay looking at the car"): parked on
  // the service station's lift, the view is the model's own `camera` — its eye and look, as the same orbit's bearing,
  // pitch and radius about the look point, so a drag still orbits from there.
  onView: (on) => {
    if (!on) { setCameraFocus(null); return }
    const c = _servicePoi?.camera   // the screen opens only parked in the box (_serviceInReach)
    if (c) {
      const at = ([x, y, z]) => ({ ...dropZoneWorld(_servicePoi, { x, z }), y: _servicePoi.baseY + y })
      const e = at(c.eye), l = at(c.look)
      const view = (e, l) => { const dx = e.x - l.x, dy = e.y - l.y, dz = e.z - l.z, r = Math.hypot(dx, dy, dz)
        return { p: l, theta: Math.atan2(dx, dz), phi: Math.asin(dy / r), radius: r } }
      // FEAT-220: the camera is locked to these (the wall hides the truck from a free orbit); C / right-stick click cycles.
      setCameraViews([view(e, l), ...(_servicePoi.cameraViews ?? []).map(v => view(at(v.eye), at(v.look)))])
      return   // each viewpoint is a cut (camera.js), no glide in from the chase position, through the bay's wall
    }
    const p = vehicleState.position, f = new THREE.Vector3(0, 0, -1).applyQuaternion(vehicleState.quaternion)
    setCameraFocus({ x: p.x, y: p.y, z: p.z }, { theta: Math.atan2(f.x, f.z) + 0.7, radius: 7.5 })
  },
})
_menu('service', () => serviceScreen.isOpen, () => serviceScreen.close())   // a full cart is discarded: no silent charge (FEAT-212)

/** The auto shop the truck is parked by, or null. Not while an offer is up (that owns the brake). */
function _serviceInReach () {
  if (!storySystem.isActive() || storySystem.isEntering()) return null
  if (['generating', 'offer'].includes(missionSystem?.state)) return null
  // BUG-195: a finished job's result card resolves BEFORE the shop opens (owner, 2026-11-17). The item choice on it
  // is charged off the wallet (_takeItem) and needs room in the truck, so a purchase made first could take either
  // away. Only this ordering: with no result card up the shop is open as ever (DEC-051).
  if (missionSystem?.state === 'done' || paperRouteSystem?.state === 'done') return null
  // FEAT-326: the expedition camp's shelf opens from its camp card (_campCard), not on the brake.
  const q = poiSystem.list().find(q => SHOP_TYPES.has(q.type) && q.type !== 'expeditionCamp' && !q.hidden && _inPoiSpot(q))
  // FEAT-104: a storefront's shop too, except on the tutorial's firing day (the givers' rule, _poiInReach) — but for
  // the snack's station at its stop (DEC-304).
  if (!SHOP_TYPES.has(q?.type) || (q.type !== 'autoShop' && _firingDay() && (q !== _gasShop() || storeShut(_dayStop())))) return null
  return q   // FEAT-178: on the lift (its park box), not just near
}

/** Open the screen of `shop` (a SHOP_TYPES POI): its service screen, or a storefront's (FEAT-104). Returns `store`. */
function _openShop (shop) {
  _servicePoi = shop
  const store = shop.type !== 'autoShop'
  if (!store && !_tutDrive() && inventorySystem.list().some(r => r.flat)) hintFire('spareFlat')   // FEAT-400
  serviceScreen.open(_tutWork(shop.id) ? 'Work' : offerBoard?.poiName(shop.id) ?? (store ? 'Store' : 'Auto shop'), store)
  return store
}

/**
 * The offer card's DECLINE (its button, and Esc / pad B through _cardBackButton) — and the dinner invitation's.
 * FEAT-197: offers put up by a shop's "go to jobs" go back to that shop's screen while the
 * truck is still parked there. Space (the brake release) declines without this: it drives off.
 */
function _declineOffer () {
  const shop = missionSystem.state === 'offer' ? _jobsShop : null
  _jobsShop = null
  missionSystem.exit()
  if (!shop || _serviceInReach()?.id !== shop.id || !vehicleState.parked) return
  _openShop(shop)
}

// BUG-187: the parked offer cards (a giver's, Larry's route) are menus of the place the truck stands at, like the pump:
// the map's open (M / View) shuts them, and so does every transition. They come back as ever, on the next brake pull.
// The tutorial scenario's round IS its card, and a quick job's offer (no POI) rides on the map, so neither registers.
_menu('offers', () => (missionSystem?.state === 'offer' && !!missionSystem.mission?.fromPoi) || (!_paperScenario && paperRouteSystem?.state === 'offer'),
  () => { _jobsShop = null; if (missionSystem.state === 'offer') missionSystem.exit(); else paperRouteSystem.decline() })

// FEAT-61: the character channel. No deps — it owns a queue and a once-per-run seen set, and this
// file owns the DOM (the mission-panel pattern).
const dialogueSystem = new DialogueSystem(PHONE)   // DEC-354: phone calls framed (ring, <click>)
dialogueSystem.covered = () => ['offer', 'done'].includes(missionSystem?.state) || ['offer', 'done'].includes(paperRouteSystem?.state)   // FEAT-400: the other cards it is placed clear of (tut-gate.js placeCard)

initDialogueView({ dialogueSystem, damageScreen, inventoryScreen, setCardHold: (v) => { _cardHold = v } })   // QUAL-38 step 3: after the screens it shuts exist

// ── FEAT-61: the throw ────────────────────────────────────────────────────────
// Hold F to aim, release to throw. The mission (Phase E) consumes landing points; this section only
// produces them, which is why the ballistics live in throw.js and can be gated without a renderer.
// Where the reticle sits, as a fraction of screen height from the top. NOT centered (owner,
// 2026-08-05): a throw is an arc, so the point you want to hit is above the point the camera looks
// at, and a centered reticle made you aim at the ground in front of the truck. Everything that
// consumes the aim direction unprojects THROUGH this point, so the reticle cannot lie about where
// the paper is going.
const AIM_RETICLE_Y = 0.25
const _thrownRolls = []          // papers lying where they came to rest, oldest first — see THROWN_ROLL_CAP
const THROWN_ROLL_CAP = 40       // papers left lying around before the oldest is reclaimed. A route
                                 // is at most 15 customers plus spares, so this holds a whole route
                                 // and then some; the cap exists so a debug session throwing all
                                 // afternoon cannot leak meshes.
// FEAT-277: the papers in the air or still settling are engine bodies (throw.js PaperThrows on the debris path);
// stepped by _paperStep on the fixed step, each one leaves them for _thrownRolls when it comes to rest.
const paperThrows = new PaperThrows(debrisSystem)
let _aimHoldFlight = null        // the newest paper: the camera holds the aimed view until it rests
const _aimDir = new THREE.Vector3()
const AIM_HOLD_S = 0.5           // s the camera stays on the aimed angle AFTER the paper comes to rest
let _throwReadoutTimer = 0
let _aimHoldTimer = 0
// The cursor's last known position, so entering aim mode can seed the drag origin and the first
// mousemove is a delta of zero. Without it the view snaps by however far the pointer had drifted
// since the last real drag.
let _lastCursorX = 0, _lastCursorY = 0
document.addEventListener('mousemove', e => { _lastCursorX = e.clientX; _lastCursorY = e.clientY })

// FEAT-326 (DEC-528): during an attempt the top readout is the road left to the cut-off party, in the mission readout's place
// (#mission-hud); the charges and, from 90 s left, the countdown are rows of the mission terms box (#job-promise, _bossRows).
// "no overlay regarding the slides other than the charge counter". Written only when the text changes.
const BOSS_COUNT_S = 90   // DEC-528: "countdown shows up at 90s remaining" ([DEFAULT] real seconds)
let _bossHudText = ''
function _paintBossReadout () {
  const hud = document.getElementById('mission-hud')
  if (!hud) return
  const live = _bossLive() && storySystem.isActive() && !!_boss.route, p = vehicleState.position
  const text = live ? `${formatDistance(routeLeftM(_boss.route, p.x, p.z))} to the cut-off party` : ''   // PLACEHOLDER words
  if (text === _bossHudText) return
  if (!text && _bossHudText) { _bossHudText = ''; _renderMissionUI(); return }   // the attempt ended: the readout goes back to its owner
  _bossHudText = text
  hud.style.display = 'block'; hud.classList.remove('mh-bad')
  ;(hud.querySelector('.hud-text') ?? hud).textContent = text
}
/** Real seconds left in a live attempt (to CLOCK.endH), or null. */
const _bossLeftS = () => _bossLive() && _boss.deadlineH != null ? Math.max(0, _boss.deadlineH - daySystem.clockH()) * DAY_PARAMS.dayLengthSec / 24 : null
/** DEC-528: the attempt's rows in the mission terms box: the countdown (from BOSS_COUNT_S left, the courier Clock row's form) and the charges. */
function _bossRows () {
  const rows = [], left = _bossLeftS()
  if (left != null && left <= BOSS_COUNT_S) {
    const mm = Math.floor(left / 60), ss = Math.floor(left % 60)
    rows.push({ label: 'Clock', what: `the crew calls it in ${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` })   // PLACEHOLDER words
  }
  // FEAT-342 (DEC-567): the box is plain text now (no tone, no struck-out row), so the charge's state rides the line itself.
  if (left != null && left > BOSS_COUNT_S) rows.unshift({ label: 'Due', what: formatDue(_boss.deadlineH) })   // FEAT-380: the cut-off hour on the card all attempt long (the owner never saw a limit before the 90 s countdown); the courier's own words
  const n = bossSlide.charges
  const next = !bossSlide.active || n <= 0 ? null : bossSlide.cooldown > 0 ? `next in ${bossSlide.cooldown.toFixed(1)} s` : `ready · ${keycap('F', padRoleName('throw'))}`
  rows.push({ label: 'Charges', what: next ? `${n} · ${next}` : `${n}` })
  return rows
}

/** Show the landing readout for a moment, then let it fade out of the way. */
function _showThrowReadout (html) {
  const el = document.getElementById('throw-readout')
  if (!el) return
  el.innerHTML = html
  el.style.display = 'block'
  clearTimeout(_throwReadoutTimer)
  _throwReadoutTimer = setTimeout(() => { el.style.display = 'none' }, 2600)
}

/**
 * Where a throw leaves the truck, world space: `up` m over the truck's origin and `out` m along the aim — above the cab, because
 * from the origin a flat throw clips the truck's own roof on the first step and lands on the bonnet. BUG-354: from the
 * cockpit it leaves by the side window the aim is on, at the driver's eye height, where his sight line through the reticle
 * crosses the window (or at the window's nearer end), so it goes where he aims.
 */
const WINDOW_OUT = 1.3                      // m from the centerline, clear of the truck: its half width (CHASSIS_PROFILE slabHalfW 0.85) + a paper's half length (0.42)
const WINDOW_Z0 = -0.6, WINDOW_Z1 = 0.4     // m, body space: the door window's front and back ends
function _launchPoint (out, up) {
  const p = vehicleState.position, q = vehicleState.quaternion
  if (getCameraMode() !== 'cockpit') return { x: p.x + _aimDir.x * out, y: p.y + up, z: p.z + _aimDir.z * out }
  const inv = q.clone().invert(), aim = _aimDir.clone().applyQuaternion(inv)
  const at = camera.position.clone().sub(p).applyQuaternion(inv), x = aim.x < 0 ? -WINDOW_OUT : WINDOW_OUT   // `at`: the eye, body space
  at.z = Math.min(WINDOW_Z1, Math.max(WINDOW_Z0, at.z + (x - at.x) * aim.z / (aim.x || 1e-9)))
  at.x = x
  return at.applyQuaternion(q).add(p)
}

// Aim THROUGH the reticle, not along the camera's own forward axis. The reticle sits a quarter of
// the way down the screen, so those two directions are ~15° apart — using the camera axis is what
// made the throw land short of everything you were pointing at.
function _takeAim () { _aimDir.set(0, 1 - 2 * AIM_RETICLE_Y, 0.5).unproject(camera).sub(camera.position).normalize() }

/**
 * BUG-354: from the cockpit a quarter down the screen is the roof lining, so there the reticle marks the spot the throw will
 * land on, seen through the glass; the throw itself is the same. The truck's speed carries that spot forward, so it can leave
 * the frame: the reticle then waits at the edge it left by. A spot below the window sill (a bank falling away) keeps it on the
 * sill, never on the door or the seat. Every other view keeps the fixed point (index.html).
 */
const WINDOW_X = 0.85, WINDOW_SILL_Y = 0.47   // m, body space: the door glass, and a ring's radius above its lower edge
const _ringAt = new THREE.Vector3(), _ringEye = new THREE.Vector3(), _ringQ = new THREE.Quaternion()
const _ringRay = { collidesWith: GROUP_TERRAIN | GROUP_ROAD | GROUP_STATIC }
const _solidBetween = (a, b) => physicsEngine.castRay(a, { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }, 1, _ringRay)?.point ?? null
function _placeReticle () {
  const rt = document.getElementById('aim-reticle')
  if (!rt || rt.style.display !== 'block') return
  if (getCameraMode() !== 'cockpit') { rt.style.left = rt.style.top = ''; return }
  camera.updateMatrixWorld()
  _takeAim()
  const paper = !bossSlide.active && (RANGER_PARAMS.throwProjectile ?? 'paper') === 'paper'
  _ringAt.copy(landingSpot(_launchPoint(), launchVelocity(_aimDir, vehicleState.velocity), _solidBetween, paper ? THROW_PARAMS.dragK : 0))
    .sub(camera.position).applyQuaternion(_ringQ.copy(vehicleState.quaternion).invert())   // from the eye, body space
  _ringEye.copy(camera.position).sub(vehicleState.position).applyQuaternion(_ringQ)
  const at = (Math.sign(_ringAt.x) * WINDOW_X - _ringEye.x) / _ringAt.x   // how far along that sight line the side window is
  if (at < 1) _ringAt.y = Math.max(_ringAt.y, (WINDOW_SILL_Y - _ringEye.y) / at)
  _ringAt.applyQuaternion(vehicleState.quaternion).add(camera.position).applyMatrix4(camera.matrixWorldInverse)
  _ringAt.z = Math.min(_ringAt.z, -0.1)   // behind the eye: off the side it is on
  _ringAt.applyMatrix4(camera.projectionMatrix)
  const pct = (v) => `${Math.min(97, Math.max(3, 50 + 50 * v))}%`
  rt.style.left = pct(_ringAt.x); rt.style.top = pct(-_ringAt.y)
}

/**
 * Throw a roll from the truck along the camera's aim. FEAT-277: it is an engine body now (throw.js PaperThrows),
 * so it hits walls, porches and props, slides, and scores where it comes to REST (_paperStep).
 *
 * The paper STAYS on the ground (owner, 2026-08-05). That is the feedback: a route you have driven
 * reads back as a trail of papers on porches and in ditches, and you can see the one you fluffed.
 * The mesh left lying is the body's own, posed where it came to rest, so it sits exactly where the
 * number came from. Returns the flight, or null when no paper flew (the model is still loading).
 */
function _throwRoll () {
  hintUse('paperThrow')   // FEAT-395
  _takeAim()

  // FEAT-326 PROTOTYPE: while a boss slide stands, the throw is a charge (no paper spent, nothing scored).
  if (bossSlide.active) {
    if (bossSlide.throwCharge(_launchPoint(1.6, 1.6), launchVelocity(_aimDir, vehicleState.velocity)))
      runLog.on && runLog.event('bossCharge', { left: bossSlide.charges })   // FEAT-242
    return null   // refused while the delay runs or when none are left; the Charges row (_bossRows) says which
  }

  // FEAT-36/FEAT-48: debug projectile selector. Barrels and rocks are DYNAMIC ENGINE BODIES too, with
  // no scoring: the engine flies them, bounces them and lets you drive over them (the whole point).
  if ((RANGER_PARAMS.throwProjectile ?? 'paper') !== 'paper') {
    debrisSystem.spawn(RANGER_PARAMS.throwProjectile, _launchPoint(1.6, 1.6), launchVelocity(_aimDir, vehicleState.velocity))
    return
  }

  return paperThrows.throw(_launchPoint(1.2, 1.5), launchVelocity(_aimDir, vehicleState.velocity))
}

/**
 * FEAT-277: the papers' fixed-step half, right after the engine step. The first touch plays the slap (FEAT-64);
 * a paper at rest joins the trail on the lawn and is scored where it lies.
 */
function _paperStep () {
  if (!paperThrows.live.length) return
  for (const e of paperThrows.step(PHYSICS_DT)) {
    if (e.type === 'contact') { playPaperSlap(); continue }
    _thrownRolls.push(e.mesh)
    while (_thrownRolls.length > THROWN_ROLL_CAP) scene.remove(_thrownRolls.shift())
    if (e.f === _aimHoldFlight) {
      _aimHoldFlight = null
      clearTimeout(_aimHoldTimer)
      _aimHoldTimer = setTimeout(() => setAimMode(false), AIM_HOLD_S * 1000)
    }
    _scoreLanding(e)
  }
}

/**
 * Score one paper where it came to rest, and show it.
 *
 * ON A ROUTE, the paper route owns the answer: it credits a specific customer once, spends the
 * inventory, and decides whether that was the last paper. Off a route a practice throw reads nothing:
 * DEC-398, no house is a target off a round, so none is scored or named (it used to score the nearest
 * customer in the region — an invisible one).
 */
function _scoreLanding (hit) {
  const R = POI_PARAMS.poiHouseTargetR
  const scored = paperRouteSystem.recordLanding(hit.x, hit.z)
  if (scored) {
    if (scored.credited) {
      // DISTANCE THEN DOLLARS (owner, 2026-08-14). Accuracy is what the throw pays for now, so the
      // read-out quotes the money it just earned rather than a percentage the player has to convert
      // in their head. `scored.pay` is banked money — the fare is not in it, because that depends
      // on when you finish and the route can still take it back.
      // FEAT-282: the word and its color, then the dollars: "great accuracy - $0.12", "bullseye - $0.12".
      const t = accuracyTier(scored.q, scored.dist)
      _showThrowReadout(`<span style="color:${t.color}">${t.word}${t.word === 'bullseye' ? '' : ' accuracy'} - $${formatMoney(scored.pay)}</span>`)
    } else if (scored.already) {
      // Not a failure — a paper spent. Saying so is the difference between "that did nothing" and
      // "you already did this one", and only one of those tells you to drive on.
      _showThrowReadout('<span style="color:var(--text-dim)">they already have one</span>')
    } else if (scored.dist < 25) {
      _showThrowReadout(`<span style="color:var(--warn)">missed by ${formatDistance(scored.dist - R, { ftStep: 1 })}</span>`)
    } else {
      // ON A ROUTE, A THROW ALWAYS ANSWERS. The distance gate above is right for a practice throw
      // in open country — but during a route, silence is indistinguishable from a broken mission,
      // which is exactly how this read as one (owner, 2026-08-09).
      _showThrowReadout('<span style="color:var(--warn)">nobody on your route lives there</span>')
    }
  }
}

/** Drop every paper — leaving the region, or putting a finished route down. */
function _clearThrownRolls () {
  for (const r of _thrownRolls) scene.remove(r)
  _thrownRolls.length = 0
  // …including the ones still in the air or settling: they leave unscored.
  for (const r of paperThrows.clear()) scene.remove(r)
}

// F is hold-to-aim. keydown repeats while held, and setAimMode is idempotent, so the repeat costs
// nothing; the reticle appears on the first one. Nothing here fires while a briefing is up — that
// listener runs in the capture phase and stops propagation before this one is reached.
// IN STORY MODE, PAPERS ONLY FLY ON A ROUTE (owner, 2026-09-29). Off a route the throw used to
// fall through to the free-roam practice path — scored against the nearest customer, with the
// distance-and-percentage read-out — so a finished round left the player still throwing and still
// being told how accurate they were. Free roam keeps the practice throw (it is how the target
// circles and the ballistics were proved to agree); debris throws are a physics test and stay.
// DEC-616 (owner, 2026-12-03: "Disable throwing while in a menu"): no throw while a menu or window is up, on any device.
// ONE place: _canThrow gates the aim (F down) and the throw (F up); pad.canThrow reads it too, so the pad's reticle and RB
// hold-back drop with it.
function _menuUp () {
  return map2d.isOpen() || pad.menuActive() || pad.cardActive() || document.body.classList.contains('hud-menu-on') || !!_topWindowClose()
    || fuelStop.isOpen || _pauseOpen || dialogueSystem.holding
}
function _canThrow () {
  if (_menuUp()) return false
  const throwingPaper = (RANGER_PARAMS.throwProjectile ?? 'paper') === 'paper'
  return bossSlide.active || !throwingPaper || !storySystem.isActive() || paperRouteSystem.isRunning()   // FEAT-326 PROTOTYPE: charges
}

// FEAT-133: the PAD's throw (owner, 2026-10-19). On a running paper route, rolling above 5 mph or
// beside a house still owed a paper, the right stick aims — the reticle rises while it is steering
// the view — and an RB TAP throws (gamepad.js holds the press back to tell it from a handbrake hold; DEC-616: in 'do not be late' it is A).
// A route only, never free roam: there the stick is just looking around (B hold still practises).
// The speed / owed-house gate keeps a tap at rest a PARK, except right at a customer's door.
const PAD_THROW_MIN_SPEED = 2.235   // m/s = 5 mph
const PAD_THROW_NEAR_M    = 30      // m to a customer still owed a paper
// FEAT-326 PROTOTYPE (DEC-496, "rb should throw the charges"): while a boss slide stands an RB tap throws a charge at any
// speed and with no stick aim needed (the reticle stays up); a hold past throwTapMs is still RB's drive role.
pad.canThrow = () => {
  if (!_worldInit || _simHeld || map2d.isOpen() || getCameraMode() === 'freecam' || _menuUp()) return false
  if (bossSlide.active) return true
  if (!paperRouteSystem.isRunning()) return false
  const v = vehicleState.velocity, p = vehicleState.position
  return Math.hypot(v.x, v.z) > PAD_THROW_MIN_SPEED || paperRouteSystem.owedWithin(p.x, p.z, PAD_THROW_NEAR_M)
}
pad.throwReady = () => pad.active && (isPadLooking() || bossSlide.active) && pad.canThrow()
pad.cardHolds = () => dialogueSystem.holding || pad.cardLive()   // FEAT-288: B turns a press-any-key card (gamepad.js)
// BUG-342: a live card is cleared by a press in EVERY state: by A / Enter with nothing open; over a screen, the map or the pause
// menu, whose A / Enter is its own, by the back button (B / Esc), before it backs out of anything. True when it turned one.
pad.cardTurn = () => {
  if (!pad.cardLive()) return false
  if (!_dlgFill()) { dialogueSystem.advance(); _renderDialogue() }
  return true
}
pad.cardUnder = () => pad.cardLive() && (pad.cardActive() || pad.mapActive() || pad.menuActive())
pad.cardKey = () => cardButton(damageModel.manualBox, pad.cardUnder())   // DEC-870
pad.cardLive = () => !!dialogueSystem.current()?.live && !dialogueSystem.waiting             // FEAT-403 (DEC-804): …and a live one, early, as Enter
let _padReticle = false   // the pad's aim put the reticle up
// FEAT-389: F2 hides the UI (a screenshot view); F2 again brings it back.
document.addEventListener('keydown', e => {
  if (e.key === 'F2' && !e.repeat) { e.preventDefault(); document.body.classList.toggle('ui-hidden') }
})
document.addEventListener('keydown', e => {
  if (e.key !== 'f' && e.key !== 'F') return
  if (e.ctrlKey || e.metaKey || e.altKey) return
  // Not while the world is still building (storySystem is declared after the cold-spawn await, so
  // _canThrow would throw on it) and not behind the menu/loading stage.
  if (!_worldInit || _simHeld) return
  if (getCameraMode() === 'freecam') return    // the dev camera owns its own look; every driving view throws (BUG-354)
  if (!_canThrow()) return                     // no reticle either: nothing to aim with
  clearTimeout(_aimHoldTimer)                  // re-aiming during the post-throw hold keeps the view
  setAimMode(true, _lastCursorX, _lastCursorY)
  const rt = document.getElementById('aim-reticle')
  if (rt) rt.style.display = 'block'
})
document.addEventListener('keyup', e => {
  if (e.key !== 'f' && e.key !== 'F') return
  if (!isAiming()) return                       // never aimed (wrong camera mode) — never throws
  const rt = document.getElementById('aim-reticle')
  if (rt && !_padReticle) rt.style.display = 'none'
  // The route ended while F was held (the last paper landed): drop the aim, throw nothing.
  if (!_canThrow()) { setAimMode(false); return }
  // On a route, a throw costs a paper — and an empty truck cannot throw. Spent at RELEASE, not at
  // the landing: a paper in the air is a paper you no longer have. Off a route there is no
  // inventory and practice throws are free.
  // FEAT-36: debris throws (barrel/rock via the debug selector) are physics tests — they never
  // spend, refund, or score papers, even mid-route.
  const throwingPaper = (RANGER_PARAMS.throwProjectile ?? 'paper') === 'paper'
  const onRound = throwingPaper && paperRouteSystem.isRunning()
  if (onRound && !paperRouteSystem.takePaper()) {
    _showThrowReadout('<span style="color:var(--warn)">out of papers</span>')
    setAimMode(false)
    return
  }
  const hit = _throwRoll()
  if (hit && throwingPaper) playPaperThrow()   // FEAT-64: whoosh now; the slap plays on the first touch (_paperStep)
  // No flight (the model still loading in the first seconds of a cold boot) means no throw happened —
  // nothing will ever score, so the paper goes back in the truck.
  if (onRound && !hit) paperRouteSystem.refundPaper()
  // HOLD THE VIEW (owner, 2026-08-05). Snapping back to the follow camera the instant F comes up
  // yanks the throw out of frame before you can see where it went. Stay on the aimed angle until the
  // newest paper comes to rest, plus a beat (_paperStep rearms the timer then); the timeout here is the
  // longest a paper can take. Rearmed on every throw, so a quick second throw extends the hold.
  // Debris (barrel/rock) is not tracked to rest — hold ~1.5 s so the launch stays in frame.
  clearTimeout(_aimHoldTimer)
  _aimHoldFlight = throwingPaper ? hit : null
  _aimHoldTimer = setTimeout(() => setAimMode(false), ((throwingPaper ? (hit ? THROW_PARAMS.maxFlightS : 0) : 1.5) + AIM_HOLD_S) * 1000)
})

// BUG-342: Esc (the pad's B sends it) clears a live card over whatever is open, then backs out of it. On window, ahead of the map's own keys.
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !e.repeat && pad.cardUnder()) { e.preventDefault(); e.stopImmediatePropagation(); pad.cardTurn() }
}, true)

// Press-any-key advances, and the key goes NOWHERE else. Capture phase on document, which runs
// before every other keydown listener in the project (camera.js, vehicle.js, debug.js and the
// handlers further down this file all bind bubble-phase on document) — so a briefing cannot be
// driven through, paused out of, or logged over. Cards only appear while parked, but "only" is not
// a guarantee worth relying on.
document.addEventListener('keydown', e => {
  if (dialogueSystem.waiting) return   // FEAT-400: Enter is the offer's
  // FEAT-403 (DEC-804): a live card (read while driving) needs no press; Enter (the pad's B) turns it early, every other
  // key drives on under it.
  if (dialogueSystem.current()?.live) {
    if (e.key !== 'Enter' || e.repeat || pad.cardUnder()) return
    e.preventDefault(); e.stopPropagation()
    pad.cardTurn()
    return
  }
  if (!dialogueSystem.holding) return   // DEC-359: a card that waits for an action lets every key through
  if ((e.key === 'm' || e.key === 'M') && _tutDrive()) return   // FEAT-170: M is the skip's hold (below)
  if (e.repeat) return                                          // held key ≠ several presses
  if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return  // a modifier alone is not a press
  e.preventDefault()
  e.stopPropagation()
  if (_dlgFill()) return   // a card still streaming in fills first
  dialogueSystem.advance()
  _renderDialogue()
}, { capture: true })

// …and a click advances too (owner, 2026-08-05). "Press any key" is a keyboard idiom, and a hand
// already on the mouse should not have to move. Same capture-phase swallow, for the same reason:
// the click that advances a card must not also start a camera drag underneath it.
document.addEventListener('mousedown', e => {
  if (!dialogueSystem.holding) return
  if (e.target.closest?.('.lil-gui')) return    // the debug panel keeps working during a briefing
  if (e.button === 2 && _firingCam) return      // FEAT-288 P6: a right drag turns the firing's orbit (camera.js), not the card
  e.preventDefault()
  e.stopPropagation()
  if (_dlgFill()) return
  dialogueSystem.advance()
  _renderDialogue()
}, { capture: true })

// Eyelid overlay drive (FEAT-47). Elements cached once; the frame loop writes nothing but the two
// transforms. f = 0 → lids fully retracted off-screen, f = 1 → shut. The lids sit off-screen at
// rest, so the overlay costs a composited layer and nothing else while no blink is running.
const _dozeTopLid = document.querySelector('#doze-overlay .lid-top')
const _dozeBotLid = document.querySelector('#doze-overlay .lid-bottom')
let _dozeLastF = -1
const _dozeVig = document.querySelector('#doze-overlay .vignette')
let _dozeLastV = -1
function _updateDozeOverlay (f) {
  if (!_dozeTopLid || f === _dozeLastF) return   // skip the DOM write when nothing moved
  _dozeLastF = f
  // FEAT-400: the first time the lids close in a run says what the black bars are (the seen set rides the save). Not in the tutorial:
  // there the drive is home to mom, who explains energy herself (DEC-357).
  if (f > 0 && !dialogueSystem.has('first-blink') && !_tutDrive()) {
    dialogueSystem.restoreSeen(['first-blink'])
    _say("You're falling asleep. Find a place to camp.")
  }
  const pct = (1 - f) * 100
  _dozeTopLid.style.transform = `translateY(${-pct}%)`
  _dozeBotLid.style.transform = `translateY(${pct}%)`
}

/**
 * Open (or close) the map framed on a route.
 *
 * Shared by the POI job and the paper route (FEAT-61): both want the same thing at the same
 * moment — "here is the work, look at it before you commit". Taking `markers` as an argument
 * rather than reading one system means the second caller was a parameter, not a copy.
 *
 * The offer panel is z 95 and the map canvas z 90, so accept/decline stay on top and clickable —
 * the map is a backdrop to the offer, not a modal over it.
 */
function _setMapOpen (open, mk) {
  if (!open) { map2d.hide(); return }
  map2d.show()
  // Frame the whole job so the route reads at a glance instead of running off the edge.
  if (mk?.poly?.length) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
    for (const p of mk.poly) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.z < z0) z0 = p.z; if (p.z > z1) z1 = p.z }
    map2d.frameBounds(x0, z0, x1, z1)
    // The mission plans over a wider network than the map streams by default, so tell the map how
    // far it has to build. Otherwise the route runs past the edge of the drawn network and looks
    // like an invented road.
    const car = vehicleState.position
    const reach = Math.max(
      Math.hypot(x0 - car.x, z0 - car.z), Math.hypot(x1 - car.x, z1 - car.z),
      Math.hypot(x0 - car.x, z1 - car.z), Math.hypot(x1 - car.x, z0 - car.z))
    map2d.setRadiusTarget(reach + 300)
  }
}

/** DEC-573: an offer card's "go to map". The map is open behind the card already, so the card is what goes: put away (index.html
 *  .card-away) until Esc / B (_topWindowClose) or the map closing brings it back, the sheet framed on the whole route. */
function _goToMap (mk) { _setMapOpen(true, mk); document.body.classList.add('card-away') }

// Which system owns the result card currently on screen — set by whichever card last rendered in
// its 'done' state. The felt/export buttons are shared DOM, so without this they would always ask
// the POI mission system and a finished paper round would silently export the previous job.
// Declared up here because BOTH card renderers assign it, and they live above the handler.
let _exportSource = null

/**
 * Show the ONE calibration form on whichever result card is up, MOVING the node rather than
 * duplicating it (FEAT-30; paper route added 2026-08-17).
 *
 * The bug this fixes, because it is invisible from the code that had it: `#mp-export-row` is a
 * child of `#mission-panel`, and `#paper-panel` is a SIBLING of that, not a face of it. So setting
 * the row's own `display` while the paper card is up did exactly nothing — its parent was hidden.
 * A finished round showed earnings and a continue button and no form at all.
 *
 * Moving the node keeps one form, one set of inputs and one set of click listeners (listeners
 * survive appendChild), which is what stops the two mission types drifting into two calibration
 * forms that ask subtly different questions.
 */
// NOTE, because it cost a shipped bug: these two are MODULE-scope helpers and the card renderers'
// `show()` is NOT — every `show` in this file is a `const` local to one render function. An earlier
// cut of these called `show(row, …)` and threw a ReferenceError the instant a round finished, which
// aborted _renderPaperUI midway: the body had already been written, so the card LOOKED fine while
// the form never mounted and the buttons kept the previous render's labels. The display write is
// therefore inline here, with no dependency on anything a renderer happens to have in scope.
// (test/paper-route.mjs pins that these helpers never call `show(`.)
function unmountExportRow (panelId) {
  const row = document.getElementById('mp-export-row')
  // Ownership-guarded on purpose. Both card renderers run on their own schedules, so an
  // unconditional hide here lets the IDLE paper renderer tear the form off a live POI result card
  // (and vice versa). Only the panel currently holding the node may hide it.
  if (row && row.parentElement?.id === panelId) row.style.display = 'none'
}

// R-13: the FEAT-30 calibration form (name, note, "how fast did you feel") is instrumentation. It
// buried the payoff under a questionnaire on every result card, so in story mode it shows only while
// the debug panel is open — where the par-fitting sessions that need it already live. Free roam and
// Quick Job keep it as before.
function mountExportRow (panelId, beforeId) {
  const row = document.getElementById('mp-export-row')
  const panel = document.getElementById(panelId)
  if (!row || !panel) return
  if (storySystem?.isActive() && _gui?.domElement.style.display === 'none') { row.style.display = 'none'; return }
  const before = beforeId ? document.getElementById(beforeId) : null
  if (row.parentElement !== panel || (before && row.nextElementSibling !== before)) {
    panel.insertBefore(row, before)
  }
  row.style.display = 'block'
}

// ── Story mode (beta): par-graded missions ───────────────────────────────────
// The testing harness for the par economy — see src/mission.js and .planning/story-mode/DESIGN.md.
// Entered from the pause menu so a visitor is never dropped into an unfinished mode by default.
// getRoad is a GETTER: roadSystem is swapped on seed regen (see the regen path above).
const _misFwd = new THREE.Vector3()
// Car telemetry for the mission systems. Richer than an arrival check needs: the run export
// records a driven trace, and throttle / brake / steer are what make it useful for fitting
// anything later. ONE reader for the POI job and the paper route, so the two mission types
// cannot drift apart and can share one calibration corpus (FEAT-30).
function _carTelemetry () {
  _misFwd.set(0, 0, -1).applyQuaternion(vehicleState.quaternion)
  return {
    x: vehicleState.position.x, y: vehicleState.position.y, z: vehicleState.position.z,
    speed: Math.hypot(vehicleState.velocity.x, vehicleState.velocity.z),
    heading: Math.atan2(_misFwd.x, _misFwd.z),
    throttle: vehicleState.throttle, brake: vehicleState.brake, steer: vehicleState.steerAngle,
  }
}
missionSystem = new MissionSystem({
  getDetour: () => _jobDetour(),   // BUG-271
  // Missions plan on the PLAY network — the frozen region band story mode built behind its own
  // loading screen (see the header note in mission.js). It is real and CULLED, so a mission can
  // only ever propose roads that actually exist, and there is nothing left to pre-warm.
  getRoad:  () => roadSystem,
  getSeed:  () => worldSeed,
  getCar:   _carTelemetry,
  // FEAT-43: the story region, when one is live. Confines the whole mission inside the wall and
  // anchors the planner window on the region center instead of letting it follow the car. Null in
  // free roam, which leaves Quick Job's original player-centered behavior exactly as it was.
  getRegion: () => storySystem?.region() || _scnRoadsHeld,   // FEAT-381: a storyRoads trial's GPS plans past the band
  teleport: (x, z, heading) => teleportToGround(x, z, heading, 0.5),
  // FEAT-46: accepting a job moves the spawn to where the run begins — the POI pad you're parked on,
  // or the start pin you were just seated at. Taking the job is the commitment, so it is also the
  // checkpoint: reset (R) puts you back on the job you took, not wherever you last happened to stop.
  // Reuses setSpawnHere() so there is ONE spawn-override write path, not a second that could drift.
  setSpawn: () => setSpawnHere(),
  setMapOpen: (open) => _setMapOpen(open, missionSystem?.markers()),
  // FEAT-53: the economy seams. Terms (day tier + rank thresholds) freeze at ACCEPT; a finished
  // POI job settles into the run wallet. Quick Job never settles — it pays nothing by design.
  getTerms: () => economySystem.terms(),
  // FEAT-67: a settled board job — ANY letter, D included — completes its offer, and the slot then
  // waits out that offer's original expiry before re-rolling.
  onSettle: (result, mission) => {
    // FEAT-138 (owner, 2026-10-21): every type ranks on its own axis, against its region's
    // thresholds (economy.js rankTable — the region frozen at accept, never the day).
    const region = mission?.terms?.region ?? 1
    // FEAT-88: a haul pays the ordinary line × the share of the load still in the bed — i.e. the
    // per-bundle rate × the pieces delivered (offer-board.js payMult), base and tip alike, so dumping
    // half the load never pays more. Counted here, at arrival, then the load is gone — the economy
    // only ever sees a scaled payMult, so base + tip still sum to the total and the card stays honest.
    if (mission?.bundles) {
      result.loaded = mission.bundles
      result.aboard = _haul?.mission === mission ? _haulAboard() : 0
      // The letter is the pieces DELIVERED, an absolute count per cargo (FEAT-138).
      result.letter = amountGrade(result.aboard, rankTable('haul', region, 'firewood'))
      mission = { ...mission, payMult: mission.payMult * result.aboard / mission.bundles }
      _haulClear()
    }
    // FEAT-138: freight's letter is the kg DELIVERED. It is strapped (welded), so what arrives is what
    // was loaded: the rank is chosen at the dock, and the job is surviving the drive with it.
    if (mission?.cargoKg && !mission.fragile) result.letter = amountGrade(mission.cargoKg, rankTable('freight', region))
    // DEC-822 (was FEAT-97's condition letter): a fragile job keeps mission.js's TIME letter, like a courier's. The condition it
    // arrived in moves the pay, a dock or the care bonus (economy.js splitPayout), and the deed one step (DEC-848, deedsFor). Read here, before the load comes off.
    if (mission?.fragile) result.health = _freight?.mission === mission && _freight.health ? _freight.health.health : 0
    // FEAT-267 (DEC-399): a demolition job is hurried — lettered on time like courier and the paper round (mission.js
    // gradeRun), and it settles only with every target down, so it pays the whole line. The count rides to the card.
    if (mission?.targets) { const k = _siteCount(mission); result.smashed = k.smashed; result.targets = k.of }
    // FEAT-395 (DEC-713): the tutorial's job pays its rank off TUT_JOB.pay — D the base, the rest the tip — money only (no
    // deed, no mission count: every run starts the same).
    if (mission?.tutPay) {
      const payout = economySystem.addSpot(mission.tutPay[result.letter] ?? mission.tutPay.D)
      offerBoard?.complete(mission.offerId, daySystem.clockH())
      return { payout, base: TUT_JOB.base, tip: payout - TUT_JOB.base, points: 0 }   // FEAT-403: never a zero tip
    }
    // FEAT-103: a requisition line pays nothing and earns no deed. C or better delivers it; a D (late,
    // or too much of the load lost) puts it back on the list unchanged.
    if (mission?.line) {
      const delivered = result.letter !== 'D'
      if (delivered) offerBoard?.complete(mission.offerId, daySystem.clockH(), result.letter)   // the grade, for the win card
      else offerBoard?.abandon(mission.offerId, daySystem.clockH())
      const lines = offerBoard?.lines() ?? []
      // expedition-rewards option 2 (owner, 2026-11-07): a line at A or better hands supplies back for the lines still to go.
      const sup = delivered && 'AS'.includes(result.letter) && lines.some(l => l.state !== 'done') ? LINE_SUPPLY[mission.line] : null
      if (sup?.item) inventorySystem.grant(sup.item, 1, null, 'job:supply')
      if (sup?.freeRepair) runEconomy.freeRepairs = (runEconomy.freeRepairs ?? 0) + sup.freeRepair
      if (sup?.rest) daySystem.setEnergy(daySystem.fullEnergyH())
      result.line = { delivered, done: lines.filter(l => l.state === 'done').length, of: lines.length, supply: sup?.text ?? null,
                      need: mission.bundles ? `${rankTable('haul', region, 'firewood').C}+ bundles`
                        : 'C or better' }
      return { payout: 0, base: 0, tip: 0, points: 0 }
    }
    const s = economySystem.settle(result, mission)
    if (mission?.thingId === 'note') dialogueSystem.restoreSeen(['note-given'])   // FEAT-400: 'beat-note' is due once he drives; the seen set is what the save carries
    // FEAT-199: an earned item is a CHOICE on the result card — the full cash (already paid), or the cash
    // less its cost with the item (the mp-item button). Nothing is granted here. A dine-in meal (the dinner
    // invitation) is never stowed: 'dinner' marks it, and staying is the same choice. The cost is capped at
    // this payout (owner, 2026-11-13), so the choice never goes below $0.
    if (s.award) { s.award.cost = Math.min(s.payout, mission.bonus.cost ?? itemCost(s.award.rewardId)); s.award.stowed = mission.bonus.dineIn ? 'dinner' : null }
    if (mission?.offerId) offerBoard?.complete(mission.offerId, daySystem.clockH())
    return s
  },
  onChange: () => _renderMissionUI(),
  // FEAT-113: the mission clock is world time — a sleep or a time skip spends the tip, the camp
  // pause holds it — and a board job's deadline is read on the same clock. DEC-289: parked under the
  // brake the clock stands still but the job does not (spendParked, from the fixed step).
  getClockH: () => daySystem.clockH(),
})

/** FEAT-103: cards that tell the expedition camp (Larry's call, DEC-236; Katie's, DEC-324) with the camp's true compass
 *  direction from the spawn and its deed gate filled in. */
function _fillCamp (cards) {
  const c = poiSystem.list().find(q => q.type === 'expeditionCamp'), r = storySystem.region()
  const dir = c && r ? bearingWord(c.x - r.x, c.z - r.z) : 'north'
  return cards.map(card => ({ ...card, text: card.text.replace('{dir}', dir)
    .replace('{deeds}', String(ECONOMY_PARAMS.campDeeds)) }))
}
const _runIntro = () => _fillCamp(RUN_INTRO)

// ── FEAT-147/170: the opening — the firing, the tutorial's day, the morning's paycheck, Larry's call ──
// EVERY new story run (the setup page's toggle retired, FEAT-170). The firing is an in-world camera move round the
// burger joint (the foodVendor POI) with the Story cards over it — no scene art (owner, 2026-11-05) —
// so the run starts with the truck parked on the joint's lay-by, at 07:00 on DAY −1 (DEC-299; DEC-159: the
// tutorial's 24 h are the day before free will's day 0). FEAT-184 (DEC-147): the intro ends on a card, play the
// tutorial or skip it (#tut-card). FEAT-229 (DEC-304), DEC-835: played, mom's call sends you off — the FIRING DAY: the GPS
// and the HUD line to each stop in turn (_dayStop), every giver quiet: the station nearest the joint (the pump on her $3, then
// the peanuts from its store), her hand-over and Larry's old pack (DEC-305), Larry's (jobs and the map), and Katie's call
// leaving there (the picnic at the old McGill ranch, DEC-345), the camping area nearest the station on a waypoint (Katie walks
// you through the camp, DEC-346; make camp, eat), Katie's talk there in person
// (the clock to 17:00, DEC-347), the flat halfway home, the
// tow, the shop, home in the dark, her welcome home (DEC-325) and her bed. Any sleep ends it (only hers is offered, DEC-308), as does
// 07:00 reached awake; then the MORNING: breakfast at her table and the last paycheck from her hand (DEC-835) at 07:00, 24 h
// after the firing; then Larry's two cards (LARRY_CALL, DEC-326). The clock is held while driving (clockHeld); each stop
// stamps its time (TUT_STAMPS). Holding M (the pad's View) skips it all at any point before then; a skip lands where
// the played one ends, parked at mom's at 07:00 on day 1 (DEC-874), the paycheck from her hand. Either way, Larry's call and RUN_INTRO (DEC-155),
// and the opening is done.
// DEC-157/158: a run that is not on the tutorial seed plays its intro on its own world; "play" loads the tutorial seed
// (_returnSeed = the run's own) and the tutorial's end loads the run's world back (_returnToRunWorld).
//
// STATELESS ACROSS A RESUME: the legs are dialogue seen-keys (the save carries the seen set): the firing day is "the
// firing seen, the morning not yet", the morning "the morning seen, the paycheck not yet".
// DEC-299 (replacing FEAT-180's dusk opening): 07:00 is 1.5 h after the 05:33 sunrise; free will opens at the same hour.
const OPENING_START = { day: 0, hour: 7 }   // FEAT-170: the firing's clock. DEC-360: the tutorial is day 0, free will opens day 1 (every run's first day; was −1 / 0)
// FEAT-184 (DEC-159, the exact-24h default): free will opens 24 h after the firing — the paycheck's clock and a skip's floor.
const FREE_WILL = { day: OPENING_START.day + 1, hour: OPENING_START.hour }
const FREE_WILL_H = (FREE_WILL.day - 1) * 24 + FREE_WILL.hour   // as daySystem.clockH() reads it
let _openingRun = false   // onRegionLive → go-live: this new run plays the opening
// FEAT-184 (DEC-157/158): while a run plays its tutorial on the tutorial seed, the run's own world to load back at the
// tutorial's end (the run save carries it); null otherwise.
let _returnSeed = null
let _tutHopLog = null   // QUAL-41 LIFE-05: the run's log series across the hop to the tutorial seed (onRegionLive appends to it)
// FEAT-241: the run's factory paint id (null = today's colour: free roam, the menu, the tutorial). Rolled at a new story
// run's go-live, saved in the run save; a seed reroll and a tutorial round trip keep it (see _startStory).
let _runPaint = null
// DEC-158 is read as later runs only: the first playthrough ever (on the tutorial seed, DEC-149) stays on it. The switch:
// true gives a run that plays the tutorial on the tutorial seed a random world back at its end too.
const TUT_SEED_RETURNS = false
let _firingCam = null     // { p, theta, phi, idle } while the firing's cards are up (FIRING_CAM, data/tutorial.js)
let _eveningGuide         // undefined = not planned yet: the line to the tutorial's current stop, planned once per stop (not saved)
const EVENING_PARK_M = 150   // m from her house: the parking lesson [DEFAULT]
// FEAT-184 stage 3 (the worst day): a played opening starts on a nearly empty tank, filled at the station by work (DEC-776).
// FEAT-229 (DEC-306, [DEFAULT]): mom's gas money, on top of the peanuts' price — the old pocket change ($ — at the
// day-1 $0.50/gal it buys ~6 gal, so a fill from an eighth stops near half: "will run out of cash half tank"), and the
// seconds off the road before the tutorial puts the truck back on it ("you drive off the road > reset"). Both [DEFAULT].
const TUT_PARAMS = { lowTankFrac: 0.125, gasCash: 3, offRoadS: 4,
  skipHPerS: 2,    // FEAT-403 (DEC-778) [DEFAULT]: game hours a real second while a stamp runs the clock up (7 h: 3.5 s)
  callM: 40,       // FEAT-403 (DEC-775) [DEFAULT]: m from the joint's pad, rolling, before Billy's call to mom plays
  offRoadM: 10,    // FEAT-217 (of3s, DEC-219): m beyond the road's paved side before the countdown starts: the shoulder is safe to park on
  safeNearPoiM: 20,
  sleepyH: 3,      // DEC-357 [DEFAULT]: energy h set once the tire is fixed — mid SLEEPY (day.js tiredAtH 2 < it <= sleepyAtH 4)
  breakfastLunches: 4,   // DEC-426 (Q4): mom hands over four packed lunches at breakfast; you eat one and leave with three
  alarmH: 6.5 }    // DEC-357: the hour mom has you set the alarm clock for, the next morning (day 0)   // FEAT-217 (DEC-281, owner 2026-11-16; was 75 m): no auto reset this near any place (pump, shop, mom's): lining up on the shoulder
// FEAT-229 (DEC-304, the dive's "held, with stamps" [DEFAULT]): the clock holds while the tutorial drives; each stop, once
// reached, lifts it to at least its hour on the firing day. home: Katie's talk at the camping area (the one long jump);
// bed: at her door that night. The tow's own hours (towHours) land between them.
const TUT_STAMPS = { pack: 8, larry: 8, camp: 10, home: 17, bed: 21.5, morning: 31 }   // morning: 07:00 (FREE_WILL), DEC-357
let _waypoint = null  // FEAT-211: { x, z, door, route } while one is set: the road point, its planner stop, the line to it (see _setWaypoint)
let _evePump = null   // { q, done }: the early fill-up's pump (FEAT-403, DEC-776) while it is due, or null (saved: `eve` in _runSnapshot)
// FEAT-184 stage 4: the flat on the drive home. _eveFromM is the line's meters left where the truck set off from the camp
// (data/tutorial.js flatDue: FLAT.alongM on from there, FEAT-424). All three are saved
// (`eve` in _runSnapshot): re-derived on a resume, the flat came back on a mended tire.
let _eveFromM = null, _eveFlat = false, _eveTowed = false   // _eveTowed: stage 5 — the tow happened, it's night
// FEAT-184 (DEC-151): the evening's tire is on mom — the part once and its fitting once (ServiceCenter onMom). Saved with the
// flags above: owed again on a resume, a tire she had paid for never brought the headlights' lesson.
const _momOwes = { part: true, labour: true, patch: true }   // patch: FEAT-217, the first flat patched at the shop
let _eveOffAt = null   // _playedS when the truck left the road on the evening, or null on it (the off-road reset)
// dev handle — test/cdp-smoke.mjs and run-soak read where the tutorial stands (FEAT-184): 'intro' (the firing) · 'card' ·
// 'day' (the firing day) · 'morning' · 'free' (the paycheck heard, or skipped), the run's own world while it plays on the
// tutorial seed, the stop (_dayStop; 'morning' the next day) and where the errand's pack lies (DEC-305)
window.__tutorial = () => ({ phase: _tutCardOpen ? 'card' : _firingDay() ? (dialogueSystem.has(DLG.played) ? 'day' : 'intro')
  : _morningLeg() ? 'morning' : 'free', returnSeed: _returnSeed, seed: _seedString,
  stop: _tutDrive() && dialogueSystem.has(DLG.played) ? _dayStop() : null, pack: (({ x, z } = {}) => x == null ? null : { x, z })(_packOnGround() ?? undefined),
  camp: _firingDay() && _campDoor() ? { x: _campDoor().x, z: _campDoor().z } : null,   // DEC-304
  until: dialogueSystem.current()?.until ?? null,   // DEC-359: the card up waits for this action: the snack's camping area
  live: !!dialogueSystem.current()?.live,   // FEAT-403: the card up is a live one (it turns by itself; no press does)
  wpt: _waypoint && { x: _waypoint.x, z: _waypoint.z } })   // FEAT-288 P3b: the player's own pin (the map also draws the leg's, P4)
// dev handle — test/cdp-smoke.mjs walks the worst day's beats
window.__worstDay = () => ({ pump: _evePump && { id: _evePump.q.id, done: _evePump.done, sale: fuelStop.sale }, pumpsShut: _pumpsShut(), fromM: _eveFromM, flat: _eveFlat, towed: _eveTowed, held: damageModel.held,
  snackLock: (id) => _snackLock({ id }) })   // DEC-356's shelf guard (the smoke: her cards lock the rows it would refuse)

/** The burger joint: the region's one foodVendor (poi.js POI_ROSTER), or null. */
const _joint = () => poiSystem.list().find(q => q.type === 'foodVendor') ?? null
/** FEAT-184 (DEC-152, DEC-156): you were just fired — the burger joint offers no job until 07:00 the morning after the
 *  firing, free will's hour (DEC-299): not on its pad, not on the map (every board reader: _poiInReach, _takeableOffers,
 *  the map's status). */
/** DEC-357 (owner, 2026-11-16): "just not display the name of the business in the tutorial. Just call it work" — the joint
 *  is rolled a name per seed, so the tutorial's would not be the run's. 'work' for the joint while the tutorial drives,
 *  null otherwise (free play names it). */
const _tutWork = (poiId) => _tutDrive() && poiId === _joint()?.id ? 'work' : null
const _jointQuiet = (poiId, now) => now < FREE_WILL_H && poiId === _joint()?.id
const _mom = () => poiSystem.list().find(q => q.type === 'momsHouse') ?? null
const _larry = () => poiSystem.list().find(q => q.type === 'larrysHouse') ?? null

/** Park the truck at POI q — the joint's lay-by at a new run, mom's on a skip — like _restoreRun's seat.
 *  Where is poi.js startSeat (BUG-135: never in a yard). */
function _seatAt (q) {
  if (!q) return
  const prev = _spawnOverride
  _spawnOverride = { align: true, ...startSeat(q, RANGER_PARAMS.roadWidth) }
  storySystem.notifyTeleport()
  void _reseatTruckAtSpawn().then(() => { _spawnOverride = prev })
}

/** FEAT-184 (DEC-151): the tutorial is on — a played opening (the firing heard, not skipped) until Larry's welcome. */
const _inTutorial = () => storySystem.isActive() && dialogueSystem.has(DLG.firing) && !dialogueSystem.has(DLG.skipped) && !dialogueSystem.has(DLG.runIntro)
/** FEAT-229 (DEC-304): the firing day is on — the firing played, the night not over yet (nor skipped). Includes the
 *  intro's card. */
const _firingDay = () => !!offerBoard && dialogueSystem.has(DLG.firing) && !dialogueSystem.has(DLG.morning) && !dialogueSystem.has(DLG.skipped)
/** DEC-835: the morning — woken, the last paycheck not handed over yet. */
const _morningLeg = () => !!offerBoard && dialogueSystem.has(DLG.morning) && !dialogueSystem.has(DLG.paycheck) && !dialogueSystem.has(DLG.skipped)
/** Either day: the tutorial's traps (no fuel burn, off the road puts you back, the tow on mom, no givers) and its line. */
const _tutDrive = () => _firingDay() || _morningLeg()

/** FEAT-229 (DEC-304, DEC-835): the tutorial's stop — on the firing day 'pump' (fill it at the station by work, DEC-776), 'snack'
 *  (buy the peanuts in its store), 'mom' (park at her door: her hand-over, DEC-305), 'pack' (load it by her steps), 'offer'
 *  (FEAT-395, DEC-713: take her job to run it over; past once it was taken, DLG.tutJob), 'larry' (take it to his), 'camp' (make
 *  camp in the camping area nearest the station and eat; Katie's talk ends it), 'home' (the flat, the tow, the shop, her bed);
 *  then 'morning' (breakfast and the last paycheck at her table). Read off the seen keys, the truck and the ground (the save
 *  carries all three, and the pump: `eve`), so a resume lands on the same stop. A save from before DEC-835: with 'tut-abandon'
 *  heard the job was taken; past her door the peanuts are never asked for again (a camp without them goes straight to Katie's
 *  talk); one on the way to the joint is sent back to her. */
const _dayStop = () => _morningLeg() ? 'morning'
  : _evePump && !_evePump.done ? 'pump'   // DEC-776: the first stop, DEC-835: from the start (the pump itself waits for her $3, _pumpsShut)
  : !dialogueSystem.has('tut-handover') ? (_snackBought() ? 'mom' : 'snack')
  : !dialogueSystem.has(DLG.larryPack) ? (!_packOnBoard() ? 'pack' : dialogueSystem.has(DLG.tutJob) || dialogueSystem.has('tut-abandon') || !_tutJobOk() ? 'larry' : 'offer')
  : dialogueSystem.has('tut-katie') ? 'home' : 'camp'

/** The tutorial's GPS: from the last stop to this one (_dayStop). Planned once per stop. */
let _eveGuideTo = null   // the stop _eveningGuide was planned to
function _homeGuide () {
  const to = _eveTarget()
  if (_eveningGuide === undefined || _eveGuideTo !== to) {
    _eveGuideTo = to
    const mom = _mom(), joint = _joint(), fromMom = _evePump?.done ? _evePump.q : joint   // FEAT-403: from the fill-up when there was one
    const from = { pump: joint, snack: joint, mom: fromMom, pack: fromMom, offer: fromMom, larry: mom, camp: _larry(), home: _campDoor() ?? _larry(), morning: joint }[_dayStop()]
    _eveningGuide = from && to ? missionSystem.planOffer(from, { rng: offerBoard.routeRng({ poiId: mom.id, slot: 'eve', k: 0 }),
      dest: { kind: 'poi', pois: [to], strict: true, anyLeg: true, nearest: true } }) : null
    if (_eveningGuide) gpsSystem?.markStart()   // DEC-297: every tutorial leg opens with the start board
  }
  return _eveningGuide
}
/** FEAT-229: where the tutorial's line goes now — the stop's place (_dayStop). The camping area falls back to mom's when
 *  there is none (its stop then ends at once, _eveningBeats). The morning is at her table: a line only if the truck left it. */
const _eveTarget = () => ({ mom: _mom(), pack: _mom(), offer: _mom(), larry: _larry(), snack: _gasShop(), pump: _evePump?.q,
  camp: _campUi?.mode === 'camp' ? null : _campDoor() ?? _mom(), home: _mom(),
  morning: campSystem.atMoms(vehicleState.position.x, vehicleState.position.z) ? null : _mom() }[_dayStop()] ?? null)   // DEC-356: camped, no line

// ── FEAT-184 (DEC-238 → DEC-305, owner 2026-11-16): mom's errand on the firing day — Larry's old pack ──
// Mom tosses his old pack out her front door; it lands by her steps (a world item, FEAT-143), and the pick-up lesson
// follows (D-pad ↓ / G, _pickUpNear). Parked at Larry's with it on board, he gives it to you: it IS the starting kit's
// pack, bedroll and all (inventory.js startingPack), which a played tutorial takes off the truck at "play". Stateless
// across a resume like the legs: the stop is read off the seen keys, the truck and the ground (the save carries all three).
/** The pack on the truck — in the run's entries, anywhere. */
const _packOnBoard = () => inventorySystem.list().some(r => r.id === 'pack')
/** The pack lying on the ground, or null. */
const _packOnGround = () => runWorldItems.items.find(it => it.entry.id === 'pack') ?? null
// FEAT-395 part 1 (DEC-713): mom's job, run it over to Larry's — the board's fixed tutorial offer (offer-board.js
// postTutorial, TUT_JOB), opened by hand at her door (no giver opens it), planned like any board job but not through
// planDistinct (no siblings, and its spec is not rolled). `pay` makes it noFail and prices it (onSettle).
const _tutJobOn = () => !!missionSystem?.mission?.noFail && missionSystem.isOnJob()
/** False once her job could not be planned: the day then runs the pack over without it, as before FEAT-395. */
const _tutJobOk = () => offerBoard?.tutOffer()?.route !== null
const TUT_JOB_M = 40   // m from her house: parked this close after loading the pack, her job's card opens [DEFAULT]
function _openTutJob () {
  const q = _mom(), L = _larry()
  if (!q || !L || !offerBoard) return
  offerBoard.postTutorial(q.id, L.id, { ...TUT_JOB.spec, pay: TUT_JOB.pay }, daySystem.clockH())
  const o = offerBoard.tutOffer()
  if (!o || o.route === null) return
  o.planned ??= { n: 0, exclude: [] }   // FEAT-42: what a resume re-plans it from (replan)
  missionSystem.enterFromPoi(q, [o], (x) => x.route === undefined ? (x.route = _planOne(x, new Set())) : x.route)
}

// ── FEAT-229 (DEC-304), DEC-835: the snack — a bag of peanuts bought with mom's money in the store of the station the tank
// was filled at, eaten later in a camp made in the camping area (a camp zone, camp.js) nearest that station. Stateless across
// a resume like the errand: the bag on board, her hand-over, Katie's talk (tut-katie).
const TUT_SNACK = 'bagOfPeanuts'
const _snackOnBoard = () => inventorySystem.list().some(r => r.id === TUT_SNACK)
// FEAT-288 P3b: bought means checked out. The cart previews its lines on the truck and the inventory (discard restores
// them), so a bag only added to the cart is already "on board": read as bought, it skipped the check out card and
// sent the day on with the purchase still undoable. (_snackOnBoard alone stays right for "one bag will do".)
const _snackBought = () => _snackOnBoard() && !serviceCenter.cart.length
/** DEC-356 (owner, 2026-11-16: "we need to control the menu so the player doesn't spend all their money"): the firing day's
 *  gas station shelf sells one bag of peanuts and nothing else. Null (for sale) everywhere else. [DEFAULT] words. */
const _snackLock = (e) => !_firingDay() || _servicePoi?.type !== 'gasStation' ? null
  : e.id !== TUT_SNACK ? "mom's money is for the peanuts" : _snackOnBoard() ? 'one bag will do' : null
/** The peanuts' share of mom's money (DEC-305, DEC-835: it comes with her call, beside the $3 of gas): the bag's shelf price
 *  today in whole dollars. The wallet is topped up to it until the bag is bought, so no other spend can strand the errand. */
const _momCash = () => Math.ceil(shelfPrice({ id: TUT_SNACK }) * economySystem.tierNow())
/** FEAT-403 (DEC-777: "your wallet can move while shes on the phone"): her money is in hand from the card of her call that
 *  names it (`pays: 'gas'`) — not before it. */
const _gasCallPaid = () => dialogueSystem.has(DLG.momCall) && !MOM_CALL.slice(0, MOM_CALL.findIndex(c => c.pays === 'gas')).includes(dialogueSystem.current())
/** The camping area's door: the road point the camp zone nearest the station was grown from (its middle, FEAT-299), as
 *  the waypoint's door is (`_setWaypoint`). Looked for until found, then kept for the region (onRegionLive clears it). */
let _snackCampDoor = null
function _campDoor () {
  const shop = _gasShop()
  if (_snackCampDoor || !shop || !roadSystem) return _snackCampDoor
  let best = null, bz = null, bd = Infinity
  for (const zn of campSystem.zones()) {
    const o = roadOrigin(roadSystem, zn, 5), d = o ? Math.hypot(o.x - shop.x, o.z - shop.z) : Infinity
    if (d < bd) { bd = d; best = o; bz = zn }
  }
  return (_snackCampDoor = best && { ...best, id: 'camp', label: 'the old McGill ranch', zone: bz })   // DEC-345: Katie's picnic spot
}
/** DEC-356: arrived at the ranch — inside ITS camp zone (not any camping area on the way), or within the waypoint's radius of
 *  its door. Only then does Katie's call give the camp instructions. */
const _atRanch = (door, v) => campSystem.zoneAt(v.x, v.z) === door.zone || Math.hypot(door.x - v.x, door.z - v.z) < WAYPOINT_ARRIVE_M
/** DEC-346: on the drive out to the ranch the map shows a waypoint on its door, set already (not the player's: never
 *  saved, gone on arrival). The player's own pin, when one is set, is shown instead. */
const _tutRanchPin = () => _tutDrive() && dialogueSystem.has(DLG.played) && _dayStop() === 'camp' && !dialogueSystem.has('tut-ranch')
  && _campUi?.mode !== 'camp' ? _campDoor() : null   // DEC-356: a camp made short of the pin clears it (and the line, _eveTarget)
/** FEAT-288 P4 (DEC-422: "Tutorial missions should show their destination on the map and the route should be plotted on the
 *  map"): the leg in play as the map's waypoint — a pin on its door and the GPS's own line (detour and all) — never saved.
 *  The drive out to the ranch keeps DEC-346/356's rule: gone on arrival, or once camp is made short of it. */
const _tutMapLeg = () => {
  if (!_tutDrive() || !dialogueSystem.has(DLG.played) || (_dayStop() === 'camp' && !_tutRanchPin())) return null
  const leg = _tutLeg()
  // fixed (FEAT-288 P3b): not the player's pin, so Y / a click on it drops one (the map lesson's waypoint)
  // instead of a clear that clears nothing
  return leg && { x: leg.door.x, z: leg.door.z, poly: _tutLine(leg.base)?.poly ?? null, fixed: true }
}
/** Mom's toss: the starting pack on the ground by her steps, falling. Idempotent: only when it is neither on board nor down. */
function _tossPack () {
  const q = _mom()
  if (!q || _packOnBoard() || _packOnGround()) return
  const spot = packToss(q.park), { x, z, yaw } = dropZoneWorld(q, spot)
  const i = place(startingPack(), { x, y: terrainSystem.analyticHeight(x, z) + spot.y, z, q: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)] })
  _groundHandle(runWorldItems.items[i]).fresh = true
  _updateWorldItems()
}

/** FEAT-184 stage 4: the worst day's spare is flat — the jalopy's own, or one granted for the evening. Made so when the
 *  tutorial's drive starts (FEAT-400: the inventory never reads "holding air" first), and again at the flat in case it was
 *  lost since. Remembers a granted one, for _undoWorstDay. */
let _eveSpare = null   // { granted } once the spare was made flat (saved: `eve`)
function _flatSpare () {
  let i = inventorySystem.list().findIndex(r => r.id === 'spareTire'), granted = false
  if (i < 0 && inventorySystem.grant('spareTire', 1, null, 'tutorial') === 'taken') { i = inventorySystem.list().findIndex(r => r.id === 'spareTire'); granted = true }
  if (i >= 0) { inventorySystem.amend(i, { flat: true }); _eveSpare = { granted: granted || !!_eveSpare?.granted } }
}

/** The tutorial's flat spare, still flat, back as it was (or taken back when it was granted): on a skip, and as a played one ends
 *  (DEC-874: both runs open on the same truck). */
function _undoSpare () {
  const i = inventorySystem.list().findIndex(r => r.id === 'spareTire' && r.flat)
  if (i >= 0) { if (_eveSpare?.granted) inventorySystem.take(i); else inventorySystem.amend(i, { flat: false }) }
  _eveSpare = null
}

/** FEAT-184 (owner: "Skipping the tutorial should completely clear it"): a skip mid-evening puts back what the worst day
 *  did — the near-empty tank, the scripted flat, the flat spare (re-inflated, or taken back when it was granted). */
function _undoWorstDay () {
  // BUG-183: the station's visit too, mid-fill — undone, not paid: the tank and wallet a skip before it would have.
  // FEAT-403 (DEC-776): the fill-up is now the day's FIRST stop, so a skip often comes after it — the tank is set
  // either way to what a played run ends on (DEC-874): the near-empty one plus her $3 of gas, which the pump makes you spend.
  if (_evePump) {
    if (!_evePump.done && fuelStop.isOpen && fuelStop.poiId === _evePump.q.id) { fuelStop.reset(); setPumpFlow(false) }
    vehicleState.fuel.gal = RANGER_PARAMS.fuelTankGal * TUT_PARAMS.lowTankFrac + TUT_PARAMS.gasCash / _pumpPrice(_evePump.q)
  }
  if (_eveFlat) damageModel.flat.fill(false)
  _undoSpare()
  _evePump = null; _eveFlat = false; _eveTowed = false
  if (_waypoint) _setWaypoint(null)   // the map lesson's practice pin
  if (missionSystem.mission?.noFail) missionSystem.exit()   // FEAT-395: her job in hand goes with the tutorial
  // DEC-150/306: mom's money goes too. DEC-802: a skip starts where her top-up brings a played run, the paycheck + TUT_TOPUP.
  economySystem.withholdPaycheck(TUT_TOPUP)
  // DEC-238: the errand's pack back on the truck, from the ground or (still at mom's) anew.
  const g = _packOnGround()
  if (g) { _dropGroundHandle(g); takeWorldItem(runWorldItems.items.indexOf(g)) }
  if (!_packOnBoard()) inventorySystem.restoreEntry(startingPack())
}

/** FEAT-184 stage 3: at a played opening's start, the near-empty tank and its fill-up — FEAT-403 (DEC-776): at the station
 *  nearest the joint, the first stop. */
const _gasShop = () => {
  const j = _joint(), d = q => Math.hypot(q.x - j.x, q.z - j.z)
  return j ? poiSystem.list().filter(q => q.type === 'gasStation').sort((a, b) => d(a) - d(b))[0] ?? null : null
}
function _planEvePump () {
  const q = _gasShop()
  _evePump = q && { q, done: false }
  if (q) vehicleState.fuel.gal = RANGER_PARAMS.fuelTankGal * TUT_PARAMS.lowTankFrac
}

// BUG-118 (owner 11-06: "way off the path in the tutorial the GPS doesn't update"): the tutorial's GPS
// follows the truck. Once it is RR_PARAMS.offM off the line for RR_PARAMS.offS (the paper route's FEAT-63
// trigger), the line is re-planned from the truck's own road point to the same door. It is guidance only:
// the job's route, par and arrival never read it. A re-plan waits until the truck has moved offM from the
// last one, so a truck parked off the tarmac does not plan every 2 s.
const _stray = new StrayGuide()   // BUG-260: one for every guided line (the tutorial's, the waypoint's, a job's)

/** The leg in play: the route its GPS would show and the door that route ends at (null door = the route's own end), or null. */
function _tutLeg () {
  if (scenarioSystem.isActive()) return _scnLeg?.route ? { base: _scnLeg.route, door: _scnLeg.door } : null   // FEAT-363
  if (_tutDrive()) { const base = _homeGuide(), door = _eveTarget(); return base && door ? { base, door } : null }
  // BUG-260: a running job's line follows the truck too (it was fixed at accept). A multi-drop and a demolition site
  // have their own re-planning guide (TourGuide) and a paper round its own (FEAT-63).
  const ms = missionSystem
  if (ms?.state === 'running' && !ms.mission?.approach && !ms._anyOrder() && !paperRouteSystem?.isCarrying() && _site?.mission !== ms.mission) {
    const base = ms.guideRoute()
    return base?.segments?.length ? { base, door: null } : null
  }
  return _waypointOn() ? { base: _waypoint.route, door: _waypoint.door } : null   // FEAT-211: the waypoint's line follows the truck too
}

/** BUG-271: a running job's re-plan from the truck (the line the chevrons draw), or null. The map's line and the HUD's "to go"
 *  read this same object through the mission system, so the three cannot disagree. */
function _jobDetour () {
  const l = missionSystem?.isOnJob() && _tutLeg()
  const r = l && !l.door && _stray.line(l.base)
  return r && r !== l.base ? r : null
}

/** The line the GPS shows for `base`: its re-plan from the truck when there is one. */
const _tutLine = base => _stray.line(base)   // DEC-475: no leg (undefined) with no detour (null) is no line, not a throw

/** On the run-HUD poll: re-plan the GPS line from the truck once it is off it. */
function _tutDetourTick () {
  _stray.tick(_tutLeg(), vehicleState.position, performance.now(), leg => {
    const r = scenarioSystem.isActive() ? _scnPlan() : _planFromTruck(leg.door ?? routeEndDoor(roadSystem, leg.base))   // FEAT-363: a scenario re-plans through both gates
    return r && (leg.base.objective || leg.base.noRing) ? { ...r, objective: leg.base.objective, noRing: leg.base.noRing } : r   // FEAT-218: the destination's own spot, for the turn arrow (FEAT-363: and a gate's no-ring)
  })
}

/** The shortest line by road from the truck's own road point to `door` (a POI, or anything with its { id, aId, bId, s }), or null.
 *  FEAT-363: `nearerEnd` counts the stretch from the truck out to each end of its road. `nearest` alone did not, so a truck
 *  near one end of a long road was sent out the far end when the door sat just past it (the hillside circuit's gate 3 → 4:
 *  245 m back round the loop instead of 93 m on through the junctions; test/scenario-route.mjs). */
function _planFromTruck (door, from = roadOrigin(roadSystem, vehicleState.position)) {
  return from && door && missionSystem.planOffer(from, { rng: Math.random,
    dest: { kind: 'poi', pois: [door], strict: true, anyLeg: true, nearest: true, nearerEnd: true } })
}

// ── FEAT-211 landing 3: the custom waypoint ─────────────────────────────────────────────────────────
// One pin the player drops on the map (pad Y, N, a click (FEAT-234: never Enter / pad A): map2d.js _waypointAt), and
// the same input on the pin takes it away. It is guided the way the evening is guided home, with nothing new: the same
// planner (a one-stop line from the truck, _planFromTruck), the same in-world GPS (gpsSystem's getRoute, last in line),
// the same re-plan when the truck strays (_tutDetourTick), the same HUD line (_renderMissionUI's default case).
// A JOB ALWAYS WINS: while the truck is on a job (or a paper round, or the evening) the waypoint is a pin on the map and
// nothing else, so it can never hide a job's destination. Player state for the run: saved, cleared on arrival and by
// a new run. The pin sits on the road it snapped to, so the map's pin and the line's end are one point.
const WAYPOINT_ARRIVE_M = 28     // m — mission.js ARRIVE_RADIUS, a job's "you're there"
const WAYPOINT_SNAP_M   = 2000   // m — the drop snaps to the nearest road within this (_resetToRoad's reach)
// (_waypoint, the state, is declared with the evening's, above _firingDay.)

/** The waypoint is what the GPS guides to now: one is set, a run is live, and no job, round or evening has the guide. */
const _waypointOn = () => !!_waypoint && storySystem.isActive() && !_runEnded && !_tutDrive()
  && !missionSystem?.isOnJob() && !paperRouteSystem?.isCarrying()

/** Drop the waypoint at world (x, z), or clear it (null). False when nothing changed: no story run, no waypoint to
 *  clear, or the drop found no road to snap to or no line to plan (outside the wall). */
function _setWaypoint (p) {
  if (!storySystem.isActive() || _runEnded) return false
  if (!p) { if (!_waypoint) return false; _waypoint = null; _renderMissionUI(); return true }
  const o = roadOrigin(roadSystem, p, WAYPOINT_SNAP_M)
  const door = o && { ...o, id: 'waypoint' }
  const route = door && _planFromTruck(door)
  if (!route?.segments?.length) return false
  _waypoint = { x: o.x, z: o.z, door, route }
  _renderMissionUI()
  return true
}

/** On the run-HUD poll: there is the waypoint's arrival. */
function _waypointTick () {
  const v = vehicleState.position
  if (_waypoint && Math.hypot(_waypoint.x - v.x, _waypoint.z - v.z) < WAYPOINT_ARRIVE_M) _setWaypoint(null)
}

/** The clockH of the evening's morning: the alarm (06:30, DEC-357) the day after the firing (day 0, DEC-159). */
const _eveWakeH = () => OPENING_START.day * 24 + TUT_PARAMS.alarmH
/** The alarm as the sleep timer writes a wake time ("6:30 am"). */
const _alarmText = () => clockText(TUT_PARAMS.alarmH)
/** Hours of sleep from now to that 07:00 — the evening's night, the sleep timer's preset. */
const _eveningSleepH = () => _eveWakeH() - daySystem.clockH()

/**
 * FEAT-170 stage 3, THE SAFE DRIVE: while the evening leg is on, the clock, energy and hunger hold (the fixed
 * step skips daySystem.update), the truck takes no damage and no wear (it skips damageModel.step), and R puts
 * it back on the nearest road — not at the spawn. DEC-321: R is not taught; the off-road countdown is the reset shown.
 */
function _resetToRoad () {
  const v = vehicleState.position, nr = roadSystem?.queryNearest(v.x, v.z, 2000)
  if (!nr?.point || !nr.tangent) { void _reseatTruckAtSpawn(); return }
  // DEC-362 (owner, 2026-11-17): the reset faces the GPS's way (along its line at the nearest point), and leaves the engine RUNNING.
  const poly = _tutLine(_tutLeg()?.base)?.poly
  let h = null
  if (poly?.length > 1) {
    let k = 0, best = Infinity
    poly.forEach((p, i) => { const d = Math.hypot(p.x - nr.point.x, p.z - nr.point.z); if (d < best) { best = d; k = i } })
    const [a, b] = k < poly.length - 1 ? [poly[k], poly[k + 1]] : [poly[k - 1], poly[k]]
    h = Math.atan2(-(b.x - a.x), -(b.z - a.z))
  }
  teleportToGround(nr.point.x, nr.point.z, h ?? _pickRoadDir(Math.atan2(-nr.tangent.x, -nr.tangent.z), _currentHeading()), 0.5, true)
}

/** On the run-HUD poll, the tutorial's beats (DEC-304) — the firing day's stops in turn (_dayStop) and their lessons
 *  (_eveningLessons); the morning's: breakfast at mom's, then the last paycheck. */
function _eveningBeats () {
  const q = _mom()
  if (!_tutDrive()) { _showResetCountdown(0); return }
  const stop = _dayStop(), vp = vehicleState.position
  if (_morningLeg()) {
    // DEC-835: at her table (a truck that left it is guided back, _eveTarget): four packed lunches in hand (DEC-426 Q4), eat one,
    // then the last paycheck — the end (_checkOpeningEnd). DEC-357: woken at 06:30 on her alarm, and 06:30 it stays until the
    // lunch is eaten (her card gone, not merely up); the meal stamps 07:00, 24 h after the firing (DEC-159, DEC-299).
    if (vehicleState.parked && campSystem.atMoms(vp.x, vp.z)) {
      if (!dialogueSystem.has('tut-breakfast') && _lunches() < TUT_PARAMS.breakfastLunches) inventorySystem.grant('packedLunch', TUT_PARAMS.breakfastLunches - _lunches(), null, 'tutorial')
      _tut('tut-breakfast')
      if (dialogueSystem.has('tut-breakfast') && dialogueSystem.current()?.until !== 'lunch') { _stampClock('morning'); _tut(DLG.paycheck, PAYCHECK, _renderCampUI, true) }
    }
  } else if (q && dialogueSystem.has(DLG.played)) {
    _stampClock(stop)
    // DEC-835: the tank paid for, mom (still on the line) sends you over to the store; its shop open, she walks you through the cart.
    if (stop === 'snack') {
      if (serviceScreen.isOpen) _tut('tut-shop')
      else if (_evePump?.done) _tut('tut-store')
    }
    // DEC-777: her money lands in the wallet on the card of her call that names it, and stays topped up until each is bought.
    { const owed = (stop === 'pump' ? TUT_PARAMS.gasCash : 0) + (['pump', 'snack'].includes(stop) ? _momCash() : 0)
      if (_gasCallPaid() && !serviceCenter.cart.length && economySystem.money() < owed) economySystem.addSpot(owed - economySystem.money()) }
    // DEC-305: parked at her door, her hand-over — Larry's old pack tossed by her steps, the pick-up lesson; parked at Larry's
    // with the pack, his gift.
    if (stop === 'mom' && vehicleState.parked && campSystem.atMoms(vp.x, vp.z)) _tut('tut-handover')
    if (stop === 'pack') { _tossPack(); if (_packOnGround()) _tut('tut-pickup') }
    // FEAT-395 (DEC-713): the pack loaded, her job — forced (a decline only re-opens it), no-fail, paid by rank; what else there
    // is to say about it comes on the road (DRIVE_CALLS).
    if (stop === 'offer' && vehicleState.parked && missionSystem.state === 'idle' && !dialogueSystem.active && Math.hypot(vp.x - q.x, vp.z - q.z) < TUT_JOB_M) _openTutJob()   // not atMoms: the pack is loaded out in her yard, off her spot
    if (stop === 'offer' && missionSystem.state === 'offer' && missionSystem.offer?.fixed) _tut('tut-joboffer')
    if (_tutJobOn()) dialogueSystem.restoreSeen([DLG.tutJob])
    const L = _larry()
    if (stop === 'larry' && L && vehicleState.parked && _inPoiSpot(L) && missionSystem.state === 'idle') _tut(DLG.larryPack, LARRY_PACK, null, true)   // FEAT-395: after the job's result card
    if (_waypoint && !map2d.isOpen()) _setWaypoint(null)   // FEAT-288 P3b: the map lesson's practice pin goes with the map: no pin may outlive the tutorial
    // DEC-346: the camping area, the old McGill ranch — the line and the map's pin already on it
    // (_tutRanchPin); arrived (its zone, or the waypoint's radius at its door) Katie calls and walks you through the camp:
    // the hunt, the vibe bar once you look, the snack once camp is made. A camp made there with the peanuts eaten (before
    // or in it), Katie's talk in person (DEC-347), which stamps 17:00. No camping area on this world: it comes at once.
    if (stop === 'camp') {
      const door = _campDoor()
      // DEC-356: camp made anywhere short of the ranch skips her arrival call (the pin and the line go with the camp); the
      // snack's card does not wait on it, so no order of arrival and camp can strand the day.
      if (door && _campUi?.mode !== 'camp' && _atRanch(door, vp)) _tut('tut-ranch')
      if (dialogueSystem.has('tut-ranch') && _campSeek && document.getElementById('camp-vibe')?.offsetParent) _tut('tut-vibe')   // DEC-359: her words about the bar wait until the bar is on screen (graded: slow enough, flat enough)
      if (_campUi?.mode === 'camp') {   // FEAT-424 (DEC-855): camp made is the talk's own end: what is left of it goes
        const i = _tutQueue.findIndex(t => t.key === 'tut-vibe'); if (i >= 0) _tutQueue.splice(i, 1)
        if (dialogueSystem.key === 'tut-vibe') { dialogueSystem.abort(); _renderDialogue() }
      }
      if (_campUi?.mode === 'camp' && _snackOnBoard()) _tut('tut-campmade')
      if (!door || (_campUi?.mode === 'camp' && !_snackOnBoard())) _tut('tut-katie', _fillCamp(TUT['tut-katie']))
    }
    _eveningLessons(q, vp, stop)
  }
  _driveCall(stop, vp)
  // FEAT-184 (DEC-151): off the road, brake off, for TUT_PARAMS.offRoadS of play, the truck goes back on it. A place's
  // ground (the pumps, the shop, her yard) and a parked truck (the flat, on the shoulder) are never "off". Play time
  // (_playedS), so a pause or a card never counts.
  const off = !vehicleState.parked && !_atPoi() && !poiSystem.nearest(vp.x, vp.z, TUT_PARAMS.safeNearPoiM)
    && campSystem.nearRoadInfo(vp.x, vp.z).lateral > (RANGER_PARAMS.roadHalfWidth ?? 5) + TUT_PARAMS.offRoadM
  _eveOffAt = off ? (_eveOffAt ?? _playedS) : null
  const left = off ? TUT_PARAMS.offRoadS - (_playedS - _eveOffAt) : 0
  _showResetCountdown(left > 0 ? Math.ceil(left) : 0)   // FEAT-217: styled like the start-the-truck hint, same size and place
  if (off && left <= 0) { _eveOffAt = null; _resetToRoad() }
}
/** The flat corner into a card's {tire} (FL, FR, RL, RR: its rings and what it unlocks) and {corner} (its words). Read off the truck,
 *  so a save made on a flat keeps its own corner. */
const _fillTire = (cards) => { const c = Math.max(0, damageModel.flat.findIndex(Boolean))
  return JSON.parse(JSON.stringify(cards).replaceAll('{tire}', _CORNER[c]).replaceAll('{corner}', _CORNER_WORD[c])) }
function _showResetCountdown (n) {
  const el = document.getElementById('reset-countdown')
  if (!el) return
  if (n) el.textContent = `off the road · back on it in ${n}`
  el.style.opacity = n ? '1' : '0'
}
function _eveningLessons (q, v, stop) {
  _firstDrive(v)
  // Stage 4: on the drive home from the camping area (DEC-304), FLAT.alongM along its line (FEAT-288 P4: before the
  // tunnel), the most worn tire goes flat — once. Then V shows it. DEC-835: under half its life, as the condition screen says
  // of a tire that pops (the jalopy rolls 40 to 60 %, so one truck in sixteen has none that worn: that one is worn down to it).
  const line = stop === 'home' && !_eveFlat && !_campUi && !_atPoi() && _tutLine(_homeGuide())
  if (line?.poly?.length) {
    const leftM = routeLeftM(line, v.x, v.z), u = vehicleState.velocity
    _eveFromM = Math.max(_eveFromM ?? 0, leftM)
    if (flatDue({ fromM: _eveFromM, leftM, speed: vehicleState.parked ? 0 : Math.hypot(u.x, u.z), onRoad: _truckOnRibbon(), atCamp: campSystem.zoneAt(v.x, v.z) === _campDoor()?.zone })) {
      _eveFlat = true
      if (!damageModel.flat.some(Boolean)) {
        const cond = _CORNER.map(k => damageModel.get(`tire${k}`)), c = cond.indexOf(Math.min(...cond))
        damageModel.set(`tire${_CORNER[c]}`, Math.min(cond[c], 0.45))
        damageModel.flat[c] = true; damageModel.popped.push(c)   // the bang (drained by the game layer)
      }
      _flatSpare()   // …and the spare is flat too
    }
  }
  if (_flatOwed()) _tut('tut-flat')   // outside the bang: a resume with the lesson cut short hears it again
  if (damageScreen.isOpen && damageModel.flat.some(Boolean)) _tut('tut-damage', _fillTire(TUT['tut-damage']))
  // Stage 5: towed and the tire bought, it's night — the headlights.
  // FEAT-288 P4 (DEC-422): as the tire's check-out lands, not on the shift. The cart fits the tire at once and a highlighted
  // shelf row is fitted for a look, so the flat alone cannot tell; mom's tire (or patch) is spent only at the check-out.
  if (_eveTowed && _eveFlat && !_flatOwed() && !(_momOwes.part && _momOwes.patch)) _tut('tut-lights')
  // DEC-357 (owner, 2026-11-16): the tire fixed, the driver is SLEEPY — the eye blinks (and day.js's slower hands), no doze —
  // so her energy card makes sense at the door. Idempotent: lands the band once; her door's bed stamp drains on from it.
  if (stop === 'home' && _eveFlat && !_flatOwed() && !dialogueSystem.has('tut-home') && daySystem.stage() !== 'sleepy') daySystem.setEnergy(TUT_PARAMS.sleepyH)
  if (!_flatOwed() && Math.hypot(q.x - v.x, q.z - v.z) < EVENING_PARK_M) _tut('tut-park')   // the first drive, to hers
}

/** FEAT-229 (DEC-304): the stop's stamp — the clock lifted to at least its hour on the firing day (TUT_STAMPS; her
 *  welcome at the door that night stamps bed). Energy pays for the hours as awake (advanceMinutes): tired by night. */
function _stampClock (stop) {
  const h = stop === 'home' && dialogueSystem.has('tut-home') ? TUT_STAMPS.bed : TUT_STAMPS[stop]
  const at = h == null ? -Infinity : (OPENING_START.day - 1) * 24 + h
  if (daySystem.clockH() < at) _stampTo = Math.max(_stampTo, at)
}
/** FEAT-403 (DEC-778: "animate the timeskip so its a fast rate not a pure skip ... no need to mention it"): a stamp runs the
 *  clock up to its hour at TUT_PARAMS.skipHPerS game hours a real second, the sky moving with it, instead of jumping.
 *  Per rendered frame, on real time (the pause stops it); the hours pass as hours do (DaySystem.update: energy drains). */
let _stampTo = -Infinity
function _stampRun (dt) {
  const left = _stampTo - daySystem.clockH()
  if (left > 0) daySystem.update(Math.min(left, TUT_PARAMS.skipHPerS * dt) * secPerGameH())
}

/** The evening is over (a sleep, or 07:00 awake): the morning, breakfast and the paycheck at mom's (DEC-835). */
function _endEvening () {
  if (!_firingDay() || !dialogueSystem.has(DLG.played)) return
  dialogueSystem.restoreSeen([DLG.morning])   // the key IS the leg (resume-safe); mom's cards say so on the poll
  _eveningGuide = undefined
  _renderMissionUI()   // the HUD line goes
}

// FEAT-170 stage 2: HOLD M (the pad's View — gamepad.js pad.skipHold) to skip the opening, from the firing's
// first card to Larry's, with the prompt on screen the whole time (no hidden gesture). While the opening
// can be skipped, M no longer opens the map on the press: a release under the hold opens it, the hold skips.
const SKIP_HOLD_MS = 1000   // [DEFAULT] — the pad's View hold is the same second
const SKIP_LATE_MS = 150    // a timer this late ran behind a stalled frame — see _skipFire
let _skipTimer = 0          // setTimeout handle while M is held, 0 when not
let _skipDownAt = 0         // performance.now() of the press the timer measures from
/** The hold's second is up — unless the timer ran late. A stalled frame (the map's first build) can run it seconds late
 *  with the M RELEASE still queued behind it, and a tap would then skip the tutorial (FEAT-184 smoke, 2026-11-08). Late,
 *  it waits one more beat for that release; a key still down then is a real hold. */
function _skipFire () {
  if (performance.now() - _skipDownAt > SKIP_HOLD_MS + SKIP_LATE_MS) {
    _skipDownAt = performance.now() - SKIP_HOLD_MS
    _skipTimer = setTimeout(_skipFire, SKIP_LATE_MS)
    return
  }
  _skipTimer = 0
  // FEAT-184 (DEC-148): a player who chose the tutorial, or one on their first playthrough ever, confirms with a second hold.
  if (_skipNeedsConfirm() && performance.now() > _skipArmedUntil) {
    _skipArmedUntil = performance.now() + SKIP_CONFIRM_MS
    document.getElementById('skip-hint')?.classList.remove('holding')
    _syncSkipHint()
    return
  }
  _skipOpening()
}
/** FEAT-184 (DEC-148, owner 2026-11-14: "If you enter the tutorial or its the first playthrough ever it will have an
 *  additional confirmation"). */
const _skipNeedsConfirm = () => dialogueSystem.has(DLG.played) || !_settings.playedBefore
const SKIP_CONFIRM_MS = 5000   // [DEFAULT] how long the confirmation waits for the second hold
let _skipArmedUntil = 0        // performance.now() until which a completed hold skips at once
let _skipHintHtml = ''
/** The prompt: the hold, or (armed) the owner's confirmation. */
function _syncSkipHint () {
  const el = document.getElementById('skip-hint')
  if (!el) return
  const html = performance.now() < _skipArmedUntil
    ? `are you sure you want to skip the tutorial? hold ${keycap('M')} again`   // the question is the owner's; "hold M again" PLACEHOLDER
    : `hold ${keycap('M')} to skip tutorial`   // the owner's words (DEC-148)
  if (html !== _skipHintHtml) { _skipHintHtml = html; el.innerHTML = html }
}
function _skipRelease () {
  if (!_skipTimer) return false
  clearTimeout(_skipTimer); _skipTimer = 0
  document.getElementById('skip-hint')?.classList.remove('holding')
  return true
}
document.addEventListener('keydown', e => {
  if ((e.key !== 'm' && e.key !== 'M') || !_tutDrive()) return
  e.preventDefault(); e.stopImmediatePropagation()   // neither the map nor a card hears it
  if (_skipTimer || e.repeat) return
  _skipDownAt = performance.now()
  _skipTimer = setTimeout(_skipFire, SKIP_HOLD_MS)
  document.getElementById('skip-hint')?.classList.add('holding')
}, { capture: true })
document.addEventListener('keyup', e => {
  if ((e.key !== 'm' && e.key !== 'M') || !_skipRelease()) return
  // A tap: the map, as M always is — unless a card owns the screen.
  if (!dialogueSystem.holding && !document.body.classList.contains('stage-on')) _toggleMap(true)
}, { capture: true })
window.addEventListener('blur', _skipRelease)   // a key let go in another window never comes back up here
pad.skipHold = () => _tutDrive()
_syncSkipHint()

/** FEAT-184 (DEC-148): an opening finished or skipped marks this browser as played before — no more confirmation. */
function _markPlayed () {
  if (_settings.playedBefore) return
  _settings.playedBefore = true
  saveSettings(_settings)
}

/** The hold (or the card's skip) landed: where the played tutorial ends (DEC-299, DEC-874) — parked at mom's at free will's 07:00
 *  on day 1 (DEC-159), her line and the last paycheck from her hand (SKIP_HOME), then Katie's and Larry's
 *  calls and the run intro — all on the HUD poll (_checkOpeningEnd, DEC-155), after the run's own world is loaded back
 *  when the skip came on the tutorial seed (DEC-158). DLG.skipped is what ends both legs. */
function _skipOpening () {
  document.getElementById('skip-hint')?.classList.remove('holding')
  if (!_tutDrive() || _campBusy) return
  _markPlayed()
  _skipArmedUntil = 0
  _undoWorstDay()   // FEAT-184: a skip clears the worst day too
  dialogueSystem.abort()   // the firing's or mom's card, if one is up
  _cardHold = false
  if (_firingCam) { _firingCam = null; setCameraFocus(null) }
  _closeMenus()   // BUG-183: her sleep card, the pump, the shop, every menu (after _undoWorstDay: its own pump is undone, not paid)
  _tutQueue.length = 0
  dialogueSystem.restoreSeen([DLG.skipped])   // no first-use cards this run (_tut)
  _eveningGuide = undefined
  _syncTutCard()
  if (!_returnSeed) _seatAt(_mom() ?? _joint())   // on the tutorial seed, the load back seats it (_returnToRunWorld)
  _renderDialogue()
  _renderMissionUI()   // the HUD line goes
}

/** FEAT-217 (owner 2026-11-14: give-up leaves the pump open and the tutorial half done; free cam survives into a new game):
 *  the ONE reset of what a run keeps outside the systems' own start(). Called from region exit AND run entry, so
 *  a state added here can never leak either way. */
function _resetRunLocals () {
  _closeMenus()   // BUG-183: every registered menu, through its own close
  fuelStop.reset(); _pumpReceiptT = 0; _showResetCountdown(0)
  _waypoint = null; _campWas = null
  _evePump = null; _eveFromM = null; _eveFlat = false; _eveTowed = false; _eveSpare = null; _eveOffAt = null
  _momOwes.part = _momOwes.labour = _momOwes.patch = true; _skipArmedUntil = 0; _stampTo = -Infinity
  exitFreecam()
}

/**
 * Go-live: true when the opening owns the moment (so RUN_INTRO waits for Larry). Plays the firing on
 * a fresh opening run; on a resumed one it only holds RUN_INTRO back until the welcome.
 */
function _playOpening () {
  // A resume: RUN_INTRO waits for Larry while the opening is on.
  if (!_openingRun) return !dialogueSystem.has(DLG.runIntro) && dialogueSystem.has(DLG.firing)
  _openingRun = false
  economySystem.withholdPaycheck(0)   // FEAT-184 (DEC-150): no money till the paycheck but mom's (DEC-306)
  _planEvePump()   // FEAT-184 stage 3
  // DEC-157: the card's second load — the intro played on the run's own world, so straight to mom's call.
  if (_returnSeed) { dialogueSystem.restoreSeen([DLG.firing]); _playTutorial(); return true }
  const q = _joint()
  if (q) {
    _firingCam = { p: { x: q.modelX, y: q.baseY + FIRING_CAM.lift, z: q.modelZ }, theta: Math.atan2(-q.nx, -q.nz) - FIRING_CAM.swing, idle: Infinity }
    setCameraFocus(_firingCam.p, { theta: _firingCam.theta, radius: FIRING_CAM.radius, rightDrag: true })
    _firingCam.phi = getOrbitAngles().phi
  }
  _cardHold = true
  dialogueSystem.play(DLG.firing, FIRING, () => {
    _firingCam = null
    setCameraFocus(null)   // the chase spring swings back onto the truck, parked right there
    _syncTutCard()         // FEAT-184 (DEC-147): the intro ends on the card
  })
  return true
}

// ── FEAT-184 (DEC-147): the intro's card — play the tutorial, or skip it ──
// Up whenever the firing is heard and neither answer is (so a resume puts it back); it holds the sim like a menu. A skip
// here is the hold's skip (_skipOpening); on the first playthrough ever it asks once more first (DEC-148).
const _tutCardDue = () => storySystem.isActive() && !storySystem.isEntering() && !!offerBoard && dialogueSystem.has(DLG.firing)
  && !dialogueSystem.has(DLG.played) && !dialogueSystem.has(DLG.skipped) && !dialogueSystem.active
function _syncTutCard () {
  const on = _tutCardDue()
  if (on === _tutCardOpen) return
  _tutCardOpen = on
  const el = document.getElementById('tut-card')
  if (el) el.style.display = on ? 'flex' : 'none'
  _tutCardArmed = false
  _syncTutCardSkip()
}
let _tutCardArmed = false
function _syncTutCardSkip () {
  const b = document.getElementById('tc-skip')
  if (b) b.textContent = _tutCardArmed ? 'are you sure you want to skip the tutorial?' : 'skip'   // the owner's question (DEC-148)
}
/** "play": mom's call, on this world when it is the tutorial seed, else on the tutorial seed (DEC-157). */
function _playTutorial () {
  if (!_returnSeed && _seedString !== TUTORIAL.seed) {
    // The save is left as it stands (the card up) until the tutorial's world writes over it, its return seed in it.
    const back = _seedString
    _tutHopLog = runLog.series()   // QUAL-41 LIFE-05: the run's log carries over the hop (read before exit stops it)
    storySystem.exit()   // hides the card (onRegionExit)
    void _startStory(TUTORIAL.seed, _runWorld, _runGearbox, null, 0, null, back)
    return
  }
  dialogueSystem.restoreSeen([DLG.played])
  // DEC-238: the starting pack is Larry's old one, at mom's until her errand (DEC-305).
  const pi = inventorySystem.list().findIndex(r => r.id === 'pack')
  if (pi >= 0) inventorySystem.remove(pi)
  _flatSpare()
  _syncTutCard()
  if (TUT_SEED_RETURNS && !_returnSeed) _returnSeed = _resolveSeed('')
  // FEAT-403 (DEC-775): no card here — the first drive's prompts and mom's call are _firstDrive's
}
document.getElementById('tc-play')?.addEventListener('click', () => { if (_tutCardOpen) _playTutorial() })
document.getElementById('tc-skip')?.addEventListener('click', () => {
  if (!_tutCardOpen) return
  if (!_settings.playedBefore && !_tutCardArmed) { _tutCardArmed = true; _syncTutCardSkip(); return }
  _skipOpening()
})

/** DEC-158: the tutorial (played or skipped) is over on the tutorial seed — load the run's own world, the run carried over
 *  as a resume is (_restoreRun) with nothing of the tutorial's world in it: no board, no job, no camps, no drops, and the
 *  truck seated at that world's mom's, played or skipped (DEC-874). */
function _returnToRunWorld () {
  const seed = _returnSeed
  _returnSeed = null
  // QUAL-41 LIFE-01: frozen as data, as putRun freezes a save. _runSnapshot hands out LIVE objects (the wallet, the bag, the
  // alignment) that onRegionLive resets before _restoreRun reads them back, so an unfrozen copy restored the fresh run onto itself.
  const s = JSON.parse(JSON.stringify({ ..._runSnapshot(), seed, board: null, job: null, paper: null, worldItems: [], campPads: [], camp: null, eve: null, pose: null, waypoint: null }))
  storySystem.exit()
  void _startStory(seed, s.world, s.gearbox, s)
}

/** Per frame, before updateCamera: turn the firing's orbit (camera.js focus seam, as camp and the service screen use).
 *  FEAT-288 P6: the orbit's angles moved since the last frame = the player turned it (right stick or right drag, camera.js
 *  applies both under the focus): the slow turn holds from there, and eases back in FIRING_CAM.resumeS s after the last touch. */
function _updateFiringCam (dt) {
  const c = _firingCam
  if (!c) return
  const { theta, phi } = getOrbitAngles()
  if (theta !== c.theta || phi !== c.phi) { c.theta = theta; c.phi = phi; c.idle = 0 }
  else c.idle += dt
  c.theta += FIRING_CAM.rate * dt * Math.min(1, Math.max(0, (c.idle - FIRING_CAM.resumeS) / FIRING_CAM.easeS))
  setCameraFocus(c.p, { theta: c.theta, radius: FIRING_CAM.radius, rightDrag: true })
}

// The tutorial's cards (data/dialogue.js TUT), and Larry's welcome through the same door: queued, then
// played by _pumpTut on the HUD poll once no other card is up, each HOLDING the sim and the clock
// (_cardHold) — so one may land mid-drive without the truck running on under it. Only while the tutorial is on
// (_inTutorial) — DEC-442 (owner, 2026-11-19): no tip interrupts the actual game, every one is taught in the tutorial —
// and `always` lifts that for the story's own beats (the paycheck, the boss's check, Larry's call); each key once per run.
const _tutQueue = []
/** `here` (BUG-342): a line said in person holds only where it was cued: asked again when it would come up and while it is up;
 *  false drops it unsaid or cuts it off. It is never carried to another place. A call has none. */
function _tut (key, cards = TUT[key], done = null, always = false, here = null) {
  if (!always && !_inTutorial()) return
  if (dialogueSystem.has(key) || _tutQueue.some(t => t.key === key)) return
  _tutQueue.push({ key, cards, done, here })
}
/** DEC-359: the action a card with `until` waits for. Each is true once the player has done what the card asked (or it
 *  can no longer matter). A card never clears on a click-through, and never freezes the game while it waits. */
const _UNTIL = {
  pickup: () => !_packOnGround(),
  accepted: () => missionSystem.isOnJob(),   // FEAT-395: her job taken
  details: () => _jbDetails || !missionSystem.isOnJob(),   // FEAT-395: the job details reopened (or the job is over)
  damage: () => damageScreen.isOpen,
  spare: () => dialogueSystem.has('tut-spareflat') || _tutQueue.some(t => t.key === 'tut-spareflat'),   // the swap was tried (the spare is flat, DEC-151)
  recovery: () => _recoveryOpen,
  lights: () => getHeadlightMode() > 0,
  park: () => vehicleState.parked,
  campmenu: () => _campSeek || _campUi?.mode === 'camp',
  snack: () => !_snackOnBoard(),
  lunch: () => _lunches() < TUT_PARAMS.breakfastLunches,
  slept: () => dialogueSystem.has(DLG.morning),   // DEC-426 (Q1): the night on mom's alarm ends the firing day
  // FEAT-288 P3b: Larry's map beat (LARRY_PACK) and mom's shop beat (tut-shop)
  map: () => map2d.isOpen(),
  shelf: () => _cardUp.shelf > 0 && performance.now() - _cardUp.shelf > 1500,   // FEAT-428: a shop's shelf looked at, not swept over
  mapshut: () => !map2d.isOpen() && (_cardUp.pin || _cardRead()),
  cart: () => serviceCenter.cart.length > 0 || _snackBought(),   // her card unlocks the peanuts' add to cart alone
  bought: () => _snackBought(),
  shopshut: () => !serviceScreen.isOpen,
  // FEAT-305: mom's shop beat (tut-shopfix) — the fix on mom checked out (as tut-lights reads it: the truck's flat is no
  // proof, a queued job or an open shelf row's preview is on the truck before it is paid), or the shop left; then the Shop tab
  patched: () => !(_momOwes.part && _momOwes.patch),
  svcshop: () => serviceScreen.isOpen ? serviceScreen.tab === 'shop' : _cardRead(),   // left early: she finishes it outside
}
/** FEAT-424 (DEC-854): the card up, since when, whether the map's pin was dropped under it, and since when a shop's shelf is up on the map (0: none). */
let _cardUp = { card: null, t: 0, pin: false, shelf: 0 }
const _cardRead = () => (performance.now() - _cardUp.t) / 1000 >= liveS(_cardUp.card)
/** A lesson whose screen was shut under it is never lost: Larry asks for the map back and goes on from the same card; mom's
 *  patch lesson is put back unheard, and her shop's next opening plays it. */
function _lessonShut (u) {
  if ((u === 'shelf' || u === 'mapshut') && !map2d.isOpen()) { dialogueSystem.cutIn(MAP_AGAIN); _renderDialogue() }
  else if (u === 'patched' && !serviceScreen.isOpen) { dialogueSystem.putBack(); _renderDialogue() }
}
let _callWaited = false   // FEAT-400: a call is off the screen under an offer or a result card
/** On the HUD poll: clear the card on screen if it waits for an action and that action is done. */
function _untilTick () {
  const card = dialogueSystem.current(), u = card?.until
  if (card !== _cardUp.card) _cardUp = { card, t: performance.now(), pin: false, shelf: 0 }
  if (_waypoint && map2d.isOpen()) _cardUp.pin = true
  _cardUp.shelf = map2d.shelfUp ? _cardUp.shelf || performance.now() : 0
  if (u) { if (_UNTIL[u]()) { dialogueSystem.advance(); _renderDialogue() } else _lessonShut(u) }
  paintAdvance()
  if (dialogueSystem.tickLive(_cardS)) _renderDialogue()   // FEAT-403: a live card turns on its own reading time
  if (dialogueSystem.waiting !== _callWaited) { _callWaited = dialogueSystem.waiting; _renderDialogue() }
}
/** FEAT-403 (DEC-775): the tutorial's first drive. No card before it: the key's System prompt while the engine is off, the
 *  pedals' while it runs (each re-flashed here, so it stays up while true and fades once not); once the truck is
 *  TUT_PARAMS.callM from the joint, Billy is on the phone to mom (MOM_CALL, live cards, read on the move). */
function _firstDrive (vp) {
  if (dialogueSystem.has(DLG.momCall)) return
  const j = _joint()
  if (!j || Math.hypot(vp.x - j.x, vp.z - j.z) >= TUT_PARAMS.callM) { _tut(DLG.momCall, MOM_CALL); return }
  if (dialogueSystem.active) return
  if (vehicleState.ignition?.state !== 'running') showIgnitionHint()
  else _flash(document.getElementById('drive-hint'), 1500)
}
/** DEC-821: what is said on a long drive (data/tutorial.js DRIVE_CALLS), each once its place along the leg is reached. Never behind
 *  another card: it waits for a clear line and callDue then says whether the road left still holds it. The seen key is the once,
 *  saved with the run. */
function _driveCall (stop, v) {
  const calls = DRIVE_CALLS[stop]
  if (!calls || dialogueSystem.active || _tutQueue.length || vehicleState.parked) return
  if (stop === 'larry' && !_tutJobOn()) return   // mom's are about the job
  const base = _tutLeg()?.base, line = _tutLine(base)
  if (!line?.poly?.length) return
  const leftM = routeLeftM(line, v.x, v.z)
  for (const [key, atM] of calls) {
    const cards = _fillCamp(TUT[key])
    if (!dialogueSystem.has(key) && callDue(base.distance - leftM, leftM, dialogueSystem.runS(cards), atM)) { _tut(key, cards); return }
  }
}
/** FEAT-396 (DEC-826): the free-play beats, once the tutorial and its last call are over (never in the paper scenario). */
const _beatsOn = () => storySystem.isActive() && !storySystem.isEntering() && !_paperScenario && dialogueSystem.has(DLG.runIntro)
/** The next main beat, as _driveCall's: under way, no other card, no menu or result card up; never on a paper round. */
function _beatTick () {
  if (!_beatsOn() || dialogueSystem.active || _tutQueue.length || vehicleState.parked || _winOpen()
    || paperRouteSystem.isActive() || !['idle', 'running'].includes(missionSystem.state)) return
  const p = vehicleState.position, v = vehicleState.velocity, s = economySystem.snapshot(), m = _mom()
  const c = poiSystem.list().find(q => q.type === 'expeditionCamp'), campM = c ? Math.hypot(c.x - p.x, c.z - p.z) : Infinity
  const key = beatDue({ missions: s.missions, day: daySystem.day(), hour: daySystem.hour(), deedsMet: s.halfPoints >= 2 * ECONOMY_PARAMS.campDeeds,
    half: s.halfPoints >= ECONOMY_PARAMS.campDeeds, oneShort: s.halfPoints >= 2 * (ECONOMY_PARAMS.campDeeds - 1),
    bossTaken: !!(_boss?.taken || _boss?.done), bossLive: _bossLive(), campM, pricesUp: economySystem.tierNow() > dayTier(1),
    closing: missionSystem.state === 'idle' && !!c && (v.x * (c.x - p.x) + v.z * (c.z - p.z)) / campM > 5 }, k => dialogueSystem.has(k))
  if (!key) return
  const by = (q, r) => () => !!q && Math.hypot(q.x - vehicleState.position.x, q.z - vehicleState.position.z) < r, momHere = by(m, EVENING_PARK_M), mom = key === 'beat-morning' && momHere()
  _tut(key, _fillCamp(BEATS[mom ? 'beat-morning-mom' : key]), null, true, mom ? momHere : key === 'beat-camp' ? by(c, BEAT.campM) : null)   // BUG-342: mom and the foreman, in person
}
/** FEAT-400 (finding 8): a passenger talks on the way, in the cab: live cards, no ring, on the beats' own terms. */
function _rideTick () {
  const j = missionSystem?.mission
  if (!_beatsOn() || missionSystem.state !== 'running' || !j?.passenger || !j.person || dialogueSystem.active || _tutQueue.length || vehicleState.parked || _winOpen()) return
  const leftM = missionSystem.routeRemaining(), card = (text) => [{ speaker: personLabel(j.person), sex: j.person.sex, live: true, text }]
  const l = rideLine(j.offerId, Math.max(0, j.distance - leftM), leftM, t => dialogueSystem.runS(card(t)), k => dialogueSystem.has(k))
  if (l) _tut(l.key, card(l.text), null, true, () => missionSystem.mission === j && missionSystem.state === 'running')   // BUG-342: with them in the cab
}
/** DEC-715: a shop's beat, in the voice of the person who runs it. */
function _shopBeat (key) {
  const who = _beatsOn() && key && (_servicePoi.type === 'expeditionCamp' ? BEATS['beat-camp'][0].speaker : personLabel(offerBoard?.people(_servicePoi.id)[0]))
  const at = _servicePoi
  if (who) _tut(key, BEATS[key].map(c => ({ speaker: who, ...c })), null, true, () => serviceScreen.isOpen && _servicePoi === at)   // BUG-342: at this counter, now
}
let _cardHere = null   // BUG-342: the `here` of the sequence up, with its key
function _pumpTut () {
  if (_cardHere && dialogueSystem.key !== _cardHere.key) _cardHere = null
  else if (_cardHere && !_cardHere.here()) { _cardHere = null; dialogueSystem.abort(); _renderDialogue() }
  for (let i = _tutQueue.length; i--;) if (_tutQueue[i].here?.() === false) _tutQueue.splice(i, 1)
  if (!_tutQueue.length || dialogueSystem.active || _heldPause() || _pauseOpen || storySystem.isEntering()) return
  const i = _tutQueue.findIndex(q => !dialogueSystem.waits(q.cards[0]))
  if (i < 0) return   // FEAT-400: a call does not ring over an offer or a result card
  const { key, cards, done, here } = _tutQueue.splice(i, 1)[0]
  _cardHere = here ? { key, here } : null
  _cardHold = true
  dialogueSystem.play(key, cards, done)
  if (cards[0].pays === 'topup') economySystem.topUp(TUT_TOPUP)   // DEC-802: mom's spending money, as the card that names it comes up
  _renderDialogue()
}

/** The tutorial is over — its paycheck heard, or skipped — and no card is up: free will (FEAT-184). The clock to free
 *  will's 07:00 on day 0 at the earliest (DEC-159), the run's own world loaded back from the
 *  tutorial seed (DEC-158), on a skip mom's two cards (SKIP_HOME, DEC-874), the last paycheck in the wallet (DEC-150), and Larry's call with RUN_INTRO
 *  (DEC-155). Every step is idempotent or keyed, so a resume between any two of them picks up where it stood. */
const _lunches = () => inventorySystem.list().filter(r => r.id === 'packedLunch').reduce((k, r) => k + r.n, 0)
/** BUG-198 / DEC-381 (owner, 2026-11-17: "make sure we get the three free meals when starting a new game"): the run proper
 *  starts on mom's three packed lunches (FEAT-173, items.md §1d). DEC-422/426: a played tutorial gets them at breakfast
 *  (four, one eaten there), so a run that opens on the firing has none until then; a skip, the tutorial's end and the
 *  paper scenario top them up to three. BUG-289: the skip tops up only in _checkOpeningEnd, AFTER the clock jumps
 *  to free will's 07:00 — a lunch granted before the jump aged 24 h, rotted, and the later top-up added three more. */
function _topUpLunches () { const n = 3 - _lunches(); if (n > 0) inventorySystem.grant('packedLunch', n, null, 'tutorial') }

function _checkOpeningEnd () {
  if (_paperScenario || !offerBoard || storySystem.isEntering()) return   // FEAT-62: the scenario has no opening to end
  const skipped = dialogueSystem.has(DLG.skipped)
  if (!skipped && !dialogueSystem.has(DLG.paycheck)) return
  if (dialogueSystem.active || _tutQueue.length || missionSystem?.isActive() || dialogueSystem.has(DLG.runIntro)) return
  if (daySystem.clockH() <= FREE_WILL_H + 0.1) daySystem.start(FREE_WILL.day, FREE_WILL.hour)   // a fresh start, fed and rested: a skip's and (DEC-874) a played one's
  if (_eveSpare) _undoSpare()
  if (skipped && !dialogueSystem.has(DLG.paycheck)) {   // DEC-874: on the run's own world, at mom's; the money lands with her card, as a played run's does
    if (_returnSeed) _returnToRunWorld(); else _tut(DLG.paycheck, SKIP_HOME, null, true)
    return
  }
  if (economySystem.payPaycheck()) _renderMissionUI()   // the HUD repaints at once: the tutorial is over
  if (_returnSeed) { _returnToRunWorld(); return }
  _topUpLunches()
  _tut(DLG.runIntro, skipped ? _runIntro() : LARRY_CALL.map(c => ({ ...c, live: true })), null, true)   // DEC-805: Larry's call, after Katie's on a skip; DEC-835: on the move after a played tutorial
  _markPlayed()   // FEAT-184: the tutorial is over
}

// ── FEAT-61: the paper route ───────────────────────────────────────────────────────────────
// Larry's route. A SIBLING of missionSystem — the two can never run at once (each one's park
// trigger and prompt yields to the other's active state), but neither is a mode inside the other.
//
// It plans on the same network missionSystem does — the play instance, frozen at the region radius
// behind story mode's loading screen. Nothing here streams a network of its own.
const paperRouteSystem = new PaperRouteSystem({
  getRoad:   () => roadSystem,
  getPois:   () => poiSystem,
  getRegion: () => storySystem?.region() ?? null,
  getCar:    _carTelemetry,
  getSeed:   () => worldSeed,
  getTerms:  () => economySystem.terms(),
  getTargetR: () => POI_PARAMS.poiHouseTargetR,
  // The ONE money path (FEAT-53). This mission prices itself on its own axis and hands over a
  // finished number; the wallet, the deeds and the mission count still accrue in economy.js.
  onSettle:  (payout, letter) => {
    const s = economySystem.settleFlat(payout, letter, offerBoard?.spec(paperRouteSystem.offer)?.bonus)
    // DEC-291: Larry's item is the same choice as any job's — priced here, taken or not on the result card (_syncItemChoice).
    if (s.award) { s.award.cost = itemCost(s.award.rewardId, s.payout); s.award.stowed = null }
    const id = paperRouteSystem.offer?.id
    if (id) offerBoard?.complete(id, daySystem.clockH())   // FEAT-67: Larry's slot then empties
    return s
  },
  // FEAT-61: accuracy money, banked as each paper lands. Same wallet, same module — but no points
  // and no mission count, because a delivery is not a settlement.
  onSpot:    (amount) => economySystem.addSpot(amount),
  // Larry talks while the tour routes. Once per run (DLG's seen-gate) — the second route must not
  // re-explain the throw — and `done` fires either way, because a skipped briefing still has to
  // release the offer.
  onBriefing: (done) => { dialogueSystem.play(DLG.paperRouteIntro, PAPER_ROUTE_INTRO, done); _renderDialogue() },
  // A finished route takes its papers off the lawns. Region exit does the same (see onRegionExit);
  // this is the other half of the rule the handoff flagged as missing.
  onEnd:     () => _clearThrownRolls(),
  // Parking at Larry's opens the map on the offer (owner, 2026-08-13). A paper route is fifteen
  // porches over as much as 2 km and the panel can only say so as a number — you cannot decide
  // whether to take it without seeing the SHAPE. Same seam a POI job already uses, and it fires at
  // 'offer' rather than on arrival because that is the first moment there is a route to preview.
  setMapOpen: (open) => _setMapOpen(open, paperRouteSystem?.markers()),
  getClockH: () => daySystem.clockH(),   // FEAT-113: world-time elapsed + Larry's deadline
  onChange:  () => _renderPaperUI(),
})
// FEAT-63: cached so the 10 Hz poll is a style write and not a DOM lookup.
const _recalcEl = document.getElementById('gps-recalc')
let _recalcOn = false

// ── FEAT-39: GPS navigation assist ───────────────────────────────────────────
// A pure guidance overlay: chevrons along the route ahead + a turn arrow over the next junction.
// It reads the route the mission ALREADY computed (mission.segments) — no routing, no per-frame
// RoadSystem query, and nothing anywhere near the input/physics path. Shown only once the run is
// live: during 'offer' the truck has not been teleported to the start yet, so arrows would point
// off elsewhere.
const _gpsFwd = new THREE.Vector3()
gpsSystem = new GpsSystem(scene, {
  getRoute: () => {
    // FEAT-61/63: the paper route gets guidance too, and it gets the SHORTEST WAY TO FINISH from
    // where the truck actually is — `line()`, which is the re-planned guide when there is one and
    // the priced tour otherwise.
    //
    // This used to be `route` (the tour as priced) on the argument that pointing anywhere else
    // would guide you along a line the clock is not measuring. That is true and it is exactly
    // backwards: once you have left the priced tour it is no longer a route you are driving, only
    // a number you are measured against, so the shortest completion is your best remaining chance
    // of beating it (owner, 2026-08-11). The clock measuring a different line is the REASON the
    // guidance must be optimal rather than faithful. Par itself never moves — see paper-route.js
    // line() for why route and guide are two objects.
    if (scenarioSystem.isActive()) return _tutLine(_scnGuide())   // FEAT-363 (DEC-645): a scenario's line to its next gate
    if (paperRouteSystem?.isCarrying()) return paperRouteSystem.gpsLine()   // FEAT-266: the leg to the next house on the tour
    const s = missionSystem?.state
    // 'staging' counts: that is precisely when a POI job wants guidance, because the reason the
    // start zone exists is that you may be pointing the wrong way and have to decide which.
    // FEAT-102: guideRoute(), not the mission — a fetch is guided one leg at a time.
    // FEAT-103: nor while a line taken at the camp is still on its way to the source — the route
    // starts THERE; the map's start pin and the source's lit park spot are the waypoint.
    if (missionSystem?.mission?.approach) return null
    // FEAT-170: the opening's evening has no job, only the way home to mom's (FEAT-184: the morning's, back to the joint).
    // BUG-203: no line (so no "Wrong way", gps.js _updateWrongWay) while the opening owns the screen — the firing, the
    // intro's card — until "play" is chosen (FEAT-403, DEC-775: the line is up from the key's prompt on).
    if (_tutDrive()) return _firingDay() && !dialogueSystem.has(DLG.played) ? null : _tutLine(_homeGuide())   // BUG-118: re-planned from the truck when it strays
    // FEAT-267: a demolition job's GPS is the leg to the next cluster on the remaining tour (_updateSite).
    if (_site?.guide.leg && _site.mission === missionSystem.mission && missionSystem.isOnJob()) return _site.guide.leg
    if (s === 'countdown' || s === 'staging' || s === 'running') return _tutLine(missionSystem.guideRoute())
    return _waypointOn() ? _tutLine(_waypoint.route) : null   // FEAT-211: last in line — a job's guide always wins
  },
  getCar: () => vehicleState.position,
  getSpeed: () => Math.hypot(vehicleState.velocity.x, vehicleState.velocity.z),   // BUG-332
  getFwd: () => { _gpsFwd.set(0, 0, -1).applyQuaternion(vehicleState.quaternion); const m = Math.hypot(_gpsFwd.x, _gpsFwd.z) || 1; return { x: _gpsFwd.x / m, z: _gpsFwd.z / m } },   // FEAT-215
  inArea: () => !!_site?.arrived && _site.mission === missionSystem.mission && missionSystem.isOnJob(),   // FEAT-400: among the targets, any pass is right
  // Read at BAKE time only (once per mission, plus while the bake is still partial): the design
  // profile the carve, the ribbon mesh and the physics all read. Without it the overlay bakes the
  // par oracle's elevation instead, which is a different pipeline stage and disagrees by up to
  // 27 m — see gps.js bakeRoute's ELEVATION SOURCE note.
  getRoad: () => roadSystem,
  // FEAT-297: the POI an objective stands for (matched by its x, z), so the route-end arrow can hover over its roof.
  getObjectiveTopY: (o) => { const q = poiSystem.list().find(p => Math.hypot(p.x - o.x, p.z - o.z) < 1); return q ? poiTopY(q) : null },
})

// ── FEAT-31: the testing lab ─────────────────────────────────────────────────
// An isolated flat world with painted, auto-timed tracks. Grid world only ever hid the TERRAIN
// chunks, so the ribbons/props/water stayed floating at their real elevations and every worldgen
// system kept streaming — the flat world read as "parked underneath the real one". enterLab()
// tears the generated world down properly (see below) and puts a bare plane + tracks in its place.
labSystem = new LabSystem(scene, () => ({
  x: vehicleState.position.x,
  z: vehicleState.position.z,
  speed: Math.hypot(vehicleState.velocity.x, vehicleState.velocity.z),
  brake: vehicleState.brake,
  throttle: vehicleState.throttle,
}))
initLabUi({ getLabSystem: () => labSystem })   // QUAL-38 step 7: right after labSystem is built

// ── FEAT-46: POI interaction ────────────────────────────────────────────────────────────────
// Within range of a marker cube, with no job already in flight → "park to begin mission". The
// prompt is NOT speed-gated (owner, 2026-07-29): it is an instruction, and hiding it until you had
// already slowed down meant the one thing telling you to stop only appeared once you had. So it
// reads at any speed as you pass the lay-by; what it asks for is what actually arms the offer.
// The mission that follows starts where you sit — no teleport (owner, 2026-07-28) — so the countdown
// runs out from under you on the pullout.
//
// THE TRIGGER IS THE PARKING BRAKE (owner, 2026-07-29), not a dedicated key: you roll into the
// lay-by, Space-latch the brake, and the offer opens. That reuses a control the player already has
// to use to stay put on a graded pad, and it means "taking a job" is the same physical act as
// parking — no interact key to advertise. Same rule will gate camping (FEAT-45): stop, latch,
// dialogue. The edge is what fires, so sitting latched next to a marker (or spawning latched) never
// re-opens an offer you just declined — you must release and re-pull. The run then launches with
// your own parking brake still latched, which is fine: W both drops the latch and drives away in one
// motion (vehicle.js's park state machine), the same as pulling away for real.
/**
 * FEAT-67: the board view map2d reads (see Map2D's getBoard doc). One object for the session; every
 * method reads the live board, clock and terms at call time.
 */
const _boardView = {
  /** The place's name, the title of its card on the map. */
  name (poiId) { return _tutWork(poiId) ?? offerBoard.poiName(poiId) ?? offerBoard.placeLabel(poiId) },
  /** FEAT-211: the run HUD's clock (_updateRunHud's notation), for the map's legend — the window covers the HUD. */
  clock () { return formatDue(Math.floor(daySystem.clockH() * 60) / 60) },
  /** Does POI `q` sell anything: a shop's shelf, or a pump's gas? */
  sells (q) { return SHOP_TYPES.has(q.type) || !!q.pumpZones?.length },
  status (poiId) {
    const now = daySystem.clockH()
    // FEAT-101: a budget giver with nothing on offer right now is still a giver — a gray diamond.
    if (!offerBoard.isGiver(poiId)) return { source: false, family: null, families: [] }
    // Per frame per diamond, so this must not PLAN: it drops only offers already known to have no
    // route (planDistinct memoizes null on the offer). The hover card and the prompt do the full
    // _takeableOffers check, so a dead offer grays its diamond the first time it is looked at.
    const live = _jointQuiet(poiId, now) ? [] : offerBoard.offers(poiId, now).filter(o => o.route !== null)
    // FEAT-210: every family on offer, once each, in offer order — the map splits the diamond by them.
    const families = [...new Set(live.map(o => offerBoard.spec(o)?.family).filter(Boolean))]
    return {
      source: true,
      family: families[0] ?? null,
      families,
    }
  },
  view (poiId, idx) {
    const now = daySystem.clockH()
    const offers = _takeableOffers(poiId, now)
    const next = offerBoard.nextTurnoverH(poiId, now)
    const nextText = next != null ? formatGameDuration(next - now) : null
    const n = offers.length
    const q = poiSystem.list().find(p => p.id === poiId), sells = SHOP_TYPES.has(q?.type)
    const more = { source: offerBoard.isGiver(poiId), nextText, sells, shelf: _shelfView(q, now), shelfNext: sells ? _shelfNext(poiId, now, q.type) : null }   // R-24
    if (!n) return { count: 0, idx: 0, card: null, poly: null, ...more }
    const i = ((idx % n) + n) % n
    const o = offers[i]
    const papers = offerBoard.spec(o)?.family === 'papers'
    const route = papers ? _larryRoute(o) : _planOffer(o)
    const card = offerBoard.card(o, {
      nowH: now, payTier: economySystem.terms().payTier,
      route,   // whole, as the giver's own card gets it: a fragile job's softened time is on it (DEC-883)
      customers: papers ? paperRouteSystem.sizes() : null,   // FEAT-141: the sizes on offer
      verdict: _offerVerdict(o), wanted: _wanted,
    })
    const poly = route?.poly ?? null
    return { count: n, idx: i, card, poly,
             // FEAT-102: a fetch's preview points at its PICKUP — its own end is back where you stand.
             start: route?.start ?? poly?.[0] ?? null, end: (route?.fetch ? route.legs[0].end : route?.end) ?? poly?.[poly.length - 1] ?? null,
             ...more }
  },
}
/** R-24: when the shop's next item lands, as a duration — or null when nothing is due for two days. */
function _shelfNext (poiId, now, type) {
  const h = nextStockH(poiId, now, type)
  return h != null ? formatGameDuration(h - now) : null
}

/** FEAT-137: what POI `q` sells as its map card lists it — you rang them, the way you know about the jobs — or null. A pump's gas
 *  first (a gas station is both), then the shelf as the shop screen prices it before any fitting (the day tier on the shelf price),
 *  one line per thing on it: an empty slot is no line (DEC-165). */
function _shelfView (q, now) {
  if (!q || !_boardView.sells(q)) return null
  const tier = economySystem.tierNow(), gas = q.pumpZones?.length ? [{ name: 'Gas', price: `$${pricePerVolume(_pumpPrice(q))}`, left: '' }] : []
  if (!SHOP_TYPES.has(q.type)) return gas
  return gas.concat(shelf(q.id, now, q.type).filter(Boolean).map(e => ({
    name: shelfName(e), price: `$${formatMoney(Math.round(shelfPrice(e) * tier * 100) / 100)}`, cond: e.cond, color: e.cond != null ? bandColor(e.cond) : null,
    left: e.expiresAt === Infinity ? 'always' : `${formatGameDuration(e.expiresAt - now)} left` })))
}

// FEAT-112: the truck as configured NOW — the fitted parts' load ratings folded over the stock ones.
// Re-read by partsSystem's onChange on every fit.
let TRUCK = truckConfig(DEFAULT_VEHICLE_MODEL)
const _HAUL_PIECE = PROP_MODELS.firewoodBundleA.collision.size   // one bundle; the pile is FEAT-114's
/**
 * FEAT-112: this offer's load verdict on the truck as configured, or null for cab cargo (courier,
 * papers — always fits). Handed to offerBoard.card(); never to the roll (SM-INV-12). `pieces` is a
 * haul's PICKED count (FEAT-114); without it a haul is judged on its whole stock.
 */
function _offerVerdict (offer, pieces = null) {
  const sp = offerBoard.spec(offer)
  // FEAT-122: stowed kit counts toward the same payload as the cargo (owner, 2026-10-16).
  const massKg = (sp?.stock && pieces != null ? pieces * HAUL_BUNDLE_KG : sp?.massKg ?? 0) + _carriedKg()
  if (sp?.stock) return loadVerdict(TRUCK, { massKg, size: _HAUL_PIECE, form: 'loose' })
  const row = sp?.load ? FREIGHT[sp.load] : null
  return row ? loadVerdict(TRUCK, { massKg, size: PROP_MODELS[row.model].collision.size, form: row.form }) : null
}

/**
 * FEAT-114: the haul load picker's read for the parked offer, or null when it isn't a haul. The pick
 * runs 1…max, max = the smallest of the stock, the truck's hard limit after stowed kit, and what the
 * wallet can buy at stockPrice (§5b). `n` is the slider's value clamped into that; max 0 = can't
 * afford a single piece.
 */
function _haulPick (offer) {
  const sp = offer && offerBoard ? offerBoard.spec(offer) : null
  const j = missionSystem.mission
  if (!sp?.stock || sp.line || !(j?.par > 0)) return null   // FEAT-103: a line's load is fixed and free
  const { payTier, region } = economySystem.terms()
  const price = stockPrice(j.par, payTier, sp.payMult)
  const hardN = Math.floor((massLimits(TRUCK).hardKg - _carriedKg()) / HAUL_BUNDLE_KG)
  const afford = price > 0 ? Math.floor(economySystem.money() / price + 1e-9) : sp.stock
  const max = Math.max(0, Math.min(sp.stock, hardN, afford))
  const limit = max >= sp.stock ? null : afford <= hardN ? 'wallet' : 'truck'   // BUG-237 B: which cap binds, for the note line
  const n = Math.max(1, Math.min(max, parseInt(document.getElementById('mp-count')?.value, 10) || max))
  const range = payRange(j.par, payTier, sp.payMult * n)   // FEAT-199: a bonus haul tips in cash too
  return { sp, offerId: offer.id, price, max, limit, n, cost: Math.round(n * price * 100) / 100,
           base: range.base, maxPay: range.max,
           need: sp.bonus ? rankTable('haul', region, sp.thingId)[sp.bonus.gate] : null,
           deedNeed: rankTable('haul', region, sp.thingId).B }
}
/** FEAT-114: show the picker for a haul offer — re-seeded to its max when the offer changes. */
let _pickOfferId = null
function _syncHaulPick (pick) {
  const row = document.getElementById('mp-pick'), el = document.getElementById('mp-count')
  if (!row || !el) return
  row.style.display = pick ? 'flex' : 'none'
  if (!pick) { _pickOfferId = null; return }
  el.min = '1'
  el.max = String(Math.max(1, pick.max))
  if (_pickOfferId !== pick.offerId) { _pickOfferId = pick.offerId; el.value = String(pick.max); pick = _haulPick(missionSystem.offer) }
  el.disabled = pick.max < 1
  const t = document.getElementById('mp-pick-text'), note = document.getElementById('mp-pick-note')
  // R-14: the slider states the PROFIT — what the drive banks after the stock is paid for — rather than
  // leaving "base $5.83 · costs $2.99" for the player to subtract ("profit", owner 2026-10-24; "nets"
  // was ambiguous). The range alone (DEC-872).
  const net = (v) => `$${formatMoney(Math.max(0, v - pick.cost))}`
  if (t) t.innerHTML = pick.max < 1 ? '<span class="mp-bad">can&rsquo;t afford the stock</span>'
    : `<b>${pick.n}</b> bundles &middot; cost $${formatMoney(pick.cost)} &middot; profit <span class="mp-pay">${net(pick.base)}</span>`
      + ` &ndash; <span class="mp-pay">${net(pick.maxPay)}</span>`
  // R-25 (bug, owner 2026-10-24): the warnings used to be appended to the same line, so dragging under
  // the item's count grew the text, widened the panel, moved the slider under the pointer, changed the
  // value, dropped the warning — a stutter loop. They live on their OWN fixed-height line now (CSS
  // #mp-pick-note), so nothing the readout says can move the slider. No letter (owner, 2026-10-23):
  // the count is the threshold.
  // BUG-237 B (owner: "why can I only take 11? It says 30 available"): the note names the cap that binds. [DEFAULT] wording.
  if (note) note.innerHTML = pick.max < 1 ? '' : [
    pick.limit === 'wallet' ? `you can afford ${pick.max} of ${pick.sp.stock}` : pick.limit === 'truck' ? `the truck carries ${pick.max} of ${pick.sp.stock}` : '',
    pick.need != null && pick.n < pick.need ? `too few for the ${pick.sp.bonus.name}` : '',
    pick.n < pick.deedNeed ? `deed: ${pick.n < rankTable('haul', economySystem.terms().region, pick.sp.thingId).C ? '0' : '1/2'} at this count` : '',
  ].filter(Boolean).join(' &middot; ')
}
/** FEAT-114: a bonus gate as the result card states it — the count on haul, never a letter. */
/** The job's kind for gateLine: 'haul' | 'freight', or null for a job ranked on time. */
function _missionKind (j) {
  return j.bundles ? 'haul' : j.cargoKg && !j.fragile ? 'freight' : null   // FEAT-267: demolition is courier's (DEC-399); DEC-822: so is fragile
}
function _missionGateLine (j) {
  // R-17: the same words the card used — gateLine's grammar.
  return gateLine(j.bonus.gate, _missionKind(j), j.terms?.region ?? 1)
}

/**
 * FEAT-67: Larry's tour for his hover card, or null while it is still planning. Starts (or restarts,
 * when the offer or the paper tier changed) the resumable job; _pumpLarryTour advances it.
 */
function _larryRoute (offer) {
  const tier = runPaper.tier
  const j = _larryTour
  if (j && j.offerId === offer.id && j.tier === tier) return j.done ? j.route : null
  _dropLarryTour()
  const larry = poiSystem.list().find(q => q.id === offer.poiId)
  if (!larry || !roadSystem) return null
  _larryTour = {
    offerId: offer.id, tier, done: false, route: null,
    // FEAT-141: every customer is deliverable — the card previews the top unlocked size's plot.
    it: planRoundJob(roadSystem, larry, poiSystem.customers(PAPER_PARAMS.tiers.length - 1), customersForTier(),   // BUG-134: the round you get
                    storySystem.region(), 100),
  }
  return null
}

/** Advance Larry's tour job by up to `budgetMs`. Each next() is well under half a millisecond. */
function _pumpLarryTour (budgetMs) {
  const j = _larryTour
  if (!j || j.done) return
  const t0 = performance.now()
  try {
    while (performance.now() - t0 < budgetMs) {
      const r = j.it.next()
      if (r.done) { j.done = true; j.route = r.value ?? null; j.it = null; break }
    }
  } catch (e) {
    console.warn('[board] Larry tour planning failed', e)
    j.done = true; j.route = null; j.it = null
  }
}

/**
 * Abandon Larry's tour job. return() runs the generator's `finally`, which hands its Held-Karp table
 * lease back — an abandoned job that skipped it would strand the lease (see planTourJob).
 */
function _dropLarryTour () {
  try { _larryTour?.it?.return() } catch (e) { /* already closed */ }
  _larryTour = null
}

/**
 * The offers at a POI the player can actually TAKE: live on the board AND plannable. The board rolls
 * offers without knowing the network, so it can post one with no route — seed 1813164377's tackle
 * shop fetches from the one general store, 8 km and 13 hops away, past the planner's 5.2 km / 9-hop
 * leg. Every reader (the park prompt, the brake, the map card and diamond, the parked panel's
 * refresh) goes through here, so none of them advertises an offer that opens nothing. Larry's offer
 * passes as-is: his tour plans asynchronously and is the paper route's to judge.
 */
function _takeableOffers (poiId, now) {
  if (!offerBoard || _jointQuiet(poiId, now)) return []
  return offerBoard.offers(poiId, now).filter(o => offerBoard.spec(o)?.family === 'papers' || _planOffer(o))
}

/**
 * FEAT-67: price one board offer — the offer→mission callback the parked panel and the map's hover
 * card share. Memoized ON THE OFFER (offerBoard.clearRoutes drops it with the network), so hovering
 * back and forth or cycling the panel plans each offer once. Deterministic: the planner draws from
 * the offer's own seeded stream. Papers return null — Larry's tour is the paper route's to plan.
 */
function _planOffer (offer) {
  if (!offerBoard || !offer) return null
  const sp = offerBoard.spec(offer)
  if (sp?.family === 'papers') return null
  // planDistinct resolves "no two offers at a POI are the same job" oldest-first and memoizes on the
  // offer; _planOne is the planner for ONE offer, told which destination POIs to avoid.
  return offerBoard.planDistinct(offer, _planOne)
}
// FEAT-65: the world siteTargets stands a site on — the carved ground the physics rides, and water.
const _demoWorld = {
  get road () { return roadSystem },
  height: (x, z) => terrainSystem.analyticHeight(x, z),
  isWater: (x, z) => !!waterSystem?.pondAt(x, z) || !!waterSystem?.streamChannelAt(x, z).inChannel,
  halfWidth: RANGER_PARAMS.roadHalfWidth,
}
function _planOne (o, exclude) {
  const s = offerBoard.spec(o)
  const poi = poiSystem.list().find(q => q.id === o.poiId)
  if (!s || !poi || s.family === 'papers') return null
  const dest = offerBoard.destWish(o, poiSystem.list(), exclude)
  const m = missionSystem.planOffer(poi, { rng: offerBoard.routeRng(o), dest, minM: s.bonus ? BONUS_LEG_MIN_M : 0 })   // an item needs the distance
  if (m) {
    // The contract's board-side terms ride on the mission: which offer it is (complete/cancel),
    // the bonus it carries, and its cash multiplier (a bonus offer pays BONUS_PAY_MULT of the line).
    m.offerId = o.id
    const barePar = m.par
    m.line = s.line ?? null   // FEAT-103: a requisition line — settles as a line, never pays
    // FEAT-114: a haul's spec pays PER PIECE; the plan assumes the whole stock until the picker
    // sets the real count at accept (bundles + payMult are rewritten there).
    m.payMult = s.stock ? s.payMult * s.stock : s.payMult
    m.bundles = s.stock   // FEAT-88: a haul load's piece count — null for every other family
    if (s.stock) m.par *= HAUL_PAR_SLACK   // the load slows the truck; payMult already ÷ the same
    // FEAT-96: a freight load is strapped in at accept. Its par grows with its mass and pay rides
    // par, NOT divided back out — a heavier load pays more (data/offers.js FREIGHT_PAR_SLACK_PER_KG).
    m.load = s.load
    m.cargoKg = s.load ? s.massKg : null
    m.fragile = s.fragile   // FEAT-97: tolerance + sound, or null
    m.phrase = s.phrase     // FEAT-400: its name, for knockLine
    m.loose = s.loose ? { kind: s.loose, massKg: s.massKg } : null   // the bed's one loose body
    m.atPickup = s.atPickup   // a fetch's wait at the pickup (the tire change), or null
    // FEAT-65: a demolition job's site — its targets on the shoulder of the route's last km. Placed here,
    // with the plan, so the card can count them; seeded, so a resumed job re-places the same ones.
    m.targets = s.targets ? siteTargets(m, s.targets, `demo:${worldSeed}:${o.id}`, _demoWorld) : null
    m.rankPar = m.targets?.length ? sitePar(m) : null   // DEC-827: the rank is timed over the targets alone
    m.noRing = !!m.targets   // FEAT-187: a demolition job has no destination circle — its clusters wear halos
    if (s.load) {
      m.par *= 1 + FREIGHT_PAR_SLACK_PER_KG * s.massKg
      // Freight tips less than haul (owner, 2026-10-11; a FEAT-69 knob since 2026-10-21) —
      // data/offers.js. Not fragile: it tips the whole line.
      if (!s.fragile) m.tipMult = FREIGHT_TIP_MULT
    }
    // FEAT-142: the giver's traits — the terms the spec does not already carry ride the mission to
    // accept (thresholds) and settle (tip, deeds). Pay, deadline, stock and fragile floors are in the spec.
    m.traits = s.traits
    if (s.tipMult !== 1) m.tipMult = (m.tipMult ?? 1) * s.tipMult
    m.thresholdScale = s.thresholdScale
    m.deeds = s.deeds
    m.thingId = s.thingId
    m.family = s.family; m.person = s.person; m.passenger = !!s.passenger; m.massKg = s.massKg   // FEAT-400: who speaks at the hand-over, and what the bed shows
    m.tutPay = s.pay ?? null   // FEAT-395: the tutorial's job pays its table by letter and cannot be failed
    m.noFail = !!s.pay
    // The pickup wait (the tire change) runs on the job's clock, so par carries it (owner,
    // 2026-10-22) — and pay rides par like any other par time.
    const waitS = s.atPickup ? s.atPickup.min / 60 * secPerGameH() : 0
    // DEC-883 [DEFAULT]: only a fragile job's TIME softens on old asphalt (`softPar`: its rank clock and deadline, stretched for the load
    // as par is). `par` stays the plain one and prices the pay, the tip and the item.
    m.softPar = s.fragile ? m.par * fragilePar(m.segments, worldSeed, s.fragile.shockFloorG) / barePar + waitS : null
    m.par += waitS
    m.bonus = s.bonus && { ...s.bonus, cost: itemPrice(s, m.par, economySystem.terms().payTier, economySystem.terms().region) }   // on the finished par: the card's own figure
  }
  return m
}

/**
 * The POI whose offer the player could open from here, or null. Proximity + mode only: there is no
 * speed gate, because the parking-brake latch IS the speed gate — vehicle.js only lets it engage
 * below ~5 km/h, so a moving truck cannot fire the trigger no matter how close the marker is.
 */
function _poiInReach () {
  if (!storySystem.isActive() || storySystem.isEntering()) return null
  // BUG-291 (DEC-051): a job in hand answers only the expedition camp (its card is a bed, a shelf and a fire, not just a giver);
  // a card still up (generating / offer / done) answers nothing.
  if (missionSystem && missionSystem.state !== 'idle' && !_jobHeld()) return null
  if (_tutDrive()) return null   // FEAT-170: no job before free will
  // FEAT-61: a route is a job in flight, same as any other — you cannot take work while doing work,
  // and Larry's own marker must not re-offer the route you are three houses into.
  if (paperRouteSystem.isActive() && !_jobHeld()) return null
  if (_campUi?.exped) return null   // FEAT-326: the expedition camp's own card is up (its prompt would show through it)
  // Only a job source answers the park trigger (FEAT-60). Without this the roster's other types would each win the
  // trigger and then have nothing to say — and mom's house, which outranks her own front door in the precedence below,
  // would offer freight instead of bed. FEAT-318: the one whose parking spot the truck is in.
  const held = _jobHeld()
  const q = poiSystem.list().find(q => q.jobs && !q.hidden && _inPoiSpot(q) && (!held || (q.type === 'expeditionCamp' && _campOffer())))
  if (q && _jointQuiet(q.id, daySystem.clockH())) return null
  return q ?? null
}

/** BUG-291: a job (a board mission or the paper route) is in hand: driving it, not just looking at its card. */
const _jobHeld = () => ['countdown', 'loading', 'staging', 'running'].includes(missionSystem?.state) || !!paperRouteSystem?.isCarrying()

/** A giver's card opens on its live offers. */
function _openOffers (poi, offers) {
  missionSystem.enterFromPoi(poi, offers, _planOffer)
  if (missionSystem.offers.length > 1) hintFire('offers')   // FEAT-395; nothing to flip between with one
}

/**
 * Is the truck in POI `q`'s parking spot? FEAT-88: a haul giver's is its drop zone, with your BED
 * over it — that is where the load lands. Anything else (FEAT-318, DEC-474): the truck's center in its PARK box —
 * the model's (the store's stalls, the lift) or the shoulder strip in front of the pad. A POI with neither has no spot.
 */
function _inPoiSpot (q) {
  const vp = vehicleState.position
  return q.drop ? _bedOverDrop(q) : overDropZone(q, vp.x, vp.z, PARK_SLACK, q.park)
}

/** FEAT-103: the source of a line taken at the camp while the truck is still on its way there, or null. */
function _approachPoi () {
  const j = missionSystem?.mission
  return j?.approach && missionSystem.state === 'staging' ? poiSystem.list().find(q => q.id === j.fromPoi) ?? null : null
}

/** FEAT-103: parking at that source starts the line (the fetch pickup's rule). True when it owns the prompt. */
function _updateLinePrompt (poiEl, pulled) {
  const q = _approachPoi()
  if (!q || !_inPoiSpot(q)) return false
  // FEAT-157: a freight / fragile line's load is handed over here, where it is, not at the camp's accept.
  const j = missionSystem.mission
  if (pulled && missionSystem.reachSource() && j.load) { void _loadFreight(j.load, j.cargoKg, j); playStrapTighten() }
  if (poiEl) {
    poiEl.style.display = pulled ? 'none' : 'block'
    if (!pulled) _poiHtml(poiEl, parkPrompt(q.drop ? 'park to load the firewood' : 'park to pick up'))
  }
  return true
}

/** FEAT-103: what the camp says when it has nothing to take. PLACEHOLDER words. */
/** FEAT-326 (DEC-120, DEC-507): the camp's line with a boss road, or null. PLACEHOLDER words (the owner's). */
function _campLine () {
  const boss = _campOffer()
  return boss === 'deeds' ? CAMP_GATE.replace('{deeds}', ECONOMY_PARAMS.campDeeds) : boss === 'offer' ? 'the crew needs a driver past the slides'
    : boss ? 'the road past the camp is open' : null
}
function _campGateText () {
  // FEAT-326 slice 5 (DEC-120, DEC-507): with a boss road the camp offers the boss mission, never the requisition.
  // PLACEHOLDER words (the owner's): the line before six deeds, the offer prompt, the line once taken.
  // Slice 6: with a boss road the brake opens the camp card (a bed, the shelf, the run), so every line carries the PARK badge.
  const boss = _campLine()
  if (boss) return `${boss}<br>${parkPrompt(_campOffer() === 'offer' && !_jobHeld() ? 'park to take the run, shop or rest' : 'park to shop or rest')}`
  const lines = offerBoard?.lines() ?? []
  if (lines.length && lines.every(l => l.state === 'done')) return 'the requisition is complete'
  if (lines.some(l => l.state !== 'closed')) return 'nothing to take here right now'
  return `the camp takes on drivers with ${ECONOMY_PARAMS.campDeeds} good deeds`
}

// Rising edge of the parking-brake latch (vehicleState.parked), sampled where the prompt is polled.
// Starts TRUE because a spawn/teleport seats the truck already latched — an offer must never open
// from a latch the player did not pull. The latch is sticky (a tap sets it and it stays), so polling
// at the prompt's ~10 Hz cadence cannot miss a real pull.
let _prevParkedForPoi = true
// BUG-178: a tow lands parked and owes its destination's answer (the pump, the service screen). The edge above is
// spent by the first poll whatever it finds, and a poll that ran while reach was still null left the truck on the
// lift with the prompt up and no screen. So the tow's answer is owed until the pump or the shop takes it, or the
// brake comes off. It answers only those two: an ordinary pull anywhere else is untouched.
let _towOwed = false
let _shopAfterHand = false   // BUG-313 (DEC-051): a job stop's hand-over just took the brake pull; the place's own pump/shop opens HAND_BEAT_S after it
let _shopAfterCard = false   // BUG-195: parked through a result card, the shop owed once it is put away

// FEAT-102: the fetch prompts. "park to acquire mission item" in reach of the pickup; after the
// latch, "get back to …!" for FETCH_HOME_MSG_S. Returns 'pickup' while the park prompt is up, 'msg' while the message shows
// (BUG-313: the message only says it; it holds no brake where a pump or shop answers), else false.
// FEAT-89: a multi-drop's stop short of the last works the same way — "park to hand it over",
// then "next stop: …!".
let _fetchHomeMsg = null, _fetchHomeUntil = 0
const FETCH_HOME_MSG_S = 4
const HAND_BEAT_S = 3   // of those, the seconds before the stop's pump / shop opens over it: time to read it, or to drive on and never open it [DEFAULT]
function _updateFetchPrompt (poiEl, pulled) {
  const now = performance.now()
  const pickIds = missionSystem?.pickupPoiIds() ?? []
  if (pickIds.length) {
    const vp = vehicleState.position
    // Same reach as the giver trigger: the stop's parking spot, whose curtain is the halo you park in (FEAT-318).
    // FEAT-291: whichever owed stop the truck is at — a multi-drop's are handed over in any order.
    const pq = poiSystem.list().find(q => pickIds.includes(q.id) && _inPoiSpot(q))
    const near = !!pq
    const j = missionSystem.mission, at = j.atPickup
    if (near && pulled && missionSystem.acquire(pq.id)) {
      _shopAfterHand = true
      if (at?.min) daySystem.advanceMinutes(at.min)   // the tire change — on the job's timer too; _planOffer put it in par
      const d = j.fetch ? null : _doorOf(j, pq.id, doorMood(j.family, gradeRun(missionSystem.rankElapsed(), clockPar(j), j.terms?.thresholds)))   // FEAT-400
      _fetchHomeMsg = `${d ? `${d.who ? `${_esc(d.who)}: ` : ''}<i>&ldquo;${_esc(d.text)}&rdquo;</i><br>` : ''}${at ? `${at.done} — ` : j.fetch ? '' : 'handed over — '}${j.fetch ? 'get back to' : 'next stop:'} ${_esc(_legLabel(j, missionSystem.curLeg()))}!`
      _fetchHomeUntil = now + FETCH_HOME_MSG_S * 1000
    } else if (near) {
      if (poiEl) { poiEl.style.display = 'block'; _poiHtml(poiEl, parkPrompt(at?.park ?? (j.fetch ? 'park to acquire mission item' : 'park to hand it over'))) }
      return 'pickup'
    }
  }
  if (_fetchHomeMsg && now < _fetchHomeUntil && missionSystem?.state === 'running') {
    if (poiEl) { poiEl.style.display = 'block'; _hudHtml(poiEl, _fetchHomeMsg) }
    return 'msg'
  }
  _fetchHomeMsg = null
  // Away from the pickup the fetch has nothing to say, and the brake falls through to the pump,
  // the camp and mom's door: a job is player state, not world state (owner, 2026-10-19).
  return false
}

/** FEAT-400 (finding 8): what the person at the end of a job, or at a multi-drop's stop, says: { who, sex, text } or null (the
 *  tutorial's job: Larry has his own cards). A fetch and a ride end with the giver; a demolition site has nobody by name. */
/** The lines said at the doors this run, oldest first: kept in the dialogue system's heard set, so a new run starts clean and the save carries them. */
const _doorSaid = () => dialogueSystem.seen().filter(k => k.startsWith('door:')).map(k => k.slice(5))
function _doorOf (j, poiId, mood) {
  if (j.tutPay) return null
  const type = poiSystem.list().find(q => q.id === poiId)?.type ?? null
  const d = doorLine({ id: j.offerId, leg: missionSystem.leg, type: j.passenger || j.fetch ? null : type, family: j.family, thingId: j.thingId, passenger: j.passenger && !j.line, fetch: !!j.fetch, mood }, _doorSaid())
  if (!d) return null
  dialogueSystem.hear('door:' + d.text)
  if (d.who) return d
  const p = j.targets ? null : j.fetch || j.passenger ? j.person : offerBoard?.people(poiId)[0]
  return { ...d, who: p ? personLabel(p) : null, sex: p?.sex ?? null }
}

/** FEAT-89: where leg `i` of a job ends, as the prompt and the HUD say it — a fetch's home, or a stop. */
function _legLabel (m, i) {
  return m.fetch && i === m.legs.length - 1 ? _fetchHomeLabel(m) : (offerBoard?.placeLabel(m.legs[i].poiId) ?? 'the next stop')
}

/** Who a fetch goes home to, as the prompt and the HUD say it. */
function _fetchHomeLabel (m) {
  const giver = poiSystem.list().find(q => q.id === m?.fromPoi)
  if (giver?.type === 'strandedMotorist') return 'the stranded motorist'
  return (giver && offerBoard?.placeLabel(giver.id)) || 'the giver'
}


// ── FEAT-45 Phase D: making camp, and sleeping ──────────────────────────────────────────────
//
// THE PROMPT'S SPEED GATE IS 20 kph (owner, 2026-07-30) — deliberately different from the POI
// prompt's any-speed rule right above. The two prompts are different kinds of thing: a POI is a
// LANDMARK you can see from the road, so its prompt is an instruction that must read as you go past;
// a campsite is a JUDGMENT about the ground you are on, and the vibe bar it carries is only
// meaningful when you are crawling along looking for a spot. Advertising a live score at 80 kph
// would be noise, and would put a meter on the driving HUD (SM-INV-3).
const CAMP_PROMPT_KPH = 20

// ── The camp's world-space furniture (owner's 2026-07-30 pass) ────────────────────────────────
// Two things, both placeholder art in FEAT-43's sense:
//   • the SITE MARKER — a ring on the ground at the spot the siting ray picked, shown while the
//     prompt is up. The ray means the camp no longer lands where the truck is, so without this the
//     player has no way to read where "make camp" is actually going to put them.
//   • the CAMPFIRE — ASSET-24, lit by src/campfire.js (flames, coals, embers, a flickering point
//     light), standing at the pad's `fire` slot once camp is made. It replaced the blue placeholder cube.
//   • the CAMP GEAR — FEAT-66, src/camp-gear.js: whatever is in the equipped pack, each item at its
//     slot on the pad (the bed and sleeping bag, tent, awning or tarp, cooking kit; the bedroll's and the
//     blanket's models are still to come — ASSET-78/79).
// camp.js stays THREE-free (the story-layer isolation rule): it hands out a pad record and main.js
// is the only place that becomes geometry.
const _campGroup = new THREE.Group()
_campGroup.name = 'camp'
scene.add(_campGroup)
const campfire = new CampfireFx(_campGroup)
const LIGHTS = [...lamps, campfire.light, _poiLight], LIGHT_STATES = lightStates(LIGHTS)   // BUG-344: every light of the world that comes and goes
const campGear = new CampGear(_campGroup)
window.__campGear = campGear   // dev handle — test/cdp-smoke.mjs dresses a pad and repacks it
window.__campSys = () => campSystem   // dev handle — test/cdp-smoke.mjs grades the tutorial's camping area for a site
// Unit ring (inner 0.86 / outer 1.0), laid flat and scaled to the live pad half-extent, so the
// campPadHalfM slider moves it without rebuilding geometry. No depth write: it is a read-out, and
// it must not z-fight the ground it is describing.
const _campMarker = new THREE.Mesh(
  new THREE.RingGeometry(0.86, 1, 32),
  new THREE.MeshBasicMaterial({ color: 0xffdc3c, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }))
_campMarker.rotation.x = -Math.PI / 2
_campMarker.visible = false
_campGroup.add(_campMarker)

/** Show/hide the siting ring at the spot the ray picked. Called from the prompt poll (~10 Hz). */
function _updateCampMarker (site) {
  const pad = site?.pad
  _campMarker.visible = !!pad
  if (!pad) return
  _campMarker.position.set(pad.x, pad.y + 0.25, pad.z)
  const s = pad.halfLen || CAMP_PARAMS.campPadHalfM
  _campMarker.scale.set(s, s, 1)
}

/**
 * Camp is established: light the fire, set out the packed gear and put the camera on the pad. The
 * camera seam is camera.js's focus override (setCameraFocus) — the minimal one: it reuses the chase
 * cam's existing drag-orbit angles, so the player can still look around camp, and clearing it hands
 * back to the follow lerp with no snap. Freecam is untouched and still outranks it.
 */
function _enterCampScene (site) {
  const pad = site?.pad
  if (!pad) return
  // Seat on the REAL ground, not pad.y: the camp bench is carved flat at pad.y − roadClearanceMargin
  // (road.js _poiPadCarve), so pad.y floats 0.25 m. analyticHeight reads the live carve, and
  // setCampPads has already run by the time we get here. pad.y stays as the fallback.
  const groundAt = (x, z) => { const gy = terrainSystem?.analyticHeight(x, z); return Number.isFinite(gy) ? gy : pad.y }
  const fire = slotXZ(pad, 'fire')
  campfire.show(fire.x, groundAt(fire.x, fire.z), fire.z)
  const guest = _firingDay() ? figureFor('Katie', null, 'sit') : null
  campGear.show(pad, inventorySystem.packed(), groundAt, guest)   // DEC-836: the picnic is the firing day's one camp (DEC-308); she sits there till it is broken
  if (guest) { const g = guestView(pad, groundAt); setCameraFocus(g.p, { theta: g.theta, phi: 0.45 }) }   // FEAT-400: Katie above her own cards
  else setCameraFocus({ x: pad.x, y: groundAt(pad.x, pad.z) + 1, z: pad.z })
  document.body.classList.add('camp-on')   // FEAT-155: the key is off (FEAT-128), so the gauges go too
}

/** Break camp / leave the region: fire out, gear packed away, camera back on the truck. */
function _exitCampScene () {
  document.body.classList.remove('camp-on')
  campfire.hide()
  campGear.hide()
  _campMarker.visible = false
  setCameraFocus(null)
}

// The camp dialogue's state, or null when it is closed. One object so every render reads one thing:
//   mode  'confirm' (make camp?) | 'camp' (break camp · sleep · fish) | 'sleep' (timer) | 'moms'
//         | 'truck'
//   site  the graded record the camp was made from (vibe + waterFound + pad); null at mom's
//   moms  true when this is mom's house — fixed average vibe, no pad, no fish. Mom's is a POI
//         (poi.js roster), NOT a camp; it borrows this dialogue's sleep path and nothing else.
//   truck true when sleeping in the cab (owner, 2026-10-19) — legal ANYWHERE, camp zone or not, at
//         day.js's flat truckSleepRateH. Same shape as mom's: no pad, no fire, no fish.
let _campUi = null
let _campBusy = false   // a fade is in flight: no second trigger, no double-dug pad
_menu('camp', () => !!_campUi, () => _closeCampUi())

/**
 * What the tent and its card show, or null when neither should: story mode, mission idle,
 * dialogue closed. Not looking → { collapsed } (the tent alone). Looking → ALWAYS a card (owner,
 * 2026-10-19: Z is a true toggle, so a hunt left on at speed reads on screen instead of popping up
 * when you next slow down): { fast, fastZone } above 20 kph (FEAT-308: whether this is a camping area), { truck } off camping ground, else the graded
 * site. Outside the tether or on bad ground is NOT null — those are the card's failure copies, and
 * telling the player why they cannot camp here is the entire job of a prompt.
 */
// "Looking for a campsite" — toggled by the tent icon or Z (owner, 2026-07-31: the full
// bar-and-copy prompt was intrusive when just driving through a zone; 2026-10-16: the bottom chip
// became the tent in the top-right icon column; 2026-10-19: the tent shows everywhere in story
// mode, because the truck is a bed anywhere). Not looking, the tent is the whole UI AND the
// siting ray never runs AND the brake latch will not open the camp dialogue — looking is how the
// player says "I'm shopping for ground now". It stays on until they turn it off, or break camp (BUG-142).
let _campSeek = false

/** On a POI's ground (its pad or its parking spot, FEAT-318): the place does the work there, so the
 *  tent and the tow stand down (owner, 2026-10-23). Mom's door is its own test (_atMomsHouse). */
function _atPoi () {
  const vp = vehicleState.position
  return poiSystem.list().some(q => !q.hidden && onPoiGround(q, vp.x, vp.z, PARK_SLACK))   // FEAT-318: its pad or its spot
}

function _campPromptState () {
  if (!storySystem.isActive() || storySystem.isEntering()) return null
  if (_firingDay() && _dayStop() !== 'camp') return null   // DEC-308: on the firing day a camp only at the camping area's stop
  // FEAT-113 (owner, 2026-10-15): a job IN HAND may camp — the night spends world time against its
  // tip and deadline. Only the panels (an offer up, a result card) still refuse. The truck stays
  // parked where it is; nothing about camping moves it or its bed.
  if (missionSystem && missionSystem.state !== 'idle' && !missionSystem.isOnJob()) return null
  if (paperRouteSystem.isActive() && !paperRouteSystem.isCarrying()) return null
  if (_campUi || _campBusy) return null
  if (_atPoi()) return null
  // Collapsed: nothing is paid at all — no zone scan, no ray, no grading.
  if (!_campSeek) return { collapsed: true }
  // FEAT-308 (DEC-451): at speed the card still says whether this is camping ground (the disc scan is
  // cheap); only the grading ray waits for the slow-down.
  const zone = campSystem.campable(vehicleState.position.x, vehicleState.position.z)
  if (Math.hypot(vehicleState.velocity.x, vehicleState.velocity.z) * 3.6 > CAMP_PROMPT_KPH) return { fast: true, fastZone: zone }
  if (!zone) return { truck: true }
  const g = campSystem.evaluate(vehicleState.position.x, vehicleState.position.z)
  return g.inZone ? g : { truck: true }
}

// ── FEAT-50: the pump visit ───────────────────────────────────────────────────────────────────
// Pull alongside a pump island into one of its two zones (prop-models.js `pumpZones`), pull the
// handbrake: the pump opens. HOLD F to pump — the whole time — and the handbrake down pays what is on
// the counter (owner, 2026-10-16). FuelStop (src/fuel-stop.js) is the machine; this owns where you
// are, the keys, the DOM and the sound. Stepped on the fixed physics step, so a fill is 10 s of real
// driving time and pauses when the game does.
const fuelStop = new FuelStop()
pad.pumpActive = () => fuelStop.isOpen   // the pad's LT pumps (DEC-467) while the pump is open (gamepad.js PUMP_KEYS)
let _fHeld = false
window.addEventListener('keydown', e => { if (!e.repeat && e.key.toLowerCase() === 'f') _fHeld = true })
window.addEventListener('keyup', e => { if (e.key.toLowerCase() === 'f') _fHeld = false })
window.addEventListener('blur', () => { _fHeld = false })
let _pumpReceiptT = 0     // s left on the settled receipt's hold
let _pumpBounceT = 0      // s left on the counters' settle-bounce

/** FEAT-168: fuel rides the day tier like parts and the tow, to the cent. FEAT-209: each station sits within ±5 % of
 *  that day price. $/gal at pump POI `q` now: what its pump locks on open, and what its card on the map shows. */
function _pumpPrice (q) {
  return Math.round(RANGER_PARAMS.fuelPricePerGal * economySystem.tierNow() * stationPriceFactor(worldSeed, q.id, econDay()) * 100) / 100
}

/** The pump island whose zone the truck is in (story mode, no dialogue up), or null. */
/** DEC-323 → DEC-801: on a played firing day every pump is shut and its halo hidden but while the early fill-up is the
 *  stop (DEC-776) — the tank is done by the snack, whose peanuts are bought from a shopping spot. */
function _pumpsShut () { return _firingDay() && dialogueSystem.has(DLG.played) && (_dayStop() !== 'pump' || !_gasCallPaid()) }   // DEC-804: a short leg — the pump waits for her $3
function _pumpInReach () {
  if (!storySystem.isActive() || storySystem.isEntering()) return null
  if (_campUi || _campBusy || _pumpsShut()) return null
  if (missionSystem?.state === 'done' || paperRouteSystem?.state === 'done') return null   // BUG-195: the result card first, as at a shop (_serviceInReach)
  const vp = vehicleState.position
  for (const q of poiSystem.list()) {
    if (!q.pumpZones || q.hidden || Math.hypot(q.x - vp.x, q.z - vp.z) > 20) continue
    if (q.pumpZones.some(z => overDropZone(q, vp.x, vp.z, PARK_SLACK, z))) return q
  }
  return null
}

/** The tutorial's pump: the station by work while its fill-up is due (DEC-776). */
const _tutPump = () => _firingDay() && !!_evePump && !_evePump.done && fuelStop.poiId === _evePump.q.id
/** What the open pump may sell up to. DEC-719 (owner 2026-12-14: "you only buy $3 of fuel so every player can afford the
 *  same amt of gas"): at the tutorial's pump exactly mom's gas money (TUT_PARAMS.gasCash), whatever her job paid. */
const _pumpWallet = () => _tutPump() ? Math.min(economySystem.money(), TUT_PARAMS.gasCash) : economySystem.money()
/** FEAT-184 (DEC-151) → DEC-719: at the tutorial's pump, until her gas money is in the tank (and while there is room), mom
 *  makes you fill — the handbrake holds. */
function _momMakesYouFill () {
  if (!_tutPump() || !(fuelStop.price > 0)) return false
  const room = RANGER_PARAMS.fuelTankGal - vehicleState.fuel.gal > 0.05
  return room && _pumpWallet() - fuelStop.sale >= fuelStop.price * 0.05   // a twentieth of a gallon's worth left to buy
}
/** Every spend the player causes (pump, shop, service, tow, job stock): the wallet's answer, and a coin on wood when it paid (FEAT-345, DEC-571). */
function _pay ($) {
  const ok = economySystem.spend($)
  if (ok && $ > 0) playSample('money/paying', { gain: 0.8 })
  return ok
}
// FEAT-345 (DEC-571): the library loops that follow the world. Day birds on the sky's day, the camp fire while it burns,
// the two stream layers by distance to the nearest stream, the job site's hammering near its POI. All quiet by design.
const BIRDS_LEVEL = 0.1, FIRE_LEVEL = 0.3, STREAM_LEVEL = 0.12, JOBSITE_LEVEL = 0.12
const STREAM_REACH_M = 120, STREAM_NEAR_M = 20, JOBSITE_REACH_M = 70
let _bushWas = false
const _birdsFade = makeBirdsFade()
let _streamT = 0, _streamNear = 0, _streamFar = 0
/** Distance [m] from (x, z) to the nearest stream's bank edge (0 inside it), or Infinity. */
function _streamBankDist (x, z) {
  let best = Infinity
  for (const st of waterSystem.streamsInBBox(x - STREAM_REACH_M, z - STREAM_REACH_M, x + STREAM_REACH_M, z + STREAM_REACH_M)) {
    const pts = st.points
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], abx = b.x - a.x, abz = b.z - a.z, len2 = abx * abx + abz * abz
      if (len2 < 1e-9) continue
      const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / len2))
      best = Math.min(best, Math.hypot(x - a.x - abx * t, z - a.z - abz * t) - (a.w ?? st.width) - st.bankWidth)
    }
  }
  return Math.max(0, best)
}
function _stepAmbienceBeds (on, p, dt) {
  const k = (m, reach) => on ? Math.max(0, 1 - m / reach) : 0
  const day = on ? 1 - nightWeight(SKY_CYCLE.hour) : 0
  const fast = stepBirdsFade(_birdsFade, Math.hypot(vehicleState.velocity.x, vehicleState.velocity.z), dt)   // FEAT-360: wind drowns the birds above 10 mph
  setBed('ambience/birds-1', BIRDS_LEVEL * day * fast)
  setBed('ambience/birds-2', BIRDS_LEVEL * day * fast)
  setBed('ambience/campfire', on && campfire.lit && !_campBusy ? FIRE_LEVEL : 0, 0.4)
  if ((_streamT -= dt) <= 0) {   // the stream walk is a polyline scan: 4 Hz is plenty for a fade
    _streamT = 0.25
    const d = on && waterSystem && !_labActive ? _streamBankDist(p.x, p.z) : Infinity
    _streamNear = k(d, STREAM_NEAR_M); _streamFar = k(d, STREAM_REACH_M)
  }
  setBed('ambience/stream-near', STREAM_LEVEL * _streamNear)
  setBed('ambience/stream-far', STREAM_LEVEL * _streamFar)
  const site = on ? poiSystem.nearest(p.x, p.z, JOBSITE_REACH_M, false, 'workSite') : null
  setBed('ambience/jobsite', site ? JOBSITE_LEVEL * k(Math.hypot(site.x - p.x, site.z - p.z), JOBSITE_REACH_M) : 0)
}
/** The pump's close: the sale on the counter is final — paid, the cans topped up, the receipt held a beat. */
function _settlePump () {
  const { sale } = fuelStop.settle()
  if (fuelStop.cans.length) inventorySystem.refill(fuelStop.cans)
  setPumpFlow(false)
  if (sale > 0) { _pay(sale); playRegister() }
  if (sale > 0 && _evePump && !_evePump.done) { _evePump.done = true; _eveningGuide = undefined; _renderMissionUI() }   // FEAT-184
  _pumpReceiptT = sale > 0 ? 2.5 : 0
}
_menu('pump', () => fuelStop.isOpen, _settlePump)
// DEC-465/466 (Ventura Highway): the pad's B closes the pump and pays, as leaving by the gas does minus the driving off (the
// truck stays parked; the gas releases the brake). Mom's forced fill-up stays forced: B does nothing there.
pad.pumpClose = () => { if (fuelStop.isOpen && !_momMakesYouFill()) _settlePump() }
// DEC-465: the park tap's own at-rest test (_parkLocked's _mapAtRest; park-brake.js PARK_SPEED): parked, or under 5 km/h.
pad.atRest = () => !!vehicleState.parked || Math.hypot(vehicleState.velocity.x, vehicleState.velocity.z) < PARK_SPEED
/** One physics step of an open pump. Handbrake down (or leaving story mode) settles the sale. */
function _stepFuelStop (dt) {
  if (!fuelStop.isOpen) return
  if (!vehicleState.parked && storySystem.isActive() && _momMakesYouFill()) { vehicleState.parked = true; if (!dialogueSystem.active) _tut('tut-fillup') }   // FEAT-400: never queued behind her call, to land after the $3 is spent (the pump's own line says it meanwhile)
  if (!vehicleState.parked || !storySystem.isActive()) { _settlePump(); return }
  fuelStop.step(dt, _fHeld, vehicleState.fuel, RANGER_PARAMS, _pumpWallet())   // DEC-719: the tutorial's pump stops at mom's $3
  switch (fuelStop.event) {
    case 'start':  setPumpFlow(true); break
    case 'stop':   setPumpFlow(false); _pumpBounceT = 0.3; break
    case 'full':   setPumpFlow(false); playShutoff(); _pumpBounceT = 0.3; break
    case 'gallon': playGallonClick(); break
  }
}

// The counters are MECHANICAL DRUMS, odometer-style (fuel-stop.js drumPositions has the carry): each drum is a 0–9
// strip (plus a trailing 0 for the wrap) slid by translateY.
const _pumpEl = {}
function _pumpDrums (id, n, dp) {
  const el = document.getElementById(id)
  if (!el || el.childElementCount) return
  for (let i = 0; i < n; i++) {
    if (i === n - dp) el.insertAdjacentHTML('beforeend', '<span class="pd-dot">.</span>')
    el.insertAdjacentHTML('beforeend', '<span class="pd-drum"><span class="pd-strip">' + '0123456789'.split('').concat('0').join('<br>') + '</span></span>')
  }
}
function _setDrums (id, value, dp) {
  const strips = document.getElementById(id)?.querySelectorAll('.pd-strip')
  if (!strips) return
  const pos = drumPositions(value, strips.length, dp)
  for (let i = 0; i < pos.length; i++) strips[i].style.transform = `translateY(${-pos[i] * 1.15}em)`
}
/** Per frame: the pump face, its hint line, and the receipt's hold + fade. */
function _renderPumpDisplay (dt) {
  pumpFaces.update(fuelStop.isOpen ? _poiMeshes.get(fuelStop.poiId) : null, vehicleState.position,   // FEAT-233: the same numbers, on the pump
    { sale: fuelStop.sale, gal: fuelStop.gal, price: fuelStop.price }, fuelStop.state === 'pumping' ? RANGER_PARAMS.fuelFillGalPerS : 0)
  const el = _pumpEl.root ??= document.getElementById('pump-display')
  if (!el) return
  _pumpReceiptT = Math.max(0, _pumpReceiptT - dt)
  _pumpBounceT = Math.max(0, _pumpBounceT - dt)
  const show = fuelStop.isOpen || _pumpReceiptT > 0
  el.classList.toggle('on', show)
  if (!show) return
  _pumpDrums('pd-sale', 4, 2); _pumpDrums('pd-gal', 5, 3)
  const r = fuelStop.isOpen ? { gal: fuelStop.gal, sale: fuelStop.sale } : fuelStop.receipt
  _setDrums('pd-sale', r.sale, 2)
  _setDrums('pd-gal', r.gal, 3)
  el.classList.toggle('flowing', fuelStop.state === 'pumping')
  el.classList.toggle('bounce', _pumpBounceT > 0)
  el.classList.toggle('receipt', !fuelStop.isOpen)
  document.getElementById('pd-price').textContent = '$' + fuelStop.price.toFixed(2)
  const broke = fuelStop.isOpen && fuelStop.price > 0 && _pumpWallet() - fuelStop.sale < 0.005
  // a latched shutoff still reads full while the idling engine sips the tank a hair below it
  const tankFull = vehicleState.fuel.gal >= RANGER_PARAMS.fuelTankGal - 1e-6
  const full = (tankFull && !fuelStop.cans.some(c => c.cap - c.gal > 1e-6)) || (fuelStop.cutoff && !broke)
  // FEAT-305: its key, in the pad's layout (DEC-431). DEC-466 Ventura Highway: A is the handbrake here and B is back (it pays).
  const pay = !padBByMotion() ? `release the handbrake ${keycap('Space')} to pay`
    : `<span class="kc-kb">release the handbrake ${keycap('Space')} to pay</span><span class="kc-pad">release the handbrake ${keycap('Space')} to pay · ${keycap('Esc', 'B')}back</span>`
  document.getElementById('pd-hint').innerHTML = !fuelStop.isOpen ? 'thank you — drive safe'
    : _momMakesYouFill() ? `mom's $${TUT_PARAMS.gasCash} of gas · hold ${keycap('F')} till the sale reads $${TUT_PARAMS.gasCash.toFixed(2)}`   // FEAT-403 (FEAT-404 row 3): her one rule, [DEFAULT] words
    : full ? `${fuelStop.cans.length ? 'all full' : 'tank full'} · ${pay}`
    : broke ? `that's all you can afford · ${pay}`
    : tankFull ? `tank full · hold ${keycap('F')} to fill the jerry can · ${pay}`
    : `hold ${keycap('F')} to pump · ${pay}`
}

// ── The Recovery chip (FEAT-50 running dry → SM-3 in full) ───────────────────────────────────
// Nothing pops up when the truck gives out: the chip sits in the PARK ZONE with V and Tab (owner,
// 2026-10-22), always there in a story run and live once parked, like them (a tow is a phone call —
// SM-3, 2026-10-20). The card lists the tows (src/recovery.js): to the nearest gas station (dry) or
// service center (any time), and the mobile tire service (FEAT-162). Can't continue and can't afford
// anything that cures it: the run ends by itself ("You broke down.", SM-INV-1, _checkStranded).
let _recoveryOpen = false
_menu('recovery', () => _recoveryOpen, () => { _recoveryOpen = false; _updateRecovery() })

/** The nearest POI passing `test`, with its distance in km. */
function _nearestPoi (test) {
  const vp = vehicleState.position
  let best = null, bestD = Infinity
  for (const q of poiSystem.list()) {
    if (q.hidden || !test(q)) continue
    const d = Math.hypot(q.x - vp.x, q.z - vp.z)
    if (d < bestD) { bestD = d; best = q }
  }
  return best && { q: best, km: bestD / 1000 }
}

/** A tow quote to the nearest POI passing `test`, or null when none is in the region. */
function _towQuote (test) {
  const dest = _nearestPoi(test)
  if (!dest) return null
  // FEAT-184 stage 4: the worst day's tow is on mom [DEFAULT] — the evening's only tow costs hours, not money.
  // DEC-475: a run's free tows (the tows row) come first — in a story run past the tutorial, the only place _rulesNow() is not Classic's.
  const free = !_tutDrive() && storySystem.isActive() && _towsUsed < DIFFICULTY_ROWS.tows[_rulesNow().tows].n
  return { ...dest, free, price: _tutDrive() || free ? 0 : towPrice(dest.km, economySystem.tierNow(), ECONOMY_PARAMS), hours: towHours(dest.km, ECONOMY_PARAMS) }
}
// A pump island sells fuel (until ASSET-13's station has zones); an auto shop is a service center.
const _FUEL_SELLER = q => !!q.pumpZones
const _SERVICE_CENTER = q => q.type === 'autoShop'

/**
 * Pay for a tow and land at `seat`. The seat is teleportToGround's minus its side effects: no "spawn
 * point set" toast, and the R spawn is put back afterwards — a tow is a trip, not a new home. The
 * truck lands parked and owes the destination its answer (_towOwed): the pump opens, the service screen opens.
 */
function _towTo (t, seat) {
  if (!t || !_pay(t.price)) return
  if (t.free) _towsUsed++   // DEC-475
  runLog.on && runLog.event('tow', { to: t.q?.type, poiId: t.q?.id, km: t.km, price: t.price, hours: t.hours, wallet: economySystem.money() })   // FEAT-242
  if (_firingDay()) _eveTowed = true   // FEAT-184 stage 5: the worst day's tow — it's night when you drive home
  _recoveryOpen = false
  const prev = _spawnOverride
  _spawnOverride = { align: true, drop: 0.3, ...seat }
  storySystem?.notifyTeleport()
  daySystem.advanceMinutes(t.hours * 60)
  daySystem.takeSkip()   // the tow has its own line, not the afternoon's
  _say(towLine(t.km, t.price, t.hours))   // FEAT-410 (DEC-767)
  void _reseatTruckAtSpawn().then(() => {
    _spawnOverride = prev
    _towOwed = true
  })
}
// BUG-114: the seat is poi.js towSeat — a pump zone, a park box (FEAT-178: the shop's lift), or a keyless pad's
// road-side strip, never the marker.
/** FEAT-370 (DEC-654): the fuel delivery to the nearest seller's spot: free in the tutorial drive like the tows, never free
 *  off a free tow (it does not use one up), and capped under the tows' full prices. */
function _deliveryQuote (fuelTow, shopTow) {
  const tier = economySystem.tierNow(), gal = RANGER_PARAMS.fuelTankGal - (vehicleState.fuel?.gal ?? 0)
  const unit = RANGER_PARAMS.fuelPricePerGal * stationPriceFactor(worldSeed, fuelTow.q.id, econDay())   // the pump's price before the tier
  const caps = [fuelTow, shopTow].filter(Boolean).map(t => towPrice(t.km, tier, ECONOMY_PARAMS))
  const q = fuelDeliveryQuote(gal, unit, fuelTow, caps, tier, ECONOMY_PARAMS)
  return _tutDrive() ? { ...q, price: 0 } : q
}
function _towToFuel () {
  const t = _towQuote(_FUEL_SELLER)
  if (t) _towTo(t, towSeat(t.q))
}
function _towToShop () {
  const t = _towQuote(_SERVICE_CENTER)
  if (t) _towTo(t, towSeat(t.q))
}
// ── Roadside tire work (owner, 2026-10-22): the player picks the tire on the damage screen's
// pictogram (DamageScreen.pick), sees each corner's tire, wheel and air, and confirms with the time on
// the button. Cancel or done, it goes back to the inventory.
const _CORNER = ['FL', 'FR', 'RL', 'RR']
const _tireNote = (c) => PARTS[partsSystem.fitted(`tire${_CORNER[c]}`)]?.name ?? 'Tire'
const _backToInventory = () => { if (vehicleState.parked) inventoryScreen.open() }
const _afterRoadsideWork = (h) => { runLog.on && runLog.event('roadside', { hours: h, flat: damageModel.flat.slice() }); damageModel.publish(RANGER_PARAMS); daySystem.advanceMinutes(h * 60) }   // FEAT-242: the log line

/** The spare's inventory effect (ITEMS.spareTire.use): any corner, flat or not, spareFitHours() on the clock. */
/** DEC-359 (owner, 2026-11-17): the worst day's flat is LOOKED AT (V, the damage screen) before any tire work — the lesson order is
 *  locked. Silent: mom's V card is still on screen (it waits for the V), so the player is already told. */
const _tireLocked = () => _firingDay() && _eveFlat && !dialogueSystem.has('tut-damage')
function _pickSpare (e) {
  inventoryScreen.close()
  if (_tireLocked()) return
  const trap = e.flat && _firingDay()   // FEAT-184 stage 4 / FEAT-217 (xbnc): the worst day's flat spare is found out AFTER the player tries it on a corner
  damageScreen.pick({
    title: 'Fit the mounted tire',
    corner: (c) => trap ? damageModel.flat[c] : !e.flat,   // FEAT-305: the lesson's spare goes on the flat corner, no other
    note: _tireNote,
    about: `The mounted tire: ${condLine({ ...e, kind: 'part' })}.` + (e.flat ? ' Plug it before it goes on.' : ''),
    actions: ({ corner }) => [{ label: `Swap it on — ${formatGameDuration(spareFitHours(inventorySystem))}`, run: () => {
      const h = spareFitHours(inventorySystem)
      if (fitSpare(partsSystem, damageModel, inventorySystem, inventorySystem.indexOf(e), corner) >= 0) _afterRoadsideWork(h)
      else if (trap) { _tut('tut-spareflat') }
    } }],
    onClose: _backToInventory,
  })
}

// FEAT-403 (DEC-781: "swap from the condition screen"): the condition screen's own "Fit the spare", beside the flat.
damageScreen.spare = () => runInventory.entries.some(e => e.id === 'spareTire')
damageScreen.workOk = () => !serviceCenter.cart.length
damageScreen.onSpare = () => inventorySystem.use('spareTire')   // the item's own use: ITEMS.spareTire → _pickSpare

/** FEAT-177: the damage screen's "Swap two wheels" — pick one corner, then the button for the other. */
const _CORNER_WORD = ['front left', 'front right', 'rear left', 'rear right']
damageScreen.onSwap = () => damageScreen.pick({
  title: 'Swap two wheels',
  corner: () => true,
  note: _tireNote,
  about: 'Each tire and wheel moves with its wear, and a flat stays flat.',
  actions: ({ corner }) => [0, 1, 2, 3].filter(c => c !== corner).map(c => ({
    label: `Swap with the ${_CORNER_WORD[c]} — ${formatGameDuration(swapCornerHours(inventorySystem))}`,
    run: () => { const h = swapCornerHours(inventorySystem); if (swapCorners(partsSystem, damageModel, corner, c)) _afterRoadsideWork(h) },
  })),
})

/**
 * The plug kit (owner, 2026-10-21): any flat — a corner, or a tire in the inventory. "Pump it by hand"
 * is always offered; "Inflate it" when a compressor is aboard. Each is the whole stop.
 */
const _PLUG_LABEL = {
  pump: { label: 'Pump it up by hand', icon: 'bikePump' },
  compressor: { label: 'Inflate it with the compressor', icon: 'compressor' },
}
function _pickPlug (target = null) {
  inventoryScreen.close()
  if (_tireLocked()) return
  damageScreen.pick({
    title: 'Plug a tire',
    target,
    corner: (c) => damageModel.flat[c],
    note: _tireNote,
    loose: inventorySystem.list().filter(r => PARTS[r.id]?.slot === 'tire')
      .map(r => ({ index: r.index, name: r.name, line: condLine(r, { air: false }), flat: r.flat, ok: r.flat })),
    actions: (t) => plugMethods(inventorySystem).map(how => ({
      label: `${_PLUG_LABEL[how].label} — ${formatGameDuration(PLUG_H[how])}`, icon: _PLUG_LABEL[how].icon,
      run: () => { const h = plugTire(damageModel, inventorySystem, how, t); if (h >= 0) _afterRoadsideWork(h) },
    })),
    onClose: _backToInventory,
  })
}

/** Zip ties or duct tape (FIELD_REPAIR): any of its parts below the cap, one use a pick, instant (FEAT-325). */
function _pickFieldRepair (id) {
  inventoryScreen.close()
  const pct = (c) => Math.round(c * 100) + '%'
  damageScreen.pick({
    title: `Patch it up — ${inventorySystem.nameOf(id).toLowerCase()}`,
    tracks: FIELD_REPAIR[id].tracks.map(t => ({ id: t, ok: fieldRepairable(damageModel, t),
      line: fieldRepairable(damageModel, t) ? `${pct(damageModel.get(t))} → ${pct(fieldRepairTo(damageModel, id, t))}`
        : `${pct(damageModel.get(t))} · as far as it goes` })),
    actions: ({ track }) => [{ label: FIELD_REPAIR[id].hours > 0 ? `Patch it — ${formatGameDuration(FIELD_REPAIR[id].hours)}` : 'Patch it', icon: id, run: () => {   // FEAT-325: instant
      const h = fieldRepair(damageModel, inventorySystem, id, track)
      if (h >= 0) _afterRoadsideWork(h)
    } }],
    onClose: _backToInventory,
  })
}

/**
 * The inventory's roadside choices for the selected item: a flat tire, with a kit aboard, opens the plug
 * picker with it picked; a part you can swap by hand (the air filter) goes on, the time on the button.
 */
// FEAT-138: the hi-lift jack. Its cooldown is real time (owner, 2026-10-24); the balance angles are
// re-read at each start because a vehicle preset edits RANGER_PARAMS in place.
const hiLift = new HiLift(rollBalance(RANGER_PARAMS))
const _now = () => performance.now() / 1000

/** FEAT-116: wrap a fragile job in the pads `ids` (items' `protect`): the row scales, `fragileRed` rides to makeFragile, `pads` to the save. */
function _padJob (j, ids) {
  if (!ids.length) return
  const { row, red } = protectRow(j.fragile, ids.map(id => ITEMS[id].protect))
  j.fragile = row; j.fragileRed = red; j.pads = ids
}

/** FEAT-116 (DEC-514): the card's pad warning for a fragile offer, or null. */
function _padWarning (offer) {
  const f = offerBoard.spec(offer)?.fragile
  return f ? padWarning(inventorySystem.list().map(r => r.id), inventorySystem.applied(), ITEMS) : null
}

function _partActions (row) {
  if (ITEMS[row.id]?.protect) {   // FEAT-116 (DEC-514): inventory > the pad > apply
    const on = inventorySystem.isApplied(row.id)
    return [{ label: on ? 'Remove' : 'Use', run: () => on ? inventorySystem.unapplyPad(row.id) : inventorySystem.applyPad(row.id) }]
  }
  if (row.id === 'hiLiftJack') {
    hiLift.balance = rollBalance(RANGER_PARAMS)
    const why = hiLift.refusal(vehicleState, _now(), _runEnded)
    if (why) return [{ label: why, enabled: false, run: () => {} }]
    const heave = (dir) => () => { if (hiLift.start(dir, vehicleState, _now(), _runEnded)) { hintUse('hilift'); inventoryScreen.close() } }
    return [{ label: 'Heave it left', run: heave(-1) }, { label: 'Heave it right', run: heave(1) }]
  }
  if (PARTS[row.id]?.roadside) {
    return [{ label: `Replace it — ${formatGameDuration(PARTS[row.id].roadside)}`,
      run: () => { const h = fitRoadside(partsSystem, inventorySystem, row.index); if (h >= 0) _afterRoadsideWork(h) } }]
  }
  if (!row.flat || PARTS[row.id]?.slot !== 'tire' || !inventorySystem.list().some(r => r.id === 'tirePlugKit')) return []
  return [{ label: 'Plug this tire', icon: 'tirePlugKit', run: () => _pickPlug({ index: row.index }) }]
}

// The price holds on to the words before it (no-break spaces): a second line starting "— $11.56" read as a negative.
const _RC_PRICE = (o) => `\u00a0—\u00a0$${formatMoney(o.tow.price)}`, _RC_DIST = (o) => formatDistance(o.tow.km * 1000).replace(' ', '\u00a0')
const _RC_LABEL = {
  fuelDelivery: (o) => `fuel delivery, a full tank${_RC_PRICE(o)}`,
  towFuel: (o) => `tow to gas station · ${_RC_DIST(o)}${_RC_PRICE(o)}`,
  towShop: (o) => `tow to service center · ${_RC_DIST(o)}${_RC_PRICE(o)}`,
  tireService: (o) => `call a tire service${_RC_PRICE(o)}`,
}
// FEAT-307 (DEC-450): a tow is asked for twice. The card's tow buttons only name the tow (`_rcAsk`); the card then shows its
// price and time with "tow" and "back", and only "tow" calls it. Closing the card forgets the ask.
let _rcAsk = null
const _RC_WAIT = { tireService: 'to come out and fit it', fuelDelivery: 'for the truck to reach you' }   // FEAT-370 [DEFAULT] wording
const _RC_GO = {
  fuelDelivery: () => {   // FEAT-370 (DEC-654): the tank filled where it stands; the wait on the clock, the truck does not move
    const q = _recoveryState().fuelDelivery, f = vehicleState.fuel
    if (!q || !_pay(q.price)) return
    runLog.on && runLog.event('delivery', { poiId: _nearestPoi(_FUEL_SELLER)?.q.id, km: q.km, gal: q.gal, price: q.price, hours: q.hours, wallet: economySystem.money() })
    f.gal = RANGER_PARAMS.fuelTankGal; f.dry = false
    _recoveryOpen = false
    daySystem.advanceMinutes(q.hours * 60)
  },
  towFuel: _towToFuel, towShop: _towToShop,
  tireService: () => {   // FEAT-162 amendment 5: fixed where it stands; the wait and the fitting on the clock
    const q = _recoveryState().tireService
    if (!q || !_pay(q.price)) return
    tireService(partsSystem, damageModel, q)
    _recoveryOpen = false
    _afterRoadsideWork(q.hours)
  },
}
const _RC_ACT = {
  fuelDelivery: () => { _rcAsk = 'fuelDelivery'; _updateRecovery() },
  towFuel: () => { _rcAsk = 'towFuel'; _updateRecovery() }, towShop: () => { _rcAsk = 'towShop'; _updateRecovery() },
  tireService: () => { _rcAsk = 'tireService'; _updateRecovery() },   // DEC-479: the tire service is asked for twice too
  towGo: () => { const go = _RC_GO[_rcAsk]; _rcAsk = null; go?.() },
  towBack: () => { _rcAsk = null; _updateRecovery() },
}

/** What the Recovery card reads (src/recovery.js recoveryCard) — the truck, the wallet, the tows. */
function _recoveryState () {
  const fuel = vehicleState.fuel
  const owned = inventorySystem.list()
  const kit = owned.some(r => r.id === 'tirePlugKit')
  const shopTow = _towQuote(_SERVICE_CENTER), fuelTow = _towQuote(_FUEL_SELLER), pump = _pumpInReach()
  return {
    dry: !!fuel?.dry && fuel.gal <= 0,
    gasCan: owned.some(r => r.id === 'emergencyGas' || r.gal > 0.05),
    seized: seized(vehicleState),
    rolled: basin(rollDeg(vehicleState.quaternion), rollBalance(RANGER_PARAMS)),
    hiLift: owned.some(r => r.id === 'hiLiftJack'),
    flats: damageModel.flat.flatMap((f, i) => f ? [i] : []),
    collapsed: [0, 1, 2, 3].filter(i => damageModel.collapsed(i)),
    spares: owned.filter(r => r.id === 'spareTire' && (r.wheelCond ?? 1) > 0 && (!r.flat || kit)).length,
    money: economySystem.money(),
    fuelDelivery: fuelTow && _deliveryQuote(fuelTow, shopTow),
    fuelTow,
    shopTow,
    tireService: tireServiceQuote(damageModel, shopTow, economySystem.tierNow(), ECONOMY_PARAMS),
    atShop: _shopCures(),
    atPump: pump && { price: _pumpPrice(pump) * 0.05 },   // a twentieth of a gallon's worth, as _momMakesYouFill
  }
}

/** FEAT-162: parked on a service center's lift (beside it the bench is out of reach: a tow is what lifts it on), the least its bench or shelf charges to cure a seized engine
 *  (the ×3 rebuild, or an engine off the shelf) and to put on one wheel, fitting included. Else null. */
function _shopCures () {
  const q = poiSystem.list().find(q => q.type === 'autoShop' && _inPoiSpot(q))
  if (!q) return null
  const tier = economySystem.tierNow(), onShelf = shelf(q.id, daySystem.clockH())
  const buy = (slot, socket) => Math.min(...onShelf.filter(e => PARTS[e?.id]?.slot === slot)
    .map(e => shelfPrice(e) * tier + serviceCenter.fitLabour(e.id, socket).price))
  return { seized: Math.min(serviceCenter.repairQuote('engine').price, buy('engine', 'engine')), wheel: buy('wheel', 'wheelFL') }
}

/**
 * FEAT-162 (owner, 2026-11-06): stranded, and nothing that cures it affordable — the run ends by itself
 * (DESIGN.md "Death & the tow decision"), once the truck has sat still STRANDED_REST_S of sim time: one
 * still rolling, or limping on a rim, is still trying. An open pump, shop, inventory or damage screen
 * holds it — the player is looking at what they have.
 */
const STRANDED_REST_S = 3   // [DEFAULT]
let _strandedSince = null
function _checkStranded () {
  const v = vehicleState.velocity
  const c = storySystem.isActive() && !storySystem.isEntering() && !_runEnded && !fuelStop.isOpen && !serviceScreen.isOpen
    && !inventoryScreen.isOpen && !damageScreen.isOpen && Math.hypot(v.x, v.y, v.z) < 0.5 ? recoveryCard(_recoveryState()) : null
  // FEAT-172 (owner, 2026-11-06): stuck but able to pay, the truck says so and points at the tow — while the
  // Recovery chip is there to press and its card is shut.
  const hint = document.getElementById('stranded-hint')
  const show = c?.stuck && !c.canEnd && !_recoveryOpen && document.getElementById('recovery-row')?.style.display === 'flex'
  if (c?.stuck && inventorySystem.list().some(r => r.id === 'hiLiftJack')) hintFire('hilift')   // FEAT-395
  if (hint) {
    hint.style.opacity = show ? '1' : '0'
    if (show) _hudHtml(hint, `${c.head} &mdash; ${vehicleState.parked ? '' : 'park, then '}${keycap('X')} to call a tow`)   // the owner's words (feat172-words, 2026-11-07: "keep")
  }
  if (!c?.canEnd) { _strandedSince = null; return }
  _strandedSince ??= simTime
  if (simTime - _strandedSince >= STRANDED_REST_S) _endRun('broke')
}

function _updateRecovery () {
  const row = document.getElementById('recovery-row')
  if (!row) return
  const show = storySystem.isActive() && !storySystem.isEntering() && !_runEnded && !fuelStop.isOpen && !serviceScreen.isOpen
    && (!_atPoi() || (_flatOwed() && !_eveTowed) || recoveryCard(_recoveryState()).call)   // a POI's ground does the work, unless the truck is stuck on it (FEAT-424: or the lesson's tow is still to call)
  row.style.display = show ? 'flex' : 'none'
  const live = show && !!vehicleState.parked && !damageScreen.blocked
  const icon = document.getElementById('recovery-icon')
  icon?.classList.toggle('ready', live)
  const card = document.getElementById('recovery-card')
  if (!live) { _recoveryOpen = false; card.style.display = 'none'; icon?.classList.remove('on'); return }
  const st = _recoveryState(), money = st.money
  const c = recoveryCard(st)
  icon?.classList.toggle('on', _recoveryOpen)
  card.style.display = _recoveryOpen ? 'block' : 'none'
  if (!_recoveryOpen) { _rcAsk = null; return }
  const ask = c.opts.find(o => o.act === _rcAsk && o.enabled)   // a tow that stopped being affordable drops the ask
  if (!ask) _rcAsk = null
  const html = ask   // FEAT-307 [DEFAULT] wording
    ? `<div class="rc-head">${c.head}</div><div class="rc-dim">${_RC_LABEL[ask.act](ask)}</div>`
      + `<div class="rc-dim">${formatGameDuration(ask.tow.hours)} ${_RC_WAIT[ask.act] ?? 'on the hook'}</div>`   // DEC-479 [DEFAULT] wording
      + `<button class="rc-opt" data-act="towGo">call the ${{ tireService: 'tire service', fuelDelivery: 'fuel delivery' }[ask.act] ?? 'tow'} &mdash; $${formatMoney(ask.tow.price)}</button>`
      + `<button class="rc-opt" data-act="towBack">back</button><div class="rc-dim">you have $${formatMoney(money)}</div>`
      + `<div class="rc-dim">you will have $${formatMoney(money - ask.tow.price)} left</div>`   // [DEFAULT] wording
    : `<div class="rc-head">${c.head}</div>`
    + c.opts.filter(o => _RC_LABEL[o.act]).map(o => `<button class="rc-opt" data-act="${o.act}"${o.enabled ? '' : ' disabled'}>${_RC_LABEL[o.act](o)}</button>`
      + `<div class="rc-dim">${formatGameDuration(o.tow.hours)} ${_RC_WAIT[o.act] ?? 'on the hook'}${o.act === 'towShop' && c.why.includes('dry') ? ' &middot; no fuel there' : ''}</div>`).join('')
    + (c.opts.length ? '' : '<div class="rc-dim">no tow can reach you here</div>')
    + `<div class="rc-dim">you have $${formatMoney(money)}</div>`
  if (card.dataset.html !== html) {   // repaint only on change: the poll is 10 Hz and buttons must stay clickable
    card.dataset.html = html
    card.innerHTML = html
    for (const b of card.querySelectorAll('button[data-act]')) b.addEventListener('click', () => _RC_ACT[b.dataset.act]())
  }
}
/** X or a click: open/close the card once parked; driving, pulse the park zone's PARK badge. */
function _toggleRecovery () {
  if (document.getElementById('recovery-row')?.style.display !== 'flex') return
  if (!vehicleState.parked || damageScreen.blocked) { hintPark(); return }
  _recoveryOpen = !_recoveryOpen
  _updateRecovery()
}
window.addEventListener('keydown', e => { if (!e.repeat && e.key.toLowerCase() === 'x') _toggleRecovery() })
document.getElementById('recovery-icon')?.addEventListener('click', _toggleRecovery)

/** Can the truck knock on mom's door from here? (Same gates, minus the zone and the grading.) */
/** FEAT-217 (8l9k): the evening's flat is still on the truck (tow, plug or shop not done yet). Mom's card and her door
 *  wait for it, so limping home on the flat cannot skip the tow and the shop. */
const _flatOwed = () => _firingDay() && _eveFlat && damageModel.flat.some(Boolean)
function _atMomsHouse () {
  if (_flatOwed()) return false
  if (_firingDay() && _dayStop() !== 'home') return false   // DEC-308: her door stays shut until the day's errands are done (the pump among them)
  if (!storySystem.isActive() || storySystem.isEntering()) return false
  if (missionSystem && missionSystem.state !== 'idle' && !missionSystem.isOnJob()) return false   // FEAT-113: as _campPromptState
  if (paperRouteSystem.isActive() && !paperRouteSystem.isCarrying()) return false
  if (_campUi || _campBusy) return false
  return campSystem.atMoms(vehicleState.position.x, vehicleState.position.z)
}

/**
 * FEAT-194 part 2 (owner, 2026-11-11: "lock the parking brake on whenever the player enters a menu that requires
 * them to be parked … if you accidentally tap the gas and the car starts rolling you might not notice"): true while
 * one is up — a giver's offer card, a shop's screen, the damage screen, the inventory, a camp face (each with the
 * latch set), or the map when it was opened at rest (opened rolling, it is a driving map). vehicle.js then holds the handbrake and the throttle cannot
 * let the latch go (src/park-brake.js); the HUD's BRAKE lamp reads the handbrake, so it shows. The map's hold is a
 * hold, not a latch: latching would fire the park trigger below behind it (a giver's card, a pump).
 */
let _mapWasOpen = false, _mapAtRest = false
function _parkLocked () {
  const mapOpen = map2d.isOpen()
  if (mapOpen && !_mapWasOpen) _mapAtRest = !!vehicleState.parked || Math.hypot(vehicleState.velocity.x, vehicleState.velocity.z) < PARK_SPEED
  _mapWasOpen = mapOpen
  // The cards and screens open on the latch, so they lock only while it is set: a Space tap lets it go and the
  // lock with it, and the debug Quick Job's offer (taken rolling) never brakes a moving truck.
  if (fuelStop.isOpen && _momMakesYouFill()) return true   // FEAT-184 (DEC-151): mom's fill-up — not even the lever lets go
  return (mapOpen && _mapAtRest) || (!!vehicleState.parked && (!!_campUi
    || ['generating', 'offer'].includes(missionSystem?.state) || ['planning', 'offer'].includes(paperRouteSystem.state)
    || serviceScreen.isOpen || damageScreen.isOpen || inventoryScreen.isOpen))
}

/**
 * THE ONE PARK TRIGGER (FEAT-46's brake latch, now shared). Rising edge of the parking brake, ONE
 * detector, and a fixed precedence: a POI in reach wins (the 18 m lay-by is the specific
 * affordance and it is what you drove onto), then making camp, then mom's door. The prompt follows
 * the same order, so what you see is always what the brake will do.
 *
 * `zParked` (BUG-95): the hunt was just armed with the truck already parked — see _toggleCampSeek.
 */
function _updateParkTriggers (zParked = false) {
  const poiEl  = document.getElementById('poi-prompt')
  const campRow = document.getElementById('camp-row')
  const poi = _poiInReach()
  // An open offer owns the brake: no other parking action — the damage screen and inventory included —
  // may answer it while the card is up (owner, 2026-10-16). Merely being in a giver's reach does not
  // block them: the offer opens only on the brake's rising edge, so once it is declined the menus are
  // free while you stay parked (owner, 2026-11-05).
  damageScreen.blocked = ['generating', 'offer'].includes(missionSystem?.state)
    || ['planning', 'offer'].includes(paperRouteSystem.state)
  const parked = !!vehicleState.parked
  const pulled = parked && !_prevParkedForPoi
  _prevParkedForPoi = parked
  _towOwed &&= parked
  // BUG-195: the shop waits out the result card (_serviceInReach), then opens at once if the truck is still parked.
  _shopAfterCard &&= parked
  _shopAfterHand &&= parked
  if (parked && (missionSystem?.state === 'done' || paperRouteSystem?.state === 'done')) _shopAfterCard = true

  // FEAT-102: a FETCH's pickup outranks everything below — while one is out, parking at the pickup
  // is the only thing the brake means there. The item is acquired the instant the brake latches
  // (owner, 2026-10-08), then the prompt sends you home for a few seconds.
  // BUG-313: after a hand-over the stop's own pump / shop answers, so the pickup's prompt and its 4 s message step aside.
  const fetchSays = _updateFetchPrompt(poiEl, pulled)
  const placeAnswers = fuelStop.isOpen || serviceScreen.isOpen || !!_pumpInReach() || !!_serviceInReach()
  _shopAfterHand &&= placeAnswers   // no pump or shop at this stop
  const handBeat = _shopAfterHand && performance.now() < _fetchHomeUntil - (FETCH_HOME_MSG_S - HAND_BEAT_S) * 1000   // the clock is running: the message first
  if (fetchSays === 'pickup' || (fetchSays === 'msg' && (!placeAnswers || handBeat))) {
    damageScreen.blocked ||= poiEl?.style.display === 'block'   // at the pickup: the brake is the fetch's
    if (campRow) campRow.style.display = 'none'
    return
  }
  if (_updateLinePrompt(poiEl, pulled)) {   // FEAT-103: likewise a line's source, on the way there
    damageScreen.blocked = true
    if (campRow) campRow.style.display = 'none'
    return
  }

  // FEAT-50: a pump zone. The brake there opens the pump and nothing else — an open pump owns the
  // brake until it is released (which pays), so no other parking action can answer it.
  // A truck stuck there on more than its tank skips the pump: the brake is what the tow's card waits for.
  const island = fuelStop.isOpen ? null : _pumpInReach(), pump = island && !_flatOwed() && !recoveryCard(_recoveryState()).call ? island : null
  if (fuelStop.isOpen || pump) {
    damageScreen.blocked = true
    if (pump && (pulled || _towOwed || _shopAfterCard || _shopAfterHand)) {
      _towOwed = _shopAfterCard = _shopAfterHand = false
      fuelStop.open(pump.id, _pumpPrice(pump), inventorySystem.cans())   // the cans fill on the same counter
    }
    if (poiEl) {
      poiEl.style.display = fuelStop.isOpen ? 'none' : 'block'
      if (!fuelStop.isOpen) _poiHtml(poiEl, parkPrompt('park to use the pump'))
    }
    if (campRow) campRow.style.display = 'none'
    return
  }

  // SM-3: an auto shop is a service center. The brake opens the service screen and the shop's jobs are
  // a button inside it, so the brake means one thing here (the pump's rule). FEAT-104: a storefront opens
  // the same screen as its shop (owner, 2026-10-07: "park … and a buy menu opens"), its jobs the same way.
  const shop = serviceScreen.isOpen ? null : _serviceInReach()
  if (serviceScreen.isOpen || shop) {
    // FEAT-212: an open service screen hands the damage screen over (its Vehicle Diagnostics); a storefront's never.
    // BUG-192 (owner, 2026-11-17): only an OPEN storefront blocks them. It used to read `!isOpen ||`, so backing out of
    // the shop left the truck parked in reach with the inventory and the B menu still locked ("park").
    damageScreen.blocked = serviceScreen.isOpen && serviceScreen.store
    if (shop && (pulled || _towOwed || _shopAfterCard || _shopAfterHand)) {
      const towed = _towOwed
      _towOwed = _shopAfterCard = _shopAfterHand = false
      const store = _openShop(shop)
      if (towed && !store) _shopBeat('beat-tow')   // FEAT-396 (DEC-715)
      if (!store && _firingDay() && damageModel.flat.some(Boolean)) _tut('tut-shopfix', _fillTire(TUT['tut-shopfix']))   // FEAT-184 stage 4: towed here
    }
    if (poiEl) {
      poiEl.style.display = serviceScreen.isOpen ? 'none' : 'block'
      if (!serviceScreen.isOpen) _poiHtml(poiEl, parkPrompt(shop.type === 'autoShop' ? 'park for service' : 'park to shop'), _tutDrive() && !_flatOwed() && _dayStop() !== 'snack')   // FEAT-104 [DEFAULT words]
    }
    if (campRow) campRow.style.display = 'none'
    return
  }

  if (poi && pulled) {
    // FEAT-61: Larry is the one giver whose offer is a different mission. Branching on the type
    // here (rather than teaching MissionSystem a second shape) is what keeps the two systems
    // siblings — each leaves 'idle' and each other's reach test then returns null.
    // FEAT-67: what is on offer is the BOARD's — live offers only. With nothing live the brake opens
    // nothing and the prompt says when the next offer turns up (the prompt shows it; see below).
    // FEAT-326 slice 6 (DEC-511): with a boss road the camp's brake opens its card — mom's face (her sleep path) with the
    // run to take, the shelf and the cook fire.
    if (poi.type === 'expeditionCamp' && _campOffer()) { runEconomy.goals.crew = true; _campUi = { mode: 'moms', site: null, moms: true, exped: true }; _renderCampUI(); if (poiEl) poiEl.style.display = 'none'; return }
    const offers = _takeableOffers(poi.id, daySystem.clockH())
    if (!offers.length) return
    if (poi.type === 'larrysHouse') paperRouteSystem.open(poi, offers[0])
    else _openOffers(poi, offers)
    if (poiEl) poiEl.style.display = 'none'
    if (campRow) campRow.style.display = 'none'
    return
  }

  const camp = _campPromptState()
  const seeking = camp && !camp.collapsed
  const site = seeking && camp.inZone && camp.withinTether && camp.flat && camp.pad ? camp : null
  // Mom's door outranks an idle tent and the truck (a doorstep is a specific affordance, like a
  // POI, and a bed beats the cab) but yields to a campable site mid-hunt — the bar is what the
  // player is reading.
  const moms = !site && _atMomsHouse()
  // The truck is no bed while it stands on the road (owner, 2026-10-20): its center has to be off the
  // ribbon — on the shoulder or further out — before the cab will do for a night.
  const onRoad = seeking && !site && !moms && _truckOnRibbon()

  if (pulled || (zParked && !site)) {
    if (site) {
      _campUi = { mode: 'confirm', site, moms: false }
      _renderCampUI()
    } else if (moms) {
      _campUi = { mode: 'moms', site: null, moms: true }
      _renderCampUI()
      if (_firingDay()) { _tut('tut-home'); _tut('tut-moms', TUT['tut-moms'].map(c => ({ ...c, text: c.text.replaceAll('{alarm}', _alarmText()) }))) }   // DEC-325 home safe; DEC-315 hunger and energy; FEAT-170 stage 4
    } else if (seeking && !camp.fast && !onRoad && !_tutDrive()) {   // DEC-308: the truck is no bed on the firing day, nor on the morning after it
      _campUi = { mode: 'truck', site: null, moms: false, truck: true }
      _renderCampUI()
    }
  }

  // Display. The POI prompt wins outright when both apply — see the precedence above. Mom's door is
  // a doorstep, so it borrows the POI prompt's slot at the bottom rather than the tent's card.
  if (poiEl) {
    poiEl.style.display = poi || moms ? 'block' : 'none'
    // Name what the brake will actually do. Larry hands out a route, not an errand, and a prompt
    // that says "mission" at the one marker that gives you the paper route is the same small lie as
    // a ring drawn wider than its trigger.
    if (poi) {
      // FEAT-67: an empty board says when it fills, rather than inviting a park that opens nothing.
      const now = daySystem.clockH()
      const live = _jobHeld() ? 0 : _takeableOffers(poi.id, now).length   // BUG-291: no second job at the camp
      const next = offerBoard?.nextTurnoverH(poi.id, now)
      // FEAT-90: every "park to …" line carries the PARK badge; the status line does not.
      _poiHtml(poiEl, !live
        ? (poi.type === 'expeditionCamp' ? _campGateText()
          : next != null ? `no work here right now — new offer in ${formatGameDuration(next - now)}`
                        : 'no work here right now')
        : poi.type === 'larrysHouse' ? parkPrompt('park to take the paper route')
        : live > 1 ? parkPrompt(`park to see ${live} offers`) : parkPrompt('park to see the offer'))
    } else if (moms) {
      _poiHtml(poiEl, parkPrompt("park to sleep at mom's house"))
    }
  }
  if (!campRow) return
  // The tent: wherever a camp could be looked for. Its card only while looking. Under an UNMADE camp
  // card it stays up and lit with no prompt of its own: Z / a click on it calls the hunt off there
  // (owner, 2026-10-27; _toggleCampSeek). A made camp and mom's door hide it.
  const unmade = _campCardUnmade()
  const showCamp = !poi && (unmade || (!!camp && !_campUi))
  campRow.style.display = showCamp ? 'flex' : 'none'
  // The world-space ring: only while the card is offering a spot that could actually be taken.
  // Once the dialogue is up the DIALOGUE owns the ring — the confirm face leaves it standing on the
  // site it is asking about — so this 10 Hz poll must not stamp it off underneath (showCamp is
  // false whenever _campUi is set).
  if (!_campUi) _updateCampMarker(showCamp && site ? site : null)
  if (!showCamp) return
  document.getElementById('camp-icon')?.classList.toggle('on', seeking || unmade)
  document.getElementById('camp-icon')?.classList.toggle('ready', !!vehicleState.parked)   // FEAT-342: the tent's second state (parked: the site can be committed)
  const hunting = seeking && !_campUi   // the card that just opened is the prompt now
  document.getElementById('camp-prompt').style.display = hunting ? 'block' : 'none'
  if (!hunting) return
  // The bar only where there is ground being graded; at speed and off camping ground it would be
  // an empty meter.
  const graded = !!camp.inZone
  for (const id of ['camp-vibe', 'camp-vibe-legend']) document.getElementById(id).style.display = graded ? '' : 'none'
  if (graded) _renderVibeBar(camp)
  // "not flat" now means the WHOLE siting ray failed the flatness gate — every candidate from the
  // road edge out to the tether — not merely that the verge beside the truck did.
  // cands 0 ⇒ every rung was rejected before grading — in practice because it crowded a road
  // (camp.js CAMP_ROAD_CLEAR_TOL_M: beside a junction or a spur there is no room for a bench).
  // Every failure falls back to the truck — except at mom's, where the bottom prompt owns the brake.
  const why = !graded            ? 'no camping here'
            : !camp.withinTether ? 'too far from the road'
            : camp.cands === 0   ? 'no room off the road'
            :                      'not flat'
  _hudHtml(document.getElementById('camp-prompt-text'),
      camp.fast ? campFastLine(camp.fastZone)
    : site      ? _brakeFirst(parkPrompt('park to make camp'))
    : moms      ? why
    : onRoad    ? `${why}<br>park on the shoulder to sleep in the truck`
    :             _brakeFirst(`${why}<br>${parkPrompt('park to sleep in the truck')}`))
}

/** An unmade camp card is up — the cab's (its sleep timer too), or a site previewed but not dug. */
const _campCardUnmade = () => !!_campUi && !_campBusy && (!!_campUi.truck || _campUi.mode === 'confirm')

/** The live card's "back" — the button that closes it without committing to anything — or null.
 *  Breaking a real camp is not a back (it costs the pad), so a made camp has none. */
/** DEC-573: the topmost open window's closer, or null with none. ONE walk for Esc and for B (the key, the pad, the side list's
 *  Back row): screens first (the camp card opens the inventory over itself), then the cards' own back, the Recovery card (BUG-113: no
 *  back button of its own), the map, last the job details sheet. A card with no back (camp face "break camp · sleep · fish", the
 *  dialogue, the run end) is not a window here: leaving camp stays a button press. */
function _topWindowClose () {
  if (_jobCancelArm) return _disarmJobCancel   // DEC-574: an armed abandon's "confirm?" is the topmost thing: Esc / B cancel it
  if (damageScreen.isOpen) return () => damageScreen.close()
  if (inventoryScreen.isOpen) return () => inventoryScreen.close()
  if (serviceScreen.isOpen && !map2d.isOpen()) return () => serviceScreen.back()   // a full cart asks first (FEAT-212)
  const back = _cardBackButton()
  if (back) return () => back.click()
  if (_recoveryOpen) return () => { _recoveryOpen = false; _updateRecovery() }
  if (map2d.isOpen()) return () => document.body.classList.contains('card-away') ? document.body.classList.remove('card-away') : map2d.hide()
  if (_jbDetails) return () => _toggleJobDetails(false)
  return null
}
function _cardBackButton () {
  const up = (id) => { const b = document.getElementById(id); return b && b.offsetParent !== null && !b.disabled ? b : null }
  return up('cp-sleep-back') ?? up('cp-prep-back') ?? up('cp-cancel') ?? up('mp-decline') ?? up('pp-decline')
    ?? (_campUi && (_campUi.truck || _campUi.moms) ? up('cp-break') : null)
}

/** The truck's center is on a road's paved ribbon (camp.js's own pavement test, nearRoadInfo). */
function _truckOnRibbon () {
  return campSystem.nearRoadInfo(vehicleState.position.x, vehicleState.position.z).onSurface
}

/** The stacked vibe bar: four segments whose max widths ARE the 40/15/20/25 VIBE_W weights. */
function _renderVibeBar (g, root = document.getElementById('camp-vibe')) {
  if (!root || !g) return
  const seg = (cls, v) => { const e = root.querySelector(cls); if (e) e.style.width = (v * 100).toFixed(1) + '%' }
  seg('.vseg-flat',  g.flatScore)
  seg('.vseg-view',  g.viewScore)
  seg('.vseg-shade', g.shadeScore)
  // The packed gear's assist: a ghosted tail on the segment it helps, unlabelled (items.md §2b) — the
  // player reads *the tarp is working tonight* vs *the tarp is dead weight*.
  seg('.vseg-ghost', vibeAssist(g, inventorySystem.fills()).shade ?? 0)
  seg('.vseg-water', g.waterScore)
}

/**
 * Run `during` behind a full-screen black fade — the make-camp chore and the night both happen in
 * it. The fade is what makes a time skip read as elapsed time rather than as a teleport, and it is
 * also the cover for the terrain re-bake the pad carve needs.
 */
function _campFade (during) {
  const el = document.getElementById('camp-fade')
  _campBusy = true
  const ui = _campUi   // the dialogue this fade was started from
  const finish = () => {
    // The fade overlay lets clicks through, so Cancel (or leaving the region) can close the
    // dialogue mid-fade. The deferred action belongs to THAT dialogue: if it is gone, do nothing.
    try { if (_campUi === ui) during() } finally {
      // FEAT-148: a night that crossed midnight holds the black while the midnight overlay plays on it.
      const hold = _checkMidnight() ? MIDNIGHT_MS : 0
      if (el) setTimeout(() => { el.classList.remove('on'); _campBusy = false }, 120 + hold)
      else _campBusy = false
    }
  }
  if (!el) { finish(); return }
  el.classList.add('on')
  setTimeout(finish, 480)   // slightly past the 0.45 s CSS transition
}

// FEAT-148 (owner, 2026-10-31): THE MIDNIGHT OVERLAY. Every midnight a line falls from the top and settles
// in the centre: the pressure is rising (data/dialogue.js MIDNIGHT). Over the night road when awake; on
// the black when slept through (_campFade holds it). It compares the DAY, so every clock path counts — a
// drive, a pour, roadside work — whoever moved it. Called by the HUD poll and by _campFade.
const MIDNIGHT_MS = 4000   // the CSS animation's length (index.html #midnight-card)
let _midnightDay = 0       // the day last seen; 0 = adopt the next one silently (a run start, a resume)
let _midnightTimer = 0
/** Play the overlay if the day moved on since the last look; true when it played. */
function _checkMidnight () {
  const d = storySystem.isActive() ? daySystem.day() : 0
  const crossed = _midnightDay > 0 && d > _midnightDay
  _midnightDay = d
  const el = document.getElementById('midnight-card')
  if (!crossed || !el) return false
  document.getElementById('mn-main').textContent = MIDNIGHT.main
  document.getElementById('mn-sub').textContent = DIFFICULTY_ROWS.cost[_rulesNow().cost].growth > 1 ? MIDNIGHT.sub : ''   // cost row off: prices never move
  el.classList.remove('on'); void el.offsetWidth; el.classList.add('on')   // the reflow restarts the animation
  clearTimeout(_midnightTimer)
  _midnightTimer = setTimeout(() => el.classList.remove('on'), MIDNIGHT_MS)
  return true
}

// ── FEAT-154: the road closures and the edge fade ────────────────────────────────────────────────
// Every road out of the story area ends at a row of Type III barricades (poi.js barricades()): loose
// 10 kg debris bodies, pinned outside the debris cap and harmless to the truck, so a run at the border
// smashes straight through (owner, 2026-10-31). POI_PARAMS.poiEdgeFadeM past the planners' wall, the
// screen fades to black and the truck is put back on the nearest job road facing inward (poi.js
// returnPoint), every barricade back in place — as if nothing happened. It works during a job too.
// story.js's hard wall at the region radius stays the backstop.
//
// A body needs ground under it, and the terrain and road colliders only exist in the ring the truck
// streams (a loose barricade 2 km off fell straight through the world). So a row far from the truck is
// three plain models standing on the deck's plane; within BARRICADE_ON_M they swap for three bodies at
// exactly those poses, at rest, and past BARRICADE_OFF_M (or at an edge return) back to upright models.
const EDGE_FADE_S = 0.5        // s to black before the return (the #camp-fade transition is 0.45 s)
const BARRICADE_ON_M = 120     // m from a row's middle at which its models become bodies
const BARRICADE_OFF_M = 200    // …and back (hysteresis; a knocked row stands up again out of sight)
const BARRICADE_SAY_M = 40     // [DEFAULT] m from a row at which it says, once a run, that the road is closed
const _barricadeGroup = new THREE.Group()
scene.add(_barricadeGroup)
let _barricadeRows = []        // [{ x, z, boss, poses: [{ pos, up, q }], meshes, bodies | null }]
let _edgeBusy = false          // a return is in flight: the poll must not start a second

/** Stand every row as models where poi.js sited it (dropping any bodies), or clear them all. */
function _placeBarricades () {
  for (const row of _barricadeRows) if (row.bodies) debrisSystem.remove(row.bodies)
  _barricadeGroup.clear()
  _barricadeRows = []
  const bars = poiSystem.barricades(), per = POI_PARAMS.poiRowBarricades
  for (let i = 0; i < bars.length; i += per) {
    const poses = bars.slice(i, i + per).map((b) => {
      // On the deck's plane (poi.js _barrierRow): up is its normal, +X the barricade's own across axis
      // laid onto it, +Z completing the frame. The model's origin is its base.
      const Y = new THREE.Vector3().fromArray(b.n)
      const X = new THREE.Vector3(Math.cos(b.yaw), 0, -Math.sin(b.yaw)).addScaledVector(Y, -Math.cos(b.yaw) * Y.x + Math.sin(b.yaw) * Y.z).normalize()
      const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, new THREE.Vector3().crossVectors(X, Y)))
      return { pos: new THREE.Vector3(b.x, b.y, b.z), up: Y, q }
    })
    const meshes = poses.map(({ pos, q }) => {
      const m = spawnModel('roadBarrier', { castShadow: true, receiveShadow: true })
      m.position.copy(pos); m.quaternion.copy(q)
      _barricadeGroup.add(m)
      return m
    })
    const mid = poses[(per - 1) >> 1].pos
    _barricadeRows.push({ x: mid.x, z: mid.z, boss: !!_boss?.gate?.includes(bars[i]), poses, meshes, bodies: null })
  }
}

/** The 10 Hz poll: a row near the truck is loose bodies, a far one is models (see above). */
function _updateBarricades () {
  const half = debrisSystem.halfExtents('roadBarrier')
  if (!half) return   // a cold boot's first seconds: the type's collider is still loading
  const p = vehicleState.position, still = { x: 0, y: 0, z: 0 }
  for (const row of _barricadeRows) {
    const d = Math.hypot(p.x - row.x, p.z - row.z)
    // FEAT-400: said once a run for each kind (the region's edge, the boss road); the seen set is what the save carries. The run is won: nothing to say.
    const said = row.boss ? 'closed-boss' : 'closed-edge'
    if (d < BARRICADE_SAY_M && _beatsOn() && !_boss?.taken && !_endlessWon && !dialogueSystem.has(said)) {
      dialogueSystem.restoreSeen([said])
      _say(closedRoadLine(row.boss, economySystem.snapshot().halfPoints >= 2 * ECONOMY_PARAMS.campDeeds, ECONOMY_PARAMS.campDeeds))
    }
    // BUG-172: and only once the deck and the ground under every pose are colliders — near the truck
    // is not enough (a resume, a reset or a slow machine reaches a row before its ground streams).
    if (!row.bodies && d < BARRICADE_ON_M && row.poses.every(({ pos }) => terrainPhysics.hasChunkAt(pos.x, pos.z) && roadPhysics.hasTileAt(pos.x, pos.z))) {
      // The body sits at the model's bbox centre: half its height up the normal, a centimeter clear.
      row.bodies = row.poses.map(({ pos, up, q }) => debrisSystem.spawn('roadBarrier', pos.clone().addScaledVector(up, half.y + 0.01), still,
        { spin: still, quaternion: { x: q.x, y: q.y, z: q.z, w: q.w }, pinned: true, noDamage: true })).filter(Boolean)
      for (const m of row.meshes) m.visible = false
    } else if (row.bodies && d > BARRICADE_OFF_M) _standRow(row)
  }
}

// ── FEAT-149: knockable lawn ornaments ──────────────────────────────────────────────────────────
// Owner, 2026-10-25: "smashing into specific lawn ornaments should trigger them to become physics
// objects and roll/bounce away (gnomes, beach balls, flamingo)". FEAT-65's model↔body swap: a plain
// model far off; within ORNAMENT_ON_M a debris body at exactly its pose, put to SLEEP at once, so it
// stands until the truck touches it and the engine wakes it. Pinned (outside the debris cap: a standing
// ornament the cap reclaimed would vanish from its yard; the 60 m radius bounds the count instead).
// FEAT-251 (owner, 2026-11-17: "The only thing I want players to actually collide with is the fire pit …
// spawn in a rigid body … so it can have mass and hit the truck and tumble"): every lawn item but the fire
// pit is knockable, at its real mass, and NOT noDamage — like a demolition target, a hit costs what the
// wear model says (a 3.5 kg chair is far under every floor). Past ORNAMENT_OFF_M it is a model again,
// lying where the body came to rest — but only while the terrain chunk under it is built. FEAT-317 (DEC-473,
// owner 2026-11-20: "reset every time that area of the world restreamed"): once that chunk is dropped the
// model stands again at its solved pose (o.sat), so no knocked state outlives the area, and none is saved.
// Demolition targets are not ornaments: their smashed latch is the job's (_site), and they never stand again mid-job.
const ORNAMENT_ON_M = 60, ORNAMENT_OFF_M = 120
const SITE_SIGHT_M = 250   // [DEFAULT] m from a demolition target a roadside piece may not stand
const _ornQ = new THREE.Quaternion(), _ornP = new THREE.Vector3(), _ornUp = new THREE.Vector3()

/** The 10 Hz poll, beside the barricades'. */
function _updateOrnaments () {
  const p = vehicleState.position, still = { x: 0, y: 0, z: 0 }
  for (const o of _ornaments) {
    // DEC-430: nothing orange stands within sight of a demolition line. Its job takes the roadside pieces near it away; they
    // are back once their area has streamed out (below), never popping up in view.
    if (o.sat.roadside && _site?.targets.some(t => Math.hypot(t.pos.x - o.sat.x, t.pos.z - o.sat.z) < SITE_SIGHT_M)) {
      if (o.body != null) debrisSystem.remove([o.body])
      o.body = null; o.mesh.visible = false; o.away = true
      continue
    }
    const half = debrisSystem.halfExtents(o.kind)
    if (!half) continue   // its collider is still loading
    if (o.body == null && terrainSystem && !terrainSystem.hasChunkAt(o.sat.x, o.sat.z)) {   // FEAT-317: its area streamed out
      _standSat(o.mesh, o.sat)
      o.mesh.visible = true; o.away = false
      continue
    }
    if (o.away) continue
    const d = Math.hypot(p.x - o.mesh.position.x, p.z - o.mesh.position.z)
    // The body sits at the model's bbox centre: half its height above a base-origin model, at the
    // origin of a centered one (the beach ball, lifted by its radius).
    _ornUp.set(0, half.y - o.lift + 0.01, 0).applyQuaternion(o.mesh.quaternion)
    if (o.body == null && d < ORNAMENT_ON_M && terrainPhysics.hasChunkAt(o.mesh.position.x, o.mesh.position.z)) {   // BUG-172
      const q = o.mesh.quaternion
      o.body = debrisSystem.spawn(o.kind, _ornP.copy(o.mesh.position).add(_ornUp), still,
        { spin: still, quaternion: { x: q.x, y: q.y, z: q.z, w: q.w }, pinned: true })
      const md = o.body != null && knockMass(o.sat, half)   // FEAT-268: this drum's / crate's own load
      if (md) physicsEngine.setMassData(o.body, md.massKg, md.inertia, md.center)
      if (o.body != null) { physicsEngine.sleep(o.body); o.mesh.visible = false }
    } else if (o.body != null && d > ORNAMENT_OFF_M) {
      physicsEngine.getTransform(o.body, _ornP, _ornQ)
      o.mesh.quaternion.copy(_ornQ)
      o.mesh.position.copy(_ornP).sub(_ornUp.set(0, half.y - o.lift + 0.01, 0).applyQuaternion(_ornQ))
      debrisSystem.remove([o.body])
      o.body = null
      o.mesh.visible = true
    }
  }
}

// ── FEAT-143: items on the ground — the player's drops (src/world-items.js holds the list) ─────────
// The ornaments' model↔body swap: a plain model far off; within ITEM_ON_M a debris body at its resting
// pose, put to SLEEP at once, so it lies still until something touches it. A fresh drop is the one body
// that starts awake: it is set down off the tailgate and falls to wherever it lands. Past ITEM_OFF_M it
// is a model again where the body came to rest. Pinned (outside the debris cap) and harmless (noDamage),
// like the loose bed load. The collider is the item's own model hulled at first use (debris.js load),
// shared per model; the mass is the entry's own (a full can is heavier than an empty one). An item whose
// world model is not exported yet is the model service's pink cube — honest, and still picked up.
const ITEM_ON_M = 60, ITEM_OFF_M = 120
const ITEM_GAP_M = 0.1   // m between the tailgate and a fresh drop's bounding circle, whatever its yaw
const _groundItems = new Map()   // world item → { kind, mesh, body, fresh } — what the scene holds for it
const _giP = new THREE.Vector3(), _giQ = new THREE.Quaternion(), _giF = new THREE.Vector3()

/** inventory drop → on the ground at the tailgate, square to the truck (the body is set clear of it). */
function _dropToGround (entry) {
  const bed = DEFAULT_VEHICLE_MODEL.bed, q = vehicleState.quaternion
  _giP.set(0, bed?.floorY ?? 0, bed?.gateZ ?? RANGER_PARAMS.bodyLength / 2).applyQuaternion(q).add(vehicleState.position)
  const i = place(entry, { x: _giP.x, y: _giP.y, z: _giP.z, q: [q.x, q.y, q.z, q.w] })
  _groundHandle(runWorldItems.items[i]).fresh = true
  _updateWorldItems()
}

function _groundHandle (it) {
  // An item with no .glb of its own (a potato, bubble wrap) lies there as a lunch bag or a small crate, never the pink cube.
  const id = it.entry.id, own = ITEMS[id].thumb ?? id
  const model = PROP_MODELS[own] ? own : ITEMS[id].kind === 'food' ? 'packedLunch' : 'smallCrate', kind = `item:${id}`   // by item: two that share a model keep their own mass
  void debrisSystem.load(kind, { model, massKg: ITEMS[id].massKg, friction: 0.6, restitution: 0.2 })
  const h = { kind, model, mesh: null, body: null, fresh: false }
  _groundItems.set(it, h)
  return h
}

function _dropGroundHandle (it) {
  const h = _groundItems.get(it)
  if (!h) return
  if (h.body != null) debrisSystem.remove([h.body])
  if (h.mesh) scene.remove(h.mesh)
  _groundItems.delete(it)
}

/** Everything off the scene (a run starts, resumes or ends). The list itself is world-items'. */
function _clearGround () {
  for (const it of [..._groundItems.keys()]) _dropGroundHandle(it)
}

/** The 10 Hz poll, beside the ornaments'. Keeps each live body's pose in the list, so the save reads where it lies. */
function _updateWorldItems () {
  const p = vehicleState.position, still = { x: 0, y: 0, z: 0 }
  runWorldItems.items.forEach((it, i) => {
    const h = _groundItems.get(it) ?? _groundHandle(it)
    const half = debrisSystem.halfExtents(h.kind)
    if (!half) return   // its collider is still loading
    if (!h.mesh) {   // the far model, posed as debris poses its own: the body origin is the mesh bbox center
      const m = spawnModel(h.model)
      m.position.copy(debrisSystem.centerOf(h.kind)).negate()
      h.mesh = new THREE.Group().add(m)
      scene.add(h.mesh)
    }
    const d = Math.hypot(p.x - it.x, p.z - it.z)
    if (h.body == null && d < ITEM_ON_M && terrainPhysics.hasChunkAt(it.x, it.z)) {   // BUG-172
      _giQ.set(...it.q)
      if (h.fresh) {   // off the tailgate: back by its bounding circle, up by its half height
        _giP.set(0, half.y, Math.hypot(half.x, half.z) + ITEM_GAP_M).applyQuaternion(_giQ)
        rest(i, { x: it.x + _giP.x, y: it.y + _giP.y, z: it.z + _giP.z })
      }
      h.body = debrisSystem.spawn(h.kind, { x: it.x, y: it.y, z: it.z }, still,
        { spin: still, quaternion: { x: _giQ.x, y: _giQ.y, z: _giQ.z, w: _giQ.w }, pinned: true, noDamage: true, massKg: entryKg(it.entry) })
      if (h.body == null) return
      if (!h.fresh) physicsEngine.sleep(h.body)
      h.fresh = false
      h.mesh.visible = false
    } else if (h.body != null) {
      physicsEngine.getTransform(h.body, _giP, _giQ)
      rest(i, { x: _giP.x, y: _giP.y, z: _giP.z, q: [_giQ.x, _giQ.y, _giQ.z, _giQ.w] })
      if (d > ITEM_OFF_M) {
        debrisSystem.remove([h.body])
        h.body = null
      }
    }
    if (h.body == null) {
      h.mesh.position.set(it.x, it.y, it.z)
      h.mesh.quaternion.set(...it.q)
      h.mesh.visible = true
    }
  })
}

// ── FEAT-288 P5 (§ 5; DEC-422: "it needs to do that thing where it flashes white or maybe it can get a bright aura"):
// the quest-item mark. The tutorial's step names its target (`quest`, an item id: data/dialogue.js tut-pickup, tut-gate.js TUT_PACK);
// the world item of that id wears a thin white beam (the rings' curtain and its upward fade, unlit and not tone-mapped so
// it reads in her shade and at night; it starts above the item, so it never hides it) and a 1 Hz white pulse on its own
// materials (FEAT-97's blink) while its body is live. Read off the step every frame and nothing kept: no step (a skip,
// the tutorial's end, a run end, a reload past the pack) or the item picked up → no mark.
const QUEST_BEAM_R = 0.20, QUEST_BEAM_H = 6, QUEST_BEAM_GAP = 0.4   // m: radius, height, clear air above the item
const _questBeam = new THREE.Mesh(_ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7,
  side: THREE.DoubleSide, depthWrite: false, alphaMap: _ringAlpha, toneMapped: false }))
_questBeam.scale.set(QUEST_BEAM_R, QUEST_BEAM_H, QUEST_BEAM_R)
_questBeam.visible = false
scene.add(_questBeam)
const _qmP = new THREE.Vector3(), _qmQ = new THREE.Quaternion()
let _questLit = null   // the body the pulse lit last, put out when the mark leaves it
function _questMark () {
  const id = _tutStep()?.quest
  const it = id ? runWorldItems.items.find(w => w.entry.id === id) : null
  const h = it ? _groundItems.get(it) : null, half = h && debrisSystem.halfExtents(h.kind), body = h?.body ?? null
  if (_questLit != null && _questLit !== body) { debrisSystem.blink(_questLit, 0); _questLit = null }
  _questBeam.visible = !!half
  if (!half) return
  const pulse = 0.5 - 0.5 * Math.cos(2 * Math.PI * performance.now() / 1000)   // the 1 Hz clock the body's blink shares
  _questBeam.material.opacity = 0.3 + 0.55 * pulse   // FEAT-288 (owner 11-20): the beam pulses in brightness too
  if (body != null) physicsEngine.getTransform(body, _qmP, _qmQ)
  else _qmP.set(it.x, it.y, it.z)
  _questBeam.position.set(_qmP.x, _qmP.y + Math.max(half.x, half.y, half.z) + QUEST_BEAM_GAP + QUEST_BEAM_H / 2, _qmP.z)
  if (body != null) { debrisSystem.blink(body, pulse, [1, 1, 1]); _questLit = body }
}
// dev handle — test/cdp-smoke.mjs: null without a mark, else whether the beam's foot is in view and the pulse is on the body
window.__questMark = () => _questBeam.visible ? { lit: _questLit != null, onScreen: (({ x, y, z }) => Math.abs(x) < 1 && Math.abs(y) < 1 && z < 1)(
  _qmP.copy(_questBeam.position).setY(_questBeam.position.y - QUEST_BEAM_H / 2).project(camera)) } : null

/** What the inventory lists under "Nearby on the ground": in reach of the parked truck's outline, nearest first. */
function _groundNearby () {
  const p = vehicleState.position
  return near(p.x, p.z, REACH_M, _truckFootprint()).map(i => {
    const it = runWorldItems.items[i]
    return { it, row: inventorySystem.rowOf(it.entry) }
  })
}

/** Pick world item `it` up into the truck. No room → it stays where it lies. */
function _pickUpGround (it) {
  const i = runWorldItems.items.indexOf(it)
  if (i < 0 || !inventorySystem.fits(it.entry.id, it.entry.n)) return false
  _dropGroundHandle(it)
  return inventorySystem.restoreEntry(takeWorldItem(i))
}

/** Back to upright models at the row's own poses — wherever its bodies ended up. */
function _standRow (row) {
  debrisSystem.remove(row.bodies)
  row.bodies = null
  for (const m of row.meshes) m.visible = true
}

// ── FEAT-65: the demolition site — the job in hand's targets on the shoulder (src/demolition.js) ──────
// FEAT-154's model↔body swap, per target: a plain model far off; within onM a debris body at exactly its
// pose, PUT TO SLEEP at once, so it stands still until the truck touches it and the engine wakes it
// ("static until the truck collides with them", owner 2026-11-01). Not noDamage: a hit costs what the
// wear model says. A body moved smashMoveM or tilted smashTiltRad is SMASHED (latched): past offM it is
// simply gone, where an unsmashed one stands again as its model. Once the job is over (settled,
// canceled, expired) the site goes the moment nothing of it is within offM — never in view.
const _siteGroup = new THREE.Group()
scene.add(_siteGroup)
let _site = null   // { mission, targets: [{ kind, pos, q, mesh, body, p0, smashed }], halos, guide (paper-route.js TourGuide: the GPS leg, the tour in flight), arrived (FEAT-320: the truck has reached the line) } — or null
const _siteP = new THREE.Vector3(), _siteQ = new THREE.Quaternion(), _siteY = new THREE.Vector3(0, 1, 0)

/** Stand mission `m`'s targets as models; `smashed` lists the indices already down (a resume). */
function _placeSite (m, smashed = []) {
  _clearSite()
  for (const k of new Set(m.targets.map(t => t.kind))) if (TARGET_TYPES[k].massKg) void debrisSystem.load(k, TARGET_TYPES[k])
  _site = { mission: m, targets: m.targets.map((t, i) => {
    const mesh = spawnModel(TARGET_TYPES[t.kind].model, { castShadow: true, receiveShadow: true })
    mesh.position.set(t.x, t.y, t.z)
    mesh.quaternion.setFromAxisAngle(_siteY, t.yaw)
    mesh.visible = !smashed.includes(i)
    _siteGroup.add(mesh)
    return { kind: t.kind, pos: mesh.position.clone(), q: mesh.quaternion.clone(), mesh, body: null, smashed: !mesh.visible }
  }), down: smashed.length, guide: new TourGuide({ noRing: true }) }   // FEAT-187: noRing, a line to the cluster, no circle in the road. DEC-403: `down` = the targets already paid for (a resume's are in the saved wallet)
  m.siteDown = smashed.length
  // FEAT-187 (owner, 2026-11-07: "a paper delivery style halo on the center of the group of prop targets … on the shoulder
  // where the prop targets are"): one halo a cluster, at its members' centre (they stand on the shoulder), wide enough to
  // hold them — never under the paper target's radius. The paper's ring and its old 1 m × 0.5 m pip, both in the
  // white the paper's ring wore before FEAT-276 turned it green (DEC-414 names only the paper's). Lit by _updateSite.
  const groups = new Map()
  m.targets.forEach((t, i) => groups.set(t.g, [...(groups.get(t.g) ?? []), i]))
  _site.halos = [...groups.values()].map(members => {
    const ts = members.map(i => m.targets[i])
    const x = ts.reduce((a, t) => a + t.x, 0) / ts.length, z = ts.reduce((a, t) => a + t.z, 0) / ts.length
    const y = Math.min(...ts.map(t => t.y))
    const r = Math.max(POI_PARAMS.poiHouseTargetR, ...ts.map(t => Math.hypot(t.x - x, t.z - z) + SITE_HALO_PAD_M))
    const ring = new THREE.Mesh(_ringGeo, _targetPipMat)
    ring.scale.set(r, _TARGET_RING_H, r)
    ring.position.set(x, y - _TARGET_RING_SINK + _TARGET_RING_H * 0.5, z)
    const pip = new THREE.Mesh(_ringGeo, _targetPipMat)
    pip.scale.set(0.5, 0.5, 0.5)
    pip.position.set(x, y - _TARGET_RING_SINK + 0.25, z)
    for (const o of [ring, pip]) { o.renderOrder = 5; o.visible = false; _siteGroup.add(o) }
    return { members, x, z, ring, pip }
  })
}
const SITE_HALO_PAD_M = 1.5   // m past a member's centre: room for the thing itself [DEFAULT]
function _clearSite () {
  if (!_site) return
  _site.guide.cancel()   // FEAT-267: hand an unfinished tour's Held-Karp tables back (paper-route.js _leaseHkTables)
  debrisSystem.remove(_site.targets.map(t => t.body).filter(b => b != null))
  _siteGroup.clear()
  _site = null
}
/** BUG-212: the map's line for a live demolition job — its markers with the guide's whole tour as the poly — or null. */
function _siteLine () {
  if (!missionSystem?.mission?.targets || !missionSystem.isOnJob() || _site?.mission !== missionSystem.mission || !_site.guide.tour) return null   // no job first: _site is declared below the map
  return { ...missionSystem.markers(), poly: _site.guide.tour.poly }
}
/** FEAT-320: road m from the truck to the line's nearer end (the guide tour's first stop) — null once arrived or unplanned. */
function _siteApproachM () {
  const t = _site?.guide.tour, p = vehicleState.position
  return !_site || _site.arrived || !t?.first || !t.polyCum ? null : routeLeftM(t, p.x, p.z, t.first.p)
}
/** { smashed, of } of mission `m`'s site — nothing smashed when its site isn't the one standing. */
function _siteCount (m) {
  return { smashed: _site?.mission === m ? _site.targets.filter(t => t.smashed).length : m.siteDown ?? 0, of: m.targets?.length ?? 0 }
}
/** The 10 Hz poll (see above). */
function _updateSite () {
  if (!_site) return
  const D = DEMOLITION_PARAMS, p = vehicleState.position, still = { x: 0, y: 0, z: 0 }
  // DEC-403: past the deadline the job is over (it waits only to be signed off): nothing more falls or pays.
  const live = missionSystem.mission === _site.mission && missionSystem.isOnJob() && !_site.mission.expired
  let near = false
  for (const t of _site.targets) {
    const d = Math.hypot(p.x - t.pos.x, p.z - t.pos.z)
    if (t.body != null) {
      physicsEngine.getTransform(t.body, _siteP, _siteQ)
      if (live && !t.smashed && (_siteP.distanceTo(t.p0) > D.smashMoveM || _siteQ.angleTo(t.q) > D.smashTiltRad)) t.smashed = true
      if (d > D.offM) { debrisSystem.remove([t.body]); t.body = null; t.mesh.visible = !t.smashed }
    } else if (live && !t.smashed && d < D.onM && terrainPhysics.hasChunkAt(t.pos.x, t.pos.z)) {   // BUG-172
      const half = debrisSystem.halfExtents(t.kind)
      if (!half) continue   // its collider is still loading
      // The body (bbox-centered) half its height above the stand-in's base, a centimeter clear.
      t.p0 = new THREE.Vector3(t.pos.x, t.pos.y + half.y + 0.01, t.pos.z)
      t.body = debrisSystem.spawn(t.kind, t.p0, still, { spin: still, quaternion: { x: t.q.x, y: t.q.y, z: t.q.z, w: t.q.w }, pinned: true })
      if (t.body != null) { physicsEngine.sleep(t.body); t.mesh.visible = false }
    }
    if (d <= D.offM && (t.body != null || t.mesh.visible)) near = true
  }
  if (live) {
    // Slice 2 (owner, 2026-11-03): the last one down settles the job (mission.js reads `cleared`), wherever the truck is.
    // FEAT-267 (DEC-399, the paper round's DEC-398): the GPS follows the shortest tour from the truck through the clusters
    // still standing, re-planned every RR_PARAMS.tourS and on every smash, so a missed one turns the line back exactly when
    // going back is the shorter tour. The job is pumped in the frame's spare time (TourGuide.pump); until the first lands
    // the GPS shows the job's own route.
    const m = _site.mission, standing = _site.targets.flatMap((t, i) => t.smashed ? [] : [i])
    m.cleared = !standing.length
    const down = _site.targets.length - standing.length
    if (down > _site.down) { _site.down = m.siteDown = down; _paySiteShare(m, down) }   // siteDown: the count once the site is gone
    // FEAT-320: ARRIVED (latched) at the first knock-down, or once the road to the tour's first cluster — the nearer end of
    // the line, whichever way the truck comes in — is inside onM (where the targets become bodies). The HUD switches then.
    const a = _siteApproachM(); if (down > 0 || (a != null && a < D.onM)) _site.arrived = true
    _site.guide.poll(roadSystem, p, siteStops(m, standing), storySystem.region(), performance.now() / 1000)   // BUG-212: keepM
  }
  // FEAT-187: a cluster's halo is lit while the job is live, any of it stands, and the truck is near (the paper's rule).
  for (const h of _site.halos ?? []) {
    const on = live && h.members.some(i => !_site.targets[i].smashed) && Math.hypot(p.x - h.x, p.z - h.z) < TARGET_RING_SHOW_R
    h.ring.visible = h.pip.visible = on
  }
  if (!live && !near) _clearSite()
}
/**
 * DEC-403 (owner, 2026-11-17: "pay per target … dopamine on hit"): the `down`-th target fell — its share of the base
 * goes into the wallet now (economy.js payTarget), quoted the way a paper's accuracy money is, with the result card's
 * coin. The settle then pays only the tip. A requisition line pays nothing (FEAT-103); a Quick Job never pays.
 */
function _paySiteShare (m, down) {
  if (!m.fromPoi || m.line) return
  const share = economySystem.payTarget(m, down)
  runLog.on && runLog.event('share', { offerId: m.offerId, down, of: m.targets.length, share, paid: m.sitePaid, wallet: economySystem.money() })   // FEAT-242
  if (!(share > 0)) return
  _showThrowReadout(`<span style="color:var(--money)">${down} / ${m.targets.length} smashed &nbsp;·&nbsp; +$${formatMoney(share)}</span>`)
  playSample('money/paid')
}

/**
 * The 10 Hz poll: past the fade line in a live run, start the return. Armed the way story.js arms the
 * wall: a deliberate teleport (map double-click, free-cam "teleport here") disarms it until the truck
 * is back inside the line, so a teleport out there is a look, not a bounce.
 */
function _checkEdge () {
  if (_edgeBusy || _runEnded || !storySystem.isActive() || storySystem.isEntering()) return
  const reg = storySystem.region(), p = vehicleState.position
  if (!reg) return
  if (Math.hypot(p.x - reg.x, p.z - reg.z) <= reg.r - REGION_MARGIN + POI_PARAMS.poiEdgeFadeM) { _edgeArmed = true; return }
  // FEAT-326 PROTOTYPE: the open exit, the camp leg and the boss road lie past the line. DEC-533: being on them ARMS the return
  // too, as being inside the line does: a teleport to the camp (the owner's 11-28 drive) left it disarmed, so the truck went
  // past the boss road's barrier and 1.2 km up it without a reset. Now leaving them (past the barrier untaken) always returns.
  if (_onBossRoads(p.x, p.z)) { _edgeArmed = true; return }
  if (_edgeArmed) _edgeReturn()
}

/** Fade to black, seat the truck on the return spot (or `to`, { x, z, heading }: FEAT-326's camp) the way a tow does, reset the rows, fade back and only
 *  then say `line`, which the black would cover. */
function _edgeReturn (to = null, line = null) {
  _edgeBusy = true
  const el = document.getElementById('camp-fade')
  el?.classList.add('on')
  const done = () => { el?.classList.remove('on'); _edgeBusy = false; if (line) _say(line) }
  setTimeout(() => {
    const p = vehicleState.position, back = to ?? poiSystem.returnPoint(p.x, p.z)
    if (!back || !storySystem.isActive() || _runEnded) { done(); return }
    const prev = _spawnOverride
    _spawnOverride = { align: true, drop: 0.3, x: back.x, z: back.z, heading: back.heading }
    storySystem.notifyTeleport()
    for (const row of _barricadeRows) if (row.bodies) _standRow(row)   // every knocked row stands again, unseen
    void _reseatTruckAtSpawn().then(() => { _spawnOverride = prev; done() })
  }, EDGE_FADE_S * 1000)
}

/**
 * Re-realize the ground around a pad after the carve tables changed (a bench dug OR un-dug):
 * re-carve the terrain chunks the pad reaches, then release the covering prop chunks so the
 * scatter re-rolls against the finished ground — digging clears the site of trees via the pad
 * keep-out (poiPadBlocked); un-digging lets them come back.
 *
 * recarveInPlace, NOT rebuildAllChunksFromWorker: the heights have not changed, only the carve, and
 * pads never bump roadGeneration. The full rebuild this used to call is the seed-change path — it
 * disposed the WHOLE ring (and every terrain collider) and re-requested it from the Worker, so
 * breaking camp, which has no fade, blinked the visible world out under a parked truck.
 */
function _refreshGroundAround (pad) {
  if (roadSystem) terrainSystem?.recarveInPlace([roadSystem.padReachOf(pad)], { burst: false })
  if (propSystem) {
    const S = CHUNK_SIZE, r = pad.halfLen
    const c0x = Math.floor((pad.x - r) / S), c1x = Math.floor((pad.x + r) / S)
    const c0z = Math.floor((pad.z - r) / S), c1z = Math.floor((pad.z + r) / S)
    for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) propSystem.releaseChunk(cx, cz)
  }
}

/** Sleep and making camp need the truck at rest: the card opens on the brake latch, and a latched truck can still slide down a bank. While it moves the card says so. */
function _stillMoving () {
  const note = atRest(vehicleState.velocity) ? null : 'The truck is still moving.'   // [DEFAULT] words
  _campUi = { ..._campUi, note }
  if (note) _renderCampUI()
  return !!note
}
/** Confirmed: 30 in-game minutes pass and a 6 m bench is dug at the graded spot. */
function _makeCamp () {
  const site = _campUi?.site
  if (!site?.pad || _campBusy) return
  if (_stillMoving()) return
  _campFade(() => {
    daySystem.advanceMinutes(30)   // the chore costs the day 30 minutes of energy, like any 30 min
    // FEAT-128: making camp turns the key off — no idle drone or fuel burn through camp, and break
    // camp leaves it off, so the player cranks it (I) like any other start.
    vehicleState.ignition = makeIgnitionState(IGN_OFF)
    // The bench rides the POI pad carve (RoadSystem._padsAll) — same records, same zero-authority
    // road gate, so digging a camp can no more move the ribbon than a lay-by can.
    roadSystem?.setCampPads(campSystem.makeCampAt(site.pad))
    _refreshGroundAround(site.pad)
    _campUi = { mode: 'camp', site, moms: false }
    hintFire('camp')   // FEAT-395
    _enterCampScene(site)   // fire lit on the pad, camera on the camp
    _renderCampUI()
  })
}

/** A graded site's vibe with the packed gear's assist on top (camp.js vibeAssist — the chosen site only). */
/** FEAT-312 (DEC-456): the packed gear's perks at a previewed site, as "<item>: +N % <stat>" lines. The numbers are the rules' own data: `rest`
 *  is what restBonus() sums into the sleep rate (recoveryRate: x(1 + rest)), the shade/… share is vibeAssist's deficit on THIS site (0 on a site
 *  already good at it, so nothing is listed). */
function _campPerks (site) {
  const assist = vibeAssist(site, inventorySystem.fills()), seen = new Set(), out = []
  for (const id of inventorySystem.packed()) {
    const it = ITEMS[id]
    if (it.rest) out.push(`${it.name}: +${Math.round(it.rest * 100)} % sleep recovery`)
    if (it.fills && !seen.has(it.fills)) { seen.add(it.fills); const a = assist[it.fills]; if (a > 0) out.push(`${it.name}: +${Math.round(a * 100)} % vibe (${it.fills})`) }
  }
  return out
}
const _siteVibe = (site) => site.vibe + Object.values(vibeAssist(site, inventorySystem.fills())).reduce((a, b) => a + b, 0)
/** What a night here is worth, as day.js reads it: the site's vibe, mom's fixed 0.5, or 'truck'. */
const _campVibe = (st) => st?.truck ? 'truck' : st?.moms ? 0.5 : st?.site ? _siteVibe(st.site) : 0.5
/** The packed sleeping gear's recovery bonus — at a camp only: the cab and mom's bed are their own. */
const _campRest = (st) => st?.truck || st?.moms ? 0 : inventorySystem.restBonus()
/** The face the sleep timer returns to. */
const _campHome = (st) => st.moms ? 'moms' : st.truck ? 'truck' : 'camp'

/** Sleep the chosen number of hours at this site's vibe (mom's house 0.5, the truck its own rate). */
const CAMPFIRE_BURN_H = 2   // a camp fire burns two hours unattended (owner 2026-11-17)
function _sleepAtCamp () {
  if (!_campUi || _campBusy || _morningLeg()) return
  if (_stillMoving()) return
  let hours = parseInt(document.getElementById('cp-hours')?.value ?? '8', 10) || 8
  // DEC-357 / DEC-426 (Q1): the tutorial's night wakes on mom's alarm — Sleep is grayed until the slider reads it
  // (_syncSleepRow) — and runs to the alarm exactly.
  if (_firingDay()) hours = _eveningSleepH()
  const vibe = _campVibe(_campUi)
  const back = _campHome(_campUi)
  const evening = _firingDay(), atMoms = !!_campUi.moms
  runLog.on && runLog.event('sleepSite', { at: back, hours, vibe, site: _campUi.site ? { ...scalars(_campUi.site), assist: vibeAssist(_campUi.site, inventorySystem.fills()) } : null })   // FEAT-242
  playSample('ambience/camp-zip', { gain: 0.7 })   // FEAT-345: the tent's zip as you turn in
  _campFade(() => {
    daySystem.sleep(hours, vibe, _campRest(_campUi))
    _endEvening()   // FEAT-170: any night ends the opening's evening
    // FEAT-33: you turned the key off to make camp, so you wake to a dead truck and start the
    // morning by starting it. This is the diegetic bookend the ignition exists for (SM-INV-6) —
    // and on a worn engine it is also the morning's first piece of news about what you're driving.
    vehicleState.ignition = makeIgnitionState(IGN_OFF)
    damageModel.engineTempC = DAMAGE_PARAMS.tempAmbientC   // FEAT-51: a night off is a cold engine
    // You wake WHERE YOU SLEPT: the truck is untouched and the dialogue is still up. The pad stays
    // dug for as long as you stay camped; "break camp" is what closes it AND un-digs the bench.
    // FEAT-264 (DEC-393): a night's sleep of more than two hours at a camp burns the fire out until the camp is broken.
    const fireOut = back === 'camp' && hours > CAMPFIRE_BURN_H
    if (fireOut) campfire.setDead(true)
    _campUi = { ..._campUi, mode: back, fireOut: !!_campUi.fireOut || fireOut }
    _renderCampUI()
  })
}

/**
 * Close the dialogue — and if it was an ESTABLISHED camp, un-dig the bench. The pad originally
 * stayed as permanent earthwork, but a leftover bench is perfectly flat ground, so re-camping it
 * gamed the flatness score (owner, 2026-07-30). Mom's house and the pre-dig confirm screen have
 * no pad, so they just close. The truck hold is released by the frame loop the moment _campUi
 * goes null.
 */
/** Break camp (the card's "break camp" / "leave", or R while camped). BUG-142 (owner, 2026-11-07: "Camping menu
 *  should default to off when you break camp"): the hunt goes off with it, where it was sticky until now. */
function _breakCamp () {
  _campSeek = false
  _closeCampUi()
  _updateParkTriggers()   // repaint the tent now, as Z does, rather than on the next 10 Hz poll
}

function _closeCampUi () {
  const st = _campUi
  _campUi = null
  const pad = (!st?.moms && st?.site?.pad && campSystem.camps().includes(st.site.pad)) ? st.site.pad : null
  if (pad) {
    roadSystem?.setCampPads(campSystem.removeCamp(pad))
    _refreshGroundAround(pad)
  }
  _exitCampScene()
  _renderCampUI()
}

/**
 * THE SLEEP PREVIEW (owner, 2026-07-30). Dragging the timer shows the WAKE energy this many hours
 * would actually leave you with — recovery at this site's vibe, minus the coffee loan, clamped at a
 * full tank — so the flow is "drag until the meter looks full, commit" rather than mental arithmetic.
 *
 * The number comes from DaySystem.previewWake, which is literally the arithmetic sleep() applies:
 * one code path, so the preview cannot promise something the night does not deliver.
 *
 * SLEEP DEBT ON THE METER (owner, 2026-08-02). The bar's domain is [debtFloorH, fullEnergyH]
 * (−8..16), with a tick at zero; a segment grows RIGHT from the tick for energy in hand and LEFT
 * for hours of debt. Fill and preview each wear the STAGE_COLOR of the value they show (sleepy
 * yellow / tired orange / exhausted red — debt is always left of the tick and always red, since
 * negative IS exhausted), so the bar and the slider double as the deprivation-stage overlay.
 */
function _syncSleepRow () {
  const h = parseInt(document.getElementById('cp-hours')?.value ?? '8', 10) || 8
  const vibe = _campVibe(_campUi)
  const full  = daySystem.fullEnergyH()
  const floor = daySystem.debtFloorH()
  const now   = daySystem.energyH()
  const wake  = daySystem.previewWake(h, vibe, _campRest(_campUi))
  const wh    = daySystem.previewWakeHour(h)

  // Map an energy value to a bar fraction, and lay a segment between the zero tick and the value.
  const frac = (v) => Math.max(0, Math.min(1, (v - floor) / (full - floor)))
  const seg = (el, v, alpha) => {
    if (!el) return
    const a = frac(Math.min(0, v)), b = frac(Math.max(0, v))
    el.style.left = `${a * 100}%`
    el.style.width = `${(b - a) * 100}%`
    el.style.background = STAGE_COLOR[daySystem.stageFor(v)] + (alpha ? '57' : '')   // 0x57 ≈ the old 34% preview wash
  }
  seg(document.getElementById('cp-energy-preview'), wake, true)
  seg(document.getElementById('cp-energy-fill'), now, false)
  const zero = document.getElementById('cp-energy-zero')
  if (zero) zero.style.left = `${frac(0) * 100}%`
  const slider = document.getElementById('cp-hours')
  if (slider) slider.style.accentColor = STAGE_COLOR[daySystem.stageFor(wake)]

  // DEC-426 (Q1, owner: "a"): the tutorial's night — Sleep is greyed until the player slides the alarm to mom's 06:30.
  const go = document.getElementById('cp-sleep-go')
  if (go) go.disabled = _firingDay() && h !== Math.round(_eveningSleepH())
  const t = document.getElementById('cp-hours-text')
  if (t) t.textContent = `${h} h  ·  wake ${clockText(wh)}`
  // FEAT-405 (row 6): the job's deadline falls inside the night — the slider alone would let it expire silently.
  const warn = document.getElementById('cp-job-warn'), dueH = _liveDueH()
  if (warn) warn.style.display = dueH != null && daySystem.clockH() + h > dueH ? 'block' : 'none'
  const e = document.getElementById('cp-energy-text')
  if (e) {
    // Static strings + toFixed numbers only — nothing player-controlled reaches this innerHTML.
    e.innerHTML = `energy ${now.toFixed(1)} → ${wake.toFixed(1)} / ${full.toFixed(0)} h`
      + `  ·  wake <span style="color:${STAGE_COLOR[daySystem.stageFor(wake)]}">${daySystem.stageFor(wake)}</span>`
      + (daySystem.coffeeDebt() > 0 ? `  ·  coffee debt ${daySystem.coffeeDebt().toFixed(0)} h at wake` : '')
  }
}

// Ground flavor for the confirm face's stats line. Both cuts sit well inside camp.js's two
// spread thresholds — campMaxUnevenM 1.2 m (where the flatness SCORE reaches zero) and
// campGateUnevenM 1.5 m (where the site stops being campable at all) — so by the time the word
// reads "hilly" the yellow segment is already nearly gone, and the two agree.
const CAMP_FLAT_M = 0.2   // m of spread at/below which the ground reads as dead flat
const CAMP_TILT_M = 0.6   // …and at/below which it is merely inclined; above that, hilly
// The view word, on the RAW view fraction (viewScore / VIBE_W.view — the score before its weight).
const CAMP_VIEW_BIG = 0.6   // at/above this the outlook is worth mentioning as the reason to stop
const CAMP_VIEW_OK  = 0.3   // …and at/above this it is at least open; below, you are walled in

// The truck's disclaimer (owner, 2026-10-19), on its face and its sleep timer.
// FEAT-409: the numbers (h of energy per h asleep: day.js recoveryRate), live from the params so a slider edit shows.
const _rate = (v) => (+daySystem.recoveryRate(v)).toFixed(2).replace(/\.?0+$/, '')
const TRUCK_SLEEP_NOTE = () => `<span class="cp-dim">campsites provide more rest than your truck (truck ${_rate('truck')} h per hour, campsites ${_rate(0)} to ${_rate(1)})</span>`   // the owner's 10-19 line, numbers after it (FEAT-409)

/**
 * Render the camp dialogue. day.js/camp.js stay renderer-agnostic (the mission-panel pattern) —
 * this is the only place camp state becomes DOM.
 */
function _renderCampUI () {
  const panel = document.getElementById('camp-panel')
  if (!panel) return
  const st = _campUi
  panel.style.display = st ? 'block' : 'none'
  if (!st) return
  const show = (id, on) => { const e = document.getElementById(id); if (e) e.style.display = on ? '' : 'none' }
  const set  = (id, txt) => { const e = document.getElementById(id); if (e) e.textContent = txt }
  const isSleep = st.mode === 'sleep'
  const isConfirm = st.mode === 'confirm'
  const isHome = st.mode === 'camp' || st.mode === 'moms' || st.mode === 'truck'
  const vibe = st.moms ? 0.5 : st.site ? _siteVibe(st.site) : 0
  const share = st.site ? vibeParts(st.site, vibeAssist(st.site, inventorySystem.fills())) : null, vibePct = share ? Object.values(share).reduce((a, b) => a + b, 0) : 0

  set('cp-title', st.exped ? 'expedition camp' : st.moms ? "mom's house" : st.truck ? 'sleep in the truck' : 'camp')
  show('cp-make',   isConfirm)
  const noBed = _morningLeg() || (_firingDay() && !st.moms) || (st.exped && _bossLive())   // DEC-308: on the tutorial's firing day only mom's offers sleep; FEAT-326: no bed mid-attempt (a night would sleep through nightfall); nor between the tutorial's night and her last paycheck, which re-renders this
  show('cp-truck',  isConfirm && !noBed)
  // The confirm face's truck fallback obeys the same shoulder rule as the brake does.
  const truckOnRoad = isConfirm && _truckOnRibbon()
  const tb = document.getElementById('cp-truck')
  if (tb) { tb.disabled = truckOnRoad; tb.textContent = truckOnRoad ? 'park on the shoulder to sleep in the truck' : 'sleep in the truck' }
  show('cp-cancel', isConfirm)
  show('cp-break',  isHome)
  show('cp-sleep',  isHome && !noBed)
  show('cp-fish',   st.mode === 'camp' && !!st.site?.waterFound)
  show('cp-item',   isHome)   // FEAT-245: mom's too (eat and use things at her table); isHome = camp, truck, mom's
  show('cp-light',  st.mode === 'camp' && !!st.fireOut)   // FEAT-286: woken at a dead fire (DEC-393), relight it (DEC-397's path)
  const fire = st.mode === 'camp' || (st.exped && st.mode === 'moms')   // FEAT-326 (DEC-511): "cook, eat, sleep" at the expedition camp's fire
  show('cp-cook',   fire && inventorySystem.list().some(r => r.id === 'potato'))   // FEAT-230; at a dead fire too: cooking relights it (DEC-397)
  show('cp-cook-beans', fire && inventorySystem.list().some(r => r.id === 'cannedBeans'))   // DEC-407: heated like the potato, no kit
  // FEAT-326 slice 6: the camp's run to take (DEC-511: refused after the start hour until the next morning) and its shelf.
  const offer = st.exped && st.mode === 'moms' && _campOffer() === 'offer' && !_jobHeld(), skipH = offer ? takeSkipH(daySystem.hour(), _bossStartH()) : null
  show('cp-boss', offer)
  const bb = document.getElementById('cp-boss')
  // DEC-529: the preparation card opens at any hour; only its "go" waits for the window (midnight to the start hour).
  if (bb && offer) { bb.disabled = false; bb.textContent = `the run past the slides${skipH === null ? '' : skipH > 0 ? ` · wait to ${_hm(_bossStartH())}` : ''}` }   // PLACEHOLDER words
  show('cp-shop', st.exped && st.mode === 'moms')
  show('cp-cook-groceries', st.mode === 'camp' && _kitAtCamp() && inventorySystem.list().some(r => r.id === 'groceries'))   // FEAT-230 slice 3: only with the cooking kit deployed
  show('cp-map',    isHome)
  show('cp-prep-go', st.mode === 'prep' && takeSkipH(daySystem.hour(), _bossStartH()) !== null)   // DEC-529: shown at any hour, taken only in the window
  show('cp-prep-back', st.mode === 'prep')
  show('cp-sleep-go',   isSleep)
  show('cp-sleep-back', isSleep)
  show('cp-sleep-panel', isSleep)
  // The backs Space / RB presses wear its keycap (owner, 2026-10-27; the keydown rule below). Break camp
  // has none: Space never breaks a made camp. RB is named outright: on a card RB is Space in every pad layout
  // (gamepad.js CARD_KEYS), while the drive's handbrake moves (DEC-431: A in Ventura Highway).
  const html = (id, h) => { const e = document.getElementById(id); if (e) e.innerHTML = h }
  // DEC-465: Ventura Highway's RB is silent on a card; its pad half is B (back).
  const back = 'B'   // BUG-316: B on every layout; RB is silent on a card
  html('cp-break', st.moms || st.truck ? `${keycap('Space', back)}leave` : 'break camp')
  html('cp-cancel', `${keycap('Space', back)}break camp`)   // DEC-747
  html('cp-sleep-back', `${keycap('Space', back)}back`)
  html('cp-prep-back', `${keycap('Space', back)}${PREP_TEXT.back}`)
  set('cp-prep-go', PREP_TEXT.go)
  show('cp-vibe',        isConfirm)
  show('cp-vibe-legend', isConfirm)
  if (isConfirm) {
    _renderVibeBar(st.site, document.getElementById('cp-vibe'))
    // FEAT-400: each part's share of the score in the legend: "dead flat" at 43 % and "inclined" at 84 % read as a contradiction without it
    document.querySelectorAll('#cp-vibe-legend b').forEach((b, i) => { const k = Object.keys(VIBE_W)[i]; b.textContent = `${share[k]}/${VIBE_W[k] * 100}` })
  }

  // The confirm face LOOKS at the ground it is asking about: camera onto the graded site and the
  // siting ring left standing on it. Same seam _enterCampScene uses, so committing is a re-target
  // rather than a hand-off; abandoning goes through _closeCampUi → _exitCampScene, which clears
  // both. Every other face drops the ring — camp has the cube, mom's and the timer have no site.
  if (isConfirm && st.site?.pad) {
    const pad = st.site.pad
    setCameraFocus({ x: pad.x, y: pad.y + 1, z: pad.z })
    _updateCampMarker(st.site)
  } else {
    _updateCampMarker(null)
  }

  const body = document.getElementById('cp-body')
  if (body) {
    // FEAT-400: what the vibe is worth in the morning, for a driver as tired as he is now; nothing to say when he is not tired
    const fullH = st.site ? daySystem.hoursToFull(vibe, _campRest(st)) : 0, restLine = fullH > 0 ? `<br>This spot: fully rested in ${fullH} h` : ''
    if (isConfirm) {
      const sp = st.site.spread
      const ground = sp <= CAMP_FLAT_M ? 'dead flat' : sp <= CAMP_TILT_M ? 'inclined' : 'hilly'
      // The view word rides the same rule as "fishable": a poor outlook is simply not mentioned,
      // because a grayed "no view" would read as a promise the site broke rather than a fact.
      const vf = (st.site.viewScore ?? 0) / VIBE_W.view
      const vista = vf >= CAMP_VIEW_BIG ? 'big view' : vf >= CAMP_VIEW_OK ? 'open outlook' : ''
      body.innerHTML = `<span class="cp-stat">Camp Vibe ${vibePct}%</span>`
        + ` &middot; <span class="cp-flat">${ground}</span>`
        + (vista ? ` &middot; <span class="cp-view">${vista}</span>` : '')
        + ` &middot; <span class="cp-trees">${st.site.trees} tree${st.site.trees === 1 ? '' : 's'}</span>`
        // No water ⇒ the word is simply absent. A grayed "fishable" would read as a broken promise.
        + (st.site.waterFound ? ' &middot; <span class="cp-water">fishable</span>' : '')
        + restLine
        + _campPerks(st.site).map(l => `<br><span class="cp-perk">${l}</span>`).join('')   // FEAT-312
    } else if (st.mode === 'prep') {
      body.innerHTML = _prepHtml(true)
    } else if (isSleep) {
      body.innerHTML = '<span class="cp-dim">how long?</span>' + (st.truck ? `<br>${TRUCK_SLEEP_NOTE()}` : '')
    } else if (st.truck) {
      body.innerHTML = `should have got a double cab.<br>${TRUCK_SLEEP_NOTE()}`   // owner, 2026-10-20
    } else if (st.exped) {
      body.innerHTML = `${_campLine()}.<br><span class="cp-dim">a cot in the crew tent, an average night&rsquo;s sleep</span>`   // PLACEHOLDER words (the owner's)
        + (['deeds', 'offer'].includes(_campOffer()) ? _prepHtml(false) : '')
    } else if (st.moms) {
      body.innerHTML = 'the porch light is on.<br><span class="cp-dim">a bed, and an average night&rsquo;s sleep</span>'
    } else {
      body.innerHTML = 'camp is made.<br>'
        + `<span class="cp-dim">Camp Vibe ${vibePct}%</span>` + restLine
    }
    if (st.note) body.innerHTML += `<br><span class="cp-warn">${st.note}</span>`   // BUG-209: why a cook was refused; or a sleep, the truck still moving
  }

  // The meter, the wake readout and the preview are all one write — _syncSleepRow owns them, and it
  // is the same function the slider's input event calls, so opening the face and dragging it agree.
  if (isSleep) _syncSleepRow()
}

/** The tent icon / Z: toggle "looking for a campsite". Only while the tent shows — Z anywhere else
 *  must not silently arm a sticky hunt the player cannot see. */
function _toggleCampSeek () {
  if (document.getElementById('camp-row')?.style.display !== 'flex') return
  // Under an unmade card the lit tent is the way out of camp mode (owner, 2026-10-27): the hunt goes
  // off and the card closes with it. Re-tested here, not trusted to the row: the row repaints at
  // 10 Hz, and a camp dug a moment ago must never be broken by Z.
  if (_campUi) {
    if (_campCardUnmade()) { _campSeek = false; _closeCampUi(); _updateParkTriggers() }
    return
  }
  _campSeek = !_campSeek
  // BUG-95 (owner, 2026-10-26): arming the hunt while ALREADY parked counts as the pull where the
  // answer is the cab or mom's door — the view stays put, so the card just opens. A real campsite
  // still waits for a re-park: the hunt card previews its vibe and ring first, the prompt says "park
  // again", and the re-park commits, as when you drive up to one. Safe: the tent (and so Z) never
  // shows where a POI, pump, shop or fetch owns the brake.
  _updateParkTriggers(_campSeek && !!vehicleState.parked)   // repaint now rather than on the next 10 Hz poll
}
const _campIcon = document.getElementById('camp-icon')
// mousedown preventDefault keeps focus off the icon: Space is the parking brake, and a focused
// element would swallow the tap.
_campIcon?.addEventListener('mousedown', (e) => e.preventDefault())
_campIcon?.addEventListener('click', _toggleCampSeek)
document.addEventListener('keydown', (e) => {
  if ((e.key !== 'z' && e.key !== 'Z') || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
  const t = e.target
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
  _toggleCampSeek()
})
document.getElementById('lights-icon')?.addEventListener('click', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l' })))   // DEC-771: the key strip's headlights row = the L key (vehicle-model.js)
document.getElementById('cp-make')?.addEventListener('click', _makeCamp)
document.getElementById('cp-cancel')?.addEventListener('click', _closeCampUi)
document.getElementById('cp-break')?.addEventListener('click', _breakCamp)
document.getElementById('cp-sleep')?.addEventListener('click', () => {
  if (!_campUi) return
  // DEC-357 / DEC-426: the tutorial's night is not preset: the player sets mom's alarm (Sleep is grayed until it reads it).
  _campUi = { ..._campUi, mode: 'sleep', note: null }
  _renderCampUI()
})
document.getElementById('cp-sleep-back')?.addEventListener('click', () => {
  if (!_campUi) return
  _campUi = { ..._campUi, mode: _campHome(_campUi), note: null }
  _renderCampUI()
})
// The confirm face's fallback (owner, 2026-10-19): a site was found but you'd rather not dig it.
document.getElementById('cp-truck')?.addEventListener('click', () => {
  if (!_campUi || _campBusy) return
  setCameraFocus(null)   // the confirm face had the camera on the pad
  _campUi = { mode: 'truck', site: null, moms: false, truck: true }
  _renderCampUI()
})
document.getElementById('cp-sleep-go')?.addEventListener('click', _sleepAtCamp)
// FEAT-326 slice 6: the expedition camp card's run (DEC-511's timeskip behind the camp fade) and its shelf (the store screen).
document.getElementById('cp-boss')?.addEventListener('click', () => {
  if (!_campUi?.exped || _campBusy || _campOffer() !== 'offer') return
  _campUi = { ..._campUi, mode: 'prep' }   // slice 11: the preparation card first; its "go" takes the run
  _renderCampUI()
})
document.getElementById('cp-prep-go')?.addEventListener('click', () => {
  if (!_campUi || _campBusy || _campUi.mode !== 'prep' || _campOffer() !== 'offer' || takeSkipH(daySystem.hour(), _bossStartH()) === null) return
  _campFade(() => { _closeCampUi(); _bossTake() })
})
document.getElementById('cp-prep-back')?.addEventListener('click', () => {
  if (!_campUi) return
  _campUi = { ..._campUi, mode: _campHome(_campUi), note: null }
  _renderCampUI()
})
document.getElementById('cp-shop')?.addEventListener('click', () => {
  const c = _campUi?.exped && poiSystem.list().find(q => q.type === 'expeditionCamp')
  if (!c || _campBusy) return
  _closeCampUi(); _openShop(c)
})
// FEAT-230: one raw potato (slice 1) or one bag of groceries (slice 3, kit deployed) on the camp fire, 30 min behind the
// fade like the make-camp chore.
for (const [btn, raw, cooked, needsKit] of [['cp-cook', 'potato', 'potatoCooked', false], ['cp-cook-beans', 'cannedBeans', 'beansHeated', false], ['cp-cook-groceries', 'groceries', 'groceriesCooked', true]]) {
  document.getElementById(btn)?.addEventListener('click', (e) => {
    e.currentTarget.blur()
    if (!_campUi || _campBusy || !(_campUi.mode === 'camp' || (_campUi.exped && _campUi.mode === 'moms')) || (needsKit && !_kitAtCamp())) return   // FEAT-326: the expedition camp's fire too
    _relightFire()   // DEC-397 (owner): "if you cook at a dead fire the fire is instantly relit"
    // BUG-209: no room for the result refuses up front, before the fade and the 30 minutes.
    if (!inventorySystem.canConvert(raw, cooked)) { _campUi = { ..._campUi, note: 'inventory full' }; _renderCampUI(); return }
    _campUi = { ..._campUi, note: null }
    _campFade(() => { if (inventorySystem.convert(raw, cooked)) daySystem.advanceMinutes(30); _renderCampUI() })
  })
}
/** DEC-397's relight: a dead camp fire burns again (cooking, and FEAT-286's button). No-op on a live one. */
function _relightFire () {
  if (!_campUi?.fireOut) return
  campfire.setDead(false)
  _campUi = { ..._campUi, fireOut: false }
}
// FEAT-286 (owner 11-17: "If you wake up before first light, there's nothing to look at"): free and instant [DEFAULT, owed].
document.getElementById('cp-light')?.addEventListener('click', (e) => {
  e.currentTarget.blur()
  if (!_campUi || _campBusy || _campUi.mode !== 'camp') return
  _relightFire()
  _renderCampUI()
})
// FEAT-118: the map is openable from camp (M works too); the clock stays held while it is up.
document.getElementById('cp-map')?.addEventListener('click', (e) => { _toggleMap(); e.currentTarget.blur() })
// FEAT-122: the inventory from camp (Tab works too); the camp pause holds the clock while it is up.
document.getElementById('cp-item')?.addEventListener('click', (e) => { inventoryScreen.request(); e.currentTarget.blur() })
document.getElementById('cp-hours')?.addEventListener('input', _syncSleepRow)
document.getElementById('mp-count')?.addEventListener('input', () => _renderMissionUI())   // FEAT-114


/** The panel's default band text, and the Back button's face (the key that does the same as it, DEC-556). */
const _STORY_BAND = 'story mode'
const _BACK_HTML = `${keycap('Esc')}Back`
/** FEAT-400: a time-ranked result's distance to the next better rank, beside its time. */
const _rankGap = (next) => next ? ` <span class="mp-dim">&middot; ${rankGapLine(next)}</span>` : ''
/**
 * THE MONEY ROWS, shared by both result cards (owner, 2026-09-29: the offer card and the result
 * card are a pair). The offer card quotes ONE number, "Base pay" — the guaranteed amount. The
 * result card answers it row for row, in the same words and the same order:
 *
 *     Base pay   $B     — the same figure the offer quoted (splitPayout, so it matches to the cent)
 *     Tip        $T     — what the clock paid above it; $0 for a drive slow enough to run it out
 *     [Accuracy bonus $S]  — paper route only: the per-throw money, banked as it landed
 *     Total      $P     — what the job put in the wallet: settle's `payout`, plus a round's banked accuracy money
 *     +N good deeds
 *     Bonus …           — the offer's item, earned or what it needed
 *
 * `base`/`tip`/`spot` are dollars to the cent, all printed through formatMoney.
 */
function _payRows ({ base, tip, total, spot = null, points = 0, bonus = null, award = null, haul = null, damage = null, care = null, gate = null, deedNeed = null, deedWhy = null, letter = null, offBooks = false, site = null }) {
  // N-04 / FEAT-131 (owner, 2026-10-24: "yes pls build it"): the rows LAND in the promise order — what
  // was delivered, the base, the tip, the deed — a beat apart (.mp-reveal, one delay per row). The
  // cash tip counts up and the deed tally ticks from the old total to the new (_revealResult).
  let i = 0
  const beat = (html) => `<span class="mp-reveal" style="animation-delay:${(0.45 * i++).toFixed(2)}s">${html}</span>`
  const row = (label, money, attrs = '') => beat(`<br><span class="mp-dim">${label}</span> <span class="mp-pay"${attrs}>$${money}</span>`)
  // R-02/R-09/R-19: the deed answers the card's deed line as a NUMERAL, and the tally dangles the camp:
  // "+1 deed · 3 / 6"; a half says what the whole needed; a miss is red — it is a currency not earned.
  const halfNow = economySystem.snapshot().halfPoints
  const tally = `<span class="mp-dim" data-tally="${_deedCount(halfNow)}">· ${_deedCount(halfNow - points * 2)}</span>`
  const why = deedWhy ?? (points < 1 ? deedNeed : null)   // DEC-848: a fragile load's condition moved it, else what a whole one needed
  const deed = points > 0
    ? beat(`<br><span class="mp-deed"${points >= 1 ? ' data-full' : ''}>+${deedLabel(points)} deed</span>`
        + (why ? ` <span class="mp-dim">(${why})</span>` : '') + ` ${tally}`)
    : offBooks ? beat(`<br><span class="mp-dim">off the books &middot; no deed on offer</span>`)   // BUG-332: deeds:'none' never offered one
    : deedNeed ? beat(`<br><span class="mp-bad">no deed</span> <span class="mp-dim">(${deedNeed})</span> ${tally}`) : ''
  // FEAT-88: the load's count, answered — and N-08: what became of the rest, so a short count has a cause.
  const spilled = haul ? haul.loaded - haul.aboard : 0
  return (haul ? beat(`<br><span class="mp-dim">Firewood delivered</span> <span class="mp-pay">${haul.aboard} / ${haul.loaded}</span>`
        + (haul.aboard === 0 ? ` <span class="mp-bad">the load spilled on the way &mdash; nothing arrived</span>`
          : spilled > 0 ? ` <span class="mp-dim">(${spilled} spilled on the way)</span>` : '')) : '')
    // FEAT-65: the site's count, answered.
    + (site ? beat(`<br><span class="mp-dim">Smashed</span> <span class="mp-pay">${site.smashed} / ${site.of}</span>`) : '')
    // R-20: the result says where each dollar came from — "Base pay", then "Speed tip", then what the damage took off a
    // fragile job's whole pay (DEC-823; no line without a dock) or its care added, then the optional item (FEAT-199).
    + beat(`<br><span class="mp-dim">Base pay</span> <span class="mp-pay">$${formatMoney(base)}</span>`
        + (site ? ` <span class="mp-dim">paid per target</span>` : ''))   // DEC-403: already in the wallet, a share a hit
    + row(letter === 'D' ? 'Tip' : 'Speed tip', formatMoney(tip), ` data-countup="${tip}"`)
    + (damage ? beat(`<br><span class="mp-dim">${damage[0]} &middot;</span> <span class="mp-pay mp-bad">${damage[1]}</span>`) : '')
    + (care ? beat(`<br><span class="mp-dim">${care[0]}${care[1] ? ' &middot;' : ''}</span>${care[1] ? ` <span class="mp-pay">${care[1]}</span>` : ''}`) : '')
    + (spot != null ? row('Accuracy bonus', formatMoney(spot)) : '')
    + beat(_totalLine(total + (spot ?? 0)))
    // FEAT-199: the optional item — earned (the buttons below pick: the cash, or the cash less its cost
    // with it), or what it needed.
    + (bonus
      ? (award
        ? beat(`<br><span class="mp-dim">Optional item</span> <span class="mp-pay">${bonus.name} &check;</span> <span class="mp-dim">(&minus;$${formatMoney(award.cost)})${_wanted(award.rewardId) ? ` &middot; ${_wanted(award.rewardId)}` : ''}</span>`)
        : beat(`<br><span class="mp-dim" data-miss>${ITEM_LOST} &middot; ${bonus.name} &mdash; ${gate ?? gateText(bonus.gate)}</span>`))
      : '')
    + (haul?.bought > 0 ? beat(`<br><span class="mp-dim">Stock bought</span> <span class="mp-pay mp-bad">&minus;$${formatMoney(haul.bought)}</span>`) : '')
    + deed
}
// Story-mode DOM. Two surfaces: the offer/result panel (over the map) and the in-run HUD.
// SM-INV-3 — par NEVER appears while driving; the result card is the only place it is shown.
/** FEAT-406, FEAT-424 (DEC-852): the objective and a job's own row are ONE line in the lighter .mh-obj type: "[place], [distance]"
 *  while driving there (the owner's form: "Larry's House, 0.5 miles"); once there (no distance) the action alone. */
const _objectiveHtml = (dist, place) => `<span class="mh-obj">${_esc(place)}${dist == null ? '' : `, ${_esc(dist)}`}</span>`
/** Where a running job leads now, by name: the stop in hand, or a fetch's giver on the way home (_legLabel). */
const _jobPlace = (m, leg) => (m.legs ? _legLabel(m, leg) : offerBoard?.placeLabel(m.endPoiId)) ?? m.placeName ?? 'the drop-off'
/** DEC-785: a demolition site's real target, read off its target kinds ("the drums", "the signs and barricades"). */
const _siteNouns = (targets) => {
  const n = new Set(targets.map(t => /^(barrel|drumOpen)$/.test(t.kind) ? 'drums' : t.kind === 'smallCrate' ? 'crates' : t.kind === 'roadBarrier' ? 'barricades' : 'signs'))
  const a = ['signs', 'crates', 'drums', 'barricades'].filter(x => n.has(x))
  return 'the ' + (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0])
}
function _renderMissionUI () {
  const panel = document.getElementById('mission-panel')
  if (panel) { delete panel.dataset.result; delete panel.dataset.trouble }   // BUG-109: set again below while it shows a result (FEAT-342: and a red-band card)
  const body  = document.getElementById('mp-body')
  const hud   = document.getElementById('mission-hud')
  const acts  = document.getElementById('mp-actions')
  if (!panel || !body || !hud) return
  const hudText = hud.querySelector('.hud-text') ?? hud   // the readout; the abandon button sits after it
  const m = missionSystem
  const show = (el, on, disp = 'block') => { el.style.display = on ? disp : 'none' }
  const km = formatDistance

  const btn = (id, on) => { const b = document.getElementById(id); if (b) b.style.display = on ? '' : 'none' }
  btn('mp-map', false)   // DEC-573: the offer shows it (below)
  document.getElementById('mp-full').style.display = 'none'
  btn('mp-item', false)   // FEAT-199: only a result card with an earned item shows it (below)
  // FEAT-342: every card but the offer wears the default band, and the offer's body cache is dropped (see _hudHtml).
  if (m.state !== 'offer') { body._html = null; _hudHtml(panel.querySelector('.mp-title'), _STORY_BAND) }
  _hudHtml(document.getElementById('mp-decline'), m.state === 'offer' ? _BACK_HTML : `decline ${keycap('Space', 'B')}`)   // the dinner invitation's decline

  // FEAT-113: a job past its deadline reads the same in every on-job state — park and sign it off.
  const expired = m.isOnJob() && !!m.mission?.expired
  // R-23: the readout goes red for bad news (the running case and the expired case set it; every other
  // state clears it — toggled only there so the pop animation runs once per turn, not per tick).
  if (m.state !== 'running' && !expired) hud.classList.remove('mh-bad')
  hud.classList.remove('mh-sub')   // the staging line's lighter weight (DEC-567); the staging cases set it
  switch (expired ? 'expired' : m.state) {
    case 'expired':
      show(panel, false); show(hud, true)
      hud.classList.add('mh-bad')
      _hudHtml(hudText, `OUT OF TIME · ${endJobPrompt('sign off', 'Mission expired')} (no pay)`)
      break
    case 'generating':
      show(panel, true); show(hud, false)
      // The planner streams a real, culled network the first time (and after a seed change or a
      // long walk), which takes a few seconds — say so rather than looking hung.
      body.innerHTML = 'planning a job&hellip;<br><span class="mp-dim">building the road network for this area</span>'
      show(acts, false, 'flex')
      unmountExportRow('mission-panel')
      break
    case 'offer': {
      show(panel, true); show(hud, false); show(acts, true, 'flex')
      const j = m.mission
      // FEAT-67: a board offer reads as its card — the sentence, then base pay and the terms, then
      // the bonus. The same view-model the map's hover card draws, so the two can never disagree.
      const pick = _haulPick(m.offer)   // FEAT-114: null unless a haul
      _syncHaulPick(pick)
      const card = m.offer && offerBoard
        ? offerBoard.card(m.offer, { nowH: daySystem.clockH(), payTier: economySystem.terms().payTier, route: j,
                                     wanted: _wanted, verdict: _offerVerdict(m.offer, pick ? _haulPick(m.offer).n : null) })
        : null
      // FEAT-342: the Roamer job card (DEC-554). Written only when it changed: the 10 Hz poll re-runs this, and a rewrite drops hover.
      const notes = card ? (card.verdict ? `<div class="mp-verdict mp-${card.verdict.level}">${_esc(card.verdict.text)}</div>` : '')
          + (_padWarning(m.offer) ? `<div class="mp-verdict mp-warning">${_esc(_padWarning(m.offer))}</div>` : '') : ''   // FEAT-116 (DEC-514)
      _hudHtml(panel.querySelector('.mp-title'), card ? _jobBand(card.family, card.badge) : _STORY_BAND)
      _hudHtml(body, card ? _jobCardHtml(card, notes)
        : `<span class="mp-big">${km(j.distance)}</span> &nbsp;<span class="mp-dim">${j.edges} leg${j.edges === 1 ? '' : 's'}</span><br>`
        // FEAT-46: a POI job does NOT move you — you are already parked at the marker, and claiming
        // otherwise would have the panel lying about the one thing the player is about to feel. The
        // "starts here — the clock starts when you leave the circle" line is gone (owner, 2026-10-24:
        // the staging readout and the green ring already say it twice).
        + (j.fromPoi ? '' : `<span class="mp-dim">green pin is the start &mdash; you'll be moved there</span>`))
      // FEAT-46: the offer is exactly three actions — decline · regenerate · accept.
      // FEAT-53: on a PAID (POI) job the regenerate button is hidden outright — a dead button is
      // worse than no button. The mission.js PAID_JOB_DO_OVERS guard stays behind it as defense
      // against a devtools click; Quick Job (the unpaid calibration rig) keeps the button.
      btn('mp-accept', true); btn('mp-decline', true); btn('mp-retry', false); btn('mp-map', true)
      btn('mp-regen', !j.fromPoi)
      btn('mp-prev', m.offers.length > 1); btn('mp-next', m.offers.length > 1)
      unmountExportRow('mission-panel')
      // Clear the per-run note so the previous run's note cannot ride along with the next export.
      // The DRIVER name is deliberately NOT cleared — it is per-session, and re-typing it every run
      // is exactly how you end up with three spellings of one person in the dataset.
      const _n = document.getElementById('mp-note'); if (_n) _n.value = ''
      break
    }
    case 'countdown':
      show(panel, false); show(hud, true)
      hudText.innerHTML = `<span class="mh-count">${Math.max(1, Math.ceil(m.countdown))}</span>`
      break
    case 'loading':
      // FEAT-88: the load is dropping onto the zone you parked over.
      show(panel, false); show(hud, true)
      hudText.textContent = 'loading…'
      break
    case 'staging':
      // The POI start. No digits and no hold — the only thing the player needs told is what starts
      // the clock, and the green ring that just replaced the marker's orange one says where.
      show(panel, false); show(hud, true)
      // FEAT-103: a line taken at the camp is still on its way to its source — untimed, so no clock.
      if (m.mission?.approach) {
        const z = m.startZone(), vp = vehicleState.position
        hudText.textContent = `${km(Math.hypot(z.x - vp.x, z.z - vp.z))} to ${offerBoard?.placeLabel(m.mission.fromPoi) ?? 'the pickup'} · park there to start`
        break
      }
      hud.classList.add('mh-sub')
      hudText.textContent = 'leave the green circle to start' + _dueSuffix()
      break
    case 'running': {
      show(panel, false); show(hud, true)
      // Distance to go ALONG THE ROUTE (crow-flies grew while driving a winding route correctly,
      // which read as "wrong way"). No par, no target — SM-INV-3. No elapsed either (owner,
      // 2026-10-15): the rank bar under it already reads time against par.
      // FEAT-102: a fetch also says which leg — out to the pickup, or home.
      // R-23: unless the job has just turned — then the bad news takes the line (_jobBeat).
      const beat = _jobBeat(m)
      hud.classList.toggle('mh-bad', !!beat)
      // FEAT-267: a demolition job's end is no goal — the HUD counts the site, the paper round's "N / M delivered".
      const site = m.mission?.targets ? _siteCount(m.mission) : null
      // BUG-205 follow-up (owner 11-18): the whole job's road distance left in parentheses, when it is not the same number
      // ("1.2 km (7.4 km)", his form). FEAT-424 (DEC-852): the row names the place, _objectiveHtml's form.
      const toGo = () => { const a = km(m.routeRemaining()), t = km(m.routeTotalRemaining()); return _objectiveHtml(a === t ? a : `${a} (${t})`, _jobPlace(m.mission, m.curLeg())) }
      // FEAT-320 (owner 11-21): until the truck reaches the line (_updateSite's `arrived`), the road distance to its nearer
      // end, in his words — whichever way the truck comes in. Then the running total.
      const toLine = site && _site?.mission === m.mission ? _siteApproachM() : null
      // FEAT-406 (owner 2026-12-17): "drive to the old drums until you're near them, then the quantities" — two lines, like every objective.
      if (!beat && site) { _hudHtml(hudText, toLine != null ? _objectiveHtml(km(toLine), _siteNouns(_site.targets)) : `${site.smashed} / ${site.of} <span class="mh-task">smashed</span>`); break }
      _hudHtml(hudText, (beat ?? toGo())
        + (!m.mission?.legs || m.mission.fetch ? '' : ` · stop ${m.leg + 1} of ${m.mission.legs.length}`)   // FEAT-89
        + _dueSuffix())
      break
    }
    case 'done': {
      show(panel, true); show(hud, false); show(acts, true, 'flex')
      panel.dataset.result = ''   // BUG-109: a result card — the pad drives through it (menu-nav.js)
      const r = m.result
      if (r.expired) {   // FEAT-113: signed off past the deadline — no letter, no pay
        // DEC-403: a board demolition job keeps its shares (a requisition line's pay nothing: plain "no pay").
        const site = m.mission?.targets && !m.mission.line ? _siteCount(m.mission) : null
        body.innerHTML = _expiredCard(r.dueH, site, r.payout ?? 0, r.cleanupH)
        panel.dataset.trouble = ''   // FEAT-342 (DEC-560): a failed or expired card wears the red band (an abandoned one stays olive)
        btn('mp-accept', true); btn('mp-decline', false); btn('mp-retry', false)
        btn('mp-regen', false); btn('mp-prev', false); btn('mp-next', false)
        unmountExportRow('mission-panel')
        const nb = document.getElementById('mp-accept')
        if (nb) nb.textContent = 'continue'
        break
      }
      if (r.abandoned) {
        _hudHtml(panel.querySelector('.mp-title'), r.cargo?.kind === 'fragile' && !(r.cargo.health > 0) ? 'job failed' : 'job abandoned')   // DEC-567: no "story mode" card; its one button is continue; DEC-791: a destroyed load reads "failed"
        const site = m.mission?.targets ? _siteCount(m.mission) : null   // DEC-403: the count its shares paid for
        body.innerHTML = _abandonedCard(r, site ? `<br><span class="mp-dim">Smashed</span> <span class="mp-pay">${site.smashed} / ${site.of}</span>` : '')
        btn('mp-accept', true); btn('mp-decline', false); btn('mp-retry', false)   // DEC-791: continue is the card's only button
        btn('mp-regen', false)
        btn('mp-prev', false); btn('mp-next', false)
        unmountExportRow('mission-panel')   // nothing finished, nothing to calibrate against
        const nb = document.getElementById('mp-accept')
        if (nb) nb.textContent = 'continue'
        break
      }
      _hudHtml(panel.querySelector('.mp-title'), 'job done')   // FEAT-405: a delivered job's card is no "story mode" card either (as DEC-567's abandoned one)
      // FEAT-53: the letter wears its ratified rank colour (D·C·B·A·S = red·orange·yellow·white·
      // blue), the final letter (SM-INV-3: display only; the FEAT-87 strip shows it live). A paid
      // job adds its payout + good deeds; Quick Job says plainly that it pays nothing.
      const paid = r.payout !== undefined
      // Letter and time share the headline, at one size (owner, 2026-08-14 — the same rule the
      // paper route's cards follow).
      //
      // PAR IS NOT SHOWN [owner, 2026-08-16 — the par re-anchor]. The two lines that used to sit
      // here ("par 2:14.3" and "+0:12.4 vs par") are gone: the player sees a letter and a number,
      // how they did and what they earned, and never the reference the letter was cut from. Par is
      // now the failing line rather than a target to aim at, so showing it invites exactly the
      // stopwatch relationship SM-INV-3 exists to prevent — and it was the last place par leaked
      // onto the screen outside the paper route's authored timer.
      // `r.par` and `r.margin` are still CARRIED on the result object — the run-export
      // (mission.js, `rangersim-run-export/2`) writes them as par_s/margin_s and the whole runs/
      // calibration corpus is keyed on that. Display change only; do not prune the fields.
      // Then the money rows the offer card set up — Base pay answered, the tip beside it, the
      // offer's bonus earned or missed (FEAT-67; the item lands in the FEAT-122 inventory). See _payRows.
      // NO letter on any result card (owner, 2026-10-22 §2b / 2026-10-23 for haul, freight, fragile; Q-3
      // 2026-10-24 for courier too): the letter decides the item and the deeds and lives only on the live
      // rank bar, so every type's card reads the time, then the money, then the deed.
      if (m.mission?.offerId && r.door === undefined) r.door = _doorOf(m.mission, m.mission.legs ? m.mission.legs[m.curLeg()].poiId : m.mission.endPoiId, doorMood(m.mission.family, r))   // FEAT-400: kept, so a repaint says the same
      const axis = paid && !r.line ? rankAxisLine(_missionKind(m.mission), r.letter, rankBand(r.ratio, m.mission.terms?.thresholds ?? rankTable('time'))) : null   // FEAT-400
      body.innerHTML = _doorRow(r.door) + (r.line ? '' : _rankChip(r.letter)) + `<span class="mp-big">${formatTime(r.elapsed)}</span>`   // DEC-768: the rank shows, as on the scroller
        + (r.line || _missionKind(m.mission) ? '' : _rankGap(r.next))
        + (axis ? `<br><span class="mp-dim">${axis}</span>` : '')
        + (r.line ? _lineRows(r)
          : paid
          ? _payRows({ base: r.base, tip: r.tip, total: r.payout, points: r.points, bonus: m.mission?.bonus, award: r.award,
                       haul: r.loaded ? { aboard: r.aboard, loaded: r.loaded, bought: m.mission?.stockCost ?? 0 } : null,
                       damage: damageLine(r.dockPct ?? 0, r.dock ?? 0, m.mission?.worstKnock), care: careLine(r.health, r.care), gate: m.mission?.bonus ? _missionGateLine(m.mission) : null,
                       site: r.targets != null ? { smashed: r.smashed, of: r.targets } : null,
                       deedNeed: deedRule(m.mission?.fragile ? 'fragile' : _missionKind(m.mission), m.mission?.deeds, m.mission?.terms?.region),
                       deedWhy: deedMoveLine(r.letter, r.health, r.deedMove), letter: r.letter, offBooks: m.mission?.deeds === 'none' })
          : (m.mission?.fromPoi ? '' : `<br><span class="mp-dim">test job &mdash; no pay</span>`))
      if (paid && !r.line) _revealResult(body, r.letter)   // N-04: the staged reveal — tip count-up, deed tally tick
      // The result card is two actions: retry · continue (R-31, owner 2026-10-24: no "back to free roam"
      // here — leaving the mode is the pause menu's job). The calibration form above them stays — the subjective read is the ground
      // truth PAR_REF is fitted to, and it is only reliably captured here, in the same click.
      // FEAT-53: no retry on a paid job (the payout exploit) — hidden here, gated in mission.js.
      btn('mp-accept', true); btn('mp-decline', false); btn('mp-retry', !m.mission?.fromPoi)
      btn('mp-regen', false)
      btn('mp-prev', false); btn('mp-next', false)
      // Reclaim the shared felt buttons for the POI job — a paper round finishing first
      // would otherwise leave them pointed at paperRouteSystem (see _exportSource), and would
      // also have left the form parented to the paper panel.
      _exportSource = missionSystem
      mountExportRow('mission-panel', 'mp-actions')
      // The accept button doubles as CONTINUE here — one obvious forward action, with "retry"
      // beside it to re-run the same route (testing/calibration: a known-road second lap).
      const nb = document.getElementById('mp-accept')
      if (nb) nb.textContent = 'continue'
      // The dinner invitation is optional (owner, 2026-10-23): accept stays 30 min, decline drives on.
      // FEAT-199: staying costs its item cost, like any optional item.
      if (r.award?.stowed === 'dinner') {
        btn('mp-decline', true)
        if (nb) nb.textContent = `stay for dinner (30 min, −$${formatMoney(r.award.cost)})`
      } else if (r.award && !r.award.stowed) {
        // FEAT-199 (owner, 2026-11-11): the choice — continue takes the full cash, the item button the
        // cash less its cost with the item. Pad: the D-pad picks, A takes (menu-nav.js); mouse: click.
        if (nb) nb.textContent = `take $${formatMoney(r.payout)}`
        btn('mp-item', true); _syncItemChoice()
      }
      break
    }
    default:
      show(panel, false); show(hud, (_tutDrive() && !!_eveTarget()) || _waypointOn() || !!_bossHudText)   // DEC-356: camped at the ranch, no line; FEAT-326: the boss road's line
      unmountExportRow('mission-panel')
      if (m.error) console.info('[mission]', m.error)
      if (_tutDrive()) {   // FEAT-170: no job, only the way to the next stop
        const q = _eveTarget(), vp = vehicleState.position
        // FEAT-217 (DEC-270): the distance is along the line the GPS shows (its re-plan, when the truck strayed), as a job's
        // "to go" is; crow-flies only when there is no line. DEC-271: from the flat until the tire is fixed, the one order.
        const line = q && _tutLine(_homeGuide())
        // DEC-290 (owner, 2026-11-15): "…check your tire with (mapped control)": the damage screen's key, V or the pad's B.
        if (_flatOwed()) hudText.innerHTML = _eveTowed ? 'patch the tire' : dialogueSystem.has('tut-spareflat') ? `call a tow with ${keycap('X')}` : `pull over and check your tire with ${keycap('V')}`
        else if (q) {
          const leftM = line?.poly?.length ? routeLeftM(line, vp.x, vp.z) : Math.hypot(q.x - vp.x, q.z - vp.z), left = km(leftM)
          const place = q.label ?? _tutWork(q.id) ?? offerBoard.placeLabel(q.id)
          // FEAT-406 / DEC-785: "[distance] - [place]" while driving there; within ARRIVED_M of a stop that has an action, that
          // action alone is the line. Mom's, home and the ranch have no action. The task words are an agent's.
          const task = { pack: 'pick up the pack', offer: 'park for the job', larry: "Park at Larry's",   // FEAT-424: the owner's words
            snack: 'buy peanuts', pump: 'pump gas', camp: 'make camp' }[_dayStop()]
          _hudHtml(hudText, _tutRanchPin() ? _objectiveHtml(left, 'the old McGill ranch')   // DEC-345's guiding place
            : task && (leftM < 30 || (_dayStop() === 'larry' && dialogueSystem.has(DLG.tutJob))) ? _objectiveHtml(null, task) : _objectiveHtml(left, place))
        }
        // DEC-321: no reset is taught; off the road, the tutorial's own countdown (#reset-countdown) puts the truck back.
      } else if (_bossHudText) {   // FEAT-326 (DEC-528): _paintBossReadout owns the line during an attempt
        hudText.textContent = _bossHudText
      } else if (_waypointOn()) {   // FEAT-211: the way to the waypoint
        // BUG-205 (owner 11-17): along the line the GPS shows (its re-plan when the truck strays), DEC-270's rule; it was
        // crow-flies, so on a winding road it read short and grew while the line was driven correctly.
        const vp = vehicleState.position, line = _tutLine(_waypoint.route)
        _hudHtml(hudText, _objectiveHtml(km(line?.poly?.length ? routeLeftM(line, vp.x, vp.z) : Math.hypot(_waypoint.x - vp.x, _waypoint.z - vp.z)), 'your waypoint'))
      }
      break
  }
  const nb = document.getElementById('mp-accept')
  if (m.state === 'offer' && nb) nb.textContent = 'Accept mission'
  document.getElementById('mp-pager').textContent = m.state === 'offer' && m.offers.length > 1 ? `job ${m.offerIdx + 1} of ${m.offers.length}` : ''
  if (m.state !== 'offer') _syncHaulPick(null)
  // FEAT-112: an overload cannot be taken — the card line above says why. FEAT-114: nor a haul the
  // wallet can't buy a single piece of.
  const pick = m.state === 'offer' ? _haulPick(m.offer) : null
  if (nb) nb.disabled = (m.state === 'offer' && !!m.offer
    && (_offerVerdict(m.offer, pick?.n ?? null)?.verdict === 'overload' || (pick != null && pick.max < 1)))
  _syncJobCancel(hud, storySystem.isActive() && m.isOnJob())
}

/**
 * FEAT-61: the paper route's panel and HUD. Same shape as _renderMissionUI — one switch, one
 * repaint per state change (plus the 10 Hz poll while running, because the clock and the count are
 * live values).
 *
 * SM-INV-3: the running surface carries the clock, the count and the inventory, and nothing else.
 * No rank, no par, no payout until the route is over. The clock counts UP (owner, 2026-09-29: no
 * time limit) — the same elapsed read-out a POI job shows, never a countdown.
 */
function _renderPaperUI () {
  const panel = document.getElementById('paper-panel')
  if (panel) { delete panel.dataset.result; delete panel.dataset.trouble }   // BUG-109: set again below while it shows a result (FEAT-342: and a red-band card)
  const body  = document.getElementById('pp-body')
  const hud   = document.getElementById('paper-hud')
  const acts  = document.getElementById('pp-actions')
  if (!panel || !body || !hud) return
  const hudText = hud.querySelector('.hud-text') ?? hud   // the readout; the abandon button sits after it
  const p = paperRouteSystem
  const show = (el, on, disp = 'block') => { if (el) el.style.display = on ? disp : 'none' }
  if (p.state !== 'offer') _hudHtml(panel.querySelector('.mp-title'), 'the paper route')   // FEAT-342: the offer's band is set below
  const km = formatDistance

  // FEAT-113: past Larry's deadline the round reads the same in staging and running.
  const expired = p.isCarrying() && !!p.run?.expired
  if (!expired) hud.classList.remove('mh-bad')
  switch (expired ? 'expired' : p.state) {
    case 'expired':
      show(panel, false); show(hud, true); show(acts, false, 'flex')
      hud.classList.add('mh-bad')   // R-23: the same red beat as a job's bad news
      _hudHtml(hudText, `OUT OF TIME · ${endJobPrompt('sign off', 'Mission expired')} (no pay)`)
      break
    case 'planning':
      // NOTHING (owner, 2026-08-15). This card was cover for a pause the player never experiences:
      // on the first route Larry's dialogue sits on top of it, and on every route after that the
      // map opens straight onto the offer. It was written against an ASSUMED routing cost, and the
      // measurement came back at a few milliseconds — so all it could ever do was flash.
      show(panel, false); show(hud, false); show(acts, false, 'flex')
      break
    case 'offer': {
      show(panel, true); show(hud, false); show(acts, true, 'flex')
      const r = p.route
      const stock = stockForTier(p.sizeIdx)
      // THE HEADLINE NUMBERS, one line, one size (owner, 2026-08-14): who, how far. Par is not shown
      // on any offer card (SM-INV-3); the round's DEADLINE (par × 1.5, FEAT-141) is stated as a
      // window from accept, beside the board expiry.
      // FEAT-67: Larry's portrait and his line head the panel, like every giver's. His line was
      // already written (the spare-papers aside), so it moves up into the dialogue slot.
      // FEAT-342 (DEC-554): the same job card as every offer — the board's sentence and rows, Larry's route as the lead fact.
      const card = offerBoard && p.offer && offerBoard.card(p.offer, { nowH: daySystem.clockH(), payTier: economySystem.terms().payTier, route: r, customers: p.sizes(), wanted: _wanted })
      if (card) {
        card.flavor = 'i gave you a couple extra, feel free to keep what you don\u2019t deliver'
        card.rows.unshift({ label: 'Route', value: `${r.customers.length} customers`, lead: true,
          detail: `any of them, the GPS shows the shortest · ${stock} papers in the truck (${stock - r.customers.length} spare)` })
        card.rows.push({ label: 'Deed', value: '1 if B or better · 1/2 at C' })
        // BUG-163 (owner, 2026-11-14, "keep the ladder, say it on the card"): FEAT-141's climb, in his words, while a
        // bigger route is still locked.
        _hudHtml(panel.querySelector('.mp-title'), _jobBand('papers', 'P'))
        body.innerHTML = _jobCardHtml(card, p.sizes().length < PAPER_PARAMS.tiers.length
          ? '<div class="jc-flavor">&ldquo;I&rsquo;ll expand the route if you finish with a rank of B or better&rdquo;</div>' : '')
      }
      break
    }
    case 'staging':
      // Same words the POI job uses, because it is the same threshold and the same promise: sort
      // yourself out on the pad for as long as you like, the clock starts at the green line.
      show(panel, false); show(hud, true); show(acts, false, 'flex')
      hud.classList.add('mh-sub')
      hudText.textContent = 'leave the green circle to start' + _dueSuffix()   // DEC-567: one line at 304 px, same words as a job
      break
    case 'running': {
      show(panel, false); show(hud, true)
      // Delivered/total and the inventory — the two facts you act on. No elapsed (owner, 2026-10-15):
      // the rank bar under it reads time against par.
      // FEAT-311 (owner 11-20): first, the road distance to the next house, the last house's in parentheses — the job
      // HUD's form (BUG-205 follow-up), "to go" once they are the same house. km() keeps two decimals in the pinned
      // monospace font, so the centered box holds its width as the numbers fall; _hudText writes only a changed line.
      const left = p.distancesLeft(vehicleState.position.x, vehicleState.position.z)
      const toGo = !left ? '' : km(left[0]) === km(left[1]) ? `${km(left[0])} to go · ` : `${km(left[0])} (${km(left[1])}) · `
      _hudText(hudText, toGo + `${p.delivered()} / ${p.route.customers.length} delivered   `
        + `${p.stock()} paper${p.stock() === 1 ? '' : 's'}` + _dueSuffix())
      break
    }
    case 'done': {
      if (_paperScenario) { show(panel, false); show(hud, false); _renderPaperScenarioCard(); break }   // FEAT-62: the scenario's card
      show(panel, true); show(hud, false); show(acts, true, 'flex')
      // FEAT-400: the last throw's low view was held under the parked truck behind the card. The card gets the chase view.
      if (_aimHoldTimer) { clearTimeout(_aimHoldTimer); _aimHoldTimer = 0; setAimMode(false); snapCamera() }
      panel.dataset.result = ''   // BUG-109: a result card — the pad drives through it (menu-nav.js)
      const r = p.result
      if (r.expired || r.outOfPapers) panel.dataset.trouble = ''   // FEAT-342 (DEC-560): the red band
      if (r.expired) { body.innerHTML = _expiredCard(r.dueH, null, 0, r.cleanupH); break }   // FEAT-113: no letter, no pay
      if (r.outOfPapers) {   // FEAT-141: short of N with the truck empty — settled like a passed deadline
        body.innerHTML = `<span class="mp-big mp-bad">out of papers</span>`
          + `<br><b>${r.delivered}</b> of <b>${r.customers}</b> delivered &nbsp;<span class="mp-dim">&middot; no fare &mdash; the accuracy money you banked is yours</span>`
          + _payRows({ base: 0, tip: 0, total: 0, spot: r.spot, points: 0 })
        break
      }
      if (r.abandoned) {
        body.innerHTML = _abandonedCard(r, `<br><b>${r.delivered}</b> of <b>${r.customers}</b> delivered `
          + `&nbsp;<span class="mp-dim">·</span>&nbsp; <span class="mp-dim">papers left</span> <span class="mp-pay">${r.stock}</span>`)
        unmountExportRow('paper-panel')
        break
      }
      if (r.door === undefined) {   // FEAT-400: the last house
        r.door = doorLine({ id: `${worldSeed}:${p.offer?.id}`, family: 'papers', mood: doorMood('papers', r) }, _doorSaid())
        dialogueSystem.hear('door:' + r.door.text)
      }
      body.innerHTML = _doorRow(r.door) + `<span class="mp-big" style="color:${RANK_COLOR[r.letter] || 'var(--text-bright)'}">${r.letter}</span>`
        + ` &nbsp;<span class="mp-dim">·</span>&nbsp; <span class="mp-big">${formatTime(r.elapsed)}</span>` + _rankGap(r.next)
        // The "+N% early" badge went with the expediency bonus it reported [2026-08-17]. Pace is
        // now paid through the shared margin line, so the letter and the time money already say it
        // and a third restatement was just the old bonus wearing a percentage.
        + `<br><b>${r.delivered}</b> of <b>${r.customers}</b> delivered `
        + `&nbsp;<span class="mp-dim">·</span>&nbsp; `
        + `${Math.round(r.meanAccuracy * 100)}% <span class="mp-dim">accuracy</span>`
        // The same rows the POI result card shows (_payRows), plus the accuracy bonus — a third
        // payment, banked as the papers landed. Showing only the settlement would look like a pay cut.
        + _payRows({ base: r.base, tip: r.tip, total: r.payout, spot: r.spot, points: r.points, bonus: r.award ? { name: r.award.name } : null, award: r.award, letter: r.letter, deedNeed: deedRule('time') })   // FEAT-400: short of a whole deed, what earns it
        + (r.advanced
          ? `<br><span style="color:var(--money)">Larry&rsquo;s giving you a bigger route &mdash; ${r.nextTier} houses next time</span>`
          : '')
      // FEAT-30 calibration form, same one the POI result card shows (owner, 2026-08-17): a paper
      // round could not be recorded at all before this, so par had nothing to be fitted against for
      // the one mission type whose par is dominated by STOPS. `_exportSource` tells the shared felt
      // handler which system to ask for the blob.
      _exportSource = paperRouteSystem
      mountExportRow('paper-panel', 'pp-actions')
      break
    }
    default:
      show(panel, false); show(hud, false)
      if (p.error) console.info('[paper]', p.error)
      break
  }
  if (p.state !== 'done' || p.result?.expired || p.result?.outOfPapers) unmountExportRow('paper-panel')
  // FEAT-141: the route sizes, on the offer only, when more than one is unlocked.
  const sizesEl = document.getElementById('pp-sizes')
  if (sizesEl) {
    const sizes = p.state === 'offer' ? p.sizes() : []
    sizesEl.style.display = sizes.length > 1 && !_paperScenario ? 'flex' : 'none'
    if (sizes.length > 1 && !_paperScenario) sizesEl.innerHTML = '<span class="mp-dim">route size</span>'
      + sizes.map((n, i) => `<button data-size="${i}" class="${i === p.sizeIdx ? 'on' : ''}">${n}</button>`).join('')
  }
  _syncJobCancel(hud, storySystem.isActive() && p.isCarrying())
  // Two buttons, two meanings: on the offer they are take/decline, on the result card the left one
  // is the only forward action and the right one has nothing to say.
  const acc = document.getElementById('pp-accept')
  const dec = document.getElementById('pp-decline')
  const earned = p.state === 'done' && p.result?.award && !p.result.award.stowed   // DEC-291: Larry's item, taken or not on this card
  if (acc) acc.textContent = earned ? `take $${formatMoney(p.result.payout)}` : p.state === 'done' ? 'continue' : 'Start the route'
  const pi = document.getElementById('pp-item')
  if (pi) { pi.style.display = earned ? '' : 'none'; document.getElementById('pp-full').style.display = 'none'; _syncItemChoice() }
  const pm = document.getElementById('pp-map')
  if (pm) pm.style.display = p.state === 'offer' && !_paperScenario ? '' : 'none'   // DEC-573
  if (dec) { _hudHtml(dec, _BACK_HTML); dec.style.display = p.state === 'offer' && !_paperScenario ? '' : 'none' }   // FEAT-62: the scenario IS the round
}

document.getElementById('pp-accept')?.addEventListener('click', () => {
  if (paperRouteSystem.state === 'done') { paperRouteSystem.dismiss(); return }
  // FEAT-67: Larry's offer comes off the board at accept, if it is still there.
  const o = paperRouteSystem.offer
  if (paperRouteSystem.state === 'offer' && o && offerBoard && !offerBoard.take(o.id, daySystem.clockH(), paperRouteSystem.route?.par)) {
    paperRouteSystem.decline()
    return
  }
  paperRouteSystem.accept()
  hintFire('paperThrow')   // FEAT-395
  gpsSystem?.markStart()   // DEC-287
  _stampAccepted()
})
document.getElementById('pp-decline')?.addEventListener('click', () => paperRouteSystem.decline())
document.getElementById('pp-map')?.addEventListener('click', () => _goToMap(paperRouteSystem.markers()))
document.getElementById('pp-sizes')?.addEventListener('click', (e) => {   // FEAT-141: drive another unlocked size
  const b = e.target.closest('button[data-size]')
  if (b) paperRouteSystem.setSize(Number(b.dataset.size))
})

// ── FEAT-342 (DEC-552, DEC-553): the Roamer job block, bottom left ─────────────────────────
// A story run (body.story-run) moves the run readout, the rank stack and the action symbols into #job-block (index.html) and puts them home
// after. The nodes keep their ids, so the code that writes them (and the tutorial's highlights, tut-gate.js ZONES) never knows.
// FEAT-356 (DEC-629): the action symbols (#hud-icons) stay in the top-right dock, under the status block; they do not move.
const _ROAMER_NODES = ['mission-hud', 'paper-hud', 'job-stack']
let _roamerHome = null
function _mountRoamerHud (on) {
  const block = document.getElementById('job-block')
  if (!block || on === !!_roamerHome) return
  const els = _ROAMER_NODES.map(id => document.getElementById(id))
  if (on) {
    _roamerHome = els.map(el => [el.parentNode, el.nextSibling])
    const rows = document.getElementById('jb-rows')
    for (const el of els.slice(0, 2)) rows.before(el)
    document.getElementById('jb-panel').append(els[2])
  } else {
    for (let i = els.length - 1; i >= 0; i--) _roamerHome[i][0].insertBefore(els[i], _roamerHome[i][1])   // last first: a recorded sibling may itself have moved
    _roamerHome = null
    _jbDetails = _jbAuto = false
    _kbB = false; _syncHudList()
  }
}
// DEC-568/570: the side column lists its words (body.hud-list) while the mouse is over it and while the abandon button is armed
// ("confirm?" needs its words). Held B opens the SAME list on both devices through hud-menu.js (body.hud-menu-on, a cursor that starts
// on Close menu): the pad's B, and the keyboard's B with the arrow keys ↑/↓ walking it (swallowed while B is held, so they do not
// also drive the truck) and its release picking the row, as the pad's does. Clicking Close menu closes the hover list too, until the
// mouse leaves the column.
let _kbB = false, _hoverShut = false
function _syncHudList () {
  const ic = document.getElementById('hud-icons')
  document.body.classList.toggle('hud-list', !!_roamerHome && ((!_hoverShut && ic?.matches(':hover')) || !!ic?.querySelector('#job-cancel.armed')))
}
function _kbBEnd (pick) {
  if (!_kbB) return
  _kbB = false
  // DEC-573: no list came up (a storefront's shop hides the column): B is still the plain back.
  if (pick && !document.body.classList.contains('hud-menu-on')) _topWindowClose()?.()
  else if (pick) pad.hudMenu.select()
  else pad.hudMenu.cancel()
}
window.addEventListener('keydown', (e) => {
  if (e.target?.tagName === 'INPUT' || e.ctrlKey || e.metaKey || e.altKey || !_roamerHome || pad.menuActive()) return
  const k = e.key.toLowerCase()
  if (k === 'b' && !e.repeat && !_kbB) {
    if (document.body.classList.contains('map-open')) _topWindowClose()?.()   // DEC-573: over the map B is a plain back (no list over the sheet)
    else { _kbB = true; _syncBackLabel(); pad.hudMenu.open() }
  }
  else if (_kbB && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) pad.hudMenu.move(e.key === 'ArrowUp' ? -1 : 1) }
  else if (k === 'n' && !e.repeat && _jbCard && !document.body.classList.contains('map-open')) _toggleJobDetails()   // DEC-570: the map's N drops a waypoint, map-only (map2d.js), so the two never both fire
}, true)
window.addEventListener('keyup', (e) => { if (e.key.toLowerCase() === 'b') _kbBEnd(true) })
window.addEventListener('blur', () => { _kbBEnd(false); _syncHudList() })
document.getElementById('hud-icons')?.addEventListener('mouseenter', _syncHudList)
document.getElementById('hud-icons')?.addEventListener('mouseleave', () => { _hoverShut = false; _syncHudList() })
document.getElementById('close-icon')?.addEventListener('click', () => { _hoverShut = true; _syncHudList(); _topWindowClose()?.() })   // DEC-573: with a window open the row is Back
/** DEC-573: the list's top row reads Back (and closes the topmost window) while any window is open, Close menu otherwise. */
function _syncBackLabel () { document.getElementById('hud-b-hint').dataset.name = _topWindowClose() ? 'Back' : 'Close menu' }
/** OfferBoard.card() of the job in hand, or null: a Quick Job, a scenario and a tutorial errand have no board offer. */
function _liveCard () {
  const m = missionSystem, p = paperRouteSystem, nowH = daySystem.clockH(), payTier = economySystem.terms().payTier
  if (m?.isOnJob()) { const o = offerBoard?.taken(m.mission?.offerId); return o ? offerBoard.card(o, { nowH, payTier, route: m.mission, wanted: _wanted }) : null }
  if (p?.isCarrying() && p.offer) return offerBoard?.card(p.offer, { nowH, payTier, route: p.route, customers: p.route?.customers?.length, wanted: _wanted })
  return null
}
let _jbDetails = false, _jbJob = null, _jbCard = null, _jbAuto = false
function _toggleJobDetails (on = !_jbDetails) {
  if (_jbCard || !on) _jbDetails = on
  _jbAuto = false   // the player's own call stands
  _updateJobBlock()
}
/** The job block's words, on the 10 Hz HUD poll: the band and giver, due and pay, and (once opened) the details sheet. */
function _updateJobBlock () {
  const block = document.getElementById('job-block')
  if (!block || !_roamerHome) return
  _syncBackLabel()
  document.body.classList.toggle('rolling', !vehicleState.parked)   // DEC-570: moving grays the symbols (CSS) but the tent
  const job = missionSystem?.isOnJob() ? missionSystem.mission : paperRouteSystem?.isCarrying() ? paperRouteSystem.run : null
  if (job !== _jbJob) { _jbJob = job; _jbCard = job ? _liveCard() : null; _jbAuto = !!_jbCard }
  const card = _jbCard
  // DEC-567/568: the details show right after accepting and fold away when the truck leaves the start circle (the state leaves
  // staging) or the player opens the side list. Not animated yet.
  if (_jbAuto) {
    const staged = missionSystem?.isOnJob() ? ['loading', 'staging'].includes(missionSystem.state) : paperRouteSystem?.state === 'staging'
    if (staged && !document.body.classList.contains('hud-list') && !document.body.classList.contains('hud-menu-on')) _jbDetails = true
    else { _jbDetails = false; _jbAuto = false }
  }
  if (!card) _jbDetails = _jbAuto = false
  block.classList.toggle('has-job', !!card)
  // DEC-567 W1/W2: no job but an objective on the readout (the way to Mom's, the waypoint): the same band, reading OBJECTIVE.
  const objective = !card && ['mission-hud', 'paper-hud'].some(id => document.getElementById(id).style.display === 'block')
  block.classList.toggle('objective', objective)
  if (objective) _hudText(document.getElementById('jb-band').children[0], 'OBJECTIVE'), _hudText(document.getElementById('jb-band').children[1], '')
  block.classList.toggle('details', _jbDetails)
  document.getElementById('jobdet-row').style.display = card ? '' : 'none'
  if (!card) return
  const band = document.getElementById('jb-band').children
  _hudText(band[0], _jbDetails ? `JOB · ${card.family === 'papers' ? 'PAPER ROUTE' : FAMILY_LABEL[card.family] ?? card.family.toUpperCase()}` : 'JOB')
  _hudText(band[1], card.sentence[0].t)
  _hudText(document.getElementById('jb-due'), _jobDueText && `${_jobDueText} game time`)   // its row's neighbor, the rank clock, says "real time"
  const pay = card.rows.find(r => r.label === 'Pays' || r.label === 'Bundle')
  _hudHtml(document.getElementById('jb-pays'), pay ? _esc(pay.live ?? pay.value) + _moves(pay) : '')
  if (!_jbDetails) return
  // The sheet is the offer card's own table minus the board's clocks and the yard's stock (the Cargo row counts what was taken), with the live due time written into its row (a 1 Hz
  // rewrite of the whole sheet would drop the hover on its expand boxes).
  const sheet = document.getElementById('jb-sheet')
  const rows = [...card.rows.filter(r => !/^(Available for|New stock in|Time limit|Stock)$/.test(r.label)), { label: 'Due in', value: '' }]
  _hudHtml(sheet, _jobCardHtml({ ...card, flavor: null, portrait: null, rows })
    + `<div class="jb-abandon">To abandon: park, then <span class="kc-kb">press ${keycap('J', false)} twice</span><span class="kc-pad">hold ${padRoleName('menu')} and pick Abandon job, then A</span></div>`)
  _hudText([...sheet.querySelectorAll('.jc-row')].find(r => r.firstChild.textContent === 'Due in').lastChild, _jobDueText && `${_jobDueText} game time`)
}
document.getElementById('jb-main')?.addEventListener('click', () => _toggleJobDetails(true))
document.getElementById('jb-sheet')?.addEventListener('click', (e) => { if (!e.target.closest('.jc-x')) _toggleJobDetails(false) })
document.getElementById('jobdet-icon')?.addEventListener('click', () => _toggleJobDetails())
// DEC-568: in the open list a row is its words too: a click on the row itself (not on a card inside it) presses its symbol.
document.getElementById('hud-icons')?.addEventListener('click', (e) => { if (e.target.classList.contains('hud-row')) e.target.querySelector('.hud-icon')?.click() })
// DEC-570: Job details is N (the first of Z X C V B N not taken: Z camp, X tow, C camera, V truck, B the hold); see the capture keydown above.

// ── FEAT-53: the run wallet (top-right) ────────────────────────────────────────────────────
// Painted on the ~10 Hz HUD cadence; the snapshot key skips the DOM write when nothing changed
// (the common case — money moves a few times a day, not a few times a second).
let _runHudKey = ''
/** Good deeds against the camp's gate, "4.5 / 6". The count stops at its goal. */
const _deedCount = (half) => `${formatDeeds(Math.min(half, 2 * ECONOMY_PARAMS.campDeeds))} / ${ECONOMY_PARAMS.campDeeds}`
function _setRunHudVisible (on) {
  const el = document.getElementById('run-hud')
  if (el) el.style.display = on ? 'block' : 'none'
  if (!on) _runHudKey = ''
  _syncDebugHud()
}
// N-07 (owner, 2026-10-24: "it should only appear in debug"): the SPIN/SLIP/FPS readout (#hud, top-left)
// is a diagnostic: it shows only while the debug panel is open, in story and free roam alike (FEAT-389, owner 2026-12-10:
// "debug top left panel shouldnt show in freeroam unless debug is on").
function _syncDebugHud () {
  const h = document.getElementById('hud')
  if (h) h.style.display = _gui?.domElement.style.display === 'none' ? 'none' : ''
  _writeDebugHud()   // shown again: its numbers are fresh before it paints
}
// PERF-48: the readout is written (on the HUD's 10 Hz poll) only while it shows. A text write under a hidden parent
// still dirties the page's style, and the frame then pays a whole-document style recalculation for it (~0.8 ms).
function _writeDebugHud () {
  if (_hudEl.hud?.style.display === 'none') return
  // FEAT-49: speed/gear/RPM moved off the text HUD onto the gauge cluster; only the wheelspin
  // diagnostic (no cluster equivalent) stays here.
  const dtrain = vehicleState.drivetrain
  if (dtrain) {
    const spEl = _hudEl.spinVal
    if (spEl) {
      const spin = dtrain.wheelspin || 0
      _hudText(spEl, spin.toFixed(1))
      spEl.style.color = spin > (RANGER_PARAMS.wheelspinThreshold ?? 7.5) ? '#ff2222' : '#00ff88'
    }
  }

  // M4-09 / D-12: per-wheel Fz HUD — tire spring force per corner.
  // Uses ?. / ?? 0 nullish-default per PATTERNS §Logger field append-at-end + nullish-coalesce.
  // toFixed(0) = whole newtons (Fz is in thousands; decimals add noise).
  _hudText(_hudEl.flFzVal, (vehicleState.wheelDebug[0]?.fz ?? 0).toFixed(0))
  _hudText(_hudEl.frFzVal, (vehicleState.wheelDebug[1]?.fz ?? 0).toFixed(0))
  _hudText(_hudEl.rlFzVal, (vehicleState.wheelDebug[2]?.fz ?? 0).toFixed(0))
  _hudText(_hudEl.rrFzVal, (vehicleState.wheelDebug[3]?.fz ?? 0).toFixed(0))

  // M3-07: front slip velocity HUD — sa field stores slip-velocity magnitude in m/s (not slip angle).
  // See physics.js: "sa field now stores SLIP VELOCITY magnitude (m/s) instead of slip angle (rad)".
  // Thresholds: ~0.5 m/s = light slip (green), ~1.5 m/s = heavy slip (red).
  const slipMps = (vehicleState.wheelDebug?.[0]?.sa || 0)
  const slipEl = _hudEl.slipVal
  if (slipEl) {
    _hudText(slipEl, slipMps.toFixed(2) + ' m/s')
    slipEl.style.color = slipMps < 0.5 ? '#00ff88' : slipMps < 1.5 ? '#ffaa00' : '#ff2222'
  }

  // M3-08: throttle and brake percentage HUD
  _hudText(_hudEl.thrVal, (vehicleState.throttle * 100).toFixed(0))
  _hudText(_hudEl.brkVal, (vehicleState.brake * 100).toFixed(0))

  // FPS HUD
  _hudText(_hudEl.fpsVal, String(Math.round(_fpsEma)))

  // Road-Feel QoL: seed / x / z OSD — correlates screenshots and in-game sightings with the
  // headless report's coords (test/road-character.mjs prints worst-offender x/z in world space).
  if (_hudEl.posVal) {
    // Freecam shows the CAMERA's position (you fly to a defect, the OSD must name that spot,
    // not wherever the truck was left) — same source the capture mark uses.
    const posSrc = getCameraMode() === 'freecam' ? getFreecamPosition() : vehicleState.position
    _hudText(_hudEl.posVal, `seed ${_seedString} / ${posSrc.x.toFixed(0)} / ${posSrc.z.toFixed(0)}`)
  }
}
function _renderRunHud () {
  if (!storySystem.isActive() || storySystem.isEntering()) return
  const el = document.getElementById('run-hud')
  if (!el) return
  const s = economySystem.snapshot()
  // FEAT-103: the camp's gate. Every deed source settles through the wallet, and this poll reads it,
  // so this is the one place the requisition opens (openLines is idempotent). FEAT-326 slice 5: never with a boss road (the boss replaces it).
  if (offerBoard && !_paperScenario && !_boss?.end && s.halfPoints >= 2 * ECONOMY_PARAMS.campDeeds) offerBoard.openLines(daySystem.clockH())   // DEC-442: no card (Larry's was a played tutorial's only)
  if (daySystem.clockH() >= _eveWakeH()) _endEvening()   // FEAT-170: 07:00 reached awake ends the evening too
  _syncTutCard()       // FEAT-184: the intro's card, back after a resume
  _untilTick()         // DEC-359
  _eveningBeats()
  _tutDetourTick()     // BUG-118: the tutorial's GPS follows the truck (and FEAT-211's waypoint line)
  _waypointTick()      // FEAT-211: arrival clears the waypoint
  const skip = document.getElementById('skip-hint')
  // DEC-835: not beside Larry's "open up your map: M" — two asks for one key — unless a held M is waiting for its second hold.
  if (skip) skip.style.display = _tutDrive() && (performance.now() < _skipArmedUntil || !['map', 'shelf', 'mapshut'].includes(dialogueSystem.current()?.until)) ? '' : 'none'
  _syncSkipHint()      // FEAT-184: the confirmation reverts to the hold once it times out
  _checkOpeningEnd()   // FEAT-147: Larry's call once the tutorial is over
  if (!storySystem.isActive() || storySystem.isEntering()) return   // FEAT-184: …which may have left for the run's own world
  _rideTick()          // FEAT-400
  _beatTick()          // FEAT-396
  _pumpTut()           // …and any first-use card waiting its turn
  _checkMidnight()     // FEAT-148: the midnight overlay
  _updateJobBlock()    // FEAT-342: the Roamer job block's words
  const req = offerBoard?.lines() ?? []
  // FEAT-146: the win — every line delivered, and the last one's result card put away.
  if (req.length && req.every(l => l.state === 'done') && !missionSystem?.isActive() && !_endlessWon) _endRun('win')
  const reqText = req.some(l => l.state !== 'closed') ? `requisition ${req.filter(l => l.state === 'done').length} / ${req.length}` : null
  // The clock reads the one authoritative world clock (day.js) in the SAME notation as a job's due
  // time — "Day 3, 2:15 am" — so this is where the player looks to read a deadline (owner,
  // 2026-10-15). Whole minutes, which also keeps the snapshot key from re-writing the DOM at 10 Hz.
  const clock = formatDue(Math.floor(daySystem.clockH() * 60) / 60)
  const goal = _goalLine(s.halfPoints), offer = _campOffer(), goals = _goalsHtml(goal, offer)
  if (_campWas === 'deeds' && offer === 'offer') _say(`${ECONOMY_PARAMS.campDeeds} good deeds: ${goal}`)   // FEAT-437 [DEFAULT]: once, as the call goes up
  _campWas = offer
  const key = `${s.money}|${s.halfPoints}|${clock}|${reqText}|${goal}|${goals}`
  if (key === _runHudKey && el.style.display === 'block') return
  _runHudKey = key
  el.innerHTML = `<span class="rh-money">$${formatMoney(s.money)}</span><br>`
    // R-02: the tally reads against the camp's gate, so the carrot is on the HUD from minute one.
    + `<span class="rh-deeds">${goal && !_isCall(offer) ? goal : `${_deedCount(s.halfPoints)} good deeds`}</span><br>`
    + (reqText ? `<span class="rh-deeds">${reqText}</span><br>` : '')
    + `<span class="rh-clock">${clock}</span>` + goals
  el.style.display = 'block'
}

/**
 * FEAT-406 (owner 2026-12-17): the run readout's goal, one per story beat (the deeds on its top line, the rest in the list's place, _goalsHtml), in his words: get N good deeds >
 * visit the expedition camp > join the expedition party (at the camp, or once it has been visited) > drive past the rock-slides. N is the deed gate
 * (ECONOMY_PARAMS.campDeeds), never a literal. Null once the party is reached: the plain tally stands. With no boss road yet, the deed beat still shows.
 */
function _goalLine (halfPoints) {
  const n = ECONOMY_PARAMS.campDeeds, o = _campOffer()
  if (o === 'done') return null
  if (o === 'taken') return 'drive past the rock-slides'
  if (!o && halfPoints >= 2 * n) return null
  if (!o || o === 'deeds') return `get ${n} good deeds \u00b7 ${_deedCount(halfPoints)}`
  const camp = poiSystem.list().find(q => q.type === 'expeditionCamp')
  return runEconomy.goals?.crew || (camp && _inPoiSpot(camp)) ? 'join the expedition party' : 'visit the expedition camp'
}
/** FEAT-403 slice 12 (DEC-805, owner: "Buy something to eat" "Get better camping gear" "Get better tires" And "Upgrade the
 *  truck" under "get 6 good deeds", each ticked off when done): four quiet lines once the tutorial is over (Larry's call names them), and never a
 *  fifth (FEAT-437, owner 2026-12-24: "don't put anything else up there"). The ticks are runEconomy.goals, set at the shop's checkout (service.js goalOf).
 *  From the sixth deed the goal itself stands here, on the job block's olive band, where the eye already goes; what is left of the four stays under it until the run is taken. */
const GOALS = [['eat', 'buy something to eat'], ['camp', 'get better camping gear'], ['tires', 'get better tires'], ['truck', 'upgrade the truck']]
function _goalsHtml (goal, offer) {
  if (!goal || _tutDrive()) return ''
  const call = _isCall(offer), left = (k) => !runEconomy.goals?.[k]
  const rows = GOALS.filter(([k]) => !call || (offer === 'offer' && left(k))).map(([k, t]) => left(k) ? `<span>· ${t}</span>` : `<s>✓ ${t}</s>`)
  return `<span class="rh-goals">${call ? `<b class="rh-call">${goal}</b>` : ''}${rows.join('')}</span>`
}
/** Past the deed gate (_campOffer): the goal is somewhere to go, not a count. */
function _isCall (offer) { return offer === 'offer' || offer === 'taken' }
let _campWas = null   // the last _campOffer painted: 'deeds' > 'offer' is the sixth deed landing (a resume past it has no 'deeds' before it)
const _dueSuffix = () => _jobDueText && !_roamerHome ? ` · due in ${_jobDueText}` : ''   // FEAT-342: the job block has a Due in row
// FEAT-46: the mission panel's seed control is GONE. You choose the world when you enter story mode
// (#story-seed-modal), and offering it again in the job panel meant a full world rebuild could fire
// under a live mission planner mid-run. The debug panel's seed field remains the one testing path.

// Keep typed text out of the world (WASD/M/Esc would otherwise drive/toggle while typing).
for (const id of ['mp-note', 'mp-driver']) {
  document.getElementById(id)?.addEventListener('keydown', (e) => e.stopPropagation())
}

// Buttons. Same null-guarded module-eval wiring as every other control in this file (WR-04).
document.getElementById('mp-accept')?.addEventListener('click', () => _acceptOffer())
function _acceptOffer () {
  hintUse('offers')   // FEAT-395
  // On the result card this button is CONTINUE: put the finished run down and carry on driving in
  // story mode. It no longer auto-rolls the next job — with POIs as the job source, the next one is
  // something you go and find, not something handed to you at the drop point.
  if (missionSystem.state === 'done') {
    // The dinner invitation, taken: 30 min at their table, then fed like a standard meal (FEAT-169). FEAT-199:
    // off the cash, like any optional item (capped at the job's pay, so the wallet always covers it).
    const aw = missionSystem.result?.award
    if (aw?.stowed === 'dinner' && _pay(aw.cost)) { daySystem.advanceMinutes(30); daySystem.eat(DAY_PARAMS.mealHoldH) }
    missionSystem.exit(); return
  }
  // FEAT-67: take the offer OFF THE BOARD first, re-checking it is still live — a food offer lives
  // ~2 real minutes, so it can expire with the panel up. If it has gone, the panel re-presents what
  // is live now instead of accepting a job the board no longer has.
  const o = missionSystem.offer
  const pick = _haulPick(o)   // FEAT-114: the haul's picked count, or null
  if (pick && pick.max < 1) return   // can't afford a piece — the button is disabled too
  if (o && offerBoard && _offerVerdict(o, pick?.n ?? null)?.verdict === 'overload') return   // FEAT-112: the button is disabled too
  if (o && offerBoard && !offerBoard.take(o.id, daySystem.clockH(), missionSystem.mission?.softPar ?? missionSystem.mission?.par)) { _refreshParkedOffers(); return }
  if (pick) {
    // The pick becomes the contract BEFORE accept() freezes it: the loader drops `bundles`, settle
    // pays payMult × aboard ÷ bundles, so the pay is per piece delivered (FEAT-138).
    const pm = missionSystem.mission
    pm.bundles = pick.n
    pm.payMult = pick.sp.payMult * pick.n
    pm.stockCost = pick.cost
  }
  // FEAT-103: a requisition line taken AWAY from its source (at the camp) is untimed until you park there.
  if (missionSystem.mission?.line && missionSystem.startZoneExitDist() <= 0) missionSystem.mission.approach = true
  _jobsShop = null   // FEAT-197: taken — nothing to go back to
  missionSystem.accept()
  if (missionSystem.isOnJob()) { gpsSystem?.markStart(); _stampAccepted(); if (!missionSystem.mission.noFail) hintFire('due') }   // FEAT-395: the tutorial's job never expires   // FEAT-395 (the rank hint fires from run-hud when the tape first shows)   // DEC-287: the board outside the POI, pointing the way the GPS leaves
  // §5b: the stock is bought at accept and never refunded — an expired or abandoned haul keeps it.
  if (pick && missionSystem.isOnJob()) _pay(pick.cost)
  // FEAT-96: a freight job's load is handed over at accept, already strapped — no drop, no loading beat.
  // FEAT-157: a line taken at the camp gets it at its source (_updateLinePrompt).
  const j = missionSystem.mission
  if (j?.fragile && missionSystem.isOnJob()) _padJob(j, inventorySystem.takePads())   // FEAT-116 (DEC-514): the use is spent as the job is taken
  if (j?.load && !j.approach && missionSystem.isOnJob()) { void _loadFreight(j.load, j.cargoKg, j); playStrapTighten() }
  if (j?.loose && missionSystem.isOnJob()) _loadLoose(j.loose.kind, j.loose.massKg, j)
  if (j?.targets && missionSystem.isOnJob()) _placeSite(j)   // FEAT-65: the site stands from accept
}
/**
 * FEAT-199: the result card's item button — the item and the cash left with it, beside "take $10.79": "take Burger + $9.03"
 * (FEAT-400: two things to have, not a price to pay). Disabled while the truck has no room (it says so; the inventory's onChange re-syncs it once room is
 * made). A full truck still takes the cash.
 */
/** DEC-310: the cooking kit stands over the fire — camp is made and the equipped pack holds it (what campGear renders). */
const _kitAtCamp = () => _campUi?.mode === 'camp' && inventorySystem.packed().includes('cookingKit')

function _syncItemChoice () {
  if (_campUi?.mode === 'camp') _renderCampUI()   // FEAT-230: the cook button follows the raw potatoes aboard
  for (const [id, sys] of [['mp-item', missionSystem], ['pp-item', paperRouteSystem]]) {
    const b = document.getElementById(id), r = sys?.state === 'done' ? sys.result : null
    const aw = r?.award
    if (!b || !aw || aw.stowed) continue
    const room = inventorySystem.fits(aw.rewardId)
    b.innerHTML = room ? `take ${aw.name} + $${formatMoney(r.payout - aw.cost)}` : `no room for the ${aw.name} ${keycap('Tab', false)}`
    b.disabled = !room
    // FEAT-400: what the bag is full of, and its cheapest part put down behind the truck in one press (the take button then opens)
    const el = document.getElementById(id.replace('item', 'full')), off = room ? null : inventorySystem.dropFor(aw.rewardId)
    el.style.display = room ? 'none' : 'block'
    if (!room) el.innerHTML = `<span>Inventory full: ${heldNames(inventorySystem.list())}.</span>`
      + (off ? `<button data-drop="${off.index}">drop the ${off.name}${off.cond == null ? '' : ` (${off.flat ? 'flat' : `${Math.round(off.cond * 100)}%`})`}</button>` : '')
  }
}
for (const id of ['mp-full', 'pp-full']) document.getElementById(id)?.addEventListener('click', (e) => {
  const b = e.target.closest('[data-drop]')
  if (!b) return
  if (!vehicleState.parked) { hintPark(); return }   // as the inventory's own drop
  inventorySystem.drop(+b.dataset.drop)
})
/** DEC-291: the item option on a result card — charged at once and in full (the cost, capped at the pay), exactly as on any job. */
function _takeItem (sys, done) {
  const aw = sys.state === 'done' ? sys.result?.award : null
  if (!aw || aw.stowed || !inventorySystem.fits(aw.rewardId) || !_pay(aw.cost)) return
  aw.stowed = inventorySystem.grant(aw.rewardId, 1, null, 'job:reward')
  done()
}
document.getElementById('mp-item')?.addEventListener('click', () => _takeItem(missionSystem, () => missionSystem.exit()))
document.getElementById('pp-item')?.addEventListener('click', () => _takeItem(paperRouteSystem, () => paperRouteSystem.dismiss()))
document.getElementById('mp-prev')?.addEventListener('click', () => missionSystem.cycle(-1))
document.getElementById('mp-next')?.addEventListener('click', () => missionSystem.cycle(+1))

/**
 * FEAT-67: the parked panel's offer expired (or was taken) under it — re-present the POI's live
 * offers, or close with a note when none are left. Called from the accept guard and the 10 Hz poll.
 */
function _refreshParkedOffers () {
  if (missionSystem.state !== 'offer' || !missionSystem.mission?.fromPoi) return
  const poi = poiSystem.list().find(q => q.id === missionSystem.mission.fromPoi)
  const offers = poi ? _takeableOffers(poi.id, daySystem.clockH()) : []
  if (!offers.length) { missionSystem.exit(); return }
  const prevId = missionSystem.offer?.id
  missionSystem.enterFromPoi(poi, offers, _planOffer)
  // Looked up AFTER the re-entry, in the mission's own list: enterFromPoi drops offers whose route
  // cannot be planned, so an index into the board's list can point at a different offer.
  const keep = missionSystem.offers.findIndex(o => o.id === prevId)
  if (keep > 0) { missionSystem.offerIdx = keep; missionSystem.cycle(0) }
}
// FEAT-46: DECLINE puts the job down and leaves you in story mode with nothing active — it does not
// leave the mode. (Leaving is the pause menu's job.) Walking away
// from an offer is an ordinary thing to do; quitting the game mode is not. FEAT-197: from a shop's jobs, back to the shop.
document.getElementById('mp-decline')?.addEventListener('click', _declineOffer)
document.getElementById('mp-map')?.addEventListener('click', () => _goToMap(missionSystem?.markers()))
document.getElementById('mp-regen')?.addEventListener('click', () => missionSystem.regenerate())
document.getElementById('mp-retry')?.addEventListener('click', () => missionSystem.retry())
// FEAT-30 calibration: dump the finished run's route shape + score to a file. A score alone can't
// explain "felt slow, got S" — the grade and curvature profile par actually priced is what does.
// The `felt` label rides along because it IS the calibration target: par is being fitted to make
// "felt on par" land at ratio 1.00. Capturing it here, in the same click, is the only way it
// reliably survives to the dataset. See runs/README.md and `npm run runs:report`.
for (const b of document.querySelectorAll('.mp-felt')) {
  b.addEventListener('click', () => {
    const note = document.getElementById('mp-note')?.value?.trim() ?? ''
    const data = (_exportSource ?? missionSystem).exportRun(note)
    if (!data) return
    data.felt = b.dataset.felt
    data.driver = document.getElementById('mp-driver')?.value?.trim() || null
    data.seed = worldSeed
    // WHICH ROADS this was driven on. Same contract as `par_ref.slack` inside the blob: a drive
    // recorded on different roads is measured against a different standard, so the corpus has to
    // carry the router version or a later refit cannot tell two incompatible corpora apart. This
    // is BUG-41 Stage 2's whole problem — PAR_REF was fitted on v1 roads two days before v2 shipped
    // and nothing in `runs/` records that. Stamped here beside seed/driver/felt because this is
    // where the run's CONTEXT is attached; buildRunExport knows the drive, not the world.
    data.road_router = ROAD_ROUTER_VERSION
    // `paper` in the name so the two mission types are tellable apart in runs/ at a glance — their
    // pars are not comparable (a paper round's is dominated by per-porch stops).
    const kind = data.mission_type === 'paper_route' ? 'paper-' : ''
    downloadJSON(data, `rangersim-run-${kind}${data.driver ? data.driver.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '-' : ''}`
      + `${data.felt}-${data.result.letter ?? 'x'}-${Math.round(data.result.elapsed_s)}s.json`, 2)
    b.dataset.label ??= b.textContent   // S-65: a second click inside 1.5 s must not capture 'saved ✓'
    b.textContent = 'saved ✓'
    setTimeout(() => { b.textContent = b.dataset.label }, 1500)
  })
}

// Phase 9 (SURF-01 / SURF-03): RoadMeshSystem — ribbon mesh sweep with crown + camber.
// Constructed after both terrainSystem and roadSystem exist.
// setRoadSystem() wires the carve hook in analyticHeight so physics feels the road surface.
terrainSystem.setRoadSystem(roadSystem)
// QUAL-14 perf: map shares the play route cache (getter — play swaps instances on seed regen).
map2d.setSharedRouteSource(() => roadSystem)
// PERF-30: the network Worker client. The play RoadSystem's dispatcher hands every real rebuild
// (window move past the band sig, slider invalidate) to the Worker and keeps serving the old
// network until the finished one is adopted atomically between frames. Cold flows (spawn resolve,
// story region entry) await client.buildNow() behind the loading screen — the build runs
// off-thread so the screen actually animates. Headless gates never construct this → the
// synchronous path in road.js is byte-untouched.
let netClient = null
if (USE_NETWORK_WORKER && typeof Worker !== 'undefined') {
  netClient = new RoadNetworkClient({
    getSeed: () => worldSeed,
    getParams: () => RANGER_PARAMS,
    getPondDiscs: _pondDiscs,
    // PERF-34: prime the water caches for the request window in slices before the discs are read.
    warmRegion: (minX, minZ, maxX, maxZ, ms) => waterSystem ? waterSystem.warmPonds(minX, minZ, maxX, maxZ, ms) : true,   // PERF-27: discs only
  })
  netClient.register('play', roadSystem, {
    onAdopted: (reason) => {
      // EVERY adopt, not just 'params': a positional move-adopt is precisely when runs the old
      // window never registered enter the network, which is what strands props on roads. The
      // predicate comes from makePropSamplers() so it can never drift from the one the scatter
      // itself used. BUG-71 + PERF-33: owe a whole-ring pass; the frame loop pays it off in slices
      // (this handler runs between frames, so any sweep here is an unbudgeted stall).
      owePropSweep()
      if (reason !== 'params') {
        // BUG-76: a positional adopt does not bump the generation, yet it can still re-shape road
        // inside chunks already carved (a window-dependent T promotion, measured flipping 114 m from
        // the car). Left alone, the mesh + heightfield + road trimesh keep the OLD road while the
        // wheels read the new analyticHeight — tires sink, the chassis rides the stale collider.
        // adoptNetwork() diffed the swap and has already re-sliced, so both consumers rebuild
        // against the adopted network. Driving budget (burst:false): these land ≥100 m out.
        const dirty = roadSystem.lastAdoptDirty()
        if (dirty) {
          terrainSystem?.recarveInPlace(dirty, { burst: false })
          roadMeshSystem?.invalidateRegions(dirty)
        }
        return
      }
      // The deferred half of debouncedRoadRebuild (see there): the swap just bumped _generation,
      // so clear the ribbon tiles and re-bake the carve against the ADOPTED geometry — doing this
      // at invalidate time would have rebuilt against the stale network and then again here.
      if (roadMeshSystem) roadMeshSystem.clearAll()
      // ORDER MATTERS, exactly as in debouncedRoadRebuild's synchronous path — and this call was
      // MISSING here, which is the whole bug. adoptNetwork() installs the runs but explicitly drops
      // the slices (`_tiles.clear()`, `_slicedFrom = null`), so between the swap and the next
      // _sliceNetwork() the road exists as runs and does NOT exist as tiles. The carve reads TILES.
      // Rebuilding the terrain in that gap bakes chunks against an empty road: the deck sits at its
      // design height with no embankment or bench under it, and the ribbon tile for that key was
      // just cleared — a road spline drawn through open air, the truck resting on whatever the
      // uncarved ground left behind. Driving away and back masked it because a chunk streamed in
      // LATER re-carves against a by-then-sliced network. Re-slice first, then rebuild.
      roadSystem.update(roadStreamCenter())   // adopted window ⇒ short-circuits the rebuild, just re-slices (PERF-33: the SAME center play streams by, or the band would differ and re-dispatch)
      if (terrainSystem) {
        terrainSystem.reinitWorker(worldSeed, RANGER_PARAMS)
        terrainSystem.rebuildAllChunksFromWorker()
      }
    },
  })
  // The map's read-only instance builds off the same worker (client 'map'), and in story mode it
  // can skip the build entirely by adopting the play network — play already holds the region.
  map2d.setNetworkClient(netClient)
  map2d.setPlayNetworkSource(() => roadSystem)
}
roadMeshSystem = new RoadMeshSystem(
  scene, roadSystem,
  (x, z) => terrainSystem.rawHeightWorld(x, z),  // CR-04: carve-free — no crown/camber/pothole baked into design-grade window
  RANGER_PARAMS,
  worldSeed,  // D-03: roadQuality determinism requires the world seed
  terrainSystem.boreFloorMaterial,   // BUG-112: the bore floor wears the terrain's gravel
  terrainSystem.groundUniforms   // DEC-882: and so do the gravel roads
)
terrainSystem.farRoadMaterial = roadMeshSystem.material   // PERF-59: the road past the last tile
roadMeshSystem.setPhysicsHook(roadPhysics)   // FEAT-48: asphalt is a collider, not just a decal

// FEAT-22/17/18: water — needs terrainSystem.rawHeightWorld, alive now. Seed-deterministic like
// props. BEFORE PropSystem: the scatter's waterAt sampler must see the current water from the very
// first chunk, and BEFORE the first roadSystem.update(): setWaterNoGo (inside) reshapes the network.
rebuildWaterSystem()
// FEAT-06: prop system — needs terrain (height/normal) + road (exclusion) + water samplers, all alive now.
propSystem = new PropSystem({ scene, worldSeed, samplers: makePropSamplers() })
propSystem.setPhysicsHook(propPhysics)   // FEAT-48: trees/rocks/boulders are rigid for the chassis

// PERF-07: baked prop-shadow atlas. Needs the WebGL renderer (absent headless — this whole block is
// browser-only). Wires the atlas texture into the terrain sampler, the bake triggers into the prop
// system, and the static sun direction into the projection shear. In realtime-cast mode the terrain
// strength is 0 (props keep casting into the sun's shadow map instead).
if (!_terrainBakeOff) { terrainBake = new TerrainBake(renderer); terrainBake.setEnabled(QUALITY_PRESETS[_qualityName].terrainBake) }
const shadowBake = new ShadowBakeSystem(renderer, FLORA_PARAMS.shadows?.tilePx ?? TILE_PX)
shadowBake.setSun(skySystem.sunDirection)
// Baked strength is 0 whenever the bake can't stand in: realtime-cast mode, or tilePx 0 (Low tier
// turns baked prop shadows off outright — no atlas exists to sample).
const propShadowStrength = () =>
  (FLORA_PARAMS.shadows?.castRealtime || !shadowBake.enabled) ? 0 : (FLORA_PARAMS.shadows?.strength ?? 0.34)
// Keep the bake system + terrain sampler in lockstep with FLORA_PARAMS.shadows (prop-debug's mode
// toggle / strength / fade / resolution sliders and applyQuality's tier all write the params then
// call this). A tilePx change reallocates the atlas, so every live chunk must re-mark its tile —
// that is exactly what setShadowBake() does, so re-run it.
const applyPropShadowMode = () => {
  const resized = shadowBake.setTilePx(FLORA_PARAMS.shadows?.tilePx ?? TILE_PX)
  const realtime = !!FLORA_PARAMS.shadows?.castRealtime
  propSystem.setShadowCasting(realtime)
  if (resized) propSystem.setShadowBake(shadowBake)   // re-mark live chunks into the new atlas
  terrainSystem.setShadowAtlas(shadowBake.atlasTexture, ATLAS_N, shadowBake.tilePx, propShadowStrength())
  // The terrain shader applies the baked prop shadow to the FAR cascade only (see terrain.js).
  // That light carries SHADOW_FAR_SPLIT of the key, so hand it the reciprocal as gain — the
  // open-sun look then matches what a whole-key multiply produced, while ground the cascade
  // has already shadowed gets nothing added.
  terrainSystem._terrainUniforms.uShadowLightGain.value = 1 / SHADOW_FAR_SPLIT
  _syncShadowFade()   // PERF-59: QUAL-18's fade, clamped to the built edge
}
_syncBakedShadows = applyPropShadowMode   // lets applyQuality push a tier's shadowTilePx (see there)
propSystem.setShadowBake(shadowBake)
applyPropShadowMode()   // apply the params' fade bounds at boot (uniform defaults are placeholders)

// PERF-21: billboard impostors for distant props (browser-only — needs the renderer for the atlas
// bake). Re-run after any PropSystem recreation (GUI rebuild / seed change) — the fresh instance
// boots impostor-less. The atlas is lit by the current sky look; re-bake it when the look changes.
const applyPropImpostors = () => {
  // The impostor atlas is BAKED under the live key light, so it must see the WHOLE key light —
  // not just `sun`, which now carries only (1 - SHADOW_FAR_SPLIT) of it since the terrain cascade
  // took the rest. Passing `sun` directly baked distant trees at 40 % intensity while the 3D trees
  // beside them got 100 %, i.e. a brightness step exactly at the LOD swap. The proxy re-sums the
  // pair on every read, so it stays correct if the split is ever retuned.
  const _impostorKey = { color: sun.color, get intensity () { return sun.intensity + sunFar.intensity } }
  propSystem.setImpostors(renderer, { sun: _impostorKey, ambient, sunDir: skySystem.sunDirection, heads: headlightSpots })   // BUG-133: + the head spots
  propSystem.setLodRing(FLORA_PARAMS.lod?.ring3d ?? 2)
  // FEAT-85: the cover's live dials ride the same hook — every path that recreates the
  // PropSystem (GUI rebuild, reseed) or switches tier lands here.
  const C = FLORA_PARAMS.scatter?.cover
  if (C) { propSystem.setCoverFade(C.fadeStart, C.fadeEnd); propSystem.setCoverWind(C.windStrength) }
  // PERF-59 F (DEC-732/733): the far forest, billboards past the billboard ring out to the tier's farTrees (_syncFogEdge
  // caps it at the far ring). Trees from the terrain Worker, committed only once the far land is drawn.
  propSystem.setFarForest((chunks, params, cb) => terrainSystem.requestFarTrees(chunks, params, cb),
    _farTreeReach, () => !!terrainSystem._far.mesh, _builtEdge())
}
_syncImpostors = applyPropImpostors
applyPropImpostors()
skySystem.onLookApplied = () => propSystem.rebakeImpostors()

// FEAT-06: live-tuning GUI (self-contained — attaches to the existing _gui, doesn't touch debug.js).
function rebuildProps() {
  propSystem.dispose()
  propSystem = new PropSystem({ scene, worldSeed, samplers: makePropSamplers() })
  if (!_labActive) propSystem.setPhysicsHook(propPhysics)   // FEAT-48: re-attach after the GUI full rebuild (exitLab does it in the lab, S-65)
  else propSystem.setVisible(false)                           // …and in the lab's clean room it stays hidden
  shadowBake.clear()
  propSystem.setShadowBake(shadowBake)
  applyPropShadowMode()
  applyPropImpostors()   // PERF-21: fresh instance boots impostor-less
}
// FEAT-418: flip the ground look live (debug switch; window.__groundLook for the shot script). Terrain uniforms +
// maps, a re-bake of the far atlas (it holds the old albedo), and a re-scatter only when the gravel count changes.
function setGroundLook(n) {
  RANGER_PARAMS.terrainGroundLook = n
  terrainSystem.setGroundLook(n)
  terrainBake?.setEnabled(terrainBake.enabled)
  const Z = FLORA_PARAMS.scatter.zoneRocks, g = GROUND_LOOKS[n]?.gravel ?? 0
  if (Z.gravel !== g) { Z.gravel = g; rebuildProps() }
}
window.__groundLook = setGroundLook
addPropGui(_gui, {
  params: FLORA_PARAMS,
  rebuild: rebuildProps,
  getPropSystem: () => propSystem,   // PERF-07: live handle for the shadow-cast toggle (survives rebuild)
  onShadowModeChange: applyPropShadowMode,   // PERF-07: mode/strength toggle → sync casting + atlas strength
})
// FEAT-39: GPS assist toggle (self-contained folder, same pattern as the props one).
addGpsGui(_gui, gpsSystem)
// QUAL-02: sky/lighting tuning folder (self-contained — attaches to _gui like the props folder).
skySystem.addGui(_gui)   // the moon's folder sits inside it
cloudSystem.addGui(_gui)   // FEAT-335
// FEAT-47: story day clock folder (self-contained, same pattern).
daySystem.addGui(_gui)
// FEAT-53: economy folder — wallet/deeds/tier read-outs + the PROVISIONAL k and cap tunables.
{ const f = economySystem.addGui(_gui)   // FEAT-378 (DEC-665): the shelves' tier sliders, in Economy
  f?.add(TIER, 'stay', 0.05, 1, 0.05).name('shelf: upgrade stay (× window)')
  f?.add(VENDOR.autoShop, 'slots', 0, 6, 1).name('shelf: auto shop random slots')
  f?.add(VENDOR.expeditionCamp, 'period', 0.1, 1, 0.05).name('shelf: camp period (× tier)')
  f?.add(VENDOR.expeditionCamp, 'stay', 0.05, 1, 0.05).name('shelf: camp upgrade stay (× window)') }
addRulesGui(_gui, () => { _rulesApplied = ''; _syncRules() })   // FEAT-296: the difficulty rows' [DEFAULT] numbers
// FEAT-122: grant any catalog item without running a mission.
inventorySystem.addGui(_gui)
partsSystem.addGui(_gui)
// FEAT-45: camping folder — the live grade at the truck plus the site tunables. The one action is a
// shortcut INTO the dialogue (skipping the 30-min chore and the carve), so the sleep flow can be
// exercised without hunting for a legal site first.
campSystem.addGui(_gui, {
  openCamp: () => {
    const g = campSystem.evaluate(vehicleState.position.x, vehicleState.position.z)
    _campUi = { mode: 'camp', site: g, moms: false }
    _enterCampScene(g)
    _renderCampUI()
  },
})
// FEAT-66: campfire light/flame tunables.
campfire.addGui(_gui)
// FEAT-14: vehicle cast-light tuning folder (headlight beams + rear lamp pools).
addLightGui(_gui)
// User pref: every lil-gui section collapsed by default (the root panel stays open). Runs after ALL
// folders exist (debug + props), so it covers debug.js's folders without editing debug.js.
_gui.foldersRecursive().forEach((f) => f.close())
syncDebugLive(_gui)   // PERF-48: likewise after ALL folders — the hidden panel's live read-outs stop until it shows

// Phase 7 (D-14/15/16): initial-load seat via canonical resolveSpawn + analyticHeight ground-probe.
// TerrainSystem is now alive and analyticHeight is immediately available (no chunk load required).
// This overrides the vehicleState.position set by makeVehicleState (origin at static-equilibrium bodyY).
perfMark('init: systems created, before spawn reseat')  // D-arc
// PERF-11/12: apply the default tier ONCE at boot. Until now "Normal == construction defaults"
// held by convention; Normal now differs (resHeight 1200, shadow 1536@±160), so the preset must
// actually run. Idempotent for the fields that do match; systems exist at this point, so the
// ring/radius calls are real (and no-ops at the default ring).
applyQuality(_settings.quality)   // the saved tier (settings screen); an unknown name falls back to Normal
// Seat the truck (top-level await — main.js is a module, so everything below, including the
// render loop start, waits). resolveSpawn builds each band it needs on the network Worker before
// touching it, so the cold load is an event-loop-friendly wait rather than a synchronous block.
_spawnOverride = _menuSeat()   // FEAT-365: a menu boot seats at the menu place (null otherwise: the seed's spawn)
await _reseatTruckAtSpawn()
perfMark('init: spawn reseated')  // D-arc

// ── Collider wireframe overlay (physics-debug.js) ─────────────────────────────
// Replaced the 14 orange probe spheres (2026-08-15): those visualized the retired
// getBodyContactPoints probes; the wireframes draw the ACTUAL engine colliders.
// Backtick toggles them from debug.js's own backtick listener, under the panel's lockout (R-13).
document.addEventListener('keydown', e => {
  // FEAT-16: M toggles the 2D top-down map overlay (sim keeps running underneath).
  // Not while the stage owns the screen: the map is a world screen, and body.stage-on hides it anyway.
  if ((e.key === 'm' || e.key === 'M') && !document.body.classList.contains('stage-on')) {
    // FEAT-43's region window used to be set here, on the keypress. BUG-68 moved it INTO the map
    // (Map2D._syncRegionWindow, run on open and per frame): doing it only here meant any other way
    // of opening or re-targeting the map — mission framing is the live one — left the map's cap at
    // the free-roam 2000 m, short of a 2500 m region, so the region lock never engaged and panning
    // re-streamed around the cursor. The map now covers its own region whoever opened it.
    _toggleMap(true)
    // Freecam pointer-lock swallows the mouse for FPS look — release it so the map is
    // interactive. The canvas click handler in camera.js re-locks it on return to freecam.
    if (document.pointerLockElement) document.exitPointerLock()
  }
})

scene.add(_gridGroundPlane)   // the floor itself (mesh, shader, grid constants) lives in lab.js

// ── FEAT-31: enter / exit the testing lab ────────────────────────────────────
// Supersedes grid world (D-18/D-19, deleted 2026-07-20), which did neither half of this.
// Two halves that BOTH matter:
//   VISUAL — hide the terrain chunks AND the road ribbons, props, water and dust. Without this
//     the generated world hangs ~150 m overhead and the flat plane reads as a basement.
//     Visibility only; nothing is disposed, so returning to the world is instant.
//   WORK — stop terrain streaming and road streaming/route dispatch. The lab is where physics is
//     measured, so leaving worldgen churning in the background would put its cost inside every
//     measurement. This is the half a visibility flag can't buy.
// Physics needs no special casing: the lab sets _labActive, which every contact-query gate
// already reads (ground at y=0, normal up, no carve/prop/water). _labActive additionally
// suppresses the ramp rig, which would otherwise sit across the drag strip at the origin.
function _setWorldgenVisible (visible) {
  if (terrainSystem) terrainSystem.setChunksVisible(visible)
  if (roadMeshSystem) roadMeshSystem.setVisible(visible)
  if (propSystem) propSystem.setVisible(visible)
  if (waterRenderer) waterRenderer.group.visible = visible
  if (dustSystem) dustSystem.setVisible(visible)
  if (smokeSystem) smokeSystem.setVisible(visible)
  if (dirtSpraySystem) dirtSpraySystem.setVisible(visible)
}

// FEAT-48: engine colliders for the lab clean-room. The world's streamed terrain colliders
// must NOT exist while the lab is active — the lab sits near the world origin where real
// terrain is ~150 m high, and the chassis would spawn deep inside those heightfields (the
// engine would eject it violently). Swap: detach the terrain hook + clear its bodies on
// enter; rebuild lab ground (flat slab; the cm-scale rumble crests only matter to wheels,
// which sample labSystem.groundHeight analytically) + the ramp prism. Reverse on exit —
// re-attaching the hook re-syncs every chunk still in the map.
let _labEngineBodies = []
function _buildLabColliders () {
  const slab = physicsEngine.createBody({ type: 'static', position: { x: 0, y: -5, z: 0 }, userData: { kind: 'lab-ground' } })
  physicsEngine.addBox(slab, { x: 2000, y: 5, z: 2000 }, { friction: 0.8 })   // top face at y = 0
  _labEngineBodies.push(slab)
  if (RANGER_PARAMS.rampEnabled === false) return   // debug toggle: no ramp for wheels OR chassis
  // Ramp prism — incline face, back wall, sides (matches the analytic RAMP_TRIS the wheels use).
  const ramp = physicsEngine.createBody({ type: 'static', position: { x: 0, y: 0, z: 0 }, userData: { kind: 'lab-ramp' } })
  const tanA = Math.tan(RAMP_ANGLE)
  const yToe = RAMP_MAX_H + (RAMP_END_Z - RAMP_TOE_Z) * tanA   // toe surface Y (buried below 0)
  const corners = []
  for (const x of [-_hw, _hw]) {
    corners.push(x, yToe, RAMP_TOE_Z, x, RAMP_MAX_H, RAMP_END_Z, x, -RAMP_DEPTH, RAMP_END_Z, x, -RAMP_DEPTH, RAMP_TOE_Z)
  }
  physicsEngine.addHull(ramp, corners, { friction: 0.8 })
  _labEngineBodies.push(ramp)
}
function _destroyLabColliders () {
  for (const b of _labEngineBodies) physicsEngine.destroyBody(b)
  _labEngineBodies = []
}

function enterLab () {
  _labActive = true            // reuse every flat-world physics gate
  window.__setGameMode('lab')

  terrainSystem.setPhysicsHook(null)   // FEAT-48: stop mirroring world chunks…
  terrainPhysics.clear()               // …drop their colliders (lab is a clean room)
  roadMeshSystem?.setPhysicsHook(null)
  roadPhysics.clear()
  propSystem?.setPhysicsHook(null)
  propPhysics.clear()
  _buildLabColliders()

  // Fog is tuned for worldgen draw distances (FogExp2 ~0.006), which swallows the far end of a
  // 400 m strip and hides the 150 m skidpad entirely from any useful vantage. The lab is a clean
  // room: thin it right out and restore the player's setting on the way back.
  if (scene.fog) { _labFogDensity = scene.fog.density; scene.fog.density = 0.00035 }
  _syncFogEdge()   // _labActive: no edge, no content dissolve, no far ring (PERF-59)

  if (terrainSystem) terrainSystem.setEnabled(false)   // stop streaming, not just drawing
  _setWorldgenVisible(false)
  _gridGroundPlane.visible = true
  rampMesh.visible = RANGER_PARAMS.rampEnabled !== false   // D-19 jump rig, kept as a lab feature

  const pmLab = document.getElementById('pm-lab')
  if (pmLab) pmLab.textContent = 'exit testing lab'

  labSystem.enter()
  // Staging the truck on the strip sets _spawnOverride, which would otherwise eat a spawn point
  // the player had set with Shift+R — and leaving the lab would re-seat them at the LAB's
  // coordinates out in the real world. Save it going in, restore it coming out.
  _labSavedSpawn = _spawnOverride
  const pose = labSystem.spawnPose()
  teleportToGround(pose.x, pose.z, pose.heading, 0.5)
  _hidePauseMenu()
  _renderLabUI()
}

function exitLab () {
  _labActive = false
  _clearBarrelCube()
  window.__setGameMode('freeroam')

  _destroyLabColliders()                          // FEAT-48: lab slab + ramp out…
  terrainSystem.setPhysicsHook(terrainPhysics)    // …world chunk colliders back (re-syncs kept chunks)
  roadMeshSystem?.setPhysicsHook(roadPhysics)     // …and the standing road tiles
  propSystem?.setPhysicsHook(propPhysics)         // …and the prop colliders

  if (scene.fog && _labFogDensity != null) { scene.fog.density = _labFogDensity; _labFogDensity = null }
  _syncFogEdge()

  const pmLab = document.getElementById('pm-lab')
  if (pmLab) pmLab.textContent = 'testing lab'

  labSystem.exit()
  _gridGroundPlane.visible = false
  rampMesh.visible = false
  if (terrainSystem) terrainSystem.setEnabled(true)
  _setWorldgenVisible(true)

  _spawnOverride = _labSavedSpawn   // null ⇒ _reseatTruckAtSpawn resolves the canonical seed spawn
  _labSavedSpawn = null
  void _reseatTruckAtSpawn()
  _hidePauseMenu()
  _renderLabUI()
}

// ── Barrel cube: the lab's crash toy ─────────────────────────────────────────────────────
// A block of upright drums on the lab slab with the truck 400 ft back from its face, pointed at it —
// floor it and watch the cube come apart. Its size (src/debris.js BARREL_CUBE_SIDE / _LAYERS) is
// set well under the measured 60 fps ceiling — see the comment there.
// Behind the lab spawn (−X) on open slab: the truck drives toward −X, so the wreckage flies away
// from the strip, the ramp and the pads. Each drum is a PINNED debris body (outside DEBRIS_CAP);
// this block owns them, and leaving the lab removes them. (Its constants sit up by the main menu:
// the menu is live while the module body is still building the world, and lists the cube's size.)
function _buildBarrelCube (side = BARREL_CUBE_SIDE, count = side * side * BARREL_CUBE_LAYERS) {
  _clearBarrelCube()
  const layout = cubeLayout(count, side)
  const bodies = debrisSystem.spawnStack('barrel', { x: BARREL_CUBE_X, y: 0, z: BARREL_CUBE_Z }, layout, true)
  _barrelCube = { bodies, side, count }
  const nearFace = BARREL_CUBE_X + Math.max(...layout.map(p => p.x)) + STACK_RADIUS
  _buildKick(nearFace + KICK_GAP, BARREL_CUBE_Z)
  teleportToGround(nearFace + BARREL_CUBE_RUNUP, BARREL_CUBE_Z, Math.PI / 2, 0.5)   // heading π/2 faces −X
  labSystem.status = `barrel cube: ${bodies.length} drums dead ahead \u2014 floor it \u00b7 R stacks a fresh one`
}

function _clearBarrelCube () {
  if (_barrelCube) debrisSystem.remove(_barrelCube.bodies)
  _barrelCube = null
  if (_kick) {
    physicsEngine.destroyBody(_kick.body)
    scene.remove(_kick.mesh)
    _kick.mesh.geometry.dispose(); _kick.mesh.material.dispose()
    _kick = null
  }
}

// The kick ramp (owner, 2026-10-14): a small 7° wedge across the run-up, its lip 11.3 m short of the
// cube, so the truck arrives airborne and nose-high. ONE corner list is the wheels' analytic
// triangles, the engine hull (chassis and drums) and the mesh — MESH == PHYSICS by construction.
// The incline runs on under the slab (KICK_UNDERRUN), as the lab ramp's does, so a tire meets a
// face rather than the toe's edge.
const KICK_ANGLE    = 7 * Math.PI / 180
const KICK_LEN      = 6                 // m of incline above the slab → lip 0.74 m
const KICK_UNDERRUN = 0.5               // m of incline buried below it
const KICK_HALF_W   = 3                 // m — 6 m wide, the lab ramp's width
const KICK_GAP      = 11.3              // m (~37 ft) — lip to the cube's near face

/** Build the kick ramp with its lip at xLip, centered on z, rising toward −X (the run-up's direction). */
function _buildKick (xLip, z) {
  const tan = Math.tan(KICK_ANGLE), h = KICK_LEN * tan, y0 = -KICK_UNDERRUN * tan
  const x0 = xLip + KICK_LEN + KICK_UNDERRUN, zL = z - KICK_HALF_W, zR = z + KICK_HALF_W
  const TL = [x0, y0, zL], TR = [x0, y0, zR], LL = [xLip, h, zL], LR = [xLip, h, zR]
  const BL = [xLip, y0, zL], BR = [xLip, y0, zR]
  // Wound outward: incline (up, toward the toe), lip wall (−X), sides (∓Z). The base is under the slab.
  const tris = [[TL, LR, TR], [TL, LL, LR], [LL, BR, LR], [LL, BL, BR], [TL, BL, LL], [TR, LR, BR]]
  const body = physicsEngine.createBody({ type: 'static', position: { x: 0, y: 0, z: 0 }, userData: { kind: 'lab-ramp' } })
  physicsEngine.addHull(body, [TL, TR, LL, LR, BL, BR].flat(), { friction: 0.8 })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(2), 3))
  geo.computeVertexNormals()      // non-indexed ⇒ one normal per face: faceted, per the art style
  const mesh = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({ color: 0x8a5030 }))   // the lab ramp's
  mesh.receiveShadow = true
  scene.add(mesh)
  _kick = { body, mesh, tris }
}

/** Main-menu entry (the scenario list): into the lab, cube up, truck seated at the run-up. */
async function _startBarrelCube () {
  _hideMainMenu()
  _enterStageLoad('stacking barrels\u2026')
  await _worldReady
  _exitStageLoad()
  _exitScenario()
  if (missionSystem?.isActive()) missionSystem.exit()
  if (storySystem.isActive()) storySystem.exit()
  if (!_labActive) enterLab()
  _buildBarrelCube()
}

// ── Pause-menu helpers ────────────────────────────────────────────────────────
function _showPauseMenu () {
  const el = document.getElementById('pause-menu')
  if (el) el.style.display = 'flex'
  // FEAT-61: a menu you cannot point at is not a menu. Drop the aim and hand the pointer back —
  // pausing mid-throw is exactly when a player is holding F, and the lock would leave them with no
  // cursor in front of a wall of buttons.
  setAimMode(false)
  if (document.pointerLockElement) document.exitPointerLock()
  const rt = document.getElementById('aim-reticle')
  if (rt) rt.style.display = 'none'
  // FEAT-43: the pm-story slot is context-aware — it enters story mode from free roam, and offers
  // the way OUT ("free roam") while story mode is active.
  const storyBtn = document.getElementById('pm-story')
  if (storyBtn) storyBtn.textContent = storySystem.isActive() ? 'free roam' : 'story mode'
  // FEAT-41: the world code, so a random world can be shared and replayed.
  const codeEl = document.getElementById('pm-code')
  if (codeEl) codeEl.textContent = `world ${formatWorldCode(_seedString, activeWorld())}` + (storySystem.isActive() && !_paperScenario ? ` · ${_difficultyOf(activeWorld(), _runRules) ?? 'custom'}` : '')   // FEAT-296: a name, never the rows (they widened the box; the summary lists them)
  // FEAT-62: restart only means something inside a scenario.
  const restartBtn = document.getElementById('pm-restart')
  if (restartBtn) restartBtn.style.display = scenarioSystem.isActive() || _paperScenario ? '' : 'none'
  if (storyBtn) storyBtn.style.display = _paperScenario ? 'none' : ''   // FEAT-62: out of a scenario is the main menu
  // FEAT-42: save & exit is a story-run button, grayed out with its reason while the run can't save.
  // FEAT-146: an ended run (the crash's beat before its card) has nothing left to save or throw in.
  const live = storySystem.isActive() && !storySystem.isEntering() && !_runEnded && !_paperScenario   // FEAT-62: nothing to save or throw in
  const towel = document.getElementById('pm-towel')
  if (towel) towel.style.display = live ? '' : 'none'
  _syncPauseSave(live)
  _pauseOpen = true
}

/** Save & exit's state. Called when the menu opens AND every frame it is open, so parking with the
 *  menu up enables it at once (owner, 2026-10-30) instead of after a close and reopen. */
function _syncPauseSave (live = storySystem.isActive() && !storySystem.isEntering() && !_runEnded && !_paperScenario) {
  const saveBtn = document.getElementById('pm-save')
  if (!saveBtn) return
  if (live) hintFire('saveExit')   // FEAT-395: the first pause of a run that can save (DEC-701: the line says the rule)
  const why = live ? _saveExitBlock() : null
  saveBtn.style.display = live ? '' : 'none'
  saveBtn.disabled = !!why
  const whyEl = document.getElementById('pm-save-why')
  _hudHtml(whyEl, why === PARK_TO_SAVE ? `park ${keycap('Space', 'RB')} to save` : _esc(why ?? ''))   // DEC-873: RB is the handbrake on this menu, in every layout
  // FEAT-270 / DEC-411 (owner, 2026-11-17): a story run has no "main menu" button at all. The way out is save & exit,
  // which needs the truck parked; a moving truck leaves by "give up" (pm-towel, FEAT-146). Free roam keeps main menu.
  const menuBtn = document.getElementById('pm-menu')
  if (menuBtn) menuBtn.style.display = live ? 'none' : ''
  // The ways out of a run to free roam / the lab are dev features (owner, 2026-10-30): in story mode they
  // show only while the debug panel is open (backtick), and follow the toggle live. Free roam keeps them.
  const dev = _gui.domElement.style.display !== 'none'
  for (const id of ['pm-story', 'pm-lab']) {
    const b = document.getElementById(id)
    if (b) b.style.display = storySystem.isActive() && !dev ? 'none' : ''
  }
  // BUG-295 (owner, 2026-12-02): free roam's pause menu has no "story mode" row — story starts from new game. The lab and a scenario keep it
  // (it is their way to the setup page).
  const freeRoam = !storySystem.isActive() && !_labActive && !scenarioSystem.isActive() && !_paperScenario
  const storyRow = document.getElementById('pm-story')
  if (storyRow && freeRoam) storyRow.style.display = 'none'
}

function _hidePauseMenu () {
  const el = document.getElementById('pause-menu')
  if (el) { el.style.display = 'none'; el.classList.remove('settings') }
  _pauseOpen = false
  document.getElementById('towel-card').style.display = 'none'
}

// ── FEAT-62: scenarios ────────────────────────────────────────────────────────────────────────────
// An authored run on a pinned seed: seat the truck at the scenario's spawn, stand light columns at
// the start (white), the gates (cyan) and the finish (red), and hand the rules to ScenarioSystem
// (src/scenario.js). It runs in the ordinary free-roam world — no region, no day clock, no wallet —
// with teleport off (isTeleportEnabled) and the debug panel locked out, so a time is comparable.
//
// While a scenario is live the pause menu really PAUSES (the sim is held, so the clock stops), and
// R restarts the run rather than just re-seating the truck. The finish card and the run HUD reuse
// the mission panel's chrome and the Quick Job's #mission-hud readout.
const scenarioSystem = new ScenarioSystem({
  getCar: () => vehicleState.position,
  leaderboard: scenarioLeaderboard,
  onChange: () => { _syncScenarioColumns(); _renderScenarioUI() },
})

// The light columns: the POI curtain material (_ringMat — vertical alpha ramp, lit, no
// depth write) on a thin open cylinder, one each side of the road. Tall enough to read over a crest
// from a few hundred meters; sunk so a slope can never open a gap under one.
const _scnColMat = {
  start:  _ringMat(0xffffff, 0.55),
  gate:   _ringMat(0x2fe6ff, 0.55),
  finish: _ringMat(0xff3030, 0.6),
}
// FEAT-363 (DEC-645, owner 2026-12-06: "We need GPS that guides you to the next marker"): while a run is live the GPS (the
// chevrons and the map line a job uses) guides from the truck to scenarioSystem.nextGate(), re-planned as each line is
// passed. Nothing new: the waypoint's one-stop planner (_planFromTruck) and its stray re-plan (_tutLeg). Every gate
// scenario, circuit or trial (a paper round has its own guide). noRing: the gate's light columns are its mark.
let _scnLeg = null   // { gate, door, route }: the line to the gate nextGate() names
/** DEC-648 (owner 2026-12-06: "lets get the chevrons to go through the next 2 gates so you arent left without them
 *  momentarily"): truck → next gate → the one after, as ONE route, so crossing the first never leaves the chevrons bare. */
function _scnPlan () {
  const [g1, g2] = scenarioSystem.nextGates(2)
  const o1 = g1 && roadOrigin(roadSystem, g1), o2 = g2 && roadOrigin(roadSystem, g2)
  const r1 = o1 && _planFromTruck({ ...o1, id: 'scenario-gate' })
  if (!r1?.segments?.length) return null
  const r2 = o2 && _planFromTruck({ ...o2, id: 'scenario-gate' }, o1)
  return { ...(r2?.segments?.length ? joinLegs([r1, r2]) : r1), noRing: true }
}
function _scnGuide () {
  const gate = scenarioSystem.nextGate()
  if (gate !== _scnLeg?.gate || (gate && !_scnLeg.route)) {   // a failed plan (truck off every road) retries next frame
    const o = gate && roadOrigin(roadSystem, gate)
    _scnLeg = gate && { gate, door: o && { ...o, id: 'scenario-gate' }, route: o ? _scnPlan() : null }
  }
  return _scnLeg?.route ?? null
}
/** The map's pin and line for the next gate (the tutorial leg's shape, fixed: no waypoint to clear). */
function _scnMapLeg () {
  const r = _tutLine(_scnGuide())
  return r && { x: _scnLeg.gate.x, z: _scnLeg.gate.z, poly: r.poly ?? null, fixed: true }
}
initScenarioView({ scenarioSystem, scenarioLeaderboard, paperRouteSystem, scene, _scnColMat, _groundSampleY, getRoadSystem: () => roadSystem, getPaperScenario: () => _paperScenario, getPaperSizeIdx: () => _paperSizeIdx })   // QUAL-38 step 6: after everything it receives exists
function _nextFrame () { return new Promise(res => requestAnimationFrame(() => res())) }

/** One-click entry from the main menu: build/keep the seed, seat at the crest, count down. `opts` = a circuit's
 *  { laps, reverse } (FEAT-363); a reversed circuit seats on its own grid, `spawnReverse`. */
async function _startScenario (def, opts = {}) {
  const sp = opts.reverse && def.kind === 'circuit' ? def.spawnReverse : def.spawn
  _enterStageLoad(`loading ${def.name}\u2026`)
  await _worldReady
  // FEAT-366: the options page's box (timed scenarios used to drive whatever was fitted). After the await (BUG-231): the
  // button is live while main.js is still evaluating, and `_runGearbox` is declared far below, so touching it before the
  // world is ready threw in its temporal dead zone and the click did nothing.
  _fitGearbox(_settings.gearbox)
  _runGearbox = _settings.gearbox
  if (scenarioSystem.isActive()) _exitScenario()
  if (missionSystem?.isActive()) missionSystem.exit()
  if (storySystem.isActive()) storySystem.exit()
  if (_labActive) exitLab()
  window.__setGameMode('scenario')
  setDebugLockout(true)
  try {
    applyWorld(WORLD_PRESETS.classic)   // FEAT-41: a scenario is authored on (and timed against) Classic
    if (!_isWorldLoaded(def.seed)) await applyWorldSeed(def.seed)
    if (def.storyRoads) await _holdStoryRoads()
    // AFTER the reseed: applyWorldSeed clears the override, and the rebuild's own reseat runs first.
    _spawnOverride = { align: true, x: sp.x, z: sp.z, heading: sp.heading, drop: 0 }
    await _seatOnStreamedGround()
  } finally {
    _exitStageLoad()
  }
  _buildScenarioColumns(def)
  scenarioSystem.enter(def, opts)
}

/**
 * Seat at the spawn override, behind the stage. The first seat may probe bare terrain — nothing is
 * streamed there yet, and the raw terrain at the crest stands ~4.7 m above the road cut, so the
 * truck would drop onto it. The loop keeps streaming around the truck while the sim is held, so
 * wait until BOTH the road is under the spawn and the ground ring has settled, then seat again on
 * the real road surface. Both, because they arrive separately: the network is built off-thread
 * (PERF-30) and the ring can report settled ~0.3 s after a 1.5 km jump, well before the road lands
 * (measured on the far restart, 2026-10-02). A few frames first so the ring has noticed the move.
 */
async function _seatOnStreamedGround () {
  await _reseatTruckAtSpawn()
  const o = _spawnOverride
  for (let i = 0; i < 10; i++) await _nextFrame()
  const t0 = performance.now()
  const ready = () => (!terrainSystem || terrainSystem.isRingSettled())
    && (!o || roadSystem?.sampleRoadTopY(o.x, o.z) != null)
  while (!ready() && performance.now() - t0 < 20000) await _nextFrame()
  await _reseatTruckAtSpawn()
}

// Beyond this the crest has streamed out from under the truck and a restart needs the staged load;
// inside it the road at the spawn is still live and the restart is instant. Well inside the 320 m
// play window, so "still streamed" is not a guess.
const SCENARIO_QUICK_RESTART_M = 150
let _scenarioRestarting = false

/** Pause-menu restart, the finish card's restart, and R while a scenario is live. */
async function _restartScenario () {
  if (!scenarioSystem.isActive() || _scenarioRestarting) return
  _hidePauseMenu()
  const sp = scenarioSystem.spawn
  const far = Math.hypot(vehicleState.position.x - sp.x, vehicleState.position.z - sp.z) > SCENARIO_QUICK_RESTART_M
  if (far) {
    _scenarioRestarting = true
    _enterStageLoad(`back to the top of ${scenarioSystem.def.name}\u2026`)
    try { await _seatOnStreamedGround() } finally { _exitStageLoad(); _scenarioRestarting = false }
  } else {
    void _reseatTruckAtSpawn()   // the override IS the scenario spawn; a non-story reseat is a fresh truck
  }
  scenarioSystem.restart()
}

/**
 * FEAT-381: a `storyRoads` trial is on the final mission's boss road, which only story mode builds. Build it as story
 * go-live does, from the seed: the region network at the seed's spawn (pumpRegionWarm's worker build), then the boss
 * world with no POIs, so roads only: no camp, slides, barricade or signs (owner, DEC-670: a slower load is fine).
 */
async function _holdStoryRoads () {
  const { position: c } = await resolveSpawn(worldSeed, RANGER_PARAMS)   // the region centre (story's spawnCentre)
  _scnRoadsHeld = { x: c.x, z: c.z, r: Infinity }
  _regionRoadR = REGION_WARM_RADIUS_M
  roadSystem.setRadius(REGION_WARM_RADIUS_M)
  if (netClient) await netClient.buildNow('play', c.x, c.z, REGION_WARM_RADIUS_M)
  else roadSystem.update(c)
  const { mainNodes } = validateArea(roadSystem, c, discArea(REGION_RADIUS_M, REGION_MARGIN), RANGER_PARAMS)   // so it opens the exit story mode opens
  if (!_bossRoads(c, REGION_RADIUS_M, null, mainNodes)?.boss) console.warn('[FEAT-381] no boss road for this seed')
}

/** Leave the scenario. Does not reseat — whatever comes next (menu, story, lab) seats the truck. */
function _exitScenario () {
  if (_scnRoadsHeld) {   // FEAT-381: hand play its window back (story's releaseRegion)
    _scnRoadsHeld = null
    _regionRoadR = 0
    roadSystem.setRadius(320)
    roadSystem.update(roadStreamCenter())
  }
  if (!scenarioSystem.isActive()) return
  scenarioSystem.exit()
  _clearScenarioColumns()
  _spawnOverride = null
  setDebugLockout(false)
  window.__setGameMode('freeroam')
}

// ── FEAT-62: the paper-route scenario ───────────────────────────────────────────────────────────
// Larry's round on a curated world, one click from the main menu (owner, 2026-11-06: start at Larry's, the paper
// controls only, every rung open, story par). A paper round needs the story region — Larry, the customers and the
// planner exist nowhere else — so this IS a story entry, under _paperScenario: _startStory skips clearRun,
// _autosave writes nothing, _endRun shows this card instead of discarding the save, the seed never re-rolls, and
// the opening, Larry's welcome and the camp tutorial stay quiet. The player's own run is untouched throughout
// (cdp-smoke resumes it after a scenario with a crash in it).
let _paperSizeIdx = 0   // the rung the scenario re-opens on: the owner's rated 4 first, then whatever was last driven

function _startPaperScenario (def) {
  // BUG-231: this button is live while main.js is still evaluating (the menu is wired early, see _worldReady), where
  // `_paperSizeIdx` below is still in its temporal dead zone. So touch no later binding here: the rung resets in
  // _startStory, after its `await _worldReady`, like every other menu entry's state.
  void _startStory(def.seed, WORLD_PRESETS.classic, _settings.gearbox, null, 0, def)
}

/** Seat at Larry's and put his round on offer (go-live, and every restart). */
function _openPaperScenario () {
  setDebugLockout(true)
  const larry = _larry()
  if (!larry) { console.warn('[scenario] no Larry on this world'); return }
  paperRouteSystem.open(larry, null, _paperSizeIdx)
}

/** Restart: the same rung, a fresh truck at Larry's. The briefing has played this entry, so it stays quiet. */
function _restartPaperScenario () {
  _hidePauseMenu()
  document.getElementById('scenario-panel').style.display = 'none'
  renderer.domElement.style.filter = ''
  if (paperRouteSystem.state !== 'idle') _paperSizeIdx = paperRouteSystem.run?.sizeIdx ?? paperRouteSystem.sizeIdx ?? _paperSizeIdx
  paperRouteSystem.abort()
  _clearThrownRolls()
  damageModel.fatalImpact = null
  damageModel.setAll(1)
  damageModel.publish(RANGER_PARAMS)
  vehicleState.fuel = makeFuelState(RANGER_PARAMS, RANGER_PARAMS.fuelStartFrac)
  _seatAt(_larry())
  _openPaperScenario()
}

/** A run-ender inside the scenario (a fatal crash, a dead truck, the towel): no time, restart or leave. */
function _paperScenarioOver (kind) {
  damageModel.fatalImpact = null   // the frame loop would call this again every step
  if (paperRouteSystem.isCarrying()) paperRouteSystem.abort()
  if (kind === 'crash') renderer.domElement.style.filter = 'grayscale(1)'
  _renderPaperScenarioCard({ over: RUN_END_TITLE[kind] ?? 'run over' })
}

// ── Story Mode (FEAT-43) — sandboxed gamemode ─────────────────────────────────────────────
// StorySystem owns the whole story-mode lifecycle (src/story.js). main.js only supplies the `deps`
// adapter so story.js stays free of engine imports; the region radius is story.js's own constant.
//
// The mode's defining behavior is the ROUTING FREEZE: behind the entry loading screen the play
// RoadSystem is widened to the whole region, every connection in it is warmed on the road Worker,
// the network is registered once at that wide radius, and thereafter the frame loop makes NO
// roadSystem.update() calls at all (see isRoutingFrozen() at the call site in
// loop()). Terrain/props/water/ribbons keep streaming around the player and build against that
// frozen network — freezing THEM would pin ~1.4 GB of chunk meshes. See story.js's header.
const _storyWarmCenter = new THREE.Vector3()   // scratch for the region warm/release calls below
let _regionNetBuild = null   // PERF-30: { key, done } — the one in-flight story-region worker build
const storySystem = new StorySystem({
  setGameMode: (m) => window.__setGameMode(m),
  isWorldLoaded: (seedStr) => _isWorldLoaded(seedStr),
  applySeed: (v) => applyWorldSeed(v),     // resolves true when the rebuild + reseat have settled, false if they threw
  reseat: () => _reseatTruckAtSpawn(),     // resolves when the truck is seated at the spawn
  // BUG-152: the region center is the SEED's spawn — resolveSpawn's own point, memoized (a hit right after the settle),
  // pure in the seed (test/world-determinism.mjs link 1) and the same point every headless story gate centers on
  // (spawnDecision). Not the truck: the seat lifts it ≤ 14 cm off along the slope normal, and a failed seat left it at
  // the menu world's spawn, a few hundred meters away.
  // Queued behind the in-flight seat: _rebuildFullNow has no await before its reseat, so the seat is on _reseatChain
  // 150 ms after applySeed. Story's slow-settle fallback calls this mid-settle; it then waits for the seat and hits the
  // memo, rather than running a second resolveSpawn across the seat's setRadius/buildNow (or on the old seed's roads).
  spawnCentre: () => {
    const at = () => resolveSpawn(worldSeed, RANGER_PARAMS)
    return _reseatChain.then(at, at).then(({ position: p }) => ({ x: p.x, z: p.z }))
  },
  // THE SEED DECIDES WHERE THE WORLD IS, AND NOTHING ELSE (owner, 2026-08-11). A free-roam teleport
  // leaves a spawn override behind, and _reseatTruckAtSpawnInner honors it ahead of resolveSpawn —
  // so without this, entering story mode seats the truck wherever you last teleported and the region
  // centre (and therefore every POI) follows the player instead of the seed. See _spawnOverride.
  clearSpawnOverride: () => { _spawnOverride = null },
  setDebugLockout: (locked) => setDebugLockout(locked && !_DEBUG_MODE),   // DEC-045: ?debug=1 keeps a story run's panel
  // BUG-56 workstream C: is the seed the player typed actually playable on the parameters that are
  // loaded? story.js owns WHEN (after the region warm — you have to route it to know) and WHAT TO DO
  // (the disclaimer); main.js owns the road system, so it answers. The check itself is
  // src/world-validate.js, the SAME routine test/play-area.mjs gates on, so the game and the gate
  // cannot drift apart on what "broken" means.
  // BUG-85: pieces are cut at the PLANNERS' wall (radius less REGION_MARGIN) — see world-validate.js
  // THE STRICT CUT — so report.mainNodes is exactly the piece the planners can route on.
  validateRegion: (centre, radius) => validateArea(roadSystem, centre, discArea(radius, REGION_MARGIN), RANGER_PARAMS),
  // BUG-100 (owner, 2026-11-01): a refused seed re-rolls, typed or random, up to
  // SEED_REROLLS times; only then does the refusal card show. A resume never re-rolls — that would
  // throw the saved run away — so it gets the card at once.
  onSeedRejected: (seed, report) => {
    if (!_pendingResume && !_paperScenario && _seedRerolls < SEED_REROLLS) {
      console.info(`[story] seed "${seed}" refused (${unplayableReason(report)}) — re-roll ${_seedRerolls + 1}/${SEED_REROLLS}`)
      // BUG-226 (DEC-459): DERIVED from the refused seed, so a shared typed seed shares its replacement; the card names the swap
      const to = rerollSeed(seed)
      _seedSwap = { from: _seedSwap?.from ?? seed, to }
      void _startStory(to, _runWorld, _runGearbox, null, _seedRerolls + 1)
      return
    }
    _showSeedModal(report, seed)
  },
  hidePauseMenu: () => _hidePauseMenu(),
  // R-12: Quick Job is the unpaid calibration rig (mission.js PAID_JOB_DO_OVERS); a polished alpha
  // should not show a dev button in the corner of every run. It still appears whenever the debug
  // panel is open (backtick), which is where its users are. R-11: the moment the stage drops is the
  // first moment the player can read anything — the run's opening cards play here, once per run.
  setQuickJobVisible: (visible) => {
    _quickJobWanted = visible && !_paperScenario
    _syncQuickJob()
    if (visible && _paperScenario) _openPaperScenario()   // FEAT-62: straight to Larry's round — no opening, no run intro
    else if (visible) { if (!_playOpening()) dialogueSystem.play(DLG.runIntro, _runIntro()); _renderDialogue() }   // FEAT-147
    if (visible && _resumeHold) document.getElementById('resume-card').style.display = 'flex'   // FEAT-42 (see _restoreRun)
  },
  // FEAT-41: the entry load is now WATCHED, not waited out behind a black panel. This is the one
  // signal that covers every story entry (main menu, pause button, a rejected-seed retry), so the
  // stage is raised and dropped from here rather than at each call site.
  isGroundReady: () => (!terrainSystem || terrainSystem.isRingSettled()) && _shadersWarm(),
  loadProgress: () => _loadProgress(),
  setLoading: (visible, text) => { if (visible) _enterStageLoad(text, true); else _exitStageLoad() },
  getVehiclePosition: () => ({ x: vehicleState.position.x, z: vehicleState.position.z }),
  isMissionActive: () => !!missionSystem?.isActive(),
  onStoryRoad: (x, z) => _onBossRoads(x, z),   // FEAT-326 PROTOTYPE: the wall leaves the boss world's roads alone
  /**
   * One step of the region routing warm. Widens the play RoadSystem to the region radius and pumps
   * warmBandComplete(), which dispatches every un-cached connection in the band to the road Worker
   * and returns true only when nothing is outstanding.
   * The play network is the only network there is — the private planner instance this pump used
   * to mirror was deleted when missions moved onto the play band — and it is the one the frame
   * loop is about to stop updating.
   *
   * On the final step it registers the whole region ONCE at the wide radius (roadSystem.update):
   * that runs the crossing cull at the wide radius, which post-BUG-25 is a pure fn of (seed,
   * params, region) and a safe superset of the 320 m window — the invariance gates prove it.
   * Only after that has run is it safe for story.js to set the freeze.
   * @returns {boolean} true ⇒ every region route is cached AND the network is registered
   */
  pumpRegionWarm: (center, radius) => {
    if (!roadSystem) return true
    _regionRoadR = radius
    _storyWarmCenter.set(center.x, 0, center.z)
    // PERF-30: ONE off-thread region build replaces the route pre-warm + the synchronous
    // region-wide plan/register that froze the loading screen for the whole plan-layer cost.
    // story.js keeps pumping this until it returns true; the screen animates the whole while.
    // A stale reply (seed/params changed mid-entry) resets the state so the next pump re-issues.
    if (netClient) {
      const key = `${center.x}:${center.z}:${radius}`
      if (_regionNetBuild && _regionNetBuild.key === key && _regionNetBuild.done) {
        _regionNetBuild = null
        terrainSystem?.recarveInPlace()   // same live-ring re-bake as the sync path below
        _reseatOnRegionGround()
        return true
      }
      if (!_regionNetBuild || _regionNetBuild.key !== key) {
        const st = { key, done: false }
        _regionNetBuild = st
        roadSystem.setRadius(radius)
        netClient.buildNow('play', center.x, center.z, radius).then((ok) => {
          if (_regionNetBuild === st) { if (ok) st.done = true; else _regionNetBuild = null }
          storySystem.pumpWarmNow()   // PERF-27: seen next frame, not up to 250 ms later
        })
      }
      return false
    }
    roadSystem.setRadius(radius)
    if (!roadSystem.warmBandComplete(_storyWarmCenter)) return false
    roadSystem.update(_storyWarmCenter)   // register + cull the whole region, once
    // ORDER MATTERS (same rule as debouncedRebuildFull): terrain bakes its carve tables at
    // chunk-request time, so any chunk built while the region was still warming carries the carve
    // of the OLD 320 m network. Re-bake the live ring against the now-registered region — ~25
    // chunks behind the loading screen, and it removes a whole class of "the road is drawn but not
    // carved" seams near the spawn. IN PLACE: the seed did not change, so the raw heights, meshes and
    // colliders all stay; disposing them left the truck on no ground for the whole refill.
    terrainSystem?.recarveInPlace()
    _reseatOnRegionGround()
    return true
  },
  /**
   * FEAT-46: the region is routed and about to be handed over — place the POIs, hand their pads to
   * the carve, and re-bake. The re-bake is required, not belt-and-braces: pumpRegionWarm already
   * rebuilt the live ring against the registered network, but that ran BEFORE the pads existed, so
   * without this second pass the cubes stand on unflattened hillside until the player drives far
   * enough to evict and re-stream those chunks. Both passes are behind the loading screen.
   */
  onRegionLive: (center, radius) => {
    if (!center) return
    // FEAT-342: the job block's LAYOUT and body.story-run (the CSS's "a story run is live": the run HUD, the camp and tow rows) are a
    // story run's (scenarios too); the paper look is the base CSS, on always (DEC-637, index.html). Both off in onRegionExit.
    document.body.classList.add('story-run'); _mountRoamerHud(true)
    // FEAT-47: the run's clock opens at dayStartHour and takes over the sky — FEAT-170: a NEW run's at the
    // opening's 7:30 pm on day 0 (a resume puts its own clock back below).
    if (_paperScenario) daySystem.start(1, DAY_PARAMS.dayStartHour)   // FEAT-62: a working morning, no opening
    else daySystem.start(OPENING_START.day, OPENING_START.hour)
    _eveningGuide = undefined
    _snackCampDoor = null   // FEAT-184: the morning snack's camping area is the region's
    _waypoint = null   // FEAT-211: a waypoint is the run's (a resume puts its own back in _restoreRun)
    _midnightDay = 0    // FEAT-148: a new run's day 1 is no midnight
    daySystem.setBlinksEnabled(true)   // SM-INV-12: blinks/dozes exist only inside a live story region
    economySystem.start()            // FEAT-53: fresh run, empty wallet, zero deeds
    inventorySystem.start()          // FEAT-122: items die with the run (SM-INV-8/9)
    _clearGround()                   // FEAT-143: …and so do the ones on the ground
    restoreWorldItems(null)
    // …and a fresh truck. Entry flips the mode to 'story' BEFORE it reseats, so the seat's
    // free-roam damage wipe (_reseatTruckAtSpawnInner) is skipped and a truck broken in free roam
    // drove straight into the new run. Per-run state (SM-INV-8): the run starts here, so does the truck.
    damageModel.setAll(1)
    partsSystem.start()              // SM-3: stock parts, new…
    rollJalopy({ parts: partsSystem, damage: damageModel, inventory: inventorySystem }, (Math.random() * 2 ** 32) >>> 0)   // …then this run's jalopy (SM-INV-7)
    if (_paperScenario) _topUpLunches()   // FEAT-173: mom's three packed lunches; a run on the firing gets them from her (DEC-422)
    startShelves((Math.random() * 2 ** 32) >>> 0)   // FEAT-137: every auto shop's shelf, this run's rolls
    damageModel.publish(RANGER_PARAMS)
    damageScreen.clearAlert()        // BUG-184: after the roll — the last truck's unread alert is not this one's, nor is its wear
    vehicleState.fuel = makeFuelState(RANGER_PARAMS, RANGER_PARAMS.fuelStartFrac)   // FEAT-50: "some gas in it"
    dialogueSystem.start()           // FEAT-61: a new run hears every briefing again
    _resetRunLocals()                // FEAT-217: nothing of the last run's tutorial, pump or camera
    resetPaperRun()                  // …and starts back on Larry's four-house route (SM-INV-12)
    paperRouteSystem.abort()
    _renderDialogue()
    _renderPaperUI()
    // BUG-85: only the main piece hosts POIs and customers — stranded pieces get none.
    const mainNodes = storySystem.region()?.nodes ?? null
    poiSystem.build(center, radius, mainNodes)
    // FEAT-326 slice 4 PROTOTYPE: the boss world, from the seed (never saved); moves the camp, before the houses' pads. Slice 10:
    // a fresh run on a seed with no boss road is refused (story.js _goLive → onSeedRejected re-rolls, as for a condemned road);
    // a resume or the tutorial keeps today's answer, the mission marked done.
    if (!_buildBossWorld(center, radius) && !_pendingResume && !_paperScenario) { console.info('[FEAT-326] no boss road — the seed is refused'); return false }
    // FEAT-423: gravel and dirt roads, once the places are down (their roads stay paved) and before anything is priced or signed.
    { const m = markRoadSurfaces({ road: roadSystem, pois: poiSystem.list(), center, radius }); console.info(`[FEAT-423] ${m.marked.length} loose roads, ${(m.share * 100).toFixed(1)} % of the region`) }
    // FEAT-61: AFTER build() — mom is a newspaper customer, and she is a roster POI, so the roster
    // has to exist before customers() can be asked who receives a paper. FEAT-295: it adds the route houses' pads to
    // the roster's, so the re-bake below (storyPadReach) carves both.
    poiSystem.buildHouses(center, radius, mainNodes)
    // FEAT-67: the mission board — AFTER build() (it reads the roster) and AFTER daySystem.start()
    // (it starts on the run's clock). A new run, a new board: nothing survives from the last one.
    offerBoard = new OfferBoard({
      seed: worldSeed, pois: poiSystem.list(), nowH: daySystem.clockH(),
      region: economySystem.terms().region,   // FEAT-114: which rank row a bonus gate must be reachable on
    })
    for (const q of poiSystem.list()) standPeople(q, whoAt(q, offerBoard.people(q.id)))   // DEC-836: the names are the board's, so after it
    _boardLog = logBoard(offerBoard, daySystem.clockH())   // FEAT-42: the board's history, for the run save
    rockslides.lines = storySlideLines(worldSeed, offerBoard.lines().map(l => l.id))   // DEC-425: which lines get a slide (from the seed)
    rockslides.fired = new Set()
    // ORDER MATTERS: the roster decides where mom lives, and camping is handed that answer.
    // Mom's house is a POI with a building on it, not a camp — you can sleep there, and sleeping
    // there reuses the camp module's sleep path, which is the whole of the relationship (FEAT-60).
    { const mom = poiSystem.list().find(q => q.type === 'momsHouse'); campSystem.build(center, radius, mom?.park ? dropZoneWorld(mom, mom.park) : null) }   // FEAT-318: her parking spot
    // FEAT-299: then the zones grow along the planners' roads, and FEAT-164 adds zones until no road is more
    // than campReachM from one.
    campSystem.growAreas(mainNodes, p => Math.hypot(p.x - center.x, p.z - center.z) <= radius - REGION_MARGIN)
    // FEAT-72 (DEC-501): AFTER the POIs and houses (a sign keeps out of their lots). Behind the loading screen: ~1.5–3 s a region.
    _roadSigns = placeRoadSigns(roadSystem, { height: _demoWorld.height, isWater: _demoWorld.isWater,
      region: { x: center.x, z: center.z, r: radius } }).signs
    // DEC-837: then the knockable clusters, clear of all of it; they stream in, hide and stand again as the signs do.
    _roadSigns.push(...placeRoadside(roadSystem, { seed: worldSeed, height: _demoWorld.height, isWater: _demoWorld.isWater,
      region: { x: center.x, z: center.z, r: radius }, farms: poiSystem.list().filter(q => q.type === 'farm'),
      avoid: [..._roadSigns, ...poiSystem.mailboxes(), ...poiSystem.barricades(), ...poiSystem.list().flatMap(q => q.satellites ?? [])] }))
    _rebuildPoiMarkers()
    _placeBarricades()   // FEAT-154: the road closures
    // Only the chunks a pad reaches: pads are the one carve input that changed here. Pads never bump
    // roadGeneration, so these must be marked stale explicitly (terrain.js recarveInPlace). This was a
    // full dispose + worker refill, which discarded the warm's re-bake 1.5 s after it was queued.
    terrainSystem?.recarveInPlace(roadSystem?.storyPadReach() ?? null)
    // BUG-71: this mode FREEZES the road stream, so the adopt that normally drives the intrusion
    // sweep never comes — measured 26 props standing in the road for a whole run, idle and driving
    // alike. Go-live is the one and only moment that matters here, and it is the right one: the
    // region was just registered WHOLE at the wide radius, so every chunk scattered from here on
    // tests against the final network. One unbounded pass, behind the loading screen.
    sweepPropIntrusions(Infinity)
    // Props scattered BEFORE the pads existed are still standing in them (the scatter's road
    // keep-out now covers a pad, but only for chunks scattered after this point). Release just the
    // chunks a pad touches so they re-scatter against the finished ground — a handful, not a rebuild.
    if (propSystem) {
      const S = CHUNK_SIZE
      for (const q of [...poiSystem.list(), ...poiSystem.routeHouses().map(r => r.pad)]) {   // FEAT-295: house pads too
        const e = Math.max(Math.hypot(q.halfLen, q.halfWid) + FLORA_PARAMS.scatter.poiDress.reach, q.drive?.reach ?? 0)   // its dressing; FEAT-302: and its driveway; BUG-315: a corner, any angle
        const c0x = Math.floor((q.x - e) / S), c1x = Math.floor((q.x + e) / S)
        const c0z = Math.floor((q.z - e) / S), c1z = Math.floor((q.z + e) / S)
        for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) propSystem.releaseChunk(cx, cz)
      }
    }
    // FEAT-42: a resume writes the save over the fresh run built above — still behind the loading
    // screen, before the handoff plays the run intro.
    // FEAT-147: a NEW run starts parked at the burger joint instead.
    _openingRun = !_pendingResume && !_paperScenario
    // FEAT-241: roll once per run (not in a scenario or on the tutorial seed); the tutorial and free roam show today's colour.
    if (!_runPaint && !_paperScenario && _seedString !== TUTORIAL.seed) _runPaint = rollPaint(Math.random)
    setBodyColor(_seedString === TUTORIAL.seed ? _bodyColor.color : paintHex(_runPaint) ?? _bodyColor.color)
    const _logSeries = _pendingResume?.runLog ?? _tutHopLog, _logHow = _tutHopLog ? 'tutorial' : _openingRun ? 'new' : _paperScenario ? 'scenario' : 'resume'
    _tutHopLog = null
    if (_pendingResume) {
      // A save this build cannot read (a field missing) threw here and the loading screen never dropped. Back to the menu,
      // with the save left as it is (_restoring stays set: nothing writes over it) and the button saying so.
      try { _restoreRun(_pendingResume) } catch (e) {
        console.warn('[save] the saved run could not be restored', e)
        _restoring = true; _resumeHold = false
        document.getElementById('mm-continue').textContent = 'continue (this save could not be loaded)'   // [DEFAULT] words
        setTimeout(_backToMenu)
      }
      _pendingResume = null
    }
    else if (_paperScenario) { runPaper.tier = PAPER_PARAMS.tiers.length - 1; _seatAt(_larry()) }   // FEAT-62: every rung open (owner 11-06)
    else _seatAt(_joint())
    runLog.start(_logHow, _logSeries)   // FEAT-242 (FEAT-376: a resume appends to its series)
  },
  /** FEAT-46: leaving story mode — drop the pads before releaseRegion() re-bakes without them. */
  onRegionExit: () => {
    document.body.classList.remove('story-run'); _mountRoamerHud(false)   // FEAT-342
    setBodyColor(_bodyColor.color)   // FEAT-241: free roam and the menu keep today's colour
    runLog.stop()   // FEAT-242 (DEC-481): the run is left; what is held is stored (a run-end click downloads it: FEAT-376)
    if (_paperScenario) {   // FEAT-62: leaving the scenario's region ends the scenario (nothing carries out)
      _paperScenario = null
      document.getElementById('scenario-panel').style.display = 'none'
      renderer.domElement.style.filter = ''
      setDebugLockout(false)
    }
    // A job cannot outlive its region. Every exit path used to have to remember this itself, and
    // the ones that forgot are how a mission ended up running in the lab.
    if (missionSystem?.isActive()) missionSystem.exit()
    daySystem.stop()    // FEAT-47: clock off, sky handed back to free roam's noon look
    daySystem.setBlinksEnabled(false)   // …and the eyelids can never fire in free roam
    setControlAttenuation(1)            // belt-and-braces: leave the driver's inputs whole
    setSteerRateScale(1)
    offerBoard?.clearRoutes()           // FEAT-67: routes hold live centerlines — never keep them across a region
    offerBoard = null                   // …and the board belongs to the run that just ended
    rockslides.clear()                  // QUAL-41 MAIN-01: a slide is the run's (DEC-425); its h0 is on the run's clock
    _clearBossWorld()                   // QUAL-41 LIFE-03: and the boss world's signs, end marker and rubble
    _dropLarryTour()
    _setRunHudVisible(false)
    _resetRunLocals()                   // FEAT-217: giving up (or any exit) resets the tutorial, the pump and the camera
    dialogueSystem.abort()              // FEAT-61: abort, not advance — leaving is not "read it"
    _renderDialogue()
    if (_firingCam) setCameraFocus(null)   // FEAT-147: a run left mid-firing hands the camera back…
    _firingCam = null
    _openingRun = false
    _tutQueue.length = 0                // …and no first-use card waits for a run that is gone
    _syncTutCard()                      // …nor the intro's card (FEAT-184)
    paperRouteSystem.abort()            // …and an unfinished route is dropped, never settled
    _renderPaperUI()
    _clearThrownRolls()                 // …and no papers from a story run lying about in free roam
    _clearGround()                      // FEAT-143: nor the things the player set down
    restoreWorldItems(null)
    setAimMode(false)
    poiSystem.clear()
    campSystem.clear()   // FEAT-45: no camping zones outside a live story region
    roadSystem?.setCampPads(null)   // …and no camp benches: free roam's ground is the seed's ground
    _closeCampUi()
    _roadSigns = []   // FEAT-72: free roam has no signs
    _rebuildPoiMarkers()
    _placeBarricades()   // FEAT-154: poiSystem.clear() emptied the rows, so this only clears them
    terrainSystem?.rebuildAllChunksFromWorker()
  },
  /** Exit: hand the play RoadSystem back its normal streaming window before the loop resumes. */
  releaseRegion: () => {
    // The map's streaming window is raised to the region radius when the map is opened in story
    // mode (Map2D._syncRegionWindow, BUG-68) and only ever grows — hand it back too, or free roam keeps
    // routing the region's outer rings cold for the rest of the session.
    map2d?.resetRadiusTarget()
    _regionRoadR = 0
    if (!roadSystem) return
    roadSystem.setRadius(320)   // PERF (Tier 1) play radius — matches the terrain ring
    roadSystem.update(roadStreamCenter())
  },
})
initRunHud({ storySystem, daySystem, paperRouteSystem, getMission: () => missionSystem, getHaul: () => _haul, _haulAboard, _missionKind, _bossLive, _bossRows, _hudHtml, _kitAtCamp,
  _cargoHealth: (j) => _freight?.mission === j && _freight.health ? _freight.health.health : 1 })   // 1: a load not aboard yet. QUAL-38 step 5: after everything it receives exists

// ── Story-mode seed prompt (FEAT-43) ──────────────────────────────────────────────────────
/**
 * Open the story seed prompt. With a `report` it opens in its REFUSED state: the seed just entered
 * routed a region that is severed or carries a road nothing could give a profile to, so the player
 * is told plainly and asked for a different one — after SEED_REROLLS fresh seeds were refused too
 * (BUG-100, owner 2026-11-01, superseding the 2026-08-27 "nothing rerolls").
 */
// FEAT-41: runs now start from the setup page (World / Truck / Assists); this dialog is left with the
// story REFUSAL only — the report and a prompt for a different seed (or "start anyway").
function _showSeedModal (report = null, rejectedSeed = null) {
  const el = document.getElementById('story-seed-modal')
  if (el) {
    el.style.display = 'flex'
    el.classList.toggle('rejected', !!report)
  }
  if (report) {
    const why = document.getElementById('ss-reject-why')
    const detail = document.getElementById('ss-reject-detail')
    if (why) why.textContent = `Seed "${rejectedSeed}": ${unplayableReason(report)}.`
    if (detail) {
      const bits = [`${report.runs} roads · ${formatDistance(report.km * 1000)} in the region`]
      if (report.components > 1) bits.push(`${report.components} disconnected pieces`)
      if (report.condemned.length) bits.push(`${report.condemned.length} unsolvable: ${report.condemned.slice(0, 3).join(', ')}`)
      bits.push(`max road grade ${((RANGER_PARAMS.roadV2?.gMaxRoad ?? 0.24) * 100).toFixed(0)} %`)
      detail.textContent = bits.join('  ·  ')
    }
  }
  // Always blank (owner, 2026-09-06): the placeholder offers a random world, and pre-filling the
  // standing seed would quietly make "just press start" mean "replay the same world forever".
  const inp = document.getElementById('ss-seed')
  if (inp) { inp.value = ''; inp.focus() }
}

/** Blank ⇒ a fresh random world. Any other text is a seed verbatim (parseWorldSeed hashes it). */
function _resolveSeed (raw) {
  return (raw ?? '').trim() || String((Math.random() * 0x100000000) >>> 0)
}
/**
 * Back out of the seed prompt. Backing out of a REFUSED story seed also leaves story mode — the
 * alternative is standing in a region the playability check just rejected.
 */
function _cancelSeedModal () {
  if (!_worldInit) { _hideSeedModal(); return }   // nothing to back out of yet
  const wasRejected = storySystem.isSeedRejected()
  _hideSeedModal()
  if (wasRejected) storySystem.exit()
}
function _hideSeedModal () {
  const el = document.getElementById('story-seed-modal')
  if (el) { el.style.display = 'none'; el.classList.remove('rejected') }
}
// ── FEAT-41: the menu / loading screen state machine ─────────────────────────────────────────────
// Three states, all sharing ONE 3D scene (src/stage.js): the menu (stage + buttons), a load (stage +
// caption strip) and the world (stage off). The stage is what the player looks at for the first two,
// which is why loop() renders it INSTEAD of the world scene rather than behind it.
function _showMainMenu () {
  _dropMenuFrame()   // PERF-58: back to the menu, the stage shows until the menu world is rebuilt
  map2d.reset()   // the menu always leaves the map closed and cleared, whatever comes next
  _hidePauseMenu()
  _hideSeedModal()
  const cap = document.getElementById('load-caption')
  if (cap) cap.style.display = 'none'
  const el = document.getElementById('main-menu')
  if (el) { el.style.display = 'flex'; el.classList.remove('settings', 'setup') }
  menuStage.setActive(true)   // re-runs the drop when arriving from the world; a no-op at boot
  menuStage.setMenuShift(true)
  _syncContinue()
  _simHeld = true
  document.body.classList.add('stage-on')
  _menuOpen = true
  // FEAT-365: back from a game, the world behind the menu is rebuilt at the pinned place (the stage shows meanwhile).
  if (_menuPinned && _worldInit && !_menuWorld) void applyWorldSeed(MENU_PLACE.seed)
}
function _hideMainMenu () {
  // BUG-318: the boss run's load (strapped with no job, so nothing else clears it) rides into the menu after the run,
  // the owner's easter egg, and leaves with the menu: no game starts with 300 kg of the last run's kit welded in.
  if (_menuOpen && _freight?.key === BOSS_LOAD) { debrisSystem.remove([_freight.body]); _freight = null }
  // QUAL-41 MAIN-02: the menu seat belongs to the menu. Left set, the lab saved it and put it back on exit (free roam
  // at the menu hillside, R back there, and _menuWorld stuck on so the next menu showed round the truck where it was).
  if (_spawnOverride?.menu) _spawnOverride = null
  _menuOpen = false
  const el = document.getElementById('main-menu')
  if (el) { el.style.display = 'none'; el.classList.remove('settings', 'setup') }
}

// PERF-58 (owner inbox 2026-12-13: "it reverts back to the cream background while loading instead of holding the menu world"):
// a load started from the menu world holds that world's last frame on screen until the new world is handed over. Two live
// worlds cannot coexist (every system is a module singleton in one scene, and the reseed disposes it in place), so it is a
// picture: one canvas-sized 2D bitmap, under the load caption. While it is up the loop draws nothing (the GPU is the build's).
// Every other load (the lab, the barrel cube, any load from inside a game) has no menu world on screen and keeps the stage.
// (_heldEl / _held are declared up with _menuOpen: the menu's buttons are live before this line is evaluated, BUG-231.)
function _holdMenuFrame () {
  if (_held || !_heldEl || !_menuWorldShown()) return
  renderer.render(scene, camera)   // a fresh frame in THIS task: the drawing buffer is readable only until the browser presents it
  _heldEl.width = canvas.width; _heldEl.height = canvas.height
  _heldEl.getContext('2d').drawImage(canvas, 0, 0)
  _heldEl.style.display = 'block'
  _held = true
}
function _dropMenuFrame () {
  if (!_held) return
  _held = false
  _heldEl.style.display = 'none'
  _heldEl.width = _heldEl.height = 0   // frees the bitmap
}
/** Raise the stage over a load. Idempotent — story.js pumps setLoading with fresh text each stage. */
function _enterStageLoad (text, hint = false) {   // hint: show a first-time-hint line (data/hints.js, DEC-746)
  _holdMenuFrame()   // PERF-58: BEFORE _hideMainMenu, which ends _menuWorldShown()
  _hideMainMenu()
  menuStage.setActive(true)
  menuStage.setMenuShift(false)   // the menu is gone: the truck slides back to the center of the frame
  _simHeld = true
  document.body.classList.add('stage-on')
  const cap = document.getElementById('load-caption')
  if (cap) cap.style.display = 'flex'
  const t = document.getElementById('sl-text')
  if (t && text) t.textContent = text
  const hintEl = document.getElementById('sl-hint')
  if (hintEl && hint) hintEl.innerHTML = (_seedSwap ? `seed ${_seedSwap.from} could not be built: playing ${_seedSwap.to}. ` : '') + hintLoadingHtml(document.body.classList.contains('pad-on'))
  else if (hintEl) hintEl.textContent = ''
}
/** The world is ready: drop the stage and hand the screen (and the fixed-step block) back. */
function _exitStageLoad () {
  _dropMenuFrame()
  const cap = document.getElementById('load-caption')
  if (cap) cap.style.display = 'none'
  _hideMainMenu()
  menuStage.setActive(false)
  _loadSweep = false
  _simHeld = false
  document.body.classList.remove('stage-on')
  map2d.preload()   // PERF-52: the map's first-open work, in the same task as the loading screen's last frame
  // The chase camera is a spring and it has been sitting wherever the last mode left it. Without
  // this it slides onto the truck over about a second the moment the world appears, which reads as
  // the camera "arriving" rather than the world simply being there (owner, 2026-09-06).
  snapCamera()
}

/**
 * Free roam on a chosen seed (the setup page's blank rolls a fresh one, _resolveSeed). The world
 * standing behind the menu was built on its own random seed at boot, so picking that same one costs
 * nothing but a re-seat; anything else pays one full rebuild — behind the stage, which is the entire
 * point of the stage existing.
 */
async function _startFreeRoam (seedStr) {
  if (storySystem.isActive()) storySystem.exit()
  if (_labActive) exitLab()
  window.__setGameMode('freeroam')
  setHeadlightMode(0)   // a fresh run: lights off (owner, 2026-10-20)
  try {
    if (!_isWorldLoaded(seedStr)) await applyWorldSeed(seedStr)
    else await _reseatTruckAtSpawn()
    for (let t = performance.now(), was = -1; !_shadersWarm() && performance.now() - t < SWEEP_IDLE_MS;) {   // BUG-344
      const at = _loadProgress(); if (at !== was) { was = at; t = performance.now() }
      await new Promise(requestAnimationFrame)
    }
  } finally {
    _exitStageLoad()   // a failed reseat must not leave the loading stage up with the sim held
  }
}

/**
 * A story run on `seed`, under the setup page's preset and gearbox (the jalopy's starting box) — or,
 * FEAT-42, under the ones a run save carries: a resume enters exactly like a new run, then
 * onRegionLive writes the save over the fresh one (_restoreRun).
 */
let _runGearbox = 'auto'   // the box this run started with — a run save carries it, never _settings
let _runWorld = null       // ...and the world knobs, so a BUG-100 re-roll keeps them
// FEAT-296 (DEC-433): ...and its rules, one level per difficulty row — RUN state: copied from the setup page when a new
// game starts, carried by the save, kept across the tutorial's world hop and a re-roll, Classic in a scenario.
let _runRules = CLASSIC_RULES
let _endlessWon = false    // DEC-536: the run's win card has been shown and the player kept playing (saved: it never shows again; the old endless row's save key)
let _towsUsed = 0          // DEC-475: the run's free tows taken (saved); the tows row says how many it has
/** FEAT-296: the rules in play — the run's own in a story run past its tutorial (DEC-151: the tutorial plays Classic),
 *  Classic everywhere else (free roam, the lab, the menu). */
function _rulesNow () { return storySystem.isActive() && !_inTutorial() ? _runRules : CLASSIC_RULES }
let _rulesApplied = rulesLine(CLASSIC_RULES)
/** Write the rules in play into the params on a CHANGE only, so a Classic game never writes them (src/difficulty.js). */
/** FEAT-296: the run's difficulty as the pause menu and the summary say it — a preset's name, or its rows. */
const _runDifficulty = () => _difficultyOf(activeWorld(), _runRules) ?? rulesLine(_runRules)
function _syncRules () {
  const r = _rulesNow(), key = rulesLine(r)
  if (key !== _rulesApplied) { _rulesApplied = key; applyRules(r) }
}
let _pendingResume = null    // FEAT-42: the run save being resumed, between "continue" and onRegionLive
const SEED_REROLLS = 3       // BUG-100: refused seeds re-rolled before the refusal card shows
let _seedSwap = null         // BUG-226: { from: the seed asked for, to: the one now building } during a re-roll chain (the loading card names it)
let _seedRerolls = 0         // re-rolls behind the current entry (0 for a player-started one)
async function _startStory (seed, world = _world(), gearbox = _settings.gearbox, resume = null, rerolls = 0, scenario = null, returnSeed = null) {
  _hideSeedModal()
  hintsNewRun()   // FEAT-395: the clock a dismissed hint's one return runs on
  map2d.reset()   // story always starts on a fresh map, even on the seed already loaded
  // The caption goes up BEFORE the await, not after: the player clicked, and the whole point of
  // wiring these buttons early is that the click is acknowledged even while init is still running.
  _enterStageLoad('building the world\u2026')
  await _worldReady
  applyWorld(world)
  _fitGearbox(gearbox)
  _runGearbox = gearbox
  _runWorld = world
  _runRules = scenario ? CLASSIC_RULES : resume ? legalRules(resume.rules) : returnSeed || rerolls ? _runRules : _setupRules()
  _endlessWon = !!resume?.endlessWon
  _towsUsed = resume?.towsUsed ?? 0
  _seedRerolls = rerolls
  if (!rerolls) _seedSwap = null
  _pendingResume = resume   // every entry sets it: a resume that never went live cannot leak into the next run
  _paperScenario = scenario   // FEAT-62: every entry sets it too — a scenario never outlives its own entry
  if (scenario) _paperSizeIdx = _scnSize   // FEAT-366: the rung picked on the options page (default 0 = the owner's rated 4); BUG-231: set here, after _worldReady
  if (!rerolls && !returnSeed) _runPaint = resume?.paint ?? null   // FEAT-241: a new run / a resume; a reroll or a tutorial round trip keeps the run's paint
  _returnSeed = resume?.returnSeed ?? returnSeed   // FEAT-184 (DEC-158): likewise; a resume carries its own
  _runEnded = false
  _playedS = 0                       // FEAT-146 (a resume puts the saved playtime back in _restoreRun)
  damageModel.fatalImpact = null     // FEAT-146: a fatal hit before the run is not this run's death
  _restoring = false                 // a resume that threw (onRegionLive) left it set
  if (!resume && !scenario && !returnSeed) claimRun()
  if (!resume && !scenario && !returnSeed) clearRun()   // FEAT-42: one slot — a new game discards the saved run (a scenario is not a game)
  if (_labActive) exitLab()
  _enterStageLoad('entering the region\u2026', true)   // ahead of enter(), so the world is never on screen mid-reseed
  gaugeCluster.seedOdometer()   // FEAT-49: a story entry is a fresh run — fresh jalopy, fresh mileage
  setHeadlightMode(0)           // ...with its lights off (owner, 2026-10-20)
  damageModel.engineTempC = DAMAGE_PARAMS.tempAmbientC   // FEAT-51: ...and a cold engine
  storySystem.enter(seed)
}
// Quick Job launcher — the beta mission generator, now surfaced only inside story mode.
// Same gates as _poiInReach: you cannot take work while doing work. Ungated, a click mid-job reset
// a TAKEN board job to 'generating' (no cancel, no slot lock) or started a mission beside a live
// paper route — the two siblings that must never run at once.
let _quickJobWanted = false
function _syncQuickJob () {
  const el = document.getElementById('quickjob-btn')
  if (!el) return
  const guiOpen = _gui?.domElement.style.display !== 'none'
  el.style.display = _quickJobWanted && guiOpen ? 'block' : 'none'
  _syncDebugHud()   // N-07: the stats readout follows the panel too
}
// The debug panel toggles on backtick (debug.js); the rig follows it on the next tick.
document.addEventListener('keydown', (e) => { if (e.key === '`') setTimeout(_syncQuickJob, 0) })
document.getElementById('quickjob-btn')?.addEventListener('click', () => {
  if (!missionSystem || missionSystem.state !== 'idle' || paperRouteSystem.isActive() || _campUi) return
  missionSystem.enter()
})

// Wire pause-menu buttons. Null-guarded (?.) like every other DOM lookup in this file:
// an unguarded deref would throw at module-eval and abort the whole sim if an id is
// renamed/removed from index.html (WR-04).
document.getElementById('pm-resume')?.addEventListener('click', () => _hidePauseMenu())
// FEAT-62: scenario restart (the button is only shown inside a scenario) and the finish card.
document.getElementById('pm-restart')?.addEventListener('click', () => { if (_paperScenario) _restartPaperScenario(); else void _restartScenario() })
document.getElementById('sp-restart')?.addEventListener('click', () => { if (_paperScenario) _restartPaperScenario(); else void _restartScenario() })
document.getElementById('sp-menu')?.addEventListener('click', () => { if (_paperScenario) _backToMenu(); else { _exitScenario(); _showMainMenu() } })
// A clicked button keeps focus, and a focused button eats Space — the brake — as another click. The
// #job-cancel trick: never take focus, so a restart cannot fire again under the next brake.
for (const id of ['pm-restart', 'sp-restart', 'sp-menu']) {
  document.getElementById(id)?.addEventListener('mousedown', (e) => e.preventDefault())
}
// FEAT-67: CANCEL the job in hand — canon: the player phones the customer and cancels on them. The
// only thing that cancels a job (owner, 2026-09-27): leaving the route or region never does, and the
// pause menu's exits end the whole run rather than cancel. The giver's slot then locks for the
// offer's FULL expiry length from now — canceling an offer that already expired is not free.
//
// THE BUTTON is "abandon job", sitting to the right of the run timer in #mission-hud / #paper-hud
// (owner, 2026-10-02 — it used to be a pause-menu entry). ONE element, moved into whichever HUD is
// live by _syncJobCancel. Two clicks: the first ARMS it for JOB_CANCEL_ARM_S ("confirm?"),
// the second cancels — the slot lock makes a stray click expensive. It never takes focus
// (mousedown is prevented, tabindex -1), because a focused button eats Space, which is the brake.
// Only a PARKED truck can abandon (owner, 2026-10-15): moving, the button reads "park to abandon"
// and does nothing. Either way the job ends on its result card — "abandoned", $0, and the cargo.
const JOB_CANCEL_ARM_S = 3
let _jobCancelArm = 0   // setTimeout handle while armed, 0 when not
function _disarmJobCancel () {
  if (_jobCancelArm) clearTimeout(_jobCancelArm)
  _jobCancelArm = 0
  const b = document.getElementById('job-cancel')
  if (b) { b.classList.remove('armed'); b.innerHTML = _jobCancelLabel() }
  _syncHudList()
}
// FEAT-96: on a strapped job the button reads "clean up cargo" — the load has to come off before the
// job can go, and that costs CLEANUP_H on the day clock. Same two-click confirm, same slot lock.
const CLEANUP_H = 1
// FEAT-113: a job past its deadline is dead in hand. The button turns into "mission expired" — ONE
// click, an acknowledgement rather than a choice, and only while parked: the expired card must never
// pop up mid-drive (owner, 2026-10-15). A strapped load still has to come off (CLEANUP_H).
function _expiredJob () {
  return paperRouteSystem.isCarrying() ? !!paperRouteSystem.run?.expired
    : !!missionSystem?.isOnJob() && !!missionSystem.mission?.expired
}
function _strappedJob () {
  return !paperRouteSystem.isCarrying() && !!missionSystem?.isOnJob() && !!missionSystem.mission?.load
}
function _jobCancelLabel () {
  if (_expiredJob()) return vehicleState.parked ? keycap('J', false) + 'Mission expired' : parkPrompt('mission expired')   // FEAT-113
  if (!vehicleState.parked) return parkPrompt('park to abandon')
  // An intact strapped load still costs the clean-up hour, but it reads "abandon job" (owner,
  // 2026-10-15: "clean up" only once the cargo is actually wrecked).
  return keycap('J', false) + (_strappedJob() && missionSystem.mission.failed ? 'Cargo destroyed · clean up' : 'Abandon job')   // FEAT-97; FEAT-342 (DEC-557): J is the keyboard's, the pad walks the menu
}
function _syncJobCancel (hud, on) {
  const b = document.getElementById('job-cancel')
  if (!b) return
  // FEAT-342 (DEC-557): in the Roamer HUD the button is the hold-B menu's last row, so it lives with the symbols (#hud-icons);
  // `b._hud` still says which HUD (mission or paper) owns it.
  const home = _roamerHome ? document.getElementById('hud-icons') : hud
  if (on && (b._hud !== hud || b.parentElement !== home)) { _disarmJobCancel(); b._hud = hud; home.appendChild(b) }
  if (b._hud !== hud) return   // the other HUD owns it; leave it alone
  b.style.display = on ? '' : 'none'
  if ((!on || !vehicleState.parked) && _jobCancelArm) _disarmJobCancel()
  if (on && !_jobCancelArm) { const t = _jobCancelLabel(); if (b.innerHTML !== t) b.innerHTML = t }
  b.classList.toggle('unparked', !vehicleState.parked)
}
/** What became of the load, for the abandoned card — null when the job carries none (yet). */
function _abandonCargo () {
  const m = missionSystem?.mission
  if (_haul && _haul.mission === m) return { kind: 'haul', aboard: _haulAboard(), loaded: m.bundles, bought: m.stockCost ?? 0 }
  if (_freight && _freight.mission === m) {
    return m.fragile ? { kind: 'fragile', health: _freight.health?.health ?? 0 } : { kind: 'load' }
  }
  return null
}
document.getElementById('job-cancel')?.addEventListener('mousedown', (e) => e.preventDefault())
document.getElementById('job-cancel')?.addEventListener('disarm', _disarmJobCancel)   // DEC-574: hud-menu.js, a B press while armed
pad.abandonArmed = () => !!_jobCancelArm         // DEC-574: the pad's A confirms it (gamepad.js sends the click, not the drive key)
pad.abandonConfirm = () => document.getElementById('job-cancel')?.click()
document.getElementById('job-cancel')?.addEventListener('click', (e) => {
  const b = e.currentTarget
  if (!vehicleState.parked) return
  if (_expiredJob()) {   // FEAT-113: one click — an acknowledgement, not a choice
    _disarmJobCancel()
    const cleanupH = _strappedJob() ? CLEANUP_H : 0
    if (cleanupH) daySystem.advanceMinutes(cleanupH * 60)
    // No abandon(): the board already locked the slot at the deadline itself.
    const paper = paperRouteSystem.isCarrying()
    if (paper) paperRouteSystem.expire(); else missionSystem.expire()
    const res = paper ? paperRouteSystem.result : missionSystem.result
    if (res?.expired) res.cleanupH = cleanupH   // BUG-335: the card names the hour the clock just spent
    return
  }
  if (!_jobCancelArm) {
    _jobCancelArm = setTimeout(_disarmJobCancel, JOB_CANCEL_ARM_S * 1000)
    b.classList.add('armed'); _syncHudList()
    // DEC-574: B never confirms. The armed button names its own confirm as the keycap (J on the keyboard, A on the pad);
    // FEAT-96: say the clean-up cost. DEC-792: just the prompt and its cost, no back glyph (Esc / B still back out).
    b.innerHTML = keycap('J', 'A') + (_strappedJob() ? `abandon job · ${CLEANUP_H} h` : 'abandon job')
    return
  }
  _disarmJobCancel()
  if (_strappedJob()) daySystem.advanceMinutes(CLEANUP_H * 60)   // before the cancel: the slot locks from the clean-up's end
  const id = paperRouteSystem.isCarrying() ? paperRouteSystem.cancel() : missionSystem?.cancel(_abandonCargo())
  if (id) offerBoard?.abandon(id, daySystem.clockH())
})
// FEAT-125 pad audit [DEFAULT]: J presses the same button from the keyboard (the pad's way is the B menu's last
// entry, DEC-557) — not while typing, nor under a menu, where the HUD it sits on is not the player's.
window.addEventListener('keydown', (e) => {
  if (e.repeat || (e.key.toLowerCase() !== 'j' && !(e.key === 'Enter' && _jobCancelArm)) || e.target?.tagName === 'INPUT' || pad.menuActive()) return   // DEC-574: Enter confirms an armed abandon too
  const b = document.getElementById('job-cancel')
  if (b && b.style.display !== 'none') b.click()   // FEAT-342: shown or not (the Roamer HUD hides it but for the held-B list), it is there while a job is
})
// FEAT-41: back out to the main menu. The mode is left FIRST — dropping to a menu while story mode
// still holds a frozen region and a live day clock would leave both running behind the scene.
function _backToMenu () {
  // FEAT-146: the summary card and the crash's black and white leave with the run.
  document.getElementById('run-end').style.display = 'none'
  _runEndOpen = false
  renderer.domElement.style.filter = ''
  _exitScenario()
  if (missionSystem?.isActive()) missionSystem.exit()
  if (storySystem.isActive()) storySystem.exit()
  if (_labActive) exitLab()
  _showMainMenu()
}
// QUAL-41 LIFE-06: left during the crash's beat, before the card: the run's end file downloads in this click (BUG-199) as re-menu's does.
// Read before leaving: _runEnded holds until the next run starts, and only the click that leaves the ended run downloads it.
document.getElementById('pm-menu')?.addEventListener('click', () => { const ended = _runEnded && storySystem.isActive(); _backToMenu(); if (ended) _downloadRunLog() })

// ── FEAT-42: the rolling run save ───────────────────────────────────────────────────────────────
// ONE record, overwritten about once a second while a run is live and again the instant the tab is
// hidden or closed (owner, 2026-10-29: a closed tab, a browser crash, a lid close or a power cut must
// not cost the run). It is never older than "now", so there is no earlier state to scum back to — the
// motion is saved too, so killing the tab a beat before a crash resumes a beat before it at the same
// speed. "continue" on the main menu reads it (and leaves it: a crash during the resume's own load
// must not lose the run either), enters the seed exactly like a new run, and onRegionLive hands it to
// _restoreRun behind the loading screen; the run then opens into the pause menu with the sim held
// until it is closed. Nothing of the world is saved — the resume regenerates it cold. A new game, or
// the run's end (_discardRunSave), deletes it. "save & exit" is just the clean way out.
const AUTOSAVE_S = 1          // s between rolling writes
let _boardLog = null          // the live board's history (save.js logBoard) — the run save carries it
let _restoring = false        // a resume's seat is in flight: the truck is not where the save says yet
let _runEnded = false         // the run is over: never write it again (_discardRunSave)
/** FEAT-288 P2 (src/tut-gate.js): the tutorial's step — null outside it (nothing locked), else the card up (its `allow` /
 *  `hi`, data/dialogue.js; a press-any-key card locks what lies under it, stepFor). Between cards the base lock stands
 *  plus the action the stop still needs (tut-gate.js betweenFor). Installed here, below every name it reads (storySystem,
 *  _runEnded), so its poll can never touch one before it exists. */
const _tutStep = () => !_tutDrive() || _runEnded || !storySystem.isActive() ? null
  : stepFor(dialogueSystem.current(), betweenFor({ stop: _dayStop(), flat: _flatOwed(), place: _flatOwed() && _atPoi(),
    camped: _campUi?.mode === 'camp', has: k => dialogueSystem.has(k) }))
/** FEAT-424 (DEC-853): her first job cannot be dropped, and she says so each time it is tried; her lesson on dropping one gives way to it. */
initTutGate(_tutStep, (act) => {
  const no = TUT['tut-nodrop'], up = dialogueSystem.current()
  if (act !== 'abandon job (parked; twice)' || !_tutJobOn() || up === no[0] || _tutQueue.some(t => t.cards === no)) return
  if (up === TUT['tut-abandon'][0]) dialogueSystem.abort()
  _tutQueue.unshift({ key: null, cards: no, done: null })
  _renderDialogue()
})

/**
 * Why the run cannot be saved right now, or null. A board job and Larry's round ride the save
 * (FEAT-42 part 2: _jobSnapshot, PaperRouteSystem.snapshot). A Quick Job does not — the calibration
 * rig has no offer to re-plan from — so it holds the save at its last pre-job state.
 */
function _saveBlock () {
  if (runTaken()) return 'this run is open in another tab'   // save.js claimRun [DEFAULT] words
  if (missionSystem?.isOnJob() && !_jobSnapshot()) return 'finish or cancel the job to save'
  if (paperRouteSystem.isCarrying() && !paperRouteSystem.snapshot()) return 'finish or cancel the job to save'
  // FEAT-212: the cart's work (or a shelf item fitted for a look) is on the truck unpaid — the save from before it stands.
  if (serviceCenter.pending()) return 'check out or discard the cart to save'
  // BUG-183: the counter's fuel is in the tank unpaid — a save now, resumed, kept it free (the visit is not saved).
  if (fuelStop.isOpen && fuelStop.gal > 0) return 'pay at the pump to save'   // [DEFAULT] words
  // An item (or a dinner) on a result card is a choice the save does not carry: the save from before the settle stands,
  // and a resume finishes the job again.
  if ([missionSystem, paperRouteSystem].some(s => s?.state === 'done' && s.result?.award)) return 'choose your reward to save'   // PLACEHOLDER words
  return null
}
/** The pause menu's save & exit: everything _saveBlock blocks, plus the truck must be parked (owner,
 *  2026-10-30). The rolling autosave does NOT want this — it is the lid-close net and saves motion. */
const PARK_TO_SAVE = 'park to save'
function _saveExitBlock () {
  return _saveBlock() ?? (vehicleState.parked ? null : PARK_TO_SAVE)
}

/**
 * FEAT-42: the board job in hand as plain data, or null. The route is not saved: the resume re-plans
 * the offer exactly as it was planned (offer.planned — see OfferBoard.replan), which is a pure
 * function of the seed. The load is: freight and the loose tire go back to their own strap pose (a
 * weld holds the one there; the other goes where a reset puts it), so only fragile condition is kept.
 * Haul pieces keep their BED-LOCAL poses — where each sits is what arrival counts. A piece already out
 * of the bed, the tire too, keeps its WORLD pose: it lies there to be fetched (FEAT-144). A haul still
 * loading re-drops from the start.
 */
function _jobSnapshot () {
  const s = missionSystem?.snapshot(), m = missionSystem?.mission
  const planned = missionSystem?.offer?.planned
  if (!s || !planned) return null
  s.offerId = m.offerId
  s.planned = planned
  if (m.pads) s.pads = m.pads   // FEAT-116
  if (_freight?.mission === m) s.freightHealth = _freight.health?.health ?? null
  if (_site?.mission === m) { s.smashed = _site.targets.flatMap((t, i) => t.smashed ? [i] : []) }   // FEAT-65
  if (_haul?.mission === m && s.state !== 'loading') {
    s.haul = _haul.handles.flatMap((h, i) => _inBed(h) ? [{ kind: _haul.drops[i].kind, ..._bedLocalPose(h) }] : [])
    s.haulOut = _haul.handles.flatMap((h, i) => _inBed(h) ? [] : [{ kind: _haul.drops[i].kind, ..._worldPose(h) }])
  }
  if (_loose?.mission === m && m.cargoOut) s.looseOut = _worldPose(_loose.body)
  return s
}

/** Debris body `h`'s world pose, as arrays. */
function _worldPose (h) {
  physicsEngine.getTransform(h, _blP, _blQ)
  return { p: _blP.toArray(), q: _blQ.toArray() }
}

/** Lay debris body `h` at a saved world pose, still and asleep: it lies where it was left. */
function _layAt (h, { p, q }) {
  physicsEngine.setTransform(h, _blP.fromArray(p), _blQ.fromArray(q))
  physicsEngine.setVelocity(h, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 })
  physicsEngine.sleep(h)
}

/** Debris body `h`'s pose in the truck's frame, as arrays. */
const _blCP = new THREE.Vector3(), _blCQ = new THREE.Quaternion(), _blP = new THREE.Vector3(), _blQ = new THREE.Quaternion()
function _bedLocalPose (h) {
  physicsEngine.getTransform(vehicleChassis, _blCP, _blCQ)
  physicsEngine.getTransform(h, _blP, _blQ)
  _blCQ.invert()
  return { p: _blP.sub(_blCP).applyQuaternion(_blCQ).toArray(), q: _blQ.premultiply(_blCQ).toArray() }
}

/** FEAT-42: put the saved board job back in hand (before the seat), or abandon it on the board. */
function _resumeJob (sj) {
  // A throw here must cost the JOB, never the run: _restoreRun is the only way back into the save.
  try {
    const offer = offerBoard.taken(sj.offerId)
    const m = offer && offerBoard.replan(offer, sj.planned, _planOne)
    if (m) { missionSystem.resume(offer, m, sj); return m }
  } catch (e) { console.warn('[save] job resume failed', e) }
  // Never expected (the plan is seeded) — but a taken slot nobody holds would never free.
  console.warn('[save] the job in hand did not re-plan; it is dropped')
  offerBoard.abandon(sj.offerId, daySystem.clockH())
  return null
}

/** FEAT-42: the resumed job's load, back in the bed of the seated truck (after its motion is back). */
function _reloadCargo (m, sj) {
  if (m.load && !m.approach) {   // FEAT-157: a line still on its way to the source holds nothing yet
    if (sj.pads) _padJob(m, sj.pads)   // FEAT-116: the re-planned job gets its pads back
    const t = m.fragile ? makeFragile(m.fragile, m.fragileRed ?? 0) : null
    if (t) t.health = sj.freightHealth ?? 1
    void _loadFreight(m.load, m.cargoKg, m, t)
  }
  if (m.loose && !m.failed) _loadLoose(m.loose.kind, m.loose.massKg, m)
  if (_loose && sj.looseOut) {   // FEAT-144: still where it fell out, and the job still waiting on it from the first step
    _layAt(_loose.body, sj.looseOut)
    _loose.outSince = -Infinity
    m.cargoOut = true
  }
  if (m.targets) _placeSite(m, sj.smashed ?? [])   // FEAT-65: the same site, the smashed ones still gone (a pre-FEAT-267 save's lastHitS is ignored)
  if (!sj.haul) return
  // ponytail: a piece whose model has not loaded is dropped — they load at boot, long before a resume.
  _haul = { mission: m, handles: [], drops: [], t0: simTime, zone: null }
  for (const d of sj.haul) {
    const { v, q, w } = _bedPoint({ x: d.p[0], y: d.p[1], z: d.p[2] })
    _haulQd.fromArray(d.q).premultiply(q)
    const h = debrisSystem.spawn(d.kind, { x: _fP.x, y: _fP.y, z: _fP.z }, v,
      { spin: { x: w.x, y: w.y, z: w.z }, quaternion: { x: _haulQd.x, y: _haulQd.y, z: _haulQd.z, w: _haulQd.w }, pinned: true, noDamage: true })
    if (h) { _haul.handles.push(h); _haul.drops.push({ kind: d.kind }) }
  }
  const still = { x: 0, y: 0, z: 0 }
  for (const d of sj.haulOut ?? []) {   // FEAT-144: the pieces that fell out, where they lie
    const h = debrisSystem.spawn(d.kind, { x: d.p[0], y: d.p[1], z: d.p[2] }, still,
      { spin: still, quaternion: { x: d.q[0], y: d.q[1], z: d.q[2], w: d.q[3] }, pinned: true, noDamage: true })
    if (h) { physicsEngine.sleep(h); _haul.handles.push(h); _haul.drops.push({ kind: d.kind }) }
  }
}

/** FEAT-42: put Larry's saved round back in hand, or abandon it on the board. */
function _resumePaper (sp) {
  const offer = offerBoard.taken(sp.offerId), giver = poiSystem.list().find(q => q.id === sp.giverId)
  try { if (offer && giver && paperRouteSystem.resume(giver, offer, sp)) return } catch (e) { console.warn('[save] paper resume failed', e) }
  console.warn('[save] the paper round in hand did not re-plan; it is dropped')
  offerBoard.abandon(sp.offerId, daySystem.clockH())
}

/** Overwrite the run save with now — whenever a live, writable run exists. */
function _autosave () {
  if (_paperScenario) return false   // FEAT-62: the scenario's run is not the player's run — never written over it
  // A seat in flight: a tow has taken its money and its hours but not moved the truck yet, so the save from before it stands.
  // The same for a fade back (_edgeBusy): a failed boss attempt has not left the boss road yet.
  if (!storySystem.isActive() || storySystem.isEntering() || _restoring || _seatsPending > 0 || _edgeBusy || _runEnded || _saveBlock()) return false
  return putRun(_runSnapshot())
}
setInterval(_autosave, AUTOSAVE_S * 1000)
// The last moment a page gets: hidden is what fires before Chrome discards a tab (a lid close, Memory
// Saver), pagehide what fires when it is closed or navigated away. beforeunload is not reliable.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') _autosave() })
window.addEventListener('pagehide', _autosave)
window.__autosave = _autosave   // dev handle — test/cdp-smoke.mjs times a write
// dev handle — test/cdp-smoke.mjs finds a freight offer on the raw board and reads what is in the bed
// dev handle — test/cdp-smoke.mjs drives Larry's round (FEAT-141) and unlocks a second route size
window.__paper = { system: paperRouteSystem, runPaper }
window.__cargo = () => ({ board: offerBoard, freight: _freight && { key: _freight.key, health: _freight.health?.health ?? null },
                          loose: !!_loose, haul: _haul?.handles.length ?? 0,
                          site: _site && _site.targets.map(t => ({ x: t.pos.x, z: t.pos.z, body: t.body, smashed: t.smashed })) })   // FEAT-65
// dev handle — test/cdp-smoke.mjs fells a demolition site's targets and reads the GPS's pick (FEAT-65 slice 2)
window.__site = () => _site && { ..._site, gps: gpsSystem._src }
window.__gpsSys = () => gpsSystem   // FEAT-414: test/feat414-shots.mjs frames the arrows
window.__gps = () => gpsSystem._src   // the GPS's route right now (cdp-smoke: the opening's evening)
window.__scenario = scenarioSystem   // FEAT-363: test/feat363-shots.mjs sets the next gate to picture its guide
window.__gpsChevrons = () => { const c = gpsSystem._chev, m = c.instanceMatrix.array; let n = 0; if (c.visible) for (let i = 0; i < c.count; i++) if (m[16 * i + 13] > -1000) n++; return n }   // FEAT-363: read-only, test/feat363-shots.mjs counts the chevrons actually placed
runLog.bind({ vs: vehicleState, day: daySystem, econ: economySystem, inv: inventorySystem, parts: partsSystem, damage: damageModel, play: () => _playedS, seed: () => _seedString, mode: () => _gameMode, onRoad: _truckOnRibbon, settings: () => ({ ..._settings, runGearbox: _runGearbox, runWorld: _runWorld }) })   // FEAT-242

/** The run is over (FEAT-146's endings call this): delete its save and write it no more. */
function _discardRunSave () {
  _runEnded = true
  clearRun()
}

// ── FEAT-146: the run ends ──────────────────────────────────────────────────────────────────────
// Three ways out of an alpha run (DESIGN.md, release cuts 2026-10-23): the requisition delivered
// (win), death (SM-INV-1: a fatal crash, or a breakdown you can't pay to recover from) or the towel
// from the pause menu. Every one comes through _endRun: the save goes first, or the autosave would
// keep a dead run alive for "continue"; then one summary card; then the main menu. A fatal crash
// always ends the run: the default mode has no lives (SM-INV-1 lives clause) and nothing grants any.
const RUN_END_TITLE = {   // owner's words (2026-11-01); the day is a row below (owner, 2026-10-30: days AND playtime)
  win:   'Congratulations! You beat the alpha.',
  crash: 'You died.',
  broke: 'You broke down.',   // owner, 2026-11-06 (FEAT-162)
  towel: 'You gave up.',
}
// The fatal hit plays out in black and white before its card (owner, 2026-10-30).
const CRASH_CARD_DELAY_S = 1.5

/**
 * DEC-475: death off. A death is DEC-001's lost life instead of the end ("a lost life resets the truck to the road, loses
 * the cargo and floors condition at 25 %"): the job in hand is abandoned (its load lost, the abandon path's own card), every
 * part is floored at 25 % with the air back in its tires, the tank at a quarter at least (else a dry, broke truck would die
 * again 3 s later), and the truck goes back on the nearest road. Money, the day and the clock are untouched.
 */
const LIFE_FLOOR = 0.25   // DEC-001
function _loseLife (kind) {
  runLog.on && runLog.event('lifeLost', { kind, fatal: damageModel.fatalImpact, cond: runLog._cond() })
  damageModel.fatalImpact = null
  _strandedSince = null
  if (paperRouteSystem.isCarrying() || missionSystem?.isActive()) {
    const id = paperRouteSystem.isCarrying() ? paperRouteSystem.cancel() : missionSystem.cancel(_abandonCargo())
    if (id) offerBoard?.abandon(id, daySystem.clockH())
  }
  for (const id of TRACK_IDS) damageModel.set(id, Math.max(LIFE_FLOOR, damageModel.get(id)))
  damageModel.flat.fill(false)
  damageModel.publish(RANGER_PARAMS)
  const f = vehicleState.fuel
  if (f) { f.gal = Math.max(f.gal, LIFE_FLOOR * RANGER_PARAMS.fuelTankGal); f.dry = false }
  if (_bossLive()) _bossFail('a wreck')   // FEAT-326: a lost life on the boss road is a reset: the attempt fails, back at the camp
  else _resetToRoad()
}

/** End the run `kind` ('win' | 'crash' | 'broke' | 'towel'). The first ending wins. */
function _endRun (kind) {
  if (_paperScenario) { _paperScenarioOver(kind); return }   // FEAT-62: never _discardRunSave — the save is the player's
  if (_runEnded) return
  if (kind === 'win' && _endlessWon) return   // QUAL-41 LIFE-02: a run is won once (one card, one winning truck, DEC-575)
  // DEC-475: death off — a fatal crash or a breakdown (DEC-001's two deaths) is a lost life; winning and giving up still end.
  if ((kind === 'crash' || kind === 'broke') && !DIFFICULTY_ROWS.death[_rulesNow().death].on) { _loseLife(kind); return }
  if (kind === 'win') putTruck({ parts: partsSystem.snapshot(), gearbox: _runGearbox })   // FEAT-205: free roam can fit it
  // DEC-536 (retires the endless row of DEC-433/475): EVERY win
  // asks — "keep playing" (a full tank, the run goes on in the world, the save kept) or "end run" (the save discarded as a
  // finished run's is, then the main menu). So a win keeps the save until "end run" is clicked; the card shows once.
  const goesOn = kind === 'win'
  if (goesOn) _endlessWon = true
  else _discardRunSave()
  // Read the run as it ended, before the clock moves on behind the card.
  const title = RUN_END_TITLE[kind], body = _runEndHtml(kind)
  runLog.on && runLog.event(goesOn ? 'campWon' : 'runEnd', { kind, economy: structuredClone(runEconomy), playedS: _playedS, fatal: damageModel.fatalImpact, cond: runLog._cond() })   // FEAT-242 (downloads the last part)
  if (missionSystem?.isActive()) missionSystem.exit()
  if (kind === 'crash') renderer.domElement.style.filter = 'grayscale(1)'
  setTimeout(() => {
    if ((!_runEnded && !goesOn) || !storySystem.isActive()) return   // left for the menu during the crash's beat
    _hidePauseMenu()
    _closeMenus()   // BUG-183: the card owns the screen
    document.getElementById('re-title').textContent = title
    document.getElementById('re-body').innerHTML = body
    document.getElementById('re-keep').style.display = goesOn ? '' : 'none'   // [DEFAULT] the pad's first pick: "keep playing" (first in the row)
    document.getElementById('re-end').style.display = goesOn ? '' : 'none'
    document.getElementById('re-menu').style.display = goesOn ? 'none' : ''
    document.getElementById('run-end').style.display = 'block'
    _runEndOpen = true
  }, kind === 'crash' ? CRASH_CARD_DELAY_S * 1000 : 0)
}

/**
 * FEAT-163: is the camera (the listener) inside a bore? The surface resolver's own ownership rule: on a
 * bore span of the nearest run, and below the tube's apex. Read-only; carveHint is memoized per cell.
 */
function _listenerInBore () {
  if (_labActive || !roadSystem) return false
  const c = camera.position, nr = roadSystem.carveHint(c.x, c.z)
  if (!nr?.point || !nr.tangent) return false
  const arc = (nr.arcS ?? 0) + (c.x - nr.point.x) * nr.tangent.x + (c.z - nr.point.z) * nr.tangent.z
  if (!roadSystem.boreSpanAt(nr.runKey ?? '', arc)) return false   // BUG-259: an underground junction's chamber too
  return c.y < roadSystem.runProfile(arc, nr.runKey, _boreProf).gradeY + (RANGER_PARAMS.tunnelBoreRadius ?? 8)
}
const _boreProf = { gradeY: 0, tx: 1, tz: 0 }

/** The summary's rows. It reads what the run already tracks; only the playtime is counted for it. */
function _runEndHtml (kind) {
  const e = runEconomy, req = offerBoard?.lines() ?? []
  const row = (k, v, gap = false) => `<div class="re-row${gap ? ' re-gap' : ''}"><span class="re-k">${k}</span><span>${v}</span></div>`
  const min = Math.floor(_playedS / 60)
  return _runEndWhy(kind)
    + row('day', `${daySystem.day()}`)
    + row('playtime', `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m`)
    + row('difficulty', _runDifficulty())   // FEAT-296
    + row('jobs completed', `${e.missions}`, true)
    + row('mission ranks', [...'DCBAS'].map(l => `<span style="color:${RANK_COLOR[l]}">${l} ${e.ranks[l]}</span>`).join(' &middot; '))
    + row('good deeds', `${formatDeeds(e.halfPoints)}${e.halfPoints > 2 * ECONOMY_PARAMS.campDeeds ? '' : ` of ${ECONOMY_PARAMS.campDeeds}`}`)
    + (req.some(l => l.state !== 'closed') ? row('camp deliveries', `${req.filter(l => l.state === 'done').length} / ${req.length}`) : '')
    + (kind === 'win' ? _expeditionRows(row, req) : '')
    + row('earned', `$${formatMoney(e.money + e.spent - ECONOMY_PARAMS.startCash - (e.pocket ?? 0))}`, true)
    + row('spent', `$${formatMoney(e.spent)}`)
    + row('wallet', `<span class="re-money">$${formatMoney(e.money)}</span>`)
    + _upgradeRows(row)
}

/**
 * expedition-rewards (owner, 2026-11-07: "2, 3 and 4"): the win card's grade. Option 4: the five lines' letters and the
 * days make one expedition grade (economy.js expeditionGrade), and the best per seed is kept in this browser
 * (localStorage `autos-best/<seed>`: a record, never an input to anything). Option 3: all five at A or better is a clean
 * sweep, bragging rights only. PLACEHOLDER words.
 */
function _expeditionRows (row, req) {
  const grades = req.map(l => l.grade).filter(Boolean)
  if (!grades.length) return ''
  const g = expeditionGrade(grades, econDay())
  const sweep = grades.length === req.length && grades.every(x => 'AS'.includes(x))
  let best = null, isNew = false
  try {
    const k = `autos-best/${worldSeed}`
    best = localStorage.getItem(k)
    isNew = gradePoints(g) > gradePoints(best)
    if (isNew) localStorage.setItem(k, g)
  } catch { /* storage refused: the grade shows, the record is skipped */ }
  const letter = (x) => `<span style="color:${RANK_COLOR[x]}">${x}</span>`
  return row('expedition grade', letter(g) + (sweep ? ' &middot; clean sweep' : ''), true)
    + row('best on this seed', isNew ? `${letter(g)} &middot; new best` : best ? letter(best) : '&mdash;')
}

/**
 * FEAT-160 (owner, 2026-11-02): an unexplained setback reads as the game cheating, so a death says
 * why and how to avoid it, from the numbers the game itself used. Words are placeholders.
 */
function _runEndWhy (kind) {
  const f = damageModel.fatalImpact
  if (kind === 'crash' && f) {
    return `<div class="re-why">hit at ${formatMph(f.mph)} &mdash; ${f.region} &middot; at ${Math.round(f.armor * 100)} % armor `
      + `the ${f.region} could take ${formatMph(fatalMph(f.armor))}; fresh it takes ${formatMph(fatalMph(1))}</div>`
  }
  if (kind !== 'broke') return ''
  // What stranded it, and the cheapest of the Recovery card's cures: what the wallet fell short of — or, given up
  // on while the wallet covered it (FEAT-172), that it was there.
  const c = recoveryCard(_recoveryState()), o = c.cure
  const words = { fuelDelivery: 'the fuel delivery', towFuel: 'the tow', towShop: 'the tow', tireService: 'the tire service', shopFix: 'the repair', pump: 'the fuel' }
  return `<div class="re-why">${c.head} &mdash; ${o ? `${o.acts.map(a => words[a]).join(' and ')} ${o.acts.length > 1 ? 'came to' : 'was'} $${formatMoney(o.price)}`
    : 'no tow could reach you'}${o && runEconomy.money + 1e-9 >= o.price ? ', and you gave up' : `, you had $${formatMoney(runEconomy.money)}`}</div>`
}

/** FEAT-242 (DEC-481): the run log's ONE download, from inside the click that ends or leaves the run (a click-started download is never blocked). */
function _downloadRunLog () { if (runLog.enabled) void runLog.saveNow(true) }   // FEAT-376 (DEC-659): the run's END only; save & exit keeps the log with the save
document.getElementById('re-menu')?.addEventListener('click', () => { _backToMenu(); _downloadRunLog() })
document.getElementById('re-end')?.addEventListener('click', () => { _discardRunSave(); _backToMenu(); _downloadRunLog() })   // DEC-534: "end run sends you to the main menu"
document.getElementById('re-keep')?.addEventListener('click', () => {   // DEC-534: "keep playing gives you a full gas tank and you stay in the world"
  if (runLog.enabled) void runLog.saveNow()   // FEAT-376: the run so far downloads but the series stays: keep playing continues the playthrough (DEC-659)
  const f = vehicleState.fuel; f.gal = RANGER_PARAMS.fuelTankGal; f.dry = false
  document.getElementById('run-end').style.display = 'none'
  _runEndOpen = false
})

// The towel: a confirm card in place of the pause menu (owner, 2026-10-31). The game stays paused
// under it (_pauseOpen holds); back restores the menu, end goes through _endRun like every ending.
document.getElementById('pm-towel')?.addEventListener('click', () => {
  document.getElementById('pause-menu').style.display = 'none'
  document.getElementById('towel-card').style.display = 'flex'
})
document.getElementById('tc-back')?.addEventListener('click', () => {
  document.getElementById('towel-card').style.display = 'none'
  _showPauseMenu()
})
// FEAT-172 (owner, 2026-11-06): giving up while the truck is stranded is breaking down.
document.getElementById('tc-end')?.addEventListener('click', () => _endRun(recoveryCard(_recoveryState()).stuck ? 'broke' : 'towel'))
window.__board = () => offerBoard   // dev handle — test/cdp-smoke.mjs delivers the requisition (FEAT-146)
window.__worldCode = () => formatWorldCode(_seedString, activeWorld())   // dev handle — cdp-smoke names a failed step's world
window.__people = () => _guestFigure ? [..._figures, _guestFigure] : _figures   // dev handle — test/feat427-look.mjs
window.__poi = () => poiSystem      // dev handle — test/cdp-smoke.mjs drives at a barricade row (FEAT-154)
window.__towSeat = towSeat         // dev handle — cdp-smoke parks in a POI's park box (FEAT-178: the shop's lift) as a tow would

/** The run as plain data. putRun stringifies it at once, so live objects are read, never held. */
function _runSnapshot () {
  _flushParkSpend()   // DEC-289: a save is always parked — the board's log must carry this stop's spend
  const vs = vehicleState, p = vs.position, q = vs.quaternion
  return {
    seed: _seedString, world: activeWorld(), gearbox: _runGearbox,
    rules: _runRules, endlessWon: _endlessWon, towsUsed: _towsUsed,   // FEAT-296: the run's difficulty rows (an old save without them is Classic)
    day: daySystem.snapshot(), economy: runEconomy, inventory: runInventory,
    worldItems: runWorldItems.items,   // FEAT-143: a drop is player state (cold generation still holds)
    parts: partsSystem.snapshot(),   // fitted parts, every track's condition + durability, the flats
    damage: { toe: damageModel.toeOffsetDeg, camber: damageModel.camberOffsetDeg, engineTempC: damageModel.engineTempC },
    fuel: vs.fuel, odometer: gaugeCluster.odoMiles,
    runLog: runLog.series(),   // FEAT-376: the run log's series key (a few characters; the log itself stays in IndexedDB)
    pose: { p: [p.x, p.y, p.z], q: [q.x, q.y, q.z, q.w] },
    // The truck in motion: a resume picks the drive up mid-stride, crash included.
    motion: { v: vs.velocity.toArray(), w: vs.angularVelocity.toArray(), wheelOmega: vs.wheelOmega,
              strutComp: vs.strutComp, strutCompVel: vs.strutCompVel, steerAngle: vs.steerAngle,
              drivetrain: vs.drivetrain, ignition: vs.ignition, handbrake: vs.handbrake, parked: vs.parked },
    shelves: runShelves, paperTier: runPaper.tier,
    dialogueSeen: dialogueSystem.seen(), campPads: campSystem.camps(), board: _boardLog,
    camp: campSystem.camps().includes(_campUi?.site?.pad) ? { site: _campUi.site, fireOut: !!_campUi.fireOut } : null,   // the made camp the truck is held at
    // the worst day's own flags (FEAT-184): what the seen keys and the truck cannot say
    eve: { pump: _evePump && { done: _evePump.done }, fromM: _eveFromM, flat: _eveFlat, towed: _eveTowed, spare: _eveSpare, momOwes: _momOwes },
    job: _jobSnapshot(), paper: paperRouteSystem.snapshot(),   // FEAT-42 part 2: work in hand
    boss: _bossLive() || _bossLost,   // FEAT-326: an attempt is live; nothing more of it is saved (_bossTick)
    playedS: _playedS,   // FEAT-146: the summary's playtime
    waypoint: _waypoint && { x: _waypoint.x, z: _waypoint.z },   // FEAT-211: the player's pin (re-snapped and re-planned on resume)
    paint: _runPaint,   // FEAT-241: the run's factory paint id (null in the tutorial: the return rolls it)
    returnSeed: _returnSeed,   // FEAT-184 (DEC-158): the run's own world, while its tutorial plays on the tutorial seed
    slidesFired: [...rockslides.fired],   // DEC-425: the requisition lines that have had their rock slide (run progress)
  }
}

/** Write save `s` over the fresh run onRegionLive just built (the jalopy roll, the shelf seed, all of it). */
function _restoreRun (s) {
  _restoring = true
  _resumeHold = !!s.pose   // FEAT-184: a tutorial's load back (no pose, _returnToRunWorld) drives on at once
  daySystem.restore(s.day)
  _midnightDay = 0   // FEAT-148: the restored day is no midnight crossed
  Object.assign(runEconomy, s.economy)
  _playedS = s.playedS ?? 0
  inventorySystem.restore(s.inventory)
  _clearGround()
  restoreWorldItems(s.worldItems)   // FEAT-143: where the drops lay; the poll stands them back up
  partsSystem.restore(s.parts)
  damageModel.toeOffsetDeg.splice(0, 4, ...s.damage.toe)
  damageModel.camberOffsetDeg.splice(0, 4, ...s.damage.camber)
  damageModel.engineTempC = s.damage.engineTempC
  damageModel.publish(RANGER_PARAMS)
  vehicleState.fuel = s.fuel
  _sputtersHeard = s.fuel.sputters
  gaugeCluster.seedOdometer(s.odometer)
  Object.assign(runShelves, s.shelves)
  runPaper.tier = s.paperTier
  _renderPaperUI()
  dialogueSystem.restoreSeen(s.dialogueSeen)   // before the handoff, or the run intro plays again
  rockslides.fired = new Set(s.slidesFired ?? [])   // DEC-425
  if (s.eve) {
    const q = s.eve.pump && _gasShop()
    _evePump = q ? { q, done: s.eve.pump.done } : null
    _eveFromM = s.eve.fromM ?? null; _eveFlat = s.eve.flat; _eveTowed = s.eve.towed; _eveSpare = s.eve.spare
    Object.assign(_momOwes, s.eve.momOwes)
  }
  if (s.camp) for (const pad of s.campPads) {   // no camp up, no bench: a leftover one is free flat ground (_closeCampUi)
    roadSystem?.setCampPads(campSystem.makeCampAt(pad)); _refreshGroundAround(pad)
  }
  if (s.board) {   // null: a tutorial's load back keeps the fresh board onRegionLive built
    offerBoard = new OfferBoard({ seed: worldSeed, pois: poiSystem.list(), nowH: s.board.t0H,
                                  region: economySystem.terms().region })
    _boardLog = logBoard(offerBoard, s.board.t0H, s.board.events)
  }
  const job = s.job ? _resumeJob(s.job) : null   // the board replay left its offer taken; re-plan it
  if (s.paper) _resumePaper(s.paper)
  _bossLost = !!s.boss
  if (!s.pose) { _seatAt(_mom()); _restoring = false; return }   // DEC-158: where its tutorial ended (DEC-874: mom's, played or skipped)
  // The seat: the exact saved pose, put back the way a tow does it, so R still respawns where it did.
  // A seat is a fresh parked truck, so the motion goes back on top of it once it lands.
  const prev = _spawnOverride
  _spawnOverride = { align: false, saved: true, x: s.pose.p[0], y: s.pose.p[1], z: s.pose.p[2], quat: new THREE.Quaternion(...s.pose.q) }
  storySystem.notifyTeleport()
  void _reseatTruckAtSpawn().then(() => {
    _spawnOverride = prev
    const m = s.motion, vs = vehicleState
    vs.velocity.fromArray(m.v)
    vs.angularVelocity.fromArray(m.w)
    for (const k of ['wheelOmega', 'strutComp', 'strutCompVel']) vs[k].splice(0, 4, ...m[k])
    Object.assign(vs.drivetrain, m.drivetrain)
    Object.assign(vs.ignition, m.ignition, { event: null })   // a one-shot audio cue, never replayed
    vs.steerAngle = m.steerAngle
    vs.handbrake = m.handbrake
    vs.parked = m.parked
    // After the motion: a load starts at rest relative to the bed. A throw loses the load, never the
    // autosave (_restoring would stay set and the run would never be written again).
    if (job) try { _reloadCargo(job, s.job) } catch (e) { console.warn('[save] cargo reload failed', e) }
    if (_bossLost && !job?.load) void _loadFreight(BOSS_LOAD, FREIGHT[BOSS_LOAD].massKg)   // a failed attempt keeps the crew's load aboard
    if (s.waypoint) _setWaypoint(s.waypoint)   // FEAT-211: planned from the truck, so once it is seated
    if (_eveTowed && _flatOwed()) _towOwed = true   // towed, the tire not bought: the shop opens as it did off the tow (else only a fresh park would)
    if (s.camp) {   // still camped: its card, fire and gear, on the bench dug above (the seat closes every menu, so after it)
      const site = { ...s.camp.site, pad: campSystem.camps().at(-1) }
      _campUi = { mode: 'camp', site, moms: false, fireOut: s.camp.fireOut }
      _enterCampScene(site)
      if (s.camp.fireOut) campfire.setDead(true)
      _renderCampUI()
    }
    _restoring = false
  })
}

// The resume card: ANY key, click or pad input hands the frozen run back, and the same press drives.
// The listener only drops the hold and never eats the event, so a W that ends it is throttle on the
// first frame and a player caught mid-slide can steer out at once. Bare modifiers don't count (the
// Cmd of a Cmd-Tab away is not "resume"); nothing counts while the stage is still up.
function _endResumeHold () {
  if (!_resumeHold || _simHeld) return
  _resumeHold = false
  document.getElementById('resume-card').style.display = 'none'
}
window.addEventListener('keydown', e => { if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) _endResumeHold() }, true)
window.addEventListener('pointerdown', _endResumeHold, true)

document.getElementById('pm-save')?.addEventListener('click', () => {
  hintUse('saveExit')   // FEAT-395
  if (!_autosave()) {
    document.getElementById('pm-save-why').textContent = _saveExitBlock() ?? 'could not save — browser storage is blocked'
    return
  }
  runLog.on && runLog.event('saveExit', {})
  _backToMenu()   // FEAT-376: no download — the log's parts stay stored and the save names their series
})
// Story mode is opt-in from this menu ONLY — a first-time visitor lands in free roam and is
// never thrust into an unfinished mode. Switching the game mode also disables free-roam-only
// affordances (teleport), which is the point of _gameMode existing.
document.getElementById('pm-lab')?.addEventListener('click', () => {
  if (_labActive) { exitLab(); return }
  _exitScenario()
  if (missionSystem?.isActive()) missionSystem.exit()   // don't run a mission inside the lab
  // …nor a story run: its day clock, wallet and region wall would all stay live around a truck
  // teleported to the lab strip, and exitLab would then declare free roam inside an active story.
  if (storySystem.isActive()) storySystem.exit()
  enterLab()
})
// FEAT-43: pm-story is context-aware. From free roam it opens the seed prompt → StorySystem.enter()
// (the sandboxed gamemode). While story mode is active it reads "free roam" and exits the mode. It no
// longer launches the beta mission generator directly — that is now Quick Job (#quickjob-btn),
// surfaced inside story mode.
document.getElementById('pm-story')?.addEventListener('click', () => {
  if (storySystem.isActive()) {
    if (missionSystem?.isActive()) missionSystem.exit()
    _hidePauseMenu()
    storySystem.exit()
    if (_runEnded) _downloadRunLog()   // QUAL-41 LIFE-06: as pm-menu
    return
  }
  if (_labActive) exitLab()
  _exitScenario()
  _showMainMenu()
  _openSetup()   // FEAT-41: a story run starts from the setup page, wherever it is asked for
})
// (grid world's "grid world" / "return to world" buttons were removed with it — the lab's own
// toggle is the way in and out of a flat world now.)

// ── Free-cam "teleport here" button (feature/teleport) ────────────────────────────────────
// Drops the truck at the EXACT free-cam position (off-road / floating allowed) facing the camera
// heading, and sets that as the spawn. The button's visibility is driven by the render loop
// (shown only in free-cam, in free roam — isTeleportEnabled). T fires the same action while flying (pointer-lock hides
// the cursor, so the on-screen button is only clickable after releasing lock with Esc).
let _tpBtnShown = false   // tracks the teleport button's DOM display state (toggled on change in loop)
function _teleportToFreecam () {
  if (!isTeleportEnabled() || getCameraMode() !== 'freecam') return
  const p = getFreecamPosition()
  // Exact spot the camera is (off-road / floating allowed), level and facing the camera heading.
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), getFreecamYaw())
  teleportToPose(p.x, p.y, p.z, q)
  exitFreecam()   // drop straight into chase behind the truck at the new spot
}
document.getElementById('teleport-btn')?.addEventListener('click', _teleportToFreecam)

document.addEventListener('keydown', e => {
  // T → free-cam teleport (usable while pointer-locked, where the button can't be clicked).
  if ((e.key === 't' || e.key === 'T') && !e.ctrlKey && !e.metaKey) _teleportToFreecam()
  // FEAT-46's E-to-take-a-job key is GONE (owner, 2026-07-29): latching the parking brake beside a
  // marker is the trigger now — see _updateParkTriggers.
  //
  // Space closes the offer panel, same as clicking DECLINE (owner, 2026-07-29). The brake pull opened
  // it, so the brake release is the obvious way out — and vehicle.js drops the park latch on that
  // same tap, which leaves the truck ready to roll AND re-arms the trigger, so another pull re-offers.
  // preventDefault so the tap can't ALSO activate whichever panel button last took focus.
  // BUG-265 (owner, 2026-11-24): NOT the result card — the dinner invitation's decline used to be this tap too, so RB
  // (park) on it closed the card and took the cash before the owner could weigh it. A result card closes only on its own button.
  // DEC-873: on the pause menu Space is the handbrake alone: it neither presses the button that has focus nor answers a card behind the menu.
  if (e.key === ' ' && _pauseOpen) { if (e.target?.tagName === 'BUTTON') e.preventDefault(); return }
  if (e.key === ' ' && missionSystem?.state === 'offer') { e.preventDefault(); missionSystem.exit() }
  // BUG-95 (owner, 2026-10-26): the same tap on a camp card is its BACK — Esc / pad B's button: no
  // thanks, release the brake, drive off. A MADE camp has no back: leaving it is "break camp", which
  // the player picks, never a stray tap (_cardBackButton). Not mid-fade — the night is under way —
  // and not on key repeat, or a Space still held from the park would cancel the card it just opened.
  if (e.key === ' ' && !e.repeat && _campUi && !_campBusy) {
    const back = _cardBackButton()
    if (back) { e.preventDefault(); back.click() }
  }
  // Shift+R → set the spawn point to the truck's current pose (does not move the truck).
  if (e.shiftKey && (e.key === 'r' || e.key === 'R')) {
    if (isTeleportEnabled()) setSpawnHere()
  }
  // FEAT-144 / FEAT-143: G (pad D-pad ↓) — load a lost piece back in the bed, or pick an item up.
  if ((e.key === 'g' || e.key === 'G') && !e.repeat && !e.ctrlKey && !e.metaKey && e.target?.tagName !== 'INPUT') _pickUpNear()
})

// ── Esc handler — pause menu (D-17 / RESEARCH §Pitfall 3) ────────────────────
// Gate on the POINTER LOCK, not the camera mode: while locked, the browser consumes Esc to
// release the lock (acting here too caused the flash-open/close of Pitfall 3) — but an UNLOCKED
// freecam has no such conflict, and blocking Esc there just made the pause key feel broken
// (owner-reported). So: locked → let the browser release the lock; next Esc pauses, from any
// camera. (RESEARCH §Pitfall 3 / 07-PATTERNS.md §Esc/keyboard listener coexistence)
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return
  if (document.pointerLockElement) return   // this Esc is the browser's lock-release
  // FEAT-41: the seed dialog gets Esc FIRST, or it is a dead end. The input's own handler only
  // fires while the input has focus, and the stage guard below would otherwise swallow the key —
  // so a player who clicked away from the field had no way back out of the dialog at all.
  // Same semantics as the cancel button: backing out of a REFUSED story seed leaves story mode,
  // because the alternative is standing in a region the playability check just rejected.
  const seedModal = document.getElementById('story-seed-modal')
  if (seedModal && seedModal.style.display === 'flex') { _cancelSeedModal(); return }
  if (_runEndOpen || _tutCardOpen) return   // FEAT-146: the run is over — the card's one button is the way out (FEAT-184: the intro's card, its two)
  // BUG-119: Esc / pad B on the towel's confirm is its back — it fell through to the pause toggle, which showed the
  // menu over the still-open card, and the pad (menu-nav reads the card first) kept driving the card.
  if (document.getElementById('towel-card').style.display === 'flex') { document.getElementById('tc-back').click(); return }
  if (fuelStop.isOpen && _momMakesYouFill()) return   // FEAT-403 (FEAT-404 row 3): at mom's pump Esc neither leaves nor pauses — hold F
  // FEAT-90: an open damage screen takes Esc too — one press closes it, the next one pauses. FEAT-122 / SM-3: same rule for the
  // inventory and the shop (the map over it goes first). DEC-573: the cards, the Recovery card, the map and the job details are
  // the same walk (_topWindowClose), and B (key or pad) is the same BACK; only with nothing open does Esc pause.
  if (document.getElementById('pause-menu')?.style.display !== 'flex') { const close = _topWindowClose(); if (close) { close(); return } }
  // There is nothing to pause while the stage owns the screen — the sim is held, and the pause menu
  // is one of the panels body.stage-on hides, so it would open invisibly. Esc steps back out of the
  // settings page and is otherwise inert until the world is handed back.
  if (menuStage.isActive()) { _menuPageBack(); return }
  const el = document.getElementById('pause-menu')
  if (!el) return
  if (el.classList.contains('settings')) { _closeSettings(); return }   // Esc steps back to the pause list
  // Esc / pad B is the general BACK (owner, 2026-10-20): a card up steps back out of it, then the map
  // closes — only with neither does it pause. Not while paused: there Esc resumes, as before.
  if (el.style.display === 'none' || el.style.display === '') {
    _showPauseMenu()
  } else {
    _hidePauseMenu()
  }
})

// ── Logger key bindings (D-03 / D-02) ────────────────────────────────────────
// \ toggles frame recording; Ctrl+I opens the initial condition file picker.
// Capture context provider (Phase 4/5): supplies world + stream-history so the \ recorder writes a
// replayable kind:"event" capture on stop (see logger._downloadLog).
setCaptureContext(() => ({
  worldSeed,
  seedString:          _seedString,
  params:              RANGER_PARAMS,
  streamCenterHistory: _streamCenterRing.slice(),
  session:             _captureSession(),
}))

/**
 * Everything about the live session a bug report can use, as plain JSON — written into BOTH capture
 * kinds (P = place, \ = event) as `session` (owner, 2026-10-03: "the P dump should be giving us all
 * this info"). Each block is guarded so a system that is not up yet costs a null, never a throw.
 */
function _captureSession () {
  const vs = vehicleState
  const r3 = (v) => Math.round(v * 1000) / 1000
  const vec = (v) => v ? { x: r3(v.x), y: r3(v.y), z: r3(v.z) } : null
  const arr = (a, d = 3) => Array.isArray(a) ? a.map((v) => +(+v).toFixed(d)) : null
  const q = vs.quaternion
  const sc = roadStreamCenter()
  let hitches = null
  try { const h = perfHitchReport(); hitches = { frames: h.frames, thresholdMs: h.thresholdMs, quiet: h.quiet, hitches: h.hitches.slice(-20) } } catch { /* profiler off */ }
  return {
    capturedAt:   new Date().toISOString(),
    url:          location.href,
    uptimeS:      r3(performance.now() / 1000),
    simTimeS:     r3(simTime),
    gameMode:     _gameMode,
    quality:      _qualityName,
    cameraMode:   getCameraMode(),
    simHeld:      _simHeld,
    spawnOverride: _spawnOverride ? { align: _spawnOverride.align, x: r3(_spawnOverride.x), z: r3(_spawnOverride.z) } : null,
    truck: {
      position: vec(vs.position), velocity: vec(vs.velocity), angularVelocity: vec(vs.angularVelocity),
      quaternion: q ? { x: r3(q.x), y: r3(q.y), z: r3(q.z), w: r3(q.w) } : null,
      speedMs: r3(Math.hypot(vs.velocity.x, vs.velocity.y, vs.velocity.z)),
      steerAngle: r3(vs.steerAngle), throttle: r3(vs.throttle), brake: r3(vs.brake),
      handbrake: !!vs.handbrake, parked: !!vs.parked, ignition: vs.ignition?.state ?? null,
      gear: vs.drivetrain?.gear ?? null, engineRPM: vs.drivetrain ? Math.round(vs.drivetrain.engineRPM) : null,
      strutComp: arr(vs.strutComp), tireFz: arr(RANGER_PARAMS._tireFz, 0), wheelOmega: arr(vs.wheelOmega, 2),
      slipVel: arr(vs.slipVel, 2), rimForce: arr(vs.rimForce, 0), rimForceRoad: arr(vs.rimForceRoad, 0), bumpForce: arr(vs.bumpForce, 0),
      submerged: !!vs.submerged, mass: RANGER_PARAMS.mass,
    },
    damage: damageModel ? {
      enabled: !!DAMAGE_PARAMS.enabled,
      condition: Object.fromEntries(Object.entries(damageModel.condition).map(([k, v]) => [k, +v.toFixed(3)])),
      flat: damageModel.flat.slice(), engineTempC: +damageModel.engineTempC.toFixed(1),
      toeOffsetDeg: arr(damageModel.toeOffsetDeg, 2), camberOffsetDeg: arr(damageModel.camberOffsetDeg, 2),
    } : null,
    story: storySystem ? {
      active: storySystem.isActive(), entering: storySystem.isEntering(), phase: storySystem._phase ?? null,
      region: storySystem.region?.() ?? null, day: daySystem?.day?.() ?? null,
      mission: missionSystem ? { state: missionSystem.state ?? null } : null,
      paperRoute: paperRouteSystem?.isActive?.() ?? null,
    } : null,
    streaming: {
      streamCenter: sc ? { x: r3(sc.x), z: r3(sc.z) } : null,
      terrain: terrainSystem ? {
        chunks: terrainSystem._chunkMap.size, ring: terrainSystem._ringRadius, warm: terrainSystem._warmMargin,
        ringSettled: terrainSystem.isRingSettled(), filling: terrainSystem.isFilling(),
      } : null,
      road: roadSystem ? {
        radius: roadSystem._proto.radius, runs: roadSystem._network.size, networkRev: roadSystem._networkRev,
        generation: roadSystem.roadGeneration(), routeEpoch: roadSystem.routeEpoch(),
        center: roadSystem._networkCenter ? { x: r3(roadSystem._networkCenter.x), z: r3(roadSystem._networkCenter.z) } : null,
        lastAdoptDirty: roadSystem.lastAdoptDirty()?.length ?? 0,
      } : null,
      netClient: netClient ? {
        active: netClient._active ? { id: netClient._active.id, reason: netClient._active.reason, x: r3(netClient._active.x), z: r3(netClient._active.z), radius: netClient._active.radius } : null,
        queued: netClient._queue.length,
      } : null,
      roadTiles: roadMeshSystem ? { built: roadMeshSystem._tileMeshMap.size, pending: roadMeshSystem._pendingQueue.length } : null,
      props: propSystem ? { chunks: propSystem.liveChunkCount(), queued: propSystem._scatterQueue.length, scattering: !!propSystem._activeScatter } : null,
      shadowBake: shadowBake ? { enabled: shadowBake.enabled, pendingTiles: shadowBake._dirty.length } : null,
    },
    sky: skySystem ? { hour: +SKY_CYCLE.hour.toFixed(2), playing: !!SKY_CYCLE.playing, sun: vec(skySystem.sunDirection) } : null,
    perf: hitches,
  }
}

// ── Hidden-tab mute ───────────────────────────────────────────────────────────
// A hidden tab stops rAF, so update*Audio() stops being called and every gain FREEZES at its last
// value — a tab left mid-throttle would drone at that RPM forever. Nothing fed from the frame loop
// can fix a loop that isn't running, so the shared AudioContext is suspended instead. (Menus and
// frozen pauses are silent by a different route: see `heard` in the frame loop.)
document.addEventListener('visibilitychange', () => setAudioPageActive(!document.hidden))

// FEAT-23: WebAudio may only start inside a user gesture (browser autoplay policy). ANY gesture
// counts — a click too: a resumed run is reached by mouse alone (continue → resume) with the engine
// already idling, and a keydown-only unlock left it silent until the first key. Idempotent.
function _unlockAudio () { ensureEngineAudio(); ensureKnockAudio(); ensureReverseWhine(); ensureTireAudio(); ensureWindAudio(); ensureAmbientAudio(); ensureSamples() }
// BUG-239: window + capture, so no menu / card handler (menu-nav.js and the dialogue card stopPropagation on the
// keys a keyboard-only player uses) can swallow it. It stays armed until the context reports `running`: a key the
// browser does not count as a gesture (Escape) leaves it suspended, and the next key resumes it.
for (const ev of ['keydown', 'pointerdown', 'touchstart']) {
  window.addEventListener(ev, function unlock () {
    _unlockAudio()
    if (getAudioContext(false)?.state === 'running') window.removeEventListener(ev, unlock, true)
  }, true)
}

document.addEventListener('keydown', e => {
  if (e.key === '\\') toggleRecording()
  if (e.key === 'i' && e.ctrlKey) openInitialCondition(vehicleState, RANGER_PARAMS)
  // 'p' = MARK THIS PLACE: write a kind:"place" capture at the truck — the replayable spatial bug
  // report (kink / fold / grade / tear). test/replay.mjs rebuilds the road here from seed+params and
  // diffs what the game observed. Supersedes the old road-run-dump (geometry lives in the capture).
  if (e.key === 'p' && roadSystem && !_labActive) {
    // Mark from the freecam when it's active (lets you fly to a defect and capture it), else the truck.
    const markPos = getCameraMode() === 'freecam' ? getFreecamPosition() : vehicleState.position
    const px = markPos.x, pz = markPos.z
    // Optional terrain side of `observed` (verified once terrain-headless lands, Phase 5).
    // wheelGroundY only makes sense at the truck — in freecam the truck isn't at the mark, so skip it.
    let terrainSample = null
    if (terrainSystem) {
      let wheelGroundY = null
      if (getCameraMode() !== 'freecam') {
        wheelGroundY = []
        for (let i = 0; i < 4; i++) { const hub = getWheelPosition(i, vehicleState, RANGER_PARAMS); wheelGroundY.push(terrainSystem.analyticHeight(hub.x, hub.z)) }
      }
      terrainSample = { groundY: terrainSystem.analyticHeight(px, pz), wheelGroundY }
    }
    const capture = buildPlaceCapture({
      roadSystem, worldSeed, seedString: _seedString, params: RANGER_PARAMS,
      mark: { x: px, z: pz }, streamCenterHistory: _streamCenterRing.slice(), terrainSample,
      session: _captureSession(),
    })
    downloadJSON(capture, 'autos-capture-' + Date.now() + '.json')
    console.log(`[capture] place @(${px.toFixed(1)},${pz.toFixed(1)}) run ${capture.place.observed.runKey} gradeY ${capture.place.observed.gradeY?.toFixed(2)} minR ${capture.place.observed.minRadius?.toFixed(1)}`)
  }
})

// ── Game loop ─────────────────────────────────────────────────────────────────
// Fixed-timestep accumulator (RESEARCH §Pattern 2, gafferongames.com/post/fix_your_timestep/)
// PHYSICS_DT = 1/60s; MAX_FRAME_TIME = 0.25s (T-01-04: spiral-of-death mitigation)
let _handbrakeWas = false   // FEAT-344: the handbrake lever's last state, for its pull / release takes
let _ignEdge = null   // S-61: the ignition catch edge, latched per step, played once per frame
let _catchEarly = false   // BUG-294: the catch take already started ahead of the sim's catch (STARTER_TRIM.catchShiftS < 0)
// PERF-48 (DEC-185): the frame cap. rAF (requestAnimationFrame, the browser's once-per-display-refresh
// callback) fires at the display's rate: 120 on a ProMotion screen. A capped frame that is not yet due
// returns before doing anything, so the whole frame (physics, streaming, render) waits for the next due
// one. Physics loses nothing: the accumulator adds up wall time, so the next drawn frame runs every
// PHYSICS_DT step owed (two per frame at 30 fps). `_frameDue` (made beside the menu stage, which shares it) draws every Nth
// refresh, so the gaps are even: src/frame-cap.js.

// FEAT-365 (DEC-637): the show on the menu world — the stage's beats (src/stage.js dropBedRock, SHOW) played by the REAL truck
// in the real physics world. On its first frame: the shot's lens and the place's sky clock; the camera fixed once from the seat
// (data/menu-places.js MENU_CAM, so it frames the truck the way the stage frames its own); the truck parked where the seat put it,
// engine off: already at rest on its struts, no drop (PERF-58, owner 2026-12-21: the world must not drop the truck again). DEC-817 (owner, 2026-12-22: "put the rock back under the tire … on the camera side"): the stage's lift rock sits in the shoulder under
// the front-left wheel (the camera's side: MENU_CAM looks at that wheel), built and settled onto behind the stage, so there is still no drop.
// Each frame the world sim stays HELD (no input, no game systems): this steps the truck alone, like the stage, on the world's
// wheel contacts, and drops the bed rocks on the stage's clock. Off (a load or the world takes the screen): the bed rocks are
// removed, the lens and clock put back; the truck is the next seat's to place (every game start reseats it).
const _mcLocal = menuCamLocal(RANGER_PARAMS), _mcBodyY = computeStaticEquilibrium(RANGER_PARAMS).bodyY
// DEC-640/641: the menu camera drags with the mouse (and the pad's right stick), parallax and bed-pivot slide included,
// exactly as the old stage did: ONE implementation, createMenuOrbit in src/stage.js (the shot is the same ~6.8 m).
const _drag = createMenuOrbit(() => !!_show)
// PERF-58 (owner, 2026-12-21: no drop): the seat stands the truck on the road's TOP (_groundSampleY), and the menu place is
// the shoulder, ~0.18 m lower, so a truck shown at the seat fell that far on the first frames. Once the scene is built, the
// truck is parked and stepped HERE, behind the stage, until it is at rest on the real colliders; the menu world shows from
// the next frame. Called after the frame's render, so a frame never flips from stage to world half way (the old first frame
// drew the world before _menuShow had placed the camera: a sky-and-tree-trunks view from under the ground).
const SETTLE_V = 0.01, SETTLE_N = 30, SETTLE_MAX = 600   // m/s and rad/s held for 0.5 s; at most 10 s of sim
let _liftRock = null   // DEC-817: the menu world's lift rock { mesh, body, proud } while the menu shows; _menuShow(false) removes it
const _showContacts = (cx, cy, cz, r, footprint, axle) => {   // the world's wheel contacts + the lift rock (a static body: queryContacts cannot see it)
  const hits = queryContacts(cx, cy, cz, r, footprint, axle)
  for (const h of physicsEngine.contactSphere({ x: cx, y: cy, z: cz }, r, { collidesWith: GROUP_STATIC })) {
    if (h.body === _liftRock?.body) hits.push({ normal: h.normal, depth: h.depth, contactPoint: h.contactPoint, sizeR: h.sizeR })
  }
  return hits
}
function _menuSettle () {
  if (_menuBuilt || !_menuWorld || !_menuOpen || !_worldInit || !_menuSceneBuilt() || !_menuWarm()) return
  const vs = vehicleState
  if (!_liftRock) {
    const fl = new THREE.Vector3(_mcLocal.target.x, 0, _mcLocal.target.z).applyQuaternion(vs.quaternion).add(vs.position)
    _liftRock = buildLiftRock(physicsEngine, scene, fl.x, terrainSystem.analyticHeight(fl.x, fl.z, _qcHintAt(fl.x, fl.z)), fl.z)
    vs.position.y += _liftRock.proud   // start clear of the rock; the settle below lowers the truck onto it, unseen
  }
  vs.velocity.set(0, 0, 0); vs.angularVelocity.set(0, 0, 0)
  vs.ignition = makeIgnitionState(IGN_OFF); vs.drivetrain.engineRPM = 0   // a truck that has been sitting (stage.js reset)
  vs.handbrake = true; vs.parked = true; vs.throttle = 0; vs.brake = 0; vs.steerAngle = 0
  let n = 0, still = 0
  while (still < SETTLE_N && n < SETTLE_MAX) {
    debrisSystem.beforeStep(vehicleChassis, DEFAULT_VEHICLE_MODEL.bed ?? null)
    stepPhysics(vs, RANGER_PARAMS, PHYSICS_DT, _showContacts, engineCtx)
    n++
    still = vs.velocity.length() < SETTLE_V && vs.angularVelocity.length() < SETTLE_V ? still + 1 : 0
  }
  perfMark(`menu: truck settled in ${n} steps`)
  _menuBuilt = true
  _showBegin()   // the lens, the clock and the shot set a frame ahead, so the first world frame is already the menu's
}
function _showBegin () {
  const p = vehicleState.position, q = vehicleState.quaternion
  const at = (v) => new THREE.Vector3(v.x, v.y - _mcBodyY, v.z).applyQuaternion(q).add(p)   // truck-local over the ground → world
  const eye = at(_mcLocal.eye), target = at(_mcLocal.target)
  _show = { fov: camera.fov, hour: SKY_CYCLE.hour, eye, target, rocks: [], t: 0, acc: 0, x0: p.x, z0: p.z }
  camera.fov = MENU_CAM.fov; camera.updateProjectionMatrix()
  skySystem.setTimeOfDay(MENU_PLACE.hour)
}
function _menuShow (on, dt) {
  if (!on) {
    _drag.reset()
    if (_liftRock) {
      scene.remove(_liftRock.mesh); _liftRock.mesh.geometry.dispose(); _liftRock.mesh.material.dispose()
      physicsEngine.destroyBody(_liftRock.body); _liftRock = null
    }
    if (!_show) return
    debrisSystem.remove(_show.rocks)
    camera.fov = _show.fov; camera.filmOffset = 0; camera.updateProjectionMatrix(); skySystem.setTimeOfDay(_show.hour)
    _show = null
    return
  }
  if (!_show) _showBegin()   // normally already begun by _menuSettle, the frame before
  // The stage's catch-up policy: at most 4 steps a frame, the rest dropped (slow motion, never a burst).
  _show.acc = showSteps(_show.acc, dt, () => {
    debrisSystem.beforeStep(vehicleChassis, DEFAULT_VEHICLE_MODEL.bed ?? null)
    stepPhysics(vehicleState, RANGER_PARAMS, PHYSICS_DT, _showContacts, engineCtx)
    _show.t += PHYSICS_DT
    const i = _show.rocks.length
    // BUG-318: no rocks onto a strapped load (the boss's kit after a win; owner: "We don't need the rocks"). They land on
    // its bounding box, and a pile on a body welded to the parked truck creeps (mm headless) where either alone holds still.
    if (!_freight && i < SHOW.rockN && _show.t >= SHOW.rocksAt + i * SHOW.rockGap) { const b = dropBedRock(debrisSystem, vehicleState, i); if (b) _show.rocks.push(b) }
  })
  const lens = menuLensShiftMm(window.innerWidth, window.innerHeight, uiZoom())   // follows a resize and the UI size
  if (camera.filmOffset !== lens) { camera.filmOffset = lens; camera.updateProjectionMatrix() }
  _drag.update(camera, _show.eye, _show.target, vehicleState.position, vehicleState.quaternion, dt)
}

// FEAT-411 (owner, art pass item 24: "put the shop on one side of the screen and show the truck on the other side"): while an
// auto shop's screen is open, a lens shift puts the view's look point (the truck: the bay's views and the orbit all look at
// it, onView above) in the middle of the screen left of the card, so a hovered part's live fit (ServiceCenter.preview: the
// lift kit, sport springs, a tire) shows on a truck the card does not cover. The same optics as the menu's shift
// (data/menu-places.js menuLensShiftMm): three.js moves the frustum by filmOffset / filmWidth of the near plane, so putting
// the axis at a fraction c of the frame width is (0.5 - c) x filmWidth x 2 tan(fov / 2) x aspect mm. Measured off the card
// each frame, so a resize, the UI size and the narrow chooser card all follow. A card that leaves under a quarter of the
// screen (a narrow window) keeps the centred view. The dyno panel (power items only: nothing on the truck changes) sits over
// the free half's right side. Off: back to 0, once (the menu show owns the lens while it is up).
let _shopLensOn = false
function _shopLens () {
  const on = serviceScreen.isOpen && !serviceScreen.store && !_menuWorldShown()
  if (!on && !_shopLensOn) return
  _shopLensOn = on
  const left = on ? serviceScreen.card.getBoundingClientRect().left : 0, w = window.innerWidth
  const lens = left > 0.25 * w ? (0.5 - left / 2 / w) * camera.getFilmWidth() * 2 * Math.tan(camera.fov * Math.PI / 360) * camera.aspect : 0
  if (camera.filmOffset !== lens) { camera.filmOffset = lens; camera.updateProjectionMatrix() }
}

function loop (t) {
  requestAnimationFrame(loop)
  // FEAT-41: one rAF loop, not two. The stage has been animating on its own since just after the renderer was made; from
  // here it is a passenger and this loop drives it. BEFORE the cap, which the two share: the stage's callback runs first in
  // a frame, so while it lived every frame was already taken and this loop was never due (a new game hung on "building the region").
  menuStage.stopStandalone()
  if (!_frameDue(t, _settings.frameCap)) return
  if (_fpsTick) _countFrame(t)   // FEAT-432
  perfFrameBegin()   // PERF-26: closes out the previous frame's attribution, arms this one (no-op unless ?hitch)
  if (!_firstFrameMarked) {
    _firstFrameMarked = true
    // S-65: currentTime was stamped at module evaluation, seconds before the top-level awaits let
    // this loop start — the first frame would owe a clamped 0.25 s (15 catch-up steps under ?nomenu).
    currentTime = performance.now() / 1000
    perfMark('first animate frame')  // D-arc
    // PERF-30's boot-splash hide normally fires from the stage's first painted frame (so the splash
    // never lifts onto an empty canvas). This is the fallback for the one case that cannot: the
    // stage failed to build at all. Without it a stage-side error would leave the splash up forever
    // over a perfectly playable game.
    const bl = document.getElementById('boot-loading')
    if (bl) bl.style.display = 'none'
  }

  const newTime = performance.now() / 1000
  let frameTime = newTime - currentTime
  currentTime = newTime

  // Clamp: prevents catch-up loop when tab was hidden or frame spiked (T-01-04)
  if (frameTime > MAX_FRAME_TIME) frameTime = MAX_FRAME_TIME

  // FPS EMA — smooth the per-frame time to avoid noisy readout.
  // alpha=0.1 gives ~1s smoothing window at 60 fps (10 frames half-life).
  // Guard: skip first frame where _fpsLastTime=0 (frameTime would be garbage).
  if (_fpsLastTime > 0 && frameTime > 0) {
    const instantFps = 1 / frameTime
    _fpsEma = _fpsEma * 0.9 + instantFps * 0.1
    if (_PROF) perfFrameDt(frameTime * 1000)   // PERF-08: dt ring buffer (post-clamp dt is fine — clamp only fires on tab-hide spikes)
  }
  _fpsLastTime = newTime

  accumulator += frameTime * film.timeScale()   // FEAT-399: slow-mo / pause scale the INPUT; the physics step stays PHYSICS_DT
  // FEAT-41: sim hold. Zeroing the accumulator is not optional — leaving the debt to grow while the
  // menu is up would fire a spiral of catch-up steps the instant the world was handed back.
  // The interpolation pose must follow too. With no step running, _prevRenderPos is never refreshed,
  // and at alpha 0 the render pose IS _prevRenderPos — so a reseat behind the stage (story entry,
  // free-roam reseed) left the rendered truck, and the terrain ring streaming around it, parked at the
  // OLD spawn for the whole load (measured 2026-09-22: ring built ~280 m from the truck, then
  // rebuilt from scratch the moment the stage lifted).
  if (_simHeld || _genHold || _heldPause()) {   // PERF-33: the freeze guard holds the sim the same way
    accumulator = 0
    _prevRenderPos.copy(vehicleState.position)
    _prevRenderT = simTime
    _prevRenderQuat.copy(vehicleState.quaternion)
    daySystem.finishBlink(frameTime)   // BUG-340: no step runs, so a lid caught mid-blink (mom's door: _stampRun crosses into tired under her card) stayed shut till the card was turned
  } else if (storySystem.isActive() && !storySystem.isEntering() && !_pauseOpen && !_runEnded) {
    _playedS += frameTime   // FEAT-146: playtime — a live run, not paused (the clamp drops a hidden tab's gap)
  }
  if (!(_simHeld || _genHold || _heldPause())) _cardS += frameTime
  // FEAT-403 (DEC-778): a tutorial stamp's run-up goes on real time, not the sim step — a stamp lands while a held card (Katie's
  // talk at camp) holds the sim, and the old jump landed then too. Only the pause stops it.
  if (!_pauseOpen && !_runEnded && storySystem.isActive() && !storySystem.isEntering()) _stampRun(frameTime)
  if (_pauseOpen) _syncPauseSave()   // save & exit follows the brake while the menu is up
  damageHUD.update(frameTime)   // SM-3 diagnostic readout — returns on the first line while hidden
  damageScreen.update(frameTime)   // FEAT-90: alert detection + icon tint at 10 Hz
  inventoryScreen.update()         // FEAT-122: the park zone's lock; closes when the truck drives off
  // FEAT-212: a full cart holds the brake (mom's pump does the same): the lever asks for checkout or discard, then lets go.
  if (serviceScreen.isOpen && !vehicleState.parked && serviceCenter.cart.length) { vehicleState.parked = true; serviceScreen.leave(() => { vehicleState.parked = false }) }
  serviceScreen.update()           // SM-3: closes when the truck drives off
  _fragileBlink(frameTime)   // FEAT-97: the load's red hit blink fading out
  _questMark()   // FEAT-288 P5: the tutorial's quest item, beam and pulse
  _updateFragileG(frameTime)   // FEAT-139: the fragile load's felt-g bar

  // PERF-26: bucket the whole fixed-step block. Without it the catch-up substeps a hitch frame owes
  // (a 150 ms frame is followed by one paying ~9 physics steps) land in no bucket at all, and the
  // hitch report shows a fat frame with nothing explaining it.
  const _ptP = performance.now()
  while (accumulator >= PHYSICS_DT) {
    // Story-mode countdown hold — set BEFORE updateVehicle, which is where handbrake is computed.
    // (The old approach re-latched vehicleState.parked AFTER updateVehicle had already computed
    // handbrake=false for the step, so the countdown never actually held and the player could
    // drive off mid-count.) The hold forces the handbrake only: revving against it is allowed,
    // and the release at zero is the launch.
    // FEAT-45: the camp UI holds the truck too. You could previously drive away from the camp
    // screen (owner, 2026-07-30) — every camp face is a near-stopped surface by SM-INV-3, so any of
    // them being up means the truck stays put. Same mechanism as the countdown: the handbrake is
    // forced, revving against it is allowed, and dropping the hold on break camp is a clean release
    // — W then behaves exactly as it does when you pull away from a mission launch, because the
    // player's own parking-brake latch (the thing that opened the dialogue) is still underneath it.
    setLaunchHold(!!missionSystem?.isHeld() || scenarioSystem.isHeld() || !!_campUi || _campBusy)
    setParkLock(_parkLocked())   // FEAT-194 part 2: a parked menu is up
    setThrottleCut(_flatOwed())   // FEAT-217 (DEC-272): the tutorial's flat stops the truck until the tire is fixed — the tutorial only

    autoDrive.step(vehicleState, PHYSICS_DT)   // FEAT-293: the AI's controls for this step (off: returns at once)
    const resetRequested = updateVehicle(vehicleState, RANGER_PARAMS, PHYSICS_DT)
    // A camp card stands on the latch that opened it: a Space that did not close the card (the sleep timer's "back", a made
    // camp, "leave" locked under mom's alarm card) must not let it go. It did, and her breakfast, which waits for a parked truck, never came.
    if (_campUi) vehicleState.parked = true
    // S-61: stepIgnition clears ignition.event at the top of EVERY step, so on a 2+ step frame a
    // catch on step 1 is gone by the time the frame reads it. Latch the edge here, per step.
    const ignEv = vehicleState.ignition?.event
    if (ignEv === 'catch') { _ignEdge = ignEv; padHit('engineStart') }
    else if (ignEv === 'shutoff' && seized(vehicleState)) { _ignEdge = 'seize'; padHit('engineSeize') }
    else if (vehicleState.ignition?.keyOff) _ignEdge = 'keyoff'   // FEAT-344: the key turned off (a stall or an empty tank is no keyoff)   // FEAT-162: the running engine seized
    if (resetRequested) {
      runLog.on && runLog.event('reset', { camped: !!_campUi })   // FEAT-242: R pressed
      // R-12: R while camped breaks camp first — the same close the dialogue's "break camp" button
      // runs (un-digs the pad, hides the fire, drops the camera focus, releases the FEAT-118 clock
      // hold). A fade in flight checks that its dialogue is still up, so this is safe mid-fade too.
      if (_campUi) _breakCamp()
      // R re-seats the truck to a driveable state ONLY — it does NOT touch any tunable
      // params or slider values. All tuning (vehicle AND terrain) stays exactly as set;
      // a full page reload is the only way to revert params to file defaults.
      // Phase 7 (D-15): canonical re-seat via resolveSpawn + analyticHeight ground-probe.
      // _reseatTruckAtSpawn() replaces the former inline reset block — picks a low-slope spawn
      // using the current worldSeed, seats at static equilibrium height, zeros all motion.
      // Async since QUAL-14 (spawn bands warm on the worker pool); fire-and-forget — with the
      // route cache warm this resolves within a frame or two.
      // FEAT-62: inside a scenario R is RESTART — the same seat plus a fresh count and clean gates.
      if (scenarioSystem.isActive()) void _restartScenario()
      else if (_paperScenario) _restartPaperScenario()   // FEAT-62: back to Larry's, same rung
      else if (_barrelCube) _buildBarrelCube(_barrelCube.side, _barrelCube.count)   // a fresh cube AND a fresh run-up
      else if (_tutDrive()) _resetToRoad()   // FEAT-170: the tutorial puts you back on the road
      else if (_bossLive()) _bossFail('reset')   // FEAT-326 (owner, 2026-11-23): a reset during the boss fails the attempt: back at the camp
      else void _reseatTruckAtSpawn()
    }

    // FEAT-31: lab gate crossings. One segment test per gate, clocked off the fixed step so a
    // frame spike can't skip a gate the truck actually drove through.
    if (_labActive) labSystem.update(PHYSICS_DT)

    // Story mode (beta): countdown tick + arrival check. Two distance checks — no routing, no
    // par math (that ran once at mission-offer time). Clocked off the fixed step, not wall time.
    // FEAT-113: the day clock steps HERE, inside the fixed step, so the mission clocks below read
    // a world clock that has moved exactly this step — arrival grades on this step's time, and the
    // driven trace never stamps two rows with one time. Fixed-step also means a PERF-32 overload
    // (dropped catch-up steps, slow motion) never bills world time for road the truck did not drive.
    // FEAT-118: a pitched camp (or mom's) is a planning pause — idle there, the clock and energy
    // hold until an action (sleep, break camp) spends or resumes it. The confirm face is not camp yet.
    // SM-3: browsing the service center is free — its work adds its own hours (owner, 2026-10-20).
    // FEAT-170: the opening's evening is a safe drive — the clock, energy and hunger hold until mom's.
    // FEAT-194 part 3: the parking brake's latch holds it too (no time passes while parked). One rule: day.js clockHeld.
    // DEC-289 (owner, 2026-11-15): the latch holds the WORLD clock, not the job in hand — a parked step spends the job's
    // time at the driving rate (its elapsed, rank and deadline), whichever hold also applies (a parked menu included).
    // BUG-241 (DEC-497): the map opened at rest holds the world clock, exactly when it holds the handbrake (_parkLocked); the job's own time runs on as under the latch.
    const _mapHold = map2d.isOpen() && _mapAtRest
    // BUG-278: a held clock skips update(), which freezes a lid caught mid-blink shut; finishBlink steps the envelope alone.
    if (!clockHeld(!!_campUi && _campUi.mode !== 'confirm', serviceScreen.isOpen, _tutDrive() && !_tutJobOn(), vehicleState.parked, _mapHold)) daySystem.update(PHYSICS_DT)   // FEAT-395: her job runs on the world clock; DEC-720: parked, the free-roam rule (held, the job spends it below)
    else if (_tutDrive() && !vehicleState.parked && daySystem.stage() === 'sleepy') daySystem.blinkOnly(PHYSICS_DT)   // DEC-357: blinks, never a doze
    else { daySystem.finishBlink(PHYSICS_DT); if (vehicleState.parked || _mapHold) _spendParked(PHYSICS_DT / secPerGameH()) }
    // FEAT-230 slice 2: the fresh clock follows the world clock, sleeps and skips too. DEC-339 (draft): it holds for the
    // whole tutorial, as wear does (DEC-151) — mom's packed lunches (fresh 24 h) must still be there at the next
    // morning's breakfast, 24 h after the firing.
    inventorySystem.tick(daySystem.clockH(), _inTutorial())
    if (!vehicleState.parked && !_mapHold && _parkSpend.size) _flushParkSpend()
    if (missionSystem?.isActive()) {
      missionSystem.update(PHYSICS_DT)
    }
    // FEAT-61: the start threshold, then the route's clock. One distance check or one add — same
    // discipline as above, and clocked off the fixed step so a frame spike can neither stretch the
    // elapsed time nor skip the line that starts it.
    if (paperRouteSystem.isCarrying()) paperRouteSystem.update(PHYSICS_DT)
    // FEAT-62: the scenario's countdown, clock and line crossings — same fixed-step discipline.
    if (scenarioSystem.isActive()) scenarioSystem.update(PHYSICS_DT)

    _prevRenderPos.copy(vehicleState.position)
    _prevRenderQuat.copy(vehicleState.quaternion)
    _prevRenderT = simTime

    // FEAT-06b: bush soft-drag — a capped, velocity-opposing resistive force while the chassis
    // overlaps a bush volume (never a hard contact). Applied as an impulse on the body velocity
    // each physics step: dv = F/m · dt. propSystem caps F at collision.bush.fMax (~200 N) so it's a
    // felt drag, not a stop. No-op (returns 0) when no bush overlaps the CG.
    if (!_labActive && propSystem) {
      const p = vehicleState.position, v = vehicleState.velocity
      const f = propSystem.bushDragForce(p.x, p.y, p.z, v.x, v.y, v.z, _bushDragF)
      const inBush = !!(f.x || f.y || f.z)
      if (inBush && !_bushWas) playBushCrash(Math.hypot(v.x, v.z))   // FEAT-345: one crash per entry
      _bushWas = inBush
      if (inBush) {
        const k = PHYSICS_DT / RANGER_PARAMS.mass
        v.x += f.x * k; v.y += f.y * k; v.z += f.z * k
      }
    }

    // FEAT-36: debris pre-step — render snapshot + cargo-in-bed bullet flag (see debris.js).
    debrisSystem.beforeStep(vehicleChassis, DEFAULT_VEHICLE_MODEL.bed ?? null)
    hiLift.step(vehicleState, RANGER_PARAMS.mass + (RANGER_PARAMS.stowedKg || 0) + (RANGER_PARAMS.fittedKg || 0), PHYSICS_DT, _now())   // FEAT-138
    const _galBefore = vehicleState.fuel.gal   // FEAT-184: the evening burns none (put back after the damage step)
    _fragilePre()    // BUG-166: the fragile load's velocity before the step, for its felt g
    stepPhysics(vehicleState, RANGER_PARAMS, PHYSICS_DT, queryContacts, engineCtx)
    stepCockpitHead(vehicleState, PHYSICS_DT)   // FEAT-425: the driver's head, reading the step only
    _paperStep()     // FEAT-277: thrown papers settle and score on the step that stopped them
    _haulStep()   // FEAT-88: the haul load drops on the fixed step, like everything that touches physics
    _fragileStep()   // FEAT-97: the fragile load's shocks, on the step that produced them
    _looseStep()     // the loose load: out of the bed, the job waits for it (FEAT-144)
    // SM-3: integrate component wear on the SAME fixed step the physics ran, so condition is
    // framerate-independent like everything else (INFRA-03 determinism). Reads the honest signals
    // stepPhysics just published; writes the effect multipliers the NEXT step will read.
    // Fold the engine's wheel-core contacts into rimForce BEFORE the damage step reads it — the
    // soft path wrote its own rim contacts during stepPhysics and this maxes on top.
    const hit = readRimStrikes(physicsEngine, vehicleChassis, vehicleState.rimForce, PHYSICS_DT, vehicleState.rimHazard)
    damageModel.tireCondCap = tireCondCap(TRUCK, (_freight?.massKg ?? 0) + _carriedKg())   // FEAT-112: an overloaded bed pops tires (FEAT-122: stowed kit counts)
    damageModel.held = _inTutorial() || _rulesNow().damage === 'none'   // FEAT-184 (DEC-151): no wear and no impact damage for the whole tutorial (the feedContact below too); FEAT-296: nor with damage none
    damageModel.step(vehicleState, RANGER_PARAMS, PHYSICS_DT)
    if (_tutDrive()) vehicleState.fuel.gal = _galBefore   // FEAT-184 (DEC-151): …and the tutorial burns no fuel ("fuel disabled"); the pump below still fills
    _stepFuelStop(PHYSICS_DT)   // FEAT-50: an open pump fills on the fixed step (pauses with the game)
    // SM-3: one bang per puncture. Drained rather than polled so a tire that pops during a
    // catch-up burst of physics steps still gets exactly one.
    if (damageModel.popped.length) { damageModel.drainPops(); playTireBlowout(); padHit('blowout'); noteHit(0.8) }
    // FEAT-120: the contact one-shots read the same per-step peaks the damage step just priced.
    stepContactAudio(vehicleState, RANGER_PARAMS._tireFz, PHYSICS_DT)
    if (pad.present) stepPadRumble(vehicleState, RANGER_PARAMS, damageModel.flat, _looseSurfaceFactorAt(vehicleState.position.x, vehicleState.position.z), PHYSICS_DT)   // FEAT-247 / BUG-206: slip, a jolt, loose-surface texture, a flat, a bent wheel
    // FEAT-126: a shift forced with the clutch in grinds, and is a damage event in its own right. Its
    // 2 % wear is under the damage screen's per-sample drop threshold, so it raises the alert here,
    // like a landed impact does below.
    if (vehicleState.drivetrain?.missShift) {
      playGearGrind(vehicleState.drivetrain.engineRPM)
      padHit('missShift')
      if (DAMAGE_PARAMS.enabled && !damageModel.held) damageScreen.alert()
    }
    // SM-3 collision damage: hand the hardest contact on the chassis this step (`hit`, read with
    // the rim strikes above) to the damage model, which decides whether that is an impact (see
    // feedContact — a contact is not).
    // classifyImpactRegion turns the body-local point/normal into an armor region and returns null
    // for ground contacts, so driving over terrain never registers as a crash.
    {
      const landed = damageModel.feedContact(
        classifyImpactRegion(hit.point, hit.normal), hit.impulse, RANGER_PARAMS.mass, PHYSICS_DT,
        vehicleState.velocity)
      if (landed) { damageHUD.noteImpact(landed); damageScreen.alert(); playImpact(landed.v); padHit('impact', Math.min(1, landed.v / 20)); noteHit(Math.min(1, landed.v / 20)) }   // FEAT-247: Δv 20 m/s (45 mph) = full
      // FEAT-146: death (SM-INV-1) — a live story run ends on its first fatal hit.
      if (damageModel.fatalImpact && storySystem.isActive() && !storySystem.isEntering()) _endRun('crash')
    }
    simTime += PHYSICS_DT
    runLog.on && runLog.tick(PHYSICS_DT)   // FEAT-242: the run log's 1 s route sample
    // While recording, log the ground the browser sampled (gated on isRecording() so normal play
    // pays nothing). The post-hoc road-resolution path lives in test/replay.mjs.
    let roadDebug = null
    if (isRecording() && !_labActive) {
      const px = vehicleState.position.x, pz = vehicleState.position.z
      // Surface fidelity (2026-06-25): record the ground the browser actually sampled — CG + each wheel
      // hub — so test/replay.mjs can diff it against the headless terrain instead of guessing. Per-wheel
      // uses getWheelPosition (airborne-safe), the same call the contact path and place-capture use.
      const gh = terrainSystem ? terrainSystem.analyticHeight(px, pz) : null
      const wheelGh = terrainSystem
        ? [0, 1, 2, 3].map(i => { const hub = getWheelPosition(i, vehicleState, RANGER_PARAMS); return terrainSystem.analyticHeight(hub.x, hub.z) })
        : [null, null, null, null]
      roadDebug = { gh, wheelGh }
    }
    captureFrame(simTime, vehicleState, vehicleState.wheelDebug, roadDebug)
    accumulator -= PHYSICS_DT

    // PERF-32: WALL-CLOCK CATCH-UP BUDGET — the spiral brake the MAX_FRAME_TIME clamp is not.
    //
    // The clamp bounds the debt one frame may ADD (0.25 s), which is 15 catch-up steps: it caps how
    // deep the hole gets, not whether we are digging. The runaway needs no big frame to start. Once
    // ONE step costs more wall time than PHYSICS_DT of sim time, every frame ends owing more than it
    // paid, so the next frame dispatches two steps, then three, and it settles at the clamp — 15
    // steps per frame, ~4 fps, self-sustaining until the cost goes away. That is the PERF-32 lock: at
    // a deg-2 connector the ground query alone was 8.5 ms of a 16.7 ms step, and a near-stationary
    // truck (the capture is creeping at 0.5 m/s) sits in it. carveHint's memo comment has named this
    // failure since PERF-24 — "the death-spiral fires when the truck is ~STATIONARY (a slow frame
    // dispatches many catch-up steps at one spot)" — as a thing to be survived by making each step
    // cheaper. Cheaper steps raise the bar; they do not remove it, because the bar is a ratio.
    //
    // So measure the ratio directly instead of guessing a step count: if the loop has already burned
    // a full PHYSICS_DT of WALL time, real time is outrunning us and further catch-up cannot converge
    // — abandon the debt and render. The first step is unconditional, so the sim never stalls; under
    // overload it runs in slow motion (sim time lags wall time), which is the standard trade and the
    // one the 0.25 s clamp already makes, just without waiting for 4 fps to make it. Costs nothing on
    // a healthy frame, where the loop exits on `accumulator < PHYSICS_DT` long before the budget.
    if (accumulator >= PHYSICS_DT && performance.now() - _ptP > PHYSICS_DT * 1000) {
      accumulator = 0
      break
    }
  }
  perfAdd('frame.physics', performance.now() - _ptP)

  // PERF-26 INSTRUMENT (measurement only): close the attribution GAP. The worst frames left in the
  // run carry 60–73 ms inside NO bucket. That is either (a) an unbucketed section of this loop or
  // (b) a GC pause — completely different fixes, and the current buckets cannot tell them apart. So
  // partition the WHOLE loop first: two coarse spans (pre-stream / post-stream). After this frame.*
  // covers the loop end to end, so if `unattr` is STILL ~60 ms it is GC, conclusively, no guessing.
  const _ptPre = performance.now()

  // FEAT-43: Story Mode — advance the settle→freeze timer and enforce the region boundary on the
  // physics pose BEFORE the render interpolation reads it (so the truck is clamped, not just drawn
  // clamped). No-op unless story mode is active.
  storySystem.update(frameTime, vehicleState)

  // FEAT-47: the story day clock stepped inside the fixed step above (FEAT-113) — here we only
  // hand its two outputs on. Both are PER FRAME, not on the 10 Hz HUD block: a 200 ms doze is
  // over in a dozen frames, so a 100 ms cadence would quantize the eyelids into a stutter and let
  // the attenuation lag the blink. Two style writes on cached elements — cheap enough to afford.
  setControlAttenuation(daySystem.attenuation())   // identically 1 outside a doze
  setSteerRateScale(daySystem.steerRateScale())    // 1 when rested
  _updateDozeOverlay(daySystem.eyelidFactor())
  const _v = daySystem.premonition() * DAY_PARAMS.premonitionStrength   // FEAT-375: 0 unless a doze is pending
  if (_dozeVig && _v !== _dozeLastV) { _dozeLastV = _v; _dozeVig.style.opacity = _v }
  // FEAT-55: the Energy meter scrolls on the same per-frame cadence — the creep is the display.
  _updateEnergyMeter()
  // FEAT-87: the rank timer scrolls on the mission clock, per frame for the same reason (and its
  // near-boundary pulse runs at a rate a 10 Hz poll would stutter).
  _updateRankTimer()
  _updateJobDue()

  // FEAT-22: water submersion flag — CG vs the local water surface (pond plane). Once per render
  // frame (not per physics substep): v1 only SETS the flag; nothing in stepPhysics consumes it yet.
  if (waterSystem && !_labActive) {
    const cgY = vehicleState.position.y + RANGER_PARAMS.cgHeight
    const sub = waterSystem.submergedAt(vehicleState.position.x, cgY, vehicleState.position.z)
    vehicleState.submerged = sub.submerged
    vehicleState.submergedDepth = sub.depth
  }

  // Interpolate rendered position/quaternion between the last two physics steps.
  // accumulator is the residual time since the last step; alpha=0 → last step, alpha→1 → next step.
  const _renderAlpha = accumulator / PHYSICS_DT
  _renderPos.copy(_prevRenderPos).lerp(vehicleState.position, _renderAlpha)
  _renderQuat.copy(_prevRenderQuat).slerp(vehicleState.quaternion, _renderAlpha)
  // FEAT-391: a playing take re-poses the drawn truck (the sim is held) and swaps its wheel / lamp fields in; film.swapOut below.
  const _take = film.playFrame(frameTime, vehicleState)
  if (_take) { _renderPos.copy(_take.position); _renderQuat.copy(_take.quaternion) }

  // Temporarily substitute interpolated pos/quat so meshes and camera both render at subframe time.
  const _physPos  = vehicleState.position
  const _physQuat = vehicleState.quaternion
  vehicleState.position  = _renderPos
  vehicleState.quaternion = _renderQuat

  // FEAT-14: feed the day/night factor so headlight/lamp cast pools dim by day, brighten at night.
  // BUG-112: a bore is dark by day too, so the beams come up as the truck goes in (fully at the bore's deepest);
  // and the truck darkens with the road and lining around it (one ramp, RoadSystem.boreShade).
  const truckBore = _labActive || !roadSystem ? 1 : roadSystem.boreShadeAt(_renderPos.x, _renderPos.y, _renderPos.z)
  setBoreShade(truckBore)
  // FEAT-223: the truck reads the baked tree shade the ground under it reads (terrain.js: strength × 1/SHADOW_FAR_SPLIT).
  setBakedShade(shadowBake.atlasTexture, ATLAS_N, shadowBake.tilePx, _labActive ? 0 : propShadowStrength() / SHADOW_FAR_SPLIT,
    shadowBake._shear, _renderPos.y - RANGER_PARAMS.cgHeight)
  const _nightF = Math.max(skySystem.nightFactor(), (1 - truckBore) / (1 - BORE_SHADE_DEEP))
  setNightFactor(_nightF); _lhNight = _nightF
  gpsSystem?.setNight(_nightF)   // FEAT-238
  // BUG-102: the DRAWN truck's clock, the sim time its render pose belongs to. It keeps pace with wall time at a
  // healthy rate; behind it in PERF-32 slow motion, still in a hold (and the hold's snap to the physics pose counts).
  const drawnT = _prevRenderT + _renderAlpha * (simTime - _prevRenderT)
  syncMeshesToState(vehicleState, _take ? film.playT : _show ? _show.t : drawnT)   // BUG-356: a take and the menu show run their own clocks
  campfire.update(frameTime, skySystem.nightFactor())   // no-op unless a camp is up
  _moveFigures(frameTime)   // FEAT-427

  // Wheel dust trails — advance + emit using the interpolated render pose (vehicleState is
  // still the render copy here; restored below). Ground sampler = _fxGroundY (mirrors queryContacts).
  // Cheap no-op when no wheel is working.
  _fxGroundY.reset(); looseSurfaceFactor.reset()   // S-64: fresh per-frame wheel-point caches
  // BUG-283: the run-end card holds the game, so the three particle pools are not stepped at all — what is on screen holds still. FEAT-391: a playing take too (v1 records no particles).
  if (!_runEndOpen && !_take) dustSystem.update(frameTime, vehicleState, RANGER_PARAMS, _fxGroundY, looseSurfaceFactor)

  // Tire smoke — same render-pose timing and ground sampler as dust above, and BUG-38 gives it the
  // same looseSurfaceFactor too: smoke reads it INVERTED (full on pavement, a thin floor off it)
  // while dust and spray read it forward. No lab special-case here — looseSurfaceFactor answers for
  // the lab itself (its own surface, on the pavement effect class), so all four consumers agree.
  smokeSystem.setFireSmoke(campfire.smokeSource())   // ASSET-90: the dead campfire's wisps ride this pool (DEC-397)
  if (!_runEndOpen && !_take) smokeSystem.update(frameTime, vehicleState, RANGER_PARAMS, _fxGroundY, looseSurfaceFactor)

  // Dirt spray — same render-pose timing and ground sampler; additionally gated by
  // looseSurfaceFactor so clods only fly where there is loose material to throw.
  if (!_runEndOpen && !_take) dirtSpraySystem.update(frameTime, vehicleState, RANGER_PARAMS, _fxGroundY, looseSurfaceFactor)

  // Phase 6: update terrain chunk ring each render frame (outside physics accumulator).
  // ground.position.x/z snapping removed — ground mesh removed; terrain chunks replace it.
  // Phase 7 D-21: while free-cam is active, stream chunks around the camera, not the truck.
  // Reverts to truck position on exit so the ring stays anchored to the car in normal mode.
  const streamCenter = roadStreamCenter()
  _trackStreamCenter(simTime, streamCenter.x, streamCenter.z)   // capture ring (Phase 4/5)
  // PERF-33: travel direction for near-then-ahead ordering; a jump drops every queue's backlog.
  if (_streamMotion.update(streamCenter.x, streamCenter.z, frameTime, STREAM_JUMP_M) && !_labActive) {
    terrainSystem?.onStreamJump()
    propSystem?.onStreamJump()
  }
  // FEAT-06: keep the sun's shadow frustum centered on the view, else only tiles near origin get
  // shadows. QUAL-02: the direction now comes from SkySystem.sunDirection (so shadows align with the
  // visible sun in the sky) — place the light along that direction at a fixed standoff, target the
  // center. A day/night cycle that animates the sun elevation moves the shadows for free.
  // PERF-06: skip the follow entirely when the Quality tier disabled shadows (sun.castShadow=false) —
  // there is no shadow map to center, so the matrix writes would be wasted work.
  if (sun.castShadow) {
    const sunDir = skySystem.sunDirection
    // BUG-29: texel-snap the follow center. The ortho shadow camera is re-centered on the continuous
    // streamCenter every frame; un-snapped, the 2048² map's texel grid slides sub-texel under the
    // geometry → swimming/dithering shadow edges. Quantize the center to one shadow-texel increment in
    // the LIGHT's view basis (its right/up axes are the shadow-map axes), so the sampling grid stays
    // world-locked. forward = pos→target dir = +sunDir (toward the sun); up = world Y, so
    // right = worldUp × forward lies in the ground plane and matches Three's lookAt basis.
    _shadowFwd.copy(sunDir).normalize()
    _shadowRight.set(0, 1, 0).cross(_shadowFwd)
    if (_shadowRight.lengthSq() < 1e-8) _shadowRight.set(1, 0, 0)   // degenerate: sun straight overhead
    _shadowRight.normalize()
    _shadowUp.copy(_shadowFwd).cross(_shadowRight).normalize()
    // Center on the TRUCK, not the streaming/camera center. The frustum is now truck-sized (±40 m,
    // see QUALITY_PRESETS) because the truck is very nearly the only caster, so it has to track the
    // caster rather than the view — in freecam the truck keeps its shadow while you fly away, and
    // when parked, panning the camera no longer re-arms the shadow pass (PERF-16) for nothing.
    // Carry the truck's Y too (this used to pin y=0): with a tight frustum and a 200 m standoff, a
    // truck a few hundred meters up a mountain would otherwise sit near or past the shadow camera's
    // near plane. Snapping still quantizes the R/U components below, so the grid stays world-locked.
    _shadowCenter.copy(vehicleState.position)
    const snapR = Math.round(_shadowCenter.dot(_shadowRight) / SHADOW_TEXEL) * SHADOW_TEXEL
    const snapU = Math.round(_shadowCenter.dot(_shadowUp)    / SHADOW_TEXEL) * SHADOW_TEXEL
    const keepF = _shadowCenter.dot(_shadowFwd)               // forward component is along the view axis — leave it
    _shadowCenter.set(0, 0, 0)
      .addScaledVector(_shadowRight, snapR)
      .addScaledVector(_shadowUp,    snapU)
      .addScaledVector(_shadowFwd,   keepF)
    sun.position.set(
      _shadowCenter.x + sunDir.x * 200,
      _shadowCenter.y + sunDir.y * 200,
      _shadowCenter.z + sunDir.z * 200
    )
    sun.target.position.copy(_shadowCenter)
    sun.target.updateMatrixWorld()

    // PERF-16: re-arm the on-demand shadow render only when the shadow could actually change.
    //   1. texel-snapped frustum center moved (camera crossed a shadow texel),
    //   2. the sun/key-light direction moved (day/night cycle is future work — this trigger batches
    //      shadow refreshes to however often SkySystem moves the sun; no per-frame updates when it's
    //      static, no plumbing when it starts moving),
    //   3. world geometry streamed — a poll-and-compare of the generation/count signals that already
    //      exist (terrain chunks, road generation + built tiles, prop chunks + shadow blobs). Any pop-in
    //      changes one of these, so a chunk/tile/prop that streamed in while parked refreshes its shadow.
    //   4. the vehicle is in motion — mark dirty every frame so the truck's own shadow tracks it; when
    //      parked it stays frozen (correct). Quality/lever changes re-arm at their own sites (applyQuality
    //      + __lever shadow paths).
    // PERF-07: props no longer cast into the realtime map (they're baked), so a prop streaming in no
    // longer needs a realtime re-arm — only the truck (motion) + view texel-snap drive it. Terrain/
    // road stay in the signature for the rare non-prop caster + safety.
    const geomSig = (terrainSystem?._chunkMap.size ?? 0)
      +     7919 * (roadSystem?.roadGeneration?.() ?? 0)
      +   104729 * (roadMeshSystem?._tileMeshMap.size ?? 0)
    const sd = skySystem.sunDirection
    const moving = vehicleState.velocity.lengthSq() > 0.0025            // > 0.05 m/s
      || Math.abs(vehicleState.drivetrain?.wheelspin ?? 0) > 0.1        // wheels spinning in place
    if (moving
      || snapR !== _lastShadowSnapR || snapU !== _lastShadowSnapU
      || sd.x !== _lastSunDir.x || sd.y !== _lastSunDir.y || sd.z !== _lastSunDir.z
      || geomSig !== _lastShadowGeomSig) {
      // PERF-26: tag only the re-arms that are NOT the every-frame `moving` case. Tagging `moving`
      // would put a tag on every driving frame, collapsing the hitch report's quiet control group
      // (a tag is only informative if there are frames without it). A geomSig re-arm while parked
      // IS a pop-in cost and worth its own line.
      if (!moving) perfEvent(geomSig !== _lastShadowGeomSig ? 'shadow.map.geom' : 'shadow.map.view')
      renderer.shadowMap.needsUpdate = true
      _lastShadowSnapR = snapR
      _lastShadowSnapU = snapU
      _lastSunDir.copy(sd)
      _lastShadowGeomSig = geomSig
    }

    // ── Terrain cascade follow (`sunFar`) ──────────────────────────────────────────────────────
    // Same texel-snapped construction as above, with two deliberate differences:
    //  1. It centers on the STREAM centre (camera in freecam, truck otherwise), not on the truck.
    //     This map exists to shade the VIEW — a mountain 200 m away casting into the valley you are
    //     looking at is the whole point — whereas the near map exists to track the one caster.
    //  2. It snaps to SHADOW_FAR_SNAP (64 m), not to one texel. At 0.25 m/texel a texel-grade snap
    //     would re-arm this pass on essentially every driving frame, which is exactly the cost the
    //     per-light autoUpdate gate is here to avoid. 64 m is an exact multiple of the texel pitch,
    //     so the sampling grid stays world-locked (no shimmer) while the pass fires a few times a
    //     minute instead of 60 times a second. The ±256 m extent absorbs the up-to-32 m slop.
    const fSnapR = Math.round(streamCenter.dot(_shadowRight) / SHADOW_FAR_SNAP) * SHADOW_FAR_SNAP
    const fSnapU = Math.round(streamCenter.dot(_shadowUp)    / SHADOW_FAR_SNAP) * SHADOW_FAR_SNAP
    const fKeepF = streamCenter.dot(_shadowFwd)
    _shadowCenter.set(0, 0, 0)
      .addScaledVector(_shadowRight, fSnapR)
      .addScaledVector(_shadowUp,    fSnapU)
      .addScaledVector(_shadowFwd,   fKeepF)
    // Standoff must clear the tallest terrain in the box or peaks fall outside the near plane.
    sunFar.position.set(
      _shadowCenter.x + sunDir.x * 1200,
      _shadowCenter.y + sunDir.y * 1200,
      _shadowCenter.z + sunDir.z * 1200
    )
    sunFar.target.position.copy(_shadowCenter)
    sunFar.target.updateMatrixWorld()
    if (fSnapR !== _lastFarSnapR || fSnapU !== _lastFarSnapU
      || sd.x !== _lastFarSunDir.x || sd.y !== _lastFarSunDir.y || sd.z !== _lastFarSunDir.z
      || geomSig !== _lastFarGeomSig) {
      perfEvent('shadow.far')
      _farShadowPending = true              // BUG-78: drawn by the wrapped shadow pass, vehicle hidden
      _lastFarSnapR = fSnapR
      _lastFarSnapU = fSnapU
      _lastFarSunDir.copy(sd)
      _lastFarGeomSig = geomSig
    }
  }
  // FEAT-31: in the testing lab NONE of the worldgen streaming block below runs. The lab is where
  // vehicle behavior is measured, so leaving terrain/road/prop/water generation churning in the
  // background would put its cost inside every measurement — and hiding the meshes (which
  // enterLab also does) buys only the draw calls, not the generation. Gate the WORK, not just the
  // pixels. Nothing is disposed, so leaving the lab re-streams from warm caches.
  let _pt = performance.now()
  perfAdd('frame.preStream', _pt - _ptPre)   // PERF-26 INSTRUMENT: physics-end → streaming-block start
  // PERF-33: open the shared streaming budget. The systems below spend it in the owner's order —
  // terrain → road surface → props → shadow bake / water pre-warm. FILL (a big budget) while anything
  // is filling or the freeze guard holds: those are the edge-of-generation moments a hitch is allowed.
  const _streamT0 = _pt
  _streamBudget.begin(_genHold || !!terrainSystem?.isFilling() || !!propSystem?.isFilling() || !!roadMeshSystem?.isFilling())
  if (!_labActive) terrainSystem.update(streamCenter, _streamMotion, _streamBudget)
  perfAdd('frame.terrain.update', performance.now() - _pt)
  // Phase 8: stream the valley-trunk network around the same center as terrain (08-07: the
  // unified update() replaces the retired updateProto — streams + slices + redraws viz if visible).
  _pt = performance.now()
  // QUAL-14 perf: while a spawn warm holds the enlarged radius (seed regen), a re-stream here
  // would synchronously route the enlarged band — skip until the warm restores the play radius.
  // FEAT-43: story mode suspends this for the same reason as _spawnWarmActive above — while its
  // region warm holds the enlarged radius a re-stream here would synchronously route the whole
  // region every frame; and once frozen, a re-stream would narrow the network back to a 320 m
  // window and undo the freeze. This skip IS the mode's perf win.
  if (roadSystem && !_spawnWarmActive && !_labActive && !_scnRoadsHeld && !storySystem.isRoadStreamSuspended()) roadSystem.update(streamCenter)
  perfAdd('frame.road.update', performance.now() - _pt)
  // Phase 9 (SURF-01): sync road ribbon tiles with the active terrain chunk ring.
  // syncToChunkRing enqueues new tiles and disposes evicted ones co-located with chunk lifetime.
  // flushPendingQueue builds up to MAX_ROAD_BUILDS_PER_FRAME tiles per frame.
  // PERF-33: moved up from the end of the block — the road surface outranks props (owner ruling).
  if (roadMeshSystem && terrainSystem && !_labActive) {
    _pt = performance.now()
    roadMeshSystem.syncToChunkRing(terrainSystem.getActiveChunkKeys())
    perfAdd('frame.ribbon.sync', performance.now() - _pt)
    _pt = performance.now()
    roadMeshSystem.flushPendingQueue(Math.floor(streamCenter.x / CHUNK_SIZE), Math.floor(streamCenter.z / CHUNK_SIZE), _streamMotion, _streamBudget.deadline())
    perfAdd('frame.ribbon.flush', performance.now() - _pt)
  }
  // FEAT-06: stream props around the same center. PERF-14: scatter is queued + time-sliced inside
  // update(); the vehicle position is the HARD radius — its 3×3 chunks force-complete so prop
  // collision always exists under the truck, while the visual ring drips in budget-bound.
  _pt = performance.now()
  if (propSystem && !_labActive) propSystem.update(streamCenter.x, streamCenter.z, _propRing, vehicleState.position.x, vehicleState.position.z, _bbRing, _streamMotion, _streamBudget)
  // BUG-71 / PERF-33: pay down the owed road-intrusion pass (see owePropSweep).
  if (_propSweepOwed > 0 && !_labActive && _streamBudget.remaining() > 0) { sweepPropIntrusions(PROP_SWEEP_PER_FRAME); _propSweepOwed -= PROP_SWEEP_PER_FRAME }
  // FEAT-278: the clutter, once the loading screen is gone (_simHeld: the stage owns the screen).
  if (!_simHeld && !_labActive) _clutter.drain(vehicleState.position.x, vehicleState.position.z, _streamBudget.deadline(CLUTTER_MS))
  perfAdd('frame.props.update', performance.now() - _pt)   // D-arc
  // PERF-07: bake freshly-committed chunks' prop shadows into the world atlas (sliced; no-op when the
  // queue is empty, i.e. the steady state). Off the frame's shadow pass entirely once baked.
  // Day/night SUN GENERATION. The baked atlas is a projection along the key light, so as the cycle
  // swings the sun those projections go stale — without this, tree shadows point at dawn all day.
  // Policy lives here (the bake system deliberately does not track live chunks):
  //   · trigger on DRIFT IN METERS (shadowDriftFor), not on shear or on an angle — see there;
  //   · never start a roll while the previous one is still draining, so a fast clock self-throttles
  //     to the slicer's rate instead of queueing without bound;
  //   · plus a wall-clock floor, so a debug dayLengthSec of 5 s can't saturate the baker;
  //   · re-queue NEAREST-FIRST so tiles around the truck re-project before the ring edge.
  // The roll itself is just the existing MAX_BAKES_PER_CALL slicer draining a longer queue — the
  // atlas is never restamped in one frame.
  if (shadowBake && propSystem && !_labActive && shadowBake.enabled && !shadowBake.hasWork()) {
    const _nowSec = performance.now() / 1000
    const _fp = FLORA_PARAMS.shadows
    if (shadowBake.shadowDriftFor(skySystem.sunDirection) > (_fp?.sunRebakeM ?? 0.6)
      && _nowSec - _lastSunBakeSec > (_fp?.sunRebakeMinSec ?? 2.0)) {
      _lastSunBakeSec = _nowSec
      shadowBake.setSun(skySystem.sunDirection)        // commit the new generation
      const _cx = Math.floor(streamCenter.x / CHUNK_SIZE), _cz = Math.floor(streamCenter.z / CHUNK_SIZE)
      propSystem.remarkShadowTilesForSun(_cx, _cz)
      perfEvent('shadow.bake.sun')                     // PERF-26: distinguish a sun roll from stream-in
    }
  }
  _pt = performance.now()
  // PERF-33: clear atlas tiles that still hold a departed chunk's shadows (toroidal slot reuse) the
  // moment the window moves — early-outs unless the stream center changed chunk.
  if (shadowBake && !_labActive) shadowBake.syncCenter(Math.floor(streamCenter.x / CHUNK_SIZE), Math.floor(streamCenter.z / CHUNK_SIZE))
  if (shadowBake && shadowBake.hasWork() && !_labActive) { perfEvent('shadow.bake'); shadowBake.update(_streamBudget.deadline()) }   // PERF-26 tag
  if (terrainBake && !_labActive) terrainBake.update(terrainSystem._material, terrainSystem._chunkMap, vehicleState.position, Math.floor(streamCenter.x / CHUNK_SIZE), Math.floor(streamCenter.z / CHUNK_SIZE))
  perfAdd('frame.shadowBake', performance.now() - _pt)
  // FEAT-17/18: sync pond/stream meshes to the view region (bbox-culled, keyed — no churn when still).
  _pt = performance.now()
  if (waterRenderer && !_labActive) {
    const wr = waterSyncRadius()
    waterRenderer.sync(
      streamCenter.x - wr, streamCenter.z - wr,
      streamCenter.x + wr, streamCenter.z + wr,
      roadSystem ? roadSystem.surfaceRev() : 0   // ribbons are suppressed against the road surface, pads included (WORLD-01)
    )
  }
  perfAdd('frame.water.sync', performance.now() - _pt)   // D-arc
  // PERF-14: pump the water-detection pre-warm ahead of every consumer (prop scatter ring
  // ≤160 m, terrain carve fetch 512 m). 768 m lookahead ≈ 6-12 s of lead at freecam speeds;
  // 2 ms/frame budget. Without this, the first query into a fresh WATER_CELL paid a 13-58 ms
  // lazy detection (pond rim casts + stream traces) inside the scatter/carve — the measured
  // dominant streaming hitch.
  _pt = performance.now()
  if (waterSystem && !_labActive) {
    const WW = 768
    // PERF-33: its 2 ms ceiling now comes out of the shared budget (last in line — pure lookahead).
    waterSystem.warmRegion(streamCenter.x - WW, streamCenter.z - WW, streamCenter.x + WW, streamCenter.z + WW, Math.max(0, Math.min(2, _streamBudget.remaining())))
  }
  perfAdd('frame.water.warm', performance.now() - _pt)   // D-arc
  // D-arc: auto-dump the perf profile at ~load (frame 180 ≈ 3s) and steady-state (frame 600).
  // PERF-27: the reset is a console-triage convenience, and under ?prof=1 it actively destroys
  // data — an external harness owns the buckets then, and on a throttled load frame 180 can land
  // mid-measurement (it wiped the reseed spans at 4×). Dump, but only reset when nobody is watching.
  // S-64: only under ?hitch/?prof — with both off there is nothing in the buckets to dump or reset.
  if (_HITCH) {
    _perfFrame++
    if (_perfFrame === 180) { perfDump('load ~3s'); if (!_PROF) perfReset() }
    else if (_perfFrame === 600) { perfDump('steady ~10s') }
  }
  const _ptPost = performance.now()   // PERF-26 INSTRUMENT: streaming-block end → render start
  _streamSpentMs = _ptPost - _streamT0
  // PERF-33: decide next frame's hold from the ground this frame's streaming left ready.
  _updateGenHold(newTime)

  // Lab: recenter the floor pad on the view each frame so it reads as infinite. No snapping is
  // needed any more — the grid is drawn from WORLD xz in the fragment shader, so it stays welded to
  // the world however the quad moves (the old GridHelper had to be snapped to its cell size or its
  // lines crawled).
  if (_labActive) _gridGroundPlane.position.set(streamCenter.x, 0, streamCenter.z)

  // FEAT-125: the pad unlocks WebAudio too. Its buttons replay as keydowns (the listener above), but
  // the triggers and sticks are read directly and fire no event — so a player who only touched RT
  // revved a silent engine until some button went down. Chrome counts gamepad input as the user
  // gesture; the ensure* calls are idempotent (and resume a context that started suspended).
  if (pad.active) _unlockAudio()
  if (pad.throttle > 0 || pad.brake > 0 || pad.steer !== 0) _endResumeHold()   // the sticks and triggers fire no keydown
  // FEAT-23: engine audio tracks RPM + throttle EVERY frame (no-op until the first keypress unlocks
  // WebAudio). PERF-16: deliberately OUTSIDE the throttled HUD block below — a 10 Hz pitch update would
  // make the engine note step audibly. Audio is not a DOM write, so the throttle does not apply to it.
  //
  // A menu has no sound sources: while the sim is frozen — behind the stage (main menu, a load) or
  // under a pause that holds it — the truck is fed to nothing, and each voice's own off switch fades
  // it out in ~50 ms and holds it. The frozen truck is NOT off: free roam → menu leaves the engine
  // idling, and a resumed run sits paused at its saved speed, so its last RPM and wheel speeds would
  // drone on (owner, 2026-10-20 / 2026-10-29). The PERF-33 ground wait is deliberately left out: it
  // freezes a few frames mid-drive, and silencing it would chop the engine note.
  const heard = !_simHeld && !_heldPause()
  const dtrain = vehicleState.drivetrain
  if (dtrain) {
    setEngineAudioEnabled(heard && RANGER_PARAMS.engineAudioEnabled !== false)
    setEngineAudioVolume(RANGER_PARAMS.engineAudioVolume ?? 0.5)
    setEngineAudioTuning(RANGER_PARAMS.engineAudioDynamics, getCameraMode() !== 'hood' && getCameraMode() !== 'cockpit', RANGER_PARAMS.engineChaseBrightDb, RANGER_PARAMS.engineChaseBoomDb, RANGER_PARAMS.starterAudioLevel, RANGER_PARAMS.engineAudioCompRatio)
    setExhaustIr(RANGER_PARAMS.exhaustIr)   // FEAT-189: the fitted exhaust's IR (null = stock)
    // FEAT-50: a low-fuel stumble drops the drone out for its length, with one pop per stumble.
    const fuel = vehicleState.fuel
    if (fuel.sputters !== _sputtersHeard) { if (fuel.sputters > _sputtersHeard) playSputterPop(fuel.sputterDepth, dtrain.engineRPM, RANGER_PARAMS.cylinders, fuel.sputterDur); _sputtersHeard = fuel.sputters }
    updateEngineAudio(dtrain.engineRPM, vehicleState.throttle,
      (vehicleState.ignition?.state ?? 'running') === 'running' && !(fuel.sputterT > 0), RANGER_PARAMS.engine,
      vehicleState.ignition?.state === 'off')
    setKnockAudio(heard && RANGER_PARAMS.engineAudioEnabled !== false, RANGER_PARAMS.engineAudioVolume ?? 0.5)
    updateKnockAudio(damageModel.get('engine'), dtrain.engineRPM, vehicleState.throttle, vehicleState.ignition?.state === IGN_RUNNING)
    setReverseWhine(heard && RANGER_PARAMS.engineAudioEnabled !== false, RANGER_PARAMS.engineAudioVolume ?? 0.5)   // FEAT-345: the reverse gear's whine
    const _man = RANGER_PARAMS.transmissionType === 'manual'   // DEC-584: the automatic whines too; S is its reverse throttle
    updateReverseWhine(_man ? (dtrain.mGear ?? 0) < 0 : dtrain.activeGear === 0,
      (vehicleState.wheelOmega[2] + vehicleState.wheelOmega[3]) / 2, RANGER_PARAMS.reverseRatio, RANGER_PARAMS.finalDrive,
      (RANGER_PARAMS._driveTorque?.[2] ?? 0) + (RANGER_PARAMS._driveTorque?.[3] ?? 0), // BUG-304: the real rear-axle torque (throttle and engine braking)
      Math.hypot(vehicleState.velocity.x, vehicleState.velocity.z))
  }

  // FEAT-33 ignition audio, in two halves.
  //
  // The STARTER is a level, not an edge: it runs for as long as the key is physically held at START
  // — including after the engine has caught, because you really can keep grinding the starter
  // against a running engine and the driver decides when to stop by letting go (owner, 2026-08-22).
  // start/stopCrankAudio are idempotent, so calling the level every frame is free.
  //
  // The CATCH is an edge. The state machine leaves a one-shot on ignition.event for
  // exactly the step it happened on, and the NEXT step clears it — so the step loop latches it into
  // _ignEdge (S-61) and it is played here, once per frame, however many steps the frame ran.
  const ign = vehicleState.ignition
  if (ign) {
    if (_starterEngaged(ign)) startCrankAudio(Math.min(dtrain?.engineRPM ?? 0, RANGER_PARAMS.starterFreeRPM ?? 280)); else stopCrankAudio()   // the overrunning clutch: the starter never turns faster than its free speed
    // BUG-294: a negative catch shift plays the take that long before the catch, read off the crank clock. ponytail: an
    // abort after it has started leaves it playing; fine for a tuning dial, gate the take on the catch if it ships negative.
    const adv = -STARTER_TRIM.catchShiftS
    if (adv > 0 && !_catchEarly && ign.state === IGN_CRANKING && ign.crank >= catchTime(vehicleState, RANGER_PARAMS) - adv) { playCatchAudio(); _catchEarly = true }
    if (ign.state !== IGN_CRANKING && _ignEdge !== 'catch') _catchEarly = false
    if (_ignEdge === 'catch') { if (!_catchEarly) playCatchAudio(); _catchEarly = false }   // key-off has no one-shot: the coast-down is the motoring rows (engine-audio.js)
    if (_ignEdge === 'seize') playSeizeBang()
    if (_ignEdge === 'keyoff') playKeyOffAudio()
    ign.event = null
  }
  _ignEdge = null
  // FEAT-33: the dead-engine throttle hint (raised in vehicle.js). Same one-shot discipline as the
  // events above — consume and clear, so holding W re-raises it every frame and the toast simply
  // stays up until the driver stops asking.
  // BUG-189: never while a menu owns the truck (camp, a parked card's lock, a pad menu): there, starting it is not the ask.
  if (vehicleState.ignitionHint) {
    vehicleState.ignitionHint = false
    if (!_campUi && !_campBusy && !pad.menuActive() && !_parkLocked()) showIgnitionHint()
  }

  // Tire-slip audio (src/tire-audio.js): screech on pavement / tearing roar on dirt, gated by
  // per-wheel slip velocity. Same every-frame reasoning as the engine drone above — a throttled
  // update would step the squeal audibly. No-op until the first keypress unlocks WebAudio.
  setTireAudioEnabled(heard && RANGER_PARAMS.tireAudioEnabled !== false)
  setTireAudioVolumes(RANGER_PARAMS.tireScreechVolume, RANGER_PARAMS.tireDirtVolume ?? 0.3,
    RANGER_PARAMS.tireRoadVolume ?? 0.4)
  updateTireAudio(vehicleState, RANGER_PARAMS, looseSurfaceFactor)

  // Wind noise (src/wind-audio.js): airspeed only — no ground query, no per-wheel work.
  setWindAudioEnabled(heard && RANGER_PARAMS.windAudioEnabled !== false)
  setWindAudioVolume(RANGER_PARAMS.windVolume ?? 0.4)
  updateWindAudio(vehicleState)
  setCabView(getCameraMode() === 'hood' || getCameraMode() === 'cockpit')   // FEAT-120 camera-aware mix: the cab hears the world through the glass
  setTunnelReverb(RANGER_PARAMS.tunnelReverbEnabled !== false, RANGER_PARAMS.tunnelReverbLevel ?? 0.9)
  setInTunnel(_listenerInBore())           // FEAT-163: the camera is the listener — it leaves a portal after the truck
  setContactAudio(heard && RANGER_PARAMS.contactAudioEnabled !== false, RANGER_PARAMS.contactVolume ?? 0.6)
  setPhoneAudio(RANGER_PARAMS.resultAudioEnabled !== false, RANGER_PARAMS.resultAudioVolume ?? 0.6)
  setResultAudio(RANGER_PARAMS.resultAudioEnabled !== false, RANGER_PARAMS.resultAudioVolume ?? 0.6)   // the card plays over a held sim
  // FEAT-120 ambience: crickets on the sky's own night; grass from the green share of the ground the
  // truck is on, off the road only (the shoulder feather counts as road).
  {
    const p = vehicleState.position, v = vehicleState.velocity
    const green = !_labActive && terrainSystem && _looseSurfaceFactorAt(p.x, p.z) >= 1 ? terrainSystem.groundAt(p.x, p.z).green : 0
    setAmbientAudio(heard && RANGER_PARAMS.ambientAudioEnabled !== false, RANGER_PARAMS.cricketVolume ?? 0.5, RANGER_PARAMS.grassVolume ?? 0.5)
    updateAmbientAudio(Math.hypot(v.x, v.z), nightWeight(SKY_CYCLE.hour), green, frameTime)
    _stepAmbienceBeds(heard && RANGER_PARAMS.ambientAudioEnabled !== false, p, frameTime)   // FEAT-345
    // FEAT-344: the recorded takes with a frame-level trigger — the pump motor bed, the shop's tools by day, the handbrake lever.
    setPumpMotor(fuelStop.isOpen)
    stepShopAmbience(serviceScreen.isOpen && shopAmbienceAt(_servicePoi?.type) && nightWeight(SKY_CYCLE.hour) < 0.5, frameTime)
    // Tracked always, heard only in play: the menu's stage truck parks with its handbrake on (stage.js) behind the held sim,
    // and that flip played the lever over the menu (owner inbox 2026-12-07). Tracking it there keeps the menu close silent too.
    if (!!vehicleState.handbrake !== _handbrakeWas) { _handbrakeWas = !!vehicleState.handbrake; if (heard) playHandbrake(_handbrakeWas) }
  }

  // PERF-16: throttle all HUD DOM + debug-canvas writes to ~10 Hz. These are human-readable readouts;
  // rewriting the spans and repainting the Pacejka/travel/slip canvases every frame cost Layout+Paint
  // +PrePaint (~1.7% of wall) for numbers a human reads a few times a second. Physics reads, the
  // fixed-step accumulator, captureFrame and the logger are untouched (they run every frame above/below).
  // The Pacejka/travel/slip canvases already early-out when hidden (T-03-09 etc.); this just caps their
  // rate when visible — still called once per render pass OUTSIDE the fixed accumulator (constraint #10).
  const _hudNow = performance.now()
  if (!vehicleState.parked) _prevParkedForPoi = false   // per frame: two quick taps (off, on) between polls are still a fresh park
  if (_hudNow - _lastHudWrite >= 100) {
    _lastHudWrite = _hudNow

    if (_labActive) _renderLabUI()
    // FEAT-62: the countdown digit and the clock are live values; the far columns settle onto the
    // road as it streams in.
    if (scenarioSystem.state === 'countdown' || scenarioSystem.state === 'running') {
      _renderScenarioUI()
      _seatScenarioColumns()
      _tutDetourTick()   // FEAT-363: the line to the next gate is re-planned from the truck after a wrong turn (BUG-260's StrayGuide)
    }

    // Story mode (beta): the countdown digit and the elapsed/distance readout are live values,
    // so they repaint on the HUD's ~10 Hz cadence rather than per physics step. ('staging' is a
    // static line, but it costs one string write and keeps the state→HUD mapping in one place.)
    // BUG-235: never while a result card is up ('done'). A waypoint (or the tutorial's drive) is live again the moment the
    // job ends, and this repaint would rewrite the card at 10 Hz, replaying its reveal: the first coin, the deed's fade-in.
    if (missionSystem && (missionSystem.state === 'countdown' || missionSystem.state === 'staging'
                          || missionSystem.state === 'running' || missionSystem.state === 'loading'
                          || (missionSystem.state !== 'done' && (_tutDrive() || _waypointOn())))) _renderMissionUI()
    // FEAT-88: a load whose job is gone (canceled, exited, a new run) leaves with it.
    if (_haul && (!missionSystem?.isOnJob() || missionSystem.mission !== _haul.mission)) _haulClear()
    // FEAT-96: …and so does a freight load, on delivery, clean-up or a new run. (A debug load has no
    // mission and stays until replaced.) The weld dies with the body.
    if (_freight?.mission && (!missionSystem?.isOnJob() || missionSystem.mission !== _freight.mission)) {
      debrisSystem.remove([_freight.body]); _freight = null
      playStrapBreak()   // FEAT-344: the strap comes off
    }
    if (_loose && (!missionSystem?.isOnJob() || missionSystem.mission !== _loose.mission)) {
      debrisSystem.remove([_loose.body]); _loose = null
    }
    // FEAT-400 (finding 2): a small job shows in the bed, a picture only.
    setBedParcels(...(!_freight && missionSystem?.isOnJob() && missionSystem.state !== 'loading' ? smallLoad(missionSystem.mission, missionSystem.leg) : [null, 0]))
    // FEAT-67: a parked offer panel carries a live expiry, and the offer can expire under it.
    if (missionSystem?.state === 'offer' && missionSystem.offer && offerBoard) {
      if (!offerBoard.isLive(missionSystem.offer.id, daySystem.clockH())) _refreshParkedOffers()
      else _renderMissionUI()
    }
    // FEAT-61: the route's HUD carries three live values (the clock, the count, the inventory), so
    // it repaints on the same poll for the same reason. ('staging' is a static line, but it costs
    // one string write and keeps the state→HUD mapping in one place.)
    if (paperRouteSystem.isCarrying()) _renderPaperUI()
    // FEAT-63: RECALCULATING. On the poll, not the frame — one style write at 10 Hz, and the
    // system's own minimum-display window means a job that finishes in 120 ms is still readable.
    if (_recalcEl) {
      const on = paperRouteSystem.isRerouting()
      if (on !== _recalcOn) { _recalcOn = on; _recalcEl.style.display = on ? 'block' : 'none' }
    }
    // …and which delivery targets are lit. Visibility flags only, no allocation.
    _updateCustomerRings()
    // FEAT-102: the motorist's car comes and goes with its work — before the rings read the flag.
    _updatePoiPresence()
    _updatePoiNightLights()
    _updateFigures()
    // FEAT-46: the orange interaction ring ↔ green start-zone ring swap rides the same poll.
    _updateMissionRings()

    // FEAT-53: the run wallet — money + good deeds, story mode only, always visible while the
    // region is live (owner, 2026-08-01). Run state, not mission state: it never references par
    // or the current job, so the SM-INV-3 running surface above stays clean.
    _syncRules()   // FEAT-296: the rules in play follow the run (Classic outside it and in its tutorial)
    _renderRunHud()
    _updateJobPromise()   // R-17: the reward / deed lines (PERF-56 MAIN-04: the line changes once a second; 10 Hz)
    _checkEdge()   // FEAT-154: past the barricades, fade and come back in
    _updateBarricades()   // …and the rows near the truck are loose bodies
    _updateOrnaments()    // FEAT-149: so are the lawn ornaments
    _updateWorldItems()   // FEAT-143: and the things the player set down
    _freezeLostCargo()    // FEAT-144: bed cargo that fell out sits out of the world while far
    _updateSite()         // FEAT-65: likewise a demolition job's targets
    const guiOpen = _gui.domElement.style.display !== 'none'   // S-64: debug read-outs only while the panel shows
    if (guiOpen) economySystem.syncGui()

    // FEAT-46/45: the POI + camping prompts, and the ONE parking-brake trigger behind both.
    // Still the ~10 Hz cadence: the `parked` latch is sticky, so the edge cannot fall between polls.
    _updateParkTriggers()
    _updateRecovery()           // FEAT-50 / SM-3: the recovery chip in the park zone
    _checkStranded()            // FEAT-162: …and the breakdown that ends the run
    _machineWords()             // FEAT-162 P3: the knock, the crack, the seize, in words
    // FEAT-45: the camping folder's read-outs ride the same 10 Hz poll and hit the same memoized
    // grade the prompt just computed. Gated to the SAME sub-20 kph window as the prompt on purpose:
    // grading costs a handful of terrain/water/scatter samples, and paying for it at speed to feed a
    // debug read-out is exactly the frame-loop diagnostic src/ is supposed to be free of.
    if (guiOpen && storySystem.isActive()
        && Math.hypot(vehicleState.velocity.x, vehicleState.velocity.z) * 3.6 <= CAMP_PROMPT_KPH) {
      campSystem.syncGui(vehicleState.position.x, vehicleState.position.z)
    }

    _writeDebugHud()

    // M3-09 / D-13: Pacejka curve + 4-corner travel bars + slip vectors — canvas repaints, throttled
    // with the HUD. Each early-returns when its canvas is hidden (constraint #10: outside accumulator).
    updatePacejkaCurve(vehicleState, RANGER_PARAMS)
    updateTravelBars(vehicleState, RANGER_PARAMS)
    updateSlipVectors(vehicleState)
  }

  _updateFiringCam(frameTime)   // FEAT-147: the firing's orbit of the burger joint
  // BUG-102: the chase follows the drawn truck's clock (drawnT, above), not frameTime.
  updateCamera(camera, vehicleState, frameTime, Math.max(0, Math.min(MAX_FRAME_TIME, drawnT - _cameraDrawnT)), _renderAlpha)
  _cameraDrawnT = drawnT
  film.update(vehicleState, frameTime, drawnT)   // FEAT-399: no-op unless filming; takes the camera over from updateCamera. FEAT-391: records a take
  flushPadRumble(pad.active && getCameraMode() !== 'freecam')   // FEAT-247: one mixed vibration effect per frame
  debrisSystem.update(_renderAlpha)   // FEAT-36: engine → debris meshes, at the truck's render alpha
  // FEAT-26: the slide director — the odometer's draw, the pick ahead, the release, the fade. Held with the sim;
  // never in the lab or the tutorial (its protected legs) — there it only cleans up.
  if (!(_simHeld || _genHold || _heldPause())) {
    rockslides.update(frameTime, { x: vehicleState.position.x, y: vehicleState.position.y, z: vehicleState.position.z,
      vx: vehicleState.velocity.x, vz: vehicleState.velocity.z }, !_labActive && !_inTutorial(), _slideStory())
    bossSlide.update(frameTime)   // FEAT-326 PROTOTYPE: charge fuses + the blast flash
    if (storySystem.isActive()) _bossTick(frameTime)   // FEAT-326 slice 4 PROTOTYPE: the boss road's slides, charges and end
  }
  stepFuseAudio(bossSlide.flights, camera.position, !(_simHeld || _genHold || _heldPause()))   // FEAT-341: fuses fade with distance
  stepRockSlideAudio(debrisSystem, [   // FEAT-379
    { kind: 'regular', bodies: rockslides.slides.flatMap(sl => sl.bodies) },
    { kind: 'boss', bodies: bossSlide.rocks.keys(), mass: h => (bossSlide.P.sizeR[bossSlide.rocks.get(h)] / 0.6) ** 2 },
  ], _slideEar(), frameTime, !(_simHeld || _genHold || _heldPause()))
  _paintBossReadout()

  // Restore physics position/quaternion — the interpolated copies were render-only.
  film.swapOut(vehicleState)   // FEAT-391: the take's wheel / lamp fields go back to the live ones
  vehicleState.position  = _physPos
  vehicleState.quaternion = _physQuat
  // FEAT-365: the truck show + fixed camera (over the chase camera) while the menu shows the menu world. AFTER the restore:
  // it steps the PHYSICS pose (the held sim copies it into the render pose next frame, one frame behind, like any step).
  _shopLens()
  _menuShow(_menuWorldShown(), frameTime)

  // Collider wireframes: follow dynamic bodies, cull far statics (no-op while disabled). The
  // chassis wireframe takes the INTERPOLATED render pose, not the engine transform — the meshes
  // were drawn at subframe time above, and reading the raw body here would sit the box up to one
  // physics step (~0.5 m at 30 m/s) off the truck it is measuring.
  physicsWireframes.update(camera.position, { position: _renderPos, quaternion: _renderQuat }, _debrisPose)

  // The sky box and the moon billboard follow the posed camera; a playing debug cycle advances.
  skySystem.update(camera)
  cloudSystem.update(camera, frameTime, skySystem.cloudLight)   // FEAT-335: drift; re-places only when the camera crosses a cell; FEAT-419 night level
  // Unlit particles get the look's irradiance as a flat multiplier (see SkySystem.particleLight).
  // Pushed here, once, rather than threaded through three different update() signatures.
  skySystem.particleLight(_particleLight)
  const _particleAlpha = skySystem.particleAlpha()
  dustSystem.setLight(_particleLight, _particleAlpha)
  smokeSystem.setLight(_particleLight, _particleAlpha)
  dirtSpraySystem.setLight(_particleLight, _particleAlpha)
  // FEAT-243: the particle shaders look the terrain's shade up in the far shadow map (dust.js SUN_SHADE_VERT). The
  // map is null before the first shadow pass and replaced on a tier resize, so it is re-pointed here every frame.
  const _farMap = sunFar.castShadow && !_labActive ? sunFar.shadow.map : null
  SUN_SHADE_UNIFORMS.uSunShadow.value = _farMap ? _farMap.depthTexture : null
  SUN_SHADE_UNIFORMS.uSunShadowOn.value = _farMap ? 1 : 0
  SUN_SHADE_UNIFORMS.uSunShadowMatrix.value.copy(sunFar.shadow.matrix)
  SUN_SHADE_UNIFORMS.uSunDir.value.copy(skySystem.sunDirection)
  skySystem.particleShadeTint(SUN_SHADE_UNIFORMS.uShadeTint.value)
  const _ringGlow = RING_GLOW * (0.2126 * _particleLight.r + 0.7152 * _particleLight.g + 0.0722 * _particleLight.b)
  for (const m of _ringMats) m.emissiveIntensity = _ringGlow
  WIND.uTime.value += frameTime   // FEAT-414: the wind look's comets (arrows and curtains)
  WIND.uTruck.value.copy(carGroup.position)   // the curtains clear the view of the truck
  WIND.uTruckFwd.value.set(0, 0, -1).applyQuaternion(carGroup.quaternion)
  for (const m of _signFaceMats) m.emissiveIntensity = _ringGlow * (SIGN_SKY / RING_GLOW)   // FEAT-72: the sky's share

  // FEAT-39: GPS overlay. Early-outs to nothing when no mission is live, so free roam pays a
  // null check. Off in the lab, which has no road network to navigate.
  if (gpsSystem && !_labActive) {
    const _ptG = performance.now()
    gpsSystem.update(frameTime)
    _paintAlerts(frameTime)   // DEC-287
    // PERF-26 INSTRUMENT: renamed off the `frame.` prefix — it is now NESTED inside frame.postStream,
    // and perf.js sums every frame.* label to compute `unattr`, so leaving it would double-count.
    perfAdd('post.gps.update', performance.now() - _ptG)
  }

  // FEAT-133: the pad's aim raises and drops the reticle. Written only on the edge, and never
  // dropped from under an F hold (_fHeld, the pump's own tracker), which owns it while held.
  if (pad.throwReady() !== _padReticle) {
    _padReticle = !_padReticle
    const rt = document.getElementById('aim-reticle')
    if (rt && (_padReticle || !_fHeld)) rt.style.display = _padReticle ? 'block' : 'none'
  }
  _placeReticle()

  // FEAT-16: redraw the 2D map overlay only while it's open (off the hot path otherwise).
  if (map2d.isOpen()) { _pumpLarryTour(2); map2d.render() }   // FEAT-67: Larry's hover tour, sliced
  // FEAT-67: `map-open` on <body> while the map is up, so page chrome that would sit on top of the
  // offer card (the Quick Job corner button) can step aside in CSS. Written only on change.
  if (map2d.isOpen() !== _mapOpenClass) { _mapOpenClass = map2d.isOpen(); document.body.classList.toggle('map-open', _mapOpenClass); if (!_mapOpenClass) document.body.classList.remove('card-away') }

  // FEAT-49: gauge cluster — every frame (needles must be smooth, unlike the 10 Hz text HUD),
  // hidden while the map is open, live in chase/hood/freecam alike. update() early-outs when hidden.
  gaugeCluster.setVisible(!map2d.isOpen())
  gaugeCluster.setIgnition(keyPosition(vehicleState.ignition))
  gaugeCluster.setCoolantTemp(damageModel.tempGaugeFrac())   // FEAT-51
  // FEAT-50: free roam (and the lab, scenarios) can never run dry — the tank stops at a floor. Set
  // every frame from the mode rather than at each transition, so no entry/exit path can miss it.
  vehicleState.fuel.floorGal = _gameMode === 'story' ? 0 : RANGER_PARAMS.fuelTankGal * RANGER_PARAMS.fuelFreeRoamFloorFrac
  gaugeCluster.setFuelLevel(vehicleState.fuel.gal / RANGER_PARAMS.fuelTankGal)
  gaugeCluster.setLowFuel(vehicleState.fuel.gal <= RANGER_PARAMS.fuelLowLightGal)
  gaugeCluster.setFlat(damageModel.flat.some(Boolean))   // FEAT-94
  gaugeCluster.setParkBrake(vehicleState.handbrake)       // FEAT-34: latched, held, or the launch hold
  gaugeCluster.setHeadlights(getHeadlightMode(),          // FEAT-34: green low, blue high, red with EITHER lamp dead (round 3)
    damageModel.get('headlightL') <= 0 || damageModel.get('headlightR') <= 0)
  gaugeCluster.setCheckEngine(damageModel.get('engine') <= DAMAGE_PARAMS.engineKnee)   // FEAT-34 round 2
  gaugeCluster.setOverheat(damageModel.tempGaugeFrac() > 1)                           // past H = tempHotC
  _renderPumpDisplay(frameTime)
  gaugeCluster.setRedline(RANGER_PARAMS.engineRedlineRPM)   // repaints the tach face only on a change (an engine swap, a FEAT-189 redline mod)
  {
    // FEAT-126 gear readout: the manual's own gate (N while a shift is in the synchro), the automatic's
    // D + gear or R (activeGear 0 = reversing).
    const dtr = vehicleState.drivetrain
    gaugeCluster.setGear(RANGER_PARAMS.transmissionType === 'manual'
      ? (dtr?.shifting || !dtr?.mGear ? 'N' : dtr.mGear < 0 ? 'R' : String(dtr.mGear))
      : (dtr?.activeGear === 0 ? 'R' : 'D' + (dtr?.gear ?? 1)))
  }
  gaugeCluster.update(frameTime, vehicleState.velocity.length(), vehicleState.drivetrain?.engineRPM ?? 0)
  {
    // The cockpit view reads the cluster off the dash (syncDashCluster), so the 2D overlay steps aside. visibility, not
    // setVisible: a hidden cluster stops drawing, and the dash shows this same canvas.
    const dash = getDrawnView() === 'cockpit'
    syncDashCluster(_clusterCanvas, dash, gaugeCluster.paints)
    if (dash !== _dashWas) { _dashWas = dash; _clusterCanvas.style.visibility = dash ? 'hidden' : '' }
  }

  // feature/teleport: show the "teleport here" button only in free-cam, where isTeleportEnabled()
  // (free roam or story). Toggle on change to avoid touching the DOM every frame.
  const _showTpBtn = isTeleportEnabled() && getCameraMode() === 'freecam'
  if (_showTpBtn !== _tpBtnShown) {
    _tpBtnShown = _showTpBtn
    const btn = document.getElementById('teleport-btn')
    if (btn) btn.style.display = _showTpBtn ? 'block' : 'none'
  }

  const _ptR = performance.now()
  perfAdd('frame.postStream', _ptR - _ptPost)   // PERF-26 INSTRUMENT
  // FEAT-41: whichever scene owns the screen. Skipping the world render behind a menu or a load is
  // not just tidiness — it hands the GPU to the build that is running underneath.
  // FEAT-211 (owner, 2026-11-14: "make the background live"): the world renders behind the map window at full rate,
  // reversing PERF-38's skip (the frozen frame); the window covers 81 % of it, which the GPU still draws.
  // FEAT-365: the menu over the menu world draws the WORLD (the stage is the loads' and the boot's until it is ready).
  // PERF-58: the held menu frame covers the canvas, so nothing is drawn under it.
  if (_held) { /* the held frame is the picture */ }
  else if (menuStage.isActive() && !_menuWorldShown()) { skySystem.setLiveExposure(1); menuStage.update(frameTime); menuStage.render(renderer) }
  else {
    // PERF-56: the map window is opaque, so the world under it is mask-occluded (_mapOccluder) and the meter holds k
    // (it would read the black hole the mask leaves).
    const mapOpen = _mapOccluder.visible = map2d.isOpen()
    liveExposure?.update(frameTime)
    // FEAT-367: the hit shake rides the camera for this render only (camera.js keeps its own follow state clean).
    const _sh = stepHitFeedback(frameTime)
    _shakePos.copy(camera.position); _shakeQuat.copy(camera.quaternion)
    camera.position.add(_shakeV.set(_sh.x, _sh.y, 0).applyQuaternion(camera.quaternion))
    camera.quaternion.multiply(_shakeQ2.setFromAxisAngle(_shakeAxisZ, _sh.roll))
    switchLights(LIGHTS)
    renderer.render(scene, camera)
    camera.position.copy(_shakePos); camera.quaternion.copy(_shakeQuat)
    if (!mapOpen) liveExposure?.meter()
  }
  perfAdd('frame.render', performance.now() - _ptR)  // D-arc: render submit (the ~8.5 s load-cost suspect)
  // PERF-26: stamp the frame's CPU span + the program count, so a shader compile shows up as a
  // +N on the hitch record rather than as unexplained time outside every bucket.
  perfFrameEnd(renderer.info.programs?.length ?? -1)
  _menuSettle()   // PERF-58: after the render, so the menu world shows from the NEXT frame, whole
  if (_worldInit) _lampSweepStep()

  // FEAT-63: THE SPARE-TIME PUMP. Dead last in the frame, on purpose — by here everything that
  // owes the player a picture has been done, so what is left before the next vsync is genuinely
  // spare and spending it cannot push anything else over.
  //
  // The re-plan is ~14 ms of work at the top rung and it must never be one frame's worth. Budget
  // is whatever this frame did not use, so a frame that already overran contributes nothing and a
  // quiet one contributes several milliseconds. Even at the FLOOR the job lands in about a second,
  // and the RECALCULATING indicator is what makes that honest to the player.
  // hasReplan(), not isRerouting(): a delivery's re-plan is quiet and shows no indicator, but it
  // still has to be computed — gating the pump on the indicator would leave those jobs suspended
  // forever, which is the bug the indicator was never meant to be able to cause.
  // PERF-33: what the rest of the frame cost — next frame's streaming budget is what that leaves.
  _streamBudget.noteOther(performance.now() - newTime * 1000 - _streamSpentMs)
  if (paperRouteSystem?.hasReplan()) {
    const spentMs = performance.now() - newTime * 1000
    paperRouteSystem.pumpReroute(Math.max(PUMP_FLOOR_MS, FRAME_BUDGET_MS - PUMP_MARGIN_MS - spentMs))
  }
  // FEAT-267 / FEAT-291: a demolition site's tour, a multi-drop's (paper-route.js TourGuide), in the frame's spare time.
  const tourBudget = () => Math.max(PUMP_FLOOR_MS, FRAME_BUDGET_MS - PUMP_MARGIN_MS - (performance.now() - newTime * 1000))
  if (_site?.guide.it) _site.guide.pump(tourBudget())
  if (missionSystem?.drops.it) missionSystem.drops.pump(tourBudget())
}

// THE SHADER SWEEP (PERF-21, BUG-175, BUG-186, BUG-344): every material's program in every light state, built before a light or a
// new object asks for it. Two passes over the LIGHT_STATES (light-set.js):
//   1. ISSUE (renderer.compile: never waits on the driver), a few programs a frame. At most `flying` programs are out at the driver
//      at once, and a frame spends at most `ms` looking materials up. Without that bound one frame issued a whole state (~50
//      programs): on Direct3D the translation of each runs before the next frame can, and a button pressed then was lost.
//   2. DRAW each state once into one pixel, when every program reports ready (KHR_parallel_shader_compile, a poll that never blocks):
//      three reads a program's log and link status at its first draw, and both wait for a program that is not ready.
// It runs on the menu (pass 1 only, one program at a time, a head start), in play when a render built something new, and whole
// BEHIND every loading screen (_shadersWarm holds the hand-over), so nothing a drive meets is built in play.
const SWEEP_LOAD = { flying: 16, ms: 16 }, SWEEP_PLAY = { flying: 1, ms: 2 }   // [DEFAULT]
const SWEEP_IDLE_MS = 15000   // a load gives up on the sweep after this long with nothing new ready [DEFAULT]
let _lampSweepI = -1, _lampSweepProgs = -1   // step: the first LIGHT_STATES.length issue, the next as many draw; -1 = done
/** Behind a loading screen: starts the sweep, then true once it is through. */
function _shadersWarm () {
  if (!_loadSweep) {
    if (modelsPending()) return false   // the roadside models asked for while the world was placed
    syncDashCluster(_clusterCanvas, true, gaugeCluster.paints)   // the cockpit's cluster exists before the first look at it; the next frame hides it
    _loadSweep = true; _lampSweepI = _sweepAt = 0; _standIns(true)
  }
  return _lampSweepI < 0
}
/** The menu world shows once two light states are built for it, nothing lit and the truck's lamps on: the stage stays up till then, so its first frame waits for no shader. */
function _menuWarm () {
  if (!_menuSwept) { _menuSwept = true; _lampSweepI = _sweepAt = 0; return false }   // the scene stands: look it all up again
  return (_lampSweepI < 0 || _lampSweepI >= 2) && renderer.info.programs.every(p => p.isReady())
}
/** Moves while a load gets anywhere, the ground and the models first, then the sweep: a slow machine is waited for, a stuck one is not (story.js _pumpHandoff, _startFreeRoam). */
const _loadProgress = () => _loadSweep ? 1000 + renderer.info.programs.reduce((n, p) => n + p.isReady(), 0) + _lampSweepI : -(terrainSystem?.ringReady() ?? 0) - loadedModels().length
/**
 * One stand-in per material the drive can meet: every mesh in the scene, hidden or off screen, every model loaded and the
 * water, each as three vertices scaled to nothing, casting and receiving as the real one does. Drawn by the load's sweep
 * and gone when it is through, so the first road sign, mailbox or stream beside the road builds no shader.
 */
let _standInGroup = null
const _standInWhite = new THREE.Color(1, 1, 1)
// three shares one depth material between all casters and looks its program up again only when a caster differs in kind from the one before, so
// which program a light state got hung on the draw order: a mailbox beside a tunnel exit was the first to ask for its own. Ask for every one.
const _freshDepth = (r, o, c, sc, g, depthMaterial) => { depthMaterial.needsUpdate = true }
function _standIns (on) {
  _standInGroup?.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.dispose?.() } })
  if (_standInGroup) scene.remove(_standInGroup)
  _standInGroup = null
  if (!on) return
  const seen = new Set(), geos = new Map(), group = new THREE.Group()
  const add = (o, cast, receive) => {
    const at = o.geometry.attributes, sig = Object.keys(at).map(k => k + at[k].itemSize).join(), inst = o.isInstancedMesh ? (o.instanceColor ? 2 : 1) : 0   // what a program's key reads off a mesh
    for (const mat of [].concat(o.material)) {
      const key = [mat.uuid, sig, inst, cast, receive].join()
      if (seen.has(key)) continue
      seen.add(key)
      if (!geos.has(sig)) { const g = new THREE.BufferGeometry(); for (const k in at) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(3 * at[k].itemSize), at[k].itemSize)); geos.set(sig, g) }
      const m = inst ? new THREE.InstancedMesh(geos.get(sig), mat, 1) : new THREE.Mesh(geos.get(sig), mat)
      if (inst === 2) m.setColorAt(0, _standInWhite)
      m.onBeforeShadow = _freshDepth
      m.castShadow = cast; m.receiveShadow = receive; m.customDepthMaterial = o.customDepthMaterial; m.frustumCulled = false; m.scale.setScalar(0)
      group.add(m)
    }
  }
  scene.traverse(o => { if (o.isMesh && !o.isBatchedMesh && !o.isSkinnedMesh) add(o, o.castShadow, o.receiveShadow) })
  for (const rec of loadedModels()) rec.template.traverse(o => {
    if (!o.isMesh) return
    if (/SignFace/.test(o.material.name)) _retroSignFace(o.material)   // FEAT-72: its own program, patched on the first sign's spawn until now
    for (const receive of [false, true]) add(o, true, receive)
  })
  // made with their system, drawn only when the first stream, bore or driveway comes in (the bore floor's program is the driveway's too), or the truck moves within its chunk
  for (const material of [waterRenderer?.material, waterRenderer?.bedMaterial, terrainSystem?.boreFloorMaterial, ...(terrainBake?.chunkMaterials() ?? [])]) if (material) add({ geometry: new THREE.PlaneGeometry(), material }, false, false)
  scene.add(_standInGroup = group)
}
/** What pass 1 looks up: one object per program the scene can need, and one per depth program the shadow passes can. */
let _sweepLit = [], _sweepDepth = [], _sweepAt = 0
const _sweepRT = new THREE.WebGLRenderTarget(1, 1)   // a depth program is keyed as drawn into a target, not the canvas
const _depthLook = new Map(), _depthSide = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide }   // as WebGLShadowMap
function _sweepCollect () {
  _sweepLit = []; _sweepDepth = []; _sweepAt = 0
  const seen = new Set(), once = (list, key, o) => { if (!seen.has(key)) { seen.add(key); list.push(o) } }
  scene.traverse(o => {
    if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return
    const at = o.geometry.attributes, sig = [Object.keys(at).map(k => k + at[k].itemSize), !!o.isInstancedMesh, !!o.instanceColor, !!o.isBatchedMesh, !!o.isSkinnedMesh].join()
    for (const mat of [].concat(o.material)) {
      once(_sweepLit, [mat.uuid, sig, o.receiveShadow].join(), Object.create(o, { material: { value: mat } }))
      if (!o.castShadow) continue
      const side = mat.shadowSide ?? _depthSide[mat.side], cut = mat.alphaTest > 0 || mat.alphaToCoverage, look = [side, cut, !!mat.map, !!mat.alphaMap].join()
      let d = o.customDepthMaterial
      if (d) d.side = side
      else if (!(d = _depthLook.get(look))) _depthLook.set(look, d = new THREE.MeshDepthMaterial({ side, map: mat.map, alphaMap: mat.alphaMap, alphaTest: cut ? 0.5 : 0 }))
      once(_sweepDepth, [d.uuid, sig].join(), Object.create(o, { material: { value: d } }))
    }
  })
}
/** Pass 1's frame: up to `most` new programs of light state i, or `ms` of lookups. True when the state is through. */
function _sweepIssue (i, most, ms) {
  if (!i && !_sweepAt) _sweepCollect()
  const progs = renderer.info.programs, n0 = progs.length, at0 = _sweepAt, t0 = performance.now()   // the clock starts after the collect, and a frame always gets one object further: a slow machine must not stand still here
  // an unlit material keeps the program it was last given, whatever the lights do: hand back the one it draws with, or its next draw waits for the new one
  const one = (f, o) => { const p = renderer.properties.get(o.material), was = p.currentProgram, uniforms = p.uniformsList; f(o); if (was && !p.needsLights) { p.currentProgram = was; p.uniformsList = uniforms } }
  const some = (list, from) => ({ traverseVisible () {}, traverse (f) { while (_sweepAt < from + list.length && progs.length - n0 < most && (_sweepAt === at0 || performance.now() - t0 < ms)) one(f, list[_sweepAt++ - from]) } })
  buildLightState(LIGHTS, LIGHT_STATES[i], renderer, scene, camera, some(_sweepLit, 0))
  if (_sweepAt >= _sweepLit.length) {
    const was = renderer.getRenderTarget(), fog = scene.fog
    renderer.setRenderTarget(_sweepRT); scene.fog = null   // as a shadow pass draws
    buildLightState(LIGHTS, LIGHT_STATES[i], renderer, scene, camera, some(_sweepDepth, _sweepLit.length))
    renderer.setRenderTarget(was); scene.fog = fog
  }
  if (_sweepAt < _sweepLit.length + _sweepDepth.length) return false
  _sweepAt = 0
  return true
}
function _lampSweepStep () {
  const progs = renderer.info.programs
  if (progs.length !== _lampSweepProgs) _lampSweepI = _sweepAt = 0
  if (_lampSweepI < 0 || (!_loadSweep && menuStage.isActive() && !_menuOpen)) return   // not under a loading screen that is still building the world
  const flying = progs.reduce((n, p) => n + !p.isReady(), 0), { flying: most, ms } = _loadSweep ? SWEEP_LOAD : SWEEP_PLAY
  if (_lampSweepI < LIGHT_STATES.length) {
    if (flying < most && _sweepIssue(_lampSweepI, most - flying, ms)) _lampSweepI++
  } else if (!flying && (_loadSweep || !menuStage.isActive())) {
    if (_standInGroup) renderer.shadowMap.needsUpdate = _farShadowPending = true   // both shadow passes draw in every state too (their depth programs)
    buildLightState(LIGHTS, LIGHT_STATES[_lampSweepI - LIGHT_STATES.length], renderer, scene, camera)
    if (++_lampSweepI === 2 * LIGHT_STATES.length) { _lampSweepI = -1; _standIns(false); scene.remove(_bootWarm) }
  }
  _lampSweepProgs = progs.length
}

perfMark('init: synchronous bootstrap done, requesting first frame')  // D-arc
// Dev handle (like __view above): init — including the QUAL-14 async spawn warm — is complete and
// the render loop is starting. Read by the headless boot-timing probes.
if (_noMenu) map2d.preload()   // PERF-52: ?nomenu boots straight into the world; a menu boot preloads at its own load's end (_exitStageLoad)
window.__rsReady = true
requestAnimationFrame(loop)
// The menu's picks open here: the shader sweep (_lampSweepStep) has a head start while the menu is up and is finished behind the load.
_worldInit = true
_resolveWorldReady()   // release any menu pick the player made while this was still building

// ── Resize handler ───────────────────────────────────────────────────────────
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  menuStage.resize()   // FEAT-41: the stage has its own camera
  // PERF-06: applyRenderResolution re-clamps pixelRatio (the resHeight cap depends on innerHeight) AND
  // re-stamps the backing buffer — replaces the bare setSize so a Low-tier 720p cap survives a resize.
  applyRenderResolution()
})
