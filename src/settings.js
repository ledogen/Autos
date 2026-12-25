// src/settings.js — the player's saved choices (FEAT-41 run setup + settings page).
//
// One localStorage key. Storage can be missing, blocked (private window, previews) or hold junk from
// an older build, so every access is wrapped and anything unusable falls back to the defaults: the
// game must play identically with no storage at all. Pure apart from that one key — main.js applies
// the values (PAD_PARAMS, RANGER_PARAMS, the gearbox, the world preset).

const KEY = 'autos-settings/1'

// DEC-583: the re-centre time's last notch, past 5 s: never re-centre. A number because JSON cannot hold Infinity
// (it saves as null); camera.js reads any value at or above it as "never".
export const ORBIT_HOLD_NEVER = 6

export const SETTINGS_DEFAULTS = Object.freeze({
  // The world knobs (src/world-presets.js KNOBS), Classic's by default. Off-grid values from an old or
  // edited save fall back to Classic when applied.
  worldTerrain: 100,        // terrain relief, % of Classic
  worldPoi: 100,            // POI spacing, % of Classic
  worldRoads: 180,          // roadV2.wGrade: 180 normal (Classic) · 290 gentle
  // FEAT-296 (DEC-433): the setup page's rule rows (data/difficulty.js levels), Classic's by default. A run copies them
  // into its save at start (main.js _runRules): the run keeps its own rules whatever this page says later.
  ruleDamage: 'medium',     // none · low · medium
  ruleHunger: 'normal',     // off · low · normal
  ruleCost: 'normal',       // off · low · normal ("medium" before DEC-475: main.js reads it as normal)
  ruleFuel: 'normal',       // off · low · normal (DEC-475)
  ruleTows: '0',            // free tows a run: 0 · 1 · 3 · 5 · 10 · infinite (DEC-475)
  ruleDeath: 'on',          // on · off (DEC-475)
  gearbox: 'auto',          // 'auto' = the truck's own automatic · 'manual' = the M5OD-R1 (FEAT-126)
  steerAssist: true,        // PAD_PARAMS.steerAssist (FEAT-125; FEAT-338 made it the slip cap, DEC-537)
  oversteerAssist: false,   // PAD_PARAMS.oversteerAssist — FEAT-338 (DEC-537): the stick commands the front slip angle
  clutchAssist: true,       // RANGER_PARAMS.clutchAssist (FEAT-126)
  abs: true,                // RANGER_PARAMS.abs — anti-lock brakes (src/abs.js)
  throttleAssist: true,     // RANGER_PARAMS.throttleAssist — the skilled foot (src/traction.js, FEAT-159; owner 2026-11-02: on)
  tractionControl: false,   // RANGER_PARAMS.tractionControl — brake + torque traction control (FEAT-159; owner: off)
  stickDeadzone: 0.10,      // PAD_PARAMS.stickDeadzone — keep equal to gamepad.js's default
  steerShape: 1,            // PAD_PARAMS.steerShape — likewise, 100 % when first toggled on (DEC-489) (0 linear … 1 parabolic … 1.5)
  padLayout: 'Professor',   // PAD_PARAMS.padLayout — DEC-431: 'Professor' · 'Ventura Highway' · 'do not be late' (gamepad.js PAD_LAYOUTS)
  orbitHold: 1,             // PAD_PARAMS.orbitHold — DEC-583: orbit re-centre time, s: 0–5 in 0.25 s notches, ORBIT_HOLD_NEVER = never
  orbitReturnSpeed: 90,     // PAD_PARAMS.orbitReturnSpeed — DEC-583: orbit re-centre speed, deg/s (30–600); owner default 1 s and 90 deg/s, 2026-12-02
  reverseFlip: true,        // PAD_PARAMS.reverseFlip — DEC-583: the chase camera swings to the front while reversing; the cockpit view looks out the back
  screenShake: true,        // FEAT-367 (DEC-651): the small camera shake on a hit (src/hit-feedback.js); the edge flash has no toggle
  vibration: 1,             // RUMBLE_PARAMS.vibration — controller vibration master: 0 off · 0.5 low · 1 normal · 1.5 high (FEAT-247)
  uiScale: 100,             // FEAT-355 (DEC-622): the 2D layer's size, percent, 50–160 in 10s. 100 = the size drawn (was 'small'), 140 = was 'big' (DEC-464). main.js _applyUiScale
  quality: 'Normal',        // the master Quality tier (main.js QUALITY_PRESETS): 'Low' · 'Normal' · 'High' · 'Ultra' (owner, 2026-12-24: on the settings screen)
  frameCap: 60,             // PERF-48 (DEC-185): render frames per second — 60 · 30 · 90 · 120 · 0 = the display's own rate (BUG-169, DEC-224). Physics is not capped
  fpsCounter: false,        // FEAT-432 (DEC-980): the frame-rate readout in the top right corner
  // FEAT-184 (DEC-148, owner 2026-11-14: "no setting", "there is no more flag"): not a choice and not on any page — the
  // one mark of "this browser has played an opening before" (finished or skipped: main.js _markPlayed). Until it is set,
  // a skip asks "are you sure" first. It replaced the "always skip the tutorial" setting.
  playedBefore: false,
  units: 'imperial',        // FEAT-408 (DEC-743): 'imperial' (mph, mi, ft, lb, gal; DEC-519) · 'metric' (km/h, km, m, kg, L): every number shown, src/units.js
  hints: true,              // FEAT-395: the first-time hints (src/hints.js) show; what was seen is its own store, not here
  // No last seed: the seed field is always blank (owner, 2026-09-06) — remembering it would make
  // "just press start" mean "replay the same world forever".
})

/** The browser's key-value storage, or null. With site data blocked, merely READING globalThis.localStorage throws, so no
 *  function may name it as a default parameter (evaluated outside its own try): the game then never booted. */
export function browserStorage () { try { return globalThis.localStorage } catch { return null } }

/** The saved settings over the defaults. Unknown keys and wrongly-typed values are dropped. */
export function loadSettings (storage = browserStorage()) {
  const out = { ...SETTINGS_DEFAULTS }
  try {
    const saved = JSON.parse(storage.getItem(KEY))
    if (saved?.uiScale === 'small') saved.uiScale = 100   // FEAT-355: the old two-value setting
    else if (saved?.uiScale === 'big') saved.uiScale = 140
    for (const k of Object.keys(out)) if (typeof saved?.[k] === typeof out[k]) out[k] = saved[k]
  } catch { /* missing, blocked or corrupt → defaults */ }
  // DEC-583: DEC-575 saved 0–2 s in 0.1 s notches — land it on the new 0.25 s notch (or never). The old
  // orbitReturnGain is an unknown key now and is dropped above.
  out.uiScale = Math.max(50, Math.min(160, Math.round(out.uiScale / 10) * 10))
  out.orbitHold = out.orbitHold >= ORBIT_HOLD_NEVER ? ORBIT_HOLD_NEVER : Math.max(0, Math.min(5, Math.round(out.orbitHold * 4) / 4))
  return out
}

/** Persist `s`. A blocked storage loses the save, never the game. */
export function saveSettings (s, storage = browserStorage()) {
  try { storage.setItem(KEY, JSON.stringify(s)) } catch { /* blocked → this session only */ }
}
