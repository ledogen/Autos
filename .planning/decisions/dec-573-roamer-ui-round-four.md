---
id: DEC-573
status: standing
decided: 2026-12-01
area: ui
governs: FEAT-342, src/hud-menu.js, src/main.js, index.html, Roamer HUD, side menu, camp card, shop screen, vehicle diagnostics
supersedes:
---
# DEC-573: Roamer UI round four (owner's review of the round-three build)

**Ruling.** The owner, in chat, after reviewing the round-three build:
- "job details is not greyed since its accessible while driving". Row height (36 px): "all good".
- "i to start truck and damage warnings need to be restylized to match ui"
- "vehicle diagnosic screen needs to be redesigned. give me 2 styles to pick from (list position and size, selection layout"
- "camping tab needs to pop out of the b menu tabs. its drawn on top right now. if theres a mission card it shoul push it to the side and stay onm the edge"
- "after opening something, tapping B should always close whatever window is open. So the B menu, hold B, and then the close menu button should turn into a back button when any windows are open. mashing b should take you to the game"
- "camping menu "camp" is the wrong style"
- "we should add a go to map button from mission cards."
- "shops, push the wallet and hunger scroller to the top middle of the screen. They should stay in the corner and the shop should disappear below it."
- "shop names are using the same style that camping is, maybe I just don't like that style, make it regular ink bold."
- "there's been an issue forever that when you select the bottom entry in a list, one of the highlight bars gets cut off."
- "shop lists run together can i get a faint entry denotation line"

**Why.** The owner's review of the build at localhost:3893 and of the screenshot canvas.

**Replaces.** DEC-570's "all symbols grey in motion except camp" now excepts Job details too. Nothing else is replaced.

**Source.** Owner, chat, 2026-12-01. The orchestrator reads "the same style that camping is" as the olive title band with white text, and applies "regular ink bold" to the camp title and the shop names only; the job card's band was approved earlier and stays.
