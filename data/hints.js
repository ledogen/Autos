// data/hints.js — FEAT-395 (DEC-692, DEC-694, DEC-701): the first-time hints. One row per hint; src/hints.js shows each once.
//   id      the key the player's seen/used store files it under (never rename one: the store would forget it)
//   kb / pad  the keyboard's line and the pad's line (DEC-704: button first, inline, then the action in a few words). A keycap is a
//             {token} in the line: {C}, {LS}; in a pad line {@menu} / {@throw} is the layout's role button (gamepad.js padRoleName).
//             The pad line shows while the pad drives, the kb line otherwise; a row with only a kb line shows it to both.
//   text      a hint with no button: one plain line for both devices (System voice: the game talks, never a character)
//   anchor    optional element selector: "this meter" hints show beside that element instead of the bottom-left toast
//   taught  the tutorial teaches it: starts as seen once the tutorial is played through, live when it was skipped
// The trigger (the game event that calls hintFire(id)) and the use (hintUse(id), which retires it) are hooked in
// src/main.js at the event itself. DEC-321: no reset is taught, so no hint about resetting.
export const HINTS = [
  { id: 'offers', kb: '{Q} / {E} to flip between the offers', pad: '{LB} / {RB} to flip between the offers' },
  { id: 'vibe', text: 'Camp Vibe is how good this spot is for sleep: flat ground, a view, shade and water. A better vibe rests you faster.' },
  { id: 'rate', text: 'Arrows on Energy mean it is draining faster than normal. Hunger does it: eat.', anchor: '#em-rate' },
  { id: 'camp', text: 'Cook, relight the fire or break camp from the camp card.' },
  { id: 'hilift', kb: '{Tab} for the inventory: heave the hi-lift jack if you are stuck on your side or a rock', pad: 'Hold {@menu} for the inventory: heave the hi-lift jack if you are stuck on your side or a rock' },
  { id: 'quick', kb: '{1} {2} {3} {4} to use the item in a quick slot, even while driving' },
  // Save & exit is in the pause menu any time; it needs the truck parked (and no unpaid cart or pump fuel). Shown at the first pause.
  { id: 'saveExit', text: 'Park the truck, then pick save & exit. The main menu continues the run.' },
  { id: 'mapPan', kb: '{mouse} to pan, recenter with {C}', pad: '{LS} to pan, click to recenter' },
  { id: 'mapShop', kb: '{Q} to change to shopping mode, {Enter} to view stock', pad: '{X} to change to shopping mode, {A} to view stock' },
  { id: 'camera', kb: '{C} to change the camera view', pad: 'Click {RS} to change the camera view' },
  { id: 'rank', text: 'This meter shows you your current mission rank. These are the times to beat.', anchor: '#rt-strip' },
  { id: 'due', text: 'Finish the mission before this timer or it expires.', anchor: '#jb-due' },
  { id: 'paperThrow', kb: 'Hold {F} to aim, release to throw', pad: '{LS} to aim, tap {@throw} to throw' },
  { id: 'padMap', pad: '{◂ Back} to open the map' },
  { id: 'padDrive', pad: '{RT} to drive, {LT} to brake and reverse' },
  { id: 'holdB', pad: 'Hold {@menu} for the side menu: inventory, camping, vehicle condition', taught: true },
  { id: 'advance', kb: '{any key} to move a card on', pad: '{@menu} to move a card on', taught: true },
]
