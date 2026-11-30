---
id: DEC-567
status: standing
decided: 2026-11-30
area: ui
governs: FEAT-342, src/main.js, src/hud-menu.js, src/rank-timer.js, src/inventory-screen.js, index.html, job block, objective, symbol row, scrollers, rank timer, inventory, abandon, beta tag, Roamer, UI style
supersedes:
---
# DEC-567: Roamer UI workshop, round one: the owner's rulings on the build he drove

**Ruling.** After driving stages 0 to 6, on the canvas workshop list (W1 to W8), the owner:

- W1 (a): the objective gets the band too. W2: "it should just say "1.5 mi to Mom's" and get a single rule below to separate from the other controls… it should also get the green banner and say "Objective" instead of job but functionally jobs and objective should share a style."
- W3 (a): unframed, smaller symbols with the key letter beside each. "unframed would give back a little space to the symbols."
- W5: "fade. Risk of Rain does it well" (the scroller tapes fade at the window's edges).
- W6: "update to match new style" (the inventory screen; the fragile job's bars get their own pick).
- W7: the rank scroller appearing only near the end is intended. "i vote we keep the timer and switchover"; the timer line reads "S rank - 02:56".
- Rows: "lets try to enforce wrapping limits too. clock should fit on one line… reduce the bold font of "leave the green circle to start" to get it on one line. if it reads cramped that line can get extra vertical margin on the bottom".
- "it would be nice if the job details are shown after accepting the job but it autocollapses if you drive out of the circle or interact with the side menu. we should plan to add animation transitions between these different states but only after the states are decided."
- "job details should just be another option in the hold menu".
- "we should abandon the beta tag everywhere since it undercuts the cleanliness."
- "abandoning a mission should be done from the b menu or a hotkey or clicking the abandon icon in the b menu area. ideally its the bottom or top of the b menu. should require parking". No job card with an Accept button is shown for an abandoned job.

Open after this round, not ruled: W4 (night: he is open to an olive-brown flip and asked whether dimming the paper progressively to 50 % would read), W8, the side menu as a vertical column, the fragile bars and the vehicle diagnostics colours (three prototypes each, his pick), and what "dont love the red banner" covers.

**Why.** The build did not quite match the boards; these are his corrections.

**Replaces.** DEC-560's reading that the rank row stays on screen for the whole job is not changed: the timer line shows first, the scroller near the end, as before FEAT-342.

**Source.** Owner, chat, 2026-11-30.
