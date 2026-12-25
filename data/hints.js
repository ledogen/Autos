// data/hints.js — FEAT-395 (DEC-692, DEC-694, DEC-701): the first-time hints. One row per hint; src/hints.js shows each once.
//   id      the key the player's seen/used store files it under (never rename one: the store would forget it)
//   kb / pad  the keyboard's line and the pad's line (DEC-704: button first, inline, then the action in a few words). A keycap is a
//             {token} in the line: {C}, {LS}; in a pad line {@menu} / {@throw} is the layout's role button (gamepad.js padRoleName).
//             The pad line shows while the pad drives, the kb line otherwise; a row with only a kb line shows it to both.
//   text      a hint with no button: one plain line for both devices (System voice: the game talks, never a character)
//   noLoad    true: means nothing away from its own moment, so the loading screen never shows it
//   on        'map' / 'road': its button means this only with the map open / shut, so the toast hides the rest of the time (index.html)
//   anchor    optional element selector: "this meter" hints show beside that element instead of the bottom-left toast
// FEAT-403 (DEC-803, DEC-782: "dont double explain things"): no row repeats what the tutorial teaches, for any player —
//   the vibe bar, the rank, the map, the pedals, hold B and the card advance are the tutorial's alone.
// The trigger (the game event that calls hintFire(id)) and the use (hintUse(id), which retires it) are hooked in
// src/main.js at the event itself. DEC-321: no reset is taught, so no hint about resetting.
export const HINTS = [
  { id: 'offers', kb: '{Q} / {E} to flip between the offers', pad: '{LB} / {RB} to flip between the offers' },
  { id: 'rate', text: 'Arrows on Energy mean it is draining faster than normal. Hunger does it: eat.', anchor: '#em-rate' },
  { id: 'camp', text: 'Cook, relight the fire or break camp from the camp card.', anchor: '#camp-panel' },
  { id: 'hilift', kb: '{Tab} for the inventory: heave the hi-lift jack if you are stuck on your side or a rock', pad: 'Hold {@menu} for the inventory: heave the hi-lift jack if you are stuck on your side or a rock' },
  { id: 'spareFlat', kb: '{E} for the Shop tab: your spare is flat, patch it under My items', pad: '{RB} for the Shop tab: your spare is flat, patch it under My items' },
  { id: 'quick', kb: '{1} {2} {3} {4} to use the item in a quick slot, even while driving' },
  // Save & exit is in the pause menu any time; it needs the truck parked (and no unpaid cart or pump fuel). Shown at the first pause.
  { id: 'saveExit', text: 'Park the truck, then pick save & exit. The main menu continues the run.' },
  { id: 'mapPan', on: 'map', kb: '{mouse} to pan the map, {C} to recenter it', pad: '{LS} to pan the map, click to recenter it' },
  { id: 'mapStep', on: 'map', kb: '{↑} {↓} {←} {→} to step from place to place: work, shelves and prices', pad: '{D-pad} to step from place to place: work, shelves and prices' },   // [DEFAULT]
  { id: 'camera', on: 'road', kb: '{C} to change the camera view', pad: 'Click {RS} to change the camera view' },
  { id: 'due', text: 'Due in is the deadline, in game time. Past it the job expires.', anchor: '#jb-due' },
  { id: 'paperThrow', kb: 'Hold {F} to aim, release to throw', pad: '{RS} to aim, tap {@throw} to throw', noLoad: true },
]
