/**
 * Gamepad input (FEAT-125). Polls the browser Gamepad API once per animation frame and exposes:
 *   - `pad`: shaped analog throttle / brake / steer in [0,1] / [0,1] / [-1,1], and `pad.active`;
 *   - buttons, replayed as synthetic keydown/keyup events for the key each one stands in for.
 *
 * Buttons-as-keys is the whole integration for discrete actions: every existing keyboard handler
 * (vehicle.js keys, main.js map/camp/recovery/pump, the inventory/damage screens, camera) receives
 * the same event shape it already handles, so "reachable on the keyboard" == "reachable on the pad"
 * with no per-action wiring. Hold actions (Space handbrake, I ignition, F pump) get keydown on press
 * and keyup on release, exactly like a held key minus autorepeat.
 *
 * Analog axes do NOT go through keys: vehicle.js reads `pad` directly so a partial trigger is a
 * partial pedal (the keyboard ramps are a stand-in for a pedal and must not filter a real one).
 *
 * WHICHEVER MOVED LAST DRIVES: a pad input outside its deadzone (or any button press) sets
 * pad.active; a real (trusted, non-repeat) keydown clears it. A pad resting on the desk never
 * takes over, and a keyboard player is never locked out. Unplugging releases every held key and
 * zeroes the axes, so nothing sticks.
 *
 * Standard-mapping pads only (W3C layout — verified on Xbox One BT and 8BitDo Ultimate 2C BT,
 * see the FEAT-125 ticket). test/pad-test.html shows what any pad actually reports.
 * Does NOT import Three.js or anything from src/.
 */

/** Live-tunable through the debug menu (Vehicle → Controller). */
export const PAD_PARAMS = {
  // FEAT-338 (DEC-537): two separate steering settings, for the stick AND the keyboard (vehicle.js § 2; the AI ignores both).
  // Steering assist: ON = full stick holds the front slip angle at steerSlipFrac × the tire's best (tire.js
  // optimalSlipAngle), the cap opening to full lock on the countersteer side while the truck oversteers, and the stick
  // between is the turning-force map (DEC-585, tire.js turnForceStick: equal travel, equal steps of force). OFF = full stick
  // is full lock at any speed (the stick IS the wheel); the keyboard then keeps the old speed-scaled envelope.
  steerAssist: true,
  // Oversteer assist: ON = the stick commands the front slip angle, δ = θ_f + stick·steerSlipFrac·α_opt — center stick
  // lets the wheels follow the front axle's travel, so a slide countersteers itself hands-off.
  oversteerAssist: false,
  // Its strength G: δ = G·θ_f + stick·α*. 1 = the wheels follow the front axle's travel in full (the first build: a tank
  // slapper on the correction, owner 2026-12-01); DEC-585 halved it.
  oversteerGain: 0.5,
  steerSlipFrac: 1,       // k: fraction of α_opt at full stick (DEC-585: 1, full stick = the force peak, 17.3° on the shipped tire)
  steerSlipVLo:  4,       // m/s — below this both assists give the plain full-lock stick…
  steerSlipVHi:  8,       // m/s — …blended linearly to the slip law by here (and in reverse: full lock)
  steerSlipTau:  0.05,    // s — low-pass on the front axle's travel angle θ_f (bumps must not jitter the cap)
  stickDeadzone:   0.10,  // |x| below this reads 0; the rest is rescaled so travel still spans 0..1
  triggerDeadzone: 0.03,
  // Center softening k, 0 … 1.5: out = sign(x)·|x|^(1+k) (steerCurve). 0 = linear, 1 = the parabola x·|x|,
  // 1.5 = |x|^2.5 — always through ±1, so full stick is still full lock. Owner 2026-10-20: 100 % was
  // "almost perfect" and wanted room past it, so the old blend (1−k)·x + k·x·|x| — which goes
  // negative-slope at center past k = 1 — became a power law; 0 % and 100 % are unchanged. Only with
  // the steering assist OFF (DEC-585): with it on the stick is linear into the turning-force map.
  steerShape:      1,
  steerSlewRate:   2.0,   // rad/s at the ROAD wheel (6.0 → 4.8 2026-10-21 → 2.0, owner 2026-12-22: "inhumanly fast... cut it in half or one third").
                          // Centre to full lock (0.52 rad) in 0.26 s. At the 17:1 column 4.8 was 13 turns of the rim per second; 2.0 is 5.4
  // Right stick = camera orbit RATE (not a 1:1 map of the mouse drag): full deflection turns the
  // view at orbitRate; orbitHold seconds after the stick is let go the chase cam takes back over.
  orbitRate: 2.0,         // rad/s at full deflection (FEAT-133: one rate, aiming a paper too)
  // DEC-583 (owner, 2026-12-01): the chase re-centre is a wait, then a turn back behind the truck at a set speed
  // (src/camera-orbit.js). Settings sliders; the defaults are the old feel.
  orbitHold: 1.0,         // s  (settings "orbit re-centre time": 0–5 s; settings.js ORBIT_HOLD_NEVER = never)
  orbitReturnSpeed: 90,   // deg/s (settings "orbit re-centre speed": 30 slow … 600 fast; owner default 2026-12-02)
  reverseFlip: true,      // settings "camera flip when reversing": the chase swings to the front while backing up
  // FEAT-175: with the map open the LEFT stick pans the map under a fixed center cursor (map2d.js), and
  // the right stick's vertical zooms about it.
  scrollRate:    600,     // FEAT-369: CSS px/s a menu's list scrolls at full right-stick deflection
  mapPanRate:    600,     // CSS px/s of sheet slide at full deflection
  mapZoomRate:   2.0,     // e-folds/s at full deflection (up in, down out): ×7.4 per second
  // FEAT-133 pad throw: while aiming on a paper route an RB press shorter than throwTapMs throws;
  // held longer it is the handbrake, from that moment.
  throwTapMs: 200,        // ms
  // DEC-431: the named layout the drive table reads (PAD_LAYOUTS) — the settings page's "pad layout", saved with the rest.
  padLayout: 'Professor',
}

// DEC-431 (owner, 2026-11-18): two fixed, named layouts. Each is a swap table: physical button → the Professor button
// whose DRIVING role it plays. Ventura Highway: A the handbrake / park tap (Professor's RB), B the upshift (Professor's
// A), RB the side menu (Professor's B, held). It is applied to the drive table only (and the two that drive through it,
// the pump and the result card): a menu, a card and the map read the physical buttons in every layout, so A selects
// and B backs. RB's tap still throws while aiming (FEAT-133); held past throwTapMs it is RB's drive role — the
// handbrake in Professor, the side menu in Ventura Highway.
// DEC-465 (owner, 2026-11-20) replaced three guessed cells, Ventura Highway only: RB is silent on a plain card (it
// used to send Space: decline an offer, back a camp face); the result card's B is back at rest and the upshift moving;
// the pump is LT (A the handbrake there, B closes it and pays); DEC-467: LT pumps in Professor too, A no longer does. LAYOUT_KEYS below builds them.
// DEC-582 (owner, 2026-12-01): a third layout, 'do not be late', shifts on the shoulders: RB upshifts (Professor's A role),
// LB downshifts (X's), A is the handbrake / park tap (RB's), X the clutch (LB's) [DEFAULT: the owner named only the shifts].
// B stays the side menu and the back. RB's tap still throws while aiming; held past throwTapMs it is the upshift (e), as a
// Professor RB hold is the handbrake. Menus, cards and the map read the physical buttons, as in every layout.
export const PAD_LAYOUTS = { 'Professor': {}, 'Ventura Highway': { 0: 5, 1: 0, 5: 1 }, 'do not be late': { 4: 2, 5: 0, 0: 5, 2: 4 } }
const NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB']
// DEC-616 (owner, 2026-12-03: "Throw with A"): in 'do not be late' the paper throw is A, not an RB tap (RB only shifts there).
const aThrows = () => PAD_PARAMS.padLayout === 'do not be late'
const swap = () => PAD_LAYOUTS[PAD_PARAMS.padLayout] ?? {}
/** The physical button that plays Professor button `r`'s driving role in the chosen layout. */
function roleBtn (r) { const s = swap(); for (const i in s) if (s[i] === r) return +i; return r }
/** The pad label of a BINDINGS row in the chosen layout: a row with a `role` names the button that now plays it. */
export const padOf = (b) => {
  if (b.throwBtn && aThrows()) return 'right stick aims, A'   // DEC-616: the throw row names the layout's throw button
  const p = b.padVentura && padBByMotion() ? b.padVentura : b.pad   // DEC-465: a row whose pad half differs where B is by motion (Ventura Highway)
  return b.role == null ? p : p.replace(new RegExp(`\\b${NAMES[b.role]}\\b`, 'g'), NAMES[roleBtn(b.role)])
}
/** DEC-465: B is not the back / menu button (Ventura Highway: B upshifts, so it is back by motion and closes the pump). */
export const padBByMotion = () => roleBtn(1) !== 1
/** The button name of a driving role in the chosen layout — 'menu' (the side menu), 'brake' (handbrake / park tap) or 'throw' (the paper throw). */
export const padRoleName = (role) => role === 'throw' ? (aThrows() ? 'A' : 'RB') : NAMES[roleBtn({ menu: 1, brake: 5 }[role])]

/** FEAT-424 (DEC-870): the button that turns a dialogue card, and the one it prints: A where A is free, else B. `under`: a live card
 *  over an open card or the map, whose A is that screen's. In a drive layout A is taken as the handbrake, or as a shift with a
 *  manual gearbox; B is taken only as a manual's upshift (Ventura Highway), and then it is the side menu's button. */
export const cardButton = (manual, under = false) => {
  const taken = (i) => { const r = swap()[i] ?? i; return r === 5 || (manual && (r === 0 || r === 2)) }
  return under ? 'B' : !taken(0) ? 'A' : !taken(1) ? 'B' : padRoleName('menu')
}

// menuActive: set by src/menu-nav.js — true while a menu owns the screen (the pad then speaks MENU_KEYS).
// menuDrives: set by src/menu-nav.js — that menu is the pause menu (its settings page, the give-up card): the truck still drives.
// cardActive: set by src/menu-nav.js — true while an in-game card is up (the pad then speaks CARD_KEYS).
// mapActive: set by src/map2d.js — true while the map is open (the pad then speaks MAP_KEYS).
// panX / panY: the left stick while the map is open (map2d.js pans with it); 0 otherwise.
// zoom: the right stick pushed up (+) / pulled down (−) while the map is open, in [-1, 1]; 0 otherwise.
// canThrow / throwReady: set by main.js — a paper throw is possible (the right stick aims), and
// the reticle is up as well (RB tap throws). pumpActive: set by main.js — the pump is open, so A
// pumps. hudMenu: set by src/hud-menu.js — the B-hold icon menu ({ open, move, select, cancel }).
// skipHold: set by main.js — the opening can be skipped, so View is held M (FEAT-170).
// cardHolds: set by main.js — a press-any-key dialogue card is up, so B advances it instead of opening the B menu.
// mouseLive (FEAT-255): false from any pad button / stick input until the mouse actually MOVES (or a real key is
// pressed). While false, hover is ignored — menu-nav.js's pointer highlight, map2d.js's list rows and its mouse cursor —
// so a mouse left resting on the UI cannot hold a highlight or the map's center while the pad drives.
export const pad = { filming: null, active: false, present: false, mouseLive: true, throttle: 0, brake: 0, steer: 0, lookX: 0, lookY: 0, panX: 0, panY: 0, zoom: 0, scrollY: 0, scrollBox: () => null,
  menuActive: () => false, menuDrives: () => false, cardActive: () => false, cardTabs: () => false, cardDrive: () => false,
  mapActive: () => false, canThrow: () => false, throwReady: () => false,
  abandonArmed: () => false, abandonConfirm: null, pumpActive: () => false, skipHold: () => false, cardHolds: () => false, cardLive: () => false, cardTurn: () => false, cardKey: () => 'A', cardUnder: () => false, hudMenu: null,
  // DEC-465 (Ventura Highway): atRest — the truck is parked or under PARK_SPEED (the result card's B is back, else the
  // upshift); pumpClose — B closes the pump and pays (set by main.js; a no-op under mom's forced fill-up)..
  atRest: () => true, pumpClose: null }

// THE BINDING TABLE (Forza-style layout, owner 2026-10-19 — the FEAT-125 ticket). Rows with a
// `button` (standard-layout index) replay `key` while held; the rest are analog or tap-vs-hold, read
// in poll(), and are here so the settings page's chart is generated from this one table and
// cannot drift from what the pad does. LB / A / X are the FEAT-126 manual gearbox's clutch and
// shifts; the automatic ignores them. Start pauses and View is the map (owner, 2026-10-19), which
// moved the headlights to the left stick click. The side-menu icons (inventory, damage, camp,
// recovery) sit behind ONE button, B held (owner, 2026-10-21), and B + ←/→ is reserved for a later
// action. Their rows carry `B (…)` so every key tab reads "B". The pump left B for A, at the pump only.
// The D-pad drives three actions (owner, 2026-11-03, FEAT-144): ↓ picks up / loads lost bed cargo, ←
// sets the spawn (free roam), → held resets the truck. Home (16) is unbound.
// `role` (DEC-431): the row names the Professor button of a role a layout can move (padOf relabels it).
export const BINDINGS = [
  { action: 'throttle',              key: 'W',         pad: 'RT' },
  { action: 'brake / reverse',       key: 'S',         pad: 'LT' },
  { action: 'steer',                 key: 'A / D',     pad: 'left stick' },
  { action: 'look around',           key: 'mouse',     pad: 'right stick' },
  { action: 'map: pan',              key: 'WASD / mouse drag', pad: 'left stick (map open)' },
  { action: 'handbrake / park (tap)', key: ' ',        pad: 'RB', button: 5, role: 5 },
  { action: 'throw paper (aiming)',  key: 'F (hold, release)', pad: 'right stick aims, RB tap', throwBtn: true },
  { action: 'clutch (manual)',       key: 'Shift',     pad: 'LB', button: 4, role: 4 },
  { action: 'upshift (manual)',      key: 'e',         pad: 'A',  button: 0, role: 0 },
  { action: 'downshift (manual)',    key: 'q',         pad: 'X',  button: 2, role: 2 },
  { action: 'ignition (hold)',       key: 'i',         pad: 'Y',  button: 3 },
  { action: 'pump (hold)',           key: 'f',         pad: 'LT (pump open)' },
  { action: 'camera mode (service: next viewpoint)', key: 'c',         pad: 'right stick click', button: 11 },
  { action: 'headlights',            key: 'l',         pad: 'left stick click', button: 10 },
  { action: 'pause',                 key: 'Escape',    pad: 'Start', button: 9 },
  { action: 'back (menus, cards, map)', key: 'Esc',     pad: 'B', padVentura: 'B (pump: pays · result card: parked)' },
  { action: 'map',                   key: 'm',         pad: '◂ Back (tap)' },   // FEAT-305 (owner: "I call it the back button or select"): Xbox's View, named the way he does [DEFAULT]
  { action: 'map: prev / next offer', key: '← / →',     pad: 'LB / RB (map open)' },
  { action: 'map: Missions / Shopping', key: 'Q / E (mouse: click the tab)', pad: 'X (map open)' },
  { action: 'map: walk the list',    key: '↑ / ↓ (mouse: hover)', pad: 'D-pad ↑ / ↓ (map open)' },
  { action: 'map: open / close a shop', key: 'Enter (mouse: click)', pad: 'A (map open)' },
  { action: 'map: back on the truck', key: 'c',        pad: 'left stick click (map open)' },
  { action: 'map: drop / clear the waypoint', key: 'N (mouse: click)', pad: 'Y (map open)' },
  { action: 'tabs (service shop)',   key: 'Q / E',    pad: 'LB / RB (shop open)' },
  { action: 'scroll a menu / card list', key: 'wheel', pad: 'right stick ↑ / ↓ (menu or card open)' },
  { action: 'map: zoom in / out',    key: 'wheel',     pad: 'right stick ↑ / ↓ (map open)' },
  { action: 'cards: pick / press',   key: 'arrows / Enter', pad: 'D-pad / A (card up)' },
  { action: 'reset truck',           key: 'r',         pad: 'D-pad → (hold 1 s)' },
  { action: 'pick up / load lost cargo (parked)', key: 'g', pad: 'D-pad ↓', button: 13 },
  { action: 'set spawn here (free roam)', key: 'Shift+R', pad: 'D-pad ←', button: 14 },
  { action: 'inventory',             key: 'Tab',       pad: 'B (hold, ↑/↓, release)', role: 1 },
  { action: 'damage screen',         key: 'v',         pad: 'B (hold, ↑/↓, release)', role: 1 },
  { action: 'camp',                  key: 'z',         pad: 'B (hold, ↑/↓, release)', role: 1 },
  { action: 'recovery',              key: 'x',         pad: 'B (hold, ↑/↓, release)', role: 1 },
  // FEAT-342 (DEC-553, DEC-570): the job details sheet is the side list's second row (the first is Close menu). N is the first free of
  // Z X C V B N (B is the hold; N on the open map drops a waypoint, map-only, so the two never both fire).
  { action: 'job details',           key: 'n',         pad: 'B (hold, ↑/↓, release)', role: 1 },
  // FEAT-125 pad audit [DEFAULT]: the job's two-press abandon button, mouse-only until now. FEAT-342 (DEC-557): the hold-B menu's LAST
  // row, reached with ↓ (no B + ↑ shortcut); J on the keyboard. The row names the action for src/tut-gate.js.
  { action: 'abandon job (parked; twice)', key: 'j',  pad: 'B (hold, ↓ to the last row, release)', role: 1 },
]
const BUTTON_KEYS = Object.fromEntries(BINDINGS.filter(b => b.button != null).map(b => [b.button, b.key]))
// While a menu owns the screen (pad.menuActive, from src/menu-nav.js) the pad speaks the menu's keys
// instead: A = Enter, B = Escape (back), Start = Escape (unpause), D-pad and left stick = arrows with
// hold-to-repeat. Every other button is silent, so A cannot upshift and B cannot pump behind a menu.
const MENU_KEYS = { 0: 'Enter', 1: 'Escape', 9: 'Escape' }
// DEC-873 (owner: "when you pause and it says park to save an exit, you actually have to close the menu to do that"): on the pause
// menu the truck still drives (DEC-477), so RB is its handbrake there in every layout; A, the brake in two of them, selects.
const PAUSE_KEYS = { ...MENU_KEYS, 5: ' ' }
// FEAT-133: while the map is open, the bumpers are Q / E and A / X never shift a manual gearbox. FEAT-211: the
// bumpers swap the list's Missions / Shopping tabs (a card over the map still pages its offers with them), A is
// Enter (open or close the highlighted shop, map2d.js _onKeyDown), and the D-pad
// is the list's arrows (with the menus' hold-to-repeat), and the left stick's click is c, back on the
// truck (map2d.js _onKeyDown) — no pick-up, spawn, headlights or reset behind the map. FEAT-211: Y is n, the waypoint
// (drop / clear at the cursor), so it never holds the ignition behind the map. The rest of the
// layout drives as usual. FEAT-175 (owner, 2026-11-06): the sticks are the map's — the left pans
// (pad.panX/Y), the right's vertical zooms (pad.zoom) — and the triggers stay the truck's pedals, always.
// View, which opens the map, sits under the left thumb, so that thumb is off the stick by then: there is
// no steering to hand over. B is Escape there, the general back (owner, 2026-10-20): it closes the map.
// FEAT-239 (owner, 2026-11-16, DEC-337): the shoulders flip the map's cards, as at a POI (they send the arrows the
// keyboard flips with), X is the Missions / Shopping tab (it sends Q, the keyboard's tab), and the D-pad's ← / →
// bind nothing here (poll's NAV skips them) — only ↑ / ↓ walk the list.
const MAP_KEYS = { ...BUTTON_KEYS, 0: 'Enter', 1: 'Escape', 2: 'q', 3: 'n', 4: 'ArrowLeft', 5: 'ArrowRight', 10: 'c' }
for (const i of [13, 14]) delete MAP_KEYS[i]
// FEAT-133: while an in-game card is up (offer, result, camp, inventory… — menu-nav.js cardContainer)
// the D-pad moves its highlight, A presses it and B is Escape (back: closes the inventory and damage
// screens). X goes silent with A. Unlike a menu the truck still drives — triggers, stick, RB, LB.
// A card over the open map (the offer is shown on it) takes the map's bumpers too.
const CARD_KEYS = { ...BUTTON_KEYS, 0: 'Enter', 1: 'Escape' }
// BUG-316 (owner, 2026-12-09): RB is silent on a plain card in EVERY layout — it used to be Space (Professor's back), and that tap
// also reached vehicle.js as a park-brake tap, so closing a card with RB un-latched the park brake and the truck rolled. A / B close it.
for (const i of [2, 5, 12, 13, 14, 15]) delete CARD_KEYS[i]
const CARD_MAP_KEYS = { ...CARD_KEYS, 4: 'q', 5: 'e' }
// BUG-109 (owner, 2026-11-04): a card with tabs (the service shop) steps them on LB / RB — Q / E,
// menu-nav.js — like the map's offers. Parked at the shop, the bumpers have no clutch or handbrake to work.
// BUG-109: a RESULT card has no tabs and nothing to pick until the D-pad puts its highlight on it, so
// the pad drives through it — A / X shift, LB clutch, RB handbrake — and B is back (pad.cardDrive).
// Its D-pad is the card's highlight, never the drive layout's actions. Built per layout below (LAYOUT_KEYS).
// The pump is open (pad.pumpActive): A is F, held to pump — parked at the pump, A has nothing to shift.
// DEC-431: each layout's drive table is Professor's (BUTTON_KEYS) through its swap table; the pump and the result card
// drive through it, so they are built from it. DEC-465: Professor's RB is Space on the result card (BUG-316: not on a plain card); Ventura Highway's is silent on both.
// The menu, card and map tables above are physical and the same in both layouts.
const LAYOUT_KEYS = Object.fromEntries(Object.entries(PAD_LAYOUTS).map(([name, s]) => {
  const drive = Object.fromEntries(Object.keys({ ...BUTTON_KEYS, ...s }).map(i => [i, BUTTON_KEYS[s[i] ?? i]]).filter(([, k]) => k != null))
  // DEC-465: where RB no longer plays the handbrake (Ventura Highway) it is silent on a plain card, the result card's B is
  // back or the upshift by motion (poll: pad.atRest), the pump's B closes it (pad.pumpClose, null here) and its A stays the
  // handbrake (DEC-466: LT pumps, read in poll); the drive table's A is already Space.
  const bBack = (s[1] ?? 1) === 1   // DEC-582: RB's drive role differs from B's (do not be late: RB upshifts, B is still back)
  const result = { ...drive, 1: bBack ? 'Escape' : null }
  for (const i of [12, 13, 14, 15]) delete result[i]
  const card = { ...CARD_KEYS }
  return [name, { aThrow: name === 'do not be late', drive, pump: { ...drive, ...(bBack ? {} : { 1: null }) }, result, card, byB: !bBack }]
}))
const NAV = [['ArrowUp', 12], ['ArrowDown', 13], ['ArrowLeft', 14], ['ArrowRight', 15]]
const NAV_DELAY_MS = 400, NAV_REPEAT_MS = 120, NAV_STICK = 0.5
const navNext = new Map()   // arrow key → performance.now() of its next repeat, while held
// View: a press opens the map (m, sent on RELEASE). DEC-362 (owner, 2026-11-17): holding it no longer resets the truck —
// the reset is R and the D-pad → hold (below) only.
const VIEW = 8, VIEW_HOLD_MS = 1000
let viewDownAt = -1      // performance.now() of the press, -1 while up
// RB, FEAT-133: while pad.throwReady() a press is HELD BACK — released under throwTapMs it throws (F
// down + up: main.js's own throw path), held past it it becomes RB's drive role (Professor: the handbrake;
// Ventura Highway, DEC-431: the side menu). Otherwise RB is that role at once, so a handbrake turn off the aim
// costs no latency at all. Drive layout only.
const RB = 5
let ltF = false          // DEC-467: LT holds F (the pump), both layouts
let rbAt = -1            // performance.now() of a held-back press, -1 when none
let rbHeld = false       // RB's drive role is held: Space down (Professor), the side menu (Ventura Highway)
// B in the drive layout holds the icon menu (src/hud-menu.js via pad.hudMenu): press opens it, D-pad
// ↑/↓ edges walk it, release opens the pick. A B press that began in a menu, card or the map was a
// "back" and stays one: it can never open the icon menu when the layout drops to drive under it.
// DEC-431: "B" here is the layout's menu button — RB in Ventura Highway, where physical B is the upshift.
const UP = 12, DOWN = 13, RIGHT = 15
let bMenu = false        // the icon menu is open on this B press
let bSpent = false       // this menu-button press belongs to something else (it was a back)
let dPrev = 0            // last frame's D-pad ↑ (1) / ↓ (2) bits, for edges
// FEAT-170: while pad.skipHold() (the opening can be skipped) View is M itself — down on the press, up on
// the release — so main.js times the hold (skip) and a tap (the map) exactly as it does the key's.
let viewSkip = false     // this press is the skip's M
// D-pad → (FEAT-144): held VIEW_HOLD_MS it resets the truck (r down at the threshold, up on release),
// so a mid-drive tap does nothing. Drive layout only.
let rightAt = -1, rightReset = false

// DEC-431: A PRESS BELONGS TO THE CONTEXT IT BEGAN IN, for every button. `held` maps a pressed button to the key it
// went down with — null when that context gave it none — until it is let go, whatever layout comes up under it: a
// press that selected or backed in a screen never acts as a driving button when the screen closes, and a button
// pressed where it was silent stays silent. The one exception is BUG-193's (below).
const held = new Map()   // button index → the key whose keydown was sent and keyup has not been (null: silent)
let padShown = false     // body.pad-on, as last written

/** Center softening: sign(x)·|x|^(1+k). Shared with the settings page's plot (main.js). */
export const steerCurve = (x, k) => Math.sign(x) * Math.abs(x) ** (1 + k)

const deadzone = (v, d) => Math.abs(v) < d ? 0 : Math.sign(v) * (Math.abs(v) - d) / (1 - d)
// BUG-189 (owner, 2026-11-16: in camp the "start the truck" hint came up untouched; started, the engine sat on the limiter
// "until I tapped the accelerator"): a trigger drives only once it has been SEEN AT REST since its pad (re)connected. The
// Gamepad API's standard mapping reads some pads' triggers off an axis, (v + 1) / 2, and until that axis's first report
// v is 0: a phantom half pedal that holds until the trigger is touched. A connect event re-arms that pad's two triggers.
const trigArmed = new Set()   // `${pad index}:${button}` once seen at rest
function trigger (gp, i) {
  const v = gp.buttons[i]?.value ?? 0, k = `${gp.index}:${i}`
  if (v <= PAD_PARAMS.triggerDeadzone) trigArmed.add(k)
  return trigArmed.has(k) ? deadzone(v, PAD_PARAMS.triggerDeadzone) : 0
}

function sendKey (type, key) {
  const shiftKey = key.startsWith('Shift+')   // a chord row ('Shift+R'): the key with Shift held
  if (shiftKey) key = key.slice(6)
  const code = key === ' ' ? 'Space' : key.length === 1 ? 'Key' + key.toUpperCase() : key
  // Dispatched where a real keystroke lands (the focused element), bubbling, so element-level and
  // document/window-level listeners all see it as they would a real key.
  ;(document.activeElement || document.body).dispatchEvent(new KeyboardEvent(type, { key, code, shiftKey, bubbles: true, cancelable: true }))
}

const _down = new Set(), _nav = new Set()   // PERF-56 MAIN-02: reused each poll, not allocated
const hasStdPad = () => { for (const gp of navigator.getGamepads()) if (gp && gp.mapping === 'standard') return true; return false }

function poll () {
  // PERF-56 MAIN-02: no pad now and none last poll (the last full poll ran the unplugged cleanup): nothing to do.
  if (!pad.present && !hasStdPad()) { requestAnimationFrame(poll); return }
  // ponytail: every connected pad is merged (max trigger, largest stick, buttons OR'd) rather than
  // picking one — two pads on the desk both work. Per-player pads would need a real assignment.
  let thr = 0, brk = 0, steer = 0, lookX = 0, lookY = 0, panX = 0, panY = 0, any = false, viewDown = false, rbDown = false
  const menu = pad.menuActive(), card = !menu && pad.cardActive(), map = !menu && pad.mapActive()
  // FEAT-319 (DEC-477, owner 2026-11-21: "if you steer with left stick in the background it should still steer"): the pause
  // menu takes the D-pad, A and B; the left stick and the triggers stay the truck's. The world runs behind it.
  const menuHolds = menu && !pad.menuDrives()
  const L = LAYOUT_KEYS[PAD_PARAMS.padLayout] ?? LAYOUT_KEYS.Professor
  const menuBtn = roleBtn(1), rbMenu = menuBtn === RB   // DEC-431: the side menu's button; RB's drive role is the menu
  const rbKey = L.drive[RB]   // RB's drive key: Space (Professor), E (do not be late), none (Ventura Highway: the menu)
  let keys = pad.filming ? [] : menu ? (menuHolds ? MENU_KEYS : PAUSE_KEYS)   // FEAT-399: filming mode (src/film-cam.js) reads A / B / the sticks itself; no button is a drive or menu key
    : card ? (pad.cardDrive() ? L.result : pad.cardTabs() ? CARD_MAP_KEYS : map ? CARD_MAP_KEYS : L.card)
    : map ? MAP_KEYS : L.drive
  const drive = keys === L.drive
  if (drive && pad.pumpActive()) keys = L.pump
  const ltPump = keys === L.pump   // DEC-467 (supersedes DEC-466): LT pumps (F held) in both layouts; the brake does nothing there
  // BUG-193 (owner, 2026-11-17): LB held in the map (ArrowLeft) and the map closed — the button is down but its held key
  // is the map's, so the clutch never engaged. Back in the drive layout a held clutch / handbrake lets go of the key it
  // went down with and is read afresh as the drive's. Not the other buttons: A / Y / L3 held through a close would fire
  // a shift, the ignition or the lights nobody asked for — and never A or B (DEC-431: Ventura Highway's handbrake is A),
  // which select and back on every screen, so their presses are always the screen's.
  if (drive) for (const i of [roleBtn(4), roleBtn(5)]) if (i > 1 && held.has(i) && held.get(i) !== keys[i]) { if (held.get(i) != null) sendKey('keyup', held.get(i)); held.delete(i) }
  const down = _down, nav = _nav
  down.clear(); nav.clear()
  let bDown = false, dpad = 0, rightDown = false   // bDown: the layout's menu button is physically down
  // A press keeps the meaning it went down with until it is let go (as `held` does for every other button).
  // RB is the drive layout's own (Space, or a held-back throw) when it went down there — rbOwned — and
  // the generic key path's when it went down under a menu or card (held). Parking at mom's opens her
  // sleep card mid-press: the card layout re-sent RB's Space, and the park brake latched and let go again.
  const rbOwned = rbHeld || rbAt >= 0, rbGeneric = (!drive && !rbOwned) || held.has(RB)
  for (const gp of navigator.getGamepads()) {
    if (!gp || gp.mapping !== 'standard') continue
    any = true
    thr = Math.max(thr, trigger(gp, 7))
    brk = Math.max(brk, trigger(gp, 6))
    const s = deadzone(gp.axes[0], PAD_PARAMS.stickDeadzone)
    if (Math.abs(s) > Math.abs(steer)) steer = s
    const py = deadzone(gp.axes[1], PAD_PARAMS.stickDeadzone)
    if (Math.hypot(s, py) > Math.hypot(panX, panY)) { panX = s; panY = py }
    const lx = deadzone(gp.axes[2], PAD_PARAMS.stickDeadzone), ly = deadzone(gp.axes[3], PAD_PARAMS.stickDeadzone)
    if (Math.hypot(lx, ly) > Math.hypot(lookX, lookY)) { lookX = lx; lookY = ly }
    gp.buttons.forEach((b, i) => { if (b.pressed && (i !== RB || rbGeneric)) down.add(i) })
    if (gp.buttons[RB]?.pressed) rbDown = true
    if (gp.buttons[VIEW]?.pressed) viewDown = true
    if (gp.buttons[menuBtn]?.pressed) bDown = true
    if (gp.buttons[UP]?.pressed) dpad |= 1
    if (gp.buttons[DOWN]?.pressed) dpad |= 2
    // FEAT-254 (owner, 2026-11-17): the left stick walks the B menu too — only with B held; the edge test below
    // makes a held deflection one step, as the D-pad's is.
    if (gp.buttons[menuBtn]?.pressed) { if (gp.axes[1] < -NAV_STICK) dpad |= 1; if (gp.axes[1] > NAV_STICK) dpad |= 2 }
    if (gp.buttons[RIGHT]?.pressed) rightDown = true
    const mapOnly = map && !card   // FEAT-239: the map's own layout leaves D-pad ← / → spare (the shoulders flip)
    if (menu || card || map) for (const [k, b] of NAV) if (!(mapOnly && (b === 14 || b === 15)) && gp.buttons[b]?.pressed) nav.add(k)
    if (menuHolds) {   // the left stick navigates a menu that holds the truck; on a card and the pause menu it is still steering
      const ax = gp.axes[0], ay = gp.axes[1]
      if (ay < -NAV_STICK) nav.add('ArrowUp'); if (ay > NAV_STICK) nav.add('ArrowDown')
      if (ax < -NAV_STICK) nav.add('ArrowLeft'); if (ax > NAV_STICK) nav.add('ArrowRight')
    }
  }
  pad.panX = map ? panX : 0
  pad.panY = map ? panY : 0
  pad.zoom = map ? -lookY : 0
  // The sticks and triggers are a holding menu's; on the map only the left stick is (its pan), never the pedals.
  if (menuHolds) thr = brk = steer = 0
  else if (map) steer = 0
  if (pad.filming === 'fly') thr = brk = steer = 0   // FEAT-399: the free-fly rig owns both sticks and the triggers
  pad.throttle = thr
  pad.brake = ltPump ? 0 : brk
  if ((ltPump && brk > 0.2) !== ltF) { ltF = !ltF; sendKey(ltF ? 'keydown' : 'keyup', 'f'); if (ltF) pad.active = true }
  pad.steer = steerCurve(steer, PAD_PARAMS.steerAssist ? 0 : PAD_PARAMS.steerShape)
  // FEAT-369: with a menu or card open (the map keeps the right stick for zoom) a scrolling panel takes it, and the camera does not orbit.
  const scrolls = (menu || card) && !map && (lookX || lookY) && !!pad.scrollBox()
  pad.scrollY = scrolls ? lookY : 0
  if (scrolls) lookX = lookY = 0
  pad.lookX = lookX   // camera.js reads these; looking around never takes the driving away from
  pad.lookY = lookY   // the keyboard, so they do not set pad.active

  const now = performance.now()
  if (rbDown && !rbGeneric) {
    if (!rbOwned) {
      pad.active = true
      if (pad.throwReady() && !L.aThrow) rbAt = now   // DEC-616: in 'do not be late' A throws; RB is the upshift at once
      else { rbHeld = true; if (rbKey) sendKey('keydown', rbKey) }
    } else if (rbAt >= 0 && (!drive || now - rbAt >= PAD_PARAMS.throwTapMs)) { rbAt = -1; rbHeld = true; if (rbKey) sendKey('keydown', rbKey) }
    // ↑ a held-back press that can no longer throw (a card came up under it) is the role it would have been
  } else if (!rbDown) {
    if (drive && rbAt >= 0 && any) { sendKey('keydown', 'f'); sendKey('keyup', 'f') }   // a tap: throw
    else if (rbAt >= 0 && any && rbKey) { sendKey('keydown', rbKey); sendKey('keyup', rbKey) }      // …or, off the drive layout, a brake tap
    if (rbHeld && rbKey) sendKey('keyup', rbKey)
    rbAt = -1; rbHeld = false
  }
  if (rbMenu) bDown = rbHeld   // Ventura Highway: the menu is RB's role once the press is past any throw hold-back
  // A button keeps the key it went down with, so a press that opens or closes a menu still releases
  // the key it sent. D-pad ↓ pressed under the held menu button walks the icon menu: silent for the rest of its press.
  for (const i of down) if (!held.has(i)) {
    let k = keys[i]
    if (i === 1 && L.byB) {   // DEC-465: Ventura Highway's B on the result card (back at rest, else the upshift) and at the pump (closes it)
      if (keys === L.result) k = pad.atRest() ? 'Escape' : BUTTON_KEYS[0]
      else if (keys === L.pump) { pad.pumpClose?.(); pad.active = true }
    }
    if (drive && i === 0 && pad.abandonArmed()) { pad.abandonConfirm(); pad.active = true; k = null }   // DEC-574: A confirms an armed abandon, silent as a drive key
    else if (drive && i === 0 && L.aThrow && pad.throwReady()) { sendKey('keydown', 'f'); sendKey('keyup', 'f'); pad.active = true; k = null }   // DEC-616: while aiming A throws and is silent as a drive key (no handbrake / park from this press)
    // FEAT-424 (DEC-855, DEC-870): the button a live dialogue card prints turns it, ahead of its own role; B over an open card or the
    // map. B as the drive layout's menu button is read below (cardHolds).
    else if (((i === 1 && (card || map || menu)) || (drive && NAMES[i] === pad.cardKey() && i !== menuBtn)) && pad.cardTurn()) { pad.active = true; k = null }
    if (k == null || (drive && bDown && i === DOWN)) k = null
    held.set(i, k)
    if (k != null) { sendKey('keydown', k); pad.active = true; pad.mouseLive = false }
  }
  for (const [i, k] of held) if (!down.has(i)) { held.delete(i); if (k != null) sendKey('keyup', k) }
  if (thr > 0 || brk > 0 || steer !== 0) pad.active = true
  if (map && (pad.zoom || pad.panX || pad.panY)) pad.active = true   // the map's cursor is the pad's, unlike the camera

  // FEAT-288 (DEC-422, owner: "press any key should override holding B for the B menu"): over a press-any-key card B is
  // that key — one press, one card — and the B menu stays shut until B is let go.
  // FEAT-403 (DEC-804): over a live card (read while driving) B is its optional early turn, Enter's (Escape would pause).
  if (drive && bDown && !bSpent && !bMenu && pad.cardHolds()) { const k = pad.cardLive() ? 'Enter' : 'Escape'; sendKey('keydown', k); sendKey('keyup', k); bSpent = true }
  if (drive && bDown && !bSpent) {
    if (!bMenu) { bMenu = true; pad.active = true; pad.hudMenu?.open() }
    if (dpad & 1 & ~dPrev) pad.hudMenu?.move(-1)
    if (dpad & 2 & ~dPrev) pad.hudMenu?.move(1)
  } else if (bMenu) {
    bMenu = false
    if (drive && any) pad.hudMenu?.select()   // released: open the pick
    else pad.hudMenu?.cancel()                // a menu/card took over, or the pad was unplugged
  }
  if (drive && rightDown && !bDown) {
    if (rightAt < 0) { rightAt = now; rightReset = false; pad.active = true }
    else if (!rightReset && now - rightAt >= VIEW_HOLD_MS) { rightReset = true; sendKey('keydown', 'r') }
  } else {
    if (rightReset) sendKey('keyup', 'r')
    rightAt = -1; rightReset = false
  }
  if (!drive && bDown) bSpent = true
  if (!bDown) bSpent = false
  dPrev = dpad
  if (nav.size || (map && (pad.panX || pad.panY || pad.zoom)) || bDown) pad.mouseLive = false   // FEAT-255
  for (const k of nav) {
    const t = navNext.get(k)
    if (t === undefined || now >= t) {
      navNext.set(k, t === undefined ? now + NAV_DELAY_MS : t + NAV_REPEAT_MS)
      sendKey('keydown', k); sendKey('keyup', k)
    }
  }
  for (const k of navNext.keys()) if (!nav.has(k)) navNext.delete(k)

  if (menu) {   // View is silent in a menu: a press in flight dies quietly (a reset already firing lets go)
    if (viewDownAt >= 0 && viewSkip) sendKey('keyup', 'm')
    viewDownAt = -1; viewDown = false; viewSkip = false
  }
  if (viewDown) {
    const now = performance.now()
    if (viewDownAt < 0) {
      viewDownAt = now; pad.active = true
      viewSkip = pad.skipHold()
      if (viewSkip) sendKey('keydown', 'm')
    }
  } else if (viewDownAt >= 0) {
    if (viewSkip) sendKey('keyup', 'm')
    else if (any) { sendKey('keydown', 'm'); sendKey('keyup', 'm') }   // not on an unplug mid-press
    viewDownAt = -1; viewSkip = false
  }
  pad.present = any   // PERF-56 MAIN-01: a standard pad is connected (main.js skips the rumble signal without one)
  if (!any) pad.active = false   // unplugged: the keyboard drives again with no keypress needed
  // Key hints show the device that last drove (park-badge.js keycap: body.pad-on swaps the labels).
  if (pad.active !== padShown) { padShown = pad.active; document.body.classList.toggle('pad-on', padShown) }

  requestAnimationFrame(poll)
}

if (typeof navigator !== 'undefined' && navigator.getGamepads) {
  // Synthetic events are untrusted, so the pad's own replayed keys never hand control back.
  document.addEventListener('keydown', e => { if (e.isTrusted && !e.repeat) { pad.active = false; pad.mouseLive = true } }, true)
  // FEAT-255: only a pointer that really moved gives hover back (a resting one fires zero-movement events).
  document.addEventListener('pointermove', e => { if (e.isTrusted && (e.movementX || e.movementY)) pad.mouseLive = true }, true)
  for (const ev of ['gamepadconnected', 'gamepaddisconnected'])   // BUG-189: a (re)connected pad's triggers wait for rest
    globalThis.addEventListener?.(ev, e => { trigArmed.delete(`${e.gamepad.index}:6`); trigArmed.delete(`${e.gamepad.index}:7`) })
  requestAnimationFrame(poll)
}
