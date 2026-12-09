---
id: DEC-667
status: standing
decided: 2026-12-09
area: ui
governs: BUG-316, src/gamepad.js, gamepad, controller, pad layout, Professor, card
supersedes:
---

# DEC-667: In Professor too, a plain card closes on B or A, never RB

**Ruling.** The owner, tracker inbox, 2026-12-09 (BUG-316): "If you select the run past the slides but it's not within the time
window that you can start the run and ask you to close that menu with RB which is not the right button [...] Going back after
not being able to do the run should either be B or A. It seems like we're capturing the handbrake pull and it gets triggered
on the next input which is a bug".

Orchestrator's reading, flagged: the rule is applied to every plain card in Professor (offer, camp, inventory, the boss "not
now" card), because RB there sent Space, which is both the card's back and the park-brake tap: closing a card with it
un-latched the park brake and the truck rolled. RB on a plain card is now silent, as in Ventura Highway (DEC-467). The result
card (drive-through, RB = Space) and the boss charge throw (DEC-499) are untouched.

**Why.** One button, one job: a back button that also releases the park brake rolls the truck away.

**Replaces.** DEC-467's "Professor is unchanged" for plain cards only (RB = Space as back).

**Source.** Tracker inbox 20261209081256-r82s, 2026-12-09.
