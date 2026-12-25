---
id: DEC-870
status: standing
decided: 2026-12-24
area: ui
governs: FEAT-424, DEC-804, DEC-422, DEC-431, DEC-855, src/dialogue-view.js, src/gamepad.js, dialogue, cards, pad, prompt, manual gearbox
supersedes:
---

# DEC-870: Every dialogue card prints the button that turns it: A, or B where A is taken

**Ruling.** Owner: "It's not immediately obvious how you advance the dialogue. Consider adding a button prompt." And: "We need to print the dialogue skip button somewhere on the card. It's probably fine and automatic if A can skip cards, since that's naturally what I press, but for manual transmission, since A is reserved, we should say 'Press B to advance card' or 'Press B to skip'."

As built: "press [key] to continue" on a card that holds the game, "press [key] to skip" on one read on the move; a card that waits for an action names the action. On the pad the key is A; it is B with a manual gearbox, in a layout where A is the handbrake, and over an open screen, whose A is its own. In Ventura Highway with a manual B is the upshift too, so it is RB, the side menu's button. The printed button is the one that works.

**Why.** Nothing on the card said how to turn it, and A did nothing on a card read while driving.

**Replaces.** In part, DEC-804: B alone turned a live card on the pad.

**Source.** The owner's note while playing the tutorial, 2026-12-24 (FEAT-424); the "As built" words are lane N1's, under DEC-810.
