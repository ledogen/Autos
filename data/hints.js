// data/hints.js — FEAT-395 (DEC-692, DEC-694): the first-time hints. One row per hint; src/hints.js shows each once.
//   id      the key the player's seen/used store files it under (never rename one: the store would forget it)
//   text    one short line in the System voice (the game talks, never a character); no key names in it, the keycaps follow
//   keys    keycaps drawn after the text: a label, or [label, pad button] where the pad's differs (park-badge.js keycap)
//   taught  the tutorial teaches it: starts as seen once the tutorial is played through, live when it was skipped
// The trigger (the game event that calls hints.fire(id)) and the use (hints.use(id), which retires it) are hooked in
// src/main.js at the event itself. DEC-321: no reset is taught, so no hint about resetting.
export const HINTS = [
  { id: 'offers', text: 'flip between the offers', keys: [['Q', 'LB'], ['E', 'RB']] },
  { id: 'camp', text: 'cook, fish, relight the fire or break camp from the camp card' },
  { id: 'hilift', text: 'stuck on your side or a rock? heave the hi-lift jack from the inventory', keys: [['Tab', 'B']] },
  { id: 'quick', text: 'use the item in a quick slot, even while driving', keys: [1, 2, 3, 4] },
  { id: 'saveExit', text: 'park, then save & exit here to keep the run and resume it later' },
]
