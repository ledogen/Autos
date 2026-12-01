---
id: DEC-569
status: standing
decided: 2026-11-30
area: ui
governs: [FEAT-342, src/hud-menu.js, src/main.js, index.html, Roamer HUD, side menu, tutorial objective]
supersedes: []
---
# DEC-569: Roamer UI round three (owner's review of the round-two build)

## Ruling
The owner's words, in chat, 2026-11-30, after driving the branch:
- "job details key: first available from z,x,c,v,b,n" (resolves to N: Z camp, X tow, C camera, V truck, B hold).
- "hold m to skip tutorial needs to be relocated"; "skip prompt top center is good".
- The tutorial objective "should be '1.5 mi Drive to Mom's'". "its contextual. most missions are driving somewhere though. maybe it says 'camp at xxx' for katies mission or 'pump gas'. tutorial only, we have job cards for the regular missions".
- Energy and hunger: "center both of them on the whole scroller including the top arrow not just the labels because the whitespace looks uneven when the ribbon is not nearby".
- "move the energy/hunger meter to the left of the wallet/time/deeds. make them the same vertical height."
- Hold B: "the icons should stay exactly where they were and the words should appear to the side like you're popping open a minimized menu. i prefer the vertical spacing of the expanded menu to the collapsed one. grow the collapsed b menu width slightly too the horizontal margins are tight".
- "to reflect actual availability all icons should go grey in motion except the camping one which should stay inked."
- Mouse: "the entire row should highlight on mouseover".
- "the row that says hold b should also turn into a 'close menu' button in case someone holds b but doesnt want to pick anything. should be the default selection when the menu is opened. same on keyboard b and arrow keys should allow you to scroll the menu so its better mirrored across the input methods".

## Why
The round-two build changed row heights when the list opened, hid the row from the mouse, and left no way to back out of the list.

## Replaces
DEC-568's cursor start (it started on Job details; it now starts on Close menu). DEC-553's "first free of Z, X, C, V, B" gains N.

## Source
Owner chat, 2026-11-30 (orchestrator session).
