---
id: DEC-568
status: standing
decided: 2026-11-30
area: ui
governs: FEAT-342, src/main.js, src/hud-menu.js, src/damage-screen.js, index.html, job block, side menu, hold B, symbol column, fragile readout, vehicle diagnostics, damage screen, night mode, Roamer, UI style
supersedes:
---
# DEC-568: Roamer UI workshop, round two: the side column, the fragile readout, the diagnostics colours, no night mode

**Ruling.** On the round-two boards of the design canvas, in comments, the owner:

- Side menu as a column left of the job panel (his idea, "could we do the icons vertically to the left of the info panel so they expand naturally once youre in the b menu and push the info panel to the side"): "I think the vertical layout on the side of the info card only works if it's the width of the symbols and no wider. The solution for gamepad is put hold above B vertically… I like expand on keyboard B and hover". So: the resting column is one symbol wide; it widens into the list only while B is held (controller or keyboard) or the mouse hovers it.
- The reset symbol: "should be a tow truck symbol".
- Fragile readout: "pick style A" (two rows with horizontal bars: Cargo %, and Shock on a track marked 1 %, 10 %, 100 %).
- Vehicle diagnostics: "A is the most readable at a glance. sorry to r/g colorblind players. we can add an accessibility option to change the color scale" (palette fills olive, mustard, orange, red, each part outlined in ink).
- Night: "no dimming or nightmode flip for now".
- The halved double rule and the faded scroller edges as drawn: "approved".

Open after this round: how a keyboard shows each key in the one-symbol column (under the symbol, or a corner tag), what "dont love the red banner" covers, and whether an out-of-time job's band turns red.

**Why.** His picks from the canvas. On night, the orchestrator had argued against building it before a real night drive shows a problem.

**Replaces.** DEC-553's symbol ROW in the job block (the symbols move to a column); DEC-567's "key letter beside each" for W3 is refined by the column. DEC-553 otherwise stands (the list while B is held; job details in it).

**Source.** Owner, canvas comments, 2026-11-30.
