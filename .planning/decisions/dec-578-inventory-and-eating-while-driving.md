---
id: DEC-578
status: standing
decided: 2026-12-01
area: ui
governs: FEAT-350, FEAT-349, src/inventory-screen.js, src/inventory.js, inventory, eating, side menu, B menu
supersedes:
---

# DEC-578: The inventory opens while driving, and eating works while driving and takes no time

**Ruling.** The owner, in the tracker inbox, 2026-12-01: "we should allow inventory screen and eating while driving - eating should take no time if it does already".

In chat the same day: "allow use of the inventory screen and eating food while driving I think it would be more fun to add that chaos if a player is willing to engage with it I also often wonder what's in my inventory and realize I have to wait to stop to check because I'm in a mission."

**Why.** Checking what you carry should not need a stop in the middle of a job. Eating at the wheel is a risk the player chooses.

**Replaces.** The inventory screen's "parked only" gate (`src/inventory-screen.js`), for opening the screen and for eating. Nothing here rules on other item uses (tools, the hi-lift, cooking): they keep their own gates.

**Source.** Inbox note 20261202055948-sos6 and chat, 2026-12-01.
