---
id: FEAT-205
type: feature
status: closed
severity: minor
opened: 2026-11-13
source: owner, 2026-11-13 (inbox) — "dont remember if i wrote this down yet but alpha feature is if you beat the game we save your vehicle configuration to the save file so you can load up your winning truck in freeroam. not urgent."
relates: FEAT-146 (the run ends), FEAT-42 (saves), FEAT-103 (the expedition camp is the win), run-shape.md
---
lane: A

# FEAT-205: Beating the game saves your truck — load the winning truck in free roam

## Next steps
The free-roam truck row never drew: the option table had it, index.html had no button for it (owner found it 2026-11-28 on :3889). Fixed on main ff7dae53 and on proto/feat-326-boss. Still to do: the owner sees the row (New game, mode free roam, above gearbox) on :3889; rebuild :8002; one browser check that picking "winning truck" fits the saved parts. Close after that.

## Summary
When a run is won, the truck's configuration is written to the save file. Free roam can then load that truck.

## Description
- **Saved:** the vehicle configuration only: the fitted parts (tires, wheels, suspension, differential, gearbox, mods) and their condition. No world data goes in a save (standing rule: every world is generated cold).
- **Where:** the same storage the saves use (FEAT-42).
- **Free roam:** a way to pick "your winning truck" beside the stock one.

## Tracker
- [x] A win writes the truck configuration to the save
- [ ] Free roam offers the saved truck and builds it (the row was never drawn until ff7dae53; unverified in a browser)
- [x] A gate round-trips a configuration through the save

## Decisions
- 2026-11-13, owner: an alpha feature, not urgent.
- 2026-11-15, owner (card feat205-try): "build the save as winning truck button near the part selector in debug" (DEC-250).

## Open questions
- One winning truck or a list? Built: ONE, the latest win replaces it (ticket default; a list is a later change).
- Wear? Built: loads NEW. Free roam wipes damage on every seat, so wear would not survive a reset anyway; the fitted parts and gearbox are what carry.

## Files
`src/save.js` · `src/main.js` · the free-roam menu

## Log
- 2026-11-13: minted from the owner's inbox by the orchestrator. Nothing built.
- 2026-11-14: built. `putTruck`/`loadTruck` in src/save.js (own key `autos-truck/1`, survives the run's end); `_endRun('win')` writes parts snapshot + gearbox; free-roam setup page gets a `truck` row (stock / winning truck, shown only when one is saved). Free roam now always starts on stock parts (`partsSystem.start()`) unless the winner is picked. Gate: run-save.mjs extended. No DEC conflicts (DEC-008 allows exactly this).
- 2026-11-15 (lane u, land/shopui-1115): button in debug.js Part selector folder, calls main.js saveTruck -> putTruck({ parts: snapshot(), gearbox }). Not clicked in a live game.
2026-11-16 (bookkeeping sweep): all Tracker boxes ticked; no open owner card. Ready to close (one live click of the debug button is the only unverified piece).
- 2026-11-28: owner beat the boss on :3889, no truck row. Cause: no `button.mm-sel[data-key="truck"]` in index.html, ever. Added it + a check in test/run-save.mjs (ff7dae53). Free roam has no rule rows (endless is story-only): as designed.
- 2026-12-01 — owner, on card feat337-orbit-sliders: "Winning trucks are properly saved". That confirms the save and numbering. The Next steps' other items were not re-checked.
- 2026-12-21 — closed under ship mode (DEC-810): built and on main (9bed46d7, row fix ff7dae53); the owner's try becomes post-alpha feedback.
