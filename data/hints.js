// data/hints.js — FEAT-395 (DEC-692, DEC-694, DEC-701): the first-time hints. One row per hint; src/hints.js shows each once.
//   id      the key the player's seen/used store files it under (never rename one: the store would forget it)
//   text    one short line in the System voice (the game talks, never a character); no key names in it, the keycaps follow
//   keys    keycaps drawn after the text: a label (the keycap's own pad button), or [label, pad button] where the pad's differs;
//           a pad of '@menu' / '@throw' is the layout's role button (gamepad.js padRoleName), false = no pad button
//   taught  the tutorial teaches it: starts as seen once the tutorial is played through, live when it was skipped
// The trigger (the game event that calls hintFire(id)) and the use (hintUse(id), which retires it) are hooked in
// src/main.js at the event itself. DEC-321: no reset is taught, so no hint about resetting.
export const HINTS = [
  { id: 'offers', text: 'flip between the offers', keys: [['Q', 'LB'], ['E', 'RB']] },
  { id: 'camp', text: 'cook, relight the fire or break camp from the camp card' },
  { id: 'hilift', text: 'stuck on your side or a rock? heave the hi-lift jack from the inventory', keys: [['Tab', '@menu']] },
  { id: 'quick', text: 'use the item in a quick slot, even while driving', keys: [[1, false], [2, false], [3, false], [4, false]] },
  // Save & exit is in the pause menu any time; it needs the truck parked (and no unpaid cart or pump fuel). Shown at the first pause.
  { id: 'saveExit', text: 'to save and leave, park the truck, then pick save & exit: the main menu continues the run' },
  { id: 'mapPan', text: 'drag the map to pan it, then re-center on the truck', keys: [['C', 'left stick click']] },
  { id: 'mapShop', text: 'flip the list to shopping, then open a shop to see its stock', keys: [['Q', 'X'], ['Enter', 'A']] },
  { id: 'camera', text: 'change the camera view', keys: [['C', 'right stick click']] },
  { id: 'rank', text: 'the rank tape shows up near the S and A time lines: beat them for the better rank' },
  { id: 'due', text: "the job card's due time counts down: miss it and the job expires" },
  { id: 'paperThrow', text: 'aim at the porch, then throw the paper', keys: [['F', '@throw']] },
  { id: 'padMap', text: 'open the map with the back button', keys: ['M'] },
  { id: 'padDrive', text: 'right trigger drives, left trigger brakes and reverses', keys: [['W', 'RT'], ['S', 'LT']] },
  { id: 'holdB', text: 'hold for the side menu: inventory, camping, vehicle condition', keys: [['Tab', '@menu']], taught: true },
  { id: 'advance', text: 'move a card on', keys: [['any key', '@menu']], taught: true },
]
